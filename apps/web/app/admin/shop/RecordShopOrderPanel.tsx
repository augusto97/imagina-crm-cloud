import { useState } from 'react';
import { CheckCircle2, Clock3, Copy, CreditCard, Download, ExternalLink, Loader2, Mail, Megaphone, PackageCheck, ShoppingBag, Truck } from 'lucide-react';
import { formatShopMoney, nextShopOrderStatus, shopOrderActionLabel, shopShipmentText, type ShopOrderStatus } from '@imagina-base/shared';

import { usePlanModuleOff } from '@/components/PlanModuleNotice';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import { copyText } from '@/lib/copyText';
import { useIsGuest } from '@/lib/guest';
import { __, sprintf } from '@/lib/i18n';
import { lazyDialog } from '@/lib/lazyDialog';
import { formatDateTimeStr, getTenantFormat } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { orderNeedsDialog } from './shopEditor';
import { useMarkShopOrderPaid, useRecordShopOrder, useResendShopDownloads, useSetShopOrderStatus } from './useShops';

const ShopOrderStatusDialog = lazyDialog(() => import('./ShopOrderStatusDialog'));

/**
 * v0.1.412 (ADR-S103) — En la ficha de un pedido de la tienda: cómo se pagó,
 * el total y «Marcar como pagado» (llegó la transferencia o el pago contra
 * entrega). v0.1.521 — También el paso que sigue (preparar, enviar con su
 * guía, entregar). Un registro que no es un pedido no muestra nada.
 */
export function RecordShopOrderPanel({ listId, recordId, className }: { listId: number; recordId: number; className?: string }): JSX.Element | null {
    const off = usePlanModuleOff('shop');
    const isGuest = useIsGuest();
    const q = useRecordShopOrder(listId, recordId, !off && !isGuest);
    const mark = useMarkShopOrderPaid(listId, recordId);
    const resend = useResendShopDownloads(listId, recordId);
    const set = useSetShopOrderStatus(listId, recordId);
    const [dialog, setDialog] = useState<ShopOrderStatus | null>(null);
    const confirm = useConfirm();
    const toast = useToast();
    const o = q.data;
    if (!o) return null;
    const paid = o.payment_status === 'pagado';
    const total = formatShopMoney(o.total, o.currency, getTenantFormat().number_format);
    const ord = o.order;
    const next = ord && !o.pay_url && !o.cancelled ? nextShopOrderStatus(ord.status) : null;
    const advance = (): void => {
        if (!ord || !next) return;
        if (orderNeedsDialog(next)) {
            setDialog(next);
            return;
        }
        set.mutate(
            { status: next, notify: ord.auto_notify, message: '' },
            {
                onSuccess: (r) => toast.success(sprintf(__('%1$s: %2$s'), o.number, r.panel?.order?.status_label ?? ''), r.notified ? sprintf(__('Le escribimos a %s.'), ord.customer.email) : undefined),
                onError: (e) => toast.error(__('No se pudo cambiar el pedido'), e instanceof Error ? e.message : undefined),
            },
        );
    };
    const copyPayLink = async (): Promise<void> => {
        if (!o.pay_url) return;
        try {
            await copyText(o.pay_url);
            toast.success(__('Link de pago copiado'));
        } catch {
            toast.error(__('No se pudo copiar el link'));
        }
    };
    return (
        <section
            className={cn('imcrm-rounded-xl imcrm-border imcrm-p-3', paid ? 'imcrm-border-success/30 imcrm-bg-success/5' : 'imcrm-border-border imcrm-bg-card', className)}
            data-testid="record-shop-order"
            data-payment-status={o.payment_status}
        >
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-start imcrm-gap-3">
                <span className={cn('imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg', paid ? 'imcrm-bg-success/15 imcrm-text-success' : 'imcrm-bg-primary/10 imcrm-text-primary')}>
                    {paid ? <PackageCheck className="imcrm-h-4 imcrm-w-4" /> : <ShoppingBag className="imcrm-h-4 imcrm-w-4" />}
                </span>
                <div className="imcrm-min-w-[min(100%-3rem,18rem)] imcrm-flex-1">
                    <p className="imcrm-text-[13px] imcrm-font-medium">
                        {sprintf(__('Pedido %1$s · %2$s'), o.number, total)}
                    </p>
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                        {o.shop_name ? `${o.shop_name} · ` : ''}
                        {o.payment_label} · {o.payment_status_label}
                        {o.paid_at ? ` ${__('el')} ${formatDateTimeStr(o.paid_at)}` : ''}
                        {o.cancelled ? ` · ${__('Cancelado: el stock volvió a la tienda')}` : ''}
                    </p>
                    {o.pay_url && (
                        <p className="imcrm-mt-1 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1 imcrm-text-[12px] imcrm-text-amber-700 dark:imcrm-text-amber-300" data-testid="record-shop-online-waiting">
                            <Clock3 className="imcrm-h-3.5 imcrm-w-3.5" />
                            <span>
                                {o.pay_until
                                    ? sprintf(__('Esperando el pago en línea%1$s hasta el %2$s. Si no paga, el pedido se cancela solo y el stock vuelve.'), o.pay_provider ? ` (${o.pay_provider})` : '', formatDateTimeStr(o.pay_until))
                                    : sprintf(__('Esperando el pago en línea%s.'), o.pay_provider ? ` (${o.pay_provider})` : '')}
                            </span>
                            <button type="button" className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-font-medium imcrm-text-primary hover:imcrm-underline" onClick={() => void copyPayLink()} data-testid="record-shop-copy-pay-link">
                                <Copy className="imcrm-h-3 imcrm-w-3" />
                                {__('Copiar link de pago')}
                            </button>
                        </p>
                    )}
                    {ord && ord.status === 'enviado' && !ord.pickup && !ord.digital_only && (
                        <p className="imcrm-mt-1 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-1.5 imcrm-gap-y-1 imcrm-text-[12px] imcrm-text-muted-foreground" data-testid="record-shop-shipment">
                            <Truck className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                            {ord.shipment?.url ? (
                                <a href={ord.shipment.url} target="_blank" rel="noreferrer noopener" className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline">
                                    {shopShipmentText(ord.shipment) || __('Seguir el envío')}
                                </a>
                            ) : (
                                <span>{(ord.shipment && shopShipmentText(ord.shipment)) || __('Enviado sin guía')}</span>
                            )}
                            <button type="button" className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline" onClick={() => setDialog('enviado')} data-testid="record-shop-edit-shipment">
                                {__('Editar')}
                            </button>
                        </p>
                    )}
                    {o.origin && (
                        <p className="imcrm-mt-1 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-1.5 imcrm-gap-y-1 imcrm-text-[12px] imcrm-text-muted-foreground" data-testid="record-shop-origin">
                            <Megaphone className="imcrm-h-3.5 imcrm-w-3.5" />
                            <span>
                                {__('Llegó desde')}: <span className="imcrm-text-foreground">{o.origin.source}</span>
                                {o.origin.campaign ? ` · ${__('Campaña')}: ${o.origin.campaign}` : ''}
                                {o.origin.ad === 'google' ? ` · ${__('anuncio de Google')}` : o.origin.ad === 'meta' ? ` · ${__('anuncio de Meta')}` : ''}
                            </span>
                        </p>
                    )}
                    {o.downloads && (
                        <p className="imcrm-mt-1 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1 imcrm-text-[12px] imcrm-text-muted-foreground" data-testid="record-shop-downloads">
                            <Download className="imcrm-h-3.5 imcrm-w-3.5" />
                            <span>
                                {o.downloads.files === 1 ? __('1 archivo para descargar') : sprintf(__('%d archivos para descargar'), o.downloads.files)}
                                {' · '}
                                {o.downloads.used === 1 ? __('1 descarga') : sprintf(__('%d descargas'), o.downloads.used)}
                                {o.downloads.max !== null ? ` (${sprintf(__('hasta %d por archivo'), o.downloads.max)})` : ''}
                                {o.downloads.until ? ` · ${sprintf(__('sirven hasta el %s'), formatDateTimeStr(o.downloads.until))}` : ` · ${__('aparecen al confirmarse el pago')}`}
                            </span>
                            {o.can_resend && (
                                <button
                                    type="button"
                                    className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-font-medium imcrm-text-primary hover:imcrm-underline disabled:imcrm-opacity-60"
                                    disabled={resend.isPending}
                                    data-testid="record-shop-resend-downloads"
                                    onClick={() =>
                                        resend.mutate(undefined, {
                                            onSuccess: () => toast.success(__('Le volvimos a mandar las descargas'), __('Le llega un correo con los enlaces.')),
                                            onError: (e) => toast.error(__('No se pudo mandar'), e instanceof Error ? e.message : undefined),
                                        })
                                    }
                                >
                                    {resend.isPending ? <Loader2 className="imcrm-h-3 imcrm-w-3 imcrm-animate-spin" /> : <Mail className="imcrm-h-3 imcrm-w-3" />}
                                    {__('Reenviar las descargas')}
                                </button>
                            )}
                        </p>
                    )}
                    {o.payment_method === 'subscription' && (
                        <p className="imcrm-mt-1 imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-[12px] imcrm-text-muted-foreground" data-testid="record-shop-subscription-note">
                            <CreditCard className="imcrm-h-3.5 imcrm-w-3.5" />
                            {paid
                                ? __('Suscripción activa: los cobros siguientes se ven en la sección Suscripción.')
                                : __('Suscripción: queda pagado solo cuando el cliente autoriza el débito automático.')}
                        </p>
                    )}
                    {!o.pay_url && o.pay_provider && paid && (
                        <p className="imcrm-mt-1 imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-[12px] imcrm-text-muted-foreground">
                            <CreditCard className="imcrm-h-3.5 imcrm-w-3.5" />
                            {sprintf(__('Pagado en línea con %s.'), o.pay_provider)}
                        </p>
                    )}
                </div>
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-1">
                    {o.public_url && (
                        <Button variant="ghost" size="sm" className="imcrm-h-8 imcrm-gap-1 imcrm-text-xs" asChild>
                            <a href={o.public_url} target="_blank" rel="noreferrer noopener" title={__('Lo que ve quien compró')}>
                                <ExternalLink className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Ver como cliente')}
                            </a>
                        </Button>
                    )}
                    {!paid && !o.cancelled && o.payment_method !== 'subscription' && (
                        <Button
                            size="sm"
                            variant={next ? 'outline' : 'default'}
                            className="imcrm-h-8 imcrm-gap-1.5"
                            disabled={mark.isPending}
                            data-testid="record-shop-mark-paid"
                            onClick={async () => {
                                const ok = await confirm({
                                    title: __('¿Marcar el pedido como pagado?'),
                                    description: sprintf(__('Confirma que recibiste %s. Queda anotado quién lo marcó y cuándo.'), total),
                                    confirmLabel: __('Marcar como pagado'),
                                });
                                if (!ok) return;
                                mark.mutate(undefined, {
                                    onSuccess: () => toast.success(__('Pedido marcado como pagado')),
                                    onError: (e) => toast.error(__('No se pudo marcar'), e instanceof Error ? e.message : undefined),
                                });
                            }}
                        >
                            {mark.isPending ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" /> : <CheckCircle2 className="imcrm-h-3.5 imcrm-w-3.5" />}
                            {__('Marcar como pagado')}
                        </Button>
                    )}
                    {ord && next && (
                        <Button size="sm" className="imcrm-h-8 imcrm-gap-1.5" disabled={set.isPending} onClick={advance} data-testid="record-shop-next">
                            {set.isPending && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                            {__(shopOrderActionLabel(next, ord.pickup))}
                        </Button>
                    )}
                </div>
            </div>
            {ord && dialog && <ShopOrderStatusDialog open onOpenChange={(v: boolean) => !v && setDialog(null)} order={ord} to={dialog} />}
        </section>
    );
}
