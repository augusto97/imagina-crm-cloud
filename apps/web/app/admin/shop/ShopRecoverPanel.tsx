import { Loader2, MessageCircle, ShoppingCart, Trash2 } from 'lucide-react';
import { SHOP_CART_KEEP_DAYS, SHOP_RECOVER_CONSENT_TEXT, SHOP_RECOVER_HOURS_MAX, SHOP_RECOVER_MESSAGE_DEFAULT, SHOP_RECOVER_SUBJECT_DEFAULT, formatShopMoney, type ShopCartDto, type ShopConfig, type ShopCouponDto } from '@imagina-base/shared';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatDateTime, getTenantFormat } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';

import { PanelBody, SubSection, SwitchRow } from '../widgets/widgetUi';
import { Field, type Patch } from './ShopPanels';
import { useDeleteShopCart, useShopCarts } from './useShops';

/**
 * v0.1.521 (ADR-S124) — Carritos sin terminar: un correo, una sola vez, a
 * quien marcó la casilla en el pago; y la lista para escribirle por WhatsApp.
 */

const HOURS = [1, 3, 6, 12, 24, 48, SHOP_RECOVER_HOURS_MAX];

function CartRow({ cart, money, onRemove }: { cart: ShopCartDto; money: (n: number) => string; onRemove: () => void }): JSX.Element {
    const when =
        cart.status === 'abierto' && cart.remind_at
            ? sprintf(__('Se le escribe el %s'), formatDateTime(parseUtcDate(cart.remind_at)))
            : cart.reminded_at
              ? sprintf(__('Se le escribió el %s'), formatDateTime(parseUtcDate(cart.reminded_at)))
              : formatDateTime(parseUtcDate(cart.updated_at));
    const who = cart.name || cart.email;
    return (
        <li className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3" data-testid="shop-cart-row">
            <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-2">
                <div className="imcrm-min-w-0">
                    <p className="imcrm-truncate imcrm-text-[13px] imcrm-font-medium">{who}</p>
                    {cart.name && <p className="imcrm-truncate imcrm-text-[11.5px] imcrm-text-muted-foreground">{cart.email}</p>}
                </div>
                <strong className="imcrm-shrink-0 imcrm-text-[13px]">{money(cart.total)}</strong>
            </div>
            <p className="imcrm-text-[12px] imcrm-text-muted-foreground">{cart.items.join(' · ')}</p>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <Badge variant={cart.status === 'recuperado' || cart.status === 'comprado' ? 'success' : 'secondary'}>{__(cart.status_label)}</Badge>
                <span className="imcrm-text-[11.5px] imcrm-text-muted-foreground">{when}</span>
                <span className="imcrm-ml-auto imcrm-flex imcrm-items-center imcrm-gap-1">
                    {cart.whatsapp_url && (
                        <Button asChild variant="outline" size="sm" className="imcrm-h-7">
                            <a href={cart.whatsapp_url} target="_blank" rel="noopener noreferrer" aria-label={sprintf(__('Escribirle a %s por WhatsApp'), who)} data-testid="shop-cart-whatsapp">
                                <MessageCircle className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('WhatsApp')}
                            </a>
                        </Button>
                    )}
                    <Button variant="ghost" size="icon" className="imcrm-h-7 imcrm-w-7" onClick={onRemove} aria-label={sprintf(__('Borrar el carrito de %s'), who)} data-testid="shop-cart-remove">
                        <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                    </Button>
                </span>
            </div>
        </li>
    );
}

export function RecoverPanel({ shopId, config, patch, coupons }: { shopId: number; config: ShopConfig; patch: Patch; coupons: ShopCouponDto[] }): JSX.Element {
    const r = config.recover;
    const set = (p: Partial<ShopConfig['recover']>): void => patch((c) => ({ ...c, recover: { ...c.recover, ...p } }));
    const carts = useShopCarts(shopId);
    const remove = useDeleteShopCart(shopId);
    const confirm = useConfirm();
    const toast = useToast();
    const money = (n: number): string => formatShopMoney(n, carts.data?.currency ?? config.currency, getTenantFormat().number_format);
    const active = coupons.filter((c) => c.active);
    const known = r.coupon === '' || active.some((c) => c.code === r.coupon);
    const n = carts.data?.counts;
    return (
        <PanelBody testId="shop-recover-panel" tour="shop-recover">
            <SubSection title={__('Recordatorio')}>
                <SwitchRow
                    label={__('Escribirle a quien no terminó')}
                    hint={sprintf(__('En el pago aparece una casilla sin marcar: «%s». Sólo se guarda y se le escribe a quien la marca.'), SHOP_RECOVER_CONSENT_TEXT)}
                    checked={r.enabled}
                    onChange={(enabled) => set({ enabled })}
                    testId="shop-recover-on"
                />
                {r.enabled && (
                    <>
                        <Field label={__('Cuándo')} hint={__('Un solo correo por carrito. Sale en horario permitido: de lunes a viernes de 8 a. m. a 7 p. m. y sábados de 8 a. m. a 3 p. m.; nunca domingos ni festivos.')}>
                            <Select value={String(r.after_hours)} onChange={(e) => set({ after_hours: Number(e.target.value) })} data-testid="shop-recover-hours">
                                {[...new Set([...HOURS, r.after_hours])]
                                    .sort((a, b) => a - b)
                                    .map((h) => (
                                        <option key={h} value={h}>
                                            {h === 1 ? __('1 hora después') : h % 24 === 0 && h > 24 ? sprintf(__('%d días después'), h / 24) : sprintf(__('%d horas después'), h)}
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                        <Field label={__('Asunto')}>
                            <Input value={r.subject} maxLength={120} placeholder={SHOP_RECOVER_SUBJECT_DEFAULT} onChange={(e) => set({ subject: e.target.value })} />
                        </Field>
                        <Field label={__('Mensaje')} hint={__('Debajo van sus productos, el total, el botón para volver a su carrito y el enlace para no recibir más avisos.')}>
                            <Textarea value={r.message} maxLength={600} rows={3} placeholder={SHOP_RECOVER_MESSAGE_DEFAULT} onChange={(e) => set({ message: e.target.value })} data-testid="shop-recover-message" />
                        </Field>
                        <Field label={__('Cupón')} hint={active.length === 0 && known ? __('Crea uno en Cupones si quieres darle un empujón.') : __('Queda aplicado al volver por el enlace.')}>
                            <Select value={r.coupon} onChange={(e) => set({ coupon: e.target.value })} data-testid="shop-recover-coupon">
                                <option value="">{__('Sin cupón')}</option>
                                {!known && <option value={r.coupon}>{sprintf(__('%s (ya no está activo: no se manda)'), r.coupon)}</option>}
                                {active.map((c) => (
                                    <option key={c.id} value={c.code}>
                                        {c.code}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </>
                )}
            </SubSection>
            {(r.enabled || (carts.data?.carts.length ?? 0) > 0) && (
                <SubSection title={__('Los últimos 30 días')} hint={sprintf(__('Los que guardaron sus datos. Un carrito sin movimiento se borra solo a los %d días.'), SHOP_CART_KEEP_DAYS)} testId="shop-carts">
                    {n && (
                        <dl className="imcrm-m-0 imcrm-grid imcrm-grid-cols-3 imcrm-gap-2 imcrm-text-center">
                            {[
                                [__('Sin terminar'), String(n.open)],
                                [__('Avisados'), String(n.reminded)],
                                [__('Recuperados'), n.recovered > 0 ? `${n.recovered} · ${money(carts.data!.recovered_total)}` : '0'],
                            ].map(([label, value]) => (
                                <div key={label} className="imcrm-flex imcrm-flex-col-reverse imcrm-rounded-lg imcrm-bg-muted/50 imcrm-px-2 imcrm-py-2">
                                    <dt className="imcrm-text-[11.5px] imcrm-text-muted-foreground">{label}</dt>
                                    <dd className="imcrm-m-0 imcrm-text-[14px] imcrm-font-semibold">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                    {carts.isLoading && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin imcrm-text-muted-foreground" aria-label={__('Cargando')} />}
                    {loadFailed(carts) && <p className="imcrm-text-[12.5px] imcrm-text-destructive">{__('No se pudieron cargar los carritos.')}</p>}
                    {carts.data?.carts.length === 0 && (
                        <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-3 imcrm-py-3 imcrm-text-[12.5px] imcrm-text-muted-foreground">
                            <ShoppingCart className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                            {__('Todavía nadie dejó una compra a medias con sus datos.')}
                        </p>
                    )}
                    {(carts.data?.carts.length ?? 0) > 0 && (
                        <ul className="imcrm-m-0 imcrm-flex imcrm-list-none imcrm-flex-col imcrm-gap-2 imcrm-p-0">
                            {carts.data!.carts.map((c) => (
                                <CartRow
                                    key={c.id}
                                    cart={c}
                                    money={money}
                                    onRemove={async () => {
                                        const ok = await confirm({ title: __('¿Borrar este carrito?'), description: __('Se borran sus datos y no se le escribe. No afecta los pedidos que haya hecho.'), confirmLabel: __('Borrar'), destructive: true });
                                        if (ok) remove.mutate(c.id, { onError: (e) => toast.error(__('No se pudo borrar'), e instanceof Error ? e.message : undefined) });
                                    }}
                                />
                            ))}
                        </ul>
                    )}
                </SubSection>
            )}
        </PanelBody>
    );
}
