import { memo } from 'react';
import { formatElapsed } from '@imagina-base/shared';

import { relationIds } from '@/hooks/useRelationTitles';
import { __, sprintf } from '@/lib/i18n';
import { formatDateTimeStr } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

import { EditableCell } from '../EditableCell';
import { useRelationTitlesFor } from '../relationTitlesContext';
import { renderCellValue } from '../renderCellValue';
import { storeAccessFor, type StoreRules } from '../storeRules';
import { RecordNameCell } from '../views/RecordNameCell';
import { CellMarkOverlay, ERROR_CELL_SHADOW } from './CellMarkOverlay';
import { cellTintStyle, rowTintStyle, type RowColors } from './colorRules';
import type { GridColumn } from './columns';
import { FROZEN_EDGE_SHADOW, type FrozenLayout } from './frozen';
import { activeCellAria, ariaColIndex } from './gridAnnounce';
import { cellShadows, isSelected as isCellSelected, type RowState } from './rowState';
import { slotsWith, type ColumnWindow } from './useColumnWindow';

/** Lo que comparten todas las filas de la tabla (el mismo objeto mientras no cambie nada). */
export interface GridLook {
    gridId: string;
    listId: number;
    columns: readonly GridColumn[];
    frozen: FrozenLayout;
    /** Línea tras la última columna fija (sólo si alguien fijó columnas). */
    showFrozenEdge: boolean;
    canEdit: boolean;
    /** Las únicas filas que un invitado puede editar; `null` = sin ese límite. */
    guestEditable: ReadonlySet<number> | null;
    storeRules: StoreRules | null;
    /** Por qué un campo no aplica a una fila («Mostrar sólo si…»). */
    conditionReason: ((values: Record<string, unknown>, fieldId: number) => string | null) | null;
    wrapText: boolean;
    /** Hoja de cálculo: el número de fila ocupa el lugar de la casilla. */
    spreadsheet: boolean;
    /** Un clic en la primera celda abre el registro. */
    openable: boolean;
    /** Columna vacía al final (el hueco del «+»). */
    filler: boolean;
}

/** Lo que hace la gente sobre una fila (funciones estables). */
export interface GridActions {
    open: (record: RecordEntity) => void;
    select: (id: number) => void;
    toggleSubtasks: (id: number) => void;
    contextMenu: (e: React.MouseEvent, record: RecordEntity) => void;
    fillHandle: (e: React.MouseEvent) => void;
}

export function stickyStyle(frozen: FrozenLayout, columnId: string): React.CSSProperties | undefined {
    const left = frozen.left.get(columnId);
    return left === undefined ? undefined : { position: 'sticky', left, zIndex: 1 };
}

interface GridRowProps {
    record: RecordEntity;
    /** 0 = registro, 1 = subtarea. */
    depth: number;
    index: number;
    /** El número de la fila en toda la lista (`aria-rowindex`). */
    number: number;
    selected: boolean;
    expanded: boolean;
    colors: RowColors | undefined;
    state: RowState | null;
    win: ColumnWindow;
    /** Columnas que esta fila dibuja aunque no se vean («3,41»). */
    pins: string;
    height: number | undefined;
    look: GridLook;
    actions: GridActions;
    rowRef: ((el: Element | null) => void) | undefined;
}

/**
 * Una fila de la tabla (plana o de un grupo). Memoizada: moverse con las
 * flechas, marcar una casilla o desplazar vuelve a dibujar sólo las filas que
 * cambian.
 */
export const GridRow = memo(function GridRow({
    record, depth, index, number, selected, expanded, colors, state, win, pins, height, look, actions, rowRef,
}: GridRowProps): JSX.Element {
    const slots = pins === '' ? win.slots : slotsWith(win, pins.split(',').map(Number));
    return (
        <tr
            role="row"
            aria-rowindex={number}
            aria-selected={selected || undefined}
            data-index={index}
            ref={rowRef}
            onContextMenu={(e) => actions.contextMenu(e, record)}
            style={{ ...rowTintStyle(colors?.row ?? null), ...(height !== undefined ? { height } : {}) }}
            className={cn(
                // Sin `transition-colors`: el fondo al pasar el mouse tiene que ser instantáneo.
                'imcrm-group/row',
                colors?.row && 'imcrm-tinted-row',
                selected ? 'imcrm-bg-primary/5' : 'hover:imcrm-bg-muted/40',
            )}
        >
            <td
                role="gridcell"
                aria-colindex={1}
                className="imcrm-w-7 imcrm-px-1.5 imcrm-py-2.5 imcrm-align-middle"
                onClick={(e) => e.stopPropagation()}
            >
                {/* `flex` en la celda: un input inline se apoya en la línea base y
                    quedaba ~2px sobre el centro. */}
                <span className="imcrm-relative imcrm-flex imcrm-h-4 imcrm-w-4 imcrm-items-center imcrm-justify-center">
                    {look.spreadsheet && !selected && (
                        <span
                            aria-hidden
                            className="imcrm-row-number imcrm-pointer-events-none imcrm-absolute imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground group-hover/row:imcrm-opacity-0"
                        >
                            {number}
                        </span>
                    )}
                    <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => actions.select(record.id)}
                        // v0.1.131 — aparece al pasar el mouse por la fila. Marcada, o con
                        // una selección en curso (`imcrm-selecting` en la tabla, ver
                        // globals.css), queda a la vista.
                        className={cn(
                            'imcrm-row-check imcrm-h-3.5 imcrm-w-3.5 imcrm-cursor-pointer imcrm-rounded-[3px] imcrm-border-input imcrm-accent-primary imcrm-transition-opacity',
                            selected
                                ? 'imcrm-opacity-100'
                                : // En pantallas táctiles no hay «pasar el mouse»: se ve siempre, suave.
                                  cn('imcrm-opacity-0 group-hover/row:imcrm-opacity-100 focus-visible:imcrm-opacity-100', !look.spreadsheet && '[@media(hover:none)]:imcrm-opacity-60'),
                        )}
                        aria-label={sprintf(
                            /* translators: %d: record ID */
                            __('Seleccionar registro %d'),
                            record.id,
                        )}
                    />
                </span>
            </td>
            {slots.map((slot) =>
                slot.kind === 'gap' ? (
                    <td key={`gap-${slot.from}`} aria-hidden colSpan={slot.count} className="imcrm-p-0" />
                ) : (
                    <GridCell
                        key={look.columns[slot.index]!.id}
                        column={look.columns[slot.index]!}
                        {...{ col: slot.index, record, depth, index, selected, expanded, colors, state, look, actions }}
                    />
                ),
            )}
            {look.filler && <td aria-hidden className="imcrm-p-0" />}
        </tr>
    );
});

type GridCellProps = Pick<GridRowProps, 'record' | 'depth' | 'index' | 'selected' | 'expanded' | 'colors' | 'state' | 'look' | 'actions'> & {
    column: GridColumn;
    col: number;
};

/** Memoizada: al correrse la ventana de columnas sólo se dibujan las que entran. */
const GridCell = memo(function GridCell({ column, col, record, depth, index, selected, expanded, colors, state, look, actions }: GridCellProps): JSX.Element {
    const first = col === 0;
    const sticky = stickyStyle(look.frozen, column.id);
    const mark = state?.marks?.get(col) ?? null;
    const active = state?.active === col;
    const hasHandle = state?.handle === col;
    const tint = column.field ? colors?.cells.get(column.field.id) : undefined;
    const shadows = cellShadows(state, col);
    if (mark?.error) shadows.unshift(ERROR_CELL_SHADOW);
    if (look.showFrozenEdge && look.frozen.lastId === column.id) shadows.push(FROZEN_EDGE_SHADOW);

    const content = <CellContent column={column} record={record} look={look} />;
    return (
        <td
            role={first ? 'rowheader' : 'gridcell'}
            aria-colindex={ariaColIndex(col)}
            {...(active ? activeCellAria(look.gridId, record.id, column.id) : {})}
            aria-selected={isCellSelected(state, col) || undefined}
            data-cell={`${index}:${col}`}
            data-active={active ? 'true' : undefined}
            data-tour={first && index === 0 && look.openable ? 'records-row' : undefined}
            style={{ ...sticky, ...(shadows.length > 0 ? { boxShadow: shadows.join(', ') } : {}), ...cellTintStyle(tint) }}
            className={cn(
                // Lo que no entra en la columna se corta aquí; los puntos
                // suspensivos los pone `EditableCell` (sólo al leer: el editor
                // necesita salirse).
                'imcrm-overflow-hidden imcrm-px-2 imcrm-py-2.5',
                look.wrapText ? 'imcrm-align-top' : 'imcrm-align-middle',
                sticky && (selected ? 'imcrm-sticky-cell imcrm-sticky-cell-selected' : 'imcrm-sticky-cell'),
                (hasHandle || mark?.cut) && !sticky && 'imcrm-relative',
                tint && 'imcrm-tinted-cell',
                first && look.openable && 'imcrm-cursor-pointer imcrm-font-medium',
            )}
            title={mark?.error}
            onClick={first && look.openable ? () => actions.open(record) : undefined}
        >
            {first ? (
                <RecordNameCell record={record} depth={depth} expanded={expanded} onToggle={() => actions.toggleSubtasks(record.id)}>
                    {content}
                </RecordNameCell>
            ) : (
                content
            )}
            <CellMarkOverlay mark={mark} />
            {hasHandle && (
                <span
                    data-fill-handle
                    aria-hidden
                    className="imcrm-fill-handle"
                    title={__('Arrastra para rellenar hacia abajo')}
                    onMouseDown={actions.fillHandle}
                />
            )}
        </td>
    );
});

/** El valor de una columna que no es un campo (ID, fechas del registro). */
function ownColumnValue(id: string, record: RecordEntity): JSX.Element | null {
    if (id === 'id') return <span className="imcrm-font-mono imcrm-text-xs imcrm-text-muted-foreground">#{record.id}</span>;
    if (id === 'updated_at') {
        return record.updated_at ? <span className="imcrm-text-xs imcrm-text-muted-foreground">{formatDateTimeStr(record.updated_at)}</span> : null;
    }
    if (id !== 'status_since' || typeof record.status_since !== 'string') return null;
    // v0.1.511 (A18b) — «En el estado»: cuánto lleva en su estado actual (la fecha, al pasar el mouse).
    const at = new Date(record.status_since).getTime();
    if (Number.isNaN(at)) return null;
    return (
        <span
            className="imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground"
            title={sprintf(__('En este estado desde %s'), formatDateTimeStr(record.status_since))}
        >
            {formatElapsed(Date.now() - at)}
        </span>
    );
}

/** v0.1.209 — la relación vive aparte de `fields` (ids vinculados). */
function valueOf(field: FieldEntity, record: RecordEntity): unknown {
    return field.type === 'relation' ? record.relations?.[field.slug] : record.fields[field.slug];
}

function CellContent({ column, record, look }: { column: GridColumn; record: RecordEntity; look: GridLook }): JSX.Element | null {
    const { field } = column;
    if (field === null) return ownColumnValue(column.id, record);
    const access = storeAccessFor(look.storeRules, field, record);
    // A7 — el campo no aplica a esta fila («Mostrar sólo si…»): atenuado con el motivo.
    const dim = look.conditionReason?.(record.fields, field.id) ?? null;
    const cell = (
        <EditableCell
            listId={look.listId}
            recordId={record.id}
            field={field}
            value={valueOf(field, record)}
            canEdit={look.canEdit && (look.guestEditable === null || look.guestEditable.has(record.id))}
            lockedReason={access?.access === 'locked' ? access.reason : null}
            record={record}
            dimReason={dim}
        />
    );
    return dim ? (
        <div className="imcrm-opacity-40" title={dim} data-condition-hidden="true">
            {cell}
        </div>
    ) : (
        cell
    );
}

/** En papel (`GridPrint`): sólo el valor, sin editor. Un texto largo se corta a tres líneas salvo que la vista lo muestre entero. */
export function PrintedValue({ column, record, full }: { column: GridColumn; record: RecordEntity; full: boolean }): JSX.Element | null {
    const { field } = column;
    if (field === null) return ownColumnValue(column.id, record);
    const value = valueOf(field, record);
    const { type } = field;
    const short = type === 'date' || type === 'number' || type === 'currency';
    const long = type === 'long_text' || type === 'text';
    return (
        <div className={cn(short ? 'imcrm-whitespace-nowrap' : 'imcrm-whitespace-pre-wrap imcrm-break-words', long && !full && 'imcrm-line-clamp-3')}>
            {field.type === 'relation' ? <PrintedRelation field={field} value={value} /> : renderCellValue(field, value)}
        </div>
    );
}

function PrintedRelation({ field, value }: { field: FieldEntity; value: unknown }): JSX.Element {
    const titles = useRelationTitlesFor(field.id);
    return <>{relationIds(value).map((id) => titles?.[id] || `#${id}`).join(', ')}</>;
}
