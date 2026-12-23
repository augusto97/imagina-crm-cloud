import { guestListPermissions, type GuestLevel, type RolePermissions } from '@imagina-base/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { lists, memberships, recordShares } from '../db/schema';
import { resolvePermissions } from '../lists/list-acl';

/**
 * Lo que comparten «Invitados» y la revisión de accesos al QUITAR o BAJAR lo que
 * tiene una persona de afuera. Todo dentro de la transacción de quien llama.
 */

/** Cambia el acceso por persona de unas listas, con la fila bloqueada. Devuelve las que cambiaron. */
export async function editListUserAccess(
    tx: Tx,
    tenantId: number,
    listIds: readonly number[],
    edit: (list: { id: number; name: string; settings: Record<string, unknown> }, users: Record<string, RolePermissions>) => Record<string, RolePermissions> | null,
): Promise<Array<{ id: number; name: string }>> {
    if (listIds.length === 0) return [];
    const rows = await tx
        .select({ id: lists.id, name: lists.name, settings: lists.settings })
        .from(lists)
        .where(and(eq(lists.tenantId, tenantId), inArray(lists.id, [...new Set(listIds)])))
        .orderBy(asc(lists.id))
        .for('update');
    const changed: Array<{ id: number; name: string }> = [];
    for (const l of rows) {
        const settings = (l.settings ?? {}) as Record<string, unknown>;
        const doc = resolvePermissions(settings);
        const users = edit({ id: l.id, name: l.name, settings }, { ...doc.users });
        if (users === null) continue;
        await tx
            .update(lists)
            .set({ settings: { ...settings, permissions: { ...doc, users } }, updatedAt: new Date() })
            .where(and(eq(lists.tenantId, tenantId), eq(lists.id, l.id)));
        changed.push({ id: l.id, name: l.name });
    }
    return changed;
}

/** Las listas en las que esa persona tiene un acceso propio. */
export async function listIdsSharedWith(tx: Tx, tenantId: number, userId: number): Promise<number[]> {
    const rows = await tx
        .select({ id: lists.id })
        .from(lists)
        .where(and(eq(lists.tenantId, tenantId), sql`${lists.settings} -> 'permissions' -> 'users' ? ${String(userId)}`));
    return rows.map((r) => r.id);
}

/** Quita el acceso propio de esa persona en todas las listas. */
export async function dropPersonListAccess(tx: Tx, tenantId: number, userId: number): Promise<Array<{ id: number; name: string }>> {
    const key = String(userId);
    return editListUserAccess(tx, tenantId, await listIdsSharedWith(tx, tenantId, userId), (_list, users) => {
        delete users[key];
        return users;
    });
}

/** Sin ninguna lista ni registro compartido, el invitado sale de la empresa. `true` si salió. */
export async function removeGuestIfNoAccess(tx: Tx, tenantId: number, guestId: number): Promise<boolean> {
    const who = and(eq(memberships.tenantId, tenantId), eq(memberships.userId, guestId));
    const [m] = await tx.select({ role: memberships.role }).from(memberships).where(who).limit(1);
    if (m?.role !== 'guest') return false;
    const [share] = await tx
        .select({ id: recordShares.id })
        .from(recordShares)
        .where(and(eq(recordShares.tenantId, tenantId), eq(recordShares.userId, guestId)))
        .limit(1);
    if (share) return false;
    if ((await listIdsSharedWith(tx, tenantId, guestId)).length > 0) return false;
    await tx.delete(memberships).where(who);
    return true;
}

/** El acceso de un invitado a una lista con otro nivel, sin mostrarle nada que ya tuviera escondido. */
export function withGuestLevel(prev: RolePermissions, level: GuestLevel): RolePermissions {
    const base = guestListPermissions(level);
    return {
        ...base,
        create: base.create && prev.create,
        fields_hidden: [...(prev.fields_hidden ?? [])],
        ...((prev.readonly_field_ids ?? []).length > 0 ? { readonly_field_ids: [...prev.readonly_field_ids!] } : {}),
    };
}
