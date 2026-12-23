import { Trash2 } from 'lucide-react';

import { Select } from '@/components/ui/select';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { FilterCondition, FilterOperator } from '@/types/record';

import { blankFilterValue, isConditionComplete } from './activeFilters';
import { FilterValueInput } from './FilterValueInput';
import { valueForOperator } from './filterValue';
import { isNullaryOperator, operatorsForType } from './operators';

interface FilterRowProps {
    listId: number | undefined;
    fields: FieldEntity[];
    condition: FilterCondition;
    onChange: (next: FilterCondition) => void;
    onRemove: () => void;
    /** v0.1.287 — texto del botón de quitar (la fila también se usa en las reglas de color). */
    removeLabel?: string;
    /** v0.1.525 — la condición no se aplica hasta tener valor: la fila lo dice. */
    skipsIncomplete?: boolean;
}

/**
 * Una fila de condición en el panel de filtros (Field → Op → Value
 * → 🗑). Estilo ClickUp: todo inline, sin popover. Cuando el usuario
 * cambia el campo, reseteamos `value` (porque el tipo del valor cambia)
 * y, si el operador actual no aplica al nuevo tipo, también el
 * operador.
 */
export function FilterRow({
    listId,
    fields,
    condition,
    onChange,
    onRemove,
    removeLabel,
    skipsIncomplete = false,
}: FilterRowProps): JSX.Element {
    // v0.1.200 — un lookup ya se filtra (el motor le da expresión SQL), salvo
    // el que apunta a un `computed`: ése no tiene operadores y por eso se cae
    // solo de la lista.
    // v0.1.286 — también relaciones (tiene / no tiene / vinculado a) y
    // calculados numéricos: el backend los filtraba y la interfaz no los ofrecía.
    const filterableFields = fields.filter((f) => operatorsForType(f.type, f).length > 0);
    // Fórmulas (A1): las que no compilan a SQL se listan deshabilitadas con
    // el motivo, así nadie se pregunta por qué no aparecen.
    const sqlLessFormulas = fields.filter((f) => f.type === 'formula' && f.formula && !f.formula.sql);
    const selected = fields.find((f) => f.id === condition.field_id) ?? null;
    const operators = selected ? operatorsForType(selected.type, selected) : [];

    const setField = (fieldId: number): void => {
        const next = fields.find((f) => f.id === fieldId);
        if (!next) return;
        const ops = operatorsForType(next.type, next);
        const validOp = ops.some((o) => o.op === condition.op) ? condition.op : (ops[0]?.op ?? 'eq');
        onChange({
            type: 'condition',
            field_id: fieldId,
            op: validOp,
            value: blankFilterValue(next),
        });
    };

    const setOp = (op: FilterOperator): void => {
        // v0.1.191 — el valor cambia de forma con el operador (escalar ↔
        // lista, fecha ↔ preset) conservando lo elegido cuando se puede.
        onChange({
            ...condition,
            op,
            value: valueForOperator(op, condition.value),
        });
    };

    const setValue = (value: unknown): void => {
        onChange({ ...condition, value });
    };

    const isNullary = isNullaryOperator(condition.op);

    return (
        <div
            className={cn(
                'imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-card/50 imcrm-px-2 imcrm-py-2',
            )}
        >
            <Select
                value={condition.field_id || ''}
                onChange={(e) => setField(Number(e.target.value))}
                aria-label={__('Campo')}
                data-filter-field=""
                className="imcrm-h-8 imcrm-min-w-[140px] imcrm-flex-1"
            >
                <option value="" disabled>
                    {__('Campo')}
                </option>
                {filterableFields.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.label}
                    </option>
                ))}
                {sqlLessFormulas.map((f) => (
                    <option key={f.id} value={f.id} disabled title={f.formula?.sql_reason ?? undefined}>
                        {sprintf(__('%s (no se puede filtrar)'), f.label)}
                    </option>
                ))}
            </Select>

            {selected && (
                <Select
                    value={condition.op}
                    onChange={(e) => setOp(e.target.value as FilterOperator)}
                    aria-label={__('Condición')}
                    className="imcrm-h-8 imcrm-min-w-[110px] sm:imcrm-w-auto sm:imcrm-max-w-full"
                >
                    {operators.map((o) => (
                        <option key={o.op} value={o.op}>
                            {o.label}
                        </option>
                    ))}
                </Select>
            )}

            {selected && !isNullary && (
                <div className="imcrm-min-w-[180px] imcrm-flex-1">
                    <FilterValueInput
                        listId={listId}
                        field={selected}
                        op={condition.op}
                        value={condition.value}
                        onChange={setValue}
                    />
                </div>
            )}

            <button
                type="button"
                onClick={onRemove}
                className="imcrm-rounded imcrm-p-1.5 imcrm-text-muted-foreground hover:imcrm-bg-destructive/10 hover:imcrm-text-destructive"
                aria-label={removeLabel ?? __('Quitar filtro')}
            >
                <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
            </button>

            {skipsIncomplete && selected && !isConditionComplete(condition) && (
                <p className="imcrm-w-full imcrm-text-[11px] imcrm-text-muted-foreground" data-testid="imcrm-filter-incomplete">
                    {__('Falta el valor: este filtro todavía no se aplica.')}
                </p>
            )}
        </div>
    );
}
