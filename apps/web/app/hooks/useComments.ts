import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommentReactionEmoji, CommentReactionSummary, FollowStateDto } from '@imagina-base/shared';

import { toggleReactionLocally } from '@/admin/comments/commentThreads';
import { notNotifiedText } from '@/admin/comments/mentionToken';
import { useMissedMentionToast } from '@/admin/comments/useMissedMentions';
import { useToast } from '@/components/ui/toast';

import { notificationKeys } from '@/hooks/useNotifications';
import { markLocalRecordsChange } from '@/hooks/useRecords';
import { useMemberNames } from '@/hooks/useWpUsers';
import { api } from '@/lib/api';
import { getBootData } from '@/lib/boot';
import { __, sprintf } from '@/lib/i18n';
import type { CommentEntity, CommentMetadata, CreateCommentInput } from '@/types/comment';

/**
 * v0.1.234 — El API de la nube habla `body` + `kind` (schema compartido
 * `commentSchema`); la UI heredada del plugin habla `content` + `metadata.kind`.
 * Antes no había traducción: publicar desde la ficha devolvía 400 ("body
 * Required") y los comentarios existentes se veían SIN texto. La traducción
 * vive aquí, el único lugar por donde pasan todas las pantallas.
 */
type ApiComment = Omit<CommentEntity, 'content'> & { body?: string; content?: string; kind?: CommentMetadata['kind'] };

export function fromApiComment(c: ApiComment): CommentEntity {
    const metadata = { ...(c.metadata ?? {}) } as CommentMetadata;
    if (c.kind && c.kind !== 'note' && !metadata.kind) metadata.kind = c.kind;
    return { ...c, content: c.content ?? c.body ?? '', metadata };
}

export function toApiComment(input: {
    content: string;
    metadata?: CommentMetadata;
    parent_id?: number | null;
    visibility?: CommentEntity['visibility'];
}): Record<string, unknown> {
    return {
        body: input.content,
        ...(input.visibility && input.visibility !== 'internal' ? { visibility: input.visibility } : {}),
        ...(input.metadata?.kind ? { kind: input.metadata.kind } : {}),
        ...(input.parent_id ? { parent_id: input.parent_id } : {}),
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    };
}

/**
 * Estado de «Seguir» después de comentar: quien comenta queda siguiendo. Sin
 * estado previo en cache no se inventa uno (la invalidación lo trae).
 */
export function followAfterComment(prev: FollowStateDto | undefined): FollowStateDto | undefined {
    if (!prev || prev.following) return prev;
    return { following: true, followers: prev.followers + 1 };
}

export const commentsKeys = {
    all: ['comments'] as const,
    forRecord: (listId: string | number, recordId: string | number) =>
        [...commentsKeys.all, 'list', String(listId), 'record', String(recordId)] as const,
};

export function useComments(
    listId: string | number | undefined,
    recordId: number | undefined,
) {
    return useQuery({
        queryKey: commentsKeys.forRecord(listId ?? '', recordId ?? 0),
        queryFn: async () => {
            const res = await api.get<ApiComment[]>(
                `/lists/${listId}/records/${recordId}/comments`,
            );
            return (Array.isArray(res.data) ? res.data : []).map(fromApiComment);
        },
        enabled: listId !== undefined && listId !== '' && recordId !== undefined && recordId > 0,
        // Comments cambian al postear pero los mutations invalidan la
        // query — entre mutations el data es estable. (Fase 16.D)
        staleTime: 30_000,
    });
}

/**
 * A quién no le llegó el aviso, con «Dar acceso» a la lista. Si lo que falta es
 * que el comentario sea para la persona invitada, el acceso no lo arregla.
 */
function useTellMissed(listId: string | number): (title: string, missed: CommentEntity['not_notified']) => void {
    const toast = useToast();
    const tell = useMissedMentionToast();
    return (title, missed) => {
        const text = notNotifiedText(missed);
        if (text === null) return;
        if (missed?.every((m) => m.kind === 'guest')) toast.warning(title, text);
        else tell(title, text, { kind: 'list', listId });
    };
}

export function useCreateComment(
    listId: string | number,
    recordId: number,
) {
    const qc = useQueryClient();
    const tellMissed = useTellMissed(listId);
    return useMutation({
        mutationFn: async (input: CreateCommentInput) => {
            const res = await api.post<ApiComment>(
                `/lists/${listId}/records/${recordId}/comments`,
                toApiComment(input),
            );
            return fromApiComment(res.data);
        },
        onSuccess: (created) => {
            // v0.1.525 — se mencionó a alguien que no puede ver el registro: aquí,
            // para que lo digan todas las pantallas donde se comenta.
            tellMissed(__('Comentario publicado, pero falta avisar'), created.not_notified);
            void qc.invalidateQueries({ queryKey: commentsKeys.forRecord(listId, recordId) });
            // El aviso de realtime de este cambio es nuestro (no refrescar dos veces).
            markLocalRecordsChange(qc, listId);
            // Comentar te suscribe al registro (ADR-S40): «Seguir» tiene que
            // reflejarlo sin recargar. v0.1.286 — se marca al toque (el estado
            // también vive sembrado por el bundle de la ficha, que no se
            // vuelve a pedir) y después se confirma contra el servidor.
            qc.setQueryData<FollowStateDto>(notificationKeys.follow(recordId), (prev) => followAfterComment(prev));
            void qc.invalidateQueries({ queryKey: notificationKeys.follow(recordId) });
        },
    });
}

export function useUpdateComment(
    listId: string | number,
    recordId: number,
) {
    const qc = useQueryClient();
    const tellMissed = useTellMissed(listId);
    return useMutation({
        meta: { errorNotice: __('No se pudo guardar el comentario') },
        mutationFn: async ({
            id,
            content,
            metadata,
        }: {
            id: number;
            content: string;
            metadata?: CommentMetadata;
        }) => {
            const body = toApiComment({ content, metadata });
            const res = await api.patch<ApiComment>(
                `/lists/${listId}/records/${recordId}/comments/${id}`,
                // El PATCH no acepta `kind` (el tipo de entrada no cambia al editar).
                { body: body.body, ...(metadata !== undefined ? { metadata } : {}) },
            );
            return fromApiComment(res.data);
        },
        onSuccess: (saved) => {
            // ADR-S128 — sólo de quien se sumó en esta edición.
            tellMissed(__('Comentario guardado, pero falta avisar'), saved.not_notified);
            void qc.invalidateQueries({ queryKey: commentsKeys.forRecord(listId, recordId) });
            // El aviso de realtime de este cambio es nuestro (no refrescar dos veces).
            markLocalRecordsChange(qc, listId);
        },
    });
}

/** v0.1.507 (C11) — «Asignar a…» (null = quitar) y «Resolver» / «Reabrir». */
export function useAssignComment(listId: string | number, recordId: number) {
    const qc = useQueryClient();
    return useMutation({
        meta: { errorNotice: __('No se pudo asignar el comentario') },
        mutationFn: async ({ id, userId }: { id: number; userId: number | null }) =>
            fromApiComment((await api.post<ApiComment>(`/lists/${listId}/records/${recordId}/comments/${id}/assign`, { user_id: userId })).data),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: commentsKeys.forRecord(listId, recordId) });
            void qc.invalidateQueries({ queryKey: notificationKeys.work });
            markLocalRecordsChange(qc, listId);
        },
    });
}

export function useResolveComment(listId: string | number, recordId: number) {
    const qc = useQueryClient();
    return useMutation({
        meta: { errorNotice: __('No se pudo cambiar el comentario') },
        mutationFn: async ({ id, resolved }: { id: number; resolved: boolean }) =>
            fromApiComment((await api.post<ApiComment>(`/lists/${listId}/records/${recordId}/comments/${id}/resolve`, { resolved })).data),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: commentsKeys.forRecord(listId, recordId) });
            void qc.invalidateQueries({ queryKey: notificationKeys.work });
            markLocalRecordsChange(qc, listId);
        },
    });
}

/**
 * Nombre del autor de cada comentario. El DTO ya trae `user_name`; para los
 * que no (comentarios viejos en cache, el portal) se resuelve en LOTE con
 * `GET /me/users?ids=` — nunca una request por autor.
 */
export function useCommentAuthors(comments: readonly CommentEntity[] | undefined): (c: CommentEntity) => string {
    // El cliente del portal no está en el directorio de miembros: su nombre
    // viene en `author_name`.
    const missing = (comments ?? []).filter((c) => !c.user_name && !c.from_client && c.user_id > 0).map((c) => c.user_id);
    const names = useMemberNames(missing);
    const map = names.data;
    return useCallback(
        (c: CommentEntity): string =>
            // E6 — una nota de un agente de IA lleva su nombre (el autor real es su dueño).
            (c.metadata?.agent?.name ? sprintf(/* translators: %s: agente */ __('%s (agente de IA)'), c.metadata.agent.name) : null)
            // v0.1.466 — un comentario que dejó una automatización lleva su nombre.
            ?? (isAutomationComment(c) ? automationAuthorName(c) : null)
            ?? (c.user_name !== undefined && c.user_name !== null && c.user_name !== '' ? c.user_name : null)
            ?? (c.from_client ? c.author_name || __('Cliente') : null)
            ?? map?.get(c.user_id)
            ?? (c.user_id > 0 ? null : systemAuthor(c))
            ?? sprintf(/* translators: %d: user id */ __('Usuario #%d'), c.user_id),
        [map],
    );
}

export function useDeleteComment(
    listId: string | number,
    recordId: number,
) {
    const qc = useQueryClient();
    return useMutation({
        meta: { errorNotice: __('No se pudo borrar el comentario') },
        mutationFn: async (id: number) => {
            await api.delete(`/lists/${listId}/records/${recordId}/comments/${id}`);
        },
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: commentsKeys.forRecord(listId, recordId) });
            // El aviso de realtime de este cambio es nuestro (no refrescar dos veces).
            markLocalRecordsChange(qc, listId);
        },
    });
}

/**
 * v0.1.291 — Pone o quita una reacción. Optimista: el contador cambia al
 * instante y la respuesta del servidor (el resumen real) lo confirma.
 */
export function useToggleCommentReaction(listId: string | number, recordId: number) {
    const qc = useQueryClient();
    const key = commentsKeys.forRecord(listId, recordId);
    return useMutation({
        mutationFn: async ({ commentId, emoji }: { commentId: number; emoji: CommentReactionEmoji }) => {
            const res = await api.post<{ reactions: CommentReactionSummary[] }>(
                `/lists/${listId}/records/${recordId}/comments/${commentId}/reactions`,
                { emoji },
            );
            return res.data.reactions;
        },
        onMutate: async ({ commentId, emoji }) => {
            await qc.cancelQueries({ queryKey: key });
            const prev = qc.getQueryData<CommentEntity[]>(key);
            const me = getBootData().user;
            qc.setQueryData<CommentEntity[]>(key, (list) =>
                list?.map((c) =>
                    c.id === commentId
                        ? { ...c, reactions: toggleReactionLocally(c.reactions, emoji, me.id, me.displayName || __('Tú')) }
                        : c,
                ),
            );
            return { prev };
        },
        onError: (_err, _vars, ctx) => {
            if (ctx?.prev) qc.setQueryData(key, ctx.prev);
        },
        onSuccess: (reactions, { commentId }) => {
            qc.setQueryData<CommentEntity[]>(key, (list) => list?.map((c) => (c.id === commentId ? { ...c, reactions } : c)));
            // El aviso de realtime de este cambio es nuestro (no refrescar dos veces).
            markLocalRecordsChange(qc, listId);
        },
    });
}

/** v0.1.466 — ¿Lo dejó la acción «Agregar un comentario» de una automatización? */
export function isAutomationComment(c: CommentEntity): boolean {
    const a = c.metadata?.automation;
    return c.user_id <= 0 && !!a && typeof a === 'object' && Number(a.id) > 0;
}

function automationAuthorName(c: CommentEntity): string {
    const name = (c.metadata?.automation?.name ?? '').trim();
    return name === '' ? __('Automatización') : sprintf(/* translators: %s: automatización */ __('Automatización «%s»'), name);
}

/** D2 — un comentario sin persona (la respuesta automática de la mesa de ayuda). */
function systemAuthor(c: CommentEntity): string {
    const auto = (c.metadata as { email?: { automation?: unknown } } | undefined)?.email?.automation;
    return typeof auto === 'string' && auto !== '' ? sprintf(__('Automatización «%s»'), auto) : __('Automatización');
}
