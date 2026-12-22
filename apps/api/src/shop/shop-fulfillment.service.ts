import { BadRequestException, Injectable, Logger, NotFoundException, Optional, type OnModuleInit } from '@nestjs/common';
import {
    SHOP_ORDER_STATUSES,
    SHOP_ORDER_STATUS_LABELS,
    SHOP_ORDER_TABS,
    SHOP_PAYMENT_METHOD_LABELS,
    SHOP_PAYMENT_STATUS_LABELS,
    jsonbKeyForField,
    readShopListMarker,
    readShopShipment,
    shopLineText,
    shopTrackingUrl,
    type ShopOrderLineSnapshot,
    type ShopOrderRowDto,
    type ShopOrderStatus,
    type ShopOrderStatusInput,
    type ShopOrderTab,
    type ShopOrdersBulkInput,
    type ShopOrdersBulkResult,
    type ShopOrdersPageDto,
    type ShopPaymentMethod,
    type ShopPaymentStatus,
    type TenantFormat,
} from '@imagina-base/shared';
import { and, desc, eq, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { records, shopOrders, type ShopOrderRow } from '../db/schema';
import { MailService } from '../mail/mail.service';
import { senderName } from '../portal/portal-email';
import { RecordChangeHub, type RecordChange } from '../records/record-change-hub';
import { RecordsService, type Actor } from '../records/records.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { shopOrderStatusEmail } from './shop-email';
import { ShopOrdersService } from './shop-orders.service';

const PAGE = 30;
const NOTICE_STATUSES: readonly ShopOrderStatus[] = ['en_preparacion', 'enviado', 'entregado', 'cancelado'];

/** El estado del pedido: lo que dice el registro; sin columna de estado, si se canceló o no. */
const statusSql = sql<string>`COALESCE(${records.data}->>('f' || ${shopOrders.statusFieldId}), CASE WHEN ${shopOrders.cancelledAt} IS NOT NULL THEN 'cancelado' ELSE 'nuevo' END)`;
/** Un pedido en línea (o una suscripción) que todavía nadie pagó: no hay nada que preparar. */
const waitingPaySql = sql`(${shopOrders.paymentMethod} IN ('online', 'subscription') AND ${shopOrders.paymentStatus} = 'pendiente')`;

const TAB_SQL: Record<ShopOrderTab, SQL> = {
    todo: sql`(${statusSql} NOT IN ('enviado', 'entregado', 'cancelado') AND NOT ${waitingPaySql})`,
    unpaid: sql`(${statusSql} NOT IN ('enviado', 'entregado', 'cancelado') AND ${waitingPaySql})`,
    shipped: sql`${statusSql} = 'enviado'`,
    delivered: sql`${statusSql} = 'entregado'`,
    cancelled: sql`${statusSql} = 'cancelado'`,
    all: sql`TRUE`,
};

function notFound(): never {
    throw new NotFoundException({ code: 'shop_order_not_found', message: 'Ese registro no es un pedido de la tienda.', data: { status: 404 } });
}

/**
 * v0.1.521 (ADR-S123) — Despachar los pedidos: la pestaña «Pedidos» (por
 * estado), mover uno o varios de estado, la guía del envío y el aviso a quien
 * compró. El estado se cambia por `RecordsService.update`: vale el permiso de
 * cada persona y corre lo de siempre (historial, automatizaciones, devolver el
 * stock al cancelar).
 */
@Injectable()
export class ShopFulfillmentService implements OnModuleInit {
    private readonly logger = new Logger(ShopFulfillmentService.name);
    /** Registros que está moviendo este servicio: el aviso lo decide quien tocó el botón. */
    private readonly moving = new Set<number>();

    constructor(
        private readonly tenantDb: TenantDb,
        private readonly orders: ShopOrdersService,
        private readonly recordsSvc: RecordsService,
        @Optional() private readonly mail?: MailService,
        @Optional() private readonly changes?: RecordChangeHub,
    ) {}

    onModuleInit(): void {
        this.changes?.subscribe((c) => this.onRecordChange(c));
    }

    async list(tenantId: number, shopId: number, opts: { tab: ShopOrderTab; q?: string; cursor?: number | null }): Promise<ShopOrdersPageDto> {
        const q = (opts.q ?? '').trim().slice(0, 80);
        const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
        const base = and(
            eq(shopOrders.tenantId, tenantId),
            eq(shopOrders.shopId, shopId),
            isNull(records.deletedAt),
            q
                ? sql`(${shopOrders.number} ILIKE ${like} OR ${shopOrders.customer}->>'name' ILIKE ${like} OR ${shopOrders.customer}->>'email' ILIKE ${like} OR ${shopOrders.customer}->>'phone' ILIKE ${like} OR ${shopOrders.shipment}->>'tracking' ILIKE ${like})`
                : undefined,
        );
        const on = and(eq(records.id, shopOrders.recordId), eq(records.tenantId, shopOrders.tenantId));
        const { rows, counts } = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const rows = await tx
                .select({ o: shopOrders, status: statusSql, listId: records.listId })
                .from(shopOrders)
                .innerJoin(records, on)
                .where(and(base, TAB_SQL[opts.tab], opts.cursor ? lt(shopOrders.id, opts.cursor) : undefined))
                .orderBy(desc(shopOrders.id))
                .limit(PAGE + 1);
            const [counts] = await tx
                .select(Object.fromEntries(SHOP_ORDER_TABS.map((t) => [t, sql<number>`COUNT(*) FILTER (WHERE ${TAB_SQL[t]})::int`])) as Record<ShopOrderTab, SQL<number>>)
                .from(shopOrders)
                .innerJoin(records, on)
                .where(base);
            return { rows, counts };
        });
        const page = rows.slice(0, PAGE);
        const ctx = await this.orders.shopCtx(tenantId, shopId);
        const format = ctx ? this.orders.numberFormatOf(ctx) : 'dot_comma';
        return {
            rows: page.map((r) => this.toDto(r.o, r.status, r.listId, format, ctx?.config.checkout.notify_status === true)),
            next_cursor: rows.length > PAGE ? page[page.length - 1]!.o.id : null,
            counts: counts as Record<ShopOrderTab, number>,
        };
    }

    /** El pedido de un registro, para la ficha (null = no es un pedido). */
    async one(tenantId: number, recordId: number): Promise<ShopOrderRowDto | null> {
        const hit = await this.load(tenantId, recordId);
        if (!hit) return null;
        const ctx = await this.orders.shopCtx(tenantId, hit.o.shopId);
        return this.toDto(hit.o, hit.status, hit.listId, ctx ? this.orders.numberFormatOf(ctx) : 'dot_comma', ctx?.config.checkout.notify_status === true);
    }

    /** Mueve un pedido de estado, guarda su envío y, si se pide, le avisa a quien compró. */
    async setStatus(tenantId: number, actor: Actor, recordId: number, input: ShopOrderStatusInput): Promise<{ order: ShopOrderRowDto; notified: boolean }> {
        const hit = await this.load(tenantId, recordId);
        if (!hit) notFound();
        const { o, status, listId } = hit;
        if (!o.statusFieldId) {
            throw new BadRequestException({ code: 'shop_order_no_status', message: 'La lista de pedidos no tiene la columna «Estado del pedido».', data: { status: 400 } });
        }
        if (status === input.status) {
            // Corregir la guía o repetir el aviso también es cambiar el pedido.
            await this.recordsSvc.checkUpdate(tenantId, actor, String(listId), recordId, {});
        } else {
            this.moving.add(recordId);
            try {
                await this.recordsSvc.update(tenantId, actor, String(listId), recordId, { data: { [jsonbKeyForField(o.statusFieldId)]: input.status } });
            } finally {
                this.moving.delete(recordId);
            }
        }
        if (input.status === 'enviado') {
            const prev = readShopShipment(o.shipment);
            const s = input.shipment;
            const next = {
                carrier: s?.carrier ?? prev?.carrier ?? '',
                tracking: s?.tracking ?? prev?.tracking ?? '',
                url: s ? s.url || shopTrackingUrl(s.carrier, s.tracking) || '' : (prev?.url ?? ''),
                shipped_at: prev?.shipped_at ?? new Date().toISOString(),
            };
            await this.tenantDb.withTenant(tenantId, (tx) =>
                tx.update(shopOrders).set({ shipment: next, updatedAt: new Date() }).where(and(eq(shopOrders.tenantId, tenantId), eq(shopOrders.id, o.id))),
            );
        }
        const notified = input.notify ? await this.notifyBuyer(tenantId, recordId, input.status, input.message) : false;
        return { order: (await this.one(tenantId, recordId))!, notified };
    }

    /** Varios a la vez: uno que falla no detiene a los demás, y se dice cuál. */
    async bulk(tenantId: number, shopId: number, actor: Actor, input: ShopOrdersBulkInput): Promise<ShopOrdersBulkResult> {
        const ids = [...new Set(input.record_ids)];
        const mine = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ recordId: shopOrders.recordId, number: shopOrders.number })
                .from(shopOrders)
                .where(and(eq(shopOrders.tenantId, tenantId), eq(shopOrders.shopId, shopId), inArray(shopOrders.recordId, ids))),
        );
        const out: ShopOrdersBulkResult = { updated: 0, notified: 0, failed: [] };
        for (const m of mine) {
            try {
                const r = await this.setStatus(tenantId, actor, m.recordId!, { status: input.status, notify: input.notify, message: '' });
                out.updated++;
                if (r.notified) out.notified++;
            } catch (err) {
                const res = (err as { getResponse?: () => unknown }).getResponse?.() as { message?: unknown } | undefined;
                if (!res) this.logger.warn(`Tienda ${shopId}: no se pudo mover el pedido ${m.number}: ${String(err)}`);
                out.failed.push({ record_id: m.recordId!, number: m.number, message: typeof res?.message === 'string' ? res.message : 'No se pudo cambiar.' });
            }
        }
        return out;
    }

    // ─────────────────────────── El aviso a quien compró ───────────────────────────

    private async onRecordChange(c: RecordChange): Promise<void> {
        if (this.moving.has(c.recordId) || c.origin === 'shop' || c.kind === 'created' || !c.list) return;
        const marker = readShopListMarker(c.list.settings);
        if (!marker || marker.role !== 'orders') return;
        const hit = await this.load(c.tenantId, c.recordId);
        if (!hit?.o.statusFieldId) return;
        const key = jsonbKeyForField(hit.o.statusFieldId);
        const now = c.after[key];
        if (c.before[key] === now || typeof now !== 'string') return;
        const ctx = await this.orders.shopCtx(c.tenantId, hit.o.shopId);
        if (!ctx?.config.checkout.notify_status) return;
        // Volver atrás y adelante no repite el aviso.
        if (hit.o.notified[now]) return;
        await this.notifyBuyer(c.tenantId, c.recordId, now as ShopOrderStatus, '').catch((err: unknown) =>
            this.logger.warn(`Tienda: no salió el aviso de ${hit.o.number}: ${String(err)}`),
        );
    }

    /** Encola el correo del estado y lo deja anotado. false = no hay a quién (sin correo, sin tienda o un estado que no se avisa). */
    private async notifyBuyer(tenantId: number, recordId: number, status: ShopOrderStatus, message: string): Promise<boolean> {
        if (!this.mail || !NOTICE_STATUSES.includes(status)) return false;
        const hit = await this.load(tenantId, recordId);
        const ctx = hit ? await this.orders.shopCtx(tenantId, hit.o.shopId) : null;
        const customer = (hit?.o.customer ?? {}) as Record<string, string>;
        if (!hit || !ctx || !customer.email) return false;
        const { o } = hit;
        const brand = await this.orders.emailBrand(ctx);
        const seller = ctx.config.seller;
        const format = this.orders.numberFormatOf(ctx);
        const s = readShopShipment(o.shipment);
        const page = await this.orders.shopPageUrl(tenantId, ctx.shop, ctx.token);
        const m = shopOrderStatusEmail({
            brand,
            shopName: ctx.config.texts.title || ctx.shop.name,
            number: o.number,
            customerName: customer.name || customer.email,
            status: status as 'en_preparacion' | 'enviado' | 'entregado' | 'cancelado',
            pickup: isPickup(o),
            delivery: (o.delivery as { name?: string }).name ?? '',
            shipment: s,
            message,
            lines: (o.lines as ShopOrderLineSnapshot[]).map((l) => shopLineText(l, format)),
            orderUrl: `${page}?pedido=${o.token}`,
            sellerLine: [seller.legal_name, seller.document ? `NIT/C.C. ${seller.document}` : '', seller.email, seller.phone].filter(Boolean).join(' · '),
        });
        await this.mail.enqueue({
            tenantId,
            to: customer.email,
            subject: m.subject,
            html: m.html,
            text: m.text,
            fromName: senderName(brand.name),
            fromNameSoft: true,
            ...(seller.email ? { replyTo: seller.email } : {}),
        });
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(shopOrders)
                .set({ notified: sql`${shopOrders.notified} || ${JSON.stringify({ [status]: new Date().toISOString() })}::jsonb` })
                .where(and(eq(shopOrders.tenantId, tenantId), eq(shopOrders.id, o.id))),
        );
        return true;
    }

    // ─────────────────────────── Lectura ───────────────────────────

    private async load(tenantId: number, recordId: number): Promise<{ o: ShopOrderRow; status: string; listId: number } | null> {
        const [hit] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ o: shopOrders, status: statusSql, listId: records.listId })
                .from(shopOrders)
                .innerJoin(records, and(eq(records.id, shopOrders.recordId), eq(records.tenantId, shopOrders.tenantId)))
                .where(and(eq(shopOrders.tenantId, tenantId), eq(shopOrders.recordId, recordId), isNull(records.deletedAt)))
                .limit(1),
        );
        return hit ?? null;
    }

    private toDto(o: ShopOrderRow, rawStatus: string, listId: number, format: TenantFormat['number_format'], autoNotify: boolean): ShopOrderRowDto {
        const status: ShopOrderStatus = (SHOP_ORDER_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as ShopOrderStatus) : 'nuevo';
        const c = o.customer as Record<string, unknown>;
        const text = (k: string): string => (typeof c[k] === 'string' ? (c[k] as string) : '');
        const d = o.delivery as { name?: string; digital?: unknown };
        return {
            record_id: o.recordId!,
            list_id: listId,
            number: o.number,
            created_at: o.createdAt.toISOString(),
            status,
            status_label: SHOP_ORDER_STATUS_LABELS[status],
            payment_status: o.paymentStatus,
            payment_status_label: SHOP_PAYMENT_STATUS_LABELS[o.paymentStatus as ShopPaymentStatus] ?? o.paymentStatus,
            payment_method: o.paymentMethod,
            payment_label: SHOP_PAYMENT_METHOD_LABELS[o.paymentMethod as ShopPaymentMethod] ?? o.paymentMethod,
            total: o.total,
            currency: o.currency,
            customer: { name: text('name'), email: text('email'), phone: text('phone'), address: text('address'), city: text('city'), notes: text('notes') },
            delivery: d.name ?? '',
            pickup: isPickup(o),
            digital_only: d.digital === true,
            lines: (o.lines as ShopOrderLineSnapshot[]).map((l) => ({ text: shopLineText(l, format), sku: l.sku ?? '' })),
            shipment: readShopShipment(o.shipment),
            notified: o.notified as ShopOrderRowDto['notified'],
            auto_notify: autoNotify,
        };
    }
}

/** Una entrega que no pide dirección se recoge (lo digital no se recoge ni se envía). */
function isPickup(o: Pick<ShopOrderRow, 'delivery'>): boolean {
    const d = o.delivery as { needs_address?: unknown; digital?: unknown; subscription?: unknown };
    return d.needs_address === false && d.digital !== true && d.subscription !== true;
}
