# Integraciones que ya existen: sincronizaciones, importar/exportar, n8n y MCP

Antes de construir nada, revisar si alguna de estas ya resuelve el pedido:
configurarla es minutos; construir y mantener otra, semanas.

## Contenido

1. Sincronizaciones nativas (tabla)
2. WordPress: el complemento propio
3. WooCommerce
4. Importar y exportar
5. n8n
6. MCP (asistentes de IA: Claude, Cursor…)
7. Make y Zapier

## 1. Sincronizaciones nativas

| Integración | Dirección | Cómo funciona | Dónde se configura | ADR |
|---|---|---|---|---|
| **Google Sheets** | las dos (`sheet_to_app`, `app_to_sheet`, `both`) | una lista ↔ una pestaña, por columna clave; escribe valores RAW | Ajustes → Integraciones → Google Sheets (`/settings/sheets/:id`) | S112 |
| **SQL Server / Azure SQL** | sólo entra | consulta o procedimiento dentro de una transacción que siempre se deshace; upsert por clave; la primera carga no dispara automatizaciones | `/settings/sql/:id` (módulo de plan `sql`) | S27 |
| **WordPress** (site-sync) | el sitio es la fuente; vuelve lo que se habilite | lista espejo de entradas/páginas/CPT por fecha de modificación; nunca crea ni borra entradas; contraseña de aplicación | `/settings/sites/:id` (módulo `wordpress`) | S83-S85 |
| **WooCommerce** (store-sync) | las dos | productos/pedidos/clientes como listas espejo; escritura de vuelta en columnas editables | `/settings/stores/:id` (módulo `woocommerce`) | S24 |
| **Airtable** | entra (una vez) | importa una base completa con su token | `/airtable-import` | S111 |
| **Crear desde un archivo** | entra (una vez) | analiza un Excel/CSV (reglas, IA opcional) y arma la lista | `/file-import` | S88 |
| **Almacenamiento S3 / Google Drive** | archivos | los adjuntos de la empresa en su propio almacenamiento | Ajustes → Almacenamiento | — |

Si la persona pide «sincronizar con Google Sheets / WordPress / WooCommerce / SQL
Server», la respuesta es configurar la que existe (y, si le falta algo, mejorarla
siguiendo su ADR), no hacer otra por la API.

## 2. WordPress: el complemento propio (ADR-S84)

`integrations/wordpress-plugin/imagina-base-connector` (se descarga desde la
app: `/api/v1/public/wordpress-plugin/download`).

- REST `imagina-base/v1`: `/info`, `/schema`, `/items/read`, `/items/write`,
  `/hooks`.
- Suma SEO (Rank Math, Yoast, SEOPress, AIOSEO), campos con tipo (ACF, Meta Box,
  JetEngine) y el índice de medios.
- Avisa los cambios en tiempo real a `/api/v1/public/site-hooks/<token>` firmados
  (`X-Imagina-Timestamp` + `X-Imagina-Signature`), como mucho uno cada 15 s.
- Para «conectar mi WordPress» (entradas, páginas, productos como lista):
  instalar este complemento y conectar el sitio en un clic.
- Para un formulario de WordPress (Contact Form 7, Elementor, Gravity, WPForms…)
  que debe crear registros:
  - **Webhook de entrada** si basta con «cada envío crea (o actualiza por correo)
    un registro», el plugin ya sabe mandar webhooks (o hay un complemento que lo
    hace) y nadie va a programar: se configura todo en la app.
  - **API REST** desde un mu-plugin si hay lógica (no duplicar con una clave
    compuesta, poner datos sólo al crear, subir archivos, leer algo de vuelta) o
    si hay que reintentar bien: código PHP en `api-rest.md` §8, en una tarea de
    fondo.
  - Si se puede cambiar el formulario, lo más simple es **reemplazarlo por un
    formulario de Imagina Base embebido** (`embebidos-y-canales.md` §1).

## 3. WooCommerce

- Tienda → app: por sondeo (`interval`) o **tiempo real**: la app registra sola
  los webhooks de Woo apuntando a `/api/v1/public/store-hooks/<token>` y los
  verifica con `X-WC-Webhook-Signature`.
- App → tienda: escritura de vuelta en columnas editables, acciones de conector
  (`update_product`, `update_order_status`, `add_order_note`, `create_coupon`) y
  ediciones masivas.

## 4. Importar y exportar

- Importar CSV/XLSX: `POST /lists/:list/import` (`preview`, `run`, `update`). Es
  de la app (sesión), no de la API con token: un programa que carga datos usa
  `POST …/records/batch` (500 por pedido).
- Exportar: `GET /lists/:list/export?format=csv|xlsx` (o JSON sin formato), con
  la capacidad `export_records`. Tampoco está abierto al token: un programa lee
  con el listado por cursor.
- Los datos del cliente nunca se secuestran (ADR-S09): hasta con el plan vencido
  se puede exportar.

## 5. n8n

Paquete propio `n8n-nodes-imagina-base` (`integrations/n8n/`), de la misma versión
que el servidor:

```bash
cd ~/.n8n/nodes   # con Docker: el volumen de /home/node/.n8n
npm install https://<dominio>/api/v1/public/n8n/n8n-nodes-imagina-base.tgz
# reiniciar n8n
```

- `GET /api/v1/public/n8n` dice si el servidor lo trae y su versión.
- Credencial: dirección de la app + token de la API («Test» llama a `/whoami`).
- Nodo **Imagina Base**: registro (crear, leer, buscar con filtros, cambiar,
  borrar), comentario (agregar, listar), lista (listar). Los campos salen de la
  lista elegida; las opciones se escriben por su etiqueta y los números como en
  cada país.
- Nodo **Imagina Base Trigger**: los 8 eventos de los webhooks de eventos, con
  filtro por lista. Al activar crea el webhook (`POST /webhooks`) y guarda id y
  secreto; si cambian URL, eventos o listas lo rehace; al desactivar lo borra.
  Verifica la firma (5 min) e ignora `ping`.
- n8n en la nube (sin poder instalar paquetes): nodo **HTTP Request** con Header
  Auth (`Authorization: Bearer <token>`) y nodo **Webhook** con un webhook de
  eventos creado a mano.
- n8n conviene cuando la integración es un flujo entre varias apps que la persona
  quiere ver y tocar sin programar.

## 6. MCP

Para que un asistente de IA (Claude, Cursor, ChatGPT con MCP) trabaje con los
datos. Detalle: `docs/mcp.md`.

- `POST https://<dominio>/api/v1/mcp` (Streamable HTTP, sin estado).
- Auth: token **de MCP** (Ajustes → Cuenta → Seguridad → Conexión MCP; los de la
  API no sirven) o **«Autorizar»** con OAuth 2.1 (PKCE S256, registro dinámico,
  `/api/v1/oauth/{register,authorize,token,revoke}`; acceso 1 h, refresco
  rotativo de 30 días). El refresh es de **un solo uso**: si uno ya rotado
  vuelve a llegar (pasados 30 s), se revoca la conexión entera y hay que
  autorizar de nuevo; el cliente siempre guarda el último que recibió. El
  registro dinámico tiene cupo por red (20/h por IP o /64, 60/día por /24 o /48).
  Cambiar la contraseña de la persona también desconecta sus conexiones OAuth.
- Alcance `read` (listas, esquema, consultas, agregados, tableros, corridas) o
  `full` (además `propose_*` y `apply_proposal`).
- Contrato: `propose_*` **nunca escribe**; devuelve una vista previa y un
  `proposal_id`; sólo tras la confirmación de la persona se llama
  `apply_proposal`. Las propuestas viven 2 h.
- No hay: subir archivos, importar/exportar, ajustes de la empresa, miembros.
- No consume la cuota de IA del plan (el modelo lo pone el cliente).

## 7. Make y Zapier

Todavía no hay app publicada (piden cuenta de desarrollador y revisión). Mientras
tanto: módulo HTTP con el token (Bearer) para escribir, y un webhook de eventos
apuntando al «Webhook personalizado» de Make o al «Catch Hook» de Zapier para
recibir. Zapier y Make se desuscriben respondiendo 410, que la app respeta.
