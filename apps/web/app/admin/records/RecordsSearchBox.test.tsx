// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecordsSearchBox } from './RecordsSearchBox';

function Box({ initial = '', busy = false, onEscape }: { initial?: string; busy?: boolean; onEscape?: () => void }): JSX.Element {
    const [value, setValue] = useState(initial);
    return (
        <div onKeyDown={(e) => e.key === 'Escape' && onEscape?.()}>
            <RecordsSearchBox value={value} onChange={setValue} busy={busy} hint="Escribe lo que ves" />
        </div>
    );
}
const input = (): HTMLInputElement => screen.getByRole('textbox', { name: 'Buscar en la lista' });

describe('RecordsSearchBox', () => {
    afterEach(cleanup);

    it('la X limpia y deja el cursor en el cuadro', () => {
        render(<Box />);
        expect(screen.queryByRole('button', { name: 'Limpiar búsqueda' })).toBeNull();
        fireEvent.change(input(), { target: { value: 'pagada' } });
        fireEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
        expect(input().value).toBe('');
        expect(document.activeElement).toBe(input());
        expect(screen.queryByRole('button', { name: 'Limpiar búsqueda' })).toBeNull();
    });

    it('Esc limpia sin cerrar nada de alrededor; vacío, deja pasar la tecla', () => {
        const outer = vi.fn();
        render(<Box initial="acme" onEscape={outer} />);
        fireEvent.keyDown(input(), { key: 'Escape' });
        expect(input().value).toBe('');
        expect(outer).not.toHaveBeenCalled();
        fireEvent.keyDown(input(), { key: 'Escape' });
        expect(outer).toHaveBeenCalledTimes(1);
    });

    it('la ayuda sale con el cursor adentro y se va al escribir', () => {
        render(<Box />);
        expect(screen.queryByText('Escribe lo que ves')).toBeNull();
        fireEvent.focus(input());
        const hint = screen.getByText('Escribe lo que ves');
        expect(input().getAttribute('aria-describedby')).toBe(hint.id);
        fireEvent.change(input(), { target: { value: 'a' } });
        expect(screen.queryByText('Escribe lo que ves')).toBeNull();
    });
});
