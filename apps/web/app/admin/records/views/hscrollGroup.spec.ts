// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createHScrollGroup } from './hscrollGroup';

/**
 * jsdom no dispara `scroll` al asignar scrollLeft, así que el test simula
 * al navegador: asigna el valor y despacha el evento. Eso permite
 * reproducir EXACTAMENTE el eco tardío del táctil (v0.1.194): el evento
 * del elemento copiado llega cuando el original ya se movió más.
 */
function scroller(): HTMLDivElement {
    const el = document.createElement('div');
    el.scrollLeft = 0;
    return el;
}
const fire = (el: HTMLElement): void => {
    el.dispatchEvent(new Event('scroll'));
};
const userScroll = (el: HTMLElement, x: number): void => {
    el.scrollLeft = x;
    fire(el);
};

describe('createHScrollGroup', () => {
    it('copia el scroll genuino de un miembro a todos los demás', () => {
        const g = createHScrollGroup();
        const a = scroller();
        const b = scroller();
        const c = scroller();
        g.add(a);
        g.add(b);
        g.add(c);
        userScroll(a, 100);
        expect(b.scrollLeft).toBe(100);
        expect(c.scrollLeft).toBe(100);
        userScroll(c, 40);
        expect(a.scrollLeft).toBe(40);
        expect(b.scrollLeft).toBe(40);
    });

    it('el eco de una copia NO vuelve a escribir sobre el que se está arrastrando', () => {
        const g = createHScrollGroup();
        const a = scroller();
        const b = scroller();
        g.add(a);
        g.add(b);
        userScroll(a, 100); // b ← 100
        a.scrollLeft = 105; // el dedo siguió antes de que b avise
        fire(b); // eco tardío de b, con el valor viejo (100)
        expect(a.scrollLeft).toBe(105); // antes: volvía a 100 → "pelea" con el dedo
        fire(a); // el propio evento de a por el 105
        expect(b.scrollLeft).toBe(105);
    });

    it('un scroll genuino posterior en el miembro copiado sí se propaga', () => {
        const g = createHScrollGroup();
        const a = scroller();
        const b = scroller();
        g.add(a);
        g.add(b);
        userScroll(a, 100);
        fire(b); // eco ignorado
        userScroll(b, 130); // ahora la persona arrastra b
        expect(a.scrollLeft).toBe(130);
        fire(a); // eco de a
        expect(b.scrollLeft).toBe(130);
    });

    it('el que entra se alinea con el grupo y el que sale deja de recibir copias', () => {
        const g = createHScrollGroup();
        const a = scroller();
        const b = scroller();
        g.add(a);
        userScroll(a, 60);
        const offB = g.add(b);
        expect(b.scrollLeft).toBe(60);
        expect(g.members()).toEqual([a, b]);
        offB();
        userScroll(a, 90);
        expect(b.scrollLeft).toBe(60);
        expect(g.members()).toEqual([a]);
    });

    it('sumar un miembro sin scroll horizontal no toca scrollLeft (no fuerza layout, v0.1.224)', () => {
        const g = createHScrollGroup();
        const a = scroller();
        g.add(a);
        let reads = 0;
        let writes = 0;
        const b = document.createElement('div');
        Object.defineProperty(b, 'scrollLeft', {
            get: () => {
                reads++;
                return 0;
            },
            set: () => {
                writes++;
            },
        });
        g.add(b);
        // Leer o escribir scrollLeft recalcula el layout de la página: con
        // 14 grupos montándose eran 14 layouts forzados seguidos.
        expect(reads).toBe(0);
        expect(writes).toBe(0);
    });
});

describe('posición del grupo', () => {
    it('avisa la posición nueva una sola vez, también con ecos', () => {
        const g = createHScrollGroup();
        const [a, b] = [scroller(), scroller()];
        g.add(a);
        g.add(b);
        const seen: number[] = [];
        const off = g.subscribe((x) => seen.push(x));
        userScroll(a, 100);
        fire(b);
        userScroll(a, 100);
        expect(seen).toEqual([100]);
        expect(g.position()).toBe(100);
        off();
        userScroll(a, 120);
        expect(seen).toEqual([100]);
        expect(g.position()).toBe(120);
    });

    it('`sync`: un salto por código se copia y se avisa en el acto', () => {
        const g = createHScrollGroup();
        const [body, head] = [scroller(), scroller()];
        g.add(body);
        g.add(head);
        const seen: number[] = [];
        g.subscribe((x) => seen.push(x));
        body.scrollLeft = 700;
        g.sync(body);
        expect(head.scrollLeft).toBe(700);
        fire(body); // el evento llega después: es un eco
        expect(seen).toEqual([700]);
    });

    it('quien se suma con la tabla ya desplazada entra alineado', () => {
        const g = createHScrollGroup();
        const a = scroller();
        g.add(a);
        userScroll(a, 300);
        const late = scroller();
        g.add(late);
        expect(late.scrollLeft).toBe(300);
    });
});
