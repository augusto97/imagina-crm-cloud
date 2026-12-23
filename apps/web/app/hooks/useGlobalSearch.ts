import { useQuery } from '@tanstack/react-query';
import type { GlobalSearchHit } from '@imagina-base/shared';

import { api } from '@/lib/api';

/** Cuántos registros se piden (y se muestran). */
export const GLOBAL_SEARCH_LIMIT = 20;

/**
 * v0.1.286 — registros de todas las listas (`GET /search`), para la paleta.
 * Mínimo 2 letras; mientras llega la respuesta nueva se conserva la anterior
 * (sin parpadeo al escribir).
 */
export function useGlobalSearch(query: string, enabled: boolean) {
    const q = query.trim();
    return useQuery({
        queryKey: ['global-search', q] as const,
        queryFn: async ({ signal }) =>
            (await api.get<GlobalSearchHit[]>('/search', { query: { q, limit: GLOBAL_SEARCH_LIMIT }, signal })).data,
        enabled: enabled && q.length >= 2,
        staleTime: 30_000,
        // Sólo si es la misma búsqueda que sigue («acm» → «acme»): al escribir otra
        // cosa, lo anterior no tiene nada que ver.
        placeholderData: (previous, previousQuery) => {
            const before = previousQuery?.queryKey[1] ?? '';
            return before !== '' && (q.startsWith(before) || before.startsWith(q)) ? previous : undefined;
        },
    });
}
