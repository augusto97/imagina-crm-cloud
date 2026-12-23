import { useEffect, useId, useRef, useState } from 'react';

import {
    useFieldDistinctValues,
    type FieldDistinctValue,
} from '@/hooks/useFields';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { Input } from './input';

/**
 * Input de texto con dropdown de sugerencias auto-completables —
 * los valores los provee el endpoint `/fields/{field}/values` (top
 * 50 valores existentes en esa columna ordenados por frecuencia).
 *
 * Diseñado para reemplazar `<Input>` plano en value pickers de:
 *  - Filtros de la vista records (`FilterPopover`)
 *  - Conditions de triggers / actions (`TriggerConfigEditor`,
 *    `ActionConditionEditor`, `IfElseConfig`)
 *  - Pares slug=valor de `update_field`
 *
 * Si `listId` o `fieldId` son undefined (ej. el usuario aún no eligió
 * el campo), se comporta como un Input normal sin sugerencias.
 *
 * UX:
 *  - Click / focus → abre el popover con las top 50 sugerencias
 *  - Escribir → filtra server-side via `?search=`
 *  - Click en sugerencia → setea valor y cierra
 *  - Escape o blur → cierra
 *  - Flechas ↑↓ navegan, Enter selecciona el highlighted
 */
interface AutocompleteInputProps {
    listId: number | string | undefined;
    fieldId: number | string | undefined;
    value: string;
    onChange: (next: string) => void;
    placeholder?: string;
    type?: 'text' | 'number';
    className?: string;
    disabled?: boolean;
    'aria-label'?: string;
}

export function AutocompleteInput({
    listId,
    fieldId,
    value,
    onChange,
    placeholder,
    type = 'text',
    className,
    disabled,
    'aria-label': ariaLabel,
}: AutocompleteInputProps): JSX.Element {
    const [open, setOpen]             = useState(false);
    const [highlighted, setHighlight] = useState<number>(-1);
    const containerRef                = useRef<HTMLDivElement>(null);
    const suggestId                     = useId();

    const enabled = open && !!fieldId && !disabled;
    const query   = useFieldDistinctValues(listId, fieldId, value, enabled);

    const suggestions: FieldDistinctValue[] = query.data ?? [];

    // Reset highlight cuando cambian las sugerencias.
    useEffect(() => {
        setHighlight(-1);
    }, [suggestions.length, value]);

    useEffect(() => {
        if (highlighted >= 0) document.getElementById(`${suggestId}-${highlighted}`)?.scrollIntoView({ block: 'nearest' });
    }, [highlighted, suggestId]);

    // v0.1.525 — Escape cierra SÓLO las sugerencias. El panel que aloja el
    // cuadro (Filtros) escucha Escape en el `document` en captura: en `window`
    // la captura corre antes y el panel no se cierra (igual que FilterOptionPicker).
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent): void => {
            if (e.key !== 'Escape' || !containerRef.current?.contains(document.activeElement)) return;
            e.stopPropagation();
            e.preventDefault();
            setOpen(false);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [open]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
        if (!open) {
            if (e.key === 'ArrowDown') {
                setOpen(true);
                e.preventDefault();
            }
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
        } else if (e.key === 'Enter' && highlighted >= 0) {
            const sel = suggestions[highlighted];
            if (sel) {
                e.preventDefault();
                onChange(sel.value);
                setOpen(false);
            }
        }
    };

    const showError   = open && fieldId && query.isError;
    const showHelp    = open && fieldId && !query.isFetching && !query.isError && suggestions.length === 0;

    return (
        <div ref={containerRef} className={cn('imcrm-relative', className)}>
            <Input
                type={type}
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                    setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onBlur={() => {
                    // Delay para permitir el click en una sugerencia
                    // antes de cerrar.
                    window.setTimeout(() => setOpen(false), 120);
                }}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                aria-label={ariaLabel}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={open}
                aria-controls={open ? suggestId : undefined}
                aria-activedescendant={open && highlighted >= 0 ? `${suggestId}-${highlighted}` : undefined}
                disabled={disabled}
                autoComplete="off"
            />
            {/* Dropdown PLANO (sin portal): un Popover de Radix aquí adentro
                — este input suele vivir dentro de OTRO popover (el panel de
                Filtros) — se auto-descartaba a los pocos ms por el juego de
                capas anidadas (el anchor no es parte del content). Un div
                absoluto dentro del propio contenedor no participa de ese
                sistema y sobrevive. */}
            {open && fieldId !== undefined && !disabled && (
                <div
                    className="imcrm-absolute imcrm-left-0 imcrm-right-0 imcrm-top-full imcrm-z-50 imcrm-mt-1 imcrm-min-w-[200px] imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-popover imcrm-text-popover-foreground imcrm-shadow-md"
                >
                    {showError ? (
                        <div className="imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-destructive">
                            {__('No se pudieron cargar las sugerencias.')}{' '}
                            <span className="imcrm-text-muted-foreground">
                                {query.error instanceof Error ? query.error.message : ''}
                            </span>
                        </div>
                    ) : query.isFetching && suggestions.length === 0 ? (
                        <div className="imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground">
                            {__('Buscando…')}
                        </div>
                    ) : showHelp ? (
                        <div className="imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground">
                            {value === ''
                                ? __('Aún no hay valores en este campo.')
                                : __('Sin coincidencias — el valor que escribas se guardará tal cual.')}
                        </div>
                    ) : (
                        // v0.1.525 — se recorre con las flechas, sin salir del cuadro.
                        // Eran botones: Tab entraba a la primera sugerencia, la lista
                        // se cerraba y el foco se perdía.
                        <ul id={suggestId} role="listbox" aria-label={__('Sugerencias')} className="imcrm-max-h-64 imcrm-overflow-y-auto imcrm-py-1">
                            {suggestions.map((s, i) => (
                                <li
                                    key={`${s.value}-${i}`}
                                    id={`${suggestId}-${i}`}
                                    role="option"
                                    aria-selected={highlighted === i}
                                    onMouseDown={(e) => {
                                        // mousedown no triggers blur del
                                        // input antes que onClick.
                                        e.preventDefault();
                                        onChange(s.value);
                                        setOpen(false);
                                    }}
                                    onMouseEnter={() => setHighlight(i)}
                                    className={cn(
                                        'imcrm-flex imcrm-w-full imcrm-cursor-pointer imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-px-3 imcrm-py-1.5 imcrm-text-left imcrm-text-sm',
                                        highlighted === i
                                            ? 'imcrm-bg-accent imcrm-text-accent-foreground'
                                            : 'hover:imcrm-bg-accent/50',
                                    )}
                                >
                                    <span className="imcrm-truncate">{s.value}</span>
                                    <span className="imcrm-shrink-0 imcrm-rounded-full imcrm-bg-muted imcrm-px-1.5 imcrm-py-0.5 imcrm-text-[10px] imcrm-font-medium imcrm-text-muted-foreground">
                                        {s.count}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}
