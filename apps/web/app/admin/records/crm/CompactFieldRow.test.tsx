// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { FieldEntity } from '@/types/field';

import { CompactFieldRow } from './CompactFieldRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

const field = (type: string): FieldEntity =>
    ({ id: 1, list_id: 1, slug: 'x', label: 'Campo', type, config: { options: [{ value: 'a', label: 'Opción A' }] }, is_required: false, position: 1 }) as unknown as FieldEntity;

const draw = (type: string, value: unknown, readOnly: boolean): void => {
    act(() =>
        root.render(
            <QueryClientProvider client={new QueryClient()}>
                <CompactFieldRow field={field(type)} listId={1} value={value} onChange={() => undefined} readOnly={readOnly} scan={false} />
            </QueryClientProvider>,
        ),
    );
};

describe('CompactFieldRow de sólo lectura', () => {
    it('quien no puede editar ve el valor, sin controles para escribir', () => {
        for (const [type, value] of [['text', 'Acme'], ['text', null], ['select', 'a'], ['date', null]] as const) {
            draw(type, value, true);
            expect(host.querySelectorAll('button, input, [role="combobox"]'), type).toHaveLength(0);
            expect(host.textContent).not.toContain('Agregar');
        }
        draw('select', 'a', true);
        expect(host.textContent).toContain('Opción A');
    });

    it('quien puede editar sí tiene con qué', () => {
        draw('text', null, false);
        expect(host.querySelectorAll('button').length).toBeGreaterThan(0);
    });
});

describe('CompactFieldRow con un número que no se entiende', () => {
    it('lo dice una sola vez mientras se edita, y con la fila cerrada queda el error del servidor', () => {
        const at = (value: unknown): void =>
            act(() =>
                root.render(
                    <QueryClientProvider client={new QueryClient()}>
                        <CompactFieldRow field={field('currency')} listId={1} value={value} onChange={() => undefined} error="Se esperaba un número." scan={false} />
                    </QueryClientProvider>,
                ),
            );
        at('25 mil');
        expect(host.textContent).toContain('Se esperaba un número.');
        act(() => host.querySelector<HTMLElement>('button')!.click());
        expect(host.textContent).toContain('«25 mil» no es un número');
        expect(host.textContent).not.toContain('Se esperaba un número.');
    });
});
