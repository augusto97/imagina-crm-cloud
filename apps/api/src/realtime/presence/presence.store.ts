import type { PresenceEdit, PresenceSeat } from '@imagina-base/shared';
import type { ChainableCommander, Redis } from 'ioredis';

/**
 * ADR-S128 — Quién está dónde, para TODOS los procesos: un hash de Redis por
 * lugar (`pres:<empresa>:<lugar>`), con una entrada por pestaña (el id del
 * socket). Cada entrada lleva su propio vencimiento y el proceso que la puso la
 * renueva; si ese proceso muere de golpe, nadie la renueva y se deja de contar.
 * El hash entero también vence: no queda nada que limpiar (ni `KEYS` ni `SCAN`).
 */
export const PRESENCE_SEAT_TTL_MS = 70_000;
const KEY_TTL_S = 90;
/** Tope de pestañas guardadas por lugar: más allá no aporta y el aviso pesaría. */
export const PRESENCE_MAX_SEATS = 200;

interface Stored {
    u: number;
    n: string;
    g?: 1;
    e?: PresenceEdit[];
    /** Vence (ms). */
    x: number;
}

export type PresenceRedis = Pick<Redis, 'hgetall' | 'hdel' | 'multi'>;

export class PresenceStore {
    constructor(private readonly redis: PresenceRedis) {}

    /** Pone (o renueva) estas pestañas. */
    async put(place: string, seats: ReadonlyMap<string, PresenceSeat>, now = Date.now()): Promise<void> {
        if (seats.size === 0) return;
        const values: string[] = [];
        for (const [id, s] of seats) {
            const row: Stored = { u: s.userId, n: s.name, ...(s.guest ? { g: 1 as const } : {}), ...(s.editing.length > 0 ? { e: [...s.editing] } : {}), x: now + PRESENCE_SEAT_TTL_MS };
            values.push(id, JSON.stringify(row));
        }
        // En UN paso: un hash sin vencimiento quedaría para siempre.
        await run(this.redis.multi().hset(keyOf(place), ...values).expire(keyOf(place), KEY_TTL_S));
    }

    async remove(place: string, ids: readonly string[]): Promise<void> {
        if (ids.length > 0) await this.redis.hdel(keyOf(place), ...ids);
    }

    /** Las pestañas vivas. Las vencidas (su proceso murió) se borran al pasar. */
    async read(place: string, now = Date.now()): Promise<Map<string, PresenceSeat>> {
        const raw = await this.redis.hgetall(keyOf(place));
        const out = new Map<string, PresenceSeat>();
        const dead: string[] = [];
        for (const [id, text] of Object.entries(raw)) {
            const s = parse(text);
            if (!s || s.x <= now) dead.push(id);
            else if (out.size < PRESENCE_MAX_SEATS) out.set(id, { userId: s.u, name: s.n, guest: s.g === 1, editing: s.e ?? [] });
        }
        if (dead.length > 0) await this.remove(place, dead);
        return out;
    }
}

const keyOf = (place: string): string => `pres:${place}`;

function parse(text: string): Stored | null {
    try {
        return JSON.parse(text) as Stored;
    } catch {
        return null;
    }
}

/** `exec()` no lanza por un comando que falló: se mira cada respuesta. */
async function run(multi: ChainableCommander): Promise<void> {
    for (const [err] of (await multi.exec()) ?? []) if (err) throw err;
}
