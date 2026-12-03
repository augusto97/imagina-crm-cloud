import type { CreateFieldInput, Field } from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AggregateService } from '../src/aggregate/aggregate.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { DashboardsService, type DashboardViewer } from '../src/dashboards/dashboards.service';
import { dashboards, fields, lists, records, tenants } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

const rt = new RealtimeService();

/** Motor honesto de widgets (v0.1.97): período, delta, tabla, bucketing. */
describe('DashboardsService — evaluación de widgets (Postgres real)', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let service: DashboardsService;
    let tenantId: number;
    let dashId: number;
    let f: Record<string, Field>;
    let fieldsService: FieldsService;
    const admin: DashboardViewer = { userId: 1, role: 'admin' };

    /** YYYY-MM-DD de hace N días (UTC — mismo reloj naive que los datos). */
    const daysAgo = (n: number): string =>
        new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

    beforeAll(async () => {
        pg = await startPostgres();
        tenantDb = new TenantDb(pg.db);
        const listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsService = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        const recordsService = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            listsService,
            fieldsService,
            rt,
            new ActivityService(tenantDb, new ActivityRepository(), listsService),
            new AutomationDispatcher(),
            new RelationsRepository(),
        );
        const aggregate = new AggregateService(tenantDb, listsService, fieldsService);
        service = new DashboardsService(tenantDb, aggregate, recordsService, fieldsService);

        const [t] = await pg.db.insert(tenants).values({ slug: 'wacme', name: 'WACME' }).returning();
        tenantId = t!.id;

        await listsService.create(tenantId, { name: 'Ops' });
        const defs: CreateFieldInput[] = [
            { label: 'Nombre', type: 'text', slug: 'nombre' },
            { label: 'Monto', type: 'currency', slug: 'monto' },
            { label: 'Fecha', type: 'date', slug: 'fecha' },
        ];
        f = {};
        for (const d of defs) f[d.slug!] = await fieldsService.create(tenantId, 'ops', d);
        const key = (s: string) => `f${f[s]!.id}`;

        // Seed: 3 registros en los últimos 30 días, 1 en la ventana anterior
        // (hace ~40 días), 1 hace ~400 días (fuera de todo período anual corto).
        const seed = [
            { nombre: 'a', monto: 100, fecha: daysAgo(1) },
            { nombre: 'b', monto: 200, fecha: daysAgo(5) },
            { nombre: 'c', monto: 300, fecha: daysAgo(20) },
            { nombre: 'd', monto: 1000, fecha: daysAgo(40) },
            { nombre: 'e', monto: 5000, fecha: daysAgo(400) },
        ];
        for (const r of seed) {
            await withTenant(pg.db, tenantId, (tx) =>
                tx.insert(records).values({
                    tenantId,
                    listId: f.monto!.list_id,
                    createdBy: 1,
                    data: { [key('nombre')]: r.nombre, [key('monto')]: r.monto, [key('fecha')]: r.fecha },
                }),
            );
        }

        const dash = await service.create(tenantId, 1, { name: 'Panel', widgets: [] } as never);
        dashId = dash.id;
    });

    afterAll(async () => {
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(dashboards).where(eq(dashboards.tenantId, tenantId));
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(fields).where(eq(fields.tenantId, tenantId));
            await tx.delete(lists).where(eq(lists.tenantId, tenantId));
        });
        await pg?.stop();
    });

    const withWidgets = async (widgets: unknown[]): Promise<Record<string, unknown>> => {
        await service.update(tenantId, dashId, admin, { widgets: widgets as never });
        return service.widgetsData(tenantId, dashId, admin);
    };

    it('el período relativo del widget FILTRA de verdad (last_30_days)', async () => {
        const data = await withWidgets([
            {
                id: 'w1',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'Total',
                config: { metric: 'count' },
                layout: { x: 0, y: 0, w: 3, h: 2 },
            },
            {
                id: 'w2',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'Mes',
                config: { metric: 'count', period: { field_id: f.fecha!.id, preset: 'last_30_days' } },
                layout: { x: 3, y: 0, w: 3, h: 2 },
            },
        ]);
        expect((data.w1 as { value: number }).value).toBe(5);
        expect((data.w2 as { value: number }).value).toBe(3);
    });

    it('un preset de período inválido se ignora (no rompe el bundle)', async () => {
        const data = await withWidgets([
            {
                id: 'w1',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'X',
                config: { metric: 'count', period: { field_id: f.fecha!.id, preset: 'custom' } },
                layout: { x: 0, y: 0, w: 3, h: 2 },
            },
        ]);
        expect((data.w1 as { value: number }).value).toBe(5);
    });

    it('stat_delta compara ventanas consecutivas reales', async () => {
        const data = await withWidgets([
            {
                id: 'w1',
                type: 'stat_delta',
                list_id: f.monto!.list_id,
                title: 'Crecimiento',
                config: { metric: 'count', date_field_id: f.fecha!.id, period_days: 30 },
                layout: { x: 0, y: 0, w: 3, h: 2 },
            },
        ]);
        const d = data.w1 as { value: number; previous: number; delta_pct: number | null; period_days: number };
        // Últimos 30 días: 3 registros; los 30 anteriores: 1 (hace 40 días).
        expect(d.value).toBe(3);
        expect(d.previous).toBe(1);
        expect(d.delta_pct).toBe(200);
        expect(d.period_days).toBe(30);
    });

    it('la tabla devuelve columnas visibles + filas slug-keyed con orden y límite', async () => {
        const data = await withWidgets([
            {
                id: 'w1',
                type: 'table',
                list_id: f.monto!.list_id,
                title: 'Top montos',
                config: {
                    visible_field_ids: [f.nombre!.id, f.monto!.id],
                    sort_field_id: f.monto!.id,
                    sort_dir: 'desc',
                    limit: 2,
                },
                layout: { x: 0, y: 0, w: 6, h: 5 },
            },
        ]);
        const t = data.w1 as {
            columns: Array<{ label: string; slug: string; type: string }>;
            rows: Array<{ id: number; fields: Record<string, unknown> }>;
        };
        expect(t.columns.map((c) => c.slug)).toEqual(['nombre', 'monto']);
        expect(t.rows).toHaveLength(2);
        expect(t.rows.map((r) => r.fields.monto)).toEqual([5000, 1000]);
        expect(t.rows[0]!.fields.nombre).toBe('e');
    });

    it('v0.1.98 — widgets de contenido no evalúan datos (bundle devuelve {})', async () => {
        const data = await withWidgets([
            {
                id: 'h1',
                type: 'heading',
                list_id: 0,
                title: 'Sección ventas',
                config: { subtitle: 'KPIs del mes', style: { bg: '#0f172a', text: '#f8fafc' } },
                layout: { x: 0, y: 0, w: 12, h: 1 },
            },
            {
                id: 'k1',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'Total',
                config: { metric: 'count' },
                layout: { x: 0, y: 1, w: 3, h: 2 },
            },
        ]);
        expect(data.h1).toEqual({});
        expect((data.k1 as { value: number }).value).toBe(5);
    });

    it('v0.1.98 — settings del dashboard persisten (página: fondo/ancho/tipografía)', async () => {
        const page = { bg: '#f1f5f9', max_width: 1100, font: 'serif' };
        await service.update(tenantId, dashId, admin, { settings: { page } } as never);
        const got = await service.get(tenantId, dashId, admin);
        expect(got.settings).toEqual({ page });
        // Round-trip por create también.
        const d2 = await service.create(tenantId, 1, {
            name: 'Con página', widgets: [], settings: { page },
        } as never);
        const got2 = await service.get(tenantId, d2.id, admin);
        expect(got2.settings).toEqual({ page });
        await service.remove(tenantId, d2.id, admin);
    });

    it('v0.1.99 — gauge evalúa como KPI y el spark trae la serie de 30 días', async () => {
        const data = await withWidgets([
            {
                id: 'g1',
                type: 'gauge',
                list_id: f.monto!.list_id,
                title: 'Meta ventas',
                config: { metric: 'sum', metric_field_id: f.monto!.id, goal: 10000 },
                layout: { x: 0, y: 0, w: 3, h: 3 },
            },
            {
                id: 'k1',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'Con tendencia',
                config: { metric: 'count', spark_field_id: f.fecha!.id },
                layout: { x: 3, y: 0, w: 3, h: 2 },
            },
        ]);
        // gauge = suma total (la meta es del front)
        expect((data.g1 as { value: number }).value).toBe(6600);
        const k = data.k1 as { value: number; spark?: number[] };
        expect(k.value).toBe(5);
        // spark: los 30 días COMPLETOS (v0.1.286: los días sin registros valen
        // 0) y sólo los registros de la ventana (3).
        expect(Array.isArray(k.spark)).toBe(true);
        expect(k.spark!.length).toBe(30);
        expect(k.spark!.reduce((s, v) => s + v, 0)).toBe(3);
    });

    it('v0.1.100 — el período GLOBAL pisa el del widget y aplica a date_field_id', async () => {
        await service.update(tenantId, dashId, admin, {
            widgets: [
                {
                    id: 'w1',
                    type: 'kpi',
                    list_id: f.monto!.list_id,
                    title: 'Todo',
                    // Sin período propio pero SIN campo de fecha → el global no aplica.
                    config: { metric: 'count' },
                    layout: { x: 0, y: 0, w: 3, h: 2 },
                },
                {
                    id: 'w2',
                    type: 'kpi',
                    list_id: f.monto!.list_id,
                    title: 'Con período anual',
                    // Período propio this_year → el global (last_30_days) lo pisa.
                    config: { metric: 'count', period: { field_id: f.fecha!.id, preset: 'this_year' } },
                    layout: { x: 3, y: 0, w: 3, h: 2 },
                },
            ],
        } as never);
        const data = await service.widgetsData(tenantId, dashId, admin, 'last_30_days');
        expect((data.w1 as { value: number }).value).toBe(5); // sin campo fecha: intacto
        expect((data.w2 as { value: number }).value).toBe(3); // pisado a last_30_days
        // Preset global inválido → se ignora (el widget usa su propio período).
        const data2 = await service.widgetsData(tenantId, dashId, admin, 'nope');
        expect((data2.w2 as { value: number }).value).toBeGreaterThanOrEqual(3);
    });

    it('v0.1.105 — período PERSONALIZADO: rango fijo por widget y override global custom:from:to', async () => {
        // Ventana fija que cubre SOLO los registros de hace 1-20 días (a, b, c).
        const from = daysAgo(25);
        const to = daysAgo(0);
        const data = await withWidgets([
            {
                id: 'w1',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'Rango fijo',
                config: { metric: 'count', period: { field_id: f.fecha!.id, preset: 'custom', from, to } },
                layout: { x: 0, y: 0, w: 3, h: 2 },
            },
            {
                id: 'w2',
                type: 'kpi',
                list_id: f.monto!.list_id,
                title: 'Anual',
                config: { metric: 'count', period: { field_id: f.fecha!.id, preset: 'this_year' } },
                layout: { x: 3, y: 0, w: 3, h: 2 },
            },
        ]);
        expect((data.w1 as { value: number }).value).toBe(3);

        // Override GLOBAL con rango fijo: pisa el período de ambos widgets.
        // Ventana de hace 45→35 días → solo el registro d (hace ~40 días).
        const custom = `custom:${daysAgo(45)}:${daysAgo(35)}`;
        const g = await service.widgetsData(tenantId, dashId, admin, custom);
        expect((g.w1 as { value: number }).value).toBe(1);
        expect((g.w2 as { value: number }).value).toBe(1);

        // Extremos invertidos → se corrigen (mismo resultado, no 0 filas).
        const swapped = `custom:${daysAgo(35)}:${daysAgo(45)}`;
        const g2 = await service.widgetsData(tenantId, dashId, admin, swapped);
        expect((g2.w1 as { value: number }).value).toBe(1);
    });

    it('bucketing temporal: chart_line agrupa por mes (YYYY-MM) y respeta year', async () => {
        const data = await withWidgets([
            {
                id: 'w1',
                type: 'chart_line',
                list_id: f.monto!.list_id,
                title: 'Tendencia',
                config: { metric: 'count', date_field_id: f.fecha!.id, time_bucket: 'year' },
                layout: { x: 0, y: 0, w: 6, h: 4 },
            },
        ]);
        const groups = (data.w1 as { data: Array<{ label: string; value: number }> }).data;
        // Con bucket 'year' hay a lo sumo 3 buckets (año actual, quizá el
        // anterior por los -30/-40 días, y el de hace 400 días) — nunca 5
        // labels de fecha cruda.
        expect(groups.length).toBeLessThanOrEqual(3);
        expect(groups.every((g) => /^\d{4}$/.test(g.label))).toBe(true);
        expect(groups.reduce((s, g) => s + g.value, 0)).toBe(5);
    });


    it('v0.1.486 — mapa de calor (día de la semana × hora) e «insights» (tendencia + ranking comparados)', async () => {
        const cuando = await fieldsService.create(tenantId, 'ops', { label: 'Cuándo', type: 'datetime', slug: 'cuando' } as CreateFieldInput);
        const canal = await fieldsService.create(tenantId, 'ops', {
            label: 'Canal',
            type: 'select',
            slug: 'canal',
            config: { options: [{ value: 'web', label: 'Web' }, { value: 'tienda', label: 'Tienda' }] },
        } as CreateFieldInput);
        // 2026-11-30 es lunes y 2026-12-02 miércoles: dos el lunes a la MISMA hora, uno el miércoles.
        const extra = [
            { at: '2026-11-30T10:15:00.000Z', canal: 'web' },
            { at: '2026-11-30T10:45:00.000Z', canal: 'web' },
            { at: '2026-12-02T15:00:00.000Z', canal: 'tienda' },
        ];
        for (const r of extra) {
            await withTenant(pg.db, tenantId, (tx) =>
                tx.insert(records).values({
                    tenantId,
                    listId: f.monto!.list_id,
                    createdBy: 1,
                    data: { [`f${cuando.id}`]: r.at, [`f${canal.id}`]: r.canal, [`f${f.fecha!.id}`]: daysAgo(2) },
                }),
            );
        }
        const data = await withWidgets([
            { id: 'h1', type: 'heatmap', list_id: f.monto!.list_id, title: 'Cuándo', config: { metric: 'count', date_field_id: cuando.id }, layout: { x: 0, y: 0, w: 6, h: 4 } },
            { id: 'h2', type: 'heatmap', list_id: f.monto!.list_id, title: 'Por día', config: { metric: 'count', date_field_id: f.fecha!.id }, layout: { x: 6, y: 0, w: 6, h: 4 } },
            {
                id: 'i1',
                type: 'insights',
                list_id: f.monto!.list_id,
                title: 'Lo más importante',
                config: { metric: 'count', date_field_id: f.fecha!.id, group_by_field_id: canal.id },
                layout: { x: 0, y: 4, w: 6, h: 4 },
            },
        ]);
        const h1 = (data.h1 as { heatmap: { cells: Array<{ day: number; hour: number | null; value: number }>; hours: boolean } }).heatmap;
        expect(h1.hours).toBe(true);
        expect(h1.cells.map((c) => c.value).sort()).toEqual([1, 2]);
        const two = h1.cells.find((c) => c.value === 2)!;
        expect(two.hour).not.toBeNull();
        expect([1, 2]).toContain(two.day);
        // Una fecha SIN hora: sólo por día de la semana.
        const h2 = (data.h2 as { heatmap: { cells: Array<{ day: number; hour: number | null; value: number }>; hours: boolean } }).heatmap;
        expect(h2.hours).toBe(false);
        expect(h2.cells.every((c) => c.hour === null && c.day >= 1 && c.day <= 7)).toBe(true);
        expect(h2.cells.reduce((s, c) => s + c.value, 0)).toBe(8);
        // «Lo más importante»: la tendencia por mes y el ranking por canal, ya comparados.
        const i1 = (data.i1 as { insights: { trend: { data: unknown[]; compare?: unknown }; ranking: { data: Array<{ label: string; value: number }>; compare?: unknown } } }).insights;
        expect(i1.trend.data.length).toBeGreaterThan(0);
        expect(i1.trend.compare).toBeTruthy();
        expect(i1.ranking.data.find((r) => r.label === 'web')?.value).toBe(2);
        expect(i1.ranking.compare).toBeTruthy();
    });
});
