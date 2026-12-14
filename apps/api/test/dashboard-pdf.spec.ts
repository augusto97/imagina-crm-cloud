import { describe, expect, it } from 'vitest';
import { dashboardPdfBundle, type TenantFormat, type WidgetReport } from '@imagina-base/shared';
import { kpiGridRows, pdfSections, renderDashboardPdfLocal, type DashboardPdfBlock } from '../src/dashboard-sharing/dashboard-pdf';
import { imageKindOf, pdfPeriodText } from '../src/dashboard-sharing/dashboard-pdf.service';
import { gridRows, gridWidthPx, rowItems, type GridItem } from '../src/dashboard-sharing/dashboard-pdf-grid';

/** PNG de 1×1 (transparente). */
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const kpi = (title: string): WidgetReport => ({ kind: 'kpi', title, subtitle: null, value: 16, valueText: '16', goal: null, delta: null, gauge: false, compare: null }) as unknown as WidgetReport;
const cats = (title: string, chart: 'bar' | 'pie' | 'funnel' | 'line'): WidgetReport =>
    ({
        kind: 'categories',
        title,
        subtitle: null,
        chart,
        dimension: 'Etapa',
        metricName: 'Conteo',
        compare: null,
        trend: null,
        rows: [
            { key: 'a', label: 'Nuevo', value: 6, raw: 6, text: '6', color: '#0e88a8' },
            { key: 'b', label: 'Ganado', value: 2, raw: 2, text: '2', color: '#095468' },
        ],
        total: 8,
        totalText: '8',
    }) as unknown as WidgetReport;

const format = { date_format: 'dmy', number_format: 'dot_comma', time_format: 'h24' } as unknown as TenantFormat;

describe('v0.1.480 — el PDF del tablero con aspecto de informe (ADR-S116)', () => {
    it('v0.1.499 — los indicadores seguidos van en una grilla; los gráficos, a lo ancho', () => {
        const r = (report: WidgetReport): DashboardPdfBlock => ({ kind: 'report', report });
        const label = (x: ReturnType<typeof pdfSections>[number]): string => (x.kind === 'kpis' ? x.reports.map((k) => k.title).join('+') : x.block.kind === 'report' ? x.block.report.title : x.block.kind);
        expect(pdfSections([r(kpi('A')), r(kpi('B')), r(cats('C', 'bar')), r(cats('L', 'line')), r(kpi('D'))]).map(label)).toEqual(['A+B', 'C', 'L', 'D']);
        expect(pdfSections([])).toEqual([]);
        const titles = (g: ReturnType<typeof kpiGridRows>): string[][][] => g.map((x) => x.rows.map((row) => row.map((k) => k.title)));
        // Tres por fila; cuatro cortos van en una fila; cinco: tres y dos.
        expect(kpiGridRows([kpi('A'), kpi('B'), kpi('C')]).map((g) => g.cols)).toEqual([3]);
        expect(kpiGridRows([kpi('A'), kpi('B'), kpi('C'), kpi('D')]).map((g) => g.cols)).toEqual([4]);
        expect(titles(kpiGridRows(['A', 'B', 'C', 'D', 'E'].map(kpi)))).toEqual([[['A', 'B', 'C'], ['D', 'E']]]);
        // Cuatro cifras largas: dos y dos (no se encogen hasta no leerse).
        const long = (t: string): WidgetReport => ({ ...(kpi(t) as object), valueText: '$123.456.789' }) as unknown as WidgetReport;
        expect(kpiGridRows(['A', 'B', 'C', 'D'].map(long)).map((g) => g.cols)).toEqual([2]);
        // Los medidores con meta (más altos) van en su propia fila.
        const gauge = (t: string): WidgetReport => ({ ...(kpi(t) as object), gauge: true, goal: { value: 20, text: '20', pct: 80 } }) as unknown as WidgetReport;
        expect(kpiGridRows([kpi('A'), gauge('G'), kpi('B')]).map((g) => g.rows.flat().map((k) => k.title))).toEqual([['A'], ['G'], ['B']]);
    });

    it('el período en palabras, con las fechas de la empresa y la comparación', () => {
        const now = new Date('2026-11-15T15:00:00Z');
        expect(pdfPeriodText({ period_preset: 'this_month', compare: 'previous' }, 'America/Bogota', format, now)).toBe('Del 01/11/2026 al 30/11/2026 · vs período anterior');
        expect(pdfPeriodText({ period_preset: 'custom:2026-10-01:2026-10-31', compare: 'last_year' }, 'America/Bogota', format, now)).toBe('Del 01/10/2026 al 31/10/2026 · vs año pasado');
        expect(pdfPeriodText({ period_preset: 'today' }, 'America/Bogota', format, now)).toBe('El 15/11/2026');
        // Sin período del tablero (cada gráfico con el suyo): el PDF no lo dice.
        expect(pdfPeriodText({}, 'America/Bogota', format, now)).toBeNull();
    });

    it('sólo PNG o JPG sirven de logo', () => {
        expect(imageKindOf(Buffer.from(PNG_1PX, 'base64'))).toBe('png');
        expect(imageKindOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
        expect(imageKindOf(Buffer.from('<svg/>'))).toBeNull();
    });

    it('arma un PDF válido con el logo, el encabezado de la marca y los gráficos', async () => {
        const pdf = await renderDashboardPdfLocal({
            title: 'Ventas',
            description: 'Pipeline, monto por etapa y cierres.',
            companyName: 'Café Aurora',
            logo: `data:image/png;base64,${PNG_1PX}`,
            periodText: 'Del 01/11/2026 al 30/11/2026',
            dateText: '03/12/2026 09:00',
            reports: [kpi('Oportunidades'), kpi('Monto'), cats('Embudo', 'funnel'), cats('Por origen', 'pie'), cats('Tendencia', 'line')],
        });
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        expect(pdf.length).toBeGreaterThan(5000);
        // Un logo que no es PNG ni JPG se ignora: igual sale el PDF.
        const noLogo = await renderDashboardPdfLocal({ title: 'Vacío', logo: 'data:image/svg+xml;base64,PHN2Zy8+', reports: [] });
        expect(noLogo.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('v0.1.493 — los títulos, textos y separadores van a lo ancho y cortan la grilla de indicadores', () => {
        const r = (report: WidgetReport): DashboardPdfBlock => ({ kind: 'report', report });
        const sections = pdfSections([
            { kind: 'heading', title: 'Resumen', subtitle: 'Lo del mes' },
            r(kpi('A')),
            r(kpi('B')),
            r(kpi('C')),
            { kind: 'text', text: 'Hola' },
            r(kpi('D')),
            { kind: 'divider' },
        ]);
        const label = (x: (typeof sections)[number]): string => (x.kind === 'kpis' ? x.reports.map((k) => k.title).join('+') : x.block.kind);
        expect(sections.map(label)).toEqual(['heading', 'A+B+C', 'text', 'D', 'divider']);
    });

    it('v0.1.493 — el PDF lleva los títulos de sección y el texto con formato (con el enlace que se puede pulsar)', async () => {
        const pdf = await renderDashboardPdfLocal({
            title: 'Resumen del mes',
            style: 'informe',
            reports: [kpi('Ventas')],
            blocks: [
                { kind: 'heading', title: 'Resumen', subtitle: 'Lo del mes' },
                { kind: 'text', title: 'Notas', text: '## Lo bueno\nVendimos **más** → bien.\n- Uno\n- Dos\nVer [el detalle](https://ejemplo.com/x).' },
                { kind: 'report', report: kpi('Ventas') },
                { kind: 'divider' },
            ],
        });
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        expect(pdf.toString('latin1')).toContain('https://ejemplo.com/x');
        // Sólo títulos y textos (sin gráficos): igual sale, con el aviso.
        const onlyText = await renderDashboardPdfLocal({ title: 'Notas', reports: [], blocks: [{ kind: 'text', text: 'Hola' }] });
        expect(onlyText.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('v0.1.500 — el PDF copia el armado del tablero: filas, columnas, huecos y widgets apilados', () => {
        const it = (name: string, x: number, y: number, w: number, h: number): GridItem<string> => ({ x, y, w, h, item: name });
        // Fila 1: cuatro KPIs de 3. Fila 2: dos KPIs apilados a la izquierda junto a un gráfico de 8; Fila 3: uno de 6 con hueco a la derecha.
        const rows = gridRows([
            it('K1', 0, 0, 3, 2), it('K2', 3, 0, 3, 2), it('K3', 6, 0, 3, 2), it('K4', 9, 0, 3, 2),
            it('A', 0, 2, 4, 2), it('G', 4, 2, 8, 4), it('B', 0, 4, 4, 2),
            it('S', 0, 6, 6, 3),
        ]);
        expect(rows).toHaveLength(3);
        expect(rows[0]!.cols.map((c) => [c.x0, c.x1, c.item?.item])).toEqual([[0, 3, 'K1'], [3, 6, 'K2'], [6, 9, 'K3'], [9, 12, 'K4']]);
        // La columna de la izquierda apila A y B; G al lado.
        expect(rows[1]!.cols.map((c) => [c.x0, c.x1, c.item?.item ?? c.rows?.map((r) => rowItems(r).map((i) => i.item).join('+')).join('/')])).toEqual([[0, 4, 'A/B'], [4, 12, 'G']]);
        // El hueco del tablero queda vacío (no se estira el widget).
        expect(rows[2]!.cols.map((c) => [c.x0, c.x1, c.item?.item ?? null])).toEqual([[0, 6, 'S'], [6, 12, null]]);
        // Los anchos suman el total con la separación de la grilla.
        expect(gridWidthPx(6, 1040) * 2 + 12).toBeCloseTo(gridWidthPx(12, 1040));
    });

    it('v0.1.500 — con la posición de los widgets sale en hoja horizontal; sin ella, vertical', async () => {
        const kpiAt = (t: string, x: number): DashboardPdfBlock => ({ kind: 'report', report: kpi(t), layout: { x, y: 0, w: 4, h: 2 } });
        const grid = await renderDashboardPdfLocal({
            title: 'Tablero',
            reports: [],
            blocks: [
                { kind: 'heading', title: 'Resumen', layout: { x: 0, y: 0, w: 12, h: 1 } },
                { ...kpiAt('A', 0), layout: { x: 0, y: 1, w: 4, h: 2 } },
                { ...kpiAt('B', 4), layout: { x: 4, y: 1, w: 4, h: 2 } },
                { kind: 'report', report: cats('Por origen', 'pie'), layout: { x: 8, y: 1, w: 4, h: 4 } },
                { kind: 'report', report: cats('Embudo', 'funnel'), layout: { x: 0, y: 3, w: 8, h: 4 } },
            ],
        });
        expect(grid.subarray(0, 5).toString()).toBe('%PDF-');
        expect(grid.toString('latin1')).toMatch(/MediaBox \[0 0 841\.89 595\.28\]/);
        const portrait = await renderDashboardPdfLocal({ title: 'Tablero', reports: [kpi('A')] });
        expect(portrait.toString('latin1')).toMatch(/MediaBox \[0 0 595\.28 841\.89\]/);
    });

    it('la consulta de «Descargar PDF»: período, comparación y filtros válidos (un JSON roto se ignora)', () => {
        expect(dashboardPdfBundle({ period: 'this_month', compare: 'previous', filters: JSON.stringify([{ field_id: 3, value: 'x' }]) })).toEqual({
            period_preset: 'this_month',
            compare: 'previous',
            filters: [{ field_id: 3, value: 'x' }],
        });
        expect(dashboardPdfBundle({ filters: '{roto' })).toEqual({});
        expect(dashboardPdfBundle({})).toEqual({});
    });
});
