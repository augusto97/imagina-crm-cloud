import { __ } from '@/lib/i18n';

import { RowDelta } from './CompareParts';
import { compareTipRows, openHint, shareText, useChartTip } from './ChartTip';
import type { ReadyCompare } from './compareView';
import { categoryColor, inkOn, isOthersGroup, othersAwareLabel } from './useChartColors';

/**
 * v0.1.478 (ADR-S116) — «Barra segmentada»: la forma de torta para mostrar
 * un todo partido en sus partes (`config.pie_style: 'bar'`). Una barra alta
 * de 28 px con cada parte en su bloque (2 px de aire entre bloques, esquinas
 * de 4 px), el % adentro sólo si entra, y la leyenda debajo con el nombre,
 * el valor y el %. Se lee mejor que un aro cuando las partes se parecen.
 */
export function SegmentedBar({
    rows,
    format,
    colorMap,
    labelMap,
    onSegment,
    compare,
    before,
}: {
    rows: Array<{ label: string; value: number; others?: number }>;
    format: (n: number) => string;
    colorMap: Map<string, string>;
    labelMap: Map<string, string>;
    onSegment: ((label: string) => void) | null;
    compare: ReadyCompare | null;
    before: Map<string, number | null>;
}): JSX.Element {
    const tip = useChartTip();
    const positive = rows.filter((r) => r.value > 0);
    const total = positive.reduce((s, r) => s + r.value, 0) || 1;
    const colorOf = (label: string): string => categoryColor(colorMap, label, rows.findIndex((r) => r.label === label));
    const summary = positive.map((r) => `${othersAwareLabel(r, labelMap)} ${format(r.value)} (${shareText(r.value, total)})`).join(', ');

    return (
        <div className="imcrm-flex imcrm-w-full imcrm-flex-col imcrm-gap-4" data-testid="imcrm-segmented-bar">
            {tip.layer}
            <div className="imcrm-flex imcrm-h-7 imcrm-w-full imcrm-gap-0.5" role="img" aria-label={summary}>
                {positive.map((row) => {
                    const share = (row.value / total) * 100;
                    const color = colorOf(row.label);
                    const name = othersAwareLabel(row, labelMap);
                    const navigable = onSegment !== null && !isOthersGroup(row.label);
                    return (
                        <div
                            key={row.label}
                            className={`imcrm-flex imcrm-min-w-[4px] imcrm-items-center imcrm-overflow-hidden imcrm-whitespace-nowrap imcrm-rounded imcrm-pl-2 imcrm-text-[12px] imcrm-font-semibold imcrm-tabular-nums imcrm-transition-[filter] hover:imcrm-brightness-110${navigable ? ' imcrm-cursor-pointer' : ''}`}
                            style={{ flex: `${row.value} 1 0`, backgroundColor: color, color: inkOn(color) }}
                            data-testid="imcrm-segment"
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
                            {/* El % adentro sólo si entra con aire; si no, queda en la leyenda. */}
                            {share >= 12 ? `${share.toFixed(0)} %` : ''}
                        </div>
                    );
                })}
            </div>
            <ul className="imcrm-flex imcrm-flex-col imcrm-text-[13px]">
                {rows.map((row) => {
                    const share = row.value > 0 ? (row.value / total) * 100 : 0;
                    return (
                        <li
                            key={row.label}
                            className="imcrm-grid imcrm-grid-cols-[12px_minmax(0,1fr)_auto_3rem] imcrm-items-center imcrm-gap-2.5 imcrm-border-b imcrm-border-border/50 imcrm-py-1.5 last:imcrm-border-b-0"
                        >
                            <span className="imcrm-h-2.5 imcrm-w-2.5 imcrm-rounded-sm" style={{ backgroundColor: colorOf(row.label) }} aria-hidden />
                            <span className="imcrm-truncate imcrm-text-foreground/80" title={othersAwareLabel(row, labelMap)}>
                                {othersAwareLabel(row, labelMap)}
                            </span>
                            <span className="imcrm-font-semibold imcrm-tabular-nums imcrm-text-foreground">{format(row.value)}</span>
                            {compare ? (
                                <RowDelta current={row.value} previous={before.get(row.label)} invert={compare.invert === true} className="imcrm-text-right imcrm-text-[11px]" />
                            ) : (
                                <span className="imcrm-text-right imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground">{share.toFixed(0)} %</span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
