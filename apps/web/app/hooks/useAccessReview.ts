import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
    AccessGuest,
    AccessGuestFilter,
    AccessGuestsPage,
    AccessOutside,
    AccessPeoplePage,
    AccessPreview,
    AccessReach,
    AccessReviewSummary,
    AccessSubjectDetail,
    AccessSubjectKind,
    CutGuestAccessInput,
    CutGuestAccessResult,
    SetPersonAccessInput,
} from '@imagina-base/shared';

import { api } from '@/lib/api';
import { getBootData } from '@/lib/boot';

import { guestsKeys } from './useGuests';
import { listsKeys } from './useLists';

/**
 * Revisión de accesos (Ajustes → Personas). Todo lo calcula el servidor; aquí se
 * pide por partes —una persona, una página de invitados— para que una empresa
 * con cientos de listas y personas no se traiga entera.
 */
const BASE = '/workspaces/current/access-review';

export const accessReviewKeys = {
    all: ['access-review'] as const,
    summary: () => [...accessReviewKeys.all, 'summary'] as const,
    people: (q: string, page: number, idle: boolean) => [...accessReviewKeys.all, 'people', q, page, idle] as const,
    subject: (kind: AccessSubjectKind, id: string) => [...accessReviewKeys.all, 'subject', kind, id] as const,
    reach: (userId: number) => [...accessReviewKeys.all, 'reach', userId] as const,
    preview: (userId: number, listId: number, q: string, page: number) => [...accessReviewKeys.all, 'preview', userId, listId, q, page] as const,
    guests: (filters: GuestFilters) => [...accessReviewKeys.all, 'guests', filters] as const,
    guest: (userId: number) => [...accessReviewKeys.all, 'guest', userId] as const,
    outside: () => [...accessReviewKeys.all, 'outside'] as const,
};

export interface GuestFilters {
    q: string;
    page: number;
    filter: AccessGuestFilter;
    listId: number | null;
}

const get = async <T>(path: string, query?: Record<string, string | number>): Promise<T> => (await api.get<T>(`${BASE}${path}`, { query })).data;
/** Sólo lo que trae algo (la búsqueda vacía no viaja). */
const compact = (o: Record<string, string | number | null>): Record<string, string | number> =>
    Object.fromEntries(Object.entries(o).filter((e): e is [string, string | number] => e[1] !== null && e[1] !== ''));

export function useAccessSummary() {
    return useQuery({ queryKey: accessReviewKeys.summary(), queryFn: () => get<AccessReviewSummary>(''), staleTime: 30_000 });
}

export function useAccessPeople(q: string, page: number, idle: boolean) {
    return useQuery({
        queryKey: accessReviewKeys.people(q, page, idle),
        queryFn: () => get<AccessPeoplePage>('/people', compact({ q, page, idle: idle ? '1' : null })),
        placeholderData: keepPreviousData,
    });
}

export function useAccessSubject(kind: AccessSubjectKind, id: string) {
    return useQuery({
        queryKey: accessReviewKeys.subject(kind, id),
        queryFn: () => get<AccessSubjectDetail>(`/subject/${kind}/${encodeURIComponent(id)}`),
    });
}

/** Cuántos registros alcanza en cada lista: aparte, porque cuenta registros. */
export function useAccessReach(userId: number | null) {
    return useQuery({
        queryKey: accessReviewKeys.reach(userId ?? 0),
        queryFn: () => get<AccessReach>(`/person/${userId}/reach`),
        enabled: userId !== null,
    });
}

export function useAccessPreview(userId: number, listId: number, q: string, page: number) {
    return useQuery({
        queryKey: accessReviewKeys.preview(userId, listId, q, page),
        queryFn: () => get<AccessPreview>(`/person/${userId}/lists/${listId}/preview`, compact({ q, page })),
        placeholderData: keepPreviousData,
    });
}

export function useAccessGuests(filters: GuestFilters) {
    return useQuery({
        queryKey: accessReviewKeys.guests(filters),
        queryFn: () => get<AccessGuestsPage>('/guests', compact({ q: filters.q, page: filters.page, filter: filters.filter, list_id: filters.listId })),
        placeholderData: keepPreviousData,
    });
}

/** Un invitado con TODOS sus registros (el listado trae los primeros). */
export function useAccessGuest(userId: number, enabled: boolean) {
    return useQuery({ queryKey: accessReviewKeys.guest(userId), queryFn: () => get<AccessGuest>(`/guests/${userId}`), enabled });
}

export function useAccessOutside() {
    return useQuery({ queryKey: accessReviewKeys.outside(), queryFn: () => get<AccessOutside>('/outside') });
}

/** Un recorte cambia la revisión, los paneles de personas y lo que cada quien ve de las listas. */
function refresh(qc: QueryClient): Promise<unknown> {
    return Promise.all([
        qc.invalidateQueries({ queryKey: accessReviewKeys.all }),
        qc.invalidateQueries({ queryKey: guestsKeys.all }),
        qc.invalidateQueries({ queryKey: listsKeys.all }),
    ]);
}

export function useSetPersonAccess(userId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: SetPersonAccessInput) => (await api.patch<{ changed: number }>(`${BASE}/person/${userId}/lists`, input)).data,
        onSuccess: () => refresh(qc),
    });
}

export function useCutGuestAccess() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: CutGuestAccessInput) => (await api.post<CutGuestAccessResult>(`${BASE}/guests/cut`, input)).data,
        onSuccess: () => refresh(qc),
    });
}

export function useRevokeAccessToken() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (id: string) => {
            await api.delete(`${BASE}/tokens/${id}`);
        },
        onSuccess: () => qc.invalidateQueries({ queryKey: accessReviewKeys.all }),
    });
}

/** La revisión en Excel (todo) o en CSV (una parte). */
export async function downloadAccessReview(input: { format: 'xlsx' | 'csv'; section?: 'people' | 'guests' | 'outside' }): Promise<void> {
    const { downloadPdfFrom } = await import('@/admin/dashboards/downloadDashboardPdf');
    const boot = getBootData();
    const headers: Record<string, string> = boot.tenantId !== null ? { 'X-Tenant-Id': String(boot.tenantId) } : {};
    const query = new URLSearchParams({ format: input.format, ...(input.section ? { section: input.section } : {}) });
    await downloadPdfFrom(`${boot.restRoot.replace(/\/$/, '')}${BASE}/export?${query}`, headers, `revision-de-accesos.${input.format}`);
}
