import { Loader2, Sparkles, TrendingDown, TrendingUp, Trophy } from 'lucide-react';

import { useWidgetData } from '@/hooks/useDashboards';
import { useFields } from '@/hooks/useFields';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import type { WidgetSpec } from '@/types/dashboard';

import { WidgetError } from './WidgetError';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';
import { formatBucketLabel, formatMetricValue } from './widgetFormat';
import { isAdditiveMetric } from './compareView';
import { buildInsights, type Insight } from '@imagina-base/shared';
import { displayGroupLabel, groupKeysOf, useGroupLabelMap } from './useChartColors';

const ICONS: Record<Insight['kind'], typeof Trophy> = {
    total: Sparkles,
    best: Trophy,
    leader: Trophy,
    drop: TrendingDown,
    gain: TrendingUp,
};

const TONE: Record<Insight['tone'], string> = {
    good: 'imcrm-bg-emerald-500/15 imcrm-text-emerald-700 dark:imcrm-text-emerald-300',
    bad: 'imcrm-bg-rose-500/15 imcrm-text-rose-700 dark:imcrm-text-rose-300',
    neutral: 'imcrm-bg-primary/10 imcrm-text-primary',
};

/**
 * v0.1.486 (ADR-S117, fase 3) — «Lo más importante»: tres o cuatro frases con
 * lo que hay que saber del período (cuánto fue, el mejor mes, quién lidera,
 * qué cayó), armadas por reglas sobre la tendencia y el ranking comparados.
 */
export function InsightsWidget({ dashboardId, widget }: { dashboardId: number; widget: WidgetSpec }): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    const subtitle = useWidgetSubtitle(widget);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const metric = typeof widget.config.metric === 'string' ? widget.config.metric : 'count';
    const metricField = fields.data?.find((f) => f.id === widget.config.metric_field_id);
    const groupId = typeof widget.config.group_by_field_id === 'number' ? widget.config.group_by_field_id : undefined;
    const payload = (data.data && 'insights' in data.data ? (data.data as { insights: { trend?: unknown; ranking?: unknown } }).insights : null) ?? null;
    const labels = useGroupLabelMap(widget.list_id > 0 ? widget.list_id : undefined, groupId, groupKeysOf(payload?.ranking));
    const fmt = (n: number): string => formatMetricValue(n, metric, metricField);
    const insights = payload
        ? buildInsights(payload, {
              metricLabel: widget.title && widget.title !== __('Lo más importante') ? widget.title : metricField?.label ?? __('Registros'),
              additive: isAdditiveMetric(metric),
              format: fmt,
              bucketLabel: formatBucketLabel,
              groupLabel: (k) => displayGroupLabel(k, labels),
              pct: (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatNumber(Math.abs(n), { maxFrac: 1 })} %`,
          })
        : [];

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-min-h-0 imcrm-flex-col imcrm-gap-3">
            <WidgetHeader
                title={widget.title || __('Lo más importante')}
                subtitle={subtitle}
            />
            {data.isLoading ? (
                <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
            ) : loadFailed(data) ? (
                <WidgetError error={data.error} />
            ) : insights.length === 0 ? (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Todavía no hay datos suficientes para sacar conclusiones.')}</p>
            ) : (
                <ul className="imcrm-flex imcrm-min-h-0 imcrm-flex-col imcrm-gap-3 imcrm-overflow-y-auto imcrm-overflow-x-hidden" data-testid="imcrm-insights">
                    {insights.map((ins, i) => {
                        const Icon = ICONS[ins.kind];
                        return (
                            <li key={i} className="imcrm-flex imcrm-items-start imcrm-gap-3" data-insight={ins.kind}>
                                <span className={cn('imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg', TONE[ins.tone])}>
                                    <Icon className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                </span>
                                <p className="imcrm-text-[13.5px] imcrm-leading-relaxed imcrm-text-foreground/85">
                                    {ins.parts.map((p, j) =>
                                        p.strong ? (
                                            <b key={j} className="imcrm-font-semibold imcrm-text-foreground">
                                                {p.text}
                                            </b>
                                        ) : (
                                            <span key={j}>{p.text}</span>
                                        ),
                                    )}
                                </p>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
