import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { planLimitFromErrors } from '@imagina-base/shared';

import { lazyDialog } from '@/lib/lazyDialog';
import { upgradeDialog, useUpgradeWant } from './upgradeStore';

const UpgradeDialog = lazyDialog(() => import('./UpgradeDialog').then((m) => ({ default: m.UpgradeDialog })));

/** Entre dos aperturas automáticas por un límite (un lote que falla en serie no la reabre). */
const AUTO_OPEN_GAP_MS = 60_000;
let lastAutoOpen = 0;

/**
 * v0.1.505 (I13) — Monta la ventana «Mejorar plan» (se carga a pedido) y la
 * abre sola cuando un cambio choca con un límite del plan (registros,
 * usuarios, automatizaciones): el aviso de error sigue saliendo, y además
 * aparece en el momento lo que lo resuelve.
 */
export function UpgradeHost(): JSX.Element {
    const want = useUpgradeWant();
    const qc = useQueryClient();

    useEffect(
        () =>
            qc.getMutationCache().subscribe((ev) => {
                if (ev.type !== 'updated' || ev.action.type !== 'error') return;
                const err = ev.action.error as { code?: unknown; errors?: Record<string, string> } | null;
                if (!err || err.code !== 'plan_limit_reached') return;
                const limit = planLimitFromErrors(err.errors);
                if (!limit || Date.now() - lastAutoOpen < AUTO_OPEN_GAP_MS) return;
                lastAutoOpen = Date.now();
                upgradeDialog.open({ limit });
            }),
        [qc],
    );

    return <UpgradeDialog open={want !== null} want={want ?? {}} onOpenChange={(o) => !o && upgradeDialog.close()} />;
}
