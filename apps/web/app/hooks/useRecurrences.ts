import { createContext, createElement, useContext, useMemo, type ReactNode } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { useIsGuest } from '@/lib/guest';
import type { Recurrence, RecurrenceUpsertInput } from '@/types/recurrence';

const keys = {
    forRecord: (listId: number, recordId: number) =>
        ['recurrences', listId, recordId] as const,
    batch: (listId: number, ids: number[]) =>
        ['recurrences', listId, 'batch', ids.slice().sort((a, b) => a - b).join(',')] as const,
    /**
     * Prefijo por lista — invalida forRecord Y todas las batch de la
     * lista. Las mutaciones DEBEN usar este: la tabla lee del batch
     * (RecurrencesBatchProvider); invalidar solo forRecord dejaba el
     * icono de recurrencia (y el estado del panel) congelado hasta
     * recargar la página.
     */
    forList: (listId: number) => ['recurrences', listId] as const,
};

export function useRecurrences(listId: number | undefined, recordId: number | undefined) {
    const isGuest = useIsGuest();
    return useQuery({
        queryKey: keys.forRecord(listId ?? 0, recordId ?? 0),
        queryFn: async () => {
            const res = await api.get<Recurrence[]>(
                `/lists/${listId}/records/${recordId}/recurrences`,
            );
            return res.data;
        },
        enabled: listId !== undefined && listId > 0 && recordId !== undefined && recordId > 0 && !isGuest,
    });
}

interface RecurrencesBatch {
    data: Record<string, Recurrence[]>;
    isLoading: boolean;
}

/** Cuántos registros acepta el servidor por pedido (`MAX_BATCH_IDS`). */
const BATCH_IDS = 500;

/**
 * Trae las recurrencias de N records en una sola query (`/lists/X/
 * recurrences?ids=1,2,3,...`). Reemplaza el N+1 que existía cuando
 * cada celda de fecha pegaba al endpoint individual. La respuesta es
 * `{record_id: Recurrence[]}` y los consumers la indexan por id para
 * decidir si pintar el icono de recurrencia. Con más de 500 registros (muchos
 * grupos abiertos) va en lotes: el servidor ignora los que pasan del tope.
 */
export function useRecurrencesBatch(
    listId: number | undefined,
    recordIds: readonly number[],
): RecurrencesBatch {
    // C3 — las recurrencias no se le muestran a un invitado (403 en el servidor).
    const isGuest = useIsGuest();
    const enabled = listId !== undefined && listId > 0 && !isGuest;
    const lots: number[][] = [];
    for (let i = 0; enabled && i < recordIds.length; i += BATCH_IDS) lots.push(recordIds.slice(i, i + BATCH_IDS));
    return useQueries({
        queries: lots.map((ids) => ({
            queryKey: keys.batch(listId ?? 0, ids),
            queryFn: async () => (await api.get<Record<string, Recurrence[]>>(`/lists/${listId}/recurrences?ids=${ids.join(',')}`)).data,
        })),
        combine: mergeLots,
    });
}

function mergeLots(lots: ReadonlyArray<Partial<RecurrencesBatch>>): RecurrencesBatch {
    return {
        data: lots.length === 1 ? lots[0]!.data ?? NO_RECURRENCES : Object.assign({}, ...lots.map((l) => l.data ?? {})) as Record<string, Recurrence[]>,
        isLoading: lots.some((l) => l.isLoading === true),
    };
}

const NO_RECURRENCES: Record<string, Recurrence[]> = {};

export function useUpsertRecurrence(listId: number, recordId: number) {
    const qc = useQueryClient();
    return useMutation<Recurrence, Error, RecurrenceUpsertInput>({
        mutationFn: async (input) => {
            const res = await api.post<Recurrence>(
                `/lists/${listId}/records/${recordId}/recurrences`,
                input,
            );
            return res.data;
        },
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: keys.forList(listId) });
        },
    });
}

/**
 * Context que expone un map `record_id → Recurrence[]` precargado
 * con UNA sola query batch. El proveedor (TableView/GroupedTableView)
 * sabe qué records están visibles; los consumers
 * (`useRecurrencesForRecord`) leen del map sin disparar queries
 * propias. Sin esto, cada celda de fecha hacía un fetch individual
 * (N+1 problem).
 */
interface RecurrencesBatchContextValue {
    /** Map record_id (string) → recurrencias. Vacío si no hay batch activo. */
    byRecord: Record<string, Recurrence[]>;
    /** Los registros que este lote (o uno de más arriba) ya pidió. */
    ids: ReadonlySet<number>;
    /** True si la query del provider está cargando. */
    isLoading: boolean;
}

const RecurrencesBatchContext = createContext<RecurrencesBatchContextValue | null>(null);

interface RecurrencesBatchProviderProps {
    listId: number | undefined;
    recordIds: readonly number[];
    children: ReactNode;
}

/**
 * Wrap a una sección de UI que muestra varios records con cells de
 * fecha. Hace UN solo fetch al batch endpoint; las celdas leen vía
 * `useRecurrencesForRecord` sin queries individuales. Dentro de otro (un grupo
 * de la vista agrupada) pide sólo los registros que aquel no trajo.
 */
export function RecurrencesBatchProvider({
    listId,
    recordIds,
    children,
}: RecurrencesBatchProviderProps): JSX.Element {
    const outer = useContext(RecurrencesBatchContext);
    const missing = useMemo(() => recordIds.filter((id) => !outer?.ids.has(id)), [recordIds, outer?.ids]);
    const { data: byRecord, isLoading } = useRecurrencesBatch(listId, missing);
    const ids = useMemo(() => (missing.length === 0 && outer ? outer.ids : new Set([...(outer?.ids ?? []), ...missing])), [outer, missing]);
    const value = useMemo<RecurrencesBatchContextValue>(
        () => (missing.length === 0 && outer ? outer : {
            byRecord: outer ? { ...outer.byRecord, ...byRecord } : byRecord,
            ids,
            isLoading: isLoading || (outer?.isLoading ?? false),
        }),
        [missing, outer, byRecord, ids, isLoading],
    );
    return createElement(RecurrencesBatchContext.Provider, { value }, children);
}

/**
 * Lee las recurrencias de un record. Si está dentro de un
 * `RecurrencesBatchProvider`, lee del context (cero queries).
 * Si no, fallback al fetch individual (`useRecurrences`).
 *
 * Devuelve `{data, isLoading}` con el shape mínimo que
 * `EditableCell` usa.
 */
export function useRecurrencesForRecord(
    listId: number | undefined,
    recordId: number | undefined,
): { data: Recurrence[] | undefined; isLoading: boolean } {
    const ctx = useContext(RecurrencesBatchContext);
    // Hooks rules: ambos hooks (context + useRecurrences) deben
    // llamarse siempre, no condicionalmente. El individual queda
    // disabled si hay context (recordId pasa undefined).
    const individual = useRecurrences(
        ctx === null ? listId : undefined,
        ctx === null ? recordId : undefined,
    );
    if (ctx !== null) {
        return {
            data: recordId !== undefined ? ctx.byRecord[String(recordId)] : undefined,
            isLoading: ctx.isLoading,
        };
    }
    return { data: individual.data, isLoading: individual.isLoading };
}

export function useDeleteRecurrence(listId: number, recordId: number) {
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: async (id) => {
            await api.delete(
                `/lists/${listId}/records/${recordId}/recurrences/${id}`,
            );
        },
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: keys.forList(listId) });
        },
    });
}
