import { groupNumberPlain } from './shop-number';
import {
    SHOP_MAX_QTY,
    roundShopQty,
    shopQtyCap,
    shopQtyText,
    snapShopQty,
    type ShopQtyRule,
    type ShopUnit,
} from './shop-units';
import type { RichNode } from './rich-text';
import type { PublicDirectTags } from './conversion-logic';
import type { PublicDataConsent } from './data-consent';
import type { PublicFormCaptcha } from './form';
import type { FieldType } from './field';
import type { ShopCatalogFields, ShopCustomer, ShopDisplay, ShopPolicies, ShopSeller, ShopTexts } from './shop';
import type { ShopDesignCheckout, ShopDesignProduct } from './shop-design';
import type { TenantFormat } from './tenant';
import type { PublicShopCheckoutFields } from './shop-checkout-fields';
import type { PublicShopHome, PublicShopRelated } from './shop-merch-logic';

/**
 * v0.1.412 (ADR-S103) — La lógica PURA de la tienda, sin validadores: la usan
 * el servidor, el editor y la página pública (que no carga zod). El precio,
 * el stock y el total los decide SIEMPRE el servidor con estas funciones; el
 * navegador sólo muestra una estimación.
 */

export const SHOP_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const SHOP_ORDER_TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
export const SHOP_ITEM_ID_RE = /^[a-z0-9]{1,16}$/;

/** Cuántos productos muestra una tienda (catálogos chicos y medianos). */
export const SHOP_MAX_PUBLIC_PRODUCTS = 600;
/** Productos distintos en un pedido. */
export const SHOP_MAX_LINES = 50;
/** Unidades de un mismo producto en un pedido. */
/** v0.1.429 — El tope de una línea vive en `shop-units` (`SHOP_MAX_QTY`). */
export * from './shop-units';
/** v0.1.430 — Lo que se pide al pagar (datos fijos y preguntas propias). */
export * from './shop-checkout-fields';
export const SHOP_MAX_DELIVERY_METHODS = 10;
/** v0.1.415 — Zonas de envío por forma de entrega (barrios, ciudades, regiones). */
export const SHOP_MAX_DELIVERY_ZONES = 40;
/** v0.1.415 — Cupones por tienda. */
export const SHOP_MAX_COUPONS = 200;
/** Un código: letras, números, guion y guion bajo (se guarda en mayúsculas). */
export const SHOP_COUPON_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
export const SHOP_COUPON_KINDS = ['percent', 'fixed', 'free_shipping'] as const;
export type ShopCouponKind = (typeof SHOP_COUPON_KINDS)[number];
export const SHOP_COUPON_KIND_LABELS: Record<ShopCouponKind, string> = {
    percent: 'Porcentaje de descuento',
    fixed: 'Monto fijo de descuento',
    free_shipping: 'Envío gratis',
};

/** «  verano-20 » → «VERANO-20»; lo que no sirve como código → ''. */
export function normalizeCouponCode(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const code = raw.trim().toUpperCase().replace(/\s+/g, '');
    return SHOP_COUPON_CODE_RE.test(code) ? code : '';
}
/** Fotos por producto que se muestran. */
export const SHOP_MAX_IMAGES = 8;
/** v0.1.414 — Atributos que distinguen las variantes (talla, color, material). */
export const SHOP_MAX_VARIANT_ATTRIBUTES = 3;
/** v0.1.414 — Variantes por producto que muestra la tienda (las demás no se venden). */
export const SHOP_MAX_VARIANTS = 60;
/** v0.1.414 — Variantes que crea el generador de una vez. */
export const SHOP_MAX_GENERATED_VARIANTS = 60;
/** Los tipos de campo que sirven como atributo de una variante. */
export const SHOP_VARIANT_ATTRIBUTE_TYPES = ['select', 'text'] as const;
/** Anchos de las miniaturas que sirve la tienda. */
export const SHOP_IMAGE_WIDTHS = [160, 320, 640, 1200, 1600] as const;
export type ShopImageWidth = (typeof SHOP_IMAGE_WIDTHS)[number];

const PHONE_RE = /^\+[1-9]\d{6,14}$/;

export const SHOP_WHATSAPP_DEFAULT_INTRO = 'Hola, quiero hacer este pedido:';

// ── Estados del pedido ──────────────────────────────────────────────────

/** Lo que maneja el equipo (columna «Estado del pedido», editable). */
export const SHOP_ORDER_STATUSES = ['nuevo', 'en_preparacion', 'enviado', 'entregado', 'cancelado'] as const;
export type ShopOrderStatus = (typeof SHOP_ORDER_STATUSES)[number];
export const SHOP_ORDER_STATUS_LABELS: Record<ShopOrderStatus, string> = {
    nuevo: 'Nuevo',
    en_preparacion: 'En preparación',
    enviado: 'Enviado',
    entregado: 'Entregado',
    cancelado: 'Cancelado',
};
export const SHOP_ORDER_STATUS_COLORS: Record<ShopOrderStatus, string> = {
    nuevo: '#2563eb',
    en_preparacion: '#d97706',
    enviado: '#7c3aed',
    entregado: '#16a34a',
    cancelado: '#6b7280',
};

/** Lo que escribe la tienda (columna «Estado del pago», protegida). */
export const SHOP_PAYMENT_STATUSES = ['pendiente', 'pagado', 'vencido', 'reembolsado'] as const;
export type ShopPaymentStatus = (typeof SHOP_PAYMENT_STATUSES)[number];
export const SHOP_PAYMENT_STATUS_LABELS: Record<ShopPaymentStatus, string> = {
    pendiente: 'Pendiente de pago',
    pagado: 'Pagado',
    vencido: 'No se pagó',
    reembolsado: 'Reembolsado',
};
export const SHOP_PAYMENT_STATUS_COLORS: Record<ShopPaymentStatus, string> = {
    pendiente: '#d97706',
    pagado: '#16a34a',
    vencido: '#6b7280',
    reembolsado: '#dc2626',
};

/**
 * `subscription` (v0.1.417): el producto se paga con débito automático
 * (Mercado Pago o PayPal de la empresa); el pedido queda pagado cuando la
 * persona autoriza su tarjeta.
 *
 * `free` (v0.1.416): un pedido de total cero (un descargable gratis, un cupón
 * del 100 %) no se paga: queda pagado al hacerlo. Nunca se elige; lo decide el
 * servidor con la cuenta del carrito.
 */
export const SHOP_PAYMENT_METHODS = ['whatsapp', 'transfer', 'cod', 'online', 'free', 'subscription'] as const;
export type ShopPaymentMethod = (typeof SHOP_PAYMENT_METHODS)[number];
export const SHOP_PAYMENT_METHOD_LABELS: Record<ShopPaymentMethod, string> = {
    whatsapp: 'Pedido por WhatsApp',
    transfer: 'Transferencia',
    cod: 'Contra entrega',
    online: 'Pago en línea',
    free: 'Sin costo',
    subscription: 'Suscripción (débito automático)',
};

// ── v0.1.416: tipos de producto ─────────────────────────────────────────

/**
 * Qué es cada producto. `physical` se envía o se recoge; `digital` se
 * descarga (no pide entrega); `service` se agenda en la agenda de la empresa
 * (no va al carrito); `subscription` (v0.1.417) se paga cada mes (o cada
 * período del plan) con débito automático (no va al carrito).
 */
export const SHOP_PRODUCT_KINDS = ['physical', 'digital', 'service', 'subscription'] as const;
export type ShopProductKind = (typeof SHOP_PRODUCT_KINDS)[number];
export const SHOP_PRODUCT_KIND_LABELS: Record<ShopProductKind, string> = {
    physical: 'Físico',
    digital: 'Digital (se descarga)',
    service: 'Servicio (se agenda)',
    subscription: 'Suscripción (se cobra cada período)',
};
/** Las opciones de la columna «Tipo de producto» que crea la tienda. */
export const SHOP_KIND_OPTIONS: ReadonlyArray<{ value: ShopProductKind; label: string; color: string }> = [
    { value: 'physical', label: 'Físico', color: '#2563eb' },
    { value: 'digital', label: 'Digital', color: '#7c3aed' },
    { value: 'service', label: 'Servicio', color: '#0d9488' },
    { value: 'subscription', label: 'Suscripción', color: '#db2777' },
];
/** Archivos que se descargan por producto. */
export const SHOP_MAX_DOWNLOAD_FILES = 10;
export const SHOP_DOWNLOAD_DAYS_DEFAULT = 30;
export const SHOP_MAX_DOWNLOADS_DEFAULT = 5;
/** v0.1.416 — Pedidos que muestra «Mis pedidos». */
export const SHOP_MY_ORDERS_MAX = 50;
/** v0.1.416 — Cuánto sirve el enlace de «Mis pedidos» que llega al correo. */
export const SHOP_MY_ORDERS_DAYS = 7;

function foldKind(s: string): string {
    return s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

/**
 * El tipo de un producto según el valor de la columna «Tipo» (la etiqueta de
 * la opción o el texto). Tolerante: «Digital», «Descargable», «E-book»,
 * «Curso virtual» son digitales; «Servicio», «Cita», «Sesión», «Asesoría» se
 * agendan; «Suscripción», «Membresía», «Mensualidad» se cobran cada período;
 * «Físico», «Producto» se envían. Lo que no se entiende → null (lo
 * decide quien llama: con archivo para descargar es digital; si no, físico).
 */
export function shopKindFromText(raw: unknown): ShopProductKind | null {
    if (typeof raw !== 'string') return null;
    const t = foldKind(raw);
    if (!t) return null;
    if (t === 'physical' || t === 'digital' || t === 'service' || t === 'subscription') return t;
    // v0.1.417 — Antes que lo demás: «Curso por suscripción» se cobra cada mes.
    if (/(suscrip|subscrip|membres|mensualidad|recurrente|debito automatico)/.test(t)) return 'subscription';
    if (/(digital|descarga|virtual|archivo|ebook|e-book|pdf|curso|plantilla|licencia)/.test(t)) return 'digital';
    if (/(servicio|cita|reserva|agenda|sesion|consulta|asesoria|clase)/.test(t)) return 'service';
    if (/(fisic|producto|envio|mercancia)/.test(t)) return 'physical';
    return null;
}

/**
 * v0.1.416 — El servicio de la agenda que le toca a un producto de tipo
 * servicio: el elegido a mano (si sigue activo) o el que se llama igual (sin
 * tildes ni mayúsculas). null = ninguno (el producto no se puede agendar).
 */
export function shopServiceFor(
    product: { id: number; title: string },
    links: Readonly<Record<string, string>>,
    services: ReadonlyArray<{ id: string; name: string; active: boolean }>,
): string | null {
    const linked = links[String(product.id)];
    if (linked && services.some((s) => s.id === linked && s.active)) return linked;
    const t = foldKind(product.title).replace(/\s+/g, ' ');
    if (!t) return null;
    return services.find((s) => s.active && foldKind(s.name).replace(/\s+/g, ' ') === t)?.id ?? null;
}

/**
 * v0.1.417 — El plan de suscripción que le toca a un producto de tipo
 * suscripción: el elegido a mano (si sigue disponible) o el que se llama igual
 * (sin tildes ni mayúsculas). Sólo cuenta un plan en la moneda de la tienda.
 * null = ninguno (el producto no se puede suscribir ahora).
 */
export function shopPlanFor(
    product: { id: number; title: string },
    links: Readonly<Record<string, number>>,
    plans: ReadonlyArray<{ id: number; name: string; currency: string }>,
    currency: string,
): number | null {
    const ok = plans.filter((p) => p.currency.toUpperCase() === currency.toUpperCase());
    const linked = links[String(product.id)];
    if (linked && ok.some((p) => p.id === linked)) return linked;
    const t = foldKind(product.title).replace(/\s+/g, ' ');
    if (!t) return null;
    return ok.find((p) => foldKind(p.name).replace(/\s+/g, ' ') === t)?.id ?? null;
}

/**
 * ¿El carrito necesita una forma de entrega? Sí, si algo se envía o se
 * recoge. Un carrito sólo de descargables no pide dirección ni envío. Un
 * producto que no se conoce cuenta como físico (lo decide el servidor).
 */
export function shopNeedsDelivery(lines: ReadonlyArray<{ product_id: number }>, kindOf: (productId: number) => ShopProductKind | null | undefined): boolean {
    if (lines.length === 0) return false;
    return lines.some((l) => (kindOf(l.product_id) ?? 'physical') === 'physical');
}

/**
 * v0.1.413 — Cómo se ve el pago en línea en la tienda según la cuenta de cobro
 * de la empresa (Mercado Pago, Wompi o PayPal). Sin zod: lo usa la página.
 */
export function shopOnlinePayment(provider: string | null | undefined): { label: string; instructions: string; provider_label: string } {
    switch (provider) {
        case 'wompi':
            return { label: 'Pagar en línea', provider_label: 'Wompi', instructions: 'Con tarjeta, PSE, Nequi o Bancolombia. Al confirmar te llevamos a Wompi para pagar.' };
        case 'paypal':
            return { label: 'Pagar con PayPal', provider_label: 'PayPal', instructions: 'Con tarjeta o tu cuenta de PayPal. Al confirmar te llevamos a PayPal para pagar.' };
        case 'mercadopago':
            return { label: 'Pagar en línea', provider_label: 'Mercado Pago', instructions: 'Con tarjeta, PSE, Nequi o efectivo. Al confirmar te llevamos a Mercado Pago para pagar.' };
        default:
            return { label: 'Pagar en línea', provider_label: '', instructions: 'Al confirmar te llevamos a pagar en línea.' };
    }
}

/** v0.1.413 — Cuánto se aparta el stock mientras la persona paga en línea. */
/**
 * v0.1.421 — Qué pasa al agregar un producto al carrito: un aviso (y sigue
 * mirando), se abre el carrito al costado, va a la página del carrito o va
 * directo al pago.
 */
export const SHOP_AFTER_ADD = ['toast', 'drawer', 'cart', 'checkout'] as const;
export type ShopAfterAdd = (typeof SHOP_AFTER_ADD)[number];
export const SHOP_AFTER_ADD_LABELS: Record<ShopAfterAdd, string> = {
    toast: 'Un aviso y sigue mirando',
    drawer: 'Se abre el carrito al costado',
    cart: 'Va a la página del carrito',
    checkout: 'Va directo al pago',
};

/** v0.1.421 — Cuántos productos puede traer un enlace `?comprar=` / `?agregar=`. */
export const SHOP_LINK_MAX_ITEMS = 20;

/**
 * v0.1.421 — Lee los productos de un enlace que arma el carrito:
 * `?comprar=12`, `?comprar=12:2`, `?comprar=12:2,15` (id de producto o de
 * variante, y cuántos). `cantidad` vale para el primero si no trae la suya.
 * Repetidos se juntan; lo que no se entiende se ignora.
 */
export function parseShopCartParam(raw: string | null | undefined, qtyParam?: string | null): Array<{ id: number; qty: number }> {
    if (typeof raw !== 'string' || raw.trim() === '') return [];
    const fallback = Number(qtyParam);
    const out = new Map<number, number>();
    const parts = raw.split(',').slice(0, SHOP_LINK_MAX_ITEMS * 2);
    parts.forEach((part, i) => {
        // v0.1.429 — La cantidad puede traer decimales (`12:1.5` = 1,5 kg).
        const m = /^\s*(\d{1,15})(?:\s*[:x*]\s*(\d{1,5}(?:\.\d{1,3})?))?\s*$/i.exec(part);
        if (!m) return;
        const id = Number(m[1]);
        if (!Number.isSafeInteger(id) || id <= 0) return;
        let qty = m[2] !== undefined ? Number(m[2]) : i === 0 && Number.isFinite(fallback) && fallback > 0 ? fallback : 1;
        if (!Number.isFinite(qty) || qty <= 0) qty = 1;
        if (!out.has(id) && out.size >= SHOP_LINK_MAX_ITEMS) return;
        out.set(id, Math.min(SHOP_MAX_QTY, roundShopQty((out.get(id) ?? 0) + qty)));
    });
    return [...out].map(([id, qty]) => ({ id, qty }));
}

/** v0.1.421 — El valor de `?comprar=` / `?agregar=` para esos productos. */
export function shopCartParam(items: ReadonlyArray<{ id: number; qty: number }>): string {
    return items
        .filter((x) => Number.isSafeInteger(x.id) && x.id > 0)
        .slice(0, SHOP_LINK_MAX_ITEMS)
        .map((x) => (x.qty !== 1 && x.qty > 0 ? `${x.id}:${Math.min(SHOP_MAX_QTY, roundShopQty(x.qty))}` : String(x.id)))
        .join(',');
}

/**
 * v0.1.423 — La dirección de un producto en el dominio propio de la tienda:
 * `/p/vela-de-soya-12`. El texto es sólo para leer (y para Google); manda el
 * número final, el id del registro (regla de oro nº 1): renombrar el producto
 * no rompe los enlaces viejos, la página los lleva a la dirección nueva.
 */
export function shopProductSlug(title: string, id: number): string {
    const words = String(title ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/ñ/g, 'n')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .replace(/-+$/g, '');
    return words ? `${words}-${id}` : String(id);
}

export function shopProductPath(title: string, id: number): string {
    return `/p/${shopProductSlug(title, id)}`;
}

/** El id de `/p/<texto>-<id>` (o null si la ruta no es la de un producto). */
export function parseShopProductPath(pathname: string): number | null {
    const m = /^\/p\/(?:[a-z0-9-]*-)?([1-9]\d{0,14})\/?$/.exec(pathname);
    if (!m) return null;
    const id = Number(m[1]);
    return Number.isSafeInteger(id) ? id : null;
}

export const SHOP_HOLD_MINUTES_MIN = 10;
export const SHOP_HOLD_MINUTES_MAX = 240;

// ── Catálogo: qué campo sirve para cada papel ───────────────────────────

/**
 * Los tipos de campo que sirven para cada papel. Sólo valores GUARDADOS (no
 * calculados): el pedido descuenta stock y congela el precio dentro de una
 * transacción con los productos bloqueados, y ahí no corre el motor de
 * fórmulas. Un precio con IVA se guarda calculado o se usa una automatización.
 */
export const SHOP_CATALOG_FIELD_TYPES: Record<keyof ShopCatalogFields, readonly FieldType[]> = {
    name: ['text', 'long_text'],
    price: ['currency', 'number'],
    compare_price: ['currency', 'number'],
    images: ['file', 'url'],
    description: ['long_text', 'text'],
    summary: ['text', 'long_text'],
    category: ['select', 'multi_select', 'text'],
    stock: ['number'],
    sku: ['text', 'autonumber'],
    active: ['checkbox'],
    unit: ['text', 'select'],
    qty_min: ['number'],
    qty_max: ['number'],
    qty_step: ['number'],
    related: ['relation'],
};

export const SHOP_CATALOG_ROLE_LABELS: Record<keyof ShopCatalogFields, string> = {
    name: 'Nombre del producto',
    price: 'Precio',
    compare_price: 'Precio antes (tachado)',
    images: 'Fotos',
    description: 'Descripción',
    summary: 'Descripción corta',
    category: 'Categoría',
    stock: 'Unidades disponibles',
    sku: 'Referencia (SKU)',
    active: '¿Se vende?',
    unit: 'Unidad de venta',
    qty_min: 'Cantidad mínima',
    qty_max: 'Cantidad máxima',
    qty_step: 'De a cuánto',
    related: 'Productos relacionados',
};

function foldName(s: string): string {
    return s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

const ROLE_WORDS: Record<keyof ShopCatalogFields, string[]> = {
    name: ['nombre', 'producto', 'titulo', 'name', 'title', 'articulo'],
    price: ['precio', 'valor', 'price', 'pvp', 'precio venta', 'precio de venta'],
    compare_price: ['precio antes', 'antes', 'precio anterior', 'precio regular', 'precio normal', 'compare', 'precio lista'],
    images: ['foto', 'fotos', 'imagen', 'imagenes', 'image', 'images', 'galeria', 'portada'],
    description: ['descripcion', 'detalle', 'detalles', 'description', 'caracteristicas'],
    summary: ['descripcion corta', 'resumen', 'extracto', 'subtitulo', 'bajada', 'descripcion breve', 'short description', 'excerpt', 'frase'],
    category: ['categoria', 'categorias', 'category', 'tipo', 'linea', 'coleccion'],
    stock: ['stock', 'inventario', 'existencias', 'disponibles', 'unidades', 'cantidad', 'disponible'],
    sku: ['sku', 'referencia', 'codigo', 'ref', 'codigo de barras'],
    active: ['activo', 'publicado', 'se vende', 'visible', 'disponible en tienda', 'en tienda', 'a la venta'],
    unit: ['unidad de venta', 'unidad de medida', 'unidad', 'se vende por', 'medida', 'unit', 'presentacion'],
    qty_min: ['cantidad minima', 'minimo', 'minimo de compra', 'compra minima por producto'],
    qty_max: ['cantidad maxima', 'maximo', 'maximo de compra', 'tope'],
    qty_step: ['de a cuanto', 'incremento', 'multiplo', 'multiplos', 'paso', 'intervalo', 'se vende de a', 'step'],
    // No se adivina: hay que saber a qué lista apunta (sólo sirve la misma).
    related: [],
};

/**
 * «Stock mínimo» avisa cuándo reponer: no es ni lo que hay ni lo mínimo que se
 * puede comprar. Tomado como compra mínima, la tienda obligaba a llevar esas
 * unidades (v0.1.519).
 */
function isStockAlertName(role: keyof ShopCatalogFields, f: { label: string; slug: string }): boolean {
    const name = ` ${foldName(f.label)} ${foldName(f.slug.replace(/_/g, ' '))} `;
    const aboutStock = / (stock|inventario|existencias|reposicion|reorden|bodega|almacen) /.test(name);
    if (role === 'price' || role === 'qty_min' || role === 'qty_max' || role === 'qty_step') return aboutStock;
    if (role === 'stock') return aboutStock && / (minim[oa]s?|maxim[oa]s?|alerta|aviso|reposicion|reorden|min|max) /.test(name);
    return false;
}

/**
 * Propone qué campo cumple cada papel, por el nombre y el tipo. Un campo no
 * cumple dos papeles. El precio y el «precio antes» comparten tipo: gana el
 * nombre (si ninguno dice «antes», el primer numérico es el precio).
 */
export function suggestShopCatalog(
    fields: ReadonlyArray<{ id: number; type: FieldType; label: string; slug: string; is_primary?: boolean }>,
): ShopCatalogFields {
    const out: ShopCatalogFields = {
        name: null,
        price: null,
        compare_price: null,
        images: null,
        description: null,
        summary: null,
        category: null,
        stock: null,
        sku: null,
        active: null,
        unit: null,
        qty_min: null,
        qty_max: null,
        qty_step: null,
        related: null,
    };
    const used = new Set<number>();
    const score = (role: keyof ShopCatalogFields, f: { label: string; slug: string }): number => {
        const name = foldName(`${f.label}`);
        const slug = foldName(f.slug.replace(/_/g, ' '));
        let best = 0;
        for (const w of ROLE_WORDS[role]) {
            if (name === w || slug === w) best = Math.max(best, 3);
            else if (name.startsWith(`${w} `) || name.endsWith(` ${w}`) || name.includes(` ${w} `)) best = Math.max(best, 2);
            else if (name.includes(w) || slug.includes(w)) best = Math.max(best, 1);
        }
        return best;
    };
    // v0.1.429 — Las cantidades antes que el stock: «Cantidad mínima» también dice «cantidad».
    const order: (keyof ShopCatalogFields)[] = ['compare_price', 'price', 'qty_min', 'qty_max', 'qty_step', 'stock', 'sku', 'images', 'category', 'unit', 'active', 'summary', 'description', 'name'];
    for (const role of order) {
        const types = SHOP_CATALOG_FIELD_TYPES[role];
        let pick: { id: number; s: number } | null = null;
        for (const f of fields) {
            if (used.has(f.id) || !types.includes(f.type)) continue;
            if (isStockAlertName(role, f)) continue;
            const s = score(role, f) + (role === 'name' && f.is_primary ? 4 : 0);
            // El «precio antes» sólo por nombre; el resto también por tipo (con desempate por nombre).
            if (s === 0 && role !== 'name' && role !== 'price' && role !== 'images') continue;
            if (!pick || s > pick.s) pick = { id: f.id, s };
        }
        if (pick) {
            out[role] = pick.id;
            used.add(pick.id);
        }
    }
    return out;
}

/**
 * v0.1.416 — Qué columna dice el tipo del producto y cuál trae el archivo
 * para descargar, por el nombre (sólo sugerencia: el editor la confirma).
 * `taken` = los campos que ya cumplen un papel del catálogo.
 */
export function suggestShopKindFields(
    fields: ReadonlyArray<{ id: number; type: FieldType; label: string; slug: string }>,
    taken: ReadonlySet<number> = new Set(),
): { kind_field: number | null; download_field: number | null } {
    const pick = (types: readonly FieldType[], words: readonly string[]): number | null => {
        let best: { id: number; s: number } | null = null;
        for (const f of fields) {
            if (taken.has(f.id) || !types.includes(f.type)) continue;
            const name = foldName(`${f.label} ${f.slug.replace(/_/g, ' ')}`);
            let s = 0;
            for (const w of words) if (name.includes(w)) s = Math.max(s, w.length);
            if (s > 0 && (!best || s > best.s)) best = { id: f.id, s };
        }
        return best?.id ?? null;
    };
    return {
        kind_field: pick(['select', 'text'], ['tipo de producto', 'tipo producto', 'clase de producto', 'tipo de venta', 'formato']),
        download_field: pick(['file'], ['descarga', 'descargable', 'para descargar', 'entregable', 'archivo digital', 'producto digital']),
    };
}

/** Clave de una foto en la dirección pública: `f<id>` (archivo) o `u<hash>` (enlace). */
export function shopImageKeyForFile(fileId: number): string {
    return `f${fileId}`;
}

// ── Dinero ──────────────────────────────────────────────────────────────

/** Todas las cuentas en centavos: los decimales de punto flotante no suman bien. */
export function toCents(n: number): number {
    return Math.round(n * 100);
}
export function fromCents(c: number): number {
    return Math.round(c) / 100;
}

/** Monedas sin centavos visibles (COP, CLP…): el precio se muestra entero. */
const ZERO_DECIMAL = new Set(['COP', 'CLP', 'PYG', 'JPY', 'KRW', 'VND', 'ISK', 'HUF']);

export function shopCurrencyDecimals(currency: string): number {
    return ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2;
}

const CURRENCY_SYMBOL: Record<string, string> = { COP: '$', USD: 'US$', MXN: '$', CLP: '$', PEN: 'S/', ARS: '$', EUR: '€', BRL: 'R$' };

/** `$ 120.000` con los separadores de la empresa. */
export function formatShopMoney(amount: number, currency: string, format: TenantFormat['number_format']): string {
    const dec = shopCurrencyDecimals(currency);
    const value = dec === 0 ? Math.round(amount) : amount;
    const num = groupNumberPlain(value, dec, format);
    const sym = CURRENCY_SYMBOL[currency.toUpperCase()] ?? `${currency.toUpperCase()} `;
    return `${sym}${sym.endsWith(' ') ? '' : ' '}${num}`.replace(/\s+/g, ' ').trim();
}

// ── Productos y carrito ─────────────────────────────────────────────────

/** Un producto como lo ve la tienda pública. */
export interface PublicShopProduct {
    id: number;
    title: string;
    price: number | null;
    compare_price: number | null;
    /** Rutas relativas de las miniaturas (`img/<clave>`), sin el ancho. */
    images: string[];
    /** El texto de la descripción (para buscar y, sin documento, para mostrar). */
    description: string;
    /**
     * v0.1.420 — La descripción es el DOCUMENTO del registro (con formato): la
     * ficha lo pide al abrirse (`desc/<id>`) para no inflar el catálogo.
     */
    rich_description?: boolean;
    /** v0.1.420 — En la vista previa del editor el documento viene incluido. */
    description_doc?: RichNode | null;
    /** v0.1.424 — La descripción corta (sin ella, no viaja). */
    summary?: string;
    categories: string[];
    /** null = sin límite (o la tienda no controla stock). En la unidad del producto (puede tener decimales). */
    stock: number | null;
    sku: string;
    /** v0.1.429 — En qué se vende: «hora», «año», «kg» (sin el dato: por unidad). */
    unit?: ShopUnit;
    /** v0.1.429 — Cuánto se puede comprar (sin el dato: desde 1, de a 1). */
    qty?: ShopQtyRule;
    /** `created_at` para ordenar por lo más nuevo. */
    created_at: string;
    /**
     * v0.1.414 — Las variantes (talla, color…). Con variantes el producto no se
     * compra directamente: se elige una. El precio del producto es el más bajo
     * de sus variantes y el stock, la suma (null si alguna no tiene límite).
     */
    variants?: PublicShopVariant[];
    /** v0.1.414 — Los atributos y sus valores, en orden, para elegir la variante. */
    options?: PublicShopOption[];
    /** v0.1.416 — Qué es (sin el dato: físico). */
    kind?: ShopProductKind;
    /** v0.1.416 — Trae archivos para descargar al pagar. */
    downloadable?: boolean;
    /**
     * v0.1.416 — Un servicio: la agenda donde se reserva (con el servicio ya
     * elegido). null = el servicio no se puede agendar ahora (la agenda está
     * apagada o no tiene ese servicio).
     */
    book_url?: string | null;
    /**
     * v0.1.417 — Una suscripción: cada cuánto se cobra y con qué. null = no se
     * puede suscribir ahora (no tiene un plan disponible en la moneda de la
     * tienda). El precio que se cobra cada período es el del producto.
     */
    subscription?: PublicShopSubscriptionPlan | null;
    /** v0.1.521 — Los relacionados elegidos a mano (ids, en orden; sin ellos no viaja). */
    related?: number[];
}

/** v0.1.417 — El plan de un producto de suscripción, como lo ve la tienda. */
export interface PublicShopSubscriptionPlan {
    frequency: number;
    frequency_type: 'months' | 'days';
    trial_days: number;
    /** null = hasta que se cancele. */
    cycles: number | null;
    provider: 'mercadopago' | 'paypal';
}

/** v0.1.414 — Una variante como la ve la tienda pública. */
export interface PublicShopVariant {
    id: number;
    /** «M / Rojo»: lo que se ve en el carrito y en el pedido. */
    label: string;
    /** Un valor por atributo, alineado con `options` del producto. */
    values: string[];
    price: number | null;
    compare_price: number | null;
    stock: number | null;
    sku: string;
    /** Sus fotos (vacío = las del producto). */
    images: string[];
    /** v0.1.429 — Su unidad y su regla (vacías en la subtarea = las del producto). */
    unit?: ShopUnit;
    qty?: ShopQtyRule;
}

export interface PublicShopOption {
    name: string;
    values: string[];
}

/** Lo que se compra: un producto simple o una variante (con su producto). */
export interface ShopPurchasable extends ShopCartProduct {
    product: PublicShopProduct;
    variant: PublicShopVariant | null;
    images: string[];
    sku: string;
}

/** «Camiseta · M / Rojo»: el nombre de una variante en el carrito y el pedido. */
export function shopVariantTitle(productTitle: string, label: string): string {
    return label ? `${productTitle} · ${label}`.slice(0, 250) : productTitle;
}

/** v0.1.429 — La unidad y la regla, sólo si las hay (lo de siempre no viaja). */
export function unitFields(unit: ShopUnit | null | undefined, qty: ShopQtyRule | null | undefined): { unit?: ShopUnit; qty?: ShopQtyRule } {
    return { ...(unit ? { unit } : {}), ...(qty ? { qty } : {}) };
}

/**
 * Lo que se puede poner en el carrito, por id: los productos sin variantes y
 * cada variante (un producto CON variantes no se compra directamente). La usan
 * la página (estimación) y el servidor (la cuenta del carrito).
 */
export function shopPurchasables(products: readonly PublicShopProduct[], opts: { subscriptions?: boolean } = {}): Map<number, ShopPurchasable> {
    const out = new Map<number, ShopPurchasable>();
    for (const p of products) {
        // v0.1.416 — Un servicio no va al carrito: se agenda.
        if (p.kind === 'service') continue;
        // v0.1.417 — Una suscripción tampoco: se contrata sola (con `subscriptions`, sólo ellas).
        if ((p.kind === 'subscription') !== (opts.subscriptions === true)) continue;
        if (p.variants && p.variants.length > 0) {
            for (const v of p.variants) {
                out.set(v.id, {
                    id: v.id,
                    title: shopVariantTitle(p.title, v.label),
                    price: v.price,
                    stock: v.stock,
                    ...unitFields(v.unit ?? p.unit, v.qty ?? p.qty),
                    product: p,
                    variant: v,
                    images: v.images.length > 0 ? v.images : p.images,
                    sku: v.sku || p.sku,
                });
            }
            continue;
        }
        out.set(p.id, { id: p.id, title: p.title, price: p.price, stock: p.stock, ...unitFields(p.unit, p.qty), product: p, variant: null, images: p.images, sku: p.sku });
    }
    return out;
}

/** La variante que corresponde a lo elegido (un valor por atributo; null = sin elegir). */
export function pickShopVariant(p: PublicShopProduct, selected: readonly (string | null)[]): PublicShopVariant | null {
    const opts = p.options ?? [];
    if (!p.variants || opts.length === 0) return null;
    for (let i = 0; i < opts.length; i++) if (!selected[i]) return null;
    return p.variants.find((v) => opts.every((_, i) => v.values[i] === selected[i])) ?? null;
}

/**
 * Cómo se ve un valor de un atributo dado lo ya elegido en los OTROS: si no
 * hay ninguna variante con esa combinación (`none`), si todas están agotadas
 * (`sold_out`) o si se puede comprar (`ok`).
 */
export function shopOptionValueState(p: PublicShopProduct, selected: readonly (string | null)[], optIdx: number, value: string): 'ok' | 'sold_out' | 'none' {
    const opts = p.options ?? [];
    let any = false;
    for (const v of p.variants ?? []) {
        if (v.values[optIdx] !== value) continue;
        let match = true;
        for (let i = 0; i < opts.length; i++) {
            if (i === optIdx) continue;
            const s = selected[i];
            if (s && v.values[i] !== s) {
                match = false;
                break;
            }
        }
        if (!match) continue;
        any = true;
        if (v.price !== null && (v.stock === null || v.stock > 0)) return 'ok';
    }
    return any ? 'sold_out' : 'none';
}

/** El rango de precios de las variantes (null = sin variantes con precio). */
export function shopVariantPriceRange(p: PublicShopProduct): { min: number; max: number } | null {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const v of p.variants ?? []) {
        if (v.price === null) continue;
        min = Math.min(min, v.price);
        max = Math.max(max, v.price);
    }
    return Number.isFinite(min) ? { min, max } : null;
}

/**
 * El producto visto desde sus variantes: precio = el más bajo (con su «antes»),
 * stock = la suma (null si alguna no tiene límite o la tienda no controla
 * stock) y, sin fotos propias, las de la primera variante que tenga.
 */
export function summarizeVariantProduct(p: PublicShopProduct, variants: PublicShopVariant[], options: PublicShopOption[]): PublicShopProduct {
    if (variants.length === 0) return { ...p, variants: undefined, options: undefined };
    let cheapest: PublicShopVariant | null = null;
    for (const v of variants) if (v.price !== null && (cheapest === null || v.price < (cheapest.price ?? Infinity))) cheapest = v;
    let stock: number | null = 0;
    for (const v of variants) {
        if (v.stock === null) {
            stock = null;
            break;
        }
        stock += Math.max(0, v.stock);
    }
    const images = p.images.length > 0 ? p.images : (variants.find((v) => v.images.length > 0)?.images ?? []);
    // v0.1.429 — El «Desde» de la tarjeta va con la unidad de la variante más barata.
    const unit = cheapest?.unit ?? p.unit;
    return {
        ...p,
        ...(unit ? { unit } : {}),
        price: cheapest?.price ?? null,
        compare_price: cheapest && cheapest.compare_price !== null && cheapest.price !== null && cheapest.compare_price > cheapest.price ? cheapest.compare_price : null,
        stock,
        images,
        variants,
        options,
    };
}

function foldValue(s: string): string {
    return s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

/**
 * v0.1.414 — Las combinaciones que faltan: todas las de los valores elegidos
 * (Talla × Color) menos las que el producto ya tiene. Compara sin tildes ni
 * mayúsculas. Tope `SHOP_MAX_GENERATED_VARIANTS`.
 */
export function missingVariantCombos(
    chosen: readonly (readonly string[])[],
    existing: readonly (readonly string[])[],
): { combos: string[][]; existing: number; truncated: boolean } {
    const clean = chosen.map((vals) => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const raw of vals) {
            const v = String(raw ?? '').trim().slice(0, 80);
            const k = foldValue(v);
            if (!v || seen.has(k)) continue;
            seen.add(k);
            out.push(v);
        }
        return out;
    });
    if (clean.length === 0 || clean.some((v) => v.length === 0)) return { combos: [], existing: 0, truncated: false };
    const have = new Set(existing.map((vals) => vals.map((v) => foldValue(String(v ?? ''))).join('\u0001')));
    const combos: string[][] = [];
    let found = 0;
    let truncated = false;
    const walk = (i: number, acc: string[]): void => {
        if (truncated) return;
        if (i === clean.length) {
            if (have.has(acc.map(foldValue).join('\u0001'))) {
                found++;
                return;
            }
            if (combos.length >= SHOP_MAX_GENERATED_VARIANTS) {
                truncated = true;
                return;
            }
            combos.push([...acc]);
            return;
        }
        for (const v of clean[i]!) walk(i + 1, [...acc, v]);
    };
    walk(0, []);
    return { combos, existing: found, truncated };
}

export interface ShopCartLineInput {
    product_id: number;
    qty: number;
}

export interface ShopCartProduct {
    id: number;
    title: string;
    price: number | null;
    stock: number | null;
    /** v0.1.429 — En qué se vende y cuánto se puede comprar (sin el dato: de a 1). */
    unit?: ShopUnit;
    qty?: ShopQtyRule;
}

export type ShopLineProblem = 'unavailable' | 'no_price' | 'no_stock' | 'low_stock';

export interface ShopCartLine {
    product_id: number;
    title: string;
    qty: number;
    unit_price: number;
    subtotal: number;
    problem: ShopLineProblem | null;
    /** Con `low_stock`: cuánto se puede llevar (en la unidad del producto). */
    available: number | null;
    /** v0.1.429 — La unidad del producto (sin el dato: por unidad). */
    unit?: ShopUnit;
    /**
     * v0.1.429 — La cantidad pedida no era válida (menos del mínimo, fuera del
     * «de a cuánto», más del máximo) y se llevó a la válida más cercana.
     */
    adjusted?: true;
}

export interface ShopCartResult {
    lines: ShopCartLine[];
    subtotal: number;
    /** v0.1.415 — Lo que descuenta el cupón (0 sin cupón). */
    discount: number;
    shipping: number;
    total: number;
    /** Hay algo que impide comprar (producto que no existe, sin stock, sin precio). */
    blocked: boolean;
    /** La compra mínima no se alcanza (en la moneda de la tienda). */
    below_minimum: number | null;
    /** v0.1.415 — El cupón aplicado (null si no hay o no aplica). */
    coupon: { code: string; label: string; kind: ShopCouponKind } | null;
    /** v0.1.415 — Por qué el cupón escrito no aplica a este carrito. */
    coupon_problem: ShopCouponProblem | null;
    /** v0.1.415 — El envío salió gratis (por el cupón o por superar el monto). */
    free_shipping: boolean;
    /** v0.1.415 — Cuánto falta para el envío gratis (null si no hay o ya se alcanzó). */
    free_shipping_missing: number | null;
}

/**
 * v0.1.415 — Un cupón ya validado por el servidor (fechas, usos, activo).
 * `eligible` = los productos (o variantes) que descuenta; null = todos.
 */
export interface ShopCouponRule {
    code: string;
    label: string;
    kind: ShopCouponKind;
    value: number;
    min_subtotal: number | null;
    eligible: number[] | null;
}

export type ShopCouponProblem = 'min_subtotal' | 'no_eligible';

/** v0.1.415 — La cuenta del carrito que devuelve el servidor, con el cupón validado. */
export interface PublicShopQuote extends ShopCartResult {
    /** El cupón escrito no sirve (no existe, venció, se agotó…). */
    coupon_error: string | null;
    /** El cupón que sirve: la página lo usa para recalcular en vivo con `computeShopCart`. */
    coupon_rule: ShopCouponRule | null;
}

/** Sin tildes ni mayúsculas, para comparar categorías. */
function foldText(v: string): string {
    return v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

/**
 * v0.1.415 — Qué se puede comprar con descuento: los productos elegidos (un
 * producto con variantes cubre todas) o los de las categorías elegidas. Sin
 * productos ni categorías, todo (null).
 */
export function shopCouponEligible(
    scope: { product_ids?: readonly number[]; categories?: readonly string[] },
    items: Iterable<{ id: number; product_id: number; categories: readonly string[] }>,
): number[] | null {
    const ids = new Set(scope.product_ids ?? []);
    const cats = new Set((scope.categories ?? []).map(foldText).filter(Boolean));
    if (ids.size === 0 && cats.size === 0) return null;
    const out: number[] = [];
    for (const it of items) {
        if (ids.has(it.product_id) || ids.has(it.id) || it.categories.some((c) => cats.has(foldText(c)))) out.push(it.id);
    }
    return out;
}

/** El texto de un cupón que no aplica, para mostrarlo junto al código. */
export function shopCouponProblemText(problem: ShopCouponProblem, rule: Pick<ShopCouponRule, 'min_subtotal'>, money: (n: number) => string): string {
    if (problem === 'min_subtotal') return `Este cupón es para compras desde ${money(rule.min_subtotal ?? 0)}.`;
    return 'Este cupón no aplica a los productos de tu carrito.';
}

/** «15 % de descuento», «$ 10.000 de descuento», «Envío gratis». */
export function shopCouponLabel(rule: Pick<ShopCouponRule, 'kind' | 'value'>, money: (n: number) => string): string {
    if (rule.kind === 'percent') return `${rule.value} % de descuento`;
    if (rule.kind === 'fixed') return `${money(rule.value)} de descuento`;
    return 'Envío gratis';
}

/** Una forma de entrega con lo que cuesta (con sus zonas). */
export interface ShopShippingSource {
    price: number;
    free_over: number | null;
    zones?: ReadonlyArray<{ id: string; price: number; free_over: number | null }>;
}

/**
 * v0.1.415 — Cuánto cuesta el envío y desde cuánto es gratis, según la zona.
 * Con zonas, la zona elegida manda; sin zona elegida se usa el precio de la
 * forma de entrega (la página pide elegirla antes de comprar).
 */
export function shopShippingFor(source: ShopShippingSource | null | undefined, zoneId: string | null | undefined): { price: number; free_over: number | null; zone_required: boolean } {
    if (!source) return { price: 0, free_over: null, zone_required: false };
    const zones = source.zones ?? [];
    if (zones.length === 0) return { price: source.price, free_over: source.free_over, zone_required: false };
    const z = zoneId ? zones.find((x) => x.id === zoneId) : undefined;
    if (!z) return { price: source.price, free_over: source.free_over, zone_required: true };
    return { price: z.price, free_over: z.free_over ?? source.free_over, zone_required: true };
}

/**
 * Suma el carrito con los precios y el stock que manda el servidor. Junta las
 * líneas repetidas, recorta cantidades imposibles y marca lo que no se puede
 * comprar. La usan la página (estimación) y el checkout (la cuenta que vale).
 */
export function computeShopCart(
    input: readonly ShopCartLineInput[],
    products: ReadonlyMap<number, ShopCartProduct>,
    opts: {
        shipping: number;
        minOrder: number | null;
        /** v0.1.415 — Envío gratis cuando los productos (con el descuento) llegan a este monto. */
        freeOver?: number | null;
        coupon?: ShopCouponRule | null;
        /** Decimales de la moneda: el descuento se redondea a la unidad que se cobra. */
        decimals?: number;
    },
): ShopCartResult {
    const merged = new Map<number, number>();
    for (const l of input) {
        if (!Number.isInteger(l.product_id) || l.product_id <= 0) continue;
        // v0.1.429 — La cantidad puede traer decimales (kg, horas): se redondea a milésimas.
        const qty = Math.min(SHOP_MAX_QTY, Math.max(0, roundShopQty(Number(l.qty) || 0)));
        if (qty === 0) continue;
        merged.set(l.product_id, Math.min(SHOP_MAX_QTY, roundShopQty((merged.get(l.product_id) ?? 0) + qty)));
        if (merged.size >= SHOP_MAX_LINES) break;
    }
    const lines: ShopCartLine[] = [];
    let subtotalC = 0;
    let blocked = false;
    for (const [id, asked] of merged) {
        const p = products.get(id);
        if (!p) {
            lines.push({ product_id: id, title: '', qty: asked, unit_price: 0, subtotal: 0, problem: 'unavailable', available: 0 });
            blocked = true;
            continue;
        }
        const unit = p.unit ? { unit: p.unit } : {};
        // v0.1.429 — La cantidad válida más cercana según el mínimo, el máximo y el «de a cuánto».
        const qty = snapShopQty(asked, p.qty);
        const adjusted = qty !== asked ? { adjusted: true as const } : {};
        if (p.price === null || !(p.price >= 0)) {
            lines.push({ product_id: id, title: p.title, qty, unit_price: 0, subtotal: 0, problem: 'no_price', available: null, ...unit, ...adjusted });
            blocked = true;
            continue;
        }
        let problem: ShopLineProblem | null = null;
        let available: number | null = null;
        if (p.stock !== null) {
            // Lo que se puede llevar con el stock de hoy, en cantidades válidas.
            const cap = shopQtyCap(p.qty, p.stock);
            if (cap <= 0) {
                problem = 'no_stock';
                available = 0;
                blocked = true;
            } else if (qty > cap) {
                problem = 'low_stock';
                available = cap;
                blocked = true;
            }
        }
        const lineC = Math.round(toCents(p.price) * qty);
        if (!problem) subtotalC += lineC;
        lines.push({ product_id: id, title: p.title, qty, unit_price: p.price, subtotal: fromCents(lineC), problem, available, ...unit, ...adjusted });
    }
    // v0.1.415 — El cupón: sobre los productos que cubre, después de sumar.
    const rule = opts.coupon ?? null;
    let discountC = 0;
    let couponFreeShipping = false;
    let couponProblem: ShopCouponProblem | null = null;
    if (rule && lines.length > 0) {
        const eligible = rule.eligible ? new Set(rule.eligible) : null;
        let eligibleC = 0;
        for (const l of lines) {
            if (l.problem) continue;
            if (!eligible || eligible.has(l.product_id)) eligibleC += toCents(l.subtotal);
        }
        if (rule.min_subtotal !== null && rule.min_subtotal > 0 && subtotalC < toCents(rule.min_subtotal)) couponProblem = 'min_subtotal';
        else if (rule.kind !== 'free_shipping' && eligibleC <= 0) couponProblem = 'no_eligible';
        else if (rule.kind === 'free_shipping') couponFreeShipping = true;
        else {
            const unit = 10 ** (2 - Math.min(2, Math.max(0, opts.decimals ?? 2)));
            const raw = rule.kind === 'percent' ? (eligibleC * Math.min(100, Math.max(0, rule.value))) / 100 : toCents(Math.max(0, rule.value));
            discountC = Math.min(eligibleC, Math.round(raw / unit) * unit);
        }
    }
    const merchC = subtotalC - discountC;
    const freeOver = opts.freeOver !== null && opts.freeOver !== undefined && opts.freeOver > 0 ? toCents(opts.freeOver) : null;
    const baseShippingC = lines.length > 0 ? toCents(Math.max(0, opts.shipping)) : 0;
    const freeByAmount = freeOver !== null && baseShippingC > 0 && merchC >= freeOver;
    const freeShipping = baseShippingC > 0 && (couponFreeShipping || freeByAmount);
    const shippingC = freeShipping ? 0 : baseShippingC;
    const missing = freeOver !== null && baseShippingC > 0 && !freeShipping && lines.length > 0 ? fromCents(freeOver - merchC) : null;
    const min = opts.minOrder !== null && opts.minOrder > 0 ? opts.minOrder : null;
    const belowMinimum = min !== null && subtotalC < toCents(min) ? fromCents(toCents(min) - subtotalC) : null;
    return {
        lines,
        subtotal: fromCents(subtotalC),
        discount: fromCents(discountC),
        shipping: fromCents(shippingC),
        total: fromCents(merchC + shippingC),
        blocked: blocked || lines.length === 0,
        below_minimum: belowMinimum,
        coupon: rule && couponProblem === null && lines.length > 0 ? { code: rule.code, label: rule.label, kind: rule.kind } : null,
        coupon_problem: rule && lines.length > 0 ? couponProblem : null,
        free_shipping: freeShipping,
        free_shipping_missing: missing !== null && missing > 0 ? missing : null,
    };
}

export function shopLineProblemText(line: Pick<ShopCartLine, 'problem' | 'available' | 'unit'>, format: TenantFormat['number_format'] = 'dot_comma'): string | null {
    switch (line.problem) {
        case 'unavailable':
            return 'Este producto ya no está disponible.';
        case 'no_price':
            return 'Este producto no tiene precio todavía.';
        case 'no_stock':
            return 'Se agotó.';
        case 'low_stock':
            // v0.1.429 — Con unidad: «Puedes llevar hasta 2,5 kg».
            if (line.unit) return `Puedes llevar hasta ${shopQtyText(line.available ?? 0, line.unit, format)}.`;
            return line.available === 1 ? 'Sólo queda 1.' : `Sólo quedan ${line.available ?? 0}.`;
        default:
            return null;
    }
}

/** Lo que la tienda guarda de cada línea al hacer el pedido (precio congelado). */
export interface ShopOrderLineSnapshot {
    product_id: number;
    title: string;
    sku: string;
    qty: number;
    unit_price: number;
    subtotal: number;
    /** Si la línea descontó stock (para devolverlo al cancelar). */
    stock_taken: boolean;
    /** v0.1.414 — Con una variante: el producto al que pertenece (`product_id` es la variante). */
    parent_id?: number | null;
    /** v0.1.416 — Qué era al comprarlo (sin el dato: físico). */
    kind?: ShopProductKind;
    /** v0.1.416 — Los archivos que se descargan (los del momento de la compra). */
    files?: number[];
    /** v0.1.429 — La unidad en que se compró (sin el dato: por unidad). */
    unit?: ShopUnit;
}

/**
 * v0.1.429 — Una línea en una frase: «2 × Camiseta» sin unidad, «Asesoría ·
 * 3 horas» con unidad (en el WhatsApp, el correo y el pedido).
 */
export function shopLineText(l: { qty: number; title: string; unit?: ShopUnit | null }, format: TenantFormat['number_format'] = 'dot_comma'): string {
    if (l.unit) return `${l.title} · ${shopQtyText(l.qty, l.unit, format)}`;
    return `${shopQtyText(l.qty, null, format)} × ${l.title}`;
}

/** El mensaje de WhatsApp de un pedido (lo arma el servidor: el número nunca viaja a la página). */
export function shopWhatsappMessage(
    order: {
        number: string;
        lines: readonly Pick<ShopOrderLineSnapshot, 'title' | 'qty' | 'subtotal' | 'unit'>[];
        shipping: number;
        total: number;
        /** v0.1.415 */
        discount?: number;
        coupon_code?: string;
        delivery: string;
        customer: Pick<ShopCustomer, 'name' | 'address' | 'city' | 'notes'> & { answers?: ReadonlyArray<{ label: string; text: string }> };
        url: string | null;
    },
    intro: string,
    money: (n: number) => string,
    format: TenantFormat['number_format'] = 'dot_comma',
): string {
    const out: string[] = [];
    out.push(`${(intro || SHOP_WHATSAPP_DEFAULT_INTRO).trim()} (${order.number})`);
    out.push('');
    for (const l of order.lines.slice(0, SHOP_MAX_LINES)) out.push(`• ${shopLineText(l, format)} — ${money(l.subtotal)}`);
    out.push('');
    if ((order.discount ?? 0) > 0) out.push(`Descuento${order.coupon_code ? ` (${order.coupon_code})` : ''}: -${money(order.discount ?? 0)}`);
    out.push(`Entrega: ${order.delivery}${order.shipping > 0 ? ` (${money(order.shipping)})` : ''}`);
    out.push(`Total: ${money(order.total)}`);
    out.push('');
    out.push(`A nombre de: ${order.customer.name}`);
    const where = [order.customer.address, order.customer.city].filter(Boolean).join(', ');
    if (where) out.push(`Dirección: ${where}`);
    if (order.customer.notes) out.push(`Notas: ${order.customer.notes}`);
    // v0.1.430 — Las respuestas de las preguntas propias del pago.
    for (const a of (order.customer.answers ?? []).slice(0, 12)) if (a.label && a.text) out.push(`${a.label}: ${a.text}`);
    if (order.url) {
        out.push('');
        out.push(`Ver el pedido: ${order.url}`);
    }
    return out.join('\n').slice(0, 3500);
}

export function shopWhatsappPhoneOk(phone: string): boolean {
    return PHONE_RE.test(phone.replace(/[\s().-]/g, ''));
}

// ── Meta pública ────────────────────────────────────────────────────────

export interface PublicShopDelivery {
    id: string;
    name: string;
    description: string;
    price: number;
    needs_address: boolean;
    /** v0.1.415 — «2 a 4 días hábiles». */
    eta: string;
    /** v0.1.415 — Envío gratis desde este monto en productos (null = nunca). */
    free_over: number | null;
    /** v0.1.415 — Zonas con su precio: con zonas, la persona elige a dónde. */
    zones: PublicShopZone[];
}

export interface PublicShopZone {
    id: string;
    name: string;
    price: number;
    free_over: number | null;
    eta: string;
}

export interface PublicShopPayment {
    method: ShopPaymentMethod;
    label: string;
    instructions: string;
}

export interface PublicShopMeta {
    title: string;
    description: string;
    company: string;
    logo_url: string | null;
    accent_color: string;
    currency: string;
    number_format: TenantFormat['number_format'];
    display: ShopDisplay;
    texts: ShopTexts;
    categories: string[];
    delivery: PublicShopDelivery[];
    payments: PublicShopPayment[];
    checkout: {
        require_terms: boolean;
        min_order: number | null;
        /** v0.1.430 — Qué datos se piden (celular, documento, notas) y las preguntas propias. */
        fields: PublicShopCheckoutFields;
    };
    seller: ShopSeller;
    policies: ShopPolicies;
    captcha?: PublicFormCaptcha | null;
    data_consent?: PublicDataConsent | null;
    /** v0.1.415 — La tienda tiene cupones activos: se ofrece «¿Tienes un cupón?». */
    coupons?: boolean;
    /** v0.1.416 — Los descargables: cuántos días sirve el enlace y cuántas veces se baja cada archivo (null = sin límite). */
    downloads?: { days: number; max: number | null };
    /** v0.1.417 — Hay suscripciones: si piden dirección (una caja que llega cada mes). */
    subscriptions?: { address: boolean };
    /** v0.1.418 — Medir conversiones (null = sólo los eventos para Tag Manager). */
    conversion?: PublicShopConversion | null;
    /** null = recibe pedidos; si no, el motivo de cerrada. */
    closed: string | null;
    /** Hay más productos que los que muestra la página. */
    truncated: boolean;
    /** v0.1.422 — El estilo (armado en el servidor: CSS y clases). */
    design?: ShopDesignView;
    /** v0.1.521 (ADR-S124) — La página de inicio (sin el dato: el catálogo, como siempre). */
    home?: PublicShopHome;
    /** v0.1.521 — Relacionados en la ficha y en el carrito (sin el dato: no se muestran). */
    related?: PublicShopRelated;
    /** v0.1.521 — Qué filtros ofrece (sin el dato: ninguno). */
    filters?: { price: boolean; attributes: boolean };
    /** v0.1.521 — Al comprar se ofrece guardar el carrito y recordarlo por correo. */
    recover?: boolean;
}

/** v0.1.422 — Lo que la página pública recibe del diseño (armado en el servidor). */
export interface ShopDesignView {
    css: string;
    classes: string;
    /** La foto de la portada (`img/<clave>` en la página; URL firmada en la vista previa). */
    hero_image: string | null;
    /** Sigue el modo del dispositivo (la vista previa ofrece claro/oscuro). */
    auto: boolean;
    /** v0.1.424 — Cómo se arma la ficha del producto (sin el dato: la clásica). */
    product?: ShopDesignProduct;
    /** v0.1.425 — Cómo se arma el pago (sin el dato: el clásico). */
    checkout?: ShopDesignCheckout;
}

// ── Conversiones (v0.1.418) ─────────────────────────────────────────────

/** Los pasos de la compra que se le avisan al sitio (nombres de comercio electrónico de Google). */
export const SHOP_ECOMMERCE_ACTIONS = ['view_item', 'add_to_cart', 'begin_checkout', 'purchase'] as const;
export type ShopEcommerceAction = (typeof SHOP_ECOMMERCE_ACTIONS)[number];

/** El evento estándar del píxel de Meta para cada paso. */
export const SHOP_META_EVENTS: Record<ShopEcommerceAction, string> = {
    view_item: 'ViewContent',
    add_to_cart: 'AddToCart',
    begin_checkout: 'InitiateCheckout',
    purchase: 'Purchase',
};

/** El evento del navegador que se dispara en el sitio en cada paso (`event.detail.action`). */
export const SHOP_DOM_EVENT = 'imagina:shop';

/** Lo que la página pública necesita para avisarle al sitio. */
export interface PublicShopConversion {
    google_ads: string | null;
    meta_event: boolean;
    /** Las etiquetas del enlace directo (null = no carga ninguna). */
    direct: PublicDirectTags | null;
}

/** Un producto en un evento de comercio electrónico. */
export interface ShopEcommerceItem {
    item_id: string;
    item_name: string;
    price: number;
    quantity: number;
    /** La variante («M / Rojo»), si la tiene. */
    item_variant?: string;
    item_category?: string;
}

/** La compra, para el evento `purchase` (lo arma el servidor con el pedido). */
export interface ShopPurchaseConversion {
    /** El número del pedido (`PED-0042`): Google y Meta no cuentan dos veces el mismo. */
    transaction_id: string;
    value: number;
    currency: string;
    shipping: number;
    coupon: string | null;
    items: ShopEcommerceItem[];
    /** Conversiones mejoradas (sólo si la tienda lo activó). */
    user_data?: { email?: string; phone_number?: string } | null;
}

/** El estado de un pedido como lo ve quien compró (página del pedido). */
export interface PublicShopOrder {
    number: string;
    created_at: string;
    status: ShopOrderStatus;
    status_label: string;
    payment_status: ShopPaymentStatus;
    payment_status_label: string;
    payment_method: ShopPaymentMethod;
    payment_label: string;
    payment_instructions: string;
    lines: { title: string; qty: number; unit_price: number; subtotal: number; unit?: ShopUnit }[];
    subtotal: number;
    /** v0.1.415 — Descuento del cupón (0 sin cupón). */
    discount: number;
    /** v0.1.415 — El código del cupón usado ('' sin cupón). */
    coupon_code: string;
    shipping: number;
    total: number;
    currency: string;
    delivery: string;
    customer: { name: string; email: string; address: string; city: string };
    /** Sólo con WhatsApp: abrir el chat con el pedido armado. */
    whatsapp_url: string | null;
    /** v0.1.413 — Con el pago en línea pendiente: adónde ir a pagar. */
    pay_url: string | null;
    /** v0.1.413 — Hasta cuándo se aparta el pedido para pagarlo en línea (ISO). */
    pay_until: string | null;
    /** v0.1.413 — Con qué se paga en línea («Mercado Pago», «Wompi», «PayPal»). */
    pay_provider: string | null;
    /** v0.1.417 — Un pedido de suscripción: cómo va el débito automático. */
    subscription?: PublicShopOrderSubscription | null;
    /** v0.1.413 — Lo que la persona tiene que saber del pago (se canceló por no pagar, llegó tarde…). */
    payment_note: string | null;
    /** v0.1.416 — Lo que se descarga (vacío si el pedido no trae descargables). */
    downloads: PublicShopDownload[];
    /** v0.1.416 — Por qué todavía no se descarga (falta el pago, venció, se canceló). */
    downloads_note: string | null;
    /** v0.1.416 — Hasta cuándo sirven las descargas (ISO; null = no aplica). */
    downloads_until: string | null;
    /** v0.1.416 — El pedido no se envía (todo se descarga). */
    digital_only: boolean;
    /** v0.1.521 — El envío, cuando ya salió. */
    shipment?: { carrier: string; tracking: string; url: string } | null;
    /**
     * v0.1.418 — La compra para medirla (null mientras no cuente: un pago en
     * línea sin pagar, un pedido cancelado). La página la avisa una vez.
     */
    conversion?: ShopPurchaseConversion | null;
}

/** v0.1.417 — La suscripción de un pedido, como la ve quien compró. */
export interface PublicShopOrderSubscription {
    /** `pending` = falta autorizar la tarjeta; `active` = al día; `failed` = un cobro no pasó; `cancelled` = terminó. */
    state: 'pending' | 'active' | 'failed' | 'cancelled';
    /** El estado en palabras («Al día», «Reintentando el cobro»). */
    label: string;
    amount: number;
    currency: string;
    frequency: number;
    frequency_type: 'months' | 'days';
    trial_days: number;
    cycles: number | null;
    /** Adónde ir a autorizar la tarjeta (sólo mientras falta). */
    url: string | null;
    provider: 'mercadopago' | 'paypal';
    /** El próximo cobro (AAAA-MM-DD; null si no hay). */
    next_charge: string | null;
}

/** v0.1.416 — Un archivo de un pedido, como lo ve quien compró. */
export interface PublicShopDownload {
    /** El producto (o variante) y el archivo: la dirección de la descarga. */
    product_id: number;
    file_id: number;
    /** El producto («Plantilla de presupuesto»). */
    title: string;
    /** El nombre del archivo («presupuesto-2026.xlsx»). */
    name: string;
    size: number | null;
    /** null = todavía no se puede bajar (o ya no). */
    url: string | null;
    used: number;
    /** null = sin límite. */
    max: number | null;
}

/** v0.1.416 — «Mis pedidos»: los pedidos de un correo en esta tienda. */
export interface PublicShopMyOrders {
    email: string;
    orders: Array<{
        number: string;
        created_at: string;
        status: ShopOrderStatus;
        status_label: string;
        payment_status: ShopPaymentStatus;
        payment_status_label: string;
        total: number;
        currency: string;
        items: number;
        /** Cuántos archivos para descargar trae. */
        downloads: number;
        /** v0.1.417 — Un pedido de suscripción: «Cada mes · Al día» (null si no es suscripción). */
        subscription?: string | null;
        /** `?pedido=<token>` de esta tienda. */
        order_token: string;
    }>;
}

/**
 * v0.1.418 — El indicativo de los países con moneda propia (Google pide el
 * teléfono con «+» para las conversiones mejoradas). Las monedas que comparten
 * varios países (USD, EUR) no adivinan nada.
 */
const SHOP_CURRENCY_DIAL: Readonly<Record<string, string>> = {
    COP: '57',
    MXN: '52',
    CLP: '56',
    PEN: '51',
    ARS: '54',
    UYU: '598',
    PYG: '595',
    BOB: '591',
    BRL: '55',
    GTQ: '502',
    CRC: '506',
    HNL: '504',
    NIO: '505',
    VES: '58',
};

/**
 * El teléfono de quien compra en E.164, o '' si no se puede saber. Uno escrito
 * sin indicativo («300 111 2233») toma el del país de la moneda de la tienda;
 * sin un país claro no se manda (mejor nada que un número equivocado).
 */
export function shopE164Phone(raw: string, currency: string): string {
    let s = raw.replace(/[^\d+]/g, '');
    if (s.startsWith('00')) s = `+${s.slice(2)}`;
    if (!s.startsWith('+')) {
        const dial = SHOP_CURRENCY_DIAL[currency.toUpperCase()];
        if (!dial || s === '') return '';
        // Con el indicativo ya escrito (sin el «+»), o el número local sin el 0 de tronco.
        s = s.length > 10 && s.startsWith(dial) ? `+${s}` : `+${dial}${s.replace(/^0+/, '')}`;
    }
    return /^\+\d{8,15}$/.test(s) ? s : '';
}

/**
 * v0.1.418 — La compra de un pedido para medirla (`purchase`). Puro: lo usa
 * el servidor al devolver el pedido y lo prueban los tests. El producto de
 * una variante se informa con el id del PRODUCTO (así se suma con el mismo
 * producto comprado en otra talla) y la variante en `item_variant`.
 */
export function shopPurchaseConversion(o: {
    number: string;
    total: number;
    currency: string;
    shipping: number;
    couponCode: string;
    lines: readonly ShopOrderLineSnapshot[];
    customer: { email?: string; phone?: string };
    shareContact: boolean;
}): ShopPurchaseConversion {
    const items: ShopEcommerceItem[] = o.lines.map((l) => {
        const variant = l.parent_id ? l.title.split(' · ').slice(1).join(' · ').trim() : '';
        const name = variant ? l.title.slice(0, l.title.length - variant.length - 3).trim() : l.title;
        // v0.1.429 — Google y Meta esperan cantidades enteras: con decimales (1,5 kg) va 1 al precio de la línea.
        const whole = Number.isInteger(l.qty);
        return {
            item_id: String(l.parent_id ?? l.product_id),
            item_name: name.slice(0, 120),
            price: whole ? l.unit_price : l.subtotal,
            quantity: whole ? l.qty : 1,
            ...(variant ? { item_variant: variant.slice(0, 120) } : {}),
        };
    });
    const out: ShopPurchaseConversion = {
        transaction_id: o.number,
        value: o.total,
        currency: o.currency,
        shipping: o.shipping,
        coupon: o.couponCode.trim() || null,
        items,
    };
    if (o.shareContact) {
        const email = (o.customer.email ?? '').trim().toLowerCase();
        const phone = shopE164Phone(o.customer.phone ?? '', o.currency);
        if (email || phone) out.user_data = { ...(email ? { email } : {}), ...(phone ? { phone_number: phone } : {}) };
    }
    return out;
}
