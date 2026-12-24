import { describe, expect, it } from 'vitest';

import {
    COMPANY_MODULE_CATALOG,
    COMPANY_MODULE_GROUPS,
    COMPANY_MODULES,
    companyModuleKeepsLabel,
    companyModulesSchema,
    companyModuleUsageLabel,
    isCompanyModuleOff,
    readModulesOff,
    unusedCompanyModules,
    updateCompanyModulesSchema,
} from './company-modules';

describe('módulos de la empresa (v0.1.529)', () => {
    it('cada módulo tiene su ficha, en el mismo orden y en un grupo que existe', () => {
        expect(COMPANY_MODULE_CATALOG.map((m) => m.key)).toEqual([...COMPANY_MODULES]);
        const groups = new Set(COMPANY_MODULE_GROUPS.map((g) => g.id));
        for (const m of COMPANY_MODULE_CATALOG) {
            expect(groups.has(m.group)).toBe(true);
            expect(m.label && m.description && m.where).toBeTruthy();
        }
    });

    it('lee lo guardado sin confiar: lo raro y lo repetido no pasa', () => {
        expect(readModulesOff(null)).toEqual([]);
        expect(readModulesOff({ shop: true })).toEqual([]);
        expect(readModulesOff(['shop', 'nada', 3, 'shop', 'forms'])).toEqual(['forms', 'shop']);
    });

    it('sin inteligencia artificial tampoco hay agentes; al revés no', () => {
        expect(isCompanyModuleOff(['ai'], 'agents')).toBe(true);
        expect(isCompanyModuleOff(['agents'], 'ai')).toBe(false);
        expect(isCompanyModuleOff([], 'shop')).toBe(false);
    });

    it('sólo se guardan módulos que existen', () => {
        expect(updateCompanyModulesSchema.safeParse({ off: ['shop', 'agents'] }).success).toBe(true);
        expect(updateCompanyModulesSchema.safeParse({ off: ['tienda'] }).success).toBe(false);
        expect(updateCompanyModulesSchema.safeParse({ off: [], otra: 1 }).success).toBe(false);
    });

    it('la respuesta acepta que un módulo no se cuente', () => {
        expect(companyModulesSchema.parse({ off: ['ai'], usage: { shop: 1 } })).toEqual({ off: ['ai'], usage: { shop: 1 } });
    });

    it('dice cuánto hay en uso', () => {
        const forms = COMPANY_MODULE_CATALOG.find((m) => m.key === 'forms')!;
        expect(companyModuleUsageLabel(forms, 1)).toBe('1 formulario publicado');
        expect(companyModuleUsageLabel(forms, 3)).toBe('3 formularios publicados');
        expect(companyModuleUsageLabel(forms, 0)).toBeNull();
        expect(companyModuleKeepsLabel(forms, 1)).toBe('Sigue recibiendo respuestas hasta que lo despubliques.');
        expect(companyModuleKeepsLabel(forms, 3)).toBe('Siguen recibiendo respuestas hasta que los despubliques.');
        expect(companyModuleKeepsLabel(forms, 0)).toBeNull();
        expect(companyModuleUsageLabel(COMPANY_MODULE_CATALOG.find((m) => m.key === 'ai')!, 5)).toBeNull();
    });

    it('«Dejar sólo lo que usamos» propone lo que está en cero, nunca la IA', () => {
        const usage = { dashboards: 2, automations: 1, documents: 0, signatures: 0, approvals: 0, forms: 1, booking: 0, shop: 0, portal: 1, widgets: 0, helpdesk: 0, agents: 0 };
        expect(unusedCompanyModules({ off: ['shop'], usage })).toEqual(['documents', 'signatures', 'approvals', 'booking', 'widgets', 'helpdesk', 'agents']);
        expect(unusedCompanyModules({ off: ['ai'], usage })).not.toContain('agents');
    });
});
