import { createContext, useContext } from 'react';
import { FilterX, Inbox, SearchX, UserRound, type LucideIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState, NewRecordAction } from '@/components/ui/empty-state';
import { __ } from '@/lib/i18n';

import { recordsEmptyReason, recordsEmptyText } from './recordsEmptyReason';

/** Por qué puede estar vacía la vista y cómo salir de ahí (lo sabe la página). */
export interface RecordsEmptyInfo {
    search: string;
    /** Qué se puede escribir en el buscador de esta lista (y qué no mira). */
    searchHint: string;
    filtered: boolean;
    /** Quien mira sólo ve los registros que le tocan (`my_access.view`). */
    ownOnly: boolean;
    onClearSearch: () => void;
    onClearFilters: () => void;
    clearFiltersLabel: string;
}

const NOTHING: RecordsEmptyInfo = {
    search: '',
    searchHint: '',
    filtered: false,
    ownOnly: false,
    onClearSearch: () => undefined,
    onClearFilters: () => undefined,
    clearFiltersLabel: '',
};

export const RecordsEmptyContext = createContext<RecordsEmptyInfo>(NOTHING);

/**
 * v0.1.525 — La vista vacía de una lista (tabla, grupos, tarjetas, kanban):
 * dice qué pasa de verdad —no hay registros, nada coincide, o no hay ninguno a
 * tu alcance— y trae el botón para salir de ahí. Antes hablaba siempre de «los
 * filtros actuales», también en una lista recién creada.
 */
export function RecordsEmpty({
    icon = Inbox,
    onAddRecord,
    variant = 'bare',
}: {
    icon?: LucideIcon;
    onAddRecord?: () => void;
    variant?: 'card' | 'bare';
}): JSX.Element {
    const info = useContext(RecordsEmptyContext);
    const search = info.search.trim();
    const reason = recordsEmptyReason({ search, filtered: info.filtered, ownOnly: info.ownOnly });
    const text = recordsEmptyText(reason, search, info.searchHint);
    const searching = reason === 'search' || reason === 'search_filters';
    const filtering = reason === 'filters' || reason === 'search_filters';

    return (
        <div role="status" data-testid="imcrm-records-empty" data-reason={reason}>
            <EmptyState
                icon={searching ? SearchX : reason === 'filters' ? FilterX : reason === 'own' ? UserRound : icon}
                title={text.title}
                description={text.description}
                variant={variant}
                action={
                    searching || filtering ? (
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-justify-center imcrm-gap-2">
                            {searching && (
                                <Button type="button" size="sm" variant="outline" onClick={info.onClearSearch}>
                                    {__('Limpiar búsqueda')}
                                </Button>
                            )}
                            {filtering && (
                                <Button type="button" size="sm" variant="outline" onClick={info.onClearFilters}>
                                    {info.clearFiltersLabel}
                                </Button>
                            )}
                        </div>
                    ) : onAddRecord ? (
                        <NewRecordAction onClick={onAddRecord} label={__('Agregar registro')} />
                    ) : undefined
                }
            />
        </div>
    );
}
