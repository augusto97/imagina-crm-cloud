import { regionForTimeZone, type FileImportPlan, type FileImportSheetProfile } from '@imagina-base/shared';

/**
 * v0.1.339 (ADR-S88) — Lo que queda en Redis entre analizar y crear (2 h): el
 * perfil de cada hoja, el borrador y una huella del texto de cada hoja. El
 * archivo NO se guarda: al crear, el navegador lo vuelve a mandar y la huella
 * confirma que es el mismo que se revisó.
 */
export interface StoredAnalysis {
    id: string;
    file_name: string;
    source: 'csv' | 'xlsx';
    /** sha256 del texto de cada hoja. */
    hashes: string[];
    sheets: FileImportSheetProfile[];
    /** El borrador de las reglas (la IA guarda el suyo aparte). */
    plan: FileImportPlan;
    defaults: { currency: string; country: string };
    applied: { at: number; lists: number[] } | null;
}

export function analysisKey(tenantId: number, userId: number, id: string): string {
    return `fileimport:a:${tenantId}:${userId}:${id}`;
}

/** Moneda y país por defecto según la zona horaria de la empresa (sin zona: Colombia). */
export function defaultsForTimeZone(timeZone: string | null): { currency: string; country: string } {
    return regionForTimeZone(timeZone) ?? { currency: 'COP', country: 'CO' };
}
