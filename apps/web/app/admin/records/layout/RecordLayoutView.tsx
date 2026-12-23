import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';

import { COMMENT_PARAM } from '@/admin/comments/commentFocus';
import { ArrowLeft, Loader2, Paintbrush, Trash2 } from 'lucide-react';
import { PRESENCE_DESCRIPTION, readRecordStyle, readUnplacedFieldsOpen, unplacedLayoutFields, type AutoLayoutFlavor, type LayoutSection, type RecordLayoutV3, type RecordStyle } from '@imagina-base/shared';

import { useContainerWidth } from '@/admin/dashboards/widgets/useContainerWidth';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import { WidgetDataOverrideContext } from '@/hooks/useDashboards';
import { useBeforeUnloadGuard, useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { recordTitleFor } from '@/hooks/useTrash';
import { __, sprintf } from '@/lib/i18n';
import { CAP, useCanAny } from '@/lib/permissions';
import { useGuestAccess } from '@/hooks/useGuests';
import { useIsGuest } from '@/lib/guest';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { ListSummary } from '@/types/list';
import type { RecordEntity } from '@/types/record';

import { RecordDataConsentLine } from '@/cloud/components/RecordDataConsentLine';

import { RecordSubtasks } from '../RecordSubtasks';
import { RecordApprovals } from '@/admin/approvals/RecordApprovals';
import { RecordBookingPanel } from '@/admin/booking/RecordBookingPanel';
import { RecordShopOrderPanel } from '@/admin/shop/RecordShopOrderPanel';
import { RecordAgentProposals } from '@/admin/agents/AgentProposals';
import { RecordAgentRuns, RecordAiSummaryCard } from '@/admin/records/ai/RecordAi';
import { useDescriptionDraft } from '../description/descriptionDraft';
import { RecordDuplicateBanner } from '../duplicates/DuplicateHints';
import { PendingUploadsProvider, usePendingUploads } from '../pendingUploads';
import { usePendingPresence } from '../presence/RecordPresence';
import type { SaveState } from '../saveQueue';
import { lockedReasonsFor, recordGoneInSource, useStoreRules } from '../storeRules';
import { LayoutBlockView } from './LayoutBlocks';
import { LayoutContext, useConditionHiddenIds, useLayoutCtx, useLayoutFeatures, type LayoutCtx } from './LayoutContext';
import { designRecordHref, layoutHasConversation, readUnplacedOpenPref, writeUnplacedOpenPref } from './recordModalMode';
import { LayoutHeader } from './LayoutHeader';
import { layoutRootProps, resolveTheme, tint, useLayoutFonts } from './layoutTheme';
import { SaveStatus } from './SaveStatus';
import { planSection } from './sectionPlan';
import { useLayoutData } from './useLayoutData';
import { useRecordAutosave } from './useRecordAutosave';
import { useRecordLayout, type LayoutOrigin } from './useRecordLayout';
import { managedLockedReasons, useManagedFields } from '@/admin/records/managedFields';
import { readonlyLockedReasons, useReadonlyFieldIdsOf } from '@/admin/records/fieldAccess';
import { useRecordReach } from '@/admin/records/listAccess';
import { RecordPaymentsPanel, RecordSignaturesPanel, RecordSubscriptionPanel } from '../recordPanelsLazy';

/** v0.1.525 — El autoguardado de la ficha, para quien la abre. */
export interface RecordSaveControl {
    /** Antes de salir: manda lo pendiente y, si algo no se pudo guardar, pregunta. `false` = se queda. */
    leave: () => Promise<boolean>;
    retry: () => void;
    /** El registro se borró: ya no hay nada que guardar. */
    discard: () => void;
}

/** Cuánto se espera a que termine de guardar antes de preguntar si salir igual. */
const LEAVE_WAIT_MS = 8000;

interface Props {
    list: ListSummary;
    record: RecordEntity;
    fields: FieldEntity[];
    currentUserId: number;
    isAdmin: boolean;
    onDelete: () => void;
    deleting: boolean;
    /**
     * Acciones del registro en la barra de la ficha (seguir, recordarme,
     * generar PDF). Antes vivían sueltas en una fila aparte y el PDF ni
     * siquiera aparecía en la ficha diseñada.
     */
    actions?: ReactNode;
    /**
     * v0.1.470 — dentro de la ventana flotante: sin la barra propia (la
     * ventana pone las acciones, el «Guardando…» y «Diseñar esta ficha» en la
     * suya).
     */
    embedded?: boolean;
    /** Avisa cómo va el autoguardado (la barra de la ventana lo dice). */
    onSaveStateChange?: (state: SaveState) => void;
    /** Lo que la ventana (o la página) hace con el autoguardado de la ficha. */
    saveRef?: MutableRefObject<RecordSaveControl | null>;
    /** Le dice a la ventana si el diseño ya trae la conversación (sin panel al costado). */
    onConversationInLayout?: (has: boolean) => void;
    /** «Probar»: la ficha con esta plantilla integrada, SIN guardarla. */
    previewTemplate?: AutoLayoutFlavor;
    /** Abrir otro registro (un duplicado, una subtarea) en la misma ventana. */
    onOpenRecord?: (id: number) => void;
}

/**
 * v0.1.230 — La ficha del registro diseñada (plantillas v3). Reemplaza al
 * layout CRM por grid: cabecera con portada y etapas, pestañas, secciones
 * con columnas y bloques que muestran cada campo con la forma que le
 * corresponde, gráficos y tablas de los registros vinculados. Se guarda
 * sola, campo por campo.
 */
export function RecordLayoutView({
    list,
    record,
    fields,
    currentUserId,
    isAdmin,
    onDelete,
    deleting,
    actions,
    embedded = false,
    onSaveStateChange,
    saveRef,
    onConversationInLayout,
    previewTemplate,
    onOpenRecord,
}: Props): JSX.Element {
    const { layout, origin } = useRecordLayout(list, fields, previewTemplate);
    const canEditByCaps = useCanAny(CAP.EDIT_RECORDS, CAP.EDIT_OWN_RECORDS);
    // C3 — un invitado edita sólo con «Puede editar» y nunca borra.
    const guest = useGuestAccess(list.id, record.id);
    // v0.1.525 — y sólo lo que su acceso a la lista le deja con ESTE registro.
    const reach = useRecordReach(record);
    const canEdit = canEditByCaps && reach.edit && (!guest.isGuest || guest.record === 'edit');
    const canDelete = useCanAny(CAP.DELETE_RECORDS, CAP.DELETE_OWN_RECORDS) && reach.delete && !guest.isGuest;
    const canDesign = useCanAny(CAP.MANAGE_LISTS);
    const storeRules = useStoreRules();
    const recordTitle = recordTitleFor(fields, record.fields) ?? sprintf(__('Registro #%d'), record.id);
    const save = useRecordAutosave(list.id, record, recordTitle, fields);
    const description = useDescriptionDraft(list.slug, record.id, { auto: true, title: recordTitle });
    // ADR-S128 — lo que todavía no terminó de guardarse cuenta como «editando».
    usePendingPresence(description.dirty ? [PRESENCE_DESCRIPTION] : []);
    const uploads = usePendingUploads();
    const confirm = useConfirm();
    const toast = useToast();
    const { query, override } = useLayoutData(list.id, list.slug, record.id, layout);
    const managedLocks = useManagedFields();
    // v0.1.457 (C4) — lo que quien mira ve pero no puede cambiar.
    const readonlyIds = useReadonlyFieldIdsOf(list);
    const lockedReasons = useMemo(
        () => ({
            ...lockedReasonsFor(storeRules, fields, save.values),
            ...readonlyLockedReasons(readonlyIds, fields),
            ...managedLockedReasons(managedLocks, fields),
        }),
        [storeRules, fields, save.values, managedLocks, readonlyIds],
    );
    const fieldsById = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);
    // v0.1.517 (ADR-S122) — el estilo es de la lista, no del diseño.
    const theme = resolveTheme(layout?.theme, readRecordStyle(list.settings as Record<string, unknown> | undefined));
    useLayoutFonts(theme.style);

    // v0.1.525 — Los campos y la descripción se guardan por separado, pero la
    // persona ve UN estado; y nada se cierra con algo sin guardar sin preguntar.
    const states = [save.state, description.state];
    const saveState: SaveState = states.includes('unsaved') ? 'unsaved' : states.includes('saving') ? 'saving' : 'saved';
    const uploading = uploads.count > 0;
    const leaveText = uploading
        ? __('Un archivo todavía se está subiendo. Si sales ahora, no queda en el registro.')
        : __('Hay cambios de este registro que no se pudieron guardar. Si sales ahora, se pierden.');
    const { discard: discardFields, flush: flushFields, retry: retryFields } = save;
    const { discard: discardDescription, flush: flushDescription, retry: retryDescription } = description;
    const { cancelAll: cancelUploads } = uploads;
    const inConflict = description.conflict !== null;
    const discardAll = useCallback((): void => {
        discardFields();
        discardDescription();
        cancelUploads();
    }, [discardFields, discardDescription, cancelUploads]);
    const retryAll = useCallback((): void => {
        void retryFields();
        if (!inConflict) {
            void retryDescription();
            return;
        }
        // Reintentar volvería a chocar: lo que falta es elegir con cuál quedarse.
        const notice = document.querySelector<HTMLElement>('[data-testid="imcrm-description-conflict"]');
        if (notice) {
            notice.scrollIntoView({ block: 'center' });
            notice.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
        } else {
            toast.warning(__('Revisa la descripción'), __('Otra persona la cambió mientras escribías: ábrela y elige con cuál te quedas.'));
        }
    }, [retryFields, retryDescription, inConflict, toast]);
    const leave = async (): Promise<boolean> => {
        const saved = await Promise.race([
            Promise.all([flushFields(), flushDescription()]).then((r) => r.every(Boolean)),
            new Promise<boolean>((r) => window.setTimeout(() => r(false), LEAVE_WAIT_MS)),
        ]);
        if (saved && !uploading) return true;
        const ok = await confirm({
            title: uploading ? __('¿Salir sin esperar el archivo?') : __('¿Salir sin guardar?'),
            description: leaveText,
            confirmLabel: uploading ? __('Salir igual') : __('Salir sin guardar'),
            cancelLabel: __('Seguir aquí'),
            destructive: true,
        });
        // flushSync: la guardia se apaga ANTES de que el cierre mueva el historial.
        if (ok) flushSync(discardAll);
        return ok;
    };
    useUnsavedChangesGuard(saveState === 'unsaved' || uploading, leaveText, discardAll);
    // Lo que se está guardando se manda solo aunque se salga de la ficha; lo
    // único que lo corta es cerrar la pestaña.
    useBeforeUnloadGuard(saveState !== 'saved');

    // v0.1.470 — lo que la ventana flotante necesita saber de la ficha.
    useEffect(() => {
        onSaveStateChange?.(saveState);
    }, [saveState, onSaveStateChange]);
    useEffect(() => {
        if (!saveRef) return;
        const control: RecordSaveControl = { leave, retry: retryAll, discard: () => flushSync(discardAll) };
        saveRef.current = control;
        return () => {
            if (saveRef.current === control) saveRef.current = null;
        };
    });
    const hasConversation = layout === null ? null : layoutHasConversation(layout);
    useEffect(() => {
        if (hasConversation !== null) onConversationInLayout?.(hasConversation);
    }, [hasConversation, onConversationInLayout]);

    const ctx: LayoutCtx = {
        list,
        record,
        fields,
        fieldsById,
        values: save.values,
        setValue: save.setValue,
        errors: save.errors,
        lockedReasons,
        canEdit,
        theme,
        currentUserId,
        isAdmin,
        data: query.data,
        dataLoading: query.isLoading,
        description,
    };

    return (
        <LayoutContext.Provider value={ctx}>
            <PendingUploadsProvider tracker={uploads.tracker}>
            <WidgetDataOverrideContext.Provider value={override}>
                <div className="imcrm-lay-root imcrm-flex imcrm-flex-col" {...layoutRootProps(theme)} data-testid="imcrm-record-layout">
                    {!embedded && (
                    <Toolbar
                        list={list}
                        recordId={record.id}
                        saveState={saveState}
                        onRetry={retryAll}
                        // v0.1.336 — en una lista de la tienda o del sitio, sólo lo que la fuente ya borró.
                        onDelete={(storeRules && !recordGoneInSource(storeRules, record)) || !canDelete ? null : onDelete}
                        deleteLabel={storeRules ? __('Quitar de la app') : __('Eliminar')}
                        deleting={deleting}
                        canDesign={canDesign}
                        origin={origin}
                        actions={actions}
                    />
                    )}
                    {layout === null ? (
                        <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-py-10 imcrm-text-sm imcrm-text-muted-foreground">
                            <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> {__('Preparando la ficha…')}
                        </div>
                    ) : (
                        <LayoutBody
                            layout={layout}
                            renderHeader={(header) => (
                                <>
                                    {header}
                                    <ImplicitApprovals layout={layout} onOpenRecord={onOpenRecord} />
                                </>
                            )}
                            footer={
                                guest.isGuest ? null : (
                                    <>
                                        {/* v0.1.470 — lo que el diseño no ubica, para que nunca falte un campo. */}
                                        {previewTemplate === undefined && <ImplicitUnplaced layout={layout} origin={origin} />}
                                        <ImplicitSubtasks layout={layout} onOpenRecord={onOpenRecord} />
                                        <ImplicitPayments layout={layout} />
                                        {/* Ley 1581 — autorización de tratamiento de datos (formulario/portal). */}
                                        <RecordDataConsentLine listId={list.id} recordId={record.id} />
                                    </>
                                )
                            }
                        />
                    )}
                </div>
            </WidgetDataOverrideContext.Provider>
            </PendingUploadsProvider>
        </LayoutContext.Provider>
    );
}

/**
 * v0.1.470 — Una ficha diseñada nunca esconde campos: los de la lista que
 * el diseño no ubica en ningún lado (un campo creado después de diseñarla,
 * por ejemplo) van al final de la primera pestaña, en «Otros campos (N)»,
 * editables con las mismas reglas que el resto. Sólo en un diseño propio
 * (las plantillas integradas ya ubican todos), nunca en el portal, y el
 * diseño puede apagarla o hacerla empezar abierta.
 */
function ImplicitUnplaced({ layout, origin }: { layout: RecordLayoutV3; origin: LayoutOrigin }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const [params] = useSearchParams();
    const conditionHidden = useConditionHiddenIds();
    const hiddenSlugs = ctx.list.my_access?.hidden_field_slugs;
    const unplaced = useMemo(
        () => unplacedLayoutFields(layout, ctx.fields, { hiddenSlugs }).filter((f) => !conditionHidden.has(f.id)),
        [layout, ctx.fields, hiddenSlugs, conditionHidden],
    );
    const startOpen = readUnplacedFieldsOpen(layout);
    const [open, setOpen] = useState(() => readUnplacedOpenPref(ctx.list.id, startOpen));
    const tab = params.get('tab');
    const first = layout.pages[0]!;
    const onFirst = tab === null || tab === first.id || !layout.pages.some((p) => p.id === tab);
    if (!onFirst || origin === 'auto' || ctx.preview === true || ctx.mode === 'portal' || unplaced.length === 0) return null;
    return (
        <div className="imcrm-mt-3" data-tour="record-unplaced-fields">
            <LayoutBlockView
                testId="imcrm-unplaced-fields"
                block={{
                    id: '__unplaced',
                    type: 'fields',
                    title: sprintf(
                        /* translators: %d: cantidad de campos */
                        __('Otros campos (%d)'),
                        unplaced.length,
                    ),
                    config: { field_ids: unplaced.map((f) => f.id), layout: 'grid', columns: 2, icon: 'database' },
                }}
                open={open}
                onOpenChange={(next) => {
                    setOpen(next);
                    writeUnplacedOpenPref(ctx.list.id, next);
                }}
            />
        </div>
    );
}

/**
 * Un diseño que no incluye el bloque «Subtareas» no esconde las que existen:
 * si el registro tiene subtareas (o es una), se muestran al final de la
 * primera pestaña. Quien quiera ubicarlas en otro lado agrega el bloque.
 */
function ImplicitSubtasks({ layout, onOpenRecord }: { layout: RecordLayoutV3; onOpenRecord?: (id: number) => void }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const [params] = useSearchParams();
    const tab = params.get('tab');
    const first = layout.pages[0]!;
    const onFirst = tab === null || tab === first.id || !layout.pages.some((p) => p.id === tab);
    const placed = layout.pages.some((p) => p.sections.some((s) => s.blocks.some((col) => col.some((b) => b.type === 'subtasks'))));
    const features = useLayoutFeatures();
    const r = ctx.record;
    const has = (r.subtask_count ?? 0) > 0 || (r.parent_id !== null && r.parent_id !== undefined);
    if (!onFirst || placed || !has) return null;
    return (
        <RecordSubtasks
            listId={ctx.list.id}
            listSlug={ctx.list.slug}
            record={r}
            fields={ctx.fields}
            onOpenRecord={onOpenRecord}
            allowCreate={features.subtasks}
        />
    );
}

/**
 * v0.1.365 — Un diseño sin el bloque «Cobros» no esconde los links de pago:
 * antes una automatización o un botón creaba el link y en una ficha diseñada
 * (o automática) no aparecía en ningún lado. Va al final de la primera
 * pestaña, en el modo de la ficha clásica: sin cobros ni conexión no dibuja
 * nada, y en una lista que no cobra queda una línea discreta.
 */
function ImplicitPayments({ layout }: { layout: RecordLayoutV3 }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const [params] = useSearchParams();
    const tab = params.get('tab');
    const first = layout.pages[0]!;
    const onFirst = tab === null || tab === first.id || !layout.pages.some((p) => p.id === tab);
    const placed = layout.pages.some((p) => p.sections.some((s) => s.blocks.some((col) => col.some((b) => b.type === 'payments'))));
    if (!onFirst || placed || ctx.preview === true || ctx.mode === 'portal') return null;
    return (
        <div className="imcrm-mt-3">
            <RecordPaymentsPanel listId={ctx.list.id} recordId={ctx.record.id} />
            <div className="imcrm-mt-3 empty:imcrm-hidden">
                <RecordSubscriptionPanel listId={ctx.list.id} recordId={ctx.record.id} />
            </div>
            {/* D6 — firma electrónica de documentos. */}
            <div className="imcrm-mt-3 imcrm-flex imcrm-flex-col empty:imcrm-hidden">
                <RecordSignaturesPanel listId={ctx.list.id} recordId={ctx.record.id} fields={ctx.fields} record={ctx.record} />
            </div>
        </div>
    );
}

/**
 * C5 — Un diseño sin el bloque «Aprobación» no esconde las aprobaciones: si la
 * lista tiene flujos o el registro solicitudes, la sección va debajo de la
 * cabecera (ahí aparece «Pendiente de tu aprobación»). Sin flujos ni
 * solicitudes no ocupa lugar. Quien quiera ubicarla en otro lado agrega el
 * bloque.
 */
function ImplicitApprovals({ layout, onOpenRecord }: { layout: RecordLayoutV3; onOpenRecord?: (id: number) => void }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const isGuest = useIsGuest();
    const navigate = useNavigate();
    const storeRules = useStoreRules();
    const features = useLayoutFeatures();
    const placed = layout.pages.some((p) => p.sections.some((s) => s.blocks.some((col) => col.some((b) => b.type === 'approval'))));
    // C3 — las aprobaciones son de la empresa: un invitado no las ve.
    if (isGuest) return null;
    // E6 — las propuestas de los agentes de IA van siempre debajo de la cabecera
    // (no tienen bloque propio: son algo que decidir, no parte del diseño).
    // v0.1.456 — «Resumir con IA» (si el diseño no lo ubicó en un bloque) y lo
    // que se le pidió a un agente desde la ficha.
    const aiPlaced = layout.pages.some((p) => p.sections.some((s) => s.blocks.some((col) => col.some((b) => b.type === 'ai_summary'))));
    const ai =
        ctx.preview === true || ctx.mode === 'portal' ? null : (
            <>
                {!aiPlaced && features.ai_summary && <RecordAiSummaryCard listId={ctx.list.id} recordId={ctx.record.id} className="imcrm-mb-3" />}
                <RecordAgentRuns listId={ctx.list.id} recordId={ctx.record.id} className="imcrm-mb-3" />
            </>
        );
    const proposals = ctx.preview === true ? null : (
        <>
            {ai}
            <RecordAgentProposals listId={ctx.list.id} recordId={ctx.record.id} className="imcrm-mb-3" />
        </>
    );
    // v0.1.353 — una cita por confirmar se decide arriba, como una aprobación.
    const booking =
        ctx.preview === true ? null : (
            <>
                {/* A14 — «Posible duplicado de X» (Fusionar / No es duplicado). */}
                {!storeRules && ctx.mode !== 'portal' && !ctx.record.parent_id && features.duplicates && (
                    <RecordDuplicateBanner
                        listId={ctx.list.id}
                        listSlug={ctx.list.slug}
                        recordId={ctx.record.id}
                        fields={ctx.fields}
                        onOpenRecord={onOpenRecord ?? ((id) => navigate(`/lists/${ctx.list.slug}/records/${id}`))}
                        className="imcrm-mb-3"
                    />
                )}
                <RecordBookingPanel listId={ctx.list.id} recordId={ctx.record.id} className="imcrm-mb-3" />
                <RecordShopOrderPanel listId={ctx.list.id} recordId={ctx.record.id} className="imcrm-mb-3" />
            </>
        );
    if (placed) {
        return (
            <>
                {proposals}
                {booking}
            </>
        );
    }
    return (
        <>
            {proposals}
            {booking}
            <RecordApprovals listId={ctx.list.id} recordId={ctx.record.id} />
        </>
    );
}

export interface LayoutBodyProps {
    layout: RecordLayoutV3;
    /** Pestaña controlada desde afuera (el editor); sin esto, `?tab=` de la URL. */
    pageId?: string;
    onPageChange?: (pageId: string) => void;
    /** El editor envuelve cabecera y secciones con sus controles. */
    renderHeader?: (header: ReactNode) => ReactNode;
    renderSection?: (section: LayoutSection, gap: number) => ReactNode;
    /** Algo al final de la página (el "+ Sección" del editor). */
    footer?: ReactNode;
}

/** Cabecera + pestañas + secciones de una plantilla (también la usa el editor). */
export function LayoutBody({ layout, pageId: controlled, onPageChange, renderHeader, renderSection, footer }: LayoutBodyProps): JSX.Element {
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const pageId = controlled ?? params.get('tab');
    const page = layout.pages.find((p) => p.id === pageId) ?? layout.pages[0]!;
    const { gap, style } = useLayoutCtx().theme;
    // v0.1.233 — un diseño puede no llevar cabecera (el portal anterior no la tenía).
    const header = (layout.header as { hidden?: unknown }).hidden === true ? null : <LayoutHeader header={layout.header} />;
    const goTo = (id: string): void => {
        if (onPageChange) return onPageChange(id);
        const next = new URLSearchParams(params);
        if (id === layout.pages[0]!.id) next.delete('tab');
        else next.set('tab', id);
        // El estado de la entrada (la ventana flotante marca la suya) se conserva.
        setParams(next, { replace: true, state: location.state });
    };
    // v0.1.525 — un aviso de un comentario (`?comment=`) abre la pestaña donde
    // está la conversación; el hilo se encarga de llegar hasta él.
    const talkPage =
        controlled === undefined && params.has(COMMENT_PARAM)
            ? layout.pages.find((p) => p.sections.some((x) => x.blocks.flat().some((b) => b.type === 'activity')))?.id
            : undefined;
    useEffect(() => {
        if (talkPage !== undefined && talkPage !== page.id) goTo(talkPage);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [talkPage]);
    return (
        <>
            {renderHeader ? renderHeader(header) : header}
            {layout.pages.length > 1 && (
                <nav
                    className={cn(
                        'imcrm-lay-tabs imcrm-flex imcrm-gap-1 imcrm-overflow-x-auto',
                        style === 'executive'
                            ? 'imcrm-self-start imcrm-max-w-full imcrm-rounded-[10px] imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-1'
                            : style === 'spotlight'
                              ? 'imcrm-max-w-full imcrm-gap-1.5'
                              : 'imcrm-border-b imcrm-border-border',
                    )}
                    style={{ overflowY: 'hidden' }}
                    aria-label={__('Secciones de la ficha')}
                >
                    {layout.pages.map((p) => {
                        const active = p.id === page.id;
                        return (
                            <button
                                key={p.id}
                                type="button"
                                onClick={() => goTo(p.id)}
                                className={tabClass(style, active)}
                                aria-current={active ? 'page' : undefined}
                            >
                                {p.name}
                            </button>
                        );
                    })}
                </nav>
            )}
            {page.sections.map((s) => (
                <Fragment key={`${page.id}:${s.id}`}>{renderSection ? renderSection(s, gap) : <SectionView section={s} gap={gap} />}</Fragment>
            ))}
            {footer}
        </>
    );
}

/** Una pestaña de la ficha según el estilo (subrayado, segmentos o píldoras). */
function tabClass(style: RecordStyle, active: boolean): string {
    const base = 'imcrm-whitespace-nowrap imcrm-text-sm imcrm-transition-colors';
    if (style === 'executive')
        return cn(base, 'imcrm-rounded-md imcrm-px-3 imcrm-py-1.5', active ? 'imcrm-bg-muted imcrm-font-semibold imcrm-text-foreground' : 'imcrm-text-muted-foreground hover:imcrm-text-foreground');
    if (style === 'spotlight')
        return cn(
            base,
            'imcrm-rounded-full imcrm-px-3.5 imcrm-py-1.5 imcrm-font-medium',
            active ? 'imcrm-lay-tab-on imcrm-text-white' : 'imcrm-bg-muted/70 imcrm-text-muted-foreground hover:imcrm-text-foreground',
        );
    return cn(
        base,
        'imcrm--mb-px imcrm-border-b-2 imcrm-px-3 imcrm-py-2',
        active ? 'imcrm-border-primary imcrm-font-semibold imcrm-text-foreground' : 'imcrm-border-transparent imcrm-text-muted-foreground hover:imcrm-text-foreground',
    );
}

export function SectionView({ section, gap }: { section: LayoutSection; gap: number }): JSX.Element | null {
    const [ref, width] = useContainerWidth<HTMLDivElement>();
    const { accent, style } = useLayoutCtx().theme;
    if (section.blocks.every((col) => col.length === 0)) return null;
    // v0.1.234 — el reparto se decide con el ancho que HAY (ver sectionPlan).
    const plan = planSection(section, width, gap);
    const gridStyle: CSSProperties =
        plan.mode === 'stack'
            ? { gap, gridTemplateColumns: 'minmax(0, 1fr)' }
            : plan.mode === 'pairs'
              ? { gap, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }
              : { gap };
    return (
        <section
            className="imcrm-lay-section imcrm-flex imcrm-flex-col imcrm-gap-2"
            style={sectionStyle(section, accent, style)}
            data-tone={toneOf(section, style)}
        >
            {section.title && <SectionTitle text={section.title} />}
            <div ref={ref} className="imcrm-lay-grid" style={gridStyle} data-section-mode={plan.mode}>
                {plan.columns.map((w, i) => (
                    <div
                        key={i}
                        className="imcrm-lay-col imcrm-flex imcrm-min-w-0 imcrm-flex-col"
                        style={{ gap, ['--span' as string]: String(w), ...(plan.mode === 'grid' ? {} : { gridColumn: 'auto' }) }}
                    >
                        {(plan.blocks[i] ?? []).map((b, _j, col) => (
                            // v0.1.482 — una tarjeta sola en su columna ocupa
                            // todo el alto de la fila: las cifras de una misma
                            // fila (una con medidor, otra sin) quedan parejas.
                            <LayoutBlockView key={b.id} block={b} fill={col.length === 1} />
                        ))}
                    </div>
                ))}
            </div>
        </section>
    );
}

/**
 * Fondo de una sección: un color elegido (`style.bg`) o, desde v0.1.236, una
 * BANDA (`style.tone`): el acento de la plantilla o un gris suave, mezclados
 * con transparencia — así se ve igual de bien en claro y en oscuro (un hex
 * claro fijo encendería la ficha en modo oscuro).
 */
export function sectionStyle(section: LayoutSection, accent?: string, style: RecordStyle = 'classic'): CSSProperties | undefined {
    const bg = typeof section.style?.bg === 'string' ? section.style.bg : undefined;
    if (bg) return { background: bg, padding: 16, borderRadius: 14 };
    // v0.1.517 — en los estilos nuevos la banda la dibuja el CSS del estilo
    // (franja con líneas finas, tarjeta de cifras o nada): ver `toneOf`.
    if (style !== 'classic') return undefined;
    const tone = section.style?.tone;
    if (tone === 'accent' && accent) {
        return {
            background: `linear-gradient(135deg, ${tint(accent, 11)} 0%, ${tint(accent, 4)} 100%)`,
            boxShadow: `inset 0 0 0 1px ${tint(accent, 16)}`,
            padding: 14,
            borderRadius: 16,
        };
    }
    if (tone === 'muted') {
        return { background: 'hsl(var(--imcrm-muted) / 0.55)', boxShadow: 'inset 0 0 0 1px hsl(var(--imcrm-border) / 0.7)', padding: 14, borderRadius: 16 };
    }
    return undefined;
}

/** La banda de una sección en los estilos nuevos (el CSS la dibuja por `data-tone`). */
export function toneOf(section: LayoutSection, style: RecordStyle): 'band' | undefined {
    if (style === 'classic' || typeof section.style?.bg === 'string') return undefined;
    return section.style?.tone === 'accent' || section.style?.tone === 'muted' ? 'band' : undefined;
}

export function SectionTitle({ text }: { text: string }): JSX.Element {
    return <h2 className="imcrm-lay-section-title imcrm-text-sm imcrm-font-semibold imcrm-tracking-tight imcrm-text-foreground">{text}</h2>;
}

function Toolbar({
    list,
    recordId,
    saveState,
    onRetry,
    onDelete,
    deleteLabel,
    deleting,
    canDesign,
    origin,
    actions,
}: {
    list: ListSummary;
    recordId: number;
    saveState: SaveState;
    onRetry: () => void;
    onDelete: (() => void) | null;
    deleteLabel?: string;
    deleting: boolean;
    canDesign: boolean;
    origin: LayoutOrigin;
    actions?: ReactNode;
}): JSX.Element {
    const location = useLocation();
    return (
        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-x-3 imcrm-gap-y-1" data-testid="imcrm-record-layout-toolbar">
            <Button asChild variant="ghost" size="sm" className="imcrm-gap-2 imcrm-text-muted-foreground">
                <Link to={`/lists/${list.slug}/records`}>
                    <ArrowLeft className="imcrm-h-4 imcrm-w-4" />
                    {list.name}
                </Link>
            </Button>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-end imcrm-gap-1">
                <SaveStatus state={saveState} onRetry={onRetry} idleText={__('Se guarda solo')} className="imcrm-mr-2" />
                {actions}
                {canDesign && (
                    <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="imcrm-gap-2"
                        title={origin === 'auto' ? __('Diseño automático: personalízalo') : __('Diseñar esta ficha')}
                        data-tour="record-modal-design"
                    >
                        <Link aria-label={__('Diseñar esta ficha')} to={designRecordHref(list.slug, recordId, `${location.pathname}${location.search}`)} data-testid="imcrm-record-design">
                            <Paintbrush className="imcrm-h-4 imcrm-w-4" />
                            <span className="imcrm-hidden sm:imcrm-inline">{__('Diseñar esta ficha')}</span>
                        </Link>
                    </Button>
                )}
                {onDelete && (
                    <Button aria-label={deleteLabel ?? __('Eliminar')}
                        variant="ghost"
                        size="sm"
                        className="imcrm-gap-2 imcrm-text-destructive hover:imcrm-text-destructive"
                        onClick={onDelete}
                        disabled={deleting}
                    >
                        <Trash2 className="imcrm-h-4 imcrm-w-4" />
                        <span className="imcrm-hidden sm:imcrm-inline">{deleteLabel ?? __('Eliminar')}</span>
                    </Button>
                )}
            </div>
        </div>
    );
}
