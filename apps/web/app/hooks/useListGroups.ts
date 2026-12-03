import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { useIsGuest } from '@/lib/guest';
import type { ListGroup } from '@/types/list';

import type { FolderPositionChange } from '@/admin/layout/folderOrder';

import { listsKeys } from './useLists';

/**
 * Carpetas del menú de listas (v0.1.130). El árbol del panel las dibuja
 * junto a `useLists()`; por eso cada mutación invalida TAMBIÉN las listas:
 * mover o borrar una carpeta cambia de dónde cuelga cada lista.
 */
export const listGroupsKeys = {
    all: ['list-groups'] as const,
    list: () => [...listGroupsKeys.all, 'list'] as const,
};

export function useListGroups() {
    // C3 — un invitado no ve las carpetas de la empresa (el servidor da 403).
    const isGuest = useIsGuest();
    return useQuery({
        queryKey: listGroupsKeys.list(),
        queryFn: async () => {
            const res = await api.get<ListGroup[]>('/list-groups');
            return res.data;
        },
        enabled: !isGuest,
        staleTime: 60_000,
    });
}

function useGroupMutation<TVars>(fn: (vars: TVars) => Promise<unknown>) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: fn,
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: listGroupsKeys.list() });
            void qc.invalidateQueries({ queryKey: listsKeys.list() });
        },
    });
}

export function useCreateListGroup() {
    return useGroupMutation(async (name: string) => {
        const res = await api.post<ListGroup>('/list-groups', { name });
        return res.data;
    });
}

/** Nombre, icono y/o color (v0.1.173) — cualquier subconjunto. */
export interface UpdateListGroupVars {
    id: number;
    name?: string;
    icon?: string | null;
    color?: string | null;
}

export function useUpdateListGroup() {
    return useGroupMutation(async ({ id, ...patch }: UpdateListGroupVars) => {
        const res = await api.patch<ListGroup>(`/list-groups/${id}`, patch);
        return res.data;
    });
}

export function useDeleteListGroup() {
    return useGroupMutation(async (id: number) => {
        await api.delete(`/list-groups/${id}`);
    });
}

/**
 * v0.1.477 — Reubicar las carpetas: llegan las que cambian de lugar con su
 * `position` nueva (las calcula `folderOrderChanges`). Optimista: la carpeta
 * queda en su lugar nuevo al soltarla, sin esperar al servidor; si falla,
 * vuelve a donde estaba.
 */
export function useReorderListGroups() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (changes: FolderPositionChange[]) => {
            await Promise.all(changes.map((c) => api.patch(`/list-groups/${c.id}`, { position: c.position })));
        },
        onMutate: async (changes: FolderPositionChange[]) => {
            await qc.cancelQueries({ queryKey: listGroupsKeys.list() });
            const previous = qc.getQueryData<ListGroup[]>(listGroupsKeys.list());
            if (previous) {
                const next = new Map(changes.map((c) => [c.id, c.position]));
                qc.setQueryData<ListGroup[]>(
                    listGroupsKeys.list(),
                    previous.map((g) => ({ ...g, position: next.get(g.id) ?? g.position })),
                );
            }
            return { previous };
        },
        onError: (_err, _changes, ctx) => {
            if (ctx?.previous) qc.setQueryData(listGroupsKeys.list(), ctx.previous);
        },
        onSettled: () => {
            void qc.invalidateQueries({ queryKey: listGroupsKeys.list() });
        },
    });
}

/** Mover una lista a una carpeta (o sacarla, con `null`). */
export function useMoveListToGroup() {
    return useGroupMutation(async ({ listId, groupId }: { listId: number; groupId: number | null }) => {
        await api.patch(`/lists/${listId}`, { group_id: groupId });
    });
}
