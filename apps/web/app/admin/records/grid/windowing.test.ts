import { describe, expect, it } from 'vitest';

import {
    COLUMN_AHEAD,
    COLUMN_BEHIND,
    COLUMN_OVERSCAN,
    COLUMN_REFRESH,
    COLUMN_WINDOW_MIN,
    PRINT_FIT_WIDTH,
    PRINT_PART_WIDTH,
    columnEdges,
    columnSlots,
    columnsBetween,
    covers,
    hasColumn,
    nextColumnRange,
    printParts,
    rowSpacers,
    wantsColumnWindow,
} from './windowing';

const widths = (n: number, w = 150): number[] => Array.from({ length: n }, () => w);

describe('ventana de columnas', () => {
    it('con pocas columnas, o casi todas a la vista, se dibujan todas', () => {
        expect(wantsColumnWindow(columnEdges(widths(COLUMN_WINDOW_MIN, 400), 28), 1000)).toBe(false);
        expect(wantsColumnWindow(columnEdges(widths(24, 80), 28), 1400)).toBe(false);
        expect(wantsColumnWindow(columnEdges(widths(60), 28), 1400)).toBe(true);
        expect(wantsColumnWindow(columnEdges([], 28), 1400)).toBe(false);
    });

    it('elige las columnas que tocan la franja, con anchos distintos', () => {
        const edges = columnEdges([100, 50, 300, 80], 28); // 28 128 178 478 558
        expect(columnsBetween(edges, 0, 100)).toEqual({ start: 0, end: 1 });
        expect(columnsBetween(edges, 128, 178)).toEqual({ start: 1, end: 2 });
        expect(columnsBetween(edges, 130, 480)).toEqual({ start: 1, end: 4 });
        expect(columnsBetween(edges, 5000, 6000)).toEqual({ start: 3, end: 4 });
        expect(columnsBetween([28], 0, 100)).toEqual({ start: 0, end: 0 });
    });

    it('en cualquier posición cubre lo que se ve, con margen hacia donde se va', () => {
        const edges = columnEdges(Array.from({ length: 60 }, (_, i) => 80 + ((i * 37) % 200)), 28);
        const total = edges[60]!;
        let range = null as ReturnType<typeof nextColumnRange> | null;
        let at = 0;
        for (const x of [0, 10, 300, 900, 2500, 2600, total - 1400, 3000, 0]) {
            const dir = x > at ? 1 : x < at ? -1 : 0;
            at = x;
            range = nextColumnRange(range, edges, x, 1400, dir);
            expect(covers(range, edges, x - (dir < 0 ? COLUMN_REFRESH : 0), x + 1400 + (dir > 0 ? COLUMN_REFRESH : 0))).toBe(true);
            expect(range.end - range.start).toBeLessThan(40);
        }
    });

    it('no cambia con cada píxel: la misma ventana mientras alcance', () => {
        const edges = columnEdges(widths(60), 28);
        const first = nextColumnRange(null, edges, 3000, 1400);
        expect(nextColumnRange(first, edges, 3000 + COLUMN_OVERSCAN - COLUMN_REFRESH - 1, 1400, 1)).toBe(first);
        const moved = nextColumnRange(first, edges, 3000 + COLUMN_OVERSCAN, 1400, 1);
        expect(moved).not.toBe(first);
        // Hacia donde se va hay de sobra; por detrás, poco.
        const x = 3000 + COLUMN_OVERSCAN;
        expect(covers(moved, edges, x - COLUMN_BEHIND, x + 1400 + COLUMN_AHEAD)).toBe(true);
        // Quieta (se volvió a dibujar por otra cosa) no se corre mientras tape lo que se ve.
        expect(nextColumnRange(moved, edges, x + 300, 1400)).toBe(moved);
    });

    it('si se esconden columnas, una ventana que ya no existe se recalcula', () => {
        const last = nextColumnRange(null, columnEdges(widths(60), 28), 7600, 1400);
        const edges = columnEdges(widths(30), 28);
        const next = nextColumnRange(last, edges, 3100, 1400);
        expect(next.end).toBe(30);
        expect(next.start).toBeLessThan(30);
    });
});

describe('lo que lleva cada fila', () => {
    it('sin ventana: todas las celdas y ningún hueco', () => {
        expect(columnSlots(3, null, [0])).toEqual([0, 1, 2].map((index) => ({ kind: 'cell', index })));
    });

    it('fijas, ventana y celdas en uso, con huecos entre ellas', () => {
        expect(columnSlots(60, { start: 10, end: 12 }, [0, 1, 40, 11])).toEqual([
            { kind: 'cell', index: 0 },
            { kind: 'cell', index: 1 },
            { kind: 'gap', from: 2, count: 8 },
            { kind: 'cell', index: 10 },
            { kind: 'cell', index: 11 },
            { kind: 'gap', from: 12, count: 28 },
            { kind: 'cell', index: 40 },
            { kind: 'gap', from: 41, count: 19 },
        ]);
    });

    it('siempre suman todas las columnas (si no, la fila se corre bajo la cabecera)', () => {
        for (const range of [null, { start: 0, end: 5 }, { start: 55, end: 60 }, { start: 20, end: 33 }]) {
            for (const always of [[], [0], [0, 1, 2, 59], [19, 34], [-1, 99]]) {
                const slots = columnSlots(60, range, always);
                expect(slots.reduce((n, s) => n + (s.kind === 'cell' ? 1 : s.count), 0)).toBe(60);
                for (const i of always) if (i >= 0 && i < 60) expect(hasColumn(slots, i)).toBe(true);
            }
        }
    });
});

describe('relleno entre filas', () => {
    it('una ventana seguida: relleno antes y después', () => {
        const items = [10, 11, 12].map((i) => ({ start: 100 + i * 30, end: 130 + i * 30 }));
        expect(rowSpacers(items, 3000, 100)).toEqual({ before: [300, 0, 0], after: 3000 - 390 });
    });

    it('una fila en uso que quedó arriba lleva su propio relleno, y el alto total no cambia', () => {
        const items = [2, 50, 51].map((i) => ({ start: i * 30, end: 30 + i * 30 }));
        const { before, after } = rowSpacers(items, 3000, 0);
        expect(before).toEqual([60, 47 * 30, 0]);
        expect(before.reduce((a, b) => a + b, 0) + 3 * 30 + after).toBe(3000);
    });

    it('sin filas, todo es relleno', () => {
        expect(rowSpacers([], 900, 50)).toEqual({ before: [], after: 900 });
    });
});

describe('printParts — la tabla en papel', () => {
    it('si entra a lo ancho va en una sola tabla', () => {
        expect(printParts([200, 300, 400])).toEqual([[0, 1, 2]]);
        expect(printParts([PRINT_FIT_WIDTH])).toEqual([[0]]);
        expect(printParts([])).toEqual([[]]);
    });

    it('si no, se reparte: ninguna columna falta ni se repite, y la primera va en todas', () => {
        const widths = Array.from({ length: 60 }, (_, i) => 80 + ((i * 37) % 200));
        const parts = printParts(widths);
        expect(parts.length).toBeGreaterThan(1);
        expect(parts.every((p) => p[0] === 0)).toBe(true);
        expect(parts.flatMap((p) => p.slice(1))).toEqual(widths.map((_, i) => i).slice(1));
        for (const p of parts) expect(p.reduce((sum, i) => sum + widths[i]!, 0)).toBeLessThanOrEqual(PRINT_PART_WIDTH);
    });

    it('una columna más ancha que la hoja va sola (con la primera)', () => {
        expect(printParts([200, 1500, 100, 300])).toEqual([[0, 1], [0, 2, 3]]);
    });
});
