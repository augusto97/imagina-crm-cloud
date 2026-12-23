import { describe, expect, it, vi } from 'vitest';

import { GridEditStore } from './editStore';

describe('celdas en uso', () => {
    it('avisa al empezar y al soltar, y la lista es la misma mientras no cambie', () => {
        const store = new GridEditStore();
        const seen = vi.fn();
        const off = store.subscribeHolds(seen);
        const release = store.hold('7:3');
        expect(store.holds()).toEqual(['7:3']);
        expect(store.holds()).toBe(store.holds());
        release();
        expect(store.holds()).toEqual([]);
        expect(seen).toHaveBeenCalledTimes(2);
        off();
        store.hold('7:3');
        expect(seen).toHaveBeenCalledTimes(2);
    });

    it('la misma celda tomada dos veces sigue en uso hasta soltar las dos', () => {
        const store = new GridEditStore();
        const a = store.hold('7:3');
        const b = store.hold('7:3');
        a();
        a();
        expect(store.holds()).toEqual(['7:3']);
        b();
        expect(store.holds()).toEqual([]);
    });
});
