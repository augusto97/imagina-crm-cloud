import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Ellipsis, ExternalLink, EyeOff, GripVertical, Link2, Lock, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
    SIDE_NAV_LINK_LABEL_MAX,
    SIDE_NAV_MAX_ADDED,
    SIDE_NAV_MAX_LINKS,
    SIDE_NAV_SECTIONS,
    hideSideNavItem,
    isInternalSideNavUrl,
    isLockedSideNavItem,
    isSideNavStart,
    putSideNavLink,
    reorderSideNav,
    showSideNavItem,
    sideNavLevel,
    type SideNavConfig,
    type SideNavLevel,
    type SideNavLink,
} from '@imagina-base/shared';

import { IconCatalogPicker } from '@/admin/lists/IconCatalogPicker';
import { RailGlyph } from '@/admin/layout/RailItem';
import {
    SIDE_SECTIONS,
    hiddenSideNav,
    mergeVisibleOrder,
    moveTo,
    normalizeSideNavUrl,
    resolveSideNav,
    sideSectionName,
    startRoute,
    type RailEntry,
} from '@/admin/layout/sideNav';
import { useSession } from '@/cloud/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { ViewSwitch } from '@/components/ui/view-switch';
import { useSaveSideNav, useSideNav, useSideNavContext } from '@/hooks/useSideNav';
import { __, sprintf } from '@/lib/i18n';
import { listIcon } from '@/lib/listIcons';
import { paletteMatches } from '@/lib/paletteSearch';
import { cn } from '@/lib/utils';

import { AddGroup, AddRow, IconButton, IconChip, SHORT, ShowAll } from './navEditorParts';

/**
 * v0.1.528 — Ajustes → Menú lateral. Qué se ve en el menú del computador, en
 * qué orden y con qué pantalla abre la app. Cada persona arma el suyo; el
 * admin, además, el de la empresa: el punto de partida de todos.
 */
export function SideNavEditor(): JSX.Element {
    const toast = useToast();
    const isAdmin = useSession((s) => s.memberships.find((m) => m.tenant_id === s.activeTenantId)?.role === 'admin');
    const [level, setLevel] = useState<SideNavLevel>('own');
    const { state } = useSideNav();
    const ctx = useSideNavContext({ lists: true, dashboards: true });
    const save = useSaveSideNav(level, () => toast.error(__('No se pudo guardar el menú. Inténtalo de nuevo.')));
    const [listQuery, setListQuery] = useState('');
    const [allLists, setAllLists] = useState(false);
    const [allDashboards, setAllDashboards] = useState(false);
    const [editing, setEditing] = useState<SideNavLink | 'new' | null>(null);

    const { config, view } = useMemo(() => sideNavLevel(state, level), [state, level]);
    const entries = useMemo(() => resolveSideNav(view, ctx), [view, ctx]);
    const hidden = useMemo(() => hiddenSideNav(view, ctx), [view, ctx]);
    const keys = entries.map((e) => e.key);
    const full = config.added.length >= SIDE_NAV_MAX_ADDED;

    const setOrder = (next: string[]): void => save(reorderSideNav(state, level, mergeVisibleOrder(view.items, next)));
    const show = (key: string): void => save(showSideNavItem(state, level, key));
    const hide = (key: string): void => save(hideSideNavItem(state, level, key));
    const patch = (p: Partial<SideNavConfig>): void => save({ ...config, ...p });

    const lists = useMemo(() => {
        const q = listQuery.trim();
        return [...(ctx.lists?.entries() ?? [])].filter(([id, l]) => !view.items.includes(`list:${id}`) && (q === '' || paletteMatches(l.name, q)));
    }, [ctx.lists, view.items, listQuery]);
    const dashboards = useMemo(
        () => [...(ctx.dashboards?.entries() ?? [])].filter(([id]) => !view.items.includes(`dashboard:${id}`)),
        [ctx.dashboards, view.items],
    );
    // Las listas y los tableros ya salen en su grupo; aquí van secciones y enlaces.
    const sections = hidden.filter((e) => e.kind === 'section' || e.kind === 'link');

    const inheritedStart = level === 'own' ? (state.team?.start ?? 'lists') : 'lists';
    const inheritedLabels = level === 'own' ? (state.team?.labels ?? true) : true;
    const touched = state[level] !== null;

    return (
        <div className="imcrm-flex imcrm-max-w-3xl imcrm-flex-col imcrm-gap-5" data-testid="sidenav-editor" data-tour="sidenav-editor">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                {isAdmin && (
                    <div className="imcrm-self-start">
                        <ViewSwitch<SideNavLevel>
                            label={__('Qué menú cambias')}
                            value={level}
                            options={[
                                { value: 'own', label: __('Mi menú') },
                                { value: 'team', label: __('El de la empresa') },
                            ]}
                            onChange={(v) => {
                                setLevel(v);
                                setEditing(null);
                            }}
                            testId="sidenav-level"
                        />
                    </div>
                )}
                <p className="imcrm-max-w-2xl imcrm-text-[13px] imcrm-text-muted-foreground" data-testid="sidenav-source">
                    {level === 'team'
                        ? __('Es el punto de partida de todo el equipo: lo que quites o agregues aquí les cambia a todos. Cada persona puede ajustar el suyo después.')
                        : touched
                          ? __('Es tu menú: sólo tú lo ves así. Si la empresa agrega o quita algo del suyo, también te llega.')
                          : state.team
                            ? __('Estás usando el menú de la empresa. Lo que cambies aquí es sólo para ti.')
                            : __('Estás usando el menú de siempre. Lo que cambies aquí es sólo para ti.')}
                </p>
                {level === 'team' && state.own !== null && (
                    <p className="imcrm-text-[13px] imcrm-text-muted-foreground">
                        {__('Tú además tienes cambios propios en «Mi menú», así que el tuyo puede verse distinto a este.')}
                    </p>
                )}
            </div>

            <div className="imcrm-flex imcrm-items-start imcrm-gap-5">
                <RailPreview entries={entries} labels={view.labels} />

                <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-6">
                    <section className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        <h2 className="imcrm-text-[15px] imcrm-font-semibold">{__('En el menú, en orden')}</h2>
                        <ItemList entries={entries} onMove={(from, to) => setOrder(moveTo(keys, from, to))} onHide={hide} onEdit={setEditing} ownLinks={config.links} />
                    </section>

                    <section className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="sidenav-add">
                        <div>
                            <h2 className="imcrm-text-[15px] imcrm-font-semibold">{__('Agregar al menú')}</h2>
                            {full && (
                                <p className="imcrm-mt-1 imcrm-text-[12px] imcrm-text-muted-foreground">
                                    {sprintf(__('Ya agregaste %d cosas, el máximo. Quita una para agregar otra.'), SIDE_NAV_MAX_ADDED)}
                                </p>
                            )}
                        </div>
                        <AddGroup label={__('Secciones')}>
                            {sections.map((e) => (
                                <AddRow
                                    key={e.key}
                                    icon={e.icon}
                                    label={e.kind === 'section' ? __(e.name) : e.name}
                                    hint={__(e.hint)}
                                    disabled={full && !config.hidden.includes(e.key)}
                                    onClick={() => show(e.key)}
                                    testId={`sidenav-add-${e.key}`}
                                />
                            ))}
                        </AddGroup>
                        <LinkGroup
                            editing={editing}
                            setEditing={setEditing}
                            disabled={full || config.links.length >= SIDE_NAV_MAX_LINKS}
                            onSave={(link) => {
                                save(putSideNavLink(state, level, link));
                                setEditing(null);
                            }}
                        />
                        {ctx.lists && ctx.lists.size > 0 && (
                            <AddGroup label={__('Una lista')} hint={__('Abre esa lista directo, con un clic')}>
                                {ctx.lists.size > 8 && (
                                    <li className="imcrm-px-3 imcrm-py-2">
                                        <Input
                                            type="search"
                                            value={listQuery}
                                            onChange={(e) => setListQuery(e.target.value)}
                                            placeholder={__('Buscar una lista…')}
                                            aria-label={__('Buscar una lista')}
                                            data-testid="sidenav-list-search"
                                        />
                                    </li>
                                )}
                                {lists.slice(0, allLists || listQuery.trim() !== '' ? 40 : SHORT).map(([id, l]) => (
                                    <AddRow key={id} icon={l.icon} label={l.name} disabled={full} onClick={() => show(`list:${id}`)} testId={`sidenav-add-list-${id}`} />
                                ))}
                                {!allLists && listQuery.trim() === '' && lists.length > SHORT && (
                                    <ShowAll count={lists.length} onClick={() => setAllLists(true)} testId="sidenav-lists-all" />
                                )}
                                {lists.length === 0 && (
                                    <li className="imcrm-px-3 imcrm-py-3 imcrm-text-[13px] imcrm-text-muted-foreground">
                                        {listQuery.trim() === '' ? __('Todas tus listas ya están en el menú.') : __('Ninguna lista se llama así.')}
                                    </li>
                                )}
                            </AddGroup>
                        )}
                        {ctx.available('dashboards') && dashboards.length > 0 && (
                            <AddGroup label={__('Un tablero')} hint={__('Abre ese tablero directo, con un clic')}>
                                {dashboards.slice(0, allDashboards ? 40 : SHORT).map(([id, d]) => (
                                    <AddRow key={id} icon={d.icon} label={d.name} disabled={full} onClick={() => show(`dashboard:${id}`)} testId={`sidenav-add-dashboard-${id}`} />
                                ))}
                                {!allDashboards && dashboards.length > SHORT && (
                                    <ShowAll count={dashboards.length} onClick={() => setAllDashboards(true)} testId="sidenav-dashboards-all" />
                                )}
                            </AddGroup>
                        )}
                        {level === 'team' && (
                            <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                                {__('Una lista o un tablero que alguien no puede ver no le aparece en su menú: esto no cambia los permisos.')}
                            </p>
                        )}
                    </section>

                    <section className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        <Label htmlFor="sidenav-start" className="imcrm-text-[15px] imcrm-font-semibold">
                            {__('Pantalla de inicio')}
                        </Label>
                        <p className="imcrm-text-[13px] imcrm-text-muted-foreground" id="sidenav-start-hint">
                            {__('Lo primero que se ve al abrir la app, en el computador y en el celular.')}
                        </p>
                        <Select
                            id="sidenav-start"
                            aria-describedby="sidenav-start-hint"
                            data-testid="sidenav-start"
                            className="imcrm-max-w-sm"
                            value={startRoute(view.start, ctx) === '/lists' ? 'lists' : view.start}
                            onChange={(e) => patch({ start: e.target.value === inheritedStart ? null : e.target.value })}
                        >
                            <optgroup label={__('Secciones')}>
                                {SIDE_NAV_SECTIONS.filter((s) => isSideNavStart(s) && ctx.available(s)).map((s) => (
                                    <option key={s} value={s}>
                                        {__(sideSectionName(SIDE_SECTIONS[s]))}
                                    </option>
                                ))}
                            </optgroup>
                            {ctx.available('dashboards') && (ctx.dashboards?.size ?? 0) > 0 && (
                                <optgroup label={__('Un tablero')}>
                                    {[...ctx.dashboards!.entries()].map(([id, d]) => (
                                        <option key={id} value={`dashboard:${id}`}>
                                            {d.name}
                                        </option>
                                    ))}
                                </optgroup>
                            )}
                            {(ctx.lists?.size ?? 0) > 0 && (
                                <optgroup label={__('Una lista')}>
                                    {[...ctx.lists!.entries()].map(([id, l]) => (
                                        <option key={id} value={`list:${id}`}>
                                            {l.name}
                                        </option>
                                    ))}
                                </optgroup>
                            )}
                        </Select>
                    </section>

                    <label className="imcrm-flex imcrm-min-h-[52px] imcrm-cursor-pointer imcrm-items-center imcrm-gap-3 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-px-3.5 imcrm-py-2">
                        <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                            <span className="imcrm-text-[15px]">{__('Mostrar los nombres')}</span>
                            <span className="imcrm-text-[12px] imcrm-text-muted-foreground">
                                {__('Debajo de cada ícono. Sin nombres el menú es más angosto y el nombre sale al pasar el mouse.')}
                            </span>
                        </span>
                        <input
                            type="checkbox"
                            role="switch"
                            checked={view.labels}
                            onChange={(e) => patch({ labels: e.target.checked === inheritedLabels ? null : e.target.checked })}
                            data-testid="sidenav-labels"
                            className="imcrm-h-5 imcrm-w-5 imcrm-shrink-0 imcrm-accent-primary"
                        />
                    </label>

                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        {touched && (
                            <Button
                                type="button"
                                variant="outline"
                                className="imcrm-self-start"
                                data-testid="sidenav-reset"
                                onClick={() => {
                                    const before = state[level];
                                    save(null);
                                    setEditing(null);
                                    toast.show({
                                        title: level === 'own' ? __('Volviste al menú de partida') : __('La empresa volvió al menú de siempre'),
                                        variant: 'success',
                                        action: { label: __('Deshacer'), onClick: () => save(before) },
                                    });
                                }}
                            >
                                <RotateCcw className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                {level === 'own' && state.team ? __('Volver al menú de la empresa') : __('Volver al menú de siempre')}
                            </Button>
                        )}
                        <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                            {__('Se guarda solo. Lo que quites lo sigues encontrando en «Más», al final del menú, y con Ctrl+K. En el celular, las listas, los tableros y los enlaces que agregues salen en «Más».')}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** El menú tal como queda, con los colores de la marca. */
function RailPreview({ entries, labels }: { entries: readonly RailEntry[]; labels: boolean }): JSX.Element {
    return (
        <div className="imcrm-sticky imcrm-top-4 imcrm-hidden imcrm-shrink-0 imcrm-flex-col imcrm-items-center imcrm-gap-2 sm:imcrm-flex" aria-hidden data-testid="sidenav-preview">
            <div
                className={cn(
                    'imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-rounded-xl imcrm-bg-sidebar imcrm-py-3 imcrm-text-sidebar-foreground/80 imcrm-shadow-imcrm-sm',
                    labels ? 'imcrm-w-[68px] imcrm-px-2' : 'imcrm-w-[52px] imcrm-px-1.5',
                )}
            >
                {entries.map((e) => (
                    <span key={e.key} className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-1 imcrm-py-2">
                        <RailGlyph icon={e.icon} label={e.kind === 'section' ? __(e.label) : e.label} labels={labels} />
                    </span>
                ))}
                <span className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-1 imcrm-py-2">
                    <RailGlyph icon={Ellipsis} label={__('Más')} labels={labels} />
                </span>
            </div>
            <span className="imcrm-text-[11px] imcrm-text-muted-foreground">{__('Así queda')}</span>
        </div>
    );
}

/** Lo que está en el menú: se arrastra, o se mueve con las flechas. */
function ItemList({
    entries,
    ownLinks,
    onMove,
    onHide,
    onEdit,
}: {
    entries: readonly RailEntry[];
    /** Los enlaces de ESTE nivel: los únicos que se editan aquí. */
    ownLinks: readonly SideNavLink[];
    onMove: (from: number, to: number) => void;
    onHide: (key: string) => void;
    onEdit: (link: SideNavLink) => void;
}): JSX.Element {
    const [drag, setDrag] = useState<number | null>(null);
    const [over, setOver] = useState<number | null>(null);
    const end = (): void => {
        setDrag(null);
        setOver(null);
    };
    return (
        <ul className="imcrm-flex imcrm-flex-col imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card">
            {entries.map((e, i) => {
                const name = e.pending ? __('Cargando…') : e.kind === 'section' ? __(e.name) : e.name;
                const mine = e.link && ownLinks.find((l) => l.id === e.link!.id);
                return (
                    <li
                        key={e.key}
                        draggable
                        onDragStart={(ev) => {
                            ev.dataTransfer.effectAllowed = 'move';
                            ev.dataTransfer.setData('text/plain', e.key);
                            setDrag(i);
                        }}
                        onDragOver={(ev) => {
                            if (drag === null) return;
                            ev.preventDefault();
                            if (over !== i) setOver(i);
                        }}
                        onDrop={(ev) => {
                            ev.preventDefault();
                            if (drag !== null && drag !== i) onMove(drag, i);
                            end();
                        }}
                        onDragEnd={end}
                        data-testid={`sidenav-item-${e.key}`}
                        className={cn(
                            'imcrm-flex imcrm-min-h-[52px] imcrm-items-center imcrm-gap-2.5 imcrm-px-2.5 imcrm-py-1.5 imcrm-transition-colors',
                            drag === i && 'imcrm-opacity-40',
                            over === i && drag !== null && drag !== i && 'imcrm-bg-primary/10',
                        )}
                    >
                        <GripVertical className="imcrm-hidden imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-cursor-grab imcrm-text-muted-foreground/60 [@media(hover:hover)]:imcrm-block" aria-hidden />
                        <IconChip icon={e.icon} />
                        <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                            <span className="imcrm-truncate imcrm-text-[15px]">{name}</span>
                            <span className="imcrm-truncate imcrm-text-[12px] imcrm-text-muted-foreground">{__(e.hint)}</span>
                        </span>
                        <span className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-0.5">
                            {mine && (
                                <IconButton label={sprintf(__('Editar «%s»'), name)} onClick={() => onEdit(mine)} testId={`sidenav-edit-${e.key}`}>
                                    <Pencil className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                </IconButton>
                            )}
                            <IconButton label={sprintf(__('Subir «%s»'), name)} disabled={i === 0} onClick={() => onMove(i, i - 1)} testId={`sidenav-up-${e.key}`}>
                                <ArrowUp className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            </IconButton>
                            <IconButton label={sprintf(__('Bajar «%s»'), name)} disabled={i === entries.length - 1} onClick={() => onMove(i, i + 1)} testId={`sidenav-down-${e.key}`}>
                                <ArrowDown className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            </IconButton>
                            {isLockedSideNavItem(e.key) ? (
                                <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-items-center imcrm-justify-center" title={__('Siempre está en el menú')}>
                                    <Lock className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground/60" role="img" aria-label={__('Siempre está en el menú')} />
                                </span>
                            ) : (
                                <IconButton label={sprintf(mine ? __('Borrar «%s»') : __('Quitar «%s» del menú'), name)} onClick={() => onHide(e.key)} testId={`sidenav-hide-${e.key}`}>
                                    {mine ? <Trash2 className="imcrm-h-4 imcrm-w-4" aria-hidden /> : <EyeOff className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                                </IconButton>
                            )}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

function newLinkId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

/** Un enlace propio: el correo web, el banco, una carpeta… o una vista de la app. */
function LinkGroup({
    editing,
    setEditing,
    disabled,
    onSave,
}: {
    editing: SideNavLink | 'new' | null;
    setEditing: (v: SideNavLink | 'new' | null) => void;
    disabled: boolean;
    onSave: (link: SideNavLink) => void;
}): JSX.Element {
    return (
        <AddGroup label={__('Un enlace')} hint={__('Tu correo web, el banco, una carpeta compartida… o el enlace de una vista de la app')}>
            {editing === null ? (
                <AddRow icon={Link2} label={__('Agregar un enlace')} disabled={disabled} onClick={() => setEditing('new')} testId="sidenav-add-link" />
            ) : (
                <LinkForm key={editing === 'new' ? 'new' : editing.id} link={editing === 'new' ? null : editing} onCancel={() => setEditing(null)} onSave={onSave} />
            )}
        </AddGroup>
    );
}

function LinkForm({ link, onSave, onCancel }: { link: SideNavLink | null; onSave: (link: SideNavLink) => void; onCancel: () => void }): JSX.Element {
    const here = `${window.location.origin}${window.location.pathname}`;
    const [label, setLabel] = useState(link?.label ?? '');
    const [url, setUrl] = useState(link ? (link.url.startsWith('/') ? `${here}#${link.url}` : link.url) : '');
    const [icon, setIcon] = useState<string | null>(link?.icon ?? null);
    const [tried, setTried] = useState(false);
    const clean = normalizeSideNavUrl(url, window.location);
    const Icon = listIcon(icon) ?? (clean !== null && !isInternalSideNavUrl(clean) ? ExternalLink : Link2);
    const noName = label.trim() === '';

    return (
        <li className="imcrm-p-3" data-testid="sidenav-link-form">
            <form
                noValidate
                className="imcrm-flex imcrm-flex-col imcrm-gap-3"
                onSubmit={(e) => {
                    e.preventDefault();
                    setTried(true);
                    if (noName || clean === null) return;
                    onSave({ id: link?.id ?? newLinkId(), label: label.trim(), url: clean, icon });
                }}
            >
                <div className="imcrm-flex imcrm-gap-2">
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                        <span className="imcrm-text-[12px] imcrm-font-medium">{__('Ícono')}</span>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button type="button" variant="outline" className="imcrm-h-9 imcrm-w-11 imcrm-px-0" aria-label={__('Elegir el ícono')} data-testid="sidenav-link-icon">
                                    <Icon className="imcrm-h-[18px] imcrm-w-[18px]" aria-hidden />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="imcrm-w-[340px] imcrm-p-3">
                                <IconCatalogPicker icon={icon} color={null} withColor={false} gridMaxHeight={260} onChange={(n) => setIcon(n.icon)} />
                            </PopoverContent>
                        </Popover>
                    </div>
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                        <Label htmlFor="sidenav-link-label" className="imcrm-text-[12px]">
                            {__('Nombre')}
                        </Label>
                        <Input
                            id="sidenav-link-label"
                            value={label}
                            autoFocus
                            maxLength={SIDE_NAV_LINK_LABEL_MAX}
                            onChange={(e) => setLabel(e.target.value)}
                            placeholder={__('Por ejemplo, Correo')}
                            aria-invalid={tried && noName}
                            aria-describedby={tried && noName ? 'sidenav-link-label-error' : undefined}
                        />
                        {tried && noName && (
                            <p id="sidenav-link-label-error" role="alert" className="imcrm-text-[12px] imcrm-text-destructive">
                                {__('Ponle un nombre corto.')}
                            </p>
                        )}
                    </div>
                </div>
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label htmlFor="sidenav-link-url" className="imcrm-text-[12px]">
                        {__('Dirección')}
                    </Label>
                    <Input
                        id="sidenav-link-url"
                        type="url"
                        inputMode="url"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="https://…"
                        aria-invalid={tried && clean === null}
                        aria-describedby="sidenav-link-url-hint"
                    />
                    <p id="sidenav-link-url-hint" className={cn('imcrm-text-[12px]', tried && clean === null ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground')}>
                        {tried && clean === null
                            ? __('Esa dirección no sirve. Pégala completa, como https://ejemplo.com')
                            : __('Una página de afuera se abre en otra pestaña. Si pegas el enlace de una vista de esta app, se abre aquí mismo.')}
                    </p>
                </div>
                <div className="imcrm-flex imcrm-gap-2">
                    <Button type="submit" size="sm" data-testid="sidenav-link-save">
                        {link ? null : <Plus className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                        {link ? __('Guardar') : __('Agregar')}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
                        {__('Cancelar')}
                    </Button>
                </div>
            </form>
        </li>
    );
}
