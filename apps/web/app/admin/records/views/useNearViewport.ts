import { useEffect, useState } from 'react';

import { MAIN_SCROLLER_ID } from './stickyTop';

/** Cuánto antes de verse se empieza a dibujar un grupo (px). */
const NEAR_MARGIN = 1200;

/**
 * ¿`el` está en pantalla o por entrar? Con decenas de grupos abiertos, los que
 * quedan lejos no se dibujan (ocupan su alto y nada más). `onLeave` recibe el
 * alto que tenía al alejarse. Fuera del `<main>` (un modal) siempre cerca.
 */
export function useNearViewport(el: HTMLElement | null, initial: boolean, onLeave: (height: number) => void): boolean {
    const [near, setNear] = useState(initial);
    useEffect(() => {
        if (!el) return;
        const root = el.closest(`#${MAIN_SCROLLER_ID}`);
        if (!root) {
            setNear(true);
            return;
        }
        const io = new IntersectionObserver(
            (entries) => {
                const last = entries[entries.length - 1];
                if (!last) return;
                if (!last.isIntersecting) onLeave(last.boundingClientRect.height);
                setNear(last.isIntersecting);
            },
            { root, rootMargin: `${NEAR_MARGIN}px 0px` },
        );
        io.observe(el);
        return () => io.disconnect();
    }, [el, onLeave]);
    return near;
}
