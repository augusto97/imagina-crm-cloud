import { describe, expect, it } from 'vitest';

import { parseSimpleInline, parseSimpleText } from './simple-text';

describe('texto con formato sencillo del tablero (v0.1.493)', () => {
    it('subtítulos, viñetas, negrita y enlaces', () => {
        expect(parseSimpleText('## Resumen\nVendimos **más**.\n\n- Uno\n* Dos\nVer [el detalle](https://x.com/a).')).toEqual([
            { t: 'h', parts: [{ text: 'Resumen' }] },
            { t: 'p', parts: [{ text: 'Vendimos ' }, { text: 'más', bold: true }, { text: '.' }] },
            { t: 'p', parts: [] },
            { t: 'li', parts: [{ text: 'Uno' }] },
            { t: 'li', parts: [{ text: 'Dos' }] },
            { t: 'p', parts: [{ text: 'Ver ' }, { text: 'el detalle', href: 'https://x.com/a' }, { text: '.' }] },
        ]);
    });
    it('sólo enlaces web: lo demás queda como texto', () => {
        expect(parseSimpleInline('[x](javascript:alert(1))')).toEqual([{ text: '[x](javascript:alert(1))' }]);
        expect(parseSimpleInline('<b>hola</b>')).toEqual([{ text: '<b>hola</b>' }]);
    });
    it('sin renglones en blanco sobrantes en los bordes', () => {
        expect(parseSimpleText('\n\nHola\n\n')).toEqual([{ t: 'p', parts: [{ text: 'Hola' }] }]);
        expect(parseSimpleText('')).toEqual([]);
    });
});
