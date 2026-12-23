import 'reflect-metadata';
import { NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AccessReviewList, Capability, Field, RolePermissions } from '@imagina-base/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccessGuestsService } from '../src/access-review/access-guests.service';
import { AccessOutsideService } from '../src/access-review/access-outside.service';
import { AccessReportService } from '../src/access-review/access-report.service';
import { AccessReviewController } from '../src/access-review/access-review.controller';
import { AccessReviewService } from '../src/access-review/access-review.service';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AuditService } from '../src/audit/audit.service';
import { canAny } from '../src/authz/can';
import { REQUIRE_CAPABILITY } from '../src/authz/require-capability.decorator';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { auditLog, forms, lists as listsTable, memberships, personalAccessTokens, publicLists, recordShares, records, tenants, users, webhookSubscriptions } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { ExportService } from '../src/export/export.service';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { resolvePermissions, sharesInList } from '../src/lists/list-acl';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { MembersRepository } from '../src/members/members.repository';
import { MembersService } from '../src/members/members.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordsController } from '../src/records/records.controller';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { CustomRolesService } from '../src/roles/custom-roles.service';
import { TeamsService } from '../src/teams/teams.service';
import { ALLOW_GUEST } from '../src/tenancy/allow-guest.decorator';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { TenantTimeZones } from '../src/tenancy/tenant-time-zone.service';
import { TenantGuard, type TenantContext } from '../src/tenancy/tenant.guard';
import { startPostgres, type TestPg } from './helpers/containers';

/**
 * Revisión de accesos. Lo que dice la matriz se compara con lo que el servidor
 * DEJA HACER de verdad: el mismo guard arma a cada persona y se intenta ver,
 * crear, editar y borrar con `RecordsService` y las capacidades que piden los
 * endpoints de registros. Si un día una regla del acceso cambia en un solo lado,
 * esto falla.
 */
describe('Revisión de accesos (Postgres real)', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let lists: ListsService;
    let fieldsSvc: FieldsService;
    let recs: RecordsService;
    let guard: TenantGuard;
    let members: MembersService;
    let teams: TeamsService;
    let review: AccessReviewService;
    let guests: AccessGuestsService;
    let outside: AccessOutsideService;
    let report: AccessReportService;
    let controller: AccessReviewController;
    let tenantId: number;
    let otherTenant: number;
    let teamId: number;
    const who: Record<string, number> = {};
    const L: Record<string, number> = {};
    const F: Record<string, Field> = {};

    const NONE: RolePermissions = { view: 'none', create: false, edit: 'none', delete: 'none', fields_hidden: [] };
    const FULL: RolePermissions = { view: 'all', create: true, edit: 'all', delete: 'all', fields_hidden: [] };
    const STAFF = ['ana', 'gema', 'abel', 'vera', 'toni', 'pau'] as const;
    const LISTS = ['clientes', 'casos', 'pedidos', 'privada', 'tienda'] as const;

    /** La persona como la arma un pedido real. */
    async function actorOf(userId: number, extra: Record<string, unknown> = {}): Promise<Actor> {
        const handler = function handler(): void {};
        Reflect.defineMetadata(ALLOW_GUEST, true, handler);
        const req = { authUserId: userId, headers: { 'x-tenant-id': String(tenantId) }, method: 'GET', ...extra } as Record<string, unknown>;
        await guard.canActivate({ switchToHttp: () => ({ getRequest: () => req }), getHandler: () => handler, getClass: () => class Ctrl {} } as unknown as ExecutionContext);
        const t = req.tenant as TenantContext;
        return { userId, role: t.role, teamIds: t.teamIds, customRoleId: t.customRoleId, capabilities: t.capabilities, shares: t.shares };
    }
    /** Las capacidades que pide de verdad cada endpoint de registros. */
    const needs = (method: 'list' | 'create' | 'update' | 'remove'): Capability[] =>
        Reflect.getMetadata(REQUIRE_CAPABILITY, RecordsController.prototype[method] as object) as Capability[];

    const usersOf = async (slug: string) => resolvePermissions((await lists.get(tenantId, slug)).settings).users;

    const works = async (fn: () => Promise<unknown>): Promise<boolean> => {
        try {
            await fn();
            return true;
        } catch {
            return false;
        }
    };
    const inTenant = <T>(fn: Parameters<typeof withTenant<T>>[2]): Promise<T> => withTenant(pg.db, tenantId, fn);

    /** Un registro creado por esa persona (la fila es de quien se diga, se haya podido o no). */
    async function seed(slug: string, createdBy: number, data: Record<string, unknown> = {}): Promise<number> {
        const title = F[`${slug}.titulo`]!;
        const [row] = await inTenant((tx) =>
            tx.insert(records).values({ tenantId, listId: L[slug]!, createdBy, data: { [`f${title.id}`]: `R ${slug}`, ...data } } as never).returning({ id: records.id }),
        );
        return row!.id;
    }

    /** Lo que el servidor deja hacer, en palabras de la matriz. */
    async function reality(userId: number, slug: string) {
        const actor = await actorOf(userId);
        const extra = slug === 'casos' ? { [`f${F['casos.secreto']!.id}`]: 'SECRETO-9', [`f${F['casos.estado']!.id}`]: 'abierto' } : {};
        const mine = await seed(slug, userId, extra);
        const theirs = await seed(slug, who.ana === userId ? who.gema! : who.ana!, extra);
        const assigned = slug === 'casos' ? await seed(slug, who.ana === userId ? who.gema! : who.ana!, { ...extra, [`f${F['casos.responsable']!.id}`]: userId }) : null;
        const page = canAny(actor, needs('list')) && (await works(() => recs.list(tenantId, actor, slug, { limit: 200 } as never))) ? (await recs.list(tenantId, actor, slug, { limit: 200 } as never)).data : [];
        const seen = new Set(page.map((r) => r.id));
        const title = F[`${slug}.titulo`]!;
        const edit = (id: number) => (canAny(actor, needs('update')) ? works(() => recs.update(tenantId, actor, slug, id, { data: { [`f${title.id}`]: `otro ${Math.random()}` } })) : Promise.resolve(false));
        const remove = (id: number) => (canAny(actor, needs('remove')) ? works(() => recs.remove(tenantId, actor, slug, id)) : Promise.resolve(false));
        const scope = async (ok: (id: number) => Promise<boolean> | boolean) => {
            const [m, t, a] = [await ok(mine), await ok(theirs), assigned === null ? null : await ok(assigned)];
            return t ? 'all' : a ? 'assigned' : m ? 'own' : 'none';
        };
        const keys = new Set(page.filter((r) => r.id === theirs || r.id === mine).flatMap((r) => Object.keys(r.data)));
        const readonly: number[] = [];
        for (const f of Object.values(F).filter((x) => x.list_id === L[slug] && x.type === 'text' && x.id !== title.id && keys.has(`f${x.id}`))) {
            if (canAny(actor, needs('update')) && !(await works(() => recs.update(tenantId, actor, slug, mine, { data: { [`f${f.id}`]: 'cambio' } })))) readonly.push(f.id);
        }
        return {
            view: await scope((id) => seen.has(id)),
            create: canAny(actor, needs('create')) && (await works(() => recs.create(tenantId, actor, slug, { data: { [`f${title.id}`]: 'nuevo' } }))),
            edit: await scope(edit),
            delete: await scope(remove),
            keys,
            readonly,
        };
    }

    beforeAll(async () => {
        pg = await startPostgres();
        tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        const audit = new AuditService(tenantDb);
        lists = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsSvc = new FieldsService(tenantDb, new FieldsRepository(), lists, rt);
        recs = new RecordsService(tenantDb, new RecordsRepository(), lists, fieldsSvc, rt, new ActivityService(tenantDb, new ActivityRepository(), lists), new AutomationDispatcher(), new RelationsRepository());
        guard = new TenantGuard(tenantDb, new Reflector());
        teams = new TeamsService(tenantDb, rt, audit);
        members = new MembersService(tenantDb, new MembersRepository(), {} as never, { assertCanAddMember: () => Promise.resolve() } as never, teams, undefined, rt, pg.db);
        const roles = new CustomRolesService(tenantDb, rt, audit);
        const zones = new TenantTimeZones(tenantDb);
        review = new AccessReviewService(tenantDb, fieldsSvc, lists, new ExportService(tenantDb, lists, fieldsSvc, {} as never, recs), audit, rt);
        guests = new AccessGuestsService(tenantDb, fieldsSvc, audit, rt);
        outside = new AccessOutsideService(tenantDb, zones, audit);
        report = new AccessReportService(tenantDb, fieldsSvc, review, guests, outside, zones, audit);
        controller = new AccessReviewController(review, guests, outside, report);

        tenantId = (await pg.db.insert(tenants).values({ slug: 'acme', name: 'Acme', plan: 'enterprise' }).returning())[0]!.id;
        otherTenant = (await pg.db.insert(tenants).values({ slug: 'otra', name: 'Otra', plan: 'enterprise' }).returning())[0]!.id;
        for (const name of ['ana', 'gema', 'abel', 'vera', 'toni', 'pau', 'gus', 'nora', 'beto', 'zoe']) {
            who[name] = (await pg.db.insert(users).values({ email: `${name}@acme.test`, name: name[0]!.toUpperCase() + name.slice(1), passwordHash: 'x' }).returning())[0]!.id;
        }
        const roleOf = { ana: 'admin', gema: 'manager', abel: 'agent', vera: 'viewer', toni: 'viewer', pau: 'agent', gus: 'guest', nora: 'guest', beto: 'manager' } as const;
        await inTenant((tx) => tx.insert(memberships).values(Object.entries(roleOf).map(([n, role]) => ({ tenantId, userId: who[n]!, role, joinedAt: new Date() }))));
        await withTenant(pg.db, otherTenant, (tx) => tx.insert(memberships).values({ tenantId: otherTenant, userId: who.zoe!, role: 'admin' }));
        // Un rol propio: parte de Agente, sin crear ni borrar.
        const role = await roles.create(tenantId, who.ana!, { name: 'Revisor', base_role: 'agent', capabilities: ['access_admin', 'view_records', 'view_own_records', 'edit_own_records', 'export_records'] } as never);
        await inTenant((tx) => tx.update(memberships).set({ customRoleId: role.id }).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, who.pau!))));
        teamId = (await teams.create(tenantId, who.ana!, { name: 'Ventas', member_ids: [who.toni!] } as never)).id;
        await inTenant(async (tx) => {
            await tx.execute(sql`INSERT INTO team_members (tenant_id, team_id, user_id) VALUES (${tenantId}, ${teamId}, ${who.toni!}) ON CONFLICT DO NOTHING`);
        });

        for (const slug of LISTS) {
            L[slug] = (await lists.create(tenantId, { name: slug[0]!.toUpperCase() + slug.slice(1) })).id;
            F[`${slug}.titulo`] = await fieldsSvc.create(tenantId, slug, { label: 'Título', type: 'text', slug: 'titulo' } as never);
        }
        const add = async (list: string, slug: string, label: string, type: string, config = {}) => (F[`${list}.${slug}`] = await fieldsSvc.create(tenantId, list, { label, type, slug, config } as never));
        await add('clientes', 'correo', 'Correo', 'email');
        await add('casos', 'secreto', 'Margen', 'text');
        await add('casos', 'estado', 'Estado', 'text');
        await add('casos', 'responsable', 'Responsable', 'user');
        await add('pedidos', 'caso', 'Caso', 'relation', { target_list_id: L.casos });
        await add('pedidos', 'margen', 'Margen del caso', 'lookup', { relation_field_id: F['pedidos.caso']!.id, target_field_id: F['casos.secreto']!.id });

        await lists.updatePermissions(tenantId, 'casos', {
            assignment_field_id: F['casos.responsable']!.id,
            permissions: {
                agent: { view: 'assigned', create: true, edit: 'assigned', delete: 'own', fields_hidden: ['secreto'], readonly_field_ids: [F['casos.estado']!.id] },
                viewer: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: [] },
            },
        } as never);
        await lists.updatePermissions(tenantId, 'privada', {
            permissions: { manager: NONE, agent: NONE, viewer: NONE },
            users: { [who.abel!]: { view: 'all', create: false, edit: 'own', delete: 'none', fields_hidden: [] } },
            teams: { [teamId]: FULL },
        } as never);
        // Una lista que viene de una tienda: lo nuevo nace allá.
        await inTenant((tx) => tx.update(listsTable).set({ settings: sql`coalesce(${listsTable.settings}, '{}'::jsonb) || ${JSON.stringify({ store_sync: { connection_id: 1, role: 'products' } })}::jsonb` }).where(eq(listsTable.id, L.tienda!)));
    }, 180_000);

    afterAll(async () => {
        await pg?.stop();
    });

    const row = async (person: string, slug: string): Promise<AccessReviewList> => (await review.subject(tenantId, 'person', String(who[person]), [])).lists.find((l) => l.list_id === L[slug])!;

    // ───────────────── Personas: la matriz dice la verdad ─────────────────

    it.each(STAFF)('%s: lo que dice la matriz es lo que el servidor le deja hacer en cada lista', async (person) => {
        const detail = await review.subject(tenantId, 'person', String(who[person]), []);
        expect(detail.lists).toHaveLength(LISTS.length);
        for (const slug of LISTS) {
            const said = detail.lists.find((l) => l.list_id === L[slug])!;
            const real = await reality(who[person]!, slug);
            const context = `${person} en ${slug} (${JSON.stringify(said.source)})`;
            expect({ view: said.view, create: said.create, delete: said.delete }, context).toEqual({ view: real.view, create: real.create, delete: real.delete });
            // Editar exige además ver: «edita todo» sobre lo que alcanza a ver.
            expect(said.edit, context).toBe(real.edit);
            if (said.view === 'none') continue;
            const visible = Object.values(F).filter((f) => f.list_id === L[slug] && f.type === 'text');
            const hidden = new Set(said.hidden_fields.map((f) => f.id));
            for (const f of visible.filter((x) => slug === 'casos' || x.slug === 'titulo')) expect(real.keys.has(`f${f.id}`), `${context}: ${f.label}`).toBe(!hidden.has(f.id));
            if (said.edit !== 'none') expect(said.readonly_fields.map((f) => f.id), context).toEqual(real.readonly);
        }
    });

    it('dice por qué: rol, equipo, excepción, rol propio, lista de una tienda', async () => {
        expect((await row('ana', 'privada')).source).toEqual({ kind: 'admin' });
        expect((await row('gema', 'clientes')).source).toEqual({ kind: 'role', name: 'Manager', configured: false });
        expect((await row('gema', 'privada')).source).toEqual({ kind: 'role', name: 'Manager', configured: true });
        expect((await row('abel', 'privada')).source).toEqual({ kind: 'person' });
        expect((await row('toni', 'privada')).source).toEqual({ kind: 'teams', teams: [{ id: teamId, name: 'Ventas' }] });
        // El equipo le da «borrar», pero su rol de Lector no trae esa función.
        const toni = await row('toni', 'privada');
        expect(toni).toMatchObject({ view: 'all', create: false, edit: 'none', delete: 'none', limited_by_role: true });
        expect((await row('pau', 'clientes')).source).toMatchObject({ kind: 'role', name: 'Revisor (base Agente)' });
        expect(await row('gema', 'tienda')).toMatchObject({ mirror_of: 'WooCommerce', create: false, delete: 'none' });
    });

    it('un campo que muestra el valor oculto de otra lista también cuenta como oculto', async () => {
        expect((await row('abel', 'casos')).hidden_fields.map((f) => f.label)).toEqual(['Margen']);
        expect((await row('abel', 'pedidos')).hidden_fields.map((f) => f.label)).toEqual(['Margen del caso']);
        expect((await row('gema', 'pedidos')).hidden_fields).toEqual([]);
        const seen = await recs.list(tenantId, await actorOf(who.abel!), 'pedidos', { limit: 200 } as never);
        expect(seen.data.length).toBeGreaterThan(0);
        expect(seen.data.some((r) => `f${F['pedidos.margen']!.id}` in r.data)).toBe(false);
        // Quien sí ve el margen en «Casos» sí tiene la columna.
        expect((await recs.list(tenantId, await actorOf(who.gema!), 'pedidos', { limit: 200 } as never)).data.some((r) => `f${F['pedidos.margen']!.id}` in r.data)).toBe(true);
    });

    it('por rol y por equipo: lo mismo que ve quien sólo tiene ese rol', async () => {
        const agent = await review.subject(tenantId, 'role', 'agent', []);
        const casos = agent.lists.find((l) => l.list_id === L.casos)!;
        expect(casos).toMatchObject({ view: 'assigned', create: true, edit: 'assigned', delete: 'own' });
        expect(agent.person).toBeNull();
        const team = await review.subject(tenantId, 'team', String(teamId), []);
        expect(team.capabilities).toBeNull();
        expect(team.lists.find((l) => l.list_id === L.privada)).toMatchObject({ view: 'all', edit: 'all', delete: 'all' });
        expect(team.lists.find((l) => l.list_id === L.clientes)!.source).toEqual({ kind: 'each_role' });
        await expect(review.subject(tenantId, 'role', 'client', [])).rejects.toBeInstanceOf(NotFoundException);
        await expect(review.subject(tenantId, 'team', '999999', [])).rejects.toBeInstanceOf(NotFoundException);
    });

    it('cuántos registros alcanza: los mismos que le trae el listado', async () => {
        for (const person of [...STAFF]) {
            const reach = await review.reach(tenantId, who[person]!);
            const actor = await actorOf(who[person]!);
            for (const slug of LISTS) {
                const seen = canAny(actor, needs('list')) && (await works(() => recs.list(tenantId, actor, slug, { limit: 200 } as never))) ? (await recs.list(tenantId, actor, slug, { limit: 200 } as never)).data.length : 0;
                expect(reach.lists.find((l) => l.list_id === L[slug])?.reach ?? 0, `${person} en ${slug}`).toBe(seen);
            }
        }
    });

    it('«Ver como…» trae la lista con el acceso de esa persona, sin entrar como ella ni dejar rastro suyo', async () => {
        const mine = await seed('casos', who.abel!, { [`f${F['casos.secreto']!.id}`]: 'SECRETO-1' });
        const before = await inTenant((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(auditLog));
        const seen = await review.preview(tenantId, who.abel!, L.casos!, { page: 1 });
        const real = (await recs.list(tenantId, await actorOf(who.abel!), 'casos', { limit: 200 } as never)).data.map((r) => r.id);
        expect(seen.total).toBe(real.length);
        expect(new Set(real)).toEqual(new Set([...seen.rows.map((r) => r.id), ...real.slice(seen.rows.length)]));
        expect(JSON.stringify(seen)).not.toMatch(/SECRETO/);
        expect(seen.hidden_fields).toEqual(['Margen']);
        expect(seen.columns.map((c) => c.label)).not.toContain('Margen');
        expect(seen.rows.find((r) => r.id === mine)).toMatchObject({ can_edit: true, can_delete: true });
        // Lo asignado lo edita pero no lo borra (borra sólo lo suyo).
        const assigned = await seed('casos', who.ana!, { [`f${F['casos.responsable']!.id}`]: who.abel! });
        expect((await review.preview(tenantId, who.abel!, L.casos!, { page: 1 })).rows.find((r) => r.id === assigned)).toMatchObject({ can_edit: true, can_delete: false });
        // Buscar por lo oculto no confirma nada.
        expect((await review.preview(tenantId, who.abel!, L.casos!, { page: 1, q: 'SECRETO-1' })).total).toBe(0);
        // Sin acceso a la lista: cero filas, no un error raro.
        expect((await review.preview(tenantId, who.gema!, L.privada!, { page: 1 })).total).toBe(0);
        const after = await inTenant((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(auditLog));
        expect(after).toEqual(before);
    });

    it('cambiar el acceso de una persona: vale en el acto, conserva lo oculto y queda en la bitácora', async () => {
        await review.setPersonAccess(tenantId, who.ana!, who.abel!, { list_ids: [L.casos!, L.clientes!], access: 'read' });
        const casos = await row('abel', 'casos');
        expect(casos).toMatchObject({ view: 'all', create: false, edit: 'none', delete: 'none', source: { kind: 'person' } });
        expect(casos.hidden_fields.map((f) => f.label)).toEqual(['Margen']);
        expect((await reality(who.abel!, 'casos')).edit).toBe('none');
        // Los permisos por rol y los de otras personas siguen como estaban.
        expect((await usersOf('privada'))[String(who.abel!)]).toBeDefined();
        expect((await lists.getPermissions(tenantId, 'casos')).permissions.agent).toMatchObject({ view: 'assigned' });
        const log = await inTenant((tx) => tx.select().from(auditLog).where(and(eq(auditLog.tenantId, tenantId), eq(auditLog.action, 'access.person_change'))));
        expect(log.map((l) => l.targetLabel).sort()).toEqual(['Casos', 'Clientes']);
        expect(log[0]!.meta).toMatchObject({ person: 'Abel', access_label: 'Solo mirar' });

        await review.setPersonAccess(tenantId, who.ana!, who.abel!, { list_ids: [L.casos!, L.clientes!], access: 'inherit' });
        expect((await row('abel', 'casos')).source).toMatchObject({ kind: 'role' });
        expect((await review.setPersonAccess(tenantId, who.ana!, who.abel!, { list_ids: [L.casos!], access: 'inherit' })).changed).toBe(0);
        // A quien administra y a un invitado no se les toca desde aquí.
        await expect(review.setPersonAccess(tenantId, who.ana!, who.ana!, { list_ids: [L.casos!], access: 'none' })).rejects.toMatchObject({ response: { code: 'access_not_editable' } });
        await expect(review.setPersonAccess(tenantId, who.ana!, who.gus!, { list_ids: [L.casos!], access: 'none' })).rejects.toMatchObject({ response: { code: 'access_not_editable' } });
    });

    // ───────────────── Invitados ─────────────────

    describe('invitados', () => {
        let shared: number[];
        const share = async (guest: string, recordId: number, slug: string, level: string, by: string) =>
            (await inTenant((tx) => tx.insert(recordShares).values({ tenantId, listId: L[slug]!, recordId, userId: who[guest]!, level, createdBy: who[by]! } as never).returning({ id: recordShares.id })))[0]!.id;
        const giveList = (guest: string, slug: string, level: 'view' | 'edit') =>
            inTenant((tx) =>
                tx.execute(sql`UPDATE lists SET settings = jsonb_set(settings, ARRAY['permissions','users',${String(who[guest]!)}], ${JSON.stringify({ view: 'all', create: level === 'edit', edit: level === 'edit' ? 'all' : 'none', delete: 'none', fields_hidden: ['correo'], guest_level: level })}::jsonb) WHERE id = ${L[slug]!}`),
            );
        const guest = async (name: string) => (await guests.page(tenantId, { page: 1, filter: 'all' })).items.find((g) => g.user_id === who[name]!);

        beforeAll(async () => {
            await lists.updatePermissions(tenantId, 'clientes', { users: {}, teams: {} } as never);
            await giveList('gus', 'clientes', 'edit');
            const ids = [await seed('casos', who.ana!), await seed('casos', who.ana!), await seed('casos', who.beto!)];
            shared = [await share('gus', ids[0]!, 'casos', 'edit', 'gema'), await share('gus', ids[1]!, 'casos', 'comment', 'beto'), await share('nora', ids[2]!, 'casos', 'view', 'beto')];
        });

        it('muestra lo que tiene cada quien, quién se lo dio y si hoy abre', async () => {
            const gus = (await guest('gus'))!;
            expect(gus.lists).toMatchObject([{ list_id: L.clientes, level: 'edit' }]);
            expect(gus.records.map((r) => [r.level, r.effective, r.issue, r.shared_by])).toEqual([
                ['comment', 'comment', null, 'Beto'],
                ['edit', 'edit', null, 'Gema'],
            ]);
            // Beto se va: lo que compartió deja de abrir (y así lo decide el guard).
            await members.remove(tenantId, who.ana!, who.beto!);
            const after = (await guest('gus'))!;
            expect(after.records.find((r) => r.shared_by === 'Beto')).toMatchObject({ effective: null, issue: 'sharer_gone' });
            expect(after.records_dead).toBe(1);
            const real = sharesInList(await actorOf(who.gus!), L.casos!).shares!;
            expect(real.size).toBe(1);
            // Gema ya no puede editar: «puede editar» vale «puede comentar».
            await lists.updatePermissions(tenantId, 'casos', { users: { [who.gema!]: { view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: [] } } } as never);
            expect((await guest('gus'))!.records.find((r) => r.shared_by === 'Gema')).toMatchObject({ level: 'edit', effective: 'comment', issue: 'sharer_cannot_edit' });
            await lists.updatePermissions(tenantId, 'casos', { users: {} } as never);
            // Los filtros cuentan bien.
            expect((await guests.page(tenantId, { page: 1, filter: 'dead' })).counts).toEqual({ all: 2, whole_list: 1, dead: 2, idle: 0 });
            expect((await guests.page(tenantId, { page: 1, filter: 'all', q: 'nóra' })).items.map((g) => g.name)).toEqual(['Nora']);
            expect((await guests.page(tenantId, { page: 1, filter: 'all', list_id: L.clientes! })).items.map((g) => g.name)).toEqual(['Gus']);
        });

        it('la matriz de un invitado es lo que el guard le deja ver', async () => {
            const detail = await review.subject(tenantId, 'person', String(who.gus!), []);
            expect(detail.editable).toBe(false);
            expect(detail.lists.map((l) => [l.slug, l.view, l.edit, l.delete, l.shared_records])).toEqual([
                ['clientes', 'all', 'all', 'none', 0],
                ['casos', 'none', 'none', 'none', 1],
            ]);
            const actor = await actorOf(who.gus!);
            for (const slug of ['clientes', 'casos']) {
                const seen = (await recs.list(tenantId, actor, slug, { limit: 200 } as never)).data;
                expect((await review.reach(tenantId, who.gus!)).lists.find((l) => l.list_id === L[slug])?.reach, slug).toBe(seen.length);
                expect((await review.preview(tenantId, who.gus!, L[slug]!, { page: 1 })).total, slug).toBe(seen.length);
            }
            await expect(recs.list(tenantId, actor, 'pedidos', { limit: 10 } as never).then((p) => p.data.length)).resolves.toBe(0);
        });

        it('los avisos son los que importan, con nombre', async () => {
            const { notices, counts } = await report.summary(tenantId, []);
            expect(notices).toContainEqual({ kind: 'shares_dead', who: 'Beto', reason: 'gone', records: 2 });
            expect(notices).toContainEqual({ kind: 'guest_whole_list', list_id: L.clientes, list_name: 'Clientes', people: 1, editors: 1 });
            expect(counts).toMatchObject({ people: 6, admins: 1, guests: 2 });
        });

        it('bajar el nivel no revive lo que ya no abría ni muestra lo oculto; volver a abrirlo es otra acción', async () => {
            const out = await guests.cut(tenantId, who.ana!, { action: 'lower', level: 'view', items: [{ kind: 'guest', user_id: who.gus! }] });
            expect(out).toMatchObject({ changed: 3, skipped: 0, guests_removed: [] });
            const gus = (await guest('gus'))!;
            expect(gus.lists[0]!.level).toBe('view');
            expect(gus.records.map((r) => r.level)).toEqual(['view', 'view']);
            expect(gus.records.find((r) => r.shared_by === 'Beto')!.effective).toBeNull();
            expect((await usersOf('clientes'))[String(who.gus!)]!.fields_hidden).toEqual(['correo']);
            // «Bajar» a un nivel más alto no hace nada.
            expect(await guests.cut(tenantId, who.ana!, { action: 'lower', level: 'comment', items: [{ kind: 'list', user_id: who.gus!, list_id: L.clientes! }] })).toMatchObject({ changed: 0, skipped: 1 });

            expect(await guests.cut(tenantId, who.ana!, { action: 'renew', items: [{ kind: 'record', share_id: shared[1]! }] })).toMatchObject({ changed: 1 });
            expect((await guest('gus'))!.records.find((r) => r.share_id === shared[1])).toMatchObject({ effective: 'view', issue: null, shared_by: 'Ana' });
            expect(sharesInList(await actorOf(who.gus!), L.casos!).shares!.size).toBe(2);
        });

        it('quitar varios de una vez: quien se queda sin nada sale de la empresa y todo queda en la bitácora', async () => {
            const out = await guests.cut(tenantId, who.ana!, {
                action: 'remove',
                items: [{ kind: 'list', user_id: who.gus!, list_id: L.clientes! }, { kind: 'record', share_id: shared[0]! }, { kind: 'record', share_id: shared[2]! }, { kind: 'record', share_id: 987654 }],
            });
            expect(out).toEqual({ changed: 3, skipped: 1, guests_removed: ['Nora'] });
            const left = (await guest('gus'))!;
            expect(left.lists).toEqual([]);
            expect(left.records.map((r) => r.share_id)).toEqual([shared[1]]);
            await expect(actorOf(who.nora!)).rejects.toBeTruthy();
            const log = await inTenant((tx) => tx.select({ action: auditLog.action }).from(auditLog).where(and(eq(auditLog.tenantId, tenantId), inArray(auditLog.action, ['guest.unshare', 'guest.remove', 'guest.level_change', 'guest.share_record']))));
            const n = (a: string) => log.filter((l) => l.action === a).length;
            expect([n('guest.unshare'), n('guest.remove'), n('guest.level_change'), n('guest.share_record')]).toEqual([3, 1, 3, 1]);
        });
    });

    it('sacar a alguien del equipo se lleva sus excepciones por lista: no las recupera si vuelve', async () => {
        await review.setPersonAccess(tenantId, who.ana!, who.vera!, { list_ids: [L.privada!], access: 'full' });
        await members.remove(tenantId, who.ana!, who.vera!);
        expect((await usersOf('privada'))[String(who.vera!)]).toBeUndefined();
        await inTenant((tx) => tx.insert(memberships).values({ tenantId, userId: who.vera!, role: 'viewer', joinedAt: new Date() }));
        expect((await row('vera', 'privada')).view).toBe('none');
    });

    // ───────────────── Hacia afuera ─────────────────

    it('hacia afuera: lo que está abierto, con sus campos y sin un solo secreto', async () => {
        await inTenant(async (tx) => {
            await tx.execute(sql`UPDATE lists SET settings = settings || ${JSON.stringify({ public: { enabled: true, token: 'PUBLICO-TOKEN-abcd', visible_field_ids: [F['clientes.titulo']!.id, F['clientes.correo']!.id] } })}::jsonb WHERE id = ${L.clientes!}`);
            await tx.insert(publicLists).values({ token: 'PUBLICO-TOKEN-abcd', tenantId, listId: L.clientes! });
            await tx.insert(forms).values([
                { tenantId, listId: L.casos!, name: 'Contacto', token: 'FORM-TOKEN-wxyz', enabled: true, config: { items: [{ id: 'pregunta1', type: 'field', field_id: F['casos.titulo']!.id }] } },
                { tenantId, listId: L.casos!, name: 'Borrador', token: 'FORM-TOKEN-off', enabled: false, config: {} },
            ]);
            await tx.insert(webhookSubscriptions).values({ tenantId, name: 'ERP', url: 'https://erp.acme.test/hook/RUTA-SECRETA?k=1', events: ['record.created'], secretEnc: 'CIFRADO', secretHint: '9f3a', createdBy: who.gema! });
        });
        const old = new Date(Date.now() - 200 * 86_400_000);
        await pg.db.insert(personalAccessTokens).values([
            { tenantId, userId: who.gema!, name: 'Robot viejo', prefix: 'ibt_PREFIJ', tokenHash: 'HASH-1', use: 'api', scope: 'write', createdAt: old, lastUsedAt: old },
            { tenantId, userId: who.beto!, name: 'De quien se fue', prefix: 'ibt_PREFI2', tokenHash: 'HASH-2', use: 'api', scope: 'read' },
            { tenantId: otherTenant, userId: who.zoe!, name: 'Ajeno', prefix: 'ibt_PREFI3', tokenHash: 'HASH-3', use: 'api', scope: 'read' },
        ]);
        const found = await outside.outside(tenantId, []);
        const of = (kind: string) => found.groups.find((g) => g.kind === kind)?.items ?? [];
        expect(of('public_list')).toMatchObject([{ name: 'Clientes', fields: ['Título', 'Correo'], state: 'open', hint: 'abcd', warning: 'Le muestra a cualquiera: Correo' }]);
        expect(of('form')).toMatchObject([{ name: 'Contacto', fields: ['Título'], hint: 'wxyz' }]);
        expect(of('webhook')[0]!.detail).toContain('erp.acme.test');
        expect(of('token').map((t) => [t.name, t.state, t.warning !== null])).toEqual([
            ['De quien se fue', 'off', false],
            ['Robot viejo', 'open', true],
        ]);
        expect(JSON.stringify(found)).not.toMatch(/PUBLICO-TOKEN|FORM-TOKEN|RUTA-SECRETA|CIFRADO|HASH-|PREFIJ|Ajeno/);
        // Un plan sin enlaces públicos: ya no abre, y se dice.
        expect((await outside.outside(tenantId, ['public_sharing'])).groups.find((g) => g.kind === 'public_list')!.items[0]!.state).toBe('off');
        const { notices } = await report.summary(tenantId, []);
        expect(notices).toContainEqual({ kind: 'tokens_idle', tokens: 1 });
        expect(notices).toContainEqual({ kind: 'public_contact', list_id: L.clientes, list_name: 'Clientes', list_slug: 'clientes', fields: ['Correo'] });

        // Anular el token de otra persona de la empresa; el de otra empresa, no.
        const [mine, alien] = await Promise.all(['HASH-1', 'HASH-3'].map(async (h) => (await pg.db.select({ id: personalAccessTokens.id }).from(personalAccessTokens).where(eq(personalAccessTokens.tokenHash, h)))[0]!.id));
        await outside.revokeToken(tenantId, who.ana!, mine!);
        await expect(outside.revokeToken(tenantId, who.ana!, alien!)).rejects.toBeInstanceOf(NotFoundException);
        expect((await pg.db.select({ at: personalAccessTokens.revokedAt }).from(personalAccessTokens).where(eq(personalAccessTokens.id, mine!)))[0]!.at).not.toBeNull();
        expect((await pg.db.select({ at: personalAccessTokens.revokedAt }).from(personalAccessTokens).where(eq(personalAccessTokens.id, alien!)))[0]!.at).toBeNull();
    });

    // ───────────────── Descarga ─────────────────

    it('la descarga trae a cada persona con cada lista, neutraliza fórmulas y queda en la bitácora', async () => {
        await pg.db.update(users).set({ name: '=cmd|calc' }).where(eq(users.id, who.gema!));
        const csv = (await report.export(tenantId, who.ana!, [], { format: 'csv', section: 'people' })).bytes.toString('utf8');
        const rows = csv.trim().split('\r\n');
        expect(rows).toHaveLength(1 + 6 * LISTS.length);
        expect(csv).toContain("'=cmd|calc");
        expect(csv).toMatch(/Abel,abel@acme\.test,Agente,,Casos,Lo asignado,Sí,Lo asignado,Lo suyo,"?Por su rol Agente, ajustado en esta lista"?,Margen,Estado/);
        const xlsx = await report.export(tenantId, who.ana!, [], { format: 'xlsx', section: 'people' });
        expect(xlsx.filename).toMatch(/^revision-de-accesos-\d{4}-\d{2}-\d{2}\.xlsx$/);
        expect(xlsx.bytes.subarray(0, 2).toString()).toBe('PK');
        for (const section of ['guests', 'outside'] as const) {
            const text = (await report.export(tenantId, who.ana!, [], { format: 'csv', section })).bytes.toString('utf8');
            expect(text).not.toMatch(/PUBLICO-TOKEN|RUTA-SECRETA|HASH-/);
        }
        const log = await inTenant((tx) => tx.select().from(auditLog).where(eq(auditLog.action, 'access.export')));
        expect(log).toHaveLength(4);
    });

    // ───────────────── Quién puede y aislamiento ─────────────────

    it('ningún endpoint responde a quien no administra (ni a un token de la API)', async () => {
        const methods = Object.getOwnPropertyNames(AccessReviewController.prototype).filter((m) => m !== 'constructor') as Array<keyof AccessReviewController>;
        expect(methods.length).toBeGreaterThanOrEqual(12);
        const call = async (req: unknown, m: keyof AccessReviewController): Promise<unknown> => (controller[m] as (...a: unknown[]) => unknown).call(controller, req, ...(m === 'export' ? [{}, { format: 'csv', section: 'people' }] : ['person', String(who.abel!), {}]));
        for (const role of ['manager', 'agent', 'viewer', 'guest', 'client']) {
            for (const m of methods) await expect(call({ authUserId: who.gema!, tenant: { tenantId, role, disabledModules: [] } }, m), `${role} → ${m}`).rejects.toMatchObject({ response: { code: 'admin_only' } });
        }
        for (const m of methods) await expect(call({ authUserId: who.ana!, apiToken: { id: 1 }, tenant: { tenantId, role: 'admin', disabledModules: [] } }, m), m).rejects.toMatchObject({ response: { code: 'session_only' } });
    });

    it('otra empresa no ve ni toca nada de esta', async () => {
        expect((await review.people(otherTenant, { page: 1 }, [])).items.map((p) => p.name)).toEqual(['Zoe']);
        await expect(review.subject(otherTenant, 'person', String(who.abel!), [])).rejects.toBeInstanceOf(NotFoundException);
        await expect(review.reach(otherTenant, who.abel!)).rejects.toBeInstanceOf(NotFoundException);
        await expect(review.preview(otherTenant, who.zoe!, L.clientes!, { page: 1 })).rejects.toBeTruthy();
        await expect(review.subject(tenantId, 'person', String(who.zoe!), [])).rejects.toBeInstanceOf(NotFoundException);
        expect((await review.setPersonAccess(tenantId, who.ana!, who.abel!, { list_ids: [999_999], access: 'none' })).changed).toBe(0);
        expect((await guests.page(otherTenant, { page: 1, filter: 'all' })).total).toBe(0);
        const [share] = await inTenant((tx) => tx.select().from(recordShares).where(eq(recordShares.tenantId, tenantId)).limit(1));
        expect(await guests.cut(otherTenant, who.zoe!, { action: 'remove', items: [{ kind: 'record', share_id: share!.id }, { kind: 'guest', user_id: who.gus! }] })).toMatchObject({ changed: 0, guests_removed: [] });
        expect(await inTenant((tx) => tx.select().from(recordShares).where(eq(recordShares.id, share!.id)))).toHaveLength(1);
        expect((await outside.outside(otherTenant, [])).groups.flatMap((g) => g.items.map((i) => i.name))).toEqual(['Ajeno']);
    });

    it('la última entrada se anota al usar la empresa (no con un token de la API ni entrando como otra persona)', async () => {
        const seen = async () => (await inTenant((tx) => tx.select({ at: memberships.lastSeenAt }).from(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, who.abel!)))))[0]!.at;
        const clear = (at: Date | null) => inTenant((tx) => tx.update(memberships).set({ lastSeenAt: at }).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, who.abel!))));
        await clear(null);
        await actorOf(who.abel!, { impersonatedBy: who.ana! });
        await new Promise((r) => setTimeout(r, 150));
        expect(await seen()).toBeNull();
        await actorOf(who.abel!);
        await expect.poll(seen).not.toBeNull();
        // Dentro de la misma hora no se vuelve a escribir.
        const at = await seen();
        await actorOf(who.abel!);
        await new Promise((r) => setTimeout(r, 150));
        expect(await seen()).toEqual(at);
        // Más de 90 días sin entrar: se señala.
        await clear(new Date(Date.now() - 120 * 86_400_000));
        expect((await review.people(tenantId, { page: 1, q: 'abel' }, [])).items[0]!.idle).toBe(true);
        expect((await review.people(tenantId, { page: 1, idle: '1' }, [])).items.map((p) => p.name)).toEqual(['Abel']);
    });
});
