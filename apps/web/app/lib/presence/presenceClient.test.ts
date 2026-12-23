import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RT_EVENT_PRESENCE_ENTER, RT_EVENT_PRESENCE_LEAVE, RT_EVENT_PRESENCE_STATE, type PresencePerson, type PresenceTarget } from '@imagina-base/shared';

import { PRESENCE_HIDDEN_MS, PresenceClient } from './presenceClient';

const A: PresenceTarget = { type: 'record', list_id: 3, record_id: 10 };
const B: PresenceTarget = { type: 'record', list_id: 3, record_id: 11 };
const KEY_A = 'record:3:10';
const beto: PresencePerson = { user_id: 7, name: 'Beto', guest: false, editing: [] };

class FakeSocket {
    readonly out: Array<{ event: string; payload: unknown; ack?: (res: unknown) => void }> = [];
    private readonly handlers = new Map<string, Set<(p: unknown) => void>>();
    emit(event: string, payload: unknown, ack?: (res: unknown) => void): void {
        this.out.push({ event, payload, ack });
    }
    on(event: string, fn: (p: unknown) => void): void {
        this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(fn));
    }
    off(event: string, fn: (p: unknown) => void): void {
        this.handlers.get(event)?.delete(fn);
    }
    receive(event: string, payload: unknown): void {
        for (const fn of this.handlers.get(event) ?? []) fn(payload);
    }
    /** Lo mandado desde la última vez. */
    take(): Array<{ event: string; payload: unknown; ack?: (res: unknown) => void }> {
        return this.out.splice(0);
    }
}

describe('PresenceClient (ADR-S128)', () => {
    let client: PresenceClient;
    let socket: FakeSocket;
    beforeEach(() => {
        vi.useFakeTimers();
        client = new PresenceClient();
        socket = new FakeSocket();
    });
    afterEach(() => vi.useRealTimers());
    const settle = (): void => void vi.advanceTimersByTime(300);

    it('sin tiempo real no hace nada; al conectar dice lo que ya estaba abierto', () => {
        client.hold(A).edit([4]);
        settle();
        expect(client.peopleAt(KEY_A)).toEqual([]);
        client.connect(socket);
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_ENTER, payload: { target: A, editing: [4] } }]);
    });

    it('pasar rápido de un registro a otro se cuenta una sola vez', () => {
        client.connect(socket);
        client.hold(A).release();
        client.hold(B);
        settle();
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_ENTER, payload: { target: B } }]);
    });

    it('dos partes con lo mismo abierto se juntan; se sale cuando cierra la última', () => {
        client.connect(socket);
        const one = client.hold(A);
        const two = client.hold(A);
        one.edit(['description']);
        two.edit([9, 4]);
        settle();
        expect(socket.take()).toMatchObject([{ payload: { target: A, editing: ['description', 4, 9] } }]);
        one.release();
        settle();
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_ENTER, payload: { editing: [4, 9] } }]);
        two.release();
        settle();
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_LEAVE, payload: { target: A } }]);
    });

    it('la respuesta y los avisos dicen quién está; lo mismo no redibuja', () => {
        const drawn = vi.fn();
        client.subscribe(drawn);
        client.connect(socket);
        const hold = client.hold(A);
        settle();
        socket.take()[0]!.ack!({ ok: true, people: [beto] });
        const first = client.peopleAt(KEY_A);
        expect(first).toEqual([beto]);
        socket.receive(RT_EVENT_PRESENCE_STATE, { key: KEY_A, people: [{ ...beto }] });
        expect(client.peopleAt(KEY_A)).toBe(first);
        expect(drawn).toHaveBeenCalledTimes(1);
        socket.receive(RT_EVENT_PRESENCE_STATE, { key: KEY_A, people: [{ ...beto, editing: ['description'] }] });
        expect(client.peopleAt(KEY_A)[0]?.editing).toEqual(['description']);
        // Basura, o de algo que no se tiene abierto: se ignora.
        socket.receive(RT_EVENT_PRESENCE_STATE, { key: KEY_A, people: 'x' });
        socket.receive(RT_EVENT_PRESENCE_STATE, { key: 'record:3:99', people: [beto] });
        expect(client.peopleAt('record:3:99')).toEqual([]);
        // Al cerrar no queda nadie, aunque llegue un aviso atrasado.
        hold.release();
        settle();
        socket.receive(RT_EVENT_PRESENCE_STATE, { key: KEY_A, people: [beto] });
        expect(client.peopleAt(KEY_A)).toEqual([]);
    });

    it('una respuesta vieja no pisa a la nueva', () => {
        client.connect(socket);
        const hold = client.hold(A);
        settle();
        const [old] = socket.take();
        hold.edit([4]);
        settle();
        const [now] = socket.take();
        now!.ack!({ ok: true, people: [beto] });
        old!.ack!({ ok: true, people: [] });
        expect(client.peopleAt(KEY_A)).toEqual([beto]);
    });

    it('sin permiso no insiste; si el servidor pide calma, vuelve a decirlo después', () => {
        client.connect(socket);
        client.hold(A);
        settle();
        socket.take()[0]!.ack!({ ok: false });
        vi.advanceTimersByTime(60_000);
        expect(socket.take()).toEqual([]);

        const b = client.hold(B);
        settle();
        socket.take()[0]!.ack!({ ok: false, busy: true });
        vi.advanceTimersByTime(3_000);
        expect(socket.take()).toEqual([]);
        vi.advanceTimersByTime(4_000);
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_ENTER, payload: { target: B } }]);
        // Aunque el servidor no la haya aceptado, al cerrar se avisa (pudo quedar una anterior).
        b.release();
        settle();
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_LEAVE, payload: { target: B } }]);
    });

    it('un corte corto no hace parpadear; al volver se anuncia de nuevo', () => {
        client.connect(socket);
        client.hold(A).edit([4]);
        settle();
        socket.take()[0]!.ack!({ ok: true, people: [beto] });
        client.disconnect();
        vi.advanceTimersByTime(2_000);
        expect(client.peopleAt(KEY_A)).toEqual([beto]);
        const again = new FakeSocket();
        client.connect(again);
        expect(again.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_ENTER, payload: { target: A, editing: [4] } }]);
        vi.advanceTimersByTime(10_000);
        expect(client.peopleAt(KEY_A)).toEqual([beto]);
        // Un corte largo: ya no se sabe quién está.
        client.disconnect();
        vi.advanceTimersByTime(6_000);
        expect(client.peopleAt(KEY_A)).toEqual([]);
    });

    it('con la pestaña oculta un rato deja de contar; al volver, entra otra vez', () => {
        client.connect(socket);
        client.hold(A);
        settle();
        socket.take();
        client.setHidden(true);
        vi.advanceTimersByTime(PRESENCE_HIDDEN_MS - 1_000);
        client.setHidden(false);
        vi.advanceTimersByTime(PRESENCE_HIDDEN_MS);
        expect(socket.take()).toEqual([]);
        client.setHidden(true);
        vi.advanceTimersByTime(PRESENCE_HIDDEN_MS);
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_LEAVE }]);
        client.setHidden(false);
        expect(socket.take()).toMatchObject([{ event: RT_EVENT_PRESENCE_ENTER, payload: { target: A } }]);
    });
});
