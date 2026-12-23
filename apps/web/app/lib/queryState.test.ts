import { describe, expect, it } from 'vitest';

import { loadFailed } from './queryState';

describe('loadFailed', () => {
    const failed = (status: number): Error => Object.assign(new Error('x'), { status });
    it('un refresco que falla no tapa lo ya cargado; la primera carga fallida, sí', () => {
        expect(loadFailed({ isError: true, data: undefined, error: failed(502) })).toBe(true);
        expect(loadFailed({ isError: true, data: { data: [] }, error: failed(502) })).toBe(false);
        expect(loadFailed({ isError: false, data: undefined, error: null })).toBe(false);
    });
    it('si el servidor dice que ya no existe o ya no es suyo, no se queda mostrando lo viejo', () => {
        expect(loadFailed({ isError: true, data: 1, error: failed(404) })).toBe(true);
        expect(loadFailed({ isError: true, data: 1, error: failed(403) })).toBe(true);
    });
});
