import { z } from 'zod';
import { emailSchema } from './auth';
import { billingStatusSchema, planSchema, usageSchema, type BillingStatus, type Plan } from './billing';
import { idSchema, partialPatch } from './common';
import { agencySettingsSchema } from './agency';
import { billingPolicySchema, disabledModulesSchema, tenantAccessSchema } from './plan-access';
import { storedSignupAttributionSchema } from './signup-attribution';

/**
 * Consola de PLATAFORMA (operador SaaS / superadmin). A diferencia del resto
 * del API —acotado a un tenant por RLS— estos endpoints ven TODAS las empresas
 * (tenants) para gestionarlas: plan, estado (suspensión/impago), uso y alta.
 * Gateado por `SuperadminGuard` (allowlist `PLATFORM_SUPERADMINS`), nunca por
 * la matriz de capabilities por workspace.
 */

/** Owner de un tenant (primer admin) — para identificar al cliente. */
export const platformOwnerSchema = z.object({
    id: z.number().int(),
    name: z.string(),
    email: z.string(),
});
export type PlatformOwner = z.infer<typeof platformOwnerSchema>;

/** Una empresa (tenant) vista por el operador. */
export const platformTenantSchema = z.object({
    id: z.number().int(),
    slug: z.string(),
    name: z.string(),
    plan: planSchema,
    status: billingStatusSchema,
    read_only: z.boolean(),
    /** Archivada por el operador (deja de operar, oculta por defecto). */
    archived: z.boolean(),
    /** Fecha 'paga hasta' (ISO) o null si no tiene vencimiento. */
    subscription_ends_at: z.string().nullable(),
    /** v0.1.250 — hasta cuándo pagó por la app (Mercado Pago/PayPal). */
    paid_until: z.string().nullable().default(null),
    created_at: z.string(),
    owner: platformOwnerSchema.nullable(),
    usage: usageSchema,
    /** v0.1.331 — de dónde vino el alta (null = la creó el operador o es anterior). */
    signup_source: storedSignupAttributionSchema.nullable().default(null),
    /** v0.1.338 — fin de la prueba (null = no vence o no está en prueba). */
    trial_ends_at: z.string().nullable().default(null),
    /** v0.1.338 — acceso efectivo: completo, sólo lectura o pausada (y por qué). */
    access: tenantAccessSchema.optional(),
    /** v0.1.338 — pasó a prueba por no renovar: de qué plan venía y cuándo. */
    lapsed_from: z.object({ plan: z.string(), at: z.string() }).nullable().default(null),
    /** v0.1.449 (ADR-S108) — la empresa es una agencia. */
    is_agency: z.boolean().default(false),
    /** v0.1.449 — sus ajustes de agencia (sólo si es agencia). */
    agency_settings: agencySettingsSchema.nullable().default(null),
    /** v0.1.449 — cuántas empresas cliente tiene (sólo si es agencia). */
    agency_clients: z.number().int().nullable().default(null),
    /**
     * v0.1.454 — de esas, cuántas se le cobran a la agencia (sin las pausadas
     * por ella): la cuenta de las empresas extra de su plan.
     */
    agency_billed_clients: z.number().int().nullable().default(null),
    /** v0.1.449 — la agencia de la que es cliente. */
    agency: z.object({ id: z.number().int(), name: z.string() }).nullable().default(null),
    /** v0.1.449 — su agencia la pausó. */
    agency_paused: z.boolean().default(false),
});
export type PlatformTenant = z.infer<typeof platformTenantSchema>;

export interface PlatformTenantsResponse {
    data: PlatformTenant[];
    /** v0.1.115 — la grilla del operador pagina (antes traía TODAS). */
    meta: { total: number; limit: number; offset: number };
}

/** Alta de una empresa nueva + su admin, en un paso (onboarding por el operador). */
export const createTenantSchema = z.object({
    workspace_name: z.string().trim().min(1).max(120),
    admin_email: emailSchema,
    admin_name: z.string().trim().min(1).max(120),
    plan: planSchema.optional(),
});
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

/** Un miembro de una empresa (para el detalle). */
export interface PlatformTenantMember {
    user_id: number;
    name: string;
    email: string;
    role: string;
    disabled: boolean;
    /** v0.1.240 — invitación pendiente (todavía no definió su contraseña). */
    pending?: boolean;
}

/** v0.1.240 — Una empresa a la que pertenece un usuario (consola → Usuarios). */
export const platformUserWorkspaceSchema = z.object({
    tenant_id: z.number().int(),
    name: z.string(),
    slug: z.string(),
    role: z.string(),
    archived: z.boolean(),
});
export type PlatformUserWorkspace = z.infer<typeof platformUserWorkspaceSchema>;

/** Detalle de una empresa: sus datos + miembros + límites del plan. */
export interface PlatformTenantDetail {
    tenant: PlatformTenant;
    members: PlatformTenantMember[];
    limits: {
        max_records: number | null;
        max_users: number | null;
        max_automations: number | null;
        max_storage_mb: number | null;
        max_emails_month: number | null;
        max_ai_requests_month: number | null;
        max_guests?: number | null;
    };
    /** C3 — invitados externos activos. */
    guests?: number;
    /** Correos por el SMTP de la plataforma en el mes en curso (ADR-S18). */
    emails_month?: number;
    /** La empresa tiene SMTP propio → no consume la cuota de correo. */
    own_smtp?: boolean;
    /** Pedidos al asistente IA con la clave de plataforma en el mes (ADR-S21). */
    ai_requests_month?: number;
    /** La empresa tiene clave IA propia → no consume la cuota. */
    own_ai_key?: boolean;
}

/**
 * Edición de una empresa desde la consola (mínimo un campo). Cubre cambio de
 * plan/estado, renombre, archivar/desarchivar y la fecha 'paga hasta'
 * (`subscription_ends_at`: ISO para fijarla, `null` para quitarla). Fijar
 * `status: active` + una fecha = suscripción manual.
 */
export const updateTenantSchema = z
    .object({
        name: z.string().trim().min(1).max(120).optional(),
        plan: planSchema.optional(),
        status: billingStatusSchema.optional(),
        archived: z.boolean().optional(),
        subscription_ends_at: z.string().datetime({ offset: true }).nullable().optional(),
        /** v0.1.338 — fin de la prueba (extender, acortar o `null` = sin fin). */
        trial_ends_at: z.string().datetime({ offset: true }).nullable().optional(),
        /** v0.1.449 (ADR-S108) — marcarla (o no) como agencia. */
        is_agency: z.boolean().optional(),
        /**
         * v0.1.449 — sus ajustes de agencia (plan de los clientes, tope). Se
         * mezclan con los guardados (v0.1.454): lo que no viene, no se toca.
         */
        agency_settings: partialPatch(agencySettingsSchema.partial()).optional(),
        /** v0.1.449 — la agencia de la que pasa a ser cliente (`null` = ninguna). */
        agency_id: z.number().int().positive().nullable().optional(),
    })
    .refine(
        (v) =>
            v.name !== undefined ||
            v.plan !== undefined ||
            v.status !== undefined ||
            v.archived !== undefined ||
            v.subscription_ends_at !== undefined ||
            v.trial_ends_at !== undefined ||
            v.is_agency !== undefined ||
            v.agency_settings !== undefined ||
            v.agency_id !== undefined,
        { message: 'Indica al menos un campo a cambiar' },
    );
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

// ─────────────────────────── Usuarios (F2) ───────────────────────────

/** Un usuario de la plataforma visto por el operador. */
export const platformUserSchema = z.object({
    id: z.number().int(),
    email: z.string(),
    name: z.string(),
    created_at: z.string(),
    /** Cuenta desactivada (login bloqueado + sesiones revocadas). */
    disabled: z.boolean(),
    /** Es superadmin de plataforma (allowlist) — no se puede desactivar. */
    is_superadmin: z.boolean(),
    /** Cantidad de workspaces (memberships) a los que pertenece. */
    workspaces: z.number().int(),
    /** v0.1.240 — invitación pendiente (todavía no definió su contraseña). */
    pending: z.boolean().optional(),
    /** SEC-46 — tiene la verificación en dos pasos activa (el operador puede quitarla). */
    two_factor: z.boolean().optional(),
});
export type PlatformUser = z.infer<typeof platformUserSchema>;

export interface PlatformUsersResponse {
    data: PlatformUser[];
}

/** Alta de usuario por el operador (crea la cuenta + email de invitación). */
export const createPlatformUserSchema = z.object({
    email: emailSchema,
    name: z.string().trim().min(1).max(120),
});
export type CreatePlatformUserInput = z.infer<typeof createPlatformUserSchema>;

/** Editar una cuenta: nombre, email y/o desactivar-reactivar (mínimo un campo). */
export const updatePlatformUserSchema = z
    .object({
        name: z.string().trim().min(1).max(120).optional(),
        email: emailSchema.optional(),
        disabled: z.boolean().optional(),
    })
    .refine((v) => v.name !== undefined || v.email !== undefined || v.disabled !== undefined, {
        message: 'Indica al menos un campo a cambiar',
    });
export type UpdatePlatformUserInput = z.infer<typeof updatePlatformUserSchema>;

// ─────────────────────────── Planes (F3) ───────────────────────────

/**
 * Un plan editable por el operador. `null` en un límite = ilimitado; `null` en
 * un precio = no se vende self-serve en esa moneda (checkout, ADR-S12).
 */
export const platformPlanSchema = z.object({
    slug: z.string(),
    name: z.string(),
    max_records: z.number().int().nullable(),
    max_users: z.number().int().nullable(),
    max_automations: z.number().int().nullable(),
    max_storage_mb: z.number().int().nullable(),
    max_emails_month: z.number().int().nullable(),
    max_ai_requests_month: z.number().int().nullable(),
    /** C3 — tope de invitados externos (no ocupan usuario). */
    max_guests: z.number().int().nullable().default(null),
    price_usd: z.number().int().nullable(),
    price_cop: z.number().int().nullable(),
    /**
     * v0.1.454 — Para una agencia en este plan: cuántas empresas cliente
     * incluye el precio (`null` = todas) y cuánto vale cada extra al mes.
     */
    agency_included_clients: z.number().int().nullable().default(null),
    agency_extra_usd: z.number().int().nullable().default(null),
    agency_extra_cop: z.number().int().nullable().default(null),
    is_active: z.boolean(),
    position: z.number().int(),
    /** v0.1.338 — módulos que el plan NO incluye (vacío = todos). */
    disabled_modules: z.array(z.string()).default([]),
});
export type PlatformPlan = z.infer<typeof platformPlanSchema>;

export interface PlatformPlansResponse {
    data: PlatformPlan[];
}

/** Slug de plan: minúsculas/números/guion-bajo (URL-safe, estable). */
export const planSlugSchema = z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-z0-9_]+$/, 'Sólo minúsculas, números y guion bajo');

const nullableLimit = z.number().int().nonnegative().nullable();
/** Precio de checkout (entero: USD sin centavos, COP sin decimales). `null` = no vendible. */
const nullablePrice = z.number().int().nonnegative().nullable();

/** Alta de un plan nuevo. */
export const createPlanSchema = z.object({
    slug: planSlugSchema,
    name: z.string().trim().min(1).max(60),
    max_records: nullableLimit.prefault(null),
    max_users: nullableLimit.prefault(null),
    max_automations: nullableLimit.prefault(null),
    max_storage_mb: nullableLimit.prefault(null),
    max_emails_month: nullableLimit.prefault(null),
    max_ai_requests_month: nullableLimit.prefault(null),
    max_guests: nullableLimit.prefault(null),
    price_usd: nullablePrice.prefault(null),
    price_cop: nullablePrice.prefault(null),
    agency_included_clients: nullableLimit.prefault(null),
    agency_extra_usd: nullablePrice.prefault(null),
    agency_extra_cop: nullablePrice.prefault(null),
    is_active: z.boolean().default(true),
    disabled_modules: disabledModulesSchema.optional(),
});
export type CreatePlanInput = z.infer<typeof createPlanSchema>;

/** Edición de un plan (nombre / límites / precios / activo). El slug no cambia. */
export const updatePlanSchema = z
    .object({
        name: z.string().trim().min(1).max(60),
        max_records: nullableLimit,
        max_users: nullableLimit,
        max_automations: nullableLimit,
        max_storage_mb: nullableLimit,
        max_emails_month: nullableLimit,
        max_ai_requests_month: nullableLimit,
        max_guests: nullableLimit,
        price_usd: nullablePrice,
        price_cop: nullablePrice,
        agency_included_clients: nullableLimit,
        agency_extra_usd: nullablePrice,
        agency_extra_cop: nullablePrice,
        is_active: z.boolean(),
        disabled_modules: disabledModulesSchema,
    })
    .partial();
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;

// ─────────── Prueba y vencimientos (v0.1.338, ADR-S87) ───────────

/** La política + cuántas empresas en prueba quedaron SIN fecha de fin. */
export const platformBillingPolicyViewSchema = z.object({
    policy: billingPolicySchema,
    /**
     * Empresas en el plan de prueba sin fecha de fin (las de antes de esta
     * versión, o las que el operador dejó sin fin). Sin empresas de un
     * superadmin: la del operador no se pausa.
     */
    trials_without_end: z.number().int(),
    /** Empresas pausadas ahora mismo. */
    locked: z.number().int(),
});
export type PlatformBillingPolicyView = z.infer<typeof platformBillingPolicyViewSchema>;

/** Darles fecha de fin a las pruebas que no la tienen: `days` desde hoy. */
export const applyTrialEndsSchema = z.object({ days: z.number().int().min(1).max(365) });
export type ApplyTrialEndsInput = z.infer<typeof applyTrialEndsSchema>;

// ─────────────── Impersonación de soporte (F5) ───────────────

/** Body para impersonar a un usuario (por su id). */
export const impersonateSchema = z.object({ user_id: idSchema });
export type ImpersonateInput = z.infer<typeof impersonateSchema>;

/** Resultado del alta de impersonación (el token va por cookie, no aquí). */
export interface ImpersonateResult {
    target: { id: number; name: string; email: string };
}

/** Una fila del log de auditoría de impersonación. */
export interface ImpersonationLogEntry {
    id: number;
    actor_name: string;
    actor_email: string;
    target_name: string;
    target_email: string;
    started_at: string;
    expires_at: string;
    ended_at: string | null;
}
export interface ImpersonationLogResponse {
    data: ImpersonationLogEntry[];
}

/** Dashboard del operador: la foto de todo el negocio. */
export interface PlatformStats {
    tenants_total: number;
    /** Cuenta de tenants por estado de facturación. */
    by_status: Record<BillingStatus, number>;
    /** Cuenta de tenants por plan. */
    by_plan: Record<Plan, number>;
    /** Tenants en solo-lectura (impago: past_due/canceled). */
    read_only_tenants: number;
    /** v0.1.338 — pausadas ahora (prueba terminada o plan vencido). */
    locked_tenants?: number;
    /** v0.1.338 — en prueba vigente y cuántas terminan en los próximos 7 días. */
    trials_active?: number;
    trials_ending_7d?: number;
    users_total: number;
    records_total: number;
    /** Altas de empresas en los últimos 30 días. */
    signups_last_30d: number;
    /**
     * v0.1.331 — esas altas por origen (fuente de la campaña, sitio de donde
     * vino o «Directo»), de mayor a menor. Sólo las del registro público.
     */
    signups_by_source: Array<{ source: string; count: number }>;
}
