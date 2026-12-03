import { createContext, useContext, useEffect } from 'react';
import { fontStack, selfHostedFontFaces, type DashboardStyle, type DashboardStyleOptions, type DesignFont } from '@imagina-base/shared';

import { PAGE_FONT_STACKS, type PortalPageSettings } from '@/lib/blockStyle';

/**
 * v0.1.484 (ADR-S117) — El estilo del tablero llega a cada widget por
 * contexto. El CSS (`[data-dash-style]` en `globals.css`) se encarga de las
 * tarjetas, el fondo y la letra; esto es sólo para lo que el CSS no alcanza:
 * curvas, brillo, la fuerza del degradado y el resaltado del Informe.
 */
export const DashboardStyleContext = createContext<DashboardStyle>('estandar');

export function useDashboardStyle(): DashboardStyle {
    return useContext(DashboardStyleContext);
}

export interface ChartLook {
    style: DashboardStyle;
    /** Curvas suaves en vez de quiebres. */
    smooth: boolean;
    /** Un halo detrás de la línea principal (Nocturno). */
    glow: boolean;
    /** Opacidad arriba del degradado del área (abajo siempre 0). */
    areaTop: number;
    /** Puntos en cada valor (si no: el último y el señalado). */
    allDots: boolean;
    /** Una serie (o barra) resaltada y el resto en gris, con rótulos directos (Informe). */
    highlight: boolean;
    /** Unidad y moneda más chicas al lado de las cifras grandes. */
    smallUnits: boolean;
}

export function chartLookOf(style: DashboardStyle): ChartLook {
    switch (style) {
        case 'estudio':
            return { style, smooth: true, glow: false, areaTop: 0.22, allDots: false, highlight: false, smallUnits: true };
        case 'nocturno':
            return { style, smooth: true, glow: true, areaTop: 0.36, allDots: false, highlight: false, smallUnits: true };
        case 'informe':
            return { style, smooth: false, glow: false, areaTop: 0.1, allDots: true, highlight: true, smallUnits: true };
        default:
            return { style, smooth: false, glow: false, areaTop: 0.18, allDots: true, highlight: false, smallUnits: false };
    }
}

export function useChartLook(): ChartLook {
    return chartLookOf(useDashboardStyle());
}

/**
 * El tema que el estilo impone a su zona (y a sus recuadros por portal):
 * Nocturno es oscuro; los demás siguen el tema de la app.
 */
export function styleThemeAttr(style: DashboardStyle): 'dark' | undefined {
    // El Informe sigue el tema de la app: forzar el claro dentro de la app
    // oscura dejaba las variantes `dark:` de Tailwind encendidas (los colores
    // de los indicadores salían claros sobre la hoja clara).
    return style === 'nocturno' ? 'dark' : undefined;
}

const injectedFonts = new Set<DesignFont>();

/**
 * Las fuentes propias que el tablero usa, cargadas una vez y al usarlas: Lora
 * para el Informe y (v0.1.488) la letra de títulos que se eligió en «Ajustes».
 */
export function useStyleFonts(style: DashboardStyle, titleFont: DesignFont | null = null): void {
    useEffect(() => {
        if (typeof document === 'undefined') return;
        const wanted = [...(style === 'informe' ? (['lora'] as DesignFont[]) : []), ...(titleFont ? [titleFont] : [])].filter((f) => !injectedFonts.has(f));
        if (wanted.length === 0) return;
        for (const f of wanted) injectedFonts.add(f);
        const el = document.createElement('style');
        el.dataset.imcrmDashFonts = wanted.join(' ');
        el.textContent = selfHostedFontFaces(wanted, window.location.origin);
        document.head.appendChild(el);
    }, [style, titleFont]);
}

/**
 * v0.1.488 (ADR-S117) — Lo que los ajustes del estilo ponen en la raíz del
 * tablero: el color de los gráficos (las variables que leen todos los
 * widgets), el fondo de «Página» EN LUGAR del fondo del estilo (antes quedaba
 * como un recuadro adentro) y la letra de los títulos (la elegida, o la del
 * texto de «Página» si no se eligió una).
 */
export function styleRootProps(
    style: DashboardStyle,
    opts: DashboardStyleOptions,
    page: PortalPageSettings,
): { style: React.CSSProperties; titleFont: boolean; pageBgOnRoot: boolean } {
    const css: Record<string, string> = {};
    if (opts.accent) {
        css['--imcrm-chart-accent'] = opts.accent;
        // `cat-1` se resuelve en la raíz del documento: hay que repetirlo aquí.
        css['--imcrm-cat-1'] = opts.accent;
    }
    const pageBgOnRoot = style !== 'estandar' && page.bg !== undefined;
    if (pageBgOnRoot) css.background = page.bg!;
    const stack = opts.titleFont ? fontStack(opts.titleFont) : page.font !== undefined ? PAGE_FONT_STACKS[page.font] : null;
    if (stack) css['--imcrm-dash-title-font'] = stack;
    return { style: css as React.CSSProperties, titleFont: stack !== null, pageBgOnRoot };
}
