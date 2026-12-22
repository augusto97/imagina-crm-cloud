<?php
/**
 * servicio-wordpress.php — El cableado para un plugin: tablas, webhook, revisión
 * por cron y guardado con `$wpdb`. Usa `mercadopago.php` y `suscripciones.php`.
 *
 * Aviso, vuelta del cliente y cron terminan en el MISMO camino: releer de
 * Mercado Pago y aplicar con la fila bloqueada, en una transacción.
 *
 *   register_activation_hook( __FILE__, fn() => mi_servicio()->install() );
 *   add_action( 'rest_api_init', fn() => mi_servicio()->register_route( 'mi-plugin/v1' ) );
 *   add_action( 'mi_plugin_mp_revisar', fn() => mi_servicio()->review_due() );   // cada 5 minutos
 */
class MercadoPago_WP_Service {
	/** @var wpdb */
	private $db;
	/** @var MercadoPago_Client|null */
	private $mp;
	/** @var string|null */
	private $secret;
	/** @var callable */
	private $clock;

	/**
	 * @param MercadoPago_Client|null $mp null mientras no haya token: `install()` funciona igual y los avisos responden 500.
	 * @param array                   $opts webhook_secret, clock (para pruebas).
	 */
	public function __construct( $wpdb, ?MercadoPago_Client $mp, array $opts = array() ) {
		$this->db     = $wpdb;
		$this->mp     = $mp;
		$this->secret = $opts['webhook_secret'] ?? null;
		$this->clock  = $opts['clock'] ?? 'time';
	}

	// ── Instalación y rutas ─────────────────────────────────────────────

	/** Crea las tablas de `assets/sql/mysql.sql` con el prefijo del sitio. */
	public function install( string $sql_file ): void {
		if ( $this->db->get_var( "show tables like '" . $this->t( 'subscriptions' ) . "'" ) ) {
			return;
		}
		$sql = preg_replace( '/--[^\n]*/', '', (string) file_get_contents( $sql_file ) );
		foreach ( array_filter( array_map( 'trim', explode( ';', $sql ) ) ) as $statement ) {
			$this->run( preg_replace( '/\bmp_(charges|subscriptions|subscription_charges|events|notices|connections)\b/', $this->db->prefix . 'mp_$1', $statement ) );
		}
	}

	/** La URL queda en /wp-json/<espacio>/mercadopago. Sin permiso a propósito: la protege releer todo. */
	public function register_route( string $namespace ): void {
		register_rest_route(
			$namespace,
			'/mercadopago',
			array(
				'methods'             => 'POST',
				'permission_callback' => '__return_true',
				'callback'            => function ( $request ) {
					// $_GET y no get_query_params(): es lo mismo, pero así se ve que `data.id` llega como `data_id`.
					$r = $this->handle_webhook(
						wp_unslash( $_GET ), // phpcs:ignore WordPress.Security.NonceVerification
						array( 'x-signature' => $request->get_header( 'x-signature' ), 'x-request-id' => $request->get_header( 'x-request-id' ) ),
						(array) $request->get_json_params()
					);
					return new WP_REST_Response( null, $r['status'] );
				},
			)
		);
	}

	// ── El webhook ──────────────────────────────────────────────────────

	/** @return array{status:int, result:string} 200 aunque la firma sea mala o el id no exista; 500 = que lo mande de nuevo. */
	public function handle_webhook( array $query, array $headers, array $body ): array {
		$n         = MercadoPago_Client::parse_notice( $query, $body );
		$signature = MercadoPago_Client::verify_signature( $headers['x-signature'] ?? null, $headers['x-request-id'] ?? null, $n['id'] ?? null, $this->secret );
		if ( ! $n ) {
			return $this->finish( $n, $signature, 200, 'no se entiende' );
		}
		if ( 'bad' === $signature || 'missing' === $signature ) {
			return $this->finish( $n, $signature, 200, 'firma no válida' );
		}
		try {
			$r = $this->mp->resolve_notice( $n );
			if ( 'ignored' === $r['kind'] ) {
				return $this->finish( $n, $signature, 200, 'topic' === $r['why'] ? 'tema que no se usa' : 'no existe' );
			}
			return $this->finish( $n, $signature, 200, 'subscription' === $r['kind'] ? $this->sync_subscription( $r['subscription']['id'], $r ) : $this->apply_payment( $r['payment'] ) );
		} catch ( \Throwable $e ) {
			return $this->finish( $n, $signature, 500, $e->getMessage() );
		}
	}

	private function finish( ?array $n, string $signature, int $status, string $result ): array {
		$this->db->insert( $this->t( 'notices' ), array( 'topic' => substr( $n['raw_topic'] ?? '', 0, 60 ), 'mp_id' => $n['id'] ?? null, 'signature' => $signature, 'result' => $result, 'created_at' => $this->sql_date( $this->now() ) ) );
		return array( 'status' => $status, 'result' => $result );
	}

	// ── Cobros de una vez ───────────────────────────────────────────────

	public function apply_payment( array $p ): string {
		return $this->transaction(
			function () use ( $p ) {
				$row = $this->db->get_row( $this->db->prepare( 'select * from ' . $this->t( 'charges' ) . ' where reference = %s for update', (string) $p['reference'] ), 'ARRAY_A' );
				if ( ! $row ) {
					return 'desconocido';
				}
				$payload = array( 'payment_id' => $p['id'], 'amount' => $p['amount'], 'refunded' => $p['refunded_amount'] );
				$change  = MercadoPago_Client::apply_payment( $row, $p );
				if ( $change && $change['duplicate'] ) {
					$told = $this->db->get_var( $this->db->prepare( 'select count(*) from ' . $this->t( 'events' ) . " where charge_id = %d and event = 'paid_twice' and json_unquote(json_extract(payload, '$.payment_id')) = %s", $row['id'], $p['id'] ) );
					if ( ! $told ) {
						$this->event( 'charge_id', $row['id'], 'paid_twice', $payload ); // hay que devolver ESTE pago
					}
					return 'pagado dos veces';
				}
				$now = $this->sql_date( $this->now() );
				if ( ! $change ) {
					if ( $row['payment_id'] !== $p['id'] || abs( (float) $row['refunded_amount'] - $p['refunded_amount'] ) < 0.005 ) {
						return 'sin cambios';
					}
					$this->update( 'charges', array( 'refunded_amount' => $p['refunded_amount'], 'updated_at' => $now ), array( 'id' => $row['id'] ) );
					$this->event( 'charge_id', $row['id'], 'partial_refund', $payload );
					return 'aplicado';
				}
				$this->update(
					'charges',
					array(
						'status'          => $change['status'],
						'payment_id'      => $change['payment_id'],
						'method'          => $p['method'],
						'failure_reason'  => $p['reason'],
						'refunded_amount' => $p['refunded_amount'],
						'paid_at'         => $p['paid_at'] ? $this->sql_date( $p['paid_at'] ) : $row['paid_at'],
						'updated_at'      => $now,
					),
					array( 'id' => $row['id'] )
				);
				$this->event( 'charge_id', $row['id'], $change['status'], $payload );
				return 'aplicado';
			}
		);
	}

	// ── Suscripciones ───────────────────────────────────────────────────

	const DATES  = array( 'provider_updated_at', 'start_at', 'end_at', 'paid_until', 'next_charge_at' );
	const FIELDS = array( 'status', 'provider_status', 'provider_updated_at', 'amount', 'paused_by_us', 'start_at', 'end_at', 'paid_until', 'next_charge_at', 'charges_paid', 'charges_failed', 'consecutive_failed', 'last_failure' );

	/** Releer una suscripción y aplicarla. La llaman el aviso, la vuelta del cliente y el cron. */
	public function sync_subscription( string $mp_id, ?array $reading = null ): string {
		$reading = $reading ?? $this->mp->read_subscription( $mp_id );
		$known   = $this->db->get_col( $this->db->prepare( 'select c.payment_id from ' . $this->t( 'subscription_charges' ) . ' c join ' . $this->t( 'subscriptions' ) . ' s on s.id = c.subscription_id where s.mp_id = %s', $mp_id ) );
		$fresh   = array();
		foreach ( $reading['invoices'] ?? array() as $i ) {
			if ( $i['payment_id'] && 'approved' === $i['payment_state'] && ! in_array( $i['payment_id'], $known, true ) ) {
				$fresh[] = $i['payment_id'];
			}
		}
		$reading['payments'] = array();
		foreach ( array_slice( $fresh, -10 ) as $id ) {
			try {
				$reading['payments'][ $id ] = $this->mp->get_payment( $id );
			} catch ( MercadoPago_Error $e ) {
				continue; // la fecha exacta y el medio son un detalle: que falten no frena el cobro
			}
		}
		return $this->update_subscription( $mp_id, $reading['subscription']['reference'], $reading ) ? 'aplicado' : 'desconocido';
	}

	/** Con la fila bloqueada: estado, cobros y eventos en una sola transacción. $reading null = sólo pasó el tiempo. */
	public function update_subscription( string $mp_id, ?string $reference, ?array $reading ): bool {
		return $this->transaction(
			function () use ( $mp_id, $reference, $reading ) {
				$row = $this->db->get_row( $this->db->prepare( 'select * from ' . $this->t( 'subscriptions' ) . ' where mp_id = %s or (mp_id is null and reference = %s) for update', $mp_id, (string) $reference ), 'ARRAY_A' );
				if ( ! $row ) {
					return false;
				}
				$before = $this->row_to_state( $row );
				$change = MercadoPago_Subscriptions::reconcile( $before, $reading, $this->now() );
				$state  = $change['state'];
				$set    = array( 'mp_id' => $mp_id, 'updated_at' => $this->sql_date( $this->now() ) );
				foreach ( self::FIELDS as $f ) {
					$set[ $f ] = in_array( $f, self::DATES, true ) ? $this->sql_date( $state[ $f ] ) : ( 'paused_by_us' === $f ? (int) $state[ $f ] : $state[ $f ] );
				}
				$this->update( 'subscriptions', $set, array( 'id' => $row['id'] ) );
				$this->save_charges( (int) $row['id'], $before['charges'], $state['charges'] );
				foreach ( $change['events'] as $e ) {
					$this->event( 'subscription_id', $row['id'], $e['event'], $e['charge'] ?? array() );
				}
				return true;
			}
		);
	}

	public function row_to_state( array $row ): array {
		$s = $row;
		foreach ( self::DATES as $d ) {
			$s[ $d ] = $this->unix( $row[ $d ] );
		}
		foreach ( array( 'frequency', 'grace_days', 'charges_paid', 'charges_failed', 'consecutive_failed' ) as $n ) {
			$s[ $n ] = (int) $row[ $n ];
		}
		$s['cycles']       = null === $row['cycles'] ? null : (int) $row['cycles'];
		$s['amount']       = (float) $row['amount'];
		$s['paused_by_us'] = (bool) $row['paused_by_us'];
		$s['charges']      = array_map(
			function ( $c ) {
				unset( $c['subscription_id'] );
				$c['amount']  = (float) $c['amount'];
				$c['attempt'] = null === $c['attempt'] ? null : (int) $c['attempt'];
				foreach ( array( 'period_start', 'paid_at', 'seen_at' ) as $d ) {
					$c[ $d ] = $this->unix( $c[ $d ] );
				}
				return $c;
			},
			$this->db->get_results( $this->db->prepare( 'select * from ' . $this->t( 'subscription_charges' ) . ' where subscription_id = %d order by seen_at, payment_id', $row['id'] ), 'ARRAY_A' )
		);
		return $s;
	}

	private function save_charges( int $id, array $before, array $after ): void {
		$table = $this->t( 'subscription_charges' );
		$old   = array_column( $before, null, 'payment_id' );
		foreach ( $after as $c ) {
			$was = $old[ $c['payment_id'] ] ?? null;
			unset( $old[ $c['payment_id'] ] );
			if ( $was && $was == $c ) { // phpcs:ignore Universal.Operators.StrictComparisons
				continue;
			}
			foreach ( array( 'period_start', 'paid_at', 'seen_at' ) as $d ) {
				$c[ $d ] = $this->sql_date( $c[ $d ] );
			}
			$where = array( 'subscription_id' => $id, 'payment_id' => $c['payment_id'] );
			$this->check( $was ? $this->db->update( $table, $c, $where ) : $this->db->insert( $table, array_merge( $where, $c ) ) );
		}
		foreach ( array_keys( $old ) as $gone ) { // un cobro «de resumen» que el real reemplazó
			$this->check( $this->db->delete( $table, array( 'subscription_id' => $id, 'payment_id' => (string) $gone ) ) );
		}
	}

	/** Cada 5 minutos por cron. El candado evita dos revisiones a la vez. */
	public function review_due( int $limit = 200, int $budget = 60 ): array {
		$out  = array( 'reviewed' => 0, 'failed' => 0 );
		$lock = $this->db->prefix . 'mp_review';
		if ( ! $this->db->get_var( $this->db->prepare( 'select get_lock(%s, 0)', $lock ) ) ) {
			return $out;
		}
		$started = time();
		try {
			$rows = $this->db->get_results( $this->db->prepare( 'select * from ' . $this->t( 'subscriptions' ) . " where mp_id is not null and status not in ('cancelled', 'finished') order by checked_at limit %d", $limit ), 'ARRAY_A' );
			foreach ( $rows as $row ) {
				if ( time() - $started > $budget ) {
					break;
				}
				$now     = $this->now();
				$every   = MercadoPago_Subscriptions::review_every( array( 'status' => $row['status'], 'next_charge_at' => $this->unix( $row['next_charge_at'] ) ), $this->unix( $row['created_at'] ), $now );
				$checked = $this->unix( $row['checked_at'] );
				if ( null === $every || ( $checked && $now - $checked < $every ) ) {
					continue;
				}
				$error = null;
				try {
					$this->sync_subscription( $row['mp_id'] );
					++$out['reviewed'];
				} catch ( \Throwable $e ) {
					$error = $e->getMessage();
					++$out['failed'];
					$this->update_subscription( $row['mp_id'], $row['reference'], null ); // la gracia vence igual
				}
				$this->update( 'subscriptions', array( 'checked_at' => $this->sql_date( $now ), 'check_error' => $error ), array( 'id' => $row['id'] ) );
				if ( $error && $out['failed'] >= 3 && 0 === $out['reviewed'] ) {
					break; // token revocado: las demás van a fallar igual
				}
			}
		} finally {
			$this->db->get_var( $this->db->prepare( 'select release_lock(%s)', $lock ) );
		}
		return $out;
	}

	// ── Base ────────────────────────────────────────────────────────────

	private function t( string $name ): string {
		return $this->db->prefix . 'mp_' . $name;
	}
	private function now(): int {
		return (int) call_user_func( $this->clock );
	}
	private function sql_date( ?int $ts ): ?string {
		return null === $ts ? null : gmdate( 'Y-m-d H:i:s', $ts );
	}
	private function unix( ?string $v ): ?int {
		return null === $v ? null : strtotime( $v . ' UTC' );
	}
	/** `$wpdb` no lanza: devuelve false. Sin esto, un fallo de la base respondería 200 y el aviso se perdería. */
	private function check( $result ) {
		if ( false === $result ) {
			throw new \RuntimeException( 'La base de datos rechazó el cambio: ' . $this->db->last_error );
		}
		return $result;
	}
	private function run( string $sql ) {
		return $this->check( $this->db->query( $sql ) );
	}
	private function update( string $table, array $set, array $where ): void {
		$this->check( $this->db->update( $this->t( $table ), $set, $where ) );
	}
	private function event( string $column, $id, string $event, array $payload ): void {
		$this->check( $this->db->insert( $this->t( 'events' ), array( $column => $id, 'event' => $event, 'payload' => json_encode( $payload ), 'created_at' => $this->sql_date( $this->now() ) ) ) );
	}
	private function transaction( callable $fn ) {
		$this->run( 'START TRANSACTION' );
		try {
			$out = $fn();
			$this->run( 'COMMIT' );
			return $out;
		} catch ( \Throwable $e ) {
			$this->db->query( 'ROLLBACK' );
			throw $e;
		}
	}
}
