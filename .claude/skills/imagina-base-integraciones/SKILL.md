---
name: imagina-base-integraciones
description: Integra Imagina Base (base.imagina.cloud, repo imagina-crm-cloud) con cualquier otra aplicación — API REST pública con tokens, webhooks de eventos firmados, webhook de entrada y llamadas salientes de las automatizaciones, conectores de catálogo (Slack, Teams, Gmail, WhatsApp, SMS, pagos), sincronizaciones nativas (Google Sheets, WordPress, WooCommerce, SQL Server, Airtable), formularios y widgets embebidos, n8n, Make/Zapier y MCP — y cómo construir un conector nativo nuevo dentro del código. Úsala SIEMPRE que haya que conectar, sincronizar, importar/exportar, recibir avisos, automatizar o pasar datos entre Imagina Base y otra app (WordPress, WooCommerce, Imagina Whats, un ERP, un CRM, una tienda, un backend propio, n8n), aunque no se diga «API», «webhook» ni «integración».
---

# Integrar Imagina Base con otras aplicaciones

Imagina Base es un SaaS multiempresa para armar bases de datos flexibles:
**listas** (tablas) con **campos** y **registros**, vistas, tableros y
automatizaciones. Esta skill reúne todas las vías para que otra app intercambie
datos con ella, cómo elegir la correcta y cómo hacerla bien: segura, sin
duplicados, sin bucles y sin gastar pedidos de más.

Dónde está la verdad:

- **En el repo `imagina-crm-cloud`** el código manda. Cada referencia nombra los
  archivos; ante una duda, mirar ahí (y `docs/api.md`, `docs/mcp.md`, el ADR).
- **Fuera del repo**: el documento vivo de la instalación,
  `GET https://<dominio>/api/v1/openapi.json` (OpenAPI 3.1, público).
- La nube es `https://base.imagina.cloud`; una empresa puede tener dominio propio.

## 1. Reglas de oro

1. **El id manda, el slug es etiqueta.** Los valores van en `data` con la clave
   `f{id del campo}`, que no cambia nunca; el slug y el nombre sí cambian. Leer
   los campos una vez (`GET /lists/{list}/fields`) y guardar el mapa
   «dato de la otra app → `f{id}`». Las listas también, por id.
2. **Secretos fuera del código.** Token de la API (`ib_pat_…`), secreto de
   webhook (`whsec_…`) y secreto del webhook de entrada van en variables de
   entorno o en el almacén cifrado de la otra app. Se ven una sola vez al crearse.
3. **Un usuario por integración, con lo justo.** El token y los webhooks actúan
   como la persona que los creó (su rol, el ACL de cada lista y los campos
   ocultos, leídos en vivo). Crear un usuario «Integración X» con un rol propio
   que vea sólo lo necesario y tenga «Usar la API»; token `read` si sólo lee.
4. **Siempre de servidor a servidor.** El token nunca va al navegador de un
   visitante. Para el público están los formularios, el widget y las páginas.
5. **Empujar antes que preguntar.** Para enterarse de cambios, webhooks de
   eventos; sondear la API sólo si la otra app no puede recibir, y entonces de a
   poco (lo cambiado desde la última pasada).
6. **No hay `Idempotency-Key`.** Para no duplicar: un campo con la clave externa
   («ID en X») y buscar antes de crear; los avisos se deduplican por `X-Webhook-Id`.
7. **Verificar toda firma sobre el cuerpo crudo**, en tiempo constante, y
   responder 2xx enseguida; el trabajo pesado va a una cola.
8. **Fallar en voz alta.** Un error se le muestra a la persona (o queda en un log
   que alguien mira); nunca marcar «sincronizado» algo que falló.
9. **No rodear la lista blanca.** Si una integración necesita una ruta que la API
   no abre, la salida es abrirla bien (en el repo, con su test y el OpenAPI) o
   hacerlo en la app; nunca usar la sesión de una persona ni rutas internas.
10. **Sin bucles.** En dos sentidos, lo que una app escribió porque la otra le
    avisó no vuelve como aviso nuevo (ver `api-rest.md` §6).

## 2. Elegir la vía

Elegir la **más simple que cumpla**. Decirle a la persona en una línea cuál y
por qué antes de construir.

| Lo que se necesita | Vía | Referencia |
|---|---|---|
| Un programa crea, lee, busca o cambia registros | **API REST** con token | `references/api-rest.md` |
| La otra app se entera al instante de altas, cambios, borrados, formularios, pagos o firmas | **Webhooks de eventos** | `references/webhooks-eventos.md` |
| La otra app sólo sabe «mandar un webhook» (formulario externo, tienda, Zapier) y se quiere una regla editable en la app | **Webhook de entrada** de una automatización | `references/automatizaciones.md` §1 |
| Cuando pasa algo, mandar datos a la API de otra app sin programar | Automatización **Llamar a un webhook** o conexión **API propia** | `references/automatizaciones.md` §2-3 |
| Avisar por Slack, Teams, Gmail/Outlook, WhatsApp, SMS, Telegram; crear eventos de calendario; cobrar con Mercado Pago, Wompi o PayPal; crear y enviar propuestas en Imagina Proposals | **Conector de catálogo** ya hecho + automatización | `references/automatizaciones.md` §3 |
| Mantener una lista igual a Google Sheets, WordPress, WooCommerce o SQL Server; traer Airtable | **Sincronización nativa** ya hecha | `references/sincronizaciones-n8n-mcp.md` §1-3 |
| Un flujo entre varias apps que la persona quiere ver y tocar | **n8n** (paquete propio); Make/Zapier por HTTP | `references/sincronizaciones-n8n-mcp.md` §5, §7 |
| Captar datos desde un sitio web | **Formulario embebido** o **widget de contacto** | `references/embebidos-y-canales.md` |
| Mostrar datos en otro sitio | Lista o tablero **público** embebido | `references/embebidos-y-canales.md` §3 |
| Que un asistente de IA (Claude, Cursor) consulte o proponga cambios | **MCP** | `references/sincronizaciones-n8n-mcp.md` §6 |
| Nada de lo anterior alcanza, y es algo que muchas empresas van a usar, o pide OAuth, una lista espejo o una pantalla propia | **Conector nativo** en el código | `references/conectores-nativos.md` |

Varias se combinan: lo típico es **API para escribir + webhooks de eventos para
enterarse**. Para Imagina Whats ya hay conector (acciones y entrada); para
programar contra Imagina Whats, la skill `imagina-whats-api`.

## 3. Flujo de trabajo para «integra X con Imagina Base»

1. **Entender** (preguntar sólo lo que no se pueda deducir): qué datos, en qué
   dirección (entra, sale, las dos), cuántos y cada cuánto, si hace falta tiempo
   real, quién es la **fuente de verdad** de cada dato, y qué permite X (¿API?
   ¿manda webhooks? ¿plugin? ¿se puede programar ahí?).
2. **Elegir la vía** con §2 y decirlo.
3. **Preparar Imagina Base** (pasos de la app, exactos):
   - La lista y sus campos; si hace falta, el campo «ID en X» (texto, «Sin
     repetidos»: `is_unique`).
   - Usuario y rol de integración; token en Ajustes → API (`read` o `full`,
     vencimiento). Comprobar con `GET /whoami`.
   - Webhook de eventos (Ajustes → API → Webhooks), automatización o conexión.
4. **Mapear campos**: `node <carpeta de esta skill>/scripts/mapa-campos.mjs <lista>`
   (con `IMAGINA_BASE_URL` y `IMAGINA_BASE_TOKEN` en el entorno; `--listas` para
   ver los ids) imprime
   cada campo con su `f{id}`, tipo y opciones. Armar la tabla «dato de X →
   `f{id}` (tipo, formato)» con los formatos de `api-rest.md` §3: opciones por
   **value**, fechas `YYYY-MM-DD`, fecha y hora ISO con zona, números sin puntos
   de miles, relaciones por id.
5. **Construir** del lado de X con los patrones de la referencia (cliente con
   reintento ante 429, lotes, cursor, upsert por clave externa, receptor con
   firma y deduplicación). En código de WordPress, PHP con `wp_remote_request` y
   opciones; en Node, `fetch`; en Python, `requests`.
6. **Probar de punta a punta**: alta y cambio de un registro de prueba, un
   «Probar» del webhook (Ajustes → API → Webhooks) y su historial de entregas,
   el ejemplo de firma como prueba unitaria, y los errores (400 de validación,
   429). Borrar los datos de prueba.
7. **Entregar**: qué quedó configurado y dónde, dónde viven los secretos, cómo se
   vigila (historial de entregas, corridas de la automatización, «Problemas» en
   la app) y los límites que aplican.

## 4. Arranque rápido

```bash
export IMAGINA_BASE_URL=https://base.imagina.cloud/api/v1 IMAGINA_BASE_TOKEN=ib_pat_…
curl -s -H "Authorization: Bearer $IMAGINA_BASE_TOKEN" $IMAGINA_BASE_URL/whoami
curl -s -H "Authorization: Bearer $IMAGINA_BASE_TOKEN" $IMAGINA_BASE_URL/lists/12/fields
curl -s -X POST -H "Authorization: Bearer $IMAGINA_BASE_TOKEN" -H "Content-Type: application/json" \
  -d '{"data":{"f101":"Ana Gómez","f102":"nuevo"}}' $IMAGINA_BASE_URL/lists/12/records
```

- Una colección viene como `{data: [...], meta}`; un registro suelto viene tal
  cual y **su `data` son los valores** (no desenvolver a ciegas).
- Firma de un webhook de eventos: `X-Webhook-Signature: t=<s>,v1=<hex>`,
  `v1 = HMAC-SHA256("whsec_…", "<t>.<cuerpo crudo>")`. Código en Node, PHP y
  Python, y un ejemplo comprobable, en `webhooks-eventos.md` §4.

## 5. Eficiencia

- **Lotes**: `POST/PATCH …/records/batch` y `batch-delete`, hasta 500 por pedido.
  Nunca un bucle de 500 pedidos sueltos.
- **Leer**: cursor con `limit=200`; nada de páginas altas (offset caro).
  Incremental: filtrar por fecha de modificación o por la clave externa con `in`.
- **Límite**: 300 pedidos/min por token y 1.200 por empresa. Leer
  `X-RateLimit-Remaining`; ante 429 esperar `Retry-After`. Con varios hilos, 4-5
  a la vez como mucho.
- **Cachear** el mapa de campos y las opciones; volver a leerlos sólo si un
  pedido falla por un campo u opción que ya no existe.
- **Empujar**: un webhook de eventos ahorra todo el sondeo.
- En automatizaciones, nada de un `call_webhook` por registro para cargas grandes:
  para volumen, la API con lotes.

## 6. Problemas comunes

| Síntoma | Causa probable | Arreglo |
|---|---|---|
| 401 `api_token_invalid` / `unauthorized` | Token vencido o revocado, de MCP (no de la API), mal copiado, o el plan sin el módulo `api` | Crear uno en Ajustes → API; revisar el plan |
| 403 `api_route_not_allowed` | La ruta no está abierta al token | Ver `api-rest.md` §2; si hace falta, abrirla en el repo |
| 403 `api_read_only` | Token `read` escribiendo | Token «Leer y escribir» |
| 400 «Opción no válida» | Se mandó la etiqueta («Pendiente») y no el value (`pendiente`) | Usar `config.options[].value`; crear opciones con `POST …/options` |
| 400 en fecha y hora | ISO sin zona | `2026-12-16T15:00:00Z` o con `-05:00` |
| Números que no cuadran | «1.500.000» con puntos de miles | Mandar `1500000` (número) |
| La relación no se guarda / no aparece | Se busca en `data` | Se escribe en `data` como ids y se lee en `relations` |
| Registros duplicados | Reintentos de un alta sin buscar antes | Patrón upsert por clave externa (`api-rest.md` §6) |
| El webhook no llega | URL no pública o sin https; pausado (410 o 20 fallas); el creador perdió acceso; filtro de listas | Historial de entregas en Ajustes → API → Webhooks; reactivarlo; revisar el usuario |
| Firma que no coincide | Se firmó el JSON ya parseado, secreto viejo (rotado), o sin el prefijo `whsec_` | Cuerpo crudo y el secreto completo |
| Faltan campos en el webhook o la API | Ocultos para el usuario de la integración | Darle acceso a esos campos en la lista |
| El iframe sale en blanco | El dominio no está en «dominios permitidos» | Sumarlo en la configuración de lo compartido |
| El webhook de entrada responde 202 pero no pasa nada | La automatización está apagada o falla un paso | Corridas de la automatización |

## 7. Referencias

| Archivo | Para qué |
|---|---|
| `references/api-rest.md` | Token, rutas, valores por tipo, filtros, lotes, upsert, límites, errores, ejemplos |
| `references/webhooks-eventos.md` | Eventos, cuerpo, firma (Node/PHP/Python), reintentos, receptor correcto |
| `references/automatizaciones.md` | Webhook de entrada, llamar a un webhook, conectores de catálogo, errores |
| `references/embebidos-y-canales.md` | Formularios, widget, páginas públicas, correo, WhatsApp, SMS, pagos |
| `references/sincronizaciones-n8n-mcp.md` | Sheets, WordPress, WooCommerce, SQL Server, Airtable, importar/exportar, n8n, MCP, Make/Zapier |
| `references/conectores-nativos.md` | Construir un conector nuevo en el código (credenciales, OAuth, colas, sincronización, RLS, pruebas) |
| `scripts/mapa-campos.mjs` | Imprime los campos de una lista (`f{id}`, tipo, opciones) con un token |

## 8. Mantener esta skill al día

La skill vive en el repo (`.claude/skills/imagina-base-integraciones/`) y cambia
**en la misma versión** que cambia una vía de integración:

- Rutas abiertas al token (`API_TOKEN_ROUTES`), eventos (`WEBHOOK_EVENTS`),
  claves del catálogo (`INTEGRATION_KEYS`), límites, firmas, piezas de las
  automatizaciones que hablan afuera, páginas públicas, MCP, n8n, una
  sincronización nueva → actualizar la referencia que corresponda (y `docs/api.md`
  o `docs/mcp.md` si cambió el producto).
- `apps/api/test/integration-skill.spec.ts` falla si una ruta, un evento o una
  clave del catálogo no está documentada, si cambian los límites, o si el ejemplo
  de firma deja de coincidir con el código.
- Al cambiar la skill: volver a empaquetarla (`.skill`) y mandársela a la persona
  para que actualice la copia de su perfil (la que se usa fuera del repo), y
  anotarlo en `CONTINUIDAD.md` §11.
