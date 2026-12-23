import { describe, expect, it } from 'vitest';
import { SerializeByKey } from '../src/common/serialize-by-key';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('SerializeByKey', () => {
    it('corre de a uno por clave, en orden, y las claves distintas no se esperan', async () => {
        const s = new SerializeByKey();
        const log: string[] = [];
        const job = (name: string, ms: number) => async () => {
            log.push(`${name}+`);
            await wait(ms);
            log.push(`${name}-`);
            return name;
        };
        const all = await Promise.all([s.run('a', job('a1', 20)), s.run('a', job('a2', 1)), s.run('b', job('b1', 1))]);
        expect(all).toEqual(['a1', 'a2', 'b1']);
        expect(log.indexOf('a2+')).toBeGreaterThan(log.indexOf('a1-'));
        expect(log.indexOf('b1-')).toBeLessThan(log.indexOf('a1-'));
    });

    it('un fallo no traba a los que siguen, y no deja nada guardado', async () => {
        const s = new SerializeByKey();
        const bad = s.run('a', async () => {
            throw new Error('x');
        });
        const good = s.run('a', async () => 2);
        await expect(bad).rejects.toThrow('x');
        await expect(good).resolves.toBe(2);
        await wait(0);
        expect(s.size).toBe(0);
    });
});
