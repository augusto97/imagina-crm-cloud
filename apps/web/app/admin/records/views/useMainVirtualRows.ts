import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';

import { rowSpacers } from '../grid/windowing';
import type { RowDensity } from '../recordsState';
import { MAIN_SCROLLER_ID } from './stickyTop';

/** Alto estimado de una fila por densidad (se corrige con la primera fila real). */
export function estimatedRowHeight(density: RowDensity | null | undefined): number {
    return density === 'compact' ? 25 : density === 'comfortable' ? 49 : 37;
}

/**
 * Filas que se dibujan mientras todavía no se sabe dónde está la tabla
 * (el primer render, antes de que el ref apunte al DOM). Alcanza para cubrir
 * una pantalla; el layout effect la corrige antes de pintar.
 */
const FIRST_PAINT_ROWS = 30;

export interface MainVirtualRows {
    /** Filas a dibujar, en orden; `before` = alto (px) del relleno que va antes. */
    items: Array<{ index: number; before: number }>;
    /** Alto (px) del relleno después de la última. */
    after: number;
    /** Alto que lleva cada `<tr>`; `undefined` = el de su contenido. */
    rowHeight: number | undefined;
    /** Ref para cada `<tr>` (sólo con filas de alto variable). */
    measureElement: ((el: Element | null) => void) | undefined;
    /** v0.1.286 — lleva una fila a la vista (navegación con teclado). */
    scrollToIndex: (index: number) => void;
}

const noop = (): void => undefined;
const NO_ROWS: readonly number[] = [];
const allRows = (count: number): MainVirtualRows['items'] => Array.from({ length: count }, (_, index) => ({ index, before: 0 }));

/**
 * Ventana de filas contra el scroll del `<main>` (el único scroll vertical de
 * la app desde v0.1.70), para tablas que viven DENTRO del flujo de la página:
 * la tabla plana y cada grupo de la agrupada.
 *
 * v0.1.259 — dos costos que hacían lento cambiar de vista:
 * (a) el primer render dibujaba TODAS las filas (la ventana se activaba recién
 *     en el layout effect, cuando ya se sabía cuál era el `<main>`): 200 filas
 *     con sus celdas editables montadas y desmontadas por nada. Ahora el primer
 *     render ya es una ventana (`FIRST_PAINT_ROWS`).
 * (b) cada `<tr>` se medía con `getBoundingClientRect` al montarse
 *     (`measureElement`), y como el virtualizer ajusta el scroll entre medición
 *     y medición, eso forzaba un layout por fila. Con alto fijo (sin "Ajustar
 *     texto") las filas miden todas lo mismo: se mide UNA y listo.
 */
export function useMainVirtualRows(
    bodyRef: RefObject<HTMLElement>,
    count: number,
    opts: {
        density?: RowDensity | null;
        threshold?: number;
        overscan?: number;
        /** Filas de alto variable ("Ajustar texto"): medir cada una. */
        measure?: boolean;
        /** Filas que se dibujan aunque no se vean (la celda elegida, la que se edita). */
        pinned?: readonly number[];
        /**
         * Cambia cuando la fila pasa a mostrar OTRAS columnas (tabla ancha, ver
         * `useColumnWindow`); `null` = las muestra todas. Una columna con
         * contenido más alto agrandaría las filas al entrar y la página daría
         * saltos: el alto queda fijo en el mayor que se haya visto.
         */
        columnsKey?: string | null;
    } = {},
): MainVirtualRows {
    const threshold = opts.threshold ?? 30;
    const wanted = count > threshold;
    const measureEach = opts.measure === true;
    // `undefined` = todavía no se buscó; `null` = no vive dentro del <main>
    // (p. ej. una tabla dentro de un modal): se dibujan todas.
    const [scrollEl, setScrollEl] = useState<HTMLElement | null | undefined>(undefined);
    const [scrollMargin, setScrollMargin] = useState(0);
    const estimate = estimatedRowHeight(opts.density);
    const [rowHeight, setRowHeight] = useState(estimate);
    useLayoutEffect(() => setRowHeight(estimate), [estimate]);

    useLayoutEffect(() => {
        const body = bodyRef.current;
        if (!body || !wanted) return;
        const main = body.closest<HTMLElement>(`#${MAIN_SCROLLER_ID}`);
        setScrollEl(main ?? null);
        if (!main) return;
        const measure = (): void => {
            const m = body.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
            setScrollMargin((prev) => (Math.abs(prev - m) > 1 ? m : prev));
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(main.firstElementChild ?? main);
        return () => ro.disconnect();
    }, [bodyRef, wanted]);

    const pinnedKey = (opts.pinned ?? NO_ROWS).filter((i) => i >= 0 && i < count).join(',');
    const rangeExtractor = useCallback(
        (range: Range): number[] => {
            const visible = defaultRangeExtractor(range);
            if (pinnedKey === '') return visible;
            return [...new Set([...visible, ...pinnedKey.split(',').map(Number)])].sort((a, b) => a - b);
        },
        [pinnedKey],
    );
    const virtualizer = useVirtualizer({
        count,
        rangeExtractor,
        getScrollElement: () => scrollEl ?? null,
        // Al engancharse, el virtualizador ESCRIBE esta posición en el <main>: con
        // el 0 de siempre, abrir un grupo con la página desplazada saltaba arriba.
        initialOffset: () => scrollEl?.scrollTop ?? 0,
        estimateSize: () => rowHeight,
        scrollMargin,
        overscan: opts.overscan ?? 10,
        enabled: wanted && !!scrollEl,
    });

    // Alto fijo: se mide la primera fila dibujada una sola vez (por densidad).
    useLayoutEffect(() => {
        if (measureEach || !wanted || !scrollEl) return;
        const tr = bodyRef.current?.querySelector('tr[data-index]');
        if (!tr) return;
        const h = tr.getBoundingClientRect().height;
        if (h > 0 && Math.abs(h - rowHeight) > 0.5) setRowHeight(h);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [measureEach, wanted, scrollEl, estimate]);
    const columnsKey = opts.columnsKey ?? null;
    useEffect(() => {
        if (measureEach || columnsKey === null) return;
        // Al parar: medir en cada tramo obligaba a calcular la página en el acto.
        const t = window.setTimeout(() => {
            let max = 0;
            for (const tr of bodyRef.current?.querySelectorAll('tr[data-index]') ?? []) max = Math.max(max, tr.getBoundingClientRect().height);
            setRowHeight((h) => (max > h + 0.5 ? max : h));
        }, 120);
        return () => window.clearTimeout(t);
    }, [bodyRef, columnsKey, measureEach]);
    useLayoutEffect(() => {
        virtualizer.measure();
    }, [rowHeight, measureEach, virtualizer]);

    const fixed = { rowHeight: measureEach || columnsKey === null ? undefined : rowHeight, measureElement: undefined };
    if (!wanted || scrollEl === null) return { ...fixed, items: allRows(count), after: 0, scrollToIndex: noop };
    if (scrollEl === undefined) {
        // Primer render: una ventana fija desde arriba, sin medir nada.
        const n = Math.min(count, FIRST_PAINT_ROWS);
        return { ...fixed, items: allRows(n), after: (count - n) * rowHeight, scrollToIndex: noop };
    }
    const items = virtualizer.getVirtualItems();
    const { before, after } = rowSpacers(items, virtualizer.getTotalSize(), scrollMargin);
    return {
        ...fixed,
        items: items.map((v, i) => ({ index: v.index, before: before[i]! })),
        after,
        measureElement: measureEach ? virtualizer.measureElement : undefined,
        scrollToIndex: (index) => virtualizer.scrollToIndex(index, { align: 'auto' }),
    };
}
