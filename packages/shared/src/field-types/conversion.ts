import { z } from 'zod';
import { FIELD_TYPES, fieldTypeSchema, type FieldType } from '../schemas/field';

/**
 * v0.1.525 — Cambiar el tipo de un campo: a qué se puede convertir cada uno y
 * qué pasa con lo que ya está guardado.
 *
 * UNA sola tabla para los dos lados. Antes la pantalla tenía la suya (heredada
 * del plugin) y ofrecía cuatro destinos para un texto, mientras el servidor
 * aceptaba quince y la ayuda los prometía.
 */

/**
 * Tipos NO convertibles: su valor no vive como un dato suelto en el registro
 * (relation vive en la tabla `relations`, computed jamás se persiste, file son
 * ids de adjuntos que quedarían huérfanos).
 */
const NON_CONVERTIBLE: readonly FieldType[] = [
    'computed', 'relation', 'file', 'lookup', 'rollup', 'ai', 'time_tracked',
    // A9 — progreso del checklist (se calcula de los ítems).
    'checklist_progress',
    // v0.1.300 — columnas de sistema (no tienen datos propios).
    'created_at', 'updated_at', 'created_by', 'updated_by',
    // Campo «Botón»: no guarda valor (sólo su config).
    'button',
    // C5 — «Aprobación»: su valor sale de las solicitudes, no de `data`.
    'approval',
];

/** Fórmulas (A1): a qué tipos se convierte una fórmula (guardando el valor calculado). */
const FORMULA_TARGETS: readonly FieldType[] = [
    'text', 'long_text', 'number', 'currency', 'percent', 'duration', 'rating', 'date', 'datetime', 'checkbox', 'email', 'url', 'phone',
];

/** Por qué NO se puede convertir (`null` = se puede). Lo dice el servidor al rechazar. */
export function fieldConversionError(from: FieldType, to: FieldType): string | null {
    // Fórmulas (A1): un CALCULADO se puede pasar a fórmula (la interfaz arma la
    // fórmula equivalente; los dos se calculan al leer, no hay datos que
    // mover). Una fórmula pasa a un tipo con datos guardando lo calculado.
    // Cualquier otro tipo NO se vuelve fórmula: se perderían sus datos.
    if (to === 'formula') {
        return from === 'computed'
            ? null
            : 'Un campo con datos no se puede convertir en fórmula (se perderían los valores guardados): crea un campo «Fórmula» nuevo. Sólo un campo «Calculado» se convierte en fórmula.';
    }
    if (from === 'formula') {
        return FORMULA_TARGETS.includes(to)
            ? null
            : 'Una fórmula se puede convertir en texto, número, moneda, porcentaje, duración, calificación, fecha, fecha y hora, casilla, email, enlace o teléfono (conserva el valor calculado).';
    }
    if (NON_CONVERTIBLE.includes(from) || NON_CONVERTIBLE.includes(to)) {
        return `No se puede convertir entre '${from}' y '${to}' — los tipos relación, archivo, calculado, lookup, rollup, con IA, botón, aprobación y las columnas de sistema no admiten conversión.`;
    }
    // v0.1.300 — a «ID automático» no se convierte: numerar los registros pisaría
    // los valores que el campo ya tiene. Se crea un campo nuevo y numera solo.
    if (to === 'autonumber') {
        return 'Un campo no se puede convertir en «ID automático»: crea un campo «ID automático» nuevo y numerará solo los registros que ya existen.';
    }
    // Desde el ID automático, sólo a texto: el número se conserva tal cual
    // (y a partir de ahí se puede editar a mano).
    if (from === 'autonumber' && to !== 'text' && to !== 'long_text') {
        return 'Un «ID automático» sólo se puede convertir en texto (conserva los números ya dados).';
    }
    return null;
}

/**
 * Qué se conserva al convertir: `all` todo · `some` lo que encaje en el tipo
 * nuevo · `none` nada (sólo sirve si el campo todavía está vacío).
 */
export type FieldConversionFit = 'all' | 'some' | 'none';

const TEXT: readonly FieldType[] = ['text', 'long_text'];
const OPTIONS: readonly FieldType[] = ['select', 'multi_select'];
const PLAIN_NUMBER: readonly FieldType[] = ['number', 'currency'];
const NUMERIC: readonly FieldType[] = [...PLAIN_NUMBER, 'percent', 'rating', 'duration'];

/** Pares que no salen de un texto ni de un número y aun así se entienden. */
const OTHER_FITS: Partial<Record<FieldType, Partial<Record<FieldType, FieldConversionFit>>>> = {
    date: { datetime: 'all' },
    datetime: { date: 'some' },
    email: { url: 'all', user: 'some' },
    url: { email: 'some' },
    phone: { number: 'some', currency: 'some' },
};

/** `null` = esa conversión no se admite (ver `fieldConversionError`). */
export function fieldConversionFit(from: FieldType, to: FieldType): FieldConversionFit | null {
    if (from === to) return 'all';
    if (fieldConversionError(from, to) !== null) return null;
    if (from === 'computed') return 'all';
    // A texto se escribe lo que la persona leía: siempre entra.
    if (TEXT.includes(to)) return 'all';
    if (from === 'formula') return 'some';
    if (OPTIONS.includes(to)) return from === 'select' ? 'all' : 'some';
    if (TEXT.includes(from) || OPTIONS.includes(from)) return 'some';
    if (NUMERIC.includes(from)) {
        if (PLAIN_NUMBER.includes(to)) return 'all';
        if (NUMERIC.includes(to) || to === 'checkbox') return 'some';
        if (to === 'phone' && from === 'number') return 'some';
    }
    return OTHER_FITS[from]?.[to] ?? 'none';
}

/** Los tipos a los que se puede convertir un campo, en el orden del catálogo. */
export function fieldConversionTargets(from: FieldType): Array<{ type: FieldType; fit: FieldConversionFit }> {
    const out: Array<{ type: FieldType; fit: FieldConversionFit }> = [];
    for (const type of FIELD_TYPES) {
        if (type === from) continue;
        const fit = fieldConversionFit(from, type);
        if (fit !== null) out.push({ type, fit });
    }
    return out;
}

/** Lo que se le pregunta al servidor antes de convertir. */
export const fieldConvertPreviewRequestSchema = z.object({
    type: fieldTypeSchema,
    /** La configuración con la que se va a convertir (opciones, país, estrellas…). */
    config: z.record(z.string(), z.unknown()).optional(),
});
export type FieldConvertPreviewRequest = z.infer<typeof fieldConvertPreviewRequestSchema>;

/**
 * Qué pasaría con los valores guardados, contado con el MISMO convertidor que
 * usa el cambio de tipo. `total` = los registros con un valor en el campo.
 */
export const fieldConvertPreviewSchema = z.object({
    total: z.number().int().nonnegative(),
    kept: z.number().int().nonnegative(),
    emptied: z.number().int().nonnegative(),
    /** Hasta 3 valores distintos de los que quedarían vacíos, como se leen hoy. */
    emptied_examples: z.array(z.string()),
    /** De los que se conservan, cuántos pierden una parte (la hora, los decimales, las demás opciones). */
    reduced: z.number().int().nonnegative(),
    reduced_examples: z.array(z.string()),
    /** `true` = la lista es enorme y sólo se revisó una parte (`total` cuenta esa parte). */
    partial: z.boolean(),
});
export type FieldConvertPreview = z.infer<typeof fieldConvertPreviewSchema>;
