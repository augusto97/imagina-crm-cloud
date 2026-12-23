// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { DESCRIPTION_CONFLICT_CODE, richDocVersion, type RichDoc } from '@imagina-base/shared';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ui/toast';
import { ApiError } from '@/lib/api';

const mutateAsync = vi.fn<(vars: { description: RichDoc | null; baseVersion?: string }) => Promise<RichDoc | null>>();
const fetchDescription = vi.fn<() => Promise<RichDoc | null>>();
vi.mock('@/hooks/useRecordDescription', () => ({
    useUpdateRecordDescription: () => ({ mutateAsync, isPending: false }),
    fetchRecordDescription: () => fetchDescription(),
}));

import { useDescriptionDraft } from './descriptionDraft';

const doc = (text: string): RichDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }) as RichDoc;
const conflict = (): ApiError => new ApiError('Otra persona cambió la descripción', 409, DESCRIPTION_CONFLICT_CODE, {});

const wrapper = ({ children }: { children: ReactNode }): JSX.Element => (
    <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
);
const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('useDescriptionDraft (v0.1.525)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        mutateAsync.mockReset();
        fetchDescription.mockReset();
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('sin cambios propios, la versión nueva de otra persona vuelve a sembrar el editor', () => {
        const { result } = renderHook(() => useDescriptionDraft('l', 1), { wrapper });
        expect(result.current.sync(doc('uno'))).toBe(false);
        expect(result.current.sync(doc('uno'))).toBe(false);
        expect(result.current.sync(doc('dos, de otra persona'))).toBe(true);
    });

    it('con cambios propios no toca lo que se escribe, y guarda diciendo qué versión se vio', async () => {
        mutateAsync.mockResolvedValue(doc('mío'));
        const { result } = renderHook(() => useDescriptionDraft('l', 1), { wrapper });
        act(() => void result.current.sync(doc('uno')));
        act(() => result.current.mark(doc('mío')));
        expect(result.current.dirty).toBe(true);
        expect(result.current.sync(doc('dos'))).toBe(false);
        await act(() => result.current.commit());
        expect(mutateAsync).toHaveBeenCalledWith({ description: doc('mío'), baseVersion: richDocVersion(doc('uno')) });
        expect(result.current.dirty).toBe(false);
    });

    it('si otra persona la cambió: no se pierde nada; «Quedarme con la mía» guarda sobre la versión que se vio', async () => {
        mutateAsync.mockRejectedValueOnce(conflict());
        fetchDescription.mockResolvedValue(doc('de la otra persona'));
        const { result } = renderHook(() => useDescriptionDraft('l', 1), { wrapper });
        act(() => void result.current.sync(doc('uno')));
        act(() => result.current.mark(doc('mío')));
        await act(async () => void (await result.current.commit().catch(() => undefined)));
        expect(result.current.conflict).toEqual({ theirs: doc('de la otra persona') });
        expect(result.current.unsavedDoc()).toEqual(doc('mío'));

        mutateAsync.mockResolvedValue(doc('mío'));
        await act(() => result.current.keepMine());
        expect(mutateAsync).toHaveBeenLastCalledWith({ description: doc('mío'), baseVersion: richDocVersion(doc('de la otra persona')) });
        expect(result.current.conflict).toBeNull();
        expect(result.current.dirty).toBe(false);
    });

    it('si la otra versión no se pudo leer, no guarda a ciegas y se puede volver a pedir', async () => {
        mutateAsync.mockRejectedValueOnce(conflict());
        fetchDescription.mockRejectedValue(new ApiError('Demasiadas peticiones', 429, 'rate_limited', {}));
        const { result } = renderHook(() => useDescriptionDraft('l', 1), { wrapper });
        act(() => void result.current.sync(doc('uno')));
        act(() => result.current.mark(doc('mío')));
        await act(async () => void (await result.current.commit().catch(() => undefined)));
        expect(result.current.conflict).toEqual({ theirs: undefined });
        await act(() => result.current.keepMine());
        expect(mutateAsync).toHaveBeenCalledTimes(1);
        expect(document.body.textContent).toContain('No se pudo leer la otra versión');
        expect(result.current.unsavedDoc()).toEqual(doc('mío'));

        fetchDescription.mockResolvedValue(doc('otra'));
        await act(async () => void (await result.current.loadTheirs()));
        expect(result.current.conflict).toEqual({ theirs: doc('otra') });
    });

    it('en la ficha que se guarda sola, un choque no se reintenta a ciegas', async () => {
        mutateAsync.mockRejectedValue(conflict());
        fetchDescription.mockResolvedValue(doc('otra'));
        const { result } = renderHook(() => useDescriptionDraft('l', 1, { auto: true, title: 'X' }), { wrapper });
        act(() => void result.current.sync(doc('uno')));
        act(() => result.current.mark(doc('mío')));
        await wait(900);
        act(() => result.current.mark(doc('mío y más')));
        await wait(60_000);
        expect(mutateAsync).toHaveBeenCalledTimes(1);
        expect(result.current.state).toBe('unsaved');
        // «Usar esta y descartar la mía».
        act(() => result.current.takeTheirs());
        expect(result.current.state).toBe('saved');
        expect(result.current.unsavedDoc()).toBeUndefined();
    });

    it('un fallo pasajero se reintenta solo y el autoguardado siguiente parte de la versión nueva', async () => {
        mutateAsync.mockRejectedValueOnce(new ApiError('Error interno', 500, 'internal_error', {})).mockImplementation((v) => Promise.resolve(v.description));
        const { result } = renderHook(() => useDescriptionDraft('l', 1, { auto: true, title: 'X' }), { wrapper });
        act(() => void result.current.sync(doc('uno')));
        act(() => result.current.mark(doc('dos')));
        await wait(900);
        expect(result.current.state).toBe('unsaved');
        await wait(4000);
        expect(result.current.state).toBe('saved');
        act(() => result.current.mark(doc('tres')));
        await wait(900);
        expect(mutateAsync).toHaveBeenLastCalledWith({ description: doc('tres'), baseVersion: richDocVersion(doc('dos')) });
        // Una lectura atrasada con el texto que YO reemplacé no vuelve a la pantalla.
        fetchDescription.mockResolvedValue(doc('tres'));
        expect(result.current.sync(doc('dos'))).toBe(false);
    });

    it('volver a dejarla como estaba no es un cambio', () => {
        const { result } = renderHook(() => useDescriptionDraft('l', 1), { wrapper });
        act(() => void result.current.sync(doc('uno')));
        act(() => result.current.mark(doc('unos')));
        expect(result.current.dirty).toBe(true);
        act(() => result.current.mark(doc('uno')));
        expect(result.current.dirty).toBe(false);
    });
});
