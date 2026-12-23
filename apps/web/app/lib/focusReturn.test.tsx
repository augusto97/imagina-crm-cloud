// @vitest-environment jsdom
import * as Dialog from '@radix-ui/react-dialog';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installFocusReturn } from './focusReturn';

/** Una ventana abierta por estado, sin `Dialog.Trigger`: como casi todas las de la app. */
function Screen({ autoFocus = false, next = false }: { autoFocus?: boolean; next?: boolean }): JSX.Element {
    const [open, setOpen] = useState(false);
    const [closed, setClosed] = useState(false);
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>Abrir</button>
            <Dialog.Root open={open} onOpenChange={setOpen}>
                <Dialog.Portal>
                    <Dialog.Content aria-describedby={undefined}>
                        <Dialog.Title>Alta</Dialog.Title>
                        <input aria-label="Nombre" autoFocus={autoFocus} />
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                window.setTimeout(() => setClosed(true), 0);
                            }}
                        >
                            Listo
                        </button>
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
            {next && closed && <input aria-label="Siguiente" autoFocus />}
        </>
    );
}

const settle = (): void => act(() => void vi.runAllTimers());

describe('installFocusReturn', () => {
    let stop: () => void;
    beforeEach(() => {
        vi.useFakeTimers();
        stop = installFocusReturn();
    });
    afterEach(() => {
        stop();
        cleanup();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const openAndClose = (): void => {
        screen.getByText('Abrir').focus();
        fireEvent.click(screen.getByText('Abrir'));
        settle();
        expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
        fireEvent.click(screen.getByText('Listo'));
        settle();
        expect(screen.queryByRole('dialog')).toBeNull();
    };

    it.each([false, true])('vuelve al botón que la abrió (con autoFocus: %s)', (autoFocus) => {
        render(<Screen autoFocus={autoFocus} />);
        openAndClose();
        expect(document.activeElement).toBe(screen.getByText('Abrir'));
    });

    it('abierta desde un menú que ya se cerró, vuelve al botón del menú', () => {
        const button = document.createElement('button');
        const menu = document.createElement('div');
        menu.setAttribute('role', 'menu');
        menu.innerHTML = '<div role="menuitem" tabindex="-1">Editar</div>';
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        dialog.innerHTML = '<input />';
        document.body.append(button, menu);
        button.focus();
        menu.querySelector<HTMLElement>('div')!.focus();
        menu.remove();
        document.body.append(dialog);
        dialog.querySelector('input')!.focus();
        dialog.remove();
        dialog.dispatchEvent(new CustomEvent('focusScope.autoFocusOnUnmount'));
        vi.runAllTimers();
        expect(document.activeElement).toBe(button);
        button.remove();
    });

    it('si al abrirla ya no había nada enfocado, no vuelve a un cuadro que se había dejado', () => {
        // jsdom dice que la ventana no tiene el foco mientras se sale de un cuadro.
        vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        render(<><input aria-label="Buscar" /><Screen /></>);
        act(() => screen.getByLabelText('Buscar').focus());
        act(() => screen.getByLabelText('Buscar').blur());
        fireEvent.click(screen.getByText('Abrir'));
        settle();
        fireEvent.click(screen.getByText('Listo'));
        settle();
        expect(document.activeElement).toBe(document.body);
    });

    it('no le quita el foco a lo que apareció al cerrar', () => {
        render(<Screen next />);
        openAndClose();
        expect(document.activeElement).toBe(screen.getByLabelText('Siguiente'));
    });
});
