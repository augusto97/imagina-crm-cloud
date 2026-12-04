import { describe, expect, it } from 'vitest';

import type { WidgetSpec } from '@/types/dashboard';

import { mobileLayout } from './mobileLayout';

const w = (id: string, type: string, x: number, y: number, width: number, h: number, hm?: number): WidgetSpec =>
    ({ id, type, title: id, list_id: 1, config: {}, layout: { x, y, w: width, h, ...(hm !== undefined ? { hm } : {}) } }) as unknown as WidgetSpec;

describe('el tablero en el celular (v0.1.489)', () => {
    it('los indicadores van de a dos y el resto a todo el ancho, en el orden del escritorio', () => {
        const out = mobileLayout([
            w('chart', 'chart_line', 0, 2, 12, 4),
            w('k2', 'kpi', 3, 0, 3, 2),
            w('k1', 'kpi', 0, 0, 3, 2),
            w('g', 'gauge', 6, 0, 3, 3),
            w('k3', 'stat_delta', 9, 0, 3, 2),
        ]);
        expect(out.map((o) => [o.i, o.x, o.w, o.h, o.partner])).toEqual([
            ['k1', 0, 1, 2, 'k2'],
            ['k2', 1, 1, 2, 'k1'],
            // Los dos de la fila con el alto mayor.
            ['g', 0, 1, 3, 'k3'],
            ['k3', 1, 1, 3, 'g'],
            ['chart', 0, 2, 4, null],
        ]);
        expect(out.map((o) => o.y)).toEqual([0, 0, 2, 2, 5]);
    });

    it('«Nuevo vs. anterior» en pareja pide una fila más (su comparación ocupa dos renglones)', () => {
        const out = mobileLayout([w('k', 'kpi', 0, 0, 3, 2), w('sd', 'stat_delta', 3, 0, 3, 2)]);
        expect(out.map((o) => o.h)).toEqual([3, 3]);
        // Con un alto propio del celular, manda ese.
        const own = mobileLayout([w('k', 'kpi', 0, 0, 3, 2), w('sd', 'stat_delta', 3, 0, 3, 2, 2)]);
        expect(own.map((o) => o.h)).toEqual([2, 2]);
        // Un medidor en pareja no pasa de 3 filas (el del escritorio medía 4 y dejaba vacía la otra tarjeta).
        expect(mobileLayout([w('k', 'kpi', 0, 0, 3, 2), w('g', 'gauge', 3, 0, 3, 4)]).map((o) => o.h)).toEqual([3, 3]);
    });

    it('uno chico sin pareja va completo; un indicador ancho en el escritorio también', () => {
        const out = mobileLayout([
            w('k1', 'kpi', 0, 0, 3, 2),
            w('t', 'table', 3, 0, 9, 5),
            w('wide', 'kpi', 0, 5, 8, 2),
            w('k2', 'kpi', 8, 5, 4, 2, 3),
        ]);
        expect(out.map((o) => [o.i, o.w, o.h])).toEqual([
            ['k1', 2, 2],
            ['t', 2, 5],
            ['wide', 2, 2],
            // El alto propio del celular (`hm`) manda.
            ['k2', 2, 3],
        ]);
    });
});
