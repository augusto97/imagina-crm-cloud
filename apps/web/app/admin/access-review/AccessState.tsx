import type { AccessPersonState } from '@imagina-base/shared';

import { relativeTime } from '@/admin/activity/activityText';
import { Badge } from '@/components/ui/badge';
import { __, sprintf } from '@/lib/i18n';
import { formatDate, formatDateTime } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';

/** «Entró hace 3 días», o lo que se sepa: la última entrada se anota desde hace poco. */
export function lastSeenText(p: { state: AccessPersonState; last_seen_at: string | null; seen_since: string }): string {
    if (p.last_seen_at) return sprintf(__('Entró %s'), relativeTime(p.last_seen_at));
    if (p.state === 'pending' || p.state === 'not_joined') return __('Nunca entró');
    const since = parseUtcDate(p.seen_since);
    // Recién empezó a anotarse: «sin entrar desde hoy» no diría nada.
    if (Date.now() - since.getTime() < 86_400_000) return __('Sin datos de entrada aún');
    return sprintf(__('Sin entrar desde el %s'), formatDate(since));
}

export function LastSeen(p: { state: AccessPersonState; last_seen_at: string | null; seen_since: string; idle: boolean }): JSX.Element {
    return (
        <span
            className={p.idle ? 'imcrm-text-[hsl(var(--imcrm-warning-ink))]' : undefined}
            title={p.last_seen_at ? formatDateTime(parseUtcDate(p.last_seen_at)) : sprintf(__('La última entrada se anota desde el %s'), formatDate(parseUtcDate(p.seen_since)))}
        >
            {lastSeenText(p)}
        </span>
    );
}

export function StateBadge({ state }: { state: AccessPersonState }): JSX.Element | null {
    if (state === 'pending') return <Badge variant="warning">{__('Invitación pendiente')}</Badge>;
    if (state === 'disabled') return <Badge variant="destructive">{__('Cuenta desactivada')}</Badge>;
    return null;
}
