import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Editor, Node, type Extensions } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Braces, Check } from 'lucide-react';
import type { EmailBlock, EmailDesign, EmailInnerBlock, EmailRichDoc } from '@imagina-base/shared';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useEventCallback } from '@/hooks/useEventCallback';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { MergeTagPicker } from '../MergeTagPicker';
import { docToText, textToDoc, type TokenDocNode } from '../mergeTagText';

import { inlineKind, plainPatch, plainValue, textMetrics } from './emailInline';
import type { InlineHost } from './emailInlineDom';
import type { FramePoint } from './EmailPreviewFrame';
import { emailTagNode, insertTag, useLiveTagLabel, type TagLabeler } from './emailTagNode';
import { packTags, unpackTags } from './emailTags';
import { EmailTagSuggest, EmailTextToolbar, backToText, emailTextExtensions } from './EmailTextEditor';

/**
 * v0.1.524 — Escribir SOBRE el correo: el mismo editor de texto del panel,
 * montado en el lugar del bloque dentro de la vista previa (con su letra, su
 * color y su ancho). La barra de formato es de la app y flota sobre el bloque;
 * lo que se escribe entra al diseño al instante. Enter termina un Título o un
 * Botón; Esc, cualquiera.
 */

/** Un renglón por párrafo, sin formato: lo que guardan un Título y un Botón. */
const PLAIN_KIT: Extensions = [
    StarterKit.configure({
        blockquote: false,
        bold: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        document: false,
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
    Node.create({ name: 'doc', topNode: true, content: 'paragraph+' }),
];

/** Los textos de fábrica se eligen enteros: escribir los reemplaza. */
const STARTERS = new Set(['Título', 'Ver más', 'Escribe aquí tu mensaje.']);

const GAP = 8;

export function EmailInlineEditor({
    host,
    area,
    docked,
    block,
    design,
    at,
    fields,
    label,
    onPatch,
    onDone,
}: {
    host: InlineHost;
    /** El contenedor (con `position: relative`) donde flota la barra. */
    area: HTMLElement | null;
    /** Celular: la barra va fija arriba del correo. */
    docked: boolean;
    block: EmailBlock | EmailInnerBlock;
    design: EmailDesign;
    /** Dónde se tocó: ahí queda el cursor. */
    at: FramePoint | null;
    fields: FieldEntity[];
    label: TagLabeler;
    onPatch: (patch: Record<string, unknown>) => void;
    onDone: () => void;
}): JSX.Element {
    const [editor, setEditor] = useState<Editor | null>(null);
    const bar = useRef<HTMLDivElement | null>(null);
    const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
    const patch = useEventCallback(onPatch);
    const done = useEventCallback(onDone);
    const tags = useLiveTagLabel(label);
    const rich = inlineKind(block) === 'rich';
    const first = useRef({ block, design, at });

    useEffect(() => {
        const { block: b, design: d, at: point } = first.current;
        const isText = b.type === 'text';
        const { holder } = host;
        if (isText) {
            const m = textMetrics(d, b);
            holder.style.fontSize = `${m.size}px`;
            holder.style.lineHeight = `${m.lineHeight}px`;
            holder.style.setProperty('--ib-gap', `${m.gap}px`);
        }
        holder.style.setProperty('--ib-accent', d.theme.accent);
        holder.style.setProperty('--ib-link', d.theme.link_color ?? d.theme.accent);
        const node = { ...tags, className: 'ib-tag' };
        const ed = new Editor({
            element: { mount: holder },
            extensions: isText ? emailTextExtensions(node) : [...PLAIN_KIT, emailTagNode(node)],
            content: isText ? unpackTags(b.doc ?? { type: 'doc', content: [{ type: 'paragraph' }] }) : textToDoc(plainValue(b), true),
            editorProps: {
                attributes: { role: 'textbox', 'aria-multiline': String(isText), 'aria-label': isText ? __('Texto del correo') : b.type === 'button' ? __('Texto del botón') : __('Título del correo') },
                handleKeyDown: (_view, e) => {
                    if (e.isComposing) return false;
                    if (e.key === 'Escape' || (e.key === 'Enter' && (isText ? e.ctrlKey || e.metaKey : !e.shiftKey))) {
                        // El editor de correos también escucha Esc (quita la selección): aquí sólo se deja de escribir.
                        e.stopPropagation();
                        done();
                        return true;
                    }
                    return false;
                },
            },
            onUpdate: ({ editor: e }) => patch(isText ? { doc: packTags(e.getJSON() as EmailRichDoc) } : plainPatch(b, docToText(e.getJSON() as TokenDocNode))),
        });
        const text = ed.getText().trim();
        const hit = point ? ed.view.posAtCoords({ left: point.x, top: point.y }) : null;
        if (STARTERS.has(text)) ed.commands.focus('all');
        else ed.commands.focus(hit?.pos ?? 'end');
        setEditor(ed);
        return () => {
            setEditor(null);
            ed.destroy();
        };
    }, [host, tags, patch, done]);

    // Tocar cualquier otra parte de la app termina de escribir (la barra y sus desplegables, no).
    useEffect(() => {
        const mine = (t: Element | null): boolean =>
            !t || t === host.frame || t === document.body || Boolean(bar.current?.contains(t)) || Boolean(t.closest('[data-radix-popper-content-wrapper]'));
        const onPointer = (e: Event): void => {
            const t = e.target as Element | null;
            if (t?.closest && !mine(t)) done();
        };
        // El foco se mira un instante después: al abrir un desplegable de la
        // barra, la ventana lo pasea por un botón suyo antes de soltarlo.
        let timer = 0;
        const onFocus = (): void => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => !mine(document.activeElement) && done(), 60);
        };
        document.addEventListener('pointerdown', onPointer, true);
        document.addEventListener('focusin', onFocus);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('pointerdown', onPointer, true);
            document.removeEventListener('focusin', onFocus);
        };
    }, [host, done]);

    // La barra sigue al bloque: al escribir crece, al desplazarse se mueve.
    useLayoutEffect(() => {
        const win = host.frame.contentWindow;
        if (docked || !area || !win || !editor) return;
        const follow = (): void => {
            const el = bar.current;
            if (!el) return;
            const a = area.getBoundingClientRect();
            const f = host.frame.getBoundingClientRect();
            const b = host.block.getBoundingClientRect();
            const min = f.top - a.top + GAP;
            const above = f.top - a.top + b.top - el.offsetHeight - GAP;
            const below = f.top - a.top + b.bottom + GAP;
            const max = f.bottom - a.top - el.offsetHeight - GAP;
            const top = above >= min ? Math.min(above, max) : below <= max ? Math.max(below, min) : min;
            const left = f.left - a.left + b.left + b.width / 2 - el.offsetWidth / 2;
            setPlace({ top, left: Math.max(GAP, Math.min(left, a.width - el.offsetWidth - GAP)) });
        };
        follow();
        editor.on('update', follow);
        win.addEventListener('scroll', follow, { passive: true });
        const ro = new ResizeObserver(follow);
        ro.observe(area);
        return () => {
            editor.off('update', follow);
            win.removeEventListener('scroll', follow);
            ro.disconnect();
        };
    }, [host, area, docked, editor]);

    return (
        <div
            ref={bar}
            role="toolbar"
            aria-label={__('Formato del texto')}
            data-testid="email-inline-bar"
            className={cn(
                'imcrm-z-20 imcrm-flex imcrm-items-center imcrm-gap-0.5 imcrm-border-border imcrm-bg-popover imcrm-p-1 imcrm-text-popover-foreground',
                docked ? 'imcrm-w-full imcrm-shrink-0 imcrm-border-b' : 'imcrm-absolute imcrm-w-max imcrm-rounded-xl imcrm-border imcrm-shadow-imcrm-lg',
            )}
            style={docked ? undefined : { left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
        >
            {/* En el celular los botones se deslizan y «Hecho» queda siempre a la vista. */}
            <div className={cn('imcrm-flex imcrm-items-center', docked && 'imcrm-min-w-0 imcrm-flex-1 imcrm-overflow-x-auto')}>
                {editor && (rich ? <EmailTextToolbar editor={editor} fields={fields} floating /> : <FieldButton editor={editor} fields={fields} />)}
            </div>
            <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={done}
                title={rich ? __('Terminar (Esc)') : __('Terminar (Enter)')}
                className="imcrm-ml-1 imcrm-flex imcrm-h-7 imcrm-shrink-0 imcrm-items-center imcrm-gap-1 imcrm-rounded-lg imcrm-bg-primary imcrm-px-2.5 imcrm-text-[11px] imcrm-font-semibold imcrm-text-primary-foreground hover:imcrm-bg-primary/90"
            >
                <Check className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                {__('Hecho')}
            </button>
            {editor && <EmailTagSuggest editor={editor} fields={fields} />}
        </div>
    );
}

function FieldButton({ editor, fields }: { editor: Editor; fields: FieldEntity[] }): JSX.Element {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    className="imcrm-flex imcrm-h-7 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-lg imcrm-px-2 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary hover:imcrm-bg-primary/10"
                >
                    <Braces className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {__('Insertar un campo')}
                </button>
            </PopoverTrigger>
            <PopoverContent className="imcrm-w-[340px] imcrm-overflow-hidden imcrm-p-0" align="start" onCloseAutoFocus={(e) => backToText(e, editor)}>
                <MergeTagPicker
                    fields={fields.filter((f) => f.type !== 'relation')}
                    use="text"
                    onPick={(tag) => {
                        insertTag(editor, tag);
                        setOpen(false);
                    }}
                />
            </PopoverContent>
        </Popover>
    );
}
