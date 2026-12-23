import { Lock } from 'lucide-react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { __ } from '@/lib/i18n';

/**
 * v0.1.525 — La lista existe (el menú la nombra) pero quien mira no ve sus
 * registros. Antes decía «Esta lista todavía no tiene registros» y ofrecía
 * crear el primero, que el servidor rechazaba.
 */
export function NoListAccess({ listName }: { listName: string }): JSX.Element {
    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="no-list-access">
            <h1 className="imcrm-truncate imcrm-text-sm imcrm-font-semibold imcrm-tracking-tight">{listName}</h1>
            <EmptyState
                icon={Lock}
                title={__('No tienes acceso a los registros de esta lista')}
                description={__('Pídeselo a quien administra la empresa: en los permisos de la lista puede dártelo a ti, a tu equipo o a tu rol.')}
                action={
                    <Button asChild variant="outline" className="imcrm-min-h-10 md:imcrm-min-h-9">
                        <Link to="/lists">{__('Volver a Listas')}</Link>
                    </Button>
                }
            />
        </section>
    );
}
