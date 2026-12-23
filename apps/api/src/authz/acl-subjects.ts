import { effectiveCapabilities, readDisabledModules, type Role } from '@imagina-base/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { customRoles, memberships, plans, teamMembers, tenants, users } from '../db/schema';
import type { AclSubject } from '../lists/list-acl';

/**
 * OTRA persona de la empresa como sujeto del ACL, con su acceso de HOY: su rol,
 * sus equipos y sus capacidades efectivas (las del rol propio, si el plan lo
 * incluye). Es lo mismo que el TenantGuard arma para quien hace el pedido; aquí
 * se usa cuando la pregunta es por alguien más: quien compartió un registro con
 * un invitado (`guest-shares`) o a quien se le están revisando los accesos.
 * No trae los registros sueltos de un invitado (`loadGuestShares`).
 */
export interface MemberSubject extends AclSubject {
    /** Su cuenta está desactivada: no puede entrar. */
    disabled: boolean;
}

export async function loadAclSubjects(tx: Tx, tenantId: number, userIds: ReadonlyArray<number | null>): Promise<Map<number, MemberSubject>> {
    const ids = [...new Set(userIds)].filter((n): n is number => n !== null && n > 0);
    if (ids.length === 0) return new Map();
    const people = await tx
        .select({
            userId: memberships.userId,
            role: memberships.role,
            customRoleId: memberships.customRoleId,
            customCaps: customRoles.capabilities,
            disabledAt: users.disabledAt,
            disabledModules: plans.disabledModules,
            teamIds: sql<string[] | null>`(SELECT array_agg(tm.team_id) FROM ${teamMembers} tm WHERE tm.user_id = ${memberships.userId} AND tm.tenant_id = ${memberships.tenantId})`,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
        .leftJoin(plans, eq(plans.slug, tenants.plan))
        .leftJoin(customRoles, and(eq(customRoles.id, memberships.customRoleId), eq(customRoles.tenantId, memberships.tenantId)))
        .where(and(eq(memberships.tenantId, tenantId), inArray(memberships.userId, ids)));
    const out = new Map<number, MemberSubject>();
    for (const p of people) {
        // Igual que el TenantGuard: el rol propio vale si el plan lo incluye.
        const caps = p.customRoleId && Array.isArray(p.customCaps) && !readDisabledModules(p.disabledModules).includes('custom_roles') ? p.customCaps : null;
        out.set(p.userId, {
            userId: p.userId,
            role: p.role as Role,
            teamIds: (p.teamIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
            customRoleId: caps ? p.customRoleId : null,
            capabilities: effectiveCapabilities(p.role, caps),
            disabled: p.disabledAt !== null,
        });
    }
    return out;
}
