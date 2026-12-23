import { Ban, Download, Loader2 } from 'lucide-react';
import type { ImportCheckResult, ImportOnInvalid } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { fieldTypeLabel } from '@/lib/fieldTypeCatalog';
import { __, _n, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { leftOutRows } from './importMapping';
import { Notice } from './ImportMapStep';

interface ReviewStepProps {
    check: ImportCheckResult;
    onInvalid: ImportOnInvalid;
    onChange: (next: ImportOnInvalid) => void;
    onDownload: () => void;
    downloading: boolean;
}

/**
 * v0.1.526 — Paso 3 de importar, sólo si hay algo que ver: qué datos no se
 * pueden leer (y en qué filas), qué filas no entran y qué opciones se crean.
 * Nada se escribió todavía: se elige aquí y recién entonces se importa.
 */
export function ImportReviewStep({ check, onInvalid, onChange, onDownload, downloading }: ReviewStepProps): JSX.Element {
    const problemCells = check.columns.reduce((sum, c) => sum + c.count, 0);
    const left = leftOutRows(check, onInvalid);
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-4" data-testid="imcrm-import-review">
            {check.plan_error && (
                <p role="alert" className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-px-3 imcrm-py-2 imcrm-text-sm imcrm-text-destructive">
                    {check.plan_error}
                </p>
            )}

            <dl className={cn('imcrm-grid imcrm-grid-cols-3 imcrm-gap-2', check.empty > 0 && 'sm:imcrm-grid-cols-4')}>
                <Stat label={__('Entran bien')} value={check.ready} tone="ok" testId="imcrm-import-ready" />
                <Stat label={__('Con un dato por revisar')} value={check.with_problems} tone={check.with_problems > 0 ? 'warn' : 'muted'} testId="imcrm-import-problems" />
                <Stat label={__('No entran')} value={check.blocked} tone={check.blocked > 0 ? 'bad' : 'muted'} testId="imcrm-import-blocked" />
                {check.empty > 0 && <Stat label={__('Vacías (se saltan)')} value={check.empty} tone="muted" />}
            </dl>

            {check.notes.map((note) => (
                <Notice key={note} title={__('Una columna se ignora')}>
                    {note}
                </Notice>
            ))}
            {check.truncated && (
                <Notice title={__('El archivo es más largo de lo que se importa de una vez')}>
                    {sprintf(__('Entran las primeras %s filas. Para el resto, divide el archivo en partes.'), formatNumber(check.total_rows))}
                </Notice>
            )}

            {check.with_problems > 0 && (
                <section className="imcrm-rounded-xl imcrm-border imcrm-border-border">
                    <div className="imcrm-border-b imcrm-border-border imcrm-px-4 imcrm-py-3">
                        <h3 className="imcrm-text-sm imcrm-font-semibold">
                            {sprintf(_n('%s dato por revisar', '%s datos por revisar', problemCells), formatNumber(problemCells))}
                        </h3>
                        <div className="imcrm-mt-2 imcrm-grid imcrm-gap-2 sm:imcrm-grid-cols-2" role="radiogroup" aria-label={__('Qué hacer con esas filas')}>
                            <Choice
                                checked={onInvalid === 'empty'}
                                onSelect={() => onChange('empty')}
                                title={sprintf(_n('Importar esa fila sin ese dato', 'Importar las %s filas sin ese dato', check.with_problems), formatNumber(check.with_problems))}
                                hint={__('La celda queda vacía y la completas después.')}
                                testId="imcrm-import-invalid-empty"
                            />
                            <Choice
                                checked={onInvalid === 'skip'}
                                onSelect={() => onChange('skip')}
                                title={sprintf(_n('No importar esa fila', 'No importar esas %s filas', check.with_problems), formatNumber(check.with_problems))}
                                hint={__('Las bajas, las corriges y las importas después.')}
                                testId="imcrm-import-invalid-skip"
                            />
                        </div>
                    </div>
                    <ul className="imcrm-divide-y imcrm-divide-border">
                        {check.columns.map((c) => (
                            <li key={`${c.column_index}-${c.message}`} className="imcrm-px-4 imcrm-py-3 imcrm-text-xs" data-testid="imcrm-import-column">
                                <p className="imcrm-text-[13px] imcrm-font-medium">
                                    {c.field_label} <span className="imcrm-font-normal imcrm-text-muted-foreground">({fieldTypeLabel(c.field_type)})</span>
                                    {c.header !== '' && c.header !== c.field_label && (
                                        <span className="imcrm-font-normal imcrm-text-muted-foreground"> · {sprintf(__('columna «%s»'), c.header)}</span>
                                    )}
                                </p>
                                <p className="imcrm-mt-0.5 imcrm-text-muted-foreground">{c.message}</p>
                                <div className="imcrm-mt-1.5 imcrm-flex imcrm-flex-wrap imcrm-gap-1.5 empty:imcrm-hidden">
                                    {c.values.filter((v) => v.raw !== '').map((v) => (
                                        <span key={v.raw} className="imcrm-inline-flex imcrm-max-w-full imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-bg-muted imcrm-px-1.5 imcrm-py-0.5">
                                            <span className="imcrm-truncate">«{v.raw}»</span>
                                            {v.count > 1 && <span className="imcrm-shrink-0 imcrm-tabular-nums imcrm-text-muted-foreground">× {formatNumber(v.count)}</span>}
                                        </span>
                                    ))}
                                </div>
                            </li>
                        ))}
                    </ul>
                    {check.cells.length > 0 && (
                        <details className="imcrm-border-t imcrm-border-border imcrm-px-4 imcrm-py-2.5 imcrm-text-xs">
                            <summary className="imcrm-cursor-pointer imcrm-font-medium imcrm-text-primary">{__('Ver fila por fila')}</summary>
                            <ul className="imcrm-mt-2 imcrm-max-h-52 imcrm-space-y-1 imcrm-overflow-y-auto" tabIndex={0} aria-label={__('Datos por revisar')}>
                                {check.cells.map((c, i) => (
                                    <li key={i} data-testid="imcrm-import-cell">
                                        <span className="imcrm-font-medium imcrm-tabular-nums">{sprintf(__('Fila %s'), formatNumber(c.row))}</span> · {c.field_label}: {c.raw === '' ? __('sin dato') : `«${c.raw}»`}
                                    </li>
                                ))}
                                {problemCells > check.cells.length && (
                                    <li className="imcrm-text-muted-foreground">{sprintf(__('Y %s más.'), formatNumber(problemCells - check.cells.length))}</li>
                                )}
                            </ul>
                        </details>
                    )}
                </section>
            )}

            {check.blocked > 0 && (
                <section className="imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-px-4 imcrm-py-3">
                    <h3 className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-sm imcrm-font-semibold">
                        <Ban className="imcrm-h-4 imcrm-w-4 imcrm-text-destructive" aria-hidden />
                        {sprintf(_n('%s fila no entra', '%s filas no entran', check.blocked), formatNumber(check.blocked))}
                    </h3>
                    <ul className="imcrm-mt-2 imcrm-max-h-40 imcrm-space-y-1 imcrm-overflow-y-auto imcrm-text-xs" tabIndex={0} aria-label={__('Filas que no entran')}>
                        {check.rows.map((r) => (
                            <li key={r.row}>
                                <span className="imcrm-font-medium imcrm-tabular-nums">{sprintf(__('Fila %s'), formatNumber(r.row))}</span>: <span className="imcrm-text-muted-foreground">{r.message}</span>
                            </li>
                        ))}
                        {check.blocked > check.rows.length && (
                            <li className="imcrm-text-muted-foreground">{sprintf(__('Y %s más.'), formatNumber(check.blocked - check.rows.length))}</li>
                        )}
                    </ul>
                </section>
            )}

            {left > 0 && (
                <div>
                    <Button variant="outline" size="sm" onClick={onDownload} disabled={downloading} className="imcrm-gap-1.5" data-testid="imcrm-import-download-problems">
                        {downloading ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden /> : <Download className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />}
                        {sprintf(_n('Descargar la fila que queda afuera', 'Descargar las %s filas que quedan afuera', left), formatNumber(left))}
                    </Button>
                    <p className="imcrm-mt-1 imcrm-text-xs imcrm-text-muted-foreground">{__('Sólo esas filas, con una columna que dice qué corregir en cada una.')}</p>
                </div>
            )}

            {check.new_options.length > 0 && (
                <section className="imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-px-4 imcrm-py-3 imcrm-text-xs">
                    <h3 className="imcrm-text-sm imcrm-font-semibold">{__('Opciones que se agregan')}</h3>
                    <p className="imcrm-mt-0.5 imcrm-text-muted-foreground">{__('No existen todavía. Si alguna es un error de escritura, corrígela en el archivo antes de importar.')}</p>
                    <ul className="imcrm-mt-2 imcrm-space-y-2">
                        {check.new_options.map((o) => (
                            <li key={o.field_label} className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-1.5">
                                <span className="imcrm-font-medium">{o.field_label}:</span>
                                {o.options.slice(0, 30).map((label) => (
                                    <span key={label} className="imcrm-rounded-md imcrm-bg-muted imcrm-px-1.5 imcrm-py-0.5">
                                        {label}
                                    </span>
                                ))}
                                {o.options.length > 30 && <span className="imcrm-text-muted-foreground">{sprintf(__('y %s más'), formatNumber(o.options.length - 30))}</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}

function Choice({ checked, onSelect, title, hint, testId }: { checked: boolean; onSelect: () => void; title: string; hint: string; testId: string }): JSX.Element {
    return (
        <label
            className={cn(
                'imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-px-3 imcrm-py-2 imcrm-transition-colors focus-within:imcrm-ring-2 focus-within:imcrm-ring-ring',
                checked ? 'imcrm-border-primary imcrm-bg-primary/5' : 'imcrm-border-border hover:imcrm-bg-accent/50',
            )}
        >
            <input type="radio" name="imcrm-import-on-invalid" checked={checked} onChange={onSelect} className="imcrm-mt-0.5" data-testid={testId} />
            <span>
                <span className="imcrm-block imcrm-text-[13px] imcrm-font-medium">{title}</span>
                <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">{hint}</span>
            </span>
        </label>
    );
}

function Stat({ label, value, tone, testId }: { label: string; value: number; tone: 'ok' | 'warn' | 'bad' | 'muted'; testId?: string }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col-reverse imcrm-justify-end imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-px-3 imcrm-py-2">
            <dt className="imcrm-text-xs imcrm-text-muted-foreground">{label}</dt>
            <dd
                className={cn(
                    'imcrm-m-0 imcrm-text-lg imcrm-font-semibold imcrm-tabular-nums',
                    tone === 'ok' && 'imcrm-text-success',
                    tone === 'warn' && 'imcrm-text-warning',
                    tone === 'bad' && 'imcrm-text-destructive',
                    tone === 'muted' && 'imcrm-text-muted-foreground',
                )}
                data-testid={testId}
            >
                {formatNumber(value)}
            </dd>
        </div>
    );
}
