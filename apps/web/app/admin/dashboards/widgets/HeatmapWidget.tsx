import { Loader2 } from 'lucide-react';

import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import type { WidgetSpec } from '@/types/dashboard';

import { useChartTip } from './ChartTip';
import { WidgetError } from './WidgetError';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';
import { formatMetricValue } from './widgetFormat';
import { useChartLook } from '../dashboardStyle';

const DAYS = [__('Lun'), __('Mar'), __('Mié'), __('Jue'), __('Vie'), __('Sáb'), __('Dom')];
const DAYS_LONG = [__('lunes'), __('martes'), __('miércoles'), __('jueves'), __('viernes'), __('sábado'), __('domingo')];
/** Cinco tonos de UN color (de casi nada a lleno): magnitud, no categorías. */
const LEVELS = [10, 26, 44, 66, 100];

interface Cell {
    day: number;
    hour: number | null;
    value: number;
}

/** El nivel (0–4) de un valor; 0 sin valor se pinta aparte. */
export function heatLevel(value: number, max: number): number {
    if (max <= 0 || value <= 0) return -1;
    return Math.min(4, Math.floor((value / max) * 5 - 1e-9));
}

/** «martes, de 10 a 11» — el pico del mapa (o null si está vacío). */
export function heatPeak(cells: Cell[], hours: boolean): { day: number; hour: number | null; text: string } | null {
    const best = cells.reduce<Cell | null>((a, c) => (c.value > 0 && (a === null || c.value > a.value) ? c : a), null);
    if (!best) return null;
    const day = DAYS_LONG[best.day - 1] ?? '';
    const text = hours && best.hour !== null ? sprintf(__('%1$s, de %2$s a %3$s'), day, `${best.hour}:00`, `${best.hour + 1}:00`) : day;
    return { day: best.day, hour: best.hour, text };
}

/**
 * v0.1.486 (ADR-S117, fase 3) — Mapa de calor «cuándo pasa»: día de la semana
 * × hora del día (o sólo el día, si la fecha no tiene hora), en tonos de un
 * solo color. Arriba, una frase con el pico.
 */
export function HeatmapWidget({ dashboardId, widget }: { dashboardId: number; widget: WidgetSpec }): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    const subtitle = useWidgetSubtitle(widget);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metric = typeof widget.config.metric === 'string' ? widget.config.metric : 'count';
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);
    const fmt = (n: number): string => formatMetricValue(n, metric, metricField);
    const tip = useChartTip();
    const look = useChartLook();
    const raw = data.data && 'heatmap' in data.data ? (data.data as { heatmap: { cells: Array<{ day: number; hour: number | null; value: number | string }>; hours: boolean; unavailable?: string } }).heatmap : null;
    const cells: Cell[] = (raw?.cells ?? []).map((c) => ({ ...c, value: typeof c.value === 'number' ? c.value : Number(c.value) || 0 }));
    const hours = raw?.hours === true;
    const max = cells.reduce((m, c) => Math.max(m, c.value), 0);
    const peak = heatPeak(cells, hours);
    const used = cells.filter((c) => c.value > 0 && c.hour !== null).map((c) => c.hour!);
    // Las horas con datos (al menos de 8 a 18, para que una mañana sola no se vea como un día entero).
    const from = hours ? Math.min(8, ...(used.length ? used : [8])) : 0;
    const to = hours ? Math.max(18, ...(used.length ? used : [18])) : 0;
    const hourCols = hours ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [null];
    const valueAt = (day: number, hour: number | null): number => cells.find((c) => c.day === day && c.hour === hour)?.value ?? 0;
    const bg = (v: number): string => {
        const lvl = heatLevel(v, max);
        return lvl < 0 ? 'hsl(var(--imcrm-muted) / 0.6)' : `color-mix(in srgb, var(--imcrm-chart-accent) ${LEVELS[lvl]}%, hsl(var(--imcrm-card)))`;
    };

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-min-h-0 imcrm-flex-col imcrm-gap-3">
            <WidgetHeader title={widget.title || __('Cuándo pasa')} subtitle={subtitle} />
            {data.isLoading ? (
                <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
            ) : loadFailed(data) ? (
                <WidgetError error={data.error} />
            ) : raw?.unavailable ? (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">{raw.unavailable}</p>
            ) : !peak ? (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Sin datos.')}</p>
            ) : (
                <>
                    <p className="imcrm-text-[13.5px] imcrm-text-foreground/85" data-testid="imcrm-heatmap-peak">
                        {__('El pico es el')} <b className="imcrm-font-semibold imcrm-text-foreground">{peak.text}</b>.
                    </p>
                    {!hours ? (
                        // Una fecha sin hora: una fila con los siete días y su cifra.
                        <div className="imcrm-grid imcrm-grid-cols-7 imcrm-gap-1.5" data-testid="imcrm-heatmap">
                            {DAYS.map((d, di) => {
                                const v = valueAt(di + 1, null);
                                const strong = heatLevel(v, max) >= 3;
                                return (
                                    <div key={d} className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-items-center imcrm-gap-1">
                                        <span
                                            className="imcrm-flex imcrm-h-10 imcrm-w-full imcrm-items-center imcrm-justify-center imcrm-truncate imcrm-rounded-md imcrm-px-1 imcrm-text-[11px] imcrm-font-semibold imcrm-tabular-nums"
                                            style={{ background: bg(v), color: strong ? '#ffffff' : undefined, boxShadow: peak.day === di + 1 && look.glow ? '0 0 12px color-mix(in srgb, var(--imcrm-chart-accent) 60%, transparent)' : undefined }}
                                            data-testid="imcrm-heatmap-cell"
                                            {...tip.bind(`d-${di}`, () => ({ title: DAYS_LONG[di]!, rows: [{ value: fmt(v) }] }))}
                                        >
                                            {fmt(v)}
                                        </span>
                                        <span className="imcrm-text-[10.5px] imcrm-text-muted-foreground">{d}</span>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                    <div className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-x-auto imcrm-overflow-y-hidden">
                        <div
                            className="imcrm-grid imcrm-gap-[3px]"
                            style={{ gridTemplateColumns: `2.25rem repeat(${hourCols.length}, minmax(${hours ? 14 : 28}px, 1fr))`, minWidth: hours ? hourCols.length * 17 + 40 : undefined }}
                            data-testid="imcrm-heatmap"
                        >
                            {DAYS.map((d, di) => (
                                <div key={d} className="imcrm-contents">
                                    <span className="imcrm-self-center imcrm-text-[10.5px] imcrm-text-muted-foreground">{d}</span>
                                    {hourCols.map((h) => {
                                        const v = valueAt(di + 1, h);
                                        const isPeak = peak.day === di + 1 && peak.hour === h;
                                        return (
                                            <span
                                                key={`${d}-${h}`}
                                                className="imcrm-h-6 imcrm-rounded-[4px]"
                                                style={{ background: bg(v), boxShadow: isPeak && look.glow ? '0 0 12px color-mix(in srgb, var(--imcrm-chart-accent) 60%, transparent)' : undefined }}
                                                data-testid="imcrm-heatmap-cell"
                                                {...tip.bind(`${di}-${h}`, () => ({
                                                    title: h === null ? DAYS_LONG[di]! : sprintf(__('%1$s, %2$s a %3$s'), DAYS_LONG[di]!, `${h}:00`, `${h + 1}:00`),
                                                    rows: [{ value: fmt(v) }],
                                                }))}
                                            />
                                        );
                                    })}
                                </div>
                            ))}
                            {hours && (
                                <>
                                    <span />
                                    {hourCols.map((h) => (
                                        <span key={`h-${h}`} className="imcrm-text-center imcrm-text-[10px] imcrm-text-muted-foreground">
                                            {h !== null && h % 2 === 0 ? h : ''}
                                        </span>
                                    ))}
                                </>
                            )}
                        </div>
                    </div>
                    )}
                    <div className="imcrm-flex imcrm-items-center imcrm-justify-end imcrm-gap-1.5 imcrm-text-[10.5px] imcrm-text-muted-foreground">
                        {__('menos')}
                        {LEVELS.map((l) => (
                            <span key={l} className="imcrm-h-2 imcrm-w-4 imcrm-rounded-sm" style={{ background: `color-mix(in srgb, var(--imcrm-chart-accent) ${l}%, hsl(var(--imcrm-card)))` }} />
                        ))}
                        {__('más')}
                    </div>
                    {tip.layer}
                </>
            )}
        </div>
    );
}
