import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';

import type { AggregatesResponse } from '@/hooks/useAggregates';
import { useEventCallback } from '@/hooks/useEventCallback';
import { useGuestEditableRows } from '@/hooks/useGuests';
import { RecurrencesBatchProvider } from '@/hooks/useRecurrences';
import { useRelationTitlesForRows } from '@/hooks/useRelationTitles';
import { makeConditionReasons } from '@/lib/fieldVisibility';
import { __ } from '@/lib/i18n';
import { CAP, useCan, useCanAny } from '@/lib/permissions';
import { titleFieldOf } from '@/lib/recordTitle';
import { getTenantTimeZone } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

import { readonlyReason, useReadonlyFieldIds } from '../fieldAccess';
import { managedReason, useManagedFields } from '../managedFields';
import { RecordRowMenu, type RowMenuTarget } from '../RecordRowMenu';
import type { ActiveSort } from '../recordsState';
import { RelationTitlesContext } from '../relationTitlesContext';
import { storeAccessFor, useStoreRules } from '../storeRules';
import { FloatingAddColumn, RightEdgeFade, useOverflowsRight } from '../views/FloatingAddColumn';
import { evaluateRowColors, type RowColors } from './colorRules';
import { GridEditContext } from './editStore';
import { useGridAnnounce } from './gridAnnounce';
import { GridBody, type GridBodyRow } from './GridBody';
import { GridFoot } from './GridFoot';
import { GridHead } from './GridHead';
import { GridOverlays } from './GridOverlays';
import { GridPrint } from './GridPrint';
import type { GridActions, GridLook } from './GridRow';
import { useGridController } from './useGridController';
import type { GridFrame } from './useGridFrame';

interface RecordsGridProps {
    frame: GridFrame;
    rows: readonly GridBodyRow[];
    /** Nombre de la tabla para el lector de pantalla. */
    label: string;
    /** Línea (px) bajo la que se pega la cabecera de columnas. */
    top: number;
    /** La cabecera está pegada: lleva sombra. */
    stuck?: boolean;
    /** Cuántas filas hay en total (dibujadas o no) y cuántas quedan antes. */
    rowCount: number;
    numberOffset?: number;
    /** Hay más registros después de estas filas (otra página). */
    hasMoreRows: boolean;
    /** Por qué aquí no se crean filas al pegar; sin motivo, se crean. */
    noCreateReason?: string;
    selected: ReadonlySet<number>;
    onSelectionChange: (ids: number[]) => void;
    selectAllLabel: string;
    expandedIds: readonly number[];
    onToggleSubtasks: (id: number) => void;
    onOpen?: (record: RecordEntity) => void;
    onAddRecord?: () => void;
    onAddColumn?: () => void;
    onCreateSubtask?: (record: RecordEntity) => void;
    sort: readonly ActiveSort[];
    onSortChange?: (fieldId: number, multi: boolean) => void;
    onSortSet?: (fieldId: number, dir: 'asc' | 'desc') => void;
    kinds?: Record<string, string>;
    onKindsChange?: (next: Record<string, string>) => void;
    totals: AggregatesResponse['totals'] | undefined;
    totalCount: number;
    singleClickEdit: boolean;
    /** Con más filas que esto se dibujan sólo las que se ven. */
    threshold: number;
    overscan: number;
    /** El scroller del cuerpo (lo mide la barra horizontal del fondo). */
    bodyRef?: RefObject<HTMLDivElement>;
    onBodyMount?: (el: HTMLDivElement) => () => void;
    /** Avisa mientras alguien la usa (foco, edición, menú): no conviene desmontarla. */
    onEngagedChange?: (engaged: boolean) => void;
}

/**
 * La tabla de registros como hoja de cálculo: la usan la vista de tabla y cada
 * grupo de la agrupada. Cabecera, cuerpo y pie están memoizados por separado:
 * elegir una fila, abrir un menú o moverse con el teclado vuelve a dibujar sólo
 * lo que cambia.
 *
 * v0.1.193 — va PARTIDA en dos tablas: la cabecera, en su propio contenedor
 * `position: sticky` (dentro del que se desplaza en horizontal no podría
 * pegarse a la página), y el cuerpo. Comparten `<colgroup>` y ancho, y un
 * `HScrollGroup` las mantiene alineadas.
 */
export const RecordsGrid = memo(function RecordsGrid({
    frame, rows, label, top, stuck = false, rowCount, numberOffset = 0, hasMoreRows, noCreateReason, selected, onSelectionChange, selectAllLabel,
    expandedIds, onToggleSubtasks, onOpen, onAddRecord, onAddColumn, onCreateSubtask, sort, onSortChange, onSortSet, kinds, onKindsChange, totals, totalCount,
    singleClickEdit, threshold, overscan, bodyRef: outerBodyRef, onBodyMount, onEngagedChange,
}: RecordsGridProps): JSX.Element {
    const { listId, fields, columns, win, frozen, rules, fieldsById, hscroll } = frame;
    const ownBodyRef = useRef<HTMLDivElement>(null);
    const bodyRef = outerBodyRef ?? ownBodyRef;
    const headRef = useRef<HTMLDivElement>(null);
    const scrollToRef = useRef<(index: number) => void>(() => undefined);

    // El backend rechaza un cambio sin permiso; aquí directamente no se ofrece.
    const canEditByCaps = useCanAny(CAP.EDIT_RECORDS, CAP.EDIT_OWN_RECORDS);
    // C3 — un invitado edita sólo las filas compartidas en «Puede editar».
    const guestEditable = useGuestEditableRows(listId);
    const canEdit = canEditByCaps && (guestEditable === null || guestEditable.size > 0);
    // v0.1.213 — lista de una tienda: los registros se crean y se borran allá, y
    // cada celda dice si se puede editar (mismas reglas que el backend).
    const storeRules = useStoreRules();
    const managedLocks = useManagedFields();
    // v0.1.457 — sólo lectura por rol (C4) y campos que no aplican a una fila (A7).
    const readonlyIds = useReadonlyFieldIds();
    const conditionReason = useMemo(() => makeConditionReasons(fields), [fields]);
    const canCreate = useCan(CAP.CREATE_RECORDS) && storeRules === null;
    // En una lista de la tienda o del sitio, el menú sólo ofrece quitar lo que la fuente ya borró (v0.1.336).
    const canDelete = useCanAny(CAP.DELETE_RECORDS, CAP.DELETE_OWN_RECORDS);
    const canManageFields = useCan(CAP.MANAGE_FIELDS);

    const records = useMemo(() => rows.map((r) => r.record), [rows]);
    // v0.1.209 — títulos de los vinculados: una consulta por columna de relación.
    const columnFields = useMemo(() => columns.flatMap((c) => c.field ?? []), [columns]);
    const relationTitles = useRelationTitlesForRows(columnFields, records);
    // Las recurrencias sólo se ven en las fechas: sin una a la vista no se piden.
    const hasDates = columnFields.some((f) => f.type === 'date' || f.type === 'datetime');
    const datedIds = useMemo(() => (hasDates ? records.map((r) => r.id) : []), [hasDates, records]);

    const titleField = useMemo(() => titleFieldOf(fields), [fields]);
    const grid = useGridController({
        containerRef: bodyRef,
        rows: records,
        columns,
        listId,
        canEdit,
        // v0.1.294 — pegar más filas de las que hay crea las que faltan, salvo
        // que debajo haya registros de otra página.
        canCreate: canCreate && noCreateReason === undefined,
        hasMoreRows,
        noCreateReason,
        allFields: fields,
        canManageFields,
        recordTitle: (r) => {
            const v = titleField ? r.fields[titleField.slug] : null;
            return typeof v === 'string' && v.trim() !== '' ? v : `#${r.id}`;
        },
        locked:
            storeRules || managedLocks || readonlyIds
                ? (field, record) => {
                      if (!field) return null;
                      // v0.1.383 — lo que escribe una sincronización tampoco se pega ni
                      // se rellena, ni lo que quien pega sólo puede ver (C4).
                      const reason = managedReason(managedLocks, field.id) ?? readonlyReason(readonlyIds, field.id);
                      if (reason) return reason;
                      const access = storeAccessFor(storeRules, field, record);
                      return access?.access === 'locked' ? access.reason : null;
                  }
                : undefined,
        relationTitles,
        onOpenRow: onOpen,
        scrollToIndex: (index) => scrollToRef.current(index),
        headBottom: () => headRef.current?.getBoundingClientRect().bottom ?? null,
        frozenCount: frozen.count,
        hscroll,
        singleClickEdit,
    });
    const announce = useGridAnnounce(grid, records, columns, rowCount);

    const { editStore, engaged } = grid;
    const reportEngaged = useEventCallback((on: boolean) => onEngagedChange?.(on));
    const [rowMenu, setRowMenu] = useState<RowMenuTarget | null>(null);
    const [holding, setHolding] = useState(false);
    useEffect(() => editStore.subscribeHolds(() => setHolding(editStore.holds().length > 0)), [editStore]);
    const inUse = engaged || holding || rowMenu !== null;
    useEffect(() => {
        reportEngaged(inUse);
        return () => reportEngaged(false);
    }, [inUse, reportEngaged]);

    // Colores condicionales: el evaluador COMPARTIDO de condiciones (el de las
    // automatizaciones), con «hoy» en el reloj de la empresa.
    const colors = useMemo(() => {
        const out = new Map<number, RowColors>();
        if (rules.length === 0) return out;
        const opts = { timeZone: getTenantTimeZone() };
        for (const r of records) out.set(r.id, evaluateRowColors(rules, r, fieldsById, opts));
        return out;
    }, [rules, records, fieldsById]);

    // Antes de pintar: un grupo que aparece con la tabla ya desplazada entra alineado.
    useLayoutEffect(() => {
        const body = bodyRef.current;
        const head = headRef.current;
        const offs = [body ? (onBodyMount?.(body) ?? hscroll.add(body)) : null, head ? hscroll.add(head) : null];
        return () => offs.forEach((off) => off?.());
    }, [bodyRef, hscroll, onBodyMount]);
    // v0.1.261 — desvanecido del borde derecho mientras haya columnas por ver.
    const overflowRight = useOverflowsRight(bodyRef, [rows.length > 0]);

    // ---- Selección de filas (casillas) ---------------------------------------
    const topIds = useMemo(() => rows.filter((r) => r.depth === 0).map((r) => r.record.id), [rows]);
    // Con cero filas `every` da true: la casilla no puede quedar marcada (v0.1.189).
    const allSelected = topIds.length > 0 && topIds.every((id) => selected.has(id));
    const someSelected = topIds.some((id) => selected.has(id));
    const toggleAll = useEventCallback((): void => {
        const visible = new Set(topIds);
        onSelectionChange(allSelected ? [...selected].filter((id) => !visible.has(id)) : [...new Set([...selected, ...topIds])]);
    });

    const open = useEventCallback((record: RecordEntity) => onOpen?.(record));
    const select = useEventCallback((id: number) =>
        onSelectionChange(selected.has(id) ? [...selected].filter((x) => x !== id) : [...selected, id]),
    );
    const contextMenu = useEventCallback((e: React.MouseEvent, record: RecordEntity): void => {
        e.preventDefault();
        const cell = grid.openContextMenu(e);
        setRowMenu({ record, x: e.clientX, y: e.clientY, cell });
    });
    const fillHandle = useEventCallback(grid.onFillHandleMouseDown);
    const actions = useMemo<GridActions>(
        () => ({ open, select, toggleSubtasks: onToggleSubtasks, contextMenu, fillHandle }),
        [open, select, onToggleSubtasks, contextMenu, fillHandle],
    );
    const { gridId } = announce;
    const openable = onOpen !== undefined;
    const look = useMemo<GridLook>(
        () => ({
            gridId, listId, columns, frozen, canEdit, guestEditable, storeRules, conditionReason, openable,
            showFrozenEdge: frame.showFrozenEdge,
            wrapText: frame.wrapText,
            spreadsheet: frame.spreadsheet,
            filler: frame.filler,
        }),
        [gridId, listId, columns, frozen, canEdit, guestEditable, storeRules, conditionReason, openable, frame.showFrozenEdge, frame.wrapText, frame.spreadsheet, frame.filler],
    );

    // «Calcular» del menú de la columna manda al selector del PIE, que es donde
    // el cálculo se elige de verdad.
    const [calcRequest, setCalcRequest] = useState<{ columnId: string; n: number } | null>(null);
    const canCalculate = onKindsChange !== undefined;
    const menu = useMemo(
        () => ({ ...frame.menu, onCalculate: canCalculate ? (f: FieldEntity) => setCalcRequest({ columnId: f.slug, n: Date.now() }) : undefined }),
        [frame.menu, canCalculate],
    );

    return (
        <RecurrencesBatchProvider listId={listId} recordIds={datedIds}>
            <RelationTitlesContext.Provider value={relationTitles}>
                {/* `imcrm-selecting`: con algo elegido, las casillas quedan a la vista (globals.css). */}
                <div className={cn('imcrm-no-print imcrm-relative', selected.size > 0 && 'imcrm-selecting')}>
                    <RightEdgeFade show={overflowRight} />
                    <div
                        data-testid="imcrm-table-head"
                        className={cn('imcrm-table-head imcrm-sticky imcrm-z-20 imcrm-bg-background', stuck && 'imcrm-shadow-[0_2px_4px_-1px_rgba(0,0,0,0.08)]')}
                        style={{ top }}
                    >
                        {/* Se desplaza a propósito (con la barra nativa oculta): en el
                            celular la cabecera pegada también se arrastra. */}
                        <div
                            ref={headRef}
                            className="imcrm-overflow-x-auto imcrm-overflow-y-hidden imcrm-native-hscroll-hidden"
                            // Capa propia: movida por código sin esto se repintaba en
                            // cada cuadro y en el celular se veía a saltos.
                            style={{ willChange: 'scroll-position' }}
                        >
                            <GridHead
                                label={__('Columnas')}
                                className={frame.tableClassName}
                                style={frame.tableStyle}
                                colGroup={frame.colGroup}
                                columns={columns}
                                widths={frame.widths}
                                win={win}
                                frozen={frozen}
                                showFrozenEdge={frame.showFrozenEdge}
                                allSelected={allSelected}
                                someSelected={someSelected}
                                selectLabel={selectAllLabel}
                                onToggleAll={toggleAll}
                                sort={sort}
                                onSortChange={onSortChange}
                                onSortSet={onSortSet}
                                onResize={frame.onResize}
                                onReorder={frame.onReorder}
                                menu={menu}
                                filler={frame.filler}
                            />
                        </div>
                        {onAddColumn && <FloatingAddColumn onClick={onAddColumn} />}
                    </div>
                    {/* Sólo scroll HORIZONTAL: el vertical es el de la página (una sola
                        barra, al borde de la ventana). Sin marco: hairlines, no tarjeta. */}
                    <div
                        ref={bodyRef}
                        className="imcrm-table-body imcrm-overflow-x-auto imcrm-native-hscroll-hidden focus-visible:imcrm-outline-none"
                        aria-label={label}
                        {...announce.gridProps}
                        {...grid.containerProps}
                    >
                        {announce.texts}
                        <GridEditContext.Provider value={editStore}>
                            <table role="presentation" className={frame.tableClassName} style={frame.tableStyle} data-tour="records-table">
                                {frame.colGroup}
                                <GridBody
                                    scrollerRef={bodyRef}
                                    rows={rows}
                                    records={records}
                                    numberOffset={numberOffset}
                                    look={look}
                                    actions={actions}
                                    win={win}
                                    view={grid.view}
                                    pins={grid.pins}
                                    editStore={editStore}
                                    selected={selected}
                                    expandedIds={expandedIds}
                                    colors={colors}
                                    density={frame.density}
                                    threshold={threshold}
                                    overscan={overscan}
                                    scrollToRef={scrollToRef}
                                />
                                {rows.length > 0 && (
                                    <GridFoot
                                        columns={columns}
                                        win={win}
                                        frozen={frozen}
                                        showFrozenEdge={frame.showFrozenEdge}
                                        onAddRecord={onAddRecord}
                                        kinds={kinds}
                                        onKindsChange={onKindsChange}
                                        totals={totals}
                                        totalCount={totalCount}
                                        calcRequest={calcRequest}
                                        filler={frame.filler}
                                    />
                                )}
                            </table>
                        </GridEditContext.Provider>
                    </div>
                </div>
                {frame.printing && <GridPrint frame={frame} rows={rows} colors={colors} kinds={kinds} totals={totals} totalCount={totalCount} />}
                <RecordRowMenu
                    target={rowMenu}
                    onClose={() => setRowMenu(null)}
                    listId={listId}
                    listSlug={frame.listSlug ?? ''}
                    fields={fields}
                    onOpen={(r) => {
                        setRowMenu(null);
                        onOpen?.(r);
                    }}
                    onAddColumn={onAddColumn}
                    onCreateSubtask={onCreateSubtask}
                    canCreate={canCreate}
                    canDelete={canDelete}
                    cellActions={grid.menu}
                />
                <GridOverlays grid={grid} />
            </RelationTitlesContext.Provider>
        </RecurrencesBatchProvider>
    );
});
