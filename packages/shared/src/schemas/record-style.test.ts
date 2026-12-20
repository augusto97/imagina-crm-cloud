import { describe, expect, it } from 'vitest';

import { DEFAULT_RECORD_STYLE, RECORD_STYLES, readRecordStyle } from './record-style';

describe('readRecordStyle', () => {
    it('devuelve el estilo guardado si es válido', () => {
        for (const s of RECORD_STYLES) expect(readRecordStyle({ record_layout_style: s })).toBe(s);
    });

    it('sin ajuste, o con uno inválido, usa Limpia', () => {
        expect(DEFAULT_RECORD_STYLE).toBe('clean');
        expect(readRecordStyle(undefined)).toBe('clean');
        expect(readRecordStyle(null)).toBe('clean');
        expect(readRecordStyle({})).toBe('clean');
        expect(readRecordStyle({ record_layout_style: 'neon' })).toBe('clean');
        expect(readRecordStyle({ record_layout_style: 3 })).toBe('clean');
    });

    it('un diseño guardado sin estilo también usa Limpia (la migración 0148 fijó Clásico en los viejos)', () => {
        expect(readRecordStyle({ record_layout: 'crm', record_layout_v3: { v: 3 } })).toBe('clean');
    });
});
