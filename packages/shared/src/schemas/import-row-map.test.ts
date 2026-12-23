import { describe, expect, it } from 'vitest';

import { buildImportRowMap, IMPORT_ROW_MAP_MAX, importCsvRunSchema, sheetRowOf } from './import';

describe('filas del archivo tal como se ven en Excel', () => {
    it('sin saltos no hace falta mapa y la fila no cambia', () => {
        expect(buildImportRowMap([2, 3, 4])).toBeUndefined();
        expect(sheetRowOf(undefined, 7)).toBe(7);
    });

    it('un título arriba y filas en blanco en el medio corren la numeración', () => {
        // Cabecera en la fila 3; la 6 y la 9 de la planilla están en blanco.
        const map = buildImportRowMap([4, 5, 7, 8, 10]);
        expect(map).toEqual([
            [2, 4],
            [4, 7],
            [6, 10],
        ]);
        expect([2, 3, 4, 5, 6].map((r) => sheetRowOf(map, r))).toEqual([4, 5, 7, 8, 10]);
    });

    it('0 es «el archivo entero», no una fila', () => {
        expect(sheetRowOf(buildImportRowMap([4, 5]), 0)).toBe(0);
    });

    it('con demasiados saltos se abandona el mapa y el pedido sigue siendo válido', () => {
        const everyOther = Array.from({ length: IMPORT_ROW_MAP_MAX + 5 }, (_, i) => (i + 1) * 2 + 1);
        expect(buildImportRowMap(everyOther)).toBeUndefined();
        expect(importCsvRunSchema.safeParse({ csv: 'a\n1', mapping: { 0: 'a' }, row_map: buildImportRowMap([4, 5, 7]) }).success).toBe(true);
    });
});
