import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { PORTAL_SESSION_COOKIE, SESSION_COOKIE } from '../src/auth/session.guard';
import type { SessionData } from '../src/auth/session.service';
import { registerRateLimits, SessionPeople } from '../src/common/rate-limit';

/**
 * v0.1.525 — El límite general cuenta por persona cuando la sesión es válida:
 * una oficina con un mismo internet ya no se queda sin app. Una cookie
 * inventada no compra cupo ni consultas, y login/OAuth/avisos siguen por IP.
 */
const token = (seed: string): string => seed.padEnd(43, 'x').slice(0, 43);
const ANA = token('ana');
const ANA_CELULAR = token('ana-celular');
const BETO = token('beto');
const SOPORTE = token('soporte-como-ana');
const CLIENTE = token('cliente-portal');

function fakeSessions() {
    const rows = new Map<string, Partial<SessionData>>([
        [ANA, { userId: 1 }],
        [ANA_CELULAR, { userId: 1 }],
        [BETO, { userId: 2 }],
        [SOPORTE, { userId: 1, impersonatedBy: 9 }],
        [CLIENTE, { userId: 3, portalTenantId: 7 }],
    ]);
    const asked: string[] = [];
    return {
        rows,
        asked,
        peek: async (t: string) => {
            asked.push(t);
            const row = rows.get(t);
            return row ? ({ createdAt: new Date().toISOString(), ...row } as SessionData) : null;
        },
    };
}

describe('límite de pedidos por persona', () => {
    let app: FastifyInstance | null = null;
    afterEach(async () => {
        await app?.close();
        app = null;
    });

    async function build(max = 5) {
        const sessions = fakeSessions();
        app = Fastify({ trustProxy: 'loopback' });
        await registerRateLimits(app, { RATE_LIMIT_MAX: max, RATE_LIMIT_AUTH_MAX: 3 }, sessions);
        app.get('/api/v1/lists', async () => ({ ok: true }));
        app.get('/api/v1/portal/me', async () => ({ ok: true }));
        app.post('/api/v1/auth/login', async () => ({ ok: true }));
        await app.ready();
        const hit = async (o: { ip?: string; cookie?: string; url?: string; method?: 'GET' | 'POST' } = {}) => {
            const res = await app!.inject({
                method: o.method ?? 'GET',
                url: o.url ?? '/api/v1/lists',
                remoteAddress: '127.0.0.1',
                headers: { 'x-forwarded-for': o.ip ?? '198.51.100.7', ...(o.cookie ? { cookie: o.cookie } : {}) },
            });
            return res;
        };
        const codes = async (n: number, o: Parameters<typeof hit>[0]) => {
            const out: number[] = [];
            for (let i = 0; i < n; i++) out.push((await hit(o)).statusCode);
            return out;
        };
        return { sessions, hit, codes };
    }
    const session = (t: string) => `${SESSION_COOKIE}=${t}`;

    it('dos personas en la misma oficina no se gastan el cupo; la misma persona, sí (aunque use dos equipos)', async () => {
        const { codes, sessions } = await build();
        expect(await codes(5, { cookie: session(ANA) })).toEqual([200, 200, 200, 200, 200]);
        expect(await codes(1, { cookie: session(ANA) })).toEqual([429]);
        // El celular de Ana, desde otra red, es la misma persona.
        expect(await codes(1, { cookie: session(ANA_CELULAR), ip: '203.0.113.50' })).toEqual([429]);
        // Beto, en la misma oficina, sigue trabajando; y lo que no trae sesión también.
        expect(await codes(5, { cookie: session(BETO) })).toEqual([200, 200, 200, 200, 200]);
        expect(await codes(1, {})).toEqual([200]);
        // La sesión se comprobó UNA vez por equipo, no en cada pedido.
        expect(sessions.asked).toEqual([ANA, ANA_CELULAR, BETO]);
    });

    it('una cookie inventada (o distinta en cada pedido) no esquiva el límite por IP', async () => {
        const { codes, hit, sessions } = await build();
        expect(await codes(3, { cookie: session(token('inventada')) })).toEqual([200, 200, 200]);
        expect(await codes(2, { cookie: session('corta') })).toEqual([200, 200]);
        // Lo que no tiene forma de sesión ni siquiera llega a Redis.
        expect(sessions.asked).not.toContain('corta');
        const rotating: number[] = [];
        for (let i = 0; i < 30; i++) rotating.push((await hit({ cookie: session(token(`rota-${i}`)) })).statusCode);
        expect(new Set(rotating)).toEqual(new Set([429]));
        // Y tampoco sirve para hacer trabajar a Redis: hay un tope de preguntas por IP.
        expect(sessions.asked.length).toBeLessThanOrEqual(5);
    });

    it('muchas cuentas desde una misma dirección tienen un techo común, con Retry-After', async () => {
        const { sessions, hit } = await build(2);
        for (let i = 0; i < 60; i++) sessions.rows.set(token(`cuenta-${i}`), { userId: 100 + i });
        // Se dan a conocer desde otras direcciones (el tope de preguntas también es por IP).
        for (let i = 0; i < 60; i++) await hit({ cookie: session(token(`cuenta-${i}`)), ip: `192.0.2.${i + 1}` });
        const codes: number[] = [];
        let last = await hit({ cookie: session(token('cuenta-0')) });
        codes.push(last.statusCode);
        for (let i = 1; i < 41; i++) {
            last = await hit({ cookie: session(token(`cuenta-${i}`)) });
            codes.push(last.statusCode);
        }
        // 2 × 20 = 40 para toda la dirección.
        expect(codes.slice(0, 40).every((c) => c === 200)).toBe(true);
        expect(codes[40]).toBe(429);
        expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('login: sigue por IP aunque haya una sesión válida', async () => {
        const { codes } = await build();
        const login = { url: '/api/v1/auth/login', method: 'POST' as const };
        expect(await codes(2, { ...login, cookie: session(ANA) })).toEqual([200, 200]);
        expect(await codes(2, { ...login, cookie: session(BETO) })).toEqual([200, 429]);
    });

    it('soporte entrando como otra persona gasta lo suyo; el portal cuenta por su cliente', async () => {
        const { codes } = await build();
        expect(await codes(6, { cookie: session(SOPORTE) })).toEqual([200, 200, 200, 200, 200, 429]);
        expect(await codes(1, { cookie: session(ANA) })).toEqual([200]);
        const portal = { url: '/api/v1/portal/me', cookie: `${PORTAL_SESSION_COOKIE}=${CLIENTE}` };
        expect(await codes(6, portal)).toEqual([200, 200, 200, 200, 200, 429]);
        expect(await codes(1, {})).toEqual([200]);
    });

    it('al abrir la app salen muchos pedidos a la vez: una sola pregunta; y se vuelve a preguntar pasados unos minutos', async () => {
        const sessions = fakeSessions();
        let now = 1_000_000;
        const people = new SessionPeople(sessions, () => now);
        const yes = async () => true;
        expect(new Set(await Promise.all(Array.from({ length: 12 }, () => people.personOf(ANA, yes))))).toEqual(new Set(['u:1']));
        expect(sessions.asked).toEqual([ANA]);
        now += 6 * 60_000;
        sessions.rows.delete(ANA); // cerró la sesión
        expect(await people.personOf(ANA, yes)).toBeNull();
        expect(sessions.asked).toEqual([ANA, ANA]);
        // Redis caído: por IP, sin error.
        const broken = new SessionPeople({ peek: async () => Promise.reject(new Error('redis')) });
        expect(await broken.personOf(BETO, yes)).toBeNull();
    });
});
