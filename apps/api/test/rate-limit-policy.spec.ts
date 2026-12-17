import fastifyRateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    isLoopbackIp,
    isRateLimitExempt,
    RATE_LIMIT_CACHE_SIZE,
    rateLimitBucketFor,
    rateLimitKeyFor,
    rateLimitMaxFor,
} from '../src/common/rate-limit-policy';

/**
 * Auditoría 2026-12 — El límite por IP cuenta cada clase de ruta en su bolsa
 * (una oficina detrás de una IP no gasta el cupo del login usando la app, ni
 * un ataque al login la deja sin app) y sólo se salta el límite lo que de
 * verdad viene de esta máquina (el guardián, el `ask` de Caddy) o «vivo».
 */
describe('política del límite por IP', () => {
    const env = { RATE_LIMIT_AUTH_MAX: 15, RATE_LIMIT_MAX: 600 };

    it('cada clase de ruta en su bolsa, con su tope', () => {
        expect(rateLimitBucketFor({ url: '/api/v1/auth/login' })).toBe('auth');
        expect(rateLimitBucketFor({ url: '/api/v1/auth/logi%6e' })).toBe('auth');
        expect(rateLimitBucketFor({ url: '/x', routeOptions: { url: '/api/v1/auth/2fa/disable' } })).toBe('auth');
        expect(rateLimitBucketFor({ url: '/api/v1/portal/login' })).toBe('auth');
        expect(rateLimitBucketFor({ url: '/api/v1/oauth/token' })).toBe('oauth');
        expect(rateLimitBucketFor({ url: '/api/v1/oauth/register' })).toBe('oauth');
        expect(rateLimitBucketFor({ url: '/api/v1/health/ready' })).toBe('health');
        expect(rateLimitBucketFor({ url: '/api/v1/public/sms/abc' })).toBe('burst');
        expect(rateLimitBucketFor({ url: '/api/v1/lists' })).toBe('general');

        expect(rateLimitMaxFor({ url: '/api/v1/auth/login' }, env)).toBe(15);
        expect(rateLimitMaxFor({ url: '/api/v1/oauth/token' }, env)).toBe(120);
        expect(rateLimitMaxFor({ url: '/api/v1/public/sms/abc' }, env)).toBe(6000);
        expect(rateLimitMaxFor({ url: '/api/v1/health/ready' }, env)).toBe(600);
        expect(rateLimitMaxFor({ url: '/api/v1/lists' }, env)).toBe(600);
    });

    it('la clave: el visitante (IPv6 por su /64) más la bolsa; la general sin prefijo', () => {
        expect(rateLimitKeyFor({ url: '/api/v1/lists', ip: '203.0.113.9' })).toBe('203.0.113.9');
        expect(rateLimitKeyFor({ url: '/api/v1/auth/login', ip: '203.0.113.9' })).toBe('auth:203.0.113.9');
        expect(rateLimitKeyFor({ url: '/api/v1/oauth/token', ip: '2001:db8:1:2::5' })).toBe('oauth:2001:db8:1:2::/64');
        expect(rateLimitKeyFor({ url: '/api/v1/auth/login', ip: '2001:db8:1:2:ffff::9' })).toBe(rateLimitKeyFor({ url: '/api/v1/auth/login', ip: '2001:db8:1:2::1' }));
    });

    it('loopback: 127.0.0.0/8, ::1 y su forma IPv4 dentro de IPv6; nada más', () => {
        for (const ip of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1', '[::1]']) expect(isLoopbackIp(ip)).toBe(true);
        for (const ip of ['10.0.0.1', '203.0.113.9', '::2', '127.example.com', '', undefined]) expect(isLoopbackIp(ip)).toBe(false);
    });

    it('sin límite: «vivo» de quien sea; la salud y el ask de Caddy sólo desde esta máquina', () => {
        expect(isRateLimitExempt({ url: '/api/v1/health/live', ip: '203.0.113.9' })).toBe(true);
        expect(isRateLimitExempt({ url: '/api/v1/health/ready', ip: '203.0.113.9' })).toBe(false);
        expect(isRateLimitExempt({ url: '/api/v1/health', ip: '203.0.113.9' })).toBe(false);
        expect(isRateLimitExempt({ url: '/api/v1/health/ready', ip: '127.0.0.1' })).toBe(true);
        expect(isRateLimitExempt({ url: '/api/v1/public/domains/check?domain=x', ip: '127.0.0.1' })).toBe(true);
        expect(isRateLimitExempt({ url: '/api/v1/public/domains/check?domain=x', ip: '203.0.113.9' })).toBe(false);
        // Desde esta máquina, el resto de las rutas cuenta igual.
        expect(isRateLimitExempt({ url: '/api/v1/auth/login', ip: '127.0.0.1' })).toBe(false);
        // Ni la query ni una dirección codificada engañan a la decisión.
        expect(isRateLimitExempt({ url: '/api/v1/auth/login?/health/live', ip: '203.0.113.9' })).toBe(false);
        expect(isRateLimitExempt({ url: '/api/v1/health/rea%64y', ip: '203.0.113.9' })).toBe(false);
    });

    it('el contador recuerda 100.000 visitantes (no 5.000)', () => {
        expect(RATE_LIMIT_CACHE_SIZE).toBe(100_000);
    });

    describe('con @fastify/rate-limit de verdad (detrás del proxy de esta máquina)', () => {
        let app: FastifyInstance;

        beforeAll(async () => {
            app = Fastify({ trustProxy: 'loopback' });
            await app.register(fastifyRateLimit, {
                global: true,
                max: (req) => rateLimitMaxFor(req, { RATE_LIMIT_AUTH_MAX: 3, RATE_LIMIT_MAX: 5 }),
                timeWindow: '1 minute',
                cache: RATE_LIMIT_CACHE_SIZE,
                keyGenerator: (req) => rateLimitKeyFor(req),
                allowList: (req) => isRateLimitExempt(req),
            });
            app.post('/api/v1/auth/login', async () => ({ ok: true }));
            app.get('/api/v1/lists', async () => ({ ok: true }));
            app.get('/api/v1/health/ready', async () => ({ status: 'ready' }));
            app.get('/api/v1/health/live', async () => ({ status: 'ok' }));
            app.get('/api/v1/public/domains/check', async () => ({ ok: true }));
            await app.ready();
        });

        afterAll(async () => {
            await app.close();
        });

        const via = (ip: string) => ({ remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': ip } });

        it('usar la app no gasta el cupo del login, ni al revés', async () => {
            const office = '198.51.100.7';
            for (let i = 0; i < 5; i++) expect((await app.inject({ method: 'GET', url: '/api/v1/lists', ...via(office) })).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: '/api/v1/lists', ...via(office) })).statusCode).toBe(429);
            // La misma oficina todavía puede entrar…
            const codes: number[] = [];
            for (let i = 0; i < 4; i++) codes.push((await app.inject({ method: 'POST', url: '/api/v1/auth/login', ...via(office) })).statusCode);
            // …con su propio tope (3), que tampoco se comparte con la app.
            expect(codes).toEqual([200, 200, 200, 429]);
        });

        it('la salud desde afuera cuenta (en su bolsa); desde esta máquina no; «vivo» nunca', async () => {
            const outsider = '198.51.100.8';
            const outside: number[] = [];
            for (let i = 0; i < 6; i++) outside.push((await app.inject({ method: 'GET', url: '/api/v1/health/ready', ...via(outsider) })).statusCode);
            expect(outside.at(-1)).toBe(429);
            // Agotar la salud no toca su bolsa general.
            expect((await app.inject({ method: 'GET', url: '/api/v1/lists', ...via(outsider) })).statusCode).toBe(200);
            for (let i = 0; i < 10; i++) {
                expect((await app.inject({ method: 'GET', url: '/api/v1/health/live', ...via(outsider) })).statusCode).toBe(200);
                // El guardián y el deploy le hablan directo a 127.0.0.1 (sin X-Forwarded-For).
                expect((await app.inject({ method: 'GET', url: '/api/v1/health/ready', remoteAddress: '127.0.0.1' })).statusCode).toBe(200);
                expect((await app.inject({ method: 'GET', url: '/api/v1/public/domains/check?domain=a.b', remoteAddress: '127.0.0.1' })).statusCode).toBe(200);
            }
        });

        it('un X-Forwarded-For inventado con 127.0.0.1 no se salta el límite', async () => {
            // El proxy agrega la IP real a la derecha: esa es la que vale.
            const spoof = { remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '127.0.0.1, 198.51.100.9' } };
            const codes: number[] = [];
            for (let i = 0; i < 6; i++) codes.push((await app.inject({ method: 'GET', url: '/api/v1/public/domains/check?domain=a.b', ...spoof })).statusCode);
            expect(codes.at(-1)).toBe(429);
        });
    });
});
