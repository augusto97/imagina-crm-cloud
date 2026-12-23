import {
    evaluateComputed,
    isSystemField,
    isThroughField,
    jsonbKeyForField,
    readApprovalFlowId,
    type SystemFieldType,
    type Field,
    type FilterGroup,
    type RollupOperation,
    type ThroughInfo,
} from '@imagina-base/shared';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { latestApprovalStatuses } from '../approvals/approval-sql';
import type { Tx } from '../db/client';
import { lists, records, tenants } from '../db/schema';
import { parseTenantTimeZone } from '../tenancy/tenant-time-zone.service';
import type { ListPermissions, Role } from '@imagina-base/shared';
import { compileFilterTree, fieldTypedExpr, type FilterableField } from './query-builder';
import { aclExtras, explainPermissions, type AclExtras, type AclSubject } from '../lists/list-acl';

/**
 * Campos "a través de una relación" — lookup / rollup (v0.1.170, ADR-S19).
 *
 * Un lookup muestra un campo de los registros VINCULADOS; un rollup los
 * cuenta o agrega. Ninguno se persiste: se resuelven en cada lectura
 * cruzando la tabla `relations`, y por eso viven aquí y no en el evaluador
 * compartido (que sólo ve la fila propia).
 *
 * La relación puede ir en las dos direcciones:
 *  - `forward`: el campo relation vive en ESTA lista (Facturas.cliente →
 *    lookup "teléfono del cliente"). El ancla es `source_record_id`.
 *  - `reverse`: el campo relation vive en OTRA lista y apunta a esta
 *    (Clientes ← Facturas.cliente → rollup "deuda"). El ancla es
 *    `target_record_id`.
 *
 * Costo por página (regla de oro nº 8): UNA query por relación para los
 * lookups (con tope de LOOKUP_CAP vinculados por registro — una relación
 * inversa no tiene límite natural) y UNA query agregada por rollup. Nunca
 * se cargan en memoria los registros del otro lado para un rollup: el
 * filtro se compila con el MISMO QueryBuilder whitelisteado de la app
 * contra el alias `rr` (regla de oro nº 4).
 */
export interface ThroughPlan {
    /** El campo lookup/rollup de ESTA lista. */
    field: Field;
    relationField: Field;
    direction: 'forward' | 'reverse';
    otherListId: number;
    otherFields: Field[];
    /** Campo del otro lado (null sólo para `count`). */
    targetField: Field | null;
    operation: RollupOperation | null;
    filter: FilterGroup | undefined;
    /** Cómo se compara el resultado (min/max de fecha son texto ISO). */
    valueKind: 'numeric' | 'text';
    /**
     * Zona de la empresa para los rangos relativos del filtro ("hoy", "este
     * mes"): la misma regla que el listado (v0.1.263). Sólo importa si hay
     * filtro; sin zona elegida, UTC.
     */
    timeZone: string;
}

/** Lo que el motor necesita de FieldsService (interfaz mínima, testeable). */
export interface ThroughFieldsSource {
    listByListIdWithinTx(tx: Tx, tenantId: number, listId: number): Promise<Field[]>;
    findAnyByIdWithinTx(tx: Tx, tenantId: number, fieldId: number): Promise<Field | null>;
    /** Opcionales: lo mismo de a varios, en una consulta (sin ellos se pide de a uno). */
    findAnyByIdsWithinTx?(tx: Tx, tenantId: number, fieldIds: number[]): Promise<Field[]>;
    listByListIdsWithinTx?(tx: Tx, tenantId: number, listIds: number[]): Promise<Map<number, Field[]>>;
}

/** Vinculados por registro que trae un lookup (el resto no se muestra). */
export const LOOKUP_CAP = 50;

/** Alias de los registros del OTRO lado dentro de las subconsultas. */
const RR_DATA = sql.raw('"rr"."data"');

type RowLike = {
    id: number;
    data: Record<string, unknown>;
    /** v0.1.300 — las columnas de sistema salen de acá (si la fila las trae). */
    createdAt?: Date | string;
    updatedAt?: Date | string;
    createdBy?: number;
    updatedBy?: number | null;
};

/**
 * v0.1.300 — Valor de una columna de sistema para una fila: la fecha como instante
 * ISO y la persona como id (0 = el sistema). «Modificado por» de un registro
 * que nunca se modificó es quien lo creó (misma regla que el SQL).
 */
export function systemFieldValue(type: SystemFieldType, row: Omit<RowLike, 'id' | 'data'>): unknown {
    const iso = (d: Date | string | undefined): string | null =>
        d === undefined ? null : d instanceof Date ? d.toISOString() : new Date(d).toISOString();
    switch (type) {
        case 'created_at':
            return iso(row.createdAt);
        case 'updated_at':
            return iso(row.updatedAt);
        case 'created_by':
            return row.createdBy ?? null;
        case 'updated_by': {
            if (row.updatedBy !== null && row.updatedBy !== undefined) return row.updatedBy;
            const c = iso(row.createdAt);
            return c !== null && c === iso(row.updatedAt) ? (row.createdBy ?? null) : null;
        }
    }
}

/** Escribe en `data` los valores de las columnas de sistema de la lista. */
export function withSystemValues<T extends RowLike>(fields: ReadonlyArray<Pick<Field, 'id' | 'type'>>, rows: T[]): T[] {
    const sys = fields.filter((f) => isSystemField(f.type));
    if (sys.length === 0 || rows.length === 0) return rows;
    return rows.map((r) => {
        if (r.createdAt === undefined) return r;
        const data = { ...r.data };
        for (const f of sys) data[jsonbKeyForField(f.id)] = systemFieldValue(f.type as SystemFieldType, r);
        return { ...r, data };
    });
}

/**
 * SEC-36 — La regla de `restrictedFor` con los ajustes de las otras listas ya
 * leídos (la revisión de accesos la aplica a todas las listas de una vez).
 */
export function restrictedThroughFields(
    plans: readonly ThroughPlan[],
    settingsById: ReadonlyMap<number, Record<string, unknown>>,
    viewer: AclSubject,
    docs?: ReadonlyMap<number, ListPermissions>,
): Set<number> {
    const out = new Set<number>();
    if (viewer.role === 'admin') return out;
    for (const p of plans) {
        const settings = settingsById.get(p.otherListId);
        if (!settings) {
            out.add(p.field.id);
            continue;
        }
        const { perms } = explainPermissions(settings, viewer, docs?.get(p.otherListId));
        if (perms.view !== 'all' || (p.targetField && perms.fields_hidden.includes(p.targetField.slug))) {
            out.add(p.field.id);
        }
    }
    return out;
}

export class ThroughEngine {
    constructor(private readonly fields: ThroughFieldsSource) {}

    static hasThrough(fields: Array<Pick<Field, 'type'>>): boolean {
        return fields.some((f) => isThroughField(f.type));
    }

    /**
     * Resuelve la config de cada lookup/rollup de la lista contra el estado
     * real: la relación tiene que existir, ser `relation` y tocar esta lista
     * por alguno de sus extremos; el campo destino tiene que ser de la lista
     * del otro lado. Lo que no resuelve se SALTA (el campo sale vacío) — una
     * relación borrada no puede tumbar el listado entero.
     */
    /**
     * Planes ya resueltos en ESTA transacción para ESTE arreglo de campos. Un
     * mismo pedido los necesita varias veces (lo oculto para quien pide, los
     * valores de lookup/rollup, las fórmulas): antes cada una volvía a leer las
     * relaciones y los campos de las otras listas. Vive lo que vive la
     * transacción (no es una caché entre pedidos: un cambio de campos se ve en
     * el pedido siguiente) y sólo vale para el MISMO arreglo, así que releer
     * los campos dentro de la transacción calcula de nuevo.
     */
    private readonly memo = new WeakMap<object, WeakMap<Field[], Promise<ThroughPlan[]>>>();

    plans(tx: Tx, tenantId: number, listId: number, fields: Field[]): Promise<ThroughPlan[]> {
        if (!fields.some((f) => isThroughField(f.type))) return Promise.resolve([]);
        let byFields = this.memo.get(tx);
        if (!byFields) {
            byFields = new WeakMap();
            this.memo.set(tx, byFields);
        }
        let hit = byFields.get(fields);
        if (!hit) {
            hit = this.resolvePlans(tx, tenantId, listId, fields);
            byFields.set(fields, hit);
            // Un fallo no se recuerda (la transacción igual queda abortada).
            hit.catch(() => byFields.delete(fields));
        }
        // Copia: quien recibe el arreglo puede filtrarlo sin tocar el guardado.
        return hit.then((plans) => [...plans]);
    }

    private async resolvePlans(tx: Tx, tenantId: number, listId: number, fields: Field[]): Promise<ThroughPlan[]> {
        const through = fields.filter((f) => isThroughField(f.type));
        if (through.length === 0) return [];
        const relCache = new Map<number, Field | null>();
        const listFields = new Map<number, Field[]>([[listId, fields]]);
        // Las relaciones de ESTA lista ya están en `fields`; las de otras
        // listas (relación hacia adentro) y los campos del otro lado se piden
        // de una vez: antes era una consulta por relación y otra por lista.
        const own = new Map(fields.map((f) => [f.id, f]));
        const relIds = [...new Set(through.map((f) => asId((f.config as { relation_field_id?: unknown }).relation_field_id)).filter((id): id is number => id !== null))];
        for (const id of relIds) {
            const mine = own.get(id);
            if (mine) relCache.set(id, mine);
        }
        const foreign = relIds.filter((id) => !relCache.has(id));
        if (foreign.length > 1 && this.fields.findAnyByIdsWithinTx) {
            const found = new Map((await this.fields.findAnyByIdsWithinTx(tx, tenantId, foreign)).map((f) => [f.id, f]));
            for (const id of foreign) relCache.set(id, found.get(id) ?? null);
        }
        if (this.fields.listByListIdsWithinTx) {
            const others = new Set<number>();
            for (const id of relIds) {
                const rel = relCache.get(id);
                if (!rel || rel.type !== 'relation') continue;
                const target = asId((rel.config as { target_list_id?: unknown }).target_list_id);
                if (rel.list_id === listId && target !== null) others.add(target);
                else if (target === listId) others.add(rel.list_id);
            }
            others.delete(listId);
            if (others.size > 1) {
                for (const [id, rows] of await this.fields.listByListIdsWithinTx(tx, tenantId, [...others])) listFields.set(id, rows);
            }
        }
        const out: ThroughPlan[] = [];
        let timeZone: string | null = null;
        for (const field of through) {
            const cfg = field.config as {
                relation_field_id?: unknown;
                target_field_id?: unknown;
                operation?: unknown;
                filter_tree?: unknown;
            };
            const relId = asId(cfg.relation_field_id);
            if (relId === null) continue;
            let rel = relCache.get(relId);
            if (rel === undefined) {
                rel = await this.fields.findAnyByIdWithinTx(tx, tenantId, relId);
                relCache.set(relId, rel);
            }
            if (!rel || rel.type !== 'relation') continue;
            const targetListId = asId((rel.config as { target_list_id?: unknown }).target_list_id);
            let direction: ThroughPlan['direction'];
            let otherListId: number;
            if (rel.list_id === listId && targetListId !== null) {
                direction = 'forward';
                otherListId = targetListId;
            } else if (targetListId === listId) {
                direction = 'reverse';
                otherListId = rel.list_id;
            } else {
                continue;
            }
            let otherFields = listFields.get(otherListId);
            if (!otherFields) {
                otherFields = await this.fields.listByListIdWithinTx(tx, tenantId, otherListId);
                listFields.set(otherListId, otherFields);
            }
            const targetId = asId(cfg.target_field_id);
            const targetField = targetId === null ? null : (otherFields.find((o) => o.id === targetId) ?? null);
            // Un lookup/rollup del otro lado no se encadena (ver LOOKUP_TARGET_TYPES).
            if (targetField && isThroughField(targetField.type)) continue;
            const operation = field.type === 'rollup' && typeof cfg.operation === 'string'
                ? (cfg.operation as RollupOperation)
                : null;
            if (field.type === 'lookup' && !targetField) continue;
            if (field.type === 'rollup' && (!operation || (operation !== 'count' && !targetField))) continue;
            const isDateTarget = targetField?.type === 'date' || targetField?.type === 'datetime';
            const filter = field.type === 'rollup' && cfg.filter_tree && typeof cfg.filter_tree === 'object'
                ? (cfg.filter_tree as FilterGroup)
                : undefined;
            // La zona se lee UNA vez por lista y sólo si algún rollup filtra.
            if (filter && timeZone === null) timeZone = await this.tenantTimeZone(tx, tenantId);
            out.push({
                field,
                relationField: rel,
                direction,
                otherListId,
                otherFields,
                targetField,
                operation,
                filter,
                valueKind: isDateTarget && (operation === 'min' || operation === 'max') ? 'text' : 'numeric',
                timeZone: timeZone ?? 'UTC',
            });
        }
        return out;
    }

    private async tenantTimeZone(tx: Tx, tenantId: number): Promise<string> {
        const [row] = await tx
            .select({ settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        return parseTenantTimeZone(row?.settings) ?? 'UTC';
    }

    /** Info derivada para el DTO de campos (lo que la UI necesita para formatear). */
    static info(plan: ThroughPlan, listNames: Map<number, string>): ThroughInfo {
        return {
            direction: plan.direction,
            relation_label: plan.relationField.label,
            other_list_id: plan.otherListId,
            other_list_name: listNames.get(plan.otherListId) ?? `#${plan.otherListId}`,
            target_field: plan.targetField
                ? {
                      id: plan.targetField.id,
                      label: plan.targetField.label,
                      type: plan.targetField.type,
                      config: plan.targetField.config,
                  }
                : null,
        };
    }

    /**
     * SEC-36 (v0.1.239) — Ids de los lookup/rollup que ESTA persona no puede
     * ver, porque en la OTRA lista no tiene acceso completo: no la ve, ve sólo
     * lo suyo / lo asignado, o el campo de origen le está oculto. Antes el
     * valor viajaba igual: un agente sin acceso a "Facturas" leía los montos
     * por un lookup en "Clientes", y los sumaba con un rollup. Se tratan como
     * campos OCULTOS — no se devuelven, ni se filtran, ni se ordenan.
     *
     * Con acceso parcial (lo suyo) también se ocultan: un rollup suma TODAS
     * las vinculadas y recortarlo por fila haría que el número cambiara según
     * quién mira, sin decirlo. Mejor no mostrarlo que mostrarlo distinto.
     */
    async restrictedFor(
        tx: Tx,
        tenantId: number,
        plans: ThroughPlan[],
        viewer: ({ role: Role; userId?: number } & AclExtras) | undefined,
    ): Promise<Set<number>> {
        const out = new Set<number>();
        if (!viewer || viewer.role === 'admin' || plans.length === 0) return out;
        const otherIds = [...new Set(plans.map((p) => p.otherListId))];
        const rows = await tx
            .select({ id: lists.id, settings: lists.settings })
            .from(lists)
            .where(and(eq(lists.tenantId, tenantId), inArray(lists.id, otherIds)));
        const settingsById = new Map(rows.map((r) => [r.id, (r.settings ?? {}) as Record<string, unknown>]));
        return restrictedThroughFields(plans, settingsById, { ...aclExtras(viewer), role: viewer.role, userId: viewer.userId ?? 0 });
    }

    /**
     * Entradas de `FilterableField` para los rollups: la subconsulta
     * correlacionada con la fila del listado (`records.id`), que sirve tanto
     * para WHERE como para ORDER BY y para las métricas del footer.
     */
    filterableFor(plans: ThroughPlan[], tenantId: number): Map<number, FilterableField> {
        const out = new Map<number, FilterableField>();
        for (const p of plans) {
            if (p.field.type === 'rollup') {
                out.set(p.field.id, {
                    id: p.field.id,
                    type: 'rollup',
                    expr: this.rollupSubquery(p, tenantId),
                    valueKind: p.valueKind,
                });
                continue;
            }
            // v0.1.200 — un lookup también pasa a tener expresión SQL, así se
            // puede FILTRAR, ORDENAR y AGRUPAR por él (antes sólo se leía).
            //
            // Queda fuera el lookup cuyo destino es un `computed`: ése se
            // evalúa en JS sobre la fila del otro lado (`readTarget`) y no hay
            // forma de expresarlo en SQL. Sin `expr` el campo se descarta del
            // whitelist, que es el comportamiento anterior: no filtra, no
            // rompe.
            if (p.field.type === 'lookup' && p.targetField && p.targetField.type !== 'computed') {
                out.set(p.field.id, {
                    id: p.field.id,
                    type: 'lookup',
                    expr: this.lookupSubquery(p, tenantId),
                    valueKind: 'text',
                });
            }
        }
        return out;
    }

    /**
     * Inyecta en `data` de cada fila los valores de los lookups y rollups.
     * Los campos through SIN plan (config a medias o relación borrada) salen
     * con su valor vacío (`[]` / `null`), no ausentes: la UI no distingue
     * "no resolvió" de "no existe la clave".
     */
    async attach<T extends RowLike>(
        tx: Tx,
        tenantId: number,
        plans: ThroughPlan[],
        rows: T[],
        allFields: Field[] = [],
    ): Promise<T[]> {
        // v0.1.300 — columnas de sistema: salen de la propia fila (sin consultas).
        rows = withSystemValues(allFields, rows);
        const planned = new Set(plans.map((p) => p.field.id));
        const unresolved = allFields.filter((f) => isThroughField(f.type) && !planned.has(f.id));
        // v0.1.291 — «Tiempo registrado»: también se resuelve en cada lectura
        // (la suma de `time_entries`), en UNA query por página.
        const timeFields = allFields.filter((f) => f.type === 'time_tracked');
        // C5 — «Aprobación»: el estado de la última solicitud de su flujo, UNA
        // query por campo y página.
        const approvalFields = allFields.filter((f) => f.type === 'approval');
        // A9 — «Progreso del checklist»: % de ítems hechos, una query por página.
        const progressFields = allFields.filter((f) => f.type === 'checklist_progress');
        if (
            (plans.length === 0 && unresolved.length === 0 && timeFields.length === 0 && approvalFields.length === 0 && progressFields.length === 0)
            || rows.length === 0
        ) {
            return rows;
        }
        const ids = rows.map((r) => r.id);
        const values = new Map<number, Map<number, unknown>>();
        const minutes = timeFields.length > 0 ? await trackedMinutes(tx, ids) : new Map<number, number>();
        const approvalStatuses = new Map<number, Map<number, string>>();
        for (const f of approvalFields) {
            approvalStatuses.set(f.id, await latestApprovalStatuses(tx, ids, readApprovalFlowId(f.config as Record<string, unknown>)));
        }
        const percents = progressFields.length > 0 ? await checklistPercents(tx, ids) : new Map<number, number>();

        // Lookups: una query por relación (varios lookups sobre la misma
        // relación comparten las filas vinculadas).
        const groups = new Map<string, ThroughPlan[]>();
        for (const p of plans) {
            if (p.field.type !== 'lookup') continue;
            const key = `${p.relationField.id}:${p.direction}`;
            groups.set(key, [...(groups.get(key) ?? []), p]);
        }
        for (const group of groups.values()) {
            const linked = await this.linkedRows(tx, tenantId, group[0]!, ids);
            for (const p of group) {
                const m = new Map<number, unknown>();
                for (const [anchor, datas] of linked) {
                    m.set(
                        anchor,
                        datas
                            .map((d) => readTarget(p, d))
                            .filter((v) => v !== null && v !== undefined && v !== ''),
                    );
                }
                values.set(p.field.id, m);
            }
        }
        for (const p of plans) {
            if (p.field.type === 'rollup') values.set(p.field.id, await this.rollupBatch(tx, tenantId, p, ids));
        }

        return rows.map((r) => {
            const data = { ...r.data };
            for (const p of plans) {
                const v = values.get(p.field.id)?.get(r.id);
                data[jsonbKeyForField(p.field.id)] = v === undefined ? emptyValue(p) : v;
            }
            for (const f of unresolved) {
                data[jsonbKeyForField(f.id)] = f.type === 'lookup' ? [] : null;
            }
            for (const f of timeFields) data[jsonbKeyForField(f.id)] = minutes.get(r.id) ?? 0;
            for (const f of approvalFields) data[jsonbKeyForField(f.id)] = approvalStatuses.get(f.id)?.get(r.id) ?? null;
            for (const f of progressFields) data[jsonbKeyForField(f.id)] = percents.get(r.id) ?? null;
            return { ...r, data };
        });
    }

    // ── SQL ───────────────────────────────────────────────────────────────

    private async linkedRows(
        tx: Tx,
        tenantId: number,
        p: ThroughPlan,
        ids: number[],
    ): Promise<Map<number, Array<Record<string, unknown>>>> {
        const { anchor, other } = cols(p);
        const res = await tx.execute(sql`
            SELECT x.anchor AS anchor, rr.data AS data
            FROM (
                SELECT ${anchor} AS anchor, ${other} AS other,
                       row_number() OVER (PARTITION BY ${anchor} ORDER BY rel.position, rel.id) AS rn
                FROM relations rel
                WHERE rel.tenant_id = ${tenantId} AND rel.field_id = ${p.relationField.id}
                  AND ${anchor} IN (${idList(ids)})
            ) x
            JOIN records rr ON rr.id = x.other AND rr.deleted_at IS NULL
            WHERE x.rn <= ${LOOKUP_CAP}
            ORDER BY x.anchor, x.rn
        `);
        const out = new Map<number, Array<Record<string, unknown>>>();
        for (const row of res.rows as Array<{ anchor: unknown; data: unknown }>) {
            const a = Number(row.anchor);
            const list = out.get(a) ?? [];
            list.push((row.data ?? {}) as Record<string, unknown>);
            out.set(a, list);
        }
        return out;
    }

    private async rollupBatch(
        tx: Tx,
        tenantId: number,
        p: ThroughPlan,
        ids: number[],
    ): Promise<Map<number, unknown>> {
        const { anchor, other } = cols(p);
        const res = await tx.execute(sql`
            SELECT ${anchor} AS anchor, ${aggExpr(p)} AS val
            FROM relations rel
            JOIN records rr ON rr.id = ${other} AND rr.deleted_at IS NULL
            WHERE ${this.whereCore(p, tenantId, sql`${anchor} IN (${idList(ids)})`)}
            GROUP BY ${anchor}
        `);
        const out = new Map<number, unknown>();
        for (const row of res.rows as Array<{ anchor: unknown; val: unknown }>) {
            out.set(Number(row.anchor), normalize(p, row.val));
        }
        return out;
    }

    /** `(SELECT agg FROM relations … WHERE ancla = records.id AND filtro)`. */
    /**
     * Valor de un lookup como TEXTO, para filtrar / ordenar / agrupar.
     *
     * Un lookup puede traer varios valores (un registro con varios
     * vinculados), así que se reducen a una cadena. La clave se NORMALIZA
     * —distintos y ordenados— por el mismo motivo que el set de un
     * multi_select en v0.1.190: si no, «Bogotá, Medellín» y «Medellín,
     * Bogotá» serían dos grupos para el mismo conjunto. En el caso normal
     * (un solo vinculado) es exactamente lo que muestra la celda.
     */
    private lookupSubquery(p: ThroughPlan, tenantId: number): SQL {
        const { anchor, other } = cols(p);
        const t = p.targetField!;
        const text = sql`(${RR_DATA} ->> ${sql.raw(`'${jsonbKeyForField(t.id)}'`)})`;
        return sql`(
            SELECT string_agg(v, ', ' ORDER BY v)
            FROM (
                SELECT DISTINCT ${text} AS v
                FROM relations rel
                JOIN records rr ON rr.id = ${other} AND rr.deleted_at IS NULL
                WHERE ${this.whereCore(p, tenantId, sql`${anchor} = ${records.id}`)}
                  AND ${text} IS NOT NULL AND ${text} <> ''
            ) s
        )`;
    }

    private rollupSubquery(p: ThroughPlan, tenantId: number): SQL {
        const { anchor, other } = cols(p);
        return sql`(
            SELECT ${aggExpr(p)}
            FROM relations rel
            JOIN records rr ON rr.id = ${other} AND rr.deleted_at IS NULL
            WHERE ${this.whereCore(p, tenantId, sql`${anchor} = ${records.id}`)}
        )`;
    }

    private whereCore(p: ThroughPlan, tenantId: number, anchorCond: SQL): SQL {
        const byId = new Map<number, FilterableField>(
            p.otherFields.map((f) => [f.id, { id: f.id, type: f.type }]),
        );
        const filter = compileFilterTree(byId, p.filter, { now: new Date(), timeZone: p.timeZone }, RR_DATA);
        const base = sql`rel.tenant_id = ${tenantId} AND rel.field_id = ${p.relationField.id} AND ${anchorCond}`;
        return filter ? sql`${base} AND (${filter})` : base;
    }
}

/**
 * v0.1.291 — Minutos registrados por registro de una página (la misma cuenta
 * que `timeTrackedExpr`: un cronómetro en curso suma 0 hasta detenerse).
 */
async function trackedMinutes(tx: Tx, ids: number[]): Promise<Map<number, number>> {
    const res = await tx.execute(sql`
        SELECT te.record_id AS id, round(coalesce(sum(te.seconds), 0) / 60.0) AS minutes
        FROM time_entries te
        WHERE te.record_id IN (${idList(ids)})
        GROUP BY te.record_id
    `);
    const out = new Map<number, number>();
    for (const row of res.rows as Array<{ id: unknown; minutes: unknown }>) {
        out.set(Number(row.id), Number(row.minutes) || 0);
    }
    return out;
}

/**
 * A9 — % de ítems de checklist hechos por registro de una página (la misma
 * cuenta que `checklistProgressExpr`). Sin ítems, el registro no aparece.
 */
async function checklistPercents(tx: Tx, ids: number[]): Promise<Map<number, number>> {
    const res = await tx.execute(sql`
        SELECT ci.record_id AS id, round(100.0 * count(*) FILTER (WHERE ci.done) / count(*)) AS pct
        FROM record_checklist_items ci
        WHERE ci.record_id IN (${idList(ids)})
        GROUP BY ci.record_id
    `);
    const out = new Map<number, number>();
    for (const row of res.rows as Array<{ id: unknown; pct: unknown }>) {
        out.set(Number(row.id), Number(row.pct) || 0);
    }
    return out;
}

// ── helpers puros ─────────────────────────────────────────────────────────

/**
 * `IN ($1, $2, …)` con cada id bindeado. (`= ANY($1)` no sirve: drizzle
 * serializa un array JS como JSON, no como array de Postgres.)
 */
function idList(ids: number[]): SQL {
    return sql.join(ids.map((id) => sql`${id}`), sql`, `);
}

function asId(v: unknown): number | null {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
    return Number.isInteger(n) && n > 0 ? n : null;
}

/** Columnas de `relations` según la dirección: ancla = el registro de ESTA lista. */
function cols(p: ThroughPlan): { anchor: SQL; other: SQL } {
    return p.direction === 'forward'
        ? { anchor: sql.raw('rel.source_record_id'), other: sql.raw('rel.target_record_id') }
        : { anchor: sql.raw('rel.target_record_id'), other: sql.raw('rel.source_record_id') };
}

function aggExpr(p: ThroughPlan): SQL {
    const t = p.targetField;
    const typed = t ? fieldTypedExpr({ id: t.id, type: t.type }, RR_DATA) : sql`NULL`;
    // Las fechas se comparan como texto ISO (ordenan igual y no dependen del
    // parser de fechas del driver).
    const text = t ? sql`(${RR_DATA} ->> ${sql.raw(`'${jsonbKeyForField(t.id)}'`)})` : sql`NULL`;
    switch (p.operation) {
        case 'sum':
            return sql`coalesce(sum(${typed}), 0)`;
        case 'avg':
            return sql`avg(${typed})`;
        case 'min':
            return p.valueKind === 'text' ? sql`min(${text})` : sql`min(${typed})`;
        case 'max':
            return p.valueKind === 'text' ? sql`max(${text})` : sql`max(${typed})`;
        case 'count':
        default:
            return sql`count(*)`;
    }
}

function normalize(p: ThroughPlan, v: unknown): unknown {
    if (v === null || v === undefined) return null;
    if (p.valueKind === 'text') return String(v);
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function emptyValue(p: ThroughPlan): unknown {
    if (p.field.type === 'lookup') return [];
    return p.operation === 'count' || p.operation === 'sum' ? 0 : null;
}

/** Valor del campo destino en una fila vinculada (evalúa computed del otro lado). */
function readTarget(p: ThroughPlan, data: Record<string, unknown>): unknown {
    const t = p.targetField;
    if (!t) return null;
    if (t.type === 'computed') {
        return evaluateComputed(t, p.otherFields, (id) => data[jsonbKeyForField(id)] ?? null);
    }
    return data[jsonbKeyForField(t.id)] ?? null;
}
