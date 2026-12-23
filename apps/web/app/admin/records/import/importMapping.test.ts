import { describe, expect, it } from 'vitest';
import type { ImportCheckResult } from '@imagina-base/shared';

import { enteringRows, importBody, leftOutRows, needsReview, repeatedTargets } from './importMapping';

const clean: ImportCheckResult = {
    total_rows: 10,
    ready: 10,
    with_problems: 0,
    blocked: 0,
    empty: 0,
    columns: [],
    cells: [],
    rows: [],
    new_options: [],
    notes: [],
    truncated: false,
    plan_error: null,
};

describe('importar: qué se manda y cuándo se revisa', () => {
    it('un archivo limpio entra directo; cualquier aviso muestra la revisión', () => {
        expect(needsReview(clean)).toBe(false);
        expect(needsReview({ ...clean, empty: 3 })).toBe(false);
        expect(needsReview({ ...clean, with_problems: 1 })).toBe(true);
        expect(needsReview({ ...clean, blocked: 1 })).toBe(true);
        expect(needsReview({ ...clean, new_options: [{ field_label: 'Estado', options: ['Actvo'] }] })).toBe(true);
        expect(needsReview({ ...clean, plan_error: 'Tu plan no alcanza.' })).toBe(true);
        expect(needsReview({ ...clean, ready: 0, empty: 10 })).toBe(true);
    });

    it('las cuentas siguen lo que se eligió', () => {
        const check = { ...clean, ready: 80, with_problems: 15, blocked: 5 };
        expect([enteringRows(check, 'empty'), leftOutRows(check, 'empty')]).toEqual([95, 5]);
        expect([enteringRows(check, 'skip'), leftOutRows(check, 'skip')]).toEqual([80, 20]);
    });

    it('arma el pedido sin columnas vacías ni campos nuevos sin nombre', () => {
        const file = { csv: 'a,b\n1,2', source: 'xlsx' as const, rowMap: [[2, 4]] as Array<[number, number]> };
        expect(importBody(file, { mapping: { 0: 'nombre', 1: '' }, newFields: { 2: { label: ' Zona ', type: 'text' }, 3: { label: '  ', type: 'text' } } }, 'skip')).toEqual({
            csv: file.csv,
            mapping: { 0: 'nombre' },
            new_fields: [{ csv_column_index: 2, label: 'Zona', type: 'text' }],
            source: 'xlsx',
            row_map: [[2, 4]],
            on_invalid: 'skip',
        });
        expect(importBody(file, { mapping: { 0: '' }, newFields: {} })).toBeNull();
    });

    it('avisa si dos columnas van al mismo campo', () => {
        const fields = [
            { id: 1, slug: 'correo', label: 'Correo', type: 'email', is_required: false },
            { id: 2, slug: 'nombre', label: 'Nombre', type: 'text', is_required: false },
        ];
        expect(repeatedTargets({ fields }, { 0: 'correo', 1: 'nombre', 2: 'correo' })).toEqual(['Correo']);
    });
});
