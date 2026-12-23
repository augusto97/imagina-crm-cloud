import { useEffect } from 'react';
import { AlertTriangle, ChevronRight, RotateCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useAutomationRuns } from '@/hooks/useAutomations';
import { useEventCallback } from '@/hooks/useEventCallback';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';
import type { ActionSpec, AutomationEntity, AutomationRunEntity } from '@/types/automation';

import { RunDetail, RunStatusBadge, runWhen } from '../AutomationRunsDrawer';
import { runDidNothing } from '../runEffect';
import { marksFromRun } from './marks';
import { PanelButton, PanelFrame, PanelHead } from './StepPanel';

/**
 * v0.1.522 — El historial, en el panel derecho: tocar una corrida la pinta
 * sobre el flujo (por dónde pasó y qué hizo cada paso) y despliega su detalle.
 */

export interface RunsPaneProps {
    automation: Pick<AutomationEntity, 'id' | 'name'>;
    actions: ActionSpec[];
    picked: AutomationRunEntity | null;
    onPick: (run: AutomationRunEntity | null) => void;
    selected: string | null;
    onSelect: (key: string | null) => void;
    onClose: () => void;
    phone?: boolean;
}

export function RunsPane(p: RunsPaneProps): JSX.Element {
    const { picked, phone = false } = p;
    const runs = useAutomationRuns(p.automation.id);
    // Lo último al abrirlo: una corrida que entró en espera mientras tanto tiene que aparecer.
    const { refetch } = runs;
    useEffect(() => {
        void refetch();
    }, [refetch]);

    const list = runs.data ?? [];
    // La elegida que siguió avanzando (terminó la espera, se canceló): lo pintado se pone al día.
    const fresh = picked ? list.find((r) => r.id === picked.id) : undefined;
    const moved = fresh !== undefined && picked !== null && (fresh.status !== picked.status || fresh.actions_log.length !== picked.actions_log.length);
    const refreshPicked = useEventCallback(() => {
        if (fresh) p.onPick(fresh);
    });
    useEffect(() => {
        if (moved) refreshPicked();
    }, [moved, refreshPicked]);

    // Se llegó con una corrida ya elegida que es más vieja que la primera página.
    const shown = picked && runs.data && !fresh ? [picked, ...list] : list;

    return (
        <PanelFrame
            label={__('Historial de ejecuciones')}
            testId="imcrm-runs-pane"
            header={
                <PanelHead
                    phone={phone}
                    title={__('Historial')}
                    kicker={p.automation.name}
                    onClose={p.onClose}
                    actions={
                        <PanelButton label={__('Actualizar el historial')} phone={phone} onClick={() => void refetch()} disabled={runs.isFetching}>
                            <RotateCw className={cn('imcrm-h-4 imcrm-w-4', runs.isFetching && 'imcrm-animate-spin')} />
                        </PanelButton>
                    }
                />
            }
        >
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-p-3">
                {runs.isPending ? (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2" role="status" aria-label={__('Cargando el historial…')}>
                        {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="imcrm-h-14 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/50" />
                        ))}
                    </div>
                ) : loadFailed(runs) ? (
                    <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-[hsl(var(--imcrm-destructive-ink))]" role="alert">
                        {(runs.error as Error).message}
                    </div>
                ) : shown.length === 0 ? (
                    <p className="imcrm-px-1 imcrm-py-2 imcrm-text-[13px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                        {__('Aún no hay ejecuciones registradas para esta automatización.')}
                    </p>
                ) : (
                    <>
                        {!picked && <p className="imcrm-px-1 imcrm-text-xs imcrm-text-muted-foreground">{__('Toca una para ver sobre el flujo por dónde pasó.')}</p>}
                        <ul className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                            {shown.map((run) => (
                                <RunRow key={run.id} run={run} pane={p} open={picked?.id === run.id} />
                            ))}
                        </ul>
                        {runs.hasNextPage && (
                            <Button type="button" variant="outline" size="sm" className={cn('imcrm-w-full imcrm-gap-2', phone && 'imcrm-h-11')} onClick={() => void runs.fetchNextPage()} disabled={runs.isFetchingNextPage} data-testid="imcrm-runs-load-more">
                                {runs.isFetchingNextPage && <RotateCw className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />}
                                {__('Cargar más')}
                            </Button>
                        )}
                    </>
                )}
            </div>
        </PanelFrame>
    );
}

function RunRow({ run, pane, open }: { run: AutomationRunEntity; pane: RunsPaneProps; open: boolean }): JSX.Element {
    const who = (run.record_title ?? '').trim() || (run.record_id !== null ? sprintf(__('Registro #%d'), run.record_id) : __('Sin registro'));
    const id = `imcrm-run-${run.id}`;
    return (
        <li
            className={cn('imcrm-rounded-lg imcrm-border imcrm-bg-card imcrm-transition-colors', open ? 'imcrm-border-primary/50' : 'imcrm-border-border hover:imcrm-bg-accent/40')}
            data-testid="imcrm-run-card"
            data-status={run.status}
            data-picked={open || undefined}
        >
            <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                onClick={() => pane.onPick(open ? null : run)}
                className="imcrm-flex imcrm-min-h-12 imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-px-3 imcrm-py-2 imcrm-text-left focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring"
            >
                <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                    <span className="imcrm-truncate imcrm-text-[13px] imcrm-font-medium" title={who}>{who}</span>
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">{runWhen(run)}</span>
                </span>
                <RunStatusBadge status={run.status} idle={runDidNothing(run)} />
                <ChevronRight className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-transition-transform', open && 'imcrm-rotate-90')} aria-hidden />
            </button>
            {open && (
                <div id={id} className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-p-3">
                    {marksFromRun(run, pane.actions) === null && (
                        <p className="imcrm-flex imcrm-items-start imcrm-gap-1.5 imcrm-rounded imcrm-bg-warning/10 imcrm-px-2 imcrm-py-1.5 imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]" data-testid="imcrm-run-changed">
                            <AlertTriangle className="imcrm-mt-px imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                            {__('Los pasos cambiaron desde esta corrida: no se puede pintar sobre el flujo.')}
                        </p>
                    )}
                    <RunDetail run={run} automationId={pane.automation.id} selected={pane.selected} onSelect={pane.onSelect} />
                </div>
            )}
        </li>
    );
}
