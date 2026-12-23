import { z } from 'zod';
import { idSchema } from './common';

/**
 * v0.1.276 — «Mi trabajo» + bandeja de avisos (ADR-S40).
 *
 * Un AVISO es una fila por destinatario (`notifications`, RLS): quién hizo
 * qué sobre qué registro. Los genera el servidor —menciones, asignaciones,
 * comentarios y cambios en registros que la persona SIGUE, recordatorios— y
 * la persona los lee en la campana del topbar. Las preferencias (qué llega
 * también por correo y el resumen diario) viven en
 * `memberships.settings.notifications`: son por persona Y por empresa.
 */

/**
 * v0.1.285 (ADR-S44) — `failure`: algo que corre solo dejó de funcionar (una
 * automatización, el correo, un conector, una sincronización). Sólo le llega a
 * los admins de la empresa y a quien creó lo que falla.
 */
/**
 * v0.1.291 — `reply`: alguien respondió en un hilo de comentarios donde la
 * persona escribió (el comentario raíz o una respuesta).
 */
/**
 * `consent`: un titular retiró su autorización de tratamiento de datos (Ley
 * 1581) desde el enlace del correo o desde el portal. Sólo a los admins.
 */
/**
 * C5 — `approval`: te toca aprobar (o rechazar/devolver) un paso, o se
 * resolvió una solicitud de aprobación que pediste.
 * C1 — `team_assigned`: un registro se asignó a un EQUIPO de la persona (campo
 * «Equipo»). Le llega a cada miembro del equipo que puede ver el registro.
 */
/**
 * E5 — `sla`: un ticket de la mesa de ayuda entró en riesgo o se venció (a
 * quien la política de SLA indica, y al escalar).
 * E6 — `agent`: un agente de IA dejó una propuesta para revisar (a las
 * personas que revisan sus propuestas o, si no hay, a su dueño).
 * v0.1.367 — `subscription`: una suscripción de un cliente falló un cobro, entró
 * en mora, venció o se canceló (a quien la creó y a quienes siguen el registro).
 * v0.1.455 — `automation`: el aviso que manda la acción «Avisar en la app» de una
 * automatización (título y texto los arma quien la configuró).
 * v0.1.525 — `form`: llegó una respuesta de un formulario (a quienes eligió el
 * formulario en «Avisar de cada respuesta a»).
 * v0.1.526 — `job`: terminó (o no se pudo terminar) un trabajo en segundo plano
 * que la persona dejó andando.
 */
export const NOTIFICATION_KINDS = [
    'mention',
    'assigned',
    'comment',
    'update',
    'reminder',
    'failure',
    'reply',
    'consent',
    'approval',
    'team_assigned',
    'sla',
    'agent',
    'subscription',
    'shop',
    'signature',
    'automation',
    'plan',
    'form',
    'job',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
    mention: 'Te mencionan',
    assigned: 'Te asignan un registro',
    comment: 'Comentan un registro que sigues',
    update: 'Cambia un registro que sigues',
    reminder: 'Tus recordatorios',
    failure: 'Algo dejó de funcionar (automatizaciones, correo, conectores)',
    reply: 'Responden a tus comentarios',
    consent: 'Alguien retira su autorización de datos personales (sólo admins)',
    approval: 'Aprobaciones: te toca decidir o se resuelve lo que pediste',
    team_assigned: 'Asignan un registro a uno de tus equipos',
    sla: 'Mesa de ayuda: un ticket entra en riesgo o se vence',
    agent: 'Agentes de IA: propuestas que esperan tu revisión',
    subscription: 'Suscripciones: un cobro falla, una suscripción vence o se cancela',
    shop: 'Tienda: llega un pedido nuevo',
    signature: 'Firmas: alguien firma o rechaza un documento que mandaste',
    automation: 'Automatizaciones: avisos que manda una automatización («Avisar en la app»)',
    plan: 'Plan: alguien del equipo pide mejorar el plan (sólo admins)',
    form: 'Formularios: llega una respuesta nueva',
    job: 'Tareas en segundo plano: termina una importación, un cambio masivo o una exportación',
};

export interface NotificationDto {
    id: number;
    kind: NotificationKind;
    list_id: number | null;
    list_slug: string | null;
    list_name: string | null;
    record_id: number | null;
    actor_id: number | null;
    actor_name: string | null;
    /** Frase ya armada en el servidor («Ana te asignó «Acme»»). */
    title: string;
    /** Extracto (el comentario, los campos que cambiaron, la nota). */
    body: string;
    read_at: string | null;
    created_at: string;
}

export interface NotificationsPage {
    items: NotificationDto[];
    unread: number;
    next_cursor: number | null;
}

export const listNotificationsQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(30),
    before: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    unread: z
        .union([z.literal('1'), z.literal('0'), z.literal('true'), z.literal('false')])
        .optional()
        .transform((v) => v === '1' || v === 'true'),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

/** Marcar leídos: ids puntuales o todos. */
export const markNotificationsSchema = z.union([
    z.object({ ids: z.array(idSchema).min(1).max(200) }),
    z.object({ all: z.literal(true) }),
]);
export type MarkNotificationsInput = z.infer<typeof markNotificationsSchema>;

// ─────────────────────────── Preferencias ───────────────────────────

/**
 * H1 — Tipos que llegan por PUSH sin que la persona lo pida: lo que es para
 * ella y tiene apuro (la mencionan, le asignan algo, le toca aprobar, su
 * recordatorio). El resto queda apagado: un push por cada cambio de un
 * registro que se sigue sería ruido. Un tipo nuevo de aviso nace APAGADO
 * para push hasta que se lo agregue aquí.
 */
// E5 — `sla` también: un ticket que vence (o venció) y te toca tiene apuro.
// v0.1.455 — `automation` también: quien armó la automatización eligió avisarte.
export const PUSH_DEFAULT_KINDS: readonly NotificationKind[] = ['mention', 'assigned', 'approval', 'reminder', 'sla', 'shop', 'signature', 'automation', 'form', 'job'];

/** `{ mention: z.boolean().prefault(…), … }` para TODOS los tipos (también los que se agreguen). */
function kindFlagsSchema(defaults: readonly NotificationKind[]) {
    const shape = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, z.boolean().prefault(defaults.includes(k))])) as Record<
        NotificationKind,
        z.ZodPrefault<z.ZodBoolean>
    >;
    return z.object(shape);
}

function kindFlagsPatchSchema() {
    const shape = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, z.boolean()])) as Record<NotificationKind, z.ZodBoolean>;
    return z.object(shape).partial();
}

export const notificationPrefsSchema = z.object({
    /** Qué tipos llegan TAMBIÉN por correo, en el momento. */
    email: z
        .object({
            mention: z.boolean().default(true),
            assigned: z.boolean().default(true),
            comment: z.boolean().default(false),
            update: z.boolean().default(false),
            reminder: z.boolean().default(true),
            /** v0.1.285 — encendido: una falla que nadie ve es justo el problema. */
            failure: z.boolean().default(true),
            /** v0.1.291 — una respuesta a lo que escribiste es directa, como una mención. */
            reply: z.boolean().default(true),
            /** Un retiro de autorización de datos obliga a la empresa a actuar: encendido. */
            consent: z.boolean().default(true),
            /** C5 — una aprobación que espera tu decisión: encendido (trae los botones). */
            approval: z.boolean().default(true),
            /**
             * C1 — APAGADO por defecto: una asignación a un equipo le llega a
             * TODAS sus personas a la vez; un correo por cada una inundaría las
             * casillas (y gastaría la cuota de correo de la empresa). La
             * campana lo muestra igual, y quien lo quiera por correo lo enciende.
             */
            team_assigned: z.boolean().default(false),
            /** E5 — un ticket a punto de vencer (o vencido) que te toca: encendido. */
            sla: z.boolean().default(true),
            /**
             * E6 — una propuesta de un agente para revisar. APAGADO: un agente
             * trabaja sobre muchos registros y un correo por cada uno inundaría
             * la casilla; la campana y «Mi trabajo» lo muestran igual.
             */
            agent: z.boolean().default(false),
            /**
             * v0.1.367 — una suscripción que falla, vence o se cancela: hay
             * que actuar (cortar el servicio o llamar al cliente): encendido.
             */
            subscription: z.boolean().default(true),
            /** v0.1.412 — un pedido nuevo de la tienda: hay que despacharlo, encendido. */
            shop: z.boolean().default(true),
            /** v0.1.446 — alguien firmó o rechazó un documento que mandaste: encendido. */
            signature: z.boolean().default(true),
            /**
             * v0.1.455 — «Avisar en la app» de una automatización: APAGADO. La
             * acción es un aviso en la app (para un correo está «Enviar email»);
             * quien lo quiera también por correo lo enciende.
             */
            automation: z.boolean().default(false),
            /** v0.1.505 — alguien del equipo pide mejorar el plan: el admin decide, encendido. */
            plan: z.boolean().default(true),
            /** v0.1.525 — una respuesta nueva de un formulario que eligió avisarte: encendido. */
            form: z.boolean().default(true),
            /** v0.1.526 — terminó un trabajo en segundo plano: APAGADO (la campana y el push alcanzan). */
            job: z.boolean().default(false),
        })
        .prefault({}),
    /**
     * H1 — Qué tipos llegan TAMBIÉN como notificación push a los dispositivos
     * donde la persona la activó (Ajustes → Cuenta → Avisos).
     */
    push: kindFlagsSchema(PUSH_DEFAULT_KINDS).prefault({}),
    /**
     * Resumen diario por correo (avisos sin leer + lo vencido y lo que vence
     * hoy). Apagado por defecto: un correo nuevo para todos al actualizar
     * sería una sorpresa (y gasta la cuota de correo de la empresa).
     */
    digest: z.enum(['off', 'daily']).default('off'),
    /** Hora LOCAL (zona de la empresa) del resumen. */
    digest_hour: z.number().int().min(0).max(23).default(8),
    /** Días del resumen (0 = domingo). Por defecto lunes a viernes. */
    digest_days: z.array(z.number().int().min(0).max(6)).max(7).prefault([1, 2, 3, 4, 5]),
});
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;

export const updateNotificationPrefsSchema = z
    .object({
        // v0.1.435 — armado desde NOTIFICATION_KINDS, como `push`: antes era
        // una lista escrita a mano y un tipo de aviso nuevo que no se sumaba
        // ahí se descartaba EN SILENCIO al guardar (Zod quita lo que no conoce).
        email: kindFlagsPatchSchema(),
        push: kindFlagsPatchSchema(),
        digest: z.enum(['off', 'daily']),
        digest_hour: z.number().int().min(0).max(23),
        digest_days: z.array(z.number().int().min(0).max(6)).max(7),
    })
    .partial();
export type UpdateNotificationPrefsInput = z.infer<typeof updateNotificationPrefsSchema>;

/** Lee las preferencias guardadas tolerando basura (nunca lanza). */
export function readNotificationPrefs(raw: unknown): NotificationPrefs {
    const parsed = notificationPrefsSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : notificationPrefsSchema.parse({});
}

// ─────────────────────────── Seguir y recordatorios ───────────────────────────

export interface FollowStateDto {
    following: boolean;
    followers: number;
}

export const createReminderSchema = z.object({
    list_id: idSchema.optional(),
    record_id: idSchema.optional(),
    /** Instante ISO con zona (el navegador lo arma en la hora de la persona). */
    remind_at: z.string().datetime({ offset: true }),
    note: z.string().trim().max(500).default(''),
});
export type CreateReminderInput = z.infer<typeof createReminderSchema>;

export const updateReminderSchema = z
    .object({
        remind_at: z.string().datetime({ offset: true }),
        note: z.string().trim().max(500),
        done: z.boolean(),
    })
    .partial()
    .refine((v) => Object.keys(v).length > 0, 'No hay nada para cambiar.');
export type UpdateReminderInput = z.infer<typeof updateReminderSchema>;

export interface ReminderDto {
    id: number;
    list_id: number | null;
    list_slug: string | null;
    list_name: string | null;
    record_id: number | null;
    record_title: string | null;
    remind_at: string;
    note: string;
    fired_at: string | null;
    done_at: string | null;
    created_at: string;
}

// ─────────────────────────── Mi trabajo ───────────────────────────

export interface MyWorkItem {
    list_id: number;
    list_slug: string;
    list_name: string;
    list_icon: string | null;
    list_color: string | null;
    record_id: number;
    title: string;
    /** Valor del campo de fecha elegido como vencimiento (fecha o fecha-hora). */
    due: string | null;
    due_label: string | null;
    due_is_datetime: boolean;
    status_label: string | null;
    status_color: string | null;
    /** C1 — en «De mis equipos»: cuáles de mis equipos lo tienen asignado. */
    team_ids?: number[];
}

/**
 * A9 — Un ÍTEM de checklist asignado a la persona (pendiente), con su fecha y
 * el registro del que cuelga. «Mi trabajo» los agrupa con lo asignado
 * (Vencido / Hoy / …) y se marcan desde ahí.
 */
export interface MyWorkChecklistItem {
    item_id: number;
    checklist_id: number;
    checklist_name: string;
    text: string;
    /** `AAAA-MM-DD` (sin hora) o instante ISO (con hora). */
    due: string | null;
    due_is_datetime: boolean;
    list_id: number;
    list_slug: string;
    list_name: string;
    list_icon: string | null;
    list_color: string | null;
    record_id: number;
    record_title: string;
}

/**
 * v0.1.507 (C11) — Un COMENTARIO asignado a la persona y sin resolver, con el
 * registro donde está. «Mi trabajo» los muestra en su propia sección.
 */
export interface MyWorkComment {
    comment_id: number;
    /** El texto, recortado. */
    excerpt: string;
    author_name: string | null;
    created_at: string;
    list_id: number;
    list_slug: string;
    list_name: string;
    list_icon: string | null;
    list_color: string | null;
    record_id: number;
    record_title: string;
}

export interface MyWorkDto {
    assigned: MyWorkItem[];
    /** A9 — ítems de checklist pendientes asignados a la persona. */
    checklist_items: MyWorkChecklistItem[];
    /** v0.1.507 (C11) — comentarios asignados a la persona, sin resolver. */
    comments?: MyWorkComment[];
    /** C1 — lo asignado a uno de MIS equipos (campo «Equipo»), con los mismos grupos por fecha. */
    teams: MyWorkItem[];
    following: MyWorkItem[];
    reminders: ReminderDto[];
    /** Listas donde la persona puede tener registros asignados (tienen un campo persona). */
    lists_with_assignee: number;
    /** Se cortó algún grupo por el tope. */
    truncated: boolean;
}

// ─────────────────────────── Heurísticas puras ───────────────────────────

interface FieldLike {
    id: number;
    slug: string;
    label: string;
    type: string;
    config?: unknown;
}

const DUE_HINT = /(venc|entrega|l[ií]mite|deadline|due|plazo|cierre|fecha_?fin|hasta|pr[oó]xim)/i;
const STATUS_HINT = /(estado|status|etapa|fase|stage)/i;
const DONE_HINT =
    /(complet|terminad|terminó|hech[oa]|cerrad|resuelt|pagad|finaliz|cancelad|descartad|entregad|ganad|perdid|archivad|\bdone\b|closed|finished|resolved|cancel|won\b|lost\b)/i;

/** El campo de fecha que hace de vencimiento: el que lo dice en el nombre, o el primero. */
export function pickDueField<F extends FieldLike>(fields: readonly F[]): F | null {
    const dates = fields.filter((f) => f.type === 'date' || f.type === 'datetime');
    return dates.find((f) => DUE_HINT.test(f.slug) || DUE_HINT.test(f.label)) ?? dates[0] ?? null;
}

/**
 * El select que hace de estado: el que tiene opciones con grupo (v0.1.502,
 * A17: quien armó la lista lo marcó), si no el que lo dice en el nombre, o el
 * primero.
 */
export function pickStatusField<F extends FieldLike>(fields: readonly F[]): F | null {
    const selects = fields.filter((f) => f.type === 'select');
    return (
        selects.find((f) => statusOptionsOf(f).some((o) => isStatusGroup(o.group))) ??
        selects.find((f) => STATUS_HINT.test(f.slug) || STATUS_HINT.test(f.label)) ??
        selects[0] ??
        null
    );
}

/** ¿Esta opción de estado significa "ya no hay nada que hacer"? (por su etiqueta) */
export function isDoneOptionLabel(label: string): boolean {
    return DONE_HINT.test(label);
}

/**
 * v0.1.502 (A17) — El grupo de una opción de estado, como en ClickUp:
 * - `open`: falta trabajo (Nuevo, En curso, Revisión…).
 * - `done`: terminado bien (Hecho, Ganado, Pagado…).
 * - `closed`: terminado sin más que hacer (Cancelado, Perdido, Descartado…).
 * Quien arma la lista lo elige en las opciones del campo; si no eligió, se
 * deduce de la etiqueta como antes (así ninguna lista cambia de golpe).
 */
export const STATUS_GROUPS = ['open', 'done', 'closed'] as const;
export type StatusGroup = (typeof STATUS_GROUPS)[number];
const CLOSED_HINT = /(cancel|descartad|perdid|archivad|rechazad|anulad|lost\b)/i;

export interface StatusOptionLike {
    value: string;
    label?: string;
    color?: string;
    group?: unknown;
}

function isStatusGroup(g: unknown): g is StatusGroup {
    return g === 'open' || g === 'done' || g === 'closed';
}

/** Las opciones de un select (tolerante a config vieja o rota). */
export function statusOptionsOf(field: { config?: unknown } | null | undefined): StatusOptionLike[] {
    const raw = (field?.config as { options?: unknown } | undefined)?.options;
    if (!Array.isArray(raw)) return [];
    return raw.filter((o): o is StatusOptionLike => !!o && typeof o === 'object' && typeof (o as { value?: unknown }).value === 'string');
}

/** El grupo elegido o, si no hay, el que dice la etiqueta. */
export function optionStatusGroup(o: StatusOptionLike): StatusGroup {
    if (isStatusGroup(o.group)) return o.group;
    const label = o.label || o.value;
    if (!isDoneOptionLabel(label)) return 'open';
    return CLOSED_HINT.test(label) ? 'closed' : 'done';
}

/** ¿La opción cuenta como terminada (hecho o cerrado)? */
export function isFinishedOption(o: StatusOptionLike): boolean {
    return optionStatusGroup(o) !== 'open';
}

/** Los valores del estado que cuentan como terminados. */
export function finishedStatusValues(field: { config?: unknown } | null | undefined): string[] {
    return statusOptionsOf(field).filter(isFinishedOption).map((o) => String(o.value));
}

/**
 * v0.1.502 (K3) — A dónde lleva «siguiente» y el ✓ de la ficha:
 * - `next`: la opción que sigue en el orden del campo (null en la última).
 * - `done`: la primera opción del grupo «hecho» (o «cerrado» si no hay ninguna «hecho»).
 */
export function statusMoves(field: { config?: unknown } | null | undefined, current: unknown): { next: string | null; done: string | null } {
    const options = statusOptionsOf(field);
    const i = options.findIndex((o) => o.value === current);
    const next = i >= 0 && i < options.length - 1 ? options[i + 1]!.value : i < 0 && options.length > 0 ? options[0]!.value : null;
    const done = options.find((o) => optionStatusGroup(o) === 'done') ?? options.find((o) => optionStatusGroup(o) === 'closed');
    return { next, done: done ? done.value : null };
}

/** Agrupa por vencimiento respecto de HOY (fecha local `YYYY-MM-DD`). */
export type DueBucket = 'overdue' | 'today' | 'week' | 'later' | 'none';

export function dueBucket(due: string | null, todayYmd: string, weekEndYmd: string): DueBucket {
    if (!due) return 'none';
    const ymd = due.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 'none';
    if (ymd < todayYmd) return 'overdue';
    if (ymd === todayYmd) return 'today';
    if (ymd <= weekEndYmd) return 'week';
    return 'later';
}
