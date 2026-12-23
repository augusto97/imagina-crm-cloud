import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, Braces, Database, LayoutTemplate, ListTree, Loader2, Monitor, Moon, MoreHorizontal, Plus, Redo2, Send, SlidersHorizontal, Smartphone, Undo2, X } from 'lucide-react';
import { renderEmailHtml, type EmailBlock, type EmailBlockType, type EmailDesign, type EmailTestResult } from '@imagina-base/shared';

import { activeMembership } from '@/cloud/session';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useToast } from '@/components/ui/toast';
import { useEventCallback } from '@/hooks/useEventCallback';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { api } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { IconToggle, Kbd, Segmented, TabBtn } from './designerUi';
import { BlockTiles, InsertMenu, SectionTiles } from './EmailAddPanel';
import { EmailBlockInspector, type InspectorTab } from './EmailBlockInspector';
import {
    EMAIL_BLOCK_LABELS,
    appendToColumn,
    duplicateBlock,
    findBlock,
    insertAt,
    insertBlocksAt,
    locate,
    moveBlock,
    moveTo,
    removeBlock,
    setColumnCount,
    targetAfter,
    updateBlock,
    type DragSource,
    type DropTarget,
} from './emailDesignOps';
import { gapBelow, nearestGap, resolveDrop } from './emailDnd';
import { commitDraft, draftIsDirty, redoDraft, startDraft, undoDraft, type EmailHeader } from './emailDraft';
import { EmailInbox } from './EmailInbox';
import { inlineKind, type InlineKind } from './emailInline';
import type { InlineHost } from './emailInlineDom';
import { EmailInlineEditor } from './EmailInlineEditor';
import { EmailOutline } from './EmailOutline';
import { EmailPreviewFrame, type BlockAction, type FramePoint, type PreviewDnd, type PreviewInsert } from './EmailPreviewFrame';
import { sectionByKey, type SectionContext } from './emailSections';
import { useTagLabel } from './emailTagNode';
import { EmailTemplatesGallery } from './EmailTemplatesGallery';
import { EmailThemePanel } from './EmailThemePanel';

/**
 * v0.1.265 — Editor de correos a pantalla completa (ADR-S34).
 *
 * Centro: el correo como llega a la bandeja —quién lo manda, el asunto y la
 * vista previa, que se escriben ahí— y debajo el cuerpo REAL (el mismo HTML
 * que sale por Gmail/Outlook), en escritorio o celular, con las variables como
 * etiquetas o resueltas contra un registro de la lista.
 * Izquierda: lo que se agrega (bloques y secciones listas) y la estructura.
 * Derecha: los ajustes del bloque elegido o, sin ninguno, el estilo general.
 *
 * v0.1.270 — Arrastrar y soltar (del panel al correo, y para reordenar en la
 * vista previa o en la estructura, también entre columnas), barra flotante del
 * bloque elegido, vista en modo oscuro (con los colores propios del tema o la
 * simulación de Gmail/Outlook), celular a 375px reales y atajos de teclado
 * que funcionan también con el foco dentro de la vista previa.
 *
 * v0.1.524 — Asunto y vista previa en el mismo deshacer que el diseño, «+»
 * entre bloques, escribir sobre el correo, secciones listas y, en el celular,
 * el correo siempre a la vista con las herramientas en un panel de abajo.
 */
export interface EmailDesignerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    value: EmailDesign;
    /** v0.1.524 — también el asunto y el texto de vista previa, que se editan aquí. */
    onApply: (design: EmailDesign, header: EmailHeader) => void;
    fields: FieldEntity[];
    /** `config` actual de la acción (remitente, vista con datos reales y prueba). */
    actionConfig: Record<string, unknown>;
    listId: number | undefined;
    subject: string;
    preheader: string;
    signatureHtml: string | null;
    signatureHint: string;
    /** Color de la marca de la empresa (las plantillas lo adoptan). */
    brandAccent: string | null;
    /** Abrir directo en la galería de plantillas (diseño nuevo). */
    startWithTemplates?: boolean;
}

export default function EmailDesigner(props: EmailDesignerProps): JSX.Element {
    return (
        <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-bg-black/40" />
                <Dialog.Content
                    aria-describedby={undefined}
                    className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-flex imcrm-flex-col imcrm-bg-background imcrm-text-foreground focus:imcrm-outline-none"
                    onEscapeKeyDown={(e) => e.preventDefault()}
                >
                    {props.open && <DesignerBody {...props} />}
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

type Panel = 'add' | 'outline' | 'settings';

const errorResult = (err: unknown): EmailTestResult => ({
    subject: '',
    html: null,
    text: null,
    sample_record_id: null,
    sent_to: null,
    error: err instanceof Error ? err.message : String(err),
    signature_note: null,
});

function DesignerBody(props: EmailDesignerProps): JSX.Element {
    const { fields, listId, actionConfig } = props;
    const toast = useToast();
    const confirm = useConfirm();
    const narrow = useMediaQuery('(max-width: 1023px)');
    const [hist, setHist] = useState(() => startDraft({ design: props.value, subject: props.subject, preheader: props.preheader }));
    const { design, subject, preheader } = hist.present;
    const [selected, setSelected] = useState<string | null>(null);
    const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
    const [scheme, setScheme] = useState<'light' | 'dark'>('light');
    const [dataMode, setDataMode] = useState<'tags' | 'real'>('tags');
    const [leftTab, setLeftTab] = useState<'blocks' | 'outline'>('blocks');
    // v0.1.273 — la pestaña del panel del bloque se recuerda al cambiar de bloque.
    const [inspTab, setInspTab] = useState<InspectorTab>('content');
    /** Celular: qué panel está abierto debajo del correo. */
    const [panel, setPanel] = useState<Panel | null>(null);
    const [showTemplates, setShowTemplates] = useState(Boolean(props.startWithTemplates));
    const [dragging, setDragging] = useState<DragSource | null>(null);
    const dirty = draftIsDirty(hist);
    // v0.1.525 — también con «Atrás», al recargar o con un enlace del menú.
    useUnsavedChangesGuard(dirty, __('Lo que cambiaste en este correo todavía no se aplicó. Si sales ahora, se pierde.'));

    const commit = useCallback((patch: (d: EmailDesign) => EmailDesign, key: string | null = null) => {
        setHist((h) => commitDraft(h, (d) => ({ ...d, design: patch(d.design) }), key, Date.now()));
    }, []);
    const setHeader = useCallback((patch: Partial<EmailHeader>, key: string) => {
        setHist((h) => commitDraft(h, (d) => ({ ...d, ...patch }), key, Date.now()));
    }, []);
    const undo = useCallback(() => setHist(undoDraft), []);
    const redo = useCallback(() => setHist(redoDraft), []);

    const designRef = useRef(design);
    designRef.current = design;
    const selectedRef = useRef(selected);
    selectedRef.current = selected;

    // La selección se limpia si el bloque desaparece (deshacer, borrar).
    useEffect(() => {
        if (selected && !findBlock(design, selected)) setSelected(null);
    }, [design, selected]);

    // --- Escribir sobre el correo ---------------------------------------------
    const [editing, setEditing] = useState<{ id: string; kind: InlineKind; at: FramePoint | null } | null>(null);
    const [host, setHost] = useState<InlineHost | null>(null);
    const [area, setArea] = useState<HTMLElement | null>(null);
    const startWriting = useEventCallback((id: string, at: FramePoint | null) => {
        const kind = inlineKind(findBlock(design, id));
        if (!kind || dataMode !== 'tags') return;
        setSelected(id);
        setPanel(null);
        setEditing({ id, kind, at });
    });
    const onEditHost = useCallback((next: InlineHost | null, id: string) => {
        setHost(next);
        if (!next) setEditing((e) => (e?.id === id ? null : e));
    }, []);
    const stopWriting = useCallback(() => setEditing(null), []);

    const blockAction = useCallback(
        (action: BlockAction, id: string | null = selectedRef.current) => {
            if (!id || id === '__signature') return;
            if (action === 'edit') {
                startWriting(id, null);
            } else if (action === 'up' || action === 'down') {
                commit((d) => moveBlock(d, id, action === 'up' ? -1 : 1));
            } else if (action === 'duplicate') {
                const r = duplicateBlock(designRef.current, id);
                commit(() => r.design);
                if (r.newId) setSelected(r.newId);
            } else {
                commit((d) => removeBlock(d, id));
                setSelected(null);
            }
        },
        [commit, startWriting],
    );

    // --- Agregar ----------------------------------------------------------------
    const company = activeMembership()?.tenant_name ?? '';
    const sectionCtx = useMemo<SectionContext>(() => ({ fields, company, accent: design.theme.accent }), [fields, company, design.theme.accent]);
    const reveal = (id: string | null): void => {
        if (!id) {
            toast.info(__('No cabe otro bloque aquí'), __('Este lugar ya tiene el máximo de bloques.'));
            return;
        }
        setSelected(id);
        setInspTab('content');
    };
    const addBlock = (type: EmailBlockType, target?: DropTarget): void => {
        const r = insertAt(design, type, target ?? targetAfter(design, selected, type));
        if (r.id) commit(() => r.design);
        reveal(r.id);
    };
    const addSection = (key: string, target?: DropTarget): void => {
        const blocks = sectionByKey(key)?.build(sectionCtx) ?? [];
        const r = insertBlocksAt(design, blocks, target ?? targetAfter(design, selected, null));
        if (r.id) commit(() => r.design);
        // Queda elegido el ÚLTIMO: la siguiente que se agregue va debajo, no en el medio de ésta.
        reveal(r.id && blocks[blocks.length - 1]!.id);
    };

    /** El menú del «+»: dónde inserta y dónde se dibuja. */
    const [menu, setMenu] = useState<DropTarget | null>(null);
    const menuAnchor = useRef<{ getBoundingClientRect: () => DOMRect }>({ getBoundingClientRect: () => new DOMRect() });
    const openMenu = (target: DropTarget, at: DOMRect): void => {
        menuAnchor.current = { getBoundingClientRect: () => at };
        setMenu(target);
    };
    const insert: PreviewInsert = {
        near: (x, y, g) => nearestGap(designRef.current, x, y, g),
        below: (g) => (selected ? gapBelow(designRef.current, selected, g) : null),
        open: menu !== null,
        onPick: (target, at) => {
            const f = area?.querySelector('iframe')?.getBoundingClientRect();
            openMenu(target, new DOMRect((f?.left ?? 0) + at.x, (f?.top ?? 0) + at.y, 0, 0));
        },
    };

    // Atajos: los mismos con el foco en la app o DENTRO de la vista previa
    // (un iframe tiene su propio documento: sin reenviar, Ctrl+Z no andaba
    // después de tocar un bloque).
    const onKey = useEventCallback((e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        // El Esc de un desplegable (o de la pregunta de descartar) es suyo; el
        // que ya se cerró dejó su botón fuera del documento.
        if (target?.isConnected === false) return;
        if (target?.closest?.('input, textarea, select, [contenteditable="true"], [data-radix-popper-content-wrapper], [role="alertdialog"]')) return;
        if (showTemplates) {
            if (e.key === 'Escape') setShowTemplates(false);
            return;
        }
        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();
        if (mod && key === 'z') {
            e.preventDefault();
            if (e.shiftKey) redo();
            else undo();
        } else if (mod && key === 'y') {
            e.preventDefault();
            redo();
        } else if (!selected || dataMode !== 'tags') {
            return;
        } else if (mod && key === 'd') {
            e.preventDefault();
            blockAction('duplicate');
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            blockAction('remove');
        } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            blockAction(e.key === 'ArrowUp' ? 'up' : 'down');
        } else if (e.key === 'F2' || (e.key === 'Enter' && target?.tagName === 'BODY')) {
            e.preventDefault();
            startWriting(selected, null);
        } else if (e.key === 'Escape') {
            setSelected(null);
        }
    });
    useEffect(() => {
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onKey]);

    const tagLabel = useTagLabel(fields);
    const fieldLabel = useCallback((slug: string) => fields.find((f) => f.slug === slug)?.label ?? null, [fields]);
    // El asunto y la vista previa van arriba, en la cabecera: en el cuerpo no
    // se ven, y así escribirlos no vuelve a dibujar el correo.
    const previewHtml = useMemo(
        () =>
            renderEmailHtml(design, {
                resolve: (t) => t,
                preview: true,
                tagLabel,
                selectedId: selected,
                fieldLabel,
                signatureHtml: props.signatureHtml,
                appendSignature: Boolean(props.signatureHtml),
            }),
        [design, selected, fieldLabel, tagLabel, props.signatureHtml],
    );

    // --- Datos reales y prueba --------------------------------------------------
    // El servidor arma el correo con el MISMO compositor del envío.
    const testConfig = useMemo(
        () => ({ ...actionConfig, body_mode: 'design', is_html: false, design, subject, preheader }),
        [actionConfig, design, subject, preheader],
    );
    const [real, setReal] = useState<EmailTestResult | null>(null);
    const [realLoading, setRealLoading] = useState(false);
    useEffect(() => {
        if (dataMode !== 'real') return;
        let alive = true;
        setRealLoading(true);
        const timer = window.setTimeout(() => {
            api.post<EmailTestResult>(`/lists/${listId ?? 0}/automations/test-email`, { config: testConfig, send: false })
                .then((res) => alive && setReal(res.data))
                .catch((err: unknown) => alive && setReal(errorResult(err)))
                .finally(() => alive && setRealLoading(false));
        }, 350);
        return () => {
            alive = false;
            window.clearTimeout(timer);
        };
    }, [dataMode, testConfig, listId]);

    const [sending, setSending] = useState(false);
    const sendTest = (): void => {
        setSending(true);
        api.post<EmailTestResult>(`/lists/${listId ?? 0}/automations/test-email`, { config: testConfig, send: true })
            .then((res) => res.data, errorResult)
            .then((r) => {
                if (r.error || !r.sent_to) toast.error(__('No se pudo enviar la prueba'), r.error ?? undefined);
                else toast.success(sprintf(__('Prueba enviada a %s'), r.sent_to), r.signature_note ?? undefined);
            })
            .finally(() => setSending(false));
    };

    const selectedBlock = findBlock(design, selected);
    const selectedLoc = selected ? locate(design, selected) : null;
    const siblings = selectedLoc ? siblingCount(design, selectedLoc.parentId, selectedLoc.columnIndex) : 0;
    const canUp = (selectedLoc?.index ?? 0) > 0;
    const canDown = (selectedLoc?.index ?? 0) < siblings - 1;
    const blockCount = design.blocks.reduce((n, b) => n + 1 + (b.type === 'columns' ? b.columns.reduce((m, c) => m + c.blocks.length, 0) : 0), 0);

    // --- Arrastrar y soltar ---------------------------------------------------
    const dragRef = useRef<DragSource | null>(null);
    const startDrag = useCallback((src: DragSource) => {
        dragRef.current = src;
        setDragging(src);
    }, []);
    const endDrag = useCallback(() => {
        dragRef.current = null;
        setDragging(null);
    }, []);
    const dropAt = useEventCallback((target: DropTarget) => {
        const src = dragRef.current;
        if (!src) return;
        if (src.kind === 'new') addBlock(src.type, target);
        else if (src.kind === 'section') addSection(src.key, target);
        else {
            commit((d) => moveTo(d, src.id, target));
            setSelected(src.id);
        }
        endDrag();
    });
    const dnd = useMemo<PreviewDnd>(
        () => ({
            current: () => dragRef.current,
            start: startDrag,
            end: endDrag,
            resolve: (x, y, g) => (dragRef.current ? resolveDrop(designRef.current, dragRef.current, x, y, g) : null),
            drop: dropAt,
        }),
        [startDrag, endDrag, dropAt],
    );
    // Un arrastre que termina afuera de todo (o se cancela con Escape) no
    // deja el estado colgado.
    useEffect(() => {
        if (!dragging) return;
        const clear = (): void => endDrag();
        window.addEventListener('dragend', clear);
        window.addEventListener('drop', clear);
        return () => {
            window.removeEventListener('dragend', clear);
            window.removeEventListener('drop', clear);
        };
    }, [dragging, endDrag]);

    const onSelect = (id: string | null): void => {
        setEditing(null);
        setSelected(id === '__signature' ? null : id);
        if (id === '__signature') toast.info(__('Es tu firma'), __('Se agrega sola al final. Se cambia o se apaga en «Firma», en el paso.'));
    };

    const close = (): void => {
        if (!dirty) {
            props.onOpenChange(false);
            return;
        }
        void confirm({
            title: __('¿Descartar los cambios del correo?'),
            description: __('Lo que cambiaste en el diseño, el asunto o la vista previa no se va a aplicar.'),
            confirmLabel: __('Descartar'),
            destructive: true,
        }).then((ok) => ok && props.onOpenChange(false));
    };

    const apply = (): void => {
        props.onApply(design, { subject, preheader });
        props.onOpenChange(false);
        toast.success(__('Diseño aplicado'), __('Acuérdate de guardar la automatización.'));
    };

    if (showTemplates) {
        return (
            <EmailTemplatesGallery
                accent={props.brandAccent}
                company={company}
                fields={fields}
                label={tagLabel}
                signatureHtml={props.signatureHtml}
                replaces={design.blocks.length > 0}
                onClose={() => setShowTemplates(false)}
                onPick={(next) => {
                    commit(() => next);
                    setSelected(null);
                    setShowTemplates(false);
                    if (design.blocks.length > 0) toast.info(__('Plantilla aplicada'), __('Puedes volver atrás con Deshacer.'));
                }}
            />
        );
    }

    // --- Paneles -----------------------------------------------------------------
    const drag = narrow ? null : { onStart: startDrag, onEnd: endDrag };
    const addPanel = (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-4">
            <p className="imcrm-m-0 imcrm-text-xs imcrm-leading-[17px] imcrm-text-muted-foreground">
                {narrow
                    ? selected
                        ? __('Se agrega debajo del bloque elegido.')
                        : __('Se agrega al final del correo.')
                    : __('Arrástralo al correo, o haz clic para agregarlo debajo del bloque elegido.')}
            </p>
            <BlockTiles onAdd={(t) => addBlock(t)} drag={drag} />
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-border-t imcrm-border-border imcrm-pt-4">
                <div>
                    <h2 className="imcrm-m-0 imcrm-text-[13px] imcrm-font-semibold imcrm-text-foreground">{__('Secciones listas')}</h2>
                    <p className="imcrm-m-0 imcrm-text-xs imcrm-leading-[17px] imcrm-text-muted-foreground">{__('Varios bloques ya armados, con tus campos.')}</p>
                </div>
                <SectionTiles ctx={sectionCtx} onAdd={(k) => addSection(k)} drag={drag} />
            </div>
        </div>
    );
    const outline = (
        <EmailOutline
            design={design}
            selected={selected}
            onSelect={onSelect}
            draggable={!narrow}
            dragging={dragging}
            onDragStart={startDrag}
            onDragEnd={endDrag}
            onDrop={dropAt}
            onAdd={() => (narrow ? setPanel('add') : setLeftTab('blocks'))}
            label={tagLabel}
        />
    );
    const settings = selectedBlock ? (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <button
                type="button"
                onClick={() => setSelected(null)}
                data-testid="email-back-to-style"
                className="-imcrm-ml-1.5 imcrm-inline-flex imcrm-h-7 imcrm-items-center imcrm-gap-1 imcrm-self-start imcrm-rounded-md imcrm-px-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
            >
                <ArrowLeft className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                {__('Estilo general')}
            </button>
            <EmailBlockInspector
                key={selectedBlock.id}
                block={selectedBlock}
                inColumn={selectedLoc?.parentId !== null && selectedLoc?.parentId !== undefined}
                parent={
                    selectedLoc?.parentId
                        ? {
                              label: `${__('Columnas')} · ${__('columna')} ${(selectedLoc.columnIndex ?? 0) + 1}`,
                              onSelect: () => onSelect(selectedLoc.parentId),
                          }
                        : null
                }
                tab={inspTab}
                onTab={setInspTab}
                canMoveUp={canUp}
                canMoveDown={canDown}
                design={design}
                fields={fields}
                signatureHint={props.signatureHint}
                onPatch={(patch) => commit((d) => updateBlock(d, selectedBlock.id, patch), `${selectedBlock.id}:${Object.keys(patch).join(',')}`)}
                onMove={(delta) => blockAction(delta === -1 ? 'up' : 'down', selectedBlock.id)}
                onDuplicate={() => blockAction('duplicate', selectedBlock.id)}
                onRemove={() => blockAction('remove', selectedBlock.id)}
                onSelect={onSelect}
                onAppendToColumn={(ci, block) => {
                    commit((d) => appendToColumn(d, selectedBlock.id, ci, block));
                    setSelected(block.id);
                }}
                onSetColumns={(n) => commit((d) => setColumnCount(d, selectedBlock.id, n))}
            />
        </div>
    ) : (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <h2 className="imcrm-m-0 imcrm-text-sm imcrm-font-semibold imcrm-text-foreground">{__('Estilo general')}</h2>
            <EmailThemePanel
                design={design}
                onChange={(theme, key) => commit((d) => ({ ...d, theme: { ...d.theme, ...theme } }), `theme:${key}`)}
                previewingDark={scheme === 'dark'}
                onPreviewDark={(on) => setScheme(on ? 'dark' : 'light')}
            />
            {!narrow && (
                <p className="imcrm-m-0 imcrm-border-t imcrm-border-border imcrm-pt-3 imcrm-text-xs imcrm-leading-5 imcrm-text-muted-foreground">
                    {__('Atajos con un bloque elegido:')} <Kbd>Enter</Kbd> {__('escribe')} · <Kbd>Supr</Kbd> {__('elimina')} · <Kbd>Ctrl</Kbd>+<Kbd>D</Kbd> {__('duplica')} · <Kbd>Alt</Kbd>+<Kbd>↑↓</Kbd>{' '}
                    {__('mueve')} · <Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd> {__('deshace')}
                </p>
            )}
        </div>
    );

    // --- El correo ----------------------------------------------------------------
    const banner = dataMode === 'real' && (
        <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-border-b imcrm-border-border imcrm-bg-amber-50 imcrm-px-3 imcrm-py-1.5 imcrm-text-xs imcrm-text-amber-900 dark:imcrm-bg-amber-950/40 dark:imcrm-text-amber-200">
            {realLoading && <Loader2 className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-animate-spin" aria-hidden />}
            {real?.error
                ? real.error
                : !real
                  ? __('Armando el correo…')
                  : real.sample_record_id
                    ? `${__('Con los datos del registro')} #${real.sample_record_id}. ${real.signature_note ?? ''} ${__('Para seguir editando, vuelve a «Variables».')}`
                    : __('La lista no tiene registros: las variables quedan vacías.')}
        </div>
    );
    const darkBanner = scheme === 'dark' && (
        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1 imcrm-border-b imcrm-border-border imcrm-bg-card imcrm-px-3 imcrm-py-1.5 imcrm-text-xs imcrm-text-muted-foreground" data-testid="email-dark-note">
            <Moon className="imcrm-h-3 imcrm-w-3" aria-hidden />
            {design.theme.dark?.enabled
                ? __('Con tus colores para modo oscuro (Apple Mail, Outlook de Mac, iOS y web). Gmail aplica su propio modo oscuro.')
                : __('Simulación: así oscurecen el correo Gmail y Outlook por su cuenta. Para elegir tú los colores, activa «Modo oscuro» en Estilo general.')}
            {!design.theme.dark?.enabled && (
                <button
                    type="button"
                    className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
                    onClick={() => {
                        setSelected(null);
                        setPanel('settings');
                    }}
                >
                    {__('Elegir colores')}
                </button>
            )}
            <button type="button" className="imcrm-ml-auto imcrm-font-medium imcrm-text-primary hover:imcrm-underline" onClick={() => setScheme('light')} data-testid="email-dark-exit">
                {__('Volver a la vista normal')}
            </button>
        </div>
    );
    const writing = editing && host ? findBlock(design, editing.id) : null;
    const inline = writing && host && (
        <EmailInlineEditor
            key={writing.id}
            host={host}
            area={area}
            docked={narrow}
            block={writing}
            design={design}
            at={editing?.at ?? null}
            fields={fields}
            label={tagLabel}
            onPatch={(patch) => commit((d) => updateBlock(d, writing.id, patch), `${writing.id}:${Object.keys(patch).join(',')}`)}
            onDone={stopWriting}
        />
    );
    const cfgText = (k: string): string => (typeof actionConfig[k] === 'string' ? (actionConfig[k] as string).trim() : '');
    const empty = design.blocks.length === 0 && !dragging && dataMode === 'tags';
    const phone = device === 'mobile' && !narrow;

    const canvas = (
        <div className="imcrm-flex imcrm-h-full imcrm-min-h-0 imcrm-flex-col imcrm-bg-canvas">
            {banner}
            {darkBanner}
            {narrow && inline}
            <div
                ref={setArea}
                className={cn(
                    'imcrm-relative imcrm-flex imcrm-min-h-0 imcrm-flex-1 imcrm-justify-center imcrm-overflow-hidden',
                    !narrow && 'imcrm-px-8 imcrm-pb-0 imcrm-pt-6 imcrm-bg-[radial-gradient(hsl(var(--imcrm-border))_1.1px,transparent_1.2px)] imcrm-bg-[length:22px_22px]',
                )}
            >
                <div
                    className={cn(
                        'imcrm-flex imcrm-h-full imcrm-w-full imcrm-flex-col imcrm-overflow-hidden imcrm-bg-card',
                        !narrow && !phone && 'imcrm-max-w-[900px] imcrm-rounded-t-2xl imcrm-shadow-imcrm-lg imcrm-ring-1 imcrm-ring-border',
                        phone && 'imcrm-mb-6 imcrm-h-[calc(100%-24px)] imcrm-max-h-[860px] imcrm-shrink-0 imcrm-rounded-[34px] imcrm-border-[6px] imcrm-border-neutral-800 imcrm-shadow-imcrm-lg',
                    )}
                    // 375px de pantalla real (el ancho de un iPhone) + el marco.
                    style={phone ? { width: 375 + 12 } : undefined}
                    data-device={device}
                >
                    {!(narrow && (panel || editing)) && (
                        <EmailInbox
                            senderName={cfgText('from_name') || company || __('Tu empresa')}
                            senderEmail={cfgText('from_email')}
                            accent={design.theme.accent}
                            header={{ subject, preheader }}
                            fields={fields}
                            onChange={setHeader}
                            real={dataMode === 'real' ? { subject: real?.subject ?? '' } : null}
                        />
                    )}
                    <div className="imcrm-relative imcrm-min-h-0 imcrm-flex-1">
                        <EmailPreviewFrame
                            title={__('Vista previa del correo')}
                            html={dataMode === 'real' ? (real?.html ?? '') : previewHtml}
                            onSelect={onSelect}
                            interactive={dataMode === 'tags'}
                            dark={scheme === 'dark'}
                            dnd={narrow ? undefined : dnd}
                            toolbar={
                                selectedBlock && dataMode === 'tags'
                                    ? { label: __(EMAIL_BLOCK_LABELS[selectedBlock.type]), canUp, canDown, canEdit: inlineKind(selectedBlock) !== null }
                                    : null
                            }
                            onAction={(a) => blockAction(a)}
                            onKeyDown={onKey}
                            insert={insert}
                            editing={editing}
                            onEditRequest={startWriting}
                            onEditHost={onEditHost}
                        />
                        {empty && (
                            <div className="imcrm-absolute imcrm-inset-0 imcrm-flex imcrm-flex-col imcrm-items-center imcrm-justify-center imcrm-gap-4 imcrm-bg-card imcrm-p-6 imcrm-text-center" data-testid="email-empty">
                                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                    <p className="imcrm-m-0 imcrm-text-base imcrm-font-semibold">{__('Tu correo está en blanco')}</p>
                                    <p className="imcrm-m-0 imcrm-text-sm imcrm-text-muted-foreground">{__('Empieza con una plantilla o agrega el primer bloque.')}</p>
                                </div>
                                <div className="imcrm-flex imcrm-flex-wrap imcrm-justify-center imcrm-gap-2">
                                    <Button className="imcrm-gap-1.5" onClick={() => setShowTemplates(true)}>
                                        <LayoutTemplate className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                        {__('Elegir una plantilla')}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className="imcrm-gap-1.5"
                                        onClick={(e) => openMenu({ parentId: null, columnIndex: null, index: 0 }, e.currentTarget.getBoundingClientRect())}
                                    >
                                        <Plus className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                        {__('Agregar un bloque')}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                {!narrow && inline}
            </div>
            <Popover open={menu !== null} onOpenChange={(o) => !o && setMenu(null)}>
                <PopoverAnchor virtualRef={menuAnchor} />
                <PopoverContent align="center" className="imcrm-max-h-[min(440px,var(--radix-popover-content-available-height))] imcrm-w-[324px] imcrm-rounded-xl" aria-label={__('Agregar aquí')} data-testid="email-insert-menu">
                    {menu && (
                        <InsertMenu
                            ctx={sectionCtx}
                            inColumn={menu.parentId !== null}
                            onBlock={(t) => {
                                addBlock(t, menu);
                                setMenu(null);
                            }}
                            onSection={(k) => {
                                addSection(k, menu);
                                setMenu(null);
                            }}
                        />
                    )}
                </PopoverContent>
            </Popover>
        </div>
    );

    // --- Cabecera -------------------------------------------------------------------
    const history = (
        <div className="imcrm-flex imcrm-items-center">
            <IconToggle label={__('Deshacer (Ctrl+Z)')} onClick={undo} disabled={hist.past.length === 0} icon={Undo2} />
            <IconToggle label={__('Rehacer (Ctrl+Shift+Z)')} onClick={redo} disabled={hist.future.length === 0} icon={Redo2} />
        </div>
    );
    const done = (
        <Button size="sm" onClick={apply} data-testid="email-designer-apply">
            {__('Listo')}
        </Button>
    );

    if (narrow) {
        const nav: Array<{ key: Panel; label: string; icon: typeof Plus; testId: string }> = [
            { key: 'add', label: __('Agregar'), icon: Plus, testId: 'email-left-blocks' },
            { key: 'outline', label: __('Estructura'), icon: ListTree, testId: 'email-left-outline' },
            { key: 'settings', label: selectedBlock ? __(EMAIL_BLOCK_LABELS[selectedBlock.type]) : __('Estilo general'), icon: SlidersHorizontal, testId: 'email-mobile-settings' },
        ];
        return (
            <>
                <header className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1 imcrm-border-b imcrm-border-border imcrm-px-2 imcrm-py-1.5">
                    <button type="button" onClick={close} aria-label={__('Cerrar')} data-testid="email-designer-cancel" className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md hover:imcrm-bg-accent">
                        <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    </button>
                    <Dialog.Title className="imcrm-m-0 imcrm-mr-auto imcrm-min-w-0 imcrm-truncate imcrm-text-sm imcrm-font-semibold">{__('Diseñar correo')}</Dialog.Title>
                    {history}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button type="button" aria-label={__('Más opciones')} className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md hover:imcrm-bg-accent">
                                <MoreHorizontal className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem className="imcrm-gap-2" onSelect={() => setShowTemplates(true)}>
                                <LayoutTemplate className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                {__('Plantillas')}
                            </DropdownMenuItem>
                            <DropdownMenuItem className="imcrm-gap-2" onSelect={() => setDataMode(dataMode === 'real' ? 'tags' : 'real')}>
                                {dataMode === 'real' ? <Braces className="imcrm-h-4 imcrm-w-4" aria-hidden /> : <Database className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                                {dataMode === 'real' ? __('Ver las variables') : __('Ver con datos de un registro')}
                            </DropdownMenuItem>
                            <DropdownMenuItem className="imcrm-gap-2" disabled={sending || design.blocks.length === 0} onSelect={sendTest}>
                                <Send className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                {__('Enviarme una prueba')}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {done}
                </header>
                <main className="imcrm-min-h-0 imcrm-flex-1">{canvas}</main>
                {panel && (
                    <section
                        aria-label={nav.find((n) => n.key === panel)?.label}
                        className="imcrm-h-[52%] imcrm-shrink-0 imcrm-overflow-y-auto imcrm-overscroll-contain imcrm-border-t imcrm-border-border imcrm-bg-background imcrm-p-3"
                        data-testid="email-mobile-panel"
                    >
                        {panel === 'add' ? addPanel : panel === 'outline' ? outline : settings}
                    </section>
                )}
                <nav aria-label={__('Herramientas del correo')} className="imcrm-grid imcrm-shrink-0 imcrm-grid-cols-3 imcrm-border-t imcrm-border-border imcrm-bg-card imcrm-pb-[env(safe-area-inset-bottom)]">
                    {nav.map(({ key, label, icon: Icon, testId }) => (
                        <button
                            key={key}
                            type="button"
                            aria-expanded={panel === key}
                            data-testid={testId}
                            onClick={() => setPanel((p) => (p === key ? null : key))}
                            className={cn(
                                'imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-items-center imcrm-gap-0.5 imcrm-px-1 imcrm-py-1.5 imcrm-text-[11px] imcrm-font-medium',
                                panel === key ? 'imcrm-text-primary' : 'imcrm-text-muted-foreground',
                            )}
                        >
                            <Icon className="imcrm-h-5 imcrm-w-5" aria-hidden />
                            <span className="imcrm-max-w-full imcrm-truncate">{label}</span>
                        </button>
                    ))}
                </nav>
            </>
        );
    }

    return (
        <>
            <header className="imcrm-grid imcrm-shrink-0 imcrm-grid-cols-[1fr_auto_1fr] imcrm-items-center imcrm-gap-3 imcrm-border-b imcrm-border-border imcrm-px-4 imcrm-py-2">
                <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-3">
                    <Dialog.Title className="imcrm-m-0 imcrm-truncate imcrm-text-sm imcrm-font-semibold">{__('Diseñar correo')}</Dialog.Title>
                    <Button variant="outline" size="sm" className="imcrm-shrink-0 imcrm-gap-1.5" aria-label={__('Plantillas')} onClick={() => setShowTemplates(true)}>
                        <LayoutTemplate className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                        {__('Plantillas')}
                    </Button>
                    {history}
                </div>
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Segmented label={__('Dispositivo')}>
                        <IconToggle label={__('Escritorio')} active={device === 'desktop'} onClick={() => setDevice('desktop')} icon={Monitor} />
                        <IconToggle label={__('Celular')} active={device === 'mobile'} onClick={() => setDevice('mobile')} icon={Smartphone} />
                    </Segmented>
                    <Segmented label={__('Datos de la vista previa')}>
                        <IconToggle label={__('Ver las variables')} text={__('Variables')} active={dataMode === 'tags'} onClick={() => setDataMode('tags')} icon={Braces} />
                        <IconToggle label={__('Ver con datos de un registro')} text={__('Con datos')} active={dataMode === 'real'} onClick={() => setDataMode('real')} icon={Database} />
                    </Segmented>
                </div>
                <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-justify-end imcrm-gap-1.5">
                    {/* El modo claro/oscuro de la APP (la barra superior queda tapada por el editor). */}
                    <ThemeToggle compact />
                    <Button
                        variant="ghost"
                        size="sm"
                        className="imcrm-shrink-0 imcrm-gap-1.5"
                        disabled={sending || design.blocks.length === 0}
                        onClick={sendTest}
                        aria-label={__('Enviarme una prueba')}
                        title={__('Enviarme una prueba')}
                        data-testid="email-designer-test"
                    >
                        {sending ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden /> : <Send className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />}
                        <span className="imcrm-hidden xl:imcrm-inline">{__('Enviarme una prueba')}</span>
                    </Button>
                    <Button variant="outline" size="sm" onClick={close} data-testid="email-designer-cancel">
                        {__('Cancelar')}
                    </Button>
                    {done}
                </div>
            </header>
            <div className="imcrm-grid imcrm-min-h-0 imcrm-flex-1 imcrm-grid-cols-[272px_minmax(0,1fr)_340px]">
                <aside aria-label={__('Agregar y estructura')} className="imcrm-flex imcrm-min-h-0 imcrm-flex-col imcrm-border-r imcrm-border-border">
                    <div className="imcrm-p-3 imcrm-pb-0">
                        <div className="imcrm-flex imcrm-gap-0.5 imcrm-rounded-lg imcrm-bg-muted imcrm-p-0.5">
                            <TabBtn active={leftTab === 'blocks'} onClick={() => setLeftTab('blocks')} testId="email-left-blocks">
                                {__('Agregar')}
                            </TabBtn>
                            <TabBtn active={leftTab === 'outline'} onClick={() => setLeftTab('outline')} testId="email-left-outline">
                                {__('Estructura')}
                                {blockCount > 0 && <span className="imcrm-tabular-nums imcrm-text-muted-foreground">{blockCount}</span>}
                            </TabBtn>
                        </div>
                    </div>
                    <div className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-y-auto imcrm-p-3">{leftTab === 'blocks' ? addPanel : outline}</div>
                </aside>
                <main className="imcrm-min-h-0 imcrm-min-w-0">{canvas}</main>
                <aside aria-label={selectedBlock ? __('Ajustes del bloque') : __('Estilo general')} className="imcrm-min-h-0 imcrm-overflow-y-auto imcrm-border-l imcrm-border-border imcrm-p-4">
                    {settings}
                </aside>
            </div>
        </>
    );
}

function siblingCount(design: EmailDesign, parentId: string | null, columnIndex: number | null): number {
    if (parentId === null) return design.blocks.length;
    const cols = design.blocks.find((b): b is Extract<EmailBlock, { type: 'columns' }> => b.id === parentId && b.type === 'columns');
    return cols?.columns[columnIndex ?? 0]?.blocks.length ?? 0;
}
