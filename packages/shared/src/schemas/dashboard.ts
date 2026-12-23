import { z } from 'zod';
import { aggregateMetricSchema } from './aggregate';
import { idSchema, isoDateTimeSchema } from './common';
import { DESIGN_FONTS, type DesignFont } from './design-style';

/**
 * Dashboards + widgets (CONTRACT.md §5). Los widgets se evalúan con el motor de
 * agregados. El `config` es permisivo (la UI del fork guarda varias opciones de
 * render); el backend usa las claves que necesita (metric, *_field_id, period,
 * filter_tree) y respeta el resto tal cual.
 */
export const widgetTypeSchema = z.enum([
    'kpi',
    'chart_bar',
    'chart_pie',
    'chart_line',
    'chart_area',
    'stat_delta',
    'table',
    'funnel',
    // v0.1.99 — medidor semicircular (progreso vs meta). Se evalúa igual
    // que un KPI (la meta vive en config y la aplica el front).
    'gauge',
    // v0.1.292 — tabla dinámica: filas = un campo, columnas = otro, la
    // métrica en cada cruce, con totales por fila, por columna y general.
    'pivot',
    // v0.1.462 — pronóstico de ventas: monto × probabilidad de la etapa, por
    // período de la fecha de cierre (embudo ponderado, idea J3).
    'forecast',
    // v0.1.486 (ADR-S117, fase 3) — «Lo más importante»: conclusiones
    // automáticas (el mejor período, quién lidera, qué cayó) sobre una tendencia
    // y un ranking comparados; y el mapa de calor día de la semana × hora.
    'insights',
    'heatmap',
    // v0.1.98 — bloques de CONTENIDO (no evalúan datos; el backend devuelve
    // {} y el front los renderiza desde su config): título, texto, imagen,
    // separador y espaciador. Convierten al dashboard en una página armable.
    'heading',
    'text',
    'image',
    'divider',
    'spacer',
]);
export type WidgetType = z.infer<typeof widgetTypeSchema>;

/**
 * v0.1.292 — Gráficos que aceptan "Desglosar por" un segundo campo
 * (`sub_group_by_field_id`): series apiladas o lado a lado.
 */
export const BREAKDOWN_WIDGET_TYPES: readonly WidgetType[] = ['chart_bar', 'chart_area', 'chart_line'];

/** Cómo se dibujan las series de un desglose: una encima de otra o lado a lado (superpuestas en área/línea). */
export const STACK_MODES = ['stacked', 'grouped'] as const;
export type StackMode = (typeof STACK_MODES)[number];

/** v0.1.292 — Orientación de las barras: horizontales (filas) o verticales (columnas). */
export const BAR_ORIENTATIONS = ['horizontal', 'vertical'] as const;
export type BarOrientation = (typeof BAR_ORIENTATIONS)[number];

/**
 * Métricas que se pueden APILAR (y llevar al 100 %): las que suman. Un
 * promedio, un mínimo o un máximo apilados no significan nada — ésos sólo
 * se dibujan lado a lado.
 */
export const STACKABLE_METRICS: readonly string[] = ['count', 'count_empty', 'count_true', 'count_false', 'sum'];

/** Series de un desglose (sin elegir): las 8 mayores y el resto en "Otros". */
export const DEFAULT_SERIES_TOP_N = 8;
/** Tabla dinámica (sin elegir): 20 filas y 12 columnas; el resto en "Otros". */
export const DEFAULT_PIVOT_ROWS = 20;
export const DEFAULT_PIVOT_COLS = 12;

/** Tipos de widget que NO consumen datos (list_id 0, sin evaluación). */
export const CONTENT_WIDGET_TYPES: readonly WidgetType[] = [
    'heading',
    'text',
    'image',
    'divider',
    'spacer',
];

export const widgetLayoutSchema = z.object({
    x: z.number(),
    y: z.number(),
    w: z.number(),
    h: z.number(),
    /**
     * v0.1.286 — alto PROPIO en el celular (apilado a una columna). Sin él,
     * redimensionar en el teléfono cambiaba el `h` del escritorio.
     */
    hm: z.number().int().positive().max(100).optional(),
});

/**
 * Tope de widgets de un tablero. Cada widget es al menos una consulta por
 * cada vez que alguien abre el tablero (también el enlace público, sin
 * sesión): sin tope, un tablero podía ocupar todas las conexiones a la base.
 * Un tablero anterior con más sigue cargando y se puede editar, pero no
 * crecer (`DASHBOARD_MAX_WIDGETS_LEGACY` es sólo el techo de ese caso).
 */
export const DASHBOARD_MAX_WIDGETS = 60;
export const DASHBOARD_MAX_WIDGETS_LEGACY = 500;

export const widgetSpecSchema = z.object({
    id: z.string().min(1).max(100),
    type: widgetTypeSchema,
    /** 0 = widget de contenido (sin lista). */
    list_id: z.number().int().nonnegative(),
    title: z.string().max(500).default(''),
    config: z.record(z.string(), z.unknown()).prefault({}),
    layout: widgetLayoutSchema,
});
export type WidgetSpec = z.infer<typeof widgetSpecSchema>;

/**
 * Visibilidad por dashboard:
 *  - `workspace` (default): lo ve todo miembro interno (comportamiento previo).
 *  - `private`: sólo el creador (y el admin, que siempre ve todo).
 *  - `roles`: sólo los roles en `allowed_roles` (+ creador y admin).
 * El backend SIEMPRE filtra en list/get/widgets; la UI sólo pinta el selector.
 */
export const dashboardVisibilitySchema = z.enum(['workspace', 'private', 'roles']);
export type DashboardVisibility = z.infer<typeof dashboardVisibilitySchema>;

/**
 * Ajustes del dashboard (v0.1.98). `page` es el mismo shape declarativo que
 * los ajustes de página del portal ({bg, max_width, font}) — lo lee
 * `readPageSettings` en el front. Permisivo para claves futuras.
 */
export const dashboardSettingsSchema = z.record(z.string(), z.unknown());

/**
 * v0.1.484 (ADR-S117) — El ESTILO del tablero completo (`settings.style`):
 * `estandar` (el de siempre), `estudio` (claro, cifras grandes y comparación
 * punteada), `nocturno` (oscuro con brillo) e `informe` (una hoja: títulos con
 * serifa, una serie resaltada y el resto en gris). No toca datos ni permisos.
 */
export const DASHBOARD_STYLES = ['estandar', 'estudio', 'nocturno', 'informe'] as const;
export type DashboardStyle = (typeof DASHBOARD_STYLES)[number];

/** El estilo guardado en los ajustes; uno desconocido (o ninguno) es `estandar`. */
export function dashboardStyleOf(settings: unknown): DashboardStyle {
    const raw = settings !== null && typeof settings === 'object' ? (settings as { style?: unknown }).style : undefined;
    return typeof raw === 'string' && (DASHBOARD_STYLES as readonly string[]).includes(raw) ? (raw as DashboardStyle) : 'estandar';
}

/**
 * v0.1.488 (ADR-S117) — Ajustes finos sobre el estilo: el color de los
 * gráficos (`style_accent`) y la letra de los títulos (`style_title_font`).
 * El fondo y la letra del texto son los de «Página» (`page.bg`, `page.font`):
 * un solo valor, se cambie desde donde se cambie.
 */
export interface DashboardStyleOptions {
    accent: string | null;
    titleFont: DesignFont | null;
}

export function dashboardStyleOptionsOf(settings: unknown): DashboardStyleOptions {
    const s = settings !== null && typeof settings === 'object' ? (settings as Record<string, unknown>) : {};
    const accent = typeof s.style_accent === 'string' && /^#[0-9a-f]{6}$/i.test(s.style_accent) ? s.style_accent.toLowerCase() : null;
    const tf = s.style_title_font;
    const titleFont = typeof tf === 'string' && (DESIGN_FONTS as readonly string[]).includes(tf) ? (tf as DesignFont) : null;
    return { accent, titleFont };
}

/**
 * v0.1.492 (ADR-S118) — El período y la comparación POR DEFECTO de un tablero
 * (`settings.default_period` / `default_compare`): los trae un informe
 * convertido en tablero. Mandan cuando quien mira no eligió otros (en su
 * navegador, o en el pedido del PDF, del enlace público o del envío).
 */
export function dashboardDefaultScope(settings: unknown): { period: string; compare: string } {
    const s = settings !== null && typeof settings === 'object' ? (settings as Record<string, unknown>) : {};
    const str = (v: unknown): string => (typeof v === 'string' && v.length <= 64 ? v : '');
    return { period: str(s.default_period), compare: str(s.default_compare) };
}

/**
 * v0.1.493 — El pedido con el período y la comparación del tablero donde no
 * traiga los suyos: lo que se calcula Y lo que dice el PDF («Del 1 al 30 de
 * noviembre») salen de lo mismo.
 */
export function withDashboardDefaults<T extends { period_preset?: string; compare?: string }>(body: T, settings: unknown): T {
    const def = dashboardDefaultScope(settings);
    return {
        ...body,
        ...(body.period_preset === undefined && def.period !== '' ? { period_preset: def.period } : {}),
        ...(body.compare === undefined && def.compare !== '' ? { compare: def.compare } : {}),
    };
}

/** La letra del texto de «Página» (`page.font`) como fuente del PDF. */
export function pageFontAsDesignFont(raw: unknown): DesignFont | null {
    if (raw === 'sans') return 'inter';
    if (raw === 'serif') return 'serif';
    if (raw === 'rounded') return 'nunito';
    if (raw === 'mono') return 'mono';
    return null;
}

export const dashboardSchema = z.object({
    id: idSchema,
    user_id: idSchema.nullable(),
    name: z.string(),
    description: z.string().nullable(),
    widgets: z.array(widgetSpecSchema),
    settings: dashboardSettingsSchema.prefault({}),
    is_default: z.boolean(),
    position: z.number().int(),
    visibility: dashboardVisibilitySchema.prefault('workspace'),
    allowed_roles: z.array(z.string()).default([]),
    created_by: idSchema,
    created_at: isoDateTimeSchema,
    updated_at: isoDateTimeSchema,
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export const createDashboardSchema = z.object({
    name: z.string().trim().min(1).max(190),
    description: z.string().max(2000).nullable().optional(),
    widgets: z.array(widgetSpecSchema).max(DASHBOARD_MAX_WIDGETS, `Un tablero admite hasta ${DASHBOARD_MAX_WIDGETS} widgets.`).default([]),
    settings: dashboardSettingsSchema.optional(),
    is_default: z.boolean().optional(),
    position: z.number().int().nonnegative().optional(),
    visibility: dashboardVisibilitySchema.optional(),
    allowed_roles: z.array(z.string()).max(10).optional(),
});
export type CreateDashboardInput = z.infer<typeof createDashboardSchema>;

export const updateDashboardSchema = createDashboardSchema.partial().extend({
    // El tope real al editar lo pone el servidor: el mayor entre el tope y
    // lo que el tablero YA tenía (no puede crecer por encima del tope).
    widgets: z.array(widgetSpecSchema).max(DASHBOARD_MAX_WIDGETS_LEGACY).optional(),
    /**
     * v0.1.525 — la versión (`updated_at`) sobre la que se hizo el cambio: si
     * otra persona guardó mientras tanto, 409 `stale_version` en vez de pisar
     * sus widgets. Sin ella (asistente, API) se guarda como siempre.
     */
    expected_updated_at: isoDateTimeSchema.optional(),
});
export type UpdateDashboardInput = z.infer<typeof updateDashboardSchema>;

/** v0.1.286 — Reordenar los tableros del menú (posición = índice). */
export const reorderDashboardsSchema = z.object({
    ids: z.array(idSchema).min(1).max(500),
});
export type ReorderDashboardsInput = z.infer<typeof reorderDashboardsSchema>;

/**
 * v0.1.286 — Filtros a nivel TABLERO (Responsable, Estado, "Yo"…). El tablero
 * declara en `settings.filters` qué campos se pueden filtrar
 * (`dashboardFilterDefSchema`); quien mira elige un valor y viaja en el body
 * del bundle (como el período global). Cada valor se aplica a TODOS los
 * widgets cuya lista tiene ese campo — los ids de campo son únicos, así que el
 * campo ya dice a qué lista pertenece.
 */
export const dashboardFilterDefSchema = z.object({
    list_id: idSchema,
    field_id: idSchema,
});
export type DashboardFilterDef = z.infer<typeof dashboardFilterDefSchema>;

/** Valor especial de un filtro por persona: quien está mirando. */
export const DASHBOARD_FILTER_ME = 'me';

export const dashboardFilterValueSchema = z.object({
    field_id: idSchema,
    /** Valor de la opción, id de persona (o `"me"`), true/false o texto. */
    value: z.union([z.string().max(500), z.number(), z.boolean(), z.array(z.string().max(500)).max(50)]),
});
export type DashboardFilterValue = z.infer<typeof dashboardFilterValueSchema>;

/** Body del bundle de un tablero (POST /dashboards/:id/widgets/data). */
export const dashboardBundleRequestSchema = z.object({
    period_preset: z.string().max(64).optional(),
    filters: z.array(dashboardFilterValueSchema).max(10).optional(),
    /**
     * v0.1.462 — comparación GLOBAL del tablero: `''` = lo de cada widget,
     * `none`, `previous`, `last_year` o `custom:YYYY-MM-DD:YYYY-MM-DD`.
     */
    compare: z.string().max(64).optional(),
});
export type DashboardBundleRequest = z.infer<typeof dashboardBundleRequestSchema>;

/**
 * v0.1.480 (ADR-S116) — «Descargar PDF» de un tablero (`GET
 * /dashboards/:id/pdf`): el período y la comparación que se ven en pantalla,
 * y los filtros del tablero como JSON (los mismos `{field_id, value}` del
 * bundle). Un JSON roto o de otra forma se ignora (sin filtros).
 */
export const dashboardPdfRequestSchema = z.object({
    period: z.string().max(64).optional(),
    compare: z.string().max(64).optional(),
    filters: z.string().max(4000).optional(),
});
export type DashboardPdfRequest = z.infer<typeof dashboardPdfRequestSchema>;

/** v0.1.480 — La consulta del PDF → el pedido del bundle (filtros validados con su schema). */
export function dashboardPdfBundle(q: DashboardPdfRequest): DashboardBundleRequest {
    let filters: DashboardBundleRequest['filters'];
    if (q.filters) {
        try {
            const parsed = z.array(dashboardFilterValueSchema).max(10).safeParse(JSON.parse(q.filters));
            if (parsed.success && parsed.data.length > 0) filters = parsed.data;
        } catch {
            // JSON roto: sin filtros.
        }
    }
    return {
        ...(q.period ? { period_preset: q.period } : {}),
        ...(q.compare ? { compare: q.compare } : {}),
        ...(filters ? { filters } : {}),
    };
}

/** v0.1.286 — Vista previa de un widget SIN guardar (el diálogo de edición). */
export const widgetPreviewRequestSchema = dashboardBundleRequestSchema.extend({
    widget: widgetSpecSchema,
});
export type WidgetPreviewRequest = z.infer<typeof widgetPreviewRequestSchema>;

/** Métrica de widget = mismas del footer de agregados. */
export const widgetMetricSchema = aggregateMetricSchema;
