import { forwardRef, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatDuration, parseTeamGroupKey, type ViewColorRule } from '@imagina-base/shared';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';

import { TeamChips } from '@/components/fields/TeamChip';
import { LoadError } from '@/components/LoadError';
import { useAggregates, type AggregatesResponse } from '@/hooks/useAggregates';
import { useEventCallback } from '@/hooks/useEventCallback';
import { useRecordPages, useRecords, useRecordsGroupedBundle } from '@/hooks/useRecords';
import { RecurrencesBatchProvider } from '@/hooks/useRecurrences';
import { useTeamDirectory } from '@/hooks/useTeams';
import { useWpUser } from '@/hooks/useWpUsers';
import { asDisplayField, displayTypeOf } from '@/lib/fieldTypeCatalog';
import { __, _n, sprintf } from '@/lib/i18n';
import { orderByCatalog, parseMultiBucket } from '@/lib/multiBucket';
import { loadFailed } from '@/lib/queryState';
import { formatDateStr, formatNumber } from '@/lib/tenantFormat';
import { lookupDisplayField, rollupDisplayField } from '@/lib/throughFields';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type {
    FilterTree,
    RecordEntity,
    RecordGroupBucket,
    RecordListResponse,
    RecordsQuery,
} from '@/types/record';

import { RecordUpdaterProvider } from '../EditableCell';
import { extractFieldOptions } from '../fieldOptions';
import type { GridBodyRow } from '../grid/GridBody';
import { RecordsGrid } from '../grid/RecordsGrid';
import { useGridFrame, type GridFrame } from '../grid/useGridFrame';
import { usePrinting } from '../grid/usePrinting';
import { useWidth } from '../grid/useWidth';
import type { ActiveSort, RowDensity, RowFontSize } from '../recordsState';
import { OptionChip } from '../renderCellValue';
import { SubtaskFetcher } from '../SubtaskFetcher';
import { WrapTextContext } from '../wrapText';
import { treeForBuckets } from './bucketFilter';
import { footerIsAggregatable } from './FooterAggregateCell';
import { groupHeight, groupsAtFirstSight } from './groupLayout';
import { createHScrollGroup } from './hscrollGroup';
import { RecordsEmpty } from './RecordsEmpty';
import { StickyHScrollbar } from './StickyHScrollbar';
import { useElementHeight, usePageStickyTop, useStuckSentinel } from './stickyTop';
import { useNearViewport } from './useNearViewport';

/** Grupos que el servidor abre solos (`MAX_AUTO_EXPANDED`). */
const MANY_GROUPS = 40;

interface GroupedTableViewProps {
    listId: number;
    /** Slug — usado para queries de aggregates por bucket. */
    listSlug?: string;
    fields: FieldEntity[];
    groupByField: FieldEntity;
    /** Árbol de filtros activos (sin contar el de agrupación). Se
     * reusa en la query de groups y en la expansión de cada bucket. */
    filterTree: FilterTree;
    search: string;
    selectedIds: number[];
    onSelectionChange: (ids: number[]) => void;
    onRowClick?: (record: RecordEntity) => void;
    /** Visibilidad por column id. `false` = oculta. Compartida con
     * `TableView` para que el ColumnsMenu funcione igual en ambos
     * modos. */
    columnVisibility: Record<string, boolean>;
    /**
     * Anchos persistidos del flat view (px). Si está vacío, los de
     * siempre por tipo. Sin esto el user perdía sus ajustes de
     * width al agrupar.
     */
    /** Setter de visibilidad — habilita "Ocultar columna" en el menú. */
    onColumnVisibilityChange?: (next: Record<string, boolean>) => void;
    columnSizing?: Record<string, number>;
    /** Callback de resize por columna (drag del borde derecho del th).
     * Sin él, los handles no se renderizan. */
    onColumnSizingChange?: (next: Record<string, number>) => void;
    /**
     * Orden custom del flat view (column ids). Si está vacío, usamos
     * `field.position`. Sin esto el user perdía su reordenamiento al
     * agrupar.
     */
    columnOrder?: string[];
    /** Reordenar arrastrando el título de una columna (como en la vista sin agrupar). */
    onColumnOrderChange?: (next: string[]) => void;
    /**
     * Set de bucket keys colapsadas (persistido en el saved view).
     * Si un bucket NO está aquí, está expandido. Por defecto array
     * vacío = todos expandidos.
     */
    collapsedGroups?: string[];
    onCollapsedGroupsChange?: (next: string[]) => void;
    /** Click "+ Agregar columna" en el header del primer bucket. */
    onAddColumn?: () => void;
    /**
     * Abre el editor del campo — habilita el menú contextual "⌄" en
     * los headers de columna de cada bucket (mismo menú que TableView).
     */
    onEditField?: (field: FieldEntity) => void;
    /**
     * Click "+ Agregar tarea" al pie de un bucket. Recibe el field
     * de agrupación y el `value` del bucket para que el caller pueda
     * pre-rellenar el form de creación.
     */
    onAddRecord?: (groupByField: FieldEntity, bucketValue: string | null, sub?: SubBucketRef) => void;
    /** Alta de subtarea desde el menú contextual de la fila (v0.1.137). */
    onCreateSubtask?: (record: RecordEntity) => void;
    /**
     * Cálculos opt-in del footer por columna (compartidos entre
     * todos los buckets, igual que ClickUp). Si está vacío o sin
     * `onFooterAggregatesChange`, no se renderea el footer.
     */
    /** v0.1.224 — total que coincide + si está cargando (para la página). */
    onStatusChange?: (status: { total: number | null; fetching: boolean }) => void;
    footerAggregates?: Record<string, string>;
    onFooterAggregatesChange?: (next: Record<string, string>) => void;
    /** "Ajustar texto" — ver `WrapTextContext`. */
    wrapText?: boolean;
    /** Densidad de las filas (v0.1.140). */
    density?: RowDensity | null;
    /** Tamaño de letra (v0.1.141). */
    fontSize?: RowFontSize | null;
    /** v0.1.295 — un click edita la celda en vez de elegirla. */
    singleClickEdit?: boolean;
    /**
     * v0.1.286 — orden de las filas DENTRO de cada grupo (el mismo de la vista
     * plana): click en la cabecera cicla, el menú fija la dirección.
     */
    sort?: ActiveSort[];
    onSortChange?: (fieldId: number, multi: boolean) => void;
    onSortSet?: (fieldId: number, dir: 'asc' | 'desc') => void;
    /**
     * v0.1.287 — Segundo nivel («Y luego por»): cada grupo se parte en
     * subgrupos por este campo, con su encabezado, su conteo y su pie.
     */
    subGroupByField?: FieldEntity | null;
    /** v0.1.287 — Columnas fijas a la izquierda (`null` = sólo la primera). */
    frozenColumns?: number | null;
    onFrozenColumnsChange?: (next: number | null) => void;
    /** v0.1.287 — Colores condicionales de filas/celdas. */
    colorRules?: ViewColorRule[];
    onColorColumn?: (field: FieldEntity) => void;
}

/** v0.1.287 — Un subgrupo dentro de su grupo (para precargar el alta con los dos valores). */
export interface SubBucketRef {
    field: FieldEntity;
    value: string | null;
}

/**
 * Tabla con grouping ClickUp/Airtable-style. Una sola llamada al
 * backend (`/records/grouped-bundle`) trae:
 *
 *   - Buckets meta (count por valor) — siempre.
 *   - Records de cada bucket EXPANDIDO — primera página.
 *   - Aggregates de cada bucket EXPANDIDO — para el footer.
 *
 * Antes (≤ 0.28) eran 1 + N + N requests (groups + 1 records por bucket
 * abierto + 1 aggregates por bucket abierto). Ahora es 1. Cuando el
 * user expande/colapsa, la query se invalida con la nueva lista de
 * `expanded` y vuelve a una sola request.
 *
 * «Ver más» dentro de un grupo trae sus páginas aparte (`useRecordPages`).
 *
 * Cada grupo es una `RecordsGrid`, la misma tabla de la vista sin agrupar, y
 * sólo se dibujan los que están cerca de la pantalla.
 */
function GroupedTableViewImpl({
    listId,
    listSlug,
    fields,
    groupByField,
    filterTree,
    search,
    selectedIds,
    onSelectionChange,
    onRowClick,
    columnVisibility,
    onColumnVisibilityChange,
    columnSizing = NO_SIZING,
    onColumnSizingChange,
    columnOrder = NO_ORDER,
    onColumnOrderChange,
    collapsedGroups,
    onCollapsedGroupsChange,
    onAddColumn,
    onEditField,
    onAddRecord,
    onCreateSubtask,
    footerAggregates,
    onFooterAggregatesChange,
    onStatusChange,
    wrapText = false,
    density = null,
    fontSize = null,
    singleClickEdit = false,
    sort = EMPTY_SORT,
    onSortChange,
    onSortSet,
    subGroupByField = null,
    frozenColumns = null,
    onFrozenColumnsChange,
    colorRules,
    onColorColumn,
}: GroupedTableViewProps): JSX.Element {
    const sortParam = sort.length > 0 ? sort.map((x) => `field_${x.field_id}:${x.dir}`).join(',') : undefined;
    const filterTreeParam = useMemo(
        () => (filterTree.children.length === 0 ? undefined : filterTree),
        [filterTree],
    );

    // `collapsedGroups` (del saved view) lista keys CERRADOS. Un bucket
    // que NO está aquí se considera abierto por default. `openLocally`
    // overridea por sesión (sin re-guardar el saved view).
    const collapsedSet = useMemo(
        () => new Set(collapsedGroups ?? []),
        [collapsedGroups],
    );
    const [openLocally, setOpenLocally] = useState<Set<string>>(new Set());
    // v0.1.193 — cada grupo tiene su cabecera y su cuerpo (adentro de UN solo
    // scroller, los encabezados no podrían pegarse a la página); el grupo de
    // sincronía copia el desplazamiento de uno al resto. La barra del fondo mide
    // el PRIMER cuerpo montado: `retargetKey` avisa cuando es otro.
    const [hscroll] = useState(createHScrollGroup);
    const hScrollRef = useRef<HTMLDivElement | null>(null);
    const [retargetKey, setRetargetKey] = useState(0);
    const bodiesRef = useRef(new Set<HTMLDivElement>());
    const registerBody = useCallback(
        (el: HTMLDivElement) => {
            const retarget = (): void => {
                const next = bodiesRef.current.values().next().value ?? null;
                if (hScrollRef.current === next) return;
                hScrollRef.current = next;
                setRetargetKey((k) => k + 1);
            };
            const off = hscroll.add(el);
            bodiesRef.current.add(el);
            retarget();
            return () => {
                off();
                bodiesRef.current.delete(el);
                retarget();
            };
        },
        [hscroll],
    );

    // Field ids que tienen sentido para aggregates (el resto los
    // omite el backend). Se calcula una vez para toda la vista —
    // todos los buckets agregan las mismas columnas.
    const aggregateFieldIds = useMemo(
        () => fields
            .filter(footerIsAggregatable)
            // v0.1.525 — sólo las columnas visibles con un cálculo elegido en
            // el pie, como la tabla (v0.1.482): sumar todas para no mostrarlas
            // era lo más lento de agrupar una lista grande.
            .filter((f) => columnVisibility[f.slug] !== false && footerAggregates?.[f.slug] !== undefined)
            .map((f) => f.id),
        [fields, columnVisibility, footerAggregates],
    );

    // Bundle endpoint: UNA request trae los grupos, las filas de los
    // abiertos y sus agregados. v0.1.224 — se piden "todos abiertos salvo
    // los cerrados" en vez de la lista de abiertos: antes esa lista salía de
    // la respuesta anterior, así que cada búsqueda eran DOS vueltas y los
    // grupos que traía la búsqueda nueva se veían vacíos entre medio.
    // v0.1.287 — las claves de los SUBGRUPOS cerrados viven en la misma
    // lista guardada como `["v:grupo","v:subgrupo"]` (empiezan con `[`, no
    // chocan con las de primer nivel) y viajan al backend como pares crudos.
    const collapsedRaw = useMemo(
        () => [...collapsedSet].filter((k) => ! openLocally.has(k) && ! isPairKey(k)).map(localToRawKey),
        [collapsedSet, openLocally],
    );
    const subField = subGroupByField && subGroupByField.id !== groupByField.id ? subGroupByField : null;
    const collapsedSubRaw = useMemo(
        () =>
            subField === null
                ? []
                : [...collapsedSet]
                      .filter((k) => ! openLocally.has(k) && isPairKey(k))
                      .flatMap((k): Array<[string, string]> => {
                          const pair = parsePairKey(k);
                          return pair ? [[localToRawKey(pair[0]), localToRawKey(pair[1])]] : [];
                      }),
        [collapsedSet, openLocally, subField],
    );
    const bundle = useRecordsGroupedBundle({
        listId,
        groupBy: groupByField.id,
        collapsed: collapsedRaw,
        filterTree: filterTreeParam,
        search,
        sort: sortParam,
        aggregateFieldIds,
        subGroupBy: subField?.id ?? null,
        collapsedSub: collapsedSubRaw,
    });

    const buckets = bundle.data?.buckets ?? [];
    const expandedMap = bundle.data?.expanded ?? {};
    // Mientras llega la respuesta de OTRA consulta (búsqueda o filtro
    // nuevos) se sigue mostrando la anterior, atenuada.
    const showingStale = bundle.isPlaceholderData;
    const matchingTotal = showingStale ? null : bundle.data?.meta.total_records ?? null;
    useEffect(() => {
        onStatusChange?.({ total: matchingTotal, fetching: bundle.isFetching });
    }, [onStatusChange, matchingTotal, bundle.isFetching]);

    /**
     * v0.1.525 — El servidor abre solos los primeros 40 grupos. Los demás
     * llegan cerrados y se abren con un click: dar por abierto lo que no vino
     * pedía sus filas de a un grupo (hasta 300 pedidos a la vez) y congelaba la
     * pestaña al agrupar por cliente, fecha o ciudad.
     */
    const isOpen = (key: string, rawKey?: string): boolean => {
        if (openLocally.has(key)) return true;
        if (collapsedSet.has(key)) return false;
        return rawKey === undefined || bundle.data === undefined || bundle.data.expanded[rawKey] !== undefined;
    };

    const toggleGroup = useEventCallback((key: string, rawKey?: string): void => {
        const willBeOpen = ! isOpen(key, rawKey);
        // Update local override.
        setOpenLocally((prev) => {
            const next = new Set(prev);
            if (willBeOpen) {
                next.add(key);
            } else {
                next.delete(key);
            }
            return next;
        });
        // Update persistido del saved view (si el caller lo soporta).
        if (onCollapsedGroupsChange) {
            const next = new Set(collapsedSet);
            if (willBeOpen) {
                next.delete(key);
            } else {
                next.add(key);
            }
            onCollapsedGroupsChange([...next]);
        }
    });

    // Lo común a todos los grupos: columnas, anchos, fijas, qué se dibuja. Va
    // ANTES de los early returns (regla de hooks).
    const rootRef = useRef<HTMLDivElement>(null);
    const printing = usePrinting();
    const frame = useGridFrame({
        listId, listSlug, fields, columnVisibility, onColumnVisibilityChange, columnSizing, onColumnSizingChange, columnOrder, onColumnOrderChange,
        frozenColumns, onFrozenColumnsChange, colorRules, onColorColumn, onEditField, wrapText, density, fontSize, hscroll, printing,
        spreadsheet: false,
        statusSince: false,
        filler: onAddColumn !== undefined,
        viewport: useWidth(rootRef, ! bundle.isLoading),
    });
    const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

    // OJO: este `useMemo` TIENE que estar ANTES de los early returns de
    // loading/error/empty (fix 0.57.32). Antes vivía después y violaba
    // las reglas de hooks: cuando bundle pasaba de loading a ready,
    // React renderea N+1 hooks (en vez de N) → "more hooks rendered
    // than during the previous render" (#310) → pantalla en blanco al
    // agrupar.
    const allVisibleRecordIds = useMemo(() => {
        const ids: number[] = [];
        const exp = bundle.data?.expanded ?? {};
        for (const key of Object.keys(exp)) {
            const recs = exp[key]?.records.data ?? [];
            for (const r of recs) ids.push(r.id);
        }
        return ids;
    }, [bundle.data]);

    if (bundle.isLoading) {
        return (
            <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-py-6 imcrm-text-sm imcrm-text-muted-foreground">
                <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                {__('Cargando grupos…')}
            </div>
        );
    }

    if (loadFailed(bundle)) return <LoadError query={bundle} title={__('No se pudieron cargar los grupos')} />;

    if (buckets.length === 0) {
        return (
            <RecordsEmpty onAddRecord={onAddRecord ? () => onAddRecord(groupByField, null) : undefined} />
        );
    }

    // Qué grupos se dibujan de entrada: los que entran en la primera pantalla.
    const firstSight = groupsAtFirstSight(
        buckets.flatMap((bucket) => {
            const key = bucketKey(bucket);
            const rowsOf = (count: number, open: boolean): number => (open ? Math.min(count, BUNDLE_ROWS) : 0);
            if (subField === null) return [{ key, rows: rowsOf(bucket.count, isOpen(key, bucketRawKey(bucket))) }];
            if (! isOpen(key)) return [{ key, rows: 0 }];
            return (bucket.sub_buckets ?? []).map((sub) => {
                const subKey = pairLocalKey(key, bucketKey(sub));
                return { key: subKey, rows: rowsOf(sub.count, isOpen(subKey, subGroupPairRawKey(bucket.value, sub.value))) };
            });
        }),
        frame.density,
        window.innerHeight,
    );
    const shared = {
        frame, selected, onSelectionChange, onRowClick, search, sort, sortParam, onSortChange, onSortSet, onAddColumn, onAddRecord, onCreateSubtask,
        footerAggregates, onFooterAggregatesChange, aggregateFieldIds, singleClickEdit,
        baseTree: filterTree,
        bundleFetching: bundle.isFetching,
        onToggle: toggleGroup,
        onBodyMount: registerBody,
    };

    return (
        <RecurrencesBatchProvider listId={listId} recordIds={allVisibleRecordIds}>
        <RecordUpdaterProvider listId={listId}>
       <WrapTextContext.Provider value={wrapText}>
        <div ref={rootRef} className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            {/* v0.1.525 — el aviso va ARRIBA (estaba después de 300 grupos). */}
            {(bundle.data?.meta.total_groups ?? 0) > MANY_GROUPS && subField === null && (
                <p className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-muted/40 imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground" data-testid="grouped-many">
                    {(bundle.data?.meta.hidden_groups ?? 0) > 0
                        ? sprintf(
                              /* translators: 1: total groups, 2: shown groups */
                              __('Son %1$s grupos: se ven los primeros %2$s y los demás llegan cerrados. Para verlos todos, filtra o agrupa por un campo con menos valores.'),
                              formatNumber(bundle.data?.meta.total_groups ?? 0),
                              formatNumber((bundle.data?.meta.total_groups ?? 0) - (bundle.data?.meta.hidden_groups ?? 0)),
                          )
                        : sprintf(
                              /* translators: 1: total groups, 2: open groups */
                              __('Son %1$s grupos: los primeros %2$s se abren solos; abre los demás con un clic.'),
                              formatNumber(bundle.data?.meta.total_groups ?? 0),
                              formatNumber(MANY_GROUPS),
                          )}
                </p>
            )}
            <div
                className={cn(
                    'imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-pb-2 imcrm-transition-opacity',
                    showingStale && 'imcrm-opacity-60',
                )}
                aria-busy={showingStale}
            >
                {buckets.map((bucket) => {
                    const key = bucketKey(bucket);
                    // v0.1.287 — dos niveles: el grupo es un encabezado fijo y
                    // adentro van sus subgrupos, cada uno con su tabla.
                    if (subField !== null) {
                        return (
                            <ParentGroupSection key={key} groupByField={groupByField} bucket={bucket} isOpen={isOpen(key)} onToggle={() => toggleGroup(key)}>
                                {(parentHeaderHeight) =>
                                    (bucket.sub_buckets ?? []).map((sub) => {
                                        const subKey = pairLocalKey(key, bucketKey(sub));
                                        const pairRaw = subGroupPairRawKey(bucket.value, sub.value);
                                        const prefetched = expandedMap[pairRaw];
                                        return (
                                            <GroupBucketSection
                                                key={subKey}
                                                {...shared}
                                                groupKey={subKey}
                                                rawKey={pairRaw}
                                                groupByField={subField}
                                                value={sub.value}
                                                count={sub.count}
                                                parentField={groupByField}
                                                parentValue={bucket.value}
                                                headerOffset={parentHeaderHeight}
                                                level={1}
                                                isOpen={isOpen(subKey, pairRaw)}
                                                atFirstSight={firstSight.has(subKey)}
                                                prefetchedRecords={prefetched?.records}
                                                prefetchedAggregates={prefetched?.aggregates}
                                            />
                                        );
                                    })
                                }
                            </ParentGroupSection>
                        );
                    }
                    const rawKey = bucketRawKey(bucket);
                    const prefetched = expandedMap[rawKey];
                    return (
                        <GroupBucketSection
                            key={key}
                            {...shared}
                            groupKey={key}
                            rawKey={rawKey}
                            groupByField={groupByField}
                            value={bucket.value}
                            count={bucket.count}
                            isOpen={isOpen(key, rawKey)}
                            atFirstSight={firstSight.has(key)}
                            prefetchedRecords={prefetched?.records}
                            prefetchedAggregates={prefetched?.aggregates}
                        />
                    );
                })}
            </div>
            {/* Scrollbar horizontal fija al fondo del viewport (estilo
                ClickUp) — la nativa del wrapper queda al fondo de la
                lista de grupos. */}
            <StickyHScrollbar targetRef={hScrollRef} group={hscroll} retargetKey={retargetKey} />

            {/* v0.1.125 — el resumen va al FINAL: arriba le comía altura a la
                tabla sin aportar nada al escanear los grupos. */}
            <div className="imcrm-pt-1 imcrm-text-xs imcrm-text-muted-foreground">
                {/* v0.1.189 — plural de verdad ("1 grupo · 1 registro"). */}
                {sprintf(
                    /* translators: %d total groups */
                    _n('%s grupo', '%s grupos', bundle.data?.meta.total_groups ?? 0),
                    formatNumber(bundle.data?.meta.total_groups ?? 0),
                )}
                {' · '}
                {sprintf(
                    /* translators: %d total records */
                    _n('%s registro', '%s registros', bundle.data?.meta.total_records ?? 0),
                    formatNumber(bundle.data?.meta.total_records ?? 0),
                )}
                {(bundle.data?.meta.hidden_groups ?? 0) > 0 && (
                    <span className="imcrm-ml-1 imcrm-text-amber-700 dark:imcrm-text-amber-400">
                        {' · '}
                        {sprintf(
                            /* translators: %1$d shown groups, %2$d hidden groups */
                            __('Se muestran los primeros %1$d grupos; %2$s más quedan afuera. Agrupa por un campo con menos valores distintos o filtra.'),
                            (bundle.data?.meta.total_groups ?? 0) - (bundle.data?.meta.hidden_groups ?? 0),
                            formatNumber(bundle.data?.meta.hidden_groups ?? 0),
                        )}
                    </span>
                )}
                {(bundle.data?.meta.hidden_sub_groups ?? 0) > 0 && (
                    <span className="imcrm-ml-1 imcrm-text-amber-700 dark:imcrm-text-amber-400">
                        {' · '}
                        {sprintf(
                            /* translators: %d hidden sub groups */
                            __('%d combinaciones de grupo y subgrupo quedan afuera. Agrupa por campos con menos valores distintos o filtra.'),
                            bundle.data?.meta.hidden_sub_groups ?? 0,
                        )}
                    </span>
                )}
            </div>
        </div>
        </WrapTextContext.Provider>
       </RecordUpdaterProvider>
        </RecurrencesBatchProvider>
    );
}

const EMPTY_SORT: ActiveSort[] = [];
const NO_ORDER: string[] = [];
const NO_SIZING: Record<string, number> = {};
const NO_RECORDS: RecordEntity[] = [];

/** Filas de cada grupo abierto que trae la primera consulta (`per_page` del bundle). */
const BUNDLE_ROWS = 50;
/** «Ver más» trae de a tantas… */
const MORE_ROWS = 200;
/** …hasta este total por grupo: más allá, conviene filtrar. */
const MAX_GROUP_ROWS = 2000;

interface GroupBucketSectionProps {
    frame: GridFrame;
    /** Clave local del grupo (la de `collapsedGroups`) y la que usa el servidor. */
    groupKey: string;
    rawKey: string;
    /** El campo del ENCABEZADO de esta sección (el del subgrupo, en dos niveles). */
    groupByField: FieldEntity;
    /** El valor del grupo (`null` = sin valor) y cuántos registros tiene. */
    value: string | null;
    count: number;
    /** v0.1.287 — En un subgrupo: el grupo al que pertenece (filtra también por él). */
    parentField?: FieldEntity;
    parentValue?: string | null;
    /** v0.1.287 — Alto del encabezado del grupo padre (los fijos se apilan debajo). */
    headerOffset?: number;
    /** v0.1.287 — 0 = grupo, 1 = subgrupo. */
    level?: 0 | 1;
    isOpen: boolean;
    onToggle: (key: string, rawKey: string) => void;
    /** Entra en la primera pantalla: se dibuja sin esperar a saber dónde quedó. */
    atFirstSight: boolean;
    baseTree: FilterTree;
    search: string;
    selected: ReadonlySet<number>;
    onSelectionChange: (ids: number[]) => void;
    onRowClick?: (record: RecordEntity) => void;
    /** Las primeras filas y los totales del grupo, que trae la consulta de la vista. */
    prefetchedRecords?: RecordListResponse;
    prefetchedAggregates?: AggregatesResponse;
    /** Esa consulta está en vuelo (ya va a traer las filas de los abiertos). */
    bundleFetching: boolean;
    /** Los campos que se calculan en el pie (por si hay que pedirlos aparte). */
    aggregateFieldIds: number[];
    onAddColumn?: () => void;
    onAddRecord?: GroupedTableViewProps['onAddRecord'];
    onCreateSubtask?: (record: RecordEntity) => void;
    singleClickEdit: boolean;
    footerAggregates?: Record<string, string>;
    onFooterAggregatesChange?: (next: Record<string, string>) => void;
    sort: ActiveSort[];
    /** `field_{id}:{dir},…` — lo que viaja al backend (también en «Ver más»). */
    sortParam?: string;
    onSortChange?: (fieldId: number, multi: boolean) => void;
    onSortSet?: (fieldId: number, dir: 'asc' | 'desc') => void;
    onBodyMount: (el: HTMLDivElement) => () => void;
}

/**
 * Un grupo: su encabezado (siempre) y, abierto, su tabla. La tabla se dibuja
 * sólo si está cerca de la pantalla o si alguien la está usando; si no, queda su
 * hueco. Con 40 grupos abiertos eran 40 cabeceras y 400 filas dibujadas de más.
 */
const GroupBucketSection = memo(function GroupBucketSection({
    frame,
    groupKey,
    rawKey,
    groupByField,
    value,
    count,
    parentField,
    parentValue = null,
    headerOffset = 0,
    level = 0,
    isOpen,
    onToggle,
    atFirstSight,
    baseTree,
    search,
    selected,
    onSelectionChange,
    onRowClick,
    prefetchedRecords,
    prefetchedAggregates,
    bundleFetching,
    aggregateFieldIds,
    onAddColumn,
    onAddRecord,
    onCreateSubtask,
    singleClickEdit,
    footerAggregates,
    onFooterAggregatesChange,
    sort,
    sortParam,
    onSortChange,
    onSortSet,
    onBodyMount,
}: GroupBucketSectionProps): JSX.Element {
    const { listId, listSlug } = frame;
    // Subtareas abiertas dentro de este grupo (v0.1.137). Los hijos se piden por
    // padre abierto (el listado devuelve sólo el primer nivel).
    const [expandedIds, setExpandedIds] = useState<number[]>([]);
    const [subtasksByParent, setSubtasksByParent] = useState<Record<number, RecordEntity[]>>({});
    const toggleSubtasks = useCallback((id: number): void => {
        setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }, []);

    // Los filtros de la vista más la condición del grupo (y la del grupo padre).
    const bucketTree = useMemo(
        () => treeForBuckets(baseTree, [...(parentField ? [{ field: parentField, value: parentValue }] : []), { field: groupByField, value }]),
        [baseTree, groupByField, value, parentField, parentValue],
    );
    const query = useMemo<Omit<RecordsQuery, 'page' | 'per_page'>>(
        () => ({
            filter_tree: JSON.stringify(bucketTree),
            ...(search.trim() !== '' ? { search: search.trim() } : {}),
            ...(sortParam !== undefined ? { sort: sortParam } : {}),
        }),
        [bucketTree, search, sortParam],
    );

    // Las primeras filas vienen con la vista. Mientras esa consulta está en vuelo
    // NO se pide grupo por grupo (v0.1.224); si no trajo este, se piden aquí.
    const needsRows = isOpen && prefetchedRecords === undefined;
    const own = useRecords(
        needsRows && ! bundleFetching ? listId : undefined,
        useMemo(() => ({ ...query, page: 1, per_page: BUNDLE_ROWS }), [query]),
    );
    const first = prefetchedRecords ?? (needsRows ? own.data : undefined);

    // «Ver más»: páginas de 200 que se SUMAN a lo que se ve (antes la página
    // siguiente reemplazaba a la anterior y no había cómo volver). Con otra
    // búsqueda, filtro u orden se empieza de nuevo.
    const [more, setMore] = useState<{ of: typeof query; pages: number }>({ of: query, pages: 0 });
    const pages = isOpen && more.of === query ? more.pages : 0;
    const paged = useRecordPages(listId, useMemo(() => ({ ...query, per_page: MORE_ROWS }), [query]), pages);
    const enough = paged.rows.length >= (first?.data.length ?? 0) && paged.rows.length > 0;
    const records = enough ? paged.rows : first?.data ?? NO_RECORDS;
    const total = enough ? paged.total : first?.meta.total ?? 0;

    const ownAggregates = useAggregates({
        listSlug: isOpen && prefetchedAggregates === undefined && ! bundleFetching ? listSlug : undefined,
        fieldIds: aggregateFieldIds,
        filterTree: bucketTree,
        search,
    });
    const totals = (prefetchedAggregates ?? ownAggregates.data)?.totals;

    // Las filas con las subtareas abiertas debajo de su padre.
    const rows = useMemo<GridBodyRow[]>(
        () =>
            records.flatMap((record) => [
                { record, depth: 0 },
                ...(expandedIds.includes(record.id) ? (subtasksByParent[record.id] ?? []).map((c) => ({ record: c, depth: 1 })) : []),
            ]),
        [records, expandedIds, subtasksByParent],
    );

    // v0.1.193 — el encabezado del grupo y la cabecera de columnas quedan FIJOS
    // mientras se recorre ESE grupo (`position: sticky` nativo): el encabezado
    // bajo la cabecera de la página y la de columnas debajo. v0.1.287 — en un
    // subgrupo, los fijos se apilan debajo del encabezado del grupo padre.
    const stickyTop = usePageStickyTop() + headerOffset;
    const [headerEl, setHeaderEl] = useState<HTMLButtonElement | null>(null);
    const headerHeight = useElementHeight(headerEl);
    const [sentinelEl, setSentinelEl] = useState<HTMLDivElement | null>(null);
    const headerStuck = useStuckSentinel(sentinelEl, stickyTop);

    // ¿Se dibuja la tabla? Lejos de la pantalla queda un hueco del alto que tuvo
    // (si las filas son las mismas) o del que se le calcula.
    const [boxEl, setBoxEl] = useState<HTMLDivElement | null>(null);
    const measured = useRef<{ rows: number; height: number } | null>(null);
    const [engaged, setEngaged] = useState(false);
    const near = useNearViewport(boxEl, atFirstSight, useEventCallback((height: number) => {
        measured.current = { rows: rows.length, height };
    }));
    const drawn = near || engaged || frame.printing;
    const spacer = measured.current?.rows === rows.length ? measured.current.height : groupHeight(rows.length, frame.density);

    const labelText = formatBucketLabel(groupByField, value);
    const toggle = useCallback(() => onToggle(groupKey, rawKey), [onToggle, groupKey, rawKey]);
    const addRecord = useEventCallback(() =>
        parentField ? onAddRecord?.(parentField, parentValue, { field: groupByField, value }) : onAddRecord?.(groupByField, value),
    );
    const loading = isOpen && first === undefined && (own.isLoading || bundleFetching);
    const failed = needsRows && loadFailed(own);

    return (
        // Grupo PLANO: sin marco. OJO: tampoco `overflow-hidden`, que rompe el
        // `position: sticky` de adentro.
        <section>
            <div ref={setSentinelEl} aria-hidden className="imcrm-h-px imcrm--mb-px" />
            <GroupHeaderButton
                ref={setHeaderEl}
                field={groupByField}
                value={value}
                count={count}
                isOpen={isOpen}
                onToggle={toggle}
                top={stickyTop}
                stuck={headerStuck}
                level={level}
            />

            {loading ? (
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-px-4 imcrm-py-4 imcrm-text-sm imcrm-text-muted-foreground">
                    <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                    {__('Cargando…')}
                </div>
            ) : failed ? (
                <LoadError query={own} title={__('No se pudieron cargar los registros')} variant="bare" />
            ) : (
                isOpen && (
                    <div ref={setBoxEl} data-testid="imcrm-group-table" style={drawn ? undefined : { height: spacer }}>
                        {drawn && (
                            <>
                                <RecordsGrid
                                    frame={frame}
                                    rows={rows}
                                    label={sprintf(__('Registros de «%s»'), labelText)}
                                    top={stickyTop + headerHeight}
                                    rowCount={Math.max(total, records.length) + rows.length - records.length}
                                    hasMoreRows={total > records.length}
                                    // En la vista agrupada no se crean filas al pegar: no
                                    // tendrían el valor del grupo y aparecerían en otro.
                                    noCreateReason={__('en la vista agrupada no se crean filas al pegar (quedarían en otro grupo). Pégalas en la vista sin agrupar.')}
                                    selected={selected}
                                    onSelectionChange={onSelectionChange}
                                    selectAllLabel={__('Seleccionar todos en grupo')}
                                    expandedIds={expandedIds}
                                    onToggleSubtasks={toggleSubtasks}
                                    onOpen={onRowClick}
                                    onAddRecord={onAddRecord ? addRecord : undefined}
                                    onAddColumn={onAddColumn}
                                    onCreateSubtask={onCreateSubtask}
                                    sort={sort}
                                    onSortChange={onSortChange}
                                    onSortSet={onSortSet}
                                    kinds={footerAggregates}
                                    onKindsChange={onFooterAggregatesChange}
                                    totals={totals}
                                    totalCount={total}
                                    singleClickEdit={singleClickEdit}
                                    threshold={30}
                                    overscan={10}
                                    onBodyMount={onBodyMount}
                                    onEngagedChange={setEngaged}
                                />
                                {total > records.length && (
                                    <GroupMore
                                        shown={records.length}
                                        total={total}
                                        loading={paged.loading}
                                        failed={paged.failed}
                                        onMore={() => setMore({ of: query, pages: pages + 1 })}
                                    />
                                )}
                            </>
                        )}
                    </div>
                )
            )}

            {/* Uno por padre abierto: los hooks no pueden ir dentro del map de filas. */}
            {isOpen && expandedIds.map((id) => (
                <SubtaskFetcher
                    key={id}
                    listId={listId}
                    parentId={id}
                    onLoaded={(loaded) => setSubtasksByParent((prev) => ({ ...prev, [id]: loaded }))}
                />
            ))}
        </section>
    );
});

/** Al pie de un grupo con más registros de los que se ven. */
function GroupMore({
    shown,
    total,
    loading,
    failed,
    onMore,
}: {
    shown: number;
    total: number;
    loading: boolean;
    failed: { error: unknown; isFetching: boolean; refetch: () => unknown } | null;
    onMore: () => void;
}): JSX.Element {
    const next = Math.min(total, shown < MORE_ROWS ? MORE_ROWS : shown + MORE_ROWS) - shown;
    const status = sprintf(
        /* translators: 1: registros a la vista, 2: total del grupo */
        __('Se ven %1$s de %2$s'),
        formatNumber(shown),
        formatNumber(total),
    );
    return (
        <div
            data-testid="imcrm-group-more"
            className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-3 imcrm-gap-y-1 imcrm-px-2 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground"
        >
            <span>
                {shown >= MAX_GROUP_ROWS ? `${status}. ${__('Para llegar a los demás, filtra o abre la vista sin agrupar.')}` : status}
            </span>
            {failed && ! failed.isFetching ? (
                <span role="alert" className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-destructive">
                    {__('No se pudieron cargar más.')}
                    <button type="button" onClick={() => void failed.refetch()} className="imcrm-font-medium imcrm-underline">
                        {__('Reintentar')}
                    </button>
                </span>
            ) : (
                shown < MAX_GROUP_ROWS && (
                    <button
                        type="button"
                        onClick={onMore}
                        disabled={loading}
                        className="imcrm-no-print imcrm-inline-flex imcrm-items-center imcrm-gap-1.5 imcrm-rounded imcrm-px-1.5 imcrm-py-1 imcrm-font-medium imcrm-text-primary hover:imcrm-bg-primary/10 disabled:imcrm-opacity-60"
                    >
                        {loading && <Loader2 aria-hidden className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                        {loading ? __('Cargando…') : sprintf(/* translators: %s: cuántas filas más */ __('Ver %s más'), formatNumber(next))}
                    </button>
                )
            )}
        </div>
    );
}

/**
 * El encabezado de un grupo (o subgrupo): chevron + chip con el valor (el
 * COLOR real de la opción en select/multi_select — un multi_select agrupa
 * por COMBINACIÓN, así que lleva un chip por opción) + el conteo. Queda fijo
 * bajo la cabecera de la página mientras se recorre su sección.
 */
const GroupHeaderButton = forwardRef<
    HTMLButtonElement,
    {
        field: FieldEntity;
        value: string | null;
        count: number;
        isOpen: boolean;
        onToggle: () => void;
        top: number;
        stuck: boolean;
        level: 0 | 1;
    }
>(function GroupHeaderButton({ field: rawField, value, count, isOpen, onToggle, top, stuck, level }, ref) {
    // C5 — el estado de la aprobación agrupa como una selección (chip con color).
    const field = rawField.type === 'approval' ? asDisplayField(rawField) : rawField;
    const labelText = formatBucketLabel(field, value);
    const fieldOptions = field.type === 'select' || field.type === 'multi_select' ? extractFieldOptions(field) : [];
    const multiValues = field.type === 'multi_select' ? parseMultiBucket(value) : null;
    const chipValues = multiValues !== null
        ? orderByCatalog(multiValues, fieldOptions)
        : value !== null ? [value] : [];
    const useOptionChip = field.type === 'select' || field.type === 'multi_select';
    const colorAccent = value === null ? 'imcrm-bg-muted' : 'imcrm-bg-primary/10';
    return (
        <button
            ref={ref}
            type="button"
            onClick={onToggle}
            data-testid={level === 1 ? 'imcrm-subgroup-header' : 'imcrm-group-header'}
            data-group-label={labelText}
            aria-expanded={isOpen}
            style={{ top }}
            className={cn(
                // El gris del mouse va ENCIMA del fondo (como imagen), no en su
                // lugar: con un color a medias se veían pasar las filas detrás.
                'imcrm-sticky imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-3 imcrm-rounded-md imcrm-bg-background imcrm-text-left hover:imcrm-bg-[linear-gradient(hsl(var(--imcrm-muted)/0.4),hsl(var(--imcrm-muted)/0.4))]',
                // El del subgrupo va por DEBAJO del de su grupo (que lo tapa
                // cuando la sección termina y se va).
                level === 1 ? 'imcrm-z-[29] imcrm-py-1.5 imcrm-pl-7 imcrm-pr-2' : 'imcrm-z-30 imcrm-px-2 imcrm-py-2',
                stuck && 'imcrm-rounded-none imcrm-shadow-[0_1px_0_hsl(var(--imcrm-border))]',
            )}
        >
            {isOpen ? (
                <ChevronDown className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
            ) : (
                <ChevronRight className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
            )}
            {level === 1 && (
                <span className="imcrm-text-[11px] imcrm-font-medium imcrm-text-muted-foreground">{field.label}</span>
            )}
            {field.type === 'team' && value !== null ? (
                <GroupTeamChips value={value} />
            ) : useOptionChip && value !== null ? (
                <span className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-1">
                    {chipValues.map((v) => (
                        <OptionChip
                            key={v}
                            opt={fieldOptions.find((o) => o.value === v)}
                            fallback={fieldOptions.find((o) => o.value === v)?.label ?? v}
                        />
                    ))}
                </span>
            ) : (
                <span
                    className={cn(
                        'imcrm-rounded-md imcrm-px-2.5 imcrm-py-1 imcrm-text-xs imcrm-font-semibold',
                        colorAccent,
                    )}
                >
                    {displayTypeOf(field.type) === 'user' && value !== null && /^[1-9]\d*$/.test(value) ? (
                        <GroupPersonName id={Number(value)} fallback={labelText} />
                    ) : (
                        labelText
                    )}
                </span>
            )}
            <span className="imcrm-text-xs imcrm-text-muted-foreground">
                {sprintf(
                    /* translators: %d count */
                    _n('%s registro', '%s registros', count),
                    formatNumber(count),
                )}
            </span>
        </button>
    );
});

/**
 * v0.1.287 — Un grupo de primer nivel con subgrupos («Y luego por»): su
 * encabezado queda fijo mientras se recorren TODOS sus subgrupos, y cada
 * subgrupo (con su tabla, su conteo y su pie) se pega debajo.
 */
function ParentGroupSection({
    groupByField,
    bucket,
    isOpen,
    onToggle,
    children,
}: {
    groupByField: FieldEntity;
    bucket: RecordGroupBucket & { sub_buckets?: RecordGroupBucket[] };
    isOpen: boolean;
    onToggle: () => void;
    children: (headerHeight: number) => ReactNode;
}): JSX.Element {
    const stickyTop = usePageStickyTop();
    const [headerEl, setHeaderEl] = useState<HTMLButtonElement | null>(null);
    const headerHeight = useElementHeight(headerEl);
    const [sentinelEl, setSentinelEl] = useState<HTMLDivElement | null>(null);
    const stuck = useStuckSentinel(sentinelEl, stickyTop);
    return (
        <section aria-expanded={isOpen} data-testid="imcrm-parent-group">
            <div ref={setSentinelEl} aria-hidden className="imcrm-h-px imcrm--mb-px" />
            <GroupHeaderButton
                ref={setHeaderEl}
                field={groupByField}
                value={bucket.value}
                count={bucket.count}
                isOpen={isOpen}
                onToggle={onToggle}
                top={stickyTop}
                stuck={stuck}
                level={0}
            />
            {isOpen && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-pt-1">
                    {children(headerHeight)}
                </div>
            )}
        </section>
    );
}

/** v0.1.287 — ¿Es la clave local de un SUBGRUPO (`["v:a","v:b"]`)? */
function isPairKey(key: string): boolean {
    return key.startsWith('[');
}

function parsePairKey(key: string): [string, string] | null {
    try {
        const v: unknown = JSON.parse(key);
        return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string'
            ? [v[0], v[1]]
            : null;
    } catch {
        return null;
    }
}

/** Clave local de un subgrupo: el par de claves locales (grupo, subgrupo). */
function pairLocalKey(groupKey: string, subKey: string): string {
    return JSON.stringify([groupKey, subKey]);
}

/** Clave del par en `expanded` del bundle (la misma `subGroupPairKey` del backend). */
function subGroupPairRawKey(group: string | null, sub: string | null): string {
    return JSON.stringify([group ?? '__null__', sub ?? '__null__']);
}

function bucketKey(bucket: RecordGroupBucket): string {
    return bucket.value === null ? '__null__' : `v:${bucket.value}`;
}

/**
 * Key crudo del bucket para hablar con el backend (bundle endpoint).
 * Diferencia con `bucketKey`: este NO usa el prefijo `v:` — el backend
 * espera el valor crudo o `__null__` para null. La key local
 * (`bucketKey`) se sigue usando para `collapsedGroups`/`openLocally`
 * para preservar compat con saved views existentes.
 */
function bucketRawKey(bucket: RecordGroupBucket): string {
    return bucket.value === null ? '__null__' : bucket.value;
}

/** Key local (`v:valor` / `__null__`) → key cruda del backend. */
function localToRawKey(key: string): string {
    return key.startsWith('v:') ? key.slice(2) : key;
}

/**
 * Etiqueta visible del bucket. Para `user` resolvería el display name
 * idealmente, pero aún no tenemos hook de users — mostramos el id por
 * ahora. Iteraremos.
 */
function formatBucketLabel(field: FieldEntity, value: string | null): string {
    if (value === null) return __('(Sin valor)');
    // v0.1.200 — un derivado se agrupa por su valor como texto; la etiqueta
    // se formatea con el campo del OTRO lado (moneda con sus decimales, la
    // etiqueta de la opción, la fecha en el formato de la empresa), que es
    // exactamente lo que muestra la celda.
    if (field.type === 'rollup') return formatBucketLabel(rollupDisplayField(field), value);
    // Fórmulas (A1): como el tipo de su resultado (sí/no, fecha…).
    // C5 — la aprobación como selección; A9 — el progreso del checklist como porcentaje.
    if (field.type === 'formula' || field.type === 'approval' || field.type === 'checklist_progress') {
        return formatBucketLabel(asDisplayField(field), value);
    }
    // v0.1.291 — el tiempo registrado agrupa por minutos: se lee como duración.
    if (field.type === 'time_tracked') {
        const n = Number(value);
        return Number.isFinite(n) ? formatDuration(n) || '0m' : value;
    }
    if (field.type === 'lookup') {
        const display = lookupDisplayField(field);
        if (!display) return value;
        // El backend une los vinculados con ", " — se formatea cada uno.
        return value
            .split(', ')
            .map((v) => formatBucketLabel(display, v))
            .join(', ');
    }
    if (field.type === 'checkbox') {
        return value === '1' || value === 'true' ? __('Sí') : __('No');
    }
    // C1 — el nombre de cada equipo lo pone el encabezado (`GroupTeamChips`);
    // esto es el texto accesible de respaldo.
    if (field.type === 'team') {
        const ids = parseTeamGroupKey(value);
        return ids.length === 0 ? __('(Sin valor)') : ids.map((id) => sprintf(__('Equipo %d'), id)).join(' + ');
    }
    // v0.1.300 — «Creado/Modificado por»: el 0 es un cambio del sistema
    // (automatización, sincronización); el resto, la persona (ver GroupPersonName).
    if ((field.type === 'created_by' || field.type === 'updated_by') && value === '0') return __('Sistema');
    if (field.type === 'select' || field.type === 'multi_select') {
        // Buscar label en field.config.options
        const options = (field.config as { options?: Array<{ value: string; label: string }> })
            .options;
        const labelOf = (v: string): string =>
            (Array.isArray(options) ? options.find((o) => o.value === v)?.label : undefined) ?? v;
        // v0.1.190 — multi_select: la combinación, etiquetas unidas.
        const set = field.type === 'multi_select' ? parseMultiBucket(value) : null;
        if (set !== null) return orderByCatalog(set, Array.isArray(options) ? options : []).map(labelOf).join(' + ');
        return labelOf(value);
    }
    // v0.1.300 — las fechas de sistema agrupan por día (en la zona de la empresa).
    if (displayTypeOf(field.type) === 'date' || displayTypeOf(field.type) === 'datetime') {
        // Etiqueta del grupo: solo la fecha, en el orden del workspace.
        return formatDateStr(value);
    }
    return value;
}

/** C1 — Los chips de los equipos de un grupo (`[3, 7]`), con su icono y color. */
function GroupTeamChips({ value }: { value: string }): JSX.Element {
    const { map: teams, loaded } = useTeamDirectory();
    const ids = parseTeamGroupKey(value);
    return <TeamChips ids={ids} teams={teams} known={loaded} wrap />;
}

/** v0.1.300 — Nombre de la persona del grupo (campo persona o «Creado/Modificado por»). */
function GroupPersonName({ id, fallback }: { id: number; fallback: string }): JSX.Element {
    const user = useWpUser(id > 0 ? id : null);
    return <>{user.data?.display_name || fallback}</>;
}

/**
 * v0.1.224 — memoizada: la página se re-dibuja con cada letra del buscador
 * (el input vive ahí), y sin esto cada letra re-dibujaba todas las filas de
 * todos los grupos. Los callbacks que recibe son de identidad estable
 * (`useEventCallback` en RecordsPage), así que sólo se re-dibuja cuando
 * cambian sus datos.
 */
export const GroupedTableView = memo(GroupedTableViewImpl);
