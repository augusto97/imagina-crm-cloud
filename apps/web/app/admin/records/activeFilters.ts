import { normalizeRelativeDateValue } from '@imagina-base/shared';

import { displayTypeOfField } from '@/lib/fieldTypeCatalog';
import type { FieldEntity } from '@/types/field';
import type { FilterCondition, FilterNode, FilterTree } from '@/types/record';

import { isMultiValueOperator, toValueList } from './filterValue';
import { isNullaryOperator } from './operators';

/**
 * v0.1.525 — ¿la condición ya dice algo? Un operador que pide un valor y
 * todavía no lo tiene («Nombre contiene …», «Categoría es [Elegir…]») está a
 * medio armar.
 */
export function isConditionComplete(cond: FilterCondition): boolean {
    if (isNullaryOperator(cond.op)) return true;
    if (cond.op === 'between_relative') return normalizeRelativeDateValue(cond.value) !== null;
    if (isMultiValueOperator(cond.op)) return toValueList(cond.value).length > 0;
    if (Array.isArray(cond.value)) return cond.value.length > 0;
    if (typeof cond.value === 'string') return cond.value.trim() !== '';
    return cond.value !== null && cond.value !== undefined;
}

function isCheckbox(field: FieldEntity | undefined): boolean {
    return field !== undefined && displayTypeOfField(field) === 'checkbox';
}

/** El valor con el que nace una condición: una casilla ya muestra «No marcado». */
export function blankFilterValue(field: FieldEntity | undefined): unknown {
    return isCheckbox(field) ? false : '';
}

/**
 * v0.1.525 — El árbol que de verdad se aplica: el del editor sin las
 * condiciones a medio armar. Antes, apenas se agregaba un filtro la tabla se
 * vaciaba («es» nada) o escondía los registros sin ese dato («contiene» nada).
 *
 * El editor y la vista guardada conservan el árbol completo; TODO lo que
 * consulta o actúa sobre «lo que coincide» (tabla, tableros, exportar, editar
 * en lote…) usa éste, para que siempre sea lo mismo que se está viendo.
 */
export function activeFilterTree(tree: FilterTree, fields: readonly FieldEntity[]): FilterTree {
    const prune = (node: FilterNode): FilterNode | null => {
        if (node.type === 'condition') {
            if (isConditionComplete(node)) return node;
            // Una casilla sin tocar se muestra como «No marcado»: eso es lo que filtra.
            return isCheckbox(fields.find((f) => f.id === node.field_id)) && !isMultiValueOperator(node.op) ? { ...node, value: false } : null;
        }
        const children = node.children.map(prune).filter((n): n is FilterNode => n !== null);
        return children.length === 0 ? null : { ...node, children };
    };
    return (prune(tree) as FilterTree | null) ?? { type: 'group', logic: tree.logic, children: [] };
}
