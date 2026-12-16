export type WidgetType =
    | 'kpi'
    | 'chart_bar'
    | 'chart_pie'
    | 'chart_line'
    | 'chart_area'
    | 'stat_delta'
    | 'table'
    /** Embudo de etapas — mismo evaluador que chart_bar, render funnel. */
    | 'funnel'
    /** v0.1.99 — medidor semicircular vs meta (evalúa como KPI). */
    | 'gauge'
    /** v0.1.292 — tabla dinámica: filas × columnas con totales. */
    | 'pivot'
    /** v0.1.462 — pronóstico de ventas: monto × probabilidad de la etapa. */
    | 'forecast'
    /** v0.1.486 — «Lo más importante» (conclusiones automáticas) y mapa de calor día × hora. */
    | 'insights'
    | 'heatmap'
    /** v0.1.98 — bloques de CONTENIDO (sin datos): el dashboard se arma como página. */
    | 'heading'
    | 'text'
    | 'image'
    | 'divider'
    | 'spacer';

/** Widgets que no consumen datos (list_id 0, sin evaluación en el backend). */
export const CONTENT_WIDGET_TYPES: readonly WidgetType[] = [
    'heading', 'text', 'image', 'divider', 'spacer',
];

export function isContentWidget(type: WidgetType): boolean {
    return CONTENT_WIDGET_TYPES.includes(type);
}

/**
 * Agregaciones soportadas para widgets de dashboard. Mismo set que
 * `RecordAggregator.php` (footer aggregations) — el backend ya las
 * sabía calcular per-tipo de campo, ahora también las exponemos en
 * widgets:
 *
 *  - `count`         → COUNT(*) si field_id=0; COUNT(col) si field_id>0
 *  - `count_unique`  → COUNT(DISTINCT col) — valores distintos
 *  - `count_empty`   → registros con la columna vacía / null
 *  - `sum`, `avg`    → solo numeric/currency
 *  - `min`, `max`    → numeric o date/datetime (más antiguo / más reciente)
 *  - `count_true`    → solo checkbox
 *  - `count_false`   → solo checkbox
 *
 * El picker filtra qué métricas mostrar según el tipo del campo
 * elegido (ver `metricsForFieldType` en WidgetFormDialog).
 */
export type KpiMetric =
    | 'count'
    | 'count_unique'
    | 'count_empty'
    | 'sum'
    | 'avg'
    | 'min'
    | 'max'
    | 'count_true'
    | 'count_false'
    | 'avg_days_in_status';

export interface WidgetLayout {
    x: number;
    y: number;
    w: number;
    h: number;
    /**
     * v0.1.286 — alto PROPIO en el celular (apilado a una columna). Antes el
     * resize del celular persistía `h` y cambiaba el tablero de escritorio.
     */
    hm?: number;
}

/**
 * Tamaño inicial por tipo de widget (0.57.42). Antes TODOS los
 * widgets nacían con 4×3 — un KPI quedaba con la mitad del card en
 * blanco y una tabla quedaba apretada. Unidades del grid: 12 cols,
 * rowHeight 64px.
 *
 * El `y: 9999` manda el widget nuevo AL FINAL del dashboard
 * (compactType vertical lo sube hasta tocar la última fila) en vez
 * de insertarlo arriba a la izquierda desplazando a los demás.
 */
export function defaultLayoutForType(type: WidgetType): WidgetLayout {
    switch (type) {
        case 'kpi':
        case 'stat_delta':
            return { x: 0, y: 9999, w: 3, h: 2 };
        case 'gauge':
            return { x: 0, y: 9999, w: 3, h: 3 };
        case 'chart_pie':
        case 'chart_bar':
        case 'funnel':
            return { x: 0, y: 9999, w: 4, h: 4 };
        case 'chart_line':
        case 'chart_area':
            return { x: 0, y: 9999, w: 6, h: 4 };
        case 'table':
            return { x: 0, y: 9999, w: 6, h: 5 };
        case 'pivot':
        case 'forecast':
            return { x: 0, y: 9999, w: 8, h: 5 };
        case 'heading':
            return { x: 0, y: 9999, w: 12, h: 1 };
        case 'text':
            return { x: 0, y: 9999, w: 6, h: 2 };
        case 'image':
            return { x: 0, y: 9999, w: 4, h: 3 };
        case 'divider':
            return { x: 0, y: 9999, w: 12, h: 1 };
        case 'spacer':
            return { x: 0, y: 9999, w: 12, h: 1 };
        default:
            return { x: 0, y: 9999, w: 4, h: 3 };
    }
}

/** Tamaño mínimo por tipo — un KPI puede ser 2×2, un chart no baja de 3×3. */
export function minLayoutForType(type: WidgetType): { minW: number; minH: number } {
    switch (type) {
        case 'kpi':
        case 'stat_delta':
        case 'gauge':
            return { minW: 2, minH: 2 };
        case 'table':
        case 'pivot':
        case 'forecast':
            return { minW: 3, minH: 3 };
        case 'heading':
        case 'text':
        case 'divider':
        case 'spacer':
            return { minW: 2, minH: 1 };
        case 'image':
            return { minW: 2, minH: 2 };
        default:
            return { minW: 3, minH: 3 };
    }
}

/**
 * Granularidad temporal para charts con eje de fecha. Cuando se setea
 * sobre `chart_bar`/`chart_pie` con un `group_by_field_id` de tipo
 * date/datetime, o sobre `chart_line`/`chart_area` (que siempre usan
 * date_field_id), define el `DATE_FORMAT` que usa el backend para
 * agrupar.
 */
export type ChartTimeBucket = 'day' | 'week' | 'month' | 'quarter' | 'year';

/**
 * Período del widget — atajo dedicado para limitar los datos a un
 * rango relativo (este mes, últimos 7 días, este año…) sin pasar
 * por el panel de filtros. El backend (`WidgetEvaluator`) lo
 * inyecta como una condición `between_relative` adicional en el
 * filter tree cada vez que se evalúa el widget. UX equivalente
 * al "Período" del eje X de los charts de ClickUp.
 *
 * Si está ausente o `null`, el widget no aplica restricción
 * temporal (consume el filter_tree tal cual).
 */
export interface WidgetPeriod {
    /** ID del campo date/datetime contra el que se aplica el rango. */
    field_id: number;
    /**
     * Slug del preset relativo (`this_month`, `last_7_days`, …, ver
     * `app/admin/records/dateRangePresets.ts`) o `custom` (rango fijo).
     */
    preset: string;
    /** v0.1.105 — extremos del rango fijo cuando preset === 'custom'. */
    from?: string;
    to?: string;
}

export interface WidgetSpec {
    id: string;
    type: WidgetType;
    list_id: number;
    title: string;
    config: {
        metric?: KpiMetric;
        metric_field_id?: number;
        group_by_field_id?: number;
        date_field_id?: number;
        /** Atajo de período relativo, ver `WidgetPeriod`. */
        period?: WidgetPeriod | null;
        /** Granularidad temporal para charts con eje de fecha. Default: month. */
        time_bucket?: ChartTimeBucket;
        /** Mostrar línea de promedio horizontal (bar/line/area). */
        show_average_line?: boolean;
        /** Mostrar valor numérico encima de cada barra / punto / sector. */
        show_data_labels?: boolean;
        /** Mostrar leyenda de series (pie / charts con multi-serie). */
        show_legend?: boolean;
        /**
         * Filtros opcionales aplicados al widget. Forma legacy plana
         * `{ field_<id>: { op: value } }` — sólo soporta AND. Si el
         * widget se guardó con OR/nesting, mira `filter_tree` en su
         * lugar (ambos pueden coexistir, pero `filter_tree` tiene
         * prioridad en el backend).
         */
        filters?: Record<string, Record<string, unknown>>;
        /**
         * Árbol completo de filtros (ClickUp-style). El backend
         * (`WidgetEvaluator`) lo pasa por
         * `QueryBuilder::compileTreeWhereForList` y lo respeta en
         * todas las queries que ejecuta el widget.
         */
        filter_tree?: unknown;
        [key: string]: unknown;
    };
    layout: WidgetLayout;
}

/**
 * Visibilidad por dashboard (espejo de `dashboardVisibilitySchema` en
 * `@imagina-base/shared`):
 *  - `workspace` (default): lo ve todo miembro interno.
 *  - `private`: sólo el creador (el admin siempre ve todo).
 *  - `roles`: sólo los roles en `allowed_roles` (+ creador y admin).
 * El backend SIEMPRE filtra en list/get — la UI no filtra client-side.
 */
export type DashboardVisibility = 'workspace' | 'private' | 'roles';

export interface DashboardEntity {
    id: number;
    user_id: number | null;
    name: string;
    description: string | null;
    widgets: WidgetSpec[];
    /** v0.1.98 — ajustes del dashboard (`page`: fondo/ancho/tipografía). */
    settings: Record<string, unknown>;
    is_default: boolean;
    position: number;
    visibility: DashboardVisibility;
    allowed_roles: string[];
    created_by: number;
    created_at: string;
    updated_at: string;
}

export interface CreateDashboardInput {
    name: string;
    description?: string | null;
    widgets?: WidgetSpec[];
    settings?: Record<string, unknown>;
    is_default?: boolean;
    position?: number;
    visibility?: DashboardVisibility;
    allowed_roles?: string[];
}

export interface UpdateDashboardInput {
    name?: string;
    description?: string | null;
    widgets?: WidgetSpec[];
    settings?: Record<string, unknown>;
    is_default?: boolean;
    position?: number;
    visibility?: DashboardVisibility;
    allowed_roles?: string[];
}

/**
 * v0.1.286 — Filtros a nivel tablero (espejo de `dashboardFilterDefSchema` /
 * `dashboardFilterValueSchema` en shared): el tablero declara en
 * `settings.filters` qué campos se filtran; el valor lo elige quien mira.
 */
export interface DashboardFilterDef {
    list_id: number;
    field_id: number;
}
export interface DashboardFilterValue {
    field_id: number;
    value: string | number | boolean | string[];
}

/** Clave del grupo "Otros" (espejo de `AGGREGATE_OTHERS_KEY`). */
export const OTHERS_GROUP_KEY = '__others__';

/** v0.1.292 — Un segmento de un grupo desglosado: la serie y su valor. */
export interface WidgetSegment {
    series: string;
    value: number | string;
}

/** v0.1.292 — Una serie de un desglose: su clave y su total sobre todos los registros. */
export interface WidgetSeries {
    key: string;
    value: number | string;
    /** Sólo la serie "Otros": cuántas junta. */
    others?: number;
}

/** v0.1.292 — Datos de una tabla dinámica (claves crudas; "(sin valor)" y "Otros" incluidos). */
export interface PivotData {
    rows: Array<{ key: string; value: number | string | null; others?: number }>;
    cols: Array<{ key: string; value: number | string | null; others?: number }>;
    cells: Array<{ row: string; col: string; value: number | string | null }>;
    total: number | string | null;
    /** Cruces que existen pero no viajaron (tope). */
    hidden_cells?: number;
}

/**
 * v0.1.462 — «Comparar con…»: lo que devolvió el servidor para el período
 * con el que se compara (o por qué no se pudo). Las claves de valores
 * dependen del widget: `value` (KPI), `values` (categorías), `points`
 * (serie de tiempo, alineada por posición), `totals` (tabla y pronóstico),
 * `rows` + `total` (tabla dinámica).
 */
export interface WidgetCompare {
    unavailable?: string;
    mode?: 'previous' | 'last_year' | 'custom';
    label?: string;
    short?: string;
    detail?: string;
    invert?: boolean;
    current?: { from: string; to: string };
    previous?: { from: string; to: string };
    value?: number | string | null;
    values?: Array<{ label: string; value: number | string | null }>;
    points?: Array<{ label: string | null; prev_label: string | null; value: number | null; previous: number | null }>;
    totals?: unknown;
    rows?: Array<{ key: string; value: number | string | null }>;
    total?: number | string | null;
}

/** v0.1.462 — Datos del pronóstico (J3). */
export interface ForecastTotalsData {
    won: number;
    weighted: number;
    open: number;
    lost: number;
    forecast: number;
    unassigned: number;
}
export interface ForecastData {
    buckets: Array<ForecastTotalsData & { key: string }>;
    totals: ForecastTotalsData;
    stages: Array<{ key: string; label: string; probability: number; amount: number }>;
    /** null = sin campo de fecha de cierre (un solo total). */
    bucket: ChartTimeBucket | null;
}

export type WidgetData =
    | { forecast: ForecastData; compare?: WidgetCompare }
    | { value: number | string; metric: KpiMetric; spark?: number[] }
    | {
          data: Array<{ label: string; value: number | string; others?: number; segments?: WidgetSegment[] }>;
          /** v0.1.292 — con «Desglosar por»: las series (en orden) y su total. */
          series?: WidgetSeries[];
          hidden_pairs?: number;
      }
    | { pivot: PivotData }
    | {
          /** stat_delta — value/previous pueden ser string para min/max de fecha */
          value: number | string;
          previous: number | string;
          delta_pct: number | null;
          period_days: number;
          metric: KpiMetric;
      }
    | {
          /** table */
          columns: Array<{ label: string; slug: string; type: string }>;
          rows: Array<{ id: number; fields: Record<string, unknown> }>;
      };
