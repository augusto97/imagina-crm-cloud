import { describe, expect, it } from 'vitest';

import { applyHideZero, barColor, barColorMode, CHART_ACCENT, CHART_MUTED, displayGroupLabel, inkOn, isEmptyGroup, paletteColor, prettyGroupLabel, rampColor } from './useChartColors';

describe('chart helpers', () => {
    it('v0.1.178 — displayGroupLabel traduce value → etiqueta (simple, multi y combos)', () => {
        const labels = new Map([
            ['gestion_sitio_web', 'Gestión sitio web'],
            ['vps_en_hetzner', 'VPS en Hetzner'],
        ]);
        expect(displayGroupLabel('gestion_sitio_web', labels)).toBe('Gestión sitio web');
        expect(displayGroupLabel('["gestion_sitio_web"]', labels)).toBe('Gestión sitio web');
        expect(displayGroupLabel('["gestion_sitio_web","vps_en_hetzner"]', labels)).toBe('Gestión sitio web, VPS en Hetzner');
        // Opción borrada / dato legacy: cae al value crudo, nunca se pierde.
        expect(displayGroupLabel('["gestion_sitio_web","viejo"]', labels)).toBe('Gestión sitio web, viejo');
        expect(displayGroupLabel('[]', labels)).toBe('(sin valor)');
        // Sin mapa (campo no-select, fechas) se comporta como prettyGroupLabel.
        expect(displayGroupLabel('2026-07', undefined)).toBe('2026-07');
    });

    it('v0.1.101 — prettyGroupLabel convierte JSON de multi_select a texto', () => {
        expect(prettyGroupLabel('["hosting_2gb"]')).toBe('hosting_2gb');
        expect(prettyGroupLabel('["vip","promo"]')).toBe('vip, promo');
        expect(prettyGroupLabel('[]')).toBe('(sin valor)');
        // No-JSON se muestra tal cual (incluye corchetes literales raros)
        expect(prettyGroupLabel('activo')).toBe('activo');
        expect(prettyGroupLabel('[no json')).toBe('[no json');
        expect(prettyGroupLabel('2026-07')).toBe('2026-07');
    });

    it('v0.1.102 — applyHideZero oculta grupos con métrica 0', () => {
        const rows = [
            { label: 'a', value: 100 },
            { label: 'b', value: 0 },
            { label: 'c', value: 50 },
            { label: 'd', value: 0 },
        ];
        expect(applyHideZero(rows, false)).toEqual(rows);
        expect(applyHideZero(rows, true)).toEqual([
            { label: 'a', value: 100 },
            { label: 'c', value: 50 },
        ]);
        // Todo en 0 → se muestran igual (un chart vacío confunde más)
        const zeros = [{ label: 'x', value: 0 }];
        expect(applyHideZero(zeros, true)).toEqual(zeros);
    });
});

describe('v0.1.478 — colores de los tableros (ADR-S116)', () => {
    it('la paleta de categorías: 8 en orden fijo, sin recorrer al azar', () => {
        expect(paletteColor(0)).toBe('var(--imcrm-cat-1)');
        expect(paletteColor(7)).toBe('var(--imcrm-cat-8)');
        expect(paletteColor(8)).toBe('var(--imcrm-cat-1)');
    });

    it('barras: un solo color sin elegir; gris para «sin valor» y «Otros»', () => {
        const map = new Map([['nuevo', 'hsl(var(--imcrm-opt-red))']]);
        expect(barColorMode({})).toBe('single');
        expect(barColorMode({ bar_colors: 'options' })).toBe('options');
        expect(barColor('single', map, 'nuevo', 0)).toBe(CHART_ACCENT);
        expect(barColor('options', map, 'nuevo', 0)).toBe('hsl(var(--imcrm-opt-red))');
        expect(barColor('single', map, '(sin valor)', 1)).toBe(CHART_MUTED);
        expect(barColor('options', map, '__others__', 2)).toBe(CHART_MUTED);
        expect(isEmptyGroup('[]')).toBe(true);
        expect(isEmptyGroup('Web')).toBe(false);
    });

    it('la escala del embudo: un tono, de la superficie a la tinta', () => {
        expect(rampColor(0, 1)).toBe(CHART_ACCENT);
        expect(rampColor(0, 5)).toContain('58%');
        expect(rampColor(0, 5)).toContain('--imcrm-card');
        expect(rampColor(2, 5)).toBe(CHART_ACCENT);
        expect(rampColor(4, 5)).toContain('--imcrm-foreground');
        // Más etapas: los pasos siguen en orden (cada uno más lejos de la superficie).
        const surface = [0, 1, 2].map((i) => Number(/(\d+)%, hsl\(var\(--imcrm-card/.exec(rampColor(i, 7))?.[1] ?? 0));
        expect(surface[0]).toBeLessThan(surface[1]!);
        expect(surface[1]).toBeLessThan(surface[2]!);
    });

    it('la tinta sobre la paleta nueva: oscura sólo sobre el amarillo', () => {
        expect(inkOn('var(--imcrm-cat-4)')).toBe('#0b0b0b');
        expect(inkOn('var(--imcrm-cat-2)')).toBe('#ffffff');
        expect(inkOn(CHART_ACCENT)).toBe('#ffffff');
    });
});
