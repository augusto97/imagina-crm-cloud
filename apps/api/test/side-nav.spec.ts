import { ForbiddenException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { EMPTY_SIDE_NAV, type SideNavConfig } from '@imagina-base/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, memberships, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { AuditService } from '../src/audit/audit.service';
import { MeController } from '../src/me/me.controller';
import { MeRepository } from '../src/me/me.repository';
import { MeService } from '../src/me/me.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

/**
 * v0.1.528 — el menú lateral del computador: el de la empresa (sólo el admin)
 * y el de cada persona.
 */
describe('menú lateral a gusto (Postgres real, RLS)', () => {
    let pg: TestPg;
    let me: MeService;
    let ctrl: MeController;
    let tenantA: number;
    let tenantB: number;
    let ana: number;
    let beto: number;

    const cfg = (c: Partial<SideNavConfig>): SideNavConfig => ({ ...EMPTY_SIDE_NAV, ...c });
    const req = (tenantId: number, userId: number, role: string, impersonatedBy?: number): FastifyRequest =>
        ({ tenant: { tenantId, role }, authUserId: userId, impersonatedBy }) as unknown as FastifyRequest;

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        me = new MeService(pg.db, tenantDb, new MeRepository(), new AuditService(tenantDb));
        ctrl = new MeController(me, {} as never);
        const [a] = await pg.db
            .insert(tenants)
            .values({ slug: 'menu-a', name: 'A', plan: 'trial', status: 'trialing', settings: { timezone: 'America/Bogota' } })
            .returning();
        const [b] = await pg.db.insert(tenants).values({ slug: 'menu-b', name: 'B', plan: 'trial', status: 'trialing' }).returning();
        tenantA = a!.id;
        tenantB = b!.id;
        const [u1] = await pg.db.insert(users).values({ email: 'ana-menu@acme.test', passwordHash: 'x', name: 'Ana' }).returning();
        const [u2] = await pg.db.insert(users).values({ email: 'beto-menu@acme.test', passwordHash: 'x', name: 'Beto' }).returning();
        ana = u1!.id;
        beto = u2!.id;
        await withTenant(pg.db, tenantA, (tx) =>
            tx.insert(memberships).values([
                { userId: ana, tenantId: tenantA, role: 'admin', settings: { favorites: { lists: [7], dashboards: [], views: [] } } },
                { userId: beto, tenantId: tenantA, role: 'agent' },
            ]),
        );
        await withTenant(pg.db, tenantB, (tx) => tx.insert(memberships).values({ userId: ana, tenantId: tenantB, role: 'agent' }));
    });

    afterAll(async () => {
        await pg?.stop();
    });

    it('sin nada elegido, ni propio ni de la empresa', async () => {
        expect(await ctrl.getSideNav(req(tenantA, ana, 'admin'))).toEqual({ own: null, team: null });
    });

    it('el de la persona se guarda por empresa y no pisa lo demás', async () => {
        const state = await ctrl.setSideNav(req(tenantA, ana, 'admin'), cfg({ hidden: ['learn'], start: 'mywork' }));
        expect(state.own).toEqual(cfg({ hidden: ['learn'], start: 'mywork' }));
        const [row] = await withTenant(pg.db, tenantA, (tx) =>
            tx.select({ settings: memberships.settings }).from(memberships).where(and(eq(memberships.tenantId, tenantA), eq(memberships.userId, ana))),
        );
        expect((row!.settings as Record<string, unknown>).favorites).toEqual({ lists: [7], dashboards: [], views: [] });
        expect((await me.getSideNav(tenantB, ana)).own).toBeNull();
        expect((await me.getSideNav(tenantA, beto)).own).toBeNull();
    });

    it('el de la empresa lo arma sólo el admin, queda en la bitácora y lo ven todos', async () => {
        const team = cfg({
            hidden: ['mywork', 'favorites'],
            added: ['link:ab12'],
            links: [{ id: 'ab12', label: 'Correo', url: 'https://mail.ejemplo.test', icon: 'envelope' }],
        });
        await expect(ctrl.setTeamSideNav(req(tenantA, beto, 'agent'), team)).rejects.toBeInstanceOf(ForbiddenException);
        await expect(ctrl.clearTeamSideNav(req(tenantA, beto, 'manager'))).rejects.toBeInstanceOf(ForbiddenException);
        expect((await ctrl.setTeamSideNav(req(tenantA, ana, 'admin'), team)).team).toEqual(team);
        expect(await me.getSideNav(tenantA, beto)).toEqual({ own: null, team });
        expect((await me.getSideNav(tenantB, ana)).team).toBeNull();
        const logs = await withTenant(pg.db, tenantA, (tx) => tx.select().from(auditLog).where(eq(auditLog.action, 'workspace.side_nav_change')));
        expect(logs).toHaveLength(1);
        expect(logs[0]!.userId).toBe(ana);
        expect(logs[0]!.meta).toMatchObject({ hidden: ['mywork', 'favorites'], links: ['Correo'] });
    });

    it('volver al de la empresa borra sólo el propio; uno que no cambia nada cuenta como ninguno', async () => {
        const state = await ctrl.resetSideNav(req(tenantA, ana, 'admin'));
        expect(state.own).toBeNull();
        expect(state.team?.hidden).toEqual(['mywork', 'favorites']);
        expect((await ctrl.setSideNav(req(tenantA, ana, 'admin'), cfg({}))).own).toBeNull();

        expect((await ctrl.clearTeamSideNav(req(tenantA, ana, 'admin'))).team).toBeNull();
        const [t] = await pg.db.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantA));
        expect(t!.settings).toEqual({ timezone: 'America/Bogota' });
    });

    it('viendo la app como otra persona no se le cambia el menú', async () => {
        const state = await ctrl.setSideNav(req(tenantA, beto, 'agent', 999), cfg({ hidden: ['learn'] }));
        expect(state.own).toBeNull();
    });

    it('un valor corrupto guardado cuenta como «nada elegido»', async () => {
        await withTenant(pg.db, tenantA, (tx) =>
            tx
                .update(memberships)
                .set({ settings: { side_nav: { added: ['nada'] } } })
                .where(and(eq(memberships.tenantId, tenantA), eq(memberships.userId, beto))),
        );
        expect((await me.getSideNav(tenantA, beto)).own).toBeNull();
    });
});
