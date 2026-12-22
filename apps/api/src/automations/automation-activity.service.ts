import { Injectable, NotFoundException } from '@nestjs/common';
import {
    AUTOMATION_ACTIVITY_DAYS,
    AUTOMATION_ACTIVITY_MAX_RUNS,
    AUTOMATION_VERSIONS_KEPT,
    flowShape,
    type AutomationActivity,
} from '@imagina-base/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { automations, automationVersions } from '../db/schema';
import { ListsService } from '../lists/lists.service';
import { TenantDb } from '../tenancy/tenant-db.service';

/**
 * v0.1.522 — «Actividad» del editor: cuántas corridas pasaron por cada paso y
 * por cada rama en los últimos días. Sale del registro que ya guarda cada
 * corrida (`actions_log`, con la ruta del paso): no hay contadores aparte.
 *
 * Una ruta («2.then.0») sólo significa lo mismo mientras el flujo tenga los
 * mismos pasos en los mismos lugares: se cuenta desde la versión en que quedó
 * con la forma de ahora.
 */
@Injectable()
export class AutomationActivityService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly lists: ListsService,
    ) {}

    async activity(tenantId: number, listIdOrSlug: string, id: number): Promise<AutomationActivity> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [auto] = await tx
                .select({ id: automations.id, actions: automations.actions, updatedAt: automations.updatedAt })
                .from(automations)
                .where(and(eq(automations.tenantId, tenantId), eq(automations.id, id), eq(automations.listId, list.id), isNull(automations.deletedAt)))
                .limit(1);
            if (!auto) throw new NotFoundException({ code: 'automation_not_found', message: 'La automatización no existe.' });
            const shape = flowShape(auto.actions);
            const versions = await tx
                .select({ actions: automationVersions.actions, createdAt: automationVersions.createdAt })
                .from(automationVersions)
                .where(and(eq(automationVersions.tenantId, tenantId), eq(automationVersions.automationId, id)))
                .orderBy(desc(automationVersions.id));
            const oldest = new Date(Date.now() - AUTOMATION_ACTIVITY_DAYS * 86_400_000);
            // La primera de las versiones seguidas que ya tenían la forma de ahora.
            const other = versions.findIndex((v) => flowShape(v.actions) !== shape);
            const from =
                other > 0
                    ? versions[other - 1]!.createdAt
                    : other === 0
                      ? auto.updatedAt
                      : // Se guardan las últimas 50: con el historial lleno, lo anterior no se sabe.
                        versions.length >= AUTOMATION_VERSIONS_KEPT
                        ? versions[versions.length - 1]!.createdAt
                        : oldest;
            const since = from > oldest ? from : oldest;

            const runs = sql`
                select id, status, actions_log from automation_runs
                where tenant_id = ${tenantId} and automation_id = ${id} and created_at >= ${since.toISOString()}::timestamptz
                order by id desc limit ${AUTOMATION_ACTIVITY_MAX_RUNS}`;
            const [totals] = (
                await tx.execute<{ runs: number; failed: number; waiting: number }>(sql`
                    select count(*)::int as runs,
                           (count(*) filter (where status in ('failed', 'with_errors')))::int as failed,
                           (count(*) filter (where status = 'waiting'))::int as waiting
                    from (${runs}) r`)
            ).rows;
            // Primero por corrida y paso (un paso con reintentos deja varias entradas), después por paso.
            const steps = (
                await tx.execute<{ path: string; runs: number; ok: number; failed: number; skipped: number; waiting: number }>(sql`
                    select path,
                           count(*)::int as runs,
                           (count(*) filter (where not bad and good))::int as ok,
                           (count(*) filter (where bad))::int as failed,
                           (count(*) filter (where not bad and not good))::int as skipped,
                           (count(*) filter (where waits))::int as waiting
                    from (
                        select r.id, e.v->'details'->>'path' as path,
                               bool_or(e.v->>'status' = 'failed') as bad,
                               bool_or(e.v->>'status' = 'success') as good,
                               bool_or(r.status = 'waiting' and e.n = jsonb_array_length(r.actions_log)) as waits
                        from (${runs}) r
                        cross join lateral jsonb_array_elements(r.actions_log) with ordinality as e(v, n)
                        where jsonb_typeof(r.actions_log) = 'array' and e.v->'details'->>'path' is not null
                        group by r.id, e.v->'details'->>'path'
                    ) x
                    group by path`)
            ).rows;
            const branches = (
                await tx.execute<{ path: string; branch: string; runs: number }>(sql`
                    select e.v->'details'->>'path' as path, e.v->'details'->>'branch' as branch, count(distinct r.id)::int as runs
                    from (${runs}) r
                    cross join lateral jsonb_array_elements(r.actions_log) as e(v)
                    where jsonb_typeof(r.actions_log) = 'array' and e.v->'details'->>'branch' is not null and e.v->>'action' in ('if_else', 'switch')
                    group by 1, 2`)
            ).rows;
            const n = Number(totals?.runs ?? 0);
            return {
                days: AUTOMATION_ACTIVITY_DAYS,
                since: since.toISOString(),
                shape,
                runs: n,
                failed: Number(totals?.failed ?? 0),
                waiting: Number(totals?.waiting ?? 0),
                truncated: n >= AUTOMATION_ACTIVITY_MAX_RUNS,
                steps: Object.fromEntries(
                    steps.map((s) => [s.path, { runs: Number(s.runs), ok: Number(s.ok), failed: Number(s.failed), skipped: Number(s.skipped), waiting: Number(s.waiting) }]),
                ),
                branches: Object.fromEntries(branches.map((b) => [`${b.path}.${b.branch}`, Number(b.runs)])),
            };
        });
    }
}
