import { useState } from 'react';
import { formatElapsed, optionStatusGroup, statusMoves, statusOptionsOf, type RecordStatusTime } from '@imagina-base/shared';
import { Check, ChevronDown, ChevronRight, Clock } from 'lucide-react';

import { chipSoftStyle } from '@/components/ui/color-picker';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tip } from '@/components/ui/tooltip';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { OptionColor } from '@imagina-base/shared';

interface RecordStatusControlProps {
    /** El campo que hace de estado (`pickStatusField`). */
    field: FieldEntity;
    value: unknown;
    disabled?: boolean;
    /** En el celular: sin el ✓ (al lado va el ✓ de «Guardado»; el menú ya permite cerrarlo). */
    compact?: boolean;
    /** Guarda el estado nuevo (la guarda de cierre y el aviso viven en `useUpdateRecord`). */
    onChange: (next: string) => Promise<void> | void;
    /** v0.1.506 (A18) — cuánto estuvo en cada estado (del bundle de la ficha). */
    statusTime?: RecordStatusTime | null;
}

const GROUP_TITLE = { open: 'Abiertos', done: 'Hechos', closed: 'Cerrados' } as const;

/**
 * v0.1.502 (K3) — El estado como protagonista arriba de la ficha, como en
 * ClickUp: la píldora del color del estado (un clic abre la lista por grupo),
 * «›» lo pasa al siguiente y ✓ lo da por hecho. Lo que pase al cerrar (aviso
 * por bloqueos, checklist o subtareas) lo decide la guarda de siempre.
 */
export function RecordStatusControl({ field, value, disabled = false, compact = false, onChange, statusTime = null }: RecordStatusControlProps): JSX.Element | null {
    const options = statusOptionsOf(field);
    const [busy, setBusy] = useState(false);
    if (options.length < 2) return null;
    const current = options.find((o) => o.value === value) ?? null;
    const finished = current ? optionStatusGroup(current) !== 'open' : false;
    const moves = statusMoves(field, value);
    const nextLabel = moves.next ? (options.find((o) => o.value === moves.next)?.label ?? moves.next) : null;
    const doneLabel = moves.done ? (options.find((o) => o.value === moves.done)?.label ?? moves.done) : null;

    const go = async (next: string | null): Promise<void> => {
        if (!next || next === value || busy) return;
        setBusy(true);
        try {
            await onChange(next);
        } finally {
            setBusy(false);
        }
    };
    // v0.1.506 (A18) — el tiempo en cada estado. Si el estado cambió después de
    // abrir la ficha, el cálculo ya no corresponde: no se muestra hasta recargar.
    const spans = statusTime && statusTime.field_id === field.id ? statusTime.spans : [];
    const currentSpan = spans.find((x) => x.current);
    const fresh = currentSpan !== undefined && currentSpan.value === value;
    const sinceMs = fresh && statusTime?.since ? Date.now() - new Date(statusTime.since).getTime() : null;
    const spentIn = (v: string): number | null => {
        if (!fresh) return null;
        const sp = spans.find((x) => x.value === v);
        return sp ? (sp.current ? Math.max(sp.ms, sinceMs ?? 0) : sp.ms) : null;
    };
    const groups = (['open', 'done', 'closed'] as const)
        .map((g) => ({ g, items: options.filter((o) => optionStatusGroup(o) === g) }))
        .filter((x) => x.items.length > 0);

    return (
        <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center" data-tour="record-status" data-testid="record-status">
            <DropdownMenu>
                <DropdownMenuTrigger asChild disabled={disabled || busy}>
                    <button
                        type="button"
                        className={cn(
                            'imcrm-inline-flex imcrm-h-7 imcrm-max-w-[11rem] imcrm-items-center focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring/50 imcrm-gap-1 imcrm-rounded-l-md imcrm-border imcrm-px-2 imcrm-text-[11px] imcrm-font-bold imcrm-uppercase imcrm-tracking-wide',
                            current?.color ? '' : 'imcrm-border-border imcrm-bg-muted imcrm-text-foreground',
                            !moves.next && 'imcrm-rounded-r-md',
                        )}
                        style={chipSoftStyle((current?.color ?? null) as OptionColor | null)}
                        aria-label={sprintf(__('Estado: %s. Cambiar'), current?.label ?? __('Sin estado'))}
                        data-testid="record-status-pill"
                    >
                        <span className="imcrm-truncate">{current?.label ?? __('Sin estado')}</span>
                        <ChevronDown className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-opacity-80" />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="imcrm-w-56">
                    {groups.map(({ g, items }, gi) => (
                        <div key={g}>
                            {gi > 0 && <DropdownMenuSeparator />}
                            <DropdownMenuLabel className="imcrm-text-[10px] imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                                {__(GROUP_TITLE[g])}
                            </DropdownMenuLabel>
                            {items.map((o) => (
                                <DropdownMenuItem key={o.value} onSelect={() => void go(o.value)} data-testid={`record-status-option-${o.value}`}>
                                    <span
                                        className="imcrm-h-2.5 imcrm-w-2.5 imcrm-shrink-0 imcrm-rounded-full imcrm-border"
                                        style={chipSoftStyle((o.color ?? null) as OptionColor | null)}
                                        aria-hidden
                                    />
                                    <span className="imcrm-flex-1 imcrm-truncate">{o.label ?? o.value}</span>
                                    {spentIn(o.value) !== null && (
                                        <span
                                            className="imcrm-shrink-0 imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground"
                                            title={__('Tiempo total en este estado')}
                                            data-testid={`record-status-time-${o.value}`}
                                        >
                                            {formatElapsed(spentIn(o.value) ?? 0)}
                                        </span>
                                    )}
                                    {o.value === value && <Check className="imcrm-h-3.5 imcrm-w-3.5" />}
                                </DropdownMenuItem>
                            ))}
                        </div>
                    ))}
                    {spans.length > 0 && fresh && (
                        <p className="imcrm-border-t imcrm-border-border imcrm-px-2 imcrm-pb-1 imcrm-pt-2 imcrm-text-[11px] imcrm-text-muted-foreground">
                            {__('A la derecha, el tiempo total que pasó en cada estado.')}
                        </p>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            {moves.next && (
                <Tip label={sprintf(__('Pasar a «%s»'), nextLabel ?? '')}>
                    <button
                        type="button"
                        disabled={disabled || busy}
                        onClick={() => void go(moves.next)}
                        className={cn(
                            'imcrm-inline-flex imcrm-h-7 imcrm-w-6 imcrm-items-center focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring/50 imcrm-justify-center imcrm-rounded-r-md imcrm-border imcrm-border-l-0 disabled:imcrm-opacity-50',
                            current?.color ? '' : 'imcrm-border-border imcrm-bg-muted',
                        )}
                        style={chipSoftStyle((current?.color ?? null) as OptionColor | null)}
                        aria-label={sprintf(__('Pasar a «%s»'), nextLabel ?? '')}
                        data-testid="record-status-next"
                    >
                        <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5" />
                    </button>
                </Tip>
            )}
            {moves.done && !compact && (
                <Tip label={finished ? __('Ya está terminado') : sprintf(__('Marcar como «%s»'), doneLabel ?? '')}>
                    <button
                        type="button"
                        disabled={disabled || busy || finished}
                        onClick={() => void go(moves.done)}
                        className={cn(
                            'imcrm-ml-1 imcrm-inline-flex imcrm-h-7 imcrm-w-7 focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring/50 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-border imcrm-transition-colors',
                            finished
                                ? 'imcrm-border-success imcrm-bg-success imcrm-text-white'
                                : 'imcrm-border-border imcrm-text-muted-foreground hover:imcrm-border-success hover:imcrm-text-success',
                        )}
                        aria-label={finished ? __('Ya está terminado') : sprintf(__('Marcar como «%s»'), doneLabel ?? '')}
                        data-testid="record-status-done"
                    >
                        <Check className="imcrm-h-4 imcrm-w-4" />
                    </button>
                </Tip>
            )}
            {sinceMs !== null && !compact && (
                <Tip label={sprintf(__('En «%1$s» desde hace %2$s'), current?.label ?? '', formatElapsed(sinceMs, true))}>
                    <span
                        className="imcrm-ml-2 imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground"
                        data-testid="record-status-since"
                    >
                        <Clock className="imcrm-h-3 imcrm-w-3" aria-hidden />
                        {formatElapsed(sinceMs)}
                    </span>
                </Tip>
            )}
        </div>
    );
}
