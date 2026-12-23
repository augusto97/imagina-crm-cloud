import { describe, expect, it } from 'vitest';

import type { RecordEntity } from '@/types/record';

import type { GridColumnRef } from './gridPlan';
import { cellShadows, drawnAnyway, isSelected, RowStateCache, rowStateOf, type GridView } from './rowState';

const rows = Array.from({ length: 6 }, (_, i) => ({ id: 100 + i })) as RecordEntity[];
const columns = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `c${i}`, field: { id: i + 1 } })),
    { id: 'id', field: null },
] as unknown as GridColumnRef[];
const EMPTY: GridView = { active: null, rect: null, preview: null, handle: null, cut: new Set(), errors: new Map() };
const state = (view: Partial<GridView>, row: number) => rowStateOf({ ...EMPTY, ...view }, rows, columns, row);

describe('lo que se pinta encima de cada fila', () => {
    it('una fila que nada toca no lleva estado', () => {
        expect(state({}, 2)).toBeNull();
        expect(state({ active: { row: 1, col: 1 }, rect: { top: 1, bottom: 1, left: 1, right: 1 } }, 2)).toBeNull();
    });

    it('el rango marca sus filas, y sólo sus columnas', () => {
        const rect = { top: 1, bottom: 3, left: 1, right: 2 };
        const mid = state({ active: { row: 1, col: 1 }, rect }, 2);
        expect(isSelected(mid, 1)).toBe(true);
        expect(isSelected(mid, 3)).toBe(false);
        expect(cellShadows(mid, 1).length).toBeGreaterThan(0);
        expect(cellShadows(mid, 3)).toEqual([]);
        expect(state({ active: { row: 1, col: 1 }, rect }, 4)).toBeNull();
    });

    it('agrandar el rango hacia abajo no cambia las filas de arriba ni las del medio', () => {
        const cache = new RowStateCache();
        const at = (bottom: number, row: number) =>
            cache.keep(`0:${row}`, state({ active: { row: 0, col: 0 }, rect: { top: 0, bottom, left: 0, right: 1 }, handle: { row: bottom, col: 1 } }, row));
        const before = [0, 1, 2].map((r) => at(3, r));
        const after = [0, 1, 2].map((r) => at(4, r));
        after.forEach((s, i) => expect(s).toBe(before[i]));
        expect(at(4, 3)).not.toBeNull();
    });

    it('lo cortado lleva borde punteado por fuera y no el de la selección', () => {
        const cut = new Set(['101:2', '102:2']);
        const s = state({ active: { row: 1, col: 1 }, rect: { top: 1, bottom: 2, left: 1, right: 1 }, cut }, 1);
        expect(s?.marks?.get(1)?.cut).toEqual({ top: true, bottom: false, left: true, right: true });
        expect(state({ errors: new Map([['103:1', 'No es un número']]) }, 3)?.marks?.get(0)?.error).toBe('No es un número');
    });
});

describe('celdas que no se dejan de dibujar', () => {
    it('la elegida, el extremo del rango y las que están en uso', () => {
        const kept = drawnAnyway([{ row: 0, col: 3 }, { row: 4, col: 1 }], ['104:4', '101:2'], rows, columns);
        expect([...kept]).toEqual([[0, '3'], [4, '1,3'], [1, '1']]);
    });

    it('un registro que ya no está o una columna escondida no cuentan', () => {
        expect(drawnAnyway([{ row: 99, col: 0 }], ['999:1', '101:77'], rows, columns).size).toBe(0);
    });
});
