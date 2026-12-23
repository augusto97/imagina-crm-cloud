import { useState } from 'react';
import { CheckCircle2, RotateCcw, UserCheck, UserPlus } from 'lucide-react';

import { InlineUserSearch } from '@/components/ui/inline-user-search';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAssignComment, useResolveComment } from '@/hooks/useComments';
import { useMemberNames } from '@/hooks/useWpUsers';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { CommentEntity } from '@/types/comment';

/**
 * v0.1.507 (C11) — Comentarios ASIGNADOS: «Asignar a…» deja el comentario a
 * cargo de una persona (le llega un aviso y lo ve en «Mi trabajo») hasta que
 * alguien lo marca «Resuelto». Lo usan la conversación de la ficha clásica y
 * la de la ficha diseñada. El botón de asignar aparece al pasar el puntero
 * (en el celular, siempre).
 */
export function CommentAssignBar({
    listId,
    recordId,
    comment,
    canAssign,
    className,
}: {
    listId: number | string;
    recordId: number;
    comment: CommentEntity;
    canAssign: boolean;
    className?: string;
}): JSX.Element | null {
    const assign = useAssignComment(listId, recordId);
    const resolve = useResolveComment(listId, recordId);
    const assignedTo = comment.assigned_to ?? null;
    const resolvedBy = comment.resolved_by ?? null;
    const names = useMemberNames([assignedTo, resolvedBy].filter((x): x is number => x !== null && x > 0));
    const [open, setOpen] = useState(false);

    if (comment.deleted || comment.from_client) return null;
    if (assignedTo === null && !canAssign) return null;
    const resolved = Boolean(comment.resolved_at);
    const nameOf = (id: number | null): string => (id !== null ? (names.data?.get(id) ?? sprintf(__('Usuario #%d'), id)) : '');
    const pick = (userId: number | null): void => {
        setOpen(false);
        assign.mutate({ id: comment.id, userId });
    };

    return (
        <div className={cn('imcrm-mt-2 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-xs', className)} data-testid="comment-assign-bar">
            {assignedTo !== null && (
                <span
                    className={cn(
                        'imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-full imcrm-px-2 imcrm-py-0.5 imcrm-font-medium',
                        resolved ? 'imcrm-bg-success/10 imcrm-text-success' : 'imcrm-bg-amber-500/10 imcrm-text-amber-700 dark:imcrm-text-amber-300',
                    )}
                    data-testid="comment-assignee"
                >
                    {resolved ? <CheckCircle2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden /> : <UserCheck className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />}
                    {resolved ? sprintf(__('Resuelto por %s'), nameOf(resolvedBy ?? assignedTo)) : sprintf(__('Asignado a %s'), nameOf(assignedTo))}
                </span>
            )}
            {assignedTo !== null && canAssign && (
                <button
                    type="button"
                    disabled={resolve.isPending}
                    onClick={() => resolve.mutate({ id: comment.id, resolved: !resolved })}
                    className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-px-2 imcrm-py-0.5 imcrm-font-medium hover:imcrm-bg-muted disabled:imcrm-opacity-50"
                    data-testid="comment-resolve"
                >
                    {resolved ? <RotateCcw className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden /> : <CheckCircle2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />}
                    {resolved ? __('Reabrir') : __('Resolver')}
                </button>
            )}
            {canAssign && (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            className={cn(
                                'imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-px-1.5 imcrm-py-0.5 imcrm-text-muted-foreground hover:imcrm-bg-muted hover:imcrm-text-foreground focus-visible:imcrm-opacity-100',
                                assignedTo === null && !open && 'md:imcrm-opacity-0 md:group-hover:imcrm-opacity-100',
                            )}
                            data-testid="comment-assign"
                        >
                            <UserPlus className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                            {assignedTo === null ? __('Asignar a…') : __('Cambiar')}
                        </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="imcrm-w-56 imcrm-p-2">
                        <InlineUserSearch onPick={(id) => pick(id)} meTestId="comment-assign-me" />
                        {assignedTo !== null && (
                            <button
                                type="button"
                                onClick={() => pick(null)}
                                className="imcrm-mt-1 imcrm-w-full imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs imcrm-text-destructive hover:imcrm-bg-destructive/10"
                            >
                                {__('Quitar la asignación')}
                            </button>
                        )}
                    </PopoverContent>
                </Popover>
            )}
        </div>
    );
}
