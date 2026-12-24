import { useCallback, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    effectiveSideNav,
    isEmptySideNav,
    sideNavStateSchema,
    type EffectiveSideNav,
    type SideNavConfig,
    type SideNavLevel,
    type SideNavSection,
    type SideNavState,
} from '@imagina-base/shared';

import { useIsAgencyAdmin } from '@/admin/agency/useAgency';
import type { SideNavContext } from '@/admin/layout/sideNav';
import { useSession } from '@/cloud/session';
import { useMobileNavContext } from '@/hooks/useMobileNav';
import { api } from '@/lib/api';
import { moduleEnabled } from '@/lib/cloudFeatures';
import { useCompanyModuleOff } from '@/lib/companyModules';
import { useIsGuest } from '@/lib/guest';
import { CAP, useCan } from '@/lib/permissions';

/** v0.1.528 — El menú lateral: el de la persona y el de la empresa (`GET /me/side-nav`). */
export function sideNavKey(tenantId: number | null): readonly unknown[] {
    return ['side-nav', tenantId] as const;
}

const EMPTY_STATE: SideNavState = { own: null, team: null };

// Por persona además de por empresa: en un equipo compartido, quien entra
// después no ve por un momento los enlaces de la anterior.
const cacheKey = (tenantId: number, userId: number): string => `imcrm:side-nav:${tenantId}:${userId}`;

function readCached(tenantId: number | null, userId: number | null): SideNavState | undefined {
    if (tenantId === null || userId === null) return undefined;
    try {
        const parsed = sideNavStateSchema.safeParse(JSON.parse(localStorage.getItem(cacheKey(tenantId, userId)) ?? 'null'));
        return parsed.success ? parsed.data : undefined;
    } catch {
        return undefined;
    }
}

function writeCached(tenantId: number | null, userId: number | null, state: SideNavState): void {
    if (tenantId === null || userId === null) return;
    try {
        if (state.own === null && state.team === null) localStorage.removeItem(cacheKey(tenantId, userId));
        else localStorage.setItem(cacheKey(tenantId, userId), JSON.stringify(state));
    } catch {
        /* sin almacenamiento: el menú sólo tarda un momento más */
    }
}

export function useSideNavState() {
    const tenantId = useSession((s) => s.activeTenantId);
    const userId = useSession((s) => s.user?.id ?? null);
    const isGuest = useIsGuest();
    return useQuery({
        queryKey: sideNavKey(tenantId),
        queryFn: async (): Promise<SideNavState> => {
            const res = await api.get<SideNavState>('/me/side-nav');
            const state = { own: res.data?.own ?? null, team: res.data?.team ?? null };
            writeCached(tenantId, userId, state);
            return state;
        },
        // El último que se vio en este equipo, para que el menú no cambie de forma al cargar.
        placeholderData: () => readCached(tenantId, userId),
        enabled: !isGuest && tenantId !== null,
        staleTime: 5 * 60_000,
    });
}

/** El menú que vale ahora. */
export function useSideNav(): { nav: EffectiveSideNav; state: SideNavState; loading: boolean; failed: boolean } {
    const q = useSideNavState();
    const state = q.data ?? EMPTY_STATE;
    const nav = useMemo(() => effectiveSideNav(state), [state]);
    return { nav, state, loading: q.isPending && q.fetchStatus !== 'idle' && q.failureCount === 0, failed: q.isError };
}

/** Qué puede usar esta persona en el menú, con los mismos permisos que el resto de la app. */
export function useSideNavContext(opts: { lists?: boolean; dashboards?: boolean } = {}): SideNavContext {
    const base = useMobileNavContext(opts);
    const isAgencyAdmin = useIsAgencyAdmin();
    const automationsOff = useCompanyModuleOff('automations');
    const canAutomations = useCan(CAP.MANAGE_AUTOMATIONS) && moduleEnabled('automations') && !automationsOff;
    const available = useCallback(
        (section: SideNavSection): boolean => {
            if (section === 'agency') return isAgencyAdmin;
            if (section === 'automations') return canAutomations;
            return base.available(section);
        },
        [base, isAgencyAdmin, canAutomations],
    );
    return useMemo(() => ({ available, lists: base.lists, dashboards: base.dashboards }), [available, base.lists, base.dashboards]);
}

/**
 * Guardar un nivel: se ve AL INSTANTE en el menú y se manda un momento
 * después, así varios cambios seguidos son UN pedido. Sólo se aplica la
 * respuesta del último: una vieja que llega tarde no deshace lo de después.
 */
export function useSaveSideNav(level: SideNavLevel, onError?: () => void): (config: SideNavConfig | null) => void {
    const qc = useQueryClient();
    const tenantId = useSession((s) => s.activeTenantId);
    const userId = useSession((s) => s.user?.id ?? null);
    const timer = useRef<number | null>(null);
    const pending = useRef<SideNavConfig | null>(null);
    const seq = useRef(0);

    return useCallback(
        (config: SideNavConfig | null) => {
            const next = config === null || isEmptySideNav(config) ? null : config;
            qc.setQueryData<SideNavState>(sideNavKey(tenantId), (prev) => ({ ...(prev ?? EMPTY_STATE), [level]: next }));
            pending.current = next;
            const mine = ++seq.current;
            if (timer.current !== null) window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => {
                timer.current = null;
                // Se cambió de empresa en el medio: el pedido iría a la otra.
                if (useSession.getState().activeTenantId !== tenantId) return;
                const path = level === 'team' ? '/me/side-nav/team' : '/me/side-nav';
                const value = pending.current;
                void (value === null ? api.delete<SideNavState>(path) : api.put<SideNavState>(path, value))
                    .then((res) => {
                        if (mine !== seq.current || !res.data) return;
                        qc.setQueryData(sideNavKey(tenantId), res.data);
                        writeCached(tenantId, userId, res.data);
                    })
                    .catch(() => {
                        if (mine !== seq.current) return;
                        void qc.invalidateQueries({ queryKey: sideNavKey(tenantId) });
                        onError?.();
                    });
            }, 450);
        },
        [qc, tenantId, userId, level, onError],
    );
}
