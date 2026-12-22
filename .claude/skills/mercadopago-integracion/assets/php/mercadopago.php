<?php
/**
 * mercadopago.php — Cliente y reglas puras de Mercado Pago, SIN dependencias.
 *
 * Mismo comportamiento que `assets/node/mercadopago.ts`. Escrito para PHP 7.4+
 * (el SDK oficial pide 8.2). Los datos salen como arreglos con claves en
 * snake_case y las fechas como marca de tiempo Unix (int, UTC) o null.
 *
 * En un plugin: cambiar los nombres de las clases por uno con el prefijo del
 * plugin (dos plugins con la misma clase se rompen entre sí) y pasar el
 * transporte de WordPress:
 *
 *   $mp = new MercadoPago_Client( $token, array( 'transport' => array( 'MercadoPago_Client', 'wp_transport' ) ) );
 */

class MercadoPago_Error extends \RuntimeException {
	/** @var int 0 = no hubo respuesta (red o tiempo agotado). */
	public $status;
	/** @var bool Vale la pena reintentar. */
	public $retryable;
	/** @var bool El Access Token no sirve: hay que avisarle a una persona. */
	public $credentials;
	/** @var array */
	public $body;

	public function __construct( string $message, int $status, array $body = array() ) {
		parent::__construct( $message, $status );
		$this->status      = $status;
		$this->retryable   = 0 === $status || 429 === $status || $status >= 500;
		$this->credentials = 401 === $status || 403 === $status;
		$this->body        = $body;
	}
}

class MercadoPago_Client {
	const API = 'https://api.mercadopago.com';
	const DAY = 86400;

	/** @var string */
	private $token;
	/** @var string */
	private $base;
	/** @var int */
	private $timeout;
	/** @var callable fn(string $method, string $url, array $headers, ?string $body, int $timeout): array{status:int, body:string} */
	private $transport;

	/**
	 * @param array $opts base_url (sólo desarrollo), timeout (segundos), transport.
	 */
	public function __construct( string $access_token, array $opts = array() ) {
		$this->token = trim( $access_token );
		if ( '' === $this->token ) {
			throw new MercadoPago_Error( 'Falta el Access Token de Mercado Pago.', 401 );
		}
		$this->base      = rtrim( $opts['base_url'] ?? self::API, '/' );
		$this->timeout   = (int) ( $opts['timeout'] ?? 20 );
		$this->transport = $opts['transport'] ?? array( __CLASS__, 'curl_transport' );
	}

	// ── Transporte ──────────────────────────────────────────────────────

	public static function curl_transport( string $method, string $url, array $headers, ?string $body, int $timeout ): array {
		$lines = array();
		foreach ( $headers as $k => $v ) {
			$lines[] = $k . ': ' . $v;
		}
		$ch = curl_init( $url );
		curl_setopt_array(
			$ch,
			array(
				CURLOPT_CUSTOMREQUEST  => $method,
				CURLOPT_HTTPHEADER     => $lines,
				CURLOPT_RETURNTRANSFER => true,
				CURLOPT_TIMEOUT        => $timeout,
				CURLOPT_CONNECTTIMEOUT => 10,
				CURLOPT_FOLLOWLOCATION => false,
			)
		);
		if ( null !== $body ) {
			curl_setopt( $ch, CURLOPT_POSTFIELDS, $body );
		}
		$out    = curl_exec( $ch );
		$status = (int) curl_getinfo( $ch, CURLINFO_HTTP_CODE );
		return false === $out ? array( 'status' => 0, 'body' => '' ) : array( 'status' => $status, 'body' => (string) $out );
	}

	/** Para WordPress: respeta su proxy, sus filtros y sus certificados. */
	public static function wp_transport( string $method, string $url, array $headers, ?string $body, int $timeout ): array {
		$res = wp_remote_request( $url, array( 'method' => $method, 'headers' => $headers, 'body' => $body, 'timeout' => $timeout, 'redirection' => 0 ) );
		if ( is_wp_error( $res ) ) {
			return array( 'status' => 0, 'body' => '' );
		}
		return array( 'status' => (int) wp_remote_retrieve_response_code( $res ), 'body' => (string) wp_remote_retrieve_body( $res ) );
	}

	/** Un pedido a la API. Lanza MercadoPago_Error ante cualquier cosa que no sea 2xx. */
	public function request( string $method, string $path, ?array $body = null, string $idempotency_key = '' ): array {
		$headers = array( 'Accept' => 'application/json', 'Authorization' => 'Bearer ' . $this->token );
		$payload = null;
		if ( null !== $body ) {
			$headers['Content-Type'] = 'application/json';
			// Un cuerpo vacío es {} y no [] (así lo pide el reembolso total).
			$payload = array() === $body ? '{}' : json_encode( $body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION );
		}
		if ( '' !== $idempotency_key ) {
			$headers['X-Idempotency-Key'] = $idempotency_key;
		}
		$res    = call_user_func( $this->transport, $method, $this->base . $path, $headers, $payload, $this->timeout );
		$status = (int) $res['status'];
		if ( 0 === $status ) {
			throw new MercadoPago_Error( 'No pudimos comunicarnos con Mercado Pago.', 0 );
		}
		$json = json_decode( (string) $res['body'], true );
		$json = is_array( $json ) ? $json : array();
		if ( $status < 200 || $status >= 300 ) {
			throw new MercadoPago_Error( self::error_text( $status, $json ), $status, $json );
		}
		return $json;
	}

	// ── La cuenta ───────────────────────────────────────────────────────

	/** Comprueba el token y dice de quién es. Llamarlo ANTES de guardar la credencial. */
	public function account(): array {
		$j = $this->request( 'GET', '/users/me' );
		return array(
			'id'        => (string) ( $j['id'] ?? '' ),
			'name'      => $j['nickname'] ?? ( $j['email'] ?? 'Cuenta de Mercado Pago' ),
			'email'     => $j['email'] ?? null,
			'country'   => $j['site_id'] ?? null,
			'test_user' => in_array( 'test_user', (array) ( $j['tags'] ?? array() ), true ),
		);
	}

	// ── Pagos de una vez (Checkout Pro, preferencias) ───────────────────

	/** @param array $i reference, title, amount, currency, quantity?, payer_email?, return_url?, notification_url?, expires_at?, marketplace_fee?, metadata? */
	public function create_checkout( array $i ): array {
		$j    = $this->request( 'POST', '/checkout/preferences', self::checkout_body( $i ), (string) $i['reference'] );
		$test = 0 === strpos( $this->token, 'TEST-' );
		$url  = $test ? ( $j['sandbox_init_point'] ?? $j['init_point'] ?? null ) : ( $j['init_point'] ?? $j['sandbox_init_point'] ?? null );
		if ( ! $url ) {
			throw new MercadoPago_Error( 'Mercado Pago no devolvió el link de pago.', 502, $j );
		}
		return array( 'id' => (string) ( $j['id'] ?? '' ), 'url' => $url );
	}

	public function get_payment( string $id ): array {
		return self::parse_payment( $this->request( 'GET', '/v1/payments/' . rawurlencode( $id ) ) );
	}

	public function payments_by_reference( string $reference ): array {
		$q = http_build_query( array( 'external_reference' => $reference, 'sort' => 'date_created', 'criteria' => 'desc', 'limit' => 30 ) );
		$j = $this->request( 'GET', '/v1/payments/search?' . $q );
		return array_map( array( __CLASS__, 'parse_payment' ), $j['results'] ?? array() );
	}

	/** Lo que cambió en la cuenta en los últimos N días. Avanza con lo que LLEGÓ, no con lo que se pidió. */
	public function payments_updated( int $days, int $max_pages = 10 ): array {
		$out    = array();
		$offset = 0;
		for ( $page = 0; $page < $max_pages; $page++ ) {
			$q = http_build_query(
				array(
					'range'      => 'date_last_updated',
					'begin_date' => 'NOW-' . min( 365, max( 1, $days ) ) . 'DAYS',
					'end_date'   => 'NOW',
					'sort'       => 'date_last_updated',
					'criteria'   => 'desc',
					'limit'      => 50,
					'offset'     => $offset,
				)
			);
			$j    = $this->request( 'GET', '/v1/payments/search?' . $q );
			$rows = $j['results'] ?? array();
			foreach ( $rows as $r ) {
				$out[] = self::parse_payment( $r );
			}
			$offset += count( $rows );
			if ( ! $rows || ( isset( $j['paging']['total'] ) && $offset >= (int) $j['paging']['total'] ) ) {
				break;
			}
		}
		return $out;
	}

	/** Reembolso total (sin monto) o parcial. La clave tiene que ser la MISMA si se reintenta. */
	public function refund( string $payment_id, string $idempotency_key, ?float $amount = null ): array {
		$j = $this->request( 'POST', '/v1/payments/' . rawurlencode( $payment_id ) . '/refunds', null === $amount ? array() : array( 'amount' => round( $amount, 2 ) ), $idempotency_key );
		return array( 'id' => (string) ( $j['id'] ?? '' ), 'amount' => (float) ( $j['amount'] ?? 0 ) );
	}

	/** Sólo para pagos pendientes o en proceso (un aprobado se reembolsa). */
	public function cancel_payment( string $payment_id ): array {
		return self::parse_payment( $this->request( 'PUT', '/v1/payments/' . rawurlencode( $payment_id ), array( 'status' => 'cancelled' ) ) );
	}

	// ── Suscripciones ───────────────────────────────────────────────────

	/** @param array $i reference, title, amount, currency, frequency, frequency_type (months|days), payer_email, back_url, start_at?, cycles?, billing_day? */
	public function create_subscription( array $i, ?int $now = null ): array {
		$j   = $this->request( 'POST', '/preapproval', self::subscription_body( $i, $now ?? time() ), (string) $i['reference'] );
		$sub = self::parse_subscription( $j );
		if ( '' === $sub['id'] || ! $sub['init_point'] ) {
			throw new MercadoPago_Error( 'Mercado Pago no devolvió el link de la suscripción.', 502, $j );
		}
		return $sub;
	}

	public function get_subscription( string $id ): array {
		return self::parse_subscription( $this->request( 'GET', '/preapproval/' . rawurlencode( $id ) ) );
	}

	/** Después de un tiempo agotado al crear: ¿se creó o no? */
	public function find_subscription( string $reference, string $payer_email ): ?array {
		$j = $this->request( 'GET', '/preapproval/search?' . http_build_query( array( 'payer_email' => $payer_email, 'sort' => 'date_created:desc' ) ) );
		foreach ( $j['results'] ?? array() as $r ) {
			$s = self::parse_subscription( $r );
			if ( $s['reference'] === $reference ) {
				return $s;
			}
		}
		return null;
	}

	public function pause_subscription( string $id ): array {
		return $this->update_subscription( $id, array( 'status' => 'paused' ) );
	}

	public function resume_subscription( string $id ): array {
		return $this->update_subscription( $id, array( 'status' => 'authorized' ) );
	}

	public function cancel_subscription( string $id ): array {
		return $this->update_subscription( $id, array( 'status' => 'cancelled' ) );
	}

	/** Vale DESDE el próximo cobro. Pausada responde 400: reanudar primero. */
	public function change_subscription_amount( string $id, float $amount, string $currency ): array {
		return $this->update_subscription( $id, array( 'auto_recurring' => array( 'transaction_amount' => round( $amount, 2 ), 'currency_id' => strtoupper( $currency ) ) ) );
	}

	private function update_subscription( string $id, array $body ): array {
		return self::parse_subscription( $this->request( 'PUT', '/preapproval/' . rawurlencode( $id ), $body ) );
	}

	/** Las cuotas. Hay cuentas que responden 400 a la búsqueda paginada: se repite sólo con el id. */
	public function invoices( string $subscription_id ): array {
		try {
			$j = $this->request( 'GET', '/authorized_payments/search?' . http_build_query( array( 'preapproval_id' => $subscription_id, 'limit' => 50, 'offset' => 0 ) ) );
		} catch ( MercadoPago_Error $e ) {
			if ( 400 !== $e->status ) {
				throw $e;
			}
			$j = $this->request( 'GET', '/authorized_payments/search?' . http_build_query( array( 'preapproval_id' => $subscription_id ) ) );
		}
		return array_map( array( __CLASS__, 'parse_invoice' ), $j['results'] ?? array() );
	}

	public function get_invoice( string $id ): array {
		return self::parse_invoice( $this->request( 'GET', '/authorized_payments/' . rawurlencode( $id ) ) );
	}

	/** La suscripción y sus cuotas; 'invoices' => null si Mercado Pago no las entregó. */
	public function read_subscription( string $id ): array {
		$sub = $this->get_subscription( $id );
		try {
			$invoices = $this->invoices( $id );
		} catch ( MercadoPago_Error $e ) {
			if ( $e->retryable || $e->credentials ) {
				throw $e;
			}
			$invoices = null;
		}
		return array( 'kind' => 'subscription', 'subscription' => $sub, 'invoices' => $invoices );
	}

	/**
	 * Relee lo que el aviso señala. Un id que no existe se ignora (el panel
	 * manda uno de mentira al simular); la red o un 5xx se propagan: responder
	 * 500 para que Mercado Pago lo reintente.
	 */
	public function resolve_notice( array $n ): array {
		try {
			if ( 'payment' === $n['topic'] ) {
				$p = $this->get_payment( $n['id'] );
				return $p['subscription_id'] ? $this->read_subscription( $p['subscription_id'] ) : array( 'kind' => 'payment', 'payment' => $p );
			}
			if ( 'subscription' === $n['topic'] ) {
				return $this->read_subscription( $n['id'] );
			}
			if ( 'invoice' === $n['topic'] ) {
				$inv = $this->get_invoice( $n['id'] );
				return $inv['subscription_id'] ? $this->read_subscription( $inv['subscription_id'] ) : array( 'kind' => 'ignored', 'why' => 'not_found' );
			}
			return array( 'kind' => 'ignored', 'why' => 'topic' );
		} catch ( MercadoPago_Error $e ) {
			if ( 404 === $e->status ) {
				return array( 'kind' => 'ignored', 'why' => 'not_found' );
			}
			throw $e;
		}
	}

	// ── Lo que se manda (puro) ──────────────────────────────────────────

	public static function checkout_body( array $i ): array {
		if ( ! preg_match( '/^[A-Za-z0-9_-]{1,64}$/', (string) $i['reference'] ) ) {
			self::invalid( 'La referencia sólo puede llevar letras, números, guiones y guiones bajos (máximo 64).' );
		}
		if ( ! ( $i['amount'] > 0 ) ) {
			self::invalid( 'El monto tiene que ser mayor que cero.' );
		}
		$title = trim( (string) $i['title'] );
		$body  = array(
			'items'              => array(
				array(
					'id'          => (string) ( $i['item_id'] ?? $i['reference'] ),
					'title'       => '' === $title ? 'Pago' : self::cut( $title, 250 ),
					'quantity'    => (int) ( $i['quantity'] ?? 1 ),
					'unit_price'  => round( (float) $i['amount'], 2 ),
					'currency_id' => strtoupper( $i['currency'] ),
				),
			),
			'external_reference' => $i['reference'],
			'metadata'           => array_merge( $i['metadata'] ?? array(), array( 'reference' => $i['reference'] ) ),
		);
		if ( ! empty( $i['payer_email'] ) && filter_var( $i['payer_email'], FILTER_VALIDATE_EMAIL ) ) {
			$body['payer'] = array( 'email' => $i['payer_email'] );
		}
		if ( ! empty( $i['return_url'] ) && 0 === strpos( $i['return_url'], 'https://' ) ) {
			$body['back_urls']   = array( 'success' => $i['return_url'], 'pending' => $i['return_url'], 'failure' => $i['return_url'] );
			$body['auto_return'] = 'approved';
		}
		if ( ! empty( $i['notification_url'] ) && 0 === strpos( $i['notification_url'], 'https://' ) ) {
			if ( strlen( $i['notification_url'] ) > 248 ) {
				self::invalid( 'La URL de avisos no puede pasar de 248 caracteres.' );
			}
			$body['notification_url'] = $i['notification_url'] . ( false === strpos( $i['notification_url'], '?' ) ? '?' : '&' ) . 'source_news=webhooks';
		}
		if ( ! empty( $i['expires_at'] ) ) {
			$body['expires']            = true;
			$body['expiration_date_to'] = self::iso( (int) $i['expires_at'] );
		}
		if ( ! empty( $i['marketplace_fee'] ) ) {
			$body['marketplace_fee'] = round( (float) $i['marketplace_fee'], 2 );
		}
		return $body;
	}

	public static function subscription_body( array $i, int $now ): array {
		$ref = (string) $i['reference'];
		if ( '' === $ref || strlen( $ref ) > 255 || filter_var( $ref, FILTER_VALIDATE_EMAIL ) ) {
			self::invalid( 'La referencia de la suscripción no es válida: hasta 255 caracteres y sin datos personales.' );
		}
		if ( ! filter_var( $i['payer_email'], FILTER_VALIDATE_EMAIL ) ) {
			self::invalid( 'Hace falta un correo válido de quien va a pagar.' );
		}
		if ( ! ( $i['amount'] > 0 ) ) {
			self::invalid( 'El monto tiene que ser mayor que cero.' );
		}
		if ( 0 !== strpos( $i['back_url'], 'https://' ) && ! preg_match( '#^http://(localhost|127\.0\.0\.1)#', $i['back_url'] ) ) {
			self::invalid( 'La página de vuelta tiene que ser https.' );
		}
		$frequency = (int) $i['frequency'];
		if ( $frequency < 1 ) {
			self::invalid( 'La frecuencia tiene que ser un número entero.' );
		}
		$auto  = array(
			'frequency'          => $frequency,
			'frequency_type'     => 'days' === $i['frequency_type'] ? 'days' : 'months',
			'transaction_amount' => round( (float) $i['amount'], 2 ),
			'currency_id'        => strtoupper( $i['currency'] ),
		);
		$start = (int) ( $i['start_at'] ?? 0 );
		if ( $start > $now + 60 ) { // en pasado la rechaza; sin fecha, cobra al autorizar
			if ( $start > $now + 730 * self::DAY ) {
				self::invalid( 'El primer cobro no puede quedar a más de 2 años.' );
			}
			$auto['start_date'] = self::iso( $start );
		}
		if ( ! empty( $i['cycles'] ) ) {
			if ( $i['cycles'] < 1 || $i['cycles'] > 99 ) {
				self::invalid( 'La cantidad de cobros va de 1 a 99.' );
			}
			$auto['repetitions'] = (int) $i['cycles'];
		}
		if ( ! empty( $i['billing_day'] ) ) {
			if ( 'months' !== $auto['frequency_type'] || 1 !== $frequency ) {
				self::invalid( 'El día fijo de cobro sólo existe en suscripciones de cada mes.' );
			}
			if ( $i['billing_day'] < 1 || $i['billing_day'] > 28 ) {
				self::invalid( 'El día de cobro va del 1 al 28.' );
			}
			$auto['billing_day'] = (int) $i['billing_day'];
		}
		$title = trim( preg_replace( '/\s+/u', ' ', (string) $i['title'] ) );
		return array(
			'reason'             => '' === $title ? 'Suscripción' : self::cut( $title, 60 ),
			'external_reference' => $ref,
			'payer_email'        => strtolower( trim( $i['payer_email'] ) ),
			'auto_recurring'     => $auto,
			'back_url'           => $i['back_url'],
			'status'             => 'pending',
		);
	}

	// ── Lo que llega (puro) ─────────────────────────────────────────────

	/** Lo que no es aprobado, rechazado, cancelado ni devuelto TODAVÍA NO ES DINERO. */
	public static function payment_state( ?string $status ): string {
		$map = array(
			'approved'     => 'approved',
			'refunded'     => 'refunded',
			'charged_back' => 'refunded',
			'rejected'     => 'rejected',
			'cancelled'    => 'cancelled',
			'canceled'     => 'cancelled',
		);
		return $map[ (string) $status ] ?? 'pending';
	}

	public static function parse_payment( array $j ): array {
		$raw = (string) ( $j['status'] ?? 'pending' );
		return array(
			'id'              => (string) ( $j['id'] ?? '' ),
			'state'           => self::payment_state( $raw ),
			'raw_status'      => $raw,
			'detail'          => $j['status_detail'] ?? null,
			'reason'          => self::rejection_text( $j['status_detail'] ?? null ),
			'amount'          => (float) ( $j['transaction_amount'] ?? 0 ),
			'refunded_amount' => (float) ( $j['transaction_amount_refunded'] ?? 0 ),
			'chargeback'      => 'charged_back' === $raw,
			'currency'        => strtoupper( (string) ( $j['currency_id'] ?? '' ) ),
			'reference'       => isset( $j['external_reference'] ) ? (string) $j['external_reference'] : null,
			'subscription_id' => $j['metadata']['preapproval_id'] ?? ( $j['point_of_interaction']['transaction_data']['subscription_id'] ?? null ),
			'method'          => self::method_text( $j['payment_type_id'] ?? null, $j['payment_method_id'] ?? null ),
			'payer_email'     => $j['payer']['email'] ?? null,
			'paid_at'         => self::ts( $j['date_approved'] ?? null ),
			'updated_at'      => self::ts( $j['date_last_updated'] ?? null ),
			'live'            => false !== ( $j['live_mode'] ?? true ),
		);
	}

	public static function parse_subscription( array $j ): array {
		$auto   = $j['auto_recurring'] ?? array();
		$sum    = $j['summarized'] ?? array();
		$status = $j['status'] ?? '';
		$name   = trim( ( $j['payer_first_name'] ?? '' ) . ' ' . ( $j['payer_last_name'] ?? '' ) );
		return array(
			'id'              => (string) ( $j['id'] ?? '' ),
			'status'          => in_array( $status, array( 'authorized', 'paused', 'cancelled' ), true ) ? $status : 'pending',
			'init_point'      => $j['init_point'] ?? null,
			'reference'       => isset( $j['external_reference'] ) ? (string) $j['external_reference'] : null,
			'title'           => $j['reason'] ?? null,
			'plan_id'         => $j['preapproval_plan_id'] ?? null,
			'payer_id'        => isset( $j['payer_id'] ) ? (string) $j['payer_id'] : null,
			'payer_email'     => ! empty( $j['payer_email'] ) ? strtolower( $j['payer_email'] ) : null,
			'payer_name'      => '' === $name ? null : $name,
			'amount'          => (float) ( $auto['transaction_amount'] ?? 0 ),
			'currency'        => strtoupper( (string) ( $auto['currency_id'] ?? '' ) ),
			'frequency'       => max( 1, (int) ( $auto['frequency'] ?? 1 ) ),
			'frequency_type'  => 'days' === ( $auto['frequency_type'] ?? '' ) ? 'days' : 'months',
			'start_at'        => self::ts( $auto['start_date'] ?? null ),
			'end_at'          => self::ts( $auto['end_date'] ?? null ),
			'next_payment_at' => self::ts( $j['next_payment_date'] ?? null ),
			'created_at'      => self::ts( $j['date_created'] ?? null ),
			'updated_at'      => self::ts( $j['last_modified'] ?? null ),
			'summary'         => array(
				'charged'     => (int) ( $sum['charged_quantity'] ?? 0 ),
				'last_at'     => self::ts( $sum['last_charged_date'] ?? null ),
				'last_amount' => isset( $sum['last_charged_amount'] ) ? (float) $sum['last_charged_amount'] : null,
				'semaphore'   => $sum['semaphore'] ?? null,
			),
		);
	}

	public static function parse_invoice( array $j ): array {
		$p      = $j['payment'] ?? null;
		$status = $j['status'] ?? '';
		return array(
			'id'              => (string) ( $j['id'] ?? '' ),
			'subscription_id' => $j['preapproval_id'] ?? null,
			'status'          => in_array( $status, array( 'recycling', 'processed', 'cancelled' ), true ) ? $status : 'scheduled',
			'amount'          => (float) ( $j['transaction_amount'] ?? 0 ),
			'currency'        => strtoupper( (string) ( $j['currency_id'] ?? '' ) ),
			'debit_at'        => self::ts( $j['debit_date'] ?? null ),
			'attempt'         => isset( $j['retry_attempt'] ) ? (int) $j['retry_attempt'] : null,
			'payment_id'      => isset( $p['id'] ) ? (string) $p['id'] : null,
			'payment_state'   => isset( $p['status'] ) ? self::payment_state( $p['status'] ) : null,
			'payment_reason'  => self::rejection_text( $p['status_detail'] ?? null ),
		);
	}

	// ── Avisos (webhooks) ───────────────────────────────────────────────

	/**
	 * De un aviso sólo se saca QUÉ mirar: tema e id. OJO: PHP convierte el
	 * parámetro `data.id` de la URL en `$_GET['data_id']`.
	 *
	 * @return array{topic:string, raw_topic:string, id:string}|null
	 */
	public static function parse_notice( array $query, array $body ): ?array {
		$topics = array(
			'payment'                         => 'payment',
			'subscription_preapproval'        => 'subscription',
			'preapproval'                     => 'subscription',
			'subscription_authorized_payment' => 'invoice',
			'authorized_payment'              => 'invoice',
		);
		$raw      = (string) ( $query['type'] ?? $query['topic'] ?? $body['type'] ?? $body['topic'] ?? '' );
		$resource = isset( $body['resource'] ) && is_string( $body['resource'] ) ? basename( strtok( $body['resource'], '?' ) ) : '';
		$data_id  = is_array( $body['data'] ?? null ) ? ( $body['data']['id'] ?? null ) : null;
		$id       = $query['data_id'] ?? $query['data.id'] ?? $query['id'] ?? $data_id ?? $resource;
		$id       = is_scalar( $id ) ? (string) $id : '';
		if ( '' === $raw || ! preg_match( '/^[A-Za-z0-9_-]{1,64}$/', $id ) ) {
			return null;
		}
		return array( 'topic' => $topics[ $raw ] ?? 'other', 'raw_topic' => $raw, 'id' => $id );
	}

	/**
	 * ok | bad | missing | no_secret. La firma cubre el id, el x-request-id y la
	 * hora — NO el cuerpo: una firma buena no autoriza a creerle al cuerpo.
	 */
	public static function verify_signature( ?string $signature, ?string $request_id, ?string $data_id, ?string $secret ): string {
		if ( ! $secret ) {
			return 'no_secret';
		}
		if ( ! $signature ) {
			return 'missing';
		}
		$parts = array();
		foreach ( explode( ',', $signature ) as $chunk ) {
			$kv = explode( '=', $chunk, 2 );
			if ( 2 === count( $kv ) ) {
				$parts[ trim( $kv[0] ) ] = trim( $kv[1] );
			}
		}
		if ( empty( $parts['ts'] ) || empty( $parts['v1'] ) ) {
			return 'bad';
		}
		$manifest = ( $data_id ? 'id:' . strtolower( $data_id ) . ';' : '' ) . ( $request_id ? 'request-id:' . $request_id . ';' : '' ) . 'ts:' . $parts['ts'] . ';';
		return hash_equals( hash_hmac( 'sha256', $manifest, $secret ), $parts['v1'] ) ? 'ok' : 'bad';
	}

	/**
	 * Un cobro de una vez: qué pasa cuando llega un pago. null = nada cambia.
	 * Llamarlo con la fila BLOQUEADA y guardar en la misma transacción.
	 *
	 * @param array $row status (pending|paid|mismatch|rejected|cancelled|refunded), amount, currency, payment_id.
	 */
	public static function apply_payment( array $row, array $p ): ?array {
		$settled = in_array( $row['status'], array( 'paid', 'mismatch', 'refunded' ), true );
		if ( $settled && $row['payment_id'] && $row['payment_id'] !== $p['id'] ) {
			return 'approved' === $p['state'] ? array( 'status' => $row['status'], 'payment_id' => $row['payment_id'], 'duplicate' => true ) : null;
		}
		$status = 'approved' === $p['state'] ? 'paid' : $p['state'];
		if ( 'paid' === $status ) {
			$same = '' === $p['currency'] || strtoupper( $row['currency'] ) === $p['currency'];
			if ( ! $same || $p['amount'] + 0.005 < (float) $row['amount'] ) {
				$status = 'mismatch';
			}
		}
		if ( $settled && 'refunded' !== $status ) {
			return null;
		}
		if ( $status === $row['status'] && $row['payment_id'] === $p['id'] ) {
			return null;
		}
		return array( 'status' => $status, 'payment_id' => $p['id'], 'duplicate' => false );
	}

	// ── Textos ──────────────────────────────────────────────────────────

	public static function rejection_text( ?string $detail ): ?string {
		$map = array(
			'cc_rejected_insufficient_amount'      => 'fondos insuficientes',
			'cc_rejected_bad_filled_card_number'   => 'número de tarjeta incorrecto',
			'cc_rejected_bad_filled_security_code' => 'código de seguridad incorrecto',
			'cc_rejected_bad_filled_date'          => 'fecha de vencimiento incorrecta',
			'cc_rejected_bad_filled_other'         => 'datos de la tarjeta incorrectos',
			'cc_rejected_call_for_authorize'       => 'el banco pide que autorices el pago',
			'cc_rejected_card_disabled'            => 'tarjeta deshabilitada',
			'cc_rejected_duplicated_payment'       => 'pago duplicado',
			'cc_rejected_high_risk'                => 'rechazado por seguridad',
			'cc_rejected_blacklist'                => 'rechazado por seguridad',
			'cc_rejected_invalid_installments'     => 'la tarjeta no admite esas cuotas',
			'cc_rejected_max_attempts'             => 'demasiados intentos',
			'cc_rejected_other_reason'             => 'el banco rechazó el pago',
		);
		if ( ! $detail ) {
			return null;
		}
		return $map[ $detail ] ?? ( 0 === strpos( $detail, 'cc_rejected' ) ? 'el banco rechazó el pago' : null );
	}

	public static function method_text( ?string $type, ?string $method ): ?string {
		$methods = array( 'pse' => 'PSE', 'efecty' => 'Efecty', 'nequi' => 'Nequi', 'daviplata' => 'Daviplata', 'account_money' => 'Dinero en Mercado Pago', 'pix' => 'Pix', 'oxxo' => 'OXXO', 'rapipago' => 'Rapipago', 'pagofacil' => 'Pago Fácil' );
		$types   = array( 'credit_card' => 'Tarjeta de crédito', 'debit_card' => 'Tarjeta débito', 'prepaid_card' => 'Tarjeta prepago', 'ticket' => 'Efectivo', 'atm' => 'Cajero', 'bank_transfer' => 'Transferencia', 'account_money' => 'Dinero en Mercado Pago', 'digital_wallet' => 'Billetera digital' );
		return $methods[ (string) $method ] ?? ( $types[ (string) $type ] ?? $method );
	}

	public static function error_text( int $status, array $j ): string {
		if ( 401 === $status || 403 === $status ) {
			$code = (string) ( $j['code'] ?? $j['error'] ?? '' );
			return 0 === strpos( $code, 'rejected_by_regulations' )
				? 'Mercado Pago pide completar la verificación de datos de la cuenta que cobra.'
				: 'Mercado Pago rechazó la credencial: puede que la hayan cambiado o revocado.';
		}
		$cause = array();
		foreach ( (array) ( $j['cause'] ?? array() ) as $c ) {
			if ( is_array( $c ) ) {
				$cause[] = (string) ( $c['description'] ?? $c['code'] ?? '' );
			}
		}
		$detail = trim( implode( '; ', array_filter( $cause ) ) );
		$detail = '' !== $detail ? $detail : (string) ( $j['message'] ?? $j['error'] ?? '' );
		return 'Mercado Pago respondió ' . $status . ( '' !== $detail ? ': ' . self::cut( $detail, 300 ) : '' ) . '.';
	}

	/** Referencia aleatoria tuya: la llave que une el cobro con el pago. */
	public static function new_reference( string $prefix ): string {
		return $prefix . '_' . rtrim( strtr( base64_encode( random_bytes( 12 ) ), '+/', '-_' ), '=' );
	}

	private static function iso( int $ts ): string {
		return gmdate( 'Y-m-d\TH:i:s.000\Z', $ts );
	}
	private static function ts( $v ): ?int {
		$t = is_string( $v ) ? strtotime( $v ) : false;
		return false === $t ? null : $t;
	}
	private static function cut( string $s, int $max ): string {
		// Por caracteres y no por bytes: cortar una «ñ» a la mitad rompe el JSON.
		if ( preg_match_all( '/./us', $s, $m ) <= $max ) {
			return $s;
		}
		return rtrim( implode( '', array_slice( $m[0], 0, $max - 1 ) ) ) . '…';
	}
	private static function invalid( string $message ): void {
		throw new MercadoPago_Error( $message, 400 );
	}
}
