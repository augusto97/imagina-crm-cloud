/**
 * v0.1.521 (ADR-S124) — Vender más en la tienda, lo PURO: los bloques de la
 * página de inicio, los productos relacionados, los filtros y la compra que
 * quedó sin terminar.
 *
 * Sin zod: lo importa la página pública (el cliente va en línea y chico).
 */
import type { PublicShopProduct } from './shop-logic';

// ── Página de inicio ────────────────────────────────────────────────────

export const SHOP_HOME_BLOCK_TYPES = ['banner', 'collection', 'offers', 'new', 'picks'] as const;
export type ShopHomeBlockType = (typeof SHOP_HOME_BLOCK_TYPES)[number];
export const SHOP_HOME_BLOCK_LABELS: Record<ShopHomeBlockType, string> = {
    banner: 'Banner',
    collection: 'Una categoría',
    offers: 'Ofertas',
    new: 'Lo más nuevo',
    picks: 'Elegidos a mano',
};
/** El título que se ve si la empresa no escribe uno. */
export const SHOP_HOME_BLOCK_TITLES: Record<ShopHomeBlockType, string> = {
    banner: '',
    collection: '',
    offers: 'Ofertas',
    new: 'Lo más nuevo',
    picks: 'Destacados',
};
export const SHOP_HOME_MAX_BLOCKS = 10;
export const SHOP_HOME_MAX_PICKS = 24;

export const SHOP_HOME_LINKS = ['none', 'catalog', 'category', 'product'] as const;
export type ShopHomeLink = (typeof SHOP_HOME_LINKS)[number];

/** Un bloque como lo ve la página: el banner con su foto, los demás con sus productos por id. */
export interface PublicShopHomeBlock {
    id: string;
    type: ShopHomeBlockType;
    title: string;
    text?: string;
    /** Sólo el banner. */
    button?: string;
    /** `img/<clave>` en la página; URL firmada en la vista previa. */
    image?: string | null;
    height?: 'short' | 'medium' | 'tall';
    align?: 'left' | 'center';
    /** 0–80: cuánto se oscurece la foto. */
    overlay?: number;
    link?: { type: ShopHomeLink; category?: string; product_id?: number };
    /** La categoría de «Una categoría» (para «Ver todo»). */
    category?: string;
    /** Los productos, en orden (vacío en un banner). */
    products?: number[];
}

export interface PublicShopHome {
    blocks: PublicShopHomeBlock[];
    /** Debajo de los bloques va el catálogo completo; si no, un botón que lo abre. */
    show_catalog: boolean;
}

type HomeProduct = Pick<PublicShopProduct, 'id' | 'price' | 'compare_price' | 'categories' | 'created_at' | 'stock' | 'variants'>;

/** ¿El producto está en oferta? (el «precio antes» es mayor que el precio, en él o en alguna variante). */
export function shopOnSale(p: Pick<PublicShopProduct, 'price' | 'compare_price' | 'variants'>): boolean {
    const on = (price: number | null, before: number | null): boolean => price !== null && before !== null && before > price;
    return on(p.price, p.compare_price) || (p.variants ?? []).some((v) => on(v.price, v.compare_price));
}

const soldOut = (p: Pick<PublicShopProduct, 'stock'>): boolean => p.stock !== null && p.stock <= 0;

/**
 * Los productos de un bloque. Los agotados no van en una sección armada sola
 * (ofertas, nuevos, categoría): ocupan el lugar de lo que sí se puede comprar.
 * Los elegidos a mano se respetan tal cual.
 */
export function shopHomeBlockProducts(
    b: { type: ShopHomeBlockType; category: string; product_ids: readonly number[]; limit: number },
    products: readonly HomeProduct[],
): number[] {
    if (b.type === 'banner') return [];
    if (b.type === 'picks') {
        const known = new Set(products.map((p) => p.id));
        return [...new Set(b.product_ids)].filter((id) => known.has(id)).slice(0, SHOP_HOME_MAX_PICKS);
    }
    let list = products.filter((p) => !soldOut(p));
    if (b.type === 'collection') list = list.filter((p) => p.categories.includes(b.category));
    if (b.type === 'offers') list = list.filter((p) => shopOnSale(p));
    if (b.type === 'new') list = [...list].sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : y.id - x.id));
    return list.slice(0, b.limit).map((p) => p.id);
}

// ── Relacionados ────────────────────────────────────────────────────────

export interface PublicShopRelated {
    product: boolean;
    cart: boolean;
    title: string;
    /** Completar con productos de la misma categoría cuando no alcanzan los elegidos. */
    fill: boolean;
    limit: number;
}

export type RelatedProduct = Pick<PublicShopProduct, 'id' | 'categories' | 'stock' | 'price'> & { related?: number[] };

/**
 * Qué más mostrar al lado de unos productos (la ficha pasa uno, el carrito
 * varios): primero los elegidos a mano, en su orden; después, si se completa,
 * los de las mismas categorías (los que comparten más van antes). Nunca los
 * que ya están ni los agotados o sin precio.
 */
export function shopRelatedProducts(of: readonly RelatedProduct[], products: readonly RelatedProduct[], o: { fill: boolean; limit: number }): number[] {
    if (of.length === 0 || o.limit <= 0) return [];
    const own = new Set(of.map((p) => p.id));
    const byId = new Map(products.map((p) => [p.id, p]));
    const ok = (p: RelatedProduct | undefined): p is RelatedProduct => !!p && !own.has(p.id) && !soldOut(p) && p.price !== null;
    const out: number[] = [];
    const add = (id: number): void => {
        if (out.length < o.limit && !out.includes(id) && ok(byId.get(id))) out.push(id);
    };
    for (const p of of) for (const id of p.related ?? []) add(id);
    if (o.fill && out.length < o.limit) {
        const cats = new Set(of.flatMap((p) => p.categories));
        if (cats.size > 0) {
            products
                .map((p, i) => ({ p, i, n: p.categories.filter((c) => cats.has(c)).length }))
                .filter((x) => x.n > 0)
                .sort((a, b) => b.n - a.n || a.i - b.i)
                .forEach((x) => add(x.p.id));
        }
    }
    return out;
}

// ── Filtros ─────────────────────────────────────────────────────────────

/** Con menos productos que esto, los filtros estorban más de lo que ayudan. */
export const SHOP_FILTERS_MIN_PRODUCTS = 6;

export interface ShopFacets {
    /** Del precio más bajo al más alto (null = no hay nada que filtrar). */
    price: { min: number; max: number } | null;
    /** Los atributos de las variantes (Talla, Color…) con sus valores en orden. */
    attributes: Array<{ name: string; values: string[] }>;
    /** Hay productos en oferta y otros que no. */
    offers: boolean;
}

export interface ShopFilters {
    min: number | null;
    max: number | null;
    offers: boolean;
    /** Atributo → valores elegidos (cualquiera de ellos sirve). */
    attributes: Record<string, string[]>;
}

type FacetProduct = Pick<PublicShopProduct, 'price' | 'compare_price' | 'variants' | 'options' | 'stock'>;

export function emptyShopFilters(): ShopFilters {
    return { min: null, max: null, offers: false, attributes: Object.create(null) as Record<string, string[]> };
}

export function countShopFilters(f: ShopFilters): number {
    return (f.min !== null || f.max !== null ? 1 : 0) + (f.offers ? 1 : 0) + Object.values(f.attributes).filter((v) => v.length > 0).length;
}

/** Los precios de un producto: el suyo, o los de sus variantes. */
function pricesOf(p: Pick<PublicShopProduct, 'price' | 'variants'>): number[] {
    const list = p.variants && p.variants.length > 0 ? p.variants.map((v) => v.price) : [p.price];
    return list.filter((x): x is number => x !== null);
}

/** Qué filtros tienen sentido con estos productos (sólo se ofrece lo que separa). */
export function shopFacets(products: readonly FacetProduct[], on: { price: boolean; attributes: boolean }): ShopFacets {
    const none: ShopFacets = { price: null, attributes: [], offers: false };
    if (products.length < SHOP_FILTERS_MIN_PRODUCTS) return none;
    let price: ShopFacets['price'] = null;
    let offers = false;
    if (on.price) {
        const all = products.flatMap(pricesOf);
        const min = Math.min(...all);
        const max = Math.max(...all);
        if (all.length > 1 && max > min) price = { min, max };
        const sale = products.filter((p) => shopOnSale(p)).length;
        offers = sale > 0 && sale < products.length;
    }
    const attributes: ShopFacets['attributes'] = [];
    if (on.attributes) {
        const byName = new Map<string, string[]>();
        for (const p of products) {
            for (const o of p.options ?? []) {
                const values = byName.get(o.name) ?? [];
                for (const v of o.values) if (!values.includes(v)) values.push(v);
                byName.set(o.name, values);
            }
        }
        for (const [name, values] of byName) if (values.length > 1) attributes.push({ name, values: values.slice(0, 40) });
    }
    return { price, attributes, offers };
}

/**
 * ¿El producto pasa los filtros? Con variantes tiene que haber UNA que cumpla
 * todo a la vez (la talla M en rojo dentro del precio), no una por filtro.
 */
export function shopMatchesFilters(p: FacetProduct, f: ShopFilters): boolean {
    const inPrice = (x: number | null): boolean => {
        if (f.min === null && f.max === null) return true;
        return x !== null && (f.min === null || x >= f.min) && (f.max === null || x <= f.max);
    };
    if (f.offers && !shopOnSale(p)) return false;
    const wanted = Object.entries(f.attributes).filter(([, v]) => v.length > 0);
    if (!p.variants || p.variants.length === 0) return wanted.length === 0 && inPrice(p.price);
    const names = (p.options ?? []).map((o) => o.name);
    if (wanted.some(([name]) => !names.includes(name))) return false;
    return p.variants.some((v) => inPrice(v.price) && wanted.every(([name, values]) => values.includes(v.values[names.indexOf(name)] ?? '')));
}

// ── La compra sin terminar ──────────────────────────────────────────────

export const SHOP_RECOVER_HOURS_DEFAULT = 3;
export const SHOP_RECOVER_HOURS_MAX = 72;
export const SHOP_RECOVER_SUBJECT_DEFAULT = 'Dejaste algo en tu carrito';
export const SHOP_RECOVER_MESSAGE_DEFAULT = 'Guardamos los productos que elegiste. Si quieres terminar la compra, están a un toque.';
/** Lo que la persona marca (nunca viene marcado): es su autorización para que le escriban. */
export const SHOP_RECOVER_CONSENT_TEXT = 'Guardar mi carrito y avisarme (por correo o WhatsApp) si no termino la compra';
/** Después de recordarle a alguien, no se le vuelve a escribir en estos días. */
export const SHOP_RECOVER_QUIET_DAYS = 7;
/** Un carrito sin movimiento se borra a los días (es un dato personal: no se guarda de más). */
export const SHOP_CART_KEEP_DAYS = 30;

export const SHOP_CART_STATUSES = ['abierto', 'avisado', 'recuperado', 'comprado', 'baja'] as const;
export type ShopCartStatus = (typeof SHOP_CART_STATUSES)[number];
export const SHOP_CART_STATUS_LABELS: Record<ShopCartStatus, string> = {
    abierto: 'Sin terminar',
    avisado: 'Se le recordó',
    recuperado: 'Compró tras el recordatorio',
    comprado: 'Compró',
    baja: 'Pidió no recibir avisos',
};

/** `?carrito=<código>` (y `&avisos=no` para dejar de recibirlos). */
export const SHOP_CART_CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;
