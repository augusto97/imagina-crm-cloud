import { useId } from 'react';
import {
    AlertCircle,
    Briefcase,
    Bug,
    Calendar,
    CheckCircle2,
    CheckSquare,
    ClipboardList,
    Clock,
    Database,
    DollarSign,
    FileText,
    Flag,
    Heart,
    Home,
    Layers,
    LifeBuoy,
    Link,
    List,
    Loader2,
    Megaphone,
    Package,
    PieChart,
    Receipt,
    Rocket,
    ShoppingCart,
    Star,
    Tag,
    Target,
    TrendingUp,
    Truck,
    Users,
    Wallet,
    Zap,
    type LucideIcon,
} from 'lucide-react';

import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { withAffixes } from '@/lib/affixes';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import type { WidgetSpec } from '@/types/dashboard';
import type { FieldEntity } from '@/types/field';

import { formatMetricValue } from './widgetFormat';
import { compareDeltaParts } from './CompareParts';
import { CHART_ACCENT } from './useChartColors';
import { useElementSize } from './useElementSize';
import { linePath } from './chartPath';
import { splitAffixes } from './splitAffixes';
import { useChartLook } from '../dashboardStyle';
import { widgetCompareOf } from './compareView';

import { WidgetError } from './WidgetError';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';

interface KpiWidgetProps {
    dashboardId: number;
    widget: WidgetSpec;
}

/**
 * Set curado de iconos elegibles para el KPI (v0.1.99). El config
 * guarda el NOMBRE (`config.icon`) — un nombre desconocido simplemente
 * no renderiza icono (tolerante a versiones).
 */
export const KPI_ICONS: Record<string, LucideIcon> = {
    trending: TrendingUp,
    users: Users,
    dollar: DollarSign,
    cart: ShoppingCart,
    target: Target,
    star: Star,
    zap: Zap,
    calendar: Calendar,
    check: CheckCircle2,
    alert: AlertCircle,
    briefcase: Briefcase,
    heart: Heart,
    // v0.1.286 — los que usan las plantillas del sistema (antes el KPI
    // salía SIN icono: el nombre no estaba en el set).
    wallet: Wallet,
    flag: Flag,
    receipt: Receipt,
    layers: Layers,
    package: Package,
    clipboard: ClipboardList,
    check_square: CheckSquare,
    tag: Tag,
    shopping_cart: ShoppingCart,
    rocket: Rocket,
    lifebuoy: LifeBuoy,
    home: Home,
    file_text: FileText,
    clock: Clock,
    bug: Bug,
    truck: Truck,
    pie_chart: PieChart,
    megaphone: Megaphone,
    list: List,
    link: Link,
    database: Database,
};

export const KPI_ICON_OPTIONS: Array<{ value: string; label: string }> = [
    { value: '', label: __('Sin icono') },
    { value: 'trending', label: __('Tendencia') },
    { value: 'users', label: __('Personas') },
    { value: 'dollar', label: __('Dinero') },
    { value: 'cart', label: __('Ventas') },
    { value: 'target', label: __('Meta') },
    { value: 'star', label: __('Estrella') },
    { value: 'zap', label: __('Rayo') },
    { value: 'calendar', label: __('Calendario') },
    { value: 'check', label: __('Check') },
    { value: 'alert', label: __('Alerta') },
    { value: 'briefcase', label: __('Negocio') },
    { value: 'heart', label: __('Corazón') },
    { value: 'wallet', label: __('Billetera') },
    { value: 'receipt', label: __('Factura') },
    { value: 'package', label: __('Paquete') },
    { value: 'layers', label: __('Capas') },
    { value: 'tag', label: __('Etiqueta') },
    { value: 'flag', label: __('Bandera') },
    { value: 'clipboard', label: __('Tareas') },
    { value: 'clock', label: __('Reloj') },
    { value: 'truck', label: __('Envío') },
    { value: 'list', label: __('Lista') },
];

/**
 * KPI premium (v0.1.99): icono opcional, prefijo/sufijo alrededor del
 * número, META con barra de progreso + color condicional (verde al
 * alcanzarla, ámbar si va por debajo) y mini-tendencia (sparkline de
 * los últimos 30 días si el widget configuró `spark_field_id` — la
 * serie la calcula el backend con la misma métrica).
 */
export function KpiWidget({ dashboardId, widget }: KpiWidgetProps): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    const subtitle = useWidgetSubtitle(widget);
    // v0.1.286 — el valor se formatea según el CAMPO medido (duración,
    // porcentaje, moneda con su símbolo, fecha en el formato de la empresa).
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);

    const iconName = typeof widget.config.icon === 'string' ? widget.config.icon : '';
    const Icon = KPI_ICONS[iconName];
    const prefix = typeof widget.config.prefix === 'string' ? widget.config.prefix : '';
    const suffix = typeof widget.config.suffix === 'string' ? widget.config.suffix : '';
    const goal = typeof widget.config.goal === 'number' && widget.config.goal > 0
        ? widget.config.goal
        : undefined;

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-2.5">
            <WidgetHeader
                title={widget.title || __('KPI')}
                subtitle={subtitle}
                // v0.1.482 — el ícono es adorno: en pantallas táctiles lo de la
                // derecha baja bajo el título (ver WidgetHeader) y quedaba solo en
                // un renglón, empujando la cifra. Ahí no se dibuja.
                right={Icon !== undefined ? (
                    <span className="imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted imcrm-text-muted-foreground [@media(hover:none)]:imcrm-hidden">
                        <Icon className="imcrm-h-4 imcrm-w-4" />
                    </span>
                ) : undefined}
            />

            {/* v0.1.478 — número, variación y tendencia arrancan arriba; el
                minigráfico va abajo de todo, a lo ancho. */}
            <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1.5 imcrm-min-h-0">
                {data.isLoading ? (
                    <Loader2 className="imcrm-h-6 imcrm-w-6 imcrm-animate-spin imcrm-text-muted-foreground" />
                ) : loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : data.data && 'value' in data.data ? (
                    <Body
                        value={data.data.value}
                        metric={data.data.metric}
                        spark={'spark' in data.data ? data.data.spark : undefined}
                        prefix={prefix}
                        suffix={suffix}
                        goal={goal}
                        field={metricField}
                        compare={widgetCompareOf(data.data)}
                    />
                ) : null}
            </div>
        </div>
    );
}

function Body({
    value,
    metric,
    spark,
    prefix,
    suffix,
    goal,
    field,
    compare,
}: {
    value: number | string;
    metric: string;
    spark: number[] | undefined;
    prefix: string;
    suffix: string;
    goal: number | undefined;
    field: FieldEntity | undefined;
    compare: ReturnType<typeof widgetCompareOf>;
}): JSX.Element {
    const formatted = formatMetricValue(value, metric, field, { withSymbol: prefix === '' });
    const numeric = typeof value === 'number' ? value : null;
    const look = useChartLook();
    const full = withAffixes(formatted, prefix, suffix);
    const parts = splitAffixes(full);
    const reached = goal !== undefined && numeric !== null && numeric >= goal;
    const pct = goal !== undefined && numeric !== null
        ? Math.max(0, Math.min(100, (numeric / goal) * 100))
        : null;

    const delta = compareDeltaParts({
        compare,
        current: value,
        format: (n) => formatMetricValue(n, metric, field, { withSymbol: prefix === '' }),
        affix: (s) => withAffixes(s, prefix, suffix),
    });

    return (
        <>
            {/* v0.1.478 (ADR-S116) — el número con letra proporcional (las
                cifras tabulares lo «desarman» a este tamaño) y la variación
                en una píldora al lado; la comparación, debajo. */}
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2.5 imcrm-gap-y-1">
                <span
                    className={cn(
                        'imcrm-text-[30px] imcrm-font-semibold imcrm-leading-none imcrm-tracking-tight',
                        // Color condicional SOLO cuando hay meta: verde al
                        // alcanzarla, ámbar por debajo. Sin meta, el color del
                        // texto lo decide el tema / la capa de estilo del card.
                        goal === undefined
                            ? 'imcrm-text-foreground'
                            : reached
                                ? 'imcrm-text-emerald-600 dark:imcrm-text-emerald-400'
                                : 'imcrm-text-amber-600 dark:imcrm-text-amber-400',
                    )}
                    data-kpi-value
                    // v0.1.489 — cuántos caracteres tiene: en una tarjeta angosta la cifra se achica para caber.
                    style={{ '--imcrm-kpi-chars': String(full.length) } as React.CSSProperties}
                >
                    {/* v0.1.484 (ADR-S117) — con estilo, la moneda y la unidad
                        van más chicas y tenues al lado de la cifra. */}
                    {look.smallUnits && (parts.lead !== '' || parts.trail !== '') ? (
                        <>
                            {parts.lead !== '' && <span className="imcrm-text-[0.6em] imcrm-font-medium imcrm-text-muted-foreground">{parts.lead}</span>}
                            {parts.core}
                            {parts.trail !== '' && <span className="imcrm-text-[0.6em] imcrm-font-medium imcrm-text-muted-foreground">{parts.trail}</span>}
                        </>
                    ) : (
                        full
                    )}
                </span>
                {delta.chip}
            </div>
            {delta.caption}

            {goal !== undefined && pct !== null && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <div className="imcrm-h-1.5 imcrm-w-full imcrm-overflow-hidden imcrm-rounded-full imcrm-bg-muted">
                        <div
                            className={cn(
                                'imcrm-h-full imcrm-rounded-full imcrm-transition-all',
                                reached ? 'imcrm-bg-emerald-500' : 'imcrm-bg-amber-500',
                            )}
                            style={{ width: `${pct}%` }}
                        />
                    </div>
                    <span className="imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground">
                        {pct.toFixed(0)}% {__('de la meta')} ({withAffixes(field ? formatMetricValue(goal, metric, field, { withSymbol: prefix === '' }) : formatNumber(goal), prefix, suffix)})
                    </span>
                </div>
            )}

            {spark !== undefined && spark.length > 1 && <Sparkline values={spark} />}
        </>
    );
}

/**
 * Mini-tendencia de 30 días. v0.1.478 — a todo el ancho, abajo de la
 * tarjeta: línea de 2 px en el color de los gráficos, un lavado suave debajo
 * y el punto de hoy con un aro del color de la tarjeta.
 */
function Sparkline({ values }: { values: number[] }): JSX.Element {
    // Un indicador bajo no deja lugar: sin al menos 18 px no se dibuja (un
    // punto suelto sin línea se lee como un error).
    const box = useElementSize();
    const w = 100;
    const h = 32;
    const max = Math.max(...values);
    const min = Math.min(...values);
    const range = max - min;
    const step = w / (values.length - 1);
    const pts = values.map((v, i) => [i * step, h - 3 - (range === 0 ? 0.5 : (v - min) / range) * (h - 7)] as const);
    const look = useChartLook();
    const gradId = `imcrm-kpi-${useId().replace(/:/g, '')}`;
    const line = linePath(pts.map(([x, y]) => ({ x, y })), look.smooth);
    const last = pts[pts.length - 1] ?? [w, h / 2];
    return (
        // Toma el alto que sobra (hasta 40 px): en un indicador bajo se achica
        // en vez de quedar cortado por el borde de la tarjeta.
        <div className="imcrm-mt-auto imcrm-flex imcrm-max-h-10 imcrm-min-h-0 imcrm-w-full imcrm-flex-1 imcrm-flex-col imcrm-pt-1" aria-hidden data-testid="imcrm-kpi-spark">
            <div ref={box.ref} className="imcrm-relative imcrm-min-h-0 imcrm-w-full imcrm-flex-1">
                {box.height >= 18 && (
                    <>
                        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="imcrm-absolute imcrm-inset-0 imcrm-h-full imcrm-w-full imcrm-overflow-visible">
                            <defs>
                                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor={CHART_ACCENT} stopOpacity={look.style === 'estandar' ? 0.1 : look.areaTop} />
                                    <stop offset="100%" stopColor={CHART_ACCENT} stopOpacity={look.style === 'estandar' ? 0.1 : 0} />
                                </linearGradient>
                            </defs>
                            <path d={`${line} L${w} ${h} L0 ${h} Z`} fill={`url(#${gradId})`} />
                            {look.glow && (
                                <path d={line} fill="none" stroke={CHART_ACCENT} strokeWidth={7} strokeOpacity={0.22} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
                            )}
                            <path d={line} fill="none" stroke={CHART_ACCENT} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
                        </svg>
                        <span
                            className="imcrm-absolute imcrm-h-2 imcrm-w-2 imcrm-rounded-full imcrm-ring-2 imcrm-ring-card"
                            style={{ left: `calc(${(last[0] / w) * 100}% - 4px)`, top: `calc(${(last[1] / h) * 100}% - 4px)`, backgroundColor: CHART_ACCENT }}
                        />
                    </>
                )}
            </div>
        </div>
    );
}
