# Credenciales, países y pruebas

## Las credenciales

Se sacan de **Tus integraciones → (tu aplicación)** en el panel de desarrolladores.

| Credencial | Dónde vive | Para qué |
|---|---|---|
| **Access Token** `APP_USR-…` | Servidor, cifrado | Todo lo de esta skill |
| Access Token `TEST-…` | Servidor de pruebas | Pagos de una vez de prueba. **No sirve para suscripciones** [doc] |
| **Public Key** | Navegador | Sólo si dibujas tu propio formulario de tarjeta (MercadoPago.js) |
| **Clave secreta** de los webhooks | Servidor, cifrada | Verificar `x-signature` |
| Client ID / Secret | Servidor | Sólo OAuth (cobrar a nombre de otros) |

Al guardar un token, comprobarlo con `account()` (`GET /users/me`) y mostrar de quién
es: atrapa el token mal copiado y la cuenta equivocada **antes** del primer cobro
[real]. Al devolverlo a la pantalla, sólo `…1234`.

401 o 403 = lo cambiaron o lo revocaron: marcar la conexión con el error y avisarle a
una persona. Reintentar no lo arregla.

## Países

| Sitio | País | Moneda | Suscripciones con débito [doc] |
|---|---|---|---|
| MCO | Colombia | COP | **No** |
| MLM | México | MXN | Sí |
| MLA | Argentina | ARS | Sí |
| MLC | Chile | CLP | Sí |
| MPE | Perú | PEN | Sí |
| MLB | Brasil | BRL | No |
| MLU | Uruguay | UYU | No |

La moneda tiene que ser la de la cuenta que cobra: otra da
`400 Invalid field -> auto_recurring.currency_id`. No hay cobro en dólares de verdad: los
países que aceptan USD en un link convierten a moneda local.

**Verificación de datos.** En Argentina, Brasil, Chile, Colombia y México la cuenta que cobra
tiene que tener sus datos verificados. Si no: 403
`rejected_by_regulations_collector_non_compliant` o 401
`rejected_by_regulations_processing_compliance`; y al crear una suscripción los dos se ven
como un **`400 Invalid request` sin más** [doc]. Si una cuenta nueva no puede crear nada
y los datos están bien, mirar esto primero.

## Tres niveles de prueba

### 1. El simulador (sin cuenta, todos los días)

```bash
node scripts/mp-simulado.mjs --puerto 4899 --webhook http://localhost:3000/webhooks/mercadopago --secreto clave
```

Apuntar el cliente con `baseUrl: 'http://localhost:4899'`, sólo cuando la app NO está en
producción: una variable de entorno que cambie a quién le hablas con el token es un
riesgo, así que en producción se ignora. Lo que hace el tiempo se pide:

```bash
curl -d '{"id":"<suscripción>"}'                        localhost:4899/__sim/autorizar
curl -d '{"id":"<suscripción>"}'                        localhost:4899/__sim/cobrar
curl -d '{"id":"…","resultado":"reintento"}'            localhost:4899/__sim/cobrar
curl -d '{"path":"/preapproval","status":503}'          localhost:4899/__sim/falla
```

### 2. Cuentas de prueba (antes de salir)

**Tus integraciones → (app) → Cuentas de prueba**: crear un **vendedor** y un **comprador**
del mismo país (hasta 15; piden un código de verificación de 6 dígitos que está ahí mismo) [doc].

- Entrar como el vendedor de prueba en una ventana de incógnito, crear **ahí** una
  aplicación y usar sus credenciales **de producción** (`APP_USR-…`). Es confuso pero es
  así: «producción» de una cuenta de prueba no mueve dinero real.
- Pagar como el comprador de prueba, en otra ventana de incógnito.
- Mezclar da `Both payer and collector must be real or test users`; países distintos,
  `Payer is associated with a different site`.
- En las suscripciones, el `payer_email` tiene que ser el **correo del comprador de prueba**.
- `scripts/verificar-cuenta.mjs` confirma si el token es de una cuenta de prueba.

Tarjetas de prueba de Colombia [doc] — CVV `123`, vence `11/30`, documento `123456789`:

| Tarjeta | Número |
|---|---|
| Mastercard crédito | 5254 1336 7440 3564 |
| Visa crédito | 4013 5406 8274 6260 |
| Visa débito | 4912 6840 6309 1904 |

El **nombre del titular** decide el resultado: `APRO` aprobado · `OTHE` rechazo general ·
`CONT` pendiente · `CALL` el banco pide autorizar · `FUND` sin fondos · `SECU` código malo ·
`EXPI` vencida · `FORM` error de formulario. Otros países: la página «Tarjetas de prueba».

Qué probar, como mínimo: pagar · rechazar y volver a pagar el mismo link · dejar pendiente ·
reembolsar desde el panel · autorizar una suscripción · verla cobrar · cambiar el valor ·
pausar · cancelar · apagar tu webhook, pagar, y ver que la revisión lo trae.

### 3. Un cobro real de poco monto

Uno de verdad, y su reembolso, antes de abrirlo a clientes. Es lo único
que prueba la cuenta, el dominio, el firewall y el webhook juntos. **Lo hace el usuario**,
no el asistente.

## Producción

Activar las credenciales de producción pide rubro y sitio web, y el sitio con HTTPS.
Mercado Pago mide la «calidad de integración» (mínimo 73) sobre un pago real [doc]; suma
puntos mandar datos del ítem, el correo del comprador, `external_reference`,
`notification_url`, `back_urls` y `statement_descriptor`.
