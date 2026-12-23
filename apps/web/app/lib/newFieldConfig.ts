import { COUNTRY_DIAL_CODES, currencyFieldDefaults, regionForTimeZone } from '@imagina-base/shared';

import { browserTimeZone, getTenantTimeZone } from '@/lib/tenantFormat';

/**
 * v0.1.525 — Con qué configuración nace un campo según DÓNDE está la empresa
 * (su zona horaria; si no la eligió, la del navegador). Una columna de moneda
 * nacía en dólares en una empresa de Colombia, y una de teléfono mostraba un
 * país que no quedaba guardado.
 */
export function newFieldConfig(type: string): Record<string, unknown> {
    if (type === 'currency') return companyCurrency();
    if (type === 'phone') return { default_country: companyCountry() };
    return {};
}

/** Moneda de la empresa, con sus decimales si no usa centavos. */
export function companyCurrency(): { currency: string; precision?: number } {
    return currencyFieldDefaults(getTenantTimeZone() ?? browserTimeZone());
}

/** País de la empresa; si no se sabe, la región del navegador (`es-CO` → `CO`) y, por último, EE. UU. */
export function companyCountry(): string {
    const known = regionForTimeZone(getTenantTimeZone() ?? browserTimeZone())?.country;
    if (known !== undefined) return known;
    try {
        const region = (navigator.language || '').split('-').slice(1).pop()?.toUpperCase() ?? '';
        if (COUNTRY_DIAL_CODES.some((c) => c.iso2 === region)) return region;
    } catch {
        // Sin `navigator` (pruebas): el último recurso.
    }
    return 'US';
}
