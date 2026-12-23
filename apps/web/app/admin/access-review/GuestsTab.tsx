import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, FileText, List as ListIcon, Loader2, UserRoundPlus, X } from 'lucide-react';
import { GUEST_LEVELS, GUEST_LEVEL_LABELS, guestShareIssueText, type AccessGuest, type AccessGuestFilter, type AccessGuestItem, type CutGuestAccessInput, type GuestLevel } from '@imagina-base/shared';

import { LoadError } from '@/components/LoadError';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useAccessGuest, useAccessGuests, useCutGuestAccess } from '@/hooks/useAccessReview';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { __, _n, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatDate } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';
import { cn } from '@/lib/utils';

import { LastSeen, StateBadge } from './AccessState';
import { Pager, SearchBox } from './PeopleTab';
import { accessReviewHref, countAccesses, guestKeys, listKey, recordKey, selectionItems } from './accessView';

/** A qué se puede bajar un acceso, del que da más al que da menos. */
const LOWER_LEVELS = ['comment', 'view'] as const;
type LowerLevel = (typeof LOWER_LEVELS)[number];

/** Registros a la vista por persona antes de «Ver todos». */
const RECORDS_SHOWN = 5;

/**
 * «Invitados»: qué tiene cada persona de afuera, si hoy abre y quién se lo dio.
 * Se quita o se baja de nivel de a uno, o eligiendo varios de varias personas.
 */
export function GuestsTab({ filter, listId, onFilter }: { filter: AccessGuestFilter; listId: number | null; onFilter: (f: AccessGuestFilter, listId: number | null) => void }): JSX.Element {
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const query = useDebouncedValue(q.trim(), 250);
    const guests = useAccessGuests({ q: query, page, filter, listId });
    const cut = useCut(() => setPicked(new Set()));
    if (loadFailed(guests)) return <LoadError query={guests} title={__('No se pudieron cargar los invitados')} />;
    const data = guests.data;
    const counts = data?.counts;
    const filters: Array<[AccessGuestFilter, string]> = [
        ['all', __('Todos')],
        ['whole_list', __('Con listas enteras')],
        ['dead', __('Con algo que ya no abre')],
        ['idle', __('Sin entrar hace mucho')],
    ];
    const toggle = (keys: string[], on: boolean): void =>
        setPicked((prev) => {
            const next = new Set(prev);
            for (const k of keys) if (on) next.add(k);
            else next.delete(k);
            return next;
        });
    const listName = listId !== null ? (data?.items.flatMap((g) => [...g.lists.map((l) => [l.list_id, l.name] as const), ...g.records.map((r) => [r.list_id, r.list_name] as const)]).find(([id]) => id === listId)?.[1] ?? '') : '';
    const filtered = filter !== 'all' || listId !== null || query !== '';
    const deadPicked = data?.items.flatMap((g) => g.records).filter((r) => picked.has(recordKey(r.share_id)) && r.issue !== null && r.issue !== 'record_trashed').length ?? 0;

    return (
        <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-3" data-tour="access-guests">
            <SearchBox
                value={q}
                onChange={(v) => {
                    setQ(v);
                    setPage(1);
                }}
                label={__('Buscar por nombre o correo')}
            />
            <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-1.5" role="group" aria-label={__('Filtrar invitados')}>
                {filters
                    .filter(([id]) => id === 'all' || id === filter || (counts?.[id] ?? 0) > 0)
                    .map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            aria-pressed={filter === id}
                            onClick={() => onFilter(id, null)}
                            data-testid={`access-filter-${id}`}
                            className={cn(
                                'imcrm-inline-flex imcrm-h-8 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-full imcrm-border imcrm-px-3 imcrm-text-xs imcrm-font-medium imcrm-transition-colors max-sm:imcrm-h-9 focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring',
                                filter === id ? 'imcrm-border-primary imcrm-bg-primary/10 imcrm-text-foreground' : 'imcrm-border-border imcrm-text-muted-foreground hover:imcrm-text-foreground',
                            )}
                        >
                            {label}
                            {counts && <span className="imcrm-tabular-nums imcrm-opacity-80">{counts[id]}</span>}
                        </button>
                    ))}
                {listId !== null && (
                    <button type="button" onClick={() => onFilter(filter, null)} className="imcrm-inline-flex imcrm-h-8 imcrm-items-center imcrm-gap-1 imcrm-rounded-full imcrm-bg-muted imcrm-pl-3 imcrm-pr-2 imcrm-text-xs max-sm:imcrm-h-9" data-testid="access-filter-list">
                        {listName ? sprintf(__('Lista: %s'), listName) : __('Una lista')}
                        <X className="imcrm-h-3.5 imcrm-w-3.5" aria-label={__('Quitar este filtro')} />
                    </button>
                )}
            </div>

            {!data && <div className="imcrm-h-40 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />}
            {data?.items.length === 0 &&
                (filtered ? (
                    <EmptyState icon={UserRoundPlus} title={__('Nadie de afuera coincide')} description={__('Prueba con otro filtro u otra búsqueda.')} />
                ) : (
                    <EmptyState icon={UserRoundPlus} title={__('Nadie de afuera tiene acceso')} description={__('Cuando compartas una lista o un registro con alguien de fuera de la empresa —desde su botón «Compartir»—, aquí verás qué tiene.')} />
                ))}
            {data && data.items.length > 0 && (
                <ul className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                    {data.items.map((g) => (
                        <GuestCard key={g.user_id} guest={g} picked={picked} onToggle={toggle} cut={cut} deadFirst={filter === 'dead'} />
                    ))}
                </ul>
            )}
            {data && <Pager page={data.page} total={data.total} size={data.page_size} onPage={setPage} busy={guests.isPlaceholderData} />}

            {picked.size > 0 && (
                <div role="region" aria-label={__('Accesos elegidos')} className="imcrm-sticky imcrm-bottom-3 imcrm-z-10 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-popover imcrm-p-2 imcrm-pl-4 imcrm-shadow-imcrm-lg" data-testid="access-bulk">
                    <span className="imcrm-mr-2 imcrm-whitespace-nowrap imcrm-text-sm max-sm:imcrm-flex-1" aria-live="polite">
                        {sprintf(_n('%d acceso elegido', '%d accesos elegidos', picked.size), picked.size)}
                    </span>
                    <Button variant="ghost" size="sm" className="max-sm:imcrm-h-10" onClick={() => setPicked(new Set())}>
                        {__('Cancelar')}
                    </Button>
                    {deadPicked > 0 && (
                        <Button variant="outline" size="sm" className="max-sm:imcrm-h-10" disabled={cut.busy} onClick={() => void cut.renew(selectionItems(picked), deadPicked)}>
                            {__('Volver a compartir')}
                        </Button>
                    )}
                    <LowerMenu busy={cut.busy} onLower={(level) => void cut.lower(selectionItems(picked), level)} />
                    <Button variant="destructive" size="sm" className="max-sm:imcrm-h-10" disabled={cut.busy} onClick={() => void cut.remove(selectionItems(picked), countAccesses(picked.size))} data-testid="access-bulk-remove">
                        {cut.busy && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />}
                        {__('Quitar')}
                    </Button>
                </div>
            )}
        </div>
    );
}

type Cut = ReturnType<typeof useCut>;

function GuestCard({ guest: g, picked, onToggle, cut, deadFirst }: { guest: AccessGuest; picked: ReadonlySet<string>; onToggle: (keys: string[], on: boolean) => void; cut: Cut; deadFirst: boolean }): JSX.Element {
    const [open, setOpen] = useState(false);
    // El listado trae los primeros; el resto se pide al abrirlos todos.
    const full = useAccessGuest(g.user_id, open && g.records_total > g.records.length);
    const all = full.data?.records ?? g.records;
    const ordered = deadFirst ? [...all].sort((a, b) => Number(a.effective !== null) - Number(b.effective !== null)) : all;
    const records = open ? ordered : ordered.slice(0, RECORDS_SHOWN);
    const keys = guestKeys({ ...g, records });
    const allPicked = keys.length > 0 && keys.every((k) => picked.has(k));
    return (
        <li className="imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card" data-testid="access-guest" data-email={g.email}>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2.5 imcrm-p-3">
                {keys.length > 0 && <Pick checked={allPicked} onChange={(on) => onToggle(keys, on)} label={sprintf(__('Elegir todo lo que tiene %s'), g.name)} />}
                <Avatar name={g.name} />
                <div className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-40">
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1">
                        <Link to={accessReviewHref({ subject: { kind: 'person', id: String(g.user_id) } })} className="imcrm-truncate imcrm-text-sm imcrm-font-medium hover:imcrm-underline">
                            {g.name}
                        </Link>
                        <StateBadge state={g.state} />
                        {g.lists.length > 0 && (
                            <Badge variant="warning" data-testid="access-whole-list">
                                {sprintf(_n('%d lista entera', '%d listas enteras', g.lists.length), g.lists.length)}
                            </Badge>
                        )}
                    </div>
                    <p className="imcrm-break-words imcrm-text-xs imcrm-text-muted-foreground">
                        {g.email} · <LastSeen {...g} />
                    </p>
                </div>
                <Button variant="ghost" size="sm" className="imcrm-text-[hsl(var(--imcrm-destructive-ink))] max-sm:imcrm-h-10" disabled={cut.busy} onClick={() => void cut.removeGuest(g)}>
                    {g.lists.length + g.records_total === 0 ? __('Quitar de la empresa') : __('Quitar todo')}
                </Button>
            </div>
            {(g.lists.length > 0 || records.length > 0) && (
                <ul className="imcrm-divide-y imcrm-divide-border imcrm-border-t imcrm-border-border">
                    {g.lists.map((l) => (
                        <AccessRow
                            key={`l${l.list_id}`}
                            picked={picked.has(listKey(g.user_id, l.list_id))}
                            onPick={(on) => onToggle([listKey(g.user_id, l.list_id)], on)}
                            icon={<ListIcon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-warning" aria-hidden />}
                            href={`/lists/${l.slug}/records`}
                            title={l.name}
                            sub={[__('Toda la lista'), ...(l.shared_by ? [sprintf(__('la compartió %1$s el %2$s'), l.shared_by, l.shared_at ? formatDate(parseUtcDate(l.shared_at)) : '')] : [])].join(' · ')}
                            level={l.level}
                            busy={cut.busy}
                            onLower={(level) => void cut.lower([{ kind: 'list', user_id: g.user_id, list_id: l.list_id }], level)}
                            onRemove={() => void cut.remove([{ kind: 'list', user_id: g.user_id, list_id: l.list_id }], sprintf(__('la lista «%s»'), l.name), g.name)}
                        />
                    ))}
                    {records.map((r) => (
                        <AccessRow
                            key={`r${r.share_id}`}
                            picked={picked.has(recordKey(r.share_id))}
                            onPick={(on) => onToggle([recordKey(r.share_id)], on)}
                            icon={<FileText className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />}
                            href={r.issue === 'record_trashed' ? null : `/lists/${r.list_slug}/records/${r.record_id}`}
                            title={r.title}
                            sub={[r.list_name, ...(r.shared_by ? [sprintf(__('lo compartió %1$s el %2$s'), r.shared_by, formatDate(parseUtcDate(r.shared_at)))] : [])].join(' · ')}
                            issue={r.issue ? guestShareIssueText(r.issue, r.shared_by) : null}
                            opens={r.effective !== null}
                            level={r.level}
                            busy={cut.busy}
                            onLower={(level) => void cut.lower([{ kind: 'record', share_id: r.share_id }], level)}
                            onRenew={r.issue !== null && r.issue !== 'record_trashed' ? () => void cut.renew([{ kind: 'record', share_id: r.share_id }], 1) : undefined}
                            onRemove={() => void cut.remove([{ kind: 'record', share_id: r.share_id }], `«${r.title}»`, g.name)}
                        />
                    ))}
                </ul>
            )}
            {g.lists.length === 0 && g.records_total === 0 && <p className="imcrm-border-t imcrm-border-border imcrm-px-3 imcrm-py-2.5 imcrm-text-sm imcrm-text-muted-foreground">{__('Hoy no tiene nada compartido.')}</p>}
            {(g.records_total > RECORDS_SHOWN || open) && (
                <button
                    type="button"
                    onClick={() => setOpen((v) => !v)}
                    aria-expanded={open}
                    className="imcrm-flex imcrm-h-10 imcrm-w-full imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-border-t imcrm-border-border imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-text-foreground"
                    data-testid="access-guest-more"
                >
                    {full.isFetching ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden /> : <ChevronDown className={cn('imcrm-h-3.5 imcrm-w-3.5 imcrm-transition-transform', open && 'imcrm-rotate-180')} aria-hidden />}
                    {open ? __('Ver menos') : sprintf(__('Ver los %d registros'), g.records_total)}
                </button>
            )}
        </li>
    );
}

function Pick({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }): JSX.Element {
    return (
        <label className="-imcrm-my-2 -imcrm-ml-1.5 imcrm-flex imcrm-h-9 imcrm-w-7 imcrm-shrink-0 imcrm-cursor-pointer imcrm-items-center imcrm-justify-center">
            <input type="checkbox" className="imcrm-h-4 imcrm-w-4 imcrm-accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
        </label>
    );
}

function AccessRow({
    picked,
    onPick,
    icon,
    href,
    title,
    sub,
    issue = null,
    opens = true,
    level,
    busy,
    onLower,
    onRenew,
    onRemove,
}: {
    picked: boolean;
    onPick: (on: boolean) => void;
    icon: JSX.Element;
    href: string | null;
    title: string;
    sub: string;
    issue?: string | null;
    /** Hoy no abre: su nivel no significa nada. */
    opens?: boolean;
    level: GuestLevel;
    busy: boolean;
    onLower: (level: LowerLevel) => void;
    onRenew?: () => void;
    onRemove: () => void;
}): JSX.Element {
    return (
        <li className={cn('imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2.5 imcrm-gap-y-1 imcrm-px-3 imcrm-py-2', picked && 'imcrm-bg-primary/5')} data-testid="access-guest-item">
            <Pick checked={picked} onChange={onPick} label={sprintf(__('Elegir «%s»'), title)} />
            {icon}
            <div className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-40">
                {href ? (
                    <Link to={href} className="imcrm-block imcrm-truncate imcrm-text-sm hover:imcrm-underline">
                        {title}
                    </Link>
                ) : (
                    <span className="imcrm-block imcrm-truncate imcrm-text-sm">{title}</span>
                )}
                <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">{sub}</span>
                {issue && (
                    <span className="imcrm-block imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]" data-testid="access-issue">
                        {issue}
                    </span>
                )}
            </div>
            <div className="imcrm-ml-auto imcrm-flex imcrm-items-center imcrm-gap-1">
                {onRenew && (
                    <Button variant="ghost" size="sm" className="imcrm-px-2 imcrm-text-xs max-sm:imcrm-h-10" disabled={busy} onClick={onRenew} aria-label={sprintf(__('Volver a compartir «%s» a tu nombre'), title)} data-testid="access-renew">
                        {__('Volver a compartir')}
                    </Button>
                )}
                {opens && <LowerMenu level={level} busy={busy} onLower={onLower} />}
                <Button variant="ghost" size="icon" className="imcrm-h-8 imcrm-w-8 hover:imcrm-text-destructive max-sm:imcrm-h-10 max-sm:imcrm-w-10" disabled={busy} onClick={onRemove} aria-label={sprintf(__('Quitar «%s»'), title)} title={__('Quitar')}>
                    <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                </Button>
            </div>
        </li>
    );
}

/** El nivel, y a cuáles se puede BAJAR. Subirlo se hace al compartir, no al revisar. */
function LowerMenu({ level, busy, onLower }: { level?: GuestLevel; busy: boolean; onLower: (level: LowerLevel) => void }): JSX.Element {
    const lower = LOWER_LEVELS.filter((l) => level === undefined || GUEST_LEVELS.indexOf(l) < GUEST_LEVELS.indexOf(level));
    if (level !== undefined && lower.length === 0) return <span className="imcrm-px-2 imcrm-text-xs imcrm-text-muted-foreground">{__(GUEST_LEVEL_LABELS[level])}</span>;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant={level ? 'ghost' : 'outline'} size="sm" className={cn('imcrm-gap-1 max-sm:imcrm-h-10', level && 'imcrm-px-2 imcrm-text-xs')} disabled={busy} data-testid="access-lower">
                    {level ? __(GUEST_LEVEL_LABELS[level]) : __('Bajar nivel')}
                    <ChevronDown className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {lower.map((l) => (
                    <DropdownMenuItem key={l} onSelect={() => onLower(l)}>
                        {l === 'view' ? __('Bajar a «Puede ver»') : __('Bajar a «Puede comentar»')}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** Quitar, bajar o volver a abrir: confirma lo que no se deshace solo y cuenta lo que pasó. */
function useCut(done: () => void): {
    remove: (items: AccessGuestItem[], what: string, who?: string) => Promise<void>;
    removeGuest: (g: AccessGuest) => Promise<void>;
    lower: (items: AccessGuestItem[], level: LowerLevel) => Promise<void>;
    renew: (items: AccessGuestItem[], n: number) => Promise<void>;
    busy: boolean;
} {
    const cut = useCutGuestAccess();
    const confirm = useConfirm();
    const toast = useToast();
    const run = async (input: CutGuestAccessInput, said: (changed: number) => string): Promise<void> => {
        try {
            const r = await cut.mutateAsync(input);
            const left = r.guests_removed.length > 0 ? sprintf(_n('%s se quedó sin nada y salió de la empresa.', '%s se quedaron sin nada y salieron de la empresa.', r.guests_removed.length), r.guests_removed.join(', ')) : undefined;
            if (r.changed === 0) toast.success(__('No había nada que cambiar.'));
            else toast.success(said(r.changed), left);
            done();
        } catch (err) {
            toast.error(__('No se pudo cambiar el acceso.'), err instanceof Error ? err.message : undefined);
        }
    };
    const removed = (n: number): string => sprintf(_n('Se quitó %d acceso.', 'Se quitaron %d accesos.', n), n);
    return {
        busy: cut.isPending,
        remove: async (items, what, who) => {
            const ok = await confirm({
                title: who ? sprintf(__('¿Quitarle a %1$s %2$s?'), who, what) : sprintf(__('¿Quitar %s?'), what),
                description: __('Deja de abrir al instante. Quien se quede sin nada compartido sale de la empresa; puedes volver a compartirle cuando quieras.'),
                confirmLabel: __('Quitar'),
                destructive: true,
            });
            if (ok) await run({ action: 'remove', items }, removed);
        },
        removeGuest: async (g) => {
            const empty = g.lists.length + g.records_total === 0;
            const ok = await confirm({
                title: sprintf(empty ? __('¿Quitar a %s de la empresa?') : __('¿Quitarle todo a %s?'), g.name),
                description: empty ? __('Hoy no tiene nada compartido. Su cuenta queda: puede ser invitada de otras empresas, o de esta si vuelves a compartirle algo.') : sprintf(__('Tiene %1$s y %2$s. Deja de ver todo al instante y sale de la empresa. Su cuenta queda: puede ser invitada de otras empresas.'), sprintf(_n('%d lista entera', '%d listas enteras', g.lists.length), g.lists.length), sprintf(_n('%d registro', '%d registros', g.records_total), g.records_total)),
                confirmLabel: empty ? __('Quitar') : __('Quitar todo'),
                destructive: true,
            });
            if (ok) await run({ action: 'remove', items: [{ kind: 'guest', user_id: g.user_id }] }, removed);
        },
        // Bajar se deshace compartiendo de nuevo: no hace falta preguntar.
        lower: (items, level) => run({ action: 'lower', level, items }, (n) => sprintf(_n('%1$d acceso ahora es «%2$s».', '%1$d accesos ahora son «%2$s».', n), n, __(GUEST_LEVEL_LABELS[level]))),
        renew: async (items, n) => {
            const ok = await confirm({
                title: n === 1 ? __('¿Volver a compartir este registro?') : sprintf(__('¿Volver a compartir %d registros?'), n),
                description: __('Queda compartido a tu nombre: la persona verá lo mismo que ves tú en ese registro, también los campos que antes no veía.'),
                confirmLabel: __('Volver a compartir'),
            });
            if (ok) await run({ action: 'renew', items }, (c) => sprintf(_n('%d registro vuelve a abrir.', '%d registros vuelven a abrir.', c), c));
        },
    };
}
