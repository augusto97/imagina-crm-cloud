# Avisos (webhooks)

## Configurar el panel

**Tus integraciones → (app) → Webhooks → Configurar notificaciones.**

1. **Modo productivo**: la URL https de tu webhook. La de prueba va en su propia pestaña.
2. Eventos: **Pagos** y, si hay suscripciones, **Planes y suscripciones**. Si se usan,
   también **Contracargos**.
3. Guardar: ahí aparece la **clave secreta**. Va en tu app, cifrada.
4. **Simular notificación**: manda un aviso firmado con un id inventado. Tu app tiene que
   contestar 200 y registrar «no existe» con la firma correcta [real]. Eso ya prueba la
   URL, el firewall y la clave.

En los pagos de una vez, `notification_url` en la preferencia le gana a la del panel. Las
**suscripciones no tienen ese campo**: sus avisos van a la URL del panel de la
**aplicación cuyo token creó la suscripción** [doc]. Una suscripción creada a mano en el
panel de Mercado Pago, o con el token de otra app, no te avisa: para ésas está la revisión.

Con credenciales `TEST-`, los pagos no avisan a `notification_url` [doc]: se prueba con la
URL del panel o con cuentas de prueba.

## Lo que llega

```
POST /webhooks/mercadopago?data.id=123456&type=payment
x-signature: ts=1742505638683,v1=ced36ab6d33566bb…
x-request-id: bb56a2f1-6aae-46ac-982e-9dcd3581d08e

{ "type": "payment", "action": "payment.updated", "data": { "id": "123456" }, … }
```

| Tema | Qué es | Qué se relee |
|---|---|---|
| `payment` | un pago creado o cambiado (también la cuota de una suscripción) | `/v1/payments/{id}` |
| `subscription_preapproval` | la suscripción: autorizada, pausada, cancelada, otra tarjeta | `/preapproval/{id}` |
| `subscription_authorized_payment` | una cuota: programada, cobrada, cada intento fallido | `/authorized_payments/{id}` |
| `subscription_preapproval_plan` | un plan de Mercado Pago | no se usa |
| `order` / `orders` | API de Orders | `/v1/orders/{id}` |
| `topic_chargebacks_wh` | contracargo | `/v1/chargebacks/{id}` |
| `mp-connect` | alguien vinculó o desvinculó su cuenta (OAuth) | — |

El formato viejo (**IPN**) trae `?topic=payment&id=…` y Mercado Pago lo está retirando; no
se puede validar con la clave secreta aunque traiga `x-signature` [doc]. Mandar
`?source_news=webhooks` en la `notification_url` evita recibir los dos formatos
[probado contra el simulador; no figura en la documentación actual].

`parseNotice` entiende los dos y descarta cualquier id que no sea alfanumérico: ese id va
a parar a una URL.

## La firma

HMAC-SHA256 en hexadecimal, con la clave secreta, sobre exactamente:

```
id:<data.id de la URL, en minúsculas>;request-id:<x-request-id>;ts:<ts>;
```

- Si falta una parte, se omite entera (sin dejar `request-id:;`).
- Comparar en tiempo constante (`timingSafeEqual`, `hash_equals`).
- **En PHP, `data.id` llega como `$_GET['data_id']`**: PHP cambia los puntos por guiones bajos.
- Un proxy o CDN que reescriba `x-request-id` rompe la firma: dejar pasar el original.
- `ts` viene a veces en segundos y a veces en milisegundos. No hace falta tolerancia de
  hora: repetir un aviso viejo sólo hace que se relea el estado actual.
- **No cubre el cuerpo.** Firma válida + cuerpo inventado es posible: por eso se relee.

Sin clave configurada (`no_secret`) el código procesa igual, porque releer ya protege; con
clave configurada, sin firma o con firma mala, no hace nada.

## Qué responder

Mercado Pago espera 22 segundos; sin un 200/201 reintenta cada 15 minutos, y después del
tercer intento cada vez más espaciado [doc].

| Situación | Respuesta | Por qué |
|---|---|---|
| Aplicado, sin cambios, o no es de esta app | 200 | nada más que hacer |
| Firma mala, cuerpo que no se entiende | 200 | reintentar no lo arregla; y no se le informa a quien prueba. (La documentación sugiere 401; también vale) |
| El id no existe (404 al releer) | 200 | es la simulación del panel |
| Mercado Pago no respondió, token rechazado, tu base falló | **500** | que lo mande de nuevo |

El trabajo es corto (una o dos lecturas y una transacción), así que puede hacerse antes de
contestar. Si se encola, contestar 200 **después** de que el id quedó en la cola durable.
Correos, facturas y demás no van en el webhook: se escriben como eventos y los atiende
otro trabajo (`modelo-de-datos.md`).

## La ruta

```ts
// Express / Fastify / Hono: lo mismo. Sin sesión, sin CSRF, con el cuerpo en JSON.
app.post('/webhooks/mercadopago', async (req, reply) => {
    const r = await handleWebhook(deps, { query: req.query, headers: req.headers, body: req.body });
    return reply.status(r.status).send();
});
```

```php
// PHP suelto
$r = $servicio->handle_webhook( $_GET, array(
	'x-signature'  => $_SERVER['HTTP_X_SIGNATURE'] ?? null,
	'x-request-id' => $_SERVER['HTTP_X_REQUEST_ID'] ?? null,
), (array) json_decode( file_get_contents( 'php://input' ), true ) );
http_response_code( $r['status'] );
```

Fuera de la autenticación, del CSRF y de la caché de página. Limitar por IP con margen
(una empresa con muchos cobros el día 1 recibe cientos juntos).

## «No me llegan los avisos»

En este orden:

1. `mp_notices` de tu base: ¿llegó algo? El panel de Mercado Pago muestra además el
   historial de entregas y la respuesta que recibió.
2. `node scripts/enviar-aviso.mjs https://tu-app.com/webhooks/mercadopago` con
   `MP_WEBHOOK_SECRET`: 403 = firewall, Cloudflare o plugin de seguridad; 3xx = la URL
   redirige (`www`, `http`, barra final): usar la final; 404 = ruta mal puesta.
3. ¿El evento está marcado? «Planes y suscripciones» es aparte de «Pagos».
4. ¿La URL está en la **misma aplicación** que creó el cobro, y en modo productivo?
5. ¿Firma «bad» en todos? La clave es de otra aplicación, o de la pestaña de prueba.
6. Mientras tanto la revisión periódica mantiene todo al día: por eso existe.
