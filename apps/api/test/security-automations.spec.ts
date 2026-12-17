import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AUTOMATION_MAX_STEPS, createAutomationSchema, type ActionSpec } from '@imagina-base/shared';
import { Queue, Worker } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import IORedis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AggregateService } from '../src/aggregate/aggregate.service';
import { AuditService } from '../src/audit/audit.service';
import { AutomationDispatcher, type TriggerEvent } from '../src/automations/automation-dispatcher.service';
import { AutomationEngine } from '../src/automations/automation-engine.service';
import { AutomationsRepository } from '../src/automations/automations.repository';
import { TenantRunSlots, runWithTenantSlot, slotDeferMs } from '../src/automations/tenant-run-slots';
import { loadEnv } from '../src/config/env';
import { connectionParts, maskHeaders } from '../src/connectors/connection-parts';
import { ConnectorsService } from '../src/connectors/connectors.service';
import { automationRuns, automations, connections, fields as fieldsTable, memberships, tenants, users, webhookDeliveries, webhookSubscriptions } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { EventWebhookHub } from '../src/event-webhooks/event-hub';
import { EventWebhooksService, runFairPool, webhookFairShare } from '../src/event-webhooks/event-webhooks.service';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { IncidentHub } from '../src/incidents/incident-hub';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { MailService } from '../src/mail/mail.service';
import type { MailMessage, MailTransport } from '../src/mail/mail.types';
import { ProposalsHooksService, proposalEventDedupId } from '../src/proposals/proposals-hooks.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { TenantTimeZones } from '../src/tenancy/tenant-time-zone.service';
import { startPostgres, startRedis, type TestPg, type TestRedis } from './helpers/containers';
import { memoryIntegrationApps, memoryOAuthStore } from './helpers/oauth-store';

class NoMail implements MailTransport {
    readonly name = 'none';
    send(_m: MailMessage): Promise<void> {
        return Promise.resolve();
    }
}

const KEY = 'clave-de-test-32-bytes-o-lo-que-sea';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Auditoría de seguridad — paquete B: automatizaciones, colas y secretos.
 * Con Postgres y Redis reales y un servidor HTTP local.
 */
describe('Seguridad (paquete B) — automatizaciones, colas y secretos', () => {
    let pg: TestPg;
    let rd: TestRedis;
    let redis: IORedis;
    let tenantDb: TenantDb;
    let listsService: ListsService;
    let fieldsService: FieldsService;
    let recs: RecordsService;
    let engine: AutomationEngine;
    let connectors: ConnectorsService;
    let tenantId: number;
    let otherTenantId: number;
    let adminId: number;
    let admin: Actor;
    let listId: number;
    let server: Server;
    let base: string;
    const hits: Record<string, number> = {};
    const seenHeaders: IncomingHttpHeaders[] = [];

    beforeAll(async () => {
        process.env.DEV_ALLOW_PRIVATE_EGRESS = '1';
        // /ok → 200; /fail → 500; /slow → 200 a los 1,2 s. Guarda las cabeceras que llegan.
        server = createServer((req, res) => {
            req.resume();
            req.on('end', () => {
                const path = (req.url ?? '').split('?')[0]!;
                hits[path] = (hits[path] ?? 0) + 1;
                seenHeaders.push(req.headers);
                const reply = () => {
                    res.writeHead(path === '/fail' ? 500 : 200, { 'content-type': 'application/json' });
                    res.end(JSON.stringify({ ok: path !== '/fail' }));
                };
                if (path === '/slow') setTimeout(reply, 1200);
                else reply();
            });
        });
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        [pg, rd] = await Promise.all([startPostgres(), startRedis()]);
        redis = new IORedis(rd.url, { maxRetriesPerRequest: 1 });
        tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsService = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        const dispatcher = new AutomationDispatcher();
        recs = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            listsService,
            fieldsService,
            rt,
            new ActivityService(tenantDb, new ActivityRepository(), listsService),
            dispatcher,
            new RelationsRepository(),
        );
        connectors = new ConnectorsService(tenantDb, pg.db, loadEnv({ SECRETS_KEY: KEY }), memoryOAuthStore(), new AuditService(tenantDb), memoryIntegrationApps(KEY));
        engine = new AutomationEngine(
            tenantDb,
            new AutomationsRepository(),
            new FieldsRepository(),
            new RecordsRepository(),
            new RelationsRepository(),
            new MailService(loadEnv(), new NoMail()),
            connectors,
            undefined,
            dispatcher,
            undefined,
            undefined,
            new TenantTimeZones(tenantDb),
            undefined,
            undefined,
            { get: () => recs } as never,
        );
        engine.retryDelay = () => 5;

        const [tn] = await pg.db.insert(tenants).values({ slug: 'seg-b', name: 'Seguridad B', plan: 'enterprise' }).returning();
        const [ot] = await pg.db.insert(tenants).values({ slug: 'seg-b-otra', name: 'Otra', plan: 'enterprise' }).returning();
        tenantId = tn!.id;
        otherTenantId = ot!.id;
        const [u] = await pg.db.insert(users).values({ email: 'ana@segb.test', passwordHash: 'x', name: 'Ana' }).returning();
        adminId = u!.id;
        admin = { userId: adminId, role: 'admin' };
        await withTenant(pg.db, tenantId, (tx) => tx.insert(memberships).values({ tenantId, userId: adminId, role: 'admin' }));
        await withTenant(pg.db, otherTenantId, (tx) => tx.insert(memberships).values({ tenantId: otherTenantId, userId: adminId, role: 'admin' }));
        listId = (await listsService.create(tenantId, { name: 'Pedidos', slug: 'pedidos' })).id;
        await fieldsService.create(tenantId, 'pedidos', { label: 'Nombre', type: 'text', slug: 'nombre' });
    });

    afterAll(async () => {
        delete process.env.DEV_ALLOW_PRIVATE_EGRESS;
        redis?.disconnect();
        await new Promise<void>((r) => server.close(() => r()));
        await Promise.all([pg?.stop(), rd?.stop()]);
    });

    beforeEach(() => {
        for (const k of Object.keys(hits)) delete hits[k];
        seenHeaders.length = 0;
    });

    // ── 1. Tope de pasos y presupuesto por corrida ─────────────────────────

    describe('automatizaciones: tope de pasos y presupuesto de cada corrida', () => {
        const hook = (path: string, extra: Partial<ActionSpec> = {}): ActionSpec => ({ type: 'call_webhook', config: { url: `${base}${path}`, method: 'POST' }, ...extra });

        /** Guarda la automatización DIRECTO en la base (como una vieja, sin pasar por el tope al guardar) y la corre. */
        const runWith = async (actions: ActionSpec[], limits: Partial<AutomationEngine['runLimits']>) => {
            const saved = { ...engine.runLimits };
            engine.runLimits = { ...saved, ...limits };
            try {
                const auto = await withTenant(pg.db, tenantId, (tx) =>
                    new AutomationsRepository().insert(tx, { tenantId, listId, name: 'Prueba', triggerType: 'record_created', triggerConfig: {}, actions, isActive: true }),
                );
                const rec = await recs.create(tenantId, admin, 'pedidos', { data: {} });
                const event: TriggerEvent = { tenantId, listId, recordId: rec.id, trigger: 'record_created', after: rec.data };
                await engine.process(event);
                await withTenant(pg.db, tenantId, (tx) => tx.update(automations).set({ isActive: false }).where(eq(automations.id, auto.id)));
                const [run] = await withTenant(pg.db, tenantId, (tx) => tx.select().from(automationRuns).where(eq(automationRuns.automationId, auto.id)));
                return run!;
            } finally {
                engine.runLimits = saved;
            }
        };

        it('al guardar: más de 100 pasos (contando los anidados) se rechaza con el motivo', () => {
            const many = Array.from({ length: 60 }, () => hook('/ok'));
            const parsed = createAutomationSchema.safeParse({
                name: 'Gigante',
                trigger_type: 'record_created',
                actions: [{ type: 'if_else', config: { then_actions: many, else_actions: many } }],
            });
            expect(parsed.success).toBe(false);
            expect(parsed.error?.issues[0]?.message).toMatch(new RegExp(`máximo es ${AUTOMATION_MAX_STEPS}`));
        });

        it('una vieja con más pasos que el tope sigue corriendo, pero se corta en el máximo de llamadas', async () => {
            const actions = Array.from({ length: AUTOMATION_MAX_STEPS + 20 }, () => hook('/ok', { on_error: { mode: 'continue' } }));
            const run = await runWith(actions, { http: 3 });
            expect(hits['/ok']).toBe(3);
            // «Si falla: seguir» no se traga el corte del presupuesto.
            expect(run.status).toBe('failed');
            expect(run.error).toMatch(/máximo de 3 llamadas a otros servicios/);
        });

        it('se corta en el máximo de pasos ejecutados', async () => {
            const run = await runWith([hook('/ok'), hook('/ok'), hook('/ok'), hook('/ok'), hook('/ok')], { steps: 2 });
            expect(hits['/ok']).toBe(2);
            expect(run.status).toBe('failed');
            expect(run.error).toMatch(/máximo de 2 pasos ejecutados/);
        });

        it('cada reintento cuenta como otra llamada', async () => {
            const run = await runWith([hook('/fail', { on_error: { mode: 'retry', retries: 3, if_still_fails: 'continue' } })], { http: 2 });
            expect(hits['/fail']).toBe(2);
            expect(run.status).toBe('failed');
            expect(run.error).toMatch(/máximo de 2 llamadas/);
        });

        it('los pasos dentro de un si/sino también cuentan y el corte detiene los de afuera', async () => {
            const run = await runWith(
                [{ type: 'if_else', config: { condition: [], then_actions: [hook('/ok'), hook('/ok')], else_actions: [hook('/ok'), hook('/ok')] } }, hook('/ok'), hook('/ok')],
                { http: 2 },
            );
            expect(hits['/ok']).toBe(2);
            expect(run.status).toBe('failed');
        });

        it('se corta al pasar el tiempo máximo de la corrida', async () => {
            const run = await runWith([hook('/slow'), hook('/slow'), hook('/slow')], { ms: 1000 });
            expect(hits['/slow']).toBe(1);
            expect(run.status).toBe('failed');
            expect(run.error).toMatch(/más de 1 segundo corriendo/);
        });
    });

    // ── 2. Cupos por empresa en el worker de automatizaciones ──────────────

    describe('cola de automatizaciones: cupos por empresa', () => {
        it('a lo sumo `cap` tareas por empresa; el cupo se libera al terminar o al vencer', async () => {
            await redis.flushall();
            let now = 1_000_000;
            const slots = new TenantRunSlots(redis, 2, 60_000, () => now);
            expect(await slots.acquire(7, 'a')).toBe(true);
            expect(await slots.acquire(7, 'b')).toBe(true);
            expect(await slots.acquire(7, 'c')).toBe(false);
            // Otra empresa no se ve afectada.
            expect(await slots.acquire(8, 'x')).toBe(true);
            // Tomar de nuevo el propio cupo (una tarea repetida tras un corte) no cuenta doble.
            expect(await slots.acquire(7, 'a')).toBe(true);
            await slots.release(7, 'a');
            expect(await slots.acquire(7, 'c')).toBe(true);
            // Un proceso caído no deja a la empresa castigada: el arriendo vence.
            expect(await slots.acquire(7, 'd')).toBe(false);
            now += 61_000;
            expect(await slots.acquire(7, 'd')).toBe(true);
        });

        it('la fila de espera despierta primero a la que más esperó', async () => {
            await redis.flushall();
            let now = 5_000;
            const slots = new TenantRunSlots(redis, 1, 60_000, () => now);
            await slots.park(3, 'j1');
            now += 10;
            await slots.park(3, 'j2');
            await slots.park(3, 'j1'); // repetida: conserva su lugar
            expect(await slots.nextWaiting(3)).toBe('j1');
            // Tomar cupo la saca de la fila.
            expect(await slots.acquire(3, 'j2')).toBe(true);
            expect(await slots.nextWaiting(3)).toBeNull();
        });

        it('la demora crece con cada vuelta y tiene techo', () => {
            const mid = () => 0.5;
            expect(slotDeferMs(1, mid)).toBe(1000);
            expect(slotDeferMs(2, mid)).toBe(2000);
            expect(slotDeferMs(4, mid)).toBe(8000);
            expect(slotDeferMs(50, mid)).toBe(120_000);
        });

        it('con BullMQ: una empresa con muchas tareas no ocupa todos los lugares y las demás pasan', async () => {
            await redis.flushall();
            const conn = () => new IORedis(rd.url, { maxRetriesPerRequest: null });
            const qConn = conn();
            const wConn = conn();
            const sConn = conn();
            const queue = new Queue('sec-b-slots', { connection: qConn });
            const slots = new TenantRunSlots(sConn, 2);
            const active = new Map<number, number>();
            const maxActive = new Map<number, number>();
            const finished: Array<{ tenantId: number; at: number }> = [];
            const worker = new Worker(
                'sec-b-slots',
                (job, token) =>
                    runWithTenantSlot(slots, queue, job, token, async () => {
                        const t = (job.data as { tenantId: number }).tenantId;
                        active.set(t, (active.get(t) ?? 0) + 1);
                        maxActive.set(t, Math.max(maxActive.get(t) ?? 0, active.get(t)!));
                        await sleep(t === 1 ? 400 : 50);
                        active.set(t, active.get(t)! - 1);
                        finished.push({ tenantId: t, at: Date.now() });
                    }),
                { connection: wConn, concurrency: 6 },
            );
            try {
                for (let i = 0; i < 6; i++) await queue.add('event', { tenantId: 1, i });
                await sleep(50);
                for (let i = 0; i < 2; i++) await queue.add('event', { tenantId: 2, i });
                const deadline = Date.now() + 30_000;
                while (finished.length < 8 && Date.now() < deadline) await sleep(50);
                expect(finished).toHaveLength(8);
                expect(maxActive.get(1)).toBeLessThanOrEqual(2);
                // Las de la empresa 2 no esperaron a que terminara la fila de la 1.
                const lastOf1 = Math.max(...finished.filter((f) => f.tenantId === 1).map((f) => f.at));
                const lastOf2 = Math.max(...finished.filter((f) => f.tenantId === 2).map((f) => f.at));
                expect(lastOf2).toBeLessThan(lastOf1);
            } finally {
                await worker.close();
                await queue.obliterate({ force: true }).catch(() => undefined);
                await queue.close();
                for (const c of [qConn, wConn, sConn]) c.disconnect();
            }
        }, 40_000);
    });

    // ── 3. Webhooks de eventos: turnos entre empresas ──────────────────────

    describe('webhooks de eventos: turnos entre empresas', () => {
        it('el reparto respeta el tope por empresa y deja pasar a las demás', async () => {
            const items = [...Array.from({ length: 6 }, (_, i) => ({ k: 1, i })), { k: 2, i: 0 }, { k: 3, i: 0 }];
            const active = new Map<number, number>();
            const max = new Map<number, number>();
            const started: number[] = [];
            await runFairPool(items, (x) => x.k, 3, 2, async (x) => {
                started.push(x.k);
                active.set(x.k, (active.get(x.k) ?? 0) + 1);
                max.set(x.k, Math.max(max.get(x.k) ?? 0, active.get(x.k)!));
                await sleep(x.k === 1 ? 60 : 5);
                active.set(x.k, active.get(x.k)! - 1);
            });
            expect(started).toHaveLength(8);
            expect(max.get(1)).toBe(2);
            // Las empresas 2 y 3 arrancan entre las primeras tres, no detrás de las seis de la 1.
            expect(started.slice(0, 3).sort()).toEqual([1, 1, 2]);
            expect(started.indexOf(3)).toBeLessThan(4);
            await runFairPool([], () => 0, 3, 2, async () => undefined);
        });

        it('la parte de cada empresa depende de cuántas están esperando', () => {
            expect(webhookFairShare(1)).toEqual({ inFlight: 8, claim: 9 });
            expect(webhookFairShare(2)).toEqual({ inFlight: 4, claim: 5 });
            expect(webhookFairShare(4)).toEqual({ inFlight: 2, claim: 3 });
            expect(webhookFairShare(50)).toEqual({ inFlight: 2, claim: 3 });
        });

        it('cada vuelta toma pocas por empresa, la más vieja de cada una primero', async () => {
            const hub = new EventWebhookHub();
            const svc = new EventWebhooksService(loadEnv({ SECRETS_KEY: KEY }), pg.db, tenantDb, hub, listsService, fieldsService, recs, new AuditService(tenantDb), new IncidentHub(), redis as never);
            const subOf = async (t: number) =>
                (
                    await pg.db
                        .insert(webhookSubscriptions)
                        .values({ tenantId: t, name: 'n', url: `${base}/ok`, events: ['record.created'], secretEnc: 'x', secretHint: 'xxxx', createdBy: adminId })
                        .returning()
                )[0]!.id;
            const subA = await subOf(tenantId);
            const subB = await subOf(otherTenantId);
            const old = new Date(Date.now() - 10 * 60_000);
            const recent = new Date(Date.now() - 60_000);
            await pg.db.insert(webhookDeliveries).values(
                Array.from({ length: 10 }, (_, i) => ({
                    tenantId,
                    subscriptionId: subA,
                    eventId: `evt_a${i}`,
                    event: 'record.created',
                    status: 'pending',
                    nextAttemptAt: new Date(old.getTime() + i * 1000),
                })),
            );
            await pg.db.insert(webhookDeliveries).values({ tenantId: otherTenantId, subscriptionId: subB, eventId: 'evt_b0', event: 'record.created', status: 'pending', nextAttemptAt: recent });
            try {
                // Dos empresas esperando: cada una tiene su parte (4 a la vez, 5 por vuelta).
                const claimed = await svc.claimDue();
                const ofA = claimed.filter((d) => d.tenantId === tenantId);
                expect(ofA).toHaveLength(webhookFairShare(2).claim);
                expect(claimed.filter((d) => d.tenantId === otherTenantId)).toHaveLength(1);
                // La primera de cada empresa va antes que la segunda de cualquiera.
                expect(claimed.slice(0, 2).map((d) => d.eventId).sort()).toEqual(['evt_a0', 'evt_b0']);
                // Lo tomado queda con plazo: otra vuelta no lo vuelve a tomar; sola, la empresa usa más lugares.
                const again = await svc.claimDue();
                expect(again.map((d) => d.eventId)).toEqual(['evt_a5', 'evt_a6', 'evt_a7', 'evt_a8', 'evt_a9']);
            } finally {
                await pg.db.delete(webhookSubscriptions).where(sql`${webhookSubscriptions.id} IN (${subA}, ${subB})`);
            }
        });
    });

    // ── 4. Avisos de Proposals: sin repetir por una cabecera sin firmar ────

    describe('avisos de Proposals', () => {
        const SECRET = 'secreto-de-proposals';
        const signed = (body: unknown) => {
            const raw = JSON.stringify(body);
            return { raw, sig: `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` };
        };
        const event = (eventId?: string) => ({
            event: 'proposal.signed',
            ...(eventId !== undefined ? { event_id: eventId } : {}),
            data: { proposal: { id: 41, hash: 'h', status: 'signed' } },
        });

        /** El servicio con lo justo: la conexión, la firma, Redis real y un despachador que cuenta. */
        const makeService = () => {
            const chain = (result: unknown): unknown =>
                new Proxy(() => undefined, {
                    get: (_t, prop) => (prop === 'then' ? (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok) : () => chain(result)),
                    apply: () => chain(result),
                });
            // La conexión (con el token de la dirección) y una automatización «Cuando pasa algo en Proposals».
            const connRows = [{ provider: 'imagina_proposals', config: { proposals_hook: { token: 'tok-hook' } }, secrets: {} }];
            const autoRows = [{ id: 9, listId, config: { match_field: 'propuesta' } }];
            const fakeTenantDb = {
                withTenant: (_t: number, fn: (tx: unknown) => unknown) => fn({ select: () => ({ from: (table: unknown) => chain(table === connections ? connRows : autoRows) }) }),
            };
            const fakeDb = { select: () => chain([{ disabled: [] }]) };
            const sent: unknown[] = [];
            const svc = new ProposalsHooksService(
                fakeTenantDb as never,
                fakeDb as never,
                loadEnv({ SECRETS_KEY: KEY }),
                redis as never,
                { integrationCredsFor: async () => ({ creds: { signingSecret: SECRET, fields: { site_url: 'https://propuestas.test' } } }) } as never,
                { dispatchProposalEvent: (d: unknown) => (sent.push(d), true) } as never,
            );
            return { svc, sent };
        };

        it('el id para no repetir sale sólo del cuerpo firmado', () => {
            expect(proposalEventDedupId({ event_id: 'evt_1' })).toBe('evt_1');
            expect(proposalEventDedupId({ event_id: '  ' })).toBeNull();
            expect(proposalEventDedupId({ event_id: 'x'.repeat(201) })).toBeNull();
        });

        it('reenviar un aviso capturado con otra cabecera X-Imp-Event-Id no lo vuelve a correr', async () => {
            await redis.flushall();
            const { svc, sent } = makeService();
            const { raw, sig } = signed(event('evt-firmado-1'));
            const first = await svc.receive(tenantId, 5, 'tok-hook', { 'x-imp-signature': sig, 'x-imp-event-id': 'uno' }, raw);
            expect(first.dispatched).toBe(1);
            const replay = await svc.receive(tenantId, 5, 'tok-hook', { 'x-imp-signature': sig, 'x-imp-event-id': 'otro-distinto' }, raw);
            expect(replay.dispatched).toBe(0);
            expect(sent).toHaveLength(1);
        });

        it('un aviso firmado sin event_id se rechaza', async () => {
            const { svc, sent } = makeService();
            const { raw, sig } = signed(event());
            await expect(svc.receive(tenantId, 5, 'tok-hook', { 'x-imp-signature': sig, 'x-imp-event-id': 'cabecera' }, raw)).rejects.toMatchObject({
                response: { code: 'missing_event_id' },
            });
            expect(sent).toHaveLength(0);
        });
    });

    // ── 5. Secretos en las cabeceras que se muestran ───────────────────────

    describe('secretos en las cabeceras que se muestran', () => {
        it('una conexión «por cabecera» no muestra su token en ninguna cabecera', () => {
            const token = 'tok-por-cabecera-998877';
            const parts = connectionParts(
                { baseUrl: 'https://api.vendor.test', authType: 'header', authKey: 'X-Custom-Key', headers: [{ key: 'X-Eco', value: `Bearer ${token}` }], queryParams: [] },
                { token },
            );
            const shown = maskHeaders(parts.headers, parts.redact);
            expect(JSON.stringify(shown)).not.toContain(token);
            expect(shown['x-custom-key']).toBe('••••8877');
            // Por nombre, aunque no se sepa el secreto.
            expect(maskHeaders({ 'x-api-key': 'abcdefgh1234', Authorization: 'Bearer zzzzyyyy' })).toEqual({ 'x-api-key': '••••1234', Authorization: 'Bearer ••••yyyy' });
        });

        it('«Probar» una conexión guardada sin credencial nueva ignora el cambio de modo y de cabecera', async () => {
            const stored = 'tok-guardado-55667788';
            const dto = await connectors.create(tenantId, adminId, 'admin', {
                provider: 'http',
                name: 'Vendor',
                base_url: base,
                auth_type: 'bearer',
                auth_key: '',
                headers: [],
                query_params: [],
                actions: [],
                visibility: 'workspace',
                token: stored,
            } as never);
            const draft = { connection_id: dto.id, provider: 'http', name: 'Vendor', base_url: '', headers: [], query_params: [], actions: [], visibility: 'workspace', path: '/ok', method: 'GET' };
            const res = await connectors.test(tenantId, adminId, 'admin', { ...draft, auth_type: 'header', auth_key: 'x-filtrar' } as never);
            expect(res.ok).toBe(true);
            expect(JSON.stringify(res)).not.toContain(stored);
            expect(res.sent_headers['x-filtrar']).toBeUndefined();
            expect(res.sent_headers.authorization).toBe('Bearer ••••7788');
            // Salió con el modo GUARDADO.
            expect(seenHeaders.at(-1)?.authorization).toBe(`Bearer ${stored}`);
            expect(seenHeaders.at(-1)?.['x-filtrar']).toBeUndefined();

            // Con una credencial NUEVA se prueba ésa, con el modo del formulario (y se muestra tapada).
            const fresh = 'tok-nuevo-11223344';
            const res2 = await connectors.test(tenantId, adminId, 'admin', { ...draft, auth_type: 'header', auth_key: 'x-clave', token: fresh } as never);
            expect(res2.sent_headers['x-clave']).toBe('••••3344');
            expect(seenHeaders.at(-1)?.['x-clave']).toBe(fresh);
            expect(seenHeaders.at(-1)?.authorization).toBeUndefined();
            expect(JSON.stringify(res2)).not.toContain(stored);
        });
    });

    // ── 6. Slugs con nombres de JavaScript ─────────────────────────────────

    describe('campos llamados `constructor`', () => {
        it('el pie de la tabla de un campo `constructor` (de antes) suma en su lugar, no en el Object global', async () => {
            const field = await fieldsService.create(tenantId, 'pedidos', { label: 'Monto', type: 'number', slug: 'monto_viejo' });
            await withTenant(pg.db, tenantId, (tx) => tx.update(fieldsTable).set({ slug: 'constructor' }).where(eq(fieldsTable.id, field.id)));
            await recs.create(tenantId, admin, 'pedidos', { data: { [`f${field.id}`]: 7 } });
            await recs.create(tenantId, admin, 'pedidos', { data: { [`f${field.id}`]: 5 } });
            const agg = new AggregateService(tenantDb, listsService, fieldsService);
            const out = await agg.footer(tenantId, 'pedidos', { fieldIds: [field.id] });
            expect(Object.prototype.hasOwnProperty.call(out.totals, 'constructor')).toBe(true);
            const slug: string = 'constructor';
            expect(out.totals[slug]?.sum).toBe(12);
            expect((Object as unknown as Record<string, unknown>).sum).toBeUndefined();
            // El campo viejo se sigue editando con su slug (el editor lo manda sin cambiar).
            const edited = await fieldsService.update(tenantId, 'pedidos', String(field.id), { label: 'Monto total', slug: 'constructor' });
            expect(edited.slug).toBe('constructor');
        });

        it('un campo nuevo «Constructor» recibe otro slug y no se puede renombrar a `constructor`', async () => {
            const auto = await fieldsService.create(tenantId, 'pedidos', { label: 'Constructor', type: 'text' });
            expect(auto.slug).toBe('campo_constructor');
            // Por dentro (una importación que pide el slug) tampoco queda así.
            const asked = await fieldsService.create(tenantId, 'pedidos', { label: 'Prototype', type: 'text', slug: 'prototype' });
            expect(asked.slug).toBe('campo_prototype');
            await expect(fieldsService.update(tenantId, 'pedidos', String(auto.id), { slug: 'prototype' })).rejects.toMatchObject({ response: { code: 'slug_reserved' } });
        });
    });
});
