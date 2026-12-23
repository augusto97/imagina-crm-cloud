import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
    ACCESS_PAGE_SIZE,
    ACCESS_PREVIEW_PAGE_SIZE,
    ACCESS_ROLE_LABELS,
    CAPABILITIES_BY_ROLE,
    LIST_ACCESS_LEVEL_LABELS,
    customRoleKey,
    effectiveCapabilities,
    parseCustomRoleKey,
    readMirrorListMarker,
    withListAccessLevel,
    type AccessGroupRef,
    type AccessPeoplePage,
    type AccessPeopleQuery,
    type AccessPreview,
    type AccessPreviewQuery,
    type AccessReach,
    type AccessSubjectDetail,
    type AccessSubjectKind,
    type PlanModule,
    type Role,
    type SetPersonAccessInput,
} from '@imagina-base/shared';
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { loadAclSubjects } from '../authz/acl-subjects';
import { canAny } from '../authz/can';
import type { Tx } from '../db/client';
import { memberships, records, teamMembers, teams, customRoles } from '../db/schema';
import { ExportService } from '../export/export.service';
import { FieldsService } from '../fields/fields.service';
import { editListUserAccess } from '../guests/guest-access-tx';
import { loadGuestShares } from '../guests/guest-shares';
import { assignmentKeys, effectivePermissions, listRowInScope, scopeWhere, sharesInList, type AclSubject } from '../lists/list-acl';
import { ListsService } from '../lists/lists.service';
import { RealtimeService } from '../realtime/realtime.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { evaluateList, evaluateTeam, loadAccessData } from './access-matrix';
import { STAFF, loadPeople, matchesText, type PersonRow } from './access-people';

/** Columnas que caben en «Ver como…» (una lista de 200 campos no se lee en una ventana). */
const PREVIEW_COLUMNS = 40;

/**
 * Revisión de accesos — por persona, equipo y rol. Nada de aquí decide un
 * acceso: arma a la otra persona como la arma el servidor en cada pedido
 * (`loadAclSubjects`, `loadGuestShares`) y le pregunta a las mismas funciones
 * del ACL. «Ver como…» pide los registros con el acceso de esa persona, pero el
 * pedido sigue siendo de quien administra: no hay sesión ajena ni se escribe nada.
 */
@Injectable()
export class AccessReviewService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly fields: FieldsService,
        private readonly lists: ListsService,
        private readonly exports_: ExportService,
        private readonly audit: AuditService,
        private readonly realtime: RealtimeService,
    ) {}

    async people(tenantId: number, query: AccessPeopleQuery, disabledModules: readonly PlanModule[]): Promise<AccessPeoplePage> {
        const all = await this.tenantDb.withTenant(tenantId, (tx) => loadPeople(tx, tenantId, { roles: STAFF }));
        // Sin «Roles propios» en el plan, cada quien trabaja con su rol base.
        if (disabledModules.includes('custom_roles')) for (const p of all) p.role_name = ACCESS_ROLE_LABELS[p.role];
        const found = all.filter((p) => (query.idle === undefined || p.idle) && matchesText(query.q, p.name, p.email, p.role_name, ...p.teams.map((t) => t.name)));
        const from = (query.page - 1) * ACCESS_PAGE_SIZE;
        return { items: found.slice(from, from + ACCESS_PAGE_SIZE).map(toPerson), total: found.length, page: query.page, page_size: ACCESS_PAGE_SIZE };
    }

    /** Los equipos y roles que se pueden revisar, con cuántas personas tiene cada uno. */
    async groups(tx: Tx, tenantId: number, disabledModules: readonly PlanModule[]): Promise<{ teams: AccessGroupRef[]; roles: AccessGroupRef[] }> {
        const teamRows = await tx
            .select({
                id: teams.id,
                name: teams.name,
                color: teams.color,
                // Los nombres van a mano: dentro de la subconsulta, `${teams.id}` sale sin su tabla.
                n: sql<number>`(SELECT count(*)::int FROM ${teamMembers} tm JOIN ${memberships} m ON m.user_id = tm.user_id AND m.tenant_id = tm.tenant_id WHERE tm.team_id = teams.id AND tm.tenant_id = teams.tenant_id)`,
            })
            .from(teams)
            .where(eq(teams.tenantId, tenantId))
            .orderBy(sql`lower(${teams.name})`);
        const counts = await tx
            .select({ role: memberships.role, custom: memberships.customRoleId, n: sql<number>`count(*)::int` })
            .from(memberships)
            .where(eq(memberships.tenantId, tenantId))
            .groupBy(memberships.role, memberships.customRoleId);
        // Un rol propio sólo vale si el plan lo incluye: sin él, cada quien es su base.
        const own = disabledModules.includes('custom_roles')
            ? []
            : await tx.select().from(customRoles).where(eq(customRoles.tenantId, tenantId)).orderBy(sql`lower(${customRoles.name})`);
        const ids = new Set(own.map((r) => r.id));
        const base = (role: Role): number => counts.filter((c) => c.role === role && (c.custom === null || !ids.has(c.custom))).reduce((a, c) => a + c.n, 0);
        return {
            teams: teamRows.map((t) => ({ id: String(t.id), name: t.name, member_count: t.n, color: t.color ?? null, base_name: null })),
            roles: [
                ...STAFF.map((role) => ({ id: role as string, name: ACCESS_ROLE_LABELS[role], member_count: base(role), color: null, base_name: null })),
                ...own.map((r) => ({
                    id: customRoleKey(r.id),
                    name: r.name,
                    member_count: counts.filter((c) => c.custom === r.id).reduce((a, c) => a + c.n, 0),
                    color: null,
                    base_name: ACCESS_ROLE_LABELS[r.baseRole as Role] ?? r.baseRole,
                })),
            ],
        };
    }

    /** Lo que ve y hace una persona, un equipo o un rol, en cada lista. */
    async subject(tenantId: number, kind: AccessSubjectKind, id: string, disabledModules: readonly PlanModule[]): Promise<AccessSubjectDetail> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            if (kind === 'person') return this.personDetail(tx, tenantId, asId(id));
            const { teams: teamRefs, roles } = await this.groups(tx, tenantId, disabledModules);
            const ref = (kind === 'team' ? teamRefs : roles).find((r) => r.id === id);
            if (!ref) throw subjectNotFound();
            const data = await loadAccessData(tx, tenantId, this.fields);
            const head = { kind, id, name: ref.name, person: null, member_count: ref.member_count, editable: false };
            if (kind === 'team') {
                return { ...head, full_access: false, capabilities: null, lists: data.lists.map((l) => evaluateTeam(data, l, Number(id))) };
            }
            const who = await this.roleSubject(tx, tenantId, id);
            return {
                ...head,
                full_access: who.role === 'admin',
                capabilities: [...(who.capabilities ?? [])],
                lists: data.lists.map((l) => evaluateList(data, l, who)),
            };
        });
    }

    private async personDetail(tx: Tx, tenantId: number, userId: number): Promise<AccessSubjectDetail> {
        const { person, who } = await this.personSubject(tx, tenantId, userId);
        const data = await loadAccessData(tx, tenantId, this.fields);
        return {
            kind: 'person',
            id: String(userId),
            name: person.name,
            person: toPerson(person),
            member_count: null,
            full_access: who.role === 'admin',
            editable: isEditable(person),
            capabilities: [...(who.capabilities ?? [])],
            lists: data.lists.map((l) => evaluateList(data, l, who)).filter((l) => who.role !== 'guest' || l.view !== 'none' || l.shared_records > 0),
        };
    }

    /** Cuántos registros alcanza a ver en cada lista, en UNA consulta (con el mismo alcance que el listado). */
    async reach(tenantId: number, userId: number): Promise<AccessReach> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const { who } = await this.personSubject(tx, tenantId, userId);
            const data = await loadAccessData(tx, tenantId, this.fields);
            const cases: SQL[] = [];
            const all: number[] = [];
            const ids: number[] = [];
            for (const list of data.lists) {
                const mine = sharesInList(who, list.id);
                const { view } = evaluateList(data, list, who);
                if (view === 'none' && (mine.shares?.size ?? 0) === 0) continue;
                ids.push(list.id);
                const where = scopeWhere(effectivePermissions(list.settings, mine).view, mine, assignmentKeys(list.settings));
                if (where === undefined) all.push(list.id);
                else cases.push(sql`WHEN ${list.id}::bigint THEN (${where})`);
            }
            if (ids.length === 0) return { lists: [] };
            const inReach = cases.length === 0 ? sql`true` : sql`CASE ${records.listId} ${sql.join(cases, sql` `)} ELSE true END`;
            const rows = await tx
                .select({
                    listId: records.listId,
                    total: sql<number>`count(*)::int`,
                    reach: sql<number>`(count(*) FILTER (WHERE ${inReach}))::int`,
                })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), isNull(records.deletedAt), isNull(records.parentId), inArray(records.listId, ids)))
                .groupBy(records.listId);
            const byList = new Map(rows.map((r) => [r.listId, r]));
            return { lists: ids.map((id) => ({ list_id: id, reach: byList.get(id)?.reach ?? 0, total: byList.get(id)?.total ?? 0 })) };
        });
    }

    /** «Ver como…»: una página de la lista con el acceso de esa persona. Sólo lee. */
    async preview(tenantId: number, userId: number, listId: number, query: AccessPreviewQuery): Promise<AccessPreview> {
        const list = await this.lists.get(tenantId, String(listId));
        const settings = list.settings;
        const { who, hidden, readonly } = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const found = await this.personSubject(tx, tenantId, userId);
            const data = await loadAccessData(tx, tenantId, this.fields);
            const row = data.byId.get(listId);
            if (!row) throw subjectNotFound();
            const own = evaluateList(data, row, found.who);
            return { who: sharesInList(found.who, listId), hidden: own.hidden_fields.map((f) => f.label), readonly: new Set(own.readonly_fields.map((f) => f.id)) };
        });
        const canSee = canAny(who, ['view_records', 'view_own_records']);
        const page = canSee
            ? await this.exports_.textPage(tenantId, who, String(listId), {
                  page: query.page,
                  limit: ACCESS_PREVIEW_PAGE_SIZE,
                  search: query.q || undefined,
                  maxColumns: PREVIEW_COLUMNS,
              })
            : { columns: [], rows: [], total: 0 };
        // Qué podría cambiar o borrar de lo que ve: la fila entera (el campo de
        // asignación puede estarle oculto) contra el mismo alcance.
        const raw = page.rows.length
            ? await this.tenantDb.withTenant(tenantId, (tx) =>
                  tx
                      .select({ id: records.id, createdBy: records.createdBy, data: records.data })
                      .from(records)
                      .where(and(eq(records.tenantId, tenantId), eq(records.listId, listId), inArray(records.id, page.rows.map((r) => r.id)))),
              )
            : [];
        const rowOf = new Map(raw.map((r) => [r.id, r]));
        const mirrored = readMirrorListMarker(settings) !== null;
        const allowed = (id: number, action: 'edit' | 'delete'): boolean => {
            const row = rowOf.get(id);
            const caps = action === 'edit' ? (['edit_records', 'edit_own_records'] as const) : (['delete_records', 'delete_own_records'] as const);
            return row !== undefined && canAny(who, caps) && listRowInScope(settings, who, action, row);
        };
        return {
            list_id: listId,
            list_name: list.name,
            columns: page.columns.map((c) => ({ id: c.id, label: c.label, type: c.type, readonly: readonly.has(c.id) })),
            rows: page.rows.map((r) => ({ ...r, can_edit: allowed(r.id, 'edit'), can_delete: !mirrored && allowed(r.id, 'delete') })),
            total: page.total,
            page: query.page,
            page_size: ACCESS_PREVIEW_PAGE_SIZE,
            hidden_fields: hidden,
        };
    }

    /**
     * Cambia el acceso de UNA persona a una o varias listas (o le quita su
     * excepción). Los campos que ya no veía siguen ocultos: aquí no se muestra
     * nada nuevo, eso se hace en los permisos de la lista.
     */
    async setPersonAccess(tenantId: number, actorId: number, userId: number, input: SetPersonAccessInput): Promise<{ changed: number }> {
        const key = String(userId);
        const changed = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const { person, who } = await this.personSubject(tx, tenantId, userId);
            assertEditable(person);
            const out = await editListUserAccess(tx, tenantId, input.list_ids, (list, users) => {
                if (input.access === 'inherit') {
                    if (users[key] === undefined) return null;
                    delete users[key];
                    return users;
                }
                users[key] = withListAccessLevel(effectivePermissions(list.settings, who), input.access);
                return users;
            });
            for (const list of out) {
                await this.audit.logInTx(tx, {
                    tenantId,
                    userId: actorId,
                    action: 'access.person_change',
                    targetType: 'list',
                    targetId: list.id,
                    targetLabel: list.name,
                    meta: {
                        user_id: userId,
                        person: person.name,
                        access: input.access,
                        access_label: input.access === 'inherit' ? 'el de su rol o equipo' : LIST_ACCESS_LEVEL_LABELS[input.access].label,
                    },
                });
            }
            return out.length;
        });
        if (changed > 0) this.realtime.lists(tenantId);
        return { changed };
    }

    // ─────────── Internos ───────────

    /** La persona (del equipo o invitada) y ella misma como sujeto del ACL, con su acceso de hoy. */
    private async personSubject(tx: Tx, tenantId: number, userId: number): Promise<{ person: PersonRow; who: AclSubject }> {
        const [person] = await loadPeople(tx, tenantId, { ids: [userId] });
        const subject = (await loadAclSubjects(tx, tenantId, [userId])).get(userId);
        // Un cliente del portal no usa la app: no hay nada que revisar por lista.
        if (!person || !subject || person.role === 'client') throw subjectNotFound();
        const { disabled: _disabled, ...who } = subject;
        if (!who.customRoleId) person.role_name = ACCESS_ROLE_LABELS[person.role];
        if (who.role === 'guest') who.shares = (await loadGuestShares(tx, tenantId, [userId])).get(userId) ?? new Map();
        return { person, who };
    }

    private async roleSubject(tx: Tx, tenantId: number, id: string): Promise<AclSubject> {
        const customId = parseCustomRoleKey(id);
        if (customId === null) {
            const role = id as Role;
            return { userId: 0, role, teamIds: [], customRoleId: null, capabilities: [...CAPABILITIES_BY_ROLE[role]] };
        }
        const [row] = await tx.select().from(customRoles).where(and(eq(customRoles.tenantId, tenantId), eq(customRoles.id, customId))).limit(1);
        if (!row) throw subjectNotFound();
        const role = row.baseRole as Role;
        return { userId: 0, role, teamIds: [], customRoleId: customId, capabilities: effectiveCapabilities(role, row.capabilities) };
    }
}

export function toPerson({ custom_role_id: _drop, ...person }: PersonRow) {
    return person;
}

function isEditable(p: PersonRow): boolean {
    return p.role !== 'admin' && p.role !== 'guest' && p.role !== 'client' && !p.via_agency;
}

function assertEditable(p: PersonRow): void {
    if (isEditable(p)) return;
    const refuse = (message: string): never => {
        throw new BadRequestException({ code: 'access_not_editable', message, data: { status: 400 } });
    };
    if (p.via_agency) {
        throw new ForbiddenException({ code: 'agency_member', message: 'Esta persona entra como parte de la agencia que administra la empresa: la agencia decide su acceso.', data: { status: 403 } });
    }
    if (p.role === 'admin') refuse('Quien administra la empresa ve y hace todo en todas las listas. Para recortarle el acceso, cámbiale el rol.');
    refuse('El acceso de una persona invitada se cambia en «Invitados».');
}

function asId(raw: string): number {
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n <= 0) throw subjectNotFound();
    return n;
}

export function subjectNotFound(): NotFoundException {
    return new NotFoundException({ code: 'access_subject_not_found', message: 'No está en esta empresa', data: { status: 404 } });
}
