import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dashboards, dashboardSubscriptions, reports, tenants, users } from '../src/db/schema';
import { startPostgres, type TestPg } from './helpers/containers';

/**
 * v0.1.492 (ADR-S118) — Se retiran los Informes: la migración 0144 convierte
 * cada informe en un tablero (mismo orden, mismos datos, misma visibilidad,
 * su período por defecto) y pasa sus envíos programados al tablero. Se corre
 * la migración otra vez sobre informes cargados después (es idempotente: lo
 * que convierte lo borra).
 */
describe('v0.1.492 — los informes pasan a ser tableros (migración 0144)', () => {
    let pg: TestPg;
    const sql = readFileSync(join(__dirname, '../src/db/migrations/0144_retire_reports.sql'), 'utf8');

    beforeAll(async () => {
        pg = await startPostgres();
    }, 120_000);

    afterAll(async () => {
        await pg?.stop();
    });

    it('cada bloque queda como un widget, en orden; los envíos pasan al tablero; los informes desaparecen', async () => {
        const [t] = await pg.db.insert(tenants).values({ slug: 'retiro', name: 'Retiro SA', plan: 'trial', status: 'trialing' }).returning();
        const [u] = await pg.db.insert(users).values({ email: 'duena@retiro.test', name: 'Dueña', passwordHash: 'x' }).returning();
        const kpi = { type: 'kpi', list_id: 7, title: 'Ventas', config: { metric: 'sum', metric_field_id: 9 } };
        const [rep] = await pg.db
            .insert(reports)
            .values({
                tenantId: t!.id,
                name: 'Resumen del mes',
                description: 'Para el cliente',
                visibility: 'roles',
                allowedRoles: ['manager'],
                createdBy: u!.id,
                settings: { period: 'this_month', compare: 'previous', icon: null, color: null },
                blocks: [
                    { id: 'a', type: 'heading', text: 'Resumen', subtitle: 'Lo del mes' },
                    { id: 'b', type: 'text', text: 'Vendimos **más** que nunca. Ver [el detalle](https://ejemplo.com/x).' },
                    { id: 'c', type: 'widget', widget: kpi },
                    { id: 'd', type: 'page_break' },
                    {
                        id: 'e',
                        type: 'columns',
                        children: [
                            { id: 'e1', type: 'widget', widget: { type: 'chart_bar', list_id: 7, title: 'Por origen', config: {} } },
                            { id: 'e2', type: 'widget', widget: { type: 'table', list_id: 8, title: 'Últimos', config: { limit: 5 } } },
                        ],
                    },
                    { id: 'f', type: 'divider' },
                ],
            })
            .returning();
        const [sub] = await pg.db
            .insert(dashboardSubscriptions)
            .values({ tenantId: t!.id, reportId: rep!.id, ownerId: u!.id, frequency: 'monthly', recipientEmails: ['jefe@retiro.test'], attachPdf: true })
            .returning();

        await pg.pool.query(sql);

        const [dash] = await pg.db.select().from(dashboards).where(eq(dashboards.tenantId, t!.id));
        expect(dash).toBeDefined();
        expect(dash!.name).toBe('Resumen del mes');
        expect(dash!.description).toBe('Para el cliente');
        expect(dash!.visibility).toBe('roles');
        expect(dash!.allowedRoles).toEqual(['manager']);
        expect(dash!.userId).toBe(u!.id);
        expect(dash!.settings).toEqual({ style: 'informe', default_period: 'this_month', default_compare: 'previous', from_report_id: rep!.id });

        const ws = dash!.widgets as Array<{ type: string; title: string; list_id: number; config: Record<string, unknown>; layout: { x: number; y: number; w: number; h: number } }>;
        expect(ws.map((w) => w.type)).toEqual(['heading', 'text', 'kpi', 'chart_bar', 'table', 'divider']);
        expect(ws[0]).toMatchObject({ title: 'Resumen', list_id: 0, config: { subtitle: 'Lo del mes' }, layout: { x: 0, y: 0, w: 12, h: 1 } });
        // El formato sencillo queda en texto plano.
        expect(ws[1]!.config.text).toBe('Vendimos más que nunca. Ver el detalle (https://ejemplo.com/x).');
        // El dato es el MISMO widget.
        expect(ws[2]).toMatchObject({ title: 'Ventas', list_id: 7, config: kpi.config, layout: { x: 0, w: 12, h: 2 } });
        // Las columnas, lado a lado y con el alto del mayor (la tabla: 5).
        expect(ws[3]!.layout).toEqual({ x: 0, y: ws[2]!.layout.y + 2, w: 6, h: 5 });
        expect(ws[4]!.layout).toEqual({ x: 6, y: ws[2]!.layout.y + 2, w: 6, h: 5 });
        expect(ws[5]!.layout.y).toBe(ws[3]!.layout.y + 5);
        expect(new Set(ws.map((w) => (w as unknown as { id: string }).id)).size).toBe(ws.length);

        const [moved] = await pg.db.select().from(dashboardSubscriptions).where(eq(dashboardSubscriptions.id, sub!.id));
        expect(moved).toMatchObject({ dashboardId: dash!.id, reportId: null, frequency: 'monthly', attachPdf: true, recipientEmails: ['jefe@retiro.test'] });

        expect(await pg.db.select().from(reports)).toHaveLength(0);
        // Correrla otra vez no duplica nada.
        await pg.pool.query(sql);
        expect(await pg.db.select().from(dashboards).where(eq(dashboards.tenantId, t!.id))).toHaveLength(1);
    });
});
