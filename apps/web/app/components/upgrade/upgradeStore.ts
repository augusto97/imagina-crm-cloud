import { useSyncExternalStore } from 'react';
import type { PlanLimitKind, PlanModule } from '@imagina-base/shared';

/**
 * v0.1.505 (I13) — Qué pide mejorar la ventana «Mejorar plan» (un módulo, un
 * límite o nada = el plan en general). Fuera de React: la abre un aviso de
 * plan, el error de un límite o cualquier botón, sin pasar contexto.
 */
export interface UpgradeWant {
    module?: PlanModule;
    limit?: PlanLimitKind;
}

let current: UpgradeWant | null = null;
const listeners = new Set<() => void>();
const emit = (): void => {
    for (const l of listeners) l();
};

export const upgradeDialog = {
    open: (want: UpgradeWant = {}): void => {
        current = want;
        emit();
    },
    close: (): void => {
        if (current === null) return;
        current = null;
        emit();
    },
    get: (): UpgradeWant | null => current,
    subscribe: (l: () => void): (() => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
    },
};

export function useUpgradeWant(): UpgradeWant | null {
    return useSyncExternalStore(upgradeDialog.subscribe, upgradeDialog.get, () => null);
}
