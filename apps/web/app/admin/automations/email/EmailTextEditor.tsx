import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor, type Extensions } from '@tiptap/react';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { Highlight } from '@tiptap/extension-highlight';
import { StarterKit } from '@tiptap/starter-kit';
import {
    Bold,
    Braces,
    Heading2,
    Italic,
    Link2,
    List,
    ListOrdered,
    Quote,
    Strikethrough,
    Underline as UnderlineIcon,
} from 'lucide-react';
import type { EmailRichDoc } from '@imagina-base/shared';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { MergeTagPicker } from '../MergeTagPicker';
import { useMergeTagSections, type MergeTagContext, type MergeTagSection } from '../mergeTagCatalog';
import { TagSuggest } from '../TagSuggest';
import { emailTagNode, insertTag, useLiveTagLabel, useTagLabel, type TagLabeler } from './emailTagNode';
import { packTags, unpackTags } from './emailTags';

/**
 * v0.1.265 — Editor de texto de un bloque del correo (ADR-S34). TipTap con
 * SÓLO lo que el renderizador de correos sabe traducir a HTML compatible:
 * párrafos, títulos, listas, cita, negrita/cursiva/subrayado/tachado, enlaces
 * y color. Las variables se guardan como texto `{{slug}}` (el motor las
 * resuelve al enviar) y se ven como etiquetas con el nombre del campo. Guarda
 * el ÁRBOL del documento, nunca HTML.
 */
const TEXT_COLORS: Array<{ label: string; value: string | null }> = [
    { label: 'Normal', value: null },
    { label: 'Gris', value: '#6b7280' },
    { label: 'Rojo', value: '#dc2626' },
    { label: 'Naranja', value: '#ea580c' },
    { label: 'Verde', value: '#16a34a' },
    { label: 'Azul', value: '#2563eb' },
    { label: 'Violeta', value: '#7c3aed' },
];

/** Las extensiones del texto de un correo: las mismas en el panel y al escribir sobre el correo. */
export function emailTextExtensions(tags: { label: TagLabeler; views: Set<() => void>; className: string }): Extensions {
    return [
        StarterKit.configure({
            heading: { levels: [2, 3] },
            codeBlock: false,
            code: false,
            horizontalRule: false,
            link: {
                openOnClick: false,
                autolink: true,
                protocols: ['http', 'https', 'mailto', 'tel'],
            },
        }),
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        emailTagNode(tags),
    ];
}

/** La misma etiqueta de las casillas con variables (`mergeTagInput.css`). */
const PANEL_TAG = 'imtag';

export function EmailTextEditor({
    value,
    onChange,
    fields,
    tagContext,
    extraTags,
}: {
    value: EmailRichDoc | null;
    onChange: (doc: EmailRichDoc) => void;
    fields: FieldEntity[];
    /** v0.1.266 — también lo usa el editor de documentos PDF. */
    tagContext?: MergeTagContext;
    extraTags?: MergeTagSection[];
}): JSX.Element {
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const tags = useLiveTagLabel(useTagLabel(fields, tagContext, extraTags));
    const editor = useEditor({
        extensions: emailTextExtensions({ ...tags, className: PANEL_TAG }),
        content: value ? unpackTags(value) : { type: 'doc', content: [{ type: 'paragraph' }] },
        editorProps: {
            attributes: {
                class: 'imcrm-prose imcrm-min-h-[110px] imcrm-px-3 imcrm-py-2 imcrm-text-sm focus:imcrm-outline-none',
                'data-testid': 'email-text-editor',
            },
        },
        onUpdate: ({ editor: ed }) => onChangeRef.current(packTags(ed.getJSON() as EmailRichDoc)),
    });

    // Un bloque distinto con el editor ya montado (el padre usa `key` por id,
    // pero un deshacer puede cambiar el contenido del MISMO bloque).
    const lastExternal = useRef(value);
    useEffect(() => {
        if (!editor || value === lastExternal.current) return;
        lastExternal.current = value;
        const current = JSON.stringify(packTags(editor.getJSON() as EmailRichDoc));
        if (value && JSON.stringify(value) !== current) editor.commands.setContent(unpackTags(value), { emitUpdate: false });
    }, [editor, value]);

    return (
        <div className="imcrm-overflow-hidden imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background focus-within:imcrm-ring-2 focus-within:imcrm-ring-ring">
            {editor && <EmailTextToolbar editor={editor} fields={fields} tagContext={tagContext} extraTags={extraTags} />}
            <EditorContent editor={editor} />
            {editor && <EmailTagSuggest editor={editor} fields={fields} tagContext={tagContext} extraTags={extraTags} />}
        </div>
    );
}

/** Al escribir `{{` en el texto de un correo, los mismos campos del botón «Variable». */
export function EmailTagSuggest({ editor, fields, tagContext, extraTags }: { editor: Editor; fields: FieldEntity[]; tagContext?: MergeTagContext; extraTags?: MergeTagSection[] }): JSX.Element {
    const usable = useMemo(() => fields.filter((f) => f.type !== 'relation'), [fields]);
    const sections = useMergeTagSections({ fields: usable, context: tagContext, extra: extraTags, use: tagContext === 'document' ? undefined : 'text' });
    return <TagSuggest editor={editor} sections={sections} onPick={(tag, range) => insertTag(editor, tag, range)} />;
}

/** Al cerrar un desplegable de la barra se sigue escribiendo (salvo que se haya tocado otra cosa). */
export function backToText(e: Event, editor: Editor): void {
    e.preventDefault();
    if (document.activeElement === document.body) editor.commands.focus();
}

/** La barra de formato. `floating` (sobre el correo): sin fondo ni borde, en una sola línea. */
export function EmailTextToolbar({
    editor,
    fields,
    tagContext,
    extraTags,
    floating = false,
}: {
    editor: Editor;
    fields: FieldEntity[];
    tagContext?: MergeTagContext;
    extraTags?: MergeTagSection[];
    floating?: boolean;
}): JSX.Element {
    const [, force] = useState(0);
    useEffect(() => {
        const rerender = (): void => force((n) => n + 1);
        editor.on('selectionUpdate', rerender);
        editor.on('transaction', rerender);
        return () => {
            editor.off('selectionUpdate', rerender);
            editor.off('transaction', rerender);
        };
    }, [editor]);
    const [tagsOpen, setTagsOpen] = useState(false);
    const [colorOpen, setColorOpen] = useState(false);
    // v0.1.270 — El enlace se edita en un popover (antes era `window.prompt`,
    // que bloquea la página y en varios navegadores ni aparece en un iframe).
    const [linkOpen, setLinkOpen] = useState(false);
    const [linkDraft, setLinkDraft] = useState('');

    const openLink = (open: boolean): void => {
        if (open) setLinkDraft((editor.getAttributes('link').href as string | undefined) ?? '');
        setLinkOpen(open);
    };
    const applyLink = (): void => {
        const url = linkDraft.trim();
        if (url === '' || url === 'https://') editor.chain().focus().extendMarkRange('link').unsetLink().run();
        else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
        setLinkOpen(false);
    };

    return (
        <div className={cn('imcrm-flex imcrm-items-center imcrm-gap-0.5', !floating && 'imcrm-flex-wrap imcrm-border-b imcrm-border-border imcrm-bg-muted/40 imcrm-px-1 imcrm-py-1')}>
            <Tool label={__('Negrita')} active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} icon={Bold} />
            <Tool label={__('Cursiva')} active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} icon={Italic} />
            <Tool label={__('Subrayado')} active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} icon={UnderlineIcon} />
            <Tool label={__('Tachado')} active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()} icon={Strikethrough} />
            <Sep />
            <Tool label={__('Subtítulo')} active={editor.isActive('heading')} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} icon={Heading2} />
            <Tool label={__('Lista')} active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} icon={List} />
            <Tool label={__('Lista numerada')} active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} icon={ListOrdered} />
            <Tool label={__('Cita')} active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()} icon={Quote} />
            <Sep />
            <Popover open={linkOpen} onOpenChange={openLink}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        title={__('Enlace')}
                        aria-label={__('Enlace')}
                        aria-pressed={editor.isActive('link')}
                        onMouseDown={(e) => e.preventDefault()}
                        className={cn(
                            'imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-items-center imcrm-justify-center imcrm-rounded imcrm-text-foreground/80 hover:imcrm-bg-accent',
                            editor.isActive('link') && 'imcrm-bg-primary/15 imcrm-text-primary',
                        )}
                    >
                        <Link2 className="imcrm-h-3.5 imcrm-w-3.5" />
                    </button>
                </PopoverTrigger>
                <PopoverContent className="imcrm-w-72 imcrm-p-2" align="start" onCloseAutoFocus={(e) => backToText(e, editor)} data-testid="email-link-popover">
                    <form
                        className="imcrm-flex imcrm-flex-col imcrm-gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            applyLink();
                        }}
                    >
                        <label className="imcrm-text-[11px] imcrm-text-muted-foreground" htmlFor="email-link-url">
                            {editor.state.selection.empty && !editor.isActive('link')
                                ? __('Selecciona primero el texto del enlace. Dirección:')
                                : __('Dirección (https://…, mailto:… o una variable {{campo}})')}
                        </label>
                        <input
                            id="email-link-url"
                            autoFocus
                            value={linkDraft}
                            onChange={(e) => setLinkDraft(e.target.value)}
                            placeholder="https://"
                            className="imcrm-h-8 imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-2 imcrm-text-xs"
                        />
                        <div className="imcrm-flex imcrm-justify-end imcrm-gap-1.5">
                            {editor.isActive('link') && (
                                <button
                                    type="button"
                                    className="imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-xs imcrm-text-destructive hover:imcrm-bg-destructive/10"
                                    onClick={() => {
                                        editor.chain().focus().extendMarkRange('link').unsetLink().run();
                                        setLinkOpen(false);
                                    }}
                                >
                                    {__('Quitar enlace')}
                                </button>
                            )}
                            <button type="submit" className="imcrm-rounded imcrm-bg-primary imcrm-px-2.5 imcrm-py-1 imcrm-text-xs imcrm-font-medium imcrm-text-primary-foreground">
                                {__('Aplicar')}
                            </button>
                        </div>
                    </form>
                </PopoverContent>
            </Popover>
            <Popover open={colorOpen} onOpenChange={setColorOpen}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        title={__('Color del texto')}
                        aria-label={__('Color del texto')}
                        className="imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-items-center imcrm-justify-center imcrm-rounded hover:imcrm-bg-accent"
                    >
                        <span
                            className="imcrm-h-3.5 imcrm-w-3.5 imcrm-rounded-full imcrm-border imcrm-border-border"
                            style={{ background: (editor.getAttributes('textStyle').color as string | undefined) ?? 'currentColor' }}
                        />
                    </button>
                </PopoverTrigger>
                <PopoverContent className="imcrm-w-40 imcrm-p-1" align="start" onCloseAutoFocus={(e) => backToText(e, editor)}>
                    {TEXT_COLORS.map((c) => (
                        <button
                            key={c.label}
                            type="button"
                            onClick={() => {
                                if (c.value === null) editor.chain().focus().unsetColor().run();
                                else editor.chain().focus().setColor(c.value).run();
                                setColorOpen(false);
                            }}
                            className="imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs hover:imcrm-bg-accent"
                        >
                            <span
                                className="imcrm-h-3.5 imcrm-w-3.5 imcrm-rounded imcrm-border imcrm-border-border"
                                style={c.value ? { background: c.value } : undefined}
                            />
                            {__(c.label)}
                        </button>
                    ))}
                </PopoverContent>
            </Popover>
            <Popover open={tagsOpen} onOpenChange={setTagsOpen}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        className="imcrm-ml-auto imcrm-flex imcrm-h-7 imcrm-items-center imcrm-gap-1 imcrm-rounded imcrm-px-2 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary hover:imcrm-bg-primary/10"
                    >
                        <Braces className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Variable')}
                    </button>
                </PopoverTrigger>
                <PopoverContent className="imcrm-w-[340px] imcrm-p-0" align="end" onCloseAutoFocus={(e) => backToText(e, editor)}>
                    <MergeTagPicker
                        fields={fields.filter((f) => f.type !== 'relation')}
                        context={tagContext}
                        extra={extraTags}
                        use={tagContext === 'document' ? undefined : 'text'}
                        onPick={(tag) => {
                            insertTag(editor, tag);
                            setTagsOpen(false);
                        }}
                    />
                </PopoverContent>
            </Popover>
        </div>
    );
}

function Tool({
    label,
    active,
    onClick,
    icon: Icon,
}: {
    label: string;
    active: boolean;
    onClick: () => void;
    icon: typeof Bold;
}): JSX.Element {
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClick}
            className={cn(
                'imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-items-center imcrm-justify-center imcrm-rounded imcrm-text-foreground/80 hover:imcrm-bg-accent',
                active && 'imcrm-bg-primary/15 imcrm-text-primary',
            )}
        >
            <Icon className="imcrm-h-3.5 imcrm-w-3.5" />
        </button>
    );
}

function Sep(): JSX.Element {
    return <span className="imcrm-mx-0.5 imcrm-h-4 imcrm-w-px imcrm-bg-border" />;
}
