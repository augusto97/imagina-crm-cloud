import { Loader2 } from 'lucide-react';

import { asDisplayField } from '@/lib/fieldTypeCatalog';
import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import type { WidgetSpec } from '@/types/dashboard';

import { WidgetError } from './WidgetError';
import {
    applyHideZero,
    barColor,
    barColorMode,
    CHART_ACCENT,
    type BarColorMode,
    displayGroupLabel,
    groupKeysOf,
    isOthersGroup,
    othersAwareLabel,
    sortChartRows,
    useGroupColorMap,
    useGroupLabelMap,
    useGroupOptionOrder,
    type ChartSort,
} from './useChartColors';
import { formatMetricValue } from './widgetFormat';
import { CompareBadge, RowDelta } from './CompareParts';
import { compareTipRows, openHint, shareText, useChartTip, type ChartTip } from './ChartTip';
import { deltaView, isAdditiveMetric, isReadyCompare, previousByKey, previousTotal, widgetCompareOf, type ReadyCompare } from './compareView';
import { useSegmentNav } from './useSegmentNav';
import { useChartLook } from '../dashboardStyle';
import { SlopeChart, TrackerBlocks } from './BarShapes';
import { AverageBadge, AVG_LINE_COLOR, useWidgetSubtitle, WidgetHeader } from './WidgetHeader';
import { BreakdownBars, useBreakdownModel } from './BreakdownChart';
import type { BreakdownPayload } from './breakdownModel';

interface BarChartWidgetProps {
    dashboardId: number;
    widget: WidgetSpec;
}

/**
 * Bar chart horizontal hecho con divs flexbox — sin librería de charts.
 * Cada barra es una row con label, fill proporcional al máximo y conteo
 * a la derecha.
 *
 * 0.57.39 — cada barra usa el color REAL de la opción del select
 * agrupado (mismos colores que Kanban/chips); fallback a paleta
 * rotativa para categorías sin color. Se muestra el % del total
 * junto al valor.
 *
 * Estilo ClickUp: badge "Promedio: N" arriba a la derecha del header
 * + línea de referencia punteada ROJA en el promedio. v0.1.286 — OPT-IN
 * (`show_average_line: true`): en categorías no tiene lectura útil.
 *
 * Toggles del widget config:
 *  - `show_average_line` → promedio en header + línea punteada (default off)
 *  - `show_data_labels`  → siempre mostramos el valor numérico, ya
 *                          es parte del layout base (no aplica aquí)
 */
export function BarChartWidget({ dashboardId, widget }: BarChartWidgetProps): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    // v0.1.286 — la línea de promedio es OPT-IN en barras por categoría: el
    // "promedio de los conteos por estado" no le dice nada a nadie. Sólo con
    // `show_average_line: true` (las tendencias la siguen trayendo).
    const showAvg = widget.config.show_average_line === true;
    const groupFieldId = widget.config.group_by_field_id ?? widget.config.date_field_id;
    const colorMap = useGroupColorMap(widget.list_id, groupFieldId);
    // v0.1.478 — un solo color (sin elegir) o el de cada opción.
    const colorMode = barColorMode(widget.config);
    // v0.1.178 — las barras muestran la ETIQUETA de la opción, no el value.
    const labelMap = useGroupLabelMap(widget.list_id, groupFieldId, groupKeysOf(data.data));
    const optionOrder = useGroupOptionOrder(widget.list_id, groupFieldId);
    const subtitle = useWidgetSubtitle(widget);
    // v0.1.100 — click en una barra → lista filtrada a ese valor.
    const onSegment = useSegmentNav(widget);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);
    const rawGroupField = fields.data?.find((f) => f.id === groupFieldId);
    const groupField = rawGroupField ? asDisplayField(rawGroupField) : undefined;
    const metric = typeof widget.config.metric === 'string' ? widget.config.metric : 'count';
    const fmt = (n: number): string => formatMetricValue(n, metric, metricField);
    // Un eje temporal va en orden cronológico (como lo manda el servidor).
    const chronological = groupField?.type === 'date' || groupField?.type === 'datetime';

    const raw = applyHideZero(
        data.data && 'data' in data.data
            ? data.data.data.map((r) => ({ label: r.label, value: toNumber(r.value), others: r.others }))
            : [],
        widget.config.hide_zero_groups === true,
    );
    const rows = chronological
        ? raw
        : sortChartRows(raw, widget.config.sort as ChartSort | undefined, optionOrder, (l) => displayGroupLabel(l, labelMap));
    const avg = rows.length > 0 ? rows.reduce((s, r) => s + r.value, 0) / rows.length : null;
    // v0.1.292 — "Desglosar por" un segundo campo (series apiladas o lado a
    // lado) y barras verticales.
    const vertical = widget.config.bar_orientation === 'vertical';
    const payload = data.data && 'data' in data.data && Array.isArray(data.data.series) ? (data.data as BreakdownPayload) : null;
    const breakdown = useBreakdownModel(widget, payload);
    const stacked = widget.config.stack_mode !== 'grouped';
    // v0.1.462 — «Comparar con…»: el valor de antes de cada barra.
    const compare = widgetCompareOf(data.data);
    const ready = isReadyCompare(compare) ? compare : null;
    const before = previousByKey(ready);
    // v0.1.474 — el recuadro al pasar el mouse sale al instante.
    const tip = useChartTip();
    const total = ready && isAdditiveMetric(metric)
        ? { current: rows.reduce((s, r) => s + r.value, 0), previous: previousTotal(ready, rows.reduce((s, r) => s + (before.get(r.label) ?? 0), 0)) }
        : null;

    if (payload !== null) {
        return (
            <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-3">
                <WidgetHeader title={widget.title || __('Distribución')} subtitle={subtitle} right={<CompareBadge compare={compare} />} />
                {loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : breakdown.groups.length > 0 && widget.config.bar_style === 'tracker' ? (
                    <TrackerBlocks model={breakdown} format={fmt} tip={tip} />
                ) : breakdown.groups.length > 0 ? (
                    <BreakdownBars
                        model={breakdown}
                        orientation={vertical ? 'vertical' : 'horizontal'}
                        mode={stacked ? 'stacked' : 'grouped'}
                        percent={stacked && widget.config.stack_percent === true}
                        format={fmt}
                        onSegment={onSegment}
                        showLegend={widget.config.show_legend !== false}
                    />
                ) : (
                    <p className="imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">{__('Sin datos.')}</p>
                )}
            </div>
        );
    }

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-3">
            <WidgetHeader
                title={widget.title || __('Distribución')}
                subtitle={subtitle}
                right={compare ? <CompareBadge compare={compare} total={total} format={fmt} /> : showAvg && avg !== null ? <AverageBadge value={avg} format={fmt} /> : null}
            />

            {tip.layer}
            {/* v0.1.478 — las barras arrancan ARRIBA, debajo del título (antes
              * flotaban centradas en la tarjeta con aire arriba y abajo). Las
              * columnas verticales sí llenan el alto. */}
            <div className={`imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-min-h-0 imcrm-overflow-y-auto imcrm-overflow-x-hidden${vertical ? ' [&>*]:imcrm-flex-1' : ''}`}>
                {data.isLoading ? (
                    <div className="imcrm-flex imcrm-items-center imcrm-justify-center">
                        <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
                    </div>
                ) : loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : rows.length > 0 ? (
                    vertical ? (
                        <ColumnBars rows={rows} showAvg={showAvg} colorMap={colorMap} colorMode={colorMode} labelMap={labelMap} onSegment={onSegment} format={fmt} compare={ready} before={before} tip={tip} />
                    ) : (
                        widget.config.bar_style === 'slope' && ready ? (
                            <SlopeChart rows={rows} before={before} compare={ready} labelMap={labelMap} format={fmt} tip={tip} />
                        ) : widget.config.bar_style === 'list' ? (
                            <BarListRows rows={rows} showAvg={false} colorMap={colorMap} colorMode={colorMode} labelMap={labelMap} onSegment={onSegment} format={fmt} compare={ready} before={before} tip={tip} />
                        ) : (
                            <BarRows rows={rows} showAvg={showAvg} colorMap={colorMap} colorMode={colorMode} labelMap={labelMap} onSegment={onSegment} format={fmt} compare={ready} before={before} tip={tip} />
                        )
                    )
                ) : (
                    <p className="imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Sin datos.')}
                    </p>
                )}
            </div>
        </div>
    );
}

/**
 * 0.36.9: las nuevas métricas min/max de fecha devuelven string ISO en
 * lugar de número. Las charts no las pueden representar como barra
 * proporcional, así que parseamos a timestamp; si no es fecha válida
 * cae a 0.
 */
function toNumber(v: number | string): number {
    if (typeof v === 'number') return v;
    const ts = Date.parse(v);
    return Number.isFinite(ts) ? ts : 0;
}

function BarRows({
    rows,
    showAvg,
    colorMap,
    colorMode,
    labelMap,
    onSegment,
    format,
    compare,
    before,
    tip,
}: {
    rows: Array<{ label: string; value: number; others?: number }>;
    showAvg: boolean;
    colorMap: Map<string, string>;
    colorMode: BarColorMode;
    /** v0.1.178 — value → etiqueta de la opción (sólo display). */
    labelMap: Map<string, string>;
    onSegment: ((label: string) => void) | null;
    format: (n: number) => string;
    /** v0.1.462 — con «Comparar con…»: la barra de antes debajo. */
    compare: ReadyCompare | null;
    before: Map<string, number | null>;
    tip: ChartTip;
}): JSX.Element {
    // v0.1.484 (ADR-S117) — en el Informe se resalta la barra mayor y el resto va en gris.
    const look = useChartLook();
    const hi = highlightIndex(rows, look.highlight, colorMode);
    const max = Math.max(...rows.map((r) => Math.max(r.value, compare ? (before.get(r.label) ?? 0) : 0)), 1);
    const total = rows.reduce((sum, r) => sum + r.value, 0) || 1;
    const avg = total / rows.length;
    const avgPct = (avg / max) * 100;
    // v0.1.252 — la columna del valor se mide con el número más largo (antes
    // fija en 4rem: «84,219,000» salía cortado). `ch` + tabular-nums = exacto.
    // v0.1.483 — con comparación, al lado va la variación («−23,6 %», en letra
    // más chica): antes no se contaba, la cifra se salía y aparecía un scroll
    // horizontal en el widget.
    const valueCh = Math.max(
        ...rows.map((r) => {
            const prev = before.get(r.label);
            const delta = compare ? ((prev === undefined || prev === null ? null : deltaView(r.value, prev, compare.invert === true))?.text ?? '—') : '';
            return format(r.value).length + (compare ? Math.ceil(delta.length * 0.8) + 2 : 5);
        }),
    );

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <ul className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                {rows.map((row, i) => {
                    const pct = (row.value / max) * 100;
                    const sharePct = (row.value / total) * 100;
                    const color = styledBarColor(look, hi, i) ?? barColor(colorMode, colorMap, row.label, i);
                    // "Otros" junta varios grupos: no es un valor que se abra.
                    const navigable = onSegment !== null && !isOthersGroup(row.label);
                    const name = othersAwareLabel(row, labelMap);
                    return (
                        <li
                            key={row.label}
                            className={`imcrm-group/bar imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-rounded-md imcrm-py-0.5 imcrm-text-[13px]${navigable ? ' imcrm-cursor-pointer hover:imcrm-bg-accent/40' : ''}`}
                            aria-label={`${name}: ${format(row.value)}`}
                            data-testid="imcrm-bar-row"
                            {...tip.bind(
                                row.label,
                                () => ({
                                    title: name,
                                    subtitle: compare?.label,
                                    rows: compare
                                        ? compareTipRows(compare, row.value, before.get(row.label), format)
                                        : [{ color, value: format(row.value) }, { label: __('Del total'), value: shareText(row.value, total) }],
                                    hint: openHint(navigable),
                                }),
                                navigable && onSegment !== null ? () => onSegment(row.label) : null,
                            )}
                        >
                            <span className="imcrm-w-[34%] imcrm-min-w-[4.5rem] imcrm-max-w-[8rem] imcrm-shrink-0 imcrm-truncate imcrm-text-foreground/80">
                                {name}
                            </span>
                            <div className="imcrm-relative imcrm-h-5 imcrm-flex-1">
                                <div
                                    className={`imcrm-absolute imcrm-left-0 imcrm-min-w-[3px] imcrm-rounded-r imcrm-transition-[filter] group-hover/bar:imcrm-brightness-110 ${compare ? 'imcrm-top-0 imcrm-bottom-[6px]' : 'imcrm-inset-y-0'}`}
                                    style={{ width: `${pct}%`, backgroundColor: color }}
                                    aria-hidden
                                />
                                {compare && (
                                    // La barra de antes: delgada y tenue, debajo.
                                    <div
                                        className="imcrm-absolute imcrm-bottom-0 imcrm-left-0 imcrm-h-[4px] imcrm-rounded-full imcrm-bg-muted-foreground/45"
                                        style={{ width: `${((before.get(row.label) ?? 0) / max) * 100}%` }}
                                        data-testid="imcrm-bar-previous"
                                        aria-hidden
                                    />
                                )}
                                {showAvg && (
                                    // Línea de referencia del promedio (paridad
                                    // ClickUp): punteada y roja. Es vertical
                                    // porque las barras son horizontales.
                                    <div
                                        className="imcrm-pointer-events-none imcrm-absolute imcrm-inset-y-0 imcrm-w-px"
                                        style={{
                                            left: `${avgPct}%`,
                                            // Dash 6/4 (equivalente a strokeDasharray="6 4").
                                            backgroundImage: `repeating-linear-gradient(to bottom, ${AVG_LINE_COLOR} 0 6px, transparent 6px 10px)`,
                                        }}
                                        aria-hidden
                                    />
                                )}
                            </div>
                            <span
                                className="imcrm-shrink-0 imcrm-whitespace-nowrap imcrm-text-right imcrm-tabular-nums"
                                style={{ width: `${valueCh}ch` }}
                            >
                                <span className="imcrm-font-semibold imcrm-text-foreground">
                                    {format(row.value)}
                                </span>
                                {compare ? (
                                    <RowDelta current={row.value} previous={before.get(row.label)} invert={compare.invert === true} className="imcrm-ml-1 imcrm-text-[10px]" />
                                ) : (
                                    <span className="imcrm-ml-1.5 imcrm-text-[11px] imcrm-text-muted-foreground">
                                        {sharePct.toFixed(0)} %
                                    </span>
                                )}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/**
 * v0.1.292 — Barras VERTICALES (una columna por categoría): el valor arriba,
 * la etiqueta abajo; con muchas categorías, scroll horizontal. Mismo color,
 * click y línea de promedio que las horizontales.
 */
function ColumnBars({
    rows,
    showAvg,
    colorMap,
    colorMode,
    labelMap,
    onSegment,
    format,
    compare,
    before,
    tip,
}: {
    rows: Array<{ label: string; value: number; others?: number }>;
    showAvg: boolean;
    colorMap: Map<string, string>;
    colorMode: BarColorMode;
    labelMap: Map<string, string>;
    onSegment: ((label: string) => void) | null;
    format: (n: number) => string;
    compare: ReadyCompare | null;
    before: Map<string, number | null>;
    tip: ChartTip;
}): JSX.Element {
    // v0.1.484 (ADR-S117) — en el Informe se resalta la barra mayor y el resto va en gris.
    const look = useChartLook();
    const hi = highlightIndex(rows, look.highlight, colorMode);
    const max = Math.max(...rows.map((r) => Math.max(r.value, compare ? (before.get(r.label) ?? 0) : 0)), 1);
    const colTotal = rows.reduce((sum, r) => sum + r.value, 0) || 1;
    const avg = rows.reduce((sum, r) => sum + r.value, 0) / rows.length;
    return (
        <div className="imcrm-h-full imcrm-overflow-x-auto imcrm-overflow-y-hidden" data-testid="imcrm-column-bars">
            <div className="imcrm-relative imcrm-flex imcrm-h-full imcrm-min-h-[8rem] imcrm-items-stretch imcrm-gap-1.5" style={{ minWidth: rows.length * 34 }}>
                {rows.map((row, i) => {
                    const color = styledBarColor(look, hi, i) ?? barColor(colorMode, colorMap, row.label, i);
                    const navigable = onSegment !== null && !isOthersGroup(row.label);
                    const name = othersAwareLabel(row, labelMap);
                    return (
                        <div
                            key={row.label}
                            className={`imcrm-group/col imcrm-flex imcrm-min-w-[28px] imcrm-flex-1 imcrm-flex-col imcrm-gap-1${navigable ? ' imcrm-cursor-pointer' : ''}`}
                            aria-label={`${name}: ${format(row.value)}`}
                            data-testid="imcrm-column-bar"
                            {...tip.bind(
                                row.label,
                                () => ({
                                    title: name,
                                    subtitle: compare?.label,
                                    rows: compare
                                        ? compareTipRows(compare, row.value, before.get(row.label), format)
                                        : [{ color, value: format(row.value) }, { label: __('Del total'), value: shareText(row.value, colTotal) }],
                                    hint: openHint(navigable),
                                }),
                                navigable && onSegment !== null ? () => onSegment(row.label) : null,
                            )}
                        >
                            <span className="imcrm-truncate imcrm-text-center imcrm-text-[11px] imcrm-font-semibold imcrm-tabular-nums imcrm-text-foreground">
                                {format(row.value)}
                            </span>
                            <div className="imcrm-flex imcrm-flex-1 imcrm-items-end imcrm-justify-center imcrm-gap-0.5 imcrm-border-b imcrm-border-[color:var(--imcrm-chart-grid)]">
                                {compare && (
                                    // Lado a lado: la columna de antes, tenue, a la izquierda.
                                    <div
                                        className="imcrm-w-[38%] imcrm-rounded-t imcrm-bg-muted-foreground/35"
                                        style={{ height: `${(Math.max(0, before.get(row.label) ?? 0) / max) * 100}%` }}
                                        data-testid="imcrm-bar-previous"
                                        aria-hidden
                                    />
                                )}
                                <div
                                    className={`${compare ? 'imcrm-flex-1' : 'imcrm-w-full imcrm-max-w-[40px]'} imcrm-min-h-[2px] imcrm-rounded-t imcrm-transition-[filter] group-hover/col:imcrm-brightness-110`}
                                    style={{ height: `${(Math.max(0, row.value) / max) * 100}%`, backgroundColor: color }}
                                    aria-hidden
                                />
                            </div>
                            <span className="imcrm-truncate imcrm-text-center imcrm-text-[11px] imcrm-text-muted-foreground">{name}</span>
                            {compare && (
                                <RowDelta current={row.value} previous={before.get(row.label)} invert={compare.invert === true} className="imcrm-truncate imcrm-text-center imcrm-text-[10px]" />
                            )}
                        </div>
                    );
                })}
                {showAvg && (
                    <div
                        className="imcrm-pointer-events-none imcrm-absolute imcrm-inset-x-0 imcrm-h-px"
                        // El área de las columnas va entre el valor (≈18px) y la etiqueta (≈18px).
                        style={{
                            bottom: `calc(18px + (100% - 36px) * ${avg / max})`,
                            backgroundImage: `repeating-linear-gradient(to right, ${AVG_LINE_COLOR} 0 6px, transparent 6px 10px)`,
                        }}
                        aria-hidden
                    />
                )}
            </div>
        </div>
    );
}

/** La barra que se resalta (la mayor) cuando el estilo resalta y las barras no usan el color de cada opción. */
function highlightIndex(rows: Array<{ value: number }>, highlight: boolean, mode: BarColorMode): number | null {
    if (!highlight || mode === 'options' || rows.length < 2) return null;
    let best = 0;
    rows.forEach((r, i) => {
        if (r.value > rows[best]!.value) best = i;
    });
    return best;
}

function styledBarColor(look: { highlight: boolean }, hi: number | null, i: number): string | null {
    if (!look.highlight || hi === null) return null;
    return i === hi ? CHART_ACCENT : 'var(--imcrm-chart-dim)';
}

/**
 * v0.1.485 (ADR-S117, fase 2) — Barras como LISTA (al estilo de Tremor): el
 * nombre va dentro de una barra de fondo suave y la cifra a la derecha. Lee
 * mejor rankings con nombres largos («Elementor Pro, Rank Math…») que no
 * entran en la columna de etiquetas.
 */
function BarListRows({ rows, colorMap, colorMode, labelMap, onSegment, format, compare, before, tip }: Parameters<typeof BarRows>[0]): JSX.Element {
    const look = useChartLook();
    const hi = highlightIndex(rows, true, colorMode);
    const max = Math.max(...rows.map((r) => r.value), 1);
    const total = rows.reduce((sum, r) => sum + r.value, 0) || 1;
    return (
        <ul className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="imcrm-bar-list">
            {rows.map((row, i) => {
                const pct = (row.value / max) * 100;
                const own = colorMode === 'options' ? barColor(colorMode, colorMap, row.label, i) : CHART_ACCENT;
                const dimmed = look.highlight && colorMode !== 'options' && i !== hi;
                const color = dimmed ? 'var(--imcrm-chart-dim)' : own;
                const navigable = onSegment !== null && !isOthersGroup(row.label);
                const name = othersAwareLabel(row, labelMap);
                return (
                    <li
                        key={row.label}
                        className={`imcrm-grid imcrm-grid-cols-[minmax(0,1fr)_auto] imcrm-items-center imcrm-gap-3 imcrm-rounded-lg${navigable ? ' imcrm-cursor-pointer' : ''}`}
                        aria-label={`${name}: ${format(row.value)}`}
                        data-testid="imcrm-bar-row"
                        {...tip.bind(
                            row.label,
                            () => ({
                                title: name,
                                subtitle: compare?.label,
                                rows: compare
                                    ? compareTipRows(compare, row.value, before.get(row.label), format)
                                    : [{ color: own, value: format(row.value) }, { label: __('Del total'), value: shareText(row.value, total) }],
                                hint: openHint(navigable),
                            }),
                            navigable && onSegment !== null ? () => onSegment(row.label) : null,
                        )}
                    >
                        <div className="imcrm-relative imcrm-h-8 imcrm-min-w-0 imcrm-overflow-hidden imcrm-rounded-lg">
                            <div
                                className="imcrm-absolute imcrm-inset-y-0 imcrm-left-0 imcrm-rounded-lg imcrm-transition-[filter] hover:imcrm-brightness-95"
                                style={{ width: `${Math.max(pct, 1.5)}%`, backgroundColor: color, opacity: dimmed ? 0.55 : i === hi ? 0.3 : 0.16 }}
                                aria-hidden
                            />
                            <span className={`imcrm-relative imcrm-block imcrm-truncate imcrm-px-3 imcrm-text-[13px] imcrm-leading-8 imcrm-text-foreground${i === hi ? ' imcrm-font-semibold' : ''}`}>
                                {name}
                            </span>
                        </div>
                        <span className="imcrm-whitespace-nowrap imcrm-text-right imcrm-text-[13px] imcrm-tabular-nums">
                            <span className="imcrm-font-semibold imcrm-text-foreground">{format(row.value)}</span>
                            {compare ? (
                                <RowDelta current={row.value} previous={before.get(row.label)} invert={compare.invert === true} className="imcrm-ml-1.5 imcrm-text-[11px]" />
                            ) : (
                                <span className="imcrm-ml-1.5 imcrm-text-[11px] imcrm-text-muted-foreground">{((row.value / total) * 100).toFixed(0)} %</span>
                            )}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}
