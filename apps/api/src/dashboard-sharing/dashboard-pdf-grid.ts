/**
 * v0.1.500 (ADR-S116) — El PDF con el MISMO armado del tablero: la grilla de
 * 12 columnas (`DashboardGrid`: filas de 64 px, 12 px entre widgets) pasada a
 * filas y columnas de pdfmake. Cada fila agrupa los widgets que se pisan en
 * vertical; dentro, las columnas son los widgets (o grupos de widgets
 * apilados) según su `x`/`w`, con los huecos del tablero respetados.
 *
 * Lógica pura (sin pdfmake): la arma `dashboard-pdf.ts`.
 */
export interface GridBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface GridItem<T> extends GridBox {
    item: T;
}

/** Una columna: un widget, widgets apilados (sus propias filas) o un hueco. */
export interface GridCol<T> {
    x0: number;
    x1: number;
    item?: GridItem<T>;
    rows?: GridRow<T>[];
}

export interface GridRow<T> {
    top: number;
    bottom: number;
    cols: GridCol<T>[];
}

/** Columnas de la grilla del tablero. */
export const GRID_COLS = 12;
/** Alto de una fila y separación entre widgets en el tablero (px). */
export const GRID_ROW_PX = 64;
export const GRID_GAP_PX = 12;

/** Ancho en px de `w` columnas para un tablero de `appW` px. */
export function gridWidthPx(w: number, appW: number): number {
    return (w / GRID_COLS) * (appW + GRID_GAP_PX) - GRID_GAP_PX;
}

/** Alto en px de `h` filas. */
export function gridHeightPx(h: number): number {
    return Math.max(1, h) * GRID_ROW_PX + (Math.max(1, h) - 1) * GRID_GAP_PX;
}

const clampX = (v: number): number => Math.max(0, Math.min(GRID_COLS, Math.round(v)));

export function gridRows<T>(items: GridItem<T>[], x0 = 0, x1 = GRID_COLS): GridRow<T>[] {
    const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
    // Filas: los widgets que se pisan en vertical van juntos.
    const bands: GridItem<T>[][] = [];
    let bottom = -Infinity;
    for (const it of sorted) {
        const last = bands[bands.length - 1];
        if (last && it.y < bottom) {
            last.push(it);
            bottom = Math.max(bottom, it.y + it.h);
        } else {
            bands.push([it]);
            bottom = it.y + it.h;
        }
    }
    return bands.map((band) => {
        const top = Math.min(...band.map((i) => i.y));
        const bot = Math.max(...band.map((i) => i.y + i.h));
        // Columnas: los widgets que se pisan en horizontal van en la misma.
        const groups: Array<{ x0: number; x1: number; items: GridItem<T>[] }> = [];
        for (const it of [...band].sort((a, b) => a.x - b.x || a.y - b.y)) {
            const ix0 = Math.max(x0, clampX(it.x));
            const ix1 = Math.min(x1, Math.max(ix0 + 1, clampX(it.x + it.w)));
            const g = groups[groups.length - 1];
            if (g && ix0 < g.x1) {
                g.items.push(it);
                g.x1 = Math.max(g.x1, ix1);
            } else {
                groups.push({ x0: ix0, x1: ix1, items: [it] });
            }
        }
        const cols: GridCol<T>[] = [];
        let cur = x0;
        for (const g of groups) {
            if (g.x0 > cur) cols.push({ x0: cur, x1: g.x0 });
            if (g.items.length === 1) {
                cols.push({ x0: g.x0, x1: g.x1, item: g.items[0]! });
            } else if (bands.length === 1 && groups.length === 1) {
                // Se pisan en las dos direcciones (no pasa en una grilla sana): uno bajo el otro.
                cols.push({
                    x0: g.x0,
                    x1: g.x1,
                    rows: [...g.items].sort((a, b) => a.y - b.y || a.x - b.x).map((it) => ({ top: it.y, bottom: it.y + it.h, cols: [{ x0: g.x0, x1: g.x1, item: it }] })),
                });
            } else {
                cols.push({ x0: g.x0, x1: g.x1, rows: gridRows(g.items, g.x0, g.x1) });
            }
            cur = g.x1;
        }
        if (cur < x1 && cols.length > 0) cols.push({ x0: cur, x1 });
        return { top, bottom: bot, cols };
    });
}

/** Todos los widgets de una fila (con los apilados). */
export function rowItems<T>(row: GridRow<T>): GridItem<T>[] {
    return row.cols.flatMap((c) => (c.item ? [c.item] : c.rows ? c.rows.flatMap((r) => rowItems(r)) : []));
}
