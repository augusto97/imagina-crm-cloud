import { effectiveCapabilities, type MembershipSummary, type SessionUser } from '@imagina-base/shared';
import { setBootData } from '@/lib/boot';

/**
 * Puente sesión-nube → boot del admin. La UI real (`app/admin`) decide qué
 * controles mostrar con `boot.user.capabilities` (mapa `imcrm_*`).
 *
 * v0.1.525 — El mapa sale SIEMPRE de las capacidades efectivas que mandó el
 * servidor (rol propio o base): son las que aplica en cada pedido. Antes, sin
 * rol propio, se armaba aquí otra lista a mano y no coincidía: a un gerente le
 * ofrecía «Nueva lista», «Configurar lista» o «Automatizaciones», y a un agente
 * «Importar», para responderle después que no podía.
 */
export function capsForMembership(membership: MembershipSummary): Record<string, boolean> {
    const caps: Record<string, boolean> = {};
    for (const c of membership.capabilities ?? effectiveCapabilities(membership.role)) caps[`imcrm_${c}`] = true;
    // Admin y gerente miran «como admin» las vistas y el tiempo del equipo.
    if (membership.role === 'admin' || membership.role === 'manager') caps.workspace_admin = true;
    // C3 — invitado de afuera: sólo lo que le compartieron (el servidor decide
    // fila por fila; aquí sólo se ocultan controles).
    if (membership.role === 'guest') caps.guest = true;
    return caps;
}

export function hydrateAdminBoot(user: SessionUser, membership: MembershipSummary | null): void {
    setBootData({
        restRoot: '/api/v1',
        tenantId: membership?.tenant_id ?? null,
        user: {
            id: user.id,
            displayName: user.name || user.email,
            avatar: '',
            capabilities: membership ? capsForMembership(membership) : {},
        },
    });
}
