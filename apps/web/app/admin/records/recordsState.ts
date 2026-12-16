import type { ViewColorRule } from '@imagina-base/shared';

import {
    EMPTY_FILTER_TREE,
    type FilterOperator,
    type FilterTree,
    type RecordsQuery,
} from '@/types/record';

import { treeFromActiveFilters } from './filterTree';

/**
 * `ActiveFilter` se mantiene como compatibilidad para SavedViews
 * antiguos cuyo `config.filters` viene en forma plana legacy. La UI
 * nueva trabaja contra `FilterTree` directamente, pero los helpers de
 * conversión (`flattenToActiveFilters`, `treeFromActiveFilters` en
 * `filterTree.ts`) permiten ir y venir.
 */
export interface ActiveFilter {
    /** ID estable del campo (no slug — sobrevive a renames). */
    field_id: number;
    op: FilterOperator;
    value: unknown;
}

export interface ActiveSort {
    field_id: number;
    dir: 'asc' | 'desc';
}

export interface RecordsState {
    page: number;
    perPage: number;
    /**
     * Árbol completo de filtros (ClickUp-style, AND/OR + nested groups).
     * Reemplaza el viejo `filters: ActiveFilter[]` plano. Para SavedViews
     * legacy se convierte automáticamente al cargar.
     */
    filterTree: FilterTree;
    sort: ActiveSort[];
    search: string;
    /** Visibilidad por column id (TanStack Table convention). `false`
     * = oculta. Si la key no existe, la columna está visible. */
    columnVisibility: Record<string, boolean>;
    /** Anchura por column id en px (resizing). Si la key no existe,
     * usa el `size` default de la columna. */
    columnSizing: Record<string, number>;
    /**
     * Orden custom de columnas (TanStack convention): array de column
     * ids en el orden visual deseado. Si está vacío, usa el orden
     * default (`field.position`). Se modifica con drag-and-drop sobre
     * los headers de la tabla.
     */
    columnOrder: string[];
    /** Field id por el que se agrupa la table view (ClickUp-style).
     * `null` = vista plana. */
    groupByFieldId: number | null;
    /**
     * Bucket keys (formato `v:<value>` o `__null__` — ver
     * `bucketKey()` en GroupedTableView) que el user quiere que
     * arranquen colapsados al cargar la vista. Persistido en el
     * saved view, así que la próxima vez el user ve los grupos
     * en el mismo estado que dejó. Default vacío = todos cerrados.
     */
    collapsedGroups: string[];
    /**
     * Cálculo elegido por el user en el footer de cada columna
     * (column id → kind slug). Ej. `{valor_cop: 'sum', estado:
     * 'count_unique'}`. Las columnas sin entry no muestran cálculo;
     * la cell del footer queda con "Calcular ▾" como CTA.
     */
    footerAggregates: Record<string, string>;
    /**
     * "Ajustar texto": las celdas dejan de recortar con elipsis y la
     * fila crece a lo que ocupe el contenido. Se persiste en la vista
     * guardada como cualquier otra preferencia de presentación.
     */
    wrapText: boolean;
    /**
     * "Hoja de cálculo" (v0.1.137): la tabla se ve como un Excel plano —
     * numeración de filas y separadores verticales entre columnas, y los
     * registros NO se agrupan aunque la vista tenga un campo de
     * agrupación (la vista Tabla de ClickUp funciona así).
     */
    spreadsheet: boolean;
    /**
     * Densidad de las filas (v0.1.140). `null` = el default de la
     * presentación: apretada en la hoja de cálculo, normal en la lista.
     * Se guarda en la vista como cualquier otra preferencia.
     */
    density: RowDensity | null;
    /**
     * Tamaño de letra de la tabla (v0.1.141). `null` = el default de la
     * presentación: 12,5px en la hoja de cálculo, 14 en la lista.
     */
    fontSize: RowFontSize | null;
    /**
     * v0.1.295 — «Editar con un click»: un click abre el editor de la celda
     * en vez de elegirla (ADR-S51). `false` = el modelo de hoja de cálculo.
     */
    singleClickEdit: boolean;
    /**
     * v0.1.287 — Segundo nivel de agrupación («Y luego por»): cada grupo se
     * parte en subgrupos por este campo. `null` = un solo nivel.
     */
    subGroupByFieldId: number | null;
    /**
     * v0.1.287 — Cuántas de las primeras columnas visibles quedan fijas a la
     * izquierda. `null` = el default (sólo la primera).
     */
    frozenColumns: number | null;
    /** v0.1.287 — Reglas de color de filas/celdas (en orden de prioridad). */
    colorRules: ViewColorRule[];
}

/** Alturas de fila que puede elegir quien mira la vista. */
export type RowDensity = 'compact' | 'normal' | 'comfortable';

/** Tamaños de letra de la tabla. */
export type RowFontSize = 'sm' | 'md' | 'lg';

/**
 * Page size por default para `/records`. Subido a 200 (de 50) en
 * 0.29.0 — TanStack Virtual ya virtualiza el render, así que pintar
 * 200 filas es igual de rápido que 50 (solo render lo visible). Pero
 * 200 reduce a 1/4 los roundtrips de paginación al scrollear listas
 * grandes. Combinado con prefetch automático de la siguiente página,
 * la sensación es de scroll infinito sin pausas.
 *
 * El backend tiene cap absoluto de 500 (`QueryParams::MAX_PER_PAGE`)
 * para evitar que un cliente malicioso pida 100k de un solo shot.
 */
export const DEFAULT_PER_PAGE = 200;

export const INITIAL_STATE: RecordsState = {
    page: 1,
    perPage: DEFAULT_PER_PAGE,
    filterTree: { ...EMPTY_FILTER_TREE, children: [] },
    sort: [],
    search: '',
    columnVisibility: {},
    columnSizing: {},
    columnOrder: [],
    groupByFieldId: null,
    collapsedGroups: [],
    footerAggregates: {},
    wrapText: false,
    spreadsheet: false,
    density: null,
    fontSize: null,
    singleClickEdit: false,
    subGroupByFieldId: null,
    frozenColumns: null,
    colorRules: [],
};

/**
 * Convierte el state del frontend al shape `RecordsQuery`. Los filtros
 * van SIEMPRE como `filter_tree` (JSON-encoded en la URL) — es la única
 * forma que entiende el backend cloud.
 */
export function buildRecordsQuery(state: RecordsState): RecordsQuery {
    const query: RecordsQuery = {
        page: state.page,
        per_page: state.perPage,
    };

    if (state.search.trim() !== '') {
        query.search = state.search.trim();
    }

    if (state.sort.length > 0) {
        query.sort = state.sort.map((s) => `field_${s.field_id}:${s.dir}`).join(',');
    }

    if (state.filterTree.children.length > 0) {
        // SIEMPRE como filter_tree JSON: el backend cloud sólo entiende
        // `filter_tree` (listRecordsQuerySchema) — la forma plana WP-style
        // `filter[field_x][op]` que se mandaba para árboles AND planos era
        // un vestigio del plugin y el API la IGNORABA en silencio: los
        // filtros simples no filtraban nada server-side.
        query.filter_tree = JSON.stringify(state.filterTree);
    }

    // v0.1.511 (A18b) — la columna «En el estado» pide a la API desde cuándo
    // está cada fila en su estado (sólo si está visible: es una consulta más).
    if (state.columnVisibility.status_since === true) {
        query.with_status_since = 1;
    }

    return query;
}

export { treeFromActiveFilters };

/**
 * Toggle del sort cuando se clickea en un header.
 *
 * - Click sin shift: reemplaza el sort entero con esta columna asc.
 * - Click sin shift sobre la columna ya activa: alterna asc → desc → off.
 * - Shift+click: añade la columna al sort multi-columna; si ya está,
 *   alterna su dir; si está en desc, la quita.
 */
export function toggleSort(
    current: ActiveSort[],
    fieldId: number,
    multi: boolean,
): ActiveSort[] {
    const existingIndex = current.findIndex((s) => s.field_id === fieldId);

    if (!multi) {
        if (existingIndex === -1) {
            return [{ field_id: fieldId, dir: 'asc' }];
        }
        const existing = current[existingIndex];
        if (!existing) {
            return [{ field_id: fieldId, dir: 'asc' }];
        }
        if (existing.dir === 'asc') {
            return [{ field_id: fieldId, dir: 'desc' }];
        }
        return [];
    }

    if (existingIndex === -1) {
        return [...current, { field_id: fieldId, dir: 'asc' }];
    }

    const existing = current[existingIndex];
    if (!existing) return current;

    if (existing.dir === 'asc') {
        const next = [...current];
        next[existingIndex] = { field_id: fieldId, dir: 'desc' };
        return next;
    }

    return current.filter((_, i) => i !== existingIndex);
}
