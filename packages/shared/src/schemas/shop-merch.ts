import { z } from 'zod';
import { SHOP_ITEM_ID_RE, SHOP_MAX_LINES, SHOP_MAX_QTY, normalizeCouponCode } from './shop-logic';
import {
    SHOP_HOME_BLOCK_TYPES,
    SHOP_HOME_LINKS,
    SHOP_HOME_MAX_BLOCKS,
    SHOP_HOME_MAX_PICKS,
    SHOP_RECOVER_HOURS_DEFAULT,
    SHOP_RECOVER_HOURS_MAX,
    SHOP_RECOVER_MESSAGE_DEFAULT,
    SHOP_RECOVER_SUBJECT_DEFAULT,
    type ShopCartStatus,
} from './shop-merch-logic';

export * from './shop-merch-logic';

/**
 * v0.1.521 (ADR-S124) — La configuración de «vender más»: la página de inicio,
 * los relacionados, los filtros y el recordatorio de la compra sin terminar.
 * Se lee tolerante, como el resto de la tienda (`readShopConfig`).
 */

const refId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const nullableRef = refId.nullable().catch(null).default(null);
const text = (max: number, def = '') => z.string().trim().max(max).catch(def).prefault(def);

export const shopHomeBlockSchema = z.object({
    id: z.string().regex(SHOP_ITEM_ID_RE),
    type: z.enum(SHOP_HOME_BLOCK_TYPES),
    active: z.boolean().catch(true).default(true),
    title: text(80),
    text: text(240),
    /** Banner: el botón (vacío = sin botón; toda la imagen lleva al enlace). */
    button: text(40),
    image_file_id: nullableRef,
    height: z.enum(['short', 'medium', 'tall']).catch('medium').default('medium'),
    align: z.enum(['left', 'center']).catch('left').default('left'),
    overlay: z.number().int().min(0).max(80).catch(35).default(35),
    link: z.enum(SHOP_HOME_LINKS).catch('catalog').default('catalog'),
    link_category: text(80),
    link_product_id: nullableRef,
    /** «Una categoría»: cuál. */
    category: text(80),
    /** «Elegidos a mano», en orden. */
    product_ids: z.array(refId).max(SHOP_HOME_MAX_PICKS).catch([]).default([]),
    /** Cuántos muestra como máximo (menos los elegidos a mano). */
    limit: z.number().int().min(2).max(24).catch(8).default(8),
});
export type ShopHomeBlock = z.infer<typeof shopHomeBlockSchema>;

export const shopHomeSchema = z.object({
    blocks: z.array(shopHomeBlockSchema).max(SHOP_HOME_MAX_BLOCKS).catch([]).default([]),
    show_catalog: z.boolean().catch(true).default(true),
});
export type ShopHome = z.infer<typeof shopHomeSchema>;

/** Un bloque que no se entiende se descarta sin tirar los demás. */
export function readShopHome(raw: unknown): ShopHome {
    const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const blocks: ShopHomeBlock[] = [];
    const seen = new Set<string>();
    for (const b of Array.isArray(obj.blocks) ? obj.blocks : []) {
        const p = shopHomeBlockSchema.safeParse(b);
        if (!p.success || seen.has(p.data.id)) continue;
        seen.add(p.data.id);
        blocks.push(p.data);
        if (blocks.length >= SHOP_HOME_MAX_BLOCKS) break;
    }
    return { blocks, show_catalog: obj.show_catalog !== false };
}

export const shopRelatedSchema = z.object({
    /** En la ficha del producto. */
    product: z.boolean().catch(false).default(false),
    /** En el carrito. */
    cart: z.boolean().catch(false).default(false),
    title: text(60, 'También te puede gustar'),
    /** Completar con los de la misma categoría. */
    fill: z.boolean().catch(true).default(true),
    limit: z.number().int().min(2).max(12).catch(4).default(4),
});
export type ShopRelated = z.infer<typeof shopRelatedSchema>;

export const shopFiltersSchema = z.object({
    price: z.boolean().catch(false).default(false),
    attributes: z.boolean().catch(false).default(false),
});
export type ShopFiltersConfig = z.infer<typeof shopFiltersSchema>;

export const shopRecoverSchema = z.object({
    enabled: z.boolean().catch(false).default(false),
    after_hours: z.number().int().min(1).max(SHOP_RECOVER_HOURS_MAX).catch(SHOP_RECOVER_HOURS_DEFAULT).default(SHOP_RECOVER_HOURS_DEFAULT),
    subject: text(120, SHOP_RECOVER_SUBJECT_DEFAULT),
    message: text(600, SHOP_RECOVER_MESSAGE_DEFAULT),
    /** Un cupón de la tienda que va en el correo (vacío = sin cupón). */
    coupon: z
        .string()
        .transform(normalizeCouponCode)
        .catch('')
        .prefault(''),
});
export type ShopRecover = z.infer<typeof shopRecoverSchema>;

/** Las fotos de los bloques que se muestran (para servirlas y para revisar quién las puede usar). */
export function shopHomeFileIds(home: ShopHome): number[] {
    return [...new Set(home.blocks.filter((b) => b.type === 'banner' && b.image_file_id !== null).map((b) => b.image_file_id!))];
}

// ── Guardar el carrito de quien no terminó ──────────────────────────────

export const publicShopCartSaveSchema = z.object({
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    name: z.string().trim().max(120).default(''),
    phone: z.string().trim().max(40).default(''),
    lines: z
        .array(z.object({ product_id: refId, qty: z.number().positive().max(SHOP_MAX_QTY) }))
        .min(1)
        .max(SHOP_MAX_LINES),
    /** La casilla: sin marcarla no se guarda nada. */
    consent: z.literal(true),
    /** El sello firmado de la página (el mismo del pedido). */
    stamp: z.string().max(200).default(''),
    /** Campo trampa. */
    website: z.string().max(200).optional(),
});
export type PublicShopCartSaveInput = z.infer<typeof publicShopCartSaveSchema>;

export interface PublicShopCartRestore {
    lines: Array<{ product_id: number; qty: number }>;
    coupon: string;
}

// ── En el editor ────────────────────────────────────────────────────────

export interface ShopCartDto {
    id: number;
    status: ShopCartStatus;
    status_label: string;
    name: string;
    email: string;
    phone: string;
    items: string[];
    total: number;
    currency: string;
    created_at: string;
    updated_at: string;
    /** Cuándo se le escribirá (null = no se le escribe). */
    remind_at: string | null;
    reminded_at: string | null;
    /** El chat de WhatsApp con el mensaje escrito (null = no dejó un celular que sirva). */
    whatsapp_url: string | null;
}

export interface ShopCartsDto {
    carts: ShopCartDto[];
    /** De los últimos 30 días. */
    counts: { open: number; reminded: number; recovered: number };
    recovered_total: number;
    currency: string;
}
