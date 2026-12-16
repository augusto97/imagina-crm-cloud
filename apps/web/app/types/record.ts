export interface RecordEntity {
    id: number;
    fields: Record<string, unknown>;
    relations: Record<string, number[]>;
    /** Registro padre (subtareas), o null si es de primer nivel. */
    parent_id: number | null;
    /** Cuántas subtareas cuelgan de este registro. */
    subtask_count: number;
    /** ¿Tiene descripción? (el documento no viaja en el listado). */
    has_description: boolean;
    /**
     * A8 — cuántos registros que lo BLOQUEAN siguen abiertos (no terminados ni
     * en la papelera): el icono «bloqueado» de la fila y la tarjeta. Viaja en
     * el listado y los bundles (sin pedidos por fila).
     */
    blocked_by_open?: number;
    /** C5 — solicitudes de aprobación pendientes (indicador de la fila y la tarjeta). */
    approval_pending?: number;
    /** A9 — progreso de los checklists (el «☑ 3/8» de la fila). Sólo si el registro tiene ítems. */
    checklist?: { done: number; total: number };
    /** v0.1.506 (A18) — sólo en el kanban: desde cuándo está en su columna (ISO UTC). */
    in_column_since?: string;
    /** v0.1.511 (A18b) — sólo con la columna «En el estado»: desde cuándo está en su estado (ISO UTC). */
    status_since?: string;
    /** A8 — sólo en la respuesta de una edición: los que se corrieron por la reprogramación en cadena. */
    rescheduled?: number[];
    created_by: number;
    created_at: string;
    updated_at: string;
    /** Fórmulas (A1): por slug, el motivo de las que dieron error en esta fila. */
    formula_errors?: Record<string, string>;
}

export interface RecordListMeta {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
}

export interface RecordListResponse {
    data: RecordEntity[];
    meta: RecordListMeta;
}

export type FilterOperator =
    | 'eq'
    | 'neq'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'contains'
    | 'not_contains'
    | 'starts_with'
    | 'ends_with'
    | 'in'
    | 'nin'
    | 'is_null'
    | 'is_not_null'
    /**
     * Rango relativo dinámico aplicable a campos `date`/`datetime`.
     * El `value` es el slug del preset (`this_month`, `last_30_days`,
     * etc., ver `dateRangePresets.ts`), cualquier cantidad de días
     * `{days: N, dir: 'next'|'last'|'before'|'after'}` (v0.1.469) o un
     * rango fijo `{from, to}`. El servidor (`relativeRangeFor` de shared)
     * lo resuelve a `[from, to]` en el reloj de la empresa cada vez que la
     * query se ejecuta — así "este mes" sigue apuntando a este mes la
     * próxima vez que se carga, no a las fechas fijas de cuando se guardó.
     */
    | 'between_relative';

export interface RecordsQuery {
    page?: number;
    per_page?: number;
    sort?: string;
    search?: string;
    fields?: string;
    /**
     * Forma plana (legacy / atajo): `{ field_<id>: { op: value } }`. El
     * backend la trata como un grupo AND raíz. Mantenida para retro-
     * compat de SavedViews antiguos. Para nuevos usos preferir
     * `filter_tree`.
     */
    filter?: Record<string, Partial<Record<FilterOperator, unknown>> | unknown>;
    /**
     * Árbol completo de filtros. En la URL viaja como JSON-encoded
     * string (lo serializa `buildRecordsQuery`). El backend acepta
     * tanto el string como el array ya decodificado por WP REST y lo
     * prioriza sobre `filter` cuando ambos vienen.
     */
    filter_tree?: FilterTree | string;
    /** Subtareas: trae las que cuelgan de este registro (v0.1.132). */
    parent?: number;
    /** Vinculados: `<campo relation>:<registro>` — los que apuntan a ese registro (v0.1.209). */
    related_to?: string;
    /** Registros puntuales por id, separados por coma (v0.1.209). */
    ids?: string;
    /** v0.1.511 (A18b) — cada fila trae `status_since` (columna «En el estado»). */
    with_status_since?: 1;
}

/**
 * Boolean logic entre los hijos de un grupo de filtros. Lo mostramos
 * en la UI como conector "Y" (and) o "O" (or) entre rows.
 */
export type FilterLogic = 'and' | 'or';

/**
 * Una condición concreta sobre un campo (= una fila del panel de
 * filtros). El triple `(field_id, op, value)` se compila a una
 * cláusula SQL en el backend.
 *
 * El operador `is_null`/`is_not_null` ignora `value` (por convención
 * lo dejamos `null`).
 */
export interface FilterCondition {
    type: 'condition';
    field_id: number;
    op: FilterOperator;
    value: unknown;
}

/**
 * Un grupo combina hijos (condiciones u otros grupos) bajo una
 * lógica AND u OR. Los grupos pueden anidarse — eso permite expresar
 * `(A AND B) OR (C AND D)`, igual que ClickUp.
 */
export interface FilterGroup {
    type: 'group';
    logic: FilterLogic;
    children: FilterNode[];
}

export type FilterNode = FilterCondition | FilterGroup;

/**
 * El root del árbol siempre es un grupo (puede estar vacío). La UI
 * empieza con un grupo AND vacío y va agregando filas/grupos bajo él.
 */
export type FilterTree = FilterGroup;

export const EMPTY_FILTER_TREE: FilterTree = {
    type: 'group',
    logic: 'and',
    children: [],
};

export function isConditionNode(node: FilterNode): node is FilterCondition {
    return node.type === 'condition';
}

export function isGroupNode(node: FilterNode): node is FilterGroup {
    return node.type === 'group';
}

export function isEmptyTree(tree: FilterTree): boolean {
    return tree.children.length === 0;
}

export function countConditions(node: FilterNode): number {
    if (node.type === 'condition') return 1;
    let n = 0;
    for (const c of node.children) n += countConditions(c);
    return n;
}

/**
 * Bucket de la respuesta del endpoint `/records/groups`.
 *
 * `value` es lo que el frontend usa para filtrar al expandir el grupo
 * (un eq simple para tipos escalares, un contains para multi_select).
 * `null` representa el grupo "(Sin valor)".
 */
export interface RecordGroupBucket {
    value: string | null;
    count: number;
}

export interface RecordGroupsResponse {
    data: RecordGroupBucket[];
    meta: {
        group_by_field_id: number;
        group_by_slug: string;
        group_by_type: string;
        total_groups: number;
        total_records: number;
        /** v0.1.252 — grupos que existen pero no se mandan (tope del servidor). */
        hidden_groups?: number;
    };
}

export const GROUPABLE_FIELD_TYPES = [
    'select',
    'multi_select',
    'user',
    // C1 — por equipo (el conjunto de equipos del registro).
    'team',
    'checkbox',
    'date',
    'datetime',
    // v0.1.200 — derivados: el backend agrupa por la subconsulta correlacionada
    // que ya usa para filtrar y ordenar ("los pedidos por la ciudad del
    // cliente", "los clientes por su saldo").
    'lookup',
    'rollup',
    // v0.1.291 — el tiempo registrado (minutos) agrupa como número.
    'time_tracked',
    // A9 — el progreso del checklist (0-100) agrupa como número.
    'checklist_progress',
    // v0.1.300 — columnas de sistema (las fechas, por día) y el ID automático.
    'created_at',
    'updated_at',
    'created_by',
    'updated_by',
    'autonumber',
    // C5 — el estado de la aprobación agrupa como una selección.
    'approval',
] as const;

export type GroupableFieldType = (typeof GROUPABLE_FIELD_TYPES)[number];

export function isGroupableType(type: string): type is GroupableFieldType {
    return (GROUPABLE_FIELD_TYPES as readonly string[]).includes(type);
}

/**
 * ¿Se puede agrupar por este CAMPO? Fórmulas (A1): sólo las que el servidor
 * compila a SQL (las demás se calculan en cada lectura y no hay columna por
 * la que agrupar).
 */
export function isGroupableField(field: { type: string; formula?: { sql: boolean } | null }): boolean {
    if (field.type === 'formula') return field.formula?.sql === true;
    return isGroupableType(field.type);
}
