import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { canSearchClientSide, clientSideSearch, peopleIn, searchNames } from '@/lib/clientSearch';
import { setTenantFormat } from '@/lib/tenantFormat';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

const fields = [
    { id: 1, slug: 'nombre', type: 'text' },
    { id: 2, slug: 'tel', type: 'phone' },
    { id: 3, slug: 'monto', type: 'number' },
] as unknown as FieldEntity[];

const rec = (id: number, f: Record<string, unknown>, hasDescription = false): RecordEntity =>
    ({ id, fields: f, relations: {}, has_description: hasDescription }) as unknown as RecordEntity;

describe('clientSideSearch — búsqueda in-memory de listas chicas', () => {
    it('busca en texto y teléfono (v0.1.188: phone como en el servidor), y en los números por su valor', () => {
        const rows = [rec(1, { nombre: 'José Pérez', tel: '+573001112233', monto: 500 }), rec(2, { nombre: 'Ana', monto: 3001 })];
        expect(clientSideSearch(rows, 'jose', fields).map((r) => r.id)).toEqual([1]);
        // El teléfono lo contiene; el monto ES 3001 (300 no lo encuentra).
        expect(clientSideSearch(rows, '3001', fields).map((r) => r.id)).toEqual([1, 2]);
        expect(clientSideSearch(rows, '300', fields).map((r) => r.id)).toEqual([1]);
        expect(clientSideSearch(rows, '', fields)).toBe(rows);
    });

    it('v0.1.286 — misma regla que el servidor: sin acentos y TODAS las palabras', () => {
        const rows = [
            rec(1, { nombre: 'Álvaro Pérez' }),
            rec(2, { nombre: 'alvaro gómez' }),
            rec(3, { nombre: 'Pedro', tel: '300 111 2233' }),
        ];
        expect(clientSideSearch(rows, 'ALVARO', fields).map((r) => r.id)).toEqual([1, 2]);
        expect(clientSideSearch(rows, 'perez alvaro', fields).map((r) => r.id)).toEqual([1]);
        expect(clientSideSearch(rows, 'alvaro medellin', fields).map((r) => r.id)).toEqual([]);
        // Teléfono cargado con espacios: también por dígitos.
        expect(clientSideSearch(rows, '3001112233', fields).map((r) => r.id)).toEqual([3]);
    });
});

describe('clientSideSearch — lo que se ve, no lo guardado', () => {
    const cols = [
        { id: 1, slug: 'cliente', type: 'text', config: {} },
        { id: 2, slug: 'estado', type: 'select', config: { options: [{ value: 'st_1', label: 'Pagada' }, { value: 'st_2', label: 'Por cobrar' }] } },
        { id: 3, slug: 'monto', type: 'currency', config: { precision: 0 } },
        { id: 4, slug: 'vence', type: 'date', config: {} },
        { id: 5, slug: 'resp', type: 'user', config: {} },
        { id: 6, slug: 'visita', type: 'datetime', config: {} },
    ] as unknown as FieldEntity[];
    const rows = [
        rec(1, { cliente: 'Acme', estado: 'st_1', monto: 1_500_000, vence: '2026-03-15', resp: 7, visita: '2026-03-16T03:30:00.000Z' }),
        rec(2, { cliente: 'Beta', estado: 'st_2', monto: 1500, vence: '2026-04-02', resp: 8, visita: null }),
    ];
    const names = { users: [{ id: 7, name: 'Lucía Gómez' }, { id: 8, name: 'Ana Ruiz' }] };
    const find = (q: string): number[] => clientSideSearch(rows, q, cols, names).map((r) => r.id);

    beforeEach(() => setTenantFormat({ number_format: 'dot_comma', date_format: 'dmy', time_format: 'h24', timezone: 'America/Bogota' }));
    afterEach(() => setTenantFormat({ number_format: 'comma_dot', date_format: 'ymd', time_format: 'h24', timezone: null }));

    it('opciones por su etiqueta, personas por su nombre, montos y fechas con el formato de la empresa', () => {
        expect(find('pagada')).toEqual([1]);
        expect(find('st_1')).toEqual([]);
        expect(find('lucia')).toEqual([1]);
        expect(find('1.500.000')).toEqual([1]);
        expect(find('1.500')).toEqual([2]);
        expect(find('15/03/2026')).toEqual([1]);
        expect(find('abril 2026')).toEqual([2]);
        // 16 de marzo en UTC, 15 en Bogotá.
        expect(find('15/03/2026 22:30')).toEqual([1]);
        expect(find('#2')).toEqual([2]);
        expect(find('lucía pagada 1.500.000')).toEqual([1]);
        expect(find('ana pagada')).toEqual([]);
    });

    it('sabe qué personas hay y cuándo hacen falta sus nombres', () => {
        expect(peopleIn(rows, cols)).toEqual([7, 8]);
        expect(searchNames('lucia', cols)).toEqual({ users: true, teams: false });
        expect(searchNames('1.500', cols)).toEqual({ users: false, teams: false });
    });
});

describe('canSearchClientSide — v0.1.188', () => {
    it('sin descripciones la tanda se busca en el navegador', () => {
        expect(canSearchClientSide([rec(1, {}), rec(2, {})], fields)).toBe(true);
        expect(canSearchClientSide([], fields)).toBe(true);
    });

    it('con UNA fila con descripción hay que ir al servidor (el documento no viaja en el listado)', () => {
        // Regresión: "el buscador no busca en la descripción" — in-memory
        // sólo ve los campos, así que lo escrito en el cuerpo quedaba afuera.
        expect(canSearchClientSide([rec(1, {}), rec(2, {}, true)], fields)).toBe(false);
    });

    it('con registros vinculados también: sus títulos y sus campos no están en la tanda', () => {
        const cols = [...fields, { id: 4, slug: 'cliente', type: 'relation' }, { id: 5, slug: 'correo', type: 'lookup' }] as unknown as FieldEntity[];
        const linked = (ids: number[], correo: unknown): RecordEntity => ({ ...rec(2, { correo }), relations: { cliente: ids } });
        expect(canSearchClientSide([rec(1, {}), linked([], [])], cols)).toBe(true);
        expect(canSearchClientSide([rec(1, {}), linked([7], [])], cols)).toBe(false);
        // Un campo traído por una relación que vive en la otra lista.
        expect(canSearchClientSide([rec(1, {}), linked([], ['a@b.test'])], cols)).toBe(false);
    });
});
