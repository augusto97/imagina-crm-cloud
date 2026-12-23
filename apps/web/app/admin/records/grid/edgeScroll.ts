import { MAIN_SCROLLER_ID } from '../views/stickyTop';

/** A esta distancia del borde (px) empieza a desplazarse. */
const ZONE = 32;
/** Lo más que avanza por cuadro (px). */
const MAX_STEP = 24;

/**
 * Cuánto desplazar en un cuadro con el puntero en `pos`: 0 lejos de los bordes;
 * negativo hacia `start`, positivo hacia `end`, más rápido cuanto más afuera.
 */
export function edgeStep(pos: number, start: number, end: number): number {
    // Un área muy chica no puede ser toda borde.
    const zone = Math.min(ZONE, (end - start) / 4);
    if (zone <= 0) return 0;
    const speed = (into: number): number => Math.ceil(Math.min(1, into / (zone * 2)) * MAX_STEP);
    if (pos < start + zone) return -speed(start + zone - pos);
    if (pos > end - zone) return speed(pos - (end - zone));
    return 0;
}

export interface EdgeScroller {
    /** El puntero se movió: desplaza si está cerca de un borde (y sigue solo). */
    move(x: number, y: number): void;
    stop(): void;
}

/**
 * Al arrastrar una selección (o el asa de relleno) hasta el borde, la tabla se
 * desplaza sola: elegir un rango más grande que la pantalla no pide soltar y
 * volver con Mayús. `onPoint` recibe el puntero llevado adentro del área
 * visible, así la celda del borde cuenta aunque el mouse esté afuera.
 */
export function createEdgeScroller(opts: {
    body: () => HTMLElement | null;
    /** El borde de lo que tapa la tabla arriba y a la izquierda (px de pantalla). */
    top: () => number | null;
    left: () => number | null;
    /** El cuerpo se desplazó en horizontal. */
    onHScroll: (body: HTMLElement) => void;
    onPoint: (x: number, y: number) => void;
}): EdgeScroller {
    let at: { x: number; y: number } | null = null;
    let frame = 0;

    const tick = (): void => {
        frame = 0;
        const body = opts.body();
        const main = document.getElementById(MAIN_SCROLLER_ID);
        if (!at || !body) return;
        const b = body.getBoundingClientRect();
        const m = main?.getBoundingClientRect();
        const top = Math.max(b.top, opts.top() ?? m?.top ?? 0);
        const bottom = Math.min(b.bottom, m?.bottom ?? window.innerHeight);
        const left = Math.max(b.left, opts.left() ?? b.left);
        const dx = edgeStep(at.x, left, b.right);
        const dy = main ? edgeStep(at.y, opts.top() ?? m!.top, m!.bottom) : 0;
        const before = { x: body.scrollLeft, y: main?.scrollTop ?? 0 };
        if (dx !== 0) body.scrollLeft += dx;
        if (dy !== 0 && main) main.scrollTop += dy;
        const movedX = body.scrollLeft !== before.x;
        const moved = movedX || (main?.scrollTop ?? 0) !== before.y;
        if (movedX) opts.onHScroll(body);
        const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));
        opts.onPoint(clamp(at.x, b.left + 2, b.right - 3), clamp(at.y, top + 2, bottom - 18));
        if (moved) frame = requestAnimationFrame(tick);
    };

    return {
        move(x, y) {
            at = { x, y };
            if (frame === 0) frame = requestAnimationFrame(tick);
        },
        stop() {
            at = null;
            if (frame !== 0) cancelAnimationFrame(frame);
            frame = 0;
        },
    };
}
