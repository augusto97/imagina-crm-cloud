import { useEffect, useState } from 'react';
import { CheckCircle2, CircleSlash, Download, FileDown, FileSpreadsheet, FileUp, Layers, Loader2, TriangleAlert, Undo2, Wand2, XCircle } from 'lucide-react';
import { backgroundJobActive, backgroundJobPercent, type BackgroundJobDto, type BackgroundJobKind } from '@imagina-base/shared';

import { Button, buttonVariants } from '@/components/ui/button';
import { jobFileUrl, type JobRun } from '@/hooks/useBackgroundJobs';
import { __, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { jobCounts, jobFileLabel, jobProgressText, jobResultText, jobTone, jobUndoLabel, type JobTone } from './jobText';

const KIND_ICON: Record<BackgroundJobKind, typeof Wand2> = {
    import_create: FileUp,
    import_update: FileSpreadsheet,
    bulk_edit: Wand2,
    bulk_structure: Layers,
    bulk_revert: Undo2,
    export: FileDown,
};

export function JobKindIcon({ kind, className }: { kind: BackgroundJobKind; className?: string }): JSX.Element {
    const Icon = KIND_ICON[kind];
    return <Icon className={className} aria-hidden />;
}

const TONE_ICON: Record<Exclude<JobTone, 'active'>, { icon: typeof Wand2; className: string }> = {
    ok: { icon: CheckCircle2, className: 'imcrm-text-success' },
    warn: { icon: TriangleAlert, className: 'imcrm-text-warning' },
    error: { icon: XCircle, className: 'imcrm-text-destructive' },
    muted: { icon: CircleSlash, className: 'imcrm-text-muted-foreground' },
};

export function JobToneIcon({ job, className }: { job: BackgroundJobDto; className?: string }): JSX.Element {
    const tone = jobTone(job);
    if (tone === 'active') return <Loader2 className={cn('imcrm-animate-spin imcrm-text-primary', className)} aria-hidden />;
    const { icon: Icon, className: color } = TONE_ICON[tone];
    return <Icon className={cn(color, className)} aria-hidden />;
}

/** La barra. Sin total todavía, late entera (no finge un porcentaje). */
export function JobProgressBar({ job, className }: { job: BackgroundJobDto; className?: string }): JSX.Element {
    const percent = backgroundJobPercent(job);
    return (
        <div
            role="progressbar"
            aria-label={job.title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
            className={cn('imcrm-h-1.5 imcrm-w-full imcrm-overflow-hidden imcrm-rounded-full imcrm-bg-muted', className)}
        >
            <div
                className={cn(
                    'imcrm-h-full imcrm-rounded-full imcrm-bg-primary imcrm-transition-[width] imcrm-duration-500',
                    percent === null && 'imcrm-w-full imcrm-animate-pulse imcrm-opacity-40',
                )}
                style={percent === null ? undefined : { width: `${percent}%` }}
            />
        </div>
    );
}

/** «Cuánto falta» se recalcula solo aunque no llegue nada nuevo. */
export function useTick(active: boolean, ms = 5_000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const t = window.setInterval(() => setNow(Date.now()), ms);
        return () => window.clearInterval(t);
    }, [active, ms]);
    return now;
}

export function JobFileLink({ job, size = 'sm', variant = 'outline' }: { job: BackgroundJobDto; size?: 'sm' | 'default'; variant?: 'outline' | 'default' }): JSX.Element | null {
    if (!job.file) return null;
    return (
        <a href={jobFileUrl(job)} download={job.file.name} className={cn(buttonVariants({ variant, size }), 'imcrm-h-auto imcrm-min-h-8 imcrm-max-w-full imcrm-gap-1.5 imcrm-whitespace-normal imcrm-py-1 imcrm-text-left')} data-testid="job-download">
            <Download className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
            {jobFileLabel(job)}
        </a>
    );
}

/** Los registros o filas que no se pudieron hacer, con su motivo. */
export function JobFailures({ job, className }: { job: BackgroundJobDto; className?: string }): JSX.Element | null {
    const c = jobCounts(job);
    if (!c || c.failures.length === 0) return null;
    const rows = job.kind === 'import_create' || job.kind === 'import_update';
    return (
        <ul className={cn('imcrm-max-h-48 imcrm-space-y-1 imcrm-overflow-y-auto imcrm-text-xs', className)} tabIndex={0} aria-label={__('Lo que no se pudo hacer')} data-testid="job-failures">
            {c.failures.map((f, i) => (
                <li key={`${f.ref}-${i}`}>
                    {f.ref > 0 && <span className="imcrm-font-medium">{rows ? sprintf(__('Fila %s'), formatNumber(f.ref)) : `#${f.ref}`}: </span>}
                    <span className="imcrm-text-muted-foreground">{f.message}</span>
                </li>
            ))}
            {c.failed > c.failures.length && (
                <li className="imcrm-text-muted-foreground">{sprintf(__('Y %s más.'), formatNumber(c.failed - c.failures.length))}</li>
            )}
        </ul>
    );
}

/** El trabajo dentro del diálogo que lo lanzó: mientras corre, su avance; al terminar, qué pasó. */
export function JobRunPanel({ run, children }: { run: JobRun; children?: React.ReactNode }): JSX.Element {
    const { job } = run;
    const now = useTick(run.active);
    if (!job) {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-3 imcrm-py-10 imcrm-text-sm imcrm-text-muted-foreground" role="status">
                <Loader2 className="imcrm-h-6 imcrm-w-6 imcrm-animate-spin imcrm-text-primary" aria-hidden />
                {__('Enviando…')}
            </div>
        );
    }
    if (backgroundJobActive(job.status)) {
        return (
            <div className="imcrm-mx-auto imcrm-flex imcrm-max-w-md imcrm-flex-col imcrm-gap-3 imcrm-py-8 imcrm-text-center" data-testid="job-running">
                <Loader2 className="imcrm-mx-auto imcrm-h-6 imcrm-w-6 imcrm-animate-spin imcrm-text-primary" aria-hidden />
                <p className="imcrm-text-sm imcrm-font-medium">{job.title}</p>
                <JobProgressBar job={job} />
                <p className="imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground" data-testid="job-progress-text">
                    {jobProgressText(job, now)}
                </p>
                <p className="imcrm-mt-2 imcrm-rounded-md imcrm-bg-muted/60 imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Puedes cerrar esta ventana y seguir trabajando: continúa solo y te avisamos en la campana cuando termine.')}
                </p>
            </div>
        );
    }
    return (
        <div className="imcrm-space-y-3" data-testid="job-finished" aria-live="polite">
            <JobOutcome job={job} />
            {children}
            <JobFailures job={job} className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3" />
        </div>
    );
}

export function JobOutcome({ job }: { job: BackgroundJobDto }): JSX.Element {
    const text = jobResultText(job);
    const headline =
        job.status === 'failed'
            ? (job.error ?? __('No se pudo terminar.'))
            : job.status === 'cancelled'
              ? text !== ''
                  ? sprintf(__('Se detuvo. Lo que alcanzó a hacer: %s.'), text)
                  : __('Se detuvo antes de empezar: no cambió nada.')
              : text !== ''
                ? text
                : __('Listo.');
    return (
        <div className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-sm">
            <JobToneIcon job={job} className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" />
            <div className="imcrm-min-w-0">
                <p className="imcrm-font-medium">{headline}</p>
                {job.status === 'failed' && text !== '' && (
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-text-muted-foreground">{sprintf(__('Antes de detenerse: %s.'), text)}</p>
                )}
            </div>
        </div>
    );
}

/** Los botones de abajo del diálogo mientras un trabajo suyo corre y cuando termina. */
export function JobRunActions({ run, onClose, onUndo }: { run: JobRun; onClose: () => void; onUndo?: (job: BackgroundJobDto) => void }): JSX.Element {
    const { job } = run;
    if (!job || run.active) {
        return (
            <>
                <Button variant="ghost" onClick={run.stop} disabled={!job || run.stopping} data-testid="job-stop">
                    {run.stopping ? __('Deteniendo…') : __('Detener')}
                </Button>
                <Button onClick={onClose} disabled={!job} data-testid="job-continue">
                    {__('Seguir trabajando')}
                </Button>
            </>
        );
    }
    return (
        <>
            {job.edit_id !== null && onUndo && (
                <Button variant="outline" onClick={() => onUndo(job)} data-testid="job-undo">
                    <Undo2 className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    {jobUndoLabel(job)}
                </Button>
            )}
            <JobFileLink job={job} size="default" />
            <Button onClick={onClose} data-testid="job-close">
                {__('Listo')}
            </Button>
        </>
    );
}
