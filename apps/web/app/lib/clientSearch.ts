import {
    matchesSearchPlan,
    parseSearch,
    planSearch,
    searchNeedsNames,
    type SearchFormat,
    type SearchNames,
    type SearchPart,
} from '@imagina-base/shared';

import { getTenantFormat, getTenantTimeZone } from '@/lib/tenantFormat';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

/**
 * Búsqueda en el navegador de las listas chicas (las que ya se cargaron
 * enteras): filtrar en memoria es ~1-5 ms contra una ida al servidor.
 *
 * Es la MISMA regla que el servidor porque es el mismo código: shared entiende
 * lo escrito (`parseSearch`), lo cruza con los campos (`planSearch`) y aquí se
 * evalúa en memoria lo que allá se vuelve SQL.
 */

/** Cómo escribe la empresa los números y las fechas, para leer la búsqueda. */
export function tenantSearchFormat(): Required<SearchFormat> {
    const f = getTenantFormat();
    return { numberFormat: f.number_format, dateFormat: f.date_format, timeZone: getTenantTimeZone() ?? 'UTC' };
}

/**
 * ¿Se puede buscar esta tanda en el navegador? Sólo si está todo lo que la
 * búsqueda mira. Va al servidor si:
 *  - algún registro tiene descripción (v0.1.188): el documento no viaja en el
 *    listado (a propósito, pesa);
 *  - algún registro tiene vinculados: de ellos sólo viaja el número, y se busca
 *    por su título y por los campos traídos de la otra lista.
 */
export function canSearchClientSide(
    records: ReadonlyArray<Pick<RecordEntity, 'has_description' | 'relations' | 'fields'>>,
    fields: ReadonlyArray<Pick<FieldEntity, 'slug' | 'type'>>,
): boolean {
    const lookups = fields.filter((f) => f.type === 'lookup').map((f) => f.slug);
    return records.every(
        (r) =>
            r.has_description !== true &&
            Object.values(r.relations ?? {}).every((ids) => ids.length === 0) &&
            lookups.every((slug) => {
                const v = r.fields[slug];
                return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
            }),
    );
}

/** Personas que hay en los registros cargados (para saber sus nombres antes de buscar por ellos). */
export function peopleIn(records: readonly RecordEntity[], fields: readonly FieldEntity[]): number[] {
    const slugs = fields.filter((f) => f.type === 'user' || f.type === 'created_by' || f.type === 'updated_by').map((f) => f.slug);
    const ids = new Set<number>();
    for (const r of records) {
        for (const slug of slugs) {
            const id = Number(r.fields[slug]);
            if (Number.isInteger(id) && id > 0) ids.add(id);
        }
    }
    return [...ids];
}

export function readSearch(query: string): SearchPart[] {
    return parseSearch(query, tenantSearchFormat());
}

/** ¿Esta búsqueda necesita los nombres de las personas o de los equipos? */
export function searchNames(query: string, fields: readonly FieldEntity[]): { users: boolean; teams: boolean } {
    return searchNeedsNames(readSearch(query), fields);
}

/**
 * Filtra `records` que coincidan con `query`. Devuelve la misma referencia
 * si no hay nada que buscar (zero allocation hot path).
 */
export function clientSideSearch(
    records: RecordEntity[],
    query: string,
    fields: FieldEntity[],
    names: SearchNames = {},
): RecordEntity[] {
    const parts = readSearch(query);
    if (parts.length === 0) return records;
    const plan = planSearch(parts, fields, { names, timeZone: tenantSearchFormat().timeZone });
    const slugs = new Map(fields.map((f) => [f.id, f.slug]));
    return records.filter((r) => matchesSearchPlan(plan, { id: r.id, value: (id) => r.fields[slugs.get(id) ?? ''] }));
}
