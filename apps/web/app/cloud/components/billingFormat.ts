import type { PaymentProvider, PlanPrice } from '@imagina-base/shared';

/** Formatos y precios de la suscripción (el panel de Suscripción y la ventana «Mejorar plan»). */
export const PROVIDER_LABELS: Record<PaymentProvider, string> = {
    paypal: 'PayPal',
    mercadopago: 'Mercado Pago',
};
export const COP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function money(amount: number, currency: string): string {
    return currency === 'USD' ? USD.format(amount) : COP.format(amount);
}

/** Un proveedor sólo aplica si el plan tiene precio en su moneda. */
export function priceFor(p: PlanPrice, provider: PaymentProvider): number | null {
    return provider === 'paypal' ? p.usd : p.cop;
}

export function providerCurrency(provider: PaymentProvider): 'USD' | 'COP' {
    return provider === 'paypal' ? 'USD' : 'COP';
}
