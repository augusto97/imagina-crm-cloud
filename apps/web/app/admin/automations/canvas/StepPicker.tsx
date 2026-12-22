import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Plus, Search, Sparkles } from 'lucide-react';

import { __, sprintf } from '@/lib/i18n';
import type { ActionMeta, ActionSpec } from '@/types/automation';

import { ACTION_GROUP_LABELS, connectorOptionValue, groupActions } from '../actionTypeOptions';
import { actionMetaFor } from '../automationMeta';
import { iconOf, StepTile } from './pieces';
import { toneOf } from './stepPreview';

/** El paso (vacío) que agrega una opción del catálogo. */
export function specOfAction(a: ActionMeta): ActionSpec {
    if (a.connector) return { type: 'connector_action', config: { connection_id: a.connector.connection_id, action_key: a.connector.action_key, values: {} } };
    return { type: a.slug, config: {} };
}

export function optionKey(a: ActionMeta): string {
    return a.connector ? connectorOptionValue(a.connector.connection_id, a.connector.action_key) : a.slug;
}

const COLS = 3;

/**
 * v0.1.522 — «¿Qué pasa después?»: el menú que abre cada «+» del lienzo, en el
 * lugar. Se busca escribiendo y se elige con las flechas; el foco no sale del
 * buscador (combobox con rejilla).
 */
export function StepPicker({
    catalog,
    exclude,
    onPick,
    onAskAi,
}: {
    catalog: ActionMeta[];
    exclude: string[];
    onPick: (spec: ActionSpec) => void;
    /** `null` = la IA no está disponible. */
    onAskAi: (() => void) | null;
}): JSX.Element {
    const uid = useId();
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        // En una pantalla táctil, abrir el teclado de una taparía las opciones.
        if (!window.matchMedia?.('(pointer: coarse)').matches) inputRef.current?.focus({ preventScroll: true });
    }, []);

    const groups = useMemo(() => {
        let index = 0;
        return groupActions(catalog, { query, exclude, describe: (slug) => __(actionMetaFor(slug).description) }).map((g) => ({
            id: g.id,
            options: g.actions.map((a) => ({ action: a, index: index++ })),
        }));
    }, [catalog, exclude, query]);
    const flat = groups.flatMap((g) => g.options);
    const current = flat[Math.min(active, flat.length - 1)];

    const moveTo = (index: number): void => {
        if (flat.length === 0) return;
        const next = Math.max(0, Math.min(flat.length - 1, index));
        setActive(next);
        listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    /** Arriba y abajo cambian de renglón, aunque cada grupo tenga sus propias filas. */
    const vertical = (dir: 1 | -1): number => {
        const i = current?.index ?? 0;
        const g = groups.findIndex((x) => x.options.some((o) => o.index === i));
        const group = groups[g];
        if (!group) return 0;
        const pos = i - group.options[0]!.index;
        const col = pos % COLS;
        if (dir === 1) {
            if (pos + COLS < group.options.length) return i + COLS;
            const lastRow = Math.floor((group.options.length - 1) / COLS);
            if (Math.floor(pos / COLS) < lastRow) return group.options[group.options.length - 1]!.index;
            const next = groups[g + 1];
            return next ? next.options[Math.min(col, next.options.length - 1)]!.index : i;
        }
        if (pos - COLS >= 0) return i - COLS;
        const prev = groups[g - 1];
        if (!prev) return i;
        const start = Math.floor((prev.options.length - 1) / COLS) * COLS;
        return prev.options[Math.min(start + col, prev.options.length - 1)]!.index;
    };

    return (
        <>
            <label className="afx-pick-s">
                <Search size={16} aria-hidden />
                <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setActive(0);
                        if (listRef.current) listRef.current.scrollTop = 0;
                    }}
                    onKeyDown={(e) => {
                        const i = current?.index ?? 0;
                        const emptyText = query === '';
                        if (e.key === 'ArrowDown') moveTo(vertical(1));
                        else if (e.key === 'ArrowUp') moveTo(vertical(-1));
                        else if (e.key === 'ArrowRight' && emptyText) moveTo(i + 1);
                        else if (e.key === 'ArrowLeft' && emptyText) moveTo(i - 1);
                        else if (e.key === 'Enter') {
                            if (current) onPick(specOfAction(current.action));
                        } else return;
                        e.preventDefault();
                        e.stopPropagation();
                    }}
                    placeholder={__('¿Qué pasa después?')}
                    role="combobox"
                    aria-expanded
                    aria-autocomplete="list"
                    aria-controls={`${uid}-list`}
                    aria-activedescendant={current ? `${uid}-${current.index}` : undefined}
                    aria-label={__('Buscar un paso')}
                    data-testid="imcrm-action-search"
                />
            </label>
            <div ref={listRef} id={`${uid}-list`} role="listbox" aria-label={__('Pasos')} tabIndex={-1} className="afx-pick-l" data-scroll>
                {groups.map((g) => (
                    <div key={g.id} role="group" aria-label={__(ACTION_GROUP_LABELS[g.id])}>
                        <p className="afx-cap2" aria-hidden>{__(ACTION_GROUP_LABELS[g.id])}</p>
                        <div className="afx-grid">
                            {g.options.map(({ action, index }) => {
                                const spec = specOfAction(action);
                                return (
                                    <div
                                        key={optionKey(action)}
                                        id={`${uid}-${index}`}
                                        role="option"
                                        aria-selected={current?.index === index}
                                        data-active={current?.index === index}
                                        data-index={index}
                                        data-value={optionKey(action)}
                                        data-testid={action.connector ? 'imcrm-action-connector' : 'imcrm-action-option'}
                                        title={action.connector ? `${action.label} · ${action.connector.connection_name}` : __(actionMetaFor(action.slug).description)}
                                        className="afx-opt"
                                        // El foco se queda en el buscador (y en el celular no abre el teclado).
                                        onMouseDown={(e) => e.preventDefault()}
                                        onPointerMove={current?.index === index ? undefined : () => setActive(index)}
                                        onClick={() => onPick(spec)}
                                    >
                                        <StepTile tone={toneOf(spec.type)} icon={iconOf(spec)} logo={action.connector?.integration_key ?? null} />
                                        {action.label}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))}
                {flat.length === 0 && (
                    <p role="status" style={{ padding: '22px 12px', textAlign: 'center', fontSize: 13, color: 'var(--mut)' }}>
                        {sprintf(/* translators: %s: texto buscado */ __('No hay pasos con «%s».'), query.trim())}
                    </p>
                )}
            </div>
            <Link to="/settings?s=conectores" target="_blank" rel="noreferrer" className="afx-pick-f" data-kind="link" data-testid="imcrm-action-connect-more">
                <Plus size={16} aria-hidden />
                {catalog.some((a) => a.connector) ? __('Conectar otra app') : __('Conectar una app: WhatsApp, Slack, Gmail…')}
            </Link>
            {onAskAi && (
                <button type="button" className="afx-pick-f" onClick={onAskAi} data-testid="imcrm-picker-ai">
                    <Sparkles size={16} aria-hidden />
                    {__('Descríbelo y lo arma la IA')}
                </button>
            )}
        </>
    );
}
