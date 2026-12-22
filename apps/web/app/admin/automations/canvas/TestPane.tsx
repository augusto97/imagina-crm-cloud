import { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, Loader2, Play } from 'lucide-react';
import type { AutomationTestRunResult, AutomationTestStep, ConditionCheck } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useEventCallback } from '@/hooks/useEventCallback';
import { useRecord } from '@/hooks/useRecords';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ActionMeta, ActionSpec, TriggerConfig } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import {
    ApprovalResultSelect,
    ChecksTable,
    REAL_TYPES,
    RecordChooser,
    StatusIcon,
    StepDetails,
    StepStatusBadge,
    TriggerResult,
    shownValue,
    specOf,
    testStepTitle,
    useTestSession,
} from '../AutomationTestPanel';
import { TRIGGER, usedFields, valuesAt } from './marks';
import { PanelFrame, PanelHead } from './StepPanel';

/**
 * v0.1.522 — «Probar», en el panel derecho: el flujo queda a la vista con lo
 * que haría cada paso pintado encima, y aquí se lee el detalle del que se toque.
 * Es la misma prueba de siempre: con un registro real y sin enviar, escribir ni
 * llamar nada, salvo el paso que se pida correr de verdad.
 */

export interface TestPaneProps {
    listId: number;
    automationId?: number;
    triggerType: string;
    triggerConfig: TriggerConfig;
    actions: ActionSpec[];
    fields: FieldEntity[];
    catalog: ActionMeta[];
    /** Ruta del paso o `trigger`. */
    selected: string | null;
    onSelect: (key: string | null) => void;
    onResult: (r: AutomationTestRunResult | null) => void;
    onResponses: (r: Record<string, unknown>) => void;
    /** Al montarse corre una vez con el último registro. */
    autoRun: boolean;
    onClose: () => void;
    phone?: boolean;
}

export function TestPane(p: TestPaneProps): JSX.Element {
    const test = useTestSession(p);
    const { result, busy } = test;
    const confirm = useConfirm();
    const { selected, phone = false } = p;

    const runNow = useEventCallback(() => void test.run());
    // Una sola vez: en desarrollo StrictMode corre los efectos dos veces.
    const started = useRef(false);
    const { autoRun } = p;
    useEffect(() => {
        if (!autoRun || started.current) return;
        started.current = true;
        runNow();
    }, [autoRun, runNow]);

    const step = selected !== null && selected !== TRIGGER ? result?.steps.find((s) => s.path === selected) : undefined;
    const selectedSpec = selected !== null && selected !== TRIGGER ? specOf(p.actions, selected) : undefined;

    const runReal = async (s: AutomationTestStep): Promise<void> => {
        const name = result?.record?.title ?? '';
        const title = testStepTitle(s, specOf(p.actions, s.path), p.catalog);
        const ok = await confirm(
            s.action === 'ask_ai'
                ? {
                      title: __('¿Preguntarle a la IA de verdad?'),
                      description: __('Usa un pedido de la cuota de IA de tu empresa. Los demás pasos siguen simulados.'),
                      confirmLabel: __('Preguntar'),
                  }
                : {
                      title: sprintf(__('¿Correr «%s» de verdad?'), title),
                      description: name !== '' ? sprintf(__('La otra app lo recibirá ahora, con los datos de «%s». Los demás pasos siguen simulados.'), name) : __('La otra app lo recibirá ahora. Los demás pasos siguen simulados.'),
                      confirmLabel: __('Correr de verdad'),
                  },
        );
        // Con el mismo registro que se está viendo, aunque ya se haya elegido otro arriba.
        if (ok) await test.run([s.path], true);
    };

    return (
        <PanelFrame
            label={__('Probar la automatización')}
            testId="imcrm-test-panel"
            header={
                <>
                    <PanelHead phone={phone} title={__('Probar')} kicker={__('No se envía ni se cambia nada')} onClose={p.onClose} />
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-px-4 imcrm-pb-3">
                        <RecordChooser listId={p.listId} fields={p.fields} recordId={test.recordId} label={test.recordLabel} last={result?.record?.title} onPick={test.pickRecord} />
                        {test.usesApprovals && <ApprovalResultSelect value={test.approvalResult} onChange={test.setApprovalResult} />}
                        <Button type="button" onClick={runNow} disabled={busy} variant={result && !test.stale ? 'outline' : 'default'} className={cn('imcrm-w-full imcrm-gap-1.5', phone && 'imcrm-h-11')} data-testid="imcrm-test-run">
                            {busy ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden /> : <Play className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                            {result ? __('Probar de nuevo') : __('Probar')}
                        </Button>
                        {test.stale && !busy && (
                            <p className="imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]" data-testid="imcrm-test-stale">
                                {__('Cambiaste algo después de esta prueba. Toca «Probar de nuevo» para verla al día.')}
                            </p>
                        )}
                    </div>
                </>
            }
        >
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-5 imcrm-p-4" aria-busy={busy}>
                {test.error && (
                    <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-[hsl(var(--imcrm-destructive-ink))]" role="alert">
                        {test.error}
                    </div>
                )}
                {!result && !test.error && (
                    <p className="imcrm-text-[13px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                        {busy ? __('Recorriendo los pasos…') : __('Elige un registro y toca «Probar»: verás en cada paso lo que haría con sus datos.')}
                    </p>
                )}
                {result && (
                    <div className={cn('imcrm-flex imcrm-flex-col imcrm-gap-5 imcrm-transition-opacity', busy && 'imcrm-opacity-60')} data-testid="imcrm-test-result">
                        {!result.record && <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Esta lista no tiene registros: se probó sin datos.')}</p>}
                        {step ? (
                            <SelectedStep
                                key={step.path}
                                step={step}
                                spec={selectedSpec}
                                pane={p}
                                result={result}
                                busy={busy}
                                onRunReal={() => void runReal(step)}
                            />
                        ) : selectedSpec ? (
                            <Section title={__('Qué haría este paso')}>
                                <p className="imcrm-text-[13px] imcrm-text-muted-foreground" data-testid="imcrm-test-unreached">
                                    {result.record ? sprintf(__('Con «%s» no se llega a este paso.'), result.record.title) : __('Con esta prueba no se llega a este paso.')}
                                </p>
                            </Section>
                        ) : (
                            <TriggerResult trigger={result.trigger} fields={p.fields} />
                        )}
                        <Path pane={p} result={result} phone={phone} />
                    </div>
                )}
            </div>
        </PanelFrame>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
    return (
        <section className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-2">
            <h3 className="imcrm-text-[11px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">{title}</h3>
            {children}
        </section>
    );
}

/** El resultado del paso elegido, en grande. */
function SelectedStep({
    step,
    spec,
    pane,
    result,
    busy,
    onRunReal,
}: {
    step: AutomationTestStep;
    spec: ActionSpec | undefined;
    pane: TestPaneProps;
    result: AutomationTestRunResult;
    busy: boolean;
    onRunReal: () => void;
}): JSX.Element {
    const checks = Array.isArray(step.details.checks) ? (step.details.checks as ConditionCheck[]) : [];
    const canRun = REAL_TYPES.has(step.action) && (step.status === 'would_run' || step.status === 'ran' || (step.status === 'failed' && step.details.response !== undefined));
    return (
        <>
            <Section title={__('Qué haría este paso')}>
                <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-p-3" data-testid="imcrm-test-selected" data-status={step.status}>
                    <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-2">
                        <span className="imcrm-min-w-0 imcrm-break-words imcrm-text-sm imcrm-font-semibold">{testStepTitle(step, spec, pane.catalog)}</span>
                        <StepStatusBadge status={step.status} />
                    </div>
                    {step.message !== '' && (
                        <p className={cn('imcrm-break-words imcrm-text-[13px] imcrm-leading-relaxed', step.status === 'failed' ? 'imcrm-text-[hsl(var(--imcrm-destructive-ink))]' : 'imcrm-text-muted-foreground')} data-testid="imcrm-test-step-message">
                            {step.message}
                        </p>
                    )}
                    <StepDetails step={step} fields={pane.fields} checks={false} />
                </div>
                {canRun && (
                    <Button type="button" variant="outline" className="imcrm-w-full imcrm-gap-1.5" disabled={busy} onClick={onRunReal} data-testid="imcrm-test-run-real">
                        <Play className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                        {step.status === 'would_run' ? __('Correr sólo este paso de verdad') : __('Correrlo de verdad otra vez')}
                    </Button>
                )}
            </Section>
            {checks.length > 0 && (
                <Section title={__('Lo que comprobó')}>
                    <ChecksTable checks={checks} fields={pane.fields} />
                </Section>
            )}
            {spec && <UsedData step={step} spec={spec} pane={pane} result={result} skip={checks} />}
        </>
    );
}

/** Los campos del registro que mira el paso, como estaban al llegar a él. */
function UsedData({ step, spec, pane, result, skip }: { step: AutomationTestStep; spec: ActionSpec; pane: TestPaneProps; result: AutomationTestRunResult; skip: ConditionCheck[] }): JSX.Element | null {
    const shown = new Set(skip.map((c) => c.field));
    const fields = usedFields(spec, pane.fields).filter((f) => !shown.has(f.slug));
    const record = useRecord(pane.listId, fields.length > 0 ? result.record?.id : undefined);
    const saved = record.data?.fields;
    const values = useMemo(() => (saved ? valuesAt(saved, result, step.path, pane.actions) : null), [saved, result, step.path, pane.actions]);
    if (fields.length === 0 || values === null) return null;
    return (
        <Section title={__('Datos que usa')}>
            <dl className="imcrm-flex imcrm-flex-col imcrm-text-[13px]" data-testid="imcrm-test-used">
                {fields.map((f) => (
                    <div key={f.id} className="imcrm-grid imcrm-grid-cols-[minmax(0,2fr),minmax(0,3fr)] imcrm-gap-3 imcrm-border-b imcrm-border-border imcrm-py-1.5 last:imcrm-border-b-0">
                        <dt className="imcrm-break-words imcrm-text-muted-foreground">{f.label}</dt>
                        <dd className="imcrm-min-w-0 imcrm-overflow-hidden imcrm-break-words">{shownValue(values[f.slug], f.slug, f.label, pane.fields)}</dd>
                    </div>
                ))}
            </dl>
        </Section>
    );
}

/** El recorrido: el inicio y los pasos por los que se pasó. Tocar uno lo elige (también en el flujo). */
function Path({ pane, result, phone }: { pane: TestPaneProps; result: AutomationTestRunResult; phone: boolean }): JSX.Element {
    const { selected, onSelect } = pane;
    return (
        <Section title={__('El recorrido')}>
            <ol className="imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                <Row
                    icon={result.trigger.matches ? <StatusIcon status="ran" /> : <AlertTriangle className="imcrm-h-4 imcrm-w-4 imcrm-text-warning" />}
                    title={__('Inicio')}
                    text={result.trigger.matches ? __('El disparador coincidiría') : __('El disparador NO coincidiría')}
                    depth={0}
                    active={selected === TRIGGER}
                    onClick={() => onSelect(TRIGGER)}
                    phone={phone}
                    data={{ 'data-testid': 'imcrm-test-row-trigger' }}
                />
                {result.steps.map((s, i) => (
                    <Row
                        key={`${s.path}:${i}`}
                        icon={<StatusIcon status={s.status} />}
                        title={testStepTitle(s, specOf(pane.actions, s.path), pane.catalog)}
                        text={s.message}
                        depth={s.depth}
                        active={s.path !== '' && s.path === selected}
                        // Lo que anota el motor (avisos, el registro de un webhook) no es de ninguna tarjeta.
                        onClick={s.path === '' ? undefined : () => onSelect(s.path)}
                        phone={phone}
                        data={{ 'data-testid': 'imcrm-test-step', 'data-action': s.action, 'data-status': s.status, 'data-path': s.path }}
                    />
                ))}
                {result.steps.length === 0 && <li className="imcrm-px-2 imcrm-py-1.5 imcrm-text-[13px] imcrm-text-muted-foreground">{__('Todavía no hay pasos que probar.')}</li>}
            </ol>
        </Section>
    );
}

function Row({
    icon,
    title,
    text,
    depth,
    active,
    onClick,
    phone,
    data,
}: {
    icon: React.ReactNode;
    title: string;
    text: string;
    depth: number;
    active: boolean;
    onClick?: () => void;
    phone: boolean;
    data: Record<string, string>;
}): JSX.Element {
    const inner = (
        <>
            <span className="imcrm-mt-0.5 imcrm-shrink-0">{icon}</span>
            <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                <span className="imcrm-break-words imcrm-text-[13px] imcrm-font-medium">{title}</span>
                {text !== '' && <span className={cn('imcrm-break-words imcrm-text-xs imcrm-text-muted-foreground', onClick && 'imcrm-line-clamp-2')}>{text}</span>}
            </span>
        </>
    );
    const box = cn('imcrm-flex imcrm-w-full imcrm-items-start imcrm-gap-2 imcrm-rounded-lg imcrm-px-2 imcrm-text-left', phone ? 'imcrm-min-h-11 imcrm-py-2' : 'imcrm-py-1.5');
    return (
        <li style={{ paddingLeft: Math.min(depth, 4) * 12 }} {...data}>
            {onClick ? (
                <button
                    type="button"
                    onClick={onClick}
                    aria-current={active || undefined}
                    className={cn(box, 'imcrm-transition-colors focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring', active ? 'imcrm-bg-primary/10' : 'hover:imcrm-bg-accent/60')}
                >
                    {inner}
                </button>
            ) : (
                <div className={box}>{inner}</div>
            )}
        </li>
    );
}
