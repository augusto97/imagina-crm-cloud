import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { ViewColorRule } from '@imagina-base/shared';

import { useAggregates } from '@/hooks/useAggregates';
import type { FieldEntity } from '@/types/field';
import type { FilterTree, RecordEntity } from '@/types/record';
import { __ } from '@/lib/i18n';

import { RecordUpdaterProvider } from '../EditableCell';
import type { GridBodyRow } from '../grid/GridBody';
import { RecordsGrid } from '../grid/RecordsGrid';
import { useGridFrame } from '../grid/useGridFrame';
import { usePrinting } from '../grid/usePrinting';
import { useWidth } from '../grid/useWidth';
import type { ActiveSort, RowDensity, RowFontSize } from '../recordsState';
import { SubtaskFetcher } from '../SubtaskFetcher';
import { WrapTextContext } from '../wrapText';
import { footerIsAggregatable } from './FooterAggregateCell';
import { createHScrollGroup } from './hscrollGroup';
import { RecordsEmpty } from './RecordsEmpty';
import { StickyHScrollbar } from './StickyHScrollbar';
import { usePageStickyTop, useStuckSentinel } from './stickyTop';

interface TableViewProps {
    listId: number;
    /** Slug de la lista — para queries que necesitan slug en la URL (aggregates). */
    listSlug?: string;
    fields: FieldEntity[];
    records: RecordEntity[];
    sort: ActiveSort[];
    onSortChange: (fieldId: number, multi: boolean) => void;
    /** Fija una dirección concreta (menú de la columna), sin ciclar. */
    onSortSet?: (fieldId: number, dir: 'asc' | 'desc') => void;
    selectedIds: number[];
    onSelectionChange: (ids: number[]) => void;
    onRowClick?: (record: RecordEntity) => void;
    /** Estado de visibilidad de columnas (Excel-style). */
    columnVisibility: Record<string, boolean>;
    onColumnVisibilityChange: (next: Record<string, boolean>) => void;
    /** Anchuras de columnas en px (resizable). */
    columnSizing: Record<string, number>;
    onColumnSizingChange: (next: Record<string, number>) => void;
    /**
     * Orden propio de las columnas: sus ids, en orden.
     * Cuando está vacío usa el orden default (field.position).
     * Se actualiza con drag-and-drop sobre los headers.
     */
    columnOrder: string[];
    onColumnOrderChange: (next: string[]) => void;
    /**
     * Filtros activos — se pasan al hook de aggregates para que el
     * footer respete el filtro visible.
     */
    filterTree?: FilterTree;
    /** v0.1.286 — búsqueda activa: el pie suma lo que la tabla muestra. */
    search?: string;
    /** Click en "+ Nueva tarea" al final de la tabla. Si no se pasa, no se renderea. */
    onAddRecord?: () => void;
    /** Click en "+ Agregar columna" al final del header. Si no se pasa, no se renderea. */
    onAddColumn?: () => void;
    /**
     * Abre el editor del campo (FieldCreateDialog en modo edición) —
     * habilita el menú contextual "⌄" del header de cada columna de
     * campo (Modificar/Renombrar/Duplicar/Copiar ID/Eliminar). Si no
     * se pasa (p.ej. sin cap manage_lists), el menú no se renderea.
     */
    onEditField?: (field: FieldEntity) => void;
    /**
     * Cálculo opt-in elegido por el user para cada columna del
     * footer. Map `{column_id: kind_slug}`. Si la column id no
     * está aquí, el footer muestra "Calcular ▾" como CTA.
     */
    footerAggregates?: Record<string, string>;
    onFooterAggregatesChange?: (next: Record<string, string>) => void;
    /** Total de registros (para porcentajes en el footer). */
    totalCount?: number;
    /** "Ajustar texto": las celdas muestran el contenido completo en
     * varias líneas en vez de recortarlo con elipsis. */
    wrapText?: boolean;
    /** Alta de subtarea desde el menú contextual de la fila (v0.1.132). */
    onCreateSubtask?: (record: RecordEntity) => void;
    /**
     * "Hoja de cálculo" (v0.1.137): numeración de filas + separadores
     * verticales entre columnas. La vista Tabla de ClickUp se ve así.
     */
    spreadsheet?: boolean;
    /** Densidad elegida; `null` = el default de la presentación. */
    density?: RowDensity | null;
    /** Tamaño de letra elegido; `null` = el default de la presentación. */
    fontSize?: RowFontSize | null;
    /** v0.1.295 — un click edita la celda en vez de elegirla. */
    singleClickEdit?: boolean;
    /** Índice de la primera fila de la página (para numerar continuo). */
    rowNumberOffset?: number;
    /**
     * v0.1.287 — Cuántas de las primeras columnas quedan fijas a la
     * izquierda (`null` = sólo la primera, como siempre).
     */
    frozenColumns?: number | null;
    onFrozenColumnsChange?: (next: number | null) => void;
    /** v0.1.287 — Reglas de color de la vista (filas o celdas). */
    colorRules?: ViewColorRule[];
    /** v0.1.287 — "Colorear filas según esta columna…" del menú de la columna. */
    onColorColumn?: (field: FieldEntity) => void;
}

/** Con más filas que esto se dibujan sólo las que se ven… */
const MANY_ROWS = 100;
/** …y si además la tabla es muy ancha, con más que esto. */
const MANY_ROWS_WIDE = 30;

/**
 * Vista de tabla: las filas de una página, con sus subtareas abiertas debajo.
 *
 * Los clics en el título ordenan (asc → desc → sin orden; con Mayús, por varias
 * columnas), las celdas se editan ahí mismo y un clic en el nombre abre la
 * ficha. Todo lo de la tabla en sí (cabecera fija, columnas fijas, hoja de
 * cálculo, qué filas y columnas se dibujan) vive en `RecordsGrid`, que
 * comparte con la vista agrupada.
 */
function TableViewImpl({
    listId,
    listSlug,
    fields,
    records,
    sort,
    onSortChange,
    onSortSet,
    selectedIds,
    onSelectionChange,
    onRowClick,
    columnVisibility,
    onColumnVisibilityChange,
    columnSizing,
    onColumnSizingChange,
    columnOrder,
    onColumnOrderChange,
    filterTree,
    search,
    onAddRecord,
    onAddColumn,
    onEditField,
    footerAggregates,
    onFooterAggregatesChange,
    totalCount = 0,
    wrapText = false,
    onCreateSubtask,
    spreadsheet = false,
    density = null,
    fontSize = null,
    singleClickEdit = false,
    rowNumberOffset = 0,
    frozenColumns = null,
    onFrozenColumnsChange,
    colorRules,
    onColorColumn,
}: TableViewProps): JSX.Element {
    const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

    // Subtareas (v0.1.132): qué padres están abiertos y sus hijos ya traídos. El
    // listado devuelve sólo el primer nivel: los hijos los pide un
    // `SubtaskFetcher` por padre abierto.
    const [expandedIds, setExpandedIds] = useState<number[]>([]);
    const [childrenByParent, setChildrenByParent] = useState<Record<number, RecordEntity[]>>({});
    const toggleSubtasks = useCallback((id: number): void => {
        setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }, []);
    const rows = useMemo<GridBodyRow[]>(
        () =>
            records.flatMap((record) => [
                { record, depth: 0 },
                ...(expandedIds.includes(record.id) ? (childrenByParent[record.id] ?? []).map((c) => ({ record: c, depth: 1 })) : []),
            ]),
        [records, expandedIds, childrenByParent],
    );

    // v0.1.482 — sólo las columnas visibles con un cálculo elegido en el pie: sin
    // ninguno no se consulta nada (se calculaban sumas y promedios de TODAS las
    // columnas en cada carga para no mostrarlos).
    const aggregatableFieldIds = useMemo(
        () =>
            fields
                .filter((f) => footerIsAggregatable(f) && columnVisibility[f.slug] !== false && footerAggregates?.[f.slug] !== undefined)
                .map((f) => f.id),
        [fields, columnVisibility, footerAggregates],
    );
    const aggregates = useAggregates({ listSlug, fieldIds: aggregatableFieldIds, filterTree, search });

    const regionRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    // v0.1.194 — cuerpo, cabecera y barra espejo son miembros de UN grupo de
    // sincronía con supresión de eco (ver hscrollGroup.ts).
    const [hscroll] = useState(createHScrollGroup);
    const frame = useGridFrame({
        listId, listSlug, fields, columnVisibility, onColumnVisibilityChange, columnSizing, onColumnSizingChange, columnOrder, onColumnOrderChange,
        frozenColumns, onFrozenColumnsChange, colorRules, onColorColumn, onEditField, wrapText, spreadsheet, density, fontSize, hscroll,
        statusSince: columnVisibility.status_since === true,
        filler: onAddColumn !== undefined,
        printing: usePrinting(),
        viewport: useWidth(regionRef),
    });

    // v0.1.193 — la cabecera de columnas queda FIJA bajo la de la página, con
    // `position: sticky` nativo.
    const stickyTop = usePageStickyTop();
    const [sentinelEl, setSentinelEl] = useState<HTMLDivElement | null>(null);
    const headStuck = useStuckSentinel(sentinelEl, stickyTop);

    return (
        <RecordUpdaterProvider listId={listId}>
            <WrapTextContext.Provider value={wrapText}>
                {/* La cabecera se pega mientras esta región siga en pantalla. */}
                <div ref={regionRef} className="imcrm-relative" role="region" aria-label={__('Tabla de registros')}>
                    <div ref={setSentinelEl} aria-hidden className="imcrm-h-px imcrm--mb-px" />
                    <RecordsGrid
                        frame={frame}
                        rows={rows}
                        label={__('Registros de la lista')}
                        top={stickyTop}
                        stuck={headStuck}
                        rowCount={Math.max(totalCount, rowNumberOffset + records.length) + rows.length - records.length}
                        numberOffset={rowNumberOffset}
                        hasMoreRows={rowNumberOffset + records.length < totalCount}
                        selected={selected}
                        onSelectionChange={onSelectionChange}
                        selectAllLabel={__('Seleccionar todos')}
                        expandedIds={expandedIds}
                        onToggleSubtasks={toggleSubtasks}
                        onOpen={onRowClick}
                        onAddRecord={onAddRecord}
                        onAddColumn={onAddColumn}
                        onCreateSubtask={onCreateSubtask}
                        sort={sort}
                        onSortChange={onSortChange}
                        onSortSet={onSortSet}
                        kinds={footerAggregates}
                        onKindsChange={onFooterAggregatesChange}
                        totals={aggregates.data?.totals}
                        totalCount={totalCount}
                        singleClickEdit={singleClickEdit}
                        threshold={frame.win.range ? MANY_ROWS_WIDE : MANY_ROWS}
                        overscan={12}
                        bodyRef={bodyRef}
                    />
                    {/* v0.1.525 — FUERA del scroller: dentro de la tabla se centraba en el
                        ancho de todas las columnas y quedaba fuera de la pantalla. */}
                    {rows.length === 0 && <RecordsEmpty onAddRecord={onAddRecord} />}
                </div>
                {/* Barra horizontal fija al fondo de la ventana: la del cuerpo queda
                    al fondo de la tabla, invisible en listas largas. */}
                <StickyHScrollbar targetRef={bodyRef} group={hscroll} />
                {expandedIds.map((id) => (
                    <SubtaskFetcher
                        key={id}
                        listId={listId}
                        parentId={id}
                        onLoaded={(loaded) => setChildrenByParent((prev) => ({ ...prev, [id]: loaded }))}
                    />
                ))}
            </WrapTextContext.Provider>
        </RecordUpdaterProvider>
    );
}

/**
 * Memoizada como la agrupada (v0.1.224): la página se vuelve a dibujar con cada
 * letra del buscador, y sin esto cada letra redibujaba la tabla.
 */
export const TableView = memo(TableViewImpl);
