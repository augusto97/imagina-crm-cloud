import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import * as Dialog from '@radix-ui/react-dialog';
import {
    Bell,
    Bot,
    Clock,
    Copy,
    ExternalLink,
    FileText,
    Keyboard,
    Lightbulb,
    Link2,
    Megaphone,
    Monitor,
    Moon,
    PanelLeft,
    Sun,
    UserPlus,
    LayoutDashboard,
    ListChecks,
    Loader2,
    Pin,
    Plus,
    ScanLine,
    Search,
    Settings,
    ShieldAlert,
    UserRound,
    X,
    Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { isInternalSideNavUrl, type GlobalSearchHit } from '@imagina-base/shared';

import { usePaletteHelpCommands } from '@/admin/help/usePaletteHelpCommands';
import { useSession } from '@/cloud/session';
import { useDashboards } from '@/hooks/useDashboards';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { GLOBAL_SEARCH_LIMIT, useGlobalSearch } from '@/hooks/useGlobalSearch';
import { useListGroups } from '@/hooks/useListGroups';
import { useLists } from '@/hooks/useLists';
import { useIsSuperadmin } from '@/hooks/usePlatform';
import { useSideNav } from '@/hooks/useSideNav';
import { ApiError } from '@/lib/api';
import { copyText } from '@/lib/copyText';
import { dashboardColor, dashboardIcon } from '@/lib/dashboardIcon';
import { __, _n, sprintf } from '@/lib/i18n';
import { DEFAULT_DASHBOARD_ICON, DEFAULT_LIST_ICON, listColor, listIcon, type ListIconComponent } from '@/lib/listIcons';
import { usePageCommands } from '@/lib/pageCommands';
import { paletteMatches, paletteRank } from '@/lib/paletteSearch';
import { moduleEnabled } from '@/lib/cloudFeatures';
import { useCompanyModuleOff } from '@/lib/companyModules';
import { CAP, useCan } from '@/lib/permissions';
import { pushRecent, useRecents, type RecentItem } from '@/lib/recents';
import { quotedList } from '@/lib/searchExamples';
import { formatDateStr, formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import { setThemeMode, useTheme } from '@/lib/theme';

interface GlobalCommandPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Abre el alta de lista (la paleta se cierra antes). */
    onCreateList?: () => void;
    onShowShortcuts?: () => void;
    /** H3 — «Escanear un código» (la paleta se cierra y se abre la cámara). */
    onScan?: () => void;
    /** Texto con el que abre (p. ej. un código escaneado que no se encontró). */
    initialQuery?: string;
}

type CommandIcon = ListIconComponent | LucideIcon;

interface GlobalCommand {
    id: string;
    label: string;
    description?: string;
    /** Un registro que apareció por otro campo: en cuáles y con qué valor («Estado: Pagada»). */
    matches?: GlobalSearchHit['matches'];
    icon: CommandIcon;
    iconColor?: string;
    section: string;
    keywords?: string;
    href?: string;
    action?: () => void;
    /** v0.1.504 (K8) — un registro: «abrir en pestaña nueva» y «copiar enlace» a la derecha de la fila. */
    rowActions?: boolean;
    /** Al abrirlo, guardarlo en Recientes. */
    recent?: Omit<RecentItem, 'ts'>;
}

/** Cuántos de cada grupo se muestran (con 300 listas, la paleta no es un índice). */
const MAX_LISTS = 12;
const MAX_DASHBOARDS = 8;
const EMPTY_LISTS_PREVIEW = 6;

/**
 * Paleta de comandos global (Ctrl/⌘+K, la lupa de la barra superior).
 *
 * v0.1.286 — rehecha a partir de la auditoría de navegación:
 *  - sin entradas muertas (`/lists/new`, `/me` no existen):
 *    "Crear lista" abre el diálogo de alta, "Mi cuenta" va a Ajustes →
 *    Seguridad;
 *  - REGISTROS de todas las listas (`GET /search`, con el ACL de cada lista):
 *    por su título, sus opciones, personas, números y fechas, diciendo en qué
 *    campo coincidió; además de listas, dashboards y secciones;
 *  - coincidencia sin acentos y por palabras; iconos propios de cada lista y
 *    dashboard, con su carpeta como pista;
 *  - vacía, muestra lo abierto hace poco (Recientes);
 *  - con el teclado, el elegido siempre queda a la vista.
 */
export function GlobalCommandPalette({
    open,
    onOpenChange,
    onCreateList,
    onShowShortcuts,
    onScan,
    initialQuery,
}: GlobalCommandPaletteProps): JSX.Element {
    const navigate = useNavigate();
    const tenantId = useSession((s) => s.activeTenantId);
    const lists = useLists();
    const dashboards = useDashboards();
    const groups = useListGroups();
    const recents = useRecents(tenantId);
    const isSuperadmin = useIsSuperadmin();
    // Cada hook se llama SIEMPRE (rules-of-hooks).
    const canManageDashboards = useCan(CAP.MANAGE_DASHBOARDS);
    const canManageLists = useCan(CAP.MANAGE_LISTS);
    const canAccessAdmin = useCan(CAP.ACCESS_ADMIN);
    const canViewRecords = useCan(CAP.VIEW_RECORDS);
    const canViewOwnRecords = useCan(CAP.VIEW_OWN_RECORDS);
    const dashboardsOff = useCompanyModuleOff('dashboards');
    const canSeeDashboards = (canManageDashboards || canAccessAdmin) && !dashboardsOff;
    const automationsOff = useCompanyModuleOff('automations');
    const canAutomations = useCan(CAP.MANAGE_AUTOMATIONS) && moduleEnabled('automations') && !automationsOff;
    const canCreateRecords = useCan(CAP.CREATE_RECORDS);
    const agentsOff = useCompanyModuleOff('agents');
    const canManageAgents = useCan(CAP.MANAGE_AI_AGENTS) && !agentsOff;
    const { nav: sideNav } = useSideNav();
    const isAdmin = useSession((s) => s.memberships.find((m) => m.tenant_id === s.activeTenantId)?.role === 'admin');
    const theme = useTheme();

    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const listRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const debounced = useDebouncedValue(query, 220);
    const canSearchRecords = canViewRecords || canViewOwnRecords;
    const records = useGlobalSearch(debounced, open && canSearchRecords);
    // Fase 7 — las guías de Ayuda y sus dos accesos («Abrir la ayuda», recorrido).
    const helpCommands = usePaletteHelpCommands(query, open);
    const typing = query.trim() !== '';
    /** Lo escrito alcanza para buscar registros. */
    const searchable = query.trim().length >= 2;
    const pageCommands = usePageCommands();

    // Qué se puede escribir, con el formato de la empresa.
    const hint = useMemo(
        () => sprintf(
            __('Busca un registro por su nombre, %s.'),
            quotedList([__('Pagada'), formatNumber(1_500_000), formatDateStr(`${new Date().getFullYear()}-03-15`), '#28']),
        ),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- al abrir ya llegó el formato de la empresa
        [open],
    );

    const folderName = useMemo(() => {
        const map = new Map<number, string>();
        for (const g of groups.data ?? []) map.set(g.id, g.name);
        return map;
    }, [groups.data]);

    const commands = useMemo<GlobalCommand[]>(() => {
        const out: GlobalCommand[] = [];
        const q = query.trim();

        if (!typing) {
            for (const r of recents) {
                out.push({
                    id: `recent-${r.kind}-${r.id}`,
                    label: r.label,
                    description:
                        r.kind === 'record'
                            ? sprintf(__('Registro · %s'), r.context ?? '')
                            : r.kind === 'dashboard'
                              ? __('Tablero')
                              : __('Lista'),
                    icon:
                        r.kind === 'record'
                            ? FileText
                            : (listIcon(r.icon) ?? (r.kind === 'dashboard' ? DEFAULT_DASHBOARD_ICON : DEFAULT_LIST_ICON)),
                    iconColor: r.kind === 'record' ? undefined : listColor(r.color),
                    section: __('Recientes'),
                    href: r.href,
                });
            }
        }

        // v0.1.525 — lo que se puede hacer en la lista abierta (importar,
        // exportar…), antes que las guías que sólo cuentan cómo.
        if (typing && pageCommands) {
            for (const c of pageCommands.commands) {
                if (c.disabled || !paletteMatches(`${c.label} ${c.keywords ?? ''}`, q)) continue;
                out.push({ id: `page-${c.id}`, label: c.label, description: c.hint, icon: c.icon, section: pageCommands.section, action: c.run });
            }
        }

        // Registros de la búsqueda del servidor (sólo cuando se escribe). Los de la
        // búsqueda anterior se quedan hasta que llegan los nuevos: sin eso la
        // lista entera saltaba con cada letra.
        if (searchable && records.data) {
            for (const hit of records.data) {
                out.push({
                    id: `record-${hit.record_id}`,
                    label: hit.title || sprintf(__('Registro #%d'), hit.record_id),
                    description: hit.list_name,
                    matches: hit.matches,
                    icon: listIcon(hit.list_icon) ?? DEFAULT_LIST_ICON,
                    iconColor: listColor(hit.list_color),
                    section: __('Registros'),
                    href: `/lists/${hit.list_slug}/records?record=${hit.record_id}`,
                    rowActions: true,
                    recent: {
                        kind: 'record',
                        id: hit.record_id,
                        label: hit.title || sprintf(__('Registro #%d'), hit.record_id),
                        context: hit.list_name,
                        href: `/lists/${hit.list_slug}/records?record=${hit.record_id}`,
                        icon: hit.list_icon,
                        color: hit.list_color,
                    },
                });
            }
        }

        if (lists.data && (typing || recents.length === 0)) {
            const matched = lists.data
                .map((list) => {
                    const folder = list.group_id !== null ? folderName.get(list.group_id) : undefined;
                    return { list, folder };
                })
                .filter(({ list, folder }) => paletteMatches(`${list.name} ${list.slug} ${folder ?? ''}`, q))
                .sort((a, b) => paletteRank(a.list.name, q) - paletteRank(b.list.name, q))
                .slice(0, typing ? MAX_LISTS : EMPTY_LISTS_PREVIEW);
            for (const { list, folder } of matched) {
                out.push({
                    id: `list-${list.id}`,
                    label: list.name,
                    description: folder ? sprintf(__('Lista · %s'), folder) : __('Lista'),
                    icon: listIcon(list.icon) ?? DEFAULT_LIST_ICON,
                    iconColor: listColor(list.color),
                    section: __('Listas'),
                    href: `/lists/${list.slug}/records`,
                });
            }
        }

        if (typing && canSeeDashboards && dashboards.data) {
            const matched = dashboards.data
                .filter((d) => paletteMatches(d.name, q))
                .sort((a, b) => paletteRank(a.name, q) - paletteRank(b.name, q))
                .slice(0, MAX_DASHBOARDS);
            for (const d of matched) {
                out.push({
                    id: `dashboard-${d.id}`,
                    label: d.name,
                    description: __('Tablero'),
                    icon: dashboardIcon(d.settings),
                    iconColor: dashboardColor(d.settings),
                    section: __('Tableros'),
                    href: `/dashboards/${d.id}`,
                });
            }
        }

        // v0.1.504 (K8) — «nuevo …»: un registro nuevo en la lista que se nombre
        // (o en las primeras), sin pasar por la lista.
        const create = /^(nuevo|nueva|crear|agregar|new)\b\s*(?:registro\s*)?(?:en\s+)?(.*)$/i.exec(q);
        if (create && canCreateRecords && lists.data) {
            const rest = create[2]!.trim();
            const targets = lists.data
                // v0.1.525 — sólo donde sus permisos en la lista le dejan crear.
                .filter((list) => list.my_access?.create !== false && (rest === '' || paletteMatches(list.name, rest)))
                .sort((a, b) => paletteRank(a.name, rest) - paletteRank(b.name, rest))
                .slice(0, 5);
            for (const list of targets) {
                out.push({
                    id: `new-record-${list.id}`,
                    label: sprintf(__('Nuevo registro en «%s»'), list.name),
                    icon: Plus,
                    section: __('Crear'),
                    href: `/lists/${list.slug}/records?new=1`,
                });
            }
        }

        // Fase 7 — guías que coinciden con lo escrito.

        const nav: GlobalCommand[] = [
            { id: 'nav-lists', label: __('Todas las listas'), icon: DEFAULT_LIST_ICON, section: __('Ir a'), keywords: 'listas lists inicio', href: '/lists' },
            { id: 'nav-mywork', label: __('Mi trabajo'), icon: ListChecks, section: __('Ir a'), keywords: 'asignado tareas recordatorios', href: '/my-work' },
            { id: 'nav-favorites', label: __('Favoritos'), icon: Pin, section: __('Ir a'), keywords: 'anclados pin', href: '/favorites' },
            ...(canSeeDashboards
                ? [{ id: 'nav-dashboards', label: __('Todos los tableros'), icon: LayoutDashboard, section: __('Ir a'), keywords: 'tableros dashboards', href: '/dashboards' }]
                : []),
            ...(canAutomations
                ? [{ id: 'nav-automations', label: __('Todas las automatizaciones'), icon: Zap, section: __('Ir a'), keywords: 'automatizaciones reglas fallas pausar empresa', href: '/automations' }]
                : []),
            // v0.1.528 — lo que se quitó del menú lateral se sigue abriendo desde aquí.
            ...(moduleEnabled('mentions')
                ? [{ id: 'nav-inbox', label: __('Avisos'), icon: Bell, section: __('Ir a'), keywords: 'avisos notificaciones menciones campana', href: '/avisos' }]
                : []),
            ...(canManageAgents
                ? [{ id: 'nav-agents', label: __('Agentes de IA'), icon: Bot, section: __('Ir a'), keywords: 'agentes inteligencia artificial ia', href: '/agents' }]
                : []),
            { id: 'nav-whatsnew', label: __('Novedades'), icon: Megaphone, section: __('Ir a'), keywords: 'novedades nuevo version cambios', href: '/novedades' },
            ...sideNav.links.map((l): GlobalCommand => {
                const internal = isInternalSideNavUrl(l.url);
                return {
                    id: `nav-link-${l.id}`,
                    label: l.label,
                    description: internal ? undefined : l.url,
                    icon: listIcon(l.icon) ?? Link2,
                    section: __('Ir a'),
                    keywords: 'enlace acceso',
                    ...(internal ? { href: l.url } : { action: () => void window.open(l.url, '_blank', 'noopener,noreferrer') }),
                };
            }),
            { id: 'nav-settings', label: __('Ajustes'), icon: Settings, section: __('Ir a'), keywords: 'settings configuracion preferencias', href: '/settings' },
            { id: 'nav-account', label: __('Mi cuenta'), description: __('Contraseña, dispositivos y verificación en dos pasos'), icon: UserRound, section: __('Ir a'), keywords: 'perfil cuenta seguridad contrasena', href: '/settings?s=seguridad' },
            ...(isSuperadmin
                ? [{ id: 'nav-platform', label: __('Plataforma'), icon: ShieldAlert, section: __('Ir a'), keywords: 'consola operador empresas', href: '/platform' }]
                : []),
        ];
        const actions: GlobalCommand[] = [
            ...(canManageLists && onCreateList
                ? [{ id: 'new-list', label: __('Crear lista nueva'), icon: Plus, section: __('Acciones'), keywords: 'nueva crear lista plantilla', action: onCreateList }]
                : []),
            ...(onShowShortcuts
                ? [{ id: 'shortcuts', label: __('Atajos de teclado'), icon: Keyboard, section: __('Acciones'), keywords: 'teclado atajos ayuda', action: onShowShortcuts }]
                : []),
            // v0.1.504 (K8) — comandos, no sólo búsqueda (como ClickUp: «tema» → «modo oscuro»).
            theme.resolved === 'dark'
                ? { id: 'theme-light', label: __('Cambiar a modo claro'), icon: Sun, section: __('Acciones'), keywords: 'tema claro light apariencia blanco', action: () => setThemeMode('light') }
                : { id: 'theme-dark', label: __('Cambiar a modo oscuro'), icon: Moon, section: __('Acciones'), keywords: 'tema oscuro dark noche apariencia negro', action: () => setThemeMode('dark') },
            ...(theme.mode !== 'system'
                ? [{ id: 'theme-system', label: __('Usar el tema del sistema'), icon: Monitor, section: __('Acciones'), keywords: 'tema automatico sistema apariencia', action: () => setThemeMode('system') }]
                : []),
            { id: 'side-nav', label: __('Personalizar el menú'), description: __('Qué va en el menú lateral y con qué abre la app'), icon: PanelLeft, section: __('Acciones'), keywords: 'menu lateral riel ocultar quitar agregar ordenar inicio personalizar', href: '/settings?s=menu' },
            ...(isAdmin
                ? [{ id: 'invite', label: __('Invitar a alguien'), description: __('Suma a tu equipo y elige su rol'), icon: UserPlus, section: __('Acciones'), keywords: 'invitar miembro usuario equipo persona agregar', href: '/settings?s=miembros' }]
                : []),
            ...(canManageDashboards && !dashboardsOff
                ? [{ id: 'new-dashboard', label: __('Crear tablero nuevo'), icon: LayoutDashboard, section: __('Acciones'), keywords: 'nuevo tablero dashboard graficos crear', href: '/dashboards?new=1' }]
                : []),
            ...(onScan && (canViewRecords || canViewOwnRecords)
                ? [{ id: 'scan', label: __('Escanear un código'), description: __('QR o código de barras, con la cámara'), icon: ScanLine, section: __('Acciones'), keywords: 'escanear qr barras camara codigo sku inventario', action: onScan }]
                : []),
            ...helpCommands.actions,
        ];
        for (const c of [...nav, ...actions]) {
            if (!typing || paletteMatches(`${c.label} ${c.keywords ?? ''}`, q)) out.push(c);
        }
        // v0.1.521 — las guías van DESPUÉS de los lugares y las acciones: «automatizaciones»
        // ofrecía siete artículos antes que la pantalla.
        if (typing) out.push(...helpCommands.guides);
        return out;
    }, [
        query,
        typing,
        searchable,
        recents,
        pageCommands,
        records.data,
        lists.data,
        folderName,
        dashboards.data,
        canSeeDashboards,
        canAutomations,
        canManageAgents,
        sideNav.links,
        canManageLists,
        isSuperadmin,
        onCreateList,
        onShowShortcuts,
        onScan,
        canViewRecords,
        canViewOwnRecords,
        canCreateRecords,
        isAdmin,
        canManageDashboards,
        dashboardsOff,
        theme.resolved,
        theme.mode,
        helpCommands,
    ]);

    useEffect(() => {
        if (open) {
            setQuery(initialQuery ?? '');
            setActiveIndex(0);
        }
        // Sólo al abrir: el texto inicial no pisa lo que la persona escribe.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    useEffect(() => {
        if (activeIndex >= commands.length) setActiveIndex(Math.max(0, commands.length - 1));
    }, [commands.length, activeIndex]);

    // El elegido con el teclado siempre queda a la vista (antes se podía bajar
    // con ↓ hasta un item fuera del área visible).
    useEffect(() => {
        const el = listRef.current?.querySelector<HTMLElement>(`[data-cmd-index="${activeIndex}"]`);
        el?.scrollIntoView({ block: 'nearest' });
    }, [activeIndex]);

    const searchingRecords = searchable && canSearchRecords && (records.isFetching || debounced.trim() !== query.trim());
    /** «Enter» antes de que llegue la respuesta: se abre el primero en cuanto llega. */
    const [openWhenReady, setOpenWhenReady] = useState(false);

    const runCommand = (cmd: GlobalCommand): void => {
        onOpenChange(false);
        if (cmd.recent) pushRecent(tenantId, cmd.recent);
        if (cmd.href) navigate(cmd.href);
        else cmd.action?.();
    };

    const handleKeyDown = (e: React.KeyboardEvent): void => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((i) => Math.min(commands.length - 1, i + 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => Math.max(0, i - 1));
        } else if (e.key === 'Home') {
            e.preventDefault();
            setActiveIndex(0);
        } else if (e.key === 'End') {
            e.preventDefault();
            setActiveIndex(Math.max(0, commands.length - 1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const cmd = commands[activeIndex];
            // Un registro de la búsqueda anterior no es lo que acaba de escribir.
            if (searchingRecords && (!cmd || cmd.rowActions)) setOpenWhenReady(true);
            else if (cmd) runCommand(cmd);
        }
    };

    useEffect(() => {
        if (!openWhenReady || searchingRecords) return;
        setOpenWhenReady(false);
        const cmd = commands[activeIndex];
        if (open && cmd) runCommand(cmd);
        // `runCommand` es de este render: con él en las dependencias correría en cada uno.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openWhenReady, searchingRecords, commands]);

    // Agrupamos preservando orden.
    const grouped = useMemo(() => {
        const map = new Map<string, GlobalCommand[]>();
        commands.forEach((cmd) => {
            if (!map.has(cmd.section)) map.set(cmd.section, []);
            map.get(cmd.section)!.push(cmd);
        });
        return Array.from(map.entries());
    }, [commands]);

    const activeId = commands[activeIndex]?.id;
    const hits = records.data?.length ?? 0;
    const answered = searchable && canSearchRecords && !searchingRecords;
    const changeQuery = (next: string): void => {
        setQuery(next);
        setActiveIndex(0);
        setOpenWhenReady(false);
    };

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-bg-black/40 imcrm-backdrop-blur-sm" />
                <Dialog.Content
                    data-testid="command-palette"
                    aria-describedby={undefined}
                    className={cn(
                        'imcrm-fixed imcrm-left-1/2 imcrm-top-[8vh] imcrm-z-50 imcrm-w-[calc(100%-1.5rem)] imcrm-max-w-xl sm:imcrm-top-[12vh]',
                        'imcrm--translate-x-1/2',
                        'imcrm-flex imcrm-flex-col imcrm-overflow-hidden imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-shadow-imcrm-lg',
                    )}
                    onKeyDown={handleKeyDown}
                >
                    <Dialog.Title className="imcrm-sr-only">{__('Búsqueda global')}</Dialog.Title>
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-border-b imcrm-border-border imcrm-px-4">
                        <Search className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                        <input
                            ref={inputRef}
                            type="text"
                            autoFocus
                            autoComplete="off"
                            enterKeyHint="go"
                            maxLength={100}
                            role="combobox"
                            aria-expanded
                            aria-controls="imcrm-palette-list"
                            aria-activedescendant={activeId ? `imcrm-cmd-${activeId}` : undefined}
                            aria-label={__('Buscar')}
                            value={query}
                            onChange={(e) => changeQuery(e.target.value)}
                            placeholder={__('Buscar listas, registros, tableros…')}
                            className="imcrm-h-12 imcrm-w-full imcrm-bg-transparent imcrm-text-sm placeholder:imcrm-text-muted-foreground focus:imcrm-outline-none"
                        />
                        {searchingRecords && (
                            <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-animate-spin imcrm-text-muted-foreground" aria-label={__('Buscando registros…')} />
                        )}
                        {query !== '' && (
                            <button
                                type="button"
                                aria-label={__('Limpiar búsqueda')}
                                title={__('Limpiar búsqueda')}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                    changeQuery('');
                                    inputRef.current?.focus();
                                }}
                                className="imcrm-inline-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                            >
                                <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            </button>
                        )}
                        {onScan && (canViewRecords || canViewOwnRecords) && (
                            <button
                                type="button"
                                onClick={() => {
                                    onOpenChange(false);
                                    onScan();
                                }}
                                className="imcrm-inline-flex imcrm-h-8 imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-px-2 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                                title={__('Escanear un código QR o de barras')}
                                data-testid="palette-scan"
                            >
                                <ScanLine className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                <span className="imcrm-hidden sm:imcrm-inline">{__('Escanear')}</span>
                                <span className="imcrm-sr-only sm:imcrm-hidden">{__('Escanear')}</span>
                            </button>
                        )}
                    </div>

                    {!typing && canSearchRecords && (
                        <p className="imcrm-border-b imcrm-border-border imcrm-px-4 imcrm-py-2 imcrm-text-xs imcrm-leading-relaxed imcrm-text-muted-foreground" data-testid="palette-hint">
                            {hint}
                        </p>
                    )}

                    <div
                        ref={listRef}
                        id="imcrm-palette-list"
                        role="listbox"
                        aria-label={__('Resultados')}
                        className="imcrm-max-h-[min(60vh,28rem)] imcrm-overflow-y-auto imcrm-py-2"
                    >
                        {commands.length === 0 ? (
                            searchingRecords ? (
                                <p className="imcrm-px-4 imcrm-py-6 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">{__('Buscando…')}</p>
                            ) : records.isError && searchable ? null : (
                                <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-1 imcrm-px-6 imcrm-py-6 imcrm-text-center" data-testid="palette-empty">
                                    <p className="imcrm-text-sm imcrm-font-medium">{sprintf(__('Nada coincide con «%s»'), query.trim())}</p>
                                    <p className="imcrm-text-xs imcrm-leading-relaxed imcrm-text-muted-foreground">
                                        {searchable ? __('Revisa cómo está escrito o prueba con menos palabras.') : __('Escribe 2 letras para buscar registros')}
                                    </p>
                                </div>
                            )
                        ) : (
                            (() => {
                                let globalIndex = -1;
                                return grouped.map(([section, items]) => (
                                    <div key={section} role="group" className="imcrm-mb-2 last:imcrm-mb-0" aria-label={section}>
                                        <p role="presentation" className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-px-4 imcrm-py-1 imcrm-text-[10px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">
                                            {section === __('Recientes') && <Clock className="imcrm-h-3 imcrm-w-3" aria-hidden />}
                                            {section}
                                        </p>
                                        {items.map((cmd) => {
                                            globalIndex++;
                                            const idx = globalIndex;
                                            const Icon = cmd.icon;
                                            const isActive = idx === activeIndex;
                                            return (
                                                <button
                                                    key={cmd.id}
                                                    id={`imcrm-cmd-${cmd.id}`}
                                                    type="button"
                                                    role="option"
                                                    aria-selected={isActive}
                                                    data-cmd-index={idx}
                                                    tabIndex={-1}
                                                    onClick={() => runCommand(cmd)}
                                                    onMouseMove={() => {
                                                        if (activeIndex !== idx) setActiveIndex(idx);
                                                    }}
                                                    className={cn(
                                                        'imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-3 imcrm-px-4 imcrm-py-2 imcrm-text-left imcrm-text-sm imcrm-transition-colors',
                                                        isActive && 'imcrm-bg-accent',
                                                        // Los de la búsqueda anterior, hasta que llegan los nuevos.
                                                        searchingRecords && cmd.rowActions && 'imcrm-opacity-60',
                                                    )}
                                                >
                                                    <Icon
                                                        className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0', !cmd.iconColor && 'imcrm-text-muted-foreground')}
                                                        style={cmd.iconColor ? { color: cmd.iconColor } : undefined}
                                                        aria-hidden
                                                    />
                                                    <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                                                        <span className="imcrm-truncate imcrm-font-medium">{cmd.label}</span>
                                                        {cmd.description && (
                                                            <span className="imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">
                                                                {cmd.description}
                                                                {cmd.matches?.map((m) => (
                                                                    <span key={m.label}>
                                                                        {' · '}
                                                                        {m.label}: <span className="imcrm-font-medium imcrm-text-foreground">{m.value}</span>
                                                                    </span>
                                                                ))}
                                                            </span>
                                                        )}
                                                    </span>
                                                    {cmd.rowActions && cmd.href && isActive && (
                                                        <RowActions href={cmd.href} />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                ));
                            })()
                        )}
                        {/* Qué pasó con los registros, cuando la lista sola no lo dice. */}
                        {searchable && records.isError && !searchingRecords && (
                            <div role="alert" className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-center imcrm-gap-x-2 imcrm-px-4 imcrm-py-2 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                                <span>{records.error instanceof ApiError && records.error.status === 503 ? records.error.message : __('No se pudieron buscar los registros.')}</span>
                                <button type="button" className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline" onClick={() => void records.refetch()}>
                                    {__('Reintentar')}
                                </button>
                            </div>
                        )}
                        {answered && !records.isError && commands.length > 0 && (hits === 0 || hits >= GLOBAL_SEARCH_LIMIT) && (
                            <p className="imcrm-px-4 imcrm-py-2 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                                {hits === 0
                                    ? sprintf(__('Ningún registro coincide con «%s».'), query.trim())
                                    : sprintf(__('Se muestran los %d primeros registros. Escribe algo más para afinar.'), GLOBAL_SEARCH_LIMIT)}
                            </p>
                        )}
                    </div>

                    <footer className="imcrm-hidden imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-px-4 imcrm-py-2 imcrm-text-[10px] imcrm-text-muted-foreground sm:imcrm-flex">
                        <span className="imcrm-flex imcrm-items-center imcrm-gap-3">
                            <span className="imcrm-flex imcrm-items-center imcrm-gap-1">
                                <kbd className="imcrm-rounded imcrm-bg-muted imcrm-px-1 imcrm-py-0.5">↑↓</kbd>
                                {__('navegar')}
                            </span>
                            <span className="imcrm-flex imcrm-items-center imcrm-gap-1">
                                <kbd className="imcrm-rounded imcrm-bg-muted imcrm-px-1 imcrm-py-0.5">⏎</kbd>
                                {__('abrir')}
                            </span>
                            <span className="imcrm-flex imcrm-items-center imcrm-gap-1">
                                <kbd className="imcrm-rounded imcrm-bg-muted imcrm-px-1 imcrm-py-0.5">Esc</kbd>
                                {__('cerrar')}
                            </span>
                        </span>
                        <span className="imcrm-flex imcrm-items-center imcrm-gap-1">
                            {!typing && <Lightbulb className="imcrm-h-3 imcrm-w-3" aria-hidden />}
                            {!typing
                                ? __('Consejo: escribe «nuevo» para crear un registro o «oscuro» para cambiar el tema.')
                                : query.trim().length < 2
                                  ? __('Escribe 2 letras para buscar registros')
                                  : sprintf(_n('%d resultado', '%d resultados', commands.length), commands.length)}
                        </span>
                    </footer>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

/**
 * v0.1.504 (K8) — Las acciones de la fila de un registro (como ClickUp): abrir
 * en una pestaña nueva y copiar el enlace, sin cerrar la paleta.
 */
function RowActions({ href }: { href: string }): JSX.Element {
    const [copied, setCopied] = useState(false);
    const url = `${window.location.origin}${window.location.pathname}#${href}`;
    const stop = (e: React.SyntheticEvent): void => {
        e.preventDefault();
        e.stopPropagation();
    };
    const btn = 'imcrm-inline-flex imcrm-h-6 imcrm-w-6 imcrm-items-center imcrm-justify-center imcrm-rounded imcrm-text-muted-foreground hover:imcrm-bg-background hover:imcrm-text-foreground';
    return (
        // Atajos para el mouse dentro de la opción: el lector de pantalla y el teclado eligen la opción entera.
        <span className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-0.5" aria-hidden>
            <span
                title={__('Abrir en una pestaña nueva')}
                className={btn}
                onClick={(e) => {
                    stop(e);
                    window.open(url, '_blank', 'noopener');
                }}
            >
                <ExternalLink className="imcrm-h-3.5 imcrm-w-3.5" />
            </span>
            <span
                title={copied ? __('Copiado') : __('Copiar enlace')}
                className={btn}
                onClick={(e) => {
                    stop(e);
                    void copyText(url).then(() => setCopied(true), () => undefined);
                }}
            >
                <Copy className="imcrm-h-3.5 imcrm-w-3.5" />
            </span>
        </span>
    );
}
