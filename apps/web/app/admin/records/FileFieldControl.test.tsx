// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileFieldControl } from './FileFieldControl';
import { PendingUploadsProvider, usePendingUploads, type PendingUploads } from './pendingUploads';

vi.mock('@/hooks/useAttachments', () => ({ useAttachments: () => new Map() }));

let uploads: PendingUploads;
let values: Record<string, unknown>;
let setOther: (v: string) => void;

/** Como `RecordFieldsForm`: su `onChange` arma los valores con los del momento. */
function Form(): JSX.Element {
    uploads = usePendingUploads();
    const [state, setState] = useState<Record<string, unknown>>({ otro: 'antes' });
    values = state;
    setOther = (v) => setState((s) => ({ ...s, otro: v }));
    return (
        <PendingUploadsProvider tracker={uploads.tracker}>
            <FileFieldControl id="field-9" value={state.archivo} onChange={(v) => setState({ ...state, archivo: v })} />
        </PendingUploadsProvider>
    );
}

describe('FileFieldControl (v0.1.525)', () => {
    let finish: (id: number) => void;

    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise((resolve) => {
                        finish = (id) => resolve(new Response(JSON.stringify({ id }), { status: 201 }));
                    }),
            ),
        );
        const { container } = render(
            <QueryClientProvider client={new QueryClient()}>
                <Form />
            </QueryClientProvider>,
        );
        fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'prueba.txt', { type: 'text/plain' })] } });
    });
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it('mientras sube cuenta como pendiente; al terminar, el archivo queda en el registro', async () => {
        expect(uploads.count).toBe(1);
        await act(async () => finish(77));
        await waitFor(() => expect(uploads.count).toBe(0));
        expect(values.archivo).toEqual([77]);
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('lo que se cambió en otro campo durante la subida no vuelve atrás', async () => {
        act(() => setOther('después'));
        await act(async () => finish(77));
        await waitFor(() => expect(uploads.count).toBe(0));
        expect(values).toEqual({ otro: 'después', archivo: [77] });
    });

    it('si se salió sin esperar, lo que termina de subir no toca nada', async () => {
        act(() => uploads.cancelAll());
        expect(uploads.count).toBe(0);
        await act(async () => {
            finish(77);
            await new Promise((r) => setTimeout(r, 20));
        });
        expect(values.archivo).toBeUndefined();
    });
});
