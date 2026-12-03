import {
    BLUEPRINT_VERSION,
    type BlueprintWidget,
    type DashboardTemplate,
    type FieldType,
    type TemplateCategory,
    type TemplateRoleField,
} from '@imagina-base/shared';

/**
 * Plantillas de dashboard del SISTEMA (v0.1.167). Cada una habla de ROLES
 * de campo ("el estado", "el monto", "la fecha") sobre UNA lista (`main`):
 * al aplicarla se elige la lista y qué campo cumple cada rol, y los widgets
 * quedan apuntando a ids reales. Un rol opcional que no se mapee deja fuera
 * sólo los widgets que lo usan.
 *
 * Grilla de 12 columnas × filas de 64px (la del DashboardGrid).
 */
export interface SystemDashboardTemplate {
    key: string;
    name: string;
    description: string;
    category: TemplateCategory;
    /** Icono + color del catálogo de listas (v0.1.168). */
    icon: string;
    color: string;
    template: DashboardTemplate;
}

const role = (key: string, label: string, types: FieldType[], required = true): TemplateRoleField => ({
    key,
    label,
    types,
    required,
});
const ref = (key: string) => ({ $field: key });
/**
 * v0.1.286 — "De hoy en adelante" sobre un rol de fecha: las tablas de
 * próximos vencimientos/cierres listaban primero lo más VIEJO ya vencido.
 */
const fromToday = (key: string) => ({ field_id: ref(key), preset: 'from_today' });
const MAIN = { $list: 'main' };

const w = (
    type: string,
    title: string,
    config: Record<string, unknown>,
    x: number,
    y: number,
    width: number,
    h: number,
): BlueprintWidget => ({ type, list: MAIN, title, config, layout: { x, y, w: width, h } });

const kpi = (title: string, config: Record<string, unknown>, x: number, y: number, width = 3) =>
    w('kpi', title, { metric: 'count', ...config }, x, y, width, 2);

/**
 * v0.1.481 (ADR-S116, fase 4) — Un título de SECCIÓN a lo ancho (bloque de
 * contenido, sin lista): las plantillas se arman en partes, como un informe,
 * con una descripción en cada widget para quien lo lee.
 */
const section = (title: string, subtitle: string, y: number): BlueprintWidget => ({
    type: 'heading',
    list: 0,
    title,
    config: { subtitle },
    layout: { x: 0, y, w: 12, h: 1 },
});

const dash = (
    key: string,
    name: string,
    description: string,
    category: TemplateCategory,
    icon: string,
    color: string,
    fields: TemplateRoleField[],
    widgets: BlueprintWidget[],
    /** v0.1.487 (ADR-S117) — p. ej. `{ style: 'informe' }`: la plantilla nace con su estilo. */
    settings: Record<string, unknown> = {},
): SystemDashboardTemplate => ({
    key,
    name,
    description,
    category,
    icon,
    color,
    template: {
        version: BLUEPRINT_VERSION,
        lists: [{ key: 'main', label: 'Lista', fields }],
        widgets,
        settings,
    },
});

const ESTADO = role('estado', 'Estado', ['select', 'multi_select']);
const RESPONSABLE = role('responsable', 'Responsable', ['user'], false);
const FECHA = role('fecha', 'Fecha', ['date', 'datetime']);
// v0.1.171 — un `rollup` numérico (saldo, total facturado) también sirve de
// métrica: el motor de agregación lo suma por su subconsulta.
const MONTO = role('monto', 'Monto', ['currency', 'number', 'rollup']);

export const SYSTEM_DASHBOARD_TEMPLATES: readonly SystemDashboardTemplate[] = [
    dash(
        'resumen-por-estado',
        'Resumen por estado',
        'Cuántos registros hay, cómo se reparten por estado y por responsable, y cómo evolucionan en el tiempo.',
        'operaciones',
        'pie_chart',
        '#0ea5e9',
        [ESTADO, RESPONSABLE, role('fecha', 'Fecha (para la tendencia)', ['date', 'datetime'], false)],
        [
            section('Resumen', 'Cuántos hay y cómo crecen', 0),
            kpi('Total de registros', { icon: 'list', description: 'Todos los de la lista' }, 0, 1),
            kpi('Estados distintos', { metric: 'count_unique', metric_field_id: ref('estado'), icon: 'layers', description: 'Estados en uso' }, 3, 1),
            w('stat_delta', 'Nuevos vs. período anterior', { metric: 'count', date_field_id: ref('fecha'), period_days: 30, description: 'Últimos 30 días contra los 30 de antes' }, 6, 1, 6, 2),
            section('Cómo se reparten', 'Por estado y por persona', 3),
            w('chart_pie', 'Por estado', { metric: 'count', group_by_field_id: ref('estado'), center_label: 'Total', description: 'Registros en cada estado' }, 0, 4, 6, 4),
            w('chart_bar', 'Por responsable', { metric: 'count', group_by_field_id: ref('responsable'), hide_zero_groups: true, description: 'Registros de cada persona' }, 6, 4, 6, 4),
            section('En el tiempo', 'Altas por mes y los más recientes', 8),
            w('chart_line', 'Altas por mes', { metric: 'count', date_field_id: ref('fecha'), time_bucket: 'month', description: 'Registros nuevos cada mes' }, 0, 9, 12, 4),
            w('table', 'Últimos registros', { limit: 8, description: 'Los más recientes' }, 0, 13, 12, 5),
        ],
    ),
    dash(
        'embudo-de-ventas',
        'Embudo de ventas',
        'Pipeline por etapa con monto total, ticket promedio, embudo, cierres del mes y el pronóstico ponderado del trimestre. Para una lista de oportunidades.',
        'ventas',
        'target',
        '#a855f7',
        [role('etapa', 'Etapa', ['select']), MONTO, role('cierre', 'Fecha de cierre', ['date', 'datetime'], false), RESPONSABLE],
        [
            section('Resumen', 'Lo importante del pipeline de un vistazo', 0),
            kpi('Oportunidades', { icon: 'target', description: 'Todas las del pipeline' }, 0, 1),
            kpi('Monto en pipeline', { metric: 'sum', metric_field_id: ref('monto'), prefix: '$', icon: 'wallet', description: 'Valor de todas las oportunidades' }, 3, 1),
            kpi('Ticket promedio', { metric: 'avg', metric_field_id: ref('monto'), prefix: '$', icon: 'pie_chart', description: 'Valor promedio de una oportunidad' }, 6, 1),
            w('stat_delta', 'Cierres (30 días)', { metric: 'count', date_field_id: ref('cierre'), period_days: 30, description: 'Con cierre en los últimos 30 días' }, 9, 1, 3, 2),
            section('Embudo y monto', 'Dónde está cada oportunidad hoy', 3),
            w('funnel', 'Oportunidades por etapa', { metric: 'count', group_by_field_id: ref('etapa'), description: 'Cuántas hay en cada etapa' }, 0, 4, 6, 4),
            w('chart_bar', 'Monto por etapa', { metric: 'sum', metric_field_id: ref('monto'), group_by_field_id: ref('etapa'), description: 'Suma del valor de cada etapa' }, 6, 4, 6, 4),
            section('Equipo y tendencia', 'Quién las lleva y cómo vienen los cierres', 8),
            w('chart_bar', 'Monto por responsable', { metric: 'sum', metric_field_id: ref('monto'), group_by_field_id: ref('responsable'), hide_zero_groups: true, description: 'Valor de las oportunidades de cada persona' }, 0, 9, 5, 4),
            w('chart_line', 'Cierres por mes', { metric: 'sum', metric_field_id: ref('monto'), date_field_id: ref('cierre'), time_bucket: 'month', description: 'Monto con cierre en cada mes' }, 5, 9, 7, 4),
            // v0.1.462 — pronóstico ponderado del trimestre (monto × probabilidad de la
            // etapa), comparado con el trimestre anterior.
            w('forecast', 'Pronóstico del trimestre', {
                metric: 'sum',
                metric_field_id: ref('monto'),
                stage_field_id: ref('etapa'),
                date_field_id: ref('cierre'),
                time_bucket: 'month',
                period: { field_id: ref('cierre'), preset: 'this_quarter' },
                compare: { mode: 'previous', to_date: false },
                description: 'Monto × probabilidad de cada etapa',
            }, 0, 13, 12, 5),
            w('table', 'Próximos cierres', { limit: 8, sort_field_id: ref('cierre'), sort_dir: 'asc', period: fromToday('cierre'), description: 'Las que cierran primero' }, 0, 18, 12, 5),
        ],
    ),
    dash(
        'cartera-y-cobros',
        'Cartera y cobros',
        'Cuánto hay facturado, cómo se reparte por estado de pago y qué vence cuándo. Para una lista de facturas o cuotas.',
        'finanzas',
        'receipt',
        '#22c55e',
        [ESTADO, MONTO, role('vencimiento', 'Fecha de vencimiento', ['date', 'datetime'])],
        [
            section('Resumen', 'Cuánto se facturó', 0),
            kpi('Documentos', { icon: 'receipt', description: 'Facturas o cuotas' }, 0, 1),
            kpi('Monto total', { metric: 'sum', metric_field_id: ref('monto'), prefix: '$', icon: 'wallet', description: 'Suma de todos los documentos' }, 3, 1),
            kpi('Monto promedio', { metric: 'avg', metric_field_id: ref('monto'), prefix: '$', description: 'Valor promedio de un documento' }, 6, 1),
            w('stat_delta', 'Facturado (30 días)', { metric: 'sum', metric_field_id: ref('monto'), date_field_id: ref('vencimiento'), period_days: 30, description: 'Con vencimiento en los últimos 30 días' }, 9, 1, 3, 2),
            section('Cobros', 'Cómo está la cartera y qué vence cuándo', 3),
            w('chart_pie', 'Por estado de pago', { metric: 'sum', metric_field_id: ref('monto'), group_by_field_id: ref('estado'), center_label: 'Total', description: 'Monto según si está pagado, pendiente o vencido' }, 0, 4, 6, 4),
            w('chart_bar', 'Vencimientos por mes', { metric: 'sum', metric_field_id: ref('monto'), date_field_id: ref('vencimiento'), time_bucket: 'month', bar_orientation: 'vertical', description: 'Monto que vence cada mes' }, 6, 4, 6, 4),
            w('table', 'Próximos vencimientos', { limit: 10, sort_field_id: ref('vencimiento'), sort_dir: 'asc', period: fromToday('vencimiento'), description: 'Los que vencen primero' }, 0, 8, 12, 5),
        ],
    ),
    dash(
        'carga-de-trabajo',
        'Carga de trabajo',
        'Qué tiene cada persona entre manos, por estado y prioridad, y lo que vence pronto. Para tareas, tickets o pedidos.',
        'proyectos',
        'users',
        '#eab308',
        [role('responsable', 'Responsable', ['user']), ESTADO, role('prioridad', 'Prioridad', ['select'], false), role('fecha', 'Fecha límite', ['date', 'datetime'], false)],
        [
            section('Resumen', 'Cuánto trabajo hay y quién lo tiene', 0),
            kpi('Pendientes en total', { icon: 'clipboard', description: 'Todo lo que hay por hacer' }, 0, 1, 4),
            kpi('Personas con trabajo', { metric: 'count_unique', metric_field_id: ref('responsable'), icon: 'users', description: 'Con algo asignado' }, 4, 1, 4),
            kpi('Sin responsable', { metric: 'count_empty', metric_field_id: ref('responsable'), icon: 'flag', description: 'Falta asignarlos' }, 8, 1, 4),
            section('Reparto', 'Por persona, estado y prioridad', 3),
            w('chart_bar', 'Por responsable', { metric: 'count', group_by_field_id: ref('responsable'), hide_zero_groups: true, description: 'Pendientes de cada persona' }, 0, 4, 6, 4),
            w('chart_pie', 'Por estado', { metric: 'count', group_by_field_id: ref('estado'), pie_style: 'bar', description: 'En qué estado están' }, 6, 4, 6, 2),
            w('chart_pie', 'Por prioridad', { metric: 'count', group_by_field_id: ref('prioridad'), pie_style: 'bar', description: 'Qué tan urgentes son' }, 6, 6, 6, 2),
            w('table', 'Vence pronto', { limit: 8, sort_field_id: ref('fecha'), sort_dir: 'asc', period: fromToday('fecha'), description: 'Lo que vence primero' }, 0, 8, 12, 5),
        ],
    ),
    dash(
        'actividad-en-el-tiempo',
        'Actividad en el tiempo',
        'Cuántos registros entran por día, semana y mes, y cómo se compara con el período anterior.',
        'otros',
        'clock',
        '#64748b',
        [FECHA],
        [
            section('Resumen', 'Cuántos entran y cómo cambia', 0),
            kpi('Total', { icon: 'database', description: 'Todos los registros' }, 0, 1, 4),
            w('stat_delta', 'Últimos 7 días', { metric: 'count', date_field_id: ref('fecha'), period_days: 7, description: 'Contra los 7 días de antes' }, 4, 1, 4, 2),
            w('stat_delta', 'Últimos 30 días', { metric: 'count', date_field_id: ref('fecha'), period_days: 30, description: 'Contra los 30 días de antes' }, 8, 1, 4, 2),
            section('En el tiempo', 'Semana a semana y mes a mes', 3),
            w('chart_area', 'Por semana', { metric: 'count', date_field_id: ref('fecha'), time_bucket: 'week', period: { field_id: ref('fecha'), preset: 'last_90_days' }, description: 'Últimos 90 días' }, 0, 4, 12, 4),
            w('chart_bar', 'Por mes', { metric: 'count', date_field_id: ref('fecha'), time_bucket: 'month', bar_orientation: 'vertical', description: 'Registros de cada mes' }, 0, 8, 12, 4),
        ],
    ),
    // v0.1.371 — Para la lista «Cobros de suscripciones» (o una de facturas
    // o cuotas): lo cobrado y lo rechazado mes a mes, apilado por estado.
    dash(
        'cobros-recurrentes',
        'Cobros recurrentes',
        'Cuánto se cobra cada mes, cuánto se rechaza y de qué planes viene. Para la lista de cobros de las suscripciones o una de cuotas.',
        'finanzas',
        'repeat',
        '#14b8a6',
        [
            role('estado', 'Estado del cobro', ['select']),
            MONTO,
            role('fecha', 'Fecha del cobro', ['date', 'datetime']),
            role('plan', 'Plan', ['text', 'select'], false),
        ],
        [
            section('Resumen', 'Lo cobrado', 0),
            kpi('Cobros', { icon: 'receipt', description: 'Intentos de cobro' }, 0, 1),
            kpi('Monto total', { metric: 'sum', metric_field_id: ref('monto'), prefix: '$', icon: 'wallet', description: 'Suma de todos los cobros' }, 3, 1),
            w('stat_delta', 'Cobros (30 días)', { metric: 'sum', metric_field_id: ref('monto'), date_field_id: ref('fecha'), period_days: 30, description: 'Contra los 30 días de antes' }, 6, 1, 6, 2),
            section('Mes a mes', 'Cobrado y rechazado, y de qué planes', 3),
            w(
                'chart_bar',
                'Por mes y estado',
                {
                    metric: 'sum',
                    metric_field_id: ref('monto'),
                    group_by_field_id: ref('fecha'),
                    date_field_id: ref('fecha'),
                    time_bucket: 'month',
                    sub_group_by_field_id: ref('estado'),
                    stack_mode: 'stacked',
                    bar_orientation: 'vertical',
                    description: 'Monto de cada mes, por estado del cobro',
                },
                0,
                4,
                8,
                5,
            ),
            w('chart_pie', 'Por estado', { metric: 'count', group_by_field_id: ref('estado'), center_label: 'Cobros', description: 'Cobros en cada estado' }, 8, 4, 4, 5),
            w('chart_bar', 'Monto por plan', { metric: 'sum', metric_field_id: ref('monto'), group_by_field_id: ref('plan'), hide_zero_groups: true, description: 'Lo que deja cada plan' }, 0, 9, 6, 4),
            w('table', 'Últimos cobros', { limit: 10, sort_field_id: ref('fecha'), sort_dir: 'desc', description: 'Los más recientes' }, 6, 9, 6, 4),
        ],
    ),
    dash(
        'satisfaccion',
        'Satisfacción',
        'Promedio de calificación, meta y distribución. Para encuestas, tickets con calificación o evaluaciones.',
        'clientes',
        'star',
        '#ec4899',
        [role('calificacion', 'Calificación', ['rating', 'number', 'percent']), role('estado', 'Estado o categoría', ['select', 'multi_select'], false)],
        [
            section('Resumen', 'Qué tan contentos están', 0),
            w('gauge', 'Promedio vs. meta', { metric: 'avg', metric_field_id: ref('calificacion'), goal: 4.5, description: 'Meta: 4,5' }, 0, 1, 4, 4),
            kpi('Respuestas', { icon: 'star', description: 'Calificaciones recibidas' }, 4, 1, 4),
            kpi('Promedio', { metric: 'avg', metric_field_id: ref('calificacion'), icon: 'heart', description: 'Promedio de todas' }, 8, 1, 4),
            w('chart_bar', 'Cuántos dieron cada nota', { metric: 'count', group_by_field_id: ref('calificacion'), bar_orientation: 'vertical', description: 'Respuestas por nota' }, 4, 3, 8, 2),
            section('Por categoría', 'Dónde va mejor y dónde peor', 5),
            w('chart_bar', 'Promedio por estado', { metric: 'avg', metric_field_id: ref('calificacion'), group_by_field_id: ref('estado'), hide_zero_groups: true, description: 'Calificación promedio de cada uno' }, 0, 6, 12, 4),
        ],
    ),
    dash(
        'inventario',
        'Inventario',
        'Unidades en stock por categoría, valor del inventario y productos con poco stock.',
        'operaciones',
        'package',
        '#f97316',
        [role('stock', 'Stock', ['number', 'rollup']), role('categoria', 'Categoría', ['select', 'multi_select']), role('precio', 'Precio', ['currency', 'number'], false), role('minimo', 'Stock mínimo', ['number'], false)],
        [
            section('Resumen', 'Qué hay en bodega', 0),
            kpi('Productos', { icon: 'package', description: 'Referencias en el catálogo' }, 0, 1),
            kpi('Unidades en stock', { metric: 'sum', metric_field_id: ref('stock'), icon: 'layers', description: 'Suma del stock' }, 3, 1),
            kpi('Precio promedio', { metric: 'avg', metric_field_id: ref('precio'), prefix: '$', icon: 'tag', description: 'Promedio del precio' }, 6, 1),
            // v0.1.286 — la raíz del filtro es un GRUPO (una condición suelta
            // no la entendía el editor del widget y al guardarlo se perdía).
            kpi('Sin stock', { metric: 'count', filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: ref('stock'), op: 'lte', value: 0 }] }, icon: 'flag', description: 'Productos agotados' }, 9, 1),
            section('Por categoría', 'Dónde está el inventario', 3),
            w('chart_bar', 'Stock por categoría', { metric: 'sum', metric_field_id: ref('stock'), group_by_field_id: ref('categoria'), description: 'Unidades de cada categoría' }, 0, 4, 6, 4),
            w('chart_pie', 'Productos por categoría', { metric: 'count', group_by_field_id: ref('categoria'), description: 'Referencias de cada categoría' }, 6, 4, 6, 4),
            w('table', 'Menos stock', { limit: 10, sort_field_id: ref('stock'), sort_dir: 'asc', description: 'Los que hay que reponer primero' }, 0, 8, 12, 5),
        ],
    ),
    // v0.1.487 (ADR-S117, fase 4) — plantillas que nacen con un estilo y con
    // los widgets nuevos: un informe que se lee de corrido y una pantalla
    // para la televisión de la oficina.
    dash(
        'informe-mensual-de-ventas',
        'Informe mensual de ventas',
        'Un informe que se lee de corrido: las conclusiones en frases, la cifra del año contra el anterior, de dónde vienen las ventas y quién vende más. Con el estilo Informe, listo para enviar en PDF.',
        'ventas',
        'file_text',
        '#1e3a5f',
        [MONTO, role('fecha', 'Fecha de la venta', ['date', 'datetime']), role('origen', 'Origen, canal o producto', ['select']), RESPONSABLE],
        [
            section('Lo importante', 'Las conclusiones del período, en frases', 0),
            w('insights', 'Lo más importante', {
                metric: 'sum',
                metric_field_id: ref('monto'),
                date_field_id: ref('fecha'),
                group_by_field_id: ref('origen'),
                period: { field_id: ref('fecha'), preset: 'this_year' },
                compare: { mode: 'previous', to_date: true },
                description: 'Este año contra el anterior, a la misma fecha',
            }, 0, 1, 12, 3),
            section('Cómo va el año', 'Mes a mes, contra el año anterior', 4),
            w('chart_line', 'Ventas del año', {
                metric: 'sum',
                metric_field_id: ref('monto'),
                date_field_id: ref('fecha'),
                time_bucket: 'month',
                line_style: 'hero',
                period: { field_id: ref('fecha'), preset: 'this_year' },
                compare: { mode: 'previous', to_date: false },
                description: 'Total del año y su curva mes a mes',
            }, 0, 5, 8, 5),
            kpi('Ticket promedio', { metric: 'avg', metric_field_id: ref('monto'), prefix: '$', icon: 'wallet', period: { field_id: ref('fecha'), preset: 'this_year' }, description: 'Valor promedio de una venta este año' }, 8, 5, 4),
            kpi('Ventas del mes', { metric: 'sum', metric_field_id: ref('monto'), prefix: '$', icon: 'trending', period: { field_id: ref('fecha'), preset: 'this_month' }, description: 'Lo vendido en el mes en curso' }, 8, 7, 4),
            section('De dónde vienen', 'Qué origen pesa más y qué cambió', 10),
            w('chart_bar', 'Ventas por origen', {
                metric: 'sum',
                metric_field_id: ref('monto'),
                group_by_field_id: ref('origen'),
                bar_style: 'list',
                period: { field_id: ref('fecha'), preset: 'this_year' },
                description: 'Cuánto aporta cada uno este año',
            }, 0, 11, 6, 5),
            w('chart_bar', 'Antes → ahora por origen', {
                metric: 'sum',
                metric_field_id: ref('monto'),
                group_by_field_id: ref('origen'),
                bar_style: 'slope',
                period: { field_id: ref('fecha'), preset: 'this_month' },
                compare: { mode: 'previous', to_date: false },
                description: 'Este mes contra el anterior: lo que cae, en rojo',
            }, 6, 11, 6, 5),
            section('Quién vende', 'El equipo y las ventas más grandes', 16),
            w('chart_bar', 'Ventas por persona', { metric: 'sum', metric_field_id: ref('monto'), group_by_field_id: ref('responsable'), hide_zero_groups: true, bar_style: 'list', period: { field_id: ref('fecha'), preset: 'this_year' }, description: 'Lo que vendió cada persona este año' }, 0, 17, 6, 5),
            w('table', 'Ventas más grandes del mes', { limit: 8, sort_field_id: ref('monto'), sort_dir: 'desc', period: { field_id: ref('fecha'), preset: 'this_month' }, description: 'Las de mayor monto' }, 6, 17, 6, 5),
        ],
        { style: 'informe' },
    ),
    dash(
        'pantalla-de-la-oficina',
        'Pantalla de la oficina',
        'Para la televisión del equipo: lo que entró hoy y esta semana, la meta del mes, cuándo llega el trabajo y cómo se reparte. Con el estilo Nocturno, que se lee de lejos.',
        'operaciones',
        'monitor',
        '#0f172a',
        [role('fecha', 'Fecha de entrada (mejor con hora)', ['date', 'datetime']), ESTADO, RESPONSABLE],
        [
            section('Ahora', 'Lo que entró hoy y esta semana', 0),
            kpi('Entraron hoy', { icon: 'zap', period: { field_id: ref('fecha'), preset: 'today' }, description: 'Registros de hoy' }, 0, 1, 4),
            w('stat_delta', 'Esta semana', { metric: 'count', date_field_id: ref('fecha'), period_days: 7, description: 'Últimos 7 días contra los 7 de antes' }, 4, 1, 4, 2),
            w('gauge', 'Meta del mes', { metric: 'count', goal: 100, gauge_style: 'ring', period: { field_id: ref('fecha'), preset: 'this_month' }, description: 'Cámbiala en el lápiz del widget' }, 8, 1, 4, 4),
            w('chart_area', 'Últimos 30 días', { metric: 'count', date_field_id: ref('fecha'), time_bucket: 'day', line_style: 'hero', show_average_line: false, period: { field_id: ref('fecha'), preset: 'last_30_days' }, description: 'Total del período y su curva por día' }, 0, 3, 8, 4),
            section('Cuándo y cómo', 'Las horas con más trabajo y el estado de todo', 7),
            w('heatmap', 'Cuándo llega el trabajo', { metric: 'count', date_field_id: ref('fecha'), period: { field_id: ref('fecha'), preset: 'last_90_days' }, description: 'Día y hora de los últimos 90 días' }, 0, 8, 8, 5),
            w('chart_bar', 'Por estado', { metric: 'count', group_by_field_id: ref('estado'), bar_style: 'list', description: 'Cuántos hay en cada estado' }, 8, 8, 4, 5),
            w('chart_bar', 'Por persona', { metric: 'count', group_by_field_id: ref('responsable'), hide_zero_groups: true, bar_style: 'list', period: { field_id: ref('fecha'), preset: 'this_month' }, description: 'Lo que entró este mes para cada uno' }, 0, 13, 12, 4),
        ],
        { style: 'nocturno' },
    ),
];

export function systemDashboardTemplate(key: string): SystemDashboardTemplate | undefined {
    return SYSTEM_DASHBOARD_TEMPLATES.find((t) => t.key === key);
}
