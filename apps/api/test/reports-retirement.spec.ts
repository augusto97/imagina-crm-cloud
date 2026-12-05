import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dashboards, tenants, users } from '../src/db/schema';
import { startPostgres, type TestPg } from './helpers/containers';

/**
 * v0.1.492-493 (ADR-S118) — Se retiran los Informes. La migración 0144
 * convierte cada informe en un tablero (mismo orden, mismos datos, misma
 * visibilidad, su período por defecto) y pasa sus envíos al tablero; la 0145
 * borra la tabla. Como la 0145 ya corrió al levantar la base, la prueba
 * vuelve a crear la tabla con la 0142, convierte con la 0144 y comprueba que
 * la 0145 la borra (y que se niega si quedan informes sin convertir).
 */
describe('v0.1.492-493 — los informes pasan a ser tableros y su tabla se borra (migraciones 0144 y 0145)', () => {
    let pg: TestPg;
    const mig = (name: string): string => readFileSync(join(__dirname, `../src/db/migrations/${name}.sql`), 'utf8').replaceAll('--> statement-breakpoint', '');

    beforeAll(async () => {
        pg = await startPostgres();
    }, 120_000);

    afterAll(async () => {
        await pg?.stop();
    });

    it('cada bloque queda como un widget, en orden; los envíos pasan al tablero; la tabla se borra', async () => {
        await pg.pool.query(mig('0142_reports'));
        const [t] = await pg.db.insert(tenants).values({ slug: 'retiro', name: 'Retiro SA', plan: 'trial', status: 'trialing' }).returning();
        const [u] = await pg.db.insert(users).values({ email: 'duena@retiro.test', name: 'Dueña', passwordHash: 'x' }).returning();
        const kpi = { type: 'kpi', list_id: 7, title: 'Ventas', config: { metric: 'sum', metric_field_id: 9 } };
        const blocks = [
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
        ];
        const {
            rows: [rep],
        } = await pg.pool.query<{ id: string }>(
            `INSERT INTO reports (tenant_id, name, description, visibility, allowed_roles, created_by, settings, blocks)
             VALUES ($1, 'Resumen del mes', 'Para el cliente', 'roles', '["manager"]', $2, $3, $4) RETURNING id`,
            [t!.id, u!.id, JSON.stringify({ period: 'this_month', compare: 'previous', icon: null, color: null }), JSON.stringify(blocks)],
        );
        const reportId = Number(rep!.id);
        const {
            rows: [sub],
        } = await pg.pool.query<{ id: string }>(
            `INSERT INTO dashboard_subscriptions (tenant_id, report_id, owner_id, frequency, recipient_emails, attach_pdf)
             VALUES ($1, $2, $3, 'monthly', '["jefe@retiro.test"]', true) RETURNING id`,
            [t!.id, reportId, u!.id],
        );

        await pg.pool.query(mig('0144_retire_reports'));

        const [dash] = await pg.db.select().from(dashboards).where(eq(dashboards.tenantId, t!.id));
        expect(dash).toBeDefined();
        expect(dash!.name).toBe('Resumen del mes');
        expect(dash!.description).toBe('Para el cliente');
        expect(dash!.visibility).toBe('roles');
        expect(dash!.allowedRoles).toEqual(['manager']);
        expect(dash!.userId).toBe(u!.id);
        expect(dash!.settings).toEqual({ style: 'informe', default_period: 'this_month', default_compare: 'previous', from_report_id: reportId });

        const ws = dash!.widgets as Array<{ id: string; type: string; title: string; list_id: number; config: Record<string, unknown>; layout: { x: number; y: number; w: number; h: number } }>;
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
        expect(new Set(ws.map((w) => w.id)).size).toBe(ws.length);

        const {
            rows: [moved],
        } = await pg.pool.query('SELECT dashboard_id, report_id, frequency, attach_pdf, recipient_emails FROM dashboard_subscriptions WHERE id = $1', [sub!.id]);
        expect(moved).toMatchObject({ dashboard_id: String(dash!.id), report_id: null, frequency: 'monthly', attach_pdf: true, recipient_emails: ['jefe@retiro.test'] });
        expect((await pg.pool.query('SELECT count(*)::int AS n FROM reports')).rows[0].n).toBe(0);

        // Correrla otra vez no duplica nada.
        await pg.pool.query(mig('0144_retire_reports'));
        expect(await pg.db.select().from(dashboards).where(eq(dashboards.tenantId, t!.id))).toHaveLength(1);

        // 0145: con un informe sin convertir se niega; vacía, borra la tabla y la columna.
        await pg.pool.query(`INSERT INTO reports (tenant_id, name, created_by) VALUES ($1, 'Suelto', $2)`, [t!.id, u!.id]);
        await expect(pg.pool.query(mig('0145_drop_reports'))).rejects.toThrow(/Quedan informes sin convertir/);
        await pg.pool.query('DELETE FROM reports');
        await pg.pool.query(mig('0145_drop_reports'));
        expect((await pg.pool.query(`SELECT to_regclass('public.reports') AS t`)).rows[0].t).toBeNull();
        const cols = await pg.pool.query(
            `SELECT column_name FROM information_schema.columns WHERE table_name = 'dashboard_subscriptions' AND column_name = 'report_id'`,
        );
        expect(cols.rows).toHaveLength(0);
    });
});
