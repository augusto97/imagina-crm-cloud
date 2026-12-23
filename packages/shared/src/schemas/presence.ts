import { z } from 'zod';
import { idSchema } from './common';

/**
 * Presencia (ADR-S128): quién más tiene abierto AHORA el mismo registro, tablero
 * o automatización, y qué está editando. Es efímera (socket.io + Redis, se
 * olvida sola) y sólo lleva ids: nunca el valor de un campo ni un texto.
 *
 *  - `presence:enter` (cliente → servidor): «tengo esto abierto y estoy
 *    editando esto». Se repite cada vez que cambia lo que se edita.
 *  - `presence:leave`: ya no lo tengo abierto.
 *  - `presence:state` (servidor → cliente): las OTRAS personas, ya filtradas
 *    para quien recibe (no se ve a sí mismo, ni a quien no le corresponde ver,
 *    ni el nombre de un campo que tiene oculto).
 */
export const RT_EVENT_PRESENCE_ENTER = 'presence:enter';
export const RT_EVENT_PRESENCE_LEAVE = 'presence:leave';
export const RT_EVENT_PRESENCE_STATE = 'presence:state';

export const presenceTargetSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('record'), list_id: idSchema, record_id: idSchema }).strict(),
    z.object({ type: z.literal('dashboard'), dashboard_id: idSchema }).strict(),
    z.object({ type: z.literal('automation'), list_id: idSchema, automation_id: idSchema }).strict(),
]);
export type PresenceTarget = z.infer<typeof presenceTargetSchema>;

/** Identifica lo que se tiene abierto dentro de UNA empresa. */
export function presenceKey(t: PresenceTarget): string {
    switch (t.type) {
        case 'record':
            return `record:${t.list_id}:${t.record_id}`;
        case 'dashboard':
            return `dashboard:${t.dashboard_id}`;
        case 'automation':
            return `automation:${t.list_id}:${t.automation_id}`;
    }
}

/** Lo que se edita: un campo (su id), la descripción, o «el contenido» (un tablero, una automatización). */
export const PRESENCE_DESCRIPTION = 'description';
export const PRESENCE_CONTENT = 'content';
export const presenceEditSchema = z.union([idSchema, z.literal(PRESENCE_DESCRIPTION), z.literal(PRESENCE_CONTENT)]);
export type PresenceEdit = z.infer<typeof presenceEditSchema>;
export const PRESENCE_MAX_EDITS = 12;

export const presenceEnterSchema = z
    .object({ target: presenceTargetSchema, editing: z.array(presenceEditSchema).max(PRESENCE_MAX_EDITS).default([]) })
    .strict();
export type PresenceEnter = z.infer<typeof presenceEnterSchema>;
export const presenceLeaveSchema = z.object({ target: presenceTargetSchema }).strict();

export const presencePersonSchema = z.object({
    user_id: idSchema,
    name: z.string(),
    /** Una persona invitada de afuera (el equipo la ve marcada). */
    guest: z.boolean(),
    /** Qué edita, sin repetir y sólo lo que quien recibe puede ver. */
    editing: z.array(presenceEditSchema),
});
export type PresencePerson = z.infer<typeof presencePersonSchema>;

export const presenceStateSchema = z.object({
    /** `presenceKey` de lo que se mira. */
    key: z.string(),
    people: z.array(presencePersonSchema),
});
export type PresenceState = z.infer<typeof presenceStateSchema>;

/** Respuesta a `presence:enter`. `busy` = demasiados mensajes: probar más tarde. */
export const presenceAckSchema = z.object({ ok: z.boolean(), busy: z.boolean().optional(), people: z.array(presencePersonSchema).optional() });
export type PresenceAck = z.infer<typeof presenceAckSchema>;

/** Una pestaña que tiene algo abierto. */
export interface PresenceSeat {
    userId: number;
    name: string;
    guest: boolean;
    editing: readonly PresenceEdit[];
}

/** Lo que puede ver quien recibe la presencia. */
export interface PresenceViewer {
    userId: number;
    /** Personas que puede ver (`null` = todas: es del equipo). */
    seesUsers: ReadonlySet<number> | null;
    /** Campos que ve (`null` = no aplica: un tablero, una automatización). */
    seesFields: ReadonlySet<number> | null;
}

/** Como mucho, estas personas por aviso (una lista más larga no le sirve a nadie). */
export const PRESENCE_MAX_PEOPLE = 30;

/**
 * Las pestañas de un registro → las personas que ve `viewer`: cada una UNA vez
 * aunque tenga varias pestañas (con todo lo que edita junto), sin sí mismo, sin
 * quien no le corresponde y sin los campos que tiene ocultos. Orden estable.
 */
export function presencePeople(seats: Iterable<PresenceSeat>, viewer: PresenceViewer): PresencePerson[] {
    const byUser = new Map<number, PresencePerson>();
    for (const s of seats) {
        if (s.userId === viewer.userId) continue;
        if (viewer.seesUsers !== null && !viewer.seesUsers.has(s.userId)) continue;
        const person = byUser.get(s.userId) ?? { user_id: s.userId, name: s.name, guest: s.guest, editing: [] };
        for (const e of s.editing) {
            if (typeof e === 'number' && viewer.seesFields !== null && !viewer.seesFields.has(e)) continue;
            if (!person.editing.includes(e)) person.editing.push(e);
        }
        byUser.set(s.userId, person);
    }
    const out = [...byUser.values()];
    // Quien edita va primero: es lo que importa saber si no entran todos.
    out.sort((a, b) => Number(b.editing.length > 0) - Number(a.editing.length > 0) || a.name.localeCompare(b.name) || a.user_id - b.user_id);
    for (const p of out) p.editing.sort((a, b) => String(a).localeCompare(String(b)));
    return out.slice(0, PRESENCE_MAX_PEOPLE);
}
