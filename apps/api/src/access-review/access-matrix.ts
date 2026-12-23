import {
    isThroughField,
    mirrorSourceName,
    readMirrorListMarker,
    readonlyFieldIdsOf,
    ACCESS_ROLE_LABELS,
    type AccessReviewList,
    type AccessReviewSource,
    type Field,
    type ListPermissions,
    type Role,
    type Scope,
} from '@imagina-base/shared';
import { asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { customRoles, lists, teams } from '../db/schema';
import type { FieldsService } from '../fields/fields.service';
import {
    actionsWithCapabilities,
    explainPermissions,
    hiddenFieldIds,
    resolvePermissions,
    sharesInList,
    type AccessSource,
    type AclSubject,
} from '../lists/list-acl';
import { ThroughEngine, restrictedThroughFields, type ThroughPlan } from '../records/through-fields';

/**
 * Todo lo que hace falta para decir qué ve y hace CUALQUIERA en CADA lista,
 * leído de una vez: las listas (con sus permisos ya validados), sus campos, los
 * caminos de sus búsquedas y resúmenes, y los nombres de equipos y roles. A
 * partir de ahí no se vuelve a consultar nada: evaluar a una persona o a 300 es
 * sólo cálculo, con las mismas funciones que usa el servidor en cada pedido.
 */
export interface AccessListRow {
    id: number;
    slug: string;
    name: string;
    icon: string | null;
    color: string | null;
    /** Sólo las claves que se usan aquí (los diseños pesan). */
    settings: Record<string, unknown>;
}

export interface AccessData {
    lists: AccessListRow[];
    byId: Map<number, AccessListRow>;
    docs: Map<number, ListPermissions>;
    settings: Map<number, Record<string, unknown>>;
    fields: Map<number, Field[]>;
    plans: Map<number, ThroughPlan[]>;
    teamNames: Map<number, string>;
    roleNames: Map<number, string>;
    /** Lo oculto ya calculado (muchas personas comparten el mismo resultado). */
    hiddenMemo: Map<string, Set<number>>;
}

const SETTINGS_KEYS = ['permissions', 'store_sync', 'site_sync', 'title_field_id'] as const;

export async function loadAccessData(tx: Tx, tenantId: number, fieldsService: FieldsService): Promise<AccessData> {
    const rows = await tx
        .select({
            id: lists.id,
            slug: lists.slug,
            name: lists.name,
            icon: lists.icon,
            color: lists.color,
            settings: sql<Record<string, unknown>>`jsonb_build_object(${sql.join(
                SETTINGS_KEYS.map((k) => sql`${sql.raw(`'${k}'`)}, ${lists.settings} -> ${sql.raw(`'${k}'`)}`),
                sql`, `,
            )})`,
        })
        .from(lists)
        .where(eq(lists.tenantId, tenantId))
        .orderBy(asc(lists.position), asc(lists.id));
    const listRows: AccessListRow[] = rows.map((r) => ({
        ...r,
        // `jsonb_build_object` pone `null` en lo que no está: como si no existiera.
        settings: Object.fromEntries(Object.entries(r.settings).filter(([, v]) => v !== null)),
    }));
    const fields = await fieldsService.listByListIdsWithinTx(tx, tenantId, listRows.map((l) => l.id));
    const teamRows = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tenantId, tenantId));
    const roleRows = await tx.select({ id: customRoles.id, name: customRoles.name }).from(customRoles).where(eq(customRoles.tenantId, tenantId));
    return {
        lists: listRows,
        byId: new Map(listRows.map((l) => [l.id, l])),
        docs: new Map(listRows.map((l) => [l.id, resolvePermissions(l.settings)])),
        settings: new Map(listRows.map((l) => [l.id, l.settings])),
        fields,
        plans: await throughPlans(tx, tenantId, fields),
        teamNames: new Map(teamRows.map((t) => [t.id, t.name])),
        roleNames: new Map(roleRows.map((r) => [r.id, r.name])),
        hiddenMemo: new Map(),
    };
}

/** Los caminos de las búsquedas y resúmenes, con TODOS los campos ya en memoria (sin una consulta por lista). */
async function throughPlans(tx: Tx, tenantId: number, fields: Map<number, Field[]>): Promise<Map<number, ThroughPlan[]>> {
    const byId = new Map<number, Field>();
    for (const own of fields.values()) for (const f of own) byId.set(f.id, f);
    const engine = new ThroughEngine({
        listByListIdWithinTx: (_tx, _tenant, listId) => Promise.resolve(fields.get(listId) ?? []),
        findAnyByIdWithinTx: (_tx, _tenant, id) => Promise.resolve(byId.get(id) ?? null),
    });
    const out = new Map<number, ThroughPlan[]>();
    for (const [listId, own] of fields) {
        if (!own.some((f) => isThroughField(f.type))) continue;
        // El filtro de un resumen no cambia de qué lista sale (y leería la zona horaria).
        const plain = own.map((f) => (f.type === 'rollup' ? { ...f, config: { ...f.config, filter_tree: undefined } } : f));
        out.set(listId, await engine.plans(tx, tenantId, listId, plain));
    }
    return out;
}

/** Lo que `subject` ve y hace en una lista, y por qué. */
export function evaluateList(data: AccessData, list: AccessListRow, subject: AclSubject): AccessReviewList {
    const who = sharesInList(subject, list.id);
    const { perms, source } = explainPermissions(list.settings, who, data.docs.get(list.id));
    const can = actionsWithCapabilities(who, perms);
    const mirror = readMirrorListMarker(list.settings);
    const fields = data.fields.get(list.id) ?? [];
    const hidden = hiddenOf(data, list, who, perms.fields_hidden);
    const readonly = new Set(readonlyFieldIdsOf(perms));
    const named = (f: Field): { id: number; label: string } => ({ id: f.id, label: f.label });
    return {
        list_id: list.id,
        slug: list.slug,
        name: list.name,
        icon: list.icon,
        color: list.color,
        view: can.view,
        // Una lista que viene de otra app: lo nuevo nace allá, y allá se borra.
        create: can.create && mirror === null,
        edit: can.edit,
        delete: mirror === null ? can.delete : 'none',
        source: namedSource(data, source, who),
        limited_by_role:
            source.kind !== 'admin' &&
            (narrower(can.view, perms.view) || narrower(can.edit, perms.edit) || narrower(can.delete, perms.delete) || (perms.create && !can.create)),
        mirror_of: mirror === null ? null : mirrorSourceName(mirror),
        hidden_fields: fields.filter((f) => hidden.has(f.id)).map(named),
        readonly_fields: fields.filter((f) => readonly.has(f.id) && !hidden.has(f.id)).map(named),
        shared_records: who.role === 'guest' ? (who.shares?.size ?? 0) : 0,
    };
}

function narrower(real: Scope, asked: Scope): boolean {
    return real === 'none' && asked !== 'none';
}

function hiddenOf(data: AccessData, list: AccessListRow, who: AclSubject, slugs: readonly string[]): Set<number> {
    if (who.role === 'admin') return new Set();
    const plans = data.plans.get(list.id) ?? [];
    const restricted = plans.length > 0 ? restrictedThroughFields(plans, data.settings, who, data.docs) : new Set<number>();
    const key = `${list.id}|${who.role === 'guest' ? 'g' : ''}|${[...new Set(slugs)].sort().join(',')}|${[...restricted].join(',')}`;
    let hit = data.hiddenMemo.get(key);
    if (!hit) {
        hit = hiddenFieldIds(data.fields.get(list.id) ?? [], { fields_hidden: [...slugs] }, who, restricted);
        data.hiddenMemo.set(key, hit);
    }
    return hit;
}

/** «Agente», o «Contador (base Lector)» para un rol propio. */
export function roleName(data: Pick<AccessData, 'roleNames'>, role: Role, customRoleId: number | null): string {
    const own = customRoleId !== null ? data.roleNames.get(customRoleId) : undefined;
    return own ? `${own} (base ${ACCESS_ROLE_LABELS[role]})` : ACCESS_ROLE_LABELS[role];
}

function namedSource(data: AccessData, s: AccessSource, who: AclSubject): AccessReviewSource {
    switch (s.kind) {
        case 'teams':
            return { kind: 'teams', teams: s.team_ids.map((id) => ({ id, name: data.teamNames.get(id) ?? `#${id}` })) };
        case 'custom_role':
            return { kind: 'custom_role', name: data.roleNames.get(s.custom_role_id) ?? '' };
        case 'role':
            return { kind: 'role', name: roleName(data, s.role, who.customRoleId ?? null), configured: s.configured };
        case 'client':
            return { kind: 'not_shared' };
        default:
            return { kind: s.kind };
    }
}

/**
 * Un EQUIPO no es una persona: sólo dice algo en las listas que le dieron
 * acceso propio; en las demás decide el rol de cada quien. Tampoco trae
 * funciones: esas también son del rol de cada persona.
 */
export function evaluateTeam(data: AccessData, list: AccessListRow, teamId: number): AccessReviewList {
    const own = data.docs.get(list.id)?.teams[String(teamId)];
    const mirror = readMirrorListMarker(list.settings);
    const base = { list_id: list.id, slug: list.slug, name: list.name, icon: list.icon, color: list.color, limited_by_role: false, mirror_of: mirror ? mirrorSourceName(mirror) : null, shared_records: 0 };
    if (!own) return { ...base, view: 'none', create: false, edit: 'none', delete: 'none', source: { kind: 'each_role' }, hidden_fields: [], readonly_fields: [] };
    const { perms } = explainPermissions(list.settings, { userId: 0, role: 'viewer', teamIds: [teamId] }, data.docs.get(list.id));
    const fields = data.fields.get(list.id) ?? [];
    const hidden = hiddenFieldIds(fields, perms, { role: 'viewer' }, new Set());
    const readonly = new Set(readonlyFieldIdsOf(perms));
    return {
        ...base,
        view: perms.view,
        create: perms.create && mirror === null,
        edit: perms.edit,
        delete: mirror === null ? perms.delete : 'none',
        source: { kind: 'teams', teams: [{ id: teamId, name: data.teamNames.get(teamId) ?? `#${teamId}` }] },
        hidden_fields: fields.filter((f) => hidden.has(f.id)).map((f) => ({ id: f.id, label: f.label })),
        readonly_fields: fields.filter((f) => readonly.has(f.id) && !hidden.has(f.id)).map((f) => ({ id: f.id, label: f.label })),
    };
}
