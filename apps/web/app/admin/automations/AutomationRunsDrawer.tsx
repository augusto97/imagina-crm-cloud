import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isFlowBranch } from '@imagina-base/shared';
import { AlertTriangle, CheckCircle2, ChevronRight, Hourglass, MinusCircle, RotateCw, XCircle } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Sheet,
    SheetBody,
    SheetCloseButton,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { useAutomationRuns, useCancelWaitingRun } from '@/hooks/useAutomations';
import { useToast } from '@/components/ui/toast';
import { __, _n, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import type {
    ActionLogEntry,
    ActionLogStatus,
    AutomationEntity,
    AutomationRunEntity,
    AutomationRunStatus,
} from '@/types/automation';
import { parseUtcDate } from '@/lib/utcDate';

import { formatDateTime } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { runDidNothing } from './runEffect';

/**
 * Drawer lateral que muestra el historial reciente de ejecuciones de una
 * automatización. Cada run lista su status final, timestamps y el log
 * por acción para diagnóstico.
 */
interface AutomationRunsDrawerProps {
    automation: Pick<AutomationEntity, 'id' | 'name'>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function AutomationRunsDrawer({
    automation,
    open,
    onOpenChange,
}: AutomationRunsDrawerProps): JSX.Element {
    const runs = useAutomationRuns(automation.id);
    // El cajón vive montado con el editor: al ABRIRLO se trae lo último (una
    // corrida que entró en espera mientras tanto no aparecía hasta recargar).
    const { refetch } = runs;
    useEffect(() => {
        if (open) void refetch();
    }, [open, refetch]);

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent>
                <SheetHeader>
                    <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-2">
                        <div>
                            <SheetTitle>{__('Historial de ejecuciones')}</SheetTitle>
                            <SheetDescription>{automation.name}</SheetDescription>
                        </div>
                        <SheetCloseButton aria-label={__('Cerrar')} />
                    </div>
                </SheetHeader>
                <SheetBody>
                    <div className="imcrm-mb-3 imcrm-flex imcrm-items-center imcrm-justify-end">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => runs.refetch()}
                            disabled={runs.isFetching}
                            className="imcrm-gap-2"
                        >
                            <RotateCw
                                className={
                                    'imcrm-h-3.5 imcrm-w-3.5 ' +
                                    (runs.isFetching ? 'imcrm-animate-spin' : '')
                                }
                            />
                            {__('Refrescar')}
                        </Button>
                    </div>

                    {runs.isPending ? (
                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                            {[0, 1, 2].map((i) => (
                                <div
                                    key={i}
                                    className="imcrm-h-20 imcrm-animate-pulse imcrm-rounded-md imcrm-bg-muted/40"
                                />
                            ))}
                        </div>
                    ) : loadFailed(runs) ? (
                        <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                            {(runs.error as Error).message}
                        </div>
                    ) : runs.data && runs.data.length > 0 ? (
                        <>
                            <ul className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                                {runs.data.map((run) => (
                                    <RunCard key={run.id} run={run} automationId={automation.id} />
                                ))}
                            </ul>
                            {runs.hasNextPage && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="imcrm-mt-3 imcrm-w-full imcrm-gap-2"
                                    onClick={() => void runs.fetchNextPage()}
                                    disabled={runs.isFetchingNextPage}
                                    data-testid="imcrm-runs-load-more"
                                >
                                    {runs.isFetchingNextPage && <RotateCw className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                                    {__('Cargar más')}
                                </Button>
                            )}
                        </>
                    ) : (
                        <p className="imcrm-text-sm imcrm-text-muted-foreground">
                            {__('Aún no hay ejecuciones registradas para esta automatización.')}
                        </p>
                    )}
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
}

/** Cuándo empezó una corrida, en la hora de la empresa. */
export function runWhen(run: AutomationRunEntity): string {
    const started = run.started_at ?? run.created_at;
    return started ? formatDateTime(parseUtcDate(started)) : '—';
}

function RunCard({ run, automationId }: { run: AutomationRunEntity; automationId: number }): JSX.Element {
    return (
        <li className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3" data-testid="imcrm-run-card" data-status={run.status}>
            <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <RunStatusBadge status={run.status} idle={runDidNothing(run)} />
                <span className="imcrm-text-xs imcrm-text-muted-foreground">{runWhen(run)}</span>
            </div>
            <RunDetail run={run} automationId={automationId} />
        </li>
    );
}

/**
 * Lo que pasó en una corrida: la espera (con «Cancelar espera»), el registro,
 * los pasos y el error. v0.1.522 — lo comparten este cajón y el panel del
 * editor; ahí cada paso del log se toca para verlo en el flujo (`onSelect`).
 */
export function RunDetail({
    run,
    automationId,
    selected = null,
    onSelect,
}: {
    run: AutomationRunEntity;
    automationId: number;
    selected?: string | null;
    onSelect?: (key: string) => void;
}): JSX.Element {
    const cancel = useCancelWaitingRun(automationId);
    const toast = useToast();
    const { listSlug } = useParams<{ listSlug: string }>();
    return (
        <>
            {run.status === 'waiting' && (
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded imcrm-bg-info/10 imcrm-px-2 imcrm-py-1.5 imcrm-text-xs" data-testid="imcrm-run-waiting">
                    <Hourglass className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-[hsl(var(--imcrm-info-ink))]" />
                    <span className="imcrm-flex-1">
                        {run.resume_at
                            ? sprintf(__('En espera hasta el %s; después sigue con los pasos de abajo.'), formatDateTime(parseUtcDate(run.resume_at)))
                            : __('En espera.')}
                    </span>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="imcrm-h-7"
                        disabled={cancel.isPending}
                        onClick={() =>
                            cancel.mutate(run.id, {
                                onSuccess: (r) => {
                                    if (r.cancelled) toast.success(__('Espera cancelada: la automatización no sigue para este registro.'));
                                    else toast.error(__('Ya no estaba en espera (quizá acaba de seguir).'));
                                },
                                onError: (err) => toast.error(err instanceof Error ? err.message : __('No se pudo cancelar.')),
                            })
                        }
                        data-testid="imcrm-run-cancel-wait"
                    >
                        {__('Cancelar espera')}
                    </Button>
                </div>
            )}
            {run.record_id !== null && (
                <div className="imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-run-record">
                    {listSlug && run.record_title ? (
                        <>
                            <Link to={`/lists/${listSlug}/records/${run.record_id}`} className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline">
                                {run.record_title}
                            </Link>{' '}
                            #{run.record_id}
                        </>
                    ) : (
                        sprintf(
                            /* translators: %d: record id */
                            __('Registro #%d'),
                            run.record_id,
                        )
                    )}
                </div>
            )}
            {run.actions_log.length > 0 && (
                <ol className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-pt-1">
                    {run.actions_log.map((entry, i) => (
                        <ActionLogRow key={i} entry={entry} selected={selected} onSelect={onSelect} />
                    ))}
                </ol>
            )}
            {run.error && !errorAlreadyShown(run) && (
                // v0.1.460 — «Con errores»: la falla se manejó, va en ámbar (no en rojo).
                <div
                    className={cn(
                        'imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-xs',
                        run.status === 'with_errors' ? 'imcrm-bg-warning/10 imcrm-text-warning' : 'imcrm-bg-destructive/10 imcrm-text-destructive',
                    )}
                >
                    {run.error}
                </div>
            )}
        </>
    );
}

/** El error de la corrida casi siempre es el del paso que falló, que ya se lee arriba. */
export function errorAlreadyShown(run: Pick<AutomationRunEntity, 'error' | 'actions_log'>): boolean {
    const error = (run.error ?? '').trim();
    return error !== '' && run.actions_log.some((e) => e.status === 'failed' && (e.message ?? '').trim() !== '' && error.includes((e.message ?? '').trim()));
}

export function RunStatusBadge({ status, idle = false }: { status: AutomationRunStatus; idle?: boolean }): JSX.Element {
    // v0.1.525 — terminó bien pero ningún paso tenía algo que hacer.
    if (status === 'success' && idle) return <Badge variant="secondary" title={__('Ningún paso cumplió su condición.')}>{__('Sin cambios')}</Badge>;
    if (status === 'success') return <Badge variant="success">{__('Éxito')}</Badge>;
    if (status === 'failed') return <Badge variant="destructive">{__('Fallida')}</Badge>;
    // v0.1.460 — falló un paso cuyo «Si este paso falla» decía seguir o hacer otros pasos.
    if (status === 'with_errors') return <Badge variant="warning">{__('Con errores')}</Badge>;
    if (status === 'running') return <Badge variant="warning">{__('Ejecutando')}</Badge>;
    if (status === 'waiting') return <Badge variant="info">{__('En espera')}</Badge>;
    if (status === 'cancelled') return <Badge variant="secondary">{__('Cancelada')}</Badge>;
    return <Badge variant="outline">{__('Pendiente')}</Badge>;
}

/** Nombre legible de cada paso del log (antes se veía `update_field`). */
const ACTION_LABELS: Record<string, string> = {
    send_email: __('Enviar email'),
    call_webhook: __('Llamar webhook'),
    connector_action: __('Acción de una app conectada'),
    update_field: __('Actualizar campo'),
    webhook_record: __('Webhook entrante'),
    create_record: __('Crear registro'),
    generate_pdf: __('Generar PDF'),
    request_signature: __('Pedir firma'),
    find_records: __('Buscar registros'),
    upsert_record: __('Crear o actualizar un registro'),
    // v0.1.455
    notify_in_app: __('Avisar en la app'),
    assign_round_robin: __('Asignar por turno'),
    copy_record: __('Copiar a otra lista'),
    create_subtasks_from_template: __('Crear subtareas desde una plantilla'),
    bulk_edit: __('Editar en lote'),
    if_else: __('Condición'),
    // v0.1.460
    switch: __('Según el valor de…'),
    ask_ai: __('Preguntarle a la IA'),
    // v0.1.466
    stop_unless: __('Comprobar y detener'),
    add_comment: __('Agregar un comentario'),
    wait: __('Esperar'),
    for_each_linked: __('Repetir por cada registro vinculado'),
    engine: __('Motor de automatizaciones'),
};

/** Profundidad de un paso por su ruta (`2.then.0` → 1, `1.case0.0.fail.0` → 2): sangría en el log. */
function depthOf(entry: ActionLogEntry): number {
    return entryPath(entry)
        .split('.')
        .filter((p) => isFlowBranch(p)).length;
}

/** La ruta del paso que dejó la entrada; vacía si es del motor (o de antes de v0.1.288). */
function entryPath(entry: ActionLogEntry): string {
    const path = (entry.details as { path?: unknown } | undefined)?.path;
    return typeof path === 'string' ? path : '';
}

/** v0.1.460 — Lo que pasó con «Si este paso falla» en una entrada del log. */
interface FailInfo {
    handled?: 'continue' | 'steps';
    attempts?: number;
    retried_errors?: string[];
    retry_note?: string;
}

interface LoopSummary {
    items?: Array<{ id: number; status: string; message: string }>;
    samples?: Record<string, ActionLogEntry[]>;
}

function ActionLogRow({ entry, selected = null, onSelect }: { entry: ActionLogEntry; selected?: string | null; onSelect?: (key: string) => void }): JSX.Element {
    // Valores que no se pudieron escribir (la acción corrió igual): se ven.
    const warnings = Array.isArray((entry.details as { warnings?: unknown } | undefined)?.warnings)
        ? ((entry.details as { warnings: unknown[] }).warnings.map(String))
        : [];
    const loop = entry.action === 'for_each_linked' ? (entry.details as LoopSummary) : null;
    const fail = (entry.details ?? {}) as FailInfo;
    const retried = Array.isArray(fail.retried_errors) ? fail.retried_errors.map(String) : [];
    const path = entryPath(entry);
    const isSelected = path !== '' && path === selected;
    const what = (
        <>
            <span className="imcrm-font-medium imcrm-text-foreground">{ACTION_LABELS[entry.action] ?? entry.action}</span>
            {entry.message && (
                <span className={cn('imcrm-break-words', entry.status === 'failed' ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground')}>{entry.message}</span>
            )}
        </>
    );
    return (
        <li
            className={cn('imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-xs', onSelect && 'imcrm-rounded-md imcrm-px-1.5 imcrm-py-1 imcrm-transition-colors', isSelected ? 'imcrm-bg-primary/10' : onSelect && path !== '' && 'hover:imcrm-bg-accent/60')}
            style={{ marginLeft: Math.min(depthOf(entry), 4) * 12 }}
        >
            <ActionStatusIcon status={entry.status} warned={warnings.length > 0} />
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                {onSelect && path !== '' ? (
                    <button
                        type="button"
                        onClick={() => onSelect(path)}
                        aria-current={isSelected || undefined}
                        title={__('Ver este paso en el flujo')}
                        className="imcrm-flex imcrm-flex-col imcrm-rounded imcrm-text-left focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                        data-testid="imcrm-run-step"
                        data-path={path}
                    >
                        {what}
                    </button>
                ) : (
                    what
                )}
                {warnings.length > 0 && (
                    <span className="imcrm-mt-0.5 imcrm-rounded imcrm-bg-warning/10 imcrm-px-1.5 imcrm-py-0.5 imcrm-text-warning" data-testid="imcrm-run-warnings">
                        {sprintf(_n('%d valor no se escribió', '%d valores no se escribieron', warnings.length), warnings.length)}
                    </span>
                )}
                {entry.status === 'failed' && (fail.handled === 'continue' || fail.handled === 'steps') && (
                    <span className="imcrm-mt-0.5 imcrm-w-fit imcrm-rounded imcrm-bg-warning/10 imcrm-px-1.5 imcrm-py-0.5 imcrm-text-warning" data-testid="imcrm-run-handled">
                        {fail.handled === 'continue'
                            ? __('Si falla: siguió con el resto')
                            : __('Si falla: hizo los pasos de «Si falla»')}
                    </span>
                )}
                {retried.length > 0 && (
                    <span className="imcrm-mt-0.5 imcrm-flex imcrm-flex-col imcrm-gap-0.5 imcrm-text-muted-foreground" data-testid="imcrm-run-retries">
                        <span className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-font-medium">
                            <RotateCw className="imcrm-h-3 imcrm-w-3" />
                            {entry.status === 'failed'
                                ? sprintf(_n('Se reintentó %d vez y siguió fallando', 'Se reintentó %d veces y siguió fallando', retried.length), retried.length)
                                : sprintf(_n('Salió tras %d reintento', 'Salió tras %d reintentos', retried.length), retried.length)}
                        </span>
                        {retried.map((m, j) => (
                            <span key={j} className="imcrm-truncate" title={m}>
                                {sprintf(__('Intento %d: %s'), j + 1, m)}
                            </span>
                        ))}
                    </span>
                )}
                {typeof fail.retry_note === 'string' && fail.retry_note !== '' && (
                    <span className="imcrm-mt-0.5 imcrm-text-muted-foreground">{fail.retry_note}</span>
                )}
                {loop && Array.isArray(loop.items) && loop.items.length > 0 && <LoopItems summary={loop} />}
            </div>
        </li>
    );
}

/**
 * v0.1.288 — Detalle de una repetición: el estado de cada vinculado y el
 * log completo del primero (y de los que fallaron).
 */
function LoopItems({ summary }: { summary: LoopSummary }): JSX.Element {
    const [open, setOpen] = useState(false);
    const items = summary.items ?? [];
    return (
        <div className="imcrm-mt-1 imcrm-flex imcrm-flex-col imcrm-gap-1" data-testid="imcrm-run-loop">
            <button type="button" className="imcrm-flex imcrm-w-fit imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary" onClick={() => setOpen((v) => !v)}>
                <ChevronRight className={'imcrm-h-3 imcrm-w-3 imcrm-transition-transform ' + (open ? 'imcrm-rotate-90' : '')} />
                {open ? __('Ocultar el detalle por vinculado') : sprintf(_n('Ver el detalle (%d vinculado)', 'Ver el detalle (%d vinculados)', items.length), items.length)}
            </button>
            {open && (
                <ol className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-rounded imcrm-border imcrm-border-border imcrm-p-2">
                    {items.map((it) => (
                        <li key={it.id} className="imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                            <span className="imcrm-flex imcrm-items-center imcrm-gap-1.5">
                                <ActionStatusIcon status={it.status === 'failed' ? 'failed' : it.status === 'skipped' ? 'skipped' : 'success'} />
                                <span className="imcrm-font-medium">#{it.id}</span>
                                <span className="imcrm-text-muted-foreground">{it.message}</span>
                            </span>
                            {summary.samples?.[String(it.id)] && (
                                <ol className="imcrm-ml-5 imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                                    {summary.samples[String(it.id)]!.map((l, j) => (
                                        <li key={j} className="imcrm-text-muted-foreground">
                                            {ACTION_LABELS[l.action] ?? l.action}: {l.message}
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
}

function ActionStatusIcon({ status, warned = false }: { status: ActionLogStatus; warned?: boolean }): JSX.Element {
    if (status === 'success' && warned) {
        return <AlertTriangle className="imcrm-h-3.5 imcrm-w-3.5 imcrm-mt-0.5 imcrm-shrink-0 imcrm-text-warning" />;
    }
    if (status === 'success') {
        return <CheckCircle2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-mt-0.5 imcrm-shrink-0 imcrm-text-success" />;
    }
    if (status === 'failed') {
        return <XCircle className="imcrm-h-3.5 imcrm-w-3.5 imcrm-mt-0.5 imcrm-shrink-0 imcrm-text-destructive" />;
    }
    return <MinusCircle className="imcrm-h-3.5 imcrm-w-3.5 imcrm-mt-0.5 imcrm-shrink-0 imcrm-text-muted-foreground" />;
}
