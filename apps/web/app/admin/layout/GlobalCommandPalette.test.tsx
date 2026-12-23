// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GlobalSearchHit } from '@imagina-base/shared';

import { api, ApiError } from '@/lib/api';

import { GlobalCommandPalette } from './GlobalCommandPalette';

vi.mock('@/lib/permissions', async (original) => ({ ...(await original<typeof import('@/lib/permissions')>()), useCan: () => true }));
vi.mock('@/admin/help/usePaletteHelpCommands', () => ({ usePaletteHelpCommands: () => ({ actions: [], guides: [] }) }));

const hit = (over: Partial<GlobalSearchHit>): GlobalSearchHit => ({
    record_id: 1, parent_id: null, title: 'Acme', match: null, matches: [], list_id: 5, list_slug: 'facturas', list_name: 'Facturas',
    list_icon: null, list_color: null, updated_at: '2026-01-01T00:00:00Z', ...over,
});

function Where(): JSX.Element {
    const l = useLocation();
    return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
}

describe('GlobalCommandPalette — registros', () => {
    /** Qué responde la búsqueda para cada texto. */
    let answers: Record<string, () => Promise<GlobalSearchHit[]>>;
    beforeEach(() => {
        Element.prototype.scrollIntoView = vi.fn();
        answers = {};
        vi.spyOn(api, 'get').mockImplementation(((path: string, opts?: { query?: { q?: string } }) => {
            if (path !== '/search') return Promise.resolve({ data: [] });
            const answer = answers[opts?.query?.q ?? ''];
            return (answer ? answer() : Promise.resolve([])).then((data) => ({ data }));
        }) as never);
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    const mount = (): void => {
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(
            <QueryClientProvider client={qc}>
                <MemoryRouter>
                    <GlobalCommandPalette open onOpenChange={() => undefined} />
                    <Where />
                </MemoryRouter>
            </QueryClientProvider>,
        );
    };
    const box = (): HTMLInputElement => screen.getByRole('combobox');
    const type = (value: string): void => void fireEvent.change(box(), { target: { value } });

    it('dice en qué campo coincidió, con el valor ya escrito', async () => {
        answers.pagada = async () => [hit({ matches: [{ label: 'Estado', value: 'Pagada' }, { label: 'Monto', value: '$ 1.500.000' }] })];
        mount();
        type('pagada');
        const row = await screen.findByRole('option', { name: /Acme/ });
        expect(row.textContent).toContain('Facturas · Estado: Pagada · Monto: $ 1.500.000');
    });

    it('vacía cuenta qué se puede escribir; sin resultados, qué hacer; y la X vuelve al principio', async () => {
        mount();
        expect(screen.getByTestId('palette-hint').textContent).toContain('«#28»');
        type('zzz nada');
        expect(screen.queryByTestId('palette-hint')).toBeNull();
        expect((await screen.findByTestId('palette-empty')).textContent).toContain('Nada coincide con «zzz nada»');
        fireEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
        expect(box().value).toBe('');
        expect(document.activeElement).toBe(box());
        expect(screen.getByTestId('palette-hint')).toBeTruthy();
    });

    it('si la búsqueda falla lo dice y deja reintentar (no «sin resultados»)', async () => {
        let fail = true;
        answers.acme = async () => {
            if (fail) throw new ApiError('La consulta tardó demasiado', 503, 'timeout');
            return [hit({})];
        };
        mount();
        type('acme');
        expect((await screen.findByRole('alert')).textContent).toContain('La consulta tardó demasiado');
        expect(screen.queryByTestId('palette-empty')).toBeNull();
        fail = false;
        fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
        expect(await screen.findByRole('option', { name: /Acme/ })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('«Enter» antes de que llegue la respuesta abre el resultado nuevo, no el de antes', async () => {
        let release: (h: GlobalSearchHit[]) => void = () => undefined;
        answers.ac = async () => [hit({ record_id: 1, title: 'Acción' })];
        answers.acme = () => new Promise((ok) => (release = ok));
        mount();
        type('ac');
        await screen.findByRole('option', { name: /Acción/ });
        type('acme');
        // El anterior sigue a la vista mientras tanto, pero no se abre.
        expect(screen.getByRole('option', { name: /Acción/ })).toBeTruthy();
        fireEvent.keyDown(box(), { key: 'Enter' });
        expect(screen.getByTestId('where').textContent).toBe('/');
        await waitFor(() => expect(api.get).toHaveBeenCalledWith('/search', expect.objectContaining({ query: { q: 'acme', limit: 20 } })));
        await act(async () => release([hit({ record_id: 2, title: 'Acme S.A.' })]));
        await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/lists/facturas/records?record=2'));
    });
});
