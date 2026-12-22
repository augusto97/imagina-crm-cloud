import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_STATUS_OPTIONS } from '@imagina-base/shared';

import { clientSubscriptionSentence } from '../../../admin/records/layout/PortalPaymentsBlock';
import { cyclesText, frequencyText, proposeSubscriptionChoices, statusOption, statusSentence } from './subscriptionText';

describe('textos de suscripciones', () => {
    it('frecuencia y cuotas en palabras', () => {
        expect(frequencyText(1, 'months')).toBe('cada mes');
        expect(frequencyText(3, 'months')).toBe('cada 3 meses');
        expect(frequencyText(12, 'months')).toBe('cada año');
        expect(frequencyText(15, 'days')).toBe('cada 15 días');
        expect(cyclesText(null)).toBe('hasta que se cancele');
        expect(cyclesText(12)).toBe('12 cuotas');
    });

    it('el estado usa el mismo color que la columna y una frase clara', () => {
        expect(statusOption('past_due').color).toBe(SUBSCRIPTION_STATUS_OPTIONS.past_due.color);
        expect(statusSentence({ status: 'retrying', last_failure_reason: 'Fondos insuficientes', consecutive_failed: 1, cancel_reason: null })).toContain('Fondos insuficientes');
        expect(statusSentence({ status: 'expired', last_failure_reason: null, consecutive_failed: 3, cancel_reason: null })).toContain('suspender');
    });

    it('v0.1.518 — la detenida por falta de pago dice cómo vuelve a cobrar; la pausada avisa si debe', () => {
        const base = { last_failure_reason: null, consecutive_failed: 1, cancel_reason: null, provider: 'mercadopago' };
        expect(statusSentence({ ...base, status: 'expired', provider_status: 'suspended' })).toMatch(/Vencida.*Mercado Pago dejó de cobrarla.*reanudarla/);
        expect(statusSentence({ ...base, status: 'past_due', provider_status: 'suspended' })).toMatch(/En mora.*días de gracia.*reanudarla/);
        expect(statusSentence({ ...base, status: 'expired', provider_status: 'authorized' })).not.toMatch(/reanudarla/);
        expect(statusSentence({ ...base, status: 'paused', last_charge_status: 'rejected' })).toMatch(/quedó sin pagar/);
        expect(statusSentence({ ...base, status: 'paused', last_charge_status: 'approved' })).not.toMatch(/sin pagar/);
    });

    it('v0.1.373 — cada texto nombra a quien cobra (Mercado Pago o PayPal)', () => {
        const pending = { status: 'pending' as const, last_failure_reason: null, consecutive_failed: 0, cancel_reason: null };
        expect(statusSentence({ ...pending, provider: 'paypal' })).toMatch(/PayPal/);
        expect(statusSentence({ ...pending, provider: 'mercadopago' })).not.toMatch(/PayPal/);
        const forClient = { status: 'pending' as const, next_charge_at: null, paid_until: null };
        expect(clientSubscriptionSentence({ ...forClient, provider: 'paypal' })).toMatch(/cuenta de PayPal/);
        expect(clientSubscriptionSentence({ ...forClient, provider: 'mercadopago' })).toMatch(/Mercado Pago/);
        expect(clientSubscriptionSentence({ ...forClient, status: 'retrying', provider: 'paypal' })).toMatch(/PayPal lo vuelve a intentar/);
        // Un dato viejo sin proveedor se lee como Mercado Pago.
        expect(clientSubscriptionSentence(forClient)).toMatch(/Mercado Pago/);
    });

    it('propone las columnas que ya hay y crea las básicas', () => {
        const fields = [
            { id: 1, label: 'Cliente', type: 'text' },
            { id: 2, label: 'Valor mensual', type: 'currency' },
            { id: 3, label: 'Próximo cobro', type: 'date' },
        ];
        const out = proposeSubscriptionChoices(fields, null);
        expect(out.amount).toBe(2);
        expect(out.next_charge).toBe(3);
        expect(out.status).toBe('create');
        expect(out.link).toBe('create');
        expect(out.failed).toBeNull();
    });

    it('lo ya elegido se respeta, también «No guardar»', () => {
        const fields = [{ id: 7, label: 'Estado', type: 'select' }];
        const out = proposeSubscriptionChoices(fields, { status: 7, plan: null, amount: null, next_charge: null, paid_until: null, failed: null, link: 99 });
        expect(out.status).toBe(7);
        expect(out.link).toBeNull();
        expect(out.next_charge).toBeNull();
    });
});
