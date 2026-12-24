import { Plus } from 'lucide-react';

import type { TabIconComponent } from '@/admin/layout/mobileNav';
import { __, sprintf } from '@/lib/i18n';

/** Piezas de los editores de menú: la barra del celular (v0.1.347) y el menú lateral (v0.1.528). */

/** Cuántas listas o tableros se ofrecen antes de «Ver todas». */
export const SHORT = 5;

export function ShowAll({ count, onClick, testId }: { count: number; onClick: () => void; testId: string }): JSX.Element {
    return (
        <li>
            <button
                type="button"
                onClick={onClick}
                data-testid={testId}
                className="imcrm-flex imcrm-min-h-[44px] imcrm-w-full imcrm-items-center imcrm-justify-center imcrm-px-3 imcrm-text-[14px] imcrm-font-medium imcrm-text-primary active:imcrm-bg-muted/70"
            >
                {sprintf(__('Ver todas (%d)'), count)}
            </button>
        </li>
    );
}

export function IconChip({ icon: Icon }: { icon: TabIconComponent }): JSX.Element {
    return (
        <span aria-hidden className="imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted imcrm-text-foreground/75">
            <Icon className="imcrm-h-[18px] imcrm-w-[18px]" />
        </span>
    );
}

export function IconButton({ label, disabled, onClick, testId, children }: { label: string; disabled?: boolean; onClick: () => void; testId: string; children: React.ReactNode }): JSX.Element {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            disabled={disabled}
            onClick={onClick}
            data-testid={testId}
            className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-muted-foreground imcrm-transition-colors enabled:active:imcrm-bg-muted enabled:[@media(hover:hover)]:hover:imcrm-bg-muted enabled:[@media(hover:hover)]:hover:imcrm-text-foreground disabled:imcrm-opacity-30"
        >
            {children}
        </button>
    );
}

export function AddGroup({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): JSX.Element | null {
    const arr = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
    if (arr.length === 0) return null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <div className="imcrm-px-1">
                <h3 className="imcrm-text-[12px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-[0.08em] imcrm-text-muted-foreground">{label}</h3>
                {hint && <p className="imcrm-text-[12px] imcrm-text-muted-foreground">{hint}</p>}
            </div>
            <ul className="imcrm-flex imcrm-flex-col imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card">{children}</ul>
        </div>
    );
}

export function AddRow({ icon, label, hint, disabled, onClick, testId }: { icon: TabIconComponent; label: string; hint?: string; disabled: boolean; onClick: () => void; testId: string }): JSX.Element {
    return (
        <li>
            <button
                type="button"
                disabled={disabled}
                onClick={onClick}
                data-testid={testId}
                className="imcrm-flex imcrm-min-h-[52px] imcrm-w-full imcrm-items-center imcrm-gap-3 imcrm-px-3 imcrm-py-1.5 imcrm-text-left imcrm-transition-colors enabled:active:imcrm-bg-muted/70 enabled:[@media(hover:hover)]:hover:imcrm-bg-muted/40 disabled:imcrm-opacity-50"
            >
                <IconChip icon={icon} />
                <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                    <span className="imcrm-truncate imcrm-text-[15px]">{label}</span>
                    {hint && <span className="imcrm-truncate imcrm-text-[12px] imcrm-text-muted-foreground">{hint}</span>}
                </span>
                <Plus className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-primary" aria-label={__('Agregar')} />
            </button>
        </li>
    );
}

