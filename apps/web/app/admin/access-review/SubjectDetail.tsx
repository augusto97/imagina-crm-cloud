import { useState } from 'react';
import { Link } from 'react-router';
import { Check, ChevronDown, Eye, ShieldCheck, SlidersHorizontal, UsersRound, X } from 'lucide-react';
import {
    CAPABILITY_GROUPS,
    LIST_ACCESS_LEVELS,
    LIST_ACCESS_LEVEL_LABELS,
    SCOPE_HINTS,
    SCOPE_LABELS,
    accessSourceText,
    listAccessLevelOf,
    type AccessReviewList,
    type AccessSubjectDetail,
    type AccessSubjectKind,
    type Capability,
    type Scope,
    type SetPersonAccessInput,
} from '@imagina-base/shared';

import { LoadError } from '@/components/LoadError';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { useAccessReach, useAccessSubject, useSetPersonAccess } from '@/hooks/useAccessReview';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { __, _n, sprintf } from '@/lib/i18n';
import { DEFAULT_LIST_ICON, listColor, listIcon } from '@/lib/listIcons';
import { loadFailed } from '@/lib/queryState';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { LastSeen, StateBadge } from './AccessState';
import { SearchBox } from './PeopleTab';
import { PreviewSheet } from './PreviewSheet';
import { filterLists, hasAccess, type MatrixFilter } from './accessView';

/** Con pocas listas, buscar estorba. */
const SEARCH_FROM = 8;

/** Una persona, un equipo o un rol: sus funciones y su acceso, lista por lista. */
export function SubjectDetail({ kind, id }: { kind: AccessSubjectKind; id: string }): JSX.Element {
    const subject = useAccessSubject(kind, id);
    if (loadFailed(subject)) return <LoadError query={subject} title={__('No se pudo cargar')} goneTitle={__('Ya no está en la empresa')} />;
    if (!subject.data) return <div className="imcrm-h-64 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />;
    return <Detail detail={subject.data} />;
}

function Detail({ detail }: { detail: AccessSubjectDetail }): JSX.Element {
    const userId = detail.person?.user_id ?? null;
    const reach = useAccessReach(userId);
    const reachOf = new Map((reach.data?.lists ?? []).map((l) => [l.list_id, l]));
    const [q, setQ] = useState('');
    const [only, setOnly] = useState<MatrixFilter>('all');
    const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
    const [previewing, setPreviewing] = useState<AccessReviewList | null>(null);
    const access = useChangeAccess(detail);
    const cards = useMediaQuery('(max-width: 767px)');

    const shown = filterLists(detail.lists, q, only);
    const seen = detail.lists.filter(hasAccess).length;
    const toggle = (ids: number[], on: boolean): void =>
        setPicked((prev) => {
            const next = new Set(prev);
            for (const i of ids) if (on) next.add(i);
            else next.delete(i);
            return next;
        });
    const change = async (lists: AccessReviewList[], to: SetPersonAccessInput['access']): Promise<void> => {
        if (await access.change(lists, to)) setPicked(new Set());
    };
    const row = (list: AccessReviewList): RowProps => ({
        list,
        reach: reachOf.get(list.list_id),
        editable: detail.editable,
        picked: picked.has(list.list_id),
        onPick: (on) => toggle([list.list_id], on),
        onPreview: userId !== null && hasAccess(list) ? () => setPreviewing(list) : null,
        onChange: (to) => void change([list], to),
        busy: access.busy,
    });
    const selected = detail.lists.filter((l) => picked.has(l.list_id));

    return (
        <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-4" data-testid="access-subject">
            <Header detail={detail} seen={seen} />
            {detail.capabilities && !detail.full_access && detail.person?.role !== 'guest' && <Functions have={detail.capabilities} />}

            {detail.lists.length > SEARCH_FROM && (
                <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-2">
                    <SearchBox value={q} onChange={setQ} label={__('Buscar una lista')} className="imcrm-flex-1 imcrm-basis-56" />
                    <Select value={only} onChange={(e) => setOnly(e.target.value as MatrixFilter)} aria-label={__('Qué listas mostrar')} className="imcrm-w-auto max-sm:imcrm-w-full">
                        <option value="all">{sprintf(__('Todas las listas (%d)'), detail.lists.length)}</option>
                        <option value="visible">{sprintf(__('Sólo las que ve (%d)'), seen)}</option>
                        <option value="exceptions">{__('Con excepciones o campos limitados')}</option>
                    </Select>
                </div>
            )}

            {shown.length === 0 && <p className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-4 imcrm-py-6 imcrm-text-center imcrm-text-sm imcrm-text-muted-foreground">{detail.lists.length === 0 ? __('Todavía no hay listas que revisar.') : __('Ninguna lista coincide.')}</p>}

            {shown.length > 0 && cards && (
                <ul className="imcrm-flex imcrm-flex-col imcrm-gap-2" data-testid="access-matrix-cards" data-tour="access-matrix">
                    {shown.map((l) => (
                        <ListCard key={l.list_id} {...row(l)} />
                    ))}
                </ul>
            )}
            {shown.length > 0 && !cards && (
                <div className="imcrm-overflow-x-auto imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card" data-tour="access-matrix">
                    <table className="imcrm-w-full imcrm-border-collapse imcrm-text-sm" data-testid="access-matrix">
                        <thead>
                            <tr className="imcrm-border-b imcrm-border-border imcrm-text-left imcrm-text-xs imcrm-text-muted-foreground [&>th]:imcrm-h-9 [&>th]:imcrm-px-3 [&>th]:imcrm-font-medium">
                                {detail.editable && (
                                    <th className="imcrm-w-8 !imcrm-pr-0">
                                        <input
                                            type="checkbox"
                                            className="imcrm-h-4 imcrm-w-4 imcrm-align-middle imcrm-accent-primary"
                                            aria-label={__('Elegir todas las listas que se ven')}
                                            checked={shown.every((l) => picked.has(l.list_id))}
                                            onChange={(e) => toggle(shown.map((l) => l.list_id), e.target.checked)}
                                        />
                                    </th>
                                )}
                                <th>{__('Lista')}</th>
                                <th>{__('Ve')}</th>
                                <th>{__('Crea')}</th>
                                <th>{__('Edita')}</th>
                                <th>{__('Elimina')}</th>
                                <th>{__('Por qué')}</th>
                                <th>
                                    <span className="imcrm-sr-only">{__('Acciones')}</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody className="imcrm-divide-y imcrm-divide-border">
                            {shown.map((l) => (
                                <ListRow key={l.list_id} {...row(l)} />
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {selected.length > 0 && (
                <div role="region" aria-label={__('Listas elegidas')} className="imcrm-sticky imcrm-bottom-3 imcrm-z-10 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-popover imcrm-p-2 imcrm-pl-4 imcrm-shadow-imcrm-lg" data-testid="access-bulk">
                    <span className="imcrm-mr-2 imcrm-text-sm max-sm:imcrm-flex-1" aria-live="polite">
                        {sprintf(_n('%d lista elegida', '%d listas elegidas', selected.length), selected.length)}
                    </span>
                    <Button variant="ghost" size="sm" className="max-sm:imcrm-h-10" onClick={() => setPicked(new Set())}>
                        {__('Cancelar')}
                    </Button>
                    <LevelMenu label={__('Cambiar acceso')} busy={access.busy} onChange={(to) => void change(selected, to)} canInherit={selected.some((l) => l.source.kind === 'person')} />
                </div>
            )}
            {previewing && userId !== null && <PreviewSheet userId={userId} personName={detail.name} list={previewing} onClose={() => setPreviewing(null)} />}
        </div>
    );
}

function Header({ detail, seen }: { detail: AccessSubjectDetail; seen: number }): JSX.Element {
    const p = detail.person;
    const guest = p?.role === 'guest';
    const summary = detail.full_access
        ? __('Administra la empresa: ve y hace todo, en todas las listas. Para recortarle el acceso, cámbiale el rol en Miembros.')
        : detail.kind === 'team'
          ? __('Lo que este equipo le da a su gente. Donde el equipo no tiene acceso propio, decide el rol de cada persona.')
          : guest
            ? __('Persona de afuera: sólo ve lo que le compartieron.')
            : seen === detail.lists.length
              ? sprintf(__('Ve todas las listas de la empresa (%d).'), seen)
              : sprintf(__('Ve %1$d de las %2$d listas de la empresa.'), seen, detail.lists.length);
    return (
        <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
            {p ? (
                <Avatar name={p.name} />
            ) : (
                <span className="imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted imcrm-text-foreground/70 imcrm-ring-1 imcrm-ring-border">
                    {detail.kind === 'team' ? <UsersRound className="imcrm-h-4 imcrm-w-4" aria-hidden /> : <ShieldCheck className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                </span>
            )}
            <div className="imcrm-min-w-0 imcrm-flex-1">
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                    <h2 className="imcrm-text-base imcrm-font-semibold">{detail.name}</h2>
                    {p && <Badge variant="secondary">{p.role_name}</Badge>}
                    {p?.teams.map((t) => (
                        <Badge key={t.id} variant="outline">
                            {t.name}
                        </Badge>
                    ))}
                    {p && <StateBadge state={p.state} />}
                    {p?.via_agency && <Badge variant="info">{__('Equipo de la agencia')}</Badge>}
                </div>
                <p className="imcrm-break-words imcrm-text-xs imcrm-text-muted-foreground">
                    {p ? (
                        <>
                            {p.email} · <LastSeen {...p} />
                        </>
                    ) : (
                        sprintf(_n('%d persona', '%d personas', detail.member_count ?? 0), detail.member_count ?? 0)
                    )}
                </p>
                <p className="imcrm-mt-1.5 imcrm-text-sm" data-testid="access-subject-summary">
                    {summary}{' '}
                    {guest && (
                        <Link to="/settings?s=accesos&ver=invitados" className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline">
                            {__('Cambiar lo que tiene')}
                        </Link>
                    )}
                </p>
            </div>
        </div>
    );
}

/** Lo que hace con los registros ya lo dice la matriz, lista por lista. */
const PER_LIST: ReadonlySet<Capability> = new Set(['view_records', 'view_own_records', 'create_records', 'edit_records', 'edit_own_records', 'delete_records', 'delete_own_records']);

/** Las funciones de la empresa: exportar, importar, armar tableros… */
function Functions({ have }: { have: readonly Capability[] }): JSX.Element {
    const [open, setOpen] = useState(false);
    const own = new Set(have);
    const items = CAPABILITY_GROUPS.flatMap((g) => g.items).filter((i) => !PER_LIST.has(i.capability));
    const yes = items.filter((i) => own.has(i.capability));
    return (
        <section className="imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card" data-testid="access-functions">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-px-4 imcrm-py-2.5 imcrm-text-left focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring"
            >
                <span className="imcrm-min-w-0 imcrm-flex-1">
                    <span className="imcrm-block imcrm-text-sm imcrm-font-medium">{__('Funciones de la empresa')}</span>
                    <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">
                        {yes.length === 0 ? __('Ninguna') : yes.map((i) => __(i.label)).slice(0, 6).join(' · ') + (yes.length > 6 ? ` · ${sprintf(__('%d más'), yes.length - 6)}` : '')}
                    </span>
                </span>
                <ChevronDown className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-transition-transform', open && 'imcrm-rotate-180')} aria-hidden />
            </button>
            {open && (
                <div className="imcrm-border-t imcrm-border-border imcrm-px-4 imcrm-py-3">
                    <ul className="imcrm-grid imcrm-gap-x-6 imcrm-gap-y-1.5 sm:imcrm-grid-cols-2">
                        {items.map((i) => {
                            const on = own.has(i.capability);
                            return (
                                <li key={i.capability} className={cn('imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm', !on && 'imcrm-text-muted-foreground')}>
                                    {on ? <Check className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-success" aria-hidden /> : <X className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-opacity-60" aria-hidden />}
                                    {__(i.label)}
                                    <span className="imcrm-sr-only">{on ? __('(sí)') : __('(no)')}</span>
                                </li>
                            );
                        })}
                    </ul>
                    <p className="imcrm-mt-3 imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Cobrar con un link de pago puede quien edita el registro. Miembros, plan, marca y conexiones con otras apps son sólo de quien administra. Estas funciones vienen del rol: se cambian en Ajustes → Roles.')}
                    </p>
                </div>
            )}
        </section>
    );
}

// ─────────── Una lista: fila o tarjeta ───────────

interface RowProps {
    list: AccessReviewList;
    reach: { reach: number; total: number } | undefined;
    editable: boolean;
    picked: boolean;
    onPick: (on: boolean) => void;
    onPreview: (() => void) | null;
    onChange: (to: SetPersonAccessInput['access']) => void;
    busy: boolean;
}

function ListRow({ list, reach, editable, picked, onPick, onPreview, onChange, busy }: RowProps): JSX.Element {
    const unknown = list.source.kind === 'each_role';
    return (
        <tr data-testid="access-list" data-list={list.slug} className={cn('[&>td]:imcrm-px-3 [&>td]:imcrm-py-2', picked && 'imcrm-bg-primary/5')}>
            {editable && (
                <td className="!imcrm-pr-0">
                    <input type="checkbox" className="imcrm-h-4 imcrm-w-4 imcrm-align-middle imcrm-accent-primary" checked={picked} onChange={(e) => onPick(e.target.checked)} aria-label={sprintf(__('Elegir «%s»'), list.name)} />
                </td>
            )}
            <td className="imcrm-min-w-[9rem] imcrm-max-w-[16rem]">
                <ListName list={list} />
                <FieldLimits list={list} />
            </td>
            <td>
                {unknown ? <Dash /> : <ScopeText scope={list.view} />}
                <Reach list={list} reach={reach} />
            </td>
            <td>{unknown ? <Dash /> : <ScopeText scope={list.create ? 'all' : 'none'} yes={__('Sí')} />}</td>
            <td>{unknown ? <Dash /> : <ScopeText scope={list.edit} />}</td>
            <td>{unknown ? <Dash /> : <ScopeText scope={list.delete} />}</td>
            <td className="imcrm-min-w-[9rem] imcrm-text-xs imcrm-text-muted-foreground">
                <Why list={list} />
            </td>
            <td className="!imcrm-py-1">
                <div className="imcrm-flex imcrm-justify-end imcrm-gap-0.5">
                    {onPreview && (
                        <Button variant="ghost" size="sm" className="imcrm-gap-1.5 imcrm-px-2" onClick={onPreview} data-testid="access-preview" title={__('Ver la lista como la ve esta persona')}>
                            <Eye className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            {__('Ver como')}
                        </Button>
                    )}
                    {editable && <LevelMenu label={__('Cambiar')} icon ariaLabel={sprintf(__('Cambiar el acceso a «%s»'), list.name)} busy={busy} current={list} onChange={onChange} canInherit={list.source.kind === 'person'} />}
                </div>
            </td>
        </tr>
    );
}

function ListCard({ list, reach, editable, picked, onPick, onPreview, onChange, busy }: RowProps): JSX.Element {
    const unknown = list.source.kind === 'each_role';
    const cells: Array<[string, JSX.Element]> = [
        [__('Ve'), <ScopeText key="v" scope={list.view} />],
        [__('Crea'), <ScopeText key="c" scope={list.create ? 'all' : 'none'} yes={__('Sí')} />],
        [__('Edita'), <ScopeText key="e" scope={list.edit} />],
        [__('Elimina'), <ScopeText key="d" scope={list.delete} />],
    ];
    return (
        <li data-testid="access-list" data-list={list.slug} className={cn('imcrm-rounded-lg imcrm-border imcrm-bg-card imcrm-p-3', picked ? 'imcrm-border-primary' : 'imcrm-border-border')}>
            <div className="imcrm-flex imcrm-items-start imcrm-gap-2.5">
                {editable && (
                    <label className="-imcrm-m-2 imcrm-flex imcrm-h-10 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center">
                        <input type="checkbox" className="imcrm-h-5 imcrm-w-5 imcrm-accent-primary" checked={picked} onChange={(e) => onPick(e.target.checked)} aria-label={sprintf(__('Elegir «%s»'), list.name)} />
                    </label>
                )}
                <div className="imcrm-min-w-0 imcrm-flex-1">
                    <ListName list={list} />
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        <Why list={list} />
                    </p>
                </div>
            </div>
            {!unknown && (
                <dl className="imcrm-mt-2.5 imcrm-grid imcrm-grid-cols-4 imcrm-gap-2">
                    {cells.map(([label, value]) => (
                        <div key={label} className="imcrm-min-w-0">
                            <dt className="imcrm-text-[11px] imcrm-text-muted-foreground">{label}</dt>
                            <dd className="imcrm-text-sm">{value}</dd>
                        </div>
                    ))}
                </dl>
            )}
            <Reach list={list} reach={reach} />
            <FieldLimits list={list} />
            {(onPreview || editable) && (
                <div className="imcrm-mt-2.5 imcrm-flex imcrm-gap-2">
                    {onPreview && (
                        <Button variant="outline" size="sm" className="imcrm-h-10 imcrm-flex-1 imcrm-gap-1.5" onClick={onPreview} data-testid="access-preview">
                            <Eye className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            {__('Ver como')}
                        </Button>
                    )}
                    {editable && <LevelMenu label={__('Cambiar acceso')} className="imcrm-h-10 imcrm-flex-1" busy={busy} current={list} onChange={onChange} canInherit={list.source.kind === 'person'} />}
                </div>
            )}
        </li>
    );
}

function ListName({ list }: { list: AccessReviewList }): JSX.Element {
    const Icon = listIcon(list.icon) ?? DEFAULT_LIST_ICON;
    return (
        <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2">
            <Icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" style={{ color: listColor(list.color) }} />
            <Link to={`/lists/${list.slug}/edit?s=permisos`} className="imcrm-truncate imcrm-font-medium hover:imcrm-underline" title={__('Abrir los permisos de la lista')}>
                {list.name}
            </Link>
        </span>
    );
}

function ScopeText({ scope, yes }: { scope: Scope; yes?: string }): JSX.Element {
    if (scope === 'none') {
        return (
            <span className="imcrm-text-muted-foreground" title={yes ? undefined : __(SCOPE_HINTS.none)}>
                {yes ? __('No') : __(SCOPE_LABELS.none)}
            </span>
        );
    }
    return (
        <span className="imcrm-whitespace-nowrap imcrm-font-medium" title={yes ? undefined : __(SCOPE_HINTS[scope])}>
            {yes ?? __(SCOPE_LABELS[scope])}
        </span>
    );
}

function Dash(): JSX.Element {
    return <span className="imcrm-text-muted-foreground">—</span>;
}

/** «12 de 340 registros»: lo que de verdad alcanza hoy. */
function Reach({ list, reach }: { list: AccessReviewList; reach: { reach: number; total: number } | undefined }): JSX.Element | null {
    if (!reach || !hasAccess(list)) return null;
    const text = reach.reach === reach.total ? sprintf(_n('%s registro', '%s registros', reach.total), formatNumber(reach.total)) : sprintf(__('%1$s de %2$s registros'), formatNumber(reach.reach), formatNumber(reach.total));
    return (
        <span className="imcrm-block imcrm-whitespace-nowrap imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground" data-testid="access-reach">
            {text}
        </span>
    );
}

function Why({ list }: { list: AccessReviewList }): JSX.Element {
    const notes = [
        accessSourceText(list.source),
        ...(list.limited_by_role ? [__('La lista le da más, pero su rol no trae esa función')] : []),
        ...(list.mirror_of ? [sprintf(__('Los registros se crean y se borran en %s'), list.mirror_of)] : []),
    ];
    return <>{notes.join('. ')}</>;
}

function FieldLimits({ list }: { list: AccessReviewList }): JSX.Element | null {
    const [hidden, readonly] = [list.hidden_fields, list.readonly_fields];
    if (hidden.length + readonly.length === 0) return null;
    const text = [
        hidden.length > 0 ? sprintf(_n('%d campo oculto', '%d campos ocultos', hidden.length), hidden.length) : '',
        readonly.length > 0 ? sprintf(__('%d de sólo lectura'), readonly.length) : '',
    ].filter(Boolean);
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button type="button" className="imcrm-mt-0.5 imcrm-text-left imcrm-text-xs imcrm-text-muted-foreground imcrm-underline imcrm-decoration-dotted imcrm-underline-offset-2 hover:imcrm-text-foreground max-md:imcrm-py-1" data-testid="access-fields">
                    {text.join(' · ')}
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="imcrm-w-64 imcrm-space-y-2.5 imcrm-p-3 imcrm-text-sm">
                {([
                    [__('No ve'), hidden],
                    [__('Ve, pero no cambia'), readonly],
                ] as const).map(([title, fields]) =>
                    fields.length > 0 ? (
                        <div key={title}>
                            <p className="imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{title}</p>
                            <p>{fields.map((f) => f.label).join(', ')}</p>
                        </div>
                    ) : null,
                )}
            </PopoverContent>
        </Popover>
    );
}

function LevelMenu({
    label,
    ariaLabel,
    icon = false,
    className,
    busy,
    current,
    onChange,
    canInherit,
}: {
    label: string;
    ariaLabel?: string;
    icon?: boolean;
    className?: string;
    busy: boolean;
    current?: AccessReviewList;
    onChange: (to: SetPersonAccessInput['access']) => void;
    canInherit: boolean;
}): JSX.Element {
    const level = current ? listAccessLevelOf(current) : null;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant={icon ? 'ghost' : 'outline'} size="sm" className={cn('imcrm-gap-1.5', icon && 'imcrm-px-2', className)} disabled={busy} aria-label={ariaLabel} data-testid="access-change">
                    <SlidersHorizontal className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    {label}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="imcrm-w-72">
                <DropdownMenuLabel>{__('Sólo para esta persona')}</DropdownMenuLabel>
                {LIST_ACCESS_LEVELS.map((l) => (
                    <DropdownMenuItem key={l} onSelect={() => onChange(l)} disabled={level === l && current?.source.kind === 'person'} data-testid={`access-level-${l}`}>
                        <span className="imcrm-min-w-0 imcrm-flex-1">
                            <span className="imcrm-block">{__(LIST_ACCESS_LEVEL_LABELS[l].label)}</span>
                            <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">{__(LIST_ACCESS_LEVEL_LABELS[l].hint)}</span>
                        </span>
                        {level === l && <Check className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-label={__('Es el de ahora')} />}
                    </DropdownMenuItem>
                ))}
                {canInherit && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => onChange('inherit')} data-testid="access-level-inherit">
                            <span className="imcrm-min-w-0">
                                <span className="imcrm-block">{__('Quitar la excepción')}</span>
                                <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">{__('Vuelve a lo que le da su rol o su equipo.')}</span>
                            </span>
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** Cambia el acceso a una o varias listas, diciendo antes qué va a pasar. `true` si se guardó. */
function useChangeAccess(detail: AccessSubjectDetail): { change: (lists: AccessReviewList[], to: SetPersonAccessInput['access']) => Promise<boolean>; busy: boolean } {
    const set = useSetPersonAccess(detail.person?.user_id ?? 0);
    const confirm = useConfirm();
    const toast = useToast();
    const change = async (lists: AccessReviewList[], to: SetPersonAccessInput['access']): Promise<boolean> => {
        const where = lists.length === 1 ? `«${lists[0]!.name}»` : sprintf(__('%d listas'), lists.length);
        const label = to === 'inherit' ? '' : __(LIST_ACCESS_LEVEL_LABELS[to].label);
        const ok = await confirm({
            title:
                to === 'inherit'
                    ? sprintf(__('¿Quitar la excepción de %1$s en %2$s?'), detail.name, where)
                    : to === 'none'
                      ? sprintf(__('¿Quitarle a %1$s el acceso a %2$s?'), detail.name, where)
                      : sprintf(__('¿Darle a %1$s «%2$s» en %3$s?'), detail.name, label, where),
            description:
                to === 'inherit'
                    ? __('Vuelve a tener lo que le da su rol o su equipo en esa lista. Vale al instante.')
                    : `${__(LIST_ACCESS_LEVEL_LABELS[to].hint)} ${__('Vale al instante, sólo para esta persona, y pesa más que su rol y sus equipos. Los campos que ya no veía siguen ocultos.')}`,
            confirmLabel: to === 'none' ? __('Quitar acceso') : __('Cambiar acceso'),
            destructive: to === 'none',
        });
        if (!ok) return false;
        try {
            await set.mutateAsync({ list_ids: lists.map((l) => l.list_id), access: to });
            toast.success(sprintf(__('Se cambió el acceso de %1$s a %2$s.'), detail.name, where));
            return true;
        } catch (err) {
            toast.error(__('No se pudo cambiar el acceso.'), err instanceof Error ? err.message : undefined);
            return false;
        }
    };
    return { change, busy: set.isPending };
}
