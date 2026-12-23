import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OfflineSaveError, RETRY_DELAY_MS, SaveQueue, isTransientError, type SaveFailure, type SaveState } from './saveQueue';

type Patch = Record<string, unknown>;

function deferred(): { promise: Promise<void>; ok: () => void; fail: (e: unknown) => void } {
    let ok!: () => void;
    let fail!: (e: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
        ok = res;
        fail = rej;
    });
    return { promise, ok, fail };
}

function setup(over: { onFailure?: (err: unknown, work: Patch) => SaveFailure<Patch>; isOnline?: () => boolean; auto?: boolean } = {}) {
    const calls: Array<{ work: Patch } & ReturnType<typeof deferred>> = [];
    const states: SaveState[] = [];
    const queue = new SaveQueue<Patch>({
        delay: 700,
        merge: (a, b) => ({ ...a, ...b }),
        send: (work) => {
            const d = deferred();
            calls.push({ work, ...d });
            return d.promise;
        },
        onFailure: over.onFailure ?? ((err, work) => ({ keep: work, transient: isTransientError(err) })),
        onState: (s) => states.push(s),
        ...(over.isOnline ? { isOnline: over.isOnline } : {}),
        ...(over.auto === false ? { auto: false } : {}),
    });
    return { queue, calls, states };
}

const E500 = Object.assign(new Error('Error interno'), { status: 500 });
const E400 = Object.assign(new Error('Datos inválidos'), { status: 400 });

describe('SaveQueue (v0.1.525)', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('junta lo que se escribe y mientras tanto no dice «guardado»', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 1 });
        queue.push({ a: 2, b: 1 });
        expect(queue.state).toBe('saving');
        await vi.advanceTimersByTimeAsync(700);
        expect(calls.map((c) => c.work)).toEqual([{ a: 2, b: 1 }]);
        calls[0]!.ok();
        await vi.advanceTimersByTimeAsync(0);
        expect(queue.state).toBe('saved');
        expect(queue.unsaved).toBeNull();
    });

    it('si falla, repone lo pendiente sin pisar lo que se siguió escribiendo', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 'viejo', b: 'sólo en el primero' });
        await vi.advanceTimersByTimeAsync(700);
        queue.push({ a: 'nuevo' });
        calls[0]!.fail(E400);
        await vi.advanceTimersByTimeAsync(0);
        expect(queue.unsaved).toEqual({ a: 'nuevo', b: 'sólo en el primero' });
    });

    it('un fallo pasajero se reintenta UNA vez sola; después espera a la persona', async () => {
        const { queue, calls, states } = setup();
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        calls[0]!.fail(E500);
        await vi.advanceTimersByTimeAsync(0);
        expect(queue.state).toBe('unsaved');
        await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
        expect(calls).toHaveLength(2);
        calls[1]!.fail(E500);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(2);
        expect(queue.state).toBe('unsaved');
        expect(queue.unsaved).toEqual({ a: 1 });

        const retried = queue.retry();
        await vi.advanceTimersByTimeAsync(0);
        calls[2]!.ok();
        await expect(retried).resolves.toBe(true);
        expect(states[states.length - 1]).toBe('saved');
    });

    it('un error de validación no se reintenta solo', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        calls[0]!.fail(E400);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(1);
        expect(queue.state).toBe('unsaved');
    });

    it('manda de a uno: lo escrito durante un guardado sale al terminar el anterior', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        queue.push({ a: 2 });
        await vi.advanceTimersByTimeAsync(5000);
        expect(calls).toHaveLength(1);
        calls[0]!.ok();
        await vi.advanceTimersByTimeAsync(0);
        expect(calls.map((c) => c.work)).toEqual([{ a: 1 }, { a: 2 }]);
        expect(queue.unsaved).toEqual({ a: 2 });
    });

    it('flush espera a lo que está en camino y dice si quedó algo sin guardar', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        const flushed = queue.flush();
        calls[0]!.fail(E500);
        await vi.advanceTimersByTimeAsync(0);
        calls[1]!.fail(E500);
        await expect(flushed).resolves.toBe(false);
    });

    it('sin conexión no manda nada (una mutación en pausa no responde) y queda pendiente', async () => {
        let online = false;
        const seen: unknown[] = [];
        const { queue, calls } = setup({
            isOnline: () => online,
            onFailure: (err, work) => {
                seen.push(err);
                return { keep: work };
            },
        });
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        expect(calls).toHaveLength(0);
        expect(seen[0]).toBeInstanceOf(OfflineSaveError);
        expect(queue.state).toBe('unsaved');
        online = true;
        const back = queue.flush();
        await vi.advanceTimersByTimeAsync(0);
        calls[0]!.ok();
        await expect(back).resolves.toBe(true);
    });

    it('detenida por un conflicto no vuelve a mandar aunque se siga escribiendo', async () => {
        const { queue, calls } = setup({ onFailure: (_e, work) => ({ keep: work, block: true }) });
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        calls[0]!.fail(E400);
        await vi.advanceTimersByTimeAsync(0);
        queue.push({ a: 2 });
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(1);
        await expect(queue.flush()).resolves.toBe(false);
        void queue.retry();
        await vi.advanceTimersByTimeAsync(0);
        expect(calls[1]!.work).toEqual({ a: 2 });
    });

    it('descartar: ni se manda ni lo repone la respuesta que llega tarde', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 1 });
        await vi.advanceTimersByTimeAsync(700);
        queue.discard();
        calls[0]!.fail(E500);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(1);
        expect(queue.unsaved).toBeNull();
        expect(queue.state).toBe('saved');
    });

    it('con botón (`auto: false`) espera a flush', async () => {
        const { queue, calls } = setup({ auto: false });
        queue.push({ a: 1 });
        expect(queue.state).toBe('unsaved');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(calls).toHaveLength(0);
    });

    it('al salir (`settle`) el fallo pasajero tiene su segunda oportunidad', async () => {
        const { queue, calls } = setup();
        queue.push({ a: 1 });
        const done = queue.settle();
        await vi.advanceTimersByTimeAsync(0);
        calls[0]!.fail(E500);
        await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
        calls[1]!.ok();
        await expect(done).resolves.toBe(true);
    });
});
