import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PublicShareBanner } from '@/components/PublicShareBanner';
import { usePublicDashboard } from '@/hooks/useDashboardSharing';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, BarChart3, CalendarRange, Check, Copy, FileDown, Filter, LayoutTemplate, Loader2, Mail, MonitorPlay, MoreHorizontal, Move, Pencil, Plus, Settings, Share2, Sheet, Trash2 } from 'lucide-react';

import { dashboardDefaultScope, dashboardStyleOf, dashboardStyleOptionsOf, type DashboardStyle, type DashboardStyleOptions } from '@imagina-base/shared';

import { WidgetExportMenu } from '@/admin/dashboards/widgets/WidgetExportMenu';
import { WidgetRenderer } from '@/admin/dashboards/widgets/WidgetRenderer';
import { isReadyCompare, widgetCompareOf } from '@/admin/dashboards/widgets/compareView';
import { PresenceAvatars } from '@/admin/presence/PresenceAvatars';
import { namesText } from '@/admin/presence/presenceText';
import { DATE_RANGE_PRESETS } from '@/admin/records/dateRangePresets';
import { PortalPageSettingsButton } from '@/admin/lists/portal-template-editor/PortalPageSettings';

// react-grid-layout es ~50KB gzipped — solo lo necesitamos en la
// vista de un dashboard concreto. Lazy-load para no inflar el main
// bundle de listas.
const DashboardGrid = lazy(() =>
    import('@/admin/dashboards/DashboardGrid').then((m) => ({ default: m.DashboardGrid })),
);
import { Badge } from '@/components/ui/badge';
import { LoadError } from '@/components/LoadError';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import { useQueryClient } from '@tanstack/react-query';

import {
    DashboardBundleContext,
    dashboardsKeys,
    useCanEditDashboard,
    useDashboard,
    useDeleteDashboard,
    useUpdateDashboard,
    useWidgetData,
    type DashboardBundleScope,
} from '@/hooks/useDashboards';
import { useTrashedToast } from '@/hooks/useTrash';
import { CAP, useCan } from '@/lib/permissions';
import { formatDateStr } from '@/lib/tenantFormat';
import { ApiError } from '@/lib/api';
import {
    hexLuminance,
    pageStyleCss,
    readPageSettings,
    type PortalPageSettings,
} from '@/lib/blockStyle';
import { EDITING_CONTENT, usePresence } from '@/lib/presence/usePresence';
import { useTheme } from '@/lib/theme';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { isContentWidget, type DashboardFilterValue, type WidgetSpec } from '@/types/dashboard';

import type { GridLayoutChange } from './DashboardGrid';
import { activeFilterValues, DashboardFiltersBar, readDashboardFilterDefs } from './DashboardFiltersBar';
import { DashboardFiltersDialog } from './DashboardFiltersDialog';
import { DashboardPeriodPicker } from './DashboardPeriodPicker';
import { DashboardStylePicker } from './DashboardStylePicker';
import { DashboardStyleContext, styleRootProps, styleThemeAttr, useStyleFonts } from './dashboardStyle';
import { downloadDashboardPdf, downloadDashboardXlsx } from './downloadDashboardPdf';
import { DashboardSettingsDialog } from './DashboardSettingsDialog';
import { SaveDashboardTemplateDialog } from './SaveDashboardTemplateDialog';
import { ShareDashboardDialog, type ShareTab } from './ShareDashboardDialog';
import { WidgetCard } from './WidgetCard';
import { WidgetFormDialog } from './WidgetFormDialog';
import { nextPeriodFields, PeriodFieldsButton, unfilteredWidgets, useDashboardPeriodScope, type DashboardPeriodScope } from './DashboardPeriodFields';

/**
 * Página de un dashboard. Renderiza una grid responsive con todos los
 * widgets persistidos. Botón "Añadir widget" abre el WidgetFormDialog;
 * cada widget tiene editar/eliminar al hover.
 *
 * Layout: en este commit usamos un grid CSS simple con `w*h` en
 * unidades de "cell" (1 cell ≈ 1fr). Drag-and-drop / resize del
 * grid quedan para Fase 6 (polish).
 */
export function DashboardPage(): JSX.Element {
    const { dashboardId } = useParams<{ dashboardId: string }>();
    const id = Number(dashboardId);
    // v0.1.286 — una instancia POR tablero: la ruta no se remonta al pasar de
    // un tablero a otro, y el período global (estado local) del anterior se
    // filtraba al siguiente.
    return <DashboardView key={id} id={id} />;
}

function readStored<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
        return fallback;
    }
}

/** Texto del período global ("Este mes", "01/07/2026 → 31/07/2026"). */
function periodLabel(preset: string): string {
    const custom = /^custom:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(preset);
    if (custom) return `${formatDateStr(custom[1]!)} → ${formatDateStr(custom[2]!)}`;
    return DATE_RANGE_PRESETS.find((p) => p.id === preset)?.label ?? preset;
}

const EMPTY_WIDGETS: WidgetSpec[] = [];

function DashboardView({ id }: { id: number }): JSX.Element {
    const navigate = useNavigate();

    const dashboard = useDashboard(id);
    const update = useUpdateDashboard(id);
    const remove = useDeleteDashboard();
    const toast = useToast();
    const trashed = useTrashedToast();
    const confirm = useConfirm();

    const [widgetDialogOpen, setWidgetDialogOpen] = useState(false);
    const [editingWidget, setEditingWidget] = useState<WidgetSpec | null>(null);
    const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
    // v0.1.167 — "Guardar como plantilla" (galería de Nuevo dashboard).
    const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
    // v0.1.292 — Compartir hacia afuera (enlace público / envío por correo).
    // `?share=link|email` lo abre (el aviso de un envío que falló apunta ahí).
    const [searchParams, setSearchParams] = useSearchParams();
    const [shareTab, setShareTab] = useState<ShareTab | null>(null);
    useEffect(() => {
        const wanted = searchParams.get('share');
        if (wanted !== 'team' && wanted !== 'link' && wanted !== 'email') return;
        setShareTab(wanted);
        const next = new URLSearchParams(searchParams);
        next.delete('share');
        setSearchParams(next, { replace: true });
    }, [searchParams, setSearchParams]);
    const qc = useQueryClient();

    // v0.1.100 — período GLOBAL del tablero (persistido por dashboard).
    const [globalPeriod, setGlobalPeriod] = useState<string>(() => {
        try {
            return localStorage.getItem(`imcrm-dash-period-${id}`) ?? '';
        } catch {
            return '';
        }
    });
    // v0.1.286 — filtros del TABLERO: el valor elegido por campo (se
    // recuerda en este navegador, por tablero).
    const [filterValues, setFilterValues] = useState<Record<string, DashboardFilterValue['value']>>(
        () => readStored(`imcrm-dash-filters-${id}`, {}),
    );
    const changeFilter = (fieldId: number, value: DashboardFilterValue['value'] | null): void => {
        setFilterValues((cur) => {
            const next = { ...cur };
            if (value === null) delete next[String(fieldId)];
            else next[String(fieldId)] = value;
            try {
                localStorage.setItem(`imcrm-dash-filters-${id}`, JSON.stringify(next));
            } catch { /* storage lleno/privado — sólo pierde persistencia */ }
            return next;
        });
    };
    const [filtersDialogOpen, setFiltersDialogOpen] = useState(false);
    // v0.1.479 (ADR-S116, fase 2) — el tablero se abre para LEER: mover,
    // agrandar, añadir y borrar widgets aparece al tocar «Editar».
    const [editMode, setEditMode] = useState(false);
    // v0.1.480 (ADR-S116, fase 3) — «Descargar PDF»: el informe para un cliente.
    const [downloadingPdf, setDownloadingPdf] = useState(false);
    // Un tablero vacío se abre editando (no hay nada que leer todavía).
    const emptyDashboard = dashboard.data !== undefined && dashboard.data.widgets.length === 0;
    const canEdit = useCanEditDashboard(dashboard.data);
    // v0.1.484 (ADR-S117) — el estilo del tablero completo.
    const dashStyle = dashboardStyleOf(dashboard.data?.settings);
    // v0.1.488 — los ajustes finos del estilo (color de los gráficos y letra de los títulos).
    const styleOpts = dashboardStyleOptionsOf(dashboard.data?.settings);
    useStyleFonts(dashStyle, styleOpts.titleFont);
    useEffect(() => {
        if (emptyDashboard && canEdit) setEditMode(true);
    }, [emptyDashboard, canEdit]);
    const canManage = useCan(CAP.MANAGE_DASHBOARDS);
    // v0.1.503 (K11) — ¿tiene enlace público? (a la par de la carga del tablero, sólo para quien comparte).
    const publicDash = usePublicDashboard(id, canManage && id > 0);
    const filterDefs = useMemo(
        () => readDashboardFilterDefs(dashboard.data?.settings),
        [dashboard.data?.settings],
    );
    // v0.1.474 — qué fecha usa el período del tablero en cada widget (la del
    // widget, la que agrupa o la elegida para su lista).
    const periodScope = useDashboardPeriodScope(dashboard.data?.widgets ?? EMPTY_WIDGETS, dashboard.data?.settings);
    // v0.1.462 — «Comparar con…» GLOBAL del tablero (persistido por
    // dashboard): '' = lo de cada widget; `previous`/`last_year` = todos los
    // widgets con período; `none` = ninguno.
    const [globalCompare, setGlobalCompare] = useState<string>(() => {
        try {
            const v = localStorage.getItem(`imcrm-dash-compare-${id}`) ?? '';
            return v === 'previous' || v === 'last_year' || v === 'none' ? v : '';
        } catch {
            return '';
        }
    });
    // v0.1.492 (ADR-S118) — el período y la comparación POR DEFECTO del
    // tablero (un informe convertido trae los suyos): mandan si en este
    // navegador no se eligió otra cosa. Elegir «de cada widget» se recuerda
    // (sin la marca, volvería a mandar el de por defecto).
    const defaults = dashboardDefaultScope(dashboard.data?.settings);
    const loaded = dashboard.data !== undefined;
    useEffect(() => {
        if (!loaded) return;
        try {
            if (defaults.period !== '' && localStorage.getItem(`imcrm-dash-period-${id}`) === null) setGlobalPeriod(defaults.period);
            const c = defaults.compare;
            if ((c === 'previous' || c === 'last_year' || c === 'none') && localStorage.getItem(`imcrm-dash-compare-${id}`) === null) setGlobalCompare(c);
        } catch { /* sin almacenamiento: queda lo de cada widget */ }
    }, [id, loaded, defaults.period, defaults.compare]);
    const changeGlobalCompare = (v: string): void => {
        setGlobalCompare(v);
        try {
            if (v === '' && defaults.compare === '') localStorage.removeItem(`imcrm-dash-compare-${id}`);
            else localStorage.setItem(`imcrm-dash-compare-${id}`, v);
        } catch { /* storage lleno/privado — sólo pierde persistencia */ }
    };
    const scope = useMemo<DashboardBundleScope>(
        () => ({ period: globalPeriod, filters: activeFilterValues(filterDefs, filterValues), compare: globalCompare }),
        [globalPeriod, filterDefs, filterValues, globalCompare],
    );
    const changeGlobalPeriod = (preset: string): void => {
        setGlobalPeriod(preset);
        try {
            if (preset === '' && defaults.period === '') localStorage.removeItem(`imcrm-dash-period-${id}`);
            else localStorage.setItem(`imcrm-dash-period-${id}`, preset);
        } catch { /* storage lleno/privado — solo pierde persistencia */ }
    };

    // v0.1.100 — modo PRESENTACIÓN (TV): fullscreen del tablero +
    // auto-refresh del bundle cada 60s mientras dura.
    const rootRef = useRef<HTMLDivElement | null>(null);
    // v0.1.122 — la tinta de un widget sin fondo propio depende de la
    // superficie sobre la que se apoya: el fondo de PÁGINA del tablero si lo
    // tiene (manda sobre el tema), y si no el tema activo.
    const themeDark = useTheme().resolved === 'dark';
    const [tvMode, setTvMode] = useState(false);
    // ADR-S128 — entre quienes pueden cambiarlo: quién más lo tiene abierto y quién lo está editando.
    const others = usePresence(canEdit && !tvMode ? { type: 'dashboard', dashboard_id: id } : null, editMode ? EDITING_CONTENT : undefined);
    const alsoEditing = others.filter((p) => p.editing.length > 0);
    useEffect(() => {
        const onChange = (): void => setTvMode(document.fullscreenElement === rootRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);
    useEffect(() => {
        if (! tvMode) return;
        const t = window.setInterval(() => {
            void qc.invalidateQueries({ queryKey: dashboardsKeys.widgetsDataOf(id) });
        }, 60_000);
        return () => window.clearInterval(t);
    }, [tvMode, id, qc]);
    const enterTv = (): void => {
        void rootRef.current?.requestFullscreen?.().catch(() => undefined);
    };
    const exitTv = (): void => {
        void document.exitFullscreen?.().catch(() => undefined);
    };

    const handleAddWidget = (): void => {
        setEditingWidget(null);
        setWidgetDialogOpen(true);
    };

    const handleEditWidget = (widget: WidgetSpec): void => {
        setEditingWidget(widget);
        setWidgetDialogOpen(true);
    };

    const handleSaveWidget = async (widget: WidgetSpec): Promise<void> => {
        if (!dashboard.data) return;
        const existing = dashboard.data.widgets.find((w) => w.id === widget.id);
        const widgets = existing
            ? dashboard.data.widgets.map((w) => (w.id === widget.id ? widget : w))
            : [...dashboard.data.widgets, widget];

        try {
            await update.mutateAsync({ widgets });
        } catch (err) {
            if (err instanceof ApiError || err instanceof Error) {
                toast.error(__('No se pudo guardar el widget'), err.message);
            }
        }
    };

    /**
     * Persist el nuevo layout (x/y/w/h) cuando el usuario suelta de
     * arrastrar o resizear un widget. react-grid-layout dispara
     * `onLayoutChange` también en el mount inicial, por lo que
     * comparamos contra los layouts actuales y solo guardamos si hay
     * cambio real — evita un PATCH al abrir cada dashboard.
     */
    const handleLayoutChange = async (layouts: GridLayoutChange[]): Promise<void> => {
        if (!dashboard.data || !canEdit) return;
        const map = new Map(layouts.map((l) => [l.id, l]));
        let changed = false;
        const widgets = dashboard.data.widgets.map((w) => {
            const next = map.get(w.id);
            if (!next) return w;
            const cur = w.layout ?? { x: 0, y: 0, w: 4, h: 3 };
            if (cur.x === next.x && cur.y === next.y && cur.w === next.w && cur.h === next.h && cur.hm === next.hm) {
                return w;
            }
            changed = true;
            return {
                ...w,
                layout: { x: next.x, y: next.y, w: next.w, h: next.h, ...(next.hm !== undefined ? { hm: next.hm } : {}) },
            };
        });
        if (!changed) return;
        try {
            await update.mutateAsync({ widgets });
        } catch (err) {
            if (err instanceof Error) {
                toast.error(__('No se pudo guardar el layout'), err.message);
            }
        }
    };

    const handleDeleteWidget = async (widgetId: string): Promise<void> => {
        if (!dashboard.data) return;
        const ok = await confirm({
            title: __('Eliminar widget'),
            description: __('Esta acción no se puede deshacer.'),
            destructive: true,
            confirmLabel: __('Eliminar'),
        });
        if (!ok) return;
        const widgets = dashboard.data.widgets.filter((w) => w.id !== widgetId);
        try {
            await update.mutateAsync({ widgets });
            toast.success(__('Widget eliminado'));
        } catch (err) {
            if (err instanceof Error) {
                toast.error(__('No se pudo eliminar el widget'), err.message);
            }
        }
    };

    // v0.1.98 — duplicar un widget: copia con id nuevo, insertada al final.
    const handleDuplicateWidget = async (widget: WidgetSpec): Promise<void> => {
        if (!dashboard.data) return;
        const copy: WidgetSpec = {
            ...widget,
            id: `w-${Math.random().toString(36).slice(2, 10)}`,
            config: JSON.parse(JSON.stringify(widget.config)) as WidgetSpec['config'],
            layout: { ...widget.layout, y: 9999 },
        };
        try {
            await update.mutateAsync({ widgets: [...dashboard.data.widgets, copy] });
            toast.success(__('Widget duplicado'));
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo duplicar'), err.message);
        }
    };

    // v0.1.98 — ajustes de página del dashboard (fondo/ancho/tipografía).
    const handlePageSettings = async (page: PortalPageSettings): Promise<void> => {
        if (!dashboard.data) return;
        try {
            await update.mutateAsync({
                settings: {
                    ...dashboard.data.settings,
                    ...(Object.keys(page).length > 0 ? { page } : { page: undefined }),
                },
            });
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo guardar'), err.message);
        }
    };

    // v0.1.488 — «Ajustes» del estilo: un valor vacío vuelve a lo del estilo.
    const handleStyleOptions = async (patch: { accent?: string | null; titleFont?: DashboardStyleOptions['titleFont'] }): Promise<void> => {
        if (!dashboard.data) return;
        const settings: Record<string, unknown> = { ...dashboard.data.settings };
        if ('accent' in patch) {
            if (patch.accent) settings.style_accent = patch.accent;
            else delete settings.style_accent;
        }
        if ('titleFont' in patch) {
            if (patch.titleFont) settings.style_title_font = patch.titleFont;
            else delete settings.style_title_font;
        }
        try {
            await update.mutateAsync({ settings });
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo guardar'), err.message);
        }
    };

    // v0.1.493 (ADR-S118) — fijar (o quitar) el período del TABLERO: lo usan el
    // PDF, el enlace público, los envíos por correo y quien lo abre por primera vez.
    const handleFixPeriod = async (fix: { period: string; compare: string } | null): Promise<void> => {
        if (!dashboard.data) return;
        const settings: Record<string, unknown> = { ...dashboard.data.settings };
        delete settings.default_period;
        delete settings.default_compare;
        if (fix?.period) settings.default_period = fix.period;
        if (fix?.compare) settings.default_compare = fix.compare;
        try {
            await update.mutateAsync({ settings });
            toast.success(fix ? __('Período fijado en el tablero') : __('Se quitó el período fijo'));
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo guardar'), err.message);
        }
    };

    const handleStyle = async (style: DashboardStyle): Promise<void> => {
        if (!dashboard.data) return;
        try {
            await update.mutateAsync({ settings: { ...dashboard.data.settings, style } });
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo guardar'), err.message);
        }
    };

    const handleDeleteDashboard = async (): Promise<void> => {
        if (!dashboard.data) return;
        const ok = await confirm({
            title: __('Eliminar tablero'),
            description: __('Va a la papelera con sus widgets (su enlace público deja de funcionar y los envíos programados no salen). Puedes recuperarlo durante 30 días.'),
            destructive: true,
            confirmLabel: __('Eliminar'),
        });
        if (!ok) return;
        try {
            await remove.mutateAsync(dashboard.data.id);
            trashed({ type: 'dashboard', id: dashboard.data.id, name: dashboard.data.name });
            navigate('/dashboards');
        } catch (err) {
            if (err instanceof Error) {
                toast.error(__('No se pudo eliminar el tablero'), err.message);
            }
        }
    };

    if (dashboard.isLoading) {
        return (
            <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-py-12 imcrm-text-sm imcrm-text-muted-foreground">
                <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                {__('Cargando tablero…')}
            </div>
        );
    }

    if (!dashboard.data) {
        return (
            <LoadError query={dashboard} title={__('No se pudo cargar el tablero')} goneTitle={__('Tablero no encontrado')} back={{ to: '/dashboards', label: __('Volver a Tableros') }} />
        );
    }

    const d = dashboard.data;
    const page = readPageSettings((d.settings as { page?: unknown } | undefined)?.page);
    // v0.1.122 — `pageStyleCss` acompaña el fondo elegido con su tinta: un
    // tablero con fondo claro seguía usando la tinta CLARA del tema oscuro.
    // v0.1.487 — el estilo Nocturno es oscuro aunque la app esté en claro (tinta de los títulos de sección).
    const dark = page.bg !== undefined ? hexLuminance(page.bg) <= 0.5 : themeDark || dashStyle === 'nocturno';
    // El fondo elegido pinta el TABLERO, no el chrome de la app: la barra de
    // acciones (Editar, Presentar, Página…) sigue los tokens del tema. Si la
    // tinta de la página se filtrara al chrome, un fondo oscuro dejaba los
    // botones con texto claro sobre su propio fondo claro (v0.1.122 → .123).
    const pageLayout = pageStyleCss(page);
    const chromeStyle: React.CSSProperties = {
        maxWidth: pageLayout.maxWidth,
        marginLeft: pageLayout.marginLeft,
        marginRight: pageLayout.marginRight,
        width: pageLayout.width,
        fontFamily: pageLayout.fontFamily,
    };
    // El lienzo pinta el FONDO, nada más: la tinta se aplica por widget. Un
    // override global de los foregrounds aquí teñía también las tarjetas que
    // pintan su propio fondo con los tokens del tema (y quedaban blanco sobre
    // blanco con un fondo de página oscuro).
    // v0.1.488 — con un estilo, el fondo de «Página» reemplaza el del estilo
    // (va en la raíz); el recuadro de fondo queda sólo para el Estándar.
    const root = styleRootProps(dashStyle, styleOpts, page);
    const canvasStyle: React.CSSProperties =
        page.bg !== undefined && !root.pageBgOnRoot ? { backgroundColor: page.bg, borderRadius: 12, padding: 16 } : {};
    // v0.1.286 — sin permiso (o presentando) nada se edita: ni botones, ni
    // arrastre, ni el cursor de "agarrar".
    const editing = canEdit && !tvMode && editMode;
    const dataWidgets = d.widgets.filter((w) => !isContentWidget(w.type));
    const unaffected = globalPeriod !== '' ? unfilteredWidgets(periodScope, dataWidgets) : [];
    const choosePeriodFields = async (changes: Array<{ listId: number; fieldId: number | null }>): Promise<void> => {
        let settings: Record<string, unknown> = { ...d.settings };
        for (const c of changes) settings = { ...settings, period_fields: nextPeriodFields(settings, c.listId, c.fieldId) };
        try {
            await update.mutateAsync({ settings });
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo guardar'), err.message);
        }
    };

    return (
        <DashboardBundleContext.Provider value={scope}>
        <DashboardStyleContext.Provider value={dashStyle}>
        <div
            ref={rootRef}
            data-dash-style={dashStyle}
            data-dash-title-font={root.titleFont ? '' : undefined}
            data-imcrm-theme={styleThemeAttr(dashStyle)}
            className={cn(
                'imcrm-flex imcrm-flex-col imcrm-gap-4',
                // En fullscreen el elemento ES la pantalla: fondo del tema +
                // scroll propio + aire.
                tvMode && 'imcrm-overflow-y-auto imcrm-bg-background imcrm-p-6',
                !editing && '[&_.imcrm-drag-handle]:imcrm-cursor-auto',
            )}
            style={{ ...chromeStyle, ...root.style }}
        >
            <header className="imcrm-flex imcrm-flex-col imcrm-gap-4 sm:imcrm-flex-row sm:imcrm-flex-wrap sm:imcrm-items-end sm:imcrm-justify-between sm:imcrm-gap-x-6" data-dash-header>
                <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-1.5 sm:imcrm-min-w-[12rem] sm:imcrm-flex-1 sm:imcrm-basis-0">
                    <Link
                        to="/dashboards"
                        className="imcrm-inline-flex imcrm-items-center imcrm-gap-1.5 imcrm-self-start imcrm-rounded imcrm-text-[13px] imcrm-text-muted-foreground hover:imcrm-text-foreground"
                    >
                        <ArrowLeft className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Tableros')}
                    </Link>
                    {/* v0.1.479 — el título del tablero como el de un informe. */}
                    <h1 className="imcrm-group/title imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-[26px] imcrm-font-bold imcrm-leading-tight imcrm-tracking-tight" data-dash-title>
                        {d.name}
                        {d.user_id === null && (
                            <Badge variant="outline">{__('Compartido')}</Badge>
                        )}
                        {editing && (
                        <button
                            type="button"
                            onClick={() => setSettingsDialogOpen(true)}
                            className="imcrm-ml-1 imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground imcrm-opacity-0 imcrm-transition-opacity hover:imcrm-bg-accent hover:imcrm-text-foreground group-hover/title:imcrm-opacity-100 focus-visible:imcrm-opacity-100"
                            aria-label={__('Configuración del tablero')}
                            title={__('Configuración del tablero')}
                        >
                            <Pencil className="imcrm-h-4 imcrm-w-4" />
                        </button>
                        )}
                    </h1>
                    {d.description && (
                        <p className="imcrm-text-[15px] imcrm-text-muted-foreground">{d.description}</p>
                    )}
                </div>
                {/* v0.1.479 (ADR-S116, fase 2) — una barra corta: UN control de
                    período y comparación, los filtros, y las acciones según el
                    modo. Leyendo: Compartir, Editar y «…» (presentar, ajustes).
                    Editando: Página, Añadir widget, «…» y Listo. */}
                <div className="imcrm-flex imcrm-max-w-full imcrm-flex-wrap imcrm-items-center imcrm-gap-2 sm:imcrm-flex-none">
                    <DashboardPeriodPicker
                        period={globalPeriod}
                        compare={globalCompare}
                        onPeriodChange={changeGlobalPeriod}
                        onCompareChange={changeGlobalCompare}
                        fixed={defaults}
                        onFix={canEdit && !tvMode ? (fix) => void handleFixPeriod(fix) : undefined}
                    />
                    {globalPeriod !== '' && !tvMode && (
                        <PeriodFieldsButton
                            scope={periodScope}
                            unfiltered={unaffected}
                            canEdit={canEdit}
                            saving={update.isPending}
                            onChoose={(changes) => void choosePeriodFields(changes)}
                        />
                    )}
                    <DashboardFiltersBar defs={filterDefs} values={filterValues} onChange={changeFilter} />
                    {tvMode ? (
                        <Button
                            variant="outline"
                            size="sm"
                            className="imcrm-h-9 imcrm-gap-1.5"
                            onClick={exitTv}
                            title={__('Salir del modo presentación')}
                        >
                            <MonitorPlay className="imcrm-h-4 imcrm-w-4" />
                            {__('Salir')}
                        </Button>
                    ) : (
                        <>
                            <PresenceAvatars people={others} />
                            {!editing && canManage && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="imcrm-h-9 imcrm-gap-1.5"
                                    onClick={() => setShareTab('team')}
                                    title={__('Con tu equipo, por enlace público o por correo')}
                                    aria-label={__('Compartir')}
                                    data-testid="imcrm-dashboard-share"
                                    data-tour="dashboard-share"
                                >
                                    <Share2 className="imcrm-h-4 imcrm-w-4" />
                                    <span className="imcrm-hidden sm:imcrm-inline">{__('Compartir')}</span>
                                </Button>
                            )}
                            {editing && (
                                <DashboardStylePicker
                                    value={dashStyle}
                                    onChange={(next) => void handleStyle(next)}
                                    options={styleOpts}
                                    onOptions={(patch) => void handleStyleOptions(patch)}
                                    page={page}
                                    onPage={(next) => void handlePageSettings(next)}
                                    saving={update.isPending}
                                />
                            )}
                            {editing && <PortalPageSettingsButton value={page} onChange={(next) => void handlePageSettings(next)} />}
                            {editing && (
                                <Button variant="outline" size="sm" onClick={handleAddWidget} className="imcrm-h-9 imcrm-gap-1.5 imcrm-whitespace-nowrap" data-tour="dashboard-add-widget">
                                    <Plus className="imcrm-h-4 imcrm-w-4" />
                                    {__('Añadir widget')}
                                </Button>
                            )}
                            {!editing && canEdit && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="imcrm-h-9 imcrm-gap-1.5"
                                    onClick={() => setEditMode(true)}
                                    title={__('Mover, agrandar, añadir o quitar widgets')}
                                    aria-label={__('Editar')}
                                    data-testid="imcrm-dashboard-edit"
                                    data-tour="dashboard-edit"
                                >
                                    <Pencil className="imcrm-h-4 imcrm-w-4" />
                                    <span className="imcrm-hidden sm:imcrm-inline">{__('Editar')}</span>
                                </Button>
                            )}
                            {/* v0.1.252 — las acciones ocasionales van a un menú. */}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        className="imcrm-h-9 imcrm-w-9"
                                        aria-label={__('Más acciones')}
                                        title={__('Más acciones')}
                                        data-testid="imcrm-dashboard-more"
                                    >
                                        <MoreHorizontal className="imcrm-h-4 imcrm-w-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="imcrm-w-64">
                                    <DropdownMenuItem
                                        disabled={downloadingPdf}
                                        onSelect={() => {
                                            setDownloadingPdf(true);
                                            void downloadDashboardPdf(id, { period: globalPeriod, compare: globalCompare, filters: scope.filters ?? [] })
                                                .catch((err: unknown) => toast.error(__('No se pudo armar el PDF'), err instanceof Error ? err.message : undefined))
                                                .finally(() => setDownloadingPdf(false));
                                        }}
                                        data-testid="imcrm-dashboard-pdf"
                                        data-tour="dashboard-pdf"
                                    >
                                        {downloadingPdf ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> : <FileDown className="imcrm-h-4 imcrm-w-4" />}
                                        {__('Descargar PDF (informe)')}
                                    </DropdownMenuItem>
                                    {/* v0.1.492 (ADR-S118) — una hoja por gráfico (lo traían los informes, ya retirados). */}
                                    <DropdownMenuItem
                                        disabled={downloadingPdf}
                                        onSelect={() => {
                                            setDownloadingPdf(true);
                                            void downloadDashboardXlsx(id, { period: globalPeriod, compare: globalCompare, filters: scope.filters ?? [] })
                                                .catch((err: unknown) => toast.error(__('No se pudo armar el Excel'), err instanceof Error ? err.message : undefined))
                                                .finally(() => setDownloadingPdf(false));
                                        }}
                                        data-testid="imcrm-dashboard-xlsx"
                                    >
                                        <Sheet className="imcrm-h-4 imcrm-w-4" />
                                        {__('Descargar Excel')}
                                    </DropdownMenuItem>
                                    {/* v0.1.493 (ADR-S118) — el envío programado, a la vista (antes sólo dentro de Compartir). */}
                                    {canManage && (
                                        <DropdownMenuItem onSelect={() => setShareTab('email')} data-testid="imcrm-dashboard-schedule-email">
                                            <Mail className="imcrm-h-4 imcrm-w-4" />
                                            {__('Programar envío por correo')}
                                        </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem onSelect={enterTv} data-testid="imcrm-dashboard-present">
                                        <MonitorPlay className="imcrm-h-4 imcrm-w-4" />
                                        {__('Presentar en pantalla completa')}
                                    </DropdownMenuItem>
                                    {editing && canManage && (
                                        <DropdownMenuItem onSelect={() => setShareTab('team')}>
                                            <Share2 className="imcrm-h-4 imcrm-w-4" />
                                            {__('Compartir')}
                                        </DropdownMenuItem>
                                    )}
                                    {canEdit && (
                                        <DropdownMenuItem onSelect={() => setSettingsDialogOpen(true)}>
                                            <Settings className="imcrm-h-4 imcrm-w-4" />
                                            {__('Configuración')}
                                        </DropdownMenuItem>
                                    )}
                                    {canEdit && (
                                        <DropdownMenuItem onSelect={() => setFiltersDialogOpen(true)}>
                                            <Filter className="imcrm-h-4 imcrm-w-4" />
                                            {__('Filtros del tablero')}
                                        </DropdownMenuItem>
                                    )}
                                    {canManage && (
                                        <DropdownMenuItem onSelect={() => setSaveTemplateOpen(true)}>
                                            <LayoutTemplate className="imcrm-h-4 imcrm-w-4" />
                                            {__('Guardar como plantilla')}
                                        </DropdownMenuItem>
                                    )}
                                    {canEdit && (
                                        <>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem
                                                onSelect={() => void handleDeleteDashboard()}
                                                className="imcrm-text-destructive focus:imcrm-text-destructive"
                                            >
                                                <Trash2 className="imcrm-h-4 imcrm-w-4" />
                                                {__('Eliminar tablero')}
                                            </DropdownMenuItem>
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                            {editing && (
                                <Button size="sm" className="imcrm-h-9 imcrm-gap-1.5" onClick={() => setEditMode(false)} data-testid="imcrm-dashboard-done">
                                    <Check className="imcrm-h-4 imcrm-w-4" />
                                    {__('Listo')}
                                </Button>
                            )}
                        </>
                    )}
                </div>
            </header>
            {editing && (
                <div
                    className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-3 imcrm-gap-y-1 imcrm-rounded-xl imcrm-border imcrm-border-dashed imcrm-border-primary/40 imcrm-bg-primary/5 imcrm-px-4 imcrm-py-2.5 imcrm-text-[13px] imcrm-text-foreground/80"
                    data-testid="imcrm-dashboard-editing"
                >
                    <Move className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary" />
                    <span className="imcrm-min-w-0 imcrm-flex-1">
                        {__('Estás editando: arrastra un widget por su título para moverlo, agrándalo desde la esquina y pasa el mouse para editarlo o quitarlo. Los cambios se guardan solos.')}
                        {alsoEditing.length > 0 && (
                            <span className="imcrm-block imcrm-font-medium imcrm-text-foreground" data-testid="presence-dashboard-note">
                                {sprintf(
                                    alsoEditing.length === 1
                                        ? /* translators: %s: nombre */ __('%s también lo está editando ahora: sus cambios se juntan con los tuyos.')
                                        : /* translators: %s: nombres */ __('%s también lo están editando ahora: sus cambios se juntan con los tuyos.'),
                                    namesText(alsoEditing),
                                )}
                            </span>
                        )}
                    </span>
                </div>
            )}

            <DashboardSettingsDialog
                dashboard={d}
                open={settingsDialogOpen}
                onOpenChange={setSettingsDialogOpen}
            />
            <SaveDashboardTemplateDialog dashboard={d} open={saveTemplateOpen} onOpenChange={setSaveTemplateOpen} />
            {shareTab !== null && canManage && (
                <ShareDashboardDialog
                    dashboard={d}
                    open
                    onOpenChange={(open) => !open && setShareTab(null)}
                    tab={shareTab}
                    onTabChange={setShareTab}
                    canPublish={canEdit}
                />
            )}
            {filtersDialogOpen && (
                <DashboardFiltersDialog dashboard={d} open onOpenChange={setFiltersDialogOpen} />
            )}

            {/* v0.1.503 (K11) — que se note que el tablero tiene enlace público. */}
            {publicDash.data?.enabled && (
                <div className="imcrm-mb-3">
                    <PublicShareBanner
                        text={__('Este tablero se comparte en la web: cualquiera con el enlace lo ve, sin iniciar sesión.')}
                        url={publicDash.data.url ?? (publicDash.data.path ? `${window.location.origin}${publicDash.data.path}` : null)}
                        onSettings={() => setShareTab('link')}
                    />
                </div>
            )}
            <div style={canvasStyle}>
            {d.widgets.length === 0 ? (
                <EmptyState onAdd={canEdit ? handleAddWidget : undefined} />
            ) : (
                <Suspense
                    fallback={
                        <div className="imcrm-flex imcrm-h-32 imcrm-items-center imcrm-justify-center imcrm-text-sm imcrm-text-muted-foreground">
                            <Loader2 className="imcrm-mr-2 imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                            {__('Cargando tablero…')}
                        </div>
                    }
                >
                    <DashboardGrid
                        widgets={d.widgets}
                        editable={editing}
                        onLayoutChange={(layouts) => void handleLayoutChange(layouts)}
                    >
                        {(widget) => (
                            <WidgetCard
                                widget={widget}
                                dark={dark}
                                dragWhole={editing && isContentWidget(widget.type)}
                                overlay={
                                    <>
                                        <PeriodBadge dashboardId={id} widget={widget} globalPeriod={globalPeriod} periodScope={periodScope} />
                                        {(editing || (!tvMode && !isContentWidget(widget.type))) && (
                                            <div className="imcrm-no-drag imcrm-absolute imcrm-right-2 imcrm-top-2 imcrm-z-10 imcrm-flex imcrm-gap-1 imcrm-rounded imcrm-bg-card/90 imcrm-opacity-0 imcrm-transition-opacity group-hover:imcrm-opacity-100 focus-within:imcrm-opacity-100 [@media(hover:none)]:imcrm-opacity-100">
                                                {!tvMode && <WidgetExportMenu dashboardId={id} widget={widget} />}
                                                {editing && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleEditWidget(widget)}
                                                            className="imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                                                            aria-label={__('Editar widget')}
                                                        >
                                                            <Pencil className="imcrm-h-3.5 imcrm-w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleDuplicateWidget(widget)}
                                                            className="imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                                                            aria-label={__('Duplicar widget')}
                                                            title={__('Duplicar widget')}
                                                        >
                                                            <Copy className="imcrm-h-3.5 imcrm-w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleDeleteWidget(widget.id)}
                                                            className="imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-destructive/10 hover:imcrm-text-destructive"
                                                            aria-label={__('Eliminar widget')}
                                                        >
                                                            <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </>
                                }
                            >
                                <WidgetRenderer dashboardId={id} widget={widget} />
                            </WidgetCard>
                        )}
                    </DashboardGrid>
                </Suspense>
            )}
            </div>

            {canEdit && (
                <WidgetFormDialog
                    initial={editingWidget}
                    open={widgetDialogOpen}
                    onOpenChange={setWidgetDialogOpen}
                    onSave={(w) => void handleSaveWidget(w)}
                    dashboardId={id}
                    scope={scope}
                />
            )}
        </div>
        </DashboardStyleContext.Provider>
        </DashboardBundleContext.Provider>
    );
}

/**
 * Badge con el período del widget. Visible en reposo en la esquina del card;
 * al hover se desvanece para dejar lugar a los botones de editar/eliminar.
 * v0.1.286 — con un período GLOBAL activo muestra el que de verdad aplica
 * (el global, resaltado) en los widgets con campo de fecha.
 */
/** Los widgets que muestran la comparación en su cabecera (no debajo de la cifra). */
const HEADER_COMPARE_TYPES = new Set<string>(['chart_bar', 'chart_pie', 'chart_line', 'chart_area', 'funnel', 'table', 'pivot', 'forecast']);

function PeriodBadge({ dashboardId, widget, globalPeriod, periodScope }: { dashboardId: number; widget: WidgetSpec; globalPeriod: string; periodScope: DashboardPeriodScope }): JSX.Element | null {
    const data = useWidgetData(dashboardId, widget.id);
    // v0.1.462 — con una comparación lista, la cabecera del gráfico ya dice
    // «Este mes vs. mes anterior»: la etiqueta del período la taparía.
    // v0.1.479 — también en el indicador: su leyenda («vs. 2025») ya lo dice.
    if ((HEADER_COMPARE_TYPES.has(widget.type) || widget.type === 'kpi') && isReadyCompare(widgetCompareOf(data.data))) return null;
    // En un indicador o un medidor va abajo: son tarjetas angostas y arriba tapaba el título (v0.1.526).
    const below = widget.type === 'kpi' || widget.type === 'gauge';
    const period = widget.config.period;
    const by = globalPeriod !== '' ? periodScope.fieldFor(widget) : null;
    const overridden = by !== null;
    const preset = overridden ? globalPeriod : period?.preset;
    if (! preset) return null;
    const label = overridden
        ? periodLabel(globalPeriod)
        : preset === 'custom' && period?.from !== undefined && period?.to !== undefined
            ? `${formatDateStr(period.from)} → ${formatDateStr(period.to)}`
            : DATE_RANGE_PRESETS.find((p) => p.id === preset)?.label ?? preset;
    return (
        <span
            className={cn(
                // v0.1.292 — en pantallas táctiles (sin hover) los botones del
                // widget quedan siempre visibles arriba: el período baja a la
                // esquina inferior para no taparlos.
                below ? 'imcrm-bottom-2' : 'imcrm-top-2 group-hover:imcrm-opacity-0',
                'imcrm-pointer-events-none imcrm-absolute imcrm-right-2 imcrm-z-10 imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-rounded imcrm-px-1.5 imcrm-py-0.5 imcrm-text-[10px] imcrm-font-medium imcrm-transition-opacity [@media(hover:none)]:imcrm-top-auto [@media(hover:none)]:imcrm-bottom-2 [@media(hover:none)]:group-hover:imcrm-opacity-100',
                overridden ? 'imcrm-bg-primary/10 imcrm-text-primary' : 'imcrm-bg-muted/60 imcrm-text-muted-foreground',
            )}
            title={overridden
                ? by.name !== '' ? sprintf(__('Período del tablero, por «%s»'), by.name) : __('Período del tablero')
                : __('Período del widget')}
            data-testid="imcrm-period-badge"
        >
            <CalendarRange className="imcrm-h-3 imcrm-w-3" />
            {label}
        </span>
    );
}

function EmptyState({ onAdd }: { onAdd?: () => void }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-justify-center imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-card imcrm-p-12 imcrm-text-center">
            <span className="imcrm-flex imcrm-h-12 imcrm-w-12 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-muted imcrm-text-muted-foreground">
                <BarChart3 className="imcrm-h-6 imcrm-w-6" />
            </span>
            <h2 className="imcrm-text-base imcrm-font-medium">{__('Tablero vacío')}</h2>
            <p className="imcrm-max-w-md imcrm-text-sm imcrm-text-muted-foreground">
                {onAdd
                    ? __('Agrega tu primer widget: un indicador, un gráfico de barras o de tendencia.')
                    : __('Este tablero todavía no tiene widgets.')}
            </p>
            {onAdd && (
                <Button onClick={onAdd} className="imcrm-mt-2 imcrm-gap-2">
                    <Plus className="imcrm-h-4 imcrm-w-4" />
                    {__('Añadir widget')}
                </Button>
            )}
        </div>
    );
}

// Small unused helper used by Tailwind to keep some imports referenced
// (defensive against tree-shaking false positives).
void sprintf;
