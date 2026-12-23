import { z } from 'zod';
import { idSchema } from './common';
import { APPROVER_ROLE_LABELS } from './approvals';
import { guestLevelSchema, type GuestLevel } from './guest';
import type { RolePermissions, Scope } from './list-permissions';
import type { Capability, Role } from './membership';

/**
 * Revisión de accesos — Ajustes → Personas → «Revisión de accesos». Quién ve y
 * hace qué (personas, equipos, roles e invitados), por qué, y qué está abierto
 * hacia afuera; con el recorte ahí mismo. Todo lo calcula el servidor con las
 * mismas funciones que deciden el acceso.
 */

/** Días sin uso a partir de los cuales un acceso se señala como olvidado. */
export const ACCESS_IDLE_DAYS = 90;
/** Personas (o invitados) por página. */
export const ACCESS_PAGE_SIZE = 25;
/** Registros sueltos de un invitado que viajan en el listado (el resto, al abrirlo). */
export const ACCESS_GUEST_RECORDS_SHOWN = 30;
/** Filas de la vista «Ver como…» por página. */
export const ACCESS_PREVIEW_PAGE_SIZE = 25;
/** Accesos de invitado que se recortan de una vez. */
export const ACCESS_CUT_MAX = 200;

// ─────────── Niveles de acceso a una lista ───────────

/**
 * Los niveles listos para usar de una lista (v0.1.126): los usan la pantalla de
 * permisos de la lista y la revisión de accesos. Ocultar campos va aparte.
 */
export const LIST_ACCESS_LEVELS = ['none', 'read', 'own', 'collab', 'full'] as const;
export type ListAccessLevel = (typeof LIST_ACCESS_LEVELS)[number];

export const LIST_ACCESS_LEVEL_PERMS: Record<ListAccessLevel, Pick<RolePermissions, 'view' | 'create' | 'edit' | 'delete'>> = {
    none: { view: 'none', create: false, edit: 'none', delete: 'none' },
    read: { view: 'all', create: false, edit: 'none', delete: 'none' },
    own: { view: 'own', create: true, edit: 'own', delete: 'own' },
    collab: { view: 'all', create: true, edit: 'all', delete: 'none' },
    full: { view: 'all', create: true, edit: 'all', delete: 'all' },
};

export const LIST_ACCESS_LEVEL_LABELS: Record<ListAccessLevel, { label: string; hint: string }> = {
    none: { label: 'Sin acceso', hint: 'No ve esta lista.' },
    read: { label: 'Solo mirar', hint: 'Ve todos los registros, no puede tocarlos.' },
    own: { label: 'Solo lo suyo', hint: 'Ve y edita únicamente los registros que creó.' },
    collab: { label: 'Colaborar', hint: 'Ve y edita todo, pero no elimina.' },
    full: { label: 'Control total', hint: 'Ve, crea, edita y elimina cualquier registro.' },
};

/** El nivel que describe un acceso, o `null` si es una combinación propia. */
export function listAccessLevelOf(p: Pick<RolePermissions, 'view' | 'create' | 'edit' | 'delete'> | null | undefined): ListAccessLevel | null {
    if (!p) return null;
    return (
        LIST_ACCESS_LEVELS.find((id) => {
            const l = LIST_ACCESS_LEVEL_PERMS[id];
            return l.view === p.view && l.create === p.create && l.edit === p.edit && l.delete === p.delete;
        }) ?? null
    );
}

/**
 * Un acceso con otro nivel, SIN tocar lo que ya tenía escondido o de sólo
 * lectura: cambiar el nivel nunca vuelve a mostrar un campo oculto.
 */
export function withListAccessLevel(current: RolePermissions | null | undefined, level: ListAccessLevel): RolePermissions {
    const readonly = current?.readonly_field_ids ?? [];
    return {
        ...LIST_ACCESS_LEVEL_PERMS[level],
        fields_hidden: [...(current?.fields_hidden ?? [])],
        ...(readonly.length > 0 ? { readonly_field_ids: [...readonly] } : {}),
    };
}

// ─────────── De dónde sale un acceso ───────────

export type AccessReviewSource =
    /** Administra la empresa: todo, siempre. */
    | { kind: 'admin' }
    /** Excepción para esta persona en esta lista. */
    | { kind: 'person' }
    /** Por sus equipos (el más permisivo). */
    | { kind: 'teams'; teams: Array<{ id: number; name: string }> }
    /** La lista tiene una fila para su rol propio. */
    | { kind: 'custom_role'; name: string }
    /** Por su rol; `configured`: la lista cambió lo que hace ese rol. */
    | { kind: 'role'; name: string; configured: boolean }
    /** Invitado: le compartieron la lista entera. */
    | { kind: 'shared_list' }
    /** Invitado: no le compartieron la lista (sólo registros sueltos, o nada). */
    | { kind: 'not_shared' }
    /** Un equipo sin acceso propio en la lista: decide el rol de cada persona. */
    | { kind: 'each_role' };

export function accessSourceText(s: AccessReviewSource): string {
    switch (s.kind) {
        case 'admin':
            return 'Administra la empresa';
        case 'person':
            return 'Excepción para esta persona';
        case 'teams':
            return s.teams.length === 1 ? `Por el equipo ${s.teams[0]!.name}` : `Por sus equipos: ${s.teams.map((t) => t.name).join(', ')}`;
        case 'custom_role':
            return `Por su rol ${s.name}, ajustado en esta lista`;
        case 'role':
            return s.configured ? `Por su rol ${s.name}, ajustado en esta lista` : `Por su rol ${s.name}`;
        case 'shared_list':
            return 'Le compartieron la lista entera';
        case 'not_shared':
            return 'Sólo los registros que le compartieron';
        case 'each_role':
            return 'Según el rol de cada persona';
    }
}

/** «Todo», «Lo suyo», «Lo asignado», «Nada». */
export const SCOPE_LABELS: Record<Scope, string> = { all: 'Todo', assigned: 'Lo asignado', own: 'Lo suyo', none: 'Nada' };

/** Lo mismo en una frase, para un tooltip o un archivo. */
export const SCOPE_HINTS: Record<Scope, string> = {
    all: 'Todos los registros de la lista',
    assigned: 'Los que tiene asignados y los que creó',
    own: 'Sólo los que creó',
    none: 'Ninguno',
};

/** «Ve todo · crea · edita lo suyo» (una celda de Excel, una tarjeta). */
export function accessSummaryText(a: { view: Scope; create: boolean; edit: Scope; delete: Scope }): string {
    if (a.view === 'none' && !a.create) return 'Sin acceso';
    const what: Record<Exclude<Scope, 'none'>, string> = { all: 'todo', assigned: 'lo asignado', own: 'lo suyo' };
    const parts = [`Ve ${a.view === 'none' ? 'nada' : what[a.view]}`];
    if (a.create) parts.push('crea');
    if (a.edit !== 'none') parts.push(`edita ${what[a.edit]}`);
    if (a.delete !== 'none') parts.push(`elimina ${what[a.delete]}`);
    return parts.join(' · ');
}

// ─────────── Personas, equipos y roles ───────────

export const ACCESS_SUBJECT_KINDS = ['person', 'team', 'role'] as const;
export type AccessSubjectKind = (typeof ACCESS_SUBJECT_KINDS)[number];

/**
 * `active`: entra; `pending`: no aceptó la invitación (sin contraseña todavía);
 * `not_joined`: tiene cuenta, pero no entró nunca a esta empresa; `disabled`: su
 * cuenta está desactivada.
 */
export type AccessPersonState = 'active' | 'pending' | 'not_joined' | 'disabled';

export interface AccessPerson {
    user_id: number;
    name: string;
    email: string;
    role: Role;
    /** El nombre de su rol propio, o el de su rol base. */
    role_name: string;
    teams: Array<{ id: number; name: string }>;
    state: AccessPersonState;
    /** Entra como parte de la agencia que administra la empresa. */
    via_agency: boolean;
    /** Última vez que usó ESTA empresa (`null`: no entró desde `seen_since`, que es desde cuándo se anota). */
    last_seen_at: string | null;
    seen_since: string;
    /** Lleva más de `ACCESS_IDLE_DAYS` sin entrar. */
    idle: boolean;
}

export interface AccessGroupRef {
    id: string;
    name: string;
    /** Cuántas personas lo tienen. */
    member_count: number;
    color: string | null;
    /** Sólo roles propios: el rol del que parte. */
    base_name: string | null;
}

export interface AccessPeoplePage {
    items: AccessPerson[];
    total: number;
    page: number;
    page_size: number;
}

export interface AccessReviewList {
    list_id: number;
    slug: string;
    name: string;
    icon: string | null;
    color: string | null;
    /** Lo que hace de verdad: el acceso de la lista Y las funciones de su rol. */
    view: Scope;
    create: boolean;
    edit: Scope;
    delete: Scope;
    source: AccessReviewSource;
    /** La lista le daría más, pero su rol no tiene esa función. */
    limited_by_role: boolean;
    /** Los registros nacen (y se borran) en otra app: «WooCommerce» o «WordPress». */
    mirror_of: string | null;
    hidden_fields: Array<{ id: number; label: string }>;
    readonly_fields: Array<{ id: number; label: string }>;
    /** Invitados: registros sueltos de esta lista que hoy puede abrir. */
    shared_records: number;
}

export interface AccessSubjectDetail {
    kind: AccessSubjectKind;
    id: string;
    name: string;
    /** Sólo personas. */
    person: AccessPerson | null;
    member_count: number | null;
    /** Todo, siempre: no hay nada que recortar por lista. */
    full_access: boolean;
    /** ¿Se le puede cambiar el acceso a una lista desde aquí? */
    editable: boolean;
    /** Lo que puede hacer en la empresa (funciones de su rol). `null` en un equipo. */
    capabilities: Capability[] | null;
    lists: AccessReviewList[];
}

/** Cuántos registros alcanza a ver en cada lista, y cuántos hay. */
export interface AccessReach {
    lists: Array<{ list_id: number; reach: number; total: number }>;
}

/** «Ver como…»: una lista tal como la ve esa persona, sólo para mirar. */
export interface AccessPreview {
    list_id: number;
    list_name: string;
    columns: Array<{ id: number; label: string; type: string; readonly: boolean }>;
    rows: Array<{ id: number; cells: string[]; can_edit: boolean; can_delete: boolean }>;
    total: number;
    page: number;
    page_size: number;
    /** Campos de la lista que no ve. */
    hidden_fields: string[];
}

const accessPageQuerySchema = z.object({
    q: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const accessPeopleQuerySchema = accessPageQuerySchema.extend({
    /** `1`: sólo quienes llevan mucho sin entrar. */
    idle: z.literal('1').optional(),
});
export type AccessPeopleQuery = z.infer<typeof accessPeopleQuerySchema>;

export const accessPreviewQuerySchema = z.object({
    q: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).max(400).default(1),
});
export type AccessPreviewQuery = z.infer<typeof accessPreviewQuerySchema>;

/** Cambiar el acceso de UNA persona a una o varias listas (`inherit`: quitar su excepción). */
export const setPersonAccessSchema = z.object({
    list_ids: z.array(idSchema).min(1).max(ACCESS_CUT_MAX),
    access: z.enum([...LIST_ACCESS_LEVELS, 'inherit']),
});
export type SetPersonAccessInput = z.infer<typeof setPersonAccessSchema>;

// ─────────── Invitados ───────────

/**
 * Por qué un registro compartido ya no abre, o vale menos de lo que dice:
 * quien lo compartió ya no está; ya no ve ese registro; ya no lo puede editar
 * («puede editar» baja a «puede comentar»); el registro está en la papelera.
 */
export type GuestShareIssue = 'sharer_gone' | 'sharer_cannot_see' | 'sharer_cannot_edit' | 'record_trashed';

/** `who`: el nombre de quien compartió, si se sabe. */
export function guestShareIssueText(issue: GuestShareIssue, who: string | null): string {
    const by = who ?? 'quien lo compartió';
    switch (issue) {
        case 'sharer_gone':
            return `Ya no abre: ${by} ya no está en el equipo`;
        case 'sharer_cannot_see':
            return `Ya no abre: ${by} ya no ve este registro`;
        case 'sharer_cannot_edit':
            return `Hoy sólo comenta: ${by} ya no puede editarlo`;
        case 'record_trashed':
            return 'Ya no abre: el registro está en la papelera';
    }
}

export interface AccessGuestList {
    list_id: number;
    slug: string;
    name: string;
    level: GuestLevel;
    /** Quién la compartió y cuándo, si quedó en la bitácora. */
    shared_by: string | null;
    shared_at: string | null;
}

export interface AccessGuestRecord {
    share_id: number;
    record_id: number;
    list_id: number;
    list_slug: string;
    list_name: string;
    title: string;
    level: GuestLevel;
    /** Lo que vale hoy (`null`: ya no abre). */
    effective: GuestLevel | null;
    issue: GuestShareIssue | null;
    shared_by: string | null;
    shared_at: string;
}

export interface AccessGuest {
    user_id: number;
    name: string;
    email: string;
    state: AccessPersonState;
    last_seen_at: string | null;
    seen_since: string;
    /** Lleva más de `ACCESS_IDLE_DAYS` sin entrar. */
    idle: boolean;
    lists: AccessGuestList[];
    records: AccessGuestRecord[];
    /** Todos los que tiene (en `records` viajan los primeros). */
    records_total: number;
    /** De esos, los que hoy ya no abren. */
    records_dead: number;
}

export const ACCESS_GUEST_FILTERS = ['all', 'whole_list', 'dead', 'idle'] as const;
export type AccessGuestFilter = (typeof ACCESS_GUEST_FILTERS)[number];

export const accessGuestsQuerySchema = accessPageQuerySchema.extend({
    filter: z.enum(ACCESS_GUEST_FILTERS).default('all'),
    /** Sólo quienes tienen algo de esta lista. */
    list_id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
});
export type AccessGuestsQuery = z.infer<typeof accessGuestsQuerySchema>;

export interface AccessGuestsPage {
    items: AccessGuest[];
    total: number;
    page: number;
    page_size: number;
    counts: Record<AccessGuestFilter, number>;
}

/** Un acceso de invitado: una lista entera, un registro suelto o todo lo que tiene. */
export const accessGuestItemSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('list'), user_id: idSchema, list_id: idSchema }),
    z.object({ kind: z.literal('record'), share_id: idSchema }),
    z.object({ kind: z.literal('guest'), user_id: idSchema }),
]);
export type AccessGuestItem = z.infer<typeof accessGuestItemSchema>;

/**
 * Recortar accesos de invitados, de a uno o varios. `lower` sólo BAJA (lo que ya
 * está en ese nivel o menos queda igual). `renew`: volver a abrir, a nombre de
 * quien lo pide, los registros que dejaron de abrir.
 */
export const cutGuestAccessSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('remove'), items: z.array(accessGuestItemSchema).min(1).max(ACCESS_CUT_MAX) }),
    z.object({ action: z.literal('lower'), level: guestLevelSchema.exclude(['edit']), items: z.array(accessGuestItemSchema).min(1).max(ACCESS_CUT_MAX) }),
    z.object({ action: z.literal('renew'), items: z.array(accessGuestItemSchema).min(1).max(ACCESS_CUT_MAX) }),
]);
export type CutGuestAccessInput = z.infer<typeof cutGuestAccessSchema>;

export interface CutGuestAccessResult {
    /** Accesos que cambiaron. */
    changed: number;
    /** Los que ya no existían o no hacía falta tocar. */
    skipped: number;
    /** Invitados que se quedaron sin nada y salieron de la empresa. */
    guests_removed: string[];
}

// ─────────── Hacia afuera ───────────

export const ACCESS_OUTSIDE_KINDS = [
    'public_list',
    'public_dashboard',
    'form',
    'booking',
    'shop',
    'widget',
    'portal',
    'token',
    'app',
    'webhook',
    'inbound_hook',
] as const;
export type AccessOutsideKind = (typeof ACCESS_OUTSIDE_KINDS)[number];

export const ACCESS_OUTSIDE_LABELS: Record<AccessOutsideKind, { title: string; help: string }> = {
    public_list: { title: 'Listas públicas', help: 'Cualquiera con el enlace ve los campos que se publican, sin cuenta.' },
    public_dashboard: { title: 'Tableros con enlace público', help: 'Cualquiera con el enlace ve sus gráficos y números.' },
    form: { title: 'Formularios', help: 'Cualquiera con el enlace crea registros; no ve los que ya hay.' },
    booking: { title: 'Agendas', help: 'Cualquiera con el enlace ve los horarios libres y reserva una cita.' },
    shop: { title: 'Tiendas', help: 'Cualquiera ve el catálogo publicado y hace pedidos.' },
    widget: { title: 'Widgets para tu sitio', help: 'Botones de contacto que se ven en las páginas donde los pegaste.' },
    portal: { title: 'Portal del cliente', help: 'Cada cliente entra con su enlace y ve sólo su propia ficha.' },
    token: { title: 'Tokens de la API', help: 'Programas que leen o cambian datos con el acceso de quien creó el token.' },
    app: { title: 'Asistentes conectados', help: 'Apps que alguien del equipo autorizó: trabajan con su mismo acceso.' },
    webhook: { title: 'Webhooks', help: 'Direcciones a las que se les mandan los datos de un registro cuando algo pasa.' },
    inbound_hook: { title: 'Webhooks de entrada', help: 'Direcciones que ponen en marcha una automatización cuando otra app las llama.' },
};

export interface AccessOutsideItem {
    /** Único dentro de su grupo (el id del objeto). */
    id: string;
    kind: AccessOutsideKind;
    name: string;
    /** Una línea: de qué lista es, a dónde manda, con el acceso de quién. */
    detail: string;
    /** Los campos que muestra (o que pide), cuando se sabe. */
    fields: string[];
    /** Cuántos registros alcanza, cuando se sabe. */
    records: number | null;
    /** `open`: funciona hoy; `expired`: venció; `off`: el plan no lo incluye o quien lo creó ya no está. */
    state: 'open' | 'expired' | 'off';
    state_note: string | null;
    /** Algo que conviene mirar (muestra correos o teléfonos, sin uso hace mucho). */
    warning: string | null;
    last_used_at: string | null;
    created_at: string | null;
    expires_at: string | null;
    /** Los últimos 4 caracteres de su enlace o secreto (nunca el resto). */
    hint: string | null;
    /** Ruta de su ajuste en la app. */
    href: string | null;
    /** Tokens y apps conectadas: se pueden revocar desde aquí. */
    revocable: boolean;
}

export interface AccessOutside {
    groups: Array<{ kind: AccessOutsideKind; items: AccessOutsideItem[]; total: number }>;
}

// ─────────── Avisos ───────────

export type AccessNotice =
    | { kind: 'guest_whole_list'; list_id: number; list_name: string; people: number; editors: number }
    | { kind: 'shares_dead'; who: string | null; reason: 'gone' | 'cannot_see'; records: number }
    | { kind: 'guests_idle'; people: number }
    | { kind: 'members_idle'; people: number }
    | { kind: 'tokens_idle'; tokens: number }
    | { kind: 'public_contact'; list_id: number; list_name: string; list_slug: string; fields: string[] };

/** El aviso en una línea; el detalle vive en cada pestaña. */
export function accessNoticeText(n: AccessNotice): string {
    const people = (c: number): string => (c === 1 ? '1 persona' : `${c} personas`);
    switch (n.kind) {
        case 'guest_whole_list': {
            const edit = n.editors === 0 ? '' : n.editors === n.people ? (n.people === 1 ? ' y puede cambiarla' : ' y pueden cambiarla') : ` (${n.editors} ${n.editors === 1 ? 'puede' : 'pueden'} cambiarla)`;
            return `${people(n.people)} de afuera ${n.people === 1 ? 've' : 'ven'} la lista entera «${n.list_name}»${edit}`;
        }
        case 'shares_dead': {
            const one = n.records === 1;
            if (n.who === null) return `${one ? '1 registro compartido dejó' : `${n.records} registros compartidos dejaron`} de abrir: quien ${one ? 'lo' : 'los'} compartió ya no está`;
            const what = `${one ? '1 registro que compartió dejó' : `${n.records} registros que compartió dejaron`} de abrir`;
            return n.reason === 'gone' ? `${n.who} ya no está en el equipo y ${what}` : `${n.who} ya no ve lo que compartió: ${what}`;
        }
        case 'guests_idle':
            return `${people(n.people)} de afuera ${n.people === 1 ? 'lleva' : 'llevan'} más de ${ACCESS_IDLE_DAYS} días sin entrar y ${n.people === 1 ? 'conserva' : 'conservan'} su acceso`;
        case 'members_idle':
            return `${people(n.people)} del equipo ${n.people === 1 ? 'lleva' : 'llevan'} más de ${ACCESS_IDLE_DAYS} días sin entrar`;
        case 'tokens_idle':
            return n.tokens === 1 ? `Un token de la API lleva más de ${ACCESS_IDLE_DAYS} días sin usarse` : `${n.tokens} tokens de la API llevan más de ${ACCESS_IDLE_DAYS} días sin usarse`;
        case 'public_contact':
            return `La lista pública «${n.list_name}» le muestra a cualquiera: ${n.fields.join(', ')}`;
    }
}

export interface AccessReviewSummary {
    counts: { people: number; admins: number; guests: number; outside: number };
    notices: AccessNotice[];
    teams: AccessGroupRef[];
    roles: AccessGroupRef[];
}

// ─────────── Descarga ───────────

export const accessExportQuerySchema = z.object({
    format: z.enum(['xlsx', 'csv']).default('xlsx'),
    /** Sólo CSV: qué parte (un CSV tiene una sola tabla). */
    section: z.enum(['people', 'guests', 'outside']).default('people'),
});
export type AccessExportQuery = z.infer<typeof accessExportQuerySchema>;

export const ACCESS_ROLE_LABELS: Record<Role, string> = { ...APPROVER_ROLE_LABELS, client: 'Cliente (portal)', guest: 'Invitado' };
