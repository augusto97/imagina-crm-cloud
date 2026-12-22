import { useId, useState } from 'react';
import { Braces, ChevronRight, Search } from 'lucide-react';

import { fieldTypeIcon } from '@/lib/fieldTypeIcons';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { searchSections, useMergeTagSections, type CatalogSection, type MergeTagContext, type MergeTagItem, type MergeTagSection } from './mergeTagCatalog';
import type { TagUse } from './mergeTagText';

/**
 * El buscador de variables. v0.1.524 — en filas con su ícono y por grupos: los
 * campos y lo que existe en este punto del flujo abiertos, el resto plegado
 * (antes eran quince grupos de fichas sueltas, uno detrás del otro).
 */
export function MergeTagPicker({
    fields,
    onPick,
    context,
    extra,
    use,
}: {
    fields: FieldEntity[];
    onPick: (tag: string) => void;
    context?: MergeTagContext;
    extra?: MergeTagSection[];
    /** Para qué es la casilla: decide la forma con que entra cada campo. */
    use?: TagUse;
}): JSX.Element {
    return <TagSectionList sections={useMergeTagSections({ fields, context, extra, use })} onPick={onPick} />;
}

export function TagSectionList({ sections, onPick }: { sections: CatalogSection[]; onPick: (tag: string) => void }): JSX.Element {
    const [query, setQuery] = useState('');
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    const searching = query.trim() !== '';
    const visible = searchSections(sections, query);
    const first = visible[0]?.items[0];

    return (
        <div className="imcrm-flex imcrm-flex-col">
            <div className="imcrm-relative imcrm-shrink-0 imcrm-border-b imcrm-border-border">
                <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-3 imcrm-top-1/2 imcrm-h-4 imcrm-w-4 imcrm--translate-y-1/2 imcrm-text-muted-foreground" aria-hidden />
                <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && searching && first) {
                            e.preventDefault();
                            onPick(first.tag);
                        }
                    }}
                    placeholder={__('Buscar un campo o un dato')}
                    aria-label={__('Buscar un campo o un dato')}
                    className="imcrm-h-10 imcrm-w-full imcrm-border-0 imcrm-bg-transparent imcrm-pl-9 imcrm-pr-3 imcrm-text-sm imcrm-text-foreground placeholder:imcrm-text-muted-foreground focus-visible:imcrm-outline-none"
                    autoFocus
                />
            </div>
            <div className="imcrm-max-h-[320px] imcrm-overflow-y-auto imcrm-overscroll-contain imcrm-p-1.5">
                {visible.map((s) => {
                    const open = searching || (toggled[s.id] ?? s.open ?? false);
                    return <Section key={s.id} section={s} open={open} fixed={searching} onToggle={() => setToggled((t) => ({ ...t, [s.id]: !open }))} onPick={onPick} />;
                })}
                {visible.length === 0 && (
                    <p className="imcrm-m-0 imcrm-px-2 imcrm-py-6 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">{sprintf(__('Nada coincide con «%s».'), query.trim())}</p>
                )}
            </div>
        </div>
    );
}

function Section({ section, open, fixed, onToggle, onPick }: { section: CatalogSection; open: boolean; fixed: boolean; onToggle: () => void; onPick: (tag: string) => void }): JSX.Element {
    const id = useId();
    return (
        <div>
            {fixed ? (
                <div className="imcrm-px-2 imcrm-pb-1 imcrm-pt-2 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{section.title}</div>
            ) : (
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={onToggle}
                    className="imcrm-flex imcrm-min-h-8 imcrm-w-full imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-px-1.5 imcrm-text-left imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                >
                    <ChevronRight className={cn('imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-transition-transform', open && 'imcrm-rotate-90')} aria-hidden />
                    <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate">{section.title}</span>
                    <span className="imcrm-shrink-0 imcrm-tabular-nums">{section.items.length}</span>
                </button>
            )}
            <div id={id} hidden={!open} className="imcrm-pb-1">
                {open && section.items.map((it) => <TagRow key={it.tag} item={it} onPick={() => onPick(it.tag)} />)}
            </div>
        </div>
    );
}

export function TagRow({ item, active = false, onPick, ...rest }: { item: MergeTagItem; active?: boolean; onPick: () => void } & Pick<React.ComponentPropsWithoutRef<'button'>, 'id' | 'role' | 'tabIndex' | 'onMouseEnter' | 'aria-selected'>): JSX.Element {
    const Icon = item.field ? fieldTypeIcon(item.field.type) : Braces;
    return (
        <button
            type="button"
            onClick={onPick}
            title={`{{${item.tag}}}`}
            className={cn(
                'imcrm-flex imcrm-min-h-8 imcrm-w-full imcrm-items-center imcrm-gap-2.5 imcrm-rounded-md imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-[13px] imcrm-text-foreground hover:imcrm-bg-accent focus-visible:imcrm-bg-accent focus-visible:imcrm-outline-none',
                active && 'imcrm-bg-accent',
            )}
            {...rest}
        >
            <Icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
            <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate">{item.label}</span>
            {item.hint && <span className="imcrm-max-w-[45%] imcrm-shrink-0 imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground">{item.hint}</span>}
        </button>
    );
}
