import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, CornerDownRight, Loader2, Reply } from 'lucide-react';
import type { CommentReactionEmoji } from '@imagina-base/shared';

import { CommentContent } from '@/admin/comments/CommentContent';
import { CommentReactions } from '@/admin/comments/CommentReactions';
import { FOCUSED_COMMENT_CLASS } from '@/admin/comments/commentFocus';
import { MentionTextarea } from '@/admin/comments/MentionTextarea';
import { hasCommentDraft, useCommentDraft } from '@/admin/comments/useCommentDraft';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { SuggestReplyButton } from '@/admin/comments/SuggestReplyButton';
import { useToast } from '@/components/ui/toast';
import { useCreateComment, useDeleteComment, useToggleCommentReaction, useUpdateComment } from '@/hooks/useComments';
import { useGuestCanComment } from '@/hooks/useGuests';
import { useIsGuest } from '@/lib/guest';
import { cn } from '@/lib/utils';
import { __, _n, sprintf } from '@/lib/i18n';
import { formatDateTimeStr } from '@/lib/tenantFormat';
import type { CommentEntity } from '@/types/comment';

/**
 * v0.1.291 — Lo que va debajo de un comentario raíz: reacciones, «Responder»
 * y el hilo de respuestas (plegado con su contador, de un solo nivel). Lo
 * comparten el panel de comentarios del modal/página y el feed de la ficha.
 *
 * La respuesta HEREDA la visibilidad del raíz (la decide el servidor): una
 * respuesta a un comentario interno jamás llega al portal del cliente.
 */
export function CommentThreadFooter({
    listId,
    recordId,
    root,
    replies,
    authorOf,
    canEdit,
    focusId = null,
    actions = null,
}: {
    listId: number;
    recordId: number;
    root: CommentEntity;
    replies: readonly CommentEntity[];
    authorOf: (c: CommentEntity) => string;
    canEdit: (c: CommentEntity) => boolean;
    /** v0.1.525 — el comentario al que llegó un aviso: si es una respuesta, el hilo se abre. */
    focusId?: number | null;
    /**
     * ADR-S128 — lo que se le puede hacer al comentario (editar, asignar…), en
     * la misma línea que «Responder»: en una propia, y visible sólo al pasar el
     * mouse, dejaba un hueco vacío debajo de cada comentario.
     */
    actions?: ReactNode;
}): JSX.Element {
    const react = useToggleCommentReaction(listId, recordId);
    const toast = useToast();
    // C3 — un invitado con «Puede ver» lee el hilo pero no responde ni reacciona.
    const canPost = useGuestCanComment(listId, recordId);
    // v0.1.525 — una respuesta sin enviar vuelve a abrirse con lo escrito.
    const [replying, setReplying] = useState(() => canPost && hasCommentDraft(listId, recordId, `reply-${root.id}`));
    const [expanded, setExpanded] = useState(replying);
    const focusedReply = focusId !== null && replies.some((r) => r.id === focusId);
    useEffect(() => {
        if (focusedReply) setExpanded(true);
    }, [focusedReply]);

    const toggle = (commentId: number, emoji: CommentReactionEmoji): void => {
        react.mutate(
            { commentId, emoji },
            { onError: (err) => toast.error(__('No se pudo reaccionar'), err instanceof Error ? err.message : '') },
        );
    };
    const openReply = (): void => {
        setReplying(true);
        setExpanded(true);
    };
    const count = replies.length;

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="imcrm-comment-thread">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1">
                {!root.deleted && (
                    <CommentReactions reactions={root.reactions} onToggle={(e) => toggle(root.id, e)} disabled={!canPost} />
                )}
                {canPost && (
                    <button
                        type="button"
                        onClick={openReply}
                        className="imcrm-inline-flex imcrm-h-6 imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-px-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                        data-testid="imcrm-comment-reply"
                    >
                        <Reply className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Responder')}
                    </button>
                )}
                {count > 0 && (
                    <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        aria-expanded={expanded}
                        className="imcrm-inline-flex imcrm-h-6 imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-px-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-bg-accent"
                        data-testid="imcrm-comment-replies-toggle"
                    >
                        {expanded ? <ChevronDown className="imcrm-h-3.5 imcrm-w-3.5" /> : <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5" />}
                        {sprintf(_n('%d respuesta', '%d respuestas', count), count)}
                    </button>
                )}
                {actions}
            </div>

            {(expanded || replying) && (count > 0 || replying) && (
                <div className="imcrm-ml-1 imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-l-2 imcrm-border-border imcrm-pl-3">
                    {expanded &&
                        replies.map((r) => (
                            <ReplyItem
                                key={r.id}
                                listId={listId}
                                recordId={recordId}
                                reply={r}
                                name={authorOf(r)}
                                canEdit={canEdit(r)}
                                onReact={(emoji) => toggle(r.id, emoji)}
                                onReply={canPost ? openReply : undefined}
                                focused={r.id === focusId}
                            />
                        ))}
                    {replying && (
                        <ReplyComposer
                            listId={listId}
                            recordId={recordId}
                            rootId={root.id}
                            audience={root.visibility ?? 'internal'}
                            onDone={() => setReplying(false)}
                        />
                    )}
                </div>
            )}
        </div>
    );
}

function ReplyItem({
    listId,
    recordId,
    reply,
    name,
    canEdit,
    onReact,
    onReply,
    focused,
}: {
    listId: number;
    recordId: number;
    reply: CommentEntity;
    name: string;
    canEdit: boolean;
    onReact: (emoji: CommentReactionEmoji) => void;
    /** Sin función, no se ofrece «Responder» (ni se reacciona). */
    onReply?: () => void;
    focused: boolean;
}): JSX.Element {
    const update = useUpdateComment(listId, recordId);
    const remove = useDeleteComment(listId, recordId);
    const confirm = useConfirm();
    const toast = useToast();
    const { text: draft, setText: setDraft, restored, clear: clearDraft } = useCommentDraft(listId, recordId, `edit-${reply.id}`, reply.content);
    const [editing, setEditing] = useState(restored && canEdit);
    const edited = reply.created_at !== reply.updated_at;

    const save = async (): Promise<void> => {
        const content = draft.trim();
        if (content === '' || content === reply.content) {
            clearDraft();
            setEditing(false);
            return;
        }
        try {
            await update.mutateAsync({ id: reply.id, content });
            clearDraft();
            setEditing(false);
        } catch (err) {
            toast.error(__('No se pudo editar'), err instanceof Error ? err.message : '');
        }
    };
    const del = async (): Promise<void> => {
        const ok = await confirm({
            title: __('Eliminar respuesta'),
            description: __('Esta acción no se puede deshacer.'),
            destructive: true,
            confirmLabel: __('Eliminar'),
        });
        if (ok) remove.mutate(reply.id);
    };

    return (
        <div className={cn('imcrm-group/reply imcrm-flex imcrm-gap-2', focused && FOCUSED_COMMENT_CLASS)} data-comment-id={reply.id} data-testid="imcrm-comment-reply-item">
            <Initials name={name} size={20} />
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                <p className="imcrm-flex imcrm-flex-wrap imcrm-items-baseline imcrm-gap-x-1.5 imcrm-text-[12.5px]">
                    <span className="imcrm-font-medium imcrm-text-foreground">{name}</span>
                    <TimeStamp iso={reply.created_at} />
                    {edited && <span className="imcrm-text-[11px] imcrm-text-muted-foreground">{__('(editado)')}</span>}
                </p>
                {editing ? (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        <MentionTextarea rows={2} value={draft} onChange={setDraft} onSubmit={() => void save()} audience={reply.visibility} aria-label={__('Editar respuesta')} autoFocus={!restored} />
                        <div className="imcrm-flex imcrm-gap-2">
                            <Button size="sm" className="imcrm-h-7" onClick={() => void save()} disabled={draft.trim() === '' || update.isPending}>
                                {__('Guardar')}
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                className="imcrm-h-7"
                                onClick={() => {
                                    clearDraft();
                                    setEditing(false);
                                }}
                            >
                                {__('Cancelar')}
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="imcrm-text-sm imcrm-text-foreground">
                        <CommentContent content={reply.content} className="imcrm-m-0" />
                    </div>
                )}
                {!editing && (
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1">
                        <CommentReactions reactions={reply.reactions} onToggle={onReact} disabled={!onReply} />
                        {onReply && (
                            <button
                                type="button"
                                onClick={onReply}
                                className="imcrm-inline-flex imcrm-h-6 imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-px-1.5 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                            >
                                <Reply className="imcrm-h-3 imcrm-w-3" />
                                {__('Responder')}
                            </button>
                        )}
                        {canEdit && (
                            <span className="imcrm-flex imcrm-gap-2 imcrm-text-xs imcrm-text-muted-foreground [@media(hover:hover)]:imcrm-opacity-0 [@media(hover:hover)]:group-hover/reply:imcrm-opacity-100 focus-within:imcrm-opacity-100">
                                <button type="button" onClick={() => setEditing(true)} className="hover:imcrm-text-foreground">
                                    {__('Editar')}
                                </button>
                                <button type="button" onClick={() => void del()} className="hover:imcrm-text-destructive">
                                    {__('Eliminar')}
                                </button>
                            </span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

/** Caja para responder dentro del hilo (con @menciones, como el composer). */
function ReplyComposer({
    listId,
    recordId,
    rootId,
    audience,
    onDone,
}: {
    listId: number;
    recordId: number;
    rootId: number;
    /** Quién ve el hilo además del equipo: la respuesta la ve la misma gente. */
    audience: 'internal' | 'client' | 'guest';
    onDone: () => void;
}): JSX.Element {
    const create = useCreateComment(listId, recordId);
    const isGuest = useIsGuest();
    const toast = useToast();
    const { text: draft, setText: setDraft, restored, clear: clearDraft } = useCommentDraft(listId, recordId, `reply-${rootId}`);

    const submit = async (): Promise<void> => {
        const content = draft.trim();
        if (content === '') return;
        try {
            await create.mutateAsync({ content, parent_id: rootId });
            clearDraft();
            onDone();
        } catch (err) {
            toast.error(__('No se pudo responder'), err instanceof Error ? err.message : '');
        }
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="imcrm-reply-composer">
            <MentionTextarea
                // Un borrador que vuelve solo no le quita el foco a la ficha.
                autoFocus={!restored}
                audience={audience}
                rows={2}
                value={draft}
                placeholder={isGuest ? __('Escribe una respuesta…') : __('Escribe una respuesta… Usa @ para mencionar.')}
                aria-label={__('Respuesta')}
                onChange={setDraft}
                onSubmit={() => void submit()}
                onEscape={(e) => {
                    if (draft.trim() !== '') return;
                    e.stopPropagation();
                    onDone();
                }}
                className="imcrm-min-h-[56px] imcrm-text-sm"
            />
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-text-muted-foreground">
                    <CornerDownRight className="imcrm-h-3 imcrm-w-3" />
                    {isGuest
                        ? __('La verá el equipo con quien trabajas.')
                        : audience === 'client'
                          ? __('El cliente también verá tu respuesta.')
                          : audience === 'guest'
                            ? __('La persona invitada también verá tu respuesta.')
                            : __('Respuesta interna: sólo la ve el equipo.')}
                </span>
                <span className="imcrm-flex-1" />
                {/* v0.1.456 — un borrador de la IA para este hilo (nunca se envía solo). */}
                <SuggestReplyButton
                    listId={listId}
                    recordId={recordId}
                    commentId={rootId}
                    // Para el cliente o la persona invitada: el borrador se escribe para alguien de afuera.
                    forClient={audience !== 'internal'}
                    draft={draft}
                    onSuggest={setDraft}
                    disabled={create.isPending}
                />
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="imcrm-h-7"
                    onClick={() => {
                        clearDraft();
                        onDone();
                    }}
                >
                    {__('Cancelar')}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    className="imcrm-h-7 imcrm-gap-1.5"
                    disabled={draft.trim() === '' || create.isPending}
                    onClick={() => void submit()}
                    data-testid="imcrm-reply-send"
                >
                    {create.isPending && <Loader2 className="imcrm-h-3 imcrm-w-3 imcrm-animate-spin" />}
                    {__('Responder')}
                </Button>
            </div>
        </div>
    );
}

/** El raíz borrado que conserva sus respuestas. */
export function DeletedCommentPlaceholder(): JSX.Element {
    return (
        <p className="imcrm-text-sm imcrm-italic imcrm-text-muted-foreground" data-testid="imcrm-comment-deleted">
            {__('Comentario eliminado')}
        </p>
    );
}

function Initials({ name, size }: { name: string; size: number }): JSX.Element {
    const text =
        name
            .replace(/#\d+/g, '')
            .replace(/@.*$/, '')
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w.charAt(0).toUpperCase())
            .join('') || '·';
    return (
        <span
            aria-hidden
            className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-muted imcrm-font-semibold imcrm-text-foreground/75 imcrm-ring-1 imcrm-ring-border"
            style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
        >
            {text}
        </span>
    );
}

function TimeStamp({ iso }: { iso: string }): JSX.Element {
    // Una respuesta puede llegar días después del raíz: fecha y hora completas.
    return (
        <time dateTime={iso} className="imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground">
            {formatDateTimeStr(iso)}
        </time>
    );
}
