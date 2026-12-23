import { ConflictException, GoneException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
    BACKGROUND_KEEP_DAYS,
    BACKGROUND_MAX_ACTIVE,
    type BackgroundJobDto,
    type BackgroundJobKind,
    type BackgroundJobStatus,
    type CreateBackgroundJobInput,
} from '@imagina-base/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type Redis from 'ioredis';
import type { Readable } from 'node:stream';
import { can } from '../authz/can';
import type { Tx } from '../db/client';
import { backgroundJobs, lists } from '../db/schema';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage';
import { effectivePermissions } from '../lists/list-acl';
import { ListsService } from '../lists/lists.service';
import { RealtimeService } from '../realtime/realtime.service';
import { BulkStructureService } from '../records/bulk-structure.service';
import type { Actor } from '../records/records.service';
import { REDIS } from '../redis/redis.module';
import { tenantIsReadOnly } from '../tenancy/read-only';
import { TenantDb } from '../tenancy/tenant-db.service';
import { BackgroundJobsQueue } from './background-jobs.queue';
import { assertJobAllowed, forbidden, jobTitle, readOnlyError, storable, watchKey } from './job-rules';

/** Cuántos trabajos muestra la bandeja. */
const LIST_LIMIT = 50;
/** Mientras la persona mira el avance no hace falta avisarle: la pantalla ya se lo dice. */
const WATCH_TTL_S = 12;

/** Lo que lee la bandeja: sin el archivo pedido ni el estado interno, que pueden pesar megas. */
const publicColumns = {
    id: backgroundJobs.id,
    kind: backgroundJobs.kind,
    title: backgroundJobs.title,
    status: backgroundJobs.status,
    done: backgroundJobs.done,
    total: backgroundJobs.total,
    cancelRequested: backgroundJobs.cancelRequested,
    error: backgroundJobs.error,
    result: backgroundJobs.result,
    editId: backgroundJobs.editId,
    fileKey: backgroundJobs.fileKey,
    fileName: backgroundJobs.fileName,
    fileSize: backgroundJobs.fileSize,
    fileRows: backgroundJobs.fileRows,
    fileExpiresAt: backgroundJobs.fileExpiresAt,
    createdAt: backgroundJobs.createdAt,
    startedAt: backgroundJobs.startedAt,
    finishedAt: backgroundJobs.finishedAt,
    listId: lists.id,
    listSlug: lists.slug,
    listName: lists.name,
};

/**
 * v0.1.526 (ADR-S128) — Los trabajos en segundo plano de una persona: dejarlos
 * andando, verlos, detenerlos y bajar el archivo que dejaron. Cada quien ve
 * SÓLO los suyos (el resultado nombra registros que otro podría no ver).
 */
@Injectable()
export class BackgroundJobsService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly listsService: ListsService,
        private readonly structure: BulkStructureService,
        private readonly queue: BackgroundJobsQueue,
        private readonly realtime: RealtimeService,
        @Inject(FILE_STORAGE) private readonly storage: FileStorage,
        @Inject(REDIS) private readonly redis: Redis,
    ) {}

    async create(tenantId: number, actor: Actor, input: CreateBackgroundJobInput): Promise<BackgroundJobDto> {
        const list = await this.listsService.get(tenantId, input.list);
        if (effectivePermissions(list.settings, actor).view === 'none') {
            throw new NotFoundException({ code: 'list_not_found', message: 'La lista no existe.', data: { status: 404 } });
        }
        assertJobAllowed(actor, input, this.structure);
        const id = await this.tenantDb.withTenant(tenantId, async (tx) => {
            if (input.kind !== 'export' && (await tenantIsReadOnly(tx, tenantId))) throw readOnlyError();
            // Dos pedidos a la vez de la misma persona no pasan juntos el tope.
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`background_jobs:${tenantId}:${actor.userId}`}, 0))`);
            const [active] = await tx
                .select({ n: sql<number>`count(*)::int` })
                .from(backgroundJobs)
                .where(and(this.own(tenantId, actor), inArray(backgroundJobs.status, ['queued', 'running'])));
            if ((active?.n ?? 0) >= BACKGROUND_MAX_ACTIVE) {
                throw new ConflictException({
                    code: 'too_many_jobs',
                    message: `Ya tienes ${BACKGROUND_MAX_ACTIVE} tareas en marcha. Espera a que termine una o detén la que no necesites.`,
                    data: { status: 409 },
                });
            }
            const [row] = await tx
                .insert(backgroundJobs)
                .values({
                    tenantId,
                    userId: actor.userId,
                    listId: list.id,
                    kind: input.kind,
                    title: jobTitle(input).slice(0, 300),
                    total: 'ids' in input ? input.ids.length : 'item_ids' in input ? input.item_ids.length : 0,
                    // La lista por su id: renombrarla mientras espera no rompe nada.
                    payload: storable({ ...input, list: String(list.id) }) as Record<string, unknown>,
                })
                .returning({ id: backgroundJobs.id });
            return row!.id;
        });
        await this.queue.enqueue(tenantId, id, 0);
        this.realtime.jobs(tenantId, actor.userId);
        return this.get(tenantId, actor, id);
    }

    async list(tenantId: number, actor: Actor): Promise<BackgroundJobDto[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.select(tx)
                .where(
                    and(
                        this.own(tenantId, actor),
                        eq(backgroundJobs.dismissed, false),
                        sql`${backgroundJobs.createdAt} > now() - make_interval(days => ${BACKGROUND_KEEP_DAYS})`,
                    ),
                )
                .orderBy(desc(backgroundJobs.id))
                .limit(LIST_LIMIT),
        );
        return rows.map(toDto);
    }

    async get(tenantId: number, actor: Actor, id: number, watching = false): Promise<BackgroundJobDto> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) => this.select(tx).where(and(this.own(tenantId, actor), eq(backgroundJobs.id, id))).limit(1));
        if (!row) throw notFound();
        if (watching && (row.status === 'queued' || row.status === 'running')) {
            await this.redis.set(watchKey(id), '1', 'EX', WATCH_TTL_S).catch(() => undefined);
        }
        return toDto(row);
    }

    /** Detener: lo que está en marcha termina su tanda; lo que esperaba se cancela en el momento. */
    async cancel(tenantId: number, actor: Actor, id: number): Promise<BackgroundJobDto> {
        const job = await this.get(tenantId, actor, id);
        if (job.status !== 'queued' && job.status !== 'running') return job;
        const ended = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .update(backgroundJobs)
                .set({
                    cancelRequested: true,
                    // Nunca empezó: no hay nada que cerrar.
                    status: sql`CASE WHEN ${backgroundJobs.turn} = 0 THEN 'cancelled' ELSE ${backgroundJobs.status} END`,
                    finishedAt: sql`CASE WHEN ${backgroundJobs.turn} = 0 THEN now() ELSE ${backgroundJobs.finishedAt} END`,
                    payload: sql`CASE WHEN ${backgroundJobs.turn} = 0 THEN '{}'::jsonb ELSE ${backgroundJobs.payload} END`,
                })
                .where(and(this.own(tenantId, actor), eq(backgroundJobs.id, id), inArray(backgroundJobs.status, ['queued', 'running'])))
                .returning({ status: backgroundJobs.status, turn: backgroundJobs.turn });
            return row ?? null;
        });
        // Entre turnos nadie lo está mirando: se despierta para que cierre ya.
        if (ended && ended.status !== 'cancelled') await this.queue.enqueue(tenantId, id, ended.turn);
        this.realtime.jobs(tenantId, actor.userId);
        return this.get(tenantId, actor, id);
    }

    /** Sacarlo de la bandeja (sólo lo terminado). El cambio que hizo no se toca. */
    async dismiss(tenantId: number, actor: Actor, id: number | 'finished'): Promise<void> {
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(backgroundJobs)
                .set({ dismissed: true })
                .where(
                    and(
                        this.own(tenantId, actor),
                        inArray(backgroundJobs.status, ['done', 'failed', 'cancelled']),
                        id === 'finished' ? undefined : eq(backgroundJobs.id, id),
                    ),
                ),
        );
        this.realtime.jobs(tenantId, actor.userId);
    }

    async file(tenantId: number, actor: Actor, id: number): Promise<{ name: string; mime: string; size: number | null; stream: Readable }> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    kind: backgroundJobs.kind,
                    key: backgroundJobs.fileKey,
                    name: backgroundJobs.fileName,
                    mime: backgroundJobs.fileMime,
                    size: backgroundJobs.fileSize,
                    expiresAt: backgroundJobs.fileExpiresAt,
                })
                .from(backgroundJobs)
                .where(and(this.own(tenantId, actor), eq(backgroundJobs.id, id)))
                .limit(1),
        );
        if (!row) throw notFound();
        // Le quitaron el permiso de exportar después de pedirla: tampoco la baja.
        if (row.kind === 'export' && !can(actor, 'export_records')) throw forbidden('Tu rol no puede exportar registros.');
        const expired = !row.key || (row.expiresAt !== null && row.expiresAt.getTime() <= Date.now());
        if (expired || (this.storage.probe && !(await this.storage.probe(row.key!)))) {
            throw new GoneException({ code: 'job_file_gone', message: 'Este archivo ya no está disponible. Vuelve a hacer la tarea para tenerlo de nuevo.', data: { status: 410 } });
        }
        return { name: row.name ?? 'archivo', mime: row.mime ?? 'application/octet-stream', size: row.size, stream: this.storage.read(row.key!) };
    }

    private own(tenantId: number, actor: Actor) {
        return and(eq(backgroundJobs.tenantId, tenantId), eq(backgroundJobs.userId, actor.userId));
    }

    private select(tx: Tx) {
        return tx
            .select(publicColumns)
            .from(backgroundJobs)
            .leftJoin(lists, and(eq(lists.id, backgroundJobs.listId), eq(lists.tenantId, backgroundJobs.tenantId)))
            .$dynamic();
    }
}

type PublicRow = { [K in keyof typeof publicColumns]: (typeof publicColumns)[K]['_']['data'] | null };

function toDto(raw: unknown): BackgroundJobDto {
    const r = raw as PublicRow;
    const file = r.fileKey && r.fileExpiresAt && r.fileExpiresAt.getTime() > Date.now();
    return {
        id: r.id!,
        kind: r.kind as BackgroundJobKind,
        title: r.title!,
        list: r.listId !== null ? { id: r.listId, slug: r.listSlug!, name: r.listName! } : null,
        status: r.status as BackgroundJobStatus,
        done: r.done!,
        total: r.total!,
        stopping: r.cancelRequested === true && (r.status === 'queued' || r.status === 'running'),
        error: r.error,
        result: r.result,
        file: file ? { name: r.fileName ?? 'archivo', size: Number(r.fileSize ?? 0), rows: r.fileRows, expires_at: r.fileExpiresAt!.toISOString() } : null,
        edit_id: r.editId,
        created_at: r.createdAt!.toISOString(),
        started_at: r.startedAt?.toISOString() ?? null,
        finished_at: r.finishedAt?.toISOString() ?? null,
    };
}

function notFound(): NotFoundException {
    return new NotFoundException({ code: 'job_not_found', message: 'Esa tarea ya no existe.', data: { status: 404 } });
}
