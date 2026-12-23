import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
    Activity,
    AlignLeft,
    BarChart3,
    Briefcase,
    Building2,
    Calendar,
    Check,
    ChevronDown,
    CircleCheck,
    CircleUser,
    Database,
    DollarSign,
    ExternalLink,
    Info,
    LifeBuoy,
    Lightbulb,
    Link2,
    Mail,
    MessageSquare,
    MousePointerClick,
    Paperclip,
    Pencil,
    Sparkles,
    StickyNote,
    Tag,
    Target,
    TriangleAlert,
    User,
    type LucideIcon,
    Timer,
    ClipboardCheck,
    GitBranch,
} from 'lucide-react';
import {
    CHART_KIND_WIDGET,
    isDataField,
    layoutChartKindSchema,
    resolveEmbed,
    type LayoutBlock,
    type ListFeatureKey,
    type LayoutDataSource,
    type RecordStyle,
} from '@imagina-base/shared';

// v0.1.501 — el motor de gráficos (~120 KB) baja sólo si la ficha tiene un gráfico.
const WidgetRenderer = lazy(() => import('@/admin/dashboards/widgets/WidgetRenderer').then((m) => ({ default: m.WidgetRenderer })));
import { CompactFieldRow } from '@/admin/records/crm/CompactFieldRow';
import { FieldHistoryButton } from '@/admin/records/history/FieldHistory';
import { PortalAccessButton } from '@/admin/records/crm/PortalAccessButton';
import { PortalPaymentsBlockView, PortalPaymentsPreview } from './PortalPaymentsBlock';
import { renderMarkdown } from '@/admin/records/crm/blocks/SimpleBlockViews';
import { RecordDescription } from '@/admin/records/description/RecordDescription';
import { useDescriptionDraft } from '@/admin/records/description/descriptionDraft';
import { PresenceMark } from '@/admin/records/presence/PresenceMark';
import { useEditPresence } from '@/admin/records/presence/RecordPresence';
import { RecordSubtasks } from '@/admin/records/RecordSubtasks';
import { RecordDependencies } from '@/admin/records/dependencies/RecordDependencies';
import { RecordApprovals } from '@/admin/approvals/RecordApprovals';
import { RecordChecklists } from '@/admin/records/checklists/RecordChecklists';
import { TimeTrackingPanel } from '@/admin/records/time/TimeTrackingPanel';
import { ActivityTimelineBlock } from '@/portal/blocks/ActivityTimelineBlock';
import { CommentsThreadBlock } from '@/portal/blocks/CommentsThreadBlock';
import { PortalPreviewContext } from '@/portal/PreviewContext';
import { adminGallerySrc, adminImageSrc, GalleryBlockView, ImageBlockView } from '@/admin/template-editor-core/ImageBlockForm';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useRelationPaths } from '@/hooks/useRelationPaths';
import { blockStyleClass, blockStyleCss, readBlockStyle } from '@/lib/blockStyle';
import { copyText } from '@/lib/copyText';
import { fieldIconOf } from '@/lib/fieldTypeIcons';
import { __, _n, sprintf } from '@/lib/i18n';
import { sanitizeHref } from '@/lib/safeHref';
import { useTheme } from '@/lib/theme';
import { useIsGuest } from '@/lib/guest';
import { cn } from '@/lib/utils';
import type { WidgetSpec } from '@/types/dashboard';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';
import { ButtonFieldControl, usePortalButtonHidden } from '@/admin/records/buttons/ButtonFieldControl';

import { ActivityFeed } from './ActivityFeed';
import { RecordAiSummaryCard } from '../ai/RecordAi';
import { FieldDisplay, optionsOf } from './FieldDisplay';
import { fieldEditable, useConditionHiddenIds, useLayoutCtx, useLayoutFeatures, type LayoutCtx } from './LayoutContext';
import { surfaceClass, tint } from './layoutTheme';
import { RecordStatsView } from './RecordStatsView';
import { RelatedBlockView } from './RelatedBlockView';
import { RecordPaymentsPanel, RecordSubscriptionPanel } from '../recordPanelsLazy';

/** Bloques que se dibujan SIN tarjeta (son parte del flujo de la página). */
const BARE: ReadonlySet<string> = new Set(['heading', 'divider', 'spacer', 'button', 'notice', 'stages', 'portal_access', 'payments', 'subtasks']);
/** En el portal, comentarios y actividad traen su propia tarjeta. */
const BARE_IN_PORTAL: ReadonlySet<string> = new Set(['activity', 'comments']);

/** Icono del título de un bloque: el elegido (`config.icon`) o el de su tipo. */
const ICONS: Record<string, LucideIcon> = {
    mail: Mail,
    building: Building2,
    tag: Tag,
    briefcase: Briefcase,
    dollar: DollarSign,
    calendar: Calendar,
    user: User,
    circle_user: CircleUser,
    sticky_note: StickyNote,
    target: Target,
    lifebuoy: LifeBuoy,
    database: Database,
    link: Link2,
};
const TYPE_ICONS: Partial<Record<string, LucideIcon>> = {
    activity: Activity,
    comments: MessageSquare,
    record_stats: BarChart3,
    files: Paperclip,
    time_tracking: Timer,
    description: AlignLeft,
    dependencies: GitBranch,
    approval: ClipboardCheck,
    ai_summary: Sparkles,
};

function blockIcon(block: LayoutBlock): LucideIcon | null {
    const key = typeof block.config.icon === 'string' ? block.config.icon : '';
    return ICONS[key] ?? TYPE_ICONS[block.type] ?? null;
}

/** C3 — Bloques que la ficha no le muestra a un invitado de afuera. */
const GUEST_HIDDEN_BLOCKS = new Set<string>([
    'chart',
    'related',
    'payments',
    'time_tracking',
    'dependencies',
    'portal_access',
    'subtasks',
    'approval',
    'checklist',
    'ai_summary',
]);

/**
 * v0.1.230 — Un bloque de la ficha dentro de su marco (tarjeta del tema,
 * título, capa de estilo compartida con los tableros).
 */
/** v0.1.475 — Qué función de la lista necesita cada bloque. */
const BLOCK_FEATURE: Partial<Record<LayoutBlock['type'], ListFeatureKey>> = {
    description: 'description',
    ai_summary: 'ai_summary',
    subtasks: 'subtasks',
    checklist: 'checklists',
    dependencies: 'dependencies',
    time_tracking: 'time_tracking',
};

export function LayoutBlockView({
    block,
    open: openProp,
    onOpenChange,
    testId,
    fill,
}: {
    block: LayoutBlock;
    /** v0.1.470 — plegado controlado desde afuera (lo recuerda «Otros campos»). */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    testId?: string;
    /** v0.1.482 — la tarjeta estira hasta el alto de la fila (sola en su columna). */
    fill?: boolean;
}): JSX.Element | null {
    const ctx = useLayoutCtx();
    const dark = useTheme().resolved === 'dark';
    const isGuest = useIsGuest();
    const style = readBlockStyle({ style: block.style });
    const styled = block.style !== undefined && Object.keys(block.style).length > 0;
    const card =
        block.type === 'field'
            ? block.config.card === true
            : // v0.1.289 — en el portal, «Pagos» va en su tarjeta con título.
              (ctx.mode === 'portal' && block.type === 'payments') ||
              (!BARE.has(block.type) && !(ctx.mode === 'portal' && BARE_IN_PORTAL.has(block.type)));
    const title = blockTitle(block, ctx.fieldsById);
    const collapsible = block.type === 'fields' && block.config.collapsible !== false && title !== null;
    const [openState, setOpenState] = useState(block.config.collapsed !== true);
    const open = openProp ?? openState;
    const setOpen = (fn: (o: boolean) => boolean): void => {
        const next = fn(open);
        if (onOpenChange) onOpenChange(next);
        else setOpenState(next);
    };
    const Icon = blockIcon(block);
    // Un botón que el portal no deja usar no se le muestra al cliente (ni su hueco).
    const buttonField = block.type === 'field' ? ctx.fieldsById.get(Number(block.config.field_id)) : undefined;
    const portalHidden = usePortalButtonHidden(buttonField?.type === 'button' ? buttonField.id : null);
    // v0.1.475 — una función apagada en la lista no dibuja su bloque (en el
    // editor queda con un aviso, para que se entienda por qué no aparece). Las
    // subtareas que ya existen se siguen viendo aunque se apague crear nuevas.
    const features = useLayoutFeatures();
    const featureKey = BLOCK_FEATURE[block.type];
    const featureOff =
        featureKey !== undefined &&
        !features[featureKey] &&
        !(featureKey === 'subtasks' && ctx.preview !== true && (ctx.record.subtask_count ?? 0) > 0);

    if (portalHidden) return null;
    // C3 — a un invitado no se le dibuja lo que mira otras listas o la
    // operación interna (el servidor igual se lo niega).
    if (isGuest && ctx.mode !== 'portal' && GUEST_HIDDEN_BLOCKS.has(block.type)) return null;
    if (isEmptyActionButton(block, ctx)) return null;
    // Sin conexión de cobro (o sin nada que mostrar) el cliente no ve «Pagos».
    if (ctx.mode === 'portal' && !ctx.preview && block.type === 'payments' && !ctx.portalPayments?.[block.id]) return null;
    if (featureOff && ctx.preview !== true) return null;
    const body = featureOff ? (
        <p className="imcrm-text-sm imcrm-text-muted-foreground" data-testid="imcrm-block-feature-off">
            {__('Esta función está apagada en esta lista: el bloque no se ve en la ficha. Se enciende en Configuración de la lista → Funciones.')}
        </p>
    ) : (
        <BlockBody block={block} />
    );
    if (!card) {
        return (
            <div className={blockStyleClass(style)} style={styled ? blockStyleCss(style, { dark }) : undefined} data-block={block.type}>
                {body}
            </div>
        );
    }
    const look = ctx.theme.style;
    return (
        <section
            data-block={block.type}
            data-testid={testId}
            className={cn(
                // Un menú abierto («@», «/», el enlace) sale de la tarjeta: con una
                // descripción corta quedaba recortado y no se veía qué elegir.
                'imcrm-lay-card imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-overflow-hidden [&:has([data-imcrm-floating-menu])]:imcrm-overflow-visible',
                fill && 'imcrm-flex-1',
                !styled && (look === 'spotlight' ? 'imcrm-lay-soft' : surfaceClass(ctx.theme.surface)),
                blockStyleClass(style),
            )}
            style={{ borderRadius: look === 'clean' ? undefined : ctx.theme.radius, ...(styled ? blockStyleCss(style, { dark }) : {}) }}
        >
            {title !== null && (
                <header className={cn('imcrm-group/head imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2', headPad(look, open))}>
                    {collapsible ? (
                        <button
                            type="button"
                            onClick={() => setOpen((o) => !o)}
                            className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-gap-2 imcrm-text-left"
                            aria-expanded={open}
                        >
                            <BlockTitle text={title} icon={Icon} look={look} />
                            <ChevronDown
                                className={cn(
                                    'imcrm-ml-auto imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-opacity-0 imcrm-transition group-hover/head:imcrm-opacity-100',
                                    !open && 'imcrm--rotate-90 imcrm-opacity-100',
                                )}
                            />
                        </button>
                    ) : (
                        <BlockTitle text={title} icon={Icon} look={look} />
                    )}
                </header>
            )}
            {open && <div className={cn('imcrm-min-w-0 imcrm-flex-1', padFor(block, look, title !== null))}>{body}</div>}
        </section>
    );
}

/**
 * Un botón de acción (escribir, llamar, abrir) sin dato no tiene nada que
 * hacer: en la ficha no se dibuja ni deja su hueco (en el editor sí, para
 * poder elegirlo).
 */
function isEmptyActionButton(block: LayoutBlock, ctx: ReturnType<typeof useLayoutCtx>): boolean {
    const c = block.config;
    if (block.type !== 'field' || c.display !== 'button' || c.label !== 'hidden' || c.card === true || ctx.preview) return false;
    const field = ctx.fieldsById.get(Number(c.field_id));
    if (field?.type === 'button') return false;
    const value = field ? ctx.values[field.slug] : undefined;
    return value === null || value === undefined || value === '';
}

function BlockTitle({ text, icon: Icon, look = 'classic' }: { text: string; icon?: LucideIcon | null; look?: RecordStyle }): JSX.Element {
    // v0.1.517 — «Limpia»: versalitas chicas; «Destacada»: ícono en un círculo
    // y la letra de títulos; «Ejecutiva» y «Clásico»: el de siempre.
    if (look === 'clean') {
        return (
            <h3 className="imcrm-lay-blocktitle imcrm-min-w-0 imcrm-truncate imcrm-text-[11.5px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-[0.06em] imcrm-text-muted-foreground">
                {text}
            </h3>
        );
    }
    if (look === 'spotlight') {
        return (
            <h3 className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2.5 imcrm-text-[15px] imcrm-font-bold imcrm-tracking-tight imcrm-text-foreground">
                {Icon && (
                    <span className="imcrm-flex imcrm-h-[30px] imcrm-w-[30px] imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-card imcrm-shadow-imcrm-sm" style={{ color: 'var(--lay-accent)' }}>
                        <Icon className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    </span>
                )}
                <span className="imcrm-lay-heading imcrm-truncate">{text}</span>
            </h3>
        );
    }
    return (
        <h3 className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2 imcrm-text-[13px] imcrm-font-semibold imcrm-tracking-tight imcrm-text-foreground">
            {Icon && <Icon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />}
            <span className="imcrm-truncate">{text}</span>
        </h3>
    );
}

/** Relleno del encabezado de una tarjeta según el estilo. */
function headPad(look: RecordStyle, open: boolean): string {
    switch (look) {
        case 'clean':
            return cn('imcrm-px-2', open ? 'imcrm-pb-1.5' : 'imcrm-pb-0');
        case 'executive':
            return cn('imcrm-px-4 imcrm-py-3', open && 'imcrm-border-b imcrm-border-border/80');
        case 'spotlight':
            return cn('imcrm-px-5 imcrm-pt-4', open ? 'imcrm-pb-2' : 'imcrm-pb-4');
        default:
            return cn('imcrm-px-4 imcrm-pt-3.5', open ? 'imcrm-pb-1.5' : 'imcrm-pb-3.5');
    }
}

/** Relleno interno según el tipo (las filas de campos llevan el suyo) y el estilo. */
function padFor(block: LayoutBlock, look: RecordStyle = 'classic', titled = true): string {
    const props = block.type === 'fields' || block.type === 'files';
    if (look === 'clean') {
        if (props) return '';
        if (block.type === 'field') return 'imcrm-py-1';
        return titled ? 'imcrm-px-2 imcrm-pb-1' : 'imcrm-px-2 imcrm-py-1';
    }
    if (look === 'executive') {
        if (props) return 'imcrm-px-2 imcrm-py-2';
        if (block.type === 'related') return '';
        return 'imcrm-p-4';
    }
    if (look === 'spotlight') {
        if (props) return 'imcrm-px-3 imcrm-pb-3 imcrm-pt-1';
        if (block.type === 'related') return 'imcrm-px-2 imcrm-pb-2';
        if (block.type === 'field') return 'imcrm-px-5 imcrm-py-4';
        return titled ? 'imcrm-px-5 imcrm-pb-5 imcrm-pt-1' : 'imcrm-p-5';
    }
    if (props) return 'imcrm-px-2 imcrm-pb-2';
    if (block.type === 'related') return 'imcrm-pt-1';
    if (block.type === 'description') return 'imcrm-px-4 imcrm-pb-4 imcrm-pt-3.5';
    if (block.type === 'field') return 'imcrm-p-4';
    return 'imcrm-px-4 imcrm-pb-4 imcrm-pt-2';
}

function blockTitle(block: LayoutBlock, fieldsById: Map<number, FieldEntity>): string | null {
    // Los gráficos dibujan su propio encabezado (el de los tableros); el campo
    // destacado lleva su etiqueta adentro, chica, para que mande la cifra; la
    // descripción trae su título con el estado del guardado.
    if (block.type === 'chart' || block.type === 'field' || block.type === 'description') return null;
    if (block.title !== undefined && block.title !== '') return block.title;
    void fieldsById;
    switch (block.type) {
        case 'files':
            return __('Archivos');
        case 'activity':
            return __('Actividad');
        case 'comments':
            return __('Comentarios');
        case 'record_stats':
            return __('Resumen');
        case 'payments':
            return __('Pagos');
        case 'time_tracking':
            return __('Tiempo registrado');
        case 'dependencies':
            return __('Dependencias');
        case 'approval':
            return __('Aprobación');
        case 'checklist':
            return __('Checklists');
        case 'ai_summary':
            return __('Resumen con IA');
        default:
            return null;
    }
}

function BlockBody({ block }: { block: LayoutBlock }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const features = useLayoutFeatures();
    const c = block.config;
    switch (block.type) {
        case 'field':
            return <FieldBlock block={block} />;
        case 'fields':
            return <FieldsBlock ids={idList(c.field_ids)} layout={String(c.layout ?? 'list')} columns={Number(c.columns ?? 2)} />;
        case 'files': {
            const ids = idList(c.field_ids);
            const fileIds = ids.length > 0 ? ids : ctx.fields.filter((f) => f.type === 'file').map((f) => f.id);
            return <FieldsBlock ids={fileIds} layout="list" columns={1} />;
        }
        case 'stages':
            return <StagesBlock fieldId={Number(c.field_id)} />;
        case 'description':
            if (ctx.mode === 'portal') return null;
            return <DescriptionBlock ctx={ctx} />;
        case 'record_stats':
            if (ctx.mode === 'portal') return null;
            return (
                <RecordStatsView
                    listId={ctx.list.id}
                    record={ctx.record}
                    items={c.mode === 'custom' && Array.isArray(c.items) ? (c.items as never) : []}
                    fieldsById={ctx.fieldsById}
                    values={ctx.values}
                />
            );
        case 'activity':
        case 'comments':
            if (ctx.mode === 'portal') return <PortalConversation block={block} />;
            return (
                <ActivityFeed
                    listId={ctx.list.id}
                    recordId={ctx.record.id}
                    currentUserId={ctx.currentUserId}
                    isAdmin={ctx.isAdmin}
                    initialFilter={block.type === 'comments' ? 'comments' : 'all'}
                />
            );
        case 'chart':
            return <ChartBlock block={block} />;
        case 'related':
            return <RelatedBlockView block={block} />;
        case 'heading':
            return <HeadingBlock text={String(c.text ?? block.title ?? '')} level={Number(c.level ?? 2)} subtitle={typeof c.subtitle === 'string' ? c.subtitle : undefined} />;
        case 'text':
            return <TextBlock block={block} />;
        case 'notice':
            return <NoticeBlock tone={String(c.tone ?? 'info')} text={String(c.text ?? '')} title={block.title} />;
        case 'divider':
            return <DividerBlock label={typeof c.label === 'string' ? c.label : undefined} />;
        case 'spacer':
            return <div style={{ height: Math.max(4, Math.min(240, Number(c.height ?? 24))) }} aria-hidden />;
        case 'button':
            return <ButtonBlock block={block} />;
        case 'image': {
            const cfg = { ...c, image_file_id: c.file_id ?? c.image_file_id };
            return <ImageBlockView config={cfg} src={adminImageSrc(cfg)} />;
        }
        case 'gallery':
            return <GalleryBlockView config={c} resolveSrc={adminGallerySrc} />;
        case 'embed':
            return <EmbedBlock block={block} />;
        case 'portal_access':
            if (ctx.mode === 'portal') return null;
            return <PortalAccessButton list={ctx.list} record={ctx.record} />;
        case 'payments': {
            if (ctx.mode !== 'portal')
                return (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                        <RecordPaymentsPanel listId={ctx.list.id} recordId={ctx.record.id} showEmptyHint />
                        {/* v0.1.367 — la suscripción va con los cobros (sin planes ni suscripciones no dibuja nada). */}
                        <RecordSubscriptionPanel listId={ctx.list.id} recordId={ctx.record.id} />
                    </div>
                );
            // v0.1.289 — en el portal: los pagos del cliente y «Pagar». En el
            // editor, una vista previa (con el monto del registro de muestra).
            if (ctx.preview) {
                const amountField = ctx.fieldsById.get(Number((c.pay_button as { amount_field_id?: unknown } | undefined)?.amount_field_id));
                const currency = typeof amountField?.config?.currency === 'string' ? amountField.config.currency.toUpperCase() : 'COP';
                const titleField = ctx.fields.find((f) => f.is_primary);
                const titleValue = titleField ? ctx.values[titleField.slug] : null;
                return (
                    <PortalPaymentsPreview
                        config={c}
                        amount={amountField ? ctx.values[amountField.slug] : null}
                        currency={currency}
                        recordTitle={typeof titleValue === 'string' || typeof titleValue === 'number' ? String(titleValue) : ''}
                    />
                );
            }
            const data = ctx.portalPayments?.[block.id];
            return data ? <PortalPaymentsBlockView blockId={block.id} data={data} /> : null;
        }
        case 'time_tracking':
            // v0.1.291 — el tiempo es del equipo: el portal no lo muestra.
            if (ctx.mode === 'portal') return null;
            return <TimeTrackingPanel listId={ctx.list.id} listKey={ctx.list.slug} recordId={ctx.record.id} compact />;
        case 'dependencies':
            // A8 — las dependencias son del trabajo del equipo: el portal no las muestra.
            if (ctx.mode === 'portal') return null;
            return (
                <RecordDependencies
                    listId={ctx.list.id}
                    listSlug={ctx.list.slug}
                    recordId={ctx.record.id}
                    readOnly={ctx.preview === true}
                    hideHeading
                />
            );
        case 'approval':
            // C5 — las aprobaciones son del equipo: el portal no las muestra.
            if (ctx.mode === 'portal') return null;
            return <RecordApprovals listId={ctx.list.id} recordId={ctx.record.id} readOnly={ctx.preview === true} hideHeading />;
        case 'checklist':
            // A9 — los checklists son del trabajo del equipo: el portal no los muestra.
            if (ctx.mode === 'portal') return null;
            return (
                <RecordChecklists
                    listId={ctx.list.id}
                    recordId={ctx.record.id}
                    isSubtask={ctx.record.parent_id !== null}
                    readOnly={ctx.preview === true}
                    hideHeading
                />
            );
        case 'ai_summary':
            // v0.1.456 — el resumen es del equipo (usa la cuota de la IA): el portal no lo muestra.
            if (ctx.mode === 'portal') return null;
            if (ctx.preview === true) {
                return (
                    <p className="imcrm-text-sm imcrm-text-muted-foreground">
                        {__('Aquí aparece el botón «Resumir con IA»: lo que pasó con el registro, lo pendiente y lo que viene.')}
                    </p>
                );
            }
            return <RecordAiSummaryCard listId={ctx.list.id} recordId={ctx.record.id} bare />;
        case 'subtasks':
            if (ctx.mode === 'portal') return null;
            return (
                <RecordSubtasks
                    listId={ctx.list.id}
                    listSlug={ctx.list.slug}
                    record={ctx.record}
                    fields={ctx.fields}
                    readOnly={ctx.preview === true}
                    allowCreate={features.subtasks}
                />
            );
        default:
            return null;
    }
}

function idList(raw: unknown): number[] {
    return Array.isArray(raw) ? raw.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
}

// ── Campos ───────────────────────────────────────────────────────────────

/** Un campo con la forma elegida; lápiz para editarlo sin salir de la tarjeta. */
function FieldBlock({ block }: { block: LayoutBlock }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const conditionHidden = useConditionHiddenIds();
    const field = ctx.fieldsById.get(Number(block.config.field_id));
    const [editing, setEditing] = useState(false);
    const presence = useEditPresence(ctx.mode === 'portal' || ctx.preview ? undefined : field?.id);
    if (!field) return <MissingField />;
    // A7 — «Mostrar sólo si…»: no aparece hasta que se cumple su condición.
    if (conditionHidden.has(field.id)) return null;
    const c = block.config;
    if (field.type === 'button') return <ButtonFieldBlock block={block} field={field} />;
    const value = ctx.values[field.slug];
    const editable = fieldEditable(ctx, field);
    const Icon = fieldIconOf(field);
    const showLabel = c.label !== 'hidden';
    // Un botón de acción (escribir, llamar, abrir) sin dato no tiene nada que
    // hacer: en la ficha no se dibuja (en el editor sí, para poder elegirlo).
    const actionButton = c.display === 'button' && !showLabel && c.card !== true;
    const openEditor = (open: boolean): void => {
        setEditing(open);
        presence.setEditing(open);
    };
    return (
        <div className="imcrm-group imcrm-relative imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-2">
            {showLabel && (
                <span className={cn('imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground', editable ? 'imcrm-pr-14' : 'imcrm-pr-7')}>
                    <Icon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    {/* v0.1.482 — hasta dos renglones (en una tarjeta angosta del
                        celular «Valor del negocio» quedaba en «Valor d…»); una
                        palabra larga se corta en sílabas con guion donde el
                        navegador sabe hacerlo (celulares) y, si no, donde haga falta. */}
                    <span className="imcrm-line-clamp-2 imcrm-hyphens-auto imcrm-break-words">{block.title || field.label}</span>
                    <PresenceMark people={presence.others} />
                </span>
            )}
            <div className="imcrm-min-w-0">
                {editable && !ctx.preview && !actionButton && isBlankValue(value) ? (
                    // ADR-S128 — sin dato se invita a ponerlo (como en la cabecera):
                    // un «—» o una barra en 0 % no decían que se podía editar.
                    <button
                        type="button"
                        onClick={() => openEditor(true)}
                        className="imcrm--mx-1.5 imcrm-min-h-[28px] imcrm-rounded-md imcrm-px-1.5 imcrm-text-left imcrm-text-sm imcrm-text-muted-foreground imcrm-transition-colors hover:imcrm-bg-accent hover:imcrm-text-foreground"
                        aria-label={sprintf(/* translators: %s: campo */ __('Agregar %s'), field.label)}
                    >
                        {__('Agregar')}
                    </button>
                ) : (
                    <FieldDisplay
                        field={field}
                        value={value}
                        display={typeof c.display === 'string' ? c.display : undefined}
                        goal={typeof c.goal === 'number' ? c.goal : undefined}
                        prefix={typeof c.prefix === 'string' ? c.prefix : undefined}
                        suffix={typeof c.suffix === 'string' ? c.suffix : undefined}
                        accent={ctx.theme.accent}
                        fullWidth={actionButton}
                    />
                )}
            </div>
            {ctx.mode !== 'portal' && !ctx.preview && isDataField(field.type) && (
                // v0.1.291 — el historial de este campo, junto al lápiz.
                <FieldHistoryButton
                    listId={ctx.list.id}
                    recordId={ctx.record.id}
                    field={field}
                    currentValue={value}
                    canRestore={editable}
                    className={cn('imcrm-absolute imcrm-top-0', editable ? 'imcrm-right-7' : 'imcrm-right-0')}
                />
            )}
            {editable && (
                <Popover open={editing} onOpenChange={openEditor}>
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            // En un táctil no hay hover: queda a la vista, tenue (como el historial).
                            className="imcrm-absolute imcrm-right-0 imcrm-top-0 imcrm-rounded-md imcrm-p-1 imcrm-text-muted-foreground imcrm-opacity-60 imcrm-transition-opacity data-[state=open]:imcrm-opacity-100 [@media(hover:hover)]:imcrm-opacity-0 [@media(hover:hover)]:data-[state=open]:imcrm-opacity-100 [@media(hover:hover)]:group-hover:imcrm-opacity-100 [@media(hover:hover)]:focus-visible:imcrm-opacity-100 hover:imcrm-bg-accent hover:imcrm-text-foreground focus-visible:imcrm-opacity-100"
                            aria-label={`${__('Editar')} ${field.label}`}
                            title={`${__('Editar')} ${field.label}`}
                        >
                            <Pencil className="imcrm-h-3.5 imcrm-w-3.5" />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="imcrm-w-[360px] imcrm-p-1">
                        <CompactFieldRow
                            field={field}
                            listId={ctx.list.id}
                            recordId={ctx.mode === 'portal' ? undefined : ctx.record.id}
                            value={value}
                            onChange={(v) => ctx.setValue(field.slug, v)}
                            error={ctx.errors[field.slug]}
                            allowCreateOptions={ctx.mode !== 'portal'}
                            scan={ctx.mode !== 'portal' && !ctx.preview}
                            history={ctx.mode === 'portal' || ctx.preview ? null : { canRestore: true }}
                        />
                    </PopoverContent>
                </Popover>
            )}
            {ctx.errors[field.slug] && <span className="imcrm-text-xs imcrm-text-destructive">{ctx.errors[field.slug]}</span>}
        </div>
    );
}

/**
 * Propiedades editables en lista, grilla o apiladas (se guardan solas). La
 * grilla y la posición de la etiqueta se deciden por el ancho de la TARJETA
 * (ver `.imcrm-props` en globals.css), no de la ventana.
 */
export function FieldsBlock({ ids, layout, columns }: { ids: number[]; layout: string; columns: number }): JSX.Element {
    const ctx = useLayoutCtx();
    const conditionHidden = useConditionHiddenIds();
    const all = ids.map((id) => ctx.fieldsById.get(id)).filter((f): f is FieldEntity => f !== undefined);
    // A7 — los campos ocultos por su condición aparecen en cuanto se cumple.
    const list = all.filter((f) => !conditionHidden.has(f.id));
    // v0.1.517 (ADR-S122) — en los estilos nuevos, los campos vacíos se pliegan
    // en «N campos vacíos» (lo que se ve es lo que el registro TIENE). Se decide
    // con lo que tenía al abrirse: vaciar un campo mientras se edita no lo
    // esconde, y uno que se llena (aquí u otra persona) aparece.
    const [filledAtOpen] = useState(() => new Set(list.filter((f) => !isBlankValue(ctx.values[f.slug])).map((f) => f.id)));
    const [showEmpty, setShowEmpty] = useState(false);
    if (all.length > 0 && list.length === 0) return <></>;
    if (list.length === 0) return <p className="imcrm-px-2 imcrm-py-2 imcrm-text-sm imcrm-text-muted-foreground">{__('Sin campos en este bloque.')}</p>;
    const cols = layout === 'grid' ? Math.max(1, Math.min(3, columns)) : 1;
    const keep = (f: FieldEntity): boolean =>
        f.is_required === true || f.type === 'button' || f.type === 'checkbox' || filledAtOpen.has(f.id) || !isBlankValue(ctx.values[f.slug]);
    const kept = list.filter(keep);
    const emptyCount = list.length - kept.length;
    const fold = ctx.theme.style !== 'classic' && ctx.preview !== true && kept.length > 0 && emptyCount >= 2;
    const shown = fold && !showEmpty ? kept : list;
    return (
        <div className={cn('imcrm-props', layout === 'stacked' && 'imcrm-props-stacked')}>
            <div className="imcrm-props-grid" data-cols={String(cols)}>
                {shown.map((f) =>
                    f.type === 'button' ? (
                        <ButtonPropRow key={f.id} field={f} />
                    ) : // En el portal, lo que el cliente no puede editar se ve como dato,
                    // sin candados ni controles.
                    ctx.mode === 'portal' && !fieldEditable(ctx, f) ? (
                        <ReadOnlyRow key={f.id} field={f} />
                    ) : (
                        <CompactFieldRow
                            key={f.id}
                            variant="property"
                            field={f}
                            listId={ctx.list.id}
                            recordId={ctx.mode === 'portal' ? undefined : ctx.record.id}
                            value={ctx.values[f.slug]}
                            onChange={(v) => ctx.setValue(f.slug, v)}
                            error={ctx.errors[f.slug]}
                            allowCreateOptions={ctx.mode !== 'portal'}
                            scan={ctx.mode !== 'portal' && !ctx.preview}
                            // v0.1.291 — «Ver historial» (no en el portal ni en el editor).
                            history={ctx.mode === 'portal' || ctx.preview ? null : { canRestore: ctx.canEdit }}
                            lockedReason={
                                ctx.mode === 'portal'
                                    ? null
                                    : !ctx.canEdit || ctx.preview
                                      ? ctx.preview
                                          ? null
                                          : __('No tienes permiso para editar este registro')
                                      : ctx.lockedReasons[f.slug] ?? null
                            }
                        />
                    ),
                )}
            </div>
            {fold && (
                <button
                    type="button"
                    onClick={() => setShowEmpty((v) => !v)}
                    className="imcrm-mx-2 imcrm-mt-1 imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-px-1 imcrm-py-0.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground imcrm-transition-colors hover:imcrm-text-foreground"
                    aria-expanded={showEmpty}
                    data-testid="imcrm-props-empty-toggle"
                >
                    <ChevronDown className={cn('imcrm-h-3.5 imcrm-w-3.5 imcrm-transition-transform', !showEmpty && 'imcrm--rotate-90')} aria-hidden />
                    {showEmpty
                        ? __('Ocultar los campos vacíos')
                        : sprintf(
                              /* translators: %d: cantidad de campos vacíos */
                              _n('%d campo vacío', '%d campos vacíos', emptyCount),
                              emptyCount,
                          )}
                </button>
            )}
        </div>
    );
}

/** Un valor que no dice nada (sin dato). */
function isBlankValue(v: unknown): boolean {
    return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

/**
 * El registro con los valores VIVOS de la ficha (el autoguardado tarda un
 * instante): «deshabilitado si…» se ve al toque al cambiar el campo.
 */
function useLiveRecord(): RecordEntity {
    const ctx = useLayoutCtx();
    return useMemo(() => ({ ...ctx.record, fields: { ...ctx.record.fields, ...ctx.values } }), [ctx.record, ctx.values]);
}

/** Campo «Botón» como bloque de la ficha: el botón, a lo ancho si se eligió. */
function ButtonFieldBlock({ block, field }: { block: LayoutBlock; field: FieldEntity }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const record = useLiveRecord();
    const hidden = usePortalButtonHidden(field.id);
    const c = block.config;
    if (hidden) return null;
    const showLabel = c.label !== 'hidden';
    const full = c.display === 'full';
    return (
        <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-2" data-button-block={field.slug}>
            {showLabel && (
                <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">
                    <MousePointerClick className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    <span className="imcrm-truncate">{block.title || field.label}</span>
                </span>
            )}
            <div className="imcrm-min-w-0">
                <ButtonFieldControl
                    field={field}
                    listId={ctx.list.id}
                    record={record}
                    fields={ctx.fields}
                    size={full ? 'full' : 'md'}
                    inert={ctx.preview === true}
                />
            </div>
        </div>
    );
}

/** Campo «Botón» dentro de un bloque de propiedades. */
function ButtonPropRow({ field }: { field: FieldEntity }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const record = useLiveRecord();
    if (usePortalButtonHidden(field.id)) return null;
    return (
        <div className="imcrm-prop" data-button-field={field.slug}>
            <div className="imcrm-prop-row imcrm-px-2 imcrm-py-1.5">
                <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-pt-[3px] imcrm-text-xs imcrm-text-muted-foreground">
                    <MousePointerClick className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground/70" aria-hidden />
                    <span className="imcrm-truncate">{field.label}</span>
                </span>
                <span className="imcrm-min-w-0">
                    <ButtonFieldControl field={field} listId={ctx.list.id} record={record} fields={ctx.fields} size="md" inert={ctx.preview === true} />
                </span>
            </div>
        </div>
    );
}

/** Un dato del registro, de sólo lectura (el portal muestra así lo no editable). */
function ReadOnlyRow({ field }: { field: FieldEntity }): JSX.Element {
    const ctx = useLayoutCtx();
    const Icon = fieldIconOf(field);
    return (
        <div className="imcrm-prop" data-readonly-field={field.slug}>
            <div className="imcrm-prop-row imcrm-px-2 imcrm-py-1.5">
                <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-pt-0.5 imcrm-text-xs imcrm-text-muted-foreground">
                    <Icon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    <span className="imcrm-truncate">{field.label}</span>
                </span>
                <span className="imcrm-min-w-0 imcrm-text-sm imcrm-text-foreground">
                    <FieldDisplay field={field} value={ctx.values[field.slug]} accent={ctx.theme.accent} />
                </span>
            </div>
        </div>
    );
}

/**
 * Comentarios y actividad del PORTAL: hablan con /portal/me/* (el cliente no
 * tiene la API del equipo). En el editor muestran datos de ejemplo.
 */
function PortalConversation({ block }: { block: LayoutBlock }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const boot = ctx.portalBoot ?? { rest_root: '/api/v1', list_slug: ctx.list.slug, user_id: 0, record_id: ctx.record.id };
    const inner =
        block.type === 'comments' ? (
            <CommentsThreadBlock config={{ title: block.title, readonly: block.config.readonly === true }} boot={boot} />
        ) : (
            <ActivityTimelineBlock config={{ title: block.title, limit: Number(block.config.limit ?? 20) }} boot={boot} />
        );
    return <PortalPreviewContext.Provider value={ctx.preview === true}>{inner}</PortalPreviewContext.Provider>;
}

function MissingField(): JSX.Element {
    return <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('El campo de este bloque ya no existe.')}</p>;
}

/** Etapas de un select, clickeables: la forma más clara de mostrar un proceso. */
export function StagesBlock({
    fieldId,
    compact = false,
    variant,
}: {
    fieldId: number;
    compact?: boolean;
    /**
     * v0.1.517 (ADR-S122) — la forma: la de siempre, una línea fina
     * («Limpia», «Destacada»), la ruta con flechas («Ejecutiva») o los
     * segmentos claros sobre la portada oscura. Sin indicar, la del estilo.
     */
    variant?: 'classic' | 'line' | 'chevron' | 'hero';
}): JSX.Element | null {
    const ctx = useLayoutCtx();
    const field = ctx.fieldsById.get(fieldId);
    const opts = field ? optionsOf(field) : [];
    const current = field ? ctx.values[field.slug] : undefined;
    const idx = opts.findIndex((o) => o.value === current);
    // En el celular las etapas se desplazan: la actual queda a la vista (sólo
    // se mueve esta barra, nunca la página).
    const navRef = useRef<HTMLElement>(null);
    useEffect(() => {
        const nav = navRef.current;
        const step = nav?.querySelector<HTMLElement>('[aria-current="step"]')?.parentElement;
        if (!nav || !step || nav.scrollWidth <= nav.clientWidth) return;
        nav.scrollLeft = step.offsetLeft - (nav.clientWidth - step.offsetWidth) / 2;
    }, [idx]);
    if (!field || field.type !== 'select') return null;
    const editable = fieldEditable(ctx, field);
    const style = ctx.theme.style;
    const shape = variant ?? (style === 'executive' ? 'chevron' : style === 'classic' ? 'classic' : 'line');
    const accent = ctx.theme.accent;
    const pick = (active: boolean, value: string): void => ctx.setValue(field.slug, active ? null : value);
    const titleOf = (label: string): string => (editable ? `${__('Pasar a')} ${label}` : label);

    if (shape === 'chevron') {
        const ink = accent.startsWith('#') ? '#fff' : 'hsl(var(--imcrm-primary-foreground))';
        return (
            <nav ref={navRef} aria-label={field.label} className="imcrm-relative imcrm-flex imcrm-w-full imcrm-min-w-0 imcrm-overflow-x-auto" data-stages="chevron">
                <ol className="imcrm-flex imcrm-w-full imcrm-min-w-max">
                    {opts.map((o, i) => {
                        const done = idx >= 0 && i < idx;
                        const active = i === idx;
                        const first = i === 0;
                        return (
                            <li key={o.value} className="imcrm-min-w-max imcrm-flex-1 imcrm-basis-[112px]" style={first ? undefined : { marginLeft: -9 }}>
                                <button
                                    type="button"
                                    disabled={!editable}
                                    onClick={() => pick(active, o.value)}
                                    className={cn(
                                        'imcrm-flex imcrm-h-9 imcrm-w-full imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-pr-4 imcrm-text-[12.5px] imcrm-transition-[filter]',
                                        first ? 'imcrm-pl-3' : 'imcrm-pl-6',
                                        editable && 'hover:imcrm-brightness-95',
                                        active ? 'imcrm-font-semibold' : done ? 'imcrm-font-medium' : 'imcrm-text-muted-foreground',
                                    )}
                                    style={{
                                        clipPath: first
                                            ? 'polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%)'
                                            : 'polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%)',
                                        borderRadius: first ? '8px 0 0 8px' : undefined,
                                        background: active ? accent : done ? `color-mix(in srgb, ${accent} 16%, hsl(var(--imcrm-card)))` : 'hsl(var(--imcrm-muted))',
                                        color: active ? ink : done ? `color-mix(in srgb, ${accent} 70%, hsl(var(--imcrm-foreground)))` : undefined,
                                    }}
                                    aria-current={active ? 'step' : undefined}
                                    title={titleOf(o.label)}
                                >
                                    {done && <Check className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />}
                                    <span className="imcrm-truncate">{o.label}</span>
                                </button>
                            </li>
                        );
                    })}
                </ol>
            </nav>
        );
    }

    if (shape === 'line' || shape === 'hero') {
        const hero = shape === 'hero';
        const thick = hero || style === 'spotlight';
        return (
            <nav ref={navRef} aria-label={field.label} className="imcrm-relative imcrm-flex imcrm-w-full imcrm-min-w-0 imcrm-overflow-x-auto" data-stages={shape}>
                <ol className="imcrm-flex imcrm-w-full imcrm-min-w-max imcrm-gap-1.5">
                    {opts.map((o, i) => {
                        const done = idx >= 0 && i < idx;
                        const active = i === idx;
                        const bar = hero
                            ? active
                                ? '#fff'
                                : done
                                  ? `color-mix(in srgb, ${accent} 40%, #fff)`
                                  : 'rgba(255,255,255,.18)'
                            : done || active
                              ? accent
                              : 'hsl(var(--imcrm-muted))';
                        const label = hero
                            ? { color: active ? '#fff' : done ? 'rgba(255,255,255,.78)' : 'rgba(255,255,255,.55)' }
                            : active
                              ? { color: `color-mix(in srgb, ${accent} 78%, hsl(var(--imcrm-foreground)))` }
                              : undefined;
                        return (
                            <li key={o.value} className="imcrm-min-w-max imcrm-flex-1 imcrm-basis-[76px]">
                                <button
                                    type="button"
                                    disabled={!editable}
                                    onClick={() => pick(active, o.value)}
                                    className={cn(
                                        'imcrm-flex imcrm-w-full imcrm-flex-col imcrm-items-start imcrm-gap-1.5 imcrm-rounded-md imcrm-px-1 imcrm-py-1 imcrm-text-left imcrm-transition-colors',
                                        editable && (hero ? 'hover:imcrm-bg-white/10' : 'hover:imcrm-bg-accent/60'),
                                    )}
                                    aria-current={active ? 'step' : undefined}
                                    title={titleOf(o.label)}
                                >
                                    <span className={cn('imcrm-w-full imcrm-rounded-full imcrm-transition-colors', thick ? 'imcrm-h-1.5' : 'imcrm-h-1')} style={{ background: bar, opacity: !hero && done ? 0.55 : 1 }} />
                                    <span
                                        className={cn(
                                            'imcrm-truncate imcrm-text-xs',
                                            active ? 'imcrm-font-semibold' : 'imcrm-font-medium',
                                            !hero && !active && 'imcrm-text-muted-foreground',
                                        )}
                                        style={label}
                                    >
                                        {o.label}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ol>
            </nav>
        );
    }

    return (
        <nav ref={navRef} aria-label={field.label} className="imcrm-relative imcrm-flex imcrm-w-full imcrm-min-w-0 imcrm-overflow-x-auto imcrm-rounded-lg">
            <ol className="imcrm-flex imcrm-w-full imcrm-min-w-max imcrm-gap-1">
                {opts.map((o, i) => {
                    const done = idx >= 0 && i < idx;
                    const active = i === idx;
                    return (
                        <li key={o.value} className="imcrm-min-w-max imcrm-flex-1 imcrm-basis-[92px]">
                            <button
                                type="button"
                                disabled={!editable}
                                onClick={() => pick(active, o.value)}
                                className={cn(
                                    'imcrm-group/stage imcrm-flex imcrm-w-full imcrm-flex-col imcrm-items-start imcrm-gap-1 imcrm-rounded-md imcrm-px-2.5 imcrm-text-left imcrm-transition-colors',
                                    compact ? 'imcrm-py-1.5' : 'imcrm-py-2',
                                    editable && 'hover:imcrm-bg-accent',
                                    active && 'imcrm-bg-card imcrm-shadow-imcrm-sm imcrm-ring-1 imcrm-ring-border',
                                )}
                                aria-current={active ? 'step' : undefined}
                                title={titleOf(o.label)}
                            >
                                <span
                                    className="imcrm-h-1.5 imcrm-w-full imcrm-rounded-full imcrm-transition-colors"
                                    style={{ background: done || active ? accent : 'hsl(var(--imcrm-muted))', opacity: done ? 0.55 : 1 }}
                                />
                                <span
                                    className={cn(
                                        'imcrm-truncate imcrm-text-xs',
                                        active ? 'imcrm-font-semibold imcrm-text-foreground' : 'imcrm-text-muted-foreground',
                                    )}
                                >
                                    {o.label}
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

// ── Gráficos ─────────────────────────────────────────────────────────────

/** Lista de la que leen los datos de una fuente (la necesitan los gráficos para colores y etiquetas). */
export function useSourceListId(source: LayoutDataSource | undefined, blockId?: string): number {
    const ctx = useLayoutCtx();
    // El portal no puede consultar el admin: el servidor ya dijo de qué lista lee cada bloque.
    const known = blockId !== undefined ? ctx.blockLists?.[blockId] : undefined;
    // (el editor del portal sí puede: corre con la sesión del equipo).
    const paths = useRelationPaths(source?.kind === 'related' && (ctx.mode !== 'portal' || ctx.preview) ? ctx.list.id : undefined);
    return useMemo(() => {
        if (known !== undefined) return known;
        if (!source) return 0;
        if (source.kind === 'list') return source.list_id;
        if (source.kind === 'record') return ctx.list.id;
        const own = ctx.fieldsById.get(source.field_id);
        if (own && source.direction !== 'reverse') return Number((own.config as { target_list_id?: unknown }).target_list_id ?? 0);
        if (own) return ctx.list.id;
        const p = (paths.data ?? []).find((x) => x.relation_field_id === source.field_id);
        return p ? p.list_id : 0;
    }, [known, source, ctx.fieldsById, ctx.list.id, paths.data]);
}

const CHART_HEIGHT: Record<string, number> = { kpi: 118, gauge: 190, stat_delta: 118, table: 300, bar: 280, pie: 280, line: 260, area: 260, funnel: 260 };

function ChartBlock({ block }: { block: LayoutBlock }): JSX.Element {
    const source = block.config.source as LayoutDataSource | undefined;
    const listId = useSourceListId(source, block.id);
    const kind = layoutChartKindSchema.catch('kpi').parse(block.config.kind);
    const spec: WidgetSpec = {
        id: block.id,
        type: CHART_KIND_WIDGET[kind] as WidgetSpec['type'],
        list_id: listId,
        title: block.title ?? '',
        config: block.config,
        layout: { x: 0, y: 0, w: 12, h: 4 },
    };
    return (
        <div className="imcrm-flex imcrm-flex-col" style={{ height: CHART_HEIGHT[kind] ?? 260 }}>
            <Suspense fallback={<div className="imcrm-h-full imcrm-w-full imcrm-animate-pulse imcrm-rounded-md imcrm-bg-muted/50" />}>
                <WidgetRenderer dashboardId={0} widget={spec} />
            </Suspense>
        </div>
    );
}

// ── Contenido ────────────────────────────────────────────────────────────

function HeadingBlock({ text, level, subtitle }: { text: string; level: number; subtitle?: string }): JSX.Element {
    const cls = level <= 1 ? 'imcrm-text-2xl' : level === 2 ? 'imcrm-text-lg' : 'imcrm-text-base';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-0.5 imcrm-pt-2">
            <h2 className={cn(cls, 'imcrm-font-semibold imcrm-tracking-tight imcrm-text-foreground')}>{text}</h2>
            {subtitle && <p className="imcrm-text-sm imcrm-text-muted-foreground">{subtitle}</p>}
        </div>
    );
}

function TextBlock({ block }: { block: LayoutBlock }): JSX.Element {
    const ctx = useLayoutCtx();
    const c = block.config;
    let raw = typeof c.content === 'string' ? c.content : '';
    if (c.source === 'field') {
        const f = ctx.fieldsById.get(Number(c.field_id));
        const v = f ? ctx.values[f.slug] : undefined;
        raw = typeof v === 'string' ? v : '';
    }
    if (raw === '') return <p className="imcrm-text-sm imcrm-italic imcrm-text-muted-foreground">{__('Sin contenido.')}</p>;
    return (
        <div
            className="imcrm-prose-sm imcrm-text-sm imcrm-leading-relaxed imcrm-text-foreground"
            // renderMarkdown escapa el HTML antes de aplicar el formato.
            dangerouslySetInnerHTML={{ __html: renderMarkdown(raw) }}
        />
    );
}

const NOTICE_TONES: Record<string, { icon: typeof Info; cls: string }> = {
    info: { icon: Info, cls: 'imcrm-border-sky-500/25 imcrm-bg-sky-500/10 imcrm-text-sky-900 dark:imcrm-text-sky-200' },
    success: { icon: CircleCheck, cls: 'imcrm-border-emerald-500/25 imcrm-bg-emerald-500/10 imcrm-text-emerald-900 dark:imcrm-text-emerald-200' },
    warning: { icon: TriangleAlert, cls: 'imcrm-border-amber-500/30 imcrm-bg-amber-500/10 imcrm-text-amber-900 dark:imcrm-text-amber-200' },
    tip: { icon: Lightbulb, cls: 'imcrm-border-violet-500/25 imcrm-bg-violet-500/10 imcrm-text-violet-900 dark:imcrm-text-violet-200' },
};

function NoticeBlock({ tone, text, title }: { tone: string; text: string; title?: string }): JSX.Element {
    const t = NOTICE_TONES[tone] ?? NOTICE_TONES.info!;
    const Icon = t.icon;
    return (
        <div className={cn('imcrm-flex imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-px-4 imcrm-py-3', t.cls)} role="note">
            <Icon className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-0.5 imcrm-text-sm">
                {title && <strong className="imcrm-font-semibold">{title}</strong>}
                <span className="imcrm-whitespace-pre-wrap">{text}</span>
            </div>
        </div>
    );
}

function DividerBlock({ label }: { label?: string }): JSX.Element {
    if (!label) return <hr className="imcrm-my-1 imcrm-border-border" />;
    return (
        <div className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-py-1">
            <span className="imcrm-text-[11px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">{label}</span>
            <span className="imcrm-h-px imcrm-flex-1 imcrm-bg-border" />
        </div>
    );
}

function ButtonBlock({ block }: { block: LayoutBlock }): JSX.Element {
    const ctx = useLayoutCtx();
    const c = block.config;
    let target = typeof c.target === 'string' ? c.target : '';
    if (c.target_source === 'field') {
        const f = ctx.fieldsById.get(Number(c.target_field_id));
        const v = f ? ctx.values[f.slug] : undefined;
        target = typeof v === 'string' ? v : '';
    }
    const action = String(c.action ?? 'url');
    // SEC — el destino puede venir de un campo (lo escribe un cliente o un formulario):
    // sólo http(s), mailto, tel o rutas; un `javascript:` queda inerte.
    const raw = action === 'mailto' ? `mailto:${target}` : action === 'tel' ? `tel:${target}` : target;
    const href = raw ? sanitizeHref(raw) : '';
    const label = String(c.label ?? __('Abrir'));
    const variant = String(c.variant ?? 'default');
    const cls = cn(
        'imcrm-inline-flex imcrm-items-center imcrm-justify-center imcrm-gap-2 imcrm-rounded-md imcrm-px-4 imcrm-py-2 imcrm-text-sm imcrm-font-semibold imcrm-transition-colors',
        variant === 'outline' ? 'imcrm-border imcrm-border-border imcrm-bg-card imcrm-text-foreground hover:imcrm-bg-accent' : 'imcrm-text-white hover:imcrm-opacity-90',
        target === '' && 'imcrm-pointer-events-none imcrm-opacity-50',
    );
    const style = variant === 'outline' ? undefined : { background: ctx.theme.accent };
    if (action === 'copy') {
        return (
            <button type="button" className={cls} style={style} onClick={() => void copyText(target).catch(() => undefined)}>
                {label}
            </button>
        );
    }
    return (
        <a href={href || undefined} target={action === 'url' ? '_blank' : undefined} rel="noreferrer" className={cls} style={style}>
            {label}
            {action === 'url' && <ExternalLink className="imcrm-h-3.5 imcrm-w-3.5 imcrm-opacity-80" />}
        </a>
    );
}

function EmbedBlock({ block }: { block: LayoutBlock }): JSX.Element {
    const ctx = useLayoutCtx();
    const c = block.config;
    let url = typeof c.url === 'string' ? c.url : '';
    if (c.source === 'field') {
        const f = ctx.fieldsById.get(Number(c.field_id));
        const v = f ? ctx.values[f.slug] : undefined;
        url = typeof v === 'string' ? v : '';
    }
    const embed = resolveEmbed(url);
    if (!embed) {
        return (
            <p className="imcrm-text-sm imcrm-text-muted-foreground">
                {url ? __('Ese enlace no se puede insertar (YouTube, Vimeo, Loom, Figma o Google Drive).') : __('Sin enlace para insertar.')}
            </p>
        );
    }
    return (
        <div className="imcrm-relative imcrm-w-full imcrm-overflow-hidden imcrm-rounded-lg" style={{ aspectRatio: '16 / 9', background: tint(ctx.theme.accent, 8) }}>
            <iframe
                src={embed.src}
                title={block.title ?? embed.provider}
                sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
                allow="fullscreen; picture-in-picture"
                loading="lazy"
                className="imcrm-absolute imcrm-inset-0 imcrm-h-full imcrm-w-full imcrm-border-0"
            />
        </div>
    );
}

/** El borrador vive en la ficha; en la vista previa del editor no hay nada que guardar. */
function DescriptionBlock({ ctx }: { ctx: LayoutCtx }): JSX.Element {
    const idle = useDescriptionDraft(ctx.list.slug, ctx.record.id);
    return (
        <RecordDescription
            listKey={ctx.list.slug}
            listSlug={ctx.list.slug}
            recordId={ctx.record.id}
            editable={ctx.canEdit && !ctx.preview}
            heading="block"
            draft={ctx.description ?? idle}
        />
    );
}
