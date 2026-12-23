import { MAX_RECORD_SHARES_PER_GUEST, type GuestLevel, type GuestShareIssue } from '@imagina-base/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { loadAclSubjects } from '../authz/acl-subjects';
import { canAny } from '../authz/can';
import type { Tx } from '../db/client';
import { lists, recordShares, records } from '../db/schema';
import { assignmentKeys, effectivePermissions, listRowInScope, type AclSubject, type GuestShare, type GuestShares } from '../lists/list-acl';

/**
 * v0.1.525 — Lo que VALE hoy cada registro suelto compartido con un invitado.
 *
 * Quien comparte da, como mucho, lo que él tiene: se resuelve AL LEER, con su
 * acceso vigente (rol, rol propio, equipos, permisos de la lista), no con una
 * copia de cuando compartió — así, bajarle el rol o esconderle un campo también
 * alcanza a los de afuera, sin nada que sincronizar. Falla cerrado: si quien
 * compartió ya no está (o su cuenta está desactivada), o ya no ve ese registro,
 * el acceso no vale nada hasta que alguien lo vuelva a compartir; si ya no lo
 * edita, «puede editar» baja a «puede comentar».
 */
export interface ShareRow {
    id: number;
    recordId: number;
    listId: number;
    userId: number;
    level: string;
    createdBy: number | null;
}

/** id del acceso → lo que vale hoy (`null` = nada). */
export async function resolveShares(tx: Tx, tenantId: number, rows: readonly ShareRow[]): Promise<Map<number, GuestShare | null>> {
    return new Map([...(await explainShares(tx, tenantId, rows))].map(([id, w]) => [id, w.share]));
}

/** Lo que vale un acceso hoy y, si vale menos de lo que dice, por qué. */
export interface ShareWorth {
    share: GuestShare | null;
    issue: GuestShareIssue | null;
}

/** Lo mismo que `resolveShares`, con el motivo de los que ya no valen (o valen menos). */
export async function explainShares(tx: Tx, tenantId: number, rows: readonly ShareRow[]): Promise<Map<number, ShareWorth>> {
    const out = new Map<number, ShareWorth>(rows.map((r) => [r.id, { share: null, issue: 'sharer_gone' }]));
    if (rows.length === 0) return out;
    const worth = (row: ShareRow, by: AclSubject, edit: boolean): ShareWorth => ({
        share: { listId: row.listId, level: cappedLevel(row.level, edit), by },
        issue: row.level === 'edit' && !edit ? 'sharer_cannot_edit' : null,
    });
    const sharers = await loadSharers(tx, tenantId, rows.map((r) => r.createdBy));
    const listIds = [...new Set(rows.map((r) => r.listId))];
    const listRows = await tx
        // Sólo `permissions`: es lo único que lee el ACL (los diseños pesan).
        .select({ id: lists.id, permissions: sql<unknown>`${lists.settings} -> 'permissions'` })
        .from(lists)
        .where(and(eq(lists.tenantId, tenantId), inArray(lists.id, listIds)));
    const settingsOf = new Map(listRows.map((l) => [l.id, l.permissions ? { permissions: l.permissions } : {}] as [number, Record<string, unknown>]));

    // Con alcance «todos» no hace falta leer el registro; con «los asignados» o
    // «los que creó», sí.
    const pending = new Map<number, Array<{ row: ShareRow; by: AclSubject; edit: boolean }>>();
    for (const row of rows) {
        const by = row.createdBy !== null ? sharers.get(row.createdBy) : undefined;
        const settings = settingsOf.get(row.listId);
        if (!by || !settings) continue;
        out.set(row.id, { share: null, issue: 'sharer_cannot_see' });
        const perms = effectivePermissions(settings, by);
        if (perms.view === 'none' || !canAny(by, ['view_records', 'view_own_records'])) continue;
        const edit = row.level === 'edit' && perms.edit !== 'none' && canAny(by, ['edit_records', 'edit_own_records']);
        if (perms.view === 'all' && (!edit || perms.edit === 'all')) {
            out.set(row.id, worth(row, by, edit));
        } else {
            pending.set(row.listId, [...(pending.get(row.listId) ?? []), { row, by, edit }]);
        }
    }
    for (const [listId, items] of pending) {
        const settings = settingsOf.get(listId)!;
        const keys = Object.values(assignmentKeys(settings)).filter((k): k is string => k !== null);
        const data = keys.length > 0 ? sql`jsonb_build_object(${sql.join(keys.map((k) => sql`${k}::text, ${records.data} -> ${k}::text`), sql`, `)})` : sql`'{}'::jsonb`;
        const found = await tx
            .select({ id: records.id, createdBy: records.createdBy, data: sql<Record<string, unknown>>`${data}` })
            .from(records)
            .where(and(eq(records.tenantId, tenantId), eq(records.listId, listId), inArray(records.id, [...new Set(items.map((i) => i.row.recordId))])));
        const rowOf = new Map(found.map((r) => [r.id, r]));
        for (const { row, by, edit } of items) {
            const rec = rowOf.get(row.recordId);
            if (!rec || !listRowInScope(settings, by, 'view', rec)) continue;
            out.set(row.id, worth(row, by, edit && listRowInScope(settings, by, 'edit', rec)));
        }
    }
    return out;
}

/**
 * Los registros sueltos de unos invitados (todos los suyos, o sólo los de un
 * registro), ya recortados. Único lugar que arma `GuestShares`.
 */
export async function loadGuestShares(
    tx: Tx,
    tenantId: number,
    userIds: readonly number[],
    recordId?: number,
): Promise<Map<number, GuestShares>> {
    const ids = [...new Set(userIds)].filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) return new Map();
    const rows = await tx
        .select({
            id: recordShares.id,
            recordId: recordShares.recordId,
            listId: recordShares.listId,
            userId: recordShares.userId,
            level: recordShares.level,
            createdBy: recordShares.createdBy,
        })
        .from(recordShares)
        .where(
            and(
                eq(recordShares.tenantId, tenantId),
                inArray(recordShares.userId, ids),
                recordId !== undefined ? eq(recordShares.recordId, recordId) : undefined,
            ),
        )
        .orderBy(asc(recordShares.id))
        .limit(MAX_RECORD_SHARES_PER_GUEST * ids.length);
    const worth = await resolveShares(tx, tenantId, rows);
    const out = new Map<number, Map<number, GuestShare>>();
    for (const r of rows) {
        const share = worth.get(r.id);
        if (!share) continue;
        const mine = out.get(r.userId) ?? new Map<number, GuestShare>();
        mine.set(r.recordId, share);
        out.set(r.userId, mine);
    }
    return out;
}

function cappedLevel(level: string, canEdit: boolean): GuestLevel {
    if (level === 'edit') return canEdit ? 'edit' : 'comment';
    return level === 'comment' ? 'comment' : 'view';
}

/** Quienes compartieron, con su acceso de HOY (los que ya no están no vienen). */
async function loadSharers(tx: Tx, tenantId: number, userIds: ReadonlyArray<number | null>): Promise<Map<number, AclSubject>> {
    const out = new Map<number, AclSubject>();
    for (const [id, { disabled, ...who }] of await loadAclSubjects(tx, tenantId, userIds)) {
        // Un cliente del portal o alguien que hoy es invitado no comparte nada.
        if (disabled || who.role === 'client' || who.role === 'guest') continue;
        out.set(id, who);
    }
    return out;
}
