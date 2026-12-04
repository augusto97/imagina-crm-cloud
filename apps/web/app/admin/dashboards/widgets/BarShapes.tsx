import { spreadLabels } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';

import type { ChartTip } from './ChartTip';
import { deltaView, type ReadyCompare } from './compareView';
import type { BreakdownModel } from './breakdownModel';
import { useElementSize } from './useElementSize';
import { displayGroupLabel } from './useChartColors';
import { formatBucketLabel } from './widgetFormat';

// v0.1.488 — la misma función que usa el PDF (en shared).
export { spreadLabels };

/**
 * v0.1.490 — Un rótulo que cabe en `px` (letra de ~12 px): entero, o cortado
 * con «…». En el celular los del «antes → ahora» se salían por los lados.
 */
export function fitLabel(text: string, px: number, charPx = 6.6): string {
    const max = Math.max(3, Math.floor(px / charPx));
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * v0.1.486 (ADR-S117, fase 3) — «Antes → ahora» (gráfico de pendiente): cada
 * categoría es una línea del valor anterior al actual. Lo que cae va en rojo y
 * resalta; lo demás en gris (como los informes de consultoría).
 */
export function SlopeChart({
    rows,
    before,
    compare,
    labelMap,
    format,
    tip,
}: {
    rows: Array<{ label: string; value: number }>;
    before: Map<string, number | null>;
    compare: ReadyCompare;
    labelMap: Map<string, string>;
    format: (n: number) => string;
    tip: ChartTip;
}): JSX.Element {
    const { ref, width } = useElementSize();
    const items = rows.filter((r) => typeof before.get(r.label) === 'number').slice(0, 8);
    const [nowLabel, beforeLabel] = compare.label.split(' vs. ');
    const H = Math.max(160, items.length * 30 + 50);
    const T = 30;
    const B = 14;
    const max = Math.max(1, ...items.flatMap((r) => [r.value, before.get(r.label) ?? 0]));
    const y = (v: number): number => T + (H - T - B) * (1 - v / max);
    // v0.1.490 — en pantallas angostas las columnas se acomodan al ancho
    // (antes tenían mínimos fijos y los rótulos se salían de la tarjeta).
    const narrow = width < 440;
    const lx = narrow ? Math.round(width * 0.4) : Math.max(110, Math.min(width * 0.36, 220));
    const rx = narrow ? Math.round(width * 0.62) : Math.max(lx + 60, width - Math.max(90, Math.min(width * 0.3, 170)));
    const leftPx = lx - 10;
    const rightPx = width - rx - 10;
    const worst = items.reduce<{ label: string; change: number } | null>((a, r) => {
        const p = before.get(r.label) ?? 0;
        const ch = p > 0 ? (r.value - p) / p : 0;
        return ch < 0 && (a === null || ch < a.change) ? { label: r.label, change: ch } : a;
    }, null);
    const leftY = spreadLabels(items.map((r) => y(before.get(r.label) ?? 0)), 13, T, H - B);
    const rightY = spreadLabels(items.map((r) => y(r.value)), 13, T, H - B);
    const invert = compare.invert === true;

    return (
        <div ref={ref} className="imcrm-relative imcrm-w-full" data-testid="imcrm-slope">
            {width > 0 && (
                <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={compare.label}>
                    <text x={lx} y={14} textAnchor="middle" className="imcrm-fill-muted-foreground" style={{ fontSize: 11, fontWeight: 600 }}>{beforeLabel ?? __('Antes')}</text>
                    <text x={rx} y={14} textAnchor="middle" className="imcrm-fill-muted-foreground" style={{ fontSize: 11, fontWeight: 600 }}>{nowLabel ?? __('Ahora')}</text>
                    <line x1={lx} x2={lx} y1={T - 8} y2={H - B} stroke="hsl(var(--imcrm-border))" />
                    <line x1={rx} x2={rx} y1={T - 8} y2={H - B} stroke="hsl(var(--imcrm-border))" />
                    {items.map((r, i) => {
                        const p = before.get(r.label) ?? 0;
                        const d = deltaView(r.value, p, invert);
                        const isWorst = worst !== null && worst.label === r.label;
                        const color = isWorst ? 'hsl(var(--imcrm-destructive))' : 'var(--imcrm-chart-muted)';
                        const name = displayGroupLabel(r.label, labelMap);
                        return (
                            <g key={r.label} {...tip.bind(r.label, () => ({ title: name, subtitle: compare.label, rows: [{ label: beforeLabel ?? __('Antes'), value: format(p) }, { label: nowLabel ?? __('Ahora'), value: format(r.value) }, ...(d ? [{ label: __('Cambio'), value: d.text }] : [])] }))}>
                                <line x1={lx} y1={y(p)} x2={rx} y2={y(r.value)} stroke={color} strokeWidth={isWorst ? 3 : 1.6} />
                                <circle cx={lx} cy={y(p)} r={3.5} fill={color} />
                                <circle cx={rx} cy={y(r.value)} r={3.5} fill={color} />
                                <text x={lx - 8} y={leftY[i]! + 4} textAnchor="end" className={isWorst ? 'imcrm-fill-destructive' : 'imcrm-fill-foreground'} style={{ fontSize: narrow ? 11 : 12, fontWeight: isWorst ? 700 : 400 }}>
                                    {slopeLeft(name, format(p), leftPx)}
                                </text>
                                <text x={rx + 8} y={rightY[i]! + 4} className={isWorst ? 'imcrm-fill-destructive' : 'imcrm-fill-foreground'} style={{ fontSize: narrow ? 11 : 12, fontWeight: isWorst ? 700 : 400 }}>
                                    {slopeRight(format(r.value), d?.text ?? null, rightPx)}
                                </text>
                            </g>
                        );
                    })}
                </svg>
            )}
            {items.length === 0 && <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('No hay valores del período anterior para comparar.')}</p>}
            {tip.layer}
        </div>
    );
}

/**
 * v0.1.486 (ADR-S117, fase 3) — «Seguimiento por día»: un bloque por día con
 * el color de la opción que más pesó ese día (por ejemplo, el estado de los
 * cobros: al día, tarde, fallido), como los monitores de disponibilidad.
 */
export function TrackerBlocks({ model, format, tip }: { model: BreakdownModel; format: (n: number) => string; tip: ChartTip }): JSX.Element {
    const groups = model.groups.filter((g) => g.key !== '(sin valor)');
    const color = new Map(model.series.map((s) => [s.key, s.color] as const));
    const name = new Map(model.series.map((s) => [s.key, s.label] as const));
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2" data-testid="imcrm-tracker">
            <div className="imcrm-flex imcrm-h-8 imcrm-gap-[3px]">
                {groups.map((g) => {
                    let top: string | null = null;
                    for (const [k, v] of g.values) if (top === null || v > (g.values.get(top) ?? 0)) top = k;
                    return (
                        <span
                            key={g.key}
                            className="imcrm-min-w-[3px] imcrm-flex-1 imcrm-rounded-[3px]"
                            style={{ background: top !== null ? color.get(top) : 'hsl(var(--imcrm-muted))' }}
                            data-testid="imcrm-tracker-day"
                            {...tip.bind(g.key, () => ({
                                title: formatBucketLabel(g.label),
                                rows: [...g.values.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ color: color.get(k), label: name.get(k) ?? k, value: format(v) })),
                            }))}
                        />
                    );
                })}
            </div>
            <div className="imcrm-flex imcrm-justify-between imcrm-gap-2 imcrm-text-[11px] imcrm-text-muted-foreground">
                <span>{groups[0] ? formatBucketLabel(groups[0].label) : ''}</span>
                <span>{groups.length > 0 ? formatBucketLabel(groups[groups.length - 1]!.label) : ''}</span>
            </div>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-x-3 imcrm-gap-y-1 imcrm-text-[11px] imcrm-text-muted-foreground">
                {model.series.map((s) => (
                    <span key={s.key} className="imcrm-inline-flex imcrm-items-center imcrm-gap-1.5">
                        <span className="imcrm-h-2 imcrm-w-2 imcrm-rounded-sm" style={{ background: s.color }} />
                        {s.label}
                    </span>
                ))}
            </div>
            {tip.layer}
        </div>
    );
}

/** Rótulo de la izquierda: «Nombre · antes» si cabe; si no, el nombre cortado y la cifra entera. */
export function slopeLeft(name: string, before: string, px: number): string {
    const full = `${name} · ${before}`;
    if (full.length * 6.6 <= px) return full;
    return `${fitLabel(name, px - (before.length + 3) * 6.6)} · ${before}`;
}

/** Rótulo de la derecha: «cifra (variación)» si cabe; si no, sólo la cifra (la variación sigue en el recuadro). */
export function slopeRight(value: string, delta: string | null, px: number): string {
    const full = delta ? `${value} (${delta})` : value;
    return full.length * 6.6 <= px ? full : fitLabel(value, px);
}
