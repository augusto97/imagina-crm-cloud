import { describe, expect, it } from 'vitest';

import type { FieldEntity } from '@/types/field';
import type { FilterCondition, FilterOperator, FilterTree } from '@/types/record';

import { activeFilterTree, isConditionComplete } from './activeFilters';

const cond = (field_id: number, op: FilterOperator, value: unknown): FilterCondition => ({ type: 'condition', field_id, op, value });
const and = (...children: FilterTree['children']): FilterTree => ({ type: 'group', logic: 'and', children });
const fields = [
    { id: 1, type: 'text' },
    { id: 2, type: 'select' },
    { id: 3, type: 'checkbox' },
    { id: 4, type: 'number' },
] as FieldEntity[];

describe('isConditionComplete', () => {
    it('sin valor no está lista; con valor, aunque sea cero o «no», sí', () => {
        expect(isConditionComplete(cond(1, 'contains', ''))).toBe(false);
        expect(isConditionComplete(cond(1, 'contains', '  '))).toBe(false);
        expect(isConditionComplete(cond(2, 'eq', null))).toBe(false);
        expect(isConditionComplete(cond(2, 'in', []))).toBe(false);
        expect(isConditionComplete(cond(2, 'in', ['']))).toBe(false);
        expect(isConditionComplete(cond(4, 'eq', 0))).toBe(true);
        expect(isConditionComplete(cond(3, 'eq', false))).toBe(true);
        expect(isConditionComplete(cond(2, 'in', ['a']))).toBe(true);
    });
    it('los operadores que no piden valor siempre están listos', () => {
        expect(isConditionComplete(cond(1, 'is_null', null))).toBe(true);
        expect(isConditionComplete(cond(1, 'is_not_null', ''))).toBe(true);
    });
    it('un rango de fechas necesita un rango que sirva', () => {
        expect(isConditionComplete(cond(5, 'between_relative', 'this_month'))).toBe(true);
        expect(isConditionComplete(cond(5, 'between_relative', { from: '2026-01-01', to: '2026-01-31' }))).toBe(true);
        expect(isConditionComplete(cond(5, 'between_relative', ''))).toBe(false);
    });
});

describe('activeFilterTree', () => {
    it('deja fuera lo que está a medio armar, también dentro de un grupo', () => {
        const ready = cond(1, 'contains', 'a');
        const tree = and(ready, cond(2, 'eq', ''), { type: 'group', logic: 'or', children: [cond(1, 'contains', '')] });
        expect(activeFilterTree(tree, fields)).toEqual(and(ready));
        // El árbol del editor no cambia.
        expect(tree.children).toHaveLength(3);
    });
    it('si nada está listo, no filtra', () => {
        expect(activeFilterTree(and(cond(1, 'contains', '')), fields)).toEqual(and());
    });
    it('una casilla sin tocar filtra por lo que muestra: «No marcado»', () => {
        expect(activeFilterTree(and(cond(3, 'eq', '')), fields)).toEqual(and(cond(3, 'eq', false)));
    });
    it('un árbol completo queda igual', () => {
        const tree = and(cond(1, 'contains', 'a'), cond(4, 'is_null', null));
        expect(activeFilterTree(tree, fields)).toEqual(tree);
    });
});
