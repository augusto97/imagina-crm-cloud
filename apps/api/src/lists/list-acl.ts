import {
    CONFIGURABLE_ROLES,
    customRoleKey,
    defaultRolePermissions,
    formulaDependencies,
    jsonbKeyForField,
    listPermissionsSchema,
    mostPermissive,
    readonlyFieldIdsOf,
    teamIdsOf,
    type ConfigurableRole,
    type List,
    type ListPermissions,
    type RolePermissions,
    type Role,
    type Scope,
    type Capability,
    withDependentComputed as dependentComputed,
    type GuestLevel,
} from '@imagina-base/shared';
import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { canAny } from '../authz/can';
import { records } from '../db/schema';

/**
 * ACL por lista — enforcement de los permisos por rol (`settings.permissions`).
 *
 * Reglas:
 *  - `admin` (y el owner del workspace) tiene acceso total: scope `all` siempre.
 *  - `client` no toca el admin (va al portal): scope `none`.
 *  - manager/agent/viewer usan el ACL de la lista; si no hay ACL configurada,
 *    caen a los defaults que reflejan las capabilities globales.
 *  - Prioridad de los accesos: persona > equipo (C1) > rol.
 */

/**
 * Quién pide, para el ACL por lista. `role` es el rol BASE del workspace;
 * C1 — `teamIds`: los equipos de la persona en esta empresa (acceso por
 * equipo y el alcance «los asignados» por un campo «Equipo»). Lo arma el
 * TenantGuard una vez por request (`req.tenant.teamIds`); un llamador interno
 * que no lo trae se evalúa sin equipos (nunca da MÁS acceso del debido).
 */
export interface AclSubject extends AclExtras {
    userId: number;
    role: Role;
}

/**
 * v0.1.525 — Un registro compartido con un invitado, YA recortado a lo que hoy
 * puede quien lo compartió (`by`, con su acceso vigente): si esa persona ya no
 * ve el registro, el acceso no se carga; si no lo edita, `level` baja.
 */
export interface GuestShare {
    listId: number;
    level: GuestLevel;
    /** Quién lo compartió: lo compartido nunca muestra ni deja editar más que él. */
    by: AclSubject;
}

/**
 * C3 — Registros sueltos compartidos con un INVITADO (`record_shares`): id del
 * registro → lista, nivel y quién compartió. Los arma SÓLO `loadGuestShares`
 * (el TenantGuard y los avisos).
 */
export type GuestShares = ReadonlyMap<number, GuestShare>;

/**
 * Lo que el TenantGuard resuelve una vez por request además del rol y viaja
 * con quien pide: equipos (C1), rol propio y capacidades efectivas (C2) y los
 * registros compartidos de un invitado (C3). Un llamador interno que no lo
 * trae se evalúa sin equipos, sin rol propio y sin registros compartidos —
 * nunca con MÁS acceso del debido salvo las capacidades, que caen a las del
 * rol base: por eso todo actor armado desde un request pasa por `aclOf`.
 */
export interface AclExtras {
    teamIds?: readonly number[];
    customRoleId?: number | null;
    capabilities?: readonly Capability[];
    shares?: GuestShares;
}

/** Copia de los extras de un actor (para rearmarlo sin perder nada). */
export function aclExtras(s: AclExtras): AclExtras {
    return { teamIds: s.teamIds, customRoleId: s.customRoleId, capabilities: s.capabilities, shares: s.shares };
}

/**
 * v0.1.525 — El mismo invitado, sólo con los registros sueltos de ESTA lista:
 * lo que no ve quien le compartió algo en otra lista no cuenta aquí. Quien no
 * lo llama esconde de más, nunca de menos. Para el equipo no cambia nada.
 */
export function sharesInList<T extends AclExtras>(who: T, listId: number): T {
    if (!who.shares || who.shares.size === 0) return who;
    const here = new Map([...who.shares].filter(([, s]) => s.listId === listId));
    return here.size === who.shares.size ? who : { ...who, shares: here };
}

function subjectOf(who: AclSubject | Role, userId?: number): AclSubject {
    return typeof who === 'string' ? { role: who, userId: userId ?? 0, teamIds: [] } : who;
}

const NO_ACCESS: RolePermissions = { view: 'none', create: false, edit: 'none', delete: 'none', fields_hidden: [] };

/** Normaliza `settings.permissions` a un doc completo con defaults por rol. */
export function resolvePermissions(settings: Record<string, unknown>): ListPermissions {
    const raw = settings.permissions;
    const parsed = listPermissionsSchema.safeParse(raw);
    const base: ListPermissions = parsed.success
        ? parsed.data
        : { permissions: {}, assignment_field_id: null, users: {}, teams: {}, assignment_team_field_id: null };
    // Rellenar los roles configurables faltantes con defaults.
    const permissions: Record<string, RolePermissions> = { ...base.permissions };
    for (const role of CONFIGURABLE_ROLES) {
        if (!permissions[role]) permissions[role] = defaultRolePermissions(role);
    }
    return {
        permissions,
        assignment_field_id: base.assignment_field_id,
        users: base.users ?? {},
        teams: base.teams ?? {},
        assignment_team_field_id: base.assignment_team_field_id ?? null,
    };
}

/**
 * Permiso efectivo para esta lista.
 *
 * v0.1.138 — si la lista fue compartida con ESTA persona (`users[userId]`),
 * ese acceso MANDA sobre el de su rol: es el punto de compartir con alguien
 * puntual sin cambiarle el rol en todo el workspace. `admin` queda afuera a
 * propósito (siempre tiene acceso total) y `client` va por el portal.
 *
 * C1 — después de la persona, el acceso de sus EQUIPOS (lo más permisivo de
 * cada eje entre todos los que tienen acceso; un campo se oculta sólo si
 * todos lo ocultan) y, al final, el de su rol.
 */
export function effectivePermissions(
    settings: Record<string, unknown>,
    who: AclSubject | Role,
    userId?: number,
): RolePermissions {
    return explainPermissions(settings, subjectOf(who, userId)).perms;
}

/**
 * De dónde sale el acceso de alguien a una lista (la «Revisión de accesos» lo
 * cuenta con palabras): una excepción para esa persona, sus equipos, su rol
 * propio, su rol base (`configured`: la lista lo cambió; si no, lo que ese rol
 * hace en cualquier lista) o, para un invitado, que le compartieron la lista.
 */
export type AccessSource =
    | { kind: 'admin' }
    | { kind: 'client' }
    | { kind: 'person' }
    | { kind: 'teams'; team_ids: number[] }
    | { kind: 'custom_role'; custom_role_id: number }
    | { kind: 'role'; role: ConfigurableRole; configured: boolean }
    | { kind: 'shared_list' }
    | { kind: 'not_shared' };

/**
 * El acceso y su porqué, resueltos JUNTOS: `effectivePermissions` es esta misma
 * función sin la explicación, así lo que se le muestra a quien administra no se
 * puede separar de lo que el servidor deja hacer. `doc`: los permisos de la
 * lista ya leídos (quien evalúa la misma lista para cientos de personas no los
 * valida de nuevo en cada una).
 */
export function explainPermissions(
    settings: Record<string, unknown>,
    subject: AclSubject,
    given?: ListPermissions,
): { perms: RolePermissions; source: AccessSource } {
    const role = subject.role;
    if (role === 'admin') {
        return { perms: { view: 'all', create: true, edit: 'all', delete: 'all', fields_hidden: [] }, source: { kind: 'admin' } };
    }
    if (role === 'client') {
        return { perms: NO_ACCESS, source: { kind: 'client' } };
    }
    const doc = given ?? resolvePermissions(settings);
    // C3 — un INVITADO entra a una lista SÓLO si se la compartieron (acceso por
    // persona). Sin eso no ve nada de la lista (los registros sueltos que le
    // compartieron se suman aparte, en `scopeWhere`/`rowInScope`) y ve los
    // campos que ve el rol Lector: el invitado nunca ve más que un lector.
    if (role === 'guest') {
        const own = subject.userId > 0 ? doc.users[String(subject.userId)] : undefined;
        const viewerHidden = doc.permissions.viewer?.fields_hidden ?? [];
        // v0.1.525 — ni más que quien le compartió cada registro suelto: lo
        // oculto y lo de sólo lectura de ESA persona también valen para él. Si
        // le compartieron la lista entera para editar, los sueltos no suman
        // nada y manda el acceso de la lista.
        const by = own && own.edit !== 'none' ? [] : sharersOf(subject).map((s) => explainPermissions(settings, s, doc).perms);
        const hidden = new Set([...(own?.fields_hidden ?? []), ...viewerHidden, ...by.flatMap((p) => p.fields_hidden)]);
        const readonly = new Set([...readonlyFieldIdsOf(own), ...by.flatMap((p) => readonlyFieldIdsOf(p))]);
        return {
            perms: {
                ...(own ?? NO_ACCESS),
                delete: 'none',
                fields_hidden: [...hidden],
                ...(readonly.size > 0 ? { readonly_field_ids: [...readonly] } : {}),
            },
            source: { kind: own ? 'shared_list' : 'not_shared' },
        };
    }
    if (subject.userId > 0) {
        const own = doc.users[String(subject.userId)];
        if (own) return { perms: creatorSeesOwn(own), source: { kind: 'person' } };
    }
    const teamIds = (subject.teamIds ?? []).filter((t) => doc.teams[String(t)] !== undefined);
    const byTeam = mostPermissive(teamIds.map((t) => doc.teams[String(t)]!));
    if (byTeam) return { perms: creatorSeesOwn(byTeam), source: { kind: 'teams', team_ids: teamIds } };
    // C2 — rol PROPIO: su fila en la lista si la tiene; si no, hereda la de su base.
    if (subject.customRoleId) {
        const own = doc.permissions[customRoleKey(subject.customRoleId)];
        if (own) return { perms: creatorSeesOwn(own), source: { kind: 'custom_role', custom_role_id: subject.customRoleId } };
    }
    const base = role as ConfigurableRole;
    const saved = (settings.permissions as { permissions?: Record<string, unknown> } | null | undefined)?.permissions;
    return {
        perms: creatorSeesOwn(doc.permissions[role] ?? defaultRolePermissions(base)),
        source: { kind: 'role', role: base, configured: !!saved && typeof saved === 'object' && base in saved },
    };
}

/** v0.1.525 — Quienes le compartieron registros sueltos a este invitado, sin repetir. */
function sharersOf(who: AclExtras): AclSubject[] {
    const out = new Map<number, AclSubject>();
    // Un invitado no comparte: nunca se vuelve a entrar por aquí en cadena.
    for (const s of who.shares?.values() ?? []) if (s.by.role !== 'guest') out.set(s.by.userId, s.by);
    return [...out.values()];
}

/**
 * C3 — Ids de los registros compartidos con un invitado que alcanzan para la
 * acción: ver (cualquier nivel), editar (nivel «editar»). Borrar, nunca.
 */
export function sharedRecordIds(who: AclExtras, action: 'view' | 'edit' | 'delete'): number[] {
    if (!who.shares || who.shares.size === 0 || action === 'delete') return [];
    const out: number[] = [];
    for (const [id, s] of who.shares) if (action === 'view' || s.level === 'edit') out.push(id);
    return out;
}

/**
 * C3 — ¿Puede COMENTAR este registro? Del lado del equipo, quien lo ve lo
 * comenta (como siempre). Un invitado: si su nivel en el registro o en la
 * lista es «comentar» o «editar», o si su acceso a la lista le deja editarlo.
 */
export function canCommentOn(
    settings: Record<string, unknown>,
    who: AclSubject,
    row: { id: number; createdBy: number; data: unknown },
): boolean {
    if (who.role !== 'guest') return true;
    const share = who.shares?.get(row.id);
    if (share && (share.level === 'comment' || share.level === 'edit')) return true;
    const perms = effectivePermissions(settings, who);
    if (perms.view === 'none') return false;
    if (perms.comment === true) return true;
    return listRowInScope(settings, who, 'edit', row);
}

/**
 * C3 — ¿El invitado puede abrir esta lista? Sí si se la compartieron entera
 * (acceso por persona) o si le compartieron al menos un registro de ella.
 * Del lado del equipo no cambia nada (siempre `true`: el ACL de cada
 * registro decide como antes).
 */
export function guestCanOpenList(settings: Record<string, unknown>, who: AclSubject, listId: number): boolean {
    if (who.role !== 'guest') return true;
    if (effectivePermissions(settings, who).view !== 'none') return true;
    for (const s of who.shares?.values() ?? []) if (s.listId === listId) return true;
    return false;
}

/**
 * C3 — Campos que un invitado NUNCA ve además de los ocultos del lector: las
 * relaciones y lo que se trae a través de ellas (lookup / rollup: datos de
 * otras listas que no le compartieron), los botones (corren acciones de la
 * empresa) y lo que resume la operación interna que tampoco ve (tiempo
 * registrado, estado de una aprobación, avance de los checklists).
 */
export const GUEST_BLOCKED_FIELD_TYPES: readonly string[] = [
    'relation',
    'lookup',
    'rollup',
    'button',
    'time_tracked',
    'approval',
    'checklist_progress',
];

export function guestExtraHidden(fields: ReadonlyArray<{ id: number; type: string }>, who: { role: Role }): number[] {
    return who.role === 'guest' ? fields.filter((f) => GUEST_BLOCKED_FIELD_TYPES.includes(f.type)).map((f) => f.id) : [];
}

/**
 * Los campos que alguien NO ve en una lista (ids): los ocultos para su acceso
 * (`perms`), los que un invitado nunca ve, los que traen datos de listas que no
 * alcanza (`restricted`, SEC-36) y los calculados a partir de cualquiera de
 * ellos. Es la regla del listado de registros, con todo ya leído.
 */
export function hiddenFieldIds(
    fields: ReadonlyArray<{ id: number; slug: string; type: string; config?: Record<string, unknown> | null }>,
    perms: Pick<RolePermissions, 'fields_hidden'>,
    who: { role: Role },
    restricted: ReadonlySet<number>,
): Set<number> {
    const ids = new Set<number>([
        ...fields.filter((f) => perms.fields_hidden.includes(f.slug)).map((f) => f.id),
        ...guestExtraHidden(fields, who),
        ...restricted,
    ]);
    return withDependentComputed(fields, ids);
}

/**
 * C3 — Los ajustes de una lista que ve un invitado: sólo lo que la tabla y la
 * ficha necesitan. Nunca los accesos de otras personas, la publicación, el
 * portal ni los diseños (que piden datos de otras listas).
 */
export function guestSafeListSettings(settings: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of ['title_field_id', 'store_sync', 'site_sync', 'features'] as const) if (key in settings) out[key] = settings[key];
    return out;
}

/**
 * Los ajustes de una lista como los recibe alguien del EQUIPO en `GET /lists`
 * y en el bootstrap. Quien administra las listas (`manage_lists`) los recibe
 * enteros. El resto, sin lo que no le corresponde:
 *  - `permissions`: el acceso de los otros roles, personas y equipos;
 *  - `public`: el enlace público de la lista (su token) y sus dominios;
 *  - el portal: sólo si está encendido (ni su diseño ni las listas del cliente);
 *  - cobros y suscripciones: sólo las COLUMNAS (la tabla dibuja sus candados),
 *    no la conexión con la que se cobra.
 * Y una lista que la persona no puede ver (ver: nada) llega sin ajustes: el
 * menú la sigue nombrando, pero nada de su configuración viaja.
 * La interfaz de quien no administra sólo lee de aquí la marca de la tienda /
 * del sitio, las columnas con candado, el diseño de la ficha y el título.
 */
export function memberListSettings(
    settings: Record<string, unknown> | null | undefined,
    who: AclSubject,
    canManageLists: boolean,
): Record<string, unknown> {
    const src = settings ?? {};
    if (canManageLists || who.role === 'admin') return src;
    if (effectivePermissions(src, who).view === 'none') return {};
    const out: Record<string, unknown> = { ...src };
    for (const key of ['permissions', 'public', 'portal_template', 'portal_layout_v3'] as const) delete out[key];
    if (isRecord(src.portal)) out.portal = { enabled: src.portal.enabled === true };
    for (const key of ['collections', 'subscriptions'] as const) {
        const v = src[key];
        if (isRecord(v)) out[key] = 'fields' in v ? { fields: v.fields } : {};
    }
    return out;
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * v0.1.253 — Quien puede CREAR registros en una lista ve, como mínimo, los
 * que creó. El ajuste fino permitía guardar "Ver: nada" con "Crear: sí": la
 * persona creaba un registro y desaparecía al instante de su vista (reporte
 * de un cliente con el rol agente).
 */
function creatorSeesOwn(p: RolePermissions): RolePermissions {
    if (p.create && p.view === 'none') return { ...p, view: 'own' };
    return p;
}

/** Scope efectivo del rol para una acción. */
export function scopeFor(
    settings: Record<string, unknown>,
    who: AclSubject | Role,
    action: 'view' | 'edit' | 'delete',
    userId?: number,
): Scope {
    return effectivePermissions(settings, who, userId)[action];
}

/**
 * C4 — Campos que quien pide VE pero no puede cambiar en esta lista (ids). Vacío
 * para el admin (y el sistema, que corre como admin). Un campo oculto no está:
 * ocultar gana.
 */
export function readonlyFieldIdsFor(
    settings: Record<string, unknown>,
    who: AclSubject | Role,
    userId?: number,
): Set<number> {
    const perms = effectivePermissions(settings, who, userId);
    return new Set(readonlyFieldIdsOf(perms));
}

/** Un alcance, sólo si el rol tiene alguna de las capacidades que esa acción pide en el API. */
function scopeWith(who: AclSubject, scope: Scope, caps: readonly Capability[]): Scope {
    return canAny(who, caps) ? scope : 'none';
}

/**
 * Lo que alguien puede hacer de verdad con los registros de una lista: el
 * acceso de la lista Y las capacidades de su rol (el API pide las dos).
 */
export function actionsWithCapabilities(
    who: AclSubject,
    perms: RolePermissions,
): { view: Scope; create: boolean; edit: Scope; delete: Scope } {
    return {
        view: scopeWith(who, perms.view, ['view_records', 'view_own_records']),
        create: perms.create && canAny(who, ['create_records']),
        edit: scopeWith(who, perms.edit, ['edit_records', 'edit_own_records']),
        delete: scopeWith(who, perms.delete, ['delete_records', 'delete_own_records']),
    };
}

/**
 * `my_access` de una lista para quien pregunta: lo que ve pero no puede
 * cambiar (C4), lo que no ve (v0.1.470: la ficha no lo cuenta en «Otros
 * campos») y, desde v0.1.525, qué registros ve, crea, cambia y borra: antes
 * la pantalla sólo miraba las capacidades del rol y ofrecía «Nuevo registro»
 * o «Eliminar» donde la lista no lo deja. Nada de la configuración del ACL.
 * Un invitado no lo recibe: lo suyo depende de cada registro compartido.
 */
export function myListAccess(
    settings: Record<string, unknown>,
    subject: AclSubject | Role,
    userId?: number,
): NonNullable<List['my_access']> {
    const who = subjectOf(subject, userId);
    const perms = effectivePermissions(settings, who);
    const fields = {
        readonly_field_ids: [...new Set(readonlyFieldIdsOf(perms))],
        hidden_field_slugs: [...new Set(perms.fields_hidden)],
    };
    if (who.role === 'guest') return fields;
    const { view, create, edit, delete: del } = actionsWithCapabilities(who, perms);
    const doc = edit === 'assigned' || del === 'assigned' ? resolvePermissions(settings) : null;
    return {
        ...fields,
        view,
        create,
        edit,
        delete: del,
        ...(doc
            ? {
                  assignment: {
                      user_field_id: doc.assignment_field_id,
                      team_field_id: doc.assignment_team_field_id ?? null,
                      team_ids: [...(who.teamIds ?? [])],
                  },
              }
            : {}),
    };
}

/** Campos ocultos para el rol (Set de slugs). */
export function hiddenFieldsFor(
    settings: Record<string, unknown>,
    who: AclSubject | Role,
    userId?: number,
): Set<string> {
    return new Set(effectivePermissions(settings, who, userId).fields_hidden);
}

/** Claves JSONB (`f{id}`) de los campos de asignación de la lista (Persona y Equipo). */
export interface AssignmentKeys {
    user: string | null;
    team: string | null;
}

export function assignmentKeys(settings: Record<string, unknown>): AssignmentKeys {
    const doc = resolvePermissions(settings);
    return {
        user: doc.assignment_field_id ? jsonbKeyForField(doc.assignment_field_id) : null,
        team: doc.assignment_team_field_id ? jsonbKeyForField(doc.assignment_team_field_id) : null,
    };
}

/**
 * Condición SQL del alcance de la lista para quien pide y la acción, con los
 * campos de asignación de la lista. Es la forma corta de
 * `effectivePermissions` + `scopeWhere` que usan los listados.
 */
export function listScopeWhere(
    settings: Record<string, unknown>,
    who: AclSubject,
    action: 'view' | 'edit' | 'delete' = 'view',
): SQL | undefined {
    const scope = effectivePermissions(settings, who)[action];
    return scopeWhere(scope, who, assignmentKeys(settings), action);
}

/** ¿La fila cae en el alcance de la lista para quien pide y la acción? */
export function listRowInScope(
    settings: Record<string, unknown>,
    who: AclSubject,
    action: 'view' | 'edit' | 'delete',
    row: { id?: number; createdBy: number; data: unknown },
): boolean {
    // C3 — un registro compartido con el invitado (por id) alcanza.
    if (row.id !== undefined && sharedRecordIds(who, action).includes(row.id)) return true;
    const scope = effectivePermissions(settings, who)[action];
    const keys = assignmentKeys(settings);
    const data = (row.data ?? {}) as Record<string, unknown>;
    return rowInScope(scope, who, {
        createdBy: row.createdBy,
        assignmentValue: keys.user ? data[keys.user] : null,
        teamValue: keys.team ? data[keys.team] : null,
    });
}

/**
 * Condición SQL para el scope de LECTURA. Devuelve:
 *  - `undefined` → sin filtro (scope `all`).
 *  - `sql\`false\`` → deniega todo (scope `none`).
 *  - una condición → `own` (created_by) o `assigned` (campo = userId O
 *    created_by).
 *
 * v0.1.253 — `assigned` incluye además los que la persona CREÓ: un agente
 * con "los que tiene asignados" daba de alta un registro sin ponerse de
 * responsable y lo perdía en el acto (el admin sí lo veía). Y sin campo de
 * asignación elegido ya no deniega todo: queda en "los que creó".
 *
 * C1 — con un campo «Equipo» de asignación, `assigned` también incluye los
 * registros asignados a uno de los equipos de la persona.
 */
export function scopeWhere(
    scope: Scope,
    who: number | AclSubject,
    assignment: string | null | AssignmentKeys,
    /** C3 — para sumar los registros compartidos con un invitado. */
    action: 'view' | 'edit' | 'delete' = 'view',
): SQL | undefined {
    const base = baseScopeWhere(scope, who, assignment);
    if (typeof who === 'number' || scope === 'all') return base;
    const shared = sharedRecordIds(who, action);
    if (shared.length === 0) return base;
    const inShares = inArray(records.id, shared);
    return scope === 'none' ? inShares : or(base, inShares);
}

function baseScopeWhere(
    scope: Scope,
    who: number | AclSubject,
    assignment: string | null | AssignmentKeys,
): SQL | undefined {
    const actorUserId = typeof who === 'number' ? who : who.userId;
    const teamIds = typeof who === 'number' ? [] : (who.teamIds ?? []);
    const keys: AssignmentKeys =
        assignment === null || typeof assignment === 'string' ? { user: assignment, team: null } : assignment;
    if (scope === 'all') return undefined;
    if (scope === 'own') return eq(records.createdBy, actorUserId);
    if (scope === 'assigned') {
        const parts: SQL[] = [eq(records.createdBy, actorUserId)];
        // El campo user guarda un id numérico en JSONB.
        if (keys.user) parts.push(sql`(${records.data} ->> ${keyLit(keys.user)}) = ${String(actorUserId)}`);
        // C1 — el campo «Equipo» guarda un array de ids: alcanza con que
        // contenga UNO de los equipos de la persona.
        if (keys.team && teamIds.length > 0) parts.push(teamContainsAny(keys.team, teamIds));
        return parts.length === 1 ? parts[0] : or(...parts);
    }
    return sql`false`; // none
}

/** `data->'fN'` contiene alguno de los ids de equipo (un `@>` por equipo, con parámetros). */
export function teamContainsAny(key: string, teamIds: readonly number[]): SQL {
    const col = sql`(${records.data} -> ${keyLit(key)})`;
    return sql`(${sql.join(
        teamIds.slice(0, 100).map((t) => sql`${col} @> jsonb_build_array(${t}::bigint)`),
        sql` OR `,
    )})`;
}

/** La clave `f{id}` como literal (validada), igual que en el QueryBuilder. */
function keyLit(key: string): SQL {
    if (!/^f\d+$/.test(key)) throw new Error('Clave de campo inválida');
    return sql.raw(`'${key}'`);
}

/** ¿La fila (createdBy + valor de asignación) cae dentro del scope? */
export function rowInScope(
    scope: Scope,
    who: number | AclSubject,
    row: { createdBy: number; assignmentValue: unknown; teamValue?: unknown },
): boolean {
    const actorUserId = typeof who === 'number' ? who : who.userId;
    const teamIds = typeof who === 'number' ? [] : (who.teamIds ?? []);
    if (scope === 'all') return true;
    if (scope === 'none') return false;
    if (scope === 'own') return row.createdBy === actorUserId;
    // assigned (v0.1.253: o creado por la persona)
    if (row.createdBy === actorUserId || String(row.assignmentValue) === String(actorUserId)) return true;
    // C1 — o asignado a uno de sus equipos.
    if (teamIds.length > 0 && row.teamValue !== undefined && row.teamValue !== null) {
        return teamIdsOf(row.teamValue).some((t) => teamIds.includes(t));
    }
    return false;
}

/** Combina un scopeWhere con un where existente. */
export function andWhere(a: SQL | undefined, b: SQL | undefined): SQL | undefined {
    if (a && b) return and(a, b);
    return a ?? b;
}

// v0.1.525 — vive en shared: la pantalla esconde lo mismo que el servidor.
export function withDependentComputed(fields: Parameters<typeof dependentComputed>[0], hiddenIds: ReadonlySet<number>): Set<number> {
    return dependentComputed(fields, hiddenIds, formulaDependencies);
}

/**
 * El ACL guarda los campos ocultos por SLUG, y el slug es una etiqueta que se
 * puede cambiar: sin esto, renombrar el nombre interno de un campo (o
 * restaurarlo de la papelera con un sufijo) lo dejaba a la vista de todos los
 * roles, personas y equipos a los que se les había ocultado. Devuelve los
 * `settings` con `oldSlug` reemplazado por `newSlug` en CADA `fields_hidden`
 * (roles —también los propios—, personas y equipos), o `null` si no cambió
 * nada. `keepOld`: además conserva el viejo (restaurar con sufijo: el slug
 * viejo ya lo usa otro campo vivo, que no debe quedar a la vista por esto).
 * Se trabaja sobre el JSON crudo para no perder nada que el schema no conozca.
 */
export function renameHiddenFieldSlug(
    settings: Record<string, unknown>,
    oldSlug: string,
    newSlug: string,
    opts: { keepOld?: boolean } = {},
): Record<string, unknown> | null {
    const doc = settings.permissions;
    if (!isPlainObject(doc) || oldSlug === newSlug) return null;
    let changed = false;
    const mapRows = (rows: unknown): unknown => {
        if (!isPlainObject(rows)) return rows;
        const out: Record<string, unknown> = {};
        for (const [key, row] of Object.entries(rows)) {
            if (isPlainObject(row) && Array.isArray(row.fields_hidden) && row.fields_hidden.includes(oldSlug)) {
                const next = new Set<unknown>();
                for (const slug of row.fields_hidden) {
                    if (slug !== oldSlug) next.add(slug);
                    else {
                        if (opts.keepOld) next.add(oldSlug);
                        next.add(newSlug);
                    }
                }
                out[key] = { ...row, fields_hidden: [...next] };
                changed = true;
            } else out[key] = row;
        }
        return out;
    };
    const next = { ...doc, permissions: mapRows(doc.permissions), users: mapRows(doc.users), teams: mapRows(doc.teams) };
    if (doc.users === undefined) delete (next as Record<string, unknown>).users;
    if (doc.teams === undefined) delete (next as Record<string, unknown>).teams;
    return changed ? { ...settings, permissions: next } : null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}
