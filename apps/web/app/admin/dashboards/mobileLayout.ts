import { defaultLayoutForType, minLayoutForType, type WidgetSpec, type WidgetType } from '@/types/dashboard';

/** Los widgets chicos que en el celular van de a dos por fila. */
const PAIRABLE: ReadonlySet<WidgetType> = new Set<WidgetType>(['kpi', 'stat_delta', 'gauge']);

/**
 * v0.1.490 — Los que en el celular miden lo que su contenido (va de arriba
 * abajo: filas, frases, celdas). Los gráficos que llenan su caja (líneas,
 * dona, medidor) conservan el alto del escritorio.
 */
const FITS_CONTENT: ReadonlySet<WidgetType> = new Set<WidgetType>([
    'kpi',
    'stat_delta',
    'chart_bar',
    'funnel',
    'insights',
    'heatmap',
    'table',
    'forecast',
    'pivot',
    'text',
]);

export function fitsContent(w: WidgetSpec): boolean {
    if (typeof w.layout?.hm === 'number' && w.layout.hm > 0) return false;
    // La torta como «barra segmentada» también va de arriba abajo (la dona no).
    return FITS_CONTENT.has(w.type) || (w.type === 'chart_pie' && w.config?.pie_style === 'bar');
}

/**
 * v0.1.490 — La grilla del celular trabaja en MEDIAS filas (26 px + 12 de
 * separación = 38 px por paso): con la fila entera (76 px) un contenido que
 * se pasaba por 2 px sumaba 74 px de aire. Dos medias filas miden lo mismo que
 * una del escritorio (`2u` = `h`), así que el alto propio guardado (`hm`) sigue
 * en filas enteras.
 */
export const MOBILE_ROW_PX = 26;

/** Medias filas para un alto en px, con 6 px de tolerancia (el borde de la tarjeta). */
export function unitsForPx(px: number): number {
    return Math.max(2, Math.ceil((px + 12 - 6) / 38));
}

/** El alto propio a guardar (filas enteras) para unas medias filas. */
export function hmForUnits(units: number): number {
    return Math.max(1, Math.ceil(units / 2));
}

/** Tope del alto medido (medias filas): una lista larguísima no ocupa toda la pantalla. */
export const FIT_MAX_UNITS = 20;

export interface MobileLayoutItem {
    i: string;
    x: number;
    y: number;
    /** 1 = media fila, 2 = fila completa (la grilla del celular tiene 2 columnas). */
    w: number;
    /** Medias filas (ver `MOBILE_ROW_PX`). */
    h: number;
    minH: number;
    /** El id del widget con el que comparte la fila (para cambiarles el alto juntos). */
    partner: string | null;
}

/** El alto en el celular (medias filas): el propio (`hm`), el medido o el del escritorio. */
function mobileH(w: WidgetSpec, fit?: ReadonlyMap<string, number>): number {
    if (typeof w.layout?.hm === 'number' && w.layout.hm > 0) return 2 * w.layout.hm;
    const measured = fit?.get(w.id);
    // Lo medido manda (con un piso de 2 filas: el mínimo del escritorio, 3 en los gráficos, dejaba aire).
    if (measured !== undefined && fitsContent(w)) return Math.max(4, Math.min(FIT_MAX_UNITS, measured));
    if (typeof w.layout?.h === 'number' && w.layout.h > 0) return 2 * w.layout.h;
    return 2 * defaultLayoutForType(w.type).h;
}

/**
 * El alto a media fila, salvo que la persona ya le haya puesto su propio alto
 * en el celular: «Nuevo vs. anterior» lleva una línea de comparación que en
 * media tarjeta ocupa dos renglones (pide una fila más), y un medidor a media
 * tarjeta queda limitado por el ancho (con 3 filas le alcanza; con el alto
 * del escritorio dejaba vacía la tarjeta de al lado).
 */
function pairedH(w: WidgetSpec, fit?: ReadonlyMap<string, number>): number {
    const h = mobileH(w, fit);
    if (typeof w.layout?.hm === 'number' && w.layout.hm > 0) return h;
    if (fit?.has(w.id) && fitsContent(w)) return h;
    if (w.type === 'stat_delta') return Math.max(h, 6);
    if (w.type === 'gauge') return 6;
    return h;
}

/** ¿Va a media fila? Un indicador o medidor que en el escritorio no ocupa más de media pantalla. */
export function isPairable(w: WidgetSpec): boolean {
    const deskW = typeof w.layout?.w === 'number' && w.layout.w > 0 ? w.layout.w : defaultLayoutForType(w.type).w;
    return PAIRABLE.has(w.type) && deskW <= 6;
}

/**
 * v0.1.489 — El tablero en el celular: en el orden del escritorio (de arriba
 * abajo y de izquierda a derecha), los indicadores y medidores de a DOS por
 * fila y el resto a todo el ancho. Uno chico sin pareja va completo (no deja
 * un hueco). Los dos de una fila tienen el mismo alto (el mayor).
 */
export function mobileLayout(widgets: readonly WidgetSpec[], fit?: ReadonlyMap<string, number>): MobileLayoutItem[] {
    const ordered = [...widgets].sort((a, b) => {
        const ay = a.layout?.y ?? 0;
        const by = b.layout?.y ?? 0;
        if (ay !== by) return ay - by;
        return (a.layout?.x ?? 0) - (b.layout?.x ?? 0);
    });
    const out: MobileLayoutItem[] = [];
    let y = 0;
    for (let k = 0; k < ordered.length; k++) {
        const cur = ordered[k]!;
        const next = ordered[k + 1];
        if (isPairable(cur) && next !== undefined && isPairable(next)) {
            const h = Math.max(pairedH(cur, fit), pairedH(next, fit));
            out.push({ i: cur.id, x: 0, y, w: 1, h, minH: Math.min(h, 2 * minLayoutForType(cur.type).minH), partner: next.id });
            out.push({ i: next.id, x: 1, y, w: 1, h, minH: Math.min(h, 2 * minLayoutForType(next.type).minH), partner: cur.id });
            y += h;
            k++;
            continue;
        }
        const h = mobileH(cur, fit);
        out.push({ i: cur.id, x: 0, y, w: 2, h, minH: Math.min(h, 2 * minLayoutForType(cur.type).minH), partner: null });
        y += h;
    }
    return out;
}
