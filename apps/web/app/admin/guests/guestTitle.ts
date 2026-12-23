import type { SharedWithMeDto } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';

/** El registro abierto (en su página o en el modal) y la lista, por su slug o su id. */
export function guestRoute(pathname: string, search: string): { list: string | null; recordId: number | null } {
    const m = /^\/lists\/([^/]+)(?:\/records(?:\/(\d+))?)?/.exec(pathname);
    if (!m) return { list: null, recordId: null };
    const id = m[2] ?? new URLSearchParams(search).get('record');
    return { list: decodeURIComponent(m[1]!), recordId: id !== null && id !== undefined && /^\d+$/.test(id) ? Number(id) : null };
}

/**
 * v0.1.525 — Título de la pestaña de una persona invitada: decía siempre
 * «Imagina Base», y con tres registros abiertos no se sabía cuál era cuál.
 * Va el registro, la lista o la sección; detrás, la empresa (ver GuestShell).
 */
export function guestTitle(
    pathname: string,
    search: string,
    shared: Pick<SharedWithMeDto, 'lists' | 'records'> | undefined,
    loadedTitle: string | null,
): string | null {
    const { list, recordId } = guestRoute(pathname, search);
    if (list !== null) {
        const record = recordId !== null ? shared?.records.find((r) => r.id === recordId) : undefined;
        const listName = record?.list_name ?? shared?.lists.find((l) => l.slug === list || String(l.id) === list)?.name ?? null;
        const recordTitle = loadedTitle ?? record?.title ?? null;
        return [recordTitle, listName].filter((p) => p !== null && p !== '').join(' · ') || null;
    }
    if (pathname.startsWith('/shared')) return __('Compartido conmigo');
    if (pathname.startsWith('/settings')) return __('Tu cuenta');
    return null;
}
