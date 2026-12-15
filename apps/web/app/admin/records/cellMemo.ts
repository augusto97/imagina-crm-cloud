import type { FieldEntity } from '@/types/field';

/**
 * ¿El campo es el MISMO para dibujar una celda? Misma referencia (lo normal:
 * los campos salen de una sola query y TanStack conserva la identidad de lo
 * que no cambió) o, si el objeto se rearmó, las mismas propiedades una por
 * una. Comparar sólo el `id` dejaba las celdas montadas con la configuración
 * VIEJA —decimales, etiqueta y color de una opción, validaciones, moneda—
 * hasta que cambiaba su valor o se recargaba la tabla.
 */
export function sameCellField(a: FieldEntity, b: FieldEntity): boolean {
    if (a === b) return true;
    if (a.id !== b.id) return false;
    const ka = Object.keys(a) as Array<keyof FieldEntity>;
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) if (a[k] !== b[k]) return false;
    return true;
}

interface CellMemoProps {
    field: FieldEntity;
    recordId: number;
    listId: number;
    value: unknown;
    canEdit?: boolean;
    lockedReason?: string | null;
    record?: unknown;
    dimReason?: string | null;
}

/** Comparador del `memo` de `EditableCell`. */
export function editableCellPropsEqual(prev: CellMemoProps, next: CellMemoProps): boolean {
    return (
        prev.recordId === next.recordId
        && prev.listId === next.listId
        && sameCellField(prev.field, next.field)
        && prev.value === next.value
        && prev.canEdit === next.canEdit
        && prev.lockedReason === next.lockedReason
        && (prev.dimReason ?? null) === (next.dimReason ?? null)
        // Campo «Botón»: no tiene valor propio; su «deshabilitado si…» mira la
        // FILA — sin esto quedaba con el estado viejo.
        && (next.field.type !== 'button' || prev.record === next.record)
        // v0.1.502 (A17) — una fecha mira el ESTADO de la fila (terminado no va
        // en rojo): cambiar el estado en otra columna la vuelve a pintar.
        && (!isDateType(next.field.type) || prev.record === next.record)
    );
}

function isDateType(type: string): boolean {
    return type === 'date' || type === 'datetime';
}
