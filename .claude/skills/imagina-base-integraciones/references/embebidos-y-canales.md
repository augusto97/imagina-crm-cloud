# Páginas públicas embebibles, canales de mensajes y pagos

Lo que se pone en el sitio o la app de otro (formularios, widget, listas,
tableros, reservas, tienda, portal) y cómo entran y salen mensajes y pagos.
Todo vive bajo `https://<dominio>/api/v1/public/…` y casi todo acepta
**dominios permitidos** (`allowed_domains`), que la app aplica como CSP
`frame-ancestors`: si el iframe no carga en el sitio del cliente, lo primero es
sumar su dominio ahí.

## Contenido

1. Formularios
2. Widget de contacto
3. Lista pública, tablero público, reservas, tienda, portal y otros enlaces
4. Correo
5. WhatsApp
6. SMS
7. Pagos

## 1. Formularios (ADR-S14, S39)

- Página: `/api/v1/public/f/<token>`; definición en JSON: `/api/v1/public/forms/<token>`.
- Embeber (lo arma `apps/web/app/admin/forms/embedCode.ts`, botón «Insertar» del
  formulario): un `<iframe data-imagina-form …>` más
  `<script src="https://<dominio>/api/v1/public/f/embed.js">` (ajusta la altura).
  Ventana emergente con `data-imagina-popup`; flotante con `data-imagina-float`
  y `data-imagina-open=side|full`.
- Prellenar: `?<slug>=valor` si el formulario tiene `allow_prefill` (útil para
  pasar el correo o un id desde la otra app).
- Captcha: Turnstile, hCaptcha o reCAPTCHA.
- **No sirve de servidor a servidor**: el envío pide un sello (`GET …/stamp`, con
  al menos 2,5 s de antigüedad) y un campo trampa `hp`. Para que un programa
  cree registros: la API REST o el webhook de entrada de una automatización.
- Cada envío dispara `form.submitted` (webhooks de eventos) y el disparador de
  formularios de las automatizaciones; las UTM y la página de origen viajan en
  `form.origin`.

## 2. Widget de contacto

Botón flotante con formulario, WhatsApp y más (Ajustes → Widget de contacto):

```html
<script src="https://<dominio>/api/v1/public/f/embed.js"
        data-imagina-widget="https://<dominio>/api/v1/public/w/<token>" async></script>
```

## 3. Otras páginas y enlaces públicos

| Qué | Página / embed | Datos (JSON) | Notas |
|---|---|---|---|
| Lista pública | iframe `/public/l/<token>` | `/public/lists/<token>/meta` y `/records` | campos visibles, vista y vencimiento elegidos al compartir |
| Tablero público | `/public/d/<token>` | `/public/dashboards/<token>`, PDF en `…/pdf` | envíos programados por correo |
| Reservas (agenda) | `/public/b/<token>` | `/public/booking/<token>/slots` y `/book` | `.ics` por cita en `/public/booking/manage/<ref>/ics`; lee y escribe Google Calendar u Outlook. No hay feed iCal de suscripción |
| Tienda | `/public/s/<token>` (también por `embed.js`) | — | enlaces directos `?producto=<id>`, `?comprar=12:2`, `?agregar=` |
| Portal del cliente | `/portal` | — | entrada con enlace mágico o contraseña (ADR-S28) |
| QR | `/public/qr/<firmado>.png` | — | |
| Documento PDF | `/public/documents/<plantilla>/<registro>` (firmado) | — | |
| Firma electrónica | `/public/sign/<token>` | — | eventos `signature.*` |
| Consentimiento de datos | `/public/consent` | — | |

Los enlaces con token se crean desde la app (compartir, insertar); no se
inventan. Una página pública no expone la API: para datos en vivo en otra app,
la API REST desde su servidor.

## 4. Correo

- **Salida**: correo de la plataforma, SMTP propio de la empresa, o la API de
  Gmail / Microsoft Graph (`apps/api/src/mail/`). En automatizaciones:
  `send_email`, `reply_email`.
- **Entrada**: la mesa de ayuda lee el buzón por IMAP cada 60 s (2-3 min si está
  quieto). Cada correo nuevo crea un registro (ticket) y las respuestas son
  comentarios. Disparadores `email_received` y `sla_alert`. No hay webhook de
  entrada de correo: para que otra app «mande un correo a la base», que escriba
  al buzón conectado o use la API.

## 5. WhatsApp

- Proveedores: WhatsApp Business oficial (Meta Cloud API, ADR-S69), Imagina WAS e
  **Imagina Whats** (para programar contra Imagina Whats, usar la skill
  `imagina-whats-api`).
- Entrada: `GET|POST /api/v1/public/whatsapp/<token>`. Meta: el GET responde el
  `hub.challenge` y los POST se verifican con `X-Hub-Signature-256`. WAS/Whats:
  `X-Webhook-Signature` (`t.cuerpo`).
- Un mensaje entrante busca o crea el registro por teléfono y dispara
  `whatsapp_message_received`; los eventos de Whats disparan `whats_event`.
- Salida: acciones de conector (`send_text`, `send_media`, `send_template`).

## 6. SMS

- Sólo salida (`send_sms`): Twilio, BulkGate, Infobip, LabsMobile, Onurix.
- Recibos de entrega en `/api/v1/public/sms/<token>` (Twilio, Infobip y LabsMobile
  solos; BulkGate se configura a mano en su panel; Onurix se consulta). Sólo
  Twilio firma (`X-Twilio-Signature`).

## 7. Pagos

- Enlaces de pago de un registro: Mercado Pago, Wompi, PayPal
  (`packages/shared/src/schemas/collections.ts`, ADR-S30/S31). Avisos de la
  pasarela en `POST /api/v1/public/collections/<token>`: Mercado Pago se vuelve a
  leer en su API, Wompi se valida con su checksum, PayPal sólo dice qué orden
  mirar. Página de PayPal `/public/pay/<ref>`.
- Suscripciones (cobro recurrente, ADR-S96): regreso en `/public/subscriptions/<ref>`.
- Un pago confirmado dispara `payment_received` (automatizaciones) y
  `payment.received` (webhooks de eventos): la otra app (ERP, facturación) se
  entera por ahí, sin consultar la pasarela.
- Cobro del plan de la propia plataforma: `POST /billing/webhook/:provider`
  (no es de las empresas).
