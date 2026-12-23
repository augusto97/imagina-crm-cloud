import { Check, Loader2, TriangleAlert } from 'lucide-react';

import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import type { SaveState } from '../saveQueue';

/**
 * v0.1.470 — la ficha diseñada se guarda sola: lo que dice la barra (la de la
 * ventana y la de la página). v0.1.525 — y cuando NO se pudo guardar, lo dice
 * con todas las letras (también en el celular) y ofrece reintentar.
 */
export function SaveStatus({
    state,
    onRetry,
    idleText,
    className,
}: {
    state: SaveState;
    onRetry: () => void;
    /** Lo que dice cuando no hay nada pendiente. */
    idleText: string;
    className?: string;
}): JSX.Element {
    if (state === 'unsaved') {
        return (
            <span
                className={cn('imcrm-inline-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1 imcrm-text-xs imcrm-font-medium imcrm-text-destructive', className)}
                data-testid="imcrm-record-autosave"
                data-state={state}
                role="alert"
            >
                <TriangleAlert className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                <span className="imcrm-whitespace-nowrap">{__('Sin guardar')}</span>
                <span aria-hidden>·</span>
                <button
                    type="button"
                    onClick={onRetry}
                    className="imcrm-inline-flex imcrm-min-h-10 imcrm-items-center imcrm-rounded imcrm-px-0.5 imcrm-underline imcrm-underline-offset-2 hover:imcrm-no-underline focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring sm:imcrm-min-h-0"
                >
                    {__('Reintentar')}
                </button>
            </span>
        );
    }
    const saving = state === 'saving';
    return (
        <span
            className={cn('imcrm-inline-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1 imcrm-text-xs imcrm-text-muted-foreground', className)}
            data-testid="imcrm-record-autosave"
            data-state={state}
            aria-live="polite"
            title={saving ? __('Guardando…') : __('Guardado: los cambios se guardan solos')}
        >
            {saving ? (
                <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />
            ) : (
                <Check className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
            )}
            <span className="imcrm-hidden sm:imcrm-inline">{saving ? __('Guardando…') : idleText}</span>
        </span>
    );
}
