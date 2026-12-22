import { describe, expect, it } from 'vitest';
import { defaultShopConfig, readShopConfig } from './shop';
import {
    countShopFilters,
    emptyShopFilters,
    publicShopCartSaveSchema,
    readShopHome,
    shopFacets,
    shopHomeBlockProducts,
    shopHomeFileIds,
    shopMatchesFilters,
    shopOnSale,
    shopRelatedProducts,
} from './shop-merch';
import type { PublicShopProduct } from './shop-logic';

const product = (id: number, over: Partial<PublicShopProduct> = {}): PublicShopProduct => ({
    id,
    title: `Producto ${id}`,
    price: id * 1000,
    compare_price: null,
    images: [],
    description: '',
    categories: [],
    stock: null,
    sku: '',
    created_at: `2026-12-${String(id).padStart(2, '0')}T00:00:00.000Z`,
    ...over,
});

const shirt = product(1, {
    price: 30_000,
    options: [
        { name: 'Talla', values: ['S', 'M'] },
        { name: 'Color', values: ['Rojo', 'Azul'] },
    ],
    variants: [
        { id: 11, label: 'S / Rojo', values: ['S', 'Rojo'], price: 30_000, compare_price: null, stock: 3, sku: '', images: [] },
        { id: 12, label: 'M / Azul', values: ['M', 'Azul'], price: 45_000, compare_price: 60_000, stock: 1, sku: '', images: [] },
    ],
});

describe('la configuración de «vender más»', () => {
    it('una tienda que ya existía no cambia sola; una nueva nace con relacionados y filtros', () => {
        const old = readShopConfig({ currency: 'COP' });
        expect(old.home).toEqual({ blocks: [], show_catalog: true });
        expect(old.related).toMatchObject({ product: false, cart: false });
        expect(old.filters).toEqual({ price: false, attributes: false });
        expect(old.recover).toMatchObject({ enabled: false, after_hours: 3, coupon: '' });
        const fresh = readShopConfig(defaultShopConfig());
        expect(fresh.related).toMatchObject({ product: true, cart: true });
        expect(fresh.filters).toEqual({ price: true, attributes: true });
        // Escribirle a la gente siempre lo decide la empresa.
        expect(fresh.recover.enabled).toBe(false);
    });

    it('un bloque que no se entiende se descarta y los demás quedan; lo guardado vuelve igual', () => {
        const home = readShopHome({
            blocks: [
                { id: 'a1', type: 'banner', title: 'Navidad', image_file_id: 7, link: 'category', link_category: 'Café' },
                { id: 'a1', type: 'new' },
                { id: 'x', type: 'inventado' },
                'nada',
                { id: 'b2', type: 'picks', product_ids: [3, 1], limit: 900 },
            ],
            show_catalog: false,
        });
        expect(home.blocks.map((b) => b.id)).toEqual(['a1', 'b2']);
        expect(home.blocks[1]).toMatchObject({ product_ids: [3, 1], limit: 8, active: true });
        expect(home.show_catalog).toBe(false);
        expect(readShopConfig({ home }).home).toEqual(home);
        expect(shopHomeFileIds(home)).toEqual([7]);
    });

    it('el cupón del recordatorio se guarda como se escribe un cupón', () => {
        expect(readShopConfig({ recover: { enabled: true, coupon: ' vuelve10 ' } }).recover.coupon).toBe('VUELVE10');
        expect(readShopConfig({ recover: { coupon: '¡no!' } }).recover.coupon).toBe('');
    });

    it('sin la casilla marcada no se puede guardar un carrito', () => {
        const base = { email: ' Ana@Ejemplo.TEST ', lines: [{ product_id: 1, qty: 2 }] };
        expect(publicShopCartSaveSchema.safeParse(base).success).toBe(false);
        expect(publicShopCartSaveSchema.safeParse({ ...base, consent: false }).success).toBe(false);
        expect(publicShopCartSaveSchema.parse({ ...base, consent: true }).email).toBe('ana@ejemplo.test');
        expect(publicShopCartSaveSchema.safeParse({ ...base, consent: true, lines: [] }).success).toBe(false);
    });
});

describe('los productos de la página de inicio', () => {
    const list = [product(1, { categories: ['Café'] }), product(2, { categories: ['Té'], compare_price: 9000 }), product(3, { categories: ['Café'], stock: 0 }), product(4, { categories: ['Café'] })];
    const block = (over: object) => ({ type: 'collection' as const, category: '', product_ids: [], limit: 8, ...over });

    it('una categoría, las ofertas y lo nuevo se arman solos y sin agotados', () => {
        expect(shopHomeBlockProducts(block({ category: 'Café' }), list)).toEqual([1, 4]);
        expect(shopHomeBlockProducts(block({ type: 'offers' }), list)).toEqual([2]);
        expect(shopHomeBlockProducts(block({ type: 'new', limit: 2 }), list)).toEqual([4, 2]);
        expect(shopHomeBlockProducts(block({ type: 'banner' }), list)).toEqual([]);
    });

    it('los elegidos a mano van en su orden, sin los que ya no están', () => {
        expect(shopHomeBlockProducts(block({ type: 'picks', product_ids: [3, 99, 1, 3] }), list)).toEqual([3, 1]);
    });

    it('una variante en oferta pone el producto en oferta', () => {
        expect(shopOnSale(shirt)).toBe(true);
        expect(shopOnSale(product(1))).toBe(false);
        expect(shopOnSale(product(1, { compare_price: 500 }))).toBe(false);
    });
});

describe('los relacionados', () => {
    const list = [
        product(1, { categories: ['Café', 'Regalos'], related: [5, 1, 3] }),
        product(2, { categories: ['Café'] }),
        product(3, { categories: ['Té'], stock: 0 }),
        product(4, { categories: ['Café', 'Regalos'] }),
        product(5, { categories: ['Tazas'] }),
        product(6, { categories: ['Café'], price: null }),
    ];

    it('primero los elegidos; se completan con los que comparten más categorías', () => {
        expect(shopRelatedProducts([list[0]!], list, { fill: true, limit: 4 })).toEqual([5, 4, 2]);
        expect(shopRelatedProducts([list[0]!], list, { fill: false, limit: 4 })).toEqual([5]);
        expect(shopRelatedProducts([list[0]!], list, { fill: true, limit: 2 })).toEqual([5, 4]);
    });

    it('en el carrito no repite lo que ya está', () => {
        expect(shopRelatedProducts([list[0]!, list[3]!], list, { fill: true, limit: 4 })).toEqual([5, 2]);
        expect(shopRelatedProducts([], list, { fill: true, limit: 4 })).toEqual([]);
        expect(shopRelatedProducts([product(9)], list, { fill: true, limit: 4 })).toEqual([]);
    });
});

describe('los filtros', () => {
    const many = [shirt, ...Array.from({ length: 6 }, (_, i) => product(i + 2))];

    it('sólo se ofrece lo que separa', () => {
        const f = shopFacets(many, { price: true, attributes: true });
        expect(f.price).toEqual({ min: 2000, max: 45_000 });
        expect(f.offers).toBe(true);
        expect(f.attributes).toEqual([
            { name: 'Talla', values: ['S', 'M'] },
            { name: 'Color', values: ['Rojo', 'Azul'] },
        ]);
        expect(shopFacets(many.slice(0, 3), { price: true, attributes: true })).toEqual({ price: null, attributes: [], offers: false });
        expect(shopFacets(many, { price: false, attributes: false })).toEqual({ price: null, attributes: [], offers: false });
        const same = Array.from({ length: 8 }, (_, i) => product(i + 1, { price: 5000 }));
        expect(shopFacets(same, { price: true, attributes: true }).price).toBeNull();
    });

    it('con variantes, una sola tiene que cumplir todo', () => {
        const f = { ...emptyShopFilters(), attributes: { Talla: ['S'], Color: ['Azul'] } };
        expect(shopMatchesFilters(shirt, f)).toBe(false);
        expect(shopMatchesFilters(shirt, { ...f, attributes: { Talla: ['S', 'M'], Color: ['Azul'] } })).toBe(true);
        expect(shopMatchesFilters(shirt, { ...emptyShopFilters(), max: 35_000, attributes: { Talla: ['M'] } })).toBe(false);
        expect(shopMatchesFilters(product(2), { ...emptyShopFilters(), attributes: { Talla: ['M'] } })).toBe(false);
    });

    it('por precio y en oferta', () => {
        expect(shopMatchesFilters(product(3), { ...emptyShopFilters(), min: 3000, max: 3000 })).toBe(true);
        expect(shopMatchesFilters(product(3), { ...emptyShopFilters(), min: 3001 })).toBe(false);
        expect(shopMatchesFilters(product(3, { price: null }), { ...emptyShopFilters(), min: 1 })).toBe(false);
        expect(shopMatchesFilters(product(3, { price: null }), emptyShopFilters())).toBe(true);
        expect(shopMatchesFilters(product(3), { ...emptyShopFilters(), offers: true })).toBe(false);
        expect(countShopFilters({ min: 1, max: 5, offers: true, attributes: { Talla: ['M', 'S'], Color: [] } })).toBe(3);
    });
});
