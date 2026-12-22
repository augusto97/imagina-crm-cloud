import { Injectable, Logger, Optional } from '@nestjs/common';
import {
    AUTOMATION_USAGE_DAYS,
    type AutomationOverview,
    type AutomationsActiveInput,
    type AutomationsActiveResult,
} from '@imagina-base/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { BillingService } from '../billing/billing.service';
import { automationRuns, automations, lists } from '../db/schema';
import { effectivePermissions, type AclSubject } from '../lists/list-acl';
import { TenantDb } from '../tenancy/tenant-db.service';
import { AutomationsService } from './automations.service';

/**
 * v0.1.521 (E8) — Todas las automatizaciones de la empresa: lo que muestra la
 * pantalla general y pausar o activar varias a la vez. Una automatización corre
 * con toda la lista, así que cada persona ve sólo las de las listas que ve
 * enteras (la misma regla que la página de cada lista).
 */
@Injectable()
export class AutomationOverviewService {
    private readonly logger = new Logger(AutomationOverviewService.name);

    constructor(
        private readonly tenantDb: TenantDb,
        private readonly automationsSvc: AutomationsService,
        @Optional() private readonly billing?: BillingService,
    ) {}

    async overview(tenantId: number, viewer: AclSubject): Promise<AutomationOverview> {
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const rows = await tx
                .select({
                    id: automations.id,
                    listId: automations.listId,
                    name: automations.name,
                    description: automations.description,
                    folder: automations.folder,
                    triggerType: automations.triggerType,
                    actions: automations.actions,
                    isActive: automations.isActive,
                    updatedAt: automations.updatedAt,
                    list: { id: lists.id, name: lists.name, slug: lists.slug, icon: lists.icon, color: lists.color, settings: lists.settings },
                })
                .from(automations)
                .innerJoin(lists, and(eq(lists.id, automations.listId), eq(lists.tenantId, automations.tenantId)))
                .where(and(eq(automations.tenantId, tenantId), isNull(automations.deletedAt), isNull(lists.deletedAt)));
            const active = rows.filter((r) => r.isActive).length;
            const seesWhole = new Map<number, boolean>();
            for (const r of rows) {
                if (seesWhole.has(r.listId)) continue;
                const p = viewer.role === 'admin' ? null : effectivePermissions(r.list.settings, viewer);
                seesWhole.set(r.listId, p === null || (p.view === 'all' && p.fields_hidden.length === 0));
            }
            const mine = rows.filter((r) => seesWhole.get(r.listId));
            const hidden = [...seesWhole.values()].filter((ok) => !ok).length;
            if (mine.length === 0) return { mine, active, hidden, last: [], usage: [], waiting: [] };
            const ids = mine.map((r) => r.id);
            const [last, usage, waiting] = [
                // La última de cada una por el índice (automatización, id): no recorre el historial.
                (
                    await tx.execute<{ automation_id: string; status: string; error: string | null; created_at: Date | string }>(sql`
                        select a.id as automation_id, r.status, r.error, r.created_at
                        from (values ${sql.join(ids.map((id) => sql`(${id}::bigint)`), sql`, `)}) as a(id)
                        join lateral (
                            select status, error, created_at from automation_runs
                            where tenant_id = ${tenantId} and automation_id = a.id
                            order by id desc limit 1
                        ) r on true`)
                ).rows,
                await tx
                    .select({
                        id: automationRuns.automationId,
                        n: sql<number>`count(*)::int`,
                        failed: sql<number>`(count(*) filter (where ${automationRuns.status} in ('failed', 'with_errors')))::int`,
                    })
                    .from(automationRuns)
                    .where(and(eq(automationRuns.tenantId, tenantId), sql`${automationRuns.createdAt} > now() - make_interval(days => ${AUTOMATION_USAGE_DAYS})`))
                    .groupBy(automationRuns.automationId),
                await tx
                    .select({ id: automationRuns.automationId, n: sql<number>`count(*)::int` })
                    .from(automationRuns)
                    .where(and(eq(automationRuns.tenantId, tenantId), eq(automationRuns.status, 'waiting')))
                    .groupBy(automationRuns.automationId),
            ];
            return { mine, active, hidden, last, usage, waiting };
        });
        const lastBy = new Map(out.last.map((r) => [Number(r.automation_id), r]));
        const usageBy = new Map(out.usage.map((r) => [Number(r.id), r]));
        const waitingBy = new Map(out.waiting.map((r) => [Number(r.id), Number(r.n)]));
        const listsBy = new Map(out.mine.map((r) => [r.listId, r.list]));
        return {
            automations: out.mine.map((r) => {
                const l = lastBy.get(r.id);
                const u = usageBy.get(r.id);
                return {
                    id: r.id,
                    list_id: r.listId,
                    name: r.name,
                    description: r.description,
                    folder: r.folder,
                    trigger_type: r.triggerType,
                    action_types: (Array.isArray(r.actions) ? r.actions : []).map((a) => String((a as { type?: unknown }).type ?? '')).filter(Boolean),
                    is_active: r.isActive,
                    updated_at: r.updatedAt.toISOString(),
                    last_run: l ? { status: l.status, error: l.error, at: new Date(l.created_at).toISOString() } : null,
                    waiting_runs: waitingBy.get(r.id) ?? 0,
                    runs: Number(u?.n ?? 0),
                    failed: Number(u?.failed ?? 0),
                };
            }),
            lists: [...listsBy.values()].map((l) => ({ id: l.id, name: l.name, slug: l.slug, icon: l.icon, color: l.color })),
            hidden_lists: out.hidden,
            active: out.active,
            max_active: (await this.billing?.automationLimit(tenantId)) ?? null,
        };
    }

    /**
     * Pausar o activar varias. Cada una pasa por `update` (valida que pueda
     * correr, respeta el tope del plan, deja versión y mueve sus horarios): la
     * que no se puede se informa con su motivo y las demás siguen.
     */
    async setActive(tenantId: number, viewer: AclSubject, input: AutomationsActiveInput, actorId: number | null): Promise<AutomationsActiveResult> {
        const ids = [...new Set(input.ids)];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: automations.id, name: automations.name, listId: automations.listId, isActive: automations.isActive })
                .from(automations)
                .where(and(eq(automations.tenantId, tenantId), inArray(automations.id, ids), isNull(automations.deletedAt))),
        );
        const out: AutomationsActiveResult = { updated: [], failed: [] };
        for (const r of rows) {
            if (r.isActive === input.active) continue;
            try {
                await this.automationsSvc.assertWholeList(tenantId, String(r.listId), viewer);
                await this.automationsSvc.update(tenantId, String(r.listId), r.id, { is_active: input.active }, { actorId });
                out.updated.push(r.id);
            } catch (err) {
                const res = (err as { getResponse?: () => unknown }).getResponse?.() as { message?: unknown } | undefined;
                if (!res) this.logger.warn(`No se pudo ${input.active ? 'activar' : 'pausar'} la automatización ${r.id}: ${String(err)}`);
                out.failed.push({ id: r.id, name: r.name, message: typeof res?.message === 'string' ? res.message : 'No se pudo cambiar.' });
            }
        }
        return out;
    }
}
