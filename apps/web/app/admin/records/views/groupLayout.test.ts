import { describe, expect, it } from 'vitest';

import { groupHeight, groupsAtFirstSight } from './groupLayout';

const groups = (n: number, rows: number) => Array.from({ length: n }, (_, i) => ({ key: `g${i}`, rows }));

describe('grupos que se dibujan de entrada', () => {
    it('con pocos grupos chicos, todos', () => {
        expect(groupsAtFirstSight(groups(4, 3), 'normal', 900).size).toBe(4);
    });

    it('con muchos, sólo los que entran en la primera pantalla y media', () => {
        const near = groupsAtFirstSight(groups(40, 10), 'normal', 900);
        expect(near.has('g0')).toBe(true);
        expect(near.size).toBeGreaterThanOrEqual(3);
        expect(near.size).toBeLessThan(6);
    });

    it('un grupo cerrado sólo ocupa su encabezado', () => {
        expect(groupHeight(0, 'normal')).toBe(0);
        expect(groupHeight(10, 'compact')).toBeLessThan(groupHeight(10, 'comfortable'));
    });
});
