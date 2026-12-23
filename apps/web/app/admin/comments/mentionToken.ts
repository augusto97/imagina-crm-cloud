import type { CommentNotNotified } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';

/**
 * El «@algo» que se está escribiendo justo antes del cursor (sin el «@»), o
 * null. Con acentos: «@Mónica» también busca (v0.1.525).
 */
export function mentionTokenAt(text: string, cursor: number): { query: string; start: number; end: number } | null {
    const m = /(?:^|\s)@([\p{L}\p{N}._+-]{0,60})$/u.exec(text.slice(0, cursor));
    if (!m) return null;
    const query = m[1] ?? '';
    return { query, start: cursor - query.length - 1, end: cursor };
}

/**
 * v0.1.525 — A quién no le llegó el aviso de una mención, en una frase por
 * persona o equipo. null = les llegó a todos.
 */
export function notNotifiedText(missed: readonly CommentNotNotified[] | undefined): string | null {
    if (!missed || missed.length === 0) return null;
    const lines = missed.map((m) => {
        if (m.kind === 'user') return sprintf(__('%s no puede ver este registro: no le llegará el aviso.'), m.name);
        if (m.kind === 'guest') return sprintf(__('%s es una persona invitada y este comentario es sólo del equipo: no le llegará el aviso.'), m.name);
        if (m.missing === m.total) return sprintf(__('Nadie más del equipo %s puede ver este registro: no les llegará el aviso.'), m.name);
        return sprintf(
            m.missing === 1
                ? __('Del equipo %1$s, %2$d de %3$d personas no puede ver este registro: no le llegará el aviso.')
                : __('Del equipo %1$s, %2$d de %3$d personas no pueden ver este registro: no les llegará el aviso.'),
            m.name,
            m.missing,
            m.total,
        );
    });
    return lines.join(' ');
}
