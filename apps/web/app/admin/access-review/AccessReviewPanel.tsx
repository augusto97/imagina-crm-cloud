import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CircleCheck, Download, Loader2, TriangleAlert, UserRoundPlus, Users, Waypoints } from 'lucide-react';
import { accessNoticeText, type AccessNotice, type AccessReviewSummary } from '@imagina-base/shared';

import { LoadError } from '@/components/LoadError';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/toast';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { downloadAccessReview, useAccessSummary } from '@/hooks/useAccessReview';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';

import { GuestsTab } from './GuestsTab';
import { OutsideTab } from './OutsideTab';
import { PeopleTab } from './PeopleTab';
import { noticeTarget, placeParams, readPlace, type AccessPlace, type AccessTab } from './accessView';

/** Avisos a la vista sin tener que abrir el resto; en el celular, menos. */
const NOTICES_SHOWN = 4;
const NOTICES_SHOWN_NARROW = 2;

/**
 * Ajustes → Personas → «Revisión de accesos». Una sola pantalla para responder
 * «¿quién ve qué?»: arriba, lo que conviene mirar; abajo, por persona (o equipo
 * o rol), la gente de afuera y lo que está abierto hacia afuera. Lo calcula el
 * servidor con las mismas reglas que aplica en cada pedido.
 */
export function AccessReviewPanel(): JSX.Element {
    const [params, setParams] = useSearchParams();
    const place = readPlace(params);
    const summary = useAccessSummary();
    const go = (next: Partial<AccessPlace>): void => setParams(placeParams(next));

    if (loadFailed(summary)) return <LoadError query={summary} title={__('No se pudo cargar la revisión de accesos')} />;
    const counts = summary.data?.counts;

    const tabs: Array<{ id: AccessTab; label: string; icon: typeof Users; count?: number }> = [
        { id: 'people', label: __('Tu equipo'), icon: Users, count: counts?.people },
        { id: 'guests', label: __('Invitados'), icon: UserRoundPlus, count: counts?.guests },
        { id: 'outside', label: __('Hacia afuera'), icon: Waypoints, count: counts?.outside },
    ];

    return (
        <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-5" data-testid="access-review">
            {/* Con alguien abierto, el lugar es para su matriz. */}
            {place.subject === null && <Notices summary={summary.data} go={go} />}

            <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-border-b imcrm-border-border">
                <nav aria-label={__('Qué revisar')} className="-imcrm-mb-px imcrm-flex imcrm-min-w-0 imcrm-overflow-x-auto" data-tour="access-tabs">
                    {tabs.map((t) => {
                        const active = place.tab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                aria-current={active ? 'page' : undefined}
                                data-testid={`access-tab-${t.id}`}
                                onClick={() => go({ tab: t.id })}
                                className={cn(
                                    'imcrm-inline-flex imcrm-h-10 imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5 imcrm-border-b-2 imcrm-px-3 max-sm:imcrm-px-2.5 imcrm-text-sm imcrm-font-medium imcrm-transition-colors focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring',
                                    active ? 'imcrm-border-primary imcrm-text-foreground' : 'imcrm-border-transparent imcrm-text-muted-foreground hover:imcrm-text-foreground',
                                )}
                            >
                                <t.icon className="imcrm-h-4 imcrm-w-4 max-sm:imcrm-hidden" aria-hidden />
                                {t.label}
                                {t.count !== undefined && <span className="imcrm-text-xs imcrm-font-normal imcrm-tabular-nums imcrm-text-muted-foreground">{t.count}</span>}
                            </button>
                        );
                    })}
                </nav>
                <DownloadMenu />
            </div>

            {place.tab === 'people' && <PeopleTab subject={place.subject} idle={place.peopleIdle} summary={summary.data} onPick={(subject) => go({ tab: 'people', subject })} onIdle={(peopleIdle) => go({ tab: 'people', peopleIdle })} />}
            {place.tab === 'guests' && (
                <GuestsTab
                    key={`${place.guestFilter}:${place.guestList ?? ''}`}
                    filter={place.guestFilter}
                    listId={place.guestList}
                    onFilter={(guestFilter, guestList) => go({ tab: 'guests', guestFilter, guestList })}
                />
            )}
            {place.tab === 'outside' && <OutsideTab />}
        </div>
    );
}

function Notices({ summary, go }: { summary: AccessReviewSummary | undefined; go: (p: Partial<AccessPlace>) => void }): JSX.Element {
    const [all, setAll] = useState(false);
    const max = useMediaQuery('(max-width: 639px)') ? NOTICES_SHOWN_NARROW : NOTICES_SHOWN;
    if (!summary) return <div className="imcrm-h-24 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />;
    const notices = all ? summary.notices : summary.notices.slice(0, max);
    if (notices.length === 0) {
        return (
            <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-px-4 imcrm-py-3 imcrm-text-sm" data-testid="access-notices" data-tour="access-notices">
                <CircleCheck className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-success" aria-hidden />
                {__('Nada que llame la atención: ningún acceso olvidado ni listas enteras en manos de gente de afuera.')}
            </p>
        );
    }
    return (
        <section aria-label={__('Para revisar')} className="imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card" data-testid="access-notices" data-tour="access-notices">
            <ul className="imcrm-divide-y imcrm-divide-border">
                {notices.map((n) => (
                    <NoticeRow key={accessNoticeText(n)} notice={n} go={go} />
                ))}
            </ul>
            {summary.notices.length > max && (
                <button
                    type="button"
                    onClick={() => setAll((v) => !v)}
                    aria-expanded={all}
                    className="imcrm-h-10 imcrm-w-full imcrm-border-t imcrm-border-border imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-text-foreground"
                >
                    {all ? __('Ver menos') : sprintf(__('Ver %d más'), summary.notices.length - max)}
                </button>
            )}
        </section>
    );
}

function NoticeRow({ notice, go }: { notice: AccessNotice; go: (p: Partial<AccessPlace>) => void }): JSX.Element {
    const target = noticeTarget(notice);
    const className = 'imcrm-h-8 imcrm-shrink-0 imcrm-px-2 max-sm:imcrm-h-10';
    return (
        <li className="imcrm-flex imcrm-items-center imcrm-gap-2.5 imcrm-py-1.5 imcrm-pl-4 imcrm-pr-2" data-testid="access-notice" data-kind={notice.kind}>
            <TriangleAlert className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-warning" aria-hidden />
            <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-py-1 imcrm-text-sm">{accessNoticeText(notice)}</span>
            {target.place && (
                <Button variant="ghost" size="sm" className={className} onClick={() => go(target.place!)}>
                    {target.label}
                </Button>
            )}
            {target.href && (
                <Button asChild variant="ghost" size="sm" className={className}>
                    <Link to={target.href}>{target.label}</Link>
                </Button>
            )}
        </li>
    );
}

function DownloadMenu(): JSX.Element {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const run = async (input: Parameters<typeof downloadAccessReview>[0]): Promise<void> => {
        setBusy(true);
        try {
            await downloadAccessReview(input);
        } catch (err) {
            toast.error(__('No se pudo descargar la revisión.'), err instanceof Error ? err.message : undefined);
        } finally {
            setBusy(false);
        }
    };
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="imcrm-mb-1.5 imcrm-shrink-0 imcrm-gap-1.5 max-sm:imcrm-h-10 max-sm:imcrm-w-10 max-sm:imcrm-px-0" disabled={busy} aria-label={__('Descargar la revisión')} data-testid="access-download" data-tour="access-download">
                    {busy ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden /> : <Download className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                    <span className="max-sm:imcrm-hidden">{__('Descargar')}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void run({ format: 'xlsx' })}>{__('Todo, en Excel')}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{__('Una parte, en CSV')}</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => void run({ format: 'csv', section: 'people' })}>{__('Tu equipo, lista por lista')}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void run({ format: 'csv', section: 'guests' })}>{__('Invitados')}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void run({ format: 'csv', section: 'outside' })}>{__('Hacia afuera')}</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
