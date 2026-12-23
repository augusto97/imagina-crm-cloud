import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { BACKGROUND_FILE_DAYS, BACKGROUND_KEEP_DAYS, type BackgroundJobKind } from '@imagina-base/shared';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type Redis from 'ioredis';
import { DRIZZLE, type Db, type Tx } from '../db/client';
import { backgroundJobs } from '../db/schema';
import type { BackgroundJobRow } from '../db/schema/background-jobs';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { BulkStructureService } from '../records/bulk-structure.service';
import { isShuttingDown } from '../redis/queue-runtime';
import { REDIS } from '../redis/redis.module';
import { loadTeamActor } from '../tenancy/current-actor';
import { tenantIsReadOnly } from '../tenancy/read-only';
import { TenantDb } from '../tenancy/tenant-db.service';
import { JobHandlers } from './job-handlers';
import { assertJobAllowed, readOnlyError, storable, watchKey } from './job-rules';
import { JobStopped, type JobFinish, type JobInput, type JobOutputFile, type JobProgress, type JobStep } from './job-types';

/** Cuánto trabaja un turno antes de dejar pasar a otro (una empresa no ocupa la cola entera). */
const TURN_MS = 20_000;
/** Plazo del turno: si el proceso muere, a los 90 s otro puede seguir. Se renueva solo mientras vive. */
const LEASE_S = 90;
const HEARTBEAT_MS = 25_000;
/** Cortes seguidos antes de darlo por fallido (un archivo que tumba el proceso no vuelve a entrar para siempre). */
const MAX_INTERRUPTIONS = 3;
/** Cada cuánto se avisa el avance a la pantalla. */
const NOTIFY_MS = 1_200;

const UNEXPECTED = 'Algo falló de nuestro lado y la tarea no pudo terminar. Lo que alcanzó a hacer quedó guardado.';

export type TurnResult = { again: true; turn: number } | { again: false };

/**
 * v0.1.526 (ADR-S128) — El motor. Un trabajo avanza de a pasos cortos; después
 * de cada uno se guarda por dónde va. Un turno dura unos segundos y vuelve a la
 * cola. Quien trabaja tiene un plazo a su nombre (`lease`): dos procesos nunca
 * hacen el mismo trabajo, y si uno se cae el otro sigue desde lo guardado.
 */
@Injectable()
export class BackgroundJobsRunner {
    private readonly logger = new Logger(BackgroundJobsRunner.name);

    constructor(
        private readonly tenantDb: TenantDb,
        @Inject(DRIZZLE) private readonly db: Db,
        private readonly handlers: JobHandlers,
        private readonly structure: BulkStructureService,
        private readonly notifications: NotificationsService,
        private readonly realtime: RealtimeService,
        @Inject(FILE_STORAGE) private readonly storage: FileStorage,
        @Inject(REDIS) private readonly redis: Redis,
    ) {}

    /** Un turno de trabajo. `again` = falta: hay que volver a encolarlo. */
    async runTurn(tenantId: number, jobId: number, budgetMs = TURN_MS): Promise<TurnResult> {
        const token = randomBytes(12).toString('hex');
        const taken = await this.take(tenantId, jobId, token);
        if (!taken) return { again: false };
        const { job } = taken;
        const turn = new Turn(this.tenantDb, tenantId, jobId, token, () => this.ping(tenantId, job.userId));
        turn.cancelled = job.cancelRequested;
        const heartbeat = setInterval(() => void turn.renew().catch(() => undefined), HEARTBEAT_MS);
        heartbeat.unref?.();
        try {
            if (job.interruptions > MAX_INTERRUPTIONS) {
                await this.finish(turn, job, 'failed', null, UNEXPECTED);
                return { again: false };
            }
            return await this.work(turn, job, taken.interrupted, budgetMs);
        } catch (err) {
            if (err instanceof JobStopped) {
                // Lo tomó otro proceso, o el servidor se apaga a mitad de un paso
                // largo (una exportación): se suelta y se retoma después.
                if (err.reason === 'shutdown') await turn.release(false).catch(() => undefined);
                return { again: false };
            }
            this.logger.error(`Trabajo ${jobId} (${job.kind}) interrumpido: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            // No era un «no se puede» sino una falla (la base cortó, por ejemplo):
            // queda como interrumpido y se reintenta.
            await turn.release(true).catch(() => undefined);
            return { again: true, turn: job.turn };
        } finally {
            clearInterval(heartbeat);
        }
    }

    private async work(turn: Turn, job: BackgroundJobRow, interrupted: boolean, budgetMs: number): Promise<TurnResult> {
        const kind = job.kind as BackgroundJobKind;
        const input = job.payload as unknown as JobInput;
        const handler = this.handlers.for(kind);
        let ctx: JobStep;
        try {
            const actor = await this.tenantDb.withTenant(turn.tenantId, async (tx) => {
                const a = await loadTeamActor(tx, turn.tenantId, job.userId);
                if (!a) return null;
                // Pudo cambiar desde que lo pidió: el permiso y el estado de la empresa.
                assertJobAllowed(a, input, this.structure);
                if (kind !== 'export' && (await tenantIsReadOnly(tx, turn.tenantId))) throw readOnlyError();
                return a;
            });
            if (!actor) {
                await this.finish(turn, job, 'failed', null, 'Ya no tienes acceso a esta empresa.');
                return { again: false };
            }
            ctx = {
                tenantId: turn.tenantId,
                jobId: turn.jobId,
                actor,
                input,
                state: job.state,
                done: job.done,
                total: job.total,
                interrupted,
                memo: {},
                saveWithin: (tx, p) => turn.save(p, tx),
                pulse: (done, total) => turn.pulse(done, total),
            };
        } catch (err) {
            if (!(err instanceof HttpException)) throw err;
            await this.finish(turn, job, 'failed', null, messageOf(err));
            return { again: false };
        }

        const deadline = Date.now() + budgetMs;
        for (let n = 0; ; n++) {
            if (turn.cancelled) {
                await this.finish(turn, job, 'cancelled', await handler.stop(ctx), null);
                return { again: false };
            }
            if (isShuttingDown()) {
                await turn.release(false);
                return { again: false };
            }
            if (n > 0 && Date.now() >= deadline) {
                await turn.release(false);
                return { again: true, turn: job.turn };
            }
            try {
                const res = await handler.step(ctx);
                ctx.interrupted = false;
                ctx.state = res.progress.state;
                ctx.done = res.progress.done;
                ctx.total = res.progress.total;
                if (res.finish) {
                    await this.finish(turn, job, 'done', res.finish, null, res.progress);
                    return { again: false };
                }
                if (!res.saved) await turn.save(res.progress);
                turn.announce();
            } catch (err) {
                if (err instanceof JobStopped && err.reason === 'cancel') {
                    await this.finish(turn, job, 'cancelled', await handler.stop(ctx), null);
                    return { again: false };
                }
                if (!(err instanceof HttpException)) throw err;
                // Un «no se puede» (límite del plan, lista borrada, permiso quitado):
                // no se reintenta. Lo hecho hasta aquí se cuenta y se puede deshacer.
                const partial = ctx.done > 0 ? await handler.stop(ctx).catch(() => null) : null;
                await this.finish(turn, job, 'failed', partial, messageOf(err));
                return { again: false };
            }
        }
    }

    /** Toma el trabajo si nadie lo tiene. `interrupted` = el turno anterior se cortó sin cerrar. */
    private async take(tenantId: number, jobId: number, token: string): Promise<{ job: BackgroundJobRow; interrupted: boolean } | null> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ leaseToken: backgroundJobs.leaseToken })
                .from(backgroundJobs)
                .where(
                    and(
                        eq(backgroundJobs.tenantId, tenantId),
                        eq(backgroundJobs.id, jobId),
                        inArray(backgroundJobs.status, ['queued', 'running']),
                        sql`(${backgroundJobs.leaseUntil} IS NULL OR ${backgroundJobs.leaseUntil} < now())`,
                    ),
                )
                .for('update', { skipLocked: true })
                .limit(1);
            if (!row) return null;
            const interrupted = row.leaseToken !== null;
            const [job] = await tx
                .update(backgroundJobs)
                .set({
                    status: 'running',
                    leaseToken: token,
                    leaseUntil: sql`now() + make_interval(secs => ${LEASE_S})`,
                    turn: sql`${backgroundJobs.turn} + 1`,
                    interruptions: interrupted ? sql`${backgroundJobs.interruptions} + 1` : sql`${backgroundJobs.interruptions}`,
                    startedAt: sql`COALESCE(${backgroundJobs.startedAt}, now())`,
                })
                .where(and(eq(backgroundJobs.tenantId, tenantId), eq(backgroundJobs.id, jobId)))
                .returning();
            return job ? { job, interrupted } : null;
        });
    }

    private async finish(
        turn: Turn,
        job: BackgroundJobRow,
        status: 'done' | 'failed' | 'cancelled',
        finish: JobFinish | null,
        error: string | null,
        progress?: JobProgress,
    ): Promise<void> {
        const file = finish?.file ? await this.store(turn, finish.file) : null;
        const editId = progress?.editId ?? turn.editId ?? job.editId;
        const saved = await this.tenantDb.withTenant(turn.tenantId, (tx) =>
            tx
                .update(backgroundJobs)
                .set({
                    status,
                    result: (finish?.result ? storable(finish.result) : null) as Record<string, unknown> | null,
                    error,
                    ...(progress ? { done: progress.done, total: progress.total } : {}),
                    editId: editId ?? null,
                    payload: {},
                    state: {},
                    leaseToken: null,
                    leaseUntil: null,
                    finishedAt: new Date(),
                    ...(file
                        ? {
                              fileKey: file.key,
                              fileName: file.name.slice(0, 250),
                              fileMime: file.mime,
                              fileSize: file.size,
                              fileRows: file.rows,
                              fileExpiresAt: sql`now() + make_interval(days => ${BACKGROUND_FILE_DAYS})`,
                          }
                        : {}),
                })
                .where(turn.mine())
                .returning({ id: backgroundJobs.id }),
        );
        if (saved.length === 0) {
            if (file) await this.storage.delete(file.key).catch(() => undefined);
            throw new JobStopped('lost');
        }
        this.realtime.jobs(turn.tenantId, job.userId);
        if (status !== 'cancelled') await this.notify(turn, job, status, error ?? finish?.summary ?? '').catch((e: unknown) => this.logger.warn(`Aviso del trabajo ${turn.jobId} sin enviar: ${String(e)}`));
    }

    private async store(turn: Turn, file: JobOutputFile): Promise<{ key: string; name: string; mime: string; rows: number | null; size: number }> {
        if ('key' in file) return file;
        const ext = /\.([a-z0-9]{1,5})$/i.exec(file.name)?.[1]?.toLowerCase() ?? 'bin';
        const key = `jobs/${turn.tenantId}/${turn.jobId}-${randomBytes(12).toString('hex')}.${ext}`;
        const size = await this.storage.write(key, Readable.from([file.bytes]));
        return { key, name: file.name, mime: file.mime, rows: file.rows, size };
    }

    /** La campana (y el push): sólo si la persona no está mirando el avance en este momento. */
    private async notify(turn: Turn, job: BackgroundJobRow, status: 'done' | 'failed', text: string): Promise<void> {
        const watching = await this.redis.get(watchKey(turn.jobId)).catch(() => null);
        if (watching) return;
        await this.notifications.deliver(turn.tenantId, 'job', [job.userId], {
            listId: job.listId,
            recordId: null,
            actorId: null,
            title: status === 'done' ? `Listo: ${lowerFirst(job.title)}` : `No se pudo ${lowerFirst(job.title)}`,
            body: text,
        });
    }

    private ping(tenantId: number, userId: number): void {
        this.realtime.jobs(tenantId, userId);
    }

    // ── Barridos ────────────────────────────────────────────────────────────

    /** Los que tendrían que estar andando y nadie tiene (un reinicio, la cola vacía). */
    async pending(limit = 500): Promise<Array<{ id: number; tenantId: number; turn: number }>> {
        return this.db
            .select({ id: backgroundJobs.id, tenantId: backgroundJobs.tenantId, turn: backgroundJobs.turn })
            .from(backgroundJobs)
            .where(and(inArray(backgroundJobs.status, ['queued', 'running']), sql`(${backgroundJobs.leaseUntil} IS NULL OR ${backgroundJobs.leaseUntil} < now())`))
            .orderBy(backgroundJobs.id)
            .limit(limit);
    }

    /** Borra los archivos vencidos y los trabajos viejos. */
    async cleanup(batch = 500): Promise<{ files: number; jobs: number }> {
        const out = { files: 0, jobs: 0 };
        for (;;) {
            const rows = await this.db
                .select({ id: backgroundJobs.id, key: backgroundJobs.fileKey })
                .from(backgroundJobs)
                .where(and(lt(backgroundJobs.fileExpiresAt, sql`now()`), sql`${backgroundJobs.fileKey} IS NOT NULL`))
                .limit(batch);
            for (const r of rows) if (r.key) await this.storage.delete(r.key).catch(() => undefined);
            if (rows.length > 0) {
                await this.db
                    .update(backgroundJobs)
                    .set({ fileKey: null })
                    .where(inArray(backgroundJobs.id, rows.map((r) => r.id)));
            }
            out.files += rows.length;
            if (rows.length < batch || isShuttingDown()) break;
        }
        const gone = await this.db
            .delete(backgroundJobs)
            .where(and(inArray(backgroundJobs.status, ['done', 'failed', 'cancelled']), sql`${backgroundJobs.createdAt} < now() - make_interval(days => ${BACKGROUND_KEEP_DAYS})`, sql`${backgroundJobs.fileKey} IS NULL`))
            .returning({ id: backgroundJobs.id });
        out.jobs = gone.length;
        return out;
    }
}

/** Un turno: el plazo a nombre de este proceso y lo que se guarda en él. */
class Turn {
    cancelled = false;
    editId: number | null = null;
    private lost = false;
    private announcedAt = 0;
    private pulsedAt = 0;

    constructor(
        private readonly tenantDb: TenantDb,
        readonly tenantId: number,
        readonly jobId: number,
        private readonly token: string,
        private readonly ping: () => void,
    ) {}

    mine() {
        return and(eq(backgroundJobs.tenantId, this.tenantId), eq(backgroundJobs.id, this.jobId), eq(backgroundJobs.leaseToken, this.token));
    }

    async save(p: JobProgress, tx?: Tx): Promise<void> {
        if (p.editId) this.editId = p.editId;
        await this.write({ state: storable(p.state) as Record<string, unknown>, done: p.done, total: p.total, ...(p.editId ? { editId: p.editId } : {}), interruptions: 0 }, tx);
    }

    /** Un paso largo avisa que sigue: cada segundo guarda el avance y mira si lo detuvieron. */
    async pulse(done: number, total: number): Promise<void> {
        const now = Date.now();
        if (now - this.pulsedAt >= 1_000) {
            this.pulsedAt = now;
            await this.write({ done, total });
            this.announce();
        }
        if (this.lost) throw new JobStopped('lost');
        if (this.cancelled) throw new JobStopped('cancel');
        if (isShuttingDown()) throw new JobStopped('shutdown');
    }

    async renew(): Promise<void> {
        await this.write({}).catch((err: unknown) => {
            if (!(err instanceof JobStopped)) throw err;
            this.lost = true;
        });
    }

    /** Suelta el turno. `broken` = se cortó a mitad de un paso: el que siga lo sabe. */
    async release(broken: boolean): Promise<void> {
        await this.tenantDb.withTenant(this.tenantId, (tx) =>
            tx
                .update(backgroundJobs)
                .set(broken ? { leaseUntil: sql`now()` } : { leaseToken: null, leaseUntil: null })
                .where(this.mine()),
        );
    }

    announce(): void {
        const now = Date.now();
        if (now - this.announcedAt < NOTIFY_MS) return;
        this.announcedAt = now;
        this.ping();
    }

    private async write(set: Partial<typeof backgroundJobs.$inferInsert>, tx?: Tx): Promise<void> {
        const run = (t: Tx) =>
            t
                .update(backgroundJobs)
                .set({ ...set, leaseUntil: sql`now() + make_interval(secs => ${LEASE_S})` })
                .where(this.mine())
                .returning({ cancel: backgroundJobs.cancelRequested });
        const [row] = tx ? await run(tx) : await this.tenantDb.withTenant(this.tenantId, run);
        if (!row) throw new JobStopped('lost');
        if (row.cancel) this.cancelled = true;
    }
}

function messageOf(err: HttpException): string {
    const res = err.getResponse() as string | { message?: string | string[] };
    const m = typeof res === 'string' ? res : Array.isArray(res.message) ? res.message.join(' ') : res.message;
    return (m ?? err.message).slice(0, 500);
}

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
