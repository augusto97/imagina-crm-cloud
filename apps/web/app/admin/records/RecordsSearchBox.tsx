import { useId, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface RecordsSearchBoxProps {
    value: string;
    onChange: (value: string) => void;
    /** Hay una respuesta en camino: la lupa pasa a ser el indicador. */
    busy: boolean;
    /** Qué se puede escribir en esta lista (ejemplos suyos). */
    hint: string;
    /** Al entrar al buscador: para ir trayendo lo que haga falta. */
    onFocus?: () => void;
}

/**
 * «Buscar…» de una lista: angosto y crece al entrar. Vacío y con el cursor
 * adentro cuenta qué se puede escribir; con algo escrito se limpia con la X o
 * con Esc, y el cursor se queda para seguir buscando.
 */
export function RecordsSearchBox({ value, onChange, busy, hint, onFocus }: RecordsSearchBoxProps): JSX.Element {
    const input = useRef<HTMLInputElement>(null);
    const hintId = useId();
    const [focused, setFocused] = useState(false);
    const showHint = focused && value === '';
    const Icon = busy ? Loader2 : Search;

    return (
        <div
            className="imcrm-relative imcrm-min-w-0 imcrm-flex-1 imcrm-transition-[width] imcrm-duration-150 sm:imcrm-w-[200px] sm:imcrm-flex-none sm:focus-within:imcrm-w-[260px]"
            data-tour="records-search"
            role="search"
        >
            <Icon
                className={cn(
                    'imcrm-pointer-events-none imcrm-absolute imcrm-left-2.5 imcrm-top-2 imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground',
                    busy && 'imcrm-animate-spin',
                )}
                aria-hidden
            />
            <Input
                ref={input}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onFocus={() => {
                    setFocused(true);
                    onFocus?.();
                }}
                onBlur={() => setFocused(false)}
                onKeyDown={(e) => {
                    if (e.key !== 'Escape' || value === '') return;
                    e.preventDefault();
                    e.stopPropagation();
                    onChange('');
                }}
                placeholder={__('Buscar…')}
                aria-label={__('Buscar en la lista')}
                aria-describedby={showHint ? hintId : undefined}
                autoComplete="off"
                enterKeyHint="search"
                maxLength={200}
                className="imcrm-h-8 imcrm-rounded-md imcrm-pl-8 imcrm-pr-8 imcrm-text-[13px]"
            />
            {value !== '' && (
                <button
                    type="button"
                    aria-label={__('Limpiar búsqueda')}
                    title={__('Limpiar (Esc)')}
                    // El click no le quita el cursor al cuadro.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                        onChange('');
                        input.current?.focus();
                    }}
                    className="imcrm-absolute imcrm-right-0 imcrm-top-0 imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-muted-foreground hover:imcrm-text-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-primary/40"
                >
                    <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                </button>
            )}
            {showHint && (
                <p
                    id={hintId}
                    className="imcrm-pointer-events-none imcrm-absolute imcrm-left-0 imcrm-right-0 imcrm-top-full imcrm-z-30 imcrm-mt-1 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-popover imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-leading-relaxed imcrm-text-muted-foreground imcrm-shadow-imcrm-md"
                >
                    {hint}
                </p>
            )}
        </div>
    );
}
