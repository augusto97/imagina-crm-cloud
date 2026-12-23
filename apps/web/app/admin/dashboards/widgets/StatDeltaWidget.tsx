import { Loader2, TrendingDown, TrendingUp } from 'lucide-react';

import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';
import type { WidgetSpec } from '@/types/dashboard';

import { WidgetError } from './WidgetError';
import { formatMetricValue } from './widgetFormat';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';

interface StatDeltaWidgetProps {
    dashboardId: number;
    widget: WidgetSpec;
}

/**
 * KPI con comparación vs período anterior — el clásico "growth tile"
 * de cualquier dashboard SaaS. Backend computa current + previous
 * + delta_pct sobre 2 ventanas consecutivas de N días definidas en
 * `config.period_days`.
 */
export function StatDeltaWidget({ dashboardId, widget }: StatDeltaWidgetProps): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    const subtitle = useWidgetSubtitle(widget);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);
    const metric = typeof widget.config.metric === 'string' ? widget.config.metric : 'count';
    const fmt = (v: number | string): string => formatMetricValue(v, metric, metricField, { withSymbol: true });

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-1.5">
            <WidgetHeader title={widget.title || __('Crecimiento')} subtitle={subtitle} />

            <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1.5 imcrm-min-h-0">
                {data.isLoading ? (
                    <Loader2 className="imcrm-h-6 imcrm-w-6 imcrm-animate-spin imcrm-text-muted-foreground" />
                ) : loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : data.data && 'previous' in data.data ? (
                    <Body
                        value={data.data.value}
                        previous={data.data.previous}
                        deltaPct={data.data.delta_pct as number | null}
                        periodDays={data.data.period_days as number}
                        format={fmt}
                    />
                ) : null}
            </div>
        </div>
    );
}

function Body({
    value,
    previous,
    deltaPct,
    periodDays,
    format,
}: {
    value: number | string;
    previous: number | string;
    deltaPct: number | null;
    periodDays: number;
    format: (v: number | string) => string;
}): JSX.Element {
    const isUp   = deltaPct !== null && deltaPct >= 0;
    const isDown = deltaPct !== null && deltaPct < 0;
    const Trend  = isUp ? TrendingUp : TrendingDown;

    return (
        <>
            {/* 0.57.42 — número + pill de delta en la MISMA línea
              * (estilo Stripe); la comparación textual va debajo en una
              * línea compacta. Antes el número iba solo y el delta en
              * otra fila → el card necesitaba más alto para lo mismo. */}
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-0.5">
                <span
                    className="imcrm-text-[30px] imcrm-font-semibold imcrm-leading-none imcrm-tracking-tight imcrm-text-foreground"
                    data-kpi-value
                    style={{ '--imcrm-kpi-chars': String(format(value).length) } as React.CSSProperties}
                >
                    {format(value)}
                </span>
                {deltaPct !== null && (
                    <span
                        className={cn(
                            'imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-full imcrm-px-2 imcrm-py-0.5 imcrm-text-[12px] imcrm-font-semibold imcrm-tabular-nums',
                            isUp
                                ? 'imcrm-bg-success/10 imcrm-text-success'
                                : isDown
                                  ? 'imcrm-bg-destructive/10 imcrm-text-destructive'
                                  : 'imcrm-bg-muted imcrm-text-muted-foreground',
                        )}
                    >
                        <Trend className="imcrm-h-3 imcrm-w-3" />
                        {deltaPct > 0 && '+'}
                        {deltaPct.toFixed(1)}%
                    </span>
                )}
            </div>
            <span className="imcrm-text-[12px] imcrm-leading-tight imcrm-text-muted-foreground" data-kpi-caption>
                {sprintf(
                    /* translators: 1: previous period value, 2: previous period days */
                    __('vs %1$s en los %2$d días previos'),
                    format(previous),
                    periodDays,
                )}
            </span>
        </>
    );
}
