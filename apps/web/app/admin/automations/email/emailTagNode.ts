import { useEffect, useMemo, useRef } from 'react';
import { Node, type Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

import { useEventCallback } from '@/hooks/useEventCallback';
import type { FieldEntity } from '@/types/field';

import { variableLabel } from '../canvas/stepPreview';
import { tagNames, useMergeTagSections, type MergeTagContext, type MergeTagSection } from '../mergeTagCatalog';
import { splitTags, tagLabel, TAG_NODE } from '../mergeTagText';

/**
 * v0.1.524 — Una variable dentro del texto de un correo: una etiqueta con el
 * nombre del campo («Cliente»), igual que en las casillas del panel. Lleva la
 * negrita, el color o el enlace del texto que la rodea.
 */
export type TagLabeler = (raw: string) => string;

/** El nombre de una variable: el del campo, el del catálogo o el que se deduce de su código. */
export function useTagLabel(fields: FieldEntity[], context: MergeTagContext = 'automation', extra?: MergeTagSection[]): TagLabeler {
    const sections = useMergeTagSections({ fields, context, extra });
    const names = useMemo(() => tagNames(sections), [sections]);
    return useMemo(() => (raw: string) => tagLabel(raw, fields, names, (body) => variableLabel(body, fields)), [fields, names]);
}

/** Las etiquetas se vuelven a dibujar cuando llegan los nombres (los campos, un formulario). */
export function useLiveTagLabel(label: TagLabeler): { label: TagLabeler; views: Set<() => void> } {
    const live = useEventCallback(label);
    const views = useRef(new Set<() => void>());
    useEffect(() => {
        views.current.forEach((paint) => paint());
    }, [label]);
    return useMemo(() => ({ label: live, views: views.current }), [live]);
}

export function emailTagNode({ label, views, className }: { label: TagLabeler; views: Set<() => void>; className: string }): Node {
    return Node.create({
        name: TAG_NODE,
        group: 'inline',
        inline: true,
        atom: true,
        selectable: true,
        addAttributes: () => ({ raw: { default: '' } }),
        parseHTML: () => [{ tag: 'span[data-merge-tag]', getAttrs: (el) => ({ raw: el.getAttribute('data-merge-tag') ?? '' }) }],
        renderHTML: ({ node }) => ['span', { 'data-merge-tag': String(node.attrs.raw) }, String(node.attrs.raw)],
        renderText: ({ node }) => String(node.attrs.raw),
        addNodeView: () => ({ node }) => {
            const dom = document.createElement('span');
            let current: PMNode = node;
            const paint = (): void => {
                const raw = String(current.attrs.raw);
                dom.className = className;
                dom.setAttribute('data-merge-tag', raw);
                dom.title = raw;
                dom.textContent = label(raw);
            };
            paint();
            views.add(paint);
            return {
                dom,
                update: (next: PMNode) => {
                    if (next.type !== current.type) return false;
                    current = next;
                    paint();
                    return true;
                },
                selectNode: () => dom.setAttribute('data-on', ''),
                deselectNode: () => dom.removeAttribute('data-on'),
                ignoreMutation: () => true,
                destroy: () => views.delete(paint),
            };
        },
        addProseMirrorPlugins: () => [
            new Plugin({
                // `{{campo}}` escrito a mano o pegado se vuelve etiqueta (no mientras el teclado del celular compone la palabra).
                appendTransaction: (trs, _old, state) => {
                    if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta('composition') !== undefined)) return null;
                    const type = state.schema.nodes[TAG_NODE];
                    if (!type) return null;
                    const found: Array<{ from: number; to: number; raw: string; node: PMNode }> = [];
                    state.doc.descendants((node, pos) => {
                        if (!node.isText || !node.text?.includes('{{')) return;
                        let at = pos;
                        for (const part of splitTags(node.text)) {
                            const size = 'raw' in part ? part.raw.length : part.text.length;
                            if ('raw' in part) found.push({ from: at, to: at + size, raw: part.raw, node });
                            at += size;
                        }
                    });
                    if (found.length === 0) return null;
                    const tr = state.tr;
                    for (const f of found.reverse()) tr.replaceWith(f.from, f.to, type.create({ raw: f.raw }, null, f.node.marks));
                    return tr;
                },
            }),
        ],
    });
}

/** Inserta una variable donde está el cursor (o en lugar de `range`), con el formato de ese texto. */
export function insertTag(editor: Editor, tag: string, range?: { from: number; to: number }): void {
    const marks = editor.state.storedMarks ?? editor.state.selection.$from.marks();
    const chain = editor.chain().focus();
    if (range) chain.deleteRange(range);
    chain.insertContent({ type: TAG_NODE, attrs: { raw: `{{${tag}}}` }, marks: marks.map((m) => m.toJSON() as { type: string }) }).run();
}
