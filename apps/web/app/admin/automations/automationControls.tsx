import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/** Un filtro por estado con su cantidad. */
export function StatusChip<T extends string>({
    value,
    current,
    count,
    label,
    danger,
    onPick,
}: {
    value: T;
    current: T;
    count: number;
    label: string;
    danger?: boolean;
    onPick: (v: T) => void;
}): JSX.Element {
    const on = value === current;
    const alarm = danger && count > 0;
    return (
        <button
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(value)}
            data-testid={`automations-status-${value}`}
            className={cn(
                'imcrm-flex imcrm-h-8 imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-full imcrm-border imcrm-px-3 imcrm-text-xs imcrm-font-medium imcrm-transition-colors',
                on
                    ? alarm
                        ? 'imcrm-border-destructive imcrm-bg-destructive imcrm-text-destructive-foreground'
                        : 'imcrm-border-foreground imcrm-bg-foreground imcrm-text-background'
                    : alarm
                      ? 'imcrm-border-destructive/30 imcrm-bg-destructive/5 imcrm-text-destructive hover:imcrm-bg-destructive/10'
                      : 'imcrm-border-border imcrm-bg-card imcrm-text-foreground/80 hover:imcrm-bg-accent',
            )}
        >
            {label}
            <span className={cn('imcrm-tabular-nums', !on && 'imcrm-text-muted-foreground', alarm && !on && 'imcrm-text-destructive')}>
                {count}
            </span>
        </button>
    );
}

/** Menú de una sola opción (agrupar, ordenar…). */
export function ChoiceMenu<T extends string>({
    icon: Icon,
    label,
    title,
    options,
    value,
    onChange,
    testId,
}: {
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    title: string;
    options: Array<{ value: T; label: string }>;
    value: T;
    onChange: (v: T) => void;
    testId: string;
}): JSX.Element {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger aria-label={label} asChild>
                <Button variant="outline" size="sm" className="imcrm-h-9 imcrm-gap-1.5" data-testid={testId} title={`${title}: ${label}`}>
                    <Icon className="imcrm-h-4 imcrm-w-4" />
                    <span className="imcrm-hidden lg:imcrm-inline">{label}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="imcrm-w-52">
                <DropdownMenuLabel className="imcrm-text-[11px] imcrm-font-medium imcrm-text-muted-foreground">{title}</DropdownMenuLabel>
                {options.map((o) => (
                    <DropdownMenuItem
                        key={o.value}
                        onSelect={() => onChange(o.value)}
                        className="imcrm-justify-between"
                        data-testid={`${testId}-${o.value}`}
                    >
                        {o.label}
                        {o.value === value && <span className="imcrm-h-1.5 imcrm-w-1.5 imcrm-rounded-full imcrm-bg-primary" aria-hidden />}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
