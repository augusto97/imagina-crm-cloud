import { describe, expect, it } from 'vitest';
import type { PresencePerson } from '@imagina-base/shared';

import { announcement, doingText, namesText, peopleText } from './presenceText';

const p = (user_id: number, name: string, editing: PresencePerson['editing'] = []): PresencePerson => ({ user_id, name, guest: false, editing });

describe('lo que se dice de quien más está (ADR-S128)', () => {
    it('nombres', () => {
        expect(namesText([p(1, 'Ana')])).toBe('Ana');
        expect(namesText([p(1, 'Ana'), p(2, 'Beto')])).toBe('Ana y Beto');
        expect(namesText([p(1, 'Ana'), p(2, 'Beto'), p(3, 'Cami')])).toBe('Ana, Beto y Cami');
        expect(namesText([p(1, 'Ana'), p(2, 'Beto'), p(3, 'Cami'), p(4, 'Dani')])).toBe('Ana, Beto y 2 más');
    });

    it('qué hace cada persona; un campo que no conozco no se nombra', () => {
        const label = (e: PresencePerson['editing'][number]): string | null => (e === 4 ? 'Estado del Pago' : null);
        expect(doingText(p(1, 'Ana'))).toBe('Está viendo esto');
        expect(doingText(p(1, 'Ana', ['description', 4]), label)).toBe('Está editando la descripción');
        expect(doingText(p(1, 'Ana', ['content']))).toBe('Está haciendo cambios');
        expect(doingText(p(1, 'Ana', [4]), label)).toBe('Está editando «Estado del Pago»');
        expect(doingText(p(1, 'Ana', [99]), label)).toBe('Está editando');
        expect(peopleText([p(1, 'Ana', [4]), p(2, 'Beto')], label)).toBe('Ana está editando «Estado del Pago». Beto está viendo esto');
    });

    it('al lector de pantalla: quién llegó y quién empezó con la descripción; nada más', () => {
        const ana = p(1, 'Ana');
        const beto = p(2, 'Beto');
        expect(announcement([], [ana])).toBe('Ana también tiene esto abierto.');
        expect(announcement([], [ana, beto])).toBe('Ana y Beto también tienen esto abierto.');
        expect(announcement([ana], [p(1, 'Ana', ['description'])])).toBe('Ana está editando la descripción.');
        // Un campo, seguir editando o irse no interrumpe.
        expect(announcement([ana], [p(1, 'Ana', [4])])).toBe('');
        expect(announcement([p(1, 'Ana', ['description'])], [p(1, 'Ana', ['description', 4])])).toBe('');
        expect(announcement([ana, beto], [ana])).toBe('');
    });
});
