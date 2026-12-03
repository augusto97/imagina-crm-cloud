import { describe, expect, it } from 'vitest';
import { DASHBOARD_STYLES, dashboardStyleOf } from './dashboard';

describe('dashboardStyleOf (ADR-S117)', () => {
    it('lee el estilo guardado', () => {
        for (const s of DASHBOARD_STYLES) expect(dashboardStyleOf({ style: s })).toBe(s);
    });
    it('sin estilo, con uno desconocido o con ajustes rotos: estándar', () => {
        expect(dashboardStyleOf({})).toBe('estandar');
        expect(dashboardStyleOf({ style: 'neon' })).toBe('estandar');
        expect(dashboardStyleOf({ style: 3 })).toBe('estandar');
        expect(dashboardStyleOf(null)).toBe('estandar');
        expect(dashboardStyleOf(undefined)).toBe('estandar');
        expect(dashboardStyleOf('informe')).toBe('estandar');
    });
});
