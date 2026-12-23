import { describe, expect, it } from 'vitest';

import { recordsEmptyReason, recordsEmptyText } from './recordsEmptyReason';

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
        const search = recordsEmptyText('search', 'Pagada');
        expect(search.title).toContain('«Pagada»');
        expect(search.description).toMatch(/opciones, los números y las fechas/);
    });
});
