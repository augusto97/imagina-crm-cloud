import { cn } from '@/lib/utils';
import type { WidgetSpec } from '@/types/dashboard';

import { CHART_ACCENT, paletteColor, rampColor } from './widgets/useChartColors';

/**
 * Filas que entran en la miniatura (las de más abajo se cortan, como un
 * recorte del tablero). v0.1.491 — 9 (antes 11) en una miniatura 2:1: cada
 * widget se ve más grande en menos alto.
 */
const VISIBLE_ROWS = 9;

/**
 * v0.1.481 (ADR-S116, fase 4) — La MINIATURA de un tablero en la pantalla de
 * tableros: cada widget en su lugar real de la grilla (12 columnas, filas de
 * 64 px) con un dibujito de su tipo, en los colores de los gráficos. No pide
 * datos al servidor: se arma con la definición que ya trae la lista.
 */
export function DashboardThumbnail({ widgets, className }: { widgets: WidgetSpec[]; className?: string }): JSX.Element {
    const bottom = widgets.reduce((m, w) => Math.max(m, w.layout.y + w.layout.h), 0);
    const rows = Math.max(1, Math.min(VISIBLE_ROWS, bottom));
    return (
        <div
            className={cn('imcrm-relative imcrm-overflow-hidden imcrm-rounded-lg imcrm-bg-muted/50', className)}
            style={{ aspectRatio: '2 / 1' }}
            aria-hidden
            data-testid="imcrm-dashboard-thumbnail"
        >
            {widgets.length === 0 ? (
                <div className="imcrm-absolute imcrm-inset-3 imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border" />
            ) : (
                <div className="imcrm-absolute imcrm-inset-1.5">
                    {widgets
                        .filter((w) => w.layout.y < rows)
                        .map((w) => (
                            <div
                                key={w.id}
                                className="imcrm-absolute imcrm-p-[2px]"
                                style={{
                                    left: `${(w.layout.x / 12) * 100}%`,
                                    top: `${(w.layout.y / rows) * 100}%`,
                                    width: `${(w.layout.w / 12) * 100}%`,
                                    height: `${(Math.min(w.layout.h, rows - w.layout.y) / rows) * 100}%`,
                                }}
                            >
                                <Glyph widget={w} />
                            </div>
                        ))}
                </div>
            )}
        </div>
    );
}

function Glyph({ widget }: { widget: WidgetSpec }): JSX.Element {
    const t = widget.type;
    if (t === 'heading') {
        return (
            <div className="imcrm-flex imcrm-h-full imcrm-items-end imcrm-pb-[2px]">
                <div className="imcrm-h-[3px] imcrm-w-1/4 imcrm-rounded-full imcrm-bg-foreground/40" />
            </div>
        );
    }
    if (t === 'divider' || t === 'spacer') {
        return t === 'divider' ? <div className="imcrm-mt-[50%] imcrm-h-px imcrm-w-full imcrm-bg-border" /> : <div />;
    }
    return (
        <div className="imcrm-flex imcrm-h-full imcrm-w-full imcrm-flex-col imcrm-gap-[3px] imcrm-overflow-hidden imcrm-rounded-[3px] imcrm-border imcrm-border-border/70 imcrm-bg-card imcrm-p-[4px]">
            <div className="imcrm-h-[2px] imcrm-w-2/5 imcrm-shrink-0 imcrm-rounded-full imcrm-bg-foreground/25" />
            <div className="imcrm-relative imcrm-min-h-0 imcrm-flex-1">
                <Body widget={widget} />
            </div>
        </div>
    );
}

function Body({ widget }: { widget: WidgetSpec }): JSX.Element {
    const t = widget.type;
    if (t === 'kpi' || t === 'stat_delta') {
        return (
            <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-justify-center imcrm-gap-[2px]">
                <div className="imcrm-h-[5px] imcrm-w-1/2 imcrm-rounded-sm imcrm-bg-foreground/70" />
                <div className="imcrm-h-[2px] imcrm-w-1/3 imcrm-rounded-full" style={{ backgroundColor: CHART_ACCENT, opacity: 0.6 }} />
            </div>
        );
    }
    if (t === 'gauge') {
        return (
            <div className="imcrm-flex imcrm-h-full imcrm-items-center imcrm-justify-center">
                <div className="imcrm-aspect-[2/1] imcrm-h-3/5 imcrm-rounded-t-full imcrm-border-[3px] imcrm-border-b-0" style={{ borderColor: CHART_ACCENT }} />
            </div>
        );
    }
    if (t === 'chart_pie') {
        if (widget.config.pie_style === 'bar') {
            return (
                <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-justify-start imcrm-gap-[2px] imcrm-pt-[1px]">
                    <div className="imcrm-flex imcrm-h-[5px] imcrm-gap-px">
                        {[5, 3, 2, 1].map((n, i) => (
                            <div key={i} className="imcrm-rounded-[1px]" style={{ flex: n, backgroundColor: paletteColor(i) }} />
                        ))}
                    </div>
                    <Lines n={3} />
                </div>
            );
        }
        return (
            <div className="imcrm-flex imcrm-h-full imcrm-items-center imcrm-justify-center">
                <div
                    className="imcrm-aspect-square imcrm-h-4/5 imcrm-rounded-full"
                    style={{
                        background: `conic-gradient(${paletteColor(0)} 0 45%, ${paletteColor(1)} 0 72%, ${paletteColor(2)} 0 90%, ${paletteColor(3)} 0)`,
                        WebkitMask: 'radial-gradient(circle, transparent 52%, #000 53%)',
                        mask: 'radial-gradient(circle, transparent 52%, #000 53%)',
                    }}
                />
            </div>
        );
    }
    if (t === 'chart_bar' || t === 'funnel') {
        if (widget.config.bar_orientation === 'vertical') {
            return (
                <div className="imcrm-flex imcrm-h-full imcrm-items-end imcrm-justify-around imcrm-gap-[2px]">
                    {[45, 70, 55, 90, 65, 80].map((h, i) => (
                        <div key={i} className="imcrm-w-[10%] imcrm-rounded-t-[1px]" style={{ height: `${h}%`, backgroundColor: CHART_ACCENT }} />
                    ))}
                </div>
            );
        }
        const widths = t === 'funnel' ? [95, 60, 42, 35, 25] : [92, 65, 40, 28];
        return (
            <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-justify-start imcrm-gap-[3px] imcrm-pt-[1px]">
                {widths.map((wd, i) => (
                    <div
                        key={i}
                        className="imcrm-h-[3px] imcrm-rounded-r-[1px]"
                        style={{ width: `${wd}%`, backgroundColor: t === 'funnel' ? rampColor(i, widths.length) : CHART_ACCENT }}
                    />
                ))}
            </div>
        );
    }
    if (t === 'chart_line' || t === 'chart_area' || t === 'forecast') {
        return (
            <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="imcrm-absolute imcrm-inset-0 imcrm-h-full imcrm-w-full">
                {t !== 'chart_line' && <path d="M0 30 L20 24 L40 27 L60 14 L80 18 L100 8 L100 40 L0 40 Z" fill={CHART_ACCENT} fillOpacity={0.12} />}
                <path d="M0 30 L20 24 L40 27 L60 14 L80 18 L100 8" fill="none" stroke={CHART_ACCENT} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </svg>
        );
    }
    if (t === 'image') return <div className="imcrm-h-full imcrm-w-full imcrm-rounded-[2px] imcrm-bg-muted" />;
    // Tabla, tabla dinámica y texto: renglones.
    return <Lines n={t === 'text' ? 2 : 4} />;
}

function Lines({ n }: { n: number }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-[3px]">
            {Array.from({ length: n }, (_, i) => (
                <div key={i} className="imcrm-h-[2px] imcrm-rounded-full imcrm-bg-foreground/15" style={{ width: `${90 - i * 12}%` }} />
            ))}
        </div>
    );
}
