import { describe, expect, it } from 'vitest';

import { COALESCE_MS, HISTORY_MAX, pushHistory, redo, replacePresent, startHistory, undo } from './history';

describe('deshacer y rehacer', () => {
    it('va y vuelve', () => {
        let h = startHistory('a');
        h = pushHistory(h, 'b', null, 0);
        h = pushHistory(h, 'c', null, 0);
        h = undo(h);
        expect(h.present).toBe('b');
        h = undo(undo(h));
        expect(h.present).toBe('a');
        h = redo(redo(redo(h)));
        expect(h.present).toBe('c');
    });
    it('escribir seguido en el mismo lugar es un solo cambio', () => {
        let h = startHistory('');
        h = pushHistory(h, 'h', 'name', 1000);
        h = pushHistory(h, 'ho', 'name', 1200);
        h = pushHistory(h, 'hol', 'name', 1400);
        expect(undo(h).present).toBe('');
        h = pushHistory(h, 'hola', 'name', 1400 + COALESCE_MS + 1);
        expect(undo(h).present).toBe('hol');
        h = pushHistory(h, 'otro', 'desc', 1400 + COALESCE_MS + 2);
        expect(undo(h).present).toBe('hola');
    });
    it('un cambio nuevo borra lo que se podía rehacer; el del servidor no se puede deshacer', () => {
        let h = pushHistory(startHistory(1), 2, null, 0);
        h = pushHistory(undo(h), 3, null, 0);
        expect(h.future).toEqual([]);
        h = replacePresent(h, 4);
        expect([h.present, undo(h).present]).toEqual([4, 1]);
        expect(pushHistory(h, 4, null, 0)).toBe(h);
    });
    it('guarda un número razonable de pasos', () => {
        let h = startHistory(0);
        for (let i = 1; i < HISTORY_MAX + 40; i++) h = pushHistory(h, i, null, i);
        expect(h.past).toHaveLength(HISTORY_MAX);
    });
});
