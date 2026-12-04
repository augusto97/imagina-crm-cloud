import { defaultLayoutForType, minLayoutForType, type WidgetSpec, type WidgetType } from '@/types/dashboard';

/** Los widgets chicos que en el celular van de a dos por fila. */
const PAIRABLE: ReadonlySet<WidgetType> = new Set<WidgetType>(['kpi', 'stat_delta', 'gauge']);

export interface MobileLayoutItem {
    i: string;
    x: number;
    y: number;
    /** 1 = media fila, 2 = fila completa (la grilla del celular tiene 2 columnas). */
    w: number;
    h: number;
    minH: number;
    /** El id del widget con el que comparte la fila (para cambiarles el alto juntos). */
    partner: string | null;
}

/** El alto en el celular: el propio (`hm`) o el del escritorio. */
function mobileH(w: WidgetSpec): number {
    if (typeof w.layout?.hm === 'number' && w.layout.hm > 0) return w.layout.hm;
    if (typeof w.layout?.h === 'number' && w.layout.h > 0) return w.layout.h;
    return defaultLayoutForType(w.type).h;
}

/**
 * El alto a media fila, salvo que la persona ya le haya puesto su propio alto
 * en el celular: «Nuevo vs. anterior» lleva una línea de comparación que en
 * media tarjeta ocupa dos renglones (pide una fila más), y un medidor a media
 * tarjeta queda limitado por el ancho (con 3 filas le alcanza; con el alto
 * del escritorio dejaba vacía la tarjeta de al lado).
 */
function pairedH(w: WidgetSpec): number {
    const h = mobileH(w);
    if (typeof w.layout?.hm === 'number' && w.layout.hm > 0) return h;
    if (w.type === 'stat_delta') return Math.max(h, 3);
    if (w.type === 'gauge') return 3;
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
export function mobileLayout(widgets: readonly WidgetSpec[]): MobileLayoutItem[] {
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
            const h = Math.max(pairedH(cur), pairedH(next));
            out.push({ i: cur.id, x: 0, y, w: 1, h, minH: minLayoutForType(cur.type).minH, partner: next.id });
            out.push({ i: next.id, x: 1, y, w: 1, h, minH: minLayoutForType(next.type).minH, partner: cur.id });
            y += h;
            k++;
            continue;
        }
        const h = mobileH(cur);
        out.push({ i: cur.id, x: 0, y, w: 2, h, minH: minLayoutForType(cur.type).minH, partner: null });
        y += h;
    }
    return out;
}
