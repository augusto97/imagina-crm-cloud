import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';

import { FieldAccessContext, useReadonlyFieldIdsOf } from '@/admin/records/fieldAccess';
import { useCachedList } from '@/hooks/useLists';
import { getBootData } from '@/lib/boot';
import { __ } from '@/lib/i18n';
import { CAP, DeniedCapsContext } from '@/lib/permissions';
import type { FieldEntity } from '@/types/field';
import type { ListScope, ListSummary, MyListAccess } from '@/types/list';
import type { RecordEntity } from '@/types/record';

/**
 * v0.1.525 — Lo que quien mira puede hacer en la LISTA abierta. El rol dice qué
 * se puede en general; los permisos de cada lista (por rol, equipo o persona)
 * pueden quitarlo, y antes la pantalla no lo sabía: ofrecía «Nuevo registro»,
 * «Eliminar» o editar una celda y el servidor respondía con un error. La lista
 * trae la respuesta ya resuelta (`my_access`), con la misma regla del servidor.
 */

/** Las capacidades que esta lista le quita a quien mira (null = ninguna). */
export function deniedCapsFor(access: MyListAccess | null | undefined): ReadonlySet<string> | null {
    if (!access || access.view === undefined) return null;
    const out = new Set<string>();
    const noView = access.view === 'none';
    const noEdit = noView || access.edit === 'none';
    const noDelete = noView || access.delete === 'none';
    // Importar crea registros y el servidor pide lo mismo que el alta.
    if (access.create === false) out.add(CAP.CREATE_RECORDS).add(CAP.IMPORT_RECORDS);
    if (noEdit) out.add(CAP.EDIT_RECORDS).add(CAP.EDIT_OWN_RECORDS);
    if (noDelete) out.add(CAP.DELETE_RECORDS).add(CAP.DELETE_OWN_RECORDS);
    if (noEdit && noDelete) out.add(CAP.BULK_ACTIONS);
    if (noView) out.add(CAP.VIEW_RECORDS).add(CAP.VIEW_OWN_RECORDS).add(CAP.EXPORT_RECORDS);
    return out.size > 0 ? out : null;
}

type ReachRecord = Pick<RecordEntity, 'fields' | 'created_by'>;

/** ¿El registro cae en el alcance? Lo que no se puede saber aquí cuenta como que sí: decide el servidor. */
function inScope(
    scope: ListScope | undefined,
    access: MyListAccess,
    record: ReachRecord,
    fields: readonly FieldEntity[],
    userId: number,
): boolean {
    if (scope === undefined || scope === 'all') return true;
    if (scope === 'none') return false;
    if (typeof record.created_by !== 'number' || record.created_by === userId) return true;
    if (scope === 'own') return false;
    const { user_field_id, team_field_id, team_ids } = access.assignment ?? { user_field_id: null, team_field_id: null, team_ids: [] };
    const valueOf = (id: number | null): unknown => {
        if (id === null) return null;
        const field = fields.find((f) => f.id === id);
        // El campo de asignación no viaja (oculto o todavía sin cargar): no se adivina.
        if (!field || access.hidden_field_slugs?.includes(field.slug)) return undefined;
        return record.fields[field.slug] ?? null;
    };
    const person = valueOf(user_field_id);
    const teams = valueOf(team_field_id);
    if (person === undefined || teams === undefined) return true;
    if (person !== null && Number(person) === userId) return true;
    return Array.isArray(teams) && teams.some((t) => team_ids.includes(Number(t)));
}

export interface RecordReach {
    edit: boolean;
    delete: boolean;
}

const FULL_REACH: RecordReach = { edit: true, delete: true };

/** Qué puede hacer quien mira con ESTE registro, según su alcance en la lista. */
export function recordReach(
    access: MyListAccess | null | undefined,
    record: ReachRecord | null | undefined,
    fields: readonly FieldEntity[],
    userId: number,
): RecordReach {
    if (!access || !record || access.view === undefined) return FULL_REACH;
    return {
        edit: inScope(access.edit, access, record, fields, userId),
        delete: inScope(access.delete, access, record, fields, userId),
    };
}

interface ListAccessValue {
    access: MyListAccess | null;
    /** Los campos de la lista (de la caché, al momento de preguntar): para saber de quién es un registro. */
    fields: () => readonly FieldEntity[];
}

const ListAccessContext = createContext<ListAccessValue | null>(null);

/**
 * Envuelve las pantallas de los registros de UNA lista. Una ficha que muestra
 * registros de OTRA lista (relacionados) pone el suyo con la otra: lo que no se
 * puede en una no se arrastra a la otra.
 */
export function ListAccessProvider({
    list,
    children,
}: {
    list: Pick<ListSummary, 'id' | 'my_access'> | null | undefined;
    children: ReactNode;
}): JSX.Element {
    const qc = useQueryClient();
    const readonlyIds = useReadonlyFieldIdsOf(list);
    const listId = list?.id;
    const access = list?.my_access ?? null;
    // Se compara por contenido: la lista se vuelve a pedir y no por eso se redibuja la tabla.
    const key = access ? JSON.stringify(access) : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const denied = useMemo(() => deniedCapsFor(access), [key]);
    const value = useMemo<ListAccessValue>(
        () => ({ access, fields: () => qc.getQueryData<FieldEntity[]>(['fields', String(listId)]) ?? [] }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [key, listId, qc],
    );
    return (
        <ListAccessContext.Provider value={value}>
            <DeniedCapsContext.Provider value={denied}>
                <FieldAccessContext.Provider value={readonlyIds}>{children}</FieldAccessContext.Provider>
            </DeniedCapsContext.Provider>
        </ListAccessContext.Provider>
    );
}

/** El mismo, para una lista que sólo se conoce por su id (la lee de la caché, no la pide). */
export function ListAccessById({ listId, children }: { listId: string | number | undefined; children: ReactNode }): JSX.Element {
    return <ListAccessProvider list={useCachedList(listId)}>{children}</ListAccessProvider>;
}

/** ¿Se está en una pantalla de registros? (`useFields` esconde ahí lo que el rol no ve, configure o no la lista). */
export function useInRecordScreen(): boolean {
    return useContext(ListAccessContext) !== null;
}

/** Para preguntar por muchos registros (tarjetas, filas elegidas). Fuera de una lista, todo. */
export function useRecordReachFn(): (record: ReachRecord | null | undefined) => RecordReach {
    const ctx = useContext(ListAccessContext);
    return useCallback(
        (record) => (ctx ? recordReach(ctx.access, record, ctx.fields(), getBootData().user.id) : FULL_REACH),
        [ctx],
    );
}

/** Qué puede hacer quien mira con este registro. */
export function useRecordReach(record: ReachRecord | null | undefined): RecordReach {
    return useRecordReachFn()(record);
}

/** El motivo del candado de un registro que se ve pero no se puede cambiar. */
export function recordEditReason(): string {
    return __('Puedes ver este registro, pero tu acceso a esta lista no te deja cambiarlo.');
}
