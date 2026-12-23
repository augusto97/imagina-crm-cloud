import { describe, expect, it } from 'vitest';

import type { SharedWithMeDto } from '@imagina-base/shared';

import { guestTitle } from './guestTitle';

const shared = {
    lists: [{ id: 3, slug: 'clientes', name: 'Clientes' }],
    records: [{ id: 9, title: 'Propuesta', list_id: 4, list_slug: 'acuerdos', list_name: 'Acuerdos' }],
} as unknown as SharedWithMeDto;

describe('título de la pestaña de una persona invitada', () => {
    it.each([
        ['/lists/acuerdos/records/9', '', null, 'Propuesta · Acuerdos'],
        ['/lists/clientes/records', '?view=21', null, 'Clientes'],
        ['/lists/clientes/records', '?record=12', 'Ana', 'Ana · Clientes'],
        ['/lists/3/records/12', '', 'Ana', 'Ana · Clientes'],
        ['/shared', '', null, 'Compartido conmigo'],
        ['/settings', '?s=perfil', null, 'Tu cuenta'],
        ['/lists/otra/records', '', null, null],
    ])('%s%s', (path, search, loaded, expected) => {
        expect(guestTitle(path, search, shared, loaded)).toBe(expected);
    });

    it('sin datos todavía queda sólo la empresa', () => {
        expect(guestTitle('/lists/clientes/records', '', undefined, null)).toBeNull();
    });
});
