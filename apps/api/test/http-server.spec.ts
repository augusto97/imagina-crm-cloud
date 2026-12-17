import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { httpServerTimeouts, listenHost } from '../src/common/http-server';
import { loadEnv } from '../src/config/env';
import { HealthController, PROBE_CACHE_MS } from '../src/health/health.controller';

/**
 * Auditoría 2026-12 — Cómo escucha el API: con topes de tiempo (Fastify los
 * trae en 0: «slowloris») y, en producción, sólo en 127.0.0.1 (el proxy de la
 * máquina es el único que le habla).
 */
describe('servidor HTTP del API', () => {
    it('topes de tiempo por defecto: 5 min para recibir el pedido, 2 min sin tráfico, 72 s de keep-alive', () => {
        const t = httpServerTimeouts(loadEnv({ NODE_ENV: 'test' }));
        expect(t).toEqual({ requestTimeout: 300_000, connectionTimeout: 120_000, keepAliveTimeout: 72_000 });
        expect(httpServerTimeouts(loadEnv({ NODE_ENV: 'test', HTTP_REQUEST_TIMEOUT_MS: '90000' })).requestTimeout).toBe(90_000);
    });

    it('Fastify los aplica al servidor de Node', async () => {
        const app = Fastify(httpServerTimeouts(loadEnv({ NODE_ENV: 'test' })));
        await app.ready();
        expect(app.server.requestTimeout).toBe(300_000);
        expect(app.server.timeout).toBe(120_000);
        expect(app.server.keepAliveTimeout).toBe(72_000);
        await app.close();
    });

    it('dirección: 127.0.0.1 en producción, 0.0.0.0 en desarrollo, y HOST manda', () => {
        expect(listenHost({ HOST: '', NODE_ENV: 'production' })).toBe('127.0.0.1');
        expect(listenHost({ HOST: '', NODE_ENV: 'development' })).toBe('0.0.0.0');
        expect(listenHost({ HOST: '', NODE_ENV: 'test' })).toBe('0.0.0.0');
        expect(listenHost({ HOST: ' 0.0.0.0 ', NODE_ENV: 'production' })).toBe('0.0.0.0');
        expect(listenHost({ HOST: '::1', NODE_ENV: 'production' })).toBe('::1');
        expect(loadEnv({ NODE_ENV: 'test' }).HOST).toBe('');
    });

    it('el pool de hilos de libuv se fija en el PRIMER import de main.ts', () => {
        const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
        const firstImport = main.split('\n').find((l) => l.startsWith('import '));
        expect(firstImport).toBe("import './threadpool';");
        const pool = readFileSync(join(__dirname, '../src/threadpool.ts'), 'utf8');
        expect(pool).toContain("process.env.UV_THREADPOOL_SIZE ??= '16';");
        expect(pool).not.toMatch(/^import /m);
    });
});

describe('sondas de salud', () => {
    function controller(): { health: HealthController; calls: { db: number; redis: number } } {
        const calls = { db: 0, redis: 0 };
        const db = { execute: async () => (calls.db++, [{ '?column?': 1 }]) };
        const redis = { ping: async () => (calls.redis++, 'PONG') };
        return { health: new HealthController(db as never, redis as never), calls };
    }

    it('la medición se guarda un segundo: mil pedidos a /health/ready son una consulta', async () => {
        const { health, calls } = controller();
        const all = await Promise.all(Array.from({ length: 50 }, () => health.ready()));
        expect(all.every((r) => r.status === 'ready')).toBe(true);
        await health.health();
        expect(calls).toEqual({ db: 1, redis: 1 });
    });

    it('pasado el segundo se vuelve a medir', async () => {
        const { health, calls } = controller();
        const realNow = Date.now;
        let now = realNow();
        Date.now = () => now;
        try {
            await health.ready();
            now += PROBE_CACHE_MS + 1;
            await health.ready();
        } finally {
            Date.now = realNow;
        }
        expect(calls.db).toBe(2);
    });
});
