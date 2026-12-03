import { useState } from 'react';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';

import { DATE_RANGE_PRESETS } from '@/admin/records/dateRangePresets';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { __ } from '@/lib/i18n';
import { formatDateStr } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

const CUSTOM_RE = /^custom:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

/** Los atajos que ofrece el selector (los «abiertos», como «de hoy en adelante», no comparan bien). */
const PRESETS = DATE_RANGE_PRESETS.filter((p) => p.id !== 'custom');

const COMPARES: Array<{ id: string; label: string; short: string }> = [
    { id: '', label: __('Lo de cada widget'), short: '' },
    { id: 'previous', label: __('El período anterior'), short: __('vs período anterior') },
    { id: 'last_year', label: __('El año pasado'), short: __('vs año pasado') },
    { id: 'none', label: __('No comparar'), short: '' },
];

/** v0.1.479 — Texto del botón: «Este mes · vs período anterior». */
export function periodPickerLabel(period: string, compare: string): string {
    const custom = CUSTOM_RE.exec(period);
    const main = period === ''
        ? __('Período de cada widget')
        : custom
            ? `${formatDateStr(custom[1]!)} → ${formatDateStr(custom[2]!)}`
            : PRESETS.find((p) => p.id === period)?.label ?? period;
    const short = COMPARES.find((c) => c.id === compare)?.short ?? '';
    return short !== '' && period !== '' ? `${main} · ${short}` : main;
}

/**
 * v0.1.479 (ADR-S116, fase 2) — UN solo control para el período del tablero
 * y contra qué se compara («Noviembre 2026 · vs octubre» de la maqueta). Antes
 * eran dos desplegables con textos técnicos («Cada widget con su período»,
 * «Comparar: lo de cada widget») que ocupaban media barra.
 *
 * El valor del período es el mismo string de siempre: '' (cada widget el
 * suyo), el id de un atajo o `custom:AAAA-MM-DD:AAAA-MM-DD`.
 */
export function DashboardPeriodPicker({
    period,
    compare,
    onPeriodChange,
    onCompareChange,
}: {
    period: string;
    compare: string;
    onPeriodChange: (value: string) => void;
    onCompareChange: (value: string) => void;
}): JSX.Element {
    const [open, setOpen] = useState(false);
    const custom = CUSTOM_RE.exec(period);
    const [customMode, setCustomMode] = useState(custom !== null);
    const [from, setFrom] = useState(custom?.[1] ?? '');
    const [to, setTo] = useState(custom?.[2] ?? '');

    const pick = (value: string): void => {
        setCustomMode(false);
        onPeriodChange(value);
    };
    const applyCustom = (f: string, t: string): void => {
        setFrom(f);
        setTo(t);
        if (/^\d{4}-\d{2}-\d{2}$/.test(f) && /^\d{4}-\d{2}-\d{2}$/.test(t)) {
            onPeriodChange(f <= t ? `custom:${f}:${t}` : `custom:${t}:${f}`);
        }
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className={cn(
                        'imcrm-inline-flex imcrm-h-9 imcrm-max-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-3 imcrm-text-[13px] imcrm-shadow-imcrm-sm imcrm-transition-colors hover:imcrm-bg-accent/60',
                        open && 'imcrm-ring-2 imcrm-ring-ring/30',
                    )}
                    data-tour="dashboard-period"
                    data-testid="imcrm-dashboard-period"
                    aria-label={__('Período y comparación del tablero')}
                >
                    <CalendarDays className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" />
                    <span className="imcrm-truncate imcrm-font-medium">{periodPickerLabel(period, compare)}</span>
                    <ChevronDown className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" />
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="imcrm-w-[min(32rem,calc(100vw-1.5rem))] imcrm-p-0">
                <div className="imcrm-flex imcrm-max-h-[70vh] imcrm-flex-col imcrm-overflow-y-auto">
                    <section className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-p-3" aria-label={__('Período')}>
                        <h4 className="imcrm-px-1 imcrm-pb-1 imcrm-text-[11px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                            {__('Período')}
                        </h4>
                        <div role="radiogroup" aria-label={__('Período')} className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-0.5 sm:imcrm-grid-cols-3">
                            <Choice wide selected={period === '' && !customMode} onSelect={() => pick('')} testId="imcrm-period-each">
                                {__('Cada widget con el suyo')}
                            </Choice>
                            {PRESETS.map((p) => (
                                <Choice key={p.id} selected={period === p.id && !customMode} onSelect={() => pick(p.id)} testId={`imcrm-period-${p.id}`}>
                                    {p.label}
                                </Choice>
                            ))}
                            <Choice wide selected={customMode || custom !== null} onSelect={() => setCustomMode(true)} testId="imcrm-period-custom">
                                {__('Personalizado…')}
                            </Choice>
                        </div>
                        {(customMode || custom !== null) && (
                            <div className="imcrm-mt-1 imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-px-1">
                                <input
                                    type="date"
                                    value={from}
                                    onChange={(e) => applyCustom(e.target.value, to)}
                                    aria-label={__('Desde')}
                                    className="imcrm-h-8 imcrm-min-w-0 imcrm-flex-1 imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-2 imcrm-text-[13px]"
                                />
                                <span className="imcrm-text-xs imcrm-text-muted-foreground">→</span>
                                <input
                                    type="date"
                                    value={to}
                                    onChange={(e) => applyCustom(from, e.target.value)}
                                    aria-label={__('Hasta')}
                                    className="imcrm-h-8 imcrm-min-w-0 imcrm-flex-1 imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-2 imcrm-text-[13px]"
                                />
                            </div>
                        )}
                    </section>
                    <section className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-border-t imcrm-border-border imcrm-p-3" aria-label={__('Comparar con')} data-tour="dashboard-compare">
                        <h4 className="imcrm-px-1 imcrm-pb-1 imcrm-text-[11px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                            {__('Comparar con')}
                        </h4>
                        <div role="radiogroup" aria-label={__('Comparar con')} className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-0.5 sm:imcrm-grid-cols-2">
                            {COMPARES.map((c) => (
                                <Choice key={c.id || 'each'} selected={compare === c.id} onSelect={() => onCompareChange(c.id)} testId={`imcrm-compare-${c.id || 'each'}`}>
                                    {c.label}
                                </Choice>
                            ))}
                        </div>
                        <p className="imcrm-px-1 imcrm-pt-1 imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">
                            {__('La comparación muestra en cada widget si vas mejor o peor que antes.')}
                        </p>
                    </section>
                </div>
            </PopoverContent>
        </Popover>
    );
}

function Choice({
    selected,
    onSelect,
    wide,
    testId,
    children,
}: {
    selected: boolean;
    onSelect: () => void;
    wide?: boolean;
    testId?: string;
    children: React.ReactNode;
}): JSX.Element {
    return (
        <button
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={onSelect}
            data-testid={testId}
            className={cn(
                'imcrm-flex imcrm-min-h-8 imcrm-items-center imcrm-gap-2 imcrm-rounded-md imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-[13px] imcrm-transition-colors',
                wide && 'imcrm-col-span-2 sm:imcrm-col-span-3',
                selected ? 'imcrm-bg-primary/10 imcrm-font-medium imcrm-text-foreground' : 'hover:imcrm-bg-accent',
            )}
        >
            <span className="imcrm-flex imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-items-center imcrm-justify-center">
                {selected && <Check className="imcrm-h-4 imcrm-w-4 imcrm-text-primary" strokeWidth={2.5} />}
            </span>
            <span className="imcrm-min-w-0 imcrm-truncate">{children}</span>
        </button>
    );
}
