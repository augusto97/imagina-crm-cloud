import { useCallback } from 'react';
import { withDependentComputed } from '@imagina-base/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { useInRecordScreen } from '@/admin/records/listAccess';
import { useCachedList } from '@/hooks/useLists';
import { api, rememberFieldKey } from '@/lib/api';
import { CAP, useCanAny } from '@/lib/permissions';
import { canonicalListId, invalidateForList, joinInflight, recordsKeys } from '@/hooks/useRecords';
import { isDerivedFieldType } from '@/lib/fieldTypeCatalog';
import type { CreateFieldInput, FieldEntity, UpdateFieldInput } from '@/types/field';
import { __ } from '@/lib/i18n';

export const fieldsKeys = {
    all: ['fields'] as const,
    // El identificador va en el índice 1 (igual que recordsKeys). Antes había
    // un segmento 'list' extra que corría el id al índice 2, y `invalidateForList`
    // —que matchea el índice 1— NUNCA invalidaba los fields → la lista de campos
    // no se refrescaba tras crear/editar/borrar/reordenar.
    forList: (listId: string | number) => [...fieldsKeys.all, String(listId)] as const,
};

/**
 * v0.1.525 — Los campos sin los que quien mira no ve en esta lista, ni los
 * calculados que salen de ellos (la misma regla del servidor).
 */
export function visibleFieldsOf(fields: FieldEntity[], hiddenSlugs: readonly string[] | undefined): FieldEntity[] {
    if (!hiddenSlugs || hiddenSlugs.length === 0) return fields;
    const slugs = new Set(hiddenSlugs);
    const hidden = withDependentComputed(fields, new Set(fields.filter((f) => slugs.has(f.slug)).map((f) => f.id)));
    return hidden.size === 0 ? fields : fields.filter((f) => !hidden.has(f.id));
}

/**
 * Lo que `useFields` tiene que esconder. ÚNICO lugar: la tabla, la ficha, el
 * alta, los filtros, las tarjetas, exportar y la edición masiva leen de aquí.
 * Antes un campo oculto se dibujaba vacío y editable («Agregar…») y al guardar
 * daba error. Quien arma la lista (campos, automatizaciones, formularios…) los
 * sigue viendo en esas pantallas de ajustes, no en las de registros.
 */
function useHiddenSlugs(listId: string | number | undefined): readonly string[] | undefined {
    const configures = useCanAny(
        CAP.MANAGE_LISTS,
        CAP.MANAGE_FIELDS,
        CAP.MANAGE_AUTOMATIONS,
        CAP.MANAGE_FORMS,
        CAP.MANAGE_DOCUMENTS,
        CAP.MANAGE_AI_AGENTS,
    );
    const inRecords = useInRecordScreen();
    const hidden = useCachedList(listId)?.my_access?.hidden_field_slugs;
    return hidden !== undefined && hidden.length > 0 && (inRecords || !configures) ? hidden : undefined;
}

export function useFields(listId: string | number | undefined) {
    const qc = useQueryClient();
    const hiddenKey = useHiddenSlugs(listId)?.join(',') ?? '';
    const visible = useCallback((all: FieldEntity[]) => visibleFieldsOf(all, hiddenKey.split(',')), [hiddenKey]);
    // Regla de oro nº 7: key por el ID si el índice de listas ya lo sabe (una
    // sola query por lista, la abran por slug o por id).
    const key = listId === undefined || listId === '' ? '' : canonicalListId(qc, listId);
    return useQuery({
        queryKey: fieldsKeys.forList(key),
        // v0.1.286 — si la key pasó de slug a id con el pedido del slug aún en
        // vuelo (arranque en frío), se reusa ese pedido: antes salían dos.
        queryFn: () =>
            joinInflight(qc, fieldsKeys.forList(key), fieldsKeys.forList(String(listId)), async () => {
                const res = await api.get<FieldEntity[]>(`/lists/${listId}/fields`);
                // v0.1.286 — mismos campos bajo el otro identificador (id↔slug):
                // la página los pide por slug y sus hijos por id → dos requests.
                seedFieldsForList(qc, listId, res.data);
                return res.data;
            }),
        enabled: listId !== undefined && listId !== '',
        // Schema changes son raros dentro de una sesión; evitamos
        // refetch en cada mount de RecordsPage/ListBuilder. (Fase 16.D)
        staleTime: 60_000,
        select: hiddenKey === '' ? undefined : visible,
    });
}

/**
 * Deja los campos de una lista también bajo su ID cuando se pidieron por otro
 * identificador. El id sale del índice de listas o, si no cargó, del
 * `list_id` de los campos.
 */
export function seedFieldsForList(qc: QueryClient, listKey: string | number | undefined, data: FieldEntity[]): void {
    if (listKey === undefined || listKey === '') return;
    // v0.1.436 — regla de oro nº 7: sólo bajo el ID. Antes se sembraba también
    // bajo el slug y la misma lista quedaba dos veces en la caché (las pruebas
    // de pantallas lo detectan: `lib/queryKeyAudit.ts`).
    const keys = new Set<string>();
    const canon = canonicalListId(qc, listKey);
    if (/^\d+$/.test(canon)) keys.add(canon);
    const first = data[0];
    if (first && typeof first.list_id === 'number') keys.add(String(first.list_id));
    keys.delete(String(listKey));
    for (const k of keys) qc.setQueryData(fieldsKeys.forList(k), data);
}

export interface FieldDistinctValue {
    value: string;
    count: number;
}

/**
 * Trae los valores distintos existentes para un campo, ordenados por
 * frecuencia desc. Para autocomplete en value pickers de filtros y
 * conditions de automatizaciones.
 *
 * Cache 30s — los valores cambian con cada record creado/editado pero
 * no necesitamos refrescar en cada keystroke.
 */
export function useFieldDistinctValues(
    listId: string | number | undefined,
    fieldId: string | number | undefined,
    search: string,
    enabled: boolean,
) {
    return useQuery({
        queryKey: [
            'field-distinct-values',
            String(listId ?? ''),
            String(fieldId ?? ''),
            search,
        ] as const,
        queryFn: async (): Promise<FieldDistinctValue[]> => {
            const params = new URLSearchParams();
            if (search !== '') params.set('search', search);
            params.set('limit', '50');
            const qs  = params.toString();
            const url = `/lists/${listId}/fields/${fieldId}/values?${qs}`;
            const res = await api.get<FieldDistinctValue[]>(url);
            return res.data;
        },
        enabled:
            enabled
            && listId !== undefined && listId !== ''
            && fieldId !== undefined && fieldId !== '',
        staleTime: 30_000,
    });
}

export function useCreateField(listId: string | number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: CreateFieldInput) => {
            const res = await api.post<FieldEntity>(`/lists/${listId}/fields`, input);
            return res.data;
        },
        onSuccess: (created) => {
            // v0.1.300 — el mapa f{id}↔slug se entera YA del campo nuevo (si los
            // registros vuelven antes que los campos, no quedan sin traducir).
            rememberFieldKey(created, listId);
            // 0.57.41 — scope a id+slug de la lista actual.
            invalidateForList(qc, fieldsKeys.all, listId);
            // v0.1.170 — un campo derivado (computed/lookup/rollup) cambia lo
            // que devuelve el listado: la columna nueva salía en "—" hasta
            // recargar porque los records seguían en cache.
            if (isDerivedFieldType(created.type)) invalidateForList(qc, recordsKeys.all, listId);
        },
    });
}

export function useUpdateField(listId: string | number) {
    const qc = useQueryClient();
    return useMutation({
        meta: { errorNotice: __('No se pudo guardar el campo') },
        mutationFn: async ({ id, input }: { id: number | string; input: UpdateFieldInput }) => {
            const res = await api.patch<FieldEntity>(`/lists/${listId}/fields/${id}`, input);
            return res.data;
        },
        onSuccess: () => {
            // 0.57.41 — scope a id+slug de la lista actual.
            invalidateForList(qc, fieldsKeys.all, listId);
            // Cambiar el nombre interno de un campo reescribe los «campos
            // ocultos» del ACL de la lista en el servidor: se vuelven a pedir.
            void qc.invalidateQueries({ queryKey: ['permissions'] });
        },
    });
}

export function useDeleteField(listId: string | number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async ({ id, purge }: { id: number | string; purge?: boolean }) => {
            await api.delete(`/lists/${listId}/fields/${id}`, {
                query: { purge: purge ?? false },
            });
        },
        onSuccess: () => {
            // 0.57.41 — scope a id+slug de la lista actual.
            invalidateForList(qc, fieldsKeys.all, listId);
        },
    });
}

export function useReorderFields(listId: string | number) {
    const qc = useQueryClient();
    return useMutation({
        // El backend NestJS espera PATCH con `{ field_ids: [...] }` (lista
        // ordenada de ids). Se acepta el array ordenado o el shape legado
        // `[{id, position}]` (se ordena por position y se extraen los ids).
        meta: { errorNotice: __('No se pudo guardar el orden de los campos') },
        mutationFn: async (order: number[] | Array<{ id: number; position: number }>) => {
            const fieldIds =
                typeof order[0] === 'number'
                    ? (order as number[])
                    : [...(order as Array<{ id: number; position: number }>)]
                          .sort((a, b) => a.position - b.position)
                          .map((o) => o.id);
            await api.patch(`/lists/${listId}/fields/reorder`, { field_ids: fieldIds });
        },
        onSuccess: () => {
            // 0.57.41 — scope a id+slug de la lista actual.
            invalidateForList(qc, fieldsKeys.all, listId);
        },
    });
}

/**
 * Agrega una opción inline a un campo select/multi_select. Usado por
 * el `<OptionPicker>` cuando el usuario escribe un valor que no
 * existe y clickea "+ Crear".
 *
 * El backend valida que el field sea select/multi_select y que el
 * `value` no esté duplicado. Si todo OK, devuelve el field actualizado
 * y se invalida el cache para refetch.
 */
export function useAppendFieldOption(listId: string | number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: {
            fieldId: number;
            value: string;
            label?: string;
            color?: string;
        }) => {
            const { fieldId, ...body } = input;
            const res = await api.post<FieldEntity>(
                `/lists/${listId}/fields/${fieldId}/options`,
                body,
            );
            return res.data;
        },
        onSuccess: () => {
            // 0.57.41 — scope a id+slug de la lista actual.
            invalidateForList(qc, fieldsKeys.all, listId);
        },
    });
}
