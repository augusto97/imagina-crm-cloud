import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publicShopCartSaveSchema, type Field, type PublicShopOrderInput, type ShopConfig } from '@imagina-base/shared';
import { eq, sql } from 'drizzle-orm';
import IORedis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AuditService } from '../src/audit/audit.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { AutomationScheduler } from '../src/automations/automation-scheduler.service';
import { AutomationsRepository } from '../src/automations/automations.repository';
import { AutomationsService, type HookCaptureStore } from '../src/automations/automations.service';
import { BillingService } from '../src/billing/billing.service';
import { PlansService } from '../src/billing/plans.service';
import { loadEnv } from '../src/config/env';
import { ConnectorsService } from '../src/connectors/connectors.service';
import { DashboardsService } from '../src/dashboards/dashboards.service';
import { attachments, memberships, shopCarts, shops, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { LocalFileStorage } from '../src/files/file-storage';
import { FilesService } from '../src/files/files.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { EmailQuotaService } from '../src/mail/email-quota.service';
import { TenantSmtpService } from '../src/mail/tenant-smtp.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordChangeHub } from '../src/records/record-change-hub';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { ShopCartsService, shopGreetingName, shopReminderAt } from '../src/shop/shop-carts.service';
import { ShopImagesService } from '../src/shop/shop-images.service';
import { ShopOrdersService } from '../src/shop/shop-orders.service';
import { ShopPublicService } from '../src/shop/shop-public.service';
import { ShopCouponsService } from '../src/shop/shop-coupons.service';
import { ShopService } from '../src/shop/shop.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { BlueprintService } from '../src/templates/blueprint.service';
import { ViewsRepository } from '../src/views/views.repository';
import { ViewsService } from '../src/views/views.service';
import { startPostgres, startRedis, type TestPg, type TestRedis } from './helpers/containers';
import { memoryIntegrationApps, memoryOAuthStore } from './helpers/oauth-store';

/**
 * v0.1.521 (ADR-S124) — Vender más: la página de inicio (banners y secciones),
 * los relacionados y la compra sin terminar (sólo de quien lo pidió, una vez,
 * en horario de contacto y nunca si ya compró).
 */

class FakeHookStore implements HookCaptureStore {
    lpush(): Promise<number> {
        return Promise.resolve(0);
    }
    ltrim(): Promise<string> {
        return Promise.resolve('OK');
    }
    expire(): Promise<number> {
        return Promise.resolve(1);
    }
    lrange(): Promise<string[]> {
        return Promise.resolve([]);
    }
}

describe('v0.1.521 — tienda: vender más (Postgres + Redis reales)', () => {
    let pg: TestPg;
    let rd: TestRedis;
    let redis: IORedis;
    let tenantDb: TenantDb;
    let listsSvc: ListsService;
    let fieldsSvc: FieldsService;
    let recordsSvc: RecordsService;
    let files: FilesService;
    let shopsSvc: ShopService;
    let ordersSvc: ShopOrdersService;
    let publicSvc: ShopPublicService;
    let cartsSvc: ShopCartsService;
    let couponsSvc: ShopCouponsService;
    let shopId: number;
    let token: string;
    const mails: Array<{ to: string; subject: string; html: string; text: string }> = [];
    let tenantId: number;
    let otherTenantId: number;
    let adminId: number;
    let admin: Actor;
    let catalogId: number;
    const f: Record<string, Field> = {};
    const product: Record<string, number> = {};
    const HOUR = 3_600_000;

    const stampFor = (): string => {
        const ts = Date.now() - 10_000;
        return `${ts}.${files.signParts('shopstamp', shopId, ts)}`;
    };
    let ipSeq = 10;
    const save = (email: string, over: Record<string, unknown> = {}) =>
        publicSvc.saveCart(
            token,
            publicShopCartSaveSchema.parse({ email, name: 'Ana Gómez', phone: '300 111 2233', lines: [{ product_id: product.taza!, qty: 2 }], consent: true, stamp: stampFor(), ...over }),
            `198.51.100.${ipSeq++}`,
        );
    const cartOf = async (email: string): Promise<typeof shopCarts.$inferSelect | undefined> => {
        const [row] = await withTenant(pg.db, tenantId, (tx) => tx.select().from(shopCarts).where(eq(shopCarts.email, email)));
        return row;
    };
    /** Un momento en que ya toca escribirle y es horario de contacto (hasta cinco días después: festivos y domingo). */
    const later = (): Date => shopReminderAt(new Date(Date.now() + 5 * 24 * HOUR), { timeZone: 'America/Bogota', closedDates: new Set() });
    const order = (email: string): PublicShopOrderInput => ({
        lines: [{ product_id: product.taza!, qty: 1 }],
        customer: { name: 'Ana Gómez', email, phone: '+573001112233', document: '1020304050', address: 'Calle 10 # 5-20', city: 'Medellín', notes: '' },
        delivery_id: 'domicilio',
        payment_method: 'transfer',
        terms: true,
        consent: false,
        stamp: stampFor(),
    });
    const place = (email: string) => publicSvc.placeOrder(token, order(email), { ip: `198.51.100.${ipSeq++}`, userAgent: 'vitest' });
    const setConfig = async (patch: (c: ShopConfig) => ShopConfig): Promise<ShopConfig> => {
        const cur = await shopsSvc.get(tenantId, shopId);
        const { dto } = await shopsSvc.update(tenantId, shopId, { config: patch(cur.config) as never }, { userId: adminId, isAdmin: true, file: { userId: adminId, role: 'admin' } } as never);
        return dto.config;
    };

    beforeAll(async () => {
        [pg, rd] = await Promise.all([startPostgres(), startRedis()]);
        redis = new IORedis(rd.url, { maxRetriesPerRequest: 1 });
        tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        listsSvc = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsSvc = new FieldsService(tenantDb, new FieldsRepository(), listsSvc, rt);
        const views = new ViewsService(tenantDb, new ViewsRepository(), listsSvc, rt);
        const env = loadEnv({ SECRETS_KEY: 'clave-de-test-32-bytes-o-lo-que-sea', FILES_SIGNING_SECRET: 'shop-secret', APP_BASE_URL: 'https://app.test' });
        const connectors = new ConnectorsService(tenantDb, pg.db, env, memoryOAuthStore(), new AuditService(tenantDb), memoryIntegrationApps());
        const automations = new AutomationsService(pg.db, tenantDb, new AutomationsRepository(), listsSvc, new AutomationScheduler(), new FakeHookStore(), connectors);
        const plans = new PlansService(pg.db);
        const billing = new BillingService(tenantDb, plans, new EmailQuotaService(pg.db, plans), new TenantSmtpService(pg.db, env));
        const activity = new ActivityService(tenantDb, new ActivityRepository(), listsSvc);
        const hub = new RecordChangeHub();
        recordsSvc = new RecordsService(tenantDb, new RecordsRepository(), listsSvc, fieldsSvc, rt, activity, new AutomationDispatcher(), new RelationsRepository(), undefined, hub);
        const dashboards = new DashboardsService(tenantDb, null as never, recordsSvc, fieldsSvc);
        const blueprint = new BlueprintService(tenantDb, listsSvc, fieldsSvc, views, automations, new RecordsRepository(), new RelationsRepository(), billing, rt, dashboards);
        files = new FilesService(tenantDb, new LocalFileStorage(mkdtempSync(join(tmpdir(), 'imb-shop-'))), env);
        shopsSvc = new ShopService(pg.db, tenantDb, listsSvc, fieldsSvc, undefined, { get: () => blueprint } as never);
        couponsSvc = new ShopCouponsService(tenantDb, shopsSvc);
        ordersSvc = new ShopOrdersService(
            tenantDb,
            fieldsSvc,
            new RecordsRepository(),
            new RelationsRepository(),
            activity,
            rt,
            new AutomationDispatcher(),
            files,
            env,
            billing,
            undefined,
            undefined,
            hub,
            undefined,
            undefined,
            undefined,
            pg.db,
            couponsSvc,
        );
        ordersSvc.onModuleInit();
        const mail = {
            enqueue: (m: { to: string; subject: string; html: string; text: string }) => {
                mails.push(m);
                return Promise.resolve();
            },
        };
        cartsSvc = new ShopCartsService(pg.db, tenantDb, ordersSvc, files, mail as never);
        publicSvc = new ShopPublicService(
            pg.db,
            tenantDb,
            fieldsSvc,
            files,
            new ShopImagesService(tenantDb, files, null as never),
            ordersSvc,
            undefined,
            redis as never,
            undefined,
            undefined,
            undefined,
            couponsSvc,
            undefined,
            undefined,
            cartsSvc,
        );

        const [t] = await pg.db
            .insert(tenants)
            .values({ slug: 'acme-tienda', name: 'Acme', plan: 'pro', settings: { branding: { primary_color: '#7c3aed' } } })
            .returning();
        tenantId = t!.id;
        const [o] = await pg.db.insert(tenants).values({ slug: 'otra-tienda', name: 'Otra', plan: 'pro' }).returning();
        otherTenantId = o!.id;
        const [u] = await pg.db.insert(users).values({ email: 'dueno@acme.co', name: 'Dueño', passwordHash: 'x' }).returning();
        adminId = u!.id;
        await withTenant(pg.db, tenantId, (tx) => tx.insert(memberships).values({ userId: adminId, tenantId, role: 'admin' }));
        admin = { userId: adminId, role: 'admin' };

        catalogId = (await listsSvc.create(tenantId, { name: 'Productos' })).id;
        const mk = async (slug: string, label: string, type: string, config?: Record<string, unknown>): Promise<void> => {
            f[slug] = await fieldsSvc.create(tenantId, 'productos', { label, type, slug, ...(config ? { config } : {}) } as never);
        };
        await mk('nombre', 'Nombre', 'text');
        await mk('precio', 'Precio', 'currency', { currency: 'COP', precision: 0 });
        await mk('stock', 'Stock', 'number');
        await mk('sku', 'SKU', 'text');
        await mk('categoria', 'Categoría', 'select', { options: [{ value: 'cocina', label: 'Cocina' }, { value: 'ropa', label: 'Ropa' }] });
        await mk('activo', 'Se vende', 'checkbox');
        const add = async (key: string, data: Record<string, unknown>): Promise<void> => {
            const byId = Object.fromEntries(Object.entries(data).map(([slug, v]) => [`f${f[slug]!.id}`, v]));
            product[key] = (await recordsSvc.create(tenantId, admin, 'productos', { data: byId })).id;
        };
        await add('taza', { nombre: 'Taza', precio: 25000, categoria: 'cocina', stock: 50, activo: true });
        await add('plato', { nombre: 'Plato', precio: 18000, categoria: 'cocina', stock: 5, activo: true });
        await add('camiseta', { nombre: 'Camiseta', precio: 60000, categoria: 'ropa', activo: true });
        await add('viejo', { nombre: 'Plato viejo', precio: 9000, categoria: 'cocina', activo: false });

        const dto = await shopsSvc.create(tenantId, adminId, { list_id: catalogId, name: 'Tienda' } as never);
        shopId = dto.id;
        await setConfig((c) => ({
            ...c,
            catalog: { ...c.catalog, name: f.nombre!.id, price: f.precio!.id, stock: f.stock!.id, category: f.categoria!.id, sku: f.sku!.id, active: f.activo!.id },
            payments: { ...c.payments, transfer: { ...c.payments.transfer, enabled: true, instructions: 'Bancolombia 123-456789-00.' } },
            seller: { legal_name: 'Acme SAS', document: '900123456-1', address: 'Carrera 7 # 12-30', city: 'Bogotá', email: 'ventas@acme.co', phone: '' },
        }));
        await shopsSvc.update(tenantId, shopId, { enabled: true }, { userId: adminId, isAdmin: true, file: { userId: adminId, role: 'admin' } } as never);
        const [row] = await withTenant(pg.db, tenantId, (tx) => tx.select().from(shops).where(eq(shops.id, shopId)));
        token = row!.token;
    }, 180_000);

    afterAll(async () => {
        await redis?.quit();
        await Promise.all([pg?.stop(), rd?.stop()]);
    });

    it('una tienda nueva trae relacionados y filtros; la página de inicio sólo cuando la arman', async () => {
        const info = await publicSvc.freshInfo(token);
        expect(info!.meta.home).toBeUndefined();
        expect(info!.meta.recover).toBeUndefined();
        expect(info!.meta.related).toMatchObject({ product: true, cart: true, fill: true });
        expect(info!.meta.filters).toEqual({ price: true, attributes: true });
    });

    it('la página de inicio: los bloques con productos viajan armados; los vacíos y apagados, no', async () => {
        await setConfig((c) => ({
            ...c,
            home: {
                show_catalog: true,
                blocks: [
                    { id: 'b1', type: 'banner', title: 'Navidad', text: '', button: 'Ver', link: 'category', link_category: 'Cocina' },
                    { id: 'b2', type: 'collection', category: 'Ropa' },
                    { id: 'b3', type: 'collection', category: 'No existe' },
                    { id: 'b4', type: 'picks', title: 'Favoritos', product_ids: [product.plato!, product.viejo!, product.taza!] },
                    { id: 'b5', type: 'new', active: false },
                    { id: 'b6', type: 'offers' },
                    { id: 'b7', type: 'banner', title: 'Fijo', link: 'product', link_product_id: product.viejo! },
                ],
            } as never,
        }));
        const info = await publicSvc.freshInfo(token);
        expect(info!.meta.home!.blocks.map((b) => [b.id, b.title, b.products ?? null, b.link ?? null])).toEqual([
            ['b1', 'Navidad', null, { type: 'category', category: 'Cocina' }],
            ['b2', 'Ropa', [product.camiseta], null],
            ['b4', 'Favoritos', [product.plato, product.taza], null],
            // El producto del banner ya no se vende: lleva al catálogo.
            ['b7', 'Fijo', null, { type: 'catalog' }],
        ]);
    });

    it('la foto de un banner se sirve en la tienda; una que no es imagen no se puede guardar', async () => {
        const [img, pdf] = await withTenant(pg.db, tenantId, (tx) =>
            tx
                .insert(attachments)
                .values([
                    { tenantId, storageKey: 'x/1', filename: 'banner.jpg', mime: 'image/jpeg', size: 10 },
                    { tenantId, storageKey: 'x/2', filename: 'precios.pdf', mime: 'application/pdf', size: 10 },
                ] as never)
                .returning({ id: attachments.id }),
        );
        const withImage = (id: number) => (c: ShopConfig) => ({ ...c, home: { ...c.home, blocks: [{ id: 'b1', type: 'banner', title: 'Navidad', image_file_id: id }] } as never });
        await setConfig(withImage(img!.id));
        const info = await publicSvc.freshInfo(token);
        const key = info!.meta.home!.blocks[0]!.image!.replace(/^img\//, '');
        expect(info!.images.get(key)).toEqual({ kind: 'file', fileId: img!.id });
        await expect(setConfig(withImage(pdf!.id))).rejects.toMatchObject({ response: { code: 'invalid_image' } });
        const row = await shopsSvc.row(tenantId, shopId);
        const preview = await publicSvc.previewData(tenantId, row, row.config);
        expect(preview.meta.home!.blocks[0]!.image).toMatch(/files\/\d+/);
        await setConfig((c) => ({ ...c, home: { blocks: [], show_catalog: true } }));
    });

    it('los relacionados: una columna que apunta a la misma lista, en su orden y sin lo que no se vende', async () => {
        const provs = await listsSvc.create(tenantId, { name: 'Proveedores' });
        const other = await fieldsSvc.create(tenantId, 'productos', { label: 'Proveedor', type: 'relation', slug: 'proveedor', config: { target_list_id: provs.id } } as never);
        await expect(setConfig((c) => ({ ...c, catalog: { ...c.catalog, related: other.id } }))).rejects.toMatchObject({ response: { code: 'invalid_shop_catalog' } });
        expect((await shopsSvc.options(tenantId, shopId)).fields.some((x) => x.id === other.id)).toBe(false);

        const dto = await shopsSvc.createRelatedColumn(tenantId, shopId);
        expect(dto.config.catalog.related).toEqual(expect.any(Number));
        // Repetirlo no crea otra.
        expect((await shopsSvc.createRelatedColumn(tenantId, shopId)).config.catalog.related).toBe(dto.config.catalog.related);
        await recordsSvc.update(tenantId, admin, 'productos', product.taza!, { data: { [`f${dto.config.catalog.related!}`]: [product.camiseta!, product.viejo!, product.plato!] } });
        const info = await publicSvc.freshInfo(token);
        expect(info!.products.find((p) => p.id === product.taza)!.related).toEqual([product.camiseta, product.plato]);
        expect(info!.products.find((p) => p.id === product.plato)!.related).toBeUndefined();
    });

    it('sin encenderlo no se guarda ningún carrito', async () => {
        expect(await save('nadie@cliente.co')).toEqual({ undo: null });
        expect(await cartOf('nadie@cliente.co')).toBeUndefined();
    });

    it('guarda el carrito con los productos y precios de la tienda, y se borra al desmarcar', async () => {
        await setConfig((c) => ({ ...c, recover: { ...c.recover, enabled: true, after_hours: 3, coupon: 'VUELVE10' } }));
        const r = await save('ANA@cliente.co', { lines: [{ product_id: product.taza!, qty: 2 }, { product_id: product.viejo!, qty: 1 }, { product_id: 999_999, qty: 1 }] });
        const row = await cartOf('ana@cliente.co');
        expect(row).toMatchObject({ status: 'abierto', total: 50_000, items: ['2 × Taza'], lines: [{ product_id: product.taza, qty: 2 }] });
        expect(row!.remindAt!.getTime()).toBeGreaterThanOrEqual(Date.now() + 2.9 * HOUR);
        // Un sello ajeno no guarda nada, y nadie borra el carrito de otro sin su firma.
        await expect(save('x@cliente.co', { stamp: '1.abc' })).rejects.toMatchObject({ response: { code: 'shop_stale' } });
        await publicSvc.undoCart(token, `${row!.id}.firma-falsa`);
        expect(await cartOf('ana@cliente.co')).toBeDefined();
        await publicSvc.undoCart(token, r!.undo!);
        expect(await cartOf('ana@cliente.co')).toBeUndefined();
    });

    it('recuerda una sola vez, con el enlace que devuelve el carrito y sin datos de contacto', async () => {
        await save('ana@cliente.co');
        await publicSvc.sendCartReminders(new Date());
        expect(mails).toHaveLength(0);
        const when = later();
        // Dos procesos a la vez: sale uno.
        const sent = await Promise.all([publicSvc.sendCartReminders(when), publicSvc.sendCartReminders(when)]);
        expect(sent[0]! + sent[1]!).toBe(1);
        expect(mails).toHaveLength(1);
        const m = mails[0]!;
        expect(m.to).toBe('ana@cliente.co');
        expect(m.text).toContain('Hola, Ana.');
        expect(m.text).toContain('2 × Taza');
        expect(m.text).toContain('VUELVE10');
        const code = /\?carrito=([A-Za-z0-9_-]+)/.exec(m.text)![1]!;
        expect(m.text).toContain(`${code}&avisos=no`);
        expect(await publicSvc.restoreCart(token, code)).toEqual({ lines: [{ product_id: product.taza, qty: 2 }], coupon: '' });
        // Lo vuelve a guardar esta semana: se actualiza, pero no se le escribe otra vez.
        await save('ana@cliente.co', { lines: [{ product_id: product.plato!, qty: 1 }] });
        expect(await cartOf('ana@cliente.co')).toMatchObject({ status: 'avisado', remindAt: null, items: ['1 × Plato'] });
        expect(await publicSvc.sendCartReminders(new Date(when.getTime() + 24 * HOUR))).toBe(0);
    });

    it('si compra después del recordatorio cuenta como recuperada', async () => {
        const placed = await place('ana@cliente.co');
        expect(await cartOf('ana@cliente.co')).toMatchObject({ status: 'recuperado', total: placed!.total });
        const list = await cartsSvc.list(tenantId, shopId);
        expect(list.counts).toMatchObject({ reminded: 1, recovered: 1 });
        expect(list.recovered_total).toBe(placed!.total);
    });

    it('a quien ya compró, a quien pidió no recibirlos o con la tienda apagada no se le escribe', async () => {
        mails.length = 0;
        await save('beto@cliente.co');
        await place('beto@cliente.co');
        expect(await cartOf('beto@cliente.co')).toMatchObject({ status: 'comprado', remindAt: null });

        await save('caro@cliente.co');
        const caro = await cartOf('caro@cliente.co');
        expect(await publicSvc.stopCart(token, caro!.token)).toBe(true);
        expect(await publicSvc.stopCart(token, 'A'.repeat(32))).toBe(false);

        await save('dani@cliente.co');
        await setConfig((c) => ({ ...c, recover: { ...c.recover, enabled: false } }));
        expect(await publicSvc.sendCartReminders(later())).toBe(0);
        expect(mails).toHaveLength(0);
        await setConfig((c) => ({ ...c, recover: { ...c.recover, enabled: true } }));
    });

    it('la lista del editor arma el mensaje de WhatsApp sólo de los que siguen pendientes', async () => {
        const list = await cartsSvc.list(tenantId, shopId);
        const by = (e: string) => list.carts.find((c) => c.email === e)!;
        expect(by('dani@cliente.co').whatsapp_url).toMatch(/^https:\/\/wa\.me\/573001112233\?text=Hola%2C%20Ana/);
        expect(by('caro@cliente.co')).toMatchObject({ status: 'baja', whatsapp_url: null });
        await cartsSvc.remove(tenantId, shopId, by('dani@cliente.co').id);
        expect(await cartOf('dani@cliente.co')).toBeUndefined();
    });

    it('los carritos de una empresa no se ven desde otra (RLS)', async () => {
        const rows = await withTenant(pg.db, otherTenantId, (tx) => tx.select().from(shopCarts));
        expect(rows).toHaveLength(0);
        await expect(
            withTenant(pg.db, otherTenantId, (tx) => tx.insert(shopCarts).values({ tenantId, shopId, token: 'x'.repeat(24), email: 'z@z.co' })),
        ).rejects.toBeTruthy();
        const forced = await pg.db.execute<{ f: boolean }>(sql`SELECT relforcerowsecurity AS f FROM pg_class WHERE relname = 'shop_carts'`);
        expect(forced.rows[0]!.f).toBe(true);
    });
});

describe('a qué hora se le escribe y cómo se le saluda', () => {
    const cal = { timeZone: 'America/Bogota', closedDates: new Set(['2026-12-25']) };
    const at = (iso: string): string => shopReminderAt(new Date(iso), cal).toISOString();

    it('nunca de noche, en domingo ni en un festivo', () => {
        expect(at('2026-12-22T15:00:00Z')).toBe('2026-12-22T15:00:00.000Z'); // martes 10 a. m.
        expect(at('2026-12-23T03:00:00Z')).toBe('2026-12-23T13:00:00.000Z'); // martes 10 p. m. → miércoles 8 a. m.
        expect(at('2026-12-25T01:00:00Z')).toBe('2026-12-26T13:00:00.000Z'); // jueves 8 p. m., el viernes es Navidad → sábado 8 a. m.
        expect(at('2026-12-26T21:00:00Z')).toBe('2026-12-28T13:00:00.000Z'); // sábado 4 p. m. → lunes 8 a. m.
    });

    it('un «nombre» con un mensaje o un enlace no sale en el correo', () => {
        expect(shopGreetingName(' María José ')).toBe('María');
        expect(shopGreetingName("O'Neill")).toBe("O'Neill");
        for (const bad of ['http://malo.co gana', 'malo.co', '¡Ganaste!', 'A', '<b>x</b>', '']) expect(shopGreetingName(bad)).toBe('');
    });
});
