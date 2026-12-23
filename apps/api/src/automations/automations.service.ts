import { assertFreshVersion } from '../common/stale-version';
import { assertApprovalFlowRefs } from '../approvals/approval-refs';
import { mapLimit } from '../common/map-limit';
import { assertAgentRefs } from '../ai-agents/agent-refs';
import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, forwardRef, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import type {
    Automation,
    AutomationFolderOp,
    AutomationFolders,
    MoveAutomationsInput,
    AutomationRun,
    AutomationRunStatus,
    AutomationTestRunInput,
    AutomationTestRunResult,
    AutomationTestStep,
    AutomationVersion,
    CreateAutomationInput,
    HookCapture,
    TestStepStatus,
    UpdateAutomationInput,
    WebhookTestInput,
    WebhookTestResult,
    EmailTestInput,
    EmailTestResult,
    Field,
} from '@imagina-base/shared';
import {
    AUTOMATION_FOLDERS_MAX,
    AUTOMATION_VERSIONS_KEPT,
    automationConfigIssues,
    flowChildLists,
    flowPathDepth,
    cleanFolderName,
    folderKey,
    matchFolder,
    mergeAutomationFolders,
    readSavedFolders,
    emailDesignSchema,
    FALLBACK_TIME_ZONE,
    formatEmailFieldValue,
    meetingActionKind,
    missingActionScopes,
    parseEmailDesign,
    jsonbKeyForField,
    readWebhookRecordConfig,
    resolveTitleFieldId,
    RESPONSE_BODY_MAX_BYTES,
    tenantFormatSchema,
    zonedToday,
} from '@imagina-base/shared';
import { connectionModuleStepError, planModuleOff } from '../billing/plan-module-gate';
import { accessOf, agencyAccessSql } from '../billing/tenant-access';
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, sql } from 'drizzle-orm';
import { safeWebhookFetch } from '../common/safe-fetch';
import { maskHeaders, redactValues, type ConnectionParts } from '../connectors/connection-parts';
import { ConnectorsService, type ResolvedAction } from '../connectors/connectors.service';
import type { Actor } from '../records/records.service';
import { DRIZZLE, type Db, type Tx } from '../db/client';
import { automationHooks, automationRuns, automations, automationVersions, fields, lists as listsTable, records, tenants, users } from '../db/schema';
import { ListsService } from '../lists/lists.service';
import { effectivePermissions, hiddenFieldsFor, listRowInScope, listScopeWhere, type AclSubject } from '../lists/list-acl';
import { walkActions } from '../connectors/inline-scan';
import { REDIS } from '../redis/redis.module';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';
import { AutomationDispatcher } from './automation-dispatcher.service';
import { AutomationScheduler } from './automation-scheduler.service';
import { EmailComposer, type ComposedEmail } from './email-composer';
import { applyMergeTags, escapeHtml, labelResolverFor } from './merge-tags';
import { recordLinkFor, recordTokenValue } from '../qr/qr-runtime';
import { DocumentsService } from '../documents/documents.service';
import { MailService } from '../mail/mail.service';
import type { MailAttachment } from '../mail/mail.types';
import { compileConnectorCall } from '../connectors/connector-actions';
import {
    checkIntegrationResponse,
    compileIntegrationValues,
    meetingResult,
    videoCallNote,
    wantsVideoCall,
} from '../connectors/integration-calls';
import { settleGoogleMeet } from '../connectors/meeting-settle';
import { buildWebhookRequest } from './webhook-request';
import { IncidentHub } from '../incidents/incident-hub';
import { BillingService } from '../billing/billing.service';
import { AutomationEngine } from './automation-engine.service';
import { AuditService } from '../audit/audit.service';
import { normalizeWebhookRecordConfig } from './webhook-record-lookup';
import { redactAutomationSecrets, restoreRedactedSecrets } from './automation-secrets';
import { cancelWaitingRuns, trashRow } from '../trash/trash-ops';
import {
    AutomationsRepository,
    type AutomationRow,
    type AutomationRunRow,
} from './automations.repository';

/** v0.1.393 — horarios que se re-registran a la vez al arrancar. */
const RESYNC_CONCURRENCY = 16;

/**
 * Subconjunto de ioredis que usan las capturas de webhook — tipado angosto
 * para poder pasar un fake en memoria en los tests sin levantar Redis.
 */
export interface HookCaptureStore {
    lpush(key: string, value: string): Promise<number>;
    ltrim(key: string, start: number, stop: number): Promise<unknown>;
    expire(key: string, seconds: number): Promise<unknown>;
    lrange(key: string, start: number, stop: number): Promise<string[]>;
}

/** Cuántas capturas de prueba se conservan por webhook y por cuánto tiempo. */
const HOOK_CAPTURES_MAX = 5;
const HOOK_CAPTURES_TTL_S = 24 * 60 * 60;

@Injectable()
export class AutomationsService {
    private readonly logger = new Logger('AutomationsService');
    constructor(
        @Inject(DRIZZLE) private readonly db: Db,
        private readonly tenantDb: TenantDb,
        private readonly repo: AutomationsRepository,
        private readonly lists: ListsService,
        private readonly scheduler: AutomationScheduler,
        @Inject(REDIS) private readonly captures: HookCaptureStore,
        private readonly connectors: ConnectorsService,
        // v0.1.263 — para que el probador resuelva {{date.today}} como el motor.
        @Optional() private readonly timeZones?: TenantTimeZones,
        // v0.1.265 — «Enviar prueba» del editor de correos.
        @Optional() private readonly mail?: MailService,
        // v0.1.266 — los PDF adjuntos de la prueba.
        @Optional() private readonly documents?: DocumentsService,
        @Optional() private readonly incidents?: IncidentHub,
        // El dispatcher cachea qué disparadores tiene cada lista: guardar los invalida.
        @Optional() private readonly dispatcher?: AutomationDispatcher,
        // Límite de automatizaciones activas del plan (`max_automations`).
        @Optional() private readonly billing?: BillingService,
        // v0.1.288 — «Probar» paso a paso (simulación con el mismo motor).
        // v0.1.399 — con forwardRef: el motor importa suscripciones → registro de
        // cobros → plantillas → este servicio, y en ese orden de carga la clase
        // todavía no existía al decorar: Nest inyectaba `undefined` y «Probar»
        // respondía «El motor de automatizaciones no está disponible» (v0.1.371+).
        @Optional() @Inject(forwardRef(() => AutomationEngine)) private readonly engine?: AutomationEngine,
        // v0.1.399 — la bitácora registra quién pone o quita el secreto del webhook.
        @Optional() private readonly audit?: AuditService,
    ) {}

    /**
     * v0.1.110 — Webhook entrante: asegura el token público del trigger
     * `incoming_webhook`. Si el trigger_config no trae `webhook_token`
     * (alta nueva o "regenerar URL"), se genera uno opaco y se persiste en
     * el config; el mapeo token → automatización vive en `automation_hooks`
     * (sin RLS, patrón public_lists) y cualquier token viejo se revoca.
     * Con otro trigger, se elimina el mapeo (la URL deja de existir).
     */
    private async syncHook(tenantId: number, row: AutomationRow): Promise<AutomationRow> {
        if (row.triggerType !== 'incoming_webhook') {
            await this.db.delete(automationHooks).where(eq(automationHooks.automationId, row.id));
            return row;
        }
        const cfg = { ...(row.triggerConfig ?? {}) } as Record<string, unknown>;
        let token = typeof cfg.webhook_token === 'string' ? cfg.webhook_token : '';
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
            token = randomBytes(24).toString('base64url');
            cfg.webhook_token = token;
            const updated = await this.tenantDb.withTenant(tenantId, (tx) =>
                this.repo.update(tx, tenantId, row.id, { triggerConfig: cfg as AutomationRow['triggerConfig'] }),
            );
            if (updated) row = updated;
        }
        // v0.1.399 — el secreto (si tenía) sigue valiendo con la URL nueva.
        const [prev] = await this.db
            .select({ secretHash: automationHooks.secretHash, secretHint: automationHooks.secretHint })
            .from(automationHooks)
            .where(eq(automationHooks.automationId, row.id))
            .limit(1);
        // Primero revocar tokens viejos: el índice único por automation_id
        // haría que el insert del token NUEVO se descartara en silencio.
        await this.db
            .delete(automationHooks)
            .where(and(eq(automationHooks.automationId, row.id), ne(automationHooks.token, token)));
        await this.db
            .insert(automationHooks)
            .values({ token, tenantId, automationId: row.id, secretHash: prev?.secretHash ?? null, secretHint: prev?.secretHint ?? null })
            .onConflictDoNothing();
        return row;
    }

    /** v0.1.399 — los campos de la lista, para validar la búsqueda del webhook. */
    private async listFieldsForWebhook(tx: Tx, tenantId: number, listId: number) {
        return tx
            .select({ slug: fields.slug, type: fields.type, label: fields.label, isUnique: fields.isUnique })
            .from(fields)
            .where(and(eq(fields.tenantId, tenantId), eq(fields.listId, listId), isNull(fields.deletedAt)));
    }

    /**
     * v0.1.399 — Secreto opcional del webhook entrante. Se guarda sólo su huella
     * (SHA-256) y los últimos 4 caracteres; el secreto se muestra UNA vez, al
     * crearlo. Sin hook todavía (la automatización no se guardó con el disparador
     * de webhook), no hay dónde guardarlo.
     */
    async hookSecretStatus(tenantId: number, automationId: number): Promise<{ enabled: boolean; hint: string | null }> {
        const hook = await this.hookRowFor(tenantId, automationId);
        return { enabled: !!hook.secretHash, hint: hook.secretHint ?? null };
    }

    async setHookSecret(tenantId: number, automationId: number, secret: string | undefined, actorId: number | null = null): Promise<{ secret: string; hint: string }> {
        const hook = await this.hookRowFor(tenantId, automationId);
        const value = (secret ?? '').trim() || randomBytes(24).toString('base64url');
        if (value.length < 16 || value.length > 200 || /\s/.test(value)) {
            throw new BadRequestException({
                code: 'invalid_webhook_secret',
                message: 'El secreto tiene que tener entre 16 y 200 caracteres, sin espacios.',
                data: { status: 400 },
            });
        }
        const hint = value.slice(-4);
        await this.db
            .update(automationHooks)
            .set({ secretHash: hashHookSecret(value), secretHint: hint })
            .where(and(eq(automationHooks.automationId, automationId), eq(automationHooks.tenantId, tenantId)));
        await this.audit?.log({
            tenantId,
            userId: actorId,
            action: 'automation.webhook_secret',
            targetType: 'automation',
            targetId: automationId,
            targetLabel: hook.name,
            meta: { enabled: true, own: (secret ?? '').trim() !== '' },
        });
        return { secret: value, hint };
    }

    async clearHookSecret(tenantId: number, automationId: number, actorId: number | null = null): Promise<void> {
        const hook = await this.hookRowFor(tenantId, automationId);
        await this.db
            .update(automationHooks)
            .set({ secretHash: null, secretHint: null })
            .where(and(eq(automationHooks.automationId, automationId), eq(automationHooks.tenantId, tenantId)));
        await this.audit?.log({ tenantId, userId: actorId, action: 'automation.webhook_secret', targetType: 'automation', targetId: automationId, targetLabel: hook.name, meta: { enabled: false } });
    }

    private async hookRowFor(tenantId: number, automationId: number): Promise<{ secretHash: string | null; secretHint: string | null; name: string }> {
        const auto = await this.tenantDb.withTenant(tenantId, (tx) => this.repo.findById(tx, tenantId, automationId));
        if (!auto) throw notFound(automationId);
        const [hook] = await this.db
            .select({ secretHash: automationHooks.secretHash, secretHint: automationHooks.secretHint })
            .from(automationHooks)
            .where(and(eq(automationHooks.automationId, automationId), eq(automationHooks.tenantId, tenantId)))
            .limit(1);
        if (auto.triggerType !== 'incoming_webhook' || !hook) {
            throw new BadRequestException({
                code: 'webhook_not_ready',
                message: 'Guarda primero la automatización con el disparador «Webhook entrante»: así tiene su URL.',
                data: { status: 400 },
            });
        }
        return { ...hook, name: auto.name };
    }

    async list(tenantId: number, listIdOrSlug: string): Promise<Automation[]> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const rows = await this.repo.listByList(tx, tenantId, list.id);
            if (rows.length === 0) return [];
            // v0.1.285 — la última corrida de cada una, en UNA consulta (índice
            // por automatización + id descendente: no recorre el historial).
            const last = await tx.execute<{ automation_id: string; status: string; error: string | null; created_at: Date | string }>(sql`
                select a.id as automation_id, r.status, r.error, r.created_at
                from (values ${sql.join(rows.map((r) => sql`(${r.id}::bigint)`), sql`, `)}) as a(id)
                join lateral (
                    select status, error, created_at from automation_runs
                    where tenant_id = ${tenantId} and automation_id = a.id
                    order by id desc limit 1
                ) r on true`);
            const byId = new Map(last.rows.map((r) => [Number(r.automation_id), r]));
            // v0.1.288 — cuántas corridas esperan en un «Esperar» (índice parcial).
            const waiting = await tx
                .select({ id: automationRuns.automationId, n: sql<number>`count(*)::int` })
                .from(automationRuns)
                .where(
                    and(
                        eq(automationRuns.tenantId, tenantId),
                        eq(automationRuns.status, 'waiting'),
                        inArray(automationRuns.automationId, rows.map((r) => r.id)),
                    ),
                )
                .groupBy(automationRuns.automationId);
            const waitingBy = new Map(waiting.map((w) => [Number(w.id), Number(w.n)]));
            return rows.map((row) => {
                const r = byId.get(row.id);
                return {
                    ...toAutomation(row),
                    last_run: r ? { status: r.status, error: r.error, at: new Date(r.created_at).toISOString() } : null,
                    waiting_runs: waitingBy.get(row.id) ?? 0,
                };
            });
        });
    }

    async get(tenantId: number, listIdOrSlug: string, id: number): Promise<Automation> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const row = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.findById(tx, tenantId, id),
        );
        // SEC-31 (v0.1.228): la automatización tiene que ser de ESTA lista
        // (la ruta la nombra); antes cualquier id de la empresa servía.
        if (!row || row.listId !== list.id) throw notFound(id);
        return toAutomation(row);
    }

    // ── Carpetas (v0.1.411) ─────────────────────────────────────────────
    // Una carpeta es un NOMBRE: cada automatización guarda el de la suya y la
    // lista guarda el orden (y las vacías) en `settings.automation_folders`.
    // Mover u organizar NO es editar la automatización: no deja versión en el
    // historial ni cambia su «última modificación».

    /** Las carpetas de la lista, en orden. */
    async folders(tenantId: number, listIdOrSlug: string): Promise<AutomationFolders> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.tenantDb.withTenant(tenantId, async (tx) => ({ folders: await this.readFolders(tx, tenantId, list.id) }));
    }

    private async readFolders(tx: Tx, tenantId: number, listId: number, lock = false): Promise<string[]> {
        const [row] = await tx.execute<{ saved: unknown }>(sql`
            select settings -> 'automation_folders' as saved from lists
            where id = ${listId} and tenant_id = ${tenantId} ${lock ? sql`for update` : sql``}`).then((r) => r.rows);
        const used = await tx
            .selectDistinct({ folder: automations.folder })
            .from(automations)
            .where(and(eq(automations.tenantId, tenantId), eq(automations.listId, listId), sql`${automations.folder} is not null`));
        return mergeAutomationFolders(readSavedFolders(row?.saved), used.map((u) => u.folder));
    }

    private async writeFolders(tx: Tx, tenantId: number, listId: number, folders: string[]): Promise<void> {
        await tx
            .update(listsTable)
            .set({ settings: sql`jsonb_set(coalesce(${listsTable.settings}, '{}'::jsonb), '{automation_folders}', ${JSON.stringify(folders)}::jsonb)` as never })
            .where(and(eq(listsTable.id, listId), eq(listsTable.tenantId, tenantId)));
    }

    /** Mover una o varias automatizaciones de la lista a una carpeta (null = sin carpeta). */
    async moveToFolder(tenantId: number, listIdOrSlug: string, input: MoveAutomationsInput): Promise<AutomationFolders & { moved: number }> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.readFolders(tx, tenantId, list.id, true);
            let target: string | null = null;
            let folders = current;
            if (input.folder !== null) {
                const clean = cleanFolderName(input.folder);
                target = matchFolder(current, clean) ?? clean;
                if (!matchFolder(current, target)) {
                    if (current.length >= AUTOMATION_FOLDERS_MAX) throw tooManyFolders();
                    folders = [...current, target];
                    await this.writeFolders(tx, tenantId, list.id, folders);
                }
            }
            const moved = await tx
                .update(automations)
                .set({ folder: target })
                .where(and(eq(automations.tenantId, tenantId), eq(automations.listId, list.id), inArray(automations.id, input.ids)))
                .returning({ id: automations.id });
            return { folders, moved: moved.length };
        });
    }

    /** Crear, renombrar, borrar (las automatizaciones quedan sin carpeta) u ordenar las carpetas. */
    async folderOp(tenantId: number, listIdOrSlug: string, op: AutomationFolderOp): Promise<AutomationFolders> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.readFolders(tx, tenantId, list.id, true);
            const inList = and(eq(automations.tenantId, tenantId), eq(automations.listId, list.id));
            /** Las automatizaciones de esa carpeta (sin importar mayúsculas ni tildes). */
            const inFolder = (name: string) =>
                and(inList, sql`lower(trim(${automations.folder})) = lower(trim(${name}))`);
            let next = current;
            if (op.op === 'create') {
                const name = cleanFolderName(op.name);
                if (matchFolder(current, name)) throw folderExists(name);
                if (current.length >= AUTOMATION_FOLDERS_MAX) throw tooManyFolders();
                next = [...current, name];
            } else if (op.op === 'rename') {
                const from = matchFolder(current, op.name);
                if (!from) throw folderNotFound(op.name);
                const to = cleanFolderName(op.to);
                const clash = matchFolder(current, to);
                if (clash && folderKey(clash) !== folderKey(from)) throw folderExists(clash);
                next = current.map((f) => (f === from ? to : f));
                await tx.update(automations).set({ folder: to }).where(inFolder(from));
            } else if (op.op === 'delete') {
                const name = matchFolder(current, op.name);
                if (!name) throw folderNotFound(op.name);
                next = current.filter((f) => f !== name);
                await tx.update(automations).set({ folder: null }).where(inFolder(name));
            } else {
                const ordered: string[] = [];
                for (const n of op.order) {
                    const m = matchFolder(current, n);
                    if (m && !ordered.includes(m)) ordered.push(m);
                }
                next = [...ordered, ...current.filter((f) => !ordered.includes(f))];
            }
            await this.writeFolders(tx, tenantId, list.id, next);
            return { folders: next };
        });
    }

    /**
     * v0.1.221 — Re-registra al arrancar los horarios de TODAS las
     * automatizaciones temporales activas (cross-tenant, por la conexión
     * base). Idempotente. Hace falta porque hasta v0.1.220 una automatización
     * programada guardada desde el editor nunca quedaba registrada (ver
     * `AutomationScheduler.sync`): sin esto seguirían muertas hasta que
     * alguien las volviera a guardar.
     */
    async resyncSchedules(): Promise<number> {
        const rows = await this.db
            .select()
            .from(automations)
            // Conexión base (sin RLS): lo que está en la papelera se filtra a mano.
            .where(and(eq(automations.isActive, true), isNull(automations.deletedAt), inArray(automations.triggerType, ['scheduled', 'due_date_reached', 'record_matches'])));
        // v0.1.393 — varios a la vez (cada uno es esperar a Redis) y uno que
        // falla no corta a los demás (antes, en fila y el primero que fallaba
        // dejaba sin registrar a todos los que venían después).
        await mapLimit(rows, RESYNC_CONCURRENCY, (row) =>
            this.scheduler.sync(row.tenantId, row).catch((err: unknown) => this.logger.warn(`Horario de la automatización ${row.id}: ${String(err)}`)),
        );
        return rows.length;
    }

    /**
     * v0.1.263 — La empresa cambió su zona horaria: re-registra sus horarios
     * (los que no tienen zona propia pasan a correr en la nueva).
     */
    async resyncTenantSchedules(tenantId: number): Promise<number> {
        const rows = await this.db
            .select()
            .from(automations)
            .where(and(eq(automations.tenantId, tenantId), eq(automations.isActive, true), isNull(automations.deletedAt), eq(automations.triggerType, 'scheduled')));
        await mapLimit(rows, RESYNC_CONCURRENCY, (row) =>
            this.scheduler.sync(row.tenantId, row).catch((err: unknown) => this.logger.warn(`Horario de la automatización ${row.id}: ${String(err)}`)),
        );
        return rows.length;
    }

    /**
     * v0.1.221 — Ejecutar AHORA una automatización programada (para probar,
     * p. ej., una edición en lote semanal sin esperar al lunes). Corre por la
     * cola igual que el horario: el resultado aparece en su historial.
     */
    async runNow(tenantId: number, listIdOrSlug: string, id: number): Promise<{ queued: true }> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const row = await this.tenantDb.withTenant(tenantId, (tx) => this.repo.findById(tx, tenantId, id));
        if (!row || row.listId !== list.id) throw notFound(id);
        if (row.triggerType !== 'scheduled') {
            throw new BadRequestException({
                code: 'automation_not_scheduled',
                message: 'Sólo una automatización «En un horario» se puede ejecutar a mano.',
                data: { status: 400 },
            });
        }
        if (!(await this.scheduler.runNow(tenantId, id))) {
            throw new ServiceUnavailableException({
                code: 'queue_unavailable',
                message: 'La cola de tareas no está disponible: prueba de nuevo en un rato.',
                data: { status: 503 },
            });
        }
        return { queued: true };
    }

    /**
     * Mantenimiento del historial de corridas (cross-tenant, por la conexión
     * base; lo llama el tick periódico de la cola):
     * - una corrida que quedó en `running` más de una hora es de un proceso
     *   que se cayó a mitad: se marca interrumpida (el escaneo de
     *   vencimientos la reintenta con su tope);
     * - las corridas de más de `RUNS_RETENTION_DAYS` días se borran por tandas
     *   (la tabla crecía sin tope: una automatización por vencimiento sobre
     *   miles de registros suma miles de filas por día).
     */
    async maintainRuns(): Promise<{ interrupted: number; pruned: number }> {
        const stale = await this.db.execute(sql`
            update automation_runs
               set status = 'failed',
                   error = 'La ejecución se interrumpió (el servidor se reinició o se cayó a mitad).',
                   finished_at = now()
             where status = 'running' and coalesce(resumed_at, created_at) < now() - interval '1 hour'`);
        let pruned = 0;
        for (let i = 0; i < 20; i++) {
            const res = await this.db.execute(sql`
                delete from automation_runs
                 where id in (
                    select id from automation_runs
                     where created_at < now() - make_interval(days => ${RUNS_RETENTION_DAYS})
                       -- v0.1.288 — una corrida que espera (hasta un año) no se poda.
                       and status <> 'waiting'
                     limit 5000)`);
            const n = res.rowCount ?? 0;
            pruned += n;
            if (n < 5000) break;
        }
        return { interrupted: stale.rowCount ?? 0, pruned };
    }

    /** v0.1.265 — email de una cuenta (la prueba del correo sale a su casilla). */
    async userEmail(userId: number): Promise<string> {
        const [row] = await this.db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
        if (!row) throw new NotFoundException({ code: 'user_not_found', message: 'Usuario no encontrado', data: { status: 404 } });
        return row.email;
    }

    async create(
        tenantId: number,
        listIdOrSlug: string,
        input: CreateAutomationInput,
        opts: VersionOpts = {},
    ): Promise<Automation> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        normalizeEmailDesigns(input.actions);
        // Una automatización ACTIVA tiene que poder correr; pausada se guarda
        // como borrador aunque le falte algo.
        if (input.is_active !== false) {
            assertRunnable({ trigger_type: input.trigger_type, trigger_config: input.trigger_config ?? {}, actions: input.actions });
            await this.billing?.assertCanActivateAutomation(tenantId);
        }
        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            // C5 — los flujos de aprobación que usa tienen que ser de esta lista.
            await assertApprovalFlowRefs(tx, tenantId, list.id, { trigger_type: input.trigger_type, trigger_config: input.trigger_config ?? {}, actions: input.actions });
            // E6 — los agentes de IA que nombra tienen que trabajar en esta lista.
            await assertAgentRefs(tx, tenantId, list.id, input.actions);
            // Las conexiones que elige tienen que ser del equipo o de quien guarda.
            if (opts.actorId) {
                await this.connectors.assertAttachable(tenantId, opts.actorId, connectionIdsOf(input.actions, input.trigger_config), tx);
            }
            // v0.1.399 — webhook entrante con registro: la búsqueda tiene que poder correr.
            const triggerConfig = normalizeWebhookRecordConfig(input.trigger_type, input.trigger_config ?? {}, await this.listFieldsForWebhook(tx, tenantId, list.id));
            const inserted = await this.repo.insert(tx, {
                tenantId,
                listId: list.id,
                name: input.name,
                description: input.description ?? null,
                triggerType: input.trigger_type,
                triggerConfig: triggerConfig as AutomationRow['triggerConfig'],
                actions: input.actions,
                isActive: input.is_active ?? true,
            });
            await this.recordVersion(tx, tenantId, inserted, opts.actorId ?? null, opts.note ?? 'Creó la automatización');
            return inserted;
        });
        // v0.1.455 — «empieza a cumplir una condición»: los que YA la cumplen no disparan.
        if (row.isActive && row.triggerType === 'record_matches') await this.seedMatches(tenantId, row.id);
        await this.dispatcher?.invalidate(tenantId, list.id);
        await this.scheduler.sync(tenantId, row);
        return toAutomation(await this.syncHook(tenantId, row));
    }

    /**
     * v0.1.455 — La línea de base de «Cuando un registro empieza a cumplir una
     * condición»: al activarla (o cambiar la condición) se anotan los que YA
     * la cumplen SIN disparar. Si falla, se avisa: sin línea de base la
     * próxima revisión dispararía por todos ellos.
     */
    private async seedMatches(tenantId: number, automationId: number): Promise<void> {
        if (!this.engine) return;
        try {
            await this.engine.seedMatches(tenantId, automationId);
        } catch (err) {
            this.logger.error(`Línea de base de la automatización ${automationId}: ${String(err)}`);
            this.incidents?.report({
                tenantId,
                key: `automation:${automationId}`,
                source: 'automation',
                sourceId: automationId,
                listId: null,
                title: 'Una automatización no pudo preparar su condición',
                message: 'No se pudo anotar qué registros ya cumplían la condición. Guárdala otra vez; si sigue, revisa la condición.',
            });
        }
    }

    /**
     * v0.1.288 — Duplicar: una copia «Nombre (copia)» PAUSADA en la misma
     * lista (pausada para que no empiece a correr dos veces lo mismo). El token
     * del webhook entrante NO se copia: la copia recibe su propia URL.
     */
    async duplicate(tenantId: number, listIdOrSlug: string, id: number, actorId: number | null): Promise<Automation> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const src = await this.repo.findById(tx, tenantId, id);
            if (!src || src.listId !== list.id) throw notFound(id);
            const triggerConfig = { ...(src.triggerConfig ?? {}) } as Record<string, unknown>;
            delete triggerConfig.webhook_token;
            const suffix = ' (copia)';
            const inserted = await this.repo.insert(tx, {
                tenantId,
                listId: list.id,
                name: `${src.name.slice(0, 190 - suffix.length)}${suffix}`,
                description: src.description,
                triggerType: src.triggerType,
                triggerConfig: triggerConfig as AutomationRow['triggerConfig'],
                actions: JSON.parse(JSON.stringify(src.actions)) as AutomationRow['actions'],
                isActive: false,
                // v0.1.411 — la copia queda en la misma carpeta.
                folder: src.folder ?? null,
            });
            await this.recordVersion(tx, tenantId, inserted, actorId, `Duplicada de «${src.name}»`.slice(0, 300));
            return inserted;
        });
        await this.scheduler.sync(tenantId, row);
        return toAutomation(await this.syncHook(tenantId, row));
    }

    /**
     * v0.1.288 — Una versión nueva en el historial (sin secretos). No se
     * repite una foto idéntica a la última; se conservan las últimas 50.
     */
    private async recordVersion(
        tx: Tx,
        tenantId: number,
        row: AutomationRow,
        authorId: number | null,
        note: string | null,
    ): Promise<void> {
        const snapshot = {
            name: row.name,
            description: row.description ?? null,
            triggerType: row.triggerType,
            triggerConfig: redactAutomationSecrets(row.triggerConfig ?? {}) as Record<string, unknown>,
            actions: redactAutomationSecrets(row.actions ?? []),
            isActive: row.isActive,
        };
        const [last] = await tx
            .select()
            .from(automationVersions)
            .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, row.id)))
            .orderBy(desc(automationVersions.id))
            .limit(1);
        if (
            last &&
            note === null &&
            JSON.stringify([last.name, last.description, last.triggerType, last.triggerConfig, last.actions, last.isActive]) ===
                JSON.stringify([snapshot.name, snapshot.description, snapshot.triggerType, snapshot.triggerConfig, snapshot.actions, snapshot.isActive])
        ) {
            return;
        }
        await tx.insert(automationVersions).values({ tenantId, automationId: row.id, authorId, note, ...snapshot });
        const keep = tx
            .select({ id: automationVersions.id })
            .from(automationVersions)
            .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, row.id)))
            .orderBy(desc(automationVersions.id))
            .limit(AUTOMATION_VERSIONS_KEPT);
        await tx
            .delete(automationVersions)
            .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, row.id), notInArray(automationVersions.id, keep)));
    }

    /** v0.1.288 — Historial de versiones (más nueva primero, hasta 50). */
    async versions(tenantId: number, listIdOrSlug: string, id: number): Promise<AutomationVersion[]> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const auto = await this.repo.findById(tx, tenantId, id);
            if (!auto || auto.listId !== list.id) throw notFound(id);
            const rows = await tx
                .select({ v: automationVersions, authorName: users.name, authorEmail: users.email })
                .from(automationVersions)
                .leftJoin(users, eq(users.id, automationVersions.authorId))
                .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, id)))
                .orderBy(desc(automationVersions.id))
                .limit(AUTOMATION_VERSIONS_KEPT);
            return rows.map(({ v, authorName, authorEmail }) => ({
                id: v.id,
                automation_id: v.automationId,
                name: v.name,
                description: v.description ?? null,
                trigger_type: v.triggerType,
                trigger_config: v.triggerConfig ?? {},
                actions: v.actions ?? [],
                is_active: v.isActive,
                author: v.authorId !== null ? { id: v.authorId, name: authorName || authorEmail || `#${v.authorId}` } : null,
                note: v.note ?? null,
                created_at: v.createdAt.toISOString(),
            }));
        });
    }

    /**
     * v0.1.288 — «Cancelar espera» de una corrida desde el historial. Sólo
     * corridas en `waiting` de esa automatización.
     */
    async cancelWaitingRun(tenantId: number, automationId: number, runId: number, actorId: number): Promise<{ cancelled: boolean }> {
        const name = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, actorId))
            .limit(1)
            .then((r) => r[0]?.name || r[0]?.email || null);
        const n = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const auto = await this.repo.findById(tx, tenantId, automationId);
            if (!auto) throw notFound(automationId);
            return this.repo.cancelWaiting(tx, tenantId, automationId, name ? `Cancelada a mano por ${name}.` : 'Cancelada a mano.', runId);
        });
        return { cancelled: n > 0 };
    }

    /**
     * v0.1.288 — «Probar» paso a paso: simula la automatización (con los
     * cambios SIN guardar) contra un registro real, con el mismo motor que la
     * ejecuta de verdad. No escribe, no envía, no llama ni emite números de
     * documento (salvo los webhooks/conectores marcados para ejecutar).
     */
    async testRun(tenantId: number, listIdOrSlug: string, input: AutomationTestRunInput, viewer?: Actor): Promise<AutomationTestRunResult> {
        if (!this.engine) {
            throw new ServiceUnavailableException({ code: 'engine_unavailable', message: 'El motor de automatizaciones no está disponible.', data: { status: 503 } });
        }
        const list = await this.lists.get(tenantId, listIdOrSlug);
        normalizeEmailDesigns(input.actions);
        let payload: Record<string, unknown> | null = null;
        if (input.trigger_type === 'incoming_webhook' && input.automation_id) {
            const caps = await this.hookCaptures(tenantId, input.automation_id, undefined, viewer).catch(() => []);
            payload = caps[0]?.payload ?? null;
        }
        const out = await this.engine.simulate({
            tenantId,
            auto: {
                id: input.automation_id ?? 0,
                listId: list.id,
                name: 'Prueba',
                triggerType: input.trigger_type,
                triggerConfig: (input.trigger_config ?? {}) as AutomationRow['triggerConfig'],
                actions: input.actions,
                isActive: true,
                createdAt: new Date(),
            },
            ...(input.record_id ? { recordId: input.record_id } : {}),
            realSteps: input.real_steps,
            ...(viewer ? { viewer } : {}),
            payload,
            ...(input.approval_result ? { approvalResult: input.approval_result } : {}),
        });
        const steps: AutomationTestStep[] = out.log.map((entry) => {
            const { path, _sim, ...details } = (entry.details ?? {}) as Record<string, unknown> & { path?: unknown; _sim?: unknown };
            const pathKey = typeof path === 'string' ? path : '';
            const status: TestStepStatus =
                entry.status === 'failed'
                    ? 'failed'
                    : entry.status === 'skipped'
                      ? 'skipped'
                      : _sim === 'ran' || _sim === 'info' || _sim === 'would_run'
                        ? (_sim as TestStepStatus)
                        : 'info';
            return {
                path: pathKey,
                depth: flowPathDepth(pathKey),
                action: entry.action,
                status,
                message: entry.message ?? '',
                details,
            };
        });
        return { record: out.record, trigger: out.trigger, steps, responses: out.responses };
    }

    async update(
        tenantId: number,
        listIdOrSlug: string,
        id: number,
        input: UpdateAutomationInput,
        opts: VersionOpts = {},
    ): Promise<Automation> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const { restored_from: restoredFrom, expected_updated_at: expectedVersion, ...rest } = input;
        let patch: Omit<UpdateAutomationInput, 'restored_from' | 'expected_updated_at'> = rest;
        if (patch.actions !== undefined) normalizeEmailDesigns(patch.actions);
        const restoredNote = restoredFrom !== undefined ? await this.restoredNote(tenantId, id, restoredFrom) : null;
        const result = await this.tenantDb.withTenant(tenantId, async (tx) => {
            if (expectedVersion !== undefined) await this.repo.lock(tx, tenantId, id);
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.listId !== list.id) throw notFound(id);
            assertFreshVersion(expectedVersion, current.updatedAt);
            // v0.1.288 — una versión restaurada (o una config leída por el MCP)
            // trae los secretos tapados: se completan con los actuales.
            patch = { ...patch, ...restoreRedactedSecrets({ actions: patch.actions, trigger_config: patch.trigger_config }, current) } as typeof patch;
            // El historial arranca con el estado de ANTES del primer cambio
            // registrado (las automatizaciones anteriores a v0.1.288 no tenían).
            const [hasVersion] = await tx
                .select({ id: automationVersions.id })
                .from(automationVersions)
                .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, id)))
                .limit(1);
            if (!hasVersion) await this.recordVersion(tx, tenantId, current, null, 'Estado antes del historial de versiones');
            // Lo imprescindible para correr, sobre el resultado del cambio, si
            // va a quedar ACTIVA (pausar o renombrar una rota siempre se puede).
            const activating = patch.is_active === true && !current.isActive;
            const touchesConfig = patch.trigger_type !== undefined || patch.trigger_config !== undefined || patch.actions !== undefined;
            if ((patch.is_active ?? current.isActive) && (activating || touchesConfig)) {
                assertRunnable({
                    trigger_type: patch.trigger_type ?? current.triggerType,
                    trigger_config: (patch.trigger_config ?? current.triggerConfig ?? {}) as Record<string, unknown>,
                    actions: patch.actions ?? current.actions,
                });
            }
            if (activating) await this.billing?.assertCanActivateAutomation(tenantId);
            // C5 — los flujos de aprobación que usa tienen que ser de esta lista.
            if (touchesConfig) {
                await assertApprovalFlowRefs(tx, tenantId, list.id, {
                    trigger_type: patch.trigger_type ?? current.triggerType,
                    trigger_config: (patch.trigger_config ?? current.triggerConfig ?? {}) as Record<string, unknown>,
                    actions: patch.actions ?? current.actions,
                });
            }
            // E6 — sólo si cambian las acciones (pausar una con un agente borrado se puede).
            if (patch.actions !== undefined) await assertAgentRefs(tx, tenantId, list.id, patch.actions);
            // Una conexión NUEVA en la automatización tiene que ser del equipo o
            // de quien guarda. Las que ya estaban se conservan: la conexión
            // privada de quien la armó sigue sirviendo cuando otra persona del
            // equipo edita otra parte (ADR-S22).
            if (opts.actorId && (patch.actions !== undefined || patch.trigger_config !== undefined)) {
                const before = new Set(connectionIdsOf(current.actions, current.triggerConfig));
                const added = connectionIdsOf(patch.actions ?? [], patch.trigger_config ?? {}).filter((id) => !before.has(id));
                await this.connectors.assertAttachable(tenantId, opts.actorId, added, tx);
            }
            // v0.1.399 — webhook entrante con registro: la búsqueda tiene que poder correr.
            if (patch.trigger_config !== undefined || patch.trigger_type !== undefined) {
                const type = patch.trigger_type ?? current.triggerType;
                const cfg = (patch.trigger_config ?? current.triggerConfig ?? {}) as Record<string, unknown>;
                if (type === 'incoming_webhook') {
                    patch = { ...patch, trigger_config: normalizeWebhookRecordConfig(type, cfg, await this.listFieldsForWebhook(tx, tenantId, list.id)) };
                }
            }
            const changes: Partial<typeof import('../db/schema').automations.$inferInsert> = {};
            if (patch.name !== undefined) changes.name = patch.name;
            if (patch.description !== undefined) changes.description = patch.description ?? null;
            if (patch.trigger_type !== undefined) changes.triggerType = patch.trigger_type;
            if (patch.trigger_config !== undefined) changes.triggerConfig = patch.trigger_config;
            if (patch.actions !== undefined) changes.actions = patch.actions;
            if (patch.is_active !== undefined) changes.isActive = patch.is_active;
            const updated = await this.repo.update(tx, tenantId, id, changes);
            if (!updated) throw notFound(id);
            // v0.1.288 — pausarla cancela sus esperas (al reactivarla no
            // vuelven: correrían días después con algo que ya no aplica).
            if (patch.is_active === false && current.isActive) {
                await this.repo.cancelWaiting(tx, tenantId, id, 'Se pausó la automatización: la espera no siguió.');
            }
            await this.recordVersion(tx, tenantId, updated, opts.actorId ?? null, restoredNote ?? opts.note ?? null);
            // v0.1.455 — al activarla o cambiar la condición, la línea de base se rehace.
            const reseed =
                updated.isActive &&
                updated.triggerType === 'record_matches' &&
                (activating ||
                    current.triggerType !== 'record_matches' ||
                    JSON.stringify((current.triggerConfig as Record<string, unknown>)?.match_filter ?? null) !==
                        JSON.stringify((updated.triggerConfig as Record<string, unknown>)?.match_filter ?? null));
            return { updated, reseed };
        });
        if (result.reseed) await this.seedMatches(tenantId, result.updated.id);
        const row = result.updated;
        await this.dispatcher?.invalidate(tenantId, list.id);
        await this.scheduler.sync(tenantId, row);
        return toAutomation(await this.syncHook(tenantId, row));
    }

    /**
     * Manda la automatización a la papelera: deja de correr al instante (se
     * quitan sus horarios, la URL de su webhook responde 404 y sus esperas en
     * curso se cancelan) y restaurarla la vuelve a dejar como estaba.
     */
    async remove(tenantId: number, listIdOrSlug: string, id: number, userId: number | null = null): Promise<{ id: number; name: string }> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const deleted = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.listId !== list.id) return null;
            if (!(await trashRow(tx, 'automations', tenantId, id, userId))) return null;
            await cancelWaitingRuns(tx, tenantId, [id], 'La automatización se movió a la papelera: la espera no siguió.');
            return current;
        });
        if (!deleted) throw notFound(id);
        await this.dispatcher?.invalidate(tenantId, list.id);
        await this.scheduler.remove(id);
        // v0.1.285 — lo que ya no existe no puede seguir "fallando".
        this.incidents?.resolve(tenantId, `automation:${id}`);
        return { id: deleted.id, name: deleted.name };
    }

    /**
     * Contexto de PRUEBA de una acción: un registro real de la lista (el
     * indicado o el último) y las mismas funciones de variables que usa el
     * motor (`|label`, `{{date.today}}` en la zona de la empresa). Lo usan el
     * probador de webhooks y el de correos: lo que se prueba es lo que sale.
     */
    private async sampleContext(tenantId: number, listIdOrSlug: string, recordId?: number, viewer?: AclSubject) {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        // El registro de muestra se lee como QUIEN prueba: sólo uno que su rol
        // alcanza en esta lista y sin los campos que tiene ocultos. Sin esto,
        // probar un correo o un webhook era una forma de leer cualquier
        // registro (y cualquier campo oculto) con sólo poder armar automatizaciones.
        const restricted = viewer !== undefined && viewer.role !== 'admin';
        const hidden = restricted ? hiddenFieldsFor(list.settings, viewer) : new Set<string>();
        const sample = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const fieldRows = (
                await tx
                    .select({ id: fields.id, slug: fields.slug, label: fields.label, type: fields.type, config: fields.config })
                    .from(fields)
                    .where(eq(fields.listId, list.id))
            ).filter((f) => !hidden.has(f.slug));
            if (restricted) {
                const scope = listScopeWhere(list.settings, viewer, 'view');
                const [row] = await tx
                    .select({ id: records.id, data: records.data, createdBy: records.createdBy })
                    .from(records)
                    .where(
                        and(
                            eq(records.tenantId, tenantId),
                            eq(records.listId, list.id),
                            isNull(records.deletedAt),
                            ...(recordId ? [eq(records.id, recordId)] : []),
                            ...(scope ? [scope] : []),
                        ),
                    )
                    .orderBy(desc(records.id))
                    .limit(1);
                const visible = row && listRowInScope(list.settings, viewer, 'view', row) ? row : null;
                const keep = new Set(fieldRows.map((f) => `f${f.id}`));
                return {
                    slugToKey: new Map(fieldRows.map((f) => [f.slug, `f${f.id}`])),
                    fieldsBySlug: new Map(fieldRows.map((f) => [f.slug, { type: f.type, config: f.config, label: f.label }])),
                    record: visible
                        ? {
                              id: visible.id,
                              data: Object.fromEntries(
                                  Object.entries((visible.data ?? {}) as Record<string, unknown>).filter(([k]) => keep.has(k)),
                              ),
                          }
                        : null,
                };
            }
            const where = recordId
                ? and(
                      eq(records.tenantId, tenantId),
                      eq(records.listId, list.id),
                      eq(records.id, recordId),
                      isNull(records.deletedAt),
                  )
                : and(eq(records.tenantId, tenantId), eq(records.listId, list.id), isNull(records.deletedAt));
            const [row] = await tx
                .select({ id: records.id, data: records.data })
                .from(records)
                .where(where)
                .orderBy(desc(records.id))
                .limit(1);
            return {
                slugToKey: new Map(fieldRows.map((f) => [f.slug, `f${f.id}`])),
                fieldsBySlug: new Map(
                    fieldRows.map((f) => [f.slug, { type: f.type, config: f.config, label: f.label }]),
                ),
                record: row ?? null,
            };
        });

        const data = (sample.record?.data ?? {}) as Record<string, unknown>;
        const tz = this.timeZones ? await this.timeZones.orUtc(tenantId) : FALLBACK_TIME_ZONE;
        // v0.1.344 — {{registro.enlace}} / {{registro.qr}} del registro de muestra.
        const link = sample.record ? await recordLinkFor(tenantId, list.slug, sample.record.id) : '';
        const accessor = (token: string): unknown => {
            if (token === 'date.now') return new Date().toISOString().slice(0, 19).replace('T', ' ');
            if (token === 'date.today') return zonedToday(tz);
            const recordToken = recordTokenValue(token, link);
            if (recordToken !== undefined) return recordToken;
            const key = sample.slugToKey.get(token.replace(/^before\./, ''));
            return key !== undefined ? data[key] : undefined;
        };
        // v0.1.178 — el probador resuelve `|label` igual que el motor: lo que
        // se prueba es lo que después sale.
        const merge = (raw: unknown): string =>
            applyMergeTags(
                typeof raw === 'string' ? raw : '',
                accessor,
                sample.record?.id ?? null,
                undefined,
                labelResolverFor(sample.fieldsBySlug),
            );
        const mergeHtml = (raw: unknown): string =>
            applyMergeTags(
                typeof raw === 'string' ? raw : '',
                accessor,
                sample.record?.id ?? null,
                escapeHtml,
                labelResolverFor(sample.fieldsBySlug),
            );
        return { ...sample, list, accessor, merge, mergeHtml, timeZone: tz };
    }

    /**
     * v0.1.265 — Probador de correos (ADR-S34). Arma el correo con el MISMO
     * compositor del motor contra un registro real y, si se pide, lo manda a
     * la casilla de QUIEN prueba (nunca a otra: la prueba no es un canal para
     * mandar correos arbitrarios). Sin `send` sólo devuelve el HTML resuelto
     * — la vista «con datos de un registro» del editor.
     */
    async testEmail(
        tenantId: number,
        listIdOrSlug: string,
        input: EmailTestInput,
        user: { id: number; email: string },
        viewer?: Actor,
    ): Promise<EmailTestResult> {
        const sample = await this.sampleContext(tenantId, listIdOrSlug, input.record_id, viewer);
        const cfg = input.config;
        let composed: ComposedEmail;
        try {
            composed = await this.tenantDb.withTenant(tenantId, (tx) =>
                new EmailComposer().compose(tx, {
                    tenantId,
                    cfg,
                    merge: sample.merge,
                    mergeHtml: sample.mergeHtml,
                    fieldsBySlug: sample.fieldsBySlug,
                    fieldValue: (slug) => sample.accessor(slug),
                    timeZone: sample.timeZone,
                }),
            );
        } catch (err) {
            return {
                subject: '',
                html: null,
                text: null,
                sample_record_id: sample.record?.id ?? null,
                sent_to: null,
                error: err instanceof Error ? err.message : String(err),
                signature_note: null,
            };
        }
        const base = {
            subject: composed.subject,
            html: composed.html ?? null,
            text: composed.text ?? null,
            sample_record_id: sample.record?.id ?? null,
            signature_note: composed.signatureNote ?? null,
        };
        if (!input.send) return { ...base, sent_to: null, error: null };
        if (!this.mail) return { ...base, sent_to: null, error: 'El correo no está disponible en este servidor.' };
        // v0.1.266 — los PDF que adjunta la acción, armados con el registro de
        // ejemplo (si no hay registro, la prueba sale sin adjuntos y lo dice).
        const attachments: MailAttachment[] = [];
        const pdfIds = Array.isArray(cfg.pdf_templates)
            ? [...new Set((cfg.pdf_templates as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 5)
            : [];
        if (pdfIds.length > 0) {
            if (!this.documents || !sample.record) {
                return { ...base, sent_to: null, error: 'Para probar los PDF adjuntos la lista necesita al menos un registro.' };
            }
            try {
                for (const id of pdfIds) {
                    const doc = await this.tenantDb.withTenant(tenantId, (tx) =>
                        this.documents!.renderTemplateInTx(tx, {
                            tenantId,
                            listId: sample.list.id,
                            recordId: sample.record!.id,
                            templateId: id,
                            // El PDF de la prueba, con lo que ve quien prueba.
                            actor: viewer ?? { userId: 0, role: 'admin' },
                            // v0.1.290 — Una prueba no emite números ni congela.
                            assign: false,
                        }),
                    );
                    attachments.push({ filename: doc.filename, contentType: 'application/pdf', contentBase64: doc.buffer.toString('base64') });
                }
            } catch (err) {
                return { ...base, sent_to: null, error: `No se pudo armar el PDF adjunto: ${err instanceof Error ? err.message : String(err)}` };
            }
        }
        const attachedInfo = attachments.map((a) => ({ filename: a.filename, bytes: Math.round((a.contentBase64.length * 3) / 4) }));
        try {
            await this.mail.sendNow({
                ...(attachments.length > 0 ? { attachments } : {}),
                tenantId,
                to: user.email,
                subject: `[Prueba] ${composed.subject || '(sin asunto)'}`,
                ...(composed.html !== undefined ? { html: composed.html } : {}),
                ...(composed.text !== undefined ? { text: composed.text } : {}),
                from: typeof cfg.from_email === 'string' && cfg.from_email ? sample.merge(cfg.from_email) : undefined,
                fromName: typeof cfg.from_name === 'string' && cfg.from_name ? sample.merge(cfg.from_name) : undefined,
            });
            return { ...base, sent_to: user.email, error: null, ...(attachedInfo.length > 0 ? { attachments: attachedInfo } : {}) };
        } catch (err) {
            return { ...base, sent_to: null, error: err instanceof Error ? err.message : String(err) };
        }
    }

    /**
     * Probador de webhooks salientes (v0.1.155). Arma la petición con el MISMO
     * builder que el motor, resolviendo las variables contra un registro real
     * de la lista (el indicado o el último), la ejecuta con el guard anti-SSRF
     * y devuelve lo enviado + lo respondido.
     *
     * Configurar una API ajena (un gateway de WhatsApp, un CRM externo) era
     * escribir a ciegas y esperar a que saltara un registro para ver si
     * funcionaba; ahora se ve el cuerpo exacto y el error exacto en el acto.
     */
    async testWebhook(
        tenantId: number,
        listIdOrSlug: string,
        input: WebhookTestInput,
        viewer?: Actor,
    ): Promise<WebhookTestResult> {
        const sample = await this.sampleContext(tenantId, listIdOrSlug, input.record_id, viewer);
        const { merge, mergeHtml } = sample;

        // v0.1.196 — el probador resuelve la CONEXIÓN igual que el motor: si
        // la acción usa un conector, lo que se prueba lleva su credencial.
        const connectionId = Number((input.config as Record<string, unknown>).connection_id);
        const rawActionKey = (input.config as Record<string, unknown>).action_key;
        const hasActionKey = rawActionKey !== undefined && rawActionKey !== null && String(rawActionKey) !== '';
        let connection: ConnectionParts | null = null;
        try {
            if (Number.isFinite(connectionId) && connectionId > 0) {
                // Probar es USAR la conexión: del equipo, o de quien prueba.
                if (viewer) await this.connectors.assertAttachable(tenantId, viewer.userId, [connectionId]);
                // v0.1.338 (ADR-S87) — el módulo de ESA conexión tiene que estar
                // en el plan (lo mismo que exige el motor al ejecutar).
                const off = await connectionModuleStepError(this.db, tenantId, connectionId);
                if (off) throw new Error(off);
                // Una acción con NOMBRE trae sus partes al resolverla (abajo):
                // por aquí sólo pasa «Llamar webhook externo».
                if (!hasActionKey) connection = await this.connectors.resolveParts(tenantId, connectionId);
            }
        } catch (err) {
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: errorMessageOf(err),
                sample_record_id: sample.record?.id ?? null,
            };
        }

        // v0.1.198 — si la acción es de un CONECTOR con nombre, se compila
        // igual que en el motor y lo que se prueba es la misma petición.
        let cfg: Record<string, unknown> = input.config;
        let mergeForBuild = merge;
        const actionKey = (input.config as Record<string, unknown>).action_key;
        if (actionKey !== undefined && actionKey !== null && String(actionKey) !== '') {
            let resolveError: string | null = null;
            const resolved = await this.connectors
                .resolveAction(tenantId, connectionId, actionKey)
                .catch((err: unknown) => {
                    resolveError = errorMessageOf(err);
                    return null;
                });
            if (!resolved?.action) {
                return {
                    request: { url: '', method: 'POST', headers: {}, body: null },
                    response: null,
                    error: resolved
                        ? `«${resolved.name}» ya no tiene la acción «${String(actionKey)}».`
                        : (resolveError ?? `La conexión #${connectionId} ya no existe.`),
                    sample_record_id: sample.record?.id ?? null,
                };
            }
            const rawValues = ((input.config as Record<string, unknown>).values ?? {}) as Record<string, unknown>;
            // v0.1.203 — una app de la galería: la petición la arma el código
            // de esa app, exactamente como en el motor.
            if (resolved.integration) {
                return this.testIntegration(resolved, rawValues, merge, mergeHtml, sample.record?.id ?? null);
            }
            const call = compileConnectorCall(resolved.action, rawValues, merge);
            if (call.missing.length > 0) {
                return {
                    request: { url: '', method: resolved.action.method, headers: {}, body: null },
                    response: null,
                    error: `Falta completar: ${call.missing.join(', ')}.`,
                    sample_record_id: sample.record?.id ?? null,
                };
            }
            cfg = call.cfg;
            connection = resolved.parts;
            // Los valores ya pasaron por merge en el compilador (ver el motor).
            mergeForBuild = (raw: unknown): string => String(raw ?? '');
        }

        let req;
        try {
            req = buildWebhookRequest(
                cfg,
                mergeForBuild,
                { recordId: sample.record?.id ?? null, listId: sample.list.id },
                connection,
            );
        } catch (err) {
            // P. ej. la conexión no envía su credencial a ese servidor.
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: errorMessageOf(err),
                sample_record_id: sample.record?.id ?? null,
            };
        }
        // Lo que se MUESTRA no puede volver a filtrar la credencial que
        // acabamos de sacar del jsonb: se tapa dondequiera que haya quedado.
        const hide = connection?.redact ?? [];
        const request = {
            url: redactValues(req.url, hide),
            method: req.method,
            headers: connection ? maskHeaders(req.headers, hide) : req.headers,
            body: req.body !== undefined ? redactValues(req.body, hide) : null,
        };
        if (!req.url) {
            return {
                request,
                response: null,
                error: 'Falta la URL del webhook.',
                sample_record_id: sample.record?.id ?? null,
            };
        }
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                body: req.body,
                captureBody: true,
            });
            return {
                request,
                // Si el destino devuelve lo que recibió (un eco), la respuesta
                // no puede traer de vuelta la credencial de la conexión.
                response: { status: res.status, content_type: res.contentType ?? '', body: redactValues(res.body ?? '', hide) },
                error: null,
                sample_record_id: sample.record?.id ?? null,
            };
        } catch (err) {
            // Un destino bloqueado o caído NO es un 500 de nuestra app: es el
            // resultado de la prueba, y el usuario tiene que poder leerlo.
            return {
                request,
                response: null,
                error: redactValues(err instanceof Error ? err.message : String(err), hide),
                sample_record_id: sample.record?.id ?? null,
            };
        }
    }

    /** Prueba de una acción de la galería: arma, ejecuta y revisa la respuesta. */
    private async testIntegration(
        resolved: ResolvedAction,
        rawValues: Record<string, unknown>,
        merge: (raw: unknown) => string,
        mergeHtml: (raw: unknown) => string,
        sampleRecordId: number | null,
    ): Promise<WebhookTestResult> {
        const integ = resolved.integration!;
        const action = resolved.action!;
        const hide = [integ.creds.secret, integ.creds.accessToken].filter((v) => v.length >= 4);
        const compiled = compileIntegrationValues(integ.key, action, rawValues, merge, mergeHtml);
        if (compiled.missing.length > 0) {
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: `Falta completar: ${compiled.missing.join(', ')}.`,
                sample_record_id: sampleRecordId,
            };
        }
        // v0.1.251 — un link de cobro no se "prueba" de verdad: crearía un
        // link real a nombre de la empresa. Se muestra lo que se crearía.
        // v0.1.367 — tampoco una suscripción: le pediría la tarjeta a un cliente real.
        if ((integ.key === 'mercadopago' || integ.key === 'paypal') && action.key === 'create_subscription_link') {
            const v = compiled.values;
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: null,
                // Sin enviar no es un error: se ve en gris («Sin enviar»), no en rojo.
                note: `Así se crearía la suscripción para ${v.payer_email ?? ''}${v.amount ? ` por ${v.amount}` : ' con el valor del plan'}${v.start_date ? `, con el primer cobro el ${v.start_date}` : ''}. Para no pedirle el pago a un cliente real, la prueba no la crea: pruébala con «Suscripción» en un registro.`,
                sample_record_id: sampleRecordId,
            };
        }
        if ((integ.key === 'mercadopago' || integ.key === 'paypal') && action.key === 'manage_subscription') {
            const v = compiled.values;
            const what = { pause: 'pausaría', resume: 'reanudaría', cancel: 'cancelaría', amount: 'cambiaría el valor de' }[v.operation ?? ''] ?? 'cambiaría';
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: null,
                // Sin enviar no es un error: se ve en gris («Sin enviar»), no en rojo.
                note: `Así se ${what} la suscripción del registro${v.operation === 'amount' && v.amount ? ` (a ${v.amount})` : ''}. Para no tocar la suscripción real de un cliente, la prueba no la cambia.`,
                sample_record_id: sampleRecordId,
            };
        }
        if (integ.key === 'mercadopago' || integ.key === 'wompi' || integ.key === 'paypal') {
            const v = compiled.values;
            const currency = integ.key === 'wompi' ? 'COP' : (v.currency || (integ.key === 'paypal' ? 'USD' : 'COP'));
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: null,
                // Sin enviar no es un error: se ve en gris («Sin enviar»), no en rojo.
                note: `Así se crearía el link: «${v.title ?? ''}» por ${v.amount ?? ''} ${currency}${v.payer_email ? ` para ${v.payer_email}` : ''}. Para no generar un cobro real, la prueba no lo envía: pruébalo con «Cobrar» en un registro.`,
                sample_record_id: sampleRecordId,
            };
        }
        // v0.1.366 — reuniones: la prueba no puede mandarle una invitación de
        // verdad al cliente del registro de muestra, ni mover o cancelar una
        // reunión real.
        const meetingKind = meetingActionKind(integ.key, action.key);
        const lacking = missingActionScopes(integ.key, action.key, integ.grantedScope);
        if (lacking.length > 0) {
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: `«${resolved.name}» se conectó antes de que existieran las reuniones y no tiene permiso para el calendario: vuelve a conectarla en Ajustes → Integraciones → ${integ.def.name}.`,
                sample_record_id: sampleRecordId,
            };
        }
        if (meetingKind === 'update' || meetingKind === 'cancel') {
            try {
                const shown = await this.connectors.prepareIntegrationCall(integ.key, action.key, compiled, integ.creds, false);
                return {
                    request: {
                        url: redactValues(shown.url, hide),
                        method: shown.method,
                        headers: maskHeaders(shown.headers, hide),
                        body: shown.body !== undefined ? redactValues(shown.body, hide) : null,
                    },
                    response: null,
                    error: null,
                    sample_record_id: sampleRecordId,
                    note:
                        meetingKind === 'update'
                            ? 'Así se enviaría el cambio. Para no mover una reunión real, la prueba no lo envía: pruébalo con un registro de prueba que tenga su propio evento.'
                            : 'Así se enviaría la cancelación. Para no cancelar una reunión real, la prueba no la envía: pruébala con un registro de prueba que tenga su propio evento.',
                };
            } catch (err) {
                return {
                    request: { url: '', method: 'POST', headers: {}, body: null },
                    response: null,
                    error: err instanceof Error ? err.message : String(err),
                    sample_record_id: sampleRecordId,
                };
            }
        }
        const probe = meetingKind === 'create'
            ? { ...compiled, values: { ...compiled.values, attendees: '', optional_attendees: '' } }
            : compiled;
        let req;
        try {
            req = await this.connectors.prepareIntegrationCall(integ.key, action.key, probe, integ.creds, true);
        } catch (err) {
            return {
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: err instanceof Error ? err.message : String(err),
                sample_record_id: sampleRecordId,
            };
        }
        const request = {
            url: redactValues(req.url, hide),
            method: req.method,
            headers: maskHeaders(req.headers, hide),
            body: req.body !== undefined ? redactValues(req.body, hide) : null,
        };
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                body: req.body,
                captureBody: true,
                // v0.1.384 — Microsoft devuelve el evento ENTERO con la invitación
                // de Teams en HTML: con el tope de 8 KB la respuesta llegaba
                // cortada, no se leía el id y la reunión de prueba no se borraba.
                ...(meetingKind ? { maxCaptureBytes: RESPONSE_BODY_MAX_BYTES } : {}),
            });
            const problem = checkIntegrationResponse(integ.key, res.status, res.body ?? '', action.key);
            let note: string | null = null;
            if (meetingKind === 'create' && !problem) {
                // Se creó SIN invitados para ver que funciona (y el enlace de
                // Teams o Meet): se borra en el acto, así no queda en el calendario.
                // v0.1.384 — antes se espera el enlace de Meet, como en la corrida real.
                const meet = await settleGoogleMeet(meetingResult(integ.key, res.body ?? ''), {
                    integration: integ.key,
                    calendar: compiled.values.calendar ?? '',
                    accessToken: integ.creds.accessToken,
                });
                const video = videoCallNote(integ.key, meet, wantsVideoCall(integ.key, compiled.values));
                let removed = false;
                if (meet) {
                    try {
                        // Sin mensaje: se BORRA (no hay invitados a quienes avisar).
                        const del = await this.connectors.prepareIntegrationCall(
                            integ.key,
                            'cancel_event',
                            { values: { event_id: meet.id, calendar: compiled.values.calendar ?? '' }, lines: {} },
                            integ.creds,
                            false,
                        );
                        const out = await safeWebhookFetch(del.url, { method: del.method, headers: del.headers, captureBody: true, timeoutMs: 10_000 });
                        removed = out.status < 300 || out.status === 404 || out.status === 410;
                    } catch {
                        removed = false;
                    }
                }
                note =
                    'La prueba creó la reunión SIN invitados (a nadie le llegó nada)' +
                    (meet?.enlace ? `, con su enlace: ${meet.enlace}` : video ? ` — ${video}` : meet ? ', sin videollamada' : '') +
                    (removed ? ', y la borró enseguida de tu calendario.' : '. No pudimos borrarla: bórrala de tu calendario.');
            }
            return {
                request,
                response: {
                    status: res.status,
                    content_type: res.contentType ?? '',
                    body: redactValues(res.body ?? '', hide),
                },
                error: problem,
                sample_record_id: sampleRecordId,
                note,
            };
        } catch (err) {
            return {
                request,
                response: null,
                error: redactValues(err instanceof Error ? err.message : String(err), hide),
                sample_record_id: sampleRecordId,
            };
        }
    }

    /** «Restauró la versión del 21/10/2026 14:30» (en el formato de la empresa). */
    private async restoredNote(tenantId: number, automationId: number, versionId: number): Promise<string> {
        const found = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [v] = await tx
                .select({ createdAt: automationVersions.createdAt })
                .from(automationVersions)
                .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, automationId), eq(automationVersions.id, versionId)))
                .limit(1);
            const [t] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
            return { at: v?.createdAt ?? null, settings: (t?.settings ?? {}) as Record<string, unknown> };
        });
        if (!found.at) return 'Restauró una versión anterior';
        const parsed = tenantFormatSchema.safeParse(found.settings.format ?? {});
        const tz = this.timeZones ? await this.timeZones.orUtc(tenantId) : FALLBACK_TIME_ZONE;
        const when = formatEmailFieldValue({ type: 'datetime', config: {} }, found.at.toISOString(), {
            ...(parsed.success ? parsed.data : { number_format: 'comma_dot', date_format: 'ymd', time_format: 'h24' }),
            timezone: tz,
        });
        return `Restauró la versión del ${when}`;
    }

    /**
     * v0.1.110 — resuelve un token de webhook entrante (endpoint público).
     * Devuelve tenant/automation o null (el caller responde 404 opaco).
     */
    async resolveHookToken(
        token: string,
    ): Promise<{ tenantId: number; automationId: number; readOnly: boolean; secretHash: string | null } | null> {
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
        const [row] = await this.db
            .select({
                tenantId: automationHooks.tenantId,
                automationId: automationHooks.automationId,
                secretHash: automationHooks.secretHash,
                status: tenants.status,
                archivedAt: tenants.archivedAt,
                subscriptionEndsAt: tenants.subscriptionEndsAt,
                paidUntil: tenants.paidUntil,
                agencyPausedAt: tenants.agencyPausedAt,
                agency: agencyAccessSql,
                plan: tenants.plan,
                trialEndsAt: tenants.trialEndsAt,
            })
            .from(automationHooks)
            .innerJoin(tenants, eq(tenants.id, automationHooks.tenantId))
            // Papelera: la URL de una automatización borrada responde 404
            // (conexión base: el filtro va a mano) y vuelve al restaurarla.
            .innerJoin(automations, and(eq(automations.id, automationHooks.automationId), isNull(automations.deletedAt)))
            .where(eq(automationHooks.token, token))
            .limit(1);
        if (!row) return null;
        // v0.1.338 (ADR-S87) — plan sin «Automatizaciones»: la URL responde
        // como una desconocida (nada se borra; vuelve al cambiar de plan).
        if (await planModuleOff(this.db, row.tenantId, 'automations')) return null;
        // SEC-34: el estado de la empresa viaja con el token, así el endpoint
        // público rechaza ANTES de capturar o encolar nada.
        return {
            tenantId: row.tenantId,
            automationId: row.automationId,
            // v0.1.338 — pausada también cuenta (no tiene acceso completo).
            readOnly: accessOf(row).state !== 'full',
            secretHash: row.secretHash ?? null,
        };
    }

    /**
     * v0.1.111 — guarda una captura de prueba del webhook entrante (los
     * últimos N payloads recibidos, TTL 24h) para que el editor muestre
     * qué llega y ayude a mapear claves → campos. Best-effort: un fallo de
     * Redis no debe romper la recepción del hook (el caller ya la ignora).
     */
    async captureHookPayload(
        tenantId: number,
        automationId: number,
        payload: Record<string, unknown>,
    ): Promise<void> {
        const key = hookCapturesKey(tenantId, automationId);
        const entry = JSON.stringify({ payload, received_at: new Date().toISOString() });
        await this.captures.lpush(key, entry);
        await this.captures.ltrim(key, 0, HOOK_CAPTURES_MAX - 1);
        await this.captures.expire(key, HOOK_CAPTURES_TTL_S);
    }

    /**
     * v0.1.111 — capturas de prueba del webhook de una automatización
     * (más reciente primero). 404 si la automatización no es del tenant.
     */
    async hookCaptures(tenantId: number, automationId: number, preview?: Record<string, unknown>, viewer?: AclSubject): Promise<HookCapture[]> {
        const auto = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.findById(tx, tenantId, automationId),
        );
        if (!auto) throw notFound(automationId);
        await this.assertSeesWholeList(tenantId, auto.listId, viewer);
        const out = await this.readHookCaptures(tenantId, automationId);
        // v0.1.399 — qué haría el disparador con cada dato (con la config que se
        // está editando, si viene; si no, la guardada).
        if (preview && this.engine && out.length > 0) {
            const rc = readWebhookRecordConfig({ ...(auto.triggerConfig ?? {}), ...preview });
            const matches = await this.engine.previewWebhookRecords(tenantId, auto.listId, rc, out.map((c) => c.payload)).catch((err: unknown) => {
                this.logger.warn(`Vista previa del webhook ${automationId}: ${err instanceof Error ? err.message : String(err)}`);
                return null;
            });
            if (matches) out.forEach((c, i) => (c.match = matches[i]));
        }
        return out;
    }

    private async readHookCaptures(tenantId: number, automationId: number): Promise<HookCapture[]> {
        const raw = await this.captures.lrange(
            hookCapturesKey(tenantId, automationId),
            0,
            HOOK_CAPTURES_MAX - 1,
        );
        const out: HookCapture[] = [];
        for (const item of raw) {
            try {
                const parsed = JSON.parse(item) as HookCapture;
                if (parsed && typeof parsed === 'object' && parsed.payload && typeof parsed.received_at === 'string') {
                    out.push({ payload: parsed.payload, received_at: parsed.received_at });
                }
            } catch {
                // entrada corrupta: se ignora
            }
        }
        return out;
    }

    /**
     * El historial de corridas y los datos que llegaron a un webhook traen
     * valores de CUALQUIER registro de la lista (cambios de campos, correos
     * armados, respuestas): sólo los lee quien ve la lista entera —todos los
     * registros y todos los campos—. Un admin siempre; un rol propio con
     * «automatizaciones» pero con la lista recortada, no.
     */
    private async assertSeesWholeList(tenantId: number, listId: number, viewer?: AclSubject): Promise<void> {
        if (!viewer || viewer.role === 'admin') return;
        const list = await this.lists.get(tenantId, String(listId));
        const perms = effectivePermissions(list.settings, viewer);
        if (perms.view !== 'all' || perms.fields_hidden.length > 0) {
            throw new ForbiddenException({
                code: 'automation_list_forbidden',
                message: 'El historial de esta automatización muestra datos de toda la lista y tu acceso a la lista es parcial. Pídele a un administrador que lo revise.',
                data: { status: 403 },
            });
        }
    }

    /**
     * Una automatización corre como SISTEMA: lee y escribe cualquier registro
     * y cualquier campo de la lista. Por eso armarla, cambiarla, encenderla o
     * leer su configuración (y el resultado de su última corrida) exige ver la
     * lista ENTERA, además de la capacidad «automatizaciones»: si no, un rol
     * con la lista recortada (sólo lo suyo, o con campos ocultos) se mandaba
     * por correo o por webhook justo lo que no puede ver.
     */
    async assertWholeList(tenantId: number, listIdOrSlug: string, viewer?: AclSubject): Promise<void> {
        if (!viewer || viewer.role === 'admin') return;
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const perms = effectivePermissions(list.settings, viewer);
        if (perms.view !== 'all' || perms.fields_hidden.length > 0) {
            throw new ForbiddenException({
                code: 'automation_list_forbidden',
                message: 'Las automatizaciones trabajan con todos los registros y campos de la lista, y tu acceso a esta lista es parcial. Pídele a un administrador que la arme o la revise.',
                data: { status: 403 },
            });
        }
    }

    /** Lo mismo sin lanzar (para quien sólo quiere saber si mostrarlas). */
    async seesWholeList(tenantId: number, listIdOrSlug: string, viewer?: AclSubject): Promise<boolean> {
        return this.assertWholeList(tenantId, listIdOrSlug, viewer).then(
            () => true,
            () => false,
        );
    }

    /** Runs de una automatización por id (sin contexto de lista — la ruta del fork). */
    async runsById(
        tenantId: number,
        automationId: number,
        opts: { cursor?: number; limit?: number },
        viewer?: AclSubject,
    ): Promise<{ data: AutomationRun[]; meta: { next_cursor: string | null } }> {
        const auto = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.findById(tx, tenantId, automationId),
        );
        if (!auto) throw notFound(automationId);
        await this.assertSeesWholeList(tenantId, auto.listId, viewer);
        const limit = Math.min(opts.limit ?? 50, 200);
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.listRuns(tx, tenantId, automationId, { cursor: opts.cursor, limit: limit + 1 }),
        );
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore ? String(page[page.length - 1]!.id) : null;
        const titles = await this.runRecordTitles(tenantId, auto.listId, page);
        return {
            data: page.map((r) => ({ ...toRun(r, auto.listId), record_title: r.recordId !== null ? (titles.get(r.recordId) ?? null) : null })),
            meta: { next_cursor: nextCursor },
        };
    }

    /** v0.1.520 — El nombre de los registros del historial («Registro #24» no dice de quién es). */
    private async runRecordTitles(tenantId: number, listId: number, rows: readonly AutomationRunRow[]): Promise<Map<number, string>> {
        const ids = [...new Set(rows.map((r) => r.recordId).filter((id): id is number => id !== null))];
        if (ids.length === 0) return new Map();
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [list] = await tx
                .select({ settings: listsTable.settings })
                .from(listsTable)
                .where(and(eq(listsTable.tenantId, tenantId), eq(listsTable.id, listId)));
            const fieldRows = await tx
                .select({ id: fields.id, type: fields.type })
                .from(fields)
                .where(and(eq(fields.tenantId, tenantId), eq(fields.listId, listId), isNull(fields.deletedAt)))
                .orderBy(asc(fields.position), asc(fields.id));
            const titleId = resolveTitleFieldId(fieldRows as Array<Pick<Field, 'id' | 'type'>>, (list?.settings ?? {}) as Record<string, unknown>);
            if (titleId === null) return new Map<number, string>();
            const found = await tx
                .select({ id: records.id, title: sql<string | null>`${records.data} ->> ${jsonbKeyForField(titleId)}` })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), eq(records.listId, listId), inArray(records.id, ids), isNull(records.deletedAt)));
            return new Map(found.filter((r) => (r.title ?? '').trim() !== '').map((r) => [r.id, r.title!.trim().slice(0, 200)]));
        });
    }
}

function folderExists(name: string): ConflictException {
    return new ConflictException({ code: 'folder_exists', message: `Ya hay una carpeta «${name}».`, data: { status: 409 } });
}

function folderNotFound(name: string): NotFoundException {
    return new NotFoundException({ code: 'folder_not_found', message: `No hay una carpeta «${name}» en esta lista.`, data: { status: 404 } });
}

function tooManyFolders(): BadRequestException {
    return new BadRequestException({
        code: 'too_many_folders',
        message: `Una lista puede tener hasta ${AUTOMATION_FOLDERS_MAX} carpetas de automatizaciones.`,
        data: { status: 400 },
    });
}

function toAutomation(row: AutomationRow): Automation {
    return {
        id: row.id,
        list_id: row.listId,
        name: row.name,
        description: row.description ?? null,
        trigger_type: row.triggerType,
        trigger_config: row.triggerConfig ?? {},
        actions: row.actions,
        is_active: row.isActive,
        folder: row.folder ?? null,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
    };
}

function toRun(row: AutomationRunRow, listId: number): AutomationRun {
    return {
        id: row.id,
        automation_id: row.automationId,
        list_id: listId,
        record_id: row.recordId,
        status: row.status as AutomationRunStatus,
        actions_log: row.actionsLog,
        error: row.error ?? null,
        started_at: row.startedAt ? row.startedAt.toISOString() : null,
        finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
        created_at: row.createdAt.toISOString(),
        resume_at: row.status === 'waiting' && row.resumeAt ? row.resumeAt.toISOString() : null,
    };
}

/** Las conexiones que nombra una automatización (acciones, ramas y disparador). */
export function connectionIdsOf(actions: unknown, triggerConfig?: unknown): number[] {
    const ids = new Set<number>();
    const add = (raw: unknown): void => {
        const id = Number(raw);
        if (Number.isInteger(id) && id > 0) ids.add(id);
    };
    walkActions(actions, (action) => {
        const cfg = action.config;
        if (cfg !== null && typeof cfg === 'object') add((cfg as Record<string, unknown>).connection_id);
    });
    if (triggerConfig !== null && typeof triggerConfig === 'object') add((triggerConfig as Record<string, unknown>).connection_id);
    return [...ids];
}

/** El mensaje de un error (también el de una excepción de Nest con `{ message }`). */
function errorMessageOf(err: unknown): string {
    const res = (err as { getResponse?: () => unknown } | null)?.getResponse?.();
    if (res !== null && typeof res === 'object' && typeof (res as { message?: unknown }).message === 'string') {
        return (res as { message: string }).message;
    }
    return err instanceof Error ? err.message : String(err);
}

/** v0.1.288 — quién hizo el cambio (para el historial de versiones). */
export interface VersionOpts {
    actorId?: number | null;
    note?: string | null;
}

function hookCapturesKey(tenantId: number, automationId: number): string {
    return `hookcap:${tenantId}:${automationId}`;
}

/** Cuántos días de historial de corridas se conservan. */
export const RUNS_RETENTION_DAYS = 90;

/**
 * Rechaza (400) una automatización a la que le falta lo imprescindible para
 * correr: un «Enviar email» sin «Para», un webhook sin URL, un horario
 * personalizado (cron) inválido… (la lista vive en `automationConfigIssues`,
 * la misma que avisa en el editor). Antes se guardaba ACTIVA y fallaba —o no
 * hacía nada— en silencio.
 */
function assertRunnable(input: Parameters<typeof automationConfigIssues>[0]): void {
    const issues = automationConfigIssues(input);
    if (issues.length === 0) return;
    throw new BadRequestException({
        code: 'automation_incomplete',
        message: issues.length === 1 ? issues[0]!.message : 'A la automatización le falta configurar algunas cosas.',
        data: { status: 400, errors: Object.fromEntries(issues.map((i) => [i.path, i.message])) },
    });
}

/** v0.1.399 — huella del secreto del webhook entrante (lo que se guarda y se compara). */
export function hashHookSecret(secret: string): string {
    return createHash('sha256').update(secret, 'utf8').digest('hex');
}

function notFound(id: number): NotFoundException {
    return new NotFoundException({
        code: 'automation_not_found',
        message: `Automatización ${id} no encontrada`,
        data: { status: 404 },
    });
}

/**
 * v0.1.265 (ADR-S34) — Valida y limpia los diseños de correo de las acciones
 * `send_email` (también dentro de un si/sino): un diseño que no valida se
 * rechaza al GUARDAR (400 con el motivo), no al primer envío; los documentos
 * de texto pasan por la whitelist de `sanitizeRichDoc`.
 */
function normalizeEmailDesigns(actions: unknown, depth = 0): void {
    if (!Array.isArray(actions) || depth > 4) return;
    for (const a of actions) {
        if (!a || typeof a !== 'object') continue;
        const spec = a as { type?: unknown; config?: Record<string, unknown> };
        // v0.1.460 — también en las ramas de «Según el valor de…», el bucle y «Si falla».
        for (const kid of flowChildLists(spec)) normalizeEmailDesigns(kid.actions, depth + 1);
        const cfg = spec.config;
        if (!cfg || typeof cfg !== 'object') continue;
        if (spec.type !== 'send_email' || cfg.body_mode !== 'design') continue;
        const design = parseEmailDesign(cfg.design);
        if (!design) {
            const issue = emailDesignSchema.safeParse(cfg.design);
            const detail = issue.success ? '' : issue.error.issues[0]?.path.join('.') ?? '';
            throw new BadRequestException({
                code: 'invalid_email_design',
                message: `El diseño del correo no es válido${detail ? ` (${detail})` : ''}.`,
                data: { status: 400 },
            });
        }
        cfg.design = design;
    }
}
