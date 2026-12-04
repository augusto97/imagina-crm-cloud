import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AlertCircle, BarChart3, Copy, FileText, Lock, Plus, Users } from 'lucide-react';

import { ReportsIndex } from '@/admin/reports/ReportsIndex';
import { Badge } from '@/components/ui/badge';
import { ViewSwitch } from '@/components/ui/view-switch';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useDashboards, useDuplicateDashboard } from '@/hooks/useDashboards';
import { __, sprintf } from '@/lib/i18n';
import { CAP, useCan } from '@/lib/permissions';

import { DashboardCreateDialog } from './DashboardCreateDialog';
import { DashboardThumbnail } from './DashboardThumbnail';
import { isContentWidget } from '@/types/dashboard';
import { formatDate } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';

export function DashboardsIndexPage(): JSX.Element {
    const dashboards = useDashboards();
    const duplicate = useDuplicateDashboard();
    const toast = useToast();
    const [createOpen, setCreateOpen] = useState(false);
    // v0.1.464 (J1) — pestañas «Tableros» e «Informes» (`?tab=informes`).
    const [params, setParams] = useSearchParams();
    const tab: 'tableros' | 'informes' = params.get('tab') === 'informes' ? 'informes' : 'tableros';
    const setTab = (t: 'tableros' | 'informes'): void => {
        const p = new URLSearchParams(params);
        if (t === 'informes') p.set('tab', 'informes');
        else p.delete('tab');
        setParams(p, { replace: true });
    };
    const [reportCreateOpen, setReportCreateOpen] = useState(false);
    // v0.1.286 — crear y duplicar exigen `manage_dashboards` (un viewer o un
    // agente veía los botones y terminaba en 403).
    const canManage = useCan(CAP.MANAGE_DASHBOARDS);

    // v0.1.98 — duplicar dashboard completo (widgets con ids nuevos + settings).
    const handleDuplicate = async (e: React.MouseEvent, id: number): Promise<void> => {
        e.preventDefault();
        e.stopPropagation();
        const src = dashboards.data?.find((d) => d.id === id);
        if (!src) return;
        try {
            await duplicate.mutateAsync(src);
            toast.success(__('Tablero duplicado'));
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo duplicar'), err.message);
        }
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-6">
            <header className="imcrm-flex imcrm-flex-col imcrm-gap-3 sm:imcrm-flex-row sm:imcrm-items-start sm:imcrm-justify-between sm:imcrm-gap-4">
                <div className="imcrm-min-w-0">
                    <h1 className="imcrm-text-xl imcrm-font-semibold imcrm-tracking-tight">
                        {tab === 'informes' ? __('Informes') : __('Tableros')}
                    </h1>
                    <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground">
                        {tab === 'informes'
                            ? __('Documentos con indicadores, gráficos y tablas de varias listas: para leer, descargar en PDF o Excel y mandar por correo.')
                            : __('Indicadores y gráficos sobre tus listas. Comparte un tablero con tu equipo o créalo solo para ti.')}
                    </p>
                </div>
                {canManage && tab === 'tableros' && (
                    <Button className="imcrm-shrink-0 imcrm-gap-2 imcrm-self-start" onClick={() => setCreateOpen(true)} data-tour="dashboards-new">
                        <Plus className="imcrm-h-4 imcrm-w-4" />
                        {__('Nuevo tablero')}
                    </Button>
                )}
                {canManage && tab === 'informes' && (
                    <Button className="imcrm-shrink-0 imcrm-gap-2 imcrm-self-start" onClick={() => setReportCreateOpen(true)} data-tour="reports-new" data-testid="reports-new">
                        <Plus className="imcrm-h-4 imcrm-w-4" />
                        {__('Nuevo informe')}
                    </Button>
                )}
            </header>

            <div data-tour="dashboards-tabs">
                <ViewSwitch
                    label={__('Qué ver')}
                    value={tab}
                    onChange={setTab}
                    testId="dashboards-tabs"
                    options={[
                        { value: 'tableros', label: __('Tableros'), icon: BarChart3 },
                        { value: 'informes', label: __('Informes'), icon: FileText },
                    ]}
                />
            </div>

            {tab === 'informes' ? (
                <ReportsIndex canManage={canManage} createOpen={reportCreateOpen} onCreateOpenChange={setReportCreateOpen} />
            ) : (
            <>

            {dashboards.isError && (
                <div className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                    <AlertCircle className="imcrm-h-4 imcrm-w-4 imcrm-mt-0.5" />
                    <span>{(dashboards.error as Error).message}</span>
                </div>
            )}

            {dashboards.isLoading ? (
                <SkeletonGrid />
            ) : dashboards.data && dashboards.data.length > 0 ? (
                // v0.1.491 — más tableros por fila en pantallas anchas (antes siempre 3: tarjetas enormes).
                <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-4 sm:imcrm-grid-cols-2 lg:imcrm-grid-cols-3 xl:imcrm-grid-cols-4 2xl:imcrm-grid-cols-5">
                    {dashboards.data.map((d) => (
                        <Link
                            key={d.id}
                            to={`/dashboards/${d.id}`}
                            data-tour="dashboard-card"
                            className="imcrm-group imcrm-flex imcrm-flex-col imcrm-overflow-hidden imcrm-rounded-2xl imcrm-border imcrm-border-border/70 imcrm-bg-card imcrm-shadow-[0_1px_2px_rgba(16,24,40,0.04)] imcrm-transition-shadow hover:imcrm-shadow-imcrm-md"
                        >
                            {/* v0.1.481 (ADR-S116, fase 4) — una miniatura del tablero
                                (sus widgets en su lugar) para reconocerlo de un vistazo. */}
                            {/* v0.1.491 — un solo marco delgado (antes el de la tarjeta más el de la miniatura). */}
                            <div className="imcrm-border-b imcrm-border-border/60 imcrm-p-1.5">
                                <DashboardThumbnail widgets={d.widgets} />
                            </div>
                            <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1 imcrm-px-3.5 imcrm-pb-3 imcrm-pt-2.5">
                                <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-2">
                                    <h3 className="imcrm-min-w-0 imcrm-truncate imcrm-text-[14px] imcrm-font-semibold group-hover:imcrm-text-primary">{d.name}</h3>
                                    <span className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5">
                                        {canManage && (
                                            <button
                                                type="button"
                                                onClick={(e) => void handleDuplicate(e, d.id)}
                                                className="imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                                                aria-label={__('Duplicar tablero')}
                                                title={__('Duplicar tablero')}
                                            >
                                                <Copy className="imcrm-h-3.5 imcrm-w-3.5" />
                                            </button>
                                        )}
                                        {d.visibility !== 'workspace' ? (
                                            <Badge variant="outline" className="imcrm-gap-1">
                                                <Lock className="imcrm-h-3 imcrm-w-3" />
                                                {d.visibility === 'private' ? __('Sólo yo') : __('Roles')}
                                            </Badge>
                                        ) : d.user_id === null ? (
                                            <Badge variant="outline" className="imcrm-gap-1">
                                                <Users className="imcrm-h-3 imcrm-w-3" />
                                                {__('Compartido')}
                                            </Badge>
                                        ) : null}
                                    </span>
                                </div>
                                {d.description && <p className="imcrm-line-clamp-2 imcrm-text-[13px] imcrm-text-muted-foreground">{d.description}</p>}
                                <div className="imcrm-mt-auto imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-pt-1.5 imcrm-text-[11.5px] imcrm-text-muted-foreground">
                                    <span>
                                        {sprintf(
                                            /* translators: %d: number of widgets */
                                            __('%d widgets'),
                                            d.widgets.filter((w) => !isContentWidget(w.type)).length,
                                        )}
                                    </span>
                                    <span>
                                        {sprintf(
                                            /* translators: %s: date */
                                            __('Editado %s'),
                                            formatDate(parseUtcDate(d.updated_at)),
                                        )}
                                    </span>
                                </div>
                            </div>
                        </Link>
                    ))}
                </div>
            ) : (
                <DashboardsEmpty onCreate={canManage ? () => setCreateOpen(true) : undefined} />
            )}

            {canManage && <DashboardCreateDialog open={createOpen} onOpenChange={setCreateOpen} />}
            </>
            )}
        </div>
    );
}

function SkeletonGrid(): JSX.Element {
    return (
        <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-4 sm:imcrm-grid-cols-2 lg:imcrm-grid-cols-3 xl:imcrm-grid-cols-4 2xl:imcrm-grid-cols-5">
            {[0, 1, 2, 3].map((i) => (
                <div
                    key={i}
                    className="imcrm-h-32 imcrm-animate-pulse imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-muted/40"
                />
            ))}
        </div>
    );
}

function DashboardsEmpty({ onCreate }: { onCreate?: () => void }): JSX.Element {
    return (
        <EmptyState
            icon={BarChart3}
            title={__('Aún no hay tableros')}
            description={onCreate
                ? __('Crea un tablero con indicadores y gráficos sobre cualquiera de tus listas.')
                : __('Todavía no hay tableros compartidos contigo.')}
            action={onCreate ? (
                <Button onClick={onCreate} className="imcrm-gap-2">
                    <Plus className="imcrm-h-4 imcrm-w-4" />
                    {__('Crear tablero')}
                </Button>
            ) : undefined}
        />
    );
}
