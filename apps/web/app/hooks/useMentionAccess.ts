import { useCallback } from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MentionAccess } from '@imagina-base/shared';

import { useOpenRecord } from '@/admin/records/presence/RecordPresence';
import { api } from '@/lib/api';
import { useIsGuest } from '@/lib/guest';
import { CAP, useCanAny } from '@/lib/permissions';

export const mentionAccessKeys = {
    all: ['mention-access'] as const,
    forRecord: (listId: number, recordId: number) => ['mention-access', listId, recordId] as const,
};

const accessQuery = (listId: number, recordId: number) =>
    queryOptions({
        queryKey: mentionAccessKeys.forRecord(listId, recordId),
        queryFn: async () => (await api.get<MentionAccess>(`/lists/${listId}/records/${recordId}/comments/mention-access`)).data,
        staleTime: 60_000,
    });

/**
 * ADR-S128 — A quién no le llegaría una mención en el registro abierto: se pide
 * al escribir el primer «@», una vez por ficha. Nunca para una persona invitada
 * (el servidor tampoco se lo dice: no conoce al equipo ni sus permisos).
 */
export function useMentionAccess(active: boolean): MentionAccess | undefined {
    const record = useOpenRecord();
    const allowed = useMayAsk();
    return useQuery({ ...accessQuery(record?.listId ?? 0, record?.recordId ?? 0), enabled: active && allowed && record !== null }).data;
}

/** Lo mismo, a pedido (`undefined` = no se sabe: no se dice nada). */
export function useAskMentionAccess(): (listId: number, recordId: number) => Promise<MentionAccess | undefined> {
    const qc = useQueryClient();
    const allowed = useMayAsk();
    return useCallback(
        async (listId, recordId) => (allowed ? qc.fetchQuery(accessQuery(listId, recordId)).catch(() => undefined) : undefined),
        [qc, allowed],
    );
}

function useMayAsk(): boolean {
    const guest = useIsGuest();
    const writes = useCanAny(CAP.CREATE_RECORDS, CAP.EDIT_RECORDS, CAP.EDIT_OWN_RECORDS);
    return writes && !guest;
}
