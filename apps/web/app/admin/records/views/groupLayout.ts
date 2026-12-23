import type { RowDensity } from '../recordsState';
import { estimatedRowHeight } from './useMainVirtualRows';

/** El encabezado de un grupo con la separación hasta el siguiente (px). */
const GROUP_HEADER = 56;
/** La cabecera de columnas y el pie de su tabla (px). */
const TABLE_CHROME = 64;
/** Cuántas pantallas se dibujan de entrada. */
const FIRST_SCREENS = 1.5;

/** Alto aproximado de la tabla de un grupo que todavía no se dibujó. */
export function groupHeight(rows: number, density: RowDensity | null): number {
    return rows === 0 ? 0 : TABLE_CHROME + rows * estimatedRowHeight(density);
}

/**
 * Las claves de los grupos que entran en la primera pantalla (y media), por su
 * alto aproximado. Los demás se dibujan recién al acercarse.
 */
export function groupsAtFirstSight(groups: ReadonlyArray<{ key: string; rows: number }>, density: RowDensity | null, screen: number): Set<string> {
    const out = new Set<string>();
    let top = 0;
    for (const g of groups) {
        if (top > screen * FIRST_SCREENS) break;
        out.add(g.key);
        top += GROUP_HEADER + groupHeight(g.rows, density);
    }
    return out;
}
