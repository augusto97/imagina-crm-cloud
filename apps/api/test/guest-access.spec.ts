import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BadRequestException, ForbiddenException, NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Field, RolePermissions } from '@imagina-base/shared';
import { and, eq, sql } from 'drizzle-orm';
import IORedis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AuditService } from '../src/audit/audit.service';
import { AutomationDispatcher, type TriggerEvent } from '../src/automations/automation-dispatcher.service';
import { CommentsRepository } from '../src/comments/comments.repository';
import { CommentsService } from '../src/comments/comments.service';
import { loadEnv } from '../src/config/env';
import { attachments, comments as commentsTable, memberships, notifications, recordFollows, recordShares, records, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { FilesService } from '../src/files/files.service';
import { GuestsService } from '../src/guests/guests.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { NotifyHub } from '../src/notifications/notify-hub';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RecordViewService } from '../src/record-view/record-view.service';
import { RecordChangeHub } from '../src/records/record-change-hub';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { ALLOW_GUEST } from '../src/tenancy/allow-guest.decorator';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { TenantGuard, type TenantContext } from '../src/tenancy/tenant.guard';
import { startPostgres, startRedis, type TestPg, type TestRedis } from './helpers/containers';

class NullDispatcher extends AutomationDispatcher {
    override dispatch(_event: TriggerEvent): void {}
}

/**
 * v0.1.525 — Lo que alcanza a ver (y a cambiar) una persona invitada de afuera:
 *  · nunca más que quien le compartió (campos ocultos, sólo lectura, alcance),
 *    resuelto con el acceso VIGENTE de esa persona; sin ella, nada;
 *  · nunca un comentario interno, por ningún camino (lista, ficha, reacciones,
 *    respuestas, avisos).
 */
describe('v0.1.525 — invitados: tope de quien comparte y comentarios internos (Postgres + Redis reales)', () => {
    let pg: TestPg;
    let rd: TestRedis;
    let redis: IORedis;
    let tenantDb: TenantDb;
    let lists: ListsService;
    let fieldsSvc: FieldsService;
    let recs: RecordsService;
    let comments: CommentsService;
    let activity: ActivityService;
    let files: FilesService;
    let guests: GuestsService;
    let view: RecordViewService;
    let guard: TenantGuard;
    let tenantId: number;
    let ana: number; // admin
    let mia: number; // gerente con campos ocultos
    let gus: number; // invitado
    let listId: number;
    const f: Record<string, Field> = {};
    /** Con qué nombre salió el registro en el correo de la invitación. */
    const labels: string[] = [];
    const pending: Array<Promise<unknown>> = [];
    const settle = async (): Promise<void> => {
        while (pending.length > 0) await Promise.all(pending.splice(0));
    };

    const GUS = 'gus@afuera.test';
    const key = (s: string): string => `f${f[s]!.id}`;
    const admin = (): Actor => ({ userId: ana, role: 'admin', teamIds: [] });
    const manager = (): Actor => ({ userId: mia, role: 'manager', teamIds: [] });
    const MANAGER: RolePermissions = { view: 'all', create: true, edit: 'all', delete: 'none', fields_hidden: ['secreto', 'contrato'], readonly_field_ids: [] };
    const managerPerms = (over: Partial<RolePermissions> = {}) =>
        lists.updatePermissions(tenantId, 'casos', { permissions: { manager: { ...MANAGER, readonly_field_ids: [f.estado!.id], ...over } } });

    /** El actor como lo arma un request real (el TenantGuard resuelve lo compartido). */
    async function actorOf(userId: number): Promise<Actor> {
        const handler = function handler(): void {};
        Reflect.defineMetadata(ALLOW_GUEST, true, handler);
        const req = { authUserId: userId, headers: { 'x-tenant-id': String(tenantId) }, method: 'GET' } as Record<string, unknown>;
        await guard.canActivate({
            switchToHttp: () => ({ getRequest: () => req }),
            getHandler: () => handler,
            getClass: () => class Ctrl {},
        } as unknown as ExecutionContext);
        const t = req.tenant as TenantContext;
        return { userId, role: t.role, teamIds: t.teamIds, customRoleId: t.customRoleId, capabilities: t.capabilities, shares: t.shares };
    }
    const guest = () => actorOf(gus);
    const inbox = (userId: number) =>
        withTenant(pg.db, tenantId, (tx) =>
            tx.select().from(notifications).where(and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId))).orderBy(notifications.id),
        );
    const caso = async (extra: Record<string, unknown> = {}) =>
        (
            await recs.create(tenantId, admin(), 'casos', {
                data: { [key('titulo')]: 'Caso visible', [key('secreto')]: 'MARGEN-42', [key('estado')]: 'abierto', [key('nota')]: 'n1', ...extra },
            })
        ).id;
    const everythingSeen = async (g: Actor, id: number): Promise<string> =>
        JSON.stringify([
            await recs.get(tenantId, g, 'casos', id),
            await recs.list(tenantId, g, 'casos', { limit: 50 } as never),
            await view.bundle(tenantId, g, 'casos', id),
            await activity.list(tenantId, 'casos', { viewer: g, recordId: id, limit: 50 }),
        ]);

    beforeAll(async () => {
        [pg, rd] = await Promise.all([startPostgres(), startRedis()]);
        redis = new IORedis(rd.url, { maxRetriesPerRequest: 1 });
        const env = loadEnv({ APP_BASE_URL: 'https://app.test', FILES_SIGNING_SECRET: 's' });
        tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        lists = new ListsService(tenantDb, new ListsRepository(), rt);
        fieldsSvc = new FieldsService(tenantDb, new FieldsRepository(), lists, rt);
        activity = new ActivityService(tenantDb, new ActivityRepository(), lists);
        const changes = new RecordChangeHub();
        const hub = new NotifyHub();
        recs = new RecordsService(
            tenantDb, new RecordsRepository(), lists, fieldsSvc, rt, activity, new NullDispatcher(), new RelationsRepository(),
            undefined, changes, undefined, undefined, hub,
        );
        comments = new CommentsService(tenantDb, new CommentsRepository(), lists, recs, rt, hub);
        files = new FilesService(tenantDb, { write: async () => undefined } as never, env);
        const notify = new NotificationsService(pg.db, tenantDb, lists, fieldsSvc, recs, rt, { enqueue: () => Promise.resolve() } as never, redis as never, env);
        hub.subscribe((e) => void pending.push(notify.onNotify(e)));
        changes.subscribe((c) => void pending.push(notify.onRecordChange(c)));

        // El alta de la cuenta y el correo se prueban en `roles-guests.spec`.
        const auth = {
            addToTenant: async (tid: number, input: { email: string }, opts: { shared: { label: string } }) => {
                labels.push(opts.shared.label);
                let [u] = await pg.db.select().from(users).where(eq(users.email, input.email));
                u ??= (await pg.db.insert(users).values({ email: input.email, name: input.email.split('@')[0]!, passwordHash: 'x' }).returning())[0]!;
                const added = await withTenant(pg.db, tid, (tx) => tx.insert(memberships).values({ tenantId: tid, userId: u.id, role: 'guest' }).onConflictDoNothing().returning());
                return { user: u, invited: false, notified: true, alreadyGuest: added.length === 0 };
            },
            notifyGuestShared: () => Promise.resolve(true),
        };
        guests = new GuestsService(tenantDb, auth as never, { assertCanAddGuest: () => Promise.resolve() } as never, lists, recs, rt, new AuditService(tenantDb), fieldsSvc);
        guard = new TenantGuard(tenantDb, new Reflector());
        view = new RecordViewService(tenantDb, lists, fieldsSvc, recs, comments, activity, {} as never, {} as never, {} as never, {} as never, {} as never);

        tenantId = (await pg.db.insert(tenants).values({ slug: 'acme', name: 'Acme', plan: 'enterprise' }).returning())[0]!.id;
        const mk = async (email: string, name: string) => (await pg.db.insert(users).values({ email, name, passwordHash: 'x' }).returning())[0]!.id;
        ana = await mk('ana@acme.test', 'Ana');
        mia = await mk('mia@acme.test', 'Mia');
        await withTenant(pg.db, tenantId, (tx) =>
            tx.insert(memberships).values([
                { tenantId, userId: ana, role: 'admin' },
                { tenantId, userId: mia, role: 'manager' },
            ]),
        );
        listId = (await lists.create(tenantId, { name: 'Casos' })).id;
        for (const [slug, label, type] of [
            ['titulo', 'Título', 'text'],
            ['secreto', 'Secreto', 'text'],
            ['estado', 'Estado', 'text'],
            ['nota', 'Nota', 'text'],
            ['contrato', 'Contrato', 'file'],
            ['anexo', 'Anexo', 'file'],
        ] as const) {
            f[slug] = await fieldsSvc.create(tenantId, 'casos', { label, type, slug } as never);
        }
    });

    afterAll(async () => {
        redis?.disconnect();
        await Promise.all([pg?.stop(), rd?.stop()]);
    });

    beforeEach(async () => {
        labels.length = 0;
        await redis.flushall();
        await lists.updatePermissions(tenantId, 'casos', { users: {} });
        await managerPerms();
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(notifications).where(eq(notifications.tenantId, tenantId));
            await tx.delete(recordFollows).where(eq(recordFollows.tenantId, tenantId));
            await tx.delete(recordShares).where(eq(recordShares.tenantId, tenantId));
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, 'guest')));
            await tx.update(memberships).set({ role: 'manager' }).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, mia)));
            await tx.insert(memberships).values({ tenantId, userId: mia, role: 'manager' }).onConflictDoNothing();
        });
        await pg.db.update(users).set({ disabledAt: null }).where(eq(users.id, mia));
    });

    // ───────────────── 1 · lo compartido no supera a quien comparte ─────────────────

    it('un registro compartido por alguien con campos ocultos: el invitado no los ve ni los cambia por ningún camino', async () => {
        const mkFile = async (name: string) =>
            (await withTenant(pg.db, tenantId, (tx) => tx.insert(attachments).values({ tenantId, filename: name, storageKey: name, createdBy: ana }).returning()))[0]!.id;
        const [oculto, normal] = [await mkFile('contrato.pdf'), await mkFile('anexo.pdf')];
        const id = await caso({ [key('contrato')]: [oculto], [key('anexo')]: [normal] });
        await recs.update(tenantId, admin(), 'casos', id, { data: { [key('secreto')]: 'MARGEN-43', [key('nota')]: 'n2' } });
        gus = (await guests.shareRecord(tenantId, manager(), 'casos', id, { email: GUS, level: 'edit' })).user_id;

        const g = await guest();
        // Ficha, listado, `/view` y actividad.
        const seen = await everythingSeen(g, id);
        expect(seen).toContain('Caso visible');
        expect(seen).not.toMatch(/MARGEN-4|contrato\.pdf/);
        const bundle = await view.bundle(tenantId, g, 'casos', id);
        expect(bundle.fields.map((x) => x.slug).sort()).toEqual(['anexo', 'estado', 'nota', 'titulo']);
        // Buscar o filtrar por lo oculto no confirma nada.
        expect((await recs.list(tenantId, g, 'casos', { limit: 50, search: 'MARGEN-43' } as never)).data).toHaveLength(0);
        // Historial del campo y archivos.
        await expect(activity.fieldHistory(tenantId, 'casos', id, f.secreto!.id, { viewer: g })).rejects.toBeInstanceOf(NotFoundException);
        expect((await activity.fieldHistory(tenantId, 'casos', id, f.nota!.id, { viewer: g })).data.length).toBeGreaterThan(0);
        expect((await files.resolve(tenantId, [oculto, normal], g)).map((x) => x.id)).toEqual([normal]);
        // Editar: lo oculto y lo de sólo lectura no; lo demás sí.
        await expect(recs.update(tenantId, g, 'casos', id, { data: { [key('secreto')]: 'x' } })).rejects.toBeInstanceOf(ForbiddenException);
        await expect(recs.update(tenantId, g, 'casos', id, { data: { [key('estado')]: 'x' } })).rejects.toBeInstanceOf(ForbiddenException);
        expect((await recs.update(tenantId, g, 'casos', id, { data: { [key('nota')]: 'n3' } })).data[key('nota')]).toBe('n3');
        const [row] = await withTenant(pg.db, tenantId, (tx) => tx.select({ data: records.data }).from(records).where(eq(records.id, id)));
        expect(row!.data).toMatchObject({ [key('secreto')]: 'MARGEN-43', [key('estado')]: 'abierto', [key('nota')]: 'n3' });

        // Si quien comparte sí lo ve todo, el invitado también (el último que comparte responde por el acceso).
        await guests.shareRecord(tenantId, admin(), 'casos', id, { email: GUS, level: 'edit' });
        const wide = await guest();
        expect((await recs.get(tenantId, wide, 'casos', id)).data[key('secreto')]).toBe('MARGEN-43');
        expect((await files.resolve(tenantId, [oculto], wide)).map((x) => x.id)).toEqual([oculto]);
    });

    it('la ficha le dice al equipo qué personas de afuera ven el registro (y a ellas no)', async () => {
        view = new RecordViewService(
            tenantDb, lists, fieldsSvc, recs, comments, activity, {} as never, {} as never, {} as never, {} as never, {} as never,
            undefined, undefined, undefined, undefined, undefined, guests,
        );
        const id = await caso();
        const names = async (who: Actor) => (await view.bundle(tenantId, who, 'casos', id)).guest_names;
        expect(await names(admin())).toEqual([]);
        gus = (await guests.shareRecord(tenantId, manager(), 'casos', id, { email: GUS, level: 'comment' })).user_id;
        expect(await names(admin())).toEqual(['gus']);
        expect(await names(await guest())).toBeNull();
        // Quien lo compartió ya no está: el acceso no vale y no se ofrece escribirle.
        await withTenant(pg.db, tenantId, (tx) => tx.delete(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, mia))));
        expect(await names(admin())).toEqual([]);
        // Con la lista entera, una sola vez.
        await guests.shareRecord(tenantId, admin(), 'casos', id, { email: GUS, level: 'view' });
        await guests.shareList(tenantId, admin(), 'casos', { email: GUS, level: 'comment' });
        expect(await names(admin())).toEqual(['gus']);
        await guests.setListLevel(tenantId, admin(), 'casos', gus, null);
    });

    it('manda el acceso VIGENTE de quien compartió: si pierde la columna, el registro o su lugar en la empresa, el invitado también', async () => {
        await managerPerms({ fields_hidden: [], readonly_field_ids: [] });
        const id = await caso();
        const share = await guests.shareRecord(tenantId, manager(), 'casos', id, { email: GUS, level: 'edit' });
        gus = share.user_id;
        expect(share.effective).toBe('edit');
        expect((await recs.get(tenantId, await guest(), 'casos', id)).data[key('secreto')]).toBe('MARGEN-42');
        const effective = async () => (await guests.listRecordShares(tenantId, admin(), 'casos', id))[0]!.effective;

        // Le esconden una columna a quien compartió.
        await managerPerms();
        expect((await recs.get(tenantId, await guest(), 'casos', id)).data[key('secreto')]).toBeUndefined();

        // Ya no puede editar: «puede editar» baja a «puede comentar».
        await managerPerms({ edit: 'none' });
        await expect(recs.update(tenantId, await guest(), 'casos', id, { data: { [key('nota')]: 'x' } })).rejects.toBeInstanceOf(NotFoundException);
        expect((await recs.get(tenantId, await guest(), 'casos', id)).id).toBe(id);
        expect(await effective()).toBe('comment');

        const cut = async () => {
            const g = await guest();
            expect([...(g.shares?.keys() ?? [])]).toEqual([]);
            await expect(recs.get(tenantId, g, 'casos', id)).rejects.toBeInstanceOf(NotFoundException);
            await expect(view.bundle(tenantId, g, 'casos', id)).rejects.toBeInstanceOf(NotFoundException);
            await expect(comments.list(tenantId, g, 'casos', id)).rejects.toBeInstanceOf(NotFoundException);
            expect((await recs.list(tenantId, g, 'casos', { limit: 50 } as never)).data).toEqual([]);
            expect((await guests.sharedWithMe(tenantId, g)).records).toEqual([]);
            expect(await effective()).toBeNull();
        };
        // Sólo ve lo suyo, y este registro no lo creó.
        await managerPerms({ view: 'own', edit: 'own' });
        await cut();
        // Su cuenta está desactivada.
        await managerPerms();
        expect(await effective()).toBe('edit');
        await pg.db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, mia));
        await cut();
        await pg.db.update(users).set({ disabledAt: null }).where(eq(users.id, mia));
        // Ya no es de la empresa.
        await withTenant(pg.db, tenantId, (tx) => tx.delete(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, mia))));
        await cut();
        // Alguien del equipo lo vuelve a compartir: vale con SU acceso.
        await guests.updateRecordShare(tenantId, admin(), 'casos', id, share.id, 'view');
        expect((await recs.get(tenantId, await guest(), 'casos', id)).data[key('secreto')]).toBe('MARGEN-42');
    });

    it('el correo de la invitación y «Compartido conmigo» no nombran el registro con un campo que quien comparte no ve', async () => {
        await managerPerms({ fields_hidden: ['titulo'] });
        const id = await caso();
        gus = (await guests.shareRecord(tenantId, manager(), 'casos', id, { email: GUS, level: 'view' })).user_id;
        expect(labels).toHaveLength(1);
        expect(labels[0]).not.toContain('Caso visible');
        const mine = await guests.sharedWithMe(tenantId, await guest());
        expect(mine.records.map((r) => r.id)).toEqual([id]);
        expect(JSON.stringify(mine)).not.toContain('Caso visible');
    });

    it('compartir la LISTA: quien no ve todos sus registros no puede, y lo que no ve o no cambia queda recortado', async () => {
        await managerPerms({ view: 'own', edit: 'own' });
        await expect(guests.shareList(tenantId, manager(), 'casos', { email: GUS, level: 'view' })).rejects.toMatchObject({ response: { code: 'share_beyond_access' } });
        await managerPerms({ edit: 'own' });
        await expect(guests.shareList(tenantId, manager(), 'casos', { email: GUS, level: 'edit' })).rejects.toMatchObject({ response: { code: 'share_beyond_access' } });

        await managerPerms();
        gus = (await guests.shareList(tenantId, manager(), 'casos', { email: GUS, level: 'edit' })).user_id;
        const id = await caso();
        const check = async () => {
            const g = await guest();
            expect(await everythingSeen(g, id)).not.toContain('MARGEN-42');
            await expect(recs.update(tenantId, g, 'casos', id, { data: { [key('secreto')]: 'x' } })).rejects.toBeInstanceOf(ForbiddenException);
            await expect(recs.update(tenantId, g, 'casos', id, { data: { [key('estado')]: 'x' } })).rejects.toBeInstanceOf(ForbiddenException);
        };
        await check();
        // Cambiar el nivel no le abre lo que estaba recortado.
        await guests.setListLevel(tenantId, manager(), 'casos', gus, 'comment');
        await guests.setListLevel(tenantId, manager(), 'casos', gus, 'edit');
        await check();
        expect((await recs.update(tenantId, await guest(), 'casos', id, { data: { [key('nota')]: 'ok' } })).data[key('nota')]).toBe('ok');
    });

    // ───────────────── 2 · comentarios internos ─────────────────

    it('un comentario interno no le llega al invitado: ni en la lista, ni en la ficha, ni al reaccionar o responder, ni en un aviso', async () => {
        const id = await caso();
        gus = (await guests.shareRecord(tenantId, admin(), 'casos', id, { email: GUS, level: 'comment' })).user_id;
        const g = await guest();
        // El invitado sigue el registro (comentó) y además lo mencionan en lo interno.
        const suyo = await comments.create(tenantId, g, 'casos', id, { body: 'Hola, ya revisé', kind: 'note' });
        await settle();
        await withTenant(pg.db, tenantId, (tx) => tx.delete(notifications).where(eq(notifications.tenantId, tenantId)));
        const interno = await comments.create(tenantId, admin(), 'casos', id, { body: `INTERNO: ojo con @${GUS}`, kind: 'note' });
        const respuesta = await comments.create(tenantId, manager(), 'casos', id, { body: 'INTERNO: de acuerdo', kind: 'note', parent_id: interno.id });
        await settle();

        const list = await comments.list(tenantId, g, 'casos', id);
        expect(list.map((c) => c.id)).toEqual([suyo.id]);
        expect(await everythingSeen(g, id)).not.toContain('INTERNO');
        expect((await inbox(gus)).map((n) => n.body)).toEqual([]);
        for (const hidden of [interno.id, respuesta.id]) {
            await expect(comments.toggleReaction(tenantId, g, 'casos', id, hidden, '👍')).rejects.toBeInstanceOf(NotFoundException);
            await expect(comments.create(tenantId, g, 'casos', id, { body: 'x', kind: 'note', parent_id: hidden })).rejects.toBeInstanceOf(BadRequestException);
        }
        // El equipo los ve todos.
        expect((await comments.list(tenantId, manager(), 'casos', id)).map((c) => c.id).sort()).toEqual([suyo.id, interno.id, respuesta.id].sort());
    });

    it('la conversación con el invitado sí funciona: ve lo que se le responde (con su aviso) y no lo que escribió otra persona invitada', async () => {
        const id = await caso();
        gus = (await guests.shareRecord(tenantId, admin(), 'casos', id, { email: GUS, level: 'comment' })).user_id;
        const lea = (await guests.shareRecord(tenantId, admin(), 'casos', id, { email: 'lea@afuera.test', level: 'comment' })).user_id;
        const suyo = await comments.create(tenantId, await guest(), 'casos', id, { body: '¿Fecha de entrega?', kind: 'note', visibility: 'client' });
        expect(suyo.visibility).toBe('guest');
        const resp = await comments.create(tenantId, admin(), 'casos', id, { body: 'El lunes', kind: 'note', parent_id: suyo.id });
        expect(resp.visibility).toBe('guest');
        const cliente = await comments.create(tenantId, admin(), 'casos', id, { body: 'Aviso para el cliente', kind: 'note', visibility: 'client' });
        await settle();

        expect((await comments.list(tenantId, await guest(), 'casos', id)).map((c) => c.id).sort()).toEqual([suyo.id, resp.id, cliente.id].sort());
        expect((await inbox(gus)).map((n) => n.body)).toContain('El lunes');
        // La otra persona invitada: sólo lo que el equipo publicó, y ningún aviso de la conversación ajena.
        expect((await comments.list(tenantId, await actorOf(lea), 'casos', id)).map((c) => c.id)).toEqual([cliente.id]);
        expect((await inbox(lea)).map((n) => n.body).join()).not.toMatch(/lunes|Fecha de entrega/);
        // Ni la puede publicar para el portal del cliente.
        await expect(comments.update(tenantId, await guest(), 'casos', id, suyo.id, { visibility: 'client' })).rejects.toMatchObject({ response: { code: 'guest_cannot_publish' } });
    });

    it('la migración pasa a «conversación» sólo lo que escribieron los invitados', async () => {
        const id = await caso();
        gus = (await guests.shareRecord(tenantId, admin(), 'casos', id, { email: GUS, level: 'comment' })).user_id;
        const old = await withTenant(pg.db, tenantId, (tx) =>
            tx
                .insert(commentsTable)
                .values([
                    { tenantId, listId, recordId: id, userId: gus, body: 'de afuera' },
                    { tenantId, listId, recordId: id, userId: ana, body: 'del equipo' },
                    { tenantId, listId, recordId: id, userId: gus, body: 'raro', visibility: 'client' },
                ])
                .returning(),
        );
        await pg.db.execute(sql.raw(readFileSync(path.join(__dirname, '..', 'src', 'db', 'migrations', '0152_guest_comments.sql'), 'utf8')));
        const after = await withTenant(pg.db, tenantId, (tx) => tx.select().from(commentsTable).where(eq(commentsTable.recordId, id)).orderBy(commentsTable.id));
        expect(after.map((c) => c.visibility)).toEqual(['guest', 'internal', 'client']);
        expect(old).toHaveLength(3);
    });
});
