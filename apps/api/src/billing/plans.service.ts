import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
    PLAN_LIMITS,
    readDisabledModules,
    type Currency,
    type CreatePlanInput,
    type PlanLimits,
    type PlanModule,
    type PlanPrice,
    type PlatformPlan,
    type UpdatePlanInput,
} from '@imagina-base/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/client';
import { plans, tenants } from '../db/schema';

const UNLIMITED: PlanLimits = {
    max_records: null,
    max_users: null,
    max_automations: null,
    max_storage_mb: null,
    max_emails_month: null,
    max_ai_requests_month: null,
    max_guests: null,
};

/**
 * Planes de suscripción (ADR-S15 F3). La fuente viva de los límites es la tabla
 * `plans` (editable por el operador); `PLAN_LIMITS` queda como fallback de los
 * built-in. Corre sobre la conexión base (config global, sin scope de tenant).
 * Cachea 30s para no pegarle a la DB en el hot path (`assertCanCreateRecord`).
 */
@Injectable()
export class PlansService {
    private cache: { at: number; map: Map<string, PlanLimits>; list: PlatformPlan[]; modules: Map<string, PlanModule[]> } | null = null;
    private readonly ttlMs = 30_000;

    constructor(@Inject(DRIZZLE) private readonly db: Db) {}

    private async load(): Promise<{ map: Map<string, PlanLimits>; list: PlatformPlan[]; modules: Map<string, PlanModule[]> }> {
        if (this.cache && Date.now() - this.cache.at < this.ttlMs) return this.cache;
        const rows = await this.db.select().from(plans).orderBy(asc(plans.position), asc(plans.slug));
        const list: PlatformPlan[] = rows.map((r) => ({
            slug: r.slug,
            name: r.name,
            max_records: r.maxRecords,
            max_users: r.maxUsers,
            max_automations: r.maxAutomations,
            max_storage_mb: r.maxStorageMb,
            max_emails_month: r.maxEmailsMonth,
            max_ai_requests_month: r.maxAiRequestsMonth,
            max_guests: r.maxGuests,
            price_usd: r.priceUsd,
            price_cop: r.priceCop,
            agency_included_clients: r.agencyIncludedClients,
            agency_extra_usd: r.agencyExtraUsd,
            agency_extra_cop: r.agencyExtraCop,
            is_active: r.isActive,
            position: r.position,
            disabled_modules: readDisabledModules(r.disabledModules),
        }));
        const map = new Map<string, PlanLimits>(
            list.map((p) => [
                p.slug,
                {
                    max_records: p.max_records,
                    max_users: p.max_users,
                    max_automations: p.max_automations,
                    max_storage_mb: p.max_storage_mb,
                    max_emails_month: p.max_emails_month,
                    max_ai_requests_month: p.max_ai_requests_month,
                    max_guests: p.max_guests,
                },
            ]),
        );
        const modules = new Map<string, PlanModule[]>(list.map((p) => [p.slug, p.disabled_modules as PlanModule[]]));
        this.cache = { at: Date.now(), map, list, modules };
        return this.cache;
    }

    private invalidate(): void {
        this.cache = null;
    }

    async list(): Promise<PlatformPlan[]> {
        return (await this.load()).list;
    }

    /**
     * v0.1.338 (ADR-S87) — Los módulos que un plan NO incluye (cacheado: lo
     * consulta el `TenantGuard` en cada pedido). Un plan desconocido no
     * desactiva nada.
     */
    async disabledModules(slug: string): Promise<PlanModule[]> {
        return (await this.load()).modules.get(slug) ?? [];
    }

    async exists(slug: string): Promise<boolean> {
        return (await this.load()).map.has(slug);
    }

    /** El nombre que ve la gente («Prueba»), no el identificador interno («trial»). */
    async label(slug: string): Promise<string> {
        return (await this.load()).list.find((p) => p.slug === slug)?.name ?? slug;
    }

    /** Límites de un plan: DB → fallback built-in → ilimitado si es desconocido. */
    async limits(slug: string): Promise<PlanLimits> {
        const fromDb = (await this.load()).map.get(slug);
        if (fromDb) return fromDb;
        return (PLAN_LIMITS as Record<string, PlanLimits>)[slug] ?? UNLIMITED;
    }

    /**
     * Planes vendibles self-serve (activos y con precio en al menos una moneda),
     * para el checkout (ADR-S12). La lista es dinámica: un plan custom aparece
     * apenas el operador le pone precio.
     */
    async sellablePlans(): Promise<PlanPrice[]> {
        return (await this.load()).list
            .filter((p) => p.is_active && (p.price_usd !== null || p.price_cop !== null))
            .map((p) => ({
                slug: p.slug,
                name: p.name,
                usd: p.price_usd,
                cop: p.price_cop,
                disabled_modules: p.disabled_modules,
                max_users: p.max_users,
                max_records: p.max_records,
            }));
    }

    /** v0.1.454 — Un plan por su slug (o null si no existe). */
    async find(slug: string): Promise<PlatformPlan | null> {
        return (await this.load()).list.find((p) => p.slug === slug) ?? null;
    }

    /** Precio de un plan en una moneda, o `null` si no es vendible con ella. */
    async priceFor(slug: string, currency: Currency): Promise<number | null> {
        const plan = (await this.load()).list.find((p) => p.slug === slug);
        if (!plan || !plan.is_active) return null;
        return currency === 'USD' ? plan.price_usd : plan.price_cop;
    }

    async create(input: CreatePlanInput): Promise<PlatformPlan> {
        const [dup] = await this.db.select({ slug: plans.slug }).from(plans).where(eq(plans.slug, input.slug)).limit(1);
        if (dup) {
            throw new ConflictException({ code: 'plan_exists', message: `Ya existe un plan '${input.slug}'`, data: { status: 409, errors: { slug: 'Ya existe' } } });
        }
        const posRows = await this.db.select({ n: sql<number>`coalesce(max(${plans.position}), -1)::int` }).from(plans);
        await this.db.insert(plans).values({
            slug: input.slug,
            name: input.name,
            maxRecords: input.max_records,
            maxUsers: input.max_users,
            maxAutomations: input.max_automations,
            maxStorageMb: input.max_storage_mb,
            maxEmailsMonth: input.max_emails_month,
            maxAiRequestsMonth: input.max_ai_requests_month,
            maxGuests: input.max_guests,
            priceUsd: input.price_usd,
            priceCop: input.price_cop,
            agencyIncludedClients: input.agency_included_clients,
            agencyExtraUsd: input.agency_extra_usd,
            agencyExtraCop: input.agency_extra_cop,
            isActive: input.is_active,
            disabledModules: readDisabledModules(input.disabled_modules ?? []),
            position: (posRows[0]?.n ?? -1) + 1,
        });
        this.invalidate();
        return this.get(input.slug);
    }

    async update(slug: string, input: UpdatePlanInput): Promise<PlatformPlan> {
        const changes: Partial<typeof plans.$inferInsert> = { updatedAt: sql`now()` as unknown as Date };
        if (input.name !== undefined) changes.name = input.name;
        if (input.max_records !== undefined) changes.maxRecords = input.max_records;
        if (input.max_users !== undefined) changes.maxUsers = input.max_users;
        if (input.max_automations !== undefined) changes.maxAutomations = input.max_automations;
        if (input.max_storage_mb !== undefined) changes.maxStorageMb = input.max_storage_mb;
        if (input.max_emails_month !== undefined) changes.maxEmailsMonth = input.max_emails_month;
        if (input.max_ai_requests_month !== undefined) changes.maxAiRequestsMonth = input.max_ai_requests_month;
        if (input.max_guests !== undefined) changes.maxGuests = input.max_guests;
        if (input.price_usd !== undefined) changes.priceUsd = input.price_usd;
        if (input.price_cop !== undefined) changes.priceCop = input.price_cop;
        if (input.agency_included_clients !== undefined) changes.agencyIncludedClients = input.agency_included_clients;
        if (input.agency_extra_usd !== undefined) changes.agencyExtraUsd = input.agency_extra_usd;
        if (input.agency_extra_cop !== undefined) changes.agencyExtraCop = input.agency_extra_cop;
        if (input.is_active !== undefined) changes.isActive = input.is_active;
        if (input.disabled_modules !== undefined) changes.disabledModules = readDisabledModules(input.disabled_modules);
        const res = await this.db.update(plans).set(changes).where(eq(plans.slug, slug)).returning();
        if (res.length === 0) {
            throw new NotFoundException({ code: 'plan_not_found', message: `Plan '${slug}' no existe`, data: { status: 404 } });
        }
        this.invalidate();
        return this.get(slug);
    }

    /** Borra un plan. Rechaza si alguna empresa lo usa (evita huérfanos). */
    async remove(slug: string): Promise<void> {
        const useRows = await this.db.select({ n: sql<number>`count(*)::int` }).from(tenants).where(eq(tenants.plan, slug));
        const inUse = useRows[0]?.n ?? 0;
        if (inUse > 0) {
            throw new ConflictException({ code: 'plan_in_use', message: `El plan '${slug}' lo usan ${inUse} empresas; reasígnalas antes de borrarlo`, data: { status: 409 } });
        }
        const res = await this.db.delete(plans).where(eq(plans.slug, slug)).returning();
        if (res.length === 0) {
            throw new NotFoundException({ code: 'plan_not_found', message: `Plan '${slug}' no existe`, data: { status: 404 } });
        }
        this.invalidate();
    }

    private async get(slug: string): Promise<PlatformPlan> {
        const found = (await this.load()).list.find((p) => p.slug === slug);
        if (!found) throw new NotFoundException({ code: 'plan_not_found', message: `Plan '${slug}' no existe`, data: { status: 404 } });
        return found;
    }
}
