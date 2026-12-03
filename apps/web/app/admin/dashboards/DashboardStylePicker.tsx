import { useEffect, useRef, useState } from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import { DESIGN_FONT_DEFS, DESIGN_FONTS, type DashboardStyle, type DashboardStyleOptions, type DesignFont } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import type { PageFont, PortalPageSettings } from '@/lib/blockStyle';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** Colores de los gráficos que se leen bien en claro y en oscuro (además del propio). */
const ACCENTS: Array<{ hex: string; name: string }> = [
    { hex: '#0e88a8', name: __('Turquesa') },
    { hex: '#2563eb', name: __('Azul') },
    { hex: '#4f46e5', name: __('Índigo') },
    { hex: '#7c3aed', name: __('Violeta') },
    { hex: '#db2777', name: __('Rosa') },
    { hex: '#dc2626', name: __('Rojo') },
    { hex: '#ea580c', name: __('Naranja') },
    { hex: '#16a34a', name: __('Verde') },
    { hex: '#475569', name: __('Pizarra') },
];

const BACKGROUNDS: Array<{ hex: string; name: string }> = [
    { hex: '#ffffff', name: __('Blanco') },
    { hex: '#f4f5f7', name: __('Gris claro') },
    { hex: '#faf6ee', name: __('Crema') },
    { hex: '#eef4fb', name: __('Azul claro') },
    { hex: '#0f172a', name: __('Azul noche') },
    { hex: '#08090c', name: __('Negro') },
];

const PAGE_FONTS: Array<{ id: PageFont; name: string }> = [
    { id: 'sans', name: __('Sin serifa') },
    { id: 'serif', name: __('Con serifa') },
    { id: 'rounded', name: __('Redondeada') },
    { id: 'mono', name: __('Monoespaciada') },
];

const OPTIONS: Array<{ id: DashboardStyle; name: string; hint: string }> = [
    { id: 'estandar', name: __('Estándar'), hint: __('El de siempre') },
    { id: 'estudio', name: __('Estudio'), hint: __('Claro, cifras grandes y comparación') },
    { id: 'nocturno', name: __('Nocturno'), hint: __('Oscuro, con brillo') },
    { id: 'informe', name: __('Informe'), hint: __('Una hoja para mandar a un cliente') },
];

/**
 * v0.1.484 (ADR-S117) — «Estilo» del tablero completo: cuatro opciones con su
 * miniatura. Cambia cómo se ven las tarjetas y los gráficos, nunca los datos.
 */
export function DashboardStylePicker({
    value,
    onChange,
    options,
    onOptions,
    page,
    onPage,
    saving,
}: {
    value: DashboardStyle;
    onChange: (style: DashboardStyle) => void;
    /** v0.1.488 — ajustes finos: color de los gráficos y letra de los títulos. */
    options: DashboardStyleOptions;
    onOptions: (patch: { accent?: string | null; titleFont?: DesignFont | null }) => void;
    /** El fondo y la letra del texto son los de «Página»: el mismo valor. */
    page: PortalPageSettings;
    onPage: (next: PortalPageSettings) => void;
    saving?: boolean;
}): JSX.Element {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    size="sm"
                    className="imcrm-h-9 imcrm-gap-1.5"
                    data-tour="dashboard-style"
                    data-testid="imcrm-dashboard-style"
                    disabled={saving}
                >
                    <Palette className="imcrm-h-4 imcrm-w-4" />
                    {__('Estilo')}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="imcrm-max-h-[min(85vh,44rem)] imcrm-w-[min(30rem,calc(100vw-1.5rem))] imcrm-overflow-y-auto imcrm-p-3">
                <p className="imcrm-px-1 imcrm-pb-0.5 imcrm-text-[13px] imcrm-font-semibold">{__('Estilo del tablero')}</p>
                <p className="imcrm-px-1 imcrm-pb-3 imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Cambia cómo se ven todas las tarjetas y gráficos a la vez. Los datos no cambian.')}
                </p>
                <div role="radiogroup" aria-label={__('Estilo del tablero')} className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
                    {OPTIONS.map((o) => {
                        const selected = o.id === value;
                        return (
                            <button
                                key={o.id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                // v0.1.488 — queda abierto: abajo están los ajustes.
                                onClick={() => onChange(o.id)}
                                data-testid={`imcrm-style-${o.id}`}
                                className={cn(
                                    'imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-xl imcrm-border imcrm-p-1.5 imcrm-text-left imcrm-transition-colors',
                                    selected ? 'imcrm-border-primary imcrm-ring-2 imcrm-ring-primary/25' : 'imcrm-border-border hover:imcrm-bg-accent/60',
                                )}
                            >
                                <StyleThumb style={o.id} />
                                <span className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-2 imcrm-px-1 imcrm-pb-1">
                                    <span className="imcrm-min-w-0">
                                        <span className="imcrm-block imcrm-text-[13px] imcrm-font-semibold">{o.name}</span>
                                        <span className="imcrm-block imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">{o.hint}</span>
                                    </span>
                                    {selected && <Check className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary" strokeWidth={2.5} />}
                                </span>
                            </button>
                        );
                    })}
                </div>
                <StyleAdjustments options={options} onOptions={onOptions} page={page} onPage={onPage} />
            </PopoverContent>
        </Popover>
    );
}

/**
 * v0.1.488 (ADR-S117) — «Ajustes» del estilo: el color de los gráficos, el
 * fondo, la letra de los títulos y la del texto. Muestras y menús nativos
 * (un popover dentro de otro se cierra solo).
 */
function StyleAdjustments({
    options,
    onOptions,
    page,
    onPage,
}: {
    options: DashboardStyleOptions;
    onOptions: (patch: { accent?: string | null; titleFont?: DesignFont | null }) => void;
    page: PortalPageSettings;
    onPage: (next: PortalPageSettings) => void;
}): JSX.Element {
    const setPage = (patch: Partial<PortalPageSettings>): void => {
        const next: PortalPageSettings = { ...page, ...patch };
        for (const k of Object.keys(next) as Array<keyof PortalPageSettings>) if (next[k] === undefined) delete next[k];
        onPage(next);
    };
    const touched = options.accent !== null || options.titleFont !== null || page.bg !== undefined || page.font !== undefined;
    return (
        <div className="imcrm-mt-3 imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-border-t imcrm-border-border imcrm-px-1 imcrm-pt-3" data-testid="imcrm-style-adjust">
            <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <p className="imcrm-text-[13px] imcrm-font-semibold">{__('Ajustes')}</p>
                {touched && (
                    <button
                        type="button"
                        className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-text-[12px] imcrm-text-muted-foreground hover:imcrm-text-foreground"
                        onClick={() => {
                            onOptions({ accent: null, titleFont: null });
                            setPage({ bg: undefined, font: undefined });
                        }}
                        data-testid="imcrm-style-reset"
                    >
                        <RotateCcw className="imcrm-h-3 imcrm-w-3" />
                        {__('Volver a lo del estilo')}
                    </button>
                )}
            </div>
            <SwatchRow
                label={__('Color de los gráficos')}
                value={options.accent}
                swatches={ACCENTS}
                onChange={(hex) => onOptions({ accent: hex })}
                testid="imcrm-style-accent"
            />
            <SwatchRow
                label={__('Fondo')}
                value={page.bg ?? null}
                swatches={BACKGROUNDS}
                onChange={(hex) => setPage({ bg: hex ?? undefined })}
                testid="imcrm-style-bg"
            />
            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-3 sm:imcrm-grid-cols-2">
                <label className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <span className="imcrm-text-[12px] imcrm-text-muted-foreground">{__('Letra de los títulos')}</span>
                    <Select
                        value={options.titleFont ?? ''}
                        onChange={(e) => onOptions({ titleFont: e.target.value === '' ? null : (e.target.value as DesignFont) })}
                        data-testid="imcrm-style-title-font"
                    >
                        <option value="">{__('La del estilo')}</option>
                        {DESIGN_FONTS.map((f) => (
                            <option key={f} value={f}>
                                {DESIGN_FONT_DEFS[f].label}
                            </option>
                        ))}
                    </Select>
                </label>
                <label className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <span className="imcrm-text-[12px] imcrm-text-muted-foreground">{__('Letra del texto')}</span>
                    <Select
                        value={page.font ?? ''}
                        onChange={(e) => setPage({ font: e.target.value === '' ? undefined : (e.target.value as PageFont) })}
                        data-testid="imcrm-style-text-font"
                    >
                        <option value="">{__('La del estilo')}</option>
                        {PAGE_FONTS.map((f) => (
                            <option key={f.id} value={f.id}>
                                {f.name}
                            </option>
                        ))}
                    </Select>
                </label>
            </div>
            <p className="imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">
                {__('El fondo y la letra del texto son los mismos de «Página». El PDF usa el color y las letras (el fondo no: se imprime en blanco).')}
            </p>
        </div>
    );
}

/** Una fila de muestras de color: «La del estilo», las sugeridas y una propia. */
function SwatchRow({
    label,
    value,
    swatches,
    onChange,
    testid,
}: {
    label: string;
    value: string | null;
    swatches: Array<{ hex: string; name: string }>;
    onChange: (hex: string | null) => void;
    testid: string;
}): JSX.Element {
    const custom = value !== null && !swatches.some((s) => s.hex === value.toLowerCase());
    // El selector propio guarda al soltar (no en cada movimiento del color).
    const [draft, setDraft] = useState(value ?? '#0e88a8');
    const timer = useRef<number | null>(null);
    useEffect(() => {
        if (value) setDraft(value);
    }, [value]);
    useEffect(() => () => {
        if (timer.current !== null) window.clearTimeout(timer.current);
    }, []);
    const chip = 'imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-rounded-full imcrm-border imcrm-border-black/10 imcrm-transition-shadow';
    const ring = 'imcrm-ring-2 imcrm-ring-primary imcrm-ring-offset-2 imcrm-ring-offset-popover';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <span className="imcrm-text-[12px] imcrm-text-muted-foreground">{label}</span>
            <div role="radiogroup" aria-label={label} className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2" data-testid={testid}>
                <button
                    type="button"
                    role="radio"
                    aria-checked={value === null}
                    onClick={() => onChange(null)}
                    className={cn(
                        'imcrm-h-7 imcrm-rounded-full imcrm-border imcrm-border-border imcrm-px-2.5 imcrm-text-[11.5px]',
                        value === null ? 'imcrm-bg-primary/10 imcrm-font-semibold imcrm-text-foreground' : 'imcrm-text-muted-foreground hover:imcrm-bg-accent',
                    )}
                >
                    {__('La del estilo')}
                </button>
                {swatches.map((sw) => {
                    const on = value !== null && value.toLowerCase() === sw.hex;
                    return (
                        <button
                            key={sw.hex}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            aria-label={sw.name}
                            title={sw.name}
                            onClick={() => onChange(sw.hex)}
                            className={cn(chip, on && ring)}
                            style={{ background: sw.hex }}
                        />
                    );
                })}
                <label className={cn(chip, 'imcrm-relative imcrm-cursor-pointer imcrm-overflow-hidden', custom && ring)} title={__('Otro color')} style={{ background: custom ? value ?? undefined : 'conic-gradient(#f43f5e, #f59e0b, #22c55e, #06b6d4, #6366f1, #d946ef, #f43f5e)' }}>
                    <span className="imcrm-sr-only">{__('Otro color')}</span>
                    <input
                        type="color"
                        value={draft}
                        className="imcrm-absolute imcrm-inset-0 imcrm-h-full imcrm-w-full imcrm-cursor-pointer imcrm-opacity-0"
                        onChange={(e) => {
                            const hex = e.target.value.toLowerCase();
                            setDraft(hex);
                            if (timer.current !== null) window.clearTimeout(timer.current);
                            timer.current = window.setTimeout(() => onChange(hex), 500);
                        }}
                    />
                </label>
            </div>
        </div>
    );
}

/** Miniatura de cada estilo, dibujada (no una captura): fondo, tarjetas y un gráfico. */
export function StyleThumb({ style }: { style: DashboardStyle }): JSX.Element {
    const T = {
        estandar: { bg: '#ffffff', card: '#ffffff', border: '#e4e7ec', line: '#0e88a8', ink: '#101828', radius: 6, dark: false },
        estudio: { bg: '#f1f3f6', card: '#ffffff', border: '#e6e8ec', line: '#0e88a8', ink: '#101828', radius: 7, dark: false },
        nocturno: { bg: '#08090c', card: '#14161d', border: '#23262f', line: '#5fd4ea', ink: '#f4f6fb', radius: 6, dark: true },
        informe: { bg: '#ffffff', card: '#ffffff', border: '#ffffff', line: '#0e7c99', ink: '#14171c', radius: 0, dark: false },
    }[style];
    const curve = 'M4 30 C16 26 22 18 34 20 S52 10 64 12 S82 4 96 6';
    return (
        <svg viewBox="0 0 120 70" className="imcrm-block imcrm-w-full imcrm-rounded-lg" aria-hidden style={{ background: T.bg, border: style === 'informe' ? '1px solid #e4e7ec' : undefined }}>
            {style === 'nocturno' && (
                <defs>
                    <radialGradient id="thumbGlow" cx="0.2" cy="0" r="0.8">
                        <stop offset="0" stopColor="#22a6c4" stopOpacity=".35" />
                        <stop offset="1" stopColor="#22a6c4" stopOpacity="0" />
                    </radialGradient>
                </defs>
            )}
            {style === 'nocturno' && <rect x="0" y="0" width="120" height="70" fill="url(#thumbGlow)" />}
            {style === 'informe' ? (
                <>
                    <rect x="8" y="7" width="104" height="1.5" fill={T.ink} />
                    <text x="8" y="21" fontFamily="Georgia, serif" fontSize="10" fontWeight="700" fill={T.ink}>Informe</text>
                    <rect x="8" y="27" width="40" height="5" fill="#0e7c99" />
                    <rect x="8" y="35" width="28" height="5" fill="#c7ccd4" />
                    <rect x="8" y="43" width="20" height="5" fill="#c7ccd4" />
                    <path d="M62 56 L74 44 L86 48 L98 34 L110 30" fill="none" stroke="#c7ccd4" strokeWidth="1.5" />
                    <path d="M62 52 L74 38 L86 40 L98 24 L110 18" fill="none" stroke={T.line} strokeWidth="2.2" />
                </>
            ) : (
                <>
                    {[0, 1, 2].map((i) => (
                        <g key={i}>
                            <rect x={8 + i * 36} y="7" width="32" height="15" rx={T.radius / 2} fill={T.card} stroke={T.border} />
                            <rect x={12 + i * 36} y="11.5" width={i === 0 ? 16 : 12} height="3.5" rx="1" fill={T.ink} opacity={0.8} />
                            <rect x={12 + i * 36} y="17" width="8" height="2" rx="1" fill={style === 'estandar' ? '#98a2b3' : '#1f9d55'} />
                        </g>
                    ))}
                    <rect x="8" y="27" width="104" height="36" rx={T.radius} fill={T.card} stroke={T.border} />
                    <g transform="translate(10 24)">
                        {style === 'estandar' ? (
                            <>
                                {[16, 22, 18, 28, 24, 32].map((h, i) => (
                                    <rect key={i} x={8 + i * 15} y={36 - h} width="9" height={h} rx="1.5" fill={T.line} opacity={0.85} />
                                ))}
                            </>
                        ) : (
                            <>
                                {style === 'estudio' && <path d="M4 30 C16 28 22 24 34 25 S52 20 64 21 S82 15 96 16" fill="none" stroke="#a9b1bf" strokeWidth="1.2" strokeDasharray="3 3" />}
                                <path d={`${curve} L96 36 L4 36 Z`} fill={T.line} opacity={style === 'nocturno' ? 0.25 : 0.14} />
                                {style === 'nocturno' && <path d={curve} fill="none" stroke={T.line} strokeWidth="5" opacity=".3" />}
                                <path d={curve} fill="none" stroke={T.line} strokeWidth="2" strokeLinecap="round" />
                            </>
                        )}
                    </g>
                </>
            )}
        </svg>
    );
}
