// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setTenantFormat } from '@/lib/tenantFormat';

import { NumberInput } from './NumberInput';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let current: unknown;
const done = vi.fn();

function Harness({ initial, withDone = true }: { initial: unknown; withDone?: boolean }): JSX.Element {
    const [v, setV] = useState<unknown>(initial);
    current = v;
    return (
        <form>
            <NumberInput value={v} onChange={setV} onInvalid={setV} onDone={withDone ? done : undefined} aria-label="Valor" />
        </form>
    );
}

beforeEach(() => {
    setTenantFormat({ number_format: 'dot_comma' });
    done.mockClear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    setTenantFormat(null);
});

const input = (): HTMLInputElement => host.querySelector('input')!;
const type = (text: string): void => {
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text);
        input().dispatchEvent(new Event('input', { bubbles: true }));
    });
};
const key = (k: string): void => act(() => void input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
const draw = (initial: unknown, withDone = true): void => {
    act(() => root.render(<Harness initial={initial} withDone={withDone} />));
    act(() => input().focus());
};

describe('NumberInput', () => {
    it('«1.250.000,50» queda en 1250000,5 y al salir se ve con miles', () => {
        draw(null);
        type('1.250.000,50');
        expect(current).toBe(1250000.5);
        act(() => input().blur());
        expect(input().value).toBe('1.250.000,5');
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('al entrar se edita sin miles: agregar un cero a 1.500 da 15.000, no 1,5', () => {
        draw(1500);
        expect(input().value).toBe('1500');
        type('15000');
        act(() => input().blur());
        expect(current).toBe(15000);
        expect(input().value).toBe('15.000');
    });

    it('lo que no se entiende avisa, no deja el número de antes y no cierra', () => {
        draw(500);
        type('12 x 3');
        expect(current).toBe('12 x 3');
        expect(host.querySelector('[role="alert"]')).toBeNull();
        act(() => input().blur());
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('«12 x 3» no es un número');
        expect(input().getAttribute('aria-invalid')).toBe('true');
        expect(input().checkValidity()).toBe(false);
        expect(done).not.toHaveBeenCalled();
        act(() => input().focus());
        type('1.200');
        key('Enter');
        expect(current).toBe(1200);
        expect(input().checkValidity()).toBe(true);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('un signo suelto también avisa al salir', () => {
        draw(500);
        type('-');
        expect(current).toBe(500);
        act(() => input().blur());
        expect(current).toBe('-');
        expect(host.querySelector('[role="alert"]')).not.toBeNull();
    });

    it('Esc sobre algo ilegible vuelve al valor de antes; vacío es vacío', () => {
        draw(500);
        type('abc');
        key('Escape');
        expect(current).toBe(500);
        expect(host.querySelector('[role="alert"]')).toBeNull();
        type('');
        expect(current).toBeNull();
    });

    it('un valor que llega de afuera se muestra; mirar sin escribir no cambia nada', () => {
        draw(1234.56789, false);
        act(() => input().blur());
        expect(current).toBe(1234.56789);
        expect(input().value).toBe('1.234,56789');
    });
});
