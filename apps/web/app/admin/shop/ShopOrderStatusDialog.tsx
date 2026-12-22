import { useId, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, Mail, X } from 'lucide-react';
import { SHOP_CARRIERS, shopTrackingUrl, type ShopOrderRowDto, type ShopOrderStatus } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { __, sprintf } from '@/lib/i18n';
import { formatDateTimeStr } from '@/lib/tenantFormat';

import { useSetShopOrderStatus } from './useShops';

/** Título, explicación y botón de cada paso. */
function copyFor(to: ShopOrderStatus, o: ShopOrderRowDto): { title: string; lead: string; button: string } {
    const n = o.number;
    switch (to) {
        case 'en_preparacion':
            return { title: sprintf(__('Preparar el pedido %s'), n), lead: __('Queda «En preparación».'), button: __('Empezar a preparar') };
        case 'enviado':
            if (o.status === 'enviado') return { title: sprintf(__('Datos del envío de %s'), n), lead: __('Corrige la guía o vuelve a mandar el aviso.'), button: __('Guardar') };
            return o.pickup
                ? { title: sprintf(__('%s está listo para recoger'), n), lead: __('Queda como «Enviado», y a quien compró le decimos que ya puede pasar por él.'), button: __('Listo para recoger') }
                : { title: sprintf(__('Enviar el pedido %s'), n), lead: __('Escribe la guía para que quien compró pueda seguir su envío.'), button: __('Marcar como enviado') };
        case 'entregado':
            return { title: sprintf(__('Entregar el pedido %s'), n), lead: __('Queda «Entregado».'), button: __('Marcar como entregado') };
        case 'cancelado':
            return { title: sprintf(__('Cancelar el pedido %s'), n), lead: __('El stock de sus productos vuelve a la tienda. Si ya pagó, el dinero lo devuelves tú.'), button: __('Cancelar el pedido') };
        case 'nuevo':
            return { title: sprintf(__('Volver %s a «Nuevo»'), n), lead: __('Vuelve al comienzo de la fila.'), button: __('Volver a «Nuevo»') };
    }
}

/**
 * v0.1.521 (ADR-S123) — Mover un pedido: la guía cuando se envía, y el aviso a
 * quien compró (marcado, con lo que se le quiera decir). Lo usan la ficha del
 * pedido y la pestaña «Pedidos» de la tienda.
 */
export default function ShopOrderStatusDialog({ open, onOpenChange, order, to }: { open: boolean; onOpenChange: (open: boolean) => void; order: ShopOrderRowDto; to: ShopOrderStatus }): JSX.Element {
    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-bg-black/40" />
                <Dialog.Content
                    data-testid="shop-order-status-dialog"
                    className="imcrm-fixed imcrm-left-1/2 imcrm-top-[8vh] imcrm-z-50 imcrm-max-h-[84vh] imcrm-w-[calc(100%-1.5rem)] imcrm-max-w-md imcrm--translate-x-1/2 imcrm-overflow-y-auto imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-5 imcrm-shadow-imcrm-lg"
                >
                    <Body key={`${order.record_id}-${to}`} order={order} to={to} onDone={() => onOpenChange(false)} />
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

function Body({ order, to, onDone }: { order: ShopOrderRowDto; to: ShopOrderStatus; onDone: () => void }): JSX.Element {
    const uid = useId();
    const toast = useToast();
    const set = useSetShopOrderStatus(order.list_id, order.record_id);
    const copy = copyFor(to, order);
    const editing = to === order.status;
    const withShipment = to === 'enviado' && !order.pickup && !order.digital_only;
    const [carrier, setCarrier] = useState(order.shipment?.carrier ?? '');
    const [tracking, setTracking] = useState(order.shipment?.tracking ?? '');
    const [url, setUrl] = useState(order.shipment?.url ?? '');
    const canNotify = to !== 'nuevo' && order.customer.email !== '';
    const already = order.notified[to];
    const [notify, setNotify] = useState(canNotify && !already);
    const [message, setMessage] = useState('');
    const autoUrl = shopTrackingUrl(carrier, tracking);
    const badUrl = url.trim() !== '' && !/^https?:\/\/\S+$/i.test(url.trim());

    const submit = (): void => {
        if (badUrl || set.isPending) return;
        set.mutate(
            {
                status: to,
                ...(withShipment ? { shipment: { carrier: carrier.trim(), tracking: tracking.trim(), url: url.trim() } } : {}),
                notify: canNotify && notify,
                message: canNotify && notify ? message.trim() : '',
            },
            {
                onSuccess: (r) => {
                    toast.success(editing ? __('Datos del envío guardados') : sprintf(__('%1$s: %2$s'), order.number, r.panel?.order?.status_label ?? ''), r.notified ? sprintf(__('Le escribimos a %s.'), order.customer.email) : undefined);
                    onDone();
                },
                onError: (e) => toast.error(__('No se pudo cambiar el pedido'), e instanceof Error ? e.message : undefined),
            },
        );
    };

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                // El diálogo vive (en React) dentro de la ficha: que no llegue a su formulario.
                e.stopPropagation();
                submit();
            }}
        >
            <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                <div className="imcrm-min-w-0 imcrm-flex-1">
                    <Dialog.Title className="imcrm-text-base imcrm-font-semibold">{copy.title}</Dialog.Title>
                    <Dialog.Description className="imcrm-mt-0.5 imcrm-text-sm imcrm-text-muted-foreground">{copy.lead}</Dialog.Description>
                </div>
                <Dialog.Close aria-label={__('Cerrar')} className="imcrm-inline-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground">
                    <X className="imcrm-h-4 imcrm-w-4" />
                </Dialog.Close>
            </div>

            {withShipment && (
                <div className="imcrm-mt-4 imcrm-flex imcrm-flex-col imcrm-gap-3">
                    <div className="imcrm-grid imcrm-gap-3 sm:imcrm-grid-cols-2">
                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                            <label htmlFor={`${uid}-c`} className="imcrm-text-xs imcrm-font-medium">{__('Transportadora')}</label>
                            <Input id={`${uid}-c`} list={`${uid}-carriers`} value={carrier} maxLength={60} onChange={(e) => setCarrier(e.target.value)} placeholder={__('Servientrega, Coordinadora…')} data-testid="shop-ship-carrier" />
                            <datalist id={`${uid}-carriers`}>
                                {SHOP_CARRIERS.map((c) => (
                                    <option key={c} value={c} />
                                ))}
                            </datalist>
                        </div>
                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                            <label htmlFor={`${uid}-t`} className="imcrm-text-xs imcrm-font-medium">{__('Número de guía')}</label>
                            <Input id={`${uid}-t`} value={tracking} maxLength={80} onChange={(e) => setTracking(e.target.value)} autoComplete="off" data-testid="shop-ship-tracking" />
                        </div>
                    </div>
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                        <label htmlFor={`${uid}-u`} className="imcrm-text-xs imcrm-font-medium">{__('Enlace para seguirlo (opcional)')}</label>
                        <Input id={`${uid}-u`} type="url" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} placeholder={autoUrl ?? 'https://…'} aria-invalid={badUrl} aria-describedby={`${uid}-uh`} data-testid="shop-ship-url" />
                        <p id={`${uid}-uh`} className={badUrl ? 'imcrm-text-xs imcrm-text-destructive' : 'imcrm-text-xs imcrm-text-muted-foreground'}>
                            {badUrl
                                ? __('El enlace tiene que empezar con https://.')
                                : autoUrl && url.trim() === ''
                                  ? __('Lo ponemos solo con esta transportadora.')
                                  : __('Pega el de la página de la transportadora: quien compró lo abre con un toque.')}
                        </p>
                    </div>
                </div>
            )}

            {canNotify ? (
                <div className="imcrm-mt-4 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-p-3">
                    <label className="imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-2.5">
                        <input type="checkbox" className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" checked={notify} onChange={(e) => setNotify(e.target.checked)} data-testid="shop-order-notify" />
                        <span className="imcrm-min-w-0">
                            <span className="imcrm-block imcrm-text-sm imcrm-font-medium">{__('Avisarle a quien compró')}</span>
                            <span className="imcrm-block imcrm-break-words imcrm-text-xs imcrm-text-muted-foreground">
                                {already ? sprintf(__('Ya le avisamos el %1$s. Un correo a %2$s.'), formatDateTimeStr(already), order.customer.email) : sprintf(__('Un correo a %s.'), order.customer.email)}
                            </span>
                        </span>
                    </label>
                    {notify && (
                        <Textarea
                            className="imcrm-mt-2.5"
                            rows={2}
                            maxLength={500}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            aria-label={__('Unas palabras para el correo (opcional)')}
                            placeholder={__('Unas palabras para el correo (opcional)')}
                            data-testid="shop-order-message"
                        />
                    )}
                </div>
            ) : to !== 'nuevo' ? (
                <p className="imcrm-mt-4 imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-text-muted-foreground">
                    <Mail className="imcrm-h-3.5 imcrm-w-3.5" />
                    {__('Este pedido no tiene correo: no le llega aviso.')}
                </p>
            ) : null}

            <div className="imcrm-mt-5 imcrm-flex imcrm-justify-end imcrm-gap-2">
                <Dialog.Close asChild>
                    <Button type="button" variant="outline" size="sm">
                        {__('Volver')}
                    </Button>
                </Dialog.Close>
                <Button type="submit" size="sm" variant={to === 'cancelado' ? 'destructive' : 'default'} className="imcrm-gap-1.5" disabled={set.isPending || badUrl} data-testid="shop-order-status-save">
                    {set.isPending && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                    {copy.button}
                </Button>
            </div>
        </form>
    );
}
