import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { formatShopMoney, type ShopOrderRowDto } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';
import { formatDateTimeStr, getTenantFormat } from '@/lib/tenantFormat';

let cleanup: (() => void) | null = null;

/**
 * v0.1.521 (ADR-S123) — La hoja para preparar cada pedido (una por página):
 * a quién va, cómo se entrega, qué lleva y cuánto hay que cobrar al entregar.
 * Se imprime la página misma con el resto oculto (`globals.css`, `@media
 * print`): nada de ventanas nuevas, que el navegador bloquea. Va en su propia
 * raíz: la hoja no depende de lo que pase en la pantalla mientras se imprime.
 */
export function printShopOrders(orders: ReadonlyArray<ShopOrderRowDto>, shopName: string): void {
    if (orders.length === 0) return;
    // Una hoja anterior que el navegador no avisó que terminó.
    cleanup?.();
    const node = document.createElement('div');
    node.className = 'imcrm-print-root';
    node.dataset.testid = 'shop-print';
    document.body.appendChild(node);
    const root = createRoot(node);
    flushSync(() => root.render(<Sheet orders={orders} shopName={shopName} />));
    document.body.classList.add('imcrm-printing');
    const done = (): void => {
        window.removeEventListener('afterprint', done);
        cleanup = null;
        document.body.classList.remove('imcrm-printing');
        root.unmount();
        node.remove();
    };
    cleanup = done;
    window.addEventListener('afterprint', done);
    window.print();
}

function Sheet({ orders, shopName }: { orders: ReadonlyArray<ShopOrderRowDto>; shopName: string }): JSX.Element {
    const fmt = getTenantFormat().number_format;
    return (
        <>
            {orders.map((o) => {
                const where = [o.customer.address, o.customer.city].filter(Boolean).join(', ');
                const toCollect = o.payment_status !== 'pagado' && o.payment_method === 'cod';
                return (
                    <article key={o.record_id} className="imcrm-print-page">
                        <header>
                            <div>
                                <p className="k">{shopName}</p>
                                <h1>{sprintf(__('Pedido %s'), o.number)}</h1>
                            </div>
                            <p>{formatDateTimeStr(o.created_at)}</p>
                        </header>
                        <section className="cols">
                            <div>
                                <p className="k">{__('Para')}</p>
                                <p className="b">{o.customer.name}</p>
                                {where && <p>{where}</p>}
                                {o.customer.phone && <p>{o.customer.phone}</p>}
                            </div>
                            <div>
                                <p className="k">{__('Entrega')}</p>
                                <p className="b">{o.digital_only ? __('Descarga digital') : o.delivery || '—'}</p>
                                {o.shipment && (o.shipment.carrier || o.shipment.tracking) && <p>{[o.shipment.carrier, o.shipment.tracking].filter(Boolean).join(' · ')}</p>}
                                <p>{`${o.payment_label} · ${o.payment_status_label}`}</p>
                            </div>
                        </section>
                        <table>
                            <thead>
                                <tr>
                                    <th className="chk">{__('Listo')}</th>
                                    <th>{__('Producto')}</th>
                                    <th>{__('SKU')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {o.lines.map((l, i) => (
                                    <tr key={i}>
                                        <td className="chk">
                                            <span className="box" />
                                        </td>
                                        <td>{l.text}</td>
                                        <td>{l.sku}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {o.customer.notes && (
                            <p className="note">
                                <strong>{__('Nota de quien compró:')}</strong> {o.customer.notes}
                            </p>
                        )}
                        <p className="total">{toCollect ? sprintf(__('Cobrar al entregar: %s'), formatShopMoney(o.total, o.currency, fmt)) : sprintf(__('Total: %s'), formatShopMoney(o.total, o.currency, fmt))}</p>
                    </article>
                );
            })}
        </>
    );
}
