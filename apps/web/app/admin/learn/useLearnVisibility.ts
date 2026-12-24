import { useCallback } from 'react';

import type { CompanyModule } from '@imagina-base/shared';

import { useIsSuperadmin } from '@/hooks/usePlatform';
import { useCompanyModulesOff } from '@/lib/companyModules';

import type { LearnArticleMeta, LearnModuleMeta } from './content/types';

/** v0.1.529 (ADR-S134) — De qué módulo de la empresa habla cada tema del manual. */
export const LEARN_TOPIC_MODULE: Record<string, CompanyModule> = {
    'agenda-citas': 'booking',
    aprobaciones: 'approvals',
    automatizaciones: 'automations',
    'documentos-pdf': 'documents',
    formularios: 'forms',
    'inteligencia-artificial': 'ai',
    'mesa-de-ayuda': 'helpdesk',
    'portal-clientes': 'portal',
    tableros: 'dashboards',
    'tienda-online': 'shop',
};

/**
 * Qué módulos y artículos ve esta persona (lo del operador, sólo el superadmin).
 * Un tema de algo que la empresa no usa no se ofrece en el índice, pero sus
 * artículos se siguen encontrando al buscar y abriendo por su enlace.
 */
export function useLearnVisibility(): (m: LearnModuleMeta, a?: LearnArticleMeta) => boolean {
    const isSuperadmin = useIsSuperadmin();
    const moduleOff = useCompanyModulesOff();
    return useCallback(
        (m: LearnModuleMeta, a?: LearnArticleMeta) => {
            if (m.operatorOnly && !isSuperadmin) return false;
            if (a?.operatorOnly && !isSuperadmin) return false;
            const mod = LEARN_TOPIC_MODULE[m.id];
            if (a === undefined && mod !== undefined && moduleOff(mod)) return false;
            return true;
        },
        [isSuperadmin, moduleOff],
    );
}
