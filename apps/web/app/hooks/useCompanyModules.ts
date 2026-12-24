import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readModulesOff, type CompanyModule, type CompanyModulesResponse } from '@imagina-base/shared';

import { api, useSession } from '@/cloud/session';

/** v0.1.529 (ADR-S134) — Ajustes → Módulos: lo apagado y cuánto hay en uso. */
export function companyModulesKey(tenantId: number | null): unknown[] {
    return ['company-modules', tenantId];
}

export function useCompanyModules() {
    const tenantId = useSession((s) => s.activeTenantId);
    return useQuery({
        queryKey: companyModulesKey(tenantId),
        queryFn: () => api.getCompanyModules(),
        enabled: tenantId !== null,
        // Lo que está en uso cambia en otras pantallas (publicar un formulario).
        refetchOnMount: 'always',
    });
}

/** Lo apagado vive en la membresía: con esto el menú y las pantallas cambian al instante. */
function applyToSession(tenantId: number, off: readonly CompanyModule[]): void {
    useSession.setState((s) => ({
        memberships: s.memberships.map((m) => (m.tenant_id === tenantId ? { ...m, modules_off: [...off] } : m)),
    }));
}

/**
 * Cambiar lo apagado: se ve al instante y varios toques seguidos son UN pedido.
 * Si falla, vuelve lo último que el servidor confirmó.
 */
export function useSaveCompanyModules(onError: (e: unknown) => void): (off: readonly CompanyModule[]) => void {
    const qc = useQueryClient();
    const tenantId = useSession((s) => s.activeTenantId);
    const timer = useRef<number | null>(null);
    const pending = useRef<{ tenantId: number; off: readonly CompanyModule[] } | null>(null);
    const confirmed = useRef<readonly CompanyModule[] | null>(null);
    const seq = useRef(0);
    const failed = useRef(onError);
    failed.current = onError;

    const send = useCallback((): void => {
        const job = pending.current;
        pending.current = null;
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = null;
        // Cambió de empresa con un toque sin mandar: el pedido iría a la otra.
        if (!job || useSession.getState().activeTenantId !== job.tenantId) return;
        const mine = ++seq.current;
        const key = companyModulesKey(job.tenantId);
        api.updateCompanyModules({ off: [...job.off] })
            .then((res) => {
                confirmed.current = res.off;
                if (mine !== seq.current || pending.current) return;
                qc.setQueryData(key, res);
                applyToSession(job.tenantId, res.off);
            })
            .catch((e: unknown) => {
                if (mine !== seq.current || pending.current) return;
                const back = confirmed.current ?? [];
                applyToSession(job.tenantId, back);
                qc.setQueryData<CompanyModulesResponse>(key, (prev) => (prev ? { ...prev, off: [...back] } : prev));
                failed.current(e);
            });
    }, [qc]);

    // Salir de la pantalla no pierde el último toque.
    useEffect(() => () => send(), [send]);

    return useCallback(
        (off) => {
            if (tenantId === null) return;
            const next = readModulesOff([...off]);
            const key = companyModulesKey(tenantId);
            if (confirmed.current === null) confirmed.current = qc.getQueryData<CompanyModulesResponse>(key)?.off ?? [];
            void qc.cancelQueries({ queryKey: key });
            qc.setQueryData<CompanyModulesResponse>(key, (prev) => (prev ? { ...prev, off: next } : prev));
            applyToSession(tenantId, next);
            pending.current = { tenantId, off: next };
            if (timer.current !== null) window.clearTimeout(timer.current);
            timer.current = window.setTimeout(send, 400);
        },
        [qc, tenantId, send],
    );
}
