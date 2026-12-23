/**
 * Qué columnas se dibujan cuando la tabla es muy ancha. Puro: la tabla sólo
 * aplica el resultado (ver `useColumnWindow`).
 *
 * Las columnas que quedan lejos de la vista no se dibujan: en su lugar va UNA
 * celda vacía con `colSpan` que ocupa su lugar. El `<colgroup>` sigue entero,
 * así que los anchos, el desplazamiento y las columnas fijas no cambian.
 */

/** Con esta cantidad de columnas o menos se dibujan todas, como siempre. */
export const COLUMN_WINDOW_MIN = 20;
/** Cuánto se dibuja de más a cada lado de lo que se ve, en reposo (px). */
export const COLUMN_OVERSCAN = 480;
/** Desplazándose: más hacia donde se va… */
export const COLUMN_AHEAD = 840;
/** …y menos por detrás. */
export const COLUMN_BEHIND = 180;
/** Con menos de esto por delante, se corre la ventana (px). */
export const COLUMN_REFRESH = 360;

/** Columnas `start` (incluida) a `end` (sin incluir). */
export interface ColumnRange {
    start: number;
    end: number;
}

export type ColumnSlot = { kind: 'cell'; index: number } | { kind: 'gap'; from: number; count: number };

/** Dónde empieza cada columna; el último valor es donde termina la tabla. */
export function columnEdges(widths: readonly number[], lead: number): number[] {
    const edges = [lead];
    for (const w of widths) edges.push(edges[edges.length - 1]! + w);
    return edges;
}

/** ¿Conviene dibujar sólo una parte? Pocas columnas, o casi todas a la vista: no. */
export function wantsColumnWindow(edges: readonly number[], viewport: number): boolean {
    const count = edges.length - 1;
    return count > COLUMN_WINDOW_MIN && edges[count]! > viewport + 2 * COLUMN_OVERSCAN;
}

/** Las columnas que tocan la franja `[left, right]`. */
export function columnsBetween(edges: readonly number[], left: number, right: number): ColumnRange {
    const count = edges.length - 1;
    if (count <= 0) return { start: 0, end: 0 };
    // Primera columna cuyo FINAL queda después de `left`.
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (edges[mid + 1]! > left) hi = mid;
        else lo = mid + 1;
    }
    let end = lo + 1;
    while (end < count && edges[end]! < right) end++;
    return { start: lo, end };
}

/** ¿`range` cubre todo lo que hay en la franja `[left, right]`? */
export function covers(range: ColumnRange, edges: readonly number[], left: number, right: number): boolean {
    const need = columnsBetween(edges, left, right);
    return range.start <= need.start && range.end >= need.end;
}

/**
 * La ventana para esta posición. Devuelve la MISMA (`prev`) mientras todavía
 * alcance: se corre de a tramos y no con cada píxel. `dir`: hacia dónde se está
 * desplazando (1 = derecha, -1 = izquierda, 0 = quieta).
 */
export function nextColumnRange(prev: ColumnRange | null, edges: readonly number[], scrollLeft: number, viewport: number, dir: -1 | 0 | 1 = 0): ColumnRange {
    const right = scrollLeft + viewport;
    const count = edges.length - 1;
    const spare = (side: -1 | 1): number => (dir === side ? COLUMN_REFRESH : 0);
    if (prev && prev.end <= count && covers(prev, edges, scrollLeft - spare(-1), right + spare(1))) return prev;
    const extra = (side: -1 | 1): number => (dir === 0 ? COLUMN_OVERSCAN : dir === side ? COLUMN_AHEAD : COLUMN_BEHIND);
    const next = columnsBetween(edges, scrollLeft - extra(-1), right + extra(1));
    return prev && prev.start === next.start && prev.end === next.end ? prev : next;
}

/**
 * Lo que lleva cada fila, en orden: las columnas de la ventana más las que
 * tienen que estar siempre (`always`: las fijas, la celda elegida, la que se
 * está editando…) y, entre ellas, los huecos.
 */
export function columnSlots(count: number, range: ColumnRange | null, always: Iterable<number> = []): ColumnSlot[] {
    const start = range ? Math.max(0, range.start) : 0;
    const end = range ? Math.min(count, range.end) : count;
    const indices: number[] = [];
    const extra = [...new Set(always)].filter((i) => i >= 0 && i < count && (i < start || i >= end)).sort((a, b) => a - b);
    for (const i of extra) if (i < start) indices.push(i);
    for (let i = start; i < end; i++) indices.push(i);
    for (const i of extra) if (i >= end) indices.push(i);

    const slots: ColumnSlot[] = [];
    let at = 0;
    for (const index of indices) {
        if (index > at) slots.push({ kind: 'gap', from: at, count: index - at });
        slots.push({ kind: 'cell', index });
        at = index + 1;
    }
    if (at < count) slots.push({ kind: 'gap', from: at, count: count - at });
    return slots;
}

export function hasColumn(slots: readonly ColumnSlot[], index: number): boolean {
    return slots.some((s) => s.kind === 'cell' && s.index === index);
}

/**
 * El relleno (px) antes de cada fila dibujada y después de la última. Las filas
 * de una ventana son seguidas salvo las que siguen dibujadas aunque se vayan de
 * la vista (la que se está editando): entre ésas y el resto va un relleno.
 */
export function rowSpacers(items: ReadonlyArray<{ start: number; end: number }>, total: number, origin: number): { before: number[]; after: number } {
    const before: number[] = [];
    let at = origin;
    for (const it of items) {
        before.push(Math.max(0, it.start - at));
        at = it.end;
    }
    return { before, after: Math.max(0, origin + total - at) };
}

/** Hasta este ancho (px), las columnas van juntas en la hoja, un poco más chicas. */
export const PRINT_FIT_WIDTH = 1800;
/** Más anchas: se reparten en tablas de este ancho. */
export const PRINT_PART_WIDTH = 1350;

/**
 * Qué columnas van en cada tabla al imprimir. Si no entran a lo ancho de la hoja
 * se reparten, y la primera (el nombre del registro) va en todas.
 */
export function printParts(widths: readonly number[]): number[][] {
    const all = widths.map((_, i) => i);
    if (widths.reduce((sum, w) => sum + w, 0) <= PRINT_FIT_WIDTH) return [all];
    const parts: number[][] = [];
    let room = 0;
    for (const i of all.slice(1)) {
        const last = parts[parts.length - 1];
        if (last && widths[i]! <= room) last.push(i);
        else {
            parts.push([0, i]);
            room = PRINT_PART_WIDTH - widths[0]!;
        }
        room -= widths[i]!;
    }
    return parts.length > 0 ? parts : [all];
}
