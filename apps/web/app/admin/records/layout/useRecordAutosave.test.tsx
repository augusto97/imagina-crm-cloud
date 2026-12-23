// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ui/toast';
import { ApiError } from '@/lib/api';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

const mutateAsync = vi.fn<(vars: { id: number; values: Record<string, unknown> }) => Promise<unknown>>();
vi.mock('@/hooks/useRecords', async (original) => ({
    ...(await original<typeof import('@/hooks/useRecords')>()),
    useUpdateRecord: () => ({ mutateAsync, isPending: false }),
}));

import { splitRejected, useRecordAutosave } from './useRecordAutosave';

const recordWith = (fields: Record<string, unknown>): RecordEntity =>
    ({ id: 5, fields, relations: {} }) as unknown as RecordEntity;

const wrapper = ({ children }: { children: ReactNode }): JSX.Element => (
    <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
);

const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('useRecordAutosave (v0.1.525)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        mutateAsync.mockReset();
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('si el guardado falla, lo escrito sigue en pantalla, no dice «guardado» y «Reintentar» lo manda', async () => {
        mutateAsync.mockRejectedValue(new ApiError('Error interno', 500, 'internal_error', {}));
        const { result, rerender } = renderHook(({ rec }) => useRecordAutosave(1, rec, 'Prueba'), { wrapper, initialProps: { rec: recordWith({ nota: 'vieja' }) } });
        act(() => result.current.setValue('nota', 'larga y nueva'));
        expect(result.current.state).toBe('saving');
        await wait(700);
        expect(result.current.state).toBe('unsaved');
        // El refetch que sigue a un fallo trae lo viejo: no pisa lo escrito.
        rerender({ rec: recordWith({ nota: 'vieja' }) });
        expect(result.current.values.nota).toBe('larga y nueva');
        await wait(60_000);
        expect(mutateAsync).toHaveBeenCalledTimes(2);

        mutateAsync.mockResolvedValue({});
        let ok = false;
        await act(async () => void (ok = await result.current.retry()));
        expect(ok).toBe(true);
        expect(mutateAsync).toHaveBeenLastCalledWith({ id: 5, values: { nota: 'larga y nueva' } });
        expect(result.current.state).toBe('saved');
    });

    it('un valor rechazado queda marcado en SU campo, no se reintenta solo, y los demás se guardan', async () => {
        mutateAsync.mockImplementation(({ values }) =>
            'correo' in values ? Promise.reject(new ApiError('Datos inválidos', 400, 'validation_failed', { correo: 'No es un correo válido.' })) : Promise.resolve({}),
        );
        const rec = recordWith({});
        const fields = [{ id: 9, slug: 'correo', label: 'Correo', position: 1 }] as FieldEntity[];
        const { result } = renderHook(() => useRecordAutosave(1, rec, 'Prueba', fields), { wrapper });
        act(() => {
            result.current.setValue('correo', 'nada');
            result.current.setValue('nota', 'sirve');
        });
        await wait(700);
        expect(mutateAsync.mock.calls.map(([v]) => v.values)).toEqual([{ correo: 'nada', nota: 'sirve' }, { nota: 'sirve' }]);
        expect(result.current.errors).toEqual({ correo: 'No es un correo válido.' });
        expect(result.current.values.correo).toBe('nada');
        // El aviso nombra el campo: puede estar fuera de la pantalla.
        expect(document.body.textContent).toContain('Revisa «Correo»: No es un correo válido.');
        expect(result.current.state).toBe('unsaved');
        await wait(60_000);
        expect(mutateAsync).toHaveBeenCalledTimes(2);

        // Al corregirlo se guarda y el error se va.
        mutateAsync.mockResolvedValue({});
        act(() => result.current.setValue('correo', 'a@ejemplo.test'));
        await wait(700);
        expect(result.current.errors).toEqual({});
        expect(result.current.state).toBe('saved');
    });

    it('descartar vuelve a lo guardado y no manda nada más', async () => {
        const rec = recordWith({ nota: 'vieja' });
        const { result } = renderHook(() => useRecordAutosave(1, rec, 'Prueba'), { wrapper });
        act(() => result.current.setValue('nota', 'nueva'));
        act(() => result.current.discard());
        await wait(60_000);
        expect(result.current.values.nota).toBe('vieja');
        expect(mutateAsync).not.toHaveBeenCalled();
    });

    it('splitRejected separa lo rechazado de lo demás', () => {
        expect(splitRejected({ a: 1, b: 2 }, { b: 'mal' })).toEqual({ bad: { b: 2 }, rest: { a: 1 } });
    });
});
