import { NotFoundException } from '@nestjs/common';
import {
    LIST_FEATURES_BASE,
    SYSTEM_AUTOMATION_TEMPLATES,
    collectAutomationSlugs,
    readListFeatures,
    collectFieldTokens,
    remapAutomationSlugs,
    resolveFieldRefs,
    resolveListRefs,
    tokenizeFieldRefs,
    tokenizeListRefs,
} from '@imagina-base/shared';
import { DashboardsService } from '../src/dashboards/dashboards.service';
import { AutomationTemplatesService } from '../src/templates/automation-templates.service';
import { DashboardTemplatesService } from '../src/templates/dashboard-templates.service';
import { SYSTEM_DASHBOARD_TEMPLATES } from '../src/templates/system-dashboards';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../src/audit/audit.service';
import { AutomationScheduler } from '../src/automations/automation-scheduler.service';
import { AutomationsRepository } from '../src/automations/automations.repository';
import { AutomationsService, type HookCaptureStore } from '../src/automations/automations.service';
import { BillingService } from '../src/billing/billing.service';
import { PlansService } from '../src/billing/plans.service';
import { ConnectorsService } from '../src/connectors/connectors.service';
import { loadEnv } from '../src/config/env';
import { automationHooks, bookingPages, fields as fieldsTable, memberships, recordChecklistItems, recordChecklists, records, relations, tenants, users } from '../src/db/schema';
import { NO_HOLIDAYS } from './helpers/no-holidays';
import { BookingAvailabilityService } from '../src/booking/booking-availability.service';
import { BookingService } from '../src/booking/booking.service';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { EmailQuotaService } from '../src/mail/email-quota.service';
import { TenantSmtpService } from '../src/mail/tenant-smtp.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { ChecklistsRepository } from '../src/checklists/checklists.repository';
import { ChecklistsService } from '../src/checklists/checklists.service';
import { RecordTemplatesService } from '../src/record-templates/record-templates.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { BlueprintService } from '../src/templates/blueprint.service';
import { SYSTEM_TEMPLATES } from '../src/templates/system-catalog';
import { TemplatesService } from '../src/templates/templates.service';
import { ViewsRepository } from '../src/views/views.repository';
import { ViewsService } from '../src/views/views.service';
import { startPostgres, type TestPg } from './helpers/containers';
import { memoryIntegrationApps, memoryOAuthStore } from './helpers/oauth-store';

class FakeHookStore implements HookCaptureStore {
    lpush(): Promise<number> {
        return Promise.resolve(1);
    }
    ltrim(): Promise<unknown> {
        return Promise.resolve('OK');
    }
    expire(): Promise<unknown> {
        return Promise.resolve(1);
    }
    lrange(): Promise<string[]> {
        return Promise.resolve([]);
    }
}

const rt = new RealtimeService();

describe('Tokens del blueprint (puros)', () => {
    it('id ↔ slug en cualquier clave *_field_id / *_field_ids / inputs', () => {
        const idToSlug = new Map([[10, 'estado'], [11, 'monto']]);
        const cfg = {
            title_field_id: 10,
            sort: [{ field_id: 11, dir: 'asc' }],
            kanban_meta_field_ids: [10, 11, 99],
            inputs: [10, 11],
            other_id: 10,
        };
        const tokens = tokenizeFieldRefs(cfg, idToSlug, ['inputs']) as Record<string, unknown>;
        expect(tokens.title_field_id).toEqual({ $field: 'estado' });
        expect(tokens.sort).toEqual([{ field_id: { $field: 'monto' }, dir: 'asc' }]);
        // 99 no está en el mapa: se conserva (puede ser de otra lista).
        expect(tokens.kanban_meta_field_ids).toEqual([{ $field: 'estado' }, { $field: 'monto' }, 99]);
        expect(tokens.inputs).toEqual([{ $field: 'estado' }, { $field: 'monto' }]);
        // Una clave que no termina en field_id no se toca.
        expect(tokens.other_id).toBe(10);

        const back = resolveFieldRefs(tokens, new Map([['estado', 20], ['monto', 21]])) as Record<string, unknown>;
        expect(back.title_field_id).toBe(20);
        expect(back.kanban_meta_field_ids).toEqual([20, 21, 99]);
        // Un slug que no existe en el destino se descarta, no queda roto.
        const broken = resolveFieldRefs({ title_field_id: { $field: 'nope' }, ids: [{ $field: 'nope' }, 5] }, new Map());
        expect(broken).toEqual({ title_field_id: null, ids: [5] });

        // v0.1.297 — kanban para ventas: los ids nuevos de la config siguen la convención.
        const kanban = tokenizeFieldRefs(
            { kanban_value_field_id: 11, kanban_lane_field_id: 10, kanban_move_rules: [{ column: 'perdido', required_field_ids: [11] }] },
            idToSlug,
        );
        expect(kanban).toEqual({
            kanban_value_field_id: { $field: 'monto' },
            kanban_lane_field_id: { $field: 'estado' },
            kanban_move_rules: [{ column: 'perdido', required_field_ids: [{ $field: 'monto' }] }],
        });
        expect(resolveFieldRefs(kanban, new Map([['estado', 20], ['monto', 21]]))).toEqual({
            kanban_value_field_id: 21,
            kanban_lane_field_id: 20,
            kanban_move_rules: [{ column: 'perdido', required_field_ids: [21] }],
        });

        // B4 — calendario completo: el fin, las fuentes adicionales y el campo de color.
        const calendar = tokenizeFieldRefs(
            {
                date_field_id: 10,
                calendar_end_field_id: 11,
                calendar_color_field_id: 10,
                calendar_sources: [{ id: 's2', start_field_id: 11, end_field_id: 10, label: 'Llamar' }],
            },
            idToSlug,
        );
        expect(calendar).toEqual({
            date_field_id: { $field: 'estado' },
            calendar_end_field_id: { $field: 'monto' },
            calendar_color_field_id: { $field: 'estado' },
            calendar_sources: [{ id: 's2', start_field_id: { $field: 'monto' }, end_field_id: { $field: 'estado' }, label: 'Llamar' }],
        });
        expect(resolveFieldRefs(calendar, new Map([['estado', 20], ['monto', 21]]))).toEqual({
            date_field_id: 20,
            calendar_end_field_id: 21,
            calendar_color_field_id: 20,
            calendar_sources: [{ id: 's2', start_field_id: 21, end_field_id: 20, label: 'Llamar' }],
        });
    });

    it('list_id / target_list_id del pack → $list y vuelta', () => {
        const t = tokenizeListRefs({ target_list_id: 7, list_id: '7', other: 7 }, new Map([[7, 'clientes']])) as Record<string, unknown>;
        expect(t).toEqual({ target_list_id: { $list: 'clientes' }, list_id: { $list: 'clientes' }, other: 7 });
        expect(resolveListRefs(t, new Map([['clientes', 70]]))).toEqual({ target_list_id: 70, list_id: 70, other: 7 });
    });

    it('remapAutomationSlugs re-escribe condiciones, changed_fields, values y merge tags; collect los encuentra', () => {
        const auto: { trigger_config: Record<string, unknown>; actions: unknown[] } = {
            trigger_config: {
                changed_fields: ['estado', 'otro'],
                field_filters: [{ slug: 'estado', op: 'eq', value: 'x' }],
                due_field: 'fecha',
            },
            actions: [
                { type: 'update_field', config: { values: { avance: '100', ajeno: '1' } } },
                {
                    type: 'send_email',
                    config: { to: '{{email}}', subject: '{{titulo}} → {{estado}}', body: 'Antes: {{before.estado}}; {{fecha|+1m|-1d}}; id {{record.id}}; {{date.today}}' },
                    condition: [{ field: 'estado', op: 'ne', value: '' }],
                },
                { type: 'if_else', config: { condition: [{ slug: 'avance', op: 'gt', value: 50 }], then_actions: [{ type: 'update_field', config: { values: { estado: 'ok' } } }], else_actions: [] } },
            ],
        };
        expect(collectAutomationSlugs(auto).sort()).toEqual(['ajeno', 'avance', 'email', 'estado', 'fecha', 'otro', 'titulo']);
        const out = remapAutomationSlugs(auto, { estado: 'status', fecha: 'due', email: 'mail', avance: 'progress', titulo: 'name' });
        expect(out.trigger_config).toEqual({
            changed_fields: ['status', 'otro'],
            field_filters: [{ slug: 'status', op: 'eq', value: 'x' }],
            due_field: 'due',
        });
        const a0 = out.actions[0] as { config: { values: Record<string, string> } };
        expect(a0.config.values).toEqual({ progress: '100', ajeno: '1' });
        const a1 = out.actions[1] as { config: Record<string, string>; condition: Array<{ field: string }> };
        expect(a1.config.to).toBe('{{mail}}');
        expect(a1.config.subject).toBe('{{name}} → {{status}}');
        expect(a1.config.body).toBe('Antes: {{before.status}}; {{due|+1m|-1d}}; id {{record.id}}; {{date.today}}');
        expect(a1.condition[0]!.field).toBe('status');
        const a2 = out.actions[2] as { config: { condition: Array<{ slug: string }>; then_actions: Array<{ config: { values: Record<string, string> } }> } };
        expect(a2.config.condition[0]!.slug).toBe('progress');
        expect(a2.config.then_actions[0]!.config.values).toEqual({ status: 'ok' });
        // El original no se toca.
        expect((auto.trigger_config as { due_field: string }).due_field).toBe('fecha');
    });

    it('los catálogos de dashboards y automatizaciones sólo referencian roles declarados', () => {
        expect(SYSTEM_DASHBOARD_TEMPLATES.length).toBeGreaterThanOrEqual(5);
        for (const t of SYSTEM_DASHBOARD_TEMPLATES) {
            const roles = new Set(t.template.lists.flatMap((l) => l.fields.map((f) => f.key)));
            for (const w of t.template.widgets) {
                for (const k of collectFieldTokens(w.config)) {
                    expect(roles.has(k), `${t.key}/${w.title}: rol ${k}`).toBe(true);
                }
                const lk = w.list === 0 ? '' : w.list.$list;
                if (lk !== '') expect(t.template.lists.some((l) => l.key === lk)).toBe(true);
            }
        }
        expect(SYSTEM_AUTOMATION_TEMPLATES.length).toBeGreaterThanOrEqual(8);
        for (const t of SYSTEM_AUTOMATION_TEMPLATES) {
            const roles = new Set(t.template.fields.map((f) => f.key));
            for (const slug of collectAutomationSlugs(t.template)) {
                expect(roles.has(slug), `${t.key}: rol ${slug}`).toBe(true);
            }
        }
    });

    it('el catálogo del sistema es válido y toda referencia apunta a algo que existe', () => {
        expect(SYSTEM_TEMPLATES.length).toBeGreaterThanOrEqual(17);
        for (const t of SYSTEM_TEMPLATES) {
            const keys = new Set(t.blueprint.lists.map((l) => l.key));
            for (const d of t.blueprint.dashboards) {
                for (const w of d.widgets) {
                    // v0.1.481 — un título de sección no tiene lista (bloque de contenido).
                    if (w.list === 0) {
                        expect(w.type, `${t.key}/${d.name}/${w.title}: sin lista sólo un bloque de contenido`).toBe('heading');
                        continue;
                    }
                    const lk = w.list.$list;
                    expect(keys.has(lk), `${t.key}/${d.name}/${w.title}: lista`).toBe(true);
                    const l = t.blueprint.lists.find((x) => x.key === lk)!;
                    const slugs = new Set(l.fields.map((f) => f.slug));
                    for (const k of collectFieldTokens(w.config)) {
                        expect(slugs.has(k), `${t.key}/${d.name}/${w.title}: campo ${k}`).toBe(true);
                    }
                }
            }
            const slugsOf = new Map(t.blueprint.lists.map((l) => [l.key, new Set(l.fields.map((f) => f.slug))]));
            for (const l of t.blueprint.lists) {
                const slugs = slugsOf.get(l.key)!;
                // Tokens: `{$field}` apunta a la propia lista; `{$field,$list}`
                // (lookup/rollup, v0.1.171) a otra lista del pack; `{$list}` a
                // una lista del pack.
                const walk = (v: unknown, where: string): void => {
                    if (Array.isArray(v)) return v.forEach((x) => walk(x, where));
                    if (v === null || typeof v !== 'object') return;
                    const o = v as Record<string, unknown>;
                    if (typeof o.$field === 'string') {
                        if (typeof o.$list === 'string') {
                            expect(keys.has(o.$list), `${where}: lista ${o.$list}`).toBe(true);
                            expect(slugsOf.get(o.$list)?.has(o.$field), `${where}: campo ${o.$list}.${o.$field}`).toBe(true);
                        } else {
                            expect(slugs.has(o.$field), `${where}: campo ${o.$field}`).toBe(true);
                        }
                        return;
                    }
                    if (typeof o.$list === 'string') {
                        expect(keys.has(o.$list), `${where}: lista ${o.$list}`).toBe(true);
                        return;
                    }
                    for (const inner of Object.values(o)) walk(inner, where);
                };
                walk([l.settings, l.views, l.automations, l.fields.map((f) => f.config), l.booking_pages.map((b) => b.config)], `${t.key}/${l.key}`);
                for (const r of l.records) {
                    for (const slug of Object.keys(r.data)) {
                        expect(slugs.has(slug), `${t.key}/${l.key}: registro con campo ${slug}`).toBe(true);
                    }
                }
            }
        }
    });
});

describe('Duplicar listas y plantillas (Postgres real, v0.1.166)', () => {
    let pg: TestPg;
    let tenantDb: TenantDb;
    let listsService: ListsService;
    let fieldsService: FieldsService;
    let viewsService: ViewsService;
    let automationsService: AutomationsService;
    let templates: TemplatesService;
    let dashboardsService: DashboardsService;
    let dashboardTemplates: DashboardTemplatesService;
    let automationTemplates: AutomationTemplatesService;
    let recordTemplatesSvc: RecordTemplatesService;
    let tenantA: number;
    let tenantB: number;
    let actor: number;

    beforeAll(async () => {
        pg = await startPostgres();
        tenantDb = new TenantDb(pg.db);
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsService = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        viewsService = new ViewsService(tenantDb, new ViewsRepository(), listsService, rt);
        automationsService = new AutomationsService(
            pg.db,
            tenantDb,
            new AutomationsRepository(),
            listsService,
            new AutomationScheduler(),
            new FakeHookStore(),
            new ConnectorsService(tenantDb, pg.db, loadEnv({ SECRETS_KEY: 'clave-de-test-32-bytes-o-lo-que-sea' }), memoryOAuthStore(), new AuditService(tenantDb), memoryIntegrationApps()),
        );
        const plans = new PlansService(pg.db);
        const env = loadEnv({ SECRETS_KEY: 'clave-de-test-32-bytes-o-lo-que-sea' });
        const billing = new BillingService(
            tenantDb,
            plans,
            new EmailQuotaService(pg.db, plans),
            new TenantSmtpService(pg.db, env),
        );
        dashboardsService = new DashboardsService(tenantDb, null as never, null as never, null as never);
        // C6 — las plantillas de registro viajan en el blueprint.
        const activitySvc = new ActivityService(tenantDb, new ActivityRepository(), listsService);
        const dispatcher = new AutomationDispatcher();
        const recordsSvc = new RecordsService(tenantDb, new RecordsRepository(), listsService, fieldsService, rt, activitySvc, dispatcher, new RelationsRepository());
        const checklistsSvc = new ChecklistsService(tenantDb, listsService, fieldsService, recordsSvc, new RecordsRepository(), new ChecklistsRepository(), activitySvc, rt, dispatcher);
        recordTemplatesSvc = new RecordTemplatesService(
            tenantDb,
            listsService,
            fieldsService,
            recordsSvc,
            new RecordsRepository(),
            checklistsSvc,
            new ChecklistsRepository(),
            activitySvc,
            rt,
        );
        const blueprints = new BlueprintService(
            tenantDb,
            listsService,
            fieldsService,
            viewsService,
            automationsService,
            new RecordsRepository(),
            new RelationsRepository(),
            billing,
            rt,
            dashboardsService,
            recordTemplatesSvc,
            // D5 — las páginas de agenda viajan en el blueprint.
            new BookingService(pg.db, tenantDb, listsService, fieldsService, new BookingAvailabilityService(tenantDb, null as never, NO_HOLIDAYS), NO_HOLIDAYS, null as never, { memberCalendars: () => Promise.resolve(new Map()) } as never),
        );
        const audit = new AuditService(tenantDb);
        templates = new TemplatesService(tenantDb, listsService, blueprints, audit);
        dashboardTemplates = new DashboardTemplatesService(tenantDb, listsService, fieldsService, dashboardsService, audit);
        automationTemplates = new AutomationTemplatesService(tenantDb, listsService, fieldsService, automationsService, audit);
        const [ta] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME', plan: 'pro' }).returning();
        const [tb] = await pg.db.insert(tenants).values({ slug: 'globex', name: 'Globex', plan: 'pro' }).returning();
        tenantA = ta!.id;
        tenantB = tb!.id;
        // `created_by` de las plantillas y la bitácora apuntan a un usuario
        // real (FK): sin fila en `users` el insert rebota.
        const [u] = await pg.db
            .insert(users)
            .values({ email: `tpl-${Date.now()}@test.local`, passwordHash: 'x', name: 'Tomás Plantillas' })
            .returning();
        actor = u!.id;
    }, 120_000);

    afterAll(async () => {
        await pg?.stop();
    });

    it('duplicar copia campos, vistas, automatizaciones, ajustes y registros con los ids RE-MAPEADOS', async () => {
        const src = await listsService.create(tenantA, { name: 'Tareas', icon: 'clipboard', color: 'amber' });
        const titulo = await fieldsService.create(tenantA, String(src.id), { label: 'Título', type: 'text' });
        const estado = await fieldsService.create(tenantA, String(src.id), {
            label: 'Estado',
            type: 'select',
            config: { options: [{ value: 'a', label: 'A', color: 'sky' }] },
        });
        const horas = await fieldsService.create(tenantA, String(src.id), { label: 'Horas', type: 'number' });
        const doble = await fieldsService.create(tenantA, String(src.id), {
            label: 'Doble',
            type: 'computed',
            config: { operation: 'sum', inputs: [horas.id, horas.id] },
        });
        await listsService.update(tenantA, String(src.id), {
            settings: { title_field_id: titulo.id, permissions: { agent: { view: 'all', create: true, edit: 'all', delete: 'none', fields_hidden: ['horas'] } } },
        });
        await viewsService.create(tenantA, String(src.id), {
            name: 'Kanban',
            type: 'kanban',
            config: { group_by_field_id: estado.id, kanban_meta_field_ids: [horas.id] },
        });
        await automationsService.create(tenantA, String(src.id), {
            name: 'Hook',
            trigger_type: 'incoming_webhook',
            trigger_config: {},
            actions: [{ type: 'update_field', config: { values: { estado: 'a' } } }],
        });
        const [hook] = await pg.db.select().from(automationHooks);
        expect(hook?.token).toBeTruthy();
        await withTenant(pg.db, tenantA, async (tx) => {
            await tx.insert(records).values({
                tenantId: tenantA,
                listId: src.id,
                data: { [`f${titulo.id}`]: 'Primera', [`f${horas.id}`]: 3 },
                createdBy: actor,
            });
        });

        const { lists: created, warnings } = await templates.duplicate(tenantA, actor, String(src.id), {
            name: 'Tareas (copia)',
            include: { views: true, automations: true, settings: true, records: true },
        });
        expect(warnings).toEqual([]);
        const copy = created[0]!;
        expect(copy.id).not.toBe(src.id);
        expect(copy.name).toBe('Tareas (copia)');
        expect(copy.icon).toBe('clipboard');

        const cf = await fieldsService.listByListId(tenantA, copy.id);
        const bySlug = new Map(cf.map((f) => [f.slug, f]));
        expect([...bySlug.keys()].sort()).toEqual(['doble', 'estado', 'horas', 'titulo']);
        // Los ids son NUEVOS y el computed apunta a los nuevos.
        expect(bySlug.get('horas')!.id).not.toBe(horas.id);
        expect(bySlug.get('doble')!.config).toEqual({ operation: 'sum', inputs: [bySlug.get('horas')!.id, bySlug.get('horas')!.id] });
        expect(bySlug.get('doble')!.id).not.toBe(doble.id);

        const copied = await listsService.get(tenantA, String(copy.id));
        expect(copied.settings.title_field_id).toBe(bySlug.get('titulo')!.id);
        expect((copied.settings.permissions as Record<string, { fields_hidden: string[] }>).agent?.fields_hidden).toEqual(['horas']);

        const [view] = await viewsService.list(tenantA, String(copy.id));
        expect(view!.config.group_by_field_id).toBe(bySlug.get('estado')!.id);
        expect(view!.config.kanban_meta_field_ids).toEqual([bySlug.get('horas')!.id]);

        const [auto] = await automationsService.list(tenantA, String(copy.id));
        expect(auto!.name).toBe('Hook');
        // El token del webhook NO se copia: la copia recibe uno propio.
        const hooks = await pg.db.select().from(automationHooks);
        expect(hooks).toHaveLength(2);
        expect(new Set(hooks.map((h) => h.token)).size).toBe(2);

        const rows = await withTenant(pg.db, tenantA, (tx) =>
            tx.select().from(records).where(and(eq(records.listId, copy.id), isNull(records.deletedAt))),
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]!.data).toEqual({ [`f${bySlug.get('titulo')!.id}`]: 'Primera', [`f${bySlug.get('horas')!.id}`]: 3 });
    });

    it('C6 / A9 — duplicar lleva las plantillas de registro (campos re-apuntados), la acción que las usa y los checklists de los registros', async () => {
        await pg.db.insert(memberships).values({ tenantId: tenantA, userId: actor, role: 'admin' }).onConflictDoNothing();
        const src = await listsService.create(tenantA, { name: 'Obras' });
        const nombre = await fieldsService.create(tenantA, String(src.id), { label: 'Nombre', type: 'text' });
        const inicio = await fieldsService.create(tenantA, String(src.id), { label: 'Inicio', type: 'date' });
        const fin = await fieldsService.create(tenantA, String(src.id), { label: 'Fin', type: 'date' });
        const resp = await fieldsService.create(tenantA, String(src.id), { label: 'Responsable', type: 'user' });
        const tpl = await recordTemplatesSvc.create(tenantA, actor, String(src.id), {
            kind: 'record',
            name: 'Obra estándar',
            content: {
                values: {
                    [`f${fin.id}`]: { mode: 'relative_date', date: { days: 10, from_field_id: inicio.id, business_days: true, time: null } },
                    [`f${resp.id}`]: { mode: 'person', person: { kind: 'user', user_id: actor } },
                },
                subtasks: [{ title: 'Permisos', values: { [`f${resp.id}`]: { mode: 'person', person: { kind: 'field', field_id: resp.id } } } }],
                checklists: [{ name: 'Seguridad', items: [{ text: 'Casco', assignee: { kind: 'creator' }, due: null }] }],
                record_description: null,
            } as never,
        });
        await automationsService.create(tenantA, String(src.id), {
            name: 'Subtareas',
            trigger_type: 'record_created',
            trigger_config: {},
            actions: [{ type: 'create_subtasks_from_template', config: { template_id: tpl.id } }],
        });
        const recId = await withTenant(pg.db, tenantA, async (tx) => {
            const [r] = await tx.insert(records).values({ tenantId: tenantA, listId: src.id, data: { [`f${nombre.id}`]: 'Casa' }, createdBy: actor }).returning();
            const [cl] = await tx.insert(recordChecklists).values({ tenantId: tenantA, listId: src.id, recordId: r!.id, name: 'Compras' }).returning();
            await tx.insert(recordChecklistItems).values({ tenantId: tenantA, listId: src.id, recordId: r!.id, checklistId: cl!.id, text: 'Cemento', done: true, position: 0 });
            return r!.id;
        });

        const { lists: created, warnings } = await templates.duplicate(tenantA, actor, String(src.id), {
            name: 'Obras (copia)',
            include: { views: true, automations: true, settings: true, records: true },
        });
        expect(warnings).toEqual([]);
        const copy = created[0]!;
        const cf = new Map((await fieldsService.listByListId(tenantA, copy.id)).map((f) => [f.slug, f]));
        const [copiedTpl] = await recordTemplatesSvc.list(tenantA, String(copy.id));
        expect(copiedTpl!.name).toBe('Obra estándar');
        expect(copiedTpl!.id).not.toBe(tpl.id);
        expect(copiedTpl!.content.values).toEqual({
            [`f${cf.get('fin')!.id}`]: { mode: 'relative_date', date: { days: 10, from_field_id: cf.get('inicio')!.id, business_days: true, time: null } },
            [`f${cf.get('responsable')!.id}`]: { mode: 'person', person: { kind: 'user', user_id: actor } },
        });
        expect(copiedTpl!.content.subtasks[0]!.values).toEqual({
            [`f${cf.get('responsable')!.id}`]: { mode: 'person', person: { kind: 'field', field_id: cf.get('responsable')!.id } },
        });
        expect(copiedTpl!.content.checklists).toEqual([{ name: 'Seguridad', items: [{ text: 'Casco', assignee: { kind: 'creator' }, due: null }] }]);
        // La acción de la automatización copiada nombra la plantilla NUEVA.
        const [auto] = await automationsService.list(tenantA, String(copy.id));
        expect((auto!.actions[0] as unknown as { config: { template_id: number } }).config.template_id).toBe(copiedTpl!.id);
        // El registro de muestra trae su checklist.
        const [copiedRec] = await withTenant(pg.db, tenantA, (tx) => tx.select().from(records).where(and(eq(records.listId, copy.id), isNull(records.deletedAt))));
        expect(copiedRec!.id).not.toBe(recId);
        const items = await withTenant(pg.db, tenantA, (tx) => tx.select().from(recordChecklistItems).where(eq(recordChecklistItems.recordId, copiedRec!.id)));
        expect(items.map((i) => [i.text, i.done])).toEqual([['Cemento', true]]);
        // Sin «ajustes», las plantillas no viajan.
        const { lists: bare } = await templates.duplicate(tenantA, actor, String(src.id), {
            name: 'Obras (sin ajustes)',
            include: { views: false, automations: false, settings: false, records: false },
        });
        expect(await recordTemplatesSvc.list(tenantA, String(bare[0]!.id))).toEqual([]);
    });

    it('v0.1.300 — duplicar lleva el ID automático (renumerado), los valores por defecto y «obligatorio si» re-apuntado', async () => {
        const src = await listsService.create(tenantA, { name: 'Pedidos' });
        const tipo = await fieldsService.create(tenantA, String(src.id), {
            label: 'Tipo',
            type: 'select',
            config: { options: [{ value: 'persona', label: 'Persona' }, { value: 'empresa', label: 'Empresa' }], default_value: { kind: 'value', value: 'persona' } },
        });
        await fieldsService.create(tenantA, String(src.id), {
            label: 'NIT',
            type: 'text',
            config: { validation: { format: 'nit', required_if: { field_id: tipo.id, op: 'eq', value: 'empresa', message: 'Falta el NIT' } } },
        });
        await fieldsService.create(tenantA, String(src.id), { label: 'Número', type: 'autonumber', config: { prefix: 'PED', digits: 3 } });
        await fieldsService.create(tenantA, String(src.id), { label: 'Creado por', type: 'created_by' });
        for (let i = 0; i < 2; i++) {
            await withTenant(pg.db, tenantA, (tx) => tx.insert(records).values({ tenantId: tenantA, listId: src.id, data: { [`f${tipo.id}`]: 'persona' }, createdBy: actor }));
        }

        const { lists: created, warnings } = await templates.duplicate(tenantA, actor, String(src.id), {
            include: { views: false, automations: false, settings: false, records: true },
        });
        expect(warnings).toEqual([]);
        const cf = await fieldsService.listByListId(tenantA, created[0]!.id);
        const bySlug = new Map(cf.map((f) => [f.slug, f]));
        expect(bySlug.get('tipo')!.config.default_value).toEqual({ kind: 'value', value: 'persona' });
        expect(bySlug.get('nit')!.config.validation).toEqual({
            format: 'nit',
            required_if: { field_id: bySlug.get('tipo')!.id, op: 'eq', value: 'empresa', message: 'Falta el NIT' },
        });
        expect(bySlug.get('numero')!.config).toMatchObject({ prefix: 'PED', digits: 3 });
        expect(bySlug.get('creado_por')!.type).toBe('created_by');
        // Las copias reciben números de SU lista (no los del origen).
        const rows = await withTenant(pg.db, tenantA, (tx) =>
            tx.select().from(records).where(and(eq(records.listId, created[0]!.id), isNull(records.deletedAt))),
        );
        expect(rows.map((r) => r.data[`f${bySlug.get('numero')!.id}`]).sort()).toEqual(['PED-001', 'PED-002']);
    });

    it('v0.1.457 — duplicar re-apunta «Mostrar sólo si…» y los campos de sólo lectura por rol', async () => {
        const src = await listsService.create(tenantA, { name: 'Prospectos dup' });
        const tipo = await fieldsService.create(tenantA, String(src.id), {
            label: 'Tipo',
            type: 'select',
            config: { options: [{ value: 'empresa', label: 'Empresa' }, { value: 'persona', label: 'Persona' }] },
        });
        await fieldsService.create(tenantA, String(src.id), {
            label: 'NIT',
            type: 'text',
            is_required: true,
            config: { show_if: { logic: 'and', conditions: [{ field_id: tipo.id, op: 'eq', value: 'empresa' }] } },
        });
        const monto = await fieldsService.create(tenantA, String(src.id), { label: 'Monto', type: 'currency', config: { currency: 'COP' } });
        await listsService.updatePermissions(tenantA, String(src.id), {
            permissions: { agent: { view: 'all', create: true, edit: 'all', delete: 'none', fields_hidden: [], readonly_field_ids: [monto.id] } },
        });

        const { lists: created, warnings } = await templates.duplicate(tenantA, actor, String(src.id), {
            include: { views: false, automations: false, settings: true, records: false },
        });
        expect(warnings).toEqual([]);
        const cf = await fieldsService.listByListId(tenantA, created[0]!.id);
        const by = new Map(cf.map((f) => [f.slug, f]));
        expect(by.get('nit')!.config.show_if).toEqual({ logic: 'and', conditions: [{ field_id: by.get('tipo')!.id, op: 'eq', value: 'empresa' }] });
        const copy = await listsService.getPermissions(tenantA, String(created[0]!.id));
        expect(copy.permissions.agent!.readonly_field_ids).toEqual([by.get('monto')!.id]);
        expect(by.get('monto')!.id).not.toBe(monto.id);
    });

    it('fórmulas (A1): duplicar re-apunta los ids DENTRO de la fórmula (también entre fórmulas)', async () => {
        const src = await listsService.create(tenantA, { name: 'Cotizaciones' });
        await fieldsService.create(tenantA, String(src.id), { label: 'Precio', type: 'number' });
        await fieldsService.create(tenantA, String(src.id), { label: 'Cantidad', type: 'number' });
        // La fórmula que usa otra fórmula va ANTES que ella en el orden de campos.
        await fieldsService.create(tenantA, String(src.id), { label: 'Subtotal', type: 'formula', config: { formula: '{Precio} * {Cantidad}' } });
        await fieldsService.create(tenantA, String(src.id), { label: 'Con IVA', type: 'formula', config: { formula: 'SI({Subtotal} > 0, {Subtotal} * 1.19, 0)', result_type: 'currency', currency: 'COP' } });
        const { lists: created, warnings } = await templates.duplicate(tenantA, actor, String(src.id), {
            include: { views: false, automations: false, settings: false, records: false },
        });
        expect(warnings).toEqual([]);
        const cf = await fieldsService.listByListId(tenantA, created[0]!.id);
        const by = new Map(cf.map((f) => [f.slug, f]));
        expect(by.get('subtotal')!.config.formula).toBe(`{#${by.get('precio')!.id}} * {#${by.get('cantidad')!.id}}`);
        expect(by.get('con_iva')!.config).toMatchObject({
            formula: `SI({#${by.get('subtotal')!.id}} > 0, {#${by.get('subtotal')!.id}} * 1.19, 0)`,
            result_type: 'currency',
            currency: 'COP',
        });
    });

    it('duplicar SIN registros ni automatizaciones respeta la elección', async () => {
        const src = await listsService.create(tenantA, { name: 'Solo estructura' });
        const t = await fieldsService.create(tenantA, String(src.id), { label: 'T', type: 'text' });
        await withTenant(pg.db, tenantA, async (tx) => {
            await tx.insert(records).values({ tenantId: tenantA, listId: src.id, data: { [`f${t.id}`]: 'x' }, createdBy: actor });
        });
        await automationsService.create(tenantA, String(src.id), {
            name: 'A',
            trigger_type: 'record_created',
            actions: [{ type: 'update_field', config: { values: { nota: 'x' } } }],
        });
        const { lists: created } = await templates.duplicate(tenantA, actor, String(src.id), {
            include: { views: false, automations: false, settings: false, records: false },
        });
        const copy = created[0]!;
        expect(copy.name).toBe('Solo estructura (copia)');
        expect(await fieldsService.listByListId(tenantA, copy.id)).toHaveLength(1);
        expect(await automationsService.list(tenantA, String(copy.id))).toHaveLength(0);
        const rows = await withTenant(pg.db, tenantA, (tx) => tx.select().from(records).where(eq(records.listId, copy.id)));
        expect(rows).toHaveLength(0);
    });

    it('la publicación pública NO viaja: la copia nace sin publicar', async () => {
        const src = await listsService.create(tenantA, { name: 'Pública' });
        await fieldsService.create(tenantA, String(src.id), { label: 'N', type: 'text' });
        await listsService.update(tenantA, String(src.id), {
            settings: { public: { enabled: true, token: 'abc', visible_field_slugs: ['n'] }, other: 'ok' },
        });
        const { lists: created } = await templates.duplicate(tenantA, actor, String(src.id), { include: { views: true, automations: true, settings: true, records: false } });
        const copied = await listsService.get(tenantA, String(created[0]!.id));
        expect(copied.settings.public).toBeUndefined();
        expect(copied.settings.other).toBe('ok');
    });

    it('D2 — el buzón de soporte NO viaja en una copia; la mesa de ayuda (ajustes y SLA) sí, re-apuntada', async () => {
        const { lists: applied } = await templates.apply(tenantA, actor, 'sys:soporte-tickets', { include_records: false, name: 'Mesa' });
        const mesa = await listsService.get(tenantA, String(applied[0]!.id));
        const mfields = new Map((await fieldsService.listByListId(tenantA, mesa.id)).map((x) => [x.slug, x.id]));
        const hd = mesa.settings.helpdesk as { title_field_id: number; status_field_id: number; sla: { enabled: boolean; resolution_due_field_id: number; priority_field_id: number } };
        expect(hd.title_field_id).toBe(mfields.get('asunto'));
        expect(hd.status_field_id).toBe(mfields.get('estado'));
        expect(hd.sla.enabled).toBe(true);
        expect(hd.sla.resolution_due_field_id).toBe(mfields.get('vence'));
        expect(hd.sla.priority_field_id).toBe(mfields.get('prioridad'));
        // El número del ticket («TCK-0001») sale del ID automático: es el que viaja en el asunto.
        const { lists: withRecs } = await templates.apply(tenantA, actor, 'sys:soporte-tickets', { include_records: true, name: 'Mesa con ejemplos' });
        const ticketField = (await fieldsService.listByListId(tenantA, withRecs[0]!.id)).find((x) => x.slug === 'ticket')!;
        expect(ticketField.type).toBe('autonumber');
        const sample = await pg.db.select({ data: records.data }).from(records).where(eq(records.listId, withRecs[0]!.id));
        expect(sample.map((r) => (r.data as Record<string, unknown>)[`f${ticketField.id}`]).sort()).toEqual(['TCK-0001', 'TCK-0002']);
        // La marca del buzón la pone la mesa de ayuda al conectarlo; una copia no la hereda.
        await listsService.update(
            tenantA,
            String(mesa.id),
            { settings: { ...mesa.settings, helpdesk: { ...hd, mailbox: { id: 77, support_address: 'soporte@acme.test' } } } },
            { helpdeskMailbox: true },
        );
        const { lists: created } = await templates.duplicate(tenantA, actor, String(mesa.id), { include: { views: true, automations: true, settings: true, records: false } });
        const copied = await listsService.get(tenantA, String(created[0]!.id));
        const chd = copied.settings.helpdesk as { mailbox?: unknown; title_field_id: number };
        expect(chd.mailbox).toBeUndefined();
        const cfields = new Map((await fieldsService.listByListId(tenantA, copied.id)).map((x) => [x.slug, x.id]));
        expect(chd.title_field_id).toBe(cfields.get('asunto'));
    });

    it('v0.1.470 — una plantilla del sistema nace con la ficha diseñada que le corresponde; en blanco, duplicada o de la empresa no cambian', async () => {
        // Del sistema: cada lista con su plantilla integrada.
        const fact = await templates.apply(tenantA, actor, 'sys:facturacion', { include_records: false });
        const layoutOf = async (id: number) => {
            const l = await listsService.get(tenantA, String(id));
            return { layout: l.settings.record_layout, template: l.settings.crm_template_id, v3: l.settings.record_layout_v3 };
        };
        const byName = new Map(await Promise.all(fact.lists.map(async (l) => [l.name.replace(/ \d+$/, ''), await layoutOf(l.id)] as const)));
        expect(byName.get('Clientes')).toEqual({ layout: 'crm', template: 'contact', v3: undefined });
        expect(byName.get('Facturas')).toEqual({ layout: 'crm', template: 'auto', v3: undefined });
        const soporte = await templates.apply(tenantA, actor, 'sys:soporte-tickets', { include_records: false, name: 'Tickets 470' });
        expect((await layoutOf(soporte.lists[0]!.id)).template).toBe('support');

        // En blanco: la ficha simple de siempre.
        const blank = await listsService.create(tenantA, { name: 'Clientes en blanco' });
        expect((await layoutOf(blank.id)).layout).toBeUndefined();

        // Duplicar una lista simple: sigue simple (no se le impone la sugerencia).
        await fieldsService.create(tenantA, String(blank.id), { label: 'Correo', type: 'email' });
        const dup = await templates.duplicate(tenantA, actor, String(blank.id), { include: { views: true, automations: true, settings: true, records: false } });
        expect((await layoutOf(dup.lists[0]!.id)).layout).toBeUndefined();
        // Duplicar sin ajustes una lista diseñada: sin la ficha (los ajustes no viajan).
        const dupNoSettings = await templates.duplicate(tenantA, actor, String(soporte.lists[0]!.id), {
            include: { views: true, automations: false, settings: false, records: false },
        });
        expect((await layoutOf(dupNoSettings.lists[0]!.id)).layout).toBeUndefined();

        // Una plantilla guardada por la empresa respeta lo que la lista tenía.
        const tpl = await templates.create(tenantA, actor, {
            list_id: blank.id,
            name: 'Clientes simple 470',
            include: { views: true, automations: true, settings: true, records: false },
        });
        const fromTpl = await templates.apply(tenantA, actor, tpl.id, { name: 'Clientes desde la empresa', include_records: false });
        expect((await layoutOf(fromTpl.lists[0]!.id)).layout).toBeUndefined();
        await templates.remove(tenantA, actor, tpl.id);
    });

    it('guardar como plantilla → aparece en la galería junto a las del sistema → aplicar crea la lista → borrar', async () => {
        const src = await listsService.create(tenantA, { name: 'Leads', icon: 'target', color: 'violet' });
        await fieldsService.create(tenantA, String(src.id), { label: 'Nombre', type: 'text' });
        await fieldsService.create(tenantA, String(src.id), { label: 'Etapa', type: 'select', config: { options: [] } });

        const tpl = await templates.create(tenantA, actor, {
            list_id: src.id,
            name: 'Mi pipeline',
            description: 'Como lo uso yo',
            category: 'ventas',
            include: { views: true, automations: true, settings: true, records: false },
        });
        expect(tpl.source).toBe('workspace');
        expect(tpl.icon).toBe('target');
        expect(tpl.lists[0]!.fields.map((f) => f.label)).toEqual(['Nombre', 'Etapa']);

        const all = await templates.listAll(tenantA);
        expect(all.find((t) => t.id === tpl.id)?.name).toBe('Mi pipeline');
        expect(all.filter((t) => t.source === 'system').length).toBe(SYSTEM_TEMPLATES.length);
        // La plantilla del workspace de ACME no la ve Globex.
        expect((await templates.listAll(tenantB)).some((t) => t.id === tpl.id)).toBe(false);

        const { lists: applied } = await templates.apply(tenantA, actor, tpl.id, { name: 'Leads Q4', include_records: true });
        expect(applied[0]!.name).toBe('Leads Q4');
        expect((await fieldsService.listByListId(tenantA, applied[0]!.id)).map((f) => f.slug)).toEqual(['nombre', 'etapa']);

        await templates.remove(tenantA, actor, tpl.id);
        await expect(templates.get(tenantA, tpl.id)).rejects.toThrow(NotFoundException);
        await expect(templates.remove(tenantA, actor, 'sys:crm-clientes')).rejects.toThrow();
    });

    it('una plantilla del sistema con DOS listas materializa la relación y los registros vinculados', async () => {
        const { lists: created, warnings } = await templates.apply(tenantB, actor, 'sys:facturacion', {
            include_records: true,
        });
        expect(warnings).toEqual([]);
        expect(created.map((l) => l.name)).toEqual(['Clientes', 'Facturas']);
        const [clientes, facturas] = created;
        const ff = await fieldsService.listByListId(tenantB, facturas!.id);
        const rel = ff.find((f) => f.slug === 'cliente')!;
        expect(rel.type).toBe('relation');
        expect(rel.config.target_list_id).toBe(clientes!.id);

        const facturasRows = await withTenant(pg.db, tenantB, (tx) => tx.select().from(records).where(eq(records.listId, facturas!.id)));
        expect(facturasRows).toHaveLength(2);
        const links = await withTenant(pg.db, tenantB, (tx) => tx.select().from(relations).where(eq(relations.fieldId, rel.id)));
        expect(links).toHaveLength(2);
        const clientesRows = await withTenant(pg.db, tenantB, (tx) => tx.select().from(records).where(eq(records.listId, clientes!.id)));
        expect(clientesRows.map((r) => r.id).sort()).toEqual(links.map((l) => l.targetRecordId).sort());

        // La automatización "Marcar vencida" quedó con el trigger sobre el slug.
        const [auto] = await automationsService.list(tenantB, String(facturas!.id));
        expect(auto!.trigger_config.due_field).toBe('vencimiento');

        // v0.1.171 — los lookup/rollup del pack apuntan a los campos NUEVOS de
        // la otra lista (token calificado `{$field,$list}`) y resuelven.
        const cf = await fieldsService.list(tenantB, String(clientes!.id));
        const saldo = cf.find((f) => f.slug === 'saldo_pendiente')!;
        expect(saldo.type).toBe('rollup');
        expect(saldo.config.relation_field_id).toBe(rel.id);
        expect(saldo.config.target_field_id).toBe(ff.find((f) => f.slug === 'monto')!.id);
        expect(saldo.through?.direction).toBe('reverse');
        expect(saldo.through?.target_field?.type).toBe('currency');
        const estadoId = ff.find((f) => f.slug === 'estado')!.id;
        expect(JSON.stringify(saldo.config.filter_tree)).toContain(`"field_id":${estadoId}`);
        const fl = await fieldsService.list(tenantB, String(facturas!.id));
        const emailLk = fl.find((f) => f.slug === 'email_cliente')!;
        expect(emailLk.through?.direction).toBe('forward');
        expect(emailLk.through?.target_field?.type).toBe('email');
        // Y los valores salen de los registros de muestra: Acme (F-0001 pagada
        // 250) no debe nada; Globex (F-0002 pendiente 480) debe 480.
        const enriched = await withTenant(pg.db, tenantB, async (tx) => {
            const plans = await fieldsService.through.plans(tx, tenantB, clientes!.id, cf);
            return fieldsService.through.attach(tx, tenantB, plans, clientesRows.map((r) => ({ id: r.id, data: r.data as Record<string, unknown> })), cf);
        });
        const byName = new Map(enriched.map((r) => [r.data[`f${cf.find((f) => f.slug === 'razon_social')!.id}`], r.data]));
        const nFact = cf.find((f) => f.slug === 'facturas')!.id;
        const total = cf.find((f) => f.slug === 'total_facturado')!.id;
        expect(byName.get('Acme S.A.')![`f${nFact}`]).toBe(1);
        expect(byName.get('Acme S.A.')![`f${saldo.id}`]).toBe(0);
        expect(byName.get('Globex')![`f${total}`]).toBe(480);
        expect(byName.get('Globex')![`f${saldo.id}`]).toBe(480);
    });

    it('aplicar sin registros deja la lista vacía; las subtareas de muestra conservan su padre', async () => {
        const empty = await templates.apply(tenantB, actor, 'sys:proyectos-tareas', { include_records: false, name: 'Vacía' });
        const none = await withTenant(pg.db, tenantB, (tx) => tx.select().from(records).where(eq(records.listId, empty.lists[0]!.id)));
        expect(none).toHaveLength(0);

        const full = await templates.apply(tenantB, actor, 'sys:proyectos-tareas', { include_records: true });
        const rows = await withTenant(pg.db, tenantB, (tx) => tx.select().from(records).where(eq(records.listId, full.lists[0]!.id)));
        expect(rows).toHaveLength(6);
        const children = rows.filter((r) => r.parentId !== null);
        expect(children).toHaveLength(2);
        const parent = rows.find((r) => r.id === children[0]!.parentId)!;
        expect(Object.values(parent.data)).toContain('Lanzamiento del sitio');
        // v0.1.286 — fechas RELATIVAS a hoy y responsable = quien la aplica.
        const values = rows.flatMap((r) => Object.values(r.data as Record<string, unknown>));
        const in10 = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
        expect(values).toContain(in10);
        expect(values).toContain(actor);
    });

    it('v0.1.475 — cada plantilla nace con sus funciones; duplicar conserva las elegidas', async () => {
        const featuresOf = async (id: number) => readListFeatures((await listsService.get(tenantB, String(id))).settings);
        const proyectos = await templates.apply(tenantB, actor, 'sys:proyectos-tareas', { include_records: false, name: 'Funciones proyectos' });
        expect(await featuresOf(proyectos.lists[0]!.id)).toEqual({ ...LIST_FEATURES_BASE, subtasks: true, checklists: true, dependencies: true, time_tracking: true });
        const soporte = await templates.apply(tenantB, actor, 'sys:soporte-tickets', { include_records: false, name: 'Funciones soporte' });
        expect(await featuresOf(soporte.lists[0]!.id)).toEqual({ ...LIST_FEATURES_BASE, time_tracking: true });
        const crm = await templates.apply(tenantB, actor, 'sys:crm-clientes', { include_records: false, name: 'Funciones CRM' });
        expect(await featuresOf(crm.lists[0]!.id)).toEqual({ ...LIST_FEATURES_BASE, duplicates: true });
        // Una lista en blanco: sólo la descripción y el resumen con IA.
        const blank = await listsService.create(tenantB, { name: 'Funciones en blanco' });
        expect(readListFeatures(blank.settings)).toEqual(LIST_FEATURES_BASE);
        // Duplicar trae lo que eligió la persona, no lo de fábrica.
        await listsService.update(tenantB, String(blank.id), { settings: { features: { checklists: true, ai_summary: false } } }, { mergeSettings: true });
        const copy = await templates.duplicate(tenantB, actor, String(blank.id), { include: { views: true, automations: true, settings: true, records: false } });
        expect(await featuresOf(copy.lists[0]!.id)).toEqual({ ...LIST_FEATURES_BASE, checklists: true, ai_summary: false });
    });

    it('D5 — «Agenda de citas» trae su página de agenda: sin publicar, con los campos NUEVOS y quien la aplica atendiendo', async () => {
        await pg.db.insert(memberships).values({ userId: actor, tenantId: tenantB, role: 'admin' }).onConflictDoNothing();
        const { lists: created, warnings } = await templates.apply(tenantB, actor, 'sys:agenda-citas', { include_records: false });
        expect(warnings).toEqual([]);
        const listId = created[0]!.id;
        const [page] = await withTenant(pg.db, tenantB, (tx) => tx.select().from(bookingPages).where(eq(bookingPages.listId, listId)));
        expect(page!.enabled).toBe(false);
        const cfg = page!.config as {
            mapping: Record<string, unknown>;
            staff: Array<{ staff_user_id: number | null }>;
            services: Array<{ name: string; option_value: string | null }>;
            questions: Array<{ field_id: number }>;
        };
        const fieldRows = await withTenant(pg.db, tenantB, (tx) => tx.select().from(fieldsTable).where(eq(fieldsTable.listId, listId)));
        const idOf = (slug: string) => fieldRows.find((x) => x.slug === slug)!.id;
        expect(cfg.mapping).toMatchObject({
            start_field_id: idOf('fecha'),
            person_field_id: idOf('profesional'),
            service_field_id: idOf('servicio'),
            status_field_id: idOf('estado'),
            status_confirmed: 'confirmada',
            status_rescheduled: 'reprogramada',
            status_cancelled: 'cancelada',
        });
        expect(cfg.staff.map((x) => x.staff_user_id)).toEqual([actor]);
        expect(cfg.services.map((x) => [x.name, x.option_value])).toEqual([
            ['Consulta', 'consulta'],
            ['Control', 'control'],
            ['Tratamiento', 'tratamiento'],
        ]);
        expect(cfg.questions[0]!.field_id).toBe(idOf('notas'));
        // Y al duplicar la lista la página viaja con ella.
        const dup = await templates.duplicate(tenantB, actor, String(listId), { include: { views: true, automations: true, settings: true, records: false } });
        const pages = await withTenant(pg.db, tenantB, (tx) => tx.select().from(bookingPages).where(eq(bookingPages.listId, dup.lists[0]!.id)));
        expect(pages).toHaveLength(1);
        expect(pages[0]!.token).not.toBe(page!.token);
    });

    // ── v0.1.167 ─────────────────────────────────────────────────────────

    const viewerA = () => ({ userId: actor, role: 'admin' });

    it('una plantilla de lista con tablero crea el dashboard apuntando a la lista y los campos NUEVOS', async () => {
        const { lists: created, warnings } = await templates.apply(tenantB, actor, 'sys:pipeline-ventas', { include_records: true });
        expect(warnings).toEqual([]);
        const list = created[0]!;
        const fields = await fieldsService.listByListId(tenantB, list.id);
        const etapa = fields.find((f) => f.slug === 'etapa')!;
        const monto = fields.find((f) => f.slug === 'monto')!;
        const dashboards = await dashboardsService.list(tenantB, viewerA());
        const ventas = dashboards.find((d) => d.name === 'Ventas')!;
        expect(ventas).toBeDefined();
        expect(ventas.widgets.length).toBeGreaterThanOrEqual(6);
        // Los widgets con datos apuntan a la lista nueva; los títulos de sección (v0.1.481), a ninguna.
        expect(ventas.widgets.filter((w) => w.type !== 'heading').every((w) => w.list_id === list.id)).toBe(true);
        expect(ventas.widgets.filter((w) => w.type === 'heading').every((w) => w.list_id === 0)).toBe(true);
        const funnel = ventas.widgets.find((w) => w.type === 'funnel')!;
        expect(funnel.config.group_by_field_id).toBe(etapa.id);
        const sum = ventas.widgets.find((w) => w.type === 'chart_bar' && w.title === 'Monto por etapa')!;
        expect(sum.config.metric_field_id).toBe(monto.id);
        // El KPI filtrado por etapa también resolvió el field_id del filter_tree.
        const ganadas = ventas.widgets.find((w) => w.title === 'Ganadas')!;
        expect((ganadas.config.filter_tree as { field_id: number }).field_id).toBe(etapa.id);
    });

    it('plantilla de dashboard: aplicar con mapeo de roles; un rol obligatorio sin mapear omite sólo ese widget', async () => {
        const src = await listsService.create(tenantA, { name: 'Pedidos' });
        const estado = await fieldsService.create(tenantA, String(src.id), { label: 'Estado', slug: 'estado', type: 'select', config: { options: [] } });
        const monto = await fieldsService.create(tenantA, String(src.id), { label: 'Total', slug: 'total', type: 'currency' });
        await fieldsService.create(tenantA, String(src.id), { label: 'Nota', slug: 'nota', type: 'text' });

        const all = await dashboardTemplates.listAll(tenantA);
        expect(all.some((t) => t.id === 'sys:cartera-y-cobros')).toBe(true);

        // Sin `vencimiento` (obligatorio) los widgets que lo usan se omiten con aviso.
        const r = await dashboardTemplates.apply(tenantA, actor, 'sys:cartera-y-cobros', {
            name: 'Cartera pedidos',
            lists: { main: { list_id: src.id, fields: { estado: estado.id, monto: monto.id } } },
        });
        expect(r.dashboard.name).toBe('Cartera pedidos');
        const types = r.dashboard.widgets.map((w) => w.title);
        expect(types).toContain('Monto total');
        expect(types).not.toContain('Próximos vencimientos');
        expect(r.warnings.some((w) => w.includes('vencimiento'))).toBe(true);
        const pie = r.dashboard.widgets.find((w) => w.type === 'chart_pie')!;
        expect(pie.list_id).toBe(src.id);
        expect(pie.config.group_by_field_id).toBe(estado.id);
        expect(pie.config.metric_field_id).toBe(monto.id);

        // Un campo de tipo incompatible para el rol se rechaza con aviso (no se asigna).
        const nota = (await fieldsService.listByListId(tenantA, src.id)).find((f) => f.slug === 'nota')!;
        const r2 = await dashboardTemplates.apply(tenantA, actor, 'sys:resumen-por-estado', {
            name: 'Resumen',
            lists: { main: { list_id: src.id, fields: { estado: nota.id } } },
        });
        expect(r2.warnings.some((w) => w.includes('no es de un tipo válido'))).toBe(true);
        // Sin estado, sólo quedan los widgets que no lo necesitan (total + tabla).
        expect(r2.dashboard.widgets.every((w) => !collectFieldTokens(w.config).length || true)).toBe(true);
        expect(r2.dashboard.widgets.map((w) => w.title)).toContain('Total de registros');
        expect(r2.dashboard.widgets.map((w) => w.title)).not.toContain('Por estado');
    });

    it('guardar un dashboard como plantilla extrae los roles de sus widgets; aplicar en otra lista; aislamiento', async () => {
        const src = await listsService.create(tenantA, { name: 'Ventas A' });
        const etapa = await fieldsService.create(tenantA, String(src.id), { label: 'Etapa', slug: 'etapa', type: 'select', config: { options: [] } });
        const monto = await fieldsService.create(tenantA, String(src.id), { label: 'Monto', slug: 'monto', type: 'currency' });
        const dash = await dashboardsService.create(tenantA, actor, {
            name: 'Mi tablero',
            widgets: [
                { id: 'w1', type: 'kpi', list_id: src.id, title: 'Total', config: { metric: 'sum', metric_field_id: monto.id }, layout: { x: 0, y: 0, w: 3, h: 2 } },
                { id: 'w2', type: 'chart_pie', list_id: src.id, title: 'Etapas', config: { metric: 'count', group_by_field_id: etapa.id }, layout: { x: 3, y: 0, w: 6, h: 4 } },
                { id: 'w3', type: 'heading', list_id: 0, title: 'Hola', config: {}, layout: { x: 0, y: 4, w: 12, h: 1 } },
            ],
        });
        const tpl = await dashboardTemplates.create(tenantA, viewerA(), { dashboard_id: dash.id, name: 'Tablero de ventas', category: 'ventas' });
        expect(tpl.source).toBe('workspace');
        expect(tpl.lists).toHaveLength(1);
        expect(tpl.lists[0]!.key).toBe(src.slug);
        expect(tpl.lists[0]!.fields.map((f) => f.key).sort()).toEqual(['etapa', 'monto']);
        // v0.1.286 — la FAMILIA del tipo: moneda, número, porcentaje… sirven.
        expect(tpl.lists[0]!.fields.find((f) => f.key === 'monto')!.types).toEqual(
            expect.arrayContaining(['currency', 'number', 'rollup']),
        );

        // Aplicar sobre OTRA lista con slugs distintos.
        const dst = await listsService.create(tenantA, { name: 'Ventas B' });
        const fase = await fieldsService.create(tenantA, String(dst.id), { label: 'Fase', slug: 'fase', type: 'select', config: { options: [] } });
        const valor = await fieldsService.create(tenantA, String(dst.id), { label: 'Valor', slug: 'valor', type: 'currency' });
        const applied = await dashboardTemplates.apply(tenantA, actor, tpl.id, {
            name: 'Tablero B',
            lists: { [src.slug]: { list_id: dst.id, fields: { etapa: fase.id, monto: valor.id } } },
        });
        expect(applied.warnings).toEqual([]);
        expect(applied.dashboard.widgets).toHaveLength(3);
        expect(applied.dashboard.widgets.find((w) => w.type === 'kpi')!.config.metric_field_id).toBe(valor.id);
        expect(applied.dashboard.widgets.find((w) => w.type === 'chart_pie')!.config.group_by_field_id).toBe(fase.id);
        expect(applied.dashboard.widgets.find((w) => w.type === 'heading')!.list_id).toBe(0);

        // Otra empresa no la ve ni la borra.
        expect((await dashboardTemplates.listAll(tenantB)).some((t) => t.id === tpl.id)).toBe(false);
        await expect(dashboardTemplates.remove(tenantB, actor, tpl.id)).rejects.toBeInstanceOf(NotFoundException);
        await dashboardTemplates.remove(tenantA, actor, tpl.id);
        expect((await dashboardTemplates.listAll(tenantA)).some((t) => t.id === tpl.id)).toBe(false);
        await expect(dashboardTemplates.remove(tenantA, actor, 'sys:inventario')).rejects.toThrow();
    });

    it('v0.1.292 — plantilla de un tablero con barras desglosadas y tabla dinámica: el segundo campo es un rol más', async () => {
        const src = await listsService.create(tenantA, { name: 'Pedidos A' });
        const etapa = await fieldsService.create(tenantA, String(src.id), { label: 'Etapa', slug: 'etapa', type: 'select', config: { options: [] } });
        const zona = await fieldsService.create(tenantA, String(src.id), { label: 'Zona', slug: 'zona', type: 'select', config: { options: [] } });
        const monto = await fieldsService.create(tenantA, String(src.id), { label: 'Monto', slug: 'monto', type: 'currency' });
        const dash = await dashboardsService.create(tenantA, actor, {
            name: 'Desglose',
            widgets: [
                { id: 'b1', type: 'chart_bar', list_id: src.id, title: 'Apiladas', config: { metric: 'count', group_by_field_id: etapa.id, sub_group_by_field_id: zona.id, stack_mode: 'stacked' }, layout: { x: 0, y: 0, w: 6, h: 4 } },
                { id: 'p1', type: 'pivot', list_id: src.id, title: 'Dinámica', config: { metric: 'sum', metric_field_id: monto.id, group_by_field_id: zona.id, sub_group_by_field_id: etapa.id, heatmap: true }, layout: { x: 6, y: 0, w: 6, h: 5 } },
            ],
        });
        const tpl = await dashboardTemplates.create(tenantA, viewerA(), { dashboard_id: dash.id, name: 'Desglose', category: 'ventas' });
        expect(tpl.lists[0]!.fields.map((f) => f.key).sort()).toEqual(['etapa', 'monto', 'zona']);
        const dst = await listsService.create(tenantA, { name: 'Pedidos B' });
        const fase = await fieldsService.create(tenantA, String(dst.id), { label: 'Fase', slug: 'fase', type: 'select', config: { options: [] } });
        const region = await fieldsService.create(tenantA, String(dst.id), { label: 'Región', slug: 'region', type: 'select', config: { options: [] } });
        const valor = await fieldsService.create(tenantA, String(dst.id), { label: 'Valor', slug: 'valor', type: 'currency' });
        const applied = await dashboardTemplates.apply(tenantA, actor, tpl.id, {
            name: 'Desglose B',
            lists: { [src.slug]: { list_id: dst.id, fields: { etapa: fase.id, zona: region.id, monto: valor.id } } },
        });
        expect(applied.warnings).toEqual([]);
        const bar = applied.dashboard.widgets.find((w) => w.type === 'chart_bar')!;
        expect(bar.config).toMatchObject({ group_by_field_id: fase.id, sub_group_by_field_id: region.id, stack_mode: 'stacked' });
        const pivot = applied.dashboard.widgets.find((w) => w.type === 'pivot')!;
        expect(pivot.config).toMatchObject({ group_by_field_id: region.id, sub_group_by_field_id: fase.id, metric_field_id: valor.id, heatmap: true });
        await dashboardTemplates.remove(tenantA, actor, tpl.id);
    });

    it('guardar una automatización como plantilla: roles = campos referenciados, sin el token del webhook; la galería trae las del sistema', async () => {
        const src = await listsService.create(tenantA, { name: 'Leads T' });
        await fieldsService.create(tenantA, String(src.id), { label: 'Estado', slug: 'estado', type: 'select', config: { options: [] } });
        await fieldsService.create(tenantA, String(src.id), { label: 'Correo', slug: 'correo', type: 'email' });
        const auto = await automationsService.create(tenantA, String(src.id), {
            name: 'Aviso',
            trigger_type: 'incoming_webhook',
            trigger_config: { webhook_token: 'secreto', field_filters: [{ slug: 'estado', op: 'eq', value: 'x' }] },
            actions: [{ type: 'send_email', config: { to: '{{correo}}', subject: 'Hola {{nombre_del_payload}}', body: '' } }],
        });
        const tpl = await automationTemplates.create(tenantA, actor, { list_id: src.id, automation_id: auto.id, name: 'Mi aviso', category: 'correo' });
        expect(tpl.template.fields.map((f) => f.key).sort()).toEqual(['correo', 'estado']);
        expect(tpl.template.fields.find((f) => f.key === 'correo')!.types).toEqual(['email']);
        expect(tpl.template.trigger_config).not.toHaveProperty('webhook_token');
        expect(tpl.template.trigger_type).toBe('incoming_webhook');

        const all = await automationTemplates.listAll(tenantA);
        expect(all[0]!.id).toBe(tpl.id);
        expect(all.some((t) => t.id === 'sys:bienvenida' && t.source === 'system')).toBe(true);
        expect((await automationTemplates.listAll(tenantB)).some((t) => t.id === tpl.id)).toBe(false);

        // Aplicar es client-side: el remap con los slugs de otra lista deja el cuerpo listo.
        const remapped = remapAutomationSlugs(tpl.template, { estado: 'status', correo: 'email' });
        expect((remapped.trigger_config.field_filters as Array<{ slug: string }>)[0]!.slug).toBe('status');
        expect((remapped.actions[0] as { config: { to: string } }).config.to).toBe('{{email}}');

        await automationTemplates.remove(tenantA, actor, tpl.id);
        await expect(automationTemplates.remove(tenantA, actor, tpl.id)).rejects.toBeInstanceOf(NotFoundException);
    });
});
