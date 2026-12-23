import { describe, expect, it } from 'vitest';

import { mentionTokenAt, notNotifiedText } from './mentionToken';

describe('mentionTokenAt', () => {
    it('encuentra el @ que se está escribiendo, también con acentos', () => {
        expect(mentionTokenAt('Hola @Mó', 8)).toEqual({ query: 'Mó', start: 5, end: 8 });
        expect(mentionTokenAt('@', 1)).toEqual({ query: '', start: 0, end: 1 });
        expect(mentionTokenAt('Hola\n@ana.p', 11)).toEqual({ query: 'ana.p', start: 5, end: 11 });
    });
    it('un correo ya escrito o un texto normal no abren el menú', () => {
        expect(mentionTokenAt('ana@acme', 8)).toBeNull();
        expect(mentionTokenAt('@ana hola', 9)).toBeNull();
        expect(mentionTokenAt('hola', 4)).toBeNull();
    });
});

describe('notNotifiedText', () => {
    it('nombra a la persona o al equipo que no lo ve', () => {
        expect(notNotifiedText(undefined)).toBeNull();
        expect(notNotifiedText([])).toBeNull();
        expect(notNotifiedText([{ name: 'Mateo', kind: 'user', missing: 1, total: 1 }])).toBe(
            'Mateo no puede ver este registro: no le llegará el aviso.',
        );
        expect(notNotifiedText([{ name: 'Ventas', kind: 'team', missing: 2, total: 5 }])).toContain('Del equipo Ventas, 2 de 5 personas no pueden ver');
        expect(notNotifiedText([{ name: 'Ventas', kind: 'team', missing: 3, total: 3 }])).toContain('Nadie más del equipo Ventas');
    });
});
