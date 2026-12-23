import type { CommentNotNotified, CommentReactionSummary, CommentVisibility } from '@imagina-base/shared';

export type CommentKind = 'note' | 'call' | 'email' | 'meeting';

/**
 * Metadata del composer multi-modo (0.33.0+). Cada `kind` tiene
 * campos extra distintos. El backend no inspecciona el shape — sólo
 * persiste el JSON. La UI rendera condicional según `kind`.
 */
export interface CommentMetadata {
    kind?: CommentKind;
    /** E6 — lo escribió un agente de IA (con el acceso de su dueño). */
    agent?: { id: number; name: string };
    /** v0.1.466 — lo escribió una automatización (marca del servidor: nadie la puede fabricar). */
    automation?: { id: number; name: string };
    /** call: minutos. */
    duration_minutes?: number;
    /** call: 'connected' | 'voicemail' | 'no_answer' | 'busy'. */
    outcome?: string;
    /** email: destinatario(s). */
    to?: string;
    /** email: asunto. */
    subject?: string;
    /** meeting: lista de asistentes (texto libre, separados por coma). */
    attendees?: string;
    /** meeting: cuándo fue (ISO date string). */
    occurred_at?: string;
}

export interface CommentEntity {
    id: number;
    list_id: number;
    record_id: number;
    user_id: number;
    /** Nombre visible del autor (antes la ficha decía "Usuario #2"). */
    user_name?: string | null;
    parent_id: number | null;
    content: string;
    metadata: CommentMetadata;
    /** `client` = el cliente también lo ve en su portal; `guest` = la persona invitada de afuera también (v0.1.525). */
    visibility?: CommentVisibility;
    /** Lo escribió el cliente desde su portal (no un miembro del equipo). */
    from_client?: boolean;
    /** Nombre del autor cuando es un cliente (el directorio del equipo no lo tiene). */
    author_name?: string | null;
    created_at: string;
    updated_at: string;
    /** v0.1.291 — reacciones con emoji (set curado), con quién reaccionó. */
    reactions?: CommentReactionSummary[];
    /** v0.1.291 — raíz borrado que conserva sus respuestas («Comentario eliminado»). */
    deleted?: boolean;
    /** v0.1.507 (C11) — a quién le toca y si ya se resolvió. */
    assigned_to?: number | null;
    resolved_at?: string | null;
    resolved_by?: number | null;
    /** v0.1.525 — al publicar: mencionados a los que no les llega el aviso (no pueden ver el registro). */
    not_notified?: CommentNotNotified[];
}

export interface CreateCommentInput {
    content: string;
    parent_id?: number | null;
    metadata?: CommentMetadata;
    visibility?: CommentVisibility;
}
