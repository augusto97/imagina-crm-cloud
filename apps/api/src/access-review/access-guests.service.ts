import { Injectable } from '@nestjs/common';
import {
    ACCESS_GUEST_RECORDS_SHOWN,
    ACCESS_PAGE_SIZE,
    GUEST_LEVELS,
    guestLevelOf,
    type AccessGuest,
    type AccessGuestFilter,
    type AccessGuestItem,
    type AccessGuestsPage,
    type AccessGuestsQuery,
    type CutGuestAccessInput,
    type CutGuestAccessResult,
    type Field,
    type GuestLevel,
    type GuestShareIssue,
    type RolePermissions,
} from '@imagina-base/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import type { Tx } from '../db/client';
import { auditLog, lists, memberships, recordShares, records, users } from '../db/schema';
import { FieldsService } from '../fields/fields.service';
import { editListUserAccess, removeGuestIfNoAccess, withGuestLevel } from '../guests/guest-access-tx';
import { explainShares, type ShareWorth } from '../guests/guest-shares';
import { resolvePermissions } from '../lists/list-acl';
import { RealtimeService } from '../realtime/realtime.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { loadPeople, matchesText, type PersonRow } from './access-people';
import { recordTitles, titleOf } from './record-titles';

/** Registros sueltos que se leen de una vez (300 invitados con muchos registros). */
const MAX_SHARES = 20_000;

interface ListRow {
    id: number;
    slug: string;
    name: string;
    settings: Record<string, unknown>;
    users: Record<string, RolePermissions>;
}

interface ShareInfo {
    id: number;
    recordId: number;
    listId: number;
    userId: number;
    level: string;
    createdBy: number | null;
    createdAt: Date;
    trashed: boolean;
    by: string | null;
}

/** Todos los invitados con lo que tienen y lo que hoy vale: de aquí salen el listado, los avisos y la descarga. */
export interface GuestIndex {
    people: PersonRow[];
    lists: Map<number, ListRow>;
    /** id del invitado → las listas enteras que tiene. */
    wholeLists: Map<number, Array<{ list: ListRow; level: GuestLevel }>>;
    /** id del invitado → sus registros sueltos. */
    shares: Map<number, Array<ShareInfo & { worth: ShareWorth; issue: GuestShareIssue | null }>>;
}

/** El registro ya no abre: no vale nada hoy (o está en la papelera). */
export function isDead(s: { worth: ShareWorth; trashed: boolean }): boolean {
    return s.trashed || s.worth.share === null;
}

/**
 * Revisión de accesos — la gente de afuera: qué tiene cada quien, si hoy abre
 * (con la misma cuenta que usa el servidor al dejarla entrar) y el recorte, de a
 * uno o de a varios. Recortar NUNCA sube un nivel ni cambia quién compartió:
 * bajar un registro que ya no abría no lo vuelve a abrir. Volver a abrirlo es
 * otra acción (`renew`), a nombre de quien la pide.
 */
@Injectable()
export class AccessGuestsService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly fields: FieldsService,
        private readonly audit: AuditService,
        private readonly realtime: RealtimeService,
    ) {}

    async page(tenantId: number, query: AccessGuestsQuery): Promise<AccessGuestsPage> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const index = await this.index(tx, tenantId);
            const matching = index.people.filter((p) => {
                if (!matchesText(query.q, p.name, p.email)) return false;
                if (query.list_id === undefined) return true;
                return (index.wholeLists.get(p.user_id) ?? []).some((l) => l.list.id === query.list_id) || (index.shares.get(p.user_id) ?? []).some((s) => s.listId === query.list_id);
            });
            const is: Record<AccessGuestFilter, (p: PersonRow) => boolean> = {
                all: () => true,
                whole_list: (p) => (index.wholeLists.get(p.user_id)?.length ?? 0) > 0,
                dead: (p) => (index.shares.get(p.user_id) ?? []).some(isDead),
                idle: (p) => p.idle,
            };
            const counts = Object.fromEntries((Object.keys(is) as AccessGuestFilter[]).map((k) => [k, matching.filter(is[k]).length])) as Record<AccessGuestFilter, number>;
            const found = matching.filter(is[query.filter]);
            const from = (query.page - 1) * ACCESS_PAGE_SIZE;
            const slice = found.slice(from, from + ACCESS_PAGE_SIZE);
            return {
                items: await this.toGuests(tx, tenantId, index, slice, ACCESS_GUEST_RECORDS_SHOWN),
                total: found.length,
                page: query.page,
                page_size: ACCESS_PAGE_SIZE,
                counts,
            };
        });
    }

    /** Un invitado con TODOS sus registros (la tarjeta abierta). `null` si no es invitado aquí. */
    async one(tenantId: number, userId: number): Promise<AccessGuest | null> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const index = await this.index(tx, tenantId, [userId]);
            return (await this.toGuests(tx, tenantId, index, index.people, MAX_SHARES))[0] ?? null;
        });
    }

    async index(tx: Tx, tenantId: number, only?: readonly number[]): Promise<GuestIndex> {
        const people = await loadPeople(tx, tenantId, { roles: ['guest'], ids: only });
        const listRows = await tx
            .select({
                id: lists.id,
                slug: lists.slug,
                name: lists.name,
                titleField: sql<unknown>`${lists.settings} -> 'title_field_id'`,
                permissions: sql<unknown>`${lists.settings} -> 'permissions'`,
            })
            .from(lists)
            .where(eq(lists.tenantId, tenantId))
            .orderBy(asc(lists.position), asc(lists.id));
        const byId = new Map<number, ListRow>();
        const wholeLists: GuestIndex['wholeLists'] = new Map();
        const guestIds = new Set(people.map((p) => p.user_id));
        for (const l of listRows) {
            const settings = { ...(l.permissions ? { permissions: l.permissions } : {}), ...(l.titleField ? { title_field_id: l.titleField } : {}) };
            const own = l.permissions ? resolvePermissions(settings).users : {};
            const list: ListRow = { id: l.id, slug: l.slug, name: l.name, settings, users: own };
            byId.set(l.id, list);
            for (const [key, perms] of Object.entries(own)) {
                if (!guestIds.has(Number(key))) continue;
                wholeLists.set(Number(key), [...(wholeLists.get(Number(key)) ?? []), { list, level: guestLevelOf(perms) ?? 'view' }]);
            }
        }
        const shares: GuestIndex['shares'] = new Map();
        if (people.length > 0) {
            const rows = await tx
                .select({
                    id: recordShares.id,
                    recordId: recordShares.recordId,
                    listId: recordShares.listId,
                    userId: recordShares.userId,
                    level: recordShares.level,
                    createdBy: recordShares.createdBy,
                    createdAt: recordShares.createdAt,
                    trashed: sql<boolean>`${records.deletedAt} IS NOT NULL`,
                    by: users.name,
                })
                .from(recordShares)
                .innerJoin(records, eq(records.id, recordShares.recordId))
                .leftJoin(users, eq(users.id, recordShares.createdBy))
                .where(and(eq(recordShares.tenantId, tenantId), only ? inArray(recordShares.userId, [...guestIds]) : undefined))
                .orderBy(desc(recordShares.id))
                .limit(MAX_SHARES);
            const worth = await explainShares(tx, tenantId, rows);
            for (const r of rows) {
                // Una lista en la papelera: nadie la abre, no se lista.
                if (!guestIds.has(r.userId) || !byId.has(r.listId)) continue;
                const w = worth.get(r.id) ?? { share: null, issue: 'sharer_gone' as const };
                const mine = shares.get(r.userId) ?? [];
                mine.push({ ...r, worth: w, issue: r.trashed ? 'record_trashed' : w.issue });
                shares.set(r.userId, mine);
            }
        }
        return { people, lists: byId, wholeLists, shares };
    }

    /** Invitados del índice, con los títulos de sus registros y quién compartió cada lista. */
    async toGuests(tx: Tx, tenantId: number, index: GuestIndex, people: readonly PersonRow[], maxRecords: number): Promise<AccessGuest[]> {
        const ids = people.map((p) => p.user_id);
        const shown = new Map(ids.map((id) => [id, (index.shares.get(id) ?? []).slice(0, maxRecords)]));
        const refs = [...shown.values()].flat();
        const titles = await recordTitles(tx, tenantId, refs, index.lists, await this.fieldsOf(tx, tenantId, refs.map((r) => r.listId)));
        const givers = await this.listGivers(tx, tenantId, ids);
        return people.map((p): AccessGuest => {
            const all = index.shares.get(p.user_id) ?? [];
            return {
                user_id: p.user_id,
                name: p.name,
                email: p.email,
                state: p.state,
                last_seen_at: p.last_seen_at,
                seen_since: p.seen_since,
                idle: p.idle,
                lists: (index.wholeLists.get(p.user_id) ?? []).map(({ list, level }) => {
                    const by = givers.get(`${p.user_id}:${list.id}`);
                    return { list_id: list.id, slug: list.slug, name: list.name, level, shared_by: by?.name ?? null, shared_at: by?.at ?? null };
                }),
                records: (shown.get(p.user_id) ?? []).map((s) => ({
                    share_id: s.id,
                    record_id: s.recordId,
                    list_id: s.listId,
                    list_slug: index.lists.get(s.listId)!.slug,
                    list_name: index.lists.get(s.listId)!.name,
                    title: titleOf(titles, s.recordId),
                    level: s.level as GuestLevel,
                    effective: isDead(s) ? null : (s.worth.share?.level ?? null),
                    issue: s.issue,
                    shared_by: s.by,
                    shared_at: s.createdAt.toISOString(),
                })),
                records_total: all.length,
                records_dead: all.filter(isDead).length,
            };
        });
    }

    /** Quitar, bajar de nivel o volver a abrir accesos de invitados. Cada uno queda en la bitácora. */
    async cut(tenantId: number, actorId: number, input: CutGuestAccessInput): Promise<CutGuestAccessResult> {
        const touchedLists = new Set<number>();
        let listsChanged = false;
        const result = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const index = await this.index(tx, tenantId, await this.guestsIn(tx, tenantId, input.items));
            const nameOf = new Map(index.people.map((p) => [p.user_id, p.name]));
            const targets = this.expand(index, input.items);
            let changed = 0;

            // Listas enteras: por lista, con la fila bloqueada.
            for (const [listId, guests] of targets.lists) {
                const touched: number[] = [];
                const done = await editListUserAccess(tx, tenantId, [listId], (_list, access) => {
                    for (const id of guests) {
                        const mine = access[String(id)];
                        if (!mine) continue;
                        if (input.action === 'remove') delete access[String(id)];
                        else if (input.action === 'lower' && rank(guestLevelOf(mine) ?? 'view') > rank(input.level)) access[String(id)] = withGuestLevel(mine, input.level);
                        else continue;
                        touched.push(id);
                    }
                    return touched.length > 0 ? access : null;
                });
                for (const list of done) {
                    listsChanged = true;
                    for (const id of touched) {
                        changed += 1;
                        await this.audit.logInTx(tx, {
                            tenantId,
                            userId: actorId,
                            action: input.action === 'remove' ? 'guest.unshare' : 'guest.level_change',
                            targetType: 'list',
                            targetId: list.id,
                            targetLabel: list.name,
                            meta: { guest_id: id, person: nameOf.get(id) ?? '', ...(input.action === 'lower' ? { level: input.level } : {}) },
                        });
                    }
                }
            }

            // Registros sueltos.
            const picked = targets.shares.filter((s) =>
                input.action === 'remove' ? true : input.action === 'lower' ? rank(s.level as GuestLevel) > rank(input.level) : s.issue !== null && s.issue !== 'record_trashed',
            );
            if (picked.length > 0) {
                const where = and(eq(recordShares.tenantId, tenantId), inArray(recordShares.id, picked.map((s) => s.id)));
                const rows =
                    input.action === 'remove'
                        ? await tx.delete(recordShares).where(where).returning({ id: recordShares.id })
                        : await tx
                              .update(recordShares)
                              .set(input.action === 'lower' ? { level: input.level } : { createdBy: actorId })
                              .where(where)
                              .returning({ id: recordShares.id });
                const done = new Set(rows.map((r) => r.id));
                const titles = await recordTitles(tx, tenantId, picked, index.lists, await this.fieldsOf(tx, tenantId, picked.map((s) => s.listId)));
                for (const s of picked) {
                    if (!done.has(s.id)) continue;
                    changed += 1;
                    touchedLists.add(s.listId);
                    await this.audit.logInTx(tx, {
                        tenantId,
                        userId: actorId,
                        action: input.action === 'remove' ? 'guest.unshare' : input.action === 'lower' ? 'guest.level_change' : 'guest.share_record',
                        targetType: 'record',
                        targetId: s.recordId,
                        targetLabel: `${index.lists.get(s.listId)?.name ?? ''} · ${titleOf(titles, s.recordId)}`,
                        meta: {
                            guest_id: s.userId,
                            person: nameOf.get(s.userId) ?? '',
                            ...(input.action === 'lower' ? { level: input.level } : {}),
                            ...(input.action === 'renew' ? { level: s.level, renewed: true } : {}),
                        },
                    });
                }
            }

            // Quien se quedó sin nada sale de la empresa (como al quitarle el
            // último acceso a mano); «quitar del todo», también si ya no tenía nada.
            const removed: string[] = [];
            if (input.action === 'remove') {
                for (const p of index.people) {
                    if (!(await removeGuestIfNoAccess(tx, tenantId, p.user_id))) continue;
                    removed.push(p.name);
                    await this.audit.logInTx(tx, { tenantId, userId: actorId, action: 'guest.remove', targetType: 'user', targetId: p.user_id, targetLabel: p.email });
                }
            }
            return { changed, skipped: Math.max(0, targets.asked - changed), guests_removed: removed };
        });
        if (listsChanged || result.guests_removed.length > 0) this.realtime.lists(tenantId);
        for (const listId of touchedLists) this.realtime.records(tenantId, listId);
        return result;
    }

    // ─────────── Internos ───────────

    /** De quiénes son los accesos pedidos (para leer sólo lo suyo). */
    private async guestsIn(tx: Tx, tenantId: number, items: readonly AccessGuestItem[]): Promise<number[]> {
        const ids = new Set<number>();
        const shareIds: number[] = [];
        for (const i of items) {
            if (i.kind === 'record') shareIds.push(i.share_id);
            else ids.add(i.user_id);
        }
        if (shareIds.length > 0) {
            const rows = await tx
                .select({ userId: recordShares.userId })
                .from(recordShares)
                .innerJoin(memberships, and(eq(memberships.userId, recordShares.userId), eq(memberships.tenantId, recordShares.tenantId), eq(memberships.role, 'guest')))
                .where(and(eq(recordShares.tenantId, tenantId), inArray(recordShares.id, shareIds)));
            for (const r of rows) ids.add(r.userId);
        }
        return [...ids];
    }

    /** Lo pedido, abierto en listas y registros concretos (sin repetir). `asked`: cuántos accesos son. */
    private expand(index: GuestIndex, items: readonly AccessGuestItem[]): { lists: Map<number, Set<number>>; shares: Array<ShareInfo & { issue: GuestShareIssue | null }>; asked: number } {
        const listTargets = new Map<number, Set<number>>();
        const shareTargets = new Map<number, ShareInfo & { issue: GuestShareIssue | null }>();
        const byShare = new Map([...index.shares.values()].flat().map((s) => [s.id, s]));
        let missing = 0;
        const addList = (listId: number, userId: number): void => {
            listTargets.set(listId, (listTargets.get(listId) ?? new Set()).add(userId));
        };
        const whole = (userId: number): number[] => (index.wholeLists.get(userId) ?? []).map((l) => l.list.id);
        for (const i of items) {
            if (i.kind === 'record') {
                const s = byShare.get(i.share_id);
                if (s) shareTargets.set(s.id, s);
                else missing += 1;
            } else if (i.kind === 'list') {
                if (whole(i.user_id).includes(i.list_id)) addList(i.list_id, i.user_id);
                else missing += 1;
            } else {
                for (const listId of whole(i.user_id)) addList(listId, i.user_id);
                for (const s of index.shares.get(i.user_id) ?? []) shareTargets.set(s.id, s);
            }
        }
        const asked = missing + shareTargets.size + [...listTargets.values()].reduce((a, s) => a + s.size, 0);
        return { lists: listTargets, shares: [...shareTargets.values()], asked };
    }

    private fieldsOf(tx: Tx, tenantId: number, listIds: readonly number[]): Promise<Map<number, Field[]>> {
        return this.fields.listByListIdsWithinTx(tx, tenantId, [...new Set(listIds)]);
    }

    /** Quién compartió cada lista entera, según la bitácora (la última vez). */
    private async listGivers(tx: Tx, tenantId: number, guestIds: readonly number[]): Promise<Map<string, { name: string; at: string }>> {
        if (guestIds.length === 0) return new Map();
        const guest = sql<string>`${auditLog.meta} ->> 'guest_id'`;
        const rows = await tx
            .select({ listId: auditLog.targetId, guest, name: users.name, at: auditLog.createdAt })
            .from(auditLog)
            .leftJoin(users, eq(users.id, auditLog.userId))
            .where(and(eq(auditLog.tenantId, tenantId), eq(auditLog.action, 'guest.share_list'), inArray(guest, guestIds.map(String))))
            .orderBy(asc(auditLog.id));
        const out = new Map<string, { name: string; at: string }>();
        for (const r of rows) if (r.listId !== null && r.name) out.set(`${r.guest}:${r.listId}`, { name: r.name, at: r.at.toISOString() });
        return out;
    }
}

function rank(level: GuestLevel): number {
    return GUEST_LEVELS.indexOf(level);
}
