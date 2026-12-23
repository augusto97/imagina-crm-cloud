import { jsonbKeyForField, resolveTitleFieldId, type Field } from '@imagina-base/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { records } from '../db/schema';

/**
 * El título de registros de VARIAS listas en una sola consulta (el campo de
 * título cambia según la lista). Es para quien administra la empresa, que lo ve
 * todo: no aplica el acceso de nadie más.
 */
export async function recordTitles(
    tx: Tx,
    tenantId: number,
    refs: ReadonlyArray<{ listId: number; recordId: number }>,
    lists: ReadonlyMap<number, { settings: Record<string, unknown> }>,
    fieldsByList: ReadonlyMap<number, Field[]>,
): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const keys = new Map<number, string>();
    for (const listId of new Set(refs.map((r) => r.listId))) {
        const titleId = resolveTitleFieldId(fieldsByList.get(listId) ?? [], lists.get(listId)?.settings ?? {});
        if (titleId !== null) keys.set(listId, jsonbKeyForField(titleId));
    }
    const ids = [...new Set(refs.filter((r) => keys.has(r.listId)).map((r) => r.recordId))];
    if (ids.length === 0) return out;
    const key = sql`CASE ${records.listId} ${sql.join(
        [...keys].map(([listId, k]) => sql`WHEN ${listId}::bigint THEN ${k}::text`),
        sql` `,
    )} END`;
    const rows = await tx
        .select({ id: records.id, title: sql<string | null>`${records.data} ->> (${key})` })
        .from(records)
        .where(and(eq(records.tenantId, tenantId), inArray(records.id, ids)));
    for (const r of rows) if (r.title && r.title.trim() !== '') out.set(r.id, r.title.trim().slice(0, 200));
    return out;
}

export function titleOf(titles: ReadonlyMap<number, string>, recordId: number): string {
    return titles.get(recordId) ?? `Registro #${recordId}`;
}
