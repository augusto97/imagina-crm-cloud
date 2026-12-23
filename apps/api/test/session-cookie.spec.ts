import { createHash } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import type { ExecutionContext } from '@nestjs/common';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PORTAL_SESSION_COOKIE, SESSION_COOKIE, SessionGuard } from '../src/auth/session.guard';
import { SESSION_MAX_AGE_DAYS, SessionService, type SessionData } from '../src/auth/session.service';
import { loadEnv } from '../src/config/env';
import { startRedis, type TestRedis } from './helpers/containers';

/**
 * v0.1.525 — La cookie de sesión se fijaba a 30 días al entrar y no se volvía a
 * mandar: quien usaba la app a diario igual quedaba afuera al mes. Se renueva
 * con el uso, como mucho una vez al día y sin pasar de la vida máxima.
 */
describe('la cookie de sesión se renueva con el uso', () => {
    const DAY = 86_400_000;
    let box: TestRedis;
    let redis: Redis;
    let sessions: SessionService;
    let app: FastifyInstance;

    beforeAll(async () => {
        box = await startRedis();
        redis = new Redis(box.url);
        sessions = new SessionService(redis, loadEnv({ REDIS_URL: box.url }));
        const guard = new SessionGuard(sessions);
        app = Fastify();
        await app.register(fastifyCookie);
        const guarded = async (req: FastifyRequest, reply: FastifyReply) => {
            const http = { getRequest: () => req, getResponse: () => reply };
            await guard.canActivate({ switchToHttp: () => http } as unknown as ExecutionContext);
            return { user: req.authUserId };
        };
        app.get('/api/v1/lists', guarded);
        app.get('/api/v1/portal/me', guarded);
        await app.ready();
    });
    afterAll(async () => {
        await app?.close();
        await redis?.quit();
        await box?.stop();
    });

    /** Envejece la sesión: como si se hubiera abierto hace `days` días. */
    async function age(token: string, days: number, extra: Partial<SessionData> = {}): Promise<void> {
        const data = (await sessions.peek(token))!;
        const key = `sess:${createHash('sha256').update(token).digest('hex')}`;
        await redis.set(key, JSON.stringify({ ...data, createdAt: new Date(Date.now() - days * DAY).toISOString(), ...extra }), 'KEEPTTL');
    }
    const get = (cookie: string, url = '/api/v1/lists', headers: Record<string, string> = {}) =>
        app.inject({ method: 'GET', url, headers: { ...(cookie ? { cookie } : {}), ...headers } });

    it('recién abierta no se toca; al día siguiente se manda UNA vez, aunque lleguen diez pedidos juntos', async () => {
        const token = await sessions.create(1, { via: 'password' });
        expect((await get(`${SESSION_COOKIE}=${token}`)).cookies).toEqual([]);

        await age(token, 2);
        const batch = await Promise.all(Array.from({ length: 10 }, () => get(`${SESSION_COOKIE}=${token}`)));
        expect(batch.every((r) => r.statusCode === 200)).toBe(true);
        const sent = batch.flatMap((r) => r.cookies);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ name: SESSION_COOKIE, value: token, httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 30 * 86_400 });
        // Ese día no se vuelve a escribir.
        expect((await get(`${SESSION_COOKIE}=${token}`)).cookies).toEqual([]);
        // La sesión conserva lo suyo.
        expect(await sessions.peek(token)).toMatchObject({ userId: 1, via: 'password' });
    });

    it('nunca vive más que la sesión (90 días desde que se abrió)', async () => {
        const token = await sessions.create(1, { via: 'password' });
        await age(token, SESSION_MAX_AGE_DAYS - 3);
        const [cookie] = (await get(`${SESSION_COOKIE}=${token}`)).cookies;
        expect(cookie!.maxAge).toBeGreaterThan(2.9 * 86_400);
        expect(cookie!.maxAge).toBeLessThanOrEqual(3 * 86_400);
    });

    it('la impersonación no se renueva, ni una sesión que llegó por Authorization', async () => {
        const imp = await sessions.create(1, { via: 'password' });
        await age(imp, 2, { impersonatedBy: 9 });
        expect((await get(`${SESSION_COOKIE}=${imp}`)).cookies).toEqual([]);
        const bearer = await sessions.create(1, { via: 'password' });
        await age(bearer, 2);
        const res = await get('', '/api/v1/lists', { authorization: `Bearer ${bearer}` });
        expect(res.statusCode).toBe(200);
        expect(res.cookies).toEqual([]);
    });

    it('el portal del cliente renueva SU cookie', async () => {
        const token = await sessions.create(3, { portalTenantId: 7 });
        await age(token, 5);
        const res = await get(`${PORTAL_SESSION_COOKIE}=${token}`, '/api/v1/portal/me');
        expect(res.cookies).toMatchObject([{ name: PORTAL_SESSION_COOKIE, value: token }]);
        // Una sesión del portal abierta antes de v0.1.241 vive en la cookie general.
        const old = await sessions.create(3, { portalTenantId: 7 });
        await age(old, 5);
        expect((await get(`${SESSION_COOKIE}=${old}`, '/api/v1/portal/me')).cookies).toMatchObject([{ name: SESSION_COOKIE, value: old }]);
    });

    it('una sesión cerrada a la vez no revive', async () => {
        const token = await sessions.create(1, { via: 'password' });
        await age(token, 2);
        const data = (await sessions.peek(token))!;
        await sessions.destroy(token);
        expect(await sessions.renewCookie(token, data)).toBeNull();
        expect(await sessions.peek(token)).toBeNull();
    });
});
