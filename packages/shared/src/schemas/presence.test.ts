import { describe, expect, it } from 'vitest';

import { PRESENCE_MAX_PEOPLE, presenceEnterSchema, presenceKey, presencePeople, type PresenceSeat, type PresenceViewer } from './presence';

const seat = (userId: number, name: string, editing: PresenceSeat['editing'] = [], guest = false): PresenceSeat => ({ userId, name, guest, editing });
const team = (userId: number, seesFields: number[] | null = null): PresenceViewer => ({ userId, seesUsers: null, seesFields: seesFields && new Set(seesFields) });

describe('presencia (ADR-S128)', () => {
    it('varias pestañas de una persona cuentan una vez, con todo lo que edita; uno mismo no se ve', () => {
        const people = presencePeople([seat(1, 'Ana', [7]), seat(2, 'Beto'), seat(1, 'Ana', ['description', 7])], team(2));
        expect(people).toEqual([{ user_id: 1, name: 'Ana', guest: false, editing: [7, 'description'] }]);
    });

    it('un campo oculto para quien mira no se cuenta (ni se dice que se edita algo)', () => {
        const seats = [seat(1, 'Ana', [7, 8])];
        expect(presencePeople(seats, team(2, [8]))[0]?.editing).toEqual([8]);
        expect(presencePeople(seats, team(2, []))).toEqual([{ user_id: 1, name: 'Ana', guest: false, editing: [] }]);
    });

    it('una persona invitada sólo ve a quien le corresponde', () => {
        const seats = [seat(1, 'Ana'), seat(2, 'Beto'), seat(9, 'Iris', [], true), seat(8, 'Otra', [], true)];
        expect(presencePeople(seats, { userId: 9, seesUsers: new Set([2]), seesFields: null }).map((p) => p.name)).toEqual(['Beto']);
        expect(presencePeople(seats, { userId: 9, seesUsers: new Set(), seesFields: null })).toEqual([]);
        expect(presencePeople(seats, team(1)).map((p) => [p.name, p.guest])).toEqual([['Beto', false], ['Iris', true], ['Otra', true]]);
    });

    it('quien edita va primero, el orden no baila y hay un tope', () => {
        const seats = [seat(3, 'Zoe', [1]), seat(1, 'Ana'), seat(2, 'Beto')];
        expect(presencePeople(seats, team(99)).map((p) => p.name)).toEqual(['Zoe', 'Ana', 'Beto']);
        expect(presencePeople([...seats].reverse(), team(99))).toEqual(presencePeople(seats, team(99)));
        const crowd = Array.from({ length: PRESENCE_MAX_PEOPLE + 20 }, (_, i) => seat(i + 1, `P${i}`));
        expect(presencePeople(crowd, team(9999))).toHaveLength(PRESENCE_MAX_PEOPLE);
    });

    it('los mensajes: sólo ids, sin claves de más', () => {
        const target = { type: 'record', list_id: 3, record_id: 5 } as const;
        expect(presenceKey(target)).toBe('record:3:5');
        expect(presenceEnterSchema.parse({ target })).toEqual({ target, editing: [] });
        expect(presenceEnterSchema.safeParse({ target, editing: [7, 'description'] }).success).toBe(true);
        expect(presenceEnterSchema.safeParse({ target, editing: ['un texto'] }).success).toBe(false);
        expect(presenceEnterSchema.safeParse({ target, editing: [], value: 'secreto' }).success).toBe(false);
        expect(presenceEnterSchema.safeParse({ target: { ...target, record_id: 'x' } }).success).toBe(false);
        expect(presenceEnterSchema.safeParse({ target, editing: Array.from({ length: 13 }, (_, i) => i + 1) }).success).toBe(false);
    });
});
