import type { ImportCsvRunResult } from '@imagina-base/shared';

import { fieldTypeLabelOf } from '@/lib/fieldTypeCatalog';
import { __, _n, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';

import { Notice } from './ImportMapStep';

/** Lo que dejó una importación (la misma vista para la directa y la de segundo plano). */
export function ImportResult({ result, fieldLabel, showErrors }: { result: ImportCsvRunResult; fieldLabel: (slug: string) => string; showErrors: boolean }): JSX.Element {
    const warnings = result.warning_count ?? result.cell_warnings.length;
    const errors = result.error_count ?? result.errors.length;
    const options = Object.entries(result.expanded_options ?? {});
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-text-xs" data-testid="imcrm-import-result">
            {result.linked_subtasks > 0 && (
                <p className="imcrm-text-muted-foreground">{sprintf(_n('%s quedó como subtarea.', '%s quedaron como subtareas.', result.linked_subtasks), formatNumber(result.linked_subtasks))}</p>
            )}
            {showErrors && errors > 0 && (
                <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3">
                    <p className="imcrm-font-medium imcrm-text-destructive">{sprintf(_n('%s fila no entró:', '%s filas no entraron:', errors), formatNumber(errors))}</p>
                    <ul className="imcrm-mt-1.5 imcrm-max-h-48 imcrm-space-y-1 imcrm-overflow-y-auto" tabIndex={0} aria-label={__('Filas que no entraron')}>
                        {result.errors.slice(0, 200).map((e, i) => (
                            <li key={i}>
                                {e.row > 0 && <span className="imcrm-font-medium imcrm-tabular-nums">{sprintf(__('Fila %s'), formatNumber(e.row))}: </span>}
                                <span className="imcrm-text-muted-foreground">{e.message}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {warnings > 0 && (
                <details className="imcrm-rounded-md imcrm-border imcrm-border-warning/40 imcrm-bg-warning/5 imcrm-p-3">
                    <summary className="imcrm-cursor-pointer imcrm-font-medium">
                        {sprintf(_n('%s celda quedó vacía porque su dato no se pudo leer', '%s celdas quedaron vacías porque su dato no se pudo leer', warnings), formatNumber(warnings))}
                    </summary>
                    <ul className="imcrm-mt-2 imcrm-max-h-52 imcrm-space-y-1 imcrm-overflow-y-auto" tabIndex={0} aria-label={__('Celdas que quedaron vacías')}>
                        {result.cell_warnings.slice(0, 200).map((w, i) => (
                            <li key={i}>
                                <span className="imcrm-font-medium imcrm-tabular-nums">{sprintf(__('Fila %s'), formatNumber(w.row))}</span> · {w.field_label}: «{w.raw}»
                                {w.message && <span className="imcrm-text-muted-foreground"> — {w.message}</span>}
                            </li>
                        ))}
                        {warnings > Math.min(200, result.cell_warnings.length) && (
                            <li className="imcrm-text-muted-foreground">{sprintf(__('Y %s más.'), formatNumber(warnings - Math.min(200, result.cell_warnings.length)))}</li>
                        )}
                    </ul>
                </details>
            )}
            {result.unmapped_columns_with_data.length > 0 && (
                <Notice title={__('Columnas del archivo que no se importaron')}>
                    {result.unmapped_columns_with_data
                        .map((c) => `${c.header || sprintf(__('Columna %d'), c.column_index + 1)} (${sprintf(_n('%s fila con datos', '%s filas con datos', c.rows_with_data), formatNumber(c.rows_with_data))})`)
                        .join(', ')}
                </Notice>
            )}
            {(result.created_fields.length > 0 || options.length > 0) && (
                <div className="imcrm-space-y-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3">
                    {result.created_fields.length > 0 && (
                        <p>
                            <span className="imcrm-font-medium">{_n('Campo nuevo:', 'Campos nuevos:', result.created_fields.length)}</span>{' '}
                            {result.created_fields.map((f) => `${f.label} (${fieldTypeLabelOf(f)})`).join(', ')}
                        </p>
                    )}
                    {options.map(([slug, opts]) => (
                        <p key={slug}>
                            <span className="imcrm-font-medium">{sprintf(__('Opciones nuevas en «%s»:'), fieldLabel(slug))}</span> {opts.map((o) => o.label).join(', ')}
                        </p>
                    ))}
                </div>
            )}
            {result.truncated && (
                <Notice title={__('El archivo era más largo')}>{__('Entraron las filas que se importan de una vez. Importa el resto en otro archivo.')}</Notice>
            )}
        </div>
    );
}
