import { SEARCHABLE_FIELD_TYPES, TITLE_FIELD_TYPES, isSystemField, resolveTitleFieldId, type FieldType, type SearchField } from '@imagina-base/shared';
import { and, asc, eq, inArray, isNull, or, sql, type Column, type SQL } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { fields, lists, records, relations } from '../db/schema';
import {
    assignmentKeys,
    effectivePermissions,
    guestExtraHidden,
    scopeWhere,
    sharedRecordIds,
    sharesInList,
    type AclExtras,
    type AclSubject,
} from '../lists/list-acl';
import type { DirectoryViewer } from '../tenancy/member-directory';

/** Quién busca: hace falta su acceso en las OTRAS listas, no sólo en la que busca. */
export type SearchViewer = DirectoryViewer & AclExtras & { role?: AclSubject['role'] };

/**
 * Los registros vinculados a los de una lista, para la búsqueda: por qué
 * relaciones se llega y qué se lee al otro lado. Es lo que se VE en la fila:
 *
 *  - una relación muestra el TÍTULO del vinculado (sólo de los registros que
 *    quien busca alcanza en la otra lista: de los demás ve «#28»);
 *  - un campo traído de otra lista (lookup) muestra ESE campo.
 *
 * El resto de los datos del vinculado no participa: el resultado aparecería sin
 * que nada en la fila lo explique.
 */
export interface LinkedSource {
    relationIds: number[];
    /** `forward`: la relación está en la lista donde se busca; `reverse`: en la otra. */
    direction: 'forward' | 'reverse';
    listId: number;
    fields: SearchField[];
    /** El título de la otra lista, si es uno de esos campos porque lo muestra una relación. */
    titleId: number | null;
    /** `undefined` = ve todos los registros de esa lista. */
    scope: SQL | undefined;
    /** Qué campo de la lista propia muestra qué campo de la otra (para decir por qué apareció). */
    via: Array<{ own: number; relationId: number; fieldId: number }>;
}

/** Tipos cuyo valor se sabe buscar (los mismos que en la lista propia). */
const TYPED_TARGETS: ReadonlySet<string> = new Set(['select', 'multi_select', 'user', 'team', 'number', 'currency', 'percent', 'date', 'datetime']);
const isSearchable = (type: string): boolean => SEARCHABLE_FIELD_TYPES.has(type) || TYPED_TARGETS.has(type) || isSystemField(type);

/**
 * Las relaciones que entran en la búsqueda, para cada una de las listas dadas.
 * `visible` son los campos que quien busca ve en ELLAS; aquí se suma su permiso
 * en la otra lista (sin acceso, con el campo oculto o con acceso parcial a un
 * lookup, no entra: buscar por lo que no se ve sería un oráculo, SEC-25 y
 * SEC-36). Sin quién, nada. Tres consultas en total, sean cuantas sean las
 * listas, y ninguna si no hay vínculos.
 */
export async function linkedSources(
    tx: Tx,
    tenantId: number,
    visible: ReadonlyArray<readonly SearchField[]>,
    viewer: SearchViewer | undefined,
): Promise<LinkedSource[][]> {
    const none = visible.map((): LinkedSource[] => []);
    if (!viewer?.role || viewer.userId === undefined) return none;
    const subject: AclSubject = { ...viewer, role: viewer.role, userId: viewer.userId };

    /** Por dónde se llega y qué campo se lee (`targetId` null = el título). */
    const paths = visible.map((): Path[] => []);
    const lookups: Array<{ at: number; id: number; relationId: number; targetId: number }> = [];
    visible.forEach((list, at) => {
        for (const f of list) {
            const cfg = f.config ?? {};
            if (f.type === 'relation') {
                const listId = asId(cfg.target_list_id);
                if (listId !== null) paths[at]!.push({ own: f.id, relationId: f.id, direction: 'forward', listId, targetId: null });
            } else if (f.type === 'lookup') {
                const relationId = asId(cfg.relation_field_id);
                const targetId = asId(cfg.target_field_id);
                if (relationId !== null && targetId !== null) lookups.push({ at, id: f.id, relationId, targetId });
            }
        }
    });
    if (lookups.length > 0) {
        // De un lookup hace falta saber de qué lado está su relación (puede vivir en la otra lista).
        const ids = [...new Set(lookups.flatMap((l) => [l.id, l.relationId]))];
        const rows = await tx
            .select({ id: fields.id, listId: fields.listId, type: fields.type, config: fields.config })
            .from(fields)
            .where(and(eq(fields.tenantId, tenantId), inArray(fields.id, ids)));
        const byId = new Map(rows.map((r) => [r.id, r]));
        for (const l of lookups) {
            const here = byId.get(l.id)?.listId;
            const rel = byId.get(l.relationId);
            if (here === undefined || rel?.type !== 'relation') continue;
            const target = asId((rel.config as Record<string, unknown>).target_list_id);
            const path = { own: l.id, relationId: rel.id, targetId: l.targetId };
            if (rel.listId === here && target !== null) paths[l.at]!.push({ ...path, direction: 'forward', listId: target });
            else if (target === here) paths[l.at]!.push({ ...path, direction: 'reverse', listId: rel.listId });
        }
    }
    const all = paths.flat();
    if (all.length === 0) return none;

    const listIds = [...new Set(all.map((p) => p.listId))];
    const targetIds = [...new Set(all.flatMap((p) => (p.targetId === null ? [] : [p.targetId])))];
    const settingsById = new Map(
        (await tx.select({ id: lists.id, settings: lists.settings }).from(lists).where(and(eq(lists.tenantId, tenantId), inArray(lists.id, listIds)))).map(
            (l) => [l.id, (l.settings ?? {}) as Record<string, unknown>],
        ),
    );
    const rows = await tx
        .select({ id: fields.id, listId: fields.listId, slug: fields.slug, type: fields.type, config: fields.config })
        .from(fields)
        .where(
            and(
                eq(fields.tenantId, tenantId),
                inArray(fields.listId, listIds),
                or(inArray(fields.type, [...TITLE_FIELD_TYPES]), targetIds.length > 0 ? inArray(fields.id, targetIds) : undefined),
            ),
        )
        .orderBy(asc(fields.position), asc(fields.id));
    const others = new Map<number, OtherList>();
    for (const [listId, settings] of settingsById) {
        const who = sharesInList(subject, listId);
        const own = rows.filter((f) => f.listId === listId);
        const perms = effectivePermissions(settings, who);
        const blocked = new Set(guestExtraHidden(own, who));
        others.set(listId, {
            titleId: titleOf(own, settings),
            readable: new Map(
                own.filter((f) => !blocked.has(f.id) && !perms.fields_hidden.includes(f.slug) && isSearchable(f.type)).map((f) => [f.id, f]),
            ),
            // El título se ve registro por registro; un lookup, sólo con la otra lista completa (como al mostrarlo).
            some: perms.view !== 'none' || sharedRecordIds(who, 'view').length > 0,
            every: perms.view === 'all',
            scope: scopeWhere(perms.view, who, assignmentKeys(settings)),
        });
    }
    return paths.map((p) => groupPaths(p, others));
}

interface Path {
    own: number;
    relationId: number;
    direction: LinkedSource['direction'];
    listId: number;
    targetId: number | null;
}

/** Lo que quien busca puede leer en la otra lista. */
interface OtherList {
    titleId: number | null;
    readable: ReadonlyMap<number, SearchField>;
    some: boolean;
    every: boolean;
    scope: SQL | undefined;
}

/** Los caminos de UNA lista, juntando los que se leen de una sola vez. */
function groupPaths(paths: readonly Path[], others: ReadonlyMap<number, OtherList>): LinkedSource[] {
    // Un grupo por relación y sentido: su título y sus lookups.
    const groups = new Map<string, LinkedSource>();
    for (const p of paths) {
        const other = others.get(p.listId);
        const field = other?.readable.get(p.targetId ?? other.titleId ?? 0);
        if (!other || !field || !(p.targetId === null ? other.some : other.every)) continue;
        const key = `${p.direction}:${p.relationId}`;
        let group = groups.get(key);
        if (!group) {
            group = { relationIds: [p.relationId], direction: p.direction, listId: p.listId, fields: [], titleId: null, scope: other.scope, via: [] };
            groups.set(key, group);
        }
        if (!group.fields.some((f) => f.id === field.id)) group.fields.push({ id: field.id, type: field.type, config: field.config });
        if (p.targetId === null) group.titleId = field.id;
        group.via.push({ own: p.own, relationId: p.relationId, fieldId: field.id });
    }
    // «Cliente» y «Facturar a» leen lo mismo de la misma lista: una subconsulta para las dos.
    const merged = new Map<string, LinkedSource>();
    for (const g of groups.values()) {
        const key = `${g.direction}:${g.listId}:${g.fields.map((f) => f.id).sort((a, b) => a - b).join(',')}`;
        const same = merged.get(key);
        if (!same) {
            merged.set(key, g);
            continue;
        }
        same.relationIds.push(...g.relationIds);
        same.titleId ??= g.titleId;
        same.via.push(...g.via);
    }
    return [...merged.values()];
}

/**
 * «Está vinculado a un registro que cumple `where`». La subconsulta no depende
 * de la fila de afuera (Postgres la corre UNA vez y busca en su tabla de hash):
 * su `records` es el de la otra lista y tapa al de afuera, así que `where` y el
 * alcance se escriben con las mismas expresiones de siempre.
 */
export function linkedIn(tenantId: number, source: LinkedSource, where: SQL): SQL {
    return sql`${records.id} IN (SELECT ${ends(source).here} ${linkedFrom(tenantId, source)} AND ${where})`;
}

/** Un vinculado de un resultado, con lo que hace falta para decir por qué apareció. */
export interface LinkedRow {
    /** El registro que apareció. */
    anchor: number;
    relationId: number;
    source: LinkedSource;
    id: number;
    data: Record<string, unknown>;
    created_by: number | string | null;
    updated_by: number | string | null;
    created_at: string;
    updated_at: string;
}

/** Vinculados que se miran por cada resultado para explicarlo (en su orden). */
const LINKED_ROWS_MAX = 50;

/** Los vinculados de unos resultados, en UNA consulta y con los mismos permisos con que se buscó. */
export async function linkedRows(
    tx: Tx,
    tenantId: number,
    wanted: ReadonlyArray<{ source: LinkedSource; ids: readonly number[] }>,
): Promise<LinkedRow[]> {
    const asked = wanted.filter((w) => w.ids.length > 0);
    if (asked.length === 0) return [];
    const parts = asked.map(({ source, ids }, i) => {
        const here = ends(source).here;
        return sql`(SELECT ${i}::int AS source, x.* FROM (
            SELECT ${here} AS anchor, ${relations.fieldId} AS relation_id, ${records.id} AS id, ${records.data} AS data,
                   ${records.createdBy} AS created_by, ${records.updatedBy} AS updated_by,
                   to_json(${records.createdAt}) #>> '{}' AS created_at, to_json(${records.updatedAt}) #>> '{}' AS updated_at,
                   row_number() OVER (PARTITION BY ${here}, ${relations.fieldId} ORDER BY ${relations.position}, ${relations.id}) AS n
            ${linkedFrom(tenantId, source)} AND ${inArray(here, [...ids])}
        ) x WHERE x.n <= ${LINKED_ROWS_MAX})`;
    });
    const res = await tx.execute(sql`${sql.join(parts, sql` UNION ALL `)} ORDER BY source, anchor, n`);
    return (res.rows as unknown as Array<Omit<LinkedRow, 'source' | 'relationId'> & { source: number; relation_id: number | string }>).map((r) => ({
        ...r,
        anchor: Number(r.anchor),
        relationId: Number(r.relation_id),
        id: Number(r.id),
        source: asked[Number(r.source)]!.source,
    }));
}

function ends(source: LinkedSource): { here: Column; there: Column } {
    return source.direction === 'forward'
        ? { here: relations.sourceRecordId, there: relations.targetRecordId }
        : { here: relations.targetRecordId, there: relations.sourceRecordId };
}

/** `FROM relations JOIN records … WHERE …`: los vinculados vivos que quien busca alcanza. */
function linkedFrom(tenantId: number, source: LinkedSource): SQL {
    return sql`FROM ${relations} JOIN ${records} ON ${records.id} = ${ends(source).there} WHERE ${and(
        eq(relations.tenantId, tenantId),
        inArray(relations.fieldId, source.relationIds),
        eq(records.tenantId, tenantId),
        eq(records.listId, source.listId),
        isNull(records.deletedAt),
        source.scope,
    )!}`;
}

function titleOf(all: ReadonlyArray<{ id: number; type: string }>, settings: Record<string, unknown>): number | null {
    return resolveTitleFieldId(
        all.filter((f) => TITLE_FIELD_TYPES.includes(f.type as FieldType)).map((f) => ({ id: f.id, type: f.type as FieldType })),
        settings,
    );
}

function asId(v: unknown): number | null {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
    return Number.isInteger(n) && n > 0 ? n : null;
}
