import { useMemo } from 'react';
import { isCompanyModuleOff, readModulesOff, type CompanyModule } from '@imagina-base/shared';

import { activeMembership, useSession } from '@/cloud/session';

/**
 * v0.1.529 (ADR-S134) — Los módulos que la empresa eligió no ver (Ajustes →
 * Módulos). Salen de la membresía de `/auth/me`: no piden nada. Es ORDEN, no
 * permiso: aquí sólo se decide si algo se OFRECE; lo que ya existe en un
 * registro (una firma pendiente, un pedido) se sigue viendo, y un enlace
 * directo sigue abriendo.
 */
export function useCompanyModuleOff(module: CompanyModule): boolean {
    return useSession((s) => isCompanyModuleOff(s.memberships.find((m) => m.tenant_id === s.activeTenantId)?.modules_off ?? [], module));
}

/** Todos los apagados a la vez (para filtrar listas de cosas). */
export function useCompanyModulesOff(): (module: CompanyModule) => boolean {
    const raw = useSession((s) => s.memberships.find((m) => m.tenant_id === s.activeTenantId)?.modules_off);
    return useMemo(() => {
        const off = readModulesOff(raw ?? []);
        return (module) => isCompanyModuleOff(off, module);
    }, [raw]);
}

/** Lo mismo, fuera de React. */
export function companyModuleOff(module: CompanyModule): boolean {
    return isCompanyModuleOff(activeMembership()?.modules_off ?? [], module);
}
