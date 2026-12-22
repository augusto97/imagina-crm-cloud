import { useId, useState } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

/** v0.1.524 — Las opciones de un paso en una sola tarjeta, una fila por opción. */
export function OptionGroup({ children, className }: { children: React.ReactNode; className?: string }): JSX.Element {
    return <div className={cn('imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card', className)}>{children}</div>;
}

/** Una opción plegada: su nombre a la izquierda y cómo está puesta a la derecha. */
export function OptionRow({
    icon: Icon,
    title,
    summary,
    on = false,
    children,
    testId,
}: {
    icon: LucideIcon;
    title: string;
    /** Cómo está ahora, en dos palabras («Apagada», «2 archivos»). */
    summary: string;
    /** Está puesta: el resumen se lee más fuerte. */
    on?: boolean;
    children: React.ReactNode;
    testId?: string;
}): JSX.Element {
    const [open, setOpen] = useState(false);
    const id = useId();
    return (
        <div data-testid={testId}>
            <button
                type="button"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setOpen((v) => !v)}
                className="imcrm-flex imcrm-min-h-10 imcrm-w-full imcrm-items-center imcrm-gap-2.5 imcrm-px-3 imcrm-text-left imcrm-text-[13px] hover:imcrm-bg-accent/60 focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring"
            >
                <Icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                <span className="imcrm-shrink-0 imcrm-font-medium">{title}</span>
                <span className={cn('imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-right', on ? 'imcrm-text-foreground' : 'imcrm-text-muted-foreground')}>{summary}</span>
                <ChevronRight className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-transition-transform', open && 'imcrm-rotate-90')} aria-hidden />
            </button>
            <div id={id} hidden={!open}>
                {open && <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-px-3 imcrm-pb-3 imcrm-pt-1">{children}</div>}
            </div>
        </div>
    );
}
