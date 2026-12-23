import { describe, expect, it } from 'vitest';

import type { FilterTree } from '@/types/record';

import { treeForBuckets } from './bucketFilter';

const cond = (field_id: number) => ({ type: 'condition' as const, field_id, op: 'eq' as const, value: 'x' });
const tree = (logic: 'and' | 'or', ...ids: number[]): FilterTree => ({ type: 'group', logic, children: ids.map(cond) });
const estado = { id: 5, type: 'select' as const };

describe('los registros de un grupo', () => {
    it('suma la condición a los filtros unidos por «Y»', () => {
        expect(treeForBuckets(tree('and', 1, 2), [{ field: estado, value: 'abierto' }])).toEqual({
            type: 'group',
            logic: 'and',
            children: [cond(1), cond(2), { type: 'condition', field_id: 5, op: 'eq', value: 'abierto' }],
        });
    });

    it('con filtros unidos por «O», el grupo no se suma como otra alternativa', () => {
        const base = tree('or', 1, 2);
        const out = treeForBuckets(base, [{ field: estado, value: 'abierto' }]);
        expect(out.logic).toBe('and');
        expect(out.children).toHaveLength(2);
        expect(out.children[0]).toBe(base);
        // Con una sola condición, «O» no significa nada: queda plano.
        expect(treeForBuckets(tree('or', 1), [{ field: estado, value: 'a' }])).toMatchObject({ logic: 'and', children: [cond(1), { field_id: 5 }] });
    });

    it('grupo y subgrupo; sin valor; opciones múltiples y equipos por conjunto', () => {
        const values = (type: string, value: string | null) =>
            treeForBuckets(tree('and'), [{ field: { id: 9, type } as never, value }]).children[0];
        expect(values('select', null)).toMatchObject({ op: 'is_null', value: true });
        expect(values('multi_select', '["a","b"]')).toMatchObject({ op: 'eq', value: ['a', 'b'] });
        expect(values('team', '[3, 7]')).toMatchObject({ op: 'eq', value: [3, 7] });
        expect(treeForBuckets(tree('and'), [{ field: estado, value: 'a' }, { field: { id: 6, type: 'user' }, value: null }]).children).toHaveLength(2);
    });
});
