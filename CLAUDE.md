# Imagina Base — Instrucciones de trabajo

> Este es el documento de trabajo de **Imagina Base**, la app SaaS (repo
> `imagina-crm-cloud` en GitHub — nombre histórico; el producto se llama
> Imagina Base, ver ADR-S10). Se carga solo en cada paso de cada sesión, por
> eso es CORTO a propósito: reglas, mapa y trampas. Lo demás se consulta
> **buscando** (grep) sólo lo que toca la tarea, nunca leyendo entero:
>
> - **`CONTINUIDAD.md`** — el **salvavidas**: cómo trabajamos con el usuario,
>   ritual de release, cómo llegan las actualizaciones a los servidores, el
>   servidor de producción, el entorno de desarrollo (`scripts/dev/up.sh`),
>   estado actual, hilos abiertos y bitácora. Al empezar una sesión se leen
>   sus §0–§9 y el comienzo de §10; el resto se busca. **Se actualiza en cada
>   release.**
> - **`STANDALONE.md`** — la arquitectura y los ADRs (S01–S132). Fuente de
>   verdad de las decisiones técnicas: buscar el ADR del módulo que se toca
>   (§7 de este archivo dice cuál). No contradecirlo sin proponer un ADR nuevo.
> - **`docs/historial.md`** — qué se hizo en cada versión hasta v0.1.475, con
>   sus porqués, bugs encontrados y pruebas. Buscar ahí antes de tocar un
>   módulo (`grep -n -i "<módulo>" docs/historial.md`).
> - **`HANDOFF.md`** — lecciones caras del plugin WordPress hermano.
> - **`CONTRACT.md`** — especificación funcional heredada del plugin
>   (operadores de filtros, slugs, capabilities, tipos de campo). Ante dudas
>   más finas: `reference/plugin-backend/` (el PHP original, solo lectura).
> - **`docs/ideas.md`** — banco de ideas; **`docs/runbook-*.md`** — operación.

---

## 1. Qué es este proyecto

**Imagina Base**: SaaS multi-tenant para construir bases de datos flexibles
—listas dinámicas, registros, vistas y automatizaciones (tipo Airtable /
ClickUp / Notion-databases). NO es un CRM: un CRM es apenas uno de los casos
de uso que un cliente puede *armar* con la herramienta. Evolución del plugin
WordPress `imagina-crm` — comparte el diseño de dominio y el frontend React,
pero con backend propio y posicionamiento de producto propio (ADR-S10).

**Origen del frontend**: el directorio `apps/web/` es un fork del `app/` del
plugin. Todo el trabajo de UX ya invertido ahí (editor de plantillas,
dashboards, Kanban, tabla, portal) se conserva y evoluciona aquí.

## 2. Stack (resumen — detalle en STANDALONE.md)

- **Backend**: Node 22 + TypeScript estricto + NestJS (Fastify) + Drizzle ORM.
- **DB**: PostgreSQL 16. Datos dinámicos en JSONB con claves `"f{field_id}"`
  inmutables. RLS activo en toda tabla con `tenant_id`.
- **Cache/colas**: Redis 7 + BullMQ.
- **Validación**: Zod en `packages/shared/` — LOS MISMOS schemas para front
  y back. Nunca definir un shape dos veces.
- **Frontend**: React 18 + TanStack Query/Virtual + Zustand + shadcn/Tailwind.
- **Monorepo**: pnpm workspaces + Turborepo. Packages con scope
  `@imagina-base/*` (`@imagina-base/api`, `@imagina-base/web`,
  `@imagina-base/shared`).

## 3. Reglas de oro (no negociables)

1. **El slug es etiqueta humana editable; el ID es la verdad.** Claves JSONB
   por `f{field_id}`, referencias internas por ID, slug solo entrada/salida.
   (Herencia directa del plugin — ADR-008 / ADR-S02.)
2. **Todo shape pasa por `packages/shared/`** (Zod). El backend valida con el
   mismo schema que tipa al frontend.
3. **`tenant_id` + RLS en toda tabla de datos.** Toda query corre dentro de
   una transacción con `SET LOCAL app.tenant_id`.
4. **QueryBuilder con whitelist estricta**: slug → field → expresión JSONB
   tipada. Jamás interpolar input del usuario en SQL.
5. **Presupuestos de performance como contrato** (STANDALONE.md §13). Si una
   feature los toca, el PR incluye benchmark.
6. **Monolito modular.** Prohibido proponer microservicios (ADR-S05).
7. **Un solo identificador canónico en queryKeys de TanStack**: el ID
   numérico. El slug se resuelve ANTES de armar la key. (Lección cara del
   plugin — ver HANDOFF.md §2.)
8. **Batch endpoints por diseño**: si una vista necesita N recursos, se crea
   un endpoint bundle. N+1 y waterfalls prohibidos.
9. **Los datos del cliente nunca se secuestran** (ADR-S09): impago =
   solo-lectura + export.

## 4. Estándares de código

### TypeScript (back y front)
- `strict: true`, `noUncheckedIndexedAccess: true`. No `any` salvo justificado.
- Backend: módulos NestJS por dominio (`lists/`, `fields/`, `records/`,
  `views/`, `automations/`, `tenancy/`, `auth/`, `billing/`). Controller
  delgado → Service → Repository (Drizzle). Nunca lógica en controllers.
- Frontend: mismas convenciones que el plugin (`PascalCase.tsx`,
  `useCamelCase.ts`, un componente por archivo, TanStack Query para server
  state).

### Commits
- Conventional commits. `feat(records): ...`, `fix(tenancy): ...`.

### Tests
- Backend: Vitest + Testcontainers (Postgres real, no mocks de DB) ≥ 70% en
  services. Los tests de RLS son obligatorios para toda tabla nueva.
- Frontend: Vitest ≥ 60% en hooks/lógica.
- Benchmarks de los contratos §13 en CI contra seed de 100k records.


## 5. Estado del proyecto

- **Última versión**: ver `VERSION` y `CONTINUIDAD.md` §10 (estado e hilos
  abiertos). Qué se hizo en cada versión: `CONTINUIDAD.md` §11 (bitácora,
  desde v0.1.476 es el único registro) y `docs/historial.md` (hasta v0.1.475).
- **Completo** (en producción con clientes reales): F0 fundaciones · F1 núcleo
  (listas, campos, registros, vistas, ACL por lista, listas públicas) · F2
  vistas y realtime · F3 automatizaciones y portal · F4 comercial (planes,
  pagos, export/import, consola de plataforma) · F5 hardening (benchmarks,
  backups, PITR, auto-actualización) · F6 paridad con el plugin · F7
  tableros · F8 auditoría · F9 copias y migración · F10 asistente IA y MCP ·
  F11 conectores · F12 recuperación desde Drive · fases 1-7 del estudio de
  funcionalidades · plan de estabilidad (v0.1.435-440) · módulos nuevos
  (API, webhooks, n8n, duplicados, firma, agencia) · tanda 2026-11-19
  (v0.1.455-465) · después: horario laboral, estado de cuenta, SLA, ficha
  diseñada en la ventana, funciones por lista (v0.1.466-475).
- **Qué sigue**: lo decide el usuario; las ideas pendientes viven en
  `docs/ideas.md` y los pendientes técnicos en `CONTINUIDAD.md` §10.

## 6. Cómo trabajar con Claude Code en este repo

1. **Al empezar una sesión**: este archivo + `CONTINUIDAD.md` §0–§9 y el
   comienzo de §10. Antes de tocar un módulo: su ADR en `STANDALONE.md` y su
   historia en `docs/historial.md` / `CONTINUIDAD.md` §11, **buscando** (grep)
   lo que toca la tarea. No leer enteros los archivos grandes: lo leído queda
   cargado en cada paso siguiente y multiplica el costo.
2. Antes de implementar algo no cubierto por STANDALONE.md: proponerlo y
   actualizar el documento (ADR nuevo si es decisión de arquitectura).
3. Cada feature: schema Zod en shared → migración Drizzle (si aplica) →
   service+repo con tests → endpoint → frontend. En ese orden.
4. **No agregar el historial de cada versión a este archivo** (pedido del
   usuario, 2026-12-02: cada línea de aquí se paga en cada paso). Este archivo
   sólo cambia si cambia una regla, el mapa de módulos (§7) o aparece una
   trampa nueva que valga para el futuro (§8: una línea).
5. **Mantener `CONTINUIDAD.md` al día SIEMPRE** (pedido explícito del usuario,
   2026-10-05): en cada release, una entrada en su §11 «Bitácora» y, si
   cambia, su §10 «Estado actual / hilos abiertos». También anotar ahí las
   decisiones y pedidos importantes de la conversación aunque no generen
   release (ej. una pregunta que quedó esperando respuesta). Es el respaldo
   por si la conversación se pierde: lo que no esté escrito ahí, se pierde.
6. **Idioma: español NEUTRO, tuteando — nunca voseo** (pedido explícito del
   usuario, 2026-10-09: "nunca escribas con acento argentino"). Vale para
   TODO texto visible de la app (UI, mensajes de error, correos, páginas
   públicas, plantillas, prompts del asistente) y para las respuestas al
   usuario: "elige / puedes / tienes / aquí", jamás "elegí / podés / tenés /
   acá / vos / plata / en criollo". Ver ADR-S42.
7. **Banco de ideas: `docs/ideas.md`** (pedido del usuario, 2026-10-26).
   Cuando el usuario pida ideas, partir de ese documento (y sumar lo nuevo);
   al hacer una idea, sacarla de ahí; si la descarta, moverla a «Descartado
   por el usuario» y no volver a proponerla.
8. **Cada versión trae su novedad** (pedido del usuario, 2026-10-26: que la
   gente "sepa de las funcionalidades nuevas que acabo de implementar"): si la
   versión trae algo que quien USA la app va a notar, agregar una entrada al
   final de `packages/shared/src/whats-new/catalog.ts` (pasos en su
   `README.md`: texto para el usuario final, español neutro, nunca el nombre
   del producto, botón que lleve ahí) y correr el test de shared. Ver ADR-S73.
9. **Guías y recorridos al día** (ADR-S74): un botón o una pantalla importante
   nueva lleva su `data-tour="<area>-<cosa>"`; si cambia cómo se hace una
   tarea, se actualiza su guía en `packages/shared/src/help/system-guides.ts`
   (y su recorrido en `apps/web/app/admin/help/tours/tours.ts`). El test
   `tours/tours.test.ts` falla si un recorrido apunta a un ancla que ya no
   existe: correrlo tras cada merge.
10. **Sin trabajo de más en cambios menores** (pedido del usuario,
   2026-11-09): no rehacer capturas, ilustraciones animadas, artículos de
   Aprende ni recorridos que siguen sirviendo. Lo mínimo: la novedad del
   catálogo (con una ilustración que ya existe) y corregir la línea de la
   ayuda que quedó falsa. El release reutiliza las capturas y graba sólo los
   escenarios que cambiaron (`scripts/help-captures/plan.mjs`): para regrabar
   un módulo, tocar su escenario.
11. **Reportar TODAS las versiones publicadas** (pedido del usuario,
   2026-11-10): al terminar una tanda, el mensaje al usuario lleva una sección
   por cada versión que salió desde el último reporte (qué trae y qué probar),
   no sólo la última.
12. **Dos carriles de trabajo** (pedido del usuario, 2026-12-02: "algo muy
   pequeño tarda horas y gasta una cantidad increíble de créditos"). Elegir
   el carril al empezar y decírselo al usuario en una línea:
   - **Cambio menor** — un arreglo o ajuste de un área, sin migración ni
     endpoint nuevo. Pruebas: los specs relacionados + typecheck/lint de los
     paquetes tocados (el CI corre todo antes de fusionar: la red de seguridad
     no se pierde). Navegador: sólo si cambió algo visible, una pasada en
     escritorio (celular sólo si el cambio es de diseño o del celular). Docs:
     `VERSION`, una entrada CORTA en `CONTINUIDAD.md` §11 (5-10 líneas) y la
     novedad sólo si se nota. Sin ADR, sin tocar este archivo. Si llegan
     varios menores juntos, van en UNA versión.
   - **Función nueva** — el ritual completo de `CONTINUIDAD.md` §4: pruebas
     nuevas, E2E en escritorio y celular, ayuda, novedad, ADR si es una
     decisión, entrada en §11.
   - Ante la duda, carril menor y avisar.
13. **Cuidar el costo**: no relanzar suites completas ya cubiertas por el CI,
   no leer archivos enteros que se pueden buscar, no repetir verificaciones
   que ya pasaron, y no usar subagentes para tareas chicas (cada uno carga su
   propio contexto). Al terminar una tanda, recordarle al usuario que el
   próximo pedido conviene en una conversación nueva.
14. **Skill de integraciones** (`.claude/skills/imagina-base-integraciones/`,
   pedido del usuario, 2026-12-17): para conectar Imagina Base con otra app se
   usa esa skill, y si una versión cambia una vía de integración (API pública,
   webhooks, conectores, automatizaciones que hablan afuera, páginas públicas,
   MCP, n8n, sincronizaciones) la skill se actualiza en la misma versión (lo
   vigila `integration-skill.spec.ts`) y se le manda al usuario el `.skill` nuevo.

## 7. Mapa de módulos (dónde vive cada cosa)

API en `apps/api/src/<módulo>/` (controller delgado → service → repository;
tests en `apps/api/test/*.spec.ts`), front en `apps/web/app/admin/<área>/`
(shell en `cloud/`, adaptador en `lib/api.ts`, cliente tipado en
`lib/cloud/client.ts`), shapes y lógica pura compartida en
`packages/shared/src/` (`schemas/`, `field-types/`, `templates/`, `help/`,
`whats-new/`…). Migraciones: `apps/api/src/db/migrations/NNNN_*.sql` +
`meta/_journal.json` (última: **0156**).

| Área | Módulos API | Front | ADR |
|---|---|---|---|
| Listas, campos, registros | `lists` `fields` `records` `views` `slugs` `saved-filters` `record-view` `record-templates` `trash` `duplicates` | `admin/lists` `admin/records` | S02 S19 S25 S46 S51 S52 S55 S59 S106 S110 S115 S122 S132 |
| Dentro del registro | `comments` `activity` `checklists` `time-tracking` `approvals` `recurrences` `buttons` | `admin/records` `admin/comments` `admin/approvals` | S49 S58 S63 S64 |
| Vistas especiales | `workload` `gantt` (calendario y kanban en `records`) | `admin/records` | S53 S56 S57 S62 |
| Consultas, búsqueda y agregados | `aggregate` (QueryBuilder y `search-sql.ts` en `records`) | `admin/layout` (paleta) | S32 S33 S129 |
| Tableros e informes | `dashboards` `dashboard-sharing` (los informes se retiraron: ADR-S118) | `admin/dashboards` `public-dashboard/` | S50 S113 S116 S117 S118 |
| Automatizaciones | `automations` `company-hours` | `admin/automations` | S47 S98 S126 |
| IA y MCP | `ai` (asistente, MCP, OAuth) `ai-agents` `ai-assist` `ai-fields` `list-suggestions` `onboarding` | `admin/assistant` `admin/agents` `admin/onboarding` | S21 S41 S60 S61 S71 S72 S89 S109 |
| Páginas públicas | `forms` `booking` `contact-widgets` `shop` `public-lists` `public-cache` | `admin/forms` `admin/booking` `admin/widgets` `admin/shop` `public-form/` `public-widget/` `public-shop/` | S14 S39 S67 S94 S95 S97 S99 S102 S103 S123 S124 S125 |
| Portal del cliente | `portal` | `portal/` `cloud-portal/` | S28 S48 |
| Documentos, firma, QR | `documents` `signatures` `qr` | `admin/documents` `admin/signatures` `admin/qr` | S35 S37 S92 S107 |
| Correo, avisos, mensajes | `mail` `notifications` `helpdesk` `sms` `whatsapp` | `admin/helpdesk` `admin/mywork` | S11 S18 S29 S34 S40 S69 S70 S82 |
| Integraciones y sincronización | `connectors` `sync` (WooCommerce) `site-sync` (WordPress) `sql-sync` `sheet-sync` `airtable-import` `file-import` `import` `export` `background-jobs` `event-webhooks` `public-api` | `cloud/` (Ajustes → Integraciones) `admin/airtable-import` `admin/file-import` `admin/jobs` | S22 S24 S27 S83 S84 S85 S88 S105 S111 S112 S128 |
| Cobros | `collections` `subscriptions` `payments` `billing` | `cloud/` (Ajustes, Cobros) | S12 S30 S31 S96 |
| Empresa, personas, accesos | `auth` `authz` `tenancy` `members` `roles` `teams` `guests` `workspaces` `me` `domains` `brand` `data-consent` `agency` `access-review` `company-modules` | `admin/settings` `admin/guests` `admin/agency` `admin/access-review` | S04 S15 S17 S54 S65 S66 S80 S108 S130 S133 S134 |
| Plataforma y operación | `platform` `update` `recovery` `health` `observability` `incidents` `retention` `audit` `network` `help` `whats-new` `legal` `pwa` + `deploy/guardian/` | `admin/platform` `admin/help` `admin/learn` `admin/whats-new` | S13 S20 S23 S43 S44 S73-S78 S86 S87 S104 |
| Archivos, tiempo real y presencia | `files` `realtime` | `admin/presence` | S06 S16 S36 S131 |

## 8. Trampas conocidas (lecciones que costaron caro)

Cada una salió de un bug real (versión entre paréntesis; detalle buscando la
versión en `docs/historial.md`). Si aparece una nueva que valga para el
futuro, se agrega aquí en UNA línea.

**Datos y consultas**
- `parseListQuery` es lista blanca: un query param nuevo se copia a mano (v0.1.68, 132, 187).
- Zod descarta en silencio las claves que no están en el schema: un dato nuevo que no se agrega al schema compartido desaparece al guardar (v0.1.69, 85, 87).
- Zod 4: `.default()` dentro de `.partial()` rellena aunque no llegue → `partialPatch(x.partial())`; en objetos/arreglos, `.prefault` (v0.1.465, 469; lo vigila `partial-patch.test.ts`).
- Un PATCH de `settings` se MEZCLA con la fila bloqueada (`mergeListSettings`); un reemplazo interno tiene que conservar las claves que no toca (v0.1.435, 475).
- drizzle serializa un array JS como JSON: `= ANY($n)` rompe → `IN (…)` con un parámetro por valor (v0.1.170-171).
- Un objeto indexado por slugs del usuario va sin prototipo (`Object.create(null)`): un campo `constructor` escribía en el `Object` global (v0.1.514).
- drizzle envuelve el error de Postgres: el código (`23503`…) viaja en `cause` (v0.1.367). En subconsultas correlacionadas puede escribir `"id"` sin tabla, y `DISTINCT ON … AS id ORDER BY id` ordena por el alias (v0.1.309).
- Dentro de un template `sql` de JS, `\d` se «cocina»: doblar la barra en las regex (v0.1.263).
- Postgres alpine ordena texto como C → `COLLATE "und-x-icu"` (v0.1.252). Los casts del JSONB son tolerantes (`pg_input_is_valid`): un dato malo no debe tumbar orden ni filtros (v0.1.286).
- Hay listas EXPLÍCITAS de tablas que una tabla nueva tiene que sumar: borrar empresa (`deleteTenant`), migrar empresa (`tenant-transfer`), fusionar duplicados (`merge-plan.ts`, su spec falla si falta una FK a `records`), retención (v0.1.197, 445).
- Migrar una empresa re-mapea por convención (`*_field_id`, `*_field_ids`, `list_id`); una clave que no la siga se traduce a mano en `tenant-transfer.remap.ts` (v0.1.197, 469).
- Tabla nueva con `tenant_id` ⇒ RLS + test de RLS. Las que se buscan antes de conocer la empresa (tokens, hooks) van sin RLS a propósito.

**Nest, Fastify, salida a la red**
- Nest responde 201 a todo POST; Fastify ya trae el parser urlencoded (v0.1.184).
- El router de Fastify corta los parámetros de ruta a 100 caracteres → 414: los tokens largos van con comodín (v0.1.344).
- `TRUST_PROXY` con un número falla cerrado desde fastify 5.12 (v0.1.202).
- Un ciclo de imports deja un servicio `undefined` si es `@Optional()` → `forwardRef`; el CI corre `apps/api/scripts/check-di.cjs` (v0.1.399).
- `safeWebhookFetch`: siempre `Content-Length` (si no, 411) y su tope de lectura es 8 KB: respuestas grandes (tokens OAuth, eventos de Graph) piden `maxCaptureBytes` (v0.1.157, 363, 384).
- Los guardias anti-SSRF bloquean loopback: en desarrollo `DEV_ALLOW_PRIVATE_EGRESS=1`.

**Colas y Redis**
- BullMQ ignora un `add` con el id de un trabajo fallido o en curso → `addDedupedJob` / un segundo id para despertar (v0.1.405, 442).
- `upsertJobScheduler` con patrón borra la vuelta atrasada → `upsertSchedulerIfChanged` (v0.1.433).
- Nada de `KEYS`/`SCAN`; contadores con `incrWithTtl` (Lua) (v0.1.393). Todo cliente ioredis y el pool de pg llevan listener `error` (v0.1.238).
- Con `IMAGINA_ROLE` los trabajos corren sólo en el proceso worker: un scheduler o `setInterval` nuevo consulta `workersEnabled()` (v0.1.435).

**Front (React, TanStack, Radix, CSS)**
- queryKeys: el id en el índice 1 e invalidar con `invalidateForList` (id y slug): la clase de bug más repetida (v0.1.68, 81, 83, 85, 105, 149).
- Interruptores y casillas: optimistas, con el valor fijado en el evento; atados sólo a la respuesta del servidor «no se mueven» (v0.1.207 y otras 8 veces).
- Un objeto de mutación en las deps de un `useEffect` → bucle infinito (v0.1.68).
- Un `setState` en un efecto que no cambia nada queda en la cola de React y puede pisar uno hecho al dibujar: no sincronizar con efectos lo que se pone al abrir (v0.1.526).
- `lib/api.ts` desenvuelve cualquier `{data}` de primer nivel y traduce `f{id}`↔slug: un endpoint nuevo puede necesitar su caso (v0.1.135, 301, 310).
- Radix: un Popover dentro de otro se auto-descarta → div sin portal (v0.1.85); los portales mueven el DOM pero los eventos burbujean por el árbol de React (v0.1.92); un menú que abre un diálogo lo abre en el tick siguiente y no devuelve el foco (v0.1.461); la ventana bloquea la rueda fuera de su contenido → `PopoverContent` corta la propagación (v0.1.473).
- Radix avisa del click afuera DESPUÉS del click: un aviso que se quita al tocarlo lleva la marca `data-imcrm-popup` en sí mismo, no en su contenedor (v0.1.526).
- react-virtual escribe `initialOffset` (0) en el scroller al montarse: con la página desplazada la manda arriba → pasarle el `scrollTop` actual (v0.1.526).
- `Select` mide `w-full`: en una fila flex sin `w-auto` ocupa el renglón entero (los filtros salían en tres renglones, v0.1.526).
- Editores con estado inicial fijo (`useState` + `key`): montarlos cuando sus datos llegaron (v0.1.161), y al reabrir conservar TODO lo guardado (v0.1.88, 460).
- Editor de texto (TipTap): un cambio cuenta sólo si el editor tiene el foco o viene de la UI (`applyUiEdit`); si no, abrir una ficha borraba descripciones (v0.1.133, 135).
- CSS: `text-overflow` no aplica a contenedores flex (v0.1.144); `position: sticky` se pega al scroll container más cercano (v0.1.192-193); un `transform` crea contexto de apilado → flotantes por portal (v0.1.146); `scrollbar-width` apaga `::-webkit-scrollbar` (v0.1.147); el `preflight` de Tailwind está apagado: los márgenes del navegador (`fieldset`, `legend`…) se limpian en la base de `globals.css` (v0.1.519); clases repetidas en el CSS de las páginas públicas chocan (v0.1.424, lo vigila `shop-page-css.spec`).
- Al imprimir, el ancho de la hoja cambia los media queries y la app se remontaba en su versión de celular → `useMediaQuery` conserva su respuesta mientras imprime (v0.1.521).
- `lib/api.ts` entrega `updated_at` sin la «Z»: para mandarlo como versión (`expected_updated_at`) va por `versionOf()` (v0.1.525).
- Un `<form>` cuyos campos se cierran al perder el foco (la ficha) lleva `noValidate`: la validación del navegador frenaba el envío sin mostrar nada (v0.1.525).
- Copiar al portapapeles: siempre `copyText` (`lib/copyText.ts`): `navigator.clipboard` no existe fuera de HTTPS y falla sin avisar (v0.1.519).
- Fechas: nunca `+ 'Z'` a ciegas → `parseUtcDate`; fecha y hora viaja como instante UTC; «hoy» siempre en la zona de la empresa (v0.1.210, 252, 263).
- Números: se leen con el formato de la empresa (`parseLooseAmount` y el lector de la empresa): «1.500.000» es un millón y medio (v0.1.205, 451).
- Zod 4 en el navegador: `z.config({ jitless: true })` es el PRIMER import de cada entrada (la CSP prohíbe `new Function`) (v0.1.465).
- Al navegador no se le pide la suscripción push sin permiso concedido: en WebKit `getSubscription()` congelaba la pestaña (v0.1.528).
- Bundle con presupuesto (`check-bundle-size.mjs`); diálogos pesados con `lazyDialog` (v0.1.405, 470).
- Las reglas propias de la vista previa de formularios (`.ib-pv-*`) no pueden pisar el estilo del elemento: con `:where()` (v0.1.496).
- En la tabla un click ELIGE y el segundo edita: en un E2E se usa el teclado (v0.1.294).

**Seguridad y páginas públicas**
- CSP del SPA acotada al SPA, nunca a `/api/*` (las listas públicas mandan su propio `frame-ancestors`) (v0.1.113). Páginas públicas con CSP por hash: un script en línea nuevo necesita su hash (v0.1.239, 352).
- `Referrer-Policy: no-referrer` hace que el navegador mande `Origin: null` (v0.1.432).
- `postMessage` a un iframe que aún no cargó (`loading="lazy"`) cae en su about:blank: Chrome lo anota en consola sin lanzar (el try/catch no sirve) → esperar su `load` (v0.1.490).
- Fallar en voz alta: nunca degradar en silencio a «enviado/ok»; los secretos nunca vuelven al cliente (sólo `…1234`) (v0.1.150).
- Adjuntar un archivo por su id exige poder verlo (`assertAttachable`) (v0.1.404).

**Entorno de desarrollo y pruebas**
- El API no migra al arrancar: `pnpm db:migrate` tras una migración. Tras compilar shared, reiniciar el API (usa el `dist`); el front lo lee del fuente.
- Migración a mano: sumar su entrada a `meta/_journal.json` con `idx` y `when` crecientes.
- El tenant 1 de desarrollo está en plan `trial` (500 registros).
- No sobrescribir un spec existente: si el total de tests BAJA, pasó (v0.1.157).
- Un reemplazo masivo de texto puede dañar binarios (fuentes, v0.1.300; lo vigila `font-integrity.spec`).
- Tests con fechas fijas son bombas de tiempo: fijar el reloj (v0.1.352, 388).
- Docker Hub responde 429 al bajar imágenes → `docker pull mirror.gcr.io/library/<imagen>` y `docker tag` al nombre original.
- `pkill -f "node dist/main.js"` mata la shell: `kill $(pgrep -f "^node dist/main.js")`.
- El contenedor trae `ANTHROPIC_BASE_URL` real: para el doble, arrancar el API apuntando a `fake-anthropic.mjs`.
- Chromium headless no pinta scrollbars propios ni reproduce el retraso del compositor del teléfono.

**Operación**
- El `.env` se lee con `load_env_file`, nunca `source` (v0.1.180).
- La auto-actualización no toca nginx/Caddy/systemd/`.env`: las correcciones viajan dentro de la app (v0.1.186, 227).
- Una pestaña abierta pide chunks de la versión anterior: `deploy.sh` copia sus assets (14 días); sin eso, 404 → recarga sola (v0.1.501).
- Los servicios corren con `UMask=0077`: lo que sirve nginx/Caddy (`web/`) lo deja legible `deploy.sh` (v0.1.514).
- En los workflows y en `deploy/*.sh` (`set -o pipefail`) nada de `x | grep -q` ni `x | awk '… exit'`: el de la derecha sale antes y `x` falla con «write error» al azar → leer a una variable y `grep -q … <<<"$VAR"` (v0.1.517).
- La poda de versiones viejas la hace la versión nueva al arrancar (el `restart` mata a `finalize.sh`) (v0.1.278). La carpeta del WAL de Postgres necesita dueño postgres (v0.1.337).
