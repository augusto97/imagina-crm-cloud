import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Check, Loader2, Rocket, X } from 'lucide-react';
import {
    PERIOD_MONTHS,
    PLAN_LIMIT_LABELS,
    PLAN_MODULE_CATALOG,
    plansUnlocking,
    type PaymentProvider,
    type PlanPrice,
    type UpgradeRequestResult,
} from '@imagina-base/shared';

import { api as cloud, useSession } from '@/cloud/session';
import { PROVIDER_LABELS, money, priceFor, providerCurrency } from '@/cloud/components/billingFormat';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { CloudApiError } from '@/lib/cloud/client';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { UpgradeWant } from './upgradeStore';

const NUM = new Intl.NumberFormat('es-CO');

/** «Hasta 10 usuarios · 20.000 registros» (null = sin tope). */
function limitsLine(p: PlanPrice): string {
    const users = p.max_users === undefined ? null : p.max_users === null ? __('usuarios sin tope') : sprintf(__('hasta %s usuarios'), NUM.format(p.max_users));
    const recs = p.max_records === undefined ? null : p.max_records === null ? __('registros sin tope') : sprintf(__('%s registros'), NUM.format(p.max_records));
    const line = [users, recs].filter(Boolean).join(' · ');
    return line ? line.charAt(0).toUpperCase() + line.slice(1) : '';
}

/**
 * v0.1.505 (I13) — «Mejorar plan» EN EL MOMENTO: se abre donde la persona
 * chocó con un módulo o un límite. El admin ve los planes que lo desbloquean
 * (del más barato), el precio y paga ahí mismo con el medio que ya existe; los
 * demás se lo piden al administrador con un clic (le llega un aviso).
 */
export function UpgradeDialog({
    open,
    want,
    onOpenChange,
}: {
    open: boolean;
    want: UpgradeWant;
    onOpenChange: (open: boolean) => void;
}): JSX.Element {
    const isAdmin = useSession((s) => s.memberships.find((m) => m.tenant_id === s.activeTenantId)?.role === 'admin');
    const info = want.module ? PLAN_MODULE_CATALOG.find((m) => m.key === want.module) : undefined;
    const title = info
        ? sprintf(__('Desbloquea «%s»'), info.label)
        : want.limit
          ? sprintf(__('Consigue %s'), __(PLAN_LIMIT_LABELS[want.limit]))
          : __('Mejora tu plan');
    const lead = info
        ? `${info.description} ${__('Tu plan actual no lo incluye.')}`
        : want.limit
          ? __('Llegaste al límite de tu plan. Lo que ya tienes sigue intacto: sólo falta espacio para seguir creciendo.')
          : __('Elige el plan que necesitas y págalo en el momento.');

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-bg-black/40" />
                <Dialog.Content
                    data-testid="upgrade-dialog"
                    className="imcrm-fixed imcrm-left-1/2 imcrm-top-[8vh] imcrm-z-50 imcrm-max-h-[84vh] imcrm-w-[calc(100%-1.5rem)] imcrm-max-w-lg imcrm--translate-x-1/2 imcrm-overflow-y-auto imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-5 imcrm-shadow-imcrm-lg"
                >
                    <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                        <span className="imcrm-flex imcrm-h-10 imcrm-w-10 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-primary/10 imcrm-text-primary">
                            <Rocket className="imcrm-h-5 imcrm-w-5" aria-hidden />
                        </span>
                        <div className="imcrm-min-w-0 imcrm-flex-1">
                            <Dialog.Title className="imcrm-text-base imcrm-font-semibold">{title}</Dialog.Title>
                            <Dialog.Description className="imcrm-mt-0.5 imcrm-text-sm imcrm-text-muted-foreground">{lead}</Dialog.Description>
                        </div>
                        <Dialog.Close
                            aria-label={__('Cerrar')}
                            className="imcrm-inline-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground"
                        >
                            <X className="imcrm-h-4 imcrm-w-4" />
                        </Dialog.Close>
                    </div>
                    <div className="imcrm-mt-4">
                        {isAdmin ? <AdminUpgrade want={want} onDone={() => onOpenChange(false)} /> : <AskAdmin want={want} />}
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

function AdminUpgrade({ want, onDone }: { want: UpgradeWant; onDone: () => void }): JSX.Element {
    const tenantId = useSession((s) => s.activeTenantId);
    // Las mismas claves que el panel de Suscripción: lo que uno cargó, el otro lo reutiliza.
    const cfg = useQuery({ queryKey: ['payments-config', tenantId], queryFn: () => cloud.paymentsConfig() });
    const sub = useQuery({ queryKey: ['billing-subscription', tenantId], queryFn: () => cloud.subscriptionInfo() });
    const options = useMemo(
        () => (cfg.data && sub.data ? plansUnlocking(cfg.data.plans, want, sub.data.plan) : []),
        [cfg.data, sub.data, want],
    );
    const [picked, setPicked] = useState<string | null>(null);
    const [months, setMonths] = useState<number>(1);
    const [busy, setBusy] = useState<PaymentProvider | null>(null);
    const [error, setError] = useState<string | null>(null);

    if (cfg.isError || sub.isError) {
        return <p className="imcrm-text-sm imcrm-text-destructive">{__('No se pudieron cargar los planes. Inténtalo de nuevo en un momento.')}</p>;
    }
    if (!cfg.data || !sub.data) {
        return <div className="imcrm-h-40 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/50" />;
    }
    const selected = options.find((p) => p.slug === picked) ?? options[0] ?? null;
    const providers = selected ? cfg.data.providers.filter((p) => priceFor(selected, p) !== null) : [];
    const moreLink = (
        <Link to="/settings?s=suscripcion" onClick={onDone} className="imcrm-text-primary hover:imcrm-underline" data-testid="upgrade-all-options">
            {__('Ver todas las opciones de pago')}
        </Link>
    );

    if (options.length === 0) {
        return (
            <p className="imcrm-text-sm imcrm-text-muted-foreground" data-testid="upgrade-none">
                {__('Ningún plan a la venta lo incluye todavía. Escríbenos y lo resolvemos contigo.')} {moreLink}
            </p>
        );
    }

    const pay = async (provider: PaymentProvider): Promise<void> => {
        if (!selected) return;
        setBusy(provider);
        setError(null);
        try {
            const res = await cloud.createCheckout({ plan: selected.slug, provider, mode: 'period', months });
            window.location.href = res.url; // redirige al proveedor de pago
        } catch (e) {
            setError(e instanceof CloudApiError ? e.message : __('No se pudo iniciar el pago'));
            setBusy(null);
        }
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-4">
            <div role="radiogroup" aria-label={__('Planes')} className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                {options.map((p, i) => {
                    const on = p.slug === selected?.slug;
                    const cop = p.cop !== null ? money(p.cop, 'COP') : null;
                    const usd = p.usd !== null ? money(p.usd, 'USD') : null;
                    return (
                        <button
                            key={p.slug}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => setPicked(p.slug)}
                            data-testid={`upgrade-plan-${p.slug}`}
                            className={cn(
                                'imcrm-flex imcrm-items-start imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-p-3 imcrm-text-left imcrm-transition-colors',
                                'focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring',
                                on ? 'imcrm-border-primary imcrm-bg-primary/5' : 'imcrm-border-border hover:imcrm-bg-muted/50',
                            )}
                        >
                            <span
                                className={cn(
                                    'imcrm-mt-0.5 imcrm-flex imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-border',
                                    on ? 'imcrm-border-primary imcrm-bg-primary imcrm-text-primary-foreground' : 'imcrm-border-muted-foreground/40',
                                )}
                                aria-hidden
                            >
                                {on && <Check className="imcrm-h-3 imcrm-w-3" />}
                            </span>
                            <span className="imcrm-min-w-0 imcrm-flex-1">
                                <span className="imcrm-flex imcrm-flex-wrap imcrm-items-baseline imcrm-justify-between imcrm-gap-x-3">
                                    <span className="imcrm-font-semibold">
                                        {p.name}
                                        {i === 0 && options.length > 1 && (
                                            <span className="imcrm-ml-2 imcrm-rounded-full imcrm-bg-primary/10 imcrm-px-2 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary">
                                                {__('El más económico')}
                                            </span>
                                        )}
                                    </span>
                                    <span className="imcrm-text-sm imcrm-font-medium imcrm-tabular-nums">
                                        {cop ?? usd}
                                        <span className="imcrm-font-normal imcrm-text-muted-foreground"> {__('/ mes')}</span>
                                    </span>
                                </span>
                                <span className="imcrm-mt-0.5 imcrm-block imcrm-text-xs imcrm-text-muted-foreground">
                                    {[limitsLine(p), cop && usd ? sprintf(__('%s con PayPal'), usd) : null].filter(Boolean).join(' · ')}
                                </span>
                            </span>
                        </button>
                    );
                })}
            </div>

            {providers.length === 0 ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {__('El pago en línea de este plan no está disponible ahora.')} {moreLink}
                </p>
            ) : (
                <>
                    <label className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-text-sm">
                        <span className="imcrm-text-muted-foreground">{__('Pagar por')}</span>
                        <select
                            value={months}
                            onChange={(e) => setMonths(Number(e.target.value))}
                            data-testid="upgrade-months"
                            className="imcrm-h-9 imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-2 imcrm-text-sm"
                        >
                            {PERIOD_MONTHS.map((m) => (
                                <option key={m} value={m}>
                                    {m === 1 ? __('1 mes') : sprintf(__('%d meses'), m)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        {providers.map((provider) => {
                            const unit = selected ? (priceFor(selected, provider) ?? 0) : 0;
                            return (
                                <Button key={provider} onClick={() => void pay(provider)} disabled={busy !== null} data-testid={`upgrade-pay-${provider}`}>
                                    {busy === provider && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />}
                                    {sprintf(__('Pagar %1$s con %2$s'), money(unit * months, providerCurrency(provider)), PROVIDER_LABELS[provider])}
                                </Button>
                            );
                        })}
                    </div>
                    {error && <p className="imcrm-text-sm imcrm-text-destructive">{error}</p>}
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('El cambio se aplica apenas se confirma el pago; lo que ya tienes configurado sigue igual.')} {moreLink}
                    </p>
                </>
            )}
        </div>
    );
}

function AskAdmin({ want }: { want: UpgradeWant }): JSX.Element {
    const ask = useMutation({
        mutationFn: async () => (await api.post<UpgradeRequestResult>('/me/upgrade-request', want)).data,
    });
    if (ask.data) {
        return (
            <p className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-rounded-lg imcrm-bg-muted/50 imcrm-p-3 imcrm-text-sm" data-testid="upgrade-asked">
                <Check className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-success" aria-hidden />
                {ask.data.already
                    ? __('Ya se lo pediste hoy: los administradores tienen el aviso.')
                    : ask.data.notified > 0
                      ? __('Listo: les avisamos a los administradores de la empresa.')
                      : __('No encontramos un administrador para avisarle. Escríbele a quien maneja la cuenta.')}
            </p>
        );
    }
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Sólo un administrador puede cambiar el plan. Con un clic le llega un aviso con lo que necesitas.')}</p>
            <Button onClick={() => ask.mutate()} disabled={ask.isPending} data-testid="upgrade-ask-admin">
                {ask.isPending && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />}
                {__('Pedírselo al administrador')}
            </Button>
            {ask.isError && <p className="imcrm-text-sm imcrm-text-destructive">{__('No se pudo enviar el pedido. Inténtalo de nuevo.')}</p>}
        </div>
    );
}
