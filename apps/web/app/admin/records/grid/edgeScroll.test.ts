import { describe, expect, it } from 'vitest';

import { edgeStep } from './edgeScroll';

describe('desplazar al arrastrar hasta el borde', () => {
    it('lejos de los bordes no se mueve', () => {
        expect(edgeStep(300, 0, 600)).toBe(0);
        expect(edgeStep(33, 0, 600)).toBe(0);
    });

    it('hacia cada lado, más rápido cuanto más afuera y con tope', () => {
        expect(edgeStep(20, 0, 600)).toBeLessThan(0);
        expect(edgeStep(590, 0, 600)).toBeGreaterThan(0);
        expect(edgeStep(640, 0, 600)).toBeGreaterThan(edgeStep(590, 0, 600));
        expect(edgeStep(5000, 0, 600)).toBe(edgeStep(9000, 0, 600));
    });

    it('en un área chica sigue habiendo un centro quieto', () => {
        expect(edgeStep(20, 0, 40)).toBe(0);
        expect(edgeStep(10, 0, 0)).toBe(0);
    });
});
