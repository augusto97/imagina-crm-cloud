import { Controller, Get, HttpCode, Inject, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type Redis from 'ioredis';
import { DRIZZLE, type Db } from '../db/client';
import { REDIS } from '../redis/redis.module';

/**
 * Sondas de salud (F5). `/health` da el detalle; `/health/live` responde 200
 * mientras el proceso viva (liveness, k8s no lo reinicia por deps caídas);
 * `/health/ready` chequea Postgres+Redis y responde 503 si alguno falla
 * (readiness — sale del balanceador hasta recuperarse).
 */
@Controller('health')
export class HealthController {
    constructor(
        @Inject(DRIZZLE) private readonly db: Db,
        @Inject(REDIS) private readonly redis: Redis,
    ) {}

    @Get()
    async health(): Promise<{ status: string; postgres: boolean; redis: boolean }> {
        const { postgres, redis } = await this.probe();
        return { status: postgres && redis ? 'ok' : 'degraded', postgres, redis };
    }

    @Get('live')
    live(): { status: 'ok' } {
        return { status: 'ok' };
    }

    @Get('ready')
    @HttpCode(200)
    async ready(): Promise<{ status: 'ready'; postgres: boolean; redis: boolean }> {
        const { postgres, redis } = await this.probe();
        if (!postgres || !redis) {
            throw new ServiceUnavailableException({
                code: 'not_ready',
                message: 'Dependencias no disponibles',
                data: { status: 503, errors: { postgres: String(postgres), redis: String(redis) } },
            });
        }
        return { status: 'ready', postgres, redis };
    }

    /**
     * El resultado se guarda un segundo (y los pedidos que llegan mientras se
     * mide esperan la MISMA medición): desde afuera la sonda cuenta en el
     * límite por IP, pero miles de IPs distintas pidiéndola no pueden
     * convertirse en miles de consultas a la base y a Redis.
     */
    private last: { at: number; result: Promise<Probe> } | null = null;

    private probe(): Promise<Probe> {
        const now = Date.now();
        if (this.last && now - this.last.at < PROBE_CACHE_MS) return this.last.result;
        const result = this.measure();
        this.last = { at: now, result };
        return result;
    }

    private async measure(): Promise<Probe> {
        // Con tope: una dependencia COLGADA (pausada, sin responder) no puede
        // dejar a la sonda esperando — el balanceador necesita el 503 ya.
        const [postgres, redis] = await Promise.all([
            withinTimeout(this.db.execute(sql`select 1`), PROBE_TIMEOUT_MS),
            withinTimeout(this.redis.ping(), PROBE_TIMEOUT_MS),
        ]);
        return { postgres, redis };
    }
}

interface Probe {
    postgres: boolean;
    redis: boolean;
}

const PROBE_TIMEOUT_MS = 2500;
/** Cuánto vale una medición de la salud (ver `probe`). */
export const PROBE_CACHE_MS = 1000;

/** true si la promesa se cumple antes de `ms`; false si falla o tarda más. */
export async function withinTimeout(p: Promise<unknown>, ms: number): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
    });
    try {
        return await Promise.race([p.then(() => true, () => false), timeout]);
    } finally {
        clearTimeout(timer);
    }
}
