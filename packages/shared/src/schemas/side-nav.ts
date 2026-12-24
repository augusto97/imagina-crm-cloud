import { z } from 'zod';

/**
 * v0.1.528 — El menú lateral del computador (el riel oscuro), a gusto.
 *
 * Pedido del usuario: «hay empresas que no necesitan "Mi trabajo" ni
 * "Favoritos"… o que tal vez quieran ocultar "Aprende" o agregar cositas».
 *
 * Hay DOS niveles, y cada uno guarda sólo lo que CAMBIA del de arriba:
 *  - el de la empresa (`tenants.settings.side_nav`), que arma el admin sobre
 *    el menú de siempre;
 *  - el de cada persona en esa empresa (`memberships.settings.side_nav`),
 *    sobre el de la empresa.
 *
 * Lo que cambia son tres cosas sueltas: `order` (en qué orden va), `added` (lo
 * que se puso) y `hidden` (lo que se quitó). No es una foto del menú: así una
 * sección que estrena una versión, un permiso que la persona gana, un acceso
 * que la empresa suma o algo que la empresa quita le llega también a quien ya
 * movió el suyo, y lo que esa persona puso o quitó a propósito se respeta.
 *
 * Un elemento es una SECCIÓN de la app, una lista o un tablero puntual (por
 * ID, nunca por slug: regla de oro nº 1) o un ENLACE propio.
 */
export const SIDE_NAV_SECTIONS = [
    'lists',
    'mywork',
    'favorites',
    'dashboards',
    'agency',
    'agents',
    'learn',
    'settings',
    'platform',
    // Opcionales: no vienen puestas, se agregan.
    'automations',
    'inbox',
    'ideas',
    'whatsnew',
] as const;
export type SideNavSection = (typeof SIDE_NAV_SECTIONS)[number];

/** El menú de siempre, en su orden. */
export const SIDE_NAV_DEFAULT_ITEMS: readonly SideNavSection[] = [
    'lists',
    'mywork',
    'favorites',
    'dashboards',
    'agency',
    'agents',
    'learn',
    'settings',
    'platform',
];

/** No se pueden quitar (sí mover): sin ellas alguien se queda sin salida. */
export const SIDE_NAV_LOCKED: readonly SideNavSection[] = ['lists', 'settings', 'platform'];

/** Cuánto puede agregar cada nivel (listas, tableros, enlaces y secciones opcionales). */
export const SIDE_NAV_MAX_ADDED = 15;
export const SIDE_NAV_MAX_LINKS = 10;
export const SIDE_NAV_LINK_LABEL_MAX = 30;

export type SideNavItemRef =
    | { kind: 'section'; section: SideNavSection }
    | { kind: 'list'; id: number }
    | { kind: 'dashboard'; id: number }
    | { kind: 'link'; id: string };

const SECTION_SET = new Set<string>(SIDE_NAV_SECTIONS);
const LOCKED_SET = new Set<string>(SIDE_NAV_LOCKED);
const ENTITY_RE = /^(list|dashboard):([1-9]\d{0,15})$/;
const LINK_RE = /^link:([a-z0-9]{4,16})$/;

/** Lee un elemento guardado (`'learn'`, `'list:12'`, `'link:ab12cd'`); null si no es válido. */
export function parseSideNavItem(raw: unknown): SideNavItemRef | null {
    if (typeof raw !== 'string') return null;
    if (SECTION_SET.has(raw)) return { kind: 'section', section: raw as SideNavSection };
    const link = LINK_RE.exec(raw);
    if (link) return { kind: 'link', id: link[1]! };
    const m = ENTITY_RE.exec(raw);
    if (!m) return null;
    const id = Number(m[2]);
    if (!Number.isSafeInteger(id)) return null;
    return m[1] === 'list' ? { kind: 'list', id } : { kind: 'dashboard', id };
}

export function isLockedSideNavItem(key: string): boolean {
    return LOCKED_SET.has(key);
}

/**
 * La dirección de un enlace propio: una página de afuera (`https://…`) o un
 * lugar de la app (`/lists/ventas/records?view=4`, sin dominio, para que siga
 * sirviendo si la empresa cambia de dominio). Cualquier otra cosa —en especial
 * `javascript:`— da null.
 */
export function safeSideNavUrl(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const url = raw.trim();
    // eslint-disable-next-line no-control-regex -- buscar caracteres de control ES el punto
    if (url === '' || url.length > 1000 || /[\u0000-\u0020\u007f\\]/.test(url)) return null;
    if (url.startsWith('/')) return url.startsWith('//') ? null : url;
    // Sin usuario en la dirección (`https://banco.com@otro.test` engaña al leerla).
    return /^https?:\/\/[^/?#@]+([/?#]|$)/i.test(url) ? url : null;
}

export function isInternalSideNavUrl(url: string): boolean {
    return url.startsWith('/');
}

const itemSchema = z
    .string()
    .max(40)
    .refine((v) => parseSideNavItem(v) !== null, { message: 'Elemento desconocido' });

const uniqueItems = (max: number) =>
    z
        .array(itemSchema)
        .max(max)
        .refine((items) => new Set(items).size === items.length, { message: 'Hay un elemento repetido' });

export const sideNavLinkSchema = z.object({
    id: z.string().regex(/^[a-z0-9]{4,16}$/),
    label: z.string().trim().min(1, { message: 'Ponle un nombre' }).max(SIDE_NAV_LINK_LABEL_MAX),
    url: z
        .string()
        .trim()
        .max(1000)
        .refine((v) => safeSideNavUrl(v) !== null, { message: 'Escribe una dirección que empiece con https://' }),
    /** Clave del catálogo de íconos de las listas. */
    icon: z
        .string()
        .regex(/^[a-z0-9_]{1,40}$/)
        .nullable()
        .default(null),
});
export type SideNavLink = z.infer<typeof sideNavLinkSchema>;

/** La pantalla con la que abre la app: una sección, una lista o un tablero. */
const startSchema = z
    .string()
    .max(40)
    .refine((v) => isSideNavStart(v), { message: 'Esa pantalla no puede ser la de inicio' });

/** Ajustes y Plataforma no son un inicio, y un enlace tampoco (puede ser de afuera). */
export function isSideNavStart(raw: unknown): raw is string {
    const ref = parseSideNavItem(raw);
    if (!ref || ref.kind === 'link') return false;
    return ref.kind !== 'section' || (ref.section !== 'settings' && ref.section !== 'platform');
}

export const sideNavConfigSchema = z.object({
    /** El orden. Lo que no está aquí va en su lugar de siempre. */
    order: uniqueItems(60).default([]),
    /** Lo que se puso y no viene del nivel de arriba (o que el de arriba quitó). */
    added: uniqueItems(SIDE_NAV_MAX_ADDED).default([]),
    /** Lo que se quitó del nivel de arriba. */
    hidden: uniqueItems(60).default([]),
    links: z
        .array(sideNavLinkSchema)
        .max(SIDE_NAV_MAX_LINKS)
        .refine((links) => new Set(links.map((l) => l.id)).size === links.length, { message: 'Hay un enlace repetido' })
        .default([]),
    /** Los nombres debajo de los íconos; null = lo que diga el nivel de arriba. */
    labels: z.boolean().nullable().default(null),
    /** Con qué abre la app; null = lo que diga el nivel de arriba (Listas). */
    start: startSchema.nullable().default(null),
});
export type SideNavConfig = z.infer<typeof sideNavConfigSchema>;

/** `GET /me/side-nav`: el menú de la persona y el de la empresa (null = no se tocó). */
export const sideNavStateSchema = z.object({
    own: sideNavConfigSchema.nullable(),
    team: sideNavConfigSchema.nullable(),
});
export type SideNavState = z.infer<typeof sideNavStateSchema>;

/** Lectura tolerante de lo guardado: un valor raro cuenta como «nada elegido». */
export function readSideNavConfig(raw: unknown): SideNavConfig | null {
    if (!raw || typeof raw !== 'object') return null;
    const parsed = sideNavConfigSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
}

export type SideNavSource = 'own' | 'team' | 'default';

export interface EffectiveSideNav {
    /** Lo que va en el menú, en orden (falta quitar lo que la persona no puede usar). */
    items: string[];
    /** Lo que alguien quitó: se ofrece en «Más». */
    hidden: string[];
    /** Los enlaces de la empresa y los propios. */
    links: SideNavLink[];
    labels: boolean;
    start: string;
    source: SideNavSource;
}

/** Lo que cierra el menú: lo que se agrega va antes, con el trabajo. */
const TAIL = new Set<string>(['learn', 'settings', 'platform']);

/** Un nivel sobre el de arriba: qué se ve y en qué orden. */
function applyLevel(base: readonly string[], config: SideNavConfig): string[] {
    const added = new Set(config.added);
    const hidden = new Set(config.hidden.filter((k) => !LOCKED_SET.has(k) && !added.has(k)));
    const inherited = base.filter((k) => !hidden.has(k));
    const extras = config.added.filter((k) => !base.includes(k));
    const wanted = new Set([...inherited, ...extras]);
    const out = config.order.filter((k) => wanted.has(k));
    const present = new Set(out);
    // Lo heredado que no está en el orden guardado va detrás de lo que lo precede siempre.
    let after = -1;
    for (const key of inherited) {
        if (present.has(key)) {
            after = out.indexOf(key);
            continue;
        }
        after += 1;
        out.splice(after, 0, key);
    }
    let end = out.length;
    while (end > 0 && TAIL.has(out[end - 1]!)) end -= 1;
    out.splice(end, 0, ...extras.filter((k) => !present.has(k)));
    return out;
}

/** El menú que vale: el de siempre ← el de la empresa ← el de la persona. */
export function effectiveSideNav(state: Partial<SideNavState> | null | undefined): EffectiveSideNav {
    const team = state?.team ?? null;
    const own = state?.own ?? null;

    let items: string[] = [...SIDE_NAV_DEFAULT_ITEMS];
    if (team) items = applyLevel(items, team);
    if (own) items = applyLevel(items, own);

    const links = new Map<string, SideNavLink>();
    for (const l of [...(team?.links ?? []), ...(own?.links ?? [])]) if (!links.has(l.id)) links.set(l.id, l);
    // Un enlace que ya no existe (la empresa lo borró) se cae solo.
    const alive = (k: string): boolean => {
        const ref = parseSideNavItem(k);
        return ref !== null && (ref.kind !== 'link' || links.has(ref.id));
    };
    const visible = new Set(items);
    const hidden = new Set([...(team?.hidden ?? []), ...(own?.hidden ?? [])].filter((k) => !visible.has(k)));

    return {
        items: items.filter(alive),
        hidden: [...hidden].filter(alive),
        links: [...links.values()],
        labels: own?.labels ?? team?.labels ?? true,
        start: own?.start ?? team?.start ?? 'lists',
        source: own ? 'own' : team ? 'team' : 'default',
    };
}

export const EMPTY_SIDE_NAV: SideNavConfig = { order: [], added: [], hidden: [], links: [], labels: null, start: null };

/** El menú sobre el que cambia un nivel: el de siempre (empresa) o el de la empresa (persona). */
export type SideNavLevel = 'team' | 'own';

/**
 * Los cambios del editor, sobre el nivel que se está editando. Todos devuelven
 * el nivel COMPLETO, listo para guardar.
 */
export function sideNavLevel(state: SideNavState, level: SideNavLevel): { config: SideNavConfig; view: EffectiveSideNav; base: readonly string[] } {
    const config = state[level] ?? EMPTY_SIDE_NAV;
    const scope: SideNavState = level === 'team' ? { own: null, team: state.team } : state;
    const base = level === 'team' ? SIDE_NAV_DEFAULT_ITEMS : effectiveSideNav({ own: null, team: state.team }).items;
    return { config, view: effectiveSideNav(scope), base };
}

const without = (list: readonly string[], key: string): string[] => list.filter((k) => k !== key);

export function reorderSideNav(state: SideNavState, level: SideNavLevel, order: readonly string[]): SideNavConfig {
    return { ...sideNavLevel(state, level).config, order: [...order] };
}

export function hideSideNavItem(state: SideNavState, level: SideNavLevel, key: string): SideNavConfig {
    const { config, base } = sideNavLevel(state, level);
    if (LOCKED_SET.has(key)) return config;
    const ref = parseSideNavItem(key);
    const inBase = base.includes(key);
    return {
        ...config,
        order: without(config.order, key),
        added: without(config.added, key),
        hidden: inBase ? [...without(config.hidden, key), key] : without(config.hidden, key),
        // Un enlace propio que se quita, se borra: no hay dónde más verlo.
        links: ref?.kind === 'link' && !inBase ? config.links.filter((l) => l.id !== ref.id) : config.links,
        start: config.start === key ? null : config.start,
    };
}

export function showSideNavItem(state: SideNavState, level: SideNavLevel, key: string): SideNavConfig {
    const { config, base } = sideNavLevel(state, level);
    const hidden = without(config.hidden, key);
    // Si el de arriba ya lo trae, basta con dejar de ocultarlo.
    if (base.includes(key)) return { ...config, hidden };
    return { ...config, hidden, added: [...without(config.added, key), key] };
}

/** Agrega un enlace propio (o cambia el que ya tiene ese id). */
export function putSideNavLink(state: SideNavState, level: SideNavLevel, link: SideNavLink): SideNavConfig {
    const { config } = sideNavLevel(state, level);
    const exists = config.links.some((l) => l.id === link.id);
    const key = `link:${link.id}`;
    return {
        ...config,
        links: exists ? config.links.map((l) => (l.id === link.id ? link : l)) : [...config.links, link],
        added: config.added.includes(key) ? config.added : [...config.added, key],
    };
}

/** ¿El nivel no cambia nada? Se guarda como «sin menú propio». */
export function isEmptySideNav(config: SideNavConfig): boolean {
    return (
        config.order.length === 0 &&
        config.added.length === 0 &&
        config.hidden.length === 0 &&
        config.links.length === 0 &&
        config.labels === null &&
        config.start === null
    );
}
