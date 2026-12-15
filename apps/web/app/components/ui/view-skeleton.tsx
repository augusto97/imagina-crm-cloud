import { cn } from '@/lib/utils';

/**
 * v0.1.503 (K1) — Esqueletos con la FORMA de cada vista mientras llega la
 * primera carga (como ClickUp): columnas con tarjetas en el kanban, filas con
 * barras en el Gantt y la cuadrícula del mes en el calendario. Se ve qué va a
 * aparecer y dónde, en vez de un «Cargando…» o un hueco en blanco.
 */
const bar = 'imcrm-animate-pulse imcrm-rounded imcrm-bg-muted';

export function KanbanSkeleton({ columns = 4 }: { columns?: number }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-gap-3 imcrm-overflow-hidden" aria-hidden data-testid="kanban-skeleton">
            {Array.from({ length: columns }, (_, c) => (
                <div key={c} className="imcrm-flex imcrm-w-72 imcrm-shrink-0 imcrm-flex-col imcrm-gap-2 imcrm-rounded-xl imcrm-bg-muted/40 imcrm-p-2">
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-px-1 imcrm-py-1">
                        <div className={cn(bar, 'imcrm-h-5 imcrm-w-20 imcrm-rounded-md')} />
                        <div className={cn(bar, 'imcrm-h-3 imcrm-w-6')} />
                    </div>
                    {Array.from({ length: 3 - (c % 2) }, (_, i) => (
                        <div key={i} className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3">
                            <div className={cn(bar, 'imcrm-h-3.5', i % 2 ? 'imcrm-w-3/4' : 'imcrm-w-2/3')} />
                            <div className={cn(bar, 'imcrm-h-2.5 imcrm-w-1/2')} />
                            <div className="imcrm-flex imcrm-gap-1.5">
                                <div className={cn(bar, 'imcrm-h-5 imcrm-w-5 imcrm-rounded-full')} />
                                <div className={cn(bar, 'imcrm-h-5 imcrm-w-14 imcrm-rounded-md')} />
                            </div>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}

/** Filas con su nombre y una barra corrida, como el Gantt ya cargado. */
export function GanttSkeleton({ rows = 10 }: { rows?: number }): JSX.Element {
    const offsets = [8, 22, 14, 30, 4, 40, 18, 26, 10, 34, 2, 20];
    const widths = [30, 18, 26, 14, 34, 20, 28, 12, 24, 16, 30, 22];
    return (
        <div className="imcrm-flex imcrm-flex-col" aria-hidden data-testid="gantt-skeleton">
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="imcrm-flex imcrm-h-9 imcrm-items-center imcrm-border-b imcrm-border-border/60">
                    <div className="imcrm-flex imcrm-w-[30%] imcrm-shrink-0 imcrm-items-center imcrm-gap-2 imcrm-px-3">
                        <div className={cn(bar, 'imcrm-h-3 imcrm-w-3 imcrm-rounded-full')} />
                        <div className={cn(bar, 'imcrm-h-3')} style={{ width: `${40 + ((i * 17) % 40)}%` }} />
                    </div>
                    <div className="imcrm-relative imcrm-h-full imcrm-flex-1 imcrm-border-l imcrm-border-border/60">
                        <div
                            className={cn(bar, 'imcrm-absolute imcrm-top-2 imcrm-h-5 imcrm-rounded-md')}
                            style={{ left: `${offsets[i % offsets.length]}%`, width: `${widths[i % widths.length]}%` }}
                        />
                    </div>
                </div>
            ))}
        </div>
    );
}

/** La cuadrícula del mes con algunos eventos grises. */
export function CalendarMonthSkeleton(): JSX.Element {
    return (
        <div className="imcrm-overflow-hidden imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card" aria-hidden data-testid="calendar-skeleton">
            <div className="imcrm-grid imcrm-grid-cols-7 imcrm-border-b imcrm-border-border imcrm-bg-muted/40">
                {Array.from({ length: 7 }, (_, i) => (
                    <div key={i} className="imcrm-flex imcrm-justify-center imcrm-py-2.5">
                        <div className={cn(bar, 'imcrm-h-2.5 imcrm-w-8')} />
                    </div>
                ))}
            </div>
            {Array.from({ length: 5 }, (_, w) => (
                <div key={w} className="imcrm-grid imcrm-grid-cols-7 imcrm-border-b imcrm-border-border/70 last:imcrm-border-b-0">
                    {Array.from({ length: 7 }, (_, d) => {
                        const n = (w * 7 + d) % 5 === 0 ? 2 : (w + d) % 3 === 0 ? 1 : 0;
                        return (
                            <div key={d} className="imcrm-flex imcrm-h-28 imcrm-flex-col imcrm-gap-1.5 imcrm-border-r imcrm-border-border/70 imcrm-p-1.5 last:imcrm-border-r-0">
                                <div className={cn(bar, 'imcrm-h-4 imcrm-w-4 imcrm-rounded-full')} />
                                {Array.from({ length: n }, (_, k) => (
                                    <div key={k} className={cn(bar, 'imcrm-h-4 imcrm-rounded-sm', k ? 'imcrm-w-2/3' : 'imcrm-w-full')} />
                                ))}
                            </div>
                        );
                    })}
                </div>
            ))}
        </div>
    );
}
