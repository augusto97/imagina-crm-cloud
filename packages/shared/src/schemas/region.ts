/**
 * v0.1.525 — Moneda y país de una empresa según su zona horaria (Ajustes →
 * Empresa). Vivía en el importador de archivos del API; ahora la usan también
 * los campos nuevos de «Moneda», que nacían en dólares en una empresa de
 * Colombia.
 */
export interface RegionDefaults {
    currency: string;
    country: string;
}

const BY_ZONE: Record<string, RegionDefaults> = {
    'America/Bogota': { currency: 'COP', country: 'CO' },
    'America/Mexico_City': { currency: 'MXN', country: 'MX' },
    'America/Monterrey': { currency: 'MXN', country: 'MX' },
    'America/Tijuana': { currency: 'MXN', country: 'MX' },
    'America/Cancun': { currency: 'MXN', country: 'MX' },
    'America/Lima': { currency: 'PEN', country: 'PE' },
    'America/Santiago': { currency: 'CLP', country: 'CL' },
    'America/Argentina/Buenos_Aires': { currency: 'ARS', country: 'AR' },
    'America/Buenos_Aires': { currency: 'ARS', country: 'AR' },
    'America/Guayaquil': { currency: 'USD', country: 'EC' },
    'America/Panama': { currency: 'USD', country: 'PA' },
    'America/Caracas': { currency: 'USD', country: 'VE' },
    'America/Montevideo': { currency: 'UYU', country: 'UY' },
    'America/Asuncion': { currency: 'PYG', country: 'PY' },
    'America/La_Paz': { currency: 'BOB', country: 'BO' },
    'America/Costa_Rica': { currency: 'CRC', country: 'CR' },
    'America/Guatemala': { currency: 'GTQ', country: 'GT' },
    'America/El_Salvador': { currency: 'USD', country: 'SV' },
    'America/Tegucigalpa': { currency: 'HNL', country: 'HN' },
    'America/Managua': { currency: 'NIO', country: 'NI' },
    'America/Santo_Domingo': { currency: 'DOP', country: 'DO' },
    'America/Puerto_Rico': { currency: 'USD', country: 'PR' },
    'Europe/Madrid': { currency: 'EUR', country: 'ES' },
    'America/New_York': { currency: 'USD', country: 'US' },
    'America/Chicago': { currency: 'USD', country: 'US' },
    'America/Denver': { currency: 'USD', country: 'US' },
    'America/Los_Angeles': { currency: 'USD', country: 'US' },
    'America/Sao_Paulo': { currency: 'BRL', country: 'BR' },
};

/** `null` = zona sin elegir o que no está en la tabla. */
export function regionForTimeZone(timeZone: string | null | undefined): RegionDefaults | null {
    return (timeZone && BY_ZONE[timeZone]) || null;
}

/** Monedas que se escriben sin centavos. */
export const NO_CENTS_CURRENCIES: readonly string[] = ['COP', 'CLP', 'PYG'];

/** Con qué moneda (y decimales) nace un campo «Moneda» en una empresa con esa zona. */
export function currencyFieldDefaults(timeZone: string | null | undefined): { currency: string; precision?: number } {
    const currency = regionForTimeZone(timeZone)?.currency ?? 'USD';
    return NO_CENTS_CURRENCIES.includes(currency) ? { currency, precision: 0 } : { currency };
}
