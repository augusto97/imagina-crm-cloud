import { z } from 'zod';
import {
    attributionInputSchema,
    attributionSettingsSchema,
    ATTRIBUTION_SETTINGS_DEFAULT,
    conversionSettingsSchema,
    CONVERSION_SETTINGS_DEFAULT,
    redirectDelaySchema,
    redirectUrlSchema,
    type ConversionResult,
    type PublicConversion,
} from './conversion';
import type { PublicDataConsent } from './data-consent';
import { SMS_BOOKING_REMINDER_DEFAULT } from './sms';
import { collectionCurrencyError, type CollectionProvider } from './collections';
import { holidayCountryForTimeZone } from './holidays';
import { publicThemeSchema, readPublicTheme, type PublicTheme } from './public-theme';
import type { PublicThemeView } from './public-theme-css';
import {
    FORM_FIELD_TYPES,
    formFieldItemSchema,
    formHeadingItemSchema,
    formTextItemSchema,
    type FormFieldType,
    type PublicFormCaptcha,
    type PublicFormItem,
} from './form';
import { SEND_ID_RE } from './send-id';

/**
 * D5 — Agenda de citas pública, estilo Calendly.
 *
 * Una PÁGINA DE AGENDA es una puerta de entrada a una lista, como un
 * formulario (ADR-S39), pero en vez de preguntas libres ofrece HORARIOS: el
 * visitante elige un servicio, quién lo atiende (una persona del equipo o un
 * recurso: un consultorio, una sala) y un horario libre; la reserva crea el
 * registro de la cita en la lista.
 *
 * Todo lo que apunta a la lista va por ID (regla de oro nº 1): los campos del
 * mapeo terminan en `_field_id` (los recorren el blueprint y la migración de
 * empresa sin nombrarlos uno por uno) y las personas del equipo en
 * `staff_user_id`.
 *
 * La disponibilidad es SIEMPRE la del servidor (`computeBookingSlots`, puro y
 * en este paquete): horario semanal y excepciones en la zona horaria de la
 * empresa (ADR-S33) − citas ya tomadas (los registros de la lista que no
 * están cancelados) − márgenes − aviso mínimo − tope diario.
 */

// ─────────────────────────── Constantes ───────────────────────────

/**
 * Qué le pasó a una cita (el disparador «Cuando se agenda, reprograma o
 * cancela una cita»). v0.1.353 — con aprobación: `requested` (el cliente la
 * pidió y queda por confirmar) y `declined` (el equipo la rechazó o venció el
 * plazo). `booked` sale cuando la cita queda CONFIRMADA: al reservar sin
 * aprobación, o al aprobarla.
 */
export const BOOKING_EVENTS = ['booked', 'rescheduled', 'cancelled', 'requested', 'declined'] as const;
export type BookingEvent = (typeof BOOKING_EVENTS)[number];
/**
 * Los eventos que dispara un disparador SIN eventos elegidos: los de siempre.
 * Los de la aprobación hay que elegirlos (si no, una automatización vieja
 * «cuando se agenda» saldría dos veces: al pedirla y al aprobarla).
 */
export const BOOKING_DEFAULT_EVENTS: readonly BookingEvent[] = ['booked', 'rescheduled', 'cancelled'];
export const BOOKING_EVENT_LABELS: Record<BookingEvent, string> = {
    booked: 'Se agendó',
    rescheduled: 'Se reprogramó',
    cancelled: 'Se canceló',
    requested: 'Se pidió (por confirmar)',
    declined: 'Se rechazó',
};
/** `{{cita.evento}}`: la palabra que va en un mensaje («Tu cita fue agendada»). */
export const BOOKING_EVENT_WORDS: Record<BookingEvent, string> = {
    booked: 'agendada',
    rescheduled: 'reprogramada',
    cancelled: 'cancelada',
    requested: 'solicitada',
    declined: 'rechazada',
};

/**
 * Estado de una cita (columna `status` de `booking_appointments`). v0.1.353 —
 * `pending`: pedida, esperando que el equipo la apruebe (ya ocupa el lugar);
 * `declined`: rechazada (o venció el plazo para aprobarla).
 * v0.1.387 — `unpaid`: el cliente tiene que pagar para confirmarla; el horario
 * queda apartado unos minutos (`payment_until`) y, si no paga, se libera.
 */
export const BOOKING_STATUSES = ['confirmed', 'rescheduled', 'cancelled', 'pending', 'declined', 'unpaid'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
/** Los estados que ya no ocupan el lugar. */
export const BOOKING_INACTIVE_STATUSES: readonly BookingStatus[] = ['cancelled', 'declined'];
/** Etiquetas de las opciones que la página crea en el campo de estado si no existen. */
export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
    confirmed: 'Confirmada',
    rescheduled: 'Reprogramada',
    cancelled: 'Cancelada',
    pending: 'Por confirmar',
    declined: 'Rechazada',
    unpaid: 'Esperando el pago',
};

/**
 * v0.1.353 — Cuándo una cita necesita que alguien del equipo la apruebe:
 * nunca, siempre, o sólo la primera vez de cada cliente (por su correo).
 */
export const BOOKING_APPROVAL_MODES = ['none', 'all', 'new_clients'] as const;
export type BookingApprovalMode = (typeof BOOKING_APPROVAL_MODES)[number];
export const BOOKING_APPROVAL_MODE_LABELS: Record<BookingApprovalMode, string> = {
    none: 'Se confirman solas',
    all: 'Alguien del equipo las aprueba',
    new_clients: 'Sólo la primera cita de cada cliente',
};

/** Cada cuánto se ofrecen los horarios (minutos). `0` = cada «lo que dura la cita». */
export const BOOKING_SLOT_INTERVALS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120] as const;
const isSlotInterval = (v: number): boolean => (BOOKING_SLOT_INTERVALS as readonly number[]).includes(v);

/** Duraciones que se ofrecen en la lista rápida (cualquier otra entre 5 y 720 también vale). */
export const BOOKING_DURATION_PRESETS = [15, 20, 30, 45, 60, 90, 120] as const;
export const BOOKING_MAX_DURATIONS = 6;
/** Cupos por horario (citas grupales: una clase, un taller). */
export const BOOKING_MAX_SEATS = 500;
/** Cómo se reparte entre varias personas cuando el cliente no elige. */
export const BOOKING_ASSIGN_MODES = ['rotate', 'balance', 'priority'] as const;
export type BookingAssignMode = (typeof BOOKING_ASSIGN_MODES)[number];
export const BOOKING_ASSIGN_MODE_LABELS: Record<BookingAssignMode, string> = {
    rotate: 'Por turno',
    balance: 'Equilibrar la carga',
    priority: 'Por prioridad',
};

/**
 * v0.1.350 — Dónde es la cita, por servicio. `page` = lo que dice la página
 * (el texto «Dónde» de siempre); `video` = una videollamada que se genera
 * sola en el calendario de quien atiende (Google Meet o Microsoft Teams).
 */
export const BOOKING_LOCATION_KINDS = ['page', 'video', 'in_person', 'phone', 'link'] as const;
export type BookingLocationKind = (typeof BOOKING_LOCATION_KINDS)[number];
export const BOOKING_LOCATION_LABELS: Record<BookingLocationKind, string> = {
    page: 'Lo que dice la página',
    video: 'Videollamada (Google Meet o Teams)',
    in_person: 'En persona',
    phone: 'Por teléfono',
    link: 'Un enlace fijo (Zoom u otra plataforma)',
};
/** Con videollamada: cuál se genera. `auto` = la del calendario de quien atiende. */
export const BOOKING_VIDEO_PROVIDERS = ['auto', 'meet', 'teams'] as const;
export type BookingVideoProvider = (typeof BOOKING_VIDEO_PROVIDERS)[number];
export const BOOKING_VIDEO_PROVIDER_LABELS: Record<BookingVideoProvider, string> = {
    auto: 'La del calendario de quien atiende',
    meet: 'Google Meet',
    teams: 'Microsoft Teams',
};
/** De dónde sale el calendario de quien atiende. */
export const BOOKING_CALENDAR_SOURCES = ['person', 'connection'] as const;
export type BookingCalendarSource = (typeof BOOKING_CALENDAR_SOURCES)[number];
/** Cuántos calendarios de una cuenta se pueden mirar a la vez para saber qué está ocupado. */
export const BOOKING_MAX_BUSY_CALENDARS = 20;

/** Preguntas extra: los tipos del formulario, salvo archivos (subir archivos a una cita queda para después). */
export const BOOKING_QUESTION_TYPES = FORM_FIELD_TYPES.filter((t) => t !== 'file') as Exclude<FormFieldType, 'file'>[];
const BOOKING_QUESTION_SET = new Set<string>(BOOKING_QUESTION_TYPES);
export function isBookingQuestionType(type: string): boolean {
    return BOOKING_QUESTION_SET.has(type);
}

/** Tipos aceptados por cada campo del mapeo (lo valida el servidor al guardar). */
export const BOOKING_MAPPING_TYPES = {
    start_field_id: ['datetime'],
    end_field_id: ['datetime'],
    duration_field_id: ['duration', 'number'],
    person_field_id: ['user'],
    resource_field_id: ['select', 'text'],
    service_field_id: ['select', 'text'],
    name_field_id: ['text'],
    email_field_id: ['email', 'text'],
    phone_field_id: ['phone', 'text'],
    status_field_id: ['select'],
    /** v0.1.350 — El enlace de la videollamada (Meet, Teams o el fijo). */
    meeting_url_field_id: ['url', 'text'],
} as const satisfies Record<string, readonly string[]>;
export type BookingMappingKey = keyof typeof BOOKING_MAPPING_TYPES;
export const BOOKING_MAPPING_KEYS = Object.keys(BOOKING_MAPPING_TYPES) as BookingMappingKey[];

export const BOOKING_MAX_SERVICES = 30;
export const BOOKING_MAX_STAFF = 30;
export const BOOKING_MAX_QUESTIONS = 30;
/** Días de horarios que se piden de una vez (un mes con margen). */
export const BOOKING_MAX_RANGE_DAYS = 62;

// ─────────────────────────── Esquemas ───────────────────────────

const itemIdSchema = z.string().regex(/^[a-z0-9]{4,24}$/);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** «08:30» (24 h). «24:00» vale sólo como fin de un tramo. */
const hhmm = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Usa el formato HH:MM');

/** Id de un calendario de Google («primary», «x@group.calendar.google.com») u Outlook (un id largo). */
const calendarIdSchema = z
    .string()
    .min(1)
    .max(512)
    // Sin espacios, comillas, «<>» ni caracteres de control (se mira el código: el lint no deja escribirlos en una regex).
    .refine((v) => !/[\s<>"]/.test(v) && ![...v].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f), 'Calendario no válido');
/** Un enlace https (o vacío). */
const httpsOrEmpty = z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^https:\/\/[^\s<>"]+$/i.test(v), { message: 'Usa un enlace que empiece con https://' });

/** Minutos desde la medianoche de un «HH:MM». */
export function hhmmToMinutes(v: string): number {
    const [h, m] = v.split(':').map(Number) as [number, number];
    return h * 60 + m;
}

/** Minutos → «HH:MM». */
export function minutesToHhmm(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const bookingIntervalSchema = z
    .object({ start: hhmm, end: hhmm })
    .refine((i) => hhmmToMinutes(i.end) > hhmmToMinutes(i.start), { message: 'El tramo termina antes de empezar' });
export type BookingInterval = z.infer<typeof bookingIntervalSchema>;

/** Horario de un día: varios tramos («8-12 y 14-18»). */
const dayScheduleSchema = z.array(bookingIntervalSchema).max(6).default([]);

/** Lunes a viernes, 8 a 12 y 14 a 18: el punto de partida de quien atiende. */
export function defaultBookingWeek(): BookingInterval[][] {
    const work: BookingInterval[] = [
        { start: '08:00', end: '12:00' },
        { start: '14:00', end: '18:00' },
    ];
    // Índice = día de la semana de JS (0 = domingo).
    return [[], work, work, work, work, work, []].map((d) => d.map((i) => ({ ...i })));
}

/** Un día con otro horario o cerrado (vacaciones, un sábado de jornada especial). */
export const bookingExceptionSchema = z.object({
    date: isoDate,
    closed: z.boolean().default(true),
    intervals: z.array(bookingIntervalSchema).max(6).default([]),
    note: z.string().max(120).default(''),
});
export type BookingException = z.infer<typeof bookingExceptionSchema>;

/**
 * v0.1.349 — Vacaciones o ausencias de varios días (un rango cerrado). Más
 * cómodo que marcar día por día en «Días especiales»; una excepción de una
 * fecha puntual dentro del rango igual manda («de vacaciones, pero el jueves
 * atiendo de 9 a 12»).
 */
export const bookingTimeOffSchema = z
    .object({
        id: itemIdSchema,
        from: isoDate,
        to: isoDate,
        note: z.string().max(120).default(''),
    })
    .refine((t) => t.from <= t.to, { message: 'La ausencia termina antes de empezar' });
export type BookingTimeOff = z.infer<typeof bookingTimeOffSchema>;

const countryCode = z.string().regex(/^[A-Z]{2}$/);

const bookingAvailabilityObject = z.object({
    /** 7 días, índice = día de la semana de JS (0 = domingo … 6 = sábado). */
    week: z.array(dayScheduleSchema).length(7).prefault(defaultBookingWeek),
    exceptions: z.array(bookingExceptionSchema).max(366).default([]),
    /**
     * v0.1.349 — País de los festivos que NO atiende (null = atiende en
     * festivos). Los festivos salen del calendario oficial de ese país.
     */
    holiday_country: countryCode.nullable().default('CO'),
    /** Festivos (nacionales) que SÍ atiende igual, por fecha. */
    holiday_work: z.array(isoDate).max(200).default([]),
    /** Festivos regionales que TAMPOCO atiende, por fecha (por defecto lo regional se atiende). */
    holiday_off: z.array(isoDate).max(200).default([]),
    time_off: z.array(bookingTimeOffSchema).max(30).default([]),
});

/**
 * Antes de v0.1.349 había un solo interruptor «No atender en festivos de
 * Colombia» (`skip_holidays`). Una configuración vieja se lee igual: con el
 * interruptor encendido (o sin decir nada) queda Colombia; apagado, ninguno.
 */
export const bookingAvailabilitySchema = z.preprocess((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const r = raw as Record<string, unknown>;
    if ('holiday_country' in r) return r;
    return { ...r, holiday_country: r.skip_holidays === false ? null : 'CO' };
}, bookingAvailabilityObject);
export type BookingAvailability = z.infer<typeof bookingAvailabilitySchema>;

const durationMin = z.number().int().min(5).max(720);
/** Un margen o aviso propio del servicio; null = el de la página. */
const minutesOrPage = (max: number) => z.number().int().min(0).max(max).nullable().default(null);

/**
 * v0.1.350 — Dónde es la cita de un servicio (lo ve el cliente en la página,
 * el correo, el .ics y `{{cita.lugar}}`).
 *  - `video`: Meet o Teams generado solo en el calendario de quien atiende;
 *    si no se puede (no conectó su calendario, una cuenta personal de
 *    Microsoft), su enlace de videollamada fijo.
 *  - `phone`: `client` = la empresa llama al teléfono que deja el cliente;
 *    `company` = el cliente llama al número de la empresa.
 *  - `link`: un enlace fijo (una sala de Zoom). Se le muestra al cliente
 *    recién cuando reservó, nunca en la página pública.
 */
export const bookingLocationSchema = z.object({
    kind: z.enum(BOOKING_LOCATION_KINDS).default('page'),
    video: z.enum(BOOKING_VIDEO_PROVIDERS).default('auto'),
    address: z.string().trim().max(500).default(''),
    url: httpsOrEmpty.prefault(''),
    phone: z.enum(['client', 'company']).default('client'),
    phone_number: z.string().trim().max(60).default(''),
    /** Indicaciones («Toca el timbre del 302», «Ten a mano tu cédula»). */
    note: z.string().trim().max(300).default(''),
});
export type BookingLocation = z.infer<typeof bookingLocationSchema>;

/** Un tipo de cita. */
export const bookingServiceSchema = z.object({
    id: itemIdSchema,
    name: z.string().trim().min(1).max(120),
    /** La duración por defecto (la que se elige sola). */
    duration_min: durationMin.prefault(30),
    /**
     * v0.1.349 — Otras duraciones que el cliente puede elegir («30 o 60
     * minutos»). Vacío = sólo `duration_min`.
     */
    durations: z.array(durationMin).max(BOOKING_MAX_DURATIONS).default([]),
    description: z.string().max(1000).default(''),
    /**
     * En la moneda de la empresa. Se muestra en la página y, con «Cobrar al
     * agendar» (v0.1.387), es lo que se cobra (o la base del anticipo en %).
     */
    price: z.number().min(0).max(1_000_000_000_000).nullable().default(null),
    /** El valor de la opción en el campo «servicio» de la lista (si es una selección). */
    option_value: z.string().max(190).nullable().default(null),
    /**
     * v0.1.349 — Cupos por horario: 1 = cita individual; más = grupal (una
     * clase, un taller): el mismo horario recibe hasta N reservas.
     */
    seats: z.number().int().min(1).max(BOOKING_MAX_SEATS).default(1),
    /** Grupal: mostrarle al cliente cuántos cupos quedan. */
    show_seats_left: z.boolean().default(true),
    /**
     * v0.1.349 — Horario propio del servicio («las valoraciones sólo en la
     * mañana»): recorta el de quien atiende. null = el de quien atiende.
     */
    hours: z.array(dayScheduleSchema).length(7).nullable().default(null),
    /** v0.1.349 — Reglas propias del servicio (null = las de la página). */
    buffer_before_min: minutesOrPage(240),
    buffer_after_min: minutesOrPage(240),
    min_notice_min: minutesOrPage(60 * 24 * 60),
    slot_interval_min: z
        .number()
        .int()
        .refine(isSlotInterval, { message: 'Intervalo no válido' })
        .nullable()
        .default(null),
    /** v0.1.350 — Dónde es la cita (por defecto, lo que dice la página). */
    location: bookingLocationSchema.prefault({}),
    /** v0.1.353 — Aprobación propia del servicio (`inherit` = la de la página). */
    approval: z.enum(['inherit', ...BOOKING_APPROVAL_MODES]).default('inherit'),
    /** v0.1.387 — `none` = este servicio no se cobra aunque la agenda cobre. */
    payment: z.enum(['inherit', 'none']).catch('inherit').default('inherit'),
    active: z.boolean().default(true),
});
export type BookingServiceItem = z.infer<typeof bookingServiceSchema>;

/** Quien atiende: una persona del equipo o un recurso (sala, consultorio, vehículo). */
const bookingStaffObject = z.object({
    id: itemIdSchema,
    kind: z.enum(['user', 'resource']).default('user'),
    /** Persona del equipo (kind = user). */
    staff_user_id: z.number().int().positive().nullable().default(null),
    /** Nombre del recurso, o cómo se muestra la persona (vacío = su nombre). */
    name: z.string().max(120).default(''),
    /** El valor de la opción en el campo «recurso» de la lista (si es una selección). */
    option_value: z.string().max(190).nullable().default(null),
    /** v0.1.349 — Cargo o especialidad que ve el cliente («Odontóloga», «Asesor comercial»). */
    title: z.string().max(120).default(''),
    /** v0.1.349 — Unas líneas sobre la persona o el recurso. */
    bio: z.string().max(600).default(''),
    /** v0.1.349 — Foto (un archivo de imagen de la empresa); la página pública la sirve firmada. */
    photo_file_id: z.number().int().positive().nullable().default(null),
    /** v0.1.349 — Con «Por prioridad»: 5 recibe primero, 1 al final. */
    priority: z.number().int().min(1).max(5).default(3),
    /** Servicios que ofrece (vacío = todos). */
    services: z.array(itemIdSchema).max(BOOKING_MAX_SERVICES).default([]),
    availability: bookingAvailabilitySchema.prefault({}),
    /**
     * v0.1.350 — De dónde sale su calendario:
     *  - `person`: el que la persona conectó ella misma en «Mi calendario»
     *    (Ajustes → Cuenta), con los calendarios que eligió;
     *  - `connection`: una conexión que eligió quien arma la agenda.
     * Un recurso no tiene calendario.
     */
    calendar_source: z.enum(BOOKING_CALENDAR_SOURCES).default('person'),
    /** Con `connection`: la conexión de Google Calendar u Outlook (Ajustes → Integraciones). */
    connection_id: z.number().int().positive().nullable().default(null),
    /** Con `connection`: en qué calendarios mira lo ocupado (vacío = el principal). */
    busy_calendars: z.array(calendarIdSchema).max(BOOKING_MAX_BUSY_CALENDARS).default([]),
    /** Con `connection`: en qué calendario crea las citas (null = el principal). */
    write_calendar: calendarIdSchema.nullable().default(null),
    /** Descontar sus horarios ocupados de su calendario (sólo inicio y fin). */
    read_busy: z.boolean().default(true),
    /** Crear el evento de cada cita en su calendario. */
    create_events: z.boolean().default(true),
    /**
     * v0.1.350 — Su enlace de videollamada fijo (una sala de Zoom o de Meet):
     * se usa cuando el servicio es por videollamada y su calendario no puede
     * generar una.
     */
    meeting_url: httpsOrEmpty.prefault(''),
    active: z.boolean().default(true),
});

/**
 * Antes de v0.1.350 el calendario de cada persona era siempre una conexión
 * elegida en la agenda. Una configuración vieja con conexión sigue con esa
 * conexión; una sin conexión pasa a usar el calendario de la persona.
 */
export const bookingStaffSchema = z.preprocess((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const r = raw as Record<string, unknown>;
    if ('calendar_source' in r) return r;
    return { ...r, calendar_source: typeof r.connection_id === 'number' ? 'connection' : 'person' };
}, bookingStaffObject);
export type BookingStaff = z.infer<typeof bookingStaffSchema>;

const capOrNone = (max: number) => z.number().int().min(1).max(max).nullable().default(null);

/**
 * Un rango incompleto (`window_mode: 'range'` sin fechas) NO invalida la
 * configuración —se leería entera por defecto—: el motor lo trata como «sin
 * fechas reservables» y `bookingProblems` lo pide antes de publicar.
 */
export const bookingRulesSchema = z
    .object({
        buffer_before_min: z.number().int().min(0).max(240).default(0),
        buffer_after_min: z.number().int().min(0).max(240).default(0),
        /** No reservar (ni reprogramar o cancelar) con menos de esto de anticipación. */
        min_notice_min: z.number().int().min(0).max(60 * 24 * 60).default(120),
        /**
         * v0.1.349 — Hasta cuándo se puede reservar:
         *  - `rolling`: los próximos N días (corridos, o hábiles con `business_days`);
         *  - `range`: sólo entre dos fechas (una temporada, un evento).
         */
        window_mode: z.enum(['rolling', 'range']).default('rolling'),
        /** Hasta cuántos días hacia adelante se puede reservar. */
        max_days_ahead: z.number().int().min(1).max(365).default(60),
        /** Contar sólo días hábiles (lunes a viernes) en `max_days_ahead`. */
        business_days: z.boolean().default(false),
        range_start: isoDate.nullable().default(null),
        range_end: isoDate.nullable().default(null),
        /** `0` = cada «lo que dura la cita» (una cita de 45 min: 8:00, 8:45, 9:30…). */
        slot_interval_min: z.number().int().refine(isSlotInterval, { message: 'Intervalo no válido' }).default(30),
        /** Tope de citas por día por persona o recurso (null = sin tope). Un horario grupal cuenta una vez. */
        max_per_day: capOrNone(200),
        /** v0.1.349 — Topes por semana (lunes a domingo) y por mes. */
        max_per_week: capOrNone(1000),
        max_per_month: capOrNone(5000),
        /** v0.1.349 — Citas futuras que puede tener a la vez un mismo correo (null = sin tope). */
        max_active_per_client: capOrNone(50),
        /** v0.1.349 — Con varias personas y sin elegir: cómo se reparte. */
        assign_mode: z.enum(BOOKING_ASSIGN_MODES).default('rotate'),
        allow_reschedule: z.boolean().default(true),
        allow_cancel: z.boolean().default(true),
    });
export type BookingRules = z.infer<typeof bookingRulesSchema>;

const fieldRef = z.number().int().positive().nullable().default(null);

/** Qué campo de la lista guarda cada dato de la cita. */
export const bookingMappingSchema = z.object({
    start_field_id: fieldRef,
    end_field_id: fieldRef,
    duration_field_id: fieldRef,
    person_field_id: fieldRef,
    resource_field_id: fieldRef,
    service_field_id: fieldRef,
    name_field_id: fieldRef,
    email_field_id: fieldRef,
    phone_field_id: fieldRef,
    status_field_id: fieldRef,
    /** v0.1.350 — El enlace de la videollamada. */
    meeting_url_field_id: fieldRef,
    /** Valores (opción) del campo de estado. null = la página no escribe ese estado. */
    status_confirmed: z.string().max(190).nullable().default(null),
    status_rescheduled: z.string().max(190).nullable().default(null),
    status_cancelled: z.string().max(190).nullable().default(null),
    /** v0.1.353 — «Por confirmar» y «Rechazada» (con aprobación). */
    status_pending: z.string().max(190).nullable().default(null),
    status_declined: z.string().max(190).nullable().default(null),
    /** v0.1.387 — «Esperando el pago» (cobrar al agendar). */
    status_unpaid: z.string().max(190).nullable().default(null),
});
export type BookingMapping = z.infer<typeof bookingMappingSchema>;

/** Preguntas extra: las mismas piezas del constructor de formularios (sin páginas). */
export const bookingQuestionSchema = z.discriminatedUnion('type', [formFieldItemSchema, formHeadingItemSchema, formTextItemSchema]);
export type BookingQuestion = z.infer<typeof bookingQuestionSchema>;

export const bookingReminderSchema = z.object({
    id: itemIdSchema,
    /** Cuánto antes del inicio sale el recordatorio. */
    minutes_before: z.number().int().min(10).max(60 * 24 * 14),
});
export type BookingReminder = z.infer<typeof bookingReminderSchema>;

export const bookingNotificationsSchema = z.object({
    /** Correo de confirmación al cliente (con el .ics y los enlaces para reprogramar o cancelar). */
    confirm_email: z.boolean().default(true),
    reminders: z
        .array(bookingReminderSchema)
        .max(5)
        .prefault(() => [
            { id: 'rem24h', minutes_before: 24 * 60 },
            { id: 'rem1h', minutes_before: 60 },
        ]),
    /** Si el equipo mueve o cancela la cita desde la app, avisarle al cliente por correo. */
    notify_client_on_team_change: z.boolean().default(true),
    /** Texto que va en el correo de confirmación (indicaciones, qué traer). */
    email_note: z.string().max(2000).default(''),
    /**
     * v0.1.332 — los MISMOS recordatorios también por SMS, con una conexión de
     * SMS de la empresa y un texto con `{{cita.*}}`. El teléfono es el del
     * campo «Teléfono» del mapeo de la página.
     */
    sms_reminders: z
        .object({
            enabled: z.boolean().default(false),
            connection_id: z.number().int().positive().nullable().default(null),
            text: z.string().max(1000).prefault(SMS_BOOKING_REMINDER_DEFAULT),
            strip_accents: z.boolean().default(true),
        })
        .prefault({}),
});
export type BookingNotifications = z.infer<typeof bookingNotificationsSchema>;

/**
 * v0.1.354 — Mostrar u ocultar partes de la página y cómo se distribuye.
 * Los colores, la tipografía y los tamaños viven en el tema (`theme`).
 */
export const BOOKING_CALENDAR_LAYOUTS = ['side', 'stacked'] as const;
export type BookingCalendarLayout = (typeof BOOKING_CALENDAR_LAYOUTS)[number];
export const BOOKING_SLOT_STYLES = ['grid', 'list'] as const;
export type BookingSlotStyle = (typeof BOOKING_SLOT_STYLES)[number];
export const bookingDisplaySchema = z.object({
    /** El lugar de la agenda y el de cada servicio. */
    show_location: z.boolean().default(true),
    /** Duración, descripción y si es grupal, en cada servicio. */
    show_service_details: z.boolean().default(true),
    /** El precio de cada servicio (si lo tiene). */
    show_prices: z.boolean().default(true),
    /** Las fotos (o iniciales) de quienes atienden. */
    show_staff_photos: z.boolean().default(true),
    /** El cargo y la descripción de quienes atienden. */
    show_staff_details: z.boolean().default(true),
    /** El calendario al lado de los horarios (pantallas anchas) o arriba. */
    calendar_layout: z.enum(BOOKING_CALENDAR_LAYOUTS).default('side'),
    /** Los horarios como cuadrícula de botones o como lista. */
    slot_style: z.enum(BOOKING_SLOT_STYLES).default('grid'),
    /** Primer día de la semana del calendario. */
    week_start: z.enum(['monday', 'sunday']).default('monday'),
});
export type BookingDisplay = z.infer<typeof bookingDisplaySchema>;

/**
 * v0.1.378 — Los textos de la página que cada empresa puede cambiar (vacío =
 * el de siempre). Se editan tocándolos en la vista previa del constructor.
 */
export const BOOKING_LABEL_DEFAULTS = {
    service: 'Elige el servicio',
    staff: '¿Con quién?',
    date: 'Elige el día y la hora',
    details: 'Tus datos',
    submit: 'Confirmar cita',
    done: '¡Tu cita quedó agendada!',
} as const;
export type BookingLabelKey = keyof typeof BOOKING_LABEL_DEFAULTS;
const labelText = z.string().trim().max(120).catch('').default('');
export const bookingLabelsSchema = z.object({
    service: labelText,
    staff: labelText,
    date: labelText,
    details: labelText,
    submit: labelText,
    done: labelText,
});
export type BookingLabels = z.infer<typeof bookingLabelsSchema>;

/** El texto que se ve: el propio o, vacío, el de siempre. */
export function bookingLabel(labels: Partial<BookingLabels> | null | undefined, key: BookingLabelKey): string {
    const own = labels?.[key];
    return typeof own === 'string' && own.trim() ? own.trim() : BOOKING_LABEL_DEFAULTS[key];
}

export const bookingSettingsSchema = z.object({
    title: z.string().max(200).default(''),
    description: z.string().max(5000).default(''),
    /** Dónde es la cita (dirección, «Videollamada»): se ve en la página, el correo y el .ics. */
    location: z.string().max(500).default(''),
    /** Color del botón y los detalles; null = el color de la marca. */
    accent_color: hexColor.nullable().default(null),
    show_logo: z.boolean().default(true),
    /** Sitios que pueden insertarla por iframe; vacío = cualquiera. */
    allowed_domains: z.array(z.string().max(253)).max(50).default([]),
    /** Con varias personas o recursos: el visitante elige (con «el primero disponible») o se asigna solo. */
    choose_staff: z.enum(['visitor', 'auto']).default('visitor'),
    /** Teléfono del cliente: pedirlo y si es obligatorio. */
    ask_phone: z.enum(['required', 'optional', 'hidden']).default('optional'),
    success_message: z.string().max(2000).default('Te enviamos la confirmación a tu correo.'),
    closed_message: z.string().max(1000).default('Esta agenda no está recibiendo reservas en este momento.'),
    captcha: z.boolean().default(false),
    /** Autorización de tratamiento de datos (Ley 1581): si la empresa la tiene activa. */
    data_consent: z.boolean().default(true),
    /**
     * v0.1.353 — Antes de agendar, el cliente confirma su correo con un código
     * de 6 dígitos que le llega ahí (así nadie reserva con el correo de otro).
     */
    verify_email: z.boolean().default(false),
    /** v0.1.353 — Rechazar correos temporales (mailinator, yopmail…). Las agendas nuevas nacen con esto prendido. */
    block_disposable_email: z.boolean().default(false),
    /** v0.1.353 — Lo que ve el cliente cuando su cita queda por confirmar. */
    pending_message: z
        .string()
        .max(2000)
        .default('Te avisaremos por correo cuando la confirmemos.'),
    /**
     * v0.1.354 — El diseño de la página con el motor de los formularios
     * (ADR-S94): null = el de siempre (`BOOKING_CLASSIC_THEME`). Un tema
     * dañado se lee como null en vez de tirar toda la configuración.
     */
    theme: publicThemeSchema.nullable().catch(null).default(null),
    /** v0.1.354 — Qué se muestra y cómo se distribuye la página. */
    display: bookingDisplaySchema.catch(() => bookingDisplaySchema.parse({})).prefault({}),
    /** v0.1.378 — Los títulos de cada paso, el botón y la confirmación (vacío = el de siempre). */
    labels: bookingLabelsSchema.catch(() => bookingLabelsSchema.parse({})).prefault({}),
    /**
     * v0.1.374 — Al agendar, llevar a esta página de gracias (https, con
     * variables `{{cita.servicio}}`, `{{cita.fecha}}`… después del dominio).
     * null = el mensaje de siempre.
     */
    redirect_url: redirectUrlSchema.nullable().catch(null).default(null),
    /** v0.1.374 — Segundos que se ve la confirmación antes de ir a la dirección. */
    redirect_delay: redirectDelaySchema,
    /** v0.1.374 (ADR-S97) — Medir conversiones en el sitio donde está insertada. */
    conversion: conversionSettingsSchema.catch(CONVERSION_SETTINGS_DEFAULT).prefault(CONVERSION_SETTINGS_DEFAULT),
    /** v0.1.374 — Guardar de dónde vino cada cita (campaña, clic del anuncio, página). */
    attribution: attributionSettingsSchema.catch(ATTRIBUTION_SETTINGS_DEFAULT).prefault(ATTRIBUTION_SETTINGS_DEFAULT),
});
export type BookingSettings = z.infer<typeof bookingSettingsSchema>;

/**
 * v0.1.354 — El diseño «de siempre» de la agenda: el clásico de los
 * formularios con el ancho, el relleno, el título y los pasos que tenía la
 * página antes del motor de temas (así nadie ve su agenda cambiar sola).
 */
export const BOOKING_CLASSIC_THEME: PublicTheme = publicThemeSchema.parse({
    layout: { width: 720, padding: 24, progress: 'steps' },
    typography: { title_size: 22 },
});

/** El tema que se ve: el guardado o el de siempre de la agenda. */
export function bookingTheme(settings: { theme?: unknown }): PublicTheme {
    return settings.theme ? readPublicTheme(settings.theme) : BOOKING_CLASSIC_THEME;
}

/**
 * v0.1.353 — La aprobación de citas. Mientras espera, la cita ocupa el lugar
 * (nadie más lo toma), no manda recordatorios ni crea el evento en el
 * calendario. Si nadie decide a tiempo, vence: se rechaza (o se confirma).
 */
export const BOOKING_APPROVAL_MAX_APPROVERS = 20;
export const bookingApprovalSchema = z.object({
    mode: z.enum(BOOKING_APPROVAL_MODES).default('none'),
    /** Horas para decidir (el plazo nunca pasa del inicio de la cita). */
    hours: z.number().int().min(1).max(168).default(24),
    /** Si nadie decide a tiempo. */
    on_timeout: z.enum(['decline', 'approve']).default('decline'),
    /** Quien atiende la cita (si es una persona del equipo) puede aprobarla. */
    staff_approves: z.boolean().default(true),
    /** Otras personas del equipo que aprueban (además de quien administra la lista). */
    approver_user_ids: z.array(z.number().int().positive()).max(BOOKING_APPROVAL_MAX_APPROVERS).default([]),
});
export type BookingApproval = z.infer<typeof bookingApprovalSchema>;

/** ¿Alguna cita de esta agenda puede quedar por confirmar? */
export function bookingUsesApproval(config: { approval: Pick<BookingApproval, 'mode'>; services: Array<Pick<BookingServiceItem, 'approval' | 'active'>> }): boolean {
    if (config.approval.mode !== 'none') return true;
    return config.services.some((s) => s.active && (s.approval === 'all' || s.approval === 'new_clients'));
}

/** ¿Este servicio pide aprobación? (`new_clients` lo resuelve el servidor con el historial del correo). */
export function serviceApprovalMode(approval: Pick<BookingApproval, 'mode'>, svc: Pick<BookingServiceItem, 'approval'> | null | undefined): BookingApprovalMode {
    const own = svc?.approval ?? 'inherit';
    return own === 'inherit' ? approval.mode : own;
}

/**
 * v0.1.350 — Lo que pasa cuando quien atiende cambia el evento de la cita en
 * su propio calendario (Google u Outlook): moverlo mueve la cita, borrarlo la
 * cancela. Al cliente se le avisa con el mismo correo que cuando el equipo la
 * cambia desde la app (`notify_client_on_team_change`).
 */
export const bookingCalendarSyncSchema = z.object({
    move: z.boolean().default(true),
    cancel: z.boolean().default(true),
});
export type BookingCalendarSync = z.infer<typeof bookingCalendarSyncSchema>;

/**
 * v0.1.387 — Cobrar al agendar con la conexión de cobro de la empresa
 * (Mercado Pago, Wompi o PayPal, ADR-S31): el dinero va a SU cuenta.
 * `required` = la cita queda «esperando el pago» con el horario apartado
 * `hold_minutes` y se confirma sola cuando llega el pago (si no, se libera);
 * `optional` = la cita se confirma igual y el cliente puede pagar desde la
 * confirmación, el correo o la página de su cita. Se cobra el precio del
 * servicio o un anticipo (fijo o un % del precio).
 */
export const BOOKING_PAYMENT_MODES = ['required', 'optional'] as const;
export type BookingPaymentMode = (typeof BOOKING_PAYMENT_MODES)[number];
export const BOOKING_PAYMENT_MODE_LABELS: Record<BookingPaymentMode, string> = {
    required: 'Pagar para confirmar la cita',
    optional: 'La cita se confirma y puede pagar después',
};
export const BOOKING_PAYMENT_AMOUNTS = ['full', 'deposit'] as const;
export type BookingPaymentAmount = (typeof BOOKING_PAYMENT_AMOUNTS)[number];
export const BOOKING_PAYMENT_HOLD_MIN = 10;
export const BOOKING_PAYMENT_HOLD_MAX = 240;
export const bookingPaymentSchema = z.object({
    enabled: z.boolean().catch(false).default(false),
    /** La conexión de cobro DEL EQUIPO (una privada no sirve: la cita no es de nadie del equipo). */
    connection_id: z.number().int().positive().nullable().catch(null).default(null),
    mode: z.enum(BOOKING_PAYMENT_MODES).catch('required').default('required'),
    /** Todo el precio del servicio o un anticipo. */
    amount: z.enum(BOOKING_PAYMENT_AMOUNTS).catch('full').default('full'),
    deposit_kind: z.enum(['fixed', 'percent']).catch('percent').default('percent'),
    /** Anticipo: el monto fijo, o el % del precio (1-100). */
    deposit_value: z.number().min(0).max(1_000_000_000_000).nullable().catch(null).default(null),
    /** Pagar para confirmar: cuántos minutos queda apartado el horario. */
    hold_minutes: z.number().int().min(BOOKING_PAYMENT_HOLD_MIN).max(BOOKING_PAYMENT_HOLD_MAX).catch(30).default(30),
    /** Moneda del cobro (Wompi sólo cobra en COP; PayPal no cobra en COP). */
    currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .catch('COP')
        .default('COP'),
    /** El concepto del cobro (vacío = «servicio · fecha»). */
    title: z.string().max(200).catch('').default(''),
    /** Al agendar: llevar directo a pagar, o mostrar el botón en la confirmación. */
    after: z.enum(['redirect', 'button']).catch('redirect').default('redirect'),
    button_label: z.string().max(60).catch('').default(''),
});
export type BookingPayment = z.infer<typeof bookingPaymentSchema>;

/**
 * v0.1.387 — Cuánto se cobra al agendar este servicio (null = no se cobra:
 * la agenda no cobra, el servicio está «sin cobro» o no tiene con qué calcular
 * el monto). Redondeado a 2 decimales; un anticipo fijo nunca pasa del precio.
 */
export function bookingPaymentAmount(
    payment: Pick<BookingPayment, 'enabled' | 'connection_id' | 'amount' | 'deposit_kind' | 'deposit_value'>,
    service: Pick<BookingServiceItem, 'price' | 'payment'> | null | undefined,
): { amount: number; kind: BookingPaymentAmount } | null {
    if (!payment.enabled || payment.connection_id === null || !service || service.payment === 'none') return null;
    const price = service.price !== null && Number.isFinite(service.price) ? service.price : null;
    let amount: number | null;
    if (payment.amount === 'full') amount = price;
    else if (payment.deposit_kind === 'fixed') {
        amount = payment.deposit_value;
        if (amount !== null && price !== null && price > 0) amount = Math.min(amount, price);
    } else {
        const pct = payment.deposit_value;
        amount = price !== null && pct !== null && pct > 0 && pct <= 100 ? (price * pct) / 100 : null;
    }
    if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;
    return { amount: Math.round(amount * 100) / 100, kind: payment.amount };
}

export const bookingConfigSchema = z.object({
    settings: bookingSettingsSchema.prefault({}),
    services: z.array(bookingServiceSchema).max(BOOKING_MAX_SERVICES).default([]),
    staff: z.array(bookingStaffSchema).max(BOOKING_MAX_STAFF).default([]),
    rules: bookingRulesSchema.prefault({}),
    mapping: bookingMappingSchema.prefault({}),
    questions: z.array(bookingQuestionSchema).max(BOOKING_MAX_QUESTIONS).default([]),
    notifications: bookingNotificationsSchema.prefault({}),
    calendar_sync: bookingCalendarSyncSchema.prefault({}),
    /** v0.1.353 */
    approval: bookingApprovalSchema.prefault({}),
    /** v0.1.387 */
    payment: bookingPaymentSchema.prefault({}),
});
export type BookingConfig = z.infer<typeof bookingConfigSchema>;

// ─────────────────────────── DTOs de la app ───────────────────────────

export interface BookingPageDto {
    id: number;
    list_id: number;
    name: string;
    enabled: boolean;
    config: BookingConfig;
    /** Dirección pública relativa (`/api/v1/public/b/:token`). */
    public_path: string;
    /** La dirección absoluta (dominio propio de la empresa si responde). */
    public_url?: string;
    public_origin?: string;
    /** v0.1.409 (ADR-S102) — la dirección rápida para los códigos de insertar (ver `FormDto`). */
    embed_origin?: string | null;
    bookings_count: number;
    last_booked_at: string | null;
    /** Citas futuras confirmadas (para el contador del panel). */
    upcoming_count: number;
    /** Lo que impide publicarla, en lenguaje claro (vacío = lista para publicar). */
    problems: string[];
    created_at: string;
    updated_at: string;
}

export const createBookingPageSchema = z.object({
    name: z.string().trim().min(1).max(120),
    config: bookingConfigSchema.optional(),
});
export type CreateBookingPageInput = z.infer<typeof createBookingPageSchema>;

export const updateBookingPageSchema = z.object({
    name: z.string().trim().min(1).max(120).optional(),
    enabled: z.boolean().optional(),
    config: bookingConfigSchema.optional(),
    /** Emite una dirección nueva: la anterior deja de funcionar. */
    regenerate_token: z.boolean().optional(),
});
export type UpdateBookingPageInput = z.infer<typeof updateBookingPageSchema>;

/** Vista previa del constructor: los horarios con la configuración EN EDICIÓN. */
export const bookingPreviewSlotsSchema = z.object({
    config: bookingConfigSchema,
    service_id: itemIdSchema,
    staff_id: z.union([itemIdSchema, z.literal('any')]).default('any'),
    duration: z.number().int().min(5).max(720).optional(),
    from: isoDate,
    to: isoDate,
});
export type BookingPreviewSlotsInput = z.infer<typeof bookingPreviewSlotsSchema>;

// ───────────────────── v0.1.350 — Calendario de cada persona ─────────────────────

export type BookingCalendarProvider = 'google_calendar' | 'outlook';

/**
 * «Mi calendario» (Ajustes → Cuenta): la conexión de Google Calendar u
 * Outlook que la PERSONA conectó para sus citas y qué calendarios usa. Vive
 * en `memberships.settings.agenda_calendar` (es suyo, por empresa).
 */
export const agendaCalendarPrefsSchema = z.object({
    connection_id: z.number().int().positive().nullable().default(null),
    /** En qué calendarios mira lo ocupado (vacío = el principal). */
    busy_calendars: z.array(calendarIdSchema).max(BOOKING_MAX_BUSY_CALENDARS).default([]),
    /** En cuál crea las citas (null = el principal). */
    write_calendar: calendarIdSchema.nullable().default(null),
});
export type AgendaCalendarPrefs = z.infer<typeof agendaCalendarPrefsSchema>;

export const updateMyAgendaCalendarSchema = z.object({
    busy_calendars: z.array(calendarIdSchema).max(BOOKING_MAX_BUSY_CALENDARS).optional(),
    write_calendar: calendarIdSchema.nullable().optional(),
});
export type UpdateMyAgendaCalendarInput = z.infer<typeof updateMyAgendaCalendarSchema>;

export const connectMyAgendaCalendarSchema = z.object({
    provider: z.enum(['google_calendar', 'outlook']),
});
export type ConnectMyAgendaCalendarInput = z.infer<typeof connectMyAgendaCalendarSchema>;

/** Un calendario de la cuenta conectada (sólo nombre y si se puede escribir). */
export interface AgendaCalendarItem {
    id: string;
    name: string;
    primary: boolean;
    can_write: boolean;
    color: string | null;
}

export interface MyAgendaCalendarDto {
    connection: {
        id: number;
        provider: BookingCalendarProvider;
        name: string;
        account: string | null;
        /** Por qué no se puede usar (autorización vencida), o null. */
        problem: string | null;
    } | null;
    busy_calendars: string[];
    write_calendar: string | null;
    /** Los calendarios de la cuenta (null = no se pudieron leer: `calendars_error`). */
    calendars: AgendaCalendarItem[] | null;
    calendars_error: string | null;
    /** Con qué se puede conectar (la app de Google o Microsoft la registra quien opera la plataforma). */
    providers: Array<{ key: BookingCalendarProvider; name: string; available: boolean }>;
    /** Las agendas donde la persona atiende con su calendario. */
    pages: Array<{ id: number; name: string; list_id: number; list_name: string; read_busy: boolean; create_events: boolean }>;
}

/** El estado del calendario de una persona, para el constructor (sin nombres de calendarios: son suyos). */
export interface BookingMemberCalendar {
    provider: BookingCalendarProvider;
    account: string | null;
    /** Cuántos calendarios mira para saber qué está ocupado. */
    busy_count: number;
    problem: string | null;
}

/** Lo que `bookingProblems` necesita saber del calendario de cada persona (por id de quien atiende). */
export type BookingStaffCalendars = Record<string, { provider: BookingCalendarProvider | null }>;

// ─────────────────────────── Público ───────────────────────────

export interface PublicBookingService {
    id: string;
    name: string;
    /** La duración por defecto. */
    duration_min: number;
    /** v0.1.349 — Todas las duraciones que puede elegir (la de por defecto incluida, de menor a mayor). */
    durations: number[];
    description: string;
    /** Precio legible con la moneda de la empresa («$ 80.000»), o null. */
    price_label: string | null;
    /** v0.1.349 — Cupos por horario (1 = individual). */
    seats: number;
    show_seats_left: boolean;
    /** v0.1.350 — Dónde es (sin enlaces: el de la videollamada llega al reservar). */
    location: BookingLocationPublic;
    /** v0.1.387 — Lo que se cobra al agendar (null = no se cobra). */
    pay?: { label: string; kind: BookingPaymentAmount; required: boolean } | null;
}

export interface BookingLocationPublic {
    kind: BookingLocationKind;
    label: string;
    detail: string;
}

export interface PublicBookingStaff {
    id: string;
    name: string;
    kind: 'user' | 'resource';
    /** Servicios que ofrece (ids). */
    services: string[];
    /** v0.1.349 — Cargo, unas líneas y la foto (dirección firmada, o null). */
    title: string;
    bio: string;
    photo_url: string | null;
}

export interface PublicBookingMeta {
    title: string;
    description: string;
    location: string;
    accent_color: string;
    logo_url: string | null;
    company: string;
    /** v0.1.381 — Con el logo oculto no va ni el logo ni el nombre de la empresa en su lugar. */
    show_logo?: boolean;
    /** Zona de la empresa: los horarios se calculan en ese reloj. */
    time_zone: string;
    time_zone_label: string;
    number_format: 'comma_dot' | 'dot_comma' | 'space_comma';
    services: PublicBookingService[];
    staff: PublicBookingStaff[];
    /** El visitante elige quién lo atiende (con «el primero disponible»). */
    choose_staff: boolean;
    ask_phone: 'required' | 'optional' | 'hidden';
    questions: PublicFormItem[];
    max_days_ahead: number;
    min_notice_min: number;
    /** v0.1.349 — Primer y último día reservables (zona de la empresa): la ventana corrida, hábil o el rango de fechas. */
    first_day?: string;
    last_day?: string;
    /** null = recibe reservas; si no, el mensaje de cerrado. */
    closed: string | null;
    success_message: string;
    stamp: string;
    captcha?: PublicFormCaptcha | null;
    data_consent?: PublicDataConsent | null;
    /** v0.1.353 — Pide el código del correo antes de agendar. */
    verify_email?: boolean;
    /** v0.1.353 — Lo que ve el cliente cuando su cita queda por confirmar. */
    pending_message?: string;
    /** v0.1.354 — Lo estructural del tema (clases, portada, panel dividido, avance, estilo de las opciones). */
    theme?: PublicThemeView;
    /** v0.1.354 — Qué se muestra y cómo se distribuye. */
    display?: BookingDisplay;
    /** v0.1.378 — Los textos propios de la página (vacío = el de siempre). */
    labels?: BookingLabels;
    /** v0.1.374 — Qué avisarle al sitio al agendar (null = nada). */
    conversion?: PublicConversion | null;
    /** v0.1.374 — La página de gracias tras agendar y cuántos segundos esperar antes. */
    redirect_url?: string | null;
    redirect_delay?: number;
}

/** Un horario libre: inicio y fin (ISO UTC) y quién puede atenderlo. */
export interface PublicBookingSlot {
    start: string;
    end: string;
    staff: string[];
    /** v0.1.349 — Grupal: cupos libres (el mayor entre quienes atienden). null = individual. */
    seats_left?: number | null;
}

export interface PublicBookingSlots {
    slots: PublicBookingSlot[];
    /** Primer día (zona de la empresa) en el que se puede reservar. */
    first_day: string;
    /** Último día (zona de la empresa) en el que se puede reservar. */
    last_day: string;
}

export const bookingSlotsQuerySchema = z.object({
    service: itemIdSchema,
    staff: z.union([itemIdSchema, z.literal('any')]).default('any'),
    from: isoDate,
    to: isoDate,
    /** v0.1.349 — La duración elegida (tiene que ser una de las del servicio). */
    duration: z.coerce.number().int().min(5).max(720).optional(),
});
export type BookingSlotsQuery = z.infer<typeof bookingSlotsQuerySchema>;

export const bookAppointmentSchema = z.object({
    service_id: itemIdSchema,
    staff_id: z.union([itemIdSchema, z.literal('any')]).default('any'),
    start: z.string().datetime({ offset: true }),
    /** v0.1.349 — La duración elegida (una de las del servicio; sin esto, la de por defecto). */
    duration_min: z.number().int().min(5).max(720).optional(),
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320),
    phone: z.string().trim().max(60).optional(),
    /** Preguntas extra: clave = id del campo como texto. */
    values: z.record(z.string().regex(/^\d{1,12}$/), z.unknown()).prefault({}),
    stamp: z.string().max(200),
    /** Campo trampa: una persona nunca lo ve ni lo llena. */
    hp: z.string().max(500).optional(),
    /** v0.1.520 — La clave del envío: un reintento (se perdió la confirmación) no se guarda dos veces. */
    send_id: z.string().regex(SEND_ID_RE).optional(),
    captcha: z.string().max(4096).optional(),
    consent: z.boolean().optional(),
    consent_version: z.number().int().positive().max(1_000_000).optional(),
    /** Zona horaria del visitante (para el correo). */
    time_zone: z.string().max(64).optional(),
    /** v0.1.353 — La prueba de que el correo es suyo (la devuelve `verify-code`). */
    email_proof: z.string().max(300).optional(),
    /** v0.1.374 — De dónde vino (la dirección del sitio o del enlace). */
    attribution: attributionInputSchema,
});
export type BookAppointmentInput = z.infer<typeof bookAppointmentSchema>;

/** v0.1.353 — Pedir el código de 6 dígitos al correo (antes de agendar). */
export const requestBookingCodeSchema = z.object({
    email: z.string().trim().email().max(320),
    stamp: z.string().max(200),
});
export type RequestBookingCodeInput = z.infer<typeof requestBookingCodeSchema>;

export const verifyBookingCodeSchema = z.object({
    email: z.string().trim().email().max(320),
    code: z.string().trim().regex(/^\d{6}$/, 'Son 6 números'),
});
export type VerifyBookingCodeInput = z.infer<typeof verifyBookingCodeSchema>;

/** v0.1.353 — Aprobar o rechazar una cita por confirmar (desde la ficha). */
export const decideBookingSchema = z.object({
    /** v0.1.387 — `mark_paid`: esperando el pago, el cliente pagó por otro medio (efectivo, transferencia). */
    decision: z.enum(['approve', 'decline', 'mark_paid']),
    /** Rechazar: el motivo que le llega al cliente (opcional). */
    reason: z.string().trim().max(500).optional(),
});
export type DecideBookingInput = z.infer<typeof decideBookingSchema>;

/** v0.1.353 — La cita de un registro, para el panel de la ficha. */
export interface RecordBookingDto {
    appointment_id: number;
    page_id: number;
    page_name: string;
    status: BookingStatus;
    service: string;
    staff: string;
    start: string;
    end: string;
    client_name: string;
    client_email: string;
    /** Por confirmar: hasta cuándo hay para decidir (ISO) y qué pasa si vence. */
    pending_until: string | null;
    on_timeout: 'decline' | 'approve' | null;
    /** ¿Quien mira puede aprobarla o rechazarla? */
    can_decide: boolean;
    decided_by_name: string | null;
    decided_at: string | null;
    decline_reason: string | null;
    /** v0.1.387 — Esperando el pago: hasta cuándo queda apartado el horario (ISO). */
    payment_until?: string | null;
    /** v0.1.387 — El cobro de la cita (null = no se cobra). */
    payment?: PublicAppointmentPayment | null;
    /** v0.1.387 — Esperando el pago: quien puede, la confirma a mano (pagó por otro medio). */
    can_mark_paid?: boolean;
    /** v0.1.387 — Quién la marcó pagada a mano y cuándo (null = el pago llegó por el proveedor, o no se marcó). */
    paid_marked_by_name?: string | null;
    paid_marked_at?: string | null;
}

/** Resumen de una cita (confirmación, página de gestión). */
export interface PublicAppointmentSummary {
    service: string;
    staff: string;
    start: string;
    end: string;
    status: BookingStatus;
    location: string;
    /** v0.1.350 — Cómo es la cita y el enlace de la videollamada (null = no tiene, o todavía se está creando). */
    location_kind: BookingLocationKind;
    meeting_url: string | null;
    client_name: string;
    time_zone: string;
    /** Enlaces del cliente (reprogramar / cancelar / agregar al calendario). */
    manage_url: string;
    ics_url: string;
    can_reschedule: boolean;
    can_cancel: boolean;
    /** Si no se puede reprogramar o cancelar: por qué (aviso mínimo, ya pasó). */
    locked_reason: string | null;
    /** v0.1.387 — El cobro de la cita (null = no se cobra). */
    payment?: PublicAppointmentPayment | null;
}

/** v0.1.387 — El cobro de una cita, como lo ve el cliente. */
export interface PublicAppointmentPayment {
    /** `pending` = falta pagar; `paid` = pagado; `expired` = venció sin pagar; `refunded`; `failed` = rechazado (puede reintentar). */
    status: 'pending' | 'paid' | 'expired' | 'refunded' | 'failed';
    amount_label: string;
    kind: BookingPaymentAmount;
    /** Pagar para confirmar. */
    required: boolean;
    /** La dirección para pagar (sólo mientras falta pagar). */
    url: string | null;
    /** Pagar para confirmar: hasta cuándo queda apartado el horario (ISO). */
    until: string | null;
    provider: string;
    button_label: string;
    /** El equipo la marcó pagada a mano (pagó por otro medio). */
    manual?: boolean;
}

export interface BookAppointmentResult {
    ok: true;
    appointment: PublicAppointmentSummary | null;
    /** v0.1.374 — Para el evento del sitio (valor, id único de la reserva). */
    conversion?: ConversionResult | null;
    /** v0.1.374 — La página de gracias con sus variables ya completas (null = no hay). */
    redirect_url?: string | null;
    /** v0.1.387 — Al agendar, ir directo a pagar (si la cita espera el pago y la agenda lo pide). */
    pay_redirect?: boolean;
}

export const rescheduleAppointmentSchema = z.object({
    start: z.string().datetime({ offset: true }),
    staff_id: z.union([itemIdSchema, z.literal('any')]).optional(),
    time_zone: z.string().max(64).optional(),
});
export type RescheduleAppointmentInput = z.infer<typeof rescheduleAppointmentSchema>;

export const cancelAppointmentSchema = z.object({
    reason: z.string().max(500).optional(),
});
export type CancelAppointmentInput = z.infer<typeof cancelAppointmentSchema>;

/** Lo que la página de gestión de una cita necesita (resumen + lo de la agenda para reprogramar). */
export interface PublicManageMeta {
    appointment: PublicAppointmentSummary;
    booking: PublicBookingMeta;
    service_id: string;
    staff_id: string;
}

// ─────────────────────────── Disparador ───────────────────────────

/** Lo que el disparador «Cuando se agenda, reprograma o cancela una cita» lleva al motor. */
export interface BookingEventInfo {
    page_id: number;
    page_name: string;
    event: BookingEvent;
    /**
     * Quién lo hizo: el cliente desde la página o el enlace, el equipo desde
     * la app, o (v0.1.350) quien atiende desde su propio calendario.
     */
    by: 'client' | 'team' | 'calendar';
    service: string;
    staff: string;
    /** ISO UTC. */
    start: string;
    end: string;
    /** Inicio y fin anteriores (sólo al reprogramar). */
    previous_start: string | null;
    previous_end: string | null;
    client_name: string;
    client_email: string;
    manage_url: string;
    cancel_url: string;
    time_zone: string;
    /** v0.1.350 — Dónde es («En persona · Cra. 7 #12-34») y el enlace de la videollamada. */
    location?: string;
    meeting_url?: string;
}

/**
 * ¿El evento coincide con el disparador? Sin página = cualquiera; sin eventos
 * = los tres de siempre (agendar, reprogramar, cancelar): los de la aprobación
 * se eligen a propósito.
 */
export function bookingTriggerMatches(cfg: Record<string, unknown>, info: Pick<BookingEventInfo, 'page_id' | 'event'>): boolean {
    const page = Number(cfg.booking_page_id);
    if (Number.isInteger(page) && page > 0 && page !== info.page_id) return false;
    const events = Array.isArray(cfg.events) ? cfg.events.filter((e): e is BookingEvent => (BOOKING_EVENTS as readonly string[]).includes(String(e))) : [];
    return events.length === 0 ? BOOKING_DEFAULT_EVENTS.includes(info.event) : events.includes(info.event);
}

/**
 * «martes 3 de noviembre de 2026, 10:00 a. m.» en el reloj de `timeZone`.
 * Lo usan los correos, los avisos y `{{cita.inicio}}`: una persona lo lee.
 */
export function formatBookingWhen(
    iso: string,
    timeZone: string,
    timeFormat: 'h24' | 'h12' = 'h24',
    opts: { year?: boolean; weekday?: boolean } = {},
): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const tz = timeZone || 'UTC';
    const parts = new Intl.DateTimeFormat('es-CO', {
        timeZone: tz,
        ...(opts.weekday === false ? {} : { weekday: 'long' }),
        day: 'numeric',
        month: 'long',
        ...(opts.year === false ? {} : { year: 'numeric' }),
    }).format(d);
    return `${parts}, ${formatBookingTime(iso, tz, timeFormat)}`;
}

/** «10:00» o «10:00 a. m.» en el reloj de `timeZone`. */
export function formatBookingTime(iso: string, timeZone: string, timeFormat: 'h24' | 'h12' = 'h24'): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = new Intl.DateTimeFormat('en-US', { timeZone: timeZone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0) % 24;
    const m = p.find((x) => x.type === 'minute')?.value ?? '00';
    if (timeFormat === 'h12') return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
    return `${String(h).padStart(2, '0')}:${m}`;
}

/** El valor de `{{cita.x}}` (vacío sin cita). Las fechas, legibles en la zona de la empresa. */
export function bookingMergeValue(info: BookingEventInfo | undefined | null, key: string, timeFormat: 'h24' | 'h12' = 'h24'): string {
    if (!info) return '';
    switch (key) {
        case 'evento':
            return BOOKING_EVENT_WORDS[info.event];
        case 'evento_clave':
            return info.event;
        case 'servicio':
            return info.service;
        case 'persona':
            return info.staff;
        case 'inicio':
            return formatBookingWhen(info.start, info.time_zone, timeFormat);
        case 'fin':
            return formatBookingWhen(info.end, info.time_zone, timeFormat);
        case 'hora':
            return formatBookingTime(info.start, info.time_zone, timeFormat);
        case 'inicio_iso':
            return info.start;
        case 'fin_iso':
            return info.end;
        case 'inicio_anterior':
            return info.previous_start ? formatBookingWhen(info.previous_start, info.time_zone, timeFormat) : '';
        case 'cliente':
            return info.client_name;
        case 'email':
            return info.client_email;
        case 'pagina':
            return info.page_name;
        case 'enlace_reprogramar':
            return info.manage_url;
        case 'enlace_cancelar':
            return info.cancel_url;
        case 'por':
            return info.by === 'team' ? 'el equipo' : info.by === 'calendar' ? 'quien atiende (desde su calendario)' : 'el cliente';
        case 'lugar':
            return info.location ?? '';
        case 'enlace_reunion':
            return info.meeting_url ?? '';
        default:
            return '';
    }
}

/** Una cita de ejemplo (la prueba de una automatización sin cita real). */
export function sampleBookingEvent(event: BookingEvent = 'booked', now: Date = new Date()): BookingEventInfo {
    const start = new Date(Math.ceil((now.getTime() + 2 * 86_400_000) / 3_600_000) * 3_600_000);
    const end = new Date(start.getTime() + 30 * 60_000);
    return {
        page_id: 0,
        page_name: 'Agenda (ejemplo)',
        event,
        by: 'client',
        service: 'Consulta (ejemplo)',
        staff: 'Quien atiende (ejemplo)',
        start: start.toISOString(),
        end: end.toISOString(),
        previous_start: event === 'rescheduled' ? new Date(start.getTime() - 86_400_000).toISOString() : null,
        previous_end: event === 'rescheduled' ? new Date(end.getTime() - 86_400_000).toISOString() : null,
        client_name: 'Cliente de ejemplo',
        client_email: 'cliente@ejemplo.com',
        manage_url: 'https://ejemplo.com/cita',
        cancel_url: 'https://ejemplo.com/cita?accion=cancelar',
        time_zone: 'UTC',
        location: 'Videollamada por Google Meet',
        meeting_url: 'https://meet.google.com/abc-defg-hij',
    };
}

/** Variables `{{cita.x}}` del disparador (para el selector del editor). */
export const BOOKING_MERGE_TAGS: ReadonlyArray<{ tag: string; label: string }> = [
    { tag: 'cita.evento', label: 'Qué pasó (agendada, reprogramada o cancelada)' },
    { tag: 'cita.servicio', label: 'Servicio' },
    { tag: 'cita.persona', label: 'Quién atiende' },
    { tag: 'cita.inicio', label: 'Inicio (fecha y hora)' },
    { tag: 'cita.fin', label: 'Fin (fecha y hora)' },
    { tag: 'cita.hora', label: 'Hora de inicio' },
    { tag: 'cita.inicio_anterior', label: 'Inicio anterior (al reprogramar)' },
    { tag: 'cita.inicio_iso', label: 'Inicio en formato ISO (para webhooks)' },
    { tag: 'cita.cliente', label: 'Nombre del cliente' },
    { tag: 'cita.email', label: 'Correo del cliente' },
    { tag: 'cita.lugar', label: 'Dónde es (dirección, teléfono o videollamada)' },
    { tag: 'cita.enlace_reunion', label: 'Enlace de la videollamada (Meet, Teams o el fijo)' },
    { tag: 'cita.pagina', label: 'Página de agenda' },
    { tag: 'cita.enlace_reprogramar', label: 'Enlace para reprogramar' },
    { tag: 'cita.enlace_cancelar', label: 'Enlace para cancelar' },
];

// ─────────────────────────── Ayudas puras ───────────────────────────

/** «$ 80.000» con los separadores de la empresa (el precio es sólo informativo). */
export function bookingPriceLabel(price: number | null, numberFormat: 'comma_dot' | 'dot_comma' | 'space_comma'): string | null {
    if (price === null) return null;
    const int = Math.round(price) === price;
    const fixed = int ? String(Math.round(price)) : price.toFixed(2);
    const [whole = '0', dec] = fixed.split('.');
    const sep = numberFormat === 'comma_dot' ? ',' : numberFormat === 'dot_comma' ? '.' : ' ';
    const decSep = numberFormat === 'comma_dot' ? '.' : ',';
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
    return `$ ${grouped}${dec ? `${decSep}${dec}` : ''}`;
}

/**
 * v0.1.387 — El monto de un cobro al agendar como lo lee el cliente: «$ 50.000
 * COP» (con los separadores de la empresa y la moneda del cobro).
 */
export function bookingPayLabel(amount: number, currency: string, numberFormat: 'comma_dot' | 'dot_comma' | 'space_comma'): string {
    return `${bookingPriceLabel(amount, numberFormat) ?? ''} ${currency}`.trim();
}

/** Id corto y estable para un servicio, una persona o un recordatorio nuevo. */
export function newBookingItemId(prefix = ''): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let s = prefix;
    while (s.length < 10) s += chars[Math.floor(Math.random() * chars.length)];
    return s.slice(0, 24);
}

const VIDEO_LATER = 'El enlace de la videollamada te llega en el correo de confirmación.';

/**
 * v0.1.350 — Dónde es la cita, como lo ve el cliente ANTES de reservar.
 * Nunca lleva un enlace: el de la videollamada (generado o fijo) recién
 * aparece cuando la cita existe.
 */
export function bookingLocationPublic(loc: BookingLocation, pageLocation: string): BookingLocationPublic {
    const page = pageLocation.trim();
    switch (loc.kind) {
        case 'video':
            return {
                kind: 'video',
                label: loc.video === 'meet' ? 'Videollamada por Google Meet' : loc.video === 'teams' ? 'Videollamada por Microsoft Teams' : 'Videollamada',
                detail: VIDEO_LATER,
            };
        case 'link':
            return { kind: 'link', label: 'Videollamada', detail: VIDEO_LATER };
        case 'in_person':
            return { kind: 'in_person', label: 'En persona', detail: [loc.address || page, loc.note].filter((x) => x.trim() !== '').join(' · ') };
        case 'phone':
            return {
                kind: 'phone',
                label: 'Por teléfono',
                detail: loc.phone === 'company' && loc.phone_number !== '' ? `Llámanos al ${loc.phone_number}.` : 'Te llamamos al teléfono que nos dejes.',
            };
        default:
            return { kind: 'page', label: page, detail: '' };
    }
}

/** El nombre de la plataforma de una videollamada ya creada. */
export function meetingProviderLabel(provider: string | null | undefined): string {
    if (provider === 'meet') return 'Google Meet';
    if (provider === 'teams') return 'Microsoft Teams';
    return '';
}

/**
 * v0.1.350 — Dónde es una cita YA reservada, en una línea («Videollamada por
 * Google Meet», «En persona · Cra. 7 #12-34 · Toca el timbre»). Es lo que va
 * en el correo, el .ics, el evento del calendario y `{{cita.lugar}}`; el
 * enlace va aparte (`{{cita.enlace_reunion}}`).
 */
export function bookingLocationText(loc: BookingLocation, pageLocation: string, meeting: { url: string | null; provider: string | null } = { url: null, provider: null }): string {
    const page = pageLocation.trim();
    switch (loc.kind) {
        case 'video':
        case 'link': {
            const p = meetingProviderLabel(meeting.provider);
            return [p ? `Videollamada por ${p}` : 'Videollamada', loc.note].filter((x) => x.trim() !== '').join(' · ');
        }
        case 'in_person':
            return ['En persona', loc.address || page, loc.note].filter((x) => x.trim() !== '').join(' · ');
        case 'phone':
            return [loc.phone === 'company' && loc.phone_number !== '' ? `Por teléfono: llámanos al ${loc.phone_number}` : 'Por teléfono: te llamamos', loc.note]
                .filter((x) => x.trim() !== '')
                .join(' · ');
        default:
            return page;
    }
}

/**
 * ¿Puede esta persona atender un servicio por videollamada? Sí, si su
 * calendario genera la que pide el servicio (Google → Meet, Outlook → Teams)
 * y agrega las citas a su calendario, o si tiene un enlace fijo.
 */
export function staffVideoProblem(
    staff: Pick<BookingStaff, 'kind' | 'create_events' | 'meeting_url'>,
    video: BookingVideoProvider,
    provider: BookingCalendarProvider | null,
): string | null {
    if (staff.meeting_url.trim() !== '') return null;
    if (staff.kind === 'resource') return 'ponle un enlace de videollamada fijo (un recurso no tiene calendario)';
    const fits = provider !== null && (video === 'auto' || (video === 'meet' ? provider === 'google_calendar' : provider === 'outlook'));
    if (!fits) {
        if (provider === null) return 'conecta su calendario (lo hace la persona en Ajustes → Cuenta → Mi calendario) o ponle un enlace de videollamada fijo';
        return video === 'meet'
            ? 'Google Meet necesita un Google Calendar y su calendario es de Outlook: cambia la videollamada a «La del calendario de quien atiende» o ponle un enlace fijo'
            : 'Microsoft Teams necesita un calendario de Outlook y su calendario es de Google: cambia la videollamada a «La del calendario de quien atiende» o ponle un enlace fijo';
    }
    if (!staff.create_events) return 'activa «Agregar cada cita a su calendario» (la videollamada se crea en ese evento) o ponle un enlace fijo';
    return null;
}

/** Lo que hay que completar antes de poder publicar (en lenguaje claro). */
export function bookingProblems(
    config: BookingConfig,
    fields: ReadonlyArray<{ id: number; type: string }>,
    /** v0.1.350 — El calendario de cada persona (sin esto no se revisa la videollamada). */
    opts: {
        staffCalendars?: BookingStaffCalendars;
        /** v0.1.387 — La conexión de cobro elegida (undefined = no se revisa; null = ya no existe o no es del equipo). */
        paymentConnection?: { provider: CollectionProvider } | null;
    } = {},
): string[] {
    const out: string[] = [];
    const typeOf = new Map(fields.map((f) => [f.id, f.type]));
    const m = config.mapping;
    if (m.start_field_id === null || typeOf.get(m.start_field_id) !== 'datetime') {
        out.push('Elige el campo de fecha y hora donde se guarda el inicio de la cita (Campos de la lista).');
    }
    if (!config.services.some((s) => s.active)) out.push('Agrega al menos un servicio.');
    const r = config.rules;
    if (r.window_mode === 'range' && (r.range_start === null || r.range_end === null || r.range_start > r.range_end)) {
        out.push('Elige desde y hasta qué fecha se puede agendar (Reglas).');
    }
    for (const svc of config.services) {
        if (svc.active && svc.hours !== null && !svc.hours.some((d) => d.length > 0)) {
            out.push(`El servicio «${svc.name}» tiene un horario propio vacío: agrégale un tramo o quítalo.`);
        }
    }
    const staff = config.staff.filter((s) => s.active);
    if (staff.length === 0) out.push('Agrega al menos una persona o recurso que atienda.');
    if (staff.some((s) => s.kind === 'user') && m.person_field_id === null) {
        out.push('Elige el campo Persona donde se guarda quién atiende (Campos de la lista).');
    }
    if (staff.some((s) => s.kind === 'resource') && m.resource_field_id === null) {
        out.push('Elige el campo donde se guarda el recurso (Campos de la lista).');
    }
    if (staff.some((s) => s.kind === 'user' && s.staff_user_id === null)) out.push('Hay una persona sin elegir en «Quién atiende».');
    for (const s of staff) {
        const week = s.availability.week.some((d) => d.length > 0);
        const extra = s.availability.exceptions.some((e) => !e.closed && e.intervals.length > 0);
        if (!week && !extra) out.push(`«${staffLabel(s)}» no tiene horario: agrégale al menos un tramo.`);
    }
    // v0.1.350 — Dónde es cada servicio.
    for (const svc of config.services) {
        if (!svc.active) continue;
        const loc = svc.location;
        if (loc.kind === 'link' && loc.url === '') out.push(`Escribe el enlace de la videollamada de «${svc.name}» (Servicios → Dónde es).`);
        if (loc.kind === 'in_person' && loc.address === '' && config.settings.location.trim() === '') {
            out.push(`Escribe la dirección de «${svc.name}» (Servicios → Dónde es).`);
        }
        if (loc.kind === 'phone' && loc.phone === 'client' && config.settings.ask_phone === 'hidden') {
            out.push(`«${svc.name}» es por teléfono: pide el teléfono del cliente (Campos de la lista → Lo que se le pregunta al cliente).`);
        }
        if (loc.kind === 'phone' && loc.phone === 'company' && loc.phone_number === '') {
            out.push(`Escribe el número al que llama el cliente para «${svc.name}» (Servicios → Dónde es).`);
        }
        if (loc.kind === 'video' && opts.staffCalendars) {
            for (const st of staff) {
                if (!staffOffers(st, svc.id)) continue;
                const why = staffVideoProblem(st, loc.video, opts.staffCalendars[st.id]?.provider ?? null);
                if (why) out.push(`«${staffLabel(st)}» no puede atender «${svc.name}» por videollamada: ${why}.`);
            }
        }
    }
    // SMS (ADR-S82): los recordatorios por SMS necesitan la conexión y el teléfono del cliente.
    const sms = config.notifications.sms_reminders;
    if (sms.enabled) {
        if (sms.connection_id === null) out.push('Elige la conexión de SMS de los recordatorios (Correos y recordatorios).');
        if (m.phone_field_id === null) out.push('Elige el campo donde se guarda el teléfono del cliente (Campos de la lista): sin él no hay a quién mandarle el SMS.');
        if (config.settings.ask_phone === 'hidden') out.push('La página no pide el teléfono: pídelo (opcional u obligatorio) para mandar los recordatorios por SMS.');
        if (config.notifications.reminders.length === 0) out.push('Agrega al menos un recordatorio (por ejemplo, 24 horas antes) para mandarlo por SMS.');
        if (sms.text.trim() === '') out.push('Escribe el texto del recordatorio por SMS.');
    }
    // v0.1.387 — Cobrar al agendar.
    const pay = config.payment;
    if (pay.enabled) {
        if (pay.connection_id === null || opts.paymentConnection === null) {
            out.push('Elige con qué cuenta se cobra al agendar (Ajustes → Cobrar al agendar).');
        } else if (opts.paymentConnection) {
            const why = collectionCurrencyError(opts.paymentConnection.provider, pay.currency);
            if (why) out.push(`${why} (Ajustes → Cobrar al agendar).`);
        }
        if (pay.amount === 'deposit' && (pay.deposit_value === null || pay.deposit_value <= 0 || (pay.deposit_kind === 'percent' && pay.deposit_value > 100))) {
            out.push(pay.deposit_kind === 'percent' ? 'Escribe el % del anticipo, entre 1 y 100 (Ajustes → Cobrar al agendar).' : 'Escribe el monto del anticipo (Ajustes → Cobrar al agendar).');
        } else if (pay.connection_id !== null) {
            for (const svc of config.services) {
                if (!svc.active || svc.payment === 'none') continue;
                if (bookingPaymentAmount(pay, svc) === null) {
                    out.push(`«${svc.name}» no tiene precio y la agenda cobra al agendar: ponle un precio o márcalo sin cobro (Servicios).`);
                }
            }
        }
    }
    return out;
}

/** Nombre de quien atiende para los mensajes (la persona se nombra en el servidor). */
export function staffLabel(s: Pick<BookingStaff, 'name' | 'kind' | 'staff_user_id'>): string {
    if (s.name.trim() !== '') return s.name.trim();
    return s.kind === 'resource' ? 'Recurso sin nombre' : 'Persona del equipo';
}

/** ¿Este servicio lo ofrece esta persona o recurso? */
export function staffOffers(staff: Pick<BookingStaff, 'services'>, serviceId: string): boolean {
    return staff.services.length === 0 || staff.services.includes(serviceId);
}

/** v0.1.349 — Las duraciones que el cliente puede elegir (la de por defecto incluida), de menor a mayor. */
export function serviceDurations(svc: Pick<BookingServiceItem, 'duration_min' | 'durations'>): number[] {
    return [...new Set([svc.duration_min, ...svc.durations])].sort((a, b) => a - b);
}

/** La duración pedida si el servicio la ofrece; si no (o sin pedir), la de por defecto. */
export function pickServiceDuration(svc: Pick<BookingServiceItem, 'duration_min' | 'durations'>, requested: number | null | undefined): number {
    if (requested === null || requested === undefined) return svc.duration_min;
    return serviceDurations(svc).includes(requested) ? requested : svc.duration_min;
}

/** Las reglas que valen para un servicio: las suyas donde las tiene, las de la página donde no. */
export function serviceRules(rules: BookingRules, svc: Pick<BookingServiceItem, 'buffer_before_min' | 'buffer_after_min' | 'min_notice_min' | 'slot_interval_min'>): BookingRules {
    return {
        ...rules,
        buffer_before_min: svc.buffer_before_min ?? rules.buffer_before_min,
        buffer_after_min: svc.buffer_after_min ?? rules.buffer_after_min,
        min_notice_min: svc.min_notice_min ?? rules.min_notice_min,
        slot_interval_min: svc.slot_interval_min ?? rules.slot_interval_min,
    };
}

/** «30 min», «1 h», «1 h 30 min». */
export function durationLabel(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h === 0) return `${m} min`;
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Configuración de arranque de una página: un servicio y la persona que la crea. */
export function defaultBookingConfig(input: {
    listName: string;
    userId: number | null;
    fields: ReadonlyArray<{ id: number; type: string; slug: string; label: string }>;
    /** v0.1.349 — Zona de la empresa: sugiere el país de los festivos (Bogotá → Colombia). */
    timeZone?: string | null;
}): BookingConfig {
    const country = input.timeZone === undefined ? 'CO' : holidayCountryForTimeZone(input.timeZone) ?? 'CO';
    const pick = (types: readonly string[], hints: RegExp): number | null => {
        const byHint = input.fields.find((f) => types.includes(f.type) && hints.test(`${f.slug} ${f.label}`));
        return (byHint ?? input.fields.find((f) => types.includes(f.type)))?.id ?? null;
    };
    const pickHint = (types: readonly string[], hints: RegExp): number | null =>
        input.fields.find((f) => types.includes(f.type) && hints.test(`${f.slug} ${f.label}`))?.id ?? null;
    return bookingConfigSchema.parse({
        // v0.1.353 — las agendas nuevas no aceptan correos temporales.
        settings: { title: input.listName, block_disposable_email: true },
        services: [{ id: newBookingItemId('svc'), name: 'Cita', duration_min: 30 }],
        staff:
            input.userId !== null
                ? [{ id: newBookingItemId('stf'), kind: 'user', staff_user_id: input.userId, availability: { holiday_country: country } }]
                : [],
        mapping: {
            start_field_id: pick(['datetime'], /fecha|inicio|hora|start|cita/i),
            end_field_id: pickHint(['datetime'], /fin\b|termina|end/i),
            duration_field_id: pick(['duration'], /duraci/i),
            person_field_id: pick(['user'], /profesional|responsable|asesor|atiende|persona|asignad/i),
            service_field_id: pickHint(['select', 'text'], /servicio|tipo|motivo|service/i),
            name_field_id: pickHint(['text'], /cliente|nombre|paciente|name/i),
            email_field_id: pick(['email'], /correo|email|mail/i),
            phone_field_id: pick(['phone'], /tel|celular|whatsapp|phone/i),
            status_field_id: pickHint(['select'], /estado|status/i),
        },
    });
}
