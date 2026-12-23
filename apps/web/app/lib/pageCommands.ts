import type { LucideIcon } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

import { useEventCallback } from '@/hooks/useEventCallback';

/** Una acción de la pantalla abierta: va a su menú y a la paleta (Ctrl/⌘+K). */
export interface PageCommand {
    id: string;
    label: string;
    hint?: string;
    icon: LucideIcon;
    /** Otras palabras con las que se busca en la paleta. */
    keywords?: string;
    disabled?: boolean;
    run: () => void;
}

export interface PageCommands {
    /** Dónde aplican («En la lista Clientes»). */
    section: string;
    commands: readonly PageCommand[];
}

let current: PageCommands | null = null;
const listeners = new Set<() => void>();

function publish(next: PageCommands | null): void {
    current = next;
    for (const l of listeners) l();
}

const subscribe = (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};

/**
 * v0.1.525 — La pantalla abierta ofrece sus acciones a la paleta mientras está
 * montada: Ctrl+K → «importar» abre el importador de la lista que se mira (antes
 * sólo encontraba la guía). Sólo llegan las que la persona puede usar.
 */
export function useProvidePageCommands(section: string, commands: readonly PageCommand[]): void {
    const run = useEventCallback((id: string) => commands.find((c) => c.id === id)?.run());
    // Se publica cuando cambia lo que se VE, no en cada render de la página.
    const key = JSON.stringify([section, commands.map((c) => [c.id, c.label, c.hint, c.disabled === true])]);
    useEffect(() => {
        const mine: PageCommands = {
            section,
            commands: commands.map((c) => ({ ...c, run: () => run(c.id) })),
        };
        publish(mine);
        return () => {
            if (current === mine) publish(null);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
}

export function usePageCommands(): PageCommands | null {
    return useSyncExternalStore(subscribe, () => current);
}
