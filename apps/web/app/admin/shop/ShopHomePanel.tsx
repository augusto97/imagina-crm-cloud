import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Image as ImageIcon, Layers, Plus, Sparkles, Star, Tag, Trash2, X, type LucideIcon } from 'lucide-react';
import {
    SHOP_HOME_BLOCK_LABELS,
    SHOP_HOME_BLOCK_TITLES,
    SHOP_HOME_BLOCK_TYPES,
    SHOP_HOME_MAX_BLOCKS,
    SHOP_HOME_MAX_PICKS,
    newShopItemId,
    shopHomeBlockSchema,
    type ShopConfig,
    type ShopHomeBlock,
    type ShopHomeBlockType,
    type ShopHomeLink,
    type ShopOptions,
} from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { ImageUpload } from '../forms/design/ImageUpload';
import { PanelBody, SubSection, Switch, SwitchRow } from '../widgets/widgetUi';
import { Field, Segmented, type Patch } from './ShopPanels';
import { useShopProducts } from './useShops';

/**
 * v0.1.521 (ADR-S124) — La página de inicio de la tienda: secciones que se
 * agregan, se ordenan y se prenden o apagan. Los productos de «Ofertas»,
 * «Lo más nuevo» y «Una categoría» salen solos del catálogo.
 */

const TYPE_ICON: Record<ShopHomeBlockType, LucideIcon> = { banner: ImageIcon, collection: Layers, offers: Tag, new: Sparkles, picks: Star };
const TYPE_HINT: Record<ShopHomeBlockType, string> = {
    banner: 'Una foto o un color con un mensaje y un botón.',
    collection: 'Los productos de una categoría.',
    offers: 'Los que tienen un precio anterior más alto.',
    new: 'Los últimos que agregaste a la lista.',
    picks: 'Los que tú eliges, en tu orden.',
};

/** Qué dice la fila de una sección cerrada. */
function blockSummary(b: ShopHomeBlock): string {
    if (b.type === 'banner') return b.title || b.text || (b.image_file_id !== null ? __('Sólo la foto') : __('Falta la foto o un texto'));
    if (b.type === 'collection') return b.category || __('Falta elegir la categoría');
    if (b.type === 'picks') return b.product_ids.length === 0 ? __('Falta elegir los productos') : b.product_ids.length === 1 ? __('1 producto') : sprintf(__('%d productos'), b.product_ids.length);
    return sprintf(__('Hasta %d productos'), b.limit);
}

/** Buscar un producto del catálogo y elegirlo (uno o varios). */
function ProductPicker({ shopId, value, onChange, max, testId }: { shopId: number; value: number[]; onChange: (ids: number[]) => void; max: number; testId: string }): JSX.Element {
    const [q, setQ] = useState('');
    const [picked, setPicked] = useState<Map<number, string>>(new Map());
    const products = useShopProducts(shopId, q.trim(), true);
    const titleOf = (id: number): string => picked.get(id) ?? products.data?.find((p) => p.id === id)?.title ?? sprintf(__('Producto #%d'), id);
    const move = (i: number, dir: -1 | 1): void => {
        const next = [...value];
        [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
        onChange(next);
    };
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
            {value.length > 0 && (
                <ul className="imcrm-m-0 imcrm-flex imcrm-list-none imcrm-flex-col imcrm-gap-1 imcrm-p-0">
                    {value.map((id, i) => (
                        <li key={id} className="imcrm-flex imcrm-items-center imcrm-gap-0.5 imcrm-rounded-md imcrm-bg-muted/60 imcrm-py-0.5 imcrm-pl-2.5 imcrm-pr-1 imcrm-text-[12.5px]">
                            <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate">{titleOf(id)}</span>
                            {max > 1 && (
                                <>
                                    <Button variant="ghost" size="icon" className="imcrm-h-7 imcrm-w-7" disabled={i === 0} onClick={() => move(i, -1)} aria-label={sprintf(__('Subir %s'), titleOf(id))}>
                                        <ArrowUp className="imcrm-h-3.5 imcrm-w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="imcrm-h-7 imcrm-w-7" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={sprintf(__('Bajar %s'), titleOf(id))}>
                                        <ArrowDown className="imcrm-h-3.5 imcrm-w-3.5" />
                                    </Button>
                                </>
                            )}
                            <Button variant="ghost" size="icon" className="imcrm-h-7 imcrm-w-7" onClick={() => onChange(value.filter((x) => x !== id))} aria-label={sprintf(__('Quitar %s'), titleOf(id))}>
                                <X className="imcrm-h-3.5 imcrm-w-3.5" />
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            {(max === 1 ? value.length === 0 : value.length < max) && (
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={__('Buscar un producto…')} aria-label={__('Buscar un producto')} data-testid={`${testId}-search`} />
            )}
            {q.trim() !== '' && (
                <div className="imcrm-max-h-44 imcrm-overflow-y-auto imcrm-rounded-md imcrm-border imcrm-border-border">
                    {(products.data ?? [])
                        .filter((p) => !value.includes(p.id))
                        .slice(0, 12)
                        .map((p) => (
                            <button
                                key={p.id}
                                type="button"
                                className="imcrm-block imcrm-w-full imcrm-truncate imcrm-px-2.5 imcrm-py-1.5 imcrm-text-left imcrm-text-[12.5px] hover:imcrm-bg-muted"
                                onClick={() => {
                                    setPicked((m) => new Map(m).set(p.id, p.title));
                                    onChange([...value, p.id].slice(-max));
                                    setQ('');
                                }}
                                data-testid={testId}
                            >
                                {p.title}
                            </button>
                        ))}
                    {products.data?.length === 0 && <p className="imcrm-px-2.5 imcrm-py-2 imcrm-text-[12px] imcrm-text-muted-foreground">{__('No hay productos con ese nombre.')}</p>}
                </div>
            )}
        </div>
    );
}

function CategorySelect({ value, onChange, categories, testId }: { value: string; onChange: (v: string) => void; categories: string[]; testId: string }): JSX.Element {
    return (
        <>
            <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={__('Categoría')} data-testid={testId}>
                <option value="">{__('Elige una…')}</option>
                {(value !== '' && !categories.includes(value) ? [value, ...categories] : categories).map((c) => (
                    <option key={c} value={c}>
                        {c}
                    </option>
                ))}
            </Select>
            {categories.length === 0 && <p className="imcrm-text-[11.5px] imcrm-text-muted-foreground">{__('Tus productos todavía no tienen categoría: elige la columna en Productos.')}</p>}
        </>
    );
}

function BlockFields({ shopId, b, set, categories }: { shopId: number; b: ShopHomeBlock; set: (p: Partial<ShopHomeBlock>) => void; categories: string[] }): JSX.Element {
    if (b.type === 'banner') {
        return (
            <>
                <ImageUpload label={__('Foto')} fileId={b.image_file_id} onChange={(id) => set({ image_file_id: id })} maxSide={2000} hint={__('Mejor horizontal. Sin foto, el banner va con el color de la tienda.')} testId="shop-home-image" />
                <Field label={__('Título')}>
                    <Input value={b.title} maxLength={80} placeholder={__('Ej.: Llegó la cosecha nueva')} onChange={(e) => set({ title: e.target.value })} data-testid="shop-home-title" />
                </Field>
                <Field label={__('Texto')}>
                    <Textarea value={b.text} maxLength={240} rows={2} onChange={(e) => set({ text: e.target.value })} />
                </Field>
                <Field label={__('Al tocarlo')}>
                    <Select value={b.link} onChange={(e) => set({ link: e.target.value as ShopHomeLink })} data-testid="shop-home-link">
                        <option value="catalog">{__('Muestra todos los productos')}</option>
                        <option value="category">{__('Muestra una categoría')}</option>
                        <option value="product">{__('Abre un producto')}</option>
                        <option value="none">{__('No hace nada')}</option>
                    </Select>
                </Field>
                {b.link === 'category' && <CategorySelect value={b.link_category} onChange={(v) => set({ link_category: v })} categories={categories} testId="shop-home-link-category" />}
                {b.link === 'product' && <ProductPicker shopId={shopId} value={b.link_product_id === null ? [] : [b.link_product_id]} onChange={(ids) => set({ link_product_id: ids[0] ?? null })} max={1} testId="shop-home-link-product" />}
                {b.link !== 'none' && (
                    <Field label={__('Botón')} hint={__('Vacío = sin botón: se toca toda la imagen.')}>
                        <Input value={b.button} maxLength={40} placeholder={__('Ej.: Ver productos')} onChange={(e) => set({ button: e.target.value })} data-testid="shop-home-button" />
                    </Field>
                )}
                <Field label={__('Alto')}>
                    <Segmented value={b.height} onChange={(height) => set({ height })} options={[['short', __('Bajo')], ['medium', __('Medio')], ['tall', __('Alto')]]} />
                </Field>
                <Field label={__('Texto a')}>
                    <Segmented value={b.align} onChange={(align) => set({ align })} options={[['left', __('La izquierda')], ['center', __('El centro')]]} />
                </Field>
                {b.image_file_id !== null && (b.title !== '' || b.text !== '' || b.button !== '') && (
                    <Field label={sprintf(__('Oscurecer la foto: %d %%'), b.overlay)} hint={__('Para que el texto se lea bien encima.')}>
                        <input type="range" min={0} max={80} step={5} value={b.overlay} onChange={(e) => set({ overlay: Number(e.target.value) })} className="imcrm-w-full imcrm-accent-primary" aria-label={__('Oscurecer la foto')} />
                    </Field>
                )}
            </>
        );
    }
    return (
        <>
            {b.type === 'collection' && (
                <Field label={__('Categoría')}>
                    <CategorySelect value={b.category} onChange={(category) => set({ category })} categories={categories} testId="shop-home-category" />
                </Field>
            )}
            {b.type === 'picks' && (
                <Field label={__('Productos')}>
                    <ProductPicker shopId={shopId} value={b.product_ids} onChange={(product_ids) => set({ product_ids })} max={SHOP_HOME_MAX_PICKS} testId="shop-home-pick" />
                </Field>
            )}
            <Field label={__('Título')}>
                <Input value={b.title} maxLength={80} placeholder={b.type === 'collection' ? b.category : __(SHOP_HOME_BLOCK_TITLES[b.type])} onChange={(e) => set({ title: e.target.value })} data-testid="shop-home-title" />
            </Field>
            <Field label={__('Texto (opcional)')}>
                <Input value={b.text} maxLength={240} onChange={(e) => set({ text: e.target.value })} />
            </Field>
            {b.type !== 'picks' && (
                <Field label={__('Cuántos, como máximo')}>
                    <Segmented value={b.limit} onChange={(limit) => set({ limit })} options={[[4, '4'], [6, '6'], [8, '8'], [12, '12']]} />
                </Field>
            )}
        </>
    );
}

export function HomePanel({ shopId, config, options, patch }: { shopId: number; config: ShopConfig; options: ShopOptions; patch: Patch }): JSX.Element {
    const blocks = config.home.blocks;
    const [open, setOpen] = useState<string | null>(null);
    const setBlocks = (fn: (b: ShopHomeBlock[]) => ShopHomeBlock[]): void => patch((c) => ({ ...c, home: { ...c.home, blocks: fn(c.home.blocks) } }));
    const setOne = (id: string, p: Partial<ShopHomeBlock>): void => setBlocks((l) => l.map((b) => (b.id === id ? { ...b, ...p } : b)));
    const add = (type: ShopHomeBlockType): void => {
        const id = newShopItemId(blocks.map((b) => b.id));
        setBlocks((l) => [...l, shopHomeBlockSchema.parse({ id, type, category: type === 'collection' ? (options.categories[0] ?? '') : '' })]);
        setOpen(id);
    };
    const move = (i: number, dir: -1 | 1): void =>
        setBlocks((l) => {
            const next = [...l];
            [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
            return next;
        });
    return (
        <PanelBody testId="shop-home-panel" tour="shop-home">
            <SubSection title={__('Secciones')} hint={blocks.length === 0 ? __('Sin secciones, la tienda abre directo en los productos. Agrega la primera aquí abajo.') : __('Se ven en este orden. Una sección sin productos para mostrar no aparece.')}>
                {blocks.length > 0 && (
                    <ul className="imcrm-m-0 imcrm-flex imcrm-list-none imcrm-flex-col imcrm-gap-2 imcrm-p-0">
                        {blocks.map((b, i) => {
                            const Icon = TYPE_ICON[b.type];
                            const isOpen = open === b.id;
                            return (
                                <li key={b.id} className={cn('imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card', !b.active && 'imcrm-opacity-70')} data-testid="shop-home-block" data-type={b.type}>
                                    <div className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-p-2">
                                        <button type="button" className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-gap-2.5 imcrm-rounded-lg imcrm-p-1 imcrm-text-left hover:imcrm-bg-muted/50" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : b.id)} data-testid="shop-home-block-open">
                                            <span className="imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted imcrm-text-muted-foreground" aria-hidden>
                                                <Icon className="imcrm-h-4 imcrm-w-4" />
                                            </span>
                                            <span className="imcrm-min-w-0 imcrm-flex-1">
                                                <span className="imcrm-block imcrm-text-[13px] imcrm-font-medium">{__(SHOP_HOME_BLOCK_LABELS[b.type])}</span>
                                                <span className="imcrm-block imcrm-truncate imcrm-text-[11.5px] imcrm-text-muted-foreground">{blockSummary(b)}</span>
                                            </span>
                                            <ChevronDown className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-transition-transform', isOpen && 'imcrm-rotate-180')} aria-hidden />
                                        </button>
                                        <Switch checked={b.active} onChange={(active) => setOne(b.id, { active })} label={sprintf(__('Mostrar «%s»'), __(SHOP_HOME_BLOCK_LABELS[b.type]))} />
                                    </div>
                                    {isOpen && (
                                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3.5 imcrm-border-t imcrm-border-border imcrm-p-3">
                                            <BlockFields shopId={shopId} b={b} set={(p) => setOne(b.id, p)} categories={options.categories} />
                                            <div className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-border-t imcrm-border-border imcrm-pt-2">
                                                <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                                                    <ArrowUp className="imcrm-h-3.5 imcrm-w-3.5" />
                                                    {__('Subir')}
                                                </Button>
                                                <Button variant="ghost" size="sm" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>
                                                    <ArrowDown className="imcrm-h-3.5 imcrm-w-3.5" />
                                                    {__('Bajar')}
                                                </Button>
                                                <Button variant="ghost" size="sm" className="imcrm-ml-auto imcrm-text-destructive hover:imcrm-text-destructive" onClick={() => setBlocks((l) => l.filter((x) => x.id !== b.id))} data-testid="shop-home-remove">
                                                    <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                                                    {__('Quitar')}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </SubSection>
            {blocks.length < SHOP_HOME_MAX_BLOCKS && (
                <SubSection title={__('Agregar una sección')}>
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                        {SHOP_HOME_BLOCK_TYPES.map((t) => {
                            const Icon = TYPE_ICON[t];
                            return (
                                <button key={t} type="button" onClick={() => add(t)} className="imcrm-flex imcrm-items-center imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-px-3 imcrm-py-2 imcrm-text-left imcrm-transition-colors hover:imcrm-bg-muted/50" data-testid={`shop-home-add-${t}`}>
                                    <Icon className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                                    <span className="imcrm-min-w-0 imcrm-flex-1">
                                        <span className="imcrm-block imcrm-text-[13px] imcrm-font-medium">{__(SHOP_HOME_BLOCK_LABELS[t])}</span>
                                        <span className="imcrm-block imcrm-text-[11.5px] imcrm-text-muted-foreground">{__(TYPE_HINT[t])}</span>
                                    </span>
                                    <Plus className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                                </button>
                            );
                        })}
                    </div>
                </SubSection>
            )}
            {blocks.length > 0 && (
                <SubSection title={__('Después de las secciones')}>
                    <SwitchRow
                        label={__('Mostrar todos los productos')}
                        hint={__('Apagado, la página termina con el botón «Ver todos los productos».')}
                        checked={config.home.show_catalog}
                        onChange={(show_catalog) => patch((c) => ({ ...c, home: { ...c.home, show_catalog } }))}
                        testId="shop-home-catalog"
                    />
                </SubSection>
            )}
        </PanelBody>
    );
}
