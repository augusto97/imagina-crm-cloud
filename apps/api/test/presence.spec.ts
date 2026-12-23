import { createAdapter } from '@socket.io/redis-adapter';
import {
    RT_EVENT_PRESENCE_STATE,
    type PresenceAck,
    type PresenceEdit,
    type PresencePerson,
    type PresenceState,
    type PresenceTarget,
    type Role,
} from '@imagina-base/shared';
import { and, eq } from 'drizzle-orm';
import Redis from 'ioredis';
import { Server, type Socket } from 'socket.io';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { currentBillingPolicy, setCurrentBillingPolicy } from '../src/billing/tenant-access';
import { automations, customRoles, dashboards, memberships, plans, recordShares, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { DashboardsService } from '../src/dashboards/dashboards.service';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { AutomationsRepository } from '../src/automations/automations.repository';
import { AutomationsService } from '../src/automations/automations.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { PresenceAccessService } from '../src/realtime/presence/presence-access.service';
import { PRESENCE_BURST, PresenceGateway, takeToken } from '../src/realtime/presence/presence.gateway';
import { PRESENCE_MAX_PLACES, PRESENCE_RECHECK_MS, PresenceService, placeOf, type PresenceSocket } from '../src/realtime/presence/presence.service';
import { PRESENCE_SEAT_TTL_MS } from '../src/realtime/presence/presence.store';
import { RealtimeService } from '../src/realtime/realtime.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, startRedis, type TestPg, type TestRedis } from './helpers/containers';

/** Una pestaña: guarda lo último que le dijeron. */
class Tab implements PresenceSocket {
    connected = true;
    people: PresencePerson[] | null = null;
    emits = 0;
    readonly data: Record<string, unknown>;
    private static n = 0;
    readonly id = `tab-${++Tab.n}`;

    constructor(userId: number, tenantId: number | undefined, extra: Record<string, unknown> = {}) {
        this.data = { userId, tenantId, ...extra };
    }
    emit(event: string, payload: unknown): void {
        if (event !== RT_EVENT_PRESENCE_STATE) return;
        this.emits++;
        this.people = (payload as PresenceState).people;
    }
    names(): string[] {
        return (this.people ?? []).map((p) => p.name);
    }
}

/**
 * ADR-S128 — quién está en la ficha: quién puede entrar, a quién ve, y que
 * funcione con varios procesos y se olvide sola.
 */
describe('Presencia (Postgres + Redis reales)', () => {
    let pg: TestPg;
    let box: TestRedis;
    let redis: Redis;
    const clients: Redis[] = [];
    let access: PresenceAccessService;
    let nodeA: PresenceService;
    let nodeB: PresenceService;
    let gatewayA: PresenceGateway;
    let gatewayB: PresenceGateway;
    let records: RecordsService;
    let lists: ListsService;
    let tenant: number;
    let otherTenant: number;
    let listId: number;
    let recordId: number;
    let nameField: number;
    let costField: number;
    const people: Record<string, number> = {};
    let target: PresenceTarget;
    let admin: Actor;

    async function person(key: string, role: Role, tenantId = tenant): Promise<number> {
        const [u] = await pg.db.insert(users).values({ email: `${key}@presencia.test`, passwordHash: 'x', name: key }).returning();
        await withTenant(pg.db, tenantId, (tx) => tx.insert(memberships).values({ userId: u!.id, tenantId, role }));
        people[key] = u!.id;
        return u!.id;
    }

    /** Un proceso del API: su servidor de sockets con el adaptador de Redis. */
    function node(): { service: PresenceService; gateway: PresenceGateway } {
        const pub = new Redis(box.url);
        const sub = pub.duplicate();
        const own = pub.duplicate();
        clients.push(pub, sub, own);
        const server = new Server();
        server.adapter(createAdapter(pub, sub));
        const service = new PresenceService(own, access);
        const gateway = new PresenceGateway(service);
        gateway.afterInit(server);
        return { service, gateway };
    }

    beforeAll(async () => {
        [pg, box] = await Promise.all([startPostgres(), startRedis()]);
        redis = new Redis(box.url);
        const tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        lists = new ListsService(tenantDb, new ListsRepository(), rt);
        const fields = new FieldsService(tenantDb, new FieldsRepository(), lists, rt);
        records = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            lists,
            fields,
            rt,
            new ActivityService(tenantDb, new ActivityRepository(), lists),
            new AutomationDispatcher(),
            new RelationsRepository(),
        );
        const dashboardsService = new DashboardsService(tenantDb, null as never, records, fields);
        const automationsService = new AutomationsService(pg.db, tenantDb, new AutomationsRepository(), lists, null as never, null as never, null as never);
        access = new PresenceAccessService(tenantDb, records, dashboardsService, automationsService);

        const [t] = await pg.db.insert(tenants).values({ slug: 'presencia', name: 'Presencia' }).returning();
        const [o] = await pg.db.insert(tenants).values({ slug: 'otra', name: 'Otra' }).returning();
        tenant = t!.id;
        otherTenant = o!.id;
        for (const [k, r] of [['Ana', 'admin'], ['Beto', 'manager'], ['Eva', 'admin'], ['Caro', 'agent'], ['Dino', 'viewer'], ['Iris', 'guest'], ['Ivan', 'guest'], ['Leo', 'client']] as const) await person(k, r);
        await person('Ajena', 'admin', otherTenant);
        admin = { userId: people.Ana!, role: 'admin' };

        const list = await lists.create(tenant, { name: 'Clientes' });
        listId = list.id;
        nameField = (await fields.create(tenant, 'clientes', { label: 'Nombre', type: 'text', slug: 'nombre' })).id;
        costField = (await fields.create(tenant, 'clientes', { label: 'Costo', type: 'number', slug: 'costo' })).id;
        recordId = (await records.create(tenant, admin, 'clientes', { data: { [`f${nameField}`]: 'ACME' } })).id;
        // El agente sólo ve lo suyo; quien mira no ve el costo.
        await lists.update(tenant, 'clientes', {
            settings: {
                permissions: {
                    permissions: {
                        agent: { view: 'own', create: true, edit: 'own', delete: 'own', fields_hidden: [] },
                        viewer: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: ['costo'] },
                    },
                },
            },
        } as never);
        await withTenant(pg.db, tenant, (tx) =>
            tx.insert(recordShares).values({ tenantId: tenant, listId, recordId, userId: people.Iris!, level: 'comment', createdBy: people.Beto! }),
        );
        target = { type: 'record', list_id: listId, record_id: recordId };
        ({ service: nodeA, gateway: gatewayA } = node());
        ({ service: nodeB, gateway: gatewayB } = node());
    }, 120_000);

    afterAll(async () => {
        await gatewayA?.onApplicationShutdown();
        await gatewayB?.onApplicationShutdown();
        for (const c of [redis, ...clients]) c?.disconnect();
        await Promise.all([pg?.stop(), box?.stop()]);
    });

    beforeEach(async () => {
        await redis.flushdb();
    });
    const open: Array<[PresenceService, Tab]> = [];
    afterEach(async () => {
        await Promise.all(open.splice(0).map(([n, t]) => n.disconnect(t.id)));
    });

    async function enter(n: PresenceService, who: string, editing: PresenceEdit[] = [], where: PresenceTarget = target, extra: Record<string, unknown> = {}): Promise<{ tab: Tab; ack: PresenceAck }> {
        const tab = new Tab(people[who]!, tenant, extra);
        open.push([n, tab]);
        const ack = await n.enter(tab, where, editing);
        if (ack.people) tab.people = ack.people;
        return { tab, ack };
    }
    const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 4000, interval: 25 });

    // ── Varios procesos ───────────────────────────────────────────────

    it('dos personas en procesos DISTINTOS se ven, y ven lo que edita la otra', async () => {
        const ana = await enter(nodeA, 'Ana');
        expect(ana.ack).toEqual({ ok: true, people: [] });
        const beto = await enter(nodeB, 'Beto', ['description']);
        expect(beto.tab.names()).toEqual(['Ana']);
        await until(() => expect(ana.tab.people).toEqual([{ user_id: people.Beto, name: 'Beto', guest: false, editing: ['description'] }]));

        await nodeB.enter(beto.tab, target, [nameField]);
        await until(() => expect(ana.tab.people?.[0]?.editing).toEqual([nameField]));

        // La segunda pestaña de Beto no cuenta dos veces, ni al irse una.
        const again = await enter(nodeA, 'Beto');
        expect(ana.tab.names()).toEqual(['Beto']);
        expect(again.tab.names()).toEqual(['Ana']);
        await nodeA.leave(again.tab, target);
        await nodeB.disconnect(beto.tab.id);
        await until(() => expect(ana.tab.people).toEqual([]));
        expect(await redis.hlen(`pres:${placeOf(tenant, target)}`)).toBe(1);
    });

    it('si un proceso muere de golpe, lo suyo vence solo y los demás dejan de verlo', async () => {
        const ana = await enter(nodeA, 'Ana');
        await enter(nodeB, 'Beto');
        await until(() => expect(ana.tab.names()).toEqual(['Beto']));
        // nodeB no vuelve a latir: su entrada vence y nodeA lo nota en su latido.
        await nodeA.beat(Date.now() + PRESENCE_SEAT_TTL_MS - 5_000);
        expect(ana.tab.names()).toEqual(['Beto']);
        await nodeA.beat(Date.now() + PRESENCE_SEAT_TTL_MS + 5_000);
        expect(ana.tab.people).toEqual([]);
        // El hash también vence entero: no queda nada que limpiar.
        const ttl = await redis.ttl(`pres:${placeOf(tenant, target)}`);
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(90);
    });

    it('un latido sin cambios no manda nada', async () => {
        const ana = await enter(nodeA, 'Ana');
        await enter(nodeA, 'Beto');
        await until(() => expect(ana.tab.names()).toEqual(['Beto']));
        const before = ana.tab.emits;
        await nodeA.beat();
        await nodeB.beat();
        expect(ana.tab.emits).toBe(before);
    });

    it('sin Redis, al menos se ven los del mismo proceso', async () => {
        const broken = new PresenceService(
            { hgetall: () => Promise.reject(new Error('caído')), hdel: () => Promise.reject(new Error('caído')), multi: () => { throw new Error('caído'); } } as never,
            access,
        );
        await enter(broken, 'Ana');
        const beto = await enter(broken, 'Beto');
        expect(beto.ack).toMatchObject({ ok: true });
        expect(beto.tab.names()).toEqual(['Ana']);
    });

    it('si se cierra mientras se comprueba el permiso, no queda contado', async () => {
        const tab = new Tab(people.Beto!, tenant);
        const pending = nodeA.enter(tab, target, []);
        tab.connected = false;
        await nodeA.disconnect(tab.id);
        expect(await pending).toEqual({ ok: false });
        expect(await redis.exists(`pres:${placeOf(tenant, target)}`)).toBe(0);
    });

    // ── Quién entra y a quién ve ──────────────────────────────────────

    it('quien no puede ver el registro no entra (y nadie se entera)', async () => {
        const ana = await enter(nodeA, 'Ana');
        // Caro (agente) sólo ve lo suyo; Leo es cliente del portal; Ivan, un
        // invitado sin este registro.
        for (const who of ['Caro', 'Leo', 'Ivan']) expect((await enter(nodeA, who)).ack).toEqual({ ok: false });
        // De otra empresa, aunque diga que está en ésta.
        const ajena = new Tab(people.Ajena!, tenant);
        expect(await nodeA.enter(ajena, target, [])).toEqual({ ok: false });
        // Sin haber entrado a una empresa.
        expect(await nodeA.enter(new Tab(people.Ana!, undefined), target, [])).toEqual({ ok: false });
        // Un registro que no existe, o de otra lista.
        expect((await enter(nodeA, 'Beto', [], { type: 'record', list_id: listId, record_id: recordId + 999 })).ack).toEqual({ ok: false });
        expect((await enter(nodeA, 'Beto', [], { type: 'record', list_id: listId + 999, record_id: recordId })).ack).toEqual({ ok: false });
        expect(ana.tab.people).toEqual([]);
        expect(await redis.hlen(`pres:${placeOf(tenant, target)}`)).toBe(1);
    });

    it('un agente entra en lo suyo, y sólo ahí', async () => {
        const caro: Actor = { userId: people.Caro!, role: 'agent' };
        const own = await records.create(tenant, caro, 'clientes', { data: { [`f${nameField}`]: 'De Caro' } });
        const mine: PresenceTarget = { type: 'record', list_id: listId, record_id: own.id };
        const inside = await enter(nodeA, 'Caro', [nameField], mine);
        expect(inside.ack.ok).toBe(true);
        expect((await enter(nodeB, 'Ana', [], mine)).tab.people?.[0]).toMatchObject({ name: 'Caro', editing: [nameField] });
    });

    it('un campo oculto para quien mira no se le revela, y nadie dice que edita lo que no puede', async () => {
        await enter(nodeA, 'Ana', [nameField, costField]);
        const dino = await enter(nodeA, 'Dino', [nameField, 'description']);
        expect(dino.tab.people?.[0]?.editing).toEqual([nameField]);
        // Dino sólo mira: lo que dice que edita se descarta. Un id que no es de
        // la lista, también.
        const beto = await enter(nodeB, 'Beto', [nameField, 999_999, 'content']);
        expect(beto.tab.people).toEqual([
            { user_id: people.Ana, name: 'Ana', guest: false, editing: [nameField, costField].sort((a, b) => String(a).localeCompare(String(b))) },
            { user_id: people.Dino, name: 'Dino', guest: false, editing: [] },
        ]);
        await until(() => expect(dino.tab.people?.find((p) => p.name === 'Beto')?.editing).toEqual([nameField]));
    });

    it('la persona invitada: el equipo la ve; ella sólo ve a quien le compartió el registro', async () => {
        const ana = await enter(nodeA, 'Ana');
        const iris = await enter(nodeB, 'Iris', ['description']);
        // «Comentar» no es editar: no se anuncia que edita.
        await until(() => expect(ana.tab.people).toEqual([{ user_id: people.Iris, name: 'Iris', guest: true, editing: [] }]));
        expect(iris.tab.people).toEqual([]);
        await enter(nodeA, 'Beto'); // quien se lo compartió
        await until(() => expect(iris.tab.names()).toEqual(['Beto']));
        expect((await enter(nodeB, 'Iris', [], { type: 'dashboard', dashboard_id: 1 })).ack).toEqual({ ok: false });
    });

    it('soporte dentro de una cuenta mira sin anunciarse como esa persona', async () => {
        const ana = await enter(nodeA, 'Ana');
        const support = await enter(nodeB, 'Beto', ['description'], target, { impersonated: true });
        expect(support.tab.names()).toEqual(['Ana']);
        await nodeA.beat();
        await nodeB.beat();
        expect(ana.tab.people).toEqual([]);
    });

    it('si le quitan el acceso con la ficha abierta, sale sola', async () => {
        const ana = await enter(nodeA, 'Ana');
        const beto = await enter(nodeA, 'Beto');
        await until(() => expect(ana.tab.names()).toEqual(['Beto']));
        const mine = and(eq(memberships.tenantId, tenant), eq(memberships.userId, people.Beto!));
        await withTenant(pg.db, tenant, (tx) => tx.update(memberships).set({ role: 'client' }).where(mine));
        try {
            await nodeA.beat(Date.now() + PRESENCE_RECHECK_MS + 1);
            expect(beto.tab.people).toEqual([]);
            await until(() => expect(ana.tab.people).toEqual([]));
        } finally {
            await withTenant(pg.db, tenant, (tx) => tx.update(memberships).set({ role: 'manager' }).where(mine));
        }
    });

    it('cuenta desactivada, empresa pausada o rol propio sin el permiso: no entra', async () => {
        await pg.db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, people.Beto!));
        expect((await enter(nodeA, 'Beto')).ack).toEqual({ ok: false });
        await pg.db.update(users).set({ disabledAt: null }).where(eq(users.id, people.Beto!));

        // En sólo lectura se está, pero nadie «edita»; con la prueba terminada, no se abre.
        await pg.db.update(tenants).set({ archivedAt: new Date() }).where(eq(tenants.id, tenant));
        const reading = await enter(nodeA, 'Beto', [nameField, 'description']);
        expect((await enter(nodeA, 'Ana')).tab.people?.[0]).toMatchObject({ name: 'Beto', editing: [] });
        await nodeA.disconnect(reading.tab.id);
        const policy = currentBillingPolicy();
        setCurrentBillingPolicy({ ...policy, on_end: 'lock' });
        await pg.db.update(tenants).set({ archivedAt: null, plan: 'trial', trialEndsAt: new Date(0) }).where(eq(tenants.id, tenant));
        expect((await enter(nodeA, 'Beto')).ack).toEqual({ ok: false });
        await pg.db.update(tenants).set({ trialEndsAt: null }).where(eq(tenants.id, tenant));
        setCurrentBillingPolicy(policy);

        const [role] = await withTenant(pg.db, tenant, (tx) =>
            tx.insert(customRoles).values({ tenantId: tenant, name: 'Sólo tableros', baseRole: 'manager', capabilities: ['view_dashboards'] } as never).returning(),
        );
        const mine = and(eq(memberships.tenantId, tenant), eq(memberships.userId, people.Beto!));
        await withTenant(pg.db, tenant, (tx) => tx.update(memberships).set({ customRoleId: role!.id }).where(mine));
        expect((await enter(nodeA, 'Beto')).ack).toEqual({ ok: false });
        await withTenant(pg.db, tenant, (tx) => tx.update(memberships).set({ customRoleId: null }).where(mine));
        expect((await enter(nodeA, 'Beto')).ack.ok).toBe(true);
    });

    // ── Tableros y automatizaciones ───────────────────────────────────

    it('tablero y automatización: sólo quien los maneja', async () => {
        const [dash] = await withTenant(pg.db, tenant, (tx) => tx.insert(dashboards).values({ tenantId: tenant, name: 'Ventas', createdBy: people.Beto! } as never).returning());
        const [auto] = await withTenant(pg.db, tenant, (tx) =>
            tx.insert(automations).values({ tenantId: tenant, listId, name: 'Avisar', triggerType: 'record_created', actions: [] } as never).returning(),
        );
        const board: PresenceTarget = { type: 'dashboard', dashboard_id: dash!.id };
        const flow: PresenceTarget = { type: 'automation', list_id: listId, automation_id: auto!.id };
        for (const [where, other, out] of [[board, 'Beto', []], [flow, 'Eva', ['Beto']]] as Array<[PresenceTarget, string, string[]]>) {
            const ana = await enter(nodeA, 'Ana', ['content'], where);
            expect(ana.ack.ok).toBe(true);
            const second = await enter(nodeB, other, [nameField, 'description'], where);
            expect(second.tab.people?.[0]).toMatchObject({ name: 'Ana', editing: ['content'] });
            await until(() => expect(ana.tab.people?.[0]).toMatchObject({ name: other, editing: [] }));
            for (const who of ['Dino', 'Iris', 'Leo', ...out]) expect((await enter(nodeA, who, [], where)).ack).toEqual({ ok: false });
        }
        // Un tablero ajeno (lo cambia su creador o un administrador).
        const [hers] = await withTenant(pg.db, tenant, (tx) => tx.insert(dashboards).values({ tenantId: tenant, name: 'De Ana', createdBy: people.Ana! } as never).returning());
        expect((await enter(nodeA, 'Beto', [], { type: 'dashboard', dashboard_id: hers!.id })).ack).toEqual({ ok: false });
        // Una automatización de OTRA lista no se abre con ésta.
        expect((await enter(nodeA, 'Ana', [], { ...flow, list_id: listId + 1 })).ack).toEqual({ ok: false });
        // Sin el módulo en el plan, tampoco.
        await pg.db.update(plans).set({ disabledModules: ['automations'] } as never);
        expect((await enter(nodeA, 'Ana', [], flow)).ack).toEqual({ ok: false });
        await pg.db.update(plans).set({ disabledModules: [] } as never);
    });

    // ── Límites ───────────────────────────────────────────────────────

    it('una conexión no puede estar en más lugares de la cuenta', async () => {
        const tab = new Tab(people.Ana!, tenant);
        open.push([nodeA, tab]);
        const extra = await Promise.all(Array.from({ length: PRESENCE_MAX_PLACES }, () => records.create(tenant, admin, 'clientes', { data: { [`f${nameField}`]: 'x' } })));
        for (const r of extra) expect((await nodeA.enter(tab, { type: 'record', list_id: listId, record_id: r.id }, [])).ok).toBe(true);
        expect(await nodeA.enter(tab, target, [])).toEqual({ ok: false });
        await nodeA.leave(tab, { type: 'record', list_id: listId, record_id: extra[0]!.id });
        expect((await nodeA.enter(tab, target, [])).ok).toBe(true);
    });

    it('límite de mensajes por conexión: se frena la ráfaga y se repone con el tiempo', async () => {
        const data: Record<string, unknown> = {};
        const now = 1_000_000;
        expect(Array.from({ length: PRESENCE_BURST + 5 }, () => takeToken(data, now)).filter(Boolean)).toHaveLength(PRESENCE_BURST);
        expect(takeToken(data, now + 100)).toBe(false);
        expect(takeToken(data, now + 1000)).toBe(true);

        const tab = new Tab(people.Ana!, tenant);
        open.push([nodeA, tab]);
        const socket = tab as unknown as Socket;
        const acks: PresenceAck[] = [];
        for (let i = 0; i < PRESENCE_BURST + 10; i++) acks.push(await gatewayA.onEnter(socket, { target, editing: [] }));
        expect(acks[0]).toMatchObject({ ok: true });
        expect(acks.at(-1)).toEqual({ ok: false, busy: true });
        // Irse siempre se puede; lo que no tiene forma de mensaje, no.
        expect(await gatewayA.onLeave(socket, { target })).toEqual({ ok: true });
        expect(await gatewayA.onLeave(socket, 'basura')).toEqual({ ok: false });
        expect(await redis.exists(`pres:${placeOf(tenant, target)}`)).toBe(0);
        expect(await gatewayB.onEnter(new Tab(people.Ana!, tenant) as unknown as Socket, { target: { type: 'record' } })).toEqual({ ok: false });
    });

    it('al apagarse un proceso, lo suyo se quita al momento', async () => {
        const third = node();
        const ana = await enter(nodeA, 'Ana');
        await enter(third.service, 'Beto');
        await until(() => expect(ana.tab.names()).toEqual(['Beto']));
        await third.gateway.onApplicationShutdown();
        await until(() => expect(ana.tab.people).toEqual([]));
    });
});
