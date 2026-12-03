import { describe, expect, it } from 'vitest';

import { chartNoteBucketKey, chartNotesOf, placeChartNotes } from './annotations';

describe('notas sobre una tendencia (ADR-S117 fase 4)', () => {
    it('lee sólo las notas válidas (fecha real, texto, a lo sumo seis)', () => {
        expect(chartNotesOf(undefined)).toEqual([]);
        expect(chartNotesOf({ annotations: 'x' })).toEqual([]);
        const notes = chartNotesOf({
            annotations: [
                { date: '2026-03-15', text: '  Campaña  ' },
                { date: '2026-13-01', text: 'mes malo' },
                { date: '2026-04-01', text: '' },
                { date: 'ayer', text: 'sin fecha' },
                null,
            ],
        });
        expect(notes).toEqual([{ date: '2026-03-15', text: 'Campaña' }]);
        const many = chartNotesOf({ annotations: Array.from({ length: 9 }, (_, i) => ({ date: `2026-01-0${i + 1}`, text: `n${i}` })) });
        expect(many).toHaveLength(6);
    });

    it('la fecha cae en el período con el formato del servidor', () => {
        expect(chartNoteBucketKey('2026-03-15', '2026-01-01')).toBe('2026-03-15');
        expect(chartNoteBucketKey('2026-03-15', '2026-01')).toBe('2026-03');
        expect(chartNoteBucketKey('2026-03-15', '2026-Q1')).toBe('2026-Q1');
        expect(chartNoteBucketKey('2026-11-02', '2026-Q1')).toBe('2026-Q4');
        expect(chartNoteBucketKey('2026-03-15', '2026')).toBe('2026');
        // Semana ISO: el 1 de enero de 2027 (viernes) es de la semana 53 de 2026.
        expect(chartNoteBucketKey('2027-01-01', '2026-W01')).toBe('2026-W53');
        expect(chartNoteBucketKey('2026-01-05', '2026-W01')).toBe('2026-W02');
        expect(chartNoteBucketKey('2026-03-15', 'Ganada')).toBeNull();
    });

    it('ubica las notas por posición y junta las del mismo período', () => {
        const keys = ['2026-01', '2026-02', null, '2026-04'];
        const placed = placeChartNotes(
            [
                { date: '2026-04-20', text: 'Subió el precio' },
                { date: '2026-02-03', text: 'Campaña' },
                { date: '2026-02-25', text: 'Feria' },
                { date: '2025-12-01', text: 'fuera' },
            ],
            keys,
        );
        expect(placed).toEqual([
            { index: 1, text: 'Campaña · Feria' },
            { index: 3, text: 'Subió el precio' },
        ]);
        expect(placeChartNotes([{ date: '2026-01-01', text: 'x' }], [])).toEqual([]);
    });
});
