import { Plus, TriangleAlert } from 'lucide-react';
import { IMPORT_ID_COLUMN, IMPORT_PARENT_COLUMN, type ImportCsvPreviewResult } from '@imagina-base/shared';

import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { fieldTypeLabel, fieldTypeLabelOf } from '@/lib/fieldTypeCatalog';
import { __, _n, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';

import { repeatedTargets, type NewFieldSpec } from './importMapping';

/** Tipos disponibles para «crear campo nuevo». Coinciden con `IMPORT_CREATABLE_TYPES`. */
const CREATABLE_TYPES = [
    'text',
    'long_text',
    'number',
    'currency',
    'select',
    'multi_select',
    'date',
    'datetime',
    'checkbox',
    'url',
    'email',
    'phone',
    'rating',
    'percent',
    'duration',
] as const;

/** No es un campo: la persona eligió crear uno con esa columna. */
const NEW_TOKEN = '__new__';

interface MapStepProps {
    preview: ImportCsvPreviewResult;
    mapping: Record<number, string>;
    newFields: Record<number, NewFieldSpec>;
    onMappingChange: (next: Record<number, string>) => void;
    onNewFieldsChange: (next: Record<number, NewFieldSpec>) => void;
    canCreateFields: boolean;
}

/** Paso 2 de importar: a qué campo va cada columna del archivo. */
export function ImportMapStep({ preview, mapping, newFields, onMappingChange, onNewFieldsChange, canCreateFields }: MapStepProps): JSX.Element {
    const choose = (idx: number, value: string, defaultLabel: string, defaultType: string): void => {
        if (value === NEW_TOKEN) {
            const m = { ...mapping };
            delete m[idx];
            onMappingChange(m);
            onNewFieldsChange({ ...newFields, [idx]: { label: defaultLabel || sprintf(__('Columna %d'), idx + 1), type: defaultType } });
            return;
        }
        if (newFields[idx]) {
            const nf = { ...newFields };
            delete nf[idx];
            onNewFieldsChange(nf);
        }
        const m = { ...mapping };
        if (value === '') delete m[idx];
        else m[idx] = value;
        onMappingChange(m);
    };

    const updateNewField = (idx: number, patch: Partial<NewFieldSpec>): void => {
        const current = newFields[idx];
        if (current) onNewFieldsChange({ ...newFields, [idx]: { ...current, ...patch } });
    };

    const newCount = Object.keys(newFields).length;
    const mappedSlugs = new Set(Object.values(mapping));
    const unmappedRequired = preview.fields.filter((f) => f.is_required && !mappedSlugs.has(f.slug));
    const repeated = repeatedTargets(preview, mapping);
    // Columnas con datos que no van a ningún lado: que se vea antes de perderlos.
    const ignored = preview.headers.flatMap((header, idx) => {
        if (mapping[idx] !== undefined || newFields[idx] !== undefined) return [];
        const sample = preview.sample.map((row) => (row[idx] ?? '').trim()).find((v) => v !== '');
        return sample ? [{ idx, header, sample }] : [];
    });

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <p className="imcrm-text-sm imcrm-text-muted-foreground">
                {sprintf(
                    __('%1$s · %2$s. Elige a qué campo va cada columna; lo que dejes en «No importar» se ignora.'),
                    sprintf(_n('%s fila', '%s filas', preview.total_rows), formatNumber(preview.total_rows)),
                    sprintf(_n('%s columna', '%s columnas', preview.headers.length), formatNumber(preview.headers.length)),
                )}
                {newCount > 0 && (
                    <span className="imcrm-font-medium imcrm-text-foreground"> {sprintf(_n('Se crea %d campo nuevo.', 'Se crean %d campos nuevos.', newCount), newCount)}</span>
                )}
            </p>

            {unmappedRequired.length > 0 && (
                <Notice title={__('Faltan campos obligatorios')}>
                    {sprintf(
                        _n(
                            'Ninguna columna llena «%s». Elige la suya, o en el paso siguiente decides si las filas entran sin ese dato.',
                            'Ninguna columna llena %s. Elige las suyas, o en el paso siguiente decides si las filas entran sin esos datos.',
                            unmappedRequired.length,
                        ),
                        unmappedRequired.length === 1 ? unmappedRequired[0]!.label : unmappedRequired.map((f) => `«${f.label}»`).join(', '),
                    )}
                </Notice>
            )}
            {repeated.length > 0 && (
                <Notice title={__('Dos columnas van al mismo campo')}>
                    {sprintf(__('%s recibe más de una columna: sólo queda el dato de la última.'), repeated.map((l) => `«${l}»`).join(', '))}
                </Notice>
            )}

            <ul className="imcrm-divide-y imcrm-divide-border imcrm-rounded-lg imcrm-border imcrm-border-border">
                {preview.headers.map((header, idx) => {
                    const examples = preview.sample
                        .slice(0, 3)
                        .map((r) => r[idx] ?? '')
                        .filter((v) => v !== '');
                    const spec = newFields[idx];
                    const suggestedType = preview.suggested_types?.[String(idx)] ?? 'text';
                    const name = header || sprintf(__('Columna %d'), idx + 1);
                    return (
                        <li key={idx} className="imcrm-grid imcrm-gap-x-4 imcrm-gap-y-1.5 imcrm-px-3 imcrm-py-2.5 sm:imcrm-grid-cols-2 sm:imcrm-items-start">
                            <div className="imcrm-min-w-0 sm:imcrm-pt-1">
                                <p className="imcrm-truncate imcrm-text-[13px] imcrm-font-medium" title={name}>
                                    {name}
                                </p>
                                <p className="imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground" title={examples.join(' · ')}>
                                    {examples.length > 0 ? examples.join(' · ') : __('Sin datos en las primeras filas')}
                                </p>
                            </div>
                            <div className="imcrm-min-w-0">
                                <Select
                                    value={spec ? NEW_TOKEN : (mapping[idx] ?? '')}
                                    onChange={(e) => choose(idx, e.target.value, header, suggestedType)}
                                    aria-label={sprintf(__('Campo para la columna «%s»'), name)}
                                    className="imcrm-h-8"
                                    data-testid={`imcrm-import-map-${idx}`}
                                >
                                    <option value="">{__('No importar')}</option>
                                    {preview.fields.length > 0 && (
                                        <optgroup label={__('Campos de la lista')}>
                                            {preview.fields.map((f) => (
                                                <option key={f.id} value={f.slug}>
                                                    {f.label} ({fieldTypeLabelOf(f)})
                                                </option>
                                            ))}
                                        </optgroup>
                                    )}
                                    <optgroup label={__('Subtareas')}>
                                        <option value={IMPORT_ID_COLUMN}>{__('ID de la fila (para referenciarla)')}</option>
                                        <option value={IMPORT_PARENT_COLUMN}>{__('Subtarea de…')}</option>
                                    </optgroup>
                                    {canCreateFields && <option value={NEW_TOKEN}>+ {__('Crear campo nuevo')}</option>}
                                </Select>
                                {spec && (
                                    <div className="imcrm-mt-1.5 imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-md imcrm-bg-primary/5 imcrm-p-2">
                                        <Input
                                            value={spec.label}
                                            onChange={(e) => updateNewField(idx, { label: e.target.value })}
                                            placeholder={__('Nombre del campo')}
                                            aria-label={__('Nombre del campo')}
                                            className="imcrm-h-8"
                                        />
                                        <Select value={spec.type} onChange={(e) => updateNewField(idx, { type: e.target.value })} aria-label={__('Tipo del campo')} className="imcrm-h-8">
                                            {CREATABLE_TYPES.map((t) => (
                                                <option key={t} value={t}>
                                                    {fieldTypeLabel(t)}
                                                </option>
                                            ))}
                                        </Select>
                                        <p className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-text-muted-foreground">
                                            <Plus className="imcrm-h-3 imcrm-w-3" aria-hidden />
                                            {sprintf(__('Por los datos, parece: %s.'), fieldTypeLabel(suggestedType))}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>

            {ignored.length > 0 && (
                <Notice title={sprintf(_n('%d columna con datos no se importa', '%d columnas con datos no se importan', ignored.length), ignored.length)}>
                    {ignored.map((c) => `${c.header || sprintf(__('Columna %d'), c.idx + 1)} («${c.sample.slice(0, 40)}»)`).join(', ')}
                </Notice>
            )}
        </div>
    );
}

export function Notice({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-warning/40 imcrm-bg-warning/10 imcrm-px-3 imcrm-py-2 imcrm-text-xs">
            <TriangleAlert className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-warning" aria-hidden />
            <div className="imcrm-min-w-0">
                <p className="imcrm-font-medium">{title}</p>
                <div className="imcrm-mt-0.5 imcrm-break-words imcrm-text-foreground/80">{children}</div>
            </div>
        </div>
    );
}
