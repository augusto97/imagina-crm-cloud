import { useRef, type ReactNode } from 'react';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { PageCommand } from '@/lib/pageCommands';

/**
 * v0.1.525 — «⋯ Más»: importar, exportar, papelera y edición masiva a la vista
 * en la barra de la lista (estaban al fondo de «Personalizar vista», donde
 * siguen). En el celular suma arriba lo que en escritorio va en la cabecera.
 */
export function ListMoreMenu({
    actions,
    trigger,
    lead,
}: {
    actions: readonly PageCommand[];
    /** El botón (con `forwardRef`). */
    trigger: ReactNode;
    /** Entradas propias de quien lo usa, antes de las acciones. */
    lead?: ReactNode;
}): JSX.Element {
    const picked = useRef(false);
    return (
        <DropdownMenu
            onOpenChange={(open) => {
                if (open) picked.current = false;
            }}
        >
            <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
            {/* Si se eligió algo, el foco es del diálogo que se abre: devolverlo
                al botón lo cerraría por «foco afuera». */}
            <DropdownMenuContent
                align="end"
                className="imcrm-w-64"
                data-testid="list-more-menu"
                onCloseAutoFocus={(e) => {
                    if (picked.current) e.preventDefault();
                }}
            >
                {lead}
                {actions.map((a) => (
                    <DropdownMenuItem
                        key={a.id}
                        disabled={a.disabled}
                        className="imcrm-min-h-10 imcrm-gap-2.5 md:imcrm-min-h-8"
                        data-testid={`list-more-${a.id}`}
                        onSelect={() => {
                            picked.current = true;
                            window.setTimeout(a.run, 0);
                        }}
                    >
                        <a.icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                        <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate">{a.label}</span>
                        {a.hint && <span className="imcrm-shrink-0 imcrm-text-[11px] imcrm-text-muted-foreground">{a.hint}</span>}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
