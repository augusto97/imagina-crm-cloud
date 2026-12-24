import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Check, Ellipsis, EyeOff, Home, SlidersHorizontal } from 'lucide-react';
import { hideSideNavItem, isLockedSideNavItem, isSideNavStart, sideNavLevel } from '@imagina-base/shared';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/toast';
import { useSaveSideNav, useSideNav } from '@/hooks/useSideNav';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import type { RailEntry } from './sideNav';

/** Dónde se arma el menú. */
export const SIDE_NAV_SETTINGS = '/settings?s=menu';

const ITEM =
    'imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-transition-colors imcrm-duration-100';
// v0.1.176 — velo y tinta salen de los tokens del riel (no de blanco fijo): un
// riel CLARO elegido en Marca lleva tinta oscura y velo oscuro.
const ON = 'imcrm-bg-sidebar-foreground/10 imcrm-text-sidebar-accent-foreground';
const OFF = 'imcrm-text-sidebar-foreground/80 hover:imcrm-bg-sidebar-accent hover:imcrm-text-sidebar-accent-foreground';

const VOWEL = 'aeiouáéíóúü';
const SYLLABLE = new RegExp(`([${VOWEL}])(?=(?:ch|ll|rr|qu|gu|[bcfgpt][lr]|dr|[^${VOWEL}\\s\\W])[${VOWEL}])`, 'giu');

/** «Oportunidades» no cabe en el riel: se corta por sílabas y con guion, no donde caiga. */
export function hyphenate(label: string): string {
    return label.replace(/\p{L}{10,}/gu, (word) => word.replace(SYLLABLE, '$1\u00ad'));
}

/** Ícono con su nombre debajo (hasta dos renglones, v0.1.286) o solo. */
export function RailGlyph({ icon: Icon, label, labels }: { icon: RailEntry['icon']; label: string; labels: boolean }): JSX.Element {
    return (
        <>
            <Icon className="imcrm-h-5 imcrm-w-5 imcrm-shrink-0" aria-hidden />
            {labels && (
                <span className="imcrm-line-clamp-2 imcrm-max-w-full imcrm-text-center imcrm-text-[10px] imcrm-font-medium imcrm-leading-[1.15] imcrm-tracking-[-0.01em] [overflow-wrap:anywhere]">
                    {hyphenate(label)}
                </span>
            )}
        </>
    );
}

/** Un elemento del riel: una sección, una lista, un tablero o un enlace. */
export function RailItem({
    entry,
    active,
    labels,
    onPeek,
    onUnpeek,
    onMenu,
}: {
    entry: RailEntry;
    active: boolean;
    labels: boolean;
    /** Hover: abre el panel flotante de esta sección (v0.1.145). */
    onPeek?: () => void;
    onUnpeek?: () => void;
    /** Click derecho (o la tecla de menú). */
    onMenu: (x: number, y: number) => void;
}): JSX.Element {
    if (entry.pending) {
        return (
            <span className={cn(ITEM, 'imcrm-py-2 imcrm-opacity-40')} aria-hidden>
                <RailGlyph icon={entry.icon} label=" " labels={labels} />
            </span>
        );
    }
    const title = __(sideTitle(entry));
    const props = {
        title: entry.href ? sprintf(/* translators: %s: nombre del enlace */ __('%s (se abre en otra pestaña)'), title) : title,
        // El nombre incluye lo que se ve («Aprende»): quien usa la voz lo nombra así.
        'aria-label': accessibleName(__(entry.label), title),
        'data-tour': entry.dataTour,
        'data-rail-key': entry.key,
        onMouseEnter: onPeek,
        onMouseLeave: onUnpeek,
        onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            // Con la tecla de menú no hay puntero: se abre junto al elemento.
            const byKey = e.clientX === 0 && e.clientY === 0;
            onMenu(byKey ? r.right : e.clientX, byKey ? r.top : e.clientY);
        },
        className: cn(ITEM, labels ? 'imcrm-px-0 imcrm-py-2' : 'imcrm-py-2.5', active ? ON : OFF),
    };
    const glyph = <RailGlyph icon={entry.icon} label={__(entry.label)} labels={labels} />;
    if (entry.href) {
        return (
            <a href={entry.href} target="_blank" rel="noopener noreferrer" {...props}>
                {glyph}
            </a>
        );
    }
    return (
        <Link to={entry.to!} aria-current={active ? 'page' : undefined} {...props}>
            {glyph}
        </Link>
    );
}

const TITLES: Partial<Record<string, string>> = {
    agency: 'Empresas cliente de tu agencia',
    agents: 'Agentes de IA',
    learn: 'Centro de aprendizaje',
};

/** El tooltip: el nombre completo cuando el del riel va abreviado. */
function sideTitle(entry: RailEntry): string {
    return TITLES[entry.key] ?? entry.name;
}

function accessibleName(label: string, title: string): string {
    const plain = label.replace(/\u00ad/g, '');
    return title.includes(plain) ? title : `${plain}: ${title}`;
}

/**
 * «Más», al final del riel: lo que no está en el menú (porque se quitó o
 * porque no viene puesto) y la puerta para armarlo. Quitar algo nunca lo pierde.
 */
export function RailMore({ entries, active, labels, onOpen }: { entries: readonly RailEntry[]; active: boolean; labels: boolean; onOpen: () => void }): JSX.Element {
    const navigate = useNavigate();
    // Al elegir un lugar se navega: el foco no vuelve a «Más» (quedaba marcado).
    const left = useRef(false);
    return (
        <DropdownMenu
            onOpenChange={(o) => {
                if (o) {
                    left.current = false;
                    onOpen();
                }
            }}
        >
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    data-tour="rail-more"
                    title={__('Más lugares y personalizar el menú')}
                    aria-label={__('Más: otros lugares y personalizar el menú')}
                    className={cn(ITEM, 'imcrm-w-full', labels ? 'imcrm-px-0 imcrm-py-2' : 'imcrm-py-2.5', active ? ON : OFF)}
                >
                    <RailGlyph icon={Ellipsis} label={__('Más')} labels={labels} />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="start" sideOffset={10} className="imcrm-w-64" data-testid="rail-more-menu" onCloseAutoFocus={(e) => left.current && e.preventDefault()}>
                {entries.length > 0 && (
                    <>
                        <DropdownMenuLabel>{__('No están en tu menú')}</DropdownMenuLabel>
                        {entries.map((e) => (
                            <DropdownMenuItem key={e.key} asChild onSelect={() => { left.current = true; }}>
                                {e.href ? (
                                    <a href={e.href} target="_blank" rel="noopener noreferrer" data-rail-key={e.key}>
                                        <e.icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                                        <span className="imcrm-truncate">{e.name}</span>
                                    </a>
                                ) : (
                                    <Link to={e.to!} data-rail-key={e.key}>
                                        <e.icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                                        <span className="imcrm-truncate">{e.kind === 'section' ? __(e.name) : e.name}</span>
                                    </Link>
                                )}
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                    </>
                )}
                <DropdownMenuItem
                    onSelect={() => {
                        left.current = true;
                        navigate(SIDE_NAV_SETTINGS);
                    }}
                    data-testid="rail-customize"
                >
                    <SlidersHorizontal className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                    {__('Personalizar el menú')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export interface RailMenuTarget {
    entry: RailEntry;
    x: number;
    y: number;
}

/** El menú del click derecho sobre un elemento del riel. */
export function RailItemMenu({ target, onClose }: { target: RailMenuTarget | null; onClose: () => void }): JSX.Element | null {
    const navigate = useNavigate();
    const toast = useToast();
    const { nav, state } = useSideNav();
    const save = useSaveSideNav('own', () => toast.error(__('No se pudo guardar tu menú')));
    // Se conserva mientras se cierra: si no, el contenido desaparece de golpe.
    const [last, setLast] = useState<RailMenuTarget | null>(null);
    if (target !== null && target !== last) setLast(target);
    const shown = target ?? last;
    if (!shown) return null;

    const { entry } = shown;
    const name = entry.kind === 'section' ? __(entry.name) : entry.name;
    const isStart = nav.start === entry.key;
    const before = state.own;

    const hide = (): void => {
        save(hideSideNavItem(state, 'own', entry.key));
        toast.show({
            title: sprintf(/* translators: %s: elemento del menú */ __('Quitaste «%s» de tu menú'), name),
            description: entry.kind === 'link' && !nav.items.includes(entry.key) ? undefined : __('Lo encuentras en «Más».'),
            variant: 'success',
            action: { label: __('Deshacer'), onClick: () => save(before) },
        });
    };
    const setStart = (): void => {
        const { config } = sideNavLevel(state, 'own');
        const teamStart = state.team?.start ?? 'lists';
        const next = isStart ? 'lists' : entry.key;
        save({ ...config, start: next === teamStart ? null : next });
        if (!isStart) toast.success(sprintf(/* translators: %s: elemento del menú */ __('La app abrirá en «%s»'), name));
    };

    return (
        <DropdownMenu open={target !== null} onOpenChange={(o) => !o && onClose()}>
            <DropdownMenuTrigger asChild>
                <span aria-hidden className="imcrm-pointer-events-none imcrm-fixed imcrm-h-0 imcrm-w-0" style={{ left: shown.x, top: shown.y }} />
            </DropdownMenuTrigger>
            <DropdownMenuContent key={`${entry.key}:${shown.x}:${shown.y}`} side="right" align="start" className="imcrm-w-60" data-testid="rail-item-menu">
                <DropdownMenuLabel className="imcrm-truncate">{name}</DropdownMenuLabel>
                {isSideNavStart(entry.key) && (
                    <DropdownMenuItem onSelect={setStart} data-testid="rail-start">
                        {isStart ? <Check className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary" aria-hidden /> : <Home className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />}
                        {isStart ? __('La app abre aquí') : __('Abrir la app aquí')}
                    </DropdownMenuItem>
                )}
                {!isLockedSideNavItem(entry.key) && (
                    <DropdownMenuItem onSelect={hide} data-testid="rail-hide">
                        <EyeOff className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                        {__('Quitar del menú')}
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate(SIDE_NAV_SETTINGS)}>
                    <SlidersHorizontal className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                    {__('Personalizar el menú')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
