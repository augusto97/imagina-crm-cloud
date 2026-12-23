import { Link } from 'react-router';
import { backgroundJobActive, type BackgroundJobDto } from '@imagina-base/shared';

import { useDismissJob } from '@/hooks/useBackgroundJobs';
import { __ } from '@/lib/i18n';

import { JobCard } from './JobCard';

/** Cuántas entran en la bandeja de la barra; el resto, en la página. */
const PANEL_LIMIT = 6;

/** Lo que se abre desde el botón de la barra. */
export function JobsPanel({ jobs, onUndo, onNavigate }: { jobs: BackgroundJobDto[]; onUndo: (job: BackgroundJobDto) => void; onNavigate: () => void }): JSX.Element {
    const dismissM = useDismissJob();
    const finished = jobs.some((j) => !backgroundJobActive(j.status));
    return (
        <div className="imcrm-flex imcrm-max-h-[min(560px,var(--radix-popover-content-available-height,80vh))] imcrm-flex-col" data-testid="jobs-panel">
            <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-border-b imcrm-border-border imcrm-px-3 imcrm-py-2.5">
                <h2 className="imcrm-text-sm imcrm-font-semibold">{__('Tareas en segundo plano')}</h2>
                {finished && (
                    <button
                        type="button"
                        onClick={() => dismissM.mutate('finished')}
                        className="imcrm-rounded imcrm-px-1.5 imcrm-py-1 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                        data-testid="jobs-clear"
                    >
                        {__('Quitar terminadas')}
                    </button>
                )}
            </div>
            <ul className="imcrm-min-h-0 imcrm-flex-1 imcrm-divide-y imcrm-divide-border/60 imcrm-overflow-y-auto">
                {jobs.slice(0, PANEL_LIMIT).map((job) => (
                    <JobCard key={job.id} job={job} onUndo={onUndo} onNavigate={onNavigate} />
                ))}
            </ul>
            <Link
                to="/jobs"
                onClick={onNavigate}
                className="imcrm-shrink-0 imcrm-border-t imcrm-border-border imcrm-px-3 imcrm-py-2 imcrm-text-center imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-bg-accent"
            >
                {__('Ver todas las tareas')}
            </Link>
        </div>
    );
}
