import { describe, expect, it } from 'vitest';

import { buildInsights, type Insight, type InsightOptions } from './insightsModel';

const o: InsightOptions = {
    metricLabel: 'Ventas',
    additive: true,
    format: (n) => String(Math.round(n)),
    bucketLabel: (k) => `mes ${k}`,
    groupLabel: (k) => k.toUpperCase(),
    pct: (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)} %`,
};

const text = (i: Insight): string => i.parts.map((p) => p.text).join('');

describe('buildInsights (ADR-S117 fase 3)', () => {
    const trend = {
        data: [
            { label: '2026-01', value: 10 },
            { label: '2026-02', value: 30 },
            { label: '2026-03', value: 20 },
        ],
        compare: {
            points: [
                { label: '2026-01', value: 10, previous: 10 },
                { label: '2026-02', value: 30, previous: 20 },
                { label: '2026-03', value: 20, previous: 10 },
            ],
        },
    };
    const ranking = {
        data: [
            { label: 'web', value: 42 },
            { label: 'tienda', value: 30 },
            { label: 'referido', value: 28 },
        ],
        compare: {
            values: [
                { label: 'web', value: 30 },
                { label: 'tienda', value: 40 },
                { label: 'referido', value: 20 },
            ],
        },
    };

    it('total, mejor período, quién lidera y qué cayó', () => {
        const out = buildInsights({ trend, ranking }, o);
        expect(out.map((i) => i.kind)).toEqual(['total', 'best', 'leader', 'drop']);
        expect(text(out[0]!)).toBe('Ventas: 60, +50.0 % frente al período anterior.');
        expect(out[0]!.tone).toBe('good');
        expect(text(out[1]!)).toBe('El mejor período fue mes 2026-02: 30.');
        expect(text(out[2]!)).toBe('WEB lidera: 4 de cada 10 (42 %).');
        expect(text(out[3]!)).toBe('TIENDA bajó 25.0 % frente al período anterior.');
        expect(out[3]!.tone).toBe('bad');
    });

    it('si nada cayó, lo que más creció', () => {
        const up = { ...ranking, compare: { values: [{ label: 'web', value: 40 }, { label: 'tienda', value: 15 }, { label: 'referido', value: 27 }] } };
        const out = buildInsights({ ranking: up }, o);
        const gain = out.find((i) => i.kind === 'gain')!;
        expect(text(gain)).toBe('TIENDA es el que más creció: +100.0 %.');
        expect(gain.tone).toBe('good');
    });

    it('métrica invertida (gastos): subir es lo malo', () => {
        const inv = { ...trend, compare: { ...trend.compare, invert: true } };
        const out = buildInsights({ trend: inv, ranking: { ...ranking, compare: { ...ranking.compare, invert: true } } }, o);
        expect(out[0]!.tone).toBe('bad');
        const drop = out.find((i) => i.kind === 'drop')!;
        expect(text(drop)).toBe('WEB subió 40.0 % frente al período anterior.');
    });

    it('sin comparación ni datos: lo que se pueda; métrica que no suma: sin total', () => {
        expect(buildInsights({}, o)).toEqual([]);
        const noCmp = buildInsights({ trend: { data: trend.data } }, o);
        expect(text(noCmp[0]!)).toBe('Ventas: 60 en el período.');
        expect(buildInsights({ trend }, { ...o, additive: false }).map((i) => i.kind)).toEqual(['best']);
    });
});
