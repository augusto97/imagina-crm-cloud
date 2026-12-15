import { describe, expect, it } from 'vitest';
import type { PlanPrice } from './payment';
import { planLimitFromErrors, plansUnlocking, upgradeRequestSchema } from './plan-upgrade';

const plan = (slug: string, cop: number | null, extra: Partial<PlanPrice> = {}): PlanPrice => ({
    slug,
    name: slug,
    usd: cop === null ? null : cop / 4000,
    cop,
    disabled_modules: [],
    max_users: 3,
    max_records: 1000,
    ...extra,
});

const PLANS: PlanPrice[] = [
    plan('pro', 200_000, { max_users: null, max_records: null }),
    plan('basico', 50_000, { disabled_modules: ['ai', 'portal'], max_users: 3, max_records: 1000 }),
    plan('equipo', 100_000, { disabled_modules: ['portal'], max_users: 10, max_records: 20_000 }),
    plan('gratis', null, { usd: null, disabled_modules: ['ai', 'portal', 'automations'] }),
];

describe('plansUnlocking (I13)', () => {
    it('con un módulo: sólo los planes que lo incluyen, sin el actual, del más barato al más caro', () => {
        expect(plansUnlocking(PLANS, { module: 'ai' }, 'basico').map((p) => p.slug)).toEqual(['equipo', 'pro']);
        expect(plansUnlocking(PLANS, { module: 'portal' }, 'basico').map((p) => p.slug)).toEqual(['pro']);
    });

    it('con un límite de registros o usuarios: los que dan más que el actual (null = ilimitado)', () => {
        expect(plansUnlocking(PLANS, { limit: 'records' }, 'equipo').map((p) => p.slug)).toEqual(['pro']);
        expect(plansUnlocking(PLANS, { limit: 'users' }, 'basico').map((p) => p.slug)).toEqual(['equipo', 'pro']);
        // Ya en el ilimitado: no hay a dónde subir.
        expect(plansUnlocking(PLANS, { limit: 'records' }, 'pro')).toEqual([]);
    });

    it('sin precio no se ofrece; sin saber el plan actual, todos los que tienen precio', () => {
        expect(plansUnlocking(PLANS, {}, null).map((p) => p.slug)).toEqual(['basico', 'equipo', 'pro']);
    });
});

describe('planLimitFromErrors', () => {
    it('lee el límite que manda el API en data.errors.plan', () => {
        expect(planLimitFromErrors({ plan: 'límite de registros' })).toBe('records');
        expect(planLimitFromErrors({ plan: 'límite de usuarios' })).toBe('users');
        expect(planLimitFromErrors({ plan: 'límite de automatizaciones' })).toBe('automations');
        expect(planLimitFromErrors({ limit: 'max_guests' })).toBeNull();
        expect(planLimitFromErrors(undefined)).toBeNull();
    });
});

describe('upgradeRequestSchema', () => {
    it('acepta un módulo conocido o un límite, y rechaza lo demás', () => {
        expect(upgradeRequestSchema.safeParse({ module: 'ai' }).success).toBe(true);
        expect(upgradeRequestSchema.safeParse({ limit: 'records' }).success).toBe(true);
        expect(upgradeRequestSchema.safeParse({}).success).toBe(true);
        expect(upgradeRequestSchema.safeParse({ module: 'nada' }).success).toBe(false);
        expect(upgradeRequestSchema.safeParse({ extra: 1 }).success).toBe(false);
    });
});
