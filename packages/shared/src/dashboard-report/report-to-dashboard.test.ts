import { describe, expect, it } from 'vitest';

import { plainReportText, reportBlocksToWidgets, reportDashboardSettings } from './report-to-dashboard';

describe('un informe como tablero (v0.1.493, la regla de la migración 0144)', () => {
    it('cada bloque en su orden; columnas lado a lado con el alto del mayor; el salto de página no pasa', () => {
        const ws = reportBlocksToWidgets('r9', [
            { id: 'a', type: 'heading', text: 'Resumen', subtitle: 'Mes' },
            { id: 'b', type: 'text', text: 'Vendimos **más**. Ver [esto](https://x.com/a).' },
            { id: 'c', type: 'widget', widget: { type: 'kpi', list_id: 7, title: 'Ventas', config: { metric: 'sum' } } },
            { id: 'd', type: 'page_break' },
            { id: 'e', type: 'columns', children: [{ widget: { type: 'chart_bar', list_id: 7, title: 'A', config: {} } }, { widget: { type: 'table', list_id: 8, title: 'B' } }] },
            { id: 'f', type: 'divider' },
        ]);
        expect(ws.map((w) => [w.type, w.layout.x, w.layout.y, w.layout.w, w.layout.h])).toEqual([
            ['heading', 0, 0, 12, 1],
            ['text', 0, 1, 12, 2],
            ['kpi', 0, 3, 12, 2],
            ['chart_bar', 0, 5, 6, 5],
            ['table', 6, 5, 6, 5],
            ['divider', 0, 10, 12, 1],
        ]);
        // El texto conserva su formato (el bloque de texto lo entiende desde v0.1.493).
        expect(ws[1]!.config.text).toBe('Vendimos **más**. Ver [esto](https://x.com/a).');
        expect(ws[2]).toMatchObject({ list_id: 7, title: 'Ventas', config: { metric: 'sum' } });
        expect(new Set(ws.map((w) => w.id)).size).toBe(ws.length);
    });

    it('lo roto no pasa y no rompe lo demás', () => {
        expect(reportBlocksToWidgets('r1', 'nada')).toEqual([]);
        expect(reportBlocksToWidgets('r1', [null, { type: 'widget', widget: 'x' }, { type: 'heading', text: 'Ok' }]).map((w) => w.type)).toEqual(['heading']);
        expect(plainReportText('**a** [b](javascript:alert(1))')).toBe('a [b](javascript:alert(1))');
    });

    it('los ajustes: estilo Informe, su período por defecto y de dónde vino', () => {
        expect(reportDashboardSettings({ period: 'this_month', compare: '' }, 5)).toEqual({ style: 'informe', default_period: 'this_month', from_report_id: 5 });
    });
});
