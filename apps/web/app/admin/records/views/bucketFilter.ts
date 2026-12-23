import { parseTeamGroupKey } from '@imagina-base/shared';

import { parseMultiBucket } from '@/lib/multiBucket';
import type { FieldEntity } from '@/types/field';
import type { FilterCondition, FilterOperator, FilterTree } from '@/types/record';

/** Un grupo (o una columna o un carril del kanban): su campo y su valor (`null` = sin valor). */
export interface Bucket {
    field: Pick<FieldEntity, 'id' | 'type'>;
    value: string | null;
}

/**
 * Los filtros de la vista más «está en estos grupos»: los registros que tiene
 * adentro. Filtros unidos por «O» van en su propio grupo: sumarles la condición
 * al lado traería también los de los demás grupos.
 */
export function treeForBuckets(base: FilterTree, buckets: readonly Bucket[]): FilterTree {
    const conditions = buckets.map<FilterCondition>((b) => {
        const { op, value } = opForBucket(b.field.type, b.value);
        return { type: 'condition', field_id: b.field.id, op, value };
    });
    if (base.logic === 'and' || base.children.length < 2) return { type: 'group', logic: 'and', children: [...base.children, ...conditions] };
    return { type: 'group', logic: 'and', children: [base, ...conditions] };
}

function opForBucket(type: string, value: string | null): { op: FilterOperator; value: unknown } {
    if (value === null) return { op: 'is_null', value: true };
    if (type === 'team') {
        // C1 — el grupo es el conjunto de equipos (`[3, 7]`): igualdad de conjunto.
        const ids = parseTeamGroupKey(value);
        return ids.length > 0 ? { op: 'eq', value: ids } : { op: 'is_null', value: true };
    }
    if (type === 'multi_select') {
        // v0.1.190 — el grupo es la combinación exacta: `eq` con el array compila
        // a igualdad de conjunto en el backend.
        const set = parseMultiBucket(value);
        return set !== null ? { op: 'eq', value: set } : { op: 'contains', value };
    }
    return { op: 'eq', value };
}
