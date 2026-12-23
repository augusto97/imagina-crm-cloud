import { createHash } from 'node:crypto';
import fastifyRateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isPortalApiPath, PORTAL_SESSION_COOKIE, SESSION_COOKIE } from '../auth/session.guard';
import { looksLikeSessionToken, type SessionData } from '../auth/session.service';
import type { Env } from '../config/env';
import { rateKeyForIp } from './client-ip';
import { isRateLimitExempt, officeLimitMax, RATE_LIMIT_CACHE_SIZE, rateLimitBucketFor, rateLimitKeyFor, rateLimitMaxFor } from './rate-limit-policy';

/**
 * v0.1.525 — El límite general cuenta por PERSONA cuando hay una sesión válida.
 *
 * Antes era por IP para todo: 600 pedidos por minuto para la oficina entera.
 * Con diez personas detrás del mismo internet, una edición masiva o un tablero
 * que se refresca dejaba a las demás con «Demasiados pedidos».
 *
 *  - Con sesión válida: `RATE_LIMIT_MAX` por persona, y un tope alto por IP
 *    (`officeLimitMax`) para todas las sesiones de esa dirección juntas.
 *  - Sin sesión (o con una inventada, vencida o revocada): por IP, como siempre.
 *  - Login, OAuth, avisos entrantes y salud no cambian: siguen en su bolsa.
 *
 * La sesión se COMPRUEBA (`SessionService.peek`) antes de creerle a la cookie,
 * y el resultado se recuerda unos minutos en memoria: un viaje a Redis por
 * sesión cada tanto, no uno por pedido. Preguntar por sesiones desconocidas
 * también tiene tope por IP: mandar cookies inventadas no compra ni pedidos
 * ni consultas.
 */
const REMEMBER_MS = 5 * 60_000;
const MAX_REMEMBERED = 50_000;

export interface SessionLookup {
    peek(token: string): Promise<SessionData | null>;
}

interface KnownPerson {
    person: string;
    until: number;
}

/** Quién es el dueño de cada sesión vista hace poco (por el hash del token; el token no se guarda). */
export class SessionPeople {
    private readonly known = new Map<string, KnownPerson>();
    private readonly asking = new Map<string, Promise<string | null>>();

    constructor(
        private readonly sessions: SessionLookup,
        private readonly now: () => number = Date.now,
    ) {}

    /** `mayAsk`: ¿esta dirección puede todavía preguntar por una sesión desconocida? */
    async personOf(token: string, mayAsk: () => Promise<boolean>): Promise<string | null> {
        const key = createHash('sha256').update(token).digest('base64');
        const hit = this.known.get(key);
        if (hit && hit.until > this.now()) return hit.person;
        if (hit) this.known.delete(key);
        // Al abrir la app salen muchos pedidos a la vez: una sola pregunta.
        const open = this.asking.get(key);
        if (open) return open;
        const ask = this.ask(key, token, mayAsk).finally(() => this.asking.delete(key));
        this.asking.set(key, ask);
        return ask;
    }

    private async ask(key: string, token: string, mayAsk: () => Promise<boolean>): Promise<string | null> {
        if (!(await mayAsk())) return null;
        // Redis caído: se cuenta por IP (y el guard dirá lo que tenga que decir).
        const session = await this.sessions.peek(token).catch(() => null);
        if (!session) return null;
        // Un operador que entra como otra persona gasta lo suyo, no lo de ella.
        const person = `u:${session.impersonatedBy ?? session.userId}`;
        if (this.known.size >= MAX_REMEMBERED) {
            const oldest = this.known.keys().next().value;
            if (oldest !== undefined) this.known.delete(oldest);
        }
        this.known.set(key, { person, until: this.now() + REMEMBER_MS });
        return person;
    }
}

type RateLimitEnv = Pick<Env, 'RATE_LIMIT_MAX' | 'RATE_LIMIT_AUTH_MAX'>;

function cookieOf(req: FastifyRequest, name: string): string | undefined {
    for (const part of (req.headers.cookie ?? '').split(';')) {
        const eq = part.indexOf('=');
        if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
    }
    return undefined;
}

/** Registra los límites de pedidos del API (lo usa `main.ts` y, tal cual, su spec). */
export async function registerRateLimits(app: FastifyInstance, env: RateLimitEnv, sessions: SessionLookup): Promise<void> {
    const people = new SessionPeople(sessions);
    const personOfRequest = new WeakMap<FastifyRequest, string>();

    await app.register(fastifyRateLimit, {
        global: true,
        max: (req) => rateLimitMaxFor(req, env),
        timeWindow: '1 minute',
        cache: RATE_LIMIT_CACHE_SIZE,
        // Una red IPv6 (/64) cuenta como un solo visitante: rotar direcciones dentro
        // del bloque no esquiva el límite. Cada clase de ruta (login, OAuth, avisos,
        // salud, el resto) cuenta en su propia bolsa.
        keyGenerator: (req) => rateLimitKeyFor(req, personOfRequest.get(req)),
        // Las sondas de salud de esta máquina, la de «vivo» y el `ask` de Caddy.
        allowList: (req) => isRateLimitExempt(req),
    });

    const lookups = app.createRateLimit({ max: env.RATE_LIMIT_MAX, keyGenerator: (req) => rateKeyForIp(req.ip) });
    const office = app.createRateLimit({ max: officeLimitMax(env), keyGenerator: (req) => rateKeyForIp(req.ip) });
    const exceeded = (r: Awaited<ReturnType<typeof office>>): number | null => (!r.isAllowed && r.isExceeded ? r.ttlInSeconds : null);

    // Hook general: corre antes que el del límite, que es de cada ruta.
    app.addHook('onRequest', async (req, reply) => {
        if (rateLimitBucketFor(req) !== 'general') return;
        const names = isPortalApiPath(req) ? [PORTAL_SESSION_COOKIE, SESSION_COOKIE] : [SESSION_COOKIE, PORTAL_SESSION_COOKIE];
        for (const name of names) {
            const token = cookieOf(req, name);
            if (!looksLikeSessionToken(token)) continue;
            const person = await people.personOf(token, async () => exceeded(await lookups(req)) === null);
            if (person === null) continue;
            const wait = exceeded(await office(req));
            if (wait !== null) {
                void reply.header('Retry-After', String(wait));
                throw Object.assign(new Error('Rate limit exceeded'), { statusCode: 429 });
            }
            personOfRequest.set(req, person);
            return;
        }
    });
}
