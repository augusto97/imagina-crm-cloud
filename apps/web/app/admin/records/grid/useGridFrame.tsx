import { useMemo } from 'react';
import type { ViewColorRule } from '@imagina-base/shared';

import { useEventCallback } from '@/hooks/useEventCallback';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import type { RowDensity, RowFontSize } from '../recordsState';
import { tableMinWidth } from '../views/FloatingAddColumn';
import type { HScrollGroup } from '../views/hscrollGroup';
import { activeColorRules } from './colorRules';
import { buildGridColumns, columnWidth, moveColumn, orderGridColumns, type GridColumn } from './columns';
import { computeFrozen, type FrozenLayout } from './frozen';
import type { GridHeadMenu } from './GridHead';
import { useColumnWindow, type ColumnWindow } from './useColumnWindow';
import { columnEdges } from './windowing';

/** Ancho de la columna de la casilla (va en el `<colgroup>`). */
const CHECK_WIDTH = 28;

export interface GridFrameArgs {
    listId: number;
    listSlug?: string;
    fields: FieldEntity[];
    columnVisibility: Readonly<Record<string, boolean>>;
    onColumnVisibilityChange?: (next: Record<string, boolean>) => void;
    columnSizing: Readonly<Record<string, number>>;
    onColumnSizingChange?: (next: Record<string, number>) => void;
    columnOrder: readonly string[];
    onColumnOrderChange?: (next: string[]) => void;
    frozenColumns: number | null;
    onFrozenColumnsChange?: (next: number | null) => void;
    colorRules?: ViewColorRule[];
    onColorColumn?: (field: FieldEntity) => void;
    onEditField?: (field: FieldEntity) => void;
    /** La columna «En el estado», si quien mira la prendió (sólo la trae el listado). */
    statusSince: boolean;
    /** Hay «+» de agregar columna: la tabla le reserva el hueco al final. */
    filler: boolean;
    wrapText: boolean;
    spreadsheet: boolean;
    density: RowDensity | null;
    fontSize: RowFontSize | null;
    printing: boolean;
    hscroll: HScrollGroup;
    /** Ancho visible (`null` mientras no se midió). */
    viewport: number | null;
}

/**
 * Lo que la cabecera, las filas y el pie tienen en común: qué columnas hay, en
 * qué orden y con qué ancho, cuáles quedan fijas y cuáles se dibujan ahora. En
 * la vista agrupada es UNO para todos los grupos: así quedan alineados.
 */
export interface GridFrame {
    listId: number;
    listSlug?: string;
    fields: FieldEntity[];
    fieldsById: ReadonlyMap<number, FieldEntity>;
    columns: GridColumn[];
    widths: number[];
    win: ColumnWindow;
    frozen: FrozenLayout;
    showFrozenEdge: boolean;
    rules: ViewColorRule[];
    menu: GridHeadMenu;
    onResize?: (columnId: string, width: number | null) => void;
    onReorder?: (dragged: string, target: string, after: boolean) => void;
    tableClassName: string;
    tableStyle: React.CSSProperties;
    colGroup: JSX.Element;
    filler: boolean;
    wrapText: boolean;
    spreadsheet: boolean;
    density: RowDensity;
    printing: boolean;
    hscroll: HScrollGroup;
}

export function useGridFrame(args: GridFrameArgs): GridFrame {
    const {
        listId, listSlug, fields, columnVisibility, onColumnVisibilityChange, columnSizing, onColumnSizingChange, columnOrder, onColumnOrderChange,
        frozenColumns, onFrozenColumnsChange, colorRules, onColorColumn, onEditField, statusSince, filler, wrapText, spreadsheet, fontSize, printing, hscroll, viewport,
    } = args;
    const density = args.density ?? (spreadsheet ? 'compact' : 'normal');

    const all = useMemo(() => orderGridColumns(buildGridColumns(fields, { statusSince }), columnOrder), [fields, statusSince, columnOrder]);
    const columns = useMemo(() => all.filter((c) => columnVisibility[c.id] !== false), [all, columnVisibility]);
    const widths = useMemo(() => columns.map((c) => columnWidth(c, columnSizing)), [columns, columnSizing]);
    const edges = useMemo(() => columnEdges(widths, CHECK_WIDTH), [widths]);
    const frozen = useMemo(
        () => computeFrozen(columns.map((c, i) => ({ id: c.id, width: widths[i]! })), frozenColumns ?? 1, viewport),
        [columns, widths, frozenColumns, viewport],
    );
    const win = useColumnWindow({ edges, viewport, fixed: frozen.count, group: hscroll, disabled: wrapText });

    const fieldsById = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);
    const rules = useMemo(() => activeColorRules(colorRules, fieldsById), [colorRules, fieldsById]);

    const resize = useEventCallback((id: string, width: number | null): void => {
        const { [id]: _was, ...rest } = columnSizing;
        onColumnSizingChange?.(width === null ? rest : { ...rest, [id]: width });
    });
    const reorder = useEventCallback((dragged: string, target: string, after: boolean): void => {
        const next = moveColumn(all.map((c) => c.id), dragged, target, after);
        if (next) onColumnOrderChange?.(next);
    });
    const hide = useEventCallback((f: FieldEntity) => onColumnVisibilityChange?.({ ...columnVisibility, [f.slug]: false }));
    // «Mover al inicio/final» cambió el orden de los campos: la vista lo sigue.
    const followFields = useEventCallback((ids: number[]) =>
        onColumnOrderChange?.(ids.flatMap((id) => fieldsById.get(id)?.slug ?? [])),
    );
    const freeze = useEventCallback((count: number) => onFrozenColumnsChange?.(count));
    const unfreeze = useEventCallback(() => onFrozenColumnsChange?.(null));
    const can = { hide: !!onColumnVisibilityChange, order: !!onColumnOrderChange, freeze: !!onFrozenColumnsChange, unfreeze: !!onFrozenColumnsChange && frozenColumns !== null };
    const menu = useMemo<GridHeadMenu>(
        () => ({
            listId,
            listSlug,
            fields,
            onEdit: onEditField,
            onHide: can.hide ? hide : undefined,
            onReorderColumns: can.order ? followFields : undefined,
            onFreeze: can.freeze ? freeze : undefined,
            onUnfreeze: can.unfreeze ? unfreeze : undefined,
            onColor: onColorColumn,
        }),
        [listId, listSlug, fields, onEditField, onColorColumn, can.hide, can.order, can.freeze, can.unfreeze, hide, followFields, freeze, unfreeze],
    );

    const tableClassName = cn(
        'imcrm-records-table imcrm-w-full imcrm-text-sm',
        // Manda sobre los chips de selección (globals.css).
        wrapText && 'imcrm-wrap-cells',
        spreadsheet && 'imcrm-records-grid',
        `imcrm-density-${density}`,
        `imcrm-fontsize-${fontSize ?? (spreadsheet ? 'sm' : 'md')}`,
    );
    // `width: 100%` + `minWidth`: la tabla llena el contenedor (sin vacío a la
    // derecha) y se desplaza en horizontal cuando las columnas no entran.
    const minWidth = tableMinWidth(edges[edges.length - 1]!, filler);
    const tableStyle = useMemo<React.CSSProperties>(() => ({ tableLayout: 'fixed', width: '100%', minWidth }), [minWidth]);
    // v0.1.142 — con `table-layout: fixed` el espacio que sobra se reparte entre
    // TODAS las columnas, también la de la casilla: el `<colgroup>` la deja
    // clavada y el sobrante se lo lleva la última, la vacía del «+».
    const colGroup = useMemo(
        () => (
            <colgroup>
                <col style={{ width: CHECK_WIDTH }} />
                {columns.map((c, i) => (
                    <col key={c.id} style={{ width: widths[i] }} />
                ))}
                {filler && <col />}
            </colgroup>
        ),
        [columns, widths, filler],
    );
    const canResize = !!onColumnSizingChange;
    const canReorder = can.order;
    const showFrozenEdge = frozenColumns !== null && frozen.count > 0;
    return useMemo(
        () => ({
            listId, listSlug, fields, fieldsById, columns, widths, win, frozen, showFrozenEdge, rules, menu,
            onResize: canResize ? resize : undefined,
            onReorder: canReorder ? reorder : undefined,
            tableClassName, tableStyle, colGroup, filler, wrapText, spreadsheet, density, printing, hscroll,
        }),
        [
            listId, listSlug, fields, fieldsById, columns, widths, win, frozen, showFrozenEdge, rules, menu, canResize, resize, canReorder, reorder,
            tableClassName, tableStyle, colGroup, filler, wrapText, spreadsheet, density, printing, hscroll,
        ],
    );
}
