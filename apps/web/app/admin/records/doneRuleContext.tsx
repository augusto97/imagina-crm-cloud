import { createContext, useContext, useMemo } from 'react';
import { doneRuleFor, isDoneValue, type DoneRule } from '@imagina-base/shared';

import type { FieldEntity } from '@/types/field';

/**
 * v0.1.502 (A17) — La regla de «terminado» de la lista (el estado y sus
 * opciones de los grupos hecho y cerrado), una vez por pantalla: la tabla,
 * el kanban y las tarjetas la leen para no pintar como vencida la fecha de
 * un registro que ya está terminado.
 */
const DoneRuleContext = createContext<DoneRule | null>(null);

export function DoneRuleProvider({ fields, children }: { fields: readonly FieldEntity[] | undefined; children: React.ReactNode }): JSX.Element {
    const rule = useMemo(() => (fields ? doneRuleFor(fields) : null), [fields]);
    return <DoneRuleContext.Provider value={rule}>{children}</DoneRuleContext.Provider>;
}

/** ¿El registro ya está terminado (hecho o cerrado)? Sin regla en la lista, no. */
export function useRecordFinished(record: { fields: Record<string, unknown> } | null | undefined): boolean {
    const rule = useContext(DoneRuleContext);
    return Boolean(rule && record && isDoneValue(rule, record.fields[rule.slug]));
}

/**
 * v0.1.502 (A17) — La ficha abierta dice si SU registro está terminado: la
 * cuenta regresiva de la ficha diseñada no muestra «Vencido hace…» en algo
 * hecho o cerrado.
 */
export const RecordFinishedContext = createContext(false);

export function useFinishedHere(): boolean {
    return useContext(RecordFinishedContext);
}
