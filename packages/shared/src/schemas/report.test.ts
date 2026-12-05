import { describe, expect, it } from 'vitest';

import { buildWidgetReport, type ReportContext, type ReportField } from '../dashboard-report/report';
import { reportWorkbookSheets } from '../dashboard-report/report-xlsx';
import { buildXlsxWorkbook, uniqueSheetNames } from '../xlsx/workbook';
import { openXlsx } from '../xlsx/reader';
import { reportCompareText, reportPeriodText } from './report';

const fields: ReportField[] = [
    { id: 1, type: 'select', label: 'Estado', config: { options: [{ value: 'pendiente', label: 'Pendiente', color: 'amber' }, { value: 'pagada', label: 'Pagada', color: 'green' }] } },
    { id: 3, type: 'currency', label: 'Monto', config: { currency: 'COP', precision: 0 } },
];
const ctx: ReportContext = {
    field: (id) => fields.find((f) => f.id === Number(id)),
    userName: () => null,
    format: { number_format: 'dot_comma', date_format: 'dmy', time_format: 'h24' },
    listName: (id) => (id === 1 ? 'Facturas' : 'Clientes'),
};

describe('el período en palabras y el Excel del tablero (lo que quedó de los informes)', () => {
    it('el período y la comparación en palabras', () => {
        expect(reportPeriodText('')).toBe('El de cada gráfico');
        expect(reportPeriodText('this_month')).toBe('Este mes');
        expect(reportPeriodText('custom:2026-10-01:2026-10-31')).toMatch(/oct/);
        expect(reportCompareText('previous')).toBe('Comparado con el período anterior');
        expect(reportCompareText('none')).toBe('Sin comparar');
        expect(reportCompareText('')).toBe('');
    });

    it('Excel: portada + una hoja por bloque, nombres únicos y fórmulas neutralizadas', () => {
        const kpi = buildWidgetReport({ type: 'kpi', title: 'Facturado', list_id: 1, config: { metric: 'sum', metric_field_id: 3 } }, { value: 1250000 }, ctx)!;
        const bars = buildWidgetReport(
            { type: 'chart_bar', title: 'Facturado', list_id: 1, config: { group_by_field_id: 1, metric: 'sum', metric_field_id: 3 } },
            { data: [{ label: 'pendiente', value: 750000 }, { label: 'pagada', value: 500000 }] },
            ctx,
        )!;
        const sheets = reportWorkbookSheets({
            name: 'Resumen =HYPERLINK("x")',
            periodText: 'Este mes',
            compareText: 'Comparado con el período anterior',
            dateText: '21/10/2026 08:00',
            entries: [
                { title: 'Facturado', subtitle: 'Suma · Facturas', report: kpi },
                { title: 'Facturado', report: bars },
                { title: 'Clientes nuevos', report: null, error: 'No tienes acceso a esta lista.' },
            ],
        });
        expect(sheets.map((s) => s.name)).toEqual(['Informe', 'Facturado', 'Facturado (2)', 'Clientes nuevos']);
        const book = openXlsx(buildXlsxWorkbook(sheets));
        expect(book.sheets.map((s) => s.name)).toEqual(['Informe', 'Facturado', 'Facturado (2)', 'Clientes nuevos']);
        const cell = (sheet: number, r: number, c: number) => book.readSheet(sheet).rows.find((x) => x.r === r)?.cells[c] ?? null;
        // La portada: el nombre como TEXTO (nunca fórmula), el período y el índice.
        expect(cell(0, 1, 0)).toEqual({ t: 'str', v: 'Resumen =HYPERLINK("x")' });
        expect(cell(0, 2, 1)).toEqual({ t: 'str', v: 'Este mes' });
        const cover = book.readSheet(0).rows.map((r) => r.cells.map((c) => (c && 'v' in c ? c.v : null)));
        expect(cover.some((r) => r[0] === 'Clientes nuevos' && String(r[2]).includes('No tienes acceso'))).toBe(true);
        // El gráfico: sus grupos con la ETIQUETA y el valor como NÚMERO.
        const bar = book.readSheet(2).rows.map((r) => r.cells.map((c) => (c && 'v' in c ? c.v : null)));
        expect(bar.some((r) => r[0] === 'Pendiente' && r[1] === 750000)).toBe(true);
        expect(bar.some((r) => r[0] === 'Pagada' && r[1] === 500000)).toBe(true);
        // El bloque que no se pudo calcular deja su motivo.
        expect(book.readSheet(3).rows.some((r) => r.cells.some((c) => c?.t === 'str' && c.v.includes('No tienes acceso')))).toBe(true);
        expect(uniqueSheetNames(['a/b', 'A/B', 'x'.repeat(40)])).toEqual(['a b', 'A B (2)', 'x'.repeat(31)]);
    });
});
