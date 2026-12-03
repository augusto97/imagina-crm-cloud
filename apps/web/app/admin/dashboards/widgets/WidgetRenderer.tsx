import { lazy, Suspense } from 'react';

import type { WidgetSpec } from '@/types/dashboard';

import { BarChartWidget } from './BarChartWidget';
import {
    DividerWidget,
    HeadingWidget,
    ImageWidget,
    SpacerWidget,
    TextWidget,
} from './ContentWidgets';
import { FunnelWidget } from './FunnelWidget';
import { GaugeWidget } from './GaugeWidget';
import { KpiWidget } from './KpiWidget';
import { LineChartWidget } from './LineChartWidget';
import { PieChartWidget } from './PieChartWidget';
import { PivotWidget } from './PivotWidget';
import { StatDeltaWidget } from './StatDeltaWidget';
import { TableWidget } from './TableWidget';

// v0.1.462 — el pronóstico se carga a pedido (sólo lo usa quien lo agrega).
const ForecastWidget = lazy(() => import('./ForecastWidget').then((m) => ({ default: m.ForecastWidget })));
// v0.1.486 (ADR-S117, fase 3) — widgets nuevos, cargados aparte.
const InsightsWidget = lazy(() => import('./InsightsWidget').then((m) => ({ default: m.InsightsWidget })));
const HeatmapWidget = lazy(() => import('./HeatmapWidget').then((m) => ({ default: m.HeatmapWidget })));

/**
 * Elige el componente de un widget por su tipo. Compartido por los tableros
 * y la ficha del registro (v0.1.230), que dibuja sus gráficos con los mismos
 * componentes inyectándoles los datos (`WidgetDataOverrideContext`).
 */
export function WidgetRenderer({
    dashboardId,
    widget,
}: {
    dashboardId: number;
    widget: WidgetSpec;
}): JSX.Element {
    switch (widget.type) {
        case 'heading':
            return <HeadingWidget widget={widget} />;
        case 'text':
            return <TextWidget widget={widget} />;
        case 'image':
            return <ImageWidget widget={widget} />;
        case 'divider':
            return <DividerWidget />;
        case 'spacer':
            return <SpacerWidget />;
        case 'kpi':
            return <KpiWidget dashboardId={dashboardId} widget={widget} />;
        case 'gauge':
            return <GaugeWidget dashboardId={dashboardId} widget={widget} />;
        case 'chart_bar':
            return <BarChartWidget dashboardId={dashboardId} widget={widget} />;
        case 'chart_pie':
            return <PieChartWidget dashboardId={dashboardId} widget={widget} />;
        case 'chart_area':
            return <LineChartWidget dashboardId={dashboardId} widget={widget} area />;
        case 'stat_delta':
            return <StatDeltaWidget dashboardId={dashboardId} widget={widget} />;
        case 'table':
            return <TableWidget dashboardId={dashboardId} widget={widget} />;
        case 'funnel':
            return <FunnelWidget dashboardId={dashboardId} widget={widget} />;
        case 'pivot':
            return <PivotWidget dashboardId={dashboardId} widget={widget} />;
        case 'forecast':
            return (
                <Suspense fallback={null}>
                    <ForecastWidget dashboardId={dashboardId} widget={widget} />
                </Suspense>
            );
        case 'insights':
            return (
                <Suspense fallback={null}>
                    <InsightsWidget dashboardId={dashboardId} widget={widget} />
                </Suspense>
            );
        case 'heatmap':
            return (
                <Suspense fallback={null}>
                    <HeatmapWidget dashboardId={dashboardId} widget={widget} />
                </Suspense>
            );
        case 'chart_line':
        default:
            return <LineChartWidget dashboardId={dashboardId} widget={widget} />;
    }
}
