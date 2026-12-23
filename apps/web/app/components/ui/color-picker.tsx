import { useState } from 'react';
import { Check } from 'lucide-react';

import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * Paleta curada de colores **preset** para opciones de select /
 * multi_select. 18 colores estilo ClickUp / Linear: saturados pero no
 * primarios, cubren el rango cromático sin chocar con la marca.
 *
 * Cada preset es un nombre estable que se persiste con la opción
 * (`config.options[i].color`) y se resuelve a HSL via las CSS vars
 * `--imcrm-opt-{name}` (base, para bg/border) y
 * `--imcrm-opt-{name}-text` (lightness forzada para legibilidad).
 *
 * Además de los presets, el campo `color` acepta cualquier **hex**
 * (ej. `#5a3fcc`) para casos donde el user quiera matchear una marca
 * o crear una paleta más específica. Los hex no usan CSS vars — se
 * computan bg/border/text en JS al momento de render.
 */
export type PresetColor =
    | 'gray'
    | 'slate'
    | 'rose'
    | 'red'
    | 'orange'
    | 'amber'
    | 'yellow'
    | 'lime'
    | 'green'
    | 'emerald'
    | 'teal'
    | 'cyan'
    | 'sky'
    | 'blue'
    | 'indigo'
    | 'violet'
    | 'fuchsia'
    | 'pink';

/** Cualquier valor de color válido: nombre de preset o hex (`#rrggbb`). */
export type OptionColor = PresetColor | string;

export const OPTION_COLORS: PresetColor[] = [
    'gray',
    'slate',
    'rose',
    'red',
    'orange',
    'amber',
    'yellow',
    'lime',
    'green',
    'emerald',
    'teal',
    'cyan',
    'sky',
    'blue',
    'indigo',
    'violet',
    'fuchsia',
    'pink',
];

const PRESET_SET = new Set<string>(OPTION_COLORS);

const LABELS: Record<PresetColor, string> = {
    gray:    'Gris',
    slate:   'Pizarra',
    rose:    'Rosa',
    red:     'Rojo',
    orange:  'Naranja',
    amber:   'Ámbar',
    yellow:  'Amarillo',
    lime:    'Lima',
    green:   'Verde',
    emerald: 'Esmeralda',
    teal:    'Teal',
    cyan:    'Cyan',
    sky:     'Cielo',
    blue:    'Azul',
    indigo:  'Índigo',
    violet:  'Violeta',
    fuchsia: 'Fucsia',
    pink:    'Magenta',
};

// ─── Helpers de tipo ──────────────────────────────────────────────────

export function isPresetColor(color: string): color is PresetColor {
    return PRESET_SET.has(color);
}

const HEX_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;
export function isHexColor(color: string): boolean {
    return HEX_RE.test(color);
}

/** Expande `#abc` a `#aabbcc` para uniformidad downstream. */
export function normalizeHex(hex: string): string {
    if (!isHexColor(hex)) return hex;
    if (hex.length === 4) {
        return '#' + hex.slice(1).split('').map((c) => c + c).join('');
    }
    return hex.toLowerCase();
}

// ─── Resolución a CSS values ──────────────────────────────────────────

/**
 * Devuelve un valor CSS color para `background-color` o similar.
 * Para presets: `hsl(var(--imcrm-opt-X))`. Para hex: el hex tal cual.
 */
export function colorVar(color: OptionColor | undefined | null): string | undefined {
    if (!color) return undefined;
    if (isPresetColor(color)) return `hsl(var(--imcrm-opt-${color}))`;
    if (isHexColor(color)) return normalizeHex(color);
    return undefined;
}

/**
 * Pasada ClickUp: el chip de opción es SÓLIDO y saturado (bg = el color). La
 * tinta (blanca u oscura) se elige por CONTRASTE WCAG real: la que más
 * contrasta con ese fondo. v0.1.253 — antes sólo yellow/lime/amber llevaban
 * tinta oscura y los hex se decidían con una luminancia sin linealizar, así
 * que chips como sky, emerald, cyan o blue salían con texto blanco a 2,6-3,6:1
 * (ilegible, medido en la auditoría). El color fuerte sigue siendo el de los
 * DATOS del usuario; sólo cambia el color de la letra encima.
 */
const PRESET_HSL: Record<PresetColor, [number, number, number]> = {
    gray: [220, 9, 46], slate: [215, 16, 47], rose: [346, 77, 60], red: [0, 84, 55],
    orange: [25, 95, 53], amber: [38, 92, 50], yellow: [48, 96, 53], lime: [84, 81, 44],
    green: [142, 71, 45], emerald: [160, 84, 39], teal: [173, 80, 40], cyan: [188, 95, 43],
    sky: [200, 90, 50], blue: [217, 91, 60], indigo: [239, 84, 67], violet: [262, 83, 58],
    fuchsia: [292, 84, 60], pink: [330, 81, 60],
};
const INK = 'hsl(224 71% 8% / 0.95)';
/** Luminancia WCAG aproximada de la tinta oscura sobre el chip. */
const INK_LUMINANCE = 0.012;

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
    const sat = s / 100;
    const lig = l / 100;
    const k = (n: number): number => (n + h / 30) % 12;
    const a = sat * Math.min(lig, 1 - lig);
    const f = (n: number): number => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

/** Luminancia relativa WCAG (canales linealizados). */
export function wcagLuminance(rgb: { r: number; g: number; b: number }): number {
    const lin = (c: number): number => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

/** Tinta del chip: la de mayor contraste WCAG contra el fondo. */
export function chipInkFor(rgb: { r: number; g: number; b: number }): string {
    const l = wcagLuminance(rgb);
    const withWhite = 1.05 / (l + 0.05);
    const withInk = (l + 0.05) / (INK_LUMINANCE + 0.05);
    return withInk > withWhite ? INK : '#ffffff';
}

export function chipSoftStyle(color: OptionColor | undefined | null): React.CSSProperties | undefined {
    if (!color) return undefined;

    if (isPresetColor(color)) {
        const base = `var(--imcrm-opt-${color})`;
        const [h, sat, l] = PRESET_HSL[color];
        return {
            backgroundColor: `hsl(${base})`,
            borderColor:     `hsl(${base})`,
            color:           chipInkFor(hslToRgb(h, sat, l)),
        };
    }

    if (isHexColor(color)) {
        const normalized = normalizeHex(color);
        const rgb = hexToRgb(normalized);
        return {
            backgroundColor: normalized,
            borderColor:     normalized,
            color:           rgb ? chipInkFor(rgb) : '#ffffff',
        };
    }

    return undefined;
}

// ─── Conversión hex → HSL para text color ─────────────────────────────


function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    const m = HEX_RE.exec(hex);
    if (!m) return null;
    let h = m[1];
    if (! h) return null;
    if (h.length === 3) {
        h = h.split('').map((c) => c + c).join('');
    }
    return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
    };
}



// ─── ColorPicker UI ───────────────────────────────────────────────────

interface ColorPickerProps {
    value: OptionColor | null | undefined;
    onChange: (next: OptionColor | null) => void;
    className?: string;
    /** Si `true`, no muestra la opción "sin color" (limpiar). */
    requireColor?: boolean;
    /** De qué es el color, para el lector de pantalla (hay uno por opción). */
    label?: string;
}

export function ColorPicker({
    value,
    onChange,
    className,
    requireColor,
    label,
}: ColorPickerProps): JSX.Element {
    const [hexDraft, setHexDraft] = useState(
        value && isHexColor(value) ? value : '',
    );
    const [hexError, setHexError] = useState(false);

    const handleHexInput = (raw: string): void => {
        let next = raw.trim();
        if (next && !next.startsWith('#')) next = '#' + next;
        setHexDraft(next);
        if (next === '') {
            setHexError(false);
            return;
        }
        if (isHexColor(next)) {
            setHexError(false);
            onChange(normalizeHex(next));
        } else {
            setHexError(true);
        }
    };

    const swatchLabel = value
        ? isPresetColor(value)
            ? LABELS[value]
            : value
        : __('Sin color');

    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={label ?? __('Elegir color')}
                    title={swatchLabel}
                    className={cn(
                        'imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-border imcrm-border-input imcrm-bg-card imcrm-shadow-imcrm-sm imcrm-transition-colors hover:imcrm-border-primary',
                        className,
                    )}
                >
                    {value ? (
                        <span
                            className="imcrm-h-4 imcrm-w-4 imcrm-rounded-full"
                            style={{ backgroundColor: colorVar(value) }}
                            aria-hidden
                        />
                    ) : (
                        <span
                            className="imcrm-h-4 imcrm-w-4 imcrm-rounded-full imcrm-border imcrm-border-dashed imcrm-border-muted-foreground/50"
                            aria-hidden
                        />
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" sideOffset={6} className="imcrm-w-auto imcrm-p-3">
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                    <span className="imcrm-text-[10px] imcrm-font-medium imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">
                        {__('Presets')}
                    </span>
                    <div className="imcrm-grid imcrm-grid-cols-6 imcrm-gap-1.5">
                        {OPTION_COLORS.map((color) => {
                            const selected = value === color;
                            return (
                                <button
                                    key={color}
                                    type="button"
                                    onClick={() => onChange(color)}
                                    aria-label={LABELS[color]}
                                    title={LABELS[color]}
                                    className={cn(
                                        'imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-transition-transform hover:imcrm-scale-110',
                                        selected && 'imcrm-ring-2 imcrm-ring-offset-2 imcrm-ring-offset-card',
                                    )}
                                    style={{
                                        backgroundColor: colorVar(color),
                                        boxShadow: selected ? `0 0 0 2px hsl(var(--imcrm-opt-${color}))` : undefined,
                                    }}
                                >
                                    {selected && (
                                        <Check className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-white" />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="imcrm-mt-3 imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
                    <span className="imcrm-text-[10px] imcrm-font-medium imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">
                        {__('Color personalizado')}
                    </span>
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                        <input
                            type="color"
                            value={value && isHexColor(value) ? normalizeHex(value) : '#5a3fcc'}
                            onChange={(e) => {
                                const next = normalizeHex(e.target.value);
                                setHexDraft(next);
                                setHexError(false);
                                onChange(next);
                            }}
                            className="imcrm-h-8 imcrm-w-10 imcrm-shrink-0 imcrm-cursor-pointer imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-transparent"
                            aria-label={__('Color picker nativo')}
                        />
                        <Input
                            value={hexDraft}
                            onChange={(e) => handleHexInput(e.target.value)}
                            placeholder="#5a3fcc"
                            className={cn(
                                'imcrm-h-8 imcrm-flex-1 imcrm-font-mono imcrm-text-xs',
                                hexError && 'imcrm-border-destructive',
                            )}
                        />
                    </div>
                    {hexError && (
                        <p className="imcrm-text-[11px] imcrm-text-destructive">
                            {__('Hex inválido. Usa formato #rrggbb o #rgb.')}
                        </p>
                    )}
                </div>

                {!requireColor && (
                    <button
                        type="button"
                        onClick={() => {
                            setHexDraft('');
                            setHexError(false);
                            onChange(null);
                        }}
                        className="imcrm-mt-3 imcrm-flex imcrm-w-full imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-2 imcrm-py-1 imcrm-text-[12px] imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                    >
                        {__('Sin color')}
                    </button>
                )}
            </PopoverContent>
        </Popover>
    );
}
