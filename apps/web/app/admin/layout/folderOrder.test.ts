import { describe, expect, it } from 'vitest';

import { folderOrderChanges } from './folderOrder';

const folders = [
    { id: 10, position: 0 },
    { id: 11, position: 1 },
    { id: 12, position: 2 },
    { id: 13, position: 3 },
];

describe('folderOrderChanges (v0.1.477)', () => {
    it('subir una carpeta: sólo cambian las dos que se cruzan', () => {
        expect(folderOrderChanges(folders, 12, 11, 'before')).toEqual([
            { id: 12, position: 1 },
            { id: 11, position: 2 },
        ]);
    });

    it('llevar la primera al final', () => {
        expect(folderOrderChanges(folders, 10, 13, 'after')).toEqual([
            { id: 11, position: 0 },
            { id: 12, position: 1 },
            { id: 13, position: 2 },
            { id: 10, position: 3 },
        ]);
    });

    it('soltarla donde ya estaba no cambia nada', () => {
        expect(folderOrderChanges(folders, 11, 11, 'before')).toEqual([]);
        expect(folderOrderChanges(folders, 11, 12, 'before')).toEqual([]);
        expect(folderOrderChanges(folders, 11, 10, 'after')).toEqual([]);
    });

    it('posiciones viejas repetidas quedan 0, 1, 2… al mover', () => {
        const old = [
            { id: 1, position: 0 },
            { id: 2, position: 0 },
            { id: 3, position: 0 },
        ];
        // La 3 ya tenía el 0: sólo se mandan las otras dos.
        expect(folderOrderChanges(old, 3, 1, 'before')).toEqual([
            { id: 1, position: 1 },
            { id: 2, position: 2 },
        ]);
    });

    it('una carpeta que no existe no cambia nada', () => {
        expect(folderOrderChanges(folders, 99, 10, 'before')).toEqual([]);
        expect(folderOrderChanges(folders, 10, 99, 'before')).toEqual([]);
    });
});
