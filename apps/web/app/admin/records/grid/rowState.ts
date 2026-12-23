import type { GridPos } from '../views/gridKeyboard';
import type { RecordEntity } from '@/types/record';

import type { GridColumnRef } from './gridPlan';
import {
    cellSelectionShadows,
    fillPreviewShadows,
    isRangeFill,
    PREVIEW_FILL_SHADOW,
    RANGE_FILL_SHADOW,
    rectContains,
    type GridRect,
} from './selection';

/**
 * Lo que la hoja de cálculo pinta ENCIMA de las celdas, resuelto fila por fila.
 *
 * Antes cada celda dibujada se lo preguntaba al controlador y mover la selección
 * volvía a dibujar la tabla entera. Ahora cada fila recibe SU estado, `null` si
 * nada la toca, y el mismo objeto mientras no cambie: moverse con las flechas
 * vuelve a dibujar dos filas, no todas.
 */

/** La marca extra de una celda: corte (bordes punteados) o error del último pegado. */
export interface CellMark {
    cut?: { top: boolean; bottom: boolean; left: boolean; right: boolean };
    error?: string;
}

/** La selección y las marcas de la tabla (lo da el controlador). */
export interface GridView {
    active: GridPos | null;
    rect: GridRect | null;
    /** Vista previa del relleno mientras se arrastra el asa. */
    preview: GridRect | null;
    /** La celda que lleva el asa de relleno. */
    handle: GridPos | null;
    /** Celdas cortadas / con error (`registro:campo`). */
    cut: ReadonlySet<string>;
    errors: ReadonlyMap<string, string>;
}

/** Las filas van RELATIVAS a esta (0 = ésta; -1 = viene de arriba; 1 = sigue abajo). */
export interface RowState {
    active: number;
    rect: GridRect | null;
    preview: GridRect | null;
    handle: number;
    marks: ReadonlyMap<number, CellMark> | null;
}

function relative(rect: GridRect | null, row: number): GridRect | null {
    if (!rect || row < rect.top || row > rect.bottom) return null;
    return { top: rect.top === row ? 0 : -1, bottom: rect.bottom === row ? 0 : 1, left: rect.left, right: rect.right };
}

function keyAt(rows: ReadonlyArray<{ id: number }>, columns: readonly GridColumnRef[], row: number, col: number): string | null {
    const rec = rows[row];
    const field = columns[col]?.field;
    return rec && field ? `${rec.id}:${field.id}` : null;
}

function marksOf(view: GridView, rows: readonly RecordEntity[], columns: readonly GridColumnRef[], row: number): Map<number, CellMark> | null {
    if (view.cut.size === 0 && view.errors.size === 0) return null;
    const isCut = (r: number, c: number): boolean => {
        const k = keyAt(rows, columns, r, c);
        return k !== null && view.cut.has(k);
    };
    let out: Map<number, CellMark> | null = null;
    for (let col = 0; col < columns.length; col++) {
        const k = keyAt(rows, columns, row, col);
        if (k === null) continue;
        const error = view.errors.get(k);
        const cut = view.cut.has(k)
            ? { top: !isCut(row - 1, col), bottom: !isCut(row + 1, col), left: !isCut(row, col - 1), right: !isCut(row, col + 1) }
            : undefined;
        if (!error && !cut) continue;
        out ??= new Map();
        out.set(col, { ...(error ? { error } : {}), ...(cut ? { cut } : {}) });
    }
    return out;
}

/** El estado de una fila, o `null` si la selección y las marcas no la tocan. */
export function rowStateOf(view: GridView, rows: readonly RecordEntity[], columns: readonly GridColumnRef[], row: number): RowState | null {
    const state: RowState = {
        active: view.active?.row === row ? view.active.col : -1,
        rect: relative(view.rect, row),
        preview: relative(view.preview, row),
        handle: view.handle?.row === row ? view.handle.col : -1,
        marks: marksOf(view, rows, columns, row),
    };
    return state.active < 0 && !state.rect && !state.preview && state.handle < 0 && !state.marks ? null : state;
}

/** Misma firma = misma fila pintada. */
export function rowStateKey(state: RowState | null): string {
    if (!state) return '';
    const r = (x: GridRect | null): string => (x ? `${x.top},${x.bottom},${x.left},${x.right}` : '');
    return `${state.active}|${r(state.rect)}|${r(state.preview)}|${state.handle}|${state.marks ? JSON.stringify([...state.marks]) : ''}`;
}

/** Sombras de una celda: bordes del rango, celda activa, vista previa y velo. */
export function cellShadows(state: RowState | null, col: number): string[] {
    if (!state) return [];
    const active = state.active >= 0 ? { row: 0, col: state.active } : null;
    // Una celda cortada lleva SÓLO el borde punteado (el sólido de la selección,
    // debajo, lo tapaba y el corte no se notaba).
    const cut = state.marks?.get(col)?.cut !== undefined;
    const out = [...(cut ? [] : cellSelectionShadows(state.rect, active, 0, col)), ...fillPreviewShadows(state.preview, 0, col)];
    if (isRangeFill(state.rect, active, 0, col)) out.push(RANGE_FILL_SHADOW);
    else if (state.preview && rectContains(state.preview, 0, col)) out.push(PREVIEW_FILL_SHADOW);
    return out;
}

export function isSelected(state: RowState | null, col: number): boolean {
    return state?.rect != null && rectContains(state.rect, 0, col);
}

/** Guarda el estado de cada fila para entregar el mismo objeto mientras no cambie. */
export class RowStateCache {
    private readonly byRecord = new Map<string, { key: string; state: RowState | null }>();

    keep(id: string, state: RowState | null): RowState | null {
        const key = rowStateKey(state);
        const prev = this.byRecord.get(id);
        if (prev && prev.key === key) return prev.state;
        if (state === null) this.byRecord.delete(id);
        else this.byRecord.set(id, { key, state });
        return state;
    }
}

/**
 * Las celdas que se dibujan aunque queden fuera de la vista: la elegida, el
 * extremo del rango y las que están en uso (`held`: «registro:campo»). Fila →
 * sus columnas («3,41»), que es como la fila compara si algo cambió.
 */
export function drawnAnyway(
    pins: readonly GridPos[],
    held: readonly string[],
    rows: ReadonlyArray<{ id: number }>,
    columns: readonly GridColumnRef[],
): ReadonlyMap<number, string> {
    const byRow = new Map<number, Set<number>>();
    const add = (row: number, col: number): void => {
        if (row < 0 || row >= rows.length || col < 0) return;
        byRow.set(row, (byRow.get(row) ?? new Set()).add(col));
    };
    for (const p of pins) add(p.row, p.col);
    for (const key of held) {
        const [recordId, fieldId] = key.split(':').map(Number);
        add(rows.findIndex((r) => r.id === recordId), columns.findIndex((c) => c.field?.id === fieldId));
    }
    return new Map([...byRow].map(([row, cols]) => [row, [...cols].sort((a, b) => a - b).join(',')]));
}
