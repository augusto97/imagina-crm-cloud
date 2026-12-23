# API pública REST (otra app → Imagina Base)

La misma API que usa la app, abierta a un **token**. No hay una API paralela:
validación (Zod de `packages/shared`), permisos por lista, actividad y
automatizaciones son los de siempre. Fuente de verdad: `docs/api.md` (ADR-S105)
y el documento vivo `GET https://<dominio>/api/v1/openapi.json` (OpenAPI 3.1,
público, sin datos). Ante cualquier duda de un campo, **descarga el OpenAPI de la
instalación**: un test exige que cubra exactamente las rutas abiertas al token.

## Contenido

1. Conexión y token
2. Rutas abiertas
3. El modelo de datos: listas, campos `f{id}`, valores por tipo
4. Leer: paginación, filtros, búsqueda
5. Escribir: crear, cambiar, lotes, archivos, relaciones, comentarios
6. Patrones: upsert por clave externa, sincronizar sin duplicar
7. Límites, errores y reintentos
8. Ejemplos (Node, PHP/WordPress, Python)

## 1. Conexión y token

- Base: `https://<dominio>/api/v1` (la nube: `https://base.imagina.cloud/api/v1`;
  una empresa puede tener dominio propio).
- `Authorization: Bearer ib_pat_…`. El token se crea en **Ajustes → API**; se ve
  una vez. Los de **Seguridad → Conexión MCP** no sirven aquí (y al revés).
- La empresa la fija el token. `X-Tenant-Id` es opcional; si viene, tiene que
  coincidir (si no, 403 `api_token_tenant_mismatch`).
- Alcances: `read` («Sólo leer»: GET/HEAD) y `full` («Leer y escribir»).
- **El token actúa como la persona que lo creó**, leído en vivo en cada pedido:
  su rol, sus equipos, el ACL de cada lista y los campos ocultos. Lo que crea
  queda en la actividad a su nombre y dispara automatizaciones. Para una
  integración, conviene un usuario «Integración X»:
  1. Invitarlo como miembro con un correo propio (p. ej. `integraciones@empresa.com`):
     **ocupa un puesto del plan**.
  2. Darle un rol propio (Ajustes → Roles) con «Usar la API».
  3. En cada lista, Configurar lista → **Permisos**: acceso sólo a las que usa
     y, si hace falta, campos ocultos.
  4. Entrar con ese usuario y crear el token en Ajustes → API.
- Requisitos: capacidad `use_api` (admins; un rol propio puede sumarla) y el
  módulo `api` en el plan. Sin el módulo, el token devuelve 401.
- Probar la conexión: `GET /whoami` → la persona, la empresa, el rol y el token.
- **Cambiar o restablecer la contraseña de esa persona revoca TODOS sus tokens**
  (API, MCP y conexiones OAuth): la integración empieza a recibir 401
  `api_token_invalid` y hay que crear uno nuevo. Con un usuario «Integración X»
  dedicado eso no pasa por accidente. Tampoco se crean tokens mientras el soporte
  de la plataforma ve la cuenta (impersonación).

## 2. Rutas abiertas

`{list}` = id o slug (preferir el **id**: el slug se puede renombrar).

| Ruta | Métodos |
|---|---|
| `/whoami` | GET |
| `/lists` | GET, POST |
| `/lists/{list}` | GET, PATCH |
| `/list-groups` | GET |
| `/lists/{list}/fields` | GET, POST |
| `/lists/{list}/fields/{field}` | GET, PATCH |
| `/lists/{list}/fields/{field}/options` | POST |
| `/lists/{list}/fields/{field}/values` | GET |
| `/lists/{list}/views` · `/lists/{list}/views/{id}` | GET |
| `/lists/{list}/records` | GET, POST |
| `/lists/{list}/records/batch` | POST (alta en lote), PATCH (cambios en lote) |
| `/lists/{list}/records/batch-delete` | POST |
| `/lists/{list}/records/{id}` | GET, PATCH, DELETE |
| `/lists/{list}/records/{id}/description` | GET, PATCH |
| `/lists/{list}/records/{recordId}/comments` | GET, POST |
| `/lists/{list}/records/{recordId}/comments/{id}` | PATCH, DELETE |
| `/search` | GET |
| `/files` | GET (`?ids=`), POST (multipart, campo `file`) |
| `/files/{id}/download` | GET |
| `/me/users-search` · `/me/users` · `/me/users/{id}` | GET |
| `/teams` · `/teams/{id}` | GET |
| `/webhooks` | GET, POST |
| `/webhooks/{id}` | GET, PATCH, DELETE |
| `/webhooks/{id}/test` · `/webhooks/{id}/rotate-secret` | POST |
| `/webhooks/{id}/deliveries` | GET |
| `/webhooks/{id}/deliveries/{deliveryId}/redeliver` | POST |

Fuera de la lista blanca (`API_TOKEN_ROUTES` en `apps/api/src/auth/api-token.ts`)
todo responde 403 `api_route_not_allowed`: borrar listas o campos, miembros,
ajustes, automatizaciones, formularios, cobros, plataforma. Si una integración
necesita algo de eso, la salida NO es rodear la API: es abrir la ruta en la
lista blanca (con su test y el OpenAPI) o hacerlo en la app.

## 3. El modelo de datos

- Una **lista** (tabla) tiene **campos** y **registros**. Los valores de un
  registro van en `data` con la clave **`f{id del campo}`**, que no cambia nunca
  (renombrar un campo cambia su `slug` y su `label`, no su id).
- `GET /lists/{list}/fields` → por campo: `id`, `slug`, `label`, `type`,
  `config` (las opciones de una selección viven en `config.options` como
  `{value, label}`; se escribe el **value**). Leer los campos **una vez** al
  configurar la integración y guardar el mapa «dato de la otra app → `f{id}`»;
  no adivinar por nombre en cada pedido.
- `PATCH` cambia sólo las claves que mandas. `null` vacía un campo. Un `PATCH`
  que no cambia nada igual cuenta: dispara `record.updated` (con `changes: []`) y
  las automatizaciones. Comparar antes y no mandar lo que ya está igual.
- **Valor por defecto** (en la config del campo, `default_value`): se aplica en
  cada alta (API, formulario, webhook de entrada, importación) si no viene el
  dato. Es la forma de que un `estado` arranque en «nuevo» sin pisarlo después.
- Crear un campo: `POST /lists/{list}/fields` con `label`, `type`, y opcionales
  `slug`, `config` (opciones: `{ "options": [{ "value": "nuevo", "label": "Nuevo" }] }`),
  `is_required`, `is_unique`, `description`.

Valores por tipo (lo que acepta `validateFieldValue`, `packages/shared/src/field-types/validate.ts`):

| Tipo | Se escribe como | Ojo |
|---|---|---|
| `text`, `long_text` | string | `config.max_length` |
| `number`, `currency` | número (o string numérico con punto decimal) | `config.min`/`max`. Nada de «1.500.000» con puntos de miles |
| `percent` | 0–100 | |
| `rating` | entero 0..`config.max` (5) | |
| `checkbox` | `true`/`false` (acepta 1/0, "yes"/"no") | |
| `select` | el **value** de la opción | otra cosa → 400 «Opción no válida». Crear una opción nueva: `POST …/fields/{field}/options` |
| `multi_select` | array de values | |
| `date` | `"YYYY-MM-DD"` | |
| `datetime` | ISO 8601 **con zona**: `"2026-12-16T15:00:00Z"` | sin zona → 400 |
| `email` | string (se guarda en minúsculas) | |
| `url` | string (sin esquema se le pone `https://`) | |
| `phone` | string; se normaliza a E.164 con `config.default_country` | mejor mandarlo ya en `+57…` |
| `duration` | minutos (número) o texto `"1h 30m"`, `"1:30"`, `"1d 2h"` | se guarda en minutos |
| `user` | id de la persona (`GET /me/users-search?q=`) | |
| `team` | id o array de ids (`GET /teams`) | |
| `file` | array de ids de archivo (de `POST /files`) | `config.max_files` |
| `relation` | id o array de ids de registros de la lista destino (hasta 200) | **reemplaza** el conjunto; al leer viene en `relations`, no en `data` |
| `autonumber`, `ai` | string | normalmente no se escriben |
| `computed`, `formula`, `lookup`, `rollup`, `time_tracked`, `created_at`, `updated_at`, `created_by`, `updated_by`, `button`, `approval`, `checklist_progress` | **no se escriben** | sólo lectura |

## 4. Leer

**Forma de las respuestas** (comprobada contra la API real):

- Una **colección** viene envuelta: `GET /lists/{list}/records` →
  `{ "data": [registros], "meta": { "next_cursor": … } }`; `GET …/fields` →
  `{ "data": [campos] }`.
- Un **recurso suelto** viene tal cual, SIN sobre: `GET/POST/PATCH …/records/{id}`
  devuelve el registro `{ "id", "list_id", "data": { "f142": … }, "relations",
  "parent_id", "created_at", "updated_at", … }`; `GET /whoami` devuelve
  `{ user, tenant, role, token }`.
- Trampa: en un registro, `data` son **sus valores**, no un sobre. Nunca
  desenvolver con `json.data ?? json` a ciegas: decidir por ruta.

- **Cursor** (para recorrer todo): `limit` (hasta 200, por defecto 50) y
  `cursor=<meta.next_cursor>` hasta que venga `null`.
- **Página** (para mostrar): `page`, y `with_total=1` para `meta.total`.
- `sort=field_{id}:asc,field_{id2}:desc` · `search=` (lo que se ve en la lista:
  texto, etiqueta de una opción, nombre de una persona, y números y fechas con el
  formato de la empresa — «1.500.000», «15/03/2026»; `#28` es el registro 28;
  también por el título de los registros vinculados y los campos traídos de su
  lista) ·
  `ids=1,2,3` · `parent={id}` (subtareas) · `include_subtasks=1` ·
  `related_to={campo relation}:{registro}` (los vinculados).
- **`filter_tree`** (JSON en el query string, url-encoded):

```json
{ "type": "group", "logic": "and", "children": [
  { "type": "condition", "field_id": 102, "op": "eq", "value": "pagado" },
  { "type": "condition", "field_id": 110, "op": "between_relative", "value": "last_7_days" }
] }
```

Operadores: `eq, neq, gt, gte, lt, lte, contains, not_contains, starts_with,
ends_with, in, nin, is_null, is_not_null, between_relative` (este último sólo
fechas; presets como `today`, `this_month`, `last_30_days`, `next_7_days`… en
`DATE_RANGE_PRESETS` de `packages/shared/src/schemas/filter.ts`, resueltos en la
**zona horaria de la empresa** en cada consulta). Hasta 5 niveles
y 200 condiciones. Una relación no se filtra por aquí: usar `related_to`.

- `GET /search?q=` busca en todas las listas que ve la persona.
- `GET /lists/{list}/fields/{field}/values` → los valores distintos de un campo
  (para armar un selector en la otra app).

## 5. Escribir

```http
POST /api/v1/lists/12/records
{ "data": { "f101": "Ana Gómez", "f103": "ana@ejemplo.com", "f102": "nuevo" } }
```

- `PATCH /lists/{list}/records/{id}` `{ "data": { "f102": "pagado" } }`.
- `DELETE` lo manda a la **papelera** (recuperable).
- **Lotes** (hasta 500 por pedido; usar SIEMPRE para más de un registro):
  - `POST …/records/batch` `{ "items": [ { "data": {…} }, … ] }` →
    `{ created: [{index, record}], failed: [{index, code, message, errors}] }`.
  - `PATCH …/records/batch` `{ "items": [ { "id": 1, "data": {…} }, … ] }` →
    `{ updated, failed, cell_errors }`. Con `expect` por ítem, una fila que otro
    cambió no se pisa (vuelve como conflicto).
  - `POST …/records/batch-delete` `{ "items": [ { "id": 1 }, … ] }`.
  - Un lote **no es todo o nada**: revisar `failed` y reintentar sólo esas filas.
- **Archivos**: `POST /files` multipart (campo `file`) → id; luego en el campo
  `file` del registro `"f120": [id]`.
- **Subtareas**: `parent_id` al crear.
- **Descripción** (documento enriquecido): `GET/PATCH …/records/{id}/description`.
  `base_version` (opcional) lo usa la propia app para no pisar lo que guardó
  otra persona (`409` `description_conflict`). Una integración lo omite: sin él
  se guarda como siempre y reemplaza lo que haya, así que conviene leer antes.
- **Comentarios**: `POST …/records/{id}/comments` con `{ "body": "texto" }`
  (hasta 10.000 caracteres). Sirven para dejar constancia de lo que hizo la
  integración sin tocar los campos.

## 6. Patrones

**Upsert por clave externa** (no hay un «upsert» nativo):

1. Al configurar, crear en la lista un campo `text` «ID en <otra app>» con
   **«Sin repetidos»** (`POST /lists/{list}/fields` con `"is_unique": true`) y
   guardar su `f{id}`. La app hace cumplir el único con un candado en la base:
   aunque dos reintentos lleguen a la vez, el segundo alta falla con 400
   `validation_failed` y en `data.errors.<slug>` el texto «… ya está en otro
   registro: «…» no admite valores repetidos» (reconocerlo por ese campo y tratarlo
   como «ya existe»: buscar y hacer `PATCH`). Los registros en la papelera **no**
   cuentan: borrar uno libera su clave.
2. Para cada dato: `GET …/records?filter_tree=<eq sobre ese campo>&limit=1`.
   Si existe → `PATCH`; si no → `POST`. Para muchos: buscar en tanda con `in`
   (hasta 200 valores por consulta) y luego un `batch` de altas y otro de cambios.
3. Guardar en la otra app el id del registro de Imagina Base (mapa de ida y vuelta).

**Sincronizar sin bucles**: si las dos apps se avisan entre sí (webhook en las dos
direcciones), marcar el origen. Cuando la otra app recibe `record.updated` que
ella misma provocó (el `changes` sólo trae lo que ella escribió) no debe volver a
escribir. Formas: un campo «Última sincronización» que la integración escribe y
compara, o ignorar los cambios cuyos `after` ya coinciden con lo guardado.

**Leer mucho**: cursor con `limit=200`, nunca `page` alta (offset caro), y
pedir sólo lo que cambió (filtro por fecha de modificación) en vez de todo.

## 7. Límites, errores y reintentos

- **300 pedidos/min por token y 1.200/min por empresa**. Cada respuesta trae
  `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`; al pasarse,
  **429** con `Retry-After` (segundos): esperar eso y reintentar. Con lotes de
  500 casi nunca hace falta acercarse al límite.
- Errores: `{ "code": "…", "message": "…", "data": { "status": N, "errors": { "<slug>": "motivo" } } }`.
  Ojo: `errors` viene por **slug** del campo (no por `f{id}`): traducir con el
  mapa de campos para mostrarlo en la otra app.

| Código | HTTP | Qué hacer |
|---|---|---|
| `unauthorized` | 401 | Falta la cabecera o el token no tiene la forma `ib_pat_…` |
| `api_token_invalid` | 401 | Vencido, revocado, de otro uso o sin el módulo `api` → avisar a la persona, no reintentar |
| `api_route_not_allowed` | 403 | La ruta no está abierta al token |
| `api_read_only` | 403 | Token `read` intentando escribir |
| `api_token_tenant_mismatch` | 403 | `X-Tenant-Id` de otra empresa |
| `validation_failed` | 400 | Ver `data.errors` por campo; corregir el dato |
| `managed_field_locked` | 403 | Campo administrado por la app (cobros, SLA): no se escribe |
| `api_rate_limited` | 429 | Esperar `Retry-After` |
| 5xx / red | — | Reintentar con espera creciente (1 s, 4 s, 16 s…), máx. 5 |

- Reintentar un `POST` que se cortó puede duplicar: **antes de reintentar un alta,
  buscar por la clave externa** (patrón de §6), y tener ese campo «Sin repetidos»
  como red. No hay `Idempotency-Key`.
- CSRF: los programas (sin `Origin` ni `Sec-Fetch-Site`) pasan. **Nunca** llamar a
  la API con el token desde el navegador de un visitante (el token quedaría
  expuesto): siempre desde el servidor de la otra app.

## 8. Ejemplos

Node 18+ (fetch):

```js
const BASE = process.env.IMAGINA_BASE_URL;   // https://base.imagina.cloud/api/v1
const TOKEN = process.env.IMAGINA_BASE_TOKEN; // ib_pat_…

async function ib(method, path, body, tries = 0) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 429 && tries < 5) {
    await new Promise((r) => setTimeout(r, Number(res.headers.get('retry-after') ?? 2) * 1000));
    return ib(method, path, body, tries + 1);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.message ?? res.statusText), { code: json.code, status: res.status, errors: json.data?.errors });
  return json;
}

// Recorrer toda una lista con cursor
async function* allRecords(listId) {
  let cursor = null;
  do {
    const q = new URLSearchParams({ limit: '200', ...(cursor ? { cursor } : {}) });
    const page = await ib('GET', `/lists/${listId}/records?${q}`);
    yield* page.data;
    cursor = page.meta?.next_cursor ?? null;
  } while (cursor);
}
```

PHP / WordPress (`wp_remote_request`). El token va en `wp-config.php`
(`define('IMAGINA_BASE_TOKEN', 'ib_pat_…');`), no en el código del plugin ni en
una opción en claro de la base de datos:

```php
function imagina_base_request(string $method, string $path, ?array $body = null, int $tries = 0) {
    $base  = rtrim(IMAGINA_BASE_URL, '/');   // define('IMAGINA_BASE_URL', 'https://base.imagina.cloud/api/v1');
    $res = wp_remote_request($base . $path, [
        'method'  => $method,
        'timeout' => 15,
        'headers' => ['Authorization' => 'Bearer ' . IMAGINA_BASE_TOKEN, 'Content-Type' => 'application/json'],
        'body'    => $body !== null ? wp_json_encode($body) : null,
    ]);
    if (is_wp_error($res)) return $res;
    $code = (int) wp_remote_retrieve_response_code($res);
    if ($code === 429 && $tries < 3) {   // en una tarea de fondo; nunca dormir en la petición de un visitante
        sleep(max(1, (int) wp_remote_retrieve_header($res, 'retry-after')));
        return imagina_base_request($method, $path, $body, $tries + 1);
    }
    $json = json_decode(wp_remote_retrieve_body($res), true) ?: [];
    if ($code >= 400) {
        return new WP_Error($json['code'] ?? 'imagina_base_error', $json['message'] ?? "HTTP $code",
            ['status' => $code, 'errors' => $json['data']['errors'] ?? []]);
    }
    return $json;
}
```

Llamarlo desde una tarea de fondo (Action Scheduler `as_enqueue_async_action` o
`wp_schedule_single_event`), no en el envío del formulario: si la API tarda o
falla, el visitante no lo sufre y se puede reintentar.

Python (requests):

```python
import os, time, requests

BASE = os.environ["IMAGINA_BASE_URL"]      # https://base.imagina.cloud/api/v1
TOKEN = os.environ["IMAGINA_BASE_TOKEN"]
S = requests.Session()
S.headers.update({"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})

class ImaginaBaseError(Exception):
    def __init__(self, status, code, message, errors):
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code, self.errors = status, code, errors

def ib(method, path, json=None, tries=0):
    r = S.request(method, BASE + path, json=json, timeout=15)
    if r.status_code == 429 and tries < 5:
        time.sleep(int(r.headers.get("Retry-After", "2")))
        return ib(method, path, json, tries + 1)
    body = r.json() if r.content else {}
    if r.status_code >= 400:
        raise ImaginaBaseError(r.status_code, body.get("code"), body.get("message"), (body.get("data") or {}).get("errors", {}))
    return body
```
