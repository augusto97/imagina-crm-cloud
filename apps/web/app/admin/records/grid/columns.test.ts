import { describe, expect, it } from 'vitest';

import type { FieldEntity } from '@/types/field';

import { buildGridColumns, clampColumnWidth, columnWidth, moveColumn, orderGridColumns } from './columns';

const field = (id: number, slug: string, type: string, extra: Partial<FieldEntity> = {}): FieldEntity =>
    ({ id, slug, label: slug.toUpperCase(), type, position: id, is_primary: false, config: {}, ...extra }) as FieldEntity;

const FIELDS = [
    field(3, 'valor', 'currency'),
    field(1, 'nombre', 'text', { is_primary: true }),
    field(2, 'estado', 'select', { config: { options: [{ value: 'a', label: 'A' }] } } as Partial<FieldEntity>),
    field(4, 'cliente', 'relation'),
];
const ids = (cols: ReadonlyArray<{ id: string }>): string[] => cols.map((c) => c.id);

describe('columnas de la tabla', () => {
    it('los campos por posición y al final el ID y la fecha', () => {
        const cols = buildGridColumns(FIELDS);
        expect(ids(cols)).toEqual(['nombre', 'estado', 'valor', 'cliente', 'id', 'updated_at']);
        expect(cols.filter((c) => c.sortable).map((c) => c.id)).toEqual(['nombre', 'estado', 'valor']);
        expect(cols[0]!.isPrimary).toBe(true);
    });

    it('una fórmula se ordena sólo si el servidor la compila', () => {
        const f = (sql: boolean): FieldEntity => field(9, 'f', 'formula', { formula: { sql } } as Partial<FieldEntity>);
        expect(buildGridColumns([f(true)])[0]!.sortable).toBe(true);
        expect(buildGridColumns([f(false)])[0]!.sortable).toBe(false);
    });

    it('«En el estado» va al lado del estado, también con un orden propio que no la nombra', () => {
        const cols = buildGridColumns(FIELDS, { statusSince: true });
        expect(ids(cols).slice(0, 3)).toEqual(['nombre', 'estado', 'status_since']);
        const own = orderGridColumns(cols, ['valor', 'estado', 'nombre']);
        expect(ids(own)).toEqual(['valor', 'estado', 'status_since', 'nombre', 'cliente', 'id', 'updated_at']);
    });

    it('un orden guardado con columnas borradas, repetidas o que faltan', () => {
        const cols = buildGridColumns(FIELDS);
        expect(ids(orderGridColumns(cols, ['valor', 'ya_no_existe', 'valor', 'nombre']))).toEqual(['valor', 'nombre', 'estado', 'cliente', 'id', 'updated_at']);
        expect(ids(orderGridColumns(cols, []))).toEqual(ids(cols));
    });

    it('mover una columna antes o después de otra', () => {
        const order = ['a', 'b', 'c', 'd'];
        expect(moveColumn(order, 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
        expect(moveColumn(order, 'a', 'c', true)).toEqual(['b', 'c', 'a', 'd']);
        expect(moveColumn(order, 'a', 'd', true)).toEqual(['b', 'c', 'd', 'a']);
        // Soltarla donde ya estaba no guarda nada.
        expect(moveColumn(order, 'a', 'b')).toBeNull();
        expect(moveColumn(order, 'b', 'a', true)).toBeNull();
        expect(moveColumn(order, 'b', 'b')).toBeNull();
        expect(moveColumn(order, 'x', 'b')).toBeNull();
        expect(moveColumn(order, 'b', 'x')).toBeNull();
    });

    it('anchos: el guardado, el del tipo y los límites', () => {
        const [nombre, , valor] = buildGridColumns(FIELDS);
        expect(columnWidth(nombre!, {})).toBe(180);
        expect(columnWidth(valor!, {})).toBe(120);
        expect(columnWidth(valor!, { valor: 333.4 })).toBe(333);
        expect(clampColumnWidth('valor', 5)).toBe(80);
        expect(clampColumnWidth('valor', 5000)).toBe(800);
        expect(clampColumnWidth('id', 500)).toBe(120);
    });
});
