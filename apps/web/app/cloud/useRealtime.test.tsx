// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { SESSION_RENEWED } from '@/lib/safety/store';

type Handler = (arg?: unknown) => void;
const socket = vi.hoisted(() => ({
    handlers: new Map<string, Set<(arg?: unknown) => void>>(),
    connected: false,
    emit: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
}));
vi.mock('socket.io-client', () => ({
    io: () => ({
        ...socket,
        get connected() {
            return socket.connected;
        },
        on: (name: string, fn: Handler) => void (socket.handlers.get(name) ?? socket.handlers.set(name, new Set()).get(name)!).add(fn),
        off: (name: string, fn: Handler) => void socket.handlers.get(name)?.delete(fn),
    }),
}));
import { useSession } from '@/cloud/session';
import { useRealtime } from '@/cloud/useRealtime';

const fire = (name: string, arg?: unknown): void =>
    act(() => {
        if (name === 'connect') socket.connected = true;
        if (name === 'disconnect') socket.connected = false;
        for (const fn of socket.handlers.get(name) ?? []) fn(arg);
    });
const Probe = (): null => {
    useRealtime();
    return null;
};

let qc: QueryClient;
let invalidated: MockInstance<QueryClient['invalidateQueries']>;
let unmount: () => void;
beforeEach(() => {
    vi.useFakeTimers();
    socket.handlers.clear();
    socket.connect.mockClear();
    socket.disconnect.mockClear();
    socket.connected = false;
    useSession.setState({ activeTenantId: 1 });
    qc = new QueryClient();
    qc.setQueryData(['records', '5'], []);
    qc.setQueryData(['ajena'], 1);
    invalidated = vi.spyOn(qc, 'invalidateQueries');
    ({ unmount } = render(
        <QueryClientProvider client={qc}>
            <Probe />
        </QueryClientProvider>,
    ));
});
afterEach(() => {
    unmount();
    vi.useRealTimers();
    useSession.setState({ activeTenantId: null });
});

describe('useRealtime tras un corte', () => {
    it('la primera conexión no pide nada; la segunda se pone al día, tras una espera al azar', () => {
        fire('connect');
        vi.advanceTimersByTime(10_000);
        expect(invalidated).not.toHaveBeenCalled();

        fire('disconnect', 'transport close');
        fire('connect');
        vi.advanceTimersByTime(400);
        expect(invalidated).not.toHaveBeenCalled();
        vi.advanceTimersByTime(7000);
        expect(invalidated).toHaveBeenCalledTimes(1);
        expect(qc.getQueryState(['records', '5'])?.isInvalidated).toBe(true);
        expect(qc.getQueryState(['ajena'])?.isInvalidated).toBe(false);
    });

    it('con la pestaña oculta espera a que se vuelva a ver', () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        fire('connect');
        fire('disconnect', 'transport close');
        fire('connect');
        vi.advanceTimersByTime(10_000);
        expect(invalidated).not.toHaveBeenCalled();
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(invalidated).toHaveBeenCalledTimes(1);
        hidden.mockRestore();
    });

    it('si el servidor lo echó, reintenta más tarde; y al volver a entrar, enseguida', () => {
        fire('connect');
        fire('disconnect', 'io server disconnect');
        expect(socket.connect).not.toHaveBeenCalled();
        vi.advanceTimersByTime(60_000);
        expect(socket.connect).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event(SESSION_RENEWED));
        expect(socket.connect).toHaveBeenCalledTimes(2);
    });
});
