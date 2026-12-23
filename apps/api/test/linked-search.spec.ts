import type { Field, GlobalSearchHit } from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AggregateService } from '../src/aggregate/aggregate.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { fields, memberships, records, tenants, users } from '../src/db/schema';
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
 * Buscar mira también los registros VINCULADOS: el título que se lee en la
 * celda de una relación y los campos traídos de la otra lista. Nunca por algo
 * que quien busca no ve en esa otra lista.
 */
describe('búsqueda en los registros vinculados (Postgres real)', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let lists: ListsService;
    let fieldsSvc: FieldsService;
    let recs: RecordsService;
    let agg: AggregateService;
    let search: RecordSearchService;
    let tenantId: number;
    let ana: number;
    let lucia: number;
    let gus: number;
    const f: Record<string, Field> = {};
    const id: Record<string, number> = {};

    const admin = (): Actor => ({ userId: ana, role: 'admin' });
    const agent = (): Actor => ({ userId: lucia, role: 'agent' });
    const nameOf = (n: number): string => Object.keys(id).find((k) => id[k] === n) ?? `#${n}`;
    const inList = async (q: string, who: Actor = admin(), list = 'facturas'): Promise<string[]> =>
        (await recs.list(tenantId, who, list, { search: q, limit: 100, sort_dir: 'asc' } as never)).data.map((r) => nameOf(r.id)).sort();
    const above = (q: string, who: Actor = admin()): Promise<GlobalSearchHit[]> => search.search(tenantId, who, { q, limit: 20 });
    const aboveNames = async (q: string, who: Actor = admin()): Promise<string[]> => (await above(q, who)).map((h) => nameOf(h.record_id));
    const why = async (q: string, name: string, who: Actor = admin()): Promise<string[]> =>
        ((await above(q, who)).find((h) => h.record_id === id[name])?.matches ?? []).map((m) => `${m.label}: ${m.value}`.replace(/\s/g, ' '));
    /** Los permisos del agente en una lista (el resto, como vienen). */
    const permit = (list: string, view: 'all' | 'own' | 'none', hidden: string[] = []): Promise<unknown> =>
        lists.updatePermissions(tenantId, list, { permissions: { agent: { view, create: false, edit: 'none', delete: 'none', fields_hidden: hidden } } });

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
        const [t, other] = await pg.db
            .insert(tenants)
            .values([
                { slug: 'acme', name: 'ACME', settings: { format: { number_format: 'dot_comma', date_format: 'dmy', time_format: 'h24', timezone: 'America/Bogota' } } },
                { slug: 'otra', name: 'Otra' },
            ])
            .returning();
        tenantId = t!.id;
        const people = await pg.db
            .insert(users)
            .values(['ana', 'lucia', 'gus'].map((n) => ({ email: `${n}@t.local`, name: n, passwordHash: 'x' })))
            .returning();
        [ana, lucia, gus] = people.map((u) => u.id) as [number, number, number];
        await pg.db.insert(memberships).values([
            { tenantId, userId: ana, role: 'admin', joinedAt: new Date() },
            { tenantId, userId: lucia, role: 'agent', joinedAt: new Date() },
            { tenantId, userId: gus, role: 'guest', joinedAt: new Date() },
            { tenantId: other!.id, userId: ana, role: 'admin', joinedAt: new Date() },
        ]);

        const clientes = await lists.create(tenantId, { name: 'Clientes' });
        await lists.create(tenantId, { name: 'Facturas' });
        const add = async (list: string, slug: string, label: string, type: string, config: Record<string, unknown> = {}): Promise<Field> =>
            (f[slug] = await fieldsSvc.create(tenantId, list, { label, type, slug, config } as never));
        await add('clientes', 'razon', 'Razón social', 'text');
        await add('clientes', 'correo', 'Correo', 'email');
        await add('clientes', 'cupo', 'Cupo', 'currency', { currency: 'COP', precision: 0 });
        await add('clientes', 'zona', 'Zona', 'select', { options: [{ value: 'z1', label: 'Región Andina' }] });
        await add('clientes', 'secreto', 'Secreto', 'text');
        await add('facturas', 'numero', 'Número', 'text');
        await add('facturas', 'estado', 'Estado', 'select', { options: [{ value: 's1', label: 'Pagada' }, { value: 's2', label: 'Por cobrar' }] });
        const cliente = await add('facturas', 'cliente', 'Cliente', 'relation', { target_list_id: clientes.id });
        await add('facturas', 'entregar', 'Entregar a', 'relation', { target_list_id: clientes.id });
        await add('facturas', 'cliente_correo', 'Correo del cliente', 'lookup', { relation_field_id: cliente.id, target_field_id: f.correo!.id });
        await add('facturas', 'cliente_cupo', 'Cupo del cliente', 'lookup', { relation_field_id: cliente.id, target_field_id: f.cupo!.id });
        await add('facturas', 'cliente_zona', 'Zona del cliente', 'lookup', { relation_field_id: cliente.id, target_field_id: f.zona!.id });
        await add('clientes', 'estados', 'Estados de sus facturas', 'lookup', { relation_field_id: cliente.id, target_field_id: f.estado!.id });

        const make = async (name: string, list: string, who: Actor, data: Record<string, unknown>): Promise<void> => {
            const body = Object.fromEntries(Object.entries(data).map(([k, v]) => [`f${f[k]!.id}`, v]));
            id[name] = (await recs.create(tenantId, who, list, { data: body })).id;
        };
        await make('acme', 'clientes', admin(), { razon: 'Acmé S.A.', correo: 'pagos@acme.test', cupo: 1_500_000, zona: 'z1', secreto: 'topacio' });
        await make('beta', 'clientes', { userId: lucia, role: 'agent' }, { razon: 'Beta Ltda', correo: 'hola@beta.test' });
        await make('sinfac', 'clientes', admin(), { razon: 'Gama' });
        await make('f1', 'facturas', admin(), { numero: 'F-001', estado: 's1', cliente: [id.acme] });
        await make('f2', 'facturas', admin(), { numero: 'F-002', estado: 's2', cliente: [id.acme], entregar: [id.beta] });
        await make('f3', 'facturas', admin(), { numero: 'F-003 acme', estado: 's1', cliente: [id.beta] });
        await make('f4', 'facturas', admin(), { numero: 'F-004', estado: 's1' });
    });

    beforeEach(async () => {
        await permit('clientes', 'all');
        await permit('facturas', 'all');
    });

    afterAll(async () => {
        await pg?.stop();
    });

    it.each<[string, string[]]>([
        // El título del vinculado, sin tildes ni mayúsculas; y lo propio, como siempre.
        ['ACME', ['f1', 'f2', 'f3']],
        ['beta', ['f2', 'f3']],
        // Cada palabra en la fila o en un vinculado.
        ['acme pagada', ['f1', 'f3']],
        ['f-002 acme beta', ['f2']],
        ['beta acme', ['f2', 'f3']],
        ['acme andina "por cobrar"', ['f2']],
        // Los campos traídos de la otra lista: texto, monto y opción por su etiqueta.
        ['pagos@acme', ['f1', 'f2']],
        ['1.500.000', ['f1', 'f2']],
        ['región andina', ['f1', 'f2']],
        // Lo que no se ve en la fila no la trae: ni los demás datos del cliente ni su número.
        ['topacio', []],
        ['gama', []],
        ['z1', []],
    ])('en la lista, «%s»', async (q, expected) => {
        expect(await inList(q)).toEqual(expected);
    });

    it('un campo traído por una relación que vive en la otra lista', async () => {
        expect(await inList('por cobrar', admin(), 'clientes')).toEqual(['acme']);
        expect(await inList('pagada', admin(), 'clientes')).toEqual(['acme', 'beta']);
        // Lo que apunta a un registro no se busca si la fila no lo muestra.
        expect(await inList('f-001', admin(), 'clientes')).toEqual([]);
    });

    it('lo que usa la misma búsqueda la entiende igual: total, pie, agrupado y edición masiva', async () => {
        const page = await recs.list(tenantId, admin(), 'facturas', { search: 'acme pagada', limit: 1, page: 1, sort_dir: 'asc' } as never);
        expect(page.meta.total).toBe(2);
        const foot = await agg.footer(tenantId, 'facturas', { fieldIds: [f.numero!.id], search: 'acme', viewer: admin() });
        expect(foot.totals.numero).toMatchObject({ count: 3 });
        const by = await agg.run(tenantId, 'facturas', { metric: 'count', group_by_field_id: f.estado!.id } as never, { viewer: admin(), search: 'pagos@acme' });
        expect(by.groups).toEqual([{ group: 's1', value: 1 }, { group: 's2', value: 1 }]);
        const board = await agg.boardStats(tenantId, 'facturas', { groupFieldId: f.estado!.id, search: 'acme', viewer: admin() } as never);
        expect(board.total.count).toBe(3);
        const bulk = await recs.bulkRows(tenantId, admin(), 'facturas', { search: 'acme cobrar' } as never, 100);
        expect(bulk.rows.map((r) => r.id)).toEqual([id.f2]);
    });

    it('arriba: primero quien se llama así, después lo propio y al final lo vinculado, diciendo por qué', async () => {
        expect(await aboveNames('acme')).toEqual(['acme', 'f3', 'f2', 'f1']);
        expect(await why('acme', 'f1')).toEqual(['Cliente: Acmé S.A.']);
        expect(await why('acme', 'f3')).toEqual([]);
        expect(await why('beta', 'f2')).toEqual(['Entregar a: Beta Ltda']);
        expect(await why('acme pagada', 'f1')).toEqual(['Estado: Pagada', 'Cliente: Acmé S.A.']);
        expect(await why('f-002 acme beta', 'f2')).toEqual(['Cliente: Acmé S.A.', 'Entregar a: Beta Ltda']);
        // El correo es del cliente: va antes que sus facturas, aunque ellas se cambiaron después.
        expect(await aboveNames('pagos@acme.test')).toEqual(['acme', 'f2', 'f1']);
        expect(await why('pagos@acme.test', 'f1')).toEqual(['Correo del cliente: pagos@acme.test']);
        expect(await why('1500000', 'f1')).toEqual(['Cupo del cliente: $ 1.500.000']);
        expect(await why('andina', 'f1')).toEqual(['Zona del cliente: Región Andina']);
        expect(await aboveNames('topacio')).toEqual(['acme']);
    });

    it('sin acceso a la otra lista, ni el nombre ni los datos del vinculado existen', async () => {
        await permit('clientes', 'none');
        for (const q of ['beta', 'pagos@acme', '1.500.000', 'andina']) {
            expect(await inList(q, agent()), q).toEqual([]);
            expect(await aboveNames(q, agent()), q).toEqual([]);
        }
        expect(await inList('acme', agent())).toEqual(['f3']);
        const foot = await agg.footer(tenantId, 'facturas', { fieldIds: [f.numero!.id], search: 'beta', viewer: agent() });
        expect(foot.totals.numero).toMatchObject({ count: 0 });
        await expect(recs.bulkRows(tenantId, agent(), 'facturas', { search: 'beta' } as never, 100, 'delete')).resolves.toMatchObject({ total: 0 });
    });

    it('con «sólo lo suyo» en la otra lista: el título de los que ve, y ningún campo traído', async () => {
        await permit('clientes', 'own');
        expect(await inList('beta', agent())).toEqual(['f2', 'f3']);
        expect(await inList('acme', agent())).toEqual(['f3']);
        expect(await inList('hola@beta', agent())).toEqual([]);
        expect(await why('beta', 'f3', agent())).toEqual(['Cliente: Beta Ltda']);
        // «f2» tiene a los dos: sólo se nombra el que ve.
        expect(await why('f-002 beta', 'f2', agent())).toEqual(['Entregar a: Beta Ltda']);
        expect(await inList('f-002 acme', agent())).toEqual([]);
    });

    it('un campo oculto no participa: ni en la otra lista ni en ésta', async () => {
        await permit('clientes', 'all', ['razon', 'cupo']);
        expect(await inList('beta', agent())).toEqual(['f3']); // sólo por su correo, que sí ve
        expect(await inList('ltda', agent())).toEqual([]);
        expect(await inList('1.500.000', agent())).toEqual([]);
        expect(await inList('pagos@acme', agent())).toEqual(['f1', 'f2']);
        await permit('clientes', 'all');
        await permit('facturas', 'all', ['cliente', 'cliente_correo']);
        expect(await inList('ltda', agent())).toEqual(['f2']); // por «Entregar a», que sí ve
        expect(await inList('pagos@acme', agent())).toEqual([]);
        expect(await aboveNames('pagos@acme', agent())).toEqual(['acme']);
        expect(await inList('andina', agent())).toEqual(['f1', 'f2']);
    });

    it('un invitado no ve relaciones: tampoco busca por ellas', async () => {
        const share: GuestShare = { listId: f.numero!.list_id, level: 'view', by: admin() };
        const guest: Actor = { userId: gus, role: 'guest', shares: new Map([[id.f1!, share]]) };
        expect(await inList('f-001', guest)).toEqual(['f1']);
        expect(await inList('acme', guest)).toEqual([]);
        expect(await inList('pagos@acme', guest)).toEqual([]);
        expect(await aboveNames('acme', guest)).toEqual([]);
    });

    it('un vinculado en la papelera deja de contar', async () => {
        await withTenant(pg.db, tenantId, (tx) => tx.update(records).set({ deletedAt: new Date() }).where(eq(records.id, id.acme!)));
        try {
            expect(await inList('pagos@acme')).toEqual([]);
            expect(await inList('acme')).toEqual(['f3']);
            expect(await aboveNames('acme')).toEqual(['f3']);
        } finally {
            await withTenant(pg.db, tenantId, (tx) => tx.update(records).set({ deletedAt: null }).where(eq(records.id, id.acme!)));
        }
        expect(await inList('acme')).toEqual(['f1', 'f2', 'f3']);
    });

    it('una lista que sólo tiene una relación (sin textos propios) también se encuentra', async () => {
        await lists.create(tenantId, { name: 'Entregas' });
        const rel = await fieldsSvc.create(tenantId, 'entregas', { label: 'Cliente', type: 'relation', slug: 'cliente', config: { target_list_id: f.razon!.list_id } } as never);
        id.entrega = (await recs.create(tenantId, admin(), 'entregas', { data: { [`f${rel.id}`]: [id.sinfac] } })).id;
        expect(await inList('gama', admin(), 'entregas')).toEqual(['entrega']);
        expect(await aboveNames('gama')).toEqual(['sinfac', 'entrega']);
        expect(await why('gama', 'entrega')).toEqual(['Cliente: Gama']);
    });

    it('una relación o un campo traído a medio configurar no tumba la búsqueda', async () => {
        await lists.create(tenantId, { name: 'Notas' });
        const t = await fieldsSvc.create(tenantId, 'notas', { label: 'Título', type: 'text', slug: 'titulo' });
        const rel = await fieldsSvc.create(tenantId, 'notas', { label: 'Factura', type: 'relation', slug: 'factura', config: { target_list_id: f.numero!.list_id } } as never);
        id.nota = (await recs.create(tenantId, admin(), 'notas', { data: { [`f${t.id}`]: 'Llamar', [`f${rel.id}`]: [id.f1] } })).id;
        expect(await inList('f-001', admin(), 'notas')).toEqual(['nota']);
        // Un solo salto: la nota no se encuentra por el cliente de su factura.
        expect(await inList('acme', admin(), 'notas')).toEqual([]);
        // Su lista ya no existe, o al campo traído le borraron la relación o el campo de origen.
        const broken = await fieldsSvc.create(tenantId, 'notas', { label: 'Cliente', type: 'lookup', slug: 'cl', config: { relation_field_id: rel.id, target_field_id: f.numero!.id } } as never);
        for (const [field, config] of [
            [broken.id, { relation_field_id: 999_999, target_field_id: f.numero!.id }],
            [broken.id, { relation_field_id: rel.id, target_field_id: 999_999 }],
            [broken.id, {}],
            [rel.id, { target_list_id: 999_999 }],
            [rel.id, {}],
        ] as const) {
            await withTenant(pg.db, tenantId, (tx) => tx.update(fields).set({ config }).where(eq(fields.id, field)));
            expect(await inList('llamar', admin(), 'notas')).toEqual(['nota']);
            expect(await aboveNames('llamar')).toEqual(['nota']);
        }
        expect(await inList('f-001', admin(), 'notas')).toEqual([]);
        expect(await inList("'; drop table records; --")).toEqual([]);
    });
});
