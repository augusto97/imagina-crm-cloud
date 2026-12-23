import { Check, Link2, Loader2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useUpdateDashboard } from '@/hooks/useDashboards';
import { copyText } from '@/lib/copyText';
import { __ } from '@/lib/i18n';
import type { DashboardEntity } from '@/types/dashboard';

import { DashboardVisibilityFields } from './DashboardVisibilityFields';

/**
 * v0.1.525 — «Tu equipo»: quién de la empresa ve el tablero y el enlace para
 * mandárselo. Antes «Compartir» sólo ofrecía lo de afuera (enlace público o
 * correo) y lo del equipo estaba escondido en la configuración.
 */
export function TeamSharePanel({ dashboard, canEdit }: { dashboard: DashboardEntity; canEdit: boolean }): JSX.Element {
    const update = useUpdateDashboard(dashboard.id);
    const toast = useToast();
    const [copied, setCopied] = useState(false);
    const visibility = dashboard.visibility ?? 'workspace';
    const roles = dashboard.allowed_roles ?? [];
    const save = (patch: Parameters<typeof update.mutate>[0]): void =>
        update.mutate(patch, { onError: (err) => toast.error(__('No se pudo guardar'), err instanceof Error ? err.message : undefined) });
    const url = `${window.location.origin}${window.location.pathname}#/dashboards/${dashboard.id}`;
    const copy = async (): Promise<void> => {
        try {
            await copyText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error(__('No se pudo copiar'), url);
        }
    };
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-5" data-testid="imcrm-share-team">
            {canEdit && <DashboardVisibilityFields
                idPrefix="share"
                visibility={visibility}
                allowedRoles={roles}
                onVisibilityChange={(next) => save({ visibility: next, allowed_roles: next === 'roles' ? roles : [] })}
                onAllowedRolesChange={(next) => save({ visibility: 'roles', allowed_roles: next })}
            />}
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <span className="imcrm-text-sm imcrm-font-medium">{__('Enlace para tu equipo')}</span>
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                    <Button type="button" variant="outline" size="sm" className="imcrm-gap-1.5" onClick={() => void copy()} data-testid="imcrm-share-team-copy">
                        {copied ? <Check className="imcrm-h-4 imcrm-w-4" aria-hidden /> : <Link2 className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                        {copied ? __('Enlace copiado') : __('Copiar enlace')}
                    </Button>
                    {update.isPending && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin imcrm-text-muted-foreground" aria-label={__('Guardando')} />}
                </div>
                <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground">
                    {visibility === 'private'
                        ? __('Ahora sólo lo ves tú y los administradores: elige arriba quién más.')
                        : __('Se abre con su cuenta, y cada persona ve sólo los datos a los que tiene acceso.')}
                </p>
            </div>
        </div>
    );
}
