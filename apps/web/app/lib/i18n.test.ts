import { describe, expect, it } from 'vitest';

import { sprintf } from './i18n';

describe('sprintf', () => {
    it('un número ya formateado no se corta en el punto de miles', () => {
        expect(sprintf('%d registros', '41.920')).toBe('41.920 registros');
        expect(sprintf('%d registros', 41920)).toBe('41920 registros');
        expect(sprintf('%d de %d', '7', 9.9)).toBe('7 de 9');
        expect(sprintf('%2$s · %1$d', 3, 'x')).toBe('x · 3');
    });
});
