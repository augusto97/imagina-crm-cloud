import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Ban, CheckCircle2, ExternalLink, Loader2, MoreHorizontal, PackageCheck, PackageOpen, Printer, RotateCcw, Search, ShoppingBag, Truck, X } from 'lucide-react';
import {
    SHOP_ORDER_STATUS_COLORS,
    SHOP_ORDER_TABS,
    SHOP_ORDER_TAB_LABELS,
    SHOP_ORDERS_BULK_MAX,
    formatShopMoney,
    nextShopOrderStatus,
    shopOrderActionLabel,
    shopShipmentText,
    type ShopOrderRowDto,
    type ShopOrderStatus,
    type ShopOrderTab,
} from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { __, sprintf } from '@/lib/i18n';
import { lazyDialog } from '@/lib/lazyDialog';
import { loadFailed } from '@/lib/queryState';
import { formatDateTimeStr, getTenantFormat } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { printShopOrders } from './ShopOrderPrint';
import { orderNeedsDialog } from './shopEditor';
import { useBulkShopOrders, useMarkShopOrderPaid, useSetShopOrderStatus, useShopOrders } from './useShops';

const ShopOrderStatusDialog = lazyDialog(() => import('./ShopOrderStatusDialog'));

const EMPTY: Record<ShopOrderTab, { title: string; text: string }> = {
    todo: { title: 'No hay pedidos por preparar', text: 'Los pedidos nuevos aparecen aquí apenas entran.' },
    unpaid: { title: 'Nadie está pagando ahora', text: 'Aquí esperan los pedidos con pago en línea hasta que el pago se confirma.' },
    shipped: { title: 'No hay pedidos en camino', text: 'Cuando marques uno como enviado, queda aquí hasta que lo entregues.' },
    delivered: { title: 'Todavía no hay pedidos entregados', text: 'Márcalos como entregados y quedan aquí.' },
    cancelled: { title: 'No hay pedidos cancelados', text: 'Al cancelar un pedido, su stock vuelve a la tienda.' },
    all: { title: 'Todavía no hay pedidos', text: 'Comparte el enlace de tu tienda: cada compra aparece aquí.' },
};

/**
 * v0.1.521 (ADR-S123) — Los pedidos de la tienda para despacharlos: qué falta
 * preparar, con un botón por pedido para el paso que sigue, varios a la vez y
 * la hoja para imprimir. Los pedidos siguen siendo registros de su lista.
 */
export function ShopOrdersPanel({ shopId, shopName, listSlug }: { shopId: number; shopName: string; listSlug: string | null }): JSX.Element {
    const [tab, setTab] = useState<ShopOrderTab>('todo');
    const [text, setText] = useState('');
    const q = useDebouncedValue(text.trim(), 300);
    const orders = useShopOrders(shopId, tab, q);
    const bulk = useBulkShopOrders(shopId);
    const toast = useToast();
    const confirm = useConfirm();
    const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
    const [moving, setMoving] = useState<{ order: ShopOrderRowDto; to: ShopOrderStatus } | null>(null);
    useEffect(() => setPicked(new Set()), [tab, q]);

    const rows = useMemo(() => orders.data?.pages.flatMap((p) => p.rows) ?? [], [orders.data]);
    const counts = orders.data?.pages[0]?.counts;
    const chosen = rows.filter((r) => picked.has(r.record_id));
    const allPicked = rows.length > 0 && chosen.length === Math.min(rows.length, SHOP_ORDERS_BULK_MAX);
    const toggle = (id: number, on: boolean): void =>
        setPicked((s) => {
            const n = new Set(s);
            if (on) n.add(id);
            else n.delete(id);
            return n;
        });

    const moveAll = async (status: ShopOrderStatus): Promise<void> => {
        const list = chosen.filter((o) => o.status !== status);
        if (list.length === 0) return;
        const auto = list[0]!.auto_notify;
        const ok = await confirm({
            title: list.length === 1 ? sprintf(__('¿Mover el pedido %s?'), list[0]!.number) : sprintf(__('¿Mover %d pedidos?'), list.length),
            description: `${sprintf(__('Quedan como «%s».'), STATUS_WORD[status])} ${auto ? __('A cada persona le llega el correo de su pedido.') : __('No sale ningún correo: para mandar la guía, márcalos uno por uno.')}`,
            confirmLabel: __('Mover'),
        });
        if (!ok) return;
        bulk.mutate(
            { record_ids: list.map((o) => o.record_id), status, notify: auto },
            {
                onSuccess: (r) => {
                    setPicked(new Set());
                    if (r.failed.length === 0) toast.success(r.updated === 1 ? __('1 pedido movido') : sprintf(__('%d pedidos movidos'), r.updated));
                    else toast.error(sprintf(__('%1$d movidos y %2$d no'), r.updated, r.failed.length), `${r.failed[0]!.number}: ${r.failed[0]!.message}`);
                },
                onError: (e) => toast.error(__('No se pudieron mover'), e instanceof Error ? e.message : undefined),
            },
        );
    };

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-4" data-testid="shop-orders-panel" data-tour="shop-orders">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <div className="imcrm-flex imcrm-max-w-full imcrm-gap-1.5 imcrm-overflow-x-auto imcrm-pb-0.5" role="tablist" aria-label={__('Pedidos por estado')}>
                    {SHOP_ORDER_TABS.map((t) => {
                        const on = t === tab;
                        const n = counts?.[t];
                        return (
                            <button
                                key={t}
                                type="button"
                                role="tab"
                                aria-selected={on}
                                onClick={() => setTab(t)}
                                data-testid={`shop-orders-tab-${t}`}
                                className={cn(
                                    'imcrm-inline-flex imcrm-h-8 imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-full imcrm-border imcrm-px-3 imcrm-text-[13px] imcrm-transition-colors',
                                    on ? 'imcrm-border-primary imcrm-bg-primary/10 imcrm-font-medium imcrm-text-primary' : 'imcrm-border-border imcrm-bg-card imcrm-text-muted-foreground hover:imcrm-text-foreground',
                                )}
                            >
                                {__(SHOP_ORDER_TAB_LABELS[t])}
                                {n !== undefined && n > 0 && <span className="imcrm-tabular-nums imcrm-opacity-80">{n}</span>}
                            </button>
                        );
                    })}
                </div>
                <div className="imcrm-relative imcrm-w-full sm:imcrm-ml-auto sm:imcrm-w-64">
                    <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-2.5 imcrm-top-1/2 imcrm-h-4 imcrm-w-4 imcrm--translate-y-1/2 imcrm-text-muted-foreground" aria-hidden />
                    <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={__('Número, cliente o guía')} aria-label={__('Buscar un pedido')} className="imcrm-pl-8" data-testid="shop-orders-search" />
                </div>
            </div>

            {rows.length > 0 && (
                <div
                    className={cn(
                        'imcrm-flex imcrm-min-h-[44px] imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-px-3 imcrm-py-1.5 imcrm-text-[13px]',
                        chosen.length > 0 ? 'imcrm-sticky imcrm-top-2 imcrm-z-10 imcrm-border imcrm-border-primary/30 imcrm-bg-card imcrm-shadow-imcrm-md' : 'imcrm-text-muted-foreground',
                    )}
                >
                    <label className="imcrm-inline-flex imcrm-cursor-pointer imcrm-items-center imcrm-gap-2">
                        <input
                            type="checkbox"
                            className="imcrm-h-4 imcrm-w-4"
                            checked={allPicked}
                            onChange={(e) => setPicked(e.target.checked ? new Set(rows.slice(0, SHOP_ORDERS_BULK_MAX).map((r) => r.record_id)) : new Set())}
                            data-testid="shop-orders-all"
                        />
                        {chosen.length === 0 ? __('Elegir todos') : chosen.length === 1 ? __('1 elegido') : sprintf(__('%d elegidos'), chosen.length)}
                    </label>
                    {chosen.length > 0 && (
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-1.5 sm:imcrm-ml-auto">
                            {chosen.some((o) => o.status === 'nuevo') && (
                                <Button size="sm" variant="outline" className="imcrm-h-8 imcrm-gap-1.5" disabled={bulk.isPending} onClick={() => void moveAll('en_preparacion')} data-testid="shop-orders-bulk-prepare">
                                    <PackageOpen className="imcrm-h-3.5 imcrm-w-3.5" />
                                    {__('Preparar')}
                                </Button>
                            )}
                            {chosen.some((o) => o.status === 'nuevo' || o.status === 'en_preparacion') && (
                                <Button size="sm" variant="outline" className="imcrm-h-8 imcrm-gap-1.5" disabled={bulk.isPending} onClick={() => void moveAll('enviado')} data-testid="shop-orders-bulk-ship">
                                    <Truck className="imcrm-h-3.5 imcrm-w-3.5" />
                                    {__('Enviados')}
                                </Button>
                            )}
                            {chosen.some((o) => o.status === 'enviado') && (
                                <Button size="sm" variant="outline" className="imcrm-h-8 imcrm-gap-1.5" disabled={bulk.isPending} onClick={() => void moveAll('entregado')} data-testid="shop-orders-bulk-deliver">
                                    <PackageCheck className="imcrm-h-3.5 imcrm-w-3.5" />
                                    {__('Entregados')}
                                </Button>
                            )}
                            <Button size="sm" variant="outline" className="imcrm-h-8 imcrm-gap-1.5" onClick={() => printShopOrders(chosen, shopName)} data-testid="shop-orders-bulk-print">
                                <Printer className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Imprimir')}
                            </Button>
                            <button type="button" className="imcrm-inline-flex imcrm-h-8 imcrm-w-8 imcrm-items-center imcrm-justify-center imcrm-rounded-md hover:imcrm-bg-accent" aria-label={__('No elegir ninguno')} onClick={() => setPicked(new Set())}>
                                <X className="imcrm-h-4 imcrm-w-4" />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {orders.isLoading ? (
                <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-py-8 imcrm-text-sm imcrm-text-muted-foreground">
                    <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                    {__('Cargando…')}
                </p>
            ) : loadFailed(orders) ? (
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-3 imcrm-py-6 imcrm-text-sm imcrm-text-destructive">
                    {__('No se pudieron cargar los pedidos.')}
                    <Button size="sm" variant="outline" onClick={() => void orders.refetch()}>
                        {__('Reintentar')}
                    </Button>
                </div>
            ) : rows.length === 0 ? (
                q ? (
                    <EmptyState icon={Search} title={sprintf(__('No hay pedidos con «%s»'), q)} description={__('Busca por número, nombre, correo, teléfono o guía. Prueba también en «Todos».')} />
                ) : (
                    <EmptyState icon={ShoppingBag} title={__(EMPTY[tab].title)} description={__(EMPTY[tab].text)} />
                )
            ) : (
                <ul className="imcrm-m-0 imcrm-flex imcrm-list-none imcrm-flex-col imcrm-gap-2 imcrm-p-0">
                    {rows.map((o) => (
                        <OrderRow
                            key={o.record_id}
                            order={o}
                            href={listSlug ? `/lists/${listSlug}/records/${o.record_id}` : null}
                            picked={picked.has(o.record_id)}
                            onPick={(on) => toggle(o.record_id, on)}
                            onDialog={(to) => setMoving({ order: o, to })}
                            onPrint={() => printShopOrders([o], shopName)}
                        />
                    ))}
                </ul>
            )}
            {orders.hasNextPage && (
                <Button variant="outline" size="sm" className="imcrm-self-center" disabled={orders.isFetchingNextPage} onClick={() => void orders.fetchNextPage()} data-testid="shop-orders-more">
                    {orders.isFetchingNextPage && <Loader2 className="imcrm-mr-1.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                    {__('Ver más pedidos')}
                </Button>
            )}

            {moving && <ShopOrderStatusDialog open onOpenChange={(v: boolean) => !v && setMoving(null)} order={moving.order} to={moving.to} />}
        </section>
    );
}

const STATUS_WORD: Record<ShopOrderStatus, string> = { nuevo: 'Nuevo', en_preparacion: 'En preparación', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };

function OrderRow({
    order: o,
    href,
    picked,
    onPick,
    onDialog,
    onPrint,
}: {
    order: ShopOrderRowDto;
    href: string | null;
    picked: boolean;
    onPick: (on: boolean) => void;
    onDialog: (to: ShopOrderStatus) => void;
    onPrint: () => void;
}): JSX.Element {
    const toast = useToast();
    const confirm = useConfirm();
    const set = useSetShopOrderStatus(o.list_id, o.record_id);
    const pay = useMarkShopOrderPaid(o.list_id, o.record_id);
    const total = formatShopMoney(o.total, o.currency, getTenantFormat().number_format);
    const waiting = o.payment_status === 'pendiente' && (o.payment_method === 'online' || o.payment_method === 'subscription');
    const canPay = o.payment_status !== 'pagado' && !waiting && o.status !== 'cancelado' && o.payment_method !== 'subscription';
    const next = waiting ? null : nextShopOrderStatus(o.status);
    const go = (to: ShopOrderStatus): void => {
        if (orderNeedsDialog(to)) {
            onDialog(to);
            return;
        }
        set.mutate(
            { status: to, notify: o.auto_notify, message: '' },
            {
                onSuccess: (r) => toast.success(sprintf(__('%1$s: %2$s'), o.number, STATUS_WORD[to]), r.notified ? sprintf(__('Le escribimos a %s.'), o.customer.email) : undefined),
                onError: (e) => toast.error(__('No se pudo cambiar el pedido'), e instanceof Error ? e.message : undefined),
            },
        );
    };
    const markPaid = async (): Promise<void> => {
        const ok = await confirm({ title: sprintf(__('¿Marcar %s como pagado?'), o.number), description: sprintf(__('Confirma que recibiste %s. Queda anotado quién lo marcó y cuándo.'), total), confirmLabel: __('Marcar como pagado') });
        if (!ok) return;
        pay.mutate(undefined, {
            onSuccess: () => toast.success(__('Pedido marcado como pagado')),
            onError: (e) => toast.error(__('No se pudo marcar'), e instanceof Error ? e.message : undefined),
        });
    };
    const lines = o.lines.slice(0, 3).map((l) => l.text);
    const place = o.digital_only ? __('Descarga digital') : [o.delivery, o.customer.city].filter(Boolean).join(' · ');
    const busy = set.isPending || pay.isPending;
    return (
        <li
            className={cn('imcrm-flex imcrm-gap-3 imcrm-rounded-xl imcrm-border imcrm-bg-card imcrm-p-3 sm:imcrm-p-4', picked ? 'imcrm-border-primary/50' : 'imcrm-border-border')}
            data-testid="shop-order-row"
            data-number={o.number}
            data-status={o.status}
        >
            <input type="checkbox" className="imcrm-mt-1 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" checked={picked} onChange={(e) => onPick(e.target.checked)} aria-label={sprintf(__('Elegir el pedido %s'), o.number)} data-testid="shop-order-pick" />
            <div className="imcrm-grid imcrm-min-w-0 imcrm-flex-1 imcrm-gap-x-5 imcrm-gap-y-2.5 md:imcrm-grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_auto]">
                <div className="imcrm-min-w-0">
                    <p className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1">
                        {href ? (
                            <Link to={href} className="imcrm-text-sm imcrm-font-semibold imcrm-text-foreground hover:imcrm-underline" data-testid="shop-order-open">
                                {o.number}
                            </Link>
                        ) : (
                            <span className="imcrm-text-sm imcrm-font-semibold">{o.number}</span>
                        )}
                        <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1.5 imcrm-rounded-full imcrm-border imcrm-border-border imcrm-px-2 imcrm-py-0.5 imcrm-text-[11.5px] imcrm-font-medium" data-testid="shop-order-status">
                            <span className="imcrm-h-2 imcrm-w-2 imcrm-rounded-full" style={{ background: SHOP_ORDER_STATUS_COLORS[o.status] }} aria-hidden />
                            {o.status === 'enviado' && o.pickup ? __('Listo para recoger') : o.status_label}
                        </span>
                    </p>
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-text-muted-foreground">{formatDateTimeStr(o.created_at)}</p>
                    <p className="imcrm-mt-1.5 imcrm-truncate imcrm-text-[13px] imcrm-font-medium">{o.customer.name}</p>
                    {place && <p className="imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground" title={[place, o.customer.address].filter(Boolean).join(' · ')}>{place}</p>}
                </div>
                <div className="imcrm-min-w-0 imcrm-text-[13px]">
                    {lines.map((l, i) => (
                        <p key={i} className="imcrm-truncate" title={l}>
                            {l}
                        </p>
                    ))}
                    {o.lines.length > 3 && <p className="imcrm-text-xs imcrm-text-muted-foreground">{sprintf(o.lines.length === 4 ? __('y %d producto más') : __('y %d productos más'), o.lines.length - 3)}</p>}
                    {o.shipment && (o.shipment.carrier || o.shipment.tracking || o.shipment.url) && (
                        <p className="imcrm-mt-1.5 imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-text-muted-foreground" data-testid="shop-order-shipment">
                            <Truck className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                            {o.shipment.url ? (
                                <a href={o.shipment.url} target="_blank" rel="noreferrer noopener" className="imcrm-truncate imcrm-text-primary hover:imcrm-underline">
                                    {shopShipmentText(o.shipment) || __('Seguir el envío')}
                                </a>
                            ) : (
                                <span className="imcrm-truncate">{shopShipmentText(o.shipment)}</span>
                            )}
                        </p>
                    )}
                </div>
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-x-3 imcrm-gap-y-2 md:imcrm-flex-col md:imcrm-items-end">
                    <p className="md:imcrm-text-right">
                        <span className="imcrm-block imcrm-text-sm imcrm-font-semibold imcrm-tabular-nums">{total}</span>
                        <span className={cn('imcrm-block imcrm-text-xs', o.payment_status === 'pagado' ? 'imcrm-text-success' : 'imcrm-text-muted-foreground')}>
                            {o.payment_label} · {o.payment_status_label}
                        </span>
                    </p>
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-1.5">
                        {next ? (
                            <Button size="sm" className="imcrm-h-8 imcrm-gap-1.5" disabled={busy} onClick={() => go(next)} data-testid="shop-order-next">
                                {set.isPending && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                                {__(shopOrderActionLabel(next, o.pickup))}
                            </Button>
                        ) : null}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="sm" variant="outline" className="imcrm-h-8 imcrm-w-8 imcrm-p-0" aria-label={sprintf(__('Más acciones de %s'), o.number)} data-testid="shop-order-more">
                                    <MoreHorizontal className="imcrm-h-4 imcrm-w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="imcrm-w-56">
                                {canPay && (
                                    <DropdownMenuItem onSelect={() => window.setTimeout(() => void markPaid(), 0)} data-testid="shop-order-mark-paid">
                                        <CheckCircle2 className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                        {__('Marcar como pagado')}
                                    </DropdownMenuItem>
                                )}
                                {o.status === 'nuevo' && !waiting && (
                                    <DropdownMenuItem onSelect={() => window.setTimeout(() => go('enviado'), 0)}>
                                        <Truck className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                        {__(shopOrderActionLabel('enviado', o.pickup))}
                                    </DropdownMenuItem>
                                )}
                                {o.status === 'enviado' && (
                                    <DropdownMenuItem onSelect={() => window.setTimeout(() => onDialog('enviado'), 0)} data-testid="shop-order-edit-shipment">
                                        <Truck className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                        {o.pickup || o.digital_only ? __('Volver a avisarle') : __('Editar la guía')}
                                    </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onSelect={() => window.setTimeout(onPrint, 0)} data-testid="shop-order-print">
                                    <Printer className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                    {__('Imprimir la hoja')}
                                </DropdownMenuItem>
                                {href && (
                                    <DropdownMenuItem asChild>
                                        <Link to={href}>
                                            <ExternalLink className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                            {__('Abrir el pedido')}
                                        </Link>
                                    </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                {o.status !== 'nuevo' && (
                                    <DropdownMenuItem onSelect={() => go('nuevo')}>
                                        <RotateCcw className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                        {__('Volver a «Nuevo»')}
                                    </DropdownMenuItem>
                                )}
                                {o.status !== 'cancelado' && (
                                    <DropdownMenuItem className="imcrm-text-destructive" onSelect={() => window.setTimeout(() => go('cancelado'), 0)} data-testid="shop-order-cancel">
                                        <Ban className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" />
                                        {__('Cancelar el pedido')}
                                    </DropdownMenuItem>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </div>
        </li>
    );
}
