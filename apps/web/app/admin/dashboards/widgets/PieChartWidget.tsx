import { useState } from 'react';
import { Loader2 } from 'lucide-react';

import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';
import type { WidgetSpec } from '@/types/dashboard';

import { WidgetError } from './WidgetError';
import {
    applyHideZero,
    categoryColor,
    displayGroupLabel,
    groupKeysOf,
    inkOn,
    isOthersGroup,
    othersAwareLabel,
    sortChartRows,
    useGroupColorMap,
    useGroupLabelMap,
    useGroupOptionOrder,
    type ChartSort,
} from './useChartColors';
import { formatMetricValue } from './widgetFormat';
import { CompareBadge, RowDelta, rowCompareTitle } from './CompareParts';
import { isAdditiveMetric, isReadyCompare, previousByKey, previousTotal, widgetCompareOf, type ReadyCompare } from './compareView';
import { compareTipRows, openHint, shareText, useChartTip } from './ChartTip';
import { SegmentedBar } from './SegmentedBar';
import { useContainerWidth } from './useContainerWidth';
import { useSegmentNav } from './useSegmentNav';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';

interface PieChartWidgetProps {
    dashboardId: number;
    widget: WidgetSpec;
}

/**
 * Donut chart con leader-line labels (estilo ClickUp/Looker): cada
 * sector grande pinta su porcentaje + label afuera del aro con una
 * línea que conecta. Los segmentos chicos (<3%) caen sólo en la
 * leyenda lateral para no saturar.
 *
 * 0.57.39 — cada sector usa el color REAL de la opción del select
 * agrupado (coherente con Kanban/chips); leyenda muestra valor + %;
 * centro del donut con total + sublabel.
 *
 * Toggles del widget:
 *  - `show_data_labels` → labels alrededor del aro (default: on)
 *  - `show_legend`      → leyenda lateral (default: on)
 */
export function PieChartWidget({ dashboardId, widget }: PieChartWidgetProps): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    // v0.1.101 — responsive por ancho del CARD: en angosto (celular o
    // widget chico) los callouts externos se recortan en los bordes y la
    // leyenda lateral aplasta los nombres → labels off + layout apilado.
    const [measureRef, cardWidth] = useContainerWidth<HTMLDivElement>();
    const narrow = cardWidth > 0 && cardWidth < 420;
    // v0.1.178 — en escritorio el aro se ACOTA por el ancho del card para
    // que la leyenda conserve ≥ ~210px: con el aro fijo a 260px, un widget
    // de 6 columnas (≈458px) dejaba 140px a la leyenda y los nombres se
    // recortaban hasta desaparecer (sólo se veía el valor). Sin medida
    // todavía (primer paint) queda el máximo histórico.
    const ringMax = cardWidth > 0 ? Math.min(260, Math.max(140, cardWidth - 32 - 24 - 250)) : 260;
    // v0.1.478 — el aro es delgado: el % va en la leyenda; dentro del aro
    // sólo si el widget lo pide (antes salía siempre, ilegible en blanco
    // sobre amarillo o rosa).
    const showLabels = widget.config.show_data_labels === true && ! narrow;
    const asBar = widget.config.pie_style === 'bar';
    const showLegend = widget.config.show_legend !== false;
    const colorMap = useGroupColorMap(widget.list_id, widget.config.group_by_field_id);
    // v0.1.178 — la leyenda muestra la ETIQUETA de la opción, no el value.
    const labelMap = useGroupLabelMap(widget.list_id, widget.config.group_by_field_id, groupKeysOf(data.data));
    const subtitle = useWidgetSubtitle(widget);
    // v0.1.100 — click en un sector → lista filtrada a ese valor.
    const onSegment = useSegmentNav(widget);
    const optionOrder = useGroupOptionOrder(widget.list_id, widget.config.group_by_field_id);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);
    const metric = typeof widget.config.metric === 'string' ? widget.config.metric : 'count';
    const fmt = (n: number): string => formatMetricValue(n, metric, metricField);
    // v0.1.462 — «Comparar con…»: el valor de antes de cada sector.
    const compare = widgetCompareOf(data.data);
    const ready = isReadyCompare(compare) ? compare : null;
    const before = previousByKey(ready);
    const nowRows = data.data && 'data' in data.data ? data.data.data : [];
    const total = ready && isAdditiveMetric(metric)
        ? {
              current: nowRows.reduce((s, r) => s + (typeof r.value === 'number' ? r.value : 0), 0),
              previous: previousTotal(ready, nowRows.reduce((s, r) => s + (before.get(r.label) ?? 0), 0)),
          }
        : null;

    return (
        <div ref={measureRef} className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-2 imcrm-min-h-0">
            <WidgetHeader title={widget.title || __('Distribución')} subtitle={subtitle} right={<CompareBadge compare={compare} total={total} format={fmt} />} />

            <div className={cn('imcrm-flex imcrm-flex-1 imcrm-min-h-0', asBar ? 'imcrm-flex-col' : 'imcrm-items-center imcrm-justify-center')}>
                {data.isLoading ? (
                    <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
                ) : loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : data.data && 'data' in data.data && data.data.data.length > 0 && asBar ? (
                    // v0.1.478 — «Barra segmentada»: un todo partido en sus
                    // partes, con la leyenda debajo (la forma de «Por origen»).
                    <SegmentedBar
                        rows={sortChartRows(
                            applyHideZero(
                                data.data.data.map((r) => ({ label: r.label, value: typeof r.value === 'number' ? r.value : Date.parse(r.value) || 0, others: r.others })),
                                widget.config.hide_zero_groups === true,
                            ),
                            (widget.config.sort as ChartSort | undefined) ?? 'value_desc',
                            optionOrder,
                            (l) => displayGroupLabel(l, labelMap),
                        )}
                        format={fmt}
                        colorMap={colorMap}
                        labelMap={labelMap}
                        onSegment={onSegment}
                        compare={ready}
                        before={before}
                    />
                ) : data.data && 'data' in data.data && data.data.data.length > 0 ? (
                    <Donut
                        rows={sortChartRows(
                            applyHideZero(
                                data.data.data.map((r) => ({ label: r.label, value: typeof r.value === 'number' ? r.value : Date.parse(r.value) || 0, others: r.others })),
                                widget.config.hide_zero_groups === true,
                            ),
                            // El aro arranca por el mayor salvo que el widget pida otro orden.
                            (widget.config.sort as ChartSort | undefined) ?? 'value_desc',
                            optionOrder,
                            (l) => displayGroupLabel(l, labelMap),
                        )}
                        format={fmt}
                        showLabels={showLabels}
                        showLegend={showLegend}
                        narrow={narrow}
                        ringMax={ringMax}
                        colorMap={colorMap}
                        labelMap={labelMap}
                        onSegment={onSegment}
                        compare={ready}
                        before={before}
                        centerLabel={
                            typeof (widget.config as { center_label?: unknown }).center_label === 'string'
                                && ((widget.config as { center_label?: string }).center_label ?? '').trim() !== ''
                                ? ((widget.config as { center_label?: string }).center_label as string)
                                : __('Total')
                        }
                    />
                ) : (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Sin datos.')}</p>
                )}
            </div>
        </div>
    );
}

interface DonutProps {
    rows: Array<{ label: string; value: number; others?: number }>;
    format: (n: number) => string;
    showLabels: boolean;
    showLegend: boolean;
    /** Card angosto: aro arriba (chico) + leyenda debajo a lo ancho. */
    narrow: boolean;
    /** v0.1.178 — tope del aro en escritorio (px), derivado del ancho del card. */
    ringMax: number;
    colorMap: Map<string, string>;
    /** v0.1.178 — value → etiqueta de la opción (sólo display). */
    labelMap: Map<string, string>;
    onSegment: ((label: string) => void) | null;
    /** v0.1.105 — texto bajo la cifra del centro (config.center_label). */
    centerLabel: string;
    /** v0.1.462 — con «Comparar con…»: la variación de cada categoría en la leyenda. */
    compare: ReadyCompare | null;
    before: Map<string, number | null>;
}

function Donut({ rows, format, showLabels, showLegend, narrow, ringMax, colorMap, labelMap, onSegment, centerLabel, compare, before }: DonutProps): JSX.Element {
    // 0.57.40 — leyenda clicable: el usuario puede ocultar/mostrar
    // categorías. El donut y el total se recalculan con las visibles.
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    // v0.1.105 — "+N más" ahora EXPANDE la leyenda completa (con scroll).
    const [legendExpanded, setLegendExpanded] = useState(false);
    // v0.1.474 — el recuadro de cada sector, al instante (antes `<title>`).
    const tip = useChartTip();
    const toggleLabel = (label: string): void => {
        setHidden((prev) => {
            const next = new Set(prev);
            if (next.has(label)) next.delete(label);
            else next.add(label);
            // No permitir ocultar TODAS las categorías.
            if (next.size >= rows.length) return prev;
            return next;
        });
    };
    const visible = rows.filter((r) => ! hidden.has(r.label));

    const total = visible.reduce((acc, r) => acc + r.value, 0) || 1;
    // v0.1.103 — se ELIMINARON los callouts externos con línea: a
    // cualquier tamaño real de card terminaban superpuestos o cortados
    // en los bordes (reporte del usuario). El % ahora vive DENTRO del
    // aro (slices grandes) y el detalle completo en la leyenda/tooltip.
    // ViewBox compacto único: el aro llena el SVG.
    const viewSize = 100;
    const cx = viewSize / 2;
    const cy = viewSize / 2;
    const radius = 40;
    // v0.1.478 — aro más delgado, con 2 px de aire entre las partes.
    const stroke = showLabels ? 14 : 10;
    const gap = visible.length > 1 ? 1.2 : 0;
    const circumference = 2 * Math.PI * radius;

    let offset = 0;
    let cumulative = 0;
    return (
        <div
            className={cn(
                'imcrm-h-full imcrm-w-full imcrm-min-h-0',
                narrow
                    // Apilado (celular / card chico): aro centrado arriba,
                    // leyenda debajo ocupando TODO el ancho.
                    ? 'imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-overflow-y-auto imcrm-overflow-x-hidden'
                    // Desktop: par aro+leyenda CENTRADO, leyenda de ancho
                    // acotado (antes flex-1 → un océano entre nombre y valor).
                    : 'imcrm-flex imcrm-items-center imcrm-justify-center imcrm-gap-6',
            )}
        >
            {/* max-h evita que el donut crezca desproporcionado en
              * widgets anchos — queda centrado con aire equilibrado. */}
            <div
                className={cn(
                    'imcrm-relative imcrm-flex imcrm-aspect-square imcrm-shrink-0 imcrm-items-center imcrm-justify-center',
                    narrow ? 'imcrm-h-[104px]' : 'imcrm-h-full',
                )}
                style={narrow ? undefined : { maxHeight: ringMax }}
            >
                <svg
                    viewBox={`0 0 ${viewSize} ${viewSize}`}
                    className="imcrm-h-full imcrm-w-full"
                    preserveAspectRatio="xMidYMid meet"
                >
                    <circle
                        cx={cx}
                        cy={cy}
                        r={radius}
                        fill="none"
                        strokeWidth={stroke}
                        className="imcrm-stroke-muted/60"
                    />
                    {visible.map((row) => {
                        const pct = row.value / total;
                        const len = pct * circumference;
                        const drawn = Math.max(0.01, len - gap);
                        const dasharray = `${drawn} ${circumference - drawn}`;
                        // Índice ORIGINAL — el color de cada categoría no
                        // cambia al ocultar otras desde la leyenda.
                        const color = categoryColor(colorMap, row.label, rows.findIndex((r) => r.label === row.label));
                        // "Otros" junta varios grupos: no se abre como lista.
                        const navigable = onSegment !== null && !isOthersGroup(row.label);
                        const seg = (
                            <circle
                                key={`seg-${row.label}`}
                                cx={cx}
                                cy={cy}
                                r={radius}
                                fill="none"
                                strokeWidth={stroke}
                                stroke={color}
                                strokeDasharray={dasharray}
                                strokeDashoffset={-offset}
                                transform={`rotate(-90 ${cx} ${cy})`}
                                style={navigable ? { cursor: 'pointer' } : undefined}
                                data-testid="imcrm-pie-slice"
                                {...tip.bind(
                                    row.label,
                                    () => ({
                                        title: othersAwareLabel(row, labelMap),
                                        subtitle: compare?.label,
                                        rows: compare
                                            ? compareTipRows(compare, row.value, before.get(row.label), format)
                                            : [{ color, value: format(row.value) }, { label: __('Del total'), value: shareText(row.value, total) }],
                                        hint: openHint(navigable),
                                    }),
                                    navigable && onSegment !== null ? () => onSegment(row.label) : null,
                                )}
                            />
                        );
                        offset += len;
                        return seg;
                    })}

                    {showLabels && visible.map((row) => {
                        const pct = row.value / total;
                        // % DENTRO del aro, solo en slices con lugar (≥7%).
                        if (pct < 0.07) {
                            cumulative += pct;
                            return null;
                        }
                        const angleDeg = -90 + 360 * (cumulative + pct / 2);
                        const angle = (angleDeg * Math.PI) / 180;
                        cumulative += pct;
                        const x = cx + Math.cos(angle) * radius;
                        const y = cy + Math.sin(angle) * radius;
                        return (
                            <text
                                key={`pct-${row.label}`}
                                x={x}
                                y={y}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill={inkOn(categoryColor(colorMap, row.label, rows.findIndex((r) => r.label === row.label)))}
                                style={{ fontSize: 6.5, fontWeight: 700, pointerEvents: 'none' }}
                            >
                                {(pct * 100).toFixed(0)}%
                            </text>
                        );
                    })}

                    {(() => {
                        // v0.1.105 — la cifra del centro se AUTOESCALA al
                        // agujero del donut: con 6+ dígitos ("9.510.000") el
                        // tamaño fijo se montaba sobre el aro. Ancho útil del
                        // agujero ≈ 2*(radius - stroke/2) - aire.
                        const totalText = format(total);
                        const hole = 2 * (radius - stroke / 2) - 8;
                        const base = showLabels ? 13 : 15;
                        const fitted = Math.min(base, hole / (0.62 * Math.max(totalText.length, 1)));
                        return (
                            <text
                                x={cx}
                                y={cy - (showLabels ? 3 : 4)}
                                textAnchor="middle"
                                dominantBaseline="central"
                                className="imcrm-fill-foreground"
                                style={{ fontSize: fitted, fontWeight: 700 }}
                            >
                                {totalText}
                            </text>
                        );
                    })()}
                    <text
                        x={cx}
                        y={cy + (showLabels ? 8 : 9)}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="imcrm-fill-muted-foreground"
                        style={{ fontSize: showLabels ? 6 : 7, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}
                    >
                        {centerLabel}
                    </text>
                </svg>
                {tip.layer}
            </div>

            {showLegend && (() => {
                // v0.1.101 — leyenda ordenada por valor DESC: las categorías
                // que importan primero (antes: orden alfabético del backend →
                // en listas largas las primeras 8 podían ser todas 0 y el
                // segmento grande quedaba escondido en "+N más").
                // v0.1.286 — en el orden del aro (que ya respeta `sort`).
                const legendRows = rows;
                return (
                <ul
                    className={cn(
                        'imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-text-[13px]',
                        narrow
                            ? 'imcrm-w-full imcrm-shrink-0'
                            // Ancho acotado (≤320px): nombre, valor y % quedan
                            // juntos; toma el espacio que el aro deja libre.
                            : 'imcrm-min-w-0 imcrm-flex-1 imcrm-max-w-[320px] imcrm-max-h-full imcrm-overflow-y-auto imcrm-overflow-x-hidden',
                    )}
                >
                    {(legendExpanded ? legendRows : legendRows.slice(0, 8)).map((row) => {
                        // Color por índice ORIGINAL — consistente con el aro.
                        const i = rows.findIndex((r) => r.label === row.label);
                        const isHidden = hidden.has(row.label);
                        const pct = isHidden ? 0 : (row.value / total) * 100;
                        return (
                            <li key={row.label}>
                                {/* Leyenda clicable — togglea la visibilidad de la
                                  * categoría en el donut (estado local de sesión). */}
                                <button
                                    type="button"
                                    onClick={() => toggleLabel(row.label)}
                                    title={compare
                                        ? `${rowCompareTitle(compare, othersAwareLabel(row, labelMap), row.value, before.get(row.label), format)}\n${isHidden ? __('Click para mostrar la categoría') : __('Click para ocultar la categoría')}`
                                        : isHidden ? __('Mostrar categoría') : __('Ocultar categoría')}
                                    className={cn(
                                        'imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2.5 imcrm-border-b imcrm-border-border/50 imcrm-px-1 imcrm-py-[3px] imcrm-text-left imcrm-transition-colors hover:imcrm-bg-accent/50',
                                        isHidden && 'imcrm-opacity-45',
                                    )}
                                >
                                    <span
                                        className="imcrm-h-2.5 imcrm-w-2.5 imcrm-shrink-0 imcrm-rounded-sm"
                                        style={{ backgroundColor: categoryColor(colorMap, row.label, i) }}
                                        aria-hidden
                                    />
                                    <span
                                        className={cn(
                                            'imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-foreground/80',
                                            isHidden && 'imcrm-line-through',
                                        )}
                                        // Un combo largo de multi_select puede truncar: el
                                        // nombre completo queda en el tooltip.
                                        title={othersAwareLabel(row, labelMap)}
                                    >
                                        {othersAwareLabel(row, labelMap)}
                                    </span>
                                    <span className="imcrm-shrink-0 imcrm-tabular-nums imcrm-font-semibold imcrm-text-foreground">
                                        {format(row.value)}
                                    </span>
                                    {compare ? (
                                        <RowDelta current={row.value} previous={before.get(row.label)} invert={compare.invert === true} className="imcrm-w-12 imcrm-shrink-0 imcrm-text-right imcrm-text-[10px]" />
                                    ) : (
                                        <span className="imcrm-w-10 imcrm-shrink-0 imcrm-text-right imcrm-tabular-nums imcrm-text-[11px] imcrm-text-muted-foreground">
                                            {isHidden ? '—' : `${pct.toFixed(0)} %`}
                                        </span>
                                    )}
                                </button>
                            </li>
                        );
                    })}
                    {rows.length > 8 && (
                        <li>
                            <button
                                type="button"
                                onClick={() => setLegendExpanded((v) => !v)}
                                className="imcrm-px-1 imcrm-py-0.5 imcrm-text-[10px] imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
                            >
                                {legendExpanded ? __('Ver menos') : `+${rows.length - 8} ${__('más')}`}
                            </button>
                        </li>
                    )}
                </ul>
                );
            })()}
        </div>
    );
}
