import { useInfiniteQuery } from '@tanstack/react-query';
import { Eye, ShieldAlert } from 'lucide-react';

import type { AuditEntry } from '@imagina-base/shared';

import { api, activeMembership, useSession } from '@/cloud/session';
import { AUDIT_ACTIONS } from '@/cloud/components/auditActions';
import { ROLE_LABELS } from '@/cloud/components/MemberControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardTitle } from '@/components/ui/card';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatDateTimeStr } from '@/lib/tenantFormat';

/**
 * v0.1.114 — "Registro de actividad": bitácora de las acciones
 * ADMINISTRATIVAS del workspace (quién borró una lista o un campo, quién tocó
 * los permisos, quién publicó una lista al mundo, quién movió miembros o
 * cambió plan/SMTP/dominio).
 *
 * Los cambios de REGISTROS siguen viéndose en la actividad de cada ficha —
 * esto es la capa de arriba, la que antes no dejaba ningún rastro.
 */

function describe(entry: AuditEntry): { text: string; danger: boolean; outward: boolean; label: string } {
    const meta = AUDIT_ACTIONS[entry.action];
    const label = meta?.noLabel ? '' : entry.target_label;
    const text = meta?.text ?? entry.action;
    return {
        // Sin nombre (lo de antes de que se guardara), la frase no puede quedar en «…en».
        text: label === '' ? text.replace(/( (en|de|a|con)|:)$/, '') : text,
        danger: meta?.danger ?? false,
        outward: meta?.outward ?? false,
        label,
    };
}

/** Un rol se guarda por su clave («agent»); se muestra con su nombre. */
function roleName(value: string): string {
    return Object.prototype.hasOwnProperty.call(ROLE_LABELS, value) ? __(ROLE_LABELS[value]!) : value;
}

/** Detalle corto del `meta` cuando aporta (rol nuevo, tipos, dominios…). */
function metaHint(entry: AuditEntry): string {
    const m = entry.meta ?? {};
    if (typeof m.person === 'string' && typeof m.access_label === 'string') return `${m.person} → ${m.access_label}`;
    if (typeof m.role === 'string') return `${__('rol')}: ${roleName(m.role)}`;
    if (typeof m.from === 'string' && typeof m.to === 'string') return `${roleName(m.from)} → ${roleName(m.to)}`;
    if (Array.isArray(m.roles) && m.roles.length > 0) return `${__('roles')}: ${m.roles.map((r) => roleName(String(r))).join(', ')}`;
    if (Array.isArray(m.domains) && m.domains.length > 0) return String(m.domains.join(', '));
    if (typeof m.host === 'string') return m.host;
    return '';
}

export function AuditLogPanel(): JSX.Element | null {
    const tenantId = useSession((s) => s.activeTenantId);
    const isAdmin = activeMembership()?.role === 'admin';
    const query = useInfiniteQuery({
        queryKey: ['workspace-audit', tenantId],
        queryFn: ({ pageParam }) => api.getAuditLog(50, pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.meta.next_cursor ?? undefined,
        enabled: isAdmin,
        staleTime: 30_000,
    });

    // Se auto-oculta si el backend responde 403 (no admin) — mismo patrón que
    // el resto de los paneles gateados.
    if (!isAdmin || loadFailed(query)) return null;

    const entries = query.data?.pages.flatMap((p) => p.data) ?? [];

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div>
                <CardTitle>{__('Registro de actividad')}</CardTitle>
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Quién cambió la configuración de la empresa o borró datos. Los cambios de registros se ven en la actividad de cada ficha.')}
                </p>
            </div>

            {query.isLoading ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Cargando…')}</p>
            ) : entries.length === 0 ? (
                <div className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-p-6 imcrm-text-center imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Todavía no hay acciones registradas.')}
                </div>
            ) : (
                <ul className="imcrm-flex imcrm-flex-col imcrm-divide-y imcrm-divide-border imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card">
                    {entries.map((entry) => {
                        const { text, danger, outward, label } = describe(entry);
                        const hint = metaHint(entry);
                        return (
                            <li key={entry.id} className="imcrm-flex imcrm-items-start imcrm-gap-3 imcrm-px-4 imcrm-py-2.5">
                                {danger && (
                                    <ShieldAlert className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-destructive" aria-hidden />
                                )}
                                {outward && (
                                    <Eye className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-[hsl(var(--imcrm-warning-ink))]" aria-hidden />
                                )}
                                <div className="imcrm-min-w-0 imcrm-flex-1">
                                    <p className="imcrm-text-sm imcrm-text-foreground">
                                        <strong className="imcrm-font-medium">
                                            {entry.user_name ?? __('Sistema')}
                                        </strong>{' '}
                                        {__(text)}{' '}
                                        {label !== '' && (
                                            <span className="imcrm-font-medium">«{label}»</span>
                                        )}
                                    </p>
                                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                        {formatDateTimeStr(entry.created_at)}
                                        {hint !== '' ? ` · ${hint}` : ''}
                                    </p>
                                </div>
                                {danger && (
                                    <Badge variant="destructive" className="imcrm-shrink-0">
                                        {__('Borró o quitó')}
                                    </Badge>
                                )}
                                {outward && (
                                    <Badge variant="warning" className="imcrm-shrink-0">
                                        {__('Visible afuera')}
                                    </Badge>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {query.hasNextPage && (
                <Button
                    variant="outline"
                    size="sm"
                    className="imcrm-self-center"
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                >
                    {query.isFetchingNextPage ? __('Cargando…') : __('Ver más')}
                </Button>
            )}
        </section>
    );
}
