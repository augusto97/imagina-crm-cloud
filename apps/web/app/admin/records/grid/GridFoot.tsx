import { memo, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

import type { AggregatesResponse } from '@/hooks/useAggregates';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { FooterAggregateCell, type AggregateKind } from '../views/FooterAggregateCell';
import type { GridColumn } from './columns';
import { FROZEN_EDGE_SHADOW, type FrozenLayout } from './frozen';
import { leavesTable } from './GridHead';
import { stickyStyle } from './GridRow';
import { slotsWith, type ColumnWindow } from './useColumnWindow';

interface GridFootProps {
    columns: readonly GridColumn[];
    win: ColumnWindow;
    frozen: FrozenLayout;
    showFrozenEdge: boolean;
    onAddRecord?: () => void;
    /** Cálculo elegido por columna. */
    kinds?: Readonly<Record<string, string>>;
    onKindsChange?: (next: Record<string, string>) => void;
    totals: AggregatesResponse['totals'] | undefined;
    totalCount: number;
    /** «Calcular» del menú de la columna: abre el selector de esa columna. */
    calcRequest: { columnId: string; n: number } | null;
    filler: boolean;
}

/**
 * El pie de la tabla (y de cada grupo): «Agregar registro» en la primera
 * columna y el cálculo elegido (o «Calcular», al pasar el mouse) en las demás.
 */
export const GridFoot = memo(function GridFoot({
    columns, win, frozen, showFrozenEdge, onAddRecord, kinds, onKindsChange, totals, totalCount, calcRequest, filler,
}: GridFootProps): JSX.Element | null {
    const [focused, setFocused] = useState<string | null>(null);
    const slots = useMemo(() => {
        const keep = columns.findIndex((c) => c.id === focused);
        return slotsWith(win, keep >= 0 ? [keep] : []);
    }, [win, columns, focused]);
    if (!onAddRecord && !onKindsChange) return null;
    return (
        <tfoot
            className="imcrm-group/footer"
            onFocus={(e) => {
                const id = (e.target as HTMLElement).closest<HTMLElement>('td[data-col]')?.dataset.col;
                if (id !== undefined) setFocused(id);
            }}
            onBlur={(e) => {
                if (leavesTable(e)) setFocused(null);
            }}
        >
            <tr>
                <td className="imcrm-w-7" />
                {slots.map((slot) => {
                    if (slot.kind === 'gap') return <td key={`gap-${slot.from}`} aria-hidden colSpan={slot.count} className="imcrm-p-0" />;
                    const c = columns[slot.index]!;
                    const sticky = stickyStyle(frozen, c.id);
                    const edge = showFrozenEdge && frozen.lastId === c.id ? { boxShadow: FROZEN_EDGE_SHADOW } : {};
                    return (
                        <td
                            key={c.id}
                            data-col={c.id}
                            style={{ ...sticky, ...edge }}
                            className={cn('imcrm-overflow-hidden imcrm-px-1 imcrm-py-1 imcrm-align-middle', sticky && 'imcrm-bg-background')}
                        >
                            {slot.index === 0 && onAddRecord ? (
                                <button
                                    type="button"
                                    onClick={onAddRecord}
                                    className="imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded imcrm-px-1.5 imcrm-py-1 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-bg-muted/40 hover:imcrm-text-foreground"
                                >
                                    <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                                    {__('Agregar registro')}
                                </button>
                            ) : (
                                onKindsChange && (
                                    <FooterAggregateCell
                                        field={c.field}
                                        totalCount={totalCount}
                                        agg={c.field ? totals?.[c.field.slug] : undefined}
                                        kind={kinds?.[c.id] as AggregateKind | undefined}
                                        openSignal={calcRequest?.columnId === c.id ? calcRequest.n : undefined}
                                        onChange={(kind) => {
                                            const { [c.id]: _was, ...rest } = kinds ?? {};
                                            onKindsChange(kind === undefined ? rest : { ...rest, [c.id]: kind });
                                        }}
                                    />
                                )
                            )}
                        </td>
                    );
                })}
                {filler && <td aria-hidden className="imcrm-p-0" />}
            </tr>
        </tfoot>
    );
});
