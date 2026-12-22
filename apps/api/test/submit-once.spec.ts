import { describe, expect, it, vi } from 'vitest';

import { submitOnce, submitOnceKey, type OnceRedis } from '../src/common/submit-once';

/** Redis en memoria (sin vencimientos: la prueba no los necesita). */
function memoryRedis(): OnceRedis & { store: Map<string, string> } {
    const store = new Map<string, string>();
    return {
        store,
        get: async (k) => store.get(k) ?? null,
        del: async (k) => store.delete(k),
        set: async (k, v, _ex, _s, nx) => {
            if (nx && store.has(k)) return null;
            store.set(k, v);
            return 'OK';
        },
    };
}
const KEY = submitOnceKey('form', 7, 'a'.repeat(32));

describe('v0.1.520 — un envío que se reintenta no se guarda dos veces', () => {
    it('el segundo recibe el mismo resultado, a la vez o después', async () => {
        const redis = memoryRedis();
        let n = 0;
        const run = vi.fn(async () => {
            await new Promise((r) => setTimeout(r, 20));
            return { id: ++n };
        });
        const both = await Promise.all([submitOnce(redis, KEY, run, { stepMs: 5 }), submitOnce(redis, KEY, run, { stepMs: 5 })]);
        expect(both).toEqual([{ id: 1 }, { id: 1 }]);
        expect(await submitOnce(redis, KEY, run)).toEqual({ id: 1 });
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('si el primero falla, reintentar funciona', async () => {
        const redis = memoryRedis();
        await expect(submitOnce(redis, KEY, () => Promise.reject(new Error('correo inválido')))).rejects.toThrow('correo inválido');
        expect(await submitOnce(redis, KEY, async () => 'guardado')).toBe('guardado');
    });

    it('si el primero no termina, el segundo avisa en vez de guardar otra vez', async () => {
        const redis = memoryRedis();
        redis.store.set(KEY!, '-');
        const run = vi.fn(async () => 1);
        await expect(submitOnce(redis, KEY, run, { waitMs: 20, stepMs: 5 })).rejects.toMatchObject({ status: 409, response: { code: 'submit_in_progress' } });
        expect(run).not.toHaveBeenCalled();
    });

    it('sin clave, sin Redis o con Redis caído, corre como siempre', async () => {
        const down: OnceRedis = { get: () => Promise.reject(new Error('x')), del: () => Promise.reject(new Error('x')), set: () => Promise.reject(new Error('x')) };
        expect(submitOnceKey('form', 1, undefined)).toBeNull();
        expect(await submitOnce(memoryRedis(), null, async () => 1)).toBe(1);
        expect(await submitOnce(null, KEY, async () => 2)).toBe(2);
        expect(await submitOnce(down, KEY, async () => 3)).toBe(3);
    });
});
