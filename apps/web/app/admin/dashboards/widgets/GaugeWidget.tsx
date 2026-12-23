import { useId } from 'react';
import { Loader2 } from 'lucide-react';

import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { withAffixes } from '@/lib/affixes';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import type { WidgetSpec } from '@/types/dashboard';

import { WidgetError } from './WidgetError';
import { formatMetricValue } from './widgetFormat';
import { CompareDeltaLine } from './CompareParts';
import { widgetCompareOf } from './compareView';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';

interface GaugeWidgetProps {
    dashboardId: number;
    widget: WidgetSpec;
}

/**
 * Medidor semicircular (v0.1.99): progreso de una métrica contra una
 * META (`config.goal`). El backend evalúa igual que un KPI ({value});
 * el arco, el % y los colores son del front. Colores por tramo:
 * <50% rose, 50-99% amber, ≥100% emerald.
 */
export function GaugeWidget({ dashboardId, widget }: GaugeWidgetProps): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    const subtitle = useWidgetSubtitle(widget);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);
    const metric = typeof widget.config.metric === 'string' ? widget.config.metric : 'count';
    const fmt = (n: number): string => formatMetricValue(n, metric, metricField, { withSymbol: prefix === '' });
    const goal = typeof widget.config.goal === 'number' && widget.config.goal > 0
        ? widget.config.goal
        : 100;
    const prefix = typeof widget.config.prefix === 'string' ? widget.config.prefix : '';
    const suffix = typeof widget.config.suffix === 'string' ? widget.config.suffix : '';

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-1.5 imcrm-min-h-0">
            <WidgetHeader title={widget.title || __('Progreso')} subtitle={subtitle} />
            <div className="imcrm-flex imcrm-flex-1 imcrm-items-center imcrm-justify-center imcrm-min-h-0">
                {data.isLoading ? (
                    <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
                ) : loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : data.data && 'value' in data.data ? (
                    <div className="imcrm-flex imcrm-h-full imcrm-w-full imcrm-flex-col imcrm-items-center imcrm-justify-center imcrm-gap-1 imcrm-min-h-0">
                        <div className="imcrm-flex imcrm-w-full imcrm-flex-1 imcrm-items-center imcrm-justify-center imcrm-min-h-0">
                            {(() => {
                                const props = {
                                    value: typeof data.data.value === 'number' ? data.data.value : 0,
                                    previous: (() => {
                                        const c = widgetCompareOf(data.data);
                                        return c && typeof c.value === 'number' ? c.value : null;
                                    })(),
                                    goal,
                                    prefix,
                                    suffix,
                                    fmt,
                                };
                                // v0.1.485 (ADR-S117, fase 2) — la forma del medidor.
                                return widget.config.gauge_style === 'ring' ? (
                                    <GaugeRing {...props} />
                                ) : widget.config.gauge_style === 'bar' ? (
                                    <GaugeBar {...props} />
                                ) : (
                                    <Gauge {...props} />
                                );
                            })()}
                        </div>
                        <CompareDeltaLine
                            compare={widgetCompareOf(data.data)}
                            current={data.data.value}
                            format={fmt}
                            affix={(s) => withAffixes(s, prefix, suffix)}
                        />
                    </div>
                ) : null}
            </div>
        </div>
    );
}

function Gauge({
    value,
    previous,
    goal,
    prefix,
    suffix,
    fmt,
}: {
    value: number;
    /** v0.1.462 — el valor del período con el que se compara (una marca en el arco). */
    previous: number | null;
    goal: number;
    prefix: string;
    suffix: string;
    fmt: (n: number) => string;
}): JSX.Element {
    const pct = Math.max(0, Math.min(1, value / goal));
    const color = pct >= 1
        ? 'hsl(152 60% 40%)'
        : pct >= 0.5
            ? 'hsl(38 92% 50%)'
            : 'hsl(347 77% 55%)';

    // Semicírculo: arco de 180° (de izquierda a derecha), radio 40 en un
    // viewBox 100×58 (deja lugar para el número debajo del arco).
    const r = 40;
    const cx = 50;
    const cy = 50;
    const halfCirc = Math.PI * r;
    // El progreso se pinta con dasharray sobre el MISMO path del arco.
    const arcPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;

    return (
        <div className="imcrm-relative imcrm-flex imcrm-h-full imcrm-w-full imcrm-max-w-[240px] imcrm-items-center imcrm-justify-center">
            <svg viewBox="0 0 100 58" className="imcrm-h-full imcrm-w-full" preserveAspectRatio="xMidYMid meet">
                <path
                    d={arcPath}
                    fill="none"
                    strokeWidth="9"
                    strokeLinecap="round"
                    className="imcrm-stroke-muted"
                />
                <path
                    d={arcPath}
                    fill="none"
                    strokeWidth="9"
                    strokeLinecap="round"
                    stroke={color}
                    strokeDasharray={`${(pct * halfCirc).toFixed(1)} ${halfCirc.toFixed(1)}`}
                />
                {previous !== null && (() => {
                    // Marca de «antes» sobre el arco: dónde llegaba el período anterior.
                    const p = Math.max(0, Math.min(1, previous / goal));
                    const a = Math.PI * (1 - p);
                    const x1 = cx + (r - 7) * Math.cos(a);
                    const y1 = cy - (r - 7) * Math.sin(a);
                    const x2 = cx + (r + 7) * Math.cos(a);
                    const y2 = cy - (r + 7) * Math.sin(a);
                    return (
                        <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="1.6" strokeDasharray="2 1.5" className="imcrm-stroke-muted-foreground" data-testid="imcrm-gauge-previous">
                            <title>{`${__('Antes')}: ${withAffixes(fmt(previous), prefix, suffix)}`}</title>
                        </line>
                    );
                })()}
                <text
                    x={cx}
                    y={cy - 8}
                    textAnchor="middle"
                    className="imcrm-fill-foreground"
                    style={{ fontSize: 14, fontWeight: 700 }}
                >
                    {(pct * 100).toFixed(0)}%
                </text>
                <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    className="imcrm-fill-muted-foreground"
                    style={{ fontSize: 6.5, fontWeight: 500 }}
                >
                    {withAffixes(fmt(value), prefix, suffix)}
                    {' / '}
                    {withAffixes(fmt(goal), prefix, suffix)}
                </text>
            </svg>
        </div>
    );
}

interface GaugeProps {
    value: number;
    previous: number | null;
    goal: number;
    prefix: string;
    suffix: string;
    fmt: (n: number) => string;
}

/**
 * v0.1.485 (ADR-S117, fase 2) — Medidor como ANILLO completo con degradado
 * (del color de los gráficos al violeta) y el % grande al centro; una marca
 * fina dice dónde llegaba el período anterior.
 */
function GaugeRing({ value, previous, goal, prefix, suffix, fmt }: GaugeProps): JSX.Element {
    const gid = `imcrm-ring-${useId().replace(/:/g, '')}`;
    const pct = Math.max(0, Math.min(1, value / goal));
    const r = 40;
    const c = 2 * Math.PI * r;
    const prevPct = previous !== null ? Math.max(0, Math.min(1, previous / goal)) : null;
    return (
        <div className="imcrm-flex imcrm-h-full imcrm-w-full imcrm-items-center imcrm-justify-center" data-testid="imcrm-gauge-ring">
            <svg viewBox="0 0 100 100" className="imcrm-h-full imcrm-max-h-[200px] imcrm-w-auto imcrm-max-w-full" role="img" aria-label={`${(pct * 100).toFixed(0)}% ${__('de la meta')}`}>
                <defs>
                    <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="var(--imcrm-cat-3)" />
                        <stop offset="100%" stopColor="var(--imcrm-chart-accent)" />
                    </linearGradient>
                </defs>
                <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8" className="imcrm-stroke-muted" />
                <circle
                    cx="50"
                    cy="50"
                    r={r}
                    fill="none"
                    strokeWidth="8"
                    strokeLinecap="round"
                    stroke={`url(#${gid})`}
                    strokeDasharray={`${(pct * c).toFixed(1)} ${c.toFixed(1)}`}
                    transform="rotate(-90 50 50)"
                />
                {prevPct !== null && (() => {
                    const a = -Math.PI / 2 + prevPct * 2 * Math.PI;
                    return (
                        <line
                            x1={50 + (r - 7) * Math.cos(a)}
                            y1={50 + (r - 7) * Math.sin(a)}
                            x2={50 + (r + 7) * Math.cos(a)}
                            y2={50 + (r + 7) * Math.sin(a)}
                            strokeWidth="1.6"
                            className="imcrm-stroke-muted-foreground"
                            data-testid="imcrm-gauge-previous"
                        >
                            <title>{`${__('Antes')}: ${withAffixes(fmt(previous!), prefix, suffix)}`}</title>
                        </line>
                    );
                })()}
                <text x="50" y="50" textAnchor="middle" className="imcrm-fill-foreground" style={{ fontSize: 17, fontWeight: 700 }}>
                    {(pct * 100).toFixed(0)}%
                </text>
                <text x="50" y="62" textAnchor="middle" className="imcrm-fill-muted-foreground" style={{ fontSize: 6 }}>
                    {withAffixes(fmt(value), prefix, suffix)} / {withAffixes(fmt(goal), prefix, suffix)}
                </text>
            </svg>
        </div>
    );
}

/**
 * v0.1.485 (ADR-S117, fase 2) — Medidor como BARRA con marcador: la cifra
 * grande, cuánto falta, una barra de avance y la marca del período anterior
 * (como la «CategoryBar» de Tremor). Entra en tarjetas bajas y anchas.
 */
function GaugeBar({ value, previous, goal, prefix, suffix, fmt }: GaugeProps): JSX.Element {
    const pct = Math.max(0, Math.min(1, value / goal));
    const left = goal - value;
    const prevPct = previous !== null ? Math.max(0, Math.min(1, previous / goal)) : null;
    return (
        <div className="imcrm-flex imcrm-w-full imcrm-flex-col imcrm-gap-2.5" data-testid="imcrm-gauge-bar">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-baseline imcrm-justify-between imcrm-gap-x-3 imcrm-gap-y-1">
                <span className="imcrm-text-[28px] imcrm-font-semibold imcrm-leading-none imcrm-tracking-tight" data-kpi-value>
                    {withAffixes(fmt(value), prefix, suffix)}
                </span>
                <span className="imcrm-text-[12.5px] imcrm-text-muted-foreground">
                    <b className="imcrm-font-semibold imcrm-text-foreground">{(pct * 100).toFixed(0)}%</b> {__('de')} {withAffixes(fmt(goal), prefix, suffix)}
                    {left > 0 && <> · {__('faltan')} <b className="imcrm-font-semibold imcrm-text-foreground">{withAffixes(fmt(left), prefix, suffix)}</b></>}
                </span>
            </div>
            <div className="imcrm-relative imcrm-pt-1">
                <div className="imcrm-h-2.5 imcrm-w-full imcrm-overflow-hidden imcrm-rounded-full imcrm-bg-muted">
                    <div
                        className="imcrm-h-full imcrm-rounded-full"
                        style={{ width: `${pct * 100}%`, background: pct >= 1 ? 'hsl(152 60% 40%)' : 'linear-gradient(90deg, var(--imcrm-cat-3), var(--imcrm-chart-accent))' }}
                    />
                </div>
                {prevPct !== null && (
                    <span
                        className="imcrm-absolute imcrm-top-0 imcrm-h-[18px] imcrm-w-0.5 imcrm-rounded-full imcrm-bg-foreground"
                        style={{ left: `calc(${prevPct * 100}% - 1px)` }}
                        title={`${__('Antes')}: ${withAffixes(fmt(previous!), prefix, suffix)}`}
                        data-testid="imcrm-gauge-previous"
                    />
                )}
            </div>
        </div>
    );
}
