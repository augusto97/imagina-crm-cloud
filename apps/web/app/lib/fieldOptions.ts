import { foldSearchText, type StatusGroup } from '@imagina-base/shared';

import { isHexColor, isPresetColor, type OptionColor } from '@/components/ui/color-picker';
import { __, sprintf } from '@/lib/i18n';
import { slugify } from '@/lib/slug';

/**
 * v0.1.525 — Las opciones de una selección mientras se editan.
 *
 * El valor interno es lo que está guardado en los registros. Antes se
 * recalculaba al cambiar la etiqueta mientras «se pareciera» a ella, también en
 * una opción ya guardada: corregir «Vencido» por «En mora» dejaba sin opción a
 * todos los registros que la tenían. Ahora sólo una opción NUEVA (`draft`) sigue
 * a su etiqueta; una guardada no cambia nunca de valor.
 */
export interface OptionRow {
    value: string;
    label: string;
    color: OptionColor | null;
    /** v0.1.502 (A17) — abierto, hecho o cerrado (sólo si el campo es el estado). */
    group: StatusGroup | null;
    /** Todavía sin guardar: ningún registro la usa. No viaja al servidor. */
    draft: boolean;
}

/** Largo máximo de una opción (el del schema compartido). */
export const MAX_OPTION_LENGTH = 190;

/** Lee `config.options` tolerando configs viejas o importadas. */
export function readOptionRows(config: Record<string, unknown>): OptionRow[] {
    const raw = config.options;
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null)
        .map((o) => ({
            value: typeof o.value === 'string' ? o.value : String(o.value ?? ''),
            label: typeof o.label === 'string' ? o.label : String(o.label ?? ''),
            // Presets nombrados o hex (#rrggbb); cualquier otra cosa se descarta.
            color: typeof o.color === 'string' && (isPresetColor(o.color) || isHexColor(o.color)) ? o.color : null,
            group: o.group === 'open' || o.group === 'done' || o.group === 'closed' ? o.group : null,
            draft: o.draft === true,
        }));
}

/** Las filas de vuelta a la config (color, grupo y borrador sólo si los hay). */
export function writeOptionRows(rows: readonly OptionRow[]): Array<Record<string, unknown>> {
    return rows.map((o) => ({
        value: o.value,
        label: o.label,
        ...(o.color ? { color: o.color } : {}),
        ...(o.group ? { group: o.group } : {}),
        ...(o.draft ? { draft: true } : {}),
    }));
}

/** Valor interno de una opción a partir de su etiqueta, sin chocar con las otras. */
export function optionValueFor(label: string, options: ReadonlyArray<{ value: string }>, index: number): string {
    const base = slugify(label);
    return base === '' ? '' : freeValue(base, options, index);
}

function freeValue(base: string, options: ReadonlyArray<{ value: string }>, index: number): string {
    const taken = new Set(options.filter((_, j) => j !== index).map((o) => o.value));
    let candidate = base;
    for (let n = 2; taken.has(candidate); n++) candidate = `${base}_${n}`;
    return candidate;
}

/** Cambia la etiqueta de una opción; el valor interno la sigue sólo si es nueva y nadie lo tocó. */
export function renameOption(rows: readonly OptionRow[], index: number, label: string): OptionRow[] {
    return rows.map((row, i) => {
        if (i !== index) return row;
        const auto = row.draft && (row.value === '' || row.value === optionValueFor(row.label, rows, i));
        return { ...row, label, value: auto ? optionValueFor(label, rows, i) : row.value };
    });
}

export function newOptionRow(isStatus: boolean): OptionRow {
    return { value: '', label: '', color: null, group: isStatus ? 'open' : null, draft: true };
}

/** ¿Una fila nueva que todavía no dice nada? (se ignora al guardar) */
export function isBlankDraft(row: OptionRow): boolean {
    return row.draft && row.label.trim() === '';
}

/** Tope de líneas al pegar (una columna entera de una hoja no son opciones). */
const MAX_PASTED = 200;

/**
 * Pegar varias líneas (de una hoja, de un correo) crea una opción por línea.
 * `null` si lo pegado es una sola línea: se pega como texto normal. No repite
 * las que ya están; de varias columnas toma la primera.
 */
export function pasteOptions(rows: readonly OptionRow[], index: number, text: string, isStatus: boolean): { rows: OptionRow[]; focus: number } | null {
    const lines = text.split(/\r\n|\r|\n/).map((l) => (l.split('\t')[0] ?? '').trim().slice(0, MAX_OPTION_LENGTH)).filter((l) => l !== '');
    if (lines.length < 2) return null;
    const out = [...rows];
    // La fila donde se pega, si está vacía, la ocupa la primera línea.
    const target = out[index];
    let at = index + 1;
    if (target && isBlankDraft(target)) {
        out.splice(index, 1);
        at = index;
    }
    const seen = new Set(out.map((o) => foldSearchText(o.label.trim())));
    for (const label of lines.slice(0, MAX_PASTED)) {
        const key = foldSearchText(label);
        if (seen.has(key)) continue;
        seen.add(key);
        out.splice(at, 0, { ...newOptionRow(isStatus), label, value: optionValueFor(label, out, -1) });
        at++;
    }
    return { rows: out, focus: Math.max(0, at - 1) };
}

export type CleanConfig = { ok: true; config: Record<string, unknown> } | { ok: false; message: string };

/**
 * La config lista para guardar: sin las filas nuevas que quedaron vacías, sin
 * la marca de borrador y con un valor interno en cada opción. Una opción ya
 * guardada sin nombre se avisa con palabras (el servidor respondía «Config
 * inválida para 'select'…»).
 */
export function cleanFieldConfig(type: string, config: Record<string, unknown>): CleanConfig {
    if ((type !== 'select' && type !== 'multi_select') || !Array.isArray(config.options)) return { ok: true, config };
    const rows = readOptionRows(config).filter((o) => !isBlankDraft(o));
    const out: OptionRow[] = [];
    for (const row of rows) {
        const label = row.label.trim();
        if (label === '') {
            return {
                ok: false,
                /* translators: %s: valor interno de la opción */
                message: sprintf(__('Una opción se quedó sin nombre (antes era «%s»). Escríbelo o quita la opción.'), row.value),
            };
        }
        // «🔥» no deja nada para el valor interno: se usa uno genérico.
        const wanted = row.value.trim() !== '' ? row.value : 'opcion';
        const value = row.draft ? freeValue(wanted, [...out, ...rows.filter((r) => !r.draft)], -1) : row.value;
        out.push({ ...row, label, value, draft: false });
    }
    return { ok: true, config: { ...config, options: writeOptionRows(out) } };
}
