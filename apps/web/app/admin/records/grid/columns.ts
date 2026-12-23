import { pickStatusField } from '@imagina-base/shared';

import { isImageUrlField } from '@/lib/imageProxy';
import { __ } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';

import type { GridColumnRef } from './gridPlan';

/** Una columna de la tabla (plana o agrupada). El `id` es el slug del campo. */
export interface GridColumn extends GridColumnRef {
    label: string;
    isPrimary: boolean;
    /** ¿El servidor sabe ordenar por ella? */
    sortable: boolean;
}

/** Tipos que el backend no ordena (ver `NON_SORTABLE` en records.service). */
const UNSORTABLE: readonly string[] = ['relation', 'file', 'button'];

export function isSortableField(field: FieldEntity): boolean {
    // Fórmulas (A1): sólo las que el servidor compila a SQL.
    if (field.type === 'formula') return field.formula?.sql === true;
    return !UNSORTABLE.includes(field.type);
}

/**
 * Las columnas de la lista, sin ordenar ni filtrar: los campos por posición y al
 * final el ID y la fecha de actualización (v0.1.252: lo que se escanea es el
 * nombre; el número es referencia). `statusSince`: «En el estado» al lado del
 * campo de estado (v0.1.511), sólo si se pidió.
 */
export function buildGridColumns(fields: readonly FieldEntity[], opts: { statusSince?: boolean } = {}): GridColumn[] {
    const own = (id: string, label: string): GridColumn => ({ id, label, field: null, isPrimary: false, sortable: false });
    const out = [...fields]
        .sort((a, b) => a.position - b.position)
        .map<GridColumn>((field) => ({
            id: field.slug,
            label: field.label,
            field,
            isPrimary: field.is_primary,
            sortable: isSortableField(field),
        }));
    const status = opts.statusSince ? pickStatusField(fields) : null;
    if (status) out.splice(out.findIndex((c) => c.id === status.slug) + 1, 0, own('status_since', __('En el estado')));
    return [...out, own('id', __('ID')), own('updated_at', __('Actualizado'))];
}

/**
 * Aplica el orden guardado en la vista. Lo que el orden no nombra queda al final
 * como estaba (un campo creado después no rompe el orden elegido); «En el
 * estado», al lado del estado.
 */
export function orderGridColumns(columns: readonly GridColumn[], order: readonly string[]): GridColumn[] {
    if (order.length === 0) return [...columns];
    const byId = new Map(columns.map((c) => [c.id, c]));
    const out: GridColumn[] = [];
    for (const id of new Set(order)) {
        const c = byId.get(id);
        if (c) out.push(c);
    }
    const seen = new Set(out.map((c) => c.id));
    for (const [i, c] of columns.entries()) {
        if (seen.has(c.id)) continue;
        const at = c.id === 'status_since' ? out.findIndex((x) => x.id === columns[i - 1]?.id) : -1;
        if (at >= 0) out.splice(at + 1, 0, c);
        else out.push(c);
    }
    return out;
}

/** El orden nuevo al soltar `dragged` antes (o después) de `target`; `null` = no cambia. */
export function moveColumn(order: readonly string[], dragged: string, target: string, after = false): string[] | null {
    if (dragged === target || !order.includes(dragged)) return null;
    const next = order.filter((id) => id !== dragged);
    const to = next.indexOf(target);
    if (to < 0) return null;
    next.splice(after ? to + 1 : to, 0, dragged);
    return next.every((id, i) => id === order[i]) ? null : next;
}

/** Ancho inicial según el tipo (hasta que se ajusta a mano). */
export function defaultColumnWidth(c: Pick<GridColumn, 'id' | 'field'>): number {
    if (c.id === 'id') return 70;
    if (c.id === 'updated_at') return 170;
    if (c.id === 'status_since') return 120;
    // v0.1.210 — un enlace que se ve como miniatura no necesita ancho de URL.
    if (c.field?.type === 'url' && isImageUrlField(c.field.config)) return 90;
    switch (c.field?.type) {
        case 'checkbox':
            return 90;
        case 'number':
        case 'currency':
            return 120;
        case 'date':
            return 130;
        case 'datetime':
        case 'button':
            return 170;
        case 'select':
            return 140;
        case 'multi_select':
            return 200;
        case 'email':
        case 'url':
            return 220;
        case 'long_text':
            return 280;
        default:
            return 180;
    }
}

const LIMITS: Record<string, readonly [number, number]> = { id: [60, 120], updated_at: [130, 260], status_since: [90, 200] };

export function clampColumnWidth(id: string, width: number): number {
    const [min, max] = LIMITS[id] ?? [80, 800];
    return Math.min(max, Math.max(min, Math.round(width)));
}

export function columnWidth(c: Pick<GridColumn, 'id' | 'field'>, sizing: Readonly<Record<string, number>>): number {
    return clampColumnWidth(c.id, sizing[c.id] ?? defaultColumnWidth(c));
}
