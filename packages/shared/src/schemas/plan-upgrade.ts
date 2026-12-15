import { z } from 'zod';
import { planModuleSchema, readDisabledModules, type PlanModule } from './plan-access';
import type { PlanPrice } from './payment';

/**
 * v0.1.505 (I13, addendum de ADR-S87) — Mejorar de plan EN EL MOMENTO.
 *
 * Cuando alguien choca con un módulo que el plan no incluye o con un límite
 * (registros, usuarios, automatizaciones), la app abre una ventana en el lugar
 * con los planes que lo desbloquean y el pago. Si quien choca no administra la
 * empresa, «Pedírselo al administrador» les manda un aviso a los admins.
 */

export const PLAN_LIMIT_KINDS = ['records', 'users', 'automations'] as const;
export type PlanLimitKind = (typeof PLAN_LIMIT_KINDS)[number];

export const PLAN_LIMIT_LABELS: Record<PlanLimitKind, string> = {
    records: 'más registros',
    users: 'más usuarios',
    automations: 'más automatizaciones',
};

/** Qué pide mejorar: un módulo, un límite o (sin nada) el plan en general. */
export const upgradeRequestSchema = z
    .object({
        module: planModuleSchema.optional(),
        limit: z.enum(PLAN_LIMIT_KINDS).optional(),
    })
    .strict();
export type UpgradeRequestInput = z.infer<typeof upgradeRequestSchema>;

export interface UpgradeRequestResult {
    /** A cuántos administradores les quedó el aviso. */
    notified: number;
    /** Ya lo había pedido hoy por lo mismo: no se repite el aviso. */
    already: boolean;
}

/**
 * El límite que tocó un error `plan_limit_reached` del API (viaja en
 * `data.errors.plan` como «límite de registros» / «de usuarios» / «de
 * automatizaciones»). `null` si no es uno de esos.
 */
export function planLimitFromErrors(errors: Record<string, string> | null | undefined): PlanLimitKind | null {
    const v = (errors?.plan ?? '').toLowerCase();
    if (v.includes('registro')) return 'records';
    if (v.includes('usuario')) return 'users';
    if (v.includes('automatizac')) return 'automations';
    return null;
}

/** El precio más bajo que se puede comparar: COP si lo hay, si no USD. */
function sortKey(p: PlanPrice): [number, number] {
    return [p.cop ?? Number.POSITIVE_INFINITY, p.usd ?? Number.POSITIVE_INFINITY];
}

/** `null` = ilimitado; `undefined` = el plan no lo dice (no se puede comparar). */
function moreThan(candidate: number | null | undefined, current: number | null | undefined): boolean {
    if (current === null) return false; // el actual ya es ilimitado
    if (candidate === null) return true;
    if (candidate === undefined || current === undefined) return true;
    return candidate > current;
}

/**
 * Los planes que desbloquean lo que se pidió, del más barato al más caro, sin
 * el plan actual ni los que no tienen precio. Con un módulo: los que lo
 * incluyen. Con un límite de registros o usuarios: los que dan más que el
 * actual. Con automatizaciones (el plan no publica su tope) o sin nada: todos
 * los demás.
 */
export function plansUnlocking(
    plans: readonly PlanPrice[],
    want: { module?: PlanModule | null; limit?: PlanLimitKind | null },
    currentPlan: string | null | undefined,
): PlanPrice[] {
    const current = plans.find((p) => p.slug === currentPlan) ?? null;
    return plans
        .filter((p) => p.slug !== currentPlan && (p.usd !== null || p.cop !== null))
        .filter((p) => {
            if (want.module && readDisabledModules(p.disabled_modules ?? []).includes(want.module)) return false;
            if (want.limit === 'records' && current) return moreThan(p.max_records, current.max_records);
            if (want.limit === 'users' && current) return moreThan(p.max_users, current.max_users);
            return true;
        })
        .sort((a, b) => {
            const [ac, au] = sortKey(a);
            const [bc, bu] = sortKey(b);
            return ac !== bc ? ac - bc : au - bu;
        });
}
