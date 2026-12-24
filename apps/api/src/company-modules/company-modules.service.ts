import { Injectable } from '@nestjs/common';
import {
    COMPANY_MODULES,
    readModulesOff,
    type CompanyModule,
    type CompanyModulesResponse,
    type UpdateCompanyModulesInput,
} from '@imagina-base/shared';
import { eq, sql } from 'drizzle-orm';

import { AuditService } from '../audit/audit.service';
import type { Tx } from '../db/client';
import { tenants } from '../db/schema';
import { TenantDb } from '../tenancy/tenant-db.service';

/**
 * v0.1.529 (ADR-S134) — Los módulos que la empresa usa (`tenants.settings.
 * modules_off`: se guarda lo apagado). Es orden, no permiso: ningún endpoint
 * los consulta para rechazar un pedido; la app los lee de la membresía
 * (`/auth/me`) para saber qué mostrar.
 */
@Injectable()
export class CompanyModulesService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly audit: AuditService,
    ) {}

    get(tenantId: number): Promise<CompanyModulesResponse> {
        return this.tenantDb.withTenant(tenantId, (tx) => this.read(tx, tenantId));
    }

    private async read(tx: Tx, tenantId: number): Promise<CompanyModulesResponse> {
        const [row] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
        return { off: readModulesOff((row?.settings as Record<string, unknown> | null)?.modules_off), usage: await this.usage(tx, tenantId) };
    }

    /**
     * Cuánto hay EN USO de cada módulo (lo publicado, lo activo): es lo que la
     * pantalla avisa antes de apagarlo. Lo de una lista en la papelera no cuenta.
     */
    private async usage(tx: Tx, tenantId: number): Promise<CompanyModulesResponse['usage']> {
        const onLiveList = (table: string, extra: string) =>
            sql`(SELECT count(*)::int FROM ${sql.identifier(table)} x JOIN lists l ON l.id = x.list_id AND l.deleted_at IS NULL WHERE x.tenant_id = ${tenantId} AND ${sql.raw(extra)})`;
        const res = await tx.execute<Partial<Record<CompanyModule, number>>>(sql`
            SELECT
                (SELECT count(*)::int FROM dashboards WHERE tenant_id = ${tenantId} AND deleted_at IS NULL) AS dashboards,
                ${onLiveList('automations', 'x.is_active AND x.deleted_at IS NULL')} AS automations,
                ${onLiveList('document_templates', 'TRUE')} AS documents,
                (SELECT count(*)::int FROM signature_requests WHERE tenant_id = ${tenantId} AND status = 'pending' AND expires_at > now()) AS signatures,
                ${onLiveList('approval_flows', 'x.is_active')} AS approvals,
                ${onLiveList('forms', 'x.enabled')} AS forms,
                ${onLiveList('booking_pages', 'x.enabled')} AS booking,
                ${onLiveList('shops', 'x.enabled')} AS shop,
                (SELECT count(*)::int FROM lists WHERE tenant_id = ${tenantId} AND deleted_at IS NULL AND settings -> 'portal' ->> 'enabled' = 'true') AS portal,
                (SELECT count(*)::int FROM contact_widgets WHERE tenant_id = ${tenantId} AND enabled) AS widgets,
                ${onLiveList('helpdesk_mailboxes', 'x.enabled')} AS helpdesk,
                (SELECT count(*)::int FROM ai_agents WHERE tenant_id = ${tenantId} AND is_active) AS agents
        `);
        const row = res.rows[0] ?? {};
        const out: CompanyModulesResponse['usage'] = {};
        for (const key of COMPANY_MODULES) {
            const n = row[key];
            if (typeof n === 'number') out[key] = n;
        }
        return out;
    }

    async update(tenantId: number, input: UpdateCompanyModulesInput, actorId: number | null): Promise<CompanyModulesResponse> {
        const off = readModulesOff(input.off);
        const { before, state } = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).for('update');
            await tx
                .update(tenants)
                .set({
                    settings:
                        off.length === 0
                            ? sql`coalesce(${tenants.settings}, '{}'::jsonb) - 'modules_off'`
                            : sql`coalesce(${tenants.settings}, '{}'::jsonb) || jsonb_build_object('modules_off', ${JSON.stringify(off)}::jsonb)`,
                })
                .where(eq(tenants.id, tenantId));
            return { before: readModulesOff((row?.settings as Record<string, unknown> | null)?.modules_off), state: await this.read(tx, tenantId) };
        });
        const turnedOff = off.filter((k) => !before.includes(k));
        const turnedOn = before.filter((k) => !off.includes(k));
        if (turnedOff.length > 0 || turnedOn.length > 0) {
            await this.audit.log({
                tenantId,
                userId: actorId,
                action: 'workspace.modules_change',
                targetType: 'workspace',
                targetLabel: '',
                meta: { off: turnedOff, on: turnedOn },
            });
        }
        return state;
    }
}
