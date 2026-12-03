import { createContext, useContext, useEffect } from 'react';
import { selfHostedFontFaces, type DashboardStyle } from '@imagina-base/shared';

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

let loraInjected = false;

/** El Informe usa Lora (fuente propia, también en el PDF): se carga una vez, al usarlo. */
export function useStyleFonts(style: DashboardStyle): void {
    useEffect(() => {
        if (style !== 'informe' || loraInjected || typeof document === 'undefined') return;
        loraInjected = true;
        const el = document.createElement('style');
        el.id = 'imcrm-dash-style-fonts';
        el.textContent = selfHostedFontFaces(['lora'], window.location.origin);
        document.head.appendChild(el);
    }, [style]);
}
