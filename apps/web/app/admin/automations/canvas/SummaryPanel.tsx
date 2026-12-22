import { AlertCircle, ChevronRight, PanelRightClose, Sparkles } from 'lucide-react';
import type { AutomationConfigIssue } from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';

import { describeIssue, issueStepKey } from './issues';

const KEYS: Array<[string, string]> = [
    ['Ctrl + S', 'Guardar'],
    ['Ctrl + Z', 'Deshacer'],
    ['Ctrl + Shift + Z', 'Rehacer'],
    ['Alt + ↑ ↓', 'Mover el paso elegido'],
    ['Supr', 'Quitar el paso elegido'],
    ['Ctrl + rueda', 'Acercar o alejar'],
];

/** El panel de la derecha cuando no hay un paso elegido. */
export function SummaryPanel({
    description,
    onDescription,
    steps,
    issues,
    onSelect,
    onAskAi,
    onCollapse,
}: {
    description: string;
    onDescription: (v: string) => void;
    steps: number;
    issues: AutomationConfigIssue[];
    onSelect: (key: string) => void;
    /** La invitación a describirla con IA (sólo en una automatización vacía). */
    onAskAi: (() => void) | null;
    onCollapse: () => void;
}): JSX.Element {
    return (
        <section className="imcrm-flex imcrm-h-full imcrm-min-h-0 imcrm-flex-col" aria-label={__('Resumen de la automatización')} data-testid="imcrm-summary-panel">
            <header className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-2 imcrm-border-0 imcrm-border-b imcrm-border-solid imcrm-border-border imcrm-py-3 imcrm-pl-4 imcrm-pr-2">
                <div className="imcrm-min-w-0 imcrm-flex-1">
                    <h2 className="imcrm-m-0 imcrm-text-[15px] imcrm-font-semibold imcrm-leading-5">{__('Resumen')}</h2>
                    <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground">
                        {steps === 0 ? __('Todavía no hace nada: agrega el primer paso.') : sprintf(_n('%d paso. Toca uno para configurarlo.', '%d pasos. Toca uno para configurarlo.', steps), steps)}
                    </p>
                </div>
                <button
                    type="button"
                    className="imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-cursor-pointer imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-border-0 imcrm-bg-transparent imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                    aria-label={__('Esconder el panel')}
                    title={__('Esconder el panel')}
                    onClick={onCollapse}
                    data-testid="imcrm-panel-collapse"
                >
                    <PanelRightClose className="imcrm-h-4 imcrm-w-4" aria-hidden />
                </button>
            </header>
            <div className="imcrm-flex imcrm-min-h-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-5 imcrm-overflow-y-auto imcrm-p-4">
                {onAskAi && (
                    <button
                        type="button"
                        onClick={onAskAi}
                        className="imcrm-flex imcrm-w-full imcrm-cursor-pointer imcrm-items-start imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-solid imcrm-border-primary/30 imcrm-bg-primary/5 imcrm-p-3 imcrm-text-left imcrm-text-[13px] imcrm-leading-5 imcrm-text-foreground hover:imcrm-bg-primary/10"
                        data-testid="imcrm-automation-ai-hint"
                    >
                        <Sparkles className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary" aria-hidden />
                        <span>
                            <span className="imcrm-font-semibold">{__('¿Prefieres contarlo en palabras?')}</span>{' '}
                            <span className="imcrm-text-muted-foreground">{__('Describe lo que quieres que pase y la IA arma el inicio y los pasos. La revisas antes de guardar.')}</span>
                        </span>
                    </button>
                )}
                {issues.length > 0 && (
                    <div data-testid="imcrm-summary-issues">
                        <h3 className="imcrm-m-0 imcrm-mb-2 imcrm-text-[13px] imcrm-font-semibold">{sprintf(_n('Falta %d cosa para que funcione', 'Faltan %d cosas para que funcione', issues.length), issues.length)}</h3>
                        <ul className="imcrm-m-0 imcrm-flex imcrm-list-none imcrm-flex-col imcrm-gap-1 imcrm-p-0">
                            {issues.map((i) => (
                                <li key={`${i.path}·${i.message}`}>
                                    <button
                                        type="button"
                                        onClick={() => onSelect(issueStepKey(i.path))}
                                        className="imcrm-flex imcrm-w-full imcrm-cursor-pointer imcrm-items-start imcrm-gap-2 imcrm-rounded-lg imcrm-border-0 imcrm-bg-warning/10 imcrm-px-2.5 imcrm-py-2 imcrm-text-left imcrm-text-[12.5px] imcrm-leading-[18px] imcrm-text-foreground hover:imcrm-bg-warning/20"
                                    >
                                        <AlertCircle className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-[hsl(var(--imcrm-warning-ink))]" aria-hidden />
                                        <span className="imcrm-min-w-0 imcrm-flex-1">{describeIssue(i)}</span>
                                        <ChevronRight className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                <label className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-text-[13px]">
                    <span className="imcrm-font-semibold">{__('Descripción')}</span>
                    <textarea
                        value={description}
                        onChange={(e) => onDescription(e.target.value)}
                        rows={3}
                        placeholder={__('Para qué sirve, por si otra persona la abre (opcional)')}
                        className="imcrm-w-full imcrm-resize-y imcrm-rounded-lg imcrm-border imcrm-border-solid imcrm-border-input imcrm-bg-background imcrm-px-3 imcrm-py-2 imcrm-font-[inherit] imcrm-text-[13px] imcrm-leading-5 imcrm-text-foreground placeholder:imcrm-text-muted-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                        data-testid="imcrm-automation-description"
                    />
                </label>
                <div>
                    <h3 className="imcrm-m-0 imcrm-mb-2 imcrm-text-[13px] imcrm-font-semibold">{__('Atajos del teclado')}</h3>
                    <dl className="imcrm-m-0 imcrm-grid imcrm-grid-cols-[1fr_auto] imcrm-gap-x-3 imcrm-gap-y-1.5 imcrm-text-[12.5px] imcrm-text-muted-foreground">
                        {KEYS.map(([k, label]) => (
                            <div key={k} className="imcrm-contents">
                                <dt>{__(label)}</dt>
                                <dd className="imcrm-m-0 imcrm-text-right">
                                    <kbd className="imcrm-rounded imcrm-border imcrm-border-solid imcrm-border-border imcrm-bg-muted imcrm-px-1.5 imcrm-py-0.5 imcrm-font-[inherit] imcrm-text-[11.5px] imcrm-text-foreground">{k}</kbd>
                                </dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </div>
        </section>
    );
}
