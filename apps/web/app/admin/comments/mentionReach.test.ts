import { describe, expect, it } from 'vitest';
import type { MentionAccess } from '@imagina-base/shared';

import { mentionReach, missedInDescription } from './mentionReach';
import { mentionsIn } from './useMissedMentions';

const access: MentionAccess = {
    blocked_user_ids: [5, 8],
    guest_ids: [8, 9],
    teams: [
        { id: 1, missing: 2, total: 5 },
        { id: 2, missing: 3, total: 3 },
    ],
};

describe('a quién no le llega una mención (ADR-S128)', () => {
    it('en las sugerencias', () => {
        expect(mentionReach(undefined, { id: 5 }, 'internal')).toBeNull();
        expect(mentionReach(access, { id: 3 }, 'internal')).toBeNull();
        expect(mentionReach(access, { id: 5 }, 'internal')).toEqual({ text: 'No ve este registro', blocked: true });
        // Una persona invitada con el registro: depende de quién lee el comentario.
        expect(mentionReach(access, { id: 9 }, 'internal')?.blocked).toBe(true);
        expect(mentionReach(access, { id: 9 }, 'guest')?.blocked).toBe(false);
        expect(mentionReach(access, { id: 9 }, 'description')).toEqual({ text: 'Persona invitada: sí lee la descripción', blocked: false });
        expect(mentionReach(access, { id: 8 }, 'description')?.text).toBe('No ve este registro');
        // El equipo 5 no es la persona 5.
        expect(mentionReach(access, { kind: 'team', id: 5 }, 'internal')).toBeNull();
        expect(mentionReach(access, { kind: 'team', id: 1 }, 'internal')?.text).toBe('2 de 5 no ven este registro');
        expect(mentionReach(access, { kind: 'team', id: 2 }, 'internal')?.text).toBe('Nadie del equipo ve este registro');
    });

    it('en la descripción: qué pasa y qué se comparte para arreglarlo', () => {
        const none = { users: [], teams: [] };
        expect(missedInDescription(access, { ...none, users: [{ id: 3, label: 'Cami' }, { id: 9, label: 'Iris' }] })).toBeNull();
        const guest = missedInDescription(access, { ...none, users: [{ id: 8, label: 'Olga' }] });
        expect(guest?.share).toBe('record');
        expect(guest?.text).toContain('Olga es una persona invitada y no tiene este registro');
        const both = missedInDescription(access, { users: [{ id: 5, label: 'Mateo' }, { id: 8, label: 'Olga' }], teams: [{ id: 1, label: 'Ventas' }] });
        expect(both?.share).toBe('list');
        expect(both?.text).toContain('Mateo no puede ver este registro');
        expect(both?.text).toContain('Del equipo Ventas, 2 de 5 personas');
    });

    it('lee las menciones de un documento, anidadas y con su nombre', () => {
        const doc = {
            type: 'doc',
            content: [
                { type: 'paragraph', content: [{ type: 'mentionUser', attrs: { id: 5, label: '@Mateo' } }, { type: 'text', text: ' ' }] },
                { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'mentionTeam', attrs: { id: 1, label: 'Ventas' } }] }] }] },
                { type: 'paragraph', content: [{ type: 'mentionRecord', attrs: { id: 77, label: 'Pedido' } }, { type: 'mentionUser', attrs: { id: 'x' } }] },
            ],
        };
        expect(mentionsIn(doc as never)).toEqual({ users: [{ id: 5, label: 'Mateo' }], teams: [{ id: 1, label: 'Ventas' }] });
    });
});
