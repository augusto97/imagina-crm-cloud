# Imagina Base — Aplicación SaaS Standalone

> **Imagina Base**: constructor de bases de datos flexibles como **aplicación
> SaaS multi-tenant**, desacoplado de WordPress. Nace del plugin Imagina CRM
> pero se reposiciona como herramienta de propósito general (Airtable /
> ClickUp / Notion-databases), no como CRM (ADR-S10). Una sola instalación
> operada por Imagina WP en infraestructura propia; cada cliente es un
> *workspace* (tenant) con suscripción.
>
> Este documento es para la app lo que `CLAUDE.md` es para el plugin: la
> fuente de verdad de arquitectura y decisiones. El plugin WP sigue vivo como
> producto hermano; ambos comparten el diseño de dominio (listas, campos
> dinámicos, slugs, vistas, automatizaciones) pero NO comparten código de
> backend.

---

## 1. Resumen

| | |
|---|---|
| **Producto** | Imagina Base (constructor de bases de datos flexibles) |
| **Modelo** | SaaS multi-tenant, suscripción por workspace |
| **Backend** | Node 22 + TypeScript + NestJS (adapter Fastify) |
| **Base de datos** | PostgreSQL 16 — schema compartido + `tenant_id` + RLS |
| **Datos dinámicos** | JSONB con índices fijos por lista, sin índices por campo (reemplaza tablas físicas del plugin — ver ADR-S02 y ADR-S32) |
| **Cache / colas** | Redis 7 + BullMQ |
| **Realtime** | WebSockets (invalidación push) — fase 2 |
| **Frontend** | El SPA React del plugin, adaptado (fork) |
| **Infra día 1** | 1 VPS (8 GB), Docker Compose, Caddy, backups a object storage |
| **Billing** | Stripe (evaluar dLocal/Wompi para LATAM) |

### Por qué existe (qué nos restringía WordPress)

1. **WP-Cron no confiable** → automatizaciones imprecisas. Cloud: workers + cron real.
2. **Sin WebSockets** → datos stale hasta recargar. Cloud: la UI se actualiza sola.
3. **Sin FTS decente** → índice BM25 casero sobre MySQL. Cloud: FTS nativo de Postgres.
4. **Bootstrap WP por request** (50–150 ms de overhead). Cloud: proceso persistente (1–5 ms).
5. **Una tabla MySQL por lista** — correcto para 1 sitio, inviable para miles de tenants.
6. **UI dentro de wp-admin** → hash router, prefijos CSS, bundle capado. Cloud: shell propio (referencia estética: dashboard de Cloudflare / Linear).

---

## 2. Stack tecnológico

### Backend
- **Node 22 LTS + TypeScript estricto** (`strict: true`, mismo estándar que el front).
- **NestJS con adapter Fastify** — módulos + DI por constructor: el mismo patrón
  Container/Service/Repository que ya usa el plugin, con tipos.
- **Drizzle ORM** para SQL tipado + fragmentos raw para las queries JSONB
  dinámicas (Prisma no encaja con SQL dinámico pesado).
- **Zod** para validación — **los mismos schemas se comparten con el frontend**
  vía package `shared/` del monorepo. Un shape, una definición, cero drift.
- **BullMQ** (Redis) para colas: automatizaciones, emails, exports, webhooks.
- **Socket.io** (`@nestjs/websockets`) para realtime.

### Frontend
- El SPA actual (React 18 + TanStack + Zustand + shadcn/Tailwind) **forkeado** al
  monorepo. Cambios:
  - `api.ts`: base URL + auth por token (adiós nonces).
  - `BrowserRouter` (adiós HashRouter).
  - Shell propio (login, selector de workspace, sidebar) — estética tipo
    panel Cloudflare, que era el objetivo original.
  - El prefijo `imcrm-` de Tailwind **se mantiene** por ahora (quitarlo toca
    cada archivo; no bloquea nada).
  - TanStack Query + persistencia IndexedDB → arranque instantáneo con
    revalidación en background.

### Monorepo
```
imagina-base/                    # dir del repo: imagina-crm-cloud (histórico)
├── apps/
│   ├── api/          # @imagina-base/api    — NestJS
│   └── web/          # @imagina-base/web    — SPA React (fork del plugin)
├── packages/
│   └── shared/       # @imagina-base/shared — Zod schemas + tipos front↔back
├── docker/           # compose files, Caddyfile
└── turbo.json        # pnpm workspaces + Turborepo
```

---

## 3. Modelo de datos (la decisión central)

### 3.1 JSONB en vez de tablas físicas

El ADR-001 del plugin (tabla MySQL real por lista) era correcto para una
instalación. En SaaS: miles de tenants × decenas de listas = cientos de miles
de tablas → backups lentos, migraciones imposibles, `information_schema`
degradada, DDL en runtime con locks.

**Reemplazo**: una tabla `records` universal con columna `data jsonb`.

```sql
CREATE TABLE records (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id   bigint NOT NULL REFERENCES tenants(id),
    list_id     bigint NOT NULL REFERENCES lists(id),
    data        jsonb  NOT NULL DEFAULT '{}',
    created_by  bigint NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);

CREATE INDEX idx_records_list    ON records (tenant_id, list_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_records_data    ON records USING gin (data jsonb_path_ops);
-- FTS sin columna extra (reemplaza el índice BM25 casero del plugin):
CREATE INDEX idx_records_fts     ON records USING gin (jsonb_to_tsvector('simple', data, '["string"]'));
```

### 3.2 Claves del JSONB: por field ID, nunca por slug

**Continuidad del ADR-008 del plugin** (doble identidad slug/físico): las
claves dentro de `data` son `"f{field_id}"` — inmutables. El slug del campo
sigue siendo editable y NUNCA toca los datos.

```jsonc
// record.data
{
  "f101": "CC Fundadores",        // text
  "f102": 1000000,                // currency (number nativo JSON)
  "f103": "activo",               // select (value de la opción)
  "f104": ["web", "hosting"],     // multi_select
  "f105": "2026-05-31"            // date (ISO)
}
```

Renombrar un slug = un UPDATE en `fields`. Cero migración de datos. Igual que
el plugin, misma regla de oro: *el slug es etiqueta humana, el ID es la verdad*.

### 3.3 Campos "indexados" — sin índices físicos por campo (ADR-S32)

Hasta v0.1.256, marcar un campo como indexado creaba uno o dos índices por
expresión sobre la tabla compartida `records` (parciales por `list_id`). Desde
v0.1.257 **no se crean índices por campo** y la migración 0064 borró los que
había: el flag `fields.is_indexed` se conserva por compatibilidad (API, MCP,
plantillas guardadas) pero no tiene efecto físico, y la interfaz ya no lo
ofrece. El motivo, con números, está en ADR-S32.

El rendimiento del listado sale de los índices FIJOS de la tabla —
`(tenant_id, list_id, id)` acota el recorrido a las filas de la lista— y del
`QueryBuilder`, que conserva su diseño del plugin (slug → field → expresión SQL
con whitelist estricta) compilando a expresiones JSONB tipadas
(`(data->>'fN')::numeric`, `::date`, etc.).

### 3.4 Tablas del sistema

Mismas entidades que el plugin, con `tenant_id` en todas:

```
tenants(id, slug, name, plan, settings jsonb, ...)
users(id, email, password_hash, name, locale, ...)
memberships(user_id, tenant_id, role)          -- roles: admin/manager/agent/viewer/client
lists(id, tenant_id, slug, name, icon, color, settings jsonb, position, ...)
fields(id, tenant_id, list_id, slug, label, type, config jsonb, is_required,
       is_unique, is_indexed, position, ...)   -- sin column_name: ya no hay columnas físicas
records(...)                                    -- §3.1
relations(id, tenant_id, field_id, source_record_id, target_record_id)
saved_views / saved_filters / comments / activity / slug_history
automations / automation_runs
dashboards
attachments(id, tenant_id, record_id?, storage_key, mime, size, ...)
```

`slug_history` y los redirects se conservan tal cual (funcionan igual).

### 3.5 Escala prevista (para no repetir la historia de ClickUp)

- **Particionamiento declarativo** de `records` por `tenant_id` (hash) cuando
  la tabla supere ~50M filas — el camino está pavimentado desde el día 1, no
  requiere re-arquitectura.
- `pg_stat_statements` activo desde el día 1: toda query > presupuesto se
  detecta antes de que duela.
- Cursor pagination (keyset) en todos los listados — nunca OFFSET profundo.

---

## 4. Multi-tenancy

**Schema compartido + `tenant_id` + Row-Level Security.** (No DB-por-tenant:
esa necesidad venía de las tablas dinámicas; con JSONB desaparece.)

```sql
ALTER TABLE records ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON records
    USING (tenant_id = current_setting('app.tenant_id')::bigint);
-- (idéntico en lists, fields, saved_views, comments, ...)
```

La app setea `SET LOCAL app.tenant_id = :id` al inicio de cada transacción
(interceptor NestJS). **Defensa en profundidad**: aunque un bug de aplicación
olvide el `WHERE tenant_id`, Postgres no devuelve filas de otro tenant.

- Resolución del tenant: subdominio (`acme.imaginacrm.com`) o header en API.
- Plan enterprise futuro: instancia dedicada (mismo código, otra DB) — se
  vende como premium, no complica el core.

---

## 5. Auth y roles

- **Sesiones opacas en Redis** (token httpOnly cookie para el SPA + Bearer
  para API pública futura). Sin JWT stateless: revocación instantánea > moda.
- Login email/password + magic links (el portal del plugin ya los usa) +
  2FA TOTP en fase 4.
- **Roles por membership** — los mismos 5 del plugin: `admin`, `manager`,
  `agent`, `viewer`, `client`. La matriz de capabilities del plugin (Fase 7)
  se porta conceptualmente igual.
- El **portal del cliente** es el mismo concepto: usuarios rol `client`
  vinculados a un record, con template configurable. Ya no necesita
  shortcode — es una ruta pública del SPA (`/portal/...`).

---

## 6. Contrato REST

**Hereda los shapes del plugin** (`imagina-crm/v1`) donde tenga sentido — es
lo que permite migrar el frontend módulo a módulo casi sin tocarlo:

```
/api/v1/lists · /lists/{idOrSlug} · /lists/{list}/fields · /lists/{list}/records
/api/v1/lists/{list}/records/grouped-bundle   (el batch endpoint se conserva)
/api/v1/lists/{list}/views · /slugs/check · /slugs/history
/api/v1/dashboards · /automations · /portal/me
+ nuevos: /auth/* · /workspaces/* · /billing/* · /admin/* (panel interno)
```

Cambios respecto al plugin:
- Auth por sesión/Bearer (no `X-WP-Nonce`).
- **Endpoint `GET /bootstrap`**: workspace + listas + fields + views + user en
  UN request → primer paint con 1 round-trip (hoy son 4-5).
- Cursor pagination: `?cursor=` en vez de `?page=` (el shape de respuesta
  incluye `meta.next_cursor`).
- Validación con los MISMOS Zod schemas que usa el front (package `shared/`).

---

## 7. Realtime (fase 2)

**Qué es**: la UI se actualiza sola, sin recargar. NO es co-edición de texto
tipo Google Docs (eso sería CRDT — fuera de alcance, no lo necesita el
producto).

**Diseño — "invalidación push"** (barato, 90% del valor):

1. Toda mutación exitosa publica `{tenant_id, topic: 'records', list_id}` en
   Redis pub/sub.
2. El gateway Socket.io lo reenvía a los sockets suscritos de ese tenant.
3. El frontend invalida la query de TanStack correspondiente → re-fetch
   automático → el Kanban/tabla/dashboard se actualiza solo.

Casos que habilita: dos agentes viendo el mismo tablero se ven mover cards;
una automatización cambia un estado y la lista abierta lo refleja; el cliente
edita en el portal y el admin lo ve al instante.

Un **sync engine** completo (estilo Linear: replicación local + mutaciones
offline) queda explícitamente fuera del MVP — solo se considera si el producto
lo exige (ADR-S06).

---

## 8. Automatizaciones

El motor del plugin (triggers/actions/runs) se porta conceptualmente igual,
sobre infraestructura real:

- **BullMQ**: cada trigger encola un job; workers dedicados los procesan con
  retries + backoff + dead letter queue.
- `scheduled` y `due_date_reached` usan **repeatable jobs** de BullMQ — por fin
  precisos al minuto (adiós WP-Cron).
- `automation_runs` con logs, igual que el plugin.
- Webhooks salientes con firma HMAC + retries.

---

## 9. Búsqueda

- **Fase 1**: Postgres FTS (`jsonb_to_tsvector`, índice del §3.1) +
  `pg_trgm` para fuzzy. Reemplaza el motor BM25 casero del plugin.
- **Upgrade opcional** (si un tenant grande lo exige): Meilisearch self-hosted
  en el mismo VPS — indexación via cola, sin cambiar la API del front.

---

## 10. Archivos

- Object storage S3-compatible (Hetzner Object Storage / Cloudflare R2) para
  la plataforma (`STORAGE_DRIVER=s3`), o disco local.
- Cada empresa puede guardar en SU bucket (ADR-S36): no cuenta para el plan y
  se descarga directo de ahí con un enlace prefirmado. Cada archivo recuerda
  dónde quedó (`attachments.storage_connection_id`).
- La subida pasa por el API (streaming); la descarga de un bucket, no.
- `attachments` guarda metadata; antivirus scan en cola (fase 4).

---

## 11. Billing y planes

- **Mercado Pago** (COP) + PayPal (USD) detrás de `PaymentGateway` (ADR-S12;
  Stripe no opera en Colombia). Dos formas de pagar (ADR-S30): N meses de una
  vez (PSE, Nequi, tarjeta, efectivo) o renovación automática con tarjeta.
  Cada pago aprobado extiende `paid_until`; vencido + 5 días de gracia →
  solo-lectura.
- Suscripción por workspace; límites por plan (nº de records, usuarios,
  automatizaciones/mes, storage) aplicados por un `PlanGuard` central.
- Trial 14 días sin tarjeta. El workspace nunca se borra al impagar: se
  degrada a solo-lectura (misma filosofía que ADR-007 del plugin: los datos
  del cliente son del cliente).

---

## 12. Infraestructura

### Día 1 (1 VPS 8 GB, ~€15/mes)
```
Caddy (TLS automático, wildcard *.imaginacrm.com)
 ├─ apps/api  (Node, stateless, ×1)
 ├─ apps/web  (estáticos servidos por Caddy)
 ├─ worker    (BullMQ, mismo build de api con flag)
 ├─ PostgreSQL 16
 └─ Redis 7
Backups: pg_dump diario + WAL → object storage (retención 30 días)
Monitoreo: Sentry (front+back) · uptime externo · pg_stat_statements
```

### Reglas para poder escalar sin re-arquitectura
1. **API stateless** (sesiones en Redis, archivos en object storage) — escalar
   = agregar contenedores tras un LB.
2. **Monolito modular** — módulos NestJS bien separados, UN deploy. Nada de
   microservicios (ADR-S05).
3. Socket.io con Redis adapter desde el día 1 (multi-nodo listo).
4. Migraciones siempre backward-compatible (deploy sin downtime).

---

## 13. Contratos de rendimiento (herencia endurecida del plugin §11)

| Métrica | Objetivo |
|---|---|
| GET /records, 100k filas, 2 filtros, cursor 50 | p95 ≤ 100 ms |
| GET /bootstrap (primer paint) | p95 ≤ 150 ms, 1 round-trip |
| Mutación record (PATCH) | p95 ≤ 60 ms |
| Push realtime mutación → UI de otro usuario | ≤ 1 s |
| Bundle JS inicial (gzip) | ≤ 250 KB |
| Cold start de la app con cache IndexedDB | contenido visible < 200 ms |
| Búsqueda FTS, 1M records por tenant | p95 ≤ 200 ms |

Presupuestos = contrato: CI corre benchmarks contra un dataset seed de 100k
records y falla el build si se rompen.

**Vista agrupada en UNA vuelta (v0.1.224).** `grouped-bundle` acepta
`expand=all` + `collapsed=[…]` (lista JSON): trae los grupos, las filas de
TODOS los abiertos y sus agregados en una sola request. Antes el front pedía
los grupos y, con la respuesta, las filas de los abiertos: cada búsqueda eran
dos vueltas en serie y los grupos que traía la búsqueda nueva se veían vacíos
entre medio (y además disparaban una request de filas y otra de agregados por
grupo). En el servidor sólo se arman los grupos presentes en la consulta, de a
3 en paralelo (tope 40 que se abren solos). Las claves de grupo viajan como
JSON porque la de un multi_select es un JSON con comas. En modo agrupado el
listado plano no se pide, y la tabla va memoizada con callbacks de identidad
estable: tipear en el buscador ya no re-dibuja todas las filas.

---

## 14. Seguridad

- RLS como segunda línea (§4) + whitelist de expresiones en QueryBuilder
  (herencia del plugin) + Zod en cada boundary.
- Rate limiting por tenant y por IP (Redis).
- **En qué proxy se cree** (`TRUST_PROXY`, v0.1.202): de `X-Forwarded-*` salen
  el IP del rate limit, el que ve la persona en "Dispositivos conectados" y el
  host del que se deriva el issuer OAuth del MCP (ADR-S21 fase 4). Por eso NO
  se confía en toda la cadena: el default es `loopback`, el proxy de esta misma
  máquina. Y el proxy **sobrescribe** `X-Forwarded-Host` en vez de dejar pasar
  la del cliente — sin eso, confiar en el proxy equivale a confiar en
  cualquiera. OJO: un número (hop-count) NO sirve; desde fastify 5.12 significa
  "no confiar en nadie" y rompería el proxy legítimo en silencio.
- **Egreso anti-SSRF** (`safeWebhookFetch`, SEC-03 → SEC-23 en v0.1.225): toda
  petición saliente con destino elegido por un tenant pasa por el guard. Se
  valida la IP por NÚMEROS, no por texto: el literal IPv6 viene con corchetes en
  `URL.hostname` (sin quitarlos, `[::ffff:a9fe:a9fe]` saltaba el control entero
  porque node no llama a `lookup` para IPs literales), y toda IPv6 que embebe
  una IPv4 (mapped, compatible, NAT64, 6to4) decide por esa IPv4. Sólo unicast
  global IPv6. El llamador no puede fijar `Host` ni cabeceras de framing, y hay
  tope de tiempo TOTAL además del de inactividad. El admin de Caddy va en un
  socket unix, no en `localhost:2019`.
- **Sesiones del portal** (SEC-24, v0.1.225): canjear un enlace del portal abre
  una sesión ATADA a la empresa del enlace (`portalTenantId`) que sólo sirve
  para `/portal/*`; el rol `client` no pasa por `TenantGuard`. El enlace no se
  emite para superadmins ni cuentas desactivadas, y a quien lo pide sólo se le
  devuelve si la cuenta es de su empresa (recién creada o ya cliente suya): una
  cuenta que existía por su cuenta lo recibe sólo por correo. La consola de
  plataforma exige una sesión abierta con contraseña (`via: 'password'`).
- **ACL por lista en TODA lectura** (SEC-25, v0.1.226): el scope de lectura
  del rol y sus campos ocultos no se aplican sólo al listado — también a los
  agregados (pie, grupos, tableros, asistente), al autocompletado de filtros, a
  la actividad, a los archivos y al orden/filtro/búsqueda (un campo oculto no se
  filtra ni se ordena: sería un oráculo). El export JSON completo es para
  `manage_lists`; el resto exporta CSV, que ya respetaba el ACL. Una vista
  pública que no se puede aplicar no muestra NADA (fail-closed).
- **Cuentas** (SEC-26, v0.1.226): un código TOTP vale una vez, hay tope de
  fallos de 2FA por usuario (no sólo por desafío), el reset de contraseña es de
  un solo uso atómico y revoca también los tokens de acceso, y el índice de
  sesiones de un usuario nunca se acorta.
- **SMTP de las empresas** (SEC-27, v0.1.226): sólo servidores públicos
  (`SMTP_ALLOW_PRIVATE_HOSTS` para un relay interno a propósito), validado al
  guardar y fijado a la IP al enviar; el diagnóstico tampoco toca la red
  interna.
- Las decisiones del rate limit se toman sobre el PATH, nunca sobre `req.url`
  (trae la query: `?/health` salteaba el límite, SEC-28).
- **Pagos** (SEC-29, v0.1.228): una orden de PayPal aprobada se CAPTURA antes
  de activar el plan; sólo una captura `COMPLETED` activa.
- **Importaciones** (SEC-30, v0.1.228): el archivo de una empresa no puede traer
  symlinks (se leerían archivos del servidor) y las cuentas NUEVAS no heredan
  contraseña/verificación/2FA del archivo salvo que el operador marque que
  viene de un servidor de confianza. El import CSV respeta el "puede crear" de
  la lista, los campos ocultos al rol y `manage_fields` para crear campos u
  opciones.
- **Automatizaciones e IA** (SEC-31, v0.1.228): la lista destino de "crear
  registro" tiene que ser de la empresa; el límite de registros del plan se
  aplica en `RecordsService.create` (vale para IA/MCP, "actualizar desde
  archivo", automatizaciones y recurrencias); una propuesta de IA se aplica
  una sola vez (candado); los accesos por persona que propone la IA se
  mezclan con los existentes; una automatización se lee/cambia/borra sólo
  desde su lista; y poner/ver recurrencias exige alcanzar la fila con el ACL.
- **Dominios y OAuth** (SEC-32, v0.1.228): dominio propio con prueba de
  propiedad por TXT (ver ADR-S17); el `authorize` del OAuth ya no redirige
  solo con un error (era un open redirect con registro abierto) y la pantalla
  "Autorizar" advierte cuando el destino no es Claude ni esta computadora.
- **Las cabeceras de seguridad no dependen del proxy** (v0.1.227): la
  auto-actualización no toca la config del proxy (es de root), así que lo que
  sólo vivía ahí no llegaba a los servidores ya instalados — y en un panel tipo
  ServerAvatar nunca estuvo. Ahora el API manda HSTS en producción sobre HTTPS,
  el HTML de los dos SPA trae su CSP en un `<meta>` (inyectado en el build) y el
  cliente se niega a montarse encuadrado por otro origen (`frame-ancestors` no
  se puede declarar en un `<meta>`). Las cabeceras del proxy siguen siendo la
  capa más fuerte y se recomiendan; la de la app es el piso garantizado.
- **Auditoría IV** (SEC-46..49, v0.1.514, ADR-S121): fuerza bruta sin
  bloquear cuentas ajenas (tope por correo + red y techo por correo), argon2
  con compuerta (3 a la vez → 503), lo que da control de la cuenta pide la
  contraseña, la consola de plataforma exige 2FA, registro con trampa + sello +
  captcha de la plataforma, sesiones con hash en Redis y 90 días de máximo;
  automatizaciones con tope de pasos, presupuesto por corrida y cupo por
  empresa; topes de tiempo HTTP, API en 127.0.0.1 en producción, límites por
  clase de ruta; y quien edita un tablero o pide un agente responde con SU
  acceso.
- Secrets fuera del repo (env / SOPS). CSP estricta. Cookies httpOnly+secure.
- Auditoría: `activity` registra todo (ya existe el diseño en el plugin).
- Backups cifrados; restore drill mensual.

---

## 15. Roadmap

| Fase | Semanas | Contenido |
|---|---|---|
| **F0 — Fundaciones** | 1 | Monorepo, CI, Docker, esqueleto NestJS+Drizzle, auth básica, tenancy+RLS, `shared/` con primeros Zod schemas |
| **F1 — Core dominio** | 3–4 | lists/fields/records/views/slugs+history, QueryBuilder JSONB, endpoint bootstrap, front conectado (tabla + filtros + drawer funcionando) |
| **F2 — Vistas + realtime** | 2 | Kanban/Cards/Calendar/agrupada, dashboards, comments/activity, invalidación push |
| **F3 — Automatizaciones + portal** | 2 | Motor sobre BullMQ, editor visual (se reutiliza), portal del cliente, editor de plantillas (se reutiliza) |
| **F4 — Comercial** | 1–2 | Stripe, onboarding, límites por plan, panel admin interno, emails transaccionales |
| **F5 — Hardening** | 1 | Backups+restore drill, monitoreo, benchmarks CI, beta con 2–3 clientes reales |

**Total MVP: ~10–12 semanas.**

---

## 16. Puente plugin ↔ app

Sin clientes del plugin en producción hoy → **no se construye herramienta de
migración en el MVP**. Se protege el futuro barato:

- El formato de export del plugin (JSON: listas + fields + records + views) se
  documenta como **formato de intercambio**.
- La app tendrá import genérico (CSV + ese JSON) en F4. Si mañana un cliente
  del plugin quiere pasarse, el camino existe sin haberlo pagado por
  adelantado.

---

## 17. ADRs

**ADR-S01 — SaaS multi-tenant, no self-hosted distribuible.**
Una instalación operada por nosotros. El soporte de N entornos heterogéneos
(la carga del modelo plugin) no escala para el equipo.

**ADR-S02 — Postgres + JSONB reemplaza tablas físicas dinámicas.**
*Supersede al ADR-001 del plugin (solo para la app).* Schema estable, cero DDL
en runtime, particionable, FTS nativo, RLS. Las claves de `data` son
`"f{field_id}"` inmutables — el espíritu del ADR-008 (slug editable /
identidad física inmutable) se conserva intacto.

**ADR-S03 — TypeScript end-to-end (NestJS + Drizzle + Zod).**
Un solo lenguaje en todo el stack; schemas de validación compartidos
front↔back. El costo (reescribir la lógica PHP en TS, ~2-3 semanas) se paga
una vez; la unificación se cobra en cada feature futura.

**ADR-S04 — Schema compartido + tenant_id + RLS, no DB-por-tenant.**
Una migración, un backup, RLS como garantía de aislamiento. Instancia
dedicada solo como plan enterprise futuro.

**ADR-S05 — Monolito modular. Prohibidos los microservicios en esta etapa.**
Un deploy, módulos NestJS separados. La complejidad distribuida no se paga
hasta que exista el problema que la justifique.

**ADR-S06 — Realtime = invalidación push, no sync engine.**
WebSocket que invalida caches del cliente. CRDT/replicación local fuera de
alcance salvo demanda real del producto.

**ADR-S06 — addendum (v0.1.461): cada aviso dice quién lo originó.**
`RtInvalidate.origin` deja de ser decorativo. El servidor lo completa solo
desde un `AsyncLocalStorage`: `tab:<id>` si el pedido trae `X-Rt-Origin` (un id
por pestaña que manda el front en cada pedido), `request` si no (API con token,
MCP, n8n, formularios públicos), `job:<cola>` en cada trabajo de BullMQ y
`system` fuera de todo eso (temporizadores, lo que sigue después de responder).
La ventana que junta los avisos de registros por lista da un aviso SIN origen si
mezcla orígenes. Regla del front: un aviso es «eco» —y no refresca— sólo si lo
escribió ESTA pestaña y la pestaña acaba de cambiar esa lista (su mutación ya la
refrescó). Lo demás refresca siempre, en particular lo que una automatización
cambió por una edición de la misma pestaña. No se usa una ventana de tiempo para
decidir el eco: una ventana se come cambios legítimos que llegan dentro de ella.

**ADR-S07 — El contrato REST hereda los shapes del plugin.**
Mismos JSON shapes donde aplique → el frontend se migra módulo a módulo con
cambios mínimos.

**ADR-S08 — Frontend compartido por fork, no por paquete.**
Copiar el SPA al monorepo y divergir. Un paquete compartido plugin↔app
agregaría fricción de versionado prematura; se re-evalúa si ambos productos
conviven a largo plazo.

**ADR-S09 — Los datos nunca se secuestran.**
*Herencia del ADR-007.* Impago → workspace solo-lectura + export disponible.
Jamás borrado ni bloqueo de lectura.

**ADR-S10 — El producto se llama "Imagina Base" y NO es un CRM.**
El plugin origen (`imagina-crm`) resuelve un caso de uso (gestión de
clientes), pero la app cloud es un **constructor de bases de datos flexibles**
de propósito general: listas dinámicas, campos configurables, vistas
(tabla/Kanban/calendario/cards), dashboards y automatizaciones. Un CRM es solo
una de las plantillas que un cliente puede armar. Consecuencias concretas:
- Marca del producto: **Imagina Base**. Scope npm `@imagina-base/*`, DB
  `imagina_base`, cookie de sesión `imbase_session`.
- El repositorio en GitHub conserva el nombre histórico `imagina-crm-cloud`
  (renombrarlo rompería remotes/CI; no aporta valor). El *dir* y la marca son
  "Imagina Base".
- El plugin hermano sigue siendo `imagina-crm` y su namespace REST heredado
  `imagina-crm/v1` se cita como origen del contrato (no se renombra: es otro
  producto).
- El copy de la UI y el material comercial hablan de "bases", "tablas",
  "registros" y "vistas" — nunca de "leads/oportunidades" salvo dentro de una
  plantilla CRM concreta.

**ADR-S11 — Correo por transporte intercambiable, encolado en BullMQ.**
El envío de emails (transaccionales y de automatizaciones) pasa por un
`MailService` que encola en BullMQ (STANDALONE §5) y un worker envía con un
`MailTransport` inyectado. Dos transportes seleccionables por env
(`MAIL_TRANSPORT`): `log` (default — escribe el correo al logger; dev/tests/
degradación) y `smtp` (nodemailer contra un SMTP real). El dominio nunca
conoce el proveedor: enchufar SES/Postmark/Resend es un transporte nuevo, sin
tocar services. Si `smtp` está pedido pero falta `SMTP_HOST`, o si no hay
Redis, degrada sin romper (log / envío directo). URLs absolutas en emails vía
`APP_BASE_URL`. Primer uso: magic link del portal + acción `send_email`.

**ADR-S12 — Pagos por proveedor intercambiable (PayPal + Mercado Pago), no Stripe.**
Stripe no opera en Colombia, así que el cobro va por proveedores locales/
regionales detrás de una interfaz común `PaymentGateway` (mismo patrón que los
transportes de correo, ADR-S11): PayPal (Orders API v2, USD) y Mercado Pago
(Checkout Pro, COP). El dominio (billing) no conoce el proveedor: elige el
gateway, arma el checkout con una referencia opaca `tenantId:plan`, y aplica el
evento del webhook a `tenants.plan/status`. Cada gateway se auto-deshabilita si
faltan credenciales. La autenticidad del webhook la verifica cada gateway sobre
el **cuerpo crudo** (`rawBody`): Mercado Pago con HMAC de `x-signature`; PayPal
con su API oficial `verify-webhook-signature`. Los webhooks son públicos, uno
por proveedor: `POST /api/v1/billing/webhook/{paypal|mercadopago}`. Enchufar
otro medio (PSE, Nequi vía un agregador) es un adapter nuevo, sin tocar billing.
El `setBilling` sigue siendo la única puerta a `tenants.plan/status`, así que
la degradación a solo-lectura por impago (ADR-S09) se mantiene intacta.

**ADR-S13 — Auto-actualización desde GitHub Releases con deploy atómico.**
El servidor se actualiza sin SSH: CI empaqueta cada tag `vX.Y.Z` como un ZIP
autocontenido (API + `node_modules` de prod + SPA + migraciones + `VERSION`) con
su `.sha256` y lo publica como asset del Release. La app lo detecta (job horario
BullMQ → `app_releases`) y un **superadmin de plataforma** (allowlist por env
`PLATFORM_SUPERADMINS`, distinto del admin de workspace) lo instala desde el
panel. Layout de releases atómicos (`releases/ + shared/ + current->`): el nuevo
release se arma AL LADO del vivo y sólo se cambia el symlink `current` (flip
atómico; rollback = repuntar el symlink + restore del dump). Como las colas
BullMQ corren in-process, el job que actualiza vive en el proceso a reiniciar:
se marca el resultado en Redis (compartido, sobrevive al flip) **antes** de
delegar el reinicio+health-check+rollback a `finalize.sh` desacoplado; la app
reconcilia el estado final al bootear. Fail-closed en el checksum; lock + marker
`done` para re-entrancia; auto-sanación de runs colgados. Detalle en
`docs/runbook-updates.md`.

**ADR-S14 — Listas públicas embebibles por token opaco + restricción por dominio.**
Una lista puede exponerse de **solo-lectura** en una URL propia y embeberse por
`<iframe>` en sitios externos, gobernada por un **token opaco** (no filtra ids/
slug internos). El mapeo `token → (tenant, list)` vive en una tabla auxiliar
`public_lists` **SIN RLS** (es un índice público que se consulta *antes* de
resolver tenant); una vez resuelto el tenant, TODA lectura de datos corre dentro
del scope RLS normal (`withTenant`). Sólo se exponen los campos que el admin marca
como visibles (`settings.public.visible_field_slugs`) — la búsqueda y el orden
sólo alcanzan ese subconjunto, nunca un campo oculto. La **restricción por
dominio** del embed se implementa con la cabecera CSP `frame-ancestors` de la
página HTML servida (`GET /public/l/:token`): vacío = cualquiera puede embeber;
con dominios = sólo esos (+`'self'`). La página es HTML autocontenido (CSS+JS
inline) que consume los endpoints JSON públicos (`/public/lists/:token/meta` y
`/records`), así el embed no depende del bundle del admin. Config admin en
`PATCH /lists/:id/public` (`manage_lists`).

**ADR-S15 — Consola de plataforma (operador SaaS) separada de la app de cliente.**
El **operador** (superadmin de plataforma, allowlist `PLATFORM_SUPERADMINS`)
tiene una consola propia para gestionar el negocio, distinta de la app por-tenant.
A diferencia de todo el resto del API —acotado a un tenant por RLS— estos
endpoints (`/platform/*`, `SuperadminGuard`) ven **todas las empresas**: corren
sobre la conexión **base** (rol dueño/superusuario, que hace *bypass* de RLS,
igual que el DDL de índices y las migraciones), nunca dentro de `withTenant`.
Da: `GET /platform/stats` (foto del negocio — empresas por estado/plan, impagas,
usuarios, records, altas 30d), `GET /platform/tenants` (todas las empresas con
plan/estado/uso/owner=primer admin) y `PATCH /platform/tenants/:id` (cambiar
plan / suspender-reactivar, reusa `BillingService.setBilling` → la suspensión es
solo-lectura, ADR-S09). El front monta una sección "Operador → Plataforma" en el
sidebar del admin, visible sólo si el probe del endpoint no da 403 (mismo patrón
que el panel de auto-update).

**Fase 2 — usuarios.** El operador gestiona el ciclo de vida de las cuentas:
`GET /platform/users` (todos + nº de workspaces + flags), `POST /platform/users`
(alta + email de invitación con link para definir contraseña — reusa el token de
reset), `PATCH /platform/users/:id` (desactivar/reactivar) y
`POST /platform/users/:id/reset-password`. La **desactivación** (`users.disabled_at`)
bloquea el login (403 `account_disabled`) y **revoca todas las sesiones** del
usuario al instante (índice inverso `usess:{userId}` en Redis). Guard rail: no se
puede desactivar a un superadmin de plataforma.

**Fase 3 — planes editables en DB.** Los planes dejan de ser una constante y
viven en la tabla `plans` (slug, nombre, límites nullable, activo), editable por
el operador. El `plan` de un tenant pasa a ser un **slug dinámico** (`planSchema`
= string; los 4 built-in quedan como semilla + fallback en `PLAN_LIMITS`).
`PlansService` (en billing, @Global) sirve los límites con **cache de 30s** para
no pegarle a la DB en el hot path (`assertCanCreateRecord`) y `BillingService`
los consume de ahí. Endpoints `GET/POST /platform/plans` y
`PATCH/DELETE /platform/plans/:slug`; `updateTenant` valida que el plan exista;
borrar un plan en uso se rechaza. Front: card "Planes" con edición inline de
límites + alta/baja, y el select de plan de cada empresa se puebla dinámicamente.
Los **precios de checkout** viven en la misma tabla (`price_usd` / `price_cop`):
un plan custom se vende self-serve apenas el operador le pone precio.

**Fase 4 — alta + detalle de empresa.** El operador da de alta una empresa
nueva + su admin en **un paso** (`POST /platform/tenants`, reusa el patrón RLS
de `register`: si el email ya existe lo suma como admin, si no crea la cuenta +
invita). `GET /platform/tenants/:id` devuelve el **detalle** (datos + miembros +
límites del plan). Front: botón "Nueva empresa" con formulario (empresa + email/
nombre del admin + plan) y fila expandible por empresa con sus miembros y uso vs
límite.

**Fase 5 — impersonación de soporte (con auditoría).** El operador puede entrar
como un usuario de un cliente para dar soporte. Recaudos: (1) **auditoría**
append-only (`impersonation_log`: quién→a quién, inicio/expiración/fin), visible
en la consola; (2) **vida corta** con tope duro (1 h — `SessionData.expiresAt`
mata la sesión aunque el TTL de Redis se renueve); (3) **banner** persistente
"Modo soporte" con opción de salir; (4) no se puede impersonar a un superadmin ni
a una cuenta desactivada. `POST /platform/impersonate` cambia la cookie por una
de impersonación (guarda el token original del operador); `POST /auth/stop-
impersonating` la restaura; `GET /auth/me` expone `impersonating` para el banner.
Con esto la consola de operador (F1-F5) queda completa.

---

**Última actualización:** 2026-07-10
**ADR-S16 — Archivos: storage local detrás de interfaz, S3 prefirmado como upgrade.**
El §10 preveía object storage S3-compatible con URLs prefirmadas desde el día 1.
En la infra actual (1 VPS, sin bucket contratado) eso agrega una dependencia
externa y credenciales que no existen en dev/test. Decisión: metadata en la
tabla `attachments` (RLS) y bytes detrás de la interfaz `FileStorage`, con un
driver LOCAL en disco (`UPLOADS_DIR`, claves opacas por tenant, guard de path
traversal). El API sube (multipart, `MAX_UPLOAD_BYTES`) y sirve (stream con
check de sesión + tenant) — a la escala actual proxear bytes es aceptable y
queda medido por /metrics. El driver S3-compatible YA existe
(`STORAGE_DRIVER=s3` + credenciales por env; streams multipart vía SDK,
probado contra MinIO) — el API sigue en el data path; URLs prefirmadas
NATIVAS del bucket quedan como optimización cuando haya bucket productivo.
Los campos `file` guardan el ID del attachment como valor. El portal del
cliente descarga por **URLs firmadas HMAC de vida corta**
(`/files/:id/signed?tenant&exp&sig`, secreto `FILES_SIGNING_SECRET`, 404
opaco): el rol client accede solo a los archivos de SU record, sin sesión de
records. Cuota de storage por plan (`plans.max_storage_mb`, NULL=ilimitado,
enforcement post-upload con rollback) editable desde la consola del operador
y visible en Ajustes.

---

**ADR-S17 — Dominio personalizado por tenant (white-label completo).**
El white-label de marca (ADR de branding, v0.1.57/58) quedaba incompleto si el
cliente entra por el dominio de la plataforma. Decisión: dos niveles de entrada
white-label, ambos resueltos por el header `Host` SIN sesión. (a) **Subdominio
automático** `slug.PUBLIC_BASE_DOMAIN` — si el operador configura la base y su
DNS wildcard, cada workspace ya tiene su URL sin tocar nada. (b) **Dominio
propio** (`crm.acme.com`): vive en `tenants.custom_domain` (UNIQUE global,
migración 0029); el cliente crea un CNAME hacia la plataforma (apex sin CNAME:
registro A, la verificación en vivo compara IPs — mismo patrón resolver que el
DNS del SMTP: timeout 2 s, `unknown` ≠ `missing`) y Caddy emite el certificado
**on-demand** la primera vez que alguien visita el dominio, gateado por
`GET /public/domains/check` (`ask`): solo dominios/subdominios registrados —
nunca certs arbitrarios. `GET /public/boot` devuelve la marca del tenant del
Host (logo por URL firmada) para pintar el login ANTES de autenticarse, y el
front bloquea el workspace al tenant del dominio (un dominio = una empresa).
Los magic links del portal salen por el dominio del tenant
(`DomainsService.baseUrlFor`); los correos de cuenta (reset) siguen por
`APP_BASE_URL`. La cookie de sesión es por-dominio (sin cambios: mismo origen).
Se rechazan como dominio propio la base y sus subdominios (reservados para el
nivel a). Gestión en Ajustes → Marca (solo admin), con verificación en vivo.

**Propiedad del dominio (SEC-32, v0.1.228).** Pedir un dominio ya NO lo
activa: queda como pedido pendiente en `tenants.settings.domain_claim` (con un
código por empresa) y `tenants.custom_domain` sólo guarda dominios
VERIFICADOS. El cliente crea el TXT `_imagina-verify.<dominio>` =
`imagina-verify=<código>` y toca "Verificar propiedad": recién ahí el dominio
entra a `custom_domain` (certificado, marca y magic links). Si otra empresa lo
tenía, pasa a quien probó ser dueño del DNS. Así nadie "reserva" el dominio de
otra empresa (antes el UNIQUE lo bloqueaba para el dueño real). Los dominios ya
configurados antes de esta versión se conservan activos.

---

**ADR-S18 — Cuota mensual de correo por el SMTP de la plataforma.**
El SMTP por empresa (v0.1.65) es opcional: sin él los correos de un tenant
—automatizaciones, accesos al portal— salen por el SMTP de la PLATAFORMA. Eso
deja dos costos del lado del operador: el envío en sí y, sobre todo, la
**reputación del dominio remitente compartido** (un cliente usando la app como
plataforma de mailing quema la entregabilidad de todos). Decisión: cuota
**mensual por plan** (`plans.max_emails_month`, NULL = ilimitado, editable
desde la consola) que cuenta **sólo** los correos enviados por el SMTP de la
plataforma. Con SMTP propio configurado no hay límite ni contador: esos correos
no pasan por nuestra infraestructura, así que el límite es también la palanca
comercial —"si necesitás más, configurá tu servidor"— en vez de un muro.

Contador en `email_usage` (tenant + período `YYYY-MM` en UTC, RLS; migración
0042): se incrementa **después** de un envío exitoso —un correo que no salió no
consume cuota— y el chequeo corre **antes** de entregar, así el mensaje que
excede no se manda. El error es explícito y llega a donde el usuario lo busca:
el run de la automatización queda `failed` con el motivo y el botón de acceso al
portal lo muestra; en la cola de BullMQ se marca `UnrecoverableError` (el mes no
cambia en dos segundos: reintentar es desperdicio). Los correos de **cuenta**
(reset de contraseña, verificación de email, invitaciones de plataforma) no
tienen tenant y por eso nunca se limitan: frenarlos dejaría a una persona
afuera de su propia cuenta. El consumo se ve en Ajustes → Plan y uso (barra
"Correos este mes", con la salida por SMTP propio explicada) y en la consola de
operador (columna por plan + fila en el detalle de cada empresa).

---

**ADR-S19 — Campos a través de una relación: `lookup` y `rollup`.**
Un campo `relation` vincula dos filas pero la fila no "sabe" nada del otro
lado: para ver el teléfono del cliente desde la factura, o cuánto debe un
cliente, había que abrir la otra ficha. Decisión: dos tipos de campo que se
resuelven **en cada lectura** cruzando la tabla `relations` (nunca se
persisten — misma regla que `computed`): `lookup` trae un campo de los
registros vinculados (una lista de valores, uno por vínculo) y `rollup` los
cuenta o agrega (`count`/`sum`/`avg`/`min`/`max`) con un **filtro opcional
sobre la otra lista** ("deuda = suma del monto de las facturas con estado
pendiente"). Son el Lookup/Rollup de Airtable y el Relationship+Rollup de
ClickUp.

La relación sirve **en las dos direcciones**, y el backend deduce cuál: si
el campo `relation` vive en esta lista es "hacia afuera" (ancla
`source_record_id`); si vive en otra lista y apunta a esta, "hacia adentro"
(ancla `target_record_id`) — así Clientes resume Facturas sin tener que
duplicar la relación del otro lado. La config guarda ids
(`relation_field_id`, `target_field_id` — nombres que el blueprint de
plantillas tokeniza solo) y el DTO de campos adjunta la relación
**resuelta** (`through`: dirección, lista del otro lado y el campo destino
con su config) para que la UI formatee el valor sin otra request.

Costo por página (regla de oro nº 8): UNA query por relación para los
lookups —con tope de 50 vinculados por registro, porque una relación inversa
no tiene límite natural— y UNA query agregada por rollup, ambas con la lista
de ids de la página. Los rollups **nunca cargan en memoria** los registros
del otro lado: la agregación y su filtro se compilan a SQL con el MISMO
QueryBuilder whitelisteado de la app (regla de oro nº 4), contra el alias
`rr`. Y como la misma agregación se expresa como subconsulta correlacionada
con `records.id`, un rollup **filtra, ordena y se suma en el pie** de la
tabla y en los widgets ("clientes con deuda > 0"). **Desde v0.1.200 un lookup
también** (los pedidos "por la ciudad del cliente"): su expresión es un
`string_agg` de los valores vinculados, normalizado —distintos y ordenados,
por el mismo motivo que el set de un multi_select— así que se compara como
TEXTO aunque el destino sea numérico, y admite además los operadores de
subcadena. El único que queda afuera es el lookup hacia un `computed`: ése se
evalúa en JS sobre la fila del otro lado y no hay SQL que lo exprese, así que
no se ofrece para filtrar ni agrupar en vez de descartarlo en silencio. Lo que
no resuelve —relación borrada, config a medias— sale vacío en vez de tumbar el
listado. El **export CSV** (v0.1.200) lleva los derivados y la relación
resuelta al TÍTULO del vinculado: el archivo dice lo mismo que la pantalla.
El import no los toma de vuelta, y está bien: un valor derivado no se
escribe. No se encadenan (un lookup
no puede apuntar a otro lookup/rollup): obligaría a resolver grafos en cada
lectura. Un `computed` sí puede usar un rollup como entrada ("cobrado =
total − deuda"), porque los valores through se inyectan antes de evaluar.

**Computed numéricos en SQL (v0.1.229).** Un `computed` se evalúa en JS en
cada lectura, así que el motor de agregados, los filtros y el orden no lo
veían: un tablero que sumaba «valor = stock × costo» respondía «sum sólo
aplica a campos numéricos» (y, como el bundle del tablero evaluaba todo con un
`Promise.all`, un solo widget así tumbaba TODOS los del tablero). Las
operaciones aritméticas (`sum`, `product`, `subtract`, `divide`, `abs`) se
traducen a una expresión SQL sobre las entradas tipadas (`records/computed-sql.ts`,
misma semántica que el evaluador de shared: sum/product ignoran vacíos y dan
NULL si todos lo están, subtract propaga el vacío, divide por cero da NULL),
encadenables y con rollups numéricos como entrada; con eso el computed se
suma/promedia en widgets y pie, se filtra ("margen < 0"), se ordena y se
agrupa, exactamente como un rollup. Las de fecha y `concat` siguen sin
expresión. La expresión se arma sobre el mapa de campos YA recortado por el
ACL: si una entrada está oculta para el rol, el computed no se agrega ni se
filtra (sería un oráculo sobre la entrada oculta). Y el bundle del tablero
evalúa cada widget aislado: uno mal configurado devuelve su propio error
(`{ __error }`, visible en ese widget con el motivo) y el resto se dibuja.

### ADR-S20 — Copias completas, restauración y migración de servidor (v0.1.179)

**Contexto.** El backup lógico (§14, `scripts/backup.sh`) y el PITR protegen
la BASE. Pero levantar la app en otro servidor, o volver a un estado anterior
tras una falla, necesita más que la base: los **archivos subidos** (logos,
adjuntos — `shared/uploads`), los **ajustes de plataforma** que viven en Redis
(`platform:*`: SMTP de plataforma) y, sobre todo, los **secretos del `.env`**
(`SECRETS_KEY`, `FILES_SIGNING_SECRET`): sin ellos las contraseñas SMTP y los
secretos 2FA del dump son ilegibles y las URLs firmadas no validan. Y el
restore tiene que respetar la relación código↔esquema (migraciones
forward-only, ADR-S13).

**Decisión.** Un único artefacto, el **snapshot completo**
(`imagina-snapshot-<UTC>-v<versión>.tar[.gpg]`): `manifest.json` (versión,
migraciones aplicadas, partes con sha256) + `db.dump` (pg_dump custom **con**
privilegios) + `uploads.tar.gz` + `redis-platform.json` + `env.production` +
`checksums.sha256`. Tres scripts que viajan en cada release y son la ÚNICA
implementación (la consola los orquesta, no los duplica):

- `snapshot.sh` — lo produce; retención por cantidad; GPG opcional; usa
  `pg_dump` del host o por `docker exec`, y para Redis un cliente RESP
  propio en Node (`redis-kv.mjs`, sin dependencias) — `redis-cli` no está
  en todos los hosts y el único requisito real de la app es Node.
- `snapshot-restore.sh` — verifica checksums, **rechaza un snapshot más nuevo
  que el código** (esquema con migraciones desconocidas; uno más viejo es
  normal: las pendientes se aplican al final), guarda una copia previa de la
  base actual, `DROP SCHEMA` + `pg_restore` (no `--clean` objeto por objeto,
  así un snapshot viejo sobre código nuevo no deja tablas huérfanas que choquen
  con las migraciones), uploads, Redis, `.env` (en servidor nuevo se instala;
  en uno existente NUNCA se pisa en silencio si los secretos difieren),
  migraciones, arranque y health-check.
- `bootstrap-server.sh` — servidor nuevo en un comando: layout de releases,
  `.env` del snapshot, bundle de la MISMA versión desde GitHub Releases
  (sha256 verificado), restore y (opcional) systemd.

La consola (Plataforma → Copias de seguridad) crea, programa (diaria a una
hora UTC, N conservadas, tick horario en la cola del updater — una operación
a la vez), descarga, restaura (confirmación escrita; el restore corre
desacoplado como el `finalize.sh` del updater porque reinicia el API) y borra.
Los ajustes viven en `platform:backups` → viajan en el snapshot.

**Consecuencias.** RTO de migración de servidor: minutos, sin pasos manuales
de base/archivos/secretos. Las sesiones (Redis) no viajan a propósito: son
efímeras y re-crearlas es un login. Con `STORAGE_DRIVER=s3` los archivos no
viajan (el bucket es la fuente). Un snapshot incluye secretos: se guarda como
tal (permisos 600) o cifrado. Migrar UNA empresa entre instancias (con
re-mapeo de ids) es un problema distinto y tiene su propio ADR-S23.

**Addendum v0.1.440 — Probar cada copia.** Una copia que no se restaura da
una tranquilidad falsa. `scripts/snapshot-verify.sh` restaura el snapshot en
una base TEMPORAL del mismo Postgres (nunca toca la de la app), revisa sumas,
migraciones contra el manifest, tablas, policies, permisos de `imagina_app` y
conteos contra la base viva, y la borra al terminar aunque falle. Lo decide
una función pura (`backup-verify.ts`: `ok` / `warning` / `failed` /
`skipped`), corre con el mismo candado de las copias y en la cola del
updater, a mano o tras cada copia programada (`verify_auto`, encendido de
fábrica); el resultado vive en Redis `backups:verify` (no viaja en el
snapshot) y una copia que no se restaura abre un aviso crítico al operador.
Se eligió la misma instancia de Postgres y no un contenedor aparte: no
necesita Docker ni otra imagen en el servidor, y lo que se prueba es
justamente lo que haría una restauración real allí.

### ADR-S21 — Asistente IA de estructura: propone, la persona aplica (v0.1.181)

**Contexto.** La app ya ofrece todo lo que un cliente necesita para armar su
base (listas, campos, vistas, tableros, automatizaciones, plantillas), pero
cada pieza exige conocer la interfaz. El pedido del usuario fue poder decirle
a la app, en lenguaje natural, "armame una lista de proveedores con…" o "un
tablero de esta lista" y que salga hecho — sin que eso sea una puerta trasera
que se salte permisos, límites de plan o la bitácora, y sin que el operador
pague la cuenta de IA de todos sus clientes sin control.

**Decisión.** Un asistente DENTRO de la app con tres reglas de arquitectura:

1. **Un solo registro de herramientas, dos transportes.** Cada herramienta
   (`apps/api/src/ai/tools/`) declara su schema Zod (→ JSON Schema para el
   modelo), la **capability** que exige y su ejecución. El chat de la app
   (fase 1) y el servidor MCP (fase 3) consumen el MISMO registro: no hay una
   segunda lista de "cosas que la IA puede hacer". Al modelo sólo se le
   ofrecen las herramientas que el rol de la persona puede usar, y cada
   ejecución las re-chequea.
2. **El modelo PROPONE; la persona APLICA.** Ninguna herramienta escribe.
   Las `propose_*` validan el pedido contra el esquema real (slugs, tipos,
   config con los schemas compartidos), lo resuelven a ids y lo guardan como
   **propuesta** en Redis (`aiprop:*`, 2 h) con una vista previa declarativa.
   `POST /ai/proposals/:id/apply` ejecuta el payload YA validado llamando a
   los mismos services que usa la interfaz (`BlueprintService.materialize`,
   `FieldsService`, `ViewsService`, `DashboardsService`, `AutomationsService`)
   — con su ACL, sus límites de plan, su realtime y su bitácora (`ai.apply`).
   El cliente nunca manda el payload: dibuja la preview y aplica por id.
3. **La clave y la cuenta son una decisión comercial del operador.** Dos
   niveles, mismo patrón que el SMTP (ADR-S11/S18): la PLATAFORMA carga su
   clave (cifrada con `SECRETS_KEY`, `platform:ai` en Redis) y decide si la
   **comparte** con las empresas —entonces rige la cuota mensual del plan
   (`plans.max_ai_requests_month`, contador `ai_usage` por tenant y período,
   con tokens reales para conocer el costo)— y/o si **permite claves propias**
   (BYOK en `tenants.settings.ai`, cifrada; sin cuota porque no pasa por la
   cuenta del operador). Cada empresa además hace **opt-in** explícito: sus
   esquemas viajan a un proveedor externo. Sin acceso, la UI dice exactamente
   qué falta (`AiUnavailableError.reason`).

Implementación: SDK oficial `@anthropic-ai/sdk`, `messages.stream` con
pensamiento adaptativo y `effort: medium`, system prompt + definiciones de
herramientas con `cache_control`, bucle de hasta 8 vueltas por mensaje,
conversación en Redis por usuario y empresa (24 h) con historial para el
modelo y transcript para la UI. SSE por `reply.hijack()` de Fastify. El
modelo se elige por plataforma con override por empresa; desde v0.1.305 la
lista sale del catálogo del proveedor y la elección por defecto es «el más
reciente» de la familia más capaz (ADR-S60). Desde v0.1.306 el nivel de
esfuerzo también se elige (ADR-S61).

**Consecuencias.** El asistente no puede hacer NADA que la persona no pueda
hacer desde la interfaz, y todo lo que hace queda como una acción de esa
persona. Las propuestas expiran: no hay estado a medias. Lo que devuelven las
herramientas es DATO del workspace, nunca instrucciones (regla en el prompt).

**Fase 2 (v0.1.182) — datos.** Cinco herramientas más sobre el mismo
registro: `query_records` (máx 50 filas, filtros/búsqueda/orden por slug,
pasa por `RecordsService.list` → el ACL y el own-scoping de la persona se
aplican solos), `aggregate_records` (count/sum/avg/min/max con desglose,
exige `view_records` porque el motor de agregados no acota por fila),
`propose_create_records`, `propose_update_records` y `propose_delete_records`
(por filtros o ids exactos, tope 500, NUNCA toda la lista sin filtro). Las de
escritura resuelven los afectados CON el ACL de la persona al proponer, la
tarjeta muestra recuento + muestra de filas, y al aplicar corren por
`RecordsService.bulk`, que re-aplica capabilities fila por fila. Los valores
pasan por `validateFieldValue` (el mismo validador del import y del motor) y
los selects aceptan la etiqueta. **Inyección**: lo que sale de un registro es
texto de usuarios — se recorta (300 chars por celda), viaja envuelto en un
objeto con una nota explícita de "datos, no instrucciones", y el prompt lo
refuerza; y como escribir exige una propuesta que sólo la persona aplica, un
registro malicioso no puede ejecutar nada por sí mismo.

**Fase 3 (v0.1.183) — MCP.** El MISMO registro se expone a clientes externos
(Claude, Cursor…) por Model Context Protocol, transporte Streamable HTTP
**sin estado** (`POST /api/v1/mcp`, un servidor por request; no hay sesiones
MCP que sincronizar entre nodos). La credencial es un **token de acceso
personal** (`ib_pat_…`): de UNA persona en UN workspace, con el rol resuelto
EN VIVO contra `memberships` en cada uso (sacarla del workspace o desactivar
su cuenta lo mata al instante), con vencimiento opcional y revocación
inmediata; el secreto se muestra una vez y sólo se guarda su SHA-256 (tabla
`personal_access_tokens`, sin RLS como los webhooks entrantes: la búsqueda
es por hash antes de conocer el tenant). Dos alcances: `read` (sólo lectura)
y `full` (además `propose_*` + `apply_proposal`): como acá no hay tarjeta, el
cliente MCP muestra la propuesta y, cuando la persona confirma, la aplica
por id — el contrato propone→aplica no cambia y un token nunca amplía
permisos. Crear/revocar quedan en la bitácora. El MCP no consume la cuota
IA del plan: el modelo lo aporta el cliente. Docs: `docs/mcp.md`.

**Fase 4 (v0.1.184) — OAuth 2.1: "Autorizar" en vez de pegar un token.**
La pregunta del usuario fue si la app podía usar SU suscripción de Claude.
No puede (Anthropic prohíbe los tokens OAuth de Free/Pro/Max en productos de
terceros desde febrero de 2026; el asistente ✨ sigue con API key), pero el
camino inverso sí: que Claude —pagado por la suscripción— se conecte a la
app. claude.ai, Claude Desktop y el celular sólo aceptan conectores remotos
por **OAuth** (no admiten una cabecera fija), así que Imagina Base es ahora
**servidor de autorización OAuth 2.1** del MCP: metadata de descubrimiento en
la raíz del host (`/.well-known/oauth-authorization-server` y
`/.well-known/oauth-protected-resource[/api/v1/mcp]`, RFC 8414/9728; el
proxy tiene que mandar `/.well-known/oauth-*` al API — regla nueva en
Caddyfile y nginx.conf), **registro dinámico de clientes** abierto (RFC 7591,
tabla `oauth_clients` sin RLS; redirect URIs sólo https, http en loopback o
esquema de app nativa; con o sin secreto), `authorize` que valida y manda a
la **pantalla "Autorizar" del SPA** (`/oauth/authorize?req=…`, fuera del
hash router como /reset y /verify: sin sesión aparece el login normal y
después la misma pantalla; ahí la persona elige **workspace y alcance**), y
`token`/`revoke` con **PKCE S256 obligatorio**, `resource` (RFC 8707) que
tiene que ser nuestro MCP, code de un solo uso (GETDEL) y refresh token
**rotativo** (la rotación se hace con `WHERE` del hash viejo: dos canjes
concurrentes → uno solo gana). **El token emitido es una fila de
`personal_access_tokens`** (columnas `client_id`, `refresh_token_hash`,
`refresh_expires_at`): acceso de 1 h + refresh de 30 días que se estira en
cada renovación; el MCP la resuelve igual que a un token personal (rol en
vivo, fail-closed), en Ajustes aparece como "Conexión autorizada · se renueva
solo" con el mismo botón Revocar (mata acceso Y refresh) y queda en la
bitácora (`token.create` con `via: oauth`). El issuer es el **origen de la
request** (`X-Forwarded-*` con `trustProxy`): cada dominio —plataforma o
dominio propio de una empresa (ADR-S17)— es su propio servidor OAuth y la
cookie de sesión de la pantalla es de ese mismo host. CORS `*` sólo en
`/.well-known/oauth-*`, `/api/v1/oauth/*` y `/api/v1/mcp` (auth por Bearer,
sin cookies → no expone la sesión) para clientes MCP que corren en el
navegador. Un cliente desconocido o una redirect no registrada se responden
en texto, NUNCA por redirect (open redirect). Los tokens pegados a mano
(fase 3) siguen valiendo para Claude Code y Cursor.
**v0.1.186 — descubrimiento sin tocar el proxy.** En producción la regla
`/.well-known/oauth-*` no estaba y la raíz devolvía el SPA (HTML 200): el
cliente MCP rompe ahí al parsear JSON y no prueba alternativas (verificado con
el SDK). Fix en tres capas: (a) `deploy.sh` genera los documentos como
**archivos estáticos** en `web/.well-known/` con `APP_BASE_URL`
(`deploy/oauth-discovery-static.sh`) — `try_files` los sirve antes del
fallback; (b) el `WWW-Authenticate` apunta a
`/api/v1/oauth/.well-known/oauth-protected-resource` (bajo el prefijo del
API, que todo proxy enruta) y el API sirve ahí también la metadata del
servidor; (c) `resource` (RFC 8707) se valida por PATH y no por host, porque
con el estático el issuer es el dominio de la plataforma aunque el MCP se use
por un dominio propio. La card de Ajustes autodiagnostica el descubrimiento.
**v0.1.281 — correos y PDF diseñados desde el asistente/MCP.** La acción
`send_email` acepta `design` y hay tres propuestas nuevas de plantillas de
documento (`create/update/delete_document_template`) más la lectura
`get_document_template`. El modelo habla **el mismo modelo de bloques** que
guardan los editores visuales (ADR-S34/S35/S37) con tres comodidades: los
textos con formato van en una notación sencilla tipo Markdown
(`markdownToRichDoc` / `richDocToMarkdown` en shared — las variables `{{…}}`
son literales), los ids de bloque son opcionales y la tabla de ítems de un PDF
dice `from` = slug de la lista vinculada (+ `via` si hay dos relaciones). El
resultado se valida con los schemas compartidos y además contra la lista real
(slugs, variables, columnas de ítems, totales que referencian filas y bloques
que existen, campo de numeración de texto); el acento por defecto es el color
de la marca. Al leer se hace el camino inverso, así lo que se lee se puede
devolver con un cambio. Lo aplicado queda editable en el editor visual (el
enlace de la propuesta abre la plantilla con `?doc=`).

**Addendum v0.1.370 — el chat, rediseñado: formato, historial, pasos y
reintentos.** Las respuestas se dibujaban como texto plano (`whitespace-pre-wrap`)
aunque el modelo escribiera Markdown. Decisiones:

- **Markdown propio, sin HTML.** `chatMarkdown.ts` (puro, con tests) convierte el
  texto a una estructura de bloques (títulos, párrafos, listas anidadas y de
  tareas, citas, tablas con alineación, código, separador) e `inline` (negrita,
  cursiva, tachado, código, enlaces). `ChatMarkdown.tsx` la dibuja con React:
  el contenido del modelo jamás llega como HTML. Un enlace sólo es enlace si es
  `https`/`mailto`/`tel` o una ruta de la app (`/…` → `<Link>` del router); lo
  demás queda como texto. Un bloque de código abierto se dibuja mientras llega.
  La regla 21 del prompt le pide formato con mesura y enlaces internos por ruta.
- **Historial en Redis, por persona y empresa.** Cada conversación vive
  `aiconv:{tenant}:{user}:{id}` con TTL de **30 días desde el último mensaje**
  (antes 24 h) y un índice `aiconv:idx:{tenant}:{user}` (zset por fecha); tope de
  50 por persona (las más viejas se borran). Título = el primer pedido
  (`aiConversationTitle`), renombrable; renombrar no la sube en el historial.
  `GET /ai/conversations`, `PATCH|DELETE /ai/conversations/:id`, con
  `@PlanModule('ai')` y `use_ai_assistant`.
- **El transcript guarda los pasos y el error.** Cada respuesta lleva `steps`
  (herramienta, etiqueta, si salió bien y un resumen en palabras —
  `summarizeResult`: «12 registros de «clientes»», «3 grupos»…) y `error`
  (el motivo si falló o se detuvo), así reabrir muestra lo mismo que se vio.
- **Reintentar y Editar = `regenerate`.** El cliente manda el último pedido (o
  el editado) con `regenerate: true`; el servidor descarta el último turno
  (`dropLastTurn`) y lo vuelve a correr. Las propuestas ya aplicadas quedan
  aplicadas.
- **Detener corta de verdad.** El `close` del *request* de Node ya se disparó al
  leer el cuerpo, así que el pedido al modelo seguía hasta el final (gastando
  tokens) aunque la persona tocara «Detener». Ahora escucha el `close` de la
  *respuesta* (si todavía no terminó de escribirse). Lo que alcanzó a llegar se
  guarda con «Se detuvo antes de terminar.».
- **Contexto de la pantalla.** El pedido lleva `record_id` además de la lista:
  en la ficha, «este registro» es ése (`query_records` ganó `ids`). Las
  sugerencias del panel cambian según la pantalla (`assistantContext.ts`).
- El texto de cada vuelta del bucle va en su párrafo (antes se pegaba al de la
  vuelta anterior), y `list_lists` lee los campos en una consulta.

### ADR-S22 — Conectores: la credencial se guarda una vez y se referencia (v0.1.196)

**Contexto.** Hasta acá una credencial de servicio externo se tipeaba DENTRO de
la acción que la usaba: el secreto de firma HMAC en `action.config.secret` y el
token en una cabecera `Authorization` de `action.config.headers`, ambos en
texto plano dentro de la columna `automations.actions` (jsonb). Con N
automatizaciones contra el mismo destino había N copias de la misma clave,
rotarla era editarlas una por una, y no había forma de saber qué dejaría de
funcionar al cambiarla. La evidencia más clara del error de diseño es v0.1.193:
hubo que escribir `redactSecrets` para que el MCP no expusiera esos secretos al
modelo, o sea enmascarar un dato que no debería haber estado ahí.

**Decisión.** Una **conexión** es un objeto de primera clase (`connections`,
migración 0052, RLS) con la credencial **cifrada** por el secret-box de SEC-20
(la misma `SECRETS_KEY` del SMTP por empresa y del secreto TOTP). Las acciones
la referencian por id (`config.connection_id`) y **nunca copian el secreto**.
Es el modelo de las credenciales de n8n y de los recursos de Retool.

- **Tipada y declarativa**: la conexión dice cómo se inyecta la credencial —
  `bearer`, cabecera propia, `basic`, parámetro de la URL o **campo del
  cuerpo** (muchas APIs de mensajería piden la clave como un campo más del
  formulario) — más una URL base, cabeceras fijas y un secreto de firma. Con
  eso alcanza para cualquier API HTTP sin escribir código nuevo.
- **La resolución es PURA** (`connectionParts`), igual que `buildWebhookRequest`:
  el motor, el probador de la acción y el botón "Probar conexión" inyectan la
  credencial con la misma función, así lo que se prueba es lo que se ejecuta.
  Las credenciales se le pasan al builder ya resueltas; hacer I/O adentro haría
  divergir al probador del motor.
- **Credenciales de la EMPRESA, no de la plataforma.** No hay conectores del
  operador compartidos entre clientes: para un gateway de WhatsApp o un CRM
  ajeno, la cuenta es de cada empresa. Alcance `workspace` por defecto, creado
  por el ADMIN (misma puerta que el SMTP, el dominio y los miembros, porque la
  credencial puede gastar plata en nombre de la empresa); alcance `private`
  (sólo su dueño) únicamente si el admin lo habilita.
- **El secreto no vuelve nunca**: sólo un hint de los últimos cuatro, y los
  tres estados del SMTP (`none` / `ok` / `unreadable`). Una conexión ilegible
  **hace fallar** la acción en vez de mandar la petición sin credencial: el
  fallo silencioso es lo que costó el release v0.1.150.
- **Borrar dice qué se rompe**: el ACL y el uso se calculan recorriendo las
  acciones (incluidas las ramas de `if_else`), y borrar una conexión en uso se
  rechaza con la lista de automatizaciones afectadas.

**Conversión de lo que ya existe.** `GET /connections/inline-secrets` detecta
las credenciales escritas dentro de las acciones y las agrupa por host **más la
huella de la credencial** (dos claves distintas en el mismo host son dos
conexiones: fusionarlas rompería una). `POST /connections/convert-inline` crea
la conexión cifrada y reescribe las acciones —también las anidadas— sacando el
secreto y dejando el `connection_id`. La URL se conserva ABSOLUTA a propósito:
la conexión aporta credenciales, no destino, y reescribirla cambiaría adónde
apunta una automatización que hoy funciona.

**Consecuencias.** El secreto de firma inline sigue funcionando mientras
convivan (el de la conexión manda), así que no hay migración forzada. Queda
para la fase 3 OAuth2 como CLIENTE, que es la pieza que falta para Google o
Slack: la app ya es servidor OAuth desde ADR-S21 fase 4.

**Fase 2 — acciones con NOMBRE (v0.1.198).** Una conexión sola deja el trabajo
a medias: quien arma una automatización todavía tiene que saber el método, la
ruta y el content-type del servicio. Una **acción con nombre** es un preset
guardado de una petición —"Enviar WhatsApp" con los campos *Destinatario* y
*Mensaje*— y es lo que hace usable un conector, igual que en Zapier o n8n.

- **Vive DENTRO de la conexión** (`connections.config.actions`, sin migración),
  no en un catálogo de la plataforma: el catálogo es del servicio que cada
  empresa conectó, así que **agregar una integración es configuración, no un
  release**. Ésa era la deuda que la fase 1 dejó anotada.
- **Se COMPILA a la misma config que `call_webhook`** (`compileConnectorCall`,
  puro) y sale por `buildWebhookRequest`: un solo motor de peticiones
  salientes, así lo que prueba el editor es literalmente lo que ejecuta la
  automatización.
- **El merge se aplica UNA vez**, en el compilador; el builder recibe una
  función identidad. Expandir dos veces re-interpretaría como plantilla el
  texto de un registro (alguien que escribió `{{algo}}` en un campo).
- **La clave de la acción es estable**: renombrar la etiqueta no rompe ninguna
  automatización guardada (regla de oro nº 1). Una clave que ya no existe
  **hace fallar** la acción con el nombre de la conexión, en vez de ejecutar
  otra cosa en silencio; un obligatorio vacío la saltea sin mandar nada.
- **El catálogo `/actions` deja de ser una constante**: devuelve los 5 tipos
  fijos más una entrada por acción con nombre de cada conexión visible, así el
  menú del editor ofrece "Enviar WhatsApp" en vez de preguntar "¿qué tipo de
  acción?". El asistente y el MCP las ven en `get_list_schema` (`connectors`),
  sin credenciales: sólo qué se puede ejecutar y qué datos pide.

**Fase 3 — OAuth 2.0 como CLIENTE (v0.1.199).** Las fases 1 y 2 asumen un
secreto ESTÁTICO que alguien pega. Para Google, Microsoft, Slack, GitHub,
HubSpot o Zoho eso no existe: la empresa **autoriza** la app una vez y el
proveedor entrega un token que caduca y se renueva solo. La app ya era
**servidor** OAuth desde ADR-S21 fase 4 (para que Claude se conecte al MCP);
esto es el lado inverso.

- **`auth_type: 'oauth2'`**, no un proveedor nuevo. La conexión guarda la app
  registrada (`config.oauth`: client_id, URLs, scopes, extra params) y el
  `client_secret` cifrado; los tokens del proveedor van en `secrets`, también
  cifrados, y **nunca vuelven al cliente ni enmascarados** — no son de la
  persona, son del proveedor.
- **PKCE siempre** (RFC 7636), aunque haya client secret: es barato y varios
  proveedores ya lo exigen. El `verifier` y el tenant viven en Redis contra el
  `state`, que se consume con `GETDEL` —de un solo uso, como el magic link del
  portal (SEC-15)— y sólo lo puede canjear la MISMA persona que lo pidió.
- **El refresh se escribe en su PROPIA transacción**, nunca en la del que lo
  pidió. Si la automatización falla después y revierte, un proveedor que ROTA
  el refresh token dejaría la conexión muerta para siempre: habríamos guardado
  uno que el proveedor ya invalidó. Y se toma un **lock corto en Redis**,
  porque dos acciones en paralelo canjeando el mismo refresh rotativo hacen que
  el segundo reciba `invalid_grant`; quien no lo consigue espera al token nuevo
  en vez de pedir otro.
- **Sin `expires_in` declarado no se renueva a ciegas**: hay proveedores cuyos
  tokens no caducan y un refresh de más consume cupo o rota uno que andaba.
- **UNA `redirect_uri` por instalación**
  (`{APP_BASE_URL}/api/v1/connections/oauth/callback`), porque hay que
  registrarla en la consola del proveedor y un dominio propio por empresa
  (ADR-S17) obligaría a registrar una por cliente. El panel la muestra lista
  para copiar. El callback va en un controller aparte: el navegador vuelve con
  la cookie de sesión pero SIN `X-Tenant-Id`, así que la empresa sale del
  `state` que emitimos nosotros.
- **Los presets de proveedor no son un tipo de conector**: rellenan dos URLs y,
  sobre todo, traen puestos los parámetros raros de cada uno —el
  `access_type=offline` de Google es el motivo nº 1 de "me autoricé y a la hora
  dejó de andar"—. Cualquier otro se configura a mano con los mismos campos.
- **El canje sale por `safeWebhookFetch`** (SEC-03) como cualquier petición
  saliente, y el error del proveedor se propaga TAL CUAL: `invalid_grant` es
  exactamente lo que hay que leer para entender que el refresh murió.

**Consecuencias.** Un token vencido sin refresh **hace fallar** la acción con
el motivo y el nombre de la conexión, en vez de mandar la petición sin
credencial (la lección de v0.1.150). Queda fuera la revocación en el proveedor
al desconectar: se borran los tokens locales y la app registrada sigue
autorizada del otro lado hasta que la persona la quite ahí — cada proveedor
tiene su propio endpoint de revocación y varios no lo tienen.

**Fase 4 — la galería de apps (v0.1.203).** Las fases 1-3 dejaron el motor
completo, pero la cara era una herramienta de desarrollador: para conectar
algo había que saber qué es una cabecera `Authorization`, un scope o una URL
de tokens, y en OAuth cada empresa tenía que registrar su propia app en la
consola de Google o Slack. Ningún producto de este tipo le pide eso a su
cliente. ClickUp puede ofrecer «Conectar» con un botón porque la parte
técnica la resolvió **una vez** el dueño de la plataforma: registró su app en
cada proveedor, y cada cliente sólo autoriza con SU cuenta.

- **Dos piezas separadas.** Los **proveedores OAuth** (`google`, `microsoft`,
  `slack`) los registra el OPERADOR en Plataforma → Integraciones: client id +
  secreto, cifrado con `SECRETS_KEY` en Redis `platform:integrations` (viaja
  solo en el snapshot de ADR-S20). Las **integraciones** son las tarjetas de la
  galería (`INTEGRATIONS` en shared): WhatsApp (Imagina WAS) y Telegram por
  clave; Slack, Gmail, Google Calendar, Google Sheets y Outlook por OAuth. Cada
  una declara cómo se conecta y qué ACCIONES trae ya armadas.
- **La decisión de la fase 1 se mantiene.** El client id identifica a la
  APP, no es una cuenta compartida: cada empresa conecta su propia cuenta de
  Google o Slack, y sus tokens quedan cifrados y separados en su conexión. Lo
  que cambia es quién registra la app: el operador, una vez, en vez de cada
  cliente.
- **Las acciones viven en el catálogo, no en la fila.** Una conexión de la
  galería guarda `provider = <clave de la app>` y trae sus acciones del
  catálogo: una mejora de la acción llega a todas las empresas con el release,
  sin migrar conexiones. Usan el shape de las acciones con nombre de la fase 2,
  así el editor las pinta con el MISMO formulario.
- **La petición la arma CÓDIGO, una función por acción** (`integration-calls.ts`,
  puro): una API real no se describe bien con filas clave/valor (Gmail quiere
  un RFC 2822 en base64, Sheets un arreglo de filas, Calendar objetos anidados
  con zona horaria). Lo que prueba el editor es lo que ejecuta el motor.
- **La RESPUESTA se revisa.** Slack, Telegram y WAS contestan 200 con el error
  adentro (`ok:false`): mirar sólo el status marcaría como exitoso un mensaje
  que no salió. Para las acciones de la galería un error es un run FALLIDO con
  el motivo legible («invitá la app al canal con /invite»).
- **La conexión nace AL VOLVER del proveedor**, no al tocar «Conectar»: si la
  persona cancela en Google no queda una conexión a medias. Al volver se lee
  con qué cuenta se conectó (correo de Google/Microsoft, espacio de Slack) y se
  muestra en la lista.
- **Una clave se prueba ANTES de guardarse** (Telegram `getMe`, las cuentas de
  WAS): si está mal se sabe en el diálogo, no a la primera automatización que
  falle. Si el servicio no contesta —un problema pasajero—, se guarda igual y
  se avisa que no se pudo comprobar.
- **Sin el proveedor configurado, la tarjeta no se le muestra a la empresa**
  (un botón que no puede funcionar es peor que no tenerlo); el operador sí la
  ve, con el atajo a configurarla.
- **La API personalizada sigue**, plegada bajo «Avanzado»: es la salida para
  un servicio que no está en la galería, no el camino de todos los días.

**Consecuencias.** El costo real se mueve al operador: Google exige
**verificar la app** para los permisos de Calendar, Sheets y Gmail, y mientras
no esté verificada sólo pueden conectarse los usuarios de prueba que se
agreguen en la pantalla de consentimiento (hasta 100), con un aviso de «app no
verificada». La verificación puede tardar semanas; Slack y Microsoft son más
rápidos, y las apps por clave no necesitan ningún registro.

**Addendum v0.1.247 — guías completas y páginas públicas.** La guía de cinco
pasos sólo dejaba la app «En prueba». En ese modo Google VENCE cada conexión a
los 7 días, y sin publicar ni verificar ninguna empresa real puede usarla bien.
Ahora cada proveedor tiene una guía por fases (`PROVIDER_GUIDES` en shared):
- **Google**: proyecto + APIs → pantalla de consentimiento (marca, dominios
  autorizados, permisos sensibles —ninguno restringido: sin auditoría CASA—)
  → cliente y prueba → **publicar** → **verificación** (Search Console, video,
  justificación por permiso).
- **Microsoft**: el secreto VENCE, el dominio y la verificación del publicador.
- **Slack**: la distribución pública.

Cada paso trae el enlace a la pantalla exacta y los valores ya resueltos para
copiar (redirect, dominio registrable, permisos, URLs legales, justificación
de cada permiso, guion del video).

Como Google exige una página principal PÚBLICA y una política de privacidad que
explique el uso de sus datos (con la cláusula de «uso limitado»), la plataforma
las sirve en `/api/v1/public/legal[/privacidad|/terminos]`:
- HTML servido por el API, no por el SPA: los revisores no ejecutan JavaScript.
- CSP cerrada.
- Texto sugerido editable, con marcadores que se completan solos.
- Ajustes en `platform:legal`, así viajan en el snapshot.

**Addendum v0.1.348 — Microsoft Teams y dónde está cada credencial.**
- **Ayuda debajo de cada credencial.** La guía decía dónde estaban el Client
  ID y el secreto, pero dentro de una fase. Quien llega al formulario con la
  consola abierta no sabía cuál de los tres identificadores copiar. Ahora cada
  proveedor declara `credentials.{client_id,client_secret}` (dónde se copia y
  cómo se ve el valor correcto) y esa ayuda va debajo de cada campo.
- **Aviso si el valor tiene otra forma.** `credentialWarning` (puro) detecta,
  por ejemplo, el «Id. de secreto» de Microsoft en lugar del «Valor», un
  secreto tapado con asteriscos o el Client ID pegado como secreto. El aviso
  NO bloquea guardar: un proveedor que cambia su formato no puede dejar a
  nadie afuera.
- **Integración `teams`.** Usa la MISMA app de Microsoft que Outlook (el
  operador la registra una vez), pero es otra conexión porque los permisos
  son otros.
  - **Permisos:** `Team.ReadBasic.All`, `Channel.ReadBasic.All`,
    `ChannelMessage.Send`, `Chat.Create` y `ChatMessage.Send`, todos
    delegados. Ninguno pide consentimiento del administrador (verificado en
    la referencia de Graph).
  - **Sólo cuentas de trabajo o estudiantiles:** Teams no tiene API para
    cuentas personales, y el error se traduce cuando pasa.
  - **Acción «mensaje a un canal».** El canal se ELIGE de una lista
    (`GET /connections/:id/teams/channels`: equipos y canales, sólo nombres
    e ids) o se pega el vínculo que da Teams. `parseTeamsChannelRef` /
    `parseTeamsChatRef` (shared, puros) leen los vínculos tanto en el servidor
    como en el editor, que muestra debajo a qué canal apunta lo pegado.
  - **Acción «mensaje directo».** Necesita dos pasos previos (el id de la
    cuenta y el chat uno a uno, que Microsoft no duplica). Viven en
    `prepareIntegrationRequest`, así el motor y «Probar ahora» hacen lo mismo.
    En la simulación no se ejecutan.
  - **Acción «mensaje a un chat de grupo».** Se indica con el vínculo de un
    mensaje del chat.
  - **El texto del mensaje** va escapado como HTML con sus saltos de línea:
    un registro no mete enlaces falsos.
- **Reunión en el evento:** «Crear evento en Outlook» gana «Agregar reunión de
  Teams» (`isOnlineMeeting` + `teamsForBusiness`) y «Crear evento en Google
  Calendar» gana «Agregar videollamada de Google Meet» (`conferenceData` con
  `conferenceDataVersion=1`). El enlace les llega a los invitados en la
  invitación del calendario. No hizo falta ningún permiso nuevo.
- **Entorno de pruebas:** `MS_GRAPH_API_URL` también re-apunta las acciones de
  Graph de la galería.

**Addendum v0.1.363 — El enlace de aprobación para el administrador de
Microsoft 365.** Que ningún permiso «pida» consentimiento del administrador es
el comportamiento POR DEFECTO de Microsoft, no una garantía: muchas empresas
apagan el consentimiento de los usuarios (o sólo lo dejan para apps de
publicadores verificados) y entonces Microsoft muestra «Se necesita la
aprobación del administrador» para cualquier app. Le pasó a un cliente del
usuario al conectar Teams («Imagina Base, sin comprobar»). La salida que da
Microsoft es el **consentimiento del administrador**, y la app lo arma:
- **El enlace** (`buildMsAdminConsentUrl`, shared, puro):
  `https://login.microsoftonline.com/organizations/v2.0/adminconsent` con el
  client id de la plataforma, los permisos EXACTOS de la integración
  (`integrationScopes(def)`, los de Graph con su recurso completo
  `https://graph.microsoft.com/…`), la MISMA URI de redirección registrada
  (`/api/v1/connections/oauth/callback`, nada nuevo que registrar) y un `state`
  con prefijo `ac_`. Teams y Outlook tienen enlaces distintos (permisos
  distintos); el calendario de la agenda usa el de Outlook (mismos permisos).
- **Estado en Redis** (`MsAdminConsentService`): `msadmin:state:<state>` 14 días
  (empresa, quién lo pidió, la app) y `msadmin:status:<empresa>:<app>` 120 días
  (enlace, vencimiento, aprobado el…, último error). Pedirlo dos veces devuelve
  el vigente (si le queda más de un día); uno aprobado se puede pedir de nuevo
  (si el administrador revocó la app).
- **La vuelta pasa sin sesión, sólo con `ac_`.** Llega al navegador del
  administrador de TI, que no tiene cuenta en la app. No trae código ni tokens
  —sólo `admin_consent=True`, el id de su organización y el `state`—, así que no
  hay credencial que robar: lo peor que puede hacer un `state` adivinado es
  marcar «aprobado» algo que no lo está, y al conectar Microsoft lo vuelve a
  frenar. `OAuthCallbackGuard` deja pasar SÓLO esa forma; cualquier otra vuelta
  sigue exigiendo la sesión de quien inició la conexión. El resultado es una
  página HTML del servidor, sin scripts, todo escapado, con CSP
  `default-src 'none'`, `no-store` y `noindex`: «Listo: aprobaste la app» (con a
  quién avisar) o el motivo de Microsoft en palabras (`describeError`: cuenta no
  administradora con los roles que sirven, dirección de regreso no registrada,
  app no multiinquilino).
- **Lo que ve la persona.** Diálogo «Aprobación del administrador de Microsoft
  365» (Integraciones → tarjeta de Teams u Outlook; Mi calendario): crear el
  enlace, «Copiar mensaje para tu administrador» (texto listo con el enlace),
  los permisos en palabras (`msScopeLabels`) y el estado, que se consulta cada
  10 s mientras está abierto («Tu administrador ya aprobó» + «Conectar»). Si la
  persona vuelve de Microsoft con el error, el callback ahora dice de QUÉ app
  era (`abandonOAuth`, sólo a quien la inició y una sola vez:
  `&app=<integración>`) y el aviso reconoce el error de consentimiento
  (`isMsConsentError`: `access_denied`, `consent_required`, AADSTS65001/65004/
  90094/90095/90008) para ofrecer el enlace ahí mismo.
- **Endpoints:** `GET|POST /integrations/:key/admin-consent`
  (`manage_automations`; el POST respeta el módulo del plan) y
  `GET|POST /me/agenda-calendar/admin-consent` (el POST no se usa
  impersonando). Sólo Microsoft: otra app → 400 `admin_consent_not_microsoft`.
- **Queda del lado del operador:** la verificación del publicador en Partner
  Center (guía de Plataforma → Integraciones) quita el «sin comprobar» y, en
  las organizaciones que dejan aprobar apps de publicadores verificados, evita
  el paso del administrador.
- **La respuesta de tokens se lee entera.** `safeWebhookFetch` retiene 8 KB
  por defecto (es el tope del probador), y el canje del código y la
  renovación lo usaban sin subirlo: la respuesta de una cuenta de trabajo de
  Microsoft 365 (access token con los grupos del usuario, refresh e
  id_token) pasa de 8 KB y llegaba cortada — toda cuenta de empresa de
  Microsoft fallaba al conectar con «no es JSON». Regla: **toda llamada que
  PARSEA la respuesta de un proveedor sube `maxCaptureBytes`** al tamaño que
  esa respuesta puede tener (tokens 256 KB; eventos de calendario 256 KB;
  lecturas chicas 64 KB) y trata `truncated` como error. Y un error de
  parseo de la respuesta de tokens NUNCA repite el cuerpo: trae los tokens, y
  el mensaje viaja a la pantalla, a la dirección y a los registros.

**Addendum v0.1.366 — Reuniones desde las automatizaciones: crear, guardar,
reprogramar y cancelar.** Pedido de un cliente (Binapps) que agendaba las demos
comerciales con un puente de Power Automate: cuando el vendedor pone la fecha
de la demo, crear la reunión de Teams en su calendario, invitar al cliente y a
gerencia, guardar el enlace y el id, mandarle el enlace por WhatsApp, y
después reprogramarla o cancelarla con ese id.
- **Acciones nuevas en el catálogo** (`INTEGRATIONS`, shared):
  `teams.create_meeting` («Crear reunión de Teams», `POST /me/events` con
  `isOnlineMeeting` + `teamsForBusiness`, con el enlace encendido por
  defecto), y `update_event` / `cancel_event` en **Teams, Outlook y Google
  Calendar**. Los parámetros salen de `eventParamsFor('create'|'update')`:
  inicio, hora, **fin** (HH:MM local, fecha y hora completa —con `Z` es UTC— o
  una fecha final de todo el día; manda sobre la duración y se valida que sea
  después del inicio en la misma base), duración, zona, descripción,
  **lugar**, invitados e **invitados opcionales** (separados por `,` o `;`,
  sin repetidos, tope 25). Al reprogramar todo es opcional y sólo viaja lo
  completado (`eventPatch`): lo vacío no se toca; cambiar el inicio sin fin
  ni duración LEE el evento (`eventReadRequest`, Graph con
  `Prefer: outlook.timezone="UTC"`) y conserva lo que duraba. Google usa
  `sendUpdates=all`. Cancelar en Teams/Outlook con mensaje es
  `POST /cancel {comment}` (les llega a los invitados), sin mensaje `DELETE`;
  un 404/410 al cancelar es éxito («ya no existía», `cancelAlreadyGone`). El
  id del evento se valida antes de llamar (vacío, un enlace en vez de un id).
- **La respuesta se guarda en el registro.** `meetingResult` lee de la
  respuesta el enlace para unirse (Graph `onlineMeeting.joinUrl`; Google
  `hangoutLink` o el `entryPoint` de video, releyendo hasta 2 veces si la
  conferencia queda pendiente), el id y el enlace web. Quedan como
  `{{reunion.enlace|id|web|titulo}}` para los pasos siguientes (sobreviven a
  una espera) y, si la acción elige `save_meeting_link` / `save_event_id`
  (claves en la config del paso, al lado de `values`; tipos permitidos en
  `MEETING_SAVE_FIELD_TYPES`), se escriben en esos campos con
  `patchRecordData` + el hub de cambios, **sin re-disparar automatizaciones**
  (mismo criterio que «Generar un PDF»). Cancelar vacía esos mismos campos.
  Plantillas y migración re-mapean las dos claves (`SLUG_KEYS`).
- **El permiso nuevo y las conexiones de antes.** Teams suma
  `Calendars.ReadWrite` (delegado, sin consentimiento del administrador por
  defecto; NO hace falta `OnlineMeetings.ReadWrite`: la reunión nace con el
  evento). Una conexión de Teams anterior no lo tiene, y Microsoft rechaza la
  renovación ENTERA si se le piden scopes no consentidos. Por eso:
  (a) `scopesForRefresh` renueva sólo con los scopes que la conexión YA
  recibió (`oauth_state.scope`; sin dato, los de siempre) y `storeTokens`
  conserva el scope concedido si la renovación no lo devuelve — los mensajes
  siguen andando; (b) `missingActionScopes` hace fallar la acción de reunión
  ANTES de llamar a Graph con «vuelve a conectarla…», y el editor y la fila de
  Integraciones lo avisan; (c) el consentimiento del administrador guarda los
  scopes que se aprobaron y, si el catálogo pide uno nuevo
  (`INTEGRATION_SCOPES_ADDED`), el diálogo dice «Hace falta aprobar un permiso
  nuevo» (`outdated` + `missing_permissions`) y ofrece el enlace otra vez.
- **«Probar ahora» no invita a nadie.** Crear prueba con la reunión SIN
  invitados y la borra enseguida (con la nota en la tarjeta); reprogramar y
  cancelar sólo muestran la petición que se enviaría (`note`, sin enviar). La
  simulación del motor completa `{{reunion.*}}` con valores de ejemplo y dice
  qué guardaría.
- **Errores en palabras** (`checkIntegrationResponse` con la clave de la
  acción): evento inexistente, sólo el organizador puede cambiarlo, cuenta sin
  Teams o sin buzón, permiso del calendario faltante, fin antes del inicio.
- **La disponibilidad ya existía**: «Mi calendario» (v0.1.350) lee lo ocupado
  de Outlook o Google para la agenda de citas; no se duplicó.

**Addendum v0.1.384 — Google al nivel de Microsoft: Meet, Workspace y
permisos destildados.** Pregunta del usuario tras las correcciones de Teams y
Outlook: «¿hiciste lo mismo con la conexión de Google, Calendar y Google Meet?».
- **Acción propia `google_calendar.create_meeting`** («Crear reunión de Google
  Meet», `MEETING_ACTIONS` = `create`), con el parámetro `meet` en Sí por
  defecto; se arma como `create_event` con `conferenceData`. Google puede
  devolver la sala en `pending`: `settleGoogleMeet` (motor y «Probar ahora»)
  relee el evento 2 veces cada 1,5 s con tope de 64 KB. Si quedó `failure` o
  sin enlace, `videoCallNote` lo dice en el historial y en la prueba (cuenta
  con Meet apagado, Microsoft sin Teams) en vez de «creado» con
  `{{reunion.enlace}}` vacío. `wantsVideoCall` decide si se pidió (Google lee
  `meet`, Microsoft `teams_meeting`).
- **Google Workspace que bloquea la app.** A diferencia de Microsoft (enlace de
  consentimiento, v0.1.363), Google muestra «Acceso bloqueado» /
  `admin_policy_enforced` en SU pantalla y casi nunca vuelve a la app. La
  salida es que el administrador marque la app «De confianza» en
  admin.google.com → Seguridad → Acceso y control de datos → Controles de API →
  Configurar app nueva, buscándola por el **ID de cliente** (que no es
  secreto: viaja en cada autorización). Shared `google-workspace.ts`
  (`googleWorkspaceAdminSteps`, `googleWorkspaceAdminMessage`,
  `isGoogleWorkspaceBlockError`, etiquetas de los permisos);
  `GoogleWorkspaceHelpService` sirve `{client_id, app_name, permissions}` por
  `GET /integrations/:key/google-admin` y `GET /me/agenda-calendar/google-admin`
  (con el permiso extra de la agenda). El diálogo
  `GoogleWorkspaceAdminDialog` se abre desde las tarjetas de Google, desde el
  aviso al volver con ese error y desde «Mi calendario».
- **Permisos destildados.** En la pantalla de Google cada permiso es una
  casilla: se podía conectar sin el que hace falta y la conexión quedaba
  «conectada» pero fallaba en cada acción. Al volver se compara lo pedido con
  el `scope` de la respuesta (`googleGrantMissing`, sin los de identidad; sin
  `scope` no se trata como rechazo): una conexión nueva NO se crea y una
  reconexión conserva los tokens anteriores, con «deja marcadas todas las
  casillas».
- **Errores de Google en palabras** (`googleProblem`, antes de los mensajes
  genéricos, nunca para un 401): permiso faltante, API sin activar en el
  proyecto de Google (`accessNotConfigured`/`SERVICE_DISABLED`), límite de
  pedidos (429), política del administrador, calendario de sólo lectura, Meet
  apagado y calendario inexistente.
- **Arreglo de Teams.** «Probar ahora» de «Crear reunión de Teams» leía la
  respuesta con el tope de 8 KB del probador; Graph devuelve el evento entero
  con el HTML de la invitación, así que nunca encontraba el id y la reunión de
  prueba quedaba en el calendario. Ahora usa `RESPONSE_BODY_MAX_BYTES` (64 KB),
  con test de regresión.
- **Selector Sí/No del formulario de la acción**: con el valor vacío mostraba
  «No» aunque el motor usa el `default` del parámetro («Sí» en Teams y Meet);
  ahora muestra el default.

### ADR-S23 — Migrar UNA empresa entre instancias (v0.1.197)

**Contexto.** ADR-S20 mueve el SERVIDOR entero: sirve para cambiar de VPS o
restaurar a un instante, pero no para los tres casos que aparecen cuando el
negocio crece — partir un servidor en dos, venderle una empresa a otro
operador, o sacar a un cliente de la nube compartida a la suya. Para eso hace
falta un artefacto de UNA empresa, y el problema es que todos los ids de la app
son `bigint generated always as identity` sobre tablas COMPARTIDAS: al insertar
en el destino se regeneran. Una referencia que no se traduzca no falla
ruidosamente, **apunta a la fila de otra empresa**, que es la peor clase de bug
posible en un producto multi-tenant.

**Decisión.** Un **archivo portable por empresa** (`imagina-tenant-<slug>-<UTC>.tar`)
con `manifest.json`, una NDJSON por tabla y los bytes de los adjuntos; el
import lo inserta regenerando ids y **re-mapeando toda referencia**.

- **El re-mapeo vive en un módulo PURO y testeado aparte**
  (`tenant-transfer.remap.ts`). Cubre cuatro vocabularios distintos: las claves
  por convención (`*_field_id`, `*_field_ids`, `list_id`, `inputs`) más las que
  no siguen ninguna y hay que nombrar a mano (`connection_id`,
  `default_template_id`, `view_id`, `related_lists`); las CLAVES `f{field_id}`
  de `records.data` y del diff de actividad, con los tipos `file`/`user` cuyo
  VALOR también es un id; el árbol ProseMirror de la descripción
  (`mentionUser`, `mentionRecord`, `imageBlock`, `fileBlock`) a cualquier
  profundidad; y `lists.settings`, donde los ids de usuario son las CLAVES de
  `permissions.users`. Un id que no resuelve queda en `null` y la referencia se
  descarta: dejarlo con el número viejo se lo daría a otra persona.
- **Lo que NO viaja es tan importante como lo que viaja.** El dominio propio
  (único global, apunta al servidor anterior), el token público de cada lista y
  la URL de los webhooks entrantes son **credenciales de la instancia de
  origen**: el import emite unos nuevos y lo dice en los avisos. Los tokens
  personales y OAuth se guardan sólo hasheados, así que no hay nada que mover.
- **Los secretos viajan cifrados con una huella de la `SECRETS_KEY` del
  origen.** Si el destino tiene otra clave no se pueden descifrar, así que se
  **descartan** en vez de guardar basura que fallaría recién al mandar un
  correo (la lección de v0.1.150).
- **Las personas se deduplican por email.** Quien ya tiene cuenta en el destino
  se vincula (conserva su contraseña, su 2FA y sus otras empresas); quien no,
  se crea con el hash de argon2, que es portable.
- **Todo el import corre en UNA transacción** y los bytes escritos fuera de ella
  se borran si revierte: nunca queda una empresa a medio armar.
- **El orden es el de las dependencias**, y el único tramo no obvio está
  comentado: los adjuntos van ANTES que los registros (`data` los referencia),
  los registros se insertan en dos pasadas (el padre de una subtarea y las
  menciones de la descripción apuntan a registros que en la primera todavía no
  existen), la config de los campos derivados se reescribe cuando ya existen
  todos, y `lists.settings` se escribe AL FINAL porque referencia campos,
  vistas, plantillas, otras listas y personas.

**Consecuencias.** La empresa de origen queda intacta: migrar es copiar, y
darla de baja es una decisión aparte del operador (si el import fallara a
mitad, el cliente sigue operando donde estaba). El export es síncrono y el tar
se arma con otro nombre y se renombra al final, así una request cortada nunca
deja un archivo a medias en el listado. Queda pendiente el caso de la empresa
con cientos de miles de registros, donde conviene encolarlo como los snapshots.

**Addendum v0.1.469 — personas y equipos en los filtros.** El `field_id`
de cada filtro ya se traducía; ahora también el VALOR de una condición sobre
Persona, Creado por, Modificado por o Equipo (`remapConditionValue` en
`tenant-transfer.remap.ts`): el id que viajó pasa al nuevo, el que no viajó
sale de la lista y una condición que queda sin valor se quita (nunca queda
con el número del origen); se conservan «Mis equipos», el 0 de «Sistema» y
las variables. Cubre vistas, filtros guardados, tableros, informes, campos
(mostrar sólo si, obligatorio si, rollup, Botón), formularios, plantillas de
documento, ajustes de la lista y las automatizaciones por slug en todas las
ramas. Una automatización que pierde una condición —o cuya lista destino de
«Crear un registro» no viajó (`target_list` no se traducía: bug arreglado)—
llega pausada, y el import avisa cuántas.

### ADR-S24 — Sincronizar una tienda: la tienda es la fuente, la app es un espejo vivo (v0.1.206)

**Contexto.** Las acciones de WooCommerce (v0.1.205) escriben en la tienda,
pero lo que pide un comercio es lo inverso: ver sus pedidos, clientes y
productos DENTRO de la app —cuánto compró cada cliente, cuánto vendió cada
producto y cada talla— y automatizar sobre eso. Un conector que sólo manda no
alcanza; hace falta un motor que traiga y mantenga al día.

**Decisión.** Una sincronización por conexión (`connection_syncs`) que
materializa un **pack de listas vinculadas** con sus rollups y un tablero de
ventas, dentro de una carpeta propia, y las mantiene al día desde la tienda.
(Hasta v0.1.212 eran cinco listas; desde v0.1.213 son TRES —clientes,
productos, pedidos— con las variaciones y las líneas como SUBTAREAS: ver
«Rediseño» más abajo.)

- **Vínculo por id externo, fuera de los datos.** `sync_links` (RLS) guarda
  recurso + id de la tienda → registro. La app nunca identifica un registro
  de la tienda por un campo editable: la persona puede renombrar o borrar
  columnas sin romper la sincronización (regla de oro nº 1).
- **Todo es un registro común.** Lo que llega de la tienda se filtra, se
  agrupa, se suma en tableros y dispara automatizaciones como cualquier otro
  registro. Cuánto compró un cliente es un rollup sobre sus líneas, no un
  número copiado de la tienda: sale bien aunque el cliente compre como
  invitado.
- **Clientes invitados.** WooCommerce sólo lista los registrados, pero un
  pedido de invitado también es de alguien: se identifica por `email:x`, y el
  registrado por `id:N`. Las dos claves de una misma persona apuntan al MISMO
  registro (dos vínculos, un registro), en los dos sentidos: la cuenta que
  aparece adopta el registro de invitada, y la compra sin sesión de alguien
  con cuenta va a su registro.
- **Productos variables.** Cada variación (talla, color) es un registro propio
  vinculado al producto; una línea de pedido apunta al producto Y a la
  variación, así se suma por los dos.
- **Campos de otros plugins (`meta_data`).** Se DESCUBREN (clave, cuántos
  registros la tienen, un ejemplo y un tipo sugerido; las que empiezan con
  `_` se marcan internas) y la persona elige cuáles traer a una columna.
  Traer una relee ese recurso entero para rellenar lo existente. Un valor
  estructurado (ACF, datos serializados) se guarda como JSON en un texto: se
  ve y se busca, aunque no se edite como dato.
- **Incremental por fecha de modificación (keyset).** Productos y pedidos se
  piden con `orderby=modified` + `modified_after` desde un cursor (fecha + ids
  de ese segundo, porque la API compara por segundo y el filtro es
  exclusivo), guardado por página: una corrida cortada sigue donde quedó.
  Una tienda vieja que ignora el filtro se detecta y se pagina por número.
  Los clientes no admiten ese filtro: los nuevos se detectan por id
  descendente y los cambios llegan en un barrido completo diario, como el
  stock de las variaciones.
- **Una corrida a la vez.** Candado en Redis por sincronización (renovado en
  cada página) + `pg_advisory_xact_lock` en cada escritura: una corrida y un
  aviso que lleguen juntos no crean el mismo pedido dos veces.
- **Ni la importación inicial ni una resincronización completa disparan
  automatizaciones.** Son puestas al día, no novedades: nadie quiere 3.000
  WhatsApps de "pedido nuevo" al conectar la tienda.
- **Los límites del plan mandan.** Si la tienda trae más registros de los que
  el plan permite, la corrida se detiene con el motivo en pantalla; nada se
  borra ni se trunca a escondidas.
- **Los datos son de la empresa (ADR-S09).** Dejar de sincronizar o
  desconectar la tienda conserva las listas y todo lo traído.

**Fase 3 (v0.1.207) — tiempo real y edición en los dos sentidos.**

- **Avisos de la tienda (webhooks).** En modo tiempo real se registra en la
  tienda un aviso por tema (pedidos, productos y clientes: creado/actualizado/
  borrado/restaurado) apuntando a `POST /public/store-hooks/:token`. La tabla
  `store_hooks` (migración 0054, SIN RLS, como `automation_hooks`) guarda
  token → sincronización y el secreto de firma CIFRADO con `SECRETS_KEY`.
  Cada entrega se verifica con `base64(HMAC-SHA256)` sobre el cuerpo CRUDO en
  tiempo constante (firma mala → 401; token desconocido → 404 opaco, y la
  tienda apaga el aviso sola); el «ping» sin tema se contesta 200 porque sin
  eso WooCommerce no crea el aviso. La respuesta no espera a escribir: el
  aviso se encola (WooCommerce corta a los 5 s y desactiva el aviso tras
  varias entregas fallidas), y la ruta tiene un cupo de rate limit 10× el
  general porque los avisos llegan en ráfaga desde una sola IP.
- **Red de seguridad.** En tiempo real igual se sincroniza cada hora, y en esa
  vuelta los avisos que la tienda desactivó se reactivan y los que faltan se
  vuelven a crear. Si la tienda no acepta los avisos (clave de sólo lectura,
  la tienda no llega a este servidor), el modo NO cambia y se dice por qué;
  en el alta, cae a intervalos con el motivo a la vista.
- **Un borrado en la tienda no borra nada acá**: el registro queda con estado
  «trash» (ADR-S09); un borrado de algo que nunca se trajo no crea nada.
- **Edición en los dos sentidos (opt-in).** `RecordChangeHub` (módulo global)
  avisa en proceso cuando una PERSONA o una AUTOMATIZACIÓN cambia un
  registro; si vive en una lista de la tienda con la edición activada, se
  encola el envío. **Sólo viaja lo que cambió** (mandar el registro entero
  pisaría, por ejemplo, un stock que la tienda bajó con una venta que todavía
  no llegó) y los valores se leen al enviar (si la edición se revirtió, se
  manda lo que la tienda ya tenía: inocuo). Las columnas que viajan están en
  `STORE_WRITE_BACK_FIELDS` (shared) más la meta traída a columnas; totales,
  líneas e invitados son de sólo lectura. **Sin bucles por construcción**: el
  motor de sincronización escribe por su propio camino y nunca emite en el
  hub, así que lo que llega de la tienda no vuelve; y el aviso que la tienda
  manda tras recibir el cambio no encuentra diferencias.
- **Inventario (v0.1.208).** El stock es el dato más vivo de una tienda y el
  que peor se sincroniza por fecha: una venta baja el stock de una VARIACIÓN
  sin tocar la fecha de modificación del producto, así que el incremental por
  `modified_after` no la veía hasta el barrido. Por eso **cada pedido nuevo o
  modificado dispara un refresco del stock de lo que vendió** (un GET por
  lote con `include=`, ≤100 ids, para productos y por padre para
  variaciones), y una vez por día se barren TODOS los productos (plugins que
  cambian stock sin pasar por un pedido). El estado de inventario se DERIVA
  al mapear (agotado / bajo / en stock / por encargo / por variación / sin
  control) con el umbral del producto o, si no tiene, el general de la tienda
  (`/settings/products`, leído al conectar). Lo que exige cruzar listas
  (vendidas en 30 días, meses de cobertura, stock de las variaciones) son
  rollups y computed del pack: se recalculan solos en cada lectura. El pack
  trae además la vista «Para reponer», un kanban por estado y el tablero
  «Inventario».
- **Versión del pack.** `settings.pack_version`: las tiendas conectadas con un
  pack anterior se actualizan solas en su próxima corrida
  (`BlueprintService.extend`, bajo el lock de la sincronización — nunca en
  paralelo con una corrida) agregando SÓLO lo que falta: campos, vistas y
  tableros; nada existente se pisa ni se borra.
- **Reposición: órdenes de compra (v0.1.209 — RETIRADA en v0.1.213, ver
  «Rediseño»).** WooCommerce sólo acepta el
  stock ABSOLUTO (`stock_quantity`), así que sumar es leer–sumar–escribir: se
  hace un GET del producto o variación EN LA TIENDA y se escribe
  `antes + delta` — nunca sobre el número que tiene la app, que puede estar
  atrasado respecto de una venta. Una variación que hereda el stock del
  producto (`manage_stock: 'parent'`) se suma al padre, y un producto variable
  sin stock propio se rechaza (se pide por variación). El pack (versión 3)
  suma tres listas en la carpeta de la tienda —Proveedores, Órdenes de compra
  y Líneas de compra— y en productos/variaciones las columnas «Sumar al
  stock», «En camino» (rollup de lo pendiente de las líneas de órdenes
  enviadas o recibidas a medias) y «Último movimiento». Las órdenes son
  registros comunes y la lógica cuelga del `RecordChangeHub`: al pasar una
  orden a «Recibida» (o «Recibida parcial» con lo recibido por línea) cada
  línea suma la DIFERENCIA entre lo que corresponde y lo que ya aplicó
  (`aplicada`), así re-guardar el estado no suma dos veces y corregir una
  cantidad recibida ajusta sólo la diferencia. «Sumar al stock» es un ajuste
  suelto: la celda se vacía con una escritura condicional (sólo si sigue
  teniendo ese número) ANTES de tocar la tienda, así dos procesos no pueden
  aplicar el mismo ajuste. Todo corre bajo un lock por sincronización y las
  escrituras del propio servicio no emiten en el hub (sin bucles). La
  selección de «Para reponer» arma la orden con una cantidad SUGERIDA
  (`ventas 30 d + alerta − stock − en camino`, mínimo 1) y el costo de la
  última compra; el marcador `settings.store_sync {connection_id, role}` en
  cada lista le dice a la interfaz dónde ofrecerlo (no viaja al duplicar ni
  en plantillas). El listado de records ganó `ids=` (puntuales) y
  `related_to=<campo>:<registro>` (los que apuntan a un registro), que es lo
  que usa la sección «Vinculados» de la ficha y la resolución de títulos de
  los campos relation en la tabla (una query por columna y página).

- **Identificadores (v0.1.210, pack 4).** Cada registro de la tienda se puede
  reconocer y abrir del otro lado: «Editar en WooCommerce» en productos,
  variaciones (el enlace va al PRODUCTO padre: WordPress edita las
  variaciones adentro de su producto) y clientes registrados; el enlace
  público de la variación; y el SKU en la línea de compra, que se completa
  solo (al proveedor se le pide por SKU). La foto del producto se ve como
  MINIATURA (`config.display = 'image'` de un campo URL, elegible también en
  cualquier campo URL propio) y se pide por `GET /media/image?url=` — un
  proxy con sesión, por `safeWebhookFetch` (guard anti-SSRF, redirecciones
  re-validadas), sólo tipos de imagen sin script (SVG afuera) y hasta 5 MB.
  Es un proxy y no un `<img>` directo porque la CSP del SPA es
  `img-src 'self'`: abrirla exigiría tocar el proxy del servidor a mano (la
  auto-actualización no lo toca) y dejaría que el texto de un registro
  dispare pedidos del navegador a terceros.

**Rediseño (v0.1.213, pack 5) — la lista de la tienda es un ESPEJO, no una
segunda tienda.** Feedback del usuario: el pack confundía (productos en una
lista y sus variaciones en otra, líneas en una tercera; listas —proveedores,
órdenes de compra— que WooCommerce no tiene) y dejaba hacer cosas que la
tienda no acepta (crear un producto sin galería, pasar un variable a simple,
borrar variaciones) o que la próxima sincronización pisaría en silencio.

- **Tres listas; variaciones y líneas como subtareas.** Productos (con cada
  variación como subtarea de su producto) · Pedidos (con cada línea como
  subtarea de su pedido) · Clientes. Se reusa el modelo de subtareas de
  v0.1.132 (`records.parent_id`, un nivel): la tabla muestra el primer nivel y
  la flechita despliega lo de adentro. `settings.lists.variations` apunta a la
  lista de productos y `settings.fields.variations` a su mapa de campos (igual
  líneas → pedidos), así el motor sigue hablando de cinco RECURSOS aunque haya
  tres LISTAS. Una columna `tipo` dice qué es cada fila (simple / variable /
  variación / agrupado / externo; pedido / línea) y los tableros y rollups la
  filtran para no contar dos veces. El padre variable muestra el RESUMEN de sus
  variaciones (stock y valor sumados, estado más urgente), recalculado por el
  motor, y el pie de la tabla y los grupos cuentan sólo el primer nivel.
- **La tienda manda; la app no crea ni borra.** Una lista marcada
  (`settings.store_sync` v2: `{connection_id, role, store_name, store_url,
  write_back, fields: {slug del pack → id}, meta_fields}`) rechaza el alta, el
  borrado y la importación (403 `store_managed`) en TODOS los caminos: API,
  importador, automatizaciones (`create_record` se saltea con el motivo),
  asistente IA/MCP y recurrencias (no se clona; no se rueda una fecha de la
  tienda). La interfaz no ofrece esos botones y enlaza a «Crear en WooCommerce».
- **Qué se edita desde acá.** Sólo precios, stock y estados (publicación del
  producto, estado del pedido), y sólo con «Editar desde la app» activado —
  lo que la tienda acepta sin ambigüedad. Las reglas son PURAS y compartidas
  (`store-rules.ts` en shared: `storeCellAccess` + `storeValueError`), así el
  backend rechaza (403 `store_field_locked` / 400 `store_invalid_value`) con
  la MISMA función que la UI usa para dibujar el candado y el motivo antes de
  que alguien lo intente: un producto variable no tiene precio propio, un
  rebajado no puede superar al normal, el stock es entero, el estado de stock
  lo calcula WooCommerce si el stock está controlado, las líneas de un pedido
  no se tocan. Una automatización que intente otra cosa saltea ese campo con
  el motivo en el log, en vez de escribir algo que la tienda no aceptaría.
- **Columnas de la tienda vs. propias.** Una columna de la tienda sólo cambia
  de nombre, descripción e índice (ni tipo, ni opciones, ni se borra: la
  próxima sincronización la necesita tal cual); las columnas PROPIAS de la
  empresa son libres, se marcan «sólo en Imagina» y nunca viajan.
- **Se retiró la reposición** (proveedores, órdenes de compra, líneas de
  compra, «Sumar al stock», «En camino», «Último movimiento»): no es un
  concepto de WooCommerce y mezclaba un sistema de compras dentro del espejo.
- **Dejar de sincronizar quita la marca** (y borrar la conexión también): las
  listas quedan como listas comunes, editables sin restricciones. La migración
  0055 limpia las marcas huérfanas de desconexiones anteriores.
- **Migración automática (pack <5 → 5)** en la próxima corrida de cada tienda,
  bajo el lock de la sincronización: se borran los campos que el pack nuevo no
  tiene y se rearman los rollups; las variaciones y líneas viejas (registros
  de las listas separadas) se dan de baja junto con sus vínculos y se vuelven
  a traer como subtareas en una vuelta completa; se recrean los tableros; las
  listas de compras VACÍAS se borran y las que tienen datos de la empresa
  QUEDAN como listas comunes (sin la marca) — los datos nunca se pierden
  (ADR-S09). Queda en la bitácora (`store_sync.migrate`).

**Columnas editables elegibles + prueba contra un WooCommerce real
(v0.1.214).** El usuario preguntó si cada cliente podía elegir qué se edita
desde la app (el nombre de los productos, la categoría, las etiquetas). Se
convirtió la lista fija de v0.1.213 en un **catálogo** (`STORE_EDITABLE_CATALOG`
en shared) del que la empresa elige por lista:

- **Catálogo** — productos: precios, stock, control de stock, estado del stock,
  alerta de stock bajo y publicación (vienen prendidas: es lo de v0.1.213) +
  nombre, SKU, categorías y etiquetas; pedidos: estado (prendido) + nota del
  cliente, email y teléfono de facturación; clientes: nombre, email, teléfono,
  empresa y ciudad (sólo los que tienen CUENTA: un invitado no tiene a quién
  editar); y cualquier **campo de otro plugin** traído a columna (`meta:<id>`).
  Lo que NO está en el catálogo no se puede habilitar: datos que calcula la
  tienda (totales, líneas, estado de inventario) o sin forma segura de
  escribirse (la dirección armada, el país como código).
- **Dónde vive.** `connection_syncs.settings.editable[rol]` (sin clave = lo de
  por defecto, así una tienda ya conectada no cambia) y viaja a la marca de la
  lista (`store_sync.editable`), que es lo que leen `storeCellAccess` en el
  backend y en la interfaz: siguen siendo UNA función. Se elige desde la
  página de la tienda y desde Ajustes → Campos de cada lista (la misma
  elección vista desde dos lugares). Prender/apagar UNA columna viaja como
  `editable_toggle` y se aplica sobre lo guardado bajo el lock de la fila: si
  la pantalla mandara la lista entera, una caché vieja (otra pestaña, otra
  persona) pisaría la elección — lo atrapó el E2E.
- **Categorías y etiquetas** — la API de WooCommerce sólo acepta `[{id}]` (el
  nombre es de sólo lectura), así que el motor resuelve cada slug a su id y
  CREA el término que falte (con `term_exists` → se busca por nombre). La
  opción nueva se crea desde el selector con el slug que le va a dar WordPress
  (`wpTermSlug`), así al volver de la tienda es la misma opción y no una copia.
- **Un rechazo vuelve atrás.** Si la tienda rechaza un envío con 4xx (un SKU
  repetido, un email que no acepta), se relee el objeto y la app queda con el
  valor de la TIENDA; el motivo queda en «El último cambio no llegó a la
  tienda». Antes el valor quedaba distinto en los dos lados.
- **Renombrar un producto con variaciones relee sus variaciones** (su nombre
  lleva el del producto).
- **Crear una opción al vuelo** (`POST /lists/:l/fields/:f/options`) — el
  «Crear» del selector de opciones llamaba a un endpoint que la nube nunca
  implementó (el plugin lo tenía): crear una opción desde la tabla o la ficha
  fallaba en TODAS las listas. En una lista de la tienda sólo lo aceptan
  categorías y etiquetas habilitadas.

La prueba contra un **WooCommerce 11 real** (WordPress + WooCommerce en el
entorno, no la tienda simulada) encontró además: (a) el nombre del sitio se
perdía porque el índice `/wp-json/` de una tienda real pesa >1 MB y pasaba el
tope de lectura → se pide con `?_fields=name`; (b) WordPress sólo entrega
avisos a los puertos **80, 443 y 8080** (`wp_safe_remote_post`, error «A valid
URL was not provided» que queda sólo en el log de la tienda) → la app lo
detecta ANTES de registrar y dice por qué no puede ir en tiempo real, y la red
de seguridad horaria avisa si la tienda había DESACTIVADO avisos por fallas de
entrega; (c) borrar la CONEXIÓN (no sólo dejar de sincronizar) dejaba los
avisos registrados en la tienda llamando a una URL muerta → un hook previo al
borrado (`ConnectorsService.onBeforeRemove`) los saca mientras todavía hay
credenciales.

**Slug del producto (v0.1.215, pack 6).** Columna «Slug» en Productos (se
lee decodificado: WordPress guarda `caf%c3%a9`) y editable si la empresa la
habilita (`slug_url` en el catálogo; una variación no tiene dirección propia).
WordPress limpia el valor (acentos, espacios, mayúsculas) y lo hace único
(`-2`): lo que vuelve de la tienda es lo que queda en la app. Rechazado antes de
mandarlo: vacío o con `/`, `?` o `#`. Verificado contra WooCommerce real que la
dirección vieja responde 301 a la nueva (WordPress guarda `_wp_old_slug`).
**Upgrade liviano**: una tienda en el pack 5 sólo SUMA las columnas que le
faltan (`addMissingPackFields`: `extend` sin tableros, vistas ni registros) y
pide una vuelta de productos para llenarlas — re-correr la migración 5 entera
re-traería las variaciones y rehacería los tableros sin motivo. De paso:
`runJob` marcaba las listas con los ajustes leídos ANTES de actualizar el pack,
así que la marca quedaba vieja hasta la corrida siguiente (también en la
migración de v0.1.213); ahora relee después de actualizar.

**Edición masiva en la tienda (v0.1.217).** La edición masiva genérica
(ADR-S25) escribe columnas de la APP, y una tienda tiene mucho que la app no
refleja como columna (atributos, peso, medidas, clase de envío, visibilidad,
destacado, reservas, fechas de la rebaja). Para eso hay un módulo propio que
opera SOBRE WOOCOMMERCE: `POST /lists/:l/store-bulk/preview|apply`
(`bulk_actions`, sólo en la lista de Productos y con «Editar desde la app»
encendido). Reglas: (a) **se calcula sobre el objeto FRESCO de la tienda**,
no sobre la copia de la app (que puede venir atrasada por una venta), leído en
lotes de `include=` ≤100; (b) **los productos variables se editan por
variación** (`include_variations`, default sí): un precio o un stock se aplica
a cada variación, y el producto padre no tiene precio propio; (c) la escritura
va por la **API batch** (`/products/batch` y
`/products/{padre}/variations/batch`, 100 por pedido) — un producto rechazado
no tira a los demás y vuelve con su motivo; (d) **el plan es puro**
(`planBulkUpdate` en `woo-bulk.ts`): de las operaciones y el objeto sale el
cuerpo exacto, los cambios legibles y las notas (rebajado ≥ normal se
descarta, una variación que hereda el stock del padre se saltea); la vista
previa y la aplicación lo comparten; (e) **categorías y etiquetas** se agregan
o quitan sin pisar las demás (la API reemplaza la lista entera, así que se
manda la lista completa resultante); una que no existe se CREA en la tienda
sólo al aplicar — la vista previa la muestra como «(nueva)» con un id
provisorio negativo; (f) **atributos**: WooCommerce reemplaza el arreglo
entero, así que se arma completo; uno que usan las variaciones no se
reemplaza ni se quita (rompería las variaciones), sólo se le pueden sumar
opciones; (g) respeta el **catálogo de columnas editables**
(`BULK_OP_COLUMN`: si la empresa no habilitó «Nombre», no se renombra en
lote); (h) lo que devuelve la tienda se aplica a la app con
`engine.applyStoreObjects` (el mismo upsert de la sincronización, que sí
dispara automatizaciones — es un cambio real), recalculando los resúmenes de
los productos variables. Bitácora `store_sync.bulk_edit`. El cliente aplica en
tandas de 25 productos con avance.

**Consecuencias.** La sincronización corre en su propia cola de BullMQ con un
tick por minuto (cross-tenant por la conexión base, cada corrida dentro de su
tenant, como las recurrencias), más los trabajos `hook` (avisos) y `push`
(envíos a la tienda). La URL de los avisos se arma con `APP_BASE_URL`: la
tienda tiene que poder llegar a ese dominio. Migrar una empresa lleva la
sincronización con ids re-mapeados; los avisos NO viajan (son de la
instancia de origen) y se vuelven a registrar en la primera vuelta.


### ADR-S25 — Edición masiva: operaciones sobre el valor de cada fila, con vista previa (v0.1.216)

**Contexto.** La acción masiva sólo sabía «poner este valor en esta columna»
sobre las filas seleccionadas de la página. No servía para lo que de verdad se
hace en lote: subir los precios un 10 %, redondearlos a los terminados en 900,
sumar stock, agregar o quitar una etiqueta sin pisar las demás, correr una
fecha un mes, calcular una columna a partir de otra — ni para hacerlo sobre
TODO lo que coincide con un filtro y no sólo sobre lo visible.

**Decisión.**

- **Una edición es una lista ORDENADA de operaciones** (`bulkOperationSchema`,
  shared): `set`/`clear`, aritmética (`add`, `subtract`, `multiply`,
  `divide`, `percent`), `round` a una grilla `k × múltiplo + ajuste` en una
  dirección (hacia arriba nunca baja un precio: 11.000 → 11.900 con «terminar
  en 900»), `calc` (`A ± × ÷ B` con columnas o números), `copy` entre
  columnas con conversión de tipo, texto (prefijo, sufijo, buscar/reemplazar
  literal, mayúsculas, espacios), opciones (`add_options`/`remove_options`),
  checkbox (`toggle`), fechas (`shift_date` con fin de mes, `today`) y
  vínculos de relaciones (`add_links`/`remove_links`). Qué operación admite
  cada tipo lo define `BULK_OPS_BY_TYPE`: la UI arma su menú con eso y el
  motor lo exige.
- **Cada operación parte del valor ACTUAL de cada fila** y se encadenan (la
  segunda ve lo que dejó la primera). Una operación que no se puede hacer en
  una fila (un operando vacío, un valor que el campo no acepta, lo que la
  tienda no admite) deja la FILA ENTERA sin escribir y se reporta: aplicar
  medio cambio sería peor que no aplicarlo.
- **La vista previa y la escritura usan la MISMA función**
  (`applyBulkOperations`, pura, en shared). La vista previa resuelve todos los
  registros abarcados (selección o filtros + búsqueda de la vista, con el
  alcance de EDICIÓN del rol, tope 5.000) y devuelve los ids que cambian, un
  ejemplo de antes → después y los que no se pueden cambiar con el motivo. El
  cliente aplica esos ids en tandas de 200 (pedidos cortos, barra de avance;
  cada tanda recalcula sobre el valor del momento), y una fila que entró al
  filtro después de la vista previa no se cuela.
- **Escribir es `RecordsService.update`, fila por fila**: una edición masiva
  es exactamente N ediciones a mano — validación con el validador compartido,
  ACL por fila, bitácora, automatizaciones, recurrencias y, en una lista de
  tienda, las reglas de `store-rules` y el envío a WooCommerce. Un solo aviso
  de realtime por tanda.
- **Permisos**: editar la selección exige poder editar registros (el agente
  edita lo suyo); editar TODO lo de un filtro exige `bulk_actions`. Las
  columnas ocultas para el rol no se escriben ni se leen como operando, y las
  calculadas (computed/lookup/rollup) no se escriben.
- **Los números se tipean con los separadores de la empresa** (formato
  regional, v0.1.104): con punto de miles, «12.500» es doce mil quinientos.

**Consecuencias.** `POST /lists/:l/records/bulk-edit/preview` y
`POST /lists/:l/records/bulk-edit`. El viejo `POST .../records/bulk`
(borrar / poner un valor) se mantiene para duplicar y eliminar. La edición
masiva de una lista de tienda con los datos que la tienda tiene y la app no
(atributos, clase de envío, peso, visibilidad…) es otra pieza: la hace la tienda
en lote (ver la nota de ADR-S24 de v0.1.217).

**Deshacer (v0.1.218).** Cada edición masiva —de la app o de la tienda— queda
en un HISTORIAL (`bulk_edits` + `bulk_edit_items`, migración 0056, RLS) con,
por fila, el ANTES y el DESPUÉS de lo que cambió. Decisiones:

- **Una edición, aunque se aplique en tandas**: la primera tanda la abre y
  devuelve `edit_id`; las siguientes lo repiten (sólo la misma persona, la
  misma lista y el mismo tipo pueden colgarle filas).
- **El DESPUÉS es lo que quedó guardado**, no lo que se pidió (en la app, lo
  que devolvió `RecordsService.update` ya validado; en la tienda, lo que
  devolvió WooCommerce en el lote). Así «sigue igual» se compara bien.
- **Conflictos**: deshacer sólo vuelve atrás las filas que siguen en su
  después. Si alguien las tocó en el medio, pisarlas le borraría ese cambio:
  se muestran con qué cambió y sólo se revierten si la persona marca
  «Volverlos atrás igual». Los registros borrados se cuentan aparte.
- **Deshacer es otra edición común**: en la app pasa por `RecordsService.update`
  (ACL, bitácora, automatizaciones, reglas y envío de la tienda); en la tienda,
  por la misma API batch y el mismo upsert al espejo. Se aplica en tandas de
  100 con avance.
- **Quién**: la propia se deshace siempre; la de otra persona —y cualquiera de
  la tienda— exige `bulk_actions`.
- **30 días**: lo más viejo se purga al abrir una edición nueva. El historial
  no viaja al migrar una empresa (ADR-S23): es del servidor, no del cliente.
- La comparación es PURA (`sameBulkValue` en shared; `storeDrift` /
  `snapshotBody` en `woo-bulk.ts`), igual que los resúmenes en criollo del
  historial (`summarizeBulkOperations` / `summarizeStoreBulkOperations`).

**Actualizar desde un archivo (v0.1.219).** La edición masiva por ARCHIVO: un
CSV no crea filas, las EMPAREJA con registros que ya existen por una columna
clave —el ID de la app (la columna «ID» del export) o un campo de texto,
email, teléfono, enlace o número (SKU, email, documento)— y cambia sólo las
columnas mapeadas (`POST /lists/:l/import/update/preview` y `/update`,
`import_records`). Reglas:

- **Clave normalizada** igual en JS y en SQL: sin espacios ni mayúsculas; el
  teléfono, sólo dígitos; el número, como número. Los candidatos se buscan por
  la expresión normalizada y después se cargan con el alcance de EDICIÓN de la
  persona (lo que no puede editar no empareja).
- **Una fila, un registro**: una clave repetida en el archivo (se detecta en
  TODO el archivo, no sólo en el tramo) o que coincide con más de un registro
  es un error de fila, nunca una elección al azar.
- **Sólo lo que difiere** del valor actual se escribe (celda vacía = no tocar,
  salvo «una celda vacía vacía el campo»); opciones de select por etiqueta y,
  en listas comunes, las nuevas se agregan como en el import.
- **Vista previa y aplicación con la misma función**, aplicación en tramos de
  200 filas con avance, cada cambio por `RecordsService.update` y en el
  historial de ADR-S25 → un archivo equivocado se DESHACE.
- **En una lista de la tienda sí se puede** (a diferencia del import, que crea):
  cada cambio pasa por `store-rules` —la vista previa lo avisa por fila con
  `storeRuleError`, compartido con la edición masiva— y viaja a WooCommerce.
  Crear lo que falta (`upsert`) queda para las listas comunes.

**Estructura en lote: mover, duplicar, borrar y asignar (v0.1.220).** Las
acciones que cambian la FORMA de la lista, no los valores, con el mismo
contrato que la edición masiva: vista previa sobre la selección o todo lo que
coincide con la vista, aplicación en tandas de 200 y deshacer desde el
historial (`POST /lists/:l/records/bulk-structure/preview` y `/bulk-structure`;
capability según la acción —crear, editar o borrar— y `bulk_actions` para
actuar por filtro). Tres tipos nuevos en `bulk_edits.kind`, cada uno con su
reverter:

- **Mover como subtareas** (o sacarlas al primer nivel): mismas reglas que el
  alta de una subtarea — un solo nivel, el padre de primer nivel, y un
  registro con subtareas propias no baja. El historial guarda el padre
  anterior; si alguien lo movió de nuevo después, es conflicto.
- **Duplicar**, con o sin sus subtareas: se copian los campos escribibles (ni
  calculados, ni vínculos, ni archivos — mismo criterio que «Duplicar» de la
  fila). El límite del plan se consulta con el lote ENTERO (SEC-09). Deshacer
  borra las copias que nadie tocó después.
- **Borrar** (suave): el historial guarda las subtareas que se fueron con el
  registro y sus vínculos salientes, así deshacer lo trae entero
  (`RecordsService.restoreDeleted`, que sólo re-vincula destinos vivos).
- Una subtarea cuyo padre también está en el lote no se toca aparte: se va (o
  se copia) CON él — si no, se borraría o duplicaría dos veces.
- **Asignar** no es una acción nueva: es la edición masiva ya apuntada al campo
  de persona («poner»), con su vista previa y su deshacer.
- Las listas de la tienda no se reestructuran desde la app (`store_managed`).

**Edición en lote programada (v0.1.221).** Acción de automatización
`bulk_edit` (`{filter_tree?, operations[]}`, los MISMOS `BulkOperation` que la
edición a mano): edita todo lo que coincide con el filtro EN EL MOMENTO en que
corre, en la lista de la automatización. Pensada para el disparador «En un
horario» («cada lunes, subir 5 % los precios de X»), sirve con cualquiera.

- **Corre fuera de la transacción del motor**: el motor encola un job
  `bulk-edit` y registra «en curso». Si corriera adentro, sus escrituras (por
  `RecordsService`, otra conexión) esperarían los locks que la transacción del
  motor tiene tomados —p. ej. un «Actualizar campo» previo sobre el mismo
  registro— y la corrida quedaría colgada.
- El job (`AutomationBulkRunner`) usa `BulkEditService.runForAutomation`: la
  misma vista previa + tandas que usa una persona, como admin del sistema, así
  queda en el **historial de ediciones masivas con deshacer** (sin autor:
  `bulk_edits.user_id` null; sólo quien tiene `bulk_actions` la deshace) y deja
  una corrida propia de la automatización con el resultado.
- **No re-dispara automatizaciones** (`update(..., {noAutomations})`): una
  regla «al actualizar → editar en lote» se re-dispararía por cada fila.
- **Horarios de verdad**: la UI guardaba `frequency` y el scheduler sólo leía
  `cron` → una automatización programada desde el editor nunca corría.
  `scheduleCron` (shared) es la única traducción (frecuencia + hora + día →
  cron, con `tz` IANA del navegador de quien la guarda; un `cron` explícito
  manda) y al arrancar se re-registran los horarios de todas las activas.
- **Ejecutar ahora** (`POST /lists/:l/automations/:id/run`, sólo
  programadas): encola la misma corrida que el horario.

**Edición masiva desde el asistente y el MCP (v0.1.222).** Herramienta
`propose_bulk_edit` (capability `bulk_actions`) en el MISMO registro de
herramientas (ADR-S21): operaciones por SLUG en el vocabulario del modelo
(`translateBulkOps` las lleva a `BulkOperation`; opciones de select por value o
etiqueta), destino por filtros / búsqueda / ids —o `all_records: true`, que
tiene que pedirse explícitamente— y vista previa calculada con
`BulkEditService.preview` (la misma de la interfaz): la tarjeta muestra el
antes → después real de una muestra, cuántos ya estaban así y cuáles no se
pueden. Aplicar corre por `BulkEditService.apply` en tandas → queda en el
historial de la lista con **Deshacer**. Las automatizaciones que propone el
asistente aceptan la acción `bulk_edit` con `filters`/`operations` por slug
(`translateBulkEditActions`, también dentro de `if_else`); una
automatización dentro de una lista NUEVA (pack de `create_list`) no puede
llevarla porque sus campos todavía no tienen id.


**Tienda: precio desde el costo y variaciones en lote (v0.1.223).** Dos
operaciones de la edición masiva de la tienda (ADR-S24):

- **`price_from_field`** — precio normal o rebajado = `columna de la app ×
  factor + suma`, con el mismo redondeo a grilla. La columna es típicamente
  una propia «sólo en Imagina» (el costo) y se lee POR OBJETO: la de cada
  variación para las variaciones (cada talla puede costar distinto), vía
  `sync_links` → registro, con el alcance de la persona. Sin valor → ese objeto
  queda como está, con nota; una columna inexistente o no numérica es 400. El
  planificador sigue siendo puro (`BulkPlanContext.source`).
- **Crear variaciones** (`/store-bulk/variations/preview|apply`): atributos
  (global por id o propio por nombre) × valores → combinaciones
  (`variationCombos`, shared; tope 100 por producto). `planVariations` (puro)
  saltea las que ya existen —una variación sin ese atributo («cualquier Talla»)
  cubre todos sus valores— y suma los valores nuevos a los atributos del
  producto SIN quitar nada. Sólo productos variables. Escribe con
  `/variations/batch {create}` y el espejo se actualiza por `applyStoreObjects`.
  **Deshacer** es un kind propio del historial (`store_create`): borra las
  creadas (`{delete}`) salvo las que se modificaron después en la tienda
  (`date_modified_gmt`), y la app las saca al releer el producto.


### ADR-S26 — Plantillas v3 de la ficha: secciones, formas por tipo y datos vinculados (v0.1.230)

**Contexto.** La ficha "CRM" (plantilla v2) era un grid de bloques sueltos
con coordenadas `x/y/w/pos` y los campos referenciados por SLUG. No podía
expresar lo que se espera de una ficha moderna: pestañas, secciones con
columnas, cada campo mostrado de la forma que corresponde a su tipo y —sobre
todo— gráficos e indicadores de los registros VINCULADOS (las facturas de este
cliente por estado). El usuario lo calificó, con razón, de "mediocre".

**Decisión.** Modelo nuevo, `settings.record_layout_v3` (schema en
`packages/shared/src/schemas/record-layout.ts`):

```
{ v: 3, theme, header, pages: [{ id, name, sections: [{ columns: [8,4], blocks: [[…],[…]] }] }] }
```

- **Secciones con columnas que suman 12** y una PILA de bloques por columna —
  no hay coordenadas que se desalineen—. Se valida en el servidor al guardar
  (400 `invalid_record_layout`).
- **Todo por ID** (`field_id`, `list_id`): regla de oro nº 1.
- **Formas por tipo** (`FIELD_DISPLAYS`, shared): cada tipo declara cómo se
  puede mostrar (porcentaje → barra/anillo/medidor; fecha → relativa/cuenta
  regresiva/hoja de calendario; select → etiqueta/etapas…). Una forma que el
  tipo no admite cae a la primera (`resolveDisplay`): un campo que cambió de
  tipo no rompe la ficha.
- **Fuentes de datos** (`LayoutDataSource`): el registro, los vinculados por
  una relation (el sentido se DEDUCE: si el campo es de esta lista son sus
  destinos; si es de otra, los que apuntan acá; `direction` sólo para la
  relación de una lista consigo misma) o una lista entera.
- **Un bundle por ficha**: `POST /lists/:l/records/:id/layout-data` calcula en
  UN request los gráficos y tablas de vinculados (regla de oro nº 8), cada
  bloque AISLADO (`{ __error }` propio). Viaja la config de los bloques y no un
  id de plantilla para que el editor previsualice lo no guardado — por eso el
  servidor valida la fuente (la relación tiene que tocar la lista del
  registro), exige ver el registro base (404 si no) y calcula con el ACL de
  quien mira. El acotamiento es `relatedScopeSql` (records/related-scope.ts),
  que usan el motor de agregados y el listado de registros: los gráficos usan
  el MISMO motor que los tableros (`DashboardsService.computeLooseWidget`) y
  el front los dibuja con los MISMOS componentes (`WidgetDataOverrideContext`
  les inyecta los datos).
- **Compatibilidad**: nada se migra en la base. La ficha usa, en orden, la v3
  guardada → la v2 elegida (personalizada o integrada) convertida al vuelo
  (`migrateCrmV2ToV3`, pura, con tests) → la automática (`autoRecordLayout`,
  pura: cabecera con etapas y chips, cifras, detalles y una pestaña por
  relación con KPIs, dona por estado, evolución mensual y tabla).
- **Se guarda sola**, campo por campo (`useRecordAutosave`), sin botón.

**Consecuencias.** El editor (fase B) y el portal del cliente (fase C) escriben
y leen este mismo modelo. La v2 queda como formato de ENTRADA (conversión)
mientras exista el editor anterior.

**Fase B — el editor (v0.1.231).** El editor de la ficha (`/lists/:slug/
template-editor`) escribe v3 directamente; el editor por grid v2 de la ficha
se retiró (el del portal sigue en el shell viejo hasta la fase C). Decisiones:
- **El lienzo es la ficha REAL**: `LayoutBody` (cabecera + pestañas +
  secciones) se reusa con `renderHeader`/`renderSection` para envolver cada
  pieza con los controles del editor, y los bloques se dibujan con los mismos
  componentes, los mismos datos (`layout-data` con la plantilla EN EDICIÓN,
  sin guardar) y un registro de verdad elegible. Lo que se ve es lo que queda.
- **Operaciones puras** (`editor/layoutOps.ts`, con tests): insertar, mover
  (índice interpretado como lo ve quien arrastra), duplicar, columnas que
  siempre suman 12 (lo que sobra se junta en la última pila), secciones y
  pestañas. La interfaz nunca arma una plantilla inválida.
- **Historial de fotos** (60) con agrupación por clave de lo que se tipea (un
  título no es un paso de deshacer por letra). Atajos Ctrl+Z / Ctrl+Shift+Z /
  Ctrl+S / Ctrl+D / Supr.
- **Guardado explícito**, a diferencia de la ficha (que se guarda sola):
  diseñar no es cargar datos, se publica para todo el equipo cuando está
  listo. Salir con cambios pide confirmación.
- **Vista de celular por container queries**: las columnas, el `#id` y las
  fechas de la cabecera responden al ancho del CONTENEDOR (`.imcrm-lay-root`),
  así el marco de 390 px del editor se ve exactamente como el teléfono.
- **Catálogo en el vocabulario de quien diseña** (`blockCatalog.ts`): "Dona",
  "Tablero por estado", "Un campo destacado" crean el mismo tipo de bloque con
  otra configuración de arranque; los gráficos y vinculados nacen apuntando a
  la primera relación de la lista (o a la lista entera si no hay).

**Fase C, primera mitad — el asistente/MCP diseña en v3 (v0.1.232).**
`propose_configure_record_layout` escribe `record_layout_v3`: el modo
`design` describe la ficha completa por slug y por nombre de lista
(`buildRecordLayoutV3`, puro), el `custom` anterior se convierte con
`migrateCrmV2ToV3`, y elegir una plantilla integrada BORRA el v3 — la regla es
una sola: si hay v3 guardado, manda. `get_list_schema` expone el diseño v3 y
las listas vinculadas en los dos sentidos (`linked_lists`), que son las fuentes
válidas de los gráficos. Queda la segunda mitad: el portal del cliente sobre
este mismo modelo, con sus datos acotados por `portalScope`.

**Fase C, segunda mitad — el portal del cliente en v3 (v0.1.233).** El portal
usa el MISMO modelo y la MISMA vista que la ficha. `settings.portal_layout_v3`
manda; si no hay, la plantilla anterior (`portal_template`) se convierte al leer
(`migratePortalTemplateToV3`, puro, en shared) y si tampoco hay, sale un diseño
automático de sólo lectura. El servidor resuelve cuál vale (`resolveLayout`) y
lo usan tres caminos: lo que recibe el cliente (`GET /portal/me`), lo que abre
el editor (`GET /lists/:l/portal/layout`) y la whitelist de edición. Reglas:
- **Edición por bloque**: el cliente sólo edita los campos de los bloques
  `field`/`fields` marcados `editable` y de tipos escribibles
  (`portalEditableFieldIds`, `PORTAL_EDITABLE_TYPES`). Es la whitelist del
  `PATCH /portal/me`; sin bloques editables, nadie edita.
- **Datos acotados al cliente, no a un rol**: los gráficos y tablas se calculan
  con el mismo motor de la ficha (`RecordLayoutDataService.portal`), pero el
  alcance lo pone la FUENTE: una relación lleva a lo vinculado a su registro;
  una lista entera NO es toda la lista — es su relación hacia la lista del
  portal o, si no hay, su campo persona = el cliente; sin vínculo, falla
  cerrado. A una tabla sólo viajan las columnas del bloque (+ el título), sin
  relaciones ni personas, y los archivos como URLs firmadas.
- **Un solo request**: `GET /portal/me` trae el diseño, sus datos y las
  definiciones de los campos que usan (el portal siembra el cache: los
  componentes de los tableros pintan colores y etiquetas sin tocar la API del
  equipo).
- **Bloques que el portal no dibuja**: descripción, resumen interno y acceso al
  portal (`sanitizePortalLayout`). Ajustes de página en `layout.page`.
- **Editor**: el mismo de la ficha con `target: 'portal'` (biblioteca filtrada,
  interruptor «El cliente puede editarlo», ajustes de página, vista previa con el
  alcance del cliente del registro elegido vía `POST /lists/:l/portal/layout-data`).
  Se borró el editor anterior del portal y su renderer.
- **Asistente/MCP**: `propose_configure_portal` escribe `portal_layout_v3`
  (modo `design`, el mismo vocabulario de la ficha + `editable` y `page`; el
  vocabulario anterior se convierte).

**Pulido de composición y bloques (v0.1.234).** Tres reglas nuevas:
- **Las plantillas integradas (contacto, negocio, tarea, soporte) ya no se
  convierten desde su grilla v2** (3 · 6 · 3 con la actividad al medio): son
  variantes (`flavor`) de `autoRecordLayout`, que sólo cambian el ORDEN de los
  grupos. Sólo `custom` sigue pasando por `migrateCrmV2ToV3`.
- **El reparto de columnas se decide al dibujar con el ancho que hay**
  (`planSection`, puro): una columna sin bloques cede su ancho; si alguna
  quedaría más angosta de lo que su contenido necesita, la sección pasa a
  "de a dos" (piezas chicas), a "principal + lateral" 8 · 4 (tres o más
  columnas) o se apila. El diseño guardado no se toca.
- **Las propiedades se acomodan al ancho de su TARJETA** (container queries,
  `.imcrm-props` / `.imcrm-prop`): etiqueta y valor lado a lado con lugar, uno
  arriba del otro en una columna angosta. Antes la etiqueta fija de 200 px
  escondía el valor.

**Las plantillas integradas son composiciones distintas (v0.1.235).** El
"sólo cambia el ORDEN de los grupos" de v0.1.234 dejó a las cinco plantillas
casi idénticas: elegir otra en Apariencia no cambiaba nada visible. Ahora
cada `flavor` de `autoRecordLayout` es una composición propia con su tema:
**Automática** (cifras arriba, detalles 8 · lateral 4; tema `default`),
**Contacto** (sin cifras: datos a la izquierda 4 · notas y conversación a la
derecha 8; `fresh`, el email primero bajo el título), **Venta** (el monto en
grande, el vencimiento como cuenta regresiva y fechas clave al costado;
`corporate`), **Tarea** (plana y sin portada ni avatar, responsable como
primer chip, cuenta regresiva arriba del lateral; `minimal`) y **Soporte**
(la actividad primero, cliente y detalle al costado; `warm`). Siguen
generándose solas con los campos y relaciones de la lista y el editor
arranca desde la elegida.

**Cada plantilla es una ficha propia (v0.1.236).** Las cinco integradas
dejan de ser variaciones de la misma pila de tarjetas: cada una arma su
composición con los bloques y formas que lucen su caso — Resumen (banda de
indicadores + adelanto de lo vinculado), Perfil (botones de contacto,
datos de la persona, sus registros como tarjetas), Oportunidad (valor y
cierre en una banda, vinculados como tablero, historial a lo ancho), Tarea
(plana, conversación bajo el trabajo, panel lateral) y Ticket (franja de
SLA, conversación protagonista, historial del cliente). Las secciones
ganan `style.tone` (`accent` | `muted`): una banda que se mezcla con
transparencia sobre la superficie del tema, en vez de un hex fijo.

**La ficha diseñada se usa (v0.1.470).** Hasta acá la ficha diseñada sólo
se veía en la página del registro; la ventana flotante que abre la tabla
siempre mostraba la ficha simple. Ahora: (a) la ventana muestra la ficha
diseñada cuando la lista la usa (`record_layout: 'crm'`), a pantalla
completa en el celular, con anterior/siguiente, página completa, las
acciones del registro en la barra (en un «…» si no caben), «Guardando… /
Guardado» y el autoguardado que se descarga antes de cerrar o pasar a otro
registro; el panel de Comentarios / Actividad aparece sólo si el diseño no
los trae (`recordSidePanel`, puro), y «Diseñar esta ficha» (`manage_lists`)
abre el editor con ESE registro de muestra. (b) Las listas que NACEN de una
plantilla del sistema, «Empezar fácil», el asistente/MCP, un archivo o
Airtable arrancan con la ficha que les encaja (`suggestRecordLayoutTemplate`
en shared, por nombre y campos: ventas → Oportunidad, soporte → Ticket,
contactos → Perfil, tareas → Tarea, resto → Resumen); una lista en blanco,
duplicada o de una plantilla guardada no cambia. (c) A las listas que siguen
con la ficha simple se les SUGIERE una vez por persona a quien las administra
(«Probar» sin guardar → «Usar este diseño» / «Ahora no»,
`memberships.settings.layout_hints`), nunca a invitados, impersonando ni en
listas espejo. (d) Una ficha diseñada propia nunca esconde campos: los que
el diseño no ubica van al final de la primera pestaña en «Otros campos (N)»
(editables, sin los ocultos para el rol: `my_access.hidden_field_slugs`),
con dos ajustes por lista en el diseño (`show_unplaced_fields`, encendido de
fábrica; `unplaced_fields_open`, plegada de fábrica); nunca en el portal.
Para que la ficha entre en la carga inicial, los diálogos de WhatsApp y SMS
de la ficha se bajan al abrirlos.

**La barra de la ficha se explica sola (v0.1.471).** La barra de arriba de la
ficha era una fila de íconos sin nombre (ojo, reloj, PDF, QR, WhatsApp,
marcador, persona con +…) con el `title` nativo del navegador, que tarda
~1,5 s y en varios botones ni aparecía. Ahora: (a) **tooltip de la app**
(`components/ui/tooltip.tsx`, `Tip` sobre Radix Tooltip): sale a los 250 ms
—al pasar al ícono de al lado, al instante—, con el nombre, una línea de para
qué sirve y el atajo si tiene («Registro siguiente · J o ↓», «Cerrar · Esc»);
con el teclado sale sólo al llegar con **Tab** (nunca cuando la app pone el
foco sola: al abrir la ficha o al cerrar un menú o una ventana con Esc) y en
táctil no sale. (b) Sólo **Seguir** y **Recordarme** quedan como íconos; todo
lo demás va al menú **«Acciones»** (`records/actions/RecordAction.tsx` +
`RecordActionItems.tsx`) por grupos —«Enviar y compartir», «Documentos»,
«Inteligencia artificial»—, cada acción con su ícono, nombre y una línea de
para qué sirve; una acción que no aplica no se dibuja y un grupo vacío se
esconde (`:has()`). Cada componente de acción conserva su API (`compact`) y se
dibuja como ícono o como fila según un contexto (`RecordActionMode`), así la
ventana, la página simple y la ficha diseñada usan el mismo menú y los mismos
testids. El panel queda MONTADO cerrado (los diálogos que abre una acción no
se desmontan); las acciones con menú o ventanita propia (PDF, Recordarme,
Seguir) lo cierran cuando ésta se cierra; Esc y un clic afuera lo cierran sin
cerrar la ficha; flechas para moverse. En el celular el menú ocupa el ancho y
suma Seguir, Recordarme, «Diseñar esta ficha» y Eliminar.

**La ficha diseñada abre tan rápido como la simple (v0.1.472).** Con la
ficha diseñada en la ventana (v0.1.470), abrir un registro de una lista con
una plantilla integrada pasó a tardar ~50 % más. Reglas que quedan: (a) **el
bundle de la ficha trae los datos de TODOS sus gráficos y vinculados**, también
los de una plantilla integrada sin diseño guardado: el servidor arma la misma
ficha que el navegador con UNA función compartida
(`integratedRecordLayout`, primeras 4 relaciones) y la firma de los bloques
(`layoutDataSig`) coincide por construcción, así la ficha no hace una segunda
vuelta; ese cálculo reusa lo que el bundle ya leyó (`preloaded`) y corre en
paralelo con los vinculados. (b) **El código de la ficha se baja antes de que
haga falta** (tabla quieta de una lista con ficha diseñada, o al abrir el
registro a la par de sus datos), no después de los datos. (c) **Lo que no hace
falta para ver la ficha no compite con ella**: las acciones del menú
«Acciones» se arman cuando la pestaña queda libre, al acercar el mouse o al
abrirlo. Medido de punta a punta con un navegador real: plantilla integrada
0,92 → 0,50 s la primera ficha y 0,53 → 0,31 s las siguientes.

**Los desplegables scrollean dentro de una ventana (v0.1.473).** Toda ventana
de Radix (registro flotante, alta, paneles laterales) bloquea el scroll de la
página escuchando `wheel`/`touchmove` en el documento y cancelando lo que pase
fuera de su contenido, y los desplegables se dibujan por portal fuera de ella:
la rueda y el dedo sobre sus opciones quedaban cancelados. Regla: **el
desplegable corta la propagación de `wheel` y `touchmove`** (en
`PopoverContent`, el componente común) y lleva `overscroll-behavior: contain`
para que al llegar al final no se mueva lo de atrás. Un flotante nuevo que se
dibuje por portal y pueda scrollear dentro de una ventana sigue la misma regla
(o usa `PopoverContent`). Los menús de Radix (`DropdownMenu`, modales) no lo
necesitan: traen su propio bloqueo, que deja pasar su contenido.

**Plantillas del portal del cliente (v0.1.237).** El portal tiene su propia
galería (`portalTemplateLayout`, `packages/shared/src/templates/
portal-templates.ts`): Mi cuenta, Estado de cuenta, Seguimiento de proyecto,
Mis solicitudes y Mi pedido — pensadas para el CLIENTE, no para el equipo.
Usan el color de la marca de la empresa (no fijan acento) y se distinguen por
composición y superficies. Reglas que cumplen por construcción: no muestran
personas, relaciones, calculados ni campos que suenan internos (costo,
margen, comisión, interno…); sólo los datos de contacto de «Mi cuenta» son
editables; las listas vinculadas son las que se ELIGEN en la galería con una
casilla (se ve qué columnas verá el cliente) y de entrada se marca sólo la
que cumple el papel de la plantilla. Elegir una arma el diseño en el editor
(se puede deshacer, no se guarda hasta tocar Guardar). El portal AUTOMÁTICO
pasa a ser «Mi cuenta» de sólo lectura, con las listas que el admin ya
habilitó en `settings.portal.related_lists` (fail-closed: sin habilitar, no
entra ninguna) y sin canal de mensajes.

**Correo de cuenta honesto + diagnóstico de plataforma (v0.1.238).** Los
correos de CUENTA (verificación del alta, recuperación de contraseña,
invitaciones) no tienen empresa, así que sólo pueden salir por el SMTP de
Plataforma (`platform:smtp`) o el del `.env`. Sin ninguno caían al transporte
`log`: la app respondía "enviado" y nada llegaba. Ahora
`MailService.accountMailStatus()` lo sabe y, en producción, "olvidé mi
contraseña", reenviar la verificación y el reset del operador responden **503
`mail_unavailable`** con un mensaje accionable (sin mirar si el email existe:
no filtra cuentas). Re-guardar el SMTP de Plataforma con la contraseña vacía
la CONSERVA (antes la borraba y el SMTP dejaba de autenticar). La cuenta sin
verificar se avisa en TODA la app (banner bajo la barra superior, con
Reenviar), no sólo en Ajustes → Seguridad.
**El pool de Postgres** ahora escucha `error`: un cliente ocioso que la base
corta (reinicio, `pg_terminate_backend`, idle timeout del proveedor) emitía un
`error` sin listener y **tumbaba el proceso del API** — eso era el "error
interno" intermitente del login mientras systemd lo levantaba otra vez. Se
suman `keepAlive`, `idleTimeoutMillis` y `connectionTimeoutMillis`, y el login
del front reintenta UNA vez ante un error transitorio (5xx genérico, 502 del
proxy o `fetch` caído; nunca credenciales, freno ni un 5xx con código propio).
**Plataforma → Diagnóstico** (superadmin, `GET/DELETE
/system/diagnostics`): estado del correo de cuenta, últimos correos (enviado /
no enviado / fallido, por qué vía y con el motivo) y últimos errores del
servidor agrupados (pedidos 5xx, base de datos, proceso). Vive en Redis
(`diag:mail`, `diag:errors`, 200 entradas, 14 días); el registro es de módulo
(lo usan el filtro global y el pool, que viven fuera de la DI), best-effort, y
nunca guarda la query string (puede traer tokens).

**Cuarta tanda de seguridad (v0.1.239).** SEC-33 a SEC-37, cada uno
verificado contra el código antes de tocarlo.
(SEC-33) **Correo**: la cuota mensual cuenta DESTINATARIOS distintos (to + cc
+ bcc), no mensajes; por el SMTP COMPARTIDO (plataforma o `.env`) una empresa
no elige la dirección remitente — conserva el nombre visible y su dirección
pasa a `Reply-To` (con SMTP propio manda la empresa); y el cuerpo HTML de
Gmail/Outlook escapa los valores interpolados igual que `send_email`
(`HTML_PARAMS` + `mergeHtml` obligatorio en `compileIntegrationValues`).
(SEC-34) **Solo-lectura fuera del HTTP**: `tenantIsReadOnly(tx, tenantId)`
corta las automatizaciones (eventos, programadas, por fecha, por webhook) y
las recurrencias de una empresa impaga/archivada — antes sólo el `TenantGuard`
lo aplicaba. El webhook entrante responde 403 `workspace_read_only` y tiene
tope POR TOKEN en Redis (60/min, 2.000/h; el rate limit general es por IP).
(SEC-35) **Sesiones y cuentas**: los sockets del realtime se re-validan cada
60 s (sesión viva sin deslizar su TTL — `SessionService.peek` —, cuenta
activa, sigue siendo miembro); freno de **login CSRF** por Fetch Metadata /
`Origin` para todo pedido que cambia algo (`common/cross-site.ts`; quedan
abiertas las superficies públicas pensadas para otros sitios: `/public/*`,
OAuth/MCP, webhooks de pagos); freno POR CUENTA (10 fallos / 15 min) a la
contraseña que piden cambiar contraseña, desactivar 2FA y borrar la cuenta;
`portal/request-access` responde sin esperar al SMTP (el tiempo de respuesta
revelaba quién es cliente de quién); y apagar el portal de una lista
(`portal.enabled: false`) corta al instante a los clientes con sesión.
(SEC-36) **ACL a través de relaciones**: un lookup/rollup hacia una lista que
el viewer no ve COMPLETA (sin acceso, sólo lo suyo/asignado, o el campo de
origen oculto) cuenta como campo oculto — no viaja, no filtra, no ordena, no
se agrega (`ThroughEngine.restrictedFor`); y un `computed` que usa como
entrada un campo oculto se oculta también (`withDependentComputed`).
(SEC-37) **Despliegue**: el `.env` de un snapshot restaurado descarta
variables que cambian cómo arranca el proceso (`NODE_OPTIONS`, `LD_*`,
`*_PROXY`, `PATH`…); el workflow de release firma el bundle con ed25519 si
existe el secreto `RELEASE_SIGNING_KEY` (el verificador del servidor existía
desde SEC-12 pero nada producía la firma) y `UPDATER_PUBLIC_KEY` acepta la
clave en una línea; y la CSP por `<meta>` deja de permitir scripts inline:
el build calcula el `sha256` de cada `<script>` inline y lo pone en
`script-src`. **Pendiente**: rol de Postgres no superusuario para la conexión
base (requiere `BYPASSRLS` + migrar instalaciones existentes por consola) y
quitar `'unsafe-inline'` de `style-src` (React escribe `style=""`; un estilo
no ejecuta código).

**Invitaciones al equipo (v0.1.240).** Sumar a alguien a una empresa ya no
exige que tenga cuenta: `AuthService.addToTenant(tenantId, {email, name?,
role})` suma la cuenta existente (con aviso por correo, best-effort) o la crea
por INVITACIÓN — contraseña aleatoria que nadie conoce + `users.invited_at`
(migración 0057) + el mismo token de un solo uso del reset pero con TTL de 7
días y textos de invitación (`/reset?token=…&invite=1`). Definir la contraseña
limpia `invited_at` y marca el email como verificado (el enlace llegó a su
casilla). Sin correo de cuenta disponible se corta ANTES de crear la cuenta
(una cuenta que no recibe el enlace no puede entrar). Reglas: el email de un
superadmin está reservado, una cuenta desactivada no se suma, un cliente del
portal de esa empresa tampoco (su acceso vive en la ficha), y reenviar una
invitación pendiente tiene tope de 3 por hora por persona. El panel de
Miembros (admin) lo aplica con el **límite de usuarios del plan**
(`max_users`, que existía desde F4 sin aplicarse en ningún lado; cuentan sólo
las personas del equipo, no los clientes del portal — también en el uso que
muestran Ajustes y la consola). La consola de plataforma reusa el MISMO
`MembersService` (guard rails de último admin y auto-baja) sin el límite del
plan: `POST/PATCH/DELETE /platform/tenants/:id/members[/:userId]`,
`…/resend-invite`, `GET /platform/users/:id/workspaces` y
`POST /platform/users/:id/resend-invite`; cada acción queda en la bitácora de
esa empresa con el operador como autor.

**Superadmins y empresas (v0.1.293).** El correo de un superadmin sigue
reservado (SEC-04) para el registro público y para las invitaciones que hace
el admin de una empresa —sumar una cuenta existente no le pide permiso a
nadie, y la cuenta del operador no puede quedar en manos de un cliente—, pero
la **consola de plataforma** sí puede sumar a un superadmin a una empresa o
crearle una (`allowReserved` en `addToTenant`/`adminCreateTenant`, que sólo
pasan los endpoints `/platform/*`): ahí decide otro superadmin, o él mismo.
Sin eso, un superadmin al que le borraban su única empresa quedaba afuera de
la app Y de la consola (que vive adentro) sin que nadie pudiera devolverle
una. Por lo mismo, la pantalla «Tu cuenta no tiene ninguna empresa» de un
superadmin le deja crearse una o sumarse como admin a una existente, con esos
mismos endpoints (sesión de contraseña obligatoria; con una sesión vieja pide
volver a entrar).

**Portal: varios accesos por persona y cuentas de varias empresas
(v0.1.241).** `portal_links` deja de ser único por (persona, empresa) y pasa a
único por (persona, **registro**) (migración 0058): dar acceso a otro registro
SUMA en vez de reemplazar (antes el cliente perdía su primera ficha en
silencio). Antes de dar un acceso nuevo, `GET /lists/:l/portal/access/check`
dice qué pasa con ese email EN ESA EMPRESA (`new`/`this_record`/
`other_records` con los títulos/`staff`) y la ficha avisa. Quitar un acceso
puede ser por registro (`?record_id=`); la membresía `client` y las sesiones
de esa empresa caen sólo cuando no le queda ninguno. **Sesión del portal**:
cookie PROPIA (`imbase_portal`, la de la app es `imbase_session`) — abrir un
portal ya no cierra la sesión de trabajo del mismo navegador, y `/portal/*`
sólo acepta sesiones del portal (las de contraseña o impersonación no). La
sesión guarda el acceso con el que entró (`portalLinkId`) y el portal elige
otro con `X-Portal-Account` (validado contra los vínculos de la persona EN LA
EMPRESA de la sesión: todo lo que el portal lee sigue acotado a ella).
**Cuentas de otras empresas**: la sesión trae `portalAccount` sólo si el
enlace llegó ÚNICAMENTE al correo (uno devuelto a la empresa jamás) y se abrió
en un host de la plataforma (un dominio propio lo controla una empresa);
con eso `GET /portal/accounts` lista también las de otras empresas y `POST
/portal/accounts/:id/switch` acuña un enlace de un solo uso (2 min) que abre
la sesión de esa empresa. Una sesión sin ese permiso puede pedirse por correo
el enlace de "todas mis cuentas" (`POST /portal/accounts/email-link`, a
`APP_BASE_URL`, tope 3/15 min). `request-access` manda un correo por empresa.
**Equipo de otra empresa**: alguien del equipo de A ya puede ser cliente del
portal de B (antes `portal_email_not_client`): la sesión del portal está
limitada a `/portal/*`, a B y a su cookie, y el enlace nunca se le devuelve a
B. Ser del equipo de LA MISMA empresa sigue rechazado (409
`portal_email_is_staff`).

---

**Acciones de conector bien identificadas (v0.1.242).** Todas las acciones de
un conector comparten el tipo `connector_action` y se distinguen por
`connection_id` + `action_key`. El selector "Tipo de acción" del editor usaba
el tipo como valor de la opción, así que una acción de conector cualquiera se
mostraba como la PRIMERA del catálogo (p. ej. «Enviar mensaje de WhatsApp»), y
elegir otra desde ese selector borraba la conexión. Ahora cada acción de
conector es su propia opción (`connector:<id>:<clave>`, `ActionTypeSelect`
compartido por el flujo, el lienzo y las ramas si/sino) y lo que el catálogo no
conoce se muestra tal cual. Del lado del asistente/MCP, una propuesta de
automatización valida el TIPO de cada acción (incluidas las ramas) y que una
`connector_action` apunte a una conexión y acción que existen, con sus datos
obligatorios y sin datos de más; la tarjeta nombra la acción real
(«Enviar mensaje de WhatsApp (WhatsApp)») y la descripción de la herramienta
deja claro que cambiar un campo de la app es `update_field`, nunca un conector.

---

### ADR-S27 — Sincronizar una lista desde SQL Server / Azure SQL (v0.1.243)

**Contexto.** Un cliente tiene su facturación en un ERP sobre SQL Server
(Azure SQL) y necesita verla en una lista de la app: traer cada hora o cada día
el resultado de una consulta o procedimiento almacenado y **actualizar por una
columna clave** (NIT, número de factura) en vez de duplicar. Es el mismo
problema que "actualizar desde un archivo" (ADR-S25), pero sin archivo y
programado.

**Decisión.**
- **Integración por clave** en la galería (`sqlserver`, categoría «Bases de
  datos»): servidor, base, usuario, contraseña cifrada (secret-box), puerto,
  cifrado y certificado. Conectar EJECUTA una consulta de verificación (login,
  base, versión y si el usuario puede escribir): si no conecta no se guarda, y
  un usuario con permisos de escritura se guarda con un aviso (se recomienda uno
  de sólo lectura).
- **Sólo lectura por construcción**: toda consulta corre dentro de una
  transacción que se **deshace siempre**, así que ni un `UPDATE` escrito por
  error ni un procedimiento con efectos colaterales deja cambios en la base del
  cliente. Sólo servidores públicos (`resolvePublicHost`, mismo criterio que el
  SMTP de las empresas, SEC-27); `SQL_ALLOW_PRIVATE_HOSTS=true` para una base
  en la red interna a propósito.
- **Una conexión, varias sincronizaciones** (`sql_syncs`, RLS): cada una es
  consulta o procedimiento (con parámetros), lista destino, columna clave →
  campo clave, columna → campo, y horario (cada 15 min a cada día, o diaria a
  una hora en una zona). Cola BullMQ propia (`sql-sync`) con tick por minuto y
  candado en Redis por sincronización: nunca dos corridas de la misma a la vez.
- **Emparejar, no duplicar**: la clave se normaliza igual que en "actualizar
  desde un archivo" (`normalizeKey`/`keyExpr`); si existe se actualiza SÓLO lo
  que cambió (`data || patch`), si no se crea (opcional). Cada celda pasa por el
  MISMO camino que una celda de CSV (`coerceCellValue` + `validateFieldValue`):
  una sola forma de interpretar números, sí/no y etiquetas de select. Las
  fechas `datetime` sin zona se interpretan en la zona elegida en la
  sincronización; `datetimeoffset` ya es un instante.
- **Lo que deja de aparecer** no se toca por defecto; opcionalmente se marca en
  una casilla («Está en SQL»), y sólo con un resultado completo (si se cortó por
  el tope de filas no se marca nada).
- **Automatizaciones**: la primera carga no dispara (cientos de correos de
  golpe); las siguientes sí, con el antes y el después, y quedan en la
  actividad del registro. El límite de registros del plan se respeta (las
  altas que no entran se saltean con aviso; las actualizaciones siguen).
- **Topes**: 50.000 filas por corrida, 60 s de consulta por defecto (máx 300),
  `@ultima_sincronizacion` (UTC, NULL la primera vez) para consultas
  incrementales. Empresa en solo-lectura (ADR-S09/SEC-34): no corre.
- **Driver**: `mssql` (tedious), cargado con `import()` la primera vez que se
  usa, detrás de la interfaz `SqlRunner` (los tests usan un runner falso).
  Ojo con el orden de eventos del streaming: ante un error llegan «error» y
  después «done», y el rollback sólo puede ir tras «done» (antes queda
  esperando para siempre); rollback y cierre llevan tope de tiempo igual.
- **Incremental excluye «marcar lo que falta»**: una fuente con
  `@ultima_sincronizacion` (fuera de comentarios) sólo trae lo que cambió, así
  que lo ausente no significa borrado; la combinación se rechaza al guardar.
- Las columnas sincronizadas se marcan en la lista (`settings.sql_sync`) pero
  **no se bloquean**: la base es la fuente, así que un valor editado a mano
  vuelve al de SQL en la próxima corrida.

**Addendum v0.1.330 — una conexión que falla dice en qué paso se cortó.** El
reporte de un cliente («Failed to connect … in 15000ms», que se resolvía solo
al rato) no dejaba saber si había contestado la base o si fallaba la app: ese
texto es el timeout del driver y significa que SQL Server NO respondió nada.
Ahora:
- **Reintentos de la conexión** ante lo pasajero (red que no contesta, error
  40613/40501/49918… de Azure SQL con la base en pausa o cambiando de nodo): 3
  intentos con 2 s y 5 s de espera; usuario/contraseña, firewall y certificado
  no se reintentan. La verificación de la pantalla hace 1 solo intento.
- **Espera de 30 s** para abrir la sesión (era 15 s, el default del driver; es
  lo que recomienda Microsoft para Azure SQL).
- **Diagnóstico al fallar** (`ConnectDiagnosis`): a qué IP resolvió el nombre,
  si el puerto abre (`probeTcp`: un connect sin hablar SQL, contra la IP ya
  validada por el guard anti-SSRF), los intentos y el tiempo, «Respuesta del
  servidor: ninguna» o lo que contestó SQL Server literal con su número, la IP
  con la que la base ve a este servidor (`client_net_address`, aprendida en la
  verificación o en una corrida buena) y la conclusión: la red no llega / el
  puerto rechaza / la red llega pero la base no abre la sesión (del lado de la
  base) / la conexión se cortó a mitad. Lo arma `explainConnectFailure` (puro).
- Todo error que vino de SQL Server muestra «Respuesta de SQL Server (error N):
  «…»» en vez del texto crudo entre paréntesis.

### ADR-S28 — Portal del cliente white-label + dominio del portal aparte (v0.1.245)

**Contexto.** El portal del cliente es de CADA empresa: su cliente final no
tiene por qué saber qué herramienta usa. La marca ya llegaba al portal con
sesión (v0.1.58), pero lo que el cliente ve ANTES —la pantalla de entrar, el
enlace vencido, "cerraste sesión", la pestaña del navegador— y el correo con
el enlace mostraban la plataforma o el nombre de la LISTA. Y la empresa sólo
tenía un dominio (ADR-S17), cuya raíz abre el login del equipo.

**Decisión.**
- **Nada de la plataforma en lo que ve el cliente.** El HTML del portal es
  neutro ("Portal de clientes", ícono genérico) y al arrancar se pinta UNA
  marca vigente desde la raíz del SPA: la de la cuenta con sesión o, sin
  sesión, la del DOMINIO (`GET /public/boot` resuelve Host → empresa). En el
  dominio de la plataforma no hay empresa: portal neutro, sin marca de nadie.
  El nombre visible es `app_name` o, si no hay, el de la empresa (nunca el de
  la lista, que es interno).
- **Correo de acceso con la marca de la empresa**: asunto y nombre del
  remitente con su nombre, logo (URL absoluta firmada, 30 días) y color.
  Plantilla pura y testeada (`portal-email.ts`), todo escapado. Por el SMTP
  compartido la DIRECCIÓN sigue siendo la de la plataforma (SEC-33) y sólo el
  nombre visible es de la empresa (nodemailer `{name, address}`).
- **Dominio del portal APARTE** (`tenants.portal_domain`, único global): mismo
  ciclo que el del equipo (pedido → TXT → activo, SEC-32), nunca igual al
  dominio del equipo, y quien prueba ser dueño del DNS se lo lleva aunque otra
  empresa lo use en cualquiera de las dos columnas. `resolveHost` devuelve
  `surface: 'portal'` y la app del equipo redirige su raíz a `/portal` — así
  funciona igual detrás de Caddy o nginx sin reglas por dominio.
- **Los enlaces salen por un dominio sólo si RESPONDE**: verificado no
  alcanza (en nginx cada dominio se agrega a mano). `baseUrlFor` prueba
  `https://dominio/api/v1/public/boot` y exige que conteste esa misma empresa
  (caché en Redis 10 min / 2 min); si no, cae al siguiente: portal → equipo →
  plataforma. Un enlace a un host muerto deja al cliente afuera.
- **Pedir un enlace desde el dominio de una empresa** sólo reparte el de esa
  empresa (antes, uno por cada empresa donde el email tuviera acceso).

**Servidor.** Dos caminos documentados en `docs/runbook-custom-domains.md`:
Caddy con `on_demand_tls` gateado por el `ask` (cero pasos por empresa) o
alias por panel en ServerAvatar. La auto-actualización no toca el proxy.

**Addendum v0.1.246 — se elige ServerAvatar (alias a mano) mientras haya pocas
empresas con dominio.** Con ~10 clientes, un paso manual por dominio es más
barato que mantener Caddy por consola; Caddy queda para cuando la cantidad lo
justifique. Para que el paso manual no dependa de la memoria del operador:
- **Aviso por correo** a cada `PLATFORM_SUPERADMINS` cuando una empresa
  VERIFICA un dominio («Dominio para habilitar») y cuando quita uno ya activo
  («Dominio para quitar del servidor»), con los pasos de ServerAvatar y el
  enlace a la consola. Correo de cuenta (sin tenant, sin cuota), best-effort:
  si falla no rompe la verificación.
- **Plataforma → Dominios** (`GET /platform/domains`, superadmin con
  contraseña): para habilitar (verificados que todavía no responden), para
  quitar del servidor, funcionando y esperando verificación, cada uno con el
  estado del DNS y si responde; «Comprobar» re-prueba en vivo sin la caché.
- **Lista de retirados** (`platform:domains:retired` en Redis): un alias que
  queda en el servidor sin DNS hace fallar la renovación del certificado
  COMPARTIDO para todos, así que se recuerda hasta que el operador marca «Ya
  lo saqué». Si la empresa lo vuelve a verificar, sale solo de la lista.

### ADR-S29 — El correo de la empresa por su cuenta de Google o Microsoft (v0.1.249)

**Contexto.** Una empresa tenía dos formas de mandar sus correos
(automatizaciones, enlaces del portal, avisos): el correo de la plataforma (con
la cuota del plan, ADR-S18) o su propio SMTP (ADR-S11). Para quien usa Google
Workspace o Microsoft 365, el SMTP es la parte más difícil de la
configuración: Google exige contraseñas de aplicación que muchos admins
bloquean, y Microsoft ya retiró el SMTP con usuario y contraseña. Esas
empresas ya conectan Gmail u Outlook en Integraciones (ADR-S22) con permisos
de envío.

**Decisión.**
- **Tercera forma de envío**: la empresa elige una conexión de Gmail u Outlook
  (`tenants.settings.mail_account = { connection_id }`) y el `MailService` la
  usa **primero**, antes del SMTP propio y de la plataforma. Una sola forma
  activa: guardar un SMTP borra la elección. Sólo correos de la EMPRESA: los de
  cuenta (verificación, recuperación, invitaciones) siguen por la plataforma.
- **Por la API, no por SMTP con OAuth**: Gmail API (`users.messages.send` con el
  mensaje RFC 2822 armado acá, `multipart/alternative` con texto de respaldo) y
  Microsoft Graph (`/me/sendMail`, guardando en Enviados). El SMTP de Gmail con
  OAuth pide `https://mail.google.com/`, un permiso **restringido** que obliga a
  la auditoría CASA; `gmail.send` y `Mail.Send` son los que la conexión ya
  tiene. La petición la arma una función PURA (`mail-account-request.ts`).
- **El remitente es la cuenta conectada.** Un `from` distinto que pida una
  automatización pasa a `Reply-To`: Gmail lo reescribiría en silencio y Graph lo
  rechaza (`ErrorSendAsDenied`), así se comporta igual en los dos.
- **Falla ruidosa, nunca cambia de vía en silencio** (lección de v0.1.150): una
  conexión borrada, sin autorizar o con el acceso revocado hace FALLAR el envío
  con el motivo; el límite del proveedor es irrecuperable para la cola (Google y
  Microsoft bloquean hasta 24 h). La conexión elegida no se puede borrar ni
  desconectar (409) hasta elegir otra forma de envío, y tiene que ser del EQUIPO
  (una privada dejaría el correo de la empresa en manos de una conexión que los
  demás admins no ven).
- **Los límites a la vista, antes de elegir.** `MAIL_ACCOUNT_LIMITS` (shared)
  por tipo de cuenta, deducido de la dirección: Gmail personal ~500/día, Google
  Workspace 2.000/día, Outlook.com hasta 5.000/día (menos en cuentas nuevas),
  Microsoft 365 10.000 destinatarios/día y 30 por minuto. Se muestran con qué
  pasa si se pasan y las condiciones (remitente fijo, quedan en Enviados, no es
  para campañas, conviene una casilla compartida). Un contador de destinatarios
  por día en Redis (`mailacct:{tenant}:{día UTC}`) muestra "hoy van N de ~M" —
  aproximado y así se dice: el proveedor suma lo que la persona manda a mano.
- **Sin cuota de la plataforma**, igual que el SMTP propio (ADR-S18): no pasa
  por nuestra infraestructura. `own_smtp` del resumen de facturación pasa a
  significar "correo propio" (SMTP o cuenta).

**Alternativas descartadas.** SMTP con XOAUTH2 (permiso restringido + CASA);
dejar elegir cualquier remitente (Graph lo rechaza y Gmail lo cambia sin avisar);
cortar el envío cuando nuestro contador llega al límite (no vemos lo que la
persona manda a mano: el proveedor decide y nosotros mostramos su error).

---

### ADR-S30 — Cobro de planes por período pagado + renovación automática (v0.1.250)

**Contexto.** Hasta acá un pago aprobado dejaba a la empresa `active` SIN fecha:
pagaba una vez y quedaba activa para siempre. Además un pago pendiente (un PSE
en proceso, un pago en efectivo todavía no hecho) la pasaba a `past_due`, o sea
a solo-lectura, aunque tuviera meses pagados; y una empresa ya en solo-lectura
no podía pagar porque el `TenantGuard` le rechazaba el checkout. Las
credenciales de Mercado Pago sólo vivían en el `.env`.

**Decisión.**
- **Período pagado**: `tenants.paid_until`. Cada pago aprobado lo EXTIENDE desde
  donde termina (si todavía no venció) o desde hoy (si ya venció):
  `extendPaidUntil` en shared, con meses recortados al último día. Vencido el
  período + `BILLING_GRACE_DAYS` (5) → solo-lectura por `isEffectivelyReadOnly`
  (la misma función del guard, el resumen y la consola). `subscription_ends_at`
  sigue siendo el corte MANUAL del operador, exacto y sin gracia.
- **Dos formas de pagar**: N meses de una vez (1/3/6/12; Checkout Pro de Mercado
  Pago o PayPal) o **renovación automática** con tarjeta (suscripción
  `preapproval` de Mercado Pago, mensual, que arranca cuando vence lo ya pagado).
  Una renovación viva a la vez; una nueva autorizada cancela a la anterior.
- **Registro de pagos** `billing_payments` (RLS, único por proveedor + id del
  COBRO): es lo que hace idempotente el aviso. El cobro de una cuota llega por
  dos avisos (`payment` y `subscription_authorized_payment`) con el mismo id de
  pago → una fila, un mes. Pendiente/rechazado se registran sin tocar la empresa;
  un aviso viejo no deshace uno aprobado; un reembolso resta los meses. La
  empresa se bloquea (`FOR UPDATE`) al aplicar.
- **Avisos verificados y releídos**: firma `x-signature` (id en minúsculas, la
  parte que no viene se omite del manifest) y después se vuelve a leer el
  recurso con nuestro token. La referencia del período lleva el monto: un pago
  por menos se registra como rechazado. Un error al releer se relanza (500) para
  que el proveedor reintente.
- **Pagar en solo-lectura**: `@AllowReadOnly()` (metadata leída por el
  `TenantGuard`) en checkout y cancelar renovación.
- **Credenciales en la consola**: Plataforma → Cobros (Redis `platform:payments`,
  cifradas con `SECRETS_KEY`, viajan en el snapshot), con el `.env` de respaldo.
- **Avisos de vencimiento** por correo a los admins (vía de la plataforma) 3 días
  antes, al vencer y al cortar; una vez por período (Redis `SET NX`).
- **Sin comisión de plataforma** y Wompi sólo como conector de las empresas
  (decisiones del usuario; los conectores de cobro de las empresas son otra
  pieza).

**Alternativas descartadas.** Planes de suscripción (`preapproval_plan`) en
Mercado Pago (un plan por precio duplicaría la tabla `plans` en el proveedor;
el `preapproval` sin plan toma el monto del momento); dejar `past_due` al primer
rechazo (Mercado Pago reintenta la tarjeta durante la gracia); cambiar el
estado en el retorno del navegador (falsificable).

**Addendum v0.1.379 — la simulación y cómo comprobar la clave.** La
«Simular notificación» del panel de Mercado Pago llega FIRMADA con la clave
real y un id que no existe (12345): un 404 al releer el recurso ya no es una
falla (200 sin hacer nada); red, 5xx y clave rechazada siguen respondiendo 500
para que Mercado Pago reintente. Un aviso con firma mala también se contesta
200 —si no, Mercado Pago lo reintenta sin fin—, así que el panel del proveedor
no prueba la clave: la pasarela anota el último aviso (tipo, id, firma
`ok|bad|no_secret`, resultado `read|unrelated|not_found|error`) en Redis
`billing:mp:last_hook` —fuera de `platform:`, no viaja en el snapshot— y
Plataforma → Cobros lo muestra como «Último aviso recibido».

**Addendum v0.1.382 — revisión de respaldo.** Los avisos son el camino rápido
pero pueden no llegar nunca (servidor apagado o actualizándose, URL cambiada,
falta la clave secreta y se rechazan todos, Mercado Pago dejó de reintentar), y
la renovación automática con tarjeta sólo entraba por el aviso. Ahora
`PaymentsReconcileService` le pregunta a cada pasarela, cada cierto tiempo, qué
cambió, mediante un método opcional `reconcile(input)` de `PaymentGateway`:
- **Mercado Pago**: búsqueda de pagos por fecha de actualización (`range=
  date_last_updated`, hasta 5 páginas de 100) desde la última revisión buena
  menos 2 h (nunca más de 30 días; a mano, 7 días); las órdenes de período que
  la app abrió y no aparecieron (se recuerdan en `billing:open_checkouts`, un
  zset de 7 días) se buscan por su referencia; cada renovación viva
  (`pending|authorized|paused`) se relee con sus cuotas (`/authorized_payments
  /search`, con el respaldo sin paginar).
- **PayPal**: no tiene búsqueda de órdenes, así que se leen las abiertas
  recordadas; una APROBADA se captura (SEC-29) y una COMPLETADA se aplica.
- Lo encontrado se aplica con el MISMO `applyDetailed` de los avisos: el único
  `(provider, external_id)` de `billing_payments` hace que nada se aplique dos
  veces y `applySubscription` no reescribe una renovación que no cambió (estado,
  próximo cobro y monto iguales). Primero las renovaciones (una cuota busca su
  empresa por la renovación).
- **Una a la vez**: candado `billing:reconcile:lock` (`SET NX EX 900`) que se
  suelta siempre; el reloj (`reconcile` en la cola de recordatorios, cada 5 min)
  corre sólo si pasó el intervalo; «Revisar ahora» (`POST /platform/payments/
  reconcile`) la lanza en segundo plano y la consola pregunta hasta que termina.
- **Frecuencia** en `platform:payments.reconcile_interval_minutes`
  (15/30/60/180/360/720/1440, 0 = sólo los avisos; 60 por defecto; viaja en el
  snapshot). La última revisión (`billing:reconcile:last`) y su punto de partida
  (`billing:reconcile:last_ok_at`) no: son estado de este servidor. Una revisión
  con errores no adelanta el punto de partida.

Descartado: reemplazar los avisos por la revisión (con 15 min de demora, el
pago de un cliente no se acreditaría en el momento) y guardar un historial de
revisiones en la base (la tarjeta sólo necesita la última; los pagos aplicados
ya quedan en el registro de pagos).

### ADR-S31 — Cobros de las empresas con Mercado Pago y Wompi (v0.1.251)

**Contexto.** Las empresas que usan la app para facturar (cartera, cuotas,
pedidos) le cobraban al cliente por fuera y marcaban «pagado» a mano. Pidieron
crear el link de pago desde el registro o una automatización y saber solo quién
ya pagó. Distinto de ADR-S30 (el operador cobrándole el plan a la empresa): acá
la plata va a la cuenta de **cada empresa**, sin comisión de la plataforma.

**Decisión.**
- **Dos integraciones por clave** en la galería (ADR-S22), categoría «Cobros y
  pagos»: Mercado Pago (Access Token) y Wompi (llave pública + privada +
  secreto de eventos). La credencial se **verifica antes de guardarse**
  (`/users/me` / `/merchants/{pub}`; las llaves de Wompi tienen que ser del
  MISMO ambiente) y queda cifrada. Un integración por clave ahora puede tener
  un **segundo secreto** (`secret_slot: 'signing_secret'`).
- **Link de pago = fila de `payment_links`** (RLS) atada a un registro: Checkout
  Pro (`/checkout/preferences`, referencia propia `ib_…` en
  `external_reference`) o Payment Link de Wompi (un solo uso, COP, mínimo
  $1.500). Lo crean el botón «Cobrar» de la ficha y la acción «Crear link de
  pago» de una automatización — el MISMO `createLinkInTx` — y la acción deja
  `{{pago.link}}` para la acción siguiente (WhatsApp, correo).
- **El estado nunca se le cree al aviso**: `POST /public/collections/:token`
  (tabla `collection_hooks` sin RLS, token por conexión) sólo toma el id del
  pago y lo **relee del proveedor con la credencial de la empresa**; Wompi
  además firma (SHA-256 de las propiedades + timestamp + secreto, comparado en
  tiempo constante). El pago se aplica sólo al link de ESA conexión. Mercado
  Pago recibe la URL por link (`notification_url`); en Wompi se pega una vez.
- **Reglas de estado** (`nextLinkState`, puro): un aprobado gana; un link
  pagado no se «despaga» con un intento rechazado de otro pago; el reembolso de
  ESE pago sí lo cambia; aprobado por otro monto o moneda → «Monto distinto».
  «Verificar» busca los pagos del link cuando el aviso no llegó; los pendientes
  con vencimiento pasan a «Vencido» (barrido cada 15 min, idempotente).
- **Columnas de cobro** (opt-in, «Agregar columnas»): link, estado (select con
  valores estables), fecha, monto y medio — `settings.collections.fields`. Cada
  cambio pasa por el validador del campo y deja actividad; dispara
  `record_updated` y, al quedar pagado, el disparador nuevo **«Cuando se recibe
  un pago»** (`payment_received`, con `{{pago.*}}`); en solo-lectura no corre.
- «Probar ahora» de la acción NO crea un link (sería un cobro real): muestra lo
  que se crearía.

**Alternativas descartadas.** Confiar en el cuerpo del aviso (falsificable);
una URL de avisos global (hay que saber de qué empresa es antes de leer nada);
cobrar con credenciales de la plataforma y repartir (comisión, regulación y
responsabilidad que el usuario no quiere); suscripciones recurrentes de las
empresas a sus clientes (otra pieza: hoy se arma con una recurrencia + la
acción «Crear link de pago»).

**Addendum v0.1.365 — los cobros se ven.** Reporte del usuario: un botón que
corría «Crear link de pago» creaba el link y no se veía en ningún lado. Causas:
las columnas eran opt-in detrás de un botón escondido, la ficha diseñada o
automática no tenía el panel «Cobros» y la acción no dejaba el link en
`{{respuestas.<nombre>.url}}`. Decisiones:
- **Elegir columnas, no sólo crearlas** (`PUT /lists/:l/collections/fields`,
  `setCollectionFieldsSchema`): por dato, una columna existente de un tipo que
  sirva (`COLLECTION_FIELD_TYPES`), `'create'` o `null`; una columna no guarda
  dos datos; un select elegido como estado recibe las opciones del pago que le
  falten. `suggestCollectionFields` (shared, puro) propone por nombre las que la
  lista ya tiene («Link de pago»). Mapear la fecha de pago a una columna que ya
  dispara una automatización (una renovación) es válido y se dispara sola; en
  una columna de sólo fecha se escribe el día de la **zona de la empresa**.
- El editor (`CollectionFieldsEditor`) vive en la ficha («Elegir columnas» /
  «Columnas») y dentro de la acción «Crear link de pago» («Dónde queda el link»).
- La ficha diseñada sin el bloque «Cobros» lo muestra al final de la primera
  pestaña (como subtareas y aprobaciones).
- La acción guarda el link como respuesta con nombre (`body.url`) y
  `{{respuestas.x.campo}}` equivale a `{{respuestas.x.body.campo}}`; su log dice
  en qué columna quedó o que no quedó en ninguna; una variable que queda vacía en
  «Actualizar un campo» se nombra en el log.
- El estado de un botón (`press-status`) trae `payment_links` de la corrida y el
  aviso muestra «Link de pago listo» con «Copiar link».
- Asistente/MCP: `propose_configure_payment_columns` (`manage_fields`) elige las
  columnas por slug / `"create"` / null y aplica con el mismo `setFields`.


**Addendum v0.1.372 — PayPal como tercer proveedor de cobros.** Para cobrar en
dólares (clientes del exterior, servicios en USD) cada empresa conecta SU app de
PayPal (Client ID + Secret, cifrados). Decisiones:
- **Conectar sin elegir el ambiente**: la credencial se prueba con un token en
  producción y, si no, en prueba (sandbox); se guarda el que respondió
  (`fields.env`) y la conexión dice «Prueba (sandbox)» cuando es de prueba.
- **El link es de la app, no de PayPal** (`/api/v1/public/pay/<referencia>`):
  una orden de PayPal sin aprobar vence, así que el link no puede ser el de la
  orden. Cada visita reusa la orden de la última hora (candado por link) o crea
  otra (`payment_links.provider_orders`, las 10 más nuevas, migración 0105) y
  redirige a PayPal con la marca de la empresa, sin envío y «Pagar ahora».
- **Aprobar no es pagar** (`intent: CAPTURE`): la app CAPTURA la orden al volver
  el cliente, al llegar el aviso o con «Verificar» — idempotente con
  `PayPal-Request-Id`; `ORDER_ALREADY_CAPTURED` se resuelve releyendo la orden y
  `INSTRUMENT_DECLINED` deja el link «Rechazado» con «Volver a intentar». La
  orden tiene que traer la referencia del link (`custom_id`): una orden ajena no
  se aplica.
- **Páginas propias** para lo que no es PayPal (pagado, ya pagado, vencido,
  anulado, cancelaste, en revisión, confirmando, PayPal no respondió): servidas
  por el API, sin scripts, todo escapado, con el nombre de la EMPRESA y nunca el
  de la plataforma; `return_url` opcional (https) para volver a un formulario.
- **Avisos**: con `APP_BASE_URL` en https la app registra sola el webhook en la
  cuenta de la empresa (órdenes aprobadas/completadas y capturas
  completadas/negadas/reembolsadas) y lo borra al eliminar la conexión; si no
  puede (http, permisos), la página de Cobros da la URL para pegarla. Del aviso
  sólo se toma el id: la orden o la captura se relee con la credencial de la
  empresa (un reembolso llega por la captura y se aplica a su orden).
- **Monedas**: PayPal no cobra en pesos colombianos. `collectionCurrencyError`
  (shared) lo rechaza en la ficha, la acción, el formulario (400
  `form_payment_currency`) y el portal (no ofrece pagar); el panel de la ficha
  propone USD y no arrastra un monto que estaba en pesos.
- Suscripciones con PayPal: v0.1.373 (este addendum sólo cubre links).


### ADR-S32 — Sin índices físicos por campo (v0.1.257)

**Contexto.** `is_indexed` (PERF-01) creaba 1-2 índices por expresión por campo
sobre `records`, la tabla que comparten todas las empresas. Las tiendas
WooCommerce marcaban varios por defecto (ID, SKU, número de pedido, email), así
que la cantidad crecía sola con cada tienda conectada.

**Medición (auditoría de pendientes, v0.1.257).** El planificador de Postgres
evalúa CADA índice de la tabla en CADA consulta, de cualquier empresa: con 890
índices por campo, planificar una consulta del listado tardaba **~70 ms**; sin
ellos, **0,6 ms**. Y no aceleraban lo que prometían: en una lista de 100k
registros un filtro por igualdad tardaba 33-34 ms con o sin el índice (el
planificador ni lo elegía, porque el índice `(tenant_id, list_id, id)` ya acota
el recorrido a la lista), y un filtro poco selectivo, 20 ms. El benchmark §13
sin índices por campo: GET con 2 filtros sobre 100k p95 **10,6 ms** (presupuesto
100), PATCH p95 **14 ms** (presupuesto 60).

**Decisión.** No se crean índices por campo. La migración 0064 borra los
existentes (`imcrm_ix_*`). `fields.is_indexed` queda como dato sin efecto (no se
rompe el API, el MCP ni las plantillas guardadas); la interfaz ya no lo muestra,
el tope de 8 por lista (v0.1.115) desaparece y los packs de WooCommerce dejan de
marcarlo. Decidido con el usuario.

**Alternativas descartadas.** Un tope global de índices (el costo vuelve a
crecer hasta el tope y una empresa consume el de las demás); frenar sólo los de
WooCommerce (arregla el origen más grande, no el problema); un índice trigram
global sobre todos los valores para el buscador (medido: una búsqueda específica
bajaba de 178 a 112 ms, pero un término presente en todos los registros subía de
127 a **483 ms** — el escaneo en paralelo de la lista es más rápido que el mapa
de bits del índice); particionar `records` por lista (cambio enorme para un
problema que se resuelve sin índices). Si alguna empresa llega a listas de
millones de registros, la respuesta es particionar, no volver a los índices por
campo.

### ADR-S33 — Zona horaria por empresa (v0.1.263)

**Contexto.** Un cliente en Colombia programó una automatización «todos los
días a las 8» y salió a las 3 de la mañana. No existía una zona horaria por
empresa: el editor guardaba la del navegador de quien la armaba, pero lo que
se creaba por el asistente, el MCP, la API o una plantilla quedaba SIN zona, y
el scheduler de BullMQ corría eso en UTC (8:00 UTC = 3:00 en Bogotá). Lo mismo
pasaba, más callado, con las fechas sin hora: un vencimiento «hoy» o una
recurrencia se evaluaban contra la medianoche de Greenwich, y «hoy» / «esta
semana» de filtros y tableros cambiaban de día a las 19:00 en Colombia.

**Decisión.** Cada empresa tiene UNA zona IANA en
`tenants.settings.format.timezone` (viaja con el formato regional, sin
migración; validada contra `Intl` y contra `pg_timezone_names` porque el SQL usa
`AT TIME ZONE`). La zona se RESUELVE en tiempo de ejecución, nunca se copia:
propia del horario → la de la empresa → UTC (`scheduleTimeZone` en shared).
Así los horarios guardados sin zona pasan a la de la empresa sin migrar datos,
y cambiar la zona de la empresa re-registra los schedulers de BullMQ de sus
automatizaciones (`TenantTimeZones.onChange`). La misma zona manda en: el
escaneo de `due_date_reached` y el tick de recurrencias (las fechas sin hora se
comparan contra la medianoche LOCAL), los rangos relativos del QueryBuilder
(`QueryClock`), los buckets temporales y deltas de los tableros, el merge tag
`{{date.today}}` y el «hoy» del asistente/MCP. Al entrar, un admin de una
empresa sin zona la ve propuesta desde su navegador (una vez por empresa); el
editor de automatizaciones muestra la zona efectiva y avisa si corre en UTC.

**Alternativas descartadas.** Guardar la zona en cada horario al crearlo (los
ya creados sin zona seguirían rotos, y cambiar la zona de la empresa obligaría
a reescribirlos todos); zona por usuario (dos personas de la misma empresa
verían «hoy» distinto en el mismo tablero, y una automatización no tiene
usuario); seguir en UTC y convertir sólo en la interfaz (el error real es del
servidor, que es el que dispara).

*v0.1.467*: el horario laboral de la empresa (ADR-S47, addendum v0.1.467) no
tiene zona propia: usa ésta. Cambiarla recalcula las esperas «hasta un día
laborable» / «hasta el horario laboral» que están en curso.

---

**Addendum v0.1.469 — cualquier cantidad de días en las fechas
relativas.** `between_relative` acepta, además de los presets, `{days: N,
dir}` con N de 1 a 3650: `next` (de hoy a hoy+N−1), `last` (de hoy−N+1 a
hoy), `before` (antes de hoy−N; el día límite no cuenta) y `after` (después
de hoy+N), más el rango personalizado `{from, to}`. Lo resuelve una sola
función de shared (`relativeRangeFor`) con el reloj y la zona de la empresa,
y la usan el QueryBuilder (tabla, vistas, listas públicas, filtros de
tableros, asistente), las condiciones de las automatizaciones, las reglas de
color y el filtro de ítems de los PDF. Un valor inválido responde 400 (o la
regla se quita con aviso en el PDF). Fuera: el período propio de cada widget
y el selector de período del tablero, que siguen con presets.

### ADR-S34 — Correos diseñados por bloques, compatibles con Gmail y Outlook (v0.1.265)

**Contexto.** La acción «Enviar email» de las automatizaciones era un cuadro de
texto con una casilla «Enviar como HTML». Para un correo con formato había que
escribir HTML a mano, y el HTML que se escribe "normal" (divs, flex, márgenes,
`<style>`) se rompe en Outlook de Windows (motor de Word) y Gmail descarta
parte de los estilos. La firma tampoco se veía: era un botón que pegaba el HTML
de la firma DENTRO del cuerpo (en modo texto salía con las etiquetas a la
vista) y el merge tag `{{signature}}` que prometía Ajustes nunca se resolvió.

**Decisión.** El cuerpo puede ser un DISEÑO por bloques
(`config.body_mode: 'design'` + `config.design`, schema `emailDesignSchema` en
shared): título, texto con formato (árbol ProseMirror, la misma whitelist que
la descripción del registro), botón, imagen, datos del registro, columnas,
separador, espacio, firma y HTML propio, más un tema (colores, tipografía del
sistema, ancho, esquinas). Se guarda el MODELO, nunca el HTML: el HTML lo arma
`renderEmailHtml` al enviar, y es la misma función que dibuja la vista previa
del editor (WYSIWYG por construcción). El renderizador usa sólo lo que funciona
en todos los clientes: tablas `role="presentation"`, estilos inline, ancho fijo
con condicional `<!--[if mso]>`, columnas híbridas (inline-block + tabla MSO,
se apilan solas en el celular), botones con `bgcolor` + padding en la celda,
imágenes con `width` en atributo, preheader oculto y la parte `text/plain`
(`renderEmailText`) del multipart. Todo lo que sale del diseño se escapa —
texto literal y valores de las variables— y las URLs se validan después de
resolver las variables. La FIRMA es una opción explícita de la acción
(`include_signature` + `signature_user_id`): la de una persona del EQUIPO
(un cliente del portal o una cuenta desactivada no firman), leída al enviar,
ubicable con el bloque «Firma» o al final; si no hay firma el correo sale igual
y el run lo dice. Las imágenes subidas usan una URL pública firmada de 5 años
(`POST /files/:id/public-url`, sólo PNG/JPG/GIF/WebP) con el dominio de la
plataforma: un correo se relee mucho después de enviado. «Enviarme una prueba»
(`POST /lists/:l/automations/test-email`) arma el correo con el MISMO
compositor del motor contra un registro real y lo manda SÓLO a la casilla de
quien prueba. Los modos texto y HTML de siempre siguen (las acciones viejas no
cambian: sin `body_mode`, `is_html` decide).

**v0.1.524 — escribir sobre el correo.** Un título, un texto o un botón se editan
en su lugar: el editor (TipTap) corre en la app y se monta en un nodo del iframe de
la vista previa, que sigue con `sandbox="allow-same-origin"`, sin `allow-scripts` y
con la misma CSP. El asunto y el texto de vista previa se editan ahí mismo y
comparten el «Deshacer» del diseño; al terminar viajan juntos
(`onApply(design, { subject, preheader })`). `tagLabel` sólo cambia cómo se ven las
variables en la vista previa: el HTML enviado es el mismo.

**Alternativas descartadas.** Guardar HTML generado por el editor (el diseño
quedaría congelado: cada mejora del renderizador sólo valdría para correos
nuevos, y editar sería re-parsear HTML); un editor de terceros tipo
Unlayer/GrapesJS (dependencia pesada, HTML propio que no controlamos y que no
conoce nuestras variables ni la firma); MJML en el servidor (otra toolchain y
otro lenguaje, cuando el subconjunto que necesitamos es chico y testeable a
mano); web fonts (no cargan en Outlook ni en Gmail).


**Addendum v0.1.270 — modo oscuro e imágenes fluidas.** (a) Las imágenes ya no
fijan el ancho de su tabla (`width="600"` hacía que el correo quedara más ancho
que la pantalla del teléfono, con scroll lateral): la tabla ocupa el 100% y la
imagen se achica con `width:100%;max-width:Wpx`, conservando el atributo
`width` para Outlook de Windows. (b) El tema gana `dark` (apagado por
defecto = lo de siempre, el correo se declara sólo-claro y cada programa decide).
Encendido: `color-scheme: light dark` y un bloque
`@media (prefers-color-scheme: dark)` (más los selectores `[data-ogsc]` /
`[data-ogsb]` de Outlook.com) que cambia SÓLO lo pintado con los colores del
tema, marcado con clases `ib-bg`/`ib-surface`/`ib-tx`/`ib-mu`/`ib-bd`; lo que
el autor coloreó a mano y las bandas de color conservan sus colores (texto claro
sobre una banda clara sería ilegible). Gmail no respeta `prefers-color-scheme`:
aplica su propio oscurecimiento — la vista previa del editor lo SIMULA
(inversión de los claros) cuando el tema no trae colores oscuros, y fuerza el
`@media` cuando sí los trae. Se descartó derivar los colores oscuros solos
(cada marca tiene su criterio y un acento oscuro sobre fondo oscuro se pierde).

---

### ADR-S35 — Documentos PDF desde los registros y las automatizaciones (v0.1.266)

**Contexto.** El usuario pidió generar documentos —cuentas de cobro, recibos,
proformas— con los datos de un registro, diseñarlos en un editor visual con
plantillas y mandarlos adjuntos por correo desde una automatización. La duda
era si eso saturaba la app (render pesado) o el disco (un PDF por envío).

**Decisión.** (a) **Modelo, no archivo**: una plantilla es un DISEÑO por bloques
(`document_templates`, por lista, RLS; schema `docDesignSchema` en shared):
encabezado (logo + datos de quien emite + título + número + fecha), título,
texto con formato, datos del registro, **tabla de ítems** (las filas son los
registros VINCULADOS por una relación, en cualquiera de los dos sentidos, con
el ACL de quien genera), **totales** (suma de una columna, un campo, porcentaje
de otra fila, suma con restas o texto; resultado disponible como
`{{totales.<id>}}`), imagen, separador, espacio, salto de página, firma y
columnas, más hoja (carta/A4/oficio, orientación, márgenes) y pie con
«Página x de y». El PDF se arma AL PEDIRLO con la MISMA función en la vista
previa del editor, el botón de la ficha y la automatización (WYSIWYG por
construcción). (b) **Render liviano en el proceso**: pdfmake (JS puro, fuentes
Roboto embebidas, sin red ni disco: `setUrlAccessPolicy`/`setLocalAccessPolicy`
cerrados, imágenes sólo PNG/JPG como data URL, validadas por magic bytes y
≤3 MB) — una cuenta de cobro pesa ~30 KB y tarda 100-450 ms. Se descartó
Chromium/Puppeteer (cientos de MB de RAM por instancia, otro proceso que
cuidar). Tope de 8 MB por PDF. (c) **El disco sólo se usa si se pide**: por
defecto el PDF se genera, se usa (descarga o adjunto) y se descarta; guardarlo
es explícito («Guardar en» un campo Archivo), cuenta contra `max_storage_mb` y
deja `{{pdf.link}}` (URL firmada absoluta de 30 días) para mandarlo por
WhatsApp. (d) **Variables legibles**: en un documento `{{campo}}` sale como se
lee en la ficha (montos con los separadores de la empresa, fechas en su
formato, etiquetas de opciones); `|value` da el crudo; `|letras`/`|pesos`
(«un millón de pesos», «con 50/100») y `|larga` («8 de octubre de 2026») son
modificadores nuevos que también valen en correos y webhooks. (e) **Adjuntos
de correo** (`MailMessage.attachments`, base64, hasta 5 y 15 MB): SMTP por
nodemailer, Gmail como `multipart/mixed` y Graph como `fileAttachment` — Graph
tiene un tope de 3 MB por pedido simple y se rechaza con el motivo en vez de
truncar. (f) En una automatización, la acción «Generar un PDF» corre DENTRO
del tx del run (ve lo que escribieron las acciones anteriores) y el correo
reusa el PDF ya generado de la misma plantilla. Borrar una plantilla que usa
una automatización se rechaza con la lista (409). La plantilla viaja en la
migración de empresa (ADR-S23) con sus ids re-mapeados.

**Alternativas descartadas.** Chromium headless con HTML→PDF (pesado; además
el HTML del editor de correos no sirve para papel: paginar, repetir cabeceras
de tabla y el pie de página son problemas propios); guardar cada PDF generado
(el disco crece con cada envío sin que nadie lo pidiera); reusar el diseño de
correos tal cual (los bloques de papel —ítems, totales, salto de página, firma—
no tienen sentido en un correo, y los del correo —botón, preheader— no en
papel). **No es factura electrónica**: una factura DIAN exige XML UBL firmado
y validación previa; el documento lo dice y la plantilla trae la nota de no
responsable de IVA.

**Fase 2 (v0.1.267) — consecutivo, QR y portal.** (g) **Numeración por
plantilla** (`design.numbering`: prefijo, dígitos, desde qué número, campo de
texto opcional donde guardarlo): un número por (plantilla, registro) en
`document_numbers` (migración 0068, RLS, únicos por registro y por número). Se
EMITE la primera vez que el documento se genera de verdad (ficha, automatización
o portal) bloqueando la fila de la plantilla (`SELECT … FOR UPDATE` sobre
`next_number`) y se REUSA después: regenerar no gasta otro. La vista previa sólo
mira el próximo. Como la emisión va en la transacción del que genera, si ésta
revierte el número queda libre: no hay huecos por fallas. El texto ya formateado
(«CC-0042») se guarda al emitir, así cambiar el prefijo no renumera lo emitido.
Se usa con `{{documento.numero}}` (y `{{pdf.numero}}` en las acciones que siguen
a «Generar un PDF»); guardado en un campo, el mismo PDF que lo emite ya lo
muestra y una acción posterior no lo pisa. (h) **Bloque QR** nativo de pdfmake
(vectorial, sin dependencias), con variables — el link de pago, la web, el
número —; configurado pero vacío para un registro no se dibuja, sin configurar
se ve el hueco. (i) **Descarga desde el portal**: la plantilla marcada
«Disponible en el portal» aparece en «Tus documentos» del cliente
(`GET /portal/me/documents/:id`); el servidor sólo recibe el id de la plantilla
y arma SIEMPRE el registro del acceso del cliente — una plantilla no publicada,
de otra lista o de otra empresa da 404. Bajarlo emite el número igual que
generarlo desde la ficha. `document_numbers`, `next_number` y `portal_visible`
viajan en la migración de empresa.

**Addendum v0.1.290 (fase 3: cálculo, tabla editable y congelar).**
1. **Columnas calculadas declarativas**: el total de una línea no es una
   fórmula libre sino un árbol cerrado (col, const, add, sub, mul, div, pct,
   minus_pct) validado con Zod (5 niveles, 24 nodos) y evaluado por UNA función
   de shared, la misma para la vista previa, el PDF y los tests. Cada línea y
   cada fila de totales se redondean a la moneda antes de reusarse.
2. **Congelar en la misma transacción**: el número y el PDF congelado se
   escriben juntos; los bytes escritos antes se descartan si la transacción
   revierte, así nunca hay número sin PDF ni PDF suelto. FK RESTRICT protege el
   archivo.
3. **Anular, nunca reusar**: un índice único parcial (sin los anulados) deja un
   solo número activo por plantilla y registro; el anulado conserva su PDF.
4. **Tabla editable sin pedidos extra**: es una vista del bloque «Vinculados»
   que se alimenta del bundle de la ficha; la fila de totales la suma el
   servidor con el mismo alcance y ACL.

**Addendum v0.1.468 (tabla de ítems con filtro y estado de cuenta).**
1. **El filtro es un árbol de filtros por `field_id`** (`filter_tree` del
   bloque `items`), el mismo de las vistas: renombrar un campo no lo rompe y
   migrar una empresa lo re-apunta por la clave. Se compila en SQL con el
   QueryBuilder sobre el listado de vinculados (`RecordsService.list` con
   `related`), así respeta el ACL, el alcance y los campos ocultos de quien
   genera; nunca se filtra en memoria.
2. **Tolerante por regla**: `cleanDocItemsFilter` (shared) quita cada regla
   que ya no se puede aplicar (campo borrado u oculto, operador o valor que no
   sirve, opción que no existe) y deja un aviso; la misma función arma los
   avisos del editor y los del PDF. Si la consulta filtrada igual falla, corre
   en un savepoint y el documento sale con todos los ítems y un aviso. Un PDF
   nunca se rompe por un filtro.
3. **Los totales siguen al filtro**: `items_sum` suma sólo las filas que
   quedan, y una tabla filtrada vacía suma 0 (no «—»).
4. **«Estado de cuenta» y su filtro por defecto se deducen de las opciones**:
   el estado no es ninguna de las que suenan a pagada/anulada (sin tildes ni
   mayúsculas), o es alguna de las de pendiente, o el saldo es mayor que 0.
   La persona lo ve antes de crear y lo cambia en el editor.
5. **El asistente/MCP escribe el filtro por slug y con las opciones por
   etiqueta**; se guarda por id y se lee de vuelta por slug.

### ADR-S36 — Almacenamiento propio de cada empresa + enlace del PDF sin guardarlo (v0.1.268)

**Contexto.** El usuario preguntó cómo evitar que miles de PDF generados por
los clientes llenen el disco del servidor, y propuso que cada empresa pueda
guardar sus archivos en su propio Google Drive o almacenamiento S3-compatible
(Amazon S3, Backblaze, R2…) — y que eso NO cuente para el límite del plan.
Eligió hacer las dos cosas juntas: S3 primero, Drive después.

**Decisión.** (a) **El PDF no necesita archivo**: sin «Guardar en», la acción
«Generar un PDF» deja `{{pdf.link}}` como un enlace firmado de 30 días
(`/api/v1/public/documents/:plantilla/:registro?tenant&exp&sig`, HMAC con
`FILES_SIGNING_SECRET` y un scope propio `doc`, distinto del de archivos) que
ARMA el PDF al abrirlo — cero bytes en disco. Contrapartida aceptada: muestra
los datos del momento en que se abre (el número, una vez emitido, no cambia).
La ficha gana «Copiar enlace (30 días)» (exige poder ver el registro). Firma
alterada, vencido, otra empresa o un registro de otra lista: el mismo 404
opaco. (b) **Almacenamiento por empresa como integración**: «Almacenamiento
S3» es una app por clave de la galería (endpoint, región, bucket, clave de
acceso, carpeta, path-style) — una sola integración cubre AWS, Backblaze B2,
Cloudflare R2, Wasabi, DigitalOcean Spaces y MinIO. Conectar SUBE, LEE y
BORRA un archivo de prueba: una credencial que no sirve para guardar no se
guarda. La elección vive en `tenants.settings.storage = { connection_id }`
(mismo patrón que la cuenta de correo, ADR-S29) y sólo puede ser una conexión
del EQUIPO. (c) **Cada archivo recuerda dónde quedó**
(`attachments.storage_connection_id`, migración 0069, null = la plataforma):
cambiar de elección no rompe nada, lo viejo se sigue sirviendo desde donde
está. La mudanza es explícita y por tandas de 20 (leer → escribir en destino →
cambiar la fila de forma condicional → borrar el origen), en los dos sentidos;
volver al servidor respeta el espacio del plan. (d) **Fuera del plan**: el
cupo (`assertCanUpload`, el uso de Plan y uso y la consola) cuenta SÓLO lo
guardado en la plataforma. (e) **Descarga directa**: la URL propia firmada
(`/files/:id/signed`) sigue siendo la que viaja en la app, el portal y
`{{pdf.link}}`; para un archivo en el bucket responde 302 a un enlace
prefirmado de 15 minutos con el mismo tipo y disposición seguros de SEC-21 —
ni disco ni ancho de banda del servidor. Las lecturas internas (imágenes de un
PDF, exportar una empresa) leen por la conexión de cada fila. (f) **Nada se
pierde en silencio**: con un almacenamiento elegido que no responde, subir
FALLA con el motivo (503 `storage_unavailable`) en vez de caer al servidor y
comerse el cupo. La conexión elegida, o que todavía guarda archivos, no se
borra ni se desconecta (409), y con archivos no se le puede cambiar el bucket,
la dirección ni la carpeta (la clave sí se rota). Borrar una empresa NO toca
su bucket (son sus datos). Migrar una empresa trae los bytes al servidor de
destino y avisa que hay que volver a elegir el almacenamiento. (g) **SSRF**:
la dirección la escribe la empresa → https obligatorio, un literal IP privado
se rechaza y los nombres pasan por el `guardedLookup` del driver
(`STORAGE_ALLOW_PRIVATE_HOSTS=true` para un MinIO interno a propósito). (h)
Con un endpoint propio el SDK manda checksums sólo cuando la operación los
exige (`WHEN_REQUIRED`): desde la 3.729 los manda siempre y varios proveedores
compatibles los rechazan.

**Alternativas descartadas.** Subir directo del navegador al bucket con URLs
prefirmadas de PUT (cada proveedor exige configurar CORS en el bucket: un paso
más para el cliente y un error difícil de diagnosticar; los archivos de la app
son chicos y el servidor ya hace streaming); un solo bucket de la plataforma
con "carpetas por empresa" fuera del plan (lo paga el operador, que es justo lo
que se quería evitar); migrar automáticamente al elegir (miles de archivos en
una request: mejor explícito, por tandas y con progreso).

**Google Drive (v0.1.269).** Segundo proveedor, sobre la app de Google del
operador: integración `google_drive` con el permiso **`drive.file`** (NO
sensible: la app sólo ve los archivos que ella misma crea, nunca el resto del
Drive). Los archivos van a una carpeta «Imagina Base» que se busca o se crea la
primera vez y se recuerda en la conexión (`config.storage_folder_id`); si
alguien la borra desde el Drive, se crea de nuevo. Drive asigna su propio id,
así que la interfaz de storage ganó `writeKeyed` (el proveedor elige la clave:
`gdrive:<id>`) y en el Drive cada archivo se ve con su NOMBRE real. Drive no
tiene enlaces prefirmados: la descarga pasa por el servidor con el token de la
empresa (streaming, sin tocar el disco). Elegir un almacenamiento (Drive o S3)
sube, lee y borra un archivo de prueba antes de aceptarlo. Un Drive con
archivos no se re-autoriza con OTRA cuenta de Google (los archivos quedarían en
el Drive anterior). Errores de Google traducidos (token rechazado → reconectar;
Drive lleno; límite de pedidos). La guía de verificación de Google suma la
Drive API, la justificación de `drive.file` y el paso del video; la política
de privacidad sugerida lo menciona.

**Pendiente.** Retención opcional (borrar PDF guardados después de N días,
conservando número y datos).


### ADR-S37 — Estilo por bloque compartido por correos y PDF + tipografías incluidas (v0.1.272)

**Contexto.** El usuario pidió que el editor de correos tenga controles de
diseño "de verdad" —tamaño, margen y relleno, borde, grosor de letra, varias
tipografías, esquinas y sombras de los botones— en casi todos los bloques, y
que se revisara qué es compatible con los programas de correo y con el
generador de PDF.

**Decisión.** (a) **Una sola capa de estilo** (`design-style.ts` en shared,
`blockStyleSchema`) para los dos editores: tipografía (familia, tamaño, peso
400/600/700/800, itálica, interlineado, espaciado entre letras, mayúsculas),
margen arriba/abajo, relleno por lado, borde (grosor, tipo, color, lados),
esquinas y sombra, y en el correo si el fondo es banda o recuadro. Todo
OPCIONAL: un bloque sin `style` sale exactamente como antes. Lo propio de un
elemento va aparte (`elementStyleSchema`: el botón —relleno, ancho fijo,
borde, esquinas, sombra— y el marco de la imagen). Cada bloque suma lo que le
corresponde (espacio entre párrafos, tipo/largo de línea del separador,
colores y ancho de nombres de «Datos del registro», proporción/separación/
alineación y "no apilar" de las columnas, recuadro por columna) y el tema gana
fuente de títulos, tamaño base, interlineado, color de títulos y enlaces,
márgenes de la hoja, y borde/sombra de la hoja.
(b) **Lo que un medio no sabe dibujar no se ofrece** (`STYLE_SUPPORT`): el PDF
no tiene esquinas redondeadas ni sombras (pdfmake), así que su editor no las
muestra; lo que se ve distinto en algún programa de correo lleva su aviso
(`STYLE_CAVEATS`: Outlook de Windows dibuja esquinas rectas y no muestra
sombras; Outlook y el PDF sólo distinguen normal y negrita).
(c) **Correo compatible**: borde, fondo, relleno y esquinas en la CELDA
(`border-collapse:separate`, que Outlook respeta), el relleno del botón en la
celda (`mso-padding-alt`), interlineado en px con `mso-line-height-rule`, y
los títulos con tamaño propio ≥26 px se achican en el celular con una clase
generada. **Fuentes**: del sistema (se ven igual en todos lados) y **web**
(Google Fonts: Apple Mail, iPhone, Outlook de Mac, Samsung y Thunderbird las
cargan; Gmail y Outlook de Windows muestran la de respaldo). El `<link>` va
dentro de `<!--[if !mso]>` y Outlook de Windows recibe una regla que fuerza la
de respaldo por clase (`ib-wf-*`): sin eso cae a Times New Roman.
(d) **Tipografías incluidas en el repo** (`scripts/vendor-fonts.mjs` desde
`@fontsource/*`, licencias OFL/Apache): WOFF en `apps/api/assets/fonts` para
el PDF —fontkit NO abre WOFF2— y WOFF2 en `apps/web/public/email-fonts` para la
vista previa del editor, que reemplaza el `<link>` de Google por esas mismas
fuentes (`localizeGoogleFonts`) porque la CSP de la app no deja cargar fuentes
de otro dominio. En el PDF TODAS se embeben: las del sistema con su
equivalente libre de mismas medidas (Arial→Arimo, Times→Tinos,
Courier→Cousine, Georgia→Gelasio), así el texto ocupa lo mismo que en el
correo. El release copia `apps/api/assets` al bundle.
(e) **Interfaz** (`components/design/DesignStyleControls.tsx`): números
tipeables con su unidad (px en el correo, pt en el PDF; vacío = automático con
el valor por defecto como pista; ↑/↓ y Shift), selector de tipografía con cada
fuente escrita en sí misma, secciones plegables con "restablecer", relleno con
candado de 4 lados, y **copiar/pegar diseño** entre bloques (también entre el
correo y el PDF: es el mismo formato).

**Alternativas descartadas.** Fuentes web propias servidas desde nuestro
dominio en los correos (los programas de correo no las cargan sin CORS y
Gmail las ignora igual); un `<style>` con clases por bloque en vez de estilos
en línea (Gmail recorta `<style>` en varios casos y Outlook ignora la mitad);
ofrecer esquinas y sombras en el PDF dibujándolas con canvas (pdfmake no lo
soporta en tablas y el resultado no se imprime bien).

**Addendum v0.1.273 — UX de los editores (correo y PDF).** Con la capa de
estilo de arriba los paneles quedaron con controles repetidos (el «Tamaño»
Grande/Mediano/Chico del bloque y el tamaño numérico de «Tipografía»; el
«Espacio arriba y abajo» del bloque y los márgenes exactos; el color de fondo en
una sección y la banda/recuadro en otra). Regla desde acá: **cada ajuste
aparece una sola vez**. Los valores rápidos que viven en el bloque (`level`,
`size`, `padding`) se muestran como **atajo en la misma fila que el valor
exacto** del estilo; el atajo se marca sólo si no hay un exacto que lo pise, y
elegirlo **borra el exacto en el mismo cambio** (un solo paso de deshacer). Sin
migración: el modelo no cambia, sólo dónde se edita. El panel del bloque se
divide en **Contenido** y **Estilo** (pestaña recordada entre bloques; un
bloque que tiene sólo una de las dos no muestra pestañas), y el esquema del
documento pasa a una pestaña propia **Estructura** (antes vivía debajo de la
paleta de bloques y se confundía con ella). Las secciones del panel Estilo son
piezas componibles de `DesignStyleControls` (`TypographySection`,
`BackgroundSection`, `SpacingSection`, `BorderSection`, `ElementSection`) que
los dos inspectores ordenan según el bloque; los atajos del correo son
funciones puras con tests (`inspectorPresets.ts`). Descartado: un único panel
largo con todo abierto (era el problema) y fusionar el nivel del título con el
tamaño numérico en el modelo (rompería los diseños guardados y el `<h1>`/`<h2>`
que el correo necesita).

### ADR-S38 — Auditoría de dependencias de producción en cero, con excepciones explícitas (v0.1.274)

**Contexto.** Los releases de dependencias (v0.1.113, v0.1.202, v0.1.244)
cerraban avisos de a tandas, pero no había regla para el caso en que un aviso
NO tiene versión arreglada, ni para las herramientas de compilación que se
colaban en el árbol de producción (`tailwindcss-animate` estaba en
`dependencies` del front y arrastraba a Tailwind y sus dependencias).

**Decisión.** (a) `pnpm audit --prod` tiene que salir en 0 en cada release de
dependencias. (b) Lo que sólo corre al compilar o testear va en
`devDependencies` (los plugins de Tailwind, de PostCSS o de vite incluidos):
así el árbol de producción es lo que de verdad llega al servidor o al bundle.
(c) Un aviso sin versión arreglada se acepta SÓLO si se verificó en el código
que no es explotable en nuestro uso, y se declara por id en
`pnpm.auditConfig.ignoreGhsas` del `package.json` raíz — nunca ignorando
paquetes enteros ni severidades, así cualquier aviso NUEVO del mismo paquete
vuelve a saltar. Cada excepción se anota en `CONTINUIDAD.md` con el motivo y
la condición para sacarla. Primera excepción: `GHSA-hp3w-g68c-fv3c`
(`sprintf-js`, vía mssql→tedious): el DoS necesita controlar el string de
formato y tedious sólo lo llama con formatos literales.

**Alternativas descartadas.** Reemplazar `sprintf-js` por un shim propio con
un override de pnpm (habría que reimplementar los especificadores de formato
que usa tedious en sus mensajes y volcados de paquetes, para un riesgo que no
existe en nuestro uso); bajar a una versión de tedious sin `sprintf-js` (no
hay: todas lo usan).

**Addendum (v0.1.299) — Planillas de Excel sin librería de planillas.** Para
.xlsx no se usa ExcelJS (sin releases desde 2023, arrastra `uuid@8`, `tmp` y
`unzipper` con avisos y pesa ~1 MB en el navegador), ni SheetJS (el paquete de
npm está desactualizado y con avisos), ni write/read-excel-file (sin streaming
real, o con las duraciones leídas como fechas y sin topes). Lector y escritor
propios en `packages/shared/src/xlsx` sobre **fflate** (MIT, sin
dependencias): **exportar en el servidor** con un zip por streaming
(ZipDeflate), estilos y anchos precalculados y filas comprimidas a medida que
salen del listado; **importar en el navegador**, en un chunk a pedido —el
archivo nunca llega al servidor, que sólo recibe la hoja convertida al texto
del import con `source: 'xlsx'`—; y el lector rechaza DTD/entidades, infla por
tramos con tope por parte descomprimida sin confiar en los tamaños que declara
el zip, y pone topes de archivo, filas y columnas. Regla: un formato de archivo
nuevo se resuelve con código propio sobre una primitiva chica y auditada antes
que con una librería grande sin mantenimiento.

**Addendum (v0.1.308) — Dos excepciones más y un freno propio.** Avisos
publicados después de v0.1.299: `nodemailer` (10.0.13 → 10.2.1) y, por
override, `body-parser` ≥2.4.0 (DoS con bytes después de un cuerpo comprimido,
vía el SDK de MCP → express) y `fast-uri` ≥4.2.3 (cuatro avisos de esquemas y
hosts, vía el SDK de MCP → ajv). Dos excepciones nuevas, con el criterio (c):
(1) `GHSA-xcx6-jx8p-x3h5` (`@azure/msal-node` <7.1.0, vía mssql → tedious →
`@azure/identity`): afecta sólo al flujo `auth_code` (login interactivo de
Microsoft) y el conector SQL usa autenticación SQL con usuario y contraseña,
sin pasar nunca por `acquireTokenByCode`; la última `@azure/identity` exige
msal-node ^6 y forzar la 7 es un salto de versión mayor debajo de una librería
que no lo espera. Se saca cuando `@azure/identity` acepte la 7.1. (2)
`GHSA-mrhx-c7xc-m3w5` (`zod` <4.6.6): validar un array que falla en cada
elemento acumula un «issue» por elemento —medido: un cuerpo de 2 MB con un
millón de ceros ocupa ~300 MB y 1,5 s de CPU por request—. El arreglo de la
4.6.6 sólo corta los arrays CON `.max()` (medido también: sin tope, la 4.6.7
consume lo mismo que la 3) y pasar de Zod 3 a 4 toca ~100 archivos. Por eso
el vector se cierra en la entrada, sin depender de la versión: el hook de
higiene (`common/request-input.ts`) rechaza con 413 `too_many_items` todo
cuerpo con más de 100.000 elementos de array sumados a cualquier profundidad
(el import más grande son 10.000 filas, una descripción 5.000 nodos). La
excepción se saca con la migración a Zod 4, después de la fase 3. Regla nueva:
**cuando un parche no cubre nuestro uso, el freno va en la entrada y se mide
antes y después**.

**Addendum (v0.1.465) — Zod 4: la excepción de zod se va.** Se migró todo el
monorepo de Zod 3.25 a 4.6 (shared, API y front; ~90 archivos) y
`GHSA-mrhx-c7xc-m3w5` sale de `ignoreGhsas` (quedan sólo las dos de mssql). El
freno de 100.000 elementos de array por cuerpo de v0.1.308 se QUEDA: es la
defensa que no depende de la versión. Lo que cambia de comportamiento en Zod 4
y cómo se resolvió, para que nadie lo redescubra: (1) `.default(x)` ya no
pasa el valor por el esquema (devuelve una copia tal cual) — los ~325 defaults
de objetos y arreglos pasaron a `.prefault(x)`, que conserva lo de antes; los
de texto, número y booleano quedan con `.default`. (2) `z.record(V)` de un
argumento ya no existe → `z.record(z.string(), V)`; y un record con clave de
enum ahora exige TODAS las claves → `z.partialRecord` donde antes se aceptaba
una parte. (3) Un `.default()` dentro de un campo `.optional()` ahora SÍ se
aplica cuando falta. (4) `z.number().int()` rechaza enteros fuera del rango
seguro y `z.number()` rechaza `Infinity`. (5) Los mensajes por defecto
cambiaron («Invalid input: expected string, received undefined» en vez de
«Required»); la app no los mostraba traducidos antes tampoco. (6) El JSON
Schema de las herramientas de la IA, el MCP, los agentes y el OpenAPI sale de
`z.toJSONSchema` (se fue `zod-to-json-schema`), por un solo lugar
(`common/zod-json-schema.ts`) que mantiene `additionalProperties: false` en
los objetos comunes (la IA no inventa claves) y entrega el esquema de
ENTRADA (un campo con valor por defecto es opcional). (7) **En el navegador
Zod 4 prueba `new Function` para compilar validadores** y nuestra CSP no lo
permite: la prueba falla en silencio pero el navegador registra una violación
de la política. Se apaga con `z.config({ jitless: true })` en
`apps/web/app/lib/zodSetup.ts`, que es el PRIMER import de cada entrada (Zod
decide al ARMAR cada esquema, y los de shared se arman al cargar); las
pruebas de pantallas del CI ahora fallan con cualquier violación de CSP. En
el servidor la compilación sí se usa. **Costo y ganancia, medidos**: el
arranque del front pesa ~14 KB gzip más (login 262 → 276, app 811 → 824; el
presupuesto pasó a 285/830) porque Zod 4 arma cada esquema con todos sus
métodos y no se recorta; a cambio, en el servidor una automatización de 14
pasos se valida en 8 µs en vez de 537 y la query del listado en 3 en vez de
17. Las páginas públicas (formulario, widget, tienda) siguen sin cargar Zod.

**Addendum v0.1.469 — `.partial()` sin valores por defecto.** En Zod 4 un
campo con `.default()` / `.prefault()` dentro de `.partial()` se rellena
aunque no llegue (en Zod 3 quedaba afuera). Los servicios que mezclan el
pedido sobre lo guardado (`{...actual, ...pedido}`) devolvían así los demás
ajustes a su valor de fábrica: el SLA de la mesa de ayuda, la lista pública,
los informes (`blocks: []`), el plan de los clientes de una agencia, las
copias, las páginas legales y la ayuda de la plataforma. Regla nueva: un
esquema de PATCH se arma con `partialPatch(x.partial())`
(`packages/shared/src/schemas/common.ts`), que deja la semántica de Zod 3, y
`partial-patch.test.ts` recorre TODOS los esquemas exportados y falla si
alguno tiene un `optional(default)` u `optional(prefault)`. Pruebas de
integración por servicio que fallan sin el arreglo.

### ADR-S39 — Formularios públicos que crean registros (v0.1.275)

**Contexto.** El pedido más común de quien arma una base de datos de clientes,
solicitudes o inscripciones es "que la gente lo llene sola". Hasta acá había
dos caminos y ninguno servía a una persona normal: el webhook entrante
(v0.1.110, exige otro sistema que lo llame) o la lista pública (ADR-S14, sólo
lectura). Airtable, ClickUp, Notion y SmartSuite tienen formularios nativos.

**Decisión.**
1. **Un formulario es de UNA lista** (tabla `forms`, RLS) y guarda un modelo
   propio validado con Zod (`formConfigSchema` en shared): ítems ordenados
   (pregunta = campo de la lista por id, título de sección, texto) con
   etiqueta/ayuda/obligatorio/oculto/forma de mostrar y una **condición** de
   visibilidad sobre una pregunta ANTERIOR; más los ajustes (títulos, botón,
   gracias o redirección https, cierre por fecha o cupo, color, logo, prefill,
   dominios para insertar). Las preguntas apuntan a campos por ID, nunca por
   slug (regla de oro nº 1). Se preguntan los tipos que una persona de afuera
   puede contestar; personas del equipo, relaciones y calculados no.
2. **La página pública la sirve el API** (`/api/v1/public/f/:token`), no el
   SPA: el proxy fija `frame-ancestors 'self'` para la app y una
   actualización no puede cambiarlo, y un formulario se inserta en sitios
   ajenos. La página trae su propia CSP (script con nonce, `connect-src
   'self'`, `frame-ancestors` desde los dominios permitidos o `*`) y arma el
   DOM sólo con `textContent`/`createElement`. El **token** es la credencial
   (como las listas públicas): desconocido, despublicado o de una empresa
   archivada → el mismo 404 opaco; regenerarlo invalida el anterior.
3. **El servidor no le cree al navegador**: `collect()` toma SÓLO los valores
   de preguntas del formulario que deben verse según las condiciones (o las
   ocultas con prefill), revalida obligatorios y cada valor con
   `validateFieldValue`, y crea el registro con `RecordsService.create` (actor
   de sistema, mismas reglas, límite del plan, actividad, realtime). Errores
   por pregunta (400 `form_invalid`).
4. **Anti-abuso sin captchas de terceros**: campo trampa (se "acepta" en
   silencio y no se guarda nada), sello firmado con HMAC que exige ≥2,5 s
   entre cargar y enviar (y <24 h), límites en Redis por IP y por
   formulario, y archivos subidos atados al formulario con un token firmado
   de 6 h; los que nadie envió se borran solos.
5. **Cerrado** cuando la empresa está en solo-lectura (ADR-S09), pasó la
   fecha de cierre o se llenó el cupo: la página lo dice y el envío rebota.
   Las listas que llena una tienda (ADR-S24) no admiten formularios.
6. **Constructor WYSIWYG**: la vista previa ES la página pública
   (`/public/f/preview`), alimentada por `postMessage` con la misma función
   compartida (`buildPublicFormItems`) que usa el servidor — lo que se diseña
   es lo que se publica.
7. **Automatizaciones**: disparador `form_submitted` (opcionalmente un
   formulario puntual) con `{{formulario.nombre}}`. El asistente/MCP ve los
   formularios en `get_list_schema` y puede usar el disparador.
8. Los formularios viajan en la migración de empresa (con dirección NUEVA,
   avisado) y se borran con ella.

**Consecuencias.** Un formulario tapa casi todos los "que se inscriban solos"
sin integraciones. Queda fuera: varias páginas/pasos, lógica que salta
secciones, pagos dentro del formulario y editar una respuesta enviada.

**Addendum v0.1.355 — Formas de preguntar (formularios, entrega 2, primera
mitad).** Una pregunta sigue guardando en UN campo; lo nuevo es **cómo se
pregunta**, y la matriz, que junta varios campos en una tabla.

1. **`display` por tipo** (`formDisplaysFor`, shared): selección →
   lista/botones/tarjetas/desplegable/**lista con buscador**; varias opciones →
   también **ordenar**; número y calificación → **escala** o **deslizador**;
   porcentaje → deslizador o escala; moneda → deslizador; casilla → **Sí /
   No**; archivos → **firma**; texto y texto largo → **ordenar** (con
   opciones propias, `ranking_options`). `effectiveFormDisplay` devuelve
   `auto` ante una forma que el tipo no admite o un valor desconocido de una
   versión futura: nada se rompe al leer.
2. **Una sola fuente de verdad**: `buildPublicFormItems` arma lo que ve el
   visitante (rangos resueltos, etiquetas de los botones, opciones a ordenar,
   el «Otro», las filas de la matriz con lo que guarda cada columna) y es lo
   que recorre `collect()` en el servidor, así la página, la vista previa del
   constructor y la validación no pueden divergir. La agenda pide
   `basicDisplays: true` (sólo las formas de las opciones; sin matriz).
3. **El servidor no le cree al navegador**: la escala acepta sólo los valores
   de sus botones (`formScaleValues`, máximo 11) y el deslizador lo que queda
   dentro del rango, que nunca sale de lo que acepta el campo
   (`resolveFormRange`); «Sí / No» guarda `true/false` y «No» cuenta como
   respuesta en una obligatoria (`formAnswered`); ordenar exige una
   **permutación exacta** de las opciones (`rankingOrder`) y en un campo de
   texto se guarda legible («1. Precio · 2. Calidad», `formatRankingText`);
   la firma es un PNG que sube la página por el mismo `/files` sellado de los
   formularios y el campo sólo admite imágenes.
4. **«Otro»**: una opción del campo (`other_option`) + un campo de **texto**
   de la lista donde va lo escrito (`other_field_id`), que se guarda SÓLO si
   se eligió esa opción.
5. **Matriz** (`type: 'matrix'`): filas = campos (selección, varias opciones,
   calificación, número o porcentaje), columnas = respuestas; cada columna se
   resuelve por fila a lo que ese campo guarda (`matrixCellValue`: la opción
   por valor o etiqueta, o el número; si no encaja, esa casilla no se puede
   elegir y el constructor ofrece agregar la opción). Una matriz cuenta como
   pregunta para las páginas y una pregunta puede depender de una de sus filas
   (`formControllerOf`).
6. **Cada campo se pregunta una vez** (`sanitizeConfig`): como pregunta, como
   fila de una matriz o como destino de un «Otro», en ese orden de prioridad;
   el destino del «Otro» tiene que ser de texto y de la lista.
7. Migrar una empresa re-mapea `other_field_id` y las filas de la matriz (son
   `*_field_id`); el asistente/MCP ve las formas especiales en
   `get_list_schema` (`special_questions`).

Queda para la segunda mitad (v0.1.356+): reglas Y/O, saltar a una página,
varias pantallas finales, puntaje y cálculos, recordar respuestas, modo
conversacional y bienvenida.

**Addendum v0.1.356 — La lógica del formulario (entrega 2, segunda mitad,
primera parte).** El formulario deja de ser una lista fija: elige el camino de
cada persona y lo que ve al terminar.

1. **Condiciones con varias reglas** (`formShowIfSchema`): una condición es
   la de siempre (`{field_id, op, value}`) o un grupo `{match: 'all'|'any',
   rules[]}`. Una sola regla se guarda SUELTA (el editor y `sanitizeConfig` lo
   normalizan), así lo guardado antes se sigue leyendo igual y una agenda (que
   sólo admite una) aplana el grupo (`formConditionRules`). Vale en «Mostrar
   sólo si…», en los saltos y en las pantallas finales.
2. **Saltos entre páginas** (`settings.jumps`): `{from: 'start'|id del salto
   de página, when, to: id de página | 'end' | 'ending:<id>'}`. De cada página
   gana el PRIMER salto que se cumple; si ninguno, la siguiente. Sólo hacia
   adelante (un salto hacia atrás se descarta al guardar): el formulario no
   puede quedar dando vueltas.
3. **Un solo motor del camino** (`formFlow`, shared): recorre las páginas con
   las respuestas, salta las que no tienen nada visible y aplica los saltos.
   Lo usan la página pública (pasos, «Paso X de Y», cuándo aparece «Enviar»),
   la vista previa y `collect()` del servidor. **Lo de una página saltada no
   es alcanzable**: no se exige, no cuenta en otras condiciones y NO se guarda
   aunque el navegador lo mande (quien eligió «Empresa», escribió el NIT y
   volvió a «Persona» no deja el NIT en la lista).
4. **Pantallas finales** (`settings.endings`, tope 10; saltos, tope 40): título, mensaje,
   dirección https opcional y condición. Manda la que eligió un salto; si no,
   la primera cuya condición se cumple; si ninguna, el agradecimiento de
   siempre. Una pantalla sin condición sólo se usa por un salto. El servidor
   devuelve `ending_id` y su dirección; con confirmación por correo el id viaja
   en la respuesta pendiente (`form_pending_submissions.ending_id`, migración
   0099) y la página que confirma muestra esa pantalla.
5. **Recordar respuestas** (`{{nombre}}`, `{{nombre|si no respondió}}`): en
   preguntas, ayudas, títulos, textos, títulos de página, descripción,
   agradecimiento y pantallas finales. La respuesta se escribe como la lee una
   persona (`formAnswerText`: etiqueta de la opción, «Sí»/«No», números con el
   formato de la empresa). A la página sólo viaja el mapa `slug → clave` de los
   nombres que aparecen en algún texto Y que el formulario pregunta
   (`formRecallMap`): nada más de la lista se expone. Todo se pinta como texto
   (sin HTML); la página de confirmación lo resuelve en el servidor.
6. **Listas tolerantes**: `jumps` y `endings` se leen elemento por elemento
   (`tolerantArray`): un salto o una pantalla rota se descarta sin tirar el
   resto. Por eso el constructor NO deja guardar una pantalla final con la
   dirección a medio escribir (se perdería en silencio).
7. **Constructor**: pestaña **Lógica** (en la computadora, el mapa del
   recorrido a la izquierda y el editor a la derecha; en el celular, dentro de
   «Preguntas»), «Ver» una pantalla final en la vista previa, «Agregar una
   respuesta» debajo de cada texto y aviso de una regla sin valor. Quitar una
   página o una pregunta limpia la lógica que dependía de ella.
8. Migrar una empresa re-mapea las reglas de los grupos, saltos y pantallas
   (son `field_id`); el asistente/MCP ve en `get_list_schema` cuántos saltos y
   qué pantallas finales tiene cada formulario.

**Addendum v0.1.357 — puntaje y cálculos, una pregunta por pantalla y
bienvenida.**

1. **Cálculos** (`settings.calcs`, tope 5, lista tolerante): `{key, name,
   start, parts[], save_field_id}`. Cada parte es una pregunta (o fila de
   matriz) con **puntos por opción** (`points`: valor de la opción → número;
   varias opciones se suman; Sí/No y casilla son `true`/`false`; una escala,
   su número como texto) o, en una respuesta numérica, un **factor**
   (`multiplier`). Una respuesta cuenta sólo si su pregunta está en el camino
   y a la vista (la misma regla que para guardar).
2. **Un solo motor**: `formFlow(items, values, jumps, calcs)` hace los
   cálculos mientras recorre (un salto ve el puntaje que se lleva hasta su
   página) y devuelve `calcs`; `formEndingFor` los usa. Una regla sobre un
   cálculo es `{calc, op ∈ eq|neq|gt|lt, value}` (unión con la de una
   pregunta) y se evalúa contra `values['calc:'+key]`. **Sólo en saltos y
   pantallas finales**: en «Mostrar sólo si…» el servidor la quita (una
   pregunta no depende de un total que todavía se arma).
3. **El puntaje no se filtra antes de tiempo**: a la página viaja lo que vale
   cada respuesta (`meta.calcs[].parts`) SÓLO si la página lo necesita
   mientras se responde —un salto lo mira o un texto de las preguntas lo
   muestra (`formCalcIsLive`)—. Si no, `parts: null` y el resultado llega en
   la respuesta del envío (`SubmitFormResult.calcs`), que pinta la pantalla
   final. El servidor calcula siempre (no le cree al navegador).
4. `{{puntaje}}` usa el mismo recordar de v0.1.356: el mapa lleva
   `puntaje → 'calc:puntaje'`. Por eso el nombre de un cálculo no puede
   coincidir con el de un campo de la lista (se descarta al guardar). La
   página de confirmación por correo recalcula con lo guardado.
5. **Guardar el resultado** (`save_field_id`): sólo en un campo Número,
   Moneda o Porcentaje de la lista que el formulario NO pregunta (si no, se
   escribiría dos veces), uno por cálculo.
6. **Una pregunta por pantalla** (`settings.layout = 'conversational'`): la
   página parte cada página en pasos de una pregunta (títulos, textos e
   imágenes van con la pregunta que sigue); los saltos se siguen decidiendo
   por páginas. Elegir una opción, una calificación, una escala o Sí/No pasa
   sola a la siguiente (con el teclado, Enter); «Pregunta X de Y»; en la
   computadora el cursor queda en la respuesta (en el celular no, para no
   abrir el teclado).
7. **Bienvenida** (`settings.welcome`): título, mensaje, botón, imagen de la
   empresa (URL firmada, como las de las preguntas) y «Toma unos N minutos»
   (`formEstimateMinutes`). Sus textos pueden recordar lo que llega en la
   dirección.
8. Migrar una empresa re-mapea las partes y el campo donde se guarda
   (`field_id`, `save_field_id`) y la imagen de la bienvenida (`file_id`); el
   asistente/MCP ve cálculos, modo y bienvenida en `get_list_schema`.

**Addendum v0.1.358 — Estadísticas y guardar el avance.** Primera de las tres
versiones de la entrega 3 (medir, insertar, cobrar).

1. **Eventos, no filas.** Un formulario insertado en un sitio con muchas
   visitas no puede escribir en la base por cada visita (ADR-S95). La página
   manda lotes de hasta 12 eventos (`view` con origen y dispositivo, `start`,
   `step` con el paso al que llegó, `leave` con la última pregunta que tocó)
   por `sendBeacon`/`fetch keepalive` a `POST /public/forms/:token/events`
   (204, sin sello: un evento no crea nada). Cada evento es un conjunto de
   contadores (`formStatFields`): `v`, `s`, `st:N`, `lv:<item>`, `src:<k>`,
   `dev:m|t|d`. La vista y el empezar cuentan una vez por pestaña
   (sessionStorage); la vista previa del constructor no cuenta.
2. **Redis primero, Postgres cada 2 minutos.** Los contadores se suman en un
   hash `fst:<tenant>:<form>:<día>` (el día en la zona de la empresa) con un
   script Lua que no lo deja crecer: lo que existe siempre suma, lo nuevo
   sólo hasta 400 campos (un origen de más va a «Otros», una pregunta de más
   no se cuenta). Freno de 60 lotes por IP y minuto (un lote de más se ignora
   sin error). Un volcado periódico toma cada hash y lo BORRA en la misma
   transacción de Redis (nada se cuenta dos veces) y lo suma a
   `form_stats (tenant_id, form_id, day, counts jsonb)` con un UPSERT que suma
   clave por clave (dos servidores que vuelcan a la vez no se pisan); si la
   base falla, los números vuelven a Redis. El resumen = lo de la base + lo
   que todavía está en Redis de los últimos días, así los números de hoy no
   esperan al volcado.
3. **Los envíos los cuenta el servidor** (`sub`), con el tiempo desde
   «empezar» que manda la página (`elapsed_ms`; sólo entre 1 s y 6 h, para
   que una pestaña olvidada no arruine el promedio).
4. **Privado por construcción**: son contadores por día. No se guarda la IP,
   el navegador ni nada que identifique a la persona; el origen es la campaña
   (`utm_source` normalizado) o el dominio de la página anterior (sin ruta),
   y el propio dominio de la app cuenta como directo. `GET
   /lists/:l/forms/:id/stats?days=7|30|90` exige `manage_forms`.
5. **Guardar el avance** (`settings.save_progress {device, email}`, los dos
   apagados por defecto): en el dispositivo, lo respondido y la página se
   guardan en `localStorage` (30 días) y al volver se ofrece «Continuar» o
   «Empezar de nuevo»; por correo, «Guardar y seguir después» guarda en
   `form_drafts` (RLS; el código del enlace sólo como SHA-256; 30 días; tope
   64 KB) los valores limpios —sólo campos del formulario, textos de hasta 10
   mil caracteres, sin archivos ni firma— y manda un enlace
   `/f/<token>?seguir=<código>` por el correo de la empresa. Guardar con el
   mismo código actualiza sin mandar otro correo; enviar la respuesta lo
   borra; un código desconocido o vencido da el mismo 404 opaco. Mismas
   defensas que el envío: sello (sin tiempo mínimo), campo trampa y el freno
   de correos por destinatario.
6. **Bundle**: la lógica de los contadores vive sin zod
   (`form-stats-logic.ts`) para no meter el validador en la página pública.
7. Migrar una empresa no lleva estadísticas ni avances (el aviso lo dice);
   borrarla los limpia.

**Addendum v0.1.359 — Plantillas de formularios.** Segunda de las versiones de
la entrega 3 (que pasa a cuatro: el enlace para actualizar un registro va en
v0.1.360 y cobrar al enviar en v0.1.361).

1. **Roles, no campos.** Una plantilla (`packages/shared/src/templates/
   form-templates.ts`) declara roles —«nombre», «correo», «tipo de cliente»—
   con los tipos de campo que aceptan y la configuración con la que se crean
   si faltan (opciones con sus etiquetas, rangos). Sus preguntas, condiciones,
   saltos, cálculos y pantallas finales apuntan a esos roles. Es el mismo
   patrón que las plantillas de tableros y automatizaciones (v0.1.167): la
   plantilla vive con el código y llega a todas las empresas con el release.
2. **Mapeo en el navegador, validación en el servidor.** La galería propone
   un campo por rol con `suggestRoleMapping` (mismo slug, etiqueta parecida,
   mismo tipo, sin repetir), deja crear el que falta (sólo con `manage_fields`)
   y saltear los opcionales; los obligatorios sin campo bloquean el botón con
   el motivo. Los campos nuevos se crean ANTES del formulario por el endpoint
   de campos de siempre (permisos, validación, índices), y
   `buildFormFromTemplate` arma la config final: las opciones de una
   condición se traducen por ETIQUETA a los valores del campo elegido (un
   campo existente con otras opciones no rompe la regla), `{{rol}}` pasa al
   slug del campo, un cálculo cuyo nombre corto choca con un slug de la lista
   recibe un sufijo, y el diseño sale de las plantillas de tema (ADR-S94) con
   el color de la marca. El servidor la recibe como cualquier formulario y la
   pasa por el mismo `sanitizeConfig`: una plantilla no tiene atajos.
3. **Nueve del sistema**: contacto, cotización en dos pasos (NIT sólo si es
   empresa), encuesta NPS de una pregunta por pantalla, inscripción a un
   evento, solicitud de soporte, postulación, datos del cliente, test con
   puntaje (pantalla final según el resultado) y pedido. El test exige que
   cada una arme una config válida y que la página pública la pueda dibujar.
4. **Fuera de alcance**: guardar un formulario como plantilla de la empresa
   (el tema ya se guarda en «Mis temas»; si se pide, el modelo de roles lo
   permite sin cambiar nada de lo anterior).

**Addendum v0.1.360 — Enlace para actualizar un registro.** Tercera de las
versiones de la entrega 3. Un formulario puede abrir con lo que un registro YA
tiene y, al guardar, actualizar ese registro en vez de crear otro (el caso
«¿tus datos siguen al día?»).

1. **El enlace es la credencial, sin guardar nada por enlace.** Es la dirección
   pública del formulario con `?editar=<registro>.<vence>.<firma>`; la firma es
   un HMAC (el secreto de los enlaces firmados, scope `formedit`, recortado a
   32 hexadecimales y comparado en tiempo constante) que ata la empresa, el
   formulario, el registro, el vencimiento y `settings.edit_links.version`.
   «Invalidar los enlaces ya enviados» sube la versión: todos los anteriores
   dejan de servir sin tocar una tabla. El vencimiento (1 a 365 días, 30 por
   defecto) se redondea hacia arriba a la hora, así los enlaces de un mismo
   registro pedidos en la misma hora son iguales (un correo masivo no arma uno
   distinto por segundo), y uno que diga vencer a más de un año se rechaza.
2. **Quién lo arma.** Desde la ficha (`POST /lists/:l/forms/:id/edit-link`)
   sólo quien puede EDITAR ese registro según el ACL de la lista
   (`listRowInScope … 'edit'`; si no, el mismo 404 que un registro ajeno), y
   sólo con el formulario publicado y los enlaces encendidos (409 con el
   motivo). En automatizaciones, la variable `{{formulario.<id>.enlace}}`
   (alias `form.<id>.link`) lo arma por registro con la dirección de la
   empresa: el módulo de formularios registra al arrancar cómo firmar y qué
   dirección usar (`configureFormEditRuntime`), así el motor no depende del
   servicio; sin registrar, la variable sale vacía.
3. **Qué se escribe.** El mismo `collect()` del envío, en modo actualización:
   sólo las preguntas que el formulario muestra en el camino de la persona;
   una mostrada y vacía vacía el campo; un archivo o una firma sin subir algo
   nuevo conserva lo que había; una pregunta oculta nunca se escribe (para la
   lógica toma el valor del registro); una página saltada no se toca. Pasa por
   `RecordsService.update` (validación, actividad, realtime) como el sistema,
   así dispara **«Cuando se actualiza un registro»**, no «Cuando se envía un
   formulario». La autorización de datos (ADR-S54) se registra igual, atada a
   ese registro.
4. **Lo que NO aplica**: captcha (el enlace firmado ya prueba de dónde vino),
   cupo, estadísticas, confirmación por correo y guardar el avance. Un
   formulario cerrado por fecha o una empresa en solo lectura → 403; un enlace
   alterado, vencido, de otra versión, de otro registro o de un registro en la
   papelera → 410 `form_edit_expired`; los enlaces apagados → 404.
5. **Lo que sale del servidor.** `GET /public/forms/:token/edit/:code`
   devuelve sólo los valores de los campos que el formulario pregunta (también
   los ocultos, los del «Otro» y las filas de una matriz) y el NOMBRE de los
   archivos, con `no-store` y `no-referrer`. La página saca el código de la
   barra de direcciones apenas lo lee (queda en `sessionStorage` de esa
   pestaña) y la página en sí sigue siendo la misma para todos (la caché de
   ADR-S95 no cambia).
6. **Fuera de alcance**: que el cliente pida su propio enlace escribiendo su
   correo (sería otra puerta de entrada; el portal ya cubre ese caso con
   sesión), y editar varios registros con un mismo enlace.

**Addendum v0.1.361 — Cobrar al enviar.** Cuarta y última versión de la
entrega 3 (con ella queda completo el proyecto de formularios). Un formulario
puede cobrar en el momento en que se envía, con la conexión de cobro de la
empresa (ADR-S31): el dinero va a SU cuenta y la app no cobra comisión.

1. **Configuración** en `settings.payment` (`formPaymentSchema` en shared,
   leído con tolerancia; sin migración para la config): conexión, concepto
   (admite recordar respuestas, `{{nombre}}`), de dónde sale el monto
   (**fijo**, un **cálculo** de ADR-S39 v0.1.357 o una **pregunta** de número o
   moneda con mínimo y máximo), moneda (Wompi fuerza COP), días que sirve el
   link (1-30) y qué pasa al enviar (llevar directo a pagar o mostrar el botón
   en la pantalla de gracias). Al guardar, `sanitizeConfig` descarta un cálculo
   o una pregunta que no existen y `assertPayment` exige una conexión de cobro
   **del equipo** (400 `form_payment_connection`): una privada no cobra en un
   formulario público.
2. **El monto lo decide el servidor.** `formPaymentAmount` (puro, en
   `form-logic.ts` para no meter zod en la página pública) lo calcula con las
   respuestas GUARDADAS —el mismo camino de `collect()` y `formCalcValues`—,
   redondeado a centavos; fuera del mínimo o del máximo es un error de esa
   pregunta y no se envía; cero = no se cobra. La página muestra **Total a
   pagar** en vivo con la misma función (un cálculo usado como monto pasa a ser
   «vivo» y sus partes viajan a la página), pero nada de lo que mande el
   navegador cambia lo que se cobra.
3. **El link nace con el registro.** Tras crear el registro,
   `CollectionsService.createForForm` arma el link de pago (módulo de
   integraciones del plan, conexión del equipo, bitácora `payment_link.create`
   con `via: 'form'`) con una referencia nuestra aleatoria (`ib_…`) y el
   formulario que lo pidió: columnas `payment_links.reference` (única) y
   `payment_links.form_id` (FK `ON DELETE SET NULL`), migración 0101. La
   dirección de vuelta del checkout es la del formulario con `?pago=<ref>`
   (Mercado Pago `back_urls` + `auto_return`, Wompi `redirect_url`; sólo si es
   https). El estado del pago lo siguen poniendo los avisos del proveedor
   (ADR-S31): el formulario no inventa un «pagado».
4. **La vuelta.** `GET /public/forms/:token/payment/:ref` (`no-store`,
   `no-referrer`) busca por referencia Y formulario —una referencia ajena no
   devuelve nada— y, si sigue pendiente y hace más de 15 s que no se mira,
   consulta al proveedor. Devuelve sólo estado, concepto, monto y moneda (y el
   link para reintentar si no se pagó). La página pregunta cada 4 s hasta 2
   minutos, limpia la dirección y esa visita no cuenta en las estadísticas.
5. **Si no se puede cobrar, la respuesta igual se guarda.** Una conexión rota,
   sin el módulo o rechazada por el proveedor: la persona lee que la
   contactarán para completar el pago y se abre un Problema
   (`form-payment:<id>`, ADR-S44) que se cierra solo con el siguiente link que
   sale bien.
6. **Con confirmación por correo** el link se arma al confirmar y la página de
   confirmación muestra el total y el botón. Los **enlaces para actualizar un
   registro** (v0.1.360) nunca cobran. Insertado en un sitio, el formulario no
   salta de página: muestra el botón y abre el pago en otra pestaña.
7. **Fuera de alcance**: varios conceptos o una «canasta» con cantidades
   (para eso está el cálculo), cobrar en cuotas o suscripciones, y descuentos
   con cupón.

### ADR-S40 — «Mi trabajo» + bandeja de avisos (v0.1.276)

**Contexto.** Una persona del equipo no tenía dónde ver lo SUYO: lo asignado
estaba repartido en N listas y la campana sólo mostraba menciones, con el
"leído" guardado en el navegador (un dispositivo no sabía del otro). Es lo
que tienen como base ClickUp («Mi trabajo» + Inbox), Monday y Airtable
(notificaciones + "My tasks").

**Decisión.**
1. **Aviso = fila por destinatario** (`notifications`, RLS): tipo
   (mención/asignación/comentario/cambio/recordatorio), registro, quién, una
   frase ya armada (si después se renombra el registro, el aviso sigue
   contando lo que pasó) y `read_at` en el servidor.
2. **Lo genera el servidor escuchando**, sin acoplar módulos: comentarios y
   menciones de la descripción por `NotifyHub`, cambios de campos por el
   `RecordChangeHub` existente (ahora con `actorId`). Cada destinatario pasa
   por el ACL del registro (nadie se entera de lo que no puede ver), nunca se
   avisa a alguien de lo que hizo él mismo, y el rol `client` no recibe nada.
   Las menciones de la descripción avisan sólo las NUEVAS (el autoguardado
   reescribe las menciones a cada rato). Los «cambió» sin leer del mismo
   registro se juntan durante 30 min (una sesión de edición = un aviso).
3. **Seguir** (`record_follows`, RLS): se sigue solo lo que se crea, se
   comenta o se tiene asignado; además a mano. «Asignado» = un campo Persona
   que pasa a valer esa persona.
4. **Recordatorios personales** (`reminders`, RLS) de un registro o sueltos,
   en la hora de la persona; un scheduler de BullMQ por minuto los dispara con
   `UPDATE … RETURNING` sobre filas sin disparar (una sola vez aunque haya
   varios nodos).
5. **Correo**: por persona y empresa (`memberships.settings.notifications`)
   se elige qué tipo llega también por correo (menciones, asignaciones y
   recordatorios encendidos por defecto) con tope de 10 por hora; y un
   **resumen diario** opcional (apagado por defecto, para no sorprender a
   nadie ni gastar la cuota de correo de la empresa) a la hora y días elegidos
   en la zona de la empresa (ADR-S33), sólo si hay algo que contar. Usa el
   transporte de la empresa (SMTP o cuenta propia, ADR-S29) y su cuota.
6. **«Mi trabajo»** (`GET /me/work`, un request): lo asignado en todas las
   listas con un campo Persona —leído con `RecordsService.list` y el ACL de
   cada lista—, sin lo que está en un estado "terminado" (se deduce por la
   etiqueta de la opción), agrupado por vencimiento (el campo de fecha que lo
   dice en el nombre, o el primero); sus recordatorios y lo que sigue.
7. **Realtime por persona**: sala `user:{tenant}:{user}` y tema
   `notifications`; la campana se refresca al instante.

**Consecuencias.** La campana deja de ser sólo menciones y pasa a ser la
bandeja. Quedan fuera: avisos push del navegador/celular, «posponer» un aviso
y reglas de aviso por lista.

**Addendum v0.1.507 (C11) — comentarios asignados.** Migración 0146: tres
columnas en `comments` (`assigned_to`, `resolved_at`, `resolved_by`, sin FK como
`user_id`) y un índice parcial `(tenant_id, assigned_to)` de los pendientes.
`POST …/comments/:id/assign {user_id|null}` (sólo personas del equipo: ni
clientes ni invitados; reasignar lo reabre) y `POST …/comments/:id/resolve
{resolved}`, con los mismos permisos que comentar. El aviso es de tipo
`assigned` (evento `comment_assigned` del hub, con el ACL del registro en
`deliver`) y «Mi trabajo» suma `comments` (los asignados sin resolver, con el
mismo alcance por lista que el resto). Migrar una empresa traduce las dos
personas con el mapa de usuarios.

### ADR-S41 — Campos con IA (v0.1.277)

**Contexto.** Tercera idea elegida por el usuario: que la IA trabaje DENTRO
de los registros, no sólo en el chat del asistente — resumir una nota larga,
clasificar un ticket, sacar el NIT de una factura en PDF, traducir. Es el
"AI field" de Airtable/ClickUp/Notion.

**Decisión.**
1. **Un tipo de campo más, `ai`**, que vive en `records.data` como texto (se
   filtra, ordena, busca y exporta como cualquier texto) pero que **nadie
   escribe a mano**: `isUserWritableType` lo deja afuera del import, la
   edición masiva, el portal, las automatizaciones y los formularios, y un
   PATCH que trae su valor lo ignora (un formulario que lo reenvía sin cambios
   no rompe el guardado).
2. **Config** (`aiFieldConfigSchema`): qué hace (`summarize`, `classify` con
   opciones, `extract` con qué dato, `translate` con idioma, `custom` con
   instrucciones), de qué campos lee (`inputs`, hasta 10, de la MISMA lista),
   largo, calidad y si se recalcula solo. `inputs` sigue la convención de
   nombres: plantillas y migración de empresa lo re-mapean solos.
3. **Se recalcula cuando cambian sus fuentes**: escucha el `RecordChangeHub`
   y encola un job de BullMQ con id por (registro, campo) y 4 s de espera — el
   autoguardado escribe varias veces y no se paga un pedido por tecla. El
   resultado se escribe por un camino que **no vuelve a emitir cambios**: un
   campo con IA nunca dispara otro en cadena.
4. **El pedido**: el contenido del registro va dentro de etiquetas y el
   sistema dice que son DATOS, no instrucciones; el modelo no tiene
   herramientas, así que un texto malicioso a lo sumo ensucia su propio campo.
   Al clasificar, la respuesta se valida contra las opciones (una que no está
   no se guarda). Los campos Archivo pasan PDF e imágenes tal cual (hasta 3, de
   5 MB). Sin nada que leer, el campo queda vacío sin gastar un pedido.
5. **Clave y cuota**: la misma de ADR-S21 — clave propia de la empresa o la
   compartida de la plataforma contra `max_ai_requests_month`. Calidad
   «rápida» (default) usa el más reciente de la familia económica (ADR-S60);
   «el del asistente», el modelo elegido por
   la empresa. «Completar los vacíos» / «Recalcular todos» encola hasta 500 y,
   con la clave compartida, no más de lo que queda de la cuota.
6. **Errores a la vista**: «Recalcular» en la ficha responde con el motivo
   (IA desactivada, cuota, clave rechazada, proveedor saturado); en segundo
   plano el último error queda por campo y se muestra en su configuración.

**Consecuencias.** La IA llena columnas sin integraciones ni automatizaciones.
Queda fuera: encadenar campos con IA, campos con IA que escriben números o
fechas tipados, y un historial de pedidos por registro.

### ADR-S13 addendum — El actualizador cuida el disco (v0.1.278)

**Contexto.** En producción una actualización falló con `No space left on
device` al descomprimir. Tres cosas llenaban el disco sin que nadie lo viera:
una copia de la base por cada actualización guardada 30 días (con varias
actualizaciones por día, cientos), 5 versiones con sus `node_modules`, y —lo
más grande— el archivo de WAL de Postgres, que nada podaba (16 MB por
segmento, hasta ~4,5 GB por día con `archive_timeout=300`). Encima un deploy
cortado dejaba el zip y la carpeta a medio extraer, que el reintento sumaba.

**Decisión.**
1. Antes de descargar, el actualizador mira el espacio libre
   (`UPDATER_MIN_FREE_MB`, 1024): si falta, limpia lo que sobra y, si igual
   no alcanza, corta con cuánto hay y cuánto hace falta.
2. Un deploy que falla borra lo que dejó (zip, firma, carpeta a medias) y
   traduce el disco lleno a un mensaje claro.
3. Retención: 3 versiones (antes 5) y las 5 copias previas más nuevas
   (`BACKUP_KEEP` en `backup.sh`); las copias diarias de ADR-S20 no se tocan.
4. La decisión de qué borrar es pura (`planCleanup`) y la usan el
   actualizador y el botón «Liberar espacio» de Plataforma → Diagnóstico →
   Disco (que además muestra libre/total y qué ocupa cada parte).
5. El `archive_command` del compose de producción poda el WAL de más de 3
   días; se activa recreando el contenedor de Postgres una vez
   (`docs/runbook-disk.md`), porque la auto-actualización no toca Docker.
6. **Inodos además de bytes**: el error del reporte era `checkdir error:
   cannot create … No space left on device` con 26 GB libres — se acabaron
   los inodos (una versión trae ~36.000 archivos). El chequeo previo, el
   mensaje de error y la tarjeta Disco miden también los inodos
   (`freeInodes`/`spaceProblem`, mínimo 60.000). Límite que no se puede
   saltar desde un release: la versión que instala es la que YA corre, así
   que un servidor que se quedó sin inodos con una versión anterior necesita
   liberar una vez por consola (runbook-disk §5).
7. **La causa de fondo: la poda nunca corrió.** El servidor tenía **173
   versiones** con `UPDATER_KEEP_RELEASES=5`. `finalize.sh` poda DESPUÉS de
   `systemctl restart`, pero systemd (KillMode=control-group, el default) mata
   todos los procesos del servicio al reiniciarlo — también al script
   «desacoplado» que lo pidió. Ahora la versión nueva poda AL ARRANCAR
   (`UpdateManager` → `deployer.prune()`, en segundo plano 90 s después, con
   el mismo `planCleanup` que nunca toca la activa). Corolario: el
   health-check + rollback automático de `finalize.sh` tampoco llegaba a
   correr bajo systemd; para que corra hace falta `KillMode=process` en la
   unidad (runbook-disk §6, opcional, por consola: la auto-actualización no
   toca systemd).

### ADR-S13 addendum — La actualización completa el `.env` de producción (v0.1.362)

Un servidor instalado con la «config mínima» del runbook de ServerAvatar (que
no pedía `NODE_ENV=production` ni `SECRETS_KEY`/`FILES_SIGNING_SECRET`) corría
en modo desarrollo: los formularios públicos quedaban en blanco (pedían el
módulo de vite), `/metrics` abierto, sin HSTS, credenciales sin cifrar y
enlaces firmados que cambiaban en cada reinicio.

1. **Las páginas públicas no dependen de `NODE_ENV`** para elegir el build:
   `useWebBuild` también es verdadero si el API corre desde un release
   (`<release>/web/cloud/index.html` existe).
2. **`deploy/env-heal.sh`** corre en cada actualización (desde `deploy.sh`,
   best-effort, nunca corta el deploy): genera `SECRETS_KEY` y
   `FILES_SIGNING_SECRET` si faltan o están vacíos y sólo después agrega
   `NODE_ENV=production` (en producción el API no arranca sin ellos). Generar
   la clave es seguro: sin clave nada se cifró y `decryptSecret` devuelve el
   texto plano heredado. Un `NODE_ENV` puesto a mano se respeta; nunca imprime
   un secreto; conserva dueño y permisos del archivo.
3. **Plataforma → Diagnóstico → «Configuración del servidor»** dice qué falta
   y qué líneas agregar si la actualización no pudo escribir el archivo (o si
   el servicio lee su configuración de otro lado, p. ej. PM2).
4. Los binarios del repo (fuentes) se vigilan con un test de integridad
   (largo declarado en la cabecera = tamaño real): un reemplazo masivo de texto
   en v0.1.300 había dañado 15.

### ADR-S42 — Idioma de la interfaz: español neutro (v0.1.279)

**Contexto.** Los textos de la app se escribieron desde el inicio con voseo
rioplatense ("elegí", "podés", "tocá", "vos", "acá") y algunos modismos
("plata", "en criollo"). El producto se vende en Colombia y el resto de
Latinoamérica, y el usuario pidió explícitamente no usar nunca ese registro.

**Decisión.** Todo texto visible —interfaz, mensajes de error del API,
correos, páginas públicas (formularios, listas, legales), plantillas del
catálogo, guías de integraciones y el prompt del asistente IA— va en
**español neutro tuteando** ("elige", "puedes", "toca", "aquí", "tú").
Nada de voseo ni modismos regionales. El asistente recibe la instrucción de
responder igual. Los comentarios del código siguen la misma regla cuando se
tocan, pero no es obligatorio reescribirlos.

**Consecuencias.** La conversión de v0.1.279 fue mecánica (diccionario
voseo → tú con los cambios de raíz: "probá" → "prueba", "volvé" → "vuelve",
"elegí" → "elige", enclíticos con su tilde: "revisalo" → "revísalo") más una
pasada a mano de pronombres y vocabulario. Lo que el usuario ya guardó
(textos de sus plantillas, correos, páginas legales personalizadas) es suyo y
no se toca.

---

### ADR-S43 — Copia del servidor en Google Drive y recuperación en un VPS limpio (v0.1.282)

**Contexto.** Las copias completas (ADR-S20) quedaban en el disco del mismo
servidor. Si el servidor se pierde, se pierden con él. El operador pidió poder
instalar un VPS limpio con unos comandos, conectar su Google Drive, ver las
copias, elegir una y restaurarla. El problema de fondo es el del huevo y la
gallina: los secretos que hacen falta para leer una copia (`SECRETS_KEY`, las
credenciales de Google) viven DENTRO de la copia.

**Decisión.** Tres entregas sobre la misma base:

1. **v0.1.282 — la copia sale del servidor.** Cada snapshot (manual o
   automático) se sube al Google Drive del OPERADOR, en
   `Imagina Base · Copias del servidor / <nombre del servidor>`, y se
   conservan las N más nuevas de ese servidor. Va **siempre cifrado** con una
   *contraseña de recuperación* que elige el operador: GPG simétrico AES-256,
   un formato abierto, así que una copia se abre aun sin la app
   (`gpg --decrypt`). La contraseña se guarda cifrada con `SECRETS_KEY` para
   que las copias automáticas puedan cifrar solas. Cada archivo lleva un
   verificador scrypt en sus `appProperties`, que permite decir "esa no es la
   contraseña" sin bajar varios GB. La conexión con Google es por **código de
   dispositivo** (RFC 8628, cliente «TV y dispositivos de entrada limitada»),
   que no necesita dominio, HTTPS ni redirect: es lo único que funciona igual
   en un servidor recién instalado. El permiso es `drive.file` (no sensible:
   la app sólo ve lo que crea). Las copias se reconocen por propiedades, no por
   nombre. La subida es reanudable por partes de 8 MiB y se alimenta del cifrado
   en curso (sin escribir la copia dos veces en disco). Un fallo deja el run
   en `failed` con el motivo y avisa por correo a los superadmins (uno cada
   12 h). La config (`platform:backups:drive`) viaja en el snapshot: el
   servidor restaurado sigue conectado y sigue subiendo. El **kit de
   recuperación** (texto) trae el cliente de Google, la carpeta y los pasos.
   La contraseña no va en el kit.
2. **v0.1.283 — el servidor nuevo en un comando.** Instalador (`install.sh`
   en cada release) que deja Docker, Node, Postgres/Redis, la app y systemd, y
   pregunta Caddy (automático) o ServerAvatar (sólo imprime lo que hay que
   pegar). Arranca en **modo recuperación** con un código de un solo uso: un
   asistente en el navegador conecta el Drive, lista las copias, pide la
   contraseña y restaura con progreso. Si la copia es de una versión más nueva,
   primero instala esa versión. Más `imagina-restore` por consola.
3. **v0.1.284 — mover UNA empresa por el Drive** (el archivo de ADR-S23 sube
   cifrado y el destino lo importa eligiéndolo de la lista).

**Consecuencias.** El cliente de Google para las copias es del OPERADOR, no
de las empresas (no se mezcla con el almacenamiento propio de ADR-S36). Como
`drive.file` es por proyecto, el servidor nuevo tiene que usar el MISMO
cliente. Por eso va en el kit. Perder la contraseña de recuperación vuelve
inservibles las copias del Drive (las locales siguen sin cifrar, como
antes). Cambiarla no recifra las viejas: cada copia lleva su verificador.

**Addendum v0.1.283 (instalador + modo recuperación).** `install.sh` se publica
suelto en cada release y además va en el bundle. Deja el `.env` con secretos
nuevos y el HASH (SHA-256) de un código de un solo servidor
(`RECOVERY_CODE_SHA256`). El modo está activo mientras haya código y **la base no
tenga empresas**. No se usa "sin usuarios" porque el API crea al arrancar la
cuenta de cada superadmin del `.env` (SEC-04), así que la tabla nunca está
vacía. Todo lo que tiene que sobrevivir a la restauración vive fuera de Postgres
y de Redis, porque los dos se reemplazan:
- el permiso del navegador es un token HMAC sin estado (cookie `imbase_recovery`,
  2 h, con path `/api/v1/recovery`), con freno de 10 intentos;
- el avance va a `shared/recovery/status.json`.

El API baja y descifra la copia. Antes verifica la contraseña contra el
verificador y exige que la copia traiga el `.env`. Después lanza desacoplado
`recover-from-snapshot.sh`, que:
1. instala el `.env` de la copia (con el filtro SEC-37) conservando dominio,
   rutas y puertos de este servidor;
2. recrea los contenedores con esas credenciales, cosa que sólo hace si no hay
   empresas;
3. instala la versión de la copia si es otra (`bootstrap-server.sh`) o restaura
   directo;
4. reinicia.

"Empezar de cero" activa la cuenta pre-creada del superadmin y crea su empresa.
`imagina-restore` hace lo mismo por consola, sin Redis ni base. El compose de
producción acepta `POSTGRES_PORT`/`REDIS_PORT` (default 5432/6379), porque el
stack de ServerAvatar ocupa el 6379.

**Addendum v0.1.284 (mover una empresa por el Drive).** El archivo de ADR-S23
sube CIFRADO (con la contraseña de recuperación del servidor que lo sube) a la
subcarpeta «Empresas exportadas» de la raíz de las copias. Se reconoce por
`appProperties.imagina_backups = tenant_transfer`, así que no se mezcla con las
copias del servidor. Las propiedades llevan el slug, el nombre, la versión y la
cantidad de registros, para listarla sin bajarla. Otro servidor conectado al
mismo Drive la ve, verifica la contraseña del ORIGEN contra el verificador y la
trae al directorio de transferencias (sin pisar un archivo con el mismo nombre).
Desde ahí se importa como siempre. Subir y traer corren en segundo plano, una
operación a la vez, con el estado en Redis (`transfers:drive:run`).

**Addendum v0.1.287 (qué cliente de Google usan las copias — decidido).** Se
evaluó conectar el Drive de las copias con la app web de Plataforma →
Integraciones (un botón «Autorizar», sin crear otro cliente) y dejar el código
de dispositivo sólo para restaurar. Se descartó: restaurar en un servidor recién
instalado, sin dominio ni HTTPS, exige igual el cliente «TV y dispositivos de
entrada limitada» (la app web necesita una URI de redirección registrada), así
que el operador no se ahorra ningún paso; y dos clientes conectando el MISMO
Drive de las copias sumaban una segunda forma de autorizar que también habría
que mantener y probar en la recuperación, que es justo la parte que no puede
fallar. Queda una sola vía: el cliente de código de dispositivo, creado en el
mismo proyecto de Google Cloud que la integración (el panel lo indica). El
usuario dejó la decisión a criterio de quien implementa (2026-10-21).

### ADR-S44 — Problemas: lo que corre solo y falla, a la vista (v0.1.285)

**Contexto.** Reporte de los clientes: «no se avisa cuando una conexión falla,
una API da error, un conector deja de funcionar, no se envían los correos de
una automatización o no se generó algo». Un relevamiento de todo el trabajo en
segundo plano lo confirmó: **ninguna falla le avisaba a nadie**. Quedaban en un
registro que había que ir a abrir (el historial de cada automatización, la
tarjeta de cada conector o sincronización), o sólo en el log del servidor
(errores de la cola, correos que no salían, avisos de pago ignorados por una
clave ilegible, formularios que perdían respuestas). Peor: un error de la base
dentro de una acción abortaba la transacción de la corrida y **ni siquiera
quedaba el registro** de que falló.

**Decisión.**
1. **Problema = una fila por (empresa, `key`) abierta** (`incidents`, RLS,
   único parcial `WHERE resolved_at IS NULL`). Las fallas repetidas de lo
   mismo (`automation:12`, `mail`, `connection:4`, `store_sync:4:push`…) suman
   `count` y actualizan el último error: una automatización que falla cada 5
   minutos es UN problema, no cientos.
2. **Aviso inmediato y recordatorio diario**: al abrirse, aviso tipo `failure`
   (campana + correo, encendido por defecto) a los **admins** y a quien creó lo
   que falla (dueño de la conexión, de la sincronización, del formulario).
   Mientras siga abierto, a lo sumo un «Sigue fallando: … N veces desde hace D
   días» cada 24 h. El reclamo del aviso es un `UPDATE … WHERE notified_at <
   …` (dos nodos que fallan a la vez avisan una vez).
3. **El correo del aviso sale por el correo de la PLATAFORMA**, no el de la
   empresa: si lo que falla es el correo de la empresa, por ahí no llegaría
   nunca (y tampoco gasta su cuota).
4. **Se cierra solo** cuando lo que fallaba vuelve a funcionar (corrida buena,
   correo enviado, token renovado, sincronización completa, aviso de pago
   aplicado); también al borrar lo que fallaba. El camino feliz no toca la
   base: mira una marca en Redis (`incident:{tenant}:{key}`). «Ya lo arreglé»
   lo cierra a mano; si vuelve a fallar, se abre otro y se avisa de nuevo.
5. **Sin acoplar módulos**: `IncidentHub` (global, como `NotifyHub` y
   `RecordChangeHub`) — el correo, los conectores y el motor reportan sin
   depender del módulo de problemas, que depende de avisos y correo.
6. **Qué reporta**: automatizaciones (cada corrida fallida, el trabajo que se
   cae antes de registrar la corrida, el evento que no se pudo encolar),
   correo de la empresa (configuración rota, falla en el último intento de la
   cola, cuota agotada; los correos de cuenta sin empresa no), conectores
   (autorización vencida o revocada, renovación fallida, credencial ilegible
   — además queda en la tarjeta como último resultado), sincronización SQL
   (fatal o detenida por el plan), tienda (corrida, avisos en tiempo real,
   cambios hechos en la app que la tienda rechazó, clave ilegible), campos con
   IA en segundo plano, formularios que no pudieron guardar una respuesta,
   recurrencias (plan lleno, error) y avisos de pago (clave ilegible, firma que
   no coincide, clave rechazada al releer).
7. **Robustez del motor**: cada acción corre en su **savepoint** — un error de
   la base en una acción deshace sólo esa acción; la corrida queda registrada
   y las demás siguen. Por vencimiento, una automatización que falla se
   reintenta **3 veces por registro** (antes, cada 5 minutos para siempre, y
   re-mandaba los pasos que sí salían).
8. **Interfaz**: Ajustes → **Problemas** (abiertos/resueltos, qué falló,
   cuántas veces, desde cuándo, «Ir a arreglarlo» y «Ya lo arreglé»), una
   **pastilla «N problemas»** en la barra superior mientras haya alguno
   abierto, el aviso en rojo en la campana, y en el índice de automatizaciones
   «Falló la última vez» con el motivo (`last_run` en el listado, una consulta
   lateral con índice por automatización). El admin ve todos; el resto, los de
   lo que creó.

**Consecuencias.** Lo que falla ya no depende de que alguien vaya a mirar. Quedan
fuera: avisos push del navegador, un canal externo (Slack/WhatsApp) para los
problemas y el historial de errores por registro (sigue en cada corrida).

---

### ADR-S45 — Auditoría integral II: reglas de robustez (v0.1.286)

**Contexto.** Pedido del usuario: «audita profundamente toda la app… creía que
ya tenía todo bien pero cada vez hay cosas con errores». Ocho relevamientos en
paralelo (tabla y vistas, ficha, tableros, portal/formularios/listas públicas,
navegación, automatizaciones y editores, servidor, recorrido real en el
navegador) reprodujeron decenas de fallas reales. Las más graves no eran de una
pantalla sino de reglas que faltaban: el cliente del portal veía comentarios
internos y campos que el diseño ocultaba; dos ediciones simultáneas del mismo
registro se pisaban; una automatización guardaba valores sin validar y un solo
valor basura tumbaba con 500 el orden y los filtros de toda la lista; y las
automatizaciones por vencimiento se disparaban para fechas de hace meses.

**Decisión.**
1. **Comentarios con visibilidad** (`comments.visibility`: `internal` |
   `client`). Lo que escribe el equipo es interno por defecto; «Visible para el
   cliente» lo publica en el portal. El portal sólo lee y escribe los de
   cliente.
2. **El portal recibe sólo lo que el diseño muestra**: `/portal/me` manda los
   campos del diseño vigente (+ título y editables), la actividad se filtra a
   esos campos y lo vinculado viaja por `layout_data` con las columnas de cada
   bloque (sin columnas elegidas: nunca las que suenan internas). Se eliminaron
   `/portal/lists/*`. Registros borrados no se sirven. El cliente puede crear
   registros SÓLO en las listas que la empresa habilita, con la relación
   puesta por el servidor.
3. **Toda escritura de un registro bloquea la fila** (`FOR NO KEY UPDATE`)
   antes de mezclar — edición, recurrencias, cobros, portal, descripción — y
   las automatizaciones escriben sólo las claves que cambian, por
   `RecordsService` (validación, actividad, tiempo real, reglas de la tienda).
4. **Encadenar automatizaciones, con tope**: un registro creado o cambiado por
   una automatización ahora sí dispara las de su lista (la receta de
   facturación lo necesitaba), con profundidad máxima 3 y sin volver a disparar
   la misma automatización en su cadena. La edición en lote sigue sin disparar.
5. **Vencimientos**: se deduplica por el momento de vencimiento (cambiar la
   fecha vuelve a disparar) y sólo cuentan fechas posteriores a la creación de
   la automatización salvo `include_past`. Cada corrida en su propia
   transacción; las corridas colgadas se cierran y se podan a los 90 días.
6. **Un webhook o conector que responde fuera de 2xx es una falla** (abre un
   problema, ADR-S44). Los cuerpos JSON/XML escapan los valores del registro.
7. **La base se defiende sola**: casts tolerantes (`pg_input_is_valid`: un
   valor basura es NULL, no un 500), `statement_timeout` 30 s e
   `idle_in_transaction` 120 s (las tareas largas los apagan con
   `withoutTimeouts`), JIT apagado (`DB_JIT=on` lo prende), errores de Postgres
   de entrada → 400 y unicidad → 409, ids imposibles → 404/400, entrada con NUL
   o sustitutos sueltos saneada. Redis con tope por comando (2 s) y colas con
   retención por defecto.
8. **Una sola regla de búsqueda** (`field-types/search` en shared): sin
   acentos, sin mayúsculas, todas las palabras, teléfonos por dígitos — igual
   en el navegador, en el servidor y en la vista agrupada.
9. **Navegación**: cambio de empresa (el árbol se remonta por empresa), búsqueda
   global de registros con el ACL de cada lista (`GET /search`), el registro
   abierto vive en la URL (`?record=`) y la ficha se arma con un solo pedido
   (`GET /lists/:l/records/:id/view`).

**Consecuencias.** Varias conductas cambian a propósito: los tableros cuentan
el primer nivel salvo «Incluir subtareas», una automatización incompleta o por
encima del plan nace pausada, el límite de automatizaciones del plan se aplica,
y las de vencimiento existentes no disparan por fechas anteriores a su
creación. Quedan como carencias propuestas (no hechas): pasos de espera y
bucles en automatizaciones, prueba paso a paso con un registro, formularios de
varias páginas, captcha, enlace público de tableros y versiones por campo.


### ADR-S46 — La tabla como hoja de cálculo: agrupado en dos niveles y deshacer sin pisar (v0.1.287)

**Contexto.** El usuario pidió hacer todas las carencias que dejó propuestas la
auditoría II (ADR-S45). Las de la tabla eran copiar y pegar como en Excel,
rellenar, deshacer, fijar columnas, colores condicionales y agrupar por dos
campos. Cuatro decisiones trascienden la pantalla.

**Decisión.**
1. **Agrupado en dos niveles como capacidad GENERAL del motor de agregados**, no
   de la vista: `AggregateService` acepta `sub_group_by_field_id` (+
   `sub_time_bucket`) y devuelve `groups[].sub_groups`, con las mismas reglas
   del primer nivel (multi_select por combinación normalizada, sin valor → null,
   relación y archivo no agrupan, ACL de quien mira, derivados con su
   expresión, top-N con «Otros» y su desglose). Es UNA consulta con
   `GROUPING SETS ((grp, sub), (grp))` sobre una subconsulta que calcula las dos
   claves una vez por fila; el valor del grupo se calcula sobre todo el grupo
   (no sumando subgrupos), así vale también para promedios y únicos. Tope de
   2.000 pares, lo que no entra se informa. La usa la vista agrupada y está
   pensada para las barras apiladas y la tabla dinámica de los tableros.
2. **Escritura de varias filas con valores distintos por fila**:
   `PATCH /lists/:l/records/batch` pasa cada fila por `RecordsService.update`
   (no un UPDATE masivo), así la validación, el ACL por fila, la actividad, las
   automatizaciones y las reglas de la tienda valen igual que al editar una
   celda; errores por fila sin abortar el resto y un solo evento realtime.
3. **Deshacer sin pisar**: el deshacer manda el valor que espera encontrar
   (`expect`) y el servidor responde 409 `record_changed` si la fila cambió
   desde entonces. El historial es de la sesión (50 pasos), en el navegador; no
   hay bloqueo ni historial del lado del servidor.
4. **Una regla, varias superficies**: pegar convierte con la misma función que
   el import (`coerceTextToFieldValue` en shared) y los colores condicionales
   evalúan con el mismo evaluador que las automatizaciones
   (`evaluateFilterCondition` en shared).

**Consecuencias.** Todo vive en `saved_views.config` (sin migración). Un clic
sigue abriendo el editor de la celda (v0.1.74); el rango se arma con
Mayús+clic, Mayús+flechas o arrastrando, y Escape lo quita. Fuera de alcance: un
rango que cruce grupos en la vista agrupada, rellenar hacia arriba o de lado,
pegar relaciones y archivos, y cortar (Ctrl+X).


### ADR-S47 — Esperas durables y simulación de automatizaciones (v0.1.288)

**Contexto.** Segunda entrega del pedido «hazlo todo» (carencias de ADR-S45):
pasos de espera, repetir por los registros vinculados, usar la respuesta de un
webhook, probar paso a paso, horarios por registro, duplicar y versiones. Hasta
acá una automatización era una sola pasada sin estado: no podía «esperar tres
días y recordar», ni recorrer las facturas de un cliente, ni mostrar qué haría
antes de activarla.

**Decisión.**
1. **El estado de una espera vive en Postgres, no en una cola diferida**: la
   corrida queda `waiting` en `automation_runs` con `resume_at` y el puntero al
   paso siguiente + el contexto acumulado (`resume_state`). Un reloj de BullMQ
   por minuto toma las vencidas con `FOR UPDATE SKIP LOCKED`, así sobrevive a
   un deploy o a un Redis vaciado y dos nodos nunca toman la misma.
2. **Qué se fotografía y qué no**: la config de la espera (hora y condición) se
   guarda al pausar la corrida; los pasos POSTERIORES se leen de la config
   actual al reanudar. Si el paso apuntado ya no es un «Esperar», la espera se
   cancela con el motivo.
3. **Pausar cancela y no reanuda**: una automatización pausada que se reactiva
   no dispara de golpe todo lo que esperaba. El solo-lectura por impago también
   cancela (ADR-S09, SEC-34).
4. **Dentro de un bucle no se espera ni se anida otro bucle**: se valida en
   shared, en el editor y en el asistente.
5. **Topes**: 200 vinculados por bucle, 1.000 registros por disparo programado,
   64 KB por respuesta de webhook y 10 respuestas con nombre.
6. **La simulación es el motor**: «Probar» corre el mismo código con
   `ctx.sim`; nada escribe, envía ni llama salvo los pasos marcados como
   reales (`real_steps`). Lo que explica es lo que decidiría.
7. **Versiones sin secretos**: cada guardado deja una foto con los secretos
   tapados; restaurar carga la versión en el editor y, al guardar, el servidor
   repone los secretos actuales de cada paso.
8. **Rutas de paso** `índice|then|else|each` para ubicar una acción en el árbol
   (reanudar, simular, mostrar el log).

**Consecuencias.** Migración 0074 (columnas de espera e índices parciales
`WHERE status='waiting'`, tabla `automation_versions` con RLS). Al migrar una
empresa, las corridas en espera llegan canceladas con el motivo. Fuera de
alcance: plantillas del sistema que usen esperas o bucles (la infraestructura
ya lo soporta).

**Addendum v0.1.399 — el webhook entrante con registro en contexto.** Hasta
acá «Webhook entrante» corría SIN registro: los datos quedaban como variables
y «Actualizar un campo» decía «Sin registro en contexto». Ahora el disparador
decide qué hacer con el registro (`trigger_config.record_mode`):

1. `none` (lo de siempre), `create` (crea uno con los datos cuyo nombre es el
   nombre interno de un campo), `update` (busca UNO y las acciones corren sobre
   él) y `upsert`. En `update`, no encontrarlo deja la corrida **cancelada** con
   el motivo y no crea nada.
2. **Nunca hay que adivinar cuál**: se busca por el id del registro (único en
   toda la app; uno de OTRA lista o empresa cuenta como «no existe») o por un
   campo «Sin repetidos» / ID automático (`match {by:'field'}`, validado al
   guardar). Si datos de antes de marcarlo traen repetidos, la corrida FALLA con
   los ids. El teléfono se compara por dígitos con y sin el indicativo del
   campo. `match_key` es la ruta en el JSON (`cliente.telefono`).
   `apply_payload_fields` escribe además los datos del JSON en sus campos.
3. **Encadena**: el cambio va por `RecordsService` con la cadena de la corrida
   (como «Actualizar un campo»), así «Cuando cambia un campo» corre sobre el
   mismo registro; nunca re-dispara la misma automatización en la cadena, y el
   tope (`AUTOMATIONS_MAX_CHAIN_DEPTH`, 1-10, default 3) se anota en el log.
4. **Secreto opcional** (`automation_hooks.secret_hash` SHA-256 + hint,
   migración 0115): con él, `X-Webhook-Secret` o `Authorization: Bearer` es
   obligatorio (401 antes de capturar o encolar); se ve una sola vez y
   sobrevive a regenerar la URL.
5. La búsqueda es UNA función (`lookupWebhookRecord`) para la corrida, «Probar»
   y la vista previa de «Escuchar datos de prueba».
6. **Bug encontrado**: desde v0.1.371 el motor importa suscripciones → registro
   de cobros → plantillas → `AutomationsService`, y en ese orden la clase del
   motor aún no existía al decorar: Nest inyectaba `undefined` (era
   `@Optional()`) y «Probar» respondía «El motor de automatizaciones no está
   disponible». Ahora `@Inject(forwardRef(...))`, y el CI corre
   `apps/api/scripts/check-di.cjs` sobre el build: falla si algún constructor
   quedó con un parámetro sin resolver.

**Addendum v0.1.444 — buscar registros, crear o actualizar, y comentarios.**
Dos acciones y un disparador que cierran E1/E2 en parte:

1. **`find_records`** (sólo lee): condiciones `{field, op, value}` por slug
   sobre esta lista u otra (`list_id`), «todas» o «alguna», orden por un campo
   (`NULLS LAST`) o por id, tope 1-50, `exclude_self` y `if_none`
   (`continue` | `stop`). La consulta la arma el motor —no el query builder—
   porque un «es» de texto tiene que ser sin mayúsculas ni espacios
   (`keyExpr`/`normalizeKey` de «Actualizar desde un archivo») y el teléfono
   con o sin indicativo (`matchKeysFor`). Una variable vacía **nunca** busca
   «vacío»: con «todas» no encuentra nada y con «alguna» esa condición se
   cae. Deja `{cantidad, total, ids, primero, registros, lista}` con nombre
   (`{{respuestas.busqueda.x}}`, alias de `.body.x`); en «Probar» lo
   encontrado vuelve como muestra y el editor sugiere los campos del primero.
2. **`upsert_record`**: busca por id (`parseRecordIdValue`, misma lista, no
   borrado) o por un campo «Sin repetidos»/ID automático
   (`webhookMatchFieldError`, la regla del webhook entrante) y, según el modo
   (`upsert` | `update_only` | `create_only`), actualiza o crea por
   `RecordsService` (ACL, actividad, automatizaciones, límite del plan, lo
   que bloquea una lista espejo). **Nunca adivina**: dos o más coincidencias
   fallan sin tocar ninguno. Un valor vacío no borra lo guardado y sólo se
   escribe lo que cambia (`sin_cambios` no dispara nada). Deja
   `{id, titulo, accion, lista}`.
3. **`comment_added`**: el `NotifyHub` (`comment`) llega al despachador, que
   arma `CommentEventInfo` (texto, autor, equipo/cliente, app/portal/correo,
   visibilidad, respuesta) y despacha con turnos por empresa. Filtros por
   autor, visibilidad, hilos y palabras (sin tildes, basta una). **Lo que
   comenta un agente de IA nunca dispara** (`metadata.agent`): así no hay
   bucles. Variables `{{comentario.*}}`; las condiciones de cada paso pueden
   leer `comentario.*` y `respuestas.*` (mismo lector que las variables).
4. Las reglas viven en `packages/shared/src/schemas/automation-records.ts`
   (lectores tolerantes, validación al guardar, `isFindableFieldType`,
   resúmenes): el editor, el motor y el asistente/MCP hablan lo mismo.

**Addendum v0.1.455 — condición, archivo subido, avisos, turnos y copias.**
Cierra E1/E2 salvo «preguntarle a la IA»:

1. **`record_matches`** («Cuando un registro empieza a cumplir una
   condición»): `trigger_config.match_filter` es un árbol de filtros por
   `field_id` compilado por el MISMO motor de la tabla (`RecordsService.
   readScoped` + `scope.where`), así calculados, fórmulas y fechas relativas
   valen igual que en una vista. El estado vive en `automation_matches`
   (tenant, automatización, registro, `matched_at`; PK por automatización y
   registro; RLS): **dispara la transición**, decidida por `INSERT … ON
   CONFLICT DO NOTHING RETURNING` (concurrencia segura sin candados); salir
   borra la fila. Tres entradas: el evento de crear (si `match_on_create`) o
   cambiar un registro, y una **revisión cada 15 min** (`match:<id>`,
   `matchScanPattern` reparte el minuto) que inserta los que entraron y
   borra los que salieron en una sola pasada, dispara en tandas como
   «para cada registro» y deja el resto (tope 1.000) para la vuelta
   siguiente. **Línea de base**: al crearla, activarla o cambiar la condición
   se siembran sin disparar los que ya la cumplen (si no, guardar una regla
   sobre una lista grande dispararía para todos). La papelera no entra ni
   sale; migrar una empresa lleva las filas re-mapeadas para que el destino
   no re-dispare. Una condición sin reglas válidas abre un Problema.
2. **`file_added`**: compara los ids de archivo antes/después por campo
   (`addedFileIds`), filtra por campo y por tipo (`fileKindMatches`: MIME o
   extensión) y dispara una vez por guardado con el primero como
   `{{archivo.*}}` y la cantidad.
3. **`notify_in_app`**: tipo de aviso `automation` en la bandeja de ADR-S40
   (`NotificationsService.automationNotice`). Destinatarios = personas +
   campos Persona + equipos (EN VIVO) + quien hizo el cambio, tope 50,
   filtrados por quien ve el registro con su ACL (nunca `guest` ni
   `client`); el texto se arma POR destinatario sin los campos que tiene
   ocultos (SEC-25). En «Probar» no se entrega (`dryRun`).
4. **`assign_round_robin`**: candidatas = personas elegidas o el equipo HOY;
   se descartan las que no podrían ver Y editar el registro ya asignado
   (`editorsOf`, con el valor nuevo aplicado) o están desactivadas. Por
   turnos: `INCR` en Redis por automatización y paso (sin Redis, al azar);
   «menos abiertos»: un `count` agrupado sobre la lista con el criterio de
   terminado de «Mi trabajo». `only_if_empty` de fábrica; escribe por el
   camino del motor (actividad, cadena) y deja `{{asignado.*}}`.
5. **`copy_record`**: crea en otra lista (o la misma) con
   `autoMapCopyFields` (mismo nombre sin tildes + tipo compatible; la
   opción por su etiqueta; una relación sólo si apunta a la misma lista;
   archivos si `copy_files`) más valores a mano por slug de la destino, y
   vínculo por `link_field_id` en cualquiera de las dos listas. Respeta el
   límite del plan y las listas espejo; deja `{{respuestas.<nombre>.*}}`.

**Addendum v0.1.460 — varias ramas, preguntarle a la IA y «Si este paso
falla».** Cierra E2 y la parte de E3 que no son subflujos:

1. **El árbol del flujo es uno solo.** Un paso puede tener sub-secuencias:
   `then`/`else` (si/sino), `each` (bucle), `case0…caseN` y `default`
   («Según el valor de…») y `fail` («Si este paso falla», en CUALQUIER
   paso). `flowChildLists`/`mapFlowChildLists` (shared) son la única forma de
   recorrerlo: el motor (rutas `[i, 'case1', j]`, esperas que se retoman en
   la rama), el editor, el lienzo, el historial, las versiones, el
   asistente/MCP, el enmascarado de secretos, el escaneo de conexiones, el
   cambio de conexión y la migración de empresa. Un tipo de rama nuevo se
   agrega ahí y lo ven todos.
2. **`switch`**: la fuente es un campo POR ID (`source_field_id`, regla de
   oro nº 1) o una variable del contexto (`source_variable`); las ramas usan
   los operadores de las condiciones (`pickSwitchCase`, puro) y gana la
   primera que coincide; sin ninguna, «En otro caso». Una fuente que ya no
   existe falla con el motivo en vez de tomar «En otro caso» en silencio.
   El log guarda la rama tomada y, en «Probar», el valor y el chequeo de cada
   rama.
3. **`ask_ai`**: un pedido de la cuota con la resolución de ADR-S21 (clave
   de la plataforma con cuota del plan, o la propia; módulo `ai`; reserva
   antes de llamar y devolución si el proveedor no contesta). Lo del registro
   viaja como DATO etiquetado y recortado (600 caracteres por campo, 8.000 en
   total), nunca como instrucción, y sin archivos, botones, vínculos ni los
   campos cuyo nombre parece un secreto (contraseña, token, clave, API key);
   el modelo no tiene herramientas. La respuesta se valida contra el tipo
   pedido (una opción de la lista, un número o una fecha sin ambigüedad, sí o
   no, datos con nombre en JSON): una respuesta que no cumple FALLA el paso
   (y entra al «Si falla» de ese paso). Se reintenta como un paso que llama
   afuera.
4. **`on_error` por paso**: `{mode: stop|continue|retry|steps, retries 1-3,
   if_still_fails, actions, after_steps}` (lectura tolerante; lo no
   configurado es `stop`). El envoltorio vive en el motor alrededor de cada
   paso (`runStep` → `runStepBody`); los contenedores (si/sino, switch) no
   fallan por sí mismos. **Reintentar** sólo en pasos que llaman a otro
   servicio y duerme en el worker entre intentos (3 s, 10 s, 30 s): como cada
   acción corre en SU transacción y la llamada externa va después del commit
   (ADR-S98), no queda ninguna conexión tomada mientras espera. «Probar» no
   reintenta (lo anota). Dentro de «Si falla» no se espera (ni «Esperar» ni
   «Esperar aprobación»).
5. **Decisión: sin configurar, un paso que falla DETIENE la corrida.** Antes
   seguía con los pasos de abajo y la corrida terminaba «Falló»: los pasos
   siguientes corrían con datos que nunca llegaron (un WhatsApp con un link de
   pago que no se creó). Es lo que hacen Zapier, Make y n8n. Quien prefería
   lo de antes elige «Seguir con el resto» en ese paso. Se avisó en la
   novedad, en la guía y en Aprende.
6. **Problemas (ADR-S44).** Una falla manejada («Seguir con el resto» u
   «Hacer otros pasos») deja la corrida en `with_errors` y **resuelve** el
   Problema de la automatización igual que un éxito: la persona ya decidió
   qué hacer con esa falla y avisarle otra vez sería ruido (si quiere un
   aviso, lo arma en «Hacer otros pasos»). Una falla SIN manejar —también la
   que agotó los reintentos y quedó en «detener», o la de un paso dentro de
   «Si falla»— deja `failed` y abre el Problema de siempre. Para el
   vencimiento («por fecha») y la retención, `with_errors` cuenta como una
   corrida que salió (`status <> 'failed'`).

**Addendum v0.1.463 — «Describe la automatización y la armo» (E7).** El editor
de automatizaciones suma un camino en lenguaje natural sobre las mismas piezas
del asistente (ADR-S21):

- **El modelo no escribe.** Tiene UNA herramienta, `submit_automation`, con el
  esquema de `propose_create_automation` más `warnings`. Lo que entrega pasa por
  el MISMO constructor (`StructureTools.buildAutomationDraft`), que traduce slugs
  a ids y valida igual que una propuesta del asistente; si no valida, un único
  reintento con los errores como `tool_result`. El resultado NO se guarda: vuelve
  al editor, donde la persona lo revisa y toca «Guardar» (el `POST`/`PATCH` de
  siempre, con su validación y sus versiones).
- **Borradores tolerantes.** Lo que la IA no puede saber (destinatario, número,
  dato obligatorio de un conector) queda vacío y se avisa en vez de rechazar el
  borrador; si al borrador le falta algo para correr, llega pausado, así
  «Guardar» nunca rebota por `assertRunnable`.
- **Datos vs. pedido.** El texto de la persona es su pedido; el esquema de la
  lista y la automatización actual viajan como datos etiquetados. Los secretos
  de la automatización actual se tapan antes de mandarla y se reponen al volver
  (los que no se pueden reponer se quitan y se avisa).
- **Segundo plano + consulta.** `POST /lists/:l/automations/ai-draft` devuelve un
  id (202) y el navegador consulta `GET …/ai-draft/:id`: la IA puede tardar más
  que el tope de un proxy. El pedido vive 1 h en Redis, es de la persona y la
  lista, y uno en curso se reusa. UN pedido de la cuota por borrador (con la
  clave, el modelo, el esfuerzo y el consentimiento de ADR-S21), devuelto si el
  proveedor falla. Permisos: `manage_automations` + `use_ai_assistant`, módulos
  `automations` y `ai` del plan, y ver la lista entera. Bitácora
  `automation.ai_draft` sin el texto.

**Addendum v0.1.466 — «Comprobar y detener» y «Agregar un comentario» (E9, E10).**

- **`stop_unless` corta como una espera, no como una falla.** Sus reglas son las
  de la condición de cada paso (por slug, el mismo evaluador del «Si / sino») y
  se miran sobre el registro como lo dejaron los pasos anteriores. Si no se
  cumplen, el motor devuelve un `stop` con el motivo: la corrida termina con
  estado de éxito y sin Problema (igual que «Continuar sólo si…» de la espera).
  Dentro de «Repetir por cada vinculado» el `stop` sólo termina ese vinculado
  (el bucle ya ignoraba los `stop` internos y lo cuenta como omitido); en
  cualquier otro lugar, ramas incluidas, termina la corrida. Está exento de
  «Si este paso falla» (`ON_ERROR_EXEMPT_ACTIONS`): no llama afuera ni falla.
- **El comentario de una automatización no tiene persona.** `user_id` 0 (la
  convención de «Sistema») y la marca `metadata.automation = {id, name}`, que
  sólo escribe el servidor: `automation` se suma a
  `RESERVED_COMMENT_METADATA_KEYS`, así una persona no puede firmar como una
  automatización. Las FKs que apuntan a una cuenta (`mentions.author_user_id`,
  `notifications.actor_id`) no se llenan: las menciones avisan por el hub sin
  fila de autor y el aviso sale sin actor. No se edita; lo borra un
  administrador o quien puede editar el registro.
- **Sin bucles.** El evento del hub lleva `fromAutomation` y el despachador no
  dispara «Cuando se agrega un comentario» con él (como `fromAgent`). Nadie
  queda siguiendo el registro por ese comentario.
- **Migrar una empresa** conserva `user_id` 0 en los comentarios sin persona (antes
  tomaban la persona de respaldo) y traduce `metadata.automation.id` a la
  automatización nueva.

**Addendum v0.1.467 — Horario laboral de la empresa y esperas por día
laborable u horario laboral (E8).**

- **El horario es de la empresa** y vive en `tenants.settings.business_hours`
  (sin migración): `week` (7 días, domingo primero, hasta 6 tramos `HH:MM` por
  día; `24:00` cierra el día), `holiday_country` (ISO2 de la lista de festivos
  de la agenda, o `null` = se trabaja los festivos) y `regional_holidays`. Se lee
  con tolerancia (`readCompanyHours`): una semana vacía o rota vuelve a la de
  fábrica. **De fábrica**: lunes a viernes de 8:00 a 17:00 y los festivos del
  país de la zona de la empresa (`holidayCountryForTimeZone`; si la zona no
  corresponde a un país conocido, Colombia). La zona es la de la empresa
  (ADR-S33): el horario no tiene zona propia. Lo ve todo el equipo y lo cambia
  el admin (`PUT /workspaces/current/business-hours`, bitácora
  `workspace.business_hours_change`); `GET …/holidays` da los festivos de un
  año con si cierran.
- **Reglas puras en shared** (`company-hours.ts`): `companyCalendar` arma el
  horario con los festivos ya resueltos (un `Set` de `YYYY-MM-DD`: shared no
  hace red), y sobre él `isCompanyOpen`, `isCompanyWorkday`,
  `nextCompanyOpening` (tramos contiguos o que cruzan la medianoche se
  juntan; llegar justo al cierre es cerrado) y `nextCompanyWorkdayStart`. El
  servidor resuelve los festivos con el MISMO servicio de la agenda
  (`BookingHolidaysService`: calendario oficial de Google con caché y respaldo
  para Colombia); si no se pueden saber, **se calcula sin ellos** y el historial
  lo anota: una espera nunca se traba por eso.
- **Dos modos de «Esperar»**: `business_hours` (si la empresa está trabajando
  sigue en el acto; si no, espera a la próxima apertura) y `business_day` (si
  hoy es día laborable sigue en el acto; si no, espera al próximo día laborable
  a la hora en que abre o a `at_time`). `waitResumeAt` los calcula con el mismo
  tope de un año que el resto, así el editor, «Probar» y el motor dicen lo mismo.
  Si no hace falta esperar, la espera no pausa.
- **«Continuar sólo si…» decide también cuando no hace falta esperar** (antes,
  una espera cuya hora ya había pasado seguía sin mirar la condición): vale
  para los cuatro modos.
- **Un cambio de horario (o de zona) recalcula las esperas en curso**: el
  servicio avisa por `onChange` y `AutomationWaitsService` re-calcula
  `resume_at` de las corridas en espera de esos dos modos (agrupadas por modo y
  hora). Además, al reanudar, la espera se vuelve a revisar con el horario de
  AHORA leído sin caché (con dos procesos, el de los trabajos no se entera al
  instante de un cambio hecho en el otro): si todavía no es momento, vuelve a
  esperar hasta la apertura correcta. Se eligió recalcular (y no dejar la hora
  vieja) porque quien cambia el horario espera que las automatizaciones lo
  respeten desde ya.
- **El asistente, el MCP y «Describir con IA»** reciben el horario de la
  empresa en una línea en el prompt, como la zona, y aceptan los dos modos en
  `propose_create_automation`.
- **Fuera de esta versión**: que el SLA de la mesa de ayuda (ADR-S70) use este
  horario en lugar del suyo (llegó en v0.1.469, addendum de ADR-S70).


### ADR-S48 — Portal con contraseña por empresa, pagos del cliente y formularios verificados (v0.1.289)

**Contexto.** Tercera entrega del «hazlo todo» (carencias de ADR-S45):
formularios por páginas, captcha, confirmación del correo con un clic, entrar al
portal con contraseña y pagar desde el portal. Tres de ellas tocan credenciales
o dinero y necesitan reglas propias.

**Decisión.**
1. **La contraseña del portal NO es la de la cuenta**: vive en
   `portal_credentials (tenant_id, user_id)` (argon2, RLS) y sólo abre la sesión
   del portal de ESA empresa (cookie propia, ADR-S28). La empresa la habilita
   (`settings.portal_auth.password_enabled`); la empresa de la pantalla de
   entrar sale del dominio del portal o de `?empresa=` (el dominio gana). No
   viaja en la migración de empresa y se borra con el último acceso.
2. **El monto de «Pagar» lo decide el servidor**: un campo del diseño del
   portal leído del registro, sólo con conexiones de cobro del equipo. Se reusa
   el link pendiente vigente por el mismo monto con un advisory lock por
   registro y conexión.
3. **Captcha por formulario**, con llaves de la plataforma o de la empresa
   (ganan las de la empresa), secreto cifrado y token de un solo uso. Si faltan
   llaves, el formulario falla ABIERTO con un Problema (ADR-S44): perder
   inscripciones es peor que dejar pasar un robot un rato.
4. **Doble confirmación**: la respuesta ya validada espera en una tabla con RLS
   con búsqueda por hash del token (como `forms.token`); el enlace abre una
   página que confirma por POST —los antivirus de correo abren los enlaces—,
   con consumo atómico; si la confirmación falla, vuelve a quedar pendiente. El
   registro, la automatización y el cupo ocurren recién al confirmar.

**Consecuencias.** Migración 0075 (`form_pending_submissions`,
`portal_credentials`). Las respuestas pendientes y las contraseñas del portal no
viajan al migrar una empresa. El formulario público sigue sin modo oscuro (es
una superficie que diseña la empresa) y el link de pago que queda obsoleto por
un cambio de saldo vence solo (7 días); el botón crea uno nuevo.


### ADR-S49 — Visor servido por el servidor, tiempo como derivado e hilos de un nivel (v0.1.291)

**Contexto.** Quinta entrega del «hazlo todo» (carencias de ADR-S45): historial
por campo con restaurar, reacciones e hilos en comentarios, vista previa de
adjuntos y registro de tiempo. Dos de ellas chocaban con decisiones previas: la
CSP del SPA (`default-src 'self'`) no deja que pdf.js ni un `<video>` lean un
archivo del bucket de la empresa (ADR-S36, otro origen), y el tiempo no es un
valor que alguien escriba en `data`.

**Decisión.**
1. **El visor pide `preview=1` y el API sirve los bytes** —también los que
   están en el bucket de la empresa— con rangos (206/416). Así `connect-src` y
   `media-src 'self'` alcanzan y la CSP no se abre a otros orígenes; `dl=1`
   fuerza `attachment`. Inline sólo lo que no ejecuta (imágenes, PDF, video,
   audio, y texto como `text/plain`), siempre con nosniff + CSP sandbox; HTML,
   SVG y XML nunca. El SVG se dibuja desde un Blob en un `<img>`.
2. **«Tiempo registrado» es un derivado** (`time_tracked`): una subconsulta SQL
   sobre `time_entries` (minutos de entradas cerradas) inyectada como la de
   lookup/rollup, así filtra, ordena y suma sin vivir en `data`. Un cronómetro
   en curso no suma hasta detenerse, y hay UNO por persona (índice único
   parcial).
3. **Hilos de un nivel; la visibilidad la decide el raíz**: responder a una
   respuesta cuelga del mismo raíz, y una respuesta jamás puede ser más
   visible que su raíz (el portal nunca ve una respuesta a algo interno).
4. **Restaurar es una edición más**: pasa por el PATCH normal (validación, ACL,
   actividad, automatizaciones) y lo que ya no es válido se explica en vez de
   intentarse.

**Consecuencias.** Migración 0077. Un raíz borrado con respuestas queda como
«Comentario eliminado» (borrar lo que otros respondieron no es decisión de quien
escribió el primer mensaje). Los comentarios siguen sin adjuntos propios.


**Addendum v0.1.508 (I11) — hoja de horas semanal con aprobación.** La semana
(lunes a domingo, en la zona de la empresa) se arma desde `time_entries`: no se
guarda la grilla. Lo nuevo es `timesheet_weeks` (migración 0147, RLS): una fila
por persona y semana enviada, con su estado (`submitted` / `approved` /
`rejected`), el total al enviarla y la decisión. Aprueban un admin o un manager
(la propia, sólo un admin); avisa con el tipo `approval` (evento `timesheet` del
hub; sin registro, lleva a Mi trabajo → Horas). Una semana APROBADA queda
cerrada: `assertTimesheetOpen` rechaza (409) agregar, cambiar o borrar tiempo de
esa persona en esos días; rechazarla la reabre. Entra en `deleteTenant` y en la
migración de empresa (con el mapa de usuarios).

### ADR-S50 — Tableros hacia afuera: enlace público con el acceso de quien publica y envío programado (v0.1.292)

**Contexto.** Última entrega del «hazlo todo» (carencias de ADR-S45): barras
apiladas, tabla dinámica, descargar un widget, enlace público del tablero y
envío programado por correo. Hasta acá un tablero sólo se veía con sesión, y se
pidió mostrarlo fuera del equipo (en un sitio, a un socio) y recibir un resumen
periódico — sin que eso abra datos que quien comparte no puede ver.

**Decisión.**
1. **Un solo modelo de reporte** en shared (`dashboard-report/`,
   `buildWidgetReport`): lo usan el PNG y el CSV del navegador y el correo y el
   PDF del servidor, así lo que se descarga, lo que se envía y lo que se ve
   coinciden. La segunda dimensión (series apiladas, tabla dinámica) sale del
   agrupado en dos niveles de ADR-S46, con tope y «Otros» por eje.
2. **El enlace público es un token opaco** en una tabla sin RLS (como las
   listas públicas, ADR-S14). Los datos se calculan con el acceso ACTUAL de
   quien publicó, re-resuelto en cada pedido: si lo pierde (se va, se
   desactiva su cuenta, pasa a rol cliente), o el token es desconocido, venció,
   se regeneró o la empresa está archivada, la respuesta es el mismo 404 opaco.
   Al tablero público sólo viajan los campos que usan sus widgets; los widgets
   de tabla exponen filas y la interfaz lo advierte antes de publicar.
3. **La página pública es una entrada propia de vite** servida por el API con
   su propia CSP y `frame-ancestors` por dominio (no usa frameGuard: está hecha
   para insertarse). Reusa los widgets de la app con los datos y las
   definiciones de campos sembrados en caché, sin tocar la API del equipo. El
   API lee el HTML del release (`<release>/web/cloud-public/index.html` o
   `WEB_DIST_DIR`); sus JS/CSS salen de `/assets/*`, que el proxy ya sirve, así
   que no hay que tocar Caddy ni nginx.
4. **Envío programado**: un scheduler de BullMQ por suscripción, en la zona
   propia o la de la empresa (ADR-S33), re-registrado al arrancar y al cambiar
   la zona. Destinatarios = miembros que ven el tablero + correos externos,
   tope 25, un correo por persona. Respeta la cuota de correos (ADR-S18) y el
   solo-lectura (ADR-S09), y una falla es un Problema (ADR-S44). El PDF es
   vectorial: los SVG del modelo van a pdfmake con las fuentes embebidas.
5. **Migrar una empresa** no lleva tokens públicos (se emiten nuevos) y los
   envíos llegan pausados, para no duplicar correos con el servidor de origen.

**Consecuencias.** Migración 0078 (`public_dashboards`, `dashboard_subscriptions`).
Publicar equivale a mostrar lo que ve quien publica, así que perder acceso apaga
el enlace solo. Pendientes: que un destinatario externo pueda darse de baja él
mismo, y que el asistente/MCP publique o programe envíos.

### ADR-S51 — Elegir antes de editar: la tabla con el modelo de las hojas de cálculo (v0.1.294)

**Contexto.** ADR-S46 sumó rango, copiar/pegar, rellenar y deshacer, pero dejó
el click que edita de v0.1.74. El usuario reportó que copiar y pegar "no se
entiende", que no había menú que dijera que se puede copiar o cortar y que en
algunos campos daba error sin validación. Reproducido: con el editor abierto al
primer click, Ctrl+C/V iban al input o al popover (se copiaba el valor crudo,
un select no copiaba nada y pegar un bloque en un número no hacía nada).

**Decisión.**
1. **Un click elige; editar es un gesto aparte** (segundo click, doble click,
   Enter/F2 o escribir, con lo tecleado reemplazando el valor), como Excel,
   Sheets, Airtable y la vista Tabla de ClickUp. Revierte el «un click edita» de
   v0.1.74 sólo DENTRO de las tablas de registros: con el portapapeles, el
   rango y el menú de celda, el click que edita le roba las teclas a la tabla.
   La casilla, las estrellas y el nombre (abre el registro) conservan su click.
   Un almacén externo por tabla (`GridEditStore`) decide qué celda edita y cada
   celda se suscribe por su clave; los selectores (opción, fecha, persona,
   relación) los abre la tabla y devuelven el foco al cerrarse.
2. **Pegar se revisa antes de escribir** cuando algo no entra, en vez de
   aplicar lo que se pueda y callar el resto: diálogo con cada celda y su
   motivo, crear opciones faltantes (`manage_fields`) y crear registros con las
   filas sobrantes. Los registros creados al pegar son parte del mismo paso de
   deshacer, que los borra con `expect` (no pisa lo que alguien cambió).
3. **Cortar** existe: marca punteada hasta pegar o Esc; el origen se vacía al
   pegar, en el mismo paso de deshacer.
4. **«Sin repetidos» lo exige el servidor** en alta, edición e import (un
   candado de transacción por lista+campo+valor normalizado), no sólo la
   interfaz: hasta acá era una casilla que nadie validaba.
5. **Altas y bajas en lote** (`POST /records/batch`, `/batch-delete`): cada
   fila por `RecordsService`, el límite del plan se consulta para el lote
   entero, errores por fila sin abortar el resto y un solo evento realtime.

**Consecuencias.** Sin migración. La tabla editable de la ficha (sin almacén)
sigue con el click que edita. Fuera de alcance: pegar archivos, un rango que
cruce grupos en la vista agrupada, rellenar hacia arriba o de lado, y crear
filas al pegar en la vista agrupada (quedarían en otro grupo).

**Addendum (v0.1.295).** El modelo de hoja de cálculo es el default, pero
«Editar con un click» es una preferencia **de la vista** (`single_click_edit`):
quien la enciende vuelve al click que edita (v0.1.74) en esa vista, sin tocar
las demás. Con el modo encendido el click derecho sigue eligiendo sin editar y
Mayús + clic o arrastrar arman el rango, así copiar y pegar no se pierden. Y
mientras el menú contextual está abierto la selección se sigue pintando aunque
el foco esté en el menú: el menú actúa sobre ella y tiene que verse.

### ADR-S52 — Papelera: borrado lógico oculto por la RLS con `app.trash` (v0.1.296)

**Contexto.** Borrar una lista, un campo, una vista, una automatización o un
tablero era definitivo y arrastraba en cascada todo lo de adentro; un registro
se borraba de forma lógica pero sin forma de recuperarlo desde la interfaz.

**Decisión.**
1. `deleted_at`/`deleted_by` en `lists`, `fields`, `saved_views`,
   `automations` y `dashboards` (los registros ya tenían `deleted_at`; ganan
   `deleted_by`). Sin FK en `deleted_by`: el sistema y la IA borran sin fila de
   usuario.
2. La policy `tenant_isolation` de esas cinco tablas oculta la fila borrada
   salvo que la transacción haya hecho `set_config('app.trash','on', true)`.
   Sólo el módulo `trash` (listar, restaurar, purgar) enciende ese modo
   (`enterTrashMode`/`inTrashMode`). Así todas las lecturas existentes tratan lo
   borrado como inexistente sin cambios; la conexión base (superusuario) no
   pasa por la RLS y sus barridos filtran `deleted_at IS NULL` a mano.
3. Borrar una lista marca con el mismo `now()` sus campos, vistas,
   automatizaciones y registros vivos; restaurar devuelve lo que tiene ese mismo
   instante (lo borrado antes queda en la papelera).
4. Unicidad de slugs y de «por defecto» sólo entre lo vivo (índices parciales);
   restaurar resuelve el choque con un sufijo.
5. Purgar = el borrado definitivo de antes, en tandas, con limpieza de archivos
   sin referencias; un job diario purga lo que pasó `TRASH_RETENTION_DAYS`
   (30). Retención por plan prevista en un único punto (`retentionDays()`).
6. Restaurar: quien lo borró o un admin, con las capacidades del tipo y el ACL
   de la fila; límites del plan al restaurar.

**Consecuencias.** Una lista sincronizada con una tienda no va a la papelera
(hay que dejar de sincronizarla). La migración entre empresas no exporta lo
borrado; `deleteTenant` sigue borrando todo. Comentarios, formularios,
plantillas de documento, carpetas y conexiones siguen borrándose para siempre.
Regla para quien toque estas tablas: una lectura por la conexión base debe
filtrar lo borrado; una operación que necesita verlo usa el modo papelera.

### ADR-S53 — Kanban para ventas: bundle del tablero y ajustes en la vista (v0.1.297)

**Contexto.** El kanban traía hasta 200 registros por el listado plano y
contaba en el navegador: con más tarjetas las cantidades mentían y no había
totales por columna, que es lo primero que mira quien lleva un embudo de
ventas.

**Decisión.**
1. Un endpoint propio, `GET /lists/:l/records/kanban-bundle`, devuelve en UNA
   request columnas (orden del catálogo, «Sin valor» al final), carriles y
   celdas con `{count, total, records, has_more}`. Los números salen de
   `AggregateService.boardStats` (una consulta GROUPING SETS sobre lo que
   coincide con la vista: filtros, búsqueda, ACL, primer nivel); las tarjetas,
   de una ventana `row_number()` por celda con tope propio (`limits`) para
   «Mostrar más» — sin offsets, así una tarjeta que se mueve no se duplica.
   Topes: 25 por tanda, 500 por celda, 300 celdas cargadas, 100 columnas y 50
   carriles.
2. Los ajustes viven en `saved_views.config` (`kanban_*`, schema compartido):
   límites y reglas como arrays `{column, …}` para que el re-mapeo por
   convención (`*_field_id(s)`) no confunda claves con ids. Sin migración.
3. Las reglas al mover son de interfaz: piden los campos vacíos al cambiar de
   columna y escriben por el PATCH normal; el servidor no las conoce.
4. Un carril oculto por ACL o un campo de total no numérico u oculto se
   ignoran (el tablero carga); un `lane_by` explícito inválido es 400.
5. Táctil: sin arrastre, «Mover a…» desde el menú de la tarjeta.

**Consecuencias.** El tablero cuesta una request y tres consultas sin importar
cuántas columnas o carriles tenga; sumar una métrica nueva es agregar una
expresión en `boardStats`. Fuera de alcance: orden manual dentro de la columna,
columnas por multi_select o fecha (una tarjeta en varias columnas rompe el
arrastre) y notación compacta de montos.

### ADR-S54 — Autorización de tratamiento de datos personales (Ley 1581 de 2012) (v0.1.298)

**Contexto.** Los formularios públicos y el portal recogen datos personales. La
ley colombiana exige una autorización previa, expresa e informada, conservar la
prueba y permitir que el titular la revoque.

**Decisión.**
1. **Configuración** en `tenants.settings.data_consent`: activada,
   responsable, finalidades, plantilla (`null` = la sugerida), etiqueta de la
   casilla, pedirla en el portal y versión vigente. Al guardar un texto
   distinto se crea una fila en `data_consent_versions` con número correlativo
   **por empresa** (sobrevive a migrar la empresa), la copia armada del texto y
   su SHA-256. Lo publicado es siempre esa copia.
2. **Evidencia** en `data_consents` (RLS): versión, huella, origen (formulario
   o portal), formulario, lista, registro, usuario, correo y nombre del
   titular, fecha, IP y navegador, y el retiro (fecha, canal, IP, nota, quién
   lo registró). Se inserta **antes** que el registro y se descarta si el
   registro falla: nunca quedan datos sin su autorización.
3. **Retiro**: enlace firmado `tenant.ref.hmac` con una referencia aleatoria
   guardada (así un correo posterior puede volver a incluirlo); GET informa y
   POST retira, por los antivirus de correo. Desde el portal se retira todo lo
   del titular en esa empresa. No se borra información: la empresa decide
   sobre la supresión.
4. **Portal**: todo endpoint de `/portal/*` que use el acceso exige la versión
   vigente aceptada; quedan exentos ver, aceptar y retirar la autorización, y
   salir.
5. **Migración de empresa**: la evidencia viaja re-mapeada porque es la prueba
   legal; el enlace de retiro no (apunta al servidor anterior).

**Consecuencias.** Cada empresa tiene prueba por aceptación y por versión
exacta del texto. Cambiar el texto vuelve a pedirlo en el portal, pero no
invalida autorizaciones de formularios ya dadas. La plantilla es un punto de
partida, no asesoría legal: la interfaz lo dice. Fuera de alcance: borrar datos
al retirar, casillas por finalidad, datos sensibles o de menores aparte,
autorización para datos cargados por el equipo y leyes de otros países.

### ADR-S55 — Campos que llena la app y reglas de campo (v0.1.300)

**Contexto.** Hacía falta un código legible por registro (TCK-0001), saber quién
creó o cambió algo, y reglas de negocio por campo (valor inicial, formato,
rango, obligatorio condicional) sin escribir automatizaciones.

**Decisión.**
1. El ID automático lo asigna un **trigger de Postgres** (BEFORE INSERT/UPDATE
   en `records`) con un contador por (campo, año) en `autonumber_counters`
   (RLS), bloqueado con `INSERT … ON CONFLICT DO UPDATE`. Así ningún camino de
   alta, presente o futuro, puede saltearlo, y la atomicidad la da la fila del
   contador. El número se guarda como **texto en `data`** (busca, filtra y
   exporta sin código especial) y no cambia nunca; sólo la migración de empresa
   conserva el que trae (marca de sesión `app.keep_autonumber`). La función SQL
   `imcrm_autonumber_text` tiene una gemela en TS (`formatAutonumber`) cubierta
   por un test de paridad. El trigger sólo mira campos vivos: un ID automático
   en la papelera (ADR-S52) no numera, y al restaurarlo se numera lo creado
   mientras tanto con el mismo contador.
2. Las columnas de sistema son **cuatro tipos** (`created_at`, `updated_at`,
   `created_by`, `updated_by`) sin valor en `data`: se leen de la fila en cada
   respuesta y el QueryBuilder y el motor de agregados las compilan como
   expresión inyectada; se muestran como fecha y hora o persona
   (`valueBaseType`). Columna nueva `records.updated_by` (0 = sistema). Cuatro
   tipos y no uno con config porque front y back deciden casi todo por
   `field.type`.
3. Valor por defecto y validaciones viven en `field.config` (`default_value`,
   `validation`) y se aplican con funciones puras de shared en el navegador y
   en el servidor; así viajan solos en plantillas, al duplicar y al migrar.
   «Obligatorio si» referencia el campo por `field_id`, que plantillas y
   migración re-apuntan.
4. Expresión regular propia: análisis estático al guardar y, al aplicarla,
   anclada, sobre ≤200 caracteres y cacheada. Un patrón sin analizar no se
   ejecuta.

**Consecuencias.** Cada escritura en `records` paga una consulta indexada a
`fields` (unos 0,06 ms por fila sin ID automático y 0,27 ms con él); §13 sigue
en presupuesto. Las reglas nuevas no bloquean registros viejos: «obligatorio
si» se evalúa en una edición sólo si cambió el campo o su condición. Un ID
automático no se convierte desde otro tipo: se crea.

### ADR-S56 — Calendario: bundle por rango, configuración en la vista y horas en la zona de la empresa (v0.1.301)

**Contexto.** El calendario usaba el listado plano: cortaba en 200 registros, no
contaba lo que quedaba afuera, no veía los eventos que empezaban antes del mes y
dibujaba en la zona del navegador.

**Decisión.**
1. **Endpoint propio por rango** (`calendar-bundle`, ≤100 días): una consulta
   con un CTE por fuente — casts tolerantes, tramo calculado en la zona de la
   empresa (un fin exclusivo a medianoche no suma un día), `generate_series` por
   día y `row_number()` para los primeros N, más `count(*)` del día — con tope
   de 4.000 filas y `truncated`. Un prefiltro textual (`left(valor,10) COLLATE
   "C"`, con margen de 2 días para fecha y hora) descarta antes de convertir.
2. **Configuración en `saved_views.config`** (claves `calendar_*`, schema
   compartido, sin migración). Los campos siguen la convención `*_field_id`,
   así el blueprint y la migración de empresa los re-mapean solos.
3. **El tramo se calcula igual en los dos lados**: `calendarEventSpan` en shared
   reproduce la regla del SQL.
4. **Estirar** escribe en el campo de fin o en un campo Duración; sin ninguno no
   se puede (no hay dónde guardarlo). Mover corre el fin con el inicio.
5. **Edición** por el `PATCH` en lote con `expect`: el deshacer no pisa cambios
   ajenos (409).
6. **Zona horaria**: la de la empresa, después la del navegador, después UTC.
   Una fecha sin hora nunca se convierte.

**Consecuencias.** Lo que se ve, lo que se cuenta y lo que se guarda coinciden.
Las ocurrencias proyectadas de las recurrencias quedan fuera (sólo el icono), y
en el celular no hay vista semana.

### ADR-S57 — Dependencias entre registros y vista Gantt (v0.1.302)

**Contexto.** Hacía falta decir «esto bloquea aquello» y ver el trabajo en el
tiempo (opciones A8 y B1 del estudio). Un campo `relation` no alcanza: no tiene
dirección ni desfase y no impide ciclos.

**Decisión.**
1. **Tabla `record_dependencies`** (`tenant_id`, RLS forzada) con lista y
   registro en cada punta, `lag_days` y única por par. Hoy se exige la misma
   lista; abrirlo a otra lista es levantar una validación. **Sin ciclos**:
   búsqueda en el grafo de la lista bajo un candado por lista, y error con el
   camino. ACL: ver las dos puntas y editar el bloqueado; un estado oculto para
   el rol cuenta como abierto. Papelera: la dependencia queda inerte mientras
   alguna punta esté borrada; la purga la borra en cascada.
2. **«Terminado»** es el criterio de «Mi trabajo». El aviso al cerrar lo hace el
   cliente; el servidor no bloquea el cierre, sólo informa (`blocked_by_open`).
3. **Reprogramación** = ajuste de la lista (`settings.dependencies`:
   `reschedule`, `start_field_id`, `end_field_id`, pide `manage_lists`). Al
   cambiar el fin efectivo, el mismo delta se aplica a los dependientes en la
   transacción de la edición, por niveles, con candados en orden de id, topes de
   200 registros y 50 eslabones, ACL y reglas de la tienda; deja actividad,
   dispara automatizaciones y devuelve `rescheduled`.
4. **Gantt** = tipo de vista con su config en la vista (`gantt_*`). Un endpoint
   de bundle por ventana de fechas con margen (lo que cruza el rango, lo sin
   fecha, las subtareas y las aristas) en un solo pedido. Línea base por vista
   (`gantt_baselines` + `gantt_baseline_items`, RLS, `manage_views`). PDF
   vectorial con pdfmake en el servidor.
5. **Cliente**: lienzo fijo de ±1830 días, filas virtualizadas, arrastre
   optimista con pila de deshacer y celular de sólo lectura («Mover fechas…»).
6. **Asistente/MCP**: una herramienta puede pedir una de varias capacidades
   (`propose_set_dependencies` con `edit_records` o `edit_own_records`).
   Calendario y Gantt comparten `color_by`/`color_field` en el vocabulario del
   asistente y cada builder acepta sólo los valores de su vista.

**Consecuencias.** Las dependencias viajan en plantillas, duplicar lista y
migración de empresa con re-mapeo de ids. Migración 0082.

**Alternativas descartadas.** Modelar la dependencia como campo `relation` (sin
dirección, desfase ni regla de ciclos); calcular el Gantt con el listado plano
(N+1 y sin ventana); guardar la reprogramación en la vista (es una regla de la
lista y afecta a todas las vistas).

### ADR-S58 — Campo «Botón»: acciones sobre un registro que ejecuta el servidor (v0.1.303)

**Contexto.** Los usuarios repetían a mano gestos sobre un registro (escribir
por WhatsApp, marcar como pagado, emitir la cuenta de cobro). Las
automatizaciones sólo reaccionaban a eventos, no a una intención explícita.

**Decisión.**
1. **Tipo `button` sin valor.** Su config vive en `field.config`
   (`buttonConfigSchema`): apariencia, acciones ordenadas (`open_url`,
   `update_fields`, `run_automation`, `generate_pdf`), `confirm`, `disabled_if` +
   `disabled_reason`, `roles` y `portal_run_automation`. Las referencias
   terminan en `field_id`, `document_template_id` o `automation_id`, así el
   blueprint y la migración de empresa las re-mapean por convención.
2. **Lógica pura en shared**, compartida por la interfaz y el servidor: estado
   deshabilitado (en la zona de la empresa), qué va en lote y qué impide
   funcionar en el portal.
3. **Presionar es siempre una llamada al servidor**, que re-chequea rol,
   edición, condición, ACL y tienda, y ejecuta las acciones en orden frenando
   ante la primera falla. Los cambios van por `RecordsService.update`; las
   automatizaciones se encolan con el disparador `button_pressed` (filtrable
   por botón) y su estado se consulta por `press_id`.
4. **Enlaces** armados y validados DESPUÉS de resolver las variables: sólo
   https/mailto/tel, valores codificados, teléfono normalizado; el navegador los
   abre sin `opener`.
5. **Lote**: sólo botones sin enlace ni descarga, tandas de 50, fila por fila.
6. **Portal**: endpoint propio; variables limitadas a lo visible, campos
   editables del portal, plantillas publicadas y automatizaciones sólo con
   permiso explícito. El servidor manda el estado calculado y sólo la parte
   visual de la config, y oculta el botón que no puede funcionar.

**Consecuencias.** Sin migración. El botón no se ordena, filtra, agrupa, suma,
exporta ni escribe, y no es columna del Gantt. Una plantilla o automatización
usada por un botón no se borra. La actividad registra cada presión, con la
falla si la hubo.

**Alternativas descartadas.** Ejecutar las acciones en el navegador (el permiso
no se delega al cliente); guardar el enlace resuelto o un valor en
`records.data`; botones en kanban y tarjetas (próxima entrega).

### ADR-S59 — Campo «Fórmula»: lenguaje propio, evaluador único y SQL sólo si es idéntico (v0.1.304)

**Contexto.** El calculado (`computed`) ofrece 8 operaciones fijas; los clientes
piden fórmulas de hoja de cálculo (condiciones, textos, fechas, días hábiles).

**Decisión.**
1. Lenguaje en español con alias en inglés, gramática de hoja de cálculo
   (operadores `+ - * / ^ %`, `&` para unir, comparaciones) y 49 funciones. El
   catálogo vive en `packages/shared/src/formula`.
2. Referencias por ID (`{#id}` en la config; `labels` con la última etiqueta
   para explicar un campo borrado). Se muestran y se escriben por nombre y se
   traducen al guardar. En blueprints viaja `{@slug}`.
3. Un solo lector/evaluador puro (shared) para la vista previa y la lectura en
   el servidor. Nunca se persiste el resultado. Topes: 50.000 pasos, 50 ms y
   100 KB de texto.
4. Compilación a SQL (`formula-sql.ts`) SÓLO cuando reproduce exactamente al
   evaluador; si no, la fórmula no filtra, ordena ni suma y el DTO lleva
   `sql_reason`. Los valores viajan como parámetros (regla de oro nº 4).
5. Tipo de resultado inferido o elegido (number, currency, percent 0-100,
   duration, text, date, datetime, checkbox); la interfaz la trata como ese
   tipo.
6. Errores por fila en `formula_errors` → «#ERROR» con el motivo.
7. ACL: una fórmula que depende (transitivamente) de un campo oculto queda
   oculta. Ciclos prohibidos. Papelera: el campo borrado da #ERROR con su
   nombre y la fórmula se recupera al restaurarlo. Un campo sin valor (Botón)
   no se puede usar.

**Consecuencias.** Sin migración. Lo que no compila a SQL (días hábiles,
regex, formato de fecha, multi_select, personas, lookups multi-valor) se
muestra pero no se puede filtrar ni sumar. Agregar una función obliga a
decidir su traducción a SQL o dejarla fuera de forma explícita.

**Alternativas descartadas.** Persistir el resultado en `records.data` (habría
que recalcular en cascada en cada escritura); evaluar con `eval` o una
librería de hojas de cálculo (sin control de topes ni de SQL equivalente);
funciones que agreguen listas vinculadas dentro de la fórmula (ya existen
rollup y lookup).

### ADR-S60 — Modelos del asistente: catálogo del proveedor y «el más reciente» (v0.1.305)

**Contexto.** El asistente (ADR-S21) y los campos con IA (ADR-S41) usaban una
lista fija de modelos en `shared` y decidían cómo pedir el pensamiento por el
nombre del modelo. Cada modelo nuevo de Anthropic exigía un release, y los
modelos actuales cambiaron reglas que rompen pedidos viejos: rechazan el
pensamiento con presupuesto fijo (400) y atan cada bloque de pensamiento al
modelo, a la cuenta y al prefijo exacto de la conversación (en cuentas nuevas,
reenviar un bloque cuyo prefijo cambió es un 400).

**Decisión.**
1. **Catálogo por clave**: `GET /v1/models` con la clave que se va a usar
   (plataforma o empresa), en Redis bajo un hash de la clave, fresco 12 h,
   conservado 30 días. Si el proveedor falla se usa lo último conocido y no se
   reintenta en cada pedido (5 min). Sin catálogo y con «el más reciente», el
   asistente no está disponible y lo dice (`models_unavailable`).
2. **Se guarda una elección**, no un modelo: `auto:<familia>` (resuelto en
   cada pedido: el de versión más alta de la familia) o un id fijo. La familia
   y la versión se leen del patrón del id (`claude-<familia>-<mayor>[-<menor>]`);
   lo que no lo sigue (previews) nunca se elige solo. Un id fijo que el
   catálogo ya no tiene se reemplaza por el más reciente de su familia y se
   avisa. Lo que guardaban versiones anteriores pasa a `auto:<familia>`.
3. **El pedido se arma por capacidades declaradas** (`capabilities` del
   catálogo): adaptativo + `effort` si existe, presupuesto fijo si es lo único
   que acepta, nada si no piensa. Sólo si el proveedor no las informa, una regla
   por versión.
4. **Los turnos terminados viajan sin pensamiento** (`prepareHistoryForNewTurn`):
   entre turnos cambian el sistema, el recorte del historial, el modelo y la
   clave. Dentro del bucle de herramientas se reenvía intacto.
5. **Campos con IA**: la calidad rápida es `auto:` de la familia económica; en
   modelos que piensan igual, esfuerzo `low` y margen de tokens.
6. El código y los tests no fijan modelos concretos: todo sale del catálogo
   (los tests usan ids inventados).

**Consecuencias.** Un modelo nuevo se usa el día que Anthropic lo publica, sin
release. Una familia nueva aparece sola en el selector. Se pierde el
pensamiento entre turnos (el modelo no reutiliza su razonamiento de un mensaje
anterior; sí ve sus respuestas). Una actualización automática puede cambiar el
comportamiento del asistente sin aviso — quien necesite estabilidad fija una
versión.

**Alternativas descartadas.** Seguir con una lista fija actualizada en cada
release (justo lo que el usuario pidió evitar); alias del proveedor tipo
«latest» (no existen para todas las familias); `drop_block` del beta de
vinculación de pensamiento (depende de un beta y de qué modelos lo aceptan;
quitar el pensamiento de turnos terminados funciona con todos).

### ADR-S61 — Nivel de esfuerzo del asistente: lo fija quien paga la clave (v0.1.306)

**Contexto.** El asistente pedía siempre esfuerzo `medium` (ADR-S60). La API
ofrece cinco niveles (`low`, `medium`, `high`, `xhigh`, `max`): más esfuerzo da
respuestas más cuidadas en pedidos complejos, pero más lentas y con más tokens.
No todos los modelos aceptan todos los niveles. Y la cuota mensual del plan
cuenta PEDIDOS, no tokens: si una empresa que usa la clave de la plataforma
eligiera `max`, el costo extra lo pagaría el operador sin que la cuota lo note.

**Decisión.**
1. **La plataforma fija el nivel** (`platform:ai.effort`, default `medium`, el
   comportamiento anterior). Vale para toda empresa que habla con la clave de
   la plataforma.
2. **Una empresa elige el suyo sólo mientras usa su propia clave**
   (`tenants.settings.ai.effort`, `null` = el de la plataforma). Guardarlo sin
   clave propia usable responde 400 `ai_effort_requires_own_key`; se valida
   contra el estado resultante, así cargar la clave y elegir el nivel en el
   mismo guardado vale. Si después quita la clave (o la plataforma deja de
   permitir claves propias), lo guardado se conserva pero se ignora: manda el
   de la plataforma.
3. **Se ofrecen sólo los niveles del modelo**: el catálogo trae
   `capabilities.effort.<nivel>` y se guarda `effort_levels`. Sin ese detalle se
   asume el juego habitual (sin «muy alto»). Un nivel que el modelo no tiene se
   ajusta al más cercano y, ante un empate, al menor (`clampAiEffort`), y la
   interfaz lo avisa. Un modelo sin esfuerzo no lo recibe y el selector lo dice.
4. **El tope de salida crece con el esfuerzo** (16k / 24k / 32k): el
   pensamiento cuenta dentro del tope.
5. Los campos con IA siguen en `low` (una respuesta corta por registro) y el
   botón «Probar» también; ambos se ajustan al nivel más cercano si el modelo
   no tiene `low`.

**Consecuencias.** El operador controla su gasto; la empresa que paga su clave
decide su calidad. Cambiar el nivel invalida la caché del prompt de la
conversación en curso (es un parámetro de primer nivel), igual que cambiar el
modelo. El estado del asistente informa el nivel efectivo (`effort`), y el
panel lo muestra junto al modelo.

**Alternativas descartadas.** Dejar que toda empresa elija (el operador
pagaría el esfuerzo alto con la cuota contando igual); contar tokens en la
cuota (cambia el modelo comercial de ADR-S21 y no era el pedido); un nivel por
persona (la decisión de costo es de quien paga la clave, no de cada usuario).

---

### ADR-S62 — Carga de trabajo por persona (v0.1.307)

**Contexto.** Con listas de tareas, tickets o proyectos asignadas por un campo
Persona no había forma de ver, de un vistazo, quién está sobrecargado y quién
tiene espacio, ni de redistribuir trabajo sin abrir registro por registro.

**Decisión.**
1. Tipo de vista `workload` (config `workload_*` en `saved_views.config`, schema
   en shared): campo Persona obligatorio, fechas (inicio y fin, o una sola),
   medida (`count` / `estimate` / `time`), campo y unidad de la estimación, zoom
   (`day`/`week`/`month`), personas elegidas (`workload_user_ids`), «Sin
   asignar» y «ocultar terminados».
2. Cálculo en el servidor con un bundle (`GET /lists/:l/records/workload-bundle`)
   de tres consultas: ítems con su tramo en la zona de la empresa, registros sin
   fecha por persona y tiempo por persona y día. Corre dentro de
   `RecordsService.readScoped`, que expone el mismo contexto de lectura del
   listado (filtros, búsqueda, alcance del ACL, campos ocultos de SEC-36 y
   reloj), así no se duplican reglas.
3. Reparto puro en shared (`workloadItemLoad`): «registros» = 1 por período
   activo; «esfuerzo» = estimación ÷ días hábiles del tramo COMPLETO (o de
   calendario si no tiene ninguno), sumado por período. El mismo código hace la
   reasignación optimista del front: lo que se ve al arrastrar coincide con lo
   que recalcula el servidor.
4. Capacidad por persona en `memberships.settings.capacity` (horas por día y
   días laborables, o registros por semana; default 8 h de lunes a viernes y 10
   por semana), con merge atómico de jsonb, editable con `edit_records`,
   auditada y avisada por realtime. Nivel por celda: vacío / con espacio /
   cerca (≥85 %) / por encima.
5. «Ocultar terminados» usa el criterio de «Mi trabajo»; si el estado está
   oculto para el rol no se aplica (no sirve de oráculo) y el bundle lo informa.
6. Reasignar es una edición común del campo Persona (`PATCH .../records/batch`
   con `expect`): ACL, reglas de la tienda, actividad y automatizaciones como
   cualquier cambio, y deshacer no pisa un cambio posterior.
7. Topes: 400 días de rango, 20.000 filas leídas, 3.000 ítems devueltos y 500
   personas; si se pasan, la vista lo informa.

**Consecuencias.** Sin migración ni tablas nuevas. El filtro por equipo se
enchufa traduciendo el equipo a `users` / `workload_user_ids`. Queda fuera
arrastrar en el tiempo (para eso está el Gantt), la capacidad por día puntual
(vacaciones) y las recurrencias proyectadas.

---

### ADR-S63 — Aprobaciones (v0.1.309)

**Contexto.** Gastos, descuentos, contratos y compras necesitan un visto bueno
antes de seguir, a veces de varias personas en orden. Hasta acá se resolvía con
un campo Estado que cualquiera con permiso podía cambiar: no quedaba rastro de
quién aprobó, no había avisos, ni forma de que una automatización esperara la
decisión.

**Decisión.**
1. **Modelo** en tres tablas con RLS (migración 0083): `approval_flows` (la
   configuración de la lista: pasos en serie, cada uno con aprobador `users` /
   `role` / `team` / `field` y modo `any` / `all`, más `on_approve`,
   `on_reject`, `allow_resubmit` y `self_approval`), `approval_requests` (la
   COPIA de la config al pedir: cambiar el flujo no altera las pendientes;
   índice único parcial, una pendiente por flujo y registro) y
   `approval_decisions` (una fila por persona y paso). Referencias por id con
   las convenciones del re-mapeo.
2. **El aprobador se resuelve en vivo en cada decisión**, en un único punto
   (`resolveApprovers`): si el campo Persona cambió, decide el valor de ahora;
   se excluye a quien pidió salvo `self_approval` (si no, bastaría ponerse de
   «Jefe» para autoaprobarse); se exige poder ver el registro. El rol usa los
   roles base; el equipo se conecta con `setTeamMembersResolver`.
3. **Concurrencia**: la decisión lee la solicitud con `FOR UPDATE` y trae el
   paso que se vio; si cambió, 409 `approval_step_changed`. En «todos» las
   aprobaciones se encolan; en «cualquiera» la segunda recibe el 409 y un doble
   clic no aprueba el paso siguiente.
4. **Correo**: los botones llevan a la app (`/#/approvals/:id?d=approve|reject`),
   que confirma con la sesión de la persona. Sin token en el enlace y nunca se
   decide en un GET: un correo reenviado no aprueba nada.
5. **Campo derivado `approval`**: el estado de la última solicitud (de un flujo
   o de cualquiera) por subconsulta correlacionada con índice
   `(record_id, id DESC)`; filtra, ordena, agrupa y entra en agregados y
   exportación con la maquinaria de lookup/rollup. `approval_pending` viaja en
   cada fila con una consulta por página.
6. **Automatizaciones**: disparador `approval_resolved` (filtro por flujo y
   resultados), acción `request_approval` y paso `wait_approval`, que reusa la
   espera durable de ADR-S47 (lo despierta `ApprovalHub`; al tope de días sigue
   como `vencida`). Variables `{{aprobacion.*}}`; «Probar» simula las tres.
7. **Papelera**: un disparador de base cancela las pendientes al borrar el
   registro; restaurarlo no las revive (los aprobadores no reciben solicitudes
   zombi y quien pidió vuelve a pedir).
8. **Asistente/MCP** lee flujos y solicitudes y propone configurar flujos, pero
   **no decide**.
9. La migración de empresa lleva flujos, solicitudes y decisiones re-mapeados;
   las plantillas de lista no llevan flujos (referencias en `null`).

**Consecuencias.** Tres tablas nuevas y un disparador sobre `records`; avisos
`approval` con correo encendido por defecto; bloque propio en la ficha diseñada
(y la sección implícita si el diseño no lo trae). Queda fuera: aprobaciones en
el portal del cliente, delegar o escalar por plazo, campos por paso, y equipos y
roles propios como aprobadores (se conectan al integrar esa entrega).

---

### ADR-S64 — Checklists dentro del registro y plantillas de registro (v0.1.310)

**Contexto.** Los equipos repetían a mano los mismos pasos en cada registro
(alta de un cliente, un proyecto, un ingreso) y no tenían dónde marcar el avance
fino sin crear subtareas para todo.

**Decisión.**
1. Los checklists viven en tablas propias con RLS (`record_checklists`,
   `record_checklist_items`, migración 0084), no en `records.data`: tienen orden
   propio, quién y cuándo marcó, responsable y fecha. Los ítems repiten
   `list_id` y `record_id` para que el progreso del listado y «Mi trabajo» se
   resuelvan con un índice. Ver un registro es ver sus checklists; cambiarlos
   exige poder editarlo.
2. El progreso es un campo derivado (`checklist_progress`, subconsulta SQL,
   0-100, NULL sin ítems) que se filtra, ordena y agrega como cualquier otro,
   más un `checklist {done,total}` que viaja en el listado y en los bundles con
   una consulta por página.
3. Las plantillas (`record_templates`, `kind` record o checklist) referencian
   campos y personas por ID (regla de oro nº 1). Las fechas relativas y las
   personas dinámicas se resuelven al crear con una función pura compartida
   (`resolveTemplateValues`), en la zona de la empresa (ADR-S33) y con días
   hábiles de Colombia. El alta desde una plantilla crea el registro, sus
   subtareas y sus checklists en UNA transacción con el límite del plan, por el
   mismo `RecordsService` (validación, ACL, actividad, automatizaciones),
   partido en `prepareCreate` / `insertPreparedInTx` / `afterCreate`.
4. Un checklist que queda completo dispara «Cuando se completa un checklist»
   después del commit, una vez por checklist.
5. Las plantillas viajan en el blueprint (por key) y en la migración de empresa.

**Consecuencias.** Lo que hoy se repite a mano se arma con un clic y sale igual
cada vez. Los checklists no se exponen en el portal ni en las listas públicas;
en las listas de una tienda son sólo internos y no hay altas desde plantilla.

---

### ADR-S65 — Equipos (v0.1.311)

**Contexto.** El acceso y la asignación sólo conocían personas y roles: un grupo
(«Ventas») obligaba a repetir accesos persona por persona y no se le podía
asignar un registro.

**Decisión.**
1. Tablas `teams` y `team_members` (migración 0085, RLS; sólo personas del
   equipo de trabajo, nunca clientes del portal ni invitados), con una política
   de sólo lectura para que el TenantGuard lea los equipos de quien pide.
2. Un registro se asigna a un equipo con un campo «Equipo» (ids en
   `records.data`, como Persona).
3. El acceso a una lista también se da por equipo (`settings.permissions.teams`):
   persona > equipo > rol; entre varios equipos, lo más permisivo de cada eje, y
   un campo se oculta sólo si todos lo ocultan. «Los asignados» suma un campo
   Equipo de asignación propio (`assignment_team_field_id`) para no cambiar el
   tipo del campo Persona existente.
4. Los equipos viajan en el actor (misma consulta que la membresía) y cuentan
   en todos los caminos del ACL: listado, ficha, agregados, Mi trabajo, avisos,
   aprobaciones (aprobador «Un equipo», resuelto en vivo) y carga de trabajo
   (filtro por equipo, resuelto en el servidor).
5. `team_assigned` sale por la campana siempre y por correo sólo si la persona
   lo enciende.

**Consecuencias.** Un cambio en un equipo se refleja al instante en accesos y
aprobadores; los equipos viajan en la migración de empresa con ids re-mapeados
(también en vistas y flujos de aprobación) y se borran con ella.

---

### ADR-S66 — Roles propios e invitados externos (v0.1.312)

**Contexto.** Los roles fijos no alcanzaban para «un agente que no vea
tableros» ni para trabajar con gente de afuera (proveedor, contador) sin darle
una cuenta del equipo.

**Decisión.**
1. **Rol propio** = rol base (Gerente, Agente o Lector) + lista explícita de
   capacidades (`custom_roles`, `memberships.custom_role_id`, migración 0086).
   El base decide el alcance y el acceso por defecto a cada lista; el propio,
   las capacidades, y puede tener su fila en los permisos de una lista. `admin`
   es fijo. Las capacidades efectivas se resuelven una vez por pedido en el
   TenantGuard y todo chequeo pasa por `can()` (`authz/can.ts`); los roles base
   conservan exactamente su comportamiento (capacidades nuevas como ver
   tableros o usar el asistente las tienen todos los base).
2. **Invitado** = rol `guest` que no ocupa usuario (tope `max_guests` por
   plan). Ve sólo listas compartidas con él o registros sueltos
   (`record_shares`), con nivel ver / comentar / editar, y nunca más que un
   Lector: sin relaciones, botones ni el resumen de la operación interna.
   **Fail-closed**: el TenantGuard le niega todo endpoint sin `@AllowGuest()`,
   y un test exige que la lista de rutas abiertas sea exactamente la revisada.
3. Decidir una aprobación es un acto de la empresa: un invitado nunca aprueba;
   un aprobador «por rol» cuenta al rol propio por su base (para un grupo
   puntual está «Un equipo», que no se rompe si se borra un rol).

**Consecuencias.** Todo actor armado desde un pedido pasa por `aclOf(req)` y
todo actor que el servidor arma desde la membresía (avisos, resumen, tableros
publicados, aprobadores, carga) lleva el rol propio; hay tests que lo auditan.
Abrir un endpoint nuevo a invitados obliga a revisar su ACL y a sumarlo al test.
El portal del cliente sigue aparte (rol `client`).

**Nota (v0.1.525) — Nadie comparte más de lo que tiene.**
- Un **registro suelto** vale lo que HOY puede quien lo compartió
  (`guests/guest-shares.ts`, se resuelve al leer con su rol, equipos y permisos de la
  lista; no hay copia que sincronizar). Falla cerrado: si esa persona ya no está o
  dejó de ver el registro, el acceso no vale nada hasta que alguien lo vuelva a
  compartir; si ya no lo edita, «puede editar» baja a «puede comentar».
- La **lista entera** guarda, al compartir, los campos que quien invita no ve o no
  cambia. Los accesos anteriores a esta versión no se recortan solos.
- **Comentarios**: tercera visibilidad, `guest` (migración 0152), además de `internal`
  y `client`. Un invitado NUNCA recibe `internal` —ni en la lista, ni en la ficha, ni
  en respuestas, reacciones o avisos—: una sola regla, `comment-visibility.ts`. El
  equipo le escribe marcando «Visible para la persona invitada» (sale sólo si alguien
  de afuera ve ese registro: `guest_names` en el bundle de la ficha). Dos invitados
  no se leen entre sí.
- **`my_access` de la lista** dice también qué registros ve, crea, cambia y borra quien
  pregunta, y la pantalla lo respeta por registro (`admin/records/listAccess.tsx`);
  las capacidades de la interfaz salen siempre del servidor (`cloud/adminBoot.ts`),
  no de una lista escrita a mano en el front.
- **Campos ocultos**: también cuentan los que se calculan a partir de uno oculto
  (`withDependentComputed`), y nunca salen en títulos, plantillas ni avisos que arma
  otro módulo (cobros, suscripciones, mesa de ayuda, firmas, agentes).

---

### ADR-S67 — Agenda de citas pública (v0.1.313)

**Contexto.** Agendar citas (consultorios, asesorías, demos) era un caso común
que se resolvía con un formulario y coordinación a mano: el cliente no veía los
horarios libres y nada impedía que dos personas pidieran la misma hora.

**Decisión.**
1. **Páginas de agenda por lista**, servidas por el API sin sesión
   (`/api/v1/public/b/:token`), igual que formularios y listas públicas: CSP
   con nonce, `frame-ancestors` por sitio permitido, el token es la credencial
   y todo lo que no corresponde da el mismo 404 opaco.
2. **La cita es un registro** de la lista (creado por `RecordsService`, con
   actividad y automatizaciones). Lo que no es dato del cliente —el estado de
   la cita, la persona o recurso, los recordatorios enviados, el evento externo—
   vive en `booking_appointments`, fuera de `data` (migración 0087, RLS).
3. **Un solo motor de horarios**, puro y en `packages/shared`: lo usan la vista
   previa del constructor, la página y el re-chequeo al confirmar, así lo que se
   ve es lo que se acepta. Ocupado = citas + registros de la persona o recurso
   en cualquier agenda viva de la empresa + su Google Calendar u Outlook (sólo
   inicio y fin). La exclusión mutua es un candado advisory por persona o
   recurso en la transacción del alta: de dos reservas a la vez, una gana.
4. **Gestión por enlace firmado** (HMAC): GET muestra, POST actúa, con el aviso
   mínimo de la página. Correos por el correo de la empresa con la cuota de
   ADR-S18.
5. **Quién atiende** = miembros del equipo que pueden editar la lista (con sus
   equipos y su rol propio); nunca un cliente ni un invitado.

**Consecuencias.** La cita aparece sola en el calendario, «Mi trabajo», los
tableros y las automatizaciones (disparador «Cuando se agenda, reprograma o
cancela una cita»). Atender por equipo, reservas grupales (capacidad > 1) o un
calendario propio por recurso exigen ampliar el modelo; mover el evento en
Google no mueve la cita (no hay sincronización inversa).

**Addendum v0.1.349 — Reglas de nivel Cal.com/Calendly (primera de tres
entregas).** El pedido del usuario: la agenda era «muy básica» y debía quedar
«útil, bonita y eficiente», con prioridad en que sea segura. Se amplió el
modelo SIN migración (todo vive en `booking_pages.config`, leído con
tolerancia: `skip_holidays` viejo pasa a `holiday_country`):
1. **Servicio**: varias duraciones elegibles (`durations[]`, hasta 6), cupos
   por horario (`seats` 1-500 → **sesión grupal** = mismo inicio + fin +
   servicio; los topes cuentan sesiones, no personas), horario propio
   (`hours`, se cruza con el de quien atiende) y reglas propias (márgenes,
   aviso mínimo e intervalo; null = las de la página). Intervalo `0` = «lo que
   dura la cita».
2. **Quién atiende**: foto (`photo_file_id`, attachment del tenant, sólo
   imagen y no pendiente de formulario; sale por URL firmada), cargo,
   descripción y prioridad; reparto por turno, **equilibrando la carga**
   (menos citas en 30 días) o **por prioridad**.
3. **Festivos por país**: el iCal PÚBLICO del calendario oficial de Google por
   país (33 países), bajado por el guard anti-SSRF con tope de tamaño y tiempo,
   en Redis 7 días frescos / 400 días de respaldo; sin red y sin nada guardado,
   Colombia cae a las reglas de la app y otro país no bloquea (y abre un
   Problema). Nacional y de medio día cierran por defecto; regional sólo si se
   marca. **Vacaciones** como rangos (`time_off`).
4. **Reglas**: ventana por días corridos o hábiles o **entre dos fechas**,
   topes por día/semana/mes y **citas pendientes por cliente**; los márgenes
   de cada cita son los de SU servicio; los eventos que la propia app creó en
   el calendario externo no cuentan como ocupado (si no, una sesión grupal se
   bloqueaba sola).
5. **Seguridad**: el tope por cliente y «un correo no ocupa dos lugares de la
   misma sesión» se chequean DENTRO del candado de la persona con un segundo
   candado por correo (orden fijo, sin abrazos mortales): dos reservas
   simultáneas del mismo correo no lo esquivan. La duración elegida se valida
   contra las del servicio en el servidor.
Las entregas siguientes: calendarios propios de cada asesor + Meet/Teams +
sincronización en dos sentidos; después aprobación de citas, diseño de la
página y más endurecimiento.

**Addendum v0.1.350 — El calendario de cada asesor, la videollamada y la
vuelta desde el calendario (segunda de tres entregas).**
1. **«Mi calendario» por persona**: cada miembro conecta SU Google Calendar u
   Outlook en Ajustes → Cuenta → Mi calendario. Es una conexión OAuth de la
   galería con `config.purpose = 'agenda'`: **siempre privada**, sin acciones
   de automatización, con el permiso extra `calendar.calendarlist.readonly` en
   Google (`integrationScopes(def, { purpose })`, también en el canje y la
   renovación). Sus preferencias viven en
   `memberships.settings.agenda_calendar` (`connection_id`, `busy_calendars`
   —vacío = el principal, hasta 20—, `write_calendar` —null = el principal—):
   son de la persona, por empresa. Sólo se aceptan ids de SU cuenta (se
   validan contra la lista del proveedor; uno de sólo lectura no sirve para
   crear).
2. **De dónde sale el calendario de quien atiende**
   (`staff.calendar_source`): `person` = su «Mi calendario» (lo resuelve
   `resolveStaff`, que exige una conexión **privada del propio
   `staff_user_id`**: nadie arma una agenda que mire el calendario de otro)
   o `connection` = una conexión del EQUIPO (o una privada de esa misma
   persona, de antes) con sus calendarios elegidos en el constructor. Una
   config vieja con `connection_id` se lee como `connection`. Lo ocupado se
   pide a cada calendario elegido (caché por calendario) y sólo se lee inicio
   y fin.
3. **Dónde es cada servicio** (`service.location`): lo de la página,
   **videollamada** (`auto` = Meet con Google, Teams con Outlook; o fija),
   en persona con dirección, por teléfono (quién llama) o un **enlace fijo**
   (https, nunca en la página pública: llega al reservar). La videollamada se
   crea en el evento del calendario (`conferenceData` + `conferenceDataVersion=1`
   en Google —si queda «pendiente» se consulta el evento—; `isOnlineMeeting` en
   Graph, con reintento sin reunión si la cuenta no tiene Teams) y, si no se
   puede, cae al **enlace fijo de la persona** (`staff.meeting_url`). El enlace
   (`booking_appointments.meeting_url` + `meeting_provider`, migración 0097)
   va al correo (botón «Unirse a la videollamada»), al `.ics`, a la página de
   la cita, a `{{cita.enlace_reunion}}` y, si se mapea, a un campo de la lista.
   La reserva espera hasta 6 s el enlace para mostrarlo en la confirmación.
   Una agenda con videollamada que alguien no puede crear **no se publica**
   (el motivo dice a quién le falta qué).
4. **La vuelta**: un scheduler de BullMQ cada 3 min (`booking-calendar-sync`,
   un nodo por disparo, candado por calendario en Redis) revisa las citas vivas
   con evento: Google por `updatedMin` + `showDeleted` con cursor en Redis (un
   pedido por calendario), Outlook por id en `$batch` de a 20. Compara contra lo
   que la APP escribió la última vez (`external_event.start/end`), así lo que
   movió la propia app no se toma por un cambio de quien atiende. Mover el
   evento **mueve la cita** (estado Reprogramada) y borrarlo **la cancela**,
   según `config.calendar_sync` (ambos encendidos por defecto), con el correo
   al cliente si la página avisa los cambios del equipo y el disparador con
   `por = calendar`. Un calendario que no se puede leer abre un Problema
   (ADR-S44) y se cierra solo al volver.
Queda para la tercera entrega: aprobación de citas, el diseño de la página y
el endurecimiento de lo público. Afuera, a propósito: Zoom por OAuth (se usa
el enlace fijo) y elegir el calendario de un RECURSO.

**Addendum v0.1.353 — Aprobación de las citas y seguridad de la página
(tercera entrega, primera mitad).** El diseño de la página con el motor de
temas (ADR-S94) va en v0.1.354 (ver el addendum de ADR-S94).

1. **Modelo**: `config.approval` (`bookingApprovalSchema`: `mode` none | all |
   new_clients, `hours` 1-168, `on_timeout` decline | approve,
   `staff_approves`, `approver_user_ids`) y `services[].approval` (`inherit`
   por defecto). Dos estados nuevos de la cita, **`pending`** y
   **`declined`** (`BOOKING_INACTIVE_STATUSES` = cancelled + declined), con
   su valor en el campo de estado de la lista (`mapping.status_pending` /
   `status_declined`, creados al publicar). Migración 0098:
   `pending_until`, `decided_by`, `decided_at`, `decline_reason`,
   `manage_version` y el CHECK del estado con los dos valores nuevos (los
   índices de «vivas» y de eventos externos excluyen las rechazadas). Una
   configuración vieja se lee igual: sin aprobación.
2. **Reservar por confirmar**: la cita nace `pending` dentro del mismo
   candado de la persona, así **el horario queda apartado** (cuenta para los
   cupos y los topes), pero sin evento en el calendario, videollamada ni
   recordatorios. `pending_until = min(now + hours, inicio)`. `new_clients` =
   el correo no tiene una cita anterior en la página que haya sido confirmada
   (confirmada, reprogramada o cancelada después de confirmarse). Al cliente le
   llega «Recibimos tu solicitud» (sin `.ics`) y la página muestra el
   `pending_message`.
3. **Decidir**: aprueban quien atiende (si `staff_approves`), las personas
   elegidas (filtradas a miembros que pueden trabajar la lista) y siempre quien
   tiene `manage_lists`; sin nadie elegido, quien creó la agenda. Aviso en la
   campana a esas personas. `GET /lists/:l/records/:id/booking` (el panel de la
   ficha, con el ACL de la ficha) y `POST …/booking/decide` (aprobar o
   rechazar con motivo; bitácora `booking.approve`/`booking.decline`). La
   decisión es un UPDATE condicional `WHERE status = 'pending'`: dos personas
   a la vez no deciden dos veces. Aprobar crea el evento con su reunión, los
   recordatorios y el correo de confirmación con el `.ics`; rechazar libera el
   horario y manda el motivo. El estado del registro cambia solo, y un cambio
   de estado hecho por el equipo en el registro también aprueba o rechaza.
   Vencido el plazo, el tick de recordatorios aplica `on_timeout` y avisa.
4. **Disparador**: eventos nuevos `requested` y `declined`. Sin eventos
   elegidos el disparador sigue escuchando sólo los tres de siempre
   (`BOOKING_DEFAULT_EVENTS`): una automatización vieja no se dispara con una
   solicitud.
5. **Seguridad de lo público**: (a) **código por correo** opcional
   (`settings.verify_email`): `POST /public/booking/:token/code` manda 6
   números (Redis `bookcode:{page}:{sha(email)}`, 10 min, 5 intentos,
   comparación en tiempo constante) y `…/verify-code` devuelve una prueba HMAC
   (`bookproof`: página + correo + vencimiento, 45 min) que la reserva exige;
   (b) **correos temporales** rechazados por defecto (`isDisposableEmail`,
   lista de dominios conocidos y sus subdominios); (c) **frenos por correo**
   en Redis, compartidos entre nodos (5 reservas por hora y 12 por día por
   página; 3 códigos cada 10 min y 8 por día), además de los de IP y página;
   (d) **enlaces versionados**: el enlace de la cita lleva `manage_version` y
   cada cambio lo sube, así el correo anterior sigue mostrando la cita pero ya
   no la cambia («usa el del último correo»).
6. **Interfaz**: sección «Aprobación y seguridad» del constructor (con la
   regla por servicio y los valores del estado en Campos), pantalla del código
   y de «Por confirmar» en la página pública, y panel «Cita por confirmar» en la
   ficha (modal, página y ficha diseñada) con Aprobar / Rechazar con motivo.

**Addendum v0.1.387 — Cobrar al agendar.** La agenda cobra con la cuenta de
cobro de la EMPRESA (ADR-S31: Mercado Pago, Wompi o PayPal; el dinero va a su
cuenta, sin comisión). Hasta acá sólo los formularios cobraban.

1. **Modelo**: `config.payment` (`bookingPaymentSchema`: `enabled`,
   `connection_id` —sólo una conexión DEL EQUIPO—, `mode` required | optional,
   `amount` full | deposit con `deposit_kind` fixed | percent y
   `deposit_value`, `hold_minutes` 10-240, `currency`, `title`, `after`
   redirect | button, `button_label`) y `services[].payment` inherit | none. El
   monto lo decide `bookingPaymentAmount` (shared, puro): el precio del
   servicio o el anticipo (un fijo nunca pasa del precio), redondeado a 2
   decimales; sin precio no hay cobro. `bookingProblems` no deja publicar sin
   cuenta, con una moneda que la cuenta no cobra (`collectionCurrencyError`) o
   con un servicio activo sin precio y sin «sin cobro». Estado nuevo de la
   cita **`unpaid`** («Esperando el pago», con su valor en el campo de estado:
   `mapping.status_unpaid`). Migración 0110: `payment_link_id` (FK SET NULL),
   `payment_until`, `paid_marked_by`/`paid_marked_at` y el CHECK del estado.
2. **Reservar**: el link se crea DENTRO de la reserva
   (`CollectionsService.createForBooking`, bitácora `payment_link.create` con
   `via: 'booking'`). Con `required` la cita nace `unpaid` en el mismo candado
   de la persona: **el horario queda apartado** `hold_minutes` (nunca pasa del
   inicio) y no hay evento, videollamada, recordatorios, disparador ni aviso al
   equipo; al cliente le llega «Completa el pago…» (sin `.ics`). Con
   `optional` se confirma como siempre y el correo y la página de la cita traen
   el botón de pagar. Si el proveedor falla al crear el link se abre un
   Problema (ADR-S44): con `required` la reserva se deshace y el cliente lee
   «No pudimos preparar el pago…» (nunca queda un horario apartado sin forma de
   pagarlo); con `optional` la cita se confirma igual, sin link.
3. **Confirmar al pagar**: los avisos del proveedor (y «Verificar») marcan el
   link pagado y `CollectionsService.onLinkPaid` avisa a la agenda, que pasa
   la cita a confirmada (o a «por confirmar» si la agenda aprueba citas: el
   pago va primero) con un UPDATE condicional `WHERE status = 'unpaid'` —
   idempotente—. **La vuelta**: con `APP_BASE_URL` en https el proveedor
   devuelve a la página de la cita (`?pago=1`), que consulta
   `GET /public/booking/manage/:ref/payment` (sin caché, con freno por IP);
   si la consulta al proveedor encuentra el pago, la cita se confirma en el
   acto (`settleIfPaid`), sin esperar al aviso.
4. **Vencer**: el tick de recordatorios corre `expireUnpaid`: antes de
   liberar le pregunta al proveedor; si no pagó, vence el link, la cita pasa a
   cancelada (con `payment_until` como marca de «se liberó por no pagar») y el
   cliente recibe «Tu cita no se confirmó». **Pago tardío**: si el horario
   sigue libre se vuelve a tomar dentro del candado y se confirma; si no, el
   equipo recibe un aviso y el cliente «Recibimos tu pago…» para reprogramar o
   devolver.
5. **El equipo**: panel «Esperando el pago» en la ficha (modal, página y
   diseñada) con hasta cuándo queda apartado y **«Marcar como pagada»**
   (`decision: 'mark_paid'`, quien aprueba citas; confirma sin pedir
   aprobación, vence el link y guarda quién y cuándo — bitácora
   `booking.mark_paid`); el pago recibido se lee en el panel de toda cita.
6. **Interfaz y asistente**: grupo «Cobrar al agendar» en Ajustes del
   constructor (cuenta, modo, tiempo para pagar, precio o anticipo, moneda,
   concepto y qué pasa al agendar), «Cobro al agendar» por servicio con lo que
   se cobra, y en la página pública el monto en el resumen, «Agendar y pagar»,
   la pantalla de «Completa el pago» y la página de la cita con el estado del
   pago. `propose_configure_booking_page` acepta `payment` y el precio por
   servicio; migrar una empresa re-mapea el link y quién la marcó pagada.

---

### ADR-S68 — App instalable, notificaciones push y escáner de códigos (v0.1.314)

**Contexto.** La app se usaba desde el navegador del teléfono sin ícono propio,
los avisos sólo llegaban a la campana o al correo, y quien hace inventario o
controla entradas tenía que escribir los códigos a mano.

**Decisión.**
1. **PWA sin modo offline**: manifiesto por Host servido por el API (nombre y
   color de la empresa en su dominio; íconos genéricos) y un service worker
   propio que el build emite con el id de la versión. El HTML va siempre a la
   red, los assets con hash salen del caché; la API, el realtime y
   `/.well-known/` nunca se tocan. Sin red, una pantalla propia sin scripts.
   Cada despliegue trae un SW nuevo que borra el caché anterior. El portal del
   cliente no enlaza el manifiesto.
2. **Web Push propio** (RFC 8030/8188/8291/8292 con `node:crypto`), sin la
   librería `web-push` para no sumar dependencias de producción. Llaves VAPID
   únicas por instalación en Redis (`platform:push`, la privada cifrada con
   `SECRETS_KEY`; viajan en el snapshot de ADR-S20). Sólo https, por el guard
   anti-SSRF.
3. **Una suscripción = persona + empresa + dispositivo, atada a la sesión** que
   la creó (`push_subscriptions`, RLS). Sólo se envía a sesiones vivas, se borra
   al cerrar sesión, revocar, desactivar o borrar la cuenta, y con 404/410; un
   endpoint dado de baja se recuerda 30 días para que la re-vinculación no lo
   resucite.
4. **El push es un canal de la bandeja (ADR-S40)**: los mismos destinatarios que
   la campana (ACL del registro, rol propio, equipos), sin invitados ni
   clientes; preferencia por tipo; payload mínimo; tope por persona y hora. La
   campana y el correo no dependen del push.
5. **Escáner en el cliente** (BarcodeDetector o zxing a pedido) y búsqueda
   EXACTA en el servidor (`GET /search/code`) con el ACL de la búsqueda global;
   el campo «Código» vive en `settings.scan_field_id`.

**Consecuencias.** Nada que tocar en el proxy: todo es del mismo origen y la CSP
no cambia. Los dispositivos no viajan en la migración de empresa (dependen de
las llaves VAPID de la instalación). Un navegador que cambia la suscripción con
la app cerrada se re-vincula recién al volver a abrirla. Quedan fuera el modo
offline (H2), el push al portal del cliente y el logo de la empresa como ícono.

**Addendum v0.1.321 — instalar sin depender del aviso del navegador.** «Instalar
la app» sólo aparecía cuando el navegador disparaba `beforeinstallprompt`, y eso
no pasa en Firefox ni en Safari, ni en Chrome/Edge si la persona cerró el aviso
o la app ya está instalada en el equipo: en esos casos no había ningún lugar que
explicara cómo instalarla. Ahora la opción está SIEMPRE (menú de la persona y la
tarjeta «App en este dispositivo» en Ajustes → Cuenta → Avisos) salvo cuando la
app ya corre instalada: con el aviso del navegador abre su ventana, y sin él
muestra los pasos para ese navegador y sistema (`installGuide`, puro y
testeado; selector para ver los de otro dispositivo). En Firefox de escritorio
dice que no instala y sugiere Chrome, Edge o Safari. Sin cambios de servidor.

---

### ADR-S69 — WhatsApp Business oficial (Meta Cloud API), sin bandeja de chat (v0.1.315)

**Contexto.** Las empresas necesitan escribirles a sus clientes por WhatsApp
con una cuenta oficial: plantillas aprobadas y sin riesgo de bloqueo. La
integración con WAS/Zender (ADR-S22 fase 4) envía, pero no es oficial.

**Decisión.**
1. **Conector por clave `whatsapp_cloud`** (ADR-S22) con las credenciales de
   CADA empresa (token, ID del número, ID de la cuenta y clave secreta de la
   app), cifradas y verificadas contra la Graph API antes de guardar. La
   versión de la Graph API es una constante (`v26.0`) con override por env
   (`META_GRAPH_VERSION`; `META_GRAPH_URL` sólo para tests). Toda llamada lleva
   `appsecret_proof`.
2. **Avisos públicos por token opaco** en `whatsapp_hooks` (sin RLS, como
   `collection_hooks`: el aviso llega antes de saber de qué empresa es). Se
   verifica la firma HMAC-SHA256 sobre el cuerpo CRUDO con la clave de la app,
   en tiempo constante (firma mala → 401, token desconocido → 404 opaco). Se
   responde 200 al instante y se procesa en una cola BullMQ con dedup por id de
   mensaje y por (id, estado); un estado viejo no pisa uno más nuevo. La ruta
   tiene 10× el rate limit general.
3. **La app NO es un chat.** En el registro quedan sólo el último mensaje, su
   fecha, la dirección, el nombre de perfil y el estado del último envío
   (columnas mapeadas en `lists.settings.whatsapp`). `whatsapp_contacts` (RLS)
   guarda sólo la ventana de 24 h y el id del último envío. La actividad anota
   el hecho sin el texto, porque la ve todo el que ve el registro. Los medios no
   se descargan: consumirían el plan, son datos personales y las URLs de Meta
   vencen.
4. **Plantillas en caché por conexión** (`whatsapp_templates`, RLS),
   refrescadas cada 6 horas y a pedido; se crean y editan en Meta. El texto
   libre sólo sale dentro de la ventana de 24 h; con la ventana cerrada, la
   acción falla con el motivo.
5. **Escrituras sin cadenas**: realtime y campos con IA directo, no por
   `RecordChangeHub`, para no mandar a los seguidores avisos con el texto del
   mensaje. El disparador «Cuando llega un mensaje de WhatsApp» expone
   `{{whatsapp.*}}`; las acciones son `connector_action` sobre la conexión.
6. **Errores sistemáticos → Problema** (ADR-S44), que se cierra solo cuando la
   conexión vuelve a funcionar.
7. **Permisos**: configurar = admin (reglas de conexiones); enviar = poder
   editar el registro, con el ACL completo de la lista (rol propio, equipos)
   vía `can()` y `aclOf(req)`. La muestra de «Probar ahora» nunca es un
   registro que la persona no alcanza. El teléfono oculto por rol no se expone
   ni se usa como destinatario. Sin acceso para invitados.
8. **Migración de empresa**: la conexión viaja sin secretos y con tokens de
   avisos nuevos, y se avisa (el token de Meta gasta dinero de la empresa).

**Consecuencias.** Un canal oficial sin el costo ni el riesgo de guardar
conversaciones. Una bandeja de chat, la descarga de medios y la creación de
plantillas desde la app quedan como evolución futura. La conexión real con
Meta se prueba en el servidor (el sandbox no llega a graph.facebook.com).

**Addendum v0.1.389 — WAS v1 como segundo proveedor (`whatsapp_web`).** WAS
(Zender) salió en una versión nueva, instalada aparte (`whats.imagina.cloud`),
con una API v1 que además de enviar avisa de los estados y de los mensajes
entrantes por webhooks firmados. Se suma como integración propia
«WhatsApp (WAS)» sobre el MISMO motor de esta ADR, sin duplicar nada:
1. **Mismo motor, dos proveedores** (`WHATSAPP_PROVIDERS`): `whatsapp_hooks`,
   `whatsapp_contacts`, las columnas de `lists.settings.whatsapp`, el
   disparador, el diálogo de la ficha y los Problemas son los de Meta. WAS no
   tiene plantillas ni ventana de 24 h: el texto y los archivos (por enlace
   https) salen siempre. La integración anterior queda como «WhatsApp (WAS
   anterior)» y sigue funcionando; las automatizaciones se mudan cambiando la
   conexión (los nombres de los datos son los mismos: `recipient`, `message`,
   `url`, `caption`).
2. **Conectar**: clave de API (Bearer) + «Buscar mis cuentas», que lista los
   números con su estado (`GET /whatsapp/accounts`) — nadie tiene que saber el
   id. La verificación pide `/me` y exige el permiso de enviar; los
   recomendados que falten (avisos, leer) se nombran sin bloquear.
3. **Los avisos se registran solos** (`POST /webhooks`) al conectar y desde la
   página de la conexión, con el secreto cifrado en `secrets.signing_secret`
   (WAS lo muestra UNA vez); una revisión con `GET /webhooks/{id}` los recrea si
   alguien los borró, y borrar la conexión los borra en WAS. Exige que la app
   esté en https (en desarrollo, `DEV_ALLOW_PRIVATE_EGRESS` acepta http).
4. **Firma**: `X-Webhook-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret,
   "<t>.<cuerpo crudo>")>`, en tiempo constante, con 15 min de tolerancia y el
   `X-Webhook-Timestamp` igual a `t`. Los avisos son de todo el workspace de
   WAS: cada conexión toma sólo los de SU número (`connection.id`) e ignora los
   grupos. Un estado `canceled` se trata como fallido.
5. **White-label**: la palabra «Imagina» no aparece en lo que ve la empresa
   (el nombre del aviso en WAS lleva el dominio de la app).
Sin migración: todo vive en `connections.config`.

**Addendum v0.1.391 — Recibir sólo lo que se usa (escala).** Pregunta del
usuario: ¿sirve leer cada mensaje entrante si la app no es un chat, y cuánto
cuesta con cientos o miles de empresas? Medido: un aviso costaba 4-10
transacciones a la base y ~5-9 ms de CPU, también los que nada usaba. Reglas:

1. **Qué se necesita** (`needsInTx`): los mensajes que te escriben, sólo si
   la conexión tiene una lista de entrada viva (sin lista no disparan nada:
   las automatizaciones van atadas a una lista); «enviado / entregado /
   leído», sólo si alguna lista de la empresa muestra el estado del último
   envío; las fallas, siempre (`waWebHookEventsFor`, shared).
2. **WAS manda sólo eso**: el aviso se registra con esos eventos y, cuando
   cambia lo que se usa (elegir o quitar la lista, preparar o quitar la columna
   de estado), se ajusta con `PATCH /webhooks/{id}` (el secreto no cambia);
   una revisión cada hora (`hooks-reconcile` en la cola `whatsapp`, y una al
   arrancar) corrige lo que cambió por otro lado sin llamar a WAS si ya está
   bien. Meta no deja elegir: lo que nada usa se descarta al recibirlo.
3. **Recibir barato**: token → conexión, secreto y necesidades en una caché en
   memoria de 60 s (`PublicCacheService`, versión por empresa que se sube al
   cambiar algo, en todos los servidores); una firma que no coincide relee una
   vez (secreto nuevo), como mucho cada 5 s. `last_hook_at` se escribe como
   mucho una vez por minuto. El mensaje entrante va en UNA transacción
   (conexión, ventana, lista, contacto, columnas, actividad).
4. **Un contacto a la vez**: candado en Redis por conexión + número (varios
   mensajes seguidos de un número nuevo creaban un registro cada uno).
5. **La actividad agrupa** los mensajes seguidos del mismo contacto (30 min)
   en una línea con `count` («escribió 5 mensajes»), y las pantallas abiertas
   se avisan como mucho una vez por segundo por lista.
6. **Redis**: los mensajes se recuerdan 2 días (antes 7) y los estados no se
   recuerdan (aplicarlos dos veces no cambia nada).

Resultado medido (400 avisos por escenario): mensaje sin lista 5 → 0
transacciones (y WAS ya no lo manda); estado sin columna 4 → 0; mensaje de un
contacto existente 10 → 1 transacción y ~8,4 → ~5,6 ms de CPU; 800 mensajes
de 50 contactos dejaban 850 filas de actividad (50 altas + 800), ahora 100.

**Addendum v0.1.400 — Nombres claros y cambiar de conexión en las
automatizaciones.** Reporte del usuario: «estás confundiendo a los usuarios: la
nueva app es Whats, no WAS; WAS es la versión anterior (que debe seguir
funcional)» y, en el mismo hilo, «¿cómo reemplazo un conector en las
automatizaciones?… unas usan WAS o la API directamente y quiero pasarlas a
Whats». Decisiones:

1. **Nombres**: `whatsapp_web` (whats.imagina.cloud) es **WhatsApp (Whats)**
   y `whatsapp` (was.imagina.cloud) es **WhatsApp (WAS)**, «la versión
   anterior», que sigue igual. La migración 0116 renombra las conexiones
   guardadas con el nombre automático (nunca un nombre propio ni uno que
   chocaría); el asistente/MCP las describe como `kind: "whats"`.
2. **Reemplazar en automatizaciones** (`connection-swap.ts` en shared, puro;
   `ConnectionSwapService` + `GET/POST /connections/:id/swap`,
   `manage_automations`, módulo `automations`): la ruta cuelga de la conexión
   DESTINO; la vista previa agrupa por ORIGEN — cada conexión de una app
   compatible (la misma app, o el par WAS↔Whats) y las llamadas directas a la
   API de WAS (`call_webhook` a `/api/send/whatsapp`, agrupadas por host +
   cuenta para que cada cuenta vieja vaya a su número) — y la persona elige
   cuáles pasar. Recorre `then_actions`, `else_actions` y el bucle
   `for_each_linked`; conserva la condición y el resto de la acción.
3. **Qué no se pasa solo** (aparece con el motivo): una llamada directa cuya
   respuesta lee un paso siguiente (`response_name`), un cuerpo escrito a mano
   que no se puede leer, o sin destinatario/mensaje. La cuenta escrita en la
   llamada se descarta con una nota: sale del número de la conexión elegida.
4. **Cada automatización** se guarda por `AutomationsService.update` (valida,
   re-sincroniza horarios/hooks y guarda una versión con la nota «Cambió la
   conexión de N acciones a «X»»); bitácora `connection.swap`. Las esperas en
   curso no se cancelan: sólo comparan el tipo del nodo de espera.
5. **En el editor**, cambiar «Tipo de acción» entre acciones compatibles
   (`carryOverSpec`) conserva la condición y los datos que la acción nueva
   entiende (y convierte una llamada directa a WAS en su acción de Whats).
6. De paso, el conteo de uso de una conexión no miraba dentro de «Repetir por
   cada vinculado»: una conexión usada sólo ahí figuraba «sin uso».

**Addendum v0.1.401 — El conector completo de Whats: acciones.** Pedido del
usuario con la documentación completa de la API v1 de Whats (Zender): «un
conector completo… una acción por cada operación útil» (los disparadores van
en v0.1.402). Decisiones aprobadas por el usuario: **no se envía a grupos de
WhatsApp**, el contacto **se crea si falta**, nada de citas ni pagos de Whats,
sin «asignar conversación».

1. **Catálogo**: 17 acciones en `whatsapp_web` (las 2 de antes + ubicación,
   tarjeta de contacto, crear/actualizar contacto, poner/quitar etiquetas,
   agregar/quitar de un grupo, nota, consentimiento, baja, activar/reanudar un
   flujo, inscribir en un goteo, responder y resolver/reabrir la
   conversación). Las reglas puras viven en `whats-actions.ts` (shared):
   permisos de la clave por acción (`WHATS_ACTION_ABILITIES`), qué se elige de
   una lista de la cuenta (`WHATS_PARAM_LOOKUP`), lo que deja cada una
   (`{{whats.*}}`), y cómo se leen nombres, teléfonos y filas clave→valor. El
   teléfono se llama `recipient` en todas: cambiar de acción lo conserva.
2. **El contacto por teléfono** (`WhatsActionsClient`): `GET
   /contacts/lookup` y, si no está, `PUT /contacts` con el título del registro
   (salvo las acciones que quitan algo: sin contacto, se saltan). El id se
   recuerda 30 días en Redis (`whats:ct:{conexión}:{teléfono}`) — también el
   que devuelve un envío —, así una automatización de seis acciones hace UNA
   búsqueda (Whats permite 60 pedidos por minuto por clave). Un id recordado
   que Whats ya no tiene se olvida y se busca de nuevo, una vez.
3. **Etiquetas y grupos van por NOMBRE** (aceptan variables y se crean si
   faltan, resolviendo una carrera 409/422 releyendo la lista); flujos y
   goteos **por id** (renombrarlos en Whats no rompe nada), con el nombre al
   lado sólo para los mensajes. Las listas de la cuenta se piden siguiendo
   `meta.next_cursor` (hasta 5 páginas) y se recuerdan 2 minutos.
4. **Plan puro + red después**: `planWhatsAction` valida y resuelve las
   variables DENTRO de la transacción; `execute` llama a Whats con
   `AfterCommit` (regla de v0.1.392). Errores de Whats en palabras
   (`waWebErrorText`), y los sistemáticos (clave, permiso, plan) abren un
   Problema de la conexión. Lo que deja cada acción entra en `ctx.whats` y
   sobrevive a una espera.
5. **Editor**: los datos salen del catálogo (`WhatsActionFields`): etiquetas
   y grupos con chips de la cuenta y aviso de las que se van a crear, flujos y
   goteos en una lista con su estado (aviso si están en borrador), filas
   clave→valor para variables y campos del contacto, aviso de los permisos que
   le faltan a la clave (`GET /whatsapp/connections/:id/whats/abilities`) y
   «Probar ahora» en dos tiempos: **Ver qué haría** (sin ningún pedido a
   Whats) y **Hacerlo de verdad** (con los pedidos, sin la clave). La página
   de la conexión dice cuántas acciones se pueden usar con esa clave.
6. El asistente/MCP describe cada acción con sus datos y lo que deja
   (`whatsActionShapes`, sale del catálogo).

**Addendum v0.1.402 — El conector completo de Whats: disparadores.** Segunda
mitad del mismo pedido («disparadores a partir de los eventos de webhook…
ubica el registro por teléfono»), con lo aprobado: nada de citas ni pagos, y
leer las entregas reales sólo para entender su forma (sin cambiar nada).

1. **Un solo disparador, `whats_event`** («Cuando pasa algo en Whats», en la
   sección WhatsApp del menú «Cuando…», junto a «Cuando llega un mensaje de
   WhatsApp», que sigue siendo el de los mensajes que te escriben). Guarda qué
   evento escucha (`whats_event`): estado de un mensaje enviado (elige cuáles:
   enviado / entregado / leído / falló / cancelado; falló por defecto),
   contacto nuevo, baja, conversación (empezó / asignada / resuelta),
   calificación de la atención, clic en un enlace y formulario de Whats
   (enviado / confirmado). Opcionales: la conexión (vacía = cualquiera), el
   campo con el teléfono y qué hacer si no hay registro (`if_missing`: crear,
   por defecto en contacto nuevo y formulario; o no hacer nada). Las reglas
   son puras en `whats-triggers.ts` (shared, sin zod): lectura tolerante,
   qué eventos pide cada uno, si un aviso coincide, el resumen en palabras y
   las variables.
2. **Lectura de los avisos** (`whats-events.ts`, puro): la documentación sólo
   trae ejemplos de mensajes; el resto se lee con **tolerancia** a partir de
   la forma de cada recurso (SUPUESTO marcado en el código para los nombres
   alternativos). Se ignoran los grupos y otros canales. Todo el objeto queda
   como `{{payload.…}}`; lo conocido como `{{whatsapp.estado|motivo|
   mensaje_id|correo|conversacion_id|asignado_a|estado_conversacion|
   calificacion|comentario|enlace|formulario|contacto_id|archivo}}`.
3. **El registro**: un estado de un mensaje que mandó un registro de la
   lista usa ESE registro (`wa:out:{t}:{conexión}:{mensaje}`, 7 días); si
   no, se busca por teléfono con y sin indicativo. Varios con el mismo
   teléfono → el vinculado a ese contacto en `whatsapp_contacts`; si ninguno,
   la corrida **falla con los ids** (nunca adivinar). Sin registro: se crea
   (título = nombre o teléfono, primer campo de correo) o la corrida queda
   **cancelada** con el motivo. Un aviso que trae sólo `contact_id` le pide
   el teléfono a Whats (`GET /contacts/{id}`, permiso `contacts.view`,
   recordado 30 días); sin el permiso, cancelada con ese motivo y el editor
   lo avisa.
4. **Suscripción según uso** (regla de v0.1.391): `needsInTx` suma los
   eventos de las automatizaciones activas (`extra`), y guardar, pausar o
   borrar una dispara un re-ajuste del aviso en Whats (escucha del
   dispatcher, con espera de 1,5 s por empresa); la revisión horaria cubre el
   resto. «Qué recibe la app» lista los avisos para automatizaciones.
5. **Corrida**: job `whats-event` en la cola de automatizaciones (turnos por
   empresa), dedup por automatización y huella del evento (el mismo evento
   por dos conexiones o reintentado corre una vez), `runWhatsEvent` en el
   motor con el registro, `{{whatsapp.*}}`, `{{payload.*}}` y los filtros del
   disparador; solo-lectura y plan como siempre.
6. De paso: «Cuando llega un mensaje de WhatsApp» perdía la conexión elegida
   al guardar (`cleanTriggerConfig` no la conservaba); `{{whatsapp.archivo}}`
   en los mensajes con archivo; y la página de la conexión avisa si el número
   tiene apagado **Recibir mensajes** en Whats (`receive_inbound_enabled` de
   la cuenta, también al conectar). El asistente/MCP acepta `whats_event`
   (con `phone_field` por slug).

**Addendum v0.1.403 — Los permisos de la clave, por lo que habilitan.** Los
pasos de conexión de Whats nombraban sólo los cinco permisos de conectar
(`account.view`, `wa.accounts.view`, `wa.send`, `wa.read`,
`webhooks.manage`), así que una clave creada siguiéndolos conectaba bien pero
las acciones de contactos, etiquetas, grupos, flujos o la bandeja —y los
disparadores que traen sólo el contacto— fallaban después por un permiso que
nadie había pedido (reporte del usuario).

1. `WA_WEB_PERMISSION_GROUPS` (shared, `whats-actions.ts`): conectar
   (necesarios), contactos, etiquetas, grupos de contactos, flujos y goteos
   (`flows.view` para elegirlos, `flows.trigger` para activar e inscribir,
   `flows.run` para reanudar), bandeja y bajas, cada uno con lo que habilita.
   Un test exige que todo permiso que use una acción o la conexión esté en un
   grupo y tenga su nombre en palabras. `WA_WEB_KEY_ABILITIES` se mudó ahí.
2. La definición por clave de una integración puede traer `permissions`
   (`IntegrationPermissionGroup[]`) y la revisión devuelve `granted` (los
   permisos de la clave, si el servicio los informa). La ventana de conexión
   los muestra en **Permisos de la clave** (los opcionales plegados), marca
   cada uno como presente o faltante al tocar «Buscar mis cuentas» y copia los
   que faltan; la página de la conexión muestra la misma lista. Al conectar,
   un aviso no bloqueante nombra lo que no se podrá usar.
3. El bloque `connectors` de `get_list_schema` trae `outputs` en las acciones
   de Whats (`{{whats.ejecucion_id}}` en «Activar un flujo»): sólo estaban en
   el bloque `whatsapp`, y un cliente MCP que leía `connectors` concluía que
   el flujo no devolvía la ejecución.

---

### ADR-S70 — Mesa de ayuda por correo (IMAP) + SLA en horas hábiles (v0.1.316)

**Contexto.** Los clientes atienden soporte por correo. Querían que cada correo
se volviera un registro, contestar desde la app sin perder el hilo, y medir y
escalar los tiempos de respuesta.

**Decisión.**
1. **Entrada por IMAP con contraseña de aplicación**, un buzón por lista
   (`helpdesk_mailboxes`, RLS). Se abre con EXAMINE (sólo lectura) y se lee por
   UID desde un cursor (`uid` + `uidvalidity`); si el buzón se recrea, se
   re-ancla sin re-importar. Una lectura a la vez por buzón (candado en Redis),
   cada minuto desde una cola BullMQ. Nunca se borra ni se mueve nada; marcar
   como leídos es opcional. Se lee desde el momento de conectar: los correos
   viejos no crean tickets. El destino pasa por el guard anti-SSRF de SEC-27 y
   la contraseña va cifrada con `SECRETS_KEY` (una ilegible se informa como en
   el SMTP, v0.1.150).
2. **Correlación**: In-Reply-To / References contra los `Message-ID` guardados
   (entrantes y salientes, `helpdesk_messages`); sin coincidencia, el número
   del ticket en el asunto (ID automático de la lista o `#id`), siempre acotado
   a la lista del buzón. Un remitente ajeno con el número de otro ticket abre
   uno nuevo. Autorespondedores, rebotes y bucles se descartan.
3. **El correo no se pierde**: si no se puede crear el ticket (límite del plan,
   solo-lectura), el cursor no avanza y se abre un Problema (ADR-S44); al
   resolverse, entra.
4. **Contenido no confiable**: el HTML pasa a la descripción del registro por la
   whitelist de `sanitizeRichDoc`; los adjuntos van al módulo de archivos y
   cuentan para el almacenamiento del plan.
5. **Salida por el correo de la empresa** (cuenta de Google/Microsoft, SMTP
   propio o plataforma; ADR-S29/S18/SEC-33) con `In-Reply-To`/`References` y el
   número en el asunto. Lo automático lleva `Auto-Submitted: auto-generated` y
   no cuenta como primera respuesta. Las notas internas nunca salen.
6. **SLA**: `computeSlaClock` (shared, puro) calcula los vencimientos en horas
   hábiles con pausas (días, horario y festivos de Colombia en la zona de la
   empresa). El estado vive en `helpdesk_tickets` (con `next_check_at` indexado
   para el tick) y se ESCRIBE en columnas comunes de la lista: guardadas y no
   derivadas, para que filtren, ordenen, agrupen y disparen automatizaciones
   como cualquier campo. Nadie las edita a mano (servidor `403
   helpdesk_field_locked`, import, edición masiva, automatizaciones e
   interfaz). Cada alerta («en riesgo», «vencido») se registra con un UPDATE
   condicional: una sola vez por objetivo aunque haya varios nodos. Invitados y
   clientes nunca reciben alertas ni escalamiento.
7. **Ajustes en `lists.settings.helpdesk`**, validados por su propio endpoint.
   La marca del buzón (`helpdesk.mailbox`) sólo la escribe el servidor: un
   PATCH de la lista no la pisa, y no viaja en plantillas ni duplicados. La
   migración de empresa lleva el buzón sin contraseña (EXCLUDED).

**Consecuencias.** Dos dependencias nuevas (`imapflow`, `mailparser`). El
ticket es un registro común (vistas, filtros, Mi trabajo, tableros, portal).
Quedan fuera OAuth para IMAP y los horarios hábiles por equipo.

---

**Addendum v0.1.469 — el SLA puede usar el horario laboral de la empresa
(G15).** La política del SLA gana `calendar.source`: `company` (el horario
de Ajustes → Horario laboral de v0.1.467, con varios tramos por día, el
sábado distinto y los festivos de los 33 países) u `own` (el editor de
siempre). Lo guardado sin el dato se lee como `own` (ninguna lista cambia
sola); una política nueva —panel, plantilla, asistente— nace con `company`.
La aritmética es una sola (`businessMinutesBetween` / `addBusinessMinutes` /
`computeSlaClock` sobre un `SlaCalendar`, con `businessWindowsOfDay` y
`slaCalendarFor` en shared). Cambiar el horario o la zona de la empresa
recalcula por tandas de 200 los tickets ABIERTOS de las listas que lo usan
(cola `sla-open-<lista>`, el contexto se lee sin caché); los cerrados
conservan lo medido. Cambiar el origen de una política usa el recálculo
completo de siempre.

### ADR-S71 — Agentes de IA (v0.1.317)

**Contexto.** El asistente propone y una persona aplica en el momento, y los
campos con IA calculan un valor sin herramientas. Faltaba alguien que trabaje
solo, registro por registro, con criterio y con herramientas, sin abrir un
agujero de permisos ni de costo.

**Decisión.**
1. **Un agente es una entidad del workspace** (`ai_agents` + `ai_agent_lists`,
   RLS) con instrucciones, listas, herramientas curadas, modo `propose|act` y
   topes (pasos por corrida, corridas por día, tokens por mes). Administrarlos
   exige la capacidad `manage_ai_agents` (por `can()`; ninguna ruta lleva
   `@AllowGuest()`).
2. **No tiene disparadores propios**: trabaja cuando una automatización ejecuta
   `ask_agent`. Así hereda todos los disparadores, presentes y futuros, sin
   acoplamiento: el motor llama a un `AgentHub` global que registra el módulo
   de agentes, y las etiquetas de los disparadores salen del mismo catálogo que
   el editor. La automatización encola; la corrida va en BullMQ `ai-agents`.
3. **Acceso**: en cada corrida se resuelve el acceso VIGENTE del dueño
   (`ownerActor`: rol, rol propio, equipos). Si es `null` (se fue, cuenta
   desactivada, `guest` o `client`), el agente se pausa y abre un Problema
   (ADR-S44). Las herramientas que ve el modelo son las del agente ∩ las
   capacidades del dueño; cada llamada se re-chequea y la escritura va por
   `RecordsService` y `CommentsService` con el ACL del dueño, `agentId` en la
   actividad y un tope de escrituras por corrida. Una persona no puede firmar
   como agente (el controller de comentarios descarta `metadata.agent`).
4. **Inyección**: el contenido del registro y las variables de la instrucción
   extra viajan etiquetados como datos; una herramienta no permitida queda como
   paso «Bloqueado» y no se ejecuta.
5. **Propuestas**: en modo `propose` los cambios se guardan como propuesta
   durable (`ai_agent_proposals`) con el contrato propone→aplica de ADR-S21,
   pero en Postgres en vez de Redis porque esperan a una persona. Se aplican
   por id con el acceso de QUIEN aplica, salteando los campos que cambiaron
   desde la propuesta. Las aprobaciones de ADR-S63 se usan como herramienta
   (`request_approval`), no como transporte. Aviso `agent` a quienes revisan
   (o al dueño), con correo y push apagados por defecto: un agente trabaja
   sobre muchos registros.
6. **Costo**: la misma resolución de IA y cuota del plan que el asistente
   (ADR-S21, S60, S61) más los topes del agente. Pasado un tope la corrida no
   arranca y avisa una vez; sin IA falla con el motivo y abre un Problema.
7. **Visibilidad**: `ai_agent_runs` guarda pasos, tokens y error; versiones en
   `ai_agent_versions` (últimas 30); «Probar» corre el mismo bucle en
   simulación (lee de verdad, no escribe).
8. El registro de herramientas del asistente acepta *appliers* y *extras* de
   `get_list_schema` de otros módulos; por eso `propose_create_ai_agent` vive en
   el módulo de agentes sin crear un ciclo.
9. Migrar una empresa lleva los agentes re-mapeados y pausados (sin corridas ni
   propuestas); `deleteTenant` los borra; los agentes no viajan en plantillas de
   lista ni al duplicar una lista (son del workspace).

**Consecuencias.** Un agente nunca amplía el acceso de nadie y sirve con
cualquier disparador nuevo sin tocar su código. El costo queda acotado por plan
y por agente. Queda pendiente disparar un agente a mano desde la ficha,
correrlo en lote sobre registros existentes, memoria entre corridas y modelo por
agente.

---

### ADR-S72 — Empezar fácil: bienvenida, datos de ejemplo y «Primeros pasos» (v0.1.318)

**Contexto.** Una empresa nueva caía en un índice de listas vacío y tenía que
entender sola qué es una lista, un campo y una vista. El usuario pidió que la
app sea fácil de entender desde el primer minuto (fase 7).

**Decisión.**
1. **Bienvenida.** Una empresa sin listas, vista por alguien con `manage_lists`,
   recibe tres caminos: descripción en lenguaje natural con IA, plantillas del
   sistema combinables por tipo de negocio, o en blanco. Se vuelve a abrir
   desde «Primeros pasos» («Agrega más») y crea lo nuevo aparte, sin tocar lo
   existente.
2. **Un solo motor.** Todo se crea con `BlueprintService.materialize`. La IA no
   inventa otro formato: devuelve un vocabulario reducido que pasa por
   `StructureTools.buildCreateListBlueprint` (el de `propose_create_list`) y por
   `listBlueprintSchema`. Quitar algo en la vista previa usa `pruneBlueprint`
   (shared, puro), la misma función en el navegador y en el servidor, con
   cascada (relación hacia una lista quitada, lookup/rollup, vista agrupada,
   automatización, widget, valores de ejemplo).
3. **IA: datos, costo y consentimiento.** Misma resolución que el asistente
   (ADR-S21/S60/S61), UN pedido de la cuota aunque haya reintento, tope de
   salida acotado. El asistente exige el opt-in de la empresa; este pedido
   único no (`resolve(…, { requireOptIn: false })`) porque lleva consentimiento
   en línea («Lo que escribas aquí se envía al proveedor de IA… No se envían
   registros. No activa el asistente para la empresa.»), registrado en la
   bitácora sin el texto. Lo que escribe la persona es DATO (delimitado y
   neutralizado, como ADR-S41). El modelo tiene una sola herramienta que
   entrega la propuesta y no escribe nada; la propuesta se valida y, si falla,
   hay un reintento con los errores. Corre en segundo plano con estado en Redis
   (2 h) y candado contra la doble creación.
4. **Datos de ejemplo.** Se recuerdan por id en `tenants.settings.onboarding`
   (lista → ids, más las automatizaciones sembradas, que no cuentan como
   «tuyas»). Borrarlos es el borrado en lote de la app (papelera, historial,
   Deshacer). No viajan en la migración de empresa: los ids cambian.
5. **«Primeros pasos».** El servidor calcula cada paso con datos reales de la
   empresa y la persona (la papelera no cuenta). Sólo «Mi trabajo» y «usar la
   app instalada» se marcan a mano, porque no dejan datos. Preferencias en
   `memberships.settings.onboarding` con un PATCH que mezcla. Invitados y
   clientes no los ven; `/onboarding/*` no lleva `@AllowGuest`.
6. **Contrato de la fase 7.** Registra `openGettingStarted` en el `helpBus`,
   ancla `data-tour="getting-started"` y sólo ofrece «Muéstrame» si
   `hasTour(id)`. Funciona sola.

**Consecuencias.** Sin migración ni dependencias nuevas, y sin cambios en el
MCP. La bienvenida se carga a pedido. Una propuesta mal armada nunca llega a la
base: o valida o se ofrece el camino por plantillas.

---

### ADR-S73 — Novedades: qué hay de nuevo en la app (v0.1.319)

**Contexto.** El operador publica versiones muy seguido y cada servidor se
actualiza solo (ADR-S13), pero nada en la app contaba qué cambió. Hacía falta un
canal que viaje con el código, que no inunde a nadie y que respete el
white-label, los roles y los invitados (fase 7).

**Decisión.**
1. **La novedad es de la plataforma** (`whats_new_entries`, sin `tenant_id` ni
   RLS, como `plans`): el rol de la app sólo puede leerla; la escriben la
   sincronización y la consola por la conexión base. Origen `release` u
   `operator`; tipo Nueva función, Mejora, Corrección o Aviso; cuerpo en formato
   sencillo (`markdownToRichDoc`) dibujado con React, nunca HTML crudo; imagen,
   video (sólo YouTube, Vimeo o Loom con `resolveEmbed`) y botón (ruta interna,
   https o recorrido con ruta de respaldo); público por roles base y planes,
   programación, vencimiento, destacada y estado `draft`/`published`/`hidden`.
2. **Catálogo en código** (`packages/shared/src/whats-new/catalog.ts`, clave
   estable `v<versión>-<tema>`). Al arrancar se sincroniza de forma idempotente
   (`pg_advisory_xact_lock` + UNIQUE): inserta lo nuevo, actualiza lo que el
   operador no editó y respeta lo editado y el estado. Una entrada inválida se
   descarta con su motivo en el log. **Agregar la novedad de una versión es
   parte del ritual de publicación** (regla 8 de `CLAUDE.md` §6); el test del
   catálogo revisa formato, rutas, voseo y que no aparezca el nombre del
   producto.
3. **«Sin ver» por llegada.** `announce_from` es el momento en que la novedad
   llegó a este servidor (null = historial). Es nueva para quien ya tenía
   cuenta en ese momento y no la vio: un servidor que se actualiza tarde igual
   la muestra (la fecha visible sigue siendo la de la versión), una persona
   nueva no recibe el historial, se anuncian 6 la primera vez y como mucho 8 por
   actualización. Lo del operador se anuncia desde su publicación y no es nuevo
   para quien lo escribió.
4. **Lo visto es por persona y global** (`whats_new_views`: vista, abierta,
   clic, descartada, presentada), con RLS por `app.user_id`: la novedad es de la
   plataforma, así que no va por empresa; la empresa activa sólo decide quién
   la ve. Impersonando no se marca nada; borrar la cuenta borra lo suyo.
5. **Un pedido** (`GET /me/whats-new`) trae historial, contador, avisos y
   destacada. Un invitado sólo recibe avisos y el cliente del portal no llega.
6. **Destacadas**: una por sesión y como mucho una cada 12 h por navegador; una
   vez por persona (`presented_at`), sólo durante su primer mes, nunca a
   invitados ni impersonando, y nunca encima de otra cosa (un diálogo, un menú,
   un campo con foco o una capa con `data-help-overlay`): esperan. Un aviso
   nunca es destacado: va en la franja.
7. **Consola**: lista con estadísticas y editor con vista previa hecha con los
   componentes reales. Editar una de versión la marca `edited` y «Restaurar» la
   devuelve al catálogo; las de versión no se borran, se ocultan. La autoría
   queda en la fila y en el log (la consola no lleva bitácora de la
   configuración de plataforma).
8. **Imágenes**: el tipo se decide por los bytes (PNG, JPEG, WebP o GIF, nunca
   SVG), hasta 5 MB, en el almacenamiento de la plataforma; se sirven sin sesión
   con `nosniff`, `CSP: sandbox` y caché permanente, y se borran cuando ya nadie
   las usa.
9. **Contrato de la fase 7**: `openWhatsNew({id})` y
   `data-tour="topbar-whats-new"`.

**Consecuencias.** Cada versión trae su novedad sin trabajo extra en los
servidores y el operador conserva la última palabra. Nadie se inunda y nadie se
pierde lo que llegó con una actualización. Quedan afuera el aviso por correo o
push, la traducción, pedir opinión y las novedades por empresa.

### ADR-S74 — Ayuda dentro de la app: recorridos propios, guías como datos y ayuda del operador (v0.1.320)

**Contexto.** El usuario pidió que la app «se entienda sola». Con decenas de
módulos, el estado vacío y la bienvenida de «Empezar fácil» (ADR-S72) no
alcanzan: hace falta mostrar DÓNDE está cada cosa y responder «¿cómo hago X?»
sin salir de la app. Además, como la app es white-label, el texto no puede
nombrar el producto y el contacto de soporte es del operador.

**Decisión.**
1. **Motor de recorridos propio**, sin librerías (driver.js, shepherd,
   intro.js): ninguna convive bien con los portales y el foco de Radix, con el
   scroll del `<main>` en vez de la ventana ni con un layout que cambia por
   ruta y dispositivo, y sumaban una dependencia con su propio CSS. El motor
   es una capa por portal al `<body>` con velo de cuatro bloques y un recorte
   con anillo. Antes de mostrar un paso espera a que el elemento aparezca,
   esté quieto y se vea bien, con un tope; si no aparece, el paso sale del
   total. Atrapa ←, → y Esc en fase de captura, encierra el Tab en el globo y
   quita el `aria-hidden` que pone Radix. Los pasos son datos: `target`
   (`data-tour`), `route`, `advanceOn: 'next' | 'click'`, ubicación, y
   filtros por capacidad, rol y dispositivo. Un test estático exige que cada
   `target` exista en el código.
2. **Guías como DATOS** en `packages/shared`: formato `HelpGuide` con título
   en pregunta, categoría, pantallas, pasos en formato sencillo, consejo,
   recorrido y relacionadas; el mismo formato para las 50 del sistema y las
   del operador. Se dibujan sin innerHTML y los enlaces sólo pueden ser https,
   mailto o rutas internas. El catálogo va en un chunk aparte, marcado como
   expresión pura.
3. **Progreso por persona y empresa** en `memberships.settings.guides`, con
   un PATCH que mezcla y sólo toca su clave (convive con `onboarding` y con
   Novedades). Al impersonar no se escribe nada.
4. **Ayuda del operador** en Redis `platform:help` (soporte, video por guía
   validado con `resolveEmbed`, guías ocultas y guías propias por rol y
   pantalla), igual que otras configuraciones de plataforma; viaja en el
   snapshot. Lectura tolerante: con un valor corrupto o Redis caído quedan las
   guías del sistema. El operador no edita el texto de las guías del sistema
   (mejoran con cada versión): las oculta y escribe las suyas.
5. **Acceso**: miembros sí; invitados y clientes del portal no. Escribir en la
   plataforma exige superadmin con sesión de contraseña.
6. **Convivencia con las otras entregas** por el helpBus: este módulo registra
   `startTour`, `hasTour` y `openHelp`. Toda capa de ayuda lleva
   `data-help-overlay`, el ofrecimiento de bienvenida espera mientras haya
   otro diálogo abierto, y como vive en la misma esquina que el botón de
   «Primeros pasos», sube por encima de él.
7. **Mantenimiento** (regla 9 de `CLAUDE.md` §6): un botón o pantalla
   importante nueva lleva su `data-tour`, y si cambia cómo se hace una tarea
   se actualiza su guía y su recorrido.

**Consecuencias.** Agregar un recorrido o una guía es agregar datos y anclas,
no un release de infraestructura. Una pantalla que cambia puede romper un
recorrido, y el test de anclas lo detecta en CI. El texto de las guías del
sistema mejora con cada versión para todas las instalaciones. Quedan afuera
editar las guías del sistema, recorridos dentro del constructor de formularios
y del acceso al portal, otros idiomas, métricas de uso y que el asistente IA
consulte las guías.

**Alternativas descartadas.** Una librería de recorridos (dependencia y
choques con Radix y el scroll del `<main>`). Guardar las guías en Postgres
(son de la plataforma y versionadas con el código; lo editable del operador
es poco y vive en Redis). Dejar que el operador edite las guías del sistema
(se perderían las mejoras de cada versión).

---

### ADR-S75 — Centro de aprendizaje: manual como datos, ilustraciones animadas y capturas reales en el release (v0.1.322)

**Contexto.** La ayuda de la fase 7 (ADR-S74) quedó corta: el usuario la
calificó de «muy básica, poco ilustrativa y corta», sin explicar los ajustes
de cada pantalla ni dar ideas de qué se puede armar, y pidió imágenes o
animaciones como las de ClickUp. Eligió las dos cosas a la vez: animaciones que
explican la idea y capturas reales que se regeneran solas en cada versión.

**Decisión.**
1. **Un manual por módulo como DATOS** (`apps/web/app/admin/learn/content/`):
   cada módulo son dos archivos, `<id>.meta.ts` (título, grupo, portada,
   artículos con resumen, minutos, nivel, `needs` y `operatorOnly`; se carga
   siempre para el índice y el buscador) y `<id>.content.ts` (los bloques de
   cada artículo; se carga a pedido). Se descubren con `import.meta.glob`:
   agregar un módulo es agregar archivos, sin índices a mano. Los bloques son
   un vocabulario cerrado (párrafo en formato sencillo, título, pasos, tabla de
   ajustes, aviso, ejemplo de un negocio, animación, captura con su animación
   de respaldo, tarjetas, preguntas, botones y atajos) que se dibuja sin
   innerHTML.
2. **Ilustraciones animadas en React + CSS** (`illustrations/items/<clave>.tsx`,
   un chunk por ilustración): escenario fijo de 480×300 que se escala al
   ancho, colores SÓLO de los tokens del tema (toman la marca de cada empresa
   y funcionan en oscuro), animación con keyframes cuyo estilo base es el
   cuadro final (con «reducir movimiento» se ve la escena completa), pausadas
   fuera de pantalla. Sin Lottie ni video: nada que diseñar aparte, nada que
   pese megas y todo se adapta al tema y a la marca.
3. **Capturas reales grabadas en el release** (`scripts/help-captures/`): un
   escenario por módulo describe pasos (ir, tocar, escribir, arrastrar,
   foto); `ci.sh` levanta una copia efímera de la app, crea la empresa de
   ejemplo «Café Aurora» con plantillas y datos creíbles, graba cada demo con
   Playwright y guarda los cuadros en WebP con la zona que se toca. Corre en el
   workflow de release con `continue-on-error`: si falla, la versión sale sin
   capturas y cada artículo muestra su animación de respaldo. El reproductor
   anima el cursor, acerca la zona, muestra el texto que se escribe y se
   amplía a pantalla completa.
4. **Puerta de entrada**: ítem «Aprende» en el riel (panel con el índice del
   manual), botón en la Ayuda y resultados en Ctrl+K. Artículos con lo que
   hace falta por rol («Lo hace un administrador»), los del operador sólo para
   el superadmin, progreso de lectura por dispositivo.
5. **El test es el editor**: `content.test.ts` exige que cada artículo exista
   en los dos archivos, tenga al menos una imagen, apunte a animaciones,
   capturas, íconos, recorridos y artículos que existen, y que el texto sea
   español neutro (límites de palabra con tildes), sin el nombre del producto
   ni jerga. La guía de redacción está en `docs/learn-authoring.md`.

**Consecuencias.** 27 módulos y 191 artículos (~120.000 palabras) con 207
ilustraciones y 110 capturas reales: cada pantalla con sus ajustes explicados y
ejemplos de negocios reales. Las capturas se mantienen solas con cada versión;
una pantalla que cambia mucho puede dejar un escenario fallando, y ese artículo
cae a su animación. El manual creció la carga del primer acceso a «Aprende»,
no la de la app (todo es a pedido). Escribirlo destapó y corrigió bugs reales
(variables de búsquedas en automatizaciones, cliente del ticket creado a mano,
textos con el nombre del producto o jerga).

**Alternativas descartadas.** Videos grabados a mano (se desactualizan con cada
versión y pesan). GIFs (pesados, sin tema oscuro ni marca). Lottie (otra
herramienta de diseño y otra dependencia). Un sitio de documentación aparte
(no conoce el rol de quien lee ni la marca de su empresa, y saca a la persona
de la app).

**Addendum v0.1.364 — Las capturas y las pruebas, en varias máquinas a la
vez.** Una versión tardaba ~36 minutos en estar publicada: ~16 de pruebas de la
API antes de fusionar (cada archivo levanta su propio Postgres y Redis y corren
en serie) y ~20 del release, de los cuales ~17 eran las capturas grabadas una
detrás de otra en una sola máquina. Se repartió el trabajo:

- **Pruebas**: `ci.yml` corre lint, tipos, build y las pruebas de shared en un
  job y las de la API en **4 máquinas** (`vitest --shard`); un job final
  llamado `ci` junta el resultado, así el check que se espera para fusionar
  sigue teniendo el mismo nombre. No corre al fusionar a main: el squash deja
  en main el mismo árbol que ya pasó en el PR.
- **Capturas**: el release compila una vez (artefacto), graba las capturas en
  **5 máquinas** y un último job junta los cuadros, rehace `demos.json`
  (`manifest.mjs`) y arma el bundle. El reparto (`shard.mjs`) es por ARCHIVO de
  escenarios —las demos de un archivo pueden depender de lo que dejó la
  anterior— y pesa cada archivo con lo que tardaron sus demos la última vez
  (`timings.json`; `timings.mjs` lo refresca con el log de un release): del más
  pesado al más liviano, a la máquina con menos carga. Es determinístico, así
  cada máquina calcula sola qué le toca. Si una parte falla, la versión sale con
  las demás.
- **Lo que tarda en estar listo se prepara antes**: un archivo de escenarios
  puede exportar `prepare(ctx)`, que corre antes de sus demos (los avisos de
  recordatorio dependen del reloj de cada minuto).

Al revisarlo aparecieron fallas de las capturas: la demo de la campana leía
mal la respuesta de la bandeja (`{ data: { items } }`) y esperaba siempre sus 2
minutos completos; «Publicar el formulario» no veía la página pública —el API
de las capturas corre en modo desarrollo y pedía los módulos de vite, que el
servidor estático no tiene; ahora `ci.sh` fija `WEB_DIST_DIR`—, y «Crear un
formulario» buscaba un botón que pasó a ser un selector. Tiempo esperado: ~5
minutos de pruebas y ~10 de publicación.

**Addendum v0.1.390 — Las capturas se reutilizan.** Grabar las 110 demos en
cada versión costaba ~10 minutos aunque el cambio no tocara ninguna pantalla
(pedido del usuario: "no hagas trabajo innecesario… volver a tomar captura de
todo por un cambio menor"). Ahora el job `gate` baja el paquete de la versión
anterior y saca sus capturas (`web/help-media`, ~34 MB, ~5 s); `plan.mjs`
decide qué grabar: los **archivos de escenarios que cambiaron** desde esa
versión (`git diff` contra su etiqueta) y los que tienen una demo que falta
(nueva o que falló). Las máquinas son las que hagan falta (1 a 5, unos
3 minutos de trabajo cada una); sin nada que grabar, el job de capturas no
corre. `run.mjs` acepta `HC_FILES` y `merge.mjs` junta: cada demo grabada
reemplaza ENTERA a la anterior, las demás quedan y las que ya no existen en los
escenarios se quitan. Todo de nuevo: «[capturas]» en el mensaje del commit o el
input «todas» del workflow (también «ninguna»). Para regrabar UN módulo porque
su pantalla cambió, se toca su escenario. Si algo falla al grabar, la versión
sale con las capturas anteriores (antes salía sin esas demos).

---

### ADR-S76 — Galería de ideas: casos de uso como datos que se ACTIVAN sobre las listas de la empresa (v0.1.323)

**Contexto.** El centro de aprendizaje (ADR-S75) explica cada pantalla, pero
la persona que recién llega todavía no sabe QUÉ hacer con tantas piezas
(automatizaciones, integraciones, cobros, agendas, tableros). Las recetas de
automatización de v0.1.167 existían, pero pedían abrir el editor, completar
destinatarios y valores a mano, y estaban escondidas en «Desde plantilla».

**Decisión.** Una galería **«Ideas para tu negocio»** (`/ideas`, dentro de la
sección Aprende del riel) con ~40 casos de uso reales en ocho categorías. Cada
idea es un DATO (`apps/web/app/admin/ideas/catalog.ts`): el problema que
resuelve, cómo funciona en pasos, una ilustración del manual, las apps que
necesita y un **plan de activación**, de cuatro tipos:

- `automations`: una o varias automatizaciones escritas con ROLES (la key del
  rol ocupa el lugar del slug, como las recetas) y respuestas
  `{ $q: 'pregunta' }` / `[[q:pregunta]]`. La activación es PURA
  (`activate.ts`): respuestas → `$message` (acción neutra que se convierte en
  la de la app de mensajería de la conexión elegida: WhatsApp, WhatsApp
  oficial, Telegram o Slack) → roles a campos con `remapAutomationSlugs` →
  validación con `createAutomationSchema` y con lo que el servidor rechazaría
  ACTIVO (correo sin destinatario, webhook sin dirección, condición sin valor).
  Las automatizaciones se GUARDAN por el endpoint de siempre — un clic en el
  caso común — y también se pueden abrir en el editor antes.
- `list` / `dashboard`: aplican las plantillas del sistema existentes.
- `go`: llevan a la pantalla donde se configura (formulario, agenda, portal,
  agente de IA), porque piden decisiones sin un buen valor por defecto.

La sugerencia es la clave del «un clic»: la lista por nombre (`listHints`, o la
de `?lista=` cuando se llega desde una lista), los campos con
`suggestRoleMapping` endurecido (`suggestIdeaMapping`: un rol que acepta
`text` sólo como respaldo —un teléfono— no se lleva cualquier texto, y el
«título» es el campo de título de la lista) y las respuestas por defecto (el
correo de quien activa o «al responsable», la opción adivinada por su
etiqueta, días, la primera conexión de la app). Lo que falta se marca con su
explicación y el botón se deshabilita.

Con el tope de automatizaciones activas del plan lleno, «Activar» ofrece
**guardarla en pausa** (la misma idea, activable después). Una idea ya
activada en esa lista avisa antes de duplicarla.

**Dónde aparece.** Aprende (enlace en el panel y banner en la portada), Ayuda,
Ctrl+K (las ideas salen al buscar), las automatizaciones de cada lista
(«Ideas para esta lista»: las que encajan por tipo de campo, primero las que
se parecen por nombre) y el artículo de recetas del manual.

**Consecuencias.** Sin backend nuevo: todo pasa por endpoints existentes, con
los permisos de siempre (quien no puede crear automatizaciones, listas o
tableros ve «Lo activa un administrador»). `ideas.test.ts` arma CADA idea con
datos de prueba y la valida con el schema del servidor, comprueba que su
ilustración y su artículo existan y revisa el lenguaje visible (español
neutro, sin el nombre del producto ni jerga): una idea mal escrita rompe el
test, no a la persona.

**Alternativas descartadas.** Guardar las ideas en el servidor (no aportan
nada que el catálogo en código no tenga, y viajan con cada versión). Abrir
SIEMPRE el editor (era el flujo de las recetas: demasiados pasos para quien
no sabe automatizar). Marcar «ya activada» en el servidor (se resuelve
mirando las automatizaciones de la lista por nombre).

---

### ADR-S77 — Recorridos visuales e interactivos: portada, ilustración por paso, «hazlo tú» y cierre (v0.1.324)

**Contexto.** Los recorridos de ADR-S74 eran un globo de texto con «2 de 8» y
una barra: el usuario los encontró poco vistosos, poco interactivos y
cortos. El centro de aprendizaje (ADR-S75) ya tenía 207 ilustraciones
animadas con los tokens del tema que los recorridos no usaban.

**Decisión.** El motor (`help/tour/`) arma cada corrida como **portada →
pasos → cierre** (`buildRun`): la portada muestra la ilustración del
recorrido, cuánto dura, cuántos pasos y «Vas a ver»; el cierre celebra
(papel picado, check animado), lista «Lo que viste», ofrece los recorridos
sugeridos (`next`) y la guía completa de Aprende (`learn`). El progreso
(`stepProgress`) no cuenta la portada ni el cierre, y quien acepta el
ofrecimiento de bienvenida entra sin portada (`skipIntro`). Cada paso puede
llevar una ilustración del registro de Aprende (`art`) y un consejo (`tip`);
el globo tiene una flecha hacia lo resaltado y puntos de avance. Pasos
**interactivos**: `appear` (avanza cuando aparece `waitFor` —la ficha, un
diálogo— sea por el clic de la persona o por «Hacerlo por mí») e `input`
(invita a escribir y celebra al hacerlo); lo que hay que tocar «late» y una
mano lo señala. Dos recorridos nuevos («Tu día a día», «Aprende, ideas y
novedades») y una **galería** por tema en la portada de Aprende
(`#recorridos`) con su ilustración, minutos y «Hecho». Las piezas pesadas
(portada, cierre, ilustración) van en un chunk aparte (`TourCards`) que se
baja al empezar un recorrido.

**Consecuencias.** Un recorrido sin ningún paso a la vista no se marca como
hecho y el cierre lo explica (antes, un aviso). Si hay un diálogo modal
debajo (la ficha), la capa corta su `focusout` para que no le robe el foco al
globo. El test de recorridos verifica que cada portada, ilustración, guía de
Aprende, recorrido sugerido y `waitFor` exista.

**Alternativas descartadas.** GIFs o videos por paso (pesan, no siguen la
marca ni el modo oscuro y quedan viejos con cada cambio de pantalla).
Bloquear «Siguiente» hasta que la persona escriba (frustra: se invita y se
celebra, no se obliga).

---

### ADR-S78 — Novedades con ilustración animada, captura real y carrusel (v0.1.325)

**Contexto.** Las novedades de ADR-S73 eran texto con una imagen opcional que
casi nadie sube: el usuario las comparó con las de ClickUp, que traen una
imagen o una pequeña animación, y pidió que también las ya publicadas se
vieran así. La app ya tenía 207 ilustraciones animadas (ADR-S75) que se
dibujan con los colores del tema y de la marca, y las capturas reales que
graba el release.

**Decisión.** Una novedad gana `media` (una sola columna jsonb en
`whats_new_entries`, migración 0093, validada con `whatsNewMediaSchema` en
shared): `illustration` (clave de una ilustración de Aprende), `demo` (clave
de una captura real; sin capturas en el servidor se ve la ilustración) y
`slides` (hasta 6 diapositivas con título, texto e ilustración, captura o
imagen). Se guardan CLAVES, nunca HTML ni archivos: una ilustración que una
versión futura ya no trae se ignora (`readWhatsNewMedia` lee con tolerancia).
El orden de lo que se muestra es carrusel → imagen → captura → ilustración.
El componente (`WhatsNewVisual`, carrusel con flechas, puntos, ← →, deslizar
con el dedo, pausa y avance solo cada 7 s mientras se ve) vive en su propio
chunk y se pide sólo cuando una novedad trae algo visual. Todas las novedades
del catálogo traen su animación o su carrusel (lo exige el test de shared, y
el del front verifica que cada clave exista), y la sincronización se la pone a
las ya publicadas. Una novedad que el operador editó ANTES de esta versión
(`media = '{}'`, nunca eligió nada) recibe lo visual del catálogo sin tocar su
texto (`mediaBackfills`); lo que guarda la consola siempre trae sus tres
claves, así «lo quitó a propósito» no se confunde con «nunca lo eligió». La
consola suma «Animación y carrusel» al editor (selector de ilustraciones con
vista previa, captura, diapositivas con subir/bajar/quitar e imagen propia) y
la vista previa lo muestra en vivo. Una imagen subida para una diapositiva no
se borra mientras otra novedad la use.

**Alternativas descartadas.** GIFs o videos por novedad (pesan, no siguen la
marca ni el modo oscuro y hay que regenerarlos con cada cambio de pantalla).
Columnas separadas por cada pieza visual (el carrusel es una lista; jsonb
validado alcanza y no obliga a otra migración para la próxima pieza).

---

### ADR-S79 — Barras del sistema neutras y ofrecimiento de instalación (v0.1.326)

**Contexto.** La app instalada (ADR-S68) pintaba las barras del sistema
—la de arriba con la hora y, en Android, la de abajo— con el color PRIMARIO
de la empresa (`theme-color` del manifiesto y de la meta). Con un primario
vistoso (fucsia, naranja) toda la interfaz se veía rara, y no había forma de
cambiarlo sin cambiar el primario. Además instalar exigía encontrar «Instalar
la app» en el menú de la persona (v0.1.321).

**Decisión.** (a) `branding.app_bar_color` (sin migración, en
`tenants.settings.branding`; `appBarColorSchema`): `null` = **neutro**, el
fondo de la barra superior de la app (#ffffff en claro, #121212 en oscuro);
`'brand'` = el primario, como antes; un hex = ese color. `resolveAppBarColor`
(shared) es la única regla: la usan el manifiesto (siempre en claro: no sabe
del tema de la persona; `background_color` del arranque queda blanco) y la
meta que pinta `useBranding`, que sigue al tema de la app; el HTML arranca en
#ffffff y el pre-pintado del tema la pasa a #121212 antes de montar React. El
boot público (`/public/boot`) lo trae para el dominio de una empresa. Ajuste en
Ajustes → Marca → «Barras del teléfono» con vista previa de un teléfono.
(b) **Ofrecimiento automático** (`InstallOffer`, reglas puras en
`lib/pwa/installOffer.ts`): la primera vez en cada dispositivo, a los 6 s y en
una pantalla tranquila, nunca encima de otro diálogo, recorrido o bienvenida ni
impersonando. Con `beforeinstallprompt` se ofrece «Instalar» (la ventana del
navegador); sin él, sólo donde instalar es con pasos y no hay otra señal
—iPhone/iPad, Android con Samsung Internet o Firefox, Safari del Mac— con «Ver
cómo». En Chrome/Edge sin el evento la app suele estar ya instalada: no se
insiste. Memoria por dispositivo en `localStorage` (`imcrm:install-offer`):
una vez, una segunda a los 30 días si se descartó, y nunca más al instalarla.

**Alternativas descartadas.** Derivar un tono suave del primario por defecto
(un tinte de un color vivo sigue llamando la atención y no combina con la
barra superior blanca/negra de la app). Mostrar el aviso nativo del navegador
(`beforeinstallprompt` sin `preventDefault`): no existe en Safari ni Firefox y
en Chrome es una barra genérica que no explica para qué sirve instalarla.

**Addendum v0.1.346 — de dónde sale la barra de abajo en Android.** Lo que se
asumió en v0.1.328 (que la barra de navegación de la app instalada sale del
`background_color`) era falso. En Chrome (`WebappIntentDataProvider`,
`CustomTabNavigationBarController`), con `WebAppNavigationBarThemeColor`
activo por defecto, esa barra se pinta con el **`theme_color` del manifiesto**
guardado en la WebAPK, y como Chrome no lee un color para el modo oscuro usa el
mismo en los dos modos: el blanco neutro dejaba una franja blanca en modo
oscuro. **Decisión**: el manifiesto lleva `theme_color` sólo si la empresa
eligió un color (`chosenAppBarColor`, shared). Con las barras neutras no lo
lleva y Android usa su barra del sistema, que sigue el modo del teléfono; la
barra de arriba la sigue pintando la meta `theme-color`, que la app ajusta al
tema. Un color elegido se usa en los dos modos (se avisa en Ajustes → Marca).

---

### ADR-S80 — Marca de la plataforma, inicio de sesión y pantalla de arranque (v0.1.327)

**Contexto.** Tres reportes del usuario sobre v0.1.326. (1) La barra de abajo de
la app instalada seguía con el color de la marca aunque el servidor ya servía
el manifiesto neutro: el teléfono **guarda** los colores e íconos con los que
se instaló la app (en Android, en la WebAPK) y los actualiza por su cuenta,
días después; la meta `theme-color` sólo cambia la barra de arriba. (2) La app
traía un ícono "de fábrica" (una chispa en un cuadrado teal) en el favicon, los
íconos de la app instalada y el riel, que se leía como el logo de la marca sin
serlo, y el login era una tarjeta mínima. (3) El arranque mostraba una pantalla
en blanco y después una ruedita.

**Decisión.** (a) **Marca de la plataforma** (Plataforma → Marca, superadmin):
nombre de la app, logo (y opcional para modo oscuro) e ícono, en Redis
`platform:brand` (`platformBrandSchema`, lectura tolerante campo por campo;
viaja en el snapshot). Las imágenes van al almacenamiento de la plataforma
(`platform/brand/<hex>.png`) y se sirven sin sesión desde
`/api/v1/public/brand/images/` con `nosniff`, `CSP: sandbox` y cache inmutable.
El **navegador** convierte lo que sube el operador (SVG, JPG, WebP) a PNG con un
canvas y genera los siete tamaños del ícono (any 192/512, maskable 192/512 con
zona segura, Apple 180 con fondo, 96 y el favicon de 32), más el original de
512 para regenerarlos si cambia el color de fondo: el servidor sólo acepta PNG
reconocido por la cabecera IHDR (≤4096 px, ≤2 MB) y no necesita una librería
de imágenes nativa. El boot público trae la marca (`platform`); el manifiesto
usa su nombre e íconos **sólo en el dominio de la plataforma** — en el dominio
de una empresa nunca (white-label). Dentro de la app manda el logo de la
empresa (Ajustes → Marca) y, si no tiene, el ícono de la plataforma; sin nada
subido, las **iniciales** del nombre (`BrandMark`) y un ícono neutro de fábrica
(cuadrícula 2×2 en gris carbón, que no pretende ser un logo). (b) **Login
nuevo**: formulario limpio a la izquierda (logo o nombre arriba, mostrar la
contraseña, «¿La olvidaste?» junto a la etiqueta, errores con ícono, 2FA y
recuperación con su estado) y, en pantallas anchas, una mitad con las
ilustraciones animadas del centro de aprendizaje que rotan; en modo oscuro sin
un logo para fondos oscuros se muestra el nombre. (c) **Pantalla de arranque
en el HTML** (`#imcrm-boot`): visible desde el primer cuadro, con el logo o el
nombre que la app recordó en la última visita (`imcrm:splash` en localStorage;
sólo rutas del propio origen; la primera vez sólo la barra) y una barra fina
animada; React no la reemplaza: se desvanece cuando aparece el login o la app
(`BootSplashDone`), con una red de seguridad de 20 s. (d) La **actualización
diferida del teléfono** se explica donde se toca (Ajustes → Marca y Plataforma
→ Marca): para verlo ya, quitar la app y volver a instalarla.

**Alternativas descartadas.** Generar los íconos en el servidor con sharp
(decenas de MB nativos para algo que el navegador hace igual). Usar el logo de
la empresa como ícono de la app instalada en su dominio (un logo apaisado o
transparente se ve peor que el neutro; queda pendiente un ícono propio por
empresa). Dibujar el logo con un filtro blanco en modo oscuro (rompe los logos
de color).

**Addendum (v0.1.328) — la barra de abajo en modo oscuro y el ícono desde el
logo.** Seguía blanca en oscuro aun con la app reinstalada: en Android la barra
de navegación de la app instalada (y el fondo de su pantalla de inicio) los
pinta el `background_color` del **manifiesto**, no la meta `theme-color`, y un
manifiesto tiene un solo color. Ahora el manifiesto acepta `?scheme=dark`
(`background_color` y `theme_color` neutros en #121212; un color de barras
elegido por la empresa se respeta) y el enlace `<link rel="manifest">` lleva el
tema de ESE dispositivo: lo fija el pre-pintado del HTML y lo actualiza la app
al cambiar de tema (`applyManifestScheme`). El teléfono lo lee al instalar y,
en sus revisiones periódicas, se entera del cambio de tema; el `id` no cambia,
así que es la misma app. Segundo reporte: la app instalada salía con el ícono
genérico porque se subió el logo pero no el ícono. Un logo casi cuadrado (un
isotipo, proporción 0,75–1,34) pasa a ser también el ícono al subirlo si no hay
ícono propio, y para los logos ya subidos hay «Usar el logo como ícono»; el
logo se guarda ahora hasta 512 px de alto (antes 160) para que sirva de ícono
sin verse borroso, y la vista previa muestra el ícono genérico real (antes,
unas iniciales que no eran lo que se instalaba).

**Addendum (v0.1.329) — la apertura de la app: esqueleto en vez de logo, e
ícono sin disco.** Al usuario no le gustó cómo abría la app instalada: el logo
grande en el centro dentro de un círculo de color, y después otra pantalla con
el logo más chico. Son dos pantallas distintas. La PRIMERA la dibuja Android
12+, no la app: el ícono maskable recortado en círculo sobre el
`background_color` del manifiesto; ninguna app web la puede quitar. Lo que se
controla es su contenido, y el círculo de color era el fondo del ícono (#f4f4f5,
distinto del blanco de la app). Ahora el fondo del ícono es, por defecto, **el
mismo que el de la app** (`icon_background_auto`: blanco en claro, #121212 en
oscuro), así Android muestra el logo solo; se genera un juego maskable oscuro
(`maskable_dark_192/512`, opcional: los juegos viejos siguen valiendo) y el
manifiesto `?scheme=dark` lo usa. Elegir un color propio sigue siendo posible
(y Plataforma → Marca explica que se verá como un círculo de ese color); un
juego guardado antes muestra «Actualizar ícono», que lo regenera desde el
original y guarda en un clic, y la vista previa suma «Al abrir». La SEGUNDA
pantalla (la del HTML, ADR-S80) deja de repetir el logo: el usuario eligió,
entre maquetas, que **la app se arme al instante**: mientras baja el JavaScript
se ve el contorno de la app —riel, panel, barra superior y filas grises que
laten— con una línea de carga arriba, como Notion o ClickUp. Calza con las
medidas reales (escritorio y celular, panel plegado respetado) y usa los colores
REALES del riel y de la línea en cada tema, recordados en el dispositivo
(`imcrm:splash`, sólo `rgb()` validados; el riel lleva el color de la marca y
uno gris que de golpe se vuelve verde sería otro salto). Sólo aparece si la
última apertura fue con sesión; antes del login, fondo liso con la línea.

### ADR-S81 — La promoción vive fuera de la app: sitio del producto, la app sin indexar y el origen de cada alta (v0.1.331)

**Contexto.** El usuario quiere promocionar la app con SEO y preguntó si hacerle
un «home» a la app o una landing en otro sitio (imaginawp.com). La app es un SPA
que se dibuja con JavaScript (el HTML inicial no trae texto), su raíz responde
también en los dominios propios de las empresas y en el portal de sus clientes
(white-label, ADR-S17/S28), y cada cambio suyo es un release. Un sitio que
posiciona necesita blog, una página por función y por caso de uso, y cambiar
sin tocar la app.

**Decisión.** (1) La promoción vive en un **sitio propio del producto**, en
WordPress (lo que el usuario domina, con Rank Math/Yoast), en
**`imagina.cloud/base`**: imagina.cloud es la marca paraguas de sus apps
(base.imagina.cloud, was.imagina.cloud), así que la raíz presenta la marca y
cada producto tiene su carpeta; la autoridad del dominio la comparten todos.
Se descartó imaginawp.com como casa del producto (el nombre dice «WordPress» y
el público no es de WordPress; queda para enlazar hacia el sitio) y la raíz de
imagina.cloud (mover después de la raíz a una carpeta cuesta posicionamiento).
(2) **La app no se indexa**: `X-Robots-Tag: noindex, nofollow` en TODA respuesta
del API (un hook `onSend` que respeta una página que fije la suya) y
`<meta name="robots">` en los HTML del SPA y del portal (la página pública de
tableros ya lo tenía). `robots.txt` **deja rastrear** a propósito: si bloqueara,
el buscador no podría leer el `noindex` y listaría las direcciones igual. Así lo
que publican las empresas (formularios, agendas, listas, tableros, páginas
legales) no aparece en Google sin que nadie lo decida, y la app no compite con
el sitio. (3) **Plataforma → Marca → «Sitio del producto»**
(`platform_brand.marketing_url`, sólo https): el login muestra «Conoce …» con
el enlace, sólo en el dominio de la plataforma (`useAppIdentity` lo anula en el
de una empresa). (4) **`/registro`** (y `?registro`) abre directo el alta: es
a donde apunta el botón del sitio. (5) **De dónde vino cada alta**: el SPA toma
al ENTRAR los `utm_*`, `ref` y la página anterior si es de otro sitio
(`captureSignupAttribution`), los recuerda 30 días en el dispositivo (una
visita directa no pisa una con origen; una con origen nuevo, sí), limpia la
barra y los manda con el registro (`attribution`, `z.unknown()` en el schema:
el servidor lo lee con `parseSignupAttribution` campo por campo y un valor raro
se descarta, nunca hace fallar el alta). Se guarda en
`tenants.settings.signup` con la fecha; de las URLs sólo origen + ruta (la
consulta puede traer tokens). La consola lo muestra bajo «Alta» de cada empresa
(«Desde sitio», con el detalle al pasar el mouse) y el KPI de Empresas cuenta
las altas de 30 días por origen (`signups_by_source`: fuente, si no `ref`, si
no el sitio de donde vino, si no «Directo»; se lee sólo `settings->'signup'`).
Sin migración.

**Consecuencias.** El sitio enlaza el registro como
`https://base.imagina.cloud/registro?utm_source=sitio&utm_campaign=<página>`.
Las empresas que crea el operador o que llegan por invitación no tienen origen
(null). Un servidor con el `.env`/proxy de siempre no necesita cambios: el
`robots.txt` sale de la raíz de `dist-cloud`, que el proxy ya sirve. Queda
fuera, a propósito: permitir que una empresa indexe su agenda o su formulario
público (hoy nada se indexa).

---

### ADR-S82 — SMS con la cuenta de cada empresa: cinco proveedores, contador compartido, Ley 2300 y estado de entrega (v0.1.332)

**Contexto.** Las empresas avisan por SMS lo que no puede esperar a que abran
el correo: la cita de mañana, el pago vencido, el pedido listo. WhatsApp
(ADR-S69) no lo reemplaza: no todo cliente lo usa y una plantilla aprobada no
siempre está a mano. Cada proveedor de SMS tiene su propia API, su forma de
cobrar (por segmento: un SMS con una tilde cuesta más del doble) y su forma de
avisar si llegó. Y en Colombia la Ley 2300 de 2023 limita el horario de los
mensajes comerciales y de cobranza.

**Decisión.**
(1) **La cuenta es de la empresa**: cinco integraciones por clave en la
categoría «Mensajes de texto (SMS)» — Twilio (cualquier país), BulkGate
(200+ países), Infobip, LabsMobile (España y Latinoamérica) y Onurix
(Colombia) — y «API personalizada» para cualquier otro. Nada sale por una
cuenta del operador. La credencial se verifica contra el proveedor antes de
guardarse, con el motivo traducido, y queda cifrada (`SECRETS_KEY`, como el
resto de las conexiones); el saldo que devuelve la verificación queda en el
nombre de la conexión. Cada conexión tiene país por defecto (CO) para los
números sin indicativo y su ritmo de envío masivo (mensajes por segundo).
(2) **Una capa común de proveedores, pura** (`apps/api/src/sms/sms-providers.ts`):
por proveedor, `buildSend`/`parseSend`, `buildVerify`/`parseVerify` y
`parseDeliveryReport`/`verifyDeliveryReport`. Se prueba contra las respuestas
de la documentación de cada uno (incluido el vector oficial de la firma de
Twilio) y lo que la documentación no deja confirmar va marcado `SUPUESTO` al
lado del código. Toda salida pasa por `safeWebhookFetch` (SEC-03); las URLs
base de Twilio, BulkGate, LabsMobile y Onurix sólo se cambian por env para
tests (`SMS_*_API_URL`); la de Infobip es la URL personal de cada cuenta.
(3) **Un solo contador** en shared (`smsSegments`, `finalSmsText`,
`stripSmsAccents`): GSM-7 a 160 caracteres (153 por parte en un mensaje
largo), con los de extensión contando doble, y UCS-2 a 70 (67 por parte);
máximo 6 partes. «Quitar tildes» reemplaza lo que no es GSM-7 por su
equivalente (la ñ y la É son GSM-7 y se conservan). La interfaz cuenta y el
servidor cobra con la MISMA función.
(4) **Ley 2300 como opción, no como regla**: «Respetar el horario para mensajes
comerciales y de cobranza» (en la acción, en la ficha y en el envío a una
selección) usa `nextCommercialSendTime` (shared): lunes a viernes de 7:00 a
19:00 y sábados de 8:00 a 15:00, nunca domingos ni festivos de Colombia, en la
zona de la empresa (sin zona, la de Bogotá); fuera de esa franja el SMS queda
`programado` para el siguiente momento permitido. Los recordatorios de citas
no la usan: son avisos de servicio. La app ayuda a cumplir, no asesora: el
texto pide confirmarlo con el abogado.
(5) **Cola durable en Postgres**: `sms_messages` (RLS) es la verdad — destino,
partes, codificación, estado, id del proveedor y una referencia propia —; una
cola BullMQ sólo la despierta (tic por minuto + un `drain` al encolar un envío
masivo). Se reclaman filas con `FOR UPDATE SKIP LOCKED`, se respeta el ritmo de
cada conexión y lo que queda `enviando` más de 10 minutos (el proceso se cortó
a mitad) pasa a `fallido`: es preferible un fallo visible a un doble envío. El
texto se guarda sólo mientras el mensaje espera (programado o en cola) y se
borra al salir.
(6) **Estado de entrega que nunca retrocede** (`nextSmsStatus`): programado →
en cola → enviado → entregado / fallido; un aviso atrasado no deshace un
«entregado». Los avisos llegan a `/api/v1/public/sms/:token` (`sms_hooks`, sin
RLS como `whatsapp_hooks`: se conoce la empresa por el token). Twilio firma con
`X-Twilio-Signature` y se verifica (mala → 401); los que no firman (BulkGate,
LabsMobile, Infobip) quedan protegidos por un token de 32 caracteres imposible
de adivinar y porque sólo pueden actualizar SMS que esa misma conexión mandó
(por id del proveedor o por nuestra referencia). Twilio, Infobip y LabsMobile
reciben la dirección en cada envío; en BulkGate se pega una vez en su portal;
a Onurix, que no avisa, la app le pregunta (5 min, luego cada 30 min y cada
3 h, hasta 3 días). La ruta pública tiene 10× el rate limit general.
(7) **En el registro**: `lists.settings.sms` mapea Teléfono, «Último SMS» y
«Estado del último SMS» (`*_field_id`, re-mapeados por plantillas y migración);
«Preparar columnas» las crea. Se escriben directo, sin pasar por el hub de
cambios (no disparan automatizaciones ni avisos a seguidores). La actividad
(`action = 'sms'`) guarda el hecho —evento, teléfono enmascarado, partes,
conexión y motivo si falló—, **nunca el texto**, y el portal del cliente no la
muestra.
(8) **Dónde se usa**: acción de conector `send_sms` (cualquier disparador), con
«Probar ahora» (simula, no envía) y «Enviarme una prueba»; botón de la ficha
(modal, página y ficha diseñada) con la vista previa del texto real; envío a
una selección hasta `SMS_BULK_MAX` (500) con revisión previa y resultado por
fila; recordatorios de la agenda (D5) con su conexión y un texto con
`{{cita.*}}`, en los mismos momentos y con el mismo reclamo «una vez» que los
del correo.
(9) **Fallas**: una credencial rechazada, sin saldo o un remitente no aceptado
son «sistémicas» y abren un Problema por conexión (`connection:<id>`) que se
cierra solo al volver a funcionar; un número inválido sólo falla ese mensaje.
(10) **Permisos**: mandar desde la ficha o a una selección exige poder editar
esos registros (el teléfono oculto por ACL no se usa); configurar columnas,
`manage_lists`/`manage_fields`; ninguna ruta abre a invitados.

**Consecuencias.** Migración 0094 (`sms_hooks`, `sms_messages`). Migrar una
empresa lleva las conexiones (por el camino genérico) pero no el historial ni
los SMS programados, y avisa que la URL de avisos de BulkGate cambia; borrarla
limpia las dos tablas. El asistente y el MCP ven las conexiones de SMS sin
secretos en `get_list_schema` y pueden proponer `send_sms`. Queda fuera, a
propósito: recibir SMS entrantes (respuestas), MMS, enviar a listas de difusión
sin registros, plantillas de SMS reutilizables y que la app pague los SMS
(cada empresa los paga en su proveedor).

---

### ADR-S83 — Sitio WordPress como lista espejo: conectar en un clic, sincronizar por fecha de modificación y editar en los dos sentidos (v0.1.333)

**Contexto.** El usuario pidió traer a la app el contenido de sitios WordPress
—entradas, páginas y los tipos de contenido que crean los plugins (propiedades,
cursos, eventos) con sus campos de ACF— para verlos, organizarlos y editarlos
desde aquí. La app ya tenía un patrón para esto con WooCommerce (ADR-S24: una
carpeta de listas que «manda» la tienda, vínculo por id externo, incremental,
edición en los dos sentidos), pero sus reglas estaban escritas para la tienda
(`store-rules.ts`, `settings.store_sync`) y en ~20 lugares del backend. Un sitio
WordPress no tiene claves de API propias: el mecanismo estándar son las
**contraseñas de aplicación** del núcleo (WP 5.6+), con una pantalla
«Autorizar aplicación» que las emite sin que nadie las copie.

**Decisión.**

1. **Lista espejo de dos fuentes.** Las reglas de la tienda se generalizaron:
   `MirrorListMarker` (`packages/shared/src/schemas/mirror-list.ts`) es
   `{ source: 'store', marker } | { source: 'site', marker }`, leído de
   `settings.store_sync` o `settings.site_sync`, con funciones puras comunes
   (`mirrorCellAccess`, `mirrorValueError`, `mirrorWriteBack`,
   `mirrorColumnKind`, `mirrorFieldMap`, `mirrorPlaceName`…) que usan el backend
   (que rechaza) y la interfaz (que bloquea y explica). Las reglas propias del
   sitio viven en `site-rules.ts`. Todo lugar que respetaba la marca de la tienda
   respeta ahora cualquiera de las dos; las funciones que sólo tienen sentido en
   una tienda (editar en la tienda, crear variaciones, la marca de una lista de
   productos) siguen mirando sólo `store_sync`, y el motor de la tienda filtra
   por `provider = 'woocommerce'` (no toma una sincronización de sitio).
2. **Conectar en un clic.** `POST /integrations/wordpress/start` descubre la API
   del sitio (`/wp-json/` o `?rest_route=`, siguiendo una redirección de la
   raíz), exige `wp/v2` y la pantalla «Autorizar aplicación», y devuelve su URL
   con `app_name` («<marca> · <empresa>»), un `app_id` fijo y la vuelta
   `{APP_BASE_URL}/api/v1/connections/wordpress/callback?state=…`. El `state` es
   de un solo uso (Redis `wpconnect:<state>`, 15 min, `GETDEL`) y sólo lo canjea
   la persona que lo pidió (el callback va con sesión pero sin `X-Tenant-Id`: la
   empresa sale del state). La dirección que se guarda es la descubierta al
   empezar. Como WordPress devuelve la contraseña **en la URL de vuelta**, la
   app la **rota** antes de guardarla: con ella crea otra
   (`POST /wp/v2/users/me/application-passwords`), borra la de la URL (`introspect`
   + `DELETE`) y le devuelve el nombre; si el sitio no lo permite, sigue con la
   recibida. La conexión se prueba con la MISMA verificación que el alta manual
   (pegar una contraseña de aplicación), que queda como alternativa.
3. **Qué se trae.** Por tipo de contenido o taxonomía, sólo las columnas
   elegidas (`_fields`), nunca el contenido completo de una entrada («Editar en
   WordPress» lo abre allá). Columnas del núcleo, taxonomías (selección múltiple
   por nombre), campos de ACF de un solo valor (los de varias partes se traen
   como texto de sólo lectura) y campos personalizados con `show_in_rest`. Cada
   tipo es una lista dentro de la carpeta «WordPress · <sitio>»; el vínculo
   entrada↔registro vive en `sync_links` (recurso `post:<tipo>` /
   `term:<taxonomía>`, por eso pasa a varchar(64): una taxonomía puede tener 32
   caracteres) y la sincronización en `connection_syncs` con
   `provider = 'wordpress'`. Sin tablas nuevas.
4. **Motor.** Incremental por **fecha de modificación** con keyset
   (`orderby=modified` + `modified_after` desde un cursor fecha + ids de ese
   segundo; la fecha es la del sitio, sin zona, porque `modified_after` compara
   contra esa columna) con `context=edit` y `status=any`, y la papelera aparte;
   un sitio que ignora el filtro (WordPress viejo) se pagina por número. Un
   **barrido completo diario** detecta lo borrado del todo (queda en «Papelera»;
   nunca se borra un registro, ADR-S09). Una corrida a la vez (candado en Redis)
   y `pg_advisory_xact_lock` por escritura; reintentos ante 5xx/429/red; la
   primera carga no dispara automatizaciones; el límite de registros del plan
   detiene la carga con el motivo.
5. **Editar en los dos sentidos.** Por defecto se editan desde la app sólo el
   título, el extracto y las categorías/etiquetas; la empresa habilita más por
   lista (no lo que calcula WordPress). Lo que una persona, una automatización o
   una edición masiva cambia en una columna habilitada viaja por el
   `RecordChangeHub` con **sólo lo que cambió**; un término que no existe se crea
   en WordPress; un rechazo relee la entrada y la celda vuelve al valor del
   sitio. El motor nunca emite en el hub (sin bucles). Deshacer una edición
   masiva revierte en WordPress.
6. **Contraseña revocada.** WordPress no responde «contraseña incorrecta» ante
   una contraseña de aplicación revocada: trata el pedido como anónimo (401
   `rest_not_logged_in`, 401 de permisos, o 400 `rest_forbidden_status` al listar
   con `status=any`). El clasificador reconoce esas respuestas —cuando se
   mandaron credenciales— como «no te reconoce» y la sincronización lo muestra
   como contraseña revocada: Problema (`site_sync:<conexión>:run`), conexión
   marcada y «Volver a conectar» con un clic.
7. **Ciclo de vida.** Dejar de sincronizar o borrar la conexión quitan la marca
   (las listas quedan comunes) y avisan por realtime; borrar la conexión además
   borra la contraseña de aplicación de la app en WordPress (antes de borrar,
   con `introspect` + `DELETE`; si el sitio no responde se sigue); migrar una empresa re-mapea
   la sincronización y el mapa de columnas de la marca; borrar la empresa la
   limpia; duplicar una lista o guardarla como plantilla no copia la marca.

**Consecuencias.** Funciona con cualquier WordPress 5.7+ con HTTPS y
contraseñas de aplicación encendidas (algunos plugins de seguridad las apagan:
se explica). No hay tiempo real: los cambios del sitio llegan en la próxima
vuelta o con «Sincronizar ahora» — el tiempo real, el SEO (Rank Math, Yoast…),
los metas sin `show_in_rest` y los medios requieren el complemento propio
(v0.1.334). El contenido completo de las entradas no se trae ni se edita, por
decisión del usuario. Una URL del callback con la contraseña puede quedar en el log del
proxy; por eso se rota (punto 2).

---

### ADR-S84 — Un complemento propio para WordPress: SEO, campos con tipo, medios y avisos en tiempo real (v0.1.334)

**Contexto.** La sincronización de ADR-S83 sólo ve lo que la API REST de
WordPress expone: no el SEO (cada plugin lo guarda en su propia meta, con
variables que sólo él resuelve), ni los campos de ACF sin «Mostrar en la API
REST», ni Meta Box o JetEngine, ni dónde se usa una imagen; y no hay forma de
enterarse de un cambio sin preguntar. Lo que vende la integración —auditar y
mejorar el SEO, completar el texto alternativo— necesita esos datos. WordPress
permite extender su API con un plugin, con la misma autenticación.

**Decisión.**

1. **Un plugin propio, mínimo y en el repo** (`integrations/wordpress-plugin/
   imagina-base-connector/`, GPLv2+, PHP ≥ 7.4, WordPress ≥ 6.0). No llama a
   nadie más que a la app. Rutas `imagina-base/v1` con la MISMA contraseña de
   aplicación de la conexión: leer y escribir exigen `edit_posts` y además
   `edit_post`/`edit_term` POR OBJETO (lo que el usuario no puede editar se
   saltea y se dice); registrar los avisos exige `manage_options`. Lectura en
   lote de SÓLO los campos pedidos (≤100 objetos, ≤150 campos) y escritura en
   lote (≤50) saneada por tipo, con errores por campo y las claves de sólo
   lectura rechazadas. Nunca trae ni escribe el contenido ni los bloques, ni
   crea entradas.
2. **Vocabulario normalizado.** Claves `seo:*` (título, descripción, palabra
   clave, canónica, no indexar editables; `seo:google_title`,
   `seo:google_description`, `seo:score` de sólo lectura), `cf:acf.<nombre>`,
   `cf:mb.<id>`, `cf:je.<nombre>`, `cf:meta.<clave>` y `plugin:*` (palabras,
   uso de cada medio). Un adaptador por plugin de SEO (Rank Math > Yoast >
   SEOPress > AIOSEO; si hay varios activos se usa uno y se avisa) traduce a ese
   vocabulario; la app no conoce las metas de cada plugin. «Lo que ve Google»
   lo calcula el propio plugin de SEO (sus variables), no la app.
3. **El schema lo da el sitio.** `GET schema` devuelve por tipo de objeto las
   columnas con su tipo, opciones, si es imagen y si se edita; la app las suma
   al descubrimiento (fuente `seo`/`plugin`, con `provider`) y deduplica ACF:
   si llega por la API y por el complemento, gana la del complemento (tiene el
   tipo y las opciones) salvo que la lista ya traiga la de la API.
4. **La biblioteca de medios es un recurso** (`media:attachment`) aunque no
   haya complemento (la API la expone); el complemento suma dónde se usa cada
   imagen.
5. **Avisos en tiempo real sin frenar el guardado.** El plugin anota cada
   evento en memoria durante el pedido y al terminar lo pasa a una cola (una
   opción), dispara un pedido en segundo plano a sí mismo (con WP-Cron de
   respaldo) y entrega a la app en lotes firmados (`X-Imagina-Timestamp`,
   `X-Imagina-Signature: sha256=HMAC(secreto, "ts.cuerpo")`, ±300 s). La app
   (`POST /public/site-hooks/:token`, sin sesión, tope 10× del límite general)
   reutiliza la tabla `store_hooks` (token → sincronización, secreto cifrado
   con `SECRETS_KEY`), exige `provider = 'wordpress'` (un token de tienda no
   sirve aquí ni al revés), contesta 404 opaco al token desconocido y 401 a la
   firma mala o vencida, y encola el procesamiento: cada objeto avisado se
   VUELVE A LEER con los permisos de la conexión (el aviso sólo trae el id);
   borrado = «Papelera» en la app. Reintentos en el sitio (1/2/5/10/30/60 min,
   48 h) y en la cola de la app. Lo que escribe la app viaja con
   `X-Imagina-Source: app` y el plugin no lo devuelve como aviso (sin ecos).
6. **Modo «Al instante» con red de seguridad.** Elegible sólo con el
   complemento y un usuario administrador; en ese modo la vuelta completa
   corre cada hora y revisa el aviso del sitio (dirección, huella del secreto,
   objetos, apagado por fallas): si algo no coincide, lo vuelve a registrar.
   Si el sitio no logra llegar a la app al registrar, no queda nada registrado
   y se explica (firewall del hosting).
7. **Sin el complemento, nada se pierde.** Cada vuelta detecta el complemento;
   si falta, sus columnas quedan con lo último que llegó y se marcan
   `needs_plugin` en la marca de la lista (`mirrorCellAccess` las bloquea con
   el motivo en la celda, el backend las rechaza con 403), el modo efectivo
   vuelve a intervalos y se abre un Problema; al volver se desbloquea todo.
8. **Distribución desde el servidor del operador.** El zip se arma en memoria
   con `includes/update-source.php` = la dirección de esa app, así cada
   operador reparte su propio complemento y WordPress lo actualiza desde ahí
   (`pre_set_site_transient_update_plugins` + `plugins_api` contra
   `GET /public/wordpress-plugin/info`). El código viaja en el bundle del
   release. El zip no se publica como asset de GitHub en esta versión: los
   servidores anteriores eligen «el primer .zip» del release; desde v0.1.334 el
   actualizador lo elige por nombre.
9. **Los kits** (auditoría SEO, texto alternativo) se arman con piezas que ya
   existen —columnas del sitio, fórmulas, vistas, campos con IA con `auto:
   false`— y lo que propone la IA llega al sitio sólo si la persona lo copia con
   la edición en lote (que se deshace). Un campo URL mostrado como imagen le
   llega a un campo con IA como imagen, por el proxy con guard anti-SSRF.

**Consecuencias.** El SEO, los campos y el tiempo real necesitan instalar un
plugin (un paso más para el cliente, con su guía); a cambio la app no depende
de cómo cada plugin guarda sus datos y un cambio de versión de Rank Math o
Yoast se arregla en un adaptador. El plugin es código que corre en sitios de
terceros: se mantiene mínimo, sin dependencias y sin llamadas a nadie más. Un
sitio sin loopback ni visitas entrega los avisos con WP-Cron (más tarde); la
revisión de cada hora cubre lo que se pierda.

**Addendum v0.1.335 — auditoría de seguridad y rendimiento del complemento
(1.1.0).** El complemento corre en sitios de terceros: instalarlo no puede
volver lento el sitio, chocar con otros plugins ni abrir una puerta. Se auditó
contra un WordPress real con 20.000 entradas, 3.000 medios y 400.000 metas, en
PHP 8.3 y 7.4, con WooCommerce, Elementor, Wordfence, WP Super Cache, Yoast y
Query Monitor activos a la vez. Reglas que quedan fijas:

1. **Cero costo en las páginas públicas.** Toda opción que se lee en cada
   pedido es autoload y existe siempre (una opción ausente cuesta una consulta
   por visita); las piezas pesadas se cargan a pedido. Medido: 0 consultas del
   complemento por visita (1.0.0 hacía hasta 2 por visita con un contador de
   visitas: un aviso y un pedido en segundo plano).
2. **Avisos sólo de lo que importa.** La app manda, al registrar el aviso, la
   lista de columnas que trae por objeto (`fields` + `watch_hash`; tope 300);
   un cambio de meta fuera de esa lista no avisa, y el pedido en segundo plano
   se despierta como mucho una vez cada 15 s. Si el sitio tiene otra lista, la
   red de seguridad de cada hora lo re-registra.
3. **«Dónde se usa» con un índice propio** (`{prefix}imaginabc_media_usage`):
   se arma en segundo plano por WP-Cron, en tramos de 20 s con keyset, con un
   candado y el avance en una opción aparte sin autoload; después se mantiene
   al guardar (≈1 consulta). Mientras se arma, la app lo dice
   (`media_index.ready = false` → `media_pending`) y, cuando está listo, vuelve
   a leer los medios. Medido: leer 100 medios bajó de 36,5 s / 1.212 consultas
   a 0,1 s / 16 (y 1.0.0 contaba de menos: `LIMIT 5000`). Leer 100 entradas:
   0,93 s → 0,08 s; el schema: 1,57 s → 0,39 s, en caché 15 min.
4. **Permisos de WordPress campo por campo.** Además de `edit_post`/`edit_term`
   por objeto, cada meta pasa por `edit_post_meta`/`edit_term_meta` (lo que un
   plugin restringe con `auth_post_meta_*` no se lee ni se escribe); las claves
   que parecen secretas (password, token, secret, api key…, por palabra) nunca
   se exponen; sólo se aceptan tipos de contenido y taxonomías públicos en la
   API REST.
5. **Un Editor alcanza, sin abrir una puerta.** Con 1.1.0 un usuario con
   `edit_posts` puede registrar los avisos, pero SÓLO hacia la app de la que se
   descargó el complemento (`update-source.json`) y nunca pisar un aviso que
   registró un administrador hacia otra dirección (`can_register_to` +
   `can_manage_current`); el envío usa `wp_safe_remote_post` permitiendo sólo
   el host de la app. La app lo sabe por `info.can_hooks` (por eso el modo «Al
   instante» ya no exige administrador) y recomienda conectar un Editor creado
   sólo para la app. `request_from_app` exige además que el pedido sea REST y
   del mismo usuario que registró el aviso (la cabecera sola no alcanza para
   suprimir un aviso).
6. **El origen de actualizaciones es DATOS.** `includes/update-source.json`
   (`{url, name}`, forma exacta, sólo un origen https sin ruta) reemplaza al
   `update-source.php` de 1.0.0: lo único que la app agrega al zip ya no es
   código.
7. **Actualizaciones firmadas.** Con `RELEASE_SIGNING_KEY` en el CI (la misma
   clave del bundle, SEC-37), `scripts/sign-wordpress-plugin.sh` deja en el
   complemento su clave pública (`includes/release-key.json`), un
   `manifest.json` con el SHA-256 de cada archivo y `manifest.sig` (Ed25519).
   En `upgrader_source_selection` la versión INSTALADA verifica la nueva con su
   propia clave: firma, cada archivo, ninguno de más ni de menos, sin accesos
   directos, y nunca una versión igual o más vieja. Aunque alguien tomara un
   servidor de la app, no podría repartir código a los sitios que ya tienen el
   complemento. Límites, anotados: una instalación NUEVA confía en el zip que
   baja (la primera vez no hay contra qué comparar), una versión sin
   `release-key.json` acepta la siguiente sólo con el chequeo de versión, y
   rotar la clave obliga a pasar por una versión firmada con la anterior.
8. **Instalación y desinstalación limpias.** `ImaginaBC_Install` migra las
   opciones de 1.0.0 (`ibc_*` → `imaginabc_*`) y crea la tabla con `dbDelta`;
   desactivar quita sus tareas programadas; desinstalar borra opciones,
   transitorios, tabla y tareas en cada sitio de una red.
9. **Wordfence.** Apaga las contraseñas de aplicación al instalarse: la app lo
   detecta por su espacio en la API (`wordfence/v1`) y da los pasos exactos; y
   una conexión que deja de entrar distingue «revocaron la contraseña» de «se
   apagaron las contraseñas de aplicación» (`explainLostAccess`).

Verificación: suite de seguridad propia 35/35 en PHP 8.3 y 7.4 (permisos por
objeto y por campo, claves secretas, tipos no públicos, registro de avisos por
Editor y Autor, eco, firma), paquete 13/13 (firma, archivo alterado, de más, de
menos, acceso directo, versión vieja) y una actualización real de WordPress
contra un servidor de actualizaciones falso (alterada rechazada, firmada
instalada); Plugin Check oficial limpio salvo lo que sólo aplica al directorio
de wordpress.org. Queda sin probar en real JetEngine, y la red multisitio sólo
por revisión de código.

---

### ADR-S85 — Lo que la fuente borra sale de la app sin lápidas, y el sitio avisa lo nuevo (v0.1.336)

**Contexto.** Una lista espejo (ADR-S24 tienda, ADR-S83 sitio) nunca borraba
nada: lo que se borraba en WooCommerce o en WordPress quedaba en la app con el
estado «Papelera» para siempre. Una colección de ropa que no vuelve, entradas
viejas, pedidos de prueba: estorbaban en la lista y ocupaban registros del plan.
Y si en el sitio aparecía un campo nuevo (ACF) o un tipo de contenido nuevo, no
había forma de enterarse más que abrir «Traer otra columna» por si acaso.

**Decisión.**
1. **Quitar = el borrado de siempre de la app.** Una fila de una lista espejo
   que la fuente YA borró (`mirrorRecordGone`: su columna de estado dice
   `trash`, o la de su padre —una variación, una línea—) se puede quitar: va a
   la papelera de la app 30 días (ADR-S52), se puede restaurar y deja de contar
   para el plan. Una fila viva en la fuente NO se quita: volvería en la próxima
   vuelta, y el motivo lo dice («Sigue en WordPress: se borra allá»). La regla
   es una sola función de shared y la aplican el borrado de un registro, el
   borrado en lote (vista previa con lo vivo en «No se pueden»), la papelera
   (lista y restaura sólo lo quitado así) y el asistente/MCP
   (`propose_delete_records` filtra a lo ya borrado). Los clientes de la tienda
   no tienen columna de estado: nunca cuentan como borrados.
2. **Sin tabla de lápidas.** Lo que impide que un registro quitado reaparezca
   son tres reglas de los dos motores, sobre el vínculo de `sync_links` que ya
   existía: nunca se CREA un registro para algo que ya llega borrado de la
   fuente; algo borrado que apunta a un registro quitado se saltea; algo VIVO
   que apunta a un registro quitado lo **revive** (el mismo id, con su historial
   y sus columnas propias; actividad `record_restored` con
   `source_back`). Si la papelera ya lo purgó, el vínculo se fue en cascada y lo
   que vuelva vivo nace como registro nuevo —que es lo correcto—.
3. **«Quitarlo de la app» como modo** (`on_source_delete`: `keep` | `remove`,
   por sincronización, en el alta y en su página): con `remove`, lo que se borra
   en la fuente sale solo en la misma vuelta (`removeGoneInTx`, sin autor,
   actividad `record_deleted` con `source_gone`), y elegirlo quita también lo
   que ya estaba marcado (con confirmación que dice cuántos).
4. **La tienda por intervalos también ve la papelera.** WooCommerce no lista lo
   que está en su papelera sin `status=trash`, así que el modo «Cada cierto
   tiempo» nunca se enteraba: ahora hay una pasada de papelera por keyset para
   productos y pedidos (cursores propios `products|trash` / `orders|trash`, que
   sólo marca lo ya traído) y, tras el barrido completo diario, lo que no
   aparece ni vivo ni en la papelera se da por borrado del todo
   (`markMissingProducts`).
5. **Novedades del sitio.** Se compara lo que el sitio OFRECE con lo que
   ofrecía la última vez (`state.seen`, no con lo que se trae: lo que se eligió
   no traer al conectar no reaparece); la primera vez que se mira algo, lo de
   hoy es la base, sin avisos; las columnas internas de plugins no cuentan. Se
   revisa al descubrir, al abrir «Traer otra columna», una vez por día tras una
   vuelta y con «Buscar novedades ahora»; «Traer» / «Ya lo vi» las sacan. La
   marca de cada lista lleva `new_columns` para que su aviso lo diga. Todo PURO
   (`site-novelties.ts`).

**Consecuencias.** La papelera de la app pasa a mostrar registros de listas
espejo (sólo los quitados por estar borrados en la fuente). Un borrado
definitivo en WordPress se nota en el barrido completo; en la tienda, también.
Los límites: lo que la fuente saca por su cuenta (una talla, una línea que el
pedido ya no tiene) no aparece en la papelera ni se restaura, y la revisión de
novedades no avisa columnas nuevas de un tipo de contenido que todavía no se
trae (el tipo entero ya es la novedad).

### ADR-S86 — El registro de cambios de Postgres (WAL), vigilado, comprimido y con su carpeta en orden (v0.1.337)

**Contexto.** El servidor de producción dejó de poder actualizarse: 927 MB libres
de 57,7 GB. La app ocupaba menos de 1 GB; los 45,8 GB estaban en el WAL de
Postgres. El archivado de PITR (STANDALONE §14/§17) **nunca había funcionado**:
el volumen nombrado `walarchive` se monta en `/wal_archive`, una ruta que la
imagen no trae, y Docker la crea `root:root 755`; Postgres (uid 70) recibía
`Permission denied` (86.256 intentos, 0 archivados en 20 días) y, como no borra
un segmento hasta archivarlo, guardaba todo en `pg_wal`. Nadie se enteró: la
tarjeta Disco decía «Base de datos, sistema y otros» porque el API no corre como
root y no ve dentro de Docker, y el `pitr-drill.sh` levantaba su PROPIO Postgres
con un bind mount en 777 y un `archive_command` copiado a mano — pasaba siempre.
De paso, el comando (`test ! -f … && cp …`) tenía otra forma de trabarse para
siempre: un `cp` cortado (disco lleno) o un corte entre copiar y marcar el
segmento dejaba el archivo, y el `test ! -f` fallaba en cada reintento.

**Decisión.**
1. **El compose arregla la carpeta al arrancar**: un `entrypoint` que hace
   `mkdir -p /wal_archive; chown postgres:postgres /wal_archive` y sigue con el
   `docker-entrypoint.sh` oficial (que corre como root y baja a postgres).
2. **`archive_command` comprimido, atómico e idempotente**: si el segmento ya
   está (`%f.gz` o `%f` sin comprimir, de antes) responde éxito; si no,
   `gzip -c` a `%f.gz.tmp` y `mv` → nunca un archivo a medias; poda de 3 días
   como antes. Un segmento que cierra `archive_timeout` es casi todo ceros:
   16 MB → ~16 KB. `pitr-restore.sh`/`pitr-drill.sh` restauran los dos
   formatos y `basebackup.sh` poda los dos (`pg_archivecleanup -x .gz`).
3. **La app mide y vigila el WAL** (`PostgresWalService`): por SQL con la
   conexión base (superusuario) — `pg_database_size`, `pg_ls_waldir()`,
   `pg_stat_archiver`, `pg_ls_archive_statusdir()` y el archivo con
   `pg_ls_dir`/`pg_stat_file` (la carpeta sale del `archive_command`, sólo si es
   una ruta simple). «Fallando» = 6+ pendientes y el último fallo posterior al
   último bueno; el motivo «sin permiso» se prueba con el propio usuario
   postgres (`COPY … TO PROGRAM 'test -w …'`). Lo que hay que ejecutar dentro
   del contenedor va por `COPY … TO PROGRAM` con comandos FIJOS (nunca texto de
   una persona); lo único que necesita root —devolver la carpeta— va por
   `docker exec -u 0 $PG_CONTAINER` si el usuario del API usa Docker. Sin
   superusuario (base administrada) la tarjeta lo dice y no hace nada.
4. **«Liberar y reparar»** (Plataforma → Diagnóstico → Disco, sólo con el
   archivado trabado), EN ESTE ORDEN: dar por archivados los pendientes
   (`archive_status/*.ready → .done`), `CHECKPOINT` (Postgres los borra sin
   copiarlos) y recién entonces el permiso. Arreglar el permiso primero hace que
   Postgres copie el atraso entero de golpe al mismo disco — medido: 700 MB en
   un segundo — y con el disco casi lleno lo llena. Se pierde sólo poder
   restaurar a un minuto exacto de ese período.
5. **Revisión cada 15 minutos** (job `server-health` en la cola de
   actualizaciones): si falla por permiso y el atraso entra holgado en el disco
   libre (×1,5), repara el permiso solo; con el comando viejo comprime el
   archivo (lotes de 400, conservando la fecha para que la poda siga
   midiéndose bien); avisa por correo a los superadmins y deja el aviso en
   Diagnóstico cuando el archivado sigue trabado (uno cada 12 h) o el disco
   baja de max(2 GB, 5 %) o se queda sin inodos (uno cada 24 h). El aviso del
   WAL se suspende la revisión en que se reparó el permiso: Postgres reintenta
   a su ritmo.
6. **La tarjeta Disco** muestra «Base de datos», «Registro de cambios (WAL)»
   (en rojo si está trabado) y «Archivo del registro de cambios» por separado
   cuando la base es local, y «Sistema y otros» con lo que queda.
7. **El simulacro de PITR prueba lo que corre**: levanta el servicio postgres
   del `docker-compose.prod.yml` tal cual (otro proyecto de compose, volumen
   nombrado de verdad) y exige carpeta de postgres, segmentos `.gz` y cero
   fallidos antes de restaurar. Con el compose viejo falla con el motivo.

**Consecuencias.** Los servidores existentes no recrean el contenedor de
Postgres en una actualización (cortaría la base unos segundos): siguen con el
comando viejo hasta que se recree una vez (runbook-disk §4) — mientras tanto la
app repara el permiso, comprime el archivo y avisa. De paso se corrigieron los
enlaces de los correos al operador (copia a Drive, dominios), que apuntaban a
`/platform?tab=…` sin el `#` del router y caían en la lista de listas.

### ADR-S87 — Prueba con fecha de fin, cuenta pausada y módulos por plan (v0.1.338)

**Contexto.** Pedido del operador: "permíteme ajustar el trial: qué se le permite,
cuántos usuarios… limitarlo a 15 días y después deshabilitar la cuenta hasta que
contrate un plan; y a los que no renuevan, que tras unos días de gracia pasen al
plan trial. No quiero cuentas gratis: con pocos clientes, muchos usuarios gratis
me obligarían a cambiar de servidor sin que paguen". Hasta acá el plan `trial` no
vencía nunca (era, de hecho, un plan gratis), un plan pagado que vencía quedaba en
solo lectura PARA SIEMPRE con los límites de su plan, la gracia era una constante
(`BILLING_GRACE_DAYS = 5`) y los planes sólo diferían en límites numéricos: no
había forma de vender "sin automatizaciones" o "sin IA".

**Decisión.**
1. **Política de la plataforma** en Redis `platform:billing-policy` (viaja en el
   snapshot de ADR-S20), editable en Plataforma → Planes → «Prueba y
   vencimientos», con lectura tolerante campo por campo
   (`readBillingPolicy`): `trial_days` (1-365 o `null` = no vence; default 15),
   `on_end` (`lock` = cuenta PAUSADA, default; o `read_only`), `grace_days`
   (0-60, default 5), `lapse_to_trial` (default sí) y `lapse_trial_days`
   (0-90, default 0 = pausada al instante: ya tuvo su prueba).
   `BillingPolicyService` la mantiene en memoria (refresco cada 60 s) y la
   publica a nivel de módulo (`setCurrentBillingPolicy`), así el guard y los
   motores la usan sin inyección.
2. **Acceso efectivo** = una función pura de shared, `tenantAccess(input,
   policy)` → `{state: full|read_only|locked, reason, ends_at, trial}`.
   Archivada o con un estado de cobro no habilitado → solo lectura (lo decide el
   operador o el proveedor, no el reloj). En el plan de prueba manda
   `tenants.trial_ends_at` (columna nueva, migración 0096); en un plan pagado,
   `paid_until + grace`; la fecha manual del operador (`subscription_ends_at`)
   corta exacto en los dos. Al terminar, `on_end` decide. La usan el
   `TenantGuard`, `tenantIsReadOnly`/`tenantIsLocked`, los tokens del MCP, los
   motores (formularios, agenda, automatizaciones), el resumen de cobro, la
   consola y la app (viaja en cada membresía de `/auth/me`: el front decide sin
   otra request).
3. **Cuenta pausada** (`locked`): el `TenantGuard` responde 403
   `workspace_locked` con el motivo a todo, salvo lo marcado `@AllowLocked()`:
   ver el resumen y pagar (checkout, suscripción, cancelar la renovación), la
   lista de listas, la marca y **exportar** (ADR-S09: los datos nunca se
   secuestran). En solo lectura, las mutaciones pasan sólo con
   `@AllowReadOnly`/`@AllowLocked`. Lo público (portal, listas y tableros
   públicos, enlaces de documentos) responde como si no existiera
   (`publicSurfaceOff`) y lo que corre solo no corre. La app muestra en lugar
   del shell una pantalla con el motivo, «Elegir un plan» (el panel de pago de
   siempre) y «Descargar tus datos» (Excel por lista); un no-admin ve a quién
   pedírselo.
4. **Paso a prueba al vencer**: el trabajo de recordatorios (ahora cada hora)
   pasa al plan `trial`, estado `trialing`, `trial_ends_at = ahora +
   lapse_trial_days`, a las empresas no-prueba con estado habilitado cuyo
   `paid_until + grace` (o fecha manual) pasó; con UPDATE condicional al plan
   leído, `settings.lapsed = {from_plan, at, reason}` y bitácora
   `billing.lapse_to_trial`. Un pago aprobado lo limpia y devuelve el plan
   pagado. Correos a los admins: prueba por terminar (3 días) y terminada,
   período por vencer / vencido / cortado, con dedup en Redis.
5. **Altas**: el registro público nace con `trial_ends_at = ahora +
   trial_days`; el alta del operador en plan `trial` también, salvo que el admin
   sea un superadmin. **Las pruebas existentes no se tocan** (quedan sin fin):
   la consola las cuenta y ofrece «Darles N días desde hoy», que nunca toca una
   empresa con un superadmin como miembro.
6. **Módulos por plan**: 15 claves (`PLAN_MODULES`: automatizaciones, IA,
   integraciones, WooCommerce, WordPress, SQL, portal, formularios, agenda, mesa
   de ayuda, documentos, compartir hacia afuera, API, dominio propio, roles
   propios) en `plans.disabled_modules` (jsonb). Se guardan los DESACTIVADOS:
   un módulo que traiga una versión futura queda incluido en todos los planes
   hasta que el operador diga lo contrario. Puertas: `@PlanModule(key)` en los
   controllers (403 `plan_module_disabled`, leído en la misma consulta de la
   membresía); `plan-module-gate.ts` para lo que no pasa por el guard (webhooks
   públicos → 404 opaco, barridos con `planIncludesSql`, acciones de
   automatización que fallan con el motivo); una app conectada cuenta según su
   integración (`moduleForIntegration`: WooCommerce, WordPress y SQL tienen el
   suyo; el resto, «Integraciones»). Lo configurado **no se borra**: vuelve al
   pasar a un plan que lo incluya. En la app, `PlanModuleNotice`/`PlanModuleGate`
   reemplazan cada sección por «Tu plan no incluye…» y los paneles de la ficha
   (WhatsApp, SMS, cobros, PDF, mesa de ayuda, acceso al portal) se ocultan.
7. **No hay plan gratis**: al terminar la prueba hay que elegir un plan. Es una
   decisión comercial del operador (costo de servidor sin ingreso), no técnica.

**Consecuencias.** El white-label (marca de la empresa) NO es un módulo: se lee
en ~14 lugares y gatearlo exige su propia pasada. La configuración del portal
guardada por el PATCH genérico de la lista no se bloquea (sí todo lo que el
portal sirve). Los avisos de pago que llegan con «Integraciones» apagado se
descartan y se recuperan con «Verificar». Las empresas con las pruebas de antes
siguen sin vencer hasta que el operador use la acción en lote.

---
**Addendum v0.1.505 (I13) — mejorar de plan en el momento.** Chocar con un
módulo o un límite ya no manda a otra pantalla: `PlanModuleNotice` («Mejorar
plan») y cualquier mutación que falla con `plan_limit_reached` (registros,
usuarios, automatizaciones; se lee de `data.errors.plan` con
`planLimitFromErrors`, una vez por minuto como mucho) abren la ventana
`UpgradeDialog` (lazy, montada por `UpgradeHost` en el shell). El admin ve los
planes que lo desbloquean (`plansUnlocking` en shared: incluyen el módulo o dan
más que el plan actual; sin el actual ni los que no tienen precio; del más
barato) y paga ahí con el checkout de siempre (`mode: 'period'`, 1-12 meses);
la renovación automática sigue en Ajustes → Suscripción. Quien no administra
ve «Pedírselo al administrador»: `POST /me/upgrade-request` {module | limit}
deja un aviso de tipo `plan` (correo encendido por defecto, botón «Ver planes»)
a cada admin, con tope de uno por persona y motivo al día (`incrWithTtl`).


### ADR-S88 — Crear una lista desde un archivo: reglas primero, IA opcional con un resumen protegido (v0.1.339)

**Contexto.** Pedido del usuario para mejorar la adopción: "que al subir un
Excel la IA decida el tipo de cada campo, mapee las columnas sola, pregunte si
quiere descartar las que no hacen falta, y al final recomiende el tablero, las
automatizaciones o los ajustes que debería tener, para aprobarlos". El
importador de siempre (dentro de una lista) exige crear la lista primero y
emparejar columna por columna; la bienvenida de ADR-S72 arma listas desde una
DESCRIPCIÓN, no desde los datos que la persona ya tiene. Se aprobaron las
recomendaciones en una sola entrega: cupo propio de IA para esto, resumen
protegido, consentimiento en línea, varias hojas → listas vinculadas, limpieza
de datos y recomendaciones finales.

**Decisión.**
1. **Primero las reglas, gratis y sobre TODO el archivo** (`packages/shared/src/
   file-import/`): `profileSheet` perfila cada columna (tipo por los valores y
   el encabezado, formato de fecha y de número, opciones con sus variantes,
   descartes con motivo: vacías, repetidas, derivadas, números de fila) y
   `buildDraftPlan` arma el plan determinístico — título, opciones con color,
   **lo repetido con sus propios datos** como lista aparte (dependencia
   funcional: el cliente que siempre trae el mismo correo y teléfono) y
   **vínculos entre hojas** (una columna cuyos valores son títulos de otra hoja,
   ≥80 %). El plan se indexa por hoja + columna, nunca por nombre.
2. **Una sola función decide qué se crea**: `resolveFileImportPlan` (pura, en
   shared) la usan la vista previa del navegador y el servidor al aplicar, y
   `makeFileImportCellReader` lee cada celda igual en los dos lados: lo que se
   ve es lo que se crea.
3. **La IA es opcional y sólo ve un resumen protegido**: nombres de columnas,
   tipo propuesto y ejemplos con `maskSample` (correos, teléfonos, documentos,
   enlaces y nombres de personas o empresas reemplazados por su forma); los
   valores de categorías sí viajan (para juntar «PAGADO» y «pagada»). El modelo
   (rápido, esfuerzo bajo) sólo devuelve parches por columna y la aceptación de
   lo propuesto por las reglas, por una herramienta (`submit_import_plan`);
   `mergeAiIntoPlan` los aplica sin perder valores (`mergeOptions`). Lo que la
   persona ya cambió a mano se respeta (`keepUserEdits`, merge de tres vías en
   el navegador) y se puede deshacer. Consentimiento en línea por análisis, con
   bitácora `file_import.ai_request`.
4. **Cupo propio**: `import_ai_monthly` en la configuración de IA de la
   plataforma (default 3 por empresa y mes), contado aparte de la cuota del
   asistente; con clave propia de la empresa, sin límite. Un análisis que falla
   devuelve su cupo. Requiere el módulo «IA» del plan y `use_ai_assistant`.
5. **Aplicar**: el plan resuelto pasa por el constructor de listas del asistente
   (`buildCreateListBlueprint`) y `BlueprintService.materialize`, en una carpeta
   si es más de una lista; las filas se insertan por tandas validando cada celda
   con `validateFieldValue` — una celda que no encaja queda vacía con aviso, la
   fila entra igual —, después los vínculos por título normalizado. El límite
   de registros del plan se mira ANTES de crear nada (o se importan sólo los que
   entran). El archivo se analiza una vez (análisis en Redis, 2 h) y al aplicar
   se compara la huella de cada hoja: un archivo cambiado se rechaza.
6. **Transporte**: el navegador lee el Excel (todas las hojas visibles, hasta 5)
   y manda CSV; tipo de contenido propio `application/vnd.imagina.file-import+json`
   con tope de 24 MB, aceptado sólo en `/api/v1/file-import/*`.
7. **Recomendaciones al final** (`buildRecommendations`, puro): vista kanban por
   el campo de estado, calendario por el de vencimiento, el tablero de la
   galería que mejor encaja (`suggestRoleMapping`), ideas de automatización de
   la categoría de los datos (facturas → cobros) y formulario/invitar según el
   caso. Nada se crea solo: cada una se aprueba con un clic.

**Consecuencias.** El importador de siempre queda para AGREGAR a una lista que
ya existe. Las variantes de un mismo valor sólo se juntan con la IA (las reglas
juntan mayúsculas y tildes). Las hojas se vinculan por coincidencia de títulos:
un valor que no encuentra su registro entra sin vínculo y se informa. No se
importan fórmulas como fórmulas ni archivos adjuntos.


### ADR-S89 — Sugerencias por lista: reglas gratis siempre, IA sólo a pedido y con cupo (v0.1.341)

**Contexto.** El usuario pidió recomendarle a cada persona qué armar en la
lista que está usando (vistas, tableros, automatizaciones, «cualquier otra
cosa») a partir de SU contenido, no ideas genéricas. Pidió además que no
hubiera un motor permanente leyendo listas y gastando tokens, que sirviera
tanto en listas con datos como recién creadas, y que quien no quiera
recomendaciones pueda apagarlas. Decidió: **5 análisis con IA por empresa y
mes**, **sólo administradores y gerentes**, y las dos capas juntas.

**Decisión.**
1. **Perfil de la lista** (`packages/shared/src/list-suggestions/profile.ts`,
   puro): se calcula sobre una muestra de hasta 2.000 registros (los más
   recientes, primer nivel, sin papelera) leídos con `RecordsService.readScoped`
   — el ACL y los campos ocultos de quien mira se aplican —, más vistas,
   automatizaciones, tableros, formularios, portal, marca de espejo y las
   listas vinculadas en los dos sentidos. Por campo: cuántos llenos, distintos,
   opciones con su conteo, repetidos, rangos numéricos y de fechas (vencidos,
   próximos 30 días). Detecta el campo de estado y sus valores de «cerrado».
   Cacheado 10 min por persona y lista.
2. **Capa de reglas, gratis y siempre** (`buildRuleSuggestions`, puro): kanban
   por el estado (con el total del monto), calendario por la fecha de
   vencimiento, vista «Vencidos» (preset nuevo `before_today` + no cerrados),
   Gantt, carga de trabajo, un tablero con los números de la lista, convertir
   en selección un texto con pocos valores, registros repetidos, campos vacíos
   y un formulario para listas de contactos. Cada una lleva su **porqué con los
   datos** y una acción: re-ejecutar una herramienta del registro del asistente
   (`propose_create_view` / `propose_create_dashboard` → `ProposalsService.apply`),
   convertir el tipo por `FieldsService.update`, o un enlace. Se ofrece sólo lo
   que el rol puede crear y no está ya hecho. Se suman hasta 2 ideas del
   catálogo de «Ideas» que encajan con los campos (`ideasThatFit`, en el front).
3. **Capa de IA, sólo a pedido** («Analizar con IA»): un mini bucle que ofrece
   SÓLO `propose_create_view`, `propose_create_dashboard`,
   `propose_create_automation`, `propose_add_fields` y `propose_update_field`
   (filtradas por rol) + `submit_suggestions`; máximo 6 turnos, el modelo y la
   clave de la empresa con esfuerzo medio. Las automatizaciones quedan
   restringidas a acciones internas (correo, cambiar campo, si/sino, esperar,
   crear registro) y disparadores internos: nada que llame afuera. Corre en
   segundo plano (estado en Redis, el panel consulta cada 2 s) y guarda el
   resultado 120 días.
4. **Lo que ve la IA** (`profileForAi`): estructura y números — nombres de
   campos, tipos, etiquetas de opciones, conteos y rangos —; por defecto
   **nunca** textos de registros, correos, teléfonos, documentos ni personas.
   **«Incluir ejemplos de texto»** (casilla opcional, apagada por defecto, se
   recuerda por dispositivo; pedido del usuario tras preguntar cómo entiende la
   IA la lista sin leerla): suma hasta 5 ejemplos por campo de texto o texto
   largo (máx. 12 campos, de los registros más recientes) pasados por
   `maskTextExample` — correos, enlaces, cualquier número de 6+ dígitos y
   nombres propios de dos o más palabras quedan como `[correo]`, `[web]`,
   `[número]`, `[nombre]`, cortados a 80/140 caracteres —; los campos que por
   su nombre guardan datos de personas o empresas (`isPersonalTextField`:
   nombre, cliente, empresa, documento, dirección, teléfono…) no mandan ninguno.
   Con o sin ejemplos son análisis distintos (entra en la huella). El prompt
   aclara que los ejemplos son datos y no se copian en las propuestas.
   Consentimiento en línea por análisis y bitácora `list_suggestions.ai_request`
   (con `examples`). No exige el
   opt-in del asistente, pero sí el módulo «IA» del plan, `use_ai_assistant` y
   la IA disponible.
5. **Cupo propio**: `list_suggest_ai_monthly` en `platform:ai` (default 5 por
   empresa y mes, editable en Plataforma → Asistente IA), contado aparte de la
   cuota del asistente; con clave propia, sin límite; un análisis que falla
   devuelve su cupo. **Huella de la lista** (`listFingerprint`): si no cambió
   (campos, vistas, conteos, tamaño por orden de magnitud y el propósito
   escrito) y pasaron menos de 30 días, volver a analizar se rechaza (409) —
   el resultado sería el mismo.
6. **Quién y cómo apagarlo**: sólo administradores y gerentes (el servicio lo
   verifica; un agente recibe 403). Modo de la empresa en
   `tenants.settings.suggestions.mode` (`all` / `rules` / `off`, sólo admin) y
   aviso de la cabecera ocultable por persona (`memberships.settings.suggestions.hidden`).
   Aplicadas y descartadas se recuerdan por lista en Redis (las descartadas no
   vuelven; las aplicadas quedan listadas con su enlace).

**Consecuencias.** Las sugerencias no se recalculan solas: las reglas se miran
al abrir el panel (con el perfil cacheado) y la IA sólo cuando alguien la
pide, así no hay costo de fondo. Aplicar usa los mismos caminos que el
asistente, con el ACL, los límites del plan, la actividad y la bitácora de
siempre (`list_suggestion.apply`). Una automatización propuesta por la IA se
crea activa. Las marcas viven en Redis: una restauración de copia que no
traiga Redis vuelve a mostrar sugerencias ya descartadas. La máscara de los
ejemplos es heurística: un nombre de pila suelto («llamar a Pedro») o un dato
escrito de forma rara puede pasar; por eso la casilla es opcional, viene
apagada y dice exactamente qué se envía.

### ADR-S90 — Navegación del celular: barra de pestañas fija, «Más» y secciones como índice (v0.1.342)

**Contexto.** El usuario pidió revisar a fondo la navegación: "en celular el
menú aparece como un desplegable o puede ser confuso… en la PWA debería tener
un menú fijo o flotante como las apps". La revisión encontró: (1) en el
teléfono todo vivía detrás de una hamburguesa que abría el riel + el panel del
escritorio como un cajón (dos columnas apretadas, y había que abrirlo para
cualquier cosa); (2) Ajustes y Plataforma cambiaban de sección con un
`<select>` nativo, sin ver qué hay en cada una; (3) la barra de arriba tenía
campana, ayuda, novedades, búsqueda, tema y avatar compitiendo por 390 px, y el
nombre de la empresa se cortaba; (4) las tarjetas de listas ocupaban media
pantalla cada una; (5) `100vh` en Safari de iPhone dejaba contenido debajo de
la barra del navegador; (6) Ajustes era una lista plana de 15 secciones bajo
«Empresa», y Plataforma 16 pestañas sin agrupar.

**Decisión.**
1. **Barra de pestañas inferior** (`MobileTabBar`, sólo < 1024 px, también en
   la app instalada): **Listas · Mi trabajo · Buscar · Avisos · Más**. Es el
   último hijo flex de la columna derecha (no `position: fixed`): el `<main>` se
   acorta solo y nada queda tapado. Publica su alto en `--imcrm-bottom-nav`;
   lo flotante (avisos, barra de selección, «Primeros pasos», ofrecimientos)
   lleva `.imcrm-above-tabbar` y sube por encima. Pestaña activa con pastilla de
   color y `aria-current`; tocar la activa sube al principio. Avisos muestra el
   número sin leer; Más, un punto si hay novedades sin ver. Qué pestaña marca
   cada ruta lo decide una función pura (`mobileNav.ts`): todo lo que no es
   Listas/Mi trabajo/Avisos deja marcada **Más**, así siempre se sabe de dónde
   se viene. Sin el módulo de menciones, Avisos pasa a ser Favoritos.
2. **El riel y el cajón no se montan en el celular**: se eliminó el modo
   cajón del `Sidebar` (sólo escritorio). La barra de arriba queda con el logo
   y el nombre de la empresa (que cambia de empresa si hay más de una),
   «Problemas» y el asistente. El invitado (`GuestShell`) conserva su
   hamburguesa: su shell no tiene pestañas.
3. **«Más»** (`/menu`, `MenuPage`): una página de filas grandes, por tema —
   cuenta, empresas, Ir a (Favoritos, Tableros, Agentes, Aprende, Ideas,
   Novedades), Configuración (Ajustes, Problemas, Papelera, Plataforma),
   Preferencias (tema en tres botones, instalar la app, avisos), Ayuda y
   Cerrar sesión. Reemplaza al menú de la persona en el teléfono (en el
   escritorio sigue el desplegable del avatar).
4. **Avisos a pantalla completa** (`/avisos`): la bandeja se extrajo de la
   campana (`NotificationInbox`, variantes `popover` y `page`); en el
   escritorio sigue en el desplegable de la campana.
5. **Ajustes y Plataforma sin desplegables**: en el teléfono la ruta sin
   sección muestra un **índice** (`SectionIndex`) de filas con ícono, nombre y
   una línea que dice para qué sirve, por tema; dentro de una sección, «‹
   Ajustes» / «‹ Plataforma» vuelve. Ajustes se reagrupó en **Empresa,
   Personas, Conexiones, Clientes, Mantenimiento y Cuenta** (un grupo vacío
   para el rol no se muestra) y Plataforma en **Clientes, La app y Servidor**,
   igual en el panel del escritorio.
6. **Listas en el teléfono**: filas compactas (< 640 px) en vez de tarjetas, y
   **Recientes** y **Favoritos** arriba (desde v0.1.385, **Más usadas** en vez
   de Recientes: ver el addendum).
7. **Alto real y zonas seguras**: `100dvh` (con `100vh` de respaldo),
   `viewport-fit=cover` y `env(safe-area-inset-*)` en el shell y en la barra; la
   pantalla de arranque dibuja también el esqueleto de la barra.
8. **Recorridos y ayuda**: los pasos del riel en el celular apuntan a las
   pestañas (`tabbar-*`), guía nueva «¿Cómo me muevo por la app en el
   celular?», pantallas de ayuda `inbox` y `menu`, Aprende al día y novedad.

**Consecuencias.** En el teléfono hay una sola forma de moverse, siempre a la
vista y al alcance del pulgar; nada de lo que existía se perdió (todo lo del
riel está en Más). El escritorio no cambia salvo por Ajustes y Plataforma
agrupados por tema. Lo que se agregue al riel tiene que aparecer también en
«Más» (o en una pestaña): no hay un único componente que dibuje los dos, a
propósito, porque en el teléfono cada entrada lleva una línea de ayuda.

**Addendum v0.1.385 — «Más usadas» en lugar de «Recientes».** Reporte del
usuario: la sección «Recientes» del menú de Listas «cambia tanto» que confunde.
Causa: ordenaba por lo último abierto y cada registro que se abría un momento
(modal, página, búsqueda) pasaba a encabezarla. Decisión:

1. **El menú muestra lo que se USA, no lo último**: sólo listas (entrar a su
   tabla) y tableros. No cuentan los registros, las vistas, los filtros ni los
   ajustes/automatizaciones de la lista. Una misma lista cuenta como mucho una
   vez cada 30 minutos (cliente y servidor).
2. **Frecuencia con caducidad** (`packages/shared/src/schemas/most-used.ts`,
   puro): cada visita suma 1 y pierde la mitad de su peso cada 14 días. Entra
   con visitas en **2 días distintos** (día del dispositivo) y puntaje reciente
   ≥ 1,5; se muestran 5.
3. **Orden estable**: el cliente fija el orden al abrir la app, por empresa y
   día (`stableMostUsed`); lo nuevo que califica entra al final. Se reordena al
   día siguiente o al volver a abrir la app.
4. **Se guarda en la cuenta** (`memberships.settings.most_used`, sin
   migración): mismo resultado en el computador y el celular. El navegador
   junta las visitas en una cola (localStorage, por empresa) y las manda cada
   minuto, al ocultar la pestaña (`keepalive`) y al abrir la app; el servidor
   las mezcla con la fila bloqueada (dos dispositivos no se pisan), descarta lo
   del futuro o de hace más de 7 días y guarda hasta 60 entradas.
   `GET /me/most-used`, `POST /me/most-used/visits`, `PATCH /me/most-used`
   (`enabled`, `reset`), válidos en solo-lectura; impersonando no se anota.
5. **Interruptor por persona, encendido por defecto**: «…» de la sección →
   «Ocultar esta sección» (con «Deshacer»), y Ajustes → Cuenta → Apariencia
   (mostrar/ocultar y «Empezar de cero»). Apagada no se anota nada; encenderla
   devuelve lo contado.
6. La búsqueda global (Ctrl K) conserva sus «Recientes» por orden de apertura,
   registros incluidos: ahí sí sirve un historial.

### ADR-S91 — El ícono de la app como ícono de app: fondo de borde a borde y la marca separada del emblema (v0.1.343)

**Contexto.** Al usuario no le gustaba ni la pantalla con que abre la app
instalada («el logo y un círculo alrededor») ni el ícono del inicio del
teléfono. Revisando lo que servía su servidor: su logo es un **emblema
redondo** (un círculo con degradado azul-cian y una montaña blanca con rayas
adentro), y la app lo reducía al 60 % y lo pegaba sobre un fondo liso
(blanco, o #121212 en oscuro, ADR-S80 addendum v0.1.329). En el inicio quedaba
un plato blanco con un círculo más pequeño adentro, y al abrir, el emblema con un
anillo del fondo alrededor. Ninguna app web puede quitar esa primera pantalla
de Android 12+ (el ícono maskable recortado en círculo sobre el
`background_color`): lo que se controla es el ícono.

**Decisión.** (1) El ícono pasa a armarse como **ícono de app**
(`platform_brand.icon_design`, `iconDesignSchema` en shared, null = el estilo de
antes): un **fondo de borde a borde** —un color o un degradado de dos colores
con su dirección— y encima el **dibujo**, centrado dentro del círculo que ve el
teléfono que más recorta (radio 0,27 del lado: Android muestra los 2/3
centrales). El dibujo puede ser el logo completo, su silueta en blanco o —lo
nuevo— **sólo la marca**: de un emblema redondo o cuadrado con un dibujo claro
se separan las dos capas; su color pasa a ser el fondo del ícono y la parte
clara, el dibujo. La separación lee cada píxel como mezcla del fondo y blanco
(el canal más bajo dice cuánto blanco tiene, así los bordes suaves se
conservan), vuelve opaco el gris claro de los sombreados (si no, quedan franjas
translúcidas) y descarta el 5 % del borde del emblema (donde suele haber un
brillo o un bisel), con un corte de 1 px. (2) **La app sugiere sola** el diseño
al subir el ícono (`analyzeArtwork` + `suggestIconDesign`, puros, con tests):
forma (redondo/cuadrado/libre), tono (color, oscuro, claro, multicolor), y los
colores del degradado con su dirección — dos grupos de color sobre su eje
principal y hacia dónde queda cada uno en la imagen —; emblema con marca clara
→ marca blanca sobre sus colores, símbolo de un color → silueta blanca sobre
ese color, negro o multicolor → sobre blanco, blanco → sobre casi negro.
(3) Cada uso tiene su encuadre (`iconLayout`): Android (maskable, de borde a
borde), iPhone (de borde a borde, iOS redondea), computador (baldosa con
esquinas redondeadas y transparentes) y pestaña (el dibujo más grande, se ve a
16 px). En el diseño el fondo es el mismo en claro y en oscuro: los dos juegos
de Android apuntan a las mismas imágenes. (4) **La apertura en Android** se
elige: sobre el fondo de la app (el ícono en un círculo, como las apps
nativas; barras neutras, lo que el usuario pidió en v0.1.326) o **con el color
del ícono** a pantalla completa (`splash: 'icon'` → el manifiesto de la
plataforma usa ese color como `background_color` y el fondo del ícono queda
sólido, si no se vería el borde del círculo); el panel avisa que en algunos
teléfonos la barra de abajo también toma ese color. (5) Todo se dibuja en el
navegador (canvas, como en ADR-S80) y **nada se sube hasta guardar**: subir
el ícono guarda sólo el original y las vistas previas se calculan en vivo con
las mismas funciones que generan los PNG. Un juego guardado antes sigue valiendo
tal cual; el panel ofrece «Ver el ícono sugerido».

**Alternativas descartadas.** Recortar el emblema para que cubra todo el ícono
(el teléfono que recorta en un círculo pequeño cortaba la marca). Un fondo con el
emblema desenfocado (impredecible). Abrir siempre con el color de la marca
(contradice las barras neutras que pidió el usuario). Generar los íconos en el
servidor (ver ADR-S80).

**Addendum v0.1.345 — la apertura en modo oscuro y un estudio que se entiende.**
El usuario reportó que, con «abrir con el color del ícono», la primera pantalla
de la app instalada salía negra con su teléfono en modo oscuro, aunque la vista
previa mostraba su color. Se verificó en el código de Chrome (WebAPK,
`res/values-night-v31/styles.xml` y `SplashUtilsForS`): en modo oscuro la
apertura usa un color propio de la app instalada (`dark_background_color`), no
el `background_color` del manifiesto, y el parser de Chrome ya no lee ningún
campo de colores oscuros (el experimento quedó obsoleto: `TODO(b:340126786):
Remove these obsolete fields`). O sea, **en modo oscuro Android pone siempre su
propio fondo casi negro y el ícono encima, y ninguna app web lo puede cambiar**.
El manifiesto del servidor del usuario ya entregaba `#00a7cd` en los dos modos.
Además, el estudio confundía: el dibujo, el fondo y la apertura estaban en una
sola caja, y un degradado elegido quedaba guardado pero sin dibujarse (con la
apertura en el color del ícono el fondo va de un color), así que no se sabía
qué estaba elegido.
**Decisión.** (1) La vista previa de la apertura en oscuro muestra el fondo de
Android (`ANDROID_DARK_SPLASH`, `#202020`, el de la configuración de ejemplo de
Chromium) y no el elegido, con la explicación en el panel, en Aprende y en el
pie de la tarjeta («para comprobar tu color, abre la app en modo claro»). (2)
El estudio se rehace en **tres pasos numerados**, cada uno con su vista previa
al lado: qué lleva encima (opciones con miniatura), el fondo («Un color»,
«Degradado» o «Sin fondo», que absorbe el estilo anterior «logo sobre el fondo
de la app») y la apertura; opciones excluyentes con un círculo con check, un
resumen «Elegido: …» en palabras, colores del logo primero y código hex
escribible. (3) **Lo elegido es lo que se dibuja** (`iconStudioState.ts`, puro,
con tests): con la apertura en el color del ícono el tipo de fondo se muestra
como «Un color»; elegir «Degradado» pasa la apertura a «sobre el fondo de la
app» y elegir abrir con tu color deja el fondo de un color, y cada cruce se
avisa en el paso afectado; el segundo color del degradado y el último diseño se
recuerdan para volver. Sin cambios en el servidor ni en los datos guardados.

### ADR-S92 — El QR de cada registro: imagen firmada, etiquetas para imprimir y un escáner que se explica (v0.1.344)

**Contexto.** El escáner de v0.1.314 (ADR-S68) leía códigos, pero la app no
sabía GENERARLOS y el ícono de la cámara no decía para qué servía. El usuario lo
dijo así: "solo pusiste un icono que escanea qr pero ni idea cómo usarlo o su
utilidad". Sin una forma de poner un código en lo que no lo trae (un equipo, una
carpeta, un mueble), el escáner sólo le servía a quien ya tenía códigos de
barras de fábrica. El usuario aprobó las tres mejoras propuestas.

**Decisión.**

1. **Qué guarda el QR de un registro.** Por defecto, el enlace ABSOLUTO a su
   ficha (`{base}/lists/<slug>/records/<id>`, base = `baseUrlFor(tenant,
   'app')`). Así sirve en cualquier lista sin configurar nada. Si la lista tiene
   un campo «Código» (`pickScanField`, ADR-S68), se puede elegir su valor, que
   el escáner busca igual que un código de barras de fábrica. Al escanear, el
   enlace se reconoce por la RUTA y no por el dominio: un QR impreso cuando la
   empresa usaba otro dominio (o el de la plataforma) sigue abriendo la ficha.
2. **La imagen es pública y firmada.** `GET /api/v1/public/qr/<token>.png?s=`
   (96 a 1024 px), sin sesión. Gmail, Outlook y los servidores de WhatsApp
   piden la imagen sin cookies. El token es `base64url(contenido).hmac` con una
   clave derivada de `FILES_SIGNING_SECRET`. Un token alterado o inventado da
   el mismo 404 opaco. No vence: el contenido está en la URL, así que la misma
   URL es siempre la misma imagen, con cache inmutable, `nosniff` y
   `CSP: sandbox`. El token NO es secreto: quien tiene la imagen lee el
   contenido de todos modos (está dibujado). La firma sólo impide que el
   servidor dibuje QR de lo que pida un tercero. Contenido hasta 1000
   caracteres.
3. **Ruta con comodín, no con parámetro.** El router de Fastify corta los
   parámetros de ruta a 100 caracteres (`maxParamLength`) y responde 414, y el
   token de un enlace completo los pasa. Lo atrapó el E2E: el QR del código
   cargaba y el del enlace no. Se usa `@Get('*')`, con el largo acotado por la
   expresión del controller. Subir `maxParamLength` en todo el router se
   descartó: es una protección general.
4. **Etiquetas en PDF.** `POST /lists/:l/labels` arma con pdfmake una hoja de
   etiquetas para una selección (ids) o para todo lo que muestra la vista
   (filtros + búsqueda). La lectura pasa por `RecordsService.list`, con el ACL
   de quien imprime: no salen registros ni campos que no ve.
   - **Formatos** (`LABEL_PRESETS`, en puntos y medidos sobre las hojas
     comerciales): carta 30, 10 y 4 por hoja; A4 21 y 8; rollo 50×30 y
     100×50 mm.
   - Se puede empezar en una etiqueta ya usada de la hoja.
   - **Contenido de cada etiqueta**: el QR dibujado como vector por pdfmake
     (nítido a cualquier escala), el nombre, el código escrito debajo (por si
     el QR se daña) y hasta dos datos con el formato regional de la empresa.
   - Tope: 1000 etiquetas por PDF.
   - La geometría (`labelSlots`, `labelInnerLayout`) es pura y está en shared.
     El SVG de la vista previa del diálogo y el PDF la comparten.
5. **Variables nuevas para el correo, el WhatsApp, el SMS y el PDF.**
   - `{{registro.enlace}}` da el enlace a la ficha.
   - `{{registro.qr}}` da la URL de la imagen de su QR, lista para un bloque
     imagen.
   - El modificador `{{campo|qr}}` da el QR del valor de un campo. Va al final
     de una cadena, así `{{fecha|+1m|qr}}` codifica la fecha ya corrida.
   - Se resuelven en el motor de automatizaciones, el probador, el SMS, el
     WhatsApp y los documentos por un runtime de módulo
     (`configureQrRuntime`, lo registra `QrService`), sin inyectar
     dependencias en cada servicio. Sin runtime, la variable queda vacía en vez
     de inventar una URL.
   - En los editores: «Usar el código QR del registro» en el bloque imagen del
     correo y «Usar el enlace a la ficha del registro» en el bloque QR del PDF,
     más las variables en el selector.
6. **El escáner se explica la primera vez.** La primera vez en cada
   dispositivo (`imcrm:scan:intro:v1`), una pantalla con tres pasos dice qué
   hace: apuntar, cómo busca y qué abre. Ofrece imprimir etiquetas. **La cámara
   no se pide hasta «Empezar a escanear»**, porque pedir permiso sin explicar
   para qué es la causa típica de que la gente lo niegue. Después, «¿Cómo
   funciona el escáner?» la vuelve a mostrar.
7. **Dónde está.** Botón «Código QR» en el modal y la página del registro (y
   en el menú de la fila). El diálogo tiene la imagen, qué hace al escanearlo,
   descargar la imagen, imprimir su etiqueta y copiar. «Etiquetas» está en la
   barra de selección, en Personalizar vista («Imprimir etiquetas con QR»: todo
   lo que coincide) y en la explicación del escáner. Las imágenes de la app se
   piden por la ruta local (`localQrUrl`), así cumplen `img-src 'self'` sin
   tocar la CSP.

**Alternativas descartadas.**
- **Un tipo de campo «Código QR»** (A12 del banco de ideas): el QR no es un
  dato, es una forma de mostrar el enlace o un código que ya existe. Un campo
  más obligaba a llenarlo.
- **Generar el QR en el navegador** (librería `qrcode` del front): no sirve
  para correos ni WhatsApp, que necesitan una URL.
- **URL firmada con vencimiento**: un correo se relee meses después y una
  etiqueta impresa dura años.
- **Un servicio externo de QR** (Google Charts y similares): manda los enlaces
  de la empresa a un tercero y depende de que siga existiendo.


### ADR-S93 — La barra de abajo del celular, personalizable (v0.1.347)

**Contexto.** El usuario pidió que la barra de abajo del celular y de la app
instalada fuera personalizable: "definir cuántos botones va a tener y qué
botones o secciones se colocan ahí… a algunos usuarios no les será importante
Mi trabajo y les importará más los dashboards". La barra de ADR-S90 era fija
(Listas · Mi trabajo · Buscar · Avisos · Más) y lo que no estaba ahí vivía en
«Más», con lo cual quien usa a diario los tableros, una lista puntual o el
escáner de un depósito tenía que dar dos toques siempre.

**Decisión.**
1. **Cada persona elige su barra**, por empresa: de **2 a 5 botones más «Más»**
   (3 a 6 en total). «Más» **no se elige**: va siempre al final, así nadie se
   queda sin salida (Ajustes, su cuenta, cerrar sesión). Vive en
   `memberships.settings.mobile_nav` (`mobileNavConfigSchema` en shared:
   `items` sin repetir + `labels`), sin migración. Es una preferencia de la
   CUENTA, no del dispositivo: se ve igual en todos los teléfonos y en la app
   instalada. Cada empresa tiene la suya porque las listas y tableros cambian.
2. **Qué puede ser un botón**: una **sección** (Listas, Mi trabajo, Avisos,
   Tableros, Favoritos, Agentes, Aprende, Ideas, Novedades, Ajustes,
   Plataforma), una **acción** (Buscar, Escanear, el Asistente) o **una lista o
   un tablero puntual**, guardados por ID (`list:12`, `dashboard:3`: regla de
   oro nº 1, el nombre y el slug se resuelven al dibujar). Lo que la persona ya
   no puede usar (perdió el permiso, el plan no lo incluye, se borró la lista)
   se saltea al dibujar sin tocar lo guardado; Avisos apagados ceden el lugar
   a Favoritos como antes; si quedan menos de dos, se completa con la barra de
   siempre. Las mismas reglas de permisos que «Más».
3. **La barra del equipo**: el admin puede dejar la suya como **predeterminada
   de la empresa** (`tenants.settings.mobile_nav`), que vale para quien no
   eligió la suya; queda en la bitácora (`workspace.mobile_nav_change`).
   Resolución: la propia → la del equipo → la de siempre
   (`effectiveMobileNav`). Endpoints `GET/PUT/DELETE /me/mobile-nav` (lo
   propio; vale en solo lectura, no escribe impersonando) y
   `PUT/DELETE /me/mobile-nav/team` (sólo admin). Un invitado no tiene barra.
4. **«Más» muestra lo que no está en la barra** (como el «Más» del iPhone):
   Buscar, Escanear, Listas, Mi trabajo y Avisos aparecen ahí si se quitaron
   de la barra, y Tableros, Favoritos, Aprende… dejan de repetirse si están en
   ella. Nada se pierde al quitar un botón.
5. **Editor** (`MobileNavEditor`): en **Más → Barra de abajo** (`/menu/barra`)
   y en **Ajustes → Cuenta → Apariencia** (para elegirla desde el
   computador). Vista previa con la misma barra, cantidad de botones (3 a 6),
   orden con subir/bajar, quitar, agregar por grupos (secciones, acciones, una
   lista, un tablero, con buscador y «Ver todas»), mostrar u ocultar los
   nombres. El cambio se ve **al instante** en la barra de verdad (caché
   optimista) y se guarda solo, un momento después (varios toques = un pedido;
   sólo cuenta la respuesta del último).
6. **La pestaña marcada** la decide la ruta MÁS específica entre las pestañas
   (`activeMobileTab`): una lista puntual le gana a «Listas», un tablero
   puntual a «Tableros»; lo que no está en la barra marca «Más».
7. **La pantalla de arranque** recuerda la cantidad de pestañas
   (`imcrm:splash.tabs`) y dibuja esa misma cantidad.
8. **De paso**: cada pantalla nueva arranca arriba (el `<main>` tiene su propio
   scroll y el navegador no lo reseteaba al navegar: tocar una fila al fondo de
   «Más» abría la pantalla siguiente a mitad de página).

**Consecuencias.** La barra se adapta a cada trabajo (una gerente con sus
tableros, un depósito con el escáner) sin perder nada: lo que no está en la
barra sigue en «Más». Las anclas de los recorridos de la barra son por botón
(`tabbar-<sección>`), así un paso cuyo botón no está se saltea solo; el primer
paso del recorrido señala la barra entera (`tabbar-bar`). Lo que se agregue al
catálogo de secciones necesita su regla de disponibilidad y su fila en «Más».

**Descartado.**
- **Una preferencia del dispositivo (localStorage)**: la barra cambiaría según
  el teléfono y se perdería al reinstalar la app.
- **«Más» como un botón más que se puede quitar**: sin él no hay forma de
  llegar a Ajustes ni de cerrar sesión.
- **Más de 6 botones**: en 390 px los nombres dejan de leerse (Material
  recomienda 3 a 5).

### ADR-S94 — Un motor de diseño para las páginas públicas, estrenado en los formularios (v0.1.351)

**Contexto.** El usuario pidió formularios "mucho más potentes y avanzados…
personalizables, estilizables, que se puedan controlar los tamaños de todo,
bordes, colores, estilos, plantillas de diseño… bonitos y eficientes en carga
y rendimiento", revisando otras apps de formularios. Hasta acá un formulario
tenía UN color y el logo: tarjeta blanca de 660 px sobre gris, siempre en modo
claro, con la tipografía del sistema. Se relevaron Typeform, Jotform, Tally,
Fillout, Google Forms, Paperform, Formbricks y Cal.com/Calendly (para la
agenda, que comparte la necesidad) y se acordaron tres entregas: **diseño**
(ésta) → la 3.ª de la agenda (que reusa este motor) → **preguntas y lógica** →
**medir, insertar y cobrar**. El CSS propio se aprobó "como opción avanzada,
sólo administradores, sin poder cargar nada de afuera".

**Decisión.**
1. **El tema es un DATO de shared** (`publicThemeSchema` en
   `schemas/public-theme.ts`), pensado para cualquier página pública (hoy los
   formularios; la agenda en su próxima entrega): `mode` (claro, oscuro,
   automático), `colors` + `dark_colors` (null = calculados), `typography`
   (fuente del texto y de los títulos de las 19 de ADR-S37, tamaños, pesos,
   interlineado, espacio entre letras), `layout` (ancho 360-1200, con o sin
   tarjeta, relleno, espacio entre preguntas, encabezado, franja, centrado
   vertical, título/descripción visibles, logo, avance), `background`
   (color, degradado o imagen con ajuste/oscurecer/desenfoque, y patrón),
   `cover`, `split` (pantalla dividida), `card`, `inputs` (con borde, con
   relleno, línea, redondo; tamaño; etiqueta arriba, al costado o dentro),
   `choices` (lista, botones, tarjetas; columnas; forma de las imágenes),
   `button` (estilo, tamaño, alineación, ancho completo, esquinas, sombra,
   mayúsculas, ícono) y `custom_css`. Se lee con **tolerancia por sección**
   (`.catch` en cada una): una sección rota cae a la de fábrica sin perder el
   resto. `settings.theme` del formulario es `null` en todo lo guardado antes
   y **null = el diseño de siempre** (el color propio del formulario sigue
   mandando): nadie ve su formulario cambiar al actualizar.
2. **El CSS se parte en dos**. `PUBLIC_BASE_CSS` es fijo y trae TODAS las
   variantes como clases `.ib-*` (`ib-input-pill`, `ib-labels-floating`,
   `ib-btn-full`…); `buildPublicThemeCss` (puro) sólo escribe las variables
   (`--ib-accent`, `--ib-input-radius`…), las `@font-face` de lo que se usa,
   fondo/portada/dividido, el modo oscuro y el CSS propio ya limpio. Lo
   estructural viaja como `meta.theme` (`publicThemeView`: clases del body,
   posición de la etiqueta, estilo de las opciones, avance, ícono del botón).
   La MISMA función arma el CSS del servidor y el de la vista previa del
   constructor, así lo que se ve al editar es lo que se publica.
3. **Modo oscuro** (`deriveDarkPalette`): en «Automático» se calcula una
   paleta oscura a partir de la clara con contraste medido (texto > 7:1,
   acento ≥ 3:1 sobre la tarjeta; el acento se aclara si hace falta) bajo
   `@media (prefers-color-scheme: dark)`, y `:root[data-scheme=dark]` permite
   que la vista previa muestre los dos. Un acento claro (amarillo) como texto
   se oscurece hasta leerse (`ensureContrast`, `--ib-accent-ink`).
4. **13 plantillas** (`publicThemePresets(brand)`): funciones del color de la
   marca (el acento queda en null = el de la empresa y los fondos que lo
   necesitan se tiñen con él). Cada sección de una plantilla se valida
   ESTRICTA al construirla: la lectura tolerante habría descartado en
   silencio una sección con un valor fuera de rango (pasó: las esquinas
   «redondas» de 999 px rompían el botón de cinco plantillas).
   `PUBLIC_ROUND_RADIUS = 999` = esquinas completamente redondas.
5. **«Mis temas»**: los diseños guardados de la empresa viven en
   `tenants.settings.public_themes` (tope 30) con `public_theme_default`, el
   tema con que nacen los formularios nuevos; se escriben con `FOR UPDATE`
   sobre la fila del tenant (dos personas a la vez no se pisan) y quedan en la
   bitácora (`public_theme.*`). Cada formulario guarda su COPIA del diseño:
   cambiar o borrar un tema no altera los formularios que ya lo usaban.
6. **Diseño por pregunta**: `width` (completo / mitad / tercio; dos mitades
   seguidas van lado a lado, una debajo de la otra en el celular),
   `hide_label` (se conserva para lectores de pantalla), `display` gana
   `buttons` y `cards`, `option_images` (una imagen por opción, por id) y un
   bloque de contenido **Imagen**. La agenda (ADR-S67) sigue leyendo el
   `display` de siempre; el estilo nuevo viaja aparte en `choice_style`.
7. **Imágenes**: sólo adjuntos de la propia empresa (no los pendientes de un
   formulario), de tipo PNG/JPEG/GIF/WebP/AVIF —**nunca SVG**, que ejecuta
   script—, servidos por URL firmada (ADR-S16) de 24 h redondeada a la hora
   para que el navegador la cachee. El navegador las achica antes de subirlas.
8. **CSS propio**: sólo un administrador lo cambia (el resto de las personas
   puede editar el diseño y el CSS se conserva tal cual), con tope de 20.000
   caracteres, y se limpia al guardar Y al servir (`sanitizePublicCss`): fuera
   las barras invertidas (escapes que esconden `url`), `<` (no puede cerrar la
   etiqueta), comentarios, `@import`, `@font-face`, `@namespace`/`@charset`/
   `@document`, `url(`/`src(`/`image(`/`image-set(`/`cross-fade(`/
   `element(`, `expression(`, `behavior`/`-moz-binding` y `javascript:`. Ni
   siquiera así carga nada: la CSP de la página es `img-src 'self' data:
   blob:` y `font-src 'self'`. El editor dice qué se quitó.
9. **Rendimiento como contrato**: el cliente de la página pública pasó de un
   string de JS en el servidor a `apps/web/app/public-form/main.ts` (TypeScript
   con tipos de shared), compilado por vite a UN IIFE que el API sirve
   **dentro** del HTML con el nonce: una sola ida y vuelta para quien entra una
   vez (25 kB / 9,4 kB gz, menos que el anterior). Sólo se piden las fuentes
   que usa el tema, en WOFF2 propias (400 y 700), con `preload` de la del
   texto. En producción, sin el build del cliente la página responde 503
   (`loadFormClient`, misma búsqueda que los tableros públicos); en
   desarrollo carga el módulo de vite.
10. **Migrar una empresa** (ADR-S23) re-mapea las imágenes del diseño, de las
    opciones, «Mis temas» y el logo de la marca (que de paso NO se re-mapeaba
    antes: el logo de una empresa importada apuntaba al archivo de otra).

**Consecuencias.** La agenda estrena el mismo motor en su próxima entrega (su
página pública es hermana de la del formulario) y el portal y las listas
públicas pueden usarlo después sin otro modelo. El editor (pestaña
**Diseño** del constructor: plantillas, «Mis temas» y el panel por secciones)
es una pieza aparte del constructor de preguntas: las entregas 2 y 3 suman
preguntas, lógica y cobros sin tocar el diseño.

**Descartado.**
- **CSS libre para cualquiera**: un formulario es una página del dominio de
  la plataforma; el CSS propio queda para administradores y no carga nada.
- **Fuentes de Google por enlace**: suman una conexión a un tercero por
  visita y pasan los datos del visitante; se sirven las propias.
- **Un archivo JS aparte cacheado**: quien llena un formulario casi siempre
  entra una sola vez; inline ahorra la ida y vuelta.
- **Guardar el HTML/CSS final**: se guarda el MODELO; el CSS se arma al
  servir, así una mejora del motor llega a todos los formularios.

**Addendum v0.1.354 — La página de la agenda con el mismo motor (tercera
entrega de la agenda, segunda mitad).**

1. **Modelo**: `settings.theme` de la agenda es un `PublicTheme` (null = el de
   siempre, `BOOKING_CLASSIC_THEME`: el clásico de los formularios con el
   ancho, el relleno, el título y el «Paso X de Y» que tenía la página, así
   ninguna agenda cambia sola) más `settings.display`
   (`bookingDisplaySchema`): mostrar u ocultar el lugar, la duración/
   descripción y el precio de cada servicio, la foto y el cargo de quien
   atiende; el calendario al lado (con container query, sólo si la página es
   ancha) o arriba de los horarios; horarios en cuadrícula o lista; semana
   desde el lunes o el domingo. Los dos se leen con tolerancia (un tema o una
   distribución dañados no tiran la configuración).
2. **Una sola base de CSS**: la página sirve `PUBLIC_BASE_CSS` + lo propio de
   la agenda (`BOOKING_CSS`: calendario, horarios, opciones con foto) + el
   tema (`#ib-theme`); la estructura (`.ib-shell`, `.ib-card`, portada,
   dividido, avance) y las clases del `<body>` (`bookingBodyClasses`: las del
   tema + `bk-*`) son las de los formularios, así una mejora del motor llega
   a las dos. El cliente sigue en línea y su CSP por hash (ADR-S95) no cambia.
3. **Servidor**: el «look» (CSS + clases + fuente a precargar) se arma una vez
   por página en la caché de lo público y también para la página de la cita
   (cambiar o cancelar) y la vista previa (el de siempre hasta que el editor
   manda el suyo). El color elegido en el diseño manda también en los correos.
4. **Mismas reglas que los formularios**: el CSS propio sólo lo cambia un
   admin (se acepta el que ya tenía o el de un tema guardado de la empresa) y
   se guarda limpio; las imágenes del diseño son de la empresa y nunca SVG
   (`invalid_image`); una agenda nueva nace con el tema por defecto de
   «Mis temas», que pasa a valer para formularios y agendas.
5. **Editor**: sección **Diseño** del constructor con la galería, «Mis temas»,
   «Mostrar u ocultar», «Distribución» y el mismo panel por secciones
   (`ThemeInspector` genérico con `variant: 'booking'` y la base clásica de la
   agenda); el título, la descripción y el lugar quedan en «Publicar → Textos
   de la página». En el celular, volver a la pestaña de la vista previa la
   recarga: el constructor (y el de formularios, mismo bug) le reenvía lo que
   se edita en cada aviso de «lista».
6. **Asistente/MCP**: `propose_configure_booking_page` acepta `design`
   (plantilla de la galería, color y qué se muestra; conserva el CSS propio y
   las imágenes) y `get_list_schema` describe el diseño de cada agenda.

**Addendum v0.1.377 — Un color para cada parte y un constructor que se
entiende (pedido del usuario: «la navegación es súper confusa… no sabría
dónde quitar u ocultar los títulos… y se pueda cambiar el color de todo»).**

1. **Colores por parte** (`theme.elements`, sección nueva del tema): título,
   descripción, etiqueta y ayuda de las preguntas, asterisco, títulos de
   sección y textos, lo que se escribe y el texto de ejemplo, opciones (fondo,
   texto, borde y la elegida), botón (fondo, texto, borde), avance, franja y
   enlaces. Vacío = el que sale de los colores generales (`null`, así un
   formulario guardado antes no cambia). `elementColorCss` lo pinta con reglas
   fijas por parte y, en el modo oscuro automático, lleva los textos a un
   contraste legible contra su fondo (`ensureContrast`) en vez de invertirlos.
   Las páginas que usan el motor (formularios y agenda) lo reciben solas.
2. **Todo se toca en la vista previa**: la página pública marca cada parte que
   no es pregunta con un id que empieza con `@` (`@logo`, `@title`,
   `@description`, `@band`, `@cover`, `@welcome`, `@progress`, `@captcha`,
   `@consent`, `@payment`, `@subscription`, `@submit`, `@thanks`, `@card`,
   `@page`) y la vista previa la avisa con `imb-form-select`, como una
   pregunta. El constructor resalta lo elegido con una etiqueta.
3. **El constructor, en cuatro pestañas**: Contenido (el esquema del
   formulario —encabezado, preguntas, al final, página— con un ojo en cada
   parte que se puede ocultar y las preguntas que se arrastran), Diseño (el
   tema completo), Lógica y Ajustes. A la derecha, el panel de lo elegido con
   **Mostrar** arriba, y **Contenido / Estilo**: en Estilo sólo las secciones
   del tema y los colores que cambian ESA parte (`ThemeInspector` con `only`),
   así nadie busca el color del botón en una lista de quince secciones.
   `pageElements.ts` (puro, con tests) dice qué es cada parte, si se oculta y
   dónde vive su interruptor (`show_logo`, `layout.show_title`, `cover.enabled`,
   `welcome.enabled`…).
4. **Ajustes por grupos** (General, Bienvenida, Al enviar, Correo de quien
   responde, Cupos y cierre, Guardar el avance, Cobrar o suscribir, Registros,
   Seguridad y datos, Insertar y medir): un índice con lo que hay en cada uno
   y su estado, y un grupo por vez. Las partes que tienen ajustes (pantalla de
   agradecimiento, verificación anti-robots, autorización de datos, cobro y
   planes, bienvenida) muestran en su panel los MISMOS componentes de su grupo:
   se edita en un lugar u otro y es el mismo dato.
5. **Celular**: vista previa primero; tocar una parte abre su panel a pantalla
   completa con «Volver».
6. Sin migración ni cambios en la API: todo vive en `forms.config`. La agenda
   recibe el mismo patrón en v0.1.378.

**Addendum v0.1.378 — El constructor de la agenda con el mismo patrón.**

1. **Partes de la agenda** (`builder/bookingElements.ts`, puro, con tests):
   `@page`, `@card`, `@cover`, `@band`, `@logo`, `@title`, `@description`,
   `@location`, `@progress`, los pasos `@services`, `@staff`, `@calendar`,
   `@details`, `@done`, y `@consent`, `@captcha`, `@submit`. Cada una sabe en
   qué paso de la página se ve (`step`), qué secciones del tema y qué colores
   la cambian, y si se puede ocultar y dónde vive su interruptor
   (`show_logo`, `layout.show_title`, `display.show_location`, `cover.enabled`,
   `choose_staff` —«oculto» en quién atiende es «se asigna solo»—,
   `data_consent`, `captcha`).
2. **La página pública de la agenda** marca esas partes en la vista previa
   (`pv()` en el cliente, `data-pv-id`) y avisa con `imb-booking-select`; el
   constructor marca lo elegido con `imb-booking-mark` y lleva la vista
   previa al paso de una parte elegida en la lista con `imb-booking-goto`
   (recordado por si la vista previa se recarga, como en el celular). Los
   pasos se siguen usando: tocar un servicio, un día o un horario avanza como
   siempre; sólo el resto de la parte la elige. La página publicada no lleva
   ninguna marca.
3. **Constructor**: Contenido (el esquema —Encabezado, Pasos del cliente, En
   «Tus datos», Página— con un ojo en lo que se oculta y un punto rojo donde
   falta algo para publicar), Diseño (plantillas y «Mis temas» a la
   izquierda, el tema completo a la derecha) y Ajustes por grupos (Horario y
   disponibilidad, Reglas, Aprobación y seguridad, Correos y recordatorios,
   Dónde se guarda la cita, Medir conversiones, Publicar y compartir). A la
   derecha, el panel de la parte con Mostrar, Contenido y Estilo (los mismos
   `InspectorTabs`/`VisibilitySwitch` de los formularios). Lo que se veía en
   «Diseño → Mostrar u ocultar / Distribución» pasó a la parte que cambia
   (Servicios, Quién atiende, Fecha y hora). Publicar con algo pendiente
   lleva a la parte o al grupo donde se arregla (`problemTarget`). La
   autorización de datos y el anti-robots no se encienden desde su parte si
   la empresa no los tiene (sin autorización activa, sin llaves): lo dice.
4. **Textos de cada paso** (`settings.labels`: servicio, quién atiende, fecha,
   tus datos, botón y confirmación; tolerante, 120 caracteres, vacío = el de
   siempre con `bookingLabel`) y **siete colores nuevos** en `theme.elements`
   para el calendario y los horarios (día con horarios —fondo y número—, día
   elegido —fondo y número—, horarios —fondo, texto y borde—), sólo
   ofrecidos en la agenda.
5. El asistente/MCP acepta `labels` en `propose_configure_booking_page`.
6. Sin migración: todo vive en `booking_pages.config`.

**Addendum v0.1.406 — Los editores reordenados: modos arriba, paneles con
nombre, ajustes como página.** El usuario: "esas barras laterales siguen siendo
confusas, no se entiende cuáles son de contenido y cuáles de ajustes, hay mucho
comprimido… la pestaña de la izquierda tiene 4 pestañas… haz algo muy bueno
como el popup de compartir" y "el panel de configurar lista tiene un menú que
se desliza horizontalmente… con tantas opciones no es la mejor opción". La
causa: cuatro modos distintos (qué hay, cómo se ve, cómo se comporta, lo que no
se ve) vivían como pestañas DENTRO de la columna izquierda, así que la columna
de la derecha cambiaba de significado sin que nada lo dijera.

1. **Kit común** (`apps/web/app/admin/builder/BuilderShell.tsx`): barra
   superior de tres zonas (cerrar + ícono + nombre editable en el lugar ·
   **modos** en un control segmentado al centro, con contador o punto rojo ·
   deshacer/rehacer, tema y estadísticas —o «⋯» bajo 1280 px—, publicar como
   interruptor, Compartir y Guardar/«Guardado»), `PanelHeader` (ícono, título,
   para qué sirve, acciones y «‹ Volver»), `PanelSegments`, `InspectorEmpty`
   («Ir directo a…»), `SettingsNav` (menú por grupos con resumen de estado,
   punto rojo y `badge`), `SettingsPageLayout` (menú + contenido de 760 px en
   tarjetas), `SettingsMobileIndex`, `MobileBackBar` y, en el celular,
   `BuilderMobileTopBar` + `BuilderMobileNav` (barra de abajo:
   Contenido · Diseño · Vista previa · Lógica · Ajustes).
2. **Qué es cada columna, según el modo**: Contenido = Estructura | vista
   previa | Propiedades; Diseño = vista previa | un solo panel a la derecha con
   **Plantillas** y **Personalizar** (sin columna izquierda); Lógica (sólo
   formularios) = Recorrido | vista previa | Reglas; **Ajustes = página
   completa** (menú por grupos a la izquierda, el grupo a lo ancho, sin vista
   previa). Elegir una parte en Diseño o Lógica abre su panel con «‹ Diseño» /
   «‹ Lógica»; elegirla estando en Ajustes vuelve a Contenido.
3. **Ajustes agrupados**: formularios en «El formulario» (General, Bienvenida,
   Al enviar), «Las respuestas» (Correo de quien responde, Cupos y cierre,
   Guardar el avance, Registros, Origen), «Cobros» y «Seguridad y medición»;
   agenda en «Cuándo se agenda» (Horario, Reglas), «Al agendar» (Aprobación,
   Cobro, Correos), «Datos y medición» y «Publicar». Cada grupo dice cómo está
   sin abrirlo y el aviso de campos obligatorios va arriba de la página.
4. **Configuración de la lista** (`ListBuilderPage`): la tira de doce pestañas
   pasa a un **menú vertical fijo** por grupos —«La lista» (Campos, General,
   Apariencia), «Quién la ve» (Permisos, Compartir), «Recibir registros»
   (Formularios, Agenda, Correo entrante) y «Procesos» (Plantillas,
   Aprobaciones, Documentos, SLA)— con el ícono de la lista arriba; en el
   celular, sin `?s=` un **índice** agrupado (`SectionIndex`, el de Ajustes) y
   dentro de una sección «‹ Configuración». `?s=` sigue siendo el enlace de
   cada sección. El administrador de campos deja su propia columna de
   navegación (los tipos pasan a chips arriba de la tabla) y decide la columna
   de ajustes y las columnas de detalle por el ancho REAL (ResizeObserver y
   container query `imcrm-fb`), no por la ventana.
5. Sin cambios de servidor ni migración. Las capturas de la ayuda que muestran
   estas pantallas se regraban (sus escenarios cambiaron de selector o de
   texto).

**Addendum v0.1.407 — Arrastrar en la vista previa, Estructura por bloques y
fondo del editor.** Cuatro reportes del usuario sobre la v0.1.406.

1. **Lo que se ve en el panel es lo que sale.** La página pública ya no inventa
   un texto de ejemplo cuando la pregunta lo tiene vacío (correo, enlace y
   duración lo hacían, sin forma de quitarlo). El ejemplo se sugiere al crear
   la pregunta (`suggestedFormPlaceholder`) y queda escrito, a la vista.
2. **La vista previa es editable con el mouse.** En el modo vista previa la
   página del formulario dibuja un asa «Mover» por elemento y un borde de
   ancho por pregunta/imagen. Decisión: la página NO modifica la config —sólo
   avisa qué se soltó dónde (`imb-form-move`, `imb-form-width`)— y el
   constructor la cambia con funciones puras y con deshacer, igual que el
   arrastre de la Estructura. Así hay una sola fuente de verdad y la página
   publicada no carga nada de esto (el CSS del arrastre se inyecta sólo en
   vista previa). Pointer events (táctil incluido), Escape cancela y los atajos
   de deshacer se reenvían (`imb-form-key`) porque el foco queda en el iframe.
3. **La Estructura dice dónde está cada cosa.** Bloques (`admin/builder/
   Outline.tsx`) con color y un dibujo de la página con su zona marcada; lo
   apagado no ocupa filas (queda en «Ocultos» al pie). Mismo kit en
   formularios y agenda.
4. **Fondo de trabajo.** `layout.preview_bg` + `preview_bg_publish` en el tema
   común: la vista previa del constructor lo pinta siempre; publicado, sólo si
   se elige, y entonces manda sobre el fondo de la página y sobre la
   transparencia de insertado (clase `ib-solid-bg`). El color de la tarjeta
   también se edita desde el panel «Tarjeta». Sin migración (lectura
   tolerante: lo guardado antes sigue igual).

### ADR-S95 — Formularios y agenda insertados que aguantan mucho tráfico (v0.1.352)

**Contexto.** El usuario preguntó: "si lo uso como formulario de contacto de
una web con muchas visitas, ¿puede ponerme lenta la app?… ¿cómo hacen Cal.com,
Calendly o las plataformas de formularios para que el consumo sea el mínimo?".
Se midió la v0.1.351 en modo producción (sandbox de 4 núcleos, un proceso,
autocannon): la página de un formulario salía a ~300 por segundo (p50 33 ms
con 10 conexiones, 151 ms con 50), la página de la agenda igual, y cada carga
hacía 4-6 consultas a la base porque nada se cacheaba: el sello anti-robots
de cada visita viajaba DENTRO del HTML (`no-store`) y la CSP llevaba un nonce
nuevo por respuesta. Todo caía en el mismo proceso y la misma base que usa el
equipo para trabajar. Las otras apps insertan con un iframe o un script que
crea el iframe (nunca HTML pegado), sirven lo fijo desde caché y sólo lo
variable desde el servidor, y ofrecen ventanas que cargan al hacer clic.

**Decisión.**
1. **La página pública es la misma para todos.** El sello sale del HTML
   (`meta.stamp = ''`) y se pide aparte — `GET /public/forms/:token/stamp` y
   `GET /public/booking/:token/stamp`, `no-store` — en la primera interacción
   (foco, toque, tecla). El cliente espera 2,6 s desde que lo recibe antes de
   enviar (el servidor exige 2,5 s desde que lo emitió), así el sello sigue
   frenando a los robots que envían al instante.
2. **CSP por hash, no por nonce.** El script de la página va EN LÍNEA (una
   sola ida y vuelta, ver ADR-S94) y la CSP lo autoriza con
   `'sha256-<hash>'` del texto exacto (`inlineScriptHash`, calculado una vez
   por proceso). Así la página entera se puede guardar. Se probó sacarlo a un
   archivo con versión, como se había propuesto, y se descartó: la página
   vuelve a necesitar un segundo pedido y no se gana nada que el caché no dé.
3. **Caché en memoria con single-flight** (`PublicCache`,
   `public-cache/public-cache.ts`): la configuración armada de cada formulario
   y agenda vive 30 s (15 s si no existe); mil pedidos a la vez de la misma
   clave arman UNA vez. Un armado en curso cuando alguien guarda no deja un
   resultado viejo guardado (época). Tope LRU de 5.000 entradas.
4. **Respuesta precomprimida.** La página se comprime una vez (brotli y gzip)
   y se manda con `ETag` (304 si el navegador ya la tiene) y
   `Cache-Control: public, max-age=30, stale-while-revalidate=120`: el
   navegador, y una CDN si el operador la pone delante, también guardan.
   `embed.js` igual, con una hora de caché.
5. **Horarios de la agenda cacheados 30 s** por empresa, página, servicio,
   persona, rango y duración, con una VERSIÓN por empresa
   (`slots:<tenant>`) que se sube al reservar, cancelar, reprogramar, cambiar
   la agenda o el calendario de alguien, o tocar un registro de la lista: todas
   sus claves quedan viejas en O(1), sin recorrerlas. La reserva siempre vuelve
   a calcular el horario contra la base dentro del candado (ADR-S67): un
   horario cacheado nunca deja reservar dos veces. El tope por página (1.200 por
   minuto) sólo cuenta lo que NO salió de caché; el tope por IP sigue siempre.
6. **Un tope para lo público.** Lo que sí va a la base pasa por una compuerta
   global: `PUBLIC_DB_CONCURRENCY` armados a la vez (8 por defecto), fila de
   400 y 8 s de espera; lleno → 503 «Hay muchas visitas en este momento» con
   `Retry-After`, en vez de que la app del equipo se ponga lenta.
7. **Varios servidores.** Invalidar en uno avisa a los demás por Redis
   (pub/sub `imb:public-cache`: clave, prefijo o versión); sin Redis, cada uno
   ve el cambio al vencer (segundos). En tests no se conecta.
8. **Insertar sin cargar.** El constructor ofrece tres formas (`embedCode`):
   **En la página** (el iframe de siempre, `loading="lazy"`), **Ventana al hacer
   clic** (un botón con texto y color propios, o cualquier enlace del sitio con
   `data-imagina-popup`) y **Botón flotante** (todo en el `<script>`, con texto,
   color y esquina). El nuevo `embed.js` empieza a cargar al pasar el mouse,
   enfocar o tocar, abre una ventana accesible (rol dialog, Escape, clic
   afuera, vuelve el foco), reusa el marco ya cargado, lo rehace tras un envío,
   acepta varios scripts en la misma página, sólo abre direcciones
   `/api/v1/public/(f|b)/` de los orígenes de donde se cargó, y aplica los
   estilos por el DOM (funciona con una CSP estricta del sitio). La ventana se
   arma UNA vez y después sólo se muestra u oculta: mover un iframe de lugar en
   el DOM lo vuelve a cargar (lo atrapó el E2E: la precarga se perdía al abrir y
   cada cerrar/abrir volvía a pedir la página). Los códigos pegados antes siguen
   funcionando igual.

**Medición** (mismo sandbox de 4 núcleos, un proceso, autocannon): la misma página del formulario
   con brotli, **~3.300 por segundo con 10 conexiones (p50 2 ms) y ~3.700 con
   50 (p50 12 ms)** — antes ~300 (p50 33 y 151 ms): unas 11 veces más. El
   servidor gasta ~0,2 ms de CPU por visita; una revisita con `ETag` responde
   304 sin cuerpo (~8.600 por segundo). La página de la agenda pasó de ~300 a
   ~3.000 por segundo. Los horarios de una semana: 12-17 ms la primera vez y
   ~2,5 ms desde la caché; con muchos visitantes distintos mirando la misma
   semana, ~2.950 por segundo (p50 5 ms) sin un solo 429 — antes la página
   topaba en 1.200 por minuto. El sello que se pide al interactuar: ~6.500 por
   segundo. `embed.js` pesa 2,5 KB con brotli.

**Consecuencias.** Un formulario de contacto en un sitio con mucho tráfico ya
no compite con el equipo por la base: la gran mayoría de las cargas no la toca.
Lo cambiado en el constructor tarda hasta 30 s en verse en otro servidor sin
Redis o detrás de una CDN (el envío lo valida el servidor al instante). La guía
para poner Cloudflare delante y subir el tope está en
`docs/runbook-public-traffic.md`.

**Descartado.**
- **Script en archivo aparte con versión** (lo que se había propuesto): un
  segundo pedido por visita sin beneficio extra, ver punto 2.
- **Generar HTML estático en disco al guardar**: necesita un lugar compartido
  entre servidores y su limpieza; la memoria con 30 s da lo mismo.
- **Cachear también el envío o la reserva**: siempre van a la base.

**Addendum v0.1.359 — Panel lateral, pantalla completa y código QR.**

1. **Cómo se abre**: además de la ventana al centro, `embed.js` abre el
   formulario o la agenda como **panel lateral** (`data-imagina-open="side"` +
   `data-imagina-side="left|right"`; 480 px de ancho y todo el alto en
   pantallas anchas, a todo el ancho en el celular, con una animación de 220
   ms que no se usa con «reducir movimiento») o a **pantalla completa**
   (`data-imagina-open="full"`). Vale para la ventana al hacer clic, el botón
   propio y el botón flotante (el script copia el estilo al botón que crea; el
   lado del panel sigue a la esquina). Sin el atributo, la ventana de siempre:
   los códigos ya pegados en otros sitios no cambian.
2. **Un marco por estilo**: los paneles se guardan por dirección + estilo +
   lado y se muestran u ocultan (nunca se mueve un iframe en el DOM, que lo
   recargaría): reabrir no vuelve a pedir la página, y la precarga al pasar el
   mouse sigue igual. Lo demás del punto 8 no cambia: sólo abre direcciones
   públicas del propio origen y no necesita nada de la CSP del sitio.
3. **Código QR** del formulario y de la agenda en Compartir: se dibuja en el
   navegador con `qrcode` (pedido sólo al abrir esa tarjeta; la dirección ya
   es pública, no hace falta el endpoint firmado de ADR-S92) y se descarga en
   PNG de 1024 px o en SVG para imprenta, por Blob (un enlace `data:` no
   descarga en varios navegadores del celular). La dirección lleva
   `utm_source=qr`, así las estadísticas del formulario cuentan aparte a quien
   llega escaneándolo («Código QR»).


**Addendum v0.1.369 — «Sin marco» al insertarlo y el alto del marco.** Pedido
del usuario: clientes que usan el formulario como formulario de contacto de su
sitio quieren que ocupe exactamente el lugar del que tenían, sin fondo ni
espacio alrededor.
1. **Estilo al insertarlo** (`theme.layout.embed_style`: `card` | `bare`, se
   lee con tolerancia; lo guardado antes es `card`). Es parte del TEMA, no del
   código de inserción: el código pegado en un sitio no cambia y el cambio se
   ve al guardar. `bare` sólo vale cuando la página está DENTRO de un iframe:
   la página marca `ib-embedded` + `ib-embed-bare` en el `<body>` y el CSS fijo
   (`PUBLIC_BASE_CSS`) quita fondo, banda, portada, imagen del panel dividido,
   borde, sombra, esquinas y relleno; el anillo de foco pasa a ser interior
   (uno exterior se cortaría en el borde del iframe). Con `card` sigue
   `embed_background` como antes. El enlace directo nunca usa la variante.
2. **En la ventana o el panel de `embed.js` no aplica**: el marco que crea el
   script lleva `name="imagina-popup"` y la página lo lee en `window.name` (no
   en la URL, que es parte de la clave de la caché pública). Así un formulario
   «sin marco» no queda pegado a los bordes de una ventana blanca.
3. **El alto del marco es el del contenido**: antes se reportaba
   `documentElement.scrollHeight`, que nunca es menor que la altura del propio
   iframe (640 px en el código, 720 en la agenda), así que un formulario corto
   dejaba espacio en blanco debajo para siempre. Ahora se mide la caja
   `.ib-shell` y, insertado, `.ib-shell{min-height:0}` (formularios y agenda).
4. **Dónde se elige**: en Diseño → Página («Insertado en tu sitio») y en
   Compartir → Insertar en tu sitio → En la página («Cómo se ve en tu página»),
   que editan el mismo borrador; la vista previa del constructor tiene un modo
   **En tu sitio** (`embed: true` en el mensaje de la vista previa) que dibuja
   el formulario dentro de una página de ejemplo con el espacio punteado.
5. **Logo por formulario** (`settings.logo_file_id`, en `formConfigFileIds` →
   misma validación que las imágenes del formulario: de la empresa, nunca
   SVG): «El de la empresa» (null), «Otro logo» o «Sin logo» (`show_logo`).
   `formLogoFileId` decide para la página, la confirmación por correo y los
   correos del formulario; migrar una empresa lo re-mapea (`logo_file_id` en
   el mapa explícito; la marca de la empresa se re-mapea aparte).

**Addendum v0.1.381 — Compartir en una ventana y la demostración en vivo.**
Pedido del usuario: el bloque de «Compartir» empujaba el constructor, las tres
formas de insertar no se podían ver funcionando y la agenda tenía dos lugares
para compartir.
1. **Un solo lugar**: `ShareDialog` (Radix, a pantalla completa en el celular)
   con Enlace / Insertar en tu sitio / Código QR, en los dos constructores. Los
   **sitios permitidos** viven junto al código; Ajustes queda para lo que no es
   compartir («Medir conversiones» en formularios, «Publicar» en la agenda).
2. **Demostración**: la página pública real con `?imb_demo=1&v=<versión>`
   (`imb_style=bare|card` para mostrar el estilo elegido sin guardar). En ese
   modo el cliente no pide el sello, no manda eventos de estadísticas, no monta
   el anti-robots, no ofrece guardar el avance y, al enviar, valida y muestra
   la pantalla final sin hacer ningún pedido (la agenda: «Es una demostración:
   no se agendó nada»). El servidor no cambia: lo que se envía es lo mismo de
   siempre y la demostración nunca lo llama. La página sigue siendo la misma
   para todos, así la caché pública (ADR-S95) no cambia: el parámetro sólo lo
   lee el navegador, y `v` (huella de lo guardado) evita ver la versión vieja
   que el navegador tenía guardada 30 s. La CSP `frame-ancestors` ya incluye
   `'self'`, así la app puede encuadrarla aunque los sitios estén limitados.
3. **Logo oculto**: con `show_logo` apagado no se dibuja el nombre de la
   empresa como sustituto (agenda: `show_logo` en `PublicBookingMeta`;
   confirmación del formulario: `hideLogo` en la marca del aviso).

**Addendum v0.1.397 — Compartir rediseñado.** Pedido del usuario: «se ve muy
feo, no es eficiente y se desperdicia mucho espacio». La ventana tenía el mismo
tamaño (1140 × 880) para un enlace que para la demostración, y el QR era una
pestaña casi vacía.
1. **Dos pestañas** (control segmentado): **Enlace y QR** e **Insertar en tu
   sitio**. `ShareTab` conserva `qr` para quien abre la ventana desde «El
   código QR»: abre la del enlace con la tarjeta del QR marcada.
2. **La ventana se ajusta a lo que muestra**: 560 px de ancho y alto según el
   contenido para el enlace; 1200 × 860 para insertar (en el celular, pantalla
   completa en las dos).
3. **Insertar en tres pasos** (cómo va, ajústalo, copia el código) con su propio
   scroll a la izquierda y la demostración a todo el alto a la derecha, que se
   ve en un **computador** o en un **celular** (ahí la ventana y el panel ocupan
   toda la pantalla, igual que `embed.js` bajo 600 px). El código se muestra
   completo y coloreado (`highlightEmbedCode`, puro: se dibuja con React).
4. **Sitios que pueden insertarlo** plegados, como etiquetas: `cleanEmbedDomain`
   (puro) quita la ruta y la barra final y descarta lo que no es un sitio. Lo
   que se guarda sigue siendo la misma lista de siempre.
5. Atajos para mandar el enlace (WhatsApp, correo, abrir y, donde el navegador
   lo tenga, la hoja de compartir del sistema con `navigator.share`).

### ADR-S96 — Suscripciones con débito automático de Mercado Pago y PayPal (v0.1.367, v0.1.373)

**Contexto.** Pregunta del usuario: «¿cómo se manejan las suscripciones o
cobros recurrentes de débito automático que maneja Mercado Pago? Sólo veo
generar link de pago… reportar los pagos recurrentes que sí se hicieron y
cuáles no se pagaron o a quién hay que cancelarle el servicio». Los cobros de
ADR-S31 son un link por cobro: para una mensualidad había que mandar un link
cada mes y cruzar a mano quién pagó. Mercado Pago tiene suscripciones
(`preapproval`): el cliente autoriza su tarjeta una vez y Mercado Pago cobra
solo cada período, reintenta los rechazos y avisa. Se acordó hacerlo en tres
entregas: (1) Mercado Pago de punta a punta, (2) formulario de suscripción,
portal, lista espejo «Cobros de suscripciones» y tablero, (3) PayPal como
conector de la empresa. Wompi recurrente queda afuera (su API no tiene
suscripciones administradas). Ésta es la primera.

**Decisión.**

1. **Tres tablas con RLS** (migración 0102): `subscription_plans` (nombre,
   valor, moneda, frecuencia en meses o días —hasta 12 meses o 365 días—,
   cuotas, días gratis, **días de gracia** —10 por defecto— y qué pasa al
   vencer: `mark` o `cancel`), `subscriptions` (una por registro **viva a la
   vez**; plan, conexión, correo del cliente, valor, estado, `paid_until`,
   `next_charge_at`, cuotas pagadas y fallidas, referencia propia `ibs_…`,
   id del `preapproval` —único por empresa—) y `subscription_charges` (único
   por suscripción + id del pago del proveedor). El plan es de la conexión,
   no de la lista: un mismo «Mantenimiento mensual» sirve en varias listas.
2. **Crear** = `POST /preapproval` sin plan de Mercado Pago, con `status:
   pending`, `external_reference` = la referencia, `x-idempotency-key` = la
   referencia (un reintento no crea dos), `start_date` sólo si es futuro (si
   no, Mercado Pago cobra al autorizar) y `end_date` derivado de las cuotas.
   Devuelve el `init_point` (`sandbox_init_point` con credenciales de prueba),
   que queda en la ficha y, si se eligió, en la columna «Link de la
   suscripción». Una pendiente se reemplaza al crear otra: el registro no
   acumula links muertos.
3. **El estado se RELEE siempre de Mercado Pago, nunca se le cree al aviso**
   (como ADR-S31): un aviso trae sólo el id; se lee el `preapproval`, sus
   cuotas (`/authorized_payments/search`) y el pago. Los avisos llegan a la
   MISMA URL de cobros de la conexión (`collection_hooks`): el tema
   `subscription_preapproval` / `subscription_authorized_payment` va al
   servicio de suscripciones; `payment` primero se prueba como link de pago y,
   si no es de un link, como cuota de una suscripción.
4. **El estado es DERIVADO y puro** (`deriveSubscriptionStatus`, shared):
   `pending` (por autorizar), `active` (el período está pagado, o empezó y
   todavía no hay resultado), `retrying` (la cuota del período fue rechazada y
   Mercado Pago reintenta), `past_due` (se agotaron los reintentos dentro de
   la gracia), `expired` (pasaron los días de gracia sin pago; con `cancel`,
   además se cancela en Mercado Pago), `paused`, `cancelled`, `finished`
   (todas las cuotas). «Pagado hasta» = fecha del último cobro aprobado + un
   período. El último cobro se decide por su fecha real (`paidAt ??
   periodStart ?? createdAt`), no por el orden de inserción.
5. **Un cobro, una fila**: el mismo pago llega por dos avisos (la cuota y el
   pago); la clave única lo deja en una fila, y el segundo completa lo que
   faltaba (medio de pago, fecha) sin pisar lo aprobado. Un rechazo guarda el
   motivo en lenguaje claro («fondos insuficientes»).
6. **Revisión periódica** cada 5 min en un nodo (candado en Redis): sin la
   URL de avisos configurada, igual funciona. Mira las pendientes los primeros
   30 días (cada 10 min, después cada hora, después una vez por día), las que
   reintentan o están en mora cada 30 min, las al día cada 12 h o cerca del
   próximo cobro, y las vencidas o pausadas una vez por día.
7. **Columnas elegibles** (`settings.subscriptions.fields`, mismo patrón que
   ADR-S31 / v0.1.365): estado (select con colores), plan, valor, próximo
   cobro, pagado hasta, cobros fallidos y link; existente, nueva o ninguna.
   Las fechas se escriben en la zona de la empresa. Escribir esas columnas no
   pasa por el hub de cambios (no hay ecos ni avisos a seguidores por cada
   relectura).
8. **Disparador «Cuando cambia una suscripción»** (`subscription_event`) con
   filtro por eventos (`activated`, `charged`, `charge_failed`, `past_due`,
   `expired`, `paused`, `resumed`, `cancelled`, `finished`; sin elegir =
   todos) y por planes, y las variables `{{suscripcion.*}}`. Dos acciones del
   conector de Mercado Pago: **Crear suscripción** (`create_subscription_link`,
   deja `{{suscripcion.link}}`) y **Pausar, reanudar, cancelar o cambiar el
   valor** (`manage_subscription`). Su «Probar ahora» NO toca a ningún cliente
   real: devuelve lo que haría como **nota** («Sin enviar»), no como error —
   lo mismo pasa ahora con el link de pago de ADR-S31, que se veía en rojo.
9. **Aviso en la campana** (kind `subscription`) a quien creó la suscripción
   y a los seguidores del registro cuando falla un cobro, entra en mora,
   vence o se cancela.
10. **Pantallas**: «Suscripciones (débito automático)» en Cobros de la
    conexión (totales: ingreso mensual, al día, reintentando/en mora,
    vencidas; planes; suscriptores con filtro; cobros recientes; la URL de
    avisos para pegar en Mercado Pago) y la sección **Suscripción** en toda
    ficha (clásica, modal, página y diseñada) con Suscribir, Copiar link,
    Verificar, Pausar/Reanudar, Cambiar el valor, Cancelar y los cobros.
    Las dos consultas usan `staleTime: 0`: lo que las cambia son avisos
    externos, no la propia pantalla.
11. El asistente y el MCP ven planes, columnas y las acciones en
    `get_list_schema`; migrar una empresa lleva planes, suscripciones y cobros
    (referencia nueva; el `plan_id` dentro de una acción se re-mapea sólo si es
    número) y borrarla los limpia.

**Descartado.**
- **Planes de Mercado Pago (`preapproval_plan`)**: obligan a crear el plan
  allá y no dejan cambiar el valor por cliente; con `preapproval` suelto el
  plan es nuestro y cada suscripción puede tener su valor y su fecha.
- **Creerle al aviso**: cualquiera puede mandar un POST a la URL; se relee.
- **Guardar el estado tal cual lo dice Mercado Pago**: «authorized» no dice si
  el cliente está al día; el estado útil sale de los cobros y la gracia.
- **Una lista de cobros desde el día uno**: va en la segunda entrega, como
  lista espejo (ADR-S83) para no duplicar el modelo.

**Addendum v0.1.368 — suscribir desde un formulario y el portal.** La
segunda entrega se partió: v0.1.368 trae el formulario y el portal; la lista
de cobros, el tablero y la herramienta del asistente pasan a v0.1.369 y PayPal
a v0.1.370.

1. **«Suscribir al enviar»** (`settings.subscription`: `enabled`, `plan_ids`
   —hasta 6, en orden—, `plan_label`, `after: redirect | button`,
   `button_label`), leído con tolerancia. Sólo se ofrecen planes **activos de
   una conexión de Mercado Pago del equipo** (una privada se rechaza al
   guardar: `form_subscription_plan`; un plan pausado o de una conexión que
   pasó a privada deja de ofrecerse solo). Exige la pregunta del **correo de
   quien responde** (Mercado Pago lo pide): sin ella el formulario recibe
   respuestas sin suscribir. **Excluye «Cobrar al enviar»**
   (`formPaymentActive` da false si `formSubscriptionActive`): un formulario
   cobra una vez o suscribe.
2. **La elección la valida el servidor**: con un plan se toma solo; con
   varios, `plan_id` tiene que ser uno de los ofrecidos (error en la clave
   `__plan`, «Elige un plan.»). La suscripción se crea con
   `SubscriptionsService.createInTx` (sin usuario), tras el registro, con
   `form_id` y la vuelta `…/public/f/<token>?suscripcion=<ref>`. La página
   pregunta `GET /public/forms/:token/subscription/:ref` (`no-store`, 404 si
   la referencia no es de ese formulario) cada 4 s hasta 2 min y muestra
   activa / por autorizar (con «Volver a Mercado Pago») / cobro rechazado /
   no activa; la URL de autorizar sólo viaja mientras esté pendiente.
3. **Con confirmación por correo** la suscripción espera a la confirmación:
   `form_pending_submissions.plan_id` (migración 0103) y la página que
   confirma muestra «Suscripción: <valor> cada mes · <plan>» con el botón.
4. **Si Mercado Pago falla, la respuesta no se pierde**: el registro queda,
   la persona lee que la contactarán y se abre un Problema
   (`form-subscription:<formId>`, ADR-S44).
5. **Portal**: el bloque «Pagos» suma `show_subscriptions` (encendido por
   defecto) y `subscriptions[]` en sus datos: las suscripciones del registro
   del cliente vivas o tocadas en los últimos 60 días (hasta 5), con plan,
   valor, frecuencia, estado, próximo cobro, «pagado hasta», sus últimos 6
   cobros (el motivo sólo en los rechazados) y la URL de autorizar sólo si
   está pendiente. Nada interno viaja (id externo, referencia, conexión).
6. Migrar una empresa re-mapea `plan_ids` de los formularios (por eso los
   planes se importan ANTES que los formularios); el asistente/MCP ve
   `subscribes_on_submit` en `get_list_schema`.
7. **Bug encontrado en la prueba** (desde que el portal valida su respuesta):
   `recordSchema.created_by` exigía un id positivo, pero un registro creado
   por un formulario, una automatización o la mesa de ayuda tiene
   `created_by = 0` (el sistema) — el portal rechazaba el propio registro del
   cliente y le mostraba «Entrar a tu portal». Ahora `created_by` (y
   `comment.user_id`) aceptan 0, la misma convención que `updated_by`.

**Addendum v0.1.371 — el registro de cobros, su tablero y el asistente.**

1. **Registro de cobros** (`settings.subscription_charges` de la lista de
   suscritos: `{list_id, fields, dashboard_id}`; `subscriptionChargeLogSchema`
   en shared, leído con tolerancia): cada fila de `subscription_charges` se
   escribe como un **registro** de OTRA lista. Nueve datos con su rol
   (`record` —una relación hacia la lista de suscritos—, `amount`, `status`
   —select con pagado/rechazado/procesando/reembolsado o texto—, `date`,
   `period` —el inicio de la cuota—, `plan`, `method`, `reason`,
   `payment_id`), cada uno a una columna existente de un tipo que sirva, a
   una nueva (`'create'`) o a ninguna. «Crear» arma con el motor de
   plantillas la lista **«Cobros de suscripciones»** (vistas Todos, Por
   estado y Rechazados) y, si se pide, el tablero **«Suscripciones · <lista>»**
   (KPIs del mes, barras apiladas por mes y estado, dona, cobrado por plan y
   los últimos rechazos). El título del registro, si la lista no lo usa para
   otro dato, es «Plan · mes de año» en la zona de la empresa.
2. **NO es una lista espejo** (se había anotado así arriba). Una lista espejo
   (ADR-S83) prohíbe crear y borrar a mano y bloquea columnas: aquí el
   registro de cobros es de la empresa — puede sumar columnas propias,
   comentar, borrar un cobro mal registrado (no se vuelve a crear: la fila
   recuerda `log_record_id`) y usar la lista en automatizaciones como
   cualquier otra. La app sólo escribe las columnas elegidas.
3. **Idempotente y sin pisar**: `subscription_charges` gana `log_list_id`,
   `log_record_id` y `logged_at` (migración 0104). Se escribe lo que no tiene
   registro o cambió después de escribirse (`updated_at > logged_at`, p. ej.
   un reembolso actualiza el MISMO registro); un candado en Redis por
   suscripción evita dos registros del mismo cobro.
4. **La carga inicial no dispara automatizaciones** (al configurarlo se
   cargan los cobros existentes —en línea hasta 300, el resto en segundo
   plano— con `noAutomations`); los cobros siguientes sí, como un alta
   normal. Respeta el límite de registros del plan y el solo-lectura; si no
   se puede escribir, abre un Problema (ADR-S44) que se cierra solo.
5. **Asistente y MCP** (`SubscriptionTools`, cuatro herramientas en el mismo
   registro): `list_subscriptions` (lectura con el ACL de la persona: plan,
   valor, estado, próximo cobro, «pagado hasta», rechazos, motivo y últimos
   cobros; filtros por estado, plan y registro),
   `propose_configure_subscription_plan` (crear, cambiar o borrar un plan;
   lo maneja quien puede editar la conexión), `propose_configure_subscription_columns`
   (columnas + `charge_log` create/existing/off; `manage_fields`, y crear la
   lista exige `manage_lists`) y `propose_manage_subscription` (subscribe con
   el link en el resultado, pause, resume, cancel y change_amount; editar el
   registro; cancelar y cambiar el valor son destructivos). `get_list_schema`
   suma `subscription_plans` y `subscription_charge_log`; regla 22 del prompt.
6. Migrar una empresa re-mapea los roles de las columnas (`collections`,
   `subscriptions` y `subscription_charges` → ids de campo nuevos; bug latente:
   antes los mapas de cobros y suscripciones llegaban con los ids del origen)
   y los vínculos de cada cobro; el tablero no viaja como referencia.
7. **De paso**: la tabla de un tablero mostraba una relación como
   «1 vinculado»; ahora dice el título del vinculado (una consulta por
   columna; no en el tablero público, el portal ni la ficha).

**Addendum v0.1.373 — suscripciones con PayPal.** El mismo modelo (planes,
una suscripción viva por registro, estado derivado, cobros, columnas,
disparador, formulario, portal, registro de cobros y asistente/MCP) con la
cuenta PayPal de cada empresa (Billing v1). Las piezas puras viven en
`subscriptions/paypal-subscriptions.ts`; el servicio las usa con el cliente de
PayPal de los cobros (ADR-S31, token en memoria por credencial).

1. **Producto y plan de PayPal, creados una vez**: PayPal exige un producto y
   un plan propios antes de suscribir. Se crean la primera vez que hacen falta,
   con `PayPal-Request-Id` (`ib-product-<tenant>-<plan>` /
   `ib-plan-<tenant>-<plan>-<forma>`: un reintento no duplica) y bajo
   `FOR UPDATE` del plan, y se recuerdan en `subscription_plans.provider_refs`
   (migración 0106). El plan de PayPal sólo fija la **forma** del cobro
   (`paypalPlanKey`: unidad, frecuencia, cuotas y moneda): cambiar la
   frecuencia crea otro plan de PayPal con el mismo producto y las
   suscripciones viejas siguen con el suyo. El **valor** va en línea en cada
   suscripción (el `plan` de la suscripción), así un valor distinto por
   cliente o «Cambiar el valor» (PATCH a
   `/plan/billing_cycles/@sequence==1/pricing_scheme/fixed_price`) no exigen
   otro plan. Migrar una empresa copia `provider_refs` (son de la cuenta de la
   empresa, que viaja con su conexión).
2. **Moneda**: un plan de PayPal en pesos colombianos se rechaza
   (`plan_currency`, el mismo `collectionCurrencyError` de los links); la
   moneda por defecto es USD.
3. **Suscribir**: `custom_id` y `PayPal-Request-Id` = nuestra referencia
   `ibs_…`; `start_time` sólo a futuro (la prueba gratis es un inicio a futuro,
   no un ciclo de PayPal); `application_context` con la marca de la empresa,
   `SUBSCRIBE_NOW`, sin envío y `cancel_url` = la vuelta con `cancelado=1`. El
   link de aprobación queda en la columna, como el de Mercado Pago.
4. **El estado se relee** (nunca se le cree al aviso): `GET
   /v1/billing/subscriptions/:id?fields=plan,last_failed_payment` +
   `/transactions` (desde un día antes de crearla). Cada venta COMPLETED es un
   cobro aprobado (REFUNDED/REVERSED, reembolsado); el cobro **fallido** que
   PayPal informa aparte (`billing_info.last_failed_payment`) entra como un
   rechazado con id estable `fail-<instante>` (el mismo fallo leído dos veces
   es una fila; cada intento fallido distinto, la suya). `paypalChargeState`:
   activa con el último cobro fallido = **reintentando** (PayPal reintenta);
   **suspendida tras 3 fallos** (`payment_failure_threshold`) = autorizada con
   `failedFinal` → **en mora**, no «pausada» (nadie la pausó); suspendida sin
   fallos = pausada.
5. **Avisos** por la misma URL de los cobros: `BILLING.SUBSCRIPTION.*` y
   `PAYMENT.SALE.*` (`billing_agreement_id`; sin él, se lee la venta) van al
   servicio de suscripciones, que sólo toma el id y relee.
6. **Pausar / reanudar / cancelar** = `suspend` / `activate` / `cancel`. PayPal
   no deja cancelar una suscripción que nunca se aprobó (422): se cancela
   **aquí** (sin link) y la relectura no la revive; al reemplazar una pendiente
   la vieja se cancela igual.
7. **Lo público nombra a quien cobra**: `provider` en los planes del
   formulario, en el estado al volver y en las suscripciones del portal; la
   nota del formulario dice dónde se autoriza el plan elegido (si hay planes de
   los dos); volver de PayPal sin aprobar (`cancelado=1`) muestra «No se
   completó la suscripción» con «Volver a PayPal» (sólo con un link https), en
   la página de la app y en el formulario. Recién vuelto del proveedor el
   estado se consulta enseguida (a lo sumo cada 2 s; antes, 15 s).

**Addendum v0.1.376 — importar lo que ya está en Mercado Pago.** Una empresa
que ya cobraba con débito automático desde el panel de Mercado Pago (o desde otra
herramienta) trae esas suscripciones a la app sin volver a suscribir a nadie.
Pedido del usuario: «una tabla o sincronización de Mercado Pago para ver y
controlar las suscripciones y planes ya activos». Decisiones:

1. **No es una lista espejo.** A diferencia de WooCommerce o WordPress (ADR-S24,
   ADR-S83), la fuente de verdad del ESTADO sigue siendo la fila de
   `subscriptions` (que siempre se relee de Mercado Pago, como las propias), y
   el registro es de la empresa: le agrega columnas, notas y automatizaciones, y
   lo borra si quiere. Así una importada se comporta EXACTAMENTE como una creada
   aquí (estado derivado, cobros, columnas, pausar/reanudar/cancelar/cambiar el
   valor, disparador, portal, registro de cobros, asistente/MCP).
2. **Dos destinos**: una lista nueva «Suscriptores · Mercado Pago» (blueprint
   propio: suscriptor, correo, estado con los colores de siempre, plan, valor en
   la moneda más usada, próximo cobro, pagado hasta, cobros fallidos, link,
   suscrito desde, id en Mercado Pago y notas; vistas Todos / Por estado /
   Para revisar; `settings.subscriptions.fields` ya puesto), o **vincular por
   correo** a una lista existente (columna email o texto; normalizado; nunca a
   una lista espejo; un registro que ya tiene una suscripción viva no se toca —
   «una viva por registro»— y la importada queda sin registro). Lo que no
   encuentra su cliente se crea o queda sin registro, a elección.
3. **Mirar antes de traer**: `POST …/subscriptions/import/preview` recorre
   `/preapproval/search` (hasta 5.000, orden por fecha — SUPUESTO de la API
   documentada) y `/preapproval_plan/search`, y devuelve cuántas por estado,
   cuántas ya están, cuántas encuentran su cliente, los planes y 25 de ejemplo
   con lo que pasará con cada una (`decideImport`, puro en shared). Nada se
   crea hasta confirmar.
4. **Sin duplicados por construcción**: la fila de `subscriptions` se inserta
   PRIMERO con `onConflictDoNothing` sobre el único `(tenant, provider,
   external_id)`; sólo quien la insertó crea o vincula el registro. Así un aviso
   o la revisión periódica que llegan a la vez no crean dos registros, e importar
   otra vez no duplica. Una suscripción con `external_reference` `ibs_…` es de la
   app y nunca se importa.
5. **Carga en silencio**: `subs.sync(…, {quiet})` no dispara el disparador, no
   avisa en la campana y el registro de cobros escribe sin automatizaciones
   (igual que la carga inicial de v0.1.371). Lo que llega DESPUÉS (avisos o
   revisión) sí dispara, como una suscripción nueva cualquiera.
6. **Lo nuevo llega solo** (`config.subscription_import.auto`, apagable): un
   aviso `subscription_preapproval` o un `payment` de una suscripción
   desconocida la importa por la conexión que avisó; además, cada 5 minutos se
   revisan (candado) las conexiones cuya última búsqueda pasó hace 30 minutos.
   Una cancelada vieja (anterior a la importación) no se trae sola. Las
   referencias distinguen `ibs_imp_` (importación) de `ibs_auto_` (llegó sola,
   para contarlas). Una falla abre un Problema por conexión.
7. **Planes**: un plan de Mercado Pago se importa como plan (con
   `provider_refs.mp_plan_id`, sin duplicar); sin monto propio toma el más usado
   por sus suscripciones. Cuotas y días gratis salen de `repetitions` y
   `free_trial`.
8. Permisos: `manage_lists` para importar (más `manage_fields` y
   `create_records` al vincular), la conexión editable por quien importa, y nada
   en solo-lectura. Estado en Redis por conexión (30 días) con progreso en vivo;
   bitácora `subscriptions.import` / `subscriptions.import_auto`. Migrar una
   empresa re-mapea `list_id`/`email_field_id` (sin la lista, `auto` se apaga).
   PayPal no tiene un listado de suscripciones en su API: queda fuera.

**Addendum v0.1.380 — lo importado, legible y con su estado real.** Reporte del
usuario con su cuenta real: la lista importada traía «Cliente de Mercado Pago
#número», ningún cobro, y una suscripción «Vencida» que Mercado Pago tenía
autorizada. Tres causas: la búsqueda de `preapproval` NO trae `payer_email`
(sí `payer_first_name`/`payer_last_name` y el resumen `summarized`); la app
ignoraba el nombre; y su cuenta responde 400 a
`/authorized_payments/search?preapproval_id=` paginado, así que sin cuotas
`deriveSubscriptionStatus` tomaba «pagado hasta» = inicio → vencida.
1. **Nombre del cliente**: `payerName` sale de la suscripción, o de la
   relectura, o del último pago (`paymentPayer`). El título del registro se
   arma con `subscriberTitle` (nombre → correo → id), y `refreshKnown` completa
   lo ya importado. Sólo reemplaza un título provisorio
   (`isProvisionalSubscriberTitle`): lo que la persona escribió no se toca.
2. **Cuotas**: se pide paginado y, si Mercado Pago lo rechaza, sin paginar. La
   última lectura (ok o el motivo) queda en Redis
   `subs:mp:invoices:<tenant>:<conn>` (14 días) y Cobros la muestra
   (`overview.invoice_read`).
3. **Estado sin cuotas**: con el `summarized` de Mercado Pago (cuántos cobros
   salieron y cuándo fue el último) se registra el último cobro como uno
   sintético, `mp-resumen-AAAA-MM-DD`, con medio «Según el resumen de Mercado
   Pago». `charges_paid` = el mayor entre lo contado y el resumen. Cuando llega
   el cobro real (por aviso o por la lectura de cuotas) con ±3 días, el
   sintético se RENOMBRA en su lugar: no hay duplicado y su registro en
   «Cobros de suscripciones» se actualiza.
4. **Las que nunca se autorizaron** (`pending`, checkouts abandonados) quedan
   fuera por defecto (`include_pending`, con su conteo en la vista previa).
   Si una se autoriza después, llega sola.
5. La lista nueva trae la vista «Por cliente» (agrupada por el suscriptor).
   Una suscripción sigue siendo un registro: un cliente con varias queda junto
   en esa vista.
6. La migración 0107 limpia `last_checked_at` de las suscripciones de Mercado
   Pago: la revisión de 5 minutos las relee todas tras actualizar.

**Addendum v0.1.383 — Las columnas que escribe una sincronización de cobros no
se editan a mano.** Pedido del usuario: «revisa cuáles no se deben tocar y
bloquéalas… las columnas adicionales que yo cree aquí en la app sólo queden en
la app». Cambiar a mano el estado o el valor de una suscripción no cambia nada
en Mercado Pago: la columna queda mintiendo, a veces para siempre (sólo se
reescribe cuando el dato cambia). Cambiarle el tipo u opciones a la columna
hacía fallar en silencio cada escritura (el valor no valida y se salta).
1. **Regla única y pura** `managedFieldLocks(list.settings)` (shared,
   `managed-fields.ts`): SLA de la mesa de ayuda, `settings.collections.fields`,
   `settings.subscriptions.fields`, `settings.subscription_import_fields` (lo
   que trae la importación; borrable) y la **marca** de la lista del registro de
   cobros. Cada candado lleva su motivo y dónde se libera la columna. La usa el
   servidor (rechaza) y la interfaz (candado en celda, ficha, kanban, encabezado
   y administrador de campos; lápiz verde en las columnas propias de una lista
   de cobros: «nunca se envía a Mercado Pago ni a PayPal»).
2. **La marca del registro de cobros** vive en la lista DESTINO,
   `settings.subscription_charge_log_of = {list_id, record_field_id, field_ids}`
   (claves que el re-mapeo de migrar empresa traduce solas), la mantiene
   `SubscriptionChargeLogService` al configurar o apagar, la migración 0108 la
   rellena para lo existente, la papelera la limpia al purgar la lista de
   suscriptores y no viaja en plantillas ni al duplicar.
3. **Todos los caminos de edición**: editar (403 `managed_field_locked`; el
   mismo valor pasa, así un formulario que reenvía todo no falla), crear (se
   descarta, también los valores por defecto y los obligatorios de esas
   columnas), edición masiva, pegar/rellenar en la tabla, importar y
   actualizar desde archivo, automatizaciones («Actualizar campo», guardar un
   PDF o el enlace de una reunión), recurrencias (no se rueda esa fecha), el
   portal del cliente (nunca editable aunque el diseño lo marque) y los
   formularios (no se ofrecen como pregunta; una pregunta vieja lleva candado).
   Los escritores de la sincronización van por `recordsRepo.updateData` o
   `RecordsService.create(..., { sync: true })` y no pasan por los candados.
4. **La columna misma**: se renombra, pero no cambia de tipo, no pasa a
   obligatoria ni a «sin repetidos», no pierde valores de opción y no se borra
   salvo que sea borrable (`managed_field_locked` con `free_hint`).
5. **Borrar**: un registro (o su padre) o una lista con una suscripción viva
   (no cancelada ni terminada) responde 409 `subscription_live`: borrarlo no
   la cancela y el cliente seguiría pagando sin que la app lo vea.
6. **Las columnas propias nunca viajan**: no hay escritura de la app hacia
   Mercado Pago ni PayPal fuera de las acciones explícitas (crear un link o una
   suscripción con el concepto, el monto y el correo elegidos; pausar,
   reanudar, cambiar el valor o cancelar desde la ficha).


### ADR-S97 — Medir conversiones de formularios y agendas insertados (v0.1.374)

**Contexto.** Pregunta del usuario: «cuando en el sitio web del cliente se
hagan campañas como las de Google Ads, ¿cómo se miden las conversiones de
llenadas de formulario o agendamientos? ¿Hay forma de colocar el código de
seguimiento de la campaña? ¿Y de llevar a una página de gracias?». El
formulario y la agenda viven en un **marco de otro dominio** dentro del sitio
de la empresa: la etiqueta de Google Ads del sitio no ve lo que pasa adentro,
y Google atribuye la conversión en la página donde aterrizó el anuncio (la del
sitio), no en la del marco. Las alternativas de los competidores son pegar el
código de seguimiento DENTRO del formulario (Typeform, Jotform) o mandar el
evento al sitio por `postMessage` (Calendly, HubSpot). Pegar JavaScript ajeno
en nuestras páginas públicas no es aceptable: viven en el origen de la app
(misma sesión del equipo si alguien la tiene abierta) y su CSP es estricta a
propósito (ADR-S95).

**Decisión.**

1. **El evento sale en el sitio, no en el marco.** Al enviar o agendar, la
   página pública manda `imb-conversion` al sitio; el `embed.js` (el mismo
   script de inserción de siempre, sólo atiende mensajes de SUS marcos y de su
   origen) lo convierte en un evento del sitio: `dataLayer.push` con
   `event: imagina_form_submit | imagina_booking`, `transaction_id`, `value`,
   `currency` y el detalle en `imagina` (para Google Tag Manager, sin
   configurar nada); `gtag('event','conversion',{send_to,…})` con la etiqueta
   de Google Ads que pega la empresa (sólo el `AW-…/…` reconocido por una
   expresión; nunca código); `fbq('track','Lead'|'Schedule',…,{eventID})` y un
   `CustomEvent` del navegador. Un envío dispara una sola vez (por su id).
2. **Un id por envío** (`submission_id`, 12 caracteres base64url) que viaja
   como `transaction_id` y `eventID`: Google y Meta lo usan para no contar dos
   veces. Lo genera el servidor.
3. **Valor de la conversión** elegible: ninguno, fijo, lo que se cobra al
   enviar, el resultado de un cálculo del formulario o, en la agenda, el precio
   del servicio. Lo calcula el servidor.
4. **Conversiones mejoradas** opcionales y apagadas por defecto (son datos
   personales): el correo (en minúsculas) y el teléfono (E.164) de quien
   respondió viajan a `gtag('set','user_data')` y al `dataLayer`; Google los
   cifra.
5. **De dónde vino cada registro** (`settings.attribution`, mismo esquema en
   formularios y agendas): `utm_*`, `gclid`/`gbraid`/`wbraid`, `fbclid`,
   `msclkid`, `ttclid`, la página donde se llenó y el sitio de donde llegó, en
   columnas de texto o enlace elegidas (o creadas) por la empresa. El
   `embed.js` guarda en la sesión de la pestaña los datos de la **primera**
   página de la visita (un clic nuevo de un anuncio los reemplaza; respaldo con
   las cookies `_gcl_aw` y `_fbc`) y se los pasa al marco **por mensaje**
   (`imb-hello` → `imb-context`), nunca en la dirección del marco: cada clic
   trae un id distinto y eso rompería la caché de ADR-S95. El servidor los
   limpia (claves conocidas, topes, forma de los ids, sólo http(s)) y nunca
   escribe en una columna que el formulario pregunta o que otra cosa escribe;
   un dato raro se descarta sin hacer fallar el envío. Las claves terminan en
   `_field_id`, así migrar una empresa las re-mapea solas.
6. **Página de gracias con variables** (formularios, pantallas finales y
   ahora también la agenda): sólo `https`, las variables sólo después del
   dominio (`REDIRECT_URL_RE`), cada valor codificado y, si el resultado no es
   del MISMO sitio, la dirección sin variables. El **correo y el teléfono
   nunca se resuelven** (Google Analytics prohíbe datos personales en las
   direcciones). Con `redirect_delay` se ve el agradecimiento unos segundos.
   Insertado, la página entera va a la de gracias después de que las
   etiquetas terminaron (o a los 1,6 s); si el sitio no contesta en 500 ms
   (script viejo), el marco usa la redirección de antes.
7. **Lo que NO se hace**: pegar código de seguimiento arbitrario, Google Tag
   Manager o píxeles dentro de nuestras páginas. Para el enlace directo (sin
   sitio) queda propuesto un píxel por ID (Google Ads / Meta) aislado en la
   página pública (v0.1.375, pendiente de aprobación).

**Consecuencias.** Funciona con cualquiera de las formas de inserción
(página, ventana, panel lateral, botón flotante) y con una CSP estricta del
sitio. La empresa necesita el script de inserción en su sitio (y conviene en
todas las páginas, para no perder la campaña al navegar). El nombre del evento
lleva el de la plataforma porque cambiarlo después rompería la configuración
de Tag Manager de las empresas.

---

**Addendum v0.1.375 — Las etiquetas en el ENLACE DIRECTO.** Aprobado por el
usuario («Sí, haz la v0.1.375»). El punto 7 dejaba afuera el caso en que el
anuncio lleva directo al enlace del formulario o de la agenda: ahí no hay
sitio que reciba el evento. Ahora, con **Cargar mis etiquetas en el enlace
directo** (`conversion.direct_tags`, apagado por defecto), la página pública
carga por **ID** las etiquetas OFICIALES: Google Ads (el `AW-…` sale de la
etiqueta de conversión ya pegada), Google Analytics (`google_tag_id`, `G-…`) y
el píxel de Meta (`meta_pixel_id`, 8-20 dígitos). Pegar el fragmento entero se
acepta: el panel saca el ID con una expresión y nunca se guarda código.
Google Tag Manager sigue afuera (corre código arbitrario).

Como la página pública vive en el mismo origen que la app, los scripts de
Google y Meta quedan **encerrados**:
- la CSP de esa página deja hablar sólo con la ruta pública del API
  (`connect-src` y `form-action` con `https://<host>/api/v1/public/`, nunca
  `'self'`), más los dominios de Google y Meta de sus guías de CSP: un script
  de afuera no puede leer datos con la sesión de alguien del equipo que abra el
  enlace;
- `frame-src` sin `'self'` (no puede cargar la app en un marco),
  `worker-src 'none'` (no registra service workers) y
  `Cross-Origin-Opener-Policy: same-origin` (si abre la app en otra ventana,
  quedan en grupos de ventanas distintos y no la toca);
- `gtag('config', …, { cookie_path: '/api/v1/public/' })`: las cookies de
  Google no viajan con las llamadas de la app;
- antes de cargarlas, la dirección se limpia (`trackingSafeUrl`: sólo los
  parámetros de campaña, nunca respuestas precargadas, el código de edición ni
  datos personales) y es la única que ven las etiquetas;
- el código propio (`window.imbPixels`, `forms/direct-tags.ts`) va en línea y
  se autoriza por su `sha256`, como el cliente (ADR-S95), y espera a que la
  página se pinte.

Sólo arrancan en la página principal del enlace directo: nunca insertada en
un sitio (ahí manda el sitio, como siempre), en la vista previa del
constructor, en el enlace para actualizar un registro ni en la página de la
cita. Al enviar o agendar se dispara la conversión de Google Ads con el mismo
`transaction_id`, `generate_lead` en Analytics y `Lead`/`Schedule` en Meta con
el mismo `eventID`; la página de gracias espera a las etiquetas (máximo 1,6 s).
Un **aviso de cookies** opcional y encendido por defecto (`cookie_notice`)
sale al pie. La caché pública (ADR-S95) no cambia: la página sigue siendo la
misma para todos.

Verificado en un navegador real con scripts falsos de Google y Meta servidos en
sus dominios que intentan escapar: el `fetch` a la API privada, el marco de la
app, el service worker y `window.open` quedan bloqueados.

**Addendum v0.1.386 — Origen y etiquetas del formulario.** Pedido de un
cliente del usuario: «al llenar el formulario debería agregar la url desde
donde se envió… también que tenga el nombre del formulario o una etiqueta para
saber de qué formulario llegó, porque una lista puede tener varios
formularios, y poder crear automatizaciones si la url contiene un slug». La
página ya existía en el punto 5, pero escondida en «Medir conversiones»,
detrás de un interruptor, sin la consulta de la dirección y vacía en el enlace
directo y en un marco sin el script. Ahora:

1. **Sección propia «Origen y etiquetas»** en los Ajustes del formulario
   (`FormOriginSettings`); la agenda la tiene en «Medir conversiones → De
   dónde llegó cada cita». El interruptor `attribution.enabled` se deriva de
   que haya alguna columna elegida.
2. **La página se guarda limpia y siempre** (`cleanPageUrl`, shared): sin el
   ancla ni los parámetros de seguimiento (`utm_*`, `gclid`, `fbclid`, `_gl`…),
   con el resto de la consulta (`?producto=taza`), sólo http(s), 1000
   caracteres. La página pública la manda en todo envío (salvo el enlace para
   actualizar un registro): con el script, la del sitio que pasa `embed.js`;
   sin el script, el `document.referrer` del marco (el código de inserción
   lleva `referrerpolicy="no-referrer-when-downgrade"`); por el enlace
   directo, la dirección del formulario.
3. **`settings.record_values`** (`formRecordValuesSchema`, tolerante):
   `form_name_field_id` (columna de texto) con el nombre interno o el título
   (`form_name_source`), y `fixed` (hasta 20 `{field_id, value}` de tipos
   `FORM_FIXED_VALUE_TYPES`). Se limpia al guardar (`cleanFormRecordValues`):
   no puede caer en una columna que el formulario pregunta (salvo varias
   opciones, que se SUMAN) ni en una que escriben los cálculos o el origen
   (el origen se limpia primero y gana el choque). Al enviar,
   `applyFormRecordValues` aplica: lo respondido gana, cada valor se revalida
   con `validateFieldValue` y uno que el campo ya no acepta (opción borrada) se
   descarta sin fallar.
4. **El origen viaja a las automatizaciones aunque no se guarde**: el evento
   `form_submitted` lleva `form.origin` (también tras la confirmación por
   correo: `form_pending_submissions.origin`, migración 0109). El disparador
   acepta `page_contains` / `page_excludes` (términos por coma, sin
   mayúsculas ni tildes, `pageMatchesAny`) y hay variables
   `{{formulario.nombre|titulo|pagina|llego_desde|utm_*}}`.
5. Migrar una empresa re-mapea las personas y los equipos de los valores fijos
   (`remapFormConfig`); el asistente/MCP ve `record_values` en
   `get_list_schema`.

**Addendum v0.1.388 — Una etiqueta distinta por página y duplicar
formularios.** Pregunta del usuario: «se coloca el código de conversión pero
eso mediría todos los formularios; si un cliente quiere medir sólo una
landing, ¿un formulario para esa landing o redirigir a una página de gracias
con la etiqueta?». La etiqueta del punto 3 es del FORMULARIO, así que se
dispara en todas las páginas donde está insertado. Se recomendó (y el usuario
aprobó: «hazlas las dos») filtrar por página en vez de duplicar o de medir con
la página de gracias (se cuenta de más con recargas o visitas directas, se
pierde si la persona cierra antes, y es por formulario: no distingue
páginas). Ahora:

1. **Reglas por página** en `conversion.page_rules` (hasta 20,
   `conversionPageRuleSchema`, lectura tolerante por regla): `{id, name,
   page_contains, google_ads|null, meta_event}`. Gana la primera cuya lista de
   palabras aparece en la página ya limpia (`conversionTargetFor`, shared,
   el mismo `cleanPageUrl` + `pageMatchesAny` de las automatizaciones); una
   regla sin palabras nunca coincide. Si ninguna coincide, valen `google_ads`
   y `meta_event` de siempre, que pasan a ser «en las demás páginas» (vacíos =
   no se mide ahí). En el **enlace directo** (`isOwnPublicPage`:
   `/api/v1/public/f|b/…`) no hay reglas: vale lo de las demás páginas (y las
   etiquetas por ID del addendum v0.1.375 siguen cargando esa).
2. **Lo decide el servidor** al recibir el envío o la reserva, con la página
   que ya llega para el origen: `ConversionResult` gana `google_ads`,
   `meta_event` y `rule`, y la página pública (formulario y agenda) usa eso
   en vez de lo del `meta` cacheable (una página vieja sin esos campos sigue
   usando el `meta`). Así la caché pública de ADR-S95 no cambia.
3. El `dataLayer` suma `conversion_rule` (el nombre de la regla, o null) y el
   evento del navegador `detail.rule`, para quien filtra en Tag Manager.
4. Editor compartido por formularios y agendas (`ConversionPageRules`): una
   tarjeta por regla con nombre, «Si la página contiene», la etiqueta (se
   reconoce aunque se pegue el fragmento), el píxel de Meta, subir/bajar y
   quitar, aviso si la etiqueta es de otra cuenta de Google Ads, y **«Probar
   con una página»**, que corre la misma función que el servidor.
5. **Duplicar un formulario** (`POST /lists/:l/forms/:id/duplicate`,
   `manage_forms`, bitácora `form.duplicate`): la copia trae toda la
   configuración (pasa por `sanitizeConfig` y las mismas validaciones de
   guardar; el CSS propio del original se conserva aunque quien duplica no sea
   admin), nace sin publicar, con token nuevo y sin respuestas ni
   estadísticas; el nombre sale de `duplicateFormName` («X (copia)», «(copia
   2)»…, sin apilar sufijos). Botón en la lista de formularios; la copia se
   abre en el constructor.

**Addendum v0.1.498 — más plataformas de anuncios.** Pregunta del usuario
(¿cómo se mide en otras plataformas? «OpenAI sacó su propio píxel»). Ya
servía cualquier plataforma por Tag Manager (el evento del `dataLayer`) o el
evento del navegador; se suman como casillas directas, con la etiqueta que el
sitio ya tiene: **ChatGPT Ads** (`oaiq('measure', 'lead_created' |
'appointment_scheduled', {type:'customer_action', amount, currency},
{event_id})`, el valor en la unidad menor de la moneda), **TikTok**
(`ttq.track('SubmitForm' | 'Schedule' | 'Contact', {value, currency},
{event_id})`), **Microsoft Ads** (`uetq.push('event', 'submit_lead_form' |
'book_appointment' | 'contact', {revenue_value, currency})`, para una
conversión de «evento personalizado») y **LinkedIn**
(`lintrk('track', {conversion_id, event_id})`, con el número de la
conversión de Campaign Manager). Nombres tomados de la documentación de cada
plataforma. `conversionSettingsSchema` suma `openai_event`, `tiktok_event`,
`microsoft_event` y `linkedin_conversion_id`; `conversionPlatformsOf` arma lo
que viaja en `PublicConversion`, `ConversionResult`, el evento del sitio y
el widget (sus clics usan los eventos de contacto). No van por regla de
página ni en el enlace directo (ahí no está la etiqueta del sitio).


### ADR-S98 — Automatizaciones a escala: turnos por empresa, la red fuera de la transacción y menos trabajo por cambio (v0.1.392)

**Contexto.** Pedido del usuario: «muchas empresas tendrán conectados sus
WhatsApp, correos u otras integraciones; quiero que la app procese con alto
rendimiento miles de usuarios corriendo automatizaciones en varias listas,
teniendo presente que casi siempre habrá automatizaciones corriendo».
Se midió antes de tocar nada (API local, `pg_stat_database`, `/proc`, perfil de
CPU con el inspector de Node):

- **Una sola fila para todos**: la cola de BullMQ atendía por orden de llegada.
  Una empresa que edita 2.000 registros de golpe dejaba a otra esperando
  **16,5 s** para que corriera UNA automatización.
- **La red dentro de la transacción**: webhooks, correos, WhatsApp, SMS,
  conectores y reuniones se esperaban con la transacción abierta y una
  conexión de la base tomada (`idle in transaction`). Diez webhooks lentos
  vaciaban el pool de 20 que comparten la API y los workers.
- **Costo por cambio de un registro**: 8 transacciones aunque la lista no
  tuviera ni una automatización (lista y campos se resolvían en dos
  transacciones por separado, y avisos, recurrencias y esperas consultaban
  aunque no hubiera nada que hacer); el ~5 % de la CPU de cada pedido era
  drizzle armando ~95 constructores de consultas relacionales por transacción
  que la app nunca usa.
- **Vencimientos**: cada automatización «por fecha» recorría TODOS los registros
  de su lista cada 5 minutos, y todas a la vez (el mismo minuto del cron).
- **Realtime**: un evento por registro escrito (una edición masiva de 2.000
  mandaba 2.000 a cada pestaña) y la revalidación de los sockets hacía 2
  consultas por socket cada minuto.

**Decisión.**

1. **Turnos por empresa en la cola** (`AutomationDispatcher.addFair`): cada
   tarea de una empresa entra con prioridad = cuántas tareas de ESA empresa
   hay pendientes (contador `autoq:n:{tenant}` en Redis, INCR + EXPIRE en
   MULTI). BullMQ atiende la prioridad más baja primero y, dentro de la misma,
   por llegada: la primera tarea de cada empresa sale antes que la segunda de
   cualquiera. El worker libera el turno al terminar o fallar (Lua que nunca
   deja el contador negativo); vence solo a la hora sin movimiento. Relojes y
   horarios van sin prioridad (BullMQ los atiende antes). Sin Redis, sin
   prioridad (igual que antes).
2. **La red se espera fuera de la transacción** (`AfterCommit` en el motor):
   la acción prepara todo dentro de su transacción (resolver variables,
   armar el correo y los adjuntos, decidir a quién) y devuelve una función
   que hace la llamada externa después del commit; lo que hay que escribir
   con la respuesta (estado del WhatsApp o del SMS, el enlace y el id de la
   reunión, el registro del envío) va en una transacción NUEVA y corta. Aplica
   a webhooks, conectores, acciones con nombre, `send_email`, suscripciones,
   WhatsApp, SMS y reuniones. Un error de red queda como paso fallido con su
   motivo. Única excepción: un correo que adjunta un PDF que EMITE un número de
   documento en ese paso se manda dentro de la transacción, como antes, para
   que si no sale el número y el PDF congelado se deshagan (v0.1.290). `AUTOMATIONS_CONCURRENCY` (default 10, antes fijo en 5) dice cuántas
   corren a la vez; cada una toma como mucho una conexión mientras escribe.
3. **Menos trabajo por cambio**: lista y campos en una transacción
   (`RecordsService.listAndFields`; `update` los resuelve dentro de la suya);
   drizzle sin `{ schema }` (`db.query` queda vacío: nadie lo usa); el caché de
   disparadores guarda qué campos esperan las automatizaciones «al actualizar»
   (`watch`, por clave `f{id}`) y una edición que no toca ninguno no se encola
   (si alguna reacciona a cualquier cambio o espera un campo que no existe,
   se encola siempre: el motor decide); las recurrencias recuerdan en Redis si
   la empresa tiene alguna «al cambiar el estado» (bandera versionada que se
   sube al guardar o borrar una); las esperas «hasta una fecha» sólo miran el
   cambio si tocó un campo de fecha; los avisos calculan el nombre de quien
   hizo el cambio sólo si hay a quién avisar. Los campos invalidan el caché de
   disparadores al crearse, renombrarse o borrarse.
4. **Vencimientos por ventana**: cada corrida mira sólo los registros que
   pueden haber cambiado de estado desde la última corrida que terminó bien
   (fecha que cruzó el umbral, registro editado o una corrida fallida para
   reintentar), con una revisión completa cada 6 horas o cuando cambian la
   automatización o la zona horaria de la empresa. El punto de partida vive en
   Redis (`due:scan:{id}`, 2 días) y sólo avanza si la corrida terminó. Cada
   automatización tiene su minuto (`dueScanPattern`: `{id % 5}-59/5`), así no
   arrancan todas juntas. Índices nuevos en `automation_runs` (BRIN por fecha,
   parcial de fallidas y de las que siguen corriendo; migración 0111).
5. **Realtime**: los avisos de registros por lista salen como mucho uno por
   segundo (el primero al instante y uno al final que junta el resto); la
   revalidación de sockets va en tandas de 500 con dos consultas por tanda.

**Medido después** (mismas pruebas):

| Por cada cambio de un registro | Antes | Después |
| --- | --- | --- |
| Lista sin automatizaciones | 8,1 tx · 128/s | 3,1 tx · 174/s |
| Con una automatización que no coincide | 9,2 tx · 105/s | 3,2 tx · 184/s |
| Con una que corre | 23,2 tx · 47 corridas/s | 13,2 tx · 71/s |
| Con diez que corren | 59,3 tx · 225 corridas/s | 49,2 tx · 285/s |

Empresa B con una automatización detrás de 2.000 ediciones de A: **16,5 s →
0,1 s**, y A además termina antes (30,7 → 22,3 s). Un webhook o un correo que
tarda 1,2 s ya no deja ninguna conexión «ociosa en transacción» (la versión
anterior falla esas pruebas).

**Consecuencias.** Una empresa grande ya no frena a las demás y una
integración lenta ya no agota la base. El orden entre las tareas de UNA misma
empresa sigue siendo el de llegada. Queda para v0.1.393 lo que crece con la
cantidad de empresas fuera del motor: la lectura de buzones, los recordatorios
de citas y de avisos, el resumen diario, las recurrencias, la revisión de
suscripciones y calendarios, el envío de SMS y la retención de tablas que
crecen sin tope.


**Addendum v0.1.393 — Integraciones y tareas periódicas a escala.** La segunda
mitad del pedido: lo que corre solo cada pocos minutos y crece con la cantidad
de empresas. Se revisó cada barrido periódico; lo que entró, con su prueba (y
la versión anterior falla la de cada bug):

1. **Recordatorios de citas — bug real**: el barrido traía las primeras 200
   citas vivas de las próximas dos semanas de TODAS las empresas y recién
   después descartaba las ya avisadas. Con más de 200 citas en la ventana, las
   primeras (ya avisadas) tapaban a las demás y el «24 horas antes» salía
   tarde o no salía. Ahora el filtro va en la consulta (una fila por
   recordatorio de cada página con citas en la ventana, `VALUES` + `JOIN`):
   sólo vuelven citas con un recordatorio vencido y no enviado, por tandas de
   200 y hasta 10 por minuto.
2. **Recordatorios de avisos**: el filtro de empresas archivadas iba FUERA del
   `LIMIT 200 … FOR UPDATE SKIP LOCKED`; sus recordatorios vencidos nunca se
   marcaban y ocupaban la cabeza de la fila para siempre. Ahora va adentro, y
   también por tandas.
3. **Resumen diario**: abría una transacción por cada empresa no archivada
   cada hora para encontrar a las pocas personas con el resumen encendido;
   ahora es UNA consulta sobre todas las empresas.
4. **Suscripciones**: las de empresas cuyo plan no incluye el módulo se
   salteaban DESPUÉS del `LIMIT` sin tocar `last_checked_at` y tapaban al
   resto; ahora se filtran en la consulta (`planIncludesSql`). Además 400 por
   revisión, 8 a la vez, con tope de 3 minutos (antes 100 en fila).
5. **Recurrencias**: una que llegó a su «repetir hasta» se volvía a tomar cada
   5 minutos para siempre (con candado sobre el registro); ahora se anota con
   qué fecha se detuvo (`recurrences.stopped_value`, migración 0112) y el
   barrido la saltea mientras la fecha no cambie (cambiar la fecha o volver a
   configurarla la habilita). Por tandas con keyset, tope de 4 minutos y un
   barrido a la vez (candado en Redis).
6. **Buzones de la mesa de ayuda**: cada lectura abre una conexión IMAP nueva;
   un buzón sin correos en 10 lecturas pasa a cada 2 minutos y en 30 a cada 3
   (`pollDelayMs`, `state.quiet_runs`), el primer correo lo vuelve a cada
   minuto. Concurrencia `HELPDESK_POLL_CONCURRENCY` (default 8, antes 3
   fijos) y el tick marca los buzones en una sentencia.
7. **SMS por turnos**: la cola tomaba 40 por orden de llegada; un envío masivo
   de una empresa (al ritmo de su proveedor) hacía esperar a todas. Ahora cada
   tanda toma como mucho 5 por empresa y conexión (`row_number()`).
8. **Calendarios**: la vuelta de Google/Outlook iba de a un calendario; ahora
   6 a la vez.
9. **Proveedores de cobro de la plataforma**: `fetch` sin tope de tiempo;
   ahora `timedFetch` (20 s).
10. **Redis**: `KEYS` (caché de lo ocupado de la agenda) y `SCAN` por patrón
    (perfiles de sugerencias) recorrían TODAS las claves de la plataforma; ahora
    claves con versión que se sube para «olvidar». Los contadores con
    vencimiento (frenos de intentos, cupos) pasan a un `INCR`+`EXPIRE` atómico
    en Lua (`incrWithTtl`): antes, un corte entre las dos órdenes dejaba un
    freno trabado para siempre.
11. **Retención** (`RetentionService`, cada hora, un nodo, por tandas, con
    índices BRIN): avisos leídos de más de 90 días y cualquiera de más de 180,
    recordatorios disparados o hechos de más de 180, Problemas resueltos hace
    más de 90, corridas de agentes terminadas de más de 90, SMS terminados de
    más de 180 y el historial de ediciones masivas pasado su plazo. **No** se
    borran la actividad de los registros (es la historia de los datos del
    cliente) ni la bitácora (seguridad).
12. **Sincronizaciones de tienda y sitio**: los avisos en tiempo real y los
    cambios que viajan desde la app compartían los 2 lugares del worker con las
    corridas largas; ahora tienen su propia cola (`store-sync-live`,
    `site-sync-live`, 4 a la vez). Las escrituras siguen serializadas por el
    `pg_advisory_xact_lock` de cada sincronización.
13. **Arranque**: los horarios de automatizaciones y de envíos de tableros se
    re-registran 16 a la vez, y uno que falla ya no deja sin registrar a los
    que venían después.

---

**Versión del documento:** 1.189.0 (Módulos que usa la empresa — ADR-S134)

**Addendum v0.1.433 — lo programado no se pierde en un reinicio o una
caída.** Revisado a pedido del usuario («mientras esté caída, ¿qué pasa con
las automatizaciones programadas?»):
- **Horarios de BullMQ**: `upsertJobScheduler` con un `pattern` BORRA la
  vuelta atrasada y la reemplaza por la próxima del cron, así que cada
  reinicio que cruzaba la hora de un horario se lo comía (resumen diario,
  automatizaciones programadas, envíos de tableros, papelera, recurrencias).
  `upsertSchedulerIfChanged` (`redis/queue-runtime.ts`) sólo escribe si el
  horario cambió (patrón, intervalo, zona, nombre, datos) o si no quedó una
  vuelta pendiente (`repeat:<id>:<next>` en delayed/waiting/active); lo usan
  `registerScheduler`, `AutomationScheduler.sync` (ya no borra y re-crea:
  sólo quita el del otro tipo de disparador) y
  `DashboardSubscriptionScheduler.sync`. La vuelta atrasada corre UNA vez al
  volver (BullMQ guarda una sola); las intermedias no se repiten.
- **Resumen diario**: se manda a la hora elegida o en las 6 siguientes del
  mismo día si esa vuelta no corrió (`digestHourDue`); la marca por día evita
  repetirlo.
- **Recurrencias programadas**: la guarda de idempotencia `lastFiredAt >
  fecha` (del plugin) trababa la serie PARA SIEMPRE con dos o más fechas
  atrasadas. En las programadas cada barrido corre UNA fecha atrasada hasta
  ponerse al día, y con más de 12 (`RECURRENCE_CATCHUP_MAX`) salta a la
  primera que todavía no llegó; una fecha que no avanza se detiene. La guarda
  vieja queda sólo para el disparo por cambio de estado.
- **Links de pago**: `expireDue` le pregunta al proveedor antes de vencer
  (`refreshLink`); si no responde, se reintenta y pasado un día se vence igual.
- **Avisos de Whats**: la revisión horaria hace un GET del aviso (Whats lo
  apaga tras varios fallos de entrega) y lo vuelve a registrar si está
  apagado o no existe.
- **Redis**: la vigilancia de la plataforma (`checkRedis`, cada 15 min) avisa
  por correo si Redis no guarda en disco (sin AOF ni fotos) o si puede borrar
  datos al llenarse (`maxmemory` con una regla distinta de `noeviction`).

**Addendum v0.1.434 (ADR-S11) — ritmo de envío por servidor SMTP.** Con
avisos simultáneos a dos superadmins, el SMTP de plataforma del usuario
contestó «452 4.4.5 Messages per second limit exceeded (2/2)»: la cola
mandaba hasta 5 correos a la vez y los envíos directos (automatizaciones,
enlaces del portal) más. Cada envío por SMTP ahora reserva su TURNO en Redis
(`MailPacer`, Lua atómico, clave = hash de servidor + puerto + usuario, así lo
respetan todos los procesos y la empresa que usa la misma cuenta que la
plataforma comparte el límite), separado del anterior por
`1000 / correos por segundo`. El límite se configura en
`smtpConfigSchema.max_per_second` (Plataforma → Correo y Ajustes → Correo de
la empresa; `SMTP_MAX_PER_SECOND` para el SMTP del `.env`); vacío = 1 por
segundo. Un rechazo PASAJERO (un 4xx: límite, «intenta más tarde») se
reintenta en el lugar dos veces (2 s y 5 s) y corre el turno de todos; los
permanentes (5xx) y los de conexión no se reintentan ahí. La cola sube a 5
intentos con espera de 5 s exponencial, y un intento que se va a repetir queda
en Diagnóstico como «Se reintenta» (`retrying`), no «Falló». Las cuentas de
Google/Microsoft (ADR-S29) tienen su propio manejo de límites y no se
espacian.

### ADR-S99 — Widget de contacto para el sitio de la empresa (v0.1.394)

**Contexto.** Pedido del usuario: «botones de contacto como los de WhatsApp o
contactar ahora, o un formulario que se abre como un chat flotante lateral…
que se le pidan datos (nombre y celular), quede el registro en la lista y con
eso enviar un mensaje con la integración de WhatsApp». Hasta acá un formulario
o la agenda se insertaban de a uno (ADR-S95: en la página, ventana, panel o
botón flotante); no había un botón con VARIAS formas de contacto ni forma de
pedir los datos antes de abrir WhatsApp. Se aprobó en tres entregas (v0.1.394
el widget; v0.1.395 piel de chat, asesores, horario y receta de respuesta;
v0.1.396 saludo, reglas por página y estadísticas). No se hace un chat en vivo
dentro de la app: la conversación vive en WhatsApp (ADR-S69).

**Decisión.**

1. **Objeto de la EMPRESA** (no de una lista): tabla `contact_widgets`
   (migración 0113, RLS) con nombre, token opaco, publicado y `config` jsonb
   (`contactWidgetConfigSchema` en shared, leído con tolerancia: un botón roto
   se descarta). Hasta 8 botones: WhatsApp, formulario, agenda, llamar, correo,
   enlace. Lo arma quien arma formularios (`manage_forms`, módulo `forms` del
   plan), en **Ajustes → Widget de contacto**, con la vista previa REAL al lado
   (la página del widget en `/public/w/preview` recibe el diseño por
   `postMessage`; la MISMA función `buildPublicWidgetButton` arma la vista
   previa y la página pública).
2. **Un solo `<script>`**: el mismo `embed.js` de ADR-S95 reconoce
   `data-imagina-widget` y crea, después del `load` del sitio, UN marco fijo en
   la esquina que mide lo justo (`imb-w-size`: cerrado, el botón; abierto, el
   panel; en el celular pantalla completa o una barra a lo ancho). El sitio no
   recibe estilos ni scripts ajenos (todo en el marco) y funciona con una CSP
   estricta. La página del widget es cacheable como la de un formulario
   (ADR-S95: `PublicCache`, precomprimida, CSP por hash del cliente en línea,
   `frame-ancestors` por los sitios elegidos).
3. **El número de WhatsApp nunca viaja a la página**: el botón apunta a
   `/public/w/:token/go/:button?u=&t=`, que redirige (302, `no-store`,
   `Referrer-Policy: no-referrer`) a `wa.me` con el mensaje armado
   (`{{pagina}}`, `{{url}}`).
4. **«WhatsApp con datos primero»**: el botón abre un formulario en el panel
   (`capture_form_id`); el envío lleva `widget {token, button, page_title}` y,
   si el widget es de la MISMA empresa, está publicado y ese botón apunta a ese
   formulario, la respuesta devuelve `whatsapp {url}` con el mensaje armado con
   las respuestas (por slug; correo y teléfono incluidos aquí: los escribió la
   persona para esto). El registro se crea como cualquier envío (automatizaciones
   incluidas). Si el formulario se despublica, el botón vuelve a WhatsApp
   directo (nunca un botón muerto).
5. **Lo que no funciona no se ve**: publicar exige que no haya problemas
   (`widgetProblems`, 400 `widget_not_ready`); la página pública muestra sólo
   los botones sanos; empresa pausada, archivada o sin el módulo → página vacía
   transparente (404), nunca un cartel en el sitio de la empresa.
6. **Migrar una empresa** lleva los widgets con código nuevo (aviso) y los
   formularios/agendas re-apuntados (`capture_form_id` sumado al re-mapeo);
   borrar la empresa los borra.

**Consecuencias.** El código se pega una vez y los cambios llegan solos (la
caché pública vence en 30 s). El tráfico del sitio no toca la base: el armado
se comparte (single-flight) y el resto es caché. Quedan para las entregas
siguientes la piel de chat del formulario, asesores con turnos, horario de
atención, saludo proactivo, reglas por página y estadísticas por botón.

**Addendum v0.1.395 — varias personas, horario de atención y formularios
como un chat.**

1. **Varias personas atienden** (`button.advisors`, hasta 10, cada una con
   nombre, teléfono y, opcional, su usuario del equipo): el número de cada
   una NUNCA viaja a la página; el `go` y la captura eligen a quien le toca.
   **Por turnos** con un `INCR` en Redis por widget y botón
   (`widget:rr:{widget}:{botón}`, 90 días; sin Redis cae al azar) o **al
   azar**, con `pickWidgetAdvisor` (shared). `{{asesor}}` va al mensaje.
   Con **«Asignar el registro a quien atiende»** (`assign_field_id`, campo
   Persona de la lista del formulario de captura) el envío pone a esa persona
   si la respuesta no trae otra. Al guardar sólo se aceptan miembros del
   equipo (ni clientes ni invitados ni cuentas desactivadas) y, al servir, el
   usuario de quien se fue del equipo se descarta (su número sigue).
2. **Horario de atención** (`config.hours`: semana con hasta 6 tramos por
   día, zona horaria o la de la empresa, festivos del país de ADR-S67,
   estado «En línea» y el mensaje de fuera de horario). La página decide sola
   si está abierto con su reloj (`widget-hours.ts`, sin zod): el servidor le
   manda la semana, los festivos de los próximos 21 días y el formato de hora
   de la empresa, así la caché pública no se invalida cada minuto. Cada botón
   elige **cuándo se ve** (siempre, sólo en horario, sólo fuera de horario);
   fuera de horario el panel dice «Abrimos mañana a las 8:00 a. m.» en la hora
   del visitante. `widgetProblems` avisa si un horario dejaría al widget sin
   botones.
3. **Formularios como un chat**: `layout: 'chat'` en el formulario (y
   `?imb_chat=1` cuando lo abre el widget, `as_chat` por botón, encendido por
   defecto): una pregunta a la vez como un mensaje, las respuestas anteriores
   como burbujas que llevan de vuelta a esa pregunta, y «escribiendo…» entre
   preguntas (salvo con movimiento reducido). Es el modo «una pregunta por
   pantalla» de v0.1.357 con otra piel: misma validación, lógica y envío.
4. **Respuesta por WhatsApp**: la idea «Responde por WhatsApp a quien te
   escribió desde el widget» arma la automatización «Cuando se envía un
   formulario» → mensaje de WhatsApp (en WAS sale texto libre; con Meta hace
   falta una plantilla aprobada).

**Addendum v0.1.396 — dónde aparece, saludo y estadísticas (cierra las tres
entregas y la idea D7).**

1. **Dónde aparece** (`config.display`: páginas todas / sólo las que
   contienen / todas menos, dispositivo, demora en segundos, % de scroll) y
   **saludo** (`config.greeting`: texto, un texto por página por palabras de la
   dirección, demora, también en el celular). Lo decide la PÁGINA del widget
   (`widget-display.ts`, sin zod) con lo que cuenta `embed.js` del sitio, que
   ahora suma el tiempo en la página (`since`) y cuánto bajó (`scroll`), y
   avisa al bajar sólo si el widget lo pidió (`watch_scroll`). Mientras no le
   toca aparecer, el marco mide cero. La página sigue siendo la misma para
   todos (la caché pública no cambia). Un `embed.js` viejo en la caché del
   sitio no manda el scroll: entonces la regla de scroll no se espera (nunca un
   widget que no aparece). El saludo se ve con el widget cerrado; cerrarlo o
   abrir el widget lo guarda en la sesión de la pestaña.
2. **Estadísticas** (`widget_stats`, migración 0114, RLS; mismo patrón que
   las de formularios, ADR-S95: hash de Redis por widget y día, volcado cada
   2 min con UPSERT que suma). La página manda lotes (`POST
   /public/w/:token/events`, 204 siempre, freno por IP): `view`, `open`,
   `click`, `greet`, `greet_click` y `lead`. El contacto (`lead`) lo cuenta la
   página del widget cuando el formulario o la agenda de adentro le pasa la
   conversión (uno por envío); un botón que el widget ya no tiene no suma.
   Contadores puros, nunca datos de la persona; no viajan al migrar una
   empresa (se avisa) y se borran con ella. Pestaña **Estadísticas** del
   editor (`GET /contact-widgets/:id/stats?days=7|30|90`).

**Addendum v0.1.408 — el editor del widget con el kit de los constructores.**
Pedido del usuario: «la interfaz del widget de contacto no está casi bonita ni
pulida… hablo del editor también». El editor era una página dentro de Ajustes
con una tira de siete pestañas y la vista previa angosta al lado; ahora usa el
MISMO kit que formularios y agenda (ADR-S94, `admin/builder/BuilderShell.tsx`)
para que los tres se manejen igual:

1. **Pantalla completa** con barra superior (cerrar, nombre editable, modos
   Editar / Estadísticas, tema, publicar como interruptor, «Instalar» y
   Guardar con Ctrl+S) y tres columnas: el **menú de secciones** por grupos con
   el estado de cada una en palabras (`widgetSectionSummary`, puro: «WhatsApp,
   Cotiza y 1 más», «Atiendes lun a vie», «Sólo algunas páginas · sólo
   celular»), el **panel** de la sección y la **vista previa** a todo el alto.
   Secciones: Botones, Apariencia, Horario, Dónde aparece, Saludo e Instalar
   (`?t=` las enlaza; `stats` abre las estadísticas). Bajo 1280 px el menú
   pasa a un riel de íconos; en el celular, índice → sección con «‹ Widget» y
   barra de abajo Editar · Vista previa · Estadísticas.
2. **Lo que falta para publicar va a su lugar**: cada problema de
   `widgetProblems` se lleva a la sección (y al botón) donde se arregla
   (`problemSection`), con punto rojo en el menú; publicar con problemas abre
   Instalar con la lista.
3. **La vista previa ya no cae a «celular» en el escritorio**: el widget decide
   el modo por el ancho del host y la columna de la vista previa mide menos de
   640 px, así que el panel tapaba todo; en «Computador» se le informa un host
   de al menos 1024 px. Dos bugs de la página del widget que salieron en la
   prueba: con «Cerrado» elegido el panel seguía abierto (el mensaje de vista
   previa sólo abría: `open` sobrevivía a `build()`), y en pantalla completa
   (celular) los desplazamientos en línea le ganaban al `inset:0` y dejaban
   una franja del sitio a la vista (también unos px en un teléfono real con el
   widget insertado).

Sin cambios de modelo ni de API; las piezas comunes (`CodeBlock`,
`DomainChips`) se exportan desde Compartir y se reusan en Instalar.

**Addendum v0.1.494 — medir los clics de los botones directos.** Pedido del
usuario: el widget «no tiene opciones como los formularios para las
conversiones, atribuciones y estadísticas». Los botones que abren algo en el
panel ya medían con lo suyo (el widget le pasa al formulario de dónde vino la
persona y le reenvía al sitio su `imb-conversion`), pero WhatsApp directo,
llamar, correo y enlace sólo sumaban un clic en las estadísticas internas.
1. **`config.conversion`** del widget: el MISMO `conversionSettingsSchema` de
   formularios y agendas (Google Ads, píxel de Meta, reglas por página,
   valor); lo que no aplica (cobro, cálculo, precio, conversiones mejoradas,
   etiquetas del enlace directo) no se usa. Por botón, `measure` (null =
   según el tipo: sí, salvo el enlace). `widgetButtonIsDirect` dice cuáles
   cuentan (WhatsApp con «datos primero» mide con su formulario).
2. **Lo público** (`PublicWidgetMeta.conversion`, `PublicWidgetButton.measure`)
   y el evento del clic (`widgetClickEvent`, en `widget-conversion.ts`, SIN Zod
   porque lo carga la página del widget en todo el sitio) resuelven la regla
   por página con `conversionTargetFor` y la dirección del sitio.
3. **Disparo en el sitio**: el widget le manda `imb-conversion` con
   `kind: 'widget'` a embed.js, que lo vuelve `imagina_widget_click` en el
   `dataLayer` (con `button_type`), la conversión de Google Ads, `Contact` del
   píxel de Meta y el evento `imagina:widget-click`. Un enlace en la MISMA
   pestaña lo abre el sitio cuando sus etiquetas terminaron (como la página de
   gracias, `redirect`); si el sitio no contesta en 800 ms, lo abre el widget.
   Las estadísticas internas no cambian (el clic ya contaba).
4. **Editor**: sección **Medición** (qué clics cuentan, el editor de
   conversiones de los formularios con `kind: 'widget'` y la lista de los
   botones que miden con lo suyo) y, en cada botón, el interruptor o la nota
   «mide con el formulario X» con el enlace a su medición
   (`?form=<id>&g=embed`, `?page=<id>&g=measure`, `/shops/<id>?t=measure`).

### ADR-S100 — Auditoría de seguridad III: referencias a archivos, credenciales atadas a su origen y sesiones atadas a su dominio (v0.1.404)

**Contexto.** Auditoría integral pedida por el usuario (interno, integraciones,
lo que se inserta en otros sitios y automatizaciones), con hallazgos
verificados uno por uno antes de corregir. Las decisiones que cambian el modelo:

1. **Una referencia a un archivo es un permiso** (SEC-38). Todo lugar que guarda
   el id de un archivo (valor de un campo, descripción, tema, logo, plantilla,
   widget de tablero, configuración de lista) pasa por
   `FilesService.assertAttachable`: sólo se puede adjuntar lo que quien escribe
   ya puede leer. Sin esto, escribir el id ajeno en un registro propio lo hacía
   legible. Lo que escribe el servidor (sincronizaciones, formularios) declara
   `serverDecided`/`serverData`.
2. **Los campos ocultos son ocultos en TODA respuesta y en toda escritura**
   (SEC-39): crear/editar devuelven el registro ya recortado y escribir un campo
   oculto es 403 `field_hidden`. Siguen guardados por slug en el ACL (renombrar
   los arrastra); pasarlos a id queda como deuda.
3. **La credencial de una conexión sólo viaja a su origen** (SEC-40). Una
   acción con una URL absoluta de otro origen falla antes de salir. Cambiar la
   dirección base de una API personalizada exige re-escribir el secreto. Las
   variables dentro de una URL se codifican. Una automatización sólo adjunta
   conexiones del equipo o de su autor, nunca las de propósito «agenda».
4. **Una sesión abierta en el dominio de una empresa vale sólo para esa
   empresa** (SEC-41, `boundTenantId`): el dominio propio lo controla la empresa
   (ADR-S17), así que su cookie no puede valer para otras ni para la consola de
   plataforma. Pendiente: que el login en un dominio propio se haga en el
   dominio de la plataforma y vuelva con un código de un solo uso (hoy la
   contraseña se escribe en el dominio de la empresa).
5. **Same-site no es same-origin** (SEC-42): CSRF exige Origin igual al propio;
   las rutas del operador no aceptan cuerpos de `<form>`; el WebSocket valida
   Origin.
6. **Todo trabajo que elige un extraño tiene presupuesto** (SEC-43): patrones de
   validación en un motor con tope de pasos, HTML de correo en una pasada, IMAP
   con tope de bytes, widgets por tablero, PDF público, registro OAuth, cuota de
   IA atómica, MCP por pedido/token/empresa, e IPv6 agrupado por /64 en los
   límites por IP.
7. **Restaurar una copia no importa configuración arbitraria** (SEC-44): lista
   blanca de variables del `.env` (antes, lista negra).
8. **La demostración de una página pública sólo existe dentro de la app**
   (SEC-45): `imb_demo` se ignora fuera de un marco del mismo origen.

**Consecuencias.** Automatizaciones con conexiones usadas contra otro servidor
dejan de funcionar hasta crear la conexión correcta; el MCP puede responder
429; reglas de validación con construcciones que el motor no soporta rechazan
el valor (se ve en el editor del campo).

### ADR-S101 — Rendimiento y robustez a escala: procesos separables, trabajos idempotentes y presupuestos de carga (v0.1.405)

1. **Un proceso puede ser sólo API o sólo trabajos** (`WORKERS=on|off`, default
   on). Todas las colas crean su worker y registran sus tareas periódicas por
   `redis/queue-runtime.ts`; ninguna espera a Redis en el arranque.
2. **Reintentar no duplica**: una corrida de automatización se reclama por id
   de trabajo; si el proceso muere a mitad, el reintento la cierra como fallida
   en vez de repetir acciones ya ejecutadas (a-lo-sumo-una-vez por corrida; la
   reanudación paso a paso queda pendiente). Los trabajos con id fijo se
   re-encolan aunque el anterior haya fallado.
3. **Apagado ordenado**: pausar todos los workers, esperar lo que está en curso
   hasta `WORKERS_DRAIN_MS` (14 s, por debajo del `TimeoutStopSec` de systemd) y
   cortar. Recomendado subir la unidad a 60 s / 45 s.
4. **Candados de Redis con dueño** (`redis/redis-lock.ts`); un error de Redis
   significa «no lo tengo».
5. **El límite del plan no se cuenta en cada alta**: contador aproximado en
   Redis y conteo exacto con candado sólo cerca del límite.
6. **Lo público nunca espera a un tercero dentro del cupo**: las lecturas de
   calendarios externos van por su propio pool acotado por empresa.
7. **El peso del frontend es un contrato**: presupuesto de bundle en el CI, y el
   CI revisa lint, tipos, build y pruebas del frontend.
8. **Una página que falla no tumba la app**: límites de error en la raíz y
   alrededor del contenido de cada ruta.

### ADR-S102 — Lo que se inserta en los sitios: liviano por visita y por una dirección propia detrás de Cloudflare (v0.1.409)

**Contexto.** El widget de contacto (ADR-S99) se pega en TODAS las páginas del
sitio de una empresa: cada visita de cada página llega a este servidor. Medido
en un proceso, el servidor aguanta (~8-9 mil pedidos por segundo de script o
página del widget, ~0,13 ms de CPU cada uno), pero cada visitante hacía pedidos
de más: una estadística «apareció» por PÁGINA, el logo con una URL firmada que
cambiaba cada hora (consulta + lectura del disco), y la página del widget
guardada sólo 30 s. Y no había forma de poner una CDN delante sin poner la app
entera, lo que rompe los dominios propios de las empresas (ADR-S17: un dominio
de un cliente con CNAME a una zona proxied de Cloudflare da 1001/1014).

**Decisión.**
1. **Menos pedidos por visitante**: «apareció» y «se vio el saludo» se cuentan
   una vez por VISITA (sessionStorage por página del sitio); el logo se pide
   recién al abrir el panel, por una dirección fija del propio widget
   (`/api/v1/public/w/<token>/logo/<id>`, sólo el logo que ese widget muestra,
   imagen reconocida por sus bytes, `immutable` un año, en memoria con tope de
   32 MB) en vez de una URL firmada; la página del widget se guarda 5 minutos en
   el navegador (`max-age=300, s-maxage=60, stale-while-revalidate`); `embed.js`
   se minifica al compilar (esbuild, `scripts/minify-embed.cjs`; 24 → 14 KB,
   4,5 KB por la red) y el servidor usa el original si falta. No se genera una
   versión chica del logo: el re-mapeo de adjuntos y la papelera lo
   complicarían por poco, ya que sólo se pide al abrir.
2. **Una dirección aparte para lo insertado** (`platform:network.embed_origin`,
   «dirección rápida», p. ej. `w.tudominio.com`), un subdominio DIRECTO del
   dominio (el certificado gratis de Cloudflare no cubre segundo nivel) con la
   nube naranja. Sólo sirve lo público (`/api/v1/public/*`); la app y los
   dominios propios siguen directos. Se valida: ni la de la app, ni bajo
   `PUBLIC_BASE_DOMAIN`, ni el dominio de una empresa.
3. **Los códigos salen por esa dirección** (formularios, agenda y widget:
   `embed_origin` en sus DTO) salvo que la empresa comparta por su dominio
   propio (white-label: `embedOriginFor(base)` sólo con la base de la
   plataforma; además el front no la usa en el dominio de una empresa). Los
   códigos ya pegados siguen funcionando por la dirección de la app.
4. **La IP real detrás de Cloudflare**: `trustProxy` pasa a ser una función
   (`common/trust-proxy.ts`) que le cree a `TRUST_PROXY` (loopback) y, si la
   plataforma marca «Las visitas llegan por Cloudflare» o `TRUST_PROXY` incluye
   `cloudflare`, a los rangos oficiales de Cloudflare (lista en el código, se
   actualiza en un release). Límite asumido: un Worker de Cloudflare que hable
   directo con el servidor puede elegir la IP que ve; sólo afecta a los límites
   por IP.
5. **«Comprobar»** (`POST /platform/network/check`, superadmin) prueba la
   dirección SIN guardar: responde, es ESTA instalación (huella de
   `APP_BASE_URL` por `GET /public/net-check`, que nunca devuelve una IP), pasa
   por Cloudflare (`cf-ray`), el servidor ve la IP real, y Cloudflare guarda el
   script y la página del widget (`cf-cache-status`). La regla de caché de
   Cloudflare respeta el `Cache-Control` del servidor (lo que no se guarda va
   con `no-store`, sin cabecera o por POST).

**Consecuencias.** Un visitante que recorre diez páginas manda una estadística
en vez de diez y casi no repite pedidos; con Cloudflare, el script y las páginas
salen de su red y al servidor llegan sólo los envíos y las estadísticas. La
configuración vive en Redis `platform:network` (viaja en el snapshot de
ADR-S20) y los demás servidores la releen cada minuto. Para probar en
desarrollo: `scripts/dev/fake-cloudflare.mjs`. Guía del operador:
`docs/runbook-public-traffic.md`.

### ADR-S103 — Tienda desde una lista: catálogo público, carrito y pedido (v0.1.412)

**Contexto.** El usuario pidió «algo tipo tienda para una lista… que genere un
link o vista pública para que la gente pueda comprar esos productos», con
productos simples, variables, de pago único y de suscripción. Se analizó a fondo
antes de desarrollar y aprobó el plan en seis versiones, **sin la parte de SEO**
(«por el momento no me interesa que salga en Google la tienda»):

| Versión | Qué trae |
|---|---|
| v0.1.412 | Catálogo, carrito y pedido sin pasarela (WhatsApp, transferencia, contra entrega) |
| v0.1.413 | Pago en línea (Mercado Pago, Wompi, PayPal) con vencimiento y pago tardío |
| v0.1.414 | Productos variables (variantes como subtareas) |
| v0.1.415 | Envíos por zona y cupones |
| v0.1.416 | Productos digitales, servicios (agenda), pedidos sin costo y «Mis pedidos» |
| v0.1.417 | Suscripciones desde la tienda |
| v0.1.418 | Estadísticas y conversiones (Google Ads, Meta, Tag Manager) con el origen de cada pedido |
| v0.1.419 | Insertar y vender en más lugares: ventana/panel/pantalla completa, botones «Comprar», widget de contacto, asistente/MCP |

(El plan original juntaba suscripción con digital/servicio en v0.1.416; se
partió en dos al desarrollarlo para que cada versión se pudiera probar sola. La
última también se partió en dos —medir y vender en más lugares—: fueron ocho
versiones, todas publicadas.)

Internamente el módulo se llama `shop` (`store` ya es WooCommerce, ADR-S24); la
persona ve «Tienda».

**Decisión.**
1. **El catálogo ES una lista.** La tienda (`shops`, migración 0121, RLS) apunta
   a una lista y a sus columnas por ID (`config.catalog`: título, precio, precio
   antes, foto, descripción, categoría, stock, visible, orden). Renombrar una
   columna no rompe nada (regla de oro nº 1). La configuración es un dato de
   shared (`shopConfigSchema`, lectura tolerante por sección).
2. **Los pedidos caen en listas COMUNES** armadas con el motor de plantillas
   (`shop-pack.ts`): Pedidos (número automático `PED-0001`, estados con
   colores, pago, totales, entrega, cliente), Líneas de pedido (producto,
   cantidad, precio, subtotal) y Clientes (deduplicados por correo en
   minúsculas), vinculadas entre sí, con kanban y el tablero «Ventas · tienda».
   Sólo las columnas que escribe la tienda llevan candado: marca
   `shop_orders_of` en la lista (`managedFieldLocks`, como los cobros de
   ADR-S96). Lo demás es de la empresa.
3. **El pedido nace en UNA transacción** (`ShopOrdersService.place`):
   - bloquea los productos `FOR NO KEY UPDATE` en orden de id;
   - **recalcula el carrito desde la base** con `computeShopCart` (shared, la
     misma función de la página); si algo cambió (precio, stock, producto
     oculto) responde 409 `shop_cart_changed` con el carrito nuevo;
   - descuenta el stock y crea cliente, pedido, líneas y vínculos;
   - guarda la fila de `shop_orders` con lo que se cobró y `stock_state`.

   Después del commit: tiempo real, automatizaciones y un aviso `shop` (campana,
   correo y push). Dos compradores por la última unidad: uno gana y el otro
   recibe el carrito nuevo.
4. **Cancelar devuelve el stock**: el `RecordChangeHub` avisa del cambio de
   estado y `syncCancellation` lo devuelve (`stock_state: returned`); sacarlo de
   «Cancelado» lo vuelve a tomar. «Marcar como pagado» (ficha del pedido, panel
   `RecordShopOrderPanel`) pone el estado del pago y la fecha.
5. **Página pública servida por el API** (`/api/v1/public/s/:token`), como los
   formularios y la agenda:
   - cacheada 30 s (`PublicCacheService`), CSP por hash y cliente IIFE propio
     (`apps/web/app/public-shop/main.ts`, `vite.shop.config.ts`);
   - la marca de la empresa y su formato de números;
   - el pedido usa la información fresca (`freshInfo`), nunca la de la caché.

   Anti-abuso:
   - sello HMAC `shopstamp` (mínimo 3 s, máximo 6 h) y campo trampa;
   - límites en Redis: IP 8 cada 10 min y 40 por día, tienda 600 por hora,
     correo 6 por hora; cuentan también los intentos rechazados;
   - captcha opcional (el de los formularios, ADR-S48) y la autorización de
     datos de la empresa (ADR-S54).

   Quien vende tiene que completar lo que pide la ley (razón social, NIT,
   contacto, políticas de devolución y reversión) antes de publicar:
   `shop_not_ready`.
6. **Pago sin pasarela en esta versión**: WhatsApp (el número **nunca viaja a la
   página**: `/api/v1/public/s/:token/wa/:order` responde 302 a `wa.me` con el
   pedido armado), transferencia (con las instrucciones) y contra entrega.
7. **Fotos en miniatura con `sharp`** (dependencia nueva, nativa):
   - 160/320/640/1200 px en WebP;
   - la dirección lleva la foto y el ancho, con caché de un año;
   - sólo fotos que están HOY en un producto de esa tienda (no es un proxy);
   - si el servidor no carga `sharp`, se sirve la original chica.
8. **Sin SEO** (decisión del usuario): `noindex` siempre. Sí lleva las etiquetas
   para compartir (Open Graph).
9. **Módulo `shop` sólo en planes pagos**: la migración 0121 lo apaga en `trial`
   por el riesgo de tiendas falsas en el dominio de la plataforma, y el
   operador puede **suspender** una tienda desde la consola
   (`/platform/shops`). Apagado, suspendido, empresa pausada o plan sin tienda
   → el mismo 404 opaco.
10. **Fuera de alcance**: factura electrónica DIAN.

**Consecuencias.**
- Migrar una empresa NO lleva las tiendas: el catálogo y los pedidos llegan
  como listas comunes, sin la marca, y se avisa. Borrar la empresa borra
  `shops` y `shop_orders`.
- Quitar la tienda quita la marca de las listas, que quedan con todos sus datos.
- Lo que dejan preparado las columnas de `shop_orders` para v0.1.413:
  `payment_link_id`, `expires_at` y el índice de los que vencen.

**Addendum v0.1.413 — Pago en línea.**
1. **Con la cuenta de cobro del equipo** (ADR-S31: Mercado Pago, Wompi o
   PayPal): `payments.online {enabled, connection_id, hold_minutes 10-240}`.
   Sólo conexiones del EQUIPO (`teamConnections`); una privada o ajena se
   descarta al guardar y la tienda no se publica sin cuenta. La moneda de la
   tienda tiene que ser una que la cuenta acepte (`collectionCurrencyError`:
   Wompi sólo COP, PayPal nunca COP) o es un problema de publicación.
2. **El pedido aparta el stock con un plazo**: nace con `expires_at = ahora +
   hold_minutes` y el stock tomado, en la misma transacción de siempre.
   Después del commit, `CollectionsService.createForShop` crea el link (monto
   del servidor, vence con el pedido, vuelve a `?pedido=…&pago=1`). Si el
   proveedor no responde: el pedido se cancela en el acto (stock de vuelta),
   se abre un Problema `shop-pay:<tienda>` (se cierra solo con el próximo link
   bueno) y la persona recibe 503 `shop_payment_unavailable`.
3. **Un carrito abandonado no es una venta**: al equipo no le llega nada hasta
   que entra el pago; a quien compra le llega «Completa el pago de tu pedido»
   con el botón para pagar (la página del pedido lo ofrece mientras siga a
   tiempo).
4. **Dar por pagado (`settlePaid`, idempotente, con la fila bloqueada)**: lo
   llaman SÓLO caminos verificados — el aviso del proveedor (`onLinkPaid`, el
   pago se RELEE), la página al volver del checkout (`linkState(refresh)`,
   con freno por IP) y el barrido. Tres resultados: `paid`; `reopened` (había
   vencido y el stock todavía alcanza: se vuelve a tomar y el pedido revive en
   «Nuevo»); `late` (sin stock, o cancelado por el equipo: queda cancelado y
   pagado, y el equipo recibe el aviso para conseguir el producto o devolver
   el dinero).
5. **Vencer**: un barrido cada minuto (`ShopTasksService`, cola `shop-tasks`,
   respeta `WORKERS`) toma los pedidos en línea pendientes con `expires_at`
   vencido por la conexión base, PRIMERO le pregunta al proveedor (el aviso
   puede no haber llegado) y si no está pagado los cancela: stock de vuelta,
   «Cancelado · No se pagó», link vencido. Marcar pagado a mano o cancelar
   desde el equipo también vencen el link.
6. **En el http de desarrollo** las pasarelas no reciben la vuelta automática
   ni la URL de avisos (sólo con https); la prueba de la API las verifica con
   https.

**Addendum v0.1.414 — Productos con variantes.**
1. **Una variante es una subtarea** del producto en la lista del catálogo
   (`records.parent_id`, el modelo de WooCommerce de ADR-S24). Se enciende con
   `config.variants {enabled, attributes}`: hasta 3 campos de selección o
   texto (nunca uno del catálogo). Sin migración.
2. **Herencia, en un solo lugar** (`shop-logic.ts`, sin zod, usado por la
   página y el servidor): precio propio o el del producto («precio antes»
   sólo si hereda el precio), stock propio (vacío = sin límite), SKU y fotos
   propios o del producto, visibilidad del producto. El producto muestra el
   precio mínimo y la suma del stock (sin límite si alguna variante lo es) y,
   con variantes, no se compra directo.
3. **El pedido compra la variante**: el servidor arma lo que se compra con
   `shopPurchasables` (el mismo carrito de siempre), bloquea las filas de las
   variantes, descuenta su stock y guarda en la línea el título «Producto ·
   M / Rojo», su SKU y `parent_id`. Cancelar o vencer devuelve el stock a la
   variante (el mismo `moveStock`).
4. **El generador** crea sólo las combinaciones que faltan (comparadas sin
   tildes ni mayúsculas, tope 60) por `RecordsService.create`, así respeta
   permisos, límite del plan, actividad y automatizaciones. Los valores de un
   campo de selección tienen que ser opciones del campo (si no, 400 con el
   motivo); los de texto conservan la escritura que ya existe.

**Addendum v0.1.415 — Envíos por zona y cupones.**
1. **Zonas de envío** dentro de cada forma de entrega con dirección
   (`delivery.zones[]`: id, nombre, costo, «gratis desde», tiempo, activa;
   tope 40, lectura tolerante que descarta rotas y repetidas) + `eta` y
   `free_over` en la forma de entrega. `shopShippingFor` (shared, puro) decide
   el costo: la zona elegida manda, su «gratis desde» cae al de la forma de
   entrega. Con zonas activas el pedido exige elegir una (400 `shop_zone`) y
   guarda «Envío a domicilio · Zona» con `zone_id`/`zone_name`.
2. **Envío gratis desde un monto**: `computeShopCart` compara los productos
   CON el descuento contra `free_over` y devuelve `free_shipping` y
   `free_shipping_missing` (la página dice «Te faltan $X para el envío
   gratis»).
3. **Cupones** (`shop_coupons`, migración 0122, RLS, código único por
   tienda): porcentaje, monto fijo o envío gratis; compra mínima, fechas
   (en la zona de la empresa), usos en total y una vez por cliente (por
   correo), y alcance por productos (un producto cubre sus variantes; una
   variante elegida se guarda como su producto) o categorías (sin tildes ni
   mayúsculas). El descuento se calcula en centavos sobre lo que cubre y se
   redondea a la unidad que se cobra (`decimals` de la moneda).
4. **Los usos NO son un contador**: se cuentan de `shop_orders` (con ese
   `coupon_id` y sin cancelar) bajo `FOR UPDATE` de la fila del cupón, dentro
   de la transacción del pedido. Cancelar o vencer un pedido devuelve el uso
   sin más; un pago tardío que revive el pedido lo vuelve a contar; dos
   compras por el último uso: lo gana una. Borrar un cupón deja el código y el
   descuento en los pedidos (`coupon_id` → NULL).
5. **El servidor valida siempre**: la cotización (`/quote` con `coupon`)
   devuelve `coupon_rule` (la página recalcula en vivo con la misma función)
   o `coupon_error` con el motivo; el pedido re-valida y rechaza con 400
   `shop_coupon` (también si no alcanza la compra mínima o no cubre nada del
   carrito: el total que se ve es el que se cobra). Freno de 30 códigos
   FALLIDOS cada 10 min por IP y tienda (los válidos no suman).
6. **Columnas «Descuento» y «Cupón»** en Pedidos, con candado; una tienda de
   antes las recibe al crear su primer cupón (`ensureOrderColumns`: reusa un
   campo con el mismo nombre y tipo o lo crea, para todas las tiendas que
   comparten la lista).
7. `?cupon=CODIGO` en el enlace lo guarda para la sesión y se aplica solo al
   finalizar la compra. Migrar una empresa no lleva las tiendas (ni sus
   cupones); borrarla los borra.

**Addendum v0.1.416 — Productos digitales, servicios y «Mis pedidos».**
1. **Tipo de producto** (`config.kinds`, `shopKindsSchema`, lectura tolerante):
   una columna «Tipo» de selección o texto (`kind_field`; `shopKindFromText`
   reconoce Físico/Digital/Servicio sin tildes ni mayúsculas) y una columna
   Archivo con lo que se descarga (`download_field`). Sin columna «Tipo», un
   producto con archivos es digital. El editor las sugiere por nombre y las
   crea con un clic (`POST /shops/:id/kind-columns`, exige `manage_fields`;
   bitácora `shop.kind_column`) sin dejar el editor con cambios sin guardar.
2. **Digitales**: no piden entrega. Un carrito sólo de digitales no muestra la
   entrega ni la dirección (`shopNeedsDelivery`; el pedido va con
   `delivery_id: null` y «Descarga digital · Sin envío»). Al quedar PAGADO, el
   correo «Recibimos el pago» y la página del pedido traen los enlaces;
   `GET /public/s/:token/d/:order/:product/:file` revisa que el pedido esté
   pagado y sin cancelar, que el archivo esté en la línea del pedido (los
   archivos se toman del producto AL COMPRAR) y que no haya vencido
   (`download_days` desde `paid_at`, 30 por defecto), suma la descarga con un
   UPDATE condicional sobre `shop_orders.downloads` (migración 0123: jsonb
   `"<producto>:<archivo>" → n`; dos clics a la vez no pasan de
   `max_downloads`, 5 por defecto o sin límite → 429 al tope) y redirige a una
   URL firmada de 5 minutos con `dl=1`. «Reenviar las descargas» en la ficha
   del pedido (bitácora `shop.resend_downloads`).
3. **Servicios**: no van al carrito (`shopPurchasables` los saltea; un pedido
   con un servicio se rechaza). Su botón «Agendar» lleva a la agenda elegida
   (`booking_page_id`) con `?servicio=<id>`: el servicio elegido a mano
   (`service_links`, producto → servicio) o el de la agenda con el mismo
   nombre (`shopServiceFor`). Sólo si la agenda está publicada, su lista no
   está en la papelera, el plan incluye la agenda y el servicio se muestra en
   ella (activo y con alguien que lo atienda: el mismo criterio de la página
   de la agenda); si no, la tarjeta dice que no se agenda en línea. La agenda
   lee `?servicio=` y empieza en «Elige el día y la hora». El cobro, si lo
   hay, es el de la agenda (ADR-S67).
4. **Pedidos sin costo**: total 0 → forma de pago `free`, pagado al momento
   (también recibe las descargas); `free` con total > 0 → 400 `shop_payment`.
5. **«Mis pedidos»** (botón arriba y en el pie de la tienda): la persona
   escribe su correo y `POST /public/shops/:token/my-orders` responde 202 IGUAL
   haya o no pedidos (no sirve para averiguar quién compró). Si los hay, llega
   un enlace `?mis-pedidos=<código>` (24 bytes base64url en Redis
   `shopmy:<código>` → tienda + correo, 7 días) que lista sus pedidos de ESA
   tienda con el estado, el total y las descargas. Frenos: 5 pedidos por IP y
   tienda cada 10 min (429) y 3 correos por dirección por hora (sin aviso).
   Sin Redis, 503. Índice `shop_orders_email_ix` por `lower(customer->>'email')`.
6. La página del pedido abierta con su enlace dice «Tu pedido» (antes repetía
   el número en el título y en la etiqueta).

**Addendum v0.1.417 — Suscripciones desde la tienda.**
1. **Tipo «Suscripción»** (`SHOP_PRODUCT_KINDS`): la columna «Tipo» suma la
   opción (`shopKindFromText` reconoce suscripción, membresía, mensualidad,
   recurrente y débito automático). No va al carrito: `shopPurchasables` deja
   fuera las suscripciones salvo con `{ subscriptions: true }`, que devuelve
   SÓLO ellas (con sus variantes).
2. **El plan** (`shopPlanFor`, puro, el mismo en la página y en el servidor):
   el elegido en `config.kinds.subscription_links` (producto → plan, lectura
   tolerante) o el plan con el mismo nombre sin tildes ni mayúsculas; sólo
   cuentan los planes activos de una conexión del EQUIPO (ADR-S96,
   `SubscriptionsService.shopPlans`) en la moneda de la tienda, y una variante
   usa el de su producto. El plan pone la forma (cada cuánto, días gratis,
   cuotas, proveedor); el VALOR que se cobra es el precio del producto, en
   línea en la suscripción (como en ADR-S96). Sin plan, el producto no se
   puede suscribir (400 `shop_subscription`; la tarjeta dice «No
   disponible»).
3. **El pedido de suscripción** (`payment_method: 'subscription'`): de a un
   producto, una unidad, sin cupón ni forma de entrega (la dirección sólo con
   `kinds.subscription_address`), sin descontar stock — el stock son los
   cupos: en 0 no se aceptan más. Nace en la transacción de siempre (número,
   registro, líneas, cliente) y DESPUÉS del commit
   `SubscriptionsService.createForShop` crea la suscripción ligada al registro
   del pedido (`ibs_…`, valor = total, vuelta a `?pedido=<token>&suscripcion=1`)
   y se guarda en `shop_orders.subscription_id` (migración 0124, FK
   `ON DELETE SET NULL` + índice parcial). Si el proveedor no responde, el
   pedido se cancela, 503 `shop_payment_unavailable` y un Problema
   `shop-sub:<tienda>` que se cierra solo al siguiente que funciona. No vence:
   queda pendiente hasta que la persona autoriza la tarjeta.
4. **Pagado al autorizar**: `SubscriptionsService.registerEventSink` avisa los
   eventos (los mismos del disparador «Cuando cambia una suscripción») y la
   tienda, con `activated` o `charged`, llama a `settlePaid` (idempotente con
   la fila bloqueada): el pedido queda pagado, el equipo recibe «Suscripción
   nueva» y quien se suscribió «Tu suscripción quedó activa». La página del
   pedido al volver consulta al proveedor (`shopOrderSubscription(…,
   { returning: true })`, a lo sumo cada 2 s por suscripción). Si se activa
   con el pedido ya cancelado, el equipo recibe un aviso para cancelarla.
   «Marcar como pagado» no se acepta en un pedido de suscripción
   (`shop_subscription_paid`). Los cobros siguientes no crean pedidos: viven
   en la suscripción del registro del pedido (ADR-S96).
5. La página pública, «Mis pedidos» y el correo dicen cuánto, cada cuánto, la
   prueba gratis, las cuotas y el estado («Al día», «Reintentando el cobro»);
   el estado de la suscripción se lee sin llamar al proveedor salvo al
   volver.
6. Editor → Productos → Tipos de producto: una fila por producto de
   suscripción con su plan («El del mismo nombre» o «Sin plan») y la casilla
   de la dirección.

**Addendum v0.1.418 — Estadísticas y conversiones de la tienda.**
1. **Contadores, no personas** (`shop_stats`, migración 0125, RLS; lo puro en
   `shop-stats-logic.ts`, sin zod, porque lo importa la página): la página manda
   lotes de eventos (`view` una vez por visita con el origen y el dispositivo,
   `product`/`add` una vez por producto y visita, `checkout`) a
   `POST /public/s/:token/events` (204, freno de 60 lotes por IP y minuto) y
   `ShopStatsService` los SUMA en un hash de Redis por tienda y día —tope de
   240 contadores, con el Lua de formularios y widget— que cada 2 min se vuelca
   con un UPSERT que suma (FK rota = descartado). Un producto que la tienda no
   vende no suma. Nunca la IP ni nada de la persona.
2. **Lo que sale de los pedidos se cuenta de `shop_orders`** al pedir el
   resumen (pedidos sin los vencidos, pagados, ingresos, unidades por producto
   —el producto, no la variante— y pedidos por origen), así nada se cuenta dos
   veces y aparecen los pedidos de antes. `GET /shops/:id/stats?days=7|30|90`
   (`summarizeShopStats`): totales, ticket promedio, conversión (pagados /
   visitas), día por día, embudo de seis pasos, productos (con su nombre de
   HOY), orígenes y dispositivos. Lo todavía en Redis se lee ANTES de buscar
   los nombres (bug atrapado por el test: los productos de lo no volcado salían
   sin nombre). Modo **Estadísticas** del editor (`?t=stats`).
3. **El origen de cada pedido**: la página manda `origin.src`
   (`formStatSource`) y `origin.attribution` (utm, gclid/gbraid/wbraid,
   fbclid…, limpiado con `cleanAttribution`); se guarda en `shop_orders.origin`
   (`shopOrderOrigin`) y en las columnas **Llegó desde** y **Campaña** de
   Pedidos (con candado, en el pack; una tienda de antes las agrega con
   `POST /shops/:id/origin-columns`, que reusa las que ya existen por nombre y
   tipo). La ficha lo muestra (`panelOrigin`: fuente, campaña, anuncio de
   Google o Meta).
4. **Conversiones** (`config.conversion`, `shopConversionSchema`, lectura
   tolerante; sección **Medir conversiones** del editor): insertada, la página
   avisa por `imb-conversion` (con ack) cada paso al `embed.js` del sitio, que
   empuja al `dataLayer` los eventos de comercio electrónico de Google
   (`view_item`, `add_to_cart`, `begin_checkout`, `purchase`, limpiando
   `ecommerce` antes de cada uno y con `eventCallback` si hay GTM), la
   conversión de Google Ads con `transaction_id` = número del pedido, el píxel
   de Meta (ViewContent/AddToCart/InitiateCheckout/Purchase con `eventID`) si
   se activa, y el evento del navegador `imagina:shop`. En el enlace directo,
   las mismas etiquetas por ID (`window.imbPixels.shop`, ADR-S97 con la CSP por
   pedido y COOP). La compra (`shopPurchaseConversion`) sale con el pedido
   hecho —con pago en línea o suscripción, sólo pagado; nunca cancelado— y
   se deduplica por número en el navegador. **Conversiones mejoradas** suma el
   correo en minúsculas y el teléfono en E.164 (`shopE164Phone`: sin
   indicativo toma el del país de la moneda de la tienda; con USD/EUR no
   adivina).

**Addendum v0.1.419 — Vender en más lugares (cierra el plan de la tienda).**
1. **Compartir la tienda** usa la MISMA ventana `ShareDialog` de formularios y
   agenda (`kind: 'shop'`): **Enlace y QR** (enlace directo por la app,
   WhatsApp, correo, QR) e **Insertar en tu sitio** con los tres modos de
   `embed.js` y su **demostración en vivo**. El panel Publicar del editor deja
   sus bloques de código/QR y abre esa ventana; los sitios permitidos viven ahí.
   La demostración corre la página real con `imb_demo=1` sólo dentro de un
   marco de la propia app (`isDemoFrame`): sin estadísticas, sin etiquetas, sin
   sello ni captcha, carrito aparte (`:demo`) y «hacer el pedido» no crea nada.
2. **`embed.js` para la tienda** (`isShop` por la ruta `/public/s/`): una
   tienda tiene su propio scroll y su carrito arriba a la derecha, así que la
   ventana es grande (`min(1100px,100%)` × `calc(100vh - 32px)`), el panel de
   hasta 560 px y la pantalla completa ocupa todo; siempre con una **barra de
   48 px** con el título y la X (una X flotante taparía el carrito). En la
   página, alto fijo de 900 px y `allow="payment"` (la tienda no informa su
   alto). **Escape** dentro de la ventana —tienda o formulario, con nada
   abierto adentro— manda `imb-popup-close` y `embed.js` la cierra si ese
   marco es la ventana abierta; la demostración escucha lo mismo.
3. **Botón «Comprar» de un producto** (`ShopBuyButtons`, en Insertar): el
   producto se busca con `GET /shops/:id/products`, el destino es la tienda con
   `?producto=<id>` (`shopProductUrl`) y la página abre su hoja al cargar y
   limpia la dirección (`history.replaceState`). Va por la dirección rápida
   (ADR-S102) como el resto del código.
4. **Widget de contacto: botón «Ver la tienda»** (`type: 'shop'`,
   `shop_id`): sólo tiendas de la empresa, publicadas, sin suspender y de una
   lista viva; `cleanConfig` descarta una ajena, `widgetProblems` avisa si no
   está publicada, y si el plan no incluye la tienda el botón no se muestra.
   Se abre en el panel como un formulario (`frame`). El contacto («lead») del
   widget cuenta sólo la COMPRA, no los pasos. Migrar una empresa deja
   `shop_id` en null (las tiendas no viajan).
5. **Asistente y MCP** (`ShopAiTools`): `get_list_schema` suma `shops` en la
   lista del catálogo y en las de pedidos/líneas/clientes (rol, publicada,
   moneda, formas de pago y entrega, cómo enlazar un producto), sólo para quien
   administra listas; `get_shop_stats` (lectura, `manage_lists`) devuelve
   totales, embudo, productos, orígenes, dispositivos y los días con
   movimiento. Nada escribe: la tienda se configura en su editor.

**Addendum v0.1.420 — La descripción del registro como descripción del
producto, y lo digital sin entregas.** El usuario pidió después una segunda
tanda de la tienda (v0.1.420–v0.1.423: descripción, qué pasa al agregar al
carrito, diseño, dominio propio con SEO).
1. **El borrador de la descripción** (`useDescriptionDraft`): en el modal y la
   página del registro la descripción ya no se guarda sola (v0.1.133); cuenta
   como un cambio más, activa «Guardar cambios», se guarda con él (en paralelo
   con los campos) y «Cancelar» la descarta. La ficha diseñada (v3), donde todo
   se guarda solo, conserva el guardado automático.
2. **`config.description_from: 'field' | 'record'`** (lectura tolerante,
   default `field`; una tienda nueva sin columna de descripción elige
   `record`). Con `record`, el catálogo lleva el texto plano
   (`records.description_text`) y las fotos del documento entran al mapa de
   imágenes de la tienda (así la ruta de fotos las sirve); el documento viaja
   aparte, al abrir el producto: `GET /public/s/:token/desc/:pid` (caché
   pública 30 s, `noindex`, 404 si ese producto no tiene). La vista previa del
   editor lo trae en línea.
3. **`publicRichDoc`** (shared, puro, sin zod porque lo importa la página
   pública) es la única puerta del documento hacia afuera: texto con formato,
   títulos 1-3, listas, tareas, citas, código, tablas, columnas e imágenes
   SUBIDAS con la clave de la tienda; sin menciones a personas ni equipos,
   adjuntos ni índice; una mención a otro registro queda como su nombre; un
   video, como enlace; cada enlace (https/mailto/tel) y cada color (hex) se
   revisan otra vez; techo de 3000 nodos. La página lo dibuja con DOM, nunca
   `innerHTML`.
4. **`needsDelivery`** en `shopProblems`: sin columna de tipo ni de archivos, o
   con algún producto activo físico, la tienda necesita una forma de entrega;
   si todo es digital, servicio o suscripción, se publica sin ellas. Lo deducen
   igual el servidor (`hasPhysicalProducts`) y el editor
   (`catalogNeedsDelivery`).

**Addendum v0.1.421 — Qué pasa al agregar al carrito.**
1. **`display.after_add`** (`toast` | `drawer` | `cart` | `checkout`, default
   `drawer`, `SHOP_AFTER_ADD`): lo decide la página pública después de que el
   carrito aumentó (no en el «+» de una línea que ya estaba). `cart` es una
   vista propia de la página (`view === 'cart'`), no una capa: el botón del
   carrito de arriba y la barra del celular llevan ahí en ese modo.
   `display.buy_now` (default sí) + `texts.buy_now` ponen «Comprar ahora» en
   la ficha, salvo con `checkout`. La ficha elige cuántos antes de agregar
   (estado de la capa, sin volver a contar la visita del producto).
2. **Enlaces**: `?comprar=` (al pago) y `?agregar=` (al carrito) con
   `parseShopCartParam` (shared, puro, sin zod): `12`, `12:2`, `12:2,15`,
   `cantidad` para el primero, ids de producto o de variante, repetidos
   sumados, tope de 20 productos y 999 unidades. La cantidad deja la línea en
   al menos ese número (no la reemplaza ni vacía el resto del carrito). Lo
   que no se compra directo abre su ficha (con opciones, servicio) o va a
   suscribirse; el parámetro se quita de la dirección. Todo es del cliente:
   el pedido sigue recalculándose en el servidor (ADR-S103), así un enlace no
   puede cambiar precios ni saltarse el stock.
3. **Botón «Comprar» de un producto**: `shopCartLinkUrl` arma el enlace; con
   variantes se elige cuál (sin elegir, el enlace abre el producto).


**Addendum v0.1.422 — El estilo de la tienda.**
1. **`config.design`** (`shopDesignSchema`, `packages/shared/src/schemas/
   shop-design.ts`), leído con tolerancia campo por campo: una tienda de antes
   (o un campo raro) cae al estilo de siempre, sin migración. Plantilla,
   modo (`light` | `dark` | `auto`), colores (fondo, tarjetas, texto,
   encabezado), letra de textos y títulos, tamaño y grosor, esquinas,
   tarjetas, alineación, botón, espacio, ancho, encabezado (estilo,
   alineación, tamaño del logo, fijo), portada (estilo, foto, alto,
   oscurecido, alineación, tamaño del título) y CSS propio.
2. **Lo arma el servidor**: `buildShopDesignCss` devuelve las variables
   (`--s-*`) y `shopDesignClasses` las clases del `<body>`; la estructura vive
   en `SHOP_CSS` con esas variables (sin colores fijos) y cada variante es una
   clase. El texto se lleva a contraste ≥ 4.5 contra las tarjetas; en modo
   `auto` la versión oscura va en `@media (prefers-color-scheme: dark)` +
   `:root[data-scheme=dark]` (la vista previa fuerza una u otra), como los
   formularios (ADR-S94). Las fuentes son las de la app
   (`selfHostedFontFaces`): nada se carga de terceros y la CSP no cambia.
3. **Plantillas** (`SHOP_DESIGN_PRESETS`): sólo cambian el aspecto;
   `applyShopDesignPreset` conserva la foto de la portada, el ancho, el tamaño
   del logo y el CSS propio. No cambian cuántos productos por fila (eso es
   Apariencia).
4. **La foto de la portada** es un adjunto de la empresa (PNG, JPG, GIF, WebP
   o AVIF; nunca SVG — 400 `invalid_image`) y, para quien no es admin, pasa
   por `assertNewAttachable` (la regla de archivos de toda la app). Se sirve
   por la ruta de fotos de la tienda a 1600 px; la vista previa usa una URL
   firmada.
5. **CSS propio**: sólo un administrador lo cambia (403
   `custom_css_admin_only`); se guarda limpio (`sanitizePublicCss`) y se
   vuelve a limpiar al servir.
6. **El título y la descripción** de la tienda se editan en Estilo → Portada
   (siguen en `config.texts`).

**Addendum v0.1.423 — La tienda en su propio dominio, y sólo ahí en Google.**
Decisión del usuario: dominio propio "sólo para la tienda, y ahí con dominio
propio sí se podría indexar en Google". Todo lo demás de la app (y la tienda
en la dirección de la plataforma) sigue con `noindex` (ADR-S81).
1. **Modelo**: `shops.custom_domain` (migración 0126, índice único parcial) y
   el pedido pendiente en `shops.settings.domain_claim` — el MISMO ciclo de
   ADR-S17/SEC-32: se pide, queda pendiente, el TXT
   `_imagina-verify.<dominio>` lo activa y quien prueba ser dueño se lo lleva
   (de otra empresa, del equipo o del portal). Un dominio no se repite entre
   el equipo, el portal y las tiendas de la misma empresa, y nunca es el de
   la plataforma. Sólo un administrador lo pide, verifica o quita; el plan
   tiene que incluir `custom_domain` y `shop`. Endpoints
   `GET/PATCH/DELETE /shops/:id/domain`, `POST …/domain/verify`,
   `GET …/domain/dns` (bitácora `shop.domain_change`/`shop.domain_verified`);
   el operador lo ve en Plataforma → Dominios como tipo «Tienda» y recibe los
   mismos correos de ADR-S28.
2. **Host → tienda** (`DomainsService.resolveShopHost`, conexión base): sólo
   tiendas publicadas, sin suspender, de empresas sin archivar y con el plan.
   Se guarda en la caché pública (`shophost:<host>`, 30 s; 15 s lo que no es).
3. **Rutas en la raíz**, fuera del prefijo de Nest (`shop-site.routes.ts` →
   `ShopSiteService`): `/` (inicio), `/p/<nombre>-<id>` (producto; otra forma
   del nombre → 301 a la canónica con la consulta; no está → 410),
   `/sitemap.xml` (410 si la tienda no se deja indexar), `/robots.txt` (en un
   host que no es de una tienda, el de la plataforma) y `/_imagina/site` (el
   sondeo: `{ok, shop_id}`). En cualquier otro host `/`, `/p/…` y
   `/sitemap.xml` responden 404 al instante y el servidor web sirve la app
   (nginx `error_page`, Caddy `handle_response`): es un paso UNA vez por
   servidor (runbook de dominios), que la consola comprueba
   (`site_routing`: pide `/_imagina/site` por `APP_BASE_URL`).
4. **Lo que lee Google** (`siteHeadFor`, puro): título y descripción
   (`config.seo` — título ≤70, descripción ≤200, vacíos = los de la tienda),
   canónica, Open Graph y Twitter, JSON-LD (`OnlineStore`, `WebSite`,
   `Product` con `Offer`/`AggregateOffer`, precio, moneda, disponibilidad,
   SKU y categoría, `BreadcrumbList`) y el contenido en HTML (nombres, precios
   y enlaces) dentro de `#app`, que el cliente reemplaza al montar.
   `config.seo.index` apagado → `noindex, nofollow` y sin mapa del sitio. Las
   fotos pedidas por el dominio de una tienda indexable llevan
   `X-Robots-Tag: all`.
5. **El cliente en modo sitio**: abrir un producto empuja `/p/…` al historial
   (atrás vuelve al inicio), las tarjetas son enlaces reales y la CSP es la de
   la tienda (con las etiquetas del enlace directo si las tiene, acotadas a
   `/api/v1/public/` de ese origen).
6. **Los enlaces salen por el dominio sólo si ya abre ESA tienda**
   (`shopSiteUrl`: `/_imagina/site` por el dominio tiene que contestar con su
   id; 10 min en caché si responde, 2 si no): el DTO trae `site_url`,
   Compartir lo usa como enlace directo, y los correos de los pedidos y de
   «Mis pedidos» salen por ahí. Si no responde, la dirección de la plataforma
   como siempre. El código para insertar sigue saliendo de la app (o de la
   dirección rápida, ADR-S102).
7. **Editor**: sección «Dominio y Google» (tarjeta del dominio compartida con
   Ajustes → Marca, `DomainPanel` con `shop`; «Aparecer en Google» con el
   interruptor, título, descripción y la vista previa del resultado).

**Addendum v0.1.424 — La ficha del producto y una regla para el CSS de la
tienda.**

1. **Una clase, una regla base.** La página pública de la tienda es un solo
   bloque de CSS (`SHOP_CSS`) con clases cortas (`.s-*`). En v0.1.420 el
   cuadrito de las tareas de la descripción con formato se llamó `.s-check`,
   que ya era la etiqueta de las casillas del pago: su `width:17px` dejó la
   etiqueta de los términos en 17 px. Regla: la regla base de cada clase
   (la clase sola, fuera de un `@media`) va **una vez**; los ajustes van en un
   `@media` o con un selector más específico. Lo vigila
   `apps/api/test/shop-page-css.spec.ts`. Al nombrar una clase nueva,
   buscarla antes en `SHOP_CSS` y en `public-shop/main.ts`.
2. **Descripción corta**: papel `summary` del catálogo (texto o texto largo,
   hasta 600 caracteres en el catálogo público). Sale en la tarjeta
   (`display.show_summary`), arriba en la ficha, en el buscador y es lo
   primero que se usa como descripción para Google en el dominio propio.
3. **Diseño de la ficha** en `config.design.product` (lectura tolerante,
   sin migración: lo de antes es la clásica): `layout`
   (`classic` | `wide` | `stacked` | `compact` | `full`), `image_ratio`
   (`auto` | `square` | `portrait` | `landscape`), `image_fit`
   (`contain` | `cover`), `show_delivery` y `sticky_bar`. Viaja en
   `meta.design.product`; aplicar una plantilla de estilo no lo cambia. Con
   «como es la foto» el recuadro toma la proporción de la imagen (se mide al
   cargar y se recuerda por imagen) para que las flechas y la etiqueta queden
   sobre la foto, sin franjas. La pantalla completa no usa la animación del
   modal (que desplaza con `transform`).

**Addendum v0.1.425 — Los estilos del pago de la tienda.**

1. **Modelo** en `config.design.checkout` (`shopDesignCheckoutSchema`, lectura
   tolerante campo por campo, sin migración: lo de antes es el clásico):
   `layout` (`classic` | `split` | `steps` | `single`), `header`
   (`minimal` | `store`), `labels` (`above` | `inside`), `thumbnails`,
   `summary_open`, `trust` y `summary_color` (hex o null). Viaja en
   `meta.design.checkout`; aplicar una plantilla de estilo no lo cambia.
2. **El clásico no cambia**: el resto de los diseños se arma en el cliente
   (`cxFrame` en `public-shop/main.ts`) con los MISMOS bloques del formulario
   (datos, entrega, pago, notas, cupón, términos, captcha): sólo cambia dónde
   se ponen. Así lo que valida el servidor y la vista previa del editor es lo
   mismo en los cuatro.
3. **Clases propias `.s-cx-*`**: `.s-step` ya era el selector de cantidad
   (regla del addendum v0.1.424: una clase, una regla base). El fondo de la
   columna del pedido (`--s-cx-side` y su tinta, borde y miniatura) lo calcula
   `buildShopDesignCss` con el contraste asegurado (≥ 4.5); en «automático» el
   color elegido es el de la versión clara y la oscura usa su gris.
4. **Por pasos**: cada paso valida sólo sus campos (`validate(only)`), lo ya
   llenado queda en un resumen con «Cambiar», el captcha se monta recién en el
   paso del pago y, al enviar, si algo falta se vuelve al paso que lo tiene.
   En la vista previa del editor se avanza sin validar.
5. **Nombres adentro del campo** (`s-lbl-in`): la etiqueta se achica con
   `:focus-within`, una clase `s-has` que pone el cliente al escribir,
   `:has(select)` y el autocompletado del navegador; vale también en el
   clásico.

**Addendum v0.1.426 (ADR-S16) — El campo «Imagen» y las miniaturas de los
archivos.**

1. **«Imagen» no es un tipo nuevo**: es un campo `file` con
   `config.only_images = true` (`field-types/file-images.ts`, lectura
   tolerante: sólo `true` cuenta). Un tipo nuevo habría tocado filtros,
   importar, exportar, plantillas, migración de empresa y el asistente para
   lo mismo; con la marca todo eso sigue igual. La UI lo distingue con
   `fieldKindOf` (nombre, ícono, catálogo) y la casilla «Sólo imágenes» del
   campo Archivo lo activa.
2. **Qué es una imagen**: PNG, JPG, GIF, WebP y AVIF (`IMAGE_FILE_MIMES`).
   Nunca SVG (puede llevar script) ni HEIC/BMP. Al guardar un registro
   (`assertImagesInTx`) y al subir por un formulario público, un archivo
   NUEVO que no es imagen en un campo «Imagen» se rechaza (400 con el motivo);
   lo que el campo ya tenía se conserva.
3. **Miniaturas**: `GET /files/:id/signed?…&w=96|160|320|640` entrega la
   imagen achicada en WebP (`ImageThumbsService`, el mismo de la tienda). El
   ancho NO entra en la firma (no cambia qué archivo se ve, sólo su tamaño);
   un ancho fuera de la lista, `dl=1` o un archivo que no es imagen sirven el
   original como siempre. El tipo se confirma por los BYTES. Memoria con tope
   de 64 MB (LRU), pedidos iguales juntos y **como mucho 3 imágenes
   achicándose a la vez por proceso** (cada una se lee entera). Funciona con
   el almacenamiento propio de la empresa (ADR-S36).
4. **`thumb_url`** viaja en `GET /files?ids=` sólo para imágenes; la UI cambia
   el `w` según dónde la muestra (96 en la celda, 160/320 en la ficha, 640 en
   las portadas). En la fila, las imágenes van primero (un PDF subido antes
   no las esconde) y en la celda se corta después del primer archivo con
   nombre.
5. **Portal**: el portal recibe URLs firmadas sin el tipo del archivo, así que
   la miniatura sale sólo en los campos «Imagen»; un campo Archivo común
   sigue con «Descargar archivo».

**Addendum v0.1.427 (ADR-S16) — La app no es un servidor de imágenes para
otros sitios.** Pedido del usuario: "si una lista no es pública no puede
generar una URL pública de la imagen… sólo debe servir para lo público como la
tienda… pero no para ser insertadas en otros sitios web y que puedan llegar a
usar esta app como una CDN de imágenes". Tres clases de URL de archivo:

1. **De la app y del portal → atadas a la sesión.** `FileBindingInterceptor`
   (en `FilesController`, `PortalController` y la vista previa de la tienda)
   deja la sesión del pedido en un `AsyncLocalStorage`, y
   `FilesService.signedUrl` la toma de ahí: la URL lleva `&b=<etiqueta>` (un
   resumen SHA-256 de la sesión, no la sesión) y la etiqueta entra en la
   firma. `GET /files/:id/signed` exige que el pedido traiga una credencial
   (cookie de la app, cookie del portal o `Authorization`) con ese resumen y
   que la sesión siga viva (`SessionService.peek`): copiada a otro navegador,
   404; cerrar sesión deja de servirlas. Como la cookie es `SameSite=Lax`, una
   página de otro sitio tampoco la puede mostrar aunque el visitante tenga la
   sesión abierta. Costo por imagen: una HMAC y un `GET` de Redis (no la base).
2. **De lo público → se ven en su página, no sueltas en otra.** La tienda, un
   formulario, la agenda, una lista o un tablero publicados piden sus imágenes
   desde su propia dirección (también insertados en un sitio: el marco es
   nuestro). `common/hotlink.ts` corta el pedido que hace una página de OTRO
   sitio para mostrarlo adentro: `Sec-Fetch-Site: cross-site` con un destino
   que no es una navegación → 403 `no-store` (en un navegador viejo sin Fetch
   Metadata decide el `Referer`). Abrir el enlace sigue funcionando. Además
   `Cross-Origin-Resource-Policy: same-site`. Vale para `/files/:id/signed`,
   las fotos de la tienda (`/public/s/:token/img/…`, que antes mandaban
   `cross-origin`) y el logo del widget.
3. **De un correo → se ven en cualquier programa, con tope.** Una URL que dura
   más de 2 días (`MAIL_URL_MIN_TTL`) es de un correo o un mensaje (el logo de
   una confirmación, 30 días; una imagen del editor de correos, 5 años) y
   nunca se ata a una sesión. Un programa de correo puede pedirla como
   "otro sitio", así que no se corta por origen: los pedidos de un navegador
   (`Sec-Fetch-Dest: image`) cuentan en Redis y pasados
   `MAIL_IMAGE_LOADS_PER_MINUTE` (60) por archivo y minuto responden 429; los
   proxies de Gmail, Outlook y Apple no cuentan. Se guardan un año en el
   navegador, nunca se achican (Outlook no lee WebP) y la imagen tiene que
   pesar menos de 3 MB (`email_image_too_large`).
4. **Dirección fija para la app** (`GET /files/:id/view?t=<empresa>[&w=]`):
   las imágenes de la ficha diseñada y de los bloques de contenido de los
   tableros usaban `/files/:id/download`, que exige el header `X-Tenant-Id`
   que una `<img>` no manda — respondían 400 y no se veían. La ruta nueva
   recibe la empresa en `?t=` (`@AllowTenantQuery`, sólo GET; la sesión sigue
   siendo la cookie), revisa el acceso y redirige a la URL atada a la sesión.

Las páginas públicas no corren dentro de una sesión: sus URLs nunca quedan
atadas, aunque las arme un pedido de alguien con la app abierta. El
interceptor se aplica sólo donde la respuesta es para el navegador de quien
pide (nunca en lo que se guarda en la caché pública).

**Addendum v0.1.428 (ADR-S103) — Tocar la vista previa de la tienda lleva al
ajuste; las fotos de los productos con su forma, esquinas y borde.** Pedidos
del usuario: "que el usuario al hacer click en el editor de la tienda pueda ir
de una al ajuste de ese elemento" y "de las imágenes también sería bueno poder
controlar los bordes y la relación de aspecto".

1. **Un mapa compartido** (`packages/shared/src/schemas/shop-edit-targets.ts`,
   sin zod porque lo importa el cliente de la página): cada parte de la tienda
   (`header`, `image`, `price`, `buy`, `cx-pay`…) → su etiqueta, la sección
   del editor y el `data-tour` del bloque del panel. Un test del front exige
   que cada `tour` exista en el código del editor.
2. **La página pública, sólo en la vista previa** (`BOOT.preview`), marca las
   partes (`data-pv` en el checkout; el resto por selectores en `PV_MARKS`,
   del más específico al más general), dibuja un recuadro y una etiqueta fija
   («Foto · Estilo») al pasar el mouse y, con un clic en fase de captura,
   avisa `imb-shop-edit` sin navegar. Los controles de formulario, la galería,
   los pasos del pago y la cantidad pasan de largo (`PV_PASS`), así la vista
   previa se puede llenar igual. La página publicada no lleva nada de esto.
3. **El editor** abre la sección, baja hasta `[data-tour]` dentro del panel y
   lo marca un momento (`imcrm-jump-flash`, sin movimiento con «reducir
   movimiento»). La barra de la vista previa trae «Tocar para editar»
   (el de entrada) / «Navegar» (`imb-shop-edit-mode`).
4. **Fotos** en `config.design.images` (lectura tolerante, sin migración; una
   tienda de antes se ve igual): esquinas (`inherit` = las de las tarjetas,
   rectas, suaves, redondas, círculo), borde 0-6 px y su color, margen dentro
   de la tarjeta, sombra y el color detrás de la foto. `buildShopDesignCss`
   emite `--s-img-*` sólo si cambiaron y `shopDesignClasses` las clases
   `s-img-*` del `<body>`; el círculo fuerza 1:1 en la vitrina y el margen. El
   borde es un `::after` encima de la foto, así no cambia su tamaño. Las
   plantillas de estilo conservan las fotos.
5. **Formas**: la de la vitrina sigue en `config.display.image_ratio` y la de
   la ficha en `config.design.product.image_ratio` (la ficha además «como
   es»); las dos suman alta 2:3, de cámara 3:2 y panorámica 16:9. Los ajustes
   de las fotos se mudaron de Apariencia y de «Ficha del producto» a
   **Estilo → Fotos de los productos**, con un dibujo de cada forma.

**Addendum v0.1.429 (ADR-S103) — Unidades de venta.** Pedido del usuario:
"el usuario debe poder decir las unidades, mínimo y de a cuánto; debe poder
decidir todo del producto en sí".

1. **Por producto, en columnas**: cuatro papeles nuevos del catálogo
   (`unit` texto o selección; `qty_min`, `qty_max`, `qty_step` número). Una
   celda vacía es lo de siempre (por unidad, desde 1, de a 1); sin mínimo, el
   mínimo es el paso; un máximo menor que el mínimo se ignora. Una variante
   hereda de su producto cada dato que deja vacío (el catálogo y el servidor
   leen el dato crudo del padre, así resuelven igual). «Crear las columnas»
   (`POST /shops/:id/unit-columns`, `manage_lists` + `manage_fields`, bitácora
   `shop.unit_columns`) las arma con 3 decimales y las elige.
2. **Reglas puras** en `packages/shared/src/schemas/shop-units.ts`, sin zod
   porque las importa el cliente de la página: cantidades válidas = mínimo +
   k·paso hasta el tope (máximo, stock y `SHOP_MAX_QTY` = 10.000), en milésimas
   enteras (hasta 3 decimales); `snapShopQty` lleva cualquier cantidad a la
   válida más cercana y `computeShopCart` marca la línea `adjusted` si la
   cambió. El texto de la unidad (plural en español, abreviaturas sin plural,
   «mes/meses» a mano) también vive ahí.
3. **El servidor manda**: un pedido con una línea `adjusted` responde 409
   `shop_cart_changed` con el carrito corregido (el total que se ve es el que
   se cobra). El stock se descuenta y devuelve con `roundShopQty`. La línea
   del pedido guarda `unit`; la lista de líneas tiene la columna **Unidad**
   (`line_fields.unit`, con candado) y la cantidad con 3 decimales —
   `ensureLineUnitColumn` la agrega a una tienda de antes cuando elige una
   unidad.
4. **La página**: «$ X / hora», la regla en una frase en la ficha, el
   selector que sube de a lo elegido y acepta lo escrito (con el formato de la
   empresa), la unidad en el carrito, el pago, el pedido, el correo y el
   mensaje de WhatsApp, y en el JSON-LD (`UnitPriceSpecification`). Para
   Google Ads y Meta una cantidad con decimales viaja como 1 unidad al
   subtotal de la línea. En el contador del carrito una línea con unidad
   cuenta como 1.

**Addendum v0.1.430 (ADR-S103) — Lo que se pide al pagar y preguntas
propias.** Pedido del usuario: "no veo forma donde añadir más campos al
formulario del checkout de la tienda ni tampoco decidir cuál es opcional u
obligatorio".

1. **Datos fijos con modo**: el nombre y el correo se piden siempre (al
   correo llega la confirmación, «Mis pedidos» lo usa y es la clave del
   cliente); la dirección y la ciudad las decide la forma de entrega. El
   celular, el documento y las notas tienen `ask_phone|ask_document|ask_notes`
   = `hidden | optional | required` y un nombre propio en `checkout.labels`
   («WhatsApp», «RUT»). Lo guardado antes se lee igual: `ask_notes` booleano
   pasa a `optional`/`hidden` y el celular arranca opcional. Un dato que no se
   pide no se guarda aunque el navegador lo mande.
2. **Preguntas propias** (`checkout.questions`, hasta 12, sin migración): id
   estable, texto, tipo (`text | textarea | number | select | checkbox |
   date`), opcional u obligatoria, ayuda, ejemplo, opciones (lista, hasta 30,
   sin repetidas sin tildes ni mayúsculas), **dónde va** (`you` con «Tus
   datos», `delivery` sólo si la entrega pide dirección, `end` antes de pagar)
   y `field_id`: la columna de «Pedidos». A la página pública viajan sin la
   columna y sin las incompletas (`publicShopCheckoutFields`).
3. **Reglas puras** en `packages/shared/src/schemas/shop-checkout-fields.ts`
   (sin zod: las importa el cliente de la página): `cleanShopAnswer(s)`
   (números con el formato de la empresa, fechas reales, opción de la lista
   sin tildes, largos), `shopQuestionAsked`, `shopAnswerText`, `shopPhoneOk`.
   La página valida con ellas y el servidor vuelve a validar con las mismas:
   un error responde 400 `shop_answer` con `data.question`, que la página usa
   para marcar la pregunta (en «Por pasos», vuelve al paso de la pregunta).
4. **Columnas**: al guardar, la tienda crea en «Pedidos» la columna de cada
   pregunta sin columna (`ensureQuestionColumns`, con el tipo que le
   corresponde — lista con sus opciones —) y le suma a una columna de lista
   las opciones nuevas. Nunca toma una columna de la propia tienda ni la de
   otra pregunta. Las columnas de las preguntas no llevan candado: son
   columnas de la empresa.
5. **El pedido** guarda cada respuesta en su columna (una lista, por el valor
   de su opción) y, en palabras, en `shop_orders.customer.answers`, que usan el
   correo de confirmación («Lo que nos contaste») y el mensaje de WhatsApp.

### ADR-S104 — El servidor se repara solo y avisa: guardián root, avisos al operador y latido externo (v0.1.431)

**Contexto.** Una caída real: al re-emitir el certificado de un dominio en
ServerAvatar, el panel REESCRIBIÓ el archivo de Nginx de la app con su
plantilla PHP (`try_files … /index.php`) y la app quedó en «403 Forbidden».
Nada dentro de la app podía arreglarlo: el API corre como un usuario sin
privilegios y Nginx es de root; hubo que entrar por SSH. Y, en general, lo que
fallaba fuera de las peticiones (una copia que no salía, Drive que pedía
reconectar, una actualización que no se instaló, el certificado por vencer) no
le avisaba a nadie: se descubría entrando a la consola.

**Decisión.**
1. **Un guardián de root, separado de la app** (`deploy/guardian/`): un script
   bash con un timer de systemd cada minuto (y un `.path` que lo dispara al
   instante cuando hay un pedido). Revisa la app (`/health/live` por
   127.0.0.1), el contenedor de Postgres, Redis, Nginx/Caddy, la entrada por el
   dominio (forzada a 127.0.0.1 con `--resolve`, y por DNS si no) y el disco, y
   repara con límites por hora: arranca lo detenido, reinicia la app (3/h) o —
   si la versión tiene menos de 30 minutos — vuelve UNA vez a la anterior,
   repone el Nginx de ServerAvatar (`serveravatar-nginx.sh`, 6/h) y libera
   espacio sin tocar datos. Durante una actualización (symlink de menos de
   2 minutos) no hace nada. Se instala UNA vez (`deploy/install-guardian.sh`,
   detecta dominio, puerto, contenedor, Redis, usuario del API y modo del
   servidor web) y se vuelve a correr si la consola dice que hay una versión
   nueva (`GUARDIAN_VERSION` en shared vs. la del informe).
2. **La app no le da órdenes a root.** Sólo lee su informe
   (`status.json` + `events.jsonl` en `GUARDIAN_DIR`) y, con «Reparar ahora»,
   escribe un archivo VACÍO en `requests/` (del usuario del API, 0700) que el
   guardián borra sin leer. No hay forma de pasarle un comando.
3. **Avisos al operador** (`PlatformAlertsService`, Redis `palert:open` +
   `palert:log`): un aviso abierto manda correo a `PLATFORM_SUPERADMINS` al
   abrirse, recuerda cada N horas si sigue igual, vuelve a avisar si sube de
   gravedad y, al cerrarse, manda «Ya está bien»; «Ya lo vi» lo cierra y la
   misma clave no vuelve por 30 días. Los avisos de algo que pasó (lo que
   reparó el guardián) van en un correo por tanda.
4. **La vigilancia en su propia cola** (`platform-watch`, cada minuto): los
   eventos del guardián, que siga vivo y actualizado, la entrada por el dominio
   (con el guardián al día usa lo que él vio; sin él, la app se prueba por su
   dirección pública, 3 fallos seguidos); cada 15 min las copias (fallida, más
   de 36 h, apagadas, sin salir del servidor), Drive, la última actualización y
   el WAL; cada 6 h el certificado del dominio (14 días aviso, 3 urgente). No
   va en la cola del actualizador porque ahí corren de a uno trabajos de media
   hora y el latido se atrasaría. Lo que ya avisaba por su cuenta (el WAL y el
   disco, la subida a Drive) sólo se refleja en el panel, sin un segundo correo.
5. **Latido externo** (`platform:monitoring`, viaja en el snapshot): un GET
   por minuto a la URL de heartbeat (Better Stack, Healthchecks.io…) mientras
   todo está bien; si la base no responde, la app no abre por el dominio o el
   disco está lleno, `…/fail` en los servicios que lo entienden y, si no,
   silencio. Es lo único que avisa cuando el servidor entero está apagado.

**Consecuencias.** Una caída como la del 403 se repara en 1-3 minutos sin
consola y llega un correo que dice qué pasó. Un paso de root por servidor
(instalar el guardián) y un monitor externo configurado por el operador.
Límites: si el API está caído la app no puede mandar correos (para eso el
latido externo); el guardián no sabe arreglar un Nginx hecho a mano (sólo lo
reinicia) y no repara lo que requiere decisiones (una migración que falla, un
certificado que el panel no renueva). Runbook: `docs/runbook-guardian.md`.

**Addendum v0.1.432 — reparar sin la app: comandos por SSH y página de rescate.**
El guardián repara solo, pero cuando hace falta una mano (una caída que no
supera sus límites, una vuelta atrás decidida por el operador) la única salida
era la consola, con comandos largos. Ahora hay dos, ninguna depende de la app:

1. **Comandos por SSH** (`/usr/local/bin`, como root): `imagina-estado`
   (`--check --human`: dice en palabras lo que ve y no toca nada, ni siquiera
   `status.json`), `imagina-reparar [reiniciar|version-anterior|espacio]`
   (`--force`/`--restart`/`--rollback`/`--cleanup`: lo pedido a mano salta los
   límites por hora) e `imagina-rescate [clave|apagar|encender]`. Son atajos al
   mismo guardián: lo que hacen queda en sus eventos (`manual_*`) y llega por
   correo como «Se hizo lo que pediste en el servidor».
2. **Página de rescate** (`imagina-rescue.mjs`, node sin dependencias, puerto
   propio 8899 por defecto, `--puerto` / `--sin-rescate` en el instalador). No
   pasa por la app ni por Nginx. Arranca como root SÓLO para leer el
   certificado del dominio y abrir el puerto, y enseguida `setuid` a
   `imagina-rescue` (systemd: `ProtectSystem=strict`, sólo escribe en
   `$STATE/rescue`). **No ejecuta nada**: deja un archivo vacío cuyo NOMBRE es
   el pedido (`repair-`/`restart-`/`rollback-`/`cleanup-`) en
   `$STATE/rescue/requests` y el guardián lo hace; un pedido con nombre de
   acción en la carpeta de la APP sólo adelanta la revisión (la app no pide
   vueltas atrás). Clave en scrypt (`rescue.conf` de root, 0600), sesión HMAC
   en cookie `HttpOnly`/`Secure`/`SameSite=Strict` de 2 h, token en cada
   formulario, `Sec-Fetch-Site`/`Origin` del mismo sitio, 5 claves equivocadas
   bloquean la IP 15 min, sin JavaScript y CSP `default-src 'none'`. Quién
   entra lo anota la página en `audit.jsonl` (lo único que puede escribir), el
   guardián lo pasa a sus eventos tomando sólo campos con forma conocida, y la
   app manda un correo **cada vez** («Entraron a la página de rescate»). El
   certificado lo busca el guardián en cada vuelta (`nginx -T`, almacén de
   Caddy, `/etc/letsencrypt`; si no, uno propio) y reinicia la página cuando
   se renueva; la vigila y la levanta si se cae (aviso propio, no crítico).
   Lo último que dijo la app (`journalctl`, sin lo que va después de `?` en
   las direcciones) queda en `app-log.txt` para leerlo desde la página.

`GUARDIAN_VERSION` pasa a 2: la consola avisa para volver a correr el
instalador (no se actualiza solo a propósito: sería root ejecutando código que
el usuario de la app puede escribir). El puerto se abre una vez en el firewall
del panel/proveedor. Runbook: `docs/runbook-guardian.md` §1.1 y §1.2.

**Addendum v0.1.435 — dos procesos: la app y los trabajos en segundo plano.**
Hasta acá un solo proceso de node atendía a las personas y corría las colas
(BullMQ), los relojes (`setInterval`) y los barridos: un trabajo pesado le
robaba tiempo a las pantallas y una caída de ese proceso se llevaba todo. Ahora
el papel lo decide `IMAGINA_ROLE`, que sólo ponen las unidades de systemd:

- `api` (`imagina-api`, con un drop-in `10-imagina.conf`): atiende y **no**
  registra workers, schedulers ni relojes de segundo plano
  (`workersEnabled()` en `redis/queue-runtime.ts` es la única puerta, y los
  `setInterval` de los volcados de estadísticas, retención, importaciones,
  suscripciones y cobros la consultan).
- `worker` (`imagina-worker`): corre todo eso y escucha sólo en
  `127.0.0.1:IMAGINA_WORKER_PORT` (3901) para que el guardián le pregunte por
  `/health/live`. Vigila el enlace `current` (`common/release-watch.ts`) y, si
  apunta a otra versión, sale con 75 y systemd (`Restart=always`) lo levanta
  con el código nuevo.
- Sin papel = `all`: un solo proceso y manda `WORKERS`, como antes.

El instalador del guardián los separa si hay al menos 1,5 GB de RAM
(`--un-proceso` / `--procesos-separados`, se recuerda), deja `KillMode=process`
en la app (los scripts de actualizar y restaurar sobreviven al reinicio) y un
sudoers validado con `visudo` que sólo permite `systemctl restart|start|stop`
de esos dos servicios. `finalize.sh` reinicia el proceso de los trabajos AL
FINAL (puede estar corriendo dentro de su cgroup) y `snapshot-restore.sh` lo
detiene antes de tocar la base y lo arranca al terminar. El guardián
(`GUARDIAN_VERSION` = 3) lo reinicia tras 2 minutos sin responder (3/h, no
durante una actualización) y la app avisa por correo **directo** (sin pasar
por la cola, que justamente está parada) si no ve ningún worker 3 minutos.
Diagnóstico muestra «Procesos separados» o «Un solo proceso». Runbook:
`docs/runbook-guardian.md` §1.3.

En la misma versión, los errores de las **pantallas** (lo que falla en el
navegador) llegan a Plataforma → Diagnóstico: `POST /client-errors` (público,
20 por IP y minuto, 600 en total), agrupados en Redis (`diag:cerr`, 14 días,
200 grupos) sin datos de la persona — ni IP, ni usuario, ni la consulta de la
dirección, ni el dominio en el stack.

### ADR-S105 — API pública REST con tokens: la misma API de la app, por lista blanca (v0.1.441)

**Contexto.** El primer módulo del plan aprobado el 2026-11-18 (G1): que n8n,
Make, Zapier o un programa propio lean y escriban listas y registros. Hasta
acá la API REST sólo aceptaba la sesión del navegador, y los tokens
personales (ADR-S21 fase 3) servían sólo para el MCP.

**Decisión.**
- **No hay una API paralela.** Un token de la API abre las MISMAS rutas que
  usa la app, pero sólo las de una lista blanca exacta (`API_TOKEN_ROUTES`,
  comparada contra el patrón del router con `routePath`): listas, campos,
  vistas, registros (uno, en lote, descripción), comentarios, búsqueda,
  archivos, personas y equipos, más `GET /whoami`. Validación, ACL por lista,
  campos ocultos, papelera, actividad y automatizaciones son los de siempre.
  Lo que no está (borrar listas o campos, miembros, ajustes, cobros,
  plataforma) responde 403 antes del controller.
- **Tokens con uso.** `personal_access_tokens.use` = `mcp` | `api`
  (migración 0128); los de antes son `mcp` y nunca ganan acceso REST, y un
  token de la API no entra al MCP. Capacidad nueva `use_api` (admin; un rol
  propio puede sumarla). Alcance `read` = sólo GET/HEAD; `full` = además
  POST/PATCH/DELETE de la lista.
- **El token es de una persona en una empresa**, resuelto EN VIVO en cada
  pedido (rol, rol propio, equipos, plan con el módulo `api`, cuenta activa,
  no `client` ni `guest`). TenantGuard toma la empresa del token y rechaza un
  `X-Tenant-Id` distinto.
- **Freno propio** en Redis: 300/min por token y 1.200/min por empresa, con
  `X-RateLimit-*` y 429 + `Retry-After`; falla abierto sin Redis.
- **Documento OpenAPI 3.1** (`GET /openapi.json`, público) armado con los
  schemas zod de `packages/shared`; un test exige que cubra exactamente la
  lista blanca.
- **Ajustes → API** (admins o `use_api`): crear con nombre, alcance y
  vencimiento, el secreto una sola vez, ejemplos con la dirección real y el
  token, el documento y revocar.

**Consecuencias.** Sumar una ruta a la API es agregarla a la lista blanca (y
al documento: el test lo obliga). Los webhooks de eventos (v0.1.442) y la app
de n8n (v0.1.443) se apoyan en estos tokens. Detalle para quien integra en
`docs/api.md`.

**Addendum v0.1.442 — webhooks de eventos.** El camino inverso: la app le
AVISA a otro programa con un POST firmado.
- **Suscripción** (`webhook_subscriptions`, migración 0129, RLS): dirección
  https pública (sin usuario:contraseña; `resolvePublicHost`), eventos
  (`record.created`, `record.updated`, `record.deleted`, `form.submitted`,
  `payment.received`), listas (o todas las que ve quien la creó), secreto
  `whsec_…` cifrado con `SECRETS_KEY` (se ve una vez; rotarlo lo invalida al
  instante). Es de la EMPRESA pero actúa como quien la creó: la arma un admin o
  quien tiene `use_api`, por Ajustes → API o por la API con un token `full`
  (queda `source: 'api'`). Tope de 25 por empresa.
- **Emisión sin acoplar**: `EventWebhookHub` (global, como `NotifyHub`); el
  despachador de automatizaciones emite creado/cambiado/formulario/pago y
  `RecordsService.remove` el borrado con una foto de la fila. El servicio lee
  las suscripciones activas de un caché en Redis (`whsubs:v1:{tenant}`, 10 min,
  se borra al cambiar algo) e inserta una entrega por suscripción
  (`webhook_deliveries`); la red nunca corre dentro de la transacción del cambio.
- **Entrega durable en Postgres**: un `drain` toma lo vencido con
  `FOR UPDATE SKIP LOCKED` y un plazo de 2 min, de a 50 y 8 a la vez; arma el
  cuerpo en el primer intento con el acceso VIGENTE de quien creó la
  suscripción (membresía, cuenta activa, plan con `api`, `use_api`; ACL por
  lista, alcance del rol y campos ocultos), y lo conserva para los reintentos
  (mismo `X-Webhook-Id`). Firma `t=<s>,v1=HMAC-SHA256(secreto, "t.cuerpo")`.
  Reintentos a 1 min, 5 min, 30 min, 2 h, 6 h y 12 h ante red/408/429/5xx; un
  4xx falla; 410 pausa; 20 intentos fallidos seguidos pausan y abren un
  Problema (fuente `webhook`). La cola `event-webhooks` sólo despierta: un
  evento empuja un `drain` (dos ids para que uno que llega mientras se manda
  otro no espere al tic) y un tic cada 30 s levanta reintentos y cortes.
- **Lo que no**: no viaja al migrar una empresa (como los tokens); el historial
  de entregas se guarda 30 días; no hay webhooks del portal ni de la tienda
  (la tienda ya avisa por sus pedidos, que son registros).

**Addendum v0.1.443 — la app de n8n.** Un paquete de nodos de la comunidad de
n8n (`n8n-nodes-imagina-base`, en `integrations/n8n/`, MIT) sobre la API y los
webhooks de arriba: no hay nada nuevo en el servidor más allá de repartirlo.
- **Nodos**: la credencial (dirección de la app + token; «Test» llama a
  `/whoami`), un nodo de **acciones** (registro: crear, leer, buscar con texto,
  filtro y subtareas, cambiar, borrar; comentario: agregar y listar; lista:
  listar) con los campos de la lista elegida cargados de `/fields`
  (`resourceMapper`), y un **disparador** que al activar el flujo crea su
  webhook (`POST /webhooks`, `source: 'api'`) con la dirección de n8n y lo
  borra al desactivarlo, comprueba la firma de cada aviso (401 si falla) y
  contesta el «ping» sin correr el flujo. Valores en palabras: opción por su
  etiqueta, números al estilo de cada país (`parseLooseNumber`), fechas de n8n.
  Sirve como herramienta de los agentes de IA de n8n (`usableAsTool`).
- **Distribución sin depender de npm**: el release arma el paquete (`npm ci`,
  build, tests, `npm pack`) y lo deja en el bundle
  (`integrations/n8n/n8n-nodes-imagina-base.tgz` + su `package.json`); cada
  servidor lo reparte en `GET /public/n8n` (versión y dirección de descarga) y
  `GET /public/n8n/n8n-nodes-imagina-base.tgz` (público: el paquete no lleva
  secretos), así `npm install <dirección>` en `~/.n8n/nodes` instala la
  versión que habla con ESE servidor. Además se adjunta al release de GitHub y
  se publica en npm si existe el secreto `NPM_TOKEN` (n8n en la nube sólo deja
  instalar nodos verificados: ahí sigue el nodo HTTP Request con el token).
- **CI**: un paso compila, prueba y arma el paquete en cada PR.
- Probado contra n8n 2.48 de verdad (las 8 operaciones, y el disparador:
  registra, recibe firmado, rechaza firma falsa, reinicia sin duplicar, borra
  al despublicar).


### ADR-S106 — Duplicados: reglas por lista, aviso al crear y fusión que mueve todo (v0.1.445)

**Contexto.** Idea A14 del banco, del plan aprobado el 2026-11-18. Un cliente
que se registra dos veces, un formulario repetido o el mismo Excel importado
otra vez llenan una lista de registros repetidos; hasta acá sólo se podía
borrar uno a mano y perder lo que tenía (comentarios, facturas vinculadas).

**Decisión.**
- **Reglas por lista** en `lists.settings.duplicates`
  (`{enabled?, warn_on_create?, rules?: [{fields: number[]}]}`, sin
  migración de esquema). Sin reglas propias se SUGIEREN: cada correo, cada
  teléfono y cada texto que suena a documento o código (NIT, cédula, SKU…);
  si no hay ninguno, el título. Hasta 5 reglas de hasta 3 campos (todos tienen
  que coincidir). Tipos elegibles: texto, correo, teléfono, enlace, número,
  fecha, selección e ID automático. Lectura tolerante
  (`readDuplicateSettings`): un campo borrado o de otro tipo se descarta.
- **Una clave por valor, igual en JS y en SQL** (`duplicateKey` en shared,
  `duplicateKeyExpr` en la API): sin mayúsculas, espacios ni acentos; el
  teléfono por dígitos con y sin indicativo; documentos sólo letras y números.
  Un test compara las dos sobre Postgres (también acentos con musl).
- **Grupos en SQL** por regla y unión de las reglas con union-find; «No son
  duplicados» se guarda por pares (`record_duplicate_dismissals`, migración
  0130, RLS) y separa a quienes nunca coincidieron de a dos (hasta 12
  registros por grupo). Todo con el acceso de quien mira
  (`RecordsService.readScoped`): una regla que usa un campo oculto para su rol
  no se aplica (`hidden_rules`).
- **Fusionar** (`RecordMergeService`, 2 a 10 registros de primer nivel, en una
  transacción): el que queda conserva lo elegido campo por campo (o «juntar
  todos» en selección múltiple, equipos múltiples y archivos; un campo vacío
  se llena solo); los demás van a la papelera y TODO lo que colgaba de ellos
  pasa al que queda — comentarios, vínculos en los dos sentidos (sin vincular
  el registro consigo mismo), subtareas, checklists, tiempo, recordatorios,
  seguidores, cobros, suscripciones, accesos al portal, tickets, mensajes,
  autorizaciones de datos… Cada tabla con FK a `records` está clasificada en
  `merge-plan.ts` (mover, mover con regla de conflicto, se queda como
  historia del que se va, o impide fusionar) y un test falla si aparece una
  columna nueva sin clasificar. Impiden fusionar: una cita de la agenda, un
  pedido de la tienda, dos suscripciones vivas, una lista espejo, una subtarea
  o no poder borrar.
- **Se deshace** desde el aviso o el historial de ediciones masivas (tipo
  `merge`, un revertidor registrado): devuelve los registros de la papelera y
  regresa cada fila movida y los valores del que quedó. Actividad
  `record_merged` en los dos lados y bitácora `records.merge`.
- **Interfaz**: «Personalizar vista → Buscar duplicados» (panel con reglas,
  grupos, Fusionar y No son duplicados), «Fusionar» en la barra de selección,
  aviso «Posible duplicado de…» en la ficha (modal, página y ficha diseñada) y
  aviso mientras se escribe en el alta (`POST …/duplicates/check`, con
  debounce). Quién: verlos, quien ve registros; marcar «No son», quien edita;
  fusionar, quien puede borrar; cambiar reglas, `manage_lists`.

**Consecuencias.** Una tabla nueva con FK a `records` tiene que entrar en
`merge-plan.ts` (el test lo obliga). La fusión no cruza listas ni sincroniza
con WooCommerce o WordPress (en sus listas no se ofrece).

### ADR-S107 — Firma electrónica propia de documentos (v0.1.446)

**Contexto.** Idea D6 del banco, del plan aprobado el 2026-11-18. Las empresas
ya arman contratos, cotizaciones y actas en PDF (ADR-S35) pero los mandaban a
firmar por fuera (imprimir, escanear o DocuSign). Se eligió la firma PROPIA
(recomendada en el banco) en lugar de integrar DocuSign: sin costo por firma,
con la marca de la empresa y sin otra cuenta.

**Decisión.**
- **Firma electrónica simple** (Ley 527 de 1999, Decreto 2364 de 2012), no
  firma digital certificada. Lo dicen la página de firma, el correo, la
  casilla que se acepta y la constancia.
- **La solicitud** (`signature_requests` + `signature_signers`, migración
  0131, RLS): un PDF de un registro —una plantilla de documento de la lista
  (se arma y, si numera, emite su número) o un PDF de un campo Archivo— que
  firman de 1 a 10 personas, **a la vez o en orden**. El PDF se COPIA como
  adjunto propio al pedir la firma (FK `RESTRICT`) y se guarda su huella
  SHA-256: lo que se firma no cambia aunque el registro o el archivo cambien.
- **Enlace personal** `firmante-HMAC(empresa, solicitud, firmante, versión)`
  (40 hex, comparación en tiempo constante); **anular** sube `link_version` y
  los enlaces viejos responden 404 al instante. Página pública en el SPA
  (`/firmar/<token>`, sin sesión, fuera del router) que habla con
  `/api/v1/public/sign/:token` (ver, PDF, código, firmar, no firmar), con la
  marca y el tema de la empresa; freno por IP en Redis.
- **Identificación**: «código por correo» (recomendado, por defecto: 6
  números, 10 minutos, 5 intentos, 5 envíos por hora, se consume al firmar) o
  «sólo el enlace». La firma se dibuja o se escribe (PNG validado), con el
  nombre y la aceptación del texto de consentimiento.
- **Al firmar todos**, en una transacción: la constancia (pdfmake con datos
  ya resueltos, armada en el hilo aparte de los PDF de v0.1.439) —documento, huella,
  código de verificación con QR, y por persona su firma, cuándo, cómo se
  identificó, IP y navegador, y lo que aceptó— se agrega al final y cada
  página del original lleva un sello al pie (pdf-lib). El PDF firmado queda
  como adjunto; después, **sin deshacer la firma si falla**, «Cuando firmen
  todos…» lo suma a un campo Archivo, pone un estado de selección y la fecha.
  A todos les llega el PDF firmado adjunto (hasta 8 MB; si pesa más, el
  enlace de verificación).
- **Verificación pública** por código (`/api/v1/public/sign/verify/:code`,
  HTML del servidor, `noindex`): estado, firmantes, fechas y la huella.
- **Vencimiento y recordatorios** (cola `signature-tasks`, cada 10 min):
  vence la solicitud al plazo elegido (3-90 días) y recuerda a quien no firmó
  cada N días (máx. 3).
- **Ficha**: sección «Firmas» (clásica, página y diseñada) con estado por
  persona, copiar enlace, reenviar, ver, descargar y anular con motivo;
  «Pedir firma» también desde el menú «Generar PDF». Actividad
  `signature` (pedido, abrió, firmó, no firmó, completado, anulado, vencido),
  aviso `signature` a quien pidió la firma (campana, correo y push por
  defecto) y bitácora. Permisos: pedir/anular = editar el registro; ver =
  ver el registro; módulo `documents` del plan.
- Los PDF original y firmado no se pueden quitar del registro mientras la
  solicitud exista (`file_is_signature_document`); la papelera los
  conserva; borrar la empresa limpia las tablas; migrar una empresa NO lleva
  las solicitudes (enlaces y verificación son del servidor), sí los PDF
  firmados guardados en campos.

**Consecuencias.** Siguen en v0.1.447: disparador «Cuando se firma un
documento», acción «Pedir firma», firmar desde el portal, código por WhatsApp
o SMS, verificar subiendo el PDF, asistente/MCP y evento de webhook.

**Addendum v0.1.447 — automatizaciones, portal, verificar con el archivo y
asistente/MCP.**

- **Disparador «Cuando cambia una firma»** (`signature_event`) y **acción
  «Pedir firma de un documento»** (`request_signature`), con las reglas puras en
  `packages/shared/src/schemas/signature-automations.ts` (lectura tolerante,
  validación al guardar, resúmenes y variables `{{firma.*}}`). El disparador
  filtra por evento (se pidió, alguien firmó, firmaron todos, no quiso firmar,
  venció, se anuló) y por plantilla; `{{firma.firmante}}` es el nombre con el que
  firmó la persona. La acción arma el PDF dentro de la corrida (mismo servicio
  que la ficha: plantilla o campo Archivo, firmantes por variables, orden,
  verificación, `on_complete` por slug) y deja `{{firma.enlace}}` para los pasos
  siguientes; «Probar» la simula sin crear nada. Las condiciones de cada paso
  pueden mirar `firma.*`. La firma sigue siendo de quien la pide (la
  automatización corre con el acceso de su autor) y un fallo de la acción no
  rompe la corrida entera.
- **Evento de webhook** (`signature.signed|completed|declined`) con estado,
  `estado_clave`, código y `verify_url`; **nunca** los enlaces personales de
  firma. El disparador de n8n (paquete 0.1.1) los ofrece.
- **Portal**: `portal.me` trae las firmas del registro donde el cliente es
  firmante (por su correo, sin las anuladas) con su estado y, si le toca, su
  enlace personal; `GET /portal/me/signatures/:id/signed.pdf` baja el firmado
  sólo de esas. Sección «Documentos para firmar» en el portal.
- **Verificar con el archivo**: la página de una firma suma «Comprobar un
  archivo» y la general (`/api/v1/public/sign/verify`) busca por archivo o por
  código. La huella SHA-256 se calcula **en el navegador** (el archivo no sale
  del equipo) y el resultado lo dibuja el script de la página, **nunca la
  dirección** (nadie puede mandar un enlace que diga «coincide»). La búsqueda
  por huella (`POST …/verify-hash`, freno por IP) usa índices nuevos sobre las
  huellas del original y del firmado (migración 0132) y sólo devuelve título,
  empresa, código y cuál de los dos es. CSP con el hash del único script.
- **Asistente y MCP**: `list_signature_requests` (con el ACL de quien pregunta:
  estado, personas, código; nunca enlaces de firma) y
  `propose_request_signature` (propuesta que la persona aplica; vuelve a
  revisar que pueda editar el registro). `propose_create_automation` acepta el
  disparador y la acción y traduce plantillas y campos por nombre/slug.

**Queda (v0.1.448)**: código de firma por SMS o WhatsApp (teléfono por
firmante, migración 0133).

**Addendum v0.1.448 — el código de firma por SMS o por WhatsApp.**

- `verify` suma `sms` y `whatsapp`. Cada firmante sigue necesitando su correo
  (ahí llega el enlace y, al final, el PDF firmado); con SMS o WhatsApp además
  lleva su **celular** (`signature_signers.phone`) y la solicitud guarda la
  conexión (`signature_requests.verify_connection_id`, FK `ON DELETE SET NULL`)
  y, con WhatsApp de Meta, la plantilla aprobada (`verify_options.template`).
  Migración 0133.
- **Sólo conexiones del EQUIPO** (nunca la privada de alguien ni la de «Mi
  calendario»): SMS de cualquier proveedor y WhatsApp de Whats (texto) o de Meta
  (plantilla aprobada sin archivo en el encabezado y con al menos una variable;
  todas sus variables llevan el código — `whatsappCodeTemplateCheck` en shared).
  `GET /signatures/code-channels` lista las elegibles con sus plantillas y por
  qué una no sirve; se valida al pedir y otra vez al mandar.
- **El código nunca se guarda**: el SMS sale sin destino de registro (no deja
  actividad ni columnas) y el WhatsApp no se persiste. **Sin caer a otro
  canal**: si no sale, se descarta y quien firma lee un 503
  (`signature_code_channel`) con el celular enmascarado y «avísale a quien te
  pidió la firma», sin el motivo técnico. Borrar la conexión deja la solicitud
  sin canal (el mismo 503) y la ficha lo dice.
- **Constancia**: «Código de 6 números enviado por SMS a su celular ••• ••• 233».
- Automatizaciones (`request_signature` con `phone` por persona y variables),
  asistente/MCP (`code_connection`, `code_template`,
  `signature_code_channels` en `get_list_schema`) y la ficha (sección
  «Firmas» con la conexión) al día. La conexión elegida por una automatización
  cuenta como **en uso** (no se borra sin avisar) y migrar una empresa la
  re-mapea (`verify_connection_id`).
- **Bug de v0.1.447 arreglado**: al migrar una empresa, el `template_id` de
  «Pedir firma» (una plantilla de DOCUMENTO) se traducía con el mapa de las
  plantillas de REGISTRO, y las plantillas que filtra el disparador
  (`signature_template_ids`) no se traducían.

### ADR-S108 — Modo agencia: una empresa que administra las empresas de sus clientes (v0.1.449)

**Contexto.** Idea I3 del banco, del plan aprobado el 2026-11-18. Agencias y
consultores le arman la app a varios clientes y hoy lo hacen con una cuenta por
cliente, una contraseña distinta en cada una y sin saber qué tocó la agencia.
Decisiones del usuario (2026-11-18): la agencia **le cobra a su cliente** con su
propia pasarela; la plataforma le cobra a la agencia «las dos» (plan base con N
empresas incluidas + un valor por cada empresa de más); la agencia **entra como
administradora con rastro** visible para el cliente; y la **marca es sólo la de
la agencia** (white-label completo). Se parte en versiones: v0.1.449 la base,
v0.1.450 la marca, v0.1.451 los planes y el cobro de la agencia a sus clientes,
v0.1.452 el cobro de la plataforma a la agencia.

**Decisión.**
- **Modelo** (migración 0134): `tenants.is_agency`, `tenants.agency_id` (un
  cliente pertenece a UNA agencia; FK `RESTRICT`: borrar una agencia con
  clientes se rechaza), `tenants.agency_paused_at` y `memberships.via_agency`.
  Un CHECK impide que una agencia sea cliente de otra o de sí misma. Los
  ajustes de la agencia (`tenants.settings.agency`: `client_plan` y
  `max_clients`) los pone el operador; schemas en
  `packages/shared/src/schemas/agency.ts` con lectura tolerante.
- **El acceso del cliente sigue a la agencia** (`tenantAccess`, la única
  fuente): pausado por la agencia → solo lectura con motivo `agency_paused`; si
  la agencia no está en acceso completo, el cliente queda en solo lectura con
  motivo `agency`. En el servidor `agencyAccessSql` lee el estado de la agencia
  en la MISMA consulta (subconsulta correlacionada) en el guard, el MCP/tokens,
  formularios, agenda, webhooks, automatizaciones y facturación, así no hay un
  camino que se salte la regla.
- **Entrar con rastro**: la gente de la agencia entra al cliente como
  administradora con `via_agency`. El guard la **revalida en cada pedido**
  (tiene que seguir siendo admin de la agencia y el cliente seguir vinculado;
  si no, 403 `agency_access_revoked`), anota `agency.access` en la bitácora del
  CLIENTE como mucho una vez por hora y persona (Redis `SET NX`), y una
  impersonación no la anota. No ocupa un usuario del plan del cliente, no se le
  cambia el rol ni se quita desde el cliente (`agency_member`), y si deja de ser
  admin de la agencia o el operador desvincula al cliente, sus membresías se
  borran (`revokeAgencyStaffAccess`, `revokeClientAgencyAccess`).
- **Consola de la agencia** (`/agency`, sección «Agencia» del riel y «Empresas
  cliente» en Más): sólo admins propios de la agencia (no un token de API ni
  alguien que entró por otra agencia). Crear empresa cliente (con el plan que
  fijó el operador, respetando el tope `agency_client_limit`, con o sin
  invitación a su administrador), entrar, renombrar, pausar y reactivar; cada
  acción queda en la bitácora del cliente y el alta también en la de la
  agencia. Un cliente del portal o invitado de esa empresa no puede «entrar»
  como agencia (`agency_member_conflict`).
- **El cliente no le paga a la plataforma**: su checkout responde 403
  `agency_managed`, Ajustes → Suscripción dice que el plan lo maneja la agencia
  y los avisos de prueba/vencimiento no le llegan (son de la agencia).
- **Consola de la plataforma**: en la ficha de cada empresa, «Es una agencia»
  (con su plan para los clientes y el tope), «Pasarla a una agencia» y «Quitar
  de la agencia» (que corta el acceso de la agencia al instante y lo anota);
  insignias y filtro `?agency=all|<id>` en el listado. Reglas: una agencia con
  clientes no deja de serlo (`agency_has_clients`) y un cliente no puede ser
  agencia (`agency_is_client`).

**Consecuencias.** Lo que hace la agencia queda a la vista del cliente sin
hacer nada extra. Queda para las versiones siguientes: la marca de la agencia
en el login, los correos y la app de sus clientes (v0.1.450); los planes que la
agencia le vende a cada cliente y su cobro con la pasarela de la agencia
(v0.1.451); y el cobro de la plataforma a la agencia por empresas incluidas y
extra (v0.1.452).

**Addendum v0.1.450 — la marca de la agencia en sus clientes.** Decisión del
usuario: «sólo la de la agencia». Se interpreta así: lo que ve el **equipo** de
una empresa cliente (la app: riel, nombre, logo, colores, pestaña, ícono de la
app instalable, correos de su cuenta y contacto de la Ayuda) lleva la marca de
la AGENCIA y nunca la de la plataforma; lo que ven los **clientes de la
empresa** (portal, formularios, agenda, tienda, widget, firmas, listas
públicas y los correos que les llegan) sigue con la marca propia de la empresa
(`settings.branding`), que la empresa conserva y edita.
- **Marca heredada** (`agency-brand.ts`, conexión base): la marca que la
  agencia eligió para sí en Ajustes → Marca. `GET /workspaces/current/branding`
  suma `inherited` (nombre, nombre de app, colores, logo firmado con el id de la
  AGENCIA) y `manifest_brand`; `appBranding()` (shared) decide la marca de la
  app y el front la usa en todo el chrome. El título del panel de una empresa
  cliente es el nombre de la EMPRESA (no su nombre de app propio, que es para
  sus clientes; y la gente de la agencia distingue a sus clientes por nombre);
  las iniciales del riel, las de la agencia. Ajustes → Marca del cliente lo
  explica y oculta lo que sólo afecta a la app (barra lateral, barras del
  teléfono).
- **Pantalla de entrar**: el boot por el subdominio o el dominio del EQUIPO de
  una empresa cliente devuelve la marca de la agencia (`white_label: true`); el
  dominio de su portal, la propia.
- **App instalable**: `manifest_brand` es una llave `<tenantId>.<HMAC>`
  (`FilesService.signParts('appbrand', id)`, 32 hex) que el front agrega al
  manifiesto (`?b=`); el manifiesto revisa la firma, que la empresa siga siendo
  cliente y devuelve sólo nombre y color de la agencia. En el dominio de una
  empresa manda ese dominio.
- **Dominio de la agencia**: una sesión abierta en el dominio de la agencia
  (`boundTenantId` = agencia) sirve también para sus empresas cliente
  (`membershipsOf`, `TenantGuard`, aprobar el OAuth del MCP), y los enlaces de
  la app de una empresa cliente sin dominio propio salen por el de la agencia
  si responde (`baseUrlFor`). El portal nunca.
- **Correos de la cuenta** (restablecer contraseña, invitación, verificación,
  2FA): con el nombre y la dirección de la agencia (`accountBrand`, resolver que
  `DomainsService` registra en `AuthService`); quien trabaja en la agencia toma
  la marca de su agencia (no la de un cliente al que entró).
- **Ayuda**: el equipo de una empresa cliente ve el contacto de SU agencia
  (`tenants.settings.agency_support`, editable en la consola de la agencia →
  «Lo que ven tus clientes», `GET/PUT /agency/support`, bitácora
  `agency.support`) y no los videos ni las guías propias del operador.
Sin migración. Sin novedad en el catálogo: es de agencias (lo enciende el
operador) y el catálogo no puede apuntar sólo a ellas.

**Addendum v0.1.451 — la agencia le cobra a sus clientes: planes, «pagado
hasta» y pagos registrados a mano.** La división de versiones creció: v0.1.451
es la base del cobro (planes y pagos a mano), v0.1.452 el cobro EN LÍNEA con la
cuenta de Mercado Pago o PayPal de la agencia, y v0.1.453 el cobro de la
plataforma a la agencia.
- **Planes de la agencia** (`tenants.settings.agency_billing` de la AGENCIA,
  `agencyBillingSettingsSchema` en `packages/shared/src/schemas/agency-billing.ts`,
  lectura tolerante): hasta 20 planes con id estable, nombre, descripción,
  valor, moneda, período (1, 3, 6 o 12 meses), qué límites de la plataforma
  usan (`limits_plan`: el plan de la plataforma que le da a la empresa sus
  registros, usuarios y módulos; `null` = el de nacimiento) y si están activos;
  más días de gracia (0-60, 5), cuántos días antes avisar (0-30, 3) y si el
  aviso llega también a la empresa cliente. `limits_plan` sólo puede ser el plan
  de los clientes o uno de los que el operador le habilita
  (`settings.agency.client_plans`, ficha de la empresa en Plataforma; 400
  `agency_limits_plan`). `PUT /agency/billing`.
- **Plan y fecha de cada cliente**: el plan elegido se COPIA en
  `tenants.settings.agency_plan` del CLIENTE (nombre, valor —que se puede
  ajustar por cliente—, moneda y período: cambiar el plan de la agencia no
  cambia lo que paga quien ya lo tiene) y la fecha va en la columna
  `tenants.agency_paid_until` (migración 0135) porque la lee el cálculo del
  acceso en cada pedido. Asignar el primer plan deja pagado un período desde
  hoy (se corrige con la fecha). Pasar la empresa a otra agencia o sacarla de
  la agencia borra plan y fecha. `PATCH /agency/clients/:id/billing`.
- **El acceso sigue al pago** (`agencyClientAccess` en `plan-access.ts`,
  `agencyAccessSql` ahora trae `client_paid_until` y `client_grace_days`): sin
  plan, como antes; vencida la fecha corre la gracia y después la empresa queda
  en sólo lectura con motivo `agency_unpaid` (los datos intactos y
  descargables), en todos los caminos que ya respetaban a la agencia.
- **Pagos a mano** (`agency_payments`, RLS por la AGENCIA; `client_id` la
  empresa que pagó): monto, moneda, meses (1-36), medio (transferencia,
  efectivo, tarjeta, consignación, otro), nota y fecha del pago (no futura, no
  más de 5 años atrás). El período se ENCADENA: desde el «pagado hasta» si no
  venció, desde hoy si ya venció (`extendPaidUntil`, en la zona de la
  agencia), con la fila del cliente bloqueada; registrar uno reactiva al
  cliente al instante. Sólo el ÚLTIMO se deshace (409 `agency_payment_not_last`),
  y devuelve la fecha anterior (`prev_paid_until`) si nadie la cambió entre
  medio (409 `agency_payment_changed`). Bitácora `agency.billing`,
  `agency.client_billing`, `agency.payment` y `agency.payment_undo` en la
  agencia y en el cliente.
- **Avisos** (`AgencyBillingRemindersService` sobre el tic de facturación):
  N días antes sólo a la empresa cliente (si `notify_client`); al vencer y al
  pasar a sólo lectura, a los administradores de la agencia y de la empresa;
  uno por fecha (Redis `agbill:{cliente}:{tipo}:{fecha}`). Con la marca y la
  dirección de la agencia.
- **Pantallas**: consola de la agencia con «Planes para tus clientes»
  (`AgencyPlansCard`), resumen (empresas, al día, por cobrar, cuánto entra al
  mes) y «Plan y pagos» por cliente (`ClientBillingDialog`: plan, valor,
  pagado hasta, registrar un pago con vista previa del período, historial con
  deshacer). La empresa cliente ve su plan, hasta cuándo pagó y sus pagos en
  Ajustes → Suscripción (`GET /workspaces/current/agency-billing`, sólo admins,
  sin el nombre de quien registró) y un aviso arriba 10 días antes. Los montos
  se leen con `parseLooseAmount` («1.500.000»).
Sin novedad en el catálogo (es de agencias).

**Addendum v0.1.452 — la agencia cobra EN LÍNEA a sus clientes con su propia
cuenta.** La división creció otra vez: v0.1.452 es el cobro en línea por link,
v0.1.453 el débito automático (suscripción) de los clientes de la agencia y
v0.1.454 el cobro de la plataforma a la agencia.
- **La cuenta es de la agencia** (ADR-S31): `agency_billing.online`
  (`connection_id`, `client_can_pay`, `auto_link`; lectura tolerante) elige una
  conexión de cobro del EQUIPO de la agencia (Mercado Pago, Wompi o PayPal; 400
  `agency_online_connection` si no lo es) que acepte la moneda de sus planes
  activos (400 `agency_online_currency`: Wompi sólo COP, PayPal nunca COP). El
  dinero va a la cuenta de la agencia; la plataforma no cobra comisión. Un
  `PUT /agency/billing` que no manda `online` lo CONSERVA (`keepOnline`): una
  pestaña vieja o un cliente de la API no apagan el cobro.
- **La lista «Empresas cliente»** (`AgencyClientsListService`, pack en
  `agency-clients-pack.ts`): al elegir la cuenta se arma en la agencia una
  lista común (no espejo) con un registro por empresa cliente —nombre, estado,
  plan, valor, pagado hasta, último pago, link de pago, correo, notas—
  (`tenants.agency_record_id`, migración 0136, sin FK: si se borra, la próxima
  sincronización arma otro). Se actualiza sola al cambiar el plan, un pago o un
  link (`onClientChanged`) y en el tic de facturación. Las columnas que escribe
  la agencia llevan candado (`managedFieldLocks`, marca
  `agency_clients_of` en la lista); las demás son libres. De ese registro
  cuelgan los links (así salen en «Cobros» de la ficha y disparan «Cuando se
  recibe un pago»).
- **Cobros** (`agency_charges`, migración 0136, RLS por la AGENCIA): un link
  por N meses del plan con su monto y moneda, armado con
  `CollectionsService.createForAgency` (sobre el registro del cliente; vence a
  los 7 días; vuelta a `/api/v1/public/agency-pay/:reference`). UNO pendiente
  por cliente con candado: pedir lo mismo con al menos un día por delante
  devuelve el mismo; pedir otro distinto anula el anterior y vence su link.
  Lo crean la agencia (`POST /agency/clients/:id/charges`, con correo opcional
  a los admins propios del cliente), el cliente desde su app si
  `client_can_pay` (`POST /workspaces/current/agency-billing/pay {periods}`:
  1/2/3/6/12 períodos del plan, `agencyPayablePeriods`, al valor del plan) y el
  aviso «por vencer» si `auto_link` (el correo lleva «Pagar ahora»). Se anulan
  con `DELETE …/charges/:id`. Bitácora `agency.charge_create` y
  `agency.charge_cancel` en la agencia y en el cliente.
- **El pago se registra solo**: cuando el link queda aprobado
  (`CollectionsService.onLinkPaid`: el aviso del proveedor se RELEE, nunca se
  le cree), el cobro pasa a `paid` y se registra en `agency_payments` con
  `applyPaymentInTx` (medio = el proveedor, nota «Pago en línea con…») en una
  transacción con la fila del cobro bloqueada (`payment_id` no nulo = ya
  registrado: un aviso repetido no suma dos veces); el «pagado hasta» se
  encadena y la empresa vuelve a funcionar al instante. Un pago que llega
  tarde (link vencido o anulado) también se registra: el dinero entró. Un pago
  en línea no se deshace desde la consola (409 `agency_payment_online`).
  Correos «Recibimos tu pago» al cliente y «pagó» a la agencia.
- **Al volver del checkout**: `returnFromCheckout` pregunta al proveedor (a lo
  sumo cada 15 s por link) y redirige a Ajustes → Suscripción del cliente
  (`?pago=1`), que consulta con `?refresh=1` hasta ver el pago, refresca la
  sesión (se va la solo lectura sin recargar) y muestra «¡Pago recibido!».
- **Orden de las empresas de una persona** (`membershipsOf`): primero las
  propias y después las que alcanza por la agencia — la app abre la primera
  cuando no hay una elegida, y una agencia abría a veces la de un cliente.
- **Pantallas**: «Cobro en línea» en Planes para tus clientes (cuenta, «tus
  clientes pueden pagar desde su app», «el aviso trae el link», la lista),
  «Cobrar en línea» en Plan y pagos (meses, valor sugerido, mandar por correo,
  copiar, anular y el historial de cobros) y «Pagar ahora» en la Suscripción
  del cliente (anclas `agency-online` y `settings-agency-pay`).
Sin novedad en el catálogo (es de agencias).

**Addendum v0.1.453 — débito automático de los clientes de la agencia.** La
empresa cliente autoriza su tarjeta UNA vez y se le cobra el plan de la agencia
cada período con la cuenta de Mercado Pago o PayPal de la agencia (ADR-S96).
- **Se ofrece por agencia** (`agency_billing.online.debit`, default apagado;
  sólo con una conexión de Mercado Pago o PayPal: 400 `agency_debit_provider`
  con Wompi, que no tiene cobros recurrentes; apagado → 409 `agency_debit_off`).
- **Planes de suscripción manejados** (`AgencyDebitService.managedPlan`): un
  `subscription_plans` por plan de la agencia y conexión, con
  `provider_refs.agency_plan_id`. Quedan fuera de los listados de planes de
  la empresa (Cobros, formularios, tienda) y no se editan a mano (400
  `plan_managed_by_agency`). La suscripción (`SubscriptionsService.createForAgency`)
  cuelga del registro del cliente en «Empresas cliente», lleva el valor del
  cliente en línea y arranca **dos días antes** del «pagado hasta» (nadie paga
  dos veces el mismo período); la vuelta es
  `/api/v1/public/agency-pay/debit/:reference` → Ajustes → Suscripción del
  cliente con `?debito=1`, que consulta al proveedor hasta verla activa.
- **Una viva por cliente**: armar otra con una por autorizar la reemplaza (se
  cancela en el proveedor); con una activa → 409 `agency_debit_exists`. La
  arman la agencia (`POST /agency/clients/:id/debit`, correo de quien paga o
  el del primer admin, y opcionalmente el link por correo) o el cliente
  (`POST /workspaces/current/agency-billing/debit {email}`); se cancela desde
  los dos lados (`DELETE …/debit`). Bitácora `agency.debit_start` y
  `agency.debit_cancel` en la agencia y en el cliente.
- **Cada cuota se registra sola**: el sink de eventos de suscripciones avisa a
  `onSubscriptionEvent` y `registerCharges` pasa cada cobro aprobado a
  `agency_payments` con `subscription_charge_id` (migración 0137, único
  parcial: un aviso repetido —por la suscripción, la cuota o el pago— no suma
  dos veces); el «pagado hasta» se encadena. No se deshace desde la consola
  (`agency_payment_online`). **Límite**: un reembolso en la cuenta de la
  agencia no descuenta el período solo — se corrige «Pagado hasta» a mano.
- **Lo que cambia por sí solo** (`reconcileClient` y el tic): cambiar el
  período, la moneda o quitar el plan cancela el débito; cambiar el valor lo
  actualiza en el proveedor (una por autorizar se cancela); una empresa que
  sale de la agencia queda sin débito. Mientras el débito cobra, los avisos de
  facturación no mandan «por vencer» ni arman links, y «Pagar ahora» se oculta.
- **Pantallas**: «Ofrecer débito automático» en Cobro en línea, sección
  «Débito automático» en Plan y pagos (correo, link para autorizar, estado,
  último fallo, cancelar), insignia en la fila del cliente y caja «Débito
  automático» en Ajustes → Suscripción del cliente (anclas `agency-debit`,
  `agency-client-debit`, `settings-agency-debit`).
Sin novedad en el catálogo (es de agencias).

**Addendum v0.1.454 — lo que la plataforma le cobra a la agencia.** Decisión
del usuario: «las dos» — un plan base que incluye N empresas cliente más un
valor al mes por cada empresa extra. Con esto I3 queda completo.
- **El plan lo dice** (migración 0138: `plans.agency_included_clients`,
  `agency_extra_usd`, `agency_extra_cop`; NULL en «incluidas» = todas sin costo
  extra). El operador lo edita en Plataforma → Planes → **Para agencias**
  (`data-tour="platform-plan-agency"`, columna «Agencias» en la grilla) y puede
  pisar los tres datos para UNA agencia en su ficha → Agencia → **Lo que paga a
  la plataforma** (`tenants.settings.agency.included_clients/extra_usd/extra_cop`,
  sin migración; el PATCH mezcla con lo guardado, así un cambio parcial no
  borra el resto), con el total del mes en vivo.
- **Cuentan** las empresas de la agencia sin archivar NI pausar por la agencia
  (pausar es la forma de dejar de pagar por un cliente que se fue). Reglas
  puras en `packages/shared/src/schemas/agency-platform.ts`
  (`effectiveAgencyPricing`, `agencyExtraClients`, `agencyMonthlyTotal`,
  `agencyPlatformPricing`): total = base + extras × valor por extra; si hay
  extras y no hay valor por extra en una moneda, el plan no se vende en esa
  moneda (cobrar sólo la base regalaría las extras) → `plan_not_sellable` con
  el motivo.
- **El cobro es el de siempre** (ADR-S30): `PaymentsService.config(tenantId)`
  y el checkout usan el total de la agencia (`priceForTenant`); Ajustes →
  Suscripción muestra el desglose (`AgencyPlanBreakdown`) y la consola de la
  agencia el total con «Ver y pagar» (`data-tour="agency-platform-plan"`; el
  alta de un cliente avisa si suma una extra).
- **La renovación automática se ajusta sola**: Mercado Pago cobra un monto
  fijo, así que crear, pausar o reactivar un cliente, o que el operador cambie
  el plan o el trato, actualiza el monto (`syncAgencyRenewal` →
  `PUT /preapproval/{id}` con `auto_recurring.transaction_amount`); la revisión
  de cada hora (`syncAgencyRenewals`, registrada con `registerBillingTick` en
  `payments/billing-ticks.ts`, que corta el import circular) recoge lo que no
  se pudo. La renovación de los planes sólo existe con Mercado Pago (PayPal
  cobra por meses).
Sin novedad en el catálogo (es de agencias y del operador).

### ADR-S109 — IA en el día a día: resumir, escribir y pedirle al agente desde la ficha (v0.1.456)

**Contexto.** F1 + F2 del banco de ideas y las mejoras de agentes que quedaron
de ADR-S71 («pedir al agente» desde la ficha y correrlo en lote). La IA vivía
en el asistente, los campos con IA, las sugerencias de lista y los agentes
llamados por automatizaciones; nada de eso servía para «¿qué pasó con este
cliente?» ni para redactar dentro del registro.

**Decisión.**
1. **Una sola puerta a la IA**: todo pasa por `AiSettingsService.resolve` (clave
   de la plataforma con cuota del plan, o la propia de la empresa; opt-in de la
   empresa; modelo y esfuerzo) y `AiQuotaService.reserve/settle` (un pedido por
   acción; si el proveedor no responde, la reserva se devuelve). El resumen
   usa el modelo del asistente; escribir y responder, el modelo rápido de la
   misma clave con esfuerzo bajo, como los campos con IA. Sin IA, la respuesta
   es 503 `ai_unavailable` con el motivo exacto y la UI lo muestra.
2. **El contexto lo arma el servidor con el ACL de quien pide**
   (`RecordAiContextService`): campos visibles para su rol, comentarios,
   actividad, subtareas, vinculados con totales, checklists, aprobaciones,
   cobros y citas, recortados y enviados como datos etiquetados (nunca como
   instrucciones). Para una respuesta visible al cliente, sin notas internas.
3. **Caché por huella**: el resumen se guarda en Redis 7 días con una huella del
   contexto y el modelo; un registro que no cambió no gasta otro pedido.
4. **Permisos**: resumir y sugerir = `use_ai_assistant` + ver; escribir y pedir
   al agente = `use_ai_assistant` + editar el registro (el agente igual trabaja
   con el acceso de su dueño, sus topes y su modo); lote = `use_ai_assistant` +
   `bulk_actions`, sólo registros que la persona puede editar. Módulo `ai` del
   plan; nunca invitados ni el portal.
5. **Lote durable** (`ai_agent_batches`, RLS): guarda los registros elegidos
   (tope 200) y crea las corridas por tandas de hasta 3 en vuelo con la fila
   del lote bloqueada, empujado por el fin de cada corrida
   (`AgentRunner.onRunFinished`) y, si quedó quieto, por la consulta de su
   estado. Se detiene con el motivo cuando se acaban las corridas del día, el
   presupuesto de tokens, la cuota o la IA; «Detener» marca lo que no arrancó.
6. **El asistente/MCP no suma herramientas**: sólo el bloque `ai_summary` en el
   diseño de la ficha.

**Consecuencias.** Cada resumen, texto o respuesta nuevos cuentan en la cuota
del plan (con clave propia no hay tope); un lote de 200 puede gastar 200
corridas del agente y otros tantos pedidos, por eso la vista previa los dice
antes. Un lote cuya corrida se cuelga en el worker queda «corriendo» hasta que
alguien abre su estado.

### ADR-S110 — Campos condicionales («Mostrar sólo si…») y campos de sólo lectura por acceso (v0.1.457)

**Contexto.** Las listas con muchos campos mostraban todo a todos: el NIT de una
persona natural, el motivo de pérdida de un negocio abierto. Y el acceso por
lista sólo sabía ocultar un campo; no había forma de que un rol lo viera sin
poder cambiarlo (el monto aprobado, la fecha de facturación).

**Decisión.**
1. **La condición es del CAMPO** (`config.show_if`, junto a `validation`):
   `{logic, conditions:[{field_id, op, value}]}`, hasta 10 reglas sobre otros
   campos de la misma lista, por id. Operadores de los filtros según el tipo
   del campo de la condición, sin los relativos al reloj, para que el navegador
   y el servidor decidan igual con los mismos datos.
2. **Una sola evaluación** en shared (`fieldsHiddenByCondition`) con cascada
   (lo que depende de un campo oculto también se oculta) y tolerante a ciclos;
   los ciclos se rechazan al guardar.
3. **Ocultar no borra**: un campo oculto por su condición no se exige (ni su
   «obligatorio si…») y su valor guardado se conserva. Se decide con lo que VE
   quien guarda (sus campos ocultos por permisos cuentan como vacíos).
4. **La tabla no esconde columnas por fila**: la celda que no aplica se atenúa
   con el motivo. La forma de ocultar una columna sigue siendo la vista.
5. **Sólo lectura es un nivel del acceso** (`readonly_field_ids`, por id, en el
   rol, la persona y el equipo), con la misma prioridad que el resto del ACL
   (persona > equipo > rol; varios equipos: lo más permisivo, o sea sólo
   lectura sólo si todos lo marcan) y ocultar por encima. Aplica a los caminos
   HUMANOS; el sistema y el admin escriben siempre. El mismo valor no es un
   cambio. La lista informa a quien pregunta `my_access.readonly_field_ids`
   (nunca los ajustes de permisos a quien no administra la lista).

**Consecuencias.** Plantillas, duplicar y migrar empresa re-apuntan las dos
cosas por convención de claves (`*_field_id`, `*_field_ids`). Lo que guarde un
campo oculto puede seguir leyéndose en exportaciones, tableros y
automatizaciones (decisión: es dato, no se borra). La condición no aplica a
los formularios públicos ni al portal, que deciden qué se pregunta o se
muestra con su propio diseño.

### ADR-S111 — Importar una base completa de Airtable (v0.1.458)

**Contexto.** Idea G5 del banco (sólo Airtable). Quien viene de Airtable
tenía que exportar cada tabla a CSV, importarla en una lista y volver a armar
a mano los vínculos, las opciones y los adjuntos.

**Decisión.**
- **Conexión por token personal de la persona** (no OAuth de la plataforma:
  Airtable exige registrar una integración por instalación y el token es lo
  que ya usan sus clientes). Permisos `data.records:read` y
  `schema.bases:read`, verificados al conectar (`whoami` + bases). El token
  **no toca la base de datos**: vive en Redis cifrado con `SECRETS_KEY`
  (`airtable:t:{tenant}:{user}:{sesión}`), con el vencimiento de la sesión (2
  h, renovado mientras corre) y se borra al terminar, al cancelar y al
  detectar una corrida cortada. La sesión (`airtable:s:…`) guarda el estado,
  nunca el token.
- **Leer antes de crear**: la base se recorre una vez en segundo plano para
  contar registros, medir adjuntos (cantidad, bytes, los de más de 15 MB),
  ver qué personas aparecen y el mayor número automático. Con eso la revisión
  avisa los límites del plan (registros y almacenamiento) ANTES de crear, con
  la opción de importar sólo lo que entra.
- **Las reglas de tipo son una función pura en shared**
  (`packages/shared/src/airtable-import/`: `describeAirtableField`,
  `buildAirtableDraftPlan`, `resolveAirtablePlan`, `convertAirtableValue`), la
  misma en la pantalla y en el servidor. El plan habla por los ids de Airtable
  y el servidor lo vuelve a resolver contra el esquema leído: lo que manda el
  navegador nunca elige un tipo que no esté entre las alternativas.
- **Mapeo de tipos**:

  | Airtable | Llega como | Alternativas | Nota |
  |---|---|---|---|
  | Texto de una línea | Texto | texto largo, correo, enlace, teléfono | |
  | Texto largo / texto con formato | Texto largo | texto | el formato queda como texto |
  | Correo, enlace, teléfono | Correo, Enlace, Teléfono | texto | teléfono sin indicativo: país de la empresa |
  | Código de barras | Texto | — | el texto del código |
  | Número, moneda, porcentaje | Número, Moneda, Porcentaje | número, texto | moneda por el símbolo (`$` → la de la empresa si es dólar/peso); porcentaje de 0 a 100 |
  | Calificación | Calificación | número | con su máximo |
  | Duración | Duración | número, texto | segundos → minutos |
  | Casilla | Casilla | texto | |
  | Selección / selección múltiple | Selección / Selección múltiple | texto | opciones con color; más de 60 opciones → texto |
  | Fecha / fecha y hora | Fecha / Fecha y hora | fecha, texto | la fecha y hora respeta la zona del campo |
  | Vínculo a otra tabla | **Una** Relación | — | del lado que vincula a un registro (o el primero); la otra cara queda fuera porque en la app se ve sola; si la otra tabla no viene, fuera |
  | Adjuntos | Archivo | — | sólo si se eligen; ≤15 MB; cuentan para el almacenamiento |
  | Colaborador | Persona si TODOS los que aparecen son del equipo (por correo); si no, Texto con el nombre | texto / persona | varios colaboradores → texto |
  | Creado por / modificado por | Persona o Texto (igual que colaborador) | | dato fijo |
  | Fórmula / resumen (rollup) | Su tipo de resultado, como **valor fijo** | | no se recalcula; aviso en la revisión |
  | Búsqueda (lookup) | Texto, valor fijo | | |
  | Conteo | Número, valor fijo | | |
  | Texto con IA | Texto largo, valor fijo | | |
  | Número automático | ID automático | — | conserva los números; el contador sigue desde el mayor (`app.keep_autonumber`) |
  | Fecha de creación / última modificación | Fecha y hora fija | | además, la fecha de creación de Airtable pasa a `records.created_at` |
  | Botón, tipos desconocidos | Fuera | — | con el motivo |

  El campo principal de Airtable es el título; si no es texto, llega como
  texto. Topes: 20 tablas, 60 campos por lista, 100.000 registros.
- **Importar en segundo plano, dentro del proceso del API** (como «Desde un
  archivo»): estado en Redis que la pantalla consulta cada 1,2 s; 100
  registros por página con `offset` y `returnFieldsByFieldId`; como mucho un
  pedido cada 220 ms (Airtable admite 5 por segundo por base); un 429 espera
  `Retry-After` (o 30 s, tope 60 s) y reintenta hasta 6 veces, igual que un
  5xx o un corte de red. Las listas se crean con el motor de plantillas
  (`StructureTools.buildCreateListBlueprint` + `BlueprintService.materialize`)
  en una carpeta si son varias; los registros se insertan directo por tandas
  de 100 (la primera carga no dispara automatizaciones ni deja actividad, como
  la de las sincronizaciones), cada celda pasa por `validateFieldValue` (la
  que no encaja queda vacía con aviso, la fila entra igual) y una segunda
  pasada inserta las relaciones. Los adjuntos se bajan por el guard anti-SSRF
  (`safeWebhookFetch`) y se guardan con `FilesService.upload`.
- **Una a la vez por empresa** (candado en Redis), solo-lectura (ADR-S09),
  módulo `integrations` del plan y `manage_lists` + `manage_fields` +
  `create_records`. Un estado «leyendo» o «importando» que no se movió en 10
  minutos y cuya corrida no vive en este proceso pasa a «se cortó» (un
  reinicio del servidor), así la pantalla no espera para siempre. Bitácora
  `airtable_import.apply` (base, listas, registros, vínculos, adjuntos).
- **Doble de Airtable** (`scripts/dev/fake-airtable.mjs`) con la forma real
  de la API, 429 a pedido y adjuntos servidos; `AIRTABLE_API_URL` lo apunta y
  se ignora en producción.

**Consecuencias.** Lo calculado en Airtable llega fijo: quien quiera que siga
calculándose arma después el campo equivalente (fórmula, rollup). Las vistas,
automatizaciones e interfaces de Airtable no se traen. Importar otra vez la
misma base crea listas nuevas (no actualiza). Si las bases grandes se vuelven
habituales, la importación conviene moverla a una cola de BullMQ para que un
reinicio no la corte. Los próximos importadores (Notion, ClickUp, Trello,
monday) pueden reusar la forma: leer → revisar → importar en segundo plano.

### ADR-S112 — Una lista y una pestaña de Google Sheets sincronizadas (v0.1.459)

**Contexto.** La integración de Google Sheets (ADR-S22) sólo sabía agregar filas
desde una automatización. Mucha gente vive en una planilla y quiere la lista en
la app sin dejarla: que lo que cambia en un lado llegue al otro sin duplicar.

**Decisión.**

1. **Una sincronización une UNA pestaña con UNA lista** (`sheet_syncs`, RLS,
   varias por conexión) y usa la conexión de Google Sheets que ya existe: el
   permiso `spreadsheets` alcanza para leer y escribir, pero **no para listar
   las planillas** — el enlace se pega (el `#gid=` elige la pestaña).
   `drive.readonly` para un buscador sería un permiso restringido (auditoría
   CASA): no se pide.
2. **La clave**: la columna «ID» que escribe la app (recomendada: sobrevive a
   que la persona edite cualquier dato) o un campo «Sin repetidos» de la lista
   (email, NIT). El vínculo fila ↔ registro vive en `sheet_sync_rows` (fuera de
   `records.data`, regla de oro nº 1) con la huella de la fila y un
   **instantáneo por celda** `{s, a}` por id de campo. Un alta cuyo ID todavía
   no se escribió en la hoja queda marcada (`p:1`) y la próxima corrida la
   re-adopta por su huella en vez de duplicarla.
3. **Tres sentidos** (`sheet_to_app`, `app_to_sheet`, `both`). En `both` cada
   celda se compara contra el instantáneo: cambió un lado → gana ese lado;
   cambiaron los dos → **gana la app** y queda un conflicto con dónde, qué
   campo, qué quedó y qué se reemplazó. La app es la fuente con historial,
   permisos y automatizaciones; la persona puede reescribir el valor.
4. **Lectura**: `values` con `UNFORMATTED_VALUE` + `SERIAL_NUMBER`, en tandas,
   tope de 10.000 filas y 100 columnas. Cada celda por el validador compartido
   (el mismo del import): inválida en un alta → campo vacío + aviso; en una
   actualización → el campo conserva su valor.
5. **Escritura**: `values:batchUpdate` con **`RAW`** (un texto que empieza con
   «=» queda como texto: un registro nunca mete una fórmula en la planilla),
   sólo las celdas que cambiaron; registros nuevos con `values:append` (con su
   ID); filas borradas con `deleteDimension` (de abajo hacia arriba); columnas
   que faltan con `appendDimension`. Antes de escribir se relee la columna
   clave: si alguien movió filas, la escritura va a la fila correcta.
6. **Cuándo corre**: un reloj cada minuto toma las que les toca (intervalo de 5
   min a 1 día), «Sincronizar ahora», y lo que cambia en la app (por el
   `RecordChangeHub` y el `record.deleted` de los eventos) dispara una corrida
   corta con espera de 10 s (una por sincronización y ventana). Candado en
   Redis por sincronización.
7. **Las escrituras en la lista** van directo a `records` como el conector SQL
   (ADR-S27): sin pasar por el hub de cambios (sin bucles), con actividad y
   automatizaciones salvo en la primera carga. Límite de registros del plan
   (`assertCanCreateRecords`), solo-lectura (ADR-S09) y módulo `integrations`
   respetados.
8. **Permisos**: se guarda con una conexión editable por quien la configura
   (del equipo o propia) y corre con el acceso VIGENTE de quien la guardó por
   última vez: un campo oculto para esa persona no se acepta en el mapeo ni
   viaja a la hoja. Una lista espejo (tienda, sitio) sólo «de la app a la
   hoja».
9. **Fallas**: autorización vencida, permiso faltante, planilla o pestaña que
   ya no existe → la corrida falla con el motivo en palabras y abre un Problema
   (fuente `sheet_sync`, ADR-S44) que se cierra solo con la próxima corrida
   buena. Una corrida que no termina todo (límite del plan) queda «con avisos»
   y también abre uno.
10. **No viaja** al migrar una empresa (la conexión llega sin tokens: se avisa);
    borrar la empresa la borra; `sheet_sync_rows.record_id` queda con el
    registro que se va al fusionar duplicados (historia).

**Consecuencias.** Una planilla compartida y una lista quedan iguales sin
copiar a mano. Lo que no se cubre: fórmulas de la planilla se leen por su valor
(nunca se escriben), los tipos que no viajan (archivos, relaciones, calculados)
quedan fuera, y la planilla no avisa cuando cambia (no hay webhook de Sheets
con este permiso): lo de la hoja llega con el intervalo o con «Sincronizar
ahora». Las reglas de validación propias de un campo (mínimos, formatos,
«Sin repetidos» de campos que no son la clave) no se exigen a lo que llega de
la hoja, igual que en el conector SQL.

### ADR-S113 — Comparar períodos y pronóstico ponderado en los tableros

**Contexto.** Los tableros mostraban un número sin contexto: «$6.000.000» no
dice si es mucho o poco. Y no había forma de proyectar las ventas con el
embudo (cada negocio pesa según su etapa).

**Decisión.**
1. **La comparación es de cada widget** (`config.compare`) y el tablero puede
   pisarla para todos (`compare` del bundle: `''` = lo de cada widget, `none`,
   `previous`, `last_year`, `custom:YYYY-MM-DD:YYYY-MM-DD`). Necesita un
   período: sin él no hay «anterior» y se dice.
2. **Ventanas** (`comparisonWindows`, puro): el anterior tiene la misma
   duración; si el período es un mes, trimestre o año se corre por meses de
   calendario (recortando el día al largo del mes), si no por días. «El año
   pasado» corre 12 meses (29 feb → 28 feb). «Hasta el mismo día» (por
   defecto) corta el anterior en el mismo punto que el actual si el actual no
   terminó. Topes: 3660 días por ventana y 1000 puntos por serie.
3. **Todo en el servidor, en el mismo bundle**: la ventana anterior se agrega
   con el mismo árbol de filtros del widget y del tablero (`between_relative`
   sobre el campo del período), el ACL de quien mira y la zona horaria de la
   empresa, dentro de un savepoint: si la comparación falla, el widget sigue
   y la comparación dice por qué. Nada de una segunda request.
4. **Qué se compara según el widget**: indicador/medidor = el valor; gráficos
   por categorías = los MISMOS grupos de hoy (los de antes que hoy no están
   suman en el total, que el servidor manda aparte); series de tiempo = el
   período anterior COMPLETO alineado por posición (el actual llega hasta hoy
   o su último dato); tablas = registros y sumas del pie; tabla dinámica =
   antes por fila. Con «Desglosar por» no se compara.
5. **Pronóstico** (`forecast`): monto, etapa (selección) y fecha de cierre;
   probabilidad por etapa guardada en el widget o sugerida por el nombre
   (100 % ganada, 0 % perdida, abiertas repartidas). Regla única
   (`weightForecast`): ganado + Σ(monto abierto × probabilidad); sin etapa no
   cuenta. Una consulta (agrupado en dos niveles por período de cierre y
   etapa); compara contra el período anterior completo.
6. **Un solo modelo de reporte** (`buildWidgetReport`) lleva comparación y
   pronóstico a la imagen, el CSV, el correo programado, el PDF y el enlace
   público: lo que se ve, se descarga y se envía coincide.

**Consecuencias.** Sin migración ni tablas nuevas. Un widget comparado hace
una consulta más (la ventana anterior) dentro del mismo bundle. Los
porcentajes se escriben con el formato numérico de la empresa y espacio duro
(«+12 %»). El período del widget se oculta en la cabecera cuando la
comparación ya lo nombra («Este mes vs. mes anterior»).

**Addendum v0.1.474 — El período del tablero filtra todos los gráficos;
recuadro al instante; columnas a la vista.** Reporte del usuario: el selector
de período de su tablero no filtraba, el valor de un gráfico tardaba en
aparecer y no encontraba las columnas verticales.
1. **Qué fecha usa cada widget** (`widgetPeriodField`, shared, la misma regla
   en el servidor y en la interfaz): el `period.field_id` del widget → su
   `date_field_id` (tendencia, delta, pronóstico) → el campo por el que
   AGRUPA si es fecha («ventas por mes») → el desglose si es fecha → la fecha
   elegida en el tablero para su lista (`settings.period_fields`,
   `{listId: fieldId}`, lectura tolerante con `readDashboardPeriodFields`).
   Cada paso exige un tipo de fecha que quien mira VE (un campo oculto o que
   ya no es fecha se ignora). Sin período del tablero nada cambia. Antes, un
   gráfico agrupado por fecha sin período propio quedaba fuera del período
   global aunque su eje fuera la fecha.
2. **Elegir la fecha de cada lista** (botón junto al período, «N widgets sin
   fecha» / «Fecha de cada lista»): por lista, la fecha que filtra sus
   indicadores, donas y tablas, con una sugerida por el nombre
   (`suggestPeriodField`: pago, venta, cierre, factura… nunca nacimiento) y
   «Usar la fecha sugerida». Lo elige quien edita el tablero y queda para
   todos; el tablero público, el correo programado, el PDF y la vista previa
   del widget lo usan igual. Los informes (ADR-S114) usan sólo la fecha por la
   que agrupa cada bloque.
3. **Recuadro al instante** (`useChartTip`): reemplaza el `title` del
   navegador (≈1 s de demora, nunca en táctil) en barras, columnas, dona,
   embudo, línea y pronóstico. Store por gráfico (moverse no vuelve a dibujar
   el gráfico), portal al `<body>`, se va con el scroll; en táctil el primer
   toque lo muestra y el segundo abre los registros. Muestra el valor y la
   parte del total (o ahora / antes / diferencia si compara).
4. **Columnas**: el tipo suma «Gráfico de columnas (verticales)» (un
   `chart_bar` con `bar_orientation: 'vertical'`), «Cómo se dibuja» pasa a
   dos tarjetas con dibujo, y un gráfico de barras nuevo agrupado por una
   fecha arranca en columnas.
Sin migración (`settings` del tablero es un registro libre).

### ADR-S114 — Informes: documentos armados con bloques de varias listas (RETIRADO en v0.1.492 — ver ADR-S118)

**Contexto.** Los tableros muestran una grilla viva de widgets de cualquier
lista, pero no sirven para mandar «el resumen del mes»: no tienen orden de
lectura, ni texto entre los números, ni se descargan como un documento, y el
envío programado (ADR-S50) manda la grilla tal cual. El pedido (J1) era un
informe que junte varias listas, se descargue en PDF o Excel y se programe.

**Decisión.**
1. **Objeto propio**, no un modo del tablero: tabla `reports` (RLS por
   empresa, misma visibilidad `workspace | private | roles` que los
   tableros) con `blocks` (jsonb) y `settings` (período, comparación, icono,
   color). Bloques: `heading`, `text` (formato sencillo), `widget` (dato),
   `columns` (2-3 datos), `divider`, `page_break`. Topes: 40 bloques, 60 de
   datos, 20.000 caracteres por texto. Validación estricta al guardar y
   lectura tolerante al leer (lo roto se descarta y se cuenta).
2. **Un bloque de datos ES un widget de tablero** (`WidgetSpec` con su
   `list_id` y su `config`, tipos `kpi | gauge | stat_delta | chart_* |
   funnel | table | pivot | forecast`): se calcula con
   `DashboardsService.evaluateWidgets` y se dibuja con los mismos
   componentes y con `buildWidgetReport`. No hay un segundo motor de datos.
   Listas y campos por ID (regla de oro nº 1); una lista de otra empresa se
   rechaza al guardar.
3. **Un pedido por informe** (`bundle`): todos los bloques en una pasada con
   el ACL de quien mira, la zona horaria de la empresa y cada bloque aislado
   (`{__error}`). El período y la comparación del informe (ADR-S113) pisan
   los de cada bloque; quien mira puede cambiarlos sin guardar.
4. **Lista sin acceso = bloque que lo dice.** Antes de calcular se mira el
   acceso efectivo de quien pregunta a cada lista (rol, rol propio, persona,
   equipos); una lista con `view: none` no se calcula y su bloque devuelve
   «No tienes acceso a esta lista.»; sus campos y nombres tampoco viajan al
   PDF ni al Excel. Un admin ve todo.
5. **Descargas desde el mismo modelo**: PDF con pdfmake en el hilo de PDF
   (tipo de tarea `report`), Excel con un escritor propio en shared
   (`buildXlsxWorkbook`: portada + una hoja por bloque, nombres de hoja
   únicos, números como números, texto peligroso como texto).
6. **El envío programado es el de los tableros**:
   `dashboard_subscriptions` suma `report_id` y un CHECK exige exactamente
   uno de `dashboard_id` / `report_id`. Mismo scheduler, cola, cuota,
   destinatarios, Problemas y prueba; el correo cambia sus textos («el
   informe») y adjunta el PDF del informe. La fuente «informe» se registra al
   arrancar el módulo para no crear una dependencia circular con tableros.

**Consecuencias.** Migración 0142. Los informes no van a la papelera (borrar
es definitivo y en cascada con sus envíos) y no tienen módulo del plan propio
(siguen a `view_dashboards` / `manage_dashboards`). Migrar una empresa los
lleva con bloques re-mapeados y envíos pausados. Quedan fuera por ahora:
plantillas de informes y herramientas del asistente/MCP para leerlos o
proponerlos.

### ADR-S115 — Funciones de la lista: cada lista enciende lo que usa (v0.1.475)

**Contexto.** La ficha de cada registro fue sumando funciones: descripción,
resumen con IA, subtareas, checklists, dependencias, tiempo registrado y el
aviso de duplicados (ADR-S106). Todas valían en todas las listas. En una lista
simple —unos clientes, unas anualidades, unos pagos— eso era ruido, y el aviso
de duplicados con las reglas sugeridas aparecía en TODO registro con un correo
o un teléfono repetido, aunque repetirse fuera lo normal (el mismo cliente paga
varias anualidades). Reporte del usuario sobre «Anualidades LIC».

**Decisión.**
1. **`lists.settings.features`** (sin migración de esquema) con siete claves:
   `description`, `ai_summary`, `subtasks`, `checklists`, `dependencies`,
   `time_tracking`, `duplicates`. Schema y lectores en
   `packages/shared/src/schemas/list-features.ts`. Lectura tolerante por
   clave: una clave que falta se lee como antes de esta versión (encendida),
   salvo `duplicates`, que sin dato vale sólo si la lista tiene reglas propias
   y no las apagó. Al guardar siempre se escribe el objeto completo.
2. **Apagar esconde, nunca borra.** La función sale de la ficha (modal,
   página y ficha diseñada: los bloques con `BLOCK_FEATURE`), de la tabla (los
   indicadores de descripción, checklist y bloqueo no se calculan en el
   servidor) y de los menús. Al encenderla vuelve todo como estaba. La única
   excepción: las subtareas que ya existen se siguen viendo (si no, quedarían
   registros sin forma de abrirlos); apagadas, sólo deja de ofrecerse crear
   nuevas.
3. **El servidor también la respeta**, no sólo la interfaz: resumir o escribir
   con IA, sumar una dependencia y el aviso de duplicados (`check`,
   `forRecord`) responden 409 `list_feature_off` o vacío; el asistente y el
   MCP lo reciben como error corregible y pueden encenderla con
   `propose_update_list` (`features`). `updateSettings({enabled})` de
   duplicados escribe `features.duplicates`.
4. **Valores de fábrica**:
   - listas que ya existían (migración 0143): **según el uso** — encendido lo
     que la lista ya usa (algún registro con padre, checklists o un campo de
     progreso, dependencias o su configuración, entradas de tiempo o un campo
     «Tiempo registrado»), descripción y resumen con IA encendidos, y el aviso
     de duplicados sólo con reglas elegidas a mano. Sólo toca listas sin
     `features`;
   - listas nuevas en blanco, desde un archivo o de Airtable: sólo
     descripción y resumen con IA (`LIST_FEATURES_BASE`);
   - de una plantilla del sistema: las que declara la plantilla (proyectos:
     subtareas, checklists, dependencias y tiempo; soporte: tiempo; CRM:
     duplicados); duplicar una lista copia las suyas;
   - armadas por la IA: las que sugiere el tipo de lista
     (`suggestListFeatures`).
5. **Dónde se elige**: Configuración de la lista → **Funciones** (grupo «La
   lista»), con un interruptor por función, su explicación y lo que pasa al
   apagarla; quien no administra listas las ve sin poder cambiarlas. Cada
   toque guarda sólo esa clave (el PATCH de ajustes mezcla con la fila
   bloqueada) y el interruptor se mueve al instante.

**Consecuencias.** Migración 0143. Una lista vieja no pierde nada que use, y
las que tenían el aviso de duplicados sólo por las reglas sugeridas dejan de
mostrarlo. Un reemplazo interno de `settings` (sin mezcla) conserva
`features`: perderlas volvería a encender todo. Quedan fuera por ahora:
apagar comentarios, actividad y archivos (son de toda ficha) y funciones por
rol dentro de una misma lista.

### ADR-S116 — Tableros con aspecto de informe profesional (v0.1.478 →)

**Contexto.** El usuario (2026-12-03): los tableros «todavía no están al nivel
de un dashboard de informes profesional o una página que parezca un informe
para mostrarle a un cliente». Diagnóstico sobre los tableros de las plantillas
con datos: barras pintadas con el color de cada opción (un arcoíris sin
significado), contenido flotando centrado en tarjetas altas, indicadores sin
variación ni tendencia, subtítulos técnicos («Conteo · Oportunidades»), tablas
con columnas vacías, la barra de arriba con dos desplegables técnicos y cinco
botones iguales, y nada para mostrar a un cliente (logo, rango de fechas, PDF
prolijo). Se le mostró una maqueta (lienzo «Maqueta: tablero de Ventas
rediseñado») y respondió «Me gusta la maqueta, haz todas las fases».

**Decisión — cuatro fases, una versión cada una.** Informes (ADR-S114) y el
enlace público (ADR-S50) dibujan con el mismo `WidgetRenderer`: lo que mejora
la base visual les llega sin código propio.

1. **Base visual (v0.1.478).**
   - Tokens de color de los gráficos en `globals.css`: `--imcrm-chart-accent`
     (`#0e88a8` claro / `#22a6c4` oscuro: el verde azulado de la app con la
     saturación que el chequeo de daltonismo pide a una serie), `--imcrm-chart-muted`
     (gris de «sin valor», «Otros» y lo que no cuenta), `--imcrm-chart-grid` y
     `--imcrm-cat-1..8`, paleta de categorías en ORDEN FIJO validada con el
     script de la guía de visualización (separación para daltonismo ≥ 8 entre
     vecinos, en claro y en oscuro). `paletteColor(i)` recorre esos 8 (antes
     12 tonos de las opciones).
   - **Barras y embudo: un solo color sin elegir** (`config.bar_colors`:
     `single` | `options`). Una serie se lee de un vistazo; el color de cada
     opción queda a un clic («El color de cada opción»). El embudo usa una
     escala de UN tono (`rampColor`: el color mezclado con la superficie en la
     primera etapa y con la tinta en la última, por `color-mix`, así sigue al
     modo oscuro), también validada como escala ordinal. Torta y series de un
     desglose siguen con el color de la opción (ahí el color ES la identidad)
     y, sin color propio, la paleta nueva.
   - Barras y etapas **arrancan arriba** (antes centradas con aire arriba y
     abajo), sin fondo gris detrás, sin transparencia, base cuadrada y punta
     redondeada; la cifra afuera, a la derecha.
   - **Torta**: aro más delgado con 2 px de aire entre partes, el % en la
     leyenda (dentro del aro sólo si se pide: el blanco sobre amarillo no se
     leía) y una forma nueva, **«Barra segmentada»** (`config.pie_style: 'bar'`),
     para un todo partido en pocas partes.
   - **Indicadores**: número a 30 px con cifras proporcionales, la variación
     del «Comparar con…» (ADR-S113) en una píldora verde o roja al lado y la
     comparación debajo (`compareDeltaParts`); el minigráfico a todo el ancho
     con lavado suave y punto final, que se achica (y no se dibuja con menos
     de 18 px) en un indicador bajo.
   - **Descripción** opcional por widget (`config.description`) que reemplaza
     el subtítulo técnico. El editor del widget la guarda junto con
     `bar_colors` y `pie_style` (el `config` se arma desde cero al guardar: una
     clave sin manejar se perdería).
   - Tablas: encabezado suave, más aire, números a la derecha, y **no se
     dibujan las columnas sin ningún dato** en las filas que se ven.
2. **Ver y editar separados (v0.1.479)**, 3. **Informe para el cliente
   (v0.1.480)** y 4. **Pantalla de tableros y plantillas (v0.1.481)**: se
   detallan en sus adendas.

**Consecuencias.** Los tableros existentes cambian de aspecto sin tocar su
configuración: barras y embudos pasan a un color (vuelven a los de las
opciones con un clic). Un color nuevo de gráfico se agrega a los tokens, nunca
como tono suelto en un widget.

**Adenda fase 2 (v0.1.479) — ver y editar separados.**
- El tablero se abre para **leer** (`editMode` en `DashboardPage`, apagado al
  entrar; `editing = canEdit && !tvMode && editMode`). Leyendo: período,
  filtros, **Compartir**, **Editar** y «…» (Presentar en pantalla completa,
  Configuración, Filtros del tablero, Guardar como plantilla, Eliminar).
  Editando: **Página**, **Añadir widget**, «…» y **Listo**, un aviso de que se
  está editando, y recién ahí arrastrar, agrandar y los botones de cada widget.
  Un tablero vacío se abre editando.
- **Un solo control de período** (`DashboardPeriodPicker`): los atajos, un
  rango propio y, abajo, **Comparar con** (lo de cada widget, el período
  anterior, el mismo del año pasado, no comparar). Mismos valores y mismo
  guardado en el navegador que los dos desplegables de antes
  (`imcrm-dash-period-<id>`, `imcrm-dash-compare-<id>`). El botón dice «Este
  mes · vs período anterior».
- La etiqueta del período de un widget no se muestra cuando la comparación ya
  lo dice (también en el indicador) y se corre a la izquierda del ícono.
- Los bloques de **título** se dibujan como encabezado de sección (17 px, pegado
  abajo, con su explicación al lado): con ellos el tablero se ordena en partes.
- El recorrido de Tableros apunta a «Editar» (`dashboard-edit`) y el guion de
  capturas entra al modo edición antes de añadir o editar.

**Adenda fase 3 (v0.1.480) — el tablero como informe para un cliente.**
- **PDF con aspecto de informe** (`dashboard-pdf.ts`): encabezado con el logo
  de la marca (`branding.logo_file_id`, PNG o JPG hasta 2 MB; cualquier
  problema = sin logo, nunca sin PDF), el nombre de la marca o la empresa,
  «Informe del tablero», el período en palabras (`pdfPeriodText`: «Del
  01/11/2026 al 30/11/2026 · vs período anterior», con las fechas de la
  empresa; sin período del tablero no se dice) y «Datos al …»; el título
  grande con la descripción; los indicadores y los gráficos de categorías de a
  DOS por fila (`pdfRows`) y las tendencias, tablas y tablas dinámicas a lo
  ancho; pie con empresa · tablero · página.
- **Descargar PDF** (`DashboardPdfService`): desde la app, `GET
  /dashboards/:id/pdf?period&compare&filters` (`view_dashboards`, con el
  acceso de quien lo pide y lo que tiene en pantalla; `dashboardPdfRequestSchema`
  y `dashboardPdfBundle` en shared), en «…» → «Descargar PDF (informe)»; desde
  el enlace público, `GET /public/dashboards/:token/pdf?period` con el acceso de
  quien publicó, el período sólo si lo permitió y **tope de 30 PDF cada 10
  minutos por enlace** (`incrWithTtl`, 429): armar un PDF cuesta y ahí no hay
  sesión. El envío programado adjunta el mismo PDF.
- **Enlace público como informe**: barra de la marca (logo, nombre, «Informe
  del tablero»), período (si se permite) y «Descargar PDF», el título a 28 px,
  la descripción y «Datos al …».
- **Mismos colores en la imagen, el CSV, el correo y el PDF** (shared
  `report.ts`): `REPORT_PALETTE` = la paleta de la app, barras de un color y
  embudo en escala de un tono (`reportRampColor`) salvo `bar_colors:
  'options'`, el gris nuevo de «sin valor», barras del SVG desde la izquierda
  y sin fondo, la descripción del widget como subtítulo, y un indicador con
  prefijo propio ya no repite el símbolo de la moneda («$$»).

**Adenda fase 4 (v0.1.481) — la pantalla de tableros y las plantillas.**
- **Miniatura** de cada tablero en el índice (`DashboardThumbnail`): sus
  widgets en su lugar de la grilla (12 columnas; recorte en 11 filas) con un
  dibujito por tipo en los colores de los gráficos. Sin pedir datos: sale de
  la definición que ya trae la lista. La tarjeta pasa a miniatura + nombre +
  descripción + «N widgets» (sin contar los bloques de contenido) + editado.
- **Plantillas como un informe**: las 8 de «Nuevo dashboard»
  (`system-dashboards.ts`) y los tableros de las plantillas principales
  (Ventas, Cartera, Avance del proyecto, Salud del soporte, Stock en
  `system-catalog.ts`) nacen con **títulos de sección** (`section()`: bloque
  `heading` sin lista, a lo ancho), una **descripción** en cada widget, alturas
  justas (embudo y barras de 4 filas, tablas de 5) y la barra segmentada donde
  se lee mejor. Los demás tableros de plantillas siguen igual de armados y
  ganan la base visual. Los tableros que ya existen no cambian.
- Las pruebas del catálogo aceptan widgets sin lista sólo si son títulos.

**Anexo v0.1.499 — PDF y correo sin columnas.** El usuario vio el PDF «horrible
y como en 2 columnas»: los gráficos emparejados de a dos quedaban angostos
(rótulos cortados, la leyenda de la dona montada sobre las cifras) y los KPIs
con cifras de tamaños distintos. Decisión: **sólo los indicadores van en
grilla** (`pdfSections` + `kpiGridRows`: de a tres, cuatro si las cifras son
cortas, dos y dos si son cuatro largas; los medidores con meta en su fila; la
misma letra para todas las cifras del grupo con `kpiValueSize` y el alto justo
con `kpiCardHeight`); **todo lo demás va a lo ancho**, cada gráfico en una
tarjeta con borde y esquinas redondeadas (`widgetReportSvg({ card: true })`).
Portada: franja suave del color de la marca a todo el ancho (cualquier logo se
lee) con empresa, período, título y el filete del acento; «Lo más importante»
como recuadro destacado; títulos de sección con su marca de color; pie con
filete. Las tablas reparten el ancho según el contenido (montos, fechas y
porcentajes completos; se recortan las de texto). El correo sigue la misma
línea: filete de la marca, la empresa en versalitas, KPIs en tarjetas iguales y
cada gráfico en su tarjeta.

**Anexo v0.1.500 — el PDF ES el tablero.** El usuario lo corrigió enseguida:
quiere el PDF «como se ve en el dashboard diseñado, con las columnas y todo lo
que le ajusté», no un ancho fijo. Reemplaza el armado de v0.1.499 cuando los
bloques traen su `layout` (siempre, desde `pdfBlocks`): hoja **A4 horizontal**
y la grilla del tablero (12 columnas, filas de 64 px, 12 px entre widgets,
`dashboard-pdf-grid.ts`) reproducida en filas y columnas de pdfmake — cada
fila junta los widgets que se pisan en vertical; dentro, columnas por `x`/`w`
(widgets apilados como en la pantalla, huecos vacíos). Cada widget se dibuja
con su ancho y alto del tablero a 1040 px y se escala a la hoja. Una fila más
alta que la hoja se achica entera; un título solo en su fila va pegado a la
siguiente; los KPIs de una fila comparten el tamaño de la cifra. La torta en un
recuadro angosto sale como en la app (barra repartida y la lista debajo). Sin
`layout` (llamadas viejas) sigue el armado vertical de v0.1.499.

### ADR-S117 — Estilos de tablero: Estudio, Nocturno e Informe (v0.1.484 →)

**Contexto.** Tras ADR-S116 el usuario pidió (2026-12-03) que los tableros se
vean «premium» y con estilos prediseñados para aplicar al tablero completo.
Una primera maqueta (seis variantes de color y borde) no le gustó: «muy
simple». Se revisaron referencias (Stripe, Linear, Vercel, Tremor, informes de
consultoría «storytelling with data») y una segunda maqueta con tres
direcciones —**Estudio** (claro), **Nocturno** (oscuro con brillo) e
**Informe narrado**— le gustó entera: «implementalas todas». Lienzo:
https://claude.ai/artifact/TgBzA5vAoSkjp77fkzFpuE (página «Segunda propuesta»).

**Decisión — el motor de gráficos NO cambia.** Todo lo de la maqueta se dibuja
con el motor propio (HTML/SVG), el mismo del PDF, la imagen y el correo
(`packages/shared/src/dashboard-report`). Una librería (ECharts ~300 KB)
obligaba a rehacer 15 tipos de widget y las exportaciones.

**El estilo es del tablero**: `settings.style` ∈ `estandar | estudio |
nocturno | informe` (`dashboardStyleOf` en shared; desconocido = estándar).
El front lo aplica con un atributo en la raíz del tablero
(`data-dash-style`) y variables CSS; los widgets leen el estilo por contexto
(`useDashboardStyle`) sólo para lo que el CSS no alcanza (curvas, brillo,
resaltado). Nocturno fuerza el tema oscuro en el tablero
(`data-imcrm-theme="dark"`, también en los recuadros por portal); Informe
fuerza el claro (es una hoja) con títulos en Lora (fuente propia, también en
el PDF); Estudio y Estándar siguen el tema de la app.

**Fases (una versión cada una):**
1. **Estilos** (v0.1.484): selector «Estilo» al editar (con miniaturas),
   tarjetas, fondo, tipografía y detalles de gráficos por estilo (curvas
   suaves y área degradada en Estudio/Nocturno, brillo en Nocturno, en
   Informe una serie resaltada y el resto en gris con rótulos directos),
   cifras con la unidad más chica y «antes: …» bajo el indicador comparado.
   Lo usan la app, el enlace público y la presentación.
2. **Variantes de widgets** (v0.1.485): indicador «cifra principal» con su
   gráfico comparado, barras como lista (etiqueta dentro de la barra), meta
   como barra con marcador y anillo con degradado, tabla con tendencia y
   estado.
3. **Widgets nuevos** (v0.1.486): «Lo más importante» (conclusiones
   automáticas por reglas, sin IA obligatoria), mapa de calor día × hora,
   seguimiento por día y gráfico de pendiente (antes → ahora).
4. **Informe narrado completo** (v0.1.487): anotaciones sobre los gráficos,
   portada del PDF y del enlace público según el estilo, y plantillas que
   nacen con estos estilos.

**Cómo quedó la fase 4 (v0.1.487).** Las notas viven en la config del widget
(`annotations: [{date, text}]`) y caen en el período de su fecha con UNA
función compartida (`placeChartNotes`) para la app y el PDF. El PDF toma el
estilo del tablero (`reportThemeForStyle`: en Informe resalta y usa Lora; en
Estudio/Nocturno, curvas suaves) y siempre es claro (se imprime). Las frases
de «Lo más importante» se arman en shared (`buildInsights`) y en el PDF van
como texto nativo de pdfmake (el SVG de pdfkit separa cada `<tspan>` con un
espacio de más). Las plantillas de tablero pueden nacer con `settings.style`.

**v0.1.488 — formas en el PDF y «Ajustes» del estilo.** El reporte lleva la
forma de cada widget y el SVG la dibuja (cifra principal, lista, anillo,
barra con marcador, antes → ahora, seguimiento por día). Sobre el estilo, el
usuario ajusta el color de los gráficos (`style_accent`) y la letra de los
títulos (`style_title_font`); el fondo y la letra del texto son los de
«Página» (`page.bg`, `page.font`): un solo valor, y con un estilo el fondo
pinta la raíz del tablero en vez de un recuadro adentro. El PDF usa color y
letras, nunca el fondo (se imprime).

**Consecuencias.** Un tablero viejo no cambia (estándar). El estilo no toca
datos ni permisos. Cada fase lleva su novedad y su línea de ayuda; la fase 1
regraba las capturas de Tableros.

### ADR-S118 — Se retiran los Informes: cada uno pasa a ser un tablero (v0.1.492)

**Contexto.** Los Informes (ADR-S114, v0.1.464) nacieron de la idea J1 del
banco, cuando el tablero no servía para mandar «el resumen del mes». Después
el tablero sumó todo lo que los justificaba: secciones con título y texto,
modo informe para el cliente, PDF con estilo y con todas las formas, envíos
programados, «Lo más importante» y notas (ADR-S116, S117). El usuario
(2026-12-04): el editor de informes «no deja modificar tamaños, estilos ni
nada… ni siquiera tiene la ayuda de IA» y duplicaba el de tableros. Eligió
retirarlo.

**Decisión.**
1. **Migración 0144**: cada informe pasa a un TABLERO con estilo Informe, en
   el mismo orden y sin perder datos (título → `heading`, texto → `text` en
   texto plano, separador → `divider`, dato → el mismo widget, columnas →
   lado a lado con el alto del mayor, salto de página → nada). Hereda nombre,
   descripción, visibilidad, roles, dueño y fecha; `from_report_id` recuerda
   de dónde vino. Sus envíos programados pasan al tablero (`report_id` →
   `dashboard_id`). La tabla `reports` queda vacía (se borra en una limpieza
   posterior: varias listas explícitas de tablas la nombran).
2. **Período por defecto del tablero** (`settings.default_period` /
   `default_compare`): el del informe. Manda cuando quien mira no eligió otro
   (en su navegador, en el pedido del PDF, del enlace público o del envío).
3. **Lo único propio que se rescata**: «Descargar Excel» del tablero
   (`GET /dashboards/:id/xlsx`, portada + una hoja por gráfico, el mismo
   escritor de shared).
4. Se quitan el módulo `reports` del API (rutas, servicio, PDF propio), el
   editor y la pestaña del front, la sección del panel y la guía/artículo
   (reescritos: «un informe se arma con un tablero»). `/reports/:id`
   redirige al tablero convertido (los enlaces de correos viejos siguen
   llevando a algún lado).

**Consecuencias.** Un solo editor que mejorar. Queda código muerto menor en
los envíos (la fuente «informe», sin quien la registre) y el schema de
informes en shared, a limpiar junto con la tabla.

**Anexo v0.1.493 — limpieza y lo que se rescata del informe.**
1. **Migración 0145**: borra `reports`, la columna `report_id` de
   `dashboard_subscriptions` (con su CHECK e índice) y deja `dashboard_id`
   NOT NULL. Se niega (RAISE) si queda algún informe sin convertir. Fuera
   también el schema de informes de shared (queda `reportPeriodText` /
   `reportCompareText` para el Excel), la fuente «informe» de los envíos y
   `reports` de las listas explícitas (borrar empresa, migrar empresa). Una
   copia de empresa hecha ANTES de retirarlos se importa convirtiendo sus
   informes con la misma regla (`reportBlocksToWidgets` en shared), ahora
   conservando el formato del texto.
2. **El PDF del tablero lleva el tablero entero**: títulos de sección (con su
   subtítulo), textos y separadores, en el orden en que se ven
   (`DashboardSnapshotService.pdfBlocks`). Un título va en el mismo bloque
   irrompible que la fila que presenta si los dos caben en una hoja, para no
   quedar solo al pie (la regla `pageBreakBefore` de pdfmake no sirve: anota
   un bloque irrompible en la hoja donde lo intentó primero).
3. **Texto con formato sencillo** (`parseSimpleText` en shared): `## subtítulo`,
   `- viñeta`, `**negrita**`, `[enlace](https://…)` — sólo enlaces http(s),
   nunca HTML. Lo leen igual el bloque de la app y el PDF (enlaces que se
   pueden pulsar).
4. **Fijar el período en el tablero**: al pie del selector de período, quien
   puede editar guarda lo elegido como `default_period`/`default_compare`
   (o lo quita). `withDashboardDefaults` (shared) lo aplica en el cálculo y en
   el texto del período del PDF, el Excel y el correo; el enlace público
   devuelve el período efectivo y `default_period` para mostrarlo.
5. **El envío programado, a la vista**: «…» → Programar envío por correo
   (abre la pestaña de correo de Compartir); un envío nuevo trae el PDF
   marcado por defecto.
No se rescatan el salto de página ni la portada (el PDF ya abre con logo,
título y período).

### ADR-S119 — Estados con grupo: abierto, hecho o cerrado (v0.1.502)

**Contexto.** Del análisis de ClickUp (`docs/analisis-clickup.md`, A17, K3 y
A19). «Terminado» se adivinaba por la ETIQUETA de la opción del estado
(completado, hecho, cerrado…: `isDoneOptionLabel`). Un estado final llamado
«Pagado» o «Al día» no contaba, y nada distinguía «hecho» de «cancelado».

**Decisión.**
- Cada opción de una selección puede llevar `group: 'open' | 'done' |
  'closed'` (`selectOptionSchema`). En el editor de opciones, **Es el estado de
  la lista** prende los grupos (los propone según la etiqueta) y cada opción
  elige el suyo. Sin grupos, todo sigue como antes: la etiqueta decide
  (`optionStatusGroup`; lo cancelado/perdido/descartado se deduce «cerrado»).
- `pickStatusField` prefiere la selección que tiene grupos; si no hay, la
  que se llama estado/etapa, o la primera.
- Terminado = hecho o cerrado (`finishedStatusValues`): lo usan `doneRuleFor`
  (dependencias, aviso al cerrar, carga de trabajo, automatizaciones) y la
  consulta de Mi trabajo. Una fecha con «Resaltar vencidas» de un registro
  terminado no va en rojo (tabla, kanban, tarjetas: `DoneRuleProvider`; la
  cuenta regresiva de la ficha diseñada dice «Terminado»).
- **K3** — la ficha muestra el estado arriba (`RecordStatusControl`): la
  píldora con su color (menú por grupos), «›» al siguiente en el orden de las
  opciones y ✓ a la primera «hecho» (o «cerrado» si no hay). Se guarda al
  instante (no espera a «Guardar»); en el celular, sin el ✓.
- **A19** — el aviso al cerrar (`guardClose`) suma los ítems del checklist sin
  marcar y las subtareas abiertas a los bloqueantes: «Todavía tiene
  pendientes · Quedan 2 ítems del checklist sin marcar. ¿Cerrar igual?».

**Consecuencias.** Sin migración: el grupo vive en la config del campo
(JSONB). Las listas existentes no cambian hasta que alguien marca los grupos.

**Addendum v0.1.506 (A18) — tiempo en cada estado.** Sin tabla nueva: se suma
desde la actividad (`diff.f{id} = {from, to}`). `statusTimeSpans` (shared)
arma los tramos por valor; sin cambios registrados (importado, o actividad
depurada por la retención) el valor actual corre desde la creación del
registro. La ficha lo recibe en el bundle (`status_time`, del campo de estado,
sólo si quien mira lo ve): el reloj junto al estado y el tiempo de cada uno en
su menú; la ficha diseñada lo dice en la cabecera. El kanban agrupado por un
campo de opciones trae `in_column_since` por tarjeta (una consulta
`DISTINCT ON` por el índice `(tenant_id, record_id, id desc)` sobre las
tarjetas cargadas) y cada columna muestra el promedio de las que se ven.

**Addendum v0.1.511 (A18b) — tiempo en el estado en tableros y tabla.**
Tableros: métrica nueva `avg_days_in_status` (sólo sobre un campo `select`,
si no `400`), el promedio de días desde el último cambio del campo en la
actividad (o la creación) con una subconsulta correlacionada por el mismo
índice; agrupada por el propio estado da «cuánto llevan en cada estado». NO
entra en `metricsFor` (el pie de la tabla calcula todas sus métricas: sería
una subconsulta por fila en cada carga). Tabla: `with_status_since=1` (lista
blanca de `parseListQuery`) suma `status_since` a cada fila con UNA consulta
`lastChangeInTx` por página; la vista lo pide sólo con la columna «En el
estado» encendida (`status_time` en la config de la vista: `hidden_columns`
sólo anota las ocultas). La columna va al lado del estado y es de la tabla
plana (la agrupada arma sus filas en el bundle).

### ADR-S120 — Imagina Proposals como integración de catálogo (v0.1.512)

**Contexto.** El usuario pidió que, cuando en una lista cambia un estado, se
genere una propuesta en Imagina Proposals (su plugin de WordPress de
propuestas, contratos y cobros). Opciones evaluadas: automatización con
«Llamar a un webhook» encadenada (frágil: un contacto existente responde 409
sin id), n8n, un mu-plugin en cada sitio, o una integración nativa.

**Decisión.** Integración de catálogo `imagina_proposals` (categoría nueva
`ventas`, nace en beta), con la MISMA credencial que WordPress (dirección +
usuario + contraseña de aplicación, `api_style` descubierto al verificar)
contra la API del panel `imagina-proposals/v1` (las claves de API del plugin
sólo leen). Dos acciones de automatización:
- `create_proposal`: paso previo en `integration-prepare.ts` (como Teams):
  busca el contacto por correo exacto entre los locales
  (`/contacts/search?providers[]=local`) o lo crea; después
  `POST /templates/{id}/use`. Nace en borrador (las plantillas con textos
  «[…]» se completan en Proposals).
- `send_proposal`: `POST /proposals/{id}/send` (correo o «sólo el enlace»); si
  el plugin no pudo mandar el correo, el paso falla en voz alta.
Ambas guardan en el registro id, número, enlace público
(`<sitio>/propuesta/<hash>/`) y estado (texto, o la opción de una selección
que se llame igual) en campos elegidos (`PROPOSAL_SAVE_KEYS`, como las
reuniones) y dejan `{{propuesta.*}}` (id, numero, enlace, editar, estado,
estado_texto, total, moneda). La plantilla se elige de una lista
(`GET /connections/:id/proposals/templates`).

**Marca blanca.** En todo lo que ve el usuario (tarjeta, ayudas, mensajes,
editor, novedades) se llama **Proposals**, nunca «Imagina …», como «WhatsApp
(Whats)»: la app se revende con otras marcas (lo vigilan `help.test` y
`whats-new.test`).

**Compatibilidad.** El id del contacto llega en `id` (plugin nuevo) o sólo en
`external_id` con `provider_id: 'local'` (versiones anteriores):
`proposalContactId` acepta las dos. Probado de punta a punta contra un
WordPress real con el plugin (SQLite, `sitio-de-prueba.sh` de su skill).

**Fase 2 (v0.1.513) — los avisos de vuelta.** Al conectar (`onAfterKeyConnect`)
la app registra sola un webhook en Proposals (`POST /webhooks`) con un
secreto que genera ELLA (el plugin lo acepta) y lo guarda cifrado en
`secrets.signing_secret`; al borrar la conexión (`onBeforeRemove`) lo quita.
Sin tabla nueva: la dirección es
`/api/v1/public/proposals-hooks/<empresa>/<conexión>/<token>` con un token al
azar en `config.proposals_hook` (la empresa no es secreta; el token prueba la
dirección y `X-Imp-Signature: sha256=<HMAC del cuerpo crudo>` el origen). Cada
aviso se deduplica por el `event_id` del cuerpo firmado (Redis, 2 días; la
cabecera `X-Imp-Event-Id` no va firmada y no se usa; sin `event_id` → 400) y se encola un trabajo
`proposal-event` por automatización con el disparador `proposal_event`
(«Cuando pasa algo en Proposals»: conexión, avisos, el campo con el id de la
propuesta —«Sin repetidos», el que llenó «Crear una propuesta»— y,
opcional, dónde dejar el estado). El motor busca el registro con la MISMA
búsqueda del webhook de entrada (`lookupWebhook`, `matchKey: proposal.id`),
deja el estado (texto o la opción que se llame igual) y corre las acciones con
`{{propuesta.*}}` (más `evento`, `evento_texto`, `motivo`, `correo`). Si la
app no está en https (`APP_BASE_URL`) o el usuario no puede administrar
webhooks, crear y enviar sigue andando y el motivo queda en la conexión.
Pendiente menor: el asistente (MCP) todavía no ofrece este disparador.


### ADR-S121 — Auditoría de seguridad IV: fuerza bruta, bots, colas y accesos prestados (v0.1.514)

**Pedido** (2026-12-17): «una versión de sólo revisión y auditoría profunda de
seguridad… que ni siquiera ataques de fuerza bruta puedan afectarla». Cinco
revisiones en sólo lectura (aislamiento entre empresas, infraestructura,
superficie pública/DoS, acceso, inyección) y cuatro paquetes de arreglos, cada
hallazgo verificado en el código antes de corregirlo. Sin fugas entre
empresas, sin SQL, XSS de servidor ni SSRF nuevos: lo encontrado fue abuso de
recursos, acceso prestado dentro de una empresa y endurecimiento.

**SEC-46 — Acceso, fuerza bruta y sesiones.**
1. argon2 pasa por una compuerta (`auth/argon-gate.ts`: 3 a la vez, fila
   acotada → 503 «mucho tráfico»); el registro mira si el correo existe ANTES
   de gastar un hash. Ya no se puede agotar el pool de hilos con logins falsos.
2. El freno de intentos ya no deja bloquear cuentas ajenas: cuenta por correo
   + red (IPv4, IPv6 /64) y un techo mucho más alto sólo por correo (los
   intentos repartidos en muchas redes igual frenan). Login y portal.
3. Lo que da control de la cuenta pide la contraseña: alta del 2FA, códigos
   de respaldo nuevos, cerrar las demás sesiones. Y una sesión atada a una
   empresa (dominio propio) no toca la seguridad de la cuenta
   (`assertAccountWideSession`). El operador puede quitarle el 2FA a otra
   cuenta (queda en la bitácora).
4. Cambiar la contraseña revoca los tokens de API/MCP y las conexiones OAuth
   (y lo dice); impersonando no se crean tokens ni se autorizan conexiones.
5. Los enlaces de restablecer/invitar llevan la «generación» de la contraseña:
   canjear uno o cambiarla invalida los demás pendientes.
6. Códigos de 6 dígitos de la firma y de la agenda: el intento se cuenta
   (atómico) ANTES de comparar; una ráfaga en paralelo no pasa de 5.
7. La consola de plataforma exige 2FA activo y una sesión que lo pasó (o lo
   activó). Salida de emergencia `PLATFORM_ALLOW_NO_2FA=1` (avisa al arrancar
   en producción; los scripts de desarrollo la traen puesta).
8. «Olvidé mi contraseña» responde igual y antes de buscar la cuenta (el
   correo sale después): no revela por el tiempo si existe.
9. Registro público: campo trampa + sello firmado (mínimo 2 s, vence a las
   6 h) + captcha con las llaves de la PLATAFORMA si existen (falla cerrado;
   se dibuja en un iframe propio bajo `/api` con su CSP, la app sigue sin
   scripts de terceros) + `REGISTRATION_OPEN=false` lo cierra. Invitar exige
   el correo confirmado (aceptar una invitación ya lo confirma).
10. Sesiones: Redis guarda `sess:<sha256(token)>` (las viejas se migran al
    usarse), duran como máximo 90 días aunque se usen, y el token ya no viaja
    en el JSON de login/registro/2FA (sólo en la cookie).
11. OAuth: reusar un refresh ya rotado revoca la conexión entera; el registro
    dinámico de clientes tiene cupo diario por red ancha (/24, /48) además del
    global.

**SEC-47 — Automatizaciones y colas.**
1. Una automatización guarda a lo sumo 100 pasos contando ramas, repeticiones
   y «Si falla» (`automation-limits.ts`, el editor avisa antes). Las viejas
   más grandes siguen corriendo.
2. Presupuesto por corrida: 1.000 pasos ejecutados, 250 llamadas
   (webhook/conector) y 10 minutos; pasarlo la termina como fallida con el
   motivo («Si falla» no la atrapa). Cada reanudación tras una espera empieza
   presupuesto nuevo. (Más alto que lo pensado: «Repetir por cada vinculado»
   permite 200.)
3. Cupo por empresa en el worker: a lo sumo `AUTOMATIONS_TENANT_CONCURRENCY`
   (3) corriendo a la vez; la que llega de más vuelve demorada sin ocupar el
   lugar y se despierta cuando termina una de su empresa
   (`tenant-run-slots.ts`, arriendos en Redis que vencen solos).
4. Webhooks de eventos: se reparten por empresa (la más vieja de cada una
   primero) con un pool que no espera al más lento; con varias empresas en
   espera, 2 en vuelo por empresa.
5. Avisos de Proposals: el duplicado se decide sólo por el `event_id` del
   cuerpo FIRMADO (la cabecera no va firmada).
6. Las cabeceras que se muestran (probar webhook, historial, probar conector)
   ocultan los secretos de la conexión en cualquier cabecera, y probar una
   conexión guardada sin credencial nueva usa su forma de autenticar guardada
   (no se puede mover el token a una cabecera visible).
7. Un campo `constructor` ya no escribe en el `Object` global (pie de tabla):
   objetos sin prototipo, y `constructor`/`prototype`/`__proto__` se bloquean
   sólo para campos NUEVOS (el slug sale `campo_constructor`).

**SEC-48 — Red, límites, dependencias y operación.**
1. Topes de tiempo HTTP (request 300 s, conexión 120 s, keep-alive 72 s;
   `HTTP_*_MS`): una conexión lenta a propósito ya no retiene el servidor.
2. `HOST`: en producción el API escucha en 127.0.0.1 (el proxy de la
   máquina); `env-heal.sh` lo agrega si falta.
3. `UV_THREADPOOL_SIZE=16` (primer import, `threadpool.ts`, y en las unidades).
4. Límite por IP con bolsas por clase de ruta (login, OAuth, avisos, salud,
   resto) y 100.000 claves; sólo `/health/live` y las sondas desde loopback
   van sin límite; la sonda de salud se mide una vez por segundo.
5. El `ask` de Caddy desde loopback no gasta cupo y recuerda 30 s un dominio
   que no es de nadie; la tienda descarta un Host desconocido antes de
   consultar (no envenena la caché pública).
6. Dependencias: engine.io, ws, tedious, cross-spawn, semver, dompurify y
   react-router al día; `pnpm audit --prod` sin vulnerabilidades conocidas.
7. Diagnóstico «Redis sin contraseña» en Plataforma → Diagnóstico (runbook
   §9). Copias con `umask 077` y la contraseña por `PGPASSWORD`; unidades con
   `UMask=0077` (por eso `deploy.sh` deja legible `web/`).
8. CI de sólo lectura salvo publicar; la versión entra por variable de entorno
   validada; acciones fijadas por SHA; la clave de firma sólo en los pasos que
   firman. La página de rescate ya no tiene bloqueo global (por IP, IPv6 /64)
   y «Salir» invalida la cookie.

**SEC-49 — Accesos prestados dentro de una empresa.**
1. Tablero: si otra persona cambia lo que calcula (widgets, listas, filtros),
   el enlace público pasa a SU acceso (la regla de los agentes: quien guarda,
   responde) y los envíos programados de otros se PAUSAN con el motivo y un
   Problema para su dueño (no se reasignan: los destinatarios los eligió él).
2. Un agente de IA pedido por una persona (desde el registro, en lote,
   «Probar») lee y escribe con el acceso del dueño Y el de quien lo pidió: no
   ve listas, campos ni registros que esa persona no ve.
3. Hoja de horas: un registro que quien mira no puede ver sale como
   «Registro #id» (las horas cuentan igual).
4. Tienda: un pedido sin pagar por WhatsApp/transferencia/contra entrega que
   sigue «Nuevo» se cancela a las `offline_hold_hours` (48 h; 0 = nunca) y
   devuelve el stock; captcha encendido sin llaves → Problema.
5. Enlaces `javascript:` bloqueados en el botón de la ficha/portal, los
   bloques simples y la imagen de los tableros (`lib/safeHref.ts`).

**Queda en manos del operador** (no lo puede hacer la auto-actualización):
contraseña de Redis, firewall del 3001, volver a correr
`install-guardian.sh` (UMask en systemd; el pool de hilos ya lo fija la
app), sacar al usuario de la app del grupo `docker` (con
cuidado: las copias lo usan), la clave de firma de releases y las llaves de
captcha de la plataforma para el registro. (v0.1.515: `chmod 700 shared/` lo
hace `env-heal.sh` en cada actualización, sin root.)

### ADR-S122 — Estilos de la ficha diseñada: Limpia, Ejecutiva, Destacada y Clásico (v0.1.517)

**Pedido** (2026-12-20): «quiero hacer la ficha diseñada de los registros que
pueda hacer diseños más bonitos y profesionales… los que hay actualmente no me
gustan». Se analizó: el modelo v3 (ADR-S26: cabecera, páginas, secciones,
columnas, bloques) y el editor alcanzan; lo feo era la capa visual (cajas con
borde dentro de cajas, títulos de bloque chicos, chips sueltos, mucho campo
vacío). Se hizo una maqueta con tres direcciones y el usuario respondió «me
gustan todas, déjalas como estilos que cada lista elige».

**Decisión.**
1. **El estilo es de la lista, no del diseño**: `settings.record_layout_style`
   (`clean` | `executive` | `spotlight` | `classic`, schema
   `recordStyleSchema` en `shared/schemas/record-style.ts`, lector
   `readRecordStyle`, por defecto `clean`). El mismo diseño v3 se dibuja con
   cualquiera de los cuatro: cambiar de estilo no toca qué va en cada lugar.
   El editor lo guarda en el mismo PATCH que el v3; Apariencia de la lista lo
   cambia solo.
2. **Migración 0148**: las listas que ya tenían su propio diseño guardado (v3
   o `crm_template_id='custom'`) quedan en `classic` — nadie ve cambiar una
   ficha que armó a mano. Las demás (plantillas integradas) estrenan Limpia.
3. **Los estilos fijan su geometría**: `resolveTheme(theme, style)` devuelve
   `style`; Limpia (radio 10, espacio 24, plano), Ejecutiva (12, 16, con
   borde), Destacada (18, 16, tarjetas suaves). Esquinas/espacio/tarjetas del
   tema siguen valiendo sólo en Clásico; el acento vale en todos. El dibujo
   vive en CSS (`[data-lay-style]` en la raíz, variables `--lay-accent` y
   `--lay-gap`), así la ficha, la ventana flotante y el lienzo del editor
   comparten las mismas reglas.
4. **Cabecera por estilo** (`LayoutHeader`): Limpia sin caja (miga + título
   grande + etapas en línea), Ejecutiva en tarjeta con iniciales/foto y etapas
   en chevrones, Destacada con portada oscura del color de la lista (o la
   imagen de portada), etapas en barra y **cifra destacada**
   (`header.figure_field_id`: sin definir = el primer chip numérico, `null` =
   ninguna, número = ese campo; sale de los chips para no repetirse). Las
   secciones con tono se dibujan como banda propia de cada estilo.
5. **Campos vacíos plegados** en los estilos nuevos: «N campos vacíos» cuando
   hay al menos 2 vacíos y queda alguno lleno. Nunca se pliegan los
   obligatorios, los botones, las casillas, ni lo que estaba lleno al abrir o
   se llenó después (no desaparece lo que se está editando). En el editor no
   se pliega nada.
6. **Fuente**: Destacada usa Poppins en títulos (auto-alojada: la CSP no
   permite fuentes externas), inyectada una vez con `useLayoutFonts`.
7. **El portal del cliente seguía en Clásico**. Desde v0.1.529 tiene su propio
   estilo (`settings.portal_layout_style`, lector `readPortalStyle`), aparte del
   de la ficha del equipo: la migración 0156 dejó en `classic` los portales que
   ya existían y los nuevos nacen en Limpia. Al cliente no se le muestra el
   nombre interno de la lista.
8. **Asistente/MCP**: `propose_configure_record_layout` acepta `style`; sólo
   cambiar el estilo no es destructivo. El diseño a medida acepta
   `header.figure_field`. `get_list_schema` informa el estilo.

**Pendiente (fases siguientes)**: recomponer las plantillas integradas pensando
en cada estilo, estilos para el portal, y evitar que la cifra destacada repita
un KPI que ya está en el cuerpo.

### ADR-S123 — Despachar los pedidos de la tienda (v0.1.521)

**Pedido** (2026-12-22): «del resto, haz todo lo que dijiste» — la propuesta
D11: pedidos con acciones rápidas (pagado, preparado, enviado con guía) y aviso
al cliente. Antes el pedido se movía editando el registro y quien compraba no
se enteraba de que su pedido había salido.

**Decisión.**
1. **El estado sigue viviendo en el registro** (`f{status_field_id}`), y se
   cambia con `RecordsService.update`: permisos, historial, automatizaciones y
   la devolución del stock al cancelar son los de siempre. No hay un segundo
   estado que sincronizar.
2. **El envío vive en `shop_orders`** (migración 0149: `shipment` = transportadora,
   guía, enlace y fecha; `notified` = qué avisos ya salieron, por estado). No son
   columnas del registro para no cambiarle la lista a las tiendas que ya existen.
   Las transportadoras se sugieren y se acepta cualquiera; el enlace de rastreo
   se arma solo donde es fijo y verificable (DHL, FedEx, UPS); en las demás se
   pega. Sólo `http(s)`.
3. **El aviso lo decide quien toca el botón** (marcado por defecto al enviar y al
   cancelar). `checkout.notify_status` (apagado) lo manda en CADA cambio, también
   desde la lista, el kanban o una automatización (`RecordChangeHub`), una sola
   vez por estado. Mientras el servicio mueve un pedido, el oyente no actúa.
4. **Varios a la vez** (`POST /shops/:id/orders/status`, hasta 50): cada uno con el
   permiso de quien lo hace; uno que falla no detiene a los demás y se dice cuál.
5. **La hoja se imprime desde la misma página** (`printShopOrders`: su propia raíz
   en el `body` + `@media print`), sin ventanas nuevas. `useMediaQuery` conserva
   su respuesta mientras se imprime: el ancho de la hoja remontaba la app en su
   versión de celular.

### ADR-S124 — Vender más en la tienda: portada, relacionados, filtros y carritos sin terminar (v0.1.521)

**Pedido** (2026-12-22): las propuestas D12 a D15 del banco de ideas («haz todo
lo que dijiste»).

**Decisión.**
1. **Una tienda publicada no cambia sola.** Todo vive en `config` (`home`,
   `related`, `filters`, `recover`) con valores por defecto APAGADOS; sólo
   `defaultShopConfig()` (una tienda nueva) nace con relacionados y filtros. El
   recordatorio nace apagado siempre: escribirle a la gente lo decide la empresa.
2. **La portada son bloques** (banner, categoría, ofertas, lo más nuevo, elegidos;
   hasta 10). El servidor manda sólo ids de productos ya publicados: la página no
   recibe nada que no esté en el catálogo. Un bloque sin productos no se muestra.
   Buscar, filtrar o elegir categoría la aparta; «Inicio» o el logo la devuelven.
3. **Los relacionados son una relación del catálogo consigo mismo** (rol
   `catalog.related`), no una tabla aparte: se editan en el registro, viajan en la
   exportación y respetan permisos. Vacíos, se completan con la misma categoría.
   La lógica (`shopRelatedProducts`) es pura y corre en el navegador.
4. **Los filtros salen de lo que hay**: `shopFacets` sólo ofrece los que separan
   los productos, y desde 6. Nada se consulta al servidor.
5. **El carrito sin terminar es un dato personal y se trata como tal** (tabla
   `shop_carts`, migración 0150, RLS):
   - Se guarda SÓLO si la persona marca la casilla (nunca viene marcada; el
     servidor exige `consent: true`). Desmarcarla lo borra (`/cart/undo`, firmado).
   - Un solo correo por carrito, y ninguno más a esa persona en 7 días. Sale en el
     horario de la Ley 2300 de 2023 (lunes a viernes 8-19, sábado 8-15, ni domingos
     ni festivos: `shopReminderAt`), y trae «no recibir más avisos».
   - Comprar lo cierra; sin movimiento, se borra a los 30 días (retención).
   - El enlace lleva un código al azar y devuelve SÓLO los productos y el cupón:
     nunca los datos de quien lo dejó. Se quita de la barra al abrirlo.
   - WhatsApp es un botón para la empresa (enlace `wa.me` con el mensaje), no un
     envío automático: no depende de tener un número conectado.
6. **No viaja al mover una empresa** (las tiendas tampoco) y no se expone por API,
   webhooks ni MCP.

---

### ADR-S125 — Respuestas apartadas por el anti-robots (v0.1.521)
**Pedido** (2026-12-22): la propuesta D19 («bandeja de respuestas descartadas en
formularios, para rescatar las que eran de una persona»).

**Decisión.**
1. **No hay tabla nueva**: una respuesta apartada es lo mismo que una que espera la
   confirmación del correo —ya validada, con sus archivos, su autorización de datos
   y su vencimiento—, así que vive en `form_pending_submissions` con
   `discarded = true` y lo que decía la trampa (`trap`). Hereda RLS, el barrido de
   vencidas, el borrado de la empresa y la protección de sus adjuntos. Su
   `token_hash` es de un código que nadie conoce: no se puede confirmar desde afuera.
2. **A quien envía se le responde siempre igual** («ok»), se guarde o no: el robot
   no aprende nada.
3. **Sólo se guarda lo que sería una respuesta completa**: sello válido, sin errores,
   no vacía y, si la empresa pide la autorización de datos, con la casilla marcada
   (sin ella no se guarda nada de nadie). Con frenos propios (5 por hora por
   visitante, 60 por formulario): un robot no gasta el cupo de las personas ni llena
   la base (100 por formulario; entra la nueva y se va la más vieja). 15 días.
4. **Rescatar es el camino normal** (`finalize`): cuenta para el cupo, guarda la
   evidencia de la autorización con la fecha en que se aceptó, corre «Cuando se envía
   un formulario» y manda la copia. Con «Confirmar el correo», le llega su enlace. El
   `DELETE … RETURNING` hace que dos clics no creen dos registros; si falla, la
   respuesta vuelve con su mismo id y se dice por qué. No cobra ni suscribe: esas
   pantallas ya las cerró la persona.
5. **Sin aviso automático**: serían avisos de robots. Se ve en la lista de
   formularios y en las estadísticas. Capability `manage_forms`; rescatar queda en
   la bitácora (`form.rescue`).

---

### ADR-S126 — Editor de automatizaciones: un solo lienzo con tres vistas (v0.1.522)

**Pedido** (2026-12-22): el editor a pantalla completa (E7 del banco de ideas).
La primera maqueta gustó en las barras pero no en el lienzo («viejito», «básico»);
de la segunda, con tres formas de ver el flujo, dijo «me gustan todas, déjalas
como vistas y constrúyelo». Antes había dos modos: «Flujo» (la configuración
empujaba los pasos) y «Lienzo» (el panel tapaba y desenfocaba el diagrama).

**Decisión.**
1. **Un lienzo, tres vistas del mismo dato**: «Tarjetas» (de arriba a abajo),
   «Mapa» (de izquierda a derecha) y «Momentos» (cada «Esperar» del camino
   principal abre uno). La vista es una preferencia del navegador, no de la
   automatización: `actions` no sabe cómo se dibuja. Se retiran «Flujo» y «Lienzo».
2. **La disposición es una función pura** (`apps/web/app/admin/automations/canvas/layout.ts`,
   `buildLayout(vista, pasos)`): el alto de cada tarjeta y de cada nota sale de su
   contenido (`cardHeight`, `noteHeight`), no se mide en la pantalla. Cada bloque
   dice cuánto ocupa a cada lado de su eje y el que lo contiene lo ubica con ese
   dato: por eso nada se encima. `layout.test.ts` lo comprueba en las tres vistas
   con flujos de ejemplo y 150 al azar (semilla fija). Mismo flujo, mismo dibujo.
   Consecuencia: si cambia el alto de una pieza en `canvas.css`, cambia también en
   `stepPreview.ts`.
3. **Sin librería de grafos**: el flujo es un árbol con ramas que se vuelven a
   juntar, no un grafo libre. Una librería suma peso al bundle (§13) y posiciones a
   mano que nadie pidió guardar; aquí un paso se mueve de LUGAR, no de coordenada.
4. **La cámara vive fuera del estado de React** (`camera.ts`): mover o acercar sólo
   cambia el `transform` del mundo; las tarjetas no se vuelven a dibujar. Lo que
   depende de ella (el %, el mapa pequeño, el menú de pasos) se suscribe aparte.
5. **Apagar y anotar un paso viven en el paso** (`actionSpecSchema`: `disabled` y
   `note: { text, by }`, hasta 500 caracteres), dentro del JSONB `actions`: sin
   migración, y viajan con versiones, duplicar y plantillas. Un paso apagado se
   salta con todo lo que tiene adentro, el historial lo dice, puede quedar a medio
   llenar (`automationConfigIssues` no lo revisa) y, si lo apagan mientras una
   corrida espera adentro, ésta sigue con lo que viene después. La nota no se envía
   a nadie.
6. **«Actividad» se calcula al leer** (`GET /lists/:list/automations/:id/activity`,
   `automation-activity.service.ts`): sale de la ruta de cada paso que ya guarda
   `automation_runs.actions_log`; no hay contadores ni tablas nuevas. Una ruta
   (`2.then.0`) sólo significa lo mismo mientras el flujo tenga la misma FORMA
   (`flowShape`: qué tipo de paso hay en cada lugar y, en «Según el valor de…», el
   valor de cada rama): se cuenta desde la versión guardada en que quedó con la de
   ahora. Cambiar un texto, poner una nota o apagar un paso no reinicia la cuenta;
   agregar, quitar o mover un paso sí. Tope: 30 días y las 5.000 corridas más
   nuevas. Pide `manage_automations` y ver la lista entera, como el resto del editor.
7. **Lo que se ve al probar es lo mismo que se ve al revisar**: «Probar» y
   «Historial» pintan un resultado por ruta de paso sobre el mismo lienzo
   (`marks.ts`), en modo sólo lectura.
8. **Deshacer guarda el formulario entero** (`history.ts`, 60 cambios; lo que se
   escribe seguido cuenta como uno), no operaciones: cualquier cambio nuevo del
   editor se deshace sin escribir su inverso.
9. **En el celular no hay lienzo**: la misma tarjeta en una columna y un camino a la
   vez. Las vistas, «Actividad» y la lista de pasos son del escritorio.
10. **Las variables se ven con su nombre, se guardan como texto** (v0.1.524): las
   casillas del panel dibujan `{{slug|modificador}}` como una etiqueta, pero lo que
   entra y sale es el mismo texto de siempre (`mergeTagText.ts`: ida y vuelta exacta,
   incluso de lo que no reconoce). Ni el motor, ni el asistente, ni el MCP cambian.
   El panel es angosto en cualquier pantalla: sus grillas miden su propio ancho, no
   el de la ventana.

### ADR-S127 — Lo que se escribe no se pierde: choques, sesión vencida y cortes (v0.1.525)

**Pedido** (2026-12-22): «audita profundamente la app… qué podemos hacer más
estable». La auditoría encontró una misma clase de falla en muchos sitios: lo
escrito se perdía sin aviso porque otra persona guardó después, porque la sesión
venció, porque se cortó internet o porque se cerró una ventana.

**Decisión.**
1. **Dos personas a la vez = versión en el pedido, no bloqueo.** Quien guarda dice
   qué versión tenía a la vista; si ya no es la del servidor, `409`. Qué se hace
   depende de si se puede juntar:
   - Tableros: `expected_updated_at` → `stale_version`; el front vuelve a leer,
     junta dato por dato (`lib/mergeEdits.ts`) y guarda. Nadie ve una pregunta.
   - Automatizaciones: el mismo aviso, pero se PREGUNTA (juntar dos flujos no es
     seguro).
   - Descripción del registro: `base_version` es una huella del contenido
     (`richDocVersion`), no una fecha: el registro cambia por mil motivos que no
     tocan el texto → `description_conflict` y se elige.
   El campo es OPCIONAL en todos: la API pública, el asistente y las
   automatizaciones siguen guardando como siempre.
2. **La fecha de versión se arma con `versionOf()`**: `lib/api.ts` entrega
   `updated_at` sin la «Z» y el servidor compara el instante exacto.
3. **La salida al servidor pasa por un solo lugar** (`lib/http.ts`): tiempo límite,
   las LECTURAS se repiten si el servidor pide calma, los mensajes van con palabras
   y avisa a quien quiera oír (`onTransport`). La barra de conexión y la ventana de
   «vuelve a entrar» cuelgan de ahí (`lib/safety/`) y viven en el código de la app,
   no en el de la pantalla de entrar (peso).
4. **Un `401` con la app abierta no expulsa**: se pide la contraseña encima de lo que
   se estaba haciendo y el pedido se repite. Es seguro repetirlo porque el servidor
   lo rechazó antes de hacer nada. Si entra OTRA persona, la app se recarga.
5. **La cookie de sesión se renueva con el uso** (como mucho una vez al día), igual
   que ya lo hacía la sesión en Redis: antes vencía a los días de entrar aunque se
   usara a diario.
6. **El límite general cuenta por persona** cuando hay una sesión comprobada (600 por
   minuto), con un tope por dirección IP de 20 personas (12.000); sin sesión válida,
   por IP como siempre. Antes una oficina entera compartía 600. La sesión se
   comprueba antes de creerle a la cookie, y preguntar por sesiones desconocidas
   también tiene tope: una cookie inventada no compra pedidos.
7. **Los borradores de comentarios se guardan en la pestaña** (`sessionStorage`) por
   empresa, persona y registro; se borran al enviar o cancelar. Uno interno vuelve
   como interno.
8. **Preparar las columnas de cobro va de a uno por lista** (`serialize-by-key.ts`, en
   memoria): con dos clics seguidos, o dos personas a la vez, se creaban dos veces.
   Alcanza con que sea por proceso porque uno solo atiende la app (ADR-S05).

### ADR-S128 — Trabajos largos en segundo plano (v0.1.526)

**Pedido** (2026-12-23): «sí, haz todo». Importar, editar en bloque y exportar
dependían de una ventana abierta: cerrarla a mitad dejaba el trabajo a medias.

**Decisión.**
1. **La verdad está en la tabla `background_jobs`** (RLS; migración 0153): qué se
   pidió, por dónde va, el resultado y el archivo. La cola de BullMQ
   (`background-jobs`) sólo despierta al que trabaja: si se pierde un aviso, un
   barrido cada 2 minutos retoma lo pendiente.
2. **Por turnos de unos 20 segundos**, con un arriendo en la base y latido: un
   trabajo grande no acapara al trabajador ni bloquea a las demás empresas. Si el
   proceso se cae, otro turno lo retoma; a la cuarta caída seguida se da por fallido.
3. **Importar no repite ni pierde filas**: cada bloque se guarda junto con el avance,
   en la misma transacción. En una edición «+10 %» interrumpida, lo dudoso se informa
   en vez de aplicarse otra vez.
4. **El permiso se vuelve a leer en cada turno**: quien dejó el equipo o perdió el
   acceso no sigue trabajando. En sólo lectura no se importa, pero sí se exporta
   (ADR-S09).
5. **Lo chico no pasa por aquí** (`BACKGROUND_FROM` 300, exportar desde 5.000): el
   resultado inmediato es mejor que una bandeja. Topes: importar 50.000 filas,
   actualizar desde un archivo y editar en bloque 20.000 registros.
6. **Antes de importar se revisa por celda** qué no se puede leer y se elige: entrar
   sin ese dato o dejar la fila afuera. Las filas de afuera se bajan en un archivo con
   el motivo (hasta 5.000 filas; el conteo es siempre el real).
7. **Deshacer es UNA línea en la auditoría** aunque vaya por bloques: los bloques
   seguidos de la misma persona sobre la misma edición se suman (15 minutos).

### ADR-S129 — Buscar por lo que se ve (v0.1.526)

**Decisión.** Lo escrito se interpreta una sola vez en `packages/shared`
(`parseSearch` → `planSearch`) con el formato de la empresa, y se evalúa con la misma
regla en SQL o en memoria: opciones por su etiqueta, personas y equipos por su nombre,
números, fechas («15/03/2026», «marzo 2026») e IDs («#28»). Con varias palabras, cada
una tiene que aparecer en algún campo.
- Lo tipado va en un `jsonpath` por parte (+15 a 30 ms con 60.000 filas; una condición
  por campo costaba +90). Los patrones viajan siempre como parámetros y las claves
  salen de los ids de campo (regla 4).
- Sólo participan campos y nombres que la persona puede ver, y el resultado dice en
  cuál coincidió.
- **Registros vinculados** (v0.1.527, `search-linked.ts`): cada palabra puede estar en
  la fila o en un vinculado, por lo que la fila MUESTRA de él — el título en una relación
  (sólo de los que la persona alcanza en la otra lista) y el campo que trae un lookup
  (sólo con la otra lista completa, SEC-36). Un salto; lo que apunta a un registro sin
  que su fila lo muestre no cuenta. Es una subconsulta por relación que Postgres corre
  una vez (+10 ms con 60.000 filas y vínculos, sin índice nuevo). En el buscador de
  arriba lo que coincide sólo por un vinculado va al final: el cliente antes que sus
  facturas.
- `scope.where()` pasó a ser asíncrono: quien lo use tiene que esperarlo.

### ADR-S130 — Revisión de accesos (v0.1.526)

**Decisión.** Una pantalla para quien administra reúne lo que puede cada persona,
equipo, rol e invitado, y lo que está abierto hacia afuera. Se calcula con las MISMAS
funciones que deciden cada pedido (`explainPermissions` devuelve los permisos y el
porqué; `effectivePermissions` es esa función), nunca con una copia de las reglas.
«Ver como» es una lectura con los permisos de la otra persona: no se inicia sesión por
ella. Cambiar un nivel conserva los campos ocultos, y todo recorte queda en la
auditoría. La última entrada por empresa se guarda en la membresía (migración 0154).

### ADR-S131 — Presencia efímera y alcance de las menciones (v0.1.526)

**Decisión.** Quién está en un registro, un tablero o una automatización, y qué campo
edita, vive en Redis con vencimiento, nunca en la base. El servidor comprueba el
permiso al entrar y cada 2 minutos, y filtra por persona: sin valores, sin campos
ocultos, y una persona invitada sólo ve a quien le compartió. **Avisa, no bloquea**:
los choques los sigue resolviendo ADR-S127. Al mencionar, se dice antes de enviar si a
esa persona no le llega (no ve el registro) y se ofrece darle acceso; editar un
comentario sólo avisa a quien se suma.

### ADR-S132 — La tabla dibuja una ventana de columnas y de filas (v0.1.526)

**Decisión.** `RecordsGrid` es la única tabla (plana y cada grupo) y `useGridFrame`
define columnas, anchos y ventana para todos los grupos. Hay ventana de columnas con
más de 20 (si sobran más de 960 px), de filas con más de 100 (30 si es muy ancha o
dentro de un grupo), y un grupo lejos de la pantalla queda como un hueco de su alto.
Lo que está en uso (celda activa, la que se edita, una columna con foco o menú) nunca
se desmonta. El papel va aparte (`GridPrint`): imprime todo lo cargado, en claro, con
el encabezado en cada hoja. Se retira TanStack Table: sólo aportaba orden y ancho, y
obligaba a redibujar todo.
- Medido con 60 columnas: de 9.052 a 2.449 nodos (plana) y de 25.451 a 2.503
  (agrupada); agrupada en 40 grupos, de 32.936 a 6.297.
- Límites: con «Ajustar texto» se dibujan todas las columnas (el alto de la fila
  depende de todas) y Ctrl+F del navegador sólo encuentra lo dibujado.

### ADR-S133 — El menú lateral guarda cambios, no una copia (v0.1.528)

**Decisión.** El menú de la izquierda se arma en dos niveles sobre el de fábrica: el de
la empresa (`tenants.settings.side_nav`, sólo quien administra) y el de cada persona
(`memberships.settings.side_nav`). Cada nivel guarda sólo lo que CAMBIA del de arriba
(`order`, `added`, `hidden`, `links`, `labels`, `start`; `packages/shared/src/schemas/side-nav.ts`).
Con una copia del menú completo, quien sólo hubiera cambiado el orden dejaría de recibir
las secciones nuevas de la app y lo que la empresa agregue o quite.
- `Listas`, `Ajustes` y `Plataforma` no se quitan. Lo que se quita queda en «Más», en
  Ctrl+K y en los recorridos: ocultar no es un permiso, y agregar una lista tampoco.
- Un enlace es `http(s)` sin usuario ni clave, o una ruta de la app; se abre con
  `noopener noreferrer`. Quién cambió el menú de la empresa queda en la auditoría.
- La pantalla de inicio cae en Listas si la persona no puede ver la elegida.
- Se guarda en caché en el dispositivo (por empresa y persona) para que el menú no salte
  al abrir. Al migrar una empresa, los ids se traducen (`remapNavSettings`), también los
  de la barra del celular, los favoritos y «Más usadas», que antes quedaban viejos.

### ADR-S134 — Los módulos que la empresa usa: orden, no permiso ni plan (v0.1.529)

**Decisión.** Un administrador apaga en Ajustes → Módulos lo que su empresa no usa
(`tenants.settings.modules_off`; `packages/shared/src/schemas/company-modules.ts`, API
`company-modules/`) y deja de verse para todo el equipo: menú, configuración de las
listas, Ajustes, Ctrl+K, ideas, sugerencias, primeros pasos y Aprende.
- Se guarda lo APAGADO: un módulo nuevo nace a la vista y quien nunca entró no guarda nada.
- Ningún endpoint rechaza por esto, no se borra nada y lo publicado sigue funcionando; un
  enlace directo abre. Para limitar están los roles, y los módulos del plan
  (`PLAN_MODULES`), que sí responden 403. Mezclarlos habría hecho que ordenar el menú
  cortara una automatización o un formulario en uso.
- Lo que ya existe en un registro (una aprobación, un documento) se sigue viendo; se
  oculta la entrada para crear más. La pantalla dice qué hay en uso y qué sigue corriendo.
- Los agentes dependen del asistente: apagar `ai` apaga `agents`.
- Viaja en la membresía de `/auth/me`: el menú se dibuja bien desde el primer cuadro.

**Tema en la cuenta** (misma versión). `users.theme` (migración 0155; `null` = nunca lo
eligió y cada dispositivo conserva el suyo). Cada cambio se guarda y los demás dispositivos
lo toman al abrir; «Sólo en este dispositivo» lo aparta. Quien entra como otra persona
(operador) ni adopta ni guarda su tema.
