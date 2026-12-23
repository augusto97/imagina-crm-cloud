import { useEffect, useMemo, useRef, useState } from 'react';
import {
    flexRender,
    getCoreRowModel,
    getExpandedRowModel,
    useReactTable,
    type ColumnDef,
    type ColumnOrderState,
    type ColumnSizingInfoState,
    type ColumnSizingState,
    type VisibilityState,
} from '@tanstack/react-table';
import { GripVertical, KeyRound, Plus } from 'lucide-react';

import { useAggregates } from '@/hooks/useAggregates';
import { RecordRowMenu, type RowMenuTarget } from '../RecordRowMenu';
import { SubtaskFetcher } from '../SubtaskFetcher';
import { RecordNameCell } from './RecordNameCell';
import type { RowDensity, RowFontSize } from '../recordsState';
import { RecordUpdaterProvider } from '../EditableCell';
import { WrapTextContext } from '../wrapText';
import { useMainVirtualRows } from './useMainVirtualRows';
import { SortIndicator } from './SortIndicator';
import { formatElapsed, pickStatusField, type ViewColorRule } from '@imagina-base/shared';

import { activeColorRules, cellTintStyle, evaluateRowColors, rowTintStyle, type RowColors } from '../grid/colorRules';
import { useGridAnnounce } from '../grid/gridAnnounce';
import { computeFrozen, FROZEN_EDGE_SHADOW } from '../grid/frozen';
import type { GridColumnRef } from '../grid/gridPlan';
import { useGridController } from '../grid/useGridController';
import { CellMarkOverlay, ERROR_CELL_SHADOW } from '../grid/CellMarkOverlay';
import { GridEditContext } from '../grid/editStore';
import { GridOverlays } from '../grid/GridOverlays';
import { titleFieldOf } from '@/lib/recordTitle';
import { useWidth } from '../grid/useWidth';
import { FloatingAddColumn, tableMinWidth, RightEdgeFade, useOverflowsRight } from './FloatingAddColumn';
import { RelationTitlesContext } from '../relationTitlesContext';
import { useRelationTitlesForRows } from '@/hooks/useRelationTitles';
import { RecurrencesBatchProvider } from '@/hooks/useRecurrences';
import { __, sprintf } from '@/lib/i18n';
import { formatDateTimeStr, getTenantTimeZone } from '@/lib/tenantFormat';
import { CAP, useCan, useCanAny } from '@/lib/permissions';
import { useGuestEditableRows } from '@/hooks/useGuests';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { FilterTree, RecordEntity } from '@/types/record';

import { EditableCell } from '@/admin/records/EditableCell';
import { FieldHeaderMenu } from '@/admin/records/FieldHeaderMenu';
import { StoreColumnBadge } from '@/admin/records/StoreColumnBadge';
import { storeAccessFor, useStoreRules } from '@/admin/records/storeRules';
import { managedReason, useManagedFields } from '@/admin/records/managedFields';
import { readonlyReason, useReadonlyFieldIds } from '@/admin/records/fieldAccess';
import { makeConditionReasons } from '@/lib/fieldVisibility';
import { renderCellValue } from '@/admin/records/renderCellValue';
import type { ActiveSort } from '@/admin/records/recordsState';
import { FooterAggregateCell, footerIsAggregatable, type AggregateKind } from './FooterAggregateCell';
import { RecordsEmpty } from './RecordsEmpty';
import { StickyHScrollbar } from './StickyHScrollbar';
import { createHScrollGroup } from './hscrollGroup';
import { usePageStickyTop, useStuckSentinel } from './stickyTop';
import { isImageUrlField } from '@/lib/imageProxy';


/** Tipos que el backend no ordena (ver `NON_SORTABLE` en records.service). */
const UNSORTABLE: readonly string[] = ['relation', 'file', 'button'];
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
    columnVisibility: VisibilityState;
    onColumnVisibilityChange: (next: VisibilityState) => void;
    /** Anchuras de columnas en px (resizable). */
    columnSizing: ColumnSizingState;
    onColumnSizingChange: (next: ColumnSizingState) => void;
    /**
     * Orden custom de columnas (TanStack convention): array de column ids.
     * Cuando está vacío usa el orden default (field.position).
     * Se actualiza con drag-and-drop sobre los headers.
     */
    columnOrder: ColumnOrderState;
    onColumnOrderChange: (next: ColumnOrderState) => void;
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

/**
 * Vista de tabla sobre TanStack Table v8.
 *
 * - Columna de checkbox al inicio para selección múltiple.
 * - Headers clickeables: sort asc → desc → off; shift+click para multi.
 * - Celdas editables inline (delegado a `EditableCell`).
 * - Click en zona vacía de la fila → onRowClick (drawer).
 * - Tipos no soportados inline (user, file, relation) muestran solo
 *   lectura aquí; se editan desde RecordDetailDrawer.
 */

const EMPTY_SIZING_INFO: ColumnSizingInfoState = {
    startOffset: null,
    startSize: null,
    deltaOffset: null,
    deltaPercentage: null,
    isResizingColumn: false,
    columnSizingStart: [],
};
export function TableView({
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
    totalCount,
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
    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

    // Gating de edición inline por capability (Fase 7 — follow-up).
    // El backend rechaza un PATCH sin la cap con 403; aquí deshabilitamos
    // el doble-click → input UX para evitar la confusión del 403-on-submit.
    const canEditByCaps = useCanAny(CAP.EDIT_RECORDS, CAP.EDIT_OWN_RECORDS);
    // C3 — un invitado edita sólo las filas compartidas en «Puede editar».
    const guestEditable = useGuestEditableRows(listId);
    const canEditRecords = canEditByCaps && (guestEditable === null || guestEditable.size > 0);
    // v0.1.213 — lista de una tienda: los registros se crean y se borran allá,
    // y cada celda dice si se puede editar (mismas reglas que el backend).
    const storeRules = useStoreRules();
    const managedLocks = useManagedFields();
    // v0.1.457 — sólo lectura por rol (C4) y campos que no aplican a una fila (A7).
    const readonlyIds = useReadonlyFieldIds();
    const conditionReason = useMemo(() => makeConditionReasons(fields), [fields]);
    const canCreateRecords = useCan(CAP.CREATE_RECORDS) && storeRules === null;
    // En una lista de la tienda o del sitio, el menú sólo ofrece quitar lo que la fuente ya borró (v0.1.336).
    const canDeleteRecords = useCanAny(CAP.DELETE_RECORDS, CAP.DELETE_OWN_RECORDS);
    // Menú contextual de fila (click derecho) — v0.1.129.
    const [rowMenu, setRowMenu] = useState<RowMenuTarget | null>(null);
    // Subtareas (v0.1.132): qué padres están abiertos y sus hijos ya traídos.
    // Los hijos NO vienen en el listado (que devuelve sólo primer nivel): los
    // pide un `SubtaskFetcher` por padre abierto.
    const [expandedIds, setExpandedIds] = useState<number[]>([]);
    const [childrenByParent, setChildrenByParent] = useState<Record<number, RecordEntity[]>>({});
    const toggleSubtasks = (id: number): void => {
        setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    // Drag-and-drop column reorder: trackeamos qué column está siendo
    // arrastrada en local state (no persiste). Al drop, computamos el
    // nuevo orden y se lo pasamos al parent vía `onColumnOrderChange`.
    const [draggingColId, setDraggingColId] = useState<string | null>(null);
    const [overColId, setOverColId] = useState<string | null>(null);
    // "Calcular" del menú de la columna: manda al usuario al selector de
    // agregado del PIE, que es donde el cálculo se elige de verdad.
    const [calcRequest, setCalcRequest] = useState<{ columnId: string; n: number } | null>(null);

    const allVisibleSelected =
        records.length > 0 && records.every((r) => selectedSet.has(r.id));
    const someVisibleSelected =
        !allVisibleSelected && records.some((r) => selectedSet.has(r.id));

    const toggleAll = (): void => {
        if (allVisibleSelected) {
            const visible = new Set(records.map((r) => r.id));
            onSelectionChange(selectedIds.filter((id) => !visible.has(id)));
        } else {
            const next = new Set(selectedIds);
            for (const r of records) next.add(r.id);
            onSelectionChange([...next]);
        }
    };

    const toggleOne = (id: number): void => {
        if (selectedSet.has(id)) {
            onSelectionChange(selectedIds.filter((x) => x !== id));
        } else {
            onSelectionChange([...selectedIds, id]);
        }
    };

    // fieldId (del meta de la columna) → FieldEntity, para el menú
    // contextual del header (necesita el entity completo).
    const fieldsById = useMemo(
        () => new Map(fields.map((f) => [f.id, f])),
        [fields],
    );

    // v0.1.511 (A18b) — «En el estado»: sólo si se pidió (Ajustes de la
    // vista → Mostrar) y la lista tiene un campo de estado. TanStack da por
    // visible una columna sin entrada en `columnVisibility`, por eso la
    // columna ni se declara mientras esté apagada.
    const statusSlug = columnVisibility.status_since === true ? pickStatusField(fields)?.slug ?? null : null;
    // Va al lado del estado, también con un orden elegido que todavía no la nombra.
    const effectiveColumnOrder = useMemo<ColumnOrderState>(() => {
        if (statusSlug === null || columnOrder.length === 0 || columnOrder.includes('status_since')) return columnOrder;
        const at = columnOrder.indexOf(statusSlug);
        const next = [...columnOrder];
        next.splice(at < 0 ? next.length : at + 1, 0, 'status_since');
        return next;
    }, [columnOrder, statusSlug]);

    const columns = useMemo<ColumnDef<RecordEntity>[]>(() => {
        const dynamic = [...fields]
            .sort((a, b) => a.position - b.position)
            .map<ColumnDef<RecordEntity>>((field, i) => ({
                id: field.slug,
                header: field.label,
                // v0.1.209 — la relación vive aparte de `fields` (ids vinculados).
                accessorFn: (row) => (field.type === 'relation' ? row.relations?.[field.slug] : row.fields[field.slug]),
                cell: (ctx) => {
                    const access = storeAccessFor(storeRules, field, ctx.row.original);
                    // A7 — el campo no aplica a esta fila («Mostrar sólo si…»): atenuado con el motivo.
                    const dim = conditionReason?.(ctx.row.original.fields, field.id) ?? null;
                    const cell = (
                        <EditableCell
                            listId={listId}
                            recordId={ctx.row.original.id}
                            field={field}
                            value={ctx.getValue()}
                            canEdit={canEditRecords && (guestEditable === null || guestEditable.has(ctx.row.original.id))}
                            lockedReason={access?.access === 'locked' ? access.reason : null}
                            record={ctx.row.original}
                            dimReason={dim}
                        />
                    );
                    const editable = dim ? (
                        <div className="imcrm-opacity-40" title={dim} data-condition-hidden="true">
                            {cell}
                        </div>
                    ) : (
                        cell
                    );
                    // El chevron de subtareas vive en la PRIMERA columna de
                    // campo (la que hace de "nombre"), como en ClickUp. Las
                    // subtareas se dibujan sangradas por `row.depth`.
                    if (i !== 0) return editable;
                    return (
                        <RecordNameCell
                            record={ctx.row.original}
                            depth={ctx.row.depth}
                            expanded={expandedIds.includes(ctx.row.original.id)}
                            onToggle={() => toggleSubtasks(ctx.row.original.id)}
                        >
                            {editable}
                        </RecordNameCell>
                    );
                },
                // v0.1.210 — una miniatura no necesita el ancho de una URL.
                size: field.type === 'url' && isImageUrlField(field.config) ? 90 : defaultSizeForType(field.type),
                minSize: 80,
                maxSize: 800,
                meta: {
                    fieldId: field.id,
                    primary: field.is_primary,
                    // Fórmulas (A1): sólo las que el servidor compila a SQL.
                    sortable: !UNSORTABLE.includes(field.type) && (field.type !== 'formula' || field.formula?.sql === true),
                },
            }));

        // v0.1.252 — el ID va al final (antes primero y ancho): lo que se
        // escanea es el nombre, el número es referencia.
        return [
            ...dynamic,
            {
                id: 'id',
                header: __('ID'),
                accessorFn: (row) => row.id,
                cell: (ctx) => (
                    <span className="imcrm-font-mono imcrm-text-xs imcrm-text-muted-foreground">
                        #{String(ctx.getValue())}
                    </span>
                ),
                size: 70,
                minSize: 60,
                maxSize: 120,
                meta: { fieldId: null },
            },
            {
                id: 'updated_at',
                header: __('Actualizado'),
                accessorFn: (row) => row.updated_at,
                cell: (ctx) => {
                    const v = String(ctx.getValue() ?? '');
                    if (!v) return null;
                    return (
                        <span className="imcrm-text-xs imcrm-text-muted-foreground">
                            {formatDateTimeStr(v)}
                        </span>
                    );
                },
                size: 170,
                minSize: 130,
                maxSize: 260,
                meta: { fieldId: null },
            },
        ];
    }, [fields, listId, canEditRecords, guestEditable, expandedIds, storeRules, conditionReason]);

    // v0.1.511 (A18b) — «En el estado» justo después de la columna del estado.
    const tableColumns = useMemo<ColumnDef<RecordEntity>[]>(() => {
        if (statusSlug === null) return columns;
        const at = columns.findIndex((c) => c.id === statusSlug);
        const next = [...columns];
        next.splice(at < 0 ? next.length : at + 1, 0, statusTimeColumn());
        return next;
    }, [columns, statusSlug]);

    // Footer aggregations: pedimos sum/avg/count/min/max para todos
    // los fields visibles que son numéricos / fecha / checkbox / etc.
    // Solo si el caller pasó listSlug (caller controla si el footer
    // se necesita — algunos contextos como GroupedTableView lo
    // calculan aparte).
    const aggregatableFieldIds = useMemo(
        () => fields
            // v0.1.170 — rollup SÍ (el backend lo suma por su subconsulta);
            // lookup no (es una lista de valores); v0.1.286 — computed
            // numérico SÍ (se compila a SQL desde v0.1.229).
            .filter(footerIsAggregatable)
            .filter((f) => columnVisibility[f.slug] !== false)
            // v0.1.482 — sólo las columnas con un cálculo elegido en el pie: sin
            // ninguno no se consulta nada (antes se calculaban sumas, promedios
            // y únicos de TODAS las columnas en cada carga y cada filtro, para
            // no mostrarlos: ~0,7 s de base con 100 mil registros).
            .filter((f) => footerAggregates?.[f.slug] !== undefined)
            .map((f) => f.id),
        [fields, columnVisibility, footerAggregates],
    );
    const aggregates = useAggregates({
        listSlug,
        fieldIds: aggregatableFieldIds,
        filterTree,
        search,
    });

    // Las filas de los padres abiertos llevan sus hijos como `subRows`, que
    // es lo que TanStack expande — así las subtareas se pintan con TODAS las
    // columnas, sin duplicar el render de celdas.
    const dataWithSubRows = useMemo(
        () =>
            records.map((r) =>
                expandedIds.includes(r.id)
                    ? { ...r, subRows: childrenByParent[r.id] ?? [] }
                    : r,
            ),
        [records, expandedIds, childrenByParent],
    );

    // v0.1.209 — títulos de los vinculados: una query por columna relation.
    const relationRows = useMemo(
        () => [...records, ...Object.values(childrenByParent).flat()],
        [records, childrenByParent],
    );
    const relationTitles = useRelationTitlesForRows(fields, relationRows);

    // v0.1.252 — el estado del ARRASTRE se controla aquí y se evalúa en el
    // acto. TanStack calcula el ancho nuevo DENTRO del updater de
    // `setColumnSizingInfo`; con el estado interno, React lo evalúa recién en
    // el próximo render, así que cuando llegaba `onColumnSizingChange` el
    // ancho nuevo todavía no existía: arrastrar el borde no cambiaba nada y
    // al soltar quedaba 0 (que la vista guardaba). La agrupada no lo sufría.
    // Mientras se arrastra el asa de resize, el <th> no inicia un drag de columna.
    const resizingRef = useRef(false);
    const markResizing = (): void => {
        resizingRef.current = true;
        const clear = (): void => {
            resizingRef.current = false;
            window.removeEventListener('mouseup', clear, true);
        };
        window.addEventListener('mouseup', clear, true);
    };
    const sizingInfoRef = useRef<ColumnSizingInfoState>(EMPTY_SIZING_INFO);
    const [columnSizingInfo, setColumnSizingInfo] = useState<ColumnSizingInfoState>(EMPTY_SIZING_INFO);
    const columnSizingRef = useRef(columnSizing);
    columnSizingRef.current = columnSizing;

    const table = useReactTable({
        data: dataWithSubRows,
        columns: tableColumns,
        getCoreRowModel: getCoreRowModel(),
        getExpandedRowModel: getExpandedRowModel(),
        getSubRows: (row) => (row as RecordEntity & { subRows?: RecordEntity[] }).subRows,
        columnResizeMode: 'onChange',
        state: {
            columnVisibility,
            columnSizing,
            columnSizingInfo,
            columnOrder: effectiveColumnOrder,
            // Sólo tienen subfilas los padres abiertos, así que "todo
            // expandido" equivale a "los que el usuario abrió".
            expanded: true,
        },
        onColumnVisibilityChange: (updater) => {
            const next = typeof updater === 'function' ? updater(columnVisibility) : updater;
            onColumnVisibilityChange(next);
        },
        onColumnSizingInfoChange: (updater) => {
            const next = typeof updater === 'function' ? updater(sizingInfoRef.current) : updater;
            sizingInfoRef.current = next;
            setColumnSizingInfo(next);
        },
        onColumnSizingChange: (updater) => {
            const next = typeof updater === 'function' ? updater(columnSizingRef.current) : updater;
            columnSizingRef.current = next;
            onColumnSizingChange(next);
        },
        onColumnOrderChange: (updater) => {
            const next = typeof updater === 'function' ? updater(effectiveColumnOrder) : updater;
            onColumnOrderChange(next);
        },
    });

    // Virtualization (Fase 17.C — DEFERRED #1).
    //
    // Strategy: la `<table>` HTML se mantiene intacta para preservar
    // column resize, sticky, drag-and-drop y todas las features
    // existentes. `useVirtualizer` controla solo el subset de rows
    // a renderizar; las "no visibles" se reemplazan por dos <tr>
    // spacer (padding-top + padding-bottom) que mantienen la altura
    // total del scroll correcto.
    //
    // Activación: solo con `> 100` rows. Para listas chicas, render
    // tradicional (sin overhead del virtualizer).
    const tableContainerRef = useRef<HTMLDivElement>(null);
    const rows = table.getRowModel().rows;
    const VIRTUALIZATION_THRESHOLD = 100;
    
    // v0.1.253 — el scroll vertical es el del `<main>` (desde v0.1.70), no el
    // del wrapper de la tabla. v0.1.259 — la ventana sale del hook compartido
    // con la agrupada: el primer render ya es una ventana y, sin "Ajustar
    // texto", las filas no se miden una por una (forzaba un layout por fila).
    const windowed = useMainVirtualRows(tableContainerRef, rows.length, {
        density: density ?? (spreadsheet ? 'compact' : 'normal'),
        threshold: VIRTUALIZATION_THRESHOLD,
        // Buffer: filas extra arriba/abajo del viewport para que el scroll
        // fluido no muestre huecos blancos mientras pintan las nuevas.
        overscan: 12,
        measure: wrapText,
    });
    // v0.1.261 — desvanecido del borde derecho mientras haya columnas por ver.
    const overflowRight = useOverflowsRight(tableContainerRef, [rows.length > 0]);
    const virtualActive = windowed.active;
    const virtualRows = windowed.items;
    const { paddingTop, paddingBottom } = windowed;

    // v0.1.287 — la tabla como hoja de cálculo (ver grid/useGridController):
    // celda activa, rango, copiar/pegar, rellenar, borrar y deshacer. Las
    // celdas llevan `data-cell="fila:columna"` dentro del scroller del cuerpo.
    const visibleLeafColumns = table.getVisibleLeafColumns();
    const leafKey = visibleLeafColumns.map((c) => `${c.id}:${c.getSize()}`).join('|');
    const gridColumns = useMemo<GridColumnRef[]>(
        () =>
            visibleLeafColumns.map((c) => {
                const m = c.columnDef.meta as { fieldId: number | null } | undefined;
                const fid = m?.fieldId ?? null;
                return { id: c.id, field: fid !== null ? fieldsById.get(fid) ?? null : null };
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [leafKey, fieldsById],
    );
    const gridRows = useMemo(() => rows.map((r) => r.original), [rows]);

    // Columnas fijas: las primeras N visibles (por defecto, sólo la primera).
    // En pantallas angostas, si lo fijado taparía casi todo, sólo la primera.
    const containerWidth = useWidth(tableContainerRef);
    const frozen = useMemo(
        () => computeFrozen(visibleLeafColumns.map((c) => ({ id: c.id, width: c.getSize() })), frozenColumns ?? 1, containerWidth),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [leafKey, frozenColumns, containerWidth],
    );
    const showFrozenEdge = frozenColumns !== null && frozen.count > 0;

    const canManageFields = useCan(CAP.MANAGE_FIELDS);
    const titleField = useMemo(() => titleFieldOf(fields), [fields]);
    const grid = useGridController({
        containerRef: tableContainerRef,
        rows: gridRows,
        columns: gridColumns,
        listId,
        canEdit: canEditRecords,
        // v0.1.294 — pegar más filas de las que hay crea las que faltan, salvo
        // que debajo haya registros de otra página.
        canCreate: canCreateRecords,
        hasMoreRows: rowNumberOffset + records.length < (totalCount ?? 0),
        allFields: fields,
        canManageFields,
        recordTitle: (r) => {
            const v = titleField ? r.fields[titleField.slug] : null;
            return typeof v === 'string' && v.trim() !== '' ? v : `#${r.id}`;
        },
        locked:
            storeRules || managedLocks || readonlyIds
                ? (field, record) => {
                      // v0.1.383 — lo que escribe una sincronización de cobros tampoco se pega ni se rellena.
                      const managed = field ? managedReason(managedLocks, field.id) : null;
                      if (managed) return managed;
                      // C4 — ni lo que quien pega sólo puede ver.
                      const ro = field ? readonlyReason(readonlyIds, field.id) : null;
                      if (ro) return ro;
                      if (!storeRules) return null;
                      const a = storeAccessFor(storeRules, field, record);
                      return a?.access === 'locked' ? a.reason : null;
                  }
                : undefined,
        relationTitles,
        onOpenRow: onRowClick,
        scrollToIndex: windowed.scrollToIndex,
        headBottom: () => headScrollRef.current?.getBoundingClientRect().bottom ?? null,
        frozenCount: frozen.count,
        singleClickEdit,
    });

    const announce = useGridAnnounce(grid, gridRows, gridColumns);

    // Colores condicionales: se evalúan en el navegador con el evaluador
    // COMPARTIDO de condiciones (el mismo de las automatizaciones), con "hoy"
    // en el reloj de la empresa.
    const rulesInUse = useMemo(() => activeColorRules(colorRules, fieldsById), [colorRules, fieldsById]);
    const rowColors = useMemo(() => {
        const out = new Map<number, RowColors>();
        if (rulesInUse.length === 0) return out;
        const opts = { timeZone: getTenantTimeZone() };
        for (const r of gridRows) out.set(r.id, evaluateRowColors(rulesInUse, r, fieldsById, opts));
        return out;
    }, [rulesInUse, gridRows, fieldsById]);

    /**
     * Reordena `columnOrder` insertando `dragged` justo antes de
     * `target`. Si el `columnOrder` está vacío, lo derivamos del
     * orden actual de columnas (necesario para el primer drag — sin
     * esto, persistiríamos solo dos columnas y el resto quedaría al
     * principio en el orden default).
     */
    const reorderColumns = (dragged: string, target: string): void => {
        if (dragged === target) return;
        const currentOrder = effectiveColumnOrder.length > 0
            ? [...effectiveColumnOrder]
            : table.getAllLeafColumns().map((c) => c.id);
        const fromIdx = currentOrder.indexOf(dragged);
        const toIdx   = currentOrder.indexOf(target);
        if (fromIdx < 0 || toIdx < 0) return;
        currentOrder.splice(fromIdx, 1);
        // Si `dragged` estaba antes de `target`, los índices se
        // recalculan: insertamos en el `toIdx` original ajustado.
        const insertAt = fromIdx < toIdx ? toIdx - 1 : toIdx;
        currentOrder.splice(insertAt, 0, dragged);
        onColumnOrderChange(currentOrder);
    };

    // Sticky-left: las columnas fijas (v0.1.287 — "Fijar hasta esta columna";
    // sin elección, sólo la primera, como siempre) quedan clavadas a la
    // izquierda al scrollear en horizontal. La casilla NO es sticky: scrollea
    // con el resto (como ClickUp, la columna fija es la que ancla la fila).
    const stickyColumnId = frozen.left.size > 0 ? visibleLeafColumns[0]?.id ?? null : null;
    const stickyStyleFor = (columnId: string): React.CSSProperties | undefined => {
        const left = frozen.left.get(columnId);
        if (left === undefined) return undefined;
        return { position: 'sticky' as const, left, zIndex: 1 };
    };
    const frozenEdgeFor = (columnId: string): string | null =>
        showFrozenEdge && frozen.lastId === columnId ? FROZEN_EDGE_SHADOW : null;

    // v0.1.193 — la cabecera de columnas queda FIJA bajo la cabecera de la
    // página al scrollear (como ClickUp) con `position: sticky` NATIVO.
    // Para eso la tabla va PARTIDA: el `<thead>` vive en su propia tabla
    // dentro de un wrapper sticky (fuera del scroller horizontal — sticky
    // se pega al scroll container más cercano, y el wrapper `overflow-x-
    // auto` lo es aunque no scrollee en vertical) y el cuerpo en el
    // scroller de siempre; las dos tablas comparten `<colgroup>`, ancho y
    // `table-layout: fixed`, así las columnas coinciden, y el wrapper de
    // la cabecera (overflow hidden) copia el scrollLeft del cuerpo.
    const stickyTop = usePageStickyTop();
    const [headSentinelEl, setHeadSentinelEl] = useState<HTMLDivElement | null>(null);
    const headScrollRef = useRef<HTMLDivElement>(null);
    const headStuck = useStuckSentinel(headSentinelEl, stickyTop);
    // v0.1.194 — cuerpo, cabecera y barra espejo son miembros de UN grupo
    // de sincronía con supresión de eco (ver hscrollGroup.ts): el scroll
    // táctil ya no pelea contra las copias que él mismo dispara.
    const hScrollGroup = useMemo(() => createHScrollGroup(), []);
    useEffect(() => {
        const body = tableContainerRef.current;
        const head = headScrollRef.current;
        const offs = [body ? hScrollGroup.add(body) : null, head ? hScrollGroup.add(head) : null];
        return () => offs.forEach((off) => off?.());
    }, [hScrollGroup]);

    const tableClassName = cn(
        'imcrm-records-table imcrm-w-full imcrm-text-sm',
        // Manda sobre los chips de select/multi_select (globals.css).
        wrapText && 'imcrm-wrap-cells',
        spreadsheet && 'imcrm-records-grid',
        `imcrm-density-${density ?? (spreadsheet ? 'compact' : 'normal')}`,
        `imcrm-fontsize-${fontSize ?? (spreadsheet ? 'sm' : 'md')}`,
    );
    // `width: 100%` + `minWidth: totalSize`: la tabla llena el contenedor
    // (las columnas estiran proporcionalmente, sin vacío a la derecha) y
    // conserva el scroll horizontal cuando la suma de anchos supera el
    // viewport.
    const tableStyle: React.CSSProperties = {
        tableLayout: 'fixed',
        width: '100%',
        // 28 = la columna de la casilla (va en el colgroup, no en TanStack).
        minWidth: tableMinWidth(28 + table.getCenterTotalSize(), Boolean(onAddColumn)),
    };
    // v0.1.142 — `table-layout: fixed` + `width: 100%` reparte el espacio
    // sobrante ENTRE TODAS las columnas, así que la de la casilla se
    // estiraba a ~44px por más que se le pidieran 32 (reporte del usuario,
    // con el inspector abierto). Con un `<colgroup>` la casilla queda
    // clavada en 32px y el sobrante se lo lleva la última columna, que es
    // la vacía del "+". Se rinde en las DOS tablas (cabecera y cuerpo).
    const colGroup = (
        <colgroup>
            <col style={{ width: 28 }} />
            {table.getVisibleLeafColumns().map((col) => (
                <col key={col.id} style={{ width: col.getSize() }} />
            ))}
            {onAddColumn && <col />}
        </colgroup>
    );

    // IDs visibles: alimenta el batch fetch de recurrencias para la
    // página actual de records. UNA sola query reemplaza el N+1 que
    // pegaban las celdas de fecha individuales antes.
    const visibleRecordIds = useMemo(() => records.map((r) => r.id), [records]);

    return (
      <RecurrencesBatchProvider listId={listId} recordIds={visibleRecordIds}>
       <RecordUpdaterProvider listId={listId}>
       <WrapTextContext.Provider value={wrapText}>
       <RelationTitlesContext.Provider value={relationTitles}>
        <div
            // Región de la tabla: la cabecera sticky se pega mientras esta
            // caja siga en pantalla y se va con ella al terminar.
            className="imcrm-relative"
            role="region"
            aria-label={__('Tabla de registros')}
        >
            <div ref={setHeadSentinelEl} aria-hidden className="imcrm-h-px imcrm--mb-px" />
            <RightEdgeFade show={overflowRight} />
            <div
                data-testid="imcrm-table-head"
                className={cn(
                    'imcrm-sticky imcrm-z-20 imcrm-bg-background',
                    headStuck && 'imcrm-shadow-[0_2px_4px_-1px_rgba(0,0,0,0.08)]',
                )}
                style={{ top: stickyTop }}
            >
            {/* Scrollable a propósito (con la barra nativa oculta): en
                táctil se puede arrastrar la cabecera pegada para mover las
                columnas, no sólo el cuerpo. */}
            <div
                ref={headScrollRef}
                className="imcrm-overflow-x-auto imcrm-overflow-y-hidden imcrm-native-hscroll-hidden"
                // Pista al navegador para que el scroll de la cabecera sea
                // compuesto (capa propia) y no un repintado de la tabla en
                // cada cuadro: un `overflow: hidden` movido por JS NO se
                // compone en móvil, y eso se veía como cuadros pegados.
                style={{ willChange: 'scroll-position' }}
            >
            <table className={tableClassName} style={tableStyle} aria-label={__('Columnas')}>
                {colGroup}
                <thead>
                    {table.getHeaderGroups().map((hg) => (
                        <tr key={hg.id} className="imcrm-group/head">
                            <th
                                scope="col"
                                className="imcrm-w-7 imcrm-px-1.5 imcrm-py-2"
                            >
                                <input
                                    type="checkbox"
                                    checked={allVisibleSelected}
                                    ref={(el) => {
                                        if (el) el.indeterminate = someVisibleSelected;
                                    }}
                                    onChange={toggleAll}
                                    className={cn(
                                        'imcrm-h-3.5 imcrm-w-3.5 imcrm-cursor-pointer imcrm-rounded-[3px] imcrm-border-input imcrm-accent-primary imcrm-transition-opacity',
                                        allVisibleSelected || someVisibleSelected
                                            ? 'imcrm-opacity-100'
                                            : 'imcrm-opacity-0 group-hover/head:imcrm-opacity-100 focus-visible:imcrm-opacity-100 [@media(hover:none)]:imcrm-opacity-60',
                                    )}
                                    aria-label={__('Seleccionar todos')}
                                />
                            </th>
                            {hg.headers.map((h) => {
                                const meta = h.column.columnDef.meta as
                                    | { fieldId: number | null; primary?: boolean; sortable?: boolean }
                                    | undefined;
                                const fieldId = meta?.fieldId ?? null;
                                const sortable = meta?.sortable !== false;
                                const isPrimary = meta?.primary ?? false;
                                const sortIndex = fieldId !== null
                                    ? sort.findIndex((s) => s.field_id === fieldId)
                                    : -1;
                                const sortDir = sortIndex >= 0 ? sort[sortIndex]?.dir : null;
                                const ariaSort: 'ascending' | 'descending' | 'none' =
                                    sortDir === 'asc' ? 'ascending' : sortDir === 'desc' ? 'descending' : 'none';
                                // ID y updated_at no son re-orderables — los demás (los
                                // de campos del usuario) sí.
                                const isDraggable = fieldId !== null;
                                const isDragOver = overColId === h.id && draggingColId !== h.id;

                                const stickyStyle = stickyStyleFor(h.id);
                                return (
                                    <th
                                        key={h.id}
                                        scope="col"
                                        aria-sort={fieldId !== null ? ariaSort : undefined}
                                        style={{
                                            width: h.getSize(),
                                            ...(stickyStyle ?? {}),
                                            ...(frozenEdgeFor(h.id) ? { boxShadow: frozenEdgeFor(h.id)! } : {}),
                                        }}
                                        draggable={isDraggable}
                                        onDragStart={isDraggable ? (e) => {
                                            // v0.1.252 — si el mousedown fue en el ASA de
                                            // resize, el <th> draggable igual arrancaba un
                                            // drag HTML5 (el dragstart lo dispara el <th>, no
                                            // el asa) y se tragaba los mousemove: arrastrar el
                                            // borde no cambiaba el ancho.
                                            if (resizingRef.current) {
                                                e.preventDefault();
                                                return;
                                            }
                                            setDraggingColId(h.id);
                                            // Algunos navegadores (Firefox) requieren
                                            // setData para iniciar el drag.
                                            e.dataTransfer.effectAllowed = 'move';
                                            e.dataTransfer.setData('text/plain', h.id);
                                        } : undefined}
                                        onDragEnd={() => {
                                            setDraggingColId(null);
                                            setOverColId(null);
                                        }}
                                        onDragOver={isDraggable ? (e) => {
                                            if (draggingColId === null || draggingColId === h.id) return;
                                            e.preventDefault();
                                            e.dataTransfer.dropEffect = 'move';
                                            if (overColId !== h.id) setOverColId(h.id);
                                        } : undefined}
                                        onDrop={isDraggable ? (e) => {
                                            e.preventDefault();
                                            if (draggingColId !== null) {
                                                reorderColumns(draggingColId, h.id);
                                            }
                                            setDraggingColId(null);
                                            setOverColId(null);
                                        } : undefined}
                                        // Click DERECHO sobre el header = abrir el menú
                                        // contextual de la columna (además del chevron).
                                        onContextMenu={
                                            fieldId !== null
                                                ? (e) => {
                                                    const btn = e.currentTarget.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement | null;
                                                    if (!btn) return;
                                                    e.preventDefault();
                                                    // Radix DropdownMenu abre en pointerdown (no en click).
                                                    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
                                                }
                                                : undefined
                                        }
                                        className={cn(
                                            // `px-2` como las celdas: el título queda justo
                                            // encima de sus valores.
                                            'imcrm-group/th imcrm-relative imcrm-whitespace-nowrap imcrm-px-2 imcrm-py-2 imcrm-text-left imcrm-text-[12px] imcrm-font-medium imcrm-text-muted-foreground',
                                            // Sticky cells necesitan bg sólido para
                                            // tapar las celdas que pasan por detrás
                                            // horizontalmente al scrollear.
                                            stickyStyle && 'imcrm-bg-background',
                                            isDragOver && 'imcrm-bg-primary/10',
                                            draggingColId === h.id && 'imcrm-opacity-50',
                                        )}
                                    >
                                        <div className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1">
                                            {isDraggable && (
                                                <span
                                                    className="imcrm-absolute imcrm--left-0.5 imcrm-top-1/2 imcrm--translate-y-1/2 imcrm-cursor-grab imcrm-text-muted-foreground imcrm-opacity-0 imcrm-transition-opacity group-hover/th:imcrm-opacity-100 active:imcrm-cursor-grabbing"
                                                    aria-hidden
                                                    title={__('Arrastra para reordenar')}
                                                >
                                                    <GripVertical className="imcrm-h-3 imcrm-w-2.5" />
                                                </span>
                                            )}
                                            {fieldId !== null ? (
                                                <button
                                                    type="button"
                                                    onClick={(e) => sortable && onSortChange(fieldId, e.shiftKey)}
                                                    className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded hover:imcrm-text-foreground"
                                                >
                                                    {isPrimary && (
                                                        <KeyRound className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-text-primary" aria-hidden="true" />
                                                    )}
                                                    <span className="imcrm-truncate">
                                                        {h.isPlaceholder
                                                            ? null
                                                            : flexRender(h.column.columnDef.header, h.getContext())}
                                                    </span>
                                                    <StoreColumnBadge fieldId={fieldId} />
                                                    {sortable && <SortIndicator dir={sortDir ?? null} index={sortIndex} multiCount={sort.length} />}
                                                </button>
                                            ) : h.isPlaceholder ? null : (
                                                flexRender(h.column.columnDef.header, h.getContext())
                                            )}
                                            {fieldId !== null
                                                && fieldsById.has(fieldId) && (
                                                <FieldHeaderMenu
                                                    listId={listId}
                                                    listSlug={listSlug}
                                                    field={fieldsById.get(fieldId)!}
                                                    fields={fields}
                                                    onEdit={onEditField}
                                                    // El click en el header CICLA (asc→desc→sin
                                                    // orden); el menú pide una dirección concreta,
                                                    // así que va por su propio handler.
                                                    onSort={onSortSet && sortable ? (f, dir) => onSortSet(f.id, dir) : undefined}
                                                    // OJO: el id de columna de TanStack es el
                                                    // SLUG del campo, no `field_{id}` (que es el
                                                    // formato del sort del backend).
                                                    onHide={(f) =>
                                                        onColumnVisibilityChange({
                                                            ...columnVisibility,
                                                            [f.slug]: false,
                                                        })
                                                    }
                                                    onCalculate={onFooterAggregatesChange
                                                        ? (f) => setCalcRequest({ columnId: f.slug, n: Date.now() })
                                                        : undefined}
                                                    onReorderColumns={(ids) => {
                                                        const slugById = new Map(fields.map((f) => [f.id, f.slug]));
                                                        onColumnOrderChange(
                                                            ids
                                                                .map((id) => slugById.get(id))
                                                                .filter((slug): slug is string => slug !== undefined),
                                                        );
                                                    }}
                                                    onFreeze={onFrozenColumnsChange
                                                        ? () => onFrozenColumnsChange(Math.max(1, visibleLeafColumns.findIndex((c) => c.id === h.id) + 1))
                                                        : undefined}
                                                    onUnfreeze={onFrozenColumnsChange && frozenColumns !== null
                                                        ? () => onFrozenColumnsChange(null)
                                                        : undefined}
                                                    onColor={onColorColumn}
                                                />
                                            )}
                                        </div>
                                        {/* Asa de resize al borde derecho del
                                            <th>. v0.1.137 — sólo aparece al
                                            pasar el mouse por la cabecera: en
                                            reposo se leía como un BORDE de
                                            columna (el header de ClickUp no
                                            tiene separadores) y era justo lo
                                            que el usuario venía marcando. */}
                                        {h.column.getCanResize() && (
                                            <div
                                                onMouseDown={(e) => {
                                                    // Al iniciar resize, prevenir que el
                                                    // mousedown burbujee al draggable=<th>
                                                    // (sino el browser inicia un drag de
                                                    // columna en lugar del resize).
                                                    e.stopPropagation();
                                                    markResizing();
                                                    h.getResizeHandler()(e);
                                                }}
                                                onTouchStart={h.getResizeHandler()}
                                                onClick={(e) => e.stopPropagation()}
                                                draggable={false}
                                                onDragStart={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                }}
                                                className={cn(
                                                    'imcrm-absolute imcrm-right-0 imcrm-top-0 imcrm-h-full imcrm-w-1 imcrm-cursor-col-resize imcrm-select-none imcrm-touch-none imcrm-z-20',
                                                    'imcrm-bg-transparent group-hover/th:imcrm-bg-border hover:imcrm-bg-primary/60',
                                                    h.column.getIsResizing() && 'imcrm-bg-primary imcrm-w-[2px]',
                                                )}
                                                aria-hidden
                                            />
                                        )}
                                    </th>
                                );
                            })}
                            {/* v0.1.261 — columna de relleno invisible: toma el ancho
                                que sobra (si no sobra, mide 0). El "+" flota encima. */}
                            {onAddColumn && <th aria-hidden className="imcrm-p-0" />}
                        </tr>
                    ))}
                </thead>
            </table>
            </div>
            {onAddColumn && <FloatingAddColumn onClick={onAddColumn} />}
            </div>
            <div
                // Solo scroll HORIZONTAL aquí adentro (columnas anchas). El
                // vertical es el de la PÁGINA (main del shell) — la tabla
                // crece a su alto natural; el usuario pidió explícitamente
                // una sola barra al borde derecho de la ventana, sin scroll
                // interno de la tabla.
                // Sin card chrome (border/rounded/shadow/bg-card): la tabla
                // va plana sobre el canvas, estilo ClickUp — solo hairlines.
                ref={tableContainerRef}
                className="imcrm-overflow-x-auto imcrm-native-hscroll-hidden focus-visible:imcrm-outline-none"
                aria-label={__('Registros de la lista')}
                aria-rowcount={Math.max(totalCount ?? 0, rowNumberOffset + rows.length)}
                {...announce.gridProps}
                {...grid.containerProps}
            >
            {announce.texts}
            <GridEditContext.Provider value={grid.editStore}>
            <table role="presentation" className={tableClassName} style={tableStyle} data-tour="records-table">
                {colGroup}
                <tbody>
                    {rows.length > 0 && (
                        <>
                            {paddingTop > 0 && (
                                <tr aria-hidden style={{ height: `${paddingTop}px` }}>
                                    <td colSpan={tableColumns.length + 1} />
                                </tr>
                            )}
                            {(virtualActive
                                ? virtualRows.map((vi) => rows[vi.index]!)
                                : rows
                            ).map((row, visualIndex) => {
                            const isSelected = selectedSet.has(row.original.id);
                            const rowIndex = virtualActive ? (virtualRows[visualIndex]?.index ?? visualIndex) : visualIndex;
                            const colors = rowColors.get(row.original.id);
                            // Numeración continua entre páginas; con
                            // virtualización el índice real es el de la fila.
                            const rowNumber = rowNumberOffset
                                + (virtualActive
                                    ? virtualRows[visualIndex]?.index ?? visualIndex
                                    : visualIndex) + 1;
                            return (
                                <tr
                                    key={row.id}
                                    role="row"
                                    aria-rowindex={rowNumber}
                                    aria-selected={isSelected || undefined}
                                    data-index={virtualActive ? virtualRows[visualIndex]?.index : undefined}
                                    ref={virtualActive ? windowed.measureElement : undefined}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        const cell = grid.openContextMenu(e);
                                        setRowMenu({ record: row.original, x: e.clientX, y: e.clientY, cell });
                                    }}
                                    style={rowTintStyle(colors?.row ?? null)}
                                    className={cn(
                                        // Sin `transition-colors` aquí — daba lag
                                        // perceptible en hover (200ms de wait con
                                        // duration-100 antes de la primera frame).
                                        // Hover bg debe ser instantáneo.
                                        'imcrm-group/row',
                                        colors?.row && 'imcrm-tinted-row',
                                        isSelected
                                            ? 'imcrm-bg-primary/5'
                                            : 'hover:imcrm-bg-muted/40',
                                    )}
                                >
                                    <td
                                        role="gridcell"
                                        // v0.1.140 — w-8/px-2 (antes w-10/px-3): entre la
                                        // casilla, el chevron y el nombre había ~72px de
                                        // aire y la columna arrancaba muy adentro.
                                        className="imcrm-w-7 imcrm-px-1.5 imcrm-py-2.5 imcrm-align-middle"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                      {/* `flex` en la celda: un input inline se apoya en la
                                          línea base y quedaba ~2px sobre el centro. */}
                                      <span className="imcrm-relative imcrm-flex imcrm-h-4 imcrm-w-4 imcrm-items-center imcrm-justify-center">
                                        {/* Hoja de cálculo: el número de fila
                                            ocupa el lugar de la casilla y le
                                            cede el paso al pasar el mouse
                                            (igual que ClickUp). */}
                                        {spreadsheet && !isSelected && selectedIds.length === 0 && (
                                            <span
                                                aria-hidden
                                                className="imcrm-pointer-events-none imcrm-absolute imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground group-hover/row:imcrm-opacity-0"
                                            >
                                                {rowNumber}
                                            </span>
                                        )}
                                        <input
                                            type="checkbox"
                                            checked={isSelected}
                                            onChange={() => toggleOne(row.original.id)}
                                            // v0.1.131 — la casilla sólo aparece al pasar
                                            // el mouse por la fila (estilo ClickUp). Si la
                                            // fila está marcada, o hay una selección en
                                            // curso, queda visible: escondérsela a alguien
                                            // que está seleccionando es sacarle la forma de
                                            // desmarcar.
                                            className={cn(
                                                'imcrm-h-3.5 imcrm-w-3.5 imcrm-cursor-pointer imcrm-rounded-[3px] imcrm-border-input imcrm-accent-primary imcrm-transition-opacity',
                                                isSelected || selectedIds.length > 0
                                                    ? 'imcrm-opacity-100'
                                                    : // En pantallas táctiles no hay «pasar el mouse»: se ve siempre, suave.
                                                      cn('imcrm-opacity-0 group-hover/row:imcrm-opacity-100 focus-visible:imcrm-opacity-100', !spreadsheet && '[@media(hover:none)]:imcrm-opacity-60'),
                                            )}
                                            aria-label={sprintf(
                                                /* translators: %d: record ID */
                                                __('Seleccionar registro %d'),
                                                row.original.id,
                                            )}
                                        />
                                      </span>
                                    </td>
                                    {row.getVisibleCells().map((cell, cellIndex) => {
                                        // El "ID" (primera celda dinámica) actúa como zona de drawer:
                                        // click ahí abre el drawer.
                                        const isOpenerCell = cellIndex === 0;
                                        const cellSticky = stickyStyleFor(cell.column.id);
                                        const shadows = grid.cellShadows(rowIndex, cellIndex);
                                        const mark = grid.cellMark(rowIndex, cellIndex);
                                        if (mark?.error) shadows.unshift(ERROR_CELL_SHADOW);
                                        const edge = frozenEdgeFor(cell.column.id);
                                        if (edge) shadows.push(edge);
                                        const cellFieldId = (cell.column.columnDef.meta as { fieldId: number | null } | undefined)?.fieldId ?? null;
                                        const cellColor = cellFieldId !== null ? colors?.cells.get(cellFieldId) : undefined;
                                        const hasHandle = grid.hasFillHandle(rowIndex, cellIndex);
                                        const isActive = grid.active?.row === rowIndex && grid.active.col === cellIndex;
                                        return (
                                            <td
                                                key={cell.id}
                                                role={isOpenerCell ? 'rowheader' : 'gridcell'}
                                                {...announce.cellAria(rowIndex, cellIndex)}
                                                data-cell={`${rowIndex}:${cellIndex}`}
                                                data-active={isActive ? 'true' : undefined}
                                                data-tour={isOpenerCell && rowIndex === 0 && onRowClick ? 'records-row' : undefined}
                                                style={{
                                                    width: cell.column.getSize(),
                                                    maxWidth: cell.column.getSize(),
                                                    ...(cellSticky ?? {}),
                                                    ...(shadows.length > 0 ? { boxShadow: shadows.join(', ') } : {}),
                                                    ...cellTintStyle(cellColor),
                                                }}
                                                className={cn(
                                                    // `overflow-hidden` + `width/maxWidth` cortan el
                                                    // desbordamiento visual de cells largas (long_text,
                                                    // multi_select con muchas opciones). El truncate
                                                    // con elipsis va dentro de `EditableCell` para que
                                                    // afecte solo al modo lectura — el editor inline
                                                    // necesita escaparse del clip cuando el user clickea.
                                                    'imcrm-overflow-hidden imcrm-px-2 imcrm-py-2.5',
                                                    wrapText ? 'imcrm-align-top' : 'imcrm-align-middle',
                                                    cellSticky && (isSelected ? 'imcrm-sticky-cell imcrm-sticky-cell-selected' : 'imcrm-sticky-cell'),
                                                    (hasHandle || mark?.cut) && !cellSticky && 'imcrm-relative',
                                                    cellColor && 'imcrm-tinted-cell',
                                                    isOpenerCell && onRowClick && 'imcrm-cursor-pointer imcrm-font-medium',
                                                )}
                                                title={mark?.error}
                                                onClick={
                                                    isOpenerCell && onRowClick
                                                        ? () => onRowClick(row.original)
                                                        : undefined
                                                }
                                            >
                                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                <CellMarkOverlay mark={mark} />
                                                {hasHandle && (
                                                    <span
                                                        data-fill-handle
                                                        aria-hidden
                                                        className="imcrm-fill-handle"
                                                        title={__('Arrastra para rellenar hacia abajo')}
                                                        onMouseDown={grid.onFillHandleMouseDown}
                                                    />
                                                )}
                                            </td>
                                        );
                                    })}
                                    {onAddColumn && (
                                        <td aria-hidden className="imcrm-p-0" />
                                    )}
                                </tr>
                            );
                        })}
                            {paddingBottom > 0 && (
                                <tr aria-hidden style={{ height: `${paddingBottom}px` }}>
                                    <td colSpan={tableColumns.length + 1} />
                                </tr>
                            )}
                        </>
                    )}
                </tbody>
                {/* Footer unificado (estilo ClickUp): UNA sola fila con
                    "+ Agregar tarea" en la primera columna dinámica y
                    Calcular dropdown en las demás. Las cells de Calcular
                    están invisibles por default y solo aparecen on hover
                    de la fila (vía `group/footer`). El bg matchea el body
                    — sin separador visual entre contenido y footer. */}
                {rows.length > 0 && (onAddRecord || onFooterAggregatesChange) && (
                    <tfoot className="imcrm-group/footer">
                        <tr>
                            <td className="imcrm-w-7" />
                            {table.getVisibleLeafColumns().map((col) => {
                                const meta = col.columnDef.meta as
                                    | { fieldId: number | null; primary?: boolean }
                                    | undefined;
                                const fieldId = meta?.fieldId ?? null;
                                const field: FieldEntity | null = fieldId !== null
                                    ? (fields.find((f) => f.id === fieldId) ?? null)
                                    : null;
                                const cellSticky = stickyStyleFor(col.id);
                                const isFirstDynamic = col.id === stickyColumnId;

                                // Primera columna dinámica: "+ Agregar
                                // tarea" (en lugar de Calcular).
                                if (isFirstDynamic && onAddRecord) {
                                    return (
                                        <td
                                            key={col.id}
                                            style={{
                                                width: col.getSize(),
                                                maxWidth: col.getSize(),
                                                ...(cellSticky ?? {}),
                                                ...(frozenEdgeFor(col.id) ? { boxShadow: frozenEdgeFor(col.id)! } : {}),
                                            }}
                                            className={cn(
                                                'imcrm-overflow-hidden imcrm-px-1 imcrm-py-1 imcrm-align-middle',
                                                cellSticky && 'imcrm-bg-background',
                                            )}
                                        >
                                            <button
                                                type="button"
                                                onClick={onAddRecord}
                                                className="imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded imcrm-px-1.5 imcrm-py-1 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-bg-muted/40 hover:imcrm-text-foreground"
                                            >
                                                <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                                                {__('Agregar registro')}
                                            </button>
                                        </td>
                                    );
                                }

                                // Resto: Calcular dropdown si aplica.
                                if (! onFooterAggregatesChange) {
                                    return (
                                        <td
                                            key={col.id}
                                            style={{
                                                width: col.getSize(),
                                                maxWidth: col.getSize(),
                                                ...(cellSticky ?? {}),
                                            }}
                                            className={cn(cellSticky && 'imcrm-bg-background')}
                                        />
                                    );
                                }
                                const agg = field !== null && aggregates.data
                                    ? aggregates.data.totals[field.slug]
                                    : undefined;
                                const kind = (footerAggregates ?? {})[col.id] as AggregateKind | undefined;
                                return (
                                    <td
                                        key={col.id}
                                        style={{
                                            width: col.getSize(),
                                            maxWidth: col.getSize(),
                                            ...(cellSticky ?? {}),
                                        }}
                                        className={cn(
                                            'imcrm-overflow-hidden imcrm-px-1 imcrm-py-1 imcrm-align-middle',
                                            cellSticky && 'imcrm-bg-background',
                                        )}
                                    >
                                        <FooterAggregateCell
                                            field={field}
                                            totalCount={totalCount ?? 0}
                                            agg={agg}
                                            kind={kind}
                                            openSignal={
                                                calcRequest?.columnId === col.id ? calcRequest.n : undefined
                                            }
                                            onChange={(nextKind) => {
                                                const next = { ...(footerAggregates ?? {}) };
                                                if (nextKind === undefined) {
                                                    delete next[col.id];
                                                } else {
                                                    next[col.id] = nextKind;
                                                }
                                                onFooterAggregatesChange(next);
                                            }}
                                        />
                                    </td>
                                );
                            })}
                            {onAddColumn && (
                                        <td aria-hidden className="imcrm-p-0" />
                                    )}
                        </tr>
                    </tfoot>
                )}
            </table>
            </GridEditContext.Provider>
            </div>
            {/* v0.1.525 — FUERA del scroller: dentro de la tabla se centraba en el
                ancho de todas las columnas y quedaba fuera de la pantalla. */}
            {rows.length === 0 && <RecordsEmpty onAddRecord={onAddRecord} />}
        </div>
        {/* Scrollbar horizontal fija al fondo del viewport (estilo
            ClickUp) — la nativa del wrapper queda al fondo de la tabla,
            invisible en listas largas. */}
        <StickyHScrollbar targetRef={tableContainerRef} group={hScrollGroup} />
        {expandedIds.map((id) => (
            <SubtaskFetcher
                key={id}
                listId={listId}
                parentId={id}
                onLoaded={(rows) => setChildrenByParent((prev) => ({ ...prev, [id]: rows }))}
            />
        ))}

        <RecordRowMenu
            target={rowMenu}
            onClose={() => setRowMenu(null)}
            listId={listId}
            listSlug={listSlug ?? ''}
            fields={fields}
            onOpen={(r) => {
                setRowMenu(null);
                onRowClick?.(r);
            }}
            onAddColumn={onAddColumn}
            onCreateSubtask={onCreateSubtask}
            canCreate={canCreateRecords}
            canDelete={canDeleteRecords}
            cellActions={grid.menu}
        />
        <GridOverlays grid={grid} />
       </RelationTitlesContext.Provider>
       </WrapTextContext.Provider>
       </RecordUpdaterProvider>
      </RecurrencesBatchProvider>
    );
}


/**
 * Anchura inicial razonable según el tipo del campo. El usuario puede
 * resizear manualmente; estas son solo defaults antes del primer drag.
 */
function defaultSizeForType(type: string): number {
    switch (type) {
        case 'checkbox':
            return 90;
        case 'number':
        case 'currency':
            return 120;
        case 'date':
            return 130;
        case 'datetime':
            return 170;
        case 'select':
            return 140;
        case 'multi_select':
            return 200;
        case 'email':
        case 'url':
            return 220;
        case 'long_text':
            return 280;
        case 'button':
            return 170;
        default:
            return 180;
    }
}

export { renderCellValue };

/**
 * v0.1.511 (A18b) — Columna «En el estado»: cuánto lleva cada registro en su
 * estado actual (el último cambio del campo de estado, o desde que se creó).
 * La fecha exacta va en el título.
 */
function statusTimeColumn(): ColumnDef<RecordEntity> {
    return {
        id: 'status_since',
        header: __('En el estado'),
        accessorFn: (row) => row.status_since,
        cell: (ctx) => {
            const v = ctx.getValue();
            if (typeof v !== 'string') return null;
            const at = new Date(v).getTime();
            if (Number.isNaN(at)) return null;
            return (
                <span
                    className="imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground"
                    title={sprintf(__('En este estado desde %s'), formatDateTimeStr(v))}
                >
                    {formatElapsed(Date.now() - at)}
                </span>
            );
        },
        size: 120,
        minSize: 90,
        maxSize: 200,
        enableSorting: false,
        meta: { fieldId: null },
    };
}
