import { ACCESS_IDLE_DAYS, ACCESS_ROLE_LABELS, type AccessPerson, type AccessPersonState, type Role } from '@imagina-base/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { customRoles, memberships, teamMembers, teams, users } from '../db/schema';
import { memberDisplayName } from '../tenancy/member-names';

/** Los roles de quien trabaja en la empresa (los invitados y los clientes del portal, aparte). */
export const STAFF: readonly Role[] = ['admin', 'manager', 'agent', 'viewer'];

export interface PersonRow extends AccessPerson {
    custom_role_id: number | null;
}

/** Las personas de la empresa con esos roles (o esos ids), con su estado y su última entrada. */
export async function loadPeople(tx: Tx, tenantId: number, pick: { roles?: readonly Role[]; ids?: readonly number[] }): Promise<PersonRow[]> {
    const rows = await tx
        .select({
            userId: memberships.userId,
            name: memberDisplayName,
            email: users.email,
            role: memberships.role,
            customRoleId: memberships.customRoleId,
            customRoleName: customRoles.name,
            invitedAt: users.invitedAt,
            disabledAt: users.disabledAt,
            joinedAt: memberships.joinedAt,
            viaAgency: memberships.viaAgency,
            lastSeenAt: memberships.lastSeenAt,
            seenSince: memberships.seenSince,
            teams: sql<Array<{ id: number; name: string }> | null>`(
                SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) ORDER BY lower(t.name))
                FROM ${teamMembers} tm JOIN ${teams} t ON t.id = tm.team_id AND t.tenant_id = tm.tenant_id
                WHERE tm.user_id = ${memberships.userId} AND tm.tenant_id = ${memberships.tenantId})`,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .leftJoin(customRoles, and(eq(customRoles.id, memberships.customRoleId), eq(customRoles.tenantId, memberships.tenantId)))
        .where(
            and(
                eq(memberships.tenantId, tenantId),
                pick.roles ? inArray(memberships.role, [...pick.roles]) : undefined,
                pick.ids ? inArray(memberships.userId, pick.ids.length > 0 ? [...pick.ids] : [0]) : undefined,
            ),
        );
    return rows
        .map((r): PersonRow => {
            const state: AccessPersonState = r.disabledAt !== null ? 'disabled' : r.invitedAt !== null ? 'pending' : r.joinedAt === null ? 'not_joined' : 'active';
            return {
                user_id: r.userId,
                name: r.name?.trim() || r.email,
                email: r.email,
                role: r.role as Role,
                role_name: r.customRoleName ?? ACCESS_ROLE_LABELS[r.role as Role],
                custom_role_id: r.customRoleId,
                teams: r.teams ?? [],
                state,
                via_agency: r.viaAgency,
                last_seen_at: r.lastSeenAt?.toISOString() ?? null,
                seen_since: r.seenSince.toISOString(),
                idle: isIdle(r.lastSeenAt ?? r.seenSince),
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }) || a.user_id - b.user_id);
}

export function isIdle(when: Date, now = Date.now()): boolean {
    return now - when.getTime() > ACCESS_IDLE_DAYS * 86_400_000;
}

/** «José» se encuentra escribiendo «jose». */
export function foldText(text: string): string {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Todas las palabras de la búsqueda aparecen en alguno de los textos. */
export function matchesText(q: string | undefined, ...texts: string[]): boolean {
    const words = foldText(q ?? '').split(/\s+/).filter(Boolean);
    if (words.length === 0) return true;
    const hay = foldText(texts.join(' '));
    return words.every((w) => hay.includes(w));
}
