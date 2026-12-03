import { describe, expect, it } from 'vitest';
import { areaPath, linePath } from './chartPath';

describe('linePath / areaPath (ADR-S117)', () => {
    const pts = [{ x: 0, y: 10 }, { x: 10, y: 0 }, { x: 20, y: 5 }];
    it('recta: M y L por punto', () => {
        expect(linePath(pts, false)).toBe('M0.0 10.0 L10.0 0.0 L20.0 5.0');
    });
    it('suave: curvas que pasan por cada punto', () => {
        const d = linePath(pts, true);
        expect(d.startsWith('M0.0 10.0 C')).toBe(true);
        expect(d.match(/C/g)).toHaveLength(2);
        expect(d.endsWith('20.0 5.0')).toBe(true);
    });
    it('un punto null corta la línea en dos tramos', () => {
        const d = linePath([{ x: 0, y: 0 }, { x: 5, y: 5 }, null, { x: 15, y: 1 }, { x: 20, y: 2 }], false);
        expect(d).toBe('M0.0 0.0 L5.0 5.0 M15.0 1.0 L20.0 2.0');
    });
    it('dos puntos en modo suave: recta (no hay curva que hacer)', () => {
        expect(linePath([{ x: 0, y: 0 }, { x: 5, y: 5 }], true)).toBe('M0.0 0.0 L5.0 5.0');
    });
    it('el área cierra cada tramo contra la base', () => {
        expect(areaPath(pts, false, 30)).toBe('M0.0 10.0 L10.0 0.0 L20.0 5.0 L20.0 30.0 L0.0 30.0 Z');
        expect(areaPath([{ x: 0, y: 1 }, null, { x: 9, y: 1 }], false, 30)).toBe('');
    });
});
