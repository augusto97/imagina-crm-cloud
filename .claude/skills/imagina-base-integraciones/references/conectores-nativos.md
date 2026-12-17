# Construir una integración nativa dentro de Imagina Base

Para cuando la integración vive **dentro del código** de `imagina-crm-cloud`
(aparece en Ajustes → Integraciones, tiene su pantalla, sincroniza una lista o
suma acciones a las automatizaciones). Antes de escribir código, confirmar en
SKILL.md §2 que no alcanza con la API, los webhooks, el conector HTTP genérico
o n8n: una integración nativa es código que hay que mantener para siempre.

Requiere el repo. Leer antes: `CLAUDE.md` (reglas de oro y trampas §8), el ADR
del módulo vecino en `STANDALONE.md` (S22 conexiones, S24 tienda, S27 SQL,
S83-S85 WordPress, S105 API, S111 Airtable, S112 Google Sheets) y su historia
(`grep -n -i "<módulo>" docs/historial.md` y `CONTINUIDAD.md` §11).

## Contenido

1. Las tres formas de una integración nativa
2. Orden de trabajo y ADR
3. Credenciales: la tabla `connections`
4. OAuth
5. Salida a la red: `safeWebhookFetch`
6. Forma A: integración de catálogo (clave u OAuth + acciones)
7. Forma B: sincronización (lista espejo)
8. Forma C: la otra app nos llama (hooks públicos)
9. Tablas nuevas: RLS y las listas explícitas
10. Plan, pantalla, ayuda y novedad
11. Pruebas
12. Checklist final

## 1. Las tres formas

| Forma | Ejemplos | Dónde |
|---|---|---|
| **A. Catálogo**: se conecta con clave u OAuth y suma acciones (enviar, crear, consultar) a las automatizaciones | Slack, Gmail, Google Calendar, Twilio, Telegram, Mercado Pago | `packages/shared/src/schemas/integrations.ts` + `apps/api/src/connectors/` |
| **B. Sincronización**: una lista es espejo de datos de la otra app, con un motor que corre por cola | WooCommerce (`sync/`), WordPress (`site-sync/`), SQL Server (`sql-sync/`), Google Sheets (`sheet-sync/`) | módulo propio `apps/api/src/<x>-sync/` |
| **C. Entrada pública**: la otra app nos manda avisos a una URL con token | hooks de la tienda y del sitio, pasarelas de pago, WhatsApp | controlador público del módulo |

Una integración grande combina formas (WooCommerce = B + C). El **conector HTTP
genérico** (Ajustes → Integraciones → API propia: `ConnectorsPanel.tsx`,
`CONNECTOR_PROVIDERS = ['http']`, paso de automatización `connector_action`) ya
cubre «llamar a una API con una credencial guardada» sin código: proponer eso
primero si la persona sólo necesita mandar datos a una API.

## 2. Orden de trabajo y ADR

1. **Proponer y escribir el ADR** (o addendum) en `STANDALONE.md` si es una
   decisión: dirección de los datos, quién es la fuente de verdad, qué pasa al
   borrar, conflictos, límites.
2. Schema Zod en `packages/shared/` → migración Drizzle (si hay tabla) → service
   con tests → endpoint → frontend. En ese orden (CLAUDE.md §6).
3. Carril «función nueva» del ritual (`CONTINUIDAD.md` §4): pruebas, E2E en
   escritorio y celular, ayuda, novedad, entrada en §11.
4. Al terminar: **actualizar esta skill** (SKILL.md §8).

## 3. Credenciales: la tabla `connections` (ADR-S22)

- Una conexión es un objeto de primera clase, con RLS y cifrado:
  `apps/api/src/db/schema/connections.ts`. Lo no secreto va en `config`
  (jsonb); los secretos en `secrets` (jsonb: `token`, `username`, `password`,
  `signing_secret`, `access_token`, `refresh_token`, `client_secret`).
- Cifrado: `encryptSecret` / `decryptSecret` / `isEncrypted` de
  `apps/api/src/common/secret-box.ts` (AES-256-GCM, prefijo `enc:v1:`, clave
  `SECRETS_KEY`). Nunca guardar un secreto en claro ni en `settings` de una lista.
- El secreto **nunca vuelve al cliente**: sólo `secretHint(v)` (`'••••' + 4
  últimos`) y `secret_state` (`none` / `ok` / `unreadable`), de
  `apps/api/src/connectors/connection-parts.ts`.
- Si no se puede descifrar → `unreadable` y la acción **falla en voz alta**; jamás
  enviar sin la credencial (CLAUDE.md: «fallar en voz alta»).
- Las acciones referencian la conexión por `config.connection_id`; nunca copian
  el secreto. Inyectar la credencial con `connectionParts` (puro; lo comparten el
  motor, el probador y «Probar conexión»).
- La credencial es de la **empresa**, no de la plataforma. Alcance `workspace`
  por defecto (la crea un admin); `private` sólo si el admin lo habilita.
- Borrar una conexión en uso se rechaza con la lista de automatizaciones que
  rompería.
- Otros módulos la consumen con `ConnectorsService.integrationCredsFor` /
  `integrationCredsInTx` y `oauthAccessToken(tenantId, id)` (refresca solo).

## 4. OAuth

- Callback único: `GET /api/v1/connections/oauth/callback`
  (`connectors-oauth.controller.ts`). La empresa sale del `state`, no de
  `X-Tenant-Id`. Redirige a `/cloud/index.html#/settings?s=conectores&oauth=ok|error`.
- `state` = 24 bytes al azar en Redis `connoauth:<state>` (TTL 10 min) con el
  verificador **PKCE** (siempre). Se consume con `GETDEL` y se comprueba que el
  usuario de la sesión es el mismo que lo pidió.
- Refresco: `ensureFreshToken` (`oauth-client.ts`, margen 60 s) con candado Redis
  `connoauthlock:<tenant>:<id>`; los demás esperan. Guarda en su propia
  transacción. Si falla: error en la conexión + incidente con source `connection`.
- Proveedores OAuth hoy: `google`, `microsoft`, `slack` (las apps OAuth del
  operador viven en la consola de plataforma, `integration-apps.service.ts`).
  Sumar un proveedor = preset en `OAUTH_PROVIDER_PRESETS` (`schemas/connector.ts`)
  + su app en la plataforma + scopes en `integrations.ts`.
- Las respuestas de token son grandes: `maxCaptureBytes` (256 KB).

## 5. Salida a la red: `safeWebhookFetch`

Toda llamada a una URL que viene de un usuario o de otra app pasa por
`safeWebhookFetch(url, opts)` (`apps/api/src/common/safe-fetch.ts`):

- Opciones: `method` (POST por defecto), `headers`, `body`, `timeoutMs` (8000;
  es de inactividad, con tope total de max(3×, 30 s)), `captureBody`,
  `maxCaptureBytes` (vista previa de 8 KB por defecto, hasta 16 MB), `binary`.
- Guardias anti-SSRF: sólo http/https, valida CADA IP resuelta (sin DNS
  rebinding), bloquea red privada, loopback, link-local/metadata, CGNAT; no
  sigue redirecciones; limpia cabeceras inseguras; pone `Content-Length` (sin
  él, algunos servidores responden 411).
- Trampas (CLAUDE.md §8): respuestas grandes (tokens OAuth, listados) piden
  `maxCaptureBytes`; en desarrollo, para hablar con un servidor local,
  `DEV_ALLOW_PRIVATE_EGRESS=1` (nunca en producción).

## 6. Forma A: integración de catálogo

1. **Clave**: sumarla a `INTEGRATION_KEYS` / `INTEGRATION_PROVIDER_DEFS`
   (`packages/shared/src/schemas/integration-keys.ts`), con su categoría.
2. **Definición** en `INTEGRATIONS` (`packages/shared/src/schemas/integrations.ts`):
   `auth: {kind:'oauth', provider, scopes}` o
   `{kind:'key', fields, how_to, test?, permissions?}`, y sus `actions`.
   Un scope nuevo en una integración ya conectada va en `INTEGRATION_SCOPES_ADDED`
   (pide volver a autorizar).
3. **Verificar la clave**: su caso en `ConnectorsService.runVerify`
   (`apps/api/src/connectors/connectors.service.ts`): una llamada barata que
   confirme credencial y permisos («Probar conexión»).
4. **Acciones**: su caso en `buildIntegrationRequest`
   (`apps/api/src/connectors/integration-calls.ts`, un switch puro por
   `'<clave>.<acción>'` con `IntegrationCreds`). Puro = se prueba sin red.
5. **Etapa**: nace en beta u oculta si hace falta (`integration-stage.ts`:
   `INTEGRATION_DEFAULT_BETA` / `INTEGRATION_DEFAULT_HIDDEN`); el operador puede
   cambiarlo desde la consola.
6. **Plan**: `moduleForIntegration()` (`packages/shared/src/schemas/plan-access.ts`)
   la ubica en un módulo (`integrations` por defecto).
7. **Logo**: su glifo en `GLYPHS` (`apps/web/app/cloud/components/IntegrationLogo.tsx`).
8. Pantalla: `IntegrationsPanel.tsx`, `IntegrationKeyDialog.tsx`,
   `IntegrationPermissions.tsx` (en `apps/web/app/cloud/components/`) ya la
   dibujan desde el catálogo; sólo hace falta código propio si pide algo especial
   (como `WordpressConnectDialog.tsx`).

## 7. Forma B: sincronización (lista espejo)

Copiar la forma de `apps/api/src/sql-sync/` o `apps/api/src/sheet-sync/`:

- Archivos: `x-sync.module.ts`, `.controller.ts`, `.service.ts` (CRUD + `tick()`),
  `.engine.ts` (la corrida), `.queue.ts` (`XQueue` + `XQueueBootstrap`). El
  módulo, en `onModuleInit`, conecta `bootstrap.setHandlers({ tick, runJob })`.
- Tabla con `settings` (lo que eligió la persona), `state` (lo que escribe el
  motor: `last_error`, `last_result`, `errors`, `last_success_at`, `running`),
  `enabled`, `nextRunAt`.
- **Colas** (`apps/api/src/redis/queue-runtime.ts`): `registerScheduler(queue,
  'tick', { every: 60_000 }, …)` (usa `upsertSchedulerIfChanged`), `createWorker`,
  `workersEnabled()` (con `IMAGINA_ROLE` los trabajos corren sólo en el worker),
  `addDedupedJob` (BullMQ ignora un `add` con el id de un trabajo fallido o en
  curso). `tick()` elige las vencidas (habilitadas, `nextRunAt <= now`, lista no
  borrada, plan con el módulo), corre `nextRunAt`, y encola `run-<id>`. El motor
  toma un candado Redis por sincronización y, si está ocupado, reencola a 60 s.
- **Escribir registros** dentro de `tenantDb.withTenant`:
  1. `billing.assertCanCreateRecords(tenantId, n)` y respetar `tenantIsReadOnly`
     (impago = sólo lectura, ADR-S09).
  2. Mapear cada dato externo a `f{id}` con `coerceCellValue(text, field)`
     (`apps/api/src/import/import.service.ts`) y validar con `validateFieldValue`.
     Emparejar por clave con `keyExpr` / `normalizeKey` (`import-update.service`).
  3. `insert` / `update ... set data = data || patch`, `activity.logInTx(...)` con
     `computeDiff`.
  4. Después de la transacción: `automations.dispatch(...)` y
     `realtime.records(tenantId, listId)`. La **primera carga no dispara
     automatizaciones** (serían miles).
- **Sin bucles**: en dos sentidos, lo que el motor escribe no se devuelve a la
  fuente. Los cambios de la app se escuchan en `RecordChangeHub`
  (`apps/api/src/records/record-change-hub.ts`, como `sheet-sync`); el motor no
  emite ahí lo que trae de afuera (como `site-sync`).
- Borrados en la fuente: decidirlo en el ADR (ADR-S85: lo que la fuente borra sale
  de la app sin lápidas).
- **Salud**: `IncidentHub.report({ tenantId, key: '<x>_sync:<conn>:<id>', source,
  sourceId, listId, ownerId, title, message })` al fallar y `.resolve(tenantId,
  key)` al volver a andar (`apps/api/src/incidents/incident-hub.ts`). Un source
  nuevo va en `INCIDENT_SOURCES` y en `incidentLink()`
  (`packages/shared/src/schemas/incidents.ts`).

## 8. Forma C: la otra app nos llama

- Controlador público con un **token largo en la URL** (los parámetros de ruta de
  Fastify se cortan a 100 caracteres → usar comodín, CLAUDE.md §8) o una firma
  HMAC de la otra app verificada sobre el **cuerpo crudo**.
- Esas tablas se buscan antes de saber la empresa: van **sin RLS a propósito**
  (como `store_hooks`), con el secreto cifrado.
- Nest responde 201 a todo POST: fijar `@HttpCode(200)` si la otra app lo exige.
  Fastify ya trae el parser urlencoded.
- Responder rápido y encolar el trabajo (`addDedupedJob` con el id del aviso para
  no procesar dos veces el mismo).

## 9. Tablas nuevas: RLS y las listas explícitas

- Migración `apps/api/src/db/migrations/NNNN_x.sql` + su entrada en
  `meta/_journal.json` (`idx` y `when` crecientes). Plantilla:
  `ENABLE` + `FORCE ROW LEVEL SECURITY`, `CREATE POLICY "tenant_isolation" USING
  / WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true),
  '')::bigint)`, `GRANT … TO imagina_app` e índice por `tenant_id` (ejemplo:
  `0141_sheet_syncs.sql`). Tras migrar: `pnpm db:migrate` (el API no migra solo).
- **Test de RLS** obligatorio (ej. `sheet-sync.spec.ts`: desde otra empresa, la
  tabla se ve vacía).
- Sumar la tabla a las listas explícitas (si no, se rompe algo en silencio):
  - borrar empresa: `deleteTenant()` en `apps/api/src/platform/platform.service.ts`;
  - migrar empresa: `exportTenant()` / `runImport()` (o `EXCLUDED` si no viaja,
    como las credenciales) en `apps/api/src/platform/tenant-transfer.service.ts`,
    y `tenant-transfer.remap.ts` para claves que no siguen `*_field_id` / `list_id`;
  - fusionar duplicados: `apps/api/src/duplicates/merge-plan.ts` (`LEFT_BEHIND`
    para tablas de vínculos de sincronización; su spec falla si falta una FK a
    `records`);
  - retención: `RETENTION_RULES` en `apps/api/src/retention/retention.service.ts`.

## 10. Plan, pantalla, ayuda y novedad

- Plan: `@PlanModule('<módulo>')` en el controlador
  (`apps/api/src/tenancy/plan-module.decorator.ts`); en trabajos de fondo,
  `planIncludesSql` / `assertPlanModule` (`apps/api/src/billing/plan-module-gate.ts`).
  Un módulo nuevo se suma a `PLAN_MODULES`.
- Front: la sección es Ajustes → Integraciones (`settingsSections.ts`,
  `active === 'conectores'`); una sincronización tiene su página en
  `apps/web/app/cloud/pages/` con `<RouteModuleGate module=…>` en `App.tsx`.
  Cliente tipado en `lib/cloud/client.ts`; ojo con `lib/api.ts` (desenvuelve
  `{data}` y traduce `f{id}`↔slug).
- Botón o pantalla nueva: `data-tour="<area>-<cosa>"`; guía en
  `packages/shared/src/help/system-guides.ts`; novedad en
  `packages/shared/src/whats-new/catalog.ts` (con SU ilustración, y sale la más
  vieja: quedan 30).
- Español neutro, tuteando, en todo texto visible.

## 11. Pruebas

- Ejemplos en `apps/api/test/`: `sql-sync.spec.ts`, `sheet-sync.spec.ts`,
  `store-sync.spec.ts`, `site-sync.spec.ts`, `connectors.spec.ts`,
  `integrations.spec.ts`, `integration-calls.spec.ts`,
  `integration-catalog.spec.ts`, `oauth-client.spec.ts`, `safe-fetch.spec.ts`.
- Arnés: Postgres y Redis reales (`helpers/containers.ts`), `helpers/oauth-store.ts`,
  una `CapturingQueue extends XQueue`, y la otra app falsa (`helpers/fake-sheets.ts`,
  `vi.mock('../src/common/safe-fetch')`, o un servidor local con
  `DEV_ALLOW_PRIVATE_EGRESS='1'`). Sin mocks de la base de datos.
- Lo puro (mapeo de campos, armado de pedidos) con tests unitarios en shared o en
  `integration-calls.spec.ts`.
- `node apps/api/scripts/check-di.cjs` si se tocaron imports entre módulos.

## 12. Checklist final

- [ ] ADR o addendum escrito y la decisión de fuente de verdad clara
- [ ] Secretos sólo en `connections.secrets` cifrados; nunca vuelven al cliente
- [ ] Toda salida por `safeWebhookFetch`; `maxCaptureBytes` si la respuesta es grande
- [ ] Escrituras con actividad, automatizaciones (no en la primera carga), realtime, límite del plan y sólo lectura
- [ ] Sin bucles en dos sentidos
- [ ] Fallas visibles: `state.last_error` + incidente; se resuelve al volver
- [ ] Tabla nueva: RLS + test, journal, `deleteTenant`, `tenant-transfer`, `merge-plan`, retención
- [ ] Plan (`@PlanModule`), etapa (beta/oculta), logo, ayuda, novedad, `data-tour`
- [ ] Tests con la otra app falsa; typecheck y lint de lo tocado
- [ ] Esta skill actualizada (SKILL.md §8) y `docs/api.md` si cambió la API
