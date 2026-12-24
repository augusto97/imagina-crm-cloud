import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MessageSquare, Pencil, Send, Trash2, Zap } from 'lucide-react';

import { CommentContent } from '@/admin/comments/CommentContent';
import { CommentThreadFooter, DeletedCommentPlaceholder } from '@/admin/comments/CommentThread';
import { CommentAssignBar } from '@/admin/comments/CommentAssignBar';
import { buildThreads } from '@/admin/comments/commentThreads';
import { AudienceToggles, ClientVisibleBadge, useCommentAudience } from '@/admin/comments/clientVisibility';
import { FOCUSED_COMMENT_CLASS, useCommentFocus } from '@/admin/comments/commentFocus';
import { MentionTextarea } from '@/admin/comments/MentionTextarea';
import { useCommentDraft } from '@/admin/comments/useCommentDraft';
import { SuggestReplyButton } from '@/admin/comments/SuggestReplyButton';
import { EmailCommentMeta, emailOf } from '@/admin/helpdesk/EmailCommentMeta';
import { TicketMailPanel } from '@/admin/helpdesk/TicketMailPanel';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
    isAutomationComment,
    useCommentAuthors,
    useComments,
    useCreateComment,
    useDeleteComment,
    useUpdateComment,
} from '@/hooks/useComments';
import { ApiError } from '@/lib/api';
import { useGuestCanComment } from '@/hooks/useGuests';
import { useIsGuest } from '@/lib/guest';
import { cn } from '@/lib/utils';
import { __ } from '@/lib/i18n';
import type { CommentEntity } from '@/types/comment';
import { parseUtcDate } from '@/lib/utcDate';

import { formatDateTime } from '@/lib/tenantFormat';
import { smoothScroll } from '@/lib/motion';
/**
 * Hilo de comentarios para un registro específico.
 *
 * Render:
 * - Lista cronológica con burbujas (tipo Slack/Linear).
 * - El autor puede editar inline o eliminar; otros usuarios sólo ven.
 *   El back-end es la autoridad final — el front no asume permisos
 *   más allá de mostrar/ocultar botones.
 * - Composer abajo con Cmd/Ctrl+Enter para enviar.
 *
 * El nombre del autor viaja en el DTO (`user_name`); lo que falte se
 * resuelve en lote (`useCommentAuthors`).
 */
interface CommentsPanelProps {
    listId: number;
    recordId: number;
    currentUserId: number;
    isAdmin: boolean;
}

export function CommentsPanel({
    listId,
    recordId,
    currentUserId,
    isAdmin,
}: CommentsPanelProps): JSX.Element {
    const comments = useComments(listId, recordId);
    const create = useCreateComment(listId, recordId);
    const update = useUpdateComment(listId, recordId);
    const remove = useDeleteComment(listId, recordId);
    const authorOf = useCommentAuthors(comments.data);
    const focusId = useCommentFocus(comments.data)?.id ?? null;
    // v0.1.291 — hilos de un nivel: las respuestas van dentro de su raíz.
    const threads = useMemo(() => buildThreads(comments.data), [comments.data]);
    const canEditComment = (c: CommentEntity): boolean => isAdmin || c.user_id === currentUserId;

    // v0.1.525 — lo que no se alcanzó a enviar vuelve al reabrir la ficha.
    const { text: draft, setText: setDraft, audience: marked, setAudience, restored, clear: clearDraft } = useCommentDraft(listId, recordId, 'new');
    // Todo comentario nace INTERNO (sólo el equipo); el cliente ve lo que se marca.
    const isGuest = useIsGuest();
    const { client, guest, audience } = useCommentAudience(listId, recordId, marked);
    const canPost = useGuestCanComment(listId, recordId);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);

    // Scroll al final al recibir nuevos comentarios — UX típica de chat.
    // v0.1.286 — se mueve SÓLO el contenedor del hilo (su scrollTop). Antes
    // era `scrollIntoView`, que también scrollea a los ancestros: la página
    // del registro abría corrida hacia abajo (162-197 px en escritorio,
    // ~1100 en el celular) apenas cargaban los comentarios. Al cargar, salta
    // sin animación; con un comentario nuevo, suave. Si el panel no es su
    // propio scroller (crece con la página), asignar scrollTop no hace nada.
    const prevCountRef = useRef<number | null>(null);
    useEffect(() => {
        const count = comments.data?.length;
        if (count === undefined) return;
        const prev = prevCountRef.current;
        prevCountRef.current = count;
        const el = scrollRef.current;
        if (!el || el.scrollHeight <= el.clientHeight) return;
        if (prev === null) el.scrollTop = el.scrollHeight;
        else if (count > prev) el.scrollTo({ top: el.scrollHeight, behavior: smoothScroll() });
    }, [comments.data?.length]);

    const handleSubmit = async (e?: React.FormEvent): Promise<void> => {
        e?.preventDefault();
        setSubmitError(null);
        const content = draft.trim();
        if (content === '') return;
        try {
            await create.mutateAsync({ content, visibility: audience });
            clearDraft();
        } catch (err) {
            if (err instanceof ApiError || err instanceof Error) {
                setSubmitError(err.message);
            }
        }
    };

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-3">
            {/* D2 — ticket por correo: el SLA y «Responder por correo» (si la lista lee un buzón). */}
            <TicketMailPanel listId={listId} recordId={recordId} compact />
            <div ref={scrollRef} className="imcrm-flex-1 imcrm-overflow-y-auto imcrm-pr-1">
                {comments.isLoading ? (
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                        <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                        {__('Cargando comentarios…')}
                    </div>
                ) : comments.isError ? (
                    <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                        {(comments.error as Error).message}
                    </div>
                ) : !comments.data || comments.data.length === 0 ? (
                    <EmptyState />
                ) : (
                    <ul className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                        {threads.map(({ root: c, replies }) => {
                            const assigned = (c.assigned_to ?? null) !== null;
                            const assignBar = <CommentAssignBar listId={listId} recordId={recordId} comment={c} canAssign={canPost && !isGuest} className={assigned ? undefined : 'imcrm-mt-0'} />;
                            return (
                            <CommentItem
                                key={c.id}
                                listId={listId}
                                recordId={recordId}
                                comment={c}
                                authorName={authorOf(c)}
                                canEdit={canEditComment(c)}
                                canDelete={canEditComment(c)}
                                hasReplies={replies.length > 0}
                                focused={c.id === focusId}
                                onUpdate={(content) =>
                                    update.mutateAsync({ id: c.id, content })
                                }
                                onDelete={() => remove.mutateAsync(c.id)}
                                assignBar={assigned ? assignBar : null}
                                footer={
                                    <CommentThreadFooter
                                        listId={listId}
                                        recordId={recordId}
                                        root={c}
                                        replies={replies}
                                        authorOf={authorOf}
                                        canEdit={canEditComment}
                                        focusId={focusId}
                                        actions={assigned ? null : assignBar}
                                    />
                                }
                            />
                            );
                        })}
                    </ul>
                )}
            </div>

            {!canPost ? (
                <p className="imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-comment-readonly">
                    {__('Puedes ver este registro, pero no comentar en él.')}
                </p>
            ) : (
            <form
                onSubmit={handleSubmit}
                className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3"
            >
                <MentionTextarea
                    ref={textareaRef}
                    audience={audience}
                    placeholder={isGuest ? __('Escribe un comentario…') : __('Escribe un comentario… Usa @ para mencionar.')}
                    aria-label={__('Comentario')}
                    rows={3}
                    value={draft}
                    onChange={setDraft}
                    onSubmit={() => void handleSubmit()}
                    disabled={create.isPending}
                    menu="above"
                />
                {submitError && (
                    <p role="alert" className="imcrm-text-xs imcrm-text-destructive">{submitError}</p>
                )}
                {restored && !submitError && (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-comment-draft-restored">
                        {__('Tenías este comentario sin enviar.')}
                    </p>
                )}
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-end imcrm-gap-2">
                    {/* v0.1.456 — un borrador de la IA (nunca se envía solo). */}
                    <SuggestReplyButton
                        listId={listId}
                        recordId={recordId}
                        forClient={audience !== 'internal'}
                        draft={draft}
                        onSuggest={(text) => {
                            setDraft(text);
                            requestAnimationFrame(() => textareaRef.current?.focus());
                        }}
                        disabled={create.isPending}
                    />
                    <span className="imcrm-flex-1" />
                    <AudienceToggles client={client} guest={guest} audience={audience} onChange={setAudience} disabled={create.isPending} />
                    <Button
                        type="submit"
                        size="sm"
                        disabled={draft.trim() === '' || create.isPending}
                        className="imcrm-gap-1.5"
                    >
                        <Send className="imcrm-h-3.5 imcrm-w-3.5" />
                        {create.isPending ? __('Enviando…') : __('Enviar')}
                    </Button>
                </div>
            </form>
            )}
        </div>
    );
}

interface CommentItemProps {
    listId: number;
    recordId: number;
    /** v0.1.525 — se llegó a él desde un aviso. */
    focused: boolean;
    comment: CommentEntity;
    authorName: string;
    canEdit: boolean;
    canDelete: boolean;
    hasReplies: boolean;
    onUpdate: (content: string) => Promise<unknown>;
    onDelete: () => Promise<unknown>;
    footer: React.ReactNode;
    /** v0.1.507 (C11) — «Asignar a…» y «Resolver». */
    assignBar?: React.ReactNode;
}

function CommentItem({
    listId,
    recordId,
    comment,
    authorName,
    canEdit: canEditRaw,
    canDelete: canDeleteRaw,
    hasReplies,
    onUpdate,
    onDelete,
    footer,
    assignBar,
    focused,
}: CommentItemProps): JSX.Element {
    // Un raíz eliminado (con respuestas vivas) ya no se edita ni se borra.
    // D2 — un correo (recibido o enviado) tampoco se edita: es lo que se mandó.
    // v0.1.466 — un comentario de una automatización tampoco se edita (sólo se borra).
    const fromAutomation = isAutomationComment(comment);
    const canEdit = canEditRaw && !comment.deleted && emailOf(comment) === null && !fromAutomation;
    const canDelete = canDeleteRaw && !comment.deleted;
    const { text: draft, setText: setDraft, restored, clear: clearDraft } = useCommentDraft(listId, recordId, `edit-${comment.id}`, comment.content);
    const [editing, setEditing] = useState(restored && canEdit);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const confirm = useConfirm();

    const handleSave = async (): Promise<void> => {
        const content = draft.trim();
        if (content === '' || content === comment.content) {
            clearDraft();
            setEditing(false);
            return;
        }
        setSaving(true);
        setError(null);
        try {
            await onUpdate(content);
            clearDraft();
            setEditing(false);
        } catch (err) {
            if (err instanceof Error) setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (): Promise<void> => {
        const ok = await confirm({
            title: __('Eliminar comentario'),
            description: hasReplies
                ? __('Sus respuestas se conservan: en su lugar quedará «Comentario eliminado».')
                : __('Esta acción no se puede deshacer.'),
            destructive: true,
            confirmLabel: __('Eliminar'),
        });
        if (!ok) return;
        try {
            await onDelete();
        } catch (err) {
            if (err instanceof Error) setError(err.message);
        }
    };

    const wasEdited = comment.created_at !== comment.updated_at;

    return (
        <li className={cn('imcrm-group imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3', focused && FOCUSED_COMMENT_CLASS)} data-comment-id={comment.id}>
            <header className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-xs">
                    <span
                        aria-hidden
                        className="imcrm-flex imcrm-h-6 imcrm-w-6 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-primary/10 imcrm-text-[10px] imcrm-text-primary imcrm-font-semibold"
                    >
                        {fromAutomation ? <Zap className="imcrm-h-3 imcrm-w-3" /> : initialsOf(authorName)}
                    </span>
                    <span className="imcrm-font-medium" data-testid={fromAutomation ? 'imcrm-comment-automation-author' : undefined}>{authorName}</span>
                    <ClientVisibleBadge comment={comment} />
                    <span className="imcrm-text-muted-foreground">
                        {formatDateTime(parseUtcDate(comment.created_at))}
                    </span>
                    {wasEdited && (
                        <span className="imcrm-text-muted-foreground">{__('(editado)')}</span>
                    )}
                </div>
                {!editing && (canEdit || canDelete) && (
                    <div className="imcrm-flex imcrm-gap-1">
                        {canEdit && (
                            <button
                                type="button"
                                onClick={() => setEditing(true)}
                                className="imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                                aria-label={__('Editar')}
                            >
                                <Pencil className="imcrm-h-3.5 imcrm-w-3.5" />
                            </button>
                        )}
                        {canDelete && (
                            <button
                                type="button"
                                onClick={handleDelete}
                                className="imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-destructive/10 hover:imcrm-text-destructive"
                                aria-label={__('Eliminar')}
                            >
                                <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                            </button>
                        )}
                    </div>
                )}
            </header>

            {editing ? (
                <div className="imcrm-mt-2 imcrm-flex imcrm-flex-col imcrm-gap-2">
                    <MentionTextarea
                        rows={3}
                        value={draft}
                        onChange={setDraft}
                        onSubmit={() => void handleSave()}
                        audience={comment.visibility}
                        aria-label={__('Editar comentario')}
                        // Un borrador que vuelve solo no le quita el foco a la ficha.
                        autoFocus={!restored}
                    />
                    {error && <p className="imcrm-text-xs imcrm-text-destructive">{error}</p>}
                    <div className="imcrm-flex imcrm-justify-end imcrm-gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                clearDraft();
                                setEditing(false);
                                setError(null);
                            }}
                        >
                            {__('Cancelar')}
                        </Button>
                        <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
                            {saving ? __('Guardando…') : __('Guardar')}
                        </Button>
                    </div>
                </div>
            ) : comment.deleted ? (
                <DeletedCommentPlaceholder />
            ) : (
                <>
                    <EmailCommentMeta comment={comment} />
                    <CommentContent content={comment.content} />
                </>
            )}
            {!editing && assignBar}
            {!editing && <div className="imcrm-mt-2">{footer}</div>}
        </li>
    );
}

function EmptyState(): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-py-8 imcrm-text-center imcrm-text-muted-foreground">
            <MessageSquare className="imcrm-h-6 imcrm-w-6" />
            <p className="imcrm-text-sm">{__('Aún no hay comentarios.')}</p>
            <p className="imcrm-text-xs">{__('Empieza la conversación con el primero.')}</p>
        </div>
    );
}

/** Iniciales para el avatar ("Ana Gómez" → "AG"; "ana@acme.co" → "A"). */
function initialsOf(name: string): string {
    const clean = name.replace(/#\d+/g, '').replace(/@.*$/, '').trim();
    const parts = clean.split(/\s+/).filter(Boolean).slice(0, 2);
    return parts.map((w) => w.charAt(0).toUpperCase()).join('') || '·';
}
