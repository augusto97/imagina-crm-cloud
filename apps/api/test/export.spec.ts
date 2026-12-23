import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { ExportSlots } from '../src/export/export-slots';
import { exportBundleSchema } from '@imagina-base/shared';
import { memberships, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { ExportService } from '../src/export/export.service';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RelationsRepository } from '../src/records/relations.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { ViewsRepository } from '../src/views/views.repository';
import { ViewsService } from '../src/views/views.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

const rt = new RealtimeService();
const admin: Actor = { userId: 1, role: 'admin' };

describe('ExportService (Postgres real)', () => {
    let pg: TestPg;
    let listsService: ListsService;
    let fieldsService: FieldsService;
    let recordsService: RecordsService;
    let viewsService: ViewsService;
    let exportService: ExportService;
    let tenantId: number;

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsService = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        viewsService = new ViewsService(tenantDb, new ViewsRepository(), listsService, rt);
        const activity = new ActivityService(tenantDb, new ActivityRepository(), listsService);
        recordsService = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            listsService,
            fieldsService,
            rt,
            activity,
            new AutomationDispatcher(),
            new RelationsRepository(),
        );
        exportService = new ExportService(tenantDb, listsService, fieldsService, viewsService, recordsService);

        const [t] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME' }).returning();
        tenantId = t!.id;
    });

    afterAll(async () => {
        await pg?.stop();
    });

    it('exporta el bundle completo (list + fields + views + records) y valida el schema', async () => {
        const list = await listsService.create(tenantId, { name: 'Clientes' });
        const f = await fieldsService.create(tenantId, 'clientes', { label: 'Nombre', type: 'text', slug: 'nombre' });
        await viewsService.create(tenantId, 'clientes', { name: 'Tabla', type: 'table', is_default: true });
        for (const n of ['A', 'B', 'C']) {
            await recordsService.create(tenantId, admin, 'clientes', { data: { [`f${f.id}`]: n } });
        }

        const bundle = await exportService.exportList(tenantId, 'clientes', '2026-07-08T00:00:00.000Z');

        expect(exportBundleSchema.parse(bundle)).toBeTruthy();
        expect(bundle.version).toBe(1);
        expect(bundle.list.id).toBe(list.id);
        expect(bundle.fields.map((x) => x.slug)).toEqual(['nombre']);
        expect(bundle.views).toHaveLength(1);
        expect(bundle.records.map((r) => r.data[`f${f.id}`])).toEqual(['A', 'B', 'C']);
    });

    /**
     * v0.1.200 — el CSV exporta lo que se VE en la tabla.
     *
     * Antes el archivo llevaba sólo los campos que viven en `data`: una lista
     * de Facturas se exportaba sin el cliente (relation), sin el total del
     * cliente (rollup) y sin los calculados. Un CSV así no sirve ni para
     * mandarlo al contador ni para revisarlo.
     */
    it('el CSV incluye relación (por título), lookup, rollup y computed', async () => {
        await listsService.create(tenantId, { name: 'Clientes CSV' });
        await listsService.create(tenantId, { name: 'Facturas CSV' });
        const clientes = await listsService.get(tenantId, 'clientes_csv');
        const nombre = await fieldsService.create(tenantId, 'clientes_csv', { label: 'Nombre', type: 'text', slug: 'nombre' });
        const ciudad = await fieldsService.create(tenantId, 'clientes_csv', { label: 'Ciudad', type: 'text', slug: 'ciudad' });
        const numero = await fieldsService.create(tenantId, 'facturas_csv', { label: 'Número', type: 'text', slug: 'numero' });
        const monto = await fieldsService.create(tenantId, 'facturas_csv', { label: 'Monto', type: 'number', slug: 'monto' });
        const cliente = await fieldsService.create(tenantId, 'facturas_csv', {
            label: 'Cliente', type: 'relation', slug: 'cliente', config: { target_list_id: clientes.id },
        });
        await fieldsService.create(tenantId, 'facturas_csv', {
            label: 'Ciudad del cliente', type: 'lookup', slug: 'ciudad_cli',
            config: { relation_field_id: cliente.id, target_field_id: ciudad.id },
        });
        await fieldsService.create(tenantId, 'facturas_csv', {
            label: 'Doble', type: 'computed', slug: 'doble',
            config: { operation: 'sum', inputs: [monto.id, monto.id] },
        });
        const totalCli = await fieldsService.create(tenantId, 'clientes_csv', {
            label: 'Total', type: 'rollup', slug: 'total',
            config: { relation_field_id: cliente.id, target_field_id: monto.id, operation: 'sum' },
        });

        const c1 = await recordsService.create(tenantId, admin, 'clientes_csv', {
            data: { [`f${nombre.id}`]: 'Acme', [`f${ciudad.id}`]: 'Bogotá' },
        });
        await recordsService.create(tenantId, admin, 'facturas_csv', {
            data: { [`f${numero.id}`]: 'F-1', [`f${monto.id}`]: 100, [`f${cliente.id}`]: [c1.id] },
        });

        let out = '';
        await exportService.streamCsvExport(
            tenantId, admin, 'facturas_csv',
            { fieldIds: [], delimiter: ',', withBom: false },
            () => undefined,
            (c) => { out += c; },
        );
        const lines = out.trimEnd().split('\r\n');
        // Las columnas derivadas aparecen, en el orden de los campos.
        expect(lines[0]).toBe('Número,Monto,Cliente,Ciudad del cliente,Doble');
        // La relación sale con el TÍTULO del vinculado, no con su id.
        expect(lines[1]).toBe('F-1,100,Acme,Bogotá,200');
        expect(lines[1]).not.toContain(String(c1.id));

        // El rollup del otro lado también, con su valor resuelto.
        let clientesCsv = '';
        await exportService.streamCsvExport(
            tenantId, admin, 'clientes_csv',
            { fieldIds: [nombre.id, totalCli.id], delimiter: ',', withBom: false },
            () => undefined,
            (c) => { clientesCsv += c; },
        );
        const cl = clientesCsv.trimEnd().split('\r\n');
        expect(cl[0]).toBe('Nombre,Total');
        expect(cl[1]).toBe('Acme,100');
    });

    it('streamCsvExport: CSV con seleccion de campos, delimiter, BOM y filtro', async () => {
        await listsService.create(tenantId, { name: 'Ventas' });
        const nombre = await fieldsService.create(tenantId, 'ventas', { label: 'Nombre', type: 'text', slug: 'nombre' });
        const monto = await fieldsService.create(tenantId, 'ventas', { label: 'Monto', type: 'number', slug: 'monto' });
        await recordsService.create(tenantId, admin, 'ventas', {
            data: { [`f${nombre.id}`]: 'Acme, S.A.', [`f${monto.id}`]: 10 },
        });
        await recordsService.create(tenantId, admin, 'ventas', {
            data: { [`f${nombre.id}`]: 'Globex', [`f${monto.id}`]: 99 },
        });

        let filename = '';
        let out = '';
        await exportService.streamCsvExport(
            tenantId,
            admin,
            'ventas',
            { fieldIds: [monto.id, nombre.id], delimiter: ',', withBom: true },
            (f) => { filename = f; },
            (c) => { out += c; },
        );
        expect(filename).toBe('ventas.csv');
        expect(out.startsWith('\uFEFF')).toBe(true);
        const lines = out.replace('\uFEFF', '').trimEnd().split('\r\n');
        // Orden de columnas = orden pedido (monto primero); quoting RFC-4180.
        expect(lines[0]).toBe('Monto,Nombre');
        expect(lines[1]).toBe('10,"Acme, S.A."');
        expect(lines[2]).toBe('99,Globex');

        // Con filter_tree solo salen las filas que matchean.
        let filtered = '';
        await exportService.streamCsvExport(
            tenantId,
            admin,
            'ventas',
            {
                fieldIds: [nombre.id],
                delimiter: ';',
                withBom: false,
                filterTree: {
                    type: 'group',
                    logic: 'and',
                    children: [
                        { type: 'condition', field_id: monto.id, op: 'gt', value: 50 },
                    ],
                },
            },
            () => {},
            (c) => { filtered += c; },
        );
        expect(filtered.trimEnd().split('\r\n')).toEqual(['Nombre', 'Globex']);

        // v0.1.286 — la búsqueda y el orden de la vista también viajan.
        await recordsService.create(tenantId, admin, 'ventas', {
            data: { [`f${nombre.id}`]: 'Globo Ácido', [`f${monto.id}`]: 50 },
        });
        let searched = '';
        await exportService.streamCsvExport(
            tenantId,
            admin,
            'ventas',
            { fieldIds: [nombre.id], delimiter: ',', withBom: false, search: 'glob', sort: `field_${monto.id}:asc` },
            () => {},
            (c) => { searched += c; },
        );
        expect(searched.trimEnd().split('\r\n')).toEqual(['Nombre', 'Globo Ácido', 'Globex']);
    });

    it('ordenada por un campo: si alguien cambia valores a mitad de la descarga no falta ni se repite nadie (v0.1.525)', async () => {
        const list = await listsService.create(tenantId, { name: 'Ordenada' });
        const nombre = await fieldsService.create(tenantId, 'ordenada', { label: 'Nombre', type: 'text', slug: 'nombre' });
        const monto = await fieldsService.create(tenantId, 'ordenada', { label: 'Monto', type: 'number', slug: 'monto' });
        await withTenant(pg.db, tenantId, (tx) =>
            tx.execute(sql`
                INSERT INTO records (tenant_id, list_id, created_by, data)
                SELECT ${tenantId}, ${list.id}, 1, jsonb_build_object(${`f${nombre.id}`}::text, 'R' || i, ${`f${monto.id}`}::text, i)
                FROM generate_series(1, 450) i`),
        );
        let csv = '';
        let moved = false;
        await exportService.streamCsvExport(
            tenantId,
            admin,
            'ordenada',
            { fieldIds: [nombre.id], delimiter: ',', withBom: false, sort: `field_${monto.id}:asc` },
            () => {},
            async (c) => {
                csv += c;
                if (moved || !csv.includes('R100')) return;
                moved = true;
                // R1 (ya exportado) pasa al final y R449 (pendiente) al principio.
                await withTenant(pg.db, tenantId, (tx) =>
                    tx.execute(sql`
                        UPDATE records SET data = data || jsonb_build_object(${`f${monto.id}`}::text, CASE WHEN data->>${`f${nombre.id}`} = 'R1' THEN 9999 ELSE 0 END)
                        WHERE list_id = ${list.id} AND data->>${`f${nombre.id}`} IN ('R1', 'R449')`),
                );
            },
        );
        const names = csv.trimEnd().split('\r\n').slice(1);
        expect(moved).toBe(true);
        expect(names).toHaveLength(450);
        expect(new Set(names).size).toBe(450);
        expect(names.slice(0, 3)).toEqual(['R1', 'R2', 'R3']);
    });

    it('streamCsvExport: etiquetas, nombre de la persona, Sí/No (v0.1.252)', async () => {
        await listsService.create(tenantId, { name: 'Legibles' });
        const nombre = await fieldsService.create(tenantId, 'legibles', { label: 'Nombre', type: 'text', slug: 'nombre' });
        const estado = await fieldsService.create(tenantId, 'legibles', {
            label: 'Estado', type: 'select', slug: 'estado',
            config: { options: [{ value: 'en_curso', label: 'En curso' }, { value: 'listo', label: 'Listo' }] },
        });
        const tags = await fieldsService.create(tenantId, 'legibles', {
            label: 'Tags', type: 'multi_select', slug: 'tags',
            config: { options: [{ value: 'vip', label: 'VIP' }, { value: 'promo', label: 'Promo' }] },
        });
        const ok = await fieldsService.create(tenantId, 'legibles', { label: 'OK', type: 'checkbox', slug: 'ok' });
        const resp = await fieldsService.create(tenantId, 'legibles', { label: 'Responsable', type: 'user', slug: 'resp' });
        const [u] = await pg.db.insert(users).values({ email: 'ana@acme.test', passwordHash: 'x', name: 'Ana Pérez' }).returning();
        await withTenant(pg.db, tenantId, (tx) => tx.insert(memberships).values({ userId: u!.id, tenantId, role: 'agent' }));
        await recordsService.create(tenantId, admin, 'legibles', {
            data: {
                [`f${nombre.id}`]: 'Uno',
                [`f${estado.id}`]: 'en_curso',
                [`f${tags.id}`]: ['vip', 'promo'],
                [`f${ok.id}`]: true,
                [`f${resp.id}`]: u!.id,
            },
        });
        let out = '';
        await exportService.streamCsvExport(
            tenantId, admin, 'legibles',
            { fieldIds: [], delimiter: ',', withBom: false },
            () => {},
            (c) => { out += c; },
        );
        const lines = out.trimEnd().split('\r\n');
        expect(lines[0]).toBe('Nombre,Estado,Tags,OK,Responsable');
        expect(lines[1]).toBe('Uno,En curso,"VIP, Promo",Sí,Ana Pérez');
    });

    // v0.1.132 — la jerarquía viaja en el CSV (y las subtareas NO se pierden).
    it('streamCsvExport: incluye subtareas y las columnas de jerarquía', async () => {
        await listsService.create(tenantId, { name: 'Tareas' });
        const titulo = await fieldsService.create(tenantId, 'tareas', {
            label: 'Título',
            type: 'text',
            slug: 'titulo',
        });
        const padre = await recordsService.create(tenantId, admin, 'tareas', {
            data: { [`f${titulo.id}`]: 'Mudanza' },
        });
        const hija = await recordsService.create(tenantId, admin, 'tareas', {
            data: { [`f${titulo.id}`]: 'Embalar' },
            parent_id: padre.id,
        });

        let out = '';
        await exportService.streamCsvExport(
            tenantId,
            admin,
            'tareas',
            { fieldIds: [titulo.id], delimiter: ',', withBom: false },
            () => {},
            (c) => { out += c; },
        );
        expect(out.trimEnd().split('\r\n')).toEqual([
            'ID,Subtarea de,Título',
            `${padre.id},,Mudanza`,
            `${hija.id},${padre.id},Embalar`,
        ]);
    });

    // SEC-10: el streaming produce EXACTAMENTE el mismo bundle JSON.
    it('streamExport produce el mismo bundle JSON válido', async () => {
        const list = await listsService.create(tenantId, { name: 'Stream' });
        const f = await fieldsService.create(tenantId, 'stream', {
            label: 'Nombre',
            type: 'text',
            slug: 'nombre',
        });
        for (const n of ['X', 'Y']) {
            await recordsService.create(tenantId, admin, 'stream', { data: { [`f${f.id}`]: n } });
        }

        let out = '';
        await exportService.streamExport(tenantId, 'stream', '2026-07-08T00:00:00.000Z', (c) => {
            out += c;
        });
        const parsed = exportBundleSchema.parse(JSON.parse(out));
        expect(parsed.version).toBe(1);
        expect(parsed.list.id).toBe(list.id);
        expect(parsed.fields.map((x) => x.slug)).toEqual(['nombre']);
        expect(parsed.records.map((r) => r.data[`f${f.id}`])).toEqual(['X', 'Y']);
    });

    it('el JSON no trae la descripción de la base: sólo dice si el registro tiene una', async () => {
        await listsService.create(tenantId, { name: 'Cuerpo' });
        const f = await fieldsService.create(tenantId, 'cuerpo', { label: 'Nombre', type: 'text', slug: 'nombre' });
        const a = await recordsService.create(tenantId, admin, 'cuerpo', { data: { [`f${f.id}`]: 'Con' } });
        await recordsService.create(tenantId, admin, 'cuerpo', { data: { [`f${f.id}`]: 'Sin' } });
        const marca = 'TEXTO-DE-LA-DESCRIPCION';
        await recordsService.updateDescription(tenantId, admin, 'cuerpo', a.id, { description: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: marca }] }],
        } });
        // Lo que sale de la base por cada página (lo que antes ocupaba la memoria).
        const tenantDb = (exportService as unknown as { tenantDb: TenantDb }).tenantDb;
        const real = tenantDb.withTenant.bind(tenantDb);
        const pages: string[] = [];
        (tenantDb as unknown as { withTenant: unknown }).withTenant = async (t: number, fn: (tx: never) => Promise<unknown>) => {
            const out = await real(t, fn as never);
            pages.push(JSON.stringify(out));
            return out;
        };
        let out = '';
        try {
            await exportService.streamExport(tenantId, 'cuerpo', '2026-07-08T00:00:00.000Z', (c) => {
                out += c;
            });
        } finally {
            (tenantDb as unknown as { withTenant: unknown }).withTenant = real;
        }
        expect(pages.join('')).not.toContain(marca);
        const parsed = exportBundleSchema.parse(JSON.parse(out));
        expect(parsed.records.map((r) => r.has_description)).toEqual([true, false]);
        // (la descripción sigue guardada)
        const [row] = (await withTenant(pg.db, tenantId, (tx) => tx.execute(sql`select description_text from records where id = ${a.id}`))).rows;
        expect(String((row as { description_text: string }).description_text)).toContain(marca);
    });

    it('como mucho dos exportaciones a la vez por empresa; al terminar una entra otra', () => {
        const slots = new ExportSlots();
        const a = slots.take(1);
        const b = slots.take(1);
        expect(a && b).toBeTruthy();
        expect(slots.take(1)).toBeNull();
        // Otra empresa no se entera.
        const other = slots.take(2);
        expect(other).toBeTruthy();
        a!();
        a!(); // soltar dos veces no libera de más
        expect(slots.active(1)).toBe(1);
        expect(slots.take(1)).toBeTruthy();
        expect(slots.take(1)).toBeNull();
    });

    it('paginación keyset: exporta más de 1000 records', async () => {
        const list = await listsService.create(tenantId, { name: 'Grande' });
        const f = await fieldsService.create(tenantId, 'grande', { label: 'N', type: 'number', slug: 'n' });
        // Inserta 1500 records por lote (evita 1500 round-trips).
        const key = `f${f.id}`;
        await pg.db.transaction(async (tx) => {
            const { sql } = await import('drizzle-orm');
            await tx.execute(sql`select set_config('app.tenant_id', ${String(tenantId)}, true)`);
            await tx.execute(sql`set local role imagina_app`);
            const { records } = await import('../src/db/schema');
            await tx.insert(records).values(
                Array.from({ length: 1500 }, (_v, i) => ({
                    tenantId,
                    listId: list.id,
                    createdBy: 0,
                    data: { [key]: i },
                })),
            );
        });

        const bundle = await exportService.exportList(tenantId, 'grande', '2026-07-08T00:00:00.000Z');
        expect(bundle.records).toHaveLength(1500);
    });
});
