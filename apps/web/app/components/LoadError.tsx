import type { ReactNode } from 'react';
import { ArrowLeft, CloudOff, FileQuestion, Loader2, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { __ } from '@/lib/i18n';
import { isGoneError } from '@/lib/queryState';

/** Lo que se usa de una consulta de TanStack Query. */
interface FailedQuery {
    error: unknown;
    isFetching: boolean;
    refetch: () => unknown;
}

/**
 * Algo no cargó. Distingue «no existe» de «no se pudo cargar»: antes, con el
 * servidor reiniciándose, una lista de siempre decía «Lista no encontrada», y
 * en ningún lado había cómo volver a intentar.
 */
export function LoadError({
    query,
    title,
    goneTitle,
    back,
    variant = 'card',
}: {
    query: FailedQuery;
    title: string;
    goneTitle?: string;
    back?: { to: string; label: string };
    variant?: 'card' | 'bare';
}): JSX.Element {
    const gone = goneTitle !== undefined && (query.error === null || isGoneError(query.error));
    const message = query.error instanceof Error ? query.error.message : undefined;
    const actions: ReactNode[] = [];
    if (!gone) {
        actions.push(
            <Button key="retry" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
                {query.isFetching && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />}
                {__('Reintentar')}
            </Button>,
        );
    }
    if (back) {
        actions.push(
            <Button key="back" asChild variant="ghost" size="sm" className="imcrm-gap-1.5">
                <Link to={back.to}>
                    <ArrowLeft className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {back.label}
                </Link>
            </Button>,
        );
    }
    return (
        <div role="alert" data-testid="load-error">
            <EmptyState
                icon={gone ? FileQuestion : CloudOff}
                title={gone ? goneTitle : title}
                description={gone ? __('Puede que se haya borrado o que ya no tengas acceso.') : message}
                variant={variant}
                action={actions.length > 0 ? <div className="imcrm-flex imcrm-flex-wrap imcrm-justify-center imcrm-gap-2">{actions}</div> : undefined}
            />
        </div>
    );
}

/**
 * v0.1.525 — Falló un refresco de fondo y lo que se ve es lo último que llegó:
 * se dice, sin quitarlo de la pantalla. Se va solo cuando el reintento
 * (automático, ver `watchConnection`) sale bien.
 */
export function StaleNotice({ query }: { query: FailedQuery & { isError: boolean; data: unknown } }): JSX.Element | null {
    if (!query.isError || query.data === undefined) return null;
    return (
        <div
            role="status"
            data-testid="stale-notice"
            className="imcrm-mb-2 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1 imcrm-rounded-lg imcrm-border imcrm-border-warning/40 imcrm-bg-warning/10 imcrm-px-3 imcrm-py-1.5 imcrm-text-sm"
        >
            <TriangleAlert className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-warning" aria-hidden />
            <span className="imcrm-min-w-0 imcrm-flex-1">{__('No se pudo actualizar. Estás viendo lo último que se cargó.')}</span>
            <Button variant="outline" size="sm" className="imcrm-gap-1.5 max-sm:imcrm-h-10" disabled={query.isFetching} onClick={() => void query.refetch()}>
                {query.isFetching && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />}
                {__('Reintentar')}
            </Button>
        </div>
    );
}
