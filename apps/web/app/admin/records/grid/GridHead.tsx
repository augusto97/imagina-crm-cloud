import { memo, useMemo, useRef, useState } from 'react';
import { GripVertical, KeyRound } from 'lucide-react';

import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { FieldHeaderMenu } from '../FieldHeaderMenu';
import type { ActiveSort } from '../recordsState';
import { StoreColumnBadge } from '../StoreColumnBadge';
import { SortIndicator } from '../views/SortIndicator';
import { clampColumnWidth, type GridColumn } from './columns';
import { FROZEN_EDGE_SHADOW, type FrozenLayout } from './frozen';
import { ariaColIndex } from './gridAnnounce';
import { stickyStyle } from './GridRow';
import { slotsWith, type ColumnWindow } from './useColumnWindow';

/** El menú «⌄» de cada columna (lo que falta no se ofrece). */
export interface GridHeadMenu {
    listId: number;
    listSlug?: string;
    fields?: FieldEntity[];
    onEdit?: (field: FieldEntity) => void;
    onHide?: (field: FieldEntity) => void;
    onCalculate?: (field: FieldEntity) => void;
    onReorderColumns?: (fieldIdsInOrder: number[]) => void;
    /** Fija las primeras columnas hasta esta (cuántas son). */
    onFreeze?: (count: number) => void;
    onUnfreeze?: () => void;
    onColor?: (field: FieldEntity) => void;
}

interface GridHeadProps {
    label: string;
    className: string;
    style: React.CSSProperties;
    colGroup: JSX.Element;
    columns: readonly GridColumn[];
    widths: readonly number[];
    win: ColumnWindow;
    frozen: FrozenLayout;
    showFrozenEdge: boolean;
    /** Casilla «seleccionar todo». */
    allSelected: boolean;
    someSelected: boolean;
    selectLabel: string;
    onToggleAll: () => void;
    sort: readonly ActiveSort[];
    onSortChange?: (fieldId: number, multi: boolean) => void;
    onSortSet?: (fieldId: number, dir: 'asc' | 'desc') => void;
    /** Ancho nuevo de una columna; `null` = volver al de siempre. */
    onResize?: (columnId: string, width: number | null) => void;
    onReorder?: (dragged: string, target: string, after: boolean) => void;
    menu: GridHeadMenu;
    filler: boolean;
}

/**
 * La cabecera de columnas (de la tabla plana y de cada grupo): ordenar, el menú
 * de la columna, cambiar el ancho arrastrando el borde y reordenar arrastrando
 * el título. Memoizada: elegir filas o moverse por las celdas no la redibuja.
 */
export const GridHead = memo(function GridHead({
    label, className, style, colGroup, columns, widths, win, frozen, showFrozenEdge,
    allSelected, someSelected, selectLabel, onToggleAll, sort, onSortChange, onSortSet, onResize, onReorder, menu, filler,
}: GridHeadProps): JSX.Element {
    const [dragging, setDragging] = useState<string | null>(null);
    const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
    const [resizing, setResizing] = useState<string | null>(null);
    const [focused, setFocused] = useState<string | null>(null);
    // Mientras se arrastra el borde, el <th> (que es `draggable`) no empieza a moverse.
    const resizingRef = useRef(false);

    // La columna que se arrastra o que tiene el foco (o su menú abierto) sigue
    // dibujada aunque se desplace la tabla.
    const slots = useMemo(() => {
        const keep = [dragging, resizing, focused].map((id) => columns.findIndex((c) => c.id === id));
        return slotsWith(win, keep.filter((i) => i >= 0));
    }, [win, columns, dragging, resizing, focused]);

    const startResize = (e: React.PointerEvent<HTMLElement>, col: number): void => {
        if (!onResize || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const id = columns[col]!.id;
        const from = { x: e.clientX, width: widths[col]! };
        let width = from.width;
        let frame = 0;
        resizingRef.current = true;
        setResizing(id);
        const apply = (): void => {
            frame = 0;
            onResize(id, width);
        };
        const move = (ev: PointerEvent): void => {
            const next = clampColumnWidth(id, from.width + ev.clientX - from.x);
            if (next === width) return;
            width = next;
            if (frame === 0) frame = requestAnimationFrame(apply);
        };
        const end = (): void => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end, true);
            window.removeEventListener('pointercancel', end, true);
            if (frame !== 0) {
                cancelAnimationFrame(frame);
                apply();
            }
            resizingRef.current = false;
            setResizing(null);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', end, true);
        window.addEventListener('pointercancel', end, true);
    };

    const endDrag = (): void => {
        setDragging(null);
        setOver(null);
    };
    const dragProps = (c: GridColumn): React.ThHTMLAttributes<HTMLTableCellElement> => ({
        draggable: true,
        onDragStart: (e) => {
            // v0.1.252 — si se apretó en el borde de ancho, no es un arrastre de columna.
            if (resizingRef.current) {
                e.preventDefault();
                return;
            }
            setDragging(c.id);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', c.id); // Firefox lo exige para arrastrar
        },
        onDragEnd: endDrag,
        onDragOver: (e) => {
            if (dragging === null) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const r = e.currentTarget.getBoundingClientRect();
            const after = e.clientX > r.left + r.width / 2;
            if (over?.id !== c.id || over.after !== after) setOver({ id: c.id, after });
        },
        onDrop: (e) => {
            e.preventDefault();
            if (dragging !== null && over) onReorder?.(dragging, over.id, over.after);
            endDrag();
        },
    });

    const header = (col: number): JSX.Element => {
        const c = columns[col]!;
        const { field } = c;
        const sortIndex = field ? sort.findIndex((s) => s.field_id === field.id) : -1;
        const dir = sort[sortIndex]?.dir ?? null;
        const canSort = field !== null && c.sortable && onSortChange !== undefined;
        const sticky = stickyStyle(frozen, c.id);
        const dropHere = over?.id === c.id && dragging !== null && dragging !== c.id ? over : null;
        const shadows = [
            ...(dropHere ? [`inset ${dropHere.after ? -2 : 2}px 0 0 hsl(var(--imcrm-primary))`] : []),
            ...(showFrozenEdge && frozen.lastId === c.id ? [FROZEN_EDGE_SHADOW] : []),
        ];
        const title = (
            <>
                {c.isPrimary && <KeyRound className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-text-primary" aria-hidden="true" />}
                <span className="imcrm-truncate" title={c.label}>{c.label}</span>
                {field && <StoreColumnBadge fieldId={field.id} />}
            </>
        );
        return (
            <th
                key={c.id}
                scope="col"
                data-col={c.id}
                aria-colindex={ariaColIndex(col)}
                aria-sort={field === null ? undefined : dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
                style={{ ...sticky, ...(shadows.length > 0 ? { boxShadow: shadows.join(', ') } : {}) }}
                {...(field !== null && onReorder ? dragProps(c) : {})}
                // Clic DERECHO en el título = el menú de la columna (además del «⌄»).
                onContextMenu={field === null ? undefined : openColumnMenu}
                className={cn(
                    // `px-2` como las celdas: el título queda justo encima de sus valores.
                    'imcrm-group/th imcrm-relative imcrm-whitespace-nowrap imcrm-px-2 imcrm-py-2 imcrm-text-left imcrm-text-[12px] imcrm-font-medium imcrm-text-muted-foreground',
                    // Fondo sólido: tapa las que pasan por detrás al desplazar.
                    sticky && 'imcrm-bg-background',
                    dropHere && 'imcrm-bg-primary/10',
                    dragging === c.id && 'imcrm-opacity-50',
                )}
            >
                <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1">
                    {field !== null && onReorder && (
                        <span
                            className="imcrm-absolute imcrm--left-0.5 imcrm-top-1/2 imcrm--translate-y-1/2 imcrm-cursor-grab imcrm-text-muted-foreground imcrm-opacity-0 imcrm-transition-opacity group-hover/th:imcrm-opacity-100 active:imcrm-cursor-grabbing"
                            aria-hidden
                            title={__('Arrastra para reordenar')}
                        >
                            <GripVertical className="imcrm-h-3 imcrm-w-2.5" />
                        </span>
                    )}
                    {canSort ? (
                        <button
                            type="button"
                            onClick={(e) => onSortChange(field.id, e.shiftKey)}
                            className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded hover:imcrm-text-foreground"
                        >
                            {title}
                            <SortIndicator dir={dir} index={sortIndex} multiCount={sort.length} />
                        </button>
                    ) : (
                        <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5">{title}</span>
                    )}
                    {field !== null && (
                        <FieldHeaderMenu
                            listId={menu.listId}
                            listSlug={menu.listSlug}
                            field={field}
                            fields={menu.fields}
                            onEdit={menu.onEdit}
                            // El clic en el título CICLA (asc → desc → sin orden); el menú pide una dirección.
                            onSort={onSortSet && c.sortable ? (f, d) => onSortSet(f.id, d) : undefined}
                            onHide={menu.onHide}
                            onCalculate={menu.onCalculate}
                            onReorderColumns={menu.onReorderColumns}
                            onFreeze={menu.onFreeze ? () => menu.onFreeze?.(col + 1) : undefined}
                            onUnfreeze={menu.onUnfreeze}
                            onColor={menu.onColor}
                        />
                    )}
                </div>
                {onResize && (
                    // v0.1.137 — el asa de ancho sólo aparece al pasar el mouse: en
                    // reposo se leía como un borde de columna.
                    <div
                        data-testid="imcrm-col-resize"
                        onPointerDown={(e) => startResize(e, col)}
                        // El `mousedown` no puede llegar al <th draggable>.
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => {
                            e.stopPropagation();
                            onResize(c.id, null);
                        }}
                        draggable={false}
                        title={__('Arrastra para cambiar el ancho; doble clic para volver al normal')}
                        className={cn(
                            'imcrm-absolute imcrm-right-0 imcrm-top-0 imcrm-z-20 imcrm-h-full imcrm-w-1.5 imcrm-cursor-col-resize imcrm-select-none imcrm-touch-none',
                            'imcrm-bg-transparent group-hover/th:imcrm-bg-border hover:imcrm-bg-primary/60',
                            // Del mismo ancho: si se achica al apretar, el doble clic cae al lado.
                            resizing === c.id && 'imcrm-bg-primary hover:imcrm-bg-primary',
                        )}
                        aria-hidden
                    />
                )}
            </th>
        );
    };

    return (
        <table className={className} style={style} aria-label={label} aria-colcount={columns.length + 1}>
            {colGroup}
            <thead
                onFocus={(e) => {
                    const id = (e.target as HTMLElement).closest<HTMLElement>('th[data-col]')?.dataset.col;
                    if (id !== undefined) setFocused(id);
                }}
                onBlur={(e) => {
                    if (leavesTable(e)) setFocused(null);
                }}
            >
                <tr className="imcrm-group/head">
                    <th scope="col" aria-colindex={1} className="imcrm-w-7 imcrm-px-1.5 imcrm-py-2">
                        <input
                            type="checkbox"
                            checked={allSelected}
                            ref={(el) => {
                                if (el) el.indeterminate = someSelected && !allSelected;
                            }}
                            onChange={onToggleAll}
                            className={cn(
                                'imcrm-row-check imcrm-h-3.5 imcrm-w-3.5 imcrm-cursor-pointer imcrm-rounded-[3px] imcrm-border-input imcrm-accent-primary imcrm-transition-opacity',
                                allSelected || someSelected
                                    ? 'imcrm-opacity-100'
                                    : 'imcrm-opacity-0 group-hover/head:imcrm-opacity-100 focus-visible:imcrm-opacity-100 [@media(hover:none)]:imcrm-opacity-60',
                            )}
                            aria-label={selectLabel}
                        />
                    </th>
                    {slots.map((slot) =>
                        slot.kind === 'gap' ? (
                            <th key={`gap-${slot.from}`} aria-hidden colSpan={slot.count} className="imcrm-p-0" />
                        ) : (
                            header(slot.index)
                        ),
                    )}
                    {/* v0.1.261 — relleno invisible: toma el ancho que sobra. El «+» flota encima. */}
                    {filler && <th aria-hidden className="imcrm-p-0" />}
                </tr>
            </thead>
        </table>
    );
});

function openColumnMenu(e: React.MouseEvent<HTMLElement>): void {
    const btn = e.currentTarget.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    if (!btn) return;
    e.preventDefault();
    // El menú de Radix abre con `pointerdown`, no con `click`.
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
}

/** ¿El foco se fue de la cabecera (o del pie)? Su menú abierto cuenta como quedarse. */
export function leavesTable(e: React.FocusEvent<HTMLElement>): boolean {
    const to = e.relatedTarget as HTMLElement | null;
    return !to || (!e.currentTarget.contains(to) && !to.closest('[data-radix-popper-content-wrapper]'));
}
