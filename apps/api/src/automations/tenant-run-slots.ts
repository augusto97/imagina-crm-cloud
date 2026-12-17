import { DelayedError, type Job, type Queue } from 'bullmq';
import type Redis from 'ioredis';

/**
 * Seguridad (paquete B) — Cupos por empresa en el worker de automatizaciones.
 *
 * Los turnos de `AutomationDispatcher.addFair` ordenan la cola (la primera
 * tarea de cada empresa sale antes que la segunda de cualquiera), pero una
 * vez que el worker TOMA una tarea la corre hasta el final: una empresa con
 * corridas largas (webhooks lentos, repeticiones) podía terminar ocupando los
 * `AUTOMATIONS_CONCURRENCY` lugares y dejar a todas las demás esperando.
 *
 * Ahora cada empresa tiene a lo sumo `cap` tareas CORRIENDO a la vez, en todos
 * los procesos (el cupo vive en Redis). La que llega con la empresa en su tope
 * no ocupa el lugar: vuelve a la cola demorada (`moveToDelayed`) y queda
 * anotada como «en espera de cupo»; cuando una tarea de esa empresa termina,
 * despierta (`promote`) a la que más esperó. La demora es sólo la red de
 * seguridad por si ese aviso se pierde: crece con cada vuelta (1 s, 2 s, 4 s…
 * hasta 2 min) para que una fila de miles no gire en vacío.
 *
 * Cada cupo es un ARRIENDO con vencimiento (un conjunto ordenado por la hora
 * en que vence): el worker lo renueva mientras la tarea corre; si el proceso
 * se cae, el cupo se libera solo al vencer, sin dejar a la empresa castigada.
 * Sin Redis, o si Redis falla, deja pasar (no se pierde trabajo por no poder
 * preguntar).
 */

/** Cuánto vale un arriendo sin renovar (el worker lo renueva cada tercio). */
export const SLOT_LEASE_MS = 3 * 60_000;
/** La red de seguridad de la demora (si el aviso de cupo libre se pierde). */
const DEFER_BASE_MS = 1000;
const DEFER_MAX_MS = 2 * 60_000;
/** Cuánto se recuerda la fila de espera de una empresa sin movimiento. */
const WAITING_TTL_S = 24 * 3600;

const slotsKey = (tenantId: number): string => `autoq:slots:${tenantId}`;
const waitingKey = (tenantId: number): string => `autoq:waiting:${tenantId}`;

/**
 * Toma (o renueva) un cupo. KEYS[1] = cupos de la empresa, KEYS[2] = su fila
 * de espera; ARGV = ahora (ms), arriendo (ms), tope, id de la tarea. 1 = tiene
 * cupo (y sale de la fila de espera), 0 = la empresa está en su tope. Primero
 * barre los arriendos vencidos.
 */
const ACQUIRE_LUA = `
local now = tonumber(ARGV[1])
local lease = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if not redis.call('ZSCORE', KEYS[1], ARGV[4]) and redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], now + lease, ARGV[4])
redis.call('PEXPIRE', KEYS[1], lease)
redis.call('ZREM', KEYS[2], ARGV[4])
return 1
`;

/** Renueva el arriendo de una tarea que sigue corriendo (sólo si todavía lo tiene). */
const RENEW_LUA = `
if redis.call('ZSCORE', KEYS[1], ARGV[3]) then
  redis.call('ZADD', KEYS[1], tonumber(ARGV[1]) + tonumber(ARGV[2]), ARGV[3])
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
end
return 1
`;

type SlotsRedis = Pick<Redis, 'eval' | 'zrem' | 'zadd' | 'zpopmin' | 'expire'>;

export class TenantRunSlots {
    constructor(
        private readonly redis: SlotsRedis | null,
        readonly cap: number,
        private readonly leaseMs: number = SLOT_LEASE_MS,
        private readonly now: () => number = Date.now,
    ) {}

    /** true = la tarea puede correr ya (tomó un cupo); false = la empresa está en su tope. */
    async acquire(tenantId: number, jobId: string): Promise<boolean> {
        if (!this.redis) return true;
        try {
            const res = await this.redis.eval(ACQUIRE_LUA, 2, slotsKey(tenantId), waitingKey(tenantId), String(this.now()), String(this.leaseMs), String(this.cap), jobId);
            return Number(res) === 1;
        } catch {
            return true;
        }
    }

    /** La tarea sigue corriendo: su cupo no vence. */
    async renew(tenantId: number, jobId: string): Promise<void> {
        if (!this.redis) return;
        await this.redis.eval(RENEW_LUA, 1, slotsKey(tenantId), String(this.now()), String(this.leaseMs), jobId).catch(() => undefined);
    }

    /** La tarea terminó (bien o mal): libera su cupo. */
    async release(tenantId: number, jobId: string): Promise<void> {
        if (!this.redis) return;
        await this.redis.zrem(slotsKey(tenantId), jobId).catch(() => undefined);
    }

    /** Anota una tarea demorada por falta de cupo (la primera vez cuenta su hora de llegada). */
    async park(tenantId: number, jobId: string): Promise<void> {
        if (!this.redis) return;
        try {
            await this.redis.zadd(waitingKey(tenantId), 'NX', this.now(), jobId);
            await this.redis.expire(waitingKey(tenantId), WAITING_TTL_S);
        } catch {
            // la demora la despierta igual
        }
    }

    /**
     * La que más esperó de la empresa (o null). Quien llama la despierta; si
     * ya no estaba demorada (la despertó su propia demora), pide la siguiente.
     */
    async nextWaiting(tenantId: number): Promise<string | null> {
        if (!this.redis) return null;
        try {
            const res = await this.redis.zpopmin(waitingKey(tenantId), 1);
            return res.length > 0 ? String(res[0]) : null;
        } catch {
            return null;
        }
    }
}

/**
 * La demora de una tarea que no tuvo cupo: crece con cada vuelta (`attempt`
 * = cuántas veces la tomó el worker) con un poco de azar, hasta 2 minutos.
 */
export function slotDeferMs(attempt: number, random: () => number = Math.random): number {
    const n = Math.max(0, Math.min(16, Math.floor(attempt) - 1));
    const base = Math.min(DEFER_MAX_MS, DEFER_BASE_MS * 2 ** n);
    return Math.round(base * (0.8 + 0.4 * random()));
}

type SlotJob = Pick<Job, 'id' | 'data' | 'attemptsStarted' | 'moveToDelayed'>;

/** La empresa de una tarea de la cola (null = una tarea global: los relojes). */
export function jobTenant(data: unknown): number | null {
    const t = (data as { tenantId?: unknown } | null | undefined)?.tenantId;
    return typeof t === 'number' && Number.isInteger(t) && t > 0 ? t : null;
}

/**
 * Corre una tarea de la cola dentro del cupo de su empresa. Sin cupo, la
 * devuelve a la cola demorada (lanza `DelayedError`, que BullMQ entiende como
 * «no terminó ni falló») sin ocupar el lugar. Al terminar libera el cupo y
 * despierta a la que más esperó de la misma empresa.
 */
export async function runWithTenantSlot<R>(
    slots: TenantRunSlots,
    queue: Pick<Queue, 'getJob'> | null,
    job: SlotJob,
    token: string | undefined,
    run: () => Promise<R>,
): Promise<R> {
    const tenantId = jobTenant(job.data);
    const jobId = job.id;
    if (tenantId === null || !jobId) return run();
    if (!(await slots.acquire(tenantId, jobId))) {
        await job.moveToDelayed(Date.now() + slotDeferMs(job.attemptsStarted), token);
        await slots.park(tenantId, jobId);
        throw new DelayedError();
    }
    const renew = setInterval(() => void slots.renew(tenantId, jobId), Math.max(1000, Math.floor(SLOT_LEASE_MS / 3)));
    renew.unref?.();
    try {
        return await run();
    } finally {
        clearInterval(renew);
        await slots.release(tenantId, jobId);
        if (queue) void wakeNext(slots, queue, tenantId);
    }
}

/** Despierta a la tarea de la empresa que más esperó un cupo (si sigue demorada). */
export async function wakeNext(slots: TenantRunSlots, queue: Pick<Queue, 'getJob'>, tenantId: number): Promise<string | null> {
    for (let i = 0; i < 5; i++) {
        const id = await slots.nextWaiting(tenantId);
        if (id === null) return null;
        try {
            const job = await queue.getJob(id);
            if (!job || (await job.getState()) !== 'delayed') continue;
            await job.promote();
            return id;
        } catch {
            // ya no estaba demorada (la despertó su propia demora): la siguiente
        }
    }
    return null;
}
