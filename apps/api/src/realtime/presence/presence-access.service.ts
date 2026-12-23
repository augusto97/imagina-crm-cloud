import { Injectable } from '@nestjs/common';
import { effectiveCapabilities, readDisabledModules, type PlanModule, type PresenceTarget, type Role } from '@imagina-base/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { can } from '../../authz/can';
import { AutomationsService } from '../../automations/automations.service';
import { accessColumns, accessOf } from '../../billing/tenant-access';
import { DashboardsService } from '../../dashboards/dashboards.service';
import { memberships, plans, tenants, users } from '../../db/schema';
import { loadGuestShares } from '../../guests/guest-shares';
import type { AclSubject } from '../../lists/list-acl';
import { RecordsService } from '../../records/records.service';
import { memberDisplayName } from '../../tenancy/member-names';
import { TenantDb } from '../../tenancy/tenant-db.service';

/** Con qué permisos mira esta persona lo que tiene abierto. */
export interface PresenceAccess {
    name: string;
    guest: boolean;
    /** A quién puede ver (`null` = a todos: es del equipo). */
    seesUsers: ReadonlySet<number> | null;
    /** Campos que ve (`null` = no aplica). */
    seesFields: ReadonlySet<number> | null;
    /** Campos que puede decir que edita (`null` = no aplica). */
    editsFields: ReadonlySet<number> | null;
    /** Puede editar (la descripción, el tablero, la automatización). */
    canEdit: boolean;
}

/**
 * ADR-S128 — ¿Puede esta persona estar en la presencia de esto? El socket no
 * pasa por el `TenantGuard`: aquí se rehacen sus mismas reglas (membresía viva,
 * rol propio, equipos, agencia, empresa pausada, módulo del plan) y el permiso
 * de lo que se abrió es el de siempre (el ACL del registro, quién maneja el
 * tablero, `manage_automations`). `null` = no, sin decir por qué.
 */
@Injectable()
export class PresenceAccessService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly records: RecordsService,
        private readonly dashboards: DashboardsService,
        private readonly automations: AutomationsService,
    ) {}

    async check(tenantId: number, userId: number, target: PresenceTarget): Promise<PresenceAccess | null> {
        const member = await this.member(tenantId, userId, target);
        if (!member) return null;
        const { actor, name, disabled, readOnly } = member;
        const team = { name, guest: false, seesUsers: null, seesFields: null, editsFields: null, canEdit: !readOnly };
        if (target.type === 'record') {
            const reach = await this.records.reachOf(tenantId, actor, target.list_id, target.record_id);
            if (!reach) return null;
            const guest = actor.role === 'guest';
            // Una persona de afuera no ve al equipo: sólo a quien le compartió
            // ESTE registro (ya sabe quién es). Con la lista entera compartida,
            // a nadie.
            const by = guest ? actor.shares?.get(target.record_id)?.by.userId : undefined;
            return {
                name,
                guest,
                seesUsers: guest ? new Set(by === undefined ? [] : [by]) : null,
                seesFields: reach.sees,
                editsFields: readOnly ? new Set() : reach.edits,
                canEdit: reach.canEdit && !readOnly,
            };
        }
        if (actor.role === 'guest') return null;
        try {
            if (target.type === 'dashboard') {
                if (!can(actor, 'view_dashboards') || !can(actor, 'manage_dashboards')) return null;
                await this.dashboards.assertManageable(tenantId, target.dashboard_id, actor);
                return team;
            }
            if (!can(actor, 'manage_automations') || disabled.includes('automations')) return null;
            await this.automations.get(tenantId, String(target.list_id), target.automation_id);
            return team;
        } catch {
            return null; // no existe o no le toca
        }
    }

    private async member(tenantId: number, userId: number, target: PresenceTarget): Promise<{ actor: AclSubject; name: string; disabled: PlanModule[]; readOnly: boolean } | null> {
        // Como el `TenantGuard`: con el alcance de la PERSONA (su membresía, su rol
        // propio, sus equipos y si sigue en la agencia), no el de la empresa.
        const [m] = await this.tenantDb.withUser(userId, (tx) =>
            tx
                .select({
                    role: memberships.role,
                    name: memberDisplayName,
                    email: users.email,
                    customRoleId: memberships.customRoleId,
                    customCaps: sql<string[] | null>`(SELECT cr.capabilities FROM custom_roles cr WHERE cr.id = ${memberships.customRoleId} AND cr.tenant_id = ${memberships.tenantId})`,
                    teamIds: sql<string[] | null>`(SELECT array_agg(tm.team_id) FROM team_members tm WHERE tm.user_id = ${memberships.userId} AND tm.tenant_id = ${memberships.tenantId})`,
                    viaAgency: memberships.viaAgency,
                    agencyAdmin: sql<boolean>`EXISTS (SELECT 1 FROM memberships am WHERE am.tenant_id = ${tenants.agencyId} AND am.user_id = ${memberships.userId} AND am.role = 'admin')`,
                    disabledModules: plans.disabledModules,
                    ...accessColumns,
                })
                .from(memberships)
                .innerJoin(users, eq(users.id, memberships.userId))
                .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
                .leftJoin(plans, eq(plans.slug, tenants.plan))
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId), isNull(users.disabledAt)))
                .limit(1),
        );
        // El cliente del portal nunca; la empresa pausada tampoco se abre.
        if (!m || m.role === 'client') return null;
        const { state } = accessOf(m);
        if (state === 'locked') return null;
        if (m.viaAgency && m.agencyAdmin !== true) return null;
        const disabled = readDisabledModules(m.disabledModules);
        const caps = m.customRoleId && Array.isArray(m.customCaps) && !disabled.includes('custom_roles') ? m.customCaps : null;
        const shares =
            m.role === 'guest' && target.type === 'record'
                ? (await this.tenantDb.withTenant(tenantId, (tx) => loadGuestShares(tx, tenantId, [userId], target.record_id))).get(userId)
                : undefined;
        return {
            name: m.name?.trim() || m.email.split('@')[0] || '',
            disabled,
            readOnly: state === 'read_only',
            actor: {
                userId,
                role: m.role as Role,
                teamIds: (m.teamIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
                customRoleId: caps ? m.customRoleId : null,
                capabilities: effectiveCapabilities(m.role, caps),
                ...(shares ? { shares } : {}),
            },
        };
    }
}
