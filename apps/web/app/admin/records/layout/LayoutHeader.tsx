import type { CSSProperties, ReactNode } from 'react';
import { formatElapsed, isDataField, pickStatusField, statusOptionsOf, type LayoutHeader as HeaderSpec, type RecordStatusTime } from '@imagina-base/shared';

import { CompactFieldRow } from '@/admin/records/crm/CompactFieldRow';
import { FieldHistoryButton } from '@/admin/records/history/FieldHistory';
import { PresenceMark } from '@/admin/records/presence/PresenceMark';
import { useEditPresence } from '@/admin/records/presence/RecordPresence';
import { RecordTitleInput } from '@/admin/records/RecordTitleInput';
import { renderCellValue } from '@/admin/records/renderCellValue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { fieldIconOf } from '@/lib/fieldTypeIcons';
import { __, sprintf } from '@/lib/i18n';
import { formatDateTimeStr } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { fieldEditable, useLayoutCtx } from './LayoutContext';
import { useRecordView } from '@/hooks/useRecordView';
import { StagesBlock } from './LayoutBlocks';
import { tint } from './layoutTheme';
import { formatFieldValueText } from './FieldDisplay';

/**
 * v0.1.230 — Cabecera de la ficha: portada con el acento, avatar, título
 * editable (el campo de título de la lista), una línea de contexto, las
 * propiedades clave como chips editables y, si la plantilla lo pide, las
 * ETAPAS del proceso (un select) clickeables.
 *
 * v0.1.517 (ADR-S122) — cada estilo de la ficha arma la suya con las mismas
 * piezas: «Limpia» sin caja, «Ejecutiva» en tarjeta con la ruta de etapas,
 * «Destacada» con portada oscura y la cifra clave, «Clásico» la de siempre.
 */
export function LayoutHeader({ header }: { header: HeaderSpec }): JSX.Element {
    const ctx = useLayoutCtx();
    const titleField =
        (header.title_field_id ? ctx.fieldsById.get(header.title_field_id) : undefined) ??
        ctx.fields.find((f) => f.is_primary) ??
        ctx.fields.find((f) => f.type === 'text');
    const titleValue = titleField ? ctx.values[titleField.slug] : undefined;
    const titleText = typeof titleValue === 'string' && titleValue !== '' ? titleValue : sprintf(__('Registro #%d'), ctx.record.id);
    const subtitle = header.subtitle_field_ids.map((id) => ctx.fieldsById.get(id)).filter((f): f is FieldEntity => f !== undefined);
    const chips = header.chip_field_ids.map((id) => ctx.fieldsById.get(id)).filter((f): f is FieldEntity => f !== undefined);
    // v0.1.506 (A18) — desde cuándo está en el estado actual (y lo que pasó en
    // cada uno, al pasar el puntero). Sale del bundle de la ficha (ya cargado).
    const view = useRecordView(ctx.list.id, ctx.record.id, ctx.mode !== 'portal' && !ctx.preview);
    const statusSince = statusSinceOf(view.data?.status_time ?? null, ctx.fields, ctx.values);
    const titleEditable = titleField !== undefined && fieldEditable(ctx, titleField);
    const parts: HeaderParts = {
        header,
        title: (className: string) => (
            <RecordTitleInput
                field={titleField}
                value={titleValue}
                onChange={(next) => titleField && ctx.setValue(titleField.slug, next)}
                fallback={titleText}
                editable={titleEditable}
                className={cn('imcrm-lay-title imcrm-min-w-0 imcrm-flex-1', className)}
            />
        ),
        titleText,
        subtitle,
        chips,
        statusSince,
    };
    switch (ctx.theme.style) {
        case 'clean':
            return <CleanHeader {...parts} />;
        case 'executive':
            return <ExecutiveHeader {...parts} />;
        case 'spotlight':
            return <SpotlightHeader {...parts} />;
        default:
            return <ClassicHeader {...parts} />;
    }
}

interface HeaderParts {
    header: HeaderSpec;
    title: (className: string) => JSX.Element;
    titleText: string;
    subtitle: FieldEntity[];
    chips: FieldEntity[];
    statusSince: { text: string; title: string } | null;
}

function ClassicHeader({ header, title, titleText, subtitle, chips, statusSince }: HeaderParts): JSX.Element {
    const ctx = useLayoutCtx();
    const cover = header.cover ?? { kind: 'gradient' as const };
    const accent = cover.color ?? ctx.theme.accent;
    const coverStyle =
        cover.kind === 'none'
            ? undefined
            : cover.kind === 'image' && coverImage(ctx, cover)
              ? { backgroundImage: `url("${coverImage(ctx, cover)}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
              : cover.kind === 'color'
                ? { background: accent }
                : // v0.1.234 — un velo del acento, no un bloque de color: la portada
                  // acompaña al título en vez de competir con él.
                  { background: `linear-gradient(115deg, ${tint(accent, 55)} 0%, ${tint(accent, 26)} 50%, ${tint(accent, 8)} 100%)` };
    const avatar = header.avatar ?? { kind: 'initials' as const };

    return (
        <header
            className="imcrm-overflow-hidden imcrm-border imcrm-border-border/80 imcrm-bg-card imcrm-shadow-imcrm-sm"
            style={{ borderRadius: ctx.theme.radius }}
            data-testid="imcrm-layout-header"
            data-header-style="classic"
        >
            {coverStyle && <div className={cover.kind === 'image' ? 'imcrm-h-28 sm:imcrm-h-32' : 'imcrm-h-14 sm:imcrm-h-16'} style={coverStyle} aria-hidden />}
            <div className={cn('imcrm-flex imcrm-flex-col imcrm-gap-4 imcrm-px-5 imcrm-pb-4', coverStyle ? 'imcrm-pt-0' : 'imcrm-pt-5')}>
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-start imcrm-gap-x-4 imcrm-gap-y-2">
                    {avatar.kind !== 'none' && (
                        <span
                            className={cn(
                                'imcrm-flex imcrm-h-14 imcrm-w-14 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-overflow-hidden imcrm-rounded-xl imcrm-text-lg imcrm-font-semibold imcrm-shadow-imcrm-sm imcrm-ring-4 imcrm-ring-card',
                                coverStyle && 'imcrm--mt-7',
                            )}
                            // Sobre el primario del tema, su tinta (en oscuro el primario es claro).
                            style={{ background: accent, color: cover.color || ctx.theme.accent.startsWith('#') ? '#fff' : 'hsl(var(--imcrm-primary-foreground))' }}
                            aria-hidden
                        >
                            {avatarImage(ctx, avatar) ? (
                                <img src={avatarImage(ctx, avatar)} alt="" className="imcrm-h-full imcrm-w-full imcrm-object-cover" />
                            ) : (
                                initials(titleText)
                            )}
                        </span>
                    )}
                    <div className={cn('imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-0.5', coverStyle ? 'imcrm-pt-2.5' : 'imcrm-pt-1')}>
                        <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2">
                            {title('')}
                            {ctx.mode !== 'portal' && <IdBadge />}
                        </div>
                        <SubtitleLine fields={subtitle} className="imcrm-text-sm imcrm-text-muted-foreground" />
                    </div>
                    {header.show_meta !== false && <HeaderMeta statusSince={statusSince} />}
                </div>
                {header.stages_field_id && (
                    <div className="imcrm-rounded-lg imcrm-bg-muted/50 imcrm-p-1" data-testid="imcrm-layout-stages">
                        <StagesBlock fieldId={header.stages_field_id} compact />
                    </div>
                )}
                {chips.length > 0 && (
                    <div className="imcrm-lay-props imcrm--mx-2 imcrm-border-t imcrm-border-border/70 imcrm-pt-3" data-testid="imcrm-layout-chips">
                        {chips.map((f) => (
                            <HeaderChip key={f.id} field={f} />
                        ))}
                    </div>
                )}
            </div>
        </header>
    );
}

/** «Limpia»: sin caja; una miga con la lista, el título grande y las etapas en línea. */
function CleanHeader({ header, title, subtitle, chips, statusSince }: HeaderParts): JSX.Element {
    const ctx = useLayoutCtx();
    const avatar = header.avatar ?? { kind: 'initials' as const };
    const photo = avatarImage(ctx, avatar);
    return (
        <header className="imcrm-flex imcrm-flex-col imcrm-gap-4 imcrm-pb-1" data-testid="imcrm-layout-header" data-header-style="clean">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-start imcrm-gap-x-4 imcrm-gap-y-2">
                {photo && <img src={photo} alt="" className="imcrm-h-14 imcrm-w-14 imcrm-shrink-0 imcrm-rounded-full imcrm-object-cover" />}
                <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                    <Crumb />
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center">{title('')}</div>
                    <SubtitleLine fields={subtitle} className="imcrm-text-sm imcrm-text-muted-foreground" />
                </div>
                {header.show_meta !== false && <HeaderMeta statusSince={statusSince} />}
            </div>
            {header.stages_field_id && (
                <div data-testid="imcrm-layout-stages">
                    <StagesBlock fieldId={header.stages_field_id} variant="line" />
                </div>
            )}
            {chips.length > 0 && (
                <div className="imcrm-lay-props imcrm--mx-2" data-testid="imcrm-layout-chips">
                    {chips.map((f) => (
                        <HeaderChip key={f.id} field={f} />
                    ))}
                </div>
            )}
        </header>
    );
}

/** «Ejecutiva»: tarjeta con el ícono de la ficha, la ruta de etapas y las propiedades abajo. */
function ExecutiveHeader({ header, title, titleText, subtitle, chips, statusSince }: HeaderParts): JSX.Element {
    const ctx = useLayoutCtx();
    const avatar = header.avatar ?? { kind: 'initials' as const };
    const photo = avatarImage(ctx, avatar);
    const accent = header.cover?.color ?? ctx.theme.accent;
    return (
        <header
            className="imcrm-overflow-hidden imcrm-rounded-[12px] imcrm-border imcrm-border-border imcrm-bg-card"
            data-testid="imcrm-layout-header"
            data-header-style="executive"
        >
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-4 imcrm-p-4 sm:imcrm-p-5">
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-start imcrm-gap-x-4 imcrm-gap-y-2">
                    {avatar.kind !== 'none' && (
                        <span
                            className="imcrm-lay-exec-avatar imcrm-flex imcrm-h-[46px] imcrm-w-[46px] imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-overflow-hidden imcrm-rounded-[10px] imcrm-text-base imcrm-font-semibold"
                            style={{ background: accent, color: inkOn(ctx, header) }}
                            aria-hidden
                        >
                            {photo ? <img src={photo} alt="" className="imcrm-h-full imcrm-w-full imcrm-object-cover" /> : initials(titleText)}
                        </span>
                    )}
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-0.5">
                        <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2">
                            {title('')}
                            {ctx.mode !== 'portal' && <IdBadge />}
                        </div>
                        <SubtitleLine fields={subtitle} lead={ctx.mode === 'portal' ? undefined : ctx.list.name} className="imcrm-text-[13px] imcrm-text-muted-foreground" />
                    </div>
                    {header.show_meta !== false && <HeaderMeta statusSince={statusSince} />}
                </div>
                {header.stages_field_id && (
                    <div data-testid="imcrm-layout-stages">
                        <StagesBlock fieldId={header.stages_field_id} variant="chevron" />
                    </div>
                )}
            </div>
            {chips.length > 0 && (
                <div className="imcrm-lay-props imcrm-border-t imcrm-border-border imcrm-bg-muted/30 imcrm-px-3 imcrm-py-2.5" data-testid="imcrm-layout-chips">
                    {chips.map((f) => (
                        <HeaderChip key={f.id} field={f} />
                    ))}
                </div>
            )}
        </header>
    );
}

/** «Destacada»: portada oscura del acento con el título, la cifra clave y las etapas. */
function SpotlightHeader({ header, title, subtitle, chips, statusSince }: HeaderParts): JSX.Element {
    const ctx = useLayoutCtx();
    const figure = pickHeaderFigure(header, chips, ctx.fieldsById);
    const rest = figure ? chips.filter((f) => f.id !== figure.id) : chips;
    const cover = header.cover ?? { kind: 'gradient' as const };
    const base = cover.color ?? ctx.theme.accent;
    const img = cover.kind === 'image' ? coverImage(ctx, cover) : undefined;
    const dark = `color-mix(in srgb, ${base} 42%, #031318)`;
    const heroStyle = img
        ? { backgroundImage: `linear-gradient(180deg, rgba(3,19,24,.55), rgba(3,19,24,.82)), url("${img}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
        : { background: `radial-gradient(120% 140% at 100% 0%, color-mix(in srgb, ${base} 30%, transparent) 0%, transparent 55%), ${dark}` };
    const avatar = header.avatar ?? { kind: 'initials' as const };
    const photo = avatarImage(ctx, avatar);
    return (
        <header className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="imcrm-layout-header" data-header-style="spotlight">
            <div className="imcrm-lay-hero imcrm-relative imcrm-overflow-hidden imcrm-rounded-[22px] imcrm-px-5 imcrm-py-6 imcrm-text-white sm:imcrm-px-8 sm:imcrm-py-7" style={heroStyle}>
                <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-3">
                    <Crumb onDark />
                    {header.show_meta !== false && <HeaderMeta statusSince={statusSince} onDark />}
                </div>
                <div className="imcrm-mt-2 imcrm-flex imcrm-flex-wrap imcrm-items-end imcrm-justify-between imcrm-gap-x-6 imcrm-gap-y-4">
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-gap-4" style={{ minWidth: 'min(100%, 240px)' }}>
                        {photo && <img src={photo} alt="" className="imcrm-h-16 imcrm-w-16 imcrm-shrink-0 imcrm-rounded-2xl imcrm-object-cover imcrm-ring-2 imcrm-ring-white/30" />}
                        <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1.5">
                            <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center">{title('imcrm-lay-heading')}</div>
                            <SubtitleLine fields={subtitle} className="imcrm-text-sm" style={{ color: 'rgba(255,255,255,.78)' }} />
                        </div>
                    </div>
                    {figure && <HeroFigure field={figure} />}
                </div>
                {header.stages_field_id && (
                    <div className="imcrm-mt-6" data-testid="imcrm-layout-stages">
                        <StagesBlock fieldId={header.stages_field_id} variant="hero" />
                    </div>
                )}
            </div>
            {rest.length > 0 && (
                <div className="imcrm-lay-props imcrm-lay-soft imcrm-rounded-[18px] imcrm-px-2 imcrm-py-2" data-testid="imcrm-layout-chips">
                    {rest.map((f) => (
                        <HeaderChip key={f.id} field={f} />
                    ))}
                </div>
            )}
        </header>
    );
}

/** Los tipos que pueden ser la cifra destacada (los que se leen como un número). */
export function isFigureField(f: FieldEntity): boolean {
    return ['currency', 'number', 'percent', 'rollup', 'computed', 'duration', 'time_tracked'].includes(f.type);
}

/** La cifra de la portada: la elegida, o la primera propiedad clave numérica; null = ninguna. */
export function pickHeaderFigure(header: HeaderSpec, chips: FieldEntity[], fieldsById: Map<number, FieldEntity>): FieldEntity | null {
    const id = header.figure_field_id;
    if (id === null) return null;
    if (id !== undefined) return fieldsById.get(id) ?? null;
    return chips.find(isFigureField) ?? null;
}

/** La cifra grande de «Destacada»: se edita como las propiedades clave. */
function HeroFigure({ field }: { field: FieldEntity }): JSX.Element {
    const ctx = useLayoutCtx();
    const value = ctx.values[field.slug];
    const empty = isEmpty(value);
    const inner = (
        <>
            <span className="imcrm-block imcrm-text-xs imcrm-font-medium" style={{ color: 'rgba(255,255,255,.7)' }}>
                {field.label}
            </span>
            <span className="imcrm-lay-heading imcrm-block imcrm-text-[34px] imcrm-font-bold imcrm-leading-none imcrm-tracking-tight imcrm-tabular-nums sm:imcrm-text-[40px]" data-testid="imcrm-layout-figure">
                {empty ? '—' : formatFieldValueText(field, value)}
            </span>
        </>
    );
    return (
        <FieldPopover field={field} className="imcrm-flex imcrm-shrink-0 imcrm-flex-col imcrm-items-start imcrm-gap-1.5 imcrm-rounded-xl imcrm-px-2 imcrm-py-1 imcrm-text-left sm:imcrm-items-end sm:imcrm-text-right" hover="hover:imcrm-bg-white/10">
            {inner}
        </FieldPopover>
    );
}

/** La lista (y el #) arriba del título: dónde está uno. */
function Crumb({ onDark = false }: { onDark?: boolean }): JSX.Element | null {
    const ctx = useLayoutCtx();
    // El nombre de la lista es interno («Clientes», «Morosos»): al cliente no se le muestra.
    if (ctx.mode === 'portal') return null;
    const color = (ctx.list as { color?: string | null }).color ?? ctx.theme.accent;
    return (
        <span
            className={cn('imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-font-medium', !onDark && 'imcrm-text-muted-foreground')}
            style={onDark ? { color: 'rgba(255,255,255,.72)' } : undefined}
        >
            <span className="imcrm-h-2 imcrm-w-2 imcrm-shrink-0 imcrm-rounded-full" style={{ background: onDark ? 'rgba(255,255,255,.75)' : color }} aria-hidden />
            <span className="imcrm-truncate">{ctx.list.name}</span>
            <span className="imcrm-shrink-0 imcrm-tabular-nums">· #{ctx.record.id}</span>
        </span>
    );
}

function IdBadge(): JSX.Element {
    const ctx = useLayoutCtx();
    return (
        <span className="imcrm-lay-idbadge imcrm-shrink-0 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-px-1.5 imcrm-py-0.5 imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">
            #{ctx.record.id}
        </span>
    );
}

/** La línea bajo el título: los campos elegidos con su ícono (los vacíos no ocupan lugar). */
function SubtitleLine({ fields, lead, className, style }: { fields: FieldEntity[]; lead?: string; className?: string; style?: CSSProperties }): JSX.Element | null {
    const ctx = useLayoutCtx();
    const shown = fields.filter((f) => !isEmpty(ctx.values[f.slug]));
    if (shown.length === 0 && !lead) return null;
    return (
        <div className={cn('imcrm-flex imcrm-min-w-0 imcrm-flex-wrap imcrm-items-center imcrm-gap-x-4 imcrm-gap-y-0.5', className)} style={style}>
            {lead && <span className="imcrm-truncate imcrm-font-medium">{lead}</span>}
            {shown.map((f) => {
                const Icon = fieldIconOf(f);
                return (
                    <span key={f.id} className="imcrm-inline-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5" title={f.label}>
                        <Icon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-opacity-70" aria-hidden />
                        <span className="imcrm-truncate">{renderCellValue(f, ctx.values[f.slug])}</span>
                    </span>
                );
            })}
        </div>
    );
}

/** Creado / actualizado / «En X hace…» (sólo con lugar: ver `.imcrm-lay-meta`). */
function HeaderMeta({ statusSince, onDark = false }: { statusSince: { text: string; title: string } | null; onDark?: boolean }): JSX.Element {
    const ctx = useLayoutCtx();
    if (onDark) {
        return (
            <p
                className="imcrm-lay-meta imcrm-shrink-0 imcrm-truncate imcrm-text-right imcrm-text-[11px]"
                style={{ color: 'rgba(255,255,255,.6)' }}
                title={`${__('Creado')} ${formatDateTimeStr(ctx.record.created_at)}`}
            >
                {__('Actualizado')} {formatDateTimeStr(ctx.record.updated_at)}
                {statusSince && (
                    <span title={statusSince.title} data-testid="imcrm-layout-status-since">
                        {' · '}
                        {statusSince.text}
                    </span>
                )}
            </p>
        );
    }
    return (
        <p className="imcrm-lay-meta imcrm-shrink-0 imcrm-self-end imcrm-text-right imcrm-text-[11px] imcrm-leading-relaxed imcrm-text-muted-foreground">
            {__('Creado')} {formatDateTimeStr(ctx.record.created_at)}
            <br />
            {__('Actualizado')} {formatDateTimeStr(ctx.record.updated_at)}
            {statusSince && (
                <>
                    <br />
                    <span title={statusSince.title} data-testid="imcrm-layout-status-since">
                        {statusSince.text}
                    </span>
                </>
            )}
        </p>
    );
}

/** La tinta sobre el acento (en oscuro el primario del tema es claro). */
function inkOn(ctx: ReturnType<typeof useLayoutCtx>, header: HeaderSpec): string {
    return header.cover?.color || ctx.theme.accent.startsWith('#') ? '#fff' : 'hsl(var(--imcrm-primary-foreground))';
}

/**
 * Una propiedad clave: etiqueta chica arriba, valor abajo (como las
 * propiedades de una tarea de ClickUp o Linear). Click → editarla ahí mismo.
 */
function HeaderChip({ field }: { field: FieldEntity }): JSX.Element {
    const ctx = useLayoutCtx();
    const Icon = fieldIconOf(field);
    const value = ctx.values[field.slug];
    const editable = fieldEditable(ctx, field);
    const inner = (
        <>
            <span className="imcrm-flex imcrm-min-w-0 imcrm-max-w-full imcrm-items-center imcrm-gap-1.5 imcrm-text-[11px] imcrm-text-muted-foreground">
                <Icon className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0" aria-hidden />
                <span className="imcrm-truncate">{field.label}</span>
            </span>
            <span className="imcrm-flex imcrm-min-h-[22px] imcrm-min-w-0 imcrm-max-w-full imcrm-items-center imcrm-truncate imcrm-text-[13px] imcrm-font-medium imcrm-text-foreground">
                {isEmpty(value) ? <span className="imcrm-font-normal imcrm-text-muted-foreground">{editable ? __('Agregar') : '—'}</span> : renderCellValue(field, value)}
            </span>
        </>
    );
    const cls = 'imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-items-start imcrm-gap-1 imcrm-rounded-md imcrm-px-2 imcrm-py-1.5 imcrm-text-left';
    return (
        <FieldPopover field={field} className={cls}>
            {inner}
        </FieldPopover>
    );
}

/** Quién lo está editando, en la esquina del dato (no mueve nada). */
const MARK_AT = 'imcrm-absolute imcrm-right-1 imcrm-top-1';

/**
 * Un dato de la cabecera que se edita ahí mismo (click → el control en una
 * ventanita). Quien no puede editarlo lo ve igual, con su historial.
 */
function FieldPopover({ field, className, hover = 'hover:imcrm-bg-accent', children }: { field: FieldEntity; className: string; hover?: string; children: ReactNode }): JSX.Element {
    const ctx = useLayoutCtx();
    const value = ctx.values[field.slug];
    const editable = fieldEditable(ctx, field);
    const { others, setEditing } = useEditPresence(ctx.mode === 'portal' || ctx.preview ? undefined : field.id);
    if (!editable) {
        // v0.1.291 — quien sólo mira igual puede ver el historial del campo.
        const withHistory = ctx.mode !== 'portal' && !ctx.preview && isDataField(field.type);
        return (
            <div className={cn(className, 'imcrm-relative', withHistory && 'imcrm-group imcrm-pr-7')}>
                {children}
                <PresenceMark people={others} className={cn(MARK_AT, withHistory && 'imcrm-right-7')} />
                {withHistory && (
                    <FieldHistoryButton
                        listId={ctx.list.id}
                        recordId={ctx.record.id}
                        field={field}
                        currentValue={value}
                        canRestore={false}
                        className="imcrm-absolute imcrm-right-0.5 imcrm-top-1"
                    />
                )}
            </div>
        );
    }
    return (
        <Popover onOpenChange={setEditing}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className={cn(className, 'imcrm-relative imcrm-transition-colors focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring', hover)}
                    title={`${__('Editar')} ${field.label}`}
                >
                    {children}
                    <PresenceMark people={others} className={MARK_AT} />
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="imcrm-w-[360px] imcrm-p-1">
                <CompactFieldRow
                    field={field}
                    listId={ctx.list.id}
                    recordId={ctx.mode === 'portal' ? undefined : ctx.record.id}
                    allowCreateOptions={ctx.mode !== 'portal'}
                    value={value}
                    onChange={(v) => ctx.setValue(field.slug, v)}
                    error={ctx.errors[field.slug]}
                    history={ctx.mode === 'portal' || ctx.preview ? null : { canRestore: true }}
                />
            </PopoverContent>
        </Popover>
    );
}

function isEmpty(v: unknown): boolean {
    return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

function initials(text: string): string {
    const words = text.replace(/[#\d]+/g, '').trim().split(/\s+/).filter(Boolean);
    const letters = words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
    return letters || '#';
}

function coverImage(ctx: ReturnType<typeof useLayoutCtx>, cover: NonNullable<HeaderSpec['cover']>): string | undefined {
    if (cover.image_url) return cover.image_url;
    if (cover.image_field_id) {
        const f = ctx.fieldsById.get(cover.image_field_id);
        const v = f ? ctx.values[f.slug] : undefined;
        if (typeof v === 'string' && /^https?:\/\//.test(v)) return v;
    }
    return undefined;
}

function avatarImage(ctx: ReturnType<typeof useLayoutCtx>, avatar: NonNullable<HeaderSpec['avatar']>): string | undefined {
    if (avatar.kind !== 'image' || !avatar.field_id) return undefined;
    const f = ctx.fieldsById.get(avatar.field_id);
    const v = f ? ctx.values[f.slug] : undefined;
    return typeof v === 'string' && /^https?:\/\//.test(v) ? v : undefined;
}

/** «En «Revisión» hace 1 d» y, de título, el tiempo en cada estado. null si no aplica o quedó viejo. */
function statusSinceOf(
    st: RecordStatusTime | null,
    fields: FieldEntity[],
    values: Record<string, unknown>,
): { text: string; title: string } | null {
    const field = pickStatusField(fields);
    if (!st || !field || st.field_id !== field.id || !st.since) return null;
    const cur = st.spans.find((x) => x.current);
    if (!cur || cur.value !== values[field.slug]) return null;
    const options = statusOptionsOf(field);
    const label = (v: string): string => options.find((o) => o.value === v)?.label ?? v;
    const text = sprintf(__('En «%1$s» hace %2$s'), label(cur.value), formatElapsed(Date.now() - new Date(st.since).getTime()));
    const title = st.spans.map((x) => `${label(x.value)}: ${formatElapsed(x.current ? Math.max(x.ms, Date.now() - new Date(st.since!).getTime()) : x.ms, true)}`).join(' · ');
    return { text, title: `${__('Tiempo en cada estado')} — ${title}` };
}
