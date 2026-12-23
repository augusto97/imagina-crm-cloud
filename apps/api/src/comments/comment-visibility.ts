import type { CommentVisibility, Role } from '@imagina-base/shared';
import { sql, type SQL } from 'drizzle-orm';

/** Quién mira los comentarios de un registro que YA puede ver. */
export interface CommentViewer {
    userId: number;
    role: Role;
}

/** Lo guardado → el valor conocido (uno raro cuenta como interno: falla cerrado). */
export function commentVisibility(raw: string): CommentVisibility {
    return raw === 'client' || raw === 'guest' ? raw : 'internal';
}

/**
 * v0.1.525 — Los comentarios que ve quien mira. El equipo, todos. Un invitado de
 * afuera NUNCA los internos («sólo los ve el equipo»): ve su conversación (lo que
 * escribió y lo que se le respondió) y lo que el equipo marcó para el cliente o
 * para los invitados. Lo que escribió OTRO invitado no le llega (dos proveedores
 * en el mismo registro no se leen entre sí). Manda el comentario original: una
 * respuesta dentro de un hilo interno tampoco se ve. ÚNICA regla: la usan la
 * lista, la ficha, las reacciones, las respuestas y los avisos.
 *
 * Los nombres van escritos con su tabla («comments».…) a propósito: dentro de la
 * subconsulta un nombre suelto se resolvería contra `r`.
 */
export function commentsVisibleTo(viewer: CommentViewer): SQL | undefined {
    if (viewer.role === 'client') return sql`false`; // el portal tiene su propia lectura
    if (viewer.role !== 'guest') return undefined;
    const me = viewer.userId;
    const shown = (t: SQL): SQL => sql`(${t}.visibility = 'client' OR (${t}.visibility = 'guest' AND EXISTS (
        SELECT 1 FROM memberships m
        WHERE m.tenant_id = ${t}.tenant_id AND m.user_id = ${t}.user_id AND m.role NOT IN ('guest', 'client')
    )))`;
    const own = sql.raw('"comments"');
    return sql`EXISTS (
        SELECT 1 FROM comments r
        WHERE r.id = coalesce("comments".parent_id, "comments".id) AND r.tenant_id = "comments".tenant_id AND (
            (r.user_id = ${me} AND ("comments".user_id = ${me} OR "comments".visibility IN ('client', 'guest')))
            OR (${shown(sql.raw('r'))} AND ("comments".user_id = ${me} OR ${shown(own)}))
        )
    )`;
}
