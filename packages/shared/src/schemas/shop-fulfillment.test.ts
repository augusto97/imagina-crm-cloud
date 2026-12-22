import { describe, expect, it } from 'vitest';
import { nextShopOrderStatus, readShopShipment, shopOrderActionLabel, shopOrderStatusInputSchema, shopOrderTab, shopShipmentText, shopTrackingUrl } from './shop-fulfillment';

describe('despachar pedidos', () => {
    it('el paso que sigue, y se nombra según haya envío o se recoja', () => {
        expect(nextShopOrderStatus('nuevo')).toBe('en_preparacion');
        expect(nextShopOrderStatus('en_preparacion')).toBe('enviado');
        expect(nextShopOrderStatus('enviado')).toBe('entregado');
        expect(nextShopOrderStatus('entregado')).toBeNull();
        expect(nextShopOrderStatus('cancelado')).toBeNull();
        expect(shopOrderActionLabel('enviado', false)).toBe('Marcar como enviado');
        expect(shopOrderActionLabel('enviado', true)).toBe('Listo para recoger');
    });

    it('arma el enlace sólo de las transportadoras que lo tienen fijo', () => {
        expect(shopTrackingUrl('FedEx', '12 34')).toBe('https://www.fedex.com/fedextrack/?trknbr=1234');
        expect(shopTrackingUrl('Servientrega', '123')).toBeNull();
        expect(shopTrackingUrl('UPS', '  ')).toBeNull();
        expect(shopTrackingUrl('constructor', '1')).toBeNull();
    });

    it('no acepta un enlace que no sea http', () => {
        const base = { status: 'enviado', shipment: { carrier: 'TCC', tracking: '1' } };
        expect(shopOrderStatusInputSchema.safeParse({ ...base, shipment: { ...base.shipment, url: 'javascript:alert(1)' } }).success).toBe(false);
        expect(shopOrderStatusInputSchema.parse({ ...base, shipment: { ...base.shipment, url: 'https://tcc.com.co/x' } }).notify).toBe(false);
        expect(readShopShipment({ url: 'javascript:alert(1)', tracking: 'A1' })).toEqual({ carrier: '', tracking: 'A1', url: '', shipped_at: null });
        expect(readShopShipment({})).toBeNull();
    });

    it('textos y pestañas', () => {
        expect(shopShipmentText({ carrier: 'Envía', tracking: '99' })).toBe('Envía · guía 99');
        expect(shopOrderTab('shipped')).toBe('shipped');
        expect(shopOrderTab('x')).toBe('todo');
    });
});
