# En un plugin de WordPress

Los tres archivos de `assets/php/` van en `includes/`, y `mysql.sql` al lado. Probado con PHP 8.3 y
MariaDB 10.11 sobre un `$wpdb` mínimo, **no dentro de un WordPress completo**: la ruta REST y el cron
de abajo hay que comprobarlos en el sitio de prueba. La sintaxis es de PHP 7.4.

**Renombrar las clases** con el prefijo del plugin (`MercadoPago_Client` → `MiPlugin_MP_Client`) en los tres
archivos: dos plugins con esta skill en el mismo sitio darían un error fatal.

```php
function mi_plugin_mp(): MercadoPago_WP_Service {
	static $s = null;
	if ( null === $s ) {
		global $wpdb;
		$token  = mi_plugin_token(); // '' mientras no lo carguen
		$client = $token ? new MercadoPago_Client( $token, array( 'transport' => array( 'MercadoPago_Client', 'wp_transport' ) ) ) : null;
		$s      = new MercadoPago_WP_Service( $wpdb, $client, array( 'webhook_secret' => mi_plugin_secreto() ) );
	}
	return $s;
}

register_activation_hook( __FILE__, function () {
	mi_plugin_mp()->install( __DIR__ . '/includes/mysql.sql' );
	if ( ! wp_next_scheduled( 'mi_plugin_mp_revisar' ) ) {
		wp_schedule_event( time(), 'mi_plugin_5min', 'mi_plugin_mp_revisar' );
	}
} );
register_deactivation_hook( __FILE__, fn() => wp_clear_scheduled_hook( 'mi_plugin_mp_revisar' ) );
add_filter( 'cron_schedules', function ( $s ) {
	$s['mi_plugin_5min'] = array( 'interval' => 300, 'display' => 'Cada 5 minutos' );
	return $s;
} );
add_action( 'mi_plugin_mp_revisar', fn() => mi_plugin_mp()->review_due() );
add_action( 'rest_api_init', fn() => mi_plugin_mp()->register_route( 'mi-plugin/v1' ) );
// Webhook: https://sitio.com/wp-json/mi-plugin/v1/mercadopago
```

Con `$client` en `null` se instalan las tablas igual y un aviso contesta 500 (Mercado Pago lo reintenta).

## Lo propio de WordPress

- **WP-Cron sólo corre con visitas.** En un sitio con poco tráfico la revisión no corre: usar el cron
  del servidor (`DISABLE_WP_CRON` + `wp-cron.php` cada 5 minutos) o Action Scheduler, si está WooCommerce.
- **`$wpdb` no lanza errores**: `insert` y `update` devuelven `false`. El servicio lo revisa y lanza; sin
  eso un fallo de la base contesta 200 y el aviso se pierde.
- **InnoDB**: MyISAM ignora transacciones y bloqueos sin avisar. `SHOW TABLE STATUS` lo muestra.
- **Fechas**: guardar con `gmdate()`; nunca `current_time('mysql')` (es la hora del sitio). Mostrar con
  `wp_date( get_option('date_format'), $ts )`.
- **El token**: en `wp-config.php` como constante, o en una opción **con autoload desactivado** y cifrada.
  Jamás en `wp_localize_script`.
- **Actualizar tablas** en versiones nuevas: guardar la versión del esquema en una opción y correr los
  `ALTER` al cargar el admin; la activación no se dispara al actualizar un plugin.
- **Desinstalar**: antes de borrar datos, avisar que las suscripciones vivas **siguen cobrando** en Mercado
  Pago hasta cancelarlas.
- Rutas de acción del admin (cambiar precio, cancelar, reembolsar): `current_user_can()` + nonce.

## Lo que bloquea el webhook

| Quién | Qué hacer |
|---|---|
| Wordfence, iThemes, el firewall del hosting | permitir la ruta `/wp-json/mi-plugin/v1/mercadopago` (por URL, no por IP: cambian) |
| Cloudflare | regla que salte el desafío de bots para esa ruta |
| Plugins que cierran la REST API a visitantes | excepción para ese espacio de nombres |
| Caché de página (LiteSpeed, WP Rocket) | es POST: no se guarda, pero la **página de vuelta** sí → excluirla |
| Mantenimiento / «próximamente» | contesta 503: Mercado Pago reintenta, y la revisión lo trae |

`scripts/enviar-aviso.mjs` dice en segundos si llega.

## Con WooCommerce

Si la tienda ya usa el plugin oficial de Mercado Pago para WooCommerce, **no duplicarlo**: resuelve los
pedidos. Esta skill sirve para lo que ese plugin no hace (tus planes, tus mensualidades, tu cuenta de
cliente). Dos integraciones con la misma aplicación reciben los avisos de las dos: la tuya ignora
lo que no reconoce, así que conviene **una aplicación de Mercado Pago por integración**.
