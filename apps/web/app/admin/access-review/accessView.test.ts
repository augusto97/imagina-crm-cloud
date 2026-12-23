import type { AccessGuest, AccessReviewList } from '@imagina-base/shared';
import { describe, expect, it } from 'vitest';

import { accessReviewHref, filterLists, guestKeys, listKey, noticeTarget, placeParams, readPlace, recordKey, selectionItems, type AccessPlace } from './accessView';

const list = (over: Partial<AccessReviewList>): AccessReviewList => ({
    list_id: 1,
    slug: 'clientes',
    name: 'Clientes',
    icon: null,
    color: null,
    view: 'all',
    create: true,
    edit: 'all',
    delete: 'none',
    source: { kind: 'role', name: 'Agente', configured: false },
    limited_by_role: false,
    mirror_of: null,
    hidden_fields: [],
    readonly_fields: [],
    shared_records: 0,
    ...over,
});

describe('la dirección de la revisión', () => {
    const places: Array<Partial<AccessPlace>> = [
        {},
        { tab: 'people', subject: { kind: 'person', id: '7' } },
        { tab: 'people', subject: { kind: 'team', id: '3' } },
        { tab: 'people', subject: { kind: 'role', id: 'custom:5' } },
        { tab: 'guests', guestFilter: 'whole_list', guestList: 12 },
        { tab: 'guests', guestFilter: 'dead' },
        { tab: 'people', peopleIdle: true },
        { tab: 'outside' },
    ];
    it('va y vuelve sin perder nada', () => {
        for (const p of places) {
            const read = readPlace(new URLSearchParams(placeParams(p)));
            expect(read).toEqual({ tab: 'people', subject: null, peopleIdle: false, guestFilter: 'all', guestList: null, ...p });
        }
    });

    it('siempre lleva la sección de Ajustes', () => {
        expect(accessReviewHref({ subject: { kind: 'person', id: '7' } })).toBe('/settings?s=accesos&persona=7');
        expect(accessReviewHref()).toBe('/settings?s=accesos');
    });

    it('lo que no se entiende cae en la primera pestaña', () => {
        expect(readPlace(new URLSearchParams('s=accesos&ver=nada&filtro=x&lista=abc'))).toEqual({ tab: 'people', subject: null, peopleIdle: false, guestFilter: 'all', guestList: null });
    });
});

describe('noticeTarget', () => {
    it('lleva al lugar donde se arregla', () => {
        expect(noticeTarget({ kind: 'guest_whole_list', list_id: 4, list_name: 'Clientes', people: 3, editors: 0 })?.place).toEqual({ tab: 'guests', guestFilter: 'whole_list', guestList: 4 });
        expect(noticeTarget({ kind: 'tokens_idle', tokens: 1 })?.place).toEqual({ tab: 'outside' });
        expect(noticeTarget({ kind: 'members_idle', people: 1 })).toMatchObject({ place: { tab: 'people', peopleIdle: true }, label: 'Ver quién es' });
    });
});

describe('filterLists', () => {
    const lists = [
        list({}),
        list({ list_id: 2, name: 'Facturación', view: 'none', create: false, edit: 'none' }),
        list({ list_id: 3, name: 'Órdenes', source: { kind: 'person' } }),
        list({ list_id: 4, name: 'Sueldos', hidden_fields: [{ id: 9, label: 'Monto' }] }),
    ];
    const names = (l: AccessReviewList[]): string[] => l.map((x) => x.name);
    it('busca sin acentos ni mayúsculas', () => {
        expect(names(filterLists(lists, 'ordenes', 'all'))).toEqual(['Órdenes']);
        expect(names(filterLists(lists, ' FACTURACION ', 'all'))).toEqual(['Facturación']);
    });
    it('sólo las que ve; sólo las que se salen de su rol', () => {
        expect(names(filterLists(lists, '', 'visible'))).toEqual(['Clientes', 'Órdenes', 'Sueldos']);
        expect(names(filterLists(lists, '', 'exceptions'))).toEqual(['Órdenes', 'Sueldos']);
    });
    it('una lista que no ve pero de la que le compartieron un registro sí cuenta como visible', () => {
        expect(filterLists([list({ view: 'none', create: false, edit: 'none', shared_records: 2 })], '', 'visible')).toHaveLength(1);
    });
});

describe('elegir accesos de invitados', () => {
    it('las claves vuelven a ser lo que pide el servidor', () => {
        expect(selectionItems([listKey(7, 12), recordKey(33)])).toEqual([
            { kind: 'list', user_id: 7, list_id: 12 },
            { kind: 'record', share_id: 33 },
        ]);
    });
    it('dos personas con la misma lista no se confunden', () => {
        expect(listKey(7, 12)).not.toBe(listKey(8, 12));
        const g = { user_id: 7, lists: [{ list_id: 12 }], records: [{ share_id: 33 }] } as unknown as AccessGuest;
        expect(guestKeys(g)).toEqual([listKey(7, 12), recordKey(33)]);
    });
});
