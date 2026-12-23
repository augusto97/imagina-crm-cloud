import { zonedToday } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';
import { quotedList, searchExamples } from '@/lib/searchExamples';
import { getTenantTimeZone } from '@/lib/tenantFormat';

/** Por qué una vista de registros no muestra nada. */
export type RecordsEmptyReason = 'search' | 'filters' | 'search_filters' | 'own' | 'none';

export function recordsEmptyReason(o: { search: string; filtered: boolean; ownOnly: boolean }): RecordsEmptyReason {
    const searching = o.search.trim() !== '';
    if (searching) return o.filtered ? 'search_filters' : 'search';
    if (o.filtered) return 'filters';
    return o.ownOnly ? 'own' : 'none';
}

type HintField = Parameters<typeof searchExamples>[0][number] & { label?: string };

/** Qué se puede escribir en el buscador de una lista, con ejemplos suyos: se lee al entrar. */
export function searchHintFor(fields: readonly HintField[], now: Date = new Date()): string {
    const examples = searchExamples(fields, zonedToday(getTenantTimeZone() ?? 'UTC', now));
    const see = examples.length > 0
        ? sprintf(__('Busca por un nombre, un texto, %s.'), quotedList(examples))
        : __('Busca por un nombre, un correo o parte de un texto.');
    return `${see} ${__('Con varias palabras, se buscan todas.')}`;
}

/**
 * Cuando no encontró nada: además, lo que se ve en la tabla y el buscador no
 * mira (los registros vinculados son de otra lista) y por dónde sí se llega.
 */
export function searchMissHint(fields: readonly HintField[], now: Date = new Date()): string {
    const linked = fields.filter((f) => f.type === 'relation' && f.label).map((f) => `«${f.label}»`);
    if (linked.length === 0) return searchHintFor(fields, now);
    return `${searchHintFor(fields, now)} ${sprintf(__('Lo vinculado de otra lista (%s) se busca con Filtrar.'), linked.slice(0, 3).join(', '))}`;
}

export function recordsEmptyText(reason: RecordsEmptyReason, search: string, searchHint = ''): { title: string; description: string } {
    switch (reason) {
        case 'search':
            return { title: sprintf(__('Nada coincide con «%s»'), search), description: searchHint };
        case 'search_filters':
            return {
                title: sprintf(__('Nada coincide con «%s» y los filtros'), search),
                description: searchHint,
            };
        case 'filters':
            return {
                title: __('Ningún registro coincide con los filtros'),
                description: __('Cambia los filtros de esta vista o quítalos para ver el resto.'),
            };
        case 'own':
            return {
                title: __('No tienes registros a tu alcance'),
                description: __('En esta lista sólo ves los que creas tú o te asignan. Cuando haya uno, aparece aquí.'),
            };
        case 'none':
            return {
                title: __('Todavía no hay registros'),
                description: __('Los registros que se agreguen a esta lista aparecen aquí.'),
            };
    }
}
