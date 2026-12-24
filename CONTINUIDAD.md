# CONTINUIDAD — el salvavidas del proyecto

> **Para qué existe este archivo.** Si la conversación de desarrollo con Claude
> Code se pierde (error, contexto agotado, sesión borrada), una sesión NUEVA lee
> esto y sigue trabajando como si nada: cómo trabajamos, cómo se publica, cómo
> llegan las actualizaciones a los servidores, cómo es el servidor, qué está
> configurado, qué decisiones se tomaron y qué quedó pendiente.
>
> **Regla permanente:** este archivo se actualiza EN CADA RELEASE (sección §11
> «Bitácora» y, si cambia, §10 «Estado actual» / «Hilos abiertos»). Es parte del
> ritual de release (§4), igual que `VERSION`. Desde v0.1.476 la bitácora es el
> ÚNICO registro de cada versión (el historial hasta v0.1.475 está en
> `docs/historial.md`).
>
> **Cómo leerlo:** al empezar una sesión, §0–§9 y el comienzo de §10 (estado e
> hilos abiertos más recientes). El resto (hilos viejos, bitácora) se BUSCA con
> grep; no leerlo entero: lo leído queda cargado en cada paso y encarece todo.

---

## 0. Cómo arrancar una sesión nueva (copiar y pegar)

1. Abre Claude Code (web: claude.ai/code) sobre el repo
   **`augusto97/imagina-crm-cloud`**. Si puedes, elige el **mismo entorno** de
   siempre (red «Personalizado», ver §7.1).
2. Pégale este mensaje como primer pedido:

```
Seguimos con el desarrollo de Imagina Base. CLAUDE.md ya está cargado. Lee
CONTINUIDAD.md §0 a §9 y el comienzo de §10 (estado e hilos abiertos más
recientes); el resto de los documentos se busca sólo cuando haga falta. Después
levanta el entorno con `sh scripts/dev/up.sh` y dime en qué versión estamos,
qué quedó pendiente y si el último PR quedó fusionado. No cambies nada todavía.
```

3. Cuando conteste, sigue normal ("ahora quiero…"). La sesión nueva no recuerda
   la conversación, pero TODO lo que importa está en estos archivos.
4. **Una conversación por tanda** (pedido del usuario, 2026-12-02): una
   conversación muy larga se vuelve cara (cada paso arrastra todo lo anterior).
   Al terminar una tanda de trabajo, el pedido siguiente va en una nueva.

---

## 1. El proyecto en un minuto

- **Imagina Base**: SaaS multi-tenant tipo Airtable/ClickUp (listas con campos,
  vistas, tableros, automatizaciones, portal del cliente, integraciones). NO es
  un CRM: un CRM es un caso de uso que el cliente arma. Repo histórico
  `imagina-crm-cloud` (ADR-S10).
- Nació como **evolución del plugin WordPress `imagina-crm`**: el frontend
  (`apps/web/`) es un fork del `app/` del plugin; el backend es propio (NestJS).
  El plugin ya NO se desarrolla en este repo; queda como referencia:
  `HANDOFF.md` (lecciones caras del plugin), `CONTRACT.md` (especificación
  funcional heredada), `reference/plugin-backend/` (PHP original, solo lectura).
  Todo lo WP-only ya se eliminó del fork (v0.1.47–48).
- **Stack**: Node 22 + TypeScript estricto · NestJS (Fastify) · Drizzle ·
  PostgreSQL 16 con RLS · Redis 7 + BullMQ · Zod compartido en
  `packages/shared` · React 18 + TanStack Query/Virtual + Zustand + Tailwind
  (prefijo `imcrm-`) · pnpm workspaces + Turborepo.
- **Versión actual**: ver `VERSION`.
- **Documentos** (todos en la raíz salvo runbooks):
  | Archivo | Qué es |
  |---|---|
  | `CONTINUIDAD.md` | ESTE: cómo trabajamos, publicamos, servidor, estado, bitácora |
  | `CLAUDE.md` | Reglas de oro, cómo trabajar, mapa de módulos y trampas conocidas (corto: se carga en cada paso) |
  | `docs/historial.md` | Qué se hizo en cada versión hasta v0.1.475 (se busca, no se lee entero) |
  | `STANDALONE.md` | Arquitectura y ADRs (fuente de verdad técnica) |
  | `HANDOFF.md` / `CONTRACT.md` | Herencia del plugin |
  | `docs/runbook-*.md` | Operación: deploy, ServerAvatar, updates, backups, PITR, migración, dominios, pagos |
  | `docs/mcp.md` | El servidor MCP de la app (conectar Claude/Cursor) |

---

## 2. Con quién trabajas y cómo le gusta trabajar

El usuario (`augusto97` en GitHub) es el **dueño del producto y operador** de
la plataforma, con clientes en Colombia. Escribe en español, desde la compu o
**desde el celular** (a veces publica desde el teléfono). No programa el día a
día: describe lo que quiere, manda **capturas**, prueba en su servidor y
reporta. Ya tiene clientes reales (~10 empresas).

**Cómo responderle**
- En **español neutro, tuteando** ("haz", "toca", "fíjate") — igual que los
  textos de la UI. **NUNCA voseo ni modismos argentinos** ("hacé", "podés",
  "vos", "acá", "plata", "en criollo"): pedido explícito del usuario
  (2026-10-09, "nunca escribas con acento argentino, no me gusta"). Claro,
  sin jerga; si hay que explicar algo técnico, en lenguaje sencillo y con el
  "para qué".
- Al terminar: qué se hizo, **qué tiene que probar él** y los **límites
  honestos** (qué no se pudo verificar y por qué). Nunca decir "listo" sin
  haberlo verificado; si algo falló, decirlo.
- **Detallar CADA versión publicada desde el último reporte** (pedido
  explícito del usuario, 2026-11-10: "si se encolan versiones no estás
  mostrando el detalle… no me dijiste nada de la v0.1.394, v0.1.395 y
  v0.1.396, solo de la v0.1.397"). Si en una tanda salieron varias versiones,
  el mensaje final lleva una sección por versión (número + qué trae para quien
  usa la app + qué probar), no sólo la última.
- Cuando pregunta "¿se puede…?" o "analizá qué podemos hacer": analizar
  opciones (mirando cómo lo hacen ClickUp/Airtable/Zapier/n8n), recomendar UNA
  y esperar su OK. Cuando dice **"hacelo todo" / "has todas las fases" / "has
  todo lo faltante"**: implementar TODO sin volver a preguntar, en uno o varios
  releases seguidos.
- Si preguntó algo puntual, contestar eso (no aprovechar para cambiar código).

**Lo que valora (aprendido a los golpes)**
- **ClickUp es la referencia de UX** casi siempre. Manda capturas de ClickUp y
  espera la misma FORMA, no un parecido cosmético (v0.1.59 → v0.1.60).
- **Simple para un usuario común.** Nada de pedirle a un cliente datos técnicos
  (v0.1.203: la sección de conectores era "para desarrolladores" y se rehízo
  como galería de apps). Si algo se puede elegir, que se elija, no se tipee
  (v0.1.191).
- **Que se vea premium/bonito**, no "a medio camino" (v0.1.234–236). Si un
  diseño se ve básico o repetido, lo va a decir.
- **Celular siempre**: todo cambio de UI se verifica también a 390 px de ancho
  (v0.1.165, v0.1.169).
- **NO tocar lo que no pidió.** Incidente real (v0.1.162–163): se pidió cambiar
  el administrador de campos y se modificó también el panel de "agregar campo";
  se enojó con razón. Acotar el cambio a lo pedido.
- **Nada de pasos manuales en el servidor** si se puede evitar: prefiere que la
  corrección viaje en un release (v0.1.186, v0.1.227). Si algo DEBE hacerse a
  mano, darle los pasos exactos y explicar por qué.
- Rendimiento: nota cuando algo se siente lento; medir, no suponer (v0.1.224).
- Seguridad: pidió auditorías integrales; se hicieron 4 tandas (SEC-21…37).
- **Publicar rápido y sin trabajo de más** (v0.1.390): en un cambio menor NO
  se rehacen capturas, videos, ilustraciones animadas, artículos de Aprende ni
  recorridos que siguen sirviendo. Lo mínimo: la novedad del catálogo (con una
  ilustración que ya existe) y corregir una línea de la ayuda sólo si quedó
  falsa. Ilustración o artículo nuevo, sólo para una función nueva de verdad.

---

## 3. Reglas técnicas que no se negocian

Están en `CLAUDE.md` §3 y §4; las más importantes:
1. El **ID** es la verdad; el slug es etiqueta editable. Datos JSONB en
   `records.data` con claves `"f{field_id}"`.
2. Todo shape en `packages/shared` (Zod) — mismo schema front y back.
3. `tenant_id` + **RLS** en toda tabla de datos; toda query en `withTenant`
   (`SET LOCAL app.tenant_id`). Tabla nueva ⇒ test de RLS.
4. QueryBuilder con whitelist: jamás interpolar input en SQL.
5. Monolito modular (nada de microservicios).
6. queryKeys de TanStack: identificador en el índice 1; invalidar con
   `invalidateForList` (id **y** slug). Es la clase de bug más repetida
   (v0.1.68, 81, 83, 85, 105, 149).
7. Batch endpoints, nada de N+1.
8. Los datos del cliente nunca se secuestran: impago = solo-lectura + export.
9. **Fallar en voz alta**: nunca degradar en silencio a "enviado/ok" (lección
   v0.1.150). Secretos cifrados con `SECRETS_KEY`, nunca vuelven al cliente
   (sólo un hint `…1234`).

Orden de trabajo de una feature: **schema Zod en shared → migración Drizzle →
service + repo con tests → endpoint → frontend → E2E en navegador**.

---

## 4. Ritual de release (cómo publicamos en GitHub)

Cada cambio entregable es una **versión** `0.1.N` (se incrementa de a una).

**Rama**: se desarrolla en la rama asignada a la sesión. Hasta ahora fue siempre
`claude/f0-monorepo-nestjs-setup-5f5ij3`. Si una sesión nueva tiene OTRA rama
asignada en sus instrucciones, usar ésa (mismo flujo).

**Dos carriles** (`CLAUDE.md` §6 regla 12, pedido del usuario 2026-12-02):
un **cambio menor** (arreglo o ajuste de un área, sin migración ni endpoint
nuevo) corre sólo las pruebas relacionadas + typecheck/lint, hace a lo sumo una
pasada en el navegador si cambió algo visible, y documenta con `VERSION` + una
entrada corta en §11 (+ la novedad si se nota): se saltan los pasos 2c, 3 y 4.
Una **función nueva** sigue todos los pasos. El CI corre todo en los dos casos.

Pasos (en este orden):
1. Implementar + tests + typecheck + lint + E2E (ver §7; en un cambio menor,
   sólo lo relacionado).
2. `VERSION` → `0.1.N`.
   **2b. Novedad**: si la versión trae algo que quien USA la app va a notar,
   agregar su entrada al final de `packages/shared/src/whats-new/catalog.ts`
   (pasos en su `README.md`) y correr el test de shared (ADR-S73).
   **2c. Ayuda al día**: un botón o pantalla importante nueva lleva su
   `data-tour`; si cambia cómo se hace una tarea, actualizar su guía en
   `packages/shared/src/help/system-guides.ts` (y su recorrido en
   `apps/web/app/admin/help/tours/tours.ts`). Correr `tours/tours.test.ts`
   del front: falla si un recorrido apunta a un ancla que ya no existe (ADR-S74).
3. `CLAUDE.md`: **ya no lleva una entrada por versión** (desde v0.1.476). Sólo
   se toca si cambia una regla, el mapa de módulos (§7) o aparece una trampa
   nueva que valga para el futuro (§8, una línea).
4. Si es decisión de arquitectura: ADR nuevo en `STANDALONE.md` (`ADR-S32`, …)
   y subir «Versión del documento» al final del archivo.
5. **`CONTINUIDAD.md`**: entrada en §11 (Bitácora) y actualizar §10 si cambió
   el estado o los pendientes.
   Si la versión cambió una vía de integración (API pública, webhooks,
   conectores, automatizaciones que hablan afuera, páginas públicas, MCP, n8n,
   sincronizaciones): actualizar la skill `.claude/skills/imagina-base-integraciones/`
   (§8 de su SKILL.md), correr `apps/api/test/integration-skill.spec.ts` y,
   tras fusionar, re-empaquetarla y mandarle el `.skill` al usuario.
6. Commit (conventional commits en español: `feat(área): …`, `fix(área): …`).
   El mensaje termina con las líneas de atribución que indique la sesión
   (hasta ahora: `Co-Authored-By: …` + `Claude-Session: …`). **Nunca** poner el
   nombre/ID del modelo en commits, PRs ni código.
   Lo usamos así: `git -c core.hooksPath=/dev/null commit -q -F mensaje.txt`.
7. `git push -u origin <rama>` (reintentar con backoff si falla la red).
8. Crear el PR contra `main` con las herramientas MCP de GitHub (no hay `gh`
   CLI completo). Título = título del commit; cuerpo con resumen + pruebas,
   terminado en `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
9. Suscribirse al PR (`subscribe_pr_activity`) y esperar el check **`ci`**.
10. Con `ci` en verde: **squash merge** con título `<título> (#PR)` y
    `expectedHeadSha` = sha del head. Desuscribirse.
11. Volver la rama a main:
    `git fetch origin main && git checkout -B <rama> origin/main && git push --force-with-lease origin <rama>`
    (un PR mergeado no se reutiliza; la próxima versión arranca limpia).
12. Si `ci` falla: diagnosticar, arreglar, push, esperar de nuevo.
13. **Avisar al usuario**: una sección por CADA versión publicada desde el
    último mensaje en que se le reportó algo (ver §2), no sólo la última.

**CI** (`.github/workflows/ci.yml`): en cada PR corre `lint typecheck build`
de `shared` + `api` y las pruebas de `shared` en un job, y las pruebas de la
API (Postgres/Redis por Testcontainers) repartidas en **4 máquinas**
(`vitest --shard`); el job final **`ci`** junta el resultado (~5 min en total
desde v0.1.364; antes ~16). No corre al fusionar a main (el squash deja el
mismo árbol que ya pasó). El front (`apps/web`) NO está en el CI → correr a
mano `pnpm --filter @imagina-base/web typecheck lint test` y `build:cloud`
antes de publicar.

**Release** (`.github/workflows/release.yml`, al fusionar a main): compila una
vez y publica. **Las capturas del centro de aprendizaje se reutilizan**
(v0.1.390, pedido del usuario: "no hagas trabajo innecesario… como volver a
tomar captura de todo por un cambio menor"): el job `gate` baja el paquete de
la versión anterior, saca sus capturas (~34 MB) y `scripts/help-captures/plan.mjs`
decide qué grabar — sólo los **archivos de escenarios que cambiaron** desde esa
versión y los que tienen una demo que falta —, con tantas máquinas como haga
falta (1 a 5). Un cambio que no toca la ayuda publica **sin grabar nada**
(~4-5 min). Para regrabar UN módulo porque su pantalla cambió, se toca su
escenario; todo de nuevo: «[capturas]» en el mensaje del commit o el input
«todas» del workflow. `merge.mjs` junta lo grabado con lo anterior. Si una
parte falla, la versión sale con las capturas anteriores. Si el reparto queda
desparejo, refrescar los tiempos con el log de un release:
`node scripts/help-captures/timings.mjs <log>` (ADR-S75, addenda v0.1.364 y
v0.1.390).

---

## 5. Cómo llegan las actualizaciones a los servidores (ADR-S13)

1. **Mergear a `main` publica solo**: `.github/workflows/release.yml` corre en
   cada push a main y, si `v$(cat VERSION)` todavía no existe como GitHub
   Release, compila (shared → api → web), arma un **bundle autocontenido**
   (`imagina-base-<v>.zip`: API compilado + node_modules de prod + SPA +
   migraciones + scripts de `deploy/` y `scripts/`) + su `.sha256` y publica el
   Release `v<versión>`. (Por eso **subir `VERSION` es lo que dispara un
   release**; un merge sin cambiar VERSION no publica nada.)
2. **Cada servidor detecta** el release nuevo cada hora (o con «Buscar») en
   **Plataforma → Actualizaciones** (sólo superadmin).
3. El superadmin toca **«Actualizar»**: descarga, verifica el sha256, extrae en
   `releases/<ts>_<v>`, corre migraciones, flip atómico del symlink `current`,
   reinicio por `finalize.sh` con health-check y **rollback automático** si
   falla. Detalle: `docs/runbook-updates.md`.
4. **Lo que la auto-actualización NO toca**: la config del proxy (nginx /
   ServerAvatar / Caddy), el `.env.production`, systemd. Por eso las
   correcciones se diseñan para viajar DENTRO de la app (v0.1.186 estáticos
   OAuth generados por `deploy.sh`; v0.1.227 HSTS/CSP desde el API/HTML).
5. **Firma de releases (SEC-37)**: soportada pero **NO configurada** — el
   usuario decidió dejarla así (publica a veces desde el celular). Sin el
   secreto `RELEASE_SIGNING_KEY` los releases salen sin `.sig` y los servidores
   sin `UPDATER_PUBLIC_KEY` los aceptan (sólo sha256).

---

## 6. Servidores

### 6.1 Producción del usuario
- **URL**: `https://base.imagina.cloud` (la instancia del usuario, con sus
  clientes).
- **Hosting**: VPS Ubuntu administrado con **ServerAvatar** — stack **Nginx +
  Node.js**, app tipo "Static HTML" con document root
  `/opt/imagina-base/current/web`, `location`s de `/api` y `/socket.io` al API
  (3001). **PostgreSQL 16 en Docker**, **Redis del stack** de ServerAvatar.
  Paso a paso completo: `docs/runbook-serveravatar.md`.
- **Layout**: `/opt/imagina-base/{releases/,shared/,current -> releases/…}`;
  config en `/opt/imagina-base/shared/.env.production`; servicio systemd
  `imagina-api`; uploads en `shared/uploads`.
- **Superadmin de plataforma**: los emails de `PLATFORM_SUPERADMINS` (el del
  usuario). La consola está en el riel → «Plataforma».
- **Acceso**: Claude NO tiene SSH al servidor. ServerAvatar **no tiene consola
  web**: el usuario entra por SSH desde su computador. El usuario de la
  aplicación que creó ServerAvatar (`L44…`) **no tiene `sudo`**: lo que toca
  Nginx o el sistema se corre como **root**. Pegar textos largos en esa
  terminal los muestra revueltos (el archivo igual queda bien: comprobar con
  `bash -n` y el número de líneas antes de correrlo). Para diagnosticar datos reales hay un
  **conector MCP "Imagina Base"** (el MCP de la propia app, ADR-S21) que el
  usuario conectó a claude.ai: si está disponible en la sesión
  (`mcp__Imagina_Base_*`), sirve para LEER esquemas, automatizaciones y
  registros de producción (así se diagnosticaron v0.1.204 y v0.1.229). Las
  herramientas `propose_*`/`apply_proposal` escriben en producción: usarlas
  sólo si el usuario lo pide.
- **Dominios propios de las empresas** (ADR-S17/S28): por **ServerAvatar**
  (decisión del usuario, v0.1.246 — Caddy con certificados automáticos queda
  para cuando haya muchos clientes). La app avisa por correo al superadmin y
  lista en Plataforma → Dominios qué alias agregar/quitar a mano.
- **Backups**: Plataforma → Copias de seguridad (snapshots diarios
  automáticos, ADR-S20). Migración de servidor: `docs/runbook-migration.md`.
- **Reparación automática** (ADR-S104, v0.1.431): guardián de root instalado
  con `bash /opt/imagina-base/current/deploy/install-guardian.sh` (una vez;
  re-correrlo si la consola dice que hay versión nueva). Repone solo el Nginx
  que reescribe ServerAvatar al emitir el SSL. Estado en Plataforma →
  Diagnóstico; avisos por correo a `PLATFORM_SUPERADMINS`; latido a Better
  Stack configurado en la tarjeta «Monitoreo externo» (pasos en
  `docs/runbook-guardian.md` §3). Desde v0.1.432 el mismo instalador deja los
  comandos `imagina-estado` / `imagina-reparar` / `imagina-rescate` (por SSH,
  como root) y la **página de rescate** `https://<dominio>:8899` con clave (la
  muestra el instalador UNA vez); hay que abrir el 8899/tcp en el Firewall del
  servidor en ServerAvatar.

### 6.2 Configuración externa ya hecha / en curso (estado conocido)
- **Google OAuth** (Integraciones de Gmail/Calendar/Sheets): app registrada en
  Google Cloud por el usuario, en estado **«En prueba»** (hasta 100 usuarios;
  las conexiones vencen a los 7 días hasta publicar). Le faltaba **el video**
  para la verificación (v0.1.247 trae la guía y el guion). Páginas legales
  públicas en `/api/v1/public/legal[/privacidad|/terminos]`.
- **WhatsApp**: integración con **was.imagina.cloud** (app propia del usuario,
  API estilo Zender: `/api/send/whatsapp`, `/api/get/wa.accounts`). La clave
  de envío puede no tener permiso para listar cuentas (v0.1.204).
- **Mercado Pago / Wompi / PayPal**: código listo (v0.1.250–251) pero **sin
  prueba con credenciales reales** — proveedores simulados en el sandbox.
- **Correo**: SMTP de plataforma se configura en Plataforma → Correo; sin él,
  en producción los correos de cuenta responden 503 con el motivo (v0.1.238).

---

## 7. Entorno de desarrollo (Claude Code en la nube)

### 7.1 Red del entorno
El entorno de Claude Code del usuario usa la política de red
**«Personalizado»** (se configuró en v0.1.214 para poder bajar WordPress,
paquetes, imágenes Docker). Si una sesión nueva no puede hacer `pnpm install`,
`docker pull` o bajar algo: es la red del entorno — el usuario la cambia en la
configuración del entorno de claude.ai/code (usar la herramienta
`read_documentation` topic `environment.network` para darle los pasos).
Dominios que suelen estar bloqueados igual: pse.com.co, algunos sitios de
proveedores.

### 7.2 Levantar todo (contenedor nuevo)
```bash
sh scripts/dev/up.sh       # dockerd + Postgres/Redis + install + build + migrate + API + vite + superadmin
```
- App: http://localhost:5174 (vite, proxy `/api` → 3001) · API: http://localhost:3001
- Usuario de pruebas (superadmin, tenant 1): **`e2e@test.local` / `Superadmin-pass-1`**
- Logs: `/tmp/imagina-dev/{api,vite,dockerd}.log`
- Después de cambiar el API: `pnpm --filter @imagina-base/api build && sh scripts/dev/restart.sh`
- Después de tocar `packages/shared`: `pnpm --filter @imagina-base/shared build`
  para el **API** (usa el `dist`) y reiniciarlo. El **front** lo lee del
  fuente desde v0.1.256 (alias en `vite.cloud.config.ts`): vite lo recarga
  solo, ya no hace falta borrar `.vite` (la trampa de v0.1.167/176/198).
- **El API NO migra al arrancar**: tras una migración nueva, `pnpm db:migrate`.
- Base de dev: `docker exec -it imagina-base-postgres-1 psql -U imagina -d imagina_base`.
- El tenant de dev arranca en plan `trial` (500 registros): para pruebas
  grandes, subirlo a mano (`update tenants set plan='pro' where id=1`).
- **Varias entregas en paralelo** (cada una en su worktree): `sh
  scripts/dev/slot.sh <n 1-9> up|restart|stop|status|env` levanta una instancia
  AISLADA — API en 3100+n, app en 5180+n, base `imagina_slot_<n>`, Redis DB n,
  logs en `/tmp/imagina-dev-slot-<n>` — sobre el Postgres/Redis del entorno
  principal. Para migrar la base del slot: `eval "$(sh scripts/dev/slot.sh <n>
  env)" && pnpm db:migrate`. Desde un slot NUNCA correr `up.sh`/`restart.sh`:
  matan los procesos de todos. La plantilla E2E lee `E2E_BASE`/`E2E_DB`.

### 7.3 Tests
- API: `pnpm --filter @imagina-base/api test` (Vitest + Testcontainers: levanta
  su propio Postgres/Redis; Docker tiene que estar corriendo). ~970 tests,
  ~6-8 min. Un spec puntual: `pnpm --filter @imagina-base/api exec vitest run test/x.spec.ts`.
- Front: `pnpm --filter @imagina-base/web test` (~226). Shared: `… shared test` (~129).
- Typecheck/lint: `pnpm --filter <pkg> typecheck` / `lint`.
- **OJO al crear specs**: no sobrescribir un spec existente (pasó con
  `safe-fetch.spec.ts`, v0.1.157). Señal: el total de tests BAJA.

### 7.4 E2E en navegador (así se verificó cada release)
- Chromium preinstalado en `/opt/pw-browsers/chromium` (no correr
  `playwright install`). Plantilla: `scripts/dev/e2e-template.mjs` (instrucciones
  adentro). Las pruebas imprimen `✓/✗` y un total `N/N`; se reporta ese número
  en el bullet del release. Siempre: escritorio + celular (390×844) y, si
  aplica, modo oscuro. Capturas con `page.screenshot` y mirarlas.
- **Dobles de prueba** (servidores falsos con la forma real de cada API):
  - `scripts/dev/fake-woo.mjs [puerto=9911]` — tienda WooCommerce (wc/v3,
    pedidos, variaciones, meta, paginación, webhooks). `FAKE_WOO_STRIP_AUTH=1`
    simula hosting que tira `Authorization`.
  - `scripts/dev/fake-collect.mjs` (puerto 4898) — Mercado Pago + Wompi
    (`start-api.sh` ya apunta `MERCADOPAGO_API_URL`/`WOMPI_*` ahí).
  - `scripts/dev/fake-anthropic.mjs [puerto=4899]` — proveedor de IA
    (`/v1/models` + `/v1/messages` en streaming; para «Crear desde un archivo»
    arma una mejora a partir del resumen y guarda el último pedido en
    `/tmp/fake-anthropic-last.json`, así se verifica qué viajó). **OJO**: el
    contenedor trae `ANTHROPIC_BASE_URL=https://api.anthropic.com` en el
    entorno; para usar el doble hay que arrancar el API con
    `ANTHROPIC_BASE_URL=http://127.0.0.1:4899 sh scripts/dev/start-api.sh` y
    habilitar la IA de plataforma con una clave falsa `sk-ant-…` (PATCH
    `/platform/ai` como superadmin). Y no usar `pkill -f "node dist/main.js"`:
    también mata la shell que corre el comando (usar `kill $(pgrep -f "^node dist/main.js")`).
  - `scripts/dev/serve-prod.mjs <dist-cloud> [5180]` — sirve el BUILD de
    producción como nginx (para probar CSP, HSTS, OAuth estáticos).
- `DEV_ALLOW_PRIVATE_EGRESS=1` (ya en `start-api.sh`) deja que webhooks/
  integraciones lleguen a esos servidores locales; en producción se ignora.
- Pruebas contra servicios REALES que se hicieron alguna vez (no quedaron en el
  repo, se rearman si hace falta): WordPress + WooCommerce 11 con PHP/MariaDB
  locales (v0.1.214+), SQL Server 2022 en Docker (v0.1.243), servidor SMTP
  local (v0.1.150, 249).

---

## 8. Mapa del código

- `packages/shared/src/schemas/` — TODOS los shapes Zod (+ lógica pura
  compartida: validador de valores, reglas de la tienda, edición masiva,
  plantillas, guías de proveedores…). Se compila (`build`) y lo consumen api y web.
- `apps/api/src/<módulo>/` — un módulo Nest por dominio: `lists fields records
  views automations dashboards aggregate tenancy auth members workspaces
  platform billing payments collections connectors sync (WooCommerce) sql-sync
  ai (asistente + MCP + OAuth) portal public-lists domains mail files import
  export templates update (auto-update) …`. Controller delgado → Service →
  Repository (Drizzle).
- `apps/api/src/db/schema/` + `apps/api/src/db/migrations/NNNN_*.sql` +
  `meta/_journal.json` (al agregar una migración a mano, sumar la entrada al
  journal con `idx` y `when` crecientes). La última está en `CLAUDE.md` §7.
- **El mapa completo por área (módulos de la API, pantallas y ADR) está en
  `CLAUDE.md` §7.**
- `apps/api/test/*.spec.ts` — integración con Postgres/Redis reales.
- `apps/web/app/` — `admin/` (UI heredada del plugin, la principal), `cloud/`
  (shell cloud: sesión, páginas de Ajustes/Plataforma/Integraciones),
  `cloud-portal/` + `portal/` (SPA del portal del cliente), `lib/api.ts`
  (adaptador del fork al API), `lib/cloud/client.ts` (cliente tipado).
- `deploy/` (nginx, Caddy, systemd, deploy.sh, finalize.sh) · `scripts/`
  (backups, snapshots, PITR, bootstrap de servidor) · `scripts/dev/` (entorno
  de desarrollo y pruebas).

---

## 9. Trampas conocidas

La lista vive en `CLAUDE.md` §8 (se carga sola en cada sesión). El detalle de
cada una se encuentra buscando su versión en `docs/historial.md`. Lo de abajo
es el resumen anterior, que se mantiene por compatibilidad:


- `parseListQuery` es whitelist: un query param nuevo hay que copiarlo a mano
  (v0.1.68, 132, 187).
- Zod descarta claves desconocidas EN SILENCIO (v0.1.69, 85, 87).
- Nest responde 201 a todo POST; Fastify ya trae parser urlencoded (v0.1.184).
- `text-overflow` no aplica en contenedores flex (v0.1.144).
- `position: sticky` se pega al scroll container más cercano (v0.1.192–193).
- Un `transform` crea contexto de apilado (v0.1.146).
- Nunca `+ 'Z'` a ciegas en fechas: `parseUtcDate` (v0.1.210).
- `TRUST_PROXY` con número falla cerrado en fastify ≥5.12 (v0.1.202).
- `.env` se lee con `load_env_file`, no `source` (v0.1.180).
- Los guardias SSRF bloquean loopback: en dev usar `DEV_ALLOW_PRIVATE_EGRESS`.
- En la tabla (v0.1.294) un click ELIGE y un segundo click sobre la celda ya
  elegida la EDITA: en un E2E, después de elegir no se vuelve a clickear para
  pegar (se usa el teclado). Los popovers de Radix van por portal pero sus
  eventos burbujean por el árbol de React: los handlers de la tabla ignoran lo
  que no está dentro de su contenedor.

---

## 10. Estado actual e hilos abiertos

**¿Ya está lo bastante estable y pulida? (2026-12-24)** — el usuario lo preguntó y
pidió poder reorganizar el menú lateral izquierdo: «hay empresas que no necesitan esa
parte de mi trabajo y mi favorito… o que tal vez quieran ocultar el aprende o agregar
cositas». Aprobó lo propuesto con «Si haz todo de la forma más conveniente que veas».
Hecho en §11: **v0.1.528** (menú a gusto; Safari y Firefox en el CI) y **v0.1.529**
(módulos, tema en la cuenta, estilos del portal, menús). Falta L9 (cobro, correos y
restauración reales): necesita sus cuentas, los pasos están en `docs/pruebas-reales.md`. Sin probar: un
Safari y un iPhone reales.

**Lo que propuso la auditoría (2026-12-23) — v0.1.526** — el usuario lo aprobó
entero: «sí, has todo e implementa todo lo que veas conveniente de la mejor manera
posible y corrije problemas de interfaz y usabilidad que encuentres». Hecho en §11:
trabajos en segundo plano, errores de importación por celda, buscar por lo que se ve,
revisión de accesos, presencia, alcance de las menciones, tablas anchas más rápidas y
una pasada de interfaz. Sin probar: lector de pantalla real, Firefox y Safari, e
imprimir con una celda en edición. Con «Ajustar texto» una lista de 60 columnas sigue
pesada (la altura de la fila depende de todas).

**Auditoría a fondo (2026-12-23) — v0.1.525** — hecho en §11; lo grande que quedó
propuesto salió en v0.1.526. Sin probar: iPhone real y segundo factor en la ventana de
«vuelve a entrar».

**Panel del paso y editor de correos (2026-12-22) — v0.1.524** — pedido: «Esa
barra lateral derecha creo que también se podría mejorar. Y el editor de correos
también». Hecho (§11). Pendiente: ver las plantillas nuevas en Gmail y Outlook
reales; aquí sólo se probó la vista previa y el envío de prueba.

**Automatizaciones, tienda, formularios y demás módulos (2026-12-22) —
v0.1.520** — pedido: «¿Y qué más se puede mejorar u optimizar? Ejemplo, el
módulo de automatizaciones… no sé si se siente incompleto… el de tienda… Haz
una revisión del módulo de formularios… Mira todos los otros módulos que
todavía te falten». Lo claro se corrigió en v0.1.520 y, con el «haz todo lo que
dijiste», salió en v0.1.521 lo propuesto: pedidos con guía y aviso, todas las
automatizaciones en una pantalla, vender más en la tienda y las respuestas
apartadas de los formularios (§11). La maqueta del editor de automatizaciones a
pantalla completa (era E7 de `docs/ideas.md`) está en
https://claude.ai/artifact/449VSJaEenK69eiYrHN5r2: aprobada y hecha en v0.1.522
(párrafo siguiente). Siguen en el banco de ideas, sin pedir: favoritos (D15),
D16, D17 y D18.

**Segunda ronda de esa maqueta (2026-12-22)**: al usuario no le gustó el
LIENZO («viejito», «básico», «simple»); las barras de arriba y de los lados
le parecen bien. Se rehízo sólo el lienzo, en la misma maqueta, con tres
formas de ver el mismo flujo que se cambian desde su barra: **A · Tarjetas**
(cada paso muestra lo que hace: a quién va el correo, los días de la espera,
la condición), **B · Mapa** (de izquierda a derecha, con «Actividad»: cuántos
pasaron por cada camino) y **C · Momentos** (agrupado por cuándo pasa).
Además: `+` en cada unión con menú de pasos, sugerencia de paso siguiente,
notas, acercar y mover, minimapa, prueba animada con el resultado sobre cada
paso y modo oscuro. **Aprobada el mismo día** («me gustan todas, déjalas como
vistas y constrúyelo»): las tres quedan como vistas del mismo flujo, que cada
persona cambia desde la barra de abajo, y se construyó en **v0.1.522** (§11,
ADR-S126).

**Revisión general de la app (2026-12-22) — v0.1.519** — pedido: «has una
revisión de todos los módulos… corregir y mejorar todo lo que veas mejorable».
Se recorrió toda la app y la consola de plataforma (más de 100 pantallas en
escritorio, celular y oscuro, más ~50 diálogos, portal y páginas públicas) con
capturas, axe y errores de consola; detalle en §11. **Pregunta abierta al
usuario**: ¿mostrar el símbolo de la moneda en las celdas y en el portal? (hoy
sólo la cifra; no se cambió porque muchos campos pueden decir USD por defecto).
Se revisaron también la vista de un invitado, el widget dentro de otro sitio y
el asistente (con la IA simulada). **Sin probar**: servicios reales (Mercado
Pago, correo, IA).

**Mercado Pago al día con su documentación (2026-12-22) — v0.1.518** — al
comparar nuestro código con la documentación oficial (para la skill de abajo)
salieron cuatro diferencias y el usuario pidió corregirlas «en una versión
pequeña»: detalle en §11. **Pendiente de saber**: las suscripciones que Mercado
Pago YA había detenido por falta de pago antes de esta versión siguen
«Pausada» (no hay cómo distinguirlas de las que pausó la empresa); la ficha
avisa «El último cobro quedó sin pagar» y al reanudarlas entran al
comportamiento nuevo. Sigue sin probarse un cobro ni una suscripción creados
con credenciales reales.

**Skill de Mercado Pago (2026-12-22, sin release)** — pedido: «analiza todo lo
que se hizo… para hacer una skill para yo poder integrar mercadopago a otras de
mis apps… y en lo de suscripciones con cobro recurrente automatizado». Está en
`.claude/skills/mercadopago-integracion/`: guía, código suelto para copiar
(TypeScript y PHP/WordPress, PostgreSQL y MySQL), Mercado Pago simulado y
pruebas (`node --test scripts/pruebas/*.test.mjs`; las de bases piden
`PRUEBA_PG_URL` / `PRUEBA_MYSQL`). No es código de la app ni lo importa nadie. Se
le mandó el `.skill`.

**Estilos de la ficha diseñada (2026-12-20) — v0.1.517, ADR-S122**: el
usuario dijo que los diseños actuales «no me gustan»; se analizó (el editor y
el modelo v3 alcanzan, lo feo era la capa visual), se hizo la maqueta con tres
direcciones (https://claude.ai/artifact/HyvcPoXwFSnPNkaB7sb5AM) y respondió
«me gustan todas, déjalas como estilos que cada lista elige». Hecho: cada lista
elige **Limpia** (por defecto), **Ejecutiva**, **Destacada** o **Clásico** (la
de antes) en Apariencia o en el editor (Tema de la ficha → Estilo); las listas
que ya tenían diseño propio quedaron en Clásico (migración 0148). Destacada
usa Poppins (no Plus Jakarta Sans: la CSP no deja fuentes externas y sólo hay
fuentes auto-alojadas). **Fases siguientes (sin pedir aún)**: plantillas
integradas recompuestas para cada estilo, panel lateral de datos fijo y
secciones prediseñadas en el editor, estilos para el portal del cliente (hoy
siempre Clásico), y que la cifra destacada no repita un KPI del cuerpo.

**Auditoría de seguridad IV (2026-12-17) — v0.1.514, ADR-S121 (SEC-46..49)**:
pedido «que ni la fuerza bruta pueda afectarla». Hecho en la app: freno de
intentos sin bloquear cuentas ajenas, compuerta de argon2, 2FA obligatorio en
la consola de plataforma (salida `PLATFORM_ALLOW_NO_2FA=1`), registro con
trampa + sello + captcha, sesiones con hash y 90 días, topes de las
automatizaciones y cupo por empresa, topes de tiempo HTTP, API en 127.0.0.1,
dependencias al día, accesos prestados (tableros, agentes, hoja de horas).
**Pendiente del USUARIO en el servidor** (la auto-actualización no lo toca):
(1) activar su 2FA antes de entrar a Plataforma (si no, la consola muestra el
aviso); (2) contraseña de Redis: según el 2026-11-14 (el `CONFIG SET` dio `NOAUTH`)
su Redis YA tiene clave y `REDIS_URL` la lleva — confirmar en Diagnóstico
(«Contraseña de Redis» en verde) y no hacer nada más; (2b) el aviso «Redis
puede borrar datos cuando se llena» volvió el 2026-12-17: arreglarlo en el
panel de ServerAvatar (Settings → Security → Redis Settings → «Maxmemory
Policy» = noeviction), porque el panel deshace lo hecho por consola; (3) comprobar con
`ss -ltnp | grep 3001` que muestra 127.0.0.1 (lo pone solo `env-heal.sh`); (4)
opcional: volver a correr `install-guardian.sh` como root (UMask en systemd,
defensa extra); (5) llaves de captcha en Plataforma → Captcha si quiere
captcha en el registro (desde la app, sin SSH); (6) opcional: sacar al usuario
de la app del grupo `docker` (las copias lo usan) y la clave de firma de
releases. Desde v0.1.515 `shared/` se cierra (700) sola en cada actualización
(pedido del usuario: «automatízalo»; Claude no tiene SSH y la Mac del usuario
no se ofrece a sesiones en la nube por Remote Control).

**Imagina Proposals (2026-12-17) — hecho**: v0.1.512 la ida (crear y enviar
propuestas) y v0.1.513 la vuelta (avisos firmados → registro + disparador
«Cuando pasa algo en Proposals»), ADR-S120. En la app se llama «Proposals»
(marca blanca). El plugin está en el repo `augusto97/imagina-proposal` (se
adjunta en sólo lectura) y se prueba con su `sitio-de-prueba.sh` (WordPress
con SQLite, sin Docker). Pendiente menor: el disparador en el asistente (MCP).

**Skill de integraciones (2026-12-17, sin release)**: `.claude/skills/imagina-base-integraciones/`
es la guía para conectar Imagina Base con otra app (API REST, webhooks de
eventos, automatizaciones con webhook de entrada y de salida, conectores de
catálogo, sincronizaciones nativas, embebidos, n8n, MCP y cómo construir un
conector nativo). Se mantiene al día en cada versión que toque una vía de
integración (ritual §4 paso 5 y `CLAUDE.md` §6 regla 14); la vigila
`apps/api/test/integration-skill.spec.ts`. El usuario la instala en su perfil
con el `.skill` que se le manda (para usarla desde otros proyectos).

**Análisis de ClickUp (2026-12-15, sin release)**: se recorrió la cuenta de
ClickUp del usuario en solo lectura y quedó `docs/analisis-clickup.md`
(funciones que faltan, detalles visuales, lo que hacemos igual o mejor y un
top 10). Las ideas nuevas están en `docs/ideas.md` §3: A17-A20, B9-B11,
C11-C14, D10, E8, F8, I11-I13 y el área nueva K (diseño y experiencia,
K1-K12); G5 sube de prioridad con el importador de ClickUp. Las capturas
quedaron sólo en la máquina del usuario (`docs/analisis-clickup-capturas/`,
fuera de git porque muestran datos de clientes). **Hecho**: el usuario eligió
todo menos el importador de ClickUp (G5 → descartado); salió entre v0.1.502 y
v0.1.508 (y A18b en v0.1.511). El resto del análisis queda en el banco.

**Estado**: todas las fases F0–F12 completas, y las fases 1-7 del estudio de
funcionalidades (ver `CLAUDE.md` §5 y `docs/historial.md`). Última versión publicada: **v0.1.518** (Mercado Pago según su documentación: mora en vez de «Pausada», nombres largos). Antes **v0.1.517** (estilos de la ficha diseñada, ADR-S122). Antes **v0.1.516** (el aviso de Redis explica el arreglo desde el panel de ServerAvatar). Antes **v0.1.515** (`shared/` se cierra sola en cada actualización). Antes **v0.1.514** (auditoría de seguridad IV, ADR-S121). Antes **v0.1.513** (Proposals, fase 2: avisos de vuelta — la propuesta vista, aceptada, firmada, rechazada o pagada actualiza el registro y dispara automatizaciones). Antes **v0.1.512** (conector de Imagina Proposals: crear y enviar propuestas desde una automatización — ADR-S120). Antes **v0.1.511** (tiempo en el estado: columna «En el estado» en la tabla y «Días promedio en el estado» en los tableros). Antes **v0.1.510** (suscripciones como función de cada lista; app más liviana; CONTINUIDAD ordenada). Antes **v0.1.509** (ilustraciones propias en las novedades de v0.1.503 a v0.1.508; sólo las últimas 30 novedades). Antes **v0.1.508** (hoja de horas semanal con aprobación en Mi trabajo → Horas, migración 0147; y vacíos con acción en las vistas de registros y Mi trabajo). Antes **v0.1.507** (comentarios asignados: «Asignar a…», «Resolver» y «Comentarios para ti» en Mi trabajo; migración 0146). Antes **v0.1.506** (tiempo en cada estado: en la ficha y en el kanban, con el promedio por columna). Antes **v0.1.505** (mejorar de plan en el momento: ventana con los planes que lo desbloquean y el pago, «Pedírselo al administrador»). Antes **v0.1.504** (recetas de automatización de un clic, ocultar campos vacíos, fijar datos desde la tarjeta del kanban). Antes **v0.1.503** (calendario con «Sin fecha» y «Vencidos», esqueletos, franja de público, íconos de color, comandos en ⌘K, atajos de la ficha y «describe la vista»). Antes **v0.1.502** (estados con grupo, estado arriba en la ficha con ✓ y aviso al cerrar con pendientes — ADR-S119). Antes **v0.1.501** (la ficha diseñada abre sin recargar la página tras una actualización y más rápido). Antes **v0.1.500**
(el PDF del tablero copia su armado: columnas, anchos y altos, en hoja
horizontal — anexo ADR-S116). Antes **v0.1.499** (PDF y correo de los tableros
rediseñados, portada con la marca). Antes **v0.1.498**
(«Medir conversiones» suma ChatGPT Ads, TikTok, Microsoft Ads y LinkedIn — anexo
ADR-S97). (El enlace del chat al carrito era de OTRO proyecto: el usuario
pidió no volver a preguntarlo, 2026-12-15.)
Análisis de ClickUp hecho (2026-12-15): `docs/analisis-clickup.md`. **El
usuario eligió (2026-12-15) «haz todo excepto el importador de ClickUp»**: el
top 10 sin G5 + los arreglos chicos + K13/K14. Orden de trabajo: (1) A17
estados con grupo + K3 estado arriba con ✓ + A19 aviso con pendientes; (2)
pulido B9, K1, K11, K13; (3) K8, K9, F8; (4) E8 recetas; (5) K4 + K14; (6) I13
mejorar de plan; (7) A18 tiempo en estado; (8) C11 comentarios asignados; (9)
I11 hoja de horas; (10) K2 estados vacíos. El resto del análisis queda en el
banco. G5 de ClickUp → «Descartado». Hecho: (1) en v0.1.502, (2) y (3) en v0.1.503, (4) y (5) en v0.1.504, (6) en v0.1.505, (7) en v0.1.506 (la ficha y el kanban; el widget de tablero y la columna quedan como A18b en el banco), (8) en v0.1.507, (9) y (10) en v0.1.508. **La tanda de ClickUp quedó completa** (queda en el banco A18b y el resto del análisis).
Antes **v0.1.497** (el texto de ayuda de las preguntas, arriba o debajo del campo). Antes **v0.1.496**
(la vista previa de los formularios fiel al sitio: esquinas del botón, marca
de selección y «Borde del botón»; el widget sin logo ya no muestra el nombre). Antes **v0.1.495** (arreglos del widget de contacto: botón redondo en un renglón y sin sombra
cortada, eliminar desde la lista, «Volver» en el panel, aviso si el
formulario ya está armado como chat). Antes **v0.1.494**
(**widget de contacto: medir los clics de los botones directos** —
WhatsApp, llamar, correo, enlace— en Tag Manager, Google Ads y Meta, sección
«Medición» y nota «mide con el formulario X» en los botones del panel —
anexo ADR-S99). Antes **v0.1.493** (**lo que se rescata del informe**: el PDF del tablero lleva títulos de
sección y textos, el texto acepta formato sencillo, se fija el período del
tablero para PDF/enlace/correos, «…» → Programar envío por correo; y se
borra la tabla `reports` — migración 0145, anexo de ADR-S118). Antes
**v0.1.492** (**se retiraron los Informes**: cada uno es un tablero con
estilo Informe, con sus envíos; el tablero suma «Descargar Excel» —
ADR-S118, migración 0144; decisión del usuario 2026-12-04, «Retirarla»).
Antes **v0.1.491** (**la pantalla de tableros
más compacta**). Antes **v0.1.490**
(**gráficos del celular a la medida de su contenido** + `embed.js` sin el error
de `postMessage` con iframes `loading="lazy"`). Antes **v0.1.489**
(**tableros en el celular: indicadores y medidores de a dos por fila**). Antes **v0.1.488**
(**ajustes del estilo** —color de los gráficos, fondo, letra de títulos y de
texto— y **el PDF dibuja las formas nuevas**). Antes **v0.1.487**
(**estilos de tablero, fase 4 de 4 — ADR-S117 COMPLETO**: notas sobre los
gráficos, PDF con el estilo del tablero, «Lo más importante» y mapa de calor
en PDF/imagen/correo, plantillas «Informe mensual de ventas» y «Pantalla de
la oficina»). Antes **v0.1.486**
(**fase 3 de 4**: «Lo más importante», mapa
de calor, antes → ahora y seguimiento por día). Antes **v0.1.485**
(**fase 2 de 4**: formas nuevas de los widgets). Antes **v0.1.484** (**fase 1 de 4**: Estándar, Estudio,
Nocturno e Informe con el botón «Estilo» al editar). El usuario aprobó las
TRES direcciones de la segunda maqueta («me gustan todas, implementalas
todas»): las cuatro fases ya salieron (v0.1.484-487); en v0.1.488 el PDF ya
dibuja las formas nuevas y el estilo tiene «Ajustes» (pedido del usuario:
«no veo que se puedan cambiar luego esos ajustes como colores y tipografía,
y si los edito en el de página no los toma»).
Antes **v0.1.483**
(**los gráficos ya no cortan su recuadro ni muestran scroll**). Historia de
la maqueta de **estilos prediseñados para tableros**
(https://claude.ai/artifact/TgBzA5vAoSkjp77fkzFpuE — Esencial, Minimal,
Ejecutivo oscuro, Suave, Vibrante, Informe + selector con ajustes finos) →
al usuario NO le gustó («muy simple, no se ve premium»); se investigaron
referencias (Stripe, Linear, Tremor, informes de consultoría) y se hizo una
**segunda propuesta** en la página «Segunda propuesta» del mismo lienzo:
**Estudio** (claro: cifra principal con frase y comparación punteada,
«Lo más importante», meta con marcador, lista con barras de fondo, tabla con
tendencias, seguimiento por día), **Nocturno** (oscuro con brillo: anillo de
metas, mapa de calor día×hora, barras agrupadas) e **Informe narrado**
(títulos que cuentan la conclusión, una serie resaltada y el resto en gris,
anotaciones, gráfico de pendiente, recomendación);
recomendación dada: seguir con el motor propio (HTML/SVG, el mismo de PDF,
imagen y correo) y sumarle los estilos; ver §11. Antes **v0.1.482**
(**revisión de estabilidad, rendimiento y aspecto**: cobros sin transacción
abierta, comentarios con tope, pie de tabla sin cálculos de más, detalles
visuales y «tablero» en vez de «dashboard»; pendientes de esa revisión en
§11). Antes **v0.1.481**
(**tableros, fase 4 de 4**: miniaturas en la pantalla de tableros y
plantillas que nacen como un informe; ADR-S116 — el rediseño quedó COMPLETO).
Antes **v0.1.480**
(**tableros, fase 3 de 4**: el tablero como informe para un cliente — PDF con
la marca desde la app y desde el enlace, y el enlace público como informe;
ADR-S116). Antes **v0.1.479**
(**tableros, fase 2 de 4**: se abren para leer, «Editar»/«Listo» y un solo
botón de período y comparación; ADR-S116). Antes **v0.1.478**
(**tableros con aspecto de informe, fase 1 de 4**: colores, indicadores y
gráficos nuevos; ADR-S116). Antes **v0.1.477**
(**las carpetas del menú se cambian de lugar**: arrastrándolas o con «…» →
Subir/Bajar). Antes **v0.1.476** (**los formularios y agendas insertados toman
siempre su alto justo**, aunque el sitio retrase los scripts; ver §11). Antes **v0.1.475**
(**cada lista elige qué funciones usa** — Configuración de la lista →
Funciones: descripción, resumen con IA, subtareas, checklists, dependencias,
tiempo registrado y aviso de duplicados; apagar esconde, nunca borra; las
listas de antes quedaron según su uso y el aviso de duplicados sólo sigue
donde alguien eligió reglas a mano, así «Anualidades LIC» ya no lo muestra;
listas nuevas en blanco: sólo descripción y resumen con IA; migración 0143;
ADR-S115). Antes **v0.1.474**
(**el período del tablero filtra todos los gráficos** — también los agrupados
por fecha, y los indicadores/donas/tablas por la fecha que se elige para cada
lista con «N widgets sin fecha»; **recuadro al instante** al pasar el mouse
(antes el `title` del navegador) y **gráfico de columnas verticales** a la
vista; sin migración; addendum ADR-S113. Su tablero «Anualidades LIC — Panel»
necesita elegir una vez «Fecha de cada lista»). Antes **v0.1.473**
(**las listas de opciones vuelven a moverse con la rueda** dentro de una
ventana — el bloqueo de scroll de la ventana cancelaba la rueda y el dedo sobre
los desplegables, que se dibujan fuera de ella; arreglado en el componente
común `PopoverContent`; sin servidor ni migración; addendum ADR-S26).
Las versiones anteriores están en §11 (bitácora) y, resumidas como estaban
aquí, en el apéndice de `docs/historial.md`.

**Hilos abiertos (lo último que se habló)**
- 2026-12-03 — **Rediseño premium de los tableros**: HECHO (v0.1.478-481,
  ADR-S116; estilos en v0.1.484-488; PDF con el diseño del tablero en
  v0.1.499-500). Queda a criterio del usuario: rehacer con secciones los
  tableros de plantillas menos usados (Selección, Asistencia, Gastos,
  Contratos, Incidencias, Compras, Portafolio, OKRs) y un modo oscuro del PDF.
- 2026-11-12 — **Tienda desde una lista** (pedido del usuario: «algo tipo
  tienda para una lista… productos simples, variables, de pago único y de
  suscripción; analízalo a fondo antes de desarrollar»). **DECIDIDO**: «Haz
  todo como lo veas más conveniente, haz todos los pasos excepto el 3 (el de
  SEO): por el momento no me interesa que la tienda salga en Google». Quedan
  aceptadas las decisiones propuestas: catálogo = lista, primera versión sin
  pasarela, módulo `shop` sólo en planes pagos (0121 lo apaga en `trial`),
  suspensión por el operador, miniaturas con `sharp`, factura DIAN fuera,
  `noindex` siempre (con Open Graph para compartir). **v0.1.412 a v0.1.417
  HECHAS** (catálogo, carrito y pedido sin pasarela; pago en línea con el
  stock apartado y pago tardío; productos con variantes como subtareas;
  envíos por zona y cupones; productos digitales, servicios con la agenda,
  pedidos sin costo y «Mis pedidos»; suscripciones con débito automático:
  ADR-S103 y sus addendums). Falta probar el pago en línea y las
  suscripciones con cuentas de prueba reales en el servidor. El plan pasó de
  seis a ocho versiones (las suscripciones van solas y la última se partió en
  medir y vender en más lugares). **v0.1.418 y v0.1.419 HECHAS**
  (estadísticas y conversiones con el origen de cada pedido; vender en más
  lugares: insertar como ventana/panel/pantalla completa, botón «Comprar» por
  producto, botón «Ver la tienda» del widget y la tienda en el asistente/MCP).
  **El plan de la tienda quedó COMPLETO.** El SEO (y el dominio propio de la
  tienda) queda para cuando el usuario lo pida.
- 2026-11-11 — **Conector completo de Whats** (el usuario adjuntó la
  documentación de la API v1 de Whats y aprobó la lista de acciones y
  disparadores). **v0.1.401 y v0.1.402 HECHAS** (acciones y disparadores:
  ver la bitácora). **Queda a confirmar con avisos reales** la forma exacta de
  los eventos que no son de mensajes (contactos, conversaciones,
  calificaciones, clics, formularios): la documentación no trae ejemplos y las
  entregas guardadas que se pudieron leer no traían el cuerpo, así que se leen
  con tolerancia (SUPUESTO marcado en `apps/api/src/whatsapp/whats-events.ts`);
  lo que no se lea queda igual en `{{payload.…}}`. Si un evento real llega con
  otra forma, ajustar ese lector.
- 2026-11-10 — **«Cada vez que tecleo una tecla me saca del campo del
  formulario»** (reporte del usuario con captura: el número de WhatsApp de un
  botón del widget). **v0.1.398 HECHA**: ver la bitácora.
- 2026-11-10 — **Regla nueva: reportar CADA versión publicada desde el último
  reporte** (el usuario: «no me dijiste nada de la v0.1.394, v0.1.395 y
  v0.1.396»). Escrita en §2, §4 paso 13 y CLAUDE.md §6 regla 11.
- 2026-11-10 — **«Rediseña la interfaz de compartir los formularios y
  agendas: se ve muy feo, no es eficiente y se desperdicia mucho espacio»**
  (pedido del usuario mientras salía v0.1.396). **v0.1.397 HECHA**: ver la
  bitácora. Si después pide más canales para mandar el enlace (Facebook, X,
  LinkedIn), se suman como atajos en «Mándalo por».
- 2026-11-10 — **«Widget de contacto para el sitio» (HECHO: v0.1.394, v0.1.395 y v0.1.396)**
  (el usuario: «botones de contacto como los de WhatsApp o contactar ahora, o
  un formulario que se abre como un chat flotante lateral… pedir nombre y
  celular, que quede el registro y con eso enviar un mensaje con la
  integración de WhatsApp… dame ideas» → con la propuesta de tres entregas
  respondió **«Hazlas todas»**). Es la idea D7 de `docs/ideas.md`.
  **v0.1.394 HECHA** (ADR-S99): el widget como objeto de la empresa
  (Ajustes → Widget de contacto), botones WhatsApp/formulario/agenda/llamar/
  correo/enlace, panel tipo chat o botones apilados, barra en el celular,
  «WhatsApp con datos primero», editor con vista previa real, un solo script
  (`embed.js` con `data-imagina-widget`). **v0.1.395 HECHA** (addendum
  ADR-S99): varias personas atienden el WhatsApp (por turnos o al azar, con el
  registro asignado a quien le tocó), horario de atención con festivos y
  «cuándo se ve» por botón, formularios «Como un chat» (layout `chat` y
  `?imb_chat=1` desde el widget) y la idea «Responde por WhatsApp a quien te
  escribió desde el widget». **v0.1.396 HECHA**: dónde aparece (páginas,
  dispositivo, demora, scroll), saludo por página y estadísticas por botón;
  D7 salió de `docs/ideas.md` (lo que quedó afuera está en su §5). NO se hace
  un chat en vivo dentro de la app (la conversación sigue en WhatsApp,
  ADR-S69).
- 2026-11-10 — **«Que la app aguante miles de empresas con automatizaciones
  corriendo»** (el usuario: «revisa también los demás procesos así… ClickUp y
  Airtable no se ponen lentos»). **v0.1.392 y v0.1.393 HECHAS** (motor
  de automatizaciones y costo por cambio; integraciones y tareas periódicas;
  ADR-S98 y su addendum). Queda, no urgente: que el usuario revise si quiere
  retención también para la actividad de los registros (hoy NO se borra: es la
  historia de sus datos) y medir en su servidor con carga real. Método que se usó y conviene repetir: medir antes
  con carga simulada (`pg_stat_database` para transacciones, `/proc/<pid>/stat`
  para CPU, perfil con `SIGUSR1` + inspector), arreglar, y medir lo mismo
  después; los scripts quedaron en el scratchpad de la sesión (no en el repo).
- 2026-11-05 — **«Las columnas de Mercado Pago que no se deberían poder
  editar»** — **HECHO en v0.1.383** (el usuario: «revisa cuáles no se deben
  tocar y bloquéalas… las columnas adicionales que yo cree aquí en la app sólo
  queden en la app y no viajen hacia Mercado Pago»). Bloqueadas: las de la
  suscripción (estado, plan, valor, próximo cobro, pagado hasta, fallidos,
  link), las del link de pago (link, estado, fecha, monto, medio), las del
  registro de cobros y lo que trae la importación (id en Mercado Pago y
  «suscrito desde», éstas borrables). Libres: el suscriptor, el correo, las
  notas y toda columna nueva. Se confirmó en el código que nada propio viaja a
  Mercado Pago o PayPal. Si el usuario quiere usar una de esas columnas a mano,
  la quita en «Columnas» de la sección Suscripción o Cobros.
- 2026-11-05 — **Etiquetas en el enlace directo** — **v0.1.375 HECHA** (el
  usuario: «Sí, haz la v0.1.375»).
- 2026-11-05 — **«¿Para Mercado Pago no hay que configurar un webhook?»** —
  **HECHO en v0.1.382** (el usuario: «Si, hazlo, aunque debería poderse
  ajustar la periodicidad en los ajustes de la plataforma, y también un botón
  de sincronizar ahora»): «Revisión de respaldo» en Plataforma → Cobros con
  «Cada cuánto revisar» (15 min a 1 día, o sólo los avisos; cada hora por
  defecto) y «Revisar ahora». Lo que se respondió antes: Cobros de cada empresa
  (Integraciones): alcanza el Access Token — los links mandan
  `notification_url` en cada preferencia y las suscripciones se releen cada
  5 min (el webhook del panel sólo las hace instantáneas). Cobro de los planes
  de la plataforma (Plataforma → Cobros): el webhook + su **clave secreta**
  SON obligatorios (`verifyMpSignature` rechaza todo aviso sin firma, incluso
  los de la `notification_url`) y la renovación automática con tarjeta sólo
  entra por el aviso (no hay revisión periódica de respaldo). Propuesto: una
  revisión horaria de respaldo para los pagos y renovaciones de la plataforma.
  El webhook + la clave secreta siguen siendo el camino rápido y recomendado:
  la revisión es la red de seguridad.
- 2026-11-05 — **Rediseño de los constructores de formularios y de la agenda**
  — **HECHO: formularios en v0.1.377 y agenda en v0.1.378** (en el mismo
  mensaje que aprobó la v0.1.376). El
  usuario: "las interfaces están muy confusas… no se sabe dónde queda qué
  cosa porque la navegación es súper confusa con muchas opciones no
  correctamente organizadas, no se ve muy bonito ese editor… los elementos como
  logo, nombre y descripción así como todos los elementos del formulario
  deberían ser clickeables para no confundir al usuario de dónde puede ajustar,
  mover o desactivar algún elemento (ej. no sabría dónde ocultar los títulos de
  los formularios o de los agendamientos)… muchos ajustes están mezclados…
  también tener presente que se pueda ajustar y cambiar el color de todo
  porque vi elementos que no tenían ajuste de color". Es lo siguiente a hacer
  tras la v0.1.376: replantear FormBuilder y BookingBuilder (cada elemento de
  la vista previa seleccionable, con mostrar/ocultar, mover y color; navegación
  y ajustes reorganizados; color para todo). Partido en dos entregas:
  v0.1.377 el de formularios (más los colores por parte en el motor de temas,
  que la agenda ya recibe) y v0.1.378 el de la agenda con el mismo patrón
  (partes tocables, esquema, Contenido/Estilo, ajustes por grupos).
- 2026-11-05 — **Importar las suscripciones y planes que ya están en Mercado
  Pago** — **v0.1.376 HECHA** (el usuario: «Sí, haz la v0.1.376»).
- 2026-11-05 — **«Al insertar los formularios por iframe está rechazando la
  conexión»** (formulario `5lS1AOGalrzn3gim8h8vIQhD`) — **RESPONDIDO**, sin
  bug. El usuario probaba en html.onlineviewer.net, que dibuja el HTML dentro
  de un marco con `sandbox` (origen opaco): ningún navegador deja cargar ahí
  una página de otro sitio, ni con `frame-ancestors *`. Además los dominios
  permitidos del formulario sólo tenían html.onlineviewer.net. Se le dijo que
  agregue su dominio real y pruebe en una página de verdad; en v0.1.375 se
  sumó la aclaración debajo de «Dominios permitidos» (formulario y agenda) y
  una pregunta frecuente en Aprende.
- 2026-11-05 — **Medir conversiones (Google Ads) en formularios y agenda
  insertados + página de gracias** — **v0.1.374 HECHA** (el usuario respondió
  «Si, hazlo»). Queda propuesta, sin aprobar, la **v0.1.375**: píxel de Google
  y de Meta por ID en el enlace directo (sin sitio), aislado. Preguntas del
  usuario: "¿cómo quedó lo de que los formularios consuman pocos recursos?
  creo que se subía un script a Cloudflare", "¿cómo medir las conversiones de
  llenadas de formulario o agendamientos de campañas de Google Ads? ¿se puede
  colocar el código de seguimiento?" y "¿se pueden manejar redirecciones a
  una página de gracias?". Respuesta: (1) rendimiento resuelto en v0.1.352 SIN
  Cloudflare (nada se subió allá; `docs/runbook-public-traffic.md` es una guía
  opcional); su servidor responde nginx directo, sin Cloudflare, y no lo
  necesita. (2) Hoy NO hay forma cómoda de medir: el marco manda
  `imb-form-submitted` sin decir cuál formulario y `embed.js` no lo convierte
  en nada que entienda Tag Manager; una etiqueta DENTRO del marco tampoco
  sirve (el `gclid` queda en el sitio del cliente y Safari/Firefox bloquean
  cookies en marcos de otro dominio). (3) La página de gracias YA existe en
  formularios (redirección general y por pantalla final; insertado navega la
  página entera) pero NO en la agenda, y la dirección es fija (sin variables).
  Propuesta: **v0.1.374 «Medir conversiones»** — `embed.js` publica en el sitio
  `dataLayer.push({event:'imagina_form_submit'|'imagina_booking', …})` + un
  evento del navegador (nombre, pantalla final, valor/moneda si cobra, id único
  para no contar dos veces; correo/teléfono para conversiones mejoradas sólo
  opt-in), ID y etiqueta de conversión de Google Ads por formulario para usar
  el `gtag` del sitio sin Tag Manager, captura de `gclid/gbraid/wbraid/fbclid/
  utm_*` y la página en columnas del registro (pasados al marco por mensaje,
  NO en la URL del iframe, para no romper el caché con cada clic), página de
  gracias en la agenda, variables en la dirección y guía en Aprende;
  **v0.1.375** — Google (AW/G) y Meta Pixel POR ID en el enlace directo
  (nunca código libre ni GTM: la página pública vive en el mismo dominio que la
  app y ese código correría con la sesión de quien del equipo la abra), con
  aislamiento; después, conversiones offline (Google Ads API pide developer
  token) y API de conversiones de Meta.
- 2026-11-05 — **Logo y «sin marco» en formularios + rediseño del chat de
  IA** (pedido del usuario: "en los formularios debería poderse cambiar el
  logo u ocultarse… un estilo más limpio para embeber… que no tenga espacios
  ni fondo… también mejora el chat de IA, rediséñalo, el contenido sale sin
  formato, como texto plano"). Lo partí en dos y **las dos están hechas**:
  **v0.1.369** (logo propio/ninguno + «Sin marco») y **v0.1.370** el chat del
  asistente rediseñado (Markdown seguro con títulos, listas, tablas, código
  con copiar y enlaces; historial de 50 conversaciones por 30 días con
  renombrar y borrar; los pasos de las herramientas a la vista; copiar,
  reintentar y editar el último pedido; modo ancho; sugerencias según la
  pantalla con el registro abierto; cuadro que crece). Las suscripciones
  siguieron con **v0.1.371**, **v0.1.372** (PayPal links) y **v0.1.373**
  (suscripciones con PayPal), hechas. Ideas que quedaron
  para el chat si el usuario las pide: adjuntar archivos al pedido, compartir
  una conversación con otra persona y elegir el modelo por conversación.
- 2026-11-05 — **Suscripciones y cobros recurrentes (Mercado Pago y PayPal)
  para los clientes de cada empresa** — HECHO (v0.1.367 a v0.1.373). El usuario respondió «hazlo
  todo como lo veas más recomendable»: decidí una suscripción viva por
  registro, el historial de cobros como lista espejo (en la segunda entrega),
  al vencer «marcar Vencida y avisar» por defecto (cancelar en Mercado Pago es
  opción del plan) y Wompi recurrente afuera. **v0.1.367 hecha** (Mercado Pago
  de punta a punta, ADR-S96) y **v0.1.368 hecha** (formulario «Suscribir al
  enviar» + bloque del portal; partí la segunda entrega para no hacer un
  release gigante) y **v0.1.371 hecha** (registro de cobros con su tablero +
  herramientas del asistente/MCP; al final NO es una lista espejo: es una
  lista común de la empresa donde la app escribe las columnas elegidas, así
  se pueden sumar columnas propias y borrar un cobro mal registrado — ver el
  addendum de ADR-S96) y **v0.1.372 hecha** (PayPal como conector de la
  empresa con links de pago en dólares; partí PayPal en dos: los links primero
  y las suscripciones después) y **v0.1.373 hecha** (suscripciones con PayPal:
  plan en dólares, suscribir desde la ficha/formulario/acción, estado, cobros,
  registro de cobros y asistente/MCP, igual que Mercado Pago — addendum de
  ADR-S96). Con eso el pedido quedó completo. **Límite**: todo se probó contra
  un Mercado Pago y un PayPal simulados con la forma de sus APIs; la prueba con
  cuentas reales de prueba (TEST- de Mercado Pago, app sandbox de PayPal) queda
  para el servidor del usuario. En el medio el
  usuario pidió logo/«sin marco» (v0.1.369) y el chat de IA (v0.1.370), ya
  publicados. Ideas que
  quedaron anotadas para más adelante: bloquear a mano las columnas de la
  suscripción (hoy se pueden editar y la siguiente relectura las pisa) y
  mostrar las fechas del panel en la zona de la empresa (hoy en la del
  navegador). Antes de la respuesta, la propuesta era: Hoy la
  empresa sólo crea links de pago únicos (ADR-S31); el `preapproval` de Mercado
  Pago existe pero sólo para cobrarle el plan a la empresa (ADR-S30), y PayPal
  sólo para eso mismo (no hay conector de PayPal para empresas). Propuesta
  enviada: (1) planes de suscripción de la empresa en la app; cada cliente =
  un `preapproval` SIN plan asociado con `status: pending` + `init_point` (el
  mismo camino que ya usa la plataforma: la tarjeta la toma Mercado Pago y el
  `external_reference` ata la suscripción al registro); (2) suscribirse desde
  la ficha, una automatización, un **formulario de suscripción** («Suscribir al
  enviar», como «Cobrar al enviar» de v0.1.361) y el portal; (3) estado propio
  por suscripción —por autorizar / al día / reintentando / en mora / vencida
  (pasó la gracia) / pausada / cancelada / terminada— con «pagado hasta» +
  gracia y qué hacer al vencer (avisar, marcar el servicio suspendido o
  cancelar en Mercado Pago), revisión diaria que no depende sólo de los avisos;
  (4) columnas de la suscripción en la lista que la empresa elija (como las de
  cobro de v0.1.365) + una **lista espejo «Cobros de suscripciones»** (una fila
  por cuota cobrada o fallida, vinculada al registro) para los reportes, o
  escribirlos en una lista de Facturas que ya exista; disparador «Cuando
  cambia una suscripción» (se cobró, falló, entró en mora, venció, se canceló)
  y tablero (ingreso recurrente, en mora, canceladas, cobrado vs. fallido por
  mes); (5) PayPal Subscriptions como conector de la empresa (USD; PayPal no
  maneja COP). Datos verificados de Mercado Pago: hasta 4 reintentos por cuota
  en ~10 días, la cuota queda «processed» con pago rechazado si fallan, y la
  suscripción se da de baja sola tras 3 cuotas rechazadas (leído en la
  documentación de Colombia); recurrencia sólo con tarjeta (PSE no es
  recurrente). Wompi no tiene suscripciones nativas (sólo fuentes de pago para
  cobros que dispara la app): quedó como fase opcional. Fases propuestas:
  v0.1.367 Mercado Pago de punta a punta, v0.1.368 formulario + portal + lista
  de cobros + tablero, v0.1.369 PayPal.
- 2026-11-05 — **Reuniones de Teams para Binapps (v0.1.366)**. El cliente
  Binapps (cuentas mayerli.castano@binapps.co y nestor@binapps.co) pidió por
  escrito crear, reprogramar y cancelar reuniones de Teams desde las
  automatizaciones, guardar el enlace y el id, y mandar el enlace por WhatsApp
  (hoy lo hacen con un puente de Power Automate). Quedó en v0.1.366. **Lo que
  tienen que hacer ellos**: en Ajustes → Integraciones, **Reconectar** Teams y
  aceptar el permiso del calendario (si su empresa pide aprobación del
  administrador, la ventana dice «Hace falta aprobar un permiso nuevo» y da el
  enlace para TI). La receta: disparador «Cuando se actualiza un registro» con
  la fecha de la demo en los campos que cambian → «Si / sino» con «Id del
  evento» vacío → «Crear reunión de Teams» guardando enlace e id → WhatsApp con
  `{{reunion.enlace}}`; si ya hay id, «Reprogramar…»; otra automatización
  cancela. La disponibilidad (su punto «opcional») ya existe: «Mi calendario»
  con Outlook en la agenda de citas. Queda esperando que lo prueben.
- 2026-11-05 — **Columnas de cobro por el MCP**: la sesión que configura por el
  MCP no veía la herramienta nueva `propose_configure_payment_columns` (la lista
  de herramientas de una sesión es fija). Opciones dadas: hacerlo en la app
  («Dónde queda el link» en la acción), pedírselo al asistente ✨, o una sesión
  nueva. También se ofreció quitar el paso «Actualizar campo» redundante de la
  automatización 116.
- 2026-11-04 — **Formularios mucho más potentes y personalizables**. El
  usuario aprobó el orden **«Formularios 1 → agenda (Recomendado)»** (diseño de
  formularios → entrega 3 de la agenda, que reusa el motor de temas →
  formularios 2 y 3) y **«Sí, como opción avanzada»** el CSS propio (sólo
  administradores, sin cargar nada de afuera). Pedido: "que la funcionalidad de
  formularios fuera más completa como hiciste con esta app de agendamiento…
  más personalizable, estilizable, se puedan controlar los tamaños de todo,
  bordes, colores, estilos, plantillas de diseño… revisa otras apps de
  formularios… bonito y eficiente en carga y rendimiento". Se revisaron
  Typeform, Tally, Fillout y Jotform. Hoy el formulario sólo deja elegir el
  color del botón y mostrar el logo (la página es una tarjeta fija de 660 px
  con la fuente del sistema), y su script de ~40 KB viaja sin minificar ni
  cachear en cada visita. Se propusieron TRES entregas:
  1. **Diseño**: un motor de temas COMÚN a las páginas públicas (formularios
     ahora, la página de la agenda después), con colores, modo
     claro/oscuro/automático, las 19 fuentes de ADR-S37, tamaños, espacios,
     bordes, esquinas y sombras. También estilos de campos, etiquetas,
     opciones (botones/tarjetas con imagen) y botón; fondo
     (degradado/imagen), portada, diseño dividido, ancho por pregunta (lado a
     lado), una galería de plantillas de diseño, «Mis temas» de la empresa y
     CSS propio opcional. En rendimiento: script y estilos cacheados y
     minificados, sólo la fuente elegida, la primera página dibujada en el
     HTML.
  2. **Preguntas y lógica**: firma, NPS/escala, sí/no, opciones con imagen,
     matriz, ranking, «Otro», lista con buscador, deslizador. Lógica con
     varias reglas Y/O, saltar a una página, varias pantallas finales,
     cálculos/puntaje, recordar respuestas («Hola {{nombre}}»), modo
     conversacional (una pregunta por pantalla) y bienvenida.
  3. **Medir, insertar y cobrar**: guardar el avance y continuar, estadísticas
     (visitas, empezados, enviados, dónde abandonan, de dónde llegan), formas
     de insertar (ventana emergente, panel, pantalla completa, QR), enlace para
     actualizar un registro existente, cobrar al enviar (Mercado Pago/Wompi de
     la empresa) y plantillas de formularios completos.
  Orden propuesto: formularios 1 → la entrega 3 de la agenda (que reusa el
  motor de temas) → formularios 2 y 3.
  **Estado**: entrega 1 **HECHA en v0.1.351** (ADR-S94). Lo que NO entró de
  ella, a propósito: dibujar la primera página en el HTML del servidor (el
  formulario lo arma el script inline; la medición dio ~335 ms de primera
  pintura en 4G lento, apenas 27 ms más que antes, así que no se justificó).
  La entrega 3 de la agenda quedó **HECHA** (v0.1.353 aprobación y seguridad,
  v0.1.354 la página con este mismo motor de temas). La entrega 2 se partió
  en dos: **preguntas HECHAS en v0.1.355** (escala/NPS, deslizador, Sí o No,
  firma, lista con buscador, ordenar, «Otro», matriz; las opciones con imagen
  ya estaban desde v0.1.351) y **lógica HECHA en v0.1.356** (reglas Y/O,
  saltar a una página, varias pantallas finales, recordar respuestas) y
  **puntaje, una pregunta por pantalla y bienvenida HECHOS en v0.1.357**: con
  eso la entrega 2 queda completa.
  La entrega 3 se partió en cuatro versiones: **estadísticas y guardar el
  avance HECHOS en v0.1.358**; **más formas de insertar (panel lateral,
  pantalla completa, QR) y plantillas de formularios HECHAS en v0.1.359**;
  **enlace firmado para que alguien actualice un registro que ya existe HECHO
  en v0.1.360** y **cobrar al enviar con el Mercado Pago o Wompi de la empresa
  HECHO en v0.1.361**.
  **Estado: las TRES entregas HECHAS — el proyecto de formularios queda
  completo.** SIGUIENTE: lo que el usuario pida (banco de ideas en
  `docs/ideas.md`).
- 2026-11-04 — **¿Aguantan mucho tráfico los formularios y la agenda
  insertados?** Pregunta del usuario: "si lo uso como formulario de contacto de
  una web con muchas visitas puede ponerme lenta la app… ¿cómo hacen cal.com,
  calendly o las plataformas de formularios para que el consumo de recursos sea
  el mínimo?". Se MIDIÓ con la v0.1.351 en modo producción (sandbox de 4
  núcleos, un proceso, autocannon): cargar un formulario ~300 por segundo
  (p50 33 ms con 10 conexiones; la parte de datos sola ~520/s, el piso del
  framework ~11.000/s), página de la agenda ~300/s, horarios de una semana
  12–16 ms. Cada carga hace 4–6 consultas a la base, nada se cachea
  (`Cache-Control: no-store` por el sello anti-robots de cada visita) y todo
  cae en el mismo proceso y la misma base que el equipo. La agenda topa en
  1.200 consultas de horarios por minuto por página. Ya bien: el iframe va con
  `loading="lazy"`, `embed.js` cacheado, cliente de 9 KB gz, lo ocupado de
  Google/Outlook cacheado 90 s. Se le explicó qué hacen las otras (iframe o
  script que crea el iframe, no HTML pegado; lo fijo desde una CDN y sólo lo
  variable al servidor; cargar al hacer clic; aislar lo público) y se PROPUSO
  una versión propia: (1) caché en memoria de la configuración del formulario y
  de la agenda, 30 s, invalidada al guardar; (2) sacar el sello del HTML para
  que la página sea cacheable y el script pase a archivo con versión servido
  por el proxy; (3) listo para poner Cloudflare delante; (4) horarios
  cacheados 30–60 s por servicio y semana, borrados al reservar/cancelar, y
  subir el tope por página; (5) tope de conexiones a la base propio para lo
  público; (6) adelantar los modos de inserción que cargan al hacer clic
  (botón flotante, ventana emergente). Se recomendó hacerlo ANTES de la entrega
  3 de la agenda. El usuario respondió **"Si, hazlo primero y luego la tercera
  entrega"** → **HECHO en v0.1.352** (ADR-S95). Cambio de decisión respecto de
  la propuesta, explicado al usuario: el script del formulario quedó EN LÍNEA
  (autorizado por su hash en la CSP) en vez de un archivo aparte, porque la
  página entera ya se cachea y un archivo aparte sólo suma un pedido.
  Después, la entrega 3 de la agenda (ver el hilo de abajo).
- 2026-11-04 — **Agenda de citas al nivel de Cal.com/Calendly** (addendum
  ADR-S67). Pedido del usuario: "la configuración de ese calendario o sistema de
  agendamientos está muy básica… seleccionar su asesor, diferentes franjas,
  cuánto duran las franjas, tiempo antes y después, límite de anticipación,
  límite de cupo, festivos en automático por país, que se sincronice con los
  calendarios de los agentes (Google u Outlook), que genere link de Meet o
  Teams, que alguien apruebe o rechace (configurable), más estilos (colores,
  logo, mostrar u ocultar)… investiga cómo lo hacen cal.com y calendly… por
  cierto, prioridad de que sea segura y no hackeable". Se propusieron TRES
  entregas y el usuario aprobó **«Ese orden»**:
  1. **v0.1.349 — HECHA**: reglas por servicio, varias duraciones, cupos
     grupales, topes por día/semana/mes y por cliente, festivos por país,
     vacaciones, asesores con foto y cargo, reparto por turno/carga/prioridad.
  2. **v0.1.350 — HECHA**: el calendario PROPIO de cada asesor (Ajustes →
     Cuenta → Mi calendario: conecta su Google Calendar u Outlook y elige en
     cuáles mira lo ocupado y en cuál crea las citas), enlace de **Meet o
     Teams** generado solo en cada cita (o un enlace fijo, en persona, por
     teléfono), y la **vuelta** (mover o borrar el evento en su calendario
     mueve o cancela la cita, revisado cada 3 minutos).
     **Para el operador**: en la pantalla de consentimiento de Google hay que
     sumar el permiso `calendar.calendarlist.readonly` (la guía de Plataforma
     → Integraciones ya lo lista con su justificación); sin él, «Mi
     calendario» de Google conecta pero no puede listar los calendarios (usa
     el principal). Microsoft no necesita nada nuevo.
  3. **Partida en dos**: **v0.1.353 — HECHA**: **aprobación** de citas
     configurable (todas o sólo la primera de cada cliente, regla por servicio,
     quién aprueba, plazo y qué pasa si nadie decide, panel en la ficha) y
     **seguridad reforzada** (código por correo, correos temporales
     bloqueados, frenos por correo, enlaces versionados: el del correo
     anterior ya no hace cambios) y **v0.1.354 — HECHA**: la página pública
     de la agenda con el motor de temas de los formularios (ADR-S94:
     plantillas, «Mis temas», colores, tipografía, portada, logo, mostrar u
     ocultar partes, distribución del calendario y los horarios, semana desde
     el domingo). **Con esto las tres entregas de la agenda quedan
     completas.** Siguiente: formularios entregas 2 (preguntas y lógica) y 3
     (medir, insertar, cobrar).
  Quedan fuera salvo que el usuario lo pida: cobrar al agendar y formularios de
  enrutamiento.
  **Nota de desarrollo**: el tenant 1 del entorno de dev está en plan `trial`
  con más de 500 registros; para las pruebas se subió a `enterprise` y se
  restauró al terminar.
- 2026-11-03 — **Conectar Outlook y Teams → v0.1.348** (addendum ADR-S22). El
  usuario estaba registrando la app de Microsoft y dijo: "la guía no está muy
  clara… no sé de dónde sacar los valores de abajo (Client ID y Client
  Secret)". Se le explicó paso a paso: el Client ID es el «Id. de aplicación
  (cliente)» en «Información general», y el secreto es la columna «Valor» (no
  el «Id. de secreto») de «Certificados y secretos». Después pidió dos cosas:
  1. **La indicación debajo de cada campo.** Hecho, con aviso si lo pegado
     tiene otra forma.
  2. **Cómo conectar el calendario de Outlook y Microsoft Teams**, porque
     creía que la integración era sólo de correo. El calendario de Outlook
     YA venía en la misma conexión de Outlook (acción «Crear evento en
     Outlook» y la agenda de citas). Teams no existía y se hizo:
     - mensajes a un canal (con «Elegir canal»);
     - mensaje directo a una persona;
     - mensaje a un chat de grupo;
     - «Agregar reunión de Teams» en los eventos de Outlook (y Meet en los de
       Google).

  **Pendiente del usuario**:
  - Terminar de cargar Client ID y Client Secret en Plataforma → Integraciones.
  - Para Teams, sumar en Entra los 5 permisos delegados: Team.ReadBasic.All,
    Channel.ReadBasic.All, ChannelMessage.Send, Chat.Create y
    ChatMessage.Send. No piden consentimiento del administrador.
  - Conectar Teams con una cuenta de trabajo de Microsoft 365.
- 2026-11-03 — **Barra de abajo personalizable → v0.1.347** (ADR-S93). Pedido
  del usuario: "permite que el menú de celular o de PWA sea personalizable,
  definir cuántos botones va a tener y qué botones o secciones; a algunos
  usuarios no les será importante Mi trabajo y les importará más los
  dashboards". Cada persona elige de 3 a 6 botones (con «Más», que va siempre
  al final) y cuáles: secciones, acciones (Buscar, Escanear, Asistente) o una
  lista o un tablero puntual. Se guarda en su cuenta por empresa, el admin
  puede dejar una barra del equipo y «Más» muestra lo que no está en la barra.
  Editor en **Más → Barra de abajo** y en **Ajustes → Cuenta → Apariencia**.
  **Pendiente del usuario**: probarlo en el teléfono tras la actualización.
- 2026-11-02 — **Franja blanca abajo en modo oscuro → v0.1.346** (addendum
  ADR-S79). Reporte del usuario con captura tras v0.1.345: "en el modo oscuro
  quedó una barra blanca abajo en la app debajo del menú". Era la barra de
  navegación de Android: Chrome la pinta con el `theme_color` del manifiesto en
  los dos modos (verificado en Chromium), y el neutro era #ffffff. Ahora el
  manifiesto no lleva `theme_color` salvo que la empresa elija un color, y la
  barra sigue el modo del teléfono. **Pendiente del usuario**: la app instalada
  se actualiza sola en uno o dos días; para verlo ya, quitarla y volver a
  instalarla.
- 2026-11-02 — **Apertura de la app y estudio del ícono → v0.1.345** (addendum
  ADR-S91). Reporte del usuario: el color de fondo de la primera pantalla no se
  aplicaba ("queda en un cuadrado, con fondo blanco o negro"), los ajustes eran
  confusos ("no sé si se seleccionó un color, un degradado o una imagen, se
  mezclan secciones") y con el celular en modo oscuro veía negro en vez del
  color de la vista previa. Diagnóstico: su servidor ya mandaba `#00a7cd` en los
  dos modos. **En modo oscuro Android usa su propio fondo para abrir la app
  instalada y no se puede cambiar desde la web** (verificado en el código de
  Chromium). Se rehízo el estudio en tres pasos, con la vista previa fiel del
  modo oscuro. **Pendiente del usuario**: probar con el teléfono en modo claro.
  Si en claro tampoco sale el color, la app instalada no tomó el cambio y hay
  que quitarla y volver a instalarla.
- 2026-11-02 — **QR de los registros → v0.1.344** (ADR-S92). Pregunta del
  usuario: "lo de los códigos qr, ¿cómo funciona? no entiendo qué hacen, solo
  pusiste un icono que escanea qr pero ni idea cómo usarlo o su utilidad". Le
  expliqué el escáner (busca por el campo «Código» de la lista, escaneo
  continuo, crear con el código puesto) y reconocí el hueco: la app no generaba
  códigos y no lo explicaba. Le propuse tres mejoras y respondió **"sí, hazlas
  las tres"**:
  1. QR por registro y etiquetas en PDF.
  2. El QR en correos, WhatsApp y PDF.
  3. Una explicación del escáner la primera vez.

  **Hecho**: las tres. **Decisión mía, avisada**: el QR guarda por defecto el
  ENLACE a la ficha (sirve en cualquier lista sin configurar nada). El código
  del campo es opcional para quien ya tiene SKU o serial. **Queda abierto**:
  que lo pruebe con etiquetas reales. Si usa otra marca de etiquetas que no
  coincide con los formatos de carta, A4 o rollo, se agrega su medida.
- 2026-11-02 — **Ícono de la app y pantalla de apertura → v0.1.343**
  (ADR-S91). Pedido del usuario: "la primera pantalla de la PWA, el fondo con
  sólo el logo y un círculo alrededor, se ve feo; el fondo del ícono de la app
  instalada tampoco me gusta; necesito que se vea bonito y premium". Diagnóstico
  (miré lo que sirve su servidor): su logo es un emblema redondo (degradado
  azul-cian con una montaña blanca) y la app lo reducía al 60 % sobre blanco →
  plato blanco con un círculo más pequeño adentro. **Hecho**: «estudio del
  ícono» en Plataforma → Marca; la app sugiere sola un ícono de app (fondo con
  los colores del logo de borde a borde + sólo la marca blanca), vistas previas
  en vivo (inicio en círculo y cuadrado, iPhone, apertura clara y oscura,
  computador y pestaña), y la apertura de Android elegible: sobre el fondo de
  la app (default, barras neutras) o con el color del ícono a pantalla
  completa (avisa que en algunos teléfonos la barra de abajo toma ese color).
  **Para el usuario**: actualizar, entrar a Plataforma → Marca, tocar «Ver el
  ícono sugerido» (o subir de nuevo el ícono), guardar, y quitar y volver a
  instalar la app del teléfono. **Queda abierto**: que lo vea en su teléfono y
  diga si prefiere la apertura con el color del ícono; la primera pantalla la
  sigue dibujando Android (no se puede quitar).
- 2026-11-02 — **Navegación → v0.1.342** (ADR-S90). Pedido del usuario:
  "revisa la navegación y los menús… en celular el menú aparece como un
  desplegable o puede ser confuso… en la PWA debería tener un menú fijo o
  flotante como las apps… que sea súper fácil para casi cualquier usuario".
  Diagnóstico que le di: en el teléfono todo estaba detrás de una hamburguesa
  que abría el menú del escritorio como cajón; Ajustes y Plataforma usaban un
  desplegable nativo; la barra de arriba tenía seis botones; las listas
  ocupaban media pantalla cada una; Ajustes era una lista plana de 15
  secciones. **Hecho**: barra de pestañas abajo (Listas · Mi trabajo · Buscar ·
  Avisos · Más), «Más» con todo lo demás, avisos a pantalla completa, Ajustes y
  Plataforma con índice táctil y «‹ Volver», agrupados por tema (también en el
  escritorio), listas en filas con Recientes y Favoritos arriba, alto real en
  iPhone. **Decisión mía, avisada**: «Más» dice «Tableros» como el riel (la
  página sigue titulada «Dashboards»). **Queda abierto**: nada; sugerencia
  para más adelante si el usuario la pide: unificar «Dashboards»/«Tableros» en
  toda la app.
- 2026-10-31 — **Sugerencias por lista → v0.1.341** (ADR-S89). Pedido del
  usuario: recomendaciones de automatizaciones, tableros, etc. basadas en la lista
  concreta (las de hoy eran genéricas), sin un motor que gaste tokens todo el
  tiempo, útiles para listas con datos y recién creadas, y que se puedan apagar.
  Le propuse dos capas (reglas gratis + IA sólo al tocar el botón) y respondió
  **"5 por mes, solo admin y gerente, las dos juntas"**. **Decisiones**: cupo de IA
  para esto aparte del asistente (`list_suggest_ai_monthly`, default **5 por
  empresa y mes**, se cambia en Plataforma → Asistente IA; con clave propia, sin
  límite; si falla, no se descuenta); lo ven **sólo administradores y gerentes**;
  la IA ve estructura y números, **nunca** textos de registros, correos,
  teléfonos ni personas; sólo propone vistas, tableros, campos y
  automatizaciones internas (nada que llame afuera); si la lista no cambió,
  volver a analizar espera 30 días; nada se crea solo. Apagado: por persona
  (aviso de la cabecera) y por empresa (con IA / sólo reglas / apagadas, sólo el
  admin). Sin migración (Redis + `settings`). **Pregunta del usuario después**:
  "si la IA no lee los registros, ¿cómo entiende de qué trata la lista?" — le
  expliqué qué viaja (nombres de campos, opciones con conteos, números, fechas
  vencidas, vinculadas, lo que ya existe, el propósito) y lo que no ve (el texto
  libre), y ofrecí una casilla opcional de ejemplos enmascarados → **"sí,
  agrega la casilla de ejemplos de texto"**: entró en la misma versión
  (apagada por defecto). **Queda abierto**: nada.
- 2026-10-31 — **Duplicar en un clic → v0.1.340**. Reporte del usuario: "si un
  registro no tiene subtareas igual pregunta si quiero duplicar subtareas, al
  final sale «registro duplicado» y tengo que hacer clic para aceptar… son 3
  clics; sólo debería decir si falló y cuál es el error, y si todo está correcto
  mostrar que se duplicó y cerrarse solo". Hecho: sin diálogo en el menú de la
  fila ni en la barra de selección; aviso que se cierra solo con «Deshacer»; en
  rojo con el motivo si falla. **Decisión**: la barra copia con subtareas (lo
  dice el aviso); el menú de la fila, si el registro tiene subtareas, ofrece
  «con» y «sin» como dos opciones de un clic. **Regla para el futuro** (pedido
  implícito): acciones rápidas y reversibles → sin confirmación ni diálogo de
  resultado; aviso que se cierra solo + «Deshacer», y el error con su motivo.
- 2026-10-31 — **Crear una lista desde un archivo → v0.1.339** (ADR-S88). Pedido
  del usuario: "que al subir un Excel la IA decida el tipo de cada campo, mapee
  las columnas sola, pregunte qué columnas descartar y al final recomiende el
  tablero, las automatizaciones o los ajustes, para aprobarlos". Le propuse el
  diseño (reglas primero sobre todo el archivo, IA opcional con resumen
  protegido, consentimiento en línea, cupo propio, varias hojas → listas
  vinculadas, limpieza de datos, recomendaciones que se aprueban) y respondió
  "sí, hazlo con las dos entregas juntas". **Decisiones**: la IA nunca ve correos,
  teléfonos, documentos ni nombres (sí las categorías); cupo de IA para esto
  aparte del asistente (`import_ai_monthly`, default **3 por empresa y mes**, se
  cambia en Plataforma → Asistente IA; con clave propia, sin límite); nada de lo
  recomendado se crea solo. **Queda abierto**: la oferta de guardar la skill
  «landing-kit» dentro del repo (`.claude/skills/`) sigue sin respuesta.
- 2026-10-30 — **Skill «landing-kit» para otros proyectos** (pedido del usuario:
  "créame una skill para descargar, para usarla en otros proyectos, de lo que hiciste
  para pasarme todo lo de la landing… imágenes, videos, motion graphics y textos muy
  completos"). Hecha y entregada como `landing-kit.zip` (sin release, fuera del repo):
  `SKILL.md` con el procedimiento en 10 fases y 8 reglas que no se negocian;
  `references/` (descubrimiento, competencia, SEO, datos de ejemplo, capturas, motion,
  textos, prompt de diseño, empaquetado); scripts **generalizados y probados**:
  - `shoot.mjs`: capturas en escritorio, oscuro y celular desde un JSON, con login por
    configuración y `${ENV:…}` para la contraseña.
  - `record_clips.mjs`: clips con cursor por screencast de CDP.
  - `record_animation.mjs`: motion graphics cuadro a cuadro con el reloj de WAAPI, en
    loop exacto.
  - `fetch_pages.mjs` + `page_audit.py`: la competencia.
  - `autocomplete.py`: el autocompletado de Google por país.
  - `brand_colors.py`, `contact_sheet.sh`, `compress_media.sh` (WebP, AVIF, videos
    livianos y OG).
  - `check_kit.py`: archivos citados, marcadores, conteo de title y meta, y voseo.

  Además trae `templates/` (configuración, tomas, escenas, una escena de motion en
  HTML/CSS y esqueletos de los 7 documentos) y `ejemplo/` (los documentos del kit de
  Imagina Base + muestras de capturas y de una animación). Si pide cambios en otra
  sesión, el scratchpad ya no existe: pedirle el zip o rehacerla con esta descripción.
- 2026-10-30 — **Prueba configurable y sin plan gratis → v0.1.338** (ADR-S87).
  Pedido del usuario: "permíteme ajustar el trial: qué se le permite, cuántos
  usuarios… limitarlo, ej. 15 días, y después se le deshabilita todo hasta que
  contrate; los que no renuevan, tras unos días de gracia, pasan al plan trial.
  No quiero cuentas free: con pocos clientes, muchos usuarios gratis me harían
  cambiar de servidor sin que paguen". **Valores por defecto** (todo editable en
  Plataforma → Planes → «Prueba y vencimientos»): 15 días de prueba, al terminar
  **la cuenta se pausa** (sólo elegir plan, pagar y descargar datos), 5 días de
  gracia, y pasada la gracia **pasa al plan de prueba con 0 días** (pausada al
  instante). Lo que incluye la prueba (usuarios, registros, módulos) se edita en
  el plan **«Trial»**. **Ojo, decisión pendiente del usuario**: las empresas que
  YA estaban en prueba siguen SIN fecha de fin — la tarjeta las cuenta y ofrece
  «Darles 15 días desde hoy» (nunca toca la del superadmin); no se aplicó solo
  para no pausar a nadie por sorpresa. **Quedó fuera**: el white-label (marca de
  la empresa) como módulo vendible (se lee en ~14 lugares: pasada aparte si lo
  pide) y la configuración del portal guardada por el PATCH genérico de la lista.
  **Ideas para sugerir**: borrar automáticamente (tras N días y con aviso) las
  pruebas abandonadas que nunca pagaron, para no acumular datos en el servidor;
  y un aviso al operador cuando una prueba termina sin pagar (para hacer
  seguimiento comercial). Sin novedad en el catálogo: es una función del
  operador (las empresas ven los avisos de días y la pantalla de pausa).
- 2026-10-29 — **Kit de landing actualizado con SMS y WordPress** (pedido del
  usuario: "actualiza la información… y las capturas para hacer la landing con lo
  de sms y wordpress; no sé si tengas algo más para añadir"). Hecho sin release
  (sólo `docs/landing/`): bloques 12-A (WordPress) y 12-B (SMS), pestaña 7
  «Tu sitio WordPress», marquee, comparativa, 7.ª tarjeta de Latam (Ley 2300),
  FAQ 16-20, grupos F (WordPress/SEO) y G (SMS) de palabras clave sacados del
  autocompletado real (CO y MX: la Ley 2300 se busca como **«ley dejen de
  fregar»**; «wordpress bulk edit» se busca en inglés), 7 páginas nuevas (16-22,
  con dos herramientas gratis: contador de SMS y revisor de título/descripción),
  2 ideas de motion, sección «Ideas para sumar a la landing» en el LEEME.
  Capturas nuevas (fuera del repo, en el .zip): 15 de escritorio (28-41 + 30b),
  3 oscuro, 3 celular, 14-integraciones rehecha, y 2 clips (`sms-desde-la-ficha`,
  `wordpress-editar-palabra-clave`). **Cómo se armó la demo** (por si hay que
  repetirla): WordPress real en el puerto 8092 + **también en el 80** con
  `127.0.0.1 distribuidoraandina.co` en `/etc/hosts` (la conexión 12 de la
  empresa 22 apunta a `http://distribuidoraandina.co`); contenido Andina
  (blog, páginas, CPT «Recetas» con ACF y «Calorías» como campo nuevo para el
  aviso de novedades), Rank Math, el complemento instalado desde el zip de la
  app; SMS con `scripts/dev/fake-sms.mjs 4897` y el API arrancado con
  `SMS_*_API_URL` apuntando al doble (conexiones 13 Onurix y 14 Twilio). Los
  scripts quedaron en el scratchpad de la sesión (se pierden con el contenedor).
  **Detalle encontrado (para una versión del complemento):** la página
  Herramientas → Imagina Base dice «2 enviados · **1 pendientes**» — el texto no
  hace plural/singular (`class-ibc-hooks.php`, «%3$d pendientes»). **Ojo en la
  landing:** no prometer «actualizaciones firmadas» del complemento mientras no
  esté el secreto `RELEASE_SIGNING_KEY` en GitHub.
- 2026-10-29 — **RESUELTO** (el usuario: "listo, ya me liberó mucho espacio. sí,
  hazlo en la próxima versión para que no vuelva a pasar") → **v0.1.337**
  (ADR-S86). Detalle del diagnóstico abajo. Queda del lado del usuario, OPCIONAL:
  recrear el contenedor de Postgres una vez (runbook-disk §4) para tener el
  `entrypoint` y el comando comprimido; sin eso la app repara el permiso,
  comprime el archivo cada 15 min y avisa si algo se traba.
- 2026-10-29 — **Servidor de producción sin espacio: no instala v0.1.336**
  (captura de Plataforma → Disco): 927 MB libres de 57,7 GB (el actualizador
  pide 1 GB). Lo que la app mide de sí misma es ~0,8 GB (versiones 755 MB,
  copias 16 MB, archivos 2 MB); los **56,1 GB** están en «Base de datos,
  sistema y otros» = todo lo demás del disco, que el API (usuario `deploy`) no
  puede medir. Sospecha principal: **WAL de Postgres** en los volúmenes Docker.
  OJO con el `archive_command`: `test ! -f /wal_archive/%f && cp …` — si un
  `cp` quedó a medias (disco lleno), ese archivo existe y el archivado falla
  para siempre → Postgres guarda TODO en `pg_wal` (~4,5 GB/día con
  `archive_timeout=300`) y la poda (`find -mmin +4320`) nunca corre. Si es eso,
  con 927 MB Postgres se cae en horas. **Diagnóstico confirmado** (salida del
  usuario): `/var/lib/docker/volumes` 46 GB, pgdata **45,8 GB**,
  `/wal_archive` **vacío (4 KB)**, `pg_stat_archiver`: archived_count **0**,
  failed_count **86.256** (≈20 días: desde que se recreó el contenedor el
  2026-10-09), last_failed_wal `…0A`. **Causa raíz** (reproducida aquí con el
  `docker-compose.prod.yml` tal cual): el volumen nombrado `walarchive` se
  monta en `/wal_archive`, que no existe en la imagen, y Docker lo crea
  **root:root 755** → Postgres (uid 70) recibe `cp: can't create …: Permission
  denied` y NUNCA archivó nada; todo el WAL quedó en `pg_wal`. Afecta a toda
  instalación con ese compose (también `install.sh`). Pruebas: (1) dar permiso
  primero dispara el backlog a ~700 MB por segundo en el archivo (disco lleno);
  (2) un symlink a /dev/null no sirve (el `cp` de busybox dice «File exists»);
  (3) **lo que sí**: como usuario postgres renombrar `archive_status/*.ready` →
  `.done` + `CHECKPOINT` → pg_wal baja a ~1 GB (max_wal_size) sin copiar nada,
  y DESPUÉS `chown postgres:postgres /wal_archive` → lo nuevo se archiva bien.
  Se le pasaron esos 3 pasos + comprobación; **esperando que confirme** el
  espacio libre y que instale v0.1.336. A su ritmo (~2,3 GB/día de WAL) el
  archivo con poda a 3 días quedará en ~7 GB. **Para el próximo release**
  (propuesto, sin aprobar): compose con entrypoint que haga `mkdir -p
  /wal_archive && chown postgres` antes de arrancar; segmentos comprimidos con
  gzip en el `archive_command` (un segmento forzado por `archive_timeout` es
  casi todo ceros: 16 MB → KB) con `pitr-restore.sh` que los descomprima;
  tarjeta Disco que mida base/`pg_wal`/archivo vía SQL (la conexión base es
  superusuario: `pg_ls_waldir()`, `pg_stat_archiver`, `pg_database_size`) y
  abra un **Problema** (ADR-S44) si el archivado falla; y que «Liberar
  espacio» marque los pendientes y haga el checkpoint por SQL (`COPY … TO
  PROGRAM` corre como postgres dentro del contenedor). El `chown` necesita
  root: por `docker exec` sólo si el usuario del API está en el grupo docker.
- 2026-10-29 — **Pregunta del usuario sobre el sitio conectado** (después de
  v0.1.335): (a) si el cliente crea en WordPress un campo personalizado o un
  tipo de contenido nuevo, ¿cómo se suma a la app? → YA existe: «Traer otra
  columna» y «Traer otro tipo de contenido» en la página del sitio consultan el
  sitio EN VIVO al abrirse (caché de 1 min en el navegador; el complemento
  refresca su lista de meta suelta cada 15 min). Límites dichos: un tipo de
  contenido sin `show_in_rest` no aparece; sin el complemento, un campo sólo se
  ve si la API lo expone y si alguna de las 20 entradas más recientes lo tiene;
  no hay aviso de «hay cosas nuevas». (b) **Pedido**: lo que se borró del todo
  en el sitio o en la tienda (p. ej. una colección de prendas que no vuelve)
  queda en la app marcado «Papelera» para siempre, ocupando registros del plan y
  estorbando, y en una lista espejo no se puede borrar (403 `store_managed`).
  **HECHO en v0.1.336** (el usuario aprobó: «Sí, hazlo así, con el aviso de
  novedades también»). Lo que se le había recomendado: permitir quitar de la app los registros
  que la fuente YA tiene borrados (uno, varios o «Quitar los N borrados» desde el
  aviso de la lista → van a la papelera de la app 30 días y dejan de contar para
  el plan), un ajuste por sincronización «cuando algo se borra allá: conservarlo
  marcado / quitarlo de la app solo», y que si vuelve a aparecer en la fuente
  (se restauró en WordPress) reaparezca. Los que siguen vivos en la fuente no se
  pueden quitar (volverían). Sumar de paso un aviso «hay columnas o tipos nuevos
  en tu sitio» en la página del sitio.
- 2026-10-29 — **El usuario preguntó si el complemento de WordPress tenía
  pruebas de seguridad y rendimiento** («no quiero que lo ponga lento, que
  choque con otros plugins ni que sea una puerta de hackeo»). Se le contestó con
  honestidad que no se habían hecho a fondo y se hizo la auditoría completa →
  **v0.1.335** (complemento 1.1.0, addendum de ADR-S84): cero consultas en las
  páginas públicas, avisos sólo de las columnas que se traen, índice de «dónde
  se usa» en segundo plano, permisos campo por campo, Editor sin poder desviar
  avisos, origen de actualizaciones como datos y **actualizaciones firmadas**.
  **Para el usuario**: (1) **configurar el secreto `RELEASE_SIGNING_KEY` en
  GitHub** (pasos en `docs/runbook-updates.md`): hasta entonces el complemento
  sale SIN firma y las actualizaciones sólo verifican que la versión sea más
  nueva —el release de v0.1.334 también salió sin `.sig`, o sea que tampoco se
  firma el bundle de la app—. La primera versión firmada que reciba un sitio se
  acepta sin verificar (no tiene contra qué comparar) y desde ahí se exigen
  firmas; (2) recomendar a cada cliente conectar un usuario **Editor creado
  sólo para la app**; (3) con **Wordfence** hay que dejar activas las
  contraseñas de aplicación (la app da los pasos). Sin probar en real: JetEngine
  (comercial) y multisitio (sólo revisión de código). Entorno de la prueba:
  `sh scripts/dev/wordpress-up.sh 8091 up` (sitio de carga) + PHP 7.4 en Docker.
- SMS (v0.1.332): verificado sólo contra dobles. Con la primera cuenta real de
  cada proveedor, revisar los SUPUESTOS de ADR-S82 (BulkGate sin `country`,
  LabsMobile `long`/`credits`/valores de `status`, Infobip saldo, Onurix `id` y
  estados). La URL de avisos de BulkGate hay que pegarla en su portal.
- 2026-10-29 — **Dos integraciones nuevas pedidas por el usuario: SMS y
  WordPress.** (1) SMS con proveedores económicos + Twilio (lo usan muchas
  plataformas) + BulkGate. (2) Conectar sitios WordPress «como WooCommerce»:
  traer páginas, entradas, CPT, categorías y meta/ACF, y editar campos elegidos
  —sobre todo el SEO de Rank Math—, SIN traer el contenido completo, y pudiendo
  traer sólo un CPT con ciertos campos. Se le mandó una propuesta (SMS: catálogo
  por clave + acción «Enviar SMS» + contador de segmentos/tildes + estado de
  entrega + horario de la Ley 2300; WordPress: conexión de un clic con
  «Autorizar aplicación» del propio WordPress, asistente que elige tipo de
  contenido y columnas, el motor de sincronización de la tienda generalizado, y
  un complemento propio porque Rank Math no expone sus campos por REST). **Respuesta del
  usuario**: «hazlo todo como recomiendas» salvo **crear páginas o entradas
  desde la app** (lo nuevo se crea en WordPress; se mira si un cliente lo pide).
  Plan: v0.1.332 SMS (publicada), v0.1.333 WordPress sin complemento
  (publicada), v0.1.334 el complemento «Imagina Base Connector» (publicada). **Pedido
  completo.** Pendientes: publicar el zip del complemento como asset de GitHub
  desde una versión posterior (los servidores anteriores a v0.1.334 eligen «el
  primer .zip»), JetEngine sin prueba real, «dónde se usa» no ve Elementor/Divi,
  y probar en un hosting real con plugins de seguridad (Wordfence) y multisitio.
  Para probar contra un WordPress real: `sh scripts/dev/wordpress-up.sh 8090 up`. El vencimiento de la
  prueba de 15 días quedó **para después** (lo dijo el usuario).
- 2026-10-29 — **Landing para SEO** (ADR-S81). Decidido con el usuario: NO un
  home dentro de la app (SPA, white-label, releases) ni imaginawp.com; un sitio
  propio en WordPress en **`imagina.cloud/base`** (imagina.cloud = marca paraguas
  de sus apps; la raíz presenta la marca y enlaza a /base). v0.1.331 deja la app
  lista. **Para el usuario**: actualizar; en Plataforma → Marca poner «Sitio del
  producto» = `https://imagina.cloud/base`; en el sitio, el botón de registro a
  `https://base.imagina.cloud/registro?utm_source=sitio&utm_campaign=<página>`;
  revisar `PUBLIC_BASE_DOMAIN` del `.env` (si es la raíz con un comodín
  `*.imagina.cloud`, podría chocar).
  **Hecho (mismo día, a pedido del usuario): kit de landing para Claude Design.**
  El usuario lo pasa a Claude Design para diseñar la landing. Los textos viven en
  el repo en **`docs/landing/`** (prompt para pegar + 7 de seguimiento, textos
  sección por sección con 13 preguntas frecuentes, SEO con palabras clave /
  título / meta / JSON-LD / arquitectura y primeras 15 páginas, motion con 15
  ideas, estudio de 14 competidores, índice de capturas). Las capturas (27
  escritorio + 6 oscuro + 8 celular), las 18 animaciones de Aprende grabadas
  cuadro por cuadro y 8 clips de la app en uso NO están en el repo (pesan
  ~37 MB): se armaron con la empresa de ejemplo «Distribuidora Andina» (tenant
  de desarrollo, laura@andina.test) y se le entregaron en un .zip + una página
  de revisión (artifact privado). **Decisiones del usuario (mismo día), ya en los
  textos**: prueba gratis de **15 días** sin tarjeta; precios Starter $59.000 /
  Pro $199.000 COP al mes por empresa (los va a cambiar él); **asistente IA y
  soporte en español SOLO en los planes de pago**; el importador de Excel (casi
  automático) es el camino principal de «Cómo empiezas»; imagina.cloud es un
  WordPress recién instalado **cerrado a los buscadores a propósito** (sin
  contenido; el 403 que se vio era eso, no un riesgo) — checklist del día de
  lanzamiento en `docs/landing/03-SEO.md` §6; WordPress está en la raíz, así que
  /base/ es una página madre del mismo sitio. Quedan [CONFIRMAR]: medios de pago
  activos y redes sociales. **Ojo, dos cosas de la APP que no coinciden con lo
  decidido** (avisadas al usuario, esperan su respuesta): (1) **la app no hace
  vencer la prueba a los 15 días** — `isEffectivelyReadOnly` sólo mira
  status/archived_at/subscription_ends_at/paid_until y el alta no fija ninguno;
  propuesta: días de prueba configurables por plan (default 15), avisos antes de
  vencer y solo-lectura + export al vencer (ADR-S09) hasta pagar; (2) la semilla
  del plan Trial trae 20 pedidos de IA/mes: para «IA sólo en pago» hay que
  ponerlo en 0 en Plataforma → Planes, y entonces «Cuéntanos de tu negocio» de
  la bienvenida queda deshabilitada durante la prueba (plantillas y Excel
  siguen). Ideas
  que salieron del estudio y quedan para cuando las pida: que `/registro`
  acepte `?plantilla=crm` (la página de cada plantilla abre la app con esa
  plantilla), publicar el manual «Aprende» y las 39 ideas como páginas del
  sitio, e insignia «Hecho con Imagina Base» en formularios/agendas públicas
  de planes sin marca blanca.
- 2026-10-28 — **Un cliente con la sincronización SQL que falla y se arregla
  sola** («Failed to connect to sqlserver-erpbinapps.database.windows.net:1433
  in 15000ms», 3 veces en 3 días, cada una resuelta sola en la corrida
  siguiente). Ese texto es el timeout del driver: la base NO contestó nada en
  15 s — no es un error de la consulta ni de la app. Probable: Azure SQL en
  pausa (serverless) o saturada, o un corte de red. v0.1.330 reintenta, espera
  30 s y explica en qué paso se cortó. **Para el usuario**: actualizar; si
  vuelve a pasar, el mensaje dirá si el puerto abría (→ base) o no (→ red).
- 2026-10-27 — **No le gusta cómo abre la app instalada** (logo en el centro
  dentro de un círculo de color). Se le mostraron maquetas (hoy / A logo limpio
  sin salto / B la app se arma) y eligió **B**. v0.1.329: la primera pantalla
  es de Android (ícono en círculo, no se puede quitar) → el ícono pasa a tener
  el fondo de la app (sin disco); la segunda pasa a ser el esqueleto de la app.
  **Para el usuario**: actualizar; en Plataforma → Marca tocar «Actualizar
  ícono»; quitar y volver a instalar la app del teléfono. Queda verificar en su
  teléfono.
- 2026-10-27 — **Barra de abajo blanca en modo oscuro + ícono raro en la app
  instalada** (reporte del usuario con capturas tras v0.1.327). La barra de
  Android sale del `background_color` del manifiesto (no de la meta): v0.1.328
  la hace seguir el tema del dispositivo. El ícono: el usuario subió el logo
  pero no el ícono, así que salía el genérico; v0.1.328 usa un logo cuadrado
  como ícono. **Para el usuario**: actualizar, en Plataforma → Marca tocar
  «Usar el logo como ícono» (o subir de nuevo el logo original, mejor calidad)
  y guardar; en el teléfono quitar la app y volver a instalarla. Queda
  verificar en su teléfono.
- 2026-10-27 — **Barra de abajo con el color de marca + logo inventado + login
  y arranque feos** (reporte del usuario tras v0.1.326). La barra: el servidor
  ya entrega todo neutro (verificado en base.imagina.cloud); el teléfono guarda
  los colores de cuando se instaló la app → quitarla y volver a instalarla (o
  esperar a que Android la actualice). El logo: era un ícono de fábrica (una
  chispa) — se quitó; ahora el operador sube **su** logo e ícono en
  **Plataforma → Marca** (v0.1.327). Pendiente: que el usuario suba su logo y,
  si quiere, nos pase el archivo para dejarlo como el de fábrica; ícono propio
  de la app instalada por empresa (en su dominio) queda para otra versión.
- 2026-10-27 — **PWA: barras del teléfono y ofrecer instalación** (pedido del
  usuario: "toma los colores de la marca arriba y abajo y se ve muy raro…
  deberían poderse ajustar, por defecto blancos o negros… y la primera vez en
  un dispositivo debería ofrecer la instalación"). Hecho en v0.1.326: neutras
  por defecto, ajuste en Ajustes → Marca, ofrecimiento automático. Queda
  verificar en un teléfono real (el navegador sin interfaz del entorno simula
  el aviso de instalación).
- 2026-10-27 — **«La ayuda es muy básica y poco ilustrativa»** (feedback del
  usuario sobre la fase 7: "esos tours no me gustaron… en ClickUp las novedades
  traen imágenes o una pequeña animación… lo que hiciste es muy básico, muy
  poco ilustrativo, muy corto"). Eligió **las dos cosas** (animaciones +
  capturas reales que se regeneran solas) y **la ayuda completa primero**.
  Plan en cuatro versiones: **v0.1.322** centro de aprendizaje (HECHA);
  **v0.1.323** galería de ideas y recetas que se activan con un clic (HECHA);
  **v0.1.324** recorridos rediseñados (visuales e interactivos) (HECHA); **v0.1.325**
  novedades con imagen o animación (también las ya publicadas, carrusel estilo
  ClickUp) (HECHA — el plan quedó completo). Pendientes menores que salieron al escribir el manual: no hay
  pantalla para cambiar el nombre o el correo propio; el export JSON de una
  lista (`exportList`) no tiene botón; la cuenta de cobro en PDF no muestra el
  nombre del cliente cuando el campo es una relación y el diálogo «Cobrar» toma
  la moneda del registro aunque la cuenta de Mercado Pago sea en COP; la
  carpeta de Google Drive se sigue llamando con el nombre del producto.
- 2026-10-26 — **Fase 7 completa: «hacer la app súper fácil de entender»**
  ("por el momento me interesa el «empezar fácil»… tutoriales, guías
  interactivas, un paso a paso… dándole un tour al usuario y guiando por toda
  la app… que los usuarios sepan de las novedades… y de las funcionalidades
  nuevas que acabo de implementar… tutoriales de acceso rápido"). Del resto de
  la propuesta (automatizaciones completas, duplicados, IA en el día a día,
  calendario en dos sentidos) no eligió nada por ahora: sigue en
  `docs/ideas.md`. Tres entregas en paralelo sobre el contrato común
  `apps/web/app/admin/help/helpBus.ts` (commit `ff47cbe`): (1) **Empezar
  fácil** (F7: «Cuéntanos de tu negocio» con IA + por tipo de negocio + datos
  de ejemplo borrables + «Primeros pasos» que se detectan solos; slot 1,
  `imagina_slot_7a`); (2) **Guías y recorridos** (I7 ampliada: motor de
  recorridos propio, recorrido de bienvenida por rol, recorridos por tarea,
  panel «Ayuda» con 35-50 guías «¿Cómo hago…?», guías en Ctrl+K y Plataforma →
  Ayuda con contacto de soporte, video por guía y guías propias del operador;
  slot 2, `imagina_slot_7b`); (3) **Novedades** (catálogo en código que viaja
  con cada versión + entradas del operador en Plataforma → Novedades, panel,
  destacadas y franja de avisos, I9; migración 0092; slot 3,
  `imagina_slot_7c`). Decisiones tomadas por defecto (se pueden cambiar): el
  armado con IA cuenta como UN pedido de la cuota y lleva consentimiento en
  línea (no activa el asistente de la empresa); los videos los pega el
  operador (YouTube/Vimeo/Loom) porque no se pueden producir aquí; ningún
  texto de ayuda dice «Imagina Base» (white-label). Al integrar: **regla nueva
  del ritual** — cada versión con cambios visibles agrega su novedad al
  catálogo, y las guías/recorridos se mantienen al día (un test detecta anclas
  rotas). Briefs en la carpeta temporal de la sesión (`brief-f7-*-full.md`).
  **Avance**: el contenedor se reinició a mitad de camino; el trabajo estaba en
  disco (se respaldó con commits `wip` en cada worktree) y las tres entregas se
  retomaron. **Empezar fácil publicada en v0.1.318** (sin migración, ADR-S72)
  y **Novedades en v0.1.319** (migración 0092, ADR-S73) y **guías,
  recorridos y centro de ayuda en v0.1.320** (sin migración, ADR-S74). Al
  integrar Novedades se le agregó la novedad de «Primeros pasos» al catálogo, y
  su spec pasó a calcular del catálogo cuántas ve cada rol (contaba a mano y se
  rompía con cada entrada nueva). Al integrar las guías: el ofrecimiento del
  recorrido sube por encima del botón «Primeros pasos» (los dos estaban abajo a
  la derecha y se tapaban) y se verificaron las tres piezas juntas (21/21).
  **Queda fuera** (anotado en `docs/ideas.md` §5): editar el texto de las
  guías del sistema (el operador sólo las oculta o les pone video), recorridos
  dentro del constructor de formularios y del acceso al portal, guías en otros
  idiomas, métricas de qué guías se usan y que el asistente IA consulte las
  guías. **Esperando al usuario**: decidir qué sigue (el banco de ideas tiene
  las opciones que no eligió).
- 2026-10-26 — **Fase 4: sólo la agenda de citas.** De la fase 4 propuesta
  («Hacia afuera»: API pública + n8n/Make/Zapier, firma electrónica,
  facturación DIAN y agenda de citas) el usuario eligió SÓLO la **agenda de
  citas pública estilo Calendly (D5)**: "lo otro puedes ponerlo en un documento
  de ideas para retomar después si surge la necesidad". **Publicada en
  v0.1.313** (migración 0087); con eso la fase 4 queda completa. El resto quedó en **`docs/ideas.md`**, el banco de
  ideas: todo lo no descartado (pospuestos de la fase 4, oleadas 5-6, el resto
  del estudio por área, lo que quedó afuera de cada versión, pendientes
  técnicos, lo no recomendado y lo descartado). **Cuando el usuario pida ideas,
  partir de ahí** (regla 7 de `CLAUDE.md` §6).
- 2026-10-26 — **Fase 5 aprobada sin «De documento a registro»** ("de esta fase
  5 quitaría lo de «De documento a registro» y lo dejaría en ideas, de resto en
  esa fase haría todo"). Entregas: (1) **PWA + notificaciones push + escáner de
  códigos** (H1+H3); (2) **mesa de ayuda por correo + SLA** (D2+E5), con los
  correos entrantes leídos del buzón de la empresa por **IMAP** (lo recomendado:
  sin costo extra; leer Gmail por su API exige un permiso restringido con
  auditoría paga, descartado como camino); (3) **WhatsApp oficial (Meta Cloud
  API)** con plantillas aprobadas y disparador «llega un mensaje», guardando
  sólo el último mensaje, el estado y un resumen opcional (cada empresa conecta
  su propia cuenta de WhatsApp Business). Orden: (1) primero, (2) después y (3)
  al final. Se arranca cuando estén publicadas las tres entregas en curso
  (Equipos, Roles e invitados, Agenda). F3 quedó en `docs/ideas.md`.
  **Avance**: (1) publicada en v0.1.314 (migración 0088). (3) WhatsApp terminó
  antes que (2) y se publicó primero, en **v0.1.315** (migración 0089); la mesa
  de ayuda salió en **v0.1.316** (migración 0090) y con ella la **fase 5 queda
  completa**. Para no romper el orden de
  Drizzle (no aplica una migración con `when` menor que la última aplicada),
  los números se reasignaron al integrar: WhatsApp 0089 (…230), mesa de ayuda
  0090 (…240), agentes de IA 0091 (…250).
- 2026-10-26 — **Fase 6: sólo «Agentes de IA» (E6)** ("por el momento solo me
  interesaría la de Agentes de IA, los otros por el momento ponlos en ideas").
  Un agente con nombre y tarea que corre cuando pasa algo, con herramientas
  limitadas, cada paso en la actividad y aprobación opcional antes de cambiar
  algo (reusa las aprobaciones de la fase 3); tope de consumo de IA por agente.
  Idioma inglés/portugués, modo agencia, importadores y Google Sheets en dos
  sentidos quedaron en `docs/ideas.md` con sus decisiones pendientes. Va
  después de la fase 5. **Publicada en v0.1.317** (migración 0091); con ella
  la **fase 6 queda completa**. Decisiones tomadas por defecto (se pueden
  cambiar): un agente no tiene disparadores propios —trabaja cuando una
  automatización usa «Pedirle a un agente», así sirve con cualquier
  disparador—; el modo por defecto es «propone y una persona aprueba»; corre
  con el acceso vigente de quien lo configuró; el aviso `agent` llega a la
  campana con correo y push apagados.
- 2026-10-26 — **Fase 3 del estudio en marcha («arranca la siguiente fase
  completa de una»).** El usuario no respondió las tres preguntas pendientes,
  así que se tomaron decisiones por defecto (se le informan; se pueden cambiar):
  (1) los **invitados NO ocupan usuario del plan** y tienen su propio tope por
  plan, `max_guests` (trial 5, starter 20, pro 100, enterprise ilimitado,
  editable en Plataforma → Planes); (2) **admin queda fijo**, manager/agent/
  viewer siguen como roles base no editables y un **rol propio se crea
  partiendo de uno base** y hereda de él el ACL por lista y el alcance; (3)
  **aprobadores**: una o varias personas, un rol, un equipo o el campo Persona
  del registro, con «cualquiera» o «todos» por paso y pasos en serie;
  aprobar desde el correo LLEVA A LA APP (nunca con un token suelto).
  Cuatro agentes en paralelo, cada uno en su worktree y su slot:
  **Equipos + roles personalizados + invitados** (C1+C2+C3, slot 1, en dos
  grupos de commits publicables por separado), **Plantillas de registro +
  checklist** (C6+A9, slot 3), **Carga de trabajo** (B2, slot 4) y
  **Aprobaciones** (C5 + disparador/acción/espera, slot 5). Briefs en la carpeta
  temporal de la sesión (`brief-f3-*-full.md`). Al integrar: conectar los
  aprobadores por equipo (si Aprobaciones termina antes que Equipos) y el
  filtro por equipo de la Carga de trabajo. También falta que el usuario
  pruebe lo de las fases 1 y 2.
  **Avance**: Carga de trabajo publicada (v0.1.307); el enchufe para el filtro
  por equipo es el parámetro `users` del bundle y `workload_user_ids` en la
  vista (falta traducir «equipo → ids» cuando entre Equipos). Los otros tres
  agentes siguen. Los avisos de dependencias que encontró el agente se cerraron
  en v0.1.308 (queda planificada la migración a Zod 4, ver «Pendientes
  técnicos»). Aprobaciones publicada (v0.1.309, migración 0083). **Al juntarla
  con Equipos**: en el arranque del módulo de equipos llamar a
  `ApprovalsService.setTeamMembersResolver((tx, tenantId, teamId) => …memberIds)`,
  habilitar «Un equipo» (con su selector) en `ApprovalFlowsPanel` y agregar su
  test; con los roles propios, decidir si el aprobador «rol» los acepta (hoy,
  sólo los base de `APPROVER_ROLES`). Queda fuera de Aprobaciones: verlas en el
  portal del cliente, delegar/escalar por plazo y campos por paso.
  Checklists + plantillas de registro publicadas (v0.1.310, migración 0084).
  Equipos publicada (v0.1.311, migración 0085, ya conectada con Aprobaciones y
  Carga de trabajo) y Roles propios + invitados (v0.1.312, 0086): **fase 3
  completa**. Quedó afuera a propósito: invitados en el portal del cliente
  (mundos separados), roles propios basados en admin (fijo), aprobador «por rol
  propio» con nombre, y kanban/calendario/Gantt para invitados (sólo tabla).
  **Regla nueva para todo código**: capacidades con `can()` y actor con
  `aclOf(req)`; endpoints nuevos cerrados a invitados salvo `@AllowGuest()`
  revisado (hay tests que lo auditan).
- 2026-10-26 — **Hilos abiertos que dejó la fase 3** (no urgentes):
  (a) **eco del realtime**: la ventana de 2,5 s que ignora el eco de una edición
  propia (v0.1.253) también se come el aviso de una automatización que dispara
  esa misma edición (p. ej. completar un checklist pide una aprobación y la
  ficha abierta no la muestra hasta recargar). Es general a cualquier
  `record_updated`; el arreglo es llenar el `origin` que `RtInvalidate` ya tiene
  y nadie usa. (b) «Crear subtarea» del menú de fila (`RecordRowMenu`) abre el
  alta desde un menú y podría perder el foco del título como el bug que se
  corrigió en «Nuevo registro ▾». (c) Checklists en el portal (sólo lectura) y
  mover un ítem a otro checklist desde la interfaz (la API ya lo permite).
- 2026-10-23 — **El usuario aprobó las fases 1 y 2 del estudio «de una»**
  ("ya cuando termines y probemos seguimos con las otras fases"). Se trabajan
  en paralelo en copias aisladas (worktrees), cada una con su instancia de
  desarrollo propia (`scripts/dev/slot.sh <n>`: API 3100+n, app 5180+n, base
  `imagina_slot_<n>`), y se publican de a una, en el orden en que terminan.
  **Tanda 1**: Papelera A2 (slot 1), Campos A3+A4+A6 (slot 2), Datos
  personales I10 (slot 3), Excel G6 (slot 4), Kanban de ventas B5 (slot 5).
  **Tanda 2** (cuando la 1 esté integrada, porque comparten tipos de campo):
  Botón A5 (slot 6), Fórmulas A1 (slot 7), Dependencias + Gantt A8+B1 (slot 8),
  Calendario completo B4 (slot 9). Decisiones dadas al usuario: papelera de
  30 días para todos los planes, restaura quien borró o un admin; el prefijo
  del ID automático se sugiere del nombre de la lista. Al terminar las dos
  fases: el usuario prueba y después se sigue con las fases 3-6.
  **Avance**: Papelera (v0.1.296), Kanban de ventas (v0.1.297) y Datos
  personales (v0.1.298), Excel (v0.1.299) y Campos (v0.1.300) publicados:
  **la tanda 1 está completa**. De la tanda 2 ya salieron Calendario
  (v0.1.301), Dependencias + Gantt (v0.1.302), Botón (v0.1.303) y Fórmulas
  (v0.1.304): **las fases 1 y 2 están completas. Esperando que el usuario
  pruebe para seguir con las fases 3-6.** El contenedor se reinició varias veces durante la tanda 2 y una
  vez se cortó por el límite de uso: el avance de cada agente quedó en commits
  de su rama (`wip-gantt`, `wip-calendario` y las ramas de cada worktree) y se
  retomó. Gantt + dependencias (slot 8)
  arrancó sobre la rama local `integ-base` (lo integrado y todavía no
  publicado). Botón (slot 6) y Fórmulas (slot 7) arrancaron sobre
  `integ-base` con Campos incluido. Los
  documentos de cada entrega toman el siguiente ADR libre (Papelera S52,
  Kanban S53…) y la migración de cada una se renumera a la siguiente libre al
  integrarla.
- 2026-10-22 — **Pedido del usuario: estudio de funcionalidades frente a la
  competencia** (premium y open source: Airtable, ClickUp, Notion, monday,
  SmartSuite, Smartsheet, Fibery, Attio, Kommo, NocoDB, Baserow, Teable,
  Grist, NocoBase, Twenty, Odoo). Entregado en
  `docs/estudio-funcionalidades-2026-10.md`: ~90 opciones con código (A1…J3),
  valor/esfuerzo, paquetes por tipo de negocio y seis oleadas propuestas.
  **Esperando que el usuario elija.** Lo más destacado: fórmulas de verdad
  (A1), papelera (A2), autonumérico + campos de sistema + valores por defecto
  (A3/A4/A6), botón (A5), Gantt + dependencias (B1/A8), calendario completo
  (B4), kanban de ventas (B5), equipos/roles/invitados (C1-C3), aprobaciones
  (C5), plantillas de registro (C6), API pública + n8n/Make (G1/G2), Excel
  (G6), DIAN vía proveedor (G8), firma electrónica (D6), agenda de citas (D5),
  WhatsApp oficial sin guardar el hilo (D3), PWA + push (H1), consentimiento
  Ley 1581 (I10), inglés/portugués (I1) y modo agencia (I3). No recomendados:
  chat interno, pizarras, correo masivo (ADR-S18), apps generadas con código.
- 2026-10-21 — **El usuario respondió «hazlo todo»** a la lista de carencias de
  la auditoría II, y dejó a mi criterio los pendientes de PDF y del cliente de
  Google. Plan: seis entregas trabajadas en paralelo en copias aisladas y
  publicadas en el orden en que terminan — **tabla** (hecha, v0.1.287),
  **automatizaciones** (hecha, v0.1.288: esperar, repetir por vinculados, probar paso a paso,
  respuesta de webhook, programado por registro, duplicar, versiones), **ficha**
  (hecha, v0.1.291: historial por campo con restaurar, reacciones e hilos, vista previa de
  adjuntos, registro de tiempo), **portal y formularios** (hecha, v0.1.289: varias páginas, captcha,
  confirmación por correo, contraseña del portal, pagar desde el portal),
  **tableros** (hecha, v0.1.292: barras apiladas, enlace público, exportar
  widget, envío programado, tabla dinámica) y **PDF** (hecha, v0.1.290: cotización/factura con IVA y descuento, ítems
  editables en la ficha, congelar al emitir). Decisión sobre el cliente de
  Google de las copias: se queda el de código de dispositivo como única vía
  (addendum de ADR-S43). **Las seis entregas están publicadas: el «hazlo todo»
  quedó completo con v0.1.292.** Lo que quedó afuera a propósito, por si se
  pide: que el asistente/MCP publique un tablero o programe envíos, y un enlace
  para que un destinatario externo de un envío programado se dé de baja solo. **Ojo al integrar**: el migrador de drizzle salta una
  migración cuyo `when` sea menor que el de la última aplicada, así que al
  publicar fuera de orden se renumera la migración de cada entrega a la
  siguiente libre.
- 2026-10-21 — **Pedido del usuario: auditoría PROFUNDA de toda la app**
  ("creía que la app ya tenía todo bien pero cada vez hay cosas con errores").
  Hecho en **v0.1.286** (ADR-S45): 8 relevamientos en paralelo + 7 equipos de
  corrección en copias aisladas, integrados y re-verificados con un segundo
  recorrido en el navegador. **Carencias propuestas** (el usuario pidió
  hacerlas todas — ver el hilo de arriba): automatizaciones — paso «esperar N días», bucle sobre
  registros vinculados, prueba paso a paso con un registro, usar la respuesta
  de un webhook en los pasos siguientes, programado «para cada registro que
  cumpla», duplicar con un clic, historial de versiones; portal/formularios —
  formularios de varias páginas, captcha, correo de confirmación de un clic,
  entrar al portal con contraseña, pagar desde el portal; tableros — segunda
  dimensión (barras apiladas), enlace público, exportar widget, envío
  programado por correo, tabla dinámica; ficha — historial por campo con
  restaurar, reacciones e hilos en comentarios, vista previa de adjuntos,
  seguimiento de tiempo; tabla — copiar/pegar celdas y rellenar hacia abajo,
  deshacer una edición, congelar columnas, colores condicionales, agrupar por
  dos campos.
- 2026-10-21 — **Reporte de los clientes: "no se avisa cuando algo falla"**
  (conexiones, APIs, conectores, correos de automatizaciones, cosas que no se
  generan). Confirmado: ninguna falla en segundo plano avisaba a nadie.
  Resuelto en **v0.1.285** (ADR-S44): Problemas con aviso en campana y correo,
  pastilla en la barra, sección en Ajustes y cierre automático. Queda para
  después, si se pide: aviso por un canal externo (Slack/WhatsApp) y push del
  navegador.
- 2026-10-19 — **Pregunta del usuario sobre PDF/facturas**: ¿cómo se agregan
  los ítems, cómo se calcula, IVA y descuentos? Se le explicó: los ítems son
  registros de otra lista vinculados por relación; cálculos por línea con
  campos calculados y totales con filas (suma de columna, %, sumas y restas);
  IVA de una tarifa directo en Totales, tarifas mezcladas con un campo por
  línea; dos límites (los valores NO quedan congelados al regenerar — guardar
  el PDF en un campo Archivo — y NO es factura electrónica DIAN: para eso, un
  sistema habilitado integrado). Se le ofreció: (1) plantilla «Cotización /
  Factura con IVA y descuento» que arme las dos listas, la relación y los
  calculados solos; (2) editar los ítems como tablita en la ficha; (3) «Congelar
  al emitir». **Respondido el 2026-10-21: «hazlo como mejor te parezca» → se
  hacen las tres** (entrega de PDF del plan «hazlo todo»).
- 2026-10-18 — **Pregunta del usuario sobre F12**: «¿hay que crear otro
  cliente de Google para el backup si ya tenemos la integración de Google en
  Ajustes?». Respuesta: sí es OAuth, pero el de las copias usa el tipo «TV y
  dispositivos de entrada limitada» (código de dispositivo) porque tiene que
  funcionar en un servidor RECIÉN instalado, sin dominio ni HTTPS, y la
  integración web exige una URI de redirección registrada. No hace falta otro
  proyecto: es otro cliente en el MISMO proyecto de Google Cloud. Se le
  propuso: en el servidor que ya funciona, conectar el Drive de las copias con
  la app web de Plataforma → Integraciones (un botón «Autorizar», sin cliente
  extra) y dejar el código de dispositivo sólo para restaurar en un servidor
  sin dominio. **Respondido el 2026-10-21 («hazlo como mejor te parezca»):
  se queda el código de dispositivo como única vía** — ver el addendum de
  ADR-S43.
- 2026-10-18 — **Recuperar el servidor desde Google Drive** (ADR-S43, pedido
  del usuario: en un VPS limpio correr unos comandos, conectar el Drive, elegir
  la copia y restaurar). Plan acordado: «Las tres» entregas y «Los dos»
  servidores web (el instalador pregunta Caddy automático o ServerAvatar, que
  sólo imprime lo que hay que pegar). **Las tres hechas (F12 completa)**:
  v0.1.282 copias cifradas al Drive + kit; v0.1.283 instalador de un comando +
  `/recuperar` + `imagina-restore`; v0.1.284 mover una empresa por el Drive.
  Pendiente del lado del usuario: crear el cliente de Google tipo «TV y
  dispositivos de entrada limitada», publicar la app y probar el instalador en
  un VPS real (aquí sólo se probó en un contenedor Debian con Docker/systemd/
  GitHub simulados). En producción el
  operador todavía tiene que crear el cliente de Google tipo «TV y
  dispositivos de entrada limitada» y publicar la app (si no, la conexión
  vence a los 7 días).
- 2026-10-09 — **"disco lleno" en producción = SIN INODOS**: la actualización
  a v0.1.276 falló con `checkdir error: cannot create … No space left on
  device`, pero el usuario mostró el panel de ServerAvatar con **26,66 GB
  libres** (53,8 % usado) → lo que se acabó son los inodos (cantidad de
  archivos; cada versión trae ~36.000). Preguntó si no se podía arreglar
  sólo con una versión nueva: **no**, porque el instalador que corre es el
  de la versión vieja y falla al descomprimir antes de ejecutar nada nuevo
  (y el rollback de finalize.sh restaura el último dump → no sirve como
  atajo). Se le pidió UNA vez por consola: `df -i /`, `sudo du --inodes -x
  -d 3 / | sort -n | tail -25` y los pasos a/b/e del runbook-disk §3; queda
  esperando que pase esos números para saber qué los llenó (sospecha:
  carpetas de releases viejas o cortadas; si `du --inodes` señala otra cosa
  fuera de /opt/imagina-base, es de otro lado del servidor). v0.1.278 ya
  mide inodos (chequeo previo, mensaje y tarjeta Disco) para que no vuelva a
  pasar a ciegas. Pendiente además: recrear el contenedor de Postgres una
  vez para activar la poda del WAL (runbook §4).
  **Confirmado** (consola del usuario): `df -i /` = 3.850.240 inodos, 100 %
  usados, y **173 carpetas de versiones** (activa 0.1.274). Causa de fondo:
  la poda de `finalize.sh` corre después de `systemctl restart`, que la mata
  con el API (KillMode=control-group) → nunca se borró nada. v0.1.278 poda al
  arrancar. Se le pasaron los pasos 2-4 (zips/carpetas cortadas, dejar la
  activa + 2, docker prune, journal); falta que confirme el `df -i` después.
  Opcional para él: `KillMode=process` en la unidad (runbook-disk §6) para
  que también corra el health-check con rollback de finalize.sh, que por la
  misma causa nunca corrió.
  **Resuelto (16:30 UTC)**: tras la limpieza quedan 4 carpetas de versiones e
  inodos al **9 %**. Postgres se había caído por falta de inodos y el
  `docker system prune` borró su contenedor detenido y la red (los volúmenes
  NO: pgdata intacto, la app carga todo); se recreó con `docker compose up
  -d`. Datos del servidor que conviene recordar: (a) **Redis es el del HOST**
  (127.0.0.1:6379, de ServerAvatar) — el contenedor redis del compose no
  levanta por puerto ocupado y no hace falta (health `redis: true`); (b) el
  volumen `walarchive` NO existía (se creó recién): el contenedor viejo
  archivaba el WAL dentro de su propia capa, que se fue con el prune → la
  ventana de PITR arranca hoy; (c) el compose levantado es el de 0.1.274 (sin
  la poda del WAL): tras instalar v0.1.278, recrear postgres una vez
  (runbook-disk §4). Lección: no recomendar `docker system prune` sin mirar
  antes `docker ps -a` — borra contenedores detenidos de la app.
  **CERRADO**: el usuario instaló v0.1.278 desde el panel y recreó postgres
  (poda del WAL activa). Queda sólo lo opcional: `KillMode=process` en la
  unidad systemd (runbook-disk §6), sin pedir — ofrecido, no aplicado.
- 2026-10-09 — ronda de ideas (Airtable/ClickUp/Notion/Monday/SmartSuite).
  El usuario eligió **las tres primeras recomendadas** y las pidió todas
  ("hacé todos los que diste de recomendación final"), cada una en su release:
  v0.1.275 formularios públicos (HECHO), v0.1.276 «Mi trabajo» + bandeja de
  avisos (HECHO) y v0.1.277 campos con IA (HECHO) (resumir/clasificar/extraer/
  traducir, leer un PDF o foto, recalcular al cambiar lo que usan, consumen
  la cuota de IA). **WhatsApp de ida y vuelta en la ficha queda para
  DESPUÉS** a pedido del usuario: le preocupa que se vuelva una app de chat
  y llene la base con conversaciones de clientes (si se retoma: guardar sólo
  el último mensaje/estado por registro, o un resumen, no el hilo entero).
  Ideas que siguen en la lista: facturación electrónica DIAN vía proveedor,
  papelera/versiones, búsqueda de registros en la paleta, Gantt +
  dependencias, informes programados por correo, agenda de citas pública,
  registro de horas, aprobaciones, importadores desde Airtable/Notion/
  ClickUp, API pública documentada, PWA con escáner.
- v0.1.277 (campos con IA): en el servidor, con la IA activada, crear un
  campo «Clasificar» sobre una lista real y mirar la calidad de las
  respuestas (en el sandbox el proveedor fue simulado); y un «Extraer» que lea
  un PDF de factura.
- v0.1.276 (avisos): en el servidor, prender el resumen diario a una hora
  cercana y confirmar que llega por el correo de la empresa; y que un
  recordatorio suene a su hora (el scheduler corre cada minuto).
- v0.1.275 (formularios): probar en el servidor un formulario insertado en
  un sitio real (WordPress) con y sin «dominios permitidos», y que el correo
  de una automatización «Cuando se envía un formulario» llegue.
- v0.1.273 (UX de los editores): que el usuario recorra el editor de correos y
  el de PDF y diga si la separación Contenido/Estilo y la pestaña
  «Estructura» se entienden; si algún ajuste sigue sintiéndose repetido,
  anotar cuál.
- v0.1.272 (diseño por bloque): mandarse un correo con una fuente WEB
  (p. ej. Montserrat) y esquinas/sombra, y abrirlo en Apple Mail o el iPhone
  (se ve la fuente) y en Gmail y Outlook de Windows (se ve la de respaldo,
  esquinas rectas en Outlook). En el sandbox el correo sale por el transporte
  de log.
- v0.1.270 (editor de correos): mandarse una prueba con «Modo oscuro»
  encendido y abrirla en Apple Mail / Outlook con el sistema en oscuro (los
  colores propios) y en Gmail del celular (su propio oscurecimiento). El
  arrastre DENTRO de la vista previa se probó con eventos de arrastre del
  navegador (el driver de mouse de Playwright se cuelga si el arrastre arranca
  en un iframe); confirmar a mano en el navegador del usuario.
- **Almacenamiento propio**: S3 (v0.1.268) y Google Drive (v0.1.269) hechos
  (ADR-S36). Opcional y sin pedir todavía: retención de PDF guardados.
- v0.1.269: para que las empresas conecten Drive, el operador tiene que
  **habilitar la Drive API** en el proyecto de Google y sumar el permiso
  `drive.file` en la pantalla de consentimiento (la guía de Plataforma →
  Integraciones ya lo dice). Si la app ya estaba en verificación, agregar el
  permiso nuevo la vuelve a revisar (drive.file es no sensible).
- v0.1.268: probar en el servidor con un bucket real (Backblaze B2 o R2):
  conectar, elegir, mover y bajar un archivo — en el sandbox se probó contra
  moto (emulador de S3).
- Probar Mercado Pago / Wompi con cuentas de prueba reales (TEST- / pub_test_)
  en el servidor.
- Google OAuth: grabar el video y enviar a verificación.
- v0.1.265: mandarse una prueba del correo diseñado desde el servidor y
  abrirla en Gmail (web y celular) y Outlook (Windows) — en el sandbox el
  correo sale por el transporte de log.
- v0.1.266/267: generar una cuenta de cobro real desde el servidor y abrir el
  PDF adjunto en Gmail (web y celular) y Outlook; escanear el QR con el
  teléfono; bajar una plantilla publicada desde el portal de un cliente real.
  Ideas que quedaron afuera de la fase 2 (si el usuario las pide): numeración
  que reinicia por año (`CC-2026-0001`), anular/re-emitir un número, y QR que
  apunte a una versión pública verificable del documento.
- v0.1.263: el cliente de Colombia con la automatización de las 8 → 3 am
  queda arreglado SOLO apenas un admin de su empresa entre a la app (la zona
  se propone desde su navegador y el horario sin zona la sigue). Si nadie
  entra, ponerla a mano en Ajustes → Formato regional de esa empresa.

**Pendientes de la auditoría v0.1.252 (por valor)**
- Servidor: un contexto por request (hoy se re-leen lista/campos en varias
  transacciones). Baja prioridad desde v0.1.257: con la planificación en
  ~1 ms, cada transacción extra cuesta poco. (El índice del buscador se midió
  y se descartó — ver ADR-S32.)

**Pendientes técnicos conocidos (no urgentes)**
- Dependencias de DESARROLLO (`pnpm audit` sin `--prod`): quedan avisos en
  herramientas que no llegan al bundle — `vite`/`vitest` (el arreglo exige
  subir de versión mayor: migración aparte), `undici`/`@grpc/grpc-js` vía
  Testcontainers, `js-yaml` vía ESLint, `browserslist` vía babel. Un release
  de "tooling" cuando haya ventana; no afectan a producción.
- Excepciones de auditoría vigentes (ADR-S38), en `pnpm.auditConfig.ignoreGhsas`:
  - `GHSA-hp3w-g68c-fv3c` (`sprintf-js`, vía mssql→tedious, sin versión
    arreglada; tedious sólo usa formatos fijos). Sacarla el día que tedious la
    reemplace o salga un parche.
  - `GHSA-xcx6-jx8p-x3h5` (`@azure/msal-node` <7.1.0, vía mssql→tedious→
    `@azure/identity`; sólo afecta al flujo `auth_code` y el conector SQL usa
    usuario y contraseña). Sacarla cuando `@azure/identity` acepte msal-node 7.1.
  - (`GHSA-mrhx-c7xc-m3w5`, de `zod`, salió en v0.1.465 con la migración a
    Zod 4. El tope de 100.000 elementos de array por cuerpo de v0.1.308 se
    queda igual.)
- Rol de Postgres no superusuario para la conexión base (necesita BYPASSRLS y
  migrar cada instalación por consola).
- `style-src 'unsafe-inline'` en la CSP (React escribe `style=""`).
- Revocar en el proveedor al desconectar una integración OAuth.
- Dominios propios por Caddy (on_demand_tls) cuando haya muchos clientes.
- Firma de releases (si el usuario algún día la quiere: `docs/runbook-updates.md`).

---

## 11. Bitácora (lo más nuevo arriba)

> Una entrada por release o por decisión importante. Formato: fecha · versión ·
> qué se hizo · decisiones/pedidos del usuario · qué queda. Hasta v0.1.475 el
> detalle técnico de cada versión estaba en `CLAUDE.md` §5 (hoy
> `docs/historial.md`); desde v0.1.476 esta bitácora es el único registro, así
> que una función nueva lleva aquí su detalle (qué, por qué, cómo, pruebas) y un
> cambio menor 5-10 líneas.

- **2026-12-24 · v0.1.529 (módulos que usa la empresa y detalles visuales)** — Pedido: «haz
  todo de la forma más conveniente que veas» (K13, K5, K7, K12 y L10 del banco). ADR-S134;
  migraciones 0155 (`users.theme`) y 0156 (portales que ya existían → Clásico).
  **Módulos** (`shared/schemas/company-modules.ts`, API `company-modules/`, front
  `lib/companyModules.ts`, `cloud/components/CompanyModulesPanel.tsx`): se apaga lo que no
  se usa y deja de verse en menú, ajustes, listas, ideas, sugerencias, Ctrl+K y Aprende. Es
  orden: ningún endpoint rechaza y lo publicado sigue. Muestra qué hay en uso de cada uno.
  **Tema**: Claro, Oscuro o Automático con miniaturas, en la cuenta (`PUT /me/theme`,
  `hooks/useThemeAccount.ts`); «Sólo en este dispositivo» lo aparta.
  **Portal**: `settings.portal_layout_style` con los cuatro estilos de la ficha (también en
  `propose_configure_portal`); al cliente ya no le sale el nombre interno de la lista.
  **Menús**: en la fila, cortar/copiar/pegar/borrar en botones arriba y deshacer sólo si se
  puede. **Reducir movimiento**: `lib/motion.ts` y la regla global (también los portales).
  **De paso**: guardar el menú lateral y cambiar de empresa en el medio segundo siguiente
  mandaba el cambio a la otra empresa (`useSaveSideNav`).
  Peso de la app 828 de 830 KB: lo próximo que entre al arranque tiene que ir a pedido.
  Pruebas: `company-modules.test.ts`, `company-modules.spec.ts`, `companyModules.test.ts`,
  `theme.spec.ts`, `me.spec.ts`, `portal.spec.ts`, `ai-list-config.spec.ts`; navegador en
  escritorio, celular, oscuro y con una persona sin permisos.

- **2026-12-24 · v0.1.528 (menú lateral a gusto; Safari y Firefox en el CI)** — Pedido:
  «quisiera que ese también fuera un poco más personalizable». ADR-S133, sin migración.
  **Menú** (`shared/schemas/side-nav.ts`, `me/side-nav`, front `layout/sideNav.ts`,
  `layout/RailItem.tsx`, `menu/SideNavEditor.tsx`): quitar, ordenar, agregar secciones,
  listas, tableros y enlaces con ícono, íconos sin nombre y pantalla de inicio; nivel de la
  empresa y de cada persona. «Más» al final del menú, clic derecho con deshacer, y los
  accesos en «Más» del celular y en Ctrl+K (que además no encontraba Avisos, Agentes ni
  Novedades). Un recorrido que señala algo quitado señala «Más».
  **De paso**: al migrar una empresa, favoritos, barra del celular y «Más usadas»
  quedaban con los ids de la empresa de origen (`remapNavSettings`).
  **CI**: `smoke.mjs --browser webkit|firefox`; el job de pantallas corre en los tres.
  Lo que encontró WebKit: Ajustes → Avisos congelaba la pestaña (y cerrar sesión también
  hacía esa consulta) al llamar a `pushManager.getSubscription()`; ahora sólo se pregunta
  con el permiso concedido. Es el WebKit de las pruebas: falta verlo en un Safari real.
  Una pantalla que no contesta se anota a los 40 s y el recorrido sigue en otra pestaña.
  **Peso**: la app llegó justo al tope (830 KB); «Personalizar vista» y «Columnas» se
  bajan al abrirlas (824). Las vistas Kanban, Gantt, Calendario y Carga siguen juntas a
  propósito: cargadas aparte se colgaban (nota en `RecordsPage.tsx`).
  Pruebas: `side-nav.test.ts` (11), `side-nav.spec.ts`, `sideNav.test.ts` (8),
  `tenant-transfer*.spec.ts`; en el navegador, escritorio, celular, oscuro y el recorrido
  de bienvenida con cosas ocultas.

- **2026-12-23 · v0.1.527 (la búsqueda mira los registros vinculados)** — Pedido: «haz
  que la búsqueda también mire los registros vinculados». Cambio menor, sin migración.
  `records/search-linked.ts` (+ `search-sql.ts`, `record-search.service.ts`): cada palabra
  puede estar en la fila o en un vinculado, por lo que la fila muestra de él (título de la
  relación, campo que trae un lookup). Se respeta el acceso en la OTRA lista (SEC-25/36).
  Vale para la lista, agrupado, pie, tablero, edición en bloque, exportar, la API, el
  asistente y el buscador de arriba, que dice «Cliente: Acme» y deja lo vinculado al final.
  En el navegador, una lista chica con vinculados busca en el servidor. Medido con 60.000
  filas y 60.000 vínculos: 121 → 130 ms en la base; por la API 130-196 ms la lista y menos
  de 100 ms arriba. Pruebas: `linked-search.spec.ts` (22). No cuenta lo que apunta a un
  registro si su fila no lo muestra, ni las listas públicas (sólo buscan en lo publicado).

- **2026-12-23 · v0.1.526 (segundo plano, búsqueda, accesos, presencia y tablas)**
  — Pedido: «sí, has todo e implementa todo lo que veas conveniente de la mejor manera
  posible y corrije problemas de interfaz y usabilidad que encuentres» (las ideas L1 a
  L7 de la auditoría). Migraciones **0153** (`background_jobs`, con RLS) y **0154**
  (última entrada por empresa). ADR-S128 a S132.
  **Segundo plano** (`background-jobs/`, front `admin/jobs/`): importar (hasta 50.000
  filas), editar en bloque, deshacer y exportar siguen aunque se cierre la ventana;
  bandeja de tareas arriba, aviso en la campana, detener y descargar. Se probó con
  45.000 filas, cortando el servidor a mitad y quitándole el acceso a quien lo pidió:
  no repite ni pierde filas. Deshacer 38.249 registros tarda ~27 s (antes, 3.304
  tardaban ~50 s).
  **Errores por celda**: antes de importar se ve qué valor no entra y en qué fila; se
  elige entrar sin el dato o dejar la fila afuera, y las de afuera se bajan con el
  motivo.
  **Búsqueda** (`search-query.ts`, `search-sql.ts`): entiende opciones, personas,
  números, fechas e IDs con el formato de la empresa, y dice en qué campo coincidió; X,
  Esc, ayuda y error con reintento en el buscador de la lista. `scope.where()` es
  asíncrono. La API pública y el asistente buscan igual (skill de integraciones al día).
  **Revisión de accesos** (`access-review/`, Ajustes → Revisión de accesos): personas,
  equipos, roles, invitados y lo abierto hacia afuera, con el porqué, «Ver como» y
  recorte ahí mismo. De paso: quitar a un miembro borra sus excepciones por lista, y
  cambiar un nivel ya no destapa los campos que estaban ocultos.
  **Presencia y menciones** (`realtime/presence/`): quién tiene abierto el registro, el
  tablero o la automatización y qué campo edita; una mención que no llega se avisa
  antes de enviar y se puede «Dar acceso». El título de la ficha es un `textarea`: en
  el celular ya no se corta.
  **Tablas**: una sola tabla (`grid/RecordsGrid`) que dibuja sólo las columnas y filas
  que se ven; 60 columnas agrupadas pasan de 25.451 a 2.503 nodos. Reordenar columnas
  en la agrupada, «Ver más» suma filas al grupo, imprimir saca todo lo cargado, Ctrl con
  Inicio, Fin o flechas. Corregido: con un filtro «O», «ver más» mezclaba grupos, y las
  recurrencias pasadas de 500 ids se ignoraban. Se retiró `@tanstack/react-table`.
  **Interfaz** (recorrido de unas 100 pantallas y ventanas en escritorio, celular y
  oscuro): los filtros caben en un renglón (el selector de condición pedía el ancho
  entero); en el celular, filtro y buscador comparten fila, los botones de un tablero
  no ocupan dos renglones y en «Compartir», agendas, tiendas, formularios y portal los
  botones ya no tapan el nombre; la etiqueta del período no tapa el título del
  indicador; botones de cerrar cómodos para el dedo; el rojo de las opciones llega al
  contraste mínimo; el botón «Duplicar» de un tablero se usa con el teclado; las
  cantidades de la papelera llevan separador de miles; deshacer un cambio masivo es una
  sola línea en la auditoría, con el nombre de la lista.
  Corregido además un fallo viejo de la tabla: la PRIMERA vez que se abría una celda
  con Enter o doble click, una duración mostraba «1200» en vez de «20h» y un número
  con decimales salía con punto (`editableCellDraft.test.tsx`).
  El historial ya no dice «20h → 20h» cuando alguien cambia un valor y lo devuelve.
  **Desarrollo**: `slot.sh stop` espera y cierra de verdad Vite (seguía sirviendo la
  copia vieja).

- **2026-12-23 · v0.1.525 (auditoría a fondo: lo escrito no se pierde, permisos y uso diario)**
  — Pedido: «audita profundamente la app y revisa… qué más le podemos mejorar o que
  presenta fallas o qué podemos hacer más estable y con una mejor interfaz. todo para
  que sea más útil y accesible para los usuarios y más fácil de usar». Se auditó con
  datos de prueba (una lista de 60.000 registros y personas con distintos permisos),
  haciendo tareas de principio a fin, cortando internet, venciendo sesiones y con dos
  personas a la vez. Migración **0152** (comentarios de invitados). ADR-S127 y nota en
  ADR-S66.
  **Fugas de datos cerradas**: un invitado de afuera veía los comentarios internos y
  campos que quien le compartió no ve; el valor de un campo oculto salía en títulos y
  plantillas de Cobros, Suscripciones, mesa de ayuda, firmas, aprobaciones, tiempo y
  duplicados, y el historial mostraba lo calculado a partir de uno oculto. El equipo
  le escribe ahora a la persona invitada marcando «Visible para la persona invitada».
  **Lo escrito no se pierde** (ADR-S127): choques entre dos personas (tableros se
  juntan; automatizaciones y descripción preguntan), sesión vencida sin salir de la
  pantalla, barra «Sin conexión», borradores de comentarios, aviso antes de salir en
  formularios, documentos y ajustes, y errores del alta junto al botón con el campo
  señalado (antes el alta podía no decir nada: `noValidate`).
  **Estabilidad**: la cookie de sesión se renueva con el uso; el límite de pedidos es
  por persona y no por oficina; una lista que no cargaba quedaba pidiendo sin fin;
  preparar cobros dos veces duplicaba columnas; una fecha imposible (31/02) se
  aceptaba; el export y las vistas agrupadas aguantan listas grandes; la vigilancia de
  la plataforma avisa si la cola de automatizaciones se atrasa. El instalador del
  guardián podía cerrarse a medias sin decir nada (`pipefail` + `awk … exit`; lo
  encontró el CI).
  **Campos**: cambiar el tipo muestra antes cuántos datos se conservan
  (`POST /lists/:list/fields/:field/convert-preview`) y ya no «adivina» un número
  dentro de un texto; renombrar una opción no desconecta los registros.
  **Uso diario**: «⋯ Más» en cada lista (importar, exportar, edición masiva,
  duplicados, papelera), buscador por correo, teléfono y sin tildes, montos con puntos
  y comas en toda la app, estados vacíos que dicen por qué y cómo salir, aviso cuando
  una mención no le llega a alguien, «Avisar de cada respuesta a» en los formularios,
  Compartir del tablero empieza por el equipo, una lista en blanco nace con «Nombre».
  **Permisos**: los botones que el servidor iba a rechazar ya no se ofrecen (por rol,
  por lista y por registro) y una lista sin acceso lo dice.
  **Accesibilidad**: la tabla (también agrupada) se anuncia celda por celda y se
  recorre con el teclado; foco que vuelve a su sitio; errores ligados a su campo;
  textos de 16 px en los formularios del celular (iPhone no hace zoom).
  **Peso**: la entrada pasó de 285 a 274 KB.
  **Se retiró** `GET /me/mentions`: nadie lo usaba y mostraba pedazos de comentarios
  de registros que la persona ya no podía ver.
  **A tener en cuenta**: un registro que compartió alguien que ya no está en la empresa
  deja de abrirle al invitado hasta que otra persona lo comparta de nuevo; las
  respuestas internas viejas a un invitado siguen internas; las listas enteras ya
  compartidas no se recortan solas.
  **Sin probar**: iPhone real, segundo factor en la ventana de «vuelve a entrar».
- **2026-12-22 · v0.1.524 (panel del paso y editor de correos rediseñados)**
  — Pedido, con captura del editor de automatizaciones: «Esa barra lateral derecha
  creo que también se podría mejorar. Y el editor de correos también». Sin
  migración ni endpoint. Notas en ADR-S126 (punto 10) y ADR-S34.
  **Variables con nombre**: toda casilla de texto con variables es un editor
  pequeño (`MergeTagInput.tsx`, TipTap) que dibuja `{{cliente}}` como la etiqueta
  «Cliente»; el texto guardado es EXACTAMENTE el mismo (`mergeTagText.ts`, ida y
  vuelta con prueba). `{{` y unas letras sugiere campos (`TagSuggest.tsx`, también
  sobre el correo); tocar la etiqueta cambia cómo se escribe (`|larga`,
  `|moneda`…) con un ejemplo. Las ayudas usan `TagText`, sin
  códigos a la vista. Lo usan automatizaciones, documentos, mesa de ayuda y el
  campo Botón.
  **Panel del paso**: el tipo se cambia desde el encabezado, duplicar y quitar van
  en «⋯», lo que casi no se toca queda en renglones (`OptionRow.tsx`) y «Enviar
  email» es un redactor (Para, Asunto, mensaje). Las grillas del panel miden su
  propio ancho (`auto-fit`), no el de la pantalla: con `sm:` se encimaban.
  **Editor de correos** (`email/`): cabecera de bandeja con el asunto y el texto de
  vista previa editables (entran en deshacer; `onApply(design, {subject,
  preheader})`), «Estilo general» a la derecha cuando no hay bloque elegido, 12
  secciones listas, «+» entre bloques, escribir sobre el correo con doble clic (el
  editor vive en la app y sólo se MONTA en un nodo del iframe, que sigue sin
  `allow-scripts`) y 11 plantillas, 4 nuevas. En el celular, barra de abajo.
  `renderEmailHtml` sólo suma `tagLabel`, para la vista previa: el HTML que se
  envía no cambia (con prueba).
  **Queda**: probar la entrega real de las plantillas nuevas en Gmail y Outlook.
- **2026-12-22 · v0.1.523 (la barra del grupo ya no se transparenta; sale junto con la v0.1.524)**
  — Pedido, con captura: «en las listas cuando paso el mouse por la barra fija
  de la lista veo que se está transparentando». En la tabla agrupada, el gris del
  mouse (`hover:bg-muted/40`) REEMPLAZABA el fondo sólido de la barra fija y se
  veían pasar las filas detrás; ahora se pinta encima, como imagen de fondo
  (`GroupedTableView.tsx`). Mismo defecto en el encabezado fijo de la tabla de los
  tableros (`TableWidget.tsx`, fondo al 60 %): sólido. Comprobado en el navegador,
  claro y oscuro (la barra de la lista). Sin novedad ni migración.
- **2026-12-22 · v0.1.522 (editor de automatizaciones a pantalla completa, con tres vistas)**
  — Pedido, tras dos rondas de maqueta: «me gustan todas, déjalas como vistas y
  constrúyelo». Sin migración. ADR-S126. Se retiran los modos «Flujo» y «Lienzo».
  **Pantalla**: arriba, el nombre, deshacer y rehacer, «Diseñar · Probar ·
  Historial», IA, «Activa / Pausada», «Guardar» y «⋯» (descripción, versiones
  guardadas, duplicar, ejecutar ahora, cómo funciona); a la izquierda, la
  biblioteca de pasos con buscador (se arrastran o se tocan); a la derecha, el
  paso elegido con «Ajustes», «Sólo si…», «Si falla» y «Así queda con «…»».
  **Lienzo** (`apps/web/app/admin/automations/canvas/`): «Tarjetas», «Mapa» y
  «Momentos» son tres disposiciones calculadas del mismo flujo (`layout.ts`, sin
  librería de grafos ni medir la pantalla); «+» en cada conexión, mover pasos
  (arrastrando, Alt+flechas o los botones), sugerencia del paso que sigue por
  reglas (no gasta IA), mapa pequeño y lo que falta marcado en cada paso.
  **Pasos apagados y notas**: `disabled` y `note` en cada paso de `actions`; el
  motor salta el apagado con todo lo de adentro, y el asistente y el MCP los
  conocen. **«Actividad»**: `GET /lists/:list/automations/:id/activity` cuenta, al
  leer, por dónde pasaron los registros en 30 días (hasta 5.000 corridas) desde
  que el flujo tiene la forma de ahora. **«Probar» e «Historial»** pintan el
  resultado en cada tarjeta, paso a paso. **Celular**: una columna con las mismas
  tarjetas, un camino a la vez y el paso a pantalla completa.
  **Ayuda**: artículo del editor, guía rápida «¿Cómo veo y ordeno los pasos…?»,
  recorrido, ilustración `auto-lienzo` y escenarios de capturas; de paso se
  arreglaron los que elegían la acción con el menú viejo (roto desde v0.1.520).
  **Bugs que salieron al probar**: abrir y guardar una automatización perdía la
  nota y el «apagado» de los pasos (al cargar se copiaban clave por clave → se
  copia el paso entero); durante la prueba se encendían las líneas de caminos no
  tomados; los botones del encabezado de «Automatizaciones» tapaban el título en
  ventanas medianas. Se quitó el editor de pasos anidados viejo, que ya no usaba
  nadie.
  **Pruebas**: shared 1350, web 268 en automatizaciones y ayuda (23 archivos del
  editor), skill de integraciones 7. E2E en escritorio (1440, 1280, 1024 y 800;
  claro y oscuro) y celular (390): crear, editar, arrastrar, deshacer, probar,
  historial, actividad, notas, apagar, IA simulada, versiones y el recorrido
  completo; axe sin faltas. Capturas de ayuda de los escenarios tocados: 18 de 18
  (dos tenían el selector viejo: `auto-abrir` e `integ-galeria`). **Sin probar**:
  IA real y el modo oscuro en un teléfono de verdad.
- **2026-12-22 · v0.1.521 (tienda que despacha y vende más, todas las automatizaciones, respuestas apartadas)**
  — Pedido: «sí, hazme la maqueta del editor de automatizaciones. del resto, haz
  todo lo que dijiste». La v0.1.520 no salió sola: su contenido va dentro de ésta
  (mismo PR #532). Migraciones 0149 a 0151.
  **Pedidos (ADR-S123)**: pestaña «Pedidos» en el editor de la tienda (por estado,
  buscador, el paso que sigue con un botón, varios a la vez, hoja para imprimir) y
  los mismos botones en la ficha; al enviar se guardan transportadora, guía y
  enlace, y quien compró recibe el correo y lo ve en la página de su pedido.
  **Vender más (ADR-S124)**: página de inicio por secciones, relacionados (relación
  del catálogo consigo mismo, o la misma categoría), filtros por precio, ofertas y
  variantes, y carritos sin terminar (casilla sin marcar, un solo correo en horario
  de la Ley 2300, tabla `shop_carts`, 30 días). Una tienda publicada no cambia
  sola; la nueva nace con relacionados y filtros.
  **Todas las automatizaciones** (`/automations`): última corrida, corridas y
  fallas de 30 días, «Con fallas» / «Activas sin uso», pausar o activar varias
  (cada cambio pasa por las mismas validaciones y el tope del plan).
  **Respuestas apartadas (ADR-S125)**: lo que llena el campo trampa espera 15 días
  en `form_pending_submissions` (`discarded`) y se puede rescatar; de paso, la
  respuesta sin confirmar que volvía a quedar pendiente perdía su origen.
  **Al imprimir**, la app se remontaba en su versión de celular (`useMediaQuery`).
  Pruebas: `shops-merch`, `shops-online`, `forms-advanced` y las de
  automatizaciones; navegador en escritorio y celular, sin errores de consola.
- **2026-12-22 · v0.1.520 (cambio menor: envíos repetidos, acciones con buscador y detalles)**
  — Sin migración ni endpoint. **Envíos públicos**: si se perdía la confirmación
  y la persona reintentaba, quedaban dos registros / pedidos (y en la agenda
  «ese horario ya está ocupado»): la página manda `send_id` (al azar, el mismo
  mientras no cambie el contenido, `schemas/send-id.ts`) y `common/submit-once.ts`
  (Redis `SET NX`, 30 min) devuelve el resultado del primero; si falló, se suelta;
  sin clave o sin Redis, como antes. El campo trampa ya no lo llenan los gestores
  de contraseñas ni el autocompletado, y lo descartado queda en el log.
  **Automatizaciones**: selector de acciones con grupos y buscador (sinónimos,
  `groupActions`), lienzo a ≥75 % y a todo el ancho, aviso de variables que no
  existen (`unknownVariables`), historial con el nombre del registro
  (`record_title`) y sin el error repetido, condiciones en una fila, textos.
  **Tienda**: la foto no salta, la barra fija del celular sale sólo si no se ve
  el botón, contraste y títulos. **Accesibilidad**: `useLabelledControls` enlaza
  etiqueta y control en tienda, formularios, correos y widgets. Pruebas:
  `submit-once.spec`, reintento en `forms`/`shops`/`booking.spec`, y en el
  navegador cortando la respuesta (2 envíos → 1 registro en los tres).
- **2026-12-22 · v0.1.519 (revisión general: fallos, accesibilidad y estética)**
  — Pedido: «has una revisión de todos los módulos de la app…» y «también
  detecta mejoras visuales o de funcionalidad». Sin migración ni endpoint nuevo.
  **Fallos**: «Copiar» falla en voz alta y funciona sin HTTPS (`lib/copyText.ts`,
  58 archivos); «No se pudo cargar» con reintento en ~13 pantallas
  (`components/LoadError.tsx`) y pantalla propia si el servidor no responde
  (`ServerUnavailable`, `transientRetry`); la lista pública sin columnas quedaba
  en blanco, y al ordenar no salía la flecha; «Stock mínimo» se tomaba como
  compra mínima en la tienda; el formato y la barra del celular cambiaban al
  abrir (se recuerdan por empresa); los avisos de tope dicen el nombre del plan;
  en oscuro los controles nativos salían claros (`color-scheme` estaba en `#root`);
  un invitado (o rol) que sólo puede VER recibía la ficha con «Agregar…» y
  lápices que al guardar fallaban (`readOnly` en `CompactFieldRow`).
  **Accesibilidad**: contraste, nombres de botones que en el celular son sólo un
  icono, títulos en orden, un `main` por página pública, casillas de la tabla
  visibles al tacto. **Estética**: registro de actividad legible
  (`auditActions.ts`), `fieldset` sin la sangría del navegador, etapas y ficha en
  el celular, cabecera del editor de automatizaciones, «Editar plan», diálogo de
  nuevo registro, listas ancladas, cifras de listas con marcador de carga.
  **Arranque**: `/recuperar` se carga a pedido (login de 286 a 281 KB; tope 285).
  Pruebas: shared 1.324, web completa, API de lo tocado y navegador.
- **2026-12-22 · v0.1.518 (cambio menor: Mercado Pago según su documentación)**
  — Pedido: «sí, corrige esas cuatro diferencias en una versión pequeña».
  (1) El nombre de una suscripción se recorta a 60 caracteres (`mpReason`,
  `common/mercadopago-limits.ts`; con más, Mercado Pago responde 400), en la
  plataforma y en las empresas. (2) La revisión de respaldo pide de a 50 (el
  tope documentado) y avanza por lo que LLEGÓ, no por lo pedido. (3) Una
  suscripción que Mercado Pago detiene por falta de pago ya no es «Pausada»:
  `provider_status = 'suspended'` (sin migración) → «En mora» / «Vencida» por
  calendario, con **Reanudar**. La que pausa la empresa queda anotada en
  `patchInMp` y sigue «Pausada». Cambiar el valor de una detenida se frena
  antes de llamar. (4) Ayuda: `TEST-` no sirve para suscripciones (cuenta de
  prueba) y en Colombia no aceptan débito. 88 pruebas de API + navegador.
- **2026-12-20 · v0.1.517 (arreglo del release, sin versión nueva)** — El
  primer intento de publicar la v0.1.517 falló en «Armar bundle autocontenido»
  con `tar: stdout: write error`: `tar -tzf … | grep -q` con `pipefail` falla
  al azar si grep sale antes de que tar termine (pasaba por suerte). Se relanzó
  el trabajo fallido para publicar y se cambió `release.yml` para leer el
  listado (del paquete de n8n y del zip del complemento) a una variable antes
  de buscar. Trampa nueva en `CLAUDE.md` §8.
- **2026-12-20 · v0.1.517 (función nueva: estilos de la ficha, ADR-S122)** —
  Pedido: «quiero… diseños más bonitos y profesionales» → análisis → maqueta
  con tres direcciones → «me gustan todas, déjalas como estilos que cada lista
  elige». **Qué**: `settings.record_layout_style` (`clean` | `executive` |
  `spotlight` | `classic`, `shared/schemas/record-style.ts`, por defecto
  `clean`); migración **0148** pone `classic` a las listas con diseño propio
  guardado. `resolveTheme(theme, style)` fija radio/espacio/superficie de los
  estilos nuevos (el acento vale en todos; esquinas/espacio/tarjetas sólo en
  Clásico); la raíz lleva `data-lay-style` + `--lay-accent`/`--lay-gap` y el
  dibujo vive en `globals.css`. `LayoutHeader` reescrito: Limpia (miga, título
  grande, etapas en línea), Ejecutiva (tarjeta con iniciales/foto, etapas en
  chevrones, chips en franja), Destacada (portada oscura o imagen, Poppins,
  **cifra destacada** `header.figure_field_id`: auto = primer chip numérico,
  `null` = ninguna). `StagesBlock` con variantes; bloques sin caja en Limpia y
  tarjetas suaves en Destacada; bandas de tono por estilo; propiedades en
  mosaico en Destacada; «N campos vacíos» (pliega sólo si hay ≥2 vacíos y uno
  lleno; nunca obligatorios, botones, casillas ni lo lleno al abrir; no en el
  editor). **Dónde se elige**: Apariencia de la lista (caja «Estilo»,
  `data-tour="list-record-style"`) y el editor (`RecordStylePicker`, cifra
  destacada en Cabecera). Portal sigue en Clásico. Asistente/MCP: `style` en
  `propose_configure_record_layout` (sólo estilo = no destructivo),
  `header.figure_field` en el diseño a medida, `get_list_schema` lo informa (la
  skill de integraciones no cambia: no lista parámetros). Ayuda: guía
  `record-design` con el paso del estilo; novedad `v0.1.517-ficha-estilos` con
  ilustración nueva `ficha-estilos` (se quitó la más vieja para dejar 30).
  **Pruebas**: shared 1322/1322 (nuevo `record-style.test`); web layout 29,
  ayuda/aprende/novedades/listas/recorridos 98; `ai-list-config.spec` 25/25
  (caso nuevo del estilo); typecheck api/web, build y presupuesto del bundle
  (app 790/830 KB). E2E en escritorio (los 4 estilos en Oportunidades,
  Tickets y Clientes), celular 390, modo oscuro, ventana flotante, editor
  (elegir Destacada + cifra Monto + Ctrl+S → la ficha muestra la cifra) y
  plegado (4 vacíos, 8 → 12 propiedades). Migración verificada con filas de
  prueba (v3 guardado → classic; v3 nulo, plantilla integrada y vacío → Limpia;
  estilo existente se respeta). Arreglos en el camino: título cortado de
  Ejecutiva en el celular (sin tile <480 px) y etiquetas truncadas (ahora se
  parten). **Queda**: las fases del §10.
- **2026-12-17 · v0.1.516 (cambio menor)** — Al usuario le llegó el aviso
  «Redis puede borrar datos cuando se llena» (ya se había arreglado por consola
  el 2026-11-14: lo más probable es que el panel de ServerAvatar lo haya
  vuelto a «allkeys-lru» al reaplicar su configuración). El aviso ahora dice
  primero cómo arreglarlo en el panel (Settings → Security → Redis Settings →
  «Maxmemory Policy» = noeviction, y subir «Max Memory» si otro sitio usa ese
  Redis) y después por consola; el de persistencia (`appendonly`, que el panel
  no tiene) queda sólo por consola. Mismo dato en `runbook-backups.md`.
  **Descartado por el usuario**: un campo en Diagnóstico para guardar la
  contraseña de Redis sin SSH (se empezó; su Redis ya tiene clave desde antes,
  así que no le servía). Prueba: `platform-watch.spec` 22/22.
- **2026-12-17 · v0.1.515 (cambio menor)** — Pedido del usuario: «lo de
  hacer en consola no lo puedes hacer tú?». Claude no tiene SSH al servidor y
  la Mac del usuario aparece en Remote Control pero no se ofrece a sesiones en
  la nube (causa probable: app desactualizada o sin permiso; no confirmado).
  Eligió «automatízalo» para lo que no necesita root: `env-heal.sh` (lo corre
  `deploy.sh` en cada actualización) deja `shared/` en 700 si se llama así y
  es del usuario de la app. HOST=127.0.0.1 y el pool de hilos ya eran
  automáticos desde v0.1.514. Siguen a mano: el 2FA del usuario, la
  contraseña de Redis (root, Redis compartido de ServerAvatar) y, opcional,
  `install-guardian.sh`. Prueba: caso nuevo en `env-heal.spec` (14/14).
- **2026-12-17 · v0.1.514 (auditoría de seguridad IV, ADR-S121)** — Pedido
  del usuario: «una versión de sólo revisión y auditoría profunda de
  seguridad… que ni siquiera ataques de fuerza bruta puedan afectarla». Cinco
  revisiones en sólo lectura (aislamiento, infraestructura, superficie
  pública/DoS, acceso, inyección): sin fugas entre empresas ni SQL/XSS/SSRF
  nuevos; lo encontrado fue abuso de recursos, accesos prestados dentro de una
  empresa y endurecimiento. Cuatro paquetes (cada hallazgo verificado antes de
  corregirlo): SEC-46 acceso (compuerta argon2, freno por correo+red y techo
  por correo, contraseña para el 2FA y «cerrar sesiones», tokens revocados al
  cambiar la contraseña, enlaces con generación, códigos de firma/agenda
  atómicos, 2FA en la consola, registro con trampa+sello+captcha y
  `REGISTRATION_OPEN`, sesiones con hash y 90 días, OAuth con revocación de
  familia y cupo por red); SEC-47 automatizaciones (100 pasos al guardar,
  presupuesto por corrida 1.000 pasos/250 llamadas/10 min, 3 corriendo por
  empresa, webhooks de eventos repartidos por empresa, Proposals deduplica por
  el `event_id` firmado, secretos ocultos en las cabeceras mostradas, slug
  `constructor`); SEC-48 red y operación (topes de tiempo, `HOST` 127.0.0.1,
  pool de hilos 16, límites por clase de ruta, ask de Caddy y Host de la
  tienda, dependencias sin vulnerabilidades conocidas, diagnóstico de Redis
  sin contraseña, copias sin la clave a la vista, CI endurecido, rescate sin
  bloqueo global); SEC-49 accesos prestados (tablero público y envíos,
  agentes pedidos por una persona, hoja de horas, retención de stock de la
  tienda 48 h, enlaces `javascript:`). El paquete A lo cortó el límite de uso
  de su agente al final: se terminó y verificó a mano. Las etiquetas se
  renumeraron (el agente usó «SEC-40», que ya era de la auditoría III).
  Pruebas: specs nuevos `security-auth` (20), `security-automations` (20),
  `rate-limit-policy`, `http-server`, `backup-scripts-secrets` y casos en 12
  specs más; 347 tests de acceso/portal/firma/agenda/plataforma, 242 cruzados,
  shared 1.319, web 1.089, typecheck, lint y DI limpios. E2E en escritorio y
  celular 15/15 (alta con sello, robot sin sello o con trampa rechazado, token
  fuera del JSON, 2FA pide la contraseña, rechazos sin contraseña) y la
  consola sin 2FA muestra el aviso 4/4. El E2E encontró que una respuesta
  tardía del sello lo renovaba justo antes de enviar («demasiado rápido»): la
  pantalla se queda con el primero. Pendientes del usuario en el servidor:
  ver §10.
- **2026-12-17 · v0.1.513 (función nueva, ADR-S120 fase 2)** — Los avisos de
  vuelta de Proposals. Al conectar se registra solo un webhook en Proposals
  (secreto propio cifrado; se borra con la conexión), sin tabla nueva: la
  dirección lleva empresa, conexión y un token al azar; se verifica
  `X-Imp-Signature` sobre el cuerpo crudo y se deduplica por el id del aviso.
  Disparador nuevo «Cuando pasa algo en Proposals» (se envió, la vio, la
  aceptó, la firmó, la rechazó, venció, se pagó): busca el registro por el campo
  «Sin repetidos» con el id de la propuesta (la misma búsqueda del webhook de
  entrada), deja el estado y corre las acciones con `{{propuesta.*}}`. «+ Crear
  el campo ID de la propuesta» ya lo crea «Sin repetidos». Pruebas: shared (+2),
  API `proposals-connector.spec` (20), E2E real de ida y vuelta 11/11
  (registro del webhook, «Enviada» y «Aceptada» en el registro, la acción con
  `{{propuesta.evento_texto}}`, firma falsa → 401, el webhook se borra con la
  conexión).
- **2026-12-17 · v0.1.512 (función nueva, ADR-S120)** — Pedido del usuario:
  que al cambiar un estado en una lista se genere una propuesta en Imagina
  Proposals. Eligió el conector nativo. Integración de catálogo
  `imagina_proposals` (beta, categoría nueva «Propuestas y ventas») con la
  credencial de WordPress; acciones «Crear una propuesta» (busca o crea el
  contacto por correo y crea desde una plantilla elegida de una lista) y
  «Enviar una propuesta»; guardan id, número, enlace y estado en campos del
  registro y dejan `{{propuesta.*}}`. La prueba real contra un WordPress con el
  plugin encontró que versiones anteriores mandan el id del contacto sólo en
  `external_id` (ya contemplado). Pruebas: shared (+5), API
  `proposals-connector.spec` (17), E2E real 14/14 (conectar, plantillas, crear,
  enviar por correo, guardar en el registro, no duplicar el contacto), editor en
  escritorio y celular 5/5. Skill de integraciones actualizada.
- **2026-12-17 · sin versión — skill de integraciones** — Pedido del usuario:
  «crea una skill para integrar esta app con otras aplicaciones… y trata de
  mantenerla actualizada». Quedó en `.claude/skills/imagina-base-integraciones/`:
  SKILL.md (reglas de oro, cómo elegir la vía, flujo de trabajo, eficiencia,
  problemas comunes, mantenimiento) y referencias (API REST, webhooks de eventos
  con firma comprobable, automatizaciones, embebidos y canales, sincronizaciones
  + n8n + MCP, conectores nativos), más `scripts/mapa-campos.mjs`. Se verificó
  contra la API real (forma de las respuestas: un registro suelto viene sin
  sobre `data`; errores por slug; «Sin repetidos» como red contra duplicados).
  `integration-skill.spec.ts` falla si una ruta del token, un evento, una clave
  del catálogo, un límite o la firma cambian sin la skill. No cambia la app (sin
  `VERSION`).
- **2026-12-16 · v0.1.511 (función nueva, A18b)** — Pedido del usuario («2.
  hazlo»): el tiempo en cada estado, que ya mostraban la ficha y el kanban
  (v0.1.506), llega a tableros y tabla (ADR-S119, addendum). **Tableros**:
  métrica `avg_days_in_status` («Días promedio en el estado», sólo sobre un
  campo de opciones; si no, el widget avisa), promedio de días desde el último
  cambio del campo en la actividad o la creación; agrupada por el mismo estado
  da cuánto se demora cada etapa. No entra en el pie de la tabla (`metricsFor`
  calcula todas: sería una subconsulta por fila en cada carga). **Tabla**:
  Personalizar vista → «Tiempo en el estado» (sólo tabla sin agrupar y si la
  lista tiene estado) suma la columna «En el estado» al lado del estado; la
  vista la guarda como `status_time` y la consulta pide `with_status_since=1`
  (una consulta por página, sólo con la columna visible). Novedad con 2
  diapositivas (sale la más vieja). Pruebas: API `aggregate.spec` (+1) y
  `kanban-bundle.spec` (+1), shared `report.test` (+1), web
  `savedViewMapping.test` (+2), E2E escritorio y celular 8/8.
- **2026-12-16 · v0.1.510 (cambio menor)** — Pedidos del usuario tras la tanda
  de ClickUp. (1) **Suscripciones por lista**: «en algunas listas al abrir un
  registro sigue saliendo el bloque de suscripciones y no veo dónde quitarlo»
  — salía en TODAS las listas en cuanto la empresa tenía un plan. Ahora es una
  función de la lista (`subscriptions` en `LIST_FEATURE_KEYS`, Configurar →
  Funciones); sin la clave, encendida sólo si la lista configuró sus columnas
  de suscripción; apagada, el bloque no se dibuja ni se pide (las
  suscripciones existentes siguen cobrando). (2) **App más liviana**: los
  paneles de cobros, suscripción y firmas de la ficha (con los logos de las
  pasarelas) se cargan a pedido (`recordPanelsLazy.tsx`): carga inicial 826 →
  786 KB. (3) CONTINUIDAD §10: hilos ya hechos marcados como tales (ClickUp,
  tableros premium) y fuera el recordatorio de la clave de WAS (el usuario la
  revocó). Novedad nueva (sale la más vieja: quedan 30). Pruebas: shared
  `list-features` (+1) y suite, API `list-features.spec`, web `lists`, E2E
  escritorio (interruptor y ficha).
- **2026-12-16 · v0.1.509 (cambio menor)** — El usuario notó que las novedades
  de v0.1.503 a v0.1.508 mostraban todas la misma ilustración (`tab-hero`, la
  de tableros) y confundían. Cada una tiene ahora la suya, de las que ya
  existen en Aprende; las que traen varias cosas pasan a un carrusel de 2-3
  diapositivas (calendario, búsqueda y atajos; recetas, kanban y ficha; plan;
  kanban e historial; comentarios y Mi trabajo; horas, aprobación y tabla).
  **Regla para adelante**: la ilustración de una novedad tiene que mostrar SU
  pantalla, nunca una genérica. En la misma versión, pedido del usuario:
  **«deja siempre sólo las últimas 30»** novedades (se llenaba de avisos). El
  catálogo quedó en las 30 más nuevas (183 → 30; 267 KB → 31 KB) y
  `WHATS_NEW_KEEP = 30` lo vigila su test: **al agregar una novedad, se borra
  la primera del catálogo**. Al arrancar, la sincronización borra de la base las
  novedades de versión que salieron del catálogo (y lo visto, por la cascada);
  las del operador no se tocan y un catálogo vacío no borra nada. El catálogo
  lo usa el servidor (no va en el paquete del navegador). Pruebas: shared
  `whats-new` (+1), API `whats-new.spec` (+1; las pruebas eligen sus novedades
  por su forma, no por claves viejas), web `whats-new`/`learn`.
- **2026-12-15 · v0.1.508 (función nueva)** — Ideas de ClickUp, **I11: hoja
  de horas semanal con aprobación** (addendum de ADR-S49). Qué: pestaña
  **Mi trabajo → Horas**: la semana (lunes a domingo, con flechas para moverse)
  con los registros en filas y el tiempo por día del registro de tiempo de
  siempre; tocar un día suma tiempo (entrada manual); «Enviar a aprobar» con
  nota opcional. Un admin o un manager ve **Horas del equipo** (total por
  persona y estado, «Ver» la grilla de cada uno) y aprueba o rechaza con motivo;
  avisa con el tipo `approval` (lleva a Mi trabajo → Horas). Una semana
  aprobada queda cerrada (409 al agregar, cambiar o borrar tiempo de esos
  días); rechazarla la reabre. Cómo: migración **0147** (`timesheet_weeks`, RLS,
  único por persona y semana); shared `timesheet.ts` (`weekStartOf`,
  `buildTimesheetGrid`, `formatHours`, esquemas); API `TimesheetService` (`week`,
  `submit`, `team`, `decide`, `assertTimesheetOpen` en el registro de tiempo),
  rutas `GET /me/timesheet`, `POST /me/timesheet/submit`, `GET /timesheets`,
  `GET /timesheets/users/:id`, `POST /timesheets/:id/decide`; evento
  `timesheet` del hub; `deleteTenant` y la migración de empresa. Web:
  `TimesheetTab`, `useTimesheet`. Pruebas: shared `timesheet` (3), API
  `time-tracking.spec` (+2: grilla, enviar, aprobar y cierre, rechazar con
  motivo y reenviar, RLS); E2E escritorio (grilla, sumar desde la celda,
  enviar, aprobar, 409 y sólo lectura) y celular. **K2** (cambio menor, en la
  misma versión): las vistas de registros vacías (tabla, agrupada, tarjetas,
  kanban) usan `EmptyState` con «Nuevo registro» (`NewRecordAction`) si se
  puede crear, y los vacíos de Mi trabajo ofrecen «Ir a mis listas» / «Ver los
  equipos». El resto de textos «No hay…» son avisos chicos dentro de selectores
  (no pantallas): se dejaron así. E2E: lista vacía → «Nuevo registro» abre el
  alta.
- **2026-12-15 · v0.1.507 (función nueva)** — Ideas de ClickUp, **C11:
  comentarios asignados** (addendum de ADR-S40). Qué: en la conversación de la
  ficha (clásica y diseñada), «Asignar a…» (al pasar el puntero; en el celular
  siempre) deja el comentario a cargo de una persona del equipo: le llega un
  aviso («Ana te asignó un comentario en «X»») y lo ve en **Mi trabajo →
  Comentarios para ti** con su botón «Resolver». En el comentario se ve
  «Asignado a…» / «Resuelto por…» con «Resolver» / «Reabrir» y «Cambiar».
  Cómo: migración **0146** (`comments.assigned_to`, `resolved_at`,
  `resolved_by` + índice parcial de pendientes); API `POST
  …/comments/:id/assign` y `/resolve` (`CommentsService.assign/resolve`;
  sólo personas del equipo; reasignar reabre), evento `comment_assigned` del
  hub → aviso `assigned`, `myAssignedComments` en «Mi trabajo»; migrar empresa
  traduce las personas. Web: `CommentAssignBar` (en `CommentsPanel` y
  `ActivityFeed`), `InlineUserSearch` pasó a `components/ui` (lo comparten la
  tarjeta del kanban y los comentarios), `useAssignComment` /
  `useResolveComment`. Bundle: «Primeros pasos» se carga aparte (830 → 826 KB).
  Pruebas: API `notifications.spec` (+1: aviso, Mi trabajo, cliente
  rechazado, resolver y reabrir); E2E escritorio (asignar, Mi trabajo,
  resolver, reabrir) y celular. Asignar y resolver viven en un controlador
  aparte SIN `@AllowGuest` (`CommentAssignController`): un invitado comenta
  pero no reparte trabajo (lo vigila `roles-guests.spec`).
- **2026-12-15 · v0.1.506 (función nueva)** — Ideas de ClickUp, **A18: tiempo
  en cada estado** (addendum de ADR-S119). Qué: en la ficha, junto al estado, un
  reloj dice desde hace cuánto está así y el menú de estados trae el tiempo
  total en cada uno; la ficha diseñada lo dice en la cabecera («En «Revisión»
  hace 1 d», con el detalle al pasar el puntero). En el kanban agrupado por un
  campo de opciones, cada tarjeta muestra cuánto lleva en su columna y cada
  columna el promedio de las que se ven. Cómo: sin tabla nueva, desde la
  actividad. shared `status-time.ts` (`statusTimeSpans`, `formatElapsed`,
  `recordStatusTimeSchema`); API `ActivityService.fieldTransitionsInTx` (ficha,
  en el bundle `status_time`, en paralelo con los vinculados) y
  `lastChangeInTx` (`DISTINCT ON` para las tarjetas cargadas del kanban →
  `in_column_since`); web `RecordStatusControl`, `LayoutHeader`,
  `KanbanCard` y la cabecera de columna. Si el estado cambia con la ficha
  abierta, el dato viejo se esconde hasta recargar. Pruebas: shared
  `status-time` (5), API `record-view.spec` (+1) y `kanban-bundle.spec` (+1);
  E2E escritorio (kanban, ficha diseñada y clásica). Queda en el banco **A18b**:
  el widget de tablero «tiempo promedio por estado» y la columna en la tabla.
- **2026-12-15 · v0.1.505 (función nueva)** — Ideas de ClickUp, **I13: mejorar
  de plan en el momento** (addendum de ADR-S87). Qué: chocar con un módulo que
  el plan no incluye o con un límite abre una ventana en el lugar en vez de
  mandar a Suscripción. El admin ve los planes que lo desbloquean (del más
  barato, sin el actual ni los que no tienen precio), elige 1-12 meses y paga
  con el checkout de siempre (Mercado Pago / PayPal); quien no administra ve
  «Pedírselo al administrador», que deja un aviso nuevo de tipo `plan` a cada
  admin (correo encendido, botón «Ver planes»; uno por persona y motivo al
  día). Cómo: shared `plan-upgrade.ts` (`plansUnlocking`,
  `planLimitFromErrors`, `upgradeRequestSchema`); API `POST
  /me/upgrade-request` → `NotificationsService.requestUpgrade`; web
  `components/upgrade/` (`UpgradeDialog` lazy, `UpgradeHost` en el shell que
  además escucha las mutaciones que fallan con `plan_limit_reached` y abre la
  ventana una vez por minuto como mucho, `upgradeStore`), `PlanModuleNotice`
  con el botón nuevo, formatos de precio a `cloud/components/billingFormat.ts`.
  Pruebas: shared `plan-upgrade` (5), API `notifications.spec` (+1, Postgres y
  Redis reales); E2E escritorio (admin paga 3 meses → checkout con plan,
  proveedor y meses; no admin pide → aviso al otro admin; límite de registros
  → la ventana se abre sola) y celular. Bundle 829/830 KB: **sin margen**, la
  próxima función que sume al shell tiene que cargar algo a pedido.
- **2026-12-15 · v0.1.504 (cambio menor)** — Ideas de ClickUp, tanda 4.
  **E8**: recetas de automatización de un clic (`automationRecipes` en shared,
  según los campos: avisar al asignar, un día antes del vencimiento salvo lo
  terminado, al comentar, al terminar; repartir por turno se crea apagada y
  abre el editor), en el estado vacío y como «Sugerencias» al pie (las ya
  creadas no se repiten). **K4**: «Ocultar campos vacíos (n)» en la ficha
  clásica (según lo guardado; se recuerda en el navegador). **K14**: en el
  kanban, al pasar el puntero, fijar fecha, responsable o prioridad que falten
  sin abrir la ficha (`KanbanQuickSet`; búsqueda de personas en el mismo globo
  — un globo dentro de otro se cierra solo). Pruebas: shared
  `automation-recipes` (4, contra `createAutomationSchema`); E2E escritorio.

- **2026-12-15 · v0.1.503 (cambio menor)** — Pulido de ClickUp (tanda 2).
  **B9**: el calendario trae (`side=1` en `calendar-bundle`, el mismo pedido)
  las bandejas «Sin fecha» y «Vencidos» (fecha antes de hoy y estado no
  terminado, ADR-S119) con total y 30 registros; se arrastran a un día
  (`CalendarSideTrays`: sin fecha → le pone la fecha; vencido → `moveCells`).
  **K1**: esqueletos con la forma del kanban, el Gantt y el mes
  (`view-skeleton.tsx`). **K11**: franja «se comparte en la web» en listas
  (`settings.public`) y tableros públicos (Ver, Copiar, Ajustes). **K13**:
  ícono de color por tipo de vista. **K8**: la paleta ⌘K suma comandos (modo
  oscuro/claro/sistema, «nuevo registro en…», invitar, crear tablero con
  `/dashboards?new=1`), acciones por fila en los registros (pestaña nueva,
  copiar enlace) y un consejo al pie. **K9**: en la ficha ⇧S estado, ⇧N
  siguiente, ⇧C terminar, ⇧M comentar (en el diálogo de atajos). **F8**: en
  «Guardar como vista», «Descríbela» abre el asistente con el pedido escrito
  (`assistantPanel.ask`). De paso: una prueba de suscripciones con fechas fijas
  venció hoy (`subscriptions.spec`, reloj fijado). La paleta ⌘K y el diálogo
  de atajos pasaron a carga diferida (la paleta se adelanta en un rato libre):
  el arranque `app` quedó en 827 KB (presupuesto 830; con lo nuevo llegaba a
  834). Pruebas: `calendar-bundle` (+1); E2E escritorio de todo.

- **2026-12-15 · v0.1.502 (función nueva)** — Primera tanda de las ideas de
  ClickUp elegidas por el usuario (ADR-S119). **A17 estados con grupo**: cada
  opción de la selección que hace de estado dice si está abierta, hecha o
  cerrada («Es el estado de la lista» en el editor de opciones; sin grupos, la
  etiqueta decide como antes). Terminado = hecho o cerrado: Mi trabajo,
  dependencias, carga, automatizaciones, y las fechas vencidas de lo terminado
  ya no van en rojo (tabla, kanban, tarjetas, cuenta regresiva de la ficha).
  **K3**: el estado arriba de la ficha con «›» y ✓ (en el celular sin ✓).
  **A19**: el aviso al cerrar suma checklist sin marcar y subtareas abiertas.
  Bug propio encontrado en el E2E: un `useMemo` después de los `return`
  tempranos de la ficha («Rendered more hooks…»). Pruebas: shared
  `status-groups` (6), web `closeGuard` (2) y `cellMemo` (+1); E2E escritorio
  (editor, píldora, siguiente, ✓ con aviso, tabla) y celular.

- **2026-12-14 · v0.1.501 (cambio menor)** — El usuario: «cuando abro un
  registro con ficha personalizada la página se recarga la primera vez que se
  abre en la sesión, y carga lento». Causa de la recarga: tras cada
  actualización los archivos de la versión anterior desaparecían; una pestaña
  abierta, al pedir por primera vez un pedazo que no había cargado (la ficha
  diseñada es el más común), recibía 404 y `vite:preloadError` recargaba la
  página. Ahora `deploy.sh` copia a la versión nueva los assets de la anterior
  de hasta 14 días (`cp -np`, sin pisar). Lentitud: el código de la ficha se
  adelanta desde cualquier pantalla si alguna lista la usa (`RouteTracker`,
  en un rato libre) y el motor de gráficos baja sólo si la ficha tiene uno
  (858 KB → 0 KB al abrir tras el adelanto; 744 KB sin él). Medido con el
  build de producción (`serve-prod.mjs`).

- **2026-12-14 · v0.1.500 (cambio menor)** — El usuario, tras v0.1.499: «quiero
  que salgan como se ve en el dashboard diseñado con las columnas y todo lo que
  le ajusté, no un ancho feo por defecto». El PDF ahora copia la grilla del
  tablero (anexo ADR-S116): hoja horizontal, mismas columnas, anchos, altos y
  widgets apilados (`dashboard-pdf-grid.ts`, `pdfBlocks` manda el `layout`). La
  torta angosta sale como en la app (barra repartida + lista). El correo queda
  como en v0.1.499. Revisado contra la captura del tablero en la app (tableros
  1, 12 y 13). Pruebas: `dashboard-pdf` (grilla y hoja horizontal).

- **2026-12-14 · v0.1.499 (cambio menor)** — Pedido del usuario: «los pdf de
  los dashboards… se ven horribles y como en 2 columnas, no se ve profesional
  ni bonito lo que se envía al correo». PDF rediseñado (anexo ADR-S116): KPIs en
  grilla de tarjetas iguales, todo lo demás a lo ancho en tarjetas, portada con
  franja de la marca, recuadro de «Lo más importante», tablas con ancho según
  el contenido y sin hoja en blanco por un separador final. Correo: encabezado
  con el filete de la marca, KPIs en tarjetas iguales y gráficos en tarjetas.
  Revisado con datos reales (tableros 1, 12 y 13). Pruebas: `dashboard-pdf`,
  shared `dashboard-report`. En la v0.1.498 el CI falló por 4 specs que
  esperaban la conversión sin `platforms` (se corrigieron antes de fusionar).

- **2026-12-14 · v0.1.498 (función nueva)** — **Más plataformas de anuncios**
  (anexo ADR-S97). El usuario preguntó cómo medir en otras plataformas
  («OpenAI sacó su propio píxel»). Se le explicó que ya servía cualquiera por
  Tag Manager o el evento del navegador, y con «Entonces?» se hizo el paquete:
  casillas para **ChatGPT Ads**, **TikTok** y **Microsoft Ads** y el número de
  conversión de **LinkedIn**, en formularios, agendas y el widget. Nombres y
  llamadas verificados en la documentación oficial (OpenAI completa; TikTok
  eventos estándar y `event_id`; Microsoft `submit_lead_form` +
  `revenue_value`; LinkedIn `conversion_id` + `event_id`). Viajan con
  `conversionPlatformsOf` en `PublicConversion`/`ConversionResult`/evento;
  embed.js las dispara sólo si la etiqueta existe (`oaiq`, `ttq.track`,
  `uetq`, `lintrk`); ChatGPT Ads en unidad menor (`ZERO_DEC`). No por regla de
  página ni en el enlace directo. Pruebas: shared (esquema, LinkedIn, widget),
  API `direct-tags` (público, envío y embed.js), web.

- **2026-12-09 · v0.1.497 (cambio menor)** — Pedido del usuario: el texto de
  ayuda de los campos «también debería dejarse colocar abajo». Nuevo
  `theme.inputs.help_position` (`above` por defecto | `below`, con `.catch`),
  clase `ib-help-below` en `publicThemeView` y CSS con `order` (columna flex;
  con la etiqueta al costado, la grilla ya ordena). Diseño → Campos → «Texto
  de ayuda: Arriba del campo / Debajo del campo». Probado arriba, debajo y
  debajo con la etiqueta al costado.

- **2026-12-09 · v0.1.496 (cambio menor)** — Vista previa de formularios. El
  usuario: «los ajustes de vista previa en los bordes no se están
  actualizando… revisa qué más fallas de estilos». Medido (no se adivinó): el
  borde SÍ se actualizaba; confundía (1) el contorno de selección, del color
  principal del formulario (en su caso el mismo turquesa del borde por
  defecto) y (2) «Borde del botón» mostraba el color principal aunque en
  Relleno/Suave/Texto el borde es transparente. Auditoría automática (3
  temas: 14 colores por elemento, botón, campos, tarjeta, letra, disposición;
  publicado vs. vista previa): una falla real — `.ib-pv-item{border-radius:8px}`
  le ganaba a las esquinas propias (el botón con radio 0 se veía redondeado en
  la vista previa) → `:where(.ib-pv-item)`. Arreglos: eso; la selección y sus
  asas en un color propio del editor (`--ib-pv`, índigo); «Sin borde» como
  valor por defecto salvo en Contorno; la franja de color con su alto real
  (área de clic con `::before`). La página publicada se guarda 30 s (+2 min
  mientras se renueva): un cambio tarda eso en verse en el sitio, a propósito.
  Widget (mismo release): con «Mostrar el logo» apagado salía el nombre de la
  marca (en su cuenta, «Imagina Base») en su lugar; ahora apagado no va ni logo
  ni nombre (`buildPublicWidgetMeta`), y la pista del interruptor lo dice.

- **2026-12-09 · v0.1.495 (cambio menor)** — Widget de contacto, pedidos del
  usuario con capturas: (1) el texto del botón redondo salía en dos renglones
  y la sombra cortada en el sitio. Causa: el widget se mide dentro del marco
  del momento; con el marco angosto el texto se partía y el marco pedía ese
  ancho, y al crecer (abrir y cerrar) el texto volvía a un renglón sin volver
  a medir, comiéndose el aire de la sombra. Arreglo: `.w-l-text` sin partir
  (con «…» según el ancho del sitio, `--w-label-max`) y un `ResizeObserver`
  sobre la raíz que vuelve a medir. (2) No había dónde eliminar un widget a la
  vista (sólo al final de Instalar): botón en cada fila de la lista y
  «Eliminar widget» en el «…» del editor. (3) Abierto un formulario, no se
  veía cómo volver: la flecha ahora es un botón visible y en «botones
  apilados» vuelve a la lista (antes no había «Volver»); con un solo botón
  sigue sólo la X. (4) El usuario creyó que «Abrirlo como un chat» apagado
  no funcionaba: el widget lo respeta (probado publicado y en la vista
  previa), pero su formulario está armado «Como un chat» (General → Cómo se
  responde) y así se ve siempre. Ahora las opciones del widget traen el
  `layout` de cada formulario y, si es chat, el botón lo dice en vez del
  interruptor, con «Abrir el formulario» (`?form=<id>&g=general`). Probado en
  un sitio de prueba, la lista y el editor.

- **2026-12-09 · v0.1.494 (función nueva)** — **Widget de contacto: medir
  los clics de los botones directos** (anexo de ADR-S99). El usuario preguntó
  si el widget tenía conversiones, atribución y estadísticas como los
  formularios. Respuesta: los botones que abren algo en el panel ya medían con
  lo suyo (el widget le pasa la atribución al formulario y reenvía su
  conversión al sitio); los directos sólo sumaban un clic interno. Pidió «haz
  las dos» (medir los directos + nota en el botón). Hecho: `config.conversion`
  (el mismo `conversionSettingsSchema`) y `measure` por botón (null = sí salvo
  el enlace); `PublicWidgetMeta.conversion` + `PublicWidgetButton.measure`;
  `widgetClickEvent` en `widget-conversion.ts` (SIN Zod: lo carga la página del
  widget) con la regla por página de `conversionTargetFor`; el widget manda
  `imb-conversion` `kind: 'widget'` y embed.js lo vuelve `imagina_widget_click`
  (dataLayer, con `button_type`), Google Ads, `Contact` de Meta y
  `imagina:widget-click`; un enlace en la misma pestaña lo abre el sitio tras
  las etiquetas (`redirect`) o el widget a los 800 ms si nadie contesta.
  Editor: sección **Medición** (qué clics cuentan + `ConversionSettings` con
  `kind: 'widget'` + lista de los que miden con lo suyo) y, en cada botón, el
  interruptor o la nota con **Abrir su medición** (nuevos deep links:
  `?s=formularios&form=<id>&g=embed`, `?s=agenda&page=<id>&g=measure`,
  `/shops/<id>?t=measure`; el constructor de formularios y el de agenda abren
  en ese grupo). Pruebas: shared (directos, público, evento con regla),
  web (secciones, destinos), API `contact-widgets` (se guarda y viaja; embed.js
  lo dispara); navegador: clic real en un sitio de prueba con `dataLayer`,
  `gtag` y `fbq` falsos.

- **2026-12-05 · v0.1.493 (función nueva)** — **Lo que se rescata del
  informe + se borra su tabla** (anexo de ADR-S118; migración **0145**). El
  usuario pidió borrar la tabla vacía y notó que «los informes tenían el
  envío periódico a alguien y eso veo que se quitó» (no se había quitado:
  vivía en Compartir → Envío por correo, poco visible) — «mira qué más
  podemos rescatar». Hecho: (1) **0145** borra `reports`, `report_id` de los
  envíos (CHECK e índice) y deja `dashboard_id` NOT NULL; se niega si queda
  un informe sin convertir. Fuera el schema de informes de shared, la fuente
  «informe» de los envíos (servicio y front: `SharingKind`/`SharingBase`) y
  `reports` de borrar/migrar empresa; una copia vieja con informes se importa
  convirtiéndolos (`reportBlocksToWidgets`, shared, conserva el formato del
  texto). (2) **PDF con el tablero entero**: `pdfBlocks` del snapshot →
  títulos de sección, textos y separadores en orden; el título va pegado a
  su fila en un bloque irrompible si caben (pdfmake anota un bloque
  irrompible en la hoja del primer intento, así que `pageBreakBefore` no
  servía). (3) **Texto con formato** (`parseSimpleText`): `##`, `-`, `**`,
  `[t](https://…)`, sólo enlaces web, nunca HTML; app (`SimpleText.tsx`) y
  PDF (enlaces que se pulsan). (4) **Fijar el período** al pie del selector
  (quien edita): guarda `default_period`/`default_compare`;
  `withDashboardDefaults` lo aplica en cálculo y texto del PDF, Excel y
  correo; el enlace público devuelve el período efectivo + `default_period`
  (la página lo muestra en vez de «cada gráfico»). (5) **«…» → Programar
  envío por correo** (pestaña de correo de Compartir); un envío nuevo trae el
  PDF marcado. (6) Celular: al medir el alto de una tarjeta, un párrafo,
  viñeta o título cuenta entero (el borde de un enlace adentro queda más
  arriba que el del renglón y el último renglón del texto se cortaba).
  No se rescatan el salto de página ni la portada. Pruebas:
  shared (parser, defaults, conversión), API `dashboard-pdf` (filas y PDF
  con enlace), `dashboard-sharing` (período fijo en el enlace),
  `reports-retirement` (0145 se niega y borra), `tenant-transfer`; web del
  área; navegador: PDF real de 4 hojas (cada sección empieza con su título),
  texto con formato, fijar/quitar período y el acceso del menú.

- **2026-12-05 · v0.1.492 (función nueva)** — **Se retiran los Informes**
  (ADR-S118; migración **0144**). El usuario preguntó qué tan útil era el
  editor de informes («no se pueden modificar tamaños, estilos… ni siquiera
  tiene la ayuda de IA»); se le explicó que salió de la idea J1 y que hoy el
  tablero lo cubre, y eligió «Retirarla». La migración (plpgsql) convierte
  cada informe en un tablero con estilo Informe en el mismo orden (título →
  `heading`, texto → `text` plano sin `**` y con enlaces «t (url)»,
  separador → `divider`, dato → el mismo widget, columnas lado a lado con el
  alto del mayor, salto de página → nada), con nombre, descripción,
  visibilidad, roles, dueño, `from_report_id` y el período/comparación del
  informe como `default_period`/`default_compare` del tablero (mandan si quien
  mira no eligió otro: front con localStorage, `evaluateDashboard` en el
  servidor); sus envíos pasan al tablero y `reports` queda vacía. Fuera: el
  módulo `reports` del API (y su tarea de PDF), `admin/reports`, la pestaña,
  la sección del panel y el modo informe del formulario del widget; guía y
  artículo de Aprende reescritos; `/reports/:id` redirige al tablero
  convertido. Nuevo: **«…» → Descargar Excel** del tablero
  (`GET /dashboards/:id/xlsx`). Pruebas: `reports-retirement.spec` (la
  migración sobre un informe con todos los bloques y un envío; correrla dos
  veces no duplica), `dashboard-sharing` +1 (Excel y período por defecto),
  shared `dashboard-style` +1; navegador: el enlace viejo, el tablero
  convertido, el Excel y la pantalla sin la pestaña.

- **2026-12-04 · v0.1.491 (cambio menor)** — **Pantalla de tableros más
  compacta** (pedido con captura: «la vista previa desperdicia mucho
  espacio… sólo 3 columnas»). La grilla pasa a 4 columnas desde `xl` y 5 desde
  `2xl` (antes siempre 3); la miniatura es 2:1 (antes 16:9) con hasta 9 filas
  del tablero (antes 11, los dibujos se veían chicos) y un solo marco delgado
  (antes el relleno de la tarjeta más el de la miniatura); cuerpo de la
  tarjeta más ajustado. Tarjeta: de ~530 a ~250 px de alto a 1440 px.

- **2026-12-04 · v0.1.490 (cambio menor)** — Dos pedidos. (1) «Los gráficos
  también se ven mal en celular»: bajo 640 px, las tarjetas que van de arriba
  abajo (barras, embudo, tabla, insights, mapa de calor, KPI, torta como
  barra) MIDEN su contenido en pantalla (`contentHeightPx`: el borde de abajo
  de la última hoja visible + el período que flota abajo en táctil) y toman
  ese alto (antes el del escritorio: media tarjeta vacía o scroll adentro);
  líneas, dona y medidor conservan el suyo; un `hm` propio manda. La grilla
  del celular va en MEDIAS filas (26 + 12 = 38 px; 2 medias = 1 fila, `hm`
  sigue en filas enteras) para no sumar 74 px de aire por redondeo; se vuelve
  a medir con cambios del DOM, del ancho y al cargar las letras. «Antes →
  ahora» angosto: columnas al ancho y rótulos cortados con «…» (`slopeLeft`/
  `slopeRight`). (2) `embed.js`: lo que el sitio manda por su cuenta
  (`imb-host-ready`, `imb-w-host`, `imb-w-close`) espera el `load` del marco si
  sigue en about:blank (`postToFrame`); Chrome registraba un error de
  `postMessage` que el try/catch no ataja. Verificado en Chrome con una
  página de otro origen y el formulario `loading="lazy"` al final: sin error
  al cargar (con el script anterior, sí) e `imb-context` llega al bajar.

- **2026-12-04 · v0.1.489 (cambio menor)** — **Tableros en el celular de a
  dos** (pedido: «en celular todo se ve en una sola línea… hay bloques que se
  ven mejor de a 2»). `mobileLayout.ts` (puro, con prueba): bajo 640 px la
  grilla tiene 2 columnas; KPI, «Nuevo vs. anterior» y medidor (≤ media
  pantalla en el escritorio) van de a dos en el orden del escritorio, el
  resto completo, uno chico sin pareja completo; la fila toma el alto mayor
  («Nuevo vs. anterior» pide 3, el medidor en pareja usa 3) y al cambiar el
  alto en el celular (`hm`) cambian los dos. Tarjetas angostas: la tarjeta es
  contenedor de consulta y la cifra se achica SÓLO si no cabe
  (`--imcrm-kpi-chars`); el título deja lugar al botón de descargar en
  táctil y el subtítulo se corta con «…» (`max-w-full`). Escritorio igual.

- **2026-12-03 · v0.1.488 (función nueva)** — **El PDF dibuja las formas
  nuevas y el estilo tiene «Ajustes»** (ADR-S117). Pedido del usuario: «haz
  que el PDF también dibuje las formas nuevas» + «no veo que se puedan cambiar
  luego colores y tipografía, y si los edito en Página no los toma».
  **PDF/imagen**: el reporte lleva la forma (`categories.shape` list/slope,
  `categories.hero`, `stacked.shape` tracker, `kpi.shape` ring/bar con
  `goalLeftText`) y `report-svg` la dibuja (`drawBarList`, `drawSlope`,
  `drawHero`, `drawTracker`, `drawRing`, `drawGaugeBar`); lista y antes →
  ahora van a todo el ancho del PDF. `spreadLabels` pasó a shared (lo usan la
  app y el PDF). TRAMPAS: las fuentes del PDF (subconjunto latino) no traen
  «→» ni «▲▼» → el SVG cambia «→» por «›» y la variación usa «↑↓».
  **Ajustes del estilo** (en el botón Estilo, que ahora queda abierto):
  `settings.style_accent` (color de los gráficos → `--imcrm-chart-accent` y
  `--imcrm-cat-1` en la raíz: `cat-1` se resuelve en `:root`, hay que
  repetirlo), `settings.style_title_font` (cualquier `DesignFont`, cargada al
  usarla; `[data-dash-title-font]` gana a la letra del estilo), y el fondo y
  la letra del texto son `page.bg`/`page.font` (los de «Página»: un solo
  valor). Arreglo: con un estilo, `page.bg` pinta la RAÍZ (antes quedaba un
  recuadro adentro del fondo del estilo) y `page.font` llega también a los
  títulos. El enlace público recibe `style_accent`/`style_title_font`; el PDF
  usa color y letras (`pdfStyleOf`), no el fondo. Muestras y menús nativos en
  el panel (un popover dentro de otro se cierra solo). Pruebas: shared
  `report` +1 (las seis formas), `dashboard-style` +2; web y API de tableros;
  navegador escritorio y celular + PDF de las dos plantillas.

- **2026-12-03 · v0.1.487 (función nueva)** — **Estilos de tablero, fase 4
  de 4: informe narrado** (ADR-S117 completo). **Notas sobre el gráfico**:
  `config.annotations: [{date, text}]` en línea/área (hasta 6, 60 letras);
  `shared/dashboard-report/annotations.ts` ubica cada fecha en el período
  con el formato de la clave del servidor (día, semana ISO, mes, trimestre,
  año) — lo usan la app (`ChartNoteMarks`, franja arriba para que el texto no
  pise la curva; la nota también en el recuadro del punto) y el PDF
  (`notes` en el reporte `categories`). Editor `ChartNotesEditor` en el
  formulario (nace con la fecha de hoy de la empresa). **PDF con estilo**:
  `reportThemeForStyle` (Informe = barra mayor resaltada y el resto gris, año
  anterior gris lleno, trazo 3; Estudio/Nocturno = curvas suaves), título del
  documento y de cada widget en Lora con el Informe, filete grueso arriba
  (también en el enlace público). El PDF lo arman `dashboard-pdf.service` y
  las suscripciones con `dashboardStyleOf(settings)`. **Insights y heatmap
  en informes**: `insightsModel` pasó a shared (`buildInsights`); tipos de
  reporte `insights` y `heatmap` en SVG, CSV y correo. TRAMPA: el SVG del PDF
  (svg-to-pdfkit) mete un espacio de más en cada corte de `<tspan>` («$620 ,»)
  → «Lo más importante» va en el PDF con texto nativo de pdfmake.
  **Plantillas**: «Informe mensual de ventas» (`{style:'informe'}`) y
  «Pantalla de la oficina» (`{style:'nocturno'}`); `dash()` acepta
  `settings`. Arreglos de paso: títulos de sección invisibles en Nocturno
  (la tinta de los bloques sin tarjeta mira `dark`, que ahora incluye
  Nocturno); leyenda del Informe sin «(punteado)»; el rótulo «2026 vs. 2025 ·
  2026 vs. 2025» repetido en el PDF. Pruebas: shared `annotations` 3,
  `report` +3 (notas, estilos, heatmap); API `templates` (roles de las
  plantillas nuevas); navegador en Estudio, Nocturno e Informe + PDF.

- **2026-12-03 · v0.1.486 (función nueva)** — **Estilos de tablero, fase 3
  de 4: widgets nuevos** (ADR-S117). Tipos `insights` y `heatmap` (shared
  `widgetTypeSchema`). **Insights**: el servidor evalúa DOS hijos comunes
  (`chart_line` por mes en la fecha y `chart_bar` por el campo, ambos con el
  período —por defecto este año— y la comparación —por defecto el período
  anterior—) y devuelve `{insights:{trend,ranking}}`; el front arma las frases
  con reglas (`insightsModel.ts`: total y cambio, mejor período, quién lidera
  «N de cada 10», lo que más cayó o creció; métrica invertida respetada).
  **Heatmap**: el motor acepta la MISMA fecha en dos relojes internos
  (`GroupBucket` = calendario + `weekday`/`hour`, `AggregateRunRequest` en
  `runIn`; el pedido público sigue con `TIME_BUCKETS`) → celdas día × hora;
  una fecha sin hora = una fila de 7 días. Formas nuevas de las barras
  (`BarShapes.tsx`, sin tocar el API): `bar_style: 'slope'` (antes → ahora con
  rótulos repartidos en dos pasadas, lo que más cae en rojo) y `'tracker'`
  (agrupado por día y desglosado: un bloque por día con el color de la opción
  dominante). El PDF y la imagen todavía no dibujan estos widgets (fase 4).
  Pruebas: API `dashboards-widgets` +1 (heatmap con y sin hora, insights
  comparados); front `insightsModel` 4, `BarShapes` 4; navegador en Estudio,
  Nocturno e Informe.

- **2026-12-03 · v0.1.485 (función nueva)** — **Estilos de tablero, fase 2
  de 4: formas nuevas de los widgets** (ADR-S117). «Forma» en el formulario
  del widget: línea/área `line_style: 'hero'` («Cifra principal con
  gráfico»: `HeroFigure` con el total —o el último valor si la métrica no
  suma—, la variación, «2025: …» y la leyenda arriba; sin leyenda repetida
  abajo), barras horizontales sin desglose `bar_style: 'list'` (`BarListRows`:
  el nombre dentro de una barra de fondo suave, la mayor más fuerte; en el
  Informe el resto en gris), medidor `gauge_style: 'ring' | 'bar'`
  (`GaugeRing` con degradado y `GaugeBar` con «faltan …» y la marca de
  antes). El PDF, la imagen y el correo siguen dibujando la forma clásica
  (pendiente de la fase 4). Pruebas: `HeroFigure.test` 2 (jsdom) y la suite
  1078; navegador: «Prueba gráficos» con las 4 formas en Estudio, Nocturno e
  Informe. Trampa: un espacio no separable LITERAL en el código rompe el lint
  (`no-irregular-whitespace`): escribir `\u00a0`.

- **2026-12-03 · v0.1.484 (función nueva)** — **Estilos de tablero, fase 1
  de 4** (ADR-S117; el usuario: «me gustan todas, implementalas todas»).
  `settings.style` (`estandar|estudio|nocturno|informe`, `dashboardStyleOf`
  en shared) → raíz con `data-dash-style` (+ `data-imcrm-theme="dark"` en
  Nocturno; el Informe sigue el tema de la app porque las variantes `dark:`
  de Tailwind miran a cualquier ancestro) y contexto `DashboardStyleContext`
  / `useChartLook` (`dashboardStyle.tsx`). CSS en `globals.css`: tarjetas sin
  estilo propio (`data-chrome="card"`), títulos (`data-widget-title`), cifras
  (`data-kpi-value`), encabezado (`data-dash-header`, filete del Informe) y
  títulos de sección (`data-heading-text`, Lora). Widgets: curvas suaves
  (`chartPath.ts`), degradado y brillo en la línea y el minigráfico, el año
  anterior gris lleno en el Informe, barra mayor resaltada y el resto en
  `--imcrm-chart-dim`, moneda y unidad chicas (`splitAffixes`). Botón
  «Estilo» (`DashboardStylePicker`, miniaturas dibujadas, `data-tour`
  dashboard-style). El enlace público recibe `settings.style`. Lora se carga
  con `useStyleFonts` (fuentes propias `/email-fonts/`). Ayuda
  (`dashboard-style`), recorrido, Aprende (+ captura `tab-estilo`) y novedad.
  Pruebas: shared `dashboard-style.test` 2; front `chartPath` 5,
  `splitAffixes` 2 y la suite; API `dashboard-sharing` +1 (el estilo viaja,
  uno desconocido = estándar). Navegador: Ventas y «Prueba gráficos» en los
  4 estilos, escritorio y celular. Trampa: el estilo cambiado por SQL no se
  ve sin sesión nueva (caché de TanStack).

- **2026-12-03 · v0.1.483 (cambio menor)** — **Gráficos sin recuadro
  cortado ni scroll** (reporte del usuario con capturas). Barras apiladas
  (`BreakdownChart`/`BreakdownLines`): el recuadro del grupo iba DENTRO de la
  caja con scroll (se cortaba y estiraba el scroll); ahora va por portal, fijo
  en la pantalla y del lado donde cabe (como `ChartTip`), y los segmentos ya no
  llevan `title` (el navegador sumaba un segundo recuadro). Barras con
  comparación (`BarChartWidget`): el ancho de la cifra ahora cuenta la
  variación («−23,6 %»); se salía y daba scroll horizontal. Las cajas con
  scroll de un eje bloquean el otro (barras, embudo, dona). Verificado con un
  tablero igual al del usuario: recuadro completo y ningún widget con scroll.
  **Además**: el usuario pidió estilos prediseñados para el tablero completo y
  dudó del motor de gráficos → maqueta con 6 estilos + selector (enlace en
  §10); esperando que elija. Recomendación: motor propio + estilos (una
  librería tipo ECharts suma ~300 KB y obliga a rehacer PDF/imagen/correo).

- **2026-12-03 · v0.1.482 (cambio menor)** — **Revisión de estabilidad,
  rendimiento y aspecto** (pedido del usuario). Medido con el build de
  producción y 20 mil registros: navegación <300 ms, tabla/kanban en 2,5 s con
  CPU 4x y red lenta, una sola consulta >40 ms. Arreglos: (1) cobros —
  `createLink` llama al proveedor SIN transacción abierta (tienda, agenda,
  formularios, agencia, botón «Cobrar»; el portal y la automatización siguen
  con `createLinkInTx`); prueba nueva en `collections.spec` que falla con el
  código viejo; (2) la ficha trae los 500 comentarios más nuevos
  (`RECORD_VIEW_COMMENTS_LIMIT`), la IA 90; (3) MCP con try/catch tras
  `hijack`; (4) consulta a GitHub con tope de 15 s; (5) el pie de la tabla
  consulta sólo columnas con cálculo elegido (antes: todas, en cada carga);
  (6) «Mi trabajo» max-w-5xl (se cortaba «Siguiendo»); (7) ficha diseñada:
  tarjeta sola en su columna estira (`fill`) y etiquetas a 2 renglones;
  (8) KPI sin ícono en táctil; sin manito de arrastre en modo lectura;
  (9) 49 textos «dashboard» → «tablero» (+ Aprende, guía, capturas).
  **Pendiente** (no urgente): agrupar por un campo casi único trae todos los
  grupos antes de recortar a 300 (`records-grouped`), `sql-sync` lee `data`
  de toda la lista en `flagFlips`, el portal/agencia/automatización crean el
  link con transacción abierta, ~25 peticiones al abrir la app (candidato a
  bundle), el kanban en el celular gasta 3 renglones en controles.

- **2026-12-03 · v0.1.481 (función nueva)** — **Tableros, fase 4: la
  pantalla de tableros y las plantillas** (ADR-S116, adenda; cierra el
  rediseño). Miniatura de cada tablero en el índice (`DashboardThumbnail`:
  los widgets en su lugar con un dibujito por tipo, sin pedir datos) y
  tarjetas nuevas. Las 8 plantillas de «Nuevo dashboard» y los tableros de
  Ventas, Cartera, Avance del proyecto, Salud del soporte y Stock nacen con
  títulos de sección (`section()` en `blueprint-dsl.ts` y en
  `system-dashboards.ts`), descripciones, alturas justas y barra segmentada
  donde va. Guion de capturas retocado (regraba Tableros). Pruebas: API
  `templates.spec` + `onboarding.spec` 40/40 (aceptan títulos sin lista);
  front `DashboardThumbnail.test` 2/2 (nuevo), la suite, lint y
  `build:cloud`; E2E 5/5 (miniatura por tablero, plantilla con secciones y
  descripciones, celular sin desborde, sin errores). Sin migración.
- **2026-12-03 · v0.1.480 (función nueva)** — **Tableros, fase 3: el
  informe para un cliente** (ADR-S116, adenda). PDF con aspecto de informe
  (`dashboard-pdf.ts`: logo de la marca, empresa, período en palabras con
  `pdfPeriodText`, «Datos al…», indicadores y gráficos de a dos con `pdfRows`,
  pie con la página), «Descargar PDF» desde la app (`GET
  /dashboards/:id/pdf`, con período, comparación y filtros de la pantalla) y
  desde el enlace público (`GET /public/dashboards/:token/pdf`, tope 30 cada 10
  min por enlace → 429); el envío programado adjunta el mismo PDF. El enlace
  público se ve como informe (barra de marca, título grande, «Datos al…»,
  botón PDF). En shared, la imagen/CSV/correo/PDF usan la paleta nueva, barras
  de un color y embudo en escala (`reportRampColor`), la descripción como
  subtítulo, y se arregló «$$» en un indicador con prefijo propio. Pruebas:
  API `dashboard-pdf.spec` 5/5 (nuevo) y `dashboard-sharing.spec` 14/14 (PDF
  desde la app y el enlace, tope 429 y 404 opaco), check-di; shared 59/59;
  front tableros; E2E 7/7 (PDF desde «…», enlace publicado como informe con su
  PDF, celular sin desborde, sin errores). Revisado el PDF real en imagen.
  Sin migración; dos endpoints nuevos.
- **2026-12-03 · v0.1.479 (función nueva)** — **Tableros, fase 2: leer y
  editar separados** (ADR-S116, adenda). El tablero se abre para leer
  (`editMode`): arriba quedan un solo botón de período y comparación
  (`DashboardPeriodPicker`, mismos valores y guardado que los dos desplegables
  de antes), los filtros, Compartir, Editar y «…» (Presentar, Configuración,
  Filtros, Plantilla, Eliminar); «Editar» muestra Página, Añadir widget,
  Listo, un aviso y recién ahí arrastrar/agrandar/editar widgets. Un tablero
  vacío se abre editando. La etiqueta del período no se encima con el ícono
  del indicador (y no sale si la comparación ya lo dice). Los bloques de
  título son encabezados de sección. Recorrido (`dashboard-edit`), guías y
  guion de capturas (`tableros.mjs`: entra a editar, el selector nuevo)
  actualizados; las capturas del módulo se regraban en el release. Pruebas:
  front tableros + recorridos 56/56, la suite completa, lint y `build:cloud`;
  E2E escritorio y celular 16/16 (lectura sin botones de edición, período y
  comparación en un botón y recordados, rango propio, Presentar en «…»,
  Editar/Listo, tablero vacío editando, celular sin desborde y el selector
  dentro de la pantalla). Sin migración ni endpoint.
- **2026-12-03 · v0.1.478 (función nueva)** — **Tableros con aspecto de
  informe, fase 1: la base visual** (ADR-S116; pedido del usuario con la
  maqueta aprobada). Qué: tokens de color de los gráficos en `globals.css`
  (`--imcrm-chart-accent`, `--imcrm-chart-muted`, `--imcrm-chart-grid`,
  `--imcrm-cat-1..8`, claro y oscuro, validados con el chequeo de daltonismo);
  barras y embudo de UN color sin elegir (`config.bar_colors`: «El color de
  cada opción» en el editor) y el embudo en escala de un tono (`rampColor`,
  `color-mix`); barras y etapas arriba, sin fondo ni transparencia, cifra
  afuera; torta con aro delgado y 2 px entre partes, % en la leyenda y la
  forma nueva «Barra segmentada» (`config.pie_style`, `SegmentedBar.tsx`);
  indicador con número a 30 px, píldora de variación y comparación debajo
  (`compareDeltaParts`) y minigráfico a lo ancho que no se dibuja con menos de
  18 px; descripción por widget (`config.description`) en vez de «Suma ·
  Lista»; tablas con encabezado suave, números a la derecha y sin columnas
  vacías; líneas, pronóstico y tabla dinámica con el color de los gráficos.
  Llega solo al enlace público y a los informes (mismo `WidgetRenderer`). El
  editor del widget arma el `config` desde cero: las tres claves nuevas se
  cargan y guardan a mano (el E2E lo comprueba). Pruebas: front 48/48 en
  tableros (4 nuevas de colores), la suite completa, lint y `build:cloud`;
  shared 14/14; E2E escritorio y celular 13/13 (barras de un color, embudo
  en escala, indicador con minigráfico y variación, descripción, barra
  segmentada, el editor conserva lo nuevo, tabla sin «Período» vacío, celular
  sin desborde). Sin migración ni endpoint.
- **2026-12-03 · v0.1.477 (cambio menor)** — **Las carpetas se cambian de
  lugar.** El usuario: «las carpetas no se pueden reubicar». Las listas ya se
  arrastraban (orden y entrar/salir de carpetas) pero las carpetas no tenían
  cómo, aunque `PATCH /list-groups/:id` ya aceptaba `position`. Front: la
  cabecera de la carpeta en `ListsTree.tsx` se arrastra (una línea marca
  antes/después según la mitad del encabezado; mientras se arrastra una
  carpeta, listas y raíz no la reciben) y su menú trae «Subir» / «Bajar» (el
  celular no arrastra). `folderOrderChanges` (`admin/layout/folderOrder.ts`,
  con test) manda sólo las que cambian; `useReorderListGroups` es optimista.
  E2E escritorio 9/9 (arrastrar desde el nombre y desde el ícono, Subir,
  Bajar apagado en la última, una lista sigue entrando a una carpeta).
  **Pendiente con el usuario**: el rediseño de los tableros (ver §10, hilo
  2026-12-03).
- **2026-12-03 · v0.1.476 (cambio menor)** — **Formularios insertados: el
  alto justo en cada paso.** El usuario: en algunos sitios el formulario
  insertado queda con un alto fijo y, si un paso es más corto que otro, deja un
  espacio vacío grande debajo. Con el código oficial el alto ya se ajustaba
  (probado: clásico, una a la vez, chat, portada, sin marco, ventana); la causa
  que se reprodujo es que los plugins de velocidad (WP Rocket, LiteSpeed,
  Imagina Turbo, Rocket Loader) retrasan `embed.js` hasta que la persona toca
  la página: el marco avisaba su alto antes, nadie lo oía y quedaba en los
  640 px del código. Arreglo: `embed.js` al arrancar le manda `imb-host-ready`
  a cada `iframe[data-imagina-form]` y el formulario (`public-form/main.ts`) y
  la agenda (`booking-page.ts`) repiten su alto y, si faltaba, el saludo (la
  atribución de conversiones también se perdía). Probado con el script
  retrasado 4 s: 640 → 873 px (paso largo) y 640 → 340 px (una a la vez), en
  escritorio y a 390 px. Sin migración. También: `scripts/dev/create-superadmin.sh`
  completa la cuenta que el API pre-provisiona al arrancar (SEC-04: clave al
  azar y sin empresa), que dejaba el login de pruebas roto en cada contenedor
  nuevo. **Si el usuario sigue viendo el hueco**, pedirle la dirección de la
  página: puede ser un constructor que quita el `<script>` o que mete el código
  en su propio marco de alto fijo (Wix, Google Sites).

- **2026-12-02 · sin versión (documentación)** — **El trabajo deja de costar
  tanto.** El usuario preguntó por qué un pedido chico tardaba horas y gastaba
  muchísimos créditos. Medido en la conversación: `CLAUDE.md` pesaba 1,32 MB
  (99 % era el historial de §5) y se carga en CADA paso — cada respuesta
  arrancaba con ~480.000 tokens; el arreglo del scroll (v0.1.473, ~15 líneas)
  hizo 61 llamadas y leyó 75 millones de tokens, v0.1.474 199 millones y
  v0.1.475 417 millones. Además, cada versión tenía un costo fijo (pruebas
  completas, E2E en dos modos, tres documentos largos con el mismo resumen) y
  la conversación llevaba semanas. El usuario temía que adelgazar el archivo
  hiciera perder la forma de trabajo; se le explicó que las reglas quedan
  intactas, que nada se borra y que lo que protege producción son las pruebas
  y el CI, no la memoria. Aprobó («Si, hazlo»). Hecho: (a) `CLAUDE.md` de
  1,32 MB a 22 KB — reglas §1-§4 iguales, §5 estado en un párrafo, §6 reglas
  de trabajo (1-11 con el mismo número; nuevas: 12 «dos carriles» y 13
  «cuidar el costo»), §7 mapa de módulos con sus ADR y §8 trampas conocidas
  (las lecciones de los «OJO» y los bugs del historial, una línea cada una);
  (b) el historial, tal cual, en `docs/historial.md`, más un apéndice con la
  cadena de versiones que tenía §10; (c) aquí: §0 (la sesión nueva lee
  `CLAUDE.md` + §0-§9 + el comienzo de §10 y BUSCA el resto; una conversación
  por tanda), §1, §4 (dos carriles; el paso 3 ya no escribe en `CLAUDE.md`),
  §8, §9 y §10 sin la cadena de versiones viejas. **Qué queda**: que el
  usuario abra una conversación nueva, le haga preguntas de control y un
  primer pedido chico; si algo falta, se agrega a `CLAUDE.md`. Reversible con
  un `git revert`.

- **2026-11-27 · v0.1.475** — **Cada lista elige qué funciones usa**
  (migración 0143; ADR-S115). Reporte del usuario con 2 capturas de la ficha
  de «Anualidades LIC»: el aviso «Posibles duplicados» salía en todos los
  registros y era invasivo en listas donde repetirse es normal; pidió que eso
  —y el tiempo registrado, las subtareas, los checklists y similares— fueran
  módulos que cada lista enciende o apaga. Eligió (AskUserQuestion) «según el
  uso» para las listas existentes y «según cómo se crea» para las nuevas.
  Hecho: `lists.settings.features` con siete funciones (descripción, resumen
  con IA, subtareas, checklists, dependencias, tiempo, duplicados), sección
  **Configuración → Funciones** con interruptores, y lo apagado sale de la
  ficha (modal, página y diseñada), de la tabla y de los menús; el servidor
  también lo respeta (IA, dependencias y duplicados responden 409
  `list_feature_off` o nada). Nunca se borra nada; las subtareas que ya
  existen se siguen viendo. Migración: encendido lo que cada lista ya usa, el
  aviso de duplicados sólo con reglas a mano (en desarrollo: 597 listas, 10
  con subtareas, 0 con duplicados). Nuevas: en blanco/archivo/Airtable sólo
  descripción y resumen con IA; de plantilla, lo que la plantilla necesita;
  duplicar copia las suyas. Pruebas: shared 1251, `list-features.spec` (6,
  incluida la migración), `templates.spec` con las funciones por plantilla,
  front 1058; E2E navegador 29/29 en escritorio y 27/27 en celular oscuro.
  Ayuda: guía `list-features`, sección en Aprende → Listas y campos y novedad.

- **2026-11-27 · v0.1.474** — **El período del tablero filtra todos los
  gráficos, recuadro al instante y columnas verticales** (sin migración;
  addendum ADR-S113). Reporte del usuario: en su tablero «Anualidades LIC —
  Panel» el selector de período de arriba no filtraba, el valor al pasar el
  mouse por un gráfico tardaba en aparecer, y no encontraba los gráficos
  verticales («una barra con su valor de ventas por mes»). No se leyó su
  tablero en producción (no hubo aprobación): se reprodujo con datos propios.
  Causas: (1) el período global sólo pisaba el período de los widgets que
  tenían `period.field_id` o `date_field_id`; un gráfico agrupado por mes, un
  KPI o una dona sin fecha propia quedaban con todos los registros; (2) los
  gráficos usaban el `title` del navegador (≈1 s, nada en táctil); (3) las
  columnas existían (`bar_orientation: 'vertical'`) pero escondidas dentro de
  «Barras». Arreglo: `widgetPeriodField` en shared (período propio → fecha →
  la fecha por la que agrupa → el desglose → la fecha elegida para la lista
  en `settings.period_fields`), botón «N widgets sin fecha» junto al período
  con la fecha sugerida por nombre, `useChartTip` (recuadro inmediato con el
  valor y la parte del total; táctil: primer toque muestra, segundo abre), y
  el tipo «Gráfico de columnas (verticales)» con «Cómo se dibuja» en
  tarjetas (agrupar por fecha lo pone en columnas). De paso: la ayuda decía
  que un gráfico por fecha no se abría al hacer clic (sí se abre, con los
  registros de ese mes). Pruebas: shared 1243 (14 de `period-field`), front
  (`ChartTip.test`, 4), `dashboards-bundle.spec` con el caso nuevo; E2E
  navegador 26/26 en escritorio y 21/21 en celular oscuro con el dedo.
  **Pendiente para el usuario**: en su tablero, tocar «N widgets sin fecha» y
  elegir la fecha de cada lista (o «Usar la fecha sugerida») una vez.

- **2026-11-27 · v0.1.473** — **Las listas de opciones vuelven a moverse con
  la rueda** (sin servidor ni migración; addendum ADR-S26). Reporte del
  usuario con captura: «el scroll dentro de desplegables no está funcionando»
  (la lista de meses de un campo de selección dentro de la ficha). Reproducido
  en el navegador: con la ventana del registro abierta la rueda no movía la
  lista (416 px de contenido en 224 visibles, scroll en 0); en la tabla sí.
  Causa: la ventana bloquea el scroll de la página con `react-remove-scroll`,
  que escucha `wheel`/`touchmove` en el documento y cancela lo que no esté
  dentro de su contenido; los desplegables se dibujan por portal en el `<body>`,
  fuera de la ventana, y en Radix el bloqueo vive en el overlay (ni el árbol de
  React los salva). Venía desde siempre en la ficha simple, el alta y los
  paneles laterales; se notó con la ficha diseñada en la ventana. Arreglo en
  `PopoverContent` (todos los desplegables): corta la propagación de
  `wheel`/`touchmove` en el propio desplegable y suma
  `overscroll-behavior: contain`, así al llegar al final no se mueve la ficha
  de atrás. Fuera del desplegable el bloqueo sigue igual. Pruebas:
  `popover.test.tsx` (3; las 2 de la rueda y el dedo fallan sin el arreglo) y
  E2E navegador 15/15 (ficha diseñada y simple, escritorio y celular con el
  dedo, la tabla, elegir la última opción guarda; 10/15 sin el arreglo).
- **2026-11-26 · v0.1.472** — **La ficha diseñada vuelve a abrir rápido**
  (sin migración; addendum ADR-S26). Pregunta del usuario: «siento que ahora
  el abrir la ficha de registro está un poco más lenta, revisa si al aplicarle
  un diseño de ficha personalizada la volvió más lenta o si solo es impresión
  mía». Se midió antes de tocar nada (navegador real, abrir un registro desde la
  tabla hasta que la ficha queda lista, red local y red lenta simulada): era
  cierto, ~50 % más lenta con una plantilla integrada. Causas: los gráficos de
  una plantilla integrada se pedían en una segunda vuelta al servidor, el
  código de la ficha diseñada se bajaba recién al llegar los datos, y el menú
  «Acciones» hacía 5 pedidos al abrir la ficha. Arreglado: el servidor arma la
  misma ficha con la misma función que el navegador y manda sus datos en el
  bundle; el código se baja antes; las acciones del menú se arman cuando la
  pestaña queda libre o al acercar el mouse. Números (primera / siguientes, en
  segundos): integrada 0,92/0,53 → 0,50/0,31 (red lenta 1,68/1,02 →
  1,04/0,58), diseño guardado 0,75/0,38 → 0,41/0,34, simple 0,43/0,34 →
  0,37/0,28. Queda: algunos pedidos de la ficha diseñada (resumen con IA,
  agentes, duplicados, cobros, firmas) siguen saliendo al abrirla, pero ya no
  frenan que se vea.
- **2026-11-26 · v0.1.471** — **La barra de la ficha dice qué hace cada
  botón** (sin servidor ni migración; addendum ADR-S26). Reporte del usuario
  con captura de la barra de la ventana del registro: no entendía para qué
  servía cada ícono, no salía nada al pasar el mouse y donde salía algo tardaba
  mucho (era el `title` nativo del navegador). «Tú dirás cómo» → se decidió:
  (1) tooltip propio de la app en todos los íconos de la barra, rápido (250 ms,
  al instante al pasar al de al lado) con nombre, para qué sirve y atajo; (2)
  sólo Seguir y Recordarme quedan como íconos y lo demás va a un menú
  «Acciones» con nombre y una línea de ayuda por acción, en grupos; (3) en el
  celular todo va en ese menú. Se aplicó a la ventana y la página, simple y
  diseñada. El E2E atrapó que el tooltip de «Diseñar esta ficha» quedaba
  abierto al abrir la ficha por enlace (el foco que pone la app contaba como
  «visible»): ahora con el teclado sólo sale al llegar con Tab. Ayuda
  (Aprende, guías, recorrido) y dos capturas (PDF, compartir con alguien de
  afuera) al día; novedad con carrusel. Queda: nada pendiente de este pedido.
- **2026-11-26 · conversación** — El usuario pidió «haz lo que falta» de
  v0.1.466-468 y planteó que al abrir un registro desde la lista se viera la
  ficha DISEÑADA en la ventana flotante («hasta ahora ese diseño casi no tiene
  uso»). Verificado: la ficha diseñada es opcional por lista
  (`record_layout: 'crm'`, ninguna plantilla la activa) y sólo se ve en la
  página del registro; la ventana flotante (`RecordDetailDrawer`) siempre
  muestra la ficha simple. **Aprobado** (las tres opciones recomendadas): (1)
  la ventana flotante muestra la ficha diseñada cuando la lista la usa (celular
  a pantalla completa; anterior/siguiente, página completa y cerrar; botones
  del registro en la barra; «Guardado»; aside de comentarios/actividad sólo si
  el diseño no los trae) con «Diseñar esta ficha» para administradores; (2) las
  listas NUEVAS desde una plantilla, la IA, un archivo o Airtable nacen con la
  ficha diseñada que encaja (ventas → Oportunidad, soporte → Ticket, contactos
  → Perfil, tareas → Tarea, resto → Resumen; en blanco sigue simple); (3) a
  las listas existentes se les SUGIERE una vez a cada administrador («Probar»
  sin guardar → «Usar este diseño» / «Ahora no»), sin cambiar nada para el
  resto. Plan: **v0.1.469** = los tres pendientes (SLA con el horario laboral
  de la empresa, filtros «próximos/últimos/hace más de N días», re-apuntar
  personas y equipos de los filtros al migrar una empresa); **v0.1.470** = la
  ficha diseñada en la ventana flotante. **Después preguntó** qué pasa con los
  campos que no están en la ficha diseñada: **aprobado** que al final aparezca
  una sección «Otros campos (N)» con los que el diseño no ubicó (casilla
  «Mostrar al final los campos que no están en el diseño», encendida de
  fábrica; lista «Campos sin ubicar (N)» en el editor; nunca en el portal), y
  que **plegada o abierta sea un ajuste de cada lista** («Cómo empieza:
  Plegada / Abierta», plegada de fábrica). Va en v0.1.470.
- **2026-11-26 · v0.1.470** — **La ficha diseñada en la ventana del
  registro** (sin migración; addendum ADR-S26). Lo aprobado en la
  conversación de este día: (1) la ventana flotante que abre la tabla muestra
  la ficha diseñada cuando la lista la usa — a pantalla completa en el
  celular, anterior/siguiente, página completa, acciones en la barra (o en un
  «…»), «Guardado» con autoguardado que se descarga antes de cerrar, panel de
  Comentarios/Actividad sólo si el diseño no los trae, y «Diseñar esta ficha»
  que abre el editor con ese registro y vuelve a él; (2) las listas que nacen
  de una plantilla del sistema, «Empezar fácil», el asistente/MCP, un archivo
  o Airtable arrancan con la ficha que les encaja (ventas → Oportunidad,
  soporte → Ticket, contactos → Perfil, tareas → Tarea, resto → Resumen; en
  blanco sigue simple); (3) a las listas que siguen simples se les sugiere
  UNA vez a cada administrador («Probar» sin guardar → «Usar este diseño» /
  «Ahora no», recordado en `memberships.settings.layout_hints`); (4) «Otros
  campos (N)» al final de la primera pestaña con lo que el diseño no ubica
  (sin los campos ocultos para el rol; nunca en el portal), con los ajustes
  «Mostrar al final los campos que no están en el diseño» (encendido) y «Cómo
  empieza: Plegada / Abierta» (plegada) por lista, y la lista «Campos sin
  ubicar (N)» en el editor. Para que la ficha entre en la carga inicial
  (llegó a 830/830 KB gzip), los diálogos de WhatsApp y SMS de la ficha se
  bajan al abrirlos (vuelve a 820). Verificado: shared 1224, front 1044,
  specs relacionados de la API 252/252, E2E navegador 60/60 de la ventana y
  18/18 de los diálogos de WhatsApp y SMS (escritorio claro y celular 390×844
  oscuro). **Para el usuario**: en sus listas de antes nada cambia solo; si
  administra una lista verá una vez la tarjeta «Esta lista se puede ver como
  ficha». Queda: nada pendiente de esta tanda; #122 sigue abierto sólo por la
  factura DIAN (pospuesta).
- **2026-11-26 · v0.1.469** — **Lo pendiente de v0.1.466-468** (sin
  migración; addenda ADR-S70, S33, S23 y S38). (1) **SLA con el horario
  laboral de la empresa** (G15): Configuración de la lista → SLA → Horario
  hábil elige el de la empresa o uno propio; lo guardado antes sigue con el
  propio y lo nuevo nace con el de la empresa; cambiar el horario o la zona de
  la empresa recalcula sólo los tickets ABIERTOS. (2) **Filtros de fecha con N
  días** (1-3650) y personalizado, con la línea del rango real; valen en la
  tabla, vistas, listas públicas, tableros, automatizaciones, colores y el
  filtro de ítems de los PDF (fuera: el período propio de los widgets y el
  selector de período del tablero). (3) **Migrar una empresa re-apunta las
  personas y equipos** de los filtros y condiciones (vistas, tableros,
  informes, campos, formularios, PDF y automatizaciones en todas las ramas);
  una automatización que pierde una condición llega pausada; bug latente de
  «Crear un registro» (`target_list` no se traducía) arreglado. (4)
  **Encontrado en el camino — regresión de Zod 4 (v0.1.465)**: un PATCH
  parcial rellenaba con valores de fábrica lo que no llegaba y los servicios
  lo mezclaban sobre lo guardado → guardar un ajuste borraba objetivos y
  avisos del SLA, campos visibles de la lista pública, bloques de un informe,
  el plan de los clientes de una agencia, y reseteaba copias, páginas legales
  y ayuda de la plataforma (sobre todo vía API y asistente). Arreglado con
  `partialPatch` + una prueba que recorre todos los esquemas; novedad para
  admins pidiendo revisar esos ajustes si los cambiaron en los últimos días.
  Fuera de alcance del re-apuntado: condiciones sobre relaciones, valores de
  acciones, plantillas guardadas y puntos de los cálculos de formularios.
  G15 sigue en el banco sólo para fórmulas y plantillas.
- **2026-11-25 · v0.1.468** — **Estado de cuenta del cliente + tabla de
  ítems con filtro** (idea J4, vista por el usuario en otra app; addendum
  ADR-S35; sin migración). (1) La tabla de ítems de un documento gana
  «Filtrar los ítems» («Mostrar sólo los ítems que…», el mismo editor de
  filtros de la tabla), guardado por `field_id`, aplicado en SQL con el ACL de
  quien genera; una regla rota se ignora con aviso y nunca rompe el PDF; los
  totales suman sólo lo que queda (vacío = $ 0). (2) Plantilla **«Estado de
  cuenta»** en la galería: facturas o cuotas pendientes del cliente (lo
  pendiente se deduce de las opciones del estado: no «pagada/anulada»; o el
  saldo > 0), ordenadas por vencimiento, con «Total pendiente». (3) Idea
  **«Manda el estado de cuenta cada mes»**: programada «para cada registro que
  cumpla» saldo > 0, correo con el PDF adjunto; si la lista no tiene la
  plantilla, «Crear el estado de cuenta» abre la galería en otra pestaña. (4)
  Asistente/MCP: `filter` por slug y opciones por etiqueta en la tabla de
  ítems. E2E 30/30 (escritorio y celular oscuro). La rama se mezcló con
  `origin/main` (v0.1.466) para resolver ahí el choque de la novedad y quitar
  J4 del banco. **Queda**: «vence en N días» con un N cualquiera (hoy los
  rangos fijos: próximos 7 o 30 días, este mes…), y los valores de un filtro
  sobre un campo Persona o Equipo no se re-apuntan al migrar una empresa (el
  campo sí).
- **2026-11-25 · v0.1.467** — **Horario laboral de la empresa + «Esperar hasta
  un día laborable» y «hasta el horario laboral»** (idea E8, vista por el
  usuario en otra app; addendum ADR-S47; sin migración). Ajustes → Horario
  laboral (lo ve todo el equipo, lo cambia el admin): días con uno o varios
  tramos, país de los festivos (los 33 de la agenda) y regionales, vista previa
  con la hora real de la empresa. De fábrica: lunes a viernes 8:00–17:00 y los
  festivos del país de la zona horaria (Colombia si no). Dos modos nuevos de
  «Esperar» en el motor, el editor, «Probar», el historial, el asistente/MCP y
  «Describir con IA». **Decisiones de diseño**: cambiar el horario o la
  zona RECALCULA las esperas en curso (y al reanudar se revisa otra vez con
  el horario de ahora); sin festivos disponibles se calcula sin ellos y se anota (nunca se traba). **De
  paso**: «Continuar sólo si…» se salteaba cuando la espera no hacía falta;
  ahora decide siempre. **Queda**: que el SLA de la mesa de ayuda use este
  horario (G15 en `docs/ideas.md`). E8 salió del banco.
- **2026-11-25 · v0.1.466** — **Automatizaciones: «Comprobar y detener» y
  «Agregar un comentario»** (ideas E9 y E10; addendum ADR-S47; sin migración).
  (1) `stop_unless`: reglas por slug como el «Si / sino», sobre el registro
  como lo dejaron los pasos anteriores; si no se cumplen la corrida termina sin
  ser una falla (éxito, sin Problema, el historial dice qué regla no se
  cumplió); en un bucle corta sólo ese vinculado y en una rama detiene todo;
  exento de «Si este paso falla». (2) `add_comment`: texto con variables y
  menciones, nota interna o visible para el cliente, en el registro o en el
  vinculado; queda firmado «Automatización «<nombre>»» (`user_id` 0 + la
  marca `metadata.automation`, reservada al servidor), no se edita, lo borra
  un administrador o quien puede editar el registro, y **nunca dispara
  «Cuando se agrega un comentario»**. Asistente/MCP con los dos pasos.
  **Encontrado en el camino**: migrar una empresa le ponía la persona de
  respaldo a los comentarios sin persona (también las respuestas automáticas
  de la mesa de ayuda); ahora siguen sin persona y la marca apunta a la
  automatización nueva. De paso, el número de los filtros ganó su
  `aria-label` («Valor»). E9 y E10 salen de `docs/ideas.md`. En el
  E2E la empresa 1 del slot 1 estaba en trial (tope de 3 automatizaciones) y
  se pasó a `enterprise` para la prueba.
- **2026-11-25 · conversación** — Publicada y verificada **v0.1.465** (Zod 4):
  zip, sha256, `install.sh` y el paquete de n8n; queda completa la tanda del
  2026-11-19 y se le mandó el reporte de v0.1.458 a v0.1.465. El usuario mostró
  el menú de acciones de automatización de OTRA app («me parecieron
  interesantes»). Comparadas una por una: ya existen esperar (tiempo o hasta una
  fecha), si/entonces/si no (y «Según el valor de…»), en el registro
  relacionado («Repetir por cada vinculado»), solicitud HTTP, correo, notificar
  a usuarios, crear registro, actualizar campos y enviar documento (correo +
  «Adjuntar PDF»). Faltan y se anotaron en `docs/ideas.md`: **E8** horario
  laboral de la empresa + esperar hasta un día laborable / el horario laboral,
  **E9** paso «Comprobar y detener», **E10** acción «Agregar un comentario» y
  **J4** estado de cuenta (plantilla + filtro en la tabla de ítems). «Enviar
  mensaje a una bandeja de entrada» no se propone (ADR-S69: la app no es un
  chat). El usuario respondió «Sí, hazlas todas»: se reparten en v0.1.466
  (E9 + E10), v0.1.467 (E8) y v0.1.468 (J4).
- **2026-11-19 · v0.1.465** — **Migración a Zod 4** (último ítem de la tanda
  aprobada el 2026-11-19; addendum ADR-S38; sin migración de base). Zod 3.25 →
  4.6 en shared, API y front (~90 archivos; se hizo SIN agentes en paralelo,
  como estaba planeado). Se fueron `zod-to-json-schema` (el JSON Schema de las
  herramientas de la IA, el MCP, los agentes y el OpenAPI sale de
  `z.toJSONSchema` por `apps/api/src/common/zod-json-schema.ts`, que mantiene
  `additionalProperties: false`) y `@hookform/resolvers` (sin uso). Sale
  `GHSA-mrhx-c7xc-m3w5` de `ignoreGhsas`. Cambios de comportamiento de Zod 4
  y cómo se resolvieron, en el addendum: `.default` de objetos y arreglos →
  `.prefault` (~325), `z.record(V)` → `z.record(z.string(), V)`, records con
  clave de enum → `z.partialRecord`. **Encontrado en el camino**: en el
  navegador Zod 4 prueba `new Function` y la CSP lo prohíbe → violación de la
  política en cada pantalla; se apaga con `z.config({ jitless: true })` en
  `apps/web/app/lib/zodSetup.ts`, PRIMER import de las tres entradas (app,
  portal, tablero público), y las pruebas de pantallas del CI ahora fallan con
  cualquier violación de CSP. **Costo medido**: +14 KB gzip en el arranque
  (login 262 → 276, app 811 → 824; presupuesto subido a 285/830 con el motivo
  en `check-bundle-size.mjs`). **Ganancia medida** en el servidor: una
  automatización de 14 pasos se valida en 8 µs (antes 537) y la query del
  listado en 3 µs (antes 17). Las páginas públicas siguen sin Zod.
  **Con esto la tanda del 2026-11-19 (v0.1.455-465) queda completa.**
  Siguen pendientes del lado del usuario: confirmar los modelos de IA de
  v0.1.456, el chequeo de Redis, `NPM_TOKEN` para publicar el paquete de n8n
  y el proveedor para la factura electrónica DIAN (G8, pospuesta).
- **2026-11-19 · v0.1.464** — **Informes con bloques de varias listas** (J1;
  ADR-S114; migración **0142**: tabla `reports` con RLS y `report_id` en
  `dashboard_subscriptions` con CHECK «tablero o informe»). Un documento en
  orden (título, texto, datos —indicador, gráfico, tabla, dinámica,
  pronóstico— de CUALQUIER lista, columnas de 2-3 datos, separador, salto de
  página) que se calcula con el motor de los tableros en un pedido (ACL, zona
  horaria, bloque roto aislado), con período y comparación del informe que
  pisan los de cada bloque. Editor a pantalla completa con la vista en vivo,
  descarga en **PDF** (hilo de PDF, tipo `report`) y **Excel** (portada + una
  hoja por bloque; escritor nuevo `buildXlsxWorkbook` en shared) y envío
  programado por correo con el mismo motor de ADR-S50 (el correo dice «Ver el
  informe» y lleva el PDF). Pestaña **Informes** en Tableros y sección en el
  panel lateral. Un bloque de una lista que quien mira no ve dice «No tienes
  acceso a esta lista.» (no calcula ni manda sus campos). Decisiones: objeto
  aparte de los tableros; la fuente de envíos de informes se registra al
  arrancar para no armar un ciclo de inyección; borrar es definitivo (sin
  papelera) y en cascada con sus envíos; sin módulo del plan propio. Migrar
  una empresa los lleva re-mapeados con los envíos pausados.
  De paso, la fila «Antes» de un indicador o del pronóstico en el Excel y el
  CSV decía «Antes (1–19 nov 2026 vs. 1–19 oct 2026)» (arrastraba la
  comparación completa desde v0.1.462): ahora dice sólo la ventana anterior.
  Pendiente: sin papelera; no hay plantillas de informes ni
  herramientas del asistente/MCP para leerlos o proponerlos (`list_reports`,
  `propose_create_report`) — candidatos para una versión siguiente. En el E2E
  el puerto 5182 del slot 2 lo tenía un vite de otro worktree: se probó con un
  vite propio en el 5192 contra el API del slot; la empresa 1 del slot estaba
  en el límite de 500 registros del trial y se subió de plan durante la prueba
  (se restauró al terminar).
- **2026-11-19 · v0.1.463** — **«Describe la automatización y la armo» en el
  editor** (E7; addendum ADR-S21 y ADR-S47). Sin migración. «Describir con IA»
  en el índice de automatizaciones (`?ai=1` abre el diálogo en el editor nuevo)
  y en la barra del editor; «Pedir un cambio con IA» si la automatización ya
  existe o el editor tiene pasos o un disparador elegido. El resultado se carga
  en el editor SIN guardar, con resumen, «qué cambió» (`describeVersionChanges`),
  avisos y «Deshacer». Servidor: `AutomationDraftService` en segundo plano
  (Redis 1 h, el navegador pregunta cada 1,5 s), UN pedido de la cuota con la
  resolución de siempre, herramienta única `submit_automation` validada por el
  MISMO constructor de `propose_create_automation` (`buildAutomationDraft`,
  extraído), un reintento con los errores, lo que falta se avisa y la deja
  pausada, secretos tapados al ir y repuestos al volver, bitácora
  `automation.ai_draft` sin el texto. Diálogo a pedido (chunk de 4,9 KB gz; la
  app sigue en 810/820). De paso, el resumen del asistente nombra el campo de
  «Según el valor de…». **Pendiente / dudas**: el estado «la IA está
  disponible» se cachea 30 s en el navegador (si la apagan en otra pestaña, el
  botón sigue activo hasta entonces y el servidor responde 503 con el motivo,
  que el diálogo muestra); el disparador heredado `field_changed` no está en el
  enum de `submit_automation` (el de `propose_create_automation` tampoco); el
  resumen puede mostrar `[oculto]` en la etiqueta de un webhook cuya URL lleva
  un secreto (la automatización devuelta no lo lleva); el simulador
  `fake-anthropic.mjs` sólo cubre selección + correo + espera.
- **2026-11-19 · v0.1.462** — **Comparar períodos en los tableros + pronóstico
  de ventas** (J2 + J3; ADR-S113; sin migración). «Comparar con…» en cada
  widget (período anterior, año pasado o un rango; «hasta el mismo día»;
  «menos es mejor») y «Comparar» del tablero que lo pisa en todos, calculado
  en el servidor en el MISMO bundle con los filtros, el ACL y la zona horaria
  (savepoint por comparación: si falla, el widget sigue y lo dice). Indicador y
  medidor con la variación, barras con la barra de antes, dona/embudo por fila,
  línea/área con el período anterior completo punteado y alineado por
  posición, tabla y dinámica con «Antes» y «Variación». Widget nuevo
  **Pronóstico de ventas** (monto × probabilidad de la etapa por
  semana/mes/trimestre, sugeridas por el nombre, con meta y comparación; la
  plantilla «Embudo de ventas» lo trae; tocar un período abre esos negocios).
  La comparación viaja al PNG, CSV, correo, PDF y enlace público; el
  asistente/MCP propone `compare` y `forecast`. Reglas puras en
  `packages/shared/src/dashboard-report/compare.ts` y `forecast.ts`.
  Decisiones: los gráficos por categorías comparan los MISMOS grupos (el total
  de antes viene del servidor con todos); con «Desglosar por» no se compara (se
  dice); el pronóstico compara contra el período anterior completo.
  Pendiente/dudoso: con «hasta el mismo día» el período actual cuenta lo que
  tiene fecha futura dentro del período (un negocio que cierra el 25 suma hoy,
  día 19) y el anterior se corta en el mismo día, así que un mes con muchos
  negocios a futuro se ve «mejor» de lo que va (es lo que ya hacía el
  indicador sin comparar); comparar con «Desglosar por» quedó fuera.
- **2026-11-19 · v0.1.461** — **Lo que hace una automatización se ve al
  momento + foco al crear una subtarea desde el menú** (pulido; addendum
  ADR-S06; sin migración). El realtime ignoraba 2,5 s todo aviso de una lista
  que la pestaña acababa de cambiar (v0.1.253) y se comía el de la
  automatización que esa edición disparaba (checklist completo → aprobación y
  estado: la ficha no lo mostraba hasta recargar). Ahora cada aviso lleva su
  origen (`tab:<id>` por el encabezado `X-Rt-Origin` de cada pestaña,
  `request` para API/MCP/formularios, `job:<cola>` para BullMQ, `system`) y la
  pestaña ignora SÓLO su propio eco; avisos de orígenes distintos juntados en
  la ventana de 1 s salen sin origen (nadie los ignora). «Crear subtarea» del
  click derecho perdía el foco del título (iba a «Cerrar»): el menú abre el
  alta en el tick siguiente y el alta enfoca el título al abrirse; mismo
  arreglo en los menús de columna y tarjeta del kanban. Pendiente/dudoso: un
  `fetch` crudo que cambie registros sin pasar por `lib/api.ts` no manda el
  encabezado y su eco recargaría la lista una vez de más (hoy no hay ninguno);
  el bundle de la app queda en 810 de 820 KB gz.
- **2026-11-19 · v0.1.460** — **Varias ramas, preguntarle a la IA y «Si este
  paso falla»** (E2 + E3; addendum ADR-S47). Sin migración: la corrida suma el
  estado `with_errors` («Con errores», ámbar) que NO abre Problema. Paso
  `switch` («Según el valor de…»: campo por id o variable, hasta 12 ramas +
  «En otro caso», gana la primera), paso `ask_ai` (`AutomationAskAiService`
  con la resolución/cuota de ADR-S21, respuesta validada a
  `{{respuestas.<nombre>.texto|valor|<dato>}}`, guardar en un campo, «Probar»
  sin llamar a la IA) y `on_error` en cada paso (detener / seguir /
  reintentar 1-3 con 3-10-30 s / otros pasos con `{{error.*}}`). Reglas en
  `packages/shared/src/schemas/automation-control.ts`; el árbol en
  `automation-flow.ts` (`flowChildLists`) y lo recorren motor, editor,
  lienzo, historial, versiones, asistente/MCP, secretos y migración.
  **Cambio de comportamiento a recordar**: sin «Si falla» configurado, un
  paso que falla DETIENE la corrida (antes seguían los de abajo). Lo
  atraparon dos tests viejos (`whatsapp-web.spec` «flujo inactivo» e
  `incidents.spec` «savepoint»), ajustados. Reintentar duerme en el worker
  (hasta ~43 s, sin transacción abierta: cada acción va en la suya). El E2E
  atrapó que `fromAutomation` (editor) perdía `on_error` al reabrir (y
  guardar lo borraba): arreglado con test. **Pendiente**: subflujos (E3);
  los valores de una rama que comparan contra ids de PERSONAS no se re-mapean
  al migrar una empresa; el campo con la IA manda TODOS los campos legibles
  (no se eligen) salvo los que parecen secretos — el filtro por nombre
  (`clave`) también deja afuera p. ej. «Palabra clave». Al integrar el
  bundle inicial dio 821/820 KB gz: `useAiAgents` importaba todo
  `automationMeta` sólo para registrar los nombres de los agentes; se
  mudaron a `automations/agentNames.ts` y la app bajó a 810/820 KB gz.
- **2026-11-19 · v0.1.459** — **Google Sheets sincronizado con una lista** (G3,
  ADR-S112). La conexión de Google Sheets suma «Sincronizar con una lista»
  (Integraciones → Google Sheets): pegar el enlace, elegir la pestaña, la lista,
  la clave (columna «ID» que escribe la app o un campo «Sin repetidos»), el
  mapeo (campo existente, crear uno o no sincronizar), el sentido (hoja → app,
  app → hoja, los dos), qué hacer al borrar en cada lado y cada cuánto. Motor
  con instantáneo por celda: en los dos sentidos sabe qué lado cambió; si
  cambiaron los dos, gana la app y se anota el conflicto. De la app a la hoja
  sale a los pocos segundos y escribe sólo las celdas que cambiaron (RAW). La
  primera carga no dispara automatizaciones; las siguientes sí. Límite del plan,
  solo-lectura y módulo `integrations` respetados; autorización vencida → un
  Problema que se cierra solo. Migración 0141 (`sheet_syncs`,
  `sheet_sync_rows`, RLS). No viaja al migrar una empresa (se avisa). Bug del
  E2E arreglado: el mapeo se sugería antes de cargar los campos de la lista
  (todo «Crear campo») — ahora espera. Tests: sheet-sync 18, plan 11, shared 5,
  front 3; E2E 43/43 contra el Sheets simulado.
  **Pendiente**: probarlo con una planilla real de Google (el sandbox no llega
  a sheets.googleapis.com). Para probar en dev: `node scripts/dev/fake-sheets.mjs`
  y levantar el slot con `GOOGLE_SHEETS_API_URL=http://127.0.0.1:9931`
  (`slot.sh` no lo pasa solo). G3 sale de `docs/ideas.md`.
- **2026-11-19 · v0.1.458** — **Importar una base completa de Airtable** (G5,
  sólo Airtable; ADR-S111). «Nueva lista → De Airtable» (y desde una carpeta
  y la bienvenida) → `/lists/new/airtable`: token personal de Airtable
  (`data.records:read` + `schema.bases:read`) verificado al conectar, que NO
  se guarda en la base (Redis cifrado con `SECRETS_KEY`, 2 h, se borra al
  terminar/cancelar/cortarse); lectura de la base en segundo plano; revisión
  con tipos, título, lo que queda fuera y los límites del plan ANTES de crear;
  importación en segundo plano con avance (100 por página, ~4,5 pedidos/s,
  429 con Retry-After), listas por el motor de plantillas, una relación por
  vínculo, adjuntos opcionales al módulo de archivos, fórmulas como valor
  fijo, número automático conservado, sin automatizaciones, una a la vez por
  empresa. Módulo `integrations` del plan; `manage_lists` + `manage_fields` +
  `create_records`. Sin migración. Doble de desarrollo
  `scripts/dev/fake-airtable.mjs` (puerto 4896, `AIRTABLE_API_URL` sólo fuera
  de producción; `slot.sh` lo exporta). Ayuda, Aprende y novedad al día; G5
  queda en ideas con Notion, ClickUp, Trello y monday. Tests: shared 17,
  API 10, front 4 — E2E 49/49 (escritorio claro y celular oscuro). **Queda**:
  la importación corre dentro del proceso del API (no en una cola): un
  reinicio la corta y la pantalla lo dice a los 10 minutos; si se vuelve un
  problema con bases grandes, pasarla a BullMQ. No probado contra Airtable
  real (el sandbox no llega a api.airtable.com). **Numeración**: Airtable
  terminó antes que las otras entregas de la tanda y salió como v0.1.458; las
  que siguen corren su número (automatizaciones parte 2, Sheets, describir la
  automatización, períodos y pronóstico, informes, pulido y Zod 4 se publican
  en el orden en que terminan).
- **2026-11-19 · v0.1.457** — **Campos que aparecen según otros y campos de
  sólo lectura por rol** (A7 + C4; ADR-S110; sin migración). «Mostrar sólo
  si…» por campo en `field.config.show_if` (por `field_id`, hasta 10 reglas);
  una sola lógica en `packages/shared/src/field-types/field-visibility.ts`
  (`fieldsHiddenByCondition`, en cascada) para navegador y servidor. Sólo
  lectura en `readonly_field_ids` del acceso de cada rol, persona y equipo
  (`lists.settings.permissions`); la lista viaja con
  `my_access.readonly_field_ids`. Reglas: un campo oculto por su condición no
  es obligatorio pero su valor no se borra; un campo de la condición en la
  papelera deja de aplicar sin perder la regla; el sistema y el admin escriben
  los de sólo lectura; el MISMO valor no es un cambio. Bugs de paso: el bundle
  de la ficha sembraba la caché de la lista sin recortar los ajustes ni
  `my_access`; pegar con una celda bloqueada fallaba la fila entera; import y
  portal pedían el «obligatorio si…» de un campo oculto. Pendiente: por persona
  y por equipo el nivel por campo se guarda y aplica pero sólo se configura por
  API o el asistente/MCP (la interfaz lo ofrece por rol); la condición no aplica
  en formularios públicos ni en el portal (deciden con su diseño).
- **2026-11-19 · v0.1.456** — **IA en el día a día** (F1 + F2 y las mejoras
  de agentes; ADR-S109). «Resumir con IA» en la ficha (modal, página y bloque
  «Resumen con IA» de la ficha diseñada; caché de 7 días por huella), «Escribir
  con IA» en la descripción («/» y botón «IA» al seleccionar), «Sugerir
  respuesta» en los comentarios (borrador que nunca se envía solo), «Pedir al
  agente» desde la ficha con el estado en vivo y agente en lote (hasta 200, de a
  3, con vista previa de topes y cuota). Misma clave, modelo, esfuerzo, cuota y
  consentimiento que el asistente; sólo viaja lo que la persona ve; invitados y
  portal, nada. Migración **0140** (`ai_agent_batches`, RLS +
  `ai_agent_runs.batch_id`). Bugs del E2E arreglados: el «- » de una lista
  viajaba al reescribir; el error de una corrida de agente salía con el JSON
  del SDK; la vista previa de lo escrito no tenía formato. **Decisión a
  confirmar con el usuario**: escribir y responder usan el modelo rápido de la
  misma clave (como los campos con IA); el resumen, el del asistente. Pendiente:
  un lote queda «corriendo» si una corrida se cuelga en el worker y nadie abre
  el lote (se cura al abrirlo). El proveedor simulado
  (`scripts/dev/fake-anthropic.mjs`) responde ahora resumen, escribir, responder
  y un agente con herramientas.
- **2026-11-19 · v0.1.455** — **Disparadores «empieza a cumplir una condición»
  y «se sube un archivo»; acciones «Avisar en la app», «Asignar por turno» y
  «Copiar a otra lista»** (E1 + E2; addendum ADR-S47). Migración **0139**
  (`automation_matches`, RLS): la transición «no estaba → está» la decide un
  `INSERT … ON CONFLICT DO NOTHING RETURNING`; revisión cada 15 min
  (`match:<id>`) para lo que entra por el paso del tiempo; línea de base sin
  disparar al crear/activar/cambiar la condición. Aviso nuevo `automation`
  (push de fábrica, correo apagado). Turnos con contador en Redis
  (`autorr:<tenant>:<auto>:<paso>`) o «menos abiertos» con el criterio de «Mi
  trabajo»; `editorsOf` ahora exige ver Y editar. Copia con
  `autoMapCopyFields` + valores a mano + vínculo en cualquier sentido. Reglas
  en `packages/shared/src/schemas/automation-extras.ts`; editores en
  `ExtraAutomationParts.tsx`; asistente/MCP en `automation-extras-ai.ts`.
  Queda de E2: «preguntarle a la IA» dentro de una automatización.
  **Bug de prueba encontrado**: el conteo de «menos abiertos» agrupaba por una
  expresión con un parámetro distinto en SELECT y GROUP BY (Postgres lo
  rechaza): se agrupa por posición.
- **2026-11-19 · conversación** — Publicada y verificada v0.1.454 (zip,
  sha256, install.sh y n8n). El plan aprobado el 2026-11-18 quedó completo
  salvo G8: el usuario dejó la facturación DIAN para después ("Ok dejalo
  para después") y pidió qué más puede seguir del banco de ideas; se le
  propuso una tanda nueva desde `docs/ideas.md` y la aprobó COMPLETA ("Me
  gustaron todas estas que comentas. Hazlas"). Plan por versiones: v0.1.455
  automatizaciones parte 1 (disparadores «empieza a cumplir una condición» y
  «se sube un archivo»; acciones avisar en la app, asignar por turno, copiar a
  otra lista), v0.1.456 IA en el día a día (resumen del registro, escribir con
  IA, pedir al agente, agente en lote), v0.1.457 campos que aparecen según
  otros (A7) + campos de sólo lectura por rol (C4), v0.1.458 automatizaciones
  parte 2 (preguntarle a la IA, ramas según el valor, qué hacer si un paso
  falla), v0.1.459 «describe la automatización y la armo», v0.1.460 Google
  Sheets en los dos sentidos, v0.1.461 importar de Airtable, v0.1.462
  comparar períodos + pronóstico, v0.1.463 informes, v0.1.464 pulido
  (realtime de la ficha, foco de subtarea), v0.1.465 Zod 4. Las tres primeras
  se hacen en paralelo en worktrees (slots 1-3; migraciones 0139-0141) y se
  integran en orden; cada una deja sus textos de docs en `docs/pending/`.
  Siguen pendientes de su lado: el chequeo de Redis y `NPM_TOKEN`.
- **2026-11-19 · v0.1.454** — **La plataforma le cobra a la agencia** (I3,
  ADR-S108 addendum; decisión del usuario «las dos»). Migración 0138:
  `plans.agency_included_clients/agency_extra_usd/agency_extra_cop` (NULL en
  incluidas = todas sin extra), editables en Plataforma → Planes → «Para
  agencias» (columna «Agencias»); trato propio por agencia en su ficha →
  Agencia → «Lo que paga a la plataforma»
  (`tenants.settings.agency.included_clients/extra_usd/extra_cop`; el PATCH
  de la plataforma ahora MEZCLA `agency_settings` con lo guardado). Cuentan
  las empresas sin archivar ni pausar. Reglas puras en
  `shared/schemas/agency-platform.ts`; `PaymentsService.config(tenantId)` y el
  checkout cobran base + extras × valor (sin valor por extra en una moneda →
  `plan_not_sellable` con el motivo). La renovación de Mercado Pago se ajusta
  sola (`syncAgencyRenewal` → `PUT /preapproval/{id}`) al crear, pausar o
  reactivar un cliente y al cambiar el plan o el trato, más la revisión de cada
  hora (`registerBillingTick`, en `payments/billing-ticks.ts` para cortar un
  import circular). Front: «Para agencias» y la columna en Planes, el trato y
  el total en vivo en la ficha, el desglose en Ajustes → Suscripción
  (`AgencyPlanBreakdown`), la tarjeta «Tu plan» con «Ver y pagar» en la consola
  de la agencia y el aviso de extra al crear un cliente. Ayuda: guía `agency` y
  Aprende → consola («Lo que paga una agencia»); sin novedad (es de agencias y
  del operador). **Con esto I3 queda completo** y sale de `docs/ideas.md`.
  Tests: `agency-platform-billing.spec` (6: precio sin pausadas ni archivadas,
  pago por período con las extras, no vendible sin valor por extra, trato
  propio que se mezcla, renovación ajustada al cambiar las empresas y el PUT de
  Mercado Pago) + `agency-platform.test` en shared, suites relacionadas
  139/139 — E2E navegador 25/25 en escritorio y 25/25 en celular oscuro contra
  el Mercado Pago simulado (plan con 2 incluidas, la tercera empresa que suma
  la extra con aviso al crearla, Suscripción con el desglose, checkout de 3
  meses por 714.000 con la referencia del monto, trato propio que en vivo
  vuelve a la base y la agencia lo ve). **Sigue**: G8 DIAN (espera proveedor y
  credenciales); de §0 de `docs/ideas.md` quedan además Make y Zapier (G2) y el
  resto de E1/E2.
- **2026-11-19 · v0.1.453** — **Débito automático para los clientes de la
  agencia** (I3, ADR-S108 addendum). `agency_billing.online.debit` (sólo con
  Mercado Pago o PayPal: `agency_debit_provider`). `AgencyDebitService`: un
  plan de suscripción manejado por plan de la agencia y conexión
  (`provider_refs.agency_plan_id`, fuera de los listados de la empresa, 400
  `plan_managed_by_agency` al editarlo); `SubscriptionsService.createForAgency`
  cuelga la suscripción del registro del cliente en «Empresas cliente», con el
  valor del cliente y arranque dos días antes del «pagado hasta»; vuelta por
  `/api/v1/public/agency-pay/debit/:reference` → Suscripción con `?debito=1`.
  Una viva por cliente (409 `agency_debit_exists`; una por autorizar se
  reemplaza), armada por la agencia o el cliente, cancelable desde los dos
  lados; bitácora `agency.debit_start/cancel`. Cada cuota pasa a
  `agency_payments` con `subscription_charge_id` (migración 0137, único
  parcial: una vez aunque el aviso se repita) y no se deshace. `reconcileClient`
  y el tic: período/moneda/plan quitado → cancela; valor → PATCH en el
  proveedor (una por autorizar se cancela); empresa fuera de la agencia →
  cancela. Mientras cobra, sin «por vencer» ni links y sin «Pagar ahora».
  **Límite**: un reembolso no descuenta el período solo (se corrige «Pagado
  hasta» a mano; está en la guía). Sin novedad (es de agencias). Tests: `agency-debit.spec` (5) + suites relacionadas 107/107 y
  51/51, front 951; E2E navegador 35/35 en escritorio y 36/36 en celular oscuro
  contra el Mercado Pago simulado (ofrecer, armar, autorizar y volver, cuota
  registrada una vez, cancelar desde el cliente, activarlo él con otro correo,
  volver sin autorizar). **Sigue** v0.1.454 (cobro de la plataforma a la
  agencia). **Pendientes del usuario**: Redis, `NPM_TOKEN`, DIAN y usuario
  propio para la app (sin cambios).
- **2026-11-19 · v0.1.452** — **La agencia cobra en línea a sus clientes**
  (I3, ADR-S108 addendum). `agency_billing.online` (`connection_id` de una
  conexión de cobro del EQUIPO de la agencia, `client_can_pay`, `auto_link`);
  un PUT sin `online` lo conserva (`keepOnline`). Lista «Empresas cliente»
  armada con el motor de plantillas (`AgencyClientsListService`,
  `tenants.agency_record_id`, marca `agency_clients_of` con candados en lo que
  escribe la agencia), sincronizada al cambiar plan/pago/link y en el tic.
  Cobros en `agency_charges` (migración 0136, RLS por la agencia): un link por
  N meses con `CollectionsService.createForAgency`, uno pendiente por cliente
  (candado; igual se reusa, distinto anula el anterior), creado por la agencia,
  por el cliente (`POST /workspaces/current/agency-billing/pay`) o por el aviso
  de vencimiento. `onLinkPaid` → `applyPaymentInTx` una sola vez (fila del
  cobro bloqueada), correos a los dos; pago tardío también se registra; un pago
  en línea no se deshace (409 `agency_payment_online`). Vuelta del checkout
  (`/api/v1/public/agency-pay/:reference`) que pregunta al proveedor y lleva a
  Suscripción con `?pago=1`. **Bugs atrapados en el E2E**: la app abría a
  veces la empresa de un cliente (las membresías no tenían orden: ahora las
  propias primero), la franja de solo lectura seguía tras pagar (se refresca
  la sesión) y «¡Pago recibido!» llegaba una consulta tarde. **La división
  creció**: v0.1.453 débito automático para los clientes de la agencia,
  v0.1.454 cobro de la plataforma a la agencia. **Atrapado por el CI del PR**:
  `merge-plan.spec` exigía clasificar `tenants.agency_record_id` — fusionar el
  registro de una empresa cliente queda bloqueado (`BLOCKING` con
  `tenantColumn: 'agency_id'`). Sin novedad (es de agencias).
  Tests: `agency-charges.spec` (6), suites relacionadas 93/93, front 951,
  shared 1049; E2E navegador 40/40 en escritorio y 41/41 en celular oscuro
  contra el Mercado Pago simulado. **Pendientes del usuario**: Redis,
  `NPM_TOKEN`, DIAN y usuario propio para la app (sin cambios).
- **2026-11-19 · v0.1.451** — **La agencia le cobra a sus clientes, primera
  parte** (I3, ADR-S108 addendum). Planes de la agencia en
  `tenants.settings.agency_billing` (hasta 20: nombre, valor, moneda, período
  1/3/6/12, `limits_plan` entre los que el operador le habilita en
  `settings.agency.client_plans`, activo; gracia, aviso y si avisar al
  cliente); el plan elegido se copia al cliente (`settings.agency_plan`, valor
  ajustable por cliente) y la fecha va en `tenants.agency_paid_until`
  (migración 0135, con `agency_payments` y RLS por la agencia). Pagos a mano con
  el período encadenado (desde la fecha o desde hoy si venció), sólo el último
  se deshace. Acceso `agency_unpaid` en `agencyClientAccess` y
  `agencyAccessSql` (todos los caminos). Avisos antes/al vencer/al cortar con
  dedup en Redis. Pantallas: «Planes para tus clientes», resumen de la
  consola, «Plan y pagos» por cliente, Ajustes → Suscripción del cliente y
  aviso arriba 10 días antes; montos con `parseLooseAmount` (atrapado en el
  E2E: «1.500.000» no pasaba con el lector del formato regional). Bitácora
  `agency.billing|client_billing|payment|payment_undo`. **La división creció**:
  v0.1.452 cobro en línea con la cuenta de la agencia (necesita una lista
  «Empresas cliente» propia en la agencia porque los links de pago cuelgan de
  un registro), v0.1.453 cobro de la plataforma a la agencia. Sin novedad (es
  de agencias). Tests: `agency-billing.spec` (4), 7 de shared, suites
  relacionadas 161/161, RLS 8/8; E2E navegador 33/33 (escritorio y celular
  oscuro). **Pendientes del usuario**: Redis, `NPM_TOKEN`, DIAN y usuario propio
  para la app (sin cambios).
- **2026-11-19 · v0.1.450** — **La marca de la agencia en sus clientes** (I3,
  ADR-S108 addendum). Interpretación de «sólo la de la agencia»: la app que ve
  el EQUIPO del cliente (riel, nombre, logo, colores, pestaña, manifiesto de la
  app instalable con la llave firmada `?b=`, correos de su cuenta, contacto de
  la Ayuda) lleva la marca de la agencia; lo que ven SUS clientes conserva la
  marca propia de la empresa. Pantalla de entrar por el subdominio/dominio del
  equipo del cliente con la marca de la agencia (el del portal, con la propia).
  Una sesión abierta en el dominio de la agencia sirve para sus clientes
  (`membershipsOf`, guard, OAuth del MCP) y los enlaces de la app de un cliente
  salen por el dominio de la agencia si responde. Consola de la agencia: «Lo
  que ven tus clientes» (`GET/PUT /agency/support`, bitácora `agency.support`).
  Ajustes → Marca del cliente explica que su marca es para sus clientes y
  oculta barra lateral y barras del teléfono. **Atrapado en el E2E**: el título
  del panel y la barra del celular mostraban el nombre de app PROPIO del
  cliente (el de sus clientes) y las iniciales del riel salían de la empresa,
  no de la agencia; y los correos de cuenta de alguien de la agencia que había
  entrado a un cliente podían tomar la marca de ese cliente. Sin migración ni
  novedad (es de agencias). Tests: `agency-brand.spec` (7), 3 de shared, 1 del
  front; suites relacionadas 211/211; E2E navegador 32/32 (escritorio, celular
  oscuro). **Pendientes del usuario**: Redis, `NPM_TOKEN`, DIAN y usuario
  propio para la app (sin cambios).
- **2026-11-18 · v0.1.449** — **Modo agencia, primera parte** (I3, ADR-S108).
  Decisiones del usuario: la agencia cobra a su cliente con su pasarela; la
  plataforma cobra a la agencia «las dos» (plan base con N empresas incluidas +
  valor por cada extra); acceso «con rastro» (recomendado); marca «sólo la de la
  agencia» (recomendado). Migración 0134 (`tenants.is_agency`, `agency_id` con
  `RESTRICT`, `agency_paused_at`, `memberships.via_agency`, CHECK). Acceso del
  cliente que sigue a la agencia en `tenantAccess` (`agency_paused`, `agency`)
  y `agencyAccessSql` en el guard, tokens, formularios, agenda, webhooks,
  automatizaciones y facturación. Entrar como admin `via_agency` revalidado en
  cada pedido, `agency.access` una vez por hora en la bitácora del cliente; no
  ocupa usuarios ni se quita desde el cliente; dejar de ser admin de la agencia
  o desvincular borra esos accesos. Consola `/agency` (crear con plan y tope,
  invitar al admin, entrar, renombrar, pausar). Checkout del cliente 403
  `agency_managed`, Suscripción dice que la maneja la agencia, sin avisos de
  prueba/vencimiento. Plataforma: «Es una agencia», plan de los clientes, tope,
  pasar a una agencia y quitar de ella; insignias y `?agency=`. **Bug
  encontrado por el test**: el conteo de clientes por agencia en la consola
  daba siempre 0 (la clave bigint llegaba como texto). Guía de ayuda `agency`
  y pantalla `agency` (sin novedad: lo enciende el operador). Tests:
  `agency.spec` (5), 2 de shared, 14 suites relacionadas 217/217; E2E
  navegador 28/28 (escritorio, celular oscuro). **En producción**: el usuario
  instaló la v0.1.448 y el guardián v3 con procesos separados. **Pendientes
  del usuario**: revisar el Redis (pasos simplificados), si publicar la app
  de n8n en npm (`NPM_TOKEN`), proveedor y credenciales de la DIAN, y si pasar
  la app a un usuario propio (corre como root).

- **2026-11-18 · v0.1.448** — **El código de firma por SMS o WhatsApp**
  (addendum ADR-S107). `verify` suma `sms`/`whatsapp`; migración 0133
  (`signature_signers.phone`, `signature_requests.verify_connection_id` con
  `ON DELETE SET NULL`, `verify_options.template`). Sólo conexiones del equipo:
  SMS de cualquier proveedor, Whats (texto) o Meta (plantilla aprobada sin
  archivo y con variables; `whatsappCodeTemplateCheck`); `GET
  /signatures/code-channels`. El código no se guarda ni deja actividad; si no
  sale, 503 `signature_code_channel` sin el motivo técnico y sin caer a otro
  canal. Constancia con el celular enmascarado. Front: selector compartido
  `SignatureCodeChannelPicker` (diálogo «Pedir firma» y acción de las
  automatizaciones), celular por persona, página de firma con el canal y la
  ficha con la conexión. Asistente/MCP (`code_connection`, `code_template`,
  `signature_code_channels`). **Bugs de paso**: migrar una empresa traducía el
  `template_id` de «Pedir firma» con el mapa de plantillas de registro y no
  traducía `signature_template_ids` (v0.1.447); la conexión del código no
  contaba como «en uso». Tests: `signature-codes.spec` (7), remap (+1),
  shared; E2E navegador 25/25 y 27/27 en celular oscuro contra un Twilio
  simulado. **Siguen** G8 DIAN e I3 modo agencia (esperan decisiones del
  usuario).

- **2026-11-18 · v0.1.447** — **Firma electrónica, segunda parte** (D6,
  addendum ADR-S107). Automatizaciones: disparador `signature_event` y acción
  `request_signature` (reglas puras en `schemas/signature-automations.ts`,
  editor `SignatureAutomationParts.tsx`, condiciones sobre `firma.*`, «Probar»
  sin crear nada). Portal: firmas del registro donde el cliente firma (por su
  correo) + `GET /portal/me/signatures/:id/signed.pdf`, sección «Documentos
  para firmar». Verificación: «Comprobar un archivo» y búsqueda general por
  huella (`POST /public/sign/verify-hash`, índices de la migración 0132; el
  resultado lo dibuja el script, nunca la URL). Asistente/MCP:
  `list_signature_requests` y `propose_request_signature` (kind
  `request_signature`, regla 23 del prompt); `propose_create_automation` con el
  disparador y la acción. Webhooks `signature.signed|completed|declined` (sin
  enlaces personales) y el disparador de n8n 0.1.1. Guía `e-signature`,
  Aprende → Documentos PDF (automatizar, portal, comprobar un archivo) y
  novedad. E2E en navegador 27/28 + 30/31 (los dos ✗ eran de la prueba).
  **Sigue** v0.1.448 (código por SMS/WhatsApp, migración 0133); G8 e I3 esperan
  decisiones del usuario.

- **2026-11-18 · v0.1.446** — **Firma electrónica, primera parte** (D6,
  ADR-S107). Tablas `signature_requests` + `signature_signers` (migración
  0131, RLS), `SignaturesService` (pedir desde plantilla o PDF del registro,
  copia del original con SHA-256, enlace HMAC por persona que se invalida al
  anular, código por correo en Redis, firma dibujada o escrita, constancia con
  pdfmake en el hilo de PDF + sello con pdf-lib, «Cuando firmen todos…» fuera
  de la transacción de la firma), cola `signature-tasks` (vencer y recordar),
  página pública `/firmar/<token>` en el SPA y verificación HTML por código.
  Front: sección «Firmas» en las tres fichas, «Pedir firma» en Generar PDF,
  textos de actividad y aviso `signature` (push por defecto). Guía
  `e-signature`, artículo «Pedir firma electrónica» en Aprende → Documentos PDF
  con la ilustración nueva `firma-electronica`, novedad. Bug atrapado en el
  E2E: el visor del PDF de la página de firma se volvía a cargar con cada
  cambio de estado (`onError` inline). Dependencia nueva `pdf-lib`; avisos de
  producción cerrados por override (`hono`, `@hono/node-server`, `qs`).
  **Sigue** v0.1.447 (segunda parte de
  D6); G8 e I3 esperan decisiones del usuario.

- **2026-11-18 · v0.1.445** — **Duplicados y fusionar** (A14, ADR-S106).
  Reglas por lista en `lists.settings.duplicates` (sugeridas: correo, teléfono,
  documentos; o propias de hasta 3 campos), clave igual en JS y SQL
  (`duplicateKey` / `duplicateKeyExpr`), grupos con el ACL de quien mira, «No
  son duplicados» por pares (`record_duplicate_dismissals`, migración 0130).
  Fusión en una transacción (`RecordMergeService` + `merge-plan.ts`, que
  clasifica TODA FK a `records` — un test falla si aparece una nueva sin
  clasificar), deshacer por el historial de ediciones masivas (tipo `merge`).
  Interfaz: panel «Buscar duplicados», ventana de fusionar, botón en la barra
  de selección, aviso en la ficha (las tres variantes) y en el alta. Guía
  `duplicates`, artículo «Encontrar y fusionar duplicados» en Aprende con la
  ilustración `duplicados-fusionar`, novedad. **Sigue** D6 (firma); G8 e I3
  esperan decisiones del usuario.

- **2026-11-18 · v0.1.444** — **Buscar registros, crear o actualizar y
  comentarios en las automatizaciones** (E1 + E2 en parte; addendum ADR-S47).
  `find_records` (sólo lee; condiciones por slug en esta lista u otra, texto
  sin mayúsculas, teléfono con o sin indicativo, variable vacía nunca busca
  «vacío», `if_none`), `upsert_record` (por id o campo «Sin repetidos»; dos
  coincidencias fallan sin tocar nada; vacío no borra; sólo escribe lo que
  cambia) y disparador `comment_added` (autor, visibilidad, hilos, palabras;
  los comentarios de agentes de IA no disparan). Reglas en
  `packages/shared/src/schemas/automation-records.ts`; editores en
  `RecordActionsConfig.tsx`; las condiciones de cada paso leen
  `comentario.*` y `respuestas.*`; «Probar» deja lo encontrado como muestra
  para sugerir variables. Asistente/MCP al día. **Siguen** A14 (duplicados y
  fusionar) y D6 (firma); G8 e I3 esperan decisiones del usuario.

- **2026-11-18 · v0.1.443** — **La app de n8n** (G2 en parte; addendum
  ADR-S105). Paquete `n8n-nodes-imagina-base` en `integrations/n8n/`
  (credencial, acciones de registros/comentarios/listas con `resourceMapper`,
  disparador que registra y borra su webhook y comprueba la firma). El release
  lo arma y lo deja en el bundle y en el release de GitHub; cada servidor lo
  reparte en `/api/v1/public/n8n` (+ `.tgz`); npm sólo con el secreto
  `NPM_TOKEN` (no está: lo decide el usuario). Tarjeta «Conectar con n8n» en
  Ajustes → API. Probado contra n8n 2.48.5 real (8 operaciones + disparador:
  firma, ping, reinicio sin duplicar, despublicar). **Siguen** «buscar
  registros», «crear o actualizar por un dato» y «cuando se agrega un
  comentario» en las automatizaciones; después duplicados (A14) y firma (D6).
  DIAN (G8) y modo agencia (I3) esperan decisiones del usuario.

- **2026-11-18 · v0.1.442** — **Webhooks de eventos** (G1 completo; addendum
  ADR-S105). Suscripciones firmadas (`webhook_subscriptions` +
  `webhook_deliveries`, migración 0129) a `record.created/updated/deleted`,
  `form.submitted` y `payment.received`, por lista o todas, desde Ajustes →
  API → Webhooks o por la API (`/webhooks`). Actúan con el acceso vigente de
  quien las creó (se pausan si lo pierde), entrega durable con `SKIP LOCKED`,
  reintentos a 1 min-12 h, 410 y 20 fallas seguidas pausan (Problema fuente
  `webhook`), historial 30 días con «Volver a enviar». Bug del E2E: el
  despertar de la cola usa dos ids (`kickDrain`) para que un evento que llega
  mientras se manda otro no espere al tic. Sigue v0.1.443 (la app de n8n) y
  después el resto del plan (automatizaciones, duplicados, firma, DIAN y modo
  agencia: los dos últimos esperan decisiones del usuario).

- **2026-11-18 · v0.1.441** — **API pública con tokens** (primer módulo
  nuevo del plan; G1, ADR-S105). `personal_access_tokens.use` (`mcp` | `api`,
  migración 0128; los de antes son `mcp`), capacidad `use_api` (admin; rol
  propio puede sumarla). `SessionGuard` acepta `Bearer ib_pat_…` de la API
  sólo en `API_TOKEN_ROUTES` (comparado con el patrón del router), `read` =
  GET/HEAD, freno 300/min por token y 1.200/min por empresa en Redis con
  `X-RateLimit-*` y 429; `TenantGuard` toma la empresa del token (un
  `X-Tenant-Id` distinto → 403). `GET /whoami` y `GET /openapi.json` (OpenAPI
  3.1 desde los schemas de shared; un test exige que cubra la lista blanca).
  Front: **Ajustes → API** (`ApiTokensCard`: dirección, documento, crear con
  alcance y vencimiento, secreto una vez, ejemplos con el token, revocar); la
  tarjeta MCP de Seguridad ya no muestra los tokens de la API. Ayuda: guía
  `public-api`, artículo «La API» en Aprende → Integraciones (y corregida la
  pregunta vieja que decía que el webhook entrante no actualiza registros),
  novedad. Verificado: `api-tokens.spec` 6/6, front y shared en verde, E2E por
  curl y en navegador (crear → usar → límite en la cabecera → ruta fuera de la
  lista 403 → revocar 401, escritorio y celular oscuro). **Siguen** v0.1.442
  webhooks de eventos y v0.1.443 n8n.
- **2026-11-18 · v0.1.440** — **Cada copia de seguridad se prueba
  restaurándola** (sexta y última versión del plan «estabilizar y mejorar»;
  siguen los módulos nuevos). `scripts/snapshot-verify.sh` (viaja en el
  bundle): restaura el snapshot en una base temporal
  `imagina_verify_<fecha>_<pid>` del mismo Postgres (borra al empezar las que
  quedaron de una prueba cortada; trap que la borra con `WITH (FORCE)` y la
  carpeta `.verify-*` aunque falle), con chequeo de disco (dump + 1,2 × base
  viva + `VERIFY_MIN_FREE_MB`), sumas de cada parte (los archivos subidos se
  leen en una pasada con tee + fifo), manifest, Redis, claves del `.env` (sólo
  si existen), migraciones, tablas, policies, permisos de `imagina_app` y
  conteos contra la base viva; última línea `VERIFY_JSON {…}`; salida 0/1/2
  (se restaura / no / no se probó). `backup-verify.ts` (puro) lo convierte en
  controles y veredicto (`ok/warning/failed/skipped`). `BackupsService.verify`
  con el mismo `backups:lock`, job `backup-verify` de la cola del
  actualizador, resultado en Redis `backups:verify` (no `platform:*`: no
  viaja en las copias; se limpia al borrar la copia), y tras una copia
  programada si `verify_auto` (default sí). `platform-watch`: aviso crítico
  `backups:verify` si una copia no se restaura (warning si la prueba
  programada no pudo hacerse por espacio o permisos), y una corrida de prueba
  no abre `backups:failed`. Front: columna «Prueba» con el detalle por fila,
  escudo «Probar esta copia», «Última prueba» y la casilla «Probar cada copia
  automática». Aprende → consola y `docs/runbook-backups.md` al día. De paso
  (v0.1.439): el test del tope de tiempo del hilo de PDF usaba un PDF vacío
  que en el CI salía antes de 1 ms; ahora 600 etiquetas con QR. Verificado:
  `backups.spec` 15/15 (con Postgres y Redis reales: prueba buena con 8
  controles, copia alterada → «archivo completo» falla, dump truncado → «la
  base se restaura» falla, sin restos), `backup-verify.spec` 6/6,
  `platform-watch.spec` 22/22, el script contra la base de desarrollo (4 s,
  12 empresas · 5.762 registros) y E2E 13/13 + 5/5 celular oscuro.
  **Siguiente**: módulos nuevos (`docs/ideas.md` §0).
- **2026-11-18 · v0.1.439** — **Los PDF en un hilo aparte y el historial con
  plazo** (quinta versión del plan «estabilizar y mejorar»). (a) PDF:
  `documents/pdf-pool.ts` (`PdfPool` sobre `worker_threads`: un hilo por
  defecto, `PDF_WORKERS`, tope de 768 MB por hilo, 60 s por PDF, se cierra a
  los 10 min sin uso; un hilo que se cae o tarda falla ESE PDF y el siguiente
  usa uno nuevo) y `pdf-worker.ts`. Al hilo viajan DATOS: el documento se
  graba en el hilo principal (`recordDocInput`: textos resueltos, etiquetas y
  valores de los campos, pie) y se rearma allá (`replayDocInput`); si falta
  algo, `PdfTaskFallback` y se arma aquí. Pasan por el hilo documentos,
  etiquetas (`renderPlainPdfDefinition`), Gantt y tableros por correo; la
  compuerta de `pdf-limits.ts` sigue (con la concurrencia del pool). Sin el
  `.js` compilado (pruebas desde el código) no hay pool; `PDF_WORKER_TS=1`
  lo levanta con `tsx/cjs` (con `--import tsx` el hilo no hereda los ganchos
  de resolución). (b) Retención elegible: `platform-retention.ts` en shared y
  `RetentionService` (`automationRunsRule` —nunca waiting/running, nunca la
  última de cada automatización, en «por fecha de vencimiento» sólo si hay
  otra más nueva no fallida del mismo registro o el registro ya no existe—,
  `activityRule`, `tableSizes`, `pruneWithInfo` con «queda más»), resultado
  en Redis `diag:retention:last`, endpoints `system/diagnostics/retention`
  (+ `/run`), migración 0127 (BRIN de `activity.created_at`). Tarjeta
  **«Tamaño de la base»** (`DbRetentionCard`) en Diagnóstico y Aprende →
  consola al día. Verificado: `pdf-pool.spec` 8/8 (igual que en el hilo
  principal, el hilo principal no se frena: >200 ms local vs <80 ms con el
  hilo, errores, tope de tiempo, cierre por inactividad, fallback),
  `retention.spec` 4/4, 3 de shared, specs de PDF 73/73 y E2E 16/16
  (etiquetas por el hilo con la API respondiendo, ajustes que se guardan,
  confirmación de la actividad, «Limpiar ahora», celular oscuro).
  **Siguiente**: v0.1.440 (verificar las copias restaurándolas).
- **2026-11-18 · v0.1.438** — **Apps en beta, SMS acotados y correos del
  agente con aprobación** (cuarta versión del plan «estabilizar y mejorar»).
  `packages/shared/src/schemas/integration-stage.ts`: lo de fábrica
  (`INTEGRATION_DEFAULT_BETA`, `INTEGRATION_DEFAULT_HIDDEN` —LabsMobile,
  BulkGate, Infobip y WAS anterior—, `INTEGRATION_RETIRING` WAS → Whats) y
  `applyIntegrationOverride` (guarda sólo diferencias; `null` vuelve a lo de
  fábrica). `IntegrationCatalogService` (Redis `platform:integration-catalog`,
  caché 30 s, `GET/PATCH /platform/integrations/catalog[/:key]`) y
  `ConnectorsService.assertIntegrationOffered`: una app oculta da 403
  `integration_hidden` al conectar una NUEVA (no al reconectar con
  `connection_id`, ni al operador). El overview de Integraciones trae
  `catalog`; la galería pinta «Beta» con su aviso, «Versión anterior» con
  «Se retira: conecta … en su lugar», «Conectar la nueva» en la fila de una
  conexión de WAS, y «Oculta para las empresas» sólo al operador. Tarjeta
  **«Apps que ven las empresas»** en Plataforma → Integraciones con Mostrar /
  Beta optimistas, «De fábrica» y cuántas empresas/conexiones tiene cada app.
  Captcha: reCAPTCHA y hCaptcha con «Beta». Agentes: `send_email` es SIEMPRE
  propuesta (`agent-toolbox.ts`, prompt y ayuda de la herramienta). Aprende
  (integraciones, consola, IA) y novedad al día. Verificado: 5 de shared, 5 de
  integración (`integration-catalog.spec`) + el de agentes (19/19), suites de
  integraciones/conectores/WhatsApp 71/71, front 940 y E2E 40/40 (escritorio y
  celular oscuro: catálogo, persistencia, galería de la empresa y del
  operador, 403 por API, vuelta a lo de fábrica). **Siguiente**: v0.1.439
  (PDF/Excel en hilos aparte, historial de corridas acotado, verificar copias
  restaurándolas).
- **2026-11-18 · v0.1.437** — **Uso por módulo en Plataforma** (tercera
  versión del plan «estabilizar y mejorar»). Pestaña **Plataforma → Uso**:
  catálogo de 29 módulos en `packages/shared/src/schemas/platform-usage.ts`
  (cantidad = lo configurado y vivo; actividad = lo de los últimos 30 días, o
  el mes en curso para la IA y el correo), `PlatformUsageService` con una
  consulta agrupada por empresa por módulo sobre la conexión base (nunca
  `records`), guardada en Redis `diag:usage:v1` 10 min («Actualizar» como
  mucho cada 30 s; no viaja en las copias) y sin las empresas archivadas; una
  consulta que falla deja el módulo en cero con aviso. Pantalla con filtro
  Todos / En uso / Sin uso, «Nadie lo usa», «Apagado en: <plan>», Apps
  conectadas, detalle por módulo con las empresas y la ficha de la empresa
  con «Qué usa» (`?tab=tenants&tenant=<id>` abre la ficha). Aprende al día;
  sin novedad (del operador). Verificado: 3 de integración, 4 de shared, 3 del
  front, E2E 19/19 (escritorio y celular oscuro) y el recorrido de pantallas
  124/124. **Siguiente**: v0.1.438 (integraciones beta, retiro de WAS
  anterior, SMS acotados, correo de los agentes sólo con aprobación).
- **2026-11-18 · v0.1.436** — **Pruebas de pantallas en el CI** (segunda
  versión del plan «estabilizar y mejorar»). `scripts/e2e/smoke.mjs` registra
  una empresa nueva, aplica cinco plantillas del sistema con registros
  (facturación, proyectos, agenda, soporte, ventas), publica un formulario y
  recorre en Chromium: listas, Mi trabajo, favoritos, tableros, agentes,
  Aprende, ideas, novedades, avisos, cada tablero, cada lista con cada vista,
  la ficha (modal y página), automatizaciones, las 13 secciones de la
  configuración de una lista, las 23 de Ajustes, el alta de un registro, el
  formulario público (crea el registro), el celular en oscuro sin scroll
  lateral y las 16 pestañas de Plataforma con un operador. Cada pantalla falla
  con una pantalla de error, un error de JavaScript, un 5xx o un error que la
  app reporta a Diagnóstico. `scripts/e2e/ci.sh` lo corre como en producción
  (API compilado + front construido + `serve-prod.mjs`) y el job nuevo
  «pruebas de pantallas» del CI lo exige (capturas de lo que falló como
  artefacto). **Regla de oro nº 7 medida**: `lib/queryKeyAudit.ts` (sólo con
  `localStorage['imcrm:e2e']`) lista las claves de caché que llevan el slug de
  una lista; encontró `views` (las vistas se pedían por slug) y `fields` (se
  sembraban bajo el slug) — corregidas; `invalidateForList` alcanza también
  una clave con el id numérico. De los ~38 hooks que arman claves por lista
  sólo esos dos rompían la regla en el recorrido. Verificado: 107/107 contra
  vite y 123/123 con `ci.sh` (incluida Plataforma). Sin novedad (interno).
- **2026-11-18 · v0.1.435** — **La app en dos procesos + errores de las
  pantallas + dos fallas escondidas** (primera versión del plan «estabilizar
  y mejorar la app» que el usuario aprobó entero: "Ok, has todos los que
  propones"). (a) **Dos procesos** (addendum ADR-S104): `IMAGINA_ROLE`
  (`api` / `worker` / sin papel = `all`) decide si un proceso corre colas,
  relojes y barridos; el instalador del guardián crea `imagina-worker` si hay
  ≥ 1,5 GB de RAM (`--un-proceso` / `--procesos-separados`, se recuerda), deja
  un drop-in con `IMAGINA_ROLE=api` y `KillMode=process`, y un sudoers
  validado para reiniciar/arrancar/detener los dos servicios; `finalize.sh` y
  `snapshot-restore.sh` los manejan; el worker se reinicia solo al cambiar la
  versión (sale con 75); guardián v3 lo reinicia tras 2 min (3/h) y la app
  avisa por correo directo si no ve trabajos 3 min. (b) **Errores de
  pantalla**: `POST /client-errors` público (20 por IP y minuto), agrupados en
  Redis 14 días sin datos de la persona, tarjeta «Errores en las pantallas» en
  Diagnóstico; los manda `lib/errorReporter.ts` (errores sin atrapar, promesas
  y `ErrorBoundary`; no los del API, la red ni un despliegue nuevo). (c) **Dos
  fallas escondidas**: `PATCH /lists/:id` con `settings` reemplazaba el objeto
  entero (un PATCH parcial por API/MCP borraba ajustes, y dos pantallas a la
  vez se pisaban) → mezcla con la fila bloqueada y `null` borra; las
  pantallas mandan sólo lo que cambian. Y `updateNotificationPrefsSchema.email`
  era una lista escrita a mano → se arma desde `NOTIFICATION_KINDS`.
  (d) `docs/ideas.md` al día (fuera D4, D10; G4/G12/G15 en parte; §0 con el
  plan). Pendiente del usuario: volver a correr el instalador del guardián.
  Tests: `process-role.spec` (7), `guardian-script.spec` 44/44,
  `platform-watch.spec` 21/21, `client-errors.spec` (7), `lists.spec` 19/19,
  shared 995, front (serverWatch, errorReporter).

- **2026-11-17 · v0.1.434** — **Los correos salen al ritmo que acepta el
  SMTP** (reporte del usuario con captura de Plataforma → Diagnóstico tras
  instalar 0.1.431-0.1.433: varios avisos «Falló» con «452 4.4.5 Messages per
  second limit exceeded (2/2)»). Ninguno se perdió —la cola reintentó y todos
  quedaron «Enviado»—, pero con 5 correos a la vez el SMTP de plataforma (2
  por segundo) rechazaba, y un envío masivo de una empresa podía quedarse sin
  reintentos. `MailPacer` (Redis, Lua atómico, clave por servidor + puerto +
  usuario) espacia los envíos SMTP; `max_per_second` en el SMTP de plataforma
  y de cada empresa (UI con «Correos por segundo», vacío = 1) y
  `SMTP_MAX_PER_SECOND` para el del `.env`; un 4xx se reintenta en el lugar
  (2 s, 5 s) corriendo el turno de todos; cola con 5 intentos y espera de 5 s;
  estado nuevo `retrying` («Se reintenta») en Diagnóstico. En la misma
  conversación: el usuario pidió el paso a paso para pasar de 0.1.430 a la
  última (instalar el guardián, guardar la clave de la página de rescate,
  abrir el 8899, Better Stack opcional) y corrió el `CONFIG SET` de Redis, que
  dio `NOAUTH` (su Redis tiene clave): se le pasó el comando con
  `redis-cli -u` tomando `REDIS_URL` del `.env`, y la advertencia de que
  `noeviction` afecta a otros sitios si comparten ese Redis. Sólo le hace
  falta la política de memoria (el aviso de persistencia no apareció). Tests:
  `mail-pacer.spec.ts` (5, Redis real y un SMTP de prueba que contesta 452) +
  `smtpHelp.test.ts` + suites de correo 72/72; E2E navegador 11/11.

- **2026-11-14 · v0.1.433** — **Lo programado no se pierde en un reinicio o
  una caída** (pregunta del usuario: "mientras esté caída, ¿qué pasa con las
  automatizaciones que se tengan programadas? ¿se envían cuando la app vuelva
  o simplemente fallan?"). Investigado a fondo (BullMQ 5.79.3 con
  experimentos): casi todo lo que no pudo correr lo hace UNA vez al volver
  (vencimientos por ventana, pasos «Esperar», recordatorios, SMS, correos y
  eventos en cola, suscripciones, cobros de la plataforma), pero había huecos
  reales y se corrigieron: (a) **horarios con cron** — al arrancar se volvían
  a registrar y BullMQ BORRABA la vuelta atrasada: una automatización «los
  lunes a las 8» que caía durante un reinicio se perdía esa semana. Ahora
  `upsertSchedulerIfChanged` sólo escribe si el horario cambió o no quedó una
  vuelta pendiente (prueba con Redis real que reproduce el borrado con BullMQ
  solo y muestra que la vuelta se conserva y corre al volver); vale para
  automatizaciones, envíos de tableros y todas las tareas de la plataforma.
  (b) **resumen diario** — se mandaba sólo a la hora exacta; ahora en las 6
  horas siguientes del mismo día si esa vuelta no corrió. (c) **recurrencias**
  — con dos o más fechas atrasadas la serie quedaba trabada PARA SIEMPRE (la
  guarda del plugin `lastFiredAt > fecha`); ahora cada barrido corre una hasta
  ponerse al día y con más de 12 salta a la próxima que todavía no llegó (una
  sola factura, no una por día). (d) **links de pago** — se vencían sin
  preguntar: un cliente que pagó mientras el aviso no llegaba quedaba
  «Vencido»; ahora se le pregunta al proveedor (si no responde, se reintenta y
  a las 24 h se vence igual). (e) **Whats** — la revisión horaria no veía un
  aviso apagado por Whats tras fallos de entrega; ahora hace un GET y lo
  registra de nuevo. (f) **Redis** — aviso por correo si no guarda en disco o
  si puede borrar datos al llenarse; `docs/runbook-backups.md` decía que Redis
  era efímero (corregido, con los comandos para revisarlo). Lo que sigue
  perdiéndose y no tiene arreglo del lado de la app: un formulario público que
  alguien envía mientras el servidor está caído, y los avisos de servicios que
  no reintentan. Pruebas nuevas: colas 2, recurrencias 2 (fallan con el código
  anterior), resumen 1, cobros 1, Whats 1, vigilancia 2.
- **2026-11-14 · v0.1.432** — **Reparar el servidor sin la app: comandos por
  SSH y página de rescate** (pregunta del usuario: "¿habría una url de
  recuperación a la cual yo pueda acceder para hacer las reparaciones? si se
  me vuelve a caer debería poder repararla yo" → "sí, haz los 2"). Comandos
  `imagina-estado` (sólo mira, en palabras), `imagina-reparar` (todo ya, sin
  límites por hora; `reiniciar`, `version-anterior` con confirmación,
  `espacio`) e `imagina-rescate` (`clave`, `apagar`, `encender`); página de
  rescate `https://<dominio>:8899` (servicio `imagina-rescue`, node sin
  dependencias, root sólo para leer el certificado y abrir el puerto y luego
  `setuid` a `imagina-rescue`; deja archivos vacíos con el nombre del pedido
  que el guardián hace; scrypt, cookie Strict 2 h, token por formulario,
  freno 5 claves/15 min, sin JS, correo en cada ingreso). El guardián v2 busca
  el certificado del dominio (`nginx -T`, Caddy, Let's Encrypt; si no, uno
  propio) y reinicia la página al renovarse. Pruebas: guardián 25 + instalador
  6 + comandos 5 + página 13 (con el servidor real por HTTPS) + vigilancia 17;
  E2E en navegador con el proceso ya sin privilegios (escritorio y celular
  oscuro). **Bug atrapado**: con `Referrer-Policy: no-referrer` el navegador
  manda `Origin: null` y la página rechazaba sus propios formularios (ahora
  `Sec-Fetch-Site`). **Pendiente del usuario**: re-correr el instalador,
  guardar la clave, abrir el 8899 en el Firewall de ServerAvatar. **Respuesta
  a su pregunta de las automatizaciones durante una caída** (investigada a
  fondo, ver la entrada de v0.1.433): casi todo corre tarde una vez cuando
  vuelve, pero hay huecos reales que se corrigen en v0.1.433.
- **2026-11-14 · v0.1.431** — **El servidor se repara solo y avisa por correo**
  (pedido del usuario tras la caída del 403: "debería haber una herramienta de
  recuperación… es muy grave que se caiga y no tenga cómo ser reparada sino
  por consola" → "sí, hazlas. también… que si falla un backup o algo me avisara
  por correo… tengo cuenta en betteruptime"). (a) **Guardián de root**
  (`deploy/guardian/`, timer de systemd cada minuto + `.path` para «Reparar
  ahora»): revisa la app, Postgres, Redis, Nginx/Caddy, la entrada por el
  dominio y el disco; arranca lo detenido, reinicia la app (3/h) o vuelve UNA
  vez a la versión anterior si la nueva no arranca, repone el Nginx de
  ServerAvatar (6/h), libera espacio sin tocar datos; deja `status.json` y
  `events.jsonl`. Instalador `deploy/install-guardian.sh` (detecta dominio,
  puerto, contenedor, Redis, usuario y modo del servidor web; idempotente). La
  app sólo LEE el informe y deja un archivo vacío para «Reparar ahora».
  (b) **Avisos al operador** (`PlatformAlertsService` + cola propia
  `platform-watch`): correo al abrir, recordatorio, «Ya está bien» al cerrar,
  «Ya lo vi»; copias (fallida, más de 36 h, apagadas, sin salir del servidor),
  Drive, actualización fallida o revertida, certificado (14/3 días), la app que
  no abre desde afuera, guardián ausente/parado/desactualizado y lo que
  reparó. (c) **Latido externo**: GET por minuto a la URL de Better Stack;
  `/fail` si la base no responde, la app no abre por el dominio o el disco
  está lleno. (d) Plataforma → Diagnóstico: tarjetas «Avisos del servidor»,
  «Reparación automática del servidor» y «Monitoreo externo». Sin migración ni
  novedad en el catálogo (es del operador). Tests: `guardian-script.spec` 16,
  `platform-watch.spec` 15, front 2 + E2E navegador 17/17 en escritorio y
  celular oscuro. **Pendiente del usuario**: instalar el guardián como root y
  crear el heartbeat + el monitor por dominio en Better Stack (pasos en
  `docs/runbook-guardian.md`).
  **De paso, el CI**: la revisión de tipos de la API se quedó sin memoria en
  el runner (usa ~2,6 GB de heap; Node da ~2 GB por defecto con 7 GB de RAM;
  la versión anterior medía igual: estaba al borde, no lo causó este cambio).
  `NODE_OPTIONS=--max-old-space-size=4096` en el job de checks y en el build
  del release, y lint/tipos/build de a una (`--concurrency=1`). Cuando vuelva a
  apretar, el arreglo de fondo es bajar las instanciaciones de tipos (~3,4 M).

- **2026-11-14 · sin versión** — **Producción caída con «403 Forbidden» tras
  emitir el SSL en ServerAvatar** (el usuario sumaba el dominio de una tienda:
  el panel no deja agregar un dominio al certificado, hay que borrarlo y
  emitirlo con todos). Al hacerlo, ServerAvatar **reescribió el archivo de
  Nginx de la app** con su plantilla (PHP: `location /` con
  `try_files … /index.php`) y se perdieron los `location` de la app: la raíz
  daba 403 y `/api` «File not found.». El document root y el API seguían bien.
  Arreglo: `deploy/serveravatar-nginx.sh` (nuevo, viaja en el bundle desde la
  próxima versión) — encuentra el archivo por `nginx -T`, guarda copia en
  `/var/backups/imagina-base-nginx`, deja los `location` en
  `/etc/nginx/imagina-base.locations` y cambia el `location /` del panel por un
  `include`; `nginx -t` antes de recargar y vuelta atrás si falla. El usuario
  lo pegó y lo corrió como root: verificado desde afuera (raíz, `/lists`,
  `/api` ready con postgres y redis, socket.io, portal, assets, OAuth y el
  sondeo de tiendas `/_imagina/site`). Lecciones: ServerAvatar no tiene consola
  web (me equivoqué al decirlo); el usuario de la app no tiene `sudo`; **cada
  vez que se emita el SSL hay que volver a correr el script** (runbooks
  `serveravatar` §6/§8 y `custom-domains` Camino B al día). Queda pendiente
  que el usuario termine de habilitar el dominio de la tienda («Comprobar» en
  Plataforma → Dominios).

- **2026-11-13 · v0.1.430** — **Lo que se pide al pagar en la tienda +
  preguntas propias** (reporte del usuario: "No veo forma donde añadir más
  campos al formulario del checkout de la tienda ni tampoco decidir cuál es
  opcional u obligatorio"). Editor → **Datos y avisos**: «Lo que se pide al
  comprar» (nombre y correo siempre; celular, cédula o NIT y notas con **No
  pedirlo / Opcional / Obligatorio** y su nombre propio) y «Preguntas propias»
  (hasta 12: texto corto o largo, número, una opción de una lista, casilla o
  fecha; opcional u obligatoria; con «Tus datos», con la dirección —sólo si
  la entrega es a domicilio— o al final; ayuda y ejemplo; «Se guarda en»).
  Al guardar, la tienda crea la columna de cada pregunta en «Pedidos» con su
  tipo (y suma opciones nuevas a una lista). Reglas puras en
  `packages/shared/src/schemas/shop-checkout-fields.ts` que usan la página y
  el servidor; el servidor vuelve a validar (400 `shop_answer` con la
  pregunta, que la página marca; en «Por pasos» cada paso revisa lo suyo). Las
  respuestas quedan en sus columnas y, en palabras, en el correo de
  confirmación («Lo que nos contaste») y el mensaje de WhatsApp. Lo guardado
  antes se lee igual (las notas sí/no → opcional/no pedirlas, el celular
  opcional). Tests: shared 994 (7 nuevos), `shops-checkout-fields.spec` 3/3
  (specs de la tienda 69/69), front 924 + E2E navegador 45/45 en escritorio y
  43/43 en celular oscuro (editor con modos y preguntas, columnas creadas,
  vista previa que lleva a «Preguntas propias», pago clásico con errores por
  pregunta y barrio sólo a domicilio, «Por pasos», «Dos columnas» y «Una
  columna» con los nombres adentro, respuestas en «Pedidos»).
- **2026-11-13 · v0.1.429** — **Unidades de venta en la tienda** (aprobado
  por el usuario: "El usuario debe poder decir las unidades, minimo y de a
  cuanto, debe poder decidir todo del producto en si"). Cada producto decide
  lo suyo en cuatro columnas de la lista (papeles nuevos del catálogo:
  `unit`, `qty_min`, `qty_max`, `qty_step`; «Crear las columnas» en Productos →
  Unidades y cantidades las arma y elige, sin migración): «hora» (el plural se
  arma solo; «mes/meses» a mano), mínimo, máximo y de a cuánto, con hasta 3
  decimales. Lo vacío es lo de siempre (por unidad, desde 1, de a 1) y una
  variante hereda de su producto lo que deja vacío. Reglas puras en
  `packages/shared/src/schemas/shop-units.ts` (la misma cuenta en la página y
  en el servidor, en milésimas enteras). La tienda muestra «$ X / hora», la
  regla en una frase, el selector sube de a lo elegido y se puede escribir
  (1,3 con «de a 0,5» queda en 1,5); el carrito, el pago, el pedido, el correo
  y WhatsApp dicen «3 horas» / «1,5 kg». El servidor corrige la cantidad: si
  el pedido llega con una que no vale, 409 `shop_cart_changed` con el carrito
  corregido. El stock baja y vuelve con decimales; las líneas guardan la
  cantidad con 3 decimales y la columna **Unidad** (una tienda de antes la
  recibe al elegir una unidad). `SHOP_MAX_QTY` pasa de 999 a 10.000. **Bug
  atrapado en el E2E**: la ficha arrancaba en 1 en vez del mínimo (con «de a
  0,5 kg» debía arrancar en 0,5). De paso, los «−»/«+» del carrito decían
  «Quitar»/«Agregar» (chocaba con el botón «Quitar» del producto): ahora
  «Menos»/«Más», y el botón «Comprar» de Compartir acepta cantidades con
  decimales (su enlace redondeaba hacia abajo). Tests: shared 987, front 924,
  `shops-units.spec` 5/5 (specs
  de la tienda 84/84) + E2E navegador 37/37 claro, 37/37 oscuro y 36/36
  celular oscuro (editor, vista previa, vitrina, carrito, ficha con
  decimales, pago, pedido, stock 3,2 → 1,7, `?comprar=` corregido).
- **2026-11-13 · v0.1.428** — **Tocar la vista previa de la tienda lleva al
  ajuste + fotos con su forma, esquinas y borde** (pedidos del usuario: "que
  el usuario al hacer click en el editor de la tienda pueda ir de una al
  ajuste de ese elemento, la idea es dar máxima usabilidad" y "de las imágenes
  también sería bueno poder controlar los bordes, y también la relación de
  aspecto"). Salió como v0.1.428 porque las **unidades de venta** siguen
  esperando su visto bueno (ahora v0.1.429). (a) En la vista previa del editor
  cada parte se marca al pasar el mouse («Foto · Estilo», «Precio ·
  Productos») y al tocarla el editor abre esa sección, baja al ajuste y lo
  resalta; «Navegar» la deja recorrer como un cliente. El mapa vive en
  `packages/shared/src/schemas/shop-edit-targets.ts` y un test exige que cada
  parte apunte a un ancla que existe. (b) Estilo → **Fotos de los productos**
  (`config.design.images`, sin migración): forma en la vitrina y en la ficha
  (suma alta 2:3, de cámara 3:2 y panorámica 16:9), completa o recortada,
  esquinas (como las tarjetas, rectas, suaves, redondas, círculo), borde
  0-6 px con color, margen, sombra y fondo detrás de la foto; Apariencia quedó
  por grupos y sin los ajustes de foto. Tests: shared 978, front 924 + E2E
  navegador 34/34 claro, 34/34 oscuro y 5/5 celular oscuro.
- **2026-11-13 · v0.1.427** — **Las imágenes no se pueden usar desde otros
  sitios** (pedido del usuario: "si una lista no es pública no puede generar
  una url pública de la imagen porque la usan luego para otras cosas y me
  gastaría recursos… solo debe servir para lo público como la tienda… pero no
  para ser insertadas en otros sitios web y que puedan llegar a usar esta app
  como una cdn de imagenes"). Hasta acá cada imagen de la app viajaba con una
  URL firmada que servía SIN sesión durante 4 horas. Ahora: (a) las de la app
  y el portal quedan atadas a la sesión (`&b=`, `FileBindingInterceptor` +
  `AsyncLocalStorage`): copiadas a otro navegador, 404; (b) las de lo público
  se cortan si una página de otro sitio las pide para mostrarlas adentro
  (`common/hotlink.ts`, 403), también las fotos de la tienda y el logo del
  widget, y llevan `CORP: same-site`; (c) las de los correos (URL de más de 2
  días) se abren desde cualquier lado pero con tope de 60 pedidos de
  navegador por minuto y archivo y 3 MB por imagen. **Bug encontrado**: las
  imágenes subidas a una ficha diseñada o a un tablero usaban
  `/files/:id/download` como `<img>`, que exige el header de la empresa →
  400; ruta nueva `/files/:id/view?t=` que redirige a la URL atada. En el
  mismo mensaje el usuario preguntó por las **unidades de venta** de la
  tienda (horas, años…): se le mandó una propuesta (unidad por producto con
  "$X / hora", "¿Cuántas horas?" con mínimo/máximo/paso, decimales donde la
  unidad lo permite, la unidad en el carrito, el pedido y el stock) y queda
  esperando su visto bueno (pasó a v0.1.429). También pidió **tocar un
  elemento en la vista previa de la tienda para ir a su ajuste** y **controlar
  bordes y relación de aspecto de las imágenes** (salió en v0.1.428). Tests:
  `file-hotlink.spec` (9) + E2E navegador 15/15 (miniaturas atadas, copia a
  otro navegador 404, pegada en otro sitio no se ve, ficha diseñada se ve,
  tienda en su página y en un sitio de otro origen sí, foto suelta en otro
  sitio no, imagen de correo desde otro lado sí).
- **2026-11-12 · v0.1.426** — **Campo «Imagen» y miniaturas de los archivos**
  (mismo mensaje del usuario que v0.1.425: "veo que no hay en las listas campo
  de imagen, solo veo campo de archivo y adjunto en la lista se ve es el
  nombre del archivo en lugar de verse una miniatura de la imagen cargada").
  (a) **Miniaturas**: las imágenes de cualquier campo de archivos se ven como
  miniatura en la tabla (hasta 4 y «+N»), la ficha (cuadrícula) y las portadas
  de tarjetas y kanban; tocar abre el visor. El servidor las entrega achicadas
  a WebP (`/files/:id/signed?…&w=`, 96/160/320/640; el ancho no entra en la
  firma) con el mismo servicio de la tienda, con memoria de 64 MB y como mucho
  3 a la vez por proceso. (b) **Campo «Imagen»**: archivo con
  `config.only_images` (no es un tipo nuevo: filtros, importar, exportar y
  migración siguen igual); sólo PNG, JPG, GIF, WebP o AVIF (nunca SVG), al
  guardar y al subir por un formulario; lo ya guardado se conserva. Casilla
  «Sólo imágenes» en un campo Archivo. (c) **Encontrado en la prueba**: con un
  PDF subido antes que la foto, la foto quedaba escondida como «+1» — ahora las
  imágenes van primero. Hecho con un agente en paralelo (worktree) y revisado:
  se le sumó el tope de 3 a la vez (una tabla con 50 fotos grandes leía todas
  juntas). Tests: `file-thumbs.spec` (7), `file-images.test` (6) en shared,
  `fileThumbs.test` (5) en el front + E2E navegador 18/18 en escritorio y
  16/16 en celular oscuro (rechazo del PDF, WebP más liviano, 4 miniaturas
  cargadas con `&w=`, el PDF por su nombre, visor, cuadrícula en la ficha,
  `accept` de imágenes, «Imagen» en el catálogo, portadas a 640 px).

- **2026-11-12 · v0.1.425** — **Cuatro diseños para la página de pago de la
  tienda** (mensaje del usuario: "también crea varios estilos del checkout, me
  gustan los estilos de checkout como el de chopify"; en el mismo mensaje pidió
  el campo Imagen con miniaturas, que va en v0.1.426). Estilo → **Pago**:
  **Clásico** (el de siempre, sin cambios), **Dos columnas** (página limpia con
  sólo el logo arriba, el formulario a la izquierda y el pedido con las fotos y
  la cantidad encima en una columna gris a la derecha; en el celular, una barra
  arriba con el total que despliega el pedido), **Por pasos** (datos → entrega
  → pago, con migas, lo ya llenado en un resumen con «Cambiar», validación por
  paso y, al enviar, vuelta al paso que tiene lo que falta) y **Una columna**
  (angosta, con secciones numeradas). Ajustes: arriba del pago (sólo el logo o
  el encabezado de la tienda), nombres de los campos arriba o **adentro** (se
  achican al escribir; vale también en el clásico), fotos en el resumen,
  resumen abierto en el celular, «Compra segura» bajo el botón y el color del
  resumen (con el contraste corregido). La vista previa del editor recorre el
  pago sin validar. Sin migración (`config.design.checkout`, lectura
  tolerante). Clases `.s-cx-*` (`.s-step` ya era el selector de cantidad).
  Tests: 5 en `shop-design.test` (shared), aserción en
  `shops-description.spec` — specs de tienda 15/15 — + E2E navegador 46/46 en
  escritorio, celular y modo oscuro (los cuatro diseños, pasos con validación y
  «Cambiar», pedido hecho, opciones, editor). Regla 10: novedad con
  ilustraciones existentes, sin capturas nuevas.

- **2026-11-12 · v0.1.424** — **La ficha del producto con cinco diseños,
  descripción corta y la casilla de los términos arreglada** (mensaje del
  usuario con capturas: "mira como sale esto de los términos. otra cosa, veo
  que no hay descripción corta, la ficha se ve rara, también debería haber
  varios diseños de la ficha de producto"). (a) **Términos**: la etiqueta de la
  casilla medía 17 px y el texto no se leía (con el captcha encima). Causa: en
  v0.1.420 el cuadrito de las tareas de la descripción con formato se llamó
  `.s-check`, la misma clase de las casillas del pago, y su `width:17px;
  flex:none` pisó a la etiqueta. Renombrado a `.s-task-box` (y `.s-opts` de
  las variantes a `.s-vopts`); se fusionaron `.s-back` y `.s-toast` repetidos,
  y la descripción corta de la tarjeta no usa `.s-sum` (era el resumen del
  carrito). Prueba nueva `shop-page-css.spec`: la regla base de cada clase va
  una sola vez (falla con el código anterior). (b) **Descripción corta**: papel
  `summary` del catálogo (texto o texto largo, se reconoce por «Descripción
  corta», «Resumen», «Extracto»…), en la tarjeta (dos renglones, ocultable en
  Apariencia), arriba en la ficha, en el buscador y como descripción para
  Google. (c) **Ficha rediseñada** (`config.design.product`, sin migración):
  el nombre una sola vez, botón principal con el color de la tienda y «Comprar
  ahora» con contorno, galería con flechas y contador, la foto sin franjas (el
  recuadro toma su forma), «Cómo se entrega» junto al botón, «ya tienes N en
  el carrito», y cinco diseños (clásica, descripción abajo, foto arriba,
  compacta, pantalla completa), forma de la foto (como es, cuadrada, vertical,
  horizontal; completa o recortada) y barra de compra fija en el celular.
  Elegir un diseño abre un producto en la vista previa del editor (pestaña
  nueva «Producto»). Atrapado en el E2E: la pantalla completa quedaba corrida
  por la animación del modal y en el celular la ficha quedaba 32 px más
  angosta. Tests: `shop-page-css.spec` (2), caso nuevo en
  `shops-description.spec`, shared +8 (descripción corta y diseño de la
  ficha); E2E navegador 52/52 (ver CLAUDE.md §5). Sin capturas ni
  ilustraciones nuevas (Regla 10): la novedad usa ilustraciones que ya
  existían.

- **2026-11-12 · v0.1.423** — **La tienda en su propio dominio, y sólo ahí en
  Google** (del mismo mensaje del usuario: "dominio propio para la tienda
  ahora sí lo veo interesante, pero sólo para la tienda, y ahí con dominio
  propio sí se podría indexar en Google"). `shops.custom_domain` (migración
  0126) con el ciclo de ADR-S17 (pedido → TXT → activo; quien prueba ser
  dueño se lo lleva; no se repite con el equipo, el portal ni otra tienda;
  sólo admin; plan con `custom_domain` y `shop`). Rutas en la raíz fuera de
  Nest (`ShopSiteService`): `/`, `/p/<nombre>-<id>` (301 a la canónica, 410 si
  no está), `/sitemap.xml`, `/robots.txt` y el sondeo `/_imagina/site`; en
  otro host 404 y el servidor web sirve la app. Cabecera para Google
  (`siteHeadFor`: título/descripción de `config.seo`, canónica, OG, JSON-LD
  de tienda/producto/migas, HTML visible) y modo sitio en el cliente (`/p/…`
  en el historial). Los enlaces (Compartir, correos de pedidos y «Mis
  pedidos») salen por el dominio sólo si `/_imagina/site` contesta con ESA
  tienda. Editor: sección **Dominio y Google** (`ShopDomainPanel`, reusa
  `DomainPanel`); consola: tipo «Tienda» en Dominios + tarjeta «Tiendas con
  dominio propio» con el estado del paso del servidor y los `location` para
  copiar. **Paso del operador, UNA vez**: pegar los dos `location` de
  `docs/runbook-custom-domains.md` en ServerAvatar (la auto-actualización no
  toca nginx); sin eso la tienda abre en su dominio pero redirige a la
  dirección de siempre. **Límite de la verificación**: las reglas de nginx y
  Caddy no se validaron con los binarios reales (no se pudieron instalar en el
  entorno); sí la lógica del API y el cliente. Tests: `shops-domain.spec` (7),
  `shop.test` +3 en shared, `shopEditor.test` +1, E2E navegador (ver CLAUDE.md
  §5). Con esto queda completo el pedido de ese mensaje (v0.1.420 a v0.1.423).

- **2026-11-12 · v0.1.422** — **La tienda con su estilo** (del mismo mensaje
  del usuario: "tampoco veo casi estilos de la tienda o ajustes"). Sección
  nueva **Estilo** en el editor de la tienda (`config.design`,
  `shop-design.ts` en shared, lectura tolerante campo por campo; una tienda de
  antes se ve igual): seis **plantillas** (Clásica, Minimalista, Boutique,
  Moderna, Mercado, Noche) que conservan la foto, el ancho y el CSS propio;
  **modo** claro, oscuro o automático (media query + `data-scheme`, como los
  formularios; la vista previa trae Claro/Oscuro); colores con contraste
  corregido solo; **letra** de textos y títulos (servidas por la app, sin
  terceros); **encabezado** (blanco, de tu color con el carrito invertido,
  oscuro o sin fondo; logo y tamaño; al centro en grilla de tres columnas;
  fijo o no); **portada** sencilla, a lo ancho con foto (sólo imágenes de la
  empresa, por la ruta de fotos de la tienda a 1600 px; la vista previa la
  firma) o sin portada — el título y la descripción se mudaron aquí desde
  Apariencia; **tarjetas** (borde, sombra, planas, sin fondo; esquinas; al
  centro; botón con contorno), espacio y ancho; **CSS propio** sólo para
  administradores, limpio al guardar y al servir. El servidor arma las
  variables (`--s-*`) y las clases del `<body>`; `SHOP_CSS` reemplazó ~80
  colores fijos por variables. **Atrapado en el E2E**: el encabezado centrado
  se montaba sobre «Mis pedidos» (ahora grilla), la vista previa perdía el
  modo oscuro si la respuesta llegaba tarde (cierre viejo en `post`), y el
  botón «Agregar al carrito» de la tarjeta no ocupaba el ancho (en cualquier
  tienda: pegado al texto y más angosto que el selector de cantidad; en el
  celular se partía en dos renglones). Tests: `shop-design.test` (8),
  `shops-design.spec` (4) — shared 946, front 917 — + E2E 24/24 en escritorio
  y 24/24 en celular oscuro, y v0.1.421 sin regresiones (28/28). Sigue
  v0.1.423 (dominio propio sólo para la tienda, indexable en Google).

- **2026-11-12 · v0.1.421** — **Qué pasa al agregar al carrito y enlaces que
  llevan al pago** (del mismo mensaje del usuario que v0.1.420: "agregar al
  carrito no abre el carrito ni nada… debería poderse controlar… y un link
  que redirija al producto ya agregado en el checkout"). Apariencia → **Al
  agregar al carrito**: el carrito al costado (lo nuevo por defecto, con lo
  agregado marcado), un aviso con «Ver carrito», una **página del carrito**
  nueva o directo al pago. Ficha con cantidad antes de agregar y **Comprar
  ahora**. Enlaces `?comprar=12:2` (al pago) y `?agregar=12` (al carrito), y
  el botón «Comprar» de un producto con «Al hacer clic» (abrir el producto,
  agregarlo y llevar al pago, o agregarlo al carrito) con cantidad y variante.
  **Atrapado en el E2E**: las opciones de «Al hacer clic» se cortaban en el
  panel angosto (pasaron a un desplegable) y las cuatro formas en dos
  columnas quedaban apretadas (una columna). Tests: `shop.test` +3,
  `embedCode.test` +2 + E2E 28/28 en escritorio y 28/28 en celular oscuro.
  Siguen v0.1.422 (diseño de la tienda) y v0.1.423 (dominio propio con SEO).

- **2026-11-12 · v0.1.420** — **La Descripción se guarda con «Guardar
  cambios» y sirve como descripción del producto** (reporte del usuario con
  captura: escribir en la Descripción no activaba «Guardar cambios» y no se
  podía elegir en la tienda). La descripción SÍ se guardaba sola (v0.1.133),
  pero en el modal y la página del registro todo lo demás se guarda con el
  botón y éste no reaccionaba: ahora la descripción es un cambio más
  (`useDescriptionDraft`: activa el botón, se guarda con él, «Cancelar» la
  descarta, el estado dice «Sin guardar»); la ficha diseñada sigue
  guardándose sola. **Tienda**: «La descripción del registro (con formato)»
  como descripción del producto (`description_from: 'record'`, lo que eligen
  las tiendas nuevas sin columna de descripción); el catálogo lleva sólo el
  texto y la página pide el documento al abrir el producto
  (`GET /public/s/:token/desc/:pid`, caché 30 s) pasado por `publicRichDoc`
  (shared: sin menciones a personas ni equipos, adjuntos ni índice; imágenes
  sólo las subidas, por la ruta de fotos de la tienda; un video queda como
  enlace; enlaces y colores revisados). **Lo digital no pide envío**: una
  tienda cuyos productos activos son todos digitales, servicios o
  suscripciones se publica sin formas de entrega (el servidor y el editor lo
  deducen de los tipos). Pedidos del mismo mensaje que van en las próximas:
  qué pasa al agregar al carrito y el enlace que agrega y abre el pago
  (v0.1.421), diseño de la tienda (v0.1.422) y dominio propio sólo para la
  tienda con SEO (v0.1.423). Tests: `rich-public.test` (6),
  `shops-description.spec` (4) — shared 935, front 917 — + E2E 19/19 en
  escritorio y 19/19 en celular oscuro.

- **2026-11-12 · v0.1.419** — **Vender en más lugares** (la última de las
  ocho versiones de la tienda: el plan quedó completo). **Compartir** de la
  tienda en la misma ventana de formularios y agenda: Enlace y QR, e Insertar
  en tu sitio con la demostración en vivo (la página real en modo
  demostración: no hace pedidos ni suma estadísticas). En un sitio, la tienda
  se abre en una ventana grande, un panel de hasta 560 px o a pantalla
  completa, con una barra con el título y la X (una X flotante tapaba el
  carrito); dentro de la página, 900 px y `allow="payment"`. **Botón «Comprar»
  de un producto** (`?producto=` abre su hoja y limpia la dirección). Widget de
  contacto: botón **«Ver la tienda»** (sólo tiendas publicadas de la empresa y
  del plan; el contacto del widget cuenta la compra, no los pasos; migrar una
  empresa lo deja sin tienda). Asistente/MCP: la tienda en `get_list_schema` y
  `get_shop_stats`. **Atrapado en el E2E**: Escape dentro de la ventana de un
  sitio no la cerraba (el foco queda en el marco y `embed.js` escucha el
  sitio); ahora la tienda y el formulario avisan `imb-popup-close`. Tests:
  `contact-widgets` +1, `shops-stats` +1, `embedCode` +3, shared +2 — E2E
  30/30 (Compartir, demostración, botón «Comprar», sitio de otro origen con
  el `embed.js` real, widget, celular oscuro) y MCP real 5/5. Falta probar con
  cuentas reales de Mercado Pago/PayPal en el servidor (pago en línea y
  suscripciones).

- **2026-11-12 · v0.1.418** — **Estadísticas y conversiones de la tienda**
  (séptima de ocho versiones: la última se partió en «medir» y «vender en más
  lugares»). Modo **Estadísticas** del editor: visitas, pedidos, ventas y
  conversión de 7/30/90 días, día por día, de la visita al pago, productos y
  de dónde llegan. La página suma contadores en Redis (`shop_stats`, migración
  0125, sin datos de personas) y los pedidos se cuentan de `shop_orders`.
  Sección **Medir conversiones**: insertada, la tienda le avisa al sitio cada
  paso (`view_item`, `add_to_cart`, `begin_checkout`, `purchase` en el
  `dataLayer`, etiqueta de Google Ads, píxel de Meta, evento `imagina:shop`) y
  en el enlace directo carga las etiquetas por ID; la compra sale con el pedido
  hecho (pagado si es en línea), una sola vez. Cada pedido guarda de dónde
  llegó (ficha + columnas «Llegó desde» y «Campaña»; botón para tiendas de
  antes). **Atrapado en el camino**: los productos de lo todavía no volcado
  salían sin nombre en el resumen; en el celular, cambiar de sección por la
  dirección dejaba la pestaña de Estadísticas; un teléfono sin indicativo no
  iba en las conversiones mejoradas (ahora toma el del país de la moneda).
  Tests: `shops-stats.spec` 5/5, shared +7, front + E2E 40/40 (sitio de otro
  origen con GTM/gtag/fbq simulados, enlace directo con las etiquetas sin
  violaciones de CSP, celular oscuro). Sigue v0.1.419 (insertar y vender en
  más lugares).

- **2026-11-12 · v0.1.417** — **Suscripciones desde la tienda** (sexta de
  siete versiones). La columna «Tipo» suma **Suscripción**: el producto lleva
  «Suscribirme» (no va al carrito) y se cobra con el débito automático de
  ADR-S96 usando el plan del mismo nombre o el elegido en Productos → Tipos de
  producto (sólo planes activos de una cuenta del equipo y en la moneda de la
  tienda; se cobra el precio del producto). Pantalla propia «Suscribirme» con
  el resumen (cada cuánto, días gratis, cobros, con quién) y la dirección
  opcional; el stock son los cupos. El pedido nace sin tocar el stock, la
  suscripción se crea después del commit (migración 0124:
  `shop_orders.subscription_id`) y el pedido queda pagado cuando el proveedor
  avisa que se autorizó (sink de eventos de `SubscriptionsService`), con
  «¡Tu suscripción está activa!» en la página del pedido. Si el proveedor
  falla, el pedido se cancela y se abre un Problema. El E2E atrapó que la
  base de desarrollo no tenía la migración (500 al pedir): hay que correr
  `pnpm db:migrate` tras cada migración nueva (ya anotado). De paso, la ayuda
  llamaba «Productos digitales y servicios» a la sección «Tipos de producto».
  Tests: `shops-subscriptions.spec` 6/6, shared +4 en `shop.test` + E2E 37/37.
  Sigue v0.1.418 (estadísticas, conversiones, botones insertables, widget y
  asistente/MCP).

- **2026-11-12 · v0.1.416** — **Productos digitales, servicios, pedidos sin
  costo y «Mis pedidos»** (quinta versión de la tienda; el plan pasa a siete:
  suscripciones en v0.1.417 y estadísticas/conversiones/botones/widget/
  asistente en v0.1.418). Editor → Catálogo → **«Productos digitales y
  servicios»**: columna «Tipo» (Físico/Digital/Servicio) y columna de archivos
  para descargar (se crean con un clic), días y veces de descarga, la agenda
  de los servicios y a qué servicio va cada producto. Lo digital no pide
  envío; al pagar, los enlaces llegan por correo y en la página del pedido
  (migración 0123: contador por archivo con tope en paralelo, URL firmada de 5
  min). Los servicios no van al carrito: «Agendar» abre la agenda con el
  servicio ya elegido. Pedidos de $0: pagados al momento. **«Mis pedidos»**:
  el correo recibe un enlace de 7 días con sus pedidos y descargas (misma
  respuesta haya o no pedidos, frenos por IP y por correo). El E2E atrapó un
  servicio sin quien lo atienda que llevaba a una agenda que no lo mostraba:
  ahora la tienda usa el mismo criterio que la agenda. De paso, la página de
  un pedido dice «Tu pedido» (repetía el número). Tests:
  `shops-digital.spec` 5/5, shared +6 en `shop.test`, tienda 31/31 + E2E
  40/40. Sigue v0.1.417 (suscripciones desde la tienda).

- **2026-11-12 · v0.1.415** — **Envíos por zona y cupones** (cuarta de seis
  versiones). Pago y entrega: tiempo de entrega, «envío gratis desde» y
  **zonas** (costo, tiempo y «gratis desde» propios) en las entregas con
  dirección; la página pide la zona, cobra su costo y avisa «Te faltan $X
  para el envío gratis» (cuenta con el descuento). Sección nueva **Cupones**
  (`shop_coupons`, migración 0122): porcentaje, monto fijo o envío gratis,
  compra mínima, fechas, usos en total y una vez por cliente, productos o
  categorías; la página tiene «¿Tienes un cupón?» y `?cupon=CODIGO` lo deja
  puesto. Los usos se cuentan de los pedidos bajo el candado del cupón
  (cancelar devuelve el uso; dos compras por el último, una gana). Columnas
  «Descuento» y «Cupón» en Pedidos (una tienda de antes las recibe al crear su
  primer cupón). Freno de códigos fallidos por IP. El E2E atrapó un clic
  perdido: el aviso rojo del monto desaparecía al salir del campo y la página
  se movía bajo el mouse; ahora los avisos salen al guardar. Tests:
  `shops-coupons.spec` 7/7, shared 22 en `shop.test`, tienda/cobros/plataforma
  73/73, front 913 + E2E 33/33 (escritorio y celular oscuro). Sigue v0.1.416
  (digital, servicio y «Mis pedidos»).

- **2026-11-12 · v0.1.414** — **Productos con variantes** (tercera de seis
  versiones). Editor → Catálogo → **Variantes**: hasta 3 campos (Talla, Color)
  y cada combinación es una subtarea del producto con su precio, stock, SKU y
  foto (lo vacío lo toma del producto; la visibilidad la decide el producto).
  La página pública muestra «Desde $…», la hoja con un selector por atributo
  (agotado tachado, inexistente deshabilitado) y el pedido descuenta el stock
  de la variante con la línea «Producto · M / Rojo». «Crear variantes de un
  producto» crea sólo las combinaciones que faltan por el alta de siempre
  (bitácora `shop.variants_create`). El E2E atrapó un parpadeo: cada toque
  redibujaba la hoja con su animación; ahora se redibuja quieta y conserva
  scroll y foco. Sin migración. Tests: `shops-variants.spec` 4/4, shared 904,
  front 913, tienda/cobros/registros 56/56 + E2E 29/29 (escritorio y celular).
  Sigue v0.1.415 (envíos por zona y cupones).

- **2026-11-12 · v0.1.413** — **La tienda cobra en línea** (segunda de seis
  versiones). Editor → Pago y entrega → **«Pago en línea»**: la cuenta de
  Mercado Pago, Wompi o PayPal del EQUIPO (se elige sola si hay una; una
  privada se descarta), cuánto tiempo tiene para pagar (30 min por defecto) y
  aviso si la moneda no la acepta. El pedido aparta el stock con `expires_at`,
  el link nace después del commit (`createForShop`) y la persona va directo a
  pagar; si cierra el checkout le llega «Completa el pago» con el botón. Al
  equipo no le llega nada hasta que entra el pago. `settlePaid` (sólo desde el
  aviso releído, la vuelta del checkout que pregunta al proveedor o el barrido)
  da por pagado una vez; el barrido cada minuto (`shop-tasks`) pregunta al
  proveedor antes de cancelar; pago tardío → revive si el stock alcanza o
  queda cancelado+pagado con aviso al equipo. Proveedor caído → pedido
  cancelado en el acto, 503 y un Problema (fuente nueva `shop`). La ficha del
  pedido dice «Esperando el pago en línea… hasta» con «Copiar link de pago».
  Sin migración. Tests: `shops-online.spec` 7/7, `shops.spec` 8/8,
  cobros/agenda/problemas 41/41, shared 899, front 913 + E2E 41/41 contra el
  Mercado Pago simulado (escritorio y celular oscuro). En http de desarrollo
  las pasarelas no reciben la vuelta ni la URL de avisos (sólo https): el E2E
  simula ambas. Falta la prueba con cuentas reales. Sigue v0.1.414
  (productos variables).

- **2026-11-12 · v0.1.412** — **Tienda desde una lista: catálogo, carrito y
  pedido** (primera de seis versiones; el usuario: «haz todos los pasos excepto
  el 3», sin SEO). Configuración de la lista → **Tienda** crea la tienda
  (`shops`, migración 0121, RLS) con las columnas del producto sugeridas, y un
  editor a pantalla completa (Catálogo · Diseño · Pago · Compra · Quién vende ·
  Pedidos · Publicar) con la página real de vista previa. Los pedidos caen en
  tres listas comunes armadas con el motor de plantillas (Pedidos `PED-0001`,
  Líneas, Clientes por correo) con kanban y tablero; sólo lo que escribe la
  tienda lleva candado (`shop_orders_of`). El pedido nace en UNA transacción:
  productos bloqueados, carrito recalculado desde la base (409
  `shop_cart_changed`), stock descontado, `shop_orders` con lo cobrado; aviso
  nuevo `shop` (campana, correo, push). Cancelar devuelve el stock; «Marcar como
  pagado» en la ficha. Página pública por el API con caché de 30 s, CSP por
  hash, sello + trampa, límites por IP/tienda/correo, captcha y autorización de
  datos opcionales, y los datos de quien vende obligatorios antes de publicar.
  Pago por WhatsApp (302 a `wa.me`, el número nunca viaja a la página),
  transferencia o contra entrega. Fotos con `sharp` (dependencia nueva) en
  160-1200 px WebP. `noindex` siempre; módulo sólo en planes pagos; el operador
  suspende tiendas. Migrar una empresa no las lleva (se avisa). Ayuda: guía
  `shop`, módulo **Tienda online** en Aprende (3 artículos, 2 ilustraciones) y
  novedad. Tests: `shops.spec` 8/8, shared 898, front 913 + E2E 47/47 en
  escritorio y celular oscuro; el E2E atrapó el botón de WhatsApp de la página
  del pedido con una ruta rota. Sigue v0.1.413 (pago en línea).

- **2026-11-11 · v0.1.411** — **Automatizaciones en carpetas: el índice de
  cada lista rediseñado** (pedido del usuario mientras salía v0.1.410: "la vista
  donde se ven todas las automatizaciones… ordenar por carpetas… una lista con 20
  automatizaciones se hace difícil de entender cuál es cuál"). **Carpetas por
  lista**: `automations.folder` (migración 0120 + índice parcial) y el orden en
  `lists.settings.automation_folders` (así existen vacías); reglas puras en
  `automation-folders.ts` (shared: nombre ≤60, igualdad sin tildes ni
  mayúsculas, tope 100, mezcla con las que se usan); `GET/POST
  /lists/:l/automations/folders` (crear/renombrar/eliminar/ordenar) y `POST
  …/move` (mover a un nombre nuevo crea la carpeta), con `manage_automations`.
  Renombrar arrastra a sus automatizaciones, eliminar las deja sin carpeta, y
  **mover no edita** (ni `updated_at` ni versión). Duplicar conserva la carpeta,
  migrar una empresa la lleva, `get_list_schema` la muestra. **Índice nuevo**
  (`AutomationsPage` + `AutomationRow` + `automationIndex.ts` puro): fila
  compacta (interruptor optimista, qué hace en una línea, «Corrió / Falló
  hace…», motivo de la falla, menú con «Mover a carpeta ›»), buscador (nombre,
  carpeta y lo que hace, sin tildes), filtros Todas/Activas/Pausadas/Con fallas,
  Agrupar (carpeta/disparador/nada) y Ordenar recordados en el dispositivo,
  secciones plegables con su menú (renombrar en el lugar, subir/bajar,
  eliminar), selección con Mayús y barra para mover/activar/pausar varias, y
  arrastrar hasta una carpeta. Ayuda: sección nueva en Aprende con la captura
  `auto-carpetas` (grabada en local 6/6), guía `automation-folders`, paso del
  recorrido y novedad. Tests de shared, front y API + E2E 36/36 en escritorio y
  36/36 en celular oscuro.

- **2026-11-11 · v0.1.410** — **«Compartir» de la lista rediseñado** (pedido
  del usuario con captura: "esta pantalla también deberíamos mejorarla
  visualmente"). La ventana era una columna con tres secciones apiladas (enlace,
  personas, equipos, personas de afuera, página pública), cada una con su propio
  buscador y nivel, y un texto con voseo. Ahora: dos pestañas (**Personas** con
  contador · **Enlace público** con punto verde si está publicada); en Personas
  UN buscador (personas de la empresa, equipos y, si se escribe un correo que no
  es de nadie, «Invitar a…» como persona de afuera, con «Puede ver» o «Puede
  editar» según el nivel elegido) y **Quién tiene acceso** en una sola lista
  (Todos en la empresa con el atajo a «Permisos por rol», equipos, personas y de
  afuera con su nivel en línea y ×); abajo «Copiar enlace». En Enlace público:
  tarjeta con interruptor, enlace con copiar y abrir, registros/vence/columnas,
  insertar plegado con los sitios como etiquetas, pie con «Descartar» y
  «Guardar». Pantalla completa en el celular. **Bug de paso**: abierto desde el
  menú lateral, «Copiar enlace» copiaba la pantalla de atrás y no la lista.
  Ayuda (Aprende, guías, escenarios de capturas) y novedad al día. **Pedido
  nuevo del usuario durante esta versión** (queda para v0.1.411): mejorar la
  vista con todas las automatizaciones de una lista —con 20 o más no se entiende
  cuál es cuál— con carpetas u otra forma de ordenarlas.
- **2026-11-11 · v0.1.409** — **El widget, más liviano + la «dirección rápida»
  por Cloudflare** (pregunta del usuario: "¿ese widget es súper liviano?… va a
  cargar en todas las secciones de los sitios de los clientes y no quiero que me
  consuma recursos del servidor ni lo ponga lento; analiza y dime qué opciones
  hay" → eligió «la A y la B»). Medido antes: el servidor aguantaba (~0,13 ms de
  CPU por pedido), pero cada visitante pedía de más. A: estadística «apareció»
  y saludo por VISITA, logo recién al abrir por una dirección fija cacheada un
  año (no una URL firmada que cambiaba cada hora), página del widget 5 minutos
  en el navegador, `embed.js` minificado (4,5 KB por la red). B: dirección
  aparte para lo insertado, detrás de Cloudflare (la app y los dominios propios
  siguen directos), con la IP real por los rangos de Cloudflare y un
  «Comprobar» que revisa cada paso; los códigos nuevos salen por ahí (salvo las
  empresas con dominio propio). De paso: los formularios nunca recibían el
  dominio propio de la empresa para sus enlaces (al módulo le faltaba
  `DomainsModule`). Decisión: no se genera una versión chica del logo (sólo se
  pide al abrir). **Pendiente del operador**: configurar la dirección
  (CNAME en gris → alias + certificado en ServerAvatar → naranja + SSL Full
  strict → Cache Rule → apagar Email Obfuscation y Rocket Loader → dominios del
  captcha → «Comprobar» y «Guardar»). Detalle en `CLAUDE.md` §5 y ADR-S102.
- **2026-11-11 · v0.1.408** — **El editor del widget de contacto, rediseñado**
  (pedido del usuario con captura: "esta interfaz del widget de contacto no está
  casi bonita ni pulida, mejora esa interfaz… hablo del editor también"). Usa el
  MISMO kit que formularios y agenda: pantalla completa, menú de secciones por
  grupos con su estado en palabras (Botones, Apariencia, Horario, Dónde aparece,
  Saludo, Instalar), panel con nombre y vista previa a todo el alto en Computador
  o Celular. Lo que falta para publicar lleva a su sección. Bugs de la vista
  previa: en el escritorio se armaba como en un celular (la columna medía menos
  de 640 px), «Cerrado» dejaba el panel abierto y en pantalla completa quedaba
  una franja del sitio. Detalle en `CLAUDE.md` §5 y el addendum v0.1.408 de
  ADR-S99. No hay escenario de capturas del widget: nada que regrabar.
- **2026-11-11 · v0.1.407** — **Arrastrar en la vista previa + Estructura por
  bloques + color de la tarjeta + fondo del editor** (cuatro reportes del
  usuario mirando la v0.1.406: "el campo de correo sigue teniendo un texto de
  ayuda pese a que lo borro", "los campos no son drag and drop, no se pueden
  mover ni redimensionar", "lo principal confuso es la Estructura: no se sabe
  qué sección es cuál" y "controlar el color de fondo de la tarjeta… y un fondo
  que no se publique, para ver las letras blancas mientras edito un formulario
  sin fondo para un sitio oscuro; opcional decidir si se publica"). Detalle en
  `CLAUDE.md` §5 y el addendum v0.1.407 de ADR-S94. Ojo: los formularios
  guardados con «Texto de ejemplo» vacío ya no muestran el ejemplo automático
  del correo/enlace/duración (el panel ofrece ponerlo con un clic). No se
  regrabaron capturas (regla 10): las de formularios y agenda muestran la
  Estructura anterior hasta que se toque su escenario.
- **2026-11-11 · v0.1.406** — **Editores de formularios y agenda reordenados +
  configuración de la lista con menú lateral** (pedido del usuario, con el
  modelo cambiado a Opus 5.5: "las barras laterales siguen siendo confusas, no
  se entiende cuáles son de contenido y cuáles de ajustes… hazlo como el popup
  de compartir" y "el menú de configurar lista se desliza horizontalmente, con
  tantas opciones no es lo mejor"). Kit común `admin/builder/BuilderShell.tsx`;
  detalle en `CLAUDE.md` §5 y el addendum v0.1.406 de ADR-S94. El administrador
  de campos perdió su columna «Por tipo / Otras listas» (chips arriba; para
  saltar a otra lista se usa el panel lateral). Se regraban las capturas de
  formularios, agenda, listas y campos, y las que muestran la configuración de
  la lista (los escenarios cambiaron «pestaña» → «sección» y dos selectores).
- **2026-11-11 · v0.1.405** — **Rendimiento y robustez a escala** (segunda
  mitad del pedido de la auditoría). Tres frentes: colas/tareas, API/base y
  frontend/CI; detalle en `CLAUDE.md` §5 y ADR-S101. Los agentes se retomaron
  tras el corte por límite de uso (sus worktrees originales se habían perdido;
  rehicieron en `g1-workers`, `g2-api`, `g3-front`). Lo no hecho quedó listado
  en §10.
- **2026-11-11 · v0.1.404** — **Auditoría de seguridad III** (pedido del
  usuario: usar la skill de auditoría de Cloudflare y corregir todo, más
  rendimiento y estructura). 33 + 9 hallazgos confirmados, ninguno crítico;
  corregidos con pruebas de regresión por seis frentes (auth, despliegue y
  público, conexiones/automatizaciones, archivos y ACL, límites, segunda ola).
  Detalle en `CLAUDE.md` §5 y ADR-S100. Los agentes de corrección de
  rendimiento se cortaron por el límite semanal de uso: ese lote queda para
  v0.1.405. Se ofreció al usuario revisar por el MCP (sólo lectura) qué
  automatizaciones suyas usan una conexión contra otro servidor — **sin
  aprobar todavía; no consultar producción sin su visto bueno**. Trampas: los
  agentes en worktrees viven en `.claude/worktrees/` (excluido en
  `.git/info/exclude`); el daemon de Docker hay que arrancarlo a mano
  (`nohup dockerd &`) tras un reinicio del contenedor.
- **2026-11-11 · v0.1.403** — **Los permisos de la clave de Whats, a la
  vista** (reporte del usuario: las instrucciones de conexión no decían que
  la clave necesita además `flows.view`, `flows.trigger`, `flows.run`,
  `contacts.view`, `contacts.manage`… para ciertas acciones, flujos y
  disparadores). Hecho: los permisos agrupados por lo que habilitan
  (conectar, contactos, etiquetas, grupos, flujos y goteos, bandeja, bajas)
  en la ventana de conexión, tildados o faltantes al tocar «Buscar mis
  cuentas», con «Copiar los que faltan»; los pasos explican qué marcar; aviso
  al conectar; la misma lista en la página de la conexión. **De paso** (otro
  reporte que llegó de una conexión por MCP: «Activar un flujo no devuelve el
  id de la ejecución, por ejemplo {{flujo.ejecucion_id}}»): el id SÍ se
  devuelve desde v0.1.401 como `{{whats.ejecucion_id}}`, pero el bloque
  `connectors` de `get_list_schema` no mostraba las salidas de las acciones
  de Whats; ahora las trae, con una nota de cómo guardarlo en el registro. No
  se agregó un alias `{{flujo.*}}`: todas las salidas de Whats van bajo
  `{{whats.*}}`. Queda: lo mismo de siempre (confirmar con avisos reales la
  forma de los eventos que no son de mensajes).
- **2026-11-11 · v0.1.402** — **El conector completo de WhatsApp (Whats):
  los disparadores** (segunda mitad del pedido de v0.1.401, con lo aprobado:
  sin citas ni pagos). Hecho: un disparador nuevo, **«Cuando pasa algo en
  Whats»** (`whats_event`), con 7 eventos —estado de un mensaje enviado
  (elige cuáles; falló por defecto), contacto nuevo, baja, conversación
  (empezó/asignada/resuelta), calificación, clic en un enlace y formulario
  (enviado/confirmado)—, conexión opcional, campo del teléfono y qué hacer si
  no hay registro (crearlo o no hacer nada). El registro: el que mandó el
  mensaje, o por teléfono con y sin indicativo; varios → el vinculado al
  contacto, si no **falla con los ids**; un aviso con sólo el contacto le pide
  el teléfono a Whats (permiso `contacts.view`, el editor lo avisa). Whats
  manda sólo los avisos que usan las automatizaciones activas (se ajusta al
  guardar o pausar); dedup por automatización. Variables `{{whatsapp.*}}`
  (estado, motivo, correo, calificación, enlace…) y `{{payload.…}}`. De paso:
  **bug** — «Cuando llega un mensaje de WhatsApp» perdía la conexión elegida
  al guardar; `{{whatsapp.archivo}}`; y aviso si el número tiene apagado
  «Recibir mensajes» en Whats (al conectar y en la página de la conexión; era
  el último punto de la propuesta). **Lectura de avisos reales**: las
  entregas guardadas que se pudieron leer no traían el cuerpo, así que los
  eventos que no son de mensajes se leen con tolerancia (SUPUESTO marcado).
  Verificado: 6 tests nuevos y uno extendido en `whatsapp-web.spec` (20/20), suites de
  automatizaciones/WhatsApp/asistente/MCP 186/186, shared 861 (6 nuevos),
  front 855 (2 nuevos), y E2E navegador 28/28 contra el Whats simulado
  (escritorio y celular oscuro). Queda: confirmar con avisos reales la forma de
  esos eventos.
- **2026-11-11 · v0.1.401** — **El conector completo de WhatsApp (Whats):
  las acciones**. Pedido del usuario con la documentación completa de la API
  v1 de Whats (Zender): «rediseñar el conector como un conector completo:
  acciones para cada operación útil y disparadores desde los webhooks…
  propón la lista y espera mi aprobación». Propuse la lista y aprobó con:
  **no enviar a grupos de WhatsApp**, **crear el contacto si no existe**
  (recomendado), **sin eventos de citas ni pagos**, **sin «asignar
  conversación»**, y autorizó **leer (sin cambiar nada) las entregas de avisos
  reales de su cuenta** para confirmar la forma de los payloads (se usa en
  v0.1.402). Se partió en dos: **v0.1.401 = acciones**, v0.1.402 =
  disparadores. Hecho: 17 acciones (catálogo en shared, reglas puras en
  `whats-actions.ts`), contacto por teléfono con caché de 30 días, etiquetas y
  grupos por nombre (se crean si faltan), flujos y goteos por id, `{{whats.*}}`
  para los pasos siguientes, red fuera de la transacción, errores en palabras y
  Problema si falla la clave; editor con listas de la cuenta, filas
  clave→valor, aviso de permisos y «Ver qué haría / Hacerlo de verdad»;
  página de la conexión con cuántas acciones permite la clave; asistente/MCP.
  Verificado: 5 tests de integración nuevos (14/14 en `whatsapp-web.spec`),
  suites de WhatsApp/conectores/automatizaciones/MCP 170/170, front 853, shared
  855, y E2E navegador 33/33 contra el Whats simulado (escritorio y celular
  oscuro). **Ojo**: la clave de Whats que el usuario creó antes sólo tiene los
  permisos de mandar y recibir; para usar las acciones nuevas tiene que crear
  una con los permisos de contactos, etiquetas, grupos, flujos y bandeja (la
  página de la conexión lo dice). Queda: v0.1.402 (disparadores).
- **2026-11-10 · v0.1.400** — **WhatsApp (Whats) y WhatsApp (WAS) con sus
  nombres + «Reemplazar en automatizaciones»**. Pedidos del usuario: «estás
  confundiendo a los usuarios: la nueva app es Whats, no WAS; WAS es la versión
  anterior (que por el momento debe seguir funcional)» y «¿cómo reemplazo un
  nodo o conector? en algunas debo cambiar el conector de un número que conecté
  con WAS o por API directamente y quiero reemplazarlo por el de Whats».
  **Decisión**: `whatsapp_web` = «WhatsApp (Whats)», `whatsapp` = «WhatsApp
  (WAS)» (la anterior, sin cambios de funcionamiento); migración 0116 renombra
  las conexiones con nombre automático. Botón «Reemplazar en automatizaciones»
  (en la fila de la conexión nueva) / «Pasar a otra conexión» (en la vieja):
  agrupa por origen —conexiones compatibles y llamadas directas a la API de WAS
  por cuenta—, la persona elige, cada automatización guarda una versión.
  Cambiar «Tipo de acción» en el editor conserva los datos. Bug de paso: el uso
  de una conexión no contaba los bucles «Repetir por cada vinculado».
  **Pendiente del usuario**: tras actualizar, conectar WhatsApp (Whats) y pasar
  sus automatizaciones con el botón (no se tocó su workspace: sólo se leyó por
  el MCP para ver la forma de sus llamadas directas). Queda: nada abierto.
- **2026-11-10 · v0.1.399** — **El webhook entrante crea o actualiza un
  registro** (reporte del usuario con datos de producción del cliente Binapps:
  la automatización 131 de «oportunidades» terminaba siempre en «success» con
  «Sin registro en contexto» y la 16 no creaba la oportunidad). Caso: el
  sistema de WhatsApp manda `POST {"record_id": 5134, "respuesta": "2"}`, la
  automatización pone `estado_demo` = cancelada en ESA oportunidad y la 24
  («Cuando cambia un campo») cancela la reunión en Teams. **Decisión con el
  usuario**: se busca por el id del registro (único en toda la app; uno de otra
  lista cuenta como «no existe») o por un campo «Sin repetidos» / ID
  automático; nunca «el más reciente» — si hay repetidos de antes, la corrida
  falla con los ids; no encontrado en «Actualizar» → corrida Cancelada con el
  motivo («sí, déjalo así y arranca»). Modos Nada / Crear / Actualizar /
  Actualizar o crear, clave con ruta, escribir los datos del JSON, cadena con
  tope configurable (`AUTOMATIONS_MAX_CHAIN_DEPTH`, default 3), secreto
  opcional (`X-Webhook-Secret`, migración 0115), JSON de ejemplo armado solo,
  «Escuchar datos de prueba» con el registro que encontraría y condiciones
  sobre `payload.x` en el «Si / sino». **Bugs encontrados**: «Probar» estaba
  roto en producción desde v0.1.371 (ciclo de imports → el motor quedaba
  `undefined`; `forwardRef` + `apps/api/scripts/check-di.cjs` en el CI), y el
  editor perdía la configuración nueva al guardar (`cleanTriggerConfig`).
  **Pendiente del usuario**: en Binapps, configurar la automatización 131 con
  «Actualizar uno existente» por `record_id` (no se tocó producción sin su
  permiso). Queda: nada abierto de este pedido.
- **2026-11-10 · v0.1.398** — **El editor del widget ya no saca el cursor
  del campo** (reporte del usuario con captura: «cada vez que tecleo una tecla
  me saca del campo»). Causa: con el panel de la vista previa en «Abierto»,
  cada cambio (180 ms después de la última tecla) rearmaba el widget del
  iframe y `setOpen(true)` le daba el foco a su primer botón a los 30 ms — el
  iframe le quitaba el foco al campo del editor. Pasaba con todo lo que cambia
  la vista previa (número, mensaje, nombre del botón, saludo…), no con el
  nombre del widget. Arreglo en `apps/web/app/public-widget/main.ts`:
  `setOpen(next, moveFocus = true)` y el mensaje `imb-w-preview` abre con
  `moveFocus = false`; tocar o usar el teclado dentro del widget sigue
  llevando el foco como antes. Revisados el formulario y la agenda: sus vistas
  previas no mueven el foco al re-dibujarse. E2E nuevo `e2e-widget-typing`
  (número tecleado despacio, mensaje, nombre del botón y del widget): con el
  código viejo pierde el foco en 16 de 16 teclas; con el arreglo 8/8 en
  escritorio y 7/7 en celular oscuro; los de v0.1.395 (32/32) y v0.1.396
  (24/24) siguen en verde. Novedad «Editar el widget de contacto sin perder lo
  que escribes». Viaja también la regla nueva de reportar cada versión.
- **2026-11-10 · v0.1.397** — **Compartir rediseñado** (pedido del usuario:
  «se ve muy feo, no es eficiente y se desperdicia mucho espacio»). Addendum
  ADR-S95. La ventana de Compartir de formularios y agendas pasa a **dos
  pestañas** en un control segmentado: **Enlace y QR** (el enlace con
  «Copiar», atajos a WhatsApp, correo, abrir y la hoja de compartir del
  sistema, la tarjeta del QR y, en la agenda, «Cambiar la dirección» al pie)
  en una ventana de 560 px que mide lo que tiene; e **Insertar en tu sitio**
  (1200 px) en tres pasos —cómo va, ajústalo, copia el código— con el código
  completo y coloreado, «¿Prefieres usar un botón que ya tienes?» plegado, los
  **sitios permitidos plegados y como etiquetas** (se limpian solos: sin la
  ruta ni la barra final) y la vista previa a todo el alto, en **computador o
  celular**. «El código QR» de Ajustes de la agenda abre la pestaña del enlace
  con el QR marcado. **Encontrado en el camino**: la librería del QR le ponía
  168 px en línea al dibujo, así que el tamaño de las clases nunca se aplicaba.
  Ayuda al día (guía de insertar, Aprende de formularios y agenda), novedad, y
  se regraban las capturas de publicar en formularios y agenda. Tests: 4
  nuevos del front (847 en verde), shared 833 + E2E navegador 27/27 en
  escritorio claro, 25/25 en celular oscuro y el acceso al QR desde la agenda.

- **2026-11-10 · v0.1.396** — **Widget de contacto: dónde aparece, saludo y
  estadísticas** (tercera y última entrega de «Hazlas todas»; cierra la idea
  D7). Addendum ADR-S99. (1) **Dónde aparece**: páginas (todas / sólo las que
  contienen / todas menos, por palabras de la dirección), dispositivo,
  aparece a los N segundos o al bajar el N %; lo decide la página del widget
  con lo que cuenta `embed.js` (ahora manda el tiempo en la página y cuánto
  bajó, y avisa al bajar sólo si se lo piden) y, mientras no toca, el marco
  mide cero. (2) **Saludo** junto al botón, con un texto distinto por página
  y su demora; tocarlo abre el widget; cerrarlo o abrir el widget lo guarda
  en la visita. (3) **Estadísticas** por widget y día (`widget_stats`,
  migración 0114, Redis → Postgres como las de formularios): apariciones,
  aperturas, toques y contactos por botón, saludo visto/tocado, celular o
  computador; pestaña Estadísticas en el editor. **Encontrado en el E2E**: la
  vista previa arrancaba «Abierta» y el saludo no se veía (ahora se muestra
  cerrada al editarlo); el globo del saludo salía angosto porque el marco
  todavía medía sólo el botón (ancho natural hasta 280 px); y un `embed.js`
  viejo en caché no manda el scroll, así que esa regla no se espera. Tests:
  shared 833, front 843, `contact-widgets.spec` 7/7 + E2E navegador 24/24 en
  escritorio claro y celular oscuro con un sitio de otro origen.

- **2026-11-10 · v0.1.395** — **Widget de contacto: varias personas, horario
  y formularios como un chat** (segunda de las tres entregas de «Hazlas
  todas»). Addendum ADR-S99. (1) **Varias personas atienden**: en el botón de
  WhatsApp, cada persona con su número (y su usuario del equipo, opcional);
  los contactos se reparten **por turnos** (contador en Redis por widget y
  botón) o **al azar**, `{{asesor}}` va al mensaje y **«Asignar el registro a
  quien atiende»** pone a esa persona en un campo Persona del formulario de
  captura. Ningún número viaja a la página; quien se fue del equipo deja de
  recibir registros asignados. (2) **Horario de atención** (pestaña Horario):
  días y tramos, zona horaria, festivos del país, «En línea» y el mensaje de
  fuera de horario; la página decide sola con su reloj (la caché no se
  invalida cada minuto) y cada botón elige si se ve siempre, sólo en horario o
  sólo fuera; la vista previa muestra «Ahora / En horario / Fuera de horario».
  (3) **Formularios como un chat**: `layout: 'chat'` (y `?imb_chat=1` desde
  el widget, «Abrirlo como un chat» por botón): pregunta como mensaje,
  respuestas como burbujas que llevan de vuelta, «escribiendo…». (4) Idea
  nueva «Responde por WhatsApp a quien te escribió desde el widget». Ayuda:
  guía del widget, Aprende (secciones nuevas con la ilustración
  `widget-horario`), novedad con carrusel. Tests: shared 826, front 843,
  `contact-widgets.spec` 6/6 + E2E navegador 32/32 en escritorio claro y
  celular oscuro (turnos 1→2→3, asignación, chat con burbujas, cerrado con
  «Abrimos…» y sólo el formulario). **Encontrado en el E2E**: el navegador
  guarda la página del widget 30 s (`max-age=30`), así que verificar un cambio
  de horario exige otro contexto. Sigue v0.1.396.

- **2026-11-10 · v0.1.394** — **Widget de contacto para el sitio** (pedido
  del usuario: «botones de contacto como los de WhatsApp o contactar ahora, o un
  formulario que se abre como un chat flotante lateral… pedir nombre y celular,
  que quede el registro y con eso enviar un mensaje por WhatsApp»; respondió
  «Hazlas todas» a las tres entregas propuestas). ADR-S99. Un botón fijo en una
  esquina del sitio (un solo `<script>`, el `embed.js` de siempre con
  `data-imagina-widget`) que abre un panel tipo chat o botones apilados con
  WhatsApp, un formulario o la agenda (dentro del panel), llamar, correo o un
  enlace; en el celular pantalla completa o una barra fija abajo. **«WhatsApp con
  datos primero»**: el formulario corto va en el panel, el registro queda en la
  lista y WhatsApp abre con el mensaje armado con las respuestas y la página.
  El número de WhatsApp nunca viaja a la página (redirección 302 desde la app).
  Ajustes → Widget de contacto con vista previa real (computador/celular,
  abierto/cerrado), y «Crear un widget con este formulario» desde Compartir de
  un formulario. Migrar empresa los lleva con código nuevo; borrarla los borra.
  **Encontrado en el E2E**: el interruptor de publicar no se movía (la lección
  de v0.1.207 otra vez) y la sombra del panel se cortaba en el borde del marco
  (más aire alrededor y sombras más suaves); el panel ahora mide su contenido
  en el inicio. Siguen v0.1.395 (piel de chat, asesores, horario, receta) y
  v0.1.396 (saludo, reglas por página, estadísticas).

- **2026-11-10 · v0.1.393** — **Integraciones y tareas periódicas a escala**
  (segunda mitad del pedido «que la app aguante miles de empresas con
  automatizaciones e integraciones corriendo»). Se revisó cada barrido
  periódico; tres eran bugs que la carga real iba a mostrar y la prueba nueva
  de cada uno falla con la versión anterior: (1) **recordatorios de citas** —
  con más de 200 citas en las próximas dos semanas de TODAS las empresas, las
  primeras 200 por fecha (ya avisadas) tapaban al resto y el «24 horas antes»
  no salía; (2) **suscripciones** de planes sin el módulo tapaban la fila de la
  revisión (se salteaban sin marcarse); (3) la **cola de SMS** por orden de
  llegada: un envío masivo de una empresa dejaba a las demás detrás. Además:
  recordatorios de avisos trabados por empresas archivadas; el resumen diario
  en una consulta (antes una transacción por empresa por hora); recurrencias
  con «repetir hasta» cumplido que se tomaban cada 5 min para siempre
  (`stopped_value`, migración 0112); buzones IMAP callados a cada 2-3 min y
  `HELPDESK_POLL_CONCURRENCY`; calendarios 6 a la vez; tope de 20 s a los
  proveedores de cobro de la plataforma; Redis sin `KEYS`/`SCAN` y
  `incrWithTtl` atómico en todos los frenos; **retención** hora a hora de
  avisos, recordatorios, Problemas resueltos, corridas de agentes, SMS e
  historial de ediciones masivas (la actividad y la bitácora NO); avisos de
  tienda y sitio en su propia cola; horarios re-registrados en paralelo al
  arrancar. De paso (en v0.1.392): la suite completa atrapó que el correo que
  adjunta un PDF que emite un número tenía que seguir dentro de la
  transacción (si no sale, el número se deshace) — corregido antes de fusionar.

- **2026-11-10 · v0.1.392** — **Automatizaciones a escala** (pedido del
  usuario: «revisa también los demás procesos así; muchas empresas tendrán
  conectados sus WhatsApp, correos u otras integraciones y quiero que la app
  procese con alto rendimiento miles de usuarios corriendo automatizaciones en
  varias listas, casi siempre habrá automatizaciones corriendo; ClickUp y
  Airtable soportan millones y no se ponen lentos»). Se auditó TODO lo que
  corre en segundo plano y se partió en dos versiones: ésta el motor de
  automatizaciones y el costo por cambio; **v0.1.393** las integraciones y las
  tareas periódicas. **Medido antes** con carga simulada contra la API local
  (`pg_stat_database`, `/proc`, perfil de CPU): (1) una sola fila para todos —
  2.000 ediciones de la empresa A dejaban a B esperando **16,5 s** por una
  corrida—; (2) webhooks, correos, WhatsApp, SMS y reuniones se esperaban con
  la transacción abierta (diez lentos vaciaban el pool de 20); (3) cada cambio
  de un registro costaba 8 transacciones aunque la lista no tuviera
  automatizaciones, y ~5 % de la CPU era drizzle armando consultas
  relacionales que nadie usa; (4) los vencimientos recorrían la lista entera
  cada 5 min, todos el mismo minuto; (5) un evento realtime por registro y 2
  consultas por socket por minuto. Qué entró (ADR-S98): **turnos por empresa**
  en la cola (prioridad = pendientes de esa empresa, contador en Redis que el
  worker libera); **la red después del commit** (`AfterCommit`: lo que se
  escribe con la respuesta va en una transacción nueva y corta);
  `AUTOMATIONS_CONCURRENCY` (default 10, antes 5 fijas); lista y campos en una
  transacción; drizzle sin `{ schema }`; el caché de disparadores sabe qué
  campos esperan «al actualizar» y no encola si no se tocó ninguno;
  recurrencias, esperas y avisos no consultan si no hay nada que hacer;
  **vencimientos por ventana** con revisión completa cada 6 h y un minuto por
  automatización; índices en `automation_runs` (migración 0111); realtime como
  mucho un aviso por lista y segundo, sockets en tandas de 500. **Después**:
  sin automatizaciones 8,1 → 3,1 transacciones por cambio (128 → 174/s); con
  una que no coincide 9,2 → 3,2; con una que corre 23,2 → 13,2 (47 → 71
  corridas/s); con diez 59,3 → 49,2 (225 → 285/s); B detrás de A 16,5 s →
  0,1 s y A termina antes (30,7 → 22,3 s); webhook o correo de 1,2 s sin
  conexión «ociosa en transacción» (la versión anterior falla esas pruebas).
  Queda (v0.1.393, hallazgos de la auditoría): buzones IMAP con una conexión
  nueva por minuto y buzón; recordatorios de citas que aplican el LIMIT antes
  de descartar los ya enviados (bug de corrección); recordatorios de avisos
  trabados por empresas archivadas; el resumen diario recorre todas las
  empresas cada hora; el tick de recurrencias sin LIMIT; la revisión de
  suscripciones con 100 cada 5 min y filas que bloquean la cabeza; la vuelta
  de calendarios en serie; la cola de SMS por orden de id (no por turnos);
  `fetch` sin tope de tiempo en la revisión de Mercado Pago de la plataforma;
  `redis.keys`/`SCAN` sobre todo el espacio de claves; tablas sin retención
  (avisos, recordatorios, incidentes, corridas de agentes, SMS, actividad);
  INCR+EXPIRE no atómico en ~15 lugares; las sincronizaciones de tienda y
  sitio comparten worker con sus avisos; los horarios se re-registran en serie
  al arrancar.

- **2026-11-10 · v0.1.391** — **WhatsApp recibe sólo lo que se usa** (pregunta
  del usuario con captura de la página de la conexión: «no sé qué tan útil sea
  siempre leer los mensajes entrantes y guardar el último, la app no es de
  chat; ¿aumenta el consumo con 100 o 1000 empresas? la app tiene que aguantar
  miles de usuarios sin ponerse lenta» → «continúa»). **Medido antes de tocar
  nada** (benchmark de 400 avisos firmados contra la API local, `pg_stat` y
  `/proc`): un mensaje SIN lista costaba 5 transacciones y ~5 ms de CPU para
  nada (sin lista no disparaba ni una automatización: van atadas a una lista);
  un «entregado» sin columna de estado, 4; un mensaje con lista, ~10 y ~8,7 ms,
  y una fila de actividad por mensaje. Qué entró: (a) **necesidades por
  conexión** (`needsInTx`): mensajes si hay lista viva, estados si alguna lista
  muestra el estado, fallas siempre; (b) **WAS se suscribe sólo a eso**
  (`waWebHookEventsFor`, `PATCH /webhooks/{id}` que conserva el secreto) y se
  ajusta solo al cambiar la lista o las columnas, más una revisión cada hora
  (`hooks-reconcile`) que no llama a WAS si ya está bien y que también ajusta
  los avisos registrados por v0.1.389; (c) Meta no deja elegir: se descarta al
  recibir; (d) **recibir barato**: caché de 60 s del token (conexión, secreto,
  necesidades) con versión por empresa, `last_hook_at` como mucho cada minuto,
  el mensaje en UNA transacción, avisos a las pantallas como mucho uno por
  segundo, Redis recuerda los mensajes 2 días (no 7) y los estados nada;
  (e) **bug real encontrado en el E2E**: un número nuevo que manda 3 mensajes
  seguidos creaba 3 registros (se procesaban en paralelo) — candado por
  contacto en Redis, con prueba que falla sin él; (f) la **actividad agrupa**
  los mensajes seguidos (30 min) en una línea («El contacto escribió 3
  mensajes por WhatsApp»); (g) tarjeta **«Qué recibe la app»** en Configurar
  WhatsApp (WAS y Meta), la opción «Ninguna» dice la verdad («no se reciben
  los mensajes que te escriben») y «Guardar» espera a «Preparar columnas»
  (si no, pisaba el mapeo). **Después**: mensaje sin lista y estado sin
  columna → WAS ya no los manda (y si llegan, 0 transacciones); mensaje de un
  contacto existente 10 → 1 transacción, CPU ~8,4 → ~5,6 ms; 800 mensajes de
  50 contactos: 850 filas de actividad → 100. Respuesta al usuario: el costo
  crece con los MENSAJES, no con las empresas (WhatsApp no consulta nada:
  WAS/Meta avisan), y una empresa que sólo envía avisos ya no recibe casi
  nada. Queda (propuesto, no hecho): revisar con el mismo método los trabajos
  en segundo plano que crecen con la cantidad de empresas (lectura de buzones
  IMAP cada minuto, sincronizaciones SQL/tienda/sitio, revisión de calendarios
  cada 3 min, suscripciones cada 5 min).

- **2026-11-09 · v0.1.390** — **Renombrar integraciones, la ayuda de los
  formularios y publicar sin regrabar capturas** (el usuario confirmó que le
  llegó el mensaje de la prueba real de WAS y pidió tres cosas). (a) **Ponerle
  nombre a una app conectada**: lápiz junto al nombre en Ajustes →
  Integraciones (Enter guarda, Escape cancela, «Volver al nombre automático»);
  `config.custom_name` marca el nombre propio (`custom_name` en el DTO,
  `reset_name` en el PATCH, que rearma «App · cuenta» sin chocar consigo
  misma); el nombre ya viajaba al menú de acciones del editor y ahora también
  a los selectores de cobros, ideas y la página SQL. Renombrar a un nombre
  usado dice el motivo (el mapeo del índice único mira la cadena de `cause` de
  drizzle). (b) **Formularios**: la ayuda de una pregunta caía a la
  **descripción interna del campo** cuando estaba vacía («Sirve para cruzar
  con las cotizaciones… del ERP») y no había forma de quitarla — ahora sólo
  la escrita en el formulario (también en la agenda), con «Usar la descripción
  del campo» para copiarla a propósito; y en preguntas lado a lado la ayuda va
  **debajo del campo**, así los campos quedan alineados. (c) **Publicar más
  rápido**: el release reutiliza las capturas de la versión anterior y graba
  sólo los escenarios que cambiaron (`plan.mjs`, `merge.mjs`, `HC_FILES`);
  esta versión no graba ninguna. **Regla nueva del usuario**: en cambios
  menores no rehacer capturas, ilustraciones, artículos ni recorridos que
  siguen sirviendo (§2). Además: **prueba real de WAS hecha** — mensaje
  entregado, avisos reales con firma válida y leídos bien por la app, aviso de
  prueba borrado, la clave borrada de la sesión. Queda: que revoque la clave.

- **2026-11-09 · v0.1.389** — **WhatsApp (WAS): la versión nueva de WAS como
  segundo proveedor de WhatsApp** (pedido del usuario: WAS/Zender salió en una
  versión nueva que instaló aparte en `whats.imagina.cloud`; adjuntó la
  especificación OpenAPI y preguntó si alcanzaba para la integración → «sí,
  arranca así»). Se verificó la especificación con consultas de SÓLO LECTURA
  contra su cuenta (con la clave de prueba que pegó en el chat, guardada sólo
  en el scratchpad de la sesión, nunca en el repo): los mensajes traen
  `connection.id`, los adjuntos entrantes vienen con `url: null` y los estados
  traen su hora. **Crear un aviso de prueba en su cuenta real lo bloqueó el
  clasificador de permisos** (cambio en una cuenta de terceros): no se
  insistió; la prueba real queda pendiente con su visto bueno. **Pedirle que
  revoque la clave de prueba.** «Lo de los números no sé dónde se saca»: lo
  resuelve «Buscar mis cuentas» (en su cuenta, el número es la cuenta #1).
  Qué entró: integración `whatsapp_web` «WhatsApp (WAS)» (la anterior pasa a
  «WhatsApp (WAS anterior)»); verificación con `/me` (permiso de enviar
  obligatorio, los recomendados se nombran); avisos registrados solos con el
  secreto cifrado, revisados y recreados, y borrados al quitar la conexión;
  firma `t=…,v1=…` con 15 min de tolerancia; cada conexión toma sólo los
  avisos de SU número; mismo motor de WhatsApp oficial (lista de contactos,
  columnas, disparador, Problemas) sin plantillas ni ventana de 24 h; página
  de la conexión con el número y su estado, permisos que faltan y «Registrar
  los avisos de nuevo»; «Enviar WhatsApp» de la ficha con Mensaje y Archivo;
  editor de las acciones con «Probar ahora»; ideas y asistente/MCP al día.
  **White-label**: el nombre de la integración no lleva «Imagina» (lo atrapó el
  test de las novedades), y de paso el mensaje de prueba de las conexiones de
  mensajería dejó de decir «Prueba de conexión de Imagina Base» y el aviso en
  WAS lleva el dominio de la app en el nombre. **De paso**: el motivo de una
  falla de WhatsApp decía «WhatsApp (WhatsApp (WAS) · …)». **Entorno**: el
  usuario de pruebas había quedado sin empresa ni contraseña válida en la base
  de desarrollo (se repuso a mano); doble de WAS nuevo `scripts/dev/fake-was.mjs`
  y, sólo en desarrollo, los avisos se registran con http. Ayuda: guía
  `whatsapp` reescrita con las dos formas, Aprende (sección «WhatsApp (WAS)»
  en mensajería con la ilustración nueva `wab-was-conectar`, comparativa al
  día) y novedad con carrusel. Queda: probar contra el WAS real, y (opcional) un
  botón para mudar las automatizaciones de la conexión anterior a la nueva.

- **2026-11-09 · v0.1.388** — **Una etiqueta de conversión por página y
  duplicar formularios** (pregunta del usuario: «el código de conversión
  mediría todos los formularios; si un cliente quiere medir sólo una landing,
  ¿un formulario para esa landing o redirigir a una página de gracias con la
  etiqueta?»). Recomendación dada: un solo formulario con la conversión
  filtrada por página (en Tag Manager por «Page Path», o sin Tag Manager con un
  script en la landing que escucha `imagina:form-submit`); un formulario aparte
  sólo si la landing es otro embudo; la página de gracias, no para medir (se
  cuenta de más con recargas o visitas directas, se pierde si cierran antes y es
  por formulario). Se ofrecieron dos funciones para hacerlo sin código y el
  usuario aprobó: «sí, hazlas las dos en la próxima versión». (a) **Reglas por
  página** en «Medir conversiones» (formularios y agenda): `page_rules` con
  «Si la página contiene», etiqueta de Google Ads (o ninguna) y el píxel de
  Meta; gana la primera; arriba queda «en las demás páginas»; el enlace
  directo usa siempre esa. Lo decide el SERVIDOR con la página del envío
  (`conversionTargetFor`, shared) y la página pública lo toma del resultado
  (la caché pública no cambia); el `dataLayer` suma `conversion_rule`.
  «Probar con una página» usa la misma función. (b) **Duplicar formulario**
  (`POST /lists/:l/forms/:id/duplicate`, bitácora `form.duplicate`): copia
  todo, sin publicar, con token nuevo y sin respuestas; «X (copia)» / «(copia
  2)»; se abre en el constructor. **Bomba de tiempo atrapada**:
  `booking-payment.spec` elegía «hoy + 5 días hábiles» sin saltar festivos y
  hoy caía en el lunes festivo 16-nov (Independencia de Cartagena) → «ese
  horario ya está tomado»; ahora salta los festivos de Colombia, como
  `booking.spec`. Y en la CI apareció una carrera en la misma prueba: tras el
  pago, la cita se confirma y DESPUÉS se actualiza el registro (por
  `RecordsService.update`); la prueba leía el registro en el medio. Ahora espera
  también el estado del registro (`waitLabel`). **Trampa del entorno**: contenedor nuevo sin `node_modules` ni
  imágenes; Docker Hub con 429 → imágenes de `mirror.gcr.io/library/…`
  re-etiquetadas, y las pruebas con `TESTCONTAINERS_RYUK_DISABLED=true`. Ayuda:
  guía nueva `conversion-per-page`, `forms` y `measure-conversions` al día,
  Aprende (sección «Una etiqueta distinta por página» con las ilustraciones
  nuevas `conversion-page-rules` y `form-duplicate`, fila «Duplicar»), novedad
  con carrusel y anclas `form-conversion-rules`, `booking-conversion-rules` y
  `forms-duplicate`. Tests: 5 de shared (reglas, enlace directo, lectura
  tolerante, nombre de la copia), 2 de integración en `forms-conversion.spec`
  (regla por página en el envío; duplicar), la regla en la agenda en
  `booking.spec` (API 2176, front 835, shared 812 en verde); E2E navegador
  17/17 en escritorio y 18/18 en celular oscuro
  con un sitio de OTRO origen (landing → «Navidad01» sin el píxel y
  `conversion_rule` «Navidad»; contacto → la general con «Lead»).

- **2026-11-07 · v0.1.387** — **Agenda: cobrar al agendar** (segunda mitad del
  pedido del cliente de v0.1.386: «en los agendamientos no hay opción para
  cobrar con alguna de las pasarelas integradas, sólo en los formularios»; el
  usuario respondió «aja y entonces?» y se hizo). Ajustes de la agenda →
  **«Cobrar al agendar»**: la cuenta de cobro del equipo (Mercado Pago, Wompi o
  PayPal; el dinero va a la empresa), **pagar para confirmar** (cita «Esperando
  el pago» con el horario apartado 10-240 min, se confirma sola al pagar o se
  libera; un pago tardío retoma el horario si sigue libre o avisa al equipo) o
  **se confirma y paga después**, precio del servicio o **anticipo** fijo o en
  %, moneda, concepto y si lleva directo a pagar. Por servicio, «sin cobro».
  Ficha: panel «Esperando el pago» con **«Marcar como pagada»** (pagó por otro
  medio; guarda quién y cuándo). Asistente/MCP lo configura. Migración 0110.
  **Bug atrapado en el E2E**: al volver del pago la página decía «Pagado» con la
  cita todavía «Esperando el pago»; ahora la consulta la confirma en el acto.
  Ayuda: artículo «Cobrar al agendar» (ilustración `citas-cobro`), guía
  `booking-payment` y novedad. Tests: `booking-payment.spec` 7, `ai-booking`
  +1, shared 5; E2E 29/29 en escritorio y 29/29 en celular oscuro contra el
  Mercado Pago simulado. **Queda**: probar con cuentas reales (sandbox) en el
  servidor; la vuelta automática del checkout exige `APP_BASE_URL` en https.
- **2026-11-06 · v0.1.386** — **Formularios: de qué página y de qué formulario
  llegó cada registro** (pedido de un cliente del usuario: «al llenar el
  formulario debería tener la opción de agregar la url desde donde se envió…
  no puedo identificar desde qué url llegó ese registro… que se le ponga una
  etiqueta o el nombre del formulario, porque una lista puede tener varios
  formularios… y crear automatizaciones si la url contiene un slug»; en el
  mismo mensaje: «en los agendamientos no hay opción para cobrar», que pasa a
  v0.1.387). La página ya existía desde v0.1.374 pero escondida en «Medir
  conversiones», detrás de un interruptor, sin la consulta y vacía por el
  enlace directo o un marco sin script. Ahora: sección **Ajustes → Origen y
  etiquetas** (página limpia —sin `#`, utm ni ids de clic, con el resto de la
  consulta— por script, por `document.referrer` del marco o por el enlace
  directo; nombre del formulario —interno o título— en una columna de texto;
  hasta 20 **valores fijos** por registro con la regla «lo respondido gana y en
  varias opciones se suman»), el origen viaja al disparador aunque no se guarde
  (y espera la confirmación por correo: migración 0109), filtro **«Sólo si la
  página contiene / excepto si contiene»** y variables
  `{{formulario.nombre|titulo|pagina|llego_desde|utm_*}}`. En la agenda las
  columnas de origen pasan a «De dónde llegó cada cita». Ayuda: artículo
  «De dónde llegó cada registro» en Aprende con la ilustración `form-origin`,
  guía `form-origin`, paso del recorrido y novedad. Tests: shared 9, API 5
  (`forms-origin.spec`) + re-mapeo, front 1 nuevo; E2E 27/27 en escritorio y
  28/28 en celular oscuro con un sitio de otro origen (con script, sin script y
  enlace directo).
- **2026-11-06 · v0.1.385** — **«Más usadas» en lugar de «Recientes»** (pedido
  del usuario: «lo de recientes no debería ser recientes porque es molesto que
  cambie tanto… debería ser como lo más usado… también se debería poder activar
  o desactivar por usuario y que por defecto venga activado. Analiza cómo sería
  mejor hacerlo» → análisis → «Sí, hazlo así»). Diagnóstico: «Recientes»
  ordenaba por lo último abierto y cada registro abierto un momento la
  encabezaba. Ahora cuenta sólo entrar a una lista o a un tablero (máx. una vez
  cada 30 min), por frecuencia con caducidad (vida media 14 días), con 2 días
  distintos para aparecer, 5 a la vista y un orden fijo durante la sesión (lo
  nuevo entra al final; se reordena al día siguiente o al reabrir). Se guarda en
  la cuenta por empresa (`memberships.settings.most_used`, cola del navegador
  enviada cada minuto) y se apaga desde el «…» de la sección (con «Deshacer») o
  en Ajustes → Cuenta → Apariencia (también «Empezar de cero»). La búsqueda
  Ctrl K conserva sus Recientes. Tests: shared 9, API 5, front 4; E2E 29/29 y
  27/27 en celular oscuro. OJO en dev: el daemon de Docker se había detenido;
  `sh scripts/dev/up.sh` lo levanta (los tests con Testcontainers lo necesitan).
- **2026-11-06 · v0.1.384** — **Google Calendar y Meet al nivel de Teams y
  Outlook** (pregunta del usuario: «¿hiciste lo mismo con la conexión de
  Google, Calendar y Google Meet?» → «Sí, hazlo»). (a) Acción **«Crear reunión
  de Google Meet»** (`google_calendar.create_meeting`, con «Con enlace de Google
  Meet» en Sí); si Google deja la sala «pendiente» se vuelve a leer el evento
  (`settleGoogleMeet`, 2 intentos) y si no la creó el historial lo dice
  (`videoCallNote`) en vez de «creado» con `{{reunion.enlace}}` vacío. (b)
  **Google Workspace que bloquea la app** (`admin_policy_enforced`): Google no
  tiene enlace de aprobación como Microsoft; la salida es que el administrador
  marque la app «De confianza» en admin.google.com buscándola por el ID de
  cliente. Diálogo `GoogleWorkspaceAdminDialog` con los pasos, el ID, lo que
  pide la app y «Copiar mensaje para tu administrador», desde las tarjetas de
  Google, el aviso al volver con ese error y «Mi calendario»
  (`GET /integrations/:key/google-admin`, `GET /me/agenda-calendar/google-admin`).
  (c) **Permisos destildados**: Google deja conectar sin una casilla; ahora la
  conexión no se crea (o se conservan los tokens anteriores) y se pide volver a
  conectar dejando todas marcadas (`googleGrantMissing`). (d) **Errores en
  palabras** (`googleProblem`). (e) **Arreglo de Teams**: la prueba de «Crear
  reunión de Teams» leía la respuesta con el tope de 8 KB y nunca encontraba el
  id para borrar la reunión de prueba (ahora 64 KB, también al esperar el Meet).
  (f) El selector Sí/No de una acción mostraba «No» con el valor vacío aunque el
  motor usaba el valor por defecto («Sí» en Teams y Meet); ahora muestra el
  default. Tests: shared 4, integration-calls 37, integrations.spec 12/12; E2E
  25/25 y 26/26 en celular oscuro. **Límite**: Google real no alcanza el
  sandbox; el motor se probó con la red simulada. **Nota**: el release de
  v0.1.382 falló al crear la publicación con un 500 de GitHub y se re-corrió
  (`gh run rerun --failed`); quedó publicado.
- **2026-11-05 · v0.1.383** — **Las columnas que escribe Mercado Pago no se
  editan a mano; las propias nunca salen de la app** (pedido del usuario:
  «revisa cuáles no se deben tocar y bloquéalas… analiza muy bien este
  tema»). Una regla pura en shared (`managedFieldLocks`, generaliza el candado
  del SLA) protege las columnas de cobros, suscripciones, lo importado de
  Mercado Pago y el registro de cobros (marca nueva en la lista destino,
  migración 0108). El servidor rechaza en todos los caminos (editar, crear,
  lote, importar, automatizaciones, recurrencias, PDF/reunión guardados en la
  columna) y **cierra un hueco del portal**, que escribía directo: una columna
  sincronizada nunca es editable para el cliente. La columna se renombra pero
  no cambia de tipo ni se borra; un registro o una lista con una suscripción
  viva no se borran (409). En la interfaz: candado con el motivo, lápiz verde
  «nunca se envía a Mercado Pago ni a PayPal» en las columnas propias, pegar y
  rellenar avisan antes, y los formularios no las ofrecen como pregunta.
  Ayuda (Aprende → Cobros con la ilustración `cobro-candados`, guía) y novedad.
  Tests: shared 9, API 7 + marca en `subscriptions.spec`; E2E 23/23 y 21/21 en
  celular oscuro. OJO en dev: tras `pnpm build` del API, `scripts/dev/
  restart.sh` (el E2E corrió primero contra el build viejo).
- **2026-11-05 · v0.1.382** — **Revisión de respaldo de los cobros de la
  plataforma** (pedido del usuario: «Si, hazlo, aunque debería poderse ajustar
  la periodicidad en los ajustes de la plataforma, y también un botón de
  sincronizar ahora»). Si un aviso de Mercado Pago o PayPal no llega (servidor
  apagado, URL cambiada, falta la clave secreta, Mercado Pago dejó de
  reintentar), la app igual se entera: en Plataforma → Cobros, tarjeta
  **«Revisión de respaldo»** con **«Cada cuánto revisar»** (15/30 min, cada
  hora —por defecto—, 3/6/12 h, una vez al día o «Sólo con los avisos»),
  **«Revisar ahora»** y la **última revisión** (qué se revisó, la lista de lo
  que aplicó con la empresa y el detalle, y los errores en palabras). Qué
  mira: en Mercado Pago, los pagos que cambiaron (búsqueda por fecha de
  actualización, desde la última revisión buena menos 2 h, 7 días a mano), las
  órdenes de pago de período que la app abrió y todavía no se pagaron
  (`billing:open_checkouts`, 7 días) y cada renovación automática viva con sus
  cuotas; en PayPal, las órdenes abiertas (las APROBADAS se capturan, SEC-29).
  Todo se aplica con el MISMO `applyDetailed` de los avisos: el registro de
  pagos hace que nada se aplique dos veces, y una renovación que no cambió no
  se reescribe. Una a la vez (candado en Redis), un reloj cada 5 min que corre
  sólo si le toca, y una revisión con errores no adelanta el punto de partida
  de la siguiente. La frecuencia vive en `platform:payments` (viaja en el
  snapshot); el estado de la revisión, no. Sin novedad en el catálogo (es del
  operador); artículo de Aprende del operador al día. Tests:
  `payments-reconcile.spec` (18) + `payments.spec` en verde; E2E navegador
  19/19 contra el Mercado Pago simulado (frecuencia que persiste, pago que no
  llegó por aviso aplicado una vez con la empresa en «pro» por 3 meses,
  segunda revisión «al día», error en palabras, celular en oscuro). En el
  mismo release, el arreglo de las capturas de la ayuda (`7e96b55`).
- **2026-11-05 · sin versión (sale con la próxima)** — **Las capturas de la
  ayuda ya no esperan la instalación del navegador.** Revisando la publicación
  de v0.1.381 se vio que algunas máquinas de las capturas tardaban 12-16 min
  y otras 3,5: el atraso era `playwright-core install --with-deps chromium`
  (apt en cada máquina, a veces 8 min esperando paquetes). `ci.sh` ahora prueba
  primero el Google Chrome que ya traen las máquinas de GitHub (un arranque
  corto con playwright-core) y sólo instala si no sirve. Commit `7e96b55` en
  la rama; no cambia nada de lo que se publica. v0.1.381 salió completa (zip,
  `.sha256`, `install.sh`, las 5 partes de las capturas en verde).
- **2026-11-05 · v0.1.381** — **Compartir en una ventana, con demostración
  en vivo** (pedido del usuario con 4 capturas: «compartir se ve horrible como
  bloque arriba de todo… las 3 opciones de inserción no muestran ningún demo…
  menús de la agenda pegados a los bordes… insertar y medir en ajustes no se
  entiende… en la agenda hay 2 lugares que hacen lo mismo… cuando oculto el
  logo sale el texto de la empresa»). Antes, por el MCP y con su
  confirmación, en su lista `suscriptores_mercado_pago`: se creó la vista «Por
  cliente» y se mandaron a la papelera las 10 «Por autorizar» abandonadas.
  **Arreglos**:
  - «Compartir» (formulario y agenda) es una ventana (`ShareDialog`) con
    **Enlace** (copiar, WhatsApp, correo, «Cambiar la dirección» en la
    agenda), **Insertar en tu sitio** y **Código QR**; al publicar se abre
    sola;
  - **demostración en vivo** (`EmbedDemo`): una página de ejemplo con la
    página REAL publicada en modo `?imb_demo=1` (no envía, no cuenta
    estadísticas, sin anti-robots ni sello; muestra la pantalla final) para
    las tres formas, con el botón de la ventana, el panel lateral, la
    pantalla completa y el botón flotante funcionando; «Sin marco» se ve al
    instante; sin publicar, ofrece «Publicar ahora»;
  - los **sitios que pueden insertarlo** pasan a la pestaña de insertar;
  - formularios: el grupo de Ajustes pasa a **«Medir conversiones»** (con
    «Respuestas desde la dirección») y un aviso que abre Compartir →
    Insertar;
  - agenda: **Ajustes → Publicar** queda con lo que falta, el botón de
    publicar, los conteos y el mensaje de cerrada, y botones a Compartir (se
    fue el enlace/código/QR duplicado);
  - el panel de estilo de la agenda tenía un margen negativo
    (`-imcrm-mx-4`) que pegaba «Página y fondo» al borde;
  - **logo oculto**: la agenda (`show_logo` en la meta pública) y la página
    de confirmación del formulario (`hideLogo`) ya no ponen el nombre de la
    empresa en su lugar.
  Tests: front 830 (2 nuevos de la demostración), shared 771, API de
  formularios/agenda/caché 101; E2E navegador 47/47 en escritorio y 47/47 en
  celular oscuro (ventana fija, enlace y WhatsApp, demostración que no crea
  registros ni citas, sin marco, ventana/panel/flotante, QR, Ajustes, sin
  publicar → publicar, «Página y fondo» con 16 px de margen, logo oculto).
  Sigue sin respuesta lo de revisar cada hora los pagos y renovaciones de la
  plataforma.

- **2026-11-05 · v0.1.380** — **Suscripciones importadas: el nombre del
  cliente, el estado real y sus cobros** (reporte del usuario tras importar su
  cuenta real: «la lista que trae no trae el nombre del cliente o agrupa pagos
  por cliente, solo trae números, quedé perdido»). Lo vimos por el MCP con sus
  24 suscripciones:
  - todas decían «Cliente de Mercado Pago #número»: la búsqueda de Mercado
    Pago no trae el correo, pero sí el nombre (`payer_first_name`/
    `payer_last_name`), y la app no lo usaba;
  - ninguna tenía cobros, y una salía «Vencida» aunque Mercado Pago la tenía
    autorizada: su cuenta responde 400 a la búsqueda de cuotas paginada;
  - un pagador tenía 10 «Por autorizar» (checkouts abandonados).
  Le dije que no le cortara el servicio a nadie por lo que decía esa lista.
  **Arreglos**:
  - el nombre como título, también en lo ya importado (sólo reemplaza
    títulos provisorios);
  - las cuotas se piden también sin paginar, y lo que respondió Mercado Pago
    queda a la vista en Cobros (aviso ámbar con el motivo);
  - sin cuotas, el estado sale del resumen de Mercado Pago (cuántos cobros y
    el último); el último cobro queda registrado «Según el resumen de Mercado
    Pago» y el cobro real lo reemplaza sin duplicar;
  - las «Por autorizar» no se importan por defecto;
  - vista «Por cliente».
  La migración 0107 hace que todas se relean solas tras actualizar (la revisión
  corre cada 5 minutos). **Decisión**: una suscripción sigue siendo un
  registro (agrupar = la vista «Por cliente»), no un registro por cliente con
  varias suscripciones adentro.
  **Pendiente con el usuario** (tras actualizar):
  - ofrecerle por el MCP la vista «Por cliente» en su lista
    `suscriptores_mercado_pago` (la vista nueva sólo nace en listas nuevas);
  - ofrecerle quitar las 10 «Por autorizar» abandonadas;
  - si Mercado Pago sigue rechazando las cuotas, pedirle lo que dice el aviso
    ámbar de Cobros.
  Sigue sin respuesta lo de revisar cada hora los pagos y renovaciones de la
  plataforma. Tests:
  - API: `subscriptions-import.spec` 7/7, suscripciones/cobros/portal 43/43;
  - shared 771 y front 828;
  - E2E navegador 25/25 en escritorio y en celular oscuro contra el Mercado
    Pago simulado.

- **2026-11-05 · v0.1.379** — **La simulación del webhook de Mercado Pago ya
  no falla** (reporte del usuario con captura: «estoy testeando en mercadopago
  y falla» — «Simular notificación», Pagos (legacy), id 12345, contra
  `/api/v1/billing/webhook/mercadopago`). Causa: la simulación viene FIRMADA
  con la clave real, pasa la firma, la app relee el pago 12345 en Mercado Pago
  (404: no existe) y lo trataba como una caída → 500 → «La prueba de esta URL
  falló». Un id que Mercado Pago no tiene se contesta 200 sin hacer nada; red,
  5xx y clave rechazada siguen respondiendo 500 para que reintente. De paso,
  el `try` devolvía la promesa sin esperarla y ningún error de relectura se
  registraba. Como una firma equivocada también se contesta 200 (si no,
  Mercado Pago reintenta sin fin), la simulación no prueba la clave: por eso
  **Plataforma → Cobros → «Último aviso recibido»** (Redis
  `billing:mp:last_hook`, fuera de `platform:` para no viajar en el snapshot)
  dice si llegó, si la firma coincidió o no (o falta la clave) y qué pasó, con
  «Volver a revisar». El paso 2 de la consola y Aprende aclaran que el evento
  se llama «Pagos (legacy)» en el panel. Tests: payments.spec 41/41 (404 → [],
  503 → reintenta, firma mala anotada, vista que tolera un valor roto) + E2E
  navegador 8/8 en escritorio y 8/8 en celular oscuro contra el Mercado Pago
  simulado. Sigue pendiente la respuesta del usuario sobre la revisión cada
  hora de los pagos y renovaciones de la plataforma.

- **2026-11-05 · v0.1.378** — **El constructor de la agenda con el mismo
  patrón** (segunda entrega del pedido de la v0.1.376: «replantéate la UI/UX
  de estos módulos… y que se pueda cambiar el color de todo»). **Cada parte de
  la agenda se toca en la vista previa** —logo, título, descripción, lugar,
  franja, portada, avance, los cinco pasos, autorización de datos,
  anti-robots, botón, tarjeta y página— y abre su panel con **Mostrar**,
  **Contenido** y **Estilo**; los pasos siguen funcionando en la vista previa
  y, elegidos en la lista, la llevan a ese paso. A la izquierda **Contenido**
  (el esquema con ojos y un punto rojo donde falta algo para publicar),
  **Diseño** (plantillas y temas; el tema completo a la derecha) y **Ajustes**
  por grupos (horario, reglas, aprobación y seguridad, correos, dónde se
  guarda, medir conversiones, publicar). **Nuevo**: el texto de cada paso y
  del botón (`settings.labels`) y siete colores del calendario y los horarios.
  **Decisiones**: sin migración (todo en `booking_pages.config`); lo que estaba
  en «Diseño → Mostrar u ocultar / Distribución» pasó a la parte que cambia;
  publicar con algo pendiente lleva a donde se arregla; autorización y
  anti-robots no se encienden si la empresa no los tiene. E2E 24/24 en
  escritorio y 24/24 en celular oscuro. **Queda**: sigue esperando respuesta
  la propuesta de la revisión horaria de los cobros de la plataforma en
  Mercado Pago.
- **2026-11-05 · v0.1.377** — **El constructor de formularios rediseñado**
  (pedido del usuario en el mensaje de la v0.1.376: «la navegación es súper
  confusa… los elementos deberían ser clickeables… no sabría dónde ocultar
  los títulos… y que se pueda cambiar el color de todo»). **Cada parte se toca
  en la vista previa** —logo, título, descripción, franja, portada,
  bienvenida, avance, preguntas, anti-robots, autorización de datos, cobro,
  botón, agradecimiento, tarjeta, página— y abre su panel a la derecha con
  **Mostrar** (para ocultarla) y **Contenido / Estilo**: en Estilo sólo lo que
  cambia ESA parte, con sus colores. A la izquierda, **Contenido · Diseño ·
  Lógica · Ajustes**: Contenido es el esquema del formulario (Encabezado,
  Preguntas, Al final, Página) con un ojo en cada parte que se oculta y las
  preguntas que se arrastran; Ajustes pasa a un índice por grupos (General,
  Bienvenida, Al enviar, Correo, Cupos y cierre, Guardar el avance, Cobrar o
  suscribir, Registros, Seguridad y datos, Insertar y medir) con su estado. En
  el celular, la vista previa primero y el panel a pantalla completa con
  «Volver». **Color para todo**: sección nueva `elements` del tema (21 colores:
  título, descripción, etiquetas, ayuda, asterisco, títulos de sección,
  textos, lo que se escribe, ejemplo, opciones —fondo/texto/borde/elegida—,
  botón —fondo/texto/borde—, avance, franja y enlaces), vacío = el de los
  colores generales; en el modo oscuro automático los textos se llevan a un
  contraste legible. **Decisiones**: sin migración ni cambios en la API (todo
  en `forms.config`); un formulario guardado antes se ve igual (`null` en los
  colores); las partes con ajustes muestran los MISMOS componentes que su
  grupo de Ajustes (un dato, dos lugares para llegar). E2E 10/10 y 11/11 en
  celular oscuro. **Queda**: v0.1.378, el constructor de la agenda con el
  mismo patrón; sigue esperando respuesta la propuesta de la revisión horaria
  de los cobros de la plataforma en Mercado Pago.
- **2026-11-05 · v0.1.376** — **Importar las suscripciones de Mercado Pago**
  (el usuario: «Sí, haz la v0.1.376»). En **Cobros** de la conexión de Mercado
  Pago, **Importar desde Mercado Pago**: una vista previa (cuántas hay por
  estado, cuántas ya están, cuántas encuentran su cliente por correo, los
  planes y 25 de ejemplo) y después la importación en segundo plano con
  progreso. Destino: una **lista nueva común** «Suscriptores · Mercado Pago»
  (una fila por suscripción, columnas ya puestas, vistas Por estado y Para
  revisar) o **vincular por correo** a una lista de clientes (creando o no los
  que no aparecen). Los planes llegan como planes, los cobros al registro de
  cobros (con tablero si se pide) y las nuevas que se crean en Mercado Pago
  **llegan solas** (avisos + revisión cada 30 min, apagable). **Decisiones**:
  no es lista espejo (el estado vive en `subscriptions` y se relee, el
  registro es de la empresa); sin duplicados por construcción (la fila de la
  suscripción se inserta primero con `onConflictDoNothing`); la importación no
  dispara automatizaciones ni avisos, lo que llega después sí; nunca se
  importa una suscripción creada por la app (`ibs_…`); PayPal no tiene listado
  de suscripciones y queda fuera. De paso: `/lists/:slug` ahora redirige a sus
  registros (los enlaces «Ver la lista» de varias pantallas caían en el índice).
  Tests: `subscriptions-import.spec` 5/5 + suscripciones 28/28; E2E 28/28 en
  escritorio y en celular oscuro contra el Mercado Pago simulado. Queda: el
  rediseño de los constructores de formularios y agenda (pedido en el mismo
  mensaje).
- **2026-11-05 · v0.1.375** — **Las etiquetas en el enlace directo** (el
  usuario: «Sí, haz la v0.1.375»). Si el anuncio lleva directo al enlace del
  formulario o de la agenda, sin el sitio de por medio, **Medir conversiones →
  Cargar mis etiquetas en el enlace directo** carga por ID la etiqueta de
  Google Ads (sale de la de conversión ya pegada), Google Analytics (G-…) y el
  píxel de Meta, y al enviar o agendar dispara la conversión con el mismo id
  único, `generate_lead` y Lead/Schedule; la página de gracias espera a las
  etiquetas. Aviso de cookies opcional al pie. **Decisiones**: sólo los
  scripts oficiales por ID, nunca código pegado ni Tag Manager; como la página
  vive en el origen de la app, quedan encerrados — la CSP sólo deja hablar con
  `/api/v1/public/` (no con el API privado), sin marcos de la app, sin service
  workers, COOP same-origin, cookies de Google en la ruta pública y la
  dirección limpia de todo salvo la campaña; nunca insertada, en la vista
  previa, en el enlace para actualizar un registro ni en la página de la cita.
  Verificado en un navegador real con scripts falsos en los dominios de Google
  y Meta que intentan escapar (fetch al API privado, marco de la app, service
  worker, `window.open`): los cuatro bloqueados. E2E 48/48 en escritorio y en
  celular oscuro. De paso: aclaración de los probadores de HTML en línea bajo
  «Dominios permitidos» (por el reporte del iframe). Queda: la propuesta de
  importar las suscripciones de Mercado Pago (v0.1.376), sin aprobar.
- **2026-11-05 · v0.1.374** — **Medir conversiones de formularios y agendas
  insertados** (preguntas del usuario sobre Google Ads, el código de
  seguimiento y la página de gracias → «Si, hazlo»). Insertados en el sitio de
  la empresa, cada envío y cada cita se vuelven un evento DEL SITIO, que es
  donde Google atribuye la conversión: `dataLayer` (`imagina_form_submit` /
  `imagina_booking`, con `transaction_id`, valor y moneda), `gtag` con la
  etiqueta de Google Ads que se pega en **Ajustes → Medir conversiones** (la app
  reconoce el «send_to» aunque se pegue el fragmento entero), `fbq` Lead /
  Schedule y un evento del navegador. Valor fijo, de lo cobrado, de un cálculo
  o el precio del servicio; conversiones mejoradas opcionales. **De dónde vino
  cada registro**: utm, ids de clic, página y sitio de origen en columnas
  elegidas o creadas con un botón (las columnas del origen ya no se ofrecen
  como pregunta). **Página de gracias** también en la agenda, con variables
  (`{{envio.id}}`, `{{valor}}`, `{{cita.servicio}}`…), espera opcional y nunca
  el correo ni el teléfono en la dirección. **Decisiones**: el código de
  seguimiento NUNCA se pega dentro de nuestras páginas (viven en el origen de
  la app); el origen viaja al marco por mensaje y no en su dirección (para no
  romper la caché de v0.1.352); el script de inserción recuerda la campaña de
  la primera página de la visita, así que conviene pegarlo en todas las
  páginas del sitio. **Bug encontrado al probar**: la página de gracias sólo
  resolvía las respuestas que también aparecían en un texto del formulario.
  E2E 48/48 en escritorio y en celular oscuro contra un sitio de OTRO origen
  con GTM, gtag y fbq simulados (insertado, panel lateral tras navegar,
  enlace directo y agenda). Runbook de Cloudflare: ignorar los parámetros de
  campaña en la caché. Queda: v0.1.375 propuesta (píxel por ID en el enlace
  directo), sin aprobar.
- **2026-11-05 · v0.1.373** — **Suscripciones con débito automático también
  con PayPal** (última parte de «hazlo todo como lo veas más recomendable»: el
  pedido de suscripciones queda completo). Planes en dólares (u otra moneda de
  PayPal; COP rechazado) en Cobros de la conexión de PayPal; suscribir desde la
  ficha, la acción de automatización, el asistente/MCP o un formulario; el
  cliente aprueba en PayPal con su cuenta o tarjeta y la ficha pasa sola a «Al
  día»; cobros pagados y rechazados con el motivo en palabras; pausar,
  reanudar, cambiar el valor y cancelar llegan a PayPal; el registro de cobros,
  el portal y el disparador funcionan igual. **Decisiones**: la app crea sola
  en la cuenta de la empresa el producto y el plan de PayPal (una vez, con
  clave de idempotencia, guardados en el plan, migración 0106); el valor de
  cada cliente va en línea en su suscripción (no hace falta un plan por
  valor); el estado se relee siempre de PayPal (suscripción + transacciones +
  el último cobro fallido, que PayPal informa aparte); al tercer cobro fallido
  PayPal suspende y aquí se ve «En mora», no «Pausada»; una suscripción que
  nunca se aprobó se cancela aquí (PayPal no lo permite). Lo público dice a
  quién se le paga (formulario, página de vuelta, portal) y volver de PayPal
  sin aprobar muestra «No se completó la suscripción» con «Volver a PayPal».
  **Mejora de paso**: recién vuelto del proveedor el estado se consulta
  enseguida (antes esperaba hasta 15 s). E2E 41/41 en escritorio y 41/41 en
  celular oscuro contra el PayPal simulado (plan, suscribir, aprobar, cobro
  rechazado, pausar, reanudar, cambiar el valor, cancelar, arrepentirse,
  formulario de punta a punta). **Límite**: sin credenciales reales de PayPal;
  la prueba con una app sandbox queda para el servidor. Queda: nada de este
  pedido; ideas anotadas en §10.
- **2026-11-05 · v0.1.372** — **PayPal para los cobros de cada empresa**
  (cuarta parte de «hazlo todo como lo veas más recomendable»; decidí partir
  PayPal en dos: links ahora, suscripciones en v0.1.373). Integraciones →
  PayPal con Client ID + Secret (detecta solo si es de producción o de
  prueba); «Cobrar» en la ficha, la acción «Crear link de pago», «Cobrar al
  enviar» y el bloque «Pagos» del portal cobran en dólares (u otra moneda de
  PayPal). **Decisiones**: el link es de la app (`/public/pay/<ref>`) y no de
  PayPal, porque una orden sin aprobar vence: cada visita reusa la orden de la
  última hora o crea otra; aprobar no es pagar, así que la app captura al
  volver el cliente, al llegar el aviso o con «Verificar» (idempotente); el
  webhook se registra solo cuando la instalación tiene https (si no, la página
  de Cobros da la URL para pegarla) y se borra al eliminar la conexión; PayPal
  no cobra en pesos colombianos y la app lo dice en cada lugar. Páginas
  propias (pagado, cancelaste, rechazado, vencido…) con el nombre de la
  empresa y «Volver a intentar». **De paso**: el proveedor simulado de dev se
  caía con cuerpos de formulario (el token de PayPal). E2E 38/38 en escritorio
  y en celular oscuro contra el PayPal simulado (conectar, link en USD,
  aprobar → «¡Pago recibido!» y la ficha en «Pagado», cancelar y reintentar con
  la misma orden, «Verificar», COP rechazado en la ficha y el formulario).
  **Límite**: sin credenciales reales de PayPal; la prueba con una app sandbox
  queda para el servidor. Queda: **v0.1.373 suscripciones con PayPal**.
- **2026-11-05 · v0.1.371** — **Cada cobro de las suscripciones en su propia
  lista, con tablero, y el asistente/MCP para suscripciones** (tercera parte
  del pedido «hazlo todo como lo veas más recomendable»). En la ficha,
  Suscripción → Columnas → **Registro de cobros**: crear la lista «Cobros de
  suscripciones» (con un tablero de lo cobrado por mes, rechazos y por plan) o
  usar una lista propia eligiendo la columna de cada dato; cada cobro
  (pagado, rechazado, reembolsado) queda como un registro vinculado al
  cliente, la carga inicial no dispara automatizaciones, un reembolso
  actualiza el mismo registro y lo que se borra no vuelve. **Decisión**: no
  es lista espejo (se había anotado así): es de la empresa. Asistente y MCP:
  `list_subscriptions`, `propose_configure_subscription_plan`,
  `propose_configure_subscription_columns` y `propose_manage_subscription`.
  **Bugs de paso**: migrar una empresa no re-mapeaba los mapas de columnas de
  cobros y suscripciones; las tablas de los tableros decían «1 vinculado» en
  vez del nombre. E2E 26/26 en escritorio y 27/27 en celular oscuro contra el
  Mercado Pago simulado, más el MCP real por HTTP. Queda: **v0.1.372 PayPal**.
- **2026-11-05 · v0.1.370** — **El chat del asistente, rediseñado** (segunda
  mitad del pedido: "mejora el chat de IA, rediséñalo; el contenido sale sin
  formato, como texto plano"). Las respuestas se ven con formato (títulos,
  listas, tablas, código con «Copiar», enlaces que llevan a la pantalla de la
  app), dibujado con React a partir de un árbol (nunca HTML del modelo). Tus
  conversaciones quedan guardadas (hasta 50, 30 días) con buscador, renombrar
  y borrar; los pasos que dio el asistente se ven en vivo y quedan como
  «N pasos»; se puede copiar, reintentar la última respuesta y editar el
  último pedido; panel ancho en escritorio con el historial al costado; el
  estado vacío sugiere según la pantalla (en la ficha, «Resume este
  registro», con el registro viajando en el pedido). **Bugs reales
  encontrados**: «Detener» no frenaba al modelo en el servidor (seguía
  generando y gastando hasta el final); al detener se perdía lo escrito; los
  textos de dos vueltas salían pegados; y aplicar una propuesta en la página
  de un registro dejaba la app en blanco (`RecordDataConsentLine` recibía el
  sobre `{data}` y no el arreglo). E2E 57/57 contra el simulador de IA.
  Queda: v0.1.371 y v0.1.372 de suscripciones (ver §10).
- **2026-11-05 · v0.1.369** — **Formularios «sin marco» al insertarlos y
  logo por formulario** (pedido del usuario: cambiar u ocultar el logo, y un
  estilo sin fondo ni espacio para que el formulario ocupe exactamente el
  lugar del formulario de contacto de un sitio). «Sin marco» vive en el tema
  (Diseño → Página y Compartir → Insertar en tu sitio → En la página) y sólo
  aplica dentro de un iframe; en la ventana/panel de `embed.js` y en el enlace
  directo se ve con su tarjeta. Vista previa «En tu sitio». Logo: el de la
  empresa, otro (sólo imágenes de la empresa) o ninguno, también en los
  correos del formulario. **Bug viejo encontrado**: el marco insertado nunca
  bajaba de 640 px (720 la agenda) — un formulario corto dejaba espacio en
  blanco; ahora el alto es el del contenido. Para la prueba hubo que servir
  el sitio de ejemplo desde un servidor real en 127.0.0.1 (un sitio «público»
  simulado no puede llamar a localhost: Private Network Access). E2E 31/31 +
  agenda insertada. Queda: v0.1.370 (chat de IA) y las suscripciones (ver §10).
- **2026-11-05 · v0.1.368** — **Suscribir al enviar un formulario y las
  suscripciones en el portal** (segunda entrega del pedido de suscripciones,
  partida: lo que falta pasa a v0.1.369 y PayPal a v0.1.370). Ajustes del
  formulario → «Suscribir al enviar»: planes de Mercado Pago del equipo que se
  ofrecen (hasta 6), título de la elección y qué pasa al enviar; exige la
  pregunta del correo y excluye «Cobrar al enviar». La persona elige el plan
  en tarjetas, autoriza su tarjeta en Mercado Pago y al volver la página le
  dice si quedó activa (pregunta sola cada 4 s). Con confirmación por correo,
  la suscripción espera a confirmar (migración 0103). En el portal, el bloque
  «Pagos» muestra sus suscripciones con estado, próximo cobro y pagos.
  **Bug real encontrado en el E2E** (viejo): un registro creado por un
  formulario, una automatización o la mesa de ayuda tiene `created_by = 0` y
  el esquema compartido exigía un número positivo → el portal de ese cliente
  mostraba «Entrar a tu portal» en vez de su portal. Arreglado en
  `recordSchema` (y `comment.user_id`), con test. De paso: la vuelta fallida de
  una confirmación perdía la pantalla final elegida. E2E 48/48 contra el
  Mercado Pago simulado (escritorio, celular y portal). Queda: v0.1.369 y
  v0.1.370 (ver §10).
- **2026-11-05 · v0.1.367** — **Suscripciones con débito automático de
  Mercado Pago** (pedido del usuario: "¿cómo se manejan las suscripciones o
  cobros recurrentes de Mercado Pago?… reportar los pagos recurrentes que sí se
  hicieron y cuáles no… a quién hay que cancelarle el servicio"; después:
  "hazlo todo como lo veas más recomendable"). Planes de la conexión de
  Mercado Pago (valor, cada cuánto, cuotas, días gratis, días de gracia, qué
  hacer al vencer), «Suscribir» en la ficha (link `init_point` para que el
  cliente autorice su tarjeta), estado derivado (por autorizar / al día /
  reintentando / en mora / vencida / pausada / cancelada / terminada) que se
  relee SIEMPRE de Mercado Pago (avisos por la misma URL de cobros + revisión
  cada 5 min), cobros con su motivo de rechazo y sin duplicar, columnas
  elegibles, disparador «Cuando cambia una suscripción», acciones «Crear
  suscripción» y «Pausar/reanudar/cancelar/cambiar el valor», aviso en la
  campana, pausar/reanudar/cambiar el valor/cancelar desde la ficha. ADR-S96.
  De paso: «Probar ahora» de los links de pago (desde v0.1.251) se veía en
  rojo como «No se pudo conectar» aunque fuera sólo una vista previa — ahora
  es «Sin enviar»; y las estadísticas de un formulario BORRADO se reintentaban
  para siempre cada 2 min (el error de la FK venía envuelto por drizzle y no se
  reconocía) — ahora se descartan, con test. E2E 45/45 contra un Mercado Pago
  simulado (`scripts/dev/fake-collect.mjs` ganó `preapproval`,
  `authorized_payments` y `/__patch`), escritorio, celular y oscuro. Queda:
  v0.1.368 y v0.1.369 (ver §10).
- **2026-11-05 · v0.1.366** — **Reuniones desde las automatizaciones**
  (pedido del cliente Binapps, reenviado por el usuario: agendar las demos
  comerciales sin el puente de Power Automate). Teams gana «Crear reunión de
  Teams» y Teams, Outlook y Google Calendar ganan **Reprogramar** y
  **Cancelar** por id; crear suma fin, lugar e invitados opcionales (`,` o
  `;`). La reunión deja `{{reunion.enlace|id|web}}` y se puede guardar en dos
  campos del registro (cancelar los vacía) sin re-disparar automatizaciones.
  Permiso nuevo `Calendars.ReadWrite` en Teams (no hizo falta
  `OnlineMeetings.ReadWrite`): las conexiones de antes siguen mandando
  mensajes porque la renovación pide sólo los permisos ya concedidos, y las
  reuniones piden reconectar antes de llamar a Microsoft (aviso en el editor,
  en Integraciones y en la ventana del administrador). «Probar ahora» crea sin
  invitados y borra, y en reprogramar/cancelar sólo muestra la petición.
  Disponibilidad: ya estaba en «Mi calendario» (v0.1.350). Queda: que Binapps
  reconecte Teams y lo pruebe.
- **2026-11-05 · v0.1.365** — **Los cobros se ven** (reporte del usuario:
  "creé un botón de generar link de pago en mi lista de anualidades… crea el
  link pero no veo ningún link generado; la automatización no creaba ningún
  campo para mostrar el link. Creo que no pensaste bien la integración"). Tenía
  razón; revisé su lista por el MCP: los dos links SÍ estaban creados (en
  `payment_links`), pero la lista no tenía columnas de cobro elegidas (eran
  opt-in detrás de «Agregar columnas», escondido en la ficha), su ficha es
  diseñada/automática y ese panel sólo salía en la clásica, y su paso
  «Actualizar campo» con `{{respuestas.pago.url}}` quedaba vacío (la acción no
  guardaba la respuesta con nombre y el log decía «ya tenían esos valores»).
  Ahora: **elegir columnas** por dato (una existente como su «Link de pago», una
  nueva o ninguna) desde la ficha («Elegir columnas»/«Columnas») y dentro de la
  acción («Dónde queda el link»); «Cobros» en toda ficha; el aviso del botón trae
  «Link de pago listo» + «Copiar link»; `{{respuestas.pago.url}}` funciona; el
  log dice dónde quedó el link; una variable vacía se nombra; la fecha de pago
  en una columna de sólo fecha toma el día de la empresa. **Le conté cómo
  dejarlo**: en la acción, «Dónde queda el link» → Link de pago = su columna
  «Link de pago», y si quiere, Fecha de pago = «Pagos recientes» (así su
  automatización de renovación se dispara sola cuando Mercado Pago confirma el
  pago). Los dos links ya creados aparecen en «Cobros» de la ficha.
  También confirmé los tiempos de v0.1.364: pruebas del PR 5 min 14 s y
  publicación 7 min 27 s (antes ~16 + ~20).
- **2026-11-04 · v0.1.364** — **Publicar más rápido** (pregunta del usuario:
  "¿por qué se demoran tanto las versiones en publicar? … tarda más de media
  hora"). Medí los tiempos de GitHub Actions: no es el tamaño de la app (armar
  el bundle tarda 12 s) sino ~16 min de pruebas de la API (cada archivo con su
  Postgres y Redis, en serie) + ~17 min de capturas del centro de aprendizaje
  grabadas una detrás de otra. Le propuse repartirlo en varias máquinas y dijo
  "sí, eso aceleraría bastante la publicación". Ahora: pruebas en 4 máquinas
  (job final `ci`, mismo nombre de check), capturas en 5 con un reparto por
  archivo pesado con lo que tardó cada demo (`scripts/help-captures/
  timings.json`; si una parte queda mucho más lenta que las otras, refrescarlo
  con `node scripts/help-captures/timings.mjs <log del release>`), y la CI ya
  no corre al fusionar a main. De paso arreglé dos capturas de formularios
  que fallaban («Publicar»: la página pública salía en blanco en el entorno
  de las capturas; «Crear»: buscaba un botón que ya no existe) y la de la
  campana, que perdía 2 minutos esperando. Esperado:
  ~5 min de pruebas + ~10 de publicación. Medido con esta misma versión:
  pruebas 5 min 14 s y publicación 7 min 27 s.
- **2026-11-04 · v0.1.363** — **Conectar Teams y Outlook cuando la empresa
  pide un administrador** (reporte del usuario con captura: a un cliente,
  cristian.bucuru@binapps.co, Microsoft le mostró «Se necesita la aprobación
  del administrador · Imagina Base, sin comprobar» al conectar Teams). Le
  expliqué que no es un error de la app: su empresa no deja que cada persona
  apruebe apps; las salidas son que un administrador de Microsoft 365 apruebe
  (enlace de consentimiento del administrador) o que el operador verifique el
  publicador en Partner Center. El usuario pidió «Sí, hazlo» al botón «Enlace
  para tu administrador».
  - **Qué hace**: en Integraciones (tarjeta de Teams u Outlook) y en Mi
    calendario, «¿Tu empresa pide aprobación del administrador?» abre un
    diálogo que crea el enlace de `/organizations/v2.0/adminconsent` con los
    permisos exactos, lo copia con un mensaje listo para TI, lista los
    permisos en palabras y se entera solo cuando el administrador aprueba. El
    administrador vuelve a una página del servidor SIN sesión (sólo los
    `state` `ac_…` pasan sin sesión; no traen código ni tokens). Si la persona
    vuelve de Microsoft con el error, el aviso ofrece el enlace ahí mismo.
  - **Para el cliente del usuario**: tiene que actualizar a v0.1.363, tocar el
    enlace en la tarjeta de Teams y mandárselo a su administrador de Microsoft
    365 de binapps (rol global, de aplicaciones o de aplicaciones en la nube).
  - **Pendiente del operador** (no bloquea): verificar el publicador de la app
    de Microsoft en Partner Center quita el «sin comprobar».
  - Tests: `ms-admin-consent.spec` 8/8, shared 727, front 795, specs de
    OAuth/integraciones 63/63, E2E navegador 30/30.
  - **Bug real que encontró el cliente** al reintentar con la cuenta de
    administrador (aprobó los permisos y la app respondió «El proveedor
    devolvió algo que no es JSON: {"token_type":"Bearer","scope":…»): la app
    leía la respuesta de tokens con un tope de 8 KB y la de una cuenta de
    trabajo de Microsoft 365 pesa más → llegaba cortada. Toda cuenta de
    empresa de Microsoft fallaba al conectar, con o sin administrador. Va en
    el MISMO v0.1.363: el canje lee hasta 256 KB, el error ya no muestra
    nada de la respuesta (trae los tokens) y el evento de Outlook con Teams
    de la agenda tampoco se corta. **Para el cliente**: con v0.1.363 basta
    volver a tocar «Conectar»; el consentimiento que dio el administrador ya
    quedó registrado en Microsoft (se da en la pantalla de permisos, antes
    del canje que fallaba).

- **2026-11-04 · v0.1.362** — **Corrección: formularios en blanco, fuentes
  dañadas y servidor en modo desarrollo** (reporte del usuario con captura: el
  constructor de formularios en blanco y la consola con «Failed to load module
  script: … MIME type text/html» y ~26 «Failed to decode downloaded font»).
  - **Causa 1 — el servidor no corría en modo producción.** Verificado desde
    afuera contra `base.imagina.cloud`: la vista previa del formulario traía el
    `<script type="module" src="/app/public-form/main.ts">` de DESARROLLO (y la
    CSP con `ws: wss:`), `/api/v1/metrics` respondía 200 y no salía HSTS. El
    `.env` se armó con la «config mínima» de `docs/runbook-serveravatar.md`,
    que NO pedía `NODE_ENV=production` ni `SECRETS_KEY`/`FILES_SIGNING_SECRET`
    (bug nuestro de documentación). Desde v0.1.351 los formularios (y desde
    v0.1.292 los tableros públicos) decidían «build o vite» sólo por
    `NODE_ENV`.
  - **Arreglo**: `common/web-build.ts` — `runningFromRelease()` (existe
    `<release>/web/cloud/index.html`) y `useWebBuild(env)`: formularios y
    tableros públicos usan el build si corren desde un release aunque falte
    `NODE_ENV`. **`deploy/env-heal.sh`** (lo llama `deploy.sh` en cada
    actualización, best-effort, viaja en el bundle): si faltan o están vacíos
    genera `SECRETS_KEY` y `FILES_SIGNING_SECRET` (96 hex; seguro porque sin
    clave nada se cifró y `decryptSecret` lee el texto plano heredado) y
    DESPUÉS agrega `NODE_ENV=production` (en producción el API no arranca sin
    los secretos). Respeta un `NODE_ENV` puesto a mano, nunca imprime un
    secreto y conserva dueño y permisos. **Plataforma → Diagnóstico →
    «Configuración del servidor»** (`serverConfigStatus`: modo producción, las
    dos claves, cookies seguras, `APP_BASE_URL` con https) con las líneas a
    agregar si la actualización no pudo escribir el archivo. Runbook de
    ServerAvatar corregido.
  - **Qué cambia al pasar a producción** (avisado al usuario): HSTS, `/metrics`
    cerrado sin `METRICS_TOKEN`, las credenciales nuevas se guardan cifradas,
    los enlaces firmados (logo, QR, archivos del portal) dejan de cambiar en
    cada reinicio, y los correos de cuenta sin SMTP de plataforma responden
    503 con el motivo en vez de irse al registro en silencio.
  - **Causa 2 — 15 fuentes dañadas** desde v0.1.300 (commit b710ffc): un
    reemplazo de texto «vX» → «v0.1.300» pasó también por binarios y les metió
    6 bytes (6 WOFF2 del navegador —Inter negrita, Montserrat, Open Sans,
    Raleway, Roboto negrita— y 9 WOFF del PDF). Restauradas desde 442b82f
    (idénticas a `@fontsource` 5.3.0) y **test nuevo** `font-integrity.spec`:
    firma + largo declarado en la cabecera = tamaño real, para las 102 fuentes.
    Lección: un reemplazo masivo de texto NUNCA sobre binarios (usar
    `git grep -I`).
  - El aviso «Banner not shown: beforeinstallpromptevent.preventDefault()» de
    la consola es normal: la app guarda el aviso de instalación para su propio
    botón «Instalar la app» (ADR-S68).
  - Tests: `env-heal.spec` (11: config mínima, secretos vacíos sin duplicar,
    NODE_ENV a mano respetado, archivo completo intacto, CRLF/sin salto final,
    sin archivo, diagnóstico, build desde un release) y `font-integrity.spec`
    (102; falla con las 15 fuentes viejas); specs de formularios, tableros
    públicos, correo de cuenta y documentos 167/167. E2E 7/7 reproduciendo el
    servidor del usuario: build de producción servido como nginx + API en
    `NODE_ENV=development` corriendo desde un release simulado → la vista previa
    dibuja el formulario, la página pública también, las fuentes cargan, el
    Diagnóstico muestra el modo en rojo con la línea a agregar, y la consola
    queda sin errores de módulo, fuentes ni CSP.
- **2026-11-04 · v0.1.361** — **Formularios: cobrar al enviar** (addendum
  ADR-S39; cuarta y última versión de la entrega 3: con ella queda COMPLETO el
  proyecto de formularios —diseño, preguntas y lógica, medir, insertar y
  cobrar—).
  - **Configurarlo**: en los ajustes del formulario, **Cobrar al enviar**
    (`settings.payment`, sin migración para la config): la conexión de cobro
    DEL EQUIPO (Mercado Pago o Wompi, ADR-S31; una privada se rechaza con 400
    `form_payment_connection`), el concepto (admite `{{nombre}}`), cuánto se
    cobra —**monto fijo**, **según un cálculo** (el de «Cálculos y puntaje») o
    **lo escribe la persona** en una pregunta de número o moneda con mínimo y
    máximo—, moneda (Wompi fuerza COP), días del link (1-30) y qué pasa al
    enviar (**llevar directo a pagar** o **mostrar el botón** en la pantalla
    de gracias, con su texto).
  - **El monto lo decide el servidor** (`formPaymentAmount`, puro en
    `form-logic.ts`) con las respuestas guardadas; fuera del mínimo o del
    máximo es un error de esa pregunta; cero = no se cobra. La página muestra
    **Total a pagar** en vivo con la misma función y el botón dice «Enviar y
    pagar».
  - **El link**: `CollectionsService.createForForm` lo arma tras crear el
    registro, con una referencia propia aleatoria y el formulario
    (`payment_links.reference` única + `payment_links.form_id`, migración
    0101) y la vuelta del checkout a `?pago=<ref>`. Aparece en la sección
    Cobros de la ficha y su estado lo ponen los avisos del proveedor.
  - **La vuelta**: `GET /public/forms/:token/payment/:ref` (por referencia Y
    formulario; consulta al proveedor si lleva más de 15 s pendiente) → la
    página dice «Estamos confirmando tu pago» y pasa sola a «¡Pago
    recibido!» o ofrece reintentar; limpia la dirección y no cuenta como
    visita.
  - **Si no se puede preparar el pago** la respuesta igual se guarda, la
    persona lee que la contactarán y se abre un Problema
    (`form-payment:<id>`) que se cierra solo. Con confirmación por correo se
    cobra al confirmar (la página de confirmación muestra el total y el
    botón). Los enlaces para actualizar un registro nunca cobran. Insertado en
    un sitio, el pago abre en otra pestaña.
  - Asistente/MCP: `get_list_schema` dice qué formularios cobran y cómo.
  - Ayuda: artículo «Cobrar al enviar el formulario» en Aprende → Formularios
    con la ilustración `form-payment`, guía `form-payment`, paso nuevo en el
    recorrido de formularios y novedad con carrusel. El script de la página
    pública sube 1,4 KB gz (21,2 → 22,6).
  - Tests: 7 de integración (`forms-payment.spec`: monto fijo con concepto
    recordado, `back_urls` y referencia, pendiente → pagado con la consulta
    cada 15 s, referencia de otro formulario, cálculo y monto cero, pregunta
    con mínimo/máximo, conexión privada rechazada y Problema, confirmación
    por correo, enlaces de actualizar sin cobro), 4 de shared (723 en verde),
    front 795; specs de formularios y cobros 52/52. E2E navegador 31/31 en
    escritorio y 23/23 en celular oscuro contra un Mercado Pago simulado
    (constructor, total en vivo 30.000 → 80.000, salto al checkout con una
    sola preferencia de 80.000 y el concepto «Inscripción de Ana Gómez»,
    vuelta pendiente → aprobado sola, referencia desconocida, botón «Pagar mi
    aporte» con el mínimo, cero errores de CSP o JS).
  - **Siguiente**: lo que el usuario pida; el proyecto de formularios está
    completo.
- **2026-11-04 · v0.1.360** — **Formularios: enlace para que un cliente
  actualice su registro** (addendum ADR-S39; tercera de las versiones de la
  entrega 3).
  - **Encenderlo**: en los ajustes del formulario, **Actualizar un registro**
    (`settings.edit_links {enabled, days, version, message}`): días que sirve
    cada enlace (1-365, 30 por defecto), el mensaje al guardar, la variable para
    automatizaciones con «Copiar» e **«Invalidar los enlaces ya enviados»**
    (sube la versión). Sin migración.
  - **El enlace**: `?editar=<registro>.<vence>.<firma>`, firma HMAC (scope
    `formedit`) que ata empresa, formulario, registro, vencimiento (redondeado
    a la hora) y versión; nada se guarda por enlace.
  - **Mandarlo**: ícono **«Enlace para actualizar»** en la ficha (modal y
    página; sólo si un formulario de la lista lo permite y quien mira puede
    editar ESE registro, con el ACL de la lista) que crea y copia el enlace; o
    la variable **`{{formulario.<id>.enlace}}`** en un correo, WhatsApp o SMS
    (`configureFormEditRuntime` + `editLinkMaker` en el motor; aparece en el
    selector de variables).
  - **La página**: abre con los datos del registro ya puestos (también fecha y
    hora local, condiciones y «Ya tienes: contrato.pdf» en archivos), dice
    «Estás actualizando tus datos», el botón es «Guardar cambios» y saca el
    código de la barra de direcciones (queda en la pestaña, así recargar sigue
    funcionando). Guarda SÓLO lo que el formulario pregunta en el camino de la
    persona: una pregunta vacía vacía el campo, un archivo sin cambio se
    conserva, lo oculto y lo de páginas saltadas no se toca. Actualiza por
    `RecordsService.update` → dispara «Cuando se actualiza un registro».
  - **Sin** captcha, cupo, estadísticas, confirmación por correo ni guardar el
    avance; la autorización de datos sí se registra. Enlace roto, vencido, de
    otra versión, de otro registro o en la papelera → «ya no sirve» (410);
    cerrado por fecha o solo lectura → 403.
  - Asistente/MCP: `get_list_schema` muestra los días y la variable de cada
    formulario con enlaces.
  - Ayuda: artículo «Enlace para que un cliente actualice sus datos» en Aprende
    → Formularios con la ilustración `form-edit-link`, guía `form-edit-link`,
    paso nuevo en el recorrido de formularios y novedad con carrusel. El script
    de la página pública sube 0,9 KB gz (20,3 → 21,2).
  - Tests: 6 de integración (`forms-edit.spec`: armar/cargar/guardar,
    enlace alterado/otro registro/vencido/versión/papelera/apagado, ACL y 409,
    cerrado por fecha, archivo obligatorio, variable del motor), shared 719,
    front 795; specs de formularios y automatizaciones 90/90. E2E navegador
    28/28 en escritorio y 26/26 en celular oscuro (constructor y variable,
    ícono en página y modal, enlace copiado, página prellenada con fecha y hora
    local y la condición del NIT, recargar conserva el modo, guardado sin crear
    otro registro, correo vaciado, NIT conservado, notas internas intactas,
    enlace alterado «ya no sirve», cero errores de CSP o JS).
  - **Siguiente**: v0.1.361 (cobrar al enviar con el Mercado Pago o Wompi de la
    empresa).
- **2026-11-04 · v0.1.359** — **Formularios: plantillas, panel lateral,
  pantalla completa y código QR** (addendum ADR-S39 y ADR-S95; segunda de las
  versiones de la entrega 3, que se partió en cuatro: el enlace para actualizar
  un registro pasa a v0.1.360 y cobrar al enviar a v0.1.361).
  - **Plantillas de formularios** (`packages/shared/src/templates/
    form-templates.ts`, puras): 9 —contacto, cotización en dos pasos con NIT
    sólo para empresas, encuesta NPS conversacional, inscripción a un evento,
    soporte, postulación, datos del cliente, test con puntaje y pedido— que
    hablan de ROLES, no de campos. «Nuevo formulario» abre una galería
    (plantilla por defecto, o «Con los campos de la lista») y por cada rol
    propone un campo existente (`suggestRoleMapping`), crear uno nuevo (con
    `manage_fields`) o saltear los opcionales. `buildFormFromTemplate` mapea las
    opciones por etiqueta, reescribe `{{rol}}` al slug elegido, renombra un
    cálculo que choca con un slug y toma el diseño de las plantillas de tema
    con el color de la marca; el servidor lo valida con el `sanitizeConfig` de
    siempre.
  - **Cómo se abre** (embed.js): además de la ventana al centro, **panel
    lateral** (480 px desde la derecha o la izquierda, a todo el ancho en el
    celular, con su animación que respeta «reducir movimiento») y **pantalla
    completa**, en la ventana al hacer clic, el botón propio y el botón
    flotante (`data-imagina-open` / `data-imagina-side`). Cada estilo tiene su
    marco y no se recarga al reabrir.
  - **Código QR** del formulario y de la agenda en Compartir (dibujado en el
    navegador, `qrcode` a pedido; descarga PNG 1024 px y SVG para imprenta por
    Blob) con `utm_source=qr`: las estadísticas lo cuentan como «Código QR».
  - **De paso**: en el celular el panel de Compartir del constructor era más
    alto que la pantalla y no scrolleaba (los botones de descarga quedaban
    afuera): ahora scrollea en el formulario y en la agenda.
  - Ayuda: guías `forms` y `embed-site`, recorrido de formularios, Aprende
    («Empezar desde una plantilla», «Cómo se abre», «El código QR») con las
    ilustraciones `form-templates` y `form-embed-side`, y novedad con carrusel.
  - Tests: 6 de plantillas en shared (718 en verde), 2 de `embedCode` en el
    front (795), specs de formularios de la API 87/87; E2E navegador:
    administración 18/18 en escritorio y en celular (galería, mapeo sugerido,
    sólo los campos que faltan, regla mapeada, diseño, QR y descargas) e
    inserción en un sitio de otro origen con CSP estricta 10/10 en escritorio y
    en celular (panel derecho/izquierdo, pantalla completa, ventana igual que
    antes, reabrir sin otro marco, cero violaciones de CSP).
  - **Siguiente**: v0.1.360 (enlace firmado para actualizar un registro).
- **2026-11-04 · v0.1.358** — **Formularios: estadísticas y guardar el avance**
  (addendum ADR-S39; primera de las tres versiones de la entrega 3).
  - **Estadísticas por formulario** (ícono en la lista de formularios y en el
    constructor): visitas, empezaron, enviaron, tiempo promedio, gráfica día
    por día, hasta dónde llegan (por página), dónde lo dejan (la última
    pregunta que tocaron), de dónde llegan (utm_source, el sitio anterior o
    directo) y dispositivo, en 7/30/90 días en la zona de la empresa.
  - **Sin cargar la base**: la página manda eventos en lote (sendBeacon) a
    `POST /public/forms/:token/events`; se suman en un hash de Redis por
    formulario y día (tope de 400 contadores, freno de 60 lotes por IP y
    minuto) y cada 2 min se vuelcan a `form_stats` con un UPSERT que suma
    (migración 0100). Los envíos se cuentan en el servidor. Son contadores:
    nunca la IP ni nada de la persona.
  - **Guardar el avance** (`settings.save_progress`, apagado por defecto):
    «Recordar lo que van respondiendo en ese dispositivo» (localStorage 30
    días, aviso «Continuar / Empezar de nuevo») y el botón «Guardar y seguir
    después» (enlace al correo, `form_drafts` con el token hasheado, 30 días,
    se actualiza el mismo sin otro correo, se borra al enviar; archivos y
    firma no se guardan).
  - Ni las estadísticas ni los avances viajan al migrar una empresa; borrarla
    los limpia. El cliente de la página no carga zod (la lógica de los
    contadores vive en `form-stats-logic.ts`): 20,3 KB gz.
  - **De paso**: el test «freno por IP» de formularios fallaba si caía justo en
    el cambio de minuto (ventana fija); ahora espera a estar lejos del borde.
  - Tests: 6 de shared, 5 de la API, 3 del front; E2E navegador: página
    pública 24/24 y 25/25 en celular oscuro, administración 12/12 y 11/11 en
    celular.
  - **Siguiente**: v0.1.359 (insertar en panel, pantalla completa y QR;
    plantillas de formularios).
- **2026-11-04 · v0.1.357** — **Formularios: puntaje, una pregunta por pantalla
  y bienvenida** (addendum ADR-S39; con esto la entrega 2 queda completa).
  - **Cálculos y puntaje** (hasta 5 por formulario): puntos por opción, Sí/No,
    calificación o varias opciones (se suman), o un número por un factor; sólo
    cuentan las respuestas del camino de la persona. Se recuerda con
    `{{puntaje}}` y se puede guardar en un campo número, moneda o porcentaje
    que el formulario no pregunta.
  - **Reglas por puntaje** en saltos y pantallas finales («si el puntaje es
    mayor que 70, a «Excelente»»). Los puntos no viajan a la página salvo que
    un salto o un texto visible los necesite: si no, el servidor calcula y
    devuelve el resultado al enviar.
  - **Una pregunta por pantalla** (elegir una opción, una escala o Sí/No pasa
    sola a la siguiente; Enter en el resto) y **pantalla de bienvenida** con
    título, mensaje, imagen, botón y «Toma unos N minutos».
  - **Constructor**: «Cálculos y puntaje» en Lógica; «Cómo se responde» y
    «Bienvenida» en Ajustes, con «Ver la bienvenida» en la vista previa.
  - **Atrapado en el E2E**: tras «Empezar» el foco no iba a la respuesta y el
    «Toma 1 minuto» quedaba pegado al botón.
  - Sin migración. Tests: 6 de shared, 5 de la API + 1 de re-mapeo, 4 del
    front; E2E navegador: página pública 27/27 y 26/26 en celular oscuro
    (también con el build de producción y su CSP), constructor 26/26 y 25/25.
  - **Siguiente**: entrega 3 de formularios (medir, insertar, cobrar).
- **2026-11-04 · v0.1.356** — **Formularios: la lógica** (addendum ADR-S39;
  segunda mitad de la entrega 2, primera parte).
  - **Varias reglas** en una condición, que se cumplan **todas** o **alguna**,
    en «Mostrar sólo si…», saltos y pantallas finales (una sola regla se
    guarda como antes).
  - **Saltos entre páginas**: por página, el primero que se cumple lleva a una
    página de más adelante, a terminar o a una pantalla final; nunca hacia
    atrás. Un solo motor del camino (`formFlow`) para la página, la vista
    previa y el servidor: lo de una página saltada no se pide ni se guarda.
  - **Pantallas finales** según las respuestas (también al confirmar el correo:
    migración 0099) y **recordar respuestas** con `{{nombre}}` /
    `{{nombre|amigo}}` en todos los textos.
  - **Constructor**: pestaña **Lógica** (mapa a la izquierda, editor a la
    derecha; en el celular dentro de «Preguntas»), «Ver» cada pantalla final,
    «Agregar una respuesta» debajo de cada texto, aviso de regla sin valor.
  - **Atrapado en las pruebas**: una pantalla final con la dirección a medio
    escribir se habría perdido en silencio al guardar (las listas de saltos y
    pantallas descartan lo roto) — ahora no deja guardar y dice cuál; la tira
    de pestañas de la izquierda desbordaba con «Lógica».
  - Tests: 12 de shared, 5 de la API + 1 de re-mapeo al migrar, 7 del front;
    E2E navegador: página pública 22/22 y 23/23 en celular oscuro (también con
    el build de producción y su CSP), constructor 24/24 y 22/22 en celular.
  - **Siguiente**: v0.1.357 (puntaje y cálculos, modo conversacional y
    bienvenida).
- **2026-11-04 · v0.1.355** — **Formularios: más formas de preguntar**
  (addendum ADR-S39; primera mitad de la entrega 2 aprobada por el usuario).
  - **«Cómo se pregunta»** en cada pregunta, según el tipo de campo: escala de
    botones como el NPS (ejemplos 0-10, 1-5, 1-10, acuerdo), deslizador, botones
    «Sí» y «No» (el «No» cuenta como respuesta), firma con el dedo o el mouse,
    lista con buscador y ordenar opciones (en varias opciones o en un texto con
    opciones propias).
  - **«Otro» con un espacio para escribir** en una selección (lo escrito va a
    un campo de texto) y **matriz** para calificar varios aspectos en una tabla
    (cada fila guarda en su propio campo; una pregunta puede depender de una
    fila).
  - El servidor valida cada forma con lo mismo que se le mostró al visitante
    (una sola función en shared para la página, la vista previa y la
    validación). Cada campo se pregunta una sola vez.
  - **Bug atrapado en el E2E**: en el celular, agregar una matriz no mostraba
    su panel; ahora pasa a «Ajustes».
  - Sin migración. Tests: 12 de shared, 6 de integración de la API, 4 del
    front; E2E navegador: página pública 29/29 (escritorio) y 31/31 (celular
    oscuro), constructor 17/17 y 18/18 (celular).
  - **Siguiente**: la lógica de los formularios (v0.1.356+).
- **2026-11-04 · v0.1.354** — **La agenda de citas con tu diseño** (addendum
  ADR-S94; segunda mitad de la entrega 3 de la agenda: con esto las tres
  entregas aprobadas quedan completas).
  - La página pública de la agenda usa el MISMO motor de temas de los
    formularios: sección **Diseño** del constructor con plantillas, «Mis
    temas», colores, tipografía, tamaños, portada, fondo y CSS propio (sólo
    admin). Sin tema, el de siempre (ninguna agenda cambia sola).
  - **Mostrar u ocultar**: lugar, duración/descripción y precio de cada
    servicio, foto y cargo de quien atiende. **Distribución**: calendario al
    lado o arriba de los horarios, horarios en cuadrícula o lista, semana
    desde el lunes o el domingo.
  - Vale también para la página donde el cliente cambia o cancela su cita; el
    color del diseño va en los correos. Las agendas nuevas nacen con el tema
    por defecto de «Mis temas» (que pasa a valer para formularios y agendas).
  - Asistente/MCP: `design` (plantilla, color y qué se muestra).
  - **Bug encontrado y arreglado**: en el celular, volver a la pestaña «Vista
    previa» del constructor de la agenda o del de formularios la dejaba sin lo
    que se editaba.
  - Sin migración. Tests: 2 de integración + 1 del asistente, 2 de shared, 3
    del front; E2E navegador: constructor 19/19 (escritorio y celular oscuro),
    página pública 14/14 y 15/15 en celular oscuro sin violaciones de CSP,
    reserva y página de la cita con el diseño 9/9.
  - **Siguiente**: formularios entrega 2 (preguntas y lógica).
- **2026-11-04 · v0.1.353** — **Agenda: aprobación de las citas y seguridad de
  la página** (addendum ADR-S67; primera mitad de la entrega 3 aprobada por el
  usuario, después de v0.1.352).
  - **Aprobación configurable** en «Aprobación y seguridad»: se confirman solas,
    alguien las aprueba, o sólo la primera cita de cada cliente; regla propia
    por servicio; quién aprueba (quien atiende + personas elegidas; siempre
    quien administra la lista), plazo (2 h a una semana) y si al vencer se
    rechaza o se confirma.
  - **Por confirmar**: el horario queda apartado, sin evento, videollamada ni
    recordatorios hasta aprobar; correo «Recibimos tu solicitud». Panel «Cita
    por confirmar» en la ficha (modal, página y diseñada) con Aprobar y
    Rechazar con motivo; cambiar el estado del registro también decide.
    Estados nuevos Por confirmar y Rechazada, eventos nuevos del disparador
    (las automatizaciones viejas no cambian).
  - **Seguridad**: código de 6 números por correo (opcional), correos
    temporales rechazados (por defecto), frenos por correo compartidos entre
    servidores y enlaces de la cita versionados.
  - Migración 0098 (el CHECK del estado no aceptaba los dos valores nuevos: lo
    encontró el E2E con un 503).
  - Tests: 4 de integración de la API, 4 de shared; E2E navegador: página
    pública 13/13 en escritorio y celular, ficha 9/9 al aprobar y 10/10 al
    rechazar, constructor 17/17 en escritorio y en celular oscuro.
  - **Siguiente**: v0.1.354, la página pública de la agenda con el motor de
    temas (ADR-S94).

- **2026-11-04 · v0.1.352** — **Formularios y agenda insertados que aguantan
  mucho tráfico** (ADR-S95). Respuesta a la pregunta del usuario sobre usar un
  formulario como contacto de una web con muchas visitas; aprobado con "Si,
  hazlo primero y luego la tercera entrega".
  - **La página pública se arma una vez y se reusa**: sello anti-robots aparte
    (se pide al interactuar), CSP por hash del script en línea, caché en
    memoria de 30 s con single-flight, precomprimida con ETag/304 y
    `Cache-Control` público, invalidación por Redis entre servidores y un tope
    de armados (`PUBLIC_DB_CONCURRENCY`, 8) con «Hay muchas visitas».
  - **Horarios de la agenda** cacheados 30 s con versión por empresa; reservar o
    cambiar algo los borra al instante y la reserva re-chequea en el candado.
  - **Tres formas de insertar**: en la página, ventana al hacer clic (también
    con un botón propio del sitio) y botón flotante; el `embed.js` nuevo no
    carga nada hasta que alguien pasa el mouse o toca.
  - **Medido**: la página del formulario de ~300 a ~3.300-3.700 por segundo
    (~11 veces), ~0,2 ms de CPU por visita; agenda ~3.000/s; horarios ~2,5 ms
    desde caché y ~2.950/s sin 429.
  - **Cambio de decisión explicado al usuario**: el script quedó en línea
    (autorizado por su hash), no en un archivo aparte como se había propuesto.
  - **Bugs atrapados**: mover el iframe en el DOM lo recargaba (la precarga se
    perdía); el código insertado llevaba el nombre interno del formulario; un
    test de la mesa de ayuda era una bomba de tiempo (fechas fijas).
  - Guía del operador: `docs/runbook-public-traffic.md` (Cloudflare y el tope).
  - **Sigue**: la entrega 3 de la agenda (aprobación de citas, rediseño con el
    motor de temas, seguridad reforzada), después formularios 2 y 3.
- **2026-11-04 · v0.1.351** — **Formularios con tu diseño** (ADR-S94; primera
  de tres entregas del pedido «formularios más potentes», ver §10).
  - **Motor de temas común a las páginas públicas** (`publicThemeSchema` en
    shared): modo claro/oscuro/automático con paleta oscura calculada,
    colores, 19 fuentes, tamaños, página, fondo (color, degradado, imagen,
    patrón), portada, dividido, tarjeta, campos, opciones, botón y CSS propio.
    `settings.theme = null` = el diseño de siempre (nadie ve cambios al
    actualizar).
  - **13 plantillas** con el color de la marca, **«Mis temas»** de la empresa
    (con el tema por defecto de los formularios nuevos) y **diseño por
    pregunta** (mitad/tercio, ocultar etiqueta, botones o tarjetas con una
    imagen por opción, bloque Imagen).
  - **Seguridad**: imágenes sólo de la empresa y sin SVG, por URL firmada; el
    CSS propio lo cambia sólo un admin y se limpia al guardar y al servir
    (escapes decodificados primero), con la CSP que no deja cargar nada.
  - **Rendimiento**: cliente de la página en TS servido inline (25 kB / 9 kB
    gz), sólo las fuentes usadas con preload. En 4G lento: el clásico abre en
    ~335 ms y queda listo en ~420 ms (igual que antes); con todo el diseño,
    ~380 ms el texto y ~610 ms todo cargado.
  - **Bugs atrapados**: cinco plantillas redondeadas perdían en silencio el
    botón y las opciones (esquinas de 999 sobre un tope de 40), y migrar una
    empresa no re-mapeaba el logo de la marca.
  - Editor hecho por un agente en paralelo (pestaña **Diseño** del
    constructor) e integrado; ayuda (Aprende, guía, recorrido, novedad).
  - Tests: API 1871 + 1 omitido, front 768, shared 670; E2E 27/27 escritorio y
    7/7 constructor en celular claro/oscuro.

- **2026-11-04 · v0.1.350** — **Agenda: el calendario de cada asesor, Meet o
  Teams en cada cita y la vuelta desde el calendario** (addendum ADR-S67;
  segunda de tres entregas, ver §10).
  - **Mi calendario** (Ajustes → Cuenta): conexión OAuth privada con
    `purpose = 'agenda'`, prefs en `memberships.settings.agenda_calendar`
    (calendarios para lo ocupado y para crear); Google suma
    `calendar.calendarlist.readonly`.
  - **Quién atiende → Su calendario**: «El suyo» (sólo una conexión privada del
    propio asesor) o «Una conexión de la empresa» con sus calendarios; enlace
    de videollamada fijo de respaldo.
  - **Dónde es** por servicio: videollamada (Meet/Teams), en persona, por
    teléfono, enlace fijo o lo de la página. El enlace va a la confirmación,
    el correo, el `.ics`, la página de la cita, `{{cita.enlace_reunion}}` y un
    campo mapeado (migración 0097). No se publica si alguien no puede crearla.
  - **La vuelta**: scheduler cada 3 min (Google por `updatedMin`, Outlook por
    `$batch`), compara contra lo que escribió la app; mover → Reprogramada,
    borrar → Cancelada; Problema si no se puede leer.
  - **Bugs**: enlace `http://` escondido trababa el guardado («Datos
    inválidos»: ahora se limpia y el error dice dónde); casillas de «Mi
    calendario» que no se movían (valor fijado en el evento); aviso con
    «Persona del equipo» en vez del nombre.
  - Tests: API 13 nuevos (`booking-calendars.spec`) + suites relacionadas
    216/216, shared 660, front 747; E2E con Google/Graph simulados: Mi
    calendario 12/12 y 11/11 celular oscuro, constructor 21/21, reserva con
    Meet 12/12, la vuelta (mover y borrar) verificada.

- **2026-11-04 · v0.1.349** — **Agenda de citas: reglas, cupos, festivos por
  país y asesores con foto** (addendum ADR-S67; primera de tres entregas, ver
  §10).
  - **Servicio**: varias duraciones, cupos por horario (sesiones grupales),
    horario propio y reglas propias.
  - **Quién atiende**: foto (URL firmada), cargo, descripción y prioridad;
    reparto por turno, carga o prioridad.
  - **Festivos por país**: iCal oficial de Google para 33 países, caché en
    Redis, respaldo de Colombia; vacaciones como rangos.
  - **Reglas**: días corridos/hábiles o entre dos fechas, «lo que dura la
    cita», topes por día/semana/mes y por cliente.
  - **Seguridad**: tope por cliente y sesión duplicada chequeados dentro de los
    candados; duración y foto validadas en el servidor.
  - **Bug**: los eventos que la app crea en el calendario externo ya no
    cuentan como ocupado.
  - Sin migración. Tests: shared 654, API 1851, front 743; E2E 21/21
    constructor y 14/14 página pública (escritorio y celular).

- **2026-11-03 · v0.1.348** — **Microsoft Teams + ayuda debajo de cada
  credencial** (addendum ADR-S22; pedido del usuario, ver §10).
  - **Credenciales**: `PROVIDER_GUIDES[*].credentials` dice dónde está y cómo
    se ve cada valor, y va debajo del Client ID y del Client Secret en
    Plataforma → Integraciones. `credentialWarning` avisa, sin bloquear, si lo
    pegado tiene otra forma (el «Id. de secreto» en lugar del «Valor», un
    secreto tapado, el Client ID como secreto). La tarjeta del proveedor dice
    qué habilita cada app («Outlook (correo y calendario…)»).
  - **Teams** (`teams`, misma app de Microsoft, 5 permisos delegados sin
    consentimiento del administrador, sólo cuentas de trabajo):
    - Acciones: mensaje a un canal (con «Elegir canal»:
      `GET /connections/:id/teams/channels`), mensaje directo a una persona y
      mensaje a un chat de grupo por vínculo.
    - Los vínculos se leen con `teams-links.ts` (shared).
    - Los pasos previos del mensaje directo viven en `integration-prepare.ts`,
      que comparten el motor y «Probar ahora».
    - Los errores de Graph se traducen.
  - **Eventos**: «Agregar reunión de Teams» en Outlook y «Agregar videollamada
    de Google Meet» en Google Calendar.
  - **Tests**: shared (teams-links 5, provider-guides +3), API
    (integration-calls +7, integrations.spec +1 de punta a punta); E2E
    navegador 29/29 con un Graph simulado (consola con ayuda y avisos, galería,
    elegir canal, «Probar ahora» que publica, mensaje directo, Outlook con
    reunión, celular oscuro).
- **2026-11-03 · v0.1.347** — **La barra de abajo del celular, personalizable**
  (ADR-S93; pedido del usuario, ver §10).
  - **Qué**: de 3 a 6 botones (con «Más» fijo al final), elegidos entre
    secciones, acciones y una lista o un tablero puntual (por ID); orden,
    nombres sí/no; se ve al instante y se guarda solo. Barra del equipo para el
    admin (bitácora). «Más» ofrece lo que no está en la barra. La pantalla de
    arranque dibuja la misma cantidad de pestañas.
  - **Dónde**: `memberships.settings.mobile_nav` y `tenants.settings.mobile_nav`
    (sin migración); `GET/PUT/DELETE /me/mobile-nav` y `/me/mobile-nav/team`
    (admin); `mobile-nav.ts` en shared; `mobileNav.ts`, `MobileTabBar`,
    `MobileNavEditor`, `/menu/barra`.
  - **De paso**: cada pantalla nueva arranca arriba (el `<main>` no se
    reseteaba al navegar).
  - **Ayuda**: guía nueva, paso nuevo del recorrido en el celular, Aprende con
    animación `barra-personalizable` y novedad.
  - **Tests**: API `mobile-nav.spec` (6), shared (3), front (`mobileNav.test`
    11); E2E navegador 38/38 (celular claro y oscuro, escritorio) y 5/5 del
    recorrido.
- **2026-11-02 · v0.1.346** — **La barra de abajo de la app instalada sigue el
  modo oscuro** (addendum ADR-S79; reporte del usuario, ver §10).
  - **Causa real**: con `WebAppNavigationBarThemeColor` (activa por defecto)
    Chrome pinta la barra de navegación de Android con el `theme_color` del
    manifiesto guardado en la app instalada, el mismo en los dos modos. La
    nota de v0.1.328 (que salía del `background_color`) estaba mal.
  - **Arreglo**: sin `theme_color` cuando las barras son neutras
    (`chosenAppBarColor` en shared); con un color elegido se usa en los dos
    modos y Ajustes → Marca lo dice. Novedad en el catálogo.
  - **Tests**: manifiesto y `chosenAppBarColor` (shared 630, front en verde).
  - **Queda**: que el usuario reinstale la app (o espere la actualización
    automática) y confirme.
- **2026-11-02 · v0.1.345** — **La apertura en modo oscuro y un estudio del
  ícono que se entiende** (addendum ADR-S91; reporte del usuario, ver §10).
  - **Causa**: en modo oscuro la app instalada de Android abre con su propio
    fondo oscuro (`dark_background_color` del WebAPK). Chrome ya no lee ningún
    campo del manifiesto que lo cambie. El manifiesto del usuario estaba bien.
  - **Vista previa fiel**: la apertura en oscuro se dibuja con el fondo de
    Android (`#202020`) y se explica en el panel, en Aprende y en el pie de la
    tarjeta.
  - **Tres pasos numerados** con su vista previa: qué lleva encima, el fondo
    («Un color» / «Degradado» / «Sin fondo») y la apertura. Lo elegido lleva un
    check y hay un resumen «Elegido: …».
  - **Lo elegido es lo que se dibuja**: antes un degradado quedaba guardado sin
    dibujarse si la app abría con el color del ícono. Ahora cada cruce entre el
    fondo y la apertura se avisa.
  - **Tests**: 7 nuevos del front (734 en verde) y E2E 32/32 con el ícono real
    del usuario.
  - **Queda**: que el usuario pruebe con el teléfono en modo claro (y, si hace
    falta, reinstale la app).
- **2026-11-02 · v0.1.344** — **El QR de cada registro** (ADR-S92; pregunta
  del usuario, ver §10).
  - **Botón «Código QR»** en el modal, la página y el menú de la fila. Muestra
    la imagen y qué hace al escanearla, y deja descargarla, imprimir su
    etiqueta o copiar. Guarda el enlace a la ficha, o el valor del campo
    «Código» si se elige.
  - **Imagen pública firmada** (`/api/v1/public/qr/<token>.png`), sin sesión
    para Gmail, Outlook y WhatsApp. No vence y un token falso da 404.
  - **Etiquetas en PDF** desde la selección, desde Personalizar vista o desde
    el escáner. Formatos carta, A4 y rollo; nombre, código y hasta dos datos;
    se puede empezar en una etiqueta ya usada; respeta el acceso de quien
    imprime.
  - **Variables** `{{registro.enlace}}`, `{{registro.qr}}` y `{{campo|qr}}`
    en correos, WhatsApp, SMS y PDF, con un botón en cada editor.
  - **El escáner se explica** la primera vez y no pide la cámara antes de
    tiempo.
  - **Bug atrapado en el E2E**: el QR de un enlace largo respondía 414. Fastify
    corta los parámetros a 100 caracteres; la ruta pasó a comodín.
  - **Ayuda**: guía, artículo en Aprende con su ilustración, y novedad con
    carrusel.
  - **Tests**: shared 630 (6 nuevos), front 727, API `record-qr.spec` 5/5 y
    los specs de automatizaciones, documentos, SMS y WhatsApp en verde.
  - **E2E en el navegador**: 41/41. Los QR del PDF y de la imagen descargada
    se decodificaron con zxing.
- **2026-11-02 · v0.1.343** — **El ícono de la app como ícono de app**
  (ADR-S91; pedido del usuario, ver §10). Plataforma → Marca arma el ícono con
  fondo de borde a borde (degradado o sólido, sugerido de los colores del logo)
  y el dibujo centrado en la zona que no recorta ningún teléfono; de un emblema
  separa la marca blanca (el color pasa a ser el fondo). Sugerencia automática
  por forma y tono, vistas previas en vivo, apertura de Android sobre el fondo
  de la app o con el color del ícono (el manifiesto usa ese color y el ícono
  queda sólido). Nada se sube hasta guardar. Artículo nuevo en Aprende →
  Consola de la plataforma con su ilustración. Sin novedad en el catálogo (es
  una función del operador). Tests: 9 del motor del ícono (front 727) + 1 de
  API (manifiesto y guardado) + E2E navegador 23/23 con el logo real del
  usuario (sugerencia, guardado, manifiesto, fondo al borde, esquinas
  transparentes en el computador, apertura con el color del ícono en claro y
  oscuro, cambio de dibujo y tamaño, estilo de antes, un símbolo de un color,
  celular en oscuro).
- **2026-11-02 · v0.1.342** — **Navegación del celular** (ADR-S90; pedido del
  usuario, ver §10). Barra de pestañas fija abajo en el teléfono y la app
  instalada (Listas · Mi trabajo · Buscar · Avisos con el número sin leer ·
  Más con un punto si hay novedades), sin hamburguesa ni cajón; barra de arriba
  con el logo y el nombre de la empresa (cambia de empresa); página **Más**
  (`/menu`) con cuenta, empresas, accesos, tema, instalar, ayuda y cerrar
  sesión; **Avisos** a pantalla completa (`/avisos`, la bandeja se extrajo de
  la campana); **Ajustes y Plataforma** con índice táctil en el teléfono y
  «‹ Volver», reagrupados por tema (Empresa · Personas · Conexiones · Clientes ·
  Mantenimiento · Cuenta; Clientes · La app · Servidor); listas en filas con
  Recientes y Favoritos arriba; `100dvh` y zonas seguras. Recorridos con los
  pasos del celular sobre las pestañas, guía nueva, pantallas de ayuda
  `inbox`/`menu`, ilustración `celular-pestanas`, Aprende y novedad. Tests: 6
  front + 2 shared nuevos (front 718, shared 624); E2E navegador 78/78 en
  celular claro/oscuro y escritorio.

- **2026-10-31 · v0.1.341** — **Sugerencias para cada lista** (ADR-S89; pedido
  del usuario, ver §10). Botón **Sugerencias** en la cabecera de la lista (con el
  número de nuevas) y en **Personalizar vista**: panel con (a) **sugerencias por
  reglas, gratis** — tablero por estado (con el total del monto), calendario,
  vista «Vencidos» (preset nuevo `before_today`), Gantt, carga de trabajo, un
  tablero con los números, convertir un texto en selección, repetidos, campos
  vacíos y un formulario — cada una con su porqué en los datos («6 registros…»),
  más hasta 2 ideas del catálogo que encajan; y (b) **«Analizar con IA»** a
  pedido: mini bucle con 5 herramientas del asistente filtradas por rol, perfil
  sin valores de registros (con la casilla opcional «Incluir ejemplos de texto»,
  hasta 5 ejemplos por campo de texto con correos, números largos, enlaces y
  nombres propios tapados, nunca de campos de personas), hasta 6 ideas, cupo de 5 por empresa y mes con
  devolución si falla, huella que evita repetir el análisis si la lista no
  cambió. Aplicar re-ejecuta la herramienta y aplica la propuesta (mismos
  caminos que el asistente); descartadas no vuelven, aplicadas quedan con su
  enlace. Ajustes: aviso de la cabecera por persona y modo de la empresa (con
  IA / sólo reglas / apagadas). Cupo editable en Plataforma → Asistente IA.
  **Bug atrapado en el E2E**: los controles del pie del panel eran controlados por
  la respuesta del servidor y no se movían al tocarlos (otra vez la lección de
  v0.1.207); ahora son optimistas. Ilustración `sugerencias-lista`, artículo de
  Aprende, guía de ayuda y novedad. Tests: 12 shared, 6 API (`list-suggestions.spec`; suite completa 1823 + 1 omitido),
  2 front; E2E navegador 26/26 contra un proveedor de IA simulado (reglas con
  evidencia, aplicar kanban/tablero/convertir, descartar y restaurar, IA con cupo
  5→4 sin valores de registros, automatización aplicada, ocultar por persona,
  sólo reglas, celular en oscuro).

- **2026-10-31 · v0.1.340** — **Duplicar un registro en un clic** (reporte del
  usuario, ver §10). El menú de la fila (clic derecho) y la barra de selección
  duplican al instante por el endpoint de estructura (`bulk-structure`, sin vista
  previa): aviso que se cierra solo («Registro duplicado», «Con sus N
  subtareas», «N registros duplicados»), con «Deshacer» (borra las copias que
  nadie editó; si alguien editó una, lo dice), y en rojo con el motivo si falla
  (límite del plan, registro borrado). Con subtareas, el menú ofrece «Duplicar con
  sus subtareas» / «sin subtareas». Bugs viejos que se fueron con esto: el menú de
  la fila copiaba sólo las columnas visibles en la vista agrupada, una subtarea
  duplicada quedaba en el primer nivel y no había «Deshacer»; y los avisos se
  salían ~10 px por la izquierda en el celular. Ilustración nueva
  `duplicar-rapido`, artículo de Aprende al día y novedad. Tests: 10 front;
  E2E navegador 29/29 (menú, barra, subtareas, deshacer, borrado, límite del
  plan, celular en oscuro).

- **2026-10-31 · v0.1.339** — **Crear una lista desde un archivo** (ADR-S88).
  Pedido del usuario (ver §10): subir un Excel o CSV y que la lista se arme
  sola. «Nueva lista → Desde un archivo» y «Subir un Excel o CSV» en la
  bienvenida: tipos por los valores, descartes con motivo, lo repetido (el
  cliente con su correo y teléfono) como lista aparte vinculada, varias hojas →
  varias listas conectadas, opciones con sus variantes juntas, aviso del límite
  del plan antes de crear, «Mejorar con IA» opcional (resumen protegido,
  consentimiento, cupo propio de 3 al mes, lo editado a mano se respeta) y al
  final recomendaciones que se aprueban con un clic (kanban, calendario,
  tablero, ideas de la categoría de los datos). Bugs atrapados en el E2E: montos
  con miles agrupados leídos como teléfono, «Tarea 1» leído como número, la IA
  pisando lo renombrado a mano, y «Primeros pasos» tapando el botón «Crear».
  Nuevo doble de prueba `scripts/dev/fake-anthropic.mjs` (ver §7). Tests: 14
  shared, 8 API, 8 front; E2E navegador 37/37.

- **2026-10-30 · sin versión** — Skill **«landing-kit»** (descargable, para otros
  proyectos) con el método del kit de landing: procedimiento, guías, scripts probados
  (capturas, clips con cursor, motion graphics en loop exacto, competencia,
  autocompletado, control final), plantillas y el kit de Imagina Base como ejemplo.
  Detalle en §10.

- **2026-10-30 · v0.1.338** — **Prueba con fecha de fin, cuenta pausada y
  módulos por plan** (ADR-S87). Pedido del usuario (ver §10): prueba limitada
  (default 15 días), al terminar la cuenta queda **pausada** hasta que contrate
  (o en solo lectura, a elección), los planes que no se renuevan pasan al plan
  de prueba tras la gracia (default 5 días, antes una constante), y **qué
  incluye cada plan** con 15 módulos que se marcan por plan (automatizaciones,
  IA, integraciones, WooCommerce, WordPress, SQL, portal, formularios, agenda,
  mesa de ayuda, documentos, compartir hacia afuera, API, dominio propio, roles
  propios). Sin plan gratis. La cuenta pausada siempre puede pagar y descargar
  sus datos (ADR-S09). Las pruebas de antes no se tocaron (acción en lote en la
  consola). Las puertas por módulo del servidor las hizo un agente en paralelo
  (controllers, webhooks públicos, barridos y acciones de automatización); una
  app conectada cuenta según su integración. Bug atrapado en el E2E: la ficha de
  la empresa en la consola no se refrescaba tras extender la prueba. Quedó
  fuera: white-label como módulo. Tests: `trial-access.spec` 12,
  `plan-modules.spec` 8, `plan-access.test` 11 en shared, `portal.spec`
  ajustado; E2E navegador 42/42.

- **2026-10-29 · sin versión** — Kit de landing (`docs/landing/`) actualizado con
  SMS (v0.1.332) y WordPress (v0.1.333-336): textos, SEO con autocompletado real,
  prompt de Claude Design, competencia, motion, índice de capturas y LEEME con
  ideas para sumar; capturas y clips nuevos entregados en el .zip (detalle en §10).
- **2026-10-29 · v0.1.337** — **El WAL de Postgres, vigilado, comprimido y con
  su carpeta en orden** (ADR-S86). Reporte del usuario con captura: no podía
  instalar v0.1.336 — 927 MB libres de 57,7 GB y la app ocupaba <1 GB. Se le
  pidieron comandos de sólo lectura: **45,8 GB de `pg_wal`**, `/wal_archive`
  vacío, `pg_stat_archiver` 0 archivados / 86.256 fallidos (≈20 días, desde que
  se recreó el contenedor el 2026-10-09). Causa reproducida con el compose tal
  cual: el volumen nombrado se monta en una ruta que la imagen no trae y Docker
  la crea `root:root 755` → Postgres nunca pudo archivar. Se destrabó por
  consola EN ORDEN (`.ready`→`.done` + `CHECKPOINT` + recién después `chown`:
  al revés copia el atraso de golpe —700 MB/s— y llena el disco); el usuario
  liberó el espacio y pidió que no vuelva a pasar. Hecho: compose con
  `entrypoint` que da la carpeta a postgres + `archive_command` comprimido
  (16 MB → ~16 KB), atómico (`.tmp`+`mv`) e idempotente; servicio que mide por
  SQL (base, WAL, archivo, pendientes, motivo «sin permiso» probado por el
  propio postgres) en la tarjeta Disco con «Liberar y reparar»; revisión cada
  15 min que repara el permiso sola si el atraso entra en el disco, comprime el
  archivo de los contenedores viejos y avisa por correo a los superadmins
  (archivado trabado / disco bajo de max(2 GB, 5 %) / sin inodos); PITR
  restore/poda con `.gz`; y `pitr-drill.sh` ahora prueba el compose real (con
  el viejo falla con el motivo — antes usaba su propio contenedor en 777 y por
  eso nunca lo vio). De paso: los enlaces de los correos al operador (copia a
  Drive, dominios) no llevaban el `#` del router. **Lección**: un simulacro que
  no corre la configuración de producción no prueba nada; y el bug estuvo
  desde F5 — cada servidor instalado tiene el mismo problema hasta actualizar.
  Tests: `postgres-wal.spec` 13/13 con Postgres real (API 1790 en verde),
  drill ✅/❌, E2E 22/22.
- **2026-10-29 · v0.1.336** — **Lo que la fuente borra sale de la app +
  novedades del sitio** (ADR-S85). Pedido del usuario (aprobado tal como se
  propuso): (1) **quitar de la app** lo que WordPress o WooCommerce ya borró —uno
  por el menú de la fila o la ficha, varios o todos con la barra «N registros ya
  se borraron en … · Quitarlos de la app»—: va a la papelera de la app 30 días,
  se puede restaurar y deja de contar para el plan; lo vivo en la fuente no se
  quita. (2) Modo **«Quitarlo de la app»** por sincronización (alta y página del
  sitio o la tienda): lo que se borra sale solo, y elegirlo quita lo ya marcado
  (con confirmación). (3) **Sin lápidas**: nunca se crea algo que ya llega
  borrado, y si vuelve vivo en la fuente vuelve el MISMO registro. (4) La tienda
  por **intervalos** ahora detecta su papelera (pasada `status=trash`) y lo
  borrado del todo (barrido diario). (5) **Novedades del sitio**: tipos de
  contenido y columnas nuevas en WordPress se avisan en la página del sitio y en
  la lista, con Traer / Ya lo vi / Buscar novedades ahora. (6) La papelera de la
  app ahora muestra lo quitado de listas espejo (antes las excluía), y el
  asistente/MCP sólo propone quitar lo ya borrado. Ayuda: dos guías, dos
  artículos de Aprende, tres ilustraciones y novedad. Tests: API 1777 (suite
  completa en verde), front 692, shared 587; E2E 49/49 contra WordPress real + tienda
  falsa, celular oscuro. **Pendiente**: nada de este hilo; de antes, cargar
  `RELEASE_SIGNING_KEY` para firmar el complemento.

- **2026-10-29 · v0.1.335** — **El complemento para WordPress, auditado**
  (addendum de ADR-S84, complemento 1.1.0). Pregunta del usuario: si tenía
  pruebas de seguridad y rendimiento. Contra un WordPress real con 20.000
  entradas, 3.000 medios y 400.000 metas, en PHP 8.3 y 7.4, junto a WooCommerce,
  Elementor, Wordfence, WP Super Cache, Yoast y Query Monitor: (1) **0
  consultas** del complemento en las páginas públicas (1.0.0 hacía hasta 2 por
  visita con un contador de visitas); (2) avisos sólo de las columnas que trae
  la app (`fields`/`watch_hash`) y como mucho un despertar cada 15 s; (3)
  «dónde se usa» con tabla propia armada en segundo plano: 100 medios de 36,5 s
  a 0,1 s, 100 entradas de 0,93 s a 0,08 s, schema en caché; (4) permisos por
  campo (`edit_post_meta`), claves secretas nunca expuestas, sólo tipos
  públicos; (5) un Editor puede activar «Al instante» pero sólo hacia la app de
  la que bajó el complemento y sin pisar a un administrador; (6) el origen de
  actualizaciones es JSON, no PHP; (7) **actualizaciones firmadas** con
  Ed25519 si el CI tiene `RELEASE_SIGNING_KEY`, verificadas por la versión
  instalada (firma, cada archivo, sin accesos directos, nunca para atrás);
  (8) migración de opciones de 1.0.0 y desinstalación limpia también en red;
  (9) Wordfence detectado con los pasos exactos, y «revocaron la contraseña» vs
  «se apagaron las contraseñas de aplicación». App: «Al instante» con Editor,
  textos que recomiendan un Editor exclusivo, «Actualizaciones verificadas» en
  la tarjeta, artículo de Aprende con «Seguro y liviano para tu sitio» y
  novedad. Tests: suite de seguridad 35/35 (8.3 y 7.4), paquete 13/13,
  actualización real (alterada rechazada, firmada instalada), Plugin Check
  limpio; API 1763 (site-plugin + site-sync 34/34), front 691, shared 583.
  **Pendiente**: el usuario tiene que cargar `RELEASE_SIGNING_KEY` para que la
  firma se active; JetEngine y multisitio sin prueba real.

- **2026-10-29 · v0.1.334** — **El complemento para WordPress** (ADR-S84).
  Segunda mitad del conector de WordPress. (1) Plugin propio «Imagina Base
  Connector» en `integrations/wordpress-plugin/` (GPL, PHP 7.4+): rutas
  `imagina-base/v1` con la misma contraseña de aplicación; SEO normalizado de
  Rank Math, Yoast, SEOPress y AIOSEO (editable + lo que ve Google); ACF
  completo, Meta Box, JetEngine y meta con su tipo; palabras; medios con dónde
  se usa; lectura/escritura en lote; avisos firmados con cola y reintentos sin
  frenar el guardado; desinstalar limpia. (2) La app lo reparte desde su
  servidor y WordPress lo actualiza desde ahí. (3) Página del sitio: detecta el
  complemento y ofrece instalarlo, modo «Al instante» con revisión cada hora,
  columnas por origen, medios, kits de auditoría SEO y texto alternativo con IA
  (que mira la imagen). Sin el complemento las columnas quedan bloqueadas con lo
  último. (4) El actualizador elige el bundle por nombre. Sin migración. Tests
  API 1760, front 691, shared 583; E2E 59/59 contra WordPress real (los 4 SEO).
  **Pendiente**: publicar el zip del complemento como asset de GitHub (recién
  cuando todos los servidores tengan el actualizador nuevo); JetEngine sin
  prueba real (es comercial); «dónde se usa» no ve constructores que guardan
  en meta (Elementor); sin contenido ni bloques a propósito.

- **2026-10-29 · v0.1.333** — **Sitio WordPress en listas** (ADR-S83). Pedido
  del usuario: un conector de WordPress que traiga páginas, entradas y tipos de
  contenido (con ACF) y que se puedan editar desde la app; sigue la v0.1.334 (complemento
  propio «Imagina Base Connector»: SEO, campos personalizados, medios, tiempo
  real); crear páginas o entradas desde la app quedó fuera por decisión suya.
  (1) Conectar en un clic con «Autorizar aplicación» del propio WordPress
  (contraseña de aplicación; la que llega en la URL se rota) o pegando una a
  mano, con diagnóstico claro. (2) «Sincronizar sitio»: tipos, columnas
  (incluidos ACF y campos personalizados) y cuáles se editan; carpeta + una
  lista por tipo; cada 5 min a 1 día. (3) Lista espejo generalizada (tienda |
  sitio) en `mirror-list.ts`: sin crear/borrar/importar, candados, aviso,
  columnas propias; WooCommerce sin cambios. (4) Motor incremental por fecha de
  modificación + barrido diario; edición que viaja sólo con lo cambiado,
  términos nuevos creados en WordPress, rechazo que vuelve al valor del sitio,
  lote + deshacer. (5) Contraseña revocada → Problema + conexión marcada →
  volver a conectar; borrar la conexión borra su contraseña en WordPress.
  Migración 0095. Entorno: `scripts/dev/wordpress-up.sh` (WordPress real con
  ACF). Tests API 1746, front 688, shared 577; E2E 43/43 contra WordPress 6.8
  real. **Pendiente**: tiempo real, SEO, campos personalizados sin `show_in_rest` y medios =
  v0.1.334 (complemento
  propio, la siguiente entrega); metas sin `show_in_rest` no se
  escriben; no probado contra plugins de seguridad reales ni multisitio.

- **2026-10-29 · v0.1.332** — **SMS con la cuenta de cada empresa**
  (ADR-S82). Cinco proveedores por clave en Integraciones → «Mensajes de texto
  (SMS)»: Twilio, BulkGate, Infobip, LabsMobile y Onurix (para otro, «API
  personalizada»). La clave se verifica antes de guardarse y queda cifrada.
  (1) Contador de SMS compartido (GSM-7 160/153, UCS-2 70/67) con «Quitar
  tildes», la misma función que el envío. (2) Acción «Enviar SMS» en las
  automatizaciones, con «Respetar el horario… (Ley 2300 de 2023)» (lun-vie
  7-19, sáb 8-15, sin domingos ni festivos, zona de la empresa → si no, queda
  programado), «Probar ahora» (no envía) y «Enviarme una prueba». (3) «Enviar
  SMS» en la ficha y a una selección (hasta 500, con revisión y resultado por
  fila). (4) Recordatorios de citas por SMS en la agenda. (5) Estado de
  entrega en `sms_messages` (migración 0094) que nunca retrocede: avisos de
  Twilio firmados, de los demás por un token de la conexión, Onurix por
  consulta; columnas «Último SMS» / «Estado del último SMS»; la actividad anota
  el hecho sin el texto. (6) Problemas por credencial, asistente/MCP, migrar y
  borrar empresa, ideas, guía, Aprende y novedad. Tests: shared 14, API 14 +
  agenda + borrado, front 3 + E2E navegador 79/79. Queda: probar con cuentas
  reales de cada proveedor (los supuestos de API están en el ADR).

- **2026-10-29 · v0.1.331** — **La app lista para la landing** (ADR-S81). El
  usuario preguntó si hacerle un home a la app o una landing aparte para SEO;
  se decidió un sitio propio en WordPress en `imagina.cloud/base`. (1) La app no
  se indexa: `X-Robots-Tag: noindex, nofollow` en todo el API, meta robots en
  los HTML, `robots.txt` que deja rastrear (para que se lea el noindex).
  (2) «Sitio del producto» en Plataforma → Marca → «Conoce …» en el pie del
  login (nunca en el dominio de una empresa). (3) `/registro` abre el alta.
  (4) Origen de cada alta (`utm_*`, `ref`, sitio anterior; recordado 30 días en
  el dispositivo) guardado en `tenants.settings.signup`, visible en Empresas y
  contado por origen en el KPI de altas. Sin novedad en el catálogo (lo nuevo
  es del operador). Tests: shared 4, front 4, API 2 + E2E navegador 16/16.
- **2026-10-28 · v0.1.330** — **Diagnóstico claro de una conexión SQL que
  falla** (addendum ADR-S27). Reporte del usuario con captura: un cliente veía
  «No se pudo conectar… (Failed to connect … in 15000ms)» y no se sabía si
  había respondido la base o si fallaba la app. (1) Reintentos de la conexión
  ante lo pasajero (3 intentos, 2 s y 5 s; nunca credenciales/firewall/
  certificado), espera de 30 s por intento. (2) Al fallar: qué IP resolvió, si
  el puerto abre (prueba TCP), intentos, «Respuesta del servidor: ninguna» o la
  de SQL Server literal con su número, la IP de este servidor y la conclusión
  (red / puerto / base). (3) Errores de Azure en pausa (40613…) explicados como
  del lado de la base. Mensajes en varios renglones en Problemas, la
  sincronización y el diálogo de conexión. Tests: 6 nuevos (driver falso +
  sockets reales) y verificado con el driver real contra un puerto mudo, una IP
  que descarta y un puerto cerrado.
- **2026-10-27 · v0.1.329** — **La app abre con su contorno, no con el logo**
  (addendum ADR-S80). Reporte del usuario: al abrir la app instalada se ve el
  logo en el centro dentro de un círculo de color y no le gusta. Maquetas →
  eligió «B · La app se arma». (1) Pantalla de arranque del HTML: esqueleto del
  shell (riel, panel, barra superior, filas que laten) con línea de carga
  arriba, con las medidas reales y los colores reales del riel y del primario
  recordados por tema; sólo si la última apertura fue con sesión. (2) Ícono:
  fondo «Igual al de la app» por defecto (blanco / #121212) + juego maskable
  oscuro para el manifiesto `?scheme=dark` → Android muestra el logo solo, sin
  disco; «Actualizar ícono» regenera un juego viejo en un clic; vista previa
  «Al abrir». Tests: 2 de API + 2 del front; E2E navegador 17/17 y 6/6 contra el
  build de producción (CSP sin violaciones).
- **2026-10-27 · v0.1.328** — **Barra de abajo según el tema + ícono desde el
  logo** (addendum ADR-S80). Reporte del usuario: en modo oscuro la barra de
  abajo de la app instalada seguía blanca, y la app instalada mostraba un ícono
  raro (el genérico: subió el logo pero no el ícono). (1) En Android esa barra
  sale del `background_color` del manifiesto: el manifiesto acepta
  `?scheme=dark` y el enlace lleva el tema del dispositivo (pre-pintado del
  HTML + `applyManifestScheme` al cambiar de tema). (2) Un logo casi cuadrado
  pasa a ser también el ícono si no hay uno; «Usar el logo como ícono» para los
  ya subidos; el logo se guarda hasta 512 px; la vista previa muestra el
  genérico real. Tests: 1 de API (manifiesto oscuro) + 2 del front + E2E
  navegador 15/15.
- **2026-10-27 · v0.1.327** — **Marca de la plataforma, login nuevo y pantalla
  de arranque** (ADR-S80). Reporte del usuario: la barra de abajo de la app
  instalada seguía con el color de la marca, el login "no me gusta", un logo
  "que te inventaste" que no es el de su marca, y el arranque "muy feo". (1) La
  barra: el servidor ya era neutro; el teléfono guarda los colores de cuando se
  instaló — se explica en Ajustes → Marca y Plataforma → Marca (quitar y volver
  a instalar). (2) **Plataforma → Marca**: nombre, logo (claro y oscuro) e
  ícono; el navegador los convierte a PNG y genera los siete tamaños; el
  manifiesto, la pestaña, el riel, el login y la tarjeta de instalar los usan
  en el dominio de la plataforma (en el de una empresa, nunca). Se quitó la
  chispa: sin nada subido, iniciales del nombre y un ícono neutro. (3) **Login
  rediseñado** con ilustraciones animadas a la derecha. (4) **Pantalla de
  arranque** en el HTML con el logo o nombre recordado, que se desvanece al
  aparecer el login o la app. Tests: 5 de API (PNG por bytes, subida/guardado/
  borrado de imágenes, lectura tolerante, boot, manifiesto), 7 del front +
  E2E navegador 26/26 (login, Marca con SVG convertido, manifiesto con los
  tamaños reales sin sesión, arranque con el logo recordado, celular oscuro) y
  10/10 contra el build de producción (CSP con el script nuevo hasheado, cero
  violaciones).
- **2026-10-27 · v0.1.326** — **Barras del teléfono neutras + ofrecer la
  instalación** (ADR-S79). Pedido del usuario: las barras del sistema de la app
  instalada (la de la hora y la de abajo en Android) se pintaban con el primario
  y con colores vivos se veía rara. Ahora salen **blancas en claro y #121212 en
  oscuro** (el fondo de la barra superior de la app) y en **Ajustes → Marca →
  Barras del teléfono** se elige «Neutras» (recomendado), «Color de la marca» u
  «Otro color», con vista previa de un teléfono (`branding.app_bar_color`, sin
  migración; manifiesto, meta y boot público). Y la **primera vez en cada
  dispositivo** la app ofrece instalarse sola (con la ventana del navegador o
  con los pasos en iPhone/Android/Mac; no insiste en Chrome/Edge sin aviso, y
  una segunda vez a los 30 días si se descartó). Tests: shared, front (reglas
  del ofrecimiento y del color, 18 en el spec de PWA), API (manifiesto, boot y
  branding) + E2E navegador 24/24 (escritorio con la ventana simulada, oscuro,
  Marca con las tres opciones, Chrome sin aviso, iPhone con los pasos).
- **2026-10-27 · v0.1.325** — **Novedades con animaciones** (ADR-S78), última
  de las cuatro versiones del pedido "la ayuda es muy básica" ("en ClickUp las
  novedades traen imágenes o una pequeña animación"). Cada novedad puede traer
  una **ilustración animada** de la app (con los colores de la empresa, claro y
  oscuro), una **captura real** paso a paso o un **carrusel** de hasta 6
  diapositivas (flechas, puntos, ← →, deslizar en el celular, avance solo cada
  7 s). **Las 21 ya publicadas** tienen la suya —12 como carrusel— y la
  sincronización se la pone en cada servidor, incluso a las que el operador
  editó antes (sin tocar su texto). Consola: «Animación y carrusel» en el editor
  con vista previa en vivo. Migración 0093 (`whats_new_entries.media`). Tests de
  shared (todas con algo visual, lectura tolerante), del front (cada clave
  existe), de la API (sincronización y relleno, imagen de diapositiva que no se
  borra mientras se usa; 19/19) + E2E navegador 19/19 (destacada con carrusel,
  avance solo, panel, página, consola, celular oscuro con deslizar). Con esto
  queda completo el plan de cuatro versiones.

- **2026-10-27 · v0.1.324** — **Recorridos rediseñados** (ADR-S77), tercera de
  las cuatro versiones del pedido "la ayuda es muy básica" ("esos tours no me
  gustaron, casi no se ven bonitos, no son muy interactivos o visuales"). Cada
  recorrido empieza con una **portada** (ilustración animada, minutos, pasos y
  «Vas a ver») y termina con un **cierre** (papel picado, «Lo que viste», el
  recorrido que sigue y la guía de Aprende). Los pasos traen una **animación**
  del centro de aprendizaje, un consejo, una flecha hacia lo resaltado y puntos
  de avance; donde conviene, **lo hace la persona**: abrir un registro, abrir
  «+ Vista», escribir en el buscador (lo resaltado late, una mano lo señala, y
  el globo celebra al escribir). Dos recorridos nuevos (**Tu día a día**,
  **Aprende, ideas y novedades**; 17 en total) y una **galería** por tema en
  Aprende (`#recorridos`) con «Hecho». Bug encontrado en la prueba: con la
  ficha abierta, su diálogo le robaba el foco a la portada (Enter caía en un
  botón de la ficha). E2E navegador 38/38 (escritorio claro, celular oscuro).
  Queda: v0.1.325 (novedades con imagen o animación).

- **2026-10-27 · v0.1.323** — **Galería «Ideas para tu negocio»** (ADR-S76),
  segunda de las cuatro versiones del pedido "la ayuda es muy básica". 39 casos
  de uso en ocho categorías (ventas, cobros, clientes y soporte, proyectos,
  agenda, tienda, equipo, conectar apps), cada uno con su ilustración, el
  problema que resuelve, cómo funciona y un panel **«Actívala»**: la lista se
  sugiere por nombre, los campos por nombre y tipo, y las preguntas traen
  valores por defecto, así el caso común es un clic y la automatización queda
  guardada y funcionando (o se abre antes en el editor). También crea listas y
  tableros desde plantillas, o lleva a configurar formularios, agenda, portal y
  agentes. Con el tope de automatizaciones activas del plan lleno, ofrece
  guardarla en pausa (lo atrapó el E2E: el tenant de prueba es trial). Al
  probar con datos reales salió otro detalle: el rol «Teléfono» se sugería con
  el campo «Ciudad» por ser el primer texto — ahora un texto de respaldo exige
  que el nombre se parezca, y el «título» usa el campo de título de la lista.
  Aparece en Aprende (panel y banner), Ayuda, Ctrl+K, las automatizaciones de
  cada lista («Ideas para esta lista») y el artículo de recetas. Sin backend
  nuevo. Tests: 14 de las ideas (cada una se arma y valida con el schema del
  servidor) + E2E navegador 28/28 (galería, búsqueda, categorías, activar con
  lista preseleccionada, guardar en pausa, opción que falta marcada, activa con
  plan con lugar, aviso de duplicado, app sin conectar, ideas por lista,
  plantilla de lista, tablero, celular). Sigue: v0.1.324 (recorridos
  rediseñados).
- **2026-10-27 · v0.1.322** — **Centro de aprendizaje «Aprende»** (ADR-S75).
  Feedback del usuario: la ayuda de la fase 7 era "muy básica, muy poco
  ilustrativa, muy corta… casi no se explica nada ni cómo usar tantas cosas";
  pidió imágenes o animaciones como ClickUp y eligió animaciones + capturas
  reales que se regeneren solas. Ítem «Aprende» en el riel (índice del manual
  en el panel), botón en Ayuda y resultados en Ctrl+K. **27 módulos, 191
  artículos (~120.000 palabras)**: cada pantalla con TODOS sus ajustes en
  tablas «Ajuste · Qué hace», pasos, ejemplos de negocios latinoamericanos,
  avisos, preguntas frecuentes y botones para ir; **207 ilustraciones
  animadas** (React + CSS con los tokens del tema: toman la marca y el modo
  oscuro, con «reducir movimiento» se ve la escena quieta) y **110 capturas
  reales** paso a paso con cursor animado y zoom, grabadas en el release por
  `scripts/help-captures/ci.sh` sobre la empresa de ejemplo «Café Aurora» (si
  fallan, la versión sale igual y cada artículo muestra su animación). Escrito
  por seis agentes en paralelo con una guía de redacción
  (`docs/learn-authoring.md`) y un test que hace de editor (referencias,
  español neutro con tildes, sin el nombre del producto ni jerga). Bugs reales
  que destapó y se arreglaron: las variables y condiciones de automatizaciones
  no veían búsquedas/resúmenes/calculados; un ticket creado a mano salía «Sin
  cliente por correo» y «Hola ,»; «Nuevo formulario» a veces no abría el
  editor; textos con el nombre del producto (columnas de la tienda, invitación,
  pasos de WooCommerce/Mercado Pago/IMAP) y jerga («slug», «workspace»,
  `text`/`phone` en el importador, «POST con JSON»); la portada de Aprende con
  ancho cero; «Guardar» de la vista cortado; fechas de la ficha partidas; el
  recordatorio de pago del editor de correos con guiones en vez de variables;
  código en línea en el formato sencillo; aviso de privacidad del asistente
  IA al día. Sigue: v0.1.323 (galería de ideas y recetas).
- **2026-10-27 · v0.1.321** — **«Instalar la app» siempre visible** (addendum
  de ADR-S68). Pregunta del usuario: "¿cómo se activa lo del PWA? No hay ningún
  lado que lo indique". Se verificó `base.imagina.cloud` con Chromium: manifiesto,
  íconos y service worker correctos, cero errores de instalabilidad; el problema
  era sólo de interfaz: la opción del menú dependía de `beforeinstallprompt`,
  que Firefox y Safari nunca disparan y Chrome/Edge dejan de disparar si se
  cerró el aviso o ya está instalada. Ahora está siempre en el menú y en la
  tarjeta nueva **«App en este dispositivo»** (Ajustes → Cuenta → Avisos, arriba
  de las notificaciones): con el aviso del navegador, un clic; sin él, los pasos
  para Chrome/Edge/Safari en el Mac/Android/iPhone (Firefox: no instala, sugiere
  otro), con selector para ver los de otro dispositivo; ya instalada, lo dice.
  «Primeros pasos → Instala la app» abre lo mismo (antes llevaba a Seguridad).
  Guía y recorrido «Instalar la app» corregidos (el recorrido apunta a la
  tarjeta), novedad en el catálogo. 6 tests nuevos del front + E2E navegador
  23/23 (Chrome con y sin aviso, Firefox, iPhone oscuro, ya instalada).
  El CI atrapó que `whats-new.spec` tenía cableada la destacada de cada rol:
  la novedad nueva sacó a la de v0.1.314 de las seis anunciadas. Ahora la
  esperada se calcula del catálogo (como el «sin ver») y la prueba de «se
  presenta una sola vez» usa una destacada propia — sumar novedades ya no la
  rompe.
- **2026-10-27 · v0.1.320** — **Guías, recorridos interactivos y centro de
  ayuda** (ADR-S74, opción I7 ampliada; tercera y última entrega de la fase 7).
  Recorridos con motor propio: «welcome» adaptado al rol (13 pasos para un
  admin, 11 para el resto, 10 en el celular) y 14 de tareas; se ofrece una vez
  por persona y empresa («¿Te muestro la app en 2 minutos?»), no a invitados,
  al impersonar, con otro diálogo abierto ni cuando manda «Empezar fácil» (que
  arranca el recorrido al terminar). Botón **Ayuda** a la derecha de la campana
  (en el celular, en el menú) con 50 guías «¿Cómo hago…?» como datos en shared,
  búsqueda sin acentos, «En esta pantalla», Ctrl+K y enlaces «¿Cómo funciona?».
  **Plataforma → Ayuda**: contacto de soporte, video por guía, ocultar guías y
  guías propias por rol y pantalla (Redis `platform:help`, viaja en el
  snapshot). Progreso en `memberships.settings.guides` (`/me/guides`, PATCH
  que mezcla). Sin migración ni dependencias nuevas. Al integrar: el
  ofrecimiento sube por encima de «Primeros pasos», novedad «Ayuda dentro de
  la app» en el catálogo, «Haz clic en una lista» (decía «Click en…») y se
  corrigió `CLAUDE.md` (las notificaciones del dispositivo están en Ajustes →
  Cuenta → **Avisos**, no en Seguridad). **Regla nueva del ritual** (§4 paso 2c
  y regla 9 de `CLAUDE.md` §6): anclas `data-tour` y guías al día. De paso, en
  el PR de v0.1.319 el CI cortó un test de shared que comprimía 60 MB (la
  «bomba de compresión» del lector de Excel) y pasaba de los 5 s en el runner:
  ahora usa 16 MB y tope de 30 s. Verificación: shared 545, front 626, specs
  del área 117/117 y E2E 75/75 + 21/21 con las tres piezas juntas. En el CI
  de este PR falló al azar un test del portal: el `created_at` de una fila
  terminó en `.900Z` y la prueba buscaba `'900'` (el valor oculto) en el JSON;
  ahora usa valores de seis dígitos, que no pueden aparecer en una hora.
- **2026-10-27 · v0.1.319** — **Novedades** (ADR-S73, segunda entrega de la
  fase 7, con los avisos de plataforma de I9). Megáfono «Novedades» junto a la
  campana, con panel, página `/novedades`, destacadas en un diálogo y avisos en
  una franja. Las novedades de cada versión viajan en el código
  (`packages/shared/src/whats-new/catalog.ts`) y el API las sincroniza al
  arrancar; lo nuevo cuenta desde que LLEGA al servidor y sólo para quien ya
  tenía cuenta (6 la primera vez y como mucho 8 por actualización). El operador
  publica las suyas, oculta o edita las de versión y ve estadísticas en
  Plataforma → Novedades. Migración 0092. **Regla nueva del ritual** (§4 paso
  2b y regla 8 de `CLAUDE.md` §6): cada versión con algo visible agrega su
  novedad. **Convención para las otras piezas de ayuda**: un recorrido o una
  bienvenida en curso marcan su capa con `data-help-overlay` (o son
  `role="dialog"`) para que la destacada espere.
- **2026-10-27 · v0.1.318** — **Empezar fácil** (ADR-S72, opción F7; primera
  entrega de la fase 7). Una empresa sin listas ve «Armemos tu espacio»: la IA
  arma una propuesta con el blueprint de las plantillas, que se revisa y edita
  antes de crear (lo que depende de algo quitado cae solo, con la misma función
  en el navegador y el servidor); o se combinan plantillas por tipo de negocio;
  o se empieza en blanco. Los datos de ejemplo se borran con un clic (papelera
  + Deshacer). «Primeros pasos» se marca solo con datos reales, por persona. Es
  UN pedido de IA con consentimiento en línea (no activa el asistente de la
  empresa). Sin migración. Pendientes: la migración de empresa no lleva el
  registro de ejemplos (ids nuevos) y los toasts tapan el botón flotante
  mientras se ven.
- **2026-10-26 · v0.1.317** — **Agentes de IA** (ADR-S71, opción E6; única
  entrega de la fase 6 → **fase 6 completa**). Agentes con instrucciones,
  listas, herramientas curadas y modo «propone» (por defecto) o «hace».
  Trabajan cuando una automatización usa «Pedirle a un agente», así que sirven
  con cualquier disparador (incluidos los de la agenda, WhatsApp y la mesa de
  ayuda). Corren con el acceso vigente de su dueño (se pausan y abren un
  Problema si lo pierde o pasa a invitado o cliente), con la resolución de IA
  del asistente y topes por agente (pasos por corrida, corridas por día, tokens
  por mes). Tienen historial, «Probar» en simulación, versiones (últimas 30),
  propuestas en la ficha, en «Mi trabajo» y en la campana (aviso `agent`,
  correo y push apagados) y `propose_create_ai_agent` para el asistente y el
  MCP. Migran en pausa al mover una empresa. Migración 0091. Al integrar con la
  mesa de ayuda apareció un `break` faltante en el texto del aviso `sla`, que
  caía al del agente. API 1642, front 574 y shared 511 en verde; E2E 45/45 con
  un proveedor de IA simulado. **OJO en dev**: una base que ya tenga la 0091
  aplicada no recibe 0087-0090 con `pnpm db:migrate` (drizzle compara por
  `when`): aplicarlas a mano con psql. **Anotado en `docs/ideas.md`**: botón
  «Pedir al agente» en la ficha, corridas en lote sobre registros existentes,
  memoria entre corridas y modelo por agente.
- **2026-10-26 · v0.1.316** — **Mesa de ayuda por correo + SLA y
  escalamiento** (ADR-S70, opciones D2 y E5; tercera entrega → **fase 5
  completa**). Un buzón de soporte por lista leído por IMAP (Ajustes de la
  lista → «Correo entrante»: presets Gmail/Outlook/Zoho con contraseña de
  aplicación, «Probar conexión» que dice en qué paso falla). Cada correo nuevo
  crea un ticket y las respuestas del cliente se suman por In-Reply-To o por el
  número del asunto; el equipo contesta desde la ficha con respuestas guardadas
  y firma, por el correo de la empresa. SLA en horas hábiles (festivos de
  Colombia, zona de la empresa) con pausas, columnas guardadas que nadie edita a
  mano, avisos «en riesgo» y «vencido» una vez por objetivo (aviso `sla` por
  campana, correo y push) y escalamiento. Disparadores «Cuando llega un correo»
  y «Cuando un SLA está en riesgo o se vence», acción «Responder por correo al
  hilo» y plantilla «Mesa de ayuda / Tickets». Migración 0090; dependencias
  nuevas `imapflow` y `mailparser` (audit de producción sin avisos nuevos).
  Decisiones: lectura en sólo lectura (EXAMINE) y desde que se conecta (los
  correos viejos no crean tickets); columnas del SLA guardadas, no derivadas; el
  acuse automático no cuenta como primera respuesta; con el límite del plan o en
  solo-lectura el correo espera en el buzón y se abre un Problema; el buzón no
  viaja en plantillas ni duplicados y migra sin contraseña. API 1625 en verde y
  E2E 57/57 + 9/9 contra un IMAP y un SMTP de prueba. **Anotado en
  `docs/ideas.md`**: OAuth para IMAP, horario por equipo, Problemas que no miran
  la papelera, la lista fija de tipos de aviso por correo y el PATCH de
  `settings` que reemplaza el objeto entero.
- **2026-10-26 · v0.1.315** — **WhatsApp Business oficial** (ADR-S69, opción
  D3; segunda entrega de la fase 5, publicada antes que la mesa de ayuda porque
  terminó primero). Cada empresa conecta SU cuenta de la Cloud API de Meta
  (token, número, cuenta y clave de la app, cifrados y verificados antes de
  guardar). Avisos firmados con cola y dedup; el contacto se encuentra o crea
  por teléfono con el último mensaje y su estado, y corre «Cuando llega un
  mensaje de WhatsApp». Plantillas sincronizadas (cada 6 h y a pedido) que se
  envían desde la ficha o con la acción «Enviar plantilla de WhatsApp»; el
  texto libre sólo dentro de la ventana de 24 h. **No es un chat**: no guarda
  la conversación ni medios y la actividad no lleva el texto (pedido del
  usuario). Migración 0089 (`whatsapp_hooks` sin RLS, `whatsapp_templates` y
  `whatsapp_contacts` con RLS). Bug atrapado al integrar con roles: «Probar
  ahora» sin registro elegido tomaba el último de la lista sin mirar el acceso
  (las variables de un registro ajeno podían verse); ahora es el último que la
  persona alcanza. API 1603 en verde y E2E 48/48 contra una Graph API
  simulada. **Pendiente**: probar con una cuenta real de Meta en el servidor
  (el sandbox no llega a graph.facebook.com) y suscribir el webhook desde la
  guía de la conexión.
- **2026-10-26 · v0.1.314** — **App instalable + notificaciones push +
  escáner** (ADR-S68, opciones H1 y H3; primera entrega de la fase 5).
  Manifiesto por Host (en el dominio de una empresa, su nombre y su color),
  service worker propio (HTML a la red, assets con hash en caché, «Sin
  conexión» con Reintentar, borra el caché viejo en cada despliegue) e
  «Instalar la app» en el menú (pasos de Safari en iPhone). Push con Web Push
  propio (aes128gcm + VAPID con `node:crypto`, llaves en `platform:push`),
  canal «Push» por tipo de aviso con los mismos destinatarios que la campana
  (nunca invitados ni clientes), atado a la sesión, tope de 20 por hora.
  Escáner QR/barras (nativo o zxing a pedido) en la búsqueda global, la barra
  de la lista (con modo continuo) y el campo «Código»; `GET /search/code` con
  el ACL de la búsqueda global. Migración 0088. Bug atrapado en el E2E: tras un
  410 el navegador seguía devolviendo la suscripción muerta y la
  re-vinculación la resucitaba. Decisiones: íconos genéricos en los dominios de
  empresa; el portal no es instalable (todavía). E2E 21/21, 23/23 y 27/27.
  **Al desplegar no hay nada que tocar en el proxy** (todo es del mismo
  origen); con `APP_BASE_URL` sin https, el «subject» VAPID cae al `mailto:` de
  `MAIL_FROM`.
- **2026-10-26 · v0.1.313** — **Agenda de citas pública estilo Calendly**
  (ADR-S67, opción D5; la fase 4 era sólo esto → **fase 4 completa**). Páginas
  de agenda por lista (Ajustes de la lista → Agenda) con constructor a pantalla
  completa y la página pública real como vista previa; cada cita es un registro
  «Confirmada»; horarios calculados en el servidor con un motor puro de shared
  (zona de la empresa, festivos, márgenes, aviso mínimo, tope diario, lo ocupado
  en la lista y en Google Calendar/Outlook) y candado por persona (dos reservas
  a la vez → una gana); correo con `.ics`, enlaces firmados para cambiar o
  cancelar, recordatorios de una sola vez y disparador «Cuando se agenda,
  reprograma o cancela una cita» con `{{cita.*}}`. Migración 0087. Decisiones:
  las opciones de servicio/recurso/estado se crean al publicar; un recordatorio
  cuyo momento ya pasó al reservar se da por cumplido; atienden sólo miembros
  que pueden editar la lista (nunca clientes ni invitados). Bugs atrapados en
  el E2E: sitios permitidos en varias líneas, vista previa en un paso viejo,
  calendario gigante en escritorio, la persona al reprogramar, agendas en la
  papelera que seguían ocupando y un invitado como «quién atiende». E2E
  123/123. Pendiente (en `docs/ideas.md`): atender por equipo, cobrar al
  agendar, citas grupales, sincronización inversa del calendario y ver las
  citas desde el portal.
- **2026-10-26 · v0.1.312** — **Roles propios + invitados externos** (ADR-S66,
  opciones C2 + C3; última entrega de la fase 3). Roles «Basado en…» con
  capacidades por módulo (todo chequeo pasa por `can()`) y rol `guest` para
  gente de afuera (una lista o un registro compartido, fail-closed por
  `@AllowGuest()`, tope `max_guests` por plan). Migración 0086. Los roles base
  no cambian. Corregido de paso: avisos, resumen diario y tableros publicados
  ignoraban el acceso del rol propio; un invitado podía recibir un tablero por
  correo o figurar como aprobador. `slot.sh` acepta `IMAGINA_SLOT_DB`. E2E 74/74
  y 31/31. **Fase 3 completa.**
- **2026-10-26 · v0.1.311** — **Equipos** (ADR-S65, opción C1; cuarta entrega de
  la fase 3). Equipos con color, icono y líder (Ajustes → Equipos); campo
  «Equipo»; acceso por equipo en las listas (persona > equipo > rol, lo más
  permisivo entre equipos); @equipo en comentarios y descripción; «De mis
  equipos» en Mi trabajo; aviso `team_assigned` (correo apagado por defecto);
  aprobador «Un equipo» y filtro «Equipo» en la carga de trabajo. Migración
  0085. Al integrar se corrigió que Checklists y Plantillas armaban el actor sin
  equipos, y que la migración de empresa no re-mapeaba el equipo de un paso de
  aprobación. La entrega vino junto con «Roles propios + invitados» (v0.1.312),
  publicada aparte. E2E 26/26 y 15/15.
- **2026-10-26 · conversación** — Fase 4: el usuario eligió sólo la agenda de
  citas pública (D5) y pidió un documento con todas las ideas no descartadas
  para retomarlas cuando vuelva a pedir ideas → `docs/ideas.md` (regla 7 de
  `CLAUDE.md` §6). Pospuestos: API pública + n8n/Make/Zapier, firma
  electrónica y facturación DIAN.
- **2026-10-26 · v0.1.310** — **Checklists dentro del registro + plantillas de
  registro** (ADR-S64, opciones A9 + C6; tercera entrega de la fase 3).
  Checklists con nombre por registro (casilla, responsable, fecha, orden) en la
  ficha (modal, página y bloque de la ficha diseñada), «☑ 3/8» en tabla,
  agrupada y kanban, campo «Progreso del checklist», ítems asignados en «Mi
  trabajo» con aviso al asignar. Plantillas de registro (valores, fechas
  relativas en días hábiles, personas, subtareas, checklists) y de checklist en
  Ajustes de la lista → «Plantillas», «Guardar como plantilla», alta «Desde una
  plantilla» en una transacción, plantilla en formularios y en «Crear un
  registro», acción «Crear subtareas desde una plantilla» y disparador «Cuando
  se completa un checklist». Migración 0084. Asistente/MCP:
  `propose_create_record_template` y `template` en `propose_create_records`. El
  agente rebasó su trabajo sobre Aprobaciones (chocaba en ~30 archivos) y
  verificó los dos juntos (E2E combinado 34/34). Tests: API 1497, front 534,
  shared 437; E2E 40/40. Hilos abiertos en §10 (eco del realtime, foco del
  menú de fila, checklists en el portal).
- **2026-10-26 · v0.1.309** — **Aprobaciones** (ADR-S63, opción C5 del
  estudio + su disparador y su acción; segunda entrega de la fase 3). Flujos por
  lista con pasos en serie (campo Persona, rol o personas; «cualquiera» o
  «todos»), qué se pone al aprobar o rechazar, y pedir otra vez tras un rechazo.
  Se pide desde la ficha o una automatización; se decide en la ficha, en Mi
  trabajo → Aprobaciones o desde el correo, cuyos botones llevan a la app y
  confirman con sesión (sin token, nunca en un GET). El aprobador se resuelve en
  vivo, quien pide no aprueba lo suyo y el ACL se re-chequea en cada decisión;
  las decisiones son concurrentes-seguras. Campo derivado «Aprobación» para
  filtrar, agrupar y ordenar, con indicador en la fila. Disparador «Cuando se
  aprueba o se rechaza», «Pedir aprobación» y «Esperar aprobación» (espera
  durable con tope de días → «vencida»). La papelera cancela las pendientes y
  restaurar no las revive. El asistente/MCP configura flujos y lee solicitudes,
  pero no decide. Migración 0083 (era 0086 en la copia del agente). Al integrar
  sobre v0.1.308 sólo chocó la lista de acciones de la bitácora, y el lint atrapó
  un comentario entre dos `case` (no-fallthrough). E2E 54/54. Queda: equipos
  como aprobador (gancho listo), aprobaciones en el portal y escalado por plazo.
- **2026-10-26 · v0.1.308** — **Dependencias de producción otra vez en 0 +
  freno de arrays en el cuerpo** (addendum de ADR-S38). El agente de Carga de
  trabajo encontró 10 avisos nuevos en `pnpm audit --prod`. `nodemailer`
  10.2.1 (tres avisos del parser de direcciones) y, por override,
  `body-parser` ≥2.4.0 y `fast-uri` ≥4.2.3 (vía el SDK de MCP). Dos
  excepciones nuevas, verificadas: `@azure/msal-node` (sólo el flujo
  `auth_code`, que el conector SQL no usa; `@azure/identity` todavía no acepta
  la versión arreglada) y `zod`. Para zod se midió que un cuerpo de 2 MB con un
  millón de ceros ocupa ~300 MB y 1,5 s de CPU al validar, y que el parche
  (4.6.6) sólo corta los arrays con `.max()` —sin tope, la 4.6.7 consume lo
  mismo—. Se cerró en la entrada: todo cuerpo con más de 100.000 elementos de
  array responde 413 `too_many_items` antes de validar (verificado en vivo: 48
  ms). Migración a Zod 4 pendiente para después de la fase 3. Verificado: tests
  de correo, MCP, OAuth y entrada 107/107, y MCP real por HTTP.
- **2026-10-26 · v0.1.307** — **Carga de trabajo por persona** (ADR-S62,
  opción B2 del estudio, primera entrega de la fase 3). Vista nueva `workload`:
  personas × días/semanas/meses sobre un campo Persona y las fechas del
  registro, con tres medidas —registros, esfuerzo estimado repartido en días
  hábiles y tiempo registrado— calculadas en el servidor
  (`/records/workload-bundle`, tres consultas) con filtros, búsqueda, ACL,
  campos ocultos y la zona de la empresa. Capacidad por persona en
  `memberships.settings.capacity` (admin/manager, bitácora `workload.capacity`)
  con verde/ámbar/rojo; reasignar arrastrando o con «Reasignar a…», con
  Deshacer y Ctrl+Z que no pisan un cambio ajeno; tarjetas en el celular.
  Asistente/MCP, plantillas y migración de empresa al día. Sin migración. E2E
  38/38 contra SQL. Queda fuera: arrastrar en el tiempo (para eso está el
  Gantt), capacidad por día puntual (vacaciones) y recurrencias proyectadas.
  Para Equipos: el bundle ya acepta `users` y la vista `workload_user_ids`.
- **2026-10-26 · v0.1.306** — **Nivel de esfuerzo del asistente** (ADR-S61).
  Pedido del usuario tras preguntar si la API tiene nivel de esfuerzo:
  "implementalo; en el caso de la empresa sólo lo puede cambiar si usa su propia
  API". La plataforma fija el nivel (default Medio, el de antes) para todas las
  empresas que usan su clave; una empresa elige el suyo sólo con clave propia
  (sin ella, deshabilitado en la interfaz y 400 por API; si quita la clave,
  vuelve el de la plataforma). Sólo se ofrecen los niveles que el modelo
  declara; uno que no tiene se ajusta al más cercano con aviso. El tope de
  salida crece con el esfuerzo. Los campos con IA siguen en Bajo. E2E 20/20
  contra un Anthropic simulado. **Ojo en dev**: el entorno trae
  `ANTHROPIC_BASE_URL` apuntando al proveedor real; para el simulado hay que
  forzarla al arrancar la API. En la misma sesión se lanzó la fase 3 del estudio
  con cuatro agentes (ver §10).
- **2026-10-26 · v0.1.305** — **El asistente detecta solo los modelos
  nuevos** (ADR-S60). Pedido del usuario: "en la sección de asistente de IA no
  están los modelos actualizados; debería detectarlos y no tener que pedirte que
  actualices las versiones". La lista fija de tres modelos se reemplazó por el
  catálogo que devuelve la API de Anthropic con la clave en uso (cache 12 h en
  Redis, por hash de la clave). Se elige «el más reciente» de una familia (se
  actualiza solo; default para todos, incluidas las instalaciones existentes) o
  una versión fija, que si se retira pasa a la más reciente de su familia y lo
  avisa. El pensamiento y el esfuerzo se arman por las capacidades que declara
  el modelo (los actuales rechazan el presupuesto fijo). La conversación ya no
  reenvía el pensamiento de turnos terminados: los modelos actuales lo atan al
  prefijo exacto y en cuentas nuevas eso era un 400. Campos con IA: el modelo
  rápido también sale del catálogo, con margen de tokens para el pensamiento.
  Sin migración. **Para el usuario**: al actualizar, el asistente pasa solo al
  modelo más nuevo de la familia que tenía elegida; en Plataforma → Asistente IA
  puede ver la lista, actualizarla o fijar una versión. **Límite de la
  verificación**: el proveedor real no alcanza el entorno; se probó contra un
  Anthropic simulado con la misma forma de la API (lista paginada, capacidades
  por modelo y streaming).
- **2026-10-23 · v0.1.304** — **Campo «Fórmula»** (opción A1 del estudio,
  ADR-S59). Lenguaje en español con 49 funciones (festivos de Colombia),
  referencias guardadas por id y mostradas por nombre, un evaluador único en
  shared (navegador y servidor) y compilación a SQL sólo cuando el resultado es
  idéntico (filtra, ordena, agrupa y suma); lo que no compila se muestra igual
  y dice por qué. Editor con autocompletado, error con posición, vista previa y
  referencia. Al integrarlo con Botón, una fórmula no puede usar un campo
  Botón. Arreglada de paso otra variante del «—» hasta recargar en la columna
  de un campo nuevo. Sin migración. **Con esto quedan completas las fases 1 y
  2.** Pendiente: operadores propios de fórmula en las condiciones de las
  automatizaciones; el test de `portal.spec` «la actividad sólo muestra
  cambios de campos que el cliente ve» es inestable (`not.toContain('900')`
  puede coincidir con un id o un timestamp).
- **2026-10-23 · v0.1.303** — **Campo «Botón»** (opción A5 del estudio,
  ADR-S58). Se presiona en la tabla, la agrupada, la ficha y (si se elige) el
  portal; abre enlaces con variables (WhatsApp, llamar, correo, mapa), cambia
  campos, corre automatizaciones con el disparador «Al presionar el botón» o
  genera un PDF. El servidor re-chequea rol, edición, condición, ACL y tienda;
  en lote corre en tandas con el resultado por fila; el portal tiene reglas
  propias y oculta el botón que ahí no funciona. Sin migración. Al integrarlo
  con el Gantt, el botón quedó fuera de las columnas del panel y del orden.
  Pendiente: botones en kanban y tarjetas.
- **2026-10-23 · v0.1.302** — **Dependencias entre registros + vista Gantt**
  (opciones A8 y B1 del estudio, ADR-S57). Un registro bloquea a otro de la
  misma lista (sin ciclos, desfase en días), con el aviso «¿Cerrar igual?» y un
  candado en la fila y la tarjeta; reprogramación en cadena opcional por lista.
  La vista Gantt trae arrastrar con deshacer, flechas, crear dependencias
  tirando, zoom, línea base, PDF, «Sin programar», grupos y subtareas; en el
  celular es de lectura. El asistente/MCP maneja dependencias y vistas gantt.
  Migración 0082. Al integrarlo con el Calendario (que se publicó antes),
  `color_by`/`color_field` del asistente pasaron a ser UNA clave compartida y
  cada vista valida sus valores. Pendiente: dependencias entre listas en la
  interfaz (la API está lista), ruta crítica y reprogramación que respete el
  desfase.
- **2026-10-23 · v0.1.301** — **Calendario completo** (opción B4 del estudio,
  ADR-S56). Mes, Semana, Día y Agenda sobre un bundle por rango en UNA consulta
  (total real por día y por fuente, tope de 100 días y 4.000 filas), arrastrar
  y estirar con deshacer que no pisa cambios ajenos, crear con clic o arrastre,
  varias fuentes de fecha con color, horas en la zona de la empresa y versión
  para el celular. Configuración en la vista, sin migración; asistente/MCP,
  plantillas y migración de empresa al día. Mes sobre 100.000 registros: p50
  ~200 ms. Pendiente: ocurrencias proyectadas de las recurrencias. **Aviso
  para quien siga**: el adaptador `lib/api.ts` desenvuelve cualquier `{data}`
  de primer nivel, así que la respuesta de un endpoint nuevo nunca debe
  llamarse `data`.
- **2026-10-23 · v0.1.300** — **ID automático, columnas de sistema, valores por
  defecto y validaciones** (opciones A3+A4+A6 del estudio, ADR-S55). Tipo «ID
  automático» asignado por un trigger de Postgres con contador atómico por campo
  y año (todos los caminos de alta, sin repetidos ni huecos; numera lo
  existente al agregarlo; en la papelera no numera y al volver completa lo
  creado mientras tanto). Cuatro columnas de sistema (creación, modificación,
  creado por, modificado por; `records.updated_by` nuevo, 0 = Sistema). Valor
  por defecto y validaciones por campo (rango, largo, NIT/cédula/placa, regex
  con anti-ReDoS, «obligatorio si») con la misma lógica de shared en el
  navegador y el servidor. Fixes: 500 del pie agrupado por una columna de
  sistema, carrera del mapa de claves al crear un derivado, «Marcada por
  defecto» de las casillas que nunca se guardaba. Migración 0081 (trigger +
  `autonumber_counters` + `records.updated_by`): cada escritura en `records`
  suma ~0,06 ms (0,27 con ID automático), §13 en presupuesto. **Con esto la
  tanda 1 de las fases 1 y 2 queda completa.**
- **2026-10-23 · v0.1.299** — **Excel (.xlsx)** (opción G6 del estudio,
  addendum de ADR-S38). Exportar la vista con tipos reales (montos, fechas en la
  zona de la empresa, duraciones, etiquetas, nombres), encabezado inmovilizado y
  con filtro, subtareas y el ID opcional; streaming con tope de 100.000. Importar
  y «Actualizar desde un archivo» aceptan .xlsx eligiendo la hoja; se lee en el
  navegador y el servidor lo interpreta con el formato y la zona de la empresa.
  Lector y escritor propios sobre fflate (sin ExcelJS ni SheetJS). De paso:
  crear campos teléfono/calificación/porcentaje/duración desde el import, campos
  ocultos fuera del export, y avisos de dependencias de producción otra vez en 0
  (SDK de MCP, fastify, dompurify, hono, ip-address). **Regla del entorno**: la
  carpeta temporal de la sesión es compartida entre agentes, así que cada uno
  usa nombres de archivo propios.
- **2026-10-23 · v0.1.298** — **Autorización de datos personales (Ley 1581)**
  (opción I10 del estudio, ADR-S54). Ajustes → Datos personales con plantilla
  sugerida editable (con el aviso de que la revise un abogado), versiones con
  huella SHA-256 y evidencia de cada autorización (versión, origen, IP,
  navegador). Casilla obligatoria en los formularios públicos (también la exige
  el servidor; se apaga por formulario) y en la primera entrada al portal (y en
  cada versión nueva). Retiro por enlace firmado en el correo o desde el portal,
  con aviso a los admins; los datos no se borran solos. Migración 0080 (dos
  tablas con RLS + `form_pending_submissions.consent`). **Al subirlo**: nada
  cambia hasta que el admin active la autorización; desde ese momento los
  formularios publicados empiezan a pedir la casilla (se apaga por formulario).
- **2026-10-23 · v0.1.297** — **Kanban para ventas** (opción B5 del estudio,
  ADR-S53). El tablero contaba en el navegador sobre los primeros 200 registros:
  con más, las cantidades mentían y no había totales. Ahora sale de un pedido
  propio (`kanban-bundle`) con la cantidad y la suma (o el promedio) de un campo
  por columna, carril y celda calculados en el servidor sobre todo lo filtrado,
  y el total del embudo. Además: carriles por un segundo campo (arrastrar entre
  carriles cambia los dos), límite por columna que avisa, reglas al mover («al
  pasar a Perdido pedir el motivo»), tarjetas con campos/portada/tamaño,
  columnas plegables y ocultables, «Mostrar más» por celda y «Mover a…» en el
  teléfono. Sin migración (todo en la vista). Fuera: orden manual dentro de una
  columna, columnas por multi_select o fecha, montos abreviados («2,1 M»).
- **2026-10-23 · v0.1.296** — **Papelera** (opción A2 del estudio, primera
  entrega de las fases 1 y 2 que el usuario aprobó «de una»; ADR-S52). Todo
  borrado de registros, listas, campos, vistas, automatizaciones y tableros va
  a la papelera 30 días (`TRASH_RETENTION_DAYS`) y vuelve tal cual: aviso
  «Deshacer» tras cada borrado, Ajustes → Papelera y «Registros borrados» en
  Personalizar vista; purga diaria a las 04:17 UTC. Migración 0079 (columnas
  `deleted_at`/`deleted_by`, índices parciales, policy RLS con `app.trash`):
  sin reescritura de datos, pero el índice de `records` se construye en la
  migración (bloquea escrituras mientras pasa una vez por la tabla).
  **Al desplegar**: los registros ya borrados de forma lógica aparecen en la
  papelera («Lo borró —») y los de más de 30 días se purgan en la primera
  corrida diaria (antes quedaban guardados para siempre). **Cambio de
  comportamiento**: una lista sincronizada con una tienda ya no se puede borrar
  sin dejar de sincronizarla (409 `store_managed`). Pendiente: retención por
  plan; restaurar una lista no chequea el máximo de automatizaciones del plan;
  comentarios, formularios, plantillas de documento, carpetas y conexiones
  siguen borrándose para siempre; restaurar desde el asistente/MCP. Regla: una
  lectura por la conexión base (`@Inject(DRIZZLE)`) no pasa por la RLS y debe
  filtrar `deleted_at IS NULL`; lo que necesita ver lo borrado usa
  `enterTrashMode`/`inTrashMode` (`trash/trash-ops.ts`).
- **2026-10-22 · v0.1.295** — **Selección visible con el menú + «Editar con
  un click» por vista** (pedidos del usuario con capturas: "déjalo
  configurable" y "al dar click derecho se pierde la selección"). El menú se
  lleva el foco y la tabla dejaba de pintar el rango; ahora se sostiene
  mientras el menú está abierto (rango, celda activa y barra con la suma). Y en
  Personalizar → Mostrar, «Editar con un click» devuelve, en esa vista, el
  click que edita de antes; apagado (default) sigue el modelo de hoja de
  cálculo. Para elegir sin editar en ese modo: Mayús + clic, arrastrar o click
  derecho.
- **2026-10-22 · v0.1.294** — **La tabla como hoja de cálculo, rehecha**
  (ADR-S51; reporte del usuario: copiar y pegar "no se entiende", no había
  menú que dijera que se puede copiar o cortar, y en algunos campos daba error
  sin validación). Causa: desde v0.1.74 un click abría el editor, así que
  Ctrl+C/V caían adentro del input. **Cambio de modelo**: un click ELIGE la
  celda; se edita con un segundo click, doble click, Enter/F2 o escribiendo
  (como Excel, Sheets y ClickUp). Menú de click derecho con Cortar/Copiar/
  Pegar/Borrar/Rellenar/Deshacer y sus atajos; cortar con borde punteado;
  copiar legible (etiquetas, fechas y números de la empresa, nombres); pegar
  se revisa antes de escribir (qué no entra y por qué, crear opciones que
  faltan, crear registros con las filas sobrantes — Ctrl+Z los borra);
  rellenar continúa series; números en el formato de la empresa con aviso en
  la celda si no son válidos; barra con suma y promedio de lo elegido; atajos
  en la ayuda «?». **«Sin repetidos» nunca se validaba en el servidor**: ahora
  sí (alta, edición e import). De paso: la columna fija dejaba ver lo de abajo
  en la fila con el mouse encima (en celular, siempre), y un `?view=` a una
  vista creada hace un momento se descartaba. **Para el usuario**: si prefiere que un
  click vuelva a editar directo, se puede hacer configurable por vista.
- **2026-10-22 · v0.1.293** — **Un superadmin puede volver a tener empresa**
  (reporte del usuario: tiene 2 superadmins, le borró la empresa a uno para
  sumarlo a otra y ya no podía ni crearle una ni invitarlo). El correo de un
  superadmin estaba reservado en todos los caminos, y sin empresa la app no
  abre —tampoco la consola de Plataforma, que vive adentro—, así que quedaba
  afuera de todo. Ahora la consola lo suma a una empresa o le crea una, y la
  pantalla «sin empresa» de un superadmin le deja crearse una o sumarse a una
  existente. Siguen bloqueados el registro público y las invitaciones de los
  admins de las empresas. **Para el usuario**: tras actualizar, el superadmin
  afectado entra con su contraseña y elige ahí mismo; o el otro superadmin lo
  suma desde Plataforma → Usuarios → Editar → «Agregar a una empresa».
- **2026-10-22 · v0.1.292** — **Tableros hacia afuera + análisis** (ADR-S50),
  sexta y última entrega del «hazlo todo». Barras apiladas («Desglosar por» en
  barras, área y línea; al 100 % o lado a lado, con «Otros») y tabla dinámica
  (filas × columnas, totales, mapa de calor); descargar un widget como PNG o
  CSV; enlace público de sólo lectura (vencimiento, período opcional, dominios
  para insertar) calculado con el acceso actual de quien publicó; envío
  programado por correo (diario/semanal/mensual en la zona de la empresa, hasta
  25 destinatarios, PDF opcional, cuota del plan, Problema si falla). Botón
  «Compartir» en el tablero. Migración 0078. De paso: los textos de los gráficos
  en los PDF usan la fuente embebida; y el CI destapó que restaurar una copia
  fallaba con un `pg_restore` más nuevo que el Postgres 16 (`transaction_timeout`)
  — ahora se restaura como SQL en ese caso. La entrega se cortó por el límite semanal
  de uso y se retomó al día siguiente. **Con esto el «hazlo todo» queda
  completo.** Queda afuera: asistente/MCP para publicar o programar, y baja
  automática del destinatario externo.
- **2026-10-21 · v0.1.291** — **Ficha del registro** (ADR-S49), quinta entrega
  del «hazlo todo». Historial de un campo con «Restaurar este valor»;
  reacciones y respuestas en los comentarios (la respuesta hereda la
  visibilidad del comentario raíz, aviso «respondió»); visor de adjuntos a
  pantalla completa (imagen, PDF, video, audio, texto) servido por el API para
  no abrir la CSP; registro de tiempo con cronómetro (uno por persona), cargas a
  mano, chip en la barra superior y el campo derivado «Tiempo registrado» que
  filtra, ordena y suma. Migración 0077 (era la 0075 en la rama del trabajo). De
  paso: la tarjeta de acceso al portal ya no se muestra (ni falla con 403) a
  quien no tiene `manage_lists`. Queda: tableros (última entrega del plan).
- **2026-10-21 · v0.1.290** — **Cotización y factura con IVA, ítems editables
  en la ficha y documentos congelados** (addendum ADR-S35), cuarta entrega del
  «hazlo todo» y los tres pendientes de PDF que el usuario dejó a mi criterio.
  Plantillas «Cotización» y «Factura (no electrónica)» con columnas calculadas
  declarativas (descuento por línea y global, base, IVA o «no responsable»,
  «Son: … PESOS»); «Tabla editable» de los ítems vinculados en las dos fichas
  con totales del servidor; «Congelar al emitir» (migración 0076, era la 0079
  en la rama del trabajo): el PDF de la primera emisión queda guardado y es el
  que se entrega siempre; «Anular y emitir de nuevo» para admin. De paso: la
  prueba de correo de una automatización emitía números reales. Sigue sin ser
  factura electrónica DIAN.
- **2026-10-21 · v0.1.289** — **Portal y formularios** (ADR-S48), tercera
  entrega del «hazlo todo». Formularios por páginas con validación por paso;
  captcha (Turnstile/hCaptcha/reCAPTCHA v2) con llaves de la plataforma o de la
  empresa (Ajustes → Portal y formularios, sección nueva); confirmación del
  correo con un clic (la respuesta espera 48 h y recién al confirmar se crea el
  registro) y copia de las respuestas; entrar al portal con contraseña POR
  EMPRESA (no es la de la cuenta, enlace de entrada `?empresa=`); bloque «Pagos»
  del portal con «Pagar mi saldo» por el monto que lee el servidor. Migración
  0075 (era 0077 en la rama del trabajo). Pendiente del lado del usuario: cargar
  las llaves de captcha (guía `docs/runbook-captcha.md`) cuando quiera usarlo.
- **2026-10-21 · v0.1.288** — **Automatizaciones con pasos de verdad**
  (ADR-S47), segunda entrega del «hazlo todo». «Esperar» minutos/horas/días o
  hasta una fecha del registro, durable en Postgres (migración 0074) con un
  reloj por minuto; «Repetir por cada registro vinculado» con `{{item.…}}`;
  respuestas de webhook usables en los pasos siguientes
  (`{{webhook.body.…}}`, `{{respuestas.<nombre>…}}`); «Probar» paso a paso con
  el mismo motor en simulación; horarios «para cada registro que cumpla…»;
  duplicar; e historial de versiones con restaurar. Decisión: pausar cancela
  las esperas y no se retoman al reactivar (el editor lo avisa). La migración
  del agente era la 0076 y se renumeró a 0074 al integrar (el migrador de
  drizzle salta una migración con `when` menor a la última aplicada). Queda: el
  resto de las entregas del plan (ver §10).
- **2026-10-21 · v0.1.287** — **La tabla como hoja de cálculo** (ADR-S46),
  primera entrega del «hazlo todo» del usuario sobre las carencias de la
  auditoría II. Rango de celdas (Mayús+clic, Mayús+flechas, arrastrar, Ctrl+A),
  copiar en texto legible y pegar bloques de Excel/Sheets con la conversión del
  import (ahora en shared), rellenar hacia abajo (Ctrl+D y el asa), Supr,
  deshacer/rehacer de 50 pasos que no pisa cambios ajenos (`expect` → 409),
  columnas fijas, colores condicionales por fila o celda y agrupar por dos
  campos. Endpoint nuevo `PATCH /lists/:l/records/batch` (cada fila por
  `RecordsService.update`). El motor de agregados gana el agrupado en dos
  niveles como capacidad general (también para tableros). Sin migración. Un
  clic sigue abriendo el editor de la celda. Además se decidió que las copias
  en Drive siguen con el cliente de código de dispositivo (addendum ADR-S43).
  Queda: el resto de las entregas del plan (ver §10).
- **2026-10-21 · v0.1.286** — **Auditoría integral II** (ADR-S45). Pedido
  del usuario: auditar a fondo toda la app porque seguían apareciendo errores.
  Ocho relevamientos en paralelo reprodujeron decenas de fallas reales; siete
  equipos de corrección las arreglaron en copias aisladas y se integraron en la
  rama. Lo más grave: el **portal** mostraba al cliente comentarios internos y
  campos ocultos (ahora comentarios internos/visibles para el cliente y el
  portal sólo recibe lo que el diseño muestra); **ediciones simultáneas** se
  pisaban (toda escritura bloquea la fila); «Actualizar un campo» guardaba
  valores sin validar y un solo valor basura tumbaba la lista con 500 (valida,
  escribe sólo lo que cambia, casts tolerantes); las automatizaciones **por
  vencimiento** se disparaban por fechas de hace meses; un webhook con error
  quedaba como éxito; no se podía **adjuntar archivos** desde la ficha; no había
  forma de **cambiar de empresa**; los tableros no se refrescaban y fallaban en
  solo-lectura. Además: búsqueda global de registros (Ctrl+K), registro en la
  URL, ficha con un solo pedido, subtareas y anterior/siguiente en la ficha,
  filtros de tablero (incluido «Yo»), filtro por relaciones, teclado en la
  tabla, vista agrupada ~5× más rápida, el cliente crea registros desde el
  portal, formularios blindados contra abuso de subidas. En la verificación
  final apareció y se corrigió una falla que tumbaba el proceso si Postgres
  cortaba una conexión dentro de una transacción. Verificado: 1212 pruebas del
  servidor, 352 del front, 202 de shared, y un segundo recorrido en el navegador
  (claro, oscuro, celular) con 0 errores de consola, 0 pedidos fallidos y 0
  desbordes. Migración 0073 (visibilidad de comentarios y subidas de
  formularios). Variables nuevas opcionales: `DB_STATEMENT_TIMEOUT_MS`,
  `DB_IDLE_IN_TX_TIMEOUT_MS`, `DB_JIT`, `REDIS_COMMAND_TIMEOUT_MS`. Conductas que
  cambian a propósito: tableros cuentan el primer nivel, automatizaciones
  incompletas o por encima del plan nacen pausadas, las de vencimiento no
  disparan por fechas anteriores a su alta. Queda: la lista de carencias
  propuestas en §10.
- **2026-10-21 · v0.1.285** — **Problemas: lo que corre solo y falla, a la
  vista** (ADR-S44). Reporte de los clientes: no se avisaba cuando algo fallaba
  (conectores, APIs, correos de automatizaciones). Confirmado con un
  relevamiento: ninguna falla en segundo plano avisaba a nadie. Ahora cada falla
  abre un problema (uno por cosa que falla, las repeticiones se suman), avisa
  en la campana y por correo (por el correo de la plataforma) a los admins y a
  quien lo creó, muestra «N problemas» en la barra superior y vive en Ajustes →
  Problemas con «Ir a arreglarlo»; se cierra solo al volver a funcionar. Cubre
  automatizaciones, correo de la empresa, conectores (OAuth vencido, clave
  ilegible), sincronizaciones SQL y de tienda, campos con IA, formularios,
  recurrencias y avisos de pago. Además: cada acción de una automatización en
  su savepoint (un error de la base ya no borra la corrida) y tope de 3
  reintentos por vencimiento. Verificado: 12 tests nuevos + E2E 26/26.
- **2026-10-18 · v0.1.284** — Tercera y última entrega de ADR-S43 (F12
  completa): **mover una empresa entre servidores por Google Drive**. En
  Plataforma → Migrar empresas, «Subir a Drive» sube el archivo de la empresa
  cifrado (contraseña de recuperación de ese servidor) a «Empresas
  exportadas». En el otro servidor, conectado al mismo Drive, aparece en «En
  Google Drive»: «Traer a este servidor» pide la contraseña del origen (se
  verifica antes de bajar) y lo deja listo para «Importar aquí». Verificado:
  4 tests con dos servidores y un Google falso + E2E navegador 11/11.
- **2026-10-18 · v0.1.283** — Segunda entrega de ADR-S43: **servidor nuevo
  en un comando**. `install.sh` se publica en cada release y se corre con
  `curl -fsSL https://github.com/augusto97/imagina-crm-cloud/releases/latest/download/install.sh | sudo bash`.
  Pregunta dominio, correo de operador y servidor web (Caddy automático o
  ServerAvatar, que sólo imprime qué pegar). Instala Docker, Node, Postgres/
  Redis, la app, el servicio y un `.env` con secretos nuevos, y muestra un
  código. En `https://<dominio>/recuperar`: código → «Restaurar una copia de
  Google Drive» (cliente del kit, conectar, elegir copia, contraseña, avance
  por pasos) o «Empezar de cero». Sin dominio: `sudo imagina-restore` por
  consola. **Dos bugs atrapados en el camino**: (1) el modo recuperación
  pensado como "base sin usuarios" no se activaba NUNCA, porque el API crea al
  arrancar la cuenta del superadmin (SEC-04): ahora es "sin empresas"; (2) el
  stack de ServerAvatar trae su propio Redis en el 6379 y el del instalador
  habría chocado: el compose acepta `POSTGRES_PORT`/`REDIS_PORT`, el
  instalador elige libres y la restauración conserva los puertos de este
  servidor. Verificado: 8 tests nuevos, E2E navegador 19/19, la CLI contra el
  Google falso y el instalador completo en un contenedor Debian limpio con
  Docker/systemd/GitHub simulados. Falta probarlo en un VPS real (lo hace el
  usuario) y la v0.1.284 (mover una empresa por el Drive).
- **2026-10-18 · v0.1.282** — Pedido del usuario: «como ya tenemos Google
  Drive, quiero integrar a nivel servidor los backups, migraciones y
  restauraciones: en un VPS limpio correr unos comandos, vincular el Drive,
  que detecte las copias y yo sólo elija y restaure». Se propuso un plan en
  tres entregas (ADR-S43) y el usuario eligió «Las tres» y, para el servidor
  web del instalador, «Los dos» (Caddy o ServerAvatar). Primera entrega:
  **copia del servidor en Google Drive**. Cada copia (manual o automática) se
  sube CIFRADA con una contraseña de recuperación (GPG AES-256, formato
  abierto) a `Imagina Base · Copias del servidor / <servidor>`, conservando
  las N más nuevas. Conexión por código de dispositivo (google.com/device, sin
  dominio ni HTTPS: sirve en un servidor recién instalado), permiso
  `drive.file`, subida reanudable por partes de 8 MiB alimentada por el cifrado
  en curso, verificador scrypt en las propiedades de cada archivo, aviso por
  correo a los superadmins si una subida falla (uno cada 12 h), botón para
  subir una copia que ya estaba en el servidor, listado de las copias del Drive
  (de todos los servidores) y **kit de recuperación** (cliente de Google,
  carpeta y pasos; nunca la contraseña). `snapshot-restore.sh` acepta el
  `.tar.gpg` (pide la contraseña o la lee de `SNAPSHOT_PASSPHRASE_FILE`). La
  config viaja en el snapshot: el servidor restaurado sigue subiendo solo.
  Verificado: 12 tests nuevos con un Google falso (conexión respetando el
  intervalo, subida con una parte caída que se retoma, el archivo bajado y
  descifrado es idéntico, retención sin tocar otro servidor, autorización
  revocada → fallo + un solo correo, kit sin contraseña) + E2E navegador 19/19.
  Siguen v0.1.283 (instalador + asistente) y v0.1.284 (mover una empresa).
- **2026-10-16 · v0.1.281** — Pregunta del usuario: «¿el MCP también puede
  crear los correos y PDF en el nuevo editor con sus bloques y hacer buenos
  diseños?» → no podía (sólo correos de texto/HTML y usar plantillas de PDF ya
  existentes) → «sí, hazlos que puedan usar el editor visual en el MCP». Ahora
  el asistente ✨ y el MCP diseñan: `send_email` acepta `design` (el modelo de
  bloques del editor de correos) y hay `propose_create/update/delete_document_
  template` + `get_document_template` para las plantillas de PDF. El modelo
  escribe los textos en formato sencillo (`**negrita**`, `- viñeta`) que se
  convierte al árbol del editor (`markdown-lite.ts` en shared, ida y vuelta),
  la tabla de ítems dice `from` = slug de la lista vinculada, y todo se valida
  contra la lista real (slugs, variables, columnas, totales). Acento por
  defecto = color de la marca; descripciones de las herramientas con el
  vocabulario completo + una guía de buen diseño; regla 16 del prompt. La
  propuesta del PDF deja un enlace que abre la plantilla en el editor
  (`?doc=`). Verificado: 6 tests nuevos + suites del asistente/MCP en verde y
  E2E por el MCP REAL (HTTP + token) 12/12: el correo y la cuenta de cobro que
  armó el MCP se abren y se ven en los editores visuales (PDF con la tabla de
  la lista vinculada, total y «dos millones… pesos»).
- **2026-10-16 · v0.1.280** — Reporte del usuario: el selector de fecha se
  abría y se cerraba solo al primer click (en los registros). Regresión de
  v0.1.259 (montar el popover recién al primer click desmontaba el botón con
  el foco; dentro de un diálogo el foco saltaba al diálogo y el popover se
  cerraba). Arreglado en fechas y en selectores de opciones. Lección: cuando
  un componente se "arma" reemplazando su disparador, devolverle el foco en el
  mismo commit — si no, cualquier Radix con FocusScope alrededor lo pierde.

- **2026-10-09 · v0.1.279** — Pedido del usuario: "la app tiene todo un
  acento argentino; nunca escribas con acento argentino, escribe todo en
  español neutro, a lo mucho tutea". Toda la interfaz, los errores, los
  correos, las páginas públicas, las plantillas y el asistente pasaron a
  tuteo neutro (ADR-S42). La regla queda fija en §1 «Cómo responderle» y en
  CLAUDE.md §6: también las respuestas en el chat van en tuteo neutro.
  Después (sin release propio, viaja en el próximo): a pedido del usuario se
  pasaron también a español neutro las guías de `docs/`, los comentarios de
  `deploy/` y los mensajes de los scripts de operación (`scripts/`).

- **2026-10-09 · v0.1.278** — Reporte del usuario: «Actualizar» falló con
  «No space left on device». El actualizador ahora mira el espacio antes,
  limpia lo que sobra (y lo que deja un deploy cortado), guarda 3 versiones y
  5 copias previas, y Plataforma → Diagnóstico muestra el disco con «Liberar
  espacio». El WAL de Postgres se poda solo tras recrear su contenedor una
  vez (runbook-disk). Para esta vez, comandos a mano en la consola. El
  mismo release suma los INODOS (el servidor tenía 26 GB libres: lo que se
  acabó es la cantidad de archivos) al chequeo previo, al mensaje de error y
  a la tarjeta Disco (runbook-disk §5). Y la causa de fondo: el servidor
  tenía 173 versiones porque systemd mataba a `finalize.sh` (y su poda) al
  reiniciar el API; ahora la versión nueva poda al arrancar (runbook §6).
- **2026-10-09 · v0.1.277** — Campos con IA (ADR-S41), la tercera de las
  ideas elegidas: resumir, clasificar, extraer, traducir o instrucciones
  propias a partir de otros campos (también PDF e imágenes), recalculados
  solos al cambiar sus fuentes, con la clave y la cuota de ADR-S21. Con esto
  quedan hechas las tres ideas pedidas; WhatsApp de ida y vuelta sigue para
  después por decisión del usuario.
- **2026-10-09 · v0.1.276** — «Mi trabajo» + bandeja de avisos (ADR-S40),
  la segunda de las tres ideas elegidas. La campana pasa a ser la bandeja
  (menciones, asignaciones, comentarios y cambios en lo que se sigue,
  recordatorios) con "sin leer" en el servidor y realtime por persona;
  «Seguir» y «Recordarme» en la ficha; página «Mi trabajo» con lo asignado en
  todas las listas agrupado por vencimiento; Ajustes → Avisos con qué llega
  por correo y el resumen diario (apagado por defecto: decisión para no
  mandar correos nuevos a todos al actualizar ni gastar la cuota de la
  empresa). Sigue v0.1.277: campos con IA.
- **2026-10-09 · v0.1.275** — Formularios públicos que crean registros
  (ADR-S39), la primera de las tres ideas que eligió el usuario. Ajustes de
  la lista → Formularios: constructor a pantalla completa con la página real
  como vista previa, preguntas condicionales, prefill por la dirección,
  cierre por fecha/cupo, enlace e inserción por iframe (página servida por el
  API con su propia CSP), anti-abuso sin captcha (trampa, sello de tiempo,
  límites por IP y formulario) y disparador «Cuando se envía un formulario».
  Encontrado en el E2E: un número escrito «1.500.000» con el formato
  coma-punto daba "Escribí un número" → el lector del formulario quedó
  tolerante (varios separadores iguales = miles). Decisión del usuario:
  WhatsApp de ida y vuelta queda para después. Sigue v0.1.276 «Mi trabajo».
- **2026-10-09 · v0.1.274** — El usuario aprobó el release de dependencias
  que quedó pendiente ("sí, hacé el release de dependencias"). `pnpm audit
  --prod` daba 4 avisos (2 high): (a) `@modelcontextprotocol/sdk` 1.30 → 1.31
  (el aviso es del cliente OAuth del SDK; usamos el servidor, pero se sube
  igual) — tests del MCP y OAuth 48/48 y prueba en vivo por HTTP;
  (b) `tailwindcss-animate` estaba en `dependencies` del front siendo un
  plugin de COMPILACIÓN → pasó a `devDependencies` y con eso `braces` y
  `postcss-selector-parser` dejaron de figurar en producción (el CSS sigue
  trayendo las animaciones); (c) `sprintf-js` (vía mssql→tedious) no tiene
  versión arreglada y tedious lo llama sólo con formatos fijos → excepción
  explícita en `pnpm.auditConfig.ignoreGhsas` (ADR-S38: excepciones sólo sin
  parche y no explotables, revisadas en cada release de dependencias).
  `pnpm audit --prod` sale en 0. De paso, los dos pins propios de
  `brace-expansion` (v0.1.114) habían quedado vulnerables (sólo ESLint/
  Testcontainers): 1.1.20 y 2.1.6.
- **2026-10-09 · v0.1.273** — Feedback del usuario sobre v0.1.272: "algunos
  ajustes quedaron dobles, como los de tipografía; la experiencia de ese editor
  es confusa y el visor de jerarquía está debajo de los bloques". Hecho (correo
  y PDF, que comparten el patrón): el panel del bloque se parte en
  **Contenido** (lo que dice) y **Estilo** (cómo se ve), recordando la pestaña
  al cambiar de bloque; cada ajuste vive en UN lugar — el tamaño rápido
  (Grande/Mediano/Chico) y el exacto en la misma fila (elegir el atajo borra el
  exacto), el color del texto y la alineación dentro de «Texto», el fondo y si
  es banda o recuadro juntos en «Fondo», el espacio rápido y los márgenes
  exactos juntos en «Espaciado», y el botón/la imagen con su propio borde (sin
  un segundo «Borde» del bloque). El árbol pasó a su propia pestaña
  **Estructura** (con contador); un bloque dentro de columnas muestra el
  camino para volver a ellas; separador y espacio no muestran pestañas; un
  único control de color (con colores rápidos) en todos lados; «Estilo
  general» en secciones plegables. Arreglos del entorno encontrados al
  reconstruirlo: `.env.example` traía `MAIL_FROM` sin comillas (el script de
  desarrollo no arrancaba el API) y `scripts/dev/create-superadmin.sh` usaba
  el alta pública, que rechaza emails de superadmin (SEC-04) → ahora crea el
  usuario directo en la base. Trampa del sandbox: Docker Hub responde 429; las
  imágenes salen de `mirror.gcr.io/library/…` y se re-etiquetan.
- **2026-10-08 · v0.1.272** — Pedido del usuario con captura del editor de
  correos: "le faltan muchas opciones: tipografía con campos numéricos
  (tamaño, margin y padding), borde, grosor de la letra, varias tipografías, a
  los botones radio y sombra… revisá qué campos debería tener cada bloque, que
  sean compatibles con los correos y con el PDF, y qué más le podés poner".
  Hecho: capa de estilo común a los dos editores (ADR-S37) con números
  tipeables; forma del botón, marco de la imagen, columnas con proporción y
  recuadro por columna, separador con tipo/largo, «Datos del registro» con
  colores; estilo general con fuente de títulos, tamaño base, interlineado y
  hoja con borde/sombra; 19 tipografías (8 del sistema + 11 de Google Fonts)
  incluidas en el repo para que el PDF las embeba y la vista previa las
  muestre sin tocar la CSP. Lo que el PDF no dibuja (esquinas, sombras) no se
  ofrece ahí, y lo que Outlook/Gmail muestran distinto lleva su aviso. Sumado
  por iniciativa: copiar/pegar el diseño entre bloques. Trampa de dev: el API
  de desarrollo corre `dist/` — tras tocar el render del PDF hay que hacer
  `npm run build` en `apps/api` antes de `scripts/dev/restart.sh` (si no, sale
  con Roboto).
- **2026-10-08 · v0.1.271** — Reporte del usuario con captura: el menú de
  tipos de acción del lienzo se abría hacia arriba y su parte superior quedaba
  fuera de la pantalla. Causa: un `max-h-[70vh]` propio que pisaba el tope de
  «espacio disponible» del menú compartido; ahora es el menor de los dos (y lo
  mismo en columnas, agrupar y «+ Bloque» de la ficha). E2E 9/9 en tres
  tamaños; el código anterior daba 3/9.
  En el mismo release, aclaración del usuario sobre v0.1.270: "del modo
  oscuro no me refería al correo sino a la interfaz de la app" — el sol/luna
  de la cabecera del editor oscurecía la vista previa del correo. Ahora es el
  botón claro/oscuro de la APP (`components/ThemeToggle.tsx`, el mismo de la
  barra superior) y está en los tres editores a pantalla completa (correos,
  PDF, ficha/portal), que tapan la barra. La simulación del correo oscuro quedó
  en Estilo general → Modo oscuro. E2E 18/18.
- **2026-10-08 · v0.1.270** — Pedido del usuario: "el editor de correos no
  es drag and drop, la vista responsive no funciona y no hay cómo ver modo
  oscuro; hacele una revisión completa". (1) **Arrastrar y soltar** de verdad:
  del panel a la vista previa (línea que marca dónde cae), reordenar en la
  vista previa y en el esquema, meter/sacar bloques de las columnas (las
  columnas sólo aceptan bloques simples; "Datos del registro" cae al primer
  nivel). (2) **Vista de celular rota**: no era el editor sino el correo — la
  imagen fijaba su tabla a 600 px y el correo REAL quedaba más ancho que el
  teléfono; ahora es fluida (afecta a todos los correos enviados, para bien), el
  marco es de 375 px reales y los títulos se achican en el teléfono. (3) **Modo
  oscuro**: botón sol/luna en el editor (simula Gmail/Outlook si no hay colores
  propios) + «Modo oscuro» en Estilo general con colores propios que respetan
  Apple Mail y Outlook. (4) Revisión: barra flotante del bloque elegido, atajos
  (Supr, Ctrl+D, Alt+↑↓, Esc) que ahora también andan con el foco DENTRO de la
  vista previa (antes Ctrl+Z dejaba de andar después de tocar un bloque),
  enlace en un popover en vez de `prompt()`, esquema con resumen de cada
  bloque y columnas, subir/bajar deshabilitados en los bordes. Tests: 17 front
  + 4 shared nuevos, E2E 23/23.
- **2026-10-08 · v0.1.269** — Segunda mitad de "S3 primero y después
  Drive": integración Google Drive (permiso `drive.file`, no sensible) como
  almacenamiento de la empresa — carpeta «Imagina Base» con los nombres reales,
  fuera del plan, descarga por el servidor (Drive no tiene enlaces
  prefirmados). Elegir cualquier almacenamiento ahora prueba subir/leer/borrar
  antes de aceptarlo; un Drive con archivos no se re-autoriza con otra cuenta.
  Guía de Google y política de privacidad actualizadas. **Para el operador**:
  habilitar la Drive API y sumar `drive.file` en la pantalla de consentimiento.
  5 tests nuevos + E2E 12/12 contra un Drive falso.
- **2026-10-08 · v0.1.268** — Pregunta del usuario: "que estos PDF no gasten
  espacio en el servidor… Google Drive o S3, y ahí no cuenten para el plan" →
  propuesta en 4 piezas → "Hacé las dos juntas, S3 primero y después Drive".
  Hecho (ADR-S36): (1) `{{pdf.link}}` y «Copiar enlace (30 días)» arman el PDF
  al abrirlo, sin archivo; (2) integración «Almacenamiento S3» (AWS/B2/R2/
  Wasabi/DO/MinIO) + Ajustes → Almacenamiento: lo que se sube va al bucket de
  la empresa, no cuenta para el plan, se baja directo del bucket (302 a un
  enlace prefirmado) y se puede mudar por tandas en los dos sentidos.
  Migración 0069 (`attachments.storage_connection_id`). Env nuevo
  `STORAGE_ALLOW_PRIVATE_HOSTS` (opcional). Nada en silencio: bucket caído →
  la subida falla con el motivo; la conexión con archivos no se borra. E2E
  24/24 contra moto. Queda: Google Drive (v0.1.269).
- **2026-10-08 · v0.1.267** — "Continúa con lo que falta" → fase 2 de los
  PDF (ADR-S35): (1) **consecutivo por plantilla** — prefijo/dígitos/desde,
  un número por registro emitido al generar de verdad (ficha, automatización o
  portal) con bloqueo de la plantilla, reusado al regenerar, la vista previa
  no lo consume y un rollback lo libera; opcionalmente guardado en un campo de
  texto (el mismo PDF ya lo muestra y una acción posterior no lo pisa).
  `{{documento.numero}}` en el documento y `{{pdf.numero}}` en la
  automatización; la cuenta de cobro de la galería lo trae encendido salvo que
  la lista ya tenga su propio campo de número. (2) **Bloque QR** con
  variables. (3) **«Tus documentos» en el portal del cliente** para las
  plantillas marcadas «Disponible en el portal» — el cliente sólo elige la
  plantilla, el registro es siempre el suyo. Insignias «Próximo CC-0100» y
  «Portal» en el panel de plantillas. Migración 0068 (`document_numbers` +
  `next_number`/`portal_visible`), viaja en la migración de empresa. **Bug
  atrapado en el E2E**: con el número guardado en un campo que el documento
  también muestra, el PRIMER PDF salía sin número (el registro se leía antes de
  emitirlo); arreglado y con test. 5 tests de integración nuevos (12 en el spec
  de documentos) + 1 del front; E2E navegador 18/18 (editor, ficha, portal,
  404 de plantilla no publicada, 401 sin sesión, celular).
- **2026-10-08 · v0.1.266** — Pedido del usuario: "una opción en
  automatizaciones para crear un PDF y enviarlo adjunto… con editor y
  plantillas" → recomendación aceptada ("Dale, arrancá con la fase 1, primero
  cuenta de cobro"). Hecho (ADR-S35): plantillas de documento por lista con
  editor visual y el PDF REAL de vista previa; arranques «Cuenta de cobro» y
  «con detalle» (ítems de una lista vinculada, total en letras); botón
  «Generar PDF» en la ficha (descargar o guardar en un campo Archivo);
  acción «Generar un PDF» (`{{pdf.link}}`) y «Adjuntar PDF» en «Enviar email».
  Render con pdfmake en el proceso (nada de Chromium): ~30 KB y <0,5 s por
  documento; el disco sólo se usa si se elige guardar. Decisiones: no es
  factura electrónica DIAN (lo dice la plantilla); variables legibles por
  defecto con `|value` para el crudo. Queda: probar el PDF adjunto real en
  Gmail/Outlook desde el servidor y decidir la fase 2.
- **2026-10-08 · v0.1.265** — Pedido del usuario: "en la acción enviar email
  quiero un editor de correos, el actual es un campo de texto muy básico;
  diseños más elaborados y editables, totalmente compatibles con Gmail y
  Outlook; y no vi dónde incluir la firma". Hecho (ADR-S34): contenido en tres
  formatos (Diseño visual / Texto / HTML); editor a pantalla completa por
  bloques con vista previa real, datos de un registro, plantillas, celular;
  HTML de tablas + estilos inline + condicionales de Outlook + texto plano; la
  firma es una casilla visible de la acción («Firma de» una persona del
  equipo) y se edita en visual en Ajustes; «Enviarme una prueba» a la propia
  casilla. Bug de paso: dos versiones de prosemirror-model en el lockfile
  (override). Queda: probar el correo real en Gmail y Outlook desde el
  servidor (en el sandbox el correo sale por el transporte de log).
- **2026-10-07 · v0.1.264** — Feedback del usuario con captura: la vista
  previa de Formato regional mostraba un ejemplo fijo (31/12/2026 · 2:30 p. m.)
  y confundía, parecía la hora actual. Ahora muestra la fecha y la hora REALES
  de la zona elegida, rotuladas. Y «arreglá también eso»: el filtro de los
  rollups ya usa la zona de la empresa (era el pendiente de v0.1.263).
- **2026-10-07 · v0.1.263** — Reporte del usuario: un cliente en Colombia
  programó una automatización para las 8 am y salió a las 3 am. Causa: no había
  zona horaria por empresa y los horarios creados sin zona (asistente, MCP,
  API, plantillas) corrían en UTC. Decisión aprobada por el usuario ("Sí,
  hazlo así"): zona por empresa en Ajustes → Formato regional, propuesta sola
  desde el navegador del admin; se usa como respaldo en todo lo que no tenga
  zona (automatizaciones, vencimientos, recurrencias, «hoy» de filtros y
  tableros, asistente); el editor muestra la zona real y avisa si corre en UTC;
  los horarios existentes sin zona siguen a la de la empresa sin migrar nada.
  ADR-S33.
- **2026-10-07 · v0.1.262** — Reporte del usuario: en celular, al DESLIZAR la
  tira de pestañas de vistas se abría el menú de alguna pestaña sin haberla
  mantenido presionada. Causa: el «···» de Radix abre en `pointerdown`, que en
  táctil es el inicio de cualquier gesto (y la pestaña `draggable` encima
  peleaba con el scroll). Arreglado para TODOS los menús «···» de la app (en
  táctil abren con el tap, que no existe si el gesto fue scroll), el
  mantener-presionado de la pestaña exige dedo quieto 450 ms, y en táctil las
  pestañas no se arrastran: se reordenan con «Mover a la izquierda/derecha»
  del menú. Mouse y escritorio sin cambios.
- **2026-10-07 · v0.1.261** — Pedido del usuario con capturas de ClickUp: el
  «+» de columna era una columna casi vacía que desperdiciaba espacio → ahora
  flota sobre la cabecera con degradado, y el área de trabajo ya no tiene ancho
  máximo (la tabla usa toda la ventana).
- **2026-10-07 · v0.1.260** — Pedido del usuario con captura de ClickUp: el
  menú de las vistas tiene muchas más opciones allá. Ahora: favorito (aparece
  en Favoritos y abre la lista en esa vista), copiar vínculo (`?view=` en la
  URL — antes el enlace abría la vista por defecto), personalizar, color e
  ícono, vista privada, proteger vista, guardar automáticamente, por defecto,
  exportar, duplicar y «Uso compartido y permisos». No se copiaron «Fijar
  vista» ni «Modo de carga rápida» (sin equivalente) ni «Plantillas» (son por
  lista).
- **2026-10-07 · v0.1.259** — Dos reportes del usuario: «las listas y
  agrupaciones cargan mucho más lento» y «las pestañas de vistas no permiten
  cambiar nombre, icono ni reordenarse». La lentitud se MIDIÓ con una réplica
  de su «Anualidades LIC» (2.173 registros, leída por el MCP) contra el build de
  v0.1.255: el servidor contesta en 20-60 ms y todo el costo era del navegador
  (v0.1.255 ya era lenta; la agrupada de v0.1.256 sumó). Arreglado: ventana de
  filas desde el primer render y sin medir fila por fila, popovers de celda que
  se montan al primer click y una mutación por tabla → «Todos» 1,1 s → 0,35 s y
  agrupada 1,2 s → 0,66 s en escritorio (con CPU de celular 4,7 → 1,9 s y 4,6 →
  3,0 s). Pestañas: doble click renombra, click derecho/«···» con «Color e
  ícono», arrastrar para reordenar (migración 0065, conserva el orden que se
  veía). Ojo: la réplica de prueba tiene un panel lateral de ~300 listas que
  infla el layout; en la instancia del usuario (12 listas) debería sentirse
  todavía mejor.
- **2026-10-07 · v0.1.258** — Cuarta y última entrega de los pendientes de la
  auditoría: el registro en celular es pantalla completa con pestañas Detalles /
  Comentarios / Actividad (antes la Actividad apilada le robaba media pantalla y
  Guardar quedaba en el medio); el alta también a pantalla completa y las filas
  de campos con la etiqueta arriba bajo 640 px. Queda sólo el «contexto por
  request» del servidor, de baja prioridad.
- **2026-10-07 · v0.1.257** — Tercera entrega de la auditoría (servidor).
  Midiendo apareció lo importante: los índices por campo («Indexar» y los que
  marcaban las tiendas WooCommerce) hacían que CADA consulta de `records`, de
  todas las empresas, tardara ~70 ms en planificarse (890 índices en dev) sin
  acelerar los filtros. Se le preguntó al usuario y eligió **dejar de crearlos**
  (ADR-S32): migración 0064, flag sin efecto, fuera de la interfaz. Además: tick
  de recurrencias en una consulta y `findById` sin la descripción. El índice
  global del buscador se midió y se descartó (empeoraba 4× los términos comunes).
  Queda la 4.ª entrega: modal del registro y alta en celular.
- **2026-10-06 · v0.1.256** — Segunda entrega de los pendientes de la auditoría:
  rendimiento del front. `shared` desde el fuente (tree-shaking), la app y las
  rutas/diálogos/calendario a pedido → el login baja ~217 KB gz (antes ~630) y
  entrar a una lista ~430. Vista agrupada virtualizada (600 filas → ~150
  dibujadas). Se encontró y arregló un bucle de recargas infinito si un chunk
  falla al arrancar. Nota de desarrollo: el front ya NO necesita recompilar
  `shared` ni borrar `.vite`; el API sí sigue usando su `dist`.
- **2026-10-06 · v0.1.255** — El usuario pidió seguir con los pendientes de la
  auditoría. Plan en cuatro entregas: (1) fallas chicas, (2) rendimiento del
  front (bundle inicial + virtualizar la agrupada), (3) rendimiento del
  servidor, (4) modal del registro en celular. Esta es la (1): el import ya no
  deja opciones colgadas de filas rechazadas (y «actualizar desde archivo» exige
  `manage_fields` para crear opciones), Actividad legible (%, duración,
  calificación, teléfono y nombre de la persona), conversiones de tipo a texto
  con lo que la persona leía, y HTML sin `<main>` ni `<button>` anidados.
- **2026-10-06 · conversación** — El usuario confirmó que la impersonación ya
  funciona (v0.1.254) y **descartó el PSE propio** (ACH Colombia): "ya no lo
  planeo implementar". Se quitó de los hilos abiertos; los pagos por PSE siguen
  disponibles a través de Mercado Pago y Wompi (v0.1.250 / v0.1.251).
- **2026-10-06 · v0.1.254** — Reporte del usuario: "impersonar me cierra la
  sesión y al volver a entrar dice demasiados intentos". Causa (regresión de
  SEC-24, v0.1.225): el guard de la consola chequeaba "¿sesión abierta con
  contraseña?" ANTES de "¿es superadmin?", y la sesión impersonada no lo es →
  `reauth_required` → la app, al sondear si mostrar Plataforma, hacía logout y
  recargaba: la impersonación moría al nacer. Fix: impersonada → 403 (no
  reauth), primero quién es y después cómo entró; la app ni sondea la consola
  mientras se impersona; y **cerrar sesión impersonando devuelve al operador**
  a su sesión (antes lo dejaba afuera). Los "demasiados intentos": el freno por
  cuenta (10 contraseñas mal en 15 min) o el de IP (15 logins/min); el mensaje
  proponía "restablecé tu contraseña" pero el reset NO levantaba el freno —
  ahora sí. Verificado E2E (impersonar → app del agente con banner → logout
  vuelve al operador con la consola).
- **2026-10-06 · (pregunta)** — "¿Cómo hacen admin y agente para ver todo de
  una lista?": admin siempre ve todo; al agente se le abre por lista en
  Ajustes → Permisos → tarjeta Agente → «Colaborar» (o «Control total»), o a
  una persona puntual en Compartir → Con tu equipo → Personas con acceso.
- **2026-10-06 · v0.1.253** — Reporte de un cliente: "un agente crea
  registros y después no los ve; el admin sí". Con la configuración por
  defecto ("Solo lo suyo") funcionaba (verificado por API y en navegador); el
  fallo aparecía con el ajuste fino: (1) **«Los que tiene asignados»** — el
  registro que el agente creaba sin ponerse de responsable desaparecía al
  instante, y sin campo de responsable elegido no veía NADA; (2) **«Ver: nada»
  + «Crear: sí»** — creaba a ciegas. Regla nueva: **quien crea un registro
  siempre lo ve** (assigned = asignados O creados; create con view none →
  own). Además los **archivos** del agente siguen ahora el acceso de cada
  lista (antes sólo veía lo que subió o lo de registros que creó: con
  «Colaborar» veía el registro pero el adjunto daba 404). No se pudo ver la
  config real del cliente (el MCP conectado es el workspace del usuario):
  si el cliente sigue con el problema, pedir captura de Ajustes de la lista →
  Permisos.
- **2026-10-06 · v0.1.252** — Auditoría integral pedida por el usuario
  ("rendimiento, módulos, campos, que todo funcione, velocidad y muy
  importante la estética"). Se corrieron 4 auditorías en paralelo (servidor,
  front, UX con capturas, QA funcional de los 22 tipos de campo) y se
  arreglaron: fecha y hora que NO se guardaba (bloqueante), rate limit en 500,
  resize de columnas, archivos que no se abrían en ningún lado (ahora URL
  firmada), selección sin valor interno, orden por lookup y orden de texto
  (ICU), filtro por relación, nombres de personas en tableros y CSV legible
  (con import de vuelta) + índices/consultas/virtualización + UI (formato
  regional en toda la app, voseo, Inter, tarjetas, tablero, Plataforma,
  celular). Detalle en `CLAUDE.md` §5; lo que quedó, en §10.
- **2026-10-05 · (sin versión)** — Se creó este archivo y `scripts/dev/`
  (up/start/restart, usuario de pruebas, plantilla E2E, dobles de WooCommerce,
  Mercado Pago/Wompi y del build de producción). Pedido del usuario: tener un
  salvavidas por si se pierde la conversación y **mantenerlo actualizado
  siempre** (regla agregada en `CLAUDE.md`).
- **2026-10-03 · conversación** — Pregunta sobre PSE propio (ACH Colombia); descartado el 2026-10-06.
- **2026-10-03 · v0.1.251** — Cobros de las empresas con Mercado Pago y Wompi
  (ADR-S31): links de pago desde la ficha y desde automatizaciones, avisos
  verificados releyendo el pago, estado en columnas de la lista, disparador
  «Cuando se recibe un pago». Decisión del usuario: «las dos [formas de cobrar
  planes], sin comisión, Wompi sólo como conector». PR #257.
- **2026-10-03 · v0.1.250** — Cobro de planes: período pagado + renovación
  automática con Mercado Pago, 5 días de gracia, pagar en solo-lectura,
  Plataforma → Cobros (ADR-S30). PR #256.
- **2026-10-02 · v0.1.249** — Correo de la empresa por su cuenta de Google o
  Microsoft (Gmail API / Graph) con límites visibles (ADR-S29).
- **2026-10-02 · v0.1.243–248** — Conector SQL Server, avisos de dependencias,
  portal white-label + dominio del portal, dominios por ServerAvatar (decisión:
  ServerAvatar ahora, Caddy después), guías de Google/Microsoft/Slack + páginas
  legales, selector de acción con estilo.
- **Antes** — Todo el historial (v0.1.0 → v0.1.242) está en `CLAUDE.md` §5,
  versión por versión.
