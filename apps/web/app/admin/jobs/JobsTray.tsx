import { Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { backgroundJobActive, backgroundJobPercent, type BackgroundJobDto } from '@imagina-base/shared';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useToast } from '@/components/ui/toast';
import { isJobWatched, jobFileUrl, refreshAfterJob, useBackgroundJobs } from '@/hooks/useBackgroundJobs';
import { __, _n, sprintf } from '@/lib/i18n';
import { lazyDialog } from '@/lib/lazyDialog';
import { lazyWithReload } from '@/lib/lazyWithReload';
import { cn } from '@/lib/utils';

import { jobResultText, jobTone } from './jobText';

const JobsPanel = lazyWithReload(() => import('./JobsPanel').then((m) => ({ default: m.JobsPanel })));
const BulkRevertDialog = lazyDialog(() => import('@/admin/records/bulk/BulkRevertDialog').then((m) => ({ default: m.BulkRevertDialog })));

/** Una tarea terminada sigue a mano en la barra por un día; después, en su página. */
const RECENT_MS = 24 * 60 * 60 * 1000;

function recent(job: BackgroundJobDto): boolean {
    return backgroundJobActive(job.status) || (job.finished_at !== null && Date.now() - Date.parse(job.finished_at) < RECENT_MS);
}

/**
 * v0.1.526 — La bandeja de tareas en segundo plano, junto a la campana. Sin
 * nada en marcha ni recién terminado no ocupa lugar. Al terminar una que
 * nadie está mirando en esta pestaña, avisa y refresca la lista que cambió.
 */
export function JobsTray(): JSX.Element | null {
    const [open, setOpen] = useState(false);
    const [undoing, setUndoing] = useState<BackgroundJobDto | null>(null);
    const { data } = useBackgroundJobs();
    const jobs = (data ?? []).filter(recent);
    const running = jobs.filter((j) => backgroundJobActive(j.status));
    useJobAnnouncements(data);

    if (jobs.length === 0 && !undoing) return null;

    const known = running.filter((j) => backgroundJobPercent(j) !== null);
    const percent = known.length > 0 ? Math.round(known.reduce((sum, j) => sum + (backgroundJobPercent(j) ?? 0), 0) / known.length) : null;
    const label =
        running.length > 0
            ? sprintf(_n('%d tarea en curso', '%d tareas en curso', running.length), running.length) + (percent !== null ? ` (${percent} %)` : '')
            : __('Tareas en segundo plano');

    return (
        <>
            {jobs.length > 0 && (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            aria-label={label}
                            title={label}
                            data-testid="jobs-tray"
                            className="imcrm-relative imcrm-flex imcrm-h-8 imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-px-2 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                        >
                            {running.length > 0 ? <ProgressRing percent={percent} /> : <Layers className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                            {running.length > 0 && percent !== null && <span className="imcrm-text-xs imcrm-font-medium imcrm-tabular-nums">{percent} %</span>}
                        </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="imcrm-w-[min(24rem,calc(100vw-1rem))] imcrm-p-0" collisionPadding={8} aria-label={__('Tareas en segundo plano')}>
                        <Suspense fallback={<p className="imcrm-px-3 imcrm-py-4 imcrm-text-xs imcrm-text-muted-foreground">{__('Cargando…')}</p>}>
                            <JobsPanel
                                jobs={jobs}
                                onNavigate={() => setOpen(false)}
                                onUndo={(job) => {
                                    setOpen(false);
                                    setUndoing(job);
                                }}
                            />
                        </Suspense>
                    </PopoverContent>
                </Popover>
            )}
            {undoing?.list && undoing.edit_id !== null && (
                <BulkRevertDialog
                    open
                    onOpenChange={(o: boolean) => {
                        if (!o) setUndoing(null);
                    }}
                    listId={undoing.list.id}
                    editId={undoing.edit_id}
                    summary={undoing.title}
                    kind={undoing.kind === 'import_create' ? 'import' : undefined}
                />
            )}
        </>
    );
}

/** Anuncia lo que terminó desde la última vez que se miró, salvo lo que un diálogo ya muestra. */
function useJobAnnouncements(jobs: BackgroundJobDto[] | undefined): void {
    const toast = useToast();
    const navigate = useNavigate();
    const qc = useQueryClient();
    const wasActive = useRef(new Set<number>());
    const ref = useRef({ toast, navigate, qc });
    ref.current = { toast, navigate, qc };

    useEffect(() => {
        if (!jobs) return;
        const before = wasActive.current;
        const { toast: t, navigate: go, qc: client } = ref.current;
        for (const job of jobs) {
            if (!before.has(job.id) || backgroundJobActive(job.status)) continue;
            refreshAfterJob(client, job);
            // Detenida por la propia persona: ya lo sabe.
            if (isJobWatched(job.id) || job.status === 'cancelled') continue;
            t.show({
                title: job.status === 'failed' ? sprintf(__('No se pudo terminar: %s'), job.title) : sprintf(__('Terminó: %s'), job.title),
                description: [jobResultText(job), job.list?.name].filter(Boolean).join(' · '),
                variant: job.status === 'failed' ? 'error' : jobTone(job) === 'warn' ? 'info' : 'success',
                duration: 10_000,
                action:
                    job.kind === 'export' && job.file
                        ? { label: __('Descargar'), onClick: () => window.location.assign(jobFileUrl(job)) }
                        : { label: __('Ver'), onClick: () => void go('/jobs') },
            });
        }
        wasActive.current = new Set(jobs.filter((j) => backgroundJobActive(j.status)).map((j) => j.id));
    }, [jobs]);
}

const RADIUS = 7;
const LENGTH = 2 * Math.PI * RADIUS;

function ProgressRing({ percent }: { percent: number | null }): JSX.Element {
    return (
        <svg viewBox="0 0 18 18" className={cn('imcrm-h-4 imcrm-w-4 imcrm--rotate-90 imcrm-text-primary', percent === null && 'imcrm-animate-spin')} aria-hidden>
            <circle cx="9" cy="9" r={RADIUS} fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
            <circle
                cx="9"
                cy="9"
                r={RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={LENGTH}
                strokeDashoffset={LENGTH * (1 - (percent ?? 25) / 100)}
            />
        </svg>
    );
}
