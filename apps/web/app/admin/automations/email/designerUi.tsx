import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

/** Botones chicos del editor de correos (cabecera, pestañas y barra del celular). */
export function TabBtn({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: React.ReactNode; testId?: string }): JSX.Element {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            data-testid={testId}
            className={cn(
                'imcrm-flex imcrm-h-8 imcrm-flex-1 imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-whitespace-nowrap imcrm-rounded-md imcrm-px-2 imcrm-text-xs imcrm-font-medium imcrm-transition-colors',
                active ? 'imcrm-bg-card imcrm-text-foreground imcrm-shadow-imcrm-sm imcrm-ring-1 imcrm-ring-border' : 'imcrm-text-muted-foreground hover:imcrm-text-foreground',
            )}
        >
            {children}
        </button>
    );
}

export function IconToggle({
    label,
    onClick,
    icon: Icon,
    text,
    active,
    disabled,
}: {
    label: string;
    onClick: () => void;
    icon: LucideIcon;
    /** Texto a la vista; tiene que estar dentro de `label`. */
    text?: string;
    active?: boolean;
    disabled?: boolean;
}): JSX.Element {
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                'imcrm-flex imcrm-h-7 imcrm-min-w-7 imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-rounded-md imcrm-text-xs imcrm-font-medium imcrm-transition-colors disabled:imcrm-opacity-40',
                text ? 'imcrm-px-2.5' : 'imcrm-px-1.5',
                active
                    ? 'imcrm-bg-card imcrm-text-foreground imcrm-shadow-imcrm-sm imcrm-ring-1 imcrm-ring-border'
                    : 'imcrm-text-muted-foreground hover:imcrm-text-foreground',
                active === undefined && 'hover:imcrm-bg-accent',
            )}
        >
            <Icon className="imcrm-h-4 imcrm-w-4" aria-hidden />
            {text}
        </button>
    );
}

export function Segmented({ label, children, className }: { label: string; children: React.ReactNode; className?: string }): JSX.Element {
    return (
        <div role="group" aria-label={label} className={cn('imcrm-flex imcrm-shrink-0 imcrm-gap-0.5 imcrm-rounded-lg imcrm-bg-muted imcrm-p-0.5', className)}>
            {children}
        </div>
    );
}

export function Kbd({ children }: { children: React.ReactNode }): JSX.Element {
    return <kbd className="imcrm-rounded imcrm-border imcrm-border-border imcrm-bg-muted imcrm-px-1 imcrm-font-mono imcrm-text-[10px] imcrm-text-foreground">{children}</kbd>;
}
