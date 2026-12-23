import { describe, expect, it } from 'vitest';

import { setTenantFormat } from '@/lib/tenantFormat';

import { recordsEmptyReason, recordsEmptyText, searchHintFor, searchMissHint } from './recordsEmptyReason';

describe('recordsEmptyReason', () => {
    it('dice lo que pasa de verdad', () => {
        expect(recordsEmptyReason({ search: '', filtered: false, ownOnly: false })).toBe('none');
        expect(recordsEmptyReason({ search: '  ', filtered: false, ownOnly: true })).toBe('own');
        expect(recordsEmptyReason({ search: 'ana', filtered: false, ownOnly: true })).toBe('search');
        expect(recordsEmptyReason({ search: '', filtered: true, ownOnly: true })).toBe('filters');
        expect(recordsEmptyReason({ search: 'ana', filtered: true, ownOnly: false })).toBe('search_filters');
    });
    it('una lista recién creada no habla de filtros, y una búsqueda sin resultados dice dónde busca', () => {
        const none = recordsEmptyText('none', '');
        expect(`${none.title} ${none.description}`).not.toMatch(/filtro/i);
        const search = recordsEmptyText('search', 'Pagada', 'Escribe lo que ves');
        expect(search.title).toContain('«Pagada»');
        expect(search.description).toBe('Escribe lo que ves');
    });

    it('la ayuda del buscador usa ejemplos de ESTA lista, escritos como la empresa', () => {
        setTenantFormat({ number_format: 'dot_comma', date_format: 'dmy', time_format: 'h24', timezone: 'America/Bogota' });
        const now = new Date('2026-03-16T03:30:00Z');
        const full = searchHintFor([
            { type: 'text' },
            { type: 'select', config: { options: [{ value: 'st', label: 'Pagada' }] } },
            { type: 'currency' },
            { type: 'date' },
        ], now);
        expect(full).toContain('«Pagada», «1.500» o «15/03/2026»');
        expect(searchHintFor([{ type: 'text' }], now)).not.toContain('«');
        expect(searchHintFor([{ type: 'text' }, { type: 'date' }], now)).toContain('un texto, «15/03/2026».');
        // Lo vinculado se ve en la tabla y no se busca: sin resultados, se dice por dónde.
        expect(searchMissHint([{ type: 'text' }], now)).toBe(searchHintFor([{ type: 'text' }], now));
        expect(searchMissHint([{ type: 'text' }, { type: 'relation', label: 'Cliente' }], now)).toContain('(«Cliente») se busca con Filtrar.');
        setTenantFormat({ number_format: 'comma_dot', date_format: 'ymd', time_format: 'h24', timezone: null });
    });
});
