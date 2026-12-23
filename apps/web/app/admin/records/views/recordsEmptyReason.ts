import { __, sprintf } from '@/lib/i18n';

/** Por qué una vista de registros no muestra nada. */
export type RecordsEmptyReason = 'search' | 'filters' | 'search_filters' | 'own' | 'none';

export function recordsEmptyReason(o: { search: string; filtered: boolean; ownOnly: boolean }): RecordsEmptyReason {
    const searching = o.search.trim() !== '';
    if (searching) return o.filtered ? 'search_filters' : 'search';
    if (o.filtered) return 'filters';
    return o.ownOnly ? 'own' : 'none';
}

/** Qué mira la búsqueda: se dice cuando no encontró nada (y en el buscador). */
export function searchScopeHint(): string {
    return __('Busca en los textos, correos, teléfonos y enlaces. Las opciones, los números y las fechas se buscan con «Filtrar».');
}

export function recordsEmptyText(reason: RecordsEmptyReason, search: string): { title: string; description: string } {
    switch (reason) {
        case 'search':
            return { title: sprintf(__('Nada coincide con «%s»'), search), description: searchScopeHint() };
        case 'search_filters':
            return {
                title: sprintf(__('Nada coincide con «%s» y los filtros'), search),
                description: searchScopeHint(),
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
