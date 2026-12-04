import { describe, expect, it } from 'vitest';

import { fitLabel, slopeLeft, slopeRight, spreadLabels } from './BarShapes';
import { heatLevel, heatPeak } from './HeatmapWidget';

describe('spreadLabels (ADR-S117 fase 3)', () => {
    it('separa los rótulos encimados y respeta los bordes', () => {
        const out = spreadLabels([30, 30, 31, 200, 200], 13, 30, 210);
        const sorted = [...out].sort((a, b) => a - b);
        for (let i = 1; i < sorted.length; i++) expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(13);
        expect(Math.min(...out)).toBeGreaterThanOrEqual(30);
        expect(Math.max(...out)).toBeLessThanOrEqual(210);
    });
    it('los que no chocan no se mueven', () => {
        expect(spreadLabels([40, 100, 160], 13, 30, 200)).toEqual([40, 100, 160]);
    });
});

describe('mapa de calor (ADR-S117 fase 3)', () => {
    it('cinco niveles de un color; cero es «sin valor»', () => {
        expect(heatLevel(0, 10)).toBe(-1);
        expect(heatLevel(1, 10)).toBe(0);
        expect(heatLevel(10, 10)).toBe(4);
        expect(heatLevel(5, 10)).toBe(2);
    });
    it('el pico dice el día y la hora (o sólo el día)', () => {
        const cells = [
            { day: 2, hour: 10, value: 5 },
            { day: 4, hour: 15, value: 9 },
        ];
        expect(heatPeak(cells, true)?.text).toBe('jueves, de 15:00 a 16:00');
        expect(heatPeak([{ day: 1, hour: null, value: 3 }], false)?.text).toBe('lunes');
        expect(heatPeak([], true)).toBeNull();
    });
});

describe('rótulos del «antes → ahora» en pantallas angostas (v0.1.490)', () => {
    it('caben enteros o se cortan con «…»', () => {
        expect(fitLabel('Web', 100)).toBe('Web');
        expect(fitLabel('Propuesta enviada', 66)).toBe('Propuesta…');
        expect(slopeLeft('Web', '3.334', 200)).toBe('Web · 3.334');
        expect(slopeLeft('Propuesta enviada', '1', 90)).toBe('Propuest… · 1');
        expect(slopeRight('3.336', '+11 %', 200)).toBe('3.336 (+11 %)');
        // Sin lugar para la variación: sólo la cifra (sigue en el recuadro al tocar).
        expect(slopeRight('3.336', '+111100 %', 90)).toBe('3.336');
    });
});
