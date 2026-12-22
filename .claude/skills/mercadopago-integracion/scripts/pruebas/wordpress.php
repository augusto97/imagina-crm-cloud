<?php
/** Lo llama `bases.test.mjs`: el servicio de WordPress con un `$wpdb` mínimo sobre MySQL de verdad. */
error_reporting( E_ALL );
mysqli_report( MYSQLI_REPORT_OFF );
require __DIR__ . '/../../assets/php/mercadopago.php';
require __DIR__ . '/../../assets/php/suscripciones.php';
require __DIR__ . '/../../assets/php/servicio-wordpress.php';

/** Lo justo de la clase real: `prepare`, lecturas y `insert/update/delete` con null, que NO lanzan. */
class Mini_WPDB {
	public $prefix     = 'wp_';
	public $last_error = '';
	private $c;
	public function __construct( array $d ) {
		$this->c = new mysqli( $d[0], $d[2], $d[3], $d[4], (int) $d[1] );
		$this->c->set_charset( 'utf8mb4' );
	}
	public function prepare( string $sql, ...$args ): string {
		return preg_replace_callback(
			'/%([sd])/',
			function ( $m ) use ( &$args ) {
				$v = array_shift( $args );
				return 'd' === $m[1] ? (string) (int) $v : $this->lit( (string) $v );
			},
			$sql
		);
	}
	private function lit( $v ): string {
		return null === $v ? 'NULL' : "'" . $this->c->real_escape_string( (string) $v ) . "'";
	}
	public function query( string $sql ) {
		$r                = $this->c->query( $sql );
		$this->last_error = $this->c->error;
		return false === $r ? false : ( true === $r ? $this->c->affected_rows : $r );
	}
	public function get_results( string $sql, $how = null ): array {
		$r = $this->query( $sql );
		return $r instanceof mysqli_result ? $r->fetch_all( MYSQLI_ASSOC ) : array();
	}
	public function get_row( string $sql, $how = null ) {
		return $this->get_results( $sql )[0] ?? null;
	}
	public function get_col( string $sql ): array {
		return array_map( 'current', $this->get_results( $sql ) );
	}
	public function get_var( string $sql ) {
		return $this->get_col( $sql )[0] ?? null;
	}
	private function pairs( array $d, string $glue ): string {
		$out = array();
		foreach ( $d as $k => $v ) {
			$out[] = "`$k` = " . $this->lit( $v );
		}
		return implode( $glue, $out );
	}
	public function insert( string $t, array $d ) {
		return $this->query( "insert into `$t` set " . $this->pairs( $d, ', ' ) );
	}
	public function update( string $t, array $d, array $w ) {
		return $this->query( "update `$t` set " . $this->pairs( $d, ', ' ) . ' where ' . $this->pairs( $w, ' and ' ) );
	}
	public function delete( string $t, array $w ) {
		return $this->query( "delete from `$t` where " . $this->pairs( $w, ' and ' ) );
	}
}

list( , $url, $dsn, $do ) = $argv;
$a    = array_slice( $argv, 4 );
$wpdb = new Mini_WPDB( explode( ',', $dsn ) );
$skew = 'revisar' === $do ? (int) $a[0] : 0;
$svc  = new MercadoPago_WP_Service( $wpdb, new MercadoPago_Client( 'APP_USR-prueba', array( 'base_url' => $url ) ), array( 'clock' => static function () use ( $skew ) { return time() + $skew; } ) );
$out  = array();
switch ( $do ) {
	case 'instalar':
		$svc->install( __DIR__ . '/../../assets/sql/mysql.sql' );
		$svc->install( __DIR__ . '/../../assets/sql/mysql.sql' ); // dos veces: no hace nada
		break;
	case 'borrar':
		$wpdb->query( 'set foreign_key_checks = 0' );
		foreach ( array( 'charges', 'subscriptions', 'subscription_charges', 'events', 'notices', 'connections', 'otra' ) as $t ) {
			$wpdb->query( "drop table if exists wp_mp_$t" );
		}
		break;
	case 'sql':
		if ( false === $wpdb->query( $a[0] ) ) {
			fwrite( STDERR, $wpdb->last_error );
		}
		break;
	case 'aviso':
		parse_str( 'type=' . $a[0] . '&data.id=' . $a[1], $q );
		$out = $svc->handle_webhook( $q, array(), array() );
		break;
	case 'revisar':
		$out = $svc->review_due();
		break;
	case 'eventos':
		$out = array( 'events' => $wpdb->get_col( 'select event from wp_mp_events order by id' ), 'sub' => $wpdb->get_row( 'select * from wp_mp_subscriptions' ) );
}
echo json_encode( $out );
