import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BrandingService } from '../src/workspaces/branding.service';
import { updateBrandingSchema } from '@imagina-base/shared';
import { DashboardsService, type DashboardViewer } from '../src/dashboards/dashboards.service';
import { attachments, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

describe('Dashboards: visibilidad + Branding (Postgres real)', () => {
    let pg: TestPg;
    let dashboards: DashboardsService;
    let branding: BrandingService;
    let tenantId: number;
    let creatorId: number;

    const asViewer = (userId: number, role: string): DashboardViewer => ({ userId, role });

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        // El CRUD no toca el motor de agregados — dummy suficiente.
        dashboards = new DashboardsService(tenantDb, null as never, null as never, null as never);
        // Stub de FilesService.signedUrl — el branding ahora sirve el logo
        // por URL firmada (un <img> no puede mandar X-Tenant-Id).
        branding = new BrandingService(tenantDb, {
            signedUrl: (t: number, id: number) => `/api/v1/files/${id}/signed?tenant=${t}&stub=1`,
        } as never);
    });

    afterAll(async () => {
        await pg?.stop();
    });

    let counter = 0;
    beforeEach(async () => {
        counter += 1;
        const [t] = await pg.db
            .insert(tenants)
            .values({ slug: `dash-${counter}`, name: 'ACME', plan: 'trial', status: 'trialing' })
            .returning();
        tenantId = t!.id;
        const [u] = await pg.db
            .insert(users)
            .values({ email: `creator-${counter}@acme.test`, passwordHash: 'x', name: 'Creator' })
            .returning();
        creatorId = u!.id;
    });

    it('visibility: workspace para todos; private sólo creador+admin; roles según lista', async () => {
        const manager = asViewer(creatorId, 'manager');
        await dashboards.create(tenantId, creatorId, { name: 'Público', widgets: [] });
        await dashboards.create(tenantId, creatorId, { name: 'Mío', widgets: [], visibility: 'private' });
        await dashboards.create(tenantId, creatorId, {
            name: 'Sólo viewers',
            widgets: [],
            visibility: 'roles',
            allowed_roles: ['viewer'],
        });

        // El creador (manager) ve los 3.
        expect((await dashboards.list(tenantId, manager)).map((d) => d.name)).toEqual([
            'Público',
            'Mío',
            'Sólo viewers',
        ]);
        // El admin (otro usuario) también ve los 3.
        expect(await dashboards.list(tenantId, asViewer(999_999, 'admin'))).toHaveLength(3);
        // Un agent ajeno: sólo el workspace.
        expect((await dashboards.list(tenantId, asViewer(999_999, 'agent'))).map((d) => d.name)).toEqual([
            'Público',
        ]);
        // Un viewer ajeno: workspace + el de roles.
        expect((await dashboards.list(tenantId, asViewer(999_999, 'viewer'))).map((d) => d.name)).toEqual([
            'Público',
            'Sólo viewers',
        ]);
    });

    it('get de un private ajeno → 404 opaco (también para widgets)', async () => {
        const d = await dashboards.create(tenantId, creatorId, {
            name: 'Secreto',
            widgets: [],
            visibility: 'private',
        });
        await expect(dashboards.get(tenantId, d.id, asViewer(999_999, 'manager'))).rejects.toBeInstanceOf(
            NotFoundException,
        );
        await expect(
            dashboards.widgetsData(tenantId, d.id, asViewer(999_999, 'viewer')),
        ).rejects.toBeInstanceOf(NotFoundException);
        // El creador sí.
        expect((await dashboards.get(tenantId, d.id, asViewer(creatorId, 'manager'))).name).toBe('Secreto');
    });

    it('update/remove: sólo creador o admin (manager ajeno → 403)', async () => {
        const d = await dashboards.create(tenantId, creatorId, { name: 'De equipo', widgets: [] });
        await expect(
            dashboards.update(tenantId, d.id, asViewer(999_999, 'manager'), { name: 'Hackeado' }),
        ).rejects.toBeInstanceOf(ForbiddenException);
        await expect(dashboards.remove(tenantId, d.id, asViewer(999_999, 'manager'))).rejects.toBeInstanceOf(
            ForbiddenException,
        );
        // Admin ajeno sí puede; y el patch de visibilidad persiste.
        const updated = await dashboards.update(tenantId, d.id, asViewer(999_999, 'admin'), {
            visibility: 'roles',
            allowed_roles: ['manager'],
        });
        expect(updated.visibility).toBe('roles');
        expect(updated.allowed_roles).toEqual(['manager']);
    });

    it('dos personas a la vez: el guardado sobre una versión vieja da 409 y no pisa (v0.1.525)', async () => {
        const boss = asViewer(creatorId, 'manager');
        const d = await dashboards.create(tenantId, creatorId, { name: 'A dos manos', widgets: [] });
        const first = await dashboards.update(tenantId, d.id, boss, { name: 'De Ana', expected_updated_at: d.updated_at });
        await expect(dashboards.update(tenantId, d.id, boss, { name: 'De Luis', expected_updated_at: d.updated_at })).rejects.toMatchObject({
            response: { code: 'stale_version' },
        });
        expect((await dashboards.get(tenantId, d.id, boss)).name).toBe('De Ana');
        expect((await dashboards.update(tenantId, d.id, boss, { name: 'De Luis', expected_updated_at: first.updated_at })).name).toBe('De Luis');
        // Sin versión (API, asistente) se guarda como siempre.
        expect((await dashboards.update(tenantId, d.id, boss, { name: 'Directo' })).name).toBe('Directo');
    });

    it('style presets: vacíos por default, el set persiste y valida el shape', async () => {
        // v0.1.94 — presets de estilo de marca del workspace.
        expect(await branding.getStylePresets(tenantId)).toEqual([]);
        const presets = [
            { name: 'Banda oscura', style: { bg: '#0f172a', text: '#f8fafc', radius: 'lg' as const } },
            { name: 'Suave', style: { bg: '#f8fafc' } },
        ];
        await branding.setStylePresets(tenantId, presets);
        expect(await branding.getStylePresets(tenantId)).toEqual(presets);
        // Reemplazo completo (borrar uno)
        await branding.setStylePresets(tenantId, [presets[1]!]);
        expect(await branding.getStylePresets(tenantId)).toHaveLength(1);
    });

    it('branding: default vacío, PATCH persiste y el logo debe ser del tenant', async () => {
        const empty = await branding.get(tenantId);
        expect(empty).toMatchObject({ primary_color: null, logo_file_id: null, app_name: null, logo_url: null });

        const set = await branding.update(tenantId, { primary_color: '#0f766e', app_name: 'Acme CRM' });
        expect(set).toMatchObject({ primary_color: '#0f766e', app_name: 'Acme CRM' });
        expect((await branding.get(tenantId)).primary_color).toBe('#0f766e');

        // Logo inexistente → 400.
        await expect(branding.update(tenantId, { logo_file_id: 424242 })).rejects.toThrow();

        // Logo real del tenant → ok + URL de descarga.
        const [file] = await withTenant(pg.db, tenantId, (tx) =>
            tx
                .insert(attachments)
                .values({
                    tenantId,
                    filename: 'logo.png',
                    mime: 'image/png',
                    sizeBytes: 10,
                    storageKey: `t${tenantId}/logo.png`,
                    createdBy: creatorId,
                })
                .returning(),
        );
        const withLogo = await branding.update(tenantId, { logo_file_id: file!.id });
        expect(withLogo.logo_url).toBe(`/api/v1/files/${file!.id}/signed?tenant=${tenantId}&stub=1`);

        // Volver al default con null.
        const cleared = await branding.update(tenantId, { logo_file_id: null, primary_color: null });
        expect(cleared.logo_file_id).toBeNull();
        expect(cleared.primary_color).toBeNull();
    });

    it('formato regional (v0.1.104): defaults, PATCH parcial persiste y viaja en el branding', async () => {
        // Defaults = comportamiento histórico de la app.
        expect(await branding.getFormat(tenantId)).toEqual({
            number_format: 'comma_dot',
            date_format: 'ymd',
            time_format: 'h24',
            timezone: null,
        });
        // El branding (que todo miembro trae al bootear) lo incluye.
        expect((await branding.get(tenantId)).format.number_format).toBe('comma_dot');

        // PATCH parcial: sólo números → fecha/hora conservan su valor.
        const set = await branding.setFormat(tenantId, { number_format: 'dot_comma' });
        expect(set).toEqual({ number_format: 'dot_comma', date_format: 'ymd', time_format: 'h24', timezone: null });

        const set2 = await branding.setFormat(tenantId, { date_format: 'dmy', time_format: 'h12' });
        expect(set2).toEqual({ number_format: 'dot_comma', date_format: 'dmy', time_format: 'h12', timezone: null });

        // Persistido de verdad + presente en el branding completo.
        expect(await branding.getFormat(tenantId)).toEqual(set2);
        expect((await branding.get(tenantId)).format).toEqual(set2);

        // El formato NO pisa el branding visual (viven en claves separadas
        // del mismo settings jsonb).
        await branding.update(tenantId, { app_name: 'Acme CRM' });
        expect(await branding.getFormat(tenantId)).toEqual(set2);
    });

    it('sidebar_color (v0.1.176): independiente del primario, persiste y vuelve a seguir al primario con null', async () => {
        // Default: null = el riel sigue al color primario (comportamiento histórico).
        expect((await branding.get(tenantId)).sidebar_color).toBeNull();

        // Primario verde + riel gris: dos claves separadas.
        const set = await branding.update(tenantId, { primary_color: '#16a34a', sidebar_color: '#e5e7eb' });
        expect(set.primary_color).toBe('#16a34a');
        expect(set.sidebar_color).toBe('#e5e7eb');
        expect((await branding.get(tenantId)).sidebar_color).toBe('#e5e7eb');

        // PATCH parcial: cambiar sólo el primario NO toca el riel.
        await branding.update(tenantId, { primary_color: '#0f766e' });
        expect((await branding.get(tenantId)).sidebar_color).toBe('#e5e7eb');

        // Quitar el riel propio → null (el primario queda).
        const cleared = await branding.update(tenantId, { sidebar_color: null });
        expect(cleared.sidebar_color).toBeNull();
        expect(cleared.primary_color).toBe('#0f766e');
    });

    it('app_bar_color (v0.1.326): neutro por defecto, «brand» u otro hex; inválido rebota', async () => {
        expect((await branding.get(tenantId)).app_bar_color).toBeNull();
        expect((await branding.update(tenantId, { app_bar_color: 'brand' })).app_bar_color).toBe('brand');
        // PATCH parcial de otra clave no lo toca.
        await branding.update(tenantId, { app_name: 'Acme' });
        expect((await branding.get(tenantId)).app_bar_color).toBe('brand');
        expect((await branding.update(tenantId, { app_bar_color: '#1f2937' })).app_bar_color).toBe('#1f2937');
        expect((await branding.update(tenantId, { app_bar_color: null })).app_bar_color).toBeNull();
        expect(updateBrandingSchema.safeParse({ app_bar_color: 'rojo' }).success).toBe(false);
        expect(updateBrandingSchema.safeParse({ app_bar_color: 'brand' }).success).toBe(true);
    });
});
