import { useState } from 'react';
import { Check, Palette } from 'lucide-react';
import type { DashboardStyle } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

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
    saving,
}: {
    value: DashboardStyle;
    onChange: (style: DashboardStyle) => void;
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
            <PopoverContent align="end" className="imcrm-w-[min(30rem,calc(100vw-1.5rem))] imcrm-p-3">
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
                                onClick={() => {
                                    onChange(o.id);
                                    setOpen(false);
                                }}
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
            </PopoverContent>
        </Popover>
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
