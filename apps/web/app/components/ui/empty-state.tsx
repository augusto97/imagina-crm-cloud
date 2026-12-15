import { Plus, type LucideIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { __ } from '@/lib/i18n';

import { cn } from '@/lib/utils';

/**
 * Empty state estandarizado: ícono en un círculo con gradient sutil,
 * título, descripción opcional, y CTA opcional. Reemplaza los "p
 * gris diciendo 'Vacío'" que estaban dispersos por la app.
 *
 * Diseño inspirado en Linear / Notion: circle icon (no ilustraciones
 * complejas), tipografía moderada, mucho whitespace, CTA primario
 * llamativo cuando hay acción.
 */
interface EmptyStateProps {
    icon: LucideIcon;
    title: string;
    description?: string;
    action?: React.ReactNode;
    /** `card` viene con borde y bg sutiles; `bare` sin chrome para usar dentro de otros containers. */
    variant?: 'card' | 'bare';
    className?: string;
}

export function EmptyState({
    icon: Icon,
    title,
    description,
    action,
    variant = 'card',
    className,
}: EmptyStateProps): JSX.Element {
    return (
        <div
            className={cn(
                'imcrm-flex imcrm-flex-col imcrm-items-center imcrm-justify-center imcrm-gap-3 imcrm-px-6 imcrm-py-12 imcrm-text-center',
                variant === 'card' &&
                    'imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-muted/20',
                className,
            )}
        >
            <div className="imcrm-flex imcrm-h-12 imcrm-w-12 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted/70 imcrm-ring-1 imcrm-ring-border">
                <Icon className="imcrm-h-5 imcrm-w-5 imcrm-text-foreground/60" aria-hidden />
            </div>

            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <h3 className="imcrm-text-sm imcrm-font-semibold imcrm-text-foreground">{title}</h3>
                {description !== undefined && (
                    <p className="imcrm-max-w-sm imcrm-text-xs imcrm-text-muted-foreground imcrm-leading-relaxed">
                        {description}
                    </p>
                )}
            </div>

            {action !== undefined && <div className="imcrm-mt-1">{action}</div>}
        </div>
    );
}

/**
 * v0.1.509 (K2) — La acción de siempre de una vista de registros vacía:
 * «Nuevo registro» (sólo si quien mira puede crear).
 */
export function NewRecordAction({ onClick, label }: { onClick: () => void; label?: string }): JSX.Element {
    return (
        <Button type="button" size="sm" onClick={onClick} data-testid="empty-new-record">
            <Plus className="imcrm-h-4 imcrm-w-4" aria-hidden />
            {label ?? __('Nuevo registro')}
        </Button>
    );
}

