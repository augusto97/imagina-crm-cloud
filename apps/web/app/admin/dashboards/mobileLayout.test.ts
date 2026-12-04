import { describe, expect, it } from 'vitest';

import type { WidgetSpec } from '@/types/dashboard';

import { hmForUnits, mobileLayout, unitsForPx } from './mobileLayout';

const w = (id: string, type: string, x: number, y: number, width: number, h: number, hm?: number): WidgetSpec =>
    ({ id, type, title: id, list_id: 1, config: {}, layout: { x, y, w: width, h, ...(hm !== undefined ? { hm } : {}) } }) as unknown as WidgetSpec;

// Los altos del celular van en MEDIAS filas (v0.1.490): 2 medias = 1 fila del escritorio.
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
            ['k1', 0, 1, 4, 'k2'],
            ['k2', 1, 1, 4, 'k1'],
            // Los dos de la fila con el alto mayor.
            ['g', 0, 1, 6, 'k3'],
            ['k3', 1, 1, 6, 'g'],
            ['chart', 0, 2, 8, null],
        ]);
        expect(out.map((o) => o.y)).toEqual([0, 0, 4, 4, 10]);
    });

    it('«Nuevo vs. anterior» en pareja pide una fila más (su comparación ocupa dos renglones)', () => {
        const out = mobileLayout([w('k', 'kpi', 0, 0, 3, 2), w('sd', 'stat_delta', 3, 0, 3, 2)]);
        expect(out.map((o) => o.h)).toEqual([6, 6]);
        // Con un alto propio del celular, manda ese.
        const own = mobileLayout([w('k', 'kpi', 0, 0, 3, 2), w('sd', 'stat_delta', 3, 0, 3, 2, 2)]);
        expect(own.map((o) => o.h)).toEqual([4, 4]);
        // Un medidor en pareja no pasa de 3 filas (el del escritorio medía 4 y dejaba vacía la otra tarjeta).
        expect(mobileLayout([w('k', 'kpi', 0, 0, 3, 2), w('g', 'gauge', 3, 0, 3, 4)]).map((o) => o.h)).toEqual([6, 6]);
    });

    it('uno chico sin pareja va completo; un indicador ancho en el escritorio también', () => {
        const out = mobileLayout([
            w('k1', 'kpi', 0, 0, 3, 2),
            w('t', 'table', 3, 0, 9, 5),
            w('wide', 'kpi', 0, 5, 8, 2),
            w('k2', 'kpi', 8, 5, 4, 2, 3),
        ]);
        expect(out.map((o) => [o.i, o.w, o.h])).toEqual([
            ['k1', 2, 4],
            ['t', 2, 10],
            ['wide', 2, 4],
            // El alto propio del celular (`hm`) manda.
            ['k2', 2, 6],
        ]);
    });
});

describe('el alto medido del contenido (v0.1.490)', () => {
    it('las medias filas que pide un contenido (38 px cada una), con tolerancia de un pelo', () => {
        // 2 medias = 64 px; 4 = 140 px (una fila del escritorio de 2); 8 = 292 px.
        expect(unitsForPx(140)).toBe(4);
        expect(unitsForPx(292.5)).toBe(8);
        expect(unitsForPx(304.5)).toBe(9);
        expect(unitsForPx(10)).toBe(2);
        // Al guardar un alto propio se redondea a filas enteras hacia arriba.
        expect(hmForUnits(9)).toBe(5);
        expect(hmForUnits(8)).toBe(4);
    });
    it('el medido manda sobre el del escritorio en los que van de arriba abajo; no en las líneas ni si hay alto propio', () => {
        const fit = new Map([['b', 5], ['l', 5], ['own', 5]]);
        const out = mobileLayout([w('b', 'chart_bar', 0, 0, 6, 5), w('l', 'chart_line', 6, 0, 6, 4), w('own', 'table', 0, 5, 12, 5, 4)], fit);
        expect(out.map((o) => [o.i, o.h])).toEqual([['b', 5], ['l', 8], ['own', 8]]);
        // La torta como barra segmentada también se mide; la dona no.
        const pie = (pie_style?: string): WidgetSpec => ({ ...w('p', 'chart_pie', 0, 0, 6, 5), config: pie_style ? { pie_style } : {} }) as WidgetSpec;
        expect(mobileLayout([pie('bar')], new Map([['p', 6]]))[0]!.h).toBe(6);
        expect(mobileLayout([pie()], new Map([['p', 6]]))[0]!.h).toBe(10);
        // Con un piso de 2 filas (4 medias) y un tope.
        expect(mobileLayout([w('b', 'chart_bar', 0, 0, 6, 5)], new Map([['b', 1]]))[0]!.h).toBe(4);
        expect(mobileLayout([w('b', 'chart_bar', 0, 0, 6, 5)], new Map([['b', 60]]))[0]!.h).toBe(20);
    });
});
