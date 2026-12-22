import { AUTOMATION_ACTIVITY_DAYS, type CreateFieldInput, type Field } from '@imagina-base/shared';
import { and, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AuditService } from '../src/audit/audit.service';
import { AutomationActivityService } from '../src/automations/automation-activity.service';
import { AutomationDispatcher, type TriggerEvent } from '../src/automations/automation-dispatcher.service';
import { AutomationEngine } from '../src/automations/automation-engine.service';
import { AutomationsRepository } from '../src/automations/automations.repository';
import { AutomationsService, type HookCaptureStore } from '../src/automations/automations.service';
import { AutomationScheduler } from '../src/automations/automation-scheduler.service';
import { AutomationWaitsService } from '../src/automations/automation-waits.service';
import { loadEnv } from '../src/config/env';
import { ConnectorsService } from '../src/connectors/connectors.service';
import { automationRuns, automations, fields, lists, memberships, records, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { MailService } from '../src/mail/mail.service';
import type { MailMessage, MailTransport } from '../src/mail/mail.types';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { TenantTimeZones } from '../src/tenancy/tenant-time-zone.service';
import { startPostgres, type TestPg } from './helpers/containers';
import { memoryIntegrationApps, memoryOAuthStore } from './helpers/oauth-store';

class NoMail implements MailTransport {
    readonly name = 'none';
    send(_m: MailMessage): Promise<void> {
        return Promise.resolve();
    }
}

const noHooks: HookCaptureStore = {
    lpush: () => Promise.resolve(1),
    ltrim: () => Promise.resolve('OK'),
    expire: () => Promise.resolve(1),
    lrange: () => Promise.resolve([]),
};

type LogEntry = { action: string; status: string; message: string; details?: Record<string, unknown> };
type Step = { type: string; config: Record<string, unknown>; disabled?: boolean; note?: { text: string; by?: string }; condition?: unknown };

/**
 * v0.1.522 — El editor de lienzo: pasos apagados (el motor los salta sin
 * perder su configuración), notas y «Actividad» (por dónde pasaron las corridas).
 */
describe('Lienzo de automatizaciones: pasos apagados y actividad (v0.1.522)', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let listsService: ListsService;
    let fieldsService: FieldsService;
    let recs: RecordsService;
    let autos: AutomationsService;
    let engine: AutomationEngine;
    let waits: AutomationWaitsService;
    let activity: AutomationActivityService;
    let tenantId: number;
    let otherTenant: number;
    let admin: Actor;
    let listId: number;
    let t: Record<string, Field>;

    beforeAll(async () => {
        pg = await startPostgres();
        tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsService = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        const dispatcher = new AutomationDispatcher();
        recs = new RecordsService(tenantDb, new RecordsRepository(), listsService, fieldsService, rt, new ActivityService(tenantDb, new ActivityRepository(), listsService), dispatcher, new RelationsRepository());
        const env = loadEnv({ SECRETS_KEY: 'clave-de-test-32-bytes-o-lo-que-sea', AI_API_KEY: '' });
        const connectors = new ConnectorsService(tenantDb, pg.db, env, memoryOAuthStore(), new AuditService(tenantDb), memoryIntegrationApps());
        const tz = new TenantTimeZones(tenantDb);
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
            tz,
            undefined,
            undefined,
            { get: () => recs } as never,
        );
        autos = new AutomationsService(
            pg.db,
            tenantDb,
            new AutomationsRepository(),
            listsService,
            new AutomationScheduler(),
            noHooks,
            connectors,
            tz,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            engine,
        );
        // Sin cola: las reanudaciones corren en el acto.
        waits = new AutomationWaitsService(pg.db, tenantDb, engine, new AutomationDispatcher(), undefined, tz);
        activity = new AutomationActivityService(tenantDb, listsService);

        const [tn, tn2] = await pg.db.insert(tenants).values([{ slug: 'acme', name: 'Acme', plan: 'enterprise' }, { slug: 'otra', name: 'Otra', plan: 'enterprise' }]).returning();
        tenantId = tn!.id;
        otherTenant = tn2!.id;
        const [u] = await pg.db.insert(users).values({ email: 'ana@acme.test', passwordHash: 'x', name: 'Ana' }).returning();
        admin = { userId: u!.id, role: 'admin' };
        await withTenant(pg.db, tenantId, (tx) => tx.insert(memberships).values({ tenantId, userId: u!.id, role: 'admin' }));
    });

    afterAll(async () => {
        await pg?.stop();
    });

    beforeEach(async () => {
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(automationRuns).where(eq(automationRuns.tenantId, tenantId));
            await tx.delete(automations).where(eq(automations.tenantId, tenantId));
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(fields).where(eq(fields.tenantId, tenantId));
            await tx.delete(lists).where(eq(lists.tenantId, tenantId));
        });
        listId = (await listsService.create(tenantId, { name: 'Pedidos', slug: 'pedidos' })).id;
        const defs: CreateFieldInput[] = [
            { label: 'Nombre', type: 'text', slug: 'nombre' },
            { label: 'Nota', type: 'text', slug: 'nota' },
            { label: 'Resultado', type: 'text', slug: 'resultado' },
        ];
        t = {};
        for (const d of defs) t[d.slug!] = await fieldsService.create(tenantId, 'pedidos', d);
    });

    const k = (slug: string): string => `f${t[slug]!.id}`;
    const set = (slug: string, value: string, extra: Partial<Step> = {}): Step => ({ type: 'update_field', config: { values: { [slug]: value } }, ...extra });
    const ifNamed = (name: string, yes: Step[], no: Step[], extra: Partial<Step> = {}): Step => ({
        type: 'if_else',
        config: { condition: [{ field: 'nombre', op: 'eq', value: name }], then_actions: yes, else_actions: no },
        ...extra,
    });
    const create = (actions: Step[]) => autos.create(tenantId, 'pedidos', { name: 'Prueba', trigger_type: 'record_created', actions: actions as never });
    const fire = async (nombre: string) => {
        const rec = await recs.create(tenantId, admin, 'pedidos', { data: { [k('nombre')]: nombre } });
        await engine.process({ tenantId, listId, recordId: rec.id, trigger: 'record_created', after: rec.data } as TriggerEvent);
        return rec.id;
    };
    const dataOf = async (id: number) => (await recs.get(tenantId, admin, 'pedidos', id)).data;
    const runsOf = async (automationId: number) =>
        (await withTenant(pg.db, tenantId, (tx) => tx.select().from(automationRuns).where(eq(automationRuns.automationId, automationId)))).sort((a, b) => a.id - b.id);

    it('un paso apagado se salta con todo lo de adentro, y el resto sigue', async () => {
        const auto = await create([set('nota', 'uno', { disabled: true }), ifNamed('Ana', [set('nota', 'adentro')], [], { disabled: true }), set('resultado', 'listo')]);
        const id = await fire('Ana');
        const data = await dataOf(id);
        expect(data[k('nota')]).toBeUndefined();
        expect(data[k('resultado')]).toBe('listo');
        const [run] = await runsOf(auto.id);
        expect(run!.status).toBe('success');
        const log = run!.actionsLog as LogEntry[];
        expect(log.map((e) => [e.details?.path, e.status])).toEqual([['0', 'skipped'], ['1', 'skipped'], ['2', 'success']]);
        expect(log[0]!.details).toMatchObject({ disabled: true });
        expect(log[0]!.message).toBe('El paso está apagado.');
    });

    it('«Probar» también lo muestra apagado', async () => {
        await fire('Ana');
        const res = await autos.testRun(tenantId, 'pedidos', { trigger_type: 'record_created', trigger_config: {}, actions: [set('nota', 'uno', { disabled: true }), set('resultado', 'x')] as never, real_steps: [] }, admin);
        expect(res.steps.map((s) => [s.path, s.status])).toEqual([['0', 'skipped'], ['1', 'would_run']]);
    });

    it('un paso apagado puede guardarse a medias; al encenderlo se vuelve a exigir', async () => {
        const auto = await create([{ type: 'send_email', config: {}, disabled: true, note: { text: 'Falta el correo', by: 'Ana' } }, set('nota', 'x')]);
        expect(auto.actions[0]).toMatchObject({ disabled: true, note: { text: 'Falta el correo', by: 'Ana' } });
        await expect(autos.update(tenantId, 'pedidos', auto.id, { actions: [{ type: 'send_email', config: {} }] })).rejects.toThrow();
        // La nota y el apagado quedan en el historial de versiones.
        const [version] = await autos.versions(tenantId, 'pedidos', auto.id);
        expect(version!.actions[0]).toMatchObject({ disabled: true, note: { text: 'Falta el correo' } });
    });

    it('apagar la condición mientras una corrida espera adentro: sigue con lo que viene después', async () => {
        const wait: Step = { type: 'wait', config: { mode: 'duration', amount: 1, unit: 'hours' } };
        const steps = (disabled: boolean) => [ifNamed('Ana', [wait, set('nota', 'adentro')], [], disabled ? { disabled: true } : {}), set('resultado', 'después')];
        const auto = await create(steps(false));
        const id = await fire('Ana');
        expect((await runsOf(auto.id))[0]!.status).toBe('waiting');
        await autos.update(tenantId, 'pedidos', auto.id, { actions: steps(true) as never });
        await withTenant(pg.db, tenantId, (tx) =>
            tx
                .update(automationRuns)
                .set({ resumeAt: new Date(Date.now() - 1000) })
                .where(and(eq(automationRuns.automationId, auto.id), isNotNull(automationRuns.resumeAt))),
        );
        await waits.tick();
        const data = await dataOf(id);
        expect(data[k('nota')]).toBeUndefined();
        expect(data[k('resultado')]).toBe('después');
    });

    it('actividad: corridas por paso y por rama, con fallas, omitidas y en espera', async () => {
        const auto = await create([
            ifNamed('Ana', [set('nota', 'sí')], [{ type: 'wait', config: { mode: 'duration', amount: 1, unit: 'days' } }, set('nota', 'no')]),
            set('resultado', 'fin', { condition: [{ field: 'nombre', op: 'eq', value: 'nadie' }] }),
        ]);
        await fire('Ana');
        await fire('Ana');
        await fire('Beto');
        const a = await activity.activity(tenantId, 'pedidos', auto.id);
        expect(a).toMatchObject({ days: AUTOMATION_ACTIVITY_DAYS, runs: 3, failed: 0, waiting: 1, truncated: false });
        expect(a.branches).toEqual({ '0.then': 2, '0.else': 1 });
        expect(a.steps['0']).toMatchObject({ runs: 3, ok: 3 });
        expect(a.steps['0.then.0']).toMatchObject({ runs: 2, ok: 2, failed: 0, skipped: 0 });
        expect(a.steps['0.else.0']).toMatchObject({ runs: 1, waiting: 1 });
        expect(a.steps['0.else.1']).toBeUndefined();
        expect(a.steps['1']).toEqual({ runs: 2, ok: 0, failed: 0, skipped: 2, waiting: 0 });
    });

    it('actividad: al mover pasos vuelve a contar; al cambiar un texto o apagar uno, no', async () => {
        const auto = await create([set('nota', 'a'), ifNamed('Ana', [], [])]);
        await fire('Ana');
        await autos.update(tenantId, 'pedidos', auto.id, { actions: [set('nota', 'b', { disabled: true }), ifNamed('Ana', [], [])] as never });
        await fire('Ana');
        expect(await activity.activity(tenantId, 'pedidos', auto.id)).toMatchObject({ runs: 2, steps: { '0': { runs: 2, ok: 1, skipped: 1 } } });
        await autos.update(tenantId, 'pedidos', auto.id, { actions: [ifNamed('Ana', [], []), set('nota', 'b')] as never });
        expect(await activity.activity(tenantId, 'pedidos', auto.id)).toMatchObject({ runs: 0, steps: {} });
        await fire('Ana');
        expect(await activity.activity(tenantId, 'pedidos', auto.id)).toMatchObject({ runs: 1 });
    });

    it('actividad: otra empresa u otra lista no la ve', async () => {
        const auto = await create([set('nota', 'a')]);
        await listsService.create(tenantId, { name: 'Otra lista', slug: 'otra-lista' });
        await listsService.create(otherTenant, { name: 'Pedidos', slug: 'pedidos' });
        await expect(activity.activity(tenantId, 'otra-lista', auto.id)).rejects.toThrow('no existe');
        await expect(activity.activity(otherTenant, 'pedidos', auto.id)).rejects.toThrow('no existe');
    });
});
