import {
    FALLBACK_TIME_ZONE,
    matchesSearchPlan,
    parseSearch,
    planSearch,
    type Field,
    type GlobalSearchHit,
} from '@imagina-base/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AggregateService } from '../src/aggregate/aggregate.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { memberships, records, teams, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import type { GuestShare } from '../src/lists/list-acl';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordSearchService } from '../src/records/record-search.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

/**
 * Buscar encuentra lo que se VE: opciones por su etiqueta, personas y equipos
 * por su nombre, números y fechas como los escribe la empresa, el ID
 * automático y el número del registro — en «Buscar…» de la lista (y todo lo
 * que lo usa) y en el buscador de arriba, sin filtrar nada oculto.
 */
describe('búsqueda por lo que se ve (Postgres real)', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let lists: ListsService;
    let fieldsSvc: FieldsService;
    let recs: RecordsService;
    let agg: AggregateService;
    let search: RecordSearchService;
    let tenantId: number;
    let ana: number; // admin
    let lucia: number; // agente
    let vera: number; // sólo lectura
    let gus: number; // invitado
    let cli: number; // cliente del portal
    let ventas: number; // equipo
    const f: Record<string, Field> = {};
    const id: Record<string, number> = {};
    let facturas: number;

    const admin = (): Actor => ({ userId: ana, role: 'admin' });
    const viewer = (): Actor => ({ userId: vera, role: 'viewer' });
    const key = (s: string): string => `f${f[s]!.id}`;
    const nameOf = (n: number): string => Object.keys(id).find((k) => id[k] === n) ?? `#${n}`;
    const inList = async (q: string, who: Actor = admin()): Promise<string[]> =>
        (await recs.list(tenantId, who, 'facturas', { search: q, limit: 100, sort_dir: 'asc' } as never)).data.map((r) => nameOf(r.id)).sort();
    const above = (q: string, who: Actor = admin()): Promise<GlobalSearchHit[]> => search.search(tenantId, who, { q, limit: 20 });
    const aboveNames = async (q: string, who: Actor = admin()): Promise<string[]> => (await above(q, who)).map((h) => nameOf(h.record_id)).sort();
    const why = async (q: string, name: string, who: Actor = admin()): Promise<string[]> =>
        ((await above(q, who)).find((h) => h.record_id === id[name])?.matches ?? []).map((m) => `${m.label}: ${m.value}`.replace(/\s/g, ' '));

    beforeAll(async () => {
        pg = await startPostgres();
        tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        lists = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsSvc = new FieldsService(tenantDb, new FieldsRepository(), lists, rt);
        recs = new RecordsService(
            tenantDb, new RecordsRepository(), lists, fieldsSvc, rt, new ActivityService(tenantDb, new ActivityRepository(), lists),
            new AutomationDispatcher(), new RelationsRepository(),
        );
        agg = new AggregateService(tenantDb, lists, fieldsSvc);
        search = new RecordSearchService(tenantDb);
        const [t] = await pg.db
            .insert(tenants)
            .values({ slug: 'acme', name: 'ACME', settings: { format: { number_format: 'dot_comma', date_format: 'dmy', time_format: 'h24', timezone: 'America/Bogota' } } })
            .returning();
        tenantId = t!.id;
        const people = await pg.db
            .insert(users)
            .values([
                { email: 'ana@t.local', name: 'Ana Pérez', passwordHash: 'x' },
                { email: 'lucia@t.local', name: 'Lucía Gómez', passwordHash: 'x' },
                { email: 'vera@t.local', name: 'Vera Ruiz', passwordHash: 'x' },
                { email: 'gus@fuera.local', name: 'Gustavo Fuera', passwordHash: 'x' },
                { email: 'portal@cliente.local', name: 'Zulma Portal', passwordHash: 'x' },
            ])
            .returning();
        [ana, lucia, vera, gus, cli] = people.map((u) => u.id) as [number, number, number, number, number];
        const now = new Date();
        await pg.db.insert(memberships).values([
            { tenantId, userId: ana, role: 'admin', joinedAt: now },
            { tenantId, userId: lucia, role: 'agent', joinedAt: now },
            { tenantId, userId: vera, role: 'viewer', joinedAt: now },
            { tenantId, userId: gus, role: 'guest', joinedAt: now },
            { tenantId, userId: cli, role: 'client', joinedAt: now },
        ]);
        ventas = await withTenant(pg.db, tenantId, async (tx) => {
            const [team] = await tx.insert(teams).values({ tenantId, name: 'Soporte Técnico' }).returning();
            return team!.id;
        });

        facturas = (await lists.create(tenantId, { name: 'Facturas' })).id;
        const add = async (slug: string, label: string, type: string, config: Record<string, unknown> = {}): Promise<void> => {
            f[slug] = await fieldsSvc.create(tenantId, 'facturas', { label, type, slug, config } as never);
        };
        await add('cliente', 'Cliente', 'text');
        await add('estado', 'Estado', 'select', { options: [{ value: 'st_1', label: 'Pagada' }, { value: 'st_2', label: 'Por cobrar' }, { value: 'st_3', label: 'Anulada' }] });
        await add('etiquetas', 'Etiquetas', 'multi_select', { options: [{ value: 't1', label: 'Vía rápida' }, { value: 't2', label: 'Zona Norte' }] });
        await add('responsable', 'Responsable', 'user');
        await add('equipo', 'Equipo', 'team', { multiple: true });
        await add('monto', 'Monto', 'currency', { currency: 'COP', precision: 0 });
        await add('avance', 'Avance', 'percent');
        await add('vence', 'Vence', 'date');
        await add('visita', 'Visita', 'datetime');
        await add('codigo', 'Código', 'autonumber', { prefix: 'TCK' });
        await add('nota', 'Nota', 'long_text');

        const make = async (name: string, who: Actor, data: Record<string, unknown>): Promise<void> => {
            const body = Object.fromEntries(Object.entries(data).map(([k, v]) => [key(k), v]));
            id[name] = (await recs.create(tenantId, who, 'facturas', { data: body })).id;
        };
        await make('acme', admin(), {
            cliente: 'Acme S.A.', estado: 'st_1', etiquetas: ['t1', 't2'], responsable: lucia, equipo: [ventas], monto: 1_500_000, avance: 45,
            // 15 de marzo a las 10:30 p. m. en Bogotá: en UTC ya es el 16.
            vence: '2026-03-15', visita: '2026-03-16T03:30:00.000Z', nota: 'zeta reservada',
        });
        await make('beta', { userId: lucia, role: 'agent' }, { cliente: 'Beta Ltda', estado: 'st_2', responsable: ana, monto: 2_000_000, avance: 100, vence: '2026-04-02', visita: '2026-03-16T10:00:00-05:00' });
        await make('gama', admin(), { cliente: 'Gama pagada tarde', estado: 'st_3', etiquetas: ['t2'], monto: 1500, vence: '2025-03-15' });
        // Un cliente del portal no se elige como responsable desde la app: queda de datos viejos.
        await withTenant(pg.db, tenantId, (tx) => tx.update(records).set({ data: sql`data || jsonb_build_object(${key('responsable')}::text, ${cli}::int)` }).where(eq(records.id, id.gama!)));
    });

    afterAll(async () => {
        await pg?.stop();
    });

    it.each<[string, string[]]>([
        // Opciones por su etiqueta, sin tildes ni mayúsculas (el valor guardado no se busca).
        ['PAGADA', ['acme', 'gama']],
        ['via rapida', ['acme']],
        ['norte', ['acme', 'gama']],
        ['st_1', []],
        // Personas y equipos por su nombre.
        ['lucia', ['acme']],
        ['gómez', ['acme']],
        ['tecnico', ['acme']],
        // Montos y porcentajes como los escribe la empresa.
        ['1.500.000', ['acme']],
        ['1500000', ['acme']],
        ['$ 1.500.000', ['acme']],
        ['1 500 000', ['acme']],
        ['1.500', ['gama']],
        ['1.500.001', []],
        ['45%', ['acme']],
        // Fechas; la fecha y hora, en el reloj de la empresa.
        ['15/03/2026', ['acme']],
        ['2026-03-15', ['acme']],
        ['15/3', ['acme', 'gama']],
        ['marzo 2026', ['acme', 'beta']],
        ['16/03/2026', ['beta']],
        ['16 de marzo', ['beta']],
        ['15/03/2026 22:30', ['acme']],
        // El ID automático, con y sin ceros.
        ['TCK-0002', ['beta']],
        ['tck-2', ['beta']],
        // Varias cosas a la vez: cada una en algún campo.
        ['lucía pagada', ['acme']],
        ['acme 1.500.000', ['acme']],
        ['beta 1.500.000', []],
        ['norte 15/3 anulada', ['gama']],
        // Y lo de siempre.
        ['zeta', ['acme']],
        ["'; drop table records; --", []],
    ])('en la lista, «%s»', async (q, expected) => {
        expect(await inList(q)).toEqual(expected);
    });

    it('el número del registro: «#28» sólo ese, «28» también', async () => {
        expect(await inList(`#${id.beta}`)).toEqual(['beta']);
        expect(await inList(String(id.beta))).toContain('beta');
        expect(await inList('#999999')).toEqual([]);
    });

    it('el SQL y la búsqueda en el navegador dan LO MISMO (listas chicas y grandes)', async () => {
        const rows = await withTenant(pg.db, tenantId, (tx) => tx.select().from(records).where(eq(records.listId, facturas)));
        const fields = await fieldsSvc.list(tenantId, 'facturas');
        const names = {
            users: [{ id: ana, name: 'Ana Pérez' }, { id: lucia, name: 'Lucía Gómez' }, { id: vera, name: 'Vera Ruiz' }, { id: gus, name: 'Gustavo Fuera' }, { id: cli, name: 'Zulma Portal' }],
            teams: [{ id: ventas, name: 'Soporte Técnico' }],
        };
        for (const q of [
            'pagada', 'a', 'por cobrar', 'norte rapida', 'ana', 'zulma', 'soporte', '1.500', '1500', '2.000.000', '1,5', '45 %', '45', '100', '15/03/2026', '15/3', '15 marzo',
            'marzo 2026', 'abril de 2026', '2026', '2026-03', '16/3 beta', '15/03/2026 22:30', 'tck-1', 'tck', '0001', `#${id.acme}`, String(id.gama), 'ltda 2.000.000', 'gama pagada', '@', 'nada de nada',
        ]) {
            const plan = planSearch(parseSearch(q, { numberFormat: 'dot_comma', dateFormat: 'dmy', timeZone: 'America/Bogota' }), fields, { names, timeZone: 'America/Bogota' });
            const inMemory = rows
                .filter((r) => matchesSearchPlan(plan, { id: r.id, value: (fid) => (r.data as Record<string, unknown>)[`f${fid}`], description: r.descriptionText }))
                .map((r) => nameOf(r.id))
                .sort();
            expect(await inList(q), q).toEqual(inMemory);
        }
    });

    it('lo que usa la misma búsqueda la entiende igual: total, pie, agrupado, tablero y edición masiva', async () => {
        const q = 'marzo 2026';
        const page = await recs.list(tenantId, admin(), 'facturas', { search: q, limit: 1, page: 1, sort_dir: 'asc' } as never);
        expect(page.meta.total).toBe(2);
        const foot = await agg.footer(tenantId, 'facturas', { fieldIds: [f.monto!.id], search: q, viewer: admin() });
        expect(foot.totals.monto).toMatchObject({ sum: 3_500_000 });
        const byState = await agg.run(tenantId, 'facturas', { metric: 'count', group_by_field_id: f.estado!.id } as never, { viewer: admin(), search: 'lucia' });
        expect(JSON.stringify(byState)).toContain('st_1');
        expect(JSON.stringify(byState)).not.toContain('st_2');
        const board = await agg.boardStats(tenantId, 'facturas', { groupFieldId: f.estado!.id, search: '15/3', viewer: admin() } as never);
        expect(board.total.count).toBe(2);
        const bulk = await recs.bulkRows(tenantId, admin(), 'facturas', { search: 'pagada 1.500.000' } as never, 100);
        expect(bulk.rows.map((r) => r.id)).toEqual([id.acme]);
    });

    it('arriba: los mismos hallazgos, diciendo en qué campo y con el valor ya escrito', async () => {
        expect(await aboveNames('pagada')).toEqual(['acme', 'gama']);
        expect(await why('pagada', 'acme')).toEqual(['Estado: Pagada']);
        expect(await why('pagada', 'gama')).toEqual([]); // lo dice el título
        expect(await why('1500000', 'acme')).toEqual(['Monto: $ 1.500.000']);
        expect(await why('lucia', 'acme')).toEqual(['Responsable: Lucía Gómez']);
        expect(await why('soporte', 'acme')).toEqual(['Equipo: Soporte Técnico']);
        expect(await why('norte', 'acme')).toEqual(['Etiquetas: Vía rápida, Zona Norte']);
        expect(await why('15/03/2026', 'acme')).toEqual(['Vence: 15/03/2026']);
        expect(await why('16/03/2026', 'beta')).toEqual(['Visita: 16/03/2026 10:00']);
        expect(await why('acme lucía 45%', 'acme')).toEqual(['Responsable: Lucía Gómez', 'Avance: 45 %']);
        expect(await why(`#${id.beta}`, 'beta')).toEqual([`Registro: #${id.beta}`]);
        // Las notas largas no llenan el buscador de arriba (sí las ve el de la lista).
        expect(await aboveNames('zeta')).toEqual([]);
        // Una pestaña abierta de antes lee `match`.
        expect((await above('lucia'))[0]!.match).toBe('Lucía Gómez');
    });

    it('arriba: primero el título o el ID exactos, después lo que empieza así, después lo que coincide por otro campo', async () => {
        await lists.create(tenantId, { name: 'Notas' });
        const titulo = await fieldsSvc.create(tenantId, 'notas', { label: 'Título', type: 'text', slug: 'titulo' });
        const otra = await fieldsSvc.create(tenantId, 'notas', { label: 'Otra', type: 'text', slug: 'otra' });
        const add = async (name: string, t: string, o = ''): Promise<void> => {
            id[name] = (await recs.create(tenantId, admin(), 'notas', { data: { [`f${titulo.id}`]: t, [`f${otra.id}`]: o } })).id;
        };
        await add('exacta', 'Órdenes');
        await add('empieza', 'Ordenes de compra');
        await add('contiene', 'Libro de órdenes');
        await add('otro_campo', 'Aparte', 'ver órdenes');
        await add('cita', 'Hablar de TCK-0001');
        expect((await above('ordenes')).map((h) => nameOf(h.record_id))).toEqual(['exacta', 'empieza', 'contiene', 'otro_campo']);
        expect((await above('tck-1')).map((h) => nameOf(h.record_id))).toEqual(['acme', 'cita']);
        expect((await above(`#${id.empieza}`)).map((h) => nameOf(h.record_id))).toEqual(['empieza']);
    });

    it('un campo oculto para su rol no participa ni se nombra, por ningún camino', async () => {
        await lists.updatePermissions(tenantId, 'facturas', {
            permissions: { viewer: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: ['estado', 'responsable', 'monto', 'vence', 'equipo', 'codigo'] } },
        });
        for (const q of ['por cobrar', 'lucia', '1.500.000', '02/04/2026', 'soporte', 'tck-1', 'anulada']) {
            expect(await inList(q, viewer()), q).toEqual([]);
            expect((await above(q, viewer())).filter((h) => h.list_id === facturas), q).toEqual([]);
        }
        // «marzo 2026» sigue encontrando por la visita, que sí ve; y no menciona el vencimiento.
        expect(await inList('marzo 2026', viewer())).toEqual(['acme', 'beta']);
        expect(await why('marzo 2026', 'acme', viewer())).toEqual(['Visita: 15/03/2026 22:30']);
        const foot = await agg.footer(tenantId, 'facturas', { fieldIds: [f.avance!.id], search: 'por cobrar', viewer: viewer() });
        expect(foot.totals.avance).toMatchObject({ count: 0 });
        await expect(recs.bulkRows(tenantId, viewer(), 'facturas', { search: '1.500.000' } as never, 100, 'delete')).resolves.toMatchObject({ total: 0 });
    });

    it('con el título oculto, la lista entra por lo que sí ve y sin mostrar el título', async () => {
        await lists.updatePermissions(tenantId, 'facturas', {
            permissions: { viewer: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: ['cliente'] } },
        });
        expect(await aboveNames('acme', viewer())).toEqual([]);
        const hits = await above('tck-1', viewer());
        expect(hits.map((h) => [h.record_id, h.title])).toEqual([[id.acme, ''], [id.cita, 'Hablar de TCK-0001']]);
        expect(hits[0]!.matches).toEqual([{ label: 'Código', value: 'TCK-0001' }]);
    });

    it('el nombre de un cliente del portal sólo lo busca quien administra las listas', async () => {
        await lists.updatePermissions(tenantId, 'facturas', {
            permissions: { viewer: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: [] } },
        });
        expect(await inList('zulma')).toEqual(['gama']);
        expect(await inList('zulma', viewer())).toEqual([]);
        expect(await aboveNames('zulma', viewer())).toEqual([]);
        // Una persona del equipo sí.
        expect(await inList('lucia', viewer())).toEqual(['acme']);
    });

    it('el alcance manda: un agente encuentra lo suyo y lo de sus equipos', async () => {
        const agent: Actor = { userId: vera, role: 'agent', teamIds: [ventas] };
        await lists.updatePermissions(tenantId, 'facturas', {
            permissions: { agent: { view: 'assigned', create: true, edit: 'assigned', delete: 'none', fields_hidden: [] } },
            assignment_team_field_id: f.equipo!.id,
        } as never);
        expect(await inList('marzo 2026', agent)).toEqual(['acme']);
        expect(await aboveNames('marzo 2026', agent)).toEqual(['acme']);
        expect(await aboveNames('marzo 2026', { ...agent, teamIds: [] })).toEqual([]);
        // Ni el número del registro abre lo que no ve.
        expect(await aboveNames(`#${id.beta}`, agent)).toEqual([]);
        expect(await inList(`#${id.beta}`, agent)).toEqual([]);
    });

    it('un invitado busca sólo en lo que le compartieron, y ni los equipos ni otros invitados existen para él', async () => {
        const share: GuestShare = { listId: facturas, level: 'view', by: admin() };
        const guest: Actor = { userId: gus, role: 'guest', shares: new Map([[id.acme!, share]]) };
        expect(await inList('marzo 2026', guest)).toEqual(['acme']);
        expect(await inList('2.000.000', guest)).toEqual([]);
        expect(await inList('soporte', guest)).toEqual([]);
        expect(await aboveNames('pagada', guest)).toEqual(['acme']);
        expect(await aboveNames('gama', guest)).toEqual([]);
        expect(await aboveNames('soporte', guest)).toEqual([]);
        // Quien le compartió no ve el monto: él tampoco lo busca.
        const by: Actor = viewer();
        await lists.updatePermissions(tenantId, 'facturas', {
            permissions: { viewer: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: ['monto'] } },
        });
        const capped: Actor = { ...guest, shares: new Map([[id.acme!, { ...share, by }]]) };
        expect(await inList('1.500.000', capped)).toEqual([]);
        expect(await aboveNames('1.500.000', capped)).toEqual([]);
    });

    it('columnas de sistema: quién lo creó o lo cambió, y cuándo', async () => {
        await lists.create(tenantId, { name: 'Bitácora' });
        const t = await fieldsSvc.create(tenantId, 'bitacora', { label: 'Título', type: 'text', slug: 'titulo' });
        for (const [type, label] of [['created_by', 'Creado por'], ['updated_by', 'Modificado por'], ['created_at', 'Creado el'], ['updated_at', 'Modificado el']] as const) {
            await fieldsSvc.create(tenantId, 'bitacora', { label, type, slug: type } as never);
        }
        id.uno = (await recs.create(tenantId, { userId: lucia, role: 'agent' }, 'bitacora', { data: { [`f${t.id}`]: 'Uno' } })).id;
        // 1 de febrero a las 11 p. m. en Bogotá; lo cambió Vera el 10.
        await pg.db.execute(sql`update records set created_at = '2026-02-02T04:00:00Z', updated_at = '2026-02-10T15:00:00Z', updated_by = ${vera} where id = ${id.uno}`);
        const find = async (q: string): Promise<string[]> => (await recs.list(tenantId, admin(), 'bitacora', { search: q, limit: 10, sort_dir: 'asc' } as never)).data.map((r) => nameOf(r.id));
        for (const q of ['gomez', 'vera', '01/02/2026', '1/2', 'febrero 2026', '10 de febrero', 'uno lucia vera 1/2']) expect(await find(q), q).toEqual(['uno']);
        for (const q of ['ana', '02/02/2026', '2/2']) expect(await find(q), q).toEqual([]);
        expect(await why('gomez', 'uno')).toEqual(['Creado por: Lucía Gómez']);
        expect(await why('1/2', 'uno')).toEqual(['Creado el: 01/02/2026 23:00']);
    });

    it('un valor que no es del tipo del campo no tumba la búsqueda', async () => {
        const [row] = await withTenant(pg.db, tenantId, (tx) =>
            tx.insert(records).values({ tenantId, listId: facturas, createdBy: ana, data: { [key('cliente')]: 'Rota', [key('monto')]: 'mucho', [key('vence')]: 7, [key('visita')]: '2026-03-99', [key('etiquetas')]: 't1', [key('responsable')]: null } }).returning(),
        );
        id.rota = row!.id;
        for (const q of ['rota', '1.500.000', '15/3', '15/03/2026', 'marzo 2026', 'lucia', '99']) await expect(inList(q)).resolves.toBeDefined();
        expect(await inList('rapida')).toEqual(['acme', 'rota']);
        await withTenant(pg.db, tenantId, (tx) => tx.delete(records).where(eq(records.id, id.rota!)));
    });

    it('sin formato ni zona elegidos, lee como la app los muestra por defecto', async () => {
        await pg.db.update(tenants).set({ settings: {} }).where(eq(tenants.id, tenantId));
        expect(FALLBACK_TIME_ZONE).toBe('UTC');
        expect(await inList('1,500,000')).toEqual(['acme']);
        expect(await inList('2026-03-16')).toEqual(['acme', 'beta']);
    });
});
