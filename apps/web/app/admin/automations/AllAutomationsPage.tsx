import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertCircle, ArrowDownUp, History, Hourglass, Layers, Pause, Play, Search, X, Zap } from 'lucide-react';
import { AUTOMATION_USAGE_DAYS, type AutomationOverviewRow } from '@imagina-base/shared';

import { IconSquare } from '@/admin/lists/FolderBadge';
import { LoadError } from '@/components/LoadError';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useAutomationOverview, useSetAutomationsActive } from '@/hooks/useAutomations';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { __, sprintf } from '@/lib/i18n';
import { DEFAULT_LIST_ICON, listColor, listIcon } from '@/lib/listIcons';
import { loadFailed } from '@/lib/queryState';
import { usePersistedChoice } from '@/lib/usePersistedChoice';
import { cn } from '@/lib/utils';

import { AutomationRunsDrawer } from './AutomationRunsDrawer';
import { LastRun, SwitchPill } from './AutomationRow';
import { ChoiceMenu, StatusChip } from './automationControls';
import { actionMetaFor, triggerMetaFor } from './automationMeta';
import {
    OVERVIEW_SORT,
    overviewCounts,
    overviewSections,
    rowIdle,
    type OverviewFilter,
    type OverviewGroup,
    type OverviewSort,
} from './automationOverview';

const SORT_LABELS: Record<OverviewSort, string> = {
    name: __('Por nombre'),
    runs: __('Las que más corren'),
    failed: __('Las que más fallan'),
    last_run: __('Última corrida'),
};
const GROUP_LABELS: Record<OverviewGroup, string> = { list: __('Por lista'), none: __('Sin agrupar') };
const GROUPS = Object.keys(GROUP_LABELS) as OverviewGroup[];

/** Qué hace, en palabras: el disparador y sus pasos (también es lo que se busca). */
function flowText(a: AutomationOverviewRow): string {
    return [triggerMetaFor(a.trigger_type).title, ...a.action_types.map((t) => actionMetaFor(t).title)].join(' ');
}

/**
 * v0.1.521 (E8) — Todas las automatizaciones de la empresa, sin entrar lista
 * por lista: cuáles corren y cuánto, cuáles fallan, cuáles están activas sin
 * uso, y pausar o activar varias a la vez.
 */
export function AllAutomationsPage(): JSX.Element {
    const navigate = useNavigate();
    const toast = useToast();
    const narrow = useMediaQuery('(max-width: 639px)');
    const overview = useAutomationOverview();
    const setActive = useSetAutomationsActive();
    const [filter, setFilter] = useState<OverviewFilter>('all');
    const [query, setQuery] = useState('');
    const [sort, setSort] = usePersistedChoice<OverviewSort>('imcrm:automations-all:sort', OVERVIEW_SORT, 'name');
    const [group, setGroup] = usePersistedChoice<OverviewGroup>('imcrm:automations-all:group', GROUPS, 'list');
    const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
    const [runsFor, setRunsFor] = useState<AutomationOverviewRow | null>(null);

    const data = overview.data;
    const rows = useMemo(() => data?.automations ?? [], [data]);
    const lists = useMemo(() => new Map((data?.lists ?? []).map((l) => [l.id, l])), [data]);
    const counts = useMemo(() => overviewCounts(rows), [rows]);
    const sections = useMemo(
        () => (data ? overviewSections(data, { filter, query, sort, group, text: flowText }) : []),
        [data, filter, query, sort, group],
    );
    const visibleIds = useMemo(() => sections.flatMap((s) => s.items.map((a) => a.id)), [sections]);
    const selectedRows = useMemo(() => rows.filter((a) => selected.has(a.id)), [rows, selected]);

    const toggle = (ids: number[], on: boolean): void =>
        setSelected((prev) => {
            const next = new Set(prev);
            for (const id of ids) {
                if (on) next.add(id);
                else next.delete(id);
            }
            return next;
        });

    const apply = async (ids: number[], active: boolean): Promise<void> => {
        try {
            const res = await setActive.mutateAsync({ ids, active });
            const n = res.updated.length;
            if (res.failed.length > 0) {
                toast.error(
                    active ? __('Algunas no se activaron') : __('Algunas no se pausaron'),
                    res.failed.slice(0, 3).map((f) => `${f.name}: ${f.message}`).join(' · '),
                );
            } else if (ids.length > 1) {
                toast.success(
                    active
                        ? n === 1 ? __('Se activó 1') : sprintf(__('Se activaron %d'), n)
                        : n === 1 ? __('Se pausó 1') : sprintf(__('Se pausaron %d'), n),
                );
            }
        } catch (err) {
            toast.error(active ? __('No se pudo activar') : __('No se pudo pausar'), err instanceof Error ? err.message : undefined);
        }
    };

    const subtitle = data
        ? [
              sprintf(
                  __('%1$s en %2$s'),
                  counts.all === 1 ? __('1 automatización') : sprintf(__('%d automatizaciones'), counts.all),
                  data.lists.length === 1 ? __('1 lista') : sprintf(__('%d listas'), data.lists.length),
              ),
              data.max_active !== null
                  ? sprintf(__('%1$d activas de las %2$d de tu plan'), data.active, data.max_active)
                  : counts.active === 1 ? __('1 activa') : sprintf(__('%d activas'), counts.active),
          ].join(' · ')
        : '';

    return (
        <div className="imcrm-mx-auto imcrm-flex imcrm-w-full imcrm-max-w-[1040px] imcrm-flex-col imcrm-gap-5" data-testid="all-automations">
            <header>
                <h1 className="imcrm-text-xl imcrm-font-semibold imcrm-tracking-tight">{__('Todas las automatizaciones')}</h1>
                <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground" data-testid="all-automations-subtitle">
                    {subtitle || __('Las de todas tus listas, en un solo lugar.')}
                </p>
            </header>

            {loadFailed(overview) && <LoadError query={overview} title={__('No se pudieron cargar las automatizaciones')} />}

            {overview.isLoading ? (
                <ul className="imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-xl imcrm-border imcrm-border-border" aria-hidden>
                    {[0, 1, 2, 3].map((i) => <li key={i} className="imcrm-h-16 imcrm-animate-pulse imcrm-bg-muted/20" />)}
                </ul>
            ) : data && rows.length === 0 ? (
                <EmptyState
                    icon={Zap}
                    title={__('Aún no hay automatizaciones')}
                    description={__('Se crean desde cada lista, en su botón «Automatizaciones». También puedes empezar por una idea lista para activar.')}
                    action={<Button asChild><Link to="/ideas">{__('Ver ideas')}</Link></Button>}
                />
            ) : data ? (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-4">
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5" data-tour="all-automations-toolbar">
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                            <div className="imcrm-relative imcrm-min-w-0 imcrm-flex-1 sm:imcrm-max-w-sm">
                                <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-2.5 imcrm-top-1/2 imcrm-h-4 imcrm-w-4 imcrm--translate-y-1/2 imcrm-text-muted-foreground" aria-hidden />
                                <input
                                    type="search"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                                    placeholder={narrow ? __('Buscar…') : __('Buscar por nombre, lista o lo que hace…')}
                                    aria-label={__('Buscar automatizaciones')}
                                    className="imcrm-h-9 imcrm-w-full imcrm-rounded-lg imcrm-border imcrm-border-input imcrm-bg-background imcrm-pl-8 imcrm-pr-3 imcrm-text-sm focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                                    data-testid="all-automations-search"
                                />
                            </div>
                            <div className="imcrm-ml-auto imcrm-flex imcrm-items-center imcrm-gap-1.5">
                                <ChoiceMenu icon={Layers} label={GROUP_LABELS[group]} title={__('Agrupar')} options={GROUPS.map((v) => ({ value: v, label: GROUP_LABELS[v] }))} value={group} onChange={setGroup} testId="all-automations-group" />
                                <ChoiceMenu icon={ArrowDownUp} label={SORT_LABELS[sort]} title={__('Ordenar')} options={OVERVIEW_SORT.map((v) => ({ value: v, label: SORT_LABELS[v] }))} value={sort} onChange={setSort} testId="all-automations-sort" />
                            </div>
                        </div>
                        <div className="imcrm--mx-1 imcrm-flex imcrm-gap-1.5 imcrm-overflow-x-auto imcrm-px-1 imcrm-pb-0.5" role="tablist" aria-label={__('Filtrar por estado')}>
                            <StatusChip value="all" current={filter} count={counts.all} label={__('Todas')} onPick={setFilter} />
                            <StatusChip value="active" current={filter} count={counts.active} label={__('Activas')} onPick={setFilter} />
                            <StatusChip value="paused" current={filter} count={counts.paused} label={__('Pausadas')} onPick={setFilter} />
                            <StatusChip value="failed" current={filter} count={counts.failed} label={__('Con fallas')} onPick={setFilter} danger />
                            <StatusChip value="idle" current={filter} count={counts.idle} label={__('Activas sin uso')} onPick={setFilter} />
                        </div>
                        {(filter === 'failed' || filter === 'idle') && (
                            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                {filter === 'failed'
                                    ? sprintf(__('Fallaron la última vez o alguna en los últimos %d días.'), AUTOMATION_USAGE_DAYS)
                                    : sprintf(__('Están activas pero no corrieron en los últimos %d días: revisa si todavía hacen falta.'), AUTOMATION_USAGE_DAYS)}
                            </p>
                        )}
                    </div>

                    {selected.size > 0 && (
                        <div
                            className="imcrm-sticky imcrm-top-0 imcrm-z-20 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-xl imcrm-border imcrm-border-primary/30 imcrm-bg-card imcrm-px-3 imcrm-py-2 imcrm-shadow-imcrm-md"
                            data-testid="all-automations-bulk"
                        >
                            <span className="imcrm-text-sm imcrm-font-medium">
                                {selected.size === 1 ? __('1 seleccionada') : sprintf(__('%d seleccionadas'), selected.size)}
                            </span>
                            <Button variant="ghost" size="sm" className="imcrm-h-8 imcrm-text-xs" onClick={() => toggle(visibleIds, true)} disabled={visibleIds.every((id) => selected.has(id))}>
                                {sprintf(__('Seleccionar las %d'), visibleIds.length)}
                            </Button>
                            <div className="imcrm-ml-auto imcrm-flex imcrm-items-center imcrm-gap-1.5">
                                <Button variant="outline" size="sm" className="imcrm-h-8 imcrm-gap-1.5" disabled={setActive.isPending || selectedRows.every((a) => a.is_active)} onClick={() => void apply([...selected], true)} data-testid="all-automations-activate">
                                    <Play className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                    {__('Activar')}
                                </Button>
                                <Button variant="outline" size="sm" className="imcrm-h-8 imcrm-gap-1.5" disabled={setActive.isPending || selectedRows.every((a) => !a.is_active)} onClick={() => void apply([...selected], false)} data-testid="all-automations-pause">
                                    <Pause className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                    {__('Pausar')}
                                </Button>
                                <Button variant="ghost" size="icon" className="imcrm-h-8 imcrm-w-8" onClick={() => setSelected(new Set())} aria-label={__('Quitar la selección')} title={__('Quitar la selección')}>
                                    <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                </Button>
                            </div>
                        </div>
                    )}

                    {sections.length === 0 && (
                        <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-rounded-xl imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-4 imcrm-py-10 imcrm-text-center" data-testid="all-automations-no-match">
                            <p className="imcrm-text-sm imcrm-font-medium">
                                {filter === 'failed' && query === '' ? __('Ninguna falló en los últimos 30 días') : __('Ninguna coincide')}
                            </p>
                            <Button variant="outline" size="sm" onClick={() => { setQuery(''); setFilter('all'); }}>{__('Ver todas')}</Button>
                        </div>
                    )}

                    {sections.map((s) => {
                        const ids = s.items.map((a) => a.id);
                        const all = ids.every((id) => selected.has(id));
                        return (
                            <section key={s.key} className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="all-automations-section" data-key={s.key}>
                                {s.list && (
                                    <h2 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-px-3 imcrm-text-sm imcrm-font-semibold sm:imcrm-px-4">
                                        <input
                                            type="checkbox"
                                            checked={all}
                                            ref={(el) => { if (el) el.indeterminate = !all && ids.some((id) => selected.has(id)); }}
                                            onChange={(e) => toggle(ids, e.target.checked)}
                                            aria-label={sprintf(__('Seleccionar todas las de «%s»'), s.list.name)}
                                            className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-cursor-pointer imcrm-accent-[hsl(var(--imcrm-primary))]"
                                        />
                                        <IconSquare icon={listIcon(s.list.icon) ?? DEFAULT_LIST_ICON} color={listColor(s.list.color)} size="sm" />
                                        <Link to={`/lists/${s.list.slug}/automations`} className="imcrm-min-w-0 imcrm-truncate hover:imcrm-underline" title={__('Abrir las automatizaciones de esta lista')}>
                                            {s.list.name}
                                        </Link>
                                        <span className="imcrm-text-xs imcrm-font-normal imcrm-tabular-nums imcrm-text-muted-foreground">{s.items.length}</span>
                                    </h2>
                                )}
                                <ul className="imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card">
                                    {s.items.map((a) => (
                                        <OverviewRow
                                            key={a.id}
                                            row={a}
                                            listName={s.list ? null : (lists.get(a.list_id)?.name ?? null)}
                                            selected={selected.has(a.id)}
                                            onSelect={(on) => toggle([a.id], on)}
                                            onOpen={() => navigate(`/lists/${lists.get(a.list_id)?.slug ?? a.list_id}/automations/${a.id}`)}
                                            onToggle={() => void apply([a.id], !a.is_active)}
                                            onShowRuns={() => setRunsFor(a)}
                                        />
                                    ))}
                                </ul>
                            </section>
                        );
                    })}

                    {data.hidden_lists > 0 && (
                        <p className="imcrm-text-xs imcrm-text-muted-foreground" data-testid="all-automations-hidden">
                            {data.hidden_lists === 1
                                ? __('Hay 1 lista más con automatizaciones que no ves entera: las suyas las maneja un administrador.')
                                : sprintf(__('Hay %d listas más con automatizaciones que no ves enteras: las suyas las maneja un administrador.'), data.hidden_lists)}
                        </p>
                    )}
                </div>
            ) : null}

            {runsFor !== null && <AutomationRunsDrawer automation={runsFor} open onOpenChange={(o) => !o && setRunsFor(null)} />}
        </div>
    );
}

function OverviewRow({
    row: a,
    listName,
    selected,
    onSelect,
    onOpen,
    onToggle,
    onShowRuns,
}: {
    row: AutomationOverviewRow;
    listName: string | null;
    selected: boolean;
    onSelect: (on: boolean) => void;
    onOpen: () => void;
    onToggle: () => void;
    onShowRuns: () => void;
}): JSX.Element {
    const trigger = triggerMetaFor(a.trigger_type);
    const shown = a.action_types.slice(0, 3);
    const extra = a.action_types.length - shown.length;
    const failing = a.last_run?.status === 'failed' || a.last_run?.status === 'with_errors';
    const usage =
        a.runs === 0
            ? rowIdle(a) ? __('Sin corridas en 30 días') : null
            : [
                  a.runs === 1 ? __('1 corrida') : sprintf(__('%s corridas'), a.runs.toLocaleString('es')),
                  a.failed > 0 ? (a.failed === 1 ? __('1 falló') : sprintf(__('%s fallaron'), a.failed.toLocaleString('es'))) : null,
              ].filter(Boolean).join(' · ');
    const status = (
        <>
            <LastRun run={a.last_run} onShowRuns={onShowRuns} />
            {usage && (
                <span className={cn('imcrm-text-[11px] imcrm-tabular-nums', a.failed > 0 ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground')} title={__('En los últimos 30 días')} data-testid="all-automation-usage">
                    {usage}
                </span>
            )}
            {a.waiting_runs > 0 && (
                <span className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-text-[hsl(var(--imcrm-info-ink))]">
                    <Hourglass className="imcrm-h-3 imcrm-w-3" aria-hidden />
                    {sprintf(__('%d en espera'), a.waiting_runs)}
                </span>
            )}
        </>
    );
    return (
        <li
            className={cn('imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-3 imcrm-px-3 imcrm-py-2.5 imcrm-transition-colors sm:imcrm-px-4', selected ? 'imcrm-bg-primary/5' : 'hover:imcrm-bg-accent/40')}
            onClick={onOpen}
            data-testid="all-automation-row"
            data-id={a.id}
            data-active={a.is_active ? 'true' : 'false'}
        >
            <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-2.5 imcrm-pt-0.5" onClick={(e) => e.stopPropagation()}>
                <input
                    type="checkbox"
                    checked={selected}
                    onChange={(e) => onSelect(e.target.checked)}
                    aria-label={sprintf(__('Seleccionar «%s»'), a.name)}
                    className="imcrm-h-4 imcrm-w-4 imcrm-cursor-pointer imcrm-accent-[hsl(var(--imcrm-primary))]"
                    data-testid="all-automation-select"
                />
                <SwitchPill active={a.is_active} disabled={false} onToggle={onToggle} />
            </div>
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-0.5">
                <div className="imcrm-flex imcrm-min-w-0 imcrm-items-baseline imcrm-gap-2">
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onOpen(); }}
                        className={cn('imcrm-truncate imcrm-rounded-sm imcrm-text-left imcrm-text-sm imcrm-font-semibold focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring', !a.is_active && 'imcrm-text-muted-foreground')}
                    >
                        {a.name}
                    </button>
                    {listName !== null && <span className="imcrm-shrink-0 imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground">{listName}</span>}
                </div>
                <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-wrap imcrm-items-center imcrm-gap-x-1.5 imcrm-gap-y-0.5 imcrm-text-xs imcrm-text-muted-foreground">
                    <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1 imcrm-font-medium imcrm-text-foreground/75">
                        <trigger.icon className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0" aria-hidden />
                        <span className="imcrm-truncate">{trigger.title}</span>
                    </span>
                    {shown.map((t, i) => {
                        const meta = actionMetaFor(t);
                        return (
                            <span key={i} className="imcrm-flex imcrm-items-center imcrm-gap-1">
                                <span aria-hidden className="imcrm-text-muted-foreground/50">→</span>
                                <meta.icon className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0" aria-hidden />
                                {meta.title}
                            </span>
                        );
                    })}
                    {extra > 0 && <span className="imcrm-rounded imcrm-bg-muted imcrm-px-1 imcrm-text-[10.5px] imcrm-font-medium">{sprintf(__('+%d más'), extra)}</span>}
                </div>
                {failing && a.last_run?.error && (
                    <button
                        type="button"
                        className={cn('imcrm-flex imcrm-w-fit imcrm-max-w-full imcrm-items-start imcrm-gap-1 imcrm-text-left imcrm-text-xs hover:imcrm-underline', a.last_run.status === 'failed' ? 'imcrm-text-destructive' : 'imcrm-text-warning')}
                        onClick={(e) => { e.stopPropagation(); onShowRuns(); }}
                    >
                        <AlertCircle className="imcrm-mt-px imcrm-h-3 imcrm-w-3 imcrm-shrink-0" aria-hidden />
                        <span className="imcrm-line-clamp-1">{a.last_run.error}</span>
                    </button>
                )}
                <div className="imcrm-mt-0.5 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-3 imcrm-gap-y-0.5 sm:imcrm-hidden">{status}</div>
            </div>
            <div className="imcrm-hidden imcrm-w-44 imcrm-shrink-0 imcrm-flex-col imcrm-items-end imcrm-gap-0.5 sm:imcrm-flex">{status}</div>
            <Button
                variant="ghost"
                size="icon"
                className="imcrm-hidden imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-text-muted-foreground hover:imcrm-text-foreground sm:imcrm-inline-flex"
                onClick={(e) => { e.stopPropagation(); onShowRuns(); }}
                aria-label={sprintf(__('Historial de «%s»'), a.name)}
                title={__('Historial')}
            >
                <History className="imcrm-h-4 imcrm-w-4" aria-hidden />
            </Button>
        </li>
    );
}
