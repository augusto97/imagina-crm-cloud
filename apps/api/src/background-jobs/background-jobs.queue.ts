import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Queue, type Worker } from 'bullmq';
import IORedis from 'ioredis';
import { ENV, type Env } from '../config/env';
import { createWorker, isShuttingDown, registerScheduler, workersEnabled } from '../redis/queue-runtime';
import { guardRedis } from '../redis/redis.util';
import { BackgroundJobsRunner } from './background-jobs.runner';

const QUEUE = 'background-jobs';
/** Trabajos a la vez en este servidor: uno grande nunca deja sin sitio al resto de la app. */
const CONCURRENCY = 2;

/**
 * v0.1.526 — La cola sólo DESPIERTA al motor: lo que hay que hacer y por dónde
 * va está en la base. Cada turno lleva su número en el id del trabajo, así que
 * encolar dos veces el mismo turno no lo hace dos veces.
 */
@Injectable()
export class BackgroundJobsQueue implements OnModuleInit, OnApplicationShutdown {
    private readonly logger = new Logger(BackgroundJobsQueue.name);
    private queue: Queue | null = null;
    private worker: Worker | null = null;
    private readonly connections: IORedis[] = [];
    private boot: NodeJS.Timeout | null = null;

    constructor(
        @Inject(ENV) private readonly env: Env,
        private readonly runner: BackgroundJobsRunner,
    ) {}

    async onModuleInit(): Promise<void> {
        if (this.env.NODE_ENV === 'test') return;
        try {
            const conn = () => {
                const c = guardRedis(new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null }), this.logger, QUEUE);
                this.connections.push(c);
                return c;
            };
            this.queue = new Queue(QUEUE, { connection: conn(), defaultJobOptions: { removeOnComplete: true, removeOnFail: true } });
            this.queue.on('error', (err) => this.logger.warn(`Cola de trabajos en segundo plano con error: ${err.message}`));
            this.worker = createWorker(
                QUEUE,
                async (job) => {
                    if (job.name === 'sweep') return this.sweep();
                    if (job.name === 'cleanup') {
                        const out = await this.runner.cleanup();
                        if (out.files + out.jobs > 0) this.logger.log(`Trabajos en segundo plano: ${out.files} archivos vencidos y ${out.jobs} trabajos viejos borrados.`);
                        return;
                    }
                    const { tenantId, jobId } = job.data as { tenantId: number; jobId: number };
                    const res = await this.runner.runTurn(tenantId, jobId);
                    if (res.again) await this.enqueue(tenantId, jobId, res.turn);
                },
                { connection: conn(), concurrency: CONCURRENCY },
            );
            this.worker?.on('failed', (_job, err) => this.logger.error(`Un trabajo en segundo plano falló: ${err.message}`));
            this.worker?.on('error', (err) => this.logger.warn(`Worker de trabajos en segundo plano con error: ${err.message}`));
            registerScheduler(this.queue, 'sweep', { every: 120_000 }, { name: 'sweep', data: {} }, this.logger);
            registerScheduler(this.queue, 'cleanup', { pattern: '43 4 * * *' }, { name: 'cleanup', data: {} }, this.logger);
            if (workersEnabled()) {
                // Lo que un reinicio dejó a mitad sigue apenas vuelve el servidor.
                this.boot = setTimeout(() => void this.sweep().catch((err: unknown) => this.logger.warn(`No se retomaron los trabajos pendientes: ${String(err)}`)), 4_000);
                this.boot.unref?.();
            }
        } catch (err) {
            this.logger.warn(`Trabajos en segundo plano sin cola (sin Redis): ${String(err)}`);
        }
    }

    /** `turn` = los turnos ya tomados: el id cambia en cada vuelta. */
    async enqueue(tenantId: number, jobId: number, turn: number): Promise<void> {
        if (!this.queue || isShuttingDown()) return;
        try {
            await this.queue.add('run', { tenantId, jobId }, { jobId: `job-${jobId}-${turn}` });
        } catch (err) {
            // Queda en la base: el barrido lo encola cuando Redis vuelva.
            this.logger.warn(`El trabajo ${jobId} no se pudo encolar (se reintenta solo): ${String(err)}`);
        }
    }

    private async sweep(): Promise<void> {
        for (const j of await this.runner.pending()) await this.enqueue(j.tenantId, j.id, j.turn);
    }

    async onApplicationShutdown(): Promise<void> {
        if (this.boot) clearTimeout(this.boot);
        await this.worker?.close();
        await this.queue?.close();
        await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
    }
}
