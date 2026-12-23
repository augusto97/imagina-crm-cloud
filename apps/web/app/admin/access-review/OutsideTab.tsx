import { Link } from 'react-router';
import { ArrowUpRight, ShieldCheck, TriangleAlert } from 'lucide-react';
import { ACCESS_OUTSIDE_LABELS, type AccessOutsideItem } from '@imagina-base/shared';

import { relativeTime } from '@/admin/activity/activityText';
import { LoadError } from '@/components/LoadError';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useAccessOutside, useRevokeAccessToken } from '@/hooks/useAccessReview';
import { __, _n, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatDate, formatDateStr, formatNumber } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';

/** Campos que se nombran antes de «y N más». */
const FIELDS_SHOWN = 8;

/**
 * «Hacia afuera»: lo que responde a alguien sin cuenta y los programas que
 * entran con el acceso de una persona. Cada cosa se apaga en su ajuste; los
 * tokens y las apps conectadas se anulan aquí mismo.
 */
export function OutsideTab(): JSX.Element {
    const outside = useAccessOutside();
    if (loadFailed(outside)) return <LoadError query={outside} title={__('No se pudo cargar lo que está abierto hacia afuera')} />;
    if (!outside.data) return <div className="imcrm-h-56 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />;
    const { groups } = outside.data;
    if (groups.length === 0) {
        return <EmptyState icon={ShieldCheck} title={__('Nada abierto hacia afuera')} description={__('No hay listas públicas, formularios, tiendas, tokens ni webhooks encendidos: sólo entra quien tiene cuenta.')} />;
    }
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-6" data-testid="access-outside" data-tour="access-outside">
            {groups.map((g) => (
                <section key={g.kind} aria-labelledby={`outside-${g.kind}`}>
                    <h2 id={`outside-${g.kind}`} className="imcrm-text-sm imcrm-font-semibold">
                        {__(ACCESS_OUTSIDE_LABELS[g.kind].title)} <span className="imcrm-font-normal imcrm-tabular-nums imcrm-text-muted-foreground">{g.total}</span>
                    </h2>
                    <p className="imcrm-mb-2 imcrm-text-xs imcrm-text-muted-foreground">{__(ACCESS_OUTSIDE_LABELS[g.kind].help)}</p>
                    <ul className="imcrm-divide-y imcrm-divide-border imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card">
                        {g.items.map((i) => (
                            <OutsideRow key={i.id} item={i} />
                        ))}
                    </ul>
                    {g.total > g.items.length && <p className="imcrm-mt-1.5 imcrm-text-xs imcrm-text-muted-foreground">{sprintf(__('Se muestran los %1$d más nuevos de %2$d. En la descarga van todos.'), g.items.length, g.total)}</p>}
                </section>
            ))}
        </div>
    );
}

function OutsideRow({ item: i }: { item: AccessOutsideItem }): JSX.Element {
    const revoke = useRevokeAccessToken();
    const confirm = useConfirm();
    const toast = useToast();
    const remove = async (): Promise<void> => {
        const ok = await confirm({
            title: sprintf(i.kind === 'app' ? __('¿Desconectar «%s»?') : __('¿Anular el token «%s»?'), i.name),
            description: __('El programa que lo usa deja de entrar al instante. No se puede deshacer: para volver a conectarlo hay que crear uno nuevo.'),
            confirmLabel: i.kind === 'app' ? __('Desconectar') : __('Anular'),
            destructive: true,
        });
        if (!ok) return;
        try {
            await revoke.mutateAsync(i.id);
            toast.success(i.kind === 'app' ? __('Se desconectó.') : __('Se anuló el token.'));
        } catch (err) {
            toast.error(__('No se pudo anular.'), err instanceof Error ? err.message : undefined);
        }
    };
    const facts = [
        ...(i.records !== null ? [sprintf(_n('%s registro', '%s registros', i.records), formatNumber(i.records))] : []),
        ...(i.last_used_at ? [sprintf(__('Último uso %s'), relativeTime(i.last_used_at))] : []),
        ...(i.expires_at && i.state === 'open' ? [sprintf(__('Vence el %s'), i.expires_at.length === 10 ? formatDateStr(i.expires_at) : formatDate(parseUtcDate(i.expires_at)))] : []),
        ...(i.hint ? [sprintf(__('Termina en …%s'), i.hint)] : []),
    ];
    const action = 'imcrm-h-8 imcrm-gap-1 imcrm-px-2 max-sm:-imcrm-ml-2 max-sm:imcrm-h-10';
    return (
        <li className="imcrm-flex imcrm-flex-wrap imcrm-items-start imcrm-gap-x-3 imcrm-gap-y-1 imcrm-px-4 imcrm-py-3" data-testid="access-outside-item" data-kind={i.kind}>
            <div className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-60">
                <p className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-font-medium">
                    <span className="imcrm-min-w-0 imcrm-break-words">{i.name}</span>
                    {i.state !== 'open' && <Badge variant="secondary">{i.state === 'expired' ? __('Vencido') : __('No abre')}</Badge>}
                </p>
                <p className="imcrm-break-words imcrm-text-xs imcrm-text-muted-foreground">{i.detail}</p>
                {i.state_note && <p className="imcrm-text-xs imcrm-text-muted-foreground">{i.state_note}</p>}
                {i.fields.length > 0 && (
                    <p className="imcrm-mt-1 imcrm-break-words imcrm-text-xs">
                        <span className="imcrm-text-muted-foreground">{FIELDS_LABEL[i.kind] ?? __('Muestra:')}</span> {i.fields.slice(0, FIELDS_SHOWN).join(', ')}
                        {i.fields.length > FIELDS_SHOWN && ` ${sprintf(__('y %d más'), i.fields.length - FIELDS_SHOWN)}`}
                    </p>
                )}
                {facts.length > 0 && <p className="imcrm-mt-1 imcrm-text-xs imcrm-tabular-nums imcrm-text-muted-foreground">{facts.join(' · ')}</p>}
                {i.warning && (
                    <p className="imcrm-mt-1 imcrm-flex imcrm-items-start imcrm-gap-1.5 imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]">
                        <TriangleAlert className="imcrm-mt-px imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                        {i.warning}
                    </p>
                )}
            </div>
            {i.href && (
                <Button asChild variant="ghost" size="sm" className={action}>
                    <Link to={i.href} aria-label={sprintf(__('Abrir el ajuste de «%s»'), i.name)}>
                        {__('Abrir ajuste')}
                        <ArrowUpRight className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    </Link>
                </Button>
            )}
            {i.revocable && (
                <Button variant="ghost" size="sm" className={`${action} imcrm-text-[hsl(var(--imcrm-destructive-ink))]`} disabled={revoke.isPending} onClick={() => void remove()} data-testid="access-revoke">
                    {i.kind === 'app' ? __('Desconectar') : __('Anular')}
                </Button>
            )}
        </li>
    );
}

const FIELDS_LABEL: Partial<Record<AccessOutsideItem['kind'], string>> = {
    form: __('Pregunta:'),
    webhook: __('Avisa cuando:'),
};
