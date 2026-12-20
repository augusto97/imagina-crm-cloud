import { useEffect, type CSSProperties } from 'react';
import { selfHostedFontFaces, type LayoutTheme, type RecordStyle } from '@imagina-base/shared';

/**
 * v0.1.230 — Presets de tema de la ficha. Un preset fija el acento, las
 * esquinas, el aire entre bloques y cómo se ve cada superficie; el diseño
 * puede pisar cualquiera de las cuatro cosas. Sin acento propio, la ficha
 * usa el color primario de la empresa (white-label).
 */
export interface ResolvedTheme {
    accent: string;
    radius: number;
    gap: number;
    surface: 'cards' | 'flat' | 'outlined';
    /**
     * v0.1.517 (ADR-S122) — el estilo de la ficha. Los presets, las esquinas,
     * el aire y la superficie del tema son del estilo «Clásico»; los otros
     * fijan los suyos (el acento vale en todos).
     */
    style: RecordStyle;
}

const PRESETS: Record<string, Omit<ResolvedTheme, 'accent' | 'style'> & { accent: string | null }> = {
    default: { accent: null, radius: 12, gap: 16, surface: 'cards' },
    minimal: { accent: null, radius: 8, gap: 20, surface: 'flat' },
    corporate: { accent: '#2a5bd7', radius: 6, gap: 14, surface: 'outlined' },
    fresh: { accent: '#0f9f6e', radius: 16, gap: 16, surface: 'cards' },
    warm: { accent: '#d9622b', radius: 14, gap: 16, surface: 'cards' },
};

const RADIUS = { none: 0, sm: 6, md: 10, lg: 14, xl: 18 } as const;
const GAP = { compact: 10, comfortable: 16, spacious: 24 } as const;

/** Lo que fija cada estilo nuevo (el de «Clásico» sale del tema). */
const STYLE_BASE: Record<Exclude<RecordStyle, 'classic'>, Omit<ResolvedTheme, 'accent' | 'style'>> = {
    clean: { radius: 10, gap: 24, surface: 'flat' },
    executive: { radius: 12, gap: 16, surface: 'outlined' },
    spotlight: { radius: 18, gap: 16, surface: 'cards' },
};

export function resolveTheme(theme: LayoutTheme | undefined, style: RecordStyle = 'classic'): ResolvedTheme {
    const base = PRESETS[theme?.preset ?? 'default'] ?? PRESETS.default!;
    const accent = theme?.accent ?? base.accent ?? 'hsl(var(--imcrm-primary))';
    if (style !== 'classic') return { accent, ...STYLE_BASE[style], style };
    return {
        accent,
        radius: theme?.radius ? RADIUS[theme.radius] : base.radius,
        gap: theme?.density ? GAP[theme.density] : base.gap,
        surface: theme?.surface ?? base.surface,
        style,
    };
}

/**
 * Atributos de la raíz de la ficha según el estilo: lo que el CSS de
 * `globals.css` (`[data-lay-style]`) necesita para dibujarlo.
 */
export function layoutRootProps(theme: ResolvedTheme): { 'data-lay-style': RecordStyle; style: CSSProperties } {
    return {
        'data-lay-style': theme.style,
        style: { gap: theme.gap, ['--lay-accent' as string]: theme.accent, ['--lay-gap' as string]: `${theme.gap}px` },
    };
}

const injected = new Set<string>();

/** «Destacada» titula con Poppins (servida por la app: la CSP no deja traer fuentes de afuera). */
export function useLayoutFonts(style: RecordStyle): void {
    useEffect(() => {
        if (style !== 'spotlight' || typeof document === 'undefined' || injected.has('poppins')) return;
        injected.add('poppins');
        const el = document.createElement('style');
        el.dataset.imcrmLayoutFonts = 'poppins';
        el.textContent = selfHostedFontFaces(['poppins'], window.location.origin);
        document.head.appendChild(el);
    }, [style]);
}

/** Clases de la superficie de un bloque según el tema. */
export function surfaceClass(surface: ResolvedTheme['surface']): string {
    switch (surface) {
        case 'flat':
            return 'imcrm-bg-transparent';
        case 'outlined':
            return 'imcrm-border imcrm-border-border imcrm-bg-card';
        default:
            return 'imcrm-border imcrm-border-border/80 imcrm-bg-card imcrm-shadow-imcrm-sm';
    }
}

/** Mezcla de un color con transparencia (para velos del acento). */
export function tint(color: string, pct: number): string {
    return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}
