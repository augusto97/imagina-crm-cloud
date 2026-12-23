import { CheckCircle2, Loader2, TriangleAlert } from 'lucide-react';

import { formulaConversionNote } from '@/lib/fieldTypeMigration';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import type { ConversionState } from './useFieldConversion';

/** v0.1.525 — Bajo el tipo elegido: qué se conserva y qué queda vacío, antes de guardar. */
export function FieldConversionNotice({ from, to, state }: { from: string; to: string; state: ConversionState }): JSX.Element | null {
    const note = formulaConversionNote(from, to);
    if (note === null && state.status === 'idle') return null;
    const loses = state.status === 'error' || (state.status === 'ready' && state.summary.loses);
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
            {note !== null ? (
                <p className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-muted/40 imcrm-px-2.5 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground">
                    {note}
                </p>
            ) : null}
            {state.status !== 'idle' ? (
                <div
                    role="status"
                    data-testid="field-conversion-notice"
                    className={cn(
                        'imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-px-2.5 imcrm-py-2 imcrm-text-xs imcrm-leading-relaxed',
                        loses
                            ? 'imcrm-border-warning/40 imcrm-bg-warning/10 imcrm-text-warning'
                            : 'imcrm-border-border imcrm-bg-muted/40 imcrm-text-muted-foreground',
                    )}
                >
                    {state.status === 'loading' ? (
                        <Loader2 className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-animate-spin" aria-hidden />
                    ) : loses ? (
                        <TriangleAlert className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    ) : (
                        <CheckCircle2 className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    )}
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-0.5">
                        {state.status === 'loading' ? <span>{__('Revisando los valores guardados…')}</span> : null}
                        {state.status === 'error' ? (
                            <span>{__('No se pudo revisar qué pasa con los valores guardados. Los que no encajen en el tipo nuevo quedarán vacíos.')}</span>
                        ) : null}
                        {state.status === 'ready'
                            ? state.summary.lines.map((line) => (
                                  <span key={line} className="imcrm-break-words">
                                      {line}
                                  </span>
                              ))
                            : null}
                    </div>
                </div>
            ) : null}
        </div>
    );
}
