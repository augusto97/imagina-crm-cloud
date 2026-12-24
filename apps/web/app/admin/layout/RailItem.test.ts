import { describe, expect, it } from 'vitest';

import { hyphenate } from './RailItem';

describe('nombres del riel', () => {
    it('una palabra larga se corta por sílabas', () => {
        const show = (s: string): string => hyphenate(s).replace(/\u00ad/g, '·');
        expect(show('Oportunidades')).toBe('O·portu·ni·da·des');
        expect(show('Automatizaciones')).toBe('Au·to·ma·ti·za·cio·nes');
        expect(show('Reprogramación')).toBe('Re·pro·gra·ma·ción');
        // Lo que cabe no se toca.
        expect(show('Mi trabajo')).toBe('Mi trabajo');
        expect(show('Tickets de soporte')).toBe('Tickets de soporte');
    });
});
