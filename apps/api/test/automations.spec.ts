import type { CreateFieldInput, Field } from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { automationRuns, automations, fields, lists, memberships, records, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { AutomationBulkRunner } from '../src/automations/automation-bulk-runner.service';
import { AutomationDispatcher, type BulkEditJob, type TriggerEvent } from '../src/automations/automation-dispatcher.service';
import { BulkEditService } from '../src/records/bulk-edit.service';
import { BulkHistoryService } from '../src/records/bulk-history.service';
import { AutomationEngine } from '../src/automations/automation-engine.service';
import { AutomationOverviewService } from '../src/automations/automation-overview.service';
import { AutomationsRepository } from '../src/automations/automations.repository';
import { AutomationsService } from '../src/automations/automations.service';
import { AutomationScheduler } from '../src/automations/automation-scheduler.service';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RelationsRepository } from '../src/records/relations.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { MailService } from '../src/mail/mail.service';
import type { MailMessage, MailTransport } from '../src/mail/mail.types';
import { AuditService } from '../src/audit/audit.service';
import { ConnectorsService } from '../src/connectors/connectors.service';
import { loadEnv } from '../src/config/env';
import { TenantDb } from '../src/tenancy/tenant-db.service';

/** Transporte de correo que captura los mensajes en memoria (para asserts). */
class CapturingMailTransport implements MailTransport {
    readonly name = 'capture';
    readonly sent: MailMessage[] = [];
    /** Simula un SMTP que rechaza (credenciales, remitente, host caído). */
    failWith: string | null = null;
    send(message: MailMessage): Promise<void> {
        if (this.failWith !== null) return Promise.reject(new Error(this.failWith));
        this.sent.push(message);
        return Promise.resolve();
    }
}
import { startPostgres, type TestPg } from './helpers/containers';
import type { HookCaptureStore } from '../src/automations/automations.service';
import { memoryIntegrationApps, memoryOAuthStore } from './helpers/oauth-store';

/** Fake en memoria del subconjunto de Redis que usan las capturas de webhook. */
class FakeHookStore implements HookCaptureStore {
    private readonly lists = new Map<string, string[]>();
    lpush(key: string, value: string): Promise<number> {
        const list = this.lists.get(key) ?? [];
        list.unshift(value);
        this.lists.set(key, list);
        return Promise.resolve(list.length);
    }
    ltrim(key: string, start: number, stop: number): Promise<unknown> {
        const list = this.lists.get(key) ?? [];
        this.lists.set(key, list.slice(start, stop + 1));
        return Promise.resolve('OK');
    }
    expire(): Promise<unknown> {
        return Promise.resolve(1);
    }
    lrange(key: string, start: number, stop: number): Promise<string[]> {
        return Promise.resolve((this.lists.get(key) ?? []).slice(start, stop + 1));
    }
}

const hookStore = new FakeHookStore();
const rt = new RealtimeService();
const admin: Actor = { userId: 1, role: 'admin' };

describe('AutomationEngine (Postgres real) — modelo flexible', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let listsService: ListsService;
    let fieldsService: FieldsService;
    let recordsService: RecordsService;
    let automationsService: AutomationsService;
    let connectors: ConnectorsService;
    let ownerId: number;
    let engine: AutomationEngine;
    let mailbox: CapturingMailTransport;
    let tenantId: number;
    let listId: number;
    let f: Record<string, Field>;

    beforeAll(async () => {
        pg = await startPostgres();
        tenantDb = new TenantDb(pg.db);
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsService = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        const activity = new ActivityService(tenantDb, new ActivityRepository(), listsService);
        recordsService = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            listsService,
            fieldsService,
            rt,
            activity,
            new AutomationDispatcher(),
            new RelationsRepository(),
        );
        connectors = new ConnectorsService(tenantDb, pg.db, loadEnv({ SECRETS_KEY: 'clave-de-test-32-bytes-o-lo-que-sea' }), memoryOAuthStore(), new AuditService(tenantDb), memoryIntegrationApps());
        automationsService = new AutomationsService(pg.db, tenantDb, new AutomationsRepository(), listsService, new AutomationScheduler(), hookStore, connectors);
        mailbox = new CapturingMailTransport();
        const mail = new MailService(loadEnv(), mailbox);
        engine = new AutomationEngine(
            tenantDb,
            new AutomationsRepository(),
            new FieldsRepository(),
            new RecordsRepository(),
            new RelationsRepository(),
            mail,
            connectors,
        );

        const [t] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME' }).returning();
        tenantId = t!.id;
        // `connections.owner_user_id` tiene FK a users: el actor del spec
        // necesita existir de verdad.
        const [u] = await pg.db
            .insert(users)
            .values({ email: 'auto@test.local', passwordHash: 'x', name: 'Auto' })
            .returning();
        ownerId = u!.id;
    });

    afterAll(async () => {
        await pg?.stop();
    });

    beforeEach(async () => {
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(automationRuns).where(eq(automationRuns.tenantId, tenantId));
            await tx.delete(automations).where(eq(automations.tenantId, tenantId));
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(fields).where(eq(fields.tenantId, tenantId));
            await tx.delete(lists).where(eq(lists.tenantId, tenantId));
        });
        const list = await listsService.create(tenantId, { name: 'Deals' });
        listId = list.id;
        const defs: CreateFieldInput[] = [
            { label: 'Monto', type: 'currency', slug: 'monto' },
            {
                label: 'Estado',
                type: 'select',
                slug: 'estado',
                config: { options: [{ value: 'nueva', label: 'Nueva' }, { value: 'vip', label: 'VIP' }] },
            },
        ];
        f = {};
        for (const d of defs) f[d.slug!] = await fieldsService.create(tenantId, 'deals', d);
    });

    const key = (s: string) => `f${f[s]!.id}`;

    it('probador de webhook: arma la petición real con un registro de muestra y no explota si el destino está bloqueado', async () => {
        await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 4200, [key('estado')]: 'vip' },
        });

        const res = await automationsService.testWebhook(tenantId, 'deals', {
            config: {
                url: 'https://api.example.test/enviar',
                method: 'POST',
                content_type: 'form',
                body_params: [
                    { key: 'estado', value: '{{estado}}' },
                    { key: 'monto', value: '{{monto}}' },
                ],
                headers: [{ key: 'Authorization', value: 'Bearer tok' }],
            },
        });

        // Las variables se resolvieron contra el ÚLTIMO registro de la lista.
        expect(res.sample_record_id).not.toBeNull();
        expect(res.request.method).toBe('POST');
        expect(res.request.body).toBe('estado=vip&monto=4200');
        expect(res.request.headers['content-type']).toBe('application/x-www-form-urlencoded');
        expect(res.request.headers.authorization).toBe('Bearer tok');

        // Un destino de red interna es un RESULTADO de la prueba (con su
        // motivo), no un 500 de la app: el guard SSRF de SEC-03 sigue firme.
        const blocked = await automationsService.testWebhook(tenantId, 'deals', {
            config: { url: 'http://169.254.169.254/latest/meta-data/' },
        });
        expect(blocked.response).toBeNull();
        expect(blocked.error ?? '').toMatch(/SSRF|interna/i);
    });

    it('todas las de la empresa: con sus corridas, y pausar o activar varias (v0.1.521)', async () => {
        const overview = new AutomationOverviewService(tenantDb, automationsService);
        const other = await listsService.create(tenantId, { name: 'Tareas' });
        const mk = (list: string, name: string, extra: Record<string, unknown> = {}) =>
            automationsService.create(tenantId, list, { name, trigger_type: 'record_created', trigger_config: {}, actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }], ...extra } as never);
        const a = await mk('deals', 'Marcar VIP');
        const b = await mk('tareas', 'Avisar', { is_active: false });
        const old = new Date(Date.now() - 45 * 86_400_000);
        await withTenant(pg.db, tenantId, (tx) =>
            tx.insert(automationRuns).values([
                { tenantId, automationId: a.id, status: 'success', createdAt: old },
                { tenantId, automationId: a.id, status: 'success' },
                { tenantId, automationId: a.id, status: 'failed', error: 'No se pudo' },
            ]),
        );
        const boss = { userId: ownerId, role: 'admin' } as const;
        const all = await overview.overview(tenantId, boss);
        expect(all.lists.map((l) => l.name).sort()).toEqual(['Deals', 'Tareas']);
        expect(all.automations.find((x) => x.id === a.id)).toMatchObject({ action_types: ['update_field'], runs: 2, failed: 1, last_run: { status: 'failed', error: 'No se pudo' } });
        // La configuración (que puede traer textos y conexiones) no viaja.
        expect(JSON.stringify(all)).not.toContain('vip');
        expect(all).toMatchObject({ hidden_lists: 0, active: 1 });

        const res = await overview.setActive(tenantId, boss, { ids: [a.id, b.id, 999_999], active: false }, ownerId);
        expect(res).toEqual({ updated: [a.id], failed: [] });
        expect((await overview.overview(tenantId, boss)).active).toBe(0);
        expect((await overview.setActive(tenantId, boss, { ids: [a.id, b.id], active: true }, ownerId)).updated.sort()).toEqual([a.id, b.id].sort());

        // Quien ve la lista a medias no ve ni toca sus automatizaciones.
        await withTenant(pg.db, tenantId, (tx) => tx.update(lists).set({ settings: { permissions: { agent: { view: 'own', create: true, edit: 'own', delete: 'none' } } } }).where(eq(lists.id, other.id)));
        const agent = { userId: ownerId, role: 'agent' } as const;
        const part = await overview.overview(tenantId, agent);
        expect(part.automations.some((x) => x.id === b.id)).toBe(false);
        expect(part.hidden_lists).toBeGreaterThan(0);
        const denied = await overview.setActive(tenantId, agent, { ids: [b.id], active: false }, ownerId);
        expect(denied.updated).toEqual([]);
        expect(denied.failed[0]).toMatchObject({ id: b.id, name: 'Avisar' });
    });

    it('dos personas en la misma automatización: la versión vieja da 409 y no pisa (v0.1.525)', async () => {
        const made = await automationsService.create(tenantId, 'deals', {
            name: 'A dos manos',
            trigger_type: 'record_created',
            trigger_config: {},
            actions: [{ type: 'send_email', config: { to: 'a@ejemplo.test', subject: 'Hola', body: 'Hola' } }],
            is_active: false,
        });
        await automationsService.update(tenantId, 'deals', made.id, { name: 'De Ana', expected_updated_at: made.updated_at });
        await expect(
            automationsService.update(tenantId, 'deals', made.id, { name: 'De Luis', expected_updated_at: made.updated_at }),
        ).rejects.toMatchObject({ response: { code: 'stale_version' } });
        const now = await automationsService.get(tenantId, 'deals', made.id);
        expect(now.name).toBe('De Ana');
        const last = await automationsService.update(tenantId, 'deals', made.id, { name: 'De Luis', expected_updated_at: now.updated_at });
        expect(last.name).toBe('De Luis');
        await automationsService.remove(tenantId, 'deals', made.id);
    });

    it('update_field: deal grande (field_filters) → marca VIP; run success con log', async () => {
        await automationsService.create(tenantId, 'deals', {
            name: 'Marcar VIP',
            trigger_type: 'record_created',
            trigger_config: { field_filters: [{ field: 'monto', op: 'gte', value: 1000 }] },
            actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 5000, [key('estado')]: 'nueva' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 5000, [key('estado')]: 'nueva' },
        });

        const updated = await recordsService.get(tenantId, admin, 'deals', rec.id);
        expect(updated.data[key('estado')]).toBe('vip');

        const runs = await automationsService.runsById(tenantId, await firstAutomationId(), {});
        expect(runs.data[0]).toMatchObject({ status: 'success', record_id: rec.id });
        expect(runs.data[0]).toHaveProperty('record_title');
        expect(runs.data[0]!.actions_log.map((l) => l.action)).toContain('update_field');
    });

    it('send_email: encola el correo con merge tags resueltos', async () => {
        mailbox.sent.length = 0;
        await automationsService.create(tenantId, 'deals', {
            name: 'Avisar VIP',
            trigger_type: 'record_created',
            actions: [
                {
                    type: 'send_email',
                    config: { to: 'ventas@acme.test', subject: 'Deal {{estado}}', body: 'Monto: {{monto}}' },
                },
            ],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 5000, [key('estado')]: 'vip' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 5000, [key('estado')]: 'vip' },
        });

        expect(mailbox.sent).toHaveLength(1);
        expect(mailbox.sent[0]).toMatchObject({ to: 'ventas@acme.test', subject: 'Deal vip', text: 'Monto: 5000' });
    });

    // v0.1.150 — el usuario reportó "configuro SMTP y no envía": el fallo del
    // envío tiene que quedar ESCRITO en el historial de la automatización, que
    // es donde se lo busca. Antes se encolaba y el run decía "Encolado" aunque
    // el correo nunca saliera.
    it('send_email: si el envío falla, el run queda como fallido con el motivo', async () => {
        mailbox.sent.length = 0;
        mailbox.failWith = 'Invalid login: 535 authentication failed';
        try {
            await automationsService.create(tenantId, 'deals', {
                name: 'Avisar con SMTP roto',
                trigger_type: 'record_created',
                actions: [
                    { type: 'send_email', config: { to: 'ventas@acme.test', subject: 'X', body: 'Y' } },
                ],
            });
            const rec = await recordsService.create(tenantId, admin, 'deals', {
                data: { [key('monto')]: 1 },
            });
            await engine.process({
                tenantId,
                listId,
                recordId: rec.id,
                trigger: 'record_created',
                after: { [key('monto')]: 1 },
            });

            const runs = await automationsService.runsById(tenantId, await firstAutomationId(), {});
            expect(runs.data[0]!.status).toBe('failed');
            const entry = runs.data[0]!.actions_log.find((l) => l.action === 'send_email');
            expect(entry?.status).toBe('failed');
            expect(entry?.message).toContain('authentication failed');
        } finally {
            mailbox.failWith = null;
        }
    });

    // SEC-08: en email HTML, los valores de registro interpolados se escapan
    // (el dato puede venir de un cliente del portal / import) → no inyectan JS.
    it('send_email HTML: escapa los merge tags interpolados', async () => {
        mailbox.sent.length = 0;
        const nombre = await fieldsService.create(tenantId, 'deals', {
            label: 'Nombre',
            type: 'text',
            slug: 'nombre',
        });
        await automationsService.create(tenantId, 'deals', {
            name: 'Bienvenida HTML',
            trigger_type: 'record_created',
            actions: [
                {
                    type: 'send_email',
                    config: {
                        to: 'ventas@acme.test',
                        subject: 'Hola',
                        is_html: true,
                        body: '<p>Hola {{nombre}}</p>',
                    },
                },
            ],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [`f${nombre.id}`]: '<script>alert(1)</script>' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [`f${nombre.id}`]: '<script>alert(1)</script>' },
        });

        expect(mailbox.sent).toHaveLength(1);
        const html = mailbox.sent[0]?.html ?? '';
        expect(html).toContain('&lt;script&gt;');
        expect(html).not.toContain('<script>');
        // El template del admin sí conserva su HTML.
        expect(html).toContain('<p>Hola');
    });

    // v0.1.265 (ADR-S34) — correo DISEÑADO: tabla compatible con Outlook,
    // texto alternativo, datos del registro legibles y la firma elegida.
    it('send_email diseñado: HTML de tablas + texto plano + datos legibles + firma', async () => {
        mailbox.sent.length = 0;
        await pg.db.update(users).set({ emailSignature: '<p>Saludos,<br><strong>Auto</strong></p><script>x</script>' }).where(eq(users.id, ownerId));
        await pg.db.insert(memberships).values({ userId: ownerId, tenantId, role: 'admin' }).onConflictDoNothing();
        await pg.db
            .update(tenants)
            .set({ settings: { format: { number_format: 'dot_comma', date_format: 'dmy', time_format: 'h24' } } })
            .where(eq(tenants.id, tenantId));
        const design = {
            theme: { accent: '#15803d' },
            blocks: [
                { id: 'h', type: 'heading', text: 'Deal {{estado|label}}' },
                {
                    id: 't',
                    type: 'text',
                    doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hola <equipo>' }] }] },
                },
                { id: 'f', type: 'fields', slugs: ['monto', 'estado'] },
                { id: 'b', type: 'button', label: 'Ver', url: 'https://app.test/r/{{record.id}}' },
            ],
        };
        await automationsService.create(tenantId, 'deals', {
            name: 'Correo diseñado',
            trigger_type: 'record_created',
            actions: [
                {
                    type: 'send_email',
                    config: {
                        to: 'ventas@acme.test',
                        subject: 'Nuevo deal',
                        body_mode: 'design',
                        design,
                        include_signature: true,
                        signature_user_id: ownerId,
                    },
                },
            ],
        });
        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 1500000, [key('estado')]: 'vip' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 1500000, [key('estado')]: 'vip' },
        });

        expect(mailbox.sent).toHaveLength(1);
        const msg = mailbox.sent[0]!;
        const html = msg.html ?? '';
        expect(html).toContain('role="presentation"');
        expect(html).toContain('<!--[if mso]>');
        expect(html).toContain('Deal VIP');
        expect(html).toContain('Hola &lt;equipo&gt;');
        expect(html).toContain('USD 1.500.000,00');
        expect(html).toContain(`https://app.test/r/${rec.id}`);
        expect(html).toContain('Saludos');
        expect(html).not.toContain('<script>');
        expect(msg.text).toContain('Deal VIP');
        expect(msg.text).toContain('Monto: USD 1.500.000,00');
        expect(msg.text).toContain(`Ver: https://app.test/r/${rec.id}`);
        expect(msg.text).toContain('-- \nSaludos,\nAuto');
    });

    it('send_email: un diseño inválido se rechaza al guardar; texto + firma; la prueba va a quien prueba', async () => {
        await expect(
            automationsService.create(tenantId, 'deals', {
                name: 'Roto',
                trigger_type: 'record_created',
                actions: [{ type: 'send_email', config: { to: 'x@y.test', body_mode: 'design', design: { blocks: [{ id: 'z', type: 'nope' }] } } }],
            }),
        ).rejects.toMatchObject({ response: { code: 'invalid_email_design' } });

        await recordsService.create(tenantId, admin, 'deals', { data: { [key('monto')]: 10, [key('estado')]: 'nueva' } });
        const cfg = { to: 'x@y.test', subject: 'Estado {{estado|label}}', body: 'Hola', include_signature: true, signature_user_id: ownerId };
        const preview = await automationsService.testEmail(tenantId, 'deals', { config: cfg, send: false }, { id: ownerId, email: 'auto@test.local' });
        expect(preview).toMatchObject({ subject: 'Estado Nueva', sent_to: null, error: null });
        expect(preview.text).toContain('Hola\n\n-- \nSaludos,');

        // Una persona que no es del equipo: el correo sale igual, sin firma, y lo dice.
        const other = await automationsService.testEmail(
            tenantId,
            'deals',
            { config: { ...cfg, signature_user_id: 999999 }, send: false },
            { id: ownerId, email: 'auto@test.local' },
        );
        expect(other.signature_note).toContain('ya no es del equipo');
    });

    it('field_filters no cumplido → trigger no matchea, no corre ni loguea', async () => {
        await automationsService.create(tenantId, 'deals', {
            name: 'Sólo grandes',
            trigger_type: 'record_created',
            trigger_config: { field_filters: [{ field: 'monto', op: 'gte', value: 1000 }] },
            actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 100, [key('estado')]: 'nueva' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 100, [key('estado')]: 'nueva' },
        });

        expect((await recordsService.get(tenantId, admin, 'deals', rec.id)).data[key('estado')]).toBe('nueva');
        const runs = await automationsService.runsById(tenantId, await firstAutomationId(), {});
        expect(runs.data).toHaveLength(0);
    });

    it('condición por acción no cumplida → acción skipped (el run corre igual)', async () => {
        await automationsService.create(tenantId, 'deals', {
            name: 'Condición por acción',
            trigger_type: 'record_created',
            actions: [
                {
                    type: 'update_field',
                    config: { values: { estado: 'vip' } },
                    condition: [{ field: 'monto', op: 'gte', value: 1000 }],
                },
            ],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 100, [key('estado')]: 'nueva' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 100, [key('estado')]: 'nueva' },
        });

        expect((await recordsService.get(tenantId, admin, 'deals', rec.id)).data[key('estado')]).toBe('nueva');
        const runs = await automationsService.runsById(tenantId, await firstAutomationId(), {});
        expect(runs.data[0]!.actions_log[0]).toMatchObject({ action: 'update_field', status: 'skipped' });
    });

    it('if_else: rama then/else según condición', async () => {
        await automationsService.create(tenantId, 'deals', {
            name: 'Ramas',
            trigger_type: 'record_created',
            actions: [
                {
                    type: 'if_else',
                    config: {
                        condition: [{ field: 'monto', op: 'gte', value: 1000 }],
                        then_actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }],
                        else_actions: [{ type: 'update_field', config: { values: { estado: 'nueva' } } }],
                    },
                },
            ],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 5000, [key('estado')]: 'nueva' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 5000, [key('estado')]: 'nueva' },
        });

        expect((await recordsService.get(tenantId, admin, 'deals', rec.id)).data[key('estado')]).toBe('vip');
        const runs = await automationsService.runsById(tenantId, await firstAutomationId(), {});
        expect(runs.data[0]!.actions_log.map((l) => l.action)).toEqual(['if_else', 'update_field']);
    });

    it('create_record: la automatización crea un registro en otra lista', async () => {
        const tareas = await listsService.create(tenantId, { name: 'Tareas' });
        const titulo = await fieldsService.create(tenantId, 'tareas', { label: 'Titulo', type: 'text', slug: 'titulo' });

        await automationsService.create(tenantId, 'deals', {
            name: 'Crear tarea de follow-up',
            trigger_type: 'record_created',
            actions: [
                { type: 'create_record', config: { target_list: tareas.id, values: { [`f${titulo.id}`]: 'Follow-up' } } },
            ],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', { data: { [key('monto')]: 10 } });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_created',
            after: { [key('monto')]: 10 },
        });

        const tareasRecords = await recordsService.list(tenantId, admin, 'tareas', { limit: 50, sort_dir: 'asc' });
        expect(tareasRecords.data).toHaveLength(1);
        expect(tareasRecords.data[0]!.data[`f${titulo.id}`]).toBe('Follow-up');
    });


    // SEC-31 (v0.1.228): la lista destino tiene que ser de la empresa.
    it('create_record: una lista destino de OTRA empresa falla con el motivo y no crea nada', async () => {
        const [other] = await pg.db.insert(tenants).values({ slug: 'otra-sec31', name: 'Otra' }).returning();
        const [ajena] = await withTenant(pg.db, other!.id, (tx) =>
            tx.insert(lists).values({ tenantId: other!.id, name: 'Ajena', slug: 'ajena' }).returning(),
        );
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Crear en lista ajena',
            trigger_type: 'record_created',
            actions: [{ type: 'create_record', config: { target_list: ajena!.id, values: {} } }],
        });
        const rec = await recordsService.create(tenantId, admin, 'deals', { data: { [key('monto')]: 10 } });
        await engine.process({ tenantId, listId, recordId: rec.id, trigger: 'record_created', after: { [key('monto')]: 10 } });

        const inAjena = await pg.db.select().from(records).where(eq(records.listId, ajena!.id));
        expect(inAjena).toHaveLength(0);
        const runs = await automationsService.runsById(tenantId, auto.id, {});
        expect(JSON.stringify(runs.data[0]!.actions_log)).toContain('no existe en esta empresa');
    });

    it('una automatización sólo se lee, cambia o borra desde SU lista', async () => {
        await listsService.create(tenantId, { name: 'Otra lista' });
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'De deals',
            trigger_type: 'record_created',
            actions: [],
        });
        await expect(automationsService.get(tenantId, 'otra-lista', auto.id)).rejects.toThrow();
        await expect(automationsService.update(tenantId, 'otra-lista', auto.id, { name: 'X' })).rejects.toThrow();
        await expect(automationsService.remove(tenantId, 'otra-lista', auto.id)).rejects.toThrow();
        expect((await automationsService.get(tenantId, 'deals', auto.id)).name).toBe('De deals');
    });

    /**
     * v0.1.198 (ADR-S22 fase 2) — acción con NOMBRE de un conector, por el
     * MISMO camino que ejecuta el motor: el probador compila la acción, le
     * inyecta la credencial de la conexión y arma la petición. Es la prueba de
     * que definir la acción una vez alcanza para usarla desde una
     * automatización sin volver a escribir URL, método ni cabeceras.
     */
    it('v0.1.198 — acción con nombre de un conector: compila y lleva la credencial', async () => {
        await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 990, [key('estado')]: 'vip' },
        });
        const conn = await connectors.create(tenantId, ownerId, 'admin', {
            provider: 'http',
            name: 'Gateway WhatsApp',
            base_url: 'https://was.example.test/api',
            auth_type: 'body',
            auth_key: 'secret',
            headers: [],
            query_params: [],
            visibility: 'workspace',
            token: 'clave-del-gateway',
            actions: [
                {
                    key: 'enviar_whatsapp',
                    label: 'Enviar WhatsApp',
                    description: '',
                    method: 'POST',
                    path: '/send',
                    content_type: 'form',
                    params: [
                        { key: 'recipient', label: 'Destinatario', type: 'text', location: 'body', required: true, help: '', default: '', options: [] },
                        { key: 'message', label: 'Mensaje', type: 'long_text', location: 'body', required: true, help: '', default: '', options: [] },
                        { key: 'nota', label: 'Nota', type: 'text', location: 'body', required: false, help: '', default: '', options: [] },
                    ],
                    body_template: '',
                },
            ],
        });

        const res = await automationsService.testWebhook(tenantId, 'deals', {
            config: {
                connection_id: conn.id,
                action_key: 'enviar_whatsapp',
                values: { recipient: '+573001112233', message: 'Estado {{estado}} por {{monto}}' },
            },
        });
        // La ruta se resolvió contra la base de la conexión…
        expect(res.request.url).toBe('https://was.example.test/api/send');
        expect(res.request.method).toBe('POST');
        // …la credencial viaja (enmascarada al MOSTRARLA, no al enviarla)…
        expect(res.request.body).toContain('secret=');
        expect(res.request.body).not.toContain('clave-del-gateway');
        // …los merge tags se resolvieron contra el registro de muestra…
        expect(res.request.body).toContain(encodeURIComponent('Estado vip por 990'));
        // …y el opcional vacío NO viaja.
        expect(res.request.body).not.toContain('nota=');

        // Un obligatorio sin valor NO manda la petición: lo dice y se planta.
        const incomplete = await automationsService.testWebhook(tenantId, 'deals', {
            config: { connection_id: conn.id, action_key: 'enviar_whatsapp', values: { message: 'Hola' } },
        });
        expect(incomplete.error).toContain('Destinatario');
        expect(incomplete.request.url).toBe('');

        // Una clave que ya no existe se reporta con el nombre de la conexión,
        // en vez de ejecutar otra acción en silencio.
        const gone = await automationsService.testWebhook(tenantId, 'deals', {
            config: { connection_id: conn.id, action_key: 'enviar_sms', values: {} },
        });
        expect(gone.error).toContain('Gateway WhatsApp');
    });

    it('v0.1.110 — incoming_webhook: token al guardar, payload en condiciones/merge tags y create_record', async () => {
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Alta por formulario externo',
            trigger_type: 'incoming_webhook',
            trigger_config: { field_filters: [{ field: 'monto', op: 'gte', value: 1000 }] },
            actions: [
                {
                    type: 'create_record',
                    config: {
                        target_list: listId,
                        // monto: slug del payload; nota: mezcla payload.* y slug
                        values: { monto: '{{monto}}', estado: 'nueva' },
                    },
                },
            ],
        });

        // El token se genera al crear y queda en el trigger_config + el mapeo.
        const token = (auto.trigger_config as { webhook_token?: string }).webhook_token;
        expect(typeof token).toBe('string');
        expect((token ?? '').length).toBeGreaterThanOrEqual(16);
        const hook = await automationsService.resolveHookToken(token!);
        expect(hook).toMatchObject({ tenantId, automationId: auto.id });
        expect(await automationsService.resolveHookToken('tok_inexistente_123456')).toBeNull();

        // Payload que CUMPLE el filtro → crea el registro con el monto.
        await engine.runWebhook(tenantId, auto.id, { monto: 2500, extra: { origen: 'landing' } });
        // Payload que NO cumple → ni run ni registro.
        await engine.runWebhook(tenantId, auto.id, { monto: 10 });

        const recs = await recordsService.list(tenantId, admin, 'deals', { limit: 50, sort_dir: 'asc' });
        expect(recs.data).toHaveLength(1);
        expect(recs.data[0]!.data[key('monto')]).toBe(2500);
        expect(recs.data[0]!.data[key('estado')]).toBe('nueva');

        const runs = await automationsService.runsById(tenantId, auto.id, {});
        expect(runs.data).toHaveLength(1);
        expect(runs.data[0]!.status).toBe('success');

        // v0.1.111 — capturas de prueba: lo que llega al hook queda visible
        // para el panel "Probar" del editor (más reciente primero, cap 5).
        for (let i = 0; i < 7; i++) {
            await automationsService.captureHookPayload(tenantId, auto.id, { n: i, anidado: { email: `a${i}@x.com` } });
        }
        const caps = await automationsService.hookCaptures(tenantId, auto.id);
        expect(caps).toHaveLength(5); // recorte a las últimas 5
        expect(caps[0]!.payload).toMatchObject({ n: 6, anidado: { email: 'a6@x.com' } });
        expect(typeof caps[0]!.received_at).toBe('string');
        // Automatización ajena/inexistente → 404 (no filtra capturas de otros).
        await expect(automationsService.hookCaptures(tenantId, 999999)).rejects.toThrow();

        // Guardar de nuevo CONSERVANDO el token no rota la URL…
        const updated = await automationsService.update(tenantId, 'deals', auto.id, {
            trigger_config: { webhook_token: token },
        });
        expect((updated.trigger_config as { webhook_token?: string }).webhook_token).toBe(token);
        // …y guardar SIN token (regenerar) crea uno nuevo y revoca el viejo.
        const rotated = await automationsService.update(tenantId, 'deals', auto.id, {
            trigger_config: {},
        });
        const newToken = (rotated.trigger_config as { webhook_token?: string }).webhook_token;
        expect(newToken).toBeDefined();
        expect(newToken).not.toBe(token);
        expect(await automationsService.resolveHookToken(token!)).toBeNull();
        expect(await automationsService.resolveHookToken(newToken!)).toMatchObject({ automationId: auto.id });
    });

    it('SEC-34 — empresa en solo-lectura: el webhook entrante no corre y el token lo informa', async () => {
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Alta por formulario (impaga)',
            trigger_type: 'incoming_webhook',
            trigger_config: {},
            actions: [{ type: 'create_record', config: { target_list: listId, values: { monto: '{{monto}}' } } }],
        });
        const token = (auto.trigger_config as { webhook_token?: string }).webhook_token!;
        expect(await automationsService.resolveHookToken(token)).toMatchObject({ readOnly: false });

        await pg.db.update(tenants).set({ status: 'past_due' }).where(eq(tenants.id, tenantId));
        try {
            expect(await automationsService.resolveHookToken(token)).toMatchObject({ readOnly: true });
            // Aunque el job ya estuviera en la cola, el motor no corre nada.
            await engine.runWebhook(tenantId, auto.id, { monto: 5000 });
            const recs = await recordsService.list(tenantId, admin, 'deals', { limit: 50, sort_dir: 'asc' });
            expect(recs.data).toHaveLength(0);
            expect((await automationsService.runsById(tenantId, auto.id, {})).data).toHaveLength(0);
        } finally {
            await pg.db.update(tenants).set({ status: 'active' }).where(eq(tenants.id, tenantId));
        }
        // Al volver a estar al día, vuelve a correr.
        await engine.runWebhook(tenantId, auto.id, { monto: 5000 });
        expect((await recordsService.list(tenantId, admin, 'deals', { limit: 50, sort_dir: 'asc' })).data).toHaveLength(1);
    });

    it('condición por acción en shape {slug,op,value} (lo que emite el ConditionEditor): guarda y filtra', async () => {
        // El schema rechazaba `slug` (exigía `field`) → "Datos inválidos" al
        // guardar cualquier condición desde la UI, aunque el evaluador acepta
        // ambos desde siempre. Regresión en la capa Zod (el pipe del
        // controller): el shape de la UI debe parsear.
        const { createAutomationSchema } = await import('@imagina-base/shared');
        expect(
            createAutomationSchema.safeParse({
                name: 'x',
                trigger_type: 'record_created',
                actions: [
                    { type: 'update_field', config: {}, condition: [{ slug: 'monto', op: 'gte', value: 1 }] },
                ],
            }).success,
        ).toBe(true);
        // Sin campo alguno → sigue rechazando.
        expect(
            createAutomationSchema.safeParse({
                name: 'x',
                trigger_type: 'record_created',
                actions: [{ type: 'update_field', config: {}, condition: [{ op: 'eq', value: 1 }] }],
            }).success,
        ).toBe(false);

        await automationsService.create(tenantId, 'deals', {
            name: 'Marcar VIP solo grandes',
            trigger_type: 'record_created',
            actions: [
                {
                    type: 'update_field',
                    config: { values: { estado: 'vip' } },
                    condition: [{ slug: 'monto', op: 'gte', value: 1000 }],
                },
            ],
        });

        // Deal chico: la condición NO cumple → el campo queda igual.
        const chico = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 100, [key('estado')]: 'nueva' },
        });
        await engine.process({
            tenantId, listId, recordId: chico.id, trigger: 'record_created',
            after: { [key('monto')]: 100, [key('estado')]: 'nueva' },
        });
        expect((await recordsService.get(tenantId, admin, 'deals', chico.id)).data[key('estado')]).toBe('nueva');

        // Deal grande: cumple → vip.
        const grande = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 5000, [key('estado')]: 'nueva' },
        });
        await engine.process({
            tenantId, listId, recordId: grande.id, trigger: 'record_created',
            after: { [key('monto')]: 5000, [key('estado')]: 'nueva' },
        });
        expect((await recordsService.get(tenantId, admin, 'deals', grande.id)).data[key('estado')]).toBe('vip');
    });

    it('create_record cross-list: slugs del DESTINO, coerción por validador, relation al trigger y skip tolerante', async () => {
        // Lista Facturas: cliente (texto), monto (currency), estado (select),
        // deal (relation → Deals). El caso de uso de facturación recurrente.
        await listsService.create(tenantId, { name: 'Facturas' });
        const cliente = await fieldsService.create(tenantId, 'facturas', { label: 'Cliente', type: 'text', slug: 'cliente' });
        const monto = await fieldsService.create(tenantId, 'facturas', { label: 'Monto', type: 'currency', slug: 'monto' });
        const estadoF = await fieldsService.create(tenantId, 'facturas', {
            label: 'Estado',
            type: 'select',
            slug: 'estado',
            config: { options: [{ value: 'pendiente', label: 'Pendiente' }, { value: 'pagada', label: 'Pagada' }] },
        });
        const dealRel = await fieldsService.create(tenantId, 'facturas', {
            label: 'Deal',
            type: 'relation',
            slug: 'deal',
            config: { target_list_id: listId },
        });
        const nota = await fieldsService.create(tenantId, 'facturas', { label: 'Nota', type: 'text', slug: 'nota' });

        await automationsService.create(tenantId, 'deals', {
            name: 'Generar factura',
            trigger_type: 'record_updated',
            actions: [
                {
                    type: 'create_record',
                    config: {
                        target_list: (await listsService.get(tenantId, 'facturas')).id,
                        values: {
                            // Slugs de la lista DESTINO (no f{id}) + merge tags del trigger.
                            cliente: 'Deal {{estado}}',
                            monto: '{{monto}}', // merge tag → string "5000" → coerción a número
                            estado: 'pendiente',
                            deal: '{{record.id}}', // relation → vínculo al record del trigger
                            inexistente: 'x', // campo que no existe → skip con nota
                            // {{before.slug}} = valor previo al cambio (el "período"
                            // en facturación recurrente); {{date.today}} = día del disparo.
                            nota: 'Antes: {{before.monto}} | Hoy: {{date.today}}',
                        },
                    },
                },
            ],
        });

        const rec = await recordsService.create(tenantId, admin, 'deals', {
            data: { [key('monto')]: 5000, [key('estado')]: 'vip' },
        });
        await engine.process({
            tenantId,
            listId,
            recordId: rec.id,
            trigger: 'record_updated',
            before: { [key('monto')]: 4000, [key('estado')]: 'vip' },
            after: { [key('monto')]: 5000, [key('estado')]: 'vip' },
        });

        const facturas = await recordsService.list(tenantId, admin, 'facturas', { limit: 10, sort_dir: 'asc' });
        expect(facturas.data).toHaveLength(1);
        const factura = facturas.data[0]!;
        expect(factura.data[`f${cliente.id}`]).toBe('Deal vip');
        expect(factura.data[`f${monto.id}`]).toBe(5000); // número real, no string
        expect(factura.data[`f${estadoF.id}`]).toBe('pendiente');
        expect(factura.data[`f${dealRel.id}`]).toBeUndefined(); // relation NO vive en el JSONB
        expect(factura.relations?.[`f${dealRel.id}`]).toEqual([rec.id]); // vínculo real
        const hoy = new Date().toISOString().slice(0, 10);
        expect(factura.data[`f${nota.id}`]).toBe(`Antes: 4000 | Hoy: ${hoy}`);
        const runs = await automationsService.runsById(tenantId, await firstAutomationId(), {});
        expect(runs.data[0]!.status).toBe('success');
        expect(runs.data[0]!.actions_log[0]!.message).toContain('inexistente');
    });

    it('scheduled: runScheduled ejecuta acciones sin record (create_record)', async () => {
        const tareas = await listsService.create(tenantId, { name: 'Diario' });
        const titulo = await fieldsService.create(tenantId, 'diario', { label: 'T', type: 'text', slug: 't' });
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Resumen diario',
            trigger_type: 'scheduled',
            trigger_config: { cron: '0 9 * * *' },
            actions: [{ type: 'create_record', config: { target_list: tareas.id, values: { [`f${titulo.id}`]: 'Resumen' } } }],
        });

        await engine.runScheduled(tenantId, auto.id);

        const diario = await recordsService.list(tenantId, admin, 'diario', { limit: 10, sort_dir: 'asc' });
        expect(diario.data).toHaveLength(1);
        const runs = await automationsService.runsById(tenantId, auto.id, {});
        expect(runs.data[0]).toMatchObject({ status: 'success', record_id: null });
    });

    it('v0.1.221 — bulk_edit: se encola, edita lo que coincide, queda en el historial y no re-dispara automatizaciones', async () => {
        // Cola falsa: lo que el motor encola y lo que la edición despacharía.
        const jobs: Array<{ name: string; data: unknown }> = [];
        const queue = { add: (name: string, data: unknown) => (jobs.push({ name, data }), Promise.resolve()) };
        const dispatcher = new AutomationDispatcher();
        dispatcher.setQueue(queue as never);
        const eng = new AutomationEngine(
            tenantDb,
            new AutomationsRepository(),
            new FieldsRepository(),
            new RecordsRepository(),
            new RelationsRepository(),
            new MailService(loadEnv(), new CapturingMailTransport()),
            connectors,
            undefined,
            dispatcher,
        );
        // Las ediciones de la acción pasan por un RecordsService cuyo dispatcher
        // también va a la cola falsa: así se ve si re-dispararía algo.
        const recs = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            listsService,
            fieldsService,
            rt,
            new ActivityService(tenantDb, new ActivityRepository(), listsService),
            dispatcher,
            new RelationsRepository(),
        );
        const history = new BulkHistoryService(tenantDb, listsService, recs, rt, new AuditService(tenantDb));
        const bulk = new BulkEditService(recs, rt, history);
        const runner = new AutomationBulkRunner({ get: () => bulk } as never, tenantDb, new AutomationsRepository());

        const a = await recordsService.create(tenantId, admin, 'deals', { data: { [key('monto')]: 1000, [key('estado')]: 'nueva' } });
        const b = await recordsService.create(tenantId, admin, 'deals', { data: { [key('monto')]: 2000, [key('estado')]: 'nueva' } });
        const c = await recordsService.create(tenantId, admin, 'deals', { data: { [key('monto')]: 3000, [key('estado')]: 'vip' } });
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Subir nuevas',
            trigger_type: 'scheduled',
            trigger_config: { cron: '0 9 * * 1' },
            actions: [
                {
                    type: 'bulk_edit',
                    config: {
                        filter_tree: {
                            type: 'group',
                            logic: 'and',
                            children: [{ type: 'condition', field_id: f.estado!.id, op: 'eq', value: 'nueva' }],
                        },
                        operations: [{ op: 'percent', field_id: f.monto!.id, percent: 10 }],
                    },
                },
            ],
        });

        await eng.runScheduled(tenantId, auto.id);
        const job = jobs.find((j) => j.name === 'bulk-edit');
        expect(job).toBeTruthy();
        const runs1 = await automationsService.runsById(tenantId, auto.id, {});
        expect(runs1.data[0]!.actions_log[0]).toMatchObject({ action: 'bulk_edit', status: 'success' });
        expect(runs1.data[0]!.actions_log[0]!.message).toMatch(/en curso/);

        jobs.length = 0;
        const entry = await runner.run(job!.data as BulkEditJob);
        expect(entry).toMatchObject({ status: 'success' });
        expect(entry.message).toMatch(/Cambió 2 de 2/);
        expect((await recordsService.get(tenantId, admin, 'deals', a.id)).data[key('monto')]).toBe(1100);
        expect((await recordsService.get(tenantId, admin, 'deals', b.id)).data[key('monto')]).toBe(2200);
        expect((await recordsService.get(tenantId, admin, 'deals', c.id)).data[key('monto')]).toBe(3000);
        // Los cambios de la acción no dispararon automatizaciones.
        expect(jobs.filter((j) => j.name === 'event' && (j.data as TriggerEvent).trigger === 'record_updated')).toHaveLength(0);

        // Corrida propia con el resultado, y la edición en el historial, sin autor y deshacible por un admin.
        const runs2 = await automationsService.runsById(tenantId, auto.id, {});
        expect(runs2.data).toHaveLength(2);
        const log = await history.list(tenantId, admin, 'deals');
        expect(log[0]).toMatchObject({ kind: 'records', user_id: null, item_count: 2, can_revert: true });
        expect(log[0]!.summary).toMatch(/^Automatización «Subir nuevas»: /);
        const agentView = await history.list(tenantId, { userId: admin.userId, role: 'agent' }, 'deals');
        expect(agentView[0]!.can_revert).toBe(false);
        const rev = await history.revertPreview(tenantId, admin, 'deals', log[0]!.id);
        await history.revertApply(tenantId, admin, 'deals', log[0]!.id, rev.item_ids, false);
        expect((await recordsService.get(tenantId, admin, 'deals', a.id)).data[key('monto')]).toBe(1000);

        // Una configuración rota falla con motivo, sin encolar nada.
        const broken = await automationsService.create(tenantId, 'deals', {
            name: 'Rota',
            trigger_type: 'scheduled',
            trigger_config: { cron: '0 9 * * 1' },
            actions: [{ type: 'bulk_edit', config: { operations: [{ op: 'percent', field_id: f.monto!.id }] } }],
        });
        await eng.runScheduled(tenantId, broken.id);
        const runs3 = await automationsService.runsById(tenantId, broken.id, {});
        expect(runs3.data[0]).toMatchObject({ status: 'failed' });
        expect(jobs.filter((j) => j.name === 'bulk-edit')).toHaveLength(0);
    });

    it('v0.1.221 — scheduled: el horario que guarda el editor (frecuencia + hora + zona) se registra de verdad', async () => {
        const upserts: Array<{ id: string; repeat: Record<string, unknown> }> = [];
        const queue = {
            upsertJobScheduler: (id: string, repeat: Record<string, unknown>) => (upserts.push({ id, repeat }), Promise.resolve()),
            removeJobScheduler: () => Promise.resolve(true),
            add: () => Promise.resolve(),
        };
        const scheduler = new AutomationScheduler();
        scheduler.setQueue(queue as never);
        const svc = new AutomationsService(pg.db, tenantDb, new AutomationsRepository(), listsService, scheduler, hookStore, connectors);
        // Lo que guarda el editor: SIN cron (antes el scheduler sólo leía `cron` y no registraba nada).
        const auto = await svc.create(tenantId, 'deals', {
            name: 'Lunes',
            trigger_type: 'scheduled',
            trigger_config: { frequency: 'weekly', weekday: 1, hour: 7, minute: 30, tz: 'America/Bogota' },
            actions: [{ type: 'update_field', config: { values: { nota: 'x' } } }],
        });
        expect(upserts.at(-1)).toEqual({ id: `sched:${auto.id}`, repeat: { pattern: '30 7 * * 1', tz: 'America/Bogota' } });
        // Una zona inválida no rompe: corre en UTC (explícito desde v0.1.263,
        // no la hora del servidor).
        await svc.update(tenantId, 'deals', auto.id, { trigger_config: { frequency: 'daily', tz: 'Marte/Olimpo' } });
        expect(upserts.at(-1)!.repeat).toEqual({ pattern: '0 9 * * *', tz: 'UTC' });
        // El resync de arranque re-registra las activas de todas las empresas.
        upserts.length = 0;
        expect(await svc.resyncSchedules()).toBeGreaterThanOrEqual(1);
        expect(upserts.some((u) => u.id === `sched:${auto.id}`)).toBe(true);
        // «Ejecutar ahora»: sólo para programadas.
        expect(await svc.runNow(tenantId, 'deals', auto.id)).toEqual({ queued: true });
        const other = await svc.create(tenantId, 'deals', { name: 'Alta', trigger_type: 'record_created', actions: [{ type: 'update_field', config: { values: { nota: 'x' } } }] });
        await expect(svc.runNow(tenantId, 'deals', other.id)).rejects.toThrow(/horario/);
    });

    it('due_date_reached: dispara para records vencidos y no re-dispara (dedup por runs)', async () => {
        const vence = await fieldsService.create(tenantId, 'deals', { label: 'Vence', type: 'datetime', slug: 'vence' });
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Marcar vencidos',
            trigger_type: 'due_date_reached',
            // `include_past`: fechas anteriores al alta de la automatización
            // (por defecto, una automatización nueva no dispara por el pasado).
            trigger_config: { field_id: vence.id, offset_minutes: 0, include_past: true },
            actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }],
        });

        const past = await recordsService.create(tenantId, admin, 'deals', {
            data: { [`f${vence.id}`]: '2020-01-01T00:00:00.000Z', [key('estado')]: 'nueva' },
        });
        const future = await recordsService.create(tenantId, admin, 'deals', {
            data: { [`f${vence.id}`]: '2999-01-01T00:00:00.000Z', [key('estado')]: 'nueva' },
        });

        await engine.runDueDate(tenantId, auto.id);
        expect((await recordsService.get(tenantId, admin, 'deals', past.id)).data[key('estado')]).toBe('vip');
        expect((await recordsService.get(tenantId, admin, 'deals', future.id)).data[key('estado')]).toBe('nueva');

        await engine.runDueDate(tenantId, auto.id);
        const runs = await automationsService.runsById(tenantId, auto.id, {});
        expect(runs.data.filter((r) => r.record_id === past.id)).toHaveLength(1);
    });

    it('due_date_reached: acepta due_field (la clave de la UI) y evalúa field_filters al disparar', async () => {
        const vence = await fieldsService.create(tenantId, 'deals', { label: 'Emitida', type: 'datetime', slug: 'emitida' });
        // Recordatorio a los 20 días SI sigue "nueva" (la secuencia de mora
        // del caso de facturación). Config EXACTA que emite la UI:
        // due_field por slug + offset positivo + field_filters.
        const auto = await automationsService.create(tenantId, 'deals', {
            name: 'Recordatorio 20d impagas',
            trigger_type: 'due_date_reached',
            trigger_config: {
                due_field: 'emitida',
                offset_minutes: 20 * 1440,
                include_past: true,
                field_filters: [{ slug: 'estado', op: 'eq', value: 'nueva' }],
            },
            actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }],
        });

        // Emitida hace 30 días y sigue "nueva" → dispara.
        const impaga = await recordsService.create(tenantId, admin, 'deals', {
            data: { [`f${vence.id}`]: '2020-01-01T00:00:00.000Z', [key('estado')]: 'nueva' },
        });
        // Emitida hace 30 días pero ya "vip" (≈pagada) → NO dispara y NO
        // registra run (si vuelve a cumplir más adelante, dispararía).
        const pagada = await recordsService.create(tenantId, admin, 'deals', {
            data: { [`f${vence.id}`]: '2020-01-01T00:00:00.000Z', [key('estado')]: 'vip' },
        });
        // Emitida hace poco (< 20 días) → fuera de la ventana.
        const reciente = await recordsService.create(tenantId, admin, 'deals', {
            data: { [`f${vence.id}`]: '2999-01-01T00:00:00.000Z', [key('estado')]: 'nueva' },
        });

        await engine.runDueDate(tenantId, auto.id);
        const runs = await automationsService.runsById(tenantId, auto.id, {});
        expect(runs.data.map((r) => r.record_id)).toEqual([impaga.id]);
        expect((await recordsService.get(tenantId, admin, 'deals', pagada.id)).data[key('estado')]).toBe('vip');
        expect((await recordsService.get(tenantId, admin, 'deals', reciente.id)).data[key('estado')]).toBe('nueva');
    });

    async function firstAutomationId(): Promise<number> {
        const list = await automationsService.list(tenantId, 'deals');
        return list[0]!.id;
    }

    it('carpetas (v0.1.411): mover, crear vacías, renombrar, ordenar y borrar sin tocar la automatización', async () => {
        const mk = (name: string) =>
            automationsService.create(tenantId, 'deals', {
                name,
                trigger_type: 'record_created',
                actions: [{ type: 'update_field', config: { values: { estado: 'vip' } } }],
            });
        const a = await mk('Avisar al vendedor');
        const b = await mk('Marcar VIP');
        const c = await mk('Bienvenida');
        const before = (await automationsService.get(tenantId, 'deals', a.id)).updated_at;
        const versionsBefore = (await automationsService.versions(tenantId, 'deals', a.id)).length;

        let res = await automationsService.moveToFolder(tenantId, 'deals', { ids: [a.id, b.id], folder: '  Ventas ' });
        expect(res).toEqual({ folders: ['Ventas'], moved: 2 });
        res = { ...(await automationsService.folderOp(tenantId, 'deals', { op: 'create', name: 'Cobros' })), moved: 0 };
        expect(res.folders).toEqual(['Ventas', 'Cobros']);
        await expect(automationsService.folderOp(tenantId, 'deals', { op: 'create', name: 'cobros' })).rejects.toMatchObject({ response: { code: 'folder_exists' } });

        // Mover a «cobros» usa la carpeta que ya existe (con su escritura).
        await automationsService.moveToFolder(tenantId, 'deals', { ids: [c.id], folder: 'cobros' });
        const listed = await automationsService.list(tenantId, 'deals');
        expect(Object.fromEntries(listed.map((x) => [x.name, x.folder]))).toEqual({
            'Avisar al vendedor': 'Ventas',
            'Marcar VIP': 'Ventas',
            Bienvenida: 'Cobros',
        });
        // Organizar no es editar: ni «última modificación» ni versión nueva.
        expect((await automationsService.get(tenantId, 'deals', a.id)).updated_at).toBe(before);
        expect((await automationsService.versions(tenantId, 'deals', a.id)).length).toBe(versionsBefore);

        // Renombrar (sin importar mayúsculas) arrastra a sus automatizaciones; no puede chocar con otra.
        expect((await automationsService.folderOp(tenantId, 'deals', { op: 'rename', name: 'ventas', to: 'Comercial' })).folders).toEqual(['Comercial', 'Cobros']);
        expect((await automationsService.get(tenantId, 'deals', b.id)).folder).toBe('Comercial');
        await expect(
            automationsService.folderOp(tenantId, 'deals', { op: 'rename', name: 'Comercial', to: 'COBROS' }),
        ).rejects.toMatchObject({ response: { code: 'folder_exists' } });

        expect((await automationsService.folderOp(tenantId, 'deals', { op: 'reorder', order: ['cobros', 'nada'] })).folders).toEqual(['Cobros', 'Comercial']);

        // La copia queda en la misma carpeta.
        const copy = await automationsService.duplicate(tenantId, 'deals', b.id, null);
        expect(copy.folder).toBe('Comercial');

        // Borrar la carpeta deja sus automatizaciones sin carpeta (no las borra).
        expect((await automationsService.folderOp(tenantId, 'deals', { op: 'delete', name: 'Comercial' })).folders).toEqual(['Cobros']);
        const after = await automationsService.list(tenantId, 'deals');
        expect(after.length).toBe(4);
        expect(after.filter((x) => x.folder === null).map((x) => x.name).sort()).toEqual(['Avisar al vendedor', 'Marcar VIP', 'Marcar VIP (copia)']);
        await expect(automationsService.folderOp(tenantId, 'deals', { op: 'delete', name: 'Comercial' })).rejects.toMatchObject({ response: { code: 'folder_not_found' } });

        // Otra lista no puede mover las de ésta.
        await listsService.create(tenantId, { name: 'Otra' });
        expect((await automationsService.moveToFolder(tenantId, 'otra', { ids: [a.id], folder: 'X' })).moved).toBe(0);
        expect((await automationsService.get(tenantId, 'deals', a.id)).folder).toBeNull();
        // La configuración de la lista conserva sus otras claves.
        const [row] = await withTenant(pg.db, tenantId, (tx) => tx.select().from(lists).where(eq(lists.id, listId)));
        expect((row!.settings as Record<string, unknown>).automation_folders).toEqual(['Cobros']);
    });
});
