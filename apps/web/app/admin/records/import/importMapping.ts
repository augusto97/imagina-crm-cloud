import type { ImportCheckResult, ImportCsvPreviewResult, ImportCsvRunInput, ImportOnInvalid, ImportRowMap } from '@imagina-base/shared';

/**
 * v0.1.526 — La parte de «Importar» que no dibuja nada: qué columnas van a qué
 * campo, qué se manda al servidor y cuándo hace falta mostrar la revisión.
 */
export interface NewFieldSpec {
    label: string;
    type: string;
}

export interface ImportChoice {
    mapping: Record<number, string>;
    newFields: Record<number, NewFieldSpec>;
}

/** Lo que se manda a revisar o a importar. `null` = no hay ninguna columna elegida. */
export function importBody(
    file: { csv: string; source: 'csv' | 'xlsx'; rowMap?: ImportRowMap },
    choice: ImportChoice,
    onInvalid?: ImportOnInvalid,
): ImportCsvRunInput | null {
    const mapping: Record<string, string> = {};
    for (const [k, slug] of Object.entries(choice.mapping)) if (slug) mapping[k] = slug;
    const new_fields = Object.entries(choice.newFields)
        .filter(([, spec]) => spec.label.trim() !== '')
        .map(([idx, spec]) => ({ csv_column_index: Number(idx), label: spec.label.trim(), type: spec.type as ImportCsvRunInput['new_fields'][number]['type'] }));
    if (Object.keys(mapping).length === 0 && new_fields.length === 0) return null;
    return {
        csv: file.csv,
        mapping,
        new_fields,
        source: file.source,
        ...(file.rowMap ? { row_map: file.rowMap } : {}),
        ...(onInvalid ? { on_invalid: onInvalid } : {}),
    };
}

/** Hay algo que decidir (o que conviene ver) antes de importar. Un archivo limpio entra directo. */
export function needsReview(check: ImportCheckResult): boolean {
    return (
        check.plan_error !== null ||
        check.with_problems > 0 ||
        check.blocked > 0 ||
        check.new_options.length > 0 ||
        check.notes.length > 0 ||
        check.truncated ||
        check.ready + check.with_problems === 0
    );
}

/** Cuántos registros se crean con lo elegido. */
export function enteringRows(check: ImportCheckResult, onInvalid: ImportOnInvalid): number {
    return check.ready + (onInvalid === 'empty' ? check.with_problems : 0);
}

/** Cuántas filas del archivo quedan afuera con lo elegido (sin contar las vacías). */
export function leftOutRows(check: ImportCheckResult, onInvalid: ImportOnInvalid): number {
    return check.blocked + (onInvalid === 'skip' ? check.with_problems : 0);
}

/** Campos que reciben más de una columna: sólo queda el dato de la última. */
export function repeatedTargets(preview: Pick<ImportCsvPreviewResult, 'fields'>, mapping: Record<number, string>): string[] {
    const seen = new Map<string, number>();
    for (const slug of Object.values(mapping)) if (slug) seen.set(slug, (seen.get(slug) ?? 0) + 1);
    return preview.fields.filter((f) => (seen.get(f.slug) ?? 0) > 1).map((f) => f.label);
}
