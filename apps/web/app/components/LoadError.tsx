import type { ReactNode } from 'react';
import { ArrowLeft, CloudOff, FileQuestion, Loader2 } from 'lucide-react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { __ } from '@/lib/i18n';

/** Lo que se usa de una consulta de TanStack Query. */
interface FailedQuery {
    error: unknown;
    isFetching: boolean;
    refetch: () => unknown;
}

/** ¿El servidor dijo que eso no existe (o que ya no es tuyo)? Reintentar no sirve. */
export function isGoneError(error: unknown): boolean {
    const status = (error as { status?: unknown } | null | undefined)?.status;
    return status === 404 || status === 403 || status === 410;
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
