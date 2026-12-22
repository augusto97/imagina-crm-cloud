import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { EditorContent, Node, useEditor } from '@tiptap/react';
import { Placeholder } from '@tiptap/extensions';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { StarterKit } from '@tiptap/starter-kit';
import { AlertTriangle, ArrowLeftRight, Braces, Check, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useEventCallback } from '@/hooks/useEventCallback';
import { __, _n, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { variableLabel } from './canvas/stepPreview';
import { AutomationFlowContext, StepVariablesContext } from './flowContext';
import { tagNames, useMergeTagSections, type CatalogSection, type MergeTagContext, type MergeTagSection } from './mergeTagCatalog';
import { TagSectionList } from './MergeTagPicker';
import { docToText, formatsFor, normalizeText, parseTag, splitTags, TAG_NODE, tagBody, tagLabel, textToDoc, withFormat, type TagUse, type TokenDocNode } from './mergeTagText';
import { TagSuggest, type TagRange } from './TagSuggest';
import { unknownVariables } from './unknownVariables';
import './mergeTagInput.css';

export { MergeTagPicker } from './MergeTagPicker';
export type { MergeTagContext, MergeTagSection } from './mergeTagCatalog';

/**
 * Una casilla de texto con variables. v0.1.524 — cada variable se ve como una
 * etiqueta con el nombre del campo («Cliente»), no como `{{cliente}}`: se
 * inserta con el botón «Campo» o escribiendo `{{`, y al tocarla se elige cómo
 * se muestra (el monto con su moneda, la fecha larga…). El texto que se guarda
 * es el de siempre: copiarlo, pegarlo o escribirlo a mano da lo mismo.
 */
export interface MergeTagInputProps {
    value: string;
    onChange: (next: string) => void;
    fields: FieldEntity[];
    /** Con `rows`, acepta varios renglones y crece con lo que se escribe. */
    rows?: number;
    placeholder?: string;
    className?: string;
    'aria-label'?: string;
    /** v0.1.266 — dónde se usa (un documento PDF no tiene «valor anterior» ni cobro). */
    tagContext?: MergeTagContext;
    /** v0.1.266 — variables propias del lugar (las filas de totales de un documento). */
    extraTags?: MergeTagSection[];
    /**
     * Para qué es la casilla: `text` lo lee una persona (la fecha y el monto
     * entran con formato), `email` es un correo de destino, `raw` va a otro
     * campo u otro sistema.
     */
    use?: TagUse;
    /** Sin marco ni fondo: la cabecera del editor de correos. */
    bare?: boolean;
    'data-testid'?: string;
}

/** Desde aquí la casilla deja de crecer y se desplaza por dentro. */
const MAX_HEIGHT = 340;
const LINE = 20;

interface TagLook {
    label: string;
    missing: boolean;
}

/** Los `{{…}}` escritos a mano o pegados se vuelven etiqueta. */
function convertTags(state: EditorState): Transaction | null {
    const type = state.schema.nodes[TAG_NODE];
    if (!type) return null;
    const found: Array<{ from: number; to: number; raw: string }> = [];
    state.doc.descendants((node, pos) => {
        if (!node.isText || !node.text?.includes('{{')) return;
        let at = pos;
        for (const part of splitTags(node.text)) {
            const size = 'raw' in part ? part.raw.length : part.text.length;
            if ('raw' in part) found.push({ from: at, to: at + size, raw: part.raw });
            at += size;
        }
    });
    if (found.length === 0) return null;
    const tr = state.tr;
    for (const f of found.reverse()) tr.replaceWith(f.from, f.to, type.create({ raw: f.raw }));
    return tr;
}

function tagNode(look: (raw: string) => TagLook, views: Set<() => void>): Node {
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
                const { label, missing } = look(raw);
                dom.className = missing ? 'imtag imtag-missing' : 'imtag';
                dom.setAttribute('data-merge-tag', raw);
                dom.title = raw;
                dom.textContent = label;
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
                selectNode: () => dom.classList.add('imtag-selected'),
                deselectNode: () => dom.classList.remove('imtag-selected'),
                ignoreMutation: () => true,
                destroy: () => views.delete(paint),
            };
        },
        addProseMirrorPlugins: () => [
            new Plugin({
                // Mientras el teclado del celular compone una palabra no se toca: se convierte al salir.
                appendTransaction: (trs, _old, state) => (trs.some((t) => t.docChanged) && !trs.some((t) => t.getMeta('composition') !== undefined) ? convertTags(state) : null),
            }),
        ],
    });
}

const toText = (content: Fragment): string => {
    const nodes = (content.toJSON() ?? []) as TokenDocNode[];
    return docToText({ type: 'doc', content: nodes[0]?.type === 'paragraph' ? nodes : [{ type: 'paragraph', content: nodes }] });
};

/** El texto del rótulo que está justo antes de la casilla (o de la caja que la contiene). */
function labelBeside(el: HTMLElement | null): string {
    for (let at = el, up = 0; at && up < 3; at = at.parentElement, up++) {
        const prev = at.previousElementSibling;
        const label = prev?.matches('label') ? prev : prev?.querySelector('label, input, select, textarea, [contenteditable]');
        if (label?.matches('label')) return (label.textContent ?? '').replace(/\*\s*$/, '').trim();
        if (label) return '';
    }
    return '';
}

export function MergeTagInput({ value, onChange, fields, rows, placeholder, className, tagContext = 'automation', extraTags, use = 'raw', bare = false, ...rest }: MergeTagInputProps): JSX.Element {
    const multiline = (rows ?? 0) > 0;
    const sections = useMergeTagSections({ fields, context: tagContext, extra: extraTags, use });

    // v0.1.520 — en una automatización, avisa de una variable que no existe.
    const flow = useContext(AutomationFlowContext);
    const stepVars = useContext(StepVariablesContext);
    const missing = useMemo(
        () =>
            flow && tagContext === 'automation' && fields.length > 0
                ? unknownVariables(value, [...fields.map((f) => f.slug), ...[...stepVars, ...(extraTags ?? [])].flatMap((s) => s.items.map((i) => i.tag))], flow.triggerType)
                : [],
        [flow, tagContext, fields, value, stepVars, extraTags],
    );
    const names = useMemo(() => tagNames(sections), [sections]);
    const look = useEventCallback((raw: string): TagLook => {
        const name = tagBody(raw).split('|')[0]!.replace(/^before\./, '');
        return { label: tagLabel(raw, fields, names, (body) => variableLabel(body, fields)), missing: missing.includes(name) };
    });
    // En un ejemplo de código las llaves son parte del ejemplo.
    const hint = placeholder?.includes('{"') ? placeholder : (placeholder ?? '').replace(/\{\{[^{}]+\}\}/g, (raw) => look(raw).label);

    const views = useRef(new Set<() => void>());
    const lookRef = useRef(look);
    const hintRef = useRef(hint);
    hintRef.current = hint;
    const attrs = useRef<Record<string, string>>({});
    const root = useRef<HTMLDivElement>(null);
    const [nearby, setNearby] = useState('');
    const given = rest['aria-label'];
    const name = given ?? (nearby || hint);
    attrs.current = {
        ...(name !== '' ? { 'aria-label': name } : {}),
        ...Object.fromEntries(Object.entries(rest).filter((e): e is [string, string] => typeof e[1] === 'string')),
        class: 'imtag-editor',
        role: 'textbox',
        'aria-multiline': String(multiline),
        autocorrect: 'on',
    };

    const lastText = useRef(normalizeText(value, multiline));
    const used = useRef(false);
    const [pill, setPill] = useState<{ pos: number; raw: string } | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);

    const pick = useEventCallback((tag: string, range?: TagRange) => {
        if (!editor) return;
        const chain = editor.chain();
        // Sin haber entrado a la casilla, va al final (el cursor de un campo recién abierto está al principio).
        if (range) chain.focus().deleteRange(range);
        else if (used.current) chain.focus();
        else chain.focus('end');
        chain.insertContent({ type: TAG_NODE, attrs: { raw: `{{${tag}}}` } }).run();
        setPickerOpen(false);
    });
    const openPill = useEventCallback((pos: number, raw: string) => setPill({ pos, raw }));

    const onKeyDown = useEventCallback((e: KeyboardEvent): boolean => {
        if (e.key !== 'Enter' || !editor) return false;
        const node = 'node' in editor.state.selection ? (editor.state.selection.node as PMNode) : null;
        if (node?.type.name === TAG_NODE) {
            openPill(editor.state.selection.from, String(node.attrs.raw));
            return true;
        }
        if (!multiline) return true;
        return e.shiftKey ? editor.commands.splitBlock() : false;
    });

    const extensions = useMemo(
        () => [
            StarterKit.configure({
                document: false,
                blockquote: false,
                bold: false,
                bulletList: false,
                code: false,
                codeBlock: false,
                dropcursor: false,
                gapcursor: false,
                hardBreak: false,
                heading: false,
                horizontalRule: false,
                italic: false,
                link: false,
                listItem: false,
                listKeymap: false,
                orderedList: false,
                strike: false,
                trailingNode: false,
                underline: false,
            }),
            Node.create({ name: 'doc', topNode: true, content: multiline ? 'paragraph+' : 'paragraph' }),
            tagNode((raw) => lookRef.current(raw), views.current),
            Placeholder.configure({ placeholder: () => hintRef.current, showOnlyWhenEditable: false }),
        ],
        [multiline],
    );
    const editor = useEditor(
        {
            extensions,
            content: textToDoc(value, multiline),
            editorProps: {
                attributes: () => attrs.current,
                handleKeyDown: (_view, e) => onKeyDown(e),
                handleClickOn: (_view, _pos, node, nodePos, _e, direct) => {
                    if (direct && node.type.name === TAG_NODE) openPill(nodePos, String(node.attrs.raw));
                    return false;
                },
                handlePaste: (view, e) => {
                    const text = e.clipboardData?.getData('text/plain') ?? '';
                    if (text !== '') {
                        const doc = view.state.schema.nodeFromJSON(textToDoc(text, multiline));
                        view.dispatch(view.state.tr.replaceSelection(new Slice(doc.content, 1, 1)).scrollIntoView());
                    }
                    return true;
                },
                clipboardTextSerializer: (slice) => toText(slice.content),
            },
            onUpdate: ({ editor: ed }) => {
                const next = docToText(ed.getJSON() as TokenDocNode);
                if (next === lastText.current) return;
                lastText.current = next;
                onChangeRef.current(next);
            },
            onFocus: () => {
                used.current = true;
            },
            onBlur: ({ editor: ed }) => {
                const tr = convertTags(ed.state);
                if (tr) ed.view.dispatch(tr);
            },
        },
        [multiline],
    );
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    // Lo que cambia desde afuera (deshacer del editor, otra plantilla).
    useEffect(() => {
        const text = normalizeText(value, multiline);
        if (!editor || text === lastText.current) return;
        lastText.current = text;
        editor.commands.setContent(textToDoc(value, multiline), { emitUpdate: false });
    }, [editor, value, multiline]);
    // Los nombres llegan después (los campos, el paso anterior) o cambian.
    useEffect(() => {
        views.current.forEach((paint) => paint());
    }, [fields, names, missing]);
    useEffect(() => {
        if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false));
    }, [editor, hint, name]);

    // Un campo editable no se puede atar a su <label>: toma el nombre del que tiene al lado.
    useEffect(() => {
        if (given === undefined) setNearby(labelBeside(root.current));
    }, [given]);

    const anchorAt = (rect: () => DOMRect | undefined): { current: { getBoundingClientRect: () => DOMRect } } => ({
        current: { getBoundingClientRect: () => rect() ?? editor?.view.dom.getBoundingClientRect() ?? new DOMRect() },
    });
    const pillAnchor = anchorAt(() => (editor && pill ? (editor.view.nodeDOM(pill.pos) as HTMLElement | null)?.getBoundingClientRect() : undefined));

    /** Cambia o quita la etiqueta abierta; el cursor queda después. */
    const editPill = (raw: string | null, close = true): void => {
        if (!editor || !pill) return;
        const node = editor.state.doc.nodeAt(pill.pos);
        if (node?.type.name === TAG_NODE) {
            const tr = editor.state.tr;
            if (raw === null) tr.delete(pill.pos, pill.pos + 1);
            else tr.setNodeMarkup(pill.pos, undefined, { raw });
            editor.view.dispatch(tr);
        }
        if (raw !== null && !close) setPill({ pos: pill.pos, raw });
        else closePill(raw === null ? pill.pos : pill.pos + 1);
    };
    const closePill = (caret?: number): void => {
        setPill(null);
        if (caret !== undefined) editor?.commands.focus(caret);
    };

    return (
        <div ref={root} className="imcrm-flex imcrm-w-full imcrm-min-w-0 imcrm-flex-col imcrm-gap-1.5">
            <div className={cn('imtag-box', (rows ?? 0) > 1 && 'imtag-multi', bare && 'imtag-bare', className)} style={{ '--imtag-min': `${Math.max(1, rows ?? 1) * LINE}px`, '--imtag-max': `${MAX_HEIGHT}px` } as React.CSSProperties}>
                <EditorContent editor={editor} className="imtag-content" />
                <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                    <PopoverTrigger asChild>
                        <button type="button" data-testid="merge-tag-picker" aria-label={__('Insertar un campo')} title={__('Insertar un campo (o escribe {{)')} className="imtag-add">
                            <Braces className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                            <span className="imtag-add-text">{__('Campo')}</span>
                        </button>
                    </PopoverTrigger>
                    <PopoverContent className="imcrm-w-[340px] imcrm-overflow-hidden imcrm-p-0" align={(rows ?? 0) > 1 ? 'start' : 'end'} onCloseAutoFocus={(e) => used.current && e.preventDefault()}>
                        <TagSectionList sections={sections} onPick={(tag) => pick(tag)} />
                    </PopoverContent>
                </Popover>
            </div>

            {editor && <TagSuggest editor={editor} sections={sections} onPick={pick} />}

            <Popover open={pill !== null} onOpenChange={(open) => !open && closePill()}>
                <PopoverAnchor virtualRef={pillAnchor} />
                <PopoverContent className="imcrm-w-[300px] imcrm-overflow-hidden imcrm-p-0" aria-label={__('Cómo se muestra este campo')} onCloseAutoFocus={(e) => e.preventDefault()} data-testid="merge-tag-menu">
                    {pill && <TagMenu key={pill.pos} raw={pill.raw} look={look(pill.raw)} fields={fields} context={tagContext} sections={sections} onChange={editPill} />}
                </PopoverContent>
            </Popover>

            {missing.length > 0 && (
                <p className="imcrm-m-0 imcrm-flex imcrm-items-start imcrm-gap-1.5 imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]" role="status" data-testid="merge-tag-unknown">
                    <AlertTriangle className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    {sprintf(
                        /* translators: %s: nombres de variables */
                        _n('%s no es un campo de esta lista: va a salir vacío.', '%s no son campos de esta lista: van a salir vacíos.', missing.length),
                        missing.map((u) => `«${u}»`).join(', '),
                    )}
                </p>
            )}
        </div>
    );
}

/** Lo que se abre al tocar una etiqueta: su formato, cambiarla o quitarla. */
function TagMenu({
    raw,
    look,
    fields,
    context,
    sections,
    onChange,
}: {
    raw: string;
    look: TagLook;
    fields: FieldEntity[];
    context: MergeTagContext;
    sections: CatalogSection[];
    onChange: (raw: string | null, close?: boolean) => void;
}): JSX.Element {
    const [replacing, setReplacing] = useState(false);
    const [code, setCode] = useState(tagBody(raw));
    const id = useId();
    const tag = parseTag(raw, fields);
    // Un documento ya muestra los datos con el formato de la empresa.
    const formats = tag.field && context === 'automation' ? formatsFor(tag.field) : [];
    const suffix = tag.suffix === '|value' ? '' : tag.suffix;
    if (replacing) return <TagSectionList sections={sections} onPick={(next) => onChange(`{{${next}}}`)} />;
    const apply = (): void => {
        const next = `{{${code.trim()}}}`;
        if (next !== raw && splitTags(next).length === 1 && 'raw' in splitTags(next)[0]!) onChange(next);
    };
    return (
        <div className="imcrm-flex imcrm-flex-col">
            <div className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-border-b imcrm-border-border imcrm-py-1.5 imcrm-pl-3 imcrm-pr-1.5">
                <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-[13px] imcrm-font-medium">{look.label}</span>
                <Button type="button" variant="ghost" size="icon" className="imcrm-h-8 imcrm-w-8" aria-label={__('Cambiar por otro')} title={__('Cambiar por otro')} onClick={() => setReplacing(true)}>
                    <ArrowLeftRight className="imcrm-h-4 imcrm-w-4" />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="imcrm-h-8 imcrm-w-8" aria-label={__('Quitar')} title={__('Quitar')} onClick={() => onChange(null)}>
                    <Trash2 className="imcrm-h-4 imcrm-w-4" />
                </Button>
            </div>
            {formats.length > 1 && (
                <div role="radiogroup" aria-label={__('Cómo se muestra')} className="imcrm-p-1.5">
                    {formats.map((f) => (
                        <button
                            key={f.suffix}
                            type="button"
                            role="radio"
                            aria-checked={f.suffix === suffix}
                            onClick={() => onChange(withFormat(raw, f.suffix, fields))}
                            className="imcrm-flex imcrm-min-h-9 imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-md imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-[13px] hover:imcrm-bg-accent focus-visible:imcrm-bg-accent focus-visible:imcrm-outline-none"
                        >
                            <Check className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary', f.suffix !== suffix && 'imcrm-invisible')} aria-hidden />
                            <span className="imcrm-shrink-0">{f.label}</span>
                            <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-right imcrm-text-xs imcrm-text-muted-foreground">{f.example}</span>
                        </button>
                    ))}
                </div>
            )}
            <form
                className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-px-3 imcrm-py-2 first:imcrm-border-t-0"
                onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    apply();
                }}
            >
                <label htmlFor={id} className="imcrm-shrink-0 imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Código')}
                </label>
                <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} onBlur={apply} spellCheck={false} autoComplete="off" className="imcrm-h-8 imcrm-font-mono imcrm-text-xs" />
            </form>
        </div>
    );
}
