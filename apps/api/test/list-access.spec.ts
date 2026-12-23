import { CAPABILITIES } from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { Reflector } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { CapabilitiesGuard } from '../src/authz/capabilities.guard';
import { missingCapabilityMessage } from '../src/authz/capability-phrases';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { records, tenants } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { myListAccess, type AclSubject } from '../src/lists/list-acl';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

/**
 * v0.1.525 — La pantalla ofrecía lo que el servidor rechaza, y el rechazo
 * hablaba en clave: `my_access` dice qué se puede en cada lista, y quien ve un
 * registro que no puede borrar se entera de eso (no de que «no existe»).
 */
describe('Lo que cada quien puede en una lista (Postgres real)', () => {
    let pg: TestPg;
    let lists: ListsService;
    let recs: RecordsService;
    let tenantId: number;
    let listId: number;
    let nombre: string;
    const admin: AclSubject = { userId: 1, role: 'admin' };
    const agent: AclSubject = { userId: 7, role: 'agent', teamIds: [3] };

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        lists = new ListsService(tenantDb, new ListsRepository(), rt);
        const fields = new FieldsService(tenantDb, new FieldsRepository(), lists, rt);
        recs = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            lists,
            fields,
            rt,
            new ActivityService(tenantDb, new ActivityRepository(), lists),
            new AutomationDispatcher(),
            new RelationsRepository(),
        );
        const [t] = await pg.db.insert(tenants).values({ slug: 'accesos', name: 'Accesos' }).returning();
        tenantId = t!.id;
        const list = await lists.create(tenantId, { name: 'Casos' });
        listId = list.id;
        nombre = `f${(await fields.create(tenantId, 'casos', { label: 'Nombre', type: 'text', slug: 'nombre' })).id}`;
    }, 120_000);

    afterAll(async () => {
        await pg?.stop();
    });

    it('a quien VE un registro pero no lo puede cambiar ni borrar se le dice eso, no que no existe', async () => {
        await lists.updatePermissions(tenantId, 'casos', {
            permissions: { agent: { view: 'all', create: true, edit: 'own', delete: 'own', fields_hidden: [] } },
        });
        const ajeno = await recs.create(tenantId, admin, 'casos', { data: { [nombre]: 'De otra persona' } });
        const propio = await recs.create(tenantId, agent, 'casos', { data: { [nombre]: 'Mío' } });

        await expect(recs.remove(tenantId, agent, 'casos', ajeno.id)).rejects.toMatchObject({
            status: 403,
            response: { code: 'record_delete_forbidden', message: expect.stringMatching(/no te deja eliminarlo/) },
        });
        await expect(recs.update(tenantId, agent, 'casos', ajeno.id, { data: { [nombre]: 'x' } })).rejects.toMatchObject({
            status: 403,
            response: { code: 'record_edit_forbidden' },
        });
        const [row] = await withTenant(pg.db, tenantId, (tx) => tx.select().from(records).where(eq(records.id, ajeno.id)));
        expect(row!.deletedAt).toBeNull();
        expect(row!.data[nombre]).toBe('De otra persona');
        await recs.remove(tenantId, agent, 'casos', propio.id);
    });

    it('a quien NO lo ve, el registro le sigue sin existir', async () => {
        await lists.updatePermissions(tenantId, 'casos', {
            permissions: { agent: { view: 'own', create: true, edit: 'own', delete: 'own', fields_hidden: [] } },
        });
        const ajeno = await recs.create(tenantId, admin, 'casos', { data: { [nombre]: 'Reservado' } });
        await expect(recs.remove(tenantId, agent, 'casos', ajeno.id)).rejects.toMatchObject({ status: 404 });
        await expect(recs.update(tenantId, agent, 'casos', ajeno.id, { data: {} })).rejects.toMatchObject({ status: 404 });
    });

    it('my_access: el permiso de la lista recortado por las capacidades del rol', async () => {
        const settings = {
            permissions: {
                permissions: { agent: { view: 'all', create: true, edit: 'assigned', delete: 'own', fields_hidden: [] } },
                assignment_field_id: 11,
                assignment_team_field_id: 12,
            },
        };
        expect(myListAccess(settings, agent)).toEqual({
            readonly_field_ids: [],
            hidden_field_slugs: [],
            view: 'all',
            create: true,
            edit: 'assigned',
            delete: 'own',
            assignment: { user_field_id: 11, team_field_id: 12, team_ids: [3] },
        });
        // Un rol propio sin «eliminar» ni «crear»: la lista no se lo devuelve.
        const custom: AclSubject = { ...agent, capabilities: ['access_admin', 'view_own_records', 'edit_own_records'] };
        expect(myListAccess(settings, custom)).toMatchObject({ create: false, delete: 'none', edit: 'assigned' });
        // El lector por defecto y quien no tiene acceso a la lista.
        expect(myListAccess({}, { userId: 9, role: 'viewer' })).toMatchObject({ view: 'all', create: false, edit: 'none', delete: 'none' });
        const cerrada = { permissions: { permissions: { agent: { view: 'none', create: false, edit: 'none', delete: 'none', fields_hidden: [] } } } };
        expect(myListAccess(cerrada, agent)).toMatchObject({ view: 'none', create: false });
        // Un invitado no lo recibe: lo suyo depende de cada registro compartido.
        expect(myListAccess(settings, { userId: 20, role: 'guest' })).not.toHaveProperty('edit');
        expect(listId).toBeGreaterThan(0);
    });

    it('un campo obligatorio que la persona no ve no se le exige; a quien lo ve, sí', async () => {
        const fields = recs['fields'] as FieldsService;
        const f = await fields.create(tenantId, 'casos', { label: 'Costo interno', type: 'text', slug: 'costo', is_required: true });
        await lists.updatePermissions(tenantId, 'casos', {
            permissions: { agent: { view: 'all', create: true, edit: 'all', delete: 'own', fields_hidden: ['costo'] } },
        });
        const creado = await recs.create(tenantId, agent, 'casos', { data: { [nombre]: 'Sin verlo' } });
        expect(creado.data).not.toHaveProperty(`f${f.id}`);
        await expect(recs.create(tenantId, admin, 'casos', { data: { [nombre]: 'Lo ve' } })).rejects.toMatchObject({ status: 400 });
        await expect(recs.create(tenantId, agent, 'casos', { data: { [nombre]: 'x', [`f${f.id}`]: '1' } })).rejects.toMatchObject({ status: 403 });
        await fields.remove(tenantId, 'casos', String(f.id));
    });

    it('sin la capacidad, el aviso dice lo que no se puede hacer, en palabras', () => {
        const guard = new CapabilitiesGuard({ getAllAndOverride: () => ['manage_views'] } as unknown as Reflector);
        const ctx = {
            getHandler: () => undefined,
            getClass: () => undefined,
            switchToHttp: () => ({ getRequest: () => ({ tenant: { role: 'agent' } }) }),
        } as never;
        expect(() => guard.canActivate(ctx)).toThrow('Tu rol no te deja crear ni cambiar vistas. Si lo necesitas, pídelo a quien administra la empresa.');
        expect(missingCapabilityMessage(['edit_records', 'edit_own_records'])).toMatch(/^Tu rol no te deja editar registros\. /);
        // Ninguna frase deja ver un nombre interno (`algo_asi`).
        for (const c of CAPABILITIES) expect(missingCapabilityMessage([c])).not.toMatch(/undefined|_/);
    });
});
