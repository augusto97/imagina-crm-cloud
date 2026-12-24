import { useEffect, useRef, useState } from 'react';
import { pickStatusField, type ViewColorRule } from '@imagina-base/shared';
import { Link } from 'react-router';
import {
    ArchiveRestore,
    Bot,
    CalendarDays,
    Check,
    Columns3,
    GanttChart,
    Gauge,
    Copy,
    Download,
    FileUp,
    Filter,
    FileSpreadsheet,
    Grid3x3,
    Group,
    History,
    Hourglass,
    Layers,
    Lightbulb,
    MousePointerClick,
    Paintbrush,
    Pin,
    Settings,
    Star,
    Store,
    Trash2,
    WrapText,
    Zap,
    Wand2,
    Timer,
    QrCode,
} from 'lucide-react';

import { useConfirm } from '@/components/ui/confirm-dialog';
import { Select } from '@/components/ui/select';
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { useDeleteSavedView, useUpdateSavedView } from '@/hooks/useSavedViews';
import { useTrashedToast } from '@/hooks/useTrash';
import { downloadTimeCsv } from '@/hooks/useTimeTracking';
import { copyText } from '@/lib/copyText';
import { __, sprintf } from '@/lib/i18n';
import { lazyDialog } from '@/lib/lazyDialog';
import { cn } from '@/lib/utils';
import { smoothScroll } from '@/lib/motion';
import type { FieldEntity } from '@/types/field';
import { countConditions, isGroupableField, type FilterTree } from '@/types/record';

import { activeFilterTree } from '../activeFilters';
import type { RowDensity, RowFontSize } from '../recordsState';

/** Las tres densidades de fila que puede elegir quien mira la vista. */
const DENSITIES: Array<{ id: RowDensity; label: string }> = [
    { id: 'compact', label: __('Compacta') },
    { id: 'normal', label: __('Normal') },
    { id: 'comfortable', label: __('Cómoda') },
];

/** Tamaños de letra de la tabla (v0.1.141), a la par de la densidad. */
const FONT_SIZES: Array<{ id: RowFontSize; label: string }> = [
    { id: 'sm', label: __('Chica') },
    { id: 'md', label: __('Normal') },
    { id: 'lg', label: __('Grande') },
];
import type { SavedViewEntity } from '@/types/view';

import { FiltersPanel } from '../FiltersPanel';
import { ColorRulesEditor } from './ColorRulesEditor';

const ColumnsConfigDialog = lazyDialog(() => import('./ColumnsConfigDialog').then((m) => ({ default: m.ColumnsConfigDialog })));

interface ViewSettingsSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    listId: number;
    listSlug: string;
    fields: FieldEntity[];
    /** Vista guardada activa, o null si se está viendo "Todos". */
    activeView: SavedViewEntity | null;
    onSelectView: (view: SavedViewEntity | null) => void;

    filterTree: FilterTree;
    onFilterTreeChange: (next: FilterTree) => void;
    columnVisibility: Record<string, boolean>;
    onColumnVisibilityChange: (next: Record<string, boolean>) => void;
    columnOrder: string[];
    onColumnOrderChange: (next: string[]) => void;
    groupByFieldId: number | null;
    onGroupByFieldIdChange: (next: number | null) => void;
    /** Agrupar no aplica en kanban/calendario/tarjetas. */
    canGroup: boolean;
    /**
     * Tipo de la vista abierta (v0.1.142). El panel mostraba TODOS los
     * ajustes en todas las vistas: densidad, letra, ajustar texto, hoja de
     * cálculo y columnas no significan nada en kanban, calendario o
     * tarjetas, y ver ahí controles que no hacen nada confunde.
     */
    viewType: 'table' | 'kanban' | 'calendar' | 'cards' | 'gantt' | 'workload';
    wrapText: boolean;
    spreadsheet: boolean;
    onSpreadsheetChange: (next: boolean) => void;
    density: RowDensity | null;
    onDensityChange: (next: RowDensity | null) => void;
    fontSize: RowFontSize | null;
    onFontSizeChange: (next: RowFontSize | null) => void;
    /** v0.1.295 — un click edita la celda (en vez de elegirla). */
    singleClickEdit?: boolean;
    onSingleClickEditChange?: (next: boolean) => void;
    onWrapTextChange: (next: boolean) => void;

    canManageList: boolean;
    canManageAutomations: boolean;
    canImport: boolean;
    canExport: boolean;
    onImport: () => void;
    onExport: () => void;
    /** v0.1.216 — edición masiva de todo lo que coincide con la vista. */
    canBulkEdit: boolean;
    onBulkEdit: () => void;
    /** v0.1.217 — lista de productos de una tienda: editar EN WooCommerce. */
    onStoreBulk?: () => void;
    /** v0.1.223 — crear variaciones en lote en la tienda. */
    onStoreVariations?: () => void;
    /** v0.1.218 — historial de ediciones masivas (con deshacer). */
    onBulkHistory?: () => void;
    /** v0.1.219 — actualizar registros existentes desde un archivo. */
    onCsvUpdate?: () => void;
    /** v0.1.220 — eliminar todo lo que coincide con la vista (vista previa + deshacer). */
    onDeleteMatching?: () => void;
    /** v0.1.344 — imprimir etiquetas con QR de todo lo que muestra la vista. */
    onPrintLabels?: () => void;
    /** v0.1.341 — sugerencias para esta lista (admin y gerente). */
    onSuggestions?: () => void;
    /** A14 (v0.1.445) — panel «Duplicados» (buscar, fusionar, reglas). */
    onDuplicates?: () => void;
    /** v0.1.456 — pedirle a un agente de IA que trabaje en todo lo que coincide (en lote). */
    onAskAgent?: () => void;
    /** v0.1.287 — segundo nivel de agrupación («Y luego por»). */
    subGroupByFieldId?: number | null;
    onSubGroupByFieldIdChange?: (next: number | null) => void;
    /** v0.1.287 — reglas de color de filas/celdas. */
    colorRules?: ViewColorRule[];
    onColorRulesChange?: (next: ViewColorRule[]) => void;
    /** v0.1.287 — columnas fijas a la izquierda (`null` = sólo la primera). */
    frozenColumns?: number | null;
    onFrozenColumnsChange?: (next: number | null) => void;
    /** v0.1.287 — abrir el panel directo en una sección (atajo del menú de la columna). */
    focusSection?: { section: 'colors'; n: number } | null;
    /** v0.1.297 — kanban: abre «Configurar tablero» (carriles, totales, tarjetas, límites, reglas). */
    onConfigureBoard?: () => void;
    /** B4 — calendario: abre «Configurar calendario» (fechas, colores, horario, vista por defecto). */
    onConfigureCalendar?: () => void;
}

/**
 * "Personalizar vista" (v0.1.127) — el panel del engranaje, al estilo de
 * ClickUp.
 *
 * Antes cada ajuste de la vista vivía en su propio botón de la toolbar
 * (Filtros, Columnas, Agrupar) y las acciones de la lista estaban
 * repartidas entre el breadcrumb y el menú de la pestaña. Aquí están
 * TODOS juntos, con su valor actual visible de un vistazo: cuántos
 * campos se muestran, cuántas condiciones filtran, por qué campo se
 * agrupa. Los controles son los MISMOS de siempre (mismo estado, misma
 * persistencia en la vista guardada) — sólo cambió dónde viven.
 */
export function ViewSettingsSheet({
    open,
    onOpenChange,
    listId,
    listSlug,
    fields,
    activeView,
    onSelectView,
    filterTree,
    onFilterTreeChange,
    columnVisibility,
    onColumnVisibilityChange,
    columnOrder,
    onColumnOrderChange,
    groupByFieldId,
    onGroupByFieldIdChange,
    canGroup,
    viewType,
    wrapText,
    spreadsheet,
    onSpreadsheetChange,
    density,
    onDensityChange,
    fontSize,
    onFontSizeChange,
    singleClickEdit = false,
    onSingleClickEditChange,
    onWrapTextChange,
    canManageList,
    canManageAutomations,
    canImport,
    canExport,
    onImport,
    onExport,
    canBulkEdit,
    onBulkEdit,
    onStoreBulk,
    onStoreVariations,
    onBulkHistory,
    onCsvUpdate,
    onDeleteMatching,
    onPrintLabels,
    onSuggestions,
    onDuplicates,
    onAskAgent,
    subGroupByFieldId = null,
    onSubGroupByFieldIdChange,
    colorRules = [],
    onColorRulesChange,
    frozenColumns = null,
    onFrozenColumnsChange,
    focusSection = null,
    onConfigureBoard,
    onConfigureCalendar,
}: ViewSettingsSheetProps): JSX.Element {
    const update = useUpdateSavedView(listId);
    const remove = useDeleteSavedView(listId);
    const confirm = useConfirm();
    const toast = useToast();
    const trashed = useTrashedToast();

    const [columnsOpen, setColumnsOpen] = useState(false);
    const [filtersOpen, setFiltersOpen] = useState(false);
    // Sólo la tabla tiene filas, columnas y densidad.
    const isTable = viewType === 'table';
    const [copied, setCopied] = useState(false);
    const [colorsOpen, setColorsOpen] = useState(false);
    const colorsRef = useRef<HTMLDivElement>(null);
    // "Colorear filas según esta columna…" (menú de la columna) abre aquí,
    // con la sección de colores desplegada y a la vista.
    useEffect(() => {
        if (!focusSection) return;
        setColorsOpen(true);
        const t = window.setTimeout(() => colorsRef.current?.scrollIntoView({ block: 'start', behavior: smoothScroll() }), 150);
        return () => window.clearTimeout(t);
    }, [focusSection]);

    const hiddenCount = Object.values(columnVisibility).filter((v) => v === false).length;
    // +2 por las columnas fijas (ID y actualizado); las de relación no se
    // listan en la tabla.
    const totalColumns = fields.filter((f) => f.type !== 'relation').length + 2;
    const visibleColumns = Math.max(0, totalColumns - hiddenCount);
    const conditionCount = countConditions(activeFilterTree(filterTree, fields));
    // v0.1.200 — un lookup hacia un `computed` no tiene expresión SQL, así
    // que tampoco se puede agrupar por él: se cae solo de la lista en vez de
    // ofrecer una agrupación que el backend rechaza.
    const groupable = fields.filter(
        (f) =>
            isGroupableField(f)
            && (f.type !== 'lookup'
                || (f.through?.target_field != null && f.through.target_field.type !== 'computed')),
    );
    const groupField = groupByFieldId !== null ? fields.find((f) => f.id === groupByFieldId) : null;
    const subGroupField = subGroupByFieldId !== null ? fields.find((f) => f.id === subGroupByFieldId) : null;
    // Columnas fijas: hasta cuántas se pueden fijar (las visibles, con tope).
    const maxFrozen = Math.min(10, visibleColumnsCount(fields, columnVisibility));
    const activeRules = colorRules.filter((r) => r.enabled).length;

    const handleCopyLink = async (): Promise<void> => {
        try {
            await copyText(window.location.href);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            /* portapapeles bloqueado — no-op */
        }
    };

    const handleSetDefault = async (): Promise<void> => {
        if (!activeView) return;
        await update.mutateAsync({ id: activeView.id, is_default: !activeView.is_default });
        toast.success(
            activeView.is_default ? __('Ya no es la vista por defecto') : __('Vista por defecto'),
        );
    };

    const handleDelete = async (): Promise<void> => {
        if (!activeView) return;
        const okToDelete = await confirm({
            title: sprintf(
                /* translators: %s: saved view name */
                __('¿Eliminar la vista "%s"?'),
                activeView.name,
            ),
            description: __('Se borra la vista, no los registros. Va a la papelera: puedes recuperarla durante 30 días.'),
            confirmLabel: __('Eliminar vista'),
            destructive: true,
        });
        if (!okToDelete) return;
        await remove.mutateAsync(activeView.id);
        trashed({ type: 'view', id: activeView.id, name: activeView.name });
        onSelectView(null);
        onOpenChange(false);
    };

    return (
        <>
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetContent side="right" className="sm:imcrm-w-[420px]">
                    <SheetHeader>
                        <SheetTitle>{__('Personalizar vista')}</SheetTitle>
                    </SheetHeader>
                    <SheetBody className="imcrm-flex imcrm-flex-col imcrm-gap-5">
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                            {activeView
                                ? sprintf(
                                      /* translators: %s: saved view name */
                                      __('Estás viendo «%s». Los cambios se guardan en la vista desde la barra de pestañas.'),
                                      activeView.name,
                                  )
                                : __('Estás viendo todos los registros. Guarda estos ajustes como una vista para volver a ellos.')}
                        </p>

                        {isTable && (
                        <Group_ label={__('Densidad y letra')}>
                            {/* v0.1.140 — la hoja de cálculo arrancaba fija en
                                compacta y para algunos era demasiado apretada:
                                ahora cada vista guarda cuánto respira. */}
                            <div className="imcrm-flex imcrm-gap-1 imcrm-px-1 imcrm-py-1">
                                {DENSITIES.map((d) => {
                                    const active = (density ?? (spreadsheet ? 'compact' : 'normal')) === d.id;
                                    return (
                                        <button
                                            key={d.id}
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() => onDensityChange(d.id)}
                                            className={cn(
                                                'imcrm-flex-1 imcrm-rounded-md imcrm-border imcrm-px-2 imcrm-py-1.5 imcrm-text-xs imcrm-transition-colors',
                                                active
                                                    ? 'imcrm-border-primary imcrm-bg-primary/10 imcrm-font-medium imcrm-text-primary'
                                                    : 'imcrm-border-border imcrm-text-muted-foreground hover:imcrm-bg-accent',
                                            )}
                                        >
                                            {d.label}
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="imcrm-flex imcrm-gap-1 imcrm-px-1 imcrm-pb-1">
                                {FONT_SIZES.map((f) => {
                                    const active = (fontSize ?? (spreadsheet ? 'sm' : 'md')) === f.id;
                                    return (
                                        <button
                                            key={f.id}
                                            type="button"
                                            aria-pressed={active}
                                            aria-label={sprintf(
                                                /* translators: %s: font size name */
                                                __('Letra %s'),
                                                f.label,
                                            )}
                                            onClick={() => onFontSizeChange(f.id)}
                                            className={cn(
                                                'imcrm-flex-1 imcrm-rounded-md imcrm-border imcrm-px-2 imcrm-py-1.5 imcrm-transition-colors',
                                                f.id === 'sm' && 'imcrm-text-[11px]',
                                                f.id === 'md' && 'imcrm-text-[13px]',
                                                f.id === 'lg' && 'imcrm-text-[15px]',
                                                active
                                                    ? 'imcrm-border-primary imcrm-bg-primary/10 imcrm-font-medium imcrm-text-primary'
                                                    : 'imcrm-border-border imcrm-text-muted-foreground hover:imcrm-bg-accent',
                                            )}
                                        >
                                            {f.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </Group_>
                        )}

                        {isTable && (
                        <Group_ label={__('Mostrar')}>
                            <ToggleRow
                                icon={WrapText}
                                label={__('Ajustar texto')}
                                hint={__('Muestra el contenido completo en varias líneas.')}
                                checked={wrapText}
                                onChange={onWrapTextChange}
                            />
                            {/* La hoja de cálculo no convive con la
                                agrupación: es una grilla plana. */}
                            {groupByFieldId === null && (
                                <ToggleRow
                                    icon={Grid3x3}
                                    label={__('Hoja de cálculo')}
                                    hint={__('Numera las filas y dibuja la cuadrícula.')}
                                    checked={spreadsheet}
                                    onChange={onSpreadsheetChange}
                                />
                            )}
                            {onSingleClickEditChange && (
                                <ToggleRow
                                    icon={MousePointerClick}
                                    label={__('Editar con un click')}
                                    hint={
                                        singleClickEdit
                                            ? __('Un click abre el editor de la celda. Para elegir celdas y copiar, usa Mayús + clic o arrastra.')
                                            : __('Apagado: un click elige la celda (como en Excel) y se edita con doble click, Enter o escribiendo.')
                                    }
                                    checked={singleClickEdit}
                                    onChange={onSingleClickEditChange}
                                />
                            )}
                            <ToggleRow
                                icon={Columns3}
                                label={__('Columna de número')}
                                hint={__('El identificador de cada registro.')}
                                checked={columnVisibility['id'] !== false}
                                onChange={(v) =>
                                    onColumnVisibilityChange({ ...columnVisibility, id: v })
                                }
                            />
                            {/* v0.1.511 (A18b) — la tabla agrupada arma sus
                                filas aparte: la columna es de la tabla plana. */}
                            {groupByFieldId === null && pickStatusField(fields) !== null && (
                                <ToggleRow
                                    icon={Hourglass}
                                    label={__('Tiempo en el estado')}
                                    hint={__('Una columna con cuánto lleva cada registro en su estado actual.')}
                                    checked={columnVisibility.status_since === true}
                                    onChange={(v) => {
                                        // Apagada = sin la clave (no cuenta como «columna oculta»).
                                        const { status_since: _omit, ...rest } = columnVisibility;
                                        onColumnVisibilityChange(v ? { ...rest, status_since: true } : rest);
                                    }}
                                />
                            )}
                            {onFrozenColumnsChange && (
                                <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-px-1 imcrm-py-1.5">
                                    <span className="imcrm-flex imcrm-min-w-0 imcrm-items-start imcrm-gap-2">
                                        <Pin className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                                        <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-col">
                                            <span className="imcrm-text-sm">{__('Columnas fijas')}</span>
                                            <span className="imcrm-text-xs imcrm-text-muted-foreground">
                                                {__('Quedan a la vista al desplazarte hacia los lados.')}
                                            </span>
                                        </span>
                                    </span>
                                    <Select
                                        aria-label={__('Columnas fijas')}
                                        className="imcrm-h-8 imcrm-w-[150px] imcrm-shrink-0"
                                        value={frozenColumns ?? ''}
                                        onChange={(e) =>
                                            onFrozenColumnsChange(e.target.value === '' ? null : parseInt(e.target.value, 10))
                                        }
                                    >
                                        <option value="">{__('Sólo la primera')}</option>
                                        {Array.from({ length: Math.max(0, maxFrozen - 1) }, (_, k) => k + 2).map((n) => (
                                            <option key={n} value={n}>
                                                {sprintf(__('Las primeras %d'), n)}
                                            </option>
                                        ))}
                                    </Select>
                                </div>
                            )}
                        </Group_>
                        )}

                        {isTable && onColorRulesChange && (
                        <div ref={colorsRef}>
                        <Group_ label={__('Colores')}>
                            <RowButton
                                icon={Paintbrush}
                                label={__('Colorear filas')}
                                value={
                                    colorRules.length === 0
                                        ? __('Ninguna regla')
                                        : sprintf(
                                              /* translators: %d: active color rule count */
                                              __('%d activa(s)'),
                                              activeRules,
                                          )
                                }
                                expanded={colorsOpen}
                                onClick={() => setColorsOpen((v) => !v)}
                            />
                            {colorsOpen && (
                                <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-muted/20 imcrm-p-3">
                                    <ColorRulesEditor
                                        listId={listId}
                                        fields={fields}
                                        rules={colorRules}
                                        onChange={onColorRulesChange}
                                    />
                                </div>
                            )}
                        </Group_>
                        </div>
                        )}

                        <Group_ label={__('Qué se ve y en qué orden')}>
                            {/* Las columnas son de la tabla: en kanban,
                                calendario y tarjetas los campos visibles se
                                eligen en el diálogo propio de la vista. */}
                            {isTable && (
                                <RowButton
                                    icon={Columns3}
                                    label={__('Campos')}
                                    value={sprintf(
                                        /* translators: %d: visible column count */
                                        __('%d en pantalla'),
                                        visibleColumns,
                                    )}
                                    onClick={() => setColumnsOpen(true)}
                                />
                            )}

                            {/* B4 — en el calendario, lo propio (fechas, colores, horario) vive en su diálogo. */}
                            {viewType === 'calendar' && onConfigureCalendar && (
                                <RowButton
                                    icon={CalendarDays}
                                    label={__('Calendario')}
                                    value={__('Fechas, colores, horario y vista por defecto')}
                                    onClick={onConfigureCalendar}
                                />
                            )}

                            {/* v0.1.297 — en el kanban, lo propio del tablero vive en su diálogo. */}
                            {viewType === 'kanban' && onConfigureBoard && (
                                <RowButton
                                    icon={Columns3}
                                    label={__('Tablero')}
                                    value={__('Carriles, totales, tarjetas y reglas')}
                                    onClick={onConfigureBoard}
                                />
                            )}

                            {/* B2 — en la carga, persona, fechas, qué se mide y personas viven en su diálogo. */}
                            {viewType === 'workload' && onConfigureBoard && (
                                <RowButton
                                    icon={Gauge}
                                    label={__('Carga de trabajo')}
                                    value={__('Persona, fechas, qué se mide y quién se ve')}
                                    onClick={onConfigureBoard}
                                />
                            )}

                            {/* B1 — en el Gantt, fechas, grupos, colores y columnas viven en su diálogo. */}
                            {viewType === 'gantt' && onConfigureBoard && (
                                <RowButton
                                    icon={GanttChart}
                                    label={__('Gantt')}
                                    value={__('Fechas, grupos, colores, columnas y reprogramación')}
                                    onClick={onConfigureBoard}
                                />
                            )}

                            <RowButton
                                icon={Filter}
                                label={__('Filtro')}
                                value={
                                    conditionCount === 0
                                        ? __('Ninguno')
                                        : sprintf(
                                              /* translators: %d: filter condition count */
                                              __('%d condición(es)'),
                                              conditionCount,
                                          )
                                }
                                expanded={filtersOpen}
                                onClick={() => setFiltersOpen((v) => !v)}
                            />
                            {filtersOpen && (
                                <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-muted/20 imcrm-p-3">
                                    <FiltersPanel
                                        inline
                                        skipsIncomplete
                                        listId={listId}
                                        fields={fields}
                                        tree={filterTree}
                                        onChange={onFilterTreeChange}
                                    />
                                </div>
                            )}

                            {canGroup && (
                                <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-px-1 imcrm-py-1.5">
                                    <span className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                                        <Group className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" aria-hidden />
                                        {__('Agrupar por')}
                                    </span>
                                    <Select
                                        aria-label={__('Agrupar por')}
                                        className="imcrm-h-8 imcrm-w-[190px]"
                                        value={groupByFieldId ?? ''}
                                        onChange={(e) =>
                                            onGroupByFieldIdChange(
                                                e.target.value === '' ? null : parseInt(e.target.value, 10),
                                            )
                                        }
                                    >
                                        <option value="">{__('Sin agrupar')}</option>
                                        {groupable.map((f) => (
                                            <option key={f.id} value={f.id}>
                                                {f.label}
                                            </option>
                                        ))}
                                    </Select>
                                </div>
                            )}
                            {/* v0.1.287 — segundo nivel: cada grupo se parte en
                                subgrupos. Sólo en la tabla agrupada (la hoja de
                                cálculo no agrupa). */}
                            {canGroup && isTable && groupField && !spreadsheet && onSubGroupByFieldIdChange && (
                                <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-px-1 imcrm-py-1.5">
                                    <span className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-pl-6 imcrm-text-sm">
                                        {__('Y luego por')}
                                    </span>
                                    <Select
                                        aria-label={__('Y luego por')}
                                        className="imcrm-h-8 imcrm-w-[190px]"
                                        value={subGroupByFieldId ?? ''}
                                        onChange={(e) =>
                                            onSubGroupByFieldIdChange(
                                                e.target.value === '' ? null : parseInt(e.target.value, 10),
                                            )
                                        }
                                    >
                                        <option value="">{__('Un solo nivel')}</option>
                                        {groupable
                                            .filter((f) => f.id !== groupByFieldId)
                                            .map((f) => (
                                                <option key={f.id} value={f.id}>
                                                    {f.label}
                                                </option>
                                            ))}
                                    </Select>
                                </div>
                            )}
                            {canGroup && groupField && (
                                <p className="imcrm-px-1 imcrm-text-xs imcrm-text-muted-foreground">
                                    {subGroupField
                                        ? sprintf(
                                              /* translators: 1: field label, 2: second field label */
                                              __('Las filas se agrupan por «%1$s» y, dentro de cada grupo, por «%2$s».'),
                                              groupField.label,
                                              subGroupField.label,
                                          )
                                        : sprintf(
                                              /* translators: %s: field label */
                                              __('Las filas se agrupan por «%s».'),
                                              groupField.label,
                                          )}
                                </p>
                            )}
                        </Group_>

                        {activeView && (
                            <Group_ label={__('Esta vista')}>
                                <ToggleRow
                                    icon={Star}
                                    label={__('Abrir esta vista por defecto')}
                                    checked={activeView.is_default}
                                    onChange={() => void handleSetDefault()}
                                    disabled={update.isPending}
                                />
                                <RowButton
                                    icon={copied ? Check : Copy}
                                    label={copied ? __('¡Enlace copiado!') : __('Copiar enlace de la vista')}
                                    onClick={() => void handleCopyLink()}
                                />
                                <RowButton
                                    icon={Trash2}
                                    label={__('Eliminar vista')}
                                    danger
                                    onClick={() => void handleDelete()}
                                />
                            </Group_>
                        )}

                        <Group_ label={__('La lista')}>
                            {onSuggestions && (
                                <RowButton
                                    icon={Lightbulb}
                                    label={__('Sugerencias para esta lista')}
                                    tour="view-settings-suggestions"
                                    value={__('Vistas, tableros y más')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onSuggestions();
                                    }}
                                />
                            )}
                            {onDuplicates && (
                                <RowButton
                                    icon={Copy}
                                    label={__('Buscar duplicados')}
                                    tour="view-settings-duplicates"
                                    value={__('Fusionar en uno')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onDuplicates();
                                    }}
                                />
                            )}
                            {canExport && (
                                <RowButton
                                    icon={Download}
                                    label={__('Exportar registros')}
                                    tour="view-settings-export"
                                    value={__('Excel o CSV')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onExport();
                                    }}
                                />
                            )}
                            {/* v0.1.291 — las entradas del registro de tiempo (si la lista lo usa). */}
                            {canExport && fields.some((f) => f.type === 'time_tracked') && (
                                <RowButton
                                    icon={Timer}
                                    label={__('Exportar tiempo registrado')}
                                    value={__('CSV con cada entrada')}
                                    onClick={() => {
                                        void downloadTimeCsv(listSlug).catch((err) =>
                                            toast.error(__('No se pudo exportar'), err instanceof Error ? err.message : ''),
                                        );
                                    }}
                                />
                            )}
                            {onStoreBulk && (
                                <RowButton
                                    icon={Store}
                                    label={__('Editar en la tienda')}
                                    value={__('Precios, stock, categorías, atributos…')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onStoreBulk();
                                    }}
                                />
                            )}
                            {onStoreVariations && (
                                <RowButton
                                    icon={Layers}
                                    label={__('Crear variaciones')}
                                    value={__('Combinaciones de atributos')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onStoreVariations();
                                    }}
                                />
                            )}
                            {canBulkEdit && (
                                <RowButton
                                    icon={Wand2}
                                    label={__('Edición masiva')}
                                    tour="view-settings-bulk-edit"
                                    value={__('Todo lo que coincide')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onBulkEdit();
                                    }}
                                />
                            )}
                            {onCsvUpdate && (
                                <RowButton
                                    icon={FileSpreadsheet}
                                    label={__('Actualizar desde un archivo')}
                                    tour="view-settings-update-file"
                                    value={__('Por ID o SKU')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onCsvUpdate();
                                    }}
                                />
                            )}
                            {onAskAgent && (
                                <RowButton
                                    icon={Bot}
                                    label={__('Pedir a un agente')}
                                    tour="view-settings-agent"
                                    value={__('Todo lo que coincide')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onAskAgent();
                                    }}
                                />
                            )}
                            {onPrintLabels && (
                                <RowButton
                                    icon={QrCode}
                                    label={__('Imprimir etiquetas con QR')}
                                    tour="view-settings-labels"
                                    value={__('Todo lo que coincide')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onPrintLabels();
                                    }}
                                />
                            )}
                            {onDeleteMatching && (
                                <RowButton
                                    icon={Trash2}
                                    label={__('Eliminar lo que coincide')}
                                    value={__('Con vista previa y deshacer')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onDeleteMatching();
                                    }}
                                />
                            )}
                            {onBulkHistory && (
                                <RowButton
                                    icon={History}
                                    label={__('Historial de ediciones masivas')}
                                    value={__('Deshacer')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onBulkHistory();
                                    }}
                                />
                            )}
                            {canImport && (
                                <RowButton
                                    icon={FileUp}
                                    label={__('Importar registros')}
                                    tour="view-settings-import"
                                    value={__('CSV o Excel')}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onImport();
                                    }}
                                />
                            )}
                            {/* Papelera: los registros borrados de ESTA lista (cada quien ve los suyos
                                y los de esta lista que puede ver; restaurar lo decide el backend). */}
                            <RowLink
                                icon={ArchiveRestore}
                                label={__('Registros borrados')}
                                value={__('Papelera')}
                                to={`/settings?s=papelera&list=${listId}&type=record`}
                                onNavigate={() => onOpenChange(false)}
                            />
                            {canManageAutomations && (
                                <RowLink
                                    icon={Zap}
                                    label={__('Automatizaciones')}
                                    to={`/lists/${listSlug}/automations`}
                                    onNavigate={() => onOpenChange(false)}
                                />
                            )}
                            {canManageList && (
                                <RowLink
                                    icon={Settings}
                                    label={__('Configurar la lista')}
                                    value={__('Campos, permisos…')}
                                    to={`/lists/${listSlug}/edit`}
                                    onNavigate={() => onOpenChange(false)}
                                />
                            )}
                        </Group_>
                    </SheetBody>
                </SheetContent>
            </Sheet>

            <ColumnsConfigDialog
                open={columnsOpen}
                onOpenChange={setColumnsOpen}
                fields={fields}
                columnOrder={columnOrder}
                visibility={columnVisibility}
                onApply={(next) => {
                    onColumnOrderChange(next.columnOrder);
                    onColumnVisibilityChange(next.visibility);
                }}
            />
        </>
    );
}

/** Cuántas columnas se ven en la tabla (campos visibles + ID/Actualizado). */
function visibleColumnsCount(fields: FieldEntity[], visibility: Record<string, boolean>): number {
    const ids = [...fields.map((f) => f.slug), 'id', 'updated_at'];
    return ids.filter((id) => visibility[id] !== false).length;
}

/** Bloque con título, como los grupos separados por línea de ClickUp. */
function Group_({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-border-t imcrm-border-border imcrm-pt-3 first:imcrm-border-t-0 first:imcrm-pt-0">
            <h3 className="imcrm-px-1 imcrm-text-[11px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">
                {label}
            </h3>
            {children}
        </section>
    );
}

function ToggleRow({
    icon: Icon,
    label,
    hint,
    checked,
    onChange,
    disabled,
}: {
    icon: typeof Columns3;
    label: string;
    hint?: string;
    checked: boolean;
    onChange: (next: boolean) => void;
    disabled?: boolean;
}): JSX.Element {
    return (
        <label
            className={cn(
                'imcrm-flex imcrm-cursor-pointer imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-rounded-md imcrm-px-1 imcrm-py-1.5 hover:imcrm-bg-accent/30',
                disabled && 'imcrm-cursor-not-allowed imcrm-opacity-60',
            )}
        >
            <span className="imcrm-flex imcrm-min-w-0 imcrm-items-start imcrm-gap-2">
                <Icon className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-col">
                    <span className="imcrm-text-sm">{label}</span>
                    {hint !== undefined && (
                        <span className="imcrm-text-xs imcrm-text-muted-foreground">{hint}</span>
                    )}
                </span>
            </span>
            <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
                className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-rounded imcrm-border-input"
            />
        </label>
    );
}

function RowButton({
    icon: Icon,
    label,
    value,
    onClick,
    expanded,
    danger,
    tour,
}: {
    icon: typeof Columns3;
    label: string;
    value?: string;
    onClick: () => void;
    expanded?: boolean;
    danger?: boolean;
    /** Fase 7 — ancla de los recorridos. */
    tour?: string;
}): JSX.Element {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-expanded={expanded}
            data-tour={tour}
            className={cn(
                'imcrm-flex imcrm-w-full imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-rounded-md imcrm-px-1 imcrm-py-1.5 imcrm-text-left hover:imcrm-bg-accent/30',
                danger && 'imcrm-text-destructive hover:imcrm-bg-destructive/10',
            )}
        >
            <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2">
                <Icon
                    className={cn(
                        'imcrm-h-4 imcrm-w-4 imcrm-shrink-0',
                        danger ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground',
                    )}
                    aria-hidden
                />
                <span className="imcrm-truncate imcrm-text-sm">{label}</span>
            </span>
            {value !== undefined && (
                <span className="imcrm-shrink-0 imcrm-text-xs imcrm-text-muted-foreground">{value}</span>
            )}
        </button>
    );
}

function RowLink({
    icon: Icon,
    label,
    value,
    to,
    onNavigate,
}: {
    icon: typeof Columns3;
    label: string;
    value?: string;
    to: string;
    onNavigate: () => void;
}): JSX.Element {
    return (
        <Link
            to={to}
            onClick={onNavigate}
            className="imcrm-flex imcrm-w-full imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-rounded-md imcrm-px-1 imcrm-py-1.5 hover:imcrm-bg-accent/30"
        >
            <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2">
                <Icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                <span className="imcrm-truncate imcrm-text-sm">{label}</span>
            </span>
            {value !== undefined && (
                <span className="imcrm-shrink-0 imcrm-text-xs imcrm-text-muted-foreground">{value}</span>
            )}
        </Link>
    );
}
