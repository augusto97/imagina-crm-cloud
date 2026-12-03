// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { ReadyCompare } from './compareView';
import { HeroFigure } from './HeroFigure';

const compare = { label: '2026 vs. 2025', invert: false } as unknown as ReadyCompare;
const money = (n: number): string => 'US$' + String(n);

describe('HeroFigure (ADR-S117 fase 2)', () => {
    afterEach(cleanup);
    it('la cifra grande con la moneda aparte, la variación y cuánto era antes', () => {
        const { getByTestId, container } = render(<HeroFigure value={1500} previous={1000} compare={compare} format={money} />);
        const value = container.querySelector('[data-hero-value]')!;
        expect(value.textContent).toBe('US$1500');
        // La moneda va en su propio span (más chica).
        expect(value.querySelector('span')?.textContent).toBe('US$');
        expect(getByTestId('imcrm-hero-figure').textContent).toContain('+50');
        expect(getByTestId('imcrm-hero-figure').textContent).toContain('2025: US$1000');
    });
    it('sin comparación: sólo la cifra', () => {
        const { getByTestId } = render(<HeroFigure value={42} previous={null} compare={null} format={(n) => String(n)} />);
        expect(getByTestId('imcrm-hero-figure').textContent).toBe('42');
    });
});
