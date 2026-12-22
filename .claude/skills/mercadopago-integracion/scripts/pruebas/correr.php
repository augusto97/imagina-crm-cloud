<?php
/** Lo llama `php.test.mjs`: recibe el caso por la entrada y responde JSON. */
error_reporting( E_ALL );
set_error_handler(
	static function ( $no, $msg, $file, $line ) {
		throw new ErrorException( $msg, 0, $no, $file, $line );
	}
);
require __DIR__ . '/../../assets/php/mercadopago.php';
require __DIR__ . '/../../assets/php/suscripciones.php';

$in      = json_decode( stream_get_contents( STDIN ), true );
$pruebas = 0;
$fallas  = array();
function igual( $espera, $real, string $que ): void {
	global $pruebas, $fallas;
	++$pruebas;
	if ( $espera !== $real && count( $fallas ) < 10 ) {
		$fallas[] = $que . ' · se esperaba ' . json_encode( $espera ) . ' y dio ' . json_encode( $real );
	}
}
function falla_con( callable $fn, string $texto, string $que ): void {
	try {
		$fn();
		igual( 'un error', 'nada', $que );
	} catch ( MercadoPago_Error $e ) {
		igual( true, '' === $texto || false !== strpos( $e->getMessage(), $texto ), $que . ': ' . $e->getMessage() );
	}
}
/** 1000 y 1000.0 son el mismo monto; las claves pueden venir en otro orden. */
function normal( $v ) {
	if ( is_array( $v ) ) {
		ksort( $v );
		return array_map( 'normal', $v );
	}
	return is_int( $v ) ? (float) $v : $v;
}

if ( 'motor' === $in['caso'] ) {
	$S = 'MercadoPago_Subscriptions';
	foreach ( $in['stories'] as $n => $story ) {
		$state = $S::new_state( $story['init'] );
		foreach ( $story['steps'] as $i => $step ) {
			$state['paused_by_us'] = $step['pausedByUs'];
			$reading               = $step['raw'] ? array(
				'subscription' => MercadoPago_Client::parse_subscription( $step['raw'] ),
				'invoices'     => null === $step['invoices'] ? null : array_map( array( 'MercadoPago_Client', 'parse_invoice' ), $step['invoices'] ),
			) : null;
			$change = $S::reconcile( $state, $reading, $step['now'] );
			$state  = $change['state'];
			$got    = array(
				'state'  => $state,
				'events' => array_map(
					static function ( $e ) {
						return array( $e['event'], $e['charge']['payment_id'] ?? null );
					},
					$change['events']
				),
				'access' => $S::has_access( $state, $step['now'] ),
				'review' => $S::review_every( $state, (int) $story['start'], $step['now'] ),
			);
			igual( json_encode( normal( $step['expected'] ) ), json_encode( normal( $got ) ), "historia $n, paso $i" );
		}
	}
} else {
	$M  = 'MercadoPago_Client';
	$S  = 'MercadoPago_Subscriptions';
	$mp = new MercadoPago_Client( 'APP_USR-prueba', array( 'base_url' => $in['url'] ) );
	$sim = static function ( string $path, array $body ) use ( $in ) {
		$r = MercadoPago_Client::curl_transport( 'POST', $in['url'] . '/__sim/' . $path, array( 'Content-Type' => 'application/json' ), json_encode( $body ), 20 );
		return json_decode( $r['body'], true );
	};
	igual( 'MCO', $mp->account()['country'], 'cuenta' );
	falla_con( static function () use ( $in ) { ( new MercadoPago_Client( 'x', array( 'base_url' => $in['url'] ) ) )->account(); }, 'credencial', 'token malo' );
	falla_con( static function () { ( new MercadoPago_Client( 'x', array( 'base_url' => 'http://127.0.0.1:1' ) ) )->account(); }, 'comunicarnos', 'sin red' );

	// Pago de una vez.
	$ref = $M::new_reference( 'cobro' );
	igual( 1, preg_match( '/^cobro_[A-Za-z0-9_-]{16}$/', $ref ), 'referencia' );
	$co = $mp->create_checkout( array( 'reference' => $ref, 'title' => 'Año de soporte', 'amount' => 50000, 'currency' => 'cop' ) );
	igual( true, 0 === strpos( $co['url'], 'http' ), 'link' );
	$row  = array( 'status' => 'pending', 'amount' => '50000.00', 'currency' => 'COP', 'payment_id' => null );
	$bad  = $sim( 'pagar', array( 'reference' => $ref, 'status' => 'rejected' ) )['payment'];
	$good = $sim( 'pagar', array( 'reference' => $ref ) )['payment'];
	$all  = $mp->payments_by_reference( $ref );
	igual( array( 'approved', 'rejected' ), array_column( $all, 'state' ), 'búsqueda por referencia' );
	igual( 'fondos insuficientes', $all[1]['reason'], 'motivo' );
	igual( array( 'status' => 'rejected', 'payment_id' => (string) $bad['id'], 'duplicate' => false ), $M::apply_payment( $row, $all[1] ), 'rechazado' );
	igual( array( 'status' => 'paid', 'payment_id' => (string) $good['id'], 'duplicate' => false ), $M::apply_payment( $row, $all[0] ), 'pagado' );
	$paid = array_merge( $row, array( 'status' => 'paid', 'payment_id' => $all[0]['id'] ) );
	igual( null, $M::apply_payment( $paid, $all[0] ), 'el mismo aviso otra vez' );
	igual( null, $M::apply_payment( $paid, $all[1] ), 'un rechazo tarde no despaga' );
	igual( true, $M::apply_payment( $paid, array_merge( $all[0], array( 'id' => '9' ) ) )['duplicate'], 'pagó dos veces' );
	igual( 'mismatch', $M::apply_payment( $row, array_merge( $all[0], array( 'amount' => 10.0 ) ) )['status'], 'pagó menos' );
	$mp->refund( $all[0]['id'], 'k1', 1000 );
	igual( array( 'approved', 1000.0 ), array( $mp->get_payment( $all[0]['id'] )['state'], $mp->get_payment( $all[0]['id'] )['refunded_amount'] ), 'reembolso parcial' );
	$mp->refund( $all[0]['id'], 'k2' );
	igual( 'refunded', $M::apply_payment( $paid, $mp->get_payment( $all[0]['id'] ) )['status'], 'reembolso total' );
	igual( 2, count( $mp->payments_updated( 2 ) ), 'revisión' );

	// Suscripción completa.
	$ref   = $M::new_reference( 'sus' );
	$base  = array( 'reference' => $ref, 'title' => str_repeat( 'ñ', 80 ), 'amount' => 30000, 'currency' => 'COP', 'frequency' => 1, 'frequency_type' => 'months', 'payer_email' => 'ana@test.com', 'back_url' => 'https://app.test/volver' );
	$sub   = $mp->create_subscription( $base );
	$state = $S::new_state( $base );
	igual( 'pending', $sub['status'], 'por autorizar' );
	igual( str_repeat( 'ñ', 59 ) . '…', $sub['title'], 'el nombre se corta por letras, no por bytes' );
	$sim( 'autorizar', array( 'id' => $sub['id'] ) );
	$paid = $sim( 'cobrar', array( 'id' => $sub['id'] ) );
	foreach ( array( array( 'subscription', $sub['id'] ), array( 'invoice', $paid['invoice']['id'] ), array( 'payment', $paid['payment']['id'] ) ) as $k => $n ) {
		$r = $mp->resolve_notice( array( 'topic' => $n[0], 'raw_topic' => '', 'id' => (string) $n[1] ) );
		igual( 'subscription', $r['kind'], "aviso {$n[0]}" );
		$change = $S::reconcile( $state, $r, time() );
		igual( 0 === $k ? array( 'activated', 'charged' ) : array(), array_column( $change['events'], 'event' ), "eventos del aviso {$n[0]}" );
		$state = $change['state'];
	}
	igual( array( 'active', 1 ), array( $state['status'], $state['charges_paid'] ), 'al día' );
	igual( 'not_found', $mp->resolve_notice( array( 'topic' => 'payment', 'raw_topic' => 'payment', 'id' => '12345' ) )['why'], 'id inventado' );
	igual( 45000.0, $mp->change_subscription_amount( $sub['id'], 45000, 'COP' )['amount'], 'cambio de valor' );
	igual( 'paused', $mp->pause_subscription( $sub['id'] )['status'], 'pausa' );
	falla_con( static function () use ( $mp, $sub ) { $mp->change_subscription_amount( $sub['id'], 1, 'COP' ); }, 'paused', 'pausada no cambia de valor' );
	$sim( 'falla', array( 'path' => '/authorized_payments/search', 'status' => 400, 'conPagina' => true ) );
	igual( 1, count( $mp->invoices( $sub['id'] ) ), 'cuotas sin paginar' );
	$sim( 'falla', array( 'path' => '/authorized_payments/search', 'status' => 400, 'veces' => 2 ) );
	igual( null, $mp->read_subscription( $sub['id'] )['invoices'], 'cuotas no entregadas' );
	igual( $sub['id'], $mp->find_subscription( $ref, 'ana@test.com' )['id'], 'encontrarla después de una caída' );
	igual( 'cancelled', $mp->cancel_subscription( $sub['id'] )['status'], 'cancelar' );

	// Avisos y firma. PHP recibe `data.id` como `data_id`.
	parse_str( 'data.id=ABC&type=payment', $query );
	igual( array( 'topic' => 'payment', 'raw_topic' => 'payment', 'id' => 'ABC' ), $M::parse_notice( $query, array() ), 'aviso' );
	igual( null, $M::parse_notice( array( 'type' => 'payment', 'data_id' => '../x' ), array() ), 'id raro' );
	igual( '99', $M::parse_notice( array(), array( 'topic' => 'payment', 'resource' => 'https://api.mercadopago.com/v1/payments/99' ) )['id'], 'IPN' );
	$firma = 'ts=1,v1=' . hash_hmac( 'sha256', 'id:abc;request-id:r;ts:1;', 'clave' );
	igual( array( 'ok', 'bad', 'missing', 'no_secret' ), array( $M::verify_signature( $firma, 'r', 'ABC', 'clave' ), $M::verify_signature( $firma, 'z', 'ABC', 'clave' ), $M::verify_signature( null, 'r', 'ABC', 'clave' ), $M::verify_signature( $firma, 'r', 'ABC', '' ) ), 'firma' );

	// Lo que Mercado Pago rechazaría falla antes de llamar.
	foreach ( array( array( 'amount' => 0 ), array( 'payer_email' => 'no' ), array( 'cycles' => 100 ), array( 'billing_day' => 31 ), array( 'start_at' => time() + 800 * 86400 ), array( 'back_url' => 'http://a.co' ) ) as $k => $o ) {
		falla_con( static function () use ( $M, $base, $o ) { $M::subscription_body( array_merge( $base, $o ), time() ); }, '', "validación $k" );
	}
	falla_con( static function () use ( $M ) { $M::checkout_body( array( 'reference' => 'p:1', 'title' => 'x', 'amount' => 1, 'currency' => 'COP' ) ); }, 'referencia', 'referencia con dos puntos' );
	igual( '2026-02-28', gmdate( 'Y-m-d', $S::add_period( gmmktime( 9, 0, 0, 1, 31, 2026 ), 1, 'months' ) ), 'fin de mes' );
}
echo json_encode( array( 'pruebas' => $pruebas, 'fallas' => $fallas ) );
