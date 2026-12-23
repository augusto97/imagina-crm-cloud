import { describe, expect, it } from 'vitest';

import { mergeById, mergeObject, versionOf } from './mergeEdits';

interface W {
    id: string;
    title: string;
    layout?: { x: number };
}
const a: W = { id: 'a', title: 'Ventas', layout: { x: 0 } };
const b: W = { id: 'b', title: 'Clientes', layout: { x: 4 } };
const c: W = { id: 'c', title: 'Nuevo de Ana' };
const d: W = { id: 'd', title: 'Copia mía' };

describe('mergeById', () => {
    it('lo que agregó la otra persona se conserva al agregar lo mío', () => {
        expect(mergeById([a, b], [a, b, d], [a, b, c]).map((w) => w.id)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('borrar uno no revive ni se lleva los de la otra persona', () => {
        expect(mergeById([a, b], [a], [a, b, c]).map((w) => w.id)).toEqual(['a', 'c']);
        // Ella borró «b» y yo sólo agregué otro: sigue borrado.
        expect(mergeById([a, b], [a, b, d], [a]).map((w) => w.id)).toEqual(['a', 'd']);
        // Ella lo borró, pero yo lo acabo de cambiar: se queda.
        expect(mergeById([a, b], [a, { ...b, title: 'Mejor' }], [a]).map((w) => w.title)).toEqual(['Ventas', 'Mejor']);
    });

    it('el mismo widget: yo lo moví y ella le cambió el nombre, quedan las dos cosas', () => {
        const out = mergeById([a], [{ ...a, layout: { x: 8 } }], [{ ...a, title: 'Ventas del mes' }]);
        expect(out).toEqual([{ id: 'a', title: 'Ventas del mes', layout: { x: 8 } }]);
    });
});

describe('mergeObject', () => {
    it('cada ajuste con el cambio de quien lo tocó; lo que quité se quita', () => {
        const base = { period: 'mes', color: 'azul', filters: [1] } as Record<string, unknown>;
        expect(mergeObject(base, { period: 'mes', color: 'rojo' }, { ...base, period: 'año' })).toEqual({ period: 'año', color: 'rojo' });
    });
});

describe('versionOf', () => {
    it('la fecha sin zona que entrega el cliente es UTC, con sus milisegundos', () => {
        expect(versionOf('2026-12-23T03:52:07.969')).toBe('2026-12-23T03:52:07.969Z');
        expect(versionOf('2026-12-23T03:52:07.969Z')).toBe('2026-12-23T03:52:07.969Z');
    });
});
