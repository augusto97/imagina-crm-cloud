// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { ToastProvider } from '@/components/ui/toast';
import type { RecordEntity } from '@/types/record';

import type { GridColumnRef } from './gridPlan';
import { useGridController } from './useGridController';

const NO_TITLES = new Map();
const rows = [1, 2].map((id) => ({ id, fields: {} })) as unknown as RecordEntity[];
const columns = ['a', 'b'].map((id) => ({ id, field: null })) as GridColumnRef[];

function Grid(): JSX.Element {
    const ref = useRef<HTMLDivElement>(null);
    const grid = useGridController({ containerRef: ref, rows, columns, listId: 1, canEdit: true, relationTitles: NO_TITLES });
    return (
        <>
            <button type="button">Antes</button>
            <div ref={ref} data-testid="grid" {...grid.containerProps}>
                <table>
                    <tbody>
                        {rows.map((r, i) => (
                            <tr key={r.id}>
                                <td><input type="checkbox" aria-label={`Fila ${i}`} /></td>
                                {columns.map((c, j) => (
                                    <td key={c.id} data-cell={`${i}:${j}`} data-active={grid.active?.row === i && grid.active.col === j ? 'true' : undefined}>
                                        <button type="button">{`Botón ${i}:${j}`}</button>
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr><td><button type="button">Agregar</button><button type="button">Calcular</button></td></tr>
                    </tfoot>
                </table>
            </div>
        </>
    );
}

const press = (key: string, shiftKey = false): boolean => {
    const el = document.activeElement!;
    const ev = createEvent.keyDown(el, { key, shiftKey });
    fireEvent(el, ev);
    return ev.defaultPrevented;
};
const activeCell = (): string | undefined => document.querySelector<HTMLElement>('[data-active="true"]')?.dataset.cell;

/** v0.1.525 — la tabla no atrapa a quien pasa con el teclado, y sigue siendo una hoja de cálculo para quien la usa. */
describe('Tab en la tabla', () => {
    afterEach(cleanup);
    const enter = (): void => {
        render(
            <QueryClientProvider client={new QueryClient()}>
                <ToastProvider><Grid /></ToastProvider>
            </QueryClientProvider>,
        );
        act(() => screen.getByText('Antes').focus());
        act(() => screen.getByTestId('grid').focus());
    };

    it('al llegar con Tab, el siguiente Tab sale: el navegador sigue desde lo último de las filas', () => {
        enter();
        expect(activeCell()).toBe('0:0');
        expect(press('Tab')).toBe(false);
        expect(document.activeElement?.textContent).toBe('Botón 1:1');
    });

    it('al usar las flechas, Tab pasa de celda; Escape y luego Tab sale', () => {
        enter();
        press('ArrowDown');
        expect(press('Tab')).toBe(true);
        expect(activeCell()).toBe('1:1');
        press('ArrowUp');
        press('Escape');
        expect(activeCell()).toBeUndefined();
        expect(press('Tab')).toBe(false);
        expect(document.activeElement?.textContent).toBe('Botón 1:1');
    });

    it('un clic en una celda es usarla: Tab pasa de celda', () => {
        enter();
        fireEvent.mouseDown(document.querySelector('[data-cell="0:0"]')!, { button: 0 });
        fireEvent.mouseUp(document.querySelector('[data-cell="0:0"]')!);
        expect(press('Tab')).toBe(true);
        expect(activeCell()).toBe('0:1');
    });

    it('Mayús + Espacio marca la fila de la celda activa', () => {
        enter();
        press('ArrowDown');
        press(' ', true);
        expect((screen.getByLabelText('Fila 1') as HTMLInputElement).checked).toBe(true);
        expect((screen.getByLabelText('Fila 0') as HTMLInputElement).checked).toBe(false);
    });

    it('el pie es una sola parada: flechas entre sus botones, Tab sale y Mayús + Tab vuelve a la tabla', () => {
        enter();
        act(() => screen.getByText('Agregar').focus());
        press('ArrowRight');
        expect(document.activeElement?.textContent).toBe('Calcular');
        press('Home');
        expect(press('Tab')).toBe(false);
        expect(document.activeElement?.textContent).toBe('Calcular');
        press('Tab', true);
        expect(document.activeElement).toBe(screen.getByTestId('grid'));
    });
});
