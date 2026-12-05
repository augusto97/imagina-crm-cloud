import { describe, expect, it } from 'vitest';
import { DASHBOARD_STYLES, dashboardDefaultScope, dashboardStyleOf, dashboardStyleOptionsOf, pageFontAsDesignFont, withDashboardDefaults, type DashboardBundleRequest } from './dashboard';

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

describe('ajustes del estilo (v0.1.488)', () => {
    it('lee sólo un color hexadecimal y una fuente conocida', () => {
        expect(dashboardStyleOptionsOf(undefined)).toEqual({ accent: null, titleFont: null });
        expect(dashboardStyleOptionsOf({ style_accent: '#2563EB', style_title_font: 'playfair' })).toEqual({ accent: '#2563eb', titleFont: 'playfair' });
        expect(dashboardStyleOptionsOf({ style_accent: 'red', style_title_font: 'comic' })).toEqual({ accent: null, titleFont: null });
    });
    it('la letra de «Página» tiene su par en el PDF', () => {
        expect(pageFontAsDesignFont('serif')).toBe('serif');
        expect(pageFontAsDesignFont('rounded')).toBe('nunito');
        expect(pageFontAsDesignFont(undefined)).toBeNull();
    });
});

describe('período por defecto de un tablero (v0.1.492)', () => {
    it('lo trae un informe convertido; sin él, vacío', () => {
        expect(dashboardDefaultScope({ default_period: 'this_month', default_compare: 'previous' })).toEqual({ period: 'this_month', compare: 'previous' });
        expect(dashboardDefaultScope({})).toEqual({ period: '', compare: '' });
        expect(dashboardDefaultScope(null)).toEqual({ period: '', compare: '' });
    });
    it('v0.1.493 — el pedido toma el fijado sólo donde no trae el suyo', () => {
        const fixed = { default_period: 'last_month', default_compare: 'previous' };
        expect(withDashboardDefaults({}, fixed)).toEqual({ period_preset: 'last_month', compare: 'previous' });
        expect(withDashboardDefaults({ period_preset: 'this_year' }, fixed)).toEqual({ period_preset: 'this_year', compare: 'previous' });
        // Elegir «de cada widget» ('') también cuenta como elegido.
        expect(withDashboardDefaults({ period_preset: '', compare: 'none' }, fixed)).toEqual({ period_preset: '', compare: 'none' });
        const withFilters: DashboardBundleRequest = { filters: [] };
        expect(withDashboardDefaults(withFilters, {})).toEqual({ filters: [] });
    });
});
