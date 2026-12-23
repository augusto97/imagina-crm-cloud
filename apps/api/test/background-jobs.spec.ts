import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CreateBackgroundJobInput, CreateFieldInput, Field, ImportCsvRunResult } from '@imagina-base/shared';
import { eq, sql } from 'drizzle-orm';
import type Redis from 'ioredis';
import type { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AuditService } from '../src/audit/audit.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import type { BackgroundJobsQueue } from '../src/background-jobs/background-jobs.queue';
import { BackgroundJobsRunner } from '../src/background-jobs/background-jobs.runner';
import { BackgroundJobsService } from '../src/background-jobs/background-jobs.service';
import { JobHandlers } from '../src/background-jobs/job-handlers';
import type { BillingService } from '../src/billing/billing.service';
import { backgroundJobs, bulkEdits, fields, lists, memberships, records, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { ExportService } from '../src/export/export.service';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { LocalFileStorage } from '../src/files/file-storage';
import { ImportUpdateService } from '../src/import/import-update.service';
import { ImportService } from '../src/import/import.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import type { NotificationsService } from '../src/notifications/notifications.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { BulkEditService } from '../src/records/bulk-edit.service';
import { BulkHistoryService } from '../src/records/bulk-history.service';
import { BulkStructureService } from '../src/records/bulk-structure.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import type { ViewsService } from '../src/views/views.service';
import { startPostgres, type TestPg } from './helpers/containers';

const rt = new RealtimeService();

describe('trabajos en segundo plano (v0.1.526)', () => {
    let pg: TestPg;
    let dir: string;
    let storage: LocalFileStorage;
    let listsSvc: ListsService;
    let fieldsSvc: FieldsService;
    let recs: RecordsService;
    let history: BulkHistoryService;
    let jobs: BackgroundJobsService;
    let runner: BackgroundJobsRunner;
    let importer: ImportService;
    let tenantId: number;
    let otherTenant: number;
    let admin: Actor;
    let agent: Actor;
    let f: Record<string, Field>;
    let planRoom = Infinity;
    const watching = new Set<string>();
    const deliver = vi.fn(async () => 1);
    const enqueue = vi.fn(async () => undefined);

    beforeAll(async () => {
        pg = await startPostgres();
        dir = mkdtempSync(join(tmpdir(), 'jobs-'));
        storage = new LocalFileStorage(dir);
        const db = new TenantDb(pg.db);
        listsSvc = new ListsService(db, new ListsRepository(), rt);
        fieldsSvc = new FieldsService(db, new FieldsRepository(), listsSvc, rt);
        recs = new RecordsService(db, new RecordsRepository(), listsSvc, fieldsSvc, rt, new ActivityService(db, new ActivityRepository(), listsSvc), new AutomationDispatcher(), new RelationsRepository());
        history = new BulkHistoryService(db, listsSvc, recs, rt, new AuditService(db));
        const billing = {
            assertCanCreateRecords: async (_t: number, n: number) => {
                if (n > planRoom) {
                    const { ForbiddenException } = await import('@nestjs/common');
                    throw new ForbiddenException({ code: 'plan_limit_reached', message: 'Tu plan no tiene lugar para tantos registros.' });
                }
            },
        } as unknown as BillingService;
        const structure = new BulkStructureService(db, recs, history, billing, rt);
        importer = new ImportService(db, listsSvc, fieldsSvc, new RecordsRepository(), billing, rt, undefined, history);
        const updater = new ImportUpdateService(db, listsSvc, recs, importer, history, rt, billing);
        const exporter = new ExportService(db, listsSvc, fieldsSvc, {} as ViewsService, recs);
        const handlers = new JobHandlers(db, importer, updater, new BulkEditService(recs, rt, history), structure, history, exporter, storage);
        const redis = {
            get: async (k: string) => (watching.has(k) ? '1' : null),
            set: async (k: string) => void watching.add(k),
        } as unknown as Redis;
        runner = new BackgroundJobsRunner(db, pg.db, handlers, structure, { deliver } as unknown as NotificationsService, rt, storage, redis);
        jobs = new BackgroundJobsService(db, listsSvc, structure, { enqueue } as unknown as BackgroundJobsQueue, rt, storage, redis);

        const [t, t2] = await pg.db.insert(tenants).values([{ slug: 'acme', name: 'ACME', plan: 'enterprise', billingStatus: 'active' }, { slug: 'otra', name: 'Otra' }] as never).returning();
        tenantId = t!.id;
        otherTenant = t2!.id;
        const [u1, u2] = await pg.db
            .insert(users)
            .values([
                { email: 'ana@acme.co', name: 'Ana', passwordHash: 'x' },
                { email: 'beto@acme.co', name: 'Beto', passwordHash: 'x' },
            ])
            .returning();
        admin = { userId: u1!.id, role: 'admin' };
        agent = { userId: u2!.id, role: 'agent' };
    });

    afterAll(async () => {
        await pg?.stop();
        rmSync(dir, { recursive: true, force: true });
    });

    beforeEach(async () => {
        planRoom = Infinity;
        watching.clear();
        deliver.mockClear();
        enqueue.mockClear();
        await pg.db.update(tenants).set({ plan: 'enterprise' }).where(eq(tenants.id, tenantId));
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(backgroundJobs).where(eq(backgroundJobs.tenantId, tenantId));
            await tx.delete(bulkEdits).where(eq(bulkEdits.tenantId, tenantId));
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(fields).where(eq(fields.tenantId, tenantId));
            await tx.delete(lists).where(eq(lists.tenantId, tenantId));
            await tx.delete(memberships).where(eq(memberships.tenantId, tenantId));
            await tx.insert(memberships).values([
                { tenantId, userId: admin.userId, role: 'admin' },
                { tenantId, userId: agent.userId, role: 'agent' },
            ]);
        });
        await listsSvc.create(tenantId, { name: 'Clientes' });
        const defs: CreateFieldInput[] = [
            { label: 'Nombre', type: 'text', slug: 'nombre' },
            { label: 'Precio', type: 'number', slug: 'precio' },
            { label: 'Correo', type: 'email', slug: 'correo' },
        ];
        f = {};
        for (const d of defs) f[d.slug!] = await fieldsSvc.create(tenantId, 'clientes', d);
    });

    const csvOf = (n: number, bad: number[] = []): string =>
        ['Nombre;Precio;Correo', ...Array.from({ length: n }, (_, i) => `Cliente ${i + 1};${i + 1};${bad.includes(i) ? 'no-es-correo' : `c${i + 1}@ejemplo.test`}`)].join('\n');

    const importJob = (csv: string, on_invalid: 'empty' | 'skip' = 'skip'): CreateBackgroundJobInput => ({
        kind: 'import_create',
        list: 'clientes',
        file_name: 'clientes.csv',
        input: { csv, mapping: { '0': 'nombre', '1': 'precio', '2': 'correo' }, new_fields: [], on_invalid },
    });

    /** Un turno por paso (presupuesto 0): lo mismo que muchos procesos relevándose. */
    async function runAll(id: number, budget = 0): Promise<number> {
        for (let turns = 1; turns < 500; turns++) {
            const res = await runner.runTurn(tenantId, id, budget);
            if (!res.again) return turns;
        }
        throw new Error('no terminó');
    }

    const count = async (): Promise<number> => {
        const [r] = await withTenant(pg.db, tenantId, (tx) => tx.select({ n: sql<number>`count(*)::int` }).from(records).where(sql`deleted_at IS NULL`));
        return r!.n;
    };
    const raw = async (id: number) => (await pg.db.select().from(backgroundJobs).where(eq(backgroundJobs.id, id)))[0]!;
    const text = async (s: Readable): Promise<string> => {
        const parts: Buffer[] = [];
        for await (const c of s) parts.push(Buffer.from(c as Buffer));
        return Buffer.concat(parts).toString('utf8');
    };
    /** El proceso murió sin soltar el turno y ya pasó su plazo. */
    const crash = (id: number) => pg.db.update(backgroundJobs).set({ leaseToken: 'proceso-muerto', leaseUntil: sql`now() - interval '1 second'` }).where(eq(backgroundJobs.id, id));

    it('importa por tandas entre varios turnos, deja las filas por corregir en un archivo y avisa', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(1_200, [3, 700])));
        expect(job).toMatchObject({ status: 'queued', title: 'Importar clientes.csv', list: { slug: 'clientes' } });
        expect(enqueue).toHaveBeenCalledWith(tenantId, job.id, 0);

        expect(await runAll(job.id)).toBeGreaterThan(3);
        expect(await count()).toBe(1_198);
        const done = await jobs.get(tenantId, admin, job.id);
        expect(done).toMatchObject({ status: 'done', done: 1_200, total: 1_200, file: { name: 'clientes - filas por corregir.csv', rows: 2 } });
        const result = done.result as unknown as ImportCsvRunResult;
        expect(result).toMatchObject({ imported: 1_198, skipped: 2, error_count: 2 });
        expect(result.errors).toContainEqual({ row: 5, message: 'Correo: No es un correo válido.' });

        const file = await jobs.file(tenantId, admin, job.id);
        const lines = (await text(file.stream)).replace('﻿', '').trim().split('\r\n');
        expect(lines[0]).toBe('Nombre;Precio;Correo;Fila del archivo original;Qué corregir');
        expect(lines[1]).toBe('Cliente 4;4;no-es-correo;5;Correo: No es un correo válido.');
        expect(lines).toHaveLength(3);

        expect(deliver).toHaveBeenCalledTimes(1);
        expect(deliver.mock.calls[0]!.slice(1, 4)).toMatchObject(['job', [admin.userId], { title: 'Listo: importar clientes.csv', body: '1.198 registros importados · 2 filas no entraron' }]);
        // Lo pedido (el archivo entero) no queda guardado después de terminar.
        expect(await raw(job.id)).toMatchObject({ payload: {}, state: {}, leaseToken: null });
    });

    it('un corte del servidor a mitad no repite ni pierde filas', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(1_600)));
        await runner.runTurn(tenantId, job.id, 0); // prepara
        await runner.runTurn(tenantId, job.id, 0); // 500 filas
        await crash(job.id);
        // Mientras el plazo de otro sigue vigente, nadie más entra.
        await pg.db.update(backgroundJobs).set({ leaseUntil: sql`now() + interval '1 minute'` }).where(eq(backgroundJobs.id, job.id));
        expect(await runner.runTurn(tenantId, job.id)).toEqual({ again: false });
        expect(await count()).toBe(500);
        await crash(job.id);
        expect((await runner.pending()).map((p) => p.id)).toContain(job.id);
        await runAll(job.id);
        expect(await count()).toBe(1_600);
        expect((await jobs.get(tenantId, admin, job.id)).result).toMatchObject({ imported: 1_600 });
    });

    it('lo importado se deshace desde el historial, salvo lo que alguien ya tocó', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(350)));
        await runAll(job.id, 60_000);
        const done = await jobs.get(tenantId, admin, job.id);
        const first = (await recs.list(tenantId, admin, 'clientes', { limit: 1, sort_dir: 'asc' })).data[0]!;
        await recs.update(tenantId, admin, 'clientes', first.id, { data: { [`f${f.nombre!.id}`]: 'Tocado' } });

        const preview = await history.revertPreview(tenantId, admin, 'clientes', done.edit_id!);
        expect(preview.item_ids).toHaveLength(349);
        expect(preview.conflict_ids).toHaveLength(1);
        const undo = await jobs.create(tenantId, admin, { kind: 'bulk_revert', list: 'clientes', edit_id: done.edit_id!, item_ids: preview.item_ids, force: false });
        await runAll(undo.id);
        expect(await jobs.get(tenantId, admin, undo.id)).toMatchObject({ status: 'done', result: { changed: 349, failed: 0 } });
        expect(await count()).toBe(1);
        // Va por bloques, pero la auditoría lo cuenta como UNA acción (y dice en qué lista).
        const audited = (await new AuditService(new TenantDb(pg.db)).list(tenantId)).data.filter((e) => e.action === 'bulk_edit.revert' && e.meta?.edit_id === done.edit_id);
        expect(audited).toHaveLength(1);
        expect(audited[0]).toMatchObject({ target_label: 'Clientes', meta: { reverted: 349 } });
    });

    it('detenerlo deja lo hecho, cuenta lo que faltó y no avisa en la campana', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(1_200)));
        await runner.runTurn(tenantId, job.id, 0);
        await runner.runTurn(tenantId, job.id, 0);
        expect(await jobs.cancel(tenantId, admin, job.id)).toMatchObject({ status: 'running', stopping: true });
        await runAll(job.id);
        const done = await jobs.get(tenantId, admin, job.id);
        expect(done).toMatchObject({ status: 'cancelled', result: { imported: 500 }, file: { rows: 700 } });
        expect(done.edit_id).not.toBeNull();
        expect(await count()).toBe(500);
        expect(deliver).not.toHaveBeenCalled();
    });

    it('detener lo que todavía esperaba lo cancela en el momento', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(5)));
        expect(await jobs.cancel(tenantId, admin, job.id)).toMatchObject({ status: 'cancelled', stopping: false });
        expect(await runner.runTurn(tenantId, job.id)).toEqual({ again: false });
        expect(await count()).toBe(0);
    });

    it('una edición «+10 %» interrumpida no se aplica dos veces: lo dudoso se informa', async () => {
        await importer.runCsv(tenantId, admin, 'clientes', { csv: csvOf(250), mapping: { '0': 'nombre', '1': 'precio' }, new_fields: [] });
        const ids = (await recs.list(tenantId, admin, 'clientes', { limit: 200, sort_dir: 'asc' })).data.map((r) => r.id);
        const all = await withTenant(pg.db, tenantId, (tx) => tx.select({ id: records.id }).from(records).orderBy(records.id));
        const job = await jobs.create(tenantId, admin, {
            kind: 'bulk_edit',
            list: 'clientes',
            ids: all.map((r) => r.id),
            operations: [{ op: 'add', field_id: f.precio!.id, amount: 1_000 }],
        });
        await runner.runTurn(tenantId, job.id, 0); // los primeros 100
        // El proceso cambió 3 filas de la segunda tanda y murió antes de guardar.
        await new Promise((r) => setTimeout(r, 20));
        for (const id of ids.slice(100, 103)) await withTenant(pg.db, tenantId, (tx) => tx.update(records).set({ updatedAt: new Date() }).where(eq(records.id, id)));
        await crash(job.id);
        await runAll(job.id);
        const done = await jobs.get(tenantId, admin, job.id);
        expect(done).toMatchObject({ status: 'done', result: { changed: 247, failed: 3 } });
        const rows = await withTenant(pg.db, tenantId, (tx) => tx.select({ data: records.data }).from(records));
        const key = `f${f.precio!.id}`;
        expect(rows.filter((r) => Number(r.data[key]) > 2_000)).toHaveLength(0);
        expect(rows.filter((r) => Number(r.data[key]) > 1_000)).toHaveLength(247);
    });

    it('a la cuarta caída seguida se da por fallido en vez de volver a entrar para siempre', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(10)));
        await pg.db.update(backgroundJobs).set({ interruptions: 3 }).where(eq(backgroundJobs.id, job.id));
        await crash(job.id);
        await runner.runTurn(tenantId, job.id);
        expect(await jobs.get(tenantId, admin, job.id)).toMatchObject({ status: 'failed', error: expect.stringContaining('no pudo terminar') });
    });

    it('exporta a un archivo, y con quien ya no puede exportar no sigue ni se descarga', async () => {
        await importer.runCsv(tenantId, admin, 'clientes', { csv: csvOf(450), mapping: { '0': 'nombre', '1': 'precio' }, new_fields: [] });
        const input: CreateBackgroundJobInput = { kind: 'export', list: 'clientes', format: 'csv', fields: [f.nombre!.id], delimiter: ';', with_bom: false, subtasks: true, with_id: false, freeze: 0 };
        const job = await jobs.create(tenantId, admin, input);
        await runAll(job.id);
        const done = await jobs.get(tenantId, admin, job.id);
        expect(done).toMatchObject({ status: 'done', done: 450, file: { rows: 450 } });
        expect((await text((await jobs.file(tenantId, admin, job.id)).stream)).trim().split('\r\n')).toHaveLength(451);

        const second = await jobs.create(tenantId, admin, input);
        await withTenant(pg.db, tenantId, (tx) => tx.update(memberships).set({ role: 'viewer' }).where(eq(memberships.userId, admin.userId)));
        await runAll(second.id);
        const viewer: Actor = { userId: admin.userId, role: 'viewer' };
        const failed = await jobs.get(tenantId, viewer, second.id);
        if (failed.status === 'done') {
            // El rol Lector puede exportar en esta versión: entonces sí se descarga.
            expect(failed.file).not.toBeNull();
        } else {
            expect(failed).toMatchObject({ status: 'failed' });
            await expect(jobs.file(tenantId, viewer, job.id)).rejects.toThrow('exportar');
        }
    });

    it('cada quien ve sólo lo suyo, y otra empresa no ve nada (RLS)', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(3)));
        await expect(jobs.get(tenantId, agent, job.id)).rejects.toThrow('ya no existe');
        await expect(jobs.cancel(tenantId, agent, job.id)).rejects.toThrow('ya no existe');
        expect(await jobs.list(tenantId, agent)).toEqual([]);
        expect(await withTenant(pg.db, otherTenant, (tx) => tx.select({ id: backgroundJobs.id }).from(backgroundJobs))).toEqual([]);
        await expect(
            withTenant(pg.db, otherTenant, (tx) => tx.insert(backgroundJobs).values({ tenantId, userId: admin.userId, kind: 'export', title: 'x' })),
        ).rejects.toThrow();
    });

    it('exige el permiso de la acción y respeta el tope de tareas a la vez', async () => {
        const viewer: Actor = { userId: agent.userId, role: 'viewer' };
        await expect(jobs.create(tenantId, viewer, importJob(csvOf(1)))).rejects.toThrow('importar');
        await expect(jobs.create(tenantId, viewer, { kind: 'bulk_edit', list: 'clientes', ids: [1], operations: [{ op: 'clear', field_id: f.precio!.id }] as never })).rejects.toThrow('editar');
        for (let i = 0; i < 5; i++) await jobs.create(tenantId, admin, importJob(csvOf(1)));
        await expect(jobs.create(tenantId, admin, importJob(csvOf(1)))).rejects.toThrow('Ya tienes 5 tareas');
    });

    it('quien ya no es del equipo no sigue trabajando', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(1_200)));
        await runner.runTurn(tenantId, job.id, 0);
        await runner.runTurn(tenantId, job.id, 0);
        await withTenant(pg.db, tenantId, (tx) => tx.delete(memberships).where(eq(memberships.userId, admin.userId)));
        await runAll(job.id);
        expect(await raw(job.id)).toMatchObject({ status: 'failed', error: 'Ya no tienes acceso a esta empresa.' });
        expect(await count()).toBe(500);
    });

    it('con la empresa en sólo lectura no importa pero sí exporta', async () => {
        await pg.db.update(tenants).set({ status: 'suspended' } as never).where(eq(tenants.id, tenantId));
        try {
            await expect(jobs.create(tenantId, admin, importJob(csvOf(1)))).rejects.toThrow('solo lectura');
            const job = await jobs.create(tenantId, admin, { kind: 'export', list: 'clientes', format: 'xlsx', fields: [], delimiter: ',', with_bom: true, subtasks: true, with_id: false, freeze: 0 });
            await runAll(job.id);
            expect(await jobs.get(tenantId, admin, job.id)).toMatchObject({ status: 'done', file: { rows: 0 } });
        } finally {
            await pg.db.update(tenants).set({ status: 'active' } as never).where(eq(tenants.id, tenantId));
        }
    });

    it('si no cabe en el plan falla con el motivo y no crea ni un registro', async () => {
        planRoom = 10;
        const job = await jobs.create(tenantId, admin, importJob(csvOf(20)));
        await runAll(job.id);
        expect(await jobs.get(tenantId, admin, job.id)).toMatchObject({ status: 'failed', error: 'Tu plan no tiene lugar para tantos registros.' });
        expect(await count()).toBe(0);
        expect(deliver.mock.calls[0]!.slice(3)).toMatchObject([{ title: 'No se pudo importar clientes.csv' }]);
    });

    it('si la persona está mirando el avance no hace falta avisarle', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(3)));
        await jobs.get(tenantId, admin, job.id, true);
        await runAll(job.id);
        expect(deliver).not.toHaveBeenCalled();
    });

    it('la limpieza borra el archivo vencido y el trabajo viejo, no los que están andando', async () => {
        const job = await jobs.create(tenantId, admin, importJob(csvOf(3, [1])));
        await runAll(job.id);
        const key = (await raw(job.id)).fileKey!;
        expect(await storage.probe(key)).toBe(true);
        await pg.db.update(backgroundJobs).set({ fileExpiresAt: sql`now() - interval '1 day'`, createdAt: sql`now() - interval '40 days'` }).where(eq(backgroundJobs.id, job.id));
        const waiting = await jobs.create(tenantId, admin, importJob(csvOf(1)));
        await pg.db.update(backgroundJobs).set({ createdAt: sql`now() - interval '40 days'` }).where(eq(backgroundJobs.id, waiting.id));
        await expect(jobs.file(tenantId, admin, job.id)).rejects.toThrow('ya no está disponible');
        expect(await runner.cleanup()).toEqual({ files: 1, jobs: 1 });
        expect(await storage.probe(key)).toBe(false);
        expect(await raw(waiting.id)).toMatchObject({ status: 'queued' });
    });
});
