import type { CreateFieldInput, Field, ImportCsvRunInput } from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AuditService } from '../src/audit/audit.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import type { BillingService } from '../src/billing/billing.service';
import { fields, lists, records, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ImportService } from '../src/import/import.service';
import { buildProblemFile } from '../src/import/problem-file';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { BulkHistoryService } from '../src/records/bulk-history.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

const rt = new RealtimeService();

describe('revisar el archivo antes de importar (v0.1.526)', () => {
    let pg: TestPg;
    let listsSvc: ListsService;
    let fieldsSvc: FieldsService;
    let importer: ImportService;
    let tenantId: number;
    let admin: Actor;
    let f: Record<string, Field>;
    let room = Infinity;

    beforeAll(async () => {
        pg = await startPostgres();
        const db = new TenantDb(pg.db);
        listsSvc = new ListsService(db, new ListsRepository(), rt);
        fieldsSvc = new FieldsService(db, new FieldsRepository(), listsSvc, rt);
        const recs = new RecordsService(db, new RecordsRepository(), listsSvc, fieldsSvc, rt, new ActivityService(db, new ActivityRepository(), listsSvc), new AutomationDispatcher(), new RelationsRepository());
        const billing = {
            assertCanCreateRecords: async (_t: number, n: number) => {
                if (n > room) throw new Error('No caben en tu plan');
            },
        } as unknown as BillingService;
        importer = new ImportService(db, listsSvc, fieldsSvc, new RecordsRepository(), billing, rt, undefined, new BulkHistoryService(db, listsSvc, recs, rt, new AuditService(db)));
        const [t] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME' }).returning();
        tenantId = t!.id;
        const [u] = await pg.db.insert(users).values({ email: 'ana@acme.co', name: 'Ana', passwordHash: 'x' }).returning();
        admin = { userId: u!.id, role: 'admin' };
    });

    afterAll(async () => {
        await pg?.stop();
    });

    beforeEach(async () => {
        room = Infinity;
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(fields).where(eq(fields.tenantId, tenantId));
            await tx.delete(lists).where(eq(lists.tenantId, tenantId));
        });
        await listsSvc.create(tenantId, { name: 'Clientes' });
        const defs: CreateFieldInput[] = [
            { label: 'Nombre', type: 'text', slug: 'nombre', is_required: true },
            { label: 'Monto', type: 'currency', slug: 'monto' },
            { label: 'Fecha', type: 'date', slug: 'fecha' },
            { label: 'Correo', type: 'email', slug: 'correo' },
            { label: 'Estado', type: 'select', slug: 'estado', config: { options: [{ value: 'activo', label: 'Activo' }] } },
        ];
        f = {};
        for (const d of defs) f[d.slug!] = await fieldsSvc.create(tenantId, 'clientes', d);
    });

    const input = (rows: string[], extra: Partial<ImportCsvRunInput> = {}): ImportCsvRunInput => ({
        csv: ['Nombre;Monto;Fecha;Correo;Estado', ...rows].join('\n'),
        mapping: { '0': 'nombre', '1': 'monto', '2': 'fecha', '3': 'correo', '4': 'estado' },
        new_fields: [],
        ...extra,
    });
    const saved = async () => (await withTenant(pg.db, tenantId, (tx) => tx.select({ data: records.data }).from(records).orderBy(records.id))).map((r) => r.data);

    const ROWS = [
        'Lucía;100;31/12/2026;lucia@ejemplo.test;Activo', // fila 2: bien
        'Mateo;cien;31/12/2026;;Activo', // 3: el monto
        'Sara;300;31/31/2026;sara(at)ejemplo;Pausado', // 4: fecha y correo
        ';;;;', // 5: vacía
        ';50;;;', // 6: falta el nombre
    ];

    it('dice qué celda, de qué fila y por qué, sin escribir nada', async () => {
        const out = await importer.check(tenantId, admin, 'clientes', input(ROWS));
        expect(out).toMatchObject({ total_rows: 5, ready: 1, with_problems: 3, blocked: 0, empty: 1, truncated: false, plan_error: null });
        expect(out.cells.map((c) => [c.row, c.field_label, c.raw])).toEqual([
            [3, 'Monto', 'cien'],
            [4, 'Fecha', '31/31/2026'],
            [4, 'Correo', 'sara(at)ejemplo'],
            [6, 'Nombre', ''],
        ]);
        expect(out.columns.find((c) => c.field_label === 'Monto')).toMatchObject({ count: 1, message: 'No se reconoce como número.', values: [{ raw: 'cien', count: 1 }] });
        expect(out.columns.find((c) => c.field_label === 'Nombre')?.message).toContain('obligatorio');
        // La opción nueva se anuncia, no se crea.
        expect(out.new_options).toEqual([{ field_label: 'Estado', options: ['Pausado'] }]);
        expect(await saved()).toEqual([]);
        expect((await fieldsSvc.listByListId(tenantId, (await listsSvc.get(tenantId, 'clientes')).id)).find((x) => x.slug === 'estado')?.config).toMatchObject({ options: [{ value: 'activo' }] });
    });

    it('«sin ese dato»: entran con la celda vacía; «no importar»: quedan afuera con el motivo', async () => {
        const empty = await importer.runCsv(tenantId, admin, 'clientes', input(ROWS, { on_invalid: 'empty' }));
        expect(empty).toMatchObject({ imported: 4, skipped: 1, error_count: 0, warning_count: 4 });
        expect((await saved())[1]).not.toHaveProperty(`f${f.monto!.id}`);

        const skip = await importer.runCsv(tenantId, admin, 'clientes', input(ROWS, { on_invalid: 'skip' }));
        expect(skip).toMatchObject({ imported: 1, skipped: 4, error_count: 3 });
        expect(skip.errors.find((e) => e.row === 4)?.message).toContain('Correo: No es un correo válido.');
    });

    it('la revisión y la importación cuentan lo mismo', async () => {
        const check = await importer.check(tenantId, admin, 'clientes', input(ROWS));
        const run = await importer.runCsv(tenantId, admin, 'clientes', input(ROWS, { on_invalid: 'empty' }));
        expect(run.imported).toBe(check.ready + check.with_problems);
    });

    it('revisa también las columnas que se van a crear, sin crearlas', async () => {
        const out = await importer.check(tenantId, admin, 'clientes', input(ROWS, { mapping: { '0': 'nombre' }, new_fields: [{ csv_column_index: 1, label: 'Cupo', type: 'number' }] }));
        expect(out.cells[0]).toMatchObject({ row: 3, field_label: 'Cupo', raw: 'cien' });
        expect((await fieldsSvc.listByListId(tenantId, (await listsSvc.get(tenantId, 'clientes')).id)).some((x) => x.label === 'Cupo')).toBe(false);
    });

    it('avisa si no cabe en el plan', async () => {
        room = 2;
        expect((await importer.check(tenantId, admin, 'clientes', input(ROWS))).plan_error).toContain('plan');
    });

    it('el archivo por corregir trae las filas originales y se puede volver a importar', async () => {
        const found = await importer.problemRows(tenantId, admin, 'clientes', input(ROWS));
        expect(found.rows.map((r) => r.row)).toEqual([3, 4, 6]);
        const csv = await buildProblemFile({ source: undefined, headers: found.headers, data: found.data, rows: found.rows, name: 'Clientes' });
        expect(csv).toMatchObject({ name: 'Clientes - filas por corregir.csv', rows: 3 });
        const again = csv.bytes.toString('utf8').replace('cien', '150');
        const out = await importer.check(tenantId, admin, 'clientes', { ...input([]), csv: again });
        expect(out).toMatchObject({ total_rows: 3, ready: 1, with_problems: 2 });
        const xlsx = await buildProblemFile({ source: 'xlsx', headers: found.headers, data: found.data, rows: found.rows, name: 'Clientes' });
        expect(xlsx.name).toBe('Clientes - filas por corregir.xlsx');
        expect(xlsx.bytes.subarray(0, 2).toString()).toBe('PK');
    });

    it('nombra las filas como se ven en la planilla (título arriba, filas en blanco en el medio)', async () => {
        // La cabecera está en la fila 3 de la hoja y la 6 quedó en blanco.
        const row_map: Array<[number, number]> = [
            [2, 4],
            [4, 7],
        ];
        const out = await importer.check(tenantId, admin, 'clientes', input(ROWS, { row_map }));
        expect([...new Set(out.cells.map((c) => c.row))]).toEqual([5, 7, 9]);
        const found = await importer.problemRows(tenantId, admin, 'clientes', input(ROWS, { row_map }));
        const csv = await buildProblemFile({ source: undefined, headers: found.headers, data: found.data, rows: found.rows, name: 'Clientes', rowMap: row_map });
        expect(csv.bytes.toString('utf8')).toMatch(/cien.*[;,]5[;,]/);
        const run = await importer.runCsv(tenantId, admin, 'clientes', input(ROWS, { row_map, on_invalid: 'skip' }));
        expect(run.errors.map((e) => e.row)).toEqual([5, 7, 9]);
    });

    it('si se importa «sin ese dato», el archivo sólo trae las que no entran de ninguna manera', async () => {
        const rows = [...ROWS, ';;31/31/2026;;'];
        const found = await importer.problemRows(tenantId, admin, 'clientes', input(rows, { on_invalid: 'empty' }));
        expect(found.rows.map((r) => r.row)).toEqual([7]);
    });
});
