import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { GripVertical, PanelLeftClose, Plus, Search, Sparkles, X } from 'lucide-react';

import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ActionMeta, ActionSpec } from '@/types/automation';

import { ACTION_GROUP_LABELS, groupActions } from '../actionTypeOptions';
import { actionMetaFor } from '../automationMeta';
import { iconOf, StepTile } from './pieces';
import { toneOf } from './stepPreview';
import { optionKey, specOfAction } from './StepPicker';
import type { DragHandle } from './useStepDrag';
import './canvas.css';

export interface StepLibraryProps {
    catalog: ActionMeta[];
    exclude: string[];
    /** Tocar un paso: lo pone después del elegido. */
    onAdd: (spec: ActionSpec) => void;
    /** Arrastrarlo: lo pone donde se suelte. */
    drag: DragHandle;
    onAskAi: (() => void) | null;
    onCollapse: () => void;
}

/**
 * v0.1.522 — La biblioteca de pasos, a la izquierda del lienzo. Con el mouse se
 * arrastra desde cualquier parte de la fila; con el dedo, sólo desde el asidero:
 * si no, no habría cómo bajar por la lista.
 */
export function StepLibrary({ catalog, exclude, onAdd, drag, onAskAi, onCollapse }: StepLibraryProps): JSX.Element {
    const [query, setQuery] = useState('');
    const inputRef = useRef<HTMLInputElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const groups = useMemo(() => groupActions(catalog, { query, exclude, describe: (slug) => __(actionMetaFor(slug).description) }), [catalog, exclude, query]);
    const search = (text: string): void => {
        setQuery(text);
        if (listRef.current) listRef.current.scrollTop = 0;
    };

    return (
        <aside
            className="afx imcrm-flex imcrm-h-full imcrm-min-h-0 imcrm-w-[248px] imcrm-shrink-0 imcrm-flex-col imcrm-border-0 imcrm-border-r imcrm-border-solid imcrm-border-border imcrm-bg-card"
            // Es una columna de la app, no del lienzo: el buscador y las filas toman los grises de la app
            // (en oscuro los del lienzo son azulados y sobre este fondo se notan).
            style={{ '--in': 'hsl(var(--imcrm-muted))', '--hov': 'hsl(var(--imcrm-accent))', '--line': 'hsl(var(--imcrm-border))' } as React.CSSProperties}
            aria-label={__('Pasos para agregar')}
            data-tour="automation-library"
            data-testid="imcrm-step-library"
        >
            <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1 imcrm-pb-0.5 imcrm-pl-4 imcrm-pr-2 imcrm-pt-2.5">
                <h2 className="imcrm-min-w-0 imcrm-flex-1 imcrm-text-[14px] imcrm-font-semibold imcrm-leading-5">{__('Agregar un paso')}</h2>
                <button type="button" className="afx-ib" aria-label={__('Esconder la lista de pasos')} title={__('Esconder la lista de pasos')} onClick={onCollapse} data-testid="imcrm-library-collapse">
                    <PanelLeftClose size={17} aria-hidden />
                </button>
            </div>
            <label className="afx-pick-s imcrm-shrink-0" style={{ margin: '4px 12px 8px' }}>
                <Search size={16} aria-hidden />
                <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => search(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key !== 'Escape' || query === '') return;
                        e.stopPropagation();
                        search('');
                    }}
                    placeholder={__('Buscar un paso')}
                    aria-label={__('Buscar un paso')}
                    style={{ outline: 0 }}
                    data-testid="imcrm-library-search"
                />
                {query !== '' && (
                    <button
                        type="button"
                        className="imcrm-inline-flex imcrm-h-6 imcrm-w-6 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-border-0 imcrm-bg-transparent imcrm-p-0"
                        aria-label={__('Borrar la búsqueda')}
                        onClick={() => {
                            search('');
                            inputRef.current?.focus();
                        }}
                    >
                        <X size={14} aria-hidden />
                    </button>
                )}
            </label>
            <p className="imcrm-shrink-0 imcrm-px-4 imcrm-pb-2 imcrm-text-[12.5px] imcrm-leading-[17px]" style={{ color: 'var(--mut)' }}>
                {__('Arrastra un paso al flujo o tócalo para ponerlo después del elegido.')}
            </p>
            <div ref={listRef} className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-y-auto imcrm-overscroll-contain imcrm-border-0 imcrm-border-t imcrm-border-solid imcrm-border-border imcrm-px-2 imcrm-pb-3">
                {groups.map((g) => (
                    <section key={g.id} aria-label={__(ACTION_GROUP_LABELS[g.id])}>
                        <h3 className="afx-cap2" style={{ padding: '13px 8px 4px' }}>{__(ACTION_GROUP_LABELS[g.id])}</h3>
                        {g.actions.map((a) => (
                            <LibraryRow key={optionKey(a)} action={a} onAdd={onAdd} drag={drag} />
                        ))}
                    </section>
                ))}
                {groups.length === 0 && (
                    <p role="status" className="imcrm-px-3 imcrm-py-6 imcrm-text-center imcrm-text-[13px]" style={{ color: 'var(--mut)' }}>
                        {sprintf(/* translators: %s: texto buscado */ __('No hay pasos con «%s».'), query.trim())}
                    </p>
                )}
            </div>
            <Link to="/settings?s=conectores" target="_blank" rel="noreferrer" className="afx-pick-f imcrm-shrink-0" data-kind="link" data-testid="imcrm-library-connect">
                <Plus size={16} aria-hidden />
                {catalog.some((a) => a.connector) ? __('Conectar otra app') : __('Conectar una app')}
            </Link>
            {onAskAi && (
                <button type="button" className="afx-pick-f imcrm-shrink-0" style={{ fontSize: 13, fontWeight: 600 }} onClick={onAskAi} data-testid="imcrm-library-ai">
                    <Sparkles size={16} aria-hidden />
                    {__('Descríbelo y lo arma la IA')}
                </button>
            )}
        </aside>
    );
}

function LibraryRow({ action, onAdd, drag }: { action: ActionMeta; onAdd: (spec: ActionSpec) => void; drag: DragHandle }): JSX.Element {
    const spec = specOfAction(action);
    const tone = toneOf(spec.type);
    const icon = iconOf(spec);
    const logo = action.connector?.integration_key ?? null;
    return (
        <button
            type="button"
            className={cn(
                'imcrm-group imcrm-relative imcrm-flex imcrm-min-h-[38px] imcrm-w-full imcrm-select-none imcrm-items-center imcrm-gap-2.5 imcrm-rounded-[10px] imcrm-border-0 imcrm-bg-transparent imcrm-py-1 imcrm-pl-2 imcrm-pr-0 imcrm-text-left',
                'imcrm-transition-colors hover:imcrm-bg-[var(--hov)] motion-reduce:imcrm-transition-none [@media(hover:none)]:imcrm-min-h-[44px]',
            )}
            title={action.connector ? action.connector.description || `${action.label} · ${action.connector.connection_name}` : __(actionMetaFor(action.slug).description)}
            onPointerDown={(e) => {
                // Con el dedo sólo desde el asidero: el resto de la fila es para bajar por la lista.
                if (e.pointerType === 'touch' && !(e.target as Element).closest('[data-grip]')) return;
                drag.begin(e, { spec, from: null, label: action.label, tone, icon, logo });
            }}
            onClick={() => {
                // Soltar encima de la misma fila también llega como click.
                if (!drag.justDragged()) onAdd(spec);
            }}
            data-value={optionKey(action)}
            data-testid="imcrm-library-step"
        >
            <StepTile tone={tone} icon={icon} logo={logo} size={26} />
            <span className="imcrm-min-w-0 imcrm-flex-1">
                <span className="imcrm-block imcrm-text-[13.5px] imcrm-leading-[18px]">{action.label}</span>
                {action.connector && (
                    <span className="imcrm-block imcrm-truncate imcrm-text-[12px] imcrm-leading-4" style={{ color: 'var(--mut)' }}>
                        {action.connector.connection_name}
                    </span>
                )}
            </span>
            <span
                data-grip
                aria-hidden
                className="imcrm-inline-flex imcrm-w-7 imcrm-shrink-0 imcrm-touch-none imcrm-cursor-grab imcrm-items-center imcrm-justify-center imcrm-self-stretch imcrm-opacity-0 imcrm-transition-opacity group-hover:imcrm-opacity-100 group-focus-visible:imcrm-opacity-100 motion-reduce:imcrm-transition-none [@media(hover:none)]:imcrm-w-11 [@media(hover:none)]:imcrm-opacity-100"
                style={{ color: 'var(--mut)' }}
            >
                <GripVertical size={15} />
            </span>
        </button>
    );
}
