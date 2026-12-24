import {
    BarChart3,
    Bell,
    Bot,
    Building2,
    ExternalLink,
    GraduationCap,
    Lightbulb,
    Link2,
    List as ListIcon,
    ListChecks,
    Megaphone,
    Pin,
    Settings,
    ShieldAlert,
    Zap,
} from 'lucide-react';
import {
    SIDE_NAV_SECTIONS,
    isInternalSideNavUrl,
    parseSideNavItem,
    safeSideNavUrl,
    type EffectiveSideNav,
    type SideNavLink,
    type SideNavSection,
} from '@imagina-base/shared';

import type { MobileNavEntity, TabIconComponent } from '@/admin/layout/mobileNav';
import { listIcon } from '@/lib/listIcons';

/**
 * v0.1.528 — El menú lateral del computador (el riel oscuro), a gusto. Aquí
 * está lo puro: el catálogo de secciones, cómo se resuelve lo guardado contra
 * lo que la persona puede usar y qué queda marcado en cada pantalla. Quién
 * manda sobre quién (el de siempre ← la empresa ← la persona) vive en shared
 * (`side-nav.ts`).
 */

/** Sección del riel — derivada de la RUTA (no estado aparte). Decide el panel. */
export type RailSection = 'home' | 'mywork' | 'favorites' | 'dashboards' | 'agents' | 'agency' | 'learn' | 'settings' | 'platform';

export interface SideSectionDef {
    section: SideNavSection;
    label: string;
    /** Tooltip cuando la etiqueta del riel va abreviada. */
    title?: string;
    /** Para qué sirve (el renglón del editor). */
    hint: string;
    icon: TabIconComponent;
    to: string;
    prefixes: string[];
    /** El panel que se asoma al pasar el mouse. */
    panel?: RailSection;
    /** Ancla de los recorridos (`data-tour`). */
    dataTour?: string;
}

export const SIDE_SECTIONS: Record<SideNavSection, SideSectionDef> = {
    lists: { section: 'lists', label: 'Listas', hint: 'Tus listas y carpetas', icon: ListIcon, to: '/lists', prefixes: ['/lists', '/folders'], panel: 'home', dataTour: 'rail-lists' },
    mywork: { section: 'mywork', label: 'Mi trabajo', hint: 'Lo que tienes asignado, por fecha', icon: ListChecks, to: '/my-work', prefixes: ['/my-work', '/approvals'], panel: 'mywork', dataTour: 'rail-mywork' },
    favorites: { section: 'favorites', label: 'Favoritos', hint: 'Lo que anclaste para tenerlo a mano', icon: Pin, to: '/favorites', prefixes: ['/favorites'], panel: 'favorites', dataTour: 'rail-favorites' },
    dashboards: { section: 'dashboards', label: 'Tableros', hint: 'Cifras y gráficos de tus listas', icon: BarChart3, to: '/dashboards', prefixes: ['/dashboards', '/reports'], panel: 'dashboards', dataTour: 'rail-dashboards' },
    agency: { section: 'agency', label: 'Agencia', title: 'Empresas cliente de tu agencia', hint: 'Empresas cliente de tu agencia', icon: Building2, to: '/agency', prefixes: ['/agency'], panel: 'agency', dataTour: 'rail-agency' },
    agents: { section: 'agents', label: 'Agentes', title: 'Agentes de IA', hint: 'Compañeros de IA que trabajan solos', icon: Bot, to: '/agents', prefixes: ['/agents'], panel: 'agents', dataTour: 'rail-agents' },
    learn: { section: 'learn', label: 'Aprende', title: 'Centro de aprendizaje', hint: 'El manual de cada parte de la app', icon: GraduationCap, to: '/aprende', prefixes: ['/aprende'], panel: 'learn', dataTour: 'rail-learn' },
    settings: { section: 'settings', label: 'Ajustes', hint: 'Tu cuenta y la empresa', icon: Settings, to: '/settings', prefixes: ['/settings'], panel: 'settings', dataTour: 'rail-settings' },
    platform: { section: 'platform', label: 'Plataforma', hint: 'Consola del operador', icon: ShieldAlert, to: '/platform', prefixes: ['/platform'], panel: 'platform', dataTour: 'rail-platform' },
    automations: { section: 'automations', label: 'Automatizaciones', title: 'Automatizaciones', hint: 'Las automatizaciones de todas tus listas', icon: Zap, to: '/automations', prefixes: ['/automations'] },
    inbox: { section: 'inbox', label: 'Avisos', hint: 'Menciones, asignaciones y aprobaciones', icon: Bell, to: '/avisos', prefixes: ['/avisos'] },
    ideas: { section: 'ideas', label: 'Ideas', title: 'Ideas para tu negocio', hint: 'Automatizaciones listas para activar', icon: Lightbulb, to: '/ideas', prefixes: ['/ideas'] },
    whatsnew: { section: 'whatsnew', label: 'Novedades', hint: 'Lo nuevo de cada versión', icon: Megaphone, to: '/novedades', prefixes: ['/novedades'] },
};

/** El nombre largo de una sección (en el editor y en «Más» sí entra). */
export function sideSectionName(def: SideSectionDef): string {
    return def.section === 'automations' || def.section === 'ideas' ? def.title! : def.label;
}

export function railSectionFromPath(pathname: string): RailSection {
    if (pathname.startsWith('/my-work')) return 'mywork';
    if (pathname.startsWith('/favorites')) return 'favorites';
    // v0.1.464 (J1) — los informes vivían dentro de Tableros; su enlace viejo
    // (v0.1.492: retirados) redirige a su tablero.
    if (pathname.startsWith('/dashboards') || pathname.startsWith('/reports')) return 'dashboards';
    if (pathname.startsWith('/agents')) return 'agents';
    if (pathname.startsWith('/agency')) return 'agency';
    if (pathname.startsWith('/aprende') || pathname.startsWith('/ideas')) return 'learn';
    if (pathname.startsWith('/settings')) return 'settings';
    if (pathname.startsWith('/platform')) return 'platform';
    return 'home';
}

export interface SideNavContext {
    /** Secciones que esta persona puede usar. */
    available: (section: SideNavSection) => boolean;
    /** Listas y tableros que ve, por ID. `undefined` = todavía cargando. */
    lists?: ReadonlyMap<number, MobileNavEntity>;
    dashboards?: ReadonlyMap<number, MobileNavEntity>;
}

export interface RailEntry {
    /** Lo guardado (`'learn'`, `'list:12'`, `'link:ab12'`). */
    key: string;
    kind: 'section' | 'list' | 'dashboard' | 'link';
    label: string;
    /** El nombre largo (tooltip, editor, «Más»). */
    name: string;
    hint: string;
    icon: TabIconComponent;
    /** Una ruta de la app… */
    to?: string;
    /** …o una página de afuera (se abre en otra pestaña). */
    href?: string;
    prefixes: string[];
    panel?: RailSection;
    dataTour?: string;
    section?: SideNavSection;
    link?: SideNavLink;
    /** Una lista o un tablero que todavía se está cargando. */
    pending?: boolean;
}

export function sectionEntry(section: SideNavSection): RailEntry {
    const d = SIDE_SECTIONS[section];
    return {
        key: section,
        kind: 'section',
        label: d.label,
        name: sideSectionName(d),
        hint: d.hint,
        icon: d.icon,
        to: d.to,
        prefixes: d.prefixes,
        panel: d.panel,
        dataTour: d.dataTour,
        section,
    };
}

/** Un elemento guardado → lo que se dibuja; null si la persona no lo puede usar o ya no existe. */
export function sideNavEntry(key: string, links: readonly SideNavLink[], ctx: SideNavContext): RailEntry | null {
    const ref = parseSideNavItem(key);
    if (!ref) return null;
    if (ref.kind === 'section') return ctx.available(ref.section) ? sectionEntry(ref.section) : null;
    if (ref.kind === 'link') {
        const link = links.find((l) => l.id === ref.id);
        const url = link ? safeSideNavUrl(link.url) : null;
        if (!link || url === null) return null;
        const internal = isInternalSideNavUrl(url);
        return {
            key,
            kind: 'link',
            label: link.label,
            name: link.label,
            hint: internal ? 'Un lugar de la app' : url.replace(/^https?:\/\//i, ''),
            icon: listIcon(link.icon) ?? (internal ? Link2 : ExternalLink),
            ...(internal ? { to: url } : { href: url }),
            // Sin prefijo: un enlace nunca le quita la marca a la sección en la que estás.
            prefixes: [],
            link,
        };
    }
    if (ref.kind === 'dashboard' && !ctx.available('dashboards')) return null;
    const map = ref.kind === 'list' ? ctx.lists : ctx.dashboards;
    const hint = ref.kind === 'list' ? 'Una lista' : 'Un tablero';
    if (map === undefined) {
        return { key, kind: ref.kind, label: '', name: '', hint, icon: ref.kind === 'list' ? ListIcon : BarChart3, prefixes: [], pending: true };
    }
    const entity = map.get(ref.id);
    if (!entity) return null;
    return { key, kind: ref.kind, label: entity.name, name: entity.name, hint, icon: entity.icon, to: entity.to, prefixes: [entity.prefix] };
}

/** Lo que va en el riel, en orden. */
export function resolveSideNav(nav: Pick<EffectiveSideNav, 'items' | 'links'>, ctx: SideNavContext): RailEntry[] {
    return nav.items.map((k) => sideNavEntry(k, nav.links, ctx)).filter((e): e is RailEntry => e !== null);
}

/**
 * Lo que la persona puede usar y no está en el riel: lo que se quitó y las
 * secciones que no vienen puestas. Es el contenido de «Más», así que quitar
 * algo del menú nunca lo pierde.
 */
export function hiddenSideNav(nav: EffectiveSideNav, ctx: SideNavContext): RailEntry[] {
    const shown = new Set(nav.items);
    const sections = SIDE_NAV_SECTIONS.filter((s) => !shown.has(s) && ctx.available(s)).map(sectionEntry);
    const rest = nav.hidden
        .filter((k) => parseSideNavItem(k)?.kind !== 'section')
        .map((k) => sideNavEntry(k, nav.links, ctx))
        .filter((e): e is RailEntry => e !== null && !e.pending);
    return [...sections, ...rest];
}

/** La marca de «Más»: estás en algo que no está en el riel. */
export const MORE_KEY = 'more';

/**
 * Qué queda marcado en `pathname`: lo más específico (una lista puntual le
 * gana a «Listas»). Una pantalla sin elemento propio marca la sección de su
 * panel, como siempre; si esa sección se quitó, «Más».
 */
export function activeRailKey(pathname: string, entries: readonly Pick<RailEntry, 'key' | 'prefixes' | 'panel'>[]): string {
    let best: string | null = null;
    let bestLen = -1;
    for (const e of entries) {
        for (const p of e.prefixes) {
            if ((pathname === p || pathname.startsWith(`${p}/`)) && p.length > bestLen) {
                best = e.key;
                bestLen = p.length;
            }
        }
    }
    if (best !== null) return best;
    // v0.1.528 — «Automatizaciones», «Ideas»… son opcionales: sin su elemento, manda el panel.
    const panel = railSectionFromPath(pathname);
    return entries.find((e) => e.panel === panel)?.key ?? MORE_KEY;
}

/** ¿El menú tiene (o abre en) alguna lista o algún tablero puntual? Para pedirlos sólo entonces. */
export function sideNavNeeds(nav: Pick<EffectiveSideNav, 'items' | 'hidden'>): { lists: boolean; dashboards: boolean } {
    const all = [...nav.items, ...nav.hidden];
    return { lists: all.some((k) => k.startsWith('list:')), dashboards: all.some((k) => k.startsWith('dashboard:')) };
}

/**
 * Con qué abre la app. `undefined` = todavía cargando la lista o el tablero.
 * Lo que la persona no puede ver (o ya no existe) cae en Listas.
 */
export function startRoute(start: string, ctx: SideNavContext): string | undefined {
    const entry = sideNavEntry(start, [], ctx);
    if (entry?.pending) return undefined;
    return entry?.to ?? '/lists';
}

/**
 * Lo que la persona escribe o pega → lo que se guarda. Un enlace de esta misma
 * app se guarda como ruta (sigue sirviendo si cambia el dominio y abre aquí, no
 * en otra pestaña); `ejemplo.com` se completa con `https://`. null = no sirve.
 */
export function normalizeSideNavUrl(raw: string, here: { origin: string; pathname: string }): string | null {
    const text = raw.trim();
    if (text === '') return null;
    const app = `${here.origin}${here.pathname}`;
    if (text.startsWith(`${app}#/`)) return safeSideNavUrl(text.slice(app.length + 1));
    if (text.startsWith('#/')) return safeSideNavUrl(text.slice(1));
    if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[a-z0-9.-]+\.[a-z]{2,}:\d+(\/|$)/i.test(text)) return safeSideNavUrl(text);
    if (text.startsWith('/')) return safeSideNavUrl(text);
    return /^[^\s/?#]+\.[^\s/?#.]{2,}/.test(text) ? safeSideNavUrl(`https://${text}`) : null;
}

/** Mueve un elemento de un lugar a otro. */
export function moveTo<T>(items: readonly T[], from: number, to: number): T[] {
    const next = [...items];
    if (from < 0 || from >= next.length) return next;
    const [moved] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, moved!);
    return next;
}

/**
 * Orden nuevo tras mover en lo que se VE. Lo que está en el menú pero esta
 * persona no ve (Agencia, un tablero sin permiso) conserva su vecino de atrás:
 * el admin que ordena el de la empresa no se lo desordena a quien sí lo ve.
 */
export function mergeVisibleOrder(all: readonly string[], visible: readonly string[]): string[] {
    const shown = new Set(visible);
    const trailing = new Map<string | null, string[]>();
    let anchor: string | null = null;
    for (const key of all) {
        if (shown.has(key)) anchor = key;
        else trailing.set(anchor, [...(trailing.get(anchor) ?? []), key]);
    }
    return [...(trailing.get(null) ?? []), ...visible.flatMap((k) => [k, ...(trailing.get(k) ?? [])])];
}
