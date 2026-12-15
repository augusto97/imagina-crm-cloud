import { useEffect, useRef, useState } from 'react';
import { CalendarX2, ChevronRight, Clock4, GripVertical } from 'lucide-react';

import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { RecordEntity } from '@/types/record';

export type TrayKind = 'unscheduled' | 'overdue';

export interface CalendarTrays {
    unscheduled: { total: number; records: RecordEntity[] };
    overdue: { total: number; records: RecordEntity[] };
}

interface CalendarSideTraysProps {
    trays: CalendarTrays;
    titleOf: (r: RecordEntity) => string;
    /** La fecha que se muestra bajo el título en «Vencidos». */
    dueOf: (r: RecordEntity) => string | null;
    onOpen: (r: RecordEntity) => void;
    /** Soltar en un día del calendario (`[data-day]`). Sin permiso de editar, no se arrastra. */
    onDrop?: (r: RecordEntity, kind: TrayKind, day: string) => void;
}

/** El día bajo el puntero: las celdas del mes y las columnas de la semana (`data-cal-day`, o `data-day`). */
const DAY_SELECTOR = '[data-cal-day],[data-day]';
const HOVER_CLASS = 'imcrm-cal-drop-hover';
const dayOf = (el: Element | null): string | null => el?.getAttribute('data-cal-day') ?? el?.getAttribute('data-day') ?? null;
const fmtCount = (n: number): string => n.toLocaleString('es');

/**
 * v0.1.503 (B9) — Las bandejas del costado del calendario, como en ClickUp:
 * «Sin fecha» y «Vencidos» con su total. Plegadas son dos pestañas finas; al
 * abrir, la lista. Un registro se arrastra a un día del calendario (le pone
 * esa fecha, o mueve su fecha vencida) o se abre con un clic.
 */
export function CalendarSideTrays({ trays, titleOf, dueOf, onOpen, onDrop }: CalendarSideTraysProps): JSX.Element {
    const [open, setOpen] = useState<TrayKind | null>(null);
    const [drag, setDrag] = useState<{ record: RecordEntity; kind: TrayKind; x: number; y: number } | null>(null);
    const hovered = useRef<Element | null>(null);

    useEffect(() => {
        if (!drag) return;
        const dayAt = (x: number, y: number): Element | null => document.elementFromPoint(x, y)?.closest(DAY_SELECTOR) ?? null;
        const move = (e: PointerEvent): void => {
            setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d));
            const el = dayAt(e.clientX, e.clientY);
            if (el !== hovered.current) {
                hovered.current?.classList.remove(HOVER_CLASS);
                el?.classList.add(HOVER_CLASS);
                hovered.current = el;
            }
        };
        const up = (e: PointerEvent): void => {
            hovered.current?.classList.remove(HOVER_CLASS);
            hovered.current = null;
            const day = dayOf(dayAt(e.clientX, e.clientY));
            const d = drag;
            setDrag(null);
            if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) onDrop?.(d.record, d.kind, day);
        };
        const cancel = (e: KeyboardEvent): void => {
            if (e.key !== 'Escape') return;
            hovered.current?.classList.remove(HOVER_CLASS);
            hovered.current = null;
            setDrag(null);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, { once: true });
        window.addEventListener('keydown', cancel);
        return () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('keydown', cancel);
        };
        // Sólo al empezar o terminar un arrastre (no en cada movimiento).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drag !== null]);

    const tabs: Array<{ kind: TrayKind; label: string; icon: JSX.Element; tone: string }> = [
        { kind: 'unscheduled', label: __('Sin fecha'), icon: <CalendarX2 className="imcrm-h-3.5 imcrm-w-3.5" />, tone: 'imcrm-text-muted-foreground' },
        { kind: 'overdue', label: __('Vencidos'), icon: <Clock4 className="imcrm-h-3.5 imcrm-w-3.5" />, tone: 'imcrm-text-destructive' },
    ];

    if (open === null) {
        // Plegadas: dos pestañas verticales con el total (como el costado de ClickUp).
        return (
            <div className="imcrm-flex imcrm-w-9 imcrm-shrink-0 imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-border-l imcrm-border-border imcrm-pt-2" data-tour="calendar-trays" data-testid="calendar-trays">
                {tabs.map((t) => (
                    <button
                        key={t.kind}
                        type="button"
                        onClick={() => setOpen(t.kind)}
                        className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-px-1 imcrm-py-2 imcrm-text-[11px] imcrm-text-muted-foreground hover:imcrm-bg-muted hover:imcrm-text-foreground"
                        aria-label={sprintf(__('%1$s: %2$d'), t.label, trays[t.kind].total)}
                        data-testid={`calendar-tray-${t.kind}`}
                    >
                        <span className={cn('imcrm-font-bold', trays[t.kind].total > 0 ? t.tone : '')}>{fmtCount(trays[t.kind].total)}</span>
                        <span className="imcrm-whitespace-nowrap [writing-mode:vertical-rl]">{t.label}</span>
                    </button>
                ))}
            </div>
        );
    }

    const tray = trays[open];
    return (
        <aside className="imcrm-flex imcrm-w-72 imcrm-shrink-0 imcrm-flex-col imcrm-border-l imcrm-border-border imcrm-pl-3" data-tour="calendar-trays" data-testid="calendar-trays-open">
            <div className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-border-b imcrm-border-border imcrm-pb-2">
                {tabs.map((t) => (
                    <button
                        key={t.kind}
                        type="button"
                        onClick={() => setOpen(t.kind)}
                        className={cn(
                            'imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-whitespace-nowrap imcrm-rounded-md imcrm-px-1.5 imcrm-py-1 imcrm-text-xs imcrm-font-medium',
                            open === t.kind ? 'imcrm-bg-muted imcrm-text-foreground' : 'imcrm-text-muted-foreground hover:imcrm-text-foreground',
                        )}
                        data-testid={`calendar-tray-tab-${t.kind}`}
                    >
                        {t.icon}
                        {t.label}
                        <span className={cn('imcrm-font-bold', trays[t.kind].total > 0 ? t.tone : '')}>{fmtCount(trays[t.kind].total)}</span>
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => setOpen(null)}
                    className="imcrm-ml-auto imcrm-rounded-md imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-muted"
                    aria-label={__('Plegar')}
                    data-testid="calendar-tray-close"
                >
                    <ChevronRight className="imcrm-h-4 imcrm-w-4" />
                </button>
            </div>
            {onDrop && tray.records.length > 0 && (
                <p className="imcrm-mt-2 imcrm-text-[11px] imcrm-text-muted-foreground">
                    {open === 'unscheduled' ? __('Arrastra uno a un día para ponerle fecha.') : __('Arrastra uno a un día para cambiar su fecha.')}
                </p>
            )}
            {tray.records.length === 0 ? (
                <p className="imcrm-mt-6 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                    {open === 'unscheduled' ? __('Todos tienen fecha.') : __('Nada vencido. ¡Bien!')}
                </p>
            ) : (
                <ul className="imcrm-mt-2 imcrm-flex imcrm-max-h-[70vh] imcrm-flex-col imcrm-gap-1 imcrm-overflow-y-auto" data-testid={`calendar-tray-list-${open}`}>
                    {tray.records.map((r) => {
                        const due = open === 'overdue' ? dueOf(r) : null;
                        return (
                            <li key={r.id}>
                                <div
                                    className={cn(
                                        'imcrm-group imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-card imcrm-px-2 imcrm-py-1.5 imcrm-text-sm',
                                        onDrop && 'imcrm-cursor-grab',
                                        drag?.record.id === r.id && 'imcrm-opacity-40',
                                    )}
                                    onPointerDown={(e) => {
                                        if (!onDrop || e.button !== 0 || e.pointerType === 'touch') return;
                                        // Sin esto, arrastrar selecciona el texto de la página (el clic sigue funcionando).
                                        e.preventDefault();
                                        const x0 = e.clientX;
                                        const y0 = e.clientY;
                                        // Arrastre recién al moverse 4 px: un clic sigue abriendo la ficha.
                                        const start = (ev: PointerEvent): void => {
                                            if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return;
                                            window.removeEventListener('pointermove', start);
                                            setDrag({ record: r, kind: open, x: ev.clientX, y: ev.clientY });
                                        };
                                        window.addEventListener('pointermove', start);
                                        window.addEventListener('pointerup', () => window.removeEventListener('pointermove', start), { once: true });
                                    }}
                                    data-testid={`calendar-tray-item-${r.id}`}
                                >
                                    {onDrop && <GripVertical className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground/60" aria-hidden />}
                                    <button type="button" onClick={() => onOpen(r)} className="imcrm-min-w-0 imcrm-flex-1 imcrm-text-left">
                                        <span className="imcrm-block imcrm-truncate imcrm-font-medium">{titleOf(r)}</span>
                                        {due && <span className="imcrm-block imcrm-text-[11px] imcrm-text-destructive">{due}</span>}
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                    {tray.total > tray.records.length && (
                        <li className="imcrm-px-1 imcrm-py-1 imcrm-text-[11px] imcrm-text-muted-foreground">
                            {sprintf(__('y %s más (usa los filtros para verlos)'), fmtCount(tray.total - tray.records.length))}
                        </li>
                    )}
                </ul>
            )}
            {drag && (
                <div
                    className="imcrm-pointer-events-none imcrm-fixed imcrm-z-[100] imcrm-max-w-[14rem] imcrm-truncate imcrm-rounded-md imcrm-bg-primary imcrm-px-2 imcrm-py-1 imcrm-text-xs imcrm-font-medium imcrm-text-primary-foreground imcrm-shadow-lg"
                    style={{ left: drag.x + 12, top: drag.y + 8 }}
                    aria-hidden
                >
                    {titleOf(drag.record)}
                </div>
            )}
        </aside>
    );
}
