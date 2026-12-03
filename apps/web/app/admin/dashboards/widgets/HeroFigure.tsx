import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { chipClass, deltaView, type ReadyCompare } from './compareView';
import { splitAffixes } from './splitAffixes';

/**
 * v0.1.485 (ADR-S117, fase 2) — La «cifra principal» de un gráfico de línea
 * o área: el total grande (moneda y unidad más chicas), la variación en una
 * píldora y, debajo, cuánto era antes. Arriba del gráfico comparado, como
 * abren los tableros de Stripe o Mercury.
 */
export function HeroFigure({
    value,
    previous,
    compare,
    format,
}: {
    value: number;
    previous: number | null;
    compare: ReadyCompare | null;
    format: (n: number) => string;
}): JSX.Element {
    const parts = splitAffixes(format(value));
    const delta = previous !== null && compare ? deltaView(value, previous, compare.invert === true) : null;
    const before = compare?.label.split(' vs. ')[1] ?? null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1" data-testid="imcrm-hero-figure">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-baseline imcrm-gap-x-3 imcrm-gap-y-1">
                <span className="imcrm-text-[40px] imcrm-font-semibold imcrm-leading-none imcrm-tracking-tight imcrm-text-foreground" data-kpi-value data-hero-value>
                    {parts.lead !== '' && <span className="imcrm-text-[0.6em] imcrm-font-medium imcrm-text-muted-foreground">{parts.lead}</span>}
                    {parts.core}
                    {parts.trail !== '' && <span className="imcrm-text-[0.6em] imcrm-font-medium imcrm-text-muted-foreground">{parts.trail}</span>}
                </span>
                {delta && (
                    <span className={cn('imcrm-inline-flex imcrm-items-center imcrm-rounded-full imcrm-px-2 imcrm-py-0.5 imcrm-text-[12px] imcrm-font-semibold imcrm-tabular-nums', chipClass(delta.tone))}>
                        {delta.text}
                    </span>
                )}
            </div>
            {previous !== null && (
                <p className="imcrm-text-[12.5px] imcrm-text-muted-foreground">
                    {before ? sprintf(__('%1$s: %2$s'), before, format(previous)) : sprintf(__('Antes: %s'), format(previous))}
                </p>
            )}
        </div>
    );
}

/** Leyenda corta para la cifra principal: la línea de ahora y la de antes (punteada). */
export function HeroLegend({ compare, highlight }: { compare: ReadyCompare; highlight: boolean }): JSX.Element {
    const [now, before] = compare.label.split(' vs. ');
    return (
        <span className="imcrm-flex imcrm-flex-wrap imcrm-gap-3 imcrm-text-[12px] imcrm-text-muted-foreground" data-testid="imcrm-hero-legend">
            <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1.5">
                <span className="imcrm-h-[3px] imcrm-w-3.5 imcrm-rounded-full" style={{ background: 'var(--imcrm-chart-accent)' }} />
                {now ?? __('Ahora')}
            </span>
            <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1.5">
                <span
                    className="imcrm-w-3.5"
                    style={highlight ? { height: 2, background: 'var(--imcrm-chart-muted)' } : { borderTop: '2px dashed hsl(var(--imcrm-muted-foreground))' }}
                />
                {before ?? __('Antes')}
            </span>
        </span>
    );
}
