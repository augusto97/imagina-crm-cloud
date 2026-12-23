import { effectiveCapabilities, type Role } from '@imagina-base/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { tenantDisabledModulesInTx } from '../billing/tenant-access';
import type { Tx } from '../db/client';
import { customRoles, memberships, users } from '../db/schema';
import type { AclSubject } from '../lists/list-acl';

/**
 * v0.1.526 — El acceso VIGENTE de una persona del equipo, para lo que corre
 * fuera de su pedido (un trabajo en segundo plano). Lo resuelve igual que el
 * `TenantGuard`: rol, equipos y rol propio (si el plan lo incluye). `null` si
 * ya no es del equipo, si su cuenta está desactivada o si es una persona de
 * afuera (invitada o cliente del portal).
 */
export async function loadTeamActor(tx: Tx, tenantId: number, userId: number): Promise<(AclSubject & { userId: number; role: Role }) | null> {
    const [r] = await tx
        .select({
            role: memberships.role,
            teamIds: sql<string[] | null>`(SELECT array_agg(tm.team_id) FROM team_members tm WHERE tm.user_id = ${memberships.userId} AND tm.tenant_id = ${memberships.tenantId})`,
            customRoleId: memberships.customRoleId,
            customCaps: customRoles.capabilities,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .leftJoin(customRoles, and(eq(customRoles.id, memberships.customRoleId), eq(customRoles.tenantId, memberships.tenantId)))
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId), isNull(users.disabledAt)))
        .limit(1);
    if (!r || r.role === 'client' || r.role === 'guest') return null;
    let custom = Array.isArray(r.customCaps) ? (r.customCaps as string[]) : null;
    if (custom && (await tenantDisabledModulesInTx(tx, tenantId)).includes('custom_roles')) custom = null;
    return {
        userId,
        role: r.role as Role,
        teamIds: (r.teamIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
        customRoleId: custom ? r.customRoleId : null,
        capabilities: effectiveCapabilities(r.role as Role, custom),
    };
}
