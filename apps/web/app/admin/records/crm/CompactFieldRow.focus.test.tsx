// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FieldEntity } from '@/types/field';

import { CompactFieldRow } from './CompactFieldRow';

const field = { id: 7, slug: 'correo', label: 'Correo', type: 'email', config: {}, is_required: false } as unknown as FieldEntity;

function show(error?: string): ReturnType<typeof render> {
    return render(
        <QueryClientProvider client={new QueryClient()}>
            <CompactFieldRow field={field} listId={1} value="" onChange={() => undefined} error={error} scan={false} />
            <button type="button">Siguiente</button>
        </QueryClientProvider>,
    );
}

/** v0.1.525 — editar con teclado: el foco nunca se pierde al salir del cuadro. */
describe('CompactFieldRow con teclado', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('al salir con Tab, el cuadro sigue montado hasta que el foco llega al siguiente', () => {
        show();
        fireEvent.click(screen.getByText('Agregar…'));
        const input = screen.getByRole('textbox');
        expect(document.activeElement).toBe(input);
        act(() => screen.getByText('Siguiente').focus());
        expect(input.isConnected).toBe(true);
        act(() => void vi.runAllTimers());
        expect(input.isConnected).toBe(false);
        expect(document.activeElement).toBe(screen.getByText('Siguiente'));
    });

    it.each(['Enter', 'Escape'])('con %s vuelve al valor de ese mismo campo', (key) => {
        show();
        fireEvent.click(screen.getByText('Agregar…'));
        fireEvent.keyDown(screen.getByRole('textbox'), { key });
        act(() => void vi.runAllTimers());
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(document.activeElement?.getAttribute('aria-label')).toBe('Agregar Correo');
    });

    it('el error se anuncia y queda enlazado al control, también al pasar a editar', () => {
        const view = show('Email inválido');
        const alert = screen.getByRole('alert');
        expect(alert.textContent).toBe('Email inválido');
        expect(screen.getByLabelText('Agregar Correo').getAttribute('aria-describedby')).toBe(alert.id);
        fireEvent.click(screen.getByText('Agregar…'));
        const input = screen.getByRole('textbox');
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(input.getAttribute('aria-describedby')).toBe(alert.id);
        view.unmount();
    });
});
