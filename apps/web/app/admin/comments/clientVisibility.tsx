import { Eye } from 'lucide-react';
import type { CommentVisibility } from '@imagina-base/shared';

import { useRecordHasGuests } from '@/hooks/useGuests';
import { useList } from '@/hooks/useLists';
import { useIsGuest } from '@/lib/guest';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { CommentEntity } from '@/types/comment';

/**
 * Comentarios internos vs. visibles para el cliente del portal. Todo comentario
 * nace INTERNO: lo que el equipo habla entre sí jamás le llega al cliente por
 * accidente. El interruptor sólo aparece si la lista tiene el portal activo.
 */
export function useListPortalEnabled(listId: number | string | undefined): boolean {
    const list = useList(listId);
    const portal = (list.data?.settings as { portal?: { enabled?: unknown } } | undefined)?.portal;
    return portal?.enabled === true;
}

/**
 * v0.1.525 — Para quién se puede escribir en este registro además del equipo: el
 * cliente (portal activo) y las personas invitadas que lo ven. `audience` es lo
 * que se marcó, si todavía se puede (un borrador viejo no publica de más).
 */
export function useCommentAudience(listId: number, recordId: number, marked: CommentVisibility): { client: boolean; guest: boolean; audience: CommentVisibility } {
    // C3 — un invitado no elige: su comentario es su conversación con el equipo.
    const isGuest = useIsGuest();
    const client = useListPortalEnabled(listId) && !isGuest;
    const guest = useRecordHasGuests(listId, recordId) && !isGuest;
    const allowed = (marked === 'client' && client) || (marked === 'guest' && guest);
    return { client, guest, audience: allowed ? marked : 'internal' };
}

/** Las casillas de «quién lo ve» al escribir un comentario. Lo que ve el cliente también lo ve la persona invitada. */
export function AudienceToggles({
    client,
    guest,
    audience,
    onChange,
    disabled,
}: {
    client: boolean;
    guest: boolean;
    audience: CommentVisibility;
    onChange: (next: CommentVisibility) => void;
    disabled?: boolean;
}): JSX.Element {
    return (
        <>
            {client && (
                <AudienceToggle
                    label={__('Visible para el cliente')}
                    hint={__('Si lo marcas, el cliente lo ve en su portal. Si no, sólo lo ve el equipo.')}
                    checked={audience === 'client'}
                    onChange={(on) => onChange(on ? 'client' : 'internal')}
                    disabled={disabled}
                    testId="comment-client-visible"
                />
            )}
            {guest && (
                <AudienceToggle
                    label={__('Visible para la persona invitada')}
                    hint={__('Si lo marcas, lo ven las personas de afuera con acceso a este registro. Si no, sólo lo ve el equipo.')}
                    checked={audience !== 'internal'}
                    onChange={(on) => onChange(on ? 'guest' : 'internal')}
                    disabled={disabled === true || audience === 'client'}
                    testId="comment-guest-visible"
                />
            )}
        </>
    );
}

function AudienceToggle({
    label,
    hint,
    checked,
    onChange,
    disabled,
    testId,
}: {
    label: string;
    hint: string;
    checked: boolean;
    onChange: (next: boolean) => void;
    disabled?: boolean;
    testId: string;
}): JSX.Element {
    return (
        <label
            className={cn(
                'imcrm-inline-flex imcrm-cursor-pointer imcrm-select-none imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-px-1.5 imcrm-py-1 imcrm-text-xs imcrm-transition-colors',
                checked ? 'imcrm-bg-amber-500/15 imcrm-font-medium imcrm-text-amber-900 dark:imcrm-text-amber-200' : 'imcrm-text-muted-foreground hover:imcrm-bg-accent/60',
            )}
            title={hint}
        >
            <input
                type="checkbox"
                className="imcrm-h-3.5 imcrm-w-3.5"
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
                data-testid={testId}
            />
            <Eye className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
            {label}
        </label>
    );
}

/**
 * Marca de un comentario que ve alguien de afuera: el cliente en su portal (o
 * que escribió él) o, desde v0.1.525, la persona invitada. A ella no se le
 * muestra: todo lo que recibe es visible para ella.
 */
export function ClientVisibleBadge({ comment }: { comment: Pick<CommentEntity, 'visibility' | 'from_client'> }): JSX.Element | null {
    const isGuest = useIsGuest();
    if (isGuest || (comment.visibility !== 'client' && comment.visibility !== 'guest')) return null;
    return (
        <span
            className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded imcrm-bg-amber-500/15 imcrm-px-1.5 imcrm-py-px imcrm-text-[11px] imcrm-font-medium imcrm-text-amber-900 dark:imcrm-text-amber-200"
            data-testid="comment-client-badge"
        >
            <Eye className="imcrm-h-3 imcrm-w-3" aria-hidden />
            {comment.visibility === 'guest'
                ? __('Con la persona invitada')
                : comment.from_client
                  ? __('Del cliente')
                  : __('Visible para el cliente')}
        </span>
    );
}
