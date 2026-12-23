import { useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, KeyRound, Search, UserSearch, UsersRound, X } from 'lucide-react';
import type { AccessGroupRef, AccessReviewSummary, AccessSubjectKind } from '@imagina-base/shared';

import { LoadError } from '@/components/LoadError';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ViewSwitch } from '@/components/ui/view-switch';
import { useAccessPeople } from '@/hooks/useAccessReview';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { __, _n, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';

import { LastSeen, StateBadge } from './AccessState';
import { SubjectDetail } from './SubjectDetail';

type Subject = { kind: AccessSubjectKind; id: string };

/**
 * «Tu equipo»: se elige una persona (o un equipo, o un rol) y se ve lo suyo. Con
 * alguien elegido la lista se guarda arriba en un solo renglón: la matriz
 * necesita el ancho.
 */
export function PeopleTab({
    subject,
    idle,
    summary,
    onPick,
    onIdle,
}: {
    subject: Subject | null;
    idle: boolean;
    summary: AccessReviewSummary | undefined;
    onPick: (s: Subject | null) => void;
    onIdle: (on: boolean) => void;
}): JSX.Element {
    const [kind, setKind] = useState<AccessSubjectKind>(subject?.kind ?? 'person');
    if (subject) {
        return (
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-4">
                <Button variant="ghost" size="sm" className="-imcrm-ml-2 imcrm-w-fit imcrm-gap-1.5 imcrm-text-muted-foreground max-sm:imcrm-h-10" onClick={() => onPick(null)} data-testid="access-back">
                    <ArrowLeft className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    {subject.kind === 'person' ? __('Todas las personas') : subject.kind === 'team' ? __('Todos los equipos') : __('Todos los roles')}
                </Button>
                <SubjectDetail key={`${subject.kind}:${subject.id}`} kind={subject.kind} id={subject.id} />
            </div>
        );
    }
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-tour="access-people">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Elige a quién revisar: verás qué puede ver y hacer en cada lista, y por qué.')}</p>
                <ViewSwitch
                    label={__('Revisar por')}
                    value={kind}
                    onChange={setKind}
                    testId="access-kind"
                    options={[
                        { value: 'person', label: __('Personas') },
                        { value: 'team', label: __('Equipos') },
                        { value: 'role', label: __('Roles') },
                    ]}
                />
            </div>
            {kind === 'person' && <PeopleList key={String(idle)} idle={idle} onIdle={onIdle} onPick={(id) => onPick({ kind: 'person', id: String(id) })} />}
            {kind === 'team' && <GroupList groups={summary?.teams} kind="team" onPick={(id) => onPick({ kind: 'team', id })} />}
            {kind === 'role' && <GroupList groups={summary?.roles} kind="role" onPick={(id) => onPick({ kind: 'role', id })} />}
        </div>
    );
}

const ROW =
    'imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-3 imcrm-px-3 imcrm-py-2.5 imcrm-text-left imcrm-transition-colors hover:imcrm-bg-muted/40 focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring';
const BOX = 'imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card';

function PeopleList({ idle, onIdle, onPick }: { idle: boolean; onIdle: (on: boolean) => void; onPick: (userId: number) => void }): JSX.Element {
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const query = useDebouncedValue(q.trim(), 250);
    const people = useAccessPeople(query, page, idle);
    if (loadFailed(people)) return <LoadError query={people} title={__('No se pudo cargar tu equipo')} />;
    const data = people.data;
    return (
        <>
            <SearchBox
                value={q}
                onChange={(v) => {
                    setQ(v);
                    setPage(1);
                }}
                label={__('Buscar por nombre, correo, rol o equipo')}
            />
            {idle && (
                <button type="button" onClick={() => onIdle(false)} className="imcrm-inline-flex imcrm-h-8 imcrm-w-fit imcrm-items-center imcrm-gap-1 imcrm-rounded-full imcrm-bg-muted imcrm-pl-3 imcrm-pr-2 imcrm-text-xs max-sm:imcrm-h-9" data-testid="access-people-idle">
                    {__('Más de 90 días sin entrar')}
                    <X className="imcrm-h-3.5 imcrm-w-3.5" aria-label={__('Quitar este filtro')} />
                </button>
            )}
            {!data && <div className="imcrm-h-40 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />}
            {data?.items.length === 0 && <EmptyState icon={UserSearch} title={__('Nadie coincide con esa búsqueda')} />}
            {data && data.items.length > 0 && (
                <ul className={BOX}>
                    {data.items.map((p) => (
                        <li key={p.user_id}>
                            <button type="button" className={ROW} onClick={() => onPick(p.user_id)} data-testid="access-person" data-email={p.email}>
                                <Avatar name={p.name} />
                                <span className="imcrm-min-w-0 imcrm-flex-1">
                                    <span className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-0.5">
                                        <span className="imcrm-truncate imcrm-text-sm imcrm-font-medium">{p.name}</span>
                                        <StateBadge state={p.state} />
                                    </span>
                                    <span className="imcrm-block imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground">
                                        {[p.role_name, ...p.teams.map((t) => t.name)].join(' · ')}
                                        <span className="sm:imcrm-hidden">
                                            {' · '}
                                            <LastSeen {...p} />
                                        </span>
                                    </span>
                                </span>
                                <span className="imcrm-shrink-0 imcrm-text-xs imcrm-text-muted-foreground max-sm:imcrm-hidden">
                                    <LastSeen {...p} />
                                </span>
                                <ChevronRight className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {data && <Pager page={data.page} total={data.total} size={data.page_size} onPage={setPage} busy={people.isPlaceholderData} />}
        </>
    );
}

function GroupList({ groups, kind, onPick }: { groups: AccessGroupRef[] | undefined; kind: 'team' | 'role'; onPick: (id: string) => void }): JSX.Element {
    if (!groups) return <div className="imcrm-h-40 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />;
    if (groups.length === 0) {
        return <EmptyState icon={UsersRound} title={__('Todavía no hay equipos')} description={__('Un equipo junta personas —Ventas, Soporte— para darles acceso a una lista de una sola vez. Se crean en Ajustes → Equipos.')} />;
    }
    const Icon = kind === 'team' ? UsersRound : KeyRound;
    return (
        <ul className={BOX}>
            {groups.map((g) => (
                <li key={g.id}>
                    <button type="button" className={ROW} onClick={() => onPick(g.id)} data-testid={`access-${kind}`}>
                        <Icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" style={g.color ? { color: g.color } : undefined} aria-hidden />
                        <span className="imcrm-min-w-0 imcrm-flex-1">
                            <span className="imcrm-block imcrm-truncate imcrm-text-sm imcrm-font-medium">{g.name}</span>
                            {g.base_name && <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">{sprintf(__('Basado en %s'), g.base_name)}</span>}
                        </span>
                        <span className="imcrm-shrink-0 imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground">{sprintf(_n('%d persona', '%d personas', g.member_count), g.member_count)}</span>
                        <ChevronRight className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                    </button>
                </li>
            ))}
        </ul>
    );
}

export function SearchBox({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }): JSX.Element {
    return (
        <div className={cn('imcrm-relative imcrm-min-w-0', className)}>
            <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-3 imcrm-top-1/2 imcrm-h-4 imcrm-w-4 -imcrm-translate-y-1/2 imcrm-text-muted-foreground" aria-hidden />
            <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} className="imcrm-pl-9 imcrm-pr-9" data-testid="access-search" />
            {value !== '' && (
                <button
                    type="button"
                    onClick={() => onChange('')}
                    aria-label={__('Borrar la búsqueda')}
                    className="imcrm-absolute imcrm-right-0 imcrm-top-0 imcrm-flex imcrm-h-full imcrm-w-9 imcrm-items-center imcrm-justify-center imcrm-text-muted-foreground hover:imcrm-text-foreground"
                >
                    <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                </button>
            )}
        </div>
    );
}

export function Pager({ page, total, size, onPage, busy = false }: { page: number; total: number; size: number; onPage: (p: number) => void; busy?: boolean }): JSX.Element | null {
    const pages = Math.max(1, Math.ceil(total / size));
    if (pages <= 1) return null;
    const from = (page - 1) * size + 1;
    return (
        <nav aria-label={__('Páginas')} className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-text-xs imcrm-text-muted-foreground">
            <span className="imcrm-tabular-nums" aria-live="polite">
                {sprintf(__('%1$d–%2$d de %3$d'), from, Math.min(total, from + size - 1), total)}
            </span>
            <span className="imcrm-flex imcrm-gap-1.5">
                <Button variant="outline" size="sm" className="max-sm:imcrm-h-10" disabled={page <= 1 || busy} onClick={() => onPage(page - 1)}>
                    <ChevronLeft className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    {__('Anterior')}
                </Button>
                <Button variant="outline" size="sm" className="max-sm:imcrm-h-10" disabled={page >= pages || busy} onClick={() => onPage(page + 1)}>
                    {__('Siguiente')}
                    <ChevronRight className="imcrm-h-4 imcrm-w-4" aria-hidden />
                </Button>
            </span>
        </nav>
    );
}
