import { RECORD_STYLES, type RecordStyle } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * v0.1.517 (ADR-S122) — Elegir el estilo de la ficha diseñada: cuatro
 * tarjetas con un boceto de cada uno. Lo usan «Apariencia» de la lista y el
 * panel «Tema de la ficha» del editor.
 */
export const RECORD_STYLE_LABEL: Record<RecordStyle, string> = {
    clean: __('Limpia'),
    executive: __('Ejecutiva'),
    spotlight: __('Destacada'),
    classic: __('Clásico'),
};

const HINT: Record<RecordStyle, string> = {
    clean: __('Sin cajas: líneas finas y el dato manda.'),
    executive: __('Tarjetas con borde y etapas en flechas.'),
    spotlight: __('Portada oscura con la cifra clave.'),
    classic: __('El de siempre, con sus variantes.'),
};

export function RecordStylePicker({
    value,
    onChange,
    compact = false,
    disabled = false,
}: {
    value: RecordStyle;
    onChange: (style: RecordStyle) => void;
    /** En el panel angosto del editor: sin la frase de cada estilo. */
    compact?: boolean;
    disabled?: boolean;
}): JSX.Element {
    return (
        <div className={cn('imcrm-grid imcrm-gap-2', compact ? 'imcrm-grid-cols-2' : 'imcrm-grid-cols-2 sm:imcrm-grid-cols-4')} role="radiogroup" aria-label={__('Estilo de la ficha')}>
            {RECORD_STYLES.map((s) => {
                const active = s === value;
                return (
                    <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => onChange(s)}
                        data-testid={`record-style-${s}`}
                        className={cn(
                            'imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-lg imcrm-border imcrm-p-1.5 imcrm-text-left imcrm-transition-colors disabled:imcrm-opacity-60',
                            active ? 'imcrm-border-primary imcrm-bg-primary/5 imcrm-ring-1 imcrm-ring-primary' : 'imcrm-border-border hover:imcrm-bg-accent',
                        )}
                    >
                        <StyleSketch style={s} />
                        <span className="imcrm-px-0.5">
                            <span className={cn('imcrm-block imcrm-text-xs', active ? 'imcrm-font-semibold imcrm-text-foreground' : 'imcrm-font-medium imcrm-text-foreground')}>
                                {RECORD_STYLE_LABEL[s]}
                            </span>
                            {!compact && <span className="imcrm-block imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">{HINT[s]}</span>}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

/** Un boceto chico de cada estilo (sin datos: la forma, no el contenido). */
function StyleSketch({ style }: { style: RecordStyle }): JSX.Element {
    const accent = 'hsl(var(--imcrm-primary))';
    const line = 'hsl(var(--imcrm-border))';
    const ink = 'hsl(var(--imcrm-foreground) / 0.75)';
    const soft = 'hsl(var(--imcrm-muted-foreground) / 0.35)';
    const bar = (w: string, h = 3, bg = soft): JSX.Element => <span className="imcrm-block imcrm-rounded-full" style={{ width: w, height: h, background: bg }} />;
    const frame = 'imcrm-relative imcrm-flex imcrm-h-[58px] imcrm-w-full imcrm-flex-col imcrm-gap-1 imcrm-overflow-hidden imcrm-rounded-md imcrm-p-1.5';
    if (style === 'clean') {
        return (
            <span className={cn(frame, 'imcrm-bg-card')} style={{ boxShadow: `inset 0 0 0 1px ${line}` }} aria-hidden>
                {bar('55%', 4, ink)}
                <span className="imcrm-flex imcrm-gap-0.5">
                    {[1, 1, 0, 0].map((d, i) => (
                        <span key={i} className="imcrm-h-[2px] imcrm-flex-1 imcrm-rounded-full" style={{ background: d ? accent : line }} />
                    ))}
                </span>
                <span className="imcrm-mt-0.5 imcrm-flex imcrm-flex-1 imcrm-gap-1.5">
                    <span className="imcrm-flex imcrm-flex-[2] imcrm-flex-col imcrm-gap-1">
                        {bar('80%')}
                        {bar('65%')}
                        {bar('72%')}
                    </span>
                    <span className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1 imcrm-pl-1.5" style={{ borderLeft: `1px solid ${line}` }}>
                        {bar('90%')}
                        {bar('70%')}
                    </span>
                </span>
            </span>
        );
    }
    if (style === 'executive') {
        return (
            <span className={cn(frame, 'imcrm-bg-muted')} aria-hidden>
                <span className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-rounded imcrm-bg-card imcrm-p-1" style={{ boxShadow: `inset 0 0 0 1px ${line}` }}>
                    <span className="imcrm-flex imcrm-items-center imcrm-gap-1">
                        <span className="imcrm-h-2.5 imcrm-w-2.5 imcrm-rounded-[3px]" style={{ background: accent }} />
                        {bar('45%', 3, ink)}
                    </span>
                    <span className="imcrm-flex imcrm-gap-px">
                        {[2, 2, 1, 0].map((d, i) => (
                            <span
                                key={i}
                                className="imcrm-h-[5px] imcrm-flex-1"
                                style={{
                                    background: d === 2 ? `color-mix(in srgb, ${accent} 30%, transparent)` : d === 1 ? accent : line,
                                    clipPath: 'polygon(0 0, calc(100% - 3px) 0, 100% 50%, calc(100% - 3px) 100%, 0 100%, 3px 50%)',
                                }}
                            />
                        ))}
                    </span>
                </span>
                <span className="imcrm-flex imcrm-flex-1 imcrm-gap-1">
                    {[0, 1, 2].map((i) => (
                        <span key={i} className="imcrm-flex-1 imcrm-rounded imcrm-bg-card" style={{ boxShadow: `inset 0 0 0 1px ${line}` }} />
                    ))}
                </span>
            </span>
        );
    }
    if (style === 'spotlight') {
        return (
            <span className={cn(frame, 'imcrm-bg-card')} style={{ boxShadow: `inset 0 0 0 1px ${line}` }} aria-hidden>
                <span className="imcrm-flex imcrm-items-end imcrm-justify-between imcrm-rounded-[5px] imcrm-p-1.5" style={{ background: `color-mix(in srgb, ${accent} 42%, #031318)` }}>
                    <span className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                        {bar('34px', 4, '#fff')}
                        {bar('22px', 2, 'rgba(255,255,255,.45)')}
                    </span>
                    {bar('14px', 5, '#fff')}
                </span>
                <span className="imcrm-flex imcrm-flex-1 imcrm-gap-1">
                    {[0, 1].map((i) => (
                        <span key={i} className="imcrm-flex-1 imcrm-rounded-[5px]" style={{ background: `color-mix(in srgb, ${accent} 7%, hsl(var(--imcrm-muted)))` }} />
                    ))}
                </span>
            </span>
        );
    }
    return (
        <span className={cn(frame, 'imcrm-bg-muted/40')} aria-hidden>
            <span className="imcrm-flex imcrm-flex-col imcrm-overflow-hidden imcrm-rounded imcrm-bg-card imcrm-shadow-imcrm-sm" style={{ boxShadow: `inset 0 0 0 1px ${line}` }}>
                <span className="imcrm-h-2" style={{ background: `color-mix(in srgb, ${accent} 35%, transparent)` }} />
                <span className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-p-1">
                    <span className="imcrm-h-2.5 imcrm-w-2.5 imcrm-rounded-[3px]" style={{ background: accent }} />
                    {bar('40%', 3, ink)}
                </span>
            </span>
            <span className="imcrm-flex imcrm-flex-1 imcrm-gap-1">
                {[0, 1].map((i) => (
                    <span key={i} className="imcrm-flex-1 imcrm-rounded imcrm-bg-card imcrm-shadow-imcrm-sm" style={{ boxShadow: `inset 0 0 0 1px ${line}` }} />
                ))}
            </span>
        </span>
    );
}
