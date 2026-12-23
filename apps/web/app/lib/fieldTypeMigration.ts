import { FIELD_TYPES, fieldConversionFit, fieldConversionTargets, type FieldConversionFit, type FieldType } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';

/**
 * A qué tipos se puede convertir un campo y qué se conserva.
 *
 * v0.1.525 — la tabla vive en `packages/shared` (`field-types/conversion.ts`) y
 * es la MISMA que aplica el servidor. Aquí había una copia del plugin: un texto
 * sólo ofrecía cuatro destinos y el servidor aceptaba quince.
 */

function asFieldType(type: string): FieldType | null {
    return (FIELD_TYPES as readonly string[]).includes(type) ? (type as FieldType) : null;
}

export function isTransitionAllowed(from: string, to: string): boolean {
    return from === to || conversionFit(from, to) !== null;
}

/** Qué se conserva al pasar de un tipo a otro; `null` = no se puede. */
export function conversionFit(from: string, to: string): FieldConversionFit | null {
    const [a, b] = [asFieldType(from), asFieldType(to)];
    return a === null || b === null ? null : fieldConversionFit(a, b);
}

export function allowedTargetsFor(from: string): Array<{ type: string; fit: FieldConversionFit }> {
    const type = asFieldType(from);
    return type === null ? [] : fieldConversionTargets(type);
}

/**
 * Fórmulas (A1) — qué pasa al convertir hacia o desde una fórmula (se muestra
 * en el editor del campo al elegir el tipo nuevo).
 */
export function formulaConversionNote(from: string, to: string): string | null {
    if (from === 'computed' && to === 'formula') {
        return __('Se armó la fórmula equivalente: revísala antes de guardar. En una fórmula un campo vacío cuenta como 0 en una cuenta y dividir por cero da error.');
    }
    if (from === 'formula' && to !== 'formula') {
        return __('La columna se queda con el valor que calcula la fórmula hoy en cada registro y deja de calcularse sola. Después se edita a mano.');
    }
    return null;
}
