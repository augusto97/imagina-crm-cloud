import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AlarmClock, Bell, Bot, Check, CheckCircle2, ClipboardCheck, Clock, Eye, EyeOff, ListChecks, ListTodo, Loader2, MessageSquare, Plus, Trash2, UsersRound, X } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MyWorkChecklistItem, MyWorkComment, MyWorkItem, ReminderDto } from '@imagina-base/shared';

import { LoadError, StaleNotice } from '@/components/LoadError';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { OptionChip } from '@/admin/records/renderCellValue';
import { IconSquare } from '@/admin/lists/FolderBadge';
import { TeamChips } from '@/components/fields/TeamChip';
import { useTeamDirectory } from '@/hooks/useTeams';
import { notificationKeys, useDeleteReminder, useMyWork, useSetFollow, useUpdateReminder } from '@/hooks/useNotifications';
import { invalidateForList, markLocalRecordsChange, recordsKeys } from '@/hooks/useRecords';
import { useResolveComment } from '@/hooks/useComments';
import { api, ApiError } from '@/lib/api';
import { getBootData } from '@/lib/boot';
import { __, sprintf } from '@/lib/i18n';
import { DEFAULT_LIST_ICON, listColor, listIcon } from '@/lib/listIcons';
import { browserTimeZone, formatDateStr, formatDateTime, formatDateTimeStr, getTenantTimeZone } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { DUE_GROUPS, groupChecklistWork, groupWork } from './myWorkGroups';
import { ReminderForm } from './ReminderForm';
import { TimesheetTab } from './TimesheetTab';
import { MyApprovalsTab } from '@/admin/approvals/MyApprovalsTab';
import { useMyApprovals } from '@/hooks/useApprovals';
import { MyAgentProposalsTab } from '@/admin/agents/AgentProposals';
import { useMyAgentProposals } from '@/hooks/useAiAgents';
import { CAP, useCan } from '@/lib/permissions';
import { loadFailed } from '@/lib/queryState';

type Tab = 'assigned' | 'teams' | 'hours' | 'approvals' | 'agents' | 'reminders' | 'following';

const TABS: readonly Tab[] = ['assigned', 'teams', 'hours', 'approvals', 'agents', 'reminders', 'following'];

function readTab(raw: string | null): Tab {
    return (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'assigned';
}

/**
 * v0.1.276 (ADR-S40) — «Mi trabajo»: lo que la persona tiene asignado en
 * TODAS las listas (por los campos Persona), agrupado por vencimiento, sus
 * recordatorios y los registros que sigue. Una sola request (`/me/work`), con
 * el ACL de cada lista aplicado en el servidor.
 */
export function MyWorkPage(): JSX.Element {
    const [params, setParams] = useSearchParams();
    const tab: Tab = readTab(params.get('tab'));
    const work = useMyWork();
    // C5 — lo que espera mi aprobación y lo que pedí.
    const approvals = useMyApprovals();
    // E6 — lo que proponen los agentes de IA que reviso.
    const agentProposals = useMyAgentProposals();
    const canManageAgents = useCan(CAP.MANAGE_AI_AGENTS);
    const tz = getTenantTimeZone() ?? browserTimeZone() ?? 'UTC';
    const groups = useMemo(() => groupWork(work.data?.assigned ?? [], tz), [work.data, tz]);
    // A9 — los ítems de checklist asignados, en los mismos grupos.
    const itemGroups = useMemo(() => groupChecklistWork(work.data?.checklist_items ?? [], tz), [work.data, tz]);
    // C1 — lo asignado a uno de MIS equipos, con los mismos grupos por fecha.
    const teamGroups = useMemo(() => groupWork(work.data?.teams ?? [], tz), [work.data, tz]);
    const teamDir = useTeamDirectory();
    const myTeamCount = useMemo(() => {
        const me = getBootData().user.id;
        return [...teamDir.map.values()].filter((t) => t.members.some((m) => m.user_id === me)).length;
    }, [teamDir.map]);

    const setTab = (t: Tab): void => {
        const next = new URLSearchParams(params);
        if (t === 'assigned') next.delete('tab');
        else next.set('tab', t);
        setParams(next, { replace: true });
    };

    const counts = {
        assigned: (work.data?.assigned.length ?? 0) + (work.data?.checklist_items?.length ?? 0) + (work.data?.comments?.length ?? 0),
        teams: work.data?.teams?.length ?? 0,
        hours: 0,
        approvals: approvals.data?.pending_count ?? 0,
        agents: agentProposals.data?.pending.length ?? 0,
        reminders: work.data?.reminders.length ?? 0,
        following: work.data?.following.length ?? 0,
    };

    return (
        <div className="imcrm-mx-auto imcrm-flex imcrm-w-full imcrm-max-w-5xl imcrm-flex-col imcrm-gap-4 imcrm-py-2" data-testid="my-work">
            <header className="imcrm-flex imcrm-flex-wrap imcrm-items-end imcrm-justify-between imcrm-gap-2">
                <div>
                    <h1 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-xl imcrm-font-semibold">
                        <ListChecks className="imcrm-h-5 imcrm-w-5 imcrm-text-muted-foreground" />
                        {__('Mi trabajo')}
                    </h1>
                    <p className="imcrm-text-sm imcrm-text-muted-foreground">
                        {__('Lo que tienes asignado en todas las listas, lo que espera tu aprobación, tus recordatorios y lo que sigues.')}
                    </p>
                </div>
                <Link to="/settings?s=avisos" className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-text-foreground">
                    <Bell className="imcrm-h-3.5 imcrm-w-3.5" />
                    {__('Avisos y resumen diario')}
                </Link>
            </header>

            <div role="tablist" className="imcrm-flex imcrm-gap-1 imcrm-overflow-x-auto imcrm-border-b imcrm-border-border">
                {(
                    [
                        ['assigned', __('Asignado a mí'), ListChecks],
                        ['teams', __('De mis equipos'), UsersRound],
                        // v0.1.508 (I11) — la hoja de horas de la semana.
                        ['hours', __('Horas'), Clock],
                        ['approvals', __('Aprobaciones'), ClipboardCheck],
                        ['agents', __('Agentes'), Bot],
                        ['reminders', __('Recordatorios'), AlarmClock],
                        ['following', __('Siguiendo'), Eye],
                    ] as const
                )
                    // E6 — la pestaña «Agentes» aparece si hay algo que revisar (o quien los administra).
                    .filter(([key]) => key !== 'agents' || counts.agents > 0 || canManageAgents || tab === 'agents')
                    .map(([key, label, Icon]) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => setTab(key)}
                        className={cn(
                            '-imcrm-mb-px imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5 imcrm-border-b-2 imcrm-px-3 imcrm-py-2 imcrm-text-sm',
                            tab === key ? 'imcrm-border-primary imcrm-font-medium' : 'imcrm-border-transparent imcrm-text-muted-foreground hover:imcrm-text-foreground',
                        )}
                        data-testid={`my-work-tab-${key}`}
                    >
                        <Icon className="imcrm-h-4 imcrm-w-4" />
                        {label}
                        {work.data && key !== 'hours' && (
                            <span
                                className={cn(
                                    'imcrm-rounded-full imcrm-px-1.5 imcrm-text-[11px]',
                                    (key === 'approvals' && counts.approvals > 0) || (key === 'agents' && counts.agents > 0)
                                        ? 'imcrm-bg-amber-500/15 imcrm-font-medium imcrm-text-amber-800 dark:imcrm-text-amber-300'
                                        : 'imcrm-bg-muted imcrm-text-muted-foreground',
                                )}
                                data-testid={`my-work-count-${key}`}
                            >
                                {counts[key]}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {(tab === 'assigned' || tab === 'teams' || tab === 'reminders' || tab === 'following') && !loadFailed(work) && <StaleNotice query={work} />}

            {tab === 'hours' ? (
                <TimesheetTab />
            ) : tab === 'approvals' ? (
                <MyApprovalsTab query={approvals} />
            ) : tab === 'agents' ? (
                <MyAgentProposalsTab query={agentProposals} />
            ) : work.isLoading ? (
                <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                    <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                    {__('Cargando…')}
                </p>
            ) : loadFailed(work) ? (
                <LoadError query={work} title={__('No se pudo cargar tu trabajo')} />
            ) : tab === 'assigned' ? (
                counts.assigned === 0 ? (
                    <Empty
                        icon={ListChecks}
                        title={__('No tienes nada asignado')}
                        text={
                            (work.data?.lists_with_assignee ?? 0) === 0
                                ? __('Para asignar registros, una lista necesita un campo de tipo Persona (por ejemplo «Responsable»).')
                                : __('Cuando alguien te ponga como responsable de un registro, aparece aquí.')
                        }
                    />
                ) : (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-4">
                        {/* v0.1.507 (C11) — comentarios que te asignaron y siguen sin resolver. */}
                        {(work.data?.comments?.length ?? 0) > 0 && (
                            <section data-testid="my-work-comments">
                                <h2 className="imcrm-mb-1.5 imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                                    {__('Comentarios para ti')}
                                    <span className="imcrm-font-normal">{work.data?.comments?.length}</span>
                                </h2>
                                <Card>
                                    <ul className="imcrm-divide-y imcrm-divide-border">
                                        {(work.data?.comments ?? []).map((c) => (
                                            <CommentWorkRow key={`comment:${c.comment_id}`} item={c} />
                                        ))}
                                    </ul>
                                </Card>
                            </section>
                        )}
                        {DUE_GROUPS.map((g) => {
                            const items = groups.get(g.key) ?? [];
                            const checks = itemGroups.get(g.key) ?? [];
                            if (items.length === 0 && checks.length === 0) return null;
                            return (
                                <section key={g.key} data-due-group={g.key}>
                                    <h2
                                        className={cn(
                                            'imcrm-mb-1.5 imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide',
                                            g.key === 'overdue' ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground',
                                        )}
                                    >
                                        {__(g.label)}
                                        <span className="imcrm-font-normal">{items.length + checks.length}</span>
                                    </h2>
                                    <Card>
                                        <ul className="imcrm-divide-y imcrm-divide-border">
                                            {items.map((i) => (
                                                <WorkRow key={`${i.list_id}:${i.record_id}`} item={i} overdue={g.key === 'overdue'} />
                                            ))}
                                            {checks.map((i) => (
                                                <ChecklistWorkRow key={`item:${i.item_id}`} item={i} overdue={g.key === 'overdue'} />
                                            ))}
                                        </ul>
                                    </Card>
                                </section>
                            );
                        })}
                        {work.data?.truncated && (
                            <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Se muestran los primeros resultados de cada lista.')}</p>
                        )}
                    </div>
                )
            ) : tab === 'teams' ? (
                counts.teams === 0 ? (
                    <Empty
                        icon={UsersRound}
                        action={myTeamCount === 0 ? 'teams' : 'lists'}
                        title={myTeamCount === 0 ? __('No estás en ningún equipo') : __('Nada asignado a tus equipos')}
                        text={
                            myTeamCount === 0
                                ? __('Quien administra la empresa arma los equipos en Ajustes → Equipos.')
                                : __('Cuando un registro se asigne a uno de tus equipos con un campo «Equipo», aparece aquí.')
                        }
                    />
                ) : (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-4" data-testid="my-work-teams">
                        {DUE_GROUPS.map((g) => {
                            const items = teamGroups.get(g.key) ?? [];
                            if (items.length === 0) return null;
                            return (
                                <section key={g.key} data-due-group={g.key}>
                                    <h2
                                        className={cn(
                                            'imcrm-mb-1.5 imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide',
                                            g.key === 'overdue' ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground',
                                        )}
                                    >
                                        {__(g.label)}
                                        <span className="imcrm-font-normal">{items.length}</span>
                                    </h2>
                                    <Card>
                                        <ul className="imcrm-divide-y imcrm-divide-border">
                                            {items.map((i) => (
                                                <WorkRow key={`${i.list_id}:${i.record_id}`} item={i} overdue={g.key === 'overdue'} />
                                            ))}
                                        </ul>
                                    </Card>
                                </section>
                            );
                        })}
                    </div>
                )
            ) : tab === 'reminders' ? (
                <RemindersTab reminders={work.data?.reminders ?? []} />
            ) : counts.following === 0 ? (
                <Empty
                    icon={Eye}
                    title={__('No sigues ningún registro')}
                    text={__('Sigues automáticamente lo que creas, comentas o te asignan. Desde la ficha de un registro también puedes tocar «Seguir».')}
                />
            ) : (
                <Card>
                    <ul className="imcrm-divide-y imcrm-divide-border">
                        {work.data!.following.map((i) => (
                            <WorkRow key={`${i.list_id}:${i.record_id}`} item={i} following />
                        ))}
                    </ul>
                </Card>
            )}
        </div>
    );
}

function Empty({ icon: Icon, title, text, action = 'lists' }: { icon: typeof Bell; title: string; text: string; action?: 'lists' | 'teams' | null }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-6 imcrm-py-12 imcrm-text-center">
            <Icon className="imcrm-h-7 imcrm-w-7 imcrm-text-muted-foreground" />
            <p className="imcrm-text-sm imcrm-font-medium">{title}</p>
            <p className="imcrm-max-w-md imcrm-text-xs imcrm-text-muted-foreground">{text}</p>
            {/* v0.1.509 (K2) — un vacío siempre ofrece a dónde ir. */}
            {action !== null && (
                <Button asChild size="sm" variant="outline" className="imcrm-mt-1">
                    <Link to={action === 'teams' ? '/settings?s=equipos' : '/lists'} data-testid="my-work-empty-action">
                        {action === 'teams' ? __('Ver los equipos') : __('Ir a mis listas')}
                    </Link>
                </Button>
            )}
        </div>
    );
}

function WorkRow({ item, overdue = false, following = false }: { item: MyWorkItem; overdue?: boolean; following?: boolean }): JSX.Element {
    const unfollow = useSetFollow(item.list_id, item.record_id);
    const teamDir = useTeamDirectory();
    const due = item.due ? (item.due_is_datetime ? formatDateTimeStr(item.due) : formatDateStr(item.due.slice(0, 10))) : null;
    return (
        <li className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-px-3 imcrm-py-2.5" data-work-item={item.record_id}>
            <IconSquare icon={listIcon(item.list_icon) ?? DEFAULT_LIST_ICON} color={listColor(item.list_color)} size="sm" />
            <div className="imcrm-min-w-0 imcrm-flex-1">
                <Link to={`/lists/${item.list_slug}/records/${item.record_id}`} className="imcrm-block imcrm-truncate imcrm-text-sm imcrm-font-medium hover:imcrm-underline">
                    {item.title}
                </Link>
                <p className="imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">{item.list_name}</p>
            </div>
            {item.team_ids && item.team_ids.length > 0 && (
                <span className="imcrm-hidden imcrm-max-w-[40%] sm:imcrm-inline-flex">
                    <TeamChips ids={item.team_ids} teams={teamDir.map} known={teamDir.loaded} />
                </span>
            )}
            {item.status_label && (
                <span className="imcrm-hidden sm:imcrm-inline-flex">
                    <OptionChip opt={{ value: item.status_label, label: item.status_label, color: item.status_color ?? undefined } as never} fallback={item.status_label} />
                </span>
            )}
            {due && (
                <span
                    className={cn('imcrm-shrink-0 imcrm-text-xs imcrm-tabular-nums', overdue ? 'imcrm-font-medium imcrm-text-destructive' : 'imcrm-text-muted-foreground')}
                    title={item.due_label ?? undefined}
                >
                    {due}
                </span>
            )}
            {following && (
                <Button
                    variant="ghost"
                    size="icon"
                    className="imcrm-h-7 imcrm-w-7"
                    aria-label={__('Dejar de seguir')}
                    title={__('Dejar de seguir')}
                    disabled={unfollow.isPending}
                    onClick={() => unfollow.mutate(false)}
                >
                    <EyeOff className="imcrm-h-3.5 imcrm-w-3.5" />
                </Button>
            )}
        </li>
    );
}

/**
 * A9 — Un ítem de checklist asignado a la persona: se marca HECHO desde aquí
 * (y sale de la lista); el título lleva a la ficha del registro.
 */
/** v0.1.507 (C11) — un comentario asignado: el texto, quién lo escribió, dónde, y «Resolver». */
function CommentWorkRow({ item }: { item: MyWorkComment }): JSX.Element {
    const resolve = useResolveComment(item.list_id, item.record_id);
    const toast = useToast();
    const [done, setDone] = useState(false);
    return (
        <li className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-px-3 imcrm-py-2.5" data-work-comment={item.comment_id}>
            <MessageSquare className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
            <div className="imcrm-min-w-0 imcrm-flex-1">
                <p className={cn('imcrm-truncate imcrm-text-sm', done && 'imcrm-text-muted-foreground imcrm-line-through')}>{item.excerpt}</p>
                <p className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1 imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">
                    {item.author_name && <span className="imcrm-truncate">{item.author_name}</span>}
                    {item.author_name && <span aria-hidden>·</span>}
                    <Link to={`/lists/${item.list_slug}/records/${item.record_id}?comment=${item.comment_id}`} className="imcrm-truncate hover:imcrm-underline">
                        {item.record_title}
                    </Link>
                    <span aria-hidden>·</span>
                    <span className="imcrm-truncate">{item.list_name}</span>
                </p>
            </div>
            <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={done || resolve.isPending}
                onClick={() => {
                    setDone(true);
                    resolve.mutate(
                        { id: item.comment_id, resolved: true },
                        {
                            onError: (err) => {
                                setDone(false);
                                toast.error(__('No se pudo resolver el comentario'), err instanceof Error ? err.message : undefined);
                            },
                        },
                    );
                }}
                data-testid="my-work-comment-resolve"
            >
                <CheckCircle2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                {__('Resolver')}
            </Button>
        </li>
    );
}

function ChecklistWorkRow({ item, overdue = false }: { item: MyWorkChecklistItem; overdue?: boolean }): JSX.Element {
    const qc = useQueryClient();
    const toast = useToast();
    const mark = useMutation({
        mutationFn: async () => {
            await api.patch(`/lists/${item.list_slug}/records/${item.record_id}/checklist-items/${item.item_id}`, { done: true });
        },
        onSuccess: () => {
            markLocalRecordsChange(qc, item.list_id);
            invalidateForList(qc, recordsKeys.all, item.list_id);
            void qc.invalidateQueries({ queryKey: notificationKeys.work });
            toast.success(sprintf(__('«%s» quedó hecho'), item.text));
        },
        onError: (err) => toast.error(__('No se pudo marcar el ítem'), err instanceof ApiError || err instanceof Error ? err.message : undefined),
    });
    const due = item.due ? (item.due_is_datetime ? formatDateTime(new Date(item.due)) : formatDateStr(item.due.slice(0, 10))) : null;
    // Se marca en el acto (sin esperar la respuesta); si falla, vuelve.
    const [ticked, setTicked] = useState(false);
    return (
        <li className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-px-3 imcrm-py-2.5" data-work-checklist-item={item.item_id}>
            <input
                type="checkbox"
                checked={ticked}
                disabled={ticked}
                onChange={() => {
                    setTicked(true);
                    mark.mutate(undefined, { onError: () => setTicked(false) });
                }}
                className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-cursor-pointer imcrm-accent-[hsl(var(--imcrm-primary))]"
                aria-label={sprintf(__('Marcar «%s» como hecho'), item.text)}
                data-testid="my-work-checklist-check"
            />
            <div className="imcrm-min-w-0 imcrm-flex-1">
                <p className={cn('imcrm-truncate imcrm-text-sm', ticked && 'imcrm-text-muted-foreground imcrm-line-through')}>{item.text}</p>
                <p className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1 imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">
                    <ListTodo className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0" aria-hidden />
                    <span className="imcrm-truncate">{item.checklist_name}</span>
                    <span aria-hidden>·</span>
                    <Link to={`/lists/${item.list_slug}/records/${item.record_id}`} className="imcrm-truncate hover:imcrm-underline">
                        {item.record_title}
                    </Link>
                    <span aria-hidden>·</span>
                    <span className="imcrm-truncate">{item.list_name}</span>
                </p>
            </div>
            {due && (
                <span className={cn('imcrm-shrink-0 imcrm-text-xs imcrm-tabular-nums', overdue ? 'imcrm-font-medium imcrm-text-destructive' : 'imcrm-text-muted-foreground')}>
                    {due}
                </span>
            )}
        </li>
    );
}

function RemindersTab({ reminders }: { reminders: ReminderDto[] }): JSX.Element {
    const [adding, setAdding] = useState(false);
    const update = useUpdateReminder();
    const remove = useDeleteReminder();
    const toast = useToast();
    const now = Date.now();
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            {adding ? (
                <Card>
                    <CardContent className="imcrm-pt-4">
                        <div className="imcrm-mb-2 imcrm-flex imcrm-items-center imcrm-justify-between">
                            <p className="imcrm-text-sm imcrm-font-medium">{__('Nuevo recordatorio')}</p>
                            <Button variant="ghost" size="icon" className="imcrm-h-7 imcrm-w-7" aria-label={__('Cerrar')} onClick={() => setAdding(false)}>
                                <X className="imcrm-h-4 imcrm-w-4" />
                            </Button>
                        </div>
                        <ReminderForm onDone={() => setAdding(false)} />
                    </CardContent>
                </Card>
            ) : (
                <Button variant="outline" size="sm" className="imcrm-gap-1.5 imcrm-self-start" onClick={() => setAdding(true)} data-testid="reminder-new">
                    <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                    {__('Nuevo recordatorio')}
                </Button>
            )}
            {reminders.length === 0 ? (
                <Empty
                    icon={AlarmClock}
                    title={__('No tienes recordatorios')}
                    text={__('Crea uno aquí o desde la ficha de un registro con «Recordarme». Te llega a la bandeja (y por correo, si lo tienes encendido).')}
                />
            ) : (
                <Card>
                    <ul className="imcrm-divide-y imcrm-divide-border">
                        {reminders.map((r) => {
                            const past = new Date(r.remind_at).getTime() <= now;
                            return (
                                <li key={r.id} className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-px-3 imcrm-py-2.5" data-reminder={r.id}>
                                    <button
                                        type="button"
                                        aria-label={__('Marcar como hecho')}
                                        title={__('Marcar como hecho')}
                                        onClick={() =>
                                            update.mutate(
                                                { id: r.id, body: { done: true } },
                                                { onSuccess: () => toast.success(__('Listo')) },
                                            )
                                        }
                                        className="imcrm-flex imcrm-h-5 imcrm-w-5 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-border imcrm-border-border hover:imcrm-border-primary hover:imcrm-bg-primary/10"
                                    >
                                        <Check className="imcrm-h-3 imcrm-w-3 imcrm-opacity-0 hover:imcrm-opacity-100" />
                                    </button>
                                    <div className="imcrm-min-w-0 imcrm-flex-1">
                                        <p className="imcrm-truncate imcrm-text-sm imcrm-font-medium">
                                            {r.record_id && r.list_slug ? (
                                                <Link to={`/lists/${r.list_slug}/records/${r.record_id}`} className="hover:imcrm-underline">
                                                    {r.record_title ?? sprintf(__('Registro #%d'), r.record_id)}
                                                </Link>
                                            ) : (
                                                r.note || __('Recordatorio')
                                            )}
                                        </p>
                                        <p className="imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">
                                            {[r.record_id ? r.note : '', r.list_name].filter(Boolean).join(' · ')}
                                        </p>
                                    </div>
                                    <span className={cn('imcrm-shrink-0 imcrm-text-xs imcrm-tabular-nums', past ? 'imcrm-font-medium imcrm-text-destructive' : 'imcrm-text-muted-foreground')}>
                                        {formatDateTime(new Date(r.remind_at))}
                                    </span>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="imcrm-h-7 imcrm-w-7"
                                        aria-label={__('Eliminar')}
                                        onClick={() => remove.mutate(r.id)}
                                    >
                                        <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            )}
        </div>
    );
}
