import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';

import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useEventCallback } from '@/hooks/useEventCallback';
import { __ } from '@/lib/i18n';

import { searchSections, type CatalogSection } from './mergeTagCatalog';
import { TagRow } from './MergeTagPicker';

export interface TagRange {
    from: number;
    to: number;
}

/** Lo que va en el lugar de una etiqueta al leer el texto: no corta ni completa una variable. */
const ATOM = '\ufffc';

/**
 * v0.1.524 — Al escribir `{{` y unas letras, los campos que coinciden: flechas
 * y Enter para elegir, Esc para seguir escribiendo. Sirve en cualquier editor de
 * texto con variables, también en el que se monta sobre el correo (su DOM vive en
 * un iframe: las teclas se escuchan ahí y el lugar se corre lo que esté el marco).
 */
export function TagSuggest({ editor, sections, onPick }: { editor: Editor; sections: CatalogSection[]; onPick: (tag: string, range: TagRange) => void }): JSX.Element {
    const [suggest, setSuggest] = useState<(TagRange & { query: string }) | null>(null);
    const [active, setActive] = useState(0);
    const dismissed = useRef<number | null>(null);
    const id = useId();

    useEffect(() => {
        const read = (): void => {
            const { $from, empty } = editor.state.selection;
            const before = empty ? $from.parent.textBetween(0, $from.parentOffset, undefined, ATOM) : '';
            const m = editor.isFocused ? /\{\{([^{}\s]{0,40})$/.exec(before) : null;
            const from = m ? $from.pos - m[0].length : null;
            if (from === null) dismissed.current = null;
            const next = m && from !== null && dismissed.current !== from ? { from, to: $from.pos, query: m[1]! } : null;
            setSuggest((cur) => (cur?.from === next?.from && cur?.query === next?.query ? cur : next));
        };
        const close = (): void => setSuggest(null);
        editor.on('update', read);
        editor.on('selectionUpdate', read);
        editor.on('blur', close);
        return () => {
            editor.off('update', read);
            editor.off('selectionUpdate', read);
            editor.off('blur', close);
        };
    }, [editor]);

    const matches = useMemo(() => {
        const items = suggest ? searchSections(sections, suggest.query).flatMap((s) => s.items) : [];
        // El campo con su forma habitual ya está en «Campos»: no se repite en «con otro formato».
        return items.filter((it, i) => items.findIndex((x) => x.tag === it.tag) === i).slice(0, 8);
    }, [sections, suggest]);
    useEffect(() => setActive(0), [suggest?.query]);
    const open = suggest !== null && matches.length > 0;

    const pick = (tag: string): void => {
        if (!suggest) return;
        onPick(tag, suggest);
        setSuggest(null);
    };
    const dismiss = (): void => {
        if (!suggest) return;
        dismissed.current = suggest.from;
        setSuggest(null);
    };
    const onKey = useEventCallback((e: KeyboardEvent): void => {
        if (!open || e.isComposing) return;
        if (e.key === 'ArrowDown') setActive((i) => (i + 1) % matches.length);
        else if (e.key === 'ArrowUp') setActive((i) => (i + matches.length - 1) % matches.length);
        else if (e.key === 'Enter' || e.key === 'Tab') pick(matches[Math.min(active, matches.length - 1)]!.tag);
        else if (e.key === 'Escape') dismiss();
        else return;
        // Antes que el editor: ahí Enter y Esc significan otra cosa.
        e.preventDefault();
        e.stopImmediatePropagation();
    });
    useEffect(() => {
        const { dom } = editor.view;
        dom.addEventListener('keydown', onKey, true);
        return () => dom.removeEventListener('keydown', onKey, true);
    }, [editor, onKey]);
    useEffect(() => {
        const { dom } = editor.view;
        if (!open) return;
        dom.setAttribute('aria-controls', id);
        dom.setAttribute('aria-activedescendant', `${id}-${active}`);
        return () => {
            dom.removeAttribute('aria-controls');
            dom.removeAttribute('aria-activedescendant');
        };
    }, [editor, open, active, id]);

    const anchor = {
        current: {
            getBoundingClientRect: () => {
                if (!suggest || editor.isDestroyed) return new DOMRect();
                const at = editor.view.coordsAtPos(Math.min(suggest.from, editor.state.doc.content.size));
                const doc = editor.view.dom.ownerDocument;
                const frame = doc === document ? null : doc.defaultView?.frameElement?.getBoundingClientRect();
                return new DOMRect(at.left + (frame?.left ?? 0), at.top + (frame?.top ?? 0), 0, at.bottom - at.top);
            },
        },
    };

    return (
        <Popover open={open} onOpenChange={(next) => !next && dismiss()}>
            <PopoverAnchor virtualRef={anchor} />
            <PopoverContent
                className="imcrm-w-[300px] imcrm-p-1.5"
                align="start"
                aria-label={__('Campos que coinciden')}
                onOpenAutoFocus={(e) => e.preventDefault()}
                onCloseAutoFocus={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                data-testid="merge-tag-suggest"
            >
                <div id={id} role="listbox" aria-label={__('Campos que coinciden')}>
                    {matches.map((it, i) => (
                        <TagRow
                            key={it.tag}
                            id={`${id}-${i}`}
                            role="option"
                            tabIndex={-1}
                            aria-selected={i === active}
                            item={it}
                            active={i === active}
                            onMouseEnter={() => setActive(i)}
                            onPick={() => pick(it.tag)}
                        />
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}
