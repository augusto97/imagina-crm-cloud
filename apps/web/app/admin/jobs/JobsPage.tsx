import { useState } from 'react';
import { ListChecks } from 'lucide-react';
import { BACKGROUND_FILE_DAYS, BACKGROUND_KEEP_DAYS, backgroundJobActive, type BackgroundJobDto } from '@imagina-base/shared';

import { BulkRevertDialog } from '@/admin/records/bulk/BulkRevertDialog';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useBackgroundJobs, useDismissJob } from '@/hooks/useBackgroundJobs';
import { __, sprintf } from '@/lib/i18n';

import { JobCard } from './JobCard';

/** Página «Tareas en segundo plano»: lo que está en marcha y lo de los últimos días. */
export function JobsPage(): JSX.Element {
    const q = useBackgroundJobs();
    const dismissM = useDismissJob();
    const [undoing, setUndoing] = useState<BackgroundJobDto | null>(null);
    const jobs = q.data ?? [];
    const running = jobs.filter((j) => backgroundJobActive(j.status));
    const finished = jobs.filter((j) => !backgroundJobActive(j.status));

    return (
        <div className="imcrm-mx-auto imcrm-flex imcrm-w-full imcrm-max-w-2xl imcrm-flex-col imcrm-gap-5" data-testid="jobs-page">
            <header>
                <h1 className="imcrm-text-xl imcrm-font-semibold imcrm-tracking-tight">{__('Tareas en segundo plano')}</h1>
                <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground">
                    {sprintf(
                        __('Importaciones, cambios en muchos registros y exportaciones grandes: siguen aunque cierres la ventana. Se guardan %1$d días y los archivos, %2$d.'),
                        BACKGROUND_KEEP_DAYS,
                        BACKGROUND_FILE_DAYS,
                    )}
                </p>
            </header>
            {q.isLoading ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Cargando…')}</p>
            ) : q.isError ? (
                <p role="alert" className="imcrm-text-sm imcrm-text-destructive">
                    {q.error.message}
                </p>
            ) : jobs.length === 0 ? (
                <EmptyState
                    icon={ListChecks}
                    title={__('No hay tareas en segundo plano')}
                    description={__('Cuando importes un archivo grande, cambies muchos registros a la vez o exportes una lista grande, vas a ver aquí cómo va y qué dejó.')}
                />
            ) : (
                <>
                    {running.length > 0 && <Section title={__('En curso')} jobs={running} onUndo={setUndoing} />}
                    {finished.length > 0 && (
                        <Section
                            title={__('Terminadas')}
                            jobs={finished}
                            onUndo={setUndoing}
                            action={
                                <Button variant="ghost" size="sm" onClick={() => dismissM.mutate('finished')} data-testid="jobs-clear">
                                    {__('Quitar terminadas')}
                                </Button>
                            }
                        />
                    )}
                </>
            )}
            {undoing?.list && undoing.edit_id !== null && (
                <BulkRevertDialog
                    open
                    onOpenChange={(o) => {
                        if (!o) setUndoing(null);
                    }}
                    listId={undoing.list.id}
                    editId={undoing.edit_id}
                    summary={undoing.title}
                    kind={undoing.kind === 'import_create' ? 'import' : undefined}
                />
            )}
        </div>
    );
}

function Section({ title, jobs, onUndo, action }: { title: string; jobs: BackgroundJobDto[]; onUndo: (job: BackgroundJobDto) => void; action?: React.ReactNode }): JSX.Element {
    return (
        <section>
            <div className="imcrm-mb-2 imcrm-flex imcrm-h-8 imcrm-items-center imcrm-justify-between">
                <h2 className="imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">{title}</h2>
                {action}
            </div>
            <ul className="imcrm-divide-y imcrm-divide-border/60 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card">
                {jobs.map((job) => (
                    <JobCard key={job.id} job={job} onUndo={onUndo} />
                ))}
            </ul>
        </section>
    );
}
