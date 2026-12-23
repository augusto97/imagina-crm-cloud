import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
    SCAN_SEARCH_FIELD_TYPES,
    TITLE_FIELD_TYPES,
    explainSearch,
    formatEmailFieldValue,
    isSystemField,
    jsonbKeyForField,
    normalizeScanCode,
    pickScanField,
    planSearch,
    resolveTitleFieldId,
    scanCodeAsNumber,
    searchExactPattern,
    searchWordPattern,
    shownDecimals,
    type CodeSearchHit,
    type CodeSearchQuery,
    type CodeSearchResult,
    type FieldType,
    type GlobalSearchHit,
    type GlobalSearchQuery,
    type SearchPlan,
} from '@imagina-base/shared';
import { and, asc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { fields, lists, records } from '../db/schema';
import {
    andWhere,
    assignmentKeys,
    effectivePermissions,
    guestExtraHidden,
    resolvePermissions,
    scopeWhere,
    sharedRecordIds,
    sharesInList,
} from '../lists/list-acl';
import { TenantDb } from '../tenancy/tenant-db.service';
import type { Actor } from './records.service';
import { compileSearchPlan, resolveSearch, type ResolvedSearch } from './search-sql';
import { systemFieldValue } from './through-fields';

/** Con menos letras casi todo coincide: es recorrer todos los registros de la empresa para nada. */
export const GLOBAL_SEARCH_MIN_CHARS = 2;
/**
 * Tope de la consulta de la búsqueda global. No hay índice que la ayude (es un
 * recorrido de los registros de todas las listas visibles), así que en una
 * empresa muy grande puede tardar: la paleta se usa tecla a tecla y no puede
 * tener consultas de 30 s (el tope general) ocupando conexiones.
 */
export const GLOBAL_SEARCH_BUDGET_MS = 4000;

/**
 * Los textos que mira además del título: los CORTOS con los que se reconoce un
 * registro. Las notas, los enlaces y las descripciones quedan para el buscador
 * de cada lista: aquí llenarían los veinte resultados de menciones.
 */
const SHORT_TEXT_TYPES: ReadonlySet<string> = new Set(['autonumber', 'email', 'phone', 'text']);
/** Tope de esos textos por lista (en el orden de la lista). */
const SHORT_TEXTS_MAX = 8;
/** Los que se comparan por su valor: opciones, personas, equipos, números y fechas. */
const TYPED_TYPES: readonly FieldType[] = [
    'select',
    'multi_select',
    'user',
    'team',
    'number',
    'currency',
    'percent',
    'date',
    'datetime',
    'created_by',
    'updated_by',
    'created_at',
    'updated_at',
];
/** Cuántos campos se nombran bajo un resultado («Estado: Pagada · Monto: $ 1.500.000»). */
const MATCHES_MAX = 3;
const MATCH_TEXT_MAX = 80;

interface SearchableField {
    id: number;
    listId: number;
    slug: string;
    label: string;
    type: string;
    config: Record<string, unknown>;
}

/** Una lista que entra en la búsqueda, para quien busca. */
interface SearchTarget {
    list: { id: number; slug: string; name: string; icon: string | null; color: string | null };
    fields: SearchableField[];
    titleId: number | null;
    /** El ID automático de la lista, si lo tiene y se ve: escribirlo entero va primero. */
    codeId: number | null;
    /** `undefined` = ve todos los registros. */
    scope: SQL | undefined;
}

/**
 * Búsqueda GLOBAL de registros (paleta de comandos).
 *
 * Lo escrito se entiende y se compila igual que en «Buscar…» de cada lista
 * (`search-sql.ts`); aquí se mira el título y los datos cortos.
 *
 * Una sola consulta para todas las listas que la persona puede ver (regla de
 * oro nº 8): cada lista tiene su condición —sus campos, sus opciones y su
 * alcance— y van en un árbol de `CASE` por `list_id`, así cada registro evalúa
 * sólo la de su lista. (Un `OR` de 300 ramas tardaba ~900 ms sobre 100k
 * registros; el árbol llega a la suya en ocho comparaciones.)
 *
 * Los permisos son los mismos del listado (`list-acl`):
 *  - sin lectura en la lista → no entra; «lo que creó» o «lo asignado» (a la
 *    persona o a uno de sus equipos) → la misma condición de `scopeWhere`;
 *  - un campo oculto para la persona no participa ni se nombra en el
 *    resultado: buscar por él sería un oráculo (SEC-25).
 */
@Injectable()
export class RecordSearchService {
    constructor(private readonly tenantDb: TenantDb) {}

    async search(tenantId: number, actor: Actor, query: GlobalSearchQuery): Promise<GlobalSearchHit[]> {
        const needle = query.q.trim();
        // La app ya pide desde 2 letras; esto cubre a quien llama a la API directo.
        if (needle.length < GLOBAL_SEARCH_MIN_CHARS || actor.role === 'client') return [];
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            // Sólo para esta transacción; si se pasa, la API responde 503 «tardó demasiado».
            await tx.execute(sql.raw(`SET LOCAL statement_timeout = ${GLOBAL_SEARCH_BUDGET_MS}`));
            const targets = await this.targetsFor(tx, tenantId, actor);
            if (targets.length === 0) return [];
            const search = await resolveSearch(tx, tenantId, needle, targets.flatMap((t) => t.fields), actor, { withFormat: true });
            if (!search) return [];
            const planned = targets.map((t) => ({
                ...t,
                plan: planSearch(search.parts, t.fields, {
                    isText: (f) => f.id === t.titleId || SHORT_TEXT_TYPES.has(f.type),
                    names: search.names,
                    timeZone: search.timeZone,
                }),
            }));
            const branches = planned
                .map((t) => ({ listId: t.list.id, where: andWhere(t.scope, compileSearchPlan(t.plan, { description: false }))! }))
                .sort((a, b) => a.listId - b.listId);

            const keys = sql.join(
                planned.map((t) => sql`(${t.list.id}::bigint, ${keyOf(t.titleId)}::text, ${keyOf(t.codeId)}::text)`),
                sql`, `,
            );
            const title = sql`(m.data ->> k.title)`;
            const code = sql`(m.data ->> k.code)`;
            const exact = searchExactPattern(needle);
            const words = [...new Set(search.parts.flatMap((p) => p.words))].map(searchWordPattern);
            const byId = search.parts.length === 1 ? search.parts[0]!.recordId : null;
            const sharpId = needle.startsWith('#') ? byId : null;
            // Primero lo que es EXACTAMENTE lo escrito (el título o el ID); después el
            // registro con ese número, los títulos que empiezan así, los que lo
            // contienen, y al final los que coinciden por otro campo.
            const rank = sql`CASE
                WHEN m.id = ${sharpId}::bigint OR ${title} ~ ${exact} OR ${code} ~ ${exact} THEN 0
                WHEN m.id = ${byId}::bigint OR ${code} ~ ${byId === null ? null : `[^0-9]0*${byId}$`} THEN 1
                WHEN ${title} ~ ${`^${words[0]!}`} THEN 2
                WHEN ${title} ~ ALL (ARRAY[${sql.join(words.map((w) => sql`${w}`), sql`, `)}]::text[]) THEN 3
                ELSE 4 END`;
            // La fila entera se lee sólo de los que se muestran.
            const result = await tx.execute(sql`
                SELECT r.id, r.parent_id, r.list_id, r.data, r.created_by, r.updated_by,
                       to_json(r.created_at) #>> '{}' AS created_at, to_json(r.updated_at) #>> '{}' AS updated_at
                FROM (
                    SELECT m.id, m.updated_at, ${rank} AS rank
                    FROM (
                        SELECT ${records.id}, ${records.listId}, ${records.updatedAt}, ${records.data}
                        FROM ${records}
                        WHERE ${records.tenantId} = ${tenantId} AND ${records.deletedAt} IS NULL AND ${byListTree(branches)}
                        OFFSET 0
                    ) m
                    JOIN (VALUES ${keys}) AS k(list_id, title, code) ON k.list_id = m.list_id
                    ORDER BY rank, m.updated_at DESC, m.id DESC
                    LIMIT ${query.limit}
                ) h
                JOIN records r ON r.id = h.id AND r.tenant_id = ${tenantId}
                ORDER BY h.rank, h.updated_at DESC, h.id DESC
            `);
            const byList = new Map(planned.map((t) => [t.list.id, t]));
            return (result.rows as unknown as HitRow[]).flatMap((r): GlobalSearchHit[] => {
                const t = byList.get(Number(r.list_id));
                if (!t) return [];
                const matches = matchesOf(t, r, search);
                const rawTitle = t.titleId === null ? null : r.data[jsonbKeyForField(t.titleId)];
                return [
                    {
                        record_id: Number(r.id),
                        parent_id: r.parent_id === null ? null : Number(r.parent_id),
                        title: typeof rawTitle === 'string' ? rawTitle : '',
                        match: matches[0]?.value ?? null,
                        matches,
                        list_id: t.list.id,
                        list_slug: t.list.slug,
                        list_name: t.list.name,
                        list_icon: t.list.icon ?? null,
                        list_color: t.list.color ?? null,
                        updated_at: r.updated_at,
                    },
                ];
            });
        });
    }

    /** Las listas que quien busca puede leer, con los campos que ve. */
    private async targetsFor(tx: Tx, tenantId: number, actor: Actor): Promise<SearchTarget[]> {
        const listRows = await tx
            .select({ id: lists.id, slug: lists.slug, name: lists.name, icon: lists.icon, color: lists.color, settings: lists.settings })
            .from(lists)
            .where(eq(lists.tenantId, tenantId));
        if (listRows.length === 0) return [];
        // En el orden en que los considera `resolveTitleFieldId` (position, id).
        const fieldRows: SearchableField[] = await tx
            .select({ id: fields.id, listId: fields.listId, slug: fields.slug, label: fields.label, type: fields.type, config: fields.config })
            .from(fields)
            .where(and(eq(fields.tenantId, tenantId), inArray(fields.type, [...new Set<string>([...TITLE_FIELD_TYPES, ...SHORT_TEXT_TYPES, ...TYPED_TYPES])])))
            .orderBy(asc(fields.listId), asc(fields.position), asc(fields.id));
        const byList = new Map<number, SearchableField[]>();
        for (const f of fieldRows) {
            const arr = byList.get(f.listId);
            if (arr) arr.push(f);
            else byList.set(f.listId, [f]);
        }

        const out: SearchTarget[] = [];
        for (const { settings, ...list } of listRows) {
            const who = sharesInList(actor, list.id);
            const perms = effectivePermissions(settings, who);
            if (perms.view === 'none' && sharedRecordIds(who, 'view').length === 0) continue;
            const all = byList.get(list.id) ?? [];
            const blocked = new Set(guestExtraHidden(all, who));
            const visible = all.filter((f) => !perms.fields_hidden.includes(f.slug) && !blocked.has(f.id));
            const titleId = resolveTitleFieldId(
                all.filter((f) => TITLE_FIELD_TYPES.includes(f.type as FieldType)).map((f) => ({ id: f.id, type: f.type as FieldType })),
                settings,
            );
            const shorts = visible.filter((f) => f.id !== titleId && SHORT_TEXT_TYPES.has(f.type)).slice(0, SHORT_TEXTS_MAX);
            const used = visible.filter((f) => f.id === titleId || shorts.includes(f) || (TYPED_TYPES as readonly string[]).includes(f.type));
            if (used.length === 0) continue;
            out.push({
                list,
                fields: used,
                titleId: used.some((f) => f.id === titleId) ? titleId : null,
                codeId: shorts.find((f) => f.type === 'autonumber')?.id ?? null,
                scope: scopeWhere(perms.view, who, assignmentKeys(settings)),
            });
        }
        return out;
    }

    /**
     * H3 — Busca un CÓDIGO escaneado (QR o de barras) en los registros: en
     * todas las listas que la persona ve (búsqueda global) o en una (la barra
     * de la lista), por su campo «Código» o, si no eligió ninguno, por todos
     * los de texto, número e ID automático.
     *
     * Coincidencia EXACTA sin distinguir mayúsculas ni los espacios de los
     * bordes; un código numérico también encuentra el mismo número de un
     * campo numérico. Mismo ACL que la búsqueda por título: scope de lectura
     * por lista y campos ocultos fuera (buscar por un campo que la persona no
     * ve sería un oráculo, SEC-25). Una sola consulta (regla de oro nº 8).
     */
    async findByCode(tenantId: number, actor: Actor, query: CodeSearchQuery): Promise<CodeSearchResult> {
        const code = normalizeScanCode(query.code);
        const empty: CodeSearchResult = { code, hits: [], truncated: false, field_id: null };
        if (code === '' || actor.role === 'client') return empty;
        const asNumber = scanCodeAsNumber(code);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const listCols = { id: lists.id, slug: lists.slug, name: lists.name, icon: lists.icon, color: lists.color, settings: lists.settings };
            let listRows: Array<{ id: number; slug: string; name: string; icon: string | null; color: string | null; settings: Record<string, unknown> }>;
            if (query.list !== undefined) {
                const key = query.list;
                const byId = /^\d+$/.test(key) ? Number(key) : null;
                listRows = await tx
                    .select(listCols)
                    .from(lists)
                    .where(and(eq(lists.tenantId, tenantId), byId !== null ? or(eq(lists.id, byId), eq(lists.slug, key)) : eq(lists.slug, key)))
                    .limit(1);
                if (listRows.length === 0) {
                    throw new NotFoundException({ code: 'list_not_found', message: 'Lista no encontrada', data: { status: 404 } });
                }
            } else {
                listRows = await tx.select(listCols).from(lists).where(eq(lists.tenantId, tenantId));
            }
            if (listRows.length === 0) return empty;
            const wanted = [...new Set<FieldType>([...TITLE_FIELD_TYPES, ...SCAN_SEARCH_FIELD_TYPES])];
            const fieldRows = await tx
                .select({ id: fields.id, listId: fields.listId, slug: fields.slug, label: fields.label, type: fields.type })
                .from(fields)
                .where(
                    and(
                        eq(fields.tenantId, tenantId),
                        inArray(fields.type, wanted),
                        inArray(
                            fields.listId,
                            listRows.map((l) => l.id),
                        ),
                    ),
                )
                .orderBy(asc(fields.listId), asc(fields.position), asc(fields.id));
            const byList = new Map<number, typeof fieldRows>();
            for (const f of fieldRows) {
                const arr = byList.get(f.listId);
                if (arr) arr.push(f);
                else byList.set(f.listId, [f]);
            }

            const targets: CodeTarget[] = [];
            const meta = new Map<number, (typeof listRows)[number]>();
            const fieldByKey = new Map<string, { id: number; label: string }>();
            let usedField: number | null = null;
            for (const list of listRows) {
                const perms = effectivePermissions(list.settings, actor);
                if (perms.view === 'none') continue;
                const all = byList.get(list.id) ?? [];
                const visible = all.filter((f) => !perms.fields_hidden.includes(f.slug));
                let searchable = visible.filter((f) => (SCAN_SEARCH_FIELD_TYPES as readonly string[]).includes(f.type));
                if (query.list !== undefined) {
                    if (query.field !== undefined) {
                        const one = searchable.find((f) => f.id === query.field);
                        if (!one) {
                            throw new BadRequestException({
                                code: 'scan_field_invalid',
                                message: 'Ese campo no sirve para buscar un código (tiene que ser de texto, número o ID automático)',
                                data: { status: 400 },
                            });
                        }
                        searchable = [one];
                    } else {
                        const chosen = pickScanField(searchable, list.settings);
                        if (chosen) searchable = [chosen];
                    }
                    usedField = searchable.length === 1 ? searchable[0]!.id : null;
                }
                if (searchable.length === 0) continue;
                const titleId = resolveTitleFieldId(
                    all.filter((f) => (TITLE_FIELD_TYPES as readonly string[]).includes(f.type)).map((f) => ({ id: f.id, type: f.type as FieldType })),
                    list.settings,
                );
                const title = titleId !== null ? visible.find((f) => f.id === titleId) : undefined;
                for (const f of searchable) fieldByKey.set(jsonbKeyForField(f.id), { id: f.id, label: f.label });
                const assignmentId = resolvePermissions(list.settings).assignment_field_id;
                targets.push({
                    listId: list.id,
                    textKeys: searchable.filter((f) => f.type !== 'number').map((f) => jsonbKeyForField(f.id)),
                    numberKeys: asNumber === null ? [] : searchable.filter((f) => f.type === 'number').map((f) => jsonbKeyForField(f.id)),
                    titleKey: title ? jsonbKeyForField(title.id) : null,
                    scope: perms.view,
                    assignmentKey: assignmentId ? jsonbKeyForField(assignmentId) : null,
                });
                meta.set(list.id, list);
            }
            if (targets.length === 0) return { ...empty, field_id: usedField };

            const arr = (keys: string[]): SQL =>
                keys.length === 0 ? sql`ARRAY[]::text[]` : sql`ARRAY[${sql.join(keys.map((k) => sql`${k}`), sql`, `)}]::text[]`;
            const values = sql.join(
                targets.map(
                    (t) =>
                        sql`(${t.listId}::bigint, ${arr(t.textKeys)}, ${arr(t.numberKeys)}, ${t.titleKey}::text, ${t.scope}::text, ${t.assignmentKey}::text)`,
                ),
                sql`, `,
            );
            const userIdText = String(actor.userId);
            // El número SÓLO se compara cuando el valor guardado es número
            // (el CASE garantiza el orden: un texto nunca llega al ::numeric).
            const numberMatch =
                asNumber === null
                    ? sql`false`
                    : sql`(CASE WHEN jsonb_typeof(r.data -> k2) = 'number' THEN (r.data ->> k2)::numeric END) = ${String(asNumber)}::numeric`;
            const result = await tx.execute(sql`
                SELECT r.id, r.parent_id, r.list_id,
                       CASE WHEN t.tk IS NULL THEN NULL ELSE r.data ->> t.tk END AS title,
                       m.k AS field_key
                FROM records r
                JOIN (VALUES ${values}) AS t(list_id, tkeys, nkeys, tk, scope, akey) ON r.list_id = t.list_id
                CROSS JOIN LATERAL (
                    SELECT hit.k FROM (
                        SELECT k1 AS k FROM unnest(t.tkeys) AS k1 WHERE lower(btrim(r.data ->> k1)) = lower(${code})
                        UNION ALL
                        SELECT k2 AS k FROM unnest(t.nkeys) AS k2 WHERE ${numberMatch}
                    ) hit
                    LIMIT 1
                ) m
                WHERE r.tenant_id = ${tenantId}
                  AND r.deleted_at IS NULL
                  AND (
                      t.scope = 'all'
                      OR r.created_by = ${actor.userId}
                      OR (t.scope = 'assigned' AND t.akey IS NOT NULL AND (r.data ->> t.akey) = ${userIdText})
                  )
                ORDER BY r.updated_at DESC, r.id DESC
                LIMIT ${query.limit + 1}
            `);
            const rows = result.rows as Array<{
                id: number | string;
                parent_id: number | string | null;
                list_id: number | string;
                title: string | null;
                field_key: string;
            }>;
            const hits = rows.slice(0, query.limit).flatMap((r): CodeSearchHit[] => {
                const list = meta.get(Number(r.list_id));
                const field = fieldByKey.get(r.field_key);
                if (!list || !field) return [];
                return [
                    {
                        record_id: Number(r.id),
                        parent_id: r.parent_id === null ? null : Number(r.parent_id),
                        title: (r.title ?? '').trim(),
                        list_id: list.id,
                        list_slug: list.slug,
                        list_name: list.name,
                        list_icon: list.icon ?? null,
                        list_color: list.color ?? null,
                        field_id: field.id,
                        field_label: field.label,
                    },
                ];
            });
            return { code, hits, truncated: rows.length > query.limit, field_id: usedField };
        });
    }
}

/** H3 — Una lista en la búsqueda de un código, con sus claves `f{id}` por tipo. */
interface CodeTarget {
    listId: number;
    textKeys: string[];
    numberKeys: string[];
    titleKey: string | null;
    scope: 'all' | 'own' | 'assigned';
    assignmentKey: string | null;
}

interface HitRow {
    id: number | string;
    parent_id: number | string | null;
    list_id: number | string;
    data: Record<string, unknown>;
    created_by: number | string | null;
    updated_by: number | string | null;
    created_at: string;
    updated_at: string;
}

function keyOf(fieldId: number | null): string | null {
    return fieldId === null ? null : jsonbKeyForField(fieldId);
}

/** «La condición de mi lista», como árbol balanceado sobre `list_id`. */
function byListTree(branches: ReadonlyArray<{ listId: number; where: SQL }>): SQL {
    if (branches.length === 1) return sql`(CASE WHEN ${records.listId} = ${branches[0]!.listId} THEN ${branches[0]!.where} ELSE false END)`;
    const half = Math.ceil(branches.length / 2);
    return sql`(CASE WHEN ${records.listId} < ${branches[half]!.listId} THEN ${byListTree(branches.slice(0, half))} ELSE ${byListTree(branches.slice(half))} END)`;
}

/** Por qué campos apareció, ya escritos como los lee la empresa («Monto: $ 1.500.000,00»). */
function matchesOf(target: SearchTarget & { plan: SearchPlan }, row: HitRow, search: ResolvedSearch): GlobalSearchHit['matches'] {
    const system = {
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        createdBy: Number(row.created_by),
        updatedBy: row.updated_by === null ? null : Number(row.updated_by),
    };
    const byId = new Map(target.fields.map((f) => [f.id, f]));
    const value = (id: number): unknown => {
        const type = byId.get(id)?.type ?? '';
        return isSystemField(type) ? systemFieldValue(type, system) : row.data[jsonbKeyForField(id)];
    };
    const why = explainSearch(target.plan, { id: Number(row.id), value }, target.titleId);
    const out = why.record ? [{ label: 'Registro', value: `#${Number(row.id)}` }] : [];
    for (const id of why.fields) {
        const f = byId.get(id);
        if (!f) continue;
        const text = formatMatch(f, value(id), search);
        if (text !== '') out.push({ label: f.label, value: text.length > MATCH_TEXT_MAX ? `${text.slice(0, MATCH_TEXT_MAX - 1).trimEnd()}…` : text });
    }
    return out.slice(0, MATCHES_MAX);
}

const CURRENCY_LOCALE = { comma_dot: 'en-US', dot_comma: 'es-CO', space_comma: 'fr-FR' } as const;

function formatMatch(field: SearchableField, value: unknown, search: ResolvedSearch): string {
    const nameIn = (list: ReadonlyArray<{ id: number; name: string }> | undefined) => (id: number) => list?.find((x) => x.id === id)?.name ?? null;
    if (field.type === 'currency' && typeof value === 'number') {
        // Con el símbolo, como en la ficha.
        const currency = typeof field.config.currency === 'string' && field.config.currency !== '' ? field.config.currency : 'COP';
        const digits = shownDecimals(field);
        try {
            return new Intl.NumberFormat(CURRENCY_LOCALE[search.format.number_format], {
                style: 'currency',
                currency,
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
            }).format(value);
        } catch {
            // Un código de moneda que no existe: el número con su código.
        }
    }
    // De varios equipos, sólo los que se buscaron: de los demás no se trajo el nombre.
    const shown = field.type === 'team' && Array.isArray(value) ? value.filter((id) => nameIn(search.names.teams)(Number(id)) !== null) : value;
    return formatEmailFieldValue(
        { type: field.type, config: field.config } as Parameters<typeof formatEmailFieldValue>[0],
        shown,
        search.format,
        nameIn(search.names.users),
        nameIn(search.names.teams),
    );
}
