import { describe, expect, it } from 'vitest';

import { formulaDependencies } from './analyze';
import { withDependentComputed } from './dependents';

/** v0.1.525 — lo que sale de un campo oculto también se oculta, en el servidor y en la pantalla. */
describe('withDependentComputed', () => {
    const fields = [
        { id: 1, type: 'number', config: {} },
        { id: 2, type: 'computed', config: { inputs: [1] } },
        { id: 3, type: 'formula', config: { formula: 'REDONDEAR({#2} * 2)' } },
        { id: 4, type: 'formula', config: { formula: '{#12} + 1' } },
        { id: 5, type: 'ai', config: { inputs: [3] } },
        { id: 12, type: 'number', config: null },
    ];

    it('sigue la cadena y no confunde ids parecidos', () => {
        expect([...withDependentComputed(fields, new Set([1]))]).toEqual([1, 2, 3, 5]);
        expect(withDependentComputed(fields, new Set()).size).toBe(0);
    });

    it('leer sólo el texto da lo mismo que el analizador del servidor', () => {
        for (const id of [1, 2, 12]) {
            expect(withDependentComputed(fields, new Set([id]))).toEqual(withDependentComputed(fields, new Set([id]), formulaDependencies));
        }
    });
});
