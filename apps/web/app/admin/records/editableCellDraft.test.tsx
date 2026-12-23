// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { ToastProvider } from '@/components/ui/toast';
import type { FieldEntity } from '@/types/field';

import { EditableCell, RecordUpdaterProvider } from './EditableCell';
import { GridEditContext, GridEditStore, gridCellKey } from './grid/editStore';

const field = { id: 9, slug: 'estimacion', label: 'Estimación', type: 'duration', config: {}, is_required: false } as unknown as FieldEntity;

/** v0.1.526 — la primera vez que se abre una celda, el editor muestra lo mismo que la celda. */
describe('abrir el editor de una celda', () => {
    afterEach(cleanup);
    it('una duración aparece como «20h», no como 1200', () => {
        const store = new GridEditStore();
        render(
            <QueryClientProvider client={new QueryClient()}>
                <MemoryRouter>
                    <ToastProvider>
                        <RecordUpdaterProvider listId={1}>
                            <GridEditContext.Provider value={store}>
                                <EditableCell field={field} recordId={31} listId={1} value={1200} />
                            </GridEditContext.Provider>
                        </RecordUpdaterProvider>
                    </ToastProvider>
                </MemoryRouter>
            </QueryClientProvider>,
        );
        act(() => store.request(gridCellKey(31, 9), null));
        expect(screen.getByLabelText<HTMLInputElement>('Estimación').value).toBe('20h');
    });
});
