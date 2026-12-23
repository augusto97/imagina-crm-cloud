import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { Link } from 'react-router';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { focusInPanel } from '@/lib/focusPanel';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { IntegrationLogo } from '@/cloud/components/IntegrationLogo';
import type { ActionMeta } from '@/types/automation';

import { ACTION_GROUP_LABELS, connectorOptionValue, groupActions } from './actionTypeOptions';
import { actionMetaFor } from './automationMeta';

interface PickOption {
    value: string;
    title: string;
    description: string;
    action: ActionMeta;
}

function toOption(a: ActionMeta): PickOption {
    if (a.connector) {
        return {
            value: connectorOptionValue(a.connector.connection_id, a.connector.action_key),
            title: a.label,
            description: a.connector.connection_name,
            action: a,
        };
    }
    const meta = actionMetaFor(a.slug);
    return { value: a.slug, title: a.label, description: meta.description !== '' ? __(meta.description) : '', action: a };
}

/**
 * Selector de tipos de acción. Elegir un tipo inserta la acción directamente —
 * sin paso intermedio. Compartido entre el flujo vertical y el lienzo visual.
 *
 * v0.1.198 — debajo de los tipos fijos aparecen las acciones CON NOMBRE de
 * lo que la empresa conectó ("Enviar WhatsApp"). Elegir una inserta ya
 * apuntada a esa conexión y esa acción: el menú deja de preguntar "¿qué
 * tipo?" para ofrecer lo que de verdad se hace. v0.1.203 — con el logo de
 * cada app y un atajo a conectar otras.
 *
 * v0.1.520 — Son casi treinta acciones: se agrupan por lo que hacen y se
 * buscan escribiendo («correo», «factura», «whatsapp»…). El foco queda en el
 * buscador y las flechas mueven la opción activa (combobox).
 */
export function ActionTypeMenu({
    actionsCatalog,
    onPick,
    children,
    exclude,
    selectedValue,
    align = 'center',
    contentClassName,
}: {
    actionsCatalog: ActionMeta[];
    /** `config` inicial: vacío en los tipos fijos, apuntado en un conector. */
    onPick: (type: string, config?: Record<string, unknown>) => void;
    children: React.ReactNode;
    /** Slugs a ocultar (ej. if_else cuando se alcanzó el anidado máximo). */
    exclude?: string[];
    /** Valor de la acción actual (ver `actionOptionValue`): se marca con un check. */
    selectedValue?: string;
    align?: 'start' | 'center' | 'end';
    contentClassName?: string;
}): JSX.Element {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
            <PopoverContent
                align={align}
                aria-label={__('Elegir una acción')}
                data-testid="imcrm-action-menu"
                className={cn(
                    'imcrm-flex imcrm-max-h-[min(560px,var(--radix-popover-content-available-height))] imcrm-w-[min(380px,calc(100vw-24px))] imcrm-flex-col imcrm-overflow-hidden imcrm-p-0',
                    contentClassName,
                )}
                onOpenAutoFocus={(e) => {
                    // En una pantalla táctil, abrir el teclado de una taparía la lista.
                    if (window.matchMedia?.('(pointer: coarse)').matches) focusInPanel(e);
                }}
            >
                <PickerBody
                    actionsCatalog={actionsCatalog}
                    exclude={exclude}
                    selectedValue={selectedValue}
                    onPick={(a) => {
                        setOpen(false);
                        if (a.connector) {
                            onPick('connector_action', { connection_id: a.connector.connection_id, action_key: a.connector.action_key, values: {} });
                        } else {
                            onPick(a.slug);
                        }
                    }}
                />
            </PopoverContent>
        </Popover>
    );
}

function PickerBody({
    actionsCatalog,
    exclude,
    selectedValue,
    onPick,
}: {
    actionsCatalog: ActionMeta[];
    exclude?: string[];
    selectedValue?: string;
    onPick: (action: ActionMeta) => void;
}): JSX.Element {
    const uid = useId();
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const listRef = useRef<HTMLDivElement | null>(null);
    const hasConnectors = actionsCatalog.some((a) => a.connector);

    const groups = useMemo(() => {
        let index = 0;
        return groupActions(actionsCatalog, { query, exclude, describe: (slug) => __(actionMetaFor(slug).description) }).map((g) => ({
            id: g.id,
            options: g.actions.map((a) => ({ ...toOption(a), index: index++ })),
        }));
    }, [actionsCatalog, exclude, query]);
    const flat = groups.flatMap((g) => g.options);
    const current = flat[Math.min(active, flat.length - 1)];
    const optionId = (index: number): string => `${uid}-opt-${index}`;

    // Al abrir sobre una acción que ya existe, arranca parado en ella.
    useEffect(() => {
        const at = flat.findIndex((o) => o.value === selectedValue);
        if (at > 0) {
            setActive(at);
            listRef.current?.querySelector(`[data-index="${at}"]`)?.scrollIntoView({ block: 'center' });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const moveTo = (index: number): void => {
        if (flat.length === 0) return;
        const next = (index + flat.length) % flat.length;
        setActive(next);
        listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    };

    return (
        <>
            <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-2 imcrm-border-b imcrm-border-border imcrm-px-3">
                <Search className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                <input
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setActive(0);
                        if (listRef.current) listRef.current.scrollTop = 0;
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') moveTo((current?.index ?? -1) + 1);
                        else if (e.key === 'ArrowUp') moveTo((current?.index ?? 0) - 1);
                        else if (e.key === 'Enter') {
                            if (current) onPick(current.action);
                        } else return;
                        e.preventDefault();
                    }}
                    placeholder={__('Buscar una acción…')}
                    role="combobox"
                    aria-expanded
                    aria-autocomplete="list"
                    aria-controls={`${uid}-list`}
                    aria-activedescendant={current ? optionId(current.index) : undefined}
                    aria-label={__('Buscar una acción')}
                    className="imcrm-h-10 imcrm-min-w-0 imcrm-flex-1 imcrm-border-0 imcrm-bg-transparent imcrm-text-sm imcrm-text-foreground imcrm-outline-none placeholder:imcrm-text-muted-foreground"
                    data-testid="imcrm-action-search"
                />
            </div>
            <div
                ref={listRef}
                id={`${uid}-list`}
                role="listbox"
                aria-label={__('Acciones')}
                tabIndex={-1}
                className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-y-auto imcrm-overscroll-contain imcrm-p-1"
            >
                {groups.map((g) => (
                    <div key={g.id} role="group" aria-labelledby={`${uid}-${g.id}`}>
                        <div
                            id={`${uid}-${g.id}`}
                            className="imcrm-px-2 imcrm-pb-1 imcrm-pt-2.5 imcrm-text-[11px] imcrm-font-semibold imcrm-text-muted-foreground"
                        >
                            {__(ACTION_GROUP_LABELS[g.id])}
                        </div>
                        {g.options.map((o) => (
                            <OptionRow
                                key={o.value}
                                id={optionId(o.index)}
                                option={o}
                                index={o.index}
                                active={current?.index === o.index}
                                selected={o.value === selectedValue}
                                onHover={() => setActive(o.index)}
                                onPick={() => onPick(o.action)}
                            />
                        ))}
                    </div>
                ))}
                {flat.length === 0 && (
                    <p className="imcrm-m-0 imcrm-px-3 imcrm-py-6 imcrm-text-center imcrm-text-[13px] imcrm-text-muted-foreground" role="status">
                        {sprintf(/* translators: %s: texto buscado */ __('No hay acciones con «%s».'), query.trim())}
                    </p>
                )}
            </div>
            {/* v0.1.203 — el camino a conectar más apps, desde donde se las
                necesita. Abre en otra pestaña para no perder la automatización
                que se está armando; al volver, el catálogo se refresca solo. */}
            <Link
                to="/settings?s=conectores"
                target="_blank"
                rel="noreferrer"
                data-testid="imcrm-action-connect-more"
                className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-2.5 imcrm-border-t imcrm-border-border imcrm-px-3 imcrm-py-2 imcrm-text-foreground imcrm-no-underline hover:imcrm-bg-accent focus-visible:imcrm-bg-accent focus-visible:imcrm-outline-none"
            >
                <span className="imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border">
                    <Plus className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground" />
                </span>
                <span className="imcrm-flex imcrm-flex-col">
                    <span className="imcrm-text-[13px] imcrm-font-medium">{hasConnectors ? __('Conectar otra app') : __('Conectar una app')}</span>
                    <span className="imcrm-text-[11px] imcrm-text-muted-foreground">{__('WhatsApp, Slack, Gmail, Google Calendar…')}</span>
                </span>
            </Link>
        </>
    );
}

function OptionRow({
    id,
    option,
    index,
    active,
    selected,
    onHover,
    onPick,
}: {
    id: string;
    option: PickOption;
    index: number;
    active: boolean;
    selected: boolean;
    onHover: () => void;
    onPick: () => void;
}): JSX.Element {
    const Icon = actionMetaFor(option.action.slug).icon;
    return (
        <div
            id={id}
            role="option"
            aria-selected={selected}
            data-index={index}
            data-value={option.value}
            data-testid={option.action.connector ? 'imcrm-action-connector' : 'imcrm-action-option'}
            data-selected={selected ? 'true' : undefined}
            // El foco se queda en el buscador (y en el celular no abre el teclado).
            onMouseDown={(e) => e.preventDefault()}
            onPointerMove={active ? undefined : onHover}
            onClick={onPick}
            className={cn('imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-2.5 imcrm-rounded-md imcrm-px-2 imcrm-py-2', active && 'imcrm-bg-accent')}
        >
            {option.action.connector ? (
                <IntegrationLogo integrationKey={option.action.connector.integration_key ?? null} size={28} />
            ) : (
                <span className="imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted imcrm-ring-1 imcrm-ring-border">
                    <Icon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-foreground/70" />
                </span>
            )}
            <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-0.5">
                <span className="imcrm-text-[13px] imcrm-font-medium imcrm-text-foreground">{option.title}</span>
                {option.description !== '' && (
                    <span className="imcrm-line-clamp-2 imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">{option.description}</span>
                )}
            </span>
            {selected && <Check className="imcrm-ml-auto imcrm-mt-1 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary" />}
        </div>
    );
}
