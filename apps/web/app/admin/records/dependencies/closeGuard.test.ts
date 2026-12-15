import { describe, expect, it } from 'vitest';

import { closesRecord, joinNames, pendingLines } from './closeGuard';
import type { FieldEntity } from '@/types/field';

const status = {
    id: 5,
    slug: 'estado',
    label: 'Estado',
    type: 'select',
    config: {
        options: [
            { value: 'nuevo', label: 'Nuevo', group: 'open' },
            { value: 'listo', label: 'Listo', group: 'done' },
            { value: 'archivo', label: 'Archivo', group: 'closed' },
        ],
    },
} as unknown as FieldEntity;

describe('v0.1.502 (A19) — aviso al cerrar con pendientes', () => {
    it('junta bloqueos, checklist y subtareas en frases', () => {
        expect(pendingLines([], 0, 0)).toEqual([]);
        expect(pendingLines(['«A»'], 0, 0)).toEqual(['Lo bloquea «A».']);
        expect(pendingLines([], 1, 0)).toEqual(['Queda 1 ítem del checklist sin marcar.']);
        expect(pendingLines([], 3, 2)).toEqual(['Quedan 3 ítems del checklist sin marcar.', 'Quedan 2 subtareas abiertas.']);
        expect(pendingLines(['«A»', '«B»'], 0, 1)).toEqual(['Lo bloquea «A» y «B».', 'Queda 1 subtarea abierta.']);
        expect(joinNames(['«A»', '«B»', '«C»'])).toBe('«A», «B» y «C»');
    });

    it('cerrar es pasar a un estado del grupo hecho o cerrado (no a uno elegido por su nombre)', () => {
        expect(closesRecord([status], { estado: 'listo' }, { estado: 'nuevo' })).toBe(true);
        expect(closesRecord([status], { estado: 'archivo' }, { estado: 'nuevo' })).toBe(true);
        // Ya estaba terminado: pasar de uno terminado a otro no vuelve a avisar.
        expect(closesRecord([status], { estado: 'archivo' }, { estado: 'listo' })).toBe(false);
        expect(closesRecord([status], { estado: 'nuevo' }, { estado: 'listo' })).toBe(false);
        // Otra edición que no toca el estado.
        expect(closesRecord([status], { nombre: 'x' }, { estado: 'nuevo' })).toBe(false);
    });
});
