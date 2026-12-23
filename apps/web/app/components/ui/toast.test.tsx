// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isInsideFloatingUi } from '@/lib/escapeGuard';

import { ToastProvider, useToast } from './toast';

function Launcher({ onAction }: { onAction: () => void }): JSX.Element {
    const toast = useToast();
    return (
        <button type="button" onClick={() => toast.show({ variant: 'warning', title: 'Falta avisar', action: { label: 'Dar acceso', onClick: onAction } })}>
            abrir
        </button>
    );
}

afterEach(cleanup);

describe('avisos (ADR-S128)', () => {
    it('el botón de un aviso no es «afuera» de la ficha, tampoco cuando el aviso ya se quitó', () => {
        const onAction = vi.fn();
        render(<ToastProvider><Launcher onAction={onAction} /></ToastProvider>);
        act(() => screen.getByText('abrir').click());
        const button = screen.getByText('Dar acceso');
        expect(isInsideFloatingUi(button)).toBe(true);
        fireEvent.click(button);
        expect(onAction).toHaveBeenCalledOnce();
        // Radix pregunta después del click, con el aviso ya fuera del documento.
        expect(button.isConnected).toBe(false);
        expect(isInsideFloatingUi(button)).toBe(true);
    });

    it('la zona de avisos es una región viva: una ventana modal no la oculta al lector de pantalla', () => {
        render(<ToastProvider><span /></ToastProvider>);
        expect(screen.getByRole('region', { name: 'Notificaciones' }).hasAttribute('aria-live')).toBe(true);
    });
});
