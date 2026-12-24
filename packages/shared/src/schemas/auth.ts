import { z } from 'zod';
import { captchaProviderSchema } from './captcha';
import { idSchema } from './common';
import { capabilitySchema, roleSchema } from './membership';
import { tenantSlugSchema } from './slug';
import { tenantAccessSchema } from './plan-access';

export const emailSchema = z.string().trim().toLowerCase().email().max(255);
export const passwordSchema = z.string().min(8, 'Mínimo 8 caracteres').max(128);

/** Alta de usuario + su primer workspace (tenant) en un solo paso. */
export const registerInputSchema = z.object({
    email: emailSchema,
    password: passwordSchema,
    name: z.string().trim().min(1).max(120),
    workspace_name: z.string().trim().min(1).max(120),
    /**
     * v0.1.331 — de dónde vino el alta (`utm_*`, `ref`, página anterior;
     * `SignupAttribution`). Viaja tal cual y el servidor lo lee con
     * `parseSignupAttribution`, campo por campo: un valor raro se descarta,
     * nunca hace fallar el registro.
     */
    attribution: z.unknown().optional(),
    /**
     * Anti-robots del alta pública (SEC-46): campo trampa que una persona no
     * ve (`hp`, tiene que llegar vacío), sello firmado de cuándo se abrió la
     * pantalla (`stamp`, de `GET /auth/register/options`) y, si la plataforma
     * cargó llaves de captcha, el token del widget (`captcha_token`).
     */
    hp: z.string().max(200).optional(),
    stamp: z.string().max(200).optional(),
    captcha_token: z.string().max(4096).optional(),
});
export type RegisterInput = z.infer<typeof registerInputSchema>;

/**
 * SEC-46 — Lo que necesita la pantalla de alta antes de mostrarse: si el
 * registro público está abierto, el sello firmado y, si hay llaves de captcha
 * en la plataforma, el proveedor y la llave pública del widget.
 */
export const registerOptionsSchema = z.object({
    open: z.boolean(),
    stamp: z.string(),
    captcha: z
        .object({
            provider: captchaProviderSchema,
            site_key: z.string(),
        })
        .nullable(),
});
export type RegisterOptions = z.infer<typeof registerOptionsSchema>;

export const loginInputSchema = z.object({
    email: emailSchema,
    password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

/** Solicitud de recuperación de contraseña (ADR-S11 email). */
export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/** Reset con el token recibido por email + la nueva contraseña. */
export const resetPasswordSchema = z.object({
    token: z.string().min(16).max(200),
    password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** v0.1.529 — Tema de la app: claro, oscuro o el del dispositivo. */
export const themeModeSchema = z.enum(['light', 'dark', 'system']);
export type ThemeMode = z.infer<typeof themeModeSchema>;

export const sessionUserSchema = z.object({
    id: idSchema,
    email: emailSchema,
    name: z.string(),
    locale: z.string().default('es'),
    /**
     * v0.1.118 — `false` mientras el alta no confirme su casilla. No bloquea
     * el uso de la app (eso mataría la activación): la interfaz avisa y las
     * acciones que mandan correo en nombre del usuario son las que se gatean.
     */
    email_verified: z.boolean().default(true),
    /** v0.1.120 — el segundo factor (TOTP) está activo en esta cuenta. */
    two_factor_enabled: z.boolean().default(false),
    /** v0.1.529 — el tema que eligió para todos sus dispositivos (`null` = no eligió). */
    theme: themeModeSchema.nullable().optional(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const membershipSummarySchema = z.object({
    tenant_id: idSchema,
    tenant_slug: tenantSlugSchema,
    tenant_name: z.string(),
    role: roleSchema,
    /** C2 — rol propio (nombre para mostrar) y capacidades EFECTIVAS en esa empresa. */
    custom_role_id: z.number().int().positive().nullable().optional(),
    custom_role_name: z.string().nullable().optional(),
    capabilities: z.array(capabilitySchema).optional(),
    /**
     * v0.1.338 — acceso de la empresa (la app decide si monta o muestra
     * «cuenta pausada» sin otro pedido) y los módulos que su plan no incluye.
     */
    access: tenantAccessSchema.optional(),
    disabled_modules: z.array(z.string()).optional(),
    /** v0.1.529 (ADR-S134) — los módulos que la empresa eligió no ver (orden, no permiso). */
    modules_off: z.array(z.string()).optional(),
    /** v0.1.449 (ADR-S108) — la empresa es una agencia (administra clientes). */
    is_agency: z.boolean().optional(),
    /** v0.1.449 — la empresa es cliente de esta agencia. */
    agency: z.object({ id: idSchema, name: z.string() }).nullable().optional(),
    /** v0.1.449 — la persona entra a esta empresa como parte de su agencia. */
    via_agency: z.boolean().optional(),
});
export type MembershipSummary = z.infer<typeof membershipSummarySchema>;

/**
 * Respuesta de register/login/me. `token` solo viaja en register/login
 * (clientes Bearer); el SPA usa la cookie httpOnly.
 */
export const authSessionSchema = z.object({
    user: sessionUserSchema,
    memberships: z.array(membershipSummarySchema),
    token: z.string().optional(),
    /**
     * Presente si la sesión es de IMPERSONACIÓN (el operador entró como este
     * usuario para soporte). El front muestra un banner con opción de salir.
     */
    impersonating: z
        .object({ operator_id: idSchema, operator_name: z.string() })
        .optional(),
    /**
     * Superadmin de PLATAFORMA con una sesión que puede usar la consola (abierta
     * con contraseña y sin impersonar). Sólo lo trae `GET /auth/me`: la app lo
     * lee para mostrar «Plataforma» sin sondear `/platform/stats` (que cuenta
     * todos los registros y empresas) en cada arranque.
     */
    is_superadmin: z.boolean().optional(),
    /**
     * Superadmin cuya sesión NO se abrió con contraseña (SEC-24): la consola la
     * rechaza con `reauth_required`. La app cierra la sesión y vuelve al login
     * una vez, como hacía el sondeo.
     */
    platform_reauth: z.boolean().optional(),
    /**
     * SEC-46 — Superadmin que todavía no activó la verificación en dos pasos:
     * la consola de plataforma la exige (`platform_2fa_required`). La app
     * muestra el aviso con el enlace a Ajustes → Seguridad.
     */
    platform_2fa_required: z.boolean().optional(),
});
export type AuthSession = z.infer<typeof authSessionSchema>;

// --- v0.1.116: seguridad de la cuenta ---

/** Cambio de contraseña CON sesión iniciada (distinto del flujo de "olvidé"). */
export const changePasswordSchema = z.object({
    current_password: z.string().min(1),
    new_password: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * SEC-46 — Cambiar la contraseña también desconecta los tokens de acceso
 * (API, MCP) y las conexiones OAuth de la cuenta: quien tuvo la sesión pudo
 * crearse uno. La pantalla dice cuántos se desconectaron.
 */
export const changePasswordResultSchema = z.object({
    revoked_sessions: z.number().int(),
    revoked_tokens: z.number().int().default(0),
});
export type ChangePasswordResult = z.infer<typeof changePasswordResultSchema>;

/**
 * SEC-46 — Confirmar con la contraseña actual una acción sensible con la
 * sesión ya abierta (empezar el 2FA, códigos de respaldo nuevos, cerrar las
 * demás sesiones): con una sesión robada sola no alcanza.
 */
export const confirmPasswordSchema = z.object({ password: z.string().min(1).max(128) });
export type ConfirmPasswordInput = z.infer<typeof confirmPasswordSchema>;

/**
 * Sesión activa del usuario ("Dispositivos"). El `id` es un hash del token:
 * el token es la credencial y NUNCA sale del servidor.
 */
export const activeSessionSchema = z.object({
    id: z.string(),
    created_at: z.string(),
    last_seen_at: z.string(),
    user_agent: z.string(),
    ip: z.string(),
    current: z.boolean(),
    impersonated: z.boolean(),
});
export type ActiveSessionDto = z.infer<typeof activeSessionSchema>;

export const activeSessionsResponseSchema = z.object({ data: z.array(activeSessionSchema) });
export type ActiveSessionsResponse = z.infer<typeof activeSessionsResponseSchema>;

/** v0.1.118 — reenviar el correo de verificación del alta. */
export const verifyEmailSchema = z.object({ token: z.string().min(16).max(200) });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

// --- v0.1.120: verificación en dos pasos (TOTP) ---

/**
 * Alta del segundo factor: el servidor propone un secreto y el URI del QR. El
 * secreto NO queda activo hasta que el usuario confirme un código válido.
 */
export const totpSetupSchema = z.object({
    secret: z.string(),
    otpauth_uri: z.string(),
});
export type TotpSetup = z.infer<typeof totpSetupSchema>;

/** Confirmación del alta: el código de 6 dígitos que muestra la app. */
export const totpCodeSchema = z
    .string()
    .trim()
    .min(6)
    .max(9)
    .regex(/^[0-9\s-]+$/, 'Sólo dígitos');

/** SEC-46 — el alta del 2FA se confirma también con la contraseña. */
export const enableTwoFactorSchema = z.object({ code: totpCodeSchema, password: z.string().min(1).max(128) });
export type EnableTwoFactorInput = z.infer<typeof enableTwoFactorSchema>;

/** Los códigos de respaldo se muestran UNA sola vez, al habilitar o regenerar. */
export const backupCodesSchema = z.object({ backup_codes: z.array(z.string()) });
export type BackupCodes = z.infer<typeof backupCodesSchema>;

/** Desactivar el 2FA exige la contraseña (no basta con tener la sesión abierta). */
export const disableTwoFactorSchema = z.object({ password: z.string().min(1).max(128) });
export type DisableTwoFactorInput = z.infer<typeof disableTwoFactorSchema>;

/**
 * Respuesta del login cuando la cuenta tiene 2FA: en vez de abrir sesión se
 * devuelve un desafío de un solo uso que hay que canjear con el código.
 */
export const mfaChallengeSchema = z.object({
    mfa_required: z.literal(true),
    challenge: z.string(),
});
export type MfaChallenge = z.infer<typeof mfaChallengeSchema>;

/** El login devuelve la sesión O el desafío del segundo factor. */
export const loginResponseSchema = z.union([mfaChallengeSchema, authSessionSchema]);
export type LoginResponse = z.infer<typeof loginResponseSchema>;

/** Segundo paso del login: desafío + código TOTP (o uno de respaldo). */
export const verifyTwoFactorSchema = z.object({
    challenge: z.string().min(16).max(200),
    code: z.string().trim().min(6).max(20),
});
export type VerifyTwoFactorInput = z.infer<typeof verifyTwoFactorSchema>;
