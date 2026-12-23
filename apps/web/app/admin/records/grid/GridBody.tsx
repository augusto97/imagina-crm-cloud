import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type MutableRefObject, type RefObject } from 'react';

import type { RecordEntity } from '@/types/record';

import type { RowDensity } from '../recordsState';
import { useMainVirtualRows } from '../views/useMainVirtualRows';
import type { GridPos } from '../views/gridKeyboard';
import type { RowColors } from './colorRules';
import type { GridEditStore } from './editStore';
import { GridRow, type GridActions, type GridLook } from './GridRow';
import { drawnAnyway, RowStateCache, rowStateOf, type GridView } from './rowState';
import { showClippedText } from './clippedText';
import type { ColumnWindow } from './useColumnWindow';

export interface GridBodyRow {
    record: RecordEntity;
    /** 0 = registro, 1 = subtarea. */
    depth: number;
}

interface GridBodyProps {
    scrollerRef: RefObject<HTMLElement>;
    rows: readonly GridBodyRow[];
    /** Los registros de `rows`, en el mismo orden. */
    records: readonly RecordEntity[];
    /** Cuántas filas hay antes en la lista (otra página). */
    numberOffset: number;
    look: GridLook;
    actions: GridActions;
    win: ColumnWindow;
    view: GridView;
    pins: readonly GridPos[];
    editStore: GridEditStore;
    selected: ReadonlySet<number>;
    expandedIds: readonly number[];
    colors: ReadonlyMap<number, RowColors>;
    density: RowDensity | null;
    /** Con más filas que esto se dibujan sólo las que se ven. */
    threshold: number;
    overscan: number;
    /** Aquí queda la función que lleva una fila a la vista. */
    scrollToRef: MutableRefObject<(index: number) => void>;
}

/**
 * El cuerpo de la tabla (plana o de un grupo). Dueño de la ventana de filas:
 * desplazar la página vuelve a dibujar esto y no la tabla entera.
 */
export const GridBody = memo(function GridBody({
    scrollerRef, rows, records, numberOffset, look, actions, win, view, pins, editStore, selected, expandedIds, colors, density, threshold, overscan, scrollToRef,
}: GridBodyProps): JSX.Element {
    const held = useSyncExternalStore(editStore.subscribeHolds, editStore.holds);
    const kept = useMemo(() => drawnAnyway(pins, held, records, look.columns), [pins, held, records, look.columns]);
    const pinnedRows = useMemo(() => [...kept.keys()], [kept]);
    const windowed = useMainVirtualRows(scrollerRef, rows.length, {
        density,
        threshold,
        overscan,
        measure: look.wrapText,
        pinned: pinnedRows,
        columnsKey: win.range ? `${win.range.start}-${win.range.end}` : null,
    });
    useEffect(() => {
        scrollToRef.current = windowed.scrollToIndex;
    });

    const cache = useRef(new RowStateCache()).current;
    const span = look.columns.length + (look.filler ? 2 : 1);
    const filler = (key: string, height: number): JSX.Element => (
        <tr key={key} aria-hidden style={{ height }}>
            <td colSpan={span} />
        </tr>
    );
    return (
        <tbody onMouseOver={showClippedText}>
            {windowed.items.flatMap(({ index, before }) => {
                const row = rows[index];
                if (!row) return [];
                const { record, depth } = row;
                const id = `${depth}:${record.id}`;
                const tr = (
                    <GridRow
                        key={id}
                        record={record}
                        depth={depth}
                        index={index}
                        number={numberOffset + index + 1}
                        selected={selected.has(record.id)}
                        expanded={expandedIds.includes(record.id)}
                        colors={colors.get(record.id)}
                        state={cache.keep(id, rowStateOf(view, records, look.columns, index))}
                        win={win}
                        pins={kept.get(index) ?? ''}
                        height={windowed.rowHeight}
                        look={look}
                        actions={actions}
                        rowRef={windowed.measureElement}
                    />
                );
                return before > 0 ? [filler(`before-${id}`, before), tr] : [tr];
            })}
            {windowed.after > 0 && filler('after', windowed.after)}
        </tbody>
    );
});
