import { startTransition, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { HScrollGroup } from '../views/hscrollGroup';
import {
    columnSlots,
    covers,
    nextColumnRange,
    wantsColumnWindow,
    type ColumnRange,
    type ColumnSlot,
} from './windowing';

/** Las columnas que se dibujan ahora (iguales para la cabecera, las filas y el pie). */
export interface ColumnWindow {
    /** Cuántas columnas tiene la tabla (dibujadas o no). */
    count: number;
    /** `null` = se dibujan todas. */
    range: ColumnRange | null;
    /** Cuántas de las primeras quedan fijas: siempre se dibujan. */
    fixed: number;
    slots: ColumnSlot[];
}

const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

export function makeColumnWindow(count: number, range: ColumnRange | null, fixed: number): ColumnWindow {
    return { count, range, fixed, slots: columnSlots(count, range, upTo(fixed)) };
}

/** Los huecos de una fila que además tiene que mostrar las columnas `pins`. */
export function slotsWith(win: ColumnWindow, pins: readonly number[]): ColumnSlot[] {
    const { range } = win;
    if (range === null || pins.every((i) => i < win.fixed || (i >= range.start && i < range.end))) return win.slots;
    return columnSlots(win.count, range, [...upTo(win.fixed), ...pins]);
}

/**
 * La ventana de columnas de una tabla ancha, atada al desplazamiento horizontal
 * del grupo (cabecera, cuerpo y barra). Se corre de a tramos, con columnas de
 * sobra a cada lado y sin trabar el desplazamiento (`startTransition`); si un
 * salto (la barra, Fin) dejara un hueco a la vista, se dibuja en el acto.
 *
 * `disabled`: «Ajustar texto» (el alto de cada fila depende de TODAS sus
 * celdas) y mientras se imprime.
 */
export function useColumnWindow(opts: {
    edges: number[];
    /** Ancho visible; `null` mientras no se midió. */
    viewport: number | null;
    fixed: number;
    group: HScrollGroup;
    disabled: boolean;
}): ColumnWindow {
    const { edges, fixed, group } = opts;
    const viewport = opts.viewport ?? (typeof window === 'undefined' ? 1280 : window.innerWidth);
    const on = !opts.disabled && wantsColumnWindow(edges, viewport);
    const [stored, setRange] = useState<ColumnRange | null>(null);
    // Se corrige al dibujar si cambiaron los anchos, las columnas o la pantalla.
    const range = on ? nextColumnRange(stored, edges, group.position(), viewport) : null;

    // `drawn` es lo que está en pantalla; `wanted`, lo último que se pidió dibujar.
    const live = useRef({ drawn: range, wanted: range, edges, viewport, on, x: 0 });
    useLayoutEffect(() => {
        live.current = { drawn: range, wanted: range, edges, viewport, on, x: live.current.x };
    });
    const update = useCallback((x: number): void => {
        const now = live.current;
        const dir = x > now.x ? 1 : x < now.x ? -1 : 0;
        now.x = x;
        if (!now.on) return;
        const next = nextColumnRange(now.wanted, now.edges, x, now.viewport, dir);
        const hole = now.drawn === null || !covers(now.drawn, now.edges, x, x + now.viewport);
        if (next === now.wanted && !hole) return;
        now.wanted = next;
        if (hole) flushSync(() => setRange(next));
        else startTransition(() => setRange(next));
    }, []);
    useLayoutEffect(() => group.subscribe(update), [group, update]);

    const count = edges.length - 1;
    const start = range?.start ?? -1;
    const end = range?.end ?? -1;
    return useMemo(() => makeColumnWindow(count, start < 0 ? null : { start, end }, fixed), [count, start, end, fixed]);
}
