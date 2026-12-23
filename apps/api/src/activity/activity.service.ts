import { Injectable, NotFoundException } from '@nestjs/common';
import type { FieldTransition } from '@imagina-base/shared';
import {
    jsonbKeyForField,
    type ActivityAction,
    type ActivityDto,
    type FieldHistoryEntry,
    type FieldHistoryPage
    } from '@imagina-base/shared';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { activity, fields as fieldsTable, records } from '../db/schema';
import { assignmentKeys, guestExtraHidden, listRowInScope, sharesInList, withDependentComputed, type AclSubject } from '../lists/list-acl';
import { effectivePermissions, scopeWhere } from '../lists/list-acl';
import { ListsService } from '../lists/lists.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { ActivityRepository, type ActivityRow } from './activity.repository';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
/** Ventana en la que las ediciones de la descripción de una persona se juntan. */
export const DESCRIPTION_MERGE_MS = 10 * 60 * 1000;

/** `{ description: { from, to } }` y nada más → el par; si no, null. */
function descriptionOnlyChange(diff: unknown): { from: unknown; to: unknown } | null {
    if (!diff || typeof diff !== 'object') return null;
    const keys = Object.keys(diff as Record<string, unknown>);
    if (keys.length !== 1 || keys[0] !== 'description') return null;
    const pair = (diff as { description?: unknown }).description;
    if (!pair || typeof pair !== 'object' || !('to' in pair)) return null;
    return pair as { from: unknown; to: unknown };
}

/**
 * v0.1.525 — Lo único del historial que ve un invitado: que el registro se creó,
 * cambió o volvió. El resto es la operación interna (aprobaciones, checklists,
 * WhatsApp, firmas, lo que anota un agente de IA, títulos de otros registros).
 */
const GUEST_ACTIONS: readonly ActivityAction[] = ['record_created', 'record_updated', 'record_restored'];

/** Diff por campo entre dos `data` de record: `{ fN: { from, to } }`. */
export function computeDiff(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
    const diff: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const from = before[key] ?? null;
        const to = after[key] ?? null;
        if (JSON.stringify(from) !== JSON.stringify(to)) {
            diff[key] = { from, to };
        }
    }
    return diff;
}

@Injectable()
export class ActivityService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly repo: ActivityRepository,
        private readonly lists: ListsService,
    ) {}

    /**
     * v0.1.506 (A18) — Los cambios de UN campo de un registro, del más viejo al
     * más nuevo (los últimos `limit`). Sin ACL: quien llama ya comprobó que el
     * registro se ve y que el campo no está oculto.
     */
    async fieldTransitionsInTx(tx: Tx, tenantId: number, recordId: number, fieldId: number, limit = 500): Promise<FieldTransition[]> {
        const key = `f${fieldId}`;
        const rows = await tx
            .select({ at: activity.createdAt, d: sql<unknown>`${activity.diff} -> ${key}` })
            .from(activity)
            .where(and(eq(activity.tenantId, tenantId), eq(activity.recordId, recordId), sql`${activity.diff} -> ${key} is not null`))
            .orderBy(desc(activity.id))
            .limit(limit);
        return rows
            .reverse()
            .filter((r): r is { at: Date; d: { from?: unknown; to?: unknown } } => r.d !== null && typeof r.d === 'object' && 'to' in (r.d as object))
            .map((r) => ({ at: r.at, from: r.d.from ?? null, to: r.d.to ?? null }));
    }

    /**
     * v0.1.506 (A18) — Cuándo cambió por última vez un campo en cada registro
     * (el kanban: «lleva 3 d en esta columna»). Los que no tienen cambios
     * registrados no vienen (quien llama usa la creación del registro).
     */
    async lastChangeInTx(tx: Tx, tenantId: number, recordIds: readonly number[], fieldId: number): Promise<Map<number, Date>> {
        const out = new Map<number, Date>();
        if (recordIds.length === 0) return out;
        const key = `f${fieldId}`;
        const rows = await tx
            .selectDistinctOn([activity.recordId], { recordId: activity.recordId, at: activity.createdAt })
            .from(activity)
            .where(and(eq(activity.tenantId, tenantId), inArray(activity.recordId, [...recordIds]), sql`${activity.diff} -> ${key} is not null`))
            .orderBy(activity.recordId, desc(activity.id));
        for (const r of rows) if (r.recordId !== null) out.set(r.recordId, r.at);
        return out;
    }

    /** Escribe una entrada DENTRO del tx de la mutación (atómico). */
    /** v0.1.526 — la misma acción sobre muchos registros de una lista (una sola escritura). */
    logManyInTx(tx: Tx, params: { tenantId: number; listId: number; recordIds: readonly number[]; userId: number | null; action: ActivityAction }): Promise<void> {
        return this.repo.logMany(
            tx,
            params.recordIds.map((recordId) => ({ tenantId: params.tenantId, listId: params.listId, recordId, userId: params.userId, action: params.action, diff: {} })),
        );
    }

    logInTx(
        tx: Tx,
        params: {
            tenantId: number;
            listId: number;
            recordId: number | null;
            userId: number | null;
            action: ActivityAction;
            diff?: Record<string, unknown>;
            /** E6 — el agente de IA que hizo (o propuso) el cambio. */
            agentId?: number | null;
        },
    ): Promise<void> {
        return this.repo.log(tx, {
            tenantId: params.tenantId,
            listId: params.listId,
            recordId: params.recordId,
            userId: params.userId,
            action: params.action,
            diff: params.diff ?? {},
            agentId: params.agentId ?? null,
        });
    }

    /**
     * Edición de la DESCRIPCIÓN de un registro.
     *
     * La descripción se guarda sola mientras la persona escribe (cada ~1 s):
     * con una entrada por guardado, la actividad se llenaba de "actualizó
     * este registro" vacíos. Ahora el diff es `{ description: { from, to } }`
     * con un RESUMEN de texto (no el documento entero) y las ediciones
     * seguidas de la misma persona dentro de `DESCRIPTION_MERGE_MS` reescriben
     * su última entrada en vez de sumar otra — siempre que sea la última del
     * registro (si en el medio pasó otra cosa, la línea de tiempo la respeta).
     */
    async logDescriptionEdit(
        tx: Tx,
        params: { tenantId: number; listId: number; recordId: number; userId: number | null; from: string; to: string },
    ): Promise<void> {
        const last = await this.repo.latestForRecord(tx, params.tenantId, params.recordId);
        const prev = last ? descriptionOnlyChange(last.diff) : null;
        if (
            last
            && prev
            && last.action === 'record_updated'
            && (last.userId ?? null) === (params.userId ?? null)
            && Date.now() - last.createdAt.getTime() <= DESCRIPTION_MERGE_MS
        ) {
            await this.repo.rewrite(tx, params.tenantId, last.id, { description: { from: prev.from, to: params.to } });
            return;
        }
        await this.repo.log(tx, {
            tenantId: params.tenantId,
            listId: params.listId,
            recordId: params.recordId,
            userId: params.userId,
            action: 'record_updated',
            diff: { description: { from: params.from, to: params.to } },
        });
    }

    /**
     * v0.1.291 — Historial de UN campo de un registro, paginado por cursor.
     *
     * El mismo ACL que la ficha: el registro tiene que existir en ESTA lista
     * y estar al alcance del rol de quien mira, y el campo tiene que ser de la
     * lista y no estar oculto para él (si no, 404 opaco: no se revela si
     * existe). La actividad no cuelga del registro con FK, así que un registro
     * borrado no tiene historial que mostrar.
     */
    async fieldHistory(
        tenantId: number,
        listIdOrSlug: string,
        recordId: number,
        fieldId: number,
        opts: { cursor?: number; limit?: number; viewer: AclSubject },
    ): Promise<FieldHistoryPage> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const limit = Math.min(Math.max(Math.trunc(opts.limit ?? HISTORY_DEFAULT_LIMIT) || HISTORY_DEFAULT_LIMIT, 1), HISTORY_MAX_LIMIT);
        const key = jsonbKeyForField(fieldId);
        const rows = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [field] = await tx
                .select({ id: fieldsTable.id, slug: fieldsTable.slug, type: fieldsTable.type })
                .from(fieldsTable)
                .where(and(eq(fieldsTable.id, fieldId), eq(fieldsTable.listId, list.id)))
                .limit(1);
            if (!field) throw historyNotFound();
            if ((await this.hiddenFieldIds(tx, list, opts.viewer)).has(field.id)) throw historyNotFound();
            const [rec] = await tx
                .select({ id: records.id, data: records.data, createdBy: records.createdBy })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), eq(records.listId, list.id), eq(records.id, recordId), sql`${records.deletedAt} IS NULL`))
                .limit(1);
            if (!rec) throw historyNotFound();
            if (!listRowInScope(list.settings, opts.viewer, 'view', { id: rec.id, createdBy: rec.createdBy, data: rec.data })) {
                throw historyNotFound();
            }
            return this.repo.fieldHistory(tx, tenantId, list.id, recordId, key, { cursor: opts.cursor, limit: limit + 1 });
        });
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        return {
            data: page.map((r) => toHistoryEntry(r, key)),
            meta: { next_cursor: hasMore ? String(page[page.length - 1]!.id) : null },
        };
    }

    async list(
        tenantId: number,
        listIdOrSlug: string,
        opts: { recordId?: number; cursor?: number; limit?: number; viewer?: AclSubject },
    ): Promise<{ data: ActivityDto[]; meta: { next_cursor: string | null } }> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const limit = Math.min(Math.max(Math.trunc(opts.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
        const guest = opts.viewer?.role === 'guest';
        const { rows, hiddenKeys } = await this.tenantDb.withTenant(tenantId, async (tx) => {
            // SEC-25 (v0.1.226): la actividad es una LECTURA de los registros
            // (el alta guarda TODOS sus valores en el diff). Se muestra sólo la
            // de los registros que esta persona puede ver, sin los campos que
            // su rol tiene ocultos.
            let where: SQL | undefined;
            let hiddenKeys = new Set<string>();
            if (opts.viewer) {
                const perms = effectivePermissions(list.settings, sharesInList(opts.viewer, list.id));
                const scope = scopeWhere(perms.view, opts.viewer, assignmentKeys(list.settings));
                if (scope) {
                    where = inArray(
                        activity.recordId,
                        tx
                            .select({ id: records.id })
                            .from(records)
                            .where(and(eq(records.tenantId, tenantId), eq(records.listId, list.id), scope)),
                    );
                }
                hiddenKeys = new Set([...(await this.hiddenFieldIds(tx, list, opts.viewer))].map((id) => jsonbKeyForField(id)));
                if (guest) where = and(where, inArray(activity.action, [...GUEST_ACTIONS]));
            }
            const rows = await this.repo.list(tx, tenantId, list.id, {
                recordId: opts.recordId,
                cursor: opts.cursor,
                limit: limit + 1,
                where: where ?? sql`true`,
            });
            return { rows, hiddenKeys };
        });
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore ? String(page[page.length - 1]!.id) : null;
        const visible = page.map((r) => {
            if (guest) return { ...r, diff: guestDiff(r.diff, hiddenKeys) };
            return hiddenKeys.size > 0 ? { ...r, diff: stripKeys(r.diff, hiddenKeys) } : r;
        });
        return {
            // Un cambio en algo que el invitado no ve tampoco se le anuncia.
            data: (guest ? visible.filter((r) => r.action !== 'record_updated' || Object.keys(r.diff as object).length > 0) : visible).map(toActivity),
            meta: { next_cursor: nextCursor },
        };
    }

    /**
     * Los campos de la lista que quien mira NO ve: la misma regla de la ficha
     * (v0.1.525: también lo que se calcula —un campo con IA— a partir de uno
     * oculto, que antes salía en el historial).
     */
    private async hiddenFieldIds(tx: Tx, list: { id: number; settings: Record<string, unknown> }, viewer: AclSubject): Promise<Set<number>> {
        if (viewer.role === 'admin') return new Set();
        const who = sharesInList(viewer, list.id);
        const slugs = effectivePermissions(list.settings, who).fields_hidden;
        if (slugs.length === 0 && who.role !== 'guest') return new Set();
        const all = await tx
            .select({ id: fieldsTable.id, slug: fieldsTable.slug, type: fieldsTable.type, config: fieldsTable.config })
            .from(fieldsTable)
            .where(eq(fieldsTable.listId, list.id));
        const ids = new Set([...all.filter((f) => slugs.includes(f.slug)).map((f) => f.id), ...guestExtraHidden(all, who)]);
        return withDependentComputed(
            all.map((f) => ({ id: f.id, type: f.type, config: f.config as Record<string, unknown> | null })),
            ids,
        );
    }
}

const HISTORY_DEFAULT_LIMIT = 20;
const HISTORY_MAX_LIMIT = 100;

function historyNotFound(): NotFoundException {
    return new NotFoundException({
        code: 'field_history_not_found',
        message: 'No se encontró el historial de ese campo',
        data: { status: 404 },
    });
}

function toHistoryEntry(row: ActivityRow, key: string): FieldHistoryEntry {
    const pair = (row.diff as Record<string, unknown> | null)?.[key];
    const p = pair && typeof pair === 'object' ? (pair as { from?: unknown; to?: unknown }) : {};
    return {
        id: row.id,
        user_id: row.userId,
        user_name: agentAuthor(row),
        action: row.action as ActivityAction,
        from: p.from ?? null,
        to: p.to ?? null,
        created_at: row.createdAt.toISOString(),
    };
}

function toActivity(row: ActivityRow): ActivityDto {
    return {
        id: row.id,
        list_id: row.listId,
        record_id: row.recordId,
        user_id: row.userId,
        action: row.action as ActivityAction,
        // v0.1.149 — el nombre de quien hizo el cambio: sin esto el feed
        // sólo podía decir "por usuario #2".
        user_name: row.userName,
        diff: row.diff,
        created_at: row.createdAt.toISOString(),
        // E6 — el agente de IA (un agente borrado conserva su id y pierde el nombre).
        agent: row.agentId ? { id: row.agentId, name: row.agentName ?? 'Un agente de IA' } : null,
    };
}

/** E6 — Quién, en el historial de un campo: el agente (y quien aplicó su propuesta). */
function agentAuthor(row: ActivityRow): string | null {
    if (!row.agentId) return row.userName;
    const agent = `Agente «${row.agentName ?? 'de IA'}»`;
    return row.userName ? `${row.userName} (propuesta del ${agent.charAt(0).toLowerCase()}${agent.slice(1)})` : agent;
}

/** El diff sin las claves `f{id}` de los campos ocultos para quien mira. */
function stripKeys(diff: unknown, hidden: Set<string>): Record<string, unknown> {
    if (!diff || typeof diff !== 'object') return {};
    return Object.fromEntries(Object.entries(diff as Record<string, unknown>).filter(([k]) => !hidden.has(k)));
}

/** Para un invitado: sólo cambios de campos que ve y de la descripción (lista blanca). */
function guestDiff(diff: unknown, hidden: Set<string>): Record<string, unknown> {
    if (!diff || typeof diff !== 'object') return {};
    return Object.fromEntries(
        Object.entries(diff as Record<string, unknown>).filter(([k]) => (/^f\d+$/.test(k) && !hidden.has(k)) || k === 'description'),
    );
}
