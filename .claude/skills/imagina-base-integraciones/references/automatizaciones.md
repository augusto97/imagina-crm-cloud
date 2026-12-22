# Automatizaciones que hablan con otras apps (sin escribir backend)

Tres piezas del motor de automatizaciones sirven para integrar sin tocar el
código: el **webhook de entrada** (otra app dispara una automatización), la
acción **Llamar a un webhook** (`call_webhook`) y las **acciones de conector**
(`connector_action`). Se arman en la app (Automatizaciones) o, por un asistente,
con el MCP (`propose_create_automation`).

Código: `apps/api/src/automations/` · shapes: `packages/shared/src/schemas/automation*.ts`,
`webhook-record.ts`, `integrations.ts`, `connector.ts`.

## Contenido

1. Webhook de entrada (otra app → automatización)
2. Llamar a un webhook (automatización → otra app)
3. Acciones de conector (catálogo)
4. Manejo de errores en los pasos
5. Cuándo usar esto y cuándo la API / los webhooks de eventos

## 1. Webhook de entrada

Disparador «Al recibir un webhook» (`incoming_webhook`).

- URL: `POST https://<dominio>/api/v1/public/hooks/<token>` (el token lo genera
  la app al elegir el disparador; 24 bytes base64url).
- **Secreto opcional** (recomendado): se envía en `X-Webhook-Secret: <secreto>` o
  `Authorization: Bearer <secreto>`. Se guarda sólo su hash y se ve una vez.
- Cuerpo: JSON o `application/x-www-form-urlencoded`, hasta **64 KB**. Un arreglo
  suelto llega como `{ "payload": [...] }`.
- Límite por token: **60 por minuto y 2.000 por hora** (429 al pasarse).
- Respuesta: si se acepta, **`202 {"ok": true}`** y la corrida va a la cola. **No
  devuelve datos** (si la otra app necesita una respuesta, usar la API REST).
  Si no se acepta: 404 token desconocido, 401 secreto que no coincide, 403
  empresa en sólo lectura, 429 por el límite, 400 `payload_too_large` si pasa
  de 64 KB.
- En los pasos, los datos se usan como `{{payload.campo}}` (rutas con puntos).
  «Probar» en el editor captura el último envío para mapear con datos reales.
- **Escribir el registro directo** (`packages/shared/src/schemas/webhook-record.ts`):
  - `record_mode`: `none` (sólo dispara), `create`, `update` o `upsert`.
  - `match`: `{ by: 'record_id' }` o `{ by: 'field', field }`. El campo tiene que
    ser único o autonumérico, de tipo text, email, phone, number o url.
  - `match_key`: ruta con puntos en el cuerpo (hasta 5 niveles), p. ej. `order.id`.
  - `apply_payload_fields`: las claves del JSON que coinciden con **slugs** de
    campos se escriben solas. Cómodo, pero si alguien renombra el campo deja de
    escribirse sin avisar: para algo que dure, mapear en los pasos.
  - Un `upsert` escribe lo mismo al crear que al actualizar. Para que un dato se
    ponga sólo al crear (p. ej. `estado = nuevo`), no mandarlo y usar el
    **valor por defecto** del campo; para lógica distinta según exista o no, la
    API (buscar → crear o cambiar).

Ejemplo de la otra app:

```bash
curl -X POST https://base.imagina.cloud/api/v1/public/hooks/<token> \
  -H "X-Webhook-Secret: $SECRETO" -H "Content-Type: application/json" \
  -d '{"order":{"id":"A-1001","total":150000},"email":"ana@ejemplo.com"}'
```

Úsalo cuando la otra app sólo sabe «mandar un webhook» (formularios externos,
pasarelas, Zapier/Make, una tienda) y lo que debe pasar es una regla de negocio
que la persona quiere ver y cambiar en la app. Para escribir mucho, o si hace
falta respuesta, la API REST.

## 2. Llamar a un webhook (`call_webhook`)

Acción para mandar datos a otra app cuando pasa algo
(`apps/api/src/automations/webhook-request.ts`).

- Config: `url`, `method`, `content_type` (`json | form | multipart | text |
  xml | html`), `headers`, `query_params`, `body_params` (filas `{key, value}`),
  `body_template` (los valores se escapan según el tipo), `connection_id`
  opcional (credencial guardada, ver §3).
- Sin cuerpo configurado manda `{ "record_id", "list_id" }`.
- Variables: los valores del registro y lo que dejaron pasos anteriores
  (`{{webhook.body.x}}` de la respuesta, `{{respuestas.<nombre>…}}`).
- Firma opcional: con secreto (de la conexión o de la acción) agrega
  `X-Imagina-Signature: sha256=<hex>` = HMAC-SHA256 del **cuerpo**, sin marca de
  tiempo (distinta de la de los webhooks de eventos). Verificar en la otra app con
  comparación de tiempo constante.
- Sale por `safeWebhookFetch` (anti-SSRF: sólo direcciones públicas, no sigue
  redirecciones, 8 s). Guarda hasta 64 KB de la respuesta para los pasos
  siguientes.
- Cualquier respuesta que no sea 2xx es una falla. **No reintenta solo**: ver §4.

## 3. Acciones de conector (`connector_action`)

Una **conexión** (Ajustes → Integraciones) guarda la credencial una vez (cifrada)
y ofrece acciones con nombre. Catálogo: `INTEGRATIONS` en
`packages/shared/src/schemas/integrations.ts`. Hoy, entre otras:

| Conexión | Acciones |
|---|---|
| Slack | `send_message` |
| Microsoft Teams | `send_channel_message`, `send_direct_message`, `send_chat_message`, `create_meeting`, `update_event`, `cancel_event` |
| Gmail / Outlook | `send_email` (Outlook también eventos) |
| Google Calendar | `create_meeting`, `create_event`, `update_event`, `cancel_event` |
| Google Sheets | `append_row` (la sincronización completa es otra cosa: ver `sincronizaciones-n8n-mcp.md`) |
| Telegram | `send_message` |
| WhatsApp (Imagina WAS / Imagina Whats) | `send_text`, `send_media` (Whats suma acciones de contactos, etiquetas y flujos) |
| WhatsApp Business oficial | `send_template`, `send_text` |
| SMS (Twilio, BulkGate, Infobip, LabsMobile, Onurix) | `send_sms` |
| WooCommerce | `update_product`, `update_order_status`, `add_order_note`, `create_coupon` |
| Mercado Pago, Wompi, PayPal | `create_payment_link` |
| Imagina Proposals (beta; en la app se llama «Proposals») | `create_proposal` (busca o crea el contacto por correo y crea la propuesta desde una plantilla, en borrador), `send_proposal` (correo o sólo enlace). Guardan id, número, enlace y estado en el registro y dejan `{{propuesta.*}}`. De vuelta, el disparador `proposal_event` («Cuando pasa algo en Proposals»): la app registra sola el webhook al conectar y busca el registro por el campo «Sin repetidos» con el id de la propuesta. Cada aviso tiene que traer `event_id` en el cuerpo firmado (sin él → 400): es lo único que evita procesarlo dos veces |
| **API propia** (conector HTTP genérico) | las acciones que la persona define |

Claves del catálogo (`INTEGRATION_KEYS`, `packages/shared/src/schemas/integration-keys.ts`):
`whatsapp`, `whatsapp_web`, `whatsapp_cloud`, `telegram`, `sms_twilio`,
`sms_bulkgate`, `sms_infobip`, `sms_labsmobile`, `sms_onurix`, `slack`, `gmail`,
`google_calendar`, `google_sheets`, `google_drive`, `outlook`, `teams`,
`woocommerce`, `wordpress`, `imagina_proposals`, `sqlserver`, `mercadopago`, `wompi`, `paypal`, `s3`.
(`google_drive` y `s3` son almacenamiento de archivos; `wordpress`, `sqlserver` y
`woocommerce` alimentan sus sincronizaciones.)

**API propia** (`packages/shared/src/schemas/connector.ts`): base URL, auth
`none | bearer | header | basic | query | body | oauth2`, cabeceras fijas y
secreto de firma. La credencial sólo se manda al origen de la base URL. Es la
respuesta a «quiero mandar datos a la API de X» cuando X no está en el catálogo:
sin código nuevo.

El MCP lista las conexiones y sus acciones en `get_list_schema`; un asistente
puede usarlas en automatizaciones pero no crear conexiones.

## 4. Manejo de errores en los pasos

`on_error` por paso (`call_webhook`, `connector_action`, `send_email`,
`reply_email`, `ask_ai`, `request_signature`):

- `retry`: 1 a 3 reintentos a 3 s, 10 s y 30 s.
- `continue`: sigue con el resto.
- `steps`: corre otros pasos (p. ej. avisar a alguien).

Cualquier paso puede llevar además `disabled: true` (apagado: el motor lo salta con todo lo que tiene adentro) y `note: { "text": "…", "by": "…" }` (nota del equipo, hasta 500 caracteres; no se envía a nadie).

Las corridas fallidas quedan en el historial de la automatización
(`list_automation_runs` por MCP).

**Topes (seguridad)** — `packages/shared/src/schemas/automation-limits.ts`:

- Al guardar: hasta **100 pasos** por automatización, contando los de adentro de
  si/sino, «Según el valor de…», repeticiones y «Si este paso falla» (400 si se
  pasa; una vieja con más pasos sigue corriendo).
- En cada corrida (por tramo: una espera empieza uno nuevo): hasta **1.000 pasos
  ejecutados** (cada vuelta de una repetición y cada reintento cuentan),
  **250 llamadas** a otros servicios (`call_webhook` + `connector_action`,
  reintentos incluidos) y **10 minutos**. Al pasarse, la corrida queda fallida con el motivo
  (ni «Si este paso falla» la salva). Un flujo que necesita más: partirlo, o
  mover el trabajo pesado a la otra app (un webhook que recibe el lote).
- Cola: a lo sumo **3 tareas de una misma empresa corriendo a la vez**
  (`AUTOMATIONS_TENANT_CONCURRENCY`); lo demás espera su turno sin frenar a las
  otras empresas.

## 5. ¿Automatización o API / webhooks de eventos?

| Necesidad | Mejor vía |
|---|---|
| La persona quiere ver y cambiar la regla en la app | Automatización |
| Un aviso simple a otra app cuando pasa algo, con reintentos largos (hasta 12 h) y firma con tiempo | Webhook de eventos (`webhooks-eventos.md`) |
| Transformar el dato, llamar a varias APIs, condiciones | Automatización (o n8n) |
| Volumen alto, lotes, lectura, respuesta inmediata | API REST |
| La otra app manda webhooks y no se puede programar nada en ella | Webhook de entrada |
