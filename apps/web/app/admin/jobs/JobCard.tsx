import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, Undo2, X } from 'lucide-react';
import { backgroundJobActive, type BackgroundJobDto } from '@imagina-base/shared';

import { relativeTime } from '@/admin/activity/activityText';
import { Button } from '@/components/ui/button';
import { useCancelJob, useDismissJob } from '@/hooks/useBackgroundJobs';
import { __, sprintf } from '@/lib/i18n';
import { formatDateTimeStr } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { JobFailures, JobFileLink, JobKindIcon, JobProgressBar, JobToneIcon, useTick } from './JobParts';
import { jobCounts, jobProgressText, jobResultText, jobStatusText, jobTone, jobUndoLabel } from './jobText';

/** Una tarea en la bandeja o en su página: cómo va, qué dejó y qué se puede hacer con eso. */
export function JobCard({ job, onUndo, onNavigate }: { job: BackgroundJobDto; onUndo: (job: BackgroundJobDto) => void; onNavigate?: () => void }): JSX.Element {
    const [open, setOpen] = useState(false);
    const cancelM = useCancelJob();
    const dismissM = useDismissJob();
    const active = backgroundJobActive(job.status);
    const now = useTick(active);
    const tone = jobTone(job);
    const failures = jobCounts(job)?.failures.length ?? 0;
    const text = job.status === 'failed' ? (job.error ?? '') : jobResultText(job);
    const stopping = job.stopping || (cancelM.isPending && cancelM.variables === job.id);

    return (
        <li className="imcrm-flex imcrm-gap-3 imcrm-px-3 imcrm-py-3" data-testid="job-card" data-job={job.id} data-status={job.status}>
            <span
                className={cn(
                    'imcrm-relative imcrm-mt-0.5 imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg',
                    active ? 'imcrm-bg-primary/10 imcrm-text-primary' : 'imcrm-bg-muted imcrm-text-muted-foreground',
                )}
            >
                <JobKindIcon kind={job.kind} className="imcrm-h-4 imcrm-w-4" />
                {!active && (
                    <span className="imcrm-absolute imcrm--bottom-1 imcrm--right-1 imcrm-rounded-full imcrm-bg-popover imcrm-p-px">
                        <JobToneIcon job={job} className="imcrm-h-3.5 imcrm-w-3.5" />
                    </span>
                )}
            </span>
            <div className="imcrm-min-w-0 imcrm-flex-1">
                <div className="imcrm-flex imcrm-items-start imcrm-gap-2">
                    <p className="imcrm-min-w-0 imcrm-flex-1 imcrm-break-words imcrm-text-[13px] imcrm-font-medium imcrm-leading-snug">{job.title}</p>
                    {!active && (
                        <button
                            type="button"
                            onClick={() => dismissM.mutate(job.id)}
                            aria-label={sprintf(__('Quitar «%s» de la bandeja'), job.title)}
                            title={__('Quitar de la bandeja')}
                            className="imcrm-tap imcrm--mr-1 imcrm--mt-0.5 imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                            data-testid="job-dismiss"
                        >
                            <X className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                        </button>
                    )}
                </div>
                <p className="imcrm-mt-0.5 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-1.5 imcrm-text-xs imcrm-text-muted-foreground">
                    {job.list && (
                        <>
                            <Link
                                to={`/lists/${job.list.slug}/records`}
                                onClick={onNavigate}
                                className="imcrm-max-w-[12rem] imcrm-truncate imcrm-font-medium imcrm-text-foreground/80 hover:imcrm-text-primary hover:imcrm-underline"
                            >
                                {job.list.name}
                            </Link>
                            <span aria-hidden>·</span>
                        </>
                    )}
                    <span className={cn(tone === 'error' && 'imcrm-text-destructive')}>{jobStatusText(job)}</span>
                    {job.finished_at && (
                        <>
                            <span aria-hidden>·</span>
                            <time dateTime={job.finished_at} title={formatDateTimeStr(job.finished_at)}>
                                {relativeTime(job.finished_at)}
                            </time>
                        </>
                    )}
                </p>
                {active ? (
                    <>
                        <JobProgressBar job={job} className="imcrm-mt-2" />
                        <div className="imcrm-mt-1 imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2">
                            <span className="imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground">{jobProgressText(job, now)}</span>
                            <Button variant="ghost" size="sm" className="imcrm--mr-2 imcrm-h-7 imcrm-px-2 imcrm-text-xs" disabled={stopping} onClick={() => cancelM.mutate(job.id)} data-testid="job-stop">
                                {stopping ? __('Deteniendo…') : __('Detener')}
                            </Button>
                        </div>
                    </>
                ) : (
                    text !== '' && <p className="imcrm-mt-1 imcrm-text-xs imcrm-text-foreground/90" data-testid="job-result">{text}</p>
                )}
                {!active && (job.file || job.edit_id !== null || failures > 0) && (
                    <div className="imcrm-mt-2 imcrm-flex imcrm-flex-wrap imcrm-gap-2">
                        <JobFileLink job={job} variant={job.kind === 'export' ? 'default' : 'outline'} />
                        {job.edit_id !== null && job.list && (
                            <Button variant="outline" size="sm" className="imcrm-gap-1.5" onClick={() => onUndo(job)} data-testid="job-undo">
                                <Undo2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                {jobUndoLabel(job)}
                            </Button>
                        )}
                        {failures > 0 && (
                            <Button variant="ghost" size="sm" className="imcrm--ml-2 imcrm-gap-1 sm:imcrm-ml-0" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="job-details">
                                {__('Ver qué pasó')}
                                <ChevronDown className={cn('imcrm-h-3.5 imcrm-w-3.5 imcrm-transition-transform', open && 'imcrm-rotate-180')} aria-hidden />
                            </Button>
                        )}
                    </div>
                )}
                {open && <JobFailures job={job} className="imcrm-mt-2 imcrm-rounded-md imcrm-bg-muted/50 imcrm-p-2" />}
            </div>
        </li>
    );
}
