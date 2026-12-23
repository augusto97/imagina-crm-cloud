import { describe, expect, it } from 'vitest';
import type { FieldConvertPreview } from '@imagina-base/shared';

import { conversionSummary } from '@/lib/fieldConversionText';

const preview = (p: Partial<FieldConvertPreview>): FieldConvertPreview => ({
    total: 0, kept: 0, emptied: 0, emptied_examples: [], reduced: 0, reduced_examples: [], partial: false, ...p,
});

describe('v0.1.525 — qué se le dice a la persona antes de convertir un campo', () => {
    it('con pérdida: cuántos se conservan, cuántos quedarán vacíos y ejemplos', () => {
        const s = conversionSummary(preview({ total: 20, kept: 12, emptied: 8, emptied_examples: ['Bogotá', 'Cali', 'Pasto'] }), 'text', 'email');
        expect(s).toEqual({ loses: true, lines: ['Se conservan 12 · 8 quedarán vacíos (ej.: Bogotá, Cali, Pasto…).'] });
    });

    it('en singular, y sin puntos suspensivos si se muestran todos', () => {
        expect(conversionSummary(preview({ total: 2, kept: 1, emptied: 1, emptied_examples: ['Cali'] }), 'text', 'email').lines).toEqual([
            'Se conserva 1 · 1 quedará vacío (ej.: Cali).',
        ]);
        expect(conversionSummary(preview({ total: 1, emptied: 1, emptied_examples: ['Cali'] }), 'text', 'email').lines).toEqual([
            'No se conserva ninguno · 1 quedará vacío (ej.: Cali).',
        ]);
    });

    it('sin pérdida no pide confirmación', () => {
        expect(conversionSummary(preview({ total: 8, kept: 8 }), 'text', 'select')).toEqual({ loses: false, lines: ['Se conservan los 8 valores guardados.'] });
        expect(conversionSummary(preview({}), 'text', 'number')).toEqual({
            loses: false,
            lines: ['Ningún registro tiene un valor en este campo: no se pierde nada.'],
        });
    });

    it('lo que se conserva a medias también se avisa, y una lista enorme dice que es una parte', () => {
        const s = conversionSummary(preview({ total: 3, kept: 3, reduced: 2, reduced_examples: ['Alta, Baja'], partial: true }), 'multi_select', 'select');
        expect(s.loses).toBe(true);
        expect(s.lines[1]).toBe('2 tienen varias opciones y se quedan sólo con la primera (ej.: Alta, Baja…).');
        expect(s.lines[2]).toContain('se revisaron los primeros 3 valores');
        expect(conversionSummary(preview({ total: 1, kept: 1, reduced: 1 }), 'datetime', 'date').lines[1]).toBe('1 pierde la hora.');
    });
});
