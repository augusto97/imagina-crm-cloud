import { describe, expect, it } from 'vitest';
import { emailDesignSchema } from '@imagina-base/shared';

import { gapBelow, nearestGap, resolveDrop, type DropGeometry } from './emailDnd';

const design = emailDesignSchema.parse({
    blocks: [
        { id: 'a', type: 'heading', text: 'A' },
        { id: 'cols', type: 'columns', columns: [{ blocks: [{ id: 'x', type: 'text' }] }, { blocks: [] }] },
        { id: 'b', type: 'divider' },
    ],
});

// Hoja de 0 a 600 de ancho; "a" 0-50, columnas 50-250 (col 0: 0-300, col 1: 300-600), "b" 250-270.
const geo: DropGeometry = {
    sheet: { top: 0, bottom: 300, left: 0, right: 600 },
    top: [
        { id: 'a', box: { top: 0, bottom: 50, left: 0, right: 600 } },
        { id: 'cols', box: { top: 50, bottom: 250, left: 0, right: 600 } },
        { id: 'b', box: { top: 250, bottom: 270, left: 0, right: 600 } },
    ],
    columns: [
        { parentId: 'cols', columnIndex: 0, box: { top: 60, bottom: 240, left: 0, right: 300 }, blocks: [{ id: 'x', box: { top: 60, bottom: 120, left: 0, right: 300 } }] },
        { parentId: 'cols', columnIndex: 1, box: { top: 60, bottom: 240, left: 300, right: 600 }, blocks: [] },
    ],
};

describe('resolveDrop', () => {
    it('primer nivel: antes de la mitad va arriba, después va abajo', () => {
        expect(resolveDrop(design, { kind: 'new', type: 'button' }, 300, 10, geo)?.target).toEqual({ parentId: null, columnIndex: null, index: 0 });
        expect(resolveDrop(design, { kind: 'new', type: 'button' }, 300, 265, geo)?.target).toEqual({ parentId: null, columnIndex: null, index: 3 });
        expect(resolveDrop(design, { kind: 'new', type: 'button' }, 300, 290, geo)?.line.top).toBe(270);
    });

    it('un bloque simple sobre una columna entra en esa columna (también si está vacía)', () => {
        const r = resolveDrop(design, { kind: 'new', type: 'image' }, 450, 100, geo);
        expect(r?.target).toEqual({ parentId: 'cols', columnIndex: 1, index: 0 });
        expect(r?.line.left).toBe(300);
        const r2 = resolveDrop(design, { kind: 'new', type: 'text' }, 100, 200, geo);
        expect(r2?.target).toEqual({ parentId: 'cols', columnIndex: 0, index: 1 });
    });

    it('un bloque que no entra en columnas cae en el primer nivel', () => {
        expect(resolveDrop(design, { kind: 'new', type: 'fields' }, 450, 100, geo)?.target.parentId).toBeNull();
    });

    it('soltar un bloque en su mismo lugar no marca nada', () => {
        expect(resolveDrop(design, { kind: 'move', id: 'a' }, 300, 10, geo)).toBeNull();
        expect(resolveDrop(design, { kind: 'move', id: 'x' }, 100, 70, geo)).toBeNull();
        expect(resolveDrop(design, { kind: 'move', id: 'x' }, 450, 100, geo)?.target).toEqual({ parentId: 'cols', columnIndex: 1, index: 0 });
    });
});

describe('el «+» entre bloques', () => {
    it('aparece sólo cerca de un borde, con su lugar exacto', () => {
        expect(nearestGap(design, 300, 25, geo)).toBeNull();
        expect(nearestGap(design, 300, 4, geo)?.target).toEqual({ parentId: null, columnIndex: null, index: 0 });
        expect(nearestGap(design, 300, 262, geo)?.target).toEqual({ parentId: null, columnIndex: null, index: 3 });
        expect(nearestGap(design, 700, 4, geo)).toBeNull();
    });

    it('dentro de una columna inserta en la columna; pegado al borde de la fila, afuera', () => {
        expect(nearestGap(design, 100, 118, geo)?.target).toEqual({ parentId: 'cols', columnIndex: 0, index: 1 });
        expect(nearestGap(design, 100, 61, geo)?.target).toEqual({ parentId: 'cols', columnIndex: 0, index: 0 });
        expect(nearestGap(design, 100, 52, geo)?.target).toEqual({ parentId: null, columnIndex: null, index: 1 });
        // Una columna vacía no tiene bordes: se llena arrastrando o desde su panel.
        expect(nearestGap(design, 450, 150, geo)).toBeNull();
    });

    it('el del bloque elegido va justo debajo', () => {
        expect(gapBelow(design, 'a', geo)).toEqual({ target: { parentId: null, columnIndex: null, index: 1 }, line: { top: 50, left: 0, width: 600 } });
        expect(gapBelow(design, 'x', geo)?.target).toEqual({ parentId: 'cols', columnIndex: 0, index: 1 });
        expect(gapBelow(design, 'nada', geo)).toBeNull();
    });

    it('una sección arrastrada cae siempre en el primer nivel, aunque pase sobre una columna', () => {
        expect(resolveDrop(design, { kind: 'section', key: 'cta', count: 3 }, 450, 100, geo)?.target).toEqual({ parentId: null, columnIndex: null, index: 1 });
    });
});
