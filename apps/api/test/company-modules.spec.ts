import { ForbiddenException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../src/audit/audit.service';
import { CompanyModulesController } from '../src/company-modules/company-modules.controller';
import { CompanyModulesService } from '../src/company-modules/company-modules.service';
import { aiAgents, auditLog, automations, dashboards, forms, lists, shops, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

/** v0.1.529 (ADR-S134) — qué módulos usa la empresa, y qué hay en uso. */
describe('módulos de la empresa (Postgres real, RLS)', () => {
    let pg: TestPg;
    let ctrl: CompanyModulesController;
    let tenantA: number;
    let tenantB: number;
    let ana: number;

    const req = (tenantId: number, role = 'admin'): FastifyRequest => ({ tenant: { tenantId, role }, authUserId: ana }) as unknown as FastifyRequest;

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        ctrl = new CompanyModulesController(new CompanyModulesService(tenantDb, new AuditService(tenantDb)));
        const [a] = await pg.db
            .insert(tenants)
            .values({ slug: 'mod-a', name: 'A', plan: 'trial', status: 'trialing', settings: { timezone: 'America/Bogota' } })
            .returning();
        const [b] = await pg.db.insert(tenants).values({ slug: 'mod-b', name: 'B', plan: 'trial', status: 'trialing' }).returning();
        tenantA = a!.id;
        tenantB = b!.id;
        const [u] = await pg.db.insert(users).values({ email: 'ana-mod@acme.test', passwordHash: 'x', name: 'Ana' }).returning();
        ana = u!.id;
        await withTenant(pg.db, tenantA, async (tx) => {
            const [viva, borrada] = await tx
                .insert(lists)
                .values([
                    { tenantId: tenantA, slug: 'pedidos', name: 'Pedidos', settings: { portal: { enabled: true } } },
                    { tenantId: tenantA, slug: 'vieja', name: 'Vieja', settings: { portal: { enabled: true } } },
                ])
                .returning();
            await tx.insert(forms).values([
                { tenantId: tenantA, listId: viva!.id, name: 'Uno', token: 'tok-mod-1', enabled: true, config: {} },
                { tenantId: tenantA, listId: viva!.id, name: 'Borrador', token: 'tok-mod-2', enabled: false, config: {} },
                // Publicado, pero de una lista en la papelera: ya no recibe nada.
                { tenantId: tenantA, listId: borrada!.id, name: 'De la vieja', token: 'tok-mod-3', enabled: true, config: {} },
            ]);
            await tx.insert(shops).values({ tenantId: tenantA, listId: viva!.id, name: 'Tienda', token: 'tok-mod-shop', enabled: true, config: {}, settings: {} });
            await tx.insert(automations).values([
                { tenantId: tenantA, listId: viva!.id, name: 'Activa', triggerType: 'record_created', isActive: true },
                { tenantId: tenantA, listId: viva!.id, name: 'Pausada', triggerType: 'record_created', isActive: false },
            ]);
            await tx.insert(dashboards).values({ tenantId: tenantA, name: 'Ventas', createdBy: ana });
            await tx.insert(aiAgents).values({ tenantId: tenantA, name: 'Ayudante' });
        });
        // A la papelera como lo hace la app (una fila borrada sólo la toca el dueño de la base).
        await pg.db.update(lists).set({ deletedAt: new Date() }).where(and(eq(lists.tenantId, tenantA), eq(lists.slug, 'vieja')));
    });

    afterAll(async () => {
        await pg?.stop();
    });

    it('de fábrica todo está a la vista, y cuenta sólo lo que está en uso', async () => {
        const res = await ctrl.get(req(tenantA));
        expect(res.off).toEqual([]);
        expect(res.usage).toMatchObject({ forms: 1, shop: 1, automations: 1, dashboards: 1, portal: 1, agents: 1, booking: 0, widgets: 0, helpdesk: 0, documents: 0, signatures: 0, approvals: 0 });
        expect(res.usage.ai).toBeUndefined();
    });

    it('apagar guarda sólo lo apagado, no toca el resto de los ajustes y queda en el registro de actividad', async () => {
        const res = await ctrl.update(req(tenantA), { off: ['shop', 'agents', 'shop'] });
        expect(res.off).toEqual(['shop', 'agents']);
        const [row] = await withTenant(pg.db, tenantA, (tx) => tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantA)));
        expect(row!.settings).toMatchObject({ timezone: 'America/Bogota', modules_off: ['shop', 'agents'] });
        const logs = await withTenant(pg.db, tenantA, (tx) =>
            tx.select().from(auditLog).where(and(eq(auditLog.tenantId, tenantA), eq(auditLog.action, 'workspace.modules_change'))),
        );
        expect(logs).toHaveLength(1);
        expect(logs[0]!.meta).toMatchObject({ off: ['shop', 'agents'], on: [] });
        // Lo publicado no se toca: la tienda sigue publicada.
        const [shop] = await withTenant(pg.db, tenantA, (tx) => tx.select({ enabled: shops.enabled }).from(shops));
        expect(shop!.enabled).toBe(true);
    });

    it('otra empresa no ve nada de esto', async () => {
        const res = await ctrl.get(req(tenantB));
        expect(res.off).toEqual([]);
        expect(Object.values(res.usage).every((n) => n === 0)).toBe(true);
    });

    it('sin cambios no llena el registro; volver a encender todo no deja rastro en los ajustes', async () => {
        await ctrl.update(req(tenantA), { off: ['shop', 'agents'] });
        await ctrl.update(req(tenantA), { off: [] });
        const [row] = await withTenant(pg.db, tenantA, (tx) => tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantA)));
        expect(row!.settings).toEqual({ timezone: 'America/Bogota' });
        const logs = await withTenant(pg.db, tenantA, (tx) =>
            tx.select().from(auditLog).where(and(eq(auditLog.tenantId, tenantA), eq(auditLog.action, 'workspace.modules_change'))).orderBy(auditLog.id),
        );
        expect(logs.map((l) => l.meta)).toEqual([expect.objectContaining({ off: ['shop', 'agents'] }), expect.objectContaining({ on: ['shop', 'agents'], off: [] })]);
    });

    it('sólo el administrador', () => {
        expect(() => ctrl.get(req(tenantA, 'manager'))).toThrow(ForbiddenException);
        expect(() => ctrl.update(req(tenantA, 'agent'), { off: ['shop'] })).toThrow(ForbiddenException);
    });
});
