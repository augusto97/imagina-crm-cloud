import { Navigate, useParams } from 'react-router';
import { Loader2 } from 'lucide-react';

import { useDashboards } from '@/hooks/useDashboards';

/**
 * v0.1.492 (ADR-S118) — Los informes se retiraron: cada uno es hoy un tablero
 * (con `settings.from_report_id`). Un enlace viejo (`/reports/:id`, el de un
 * correo de envío programado o un favorito) lleva a ese tablero; si no se
 * encuentra, a la pantalla de tableros.
 */
export function ReportRedirect(): JSX.Element {
    const { reportId } = useParams();
    const dashboards = useDashboards();
    if (dashboards.isLoading) {
        return (
            <div className="imcrm-flex imcrm-justify-center imcrm-py-16">
                <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
            </div>
        );
    }
    const id = Number(reportId);
    const target = Number.isFinite(id)
        ? dashboards.data?.find((d) => (d.settings as { from_report_id?: unknown } | undefined)?.from_report_id === id)
        : undefined;
    return <Navigate to={target ? `/dashboards/${target.id}` : '/dashboards'} replace />;
}
