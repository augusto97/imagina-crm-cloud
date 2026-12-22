import { z } from 'zod';
import { SHOP_ORDER_STATUSES, type ShopOrderStatus } from './shop-logic';

/**
 * v0.1.521 (ADR-S123) — Despachar los pedidos de la tienda: mover el estado
 * con un toque, anotar el envío (transportadora, guía y enlace para seguirlo)
 * y avisarle a quien compró.
 */

/** Las que se sugieren al escribir; se acepta cualquier otra. */
export const SHOP_CARRIERS = ['Servientrega', 'Interrapidísimo', 'Coordinadora', 'Envía', 'TCC', 'Deprisa', '4-72', 'DHL', 'FedEx', 'UPS', 'Mensajero propio'] as const;

const TRACKING_URLS: Record<string, (code: string) => string> = {
    dhl: (c) => `https://www.dhl.com/global-en/home/tracking/tracking-express.html?submit=1&tracking-id=${c}`,
    fedex: (c) => `https://www.fedex.com/fedextrack/?trknbr=${c}`,
    ups: (c) => `https://www.ups.com/track?tracknum=${c}`,
};

/** El enlace de seguimiento de las que lo tienen fijo; null = hay que pegarlo. */
export function shopTrackingUrl(carrier: string, tracking: string): string | null {
    const code = tracking.trim().replace(/\s+/g, '');
    const key = carrier.trim().toLowerCase();
    const make = Object.prototype.hasOwnProperty.call(TRACKING_URLS, key) ? TRACKING_URLS[key] : undefined;
    return make && code ? make(encodeURIComponent(code)) : null;
}

const httpUrl = z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'El enlace tiene que empezar con http:// o https://.');

export const shopShipmentInputSchema = z.object({
    carrier: z.string().trim().max(60).default(''),
    tracking: z.string().trim().max(80).default(''),
    url: httpUrl.default(''),
});
export type ShopShipmentInput = z.infer<typeof shopShipmentInputSchema>;

export const shopOrderStatusInputSchema = z.object({
    status: z.enum(SHOP_ORDER_STATUSES),
    /** Sólo con «Enviado» (sin él, queda el que tenía). */
    shipment: shopShipmentInputSchema.optional(),
    /** Mandarle un correo a quien compró. */
    notify: z.boolean().default(false),
    /** Unas palabras para ese correo (opcional). */
    message: z.string().trim().max(500).default(''),
});
export type ShopOrderStatusInput = z.infer<typeof shopOrderStatusInputSchema>;

/** Cuántos pedidos se mueven de una vez. */
export const SHOP_ORDERS_BULK_MAX = 50;
export const shopOrdersBulkInputSchema = z.object({
    record_ids: z.array(z.number().int().positive()).min(1).max(SHOP_ORDERS_BULK_MAX),
    status: z.enum(SHOP_ORDER_STATUSES),
    notify: z.boolean().default(false),
});
export type ShopOrdersBulkInput = z.infer<typeof shopOrdersBulkInputSchema>;

/** Las pestañas de «Pedidos» del editor de la tienda. */
export const SHOP_ORDER_TABS = ['todo', 'unpaid', 'shipped', 'delivered', 'cancelled', 'all'] as const;
export type ShopOrderTab = (typeof SHOP_ORDER_TABS)[number];
export const SHOP_ORDER_TAB_LABELS: Record<ShopOrderTab, string> = {
    todo: 'Por preparar',
    unpaid: 'Esperando el pago',
    shipped: 'Enviados',
    delivered: 'Entregados',
    cancelled: 'Cancelados',
    all: 'Todos',
};
export function shopOrderTab(raw: unknown): ShopOrderTab {
    return (SHOP_ORDER_TABS as readonly unknown[]).includes(raw) ? (raw as ShopOrderTab) : 'todo';
}

/** Lo que se guarda del envío (y qué avisos ya salieron). */
export interface ShopShipment {
    carrier: string;
    tracking: string;
    url: string;
    shipped_at: string | null;
}

/** Lectura tolerante de lo guardado. */
export function readShopShipment(raw: unknown): ShopShipment | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const s = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
    const url = s(r.url, 500);
    const out: ShopShipment = {
        carrier: s(r.carrier, 60),
        tracking: s(r.tracking, 80),
        url: /^https?:\/\//i.test(url) ? url : '',
        shipped_at: s(r.shipped_at, 40) || null,
    };
    return out.carrier || out.tracking || out.url || out.shipped_at ? out : null;
}

/** «Servientrega · guía 123». */
export function shopShipmentText(s: Pick<ShopShipment, 'carrier' | 'tracking'>): string {
    return [s.carrier, s.tracking ? `guía ${s.tracking}` : ''].filter(Boolean).join(' · ');
}

/** El paso que sigue, para el botón principal; null = ya terminó. */
export function nextShopOrderStatus(status: ShopOrderStatus): ShopOrderStatus | null {
    if (status === 'nuevo') return 'en_preparacion';
    if (status === 'en_preparacion') return 'enviado';
    if (status === 'enviado') return 'entregado';
    return null;
}

/** Cómo se llama cada paso; un pedido que se recoge no se «envía». */
export function shopOrderActionLabel(status: ShopOrderStatus, pickup: boolean): string {
    switch (status) {
        case 'nuevo':
            return 'Volver a «Nuevo»';
        case 'en_preparacion':
            return 'Empezar a preparar';
        case 'enviado':
            return pickup ? 'Listo para recoger' : 'Marcar como enviado';
        case 'entregado':
            return 'Marcar como entregado';
        case 'cancelado':
            return 'Cancelar el pedido';
    }
}

/** Un pedido en la pestaña «Pedidos». */
export interface ShopOrderRowDto {
    record_id: number;
    list_id: number;
    number: string;
    created_at: string;
    status: ShopOrderStatus;
    status_label: string;
    payment_status: string;
    payment_status_label: string;
    payment_method: string;
    payment_label: string;
    total: number;
    currency: string;
    customer: { name: string; email: string; phone: string; address: string; city: string; notes: string };
    delivery: string;
    /** Se recoge en el local (no hay envío). */
    pickup: boolean;
    digital_only: boolean;
    lines: Array<{ text: string; sku: string }>;
    shipment: ShopShipment | null;
    /** Avisos que ya le llegaron a quien compró, por estado (cuándo). */
    notified: Partial<Record<ShopOrderStatus, string>>;
    /** La tienda avisa en cada cambio de estado (`checkout.notify_status`). */
    auto_notify: boolean;
}

export interface ShopOrdersPageDto {
    rows: ShopOrderRowDto[];
    next_cursor: number | null;
    counts: Record<ShopOrderTab, number>;
}

export interface ShopOrdersBulkResult {
    updated: number;
    notified: number;
    failed: Array<{ record_id: number; number: string; message: string }>;
}
