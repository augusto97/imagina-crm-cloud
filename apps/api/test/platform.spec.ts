import { ForbiddenException, NotFoundException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { SuperadminGuard } from '../src/authz/superadmin.guard';
import Redis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/auth.service';
import { SessionService } from '../src/auth/session.service';
import { BillingService } from '../src/billing/billing.service';
import { loadEnv } from '../src/config/env';
import {
    attachments,
    auditLog,
    pushSubscriptions,
    automations,
    commentReactions,
    comments,
    connections,
    dashboards,
    dashboardSubscriptions,
    fields,
    impersonationLog,
    listGroups,
    listSlugHistory,
    lists as listsTable,
    memberships,
    mentions,
    publicDashboards,
    recordChecklistItems,
    recordChecklists,
    records,
    recordTemplates,
    recurrences,
    teamMembers,
    teams,
    customRoles,
    recordShares,
    helpdeskMailboxes,
    helpdeskMessages,
    helpdeskTickets,
    templates,
    tenants,
    timeEntries,
    users,
    dataConsents,
    dataConsentVersions,
    bookingAppointments,
    bookingPages,
    whatsappContacts,
    whatsappHooks,
    smsHooks,
    smsMessages,
    whatsappTemplates,
    aiAgentLists,
    aiAgentProposals,
    aiAgentRuns,
    aiAgentVersions,
    aiAgents,
} from '../src/db/schema';
import { and, eq } from 'drizzle-orm';
import { withTenant } from '../src/db/tenant-tx';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { MailService } from '../src/mail/mail.service';
import { PlansService } from '../src/billing/plans.service';
import { EmailQuotaService } from '../src/mail/email-quota.service';
import { TenantSmtpService } from '../src/mail/tenant-smtp.service';
import { AuditService } from '../src/audit/audit.service';
import { MembersRepository } from '../src/members/members.repository';
import { MembersService } from '../src/members/members.service';
import { PlatformService } from '../src/platform/platform.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, startRedis, type TestPg, type TestRedis } from './helpers/containers';
import { loginOk } from './helpers/login';

const rt = new RealtimeService();
const SUPERADMIN = 'boss@platform.test';

describe('PlatformService (consola de operador, cross-tenant)', () => {
    let pg: TestPg;
    let redisBox: TestRedis;
    let redis: Redis;
    let lists: ListsService;
    let platform: PlatformService;
    let auth: AuthService;
    let sessions: SessionService;
    let billing: BillingService;
    const sentMail: Array<{ to: string; subject: string }> = [];

    /** Espera a que llegue un correo que cumpla la condición (envíos en background). */
    async function waitForMail(match: (m: { to: string; subject: string }) => boolean): Promise<void> {
        const deadline = Date.now() + 5_000;
        while (Date.now() < deadline) {
            if (sentMail.some(match)) return;
            await new Promise((r) => setTimeout(r, 25));
        }
        throw new Error('el correo esperado nunca llegó');
    }

    beforeAll(async () => {
        [pg, redisBox] = await Promise.all([startPostgres(), startRedis()]);
        redis = new Redis(redisBox.url);
        const env = loadEnv({
            REDIS_URL: redisBox.url,
            DATABASE_URL: pg.container.getConnectionUri(),
            PLATFORM_SUPERADMINS: SUPERADMIN,
        });
        const tenantDb = new TenantDb(pg.db);
        sessions = new SessionService(redis, env);
        const mail = new MailService(env, {
            name: 'test',
            send: async (m) => {
                sentMail.push({ to: m.to, subject: m.subject });
            },
        });
        auth = new AuthService(pg.db, redis, env, mail, sessions);
        lists = new ListsService(tenantDb, new ListsRepository(), rt);
        const plansSvc = new PlansService(pg.db);
        const emailQuota = new EmailQuotaService(pg.db, plansSvc);
        const tenantSmtp = new TenantSmtpService(pg.db, env);
        billing = new BillingService(tenantDb, plansSvc, emailQuota, tenantSmtp);
        const membersSvc = new MembersService(tenantDb, new MembersRepository(), auth, billing);
        platform = new PlatformService(
            pg.db, env, billing, auth, plansSvc, emailQuota, tenantSmtp,
            undefined, undefined, undefined, membersSvc, new AuditService(tenantDb),
        );
    });

    afterAll(async () => {
        await redis?.quit();
        await Promise.all([pg?.stop(), redisBox?.stop()]);
    });

    let seq = 0;
    beforeEach(async () => {
        // Limpieza total entre tests (el operador ve TODO; los tests miden totales).
        // Orden FK-safe: hijos → lists → tenants → impersonation_log → users.
        await pg.db.delete(auditLog);
        await pg.db.delete(automations);
        await pg.db.delete(records);
        await pg.db.delete(fields);
        await pg.db.delete(listsTable);
        await pg.db.delete(memberships);
        await pg.db.delete(tenants);
        await pg.db.delete(impersonationLog);
        await pg.db.delete(users);
    });

    async function seedTenant(opts: {
        name: string;
        plan?: 'trial' | 'starter' | 'pro' | 'enterprise';
        status?: 'trialing' | 'active' | 'past_due' | 'canceled';
        ownerEmail?: string;
        records?: number;
        automations?: number;
    }): Promise<number> {
        seq += 1;
        const [t] = await pg.db
            .insert(tenants)
            .values({ slug: `${opts.name.toLowerCase()}-${seq}`, name: opts.name, plan: opts.plan ?? 'trial', status: opts.status ?? 'trialing' })
            .returning();
        const tenantId = t!.id;

        if (opts.ownerEmail) {
            const [u] = await pg.db
                .insert(users)
                .values({ email: opts.ownerEmail, passwordHash: 'x', name: `Owner ${opts.name}` })
                .returning();
            await withTenant(pg.db, tenantId, (tx) =>
                tx.insert(memberships).values({ userId: u!.id, tenantId, role: 'admin' }),
            );
        }
        if (opts.records || opts.automations) {
            const list = await lists.create(tenantId, { name: 'L' });
            if (opts.records) {
                await withTenant(pg.db, tenantId, (tx) =>
                    tx.insert(records).values(
                        Array.from({ length: opts.records! }, () => ({ tenantId, listId: list.id, createdBy: 0, data: {} })),
                    ),
                );
            }
            for (let i = 0; i < (opts.automations ?? 0); i++) {
                await withTenant(pg.db, tenantId, (tx) =>
                    tx.insert(automations).values({ tenantId, listId: list.id, name: `A${i}`, triggerType: 'record_created', triggerConfig: {}, actions: [] }),
                );
            }
        }
        return tenantId;
    }

    it('listTenants: ve TODAS las empresas con uso y owner', async () => {
        const a = await seedTenant({ name: 'Acme', plan: 'pro', status: 'active', ownerEmail: 'ana@acme.test', records: 3, automations: 2 });
        await seedTenant({ name: 'Beta', plan: 'trial', status: 'trialing', ownerEmail: 'beto@beta.test', records: 1 });

        const { data: all } = await platform.listTenants();
        expect(all).toHaveLength(2);
        const acme = all.find((t) => t.id === a)!;
        expect(acme).toMatchObject({ name: 'Acme', plan: 'pro', status: 'active', read_only: false });
        expect(acme.owner).toMatchObject({ email: 'ana@acme.test' });
        expect(acme.usage).toMatchObject({ records: 3, users: 1, automations: 2 });
    });

    // v0.1.115 — la grilla del operador pagina: antes traía TODAS las empresas
    // y corría cuatro GROUP BY de tabla completa en cada carga.
    it('listTenants: pagina, cuenta el total y busca por nombre/slug', async () => {
        for (const name of ['Alfa', 'Beta', 'Gama']) {
            await seedTenant({ name, ownerEmail: `${name.toLowerCase()}@x.test` });
        }

        const page1 = await platform.listTenants({ limit: 2 });
        expect(page1.data).toHaveLength(2);
        expect(page1.meta).toMatchObject({ total: 3, limit: 2, offset: 0 });

        const page2 = await platform.listTenants({ limit: 2, offset: 2 });
        expect(page2.data).toHaveLength(1);
        expect(page2.meta.total).toBe(3);
        // Sin solapamiento entre páginas.
        const ids = new Set([...page1.data, ...page2.data].map((t) => t.id));
        expect(ids.size).toBe(3);

        // Búsqueda server-side por nombre (y el total refleja el filtro).
        const found = await platform.listTenants({ search: 'Bet' });
        expect(found.data).toHaveLength(1);
        expect(found.data[0]!.name).toBe('Beta');
        expect(found.meta.total).toBe(1);
    });

    it('listTenants: el uso se calcula sólo para la página pedida', async () => {
        const a = await seedTenant({ name: 'ConUso', ownerEmail: 'u@x.test', records: 2, automations: 1 });
        await seedTenant({ name: 'Otra' });

        const page = await platform.listTenants({ limit: 1, search: 'ConUso' });
        expect(page.data).toHaveLength(1);
        expect(page.data[0]!.id).toBe(a);
        // Los agregados siguen siendo correctos aunque se acoten por ids.
        expect(page.data[0]!.usage).toMatchObject({ records: 2, users: 1, automations: 1 });
    });

    it('listTenants: tenant sin admin → owner null', async () => {
        await seedTenant({ name: 'Sinowner' });
        const [t] = (await platform.listTenants()).data;
        expect(t!.owner).toBeNull();
        expect(t!.usage).toMatchObject({ records: 0, users: 0, automations: 0 });
    });

    it('getStats: totales por estado/plan, read-only, altas', async () => {
        await seedTenant({ name: 'A', plan: 'pro', status: 'active', ownerEmail: 'a@a.test', records: 2 });
        await seedTenant({ name: 'B', plan: 'trial', status: 'trialing' });
        await seedTenant({ name: 'C', plan: 'starter', status: 'past_due' });

        const s = await platform.getStats();
        expect(s.tenants_total).toBe(3);
        expect(s.by_status.active).toBe(1);
        expect(s.by_status.trialing).toBe(1);
        expect(s.by_status.past_due).toBe(1);
        expect(s.by_plan.pro).toBe(1);
        expect(s.read_only_tenants).toBe(1); // past_due
        expect(s.users_total).toBe(1);
        expect(s.records_total).toBe(2);
        expect(s.signups_last_30d).toBe(3);
    });

    it('v0.1.331 — el registro guarda de dónde vino; la consola lo muestra y cuenta las altas por origen', async () => {
        const a = await auth.register({
            email: 'sitio@origen.test',
            password: 'password123',
            name: 'Sitio',
            workspace_name: 'Desde el sitio',
            attribution: {
                source: 'Sitio',
                medium: 'landing',
                campaign: 'precios',
                // La consulta de la URL se descarta (puede traer tokens).
                referrer: 'https://imagina.cloud/base/precios?token=secreto',
                landing_url: 'https://base.imagina.cloud/registro?utm_source=sitio',
                // Lo raro no hace fallar el alta: se descarta campo por campo.
                term: 42,
                content: 'x'.repeat(500),
                extra: 'ignorado',
            },
        });
        await auth.register({
            email: 'otro@origen.test',
            password: 'password123',
            name: 'Otro',
            workspace_name: 'Desde el blog',
            attribution: { referrer: 'https://www.imagina.cloud/blog/airtable-en-espanol' },
        });
        await auth.register({ email: 'directo@origen.test', password: 'password123', name: 'Dir', workspace_name: 'Directo' });
        // Un valor que no es un objeto tampoco rompe nada.
        await auth.register({
            email: 'raro@origen.test',
            password: 'password123',
            name: 'Raro',
            workspace_name: 'Raro',
            attribution: 'utm_source=hack' as unknown as Record<string, string>,
        });

        const detail = await platform.tenantDetail(a.memberships[0]!.tenant_id);
        expect(detail.tenant.signup_source).toMatchObject({
            source: 'Sitio',
            medium: 'landing',
            campaign: 'precios',
            referrer: 'https://imagina.cloud/base/precios',
            landing_url: 'https://base.imagina.cloud/registro',
        });
        expect(detail.tenant.signup_source?.term).toBeUndefined();
        expect(detail.tenant.signup_source?.content).toBeUndefined();
        expect(detail.tenant.signup_source).not.toHaveProperty('extra');
        expect(Date.parse(detail.tenant.signup_source!.at)).not.toBeNaN();

        const list = await platform.listTenants();
        const byName = new Map(list.data.map((t) => [t.name, t]));
        expect(byName.get('Directo')!.signup_source).toBeNull();
        expect(byName.get('Raro')!.signup_source).toBeNull();
        expect(byName.get('Desde el blog')!.signup_source?.referrer).toBe('https://www.imagina.cloud/blog/airtable-en-espanol');

        const s = await platform.getStats();
        expect(s.signups_last_30d).toBe(4);
        expect(s.signups_by_source).toEqual([
            { source: 'Directo', count: 2 },
            { source: 'imagina.cloud', count: 1 },
            { source: 'sitio', count: 1 },
        ]);
    });

    it('updateTenant: cambia plan y suspende (past_due → read_only)', async () => {
        const id = await seedTenant({ name: 'Acme', plan: 'trial', status: 'trialing', ownerEmail: 'a@a.test' });

        let t = await platform.updateTenant(id, { plan: 'enterprise', status: 'active' });
        expect(t).toMatchObject({ plan: 'enterprise', status: 'active', read_only: false });

        t = await platform.updateTenant(id, { status: 'past_due' });
        expect(t.read_only).toBe(true);
    });

    it('getTenant: 404 si no existe', async () => {
        await expect(platform.getTenant(999999)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('updateTenant: renombra la empresa', async () => {
        const id = await seedTenant({ name: 'Vieja' });
        const t = await platform.updateTenant(id, { name: 'Nueva SA' });
        expect(t.name).toBe('Nueva SA');
    });

    it('suscripción manual: fecha futura = activa; fecha pasada = solo-lectura', async () => {
        const id = await seedTenant({ name: 'Sub', status: 'active' });
        const future = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
        let t = await platform.updateTenant(id, { status: 'active', subscription_ends_at: future });
        expect(t.subscription_ends_at).toBeTruthy();
        expect(t.read_only).toBe(false);
        // El billing (que usa el guard el mismo helper) también lo ve escribible.
        expect((await billing.summary(id)).read_only).toBe(false);

        const past = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        t = await platform.updateTenant(id, { subscription_ends_at: past });
        expect(t.read_only).toBe(true);
        expect((await billing.summary(id)).read_only).toBe(true);

        // Quitar la fecha vuelve a escribible.
        t = await platform.updateTenant(id, { subscription_ends_at: null });
        expect(t.subscription_ends_at).toBeNull();
        expect(t.read_only).toBe(false);
    });

    it('archivar: se oculta de la grilla por defecto, aparece con includeArchived, y es solo-lectura', async () => {
        const id = await seedTenant({ name: 'Arch', status: 'active' });
        const t = await platform.updateTenant(id, { archived: true });
        expect(t.archived).toBe(true);
        expect(t.read_only).toBe(true);

        expect((await platform.listTenants()).data.some((x) => x.id === id)).toBe(false);
        expect((await platform.listTenants({ includeArchived: true })).data.some((x) => x.id === id)).toBe(true);

        const back = await platform.updateTenant(id, { archived: false });
        expect(back.archived).toBe(false);
        expect((await platform.listTenants()).data.some((x) => x.id === id)).toBe(true);
    });

    it('deleteTenant: borra la empresa y sus datos (records → lists en orden FK-safe)', async () => {
        const id = await seedTenant({ name: 'Borrar', ownerEmail: 'del@t.test', records: 5, automations: 2 });
        await platform.deleteTenant(id);
        await expect(platform.getTenant(id)).rejects.toBeInstanceOf(NotFoundException);
        // Datos hijos borrados.
        expect(await pg.db.select().from(records).where(eq(records.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(listsTable).where(eq(listsTable.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(memberships).where(eq(memberships.tenantId, id))).toHaveLength(0);
        // El owner (usuario) NO se borra (puede estar en otras empresas).
        expect(await pg.db.select().from(users).where(eq(users.email, 'del@t.test'))).toHaveLength(1);
    });

    /**
     * v0.1.197 — el borrado es una lista EXPLÍCITA de tablas (no hay cascada
     * desde `tenants`), así que cada release que agregó una tabla con
     * `tenant_id` podía dejar la empresa imborrable con un 500 por FK. El test
     * anterior sólo sembraba listas/records/automatizaciones, que es por lo
     * que la regresión pasó desapercibida: aquí se siembran las tablas que
     * llegaron después.
     */
    it('deleteTenant: borra también adjuntos, conexiones, plantillas, carpetas, menciones, recurrencias y bitácora', async () => {
        const id = await seedTenant({ name: 'Borrar todo', ownerEmail: 'full@t.test', records: 2 });
        const [owner] = await pg.db.select().from(users).where(eq(users.email, 'full@t.test'));
        const [list] = await pg.db.select().from(listsTable).where(eq(listsTable.tenantId, id));
        const [record] = await pg.db.select().from(records).where(eq(records.tenantId, id));
        const [field] = await pg.db
            .insert(fields)
            .values({ tenantId: id, listId: list!.id, slug: 'vence', label: 'Vence', type: 'date' })
            .returning();

        const [group] = await pg.db
            .insert(listGroups)
            .values({ tenantId: id, name: 'Carpeta' })
            .returning();
        await pg.db.update(listsTable).set({ groupId: group!.id }).where(eq(listsTable.id, list!.id));
        await pg.db.insert(listSlugHistory).values({ tenantId: id, listId: list!.id, slug: 'viejo' });
        await pg.db.insert(attachments).values({
            tenantId: id,
            filename: 'x.txt',
            storageKey: `t${id}/x.txt`,
            createdBy: owner!.id,
        });
        await pg.db.insert(connections).values({ tenantId: id, name: 'Gateway', createdBy: owner!.id });
        // D3 — WhatsApp oficial: conexión, hook de avisos, plantilla y contacto.
        const [wa] = await pg.db.insert(connections).values({ tenantId: id, name: 'WhatsApp', provider: 'whatsapp_cloud', createdBy: owner!.id }).returning();
        await pg.db.insert(whatsappHooks).values({ token: `wa-a-borrar-${id}-0123456789`, tenantId: id, connectionId: wa!.id, verifyToken: 'v' });
        await pg.db.insert(whatsappTemplates).values({ tenantId: id, connectionId: wa!.id, metaId: '1', name: 'aviso', language: 'es', category: 'UTILITY', status: 'APPROVED' });
        await pg.db.insert(whatsappContacts).values({ tenantId: id, connectionId: wa!.id, phone: '573001112233', lastOutboundListId: list!.id, lastOutboundRecordId: record!.id });
        // SMS (ADR-S82): conexión, URL de avisos y un envío del registro.
        const [smsConn] = await pg.db.insert(connections).values({ tenantId: id, name: 'SMS', provider: 'sms_twilio', createdBy: owner!.id }).returning();
        await pg.db.insert(smsHooks).values({ token: `sms-a-borrar-${id}-0123456789`, tenantId: id, connectionId: smsConn!.id });
        await pg.db.insert(smsMessages).values({ tenantId: id, connectionId: smsConn!.id, provider: 'sms_twilio', listId: list!.id, recordId: record!.id, source: 'manual', toPhone: '+573001112233', segments: 1, encoding: 'gsm7', status: 'enviado', reference: `sdel${id}` });
        await pg.db.insert(templates).values({ tenantId: id, name: 'Plantilla', blueprint: {} });
        const [comment] = await pg.db
            .insert(comments)
            .values({ tenantId: id, listId: list!.id, recordId: record!.id, userId: owner!.id, body: 'hola' })
            .returning();
        await pg.db.insert(mentions).values({
            tenantId: id,
            commentId: comment!.id,
            listId: list!.id,
            recordId: record!.id,
            mentionedUserId: owner!.id,
            authorUserId: owner!.id,
        });
        await pg.db.insert(recurrences).values({
            tenantId: id,
            listId: list!.id,
            recordId: record!.id,
            dateFieldId: field!.id,
            frequency: 'monthly',
        });
        await pg.db.insert(auditLog).values({ tenantId: id, action: 'list.create', targetLabel: 'X' });
        // H1 — un dispositivo con notificaciones push.
        await pg.db.insert(pushSubscriptions).values({ tenantId: id, userId: owner!.id, endpoint: 'https://push.test/x', endpointHash: 'x', p256dh: 'p', auth: 'a' });
        // v0.1.291 — reacciones y registro de tiempo.
        await pg.db.insert(commentReactions).values({ tenantId: id, commentId: comment!.id, userId: owner!.id, emoji: '👍' });
        await pg.db.insert(timeEntries).values({ tenantId: id, listId: list!.id, recordId: record!.id, userId: owner!.id, workDate: '2026-10-20', seconds: 60 });
        // v0.1.292 — tablero con enlace público y envío programado.
        const [dash] = await pg.db
            .insert(dashboards)
            .values({ tenantId: id, name: 'Tablero', createdBy: owner!.id, widgets: [] })
            .returning();
        await pg.db.insert(publicDashboards).values({ token: `tablero-a-borrar-${id}`, tenantId: id, dashboardId: dash!.id, publishedBy: owner!.id });
        await pg.db.insert(dashboardSubscriptions).values({ tenantId: id, dashboardId: dash!.id, ownerId: owner!.id, recipientUserIds: [owner!.id] });
        // Ley 1581 — la versión del texto y una autorización (con FK compuesta a la versión).
        await pg.db.insert(dataConsentVersions).values({ tenantId: id, version: 1, text: 'T', checkboxLabel: 'L', textHash: 'h'.repeat(64) });
        await pg.db.insert(dataConsents).values({
            tenantId: id,
            version: 1,
            textHash: 'h'.repeat(64),
            source: 'form',
            listId: list!.id,
            recordId: record!.id,
            acceptedAt: new Date(),
        });

        // A9 / C6 — checklists (con ítems) y plantillas de registro.
        const [cl] = await pg.db.insert(recordChecklists).values({ tenantId: id, listId: list!.id, recordId: record!.id, name: 'Alta' }).returning();
        await pg.db.insert(recordChecklistItems).values({ tenantId: id, listId: list!.id, recordId: record!.id, checklistId: cl!.id, text: 'Firmar', assigneeId: owner!.id });
        await pg.db.insert(recordTemplates).values({ tenantId: id, listId: list!.id, name: 'Plantilla de registro', content: {} });
        // C1 — un equipo con su persona.
        const [team] = await pg.db.insert(teams).values({ tenantId: id, name: 'Ventas' }).returning();
        await pg.db.insert(teamMembers).values({ tenantId: id, teamId: team!.id, userId: owner!.id });
        // C2 — un rol propio en uso; C3 — un registro compartido.
        const [role] = await pg.db.insert(customRoles).values({ tenantId: id, name: 'Coord', baseRole: 'agent', capabilities: [] }).returning();
        await pg.db.update(memberships).set({ customRoleId: role!.id }).where(and(eq(memberships.tenantId, id), eq(memberships.userId, owner!.id)));
        await pg.db.insert(recordShares).values({ tenantId: id, listId: list!.id, recordId: record!.id, userId: owner!.id, level: 'view' });
        // D2/E5 — mesa de ayuda: buzón, un correo (con su comentario) y el SLA del ticket.
        const [mb] = await pg.db
            .insert(helpdeskMailboxes)
            .values({ tenantId: id, listId: list!.id, host: 'imap.t.test', port: 993, username: 's@t.test', supportAddress: 's@t.test', createdBy: owner!.id })
            .returning();
        await pg.db.insert(helpdeskMessages).values({ tenantId: id, listId: list!.id, mailboxId: mb!.id, recordId: record!.id, commentId: comment!.id, direction: 'in', status: 'reply' });
        await pg.db.insert(helpdeskTickets).values({ tenantId: id, listId: list!.id, recordId: record!.id, mailboxId: mb!.id });
        // E6 — un agente de IA con su lista, una corrida, una propuesta y una versión.
        const [agent] = await pg.db.insert(aiAgents).values({ tenantId: id, name: 'Agente', ownerId: owner!.id, createdBy: owner!.id }).returning();
        await pg.db.insert(aiAgentLists).values({ tenantId: id, agentId: agent!.id, listId: list!.id });
        const [agentRun] = await pg.db.insert(aiAgentRuns).values({ tenantId: id, agentId: agent!.id, listId: list!.id, recordId: record!.id }).returning();
        await pg.db.insert(aiAgentProposals).values({ tenantId: id, agentId: agent!.id, runId: agentRun!.id, listId: list!.id, recordId: record!.id });
        await pg.db.insert(aiAgentVersions).values({ tenantId: id, agentId: agent!.id, snapshot: {}, authorId: owner!.id });

        // D5 — una página de agenda con una cita.
        const [bpage] = await pg.db.insert(bookingPages).values({ tenantId: id, listId: list!.id, name: 'Agenda', token: `agenda-a-borrar-${id}-xyz`, config: {} }).returning();
        await pg.db.insert(bookingAppointments).values({
            tenantId: id,
            pageId: bpage!.id,
            listId: list!.id,
            recordId: record!.id,
            staffId: 'stfx',
            serviceId: 'svcx',
            startAt: new Date('2026-11-03T13:00:00Z'),
            endAt: new Date('2026-11-03T13:30:00Z'),
        });

        await platform.deleteTenant(id);
        expect(await pg.db.select().from(bookingAppointments).where(eq(bookingAppointments.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(bookingPages).where(eq(bookingPages.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(helpdeskMailboxes).where(eq(helpdeskMailboxes.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(helpdeskMessages).where(eq(helpdeskMessages.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(helpdeskTickets).where(eq(helpdeskTickets.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(aiAgents).where(eq(aiAgents.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(aiAgentProposals).where(eq(aiAgentProposals.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(recordChecklistItems).where(eq(recordChecklistItems.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(recordChecklists).where(eq(recordChecklists.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(recordTemplates).where(eq(recordTemplates.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(customRoles).where(eq(customRoles.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(recordShares).where(eq(recordShares.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(teams).where(eq(teams.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(teamMembers).where(eq(teamMembers.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(dataConsents).where(eq(dataConsents.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(dataConsentVersions).where(eq(dataConsentVersions.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(commentReactions).where(eq(commentReactions.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(timeEntries).where(eq(timeEntries.tenantId, id))).toHaveLength(0);
        await expect(platform.getTenant(id)).rejects.toBeInstanceOf(NotFoundException);
        expect(await pg.db.select().from(attachments).where(eq(attachments.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(connections).where(eq(connections.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(whatsappHooks).where(eq(whatsappHooks.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(whatsappTemplates).where(eq(whatsappTemplates.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(whatsappContacts).where(eq(whatsappContacts.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(smsHooks).where(eq(smsHooks.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(smsMessages).where(eq(smsMessages.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(templates).where(eq(templates.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(listGroups).where(eq(listGroups.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(mentions).where(eq(mentions.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(recurrences).where(eq(recurrences.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(auditLog).where(eq(auditLog.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(listSlugHistory).where(eq(listSlugHistory.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(publicDashboards).where(eq(publicDashboards.tenantId, id))).toHaveLength(0);
        expect(await pg.db.select().from(dashboardSubscriptions).where(eq(dashboardSubscriptions.tenantId, id))).toHaveLength(0);
        // El usuario sigue existiendo: puede estar en otras empresas.
        expect(await pg.db.select().from(users).where(eq(users.email, 'full@t.test'))).toHaveLength(1);
    });

    it('deleteTenant: 404 si no existe', async () => {
        await expect(platform.deleteTenant(999999)).rejects.toBeInstanceOf(NotFoundException);
    });

    // ─────────────────────────── Usuarios (F2) ───────────────────────────

    it('createUser: crea la cuenta, envía invitación y aparece en listUsers', async () => {
        sentMail.length = 0;
        const u = await platform.createUser('nuevo@cliente.test', 'Nuevo Cliente');
        expect(u).toMatchObject({ email: 'nuevo@cliente.test', name: 'Nuevo Cliente', disabled: false, is_superadmin: false, workspaces: 0 });
        expect(sentMail.some((m) => m.to === 'nuevo@cliente.test' && /crearon una cuenta/i.test(m.subject))).toBe(true);

        const all = await platform.listUsers();
        expect(all.find((x) => x.id === u.id)).toBeTruthy();
    });

    it('createUser: email duplicado → 409', async () => {
        await platform.createUser('dup@cliente.test', 'Dup');
        await expect(platform.createUser('dup@cliente.test', 'Dup2')).rejects.toThrow();
    });

    it('createUser: no permite crear con email de superadmin (reservado)', async () => {
        await expect(platform.createUser(SUPERADMIN, 'Boss')).rejects.toThrow();
    });

    it('listUsers: marca is_superadmin al email de la allowlist', async () => {
        await pg.db.insert(users).values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' });
        const all = await platform.listUsers();
        const boss = all.find((x) => x.email === SUPERADMIN);
        expect(boss?.is_superadmin).toBe(true);
    });

    it('desactivar: bloquea el login y revoca las sesiones activas', async () => {
        const session = await auth.register({ email: 'act@cliente.test', password: 'password123', name: 'Act', workspace_name: 'ActWS' });
        expect(await sessions.get(session.token as string)).toBeTruthy();

        const u = await platform.setUserDisabled(session.user.id, true);
        expect(u.disabled).toBe(true);
        // Sesión revocada de inmediato.
        expect(await sessions.get(session.token as string)).toBeNull();
        // Login bloqueado aunque la contraseña sea correcta.
        await expect(loginOk(auth, { email: 'act@cliente.test', password: 'password123' })).rejects.toBeInstanceOf(ForbiddenException);

        // Reactivar → login OK de nuevo.
        await platform.setUserDisabled(session.user.id, false);
        const relog = await loginOk(auth, { email: 'act@cliente.test', password: 'password123' });
        expect(relog.token).toBeTruthy();
    });

    it('no se puede desactivar a un superadmin de plataforma', async () => {
        const [boss] = await pg.db.insert(users).values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' }).returning();
        await expect(platform.setUserDisabled(boss!.id, true)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('resetUserPassword: dispara el email de reset', async () => {
        const [u] = await pg.db.insert(users).values({ email: 'reset@cliente.test', passwordHash: 'x', name: 'R' }).returning();
        sentMail.length = 0;
        await platform.resetUserPassword(u!.id);
        expect(sentMail.some((m) => m.to === 'reset@cliente.test' && /restablecer/i.test(m.subject))).toBe(true);
    });

    it('updateUser: edita nombre y email', async () => {
        const [u] = await pg.db.insert(users).values({ email: 'old@c.test', passwordHash: 'x', name: 'Viejo' }).returning();
        const out = await platform.updateUser(u!.id, { name: 'Nuevo Nombre', email: 'new@c.test' });
        expect(out).toMatchObject({ name: 'Nuevo Nombre', email: 'new@c.test' });
    });

    it('updateUser: email en uso → 400', async () => {
        await pg.db.insert(users).values({ email: 'taken@c.test', passwordHash: 'x', name: 'T' });
        const [u] = await pg.db.insert(users).values({ email: 'me@c.test', passwordHash: 'x', name: 'Me' }).returning();
        await expect(platform.updateUser(u!.id, { email: 'taken@c.test' })).rejects.toThrow();
    });

    it('deleteUser: borra la cuenta y sus membresías; rechaza a un superadmin', async () => {
        const id = await seedTenant({ name: 'Emp', ownerEmail: 'member@c.test' });
        expect(id).toBeGreaterThan(0);
        const [u] = await pg.db.select().from(users).where(eq(users.email, 'member@c.test')).limit(1);
        await platform.deleteUser(u!.id);
        expect(await pg.db.select().from(users).where(eq(users.id, u!.id))).toHaveLength(0);
        expect(await pg.db.select().from(memberships).where(eq(memberships.userId, u!.id))).toHaveLength(0);

        // No se puede borrar un superadmin.
        const [boss] = await pg.db.insert(users).values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' }).returning();
        await expect(platform.deleteUser(boss!.id)).rejects.toThrow();
    });

    // ─────────────────────────── Planes (F3) ───────────────────────────

    it('listPlans: incluye los 4 built-in sembrados con sus límites', async () => {
        const list = await platform.listPlans();
        expect(list.map((p) => p.slug)).toEqual(expect.arrayContaining(['trial', 'starter', 'pro', 'enterprise']));
        expect(list.find((p) => p.slug === 'trial')?.max_records).toBe(500);
        expect(list.find((p) => p.slug === 'enterprise')?.max_records).toBeNull();
    });

    it('crear plan + asignarlo: billing usa los límites del plan de DB (y update los cambia)', async () => {
        const id = await seedTenant({ name: 'Custo', ownerEmail: 'custo@c.test' });
        await platform.createPlan({ slug: 'probe', name: 'Probe', max_records: 5, max_users: 2, max_automations: 1, max_storage_mb: null, max_emails_month: null, max_ai_requests_month: null, max_guests: null, price_usd: null, price_cop: null, agency_included_clients: null, agency_extra_usd: null, agency_extra_cop: null, is_active: true });

        const t = await platform.updateTenant(id, { plan: 'probe' });
        expect(t.plan).toBe('probe');
        expect((await billing.summary(id)).limits.max_records).toBe(5);

        await platform.updatePlan('probe', { max_records: 9 });
        expect((await billing.summary(id)).limits.max_records).toBe(9);
    });

    it('updateTenant con plan inexistente → 400', async () => {
        const id = await seedTenant({ name: 'X' });
        await expect(platform.updateTenant(id, { plan: 'no_existe' })).rejects.toThrow();
    });

    it('precios de checkout: create/update los persiste (para vender planes custom)', async () => {
        await platform.createPlan({ slug: 'growth', name: 'Growth', max_records: 50000, max_users: 25, max_automations: 100, max_storage_mb: null, max_emails_month: null, max_ai_requests_month: null, max_guests: null, price_usd: 29, price_cop: 119000, agency_included_clients: null, agency_extra_usd: null, agency_extra_cop: null, is_active: true });
        const created = (await platform.listPlans()).find((p) => p.slug === 'growth');
        expect(created).toMatchObject({ price_usd: 29, price_cop: 119000 });

        // Quitar el precio USD → deja de venderse por PayPal, sigue por COP.
        await platform.updatePlan('growth', { price_usd: null });
        const updated = (await platform.listPlans()).find((p) => p.slug === 'growth');
        expect(updated).toMatchObject({ price_usd: null, price_cop: 119000 });
    });

    it('removePlan: rechaza si está en uso, borra si no', async () => {
        const id = await seedTenant({ name: 'Temp' });
        await platform.createPlan({ slug: 'temp', name: 'Temp', max_records: 1, max_users: 1, max_automations: 1, max_storage_mb: null, max_emails_month: null, max_ai_requests_month: null, max_guests: null, price_usd: null, price_cop: null, agency_included_clients: null, agency_extra_usd: null, agency_extra_cop: null, is_active: true });
        await platform.updateTenant(id, { plan: 'temp' });
        await expect(platform.removePlan('temp')).rejects.toThrow(); // en uso
        await platform.updateTenant(id, { plan: 'trial' });
        await expect(platform.removePlan('temp')).resolves.toBeUndefined();
        expect((await platform.listPlans()).some((p) => p.slug === 'temp')).toBe(false);
    });

    // ─────────────── Alta + detalle de empresa (F4) ───────────────

    it('createTenant: alta empresa + admin (invita) con el plan pedido', async () => {
        sentMail.length = 0;
        const t = await platform.createTenant({
            workspace_name: 'Nueva Empresa',
            admin_email: 'ceo@nueva.test',
            admin_name: 'CEO Nueva',
            plan: 'pro',
        });
        expect(t).toMatchObject({ name: 'Nueva Empresa', plan: 'pro' });
        expect(t.owner).toMatchObject({ email: 'ceo@nueva.test' });
        expect(t.usage.users).toBe(1);
        expect(sentMail.some((m) => m.to === 'ceo@nueva.test')).toBe(true);

        // El admin puede loguearse tras definir su contraseña (flujo de invitación
        // simulado: reset directo). Verificamos que la cuenta existe y es admin.
        const detail = await platform.tenantDetail(t.id);
        expect(detail.members).toHaveLength(1);
        expect(detail.members[0]!).toMatchObject({ email: 'ceo@nueva.test', role: 'admin' });
        expect(detail.limits.max_records).toBe(200_000);
    });

    it('createTenant: si el email ya existe, lo suma como admin (no re-invita)', async () => {
        await auth.register({ email: 'ya@existe.test', password: 'password123', name: 'Ya', workspace_name: 'PrimerWS' });
        // El alta manda el correo de verificación SIN bloquear la respuesta
        // (v0.1.118) → lo esperamos antes de limpiar el buzón, si no cae
        // después del reset y ensucia la comprobación de abajo.
        await waitForMail((m) => m.to === 'ya@existe.test');
        // Cuenta con el correo CONFIRMADO (una sin confirmar pasaría a invitación).
        await pg.db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.email, 'ya@existe.test'));
        sentMail.length = 0;
        const t = await platform.createTenant({
            workspace_name: 'Segunda Empresa',
            admin_email: 'ya@existe.test',
            admin_name: 'Ya',
        });
        expect(t.owner).toMatchObject({ email: 'ya@existe.test' });
        expect(sentMail).toHaveLength(0); // no se invita a alguien que ya tiene cuenta
        // El usuario ahora es admin de dos workspaces.
        const all = await platform.listUsers();
        expect(all.find((u) => u.email === 'ya@existe.test')?.workspaces).toBe(2);
    });

    it('v0.1.293 — un superadmin sin empresas: la consola le crea una o lo suma a otra (Ajustes → Miembros sigue sin poder)', async () => {
        // Su cuenta existe (el arranque la pre-crea, SEC-04) y se quedó sin
        // empresas: le borraron la única.
        const [boss] = await pg.db
            .insert(users)
            .values({ email: SUPERADMIN, passwordHash: 'x', name: 'Operador' })
            .returning();
        const [operator] = await pg.db
            .insert(users)
            .values({ email: 'otro-op@platform.test', passwordHash: 'x', name: 'Otro' })
            .returning();
        sentMail.length = 0;

        // 1) La consola le crea una empresa propia: queda de admin, sin invitación.
        const own = await platform.createTenant({ workspace_name: 'Empresa del operador', admin_email: SUPERADMIN, admin_name: 'Operador' });
        expect(own.owner).toMatchObject({ email: SUPERADMIN });
        expect(sentMail.some((m) => m.to === SUPERADMIN && /invit/i.test(m.subject))).toBe(false);

        // 2) La consola lo suma a una empresa que ya existe.
        const other = await seedTenant({ name: 'Cliente', ownerEmail: 'admin@cliente.test' });
        const added = await platform.addTenantMember(other, { email: SUPERADMIN, role: 'admin' }, operator!.id);
        expect(added).toMatchObject({ email: SUPERADMIN, role: 'admin', invited: false });
        const ws = await platform.userWorkspaces(boss!.id);
        expect(ws.map((w) => w.tenant_id).sort()).toEqual([own.id, other].sort());

        // 3) El admin de una empresa (Ajustes → Miembros) sigue sin poder sumarlo.
        const third = await seedTenant({ name: 'Otra', ownerEmail: 'admin@otra.test' });
        await expect(auth.addToTenant(third, { email: SUPERADMIN, role: 'agent' })).rejects.toMatchObject({
            response: expect.objectContaining({ code: 'email_reserved' }),
        });
    });

    it('createTenant con plan inexistente → 400', async () => {
        await expect(
            platform.createTenant({ workspace_name: 'X', admin_email: 'x@x.test', admin_name: 'X', plan: 'no_existe' }),
        ).rejects.toThrow();
    });

    it('tenantDetail: 404 si la empresa no existe', async () => {
        await expect(platform.tenantDetail(999999)).rejects.toBeInstanceOf(NotFoundException);
    });

    // ─────────────── Impersonación de soporte (F5) ───────────────

    it('impersonar: abre sesión como el objetivo, me() marca impersonating, audita', async () => {
        const [op] = await pg.db.insert(users).values({ email: 'op@plat.test', passwordHash: 'x', name: 'Operador' }).returning();
        const sess = await auth.register({ email: 'cliente@imp.test', password: 'password123', name: 'Cliente', workspace_name: 'ClienteWS' });
        const opToken = await sessions.create(op!.id);

        const { token, target } = await platform.impersonate(op!.id, opToken, sess.user.id);
        expect(target).toMatchObject({ email: 'cliente@imp.test' });

        // La sesión de impersonación actúa como el objetivo + recuerda al operador.
        const data = await sessions.get(token);
        expect(data).toMatchObject({ userId: sess.user.id, impersonatedBy: op!.id, origToken: opToken });

        // me() con el impersonatedBy expone el banner.
        const meAs = await auth.me(sess.user.id, op!.id);
        expect(meAs.impersonating).toMatchObject({ operator_id: op!.id, operator_name: 'Operador' });

        // Auditoría abierta.
        const log = await platform.listImpersonations();
        const entry = log.find((l) => l.actor_email === 'op@plat.test' && l.target_email === 'cliente@imp.test');
        expect(entry).toBeTruthy();
        expect(entry!.ended_at).toBeNull();

        // Salir: restaura el token del operador, cierra la sesión y la auditoría.
        const { origToken } = await auth.stopImpersonation(token);
        expect(origToken).toBe(opToken);
        expect(await sessions.get(token)).toBeNull();
        const log2 = await platform.listImpersonations();
        expect(log2.find((l) => l.id === entry!.id)!.ended_at).not.toBeNull();
    });

    it('no se puede impersonar a un superadmin', async () => {
        const [op] = await pg.db.insert(users).values({ email: 'op2@plat.test', passwordHash: 'x', name: 'Op2' }).returning();
        const [boss] = await pg.db.insert(users).values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' }).returning();
        const opToken = await sessions.create(op!.id);
        await expect(platform.impersonate(op!.id, opToken, boss!.id)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('no se puede impersonar a una cuenta desactivada', async () => {
        const [op] = await pg.db.insert(users).values({ email: 'op3@plat.test', passwordHash: 'x', name: 'Op3' }).returning();
        const sess = await auth.register({ email: 'off@imp.test', password: 'password123', name: 'Off', workspace_name: 'OffWS' });
        await platform.setUserDisabled(sess.user.id, true);
        const opToken = await sessions.create(op!.id);
        await expect(platform.impersonate(op!.id, opToken, sess.user.id)).rejects.toBeInstanceOf(ForbiddenException);
    });

    // v0.1.254 — reporte del usuario: impersonar cerraba la sesión. La app
    // sondea /platform/stats y el guard respondía `reauth_required` (sesión no
    // abierta con contraseña) a la sesión IMPERSONADA → la app hacía logout.
    it('guard de la consola: impersonada y no-superadmin → 403; sólo un superadmin sin contraseña recibe reauth', async () => {
        const env = loadEnv({ PLATFORM_SUPERADMINS: SUPERADMIN, DATABASE_URL: pg.container.getConnectionUri() });
        const guard = new SuperadminGuard(env, pg.db);
        const ctx = (req: Partial<FastifyRequest>): ExecutionContext =>
            ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;
        const [boss] = await pg.db
            .insert(users)
            .values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' })
            .onConflictDoNothing()
            .returning();
        const bossId = boss?.id ?? (await pg.db.select().from(users).where(eq(users.email, SUPERADMIN)))[0]!.id;
        const sess = await auth.register({ email: 'guard@imp.test', password: 'password123', name: 'G', workspace_name: 'GuardWS' });

        // La sesión impersonada (aunque el operador sea el superadmin): 403, NO reauth.
        await expect(
            guard.canActivate(ctx({ authUserId: sess.user.id, impersonatedBy: bossId, sessionVia: undefined })),
        ).rejects.toBeInstanceOf(ForbiddenException);
        // Un usuario común con una sesión sin marca: 403 (antes, reauth_required).
        await expect(
            guard.canActivate(ctx({ authUserId: sess.user.id, sessionVia: undefined })),
        ).rejects.toBeInstanceOf(ForbiddenException);
        // El superadmin con una sesión vieja sin contraseña: reauth.
        await expect(guard.canActivate(ctx({ authUserId: bossId, sessionVia: undefined }))).rejects.toBeInstanceOf(
            UnauthorizedException,
        );
        // SEC-40 — con contraseña pero SIN verificación en dos pasos: 403 con el aviso.
        await expect(guard.canActivate(ctx({ authUserId: bossId, sessionVia: 'password' }))).rejects.toMatchObject({
            response: { code: 'platform_2fa_required' },
        });
        // Con el segundo factor activo, una sesión que no lo pasó vuelve a entrar…
        await pg.db.update(users).set({ totpSecret: 'x', totpEnabledAt: new Date() }).where(eq(users.id, bossId));
        await expect(guard.canActivate(ctx({ authUserId: bossId, sessionVia: 'password' }))).rejects.toMatchObject({
            response: { code: 'reauth_required' },
        });
        // …y la que lo pasó, adentro.
        await expect(guard.canActivate(ctx({ authUserId: bossId, sessionVia: 'password', sessionMfa: true }))).resolves.toBe(true);
        // La salida de emergencia deja entrar con la contraseña sola.
        await pg.db.update(users).set({ totpSecret: null, totpEnabledAt: null }).where(eq(users.id, bossId));
        const escape = new SuperadminGuard({ ...env, PLATFORM_ALLOW_NO_2FA: true }, pg.db);
        await expect(escape.canActivate(ctx({ authUserId: bossId, sessionVia: 'password' }))).resolves.toBe(true);
    });

    it('restablecer la contraseña levanta el freno de intentos fallidos del login', async () => {
        const reg = await auth.register({ email: 'freno@imp.test', password: 'password123', name: 'F', workspace_name: 'FrenoWS' });
        for (let i = 0; i < 10; i++) {
            await auth.login({ email: 'freno@imp.test', password: 'mala-clave-1' }).catch(() => undefined);
        }
        await expect(auth.login({ email: 'freno@imp.test', password: 'password123' })).rejects.toMatchObject({ status: 429 });
        await auth.requestPasswordReset('freno@imp.test');
        let token = '';
        for (const k of await redis.keys('pwreset:*')) {
            // SEC-40 — el valor es `<userId>.<generación de la contraseña>`.
            if ((await redis.get(k))?.startsWith(`${reg.user.id}.`)) token = k.slice('pwreset:'.length);
        }
        expect(token).not.toBe('');
        await auth.resetPassword(token, 'nueva-clave-123');
        await expect(auth.login({ email: 'freno@imp.test', password: 'nueva-clave-123' })).resolves.toBeTruthy();
    });

    it('stopImpersonation sobre una sesión normal → error', async () => {
        const sess = await auth.register({ email: 'normal@imp.test', password: 'password123', name: 'Normal', workspace_name: 'NormalWS' });
        await expect(auth.stopImpersonation(sess.token as string)).rejects.toThrow();
    });

    // ─────────── v0.1.240 — miembros de una empresa desde la consola ───────────

    it('consola: suma por invitación (sin límite del plan), cambia rol, quita y lo deja en la bitácora de la empresa', async () => {
        const tid = await seedTenant({ name: 'Llena', plan: 'trial', ownerEmail: 'owner@llena.test' });
        const [operator] = await pg.db.insert(users).values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' }).returning();
        // trial = 3 usuarios: el operador puede pasarse (decide él).
        for (const e of ['a@llena.test', 'b@llena.test', 'c@llena.test']) {
            await platform.addTenantMember(tid, { email: e, role: 'agent' }, operator!.id);
        }
        const detail = await platform.tenantDetail(tid);
        expect(detail.members).toHaveLength(4);
        const invitee = detail.members.find((m) => m.email === 'a@llena.test')!;
        expect(invitee).toMatchObject({ role: 'agent', pending: true });
        await waitForMail((m) => m.to === 'a@llena.test' && /Te invitaron a «Llena»/.test(m.subject));

        await platform.updateTenantMemberRole(tid, invitee.user_id, { role: 'manager' }, operator!.id);
        await platform.resendTenantInvite(tid, invitee.user_id, operator!.id);
        await platform.removeTenantMember(tid, invitee.user_id, operator!.id);
        expect((await platform.tenantDetail(tid)).members).toHaveLength(3);

        // El último admin no se puede quitar ni degradar tampoco desde la consola.
        const owner = (await platform.tenantDetail(tid)).members.find((m) => m.role === 'admin')!;
        await expect(platform.removeTenantMember(tid, owner.user_id, operator!.id)).rejects.toMatchObject({
            response: expect.objectContaining({ code: 'last_admin' }),
        });

        const log = await withTenant(pg.db, tid, (tx) => tx.select().from(auditLog));
        expect(log.map((l) => l.action).sort()).toEqual(
            ['member.add', 'member.add', 'member.add', 'member.invite_resend', 'member.remove', 'member.role_change'].sort(),
        );
        expect(log.every((l) => l.userId === operator!.id && (l.meta as { via?: string }).via === 'platform')).toBe(true);

        await expect(platform.addTenantMember(999999, { email: 'x@y.test', role: 'agent' }, operator!.id)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('consola: las empresas de una persona, con su rol, y el estado de invitación en Usuarios', async () => {
        const t1 = await seedTenant({ name: 'Uno', ownerEmail: 'owner1@x.test' });
        const t2 = await seedTenant({ name: 'Dos', ownerEmail: 'owner2@x.test' });
        const [operator] = await pg.db.insert(users).values({ email: SUPERADMIN, passwordHash: 'x', name: 'Boss' }).returning();
        const added = await platform.addTenantMember(t1, { email: 'multi@x.test', role: 'viewer', name: 'Multi' }, operator!.id);
        await platform.addTenantMember(t2, { email: 'multi@x.test', role: 'admin' }, operator!.id);

        const ws = await platform.userWorkspaces(added.user_id);
        expect(ws.map((w) => [w.name, w.role])).toEqual([
            ['Dos', 'admin'],
            ['Uno', 'viewer'],
        ]);
        const listed = (await platform.listUsers()).find((u) => u.id === added.user_id)!;
        expect(listed).toMatchObject({ workspaces: 2, pending: true });
        await platform.resendUserInvite(added.user_id);
        await expect(platform.userWorkspaces(999999)).rejects.toBeInstanceOf(NotFoundException);
    });
});
