import type { CommentVisibility, MentionAccess } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';

/** Dónde se está mencionando: en un comentario (quién lo lee) o en la descripción. */
export type MentionPlace = CommentVisibility | 'description';

/** Una línea bajo el nombre en las sugerencias de «@»; `null` = le llega sin más. */
export interface ReachNote {
    text: string;
    /** No le llega (se marca) o sólo es para saberlo. */
    blocked: boolean;
}

/**
 * ADR-S128 — Lo que hay que saber ANTES de elegir a alguien en las sugerencias:
 * si no ve el registro, o si es una persona invitada.
 */
export function mentionReach(access: MentionAccess | undefined, hit: { kind?: 'team'; id: number }, place: MentionPlace): ReachNote | null {
    if (!access) return null;
    if (hit.kind === 'team') {
        const team = access.teams.find((t) => t.id === hit.id);
        if (!team) return null;
        return {
            text:
                team.missing === team.total
                    ? __('Nadie del equipo ve este registro')
                    : sprintf(/* translators: 1: cuántas no lo ven, 2: total */ __('%1$d de %2$d no ven este registro'), team.missing, team.total),
            blocked: true,
        };
    }
    if (access.blocked_user_ids.includes(hit.id)) return { text: __('No ve este registro'), blocked: true };
    if (!access.guest_ids.includes(hit.id)) return null;
    if (place === 'internal') return { text: __('Persona invitada: no ve los comentarios del equipo'), blocked: true };
    return { text: place === 'description' ? __('Persona invitada: sí lee la descripción') : __('Persona invitada'), blocked: false };
}

export interface MentionedNow {
    users: ReadonlyArray<{ id: number; label: string }>;
    teams: ReadonlyArray<{ id: number; label: string }>;
}

/** De lo que se acaba de mencionar en la descripción, a quién no le llega y cómo se arregla. */
export function missedInDescription(access: MentionAccess, now: MentionedNow): { text: string; share: 'list' | 'record' } | null {
    const lines: string[] = [];
    let onlyGuests = true;
    for (const u of now.users) {
        if (!access.blocked_user_ids.includes(u.id)) continue;
        if (access.guest_ids.includes(u.id)) {
            lines.push(sprintf(/* translators: %s: nombre */ __('%s es una persona invitada y no tiene este registro: no puede leer la descripción ni le llegará el aviso.'), u.label));
        } else {
            onlyGuests = false;
            lines.push(sprintf(/* translators: %s: nombre */ __('%s no puede ver este registro: no le llegará el aviso.'), u.label));
        }
    }
    for (const t of now.teams) {
        const row = access.teams.find((x) => x.id === t.id);
        if (!row) continue;
        onlyGuests = false;
        lines.push(
            row.missing === row.total
                ? sprintf(/* translators: %s: equipo */ __('Nadie del equipo %s puede ver este registro: no les llegará el aviso.'), t.label)
                : sprintf(/* translators: 1: equipo, 2: cuántas no lo ven, 3: total */ __('Del equipo %1$s, %2$d de %3$d personas no pueden ver este registro.'), t.label, row.missing, row.total),
        );
    }
    return lines.length === 0 ? null : { text: lines.join(' '), share: onlyGuests ? 'record' : 'list' };
}
