<?php
/**
 * suscripciones.php — El motor del cobro recurrente, PURO (sin base ni red).
 * Mismas reglas que `assets/node/suscripciones.ts`; ahí están los porqués.
 *
 * Mercado Pago dice `authorized` y eso NO significa «al día»: el estado que le
 * importa a la app se DERIVA de los cobros y las fechas. Con la fila bloqueada,
 * `reconcile( $estado, $leido, $ahora )` devuelve el estado nuevo y los eventos.
 * Fechas: marca de tiempo Unix en UTC, o null.
 */

class MercadoPago_Subscriptions {
	const DAY     = 86400;
	const SUMMARY = 'resumen-';

	/** Lo que se guarda al crear la suscripción, antes de que el cliente autorice. */
	public static function new_state( array $i ): array {
		return array(
			'status'             => 'pending',
			'provider_status'    => 'pending',
			'provider_updated_at' => null, // ordena dos lecturas que se cruzan
			'amount'             => (float) $i['amount'],
			'currency'           => strtoupper( $i['currency'] ),
			'frequency'          => (int) $i['frequency'],
			'frequency_type'     => $i['frequency_type'],
			'cycles'             => $i['cycles'] ?? null,
			'start_at'           => $i['start_at'] ?? null,
			'end_at'             => null,
			'grace_days'         => (int) ( $i['grace_days'] ?? 10 ),
			'paused_by_us'       => false,
			'paid_until'         => null,
			'next_charge_at'     => null,
			'charges_paid'       => 0,
			'charges_failed'     => 0,
			'consecutive_failed' => 0,
			'last_failure'       => null,
			'charges'            => array(),
		);
	}

	/** Suma períodos sin desbordar el mes: 31 de enero + 1 mes = 28 (o 29) de febrero. */
	public static function add_period( int $from, int $frequency, string $type, int $times = 1 ): int {
		if ( 'days' === $type ) {
			return $from + $frequency * $times * self::DAY;
		}
		$months = (int) gmdate( 'Y', $from ) * 12 + (int) gmdate( 'n', $from ) - 1 + $frequency * $times;
		$y      = intdiv( $months, 12 );
		$m      = $months % 12 + 1;
		$last   = (int) gmdate( 't', gmmktime( 0, 0, 0, $m, 1, $y ) );
		return gmmktime( (int) gmdate( 'G', $from ), (int) gmdate( 'i', $from ), (int) gmdate( 's', $from ), $m, min( (int) gmdate( 'j', $from ), $last ), $y );
	}

	/** Pagos de una vez que compran meses: corre desde el fin de lo pagado, o desde hoy si venció. */
	public static function extend_paid_until( ?int $current, int $now, int $months ): int {
		return self::add_period( $current && $current > $now ? $current : $now, $months, 'months' );
	}

	public static function covered_until( ?int $start_at, ?int $paid_until ): ?int {
		$dates = array_filter( array( $start_at, $paid_until ) );
		return $dates ? max( $dates ) : null;
	}

	public static function derive_status( array $f ): string {
		if ( $f['cycles'] && $f['charges_paid'] >= $f['cycles'] ) {
			return 'finished';
		}
		if ( 'cancelled' === $f['provider_status'] ) {
			return 'cancelled';
		}
		if ( 'pending' === $f['provider_status'] ) {
			return 'pending';
		}
		// Mercado Pago también pausa SOLO cuando no logra cobrar: eso es una deuda.
		$unpaid = $f['retrying'] || $f['failed_final'];
		if ( 'paused' === $f['provider_status'] && ( $f['paused_by_us'] || ! $unpaid ) ) {
			return 'paused';
		}
		if ( $f['end_at'] && $f['now'] > $f['end_at'] ) {
			return 'finished';
		}
		$covered = self::covered_until( $f['start_at'], $f['paid_until'] );
		if ( ! $covered || $f['now'] <= $covered ) {
			return 'active';
		}
		if ( $f['now'] > $covered + max( 1, $f['grace_days'] ) * self::DAY ) {
			return 'expired';
		}
		if ( $f['retrying'] ) {
			return 'retrying';
		}
		return $f['failed_final'] ? 'past_due' : 'active';
	}

	/**
	 * ¿Le corresponde el servicio AHORA? Quien canceló a mitad de mes conserva lo
	 * que pagó; quien nunca pagó no tiene gracia (sólo la prueba y la espera del
	 * primer cobro).
	 */
	public static function has_access( array $s, int $now ): bool {
		if ( 'pending' === $s['provider_status'] ) {
			return false;
		}
		$covered = self::covered_until( $s['start_at'], $s['paid_until'] );
		if ( ! $s['paid_until'] || ! $covered ) {
			return 'active' === $s['status'] || ( $covered && $now <= $covered );
		}
		$ended = in_array( $s['status'], array( 'cancelled', 'paused', 'finished' ), true );
		return $now <= $covered + ( $ended ? 0 : max( 1, $s['grace_days'] ) * self::DAY );
	}

	public static function status_events( string $prev, string $next ): array {
		if ( $prev === $next ) {
			return array();
		}
		$out = 'pending' === $prev && 'cancelled' !== $next ? array( 'activated' ) : array();
		if ( 'active' === $next ) {
			if ( 'paused' === $prev ) {
				$out[] = 'resumed';
			} elseif ( 'pending' !== $prev ) {
				$out[] = 'recovered';
			}
		} elseif ( 'pending' !== $next && 'retrying' !== $next ) {
			$out[] = $next;
		}
		return $out;
	}

	// ── Los cobros ──────────────────────────────────────────────────────

	/** @param array $details id de pago => pago leído (agrega fecha exacta y medio). */
	public static function charges_from_invoices( array $invoices, int $now, array $details = array() ): array {
		$out = array();
		foreach ( $invoices as $i ) {
			if ( ! $i['payment_id'] || ! $i['payment_state'] ) {
				continue; // programada: todavía no intentó cobrar
			}
			$p     = $details[ $i['payment_id'] ] ?? null;
			$state = $p['state'] ?? $i['payment_state'];
			$bad   = 'rejected' === $state || 'cancelled' === $state;
			$out[] = array(
				'payment_id'   => $i['payment_id'],
				'invoice_id'   => $i['id'] ? $i['id'] : null,
				'status'       => $bad ? 'rejected' : $state,
				'amount'       => $p && $p['amount'] ? $p['amount'] : $i['amount'],
				'currency'     => $p && $p['currency'] ? $p['currency'] : $i['currency'],
				'attempt'      => $i['attempt'],
				'reason'       => $bad ? ( $p['reason'] ?? ( $i['payment_reason'] ?? 'el pago no se aprobó' ) ) : null,
				'method'       => $p['method'] ?? null,
				'period_start' => $i['debit_at'],
				'paid_at'      => $p['paid_at'] ?? ( 'approved' === $state ? $i['debit_at'] : null ),
				'seen_at'      => $now,
			);
		}
		return $out;
	}

	/** Respaldo cuando Mercado Pago no entrega las cuotas: el último cobro según su resumen. */
	public static function charge_from_summary( array $sub, int $now ): ?array {
		$s = $sub['summary'];
		if ( $s['charged'] < 1 || ! $s['last_at'] ) {
			return null;
		}
		return array(
			'payment_id'   => self::SUMMARY . gmdate( 'Y-m-d', $s['last_at'] ),
			'invoice_id'   => null,
			'status'       => 'approved',
			'amount'       => $s['last_amount'] ?? $sub['amount'],
			'currency'     => $sub['currency'],
			'attempt'      => null,
			'reason'       => null,
			'method'       => null,
			'period_start' => $s['last_at'],
			'paid_at'      => $s['last_at'],
			'seen_at'      => $now,
		);
	}

	private static function when( array $c ): int {
		return $c['paid_at'] ?? ( $c['period_start'] ?? $c['seen_at'] );
	}

	/** @return array{0: array, 1: array} [cobros, los nuevos o que cambiaron]. */
	public static function merge_charges( array $known, array $incoming ): array {
		$map = array();
		foreach ( $known as $c ) {
			$map[ 'k' . $c['payment_id'] ] = $c; // con prefijo: PHP convierte en entero una clave numérica
		}
		$changed = array();
		foreach ( $incoming as $c ) {
			$key  = 'k' . $c['payment_id'];
			$prev = $map[ $key ] ?? null;
			if ( $prev ) {
				// El dinero que entró sólo lo mueve un reembolso: un aviso viejo no lo deshace.
				$final = 'refunded' === $prev['status'] || ( 'approved' === $prev['status'] && 'refunded' !== $c['status'] );
				$next  = array_merge(
					$c,
					array(
						'status'       => $final ? $prev['status'] : $c['status'],
						'reason'       => $final ? $prev['reason'] : $c['reason'],
						'method'       => $c['method'] ?? $prev['method'],
						'paid_at'      => $prev['paid_at'] ?? $c['paid_at'],
						'invoice_id'   => $c['invoice_id'] ?? $prev['invoice_id'],
						'period_start' => $c['period_start'] ?? $prev['period_start'],
						'seen_at'      => $prev['seen_at'],
					)
				);
				$map[ $key ] = $next;
				if ( $next['status'] !== $prev['status'] ) {
					$changed[] = $next;
				}
				continue;
			}
			$synthetic = 0 === strpos( $c['payment_id'], self::SUMMARY );
			$twin      = null;
			foreach ( $map as $k => $x ) {
				if ( 'approved' === $x['status'] && ( 0 === strpos( $x['payment_id'], self::SUMMARY ) ) !== $synthetic && abs( self::when( $x ) - self::when( $c ) ) <= 3 * self::DAY ) {
					$twin = $k;
					break;
				}
			}
			if ( $synthetic && null !== $twin ) {
				continue; // ya está el cobro real de ese día
			}
			if ( ! $synthetic && 'approved' === $c['status'] && null !== $twin ) {
				$c['seen_at'] = $map[ $twin ]['seen_at']; // el real toma el lugar del resumido
				unset( $map[ $twin ] );
				$map[ $key ] = $c;
				continue;
			}
			$map[ $key ] = $c;
			$changed[]   = $c;
		}
		return array( array_values( $map ), $changed );
	}

	/** Se cuenta por CUOTA, no por intento. La que se está reintentando no cuenta como fallida. */
	public static function summarize( array $charges, int $frequency, string $type, ?string $retrying_invoice = null ): array {
		$groups = array();
		foreach ( $charges as $c ) {
			$groups[ $c['invoice_id'] ? 'i' . $c['invoice_id'] : 'p' . $c['payment_id'] ][] = $c;
		}
		$rows = array();
		foreach ( $groups as $key => $g ) {
			$by       = array_column( $g, 'status' );
			$approved = array_search( 'approved', $by, true );
			$base     = $g[ false === $approved ? 0 : $approved ];
			$rows[]   = array(
				'start'  => $base['period_start'] ?? ( $base['paid_at'] ?? $base['seen_at'] ),
				'paid'   => false !== $approved && ! in_array( 'refunded', $by, true ),
				'failed' => 'i' . $retrying_invoice !== $key && array( 'rejected' ) === array_values( array_unique( $by ) ),
			);
		}
		usort(
			$rows,
			static function ( $a, $b ) {
				return $a['start'] <=> $b['start'];
			}
		);
		$paid_until  = null;
		$consecutive = 0;
		foreach ( $rows as $r ) {
			if ( $r['paid'] ) {
				$paid_until  = max( (int) $paid_until, self::add_period( $r['start'], $frequency, $type ) );
				$consecutive = 0;
			} elseif ( $r['failed'] ) {
				++$consecutive;
			}
		}
		$latest = null;
		foreach ( $charges as $c ) {
			if ( ! $latest || self::when( $c ) > self::when( $latest ) ) {
				$latest = $c;
			}
		}
		return array(
			'charges_paid'       => count( array_filter( array_column( $rows, 'paid' ) ) ),
			'charges_failed'     => count( array_filter( array_column( $rows, 'failed' ) ) ),
			'consecutive_failed' => $consecutive,
			'paid_until'         => $paid_until,
			'last_failure'       => $latest && 'rejected' === $latest['status'] ? $latest['reason'] : null,
		);
	}

	/**
	 * Lo leído sobre lo guardado. IDEMPOTENTE: la misma lectura dos veces no
	 * produce eventos la segunda. $reading null = recalcular por el paso del tiempo.
	 *
	 * @param array|null $reading subscription, invoices (o null), payments? (id => pago).
	 * @return array{state: array, events: array} cada evento: event, charge.
	 */
	public static function reconcile( array $s, ?array $reading, int $now ): array {
		// Una lectura más vieja que la ya aplicada no puede deshacerla.
		$read_at = $reading['subscription']['updated_at'] ?? null;
		if ( $read_at && $s['provider_updated_at'] && $read_at < $s['provider_updated_at'] ) {
			$reading = null;
		}
		$r        = $reading['subscription'] ?? null;
		$invoices = $reading['invoices'] ?? null;
		$incoming = array();
		if ( $r ) {
			$incoming = null !== $invoices ? self::charges_from_invoices( $invoices, $now, $reading['payments'] ?? array() ) : array();
			$resumed  = $incoming ? null : self::charge_from_summary( $r, $now );
			if ( $resumed ) {
				$incoming = array( $resumed );
			}
		}
		list( $charges, $changed ) = self::merge_charges( $s['charges'], $incoming );

		$last = null; // la última cuota que YA se intentó cobrar
		foreach ( $invoices ?? array() as $i ) {
			if ( in_array( $i['status'], array( 'recycling', 'processed' ), true ) && ( ! $last || (int) $i['debit_at'] > (int) $last['debit_at'] ) ) {
				$last = $i;
			}
		}
		$retrying = $r ? ( $last && 'recycling' === $last['status'] ) : 'retrying' === $s['status'];
		$failed   = $r ? ( $last && 'processed' === $last['status'] && ! in_array( $last['payment_state'], array( 'approved', 'refunded' ), true ) ) : 'past_due' === $s['status'];

		$sum      = self::summarize( $charges, $s['frequency'], $s['frequency_type'], $retrying && $last ? $last['id'] : null );
		$provider = $r['status'] ?? $s['provider_status'];
		$next     = array_merge( $s, $sum );

		$next['provider_status'] = $provider;
		$next['provider_updated_at'] = $r['updated_at'] ?? $s['provider_updated_at'];
		$next['charges']         = $charges;
		$next['charges_paid']    = max( $sum['charges_paid'], $r && null === $invoices ? $r['summary']['charged'] : 0 );
		$next['amount']          = $r && $r['amount'] > 0 ? $r['amount'] : $s['amount'];
		$next['start_at']        = 'pending' === $provider ? $s['start_at'] : self::covered_until( $r['start_at'] ?? null, $s['start_at'] );
		$next['end_at']          = $r['end_at'] ?? $s['end_at'];
		// El inicio que informa Mercado Pago puede ser el día en que se CREÓ el
		// link: quien autoriza dos semanas después empieza hoy.
		if ( 'pending' === $s['provider_status'] && 'pending' !== $provider && ! $charges && (int) $next['start_at'] < $now ) {
			$next['start_at'] = $now;
		}
		$next['paused_by_us']    = 'paused' === $provider && $s['paused_by_us'];
		$next['status']          = self::derive_status( array_merge( $next, array( 'retrying' => $retrying, 'failed_final' => $failed, 'now' => $now ) ) );

		$over                   = in_array( $next['status'], array( 'cancelled', 'finished', 'paused' ), true );
		$next['next_charge_at'] = $over ? null : ( $r['next_payment_at'] ?? ( $s['next_charge_at'] ?? $next['paid_until'] ) );

		usort(
			$changed,
			static function ( $a, $b ) {
				return self::when( $a ) <=> self::when( $b );
			}
		);
		$names  = array( 'approved' => 'charged', 'rejected' => 'charge_failed', 'refunded' => 'refunded' );
		$first  = array();
		$middle = array();
		$rest   = array();
		foreach ( $changed as $c ) {
			if ( isset( $names[ $c['status'] ] ) ) {
				$middle[] = array( 'event' => $names[ $c['status'] ], 'charge' => $c );
			}
		}
		foreach ( self::status_events( $s['status'], $next['status'] ) as $e ) {
			if ( 'activated' === $e ) {
				$first[] = array( 'event' => $e, 'charge' => null );
			} else {
				$rest[] = array( 'event' => $e, 'charge' => null );
			}
		}
		return array( 'state' => $next, 'events' => array_merge( $first, $middle, $rest ) );
	}

	/** Cada cuántos segundos releerla aunque no llegue ningún aviso (null = nunca más). */
	public static function review_every( array $s, int $created_at, int $now ): ?int {
		$age = $now - $created_at;
		switch ( $s['status'] ) {
			case 'cancelled':
			case 'finished':
				return null;
			case 'pending':
				if ( $age < 2 * self::DAY ) {
					return 600;
				}
				return $age < 7 * self::DAY ? 3600 : ( $age < 95 * self::DAY ? self::DAY : null );
			case 'retrying':
			case 'past_due':
				return 1800;
			case 'active':
				return $s['next_charge_at'] && $s['next_charge_at'] < $now + 7200 ? 1800 : 12 * 3600;
			default:
				return self::DAY;
		}
	}
}
