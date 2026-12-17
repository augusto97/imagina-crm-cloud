# Webhooks de eventos (Imagina Base → otra app)

En vez de preguntar cada rato «¿hay algo nuevo?», la otra app recibe un `POST`
en el momento en que pasa algo. Es la vía correcta para «cuando se crea / cambia /
paga / firma X en Imagina Base, haz Y en la otra app».

Código: `apps/api/src/event-webhooks/` · shapes: `packages/shared/src/schemas/event-webhooks.ts`.

## Contenido

1. Eventos
2. Crear la suscripción (UI o API)
3. Qué llega: cabeceras y cuerpo
4. Verificar la firma (Node, PHP, Python) + ejemplo comprobable
5. Reintentos, pausa y desuscripción
6. Receptor correcto: la receta
7. Límites

## 1. Eventos

| Evento | Cuándo | Extra en el cuerpo |
|---|---|---|
| `record.created` | Se crea un registro (pantalla, formulario, automatización, API, importación) | — |
| `record.updated` | Cambia un registro | `changes[]` con `before` / `after` por campo |
| `record.deleted` | Va a la papelera | sólo `record: {id, list_id, deleted: true}` |
| `form.submitted` | Llega un formulario público | `form: {id, name, title, origin}` (origin = utm, página…) |
| `payment.received` | Entra un pago | `payment: {amount, currency, paid_amount, status, method, paid_at, concept, provider, payment_id, link}` |
| `signature.signed` | Alguien firmó | `signature` |
| `signature.completed` | Firmaron todos | `signature` (con `signed_pdf_url`, válido 30 días, y `verify_url`) |
| `signature.declined` | Alguien no quiso firmar | `signature` (con `reason`) |

`signature`: `id`, `title`, `document_number`, `status` (clave) y `status_label`,
`signer`, `signed`, `total`, `reason`, `code`, `verify_url`, `signed_pdf_url`.
Nunca trae los enlaces personales para firmar.

Se filtra por listas (`list_ids`, hasta 50) o todas las que ve quien la creó.

## 2. Crear la suscripción

- **En la app**: Ajustes → API → Webhooks (quien tenga «Usar la API»).
- **Por la API** (token `full`): queda marcada «Lo registró un programa».

```http
POST /api/v1/webhooks
Authorization: Bearer ib_pat_…
Content-Type: application/json

{ "name": "Pedidos → ERP", "url": "https://erp.ejemplo.com/hooks/imagina",
  "events": ["record.created", "record.updated"], "list_ids": [12] }
```

La respuesta trae el **secreto `whsec_…` UNA sola vez**: guárdalo en el almacén
de secretos de la otra app.

«Enviar una prueba» (`POST /webhooks/{id}/test`, o el botón en Ajustes → API →
Webhooks) manda en el acto un aviso firmado con `"event": "ping"` y el cuerpo
`{ id, event, created_at, webhook: { id, name, events }, message }`. El receptor
tiene que verificar la firma y responder 2xx, sin procesarlo como un dato. Otras rutas: `GET/PATCH/DELETE /webhooks/{id}`
(`active: false` pausa), `POST /webhooks/{id}/test`,
`POST /webhooks/{id}/rotate-secret`, `GET /webhooks/{id}/deliveries`,
`POST /webhooks/{id}/deliveries/{deliveryId}/redeliver`.

Un disparador que se registra solo (como el de n8n): al activarse hace el
`POST /webhooks`, guarda el `id` y el secreto; al desactivarse hace el `DELETE`.

## 3. Qué llega

Cabeceras:

```
Content-Type: application/json
User-Agent: webhook-delivery/1.0
X-Webhook-Id: <id del aviso; se repite igual en cada reintento>
X-Webhook-Event: record.updated
X-Webhook-Attempt: 1
X-Webhook-Signature: t=<segundos unix>,v1=<hex>
```

Cuerpo (`record.updated`):

```json
{
  "id": "6f1c…",
  "event": "record.updated",
  "created_at": "2026-12-16T15:04:05.000Z",
  "tenant": { "id": 7, "slug": "mi-empresa" },
  "list": { "id": 12, "slug": "pedidos", "name": "Pedidos" },
  "record": { "id": 345, "data": { "f101": "Ana", "f102": "pagado" }, "relations": {}, "created_at": "…", "updated_at": "…" },
  "values": { "cliente": "Ana", "estado": "pagado" },
  "fields": { "f101": { "id": 101, "slug": "cliente", "label": "Cliente", "type": "text" } },
  "changes": [ { "field": "f102", "slug": "estado", "label": "Estado", "before": "pendiente", "after": "pagado" } ]
}
```

- `record` tiene la misma forma que la API (`data` por `f{id}`). `values` es lo
  mismo por **slug**: cómodo, pero el slug se puede renombrar. Para algo que
  dure, lee por `f{id}` (ver `fields`).
- Los valores son los **guardados**, igual que en la API: una selección trae su
  **value** (`"aprobada"`), no la etiqueta; en `changes`, `before` y `after` también.
- Un `PATCH` que no cambió nada igual genera `record.updated` con `changes: []`:
  ignorarlo. Para reaccionar a un cambio de estado, mirar `changes` y no sólo el
  valor actual (si no, cada edición de otro campo dispara de nuevo).
- Sólo viaja lo que **quien creó el webhook** puede ver: ACL por lista, alcance
  del rol, campos ocultos fuera. Si esa persona deja la empresa o pierde «Usar
  la API», el webhook se pausa solo. Créalo con una persona que vea lo necesario.

## 4. Verificar la firma

`v1 = HMAC-SHA256(clave = el secreto completo "whsec_…", mensaje = "<t>.<cuerpo crudo>")`
en hexadecimal. Reglas: usar el **cuerpo crudo** (antes de parsear el JSON),
comparar en **tiempo constante** y rechazar un `t` de más de 5 minutos.

**Ejemplo comprobable** (lo vigila `apps/api/test/integration-skill.spec.ts`):
secreto `whsec_ejemplo`, `t = 1767225600`, cuerpo
`{"id":"evt_1","event":"record.created"}` →
`v1 = 115bde51fb2c7fc8277b572740cbb9251deb60731875941616f563f7bf6cb16d`.
Úsalo como prueba unitaria del receptor que escribas.

Node (Express / Fastify con el cuerpo crudo):

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyImaginaBase(rawBody, header, secret, toleranceS = 300) {
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceS) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(String(parts.v1 ?? ''), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
```

PHP (WordPress: `register_rest_route` y `$request->get_body()`):

```php
function imagina_base_verify(string $raw, string $header, string $secret, int $tolerance = 300): bool {
    $parts = [];
    foreach (explode(',', $header) as $p) { [$k, $v] = array_pad(explode('=', $p, 2), 2, ''); $parts[$k] = $v; }
    $t = isset($parts['t']) ? (int) $parts['t'] : 0;
    if (!$t || abs(time() - $t) > $tolerance) return false;
    $expected = hash_hmac('sha256', $t . '.' . $raw, $secret);
    return hash_equals($expected, $parts['v1'] ?? '');
}
```

Python (Flask: `request.get_data()`):

```python
import hmac, hashlib, time

def verify_imagina_base(raw: bytes, header: str, secret: str, tolerance: int = 300) -> bool:
    parts = dict(p.split('=', 1) for p in header.split(',') if '=' in p)
    try:
        t = int(parts.get('t', '0'))
    except ValueError:
        return False
    if not t or abs(time.time() - t) > tolerance:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get('v1', ''))
```

## 5. Reintentos, pausa y desuscripción

- Éxito = respuesta **2xx en menos de 10 s**.
- Se reintenta ante red caída, **408, 429 o 5xx**: a 1 min, 5 min, 30 min, 2 h,
  6 h y 12 h (`WEBHOOK_RETRY_DELAYS_S`). Un **4xx** (salvo 408/429) no se repite.
- **410 Gone** pausa la suscripción: así se desuscribe un sistema que ya no la quiere.
- 20 fallas seguidas (`WEBHOOK_DISABLE_AFTER_FAILURES`) la pausan y abren un
  Problema en la app. Encenderla de nuevo reinicia la cuenta.
- Cada entrega queda 30 días en el historial, con «Volver a enviar».

## 6. Receptor correcto: la receta

1. Leer el cuerpo **crudo** y verificar la firma; si falla → 401 (no se reintenta).
2. **Deduplicar por `X-Webhook-Id`** (o `id` del cuerpo): un reintento llega con el
   mismo id. Guardar los ids procesados (tabla o caché con TTL de 2 días).
3. Guardar el evento y **responder 2xx enseguida**; el trabajo pesado va a una
   cola o un cron de la otra app (en WordPress: `as_enqueue_async_action` de Action
   Scheduler o `wp_schedule_single_event`). Pasar de 10 s cuenta como falla.
4. Los eventos pueden llegar **desordenados** (un reintento de un `updated` viejo
   después de uno nuevo): comparar `record.updated_at` con lo que ya tienes y
   descartar lo más viejo, o volver a leer el registro por la API.
5. Si la otra app no puede recibir la petición (detrás de un firewall, sin https
   público), usar sondeo por la API: `GET /lists/{list}/records` con un
   `filter_tree` `gte` sobre un campo de tipo «Fecha de modificación»
   (`updated_at`; si la lista no lo tiene, agrégalo: es un campo de sistema que
   se llena solo) y guardar la marca de la última pasada.

## 7. Límites

- 25 suscripciones por empresa (`MAX_WEBHOOK_SUBSCRIPTIONS`).
- Turnos entre empresas (`webhookFairShare`): con muchas empresas esperando,
  cada vuelta del envío toma a lo sumo 3 avisos vencidos por empresa y nunca hay
  más de 2 de una misma empresa saliendo a la vez (`PER_TENANT_CLAIM`,
  `PER_TENANT_IN_FLIGHT`); una empresa sola usa los 8 lugares. Una dirección
  lenta (hasta 10 s por aviso) atrasa sobre todo los avisos de su propia
  empresa: contestar rápido (2xx y procesar después) es lo que mantiene el ritmo.
- La dirección tiene que ser **https pública**: nada de red interna, ni usuario y
  contraseña en la URL (guardias anti-SSRF de la app).
- Migrar una empresa a otra instalación no lleva sus webhooks (son credenciales
  de esa instalación, como los tokens).
