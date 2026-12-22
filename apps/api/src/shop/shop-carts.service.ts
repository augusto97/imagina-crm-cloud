import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    SHOP_CART_KEEP_DAYS,
    SHOP_CART_STATUS_LABELS,
    SHOP_RECOVER_QUIET_DAYS,
    companyCalendar,
    defaultCompanyHours,
    formatShopMoney,
    isCompanyOpen,
    nextCompanyOpening,
    shopE164Phone,
    whatsappLink,
    type CompanyCalendar,
    type PublicShopCartRestore,
    type ShopCartDto,
    type ShopCartStatus,
    type ShopCartsDto,
} from '@imagina-base/shared';
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { CompanyHoursService } from '../company-hours/company-hours.service';
import { DRIZZLE, type Db } from '../db/client';
import { shopCarts, shopOrders, type ShopCartRow } from '../db/schema';
import { FilesService } from '../files/files.service';
import { MailService } from '../mail/mail.service';
import { senderName } from '../portal/portal-email';
import { TenantDb } from '../tenancy/tenant-db.service';
import { shopCartEmail } from './shop-email';
import { ShopOrdersService } from './shop-orders.service';

type ShopCtx = NonNullable<Awaited<ReturnType<ShopOrdersService['shopCtx']>>>;

/** Cuántos carritos muestra el editor y cuántos recordatorios salen por vuelta. */
const LIST_LIMIT = 100;
const DUE_BATCH = 100;

/**
 * Cuándo se le puede escribir a alguien (Ley 2300 de 2023, Colombia: lunes a
 * viernes de 7 a. m. a 7 p. m. y sábados de 8 a. m. a 3 p. m., nunca domingos
 * ni festivos). Se usa en todas las empresas: a nadie le sirve un recordatorio
 * a las 3 de la mañana.
 */
const day = (from: number, to: number): Array<[number, number]> => [[from * 60, to * 60]];
const CONTACT_WEEK: CompanyCalendar['week'] = [[], day(8, 19), day(8, 19), day(8, 19), day(8, 19), day(8, 19), day(8, 15)];

/** El momento de escribirle: el que toca, o la próxima hora en que se puede. PURO. */
export function shopReminderAt(due: Date, cal: Pick<CompanyCalendar, 'timeZone' | 'closedDates'>): Date {
    const c: CompanyCalendar = { ...cal, week: CONTACT_WEEK };
    return isCompanyOpen(c, due) ? due : (nextCompanyOpening(c, due) ?? due);
}

/**
 * El nombre para saludar: la primera palabra y sólo si es un nombre. Quien
 * guarda un carrito escribe el correo de cualquiera: un «nombre» con un enlace
 * o un mensaje adentro saldría con la marca de la empresa.
 */
export function shopGreetingName(raw: string): string {
    const first = raw.trim().split(/\s+/)[0] ?? '';
    return /^[\p{L}][\p{L}'’-]{1,29}$/u.test(first) ? first : '';
}

export interface SaveCartInput {
    email: string;
    name: string;
    phone: string;
    lines: Array<{ product_id: number; qty: number }>;
    items: string[];
    total: number;
    currency: string;
    afterHours: number;
}

/**
 * v0.1.521 (ADR-S124) — La compra sin terminar. Sólo se guarda de quien marcó
 * la casilla; un carrito por correo y tienda. A cada persona se le escribe UNA
 * vez por carrito y nunca dos en la misma semana, en horario de contacto, y
 * nunca si ya compró, si pidió no recibirlos o si la empresa lo apagó.
 */
@Injectable()
export class ShopCartsService {
    private readonly logger = new Logger(ShopCartsService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: Db,
        private readonly tenantDb: TenantDb,
        private readonly orders: ShopOrdersService,
        private readonly files: FilesService,
        @Optional() private readonly mail?: MailService,
        @Optional() private readonly hours?: CompanyHoursService,
    ) {}

    // ─────────────────────────── La página pública ───────────────────────────

    /** Guarda (o actualiza) el carrito y devuelve con qué deshacerlo si desmarca la casilla. */
    async save(tenantId: number, shopId: number, input: SaveCartInput, now = new Date()): Promise<{ undo: string }> {
        const remindAt = shopReminderAt(new Date(now.getTime() + input.afterHours * 3_600_000), await this.calendar(tenantId));
        const quiet = new Date(now.getTime() - SHOP_RECOVER_QUIET_DAYS * 86_400_000);
        const values = {
            email: input.email.toLowerCase(),
            name: input.name.slice(0, 120),
            phone: input.phone.slice(0, 40),
            lines: input.lines,
            items: input.items.map((i) => i.slice(0, 200)),
            total: input.total,
            currency: input.currency,
            consentAt: now,
            updatedAt: now,
        };
        const recently = sql`(${shopCarts.remindedAt} IS NOT NULL AND ${shopCarts.remindedAt} > ${quiet.toISOString()}::timestamptz)`;
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .insert(shopCarts)
                .values({ tenantId, shopId, token: randomBytes(24).toString('base64url'), remindAt, createdAt: now, ...values })
                .onConflictDoUpdate({
                    target: [shopCarts.shopId, shopCarts.email],
                    set: {
                        ...values,
                        // Ya se le escribió esta semana: no se repite, y si compra sigue contando como recuperado.
                        status: sql`CASE WHEN ${shopCarts.status} = 'avisado' AND ${recently} THEN 'avisado' ELSE 'abierto' END`,
                        remindAt: sql`CASE WHEN ${recently} THEN NULL ELSE ${remindAt.toISOString()}::timestamptz END`,
                        boughtAt: null,
                        createdAt: sql`CASE WHEN ${shopCarts.status} IN ('comprado', 'recuperado', 'baja') THEN ${now.toISOString()}::timestamptz ELSE ${shopCarts.createdAt} END`,
                    },
                })
                .returning({ id: shopCarts.id }),
        );
        return { undo: `${row!.id}.${this.files.signParts('shopcart', shopId, row!.id)}` };
    }

    /** Desmarcó la casilla: el carrito guardado se borra. */
    async undo(tenantId: number, shopId: number, undo: string): Promise<boolean> {
        const [idRaw, sig] = undo.split('.');
        const id = Number(idRaw);
        if (!sig || !Number.isSafeInteger(id) || id <= 0 || !this.files.verifyParts(sig, 'shopcart', shopId, id)) return false;
        await this.remove(tenantId, shopId, id);
        return true;
    }

    /** El carrito del enlace del correo: sólo los productos, nunca los datos de contacto. */
    async restore(tenantId: number, shopId: number, token: string): Promise<Pick<PublicShopCartRestore, 'lines'> | null> {
        const row = await this.byToken(tenantId, shopId, token);
        return row ? { lines: row.lines } : null;
    }

    /** «No quiero recibir estos avisos». */
    async stop(tenantId: number, shopId: number, token: string): Promise<boolean> {
        const row = await this.byToken(tenantId, shopId, token);
        if (!row) return false;
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(shopCarts)
                .set({ status: 'baja', remindAt: null, updatedAt: new Date() })
                .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.id, row.id), inArray(shopCarts.status, ['abierto', 'avisado']))),
        );
        return true;
    }

    /** Hizo el pedido: si se le había escrito, la compra cuenta como recuperada. */
    async bought(tenantId: number, shopId: number, email: string, total: number): Promise<void> {
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(shopCarts)
                .set({
                    status: sql`CASE WHEN ${shopCarts.status} = 'avisado' THEN 'recuperado' ELSE 'comprado' END`,
                    boughtAt: new Date(),
                    remindAt: null,
                    total,
                    updatedAt: new Date(),
                })
                .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.shopId, shopId), eq(shopCarts.email, email.trim().toLowerCase()), inArray(shopCarts.status, ['abierto', 'avisado']))),
        );
    }

    // ─────────────────────────── El recordatorio ───────────────────────────

    /**
     * Los que ya toca escribirles. `canSend` dice si la tienda sigue vendiendo
     * (publicada, sin suspender, con el plan al día). Cada uno se RECLAMA
     * vaciando `remind_at`: aunque dos procesos corran a la vez, sale una vez.
     */
    async sendDue(canSend: (token: string) => Promise<boolean>, now = new Date()): Promise<number> {
        if (!this.mail) return 0;
        const due = await this.db
            .select({ id: shopCarts.id, tenantId: shopCarts.tenantId, shopId: shopCarts.shopId })
            .from(shopCarts)
            .where(and(isNotNull(shopCarts.remindAt), lte(shopCarts.remindAt, now)))
            .orderBy(asc(shopCarts.remindAt))
            .limit(DUE_BATCH);
        let sent = 0;
        for (const d of due) {
            try {
                if (await this.sendOne(d.tenantId, d.shopId, d.id, canSend, now)) sent++;
            } catch (err) {
                this.logger.warn(`Tienda ${d.shopId}: no salió el recordatorio del carrito ${d.id}: ${String(err)}`);
            }
        }
        return sent;
    }

    private async sendOne(tenantId: number, shopId: number, id: number, canSend: (token: string) => Promise<boolean>, now: Date): Promise<boolean> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(shopCarts)
                .set({ remindAt: null })
                .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.id, id), eq(shopCarts.status, 'abierto'), lte(shopCarts.remindAt, now)))
                .returning(),
        );
        if (!row) return false;
        const ctx = await this.orders.shopCtx(tenantId, shopId);
        if (!ctx || !ctx.config.recover.enabled || !(await canSend(ctx.token))) return false;
        // Compró sin que nos enteráramos por el carrito (otro navegador, un pedido hecho a mano por la tienda).
        const [order] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: shopOrders.id })
                .from(shopOrders)
                .where(
                    and(
                        eq(shopOrders.tenantId, tenantId),
                        eq(shopOrders.shopId, shopId),
                        sql`lower(${shopOrders.customer}->>'email') = ${row.email}`,
                        sql`${shopOrders.createdAt} >= ${row.createdAt.toISOString()}::timestamptz`,
                    ),
                )
                .limit(1),
        );
        if (order) {
            await this.bought(tenantId, shopId, row.email, row.total);
            return false;
        }
        const { page, sellerLine, shopName } = await this.shopText(ctx);
        const url = `${page}?carrito=${row.token}`;
        const r = ctx.config.recover;
        const m = shopCartEmail({
            brand: await this.orders.emailBrand(ctx),
            shopName,
            greeting: shopGreetingName(row.name),
            subject: r.subject,
            message: r.message,
            items: row.items,
            total: formatShopMoney(row.total, row.currency || ctx.config.currency, this.orders.numberFormatOf(ctx)),
            coupon: r.coupon,
            url,
            stopUrl: `${url}&avisos=no`,
            sellerLine,
        });
        const seller = ctx.config.seller;
        const brandName = ctx.company;
        await this.mail!.enqueue({
            tenantId,
            to: row.email,
            subject: m.subject,
            html: m.html,
            text: m.text,
            fromName: senderName(brandName),
            fromNameSoft: true,
            ...(seller.email ? { replyTo: seller.email } : {}),
        });
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(shopCarts)
                .set({ status: 'avisado', remindedAt: now })
                .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.id, row.id), eq(shopCarts.status, 'abierto'))),
        );
        return true;
    }

    // ─────────────────────────── El editor ───────────────────────────

    async list(tenantId: number, shopId: number): Promise<ShopCartsDto> {
        const ctx = await this.orders.shopCtx(tenantId, shopId);
        const since = sql`now() - make_interval(days => ${SHOP_CART_KEEP_DAYS})`;
        const [rows, sums] = await Promise.all([
            this.tenantDb.withTenant(tenantId, (tx) =>
                tx
                    .select()
                    .from(shopCarts)
                    .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.shopId, shopId)))
                    // Primero los que todavía se pueden recuperar.
                    .orderBy(sql`(${shopCarts.status} IN ('abierto', 'avisado')) DESC`, desc(shopCarts.updatedAt))
                    .limit(LIST_LIMIT),
            ),
            this.tenantDb.withTenant(tenantId, (tx) =>
                tx
                    .select({
                        open: sql<number>`count(*) FILTER (WHERE ${shopCarts.status} IN ('abierto', 'avisado'))::int`,
                        reminded: sql<number>`count(*) FILTER (WHERE ${shopCarts.remindedAt} IS NOT NULL)::int`,
                        recovered: sql<number>`count(*) FILTER (WHERE ${shopCarts.status} = 'recuperado')::int`,
                        total: sql<string>`coalesce(sum(${shopCarts.total}) FILTER (WHERE ${shopCarts.status} = 'recuperado'), 0)`,
                    })
                    .from(shopCarts)
                    .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.shopId, shopId), sql`${shopCarts.updatedAt} > ${since}`)),
            ),
        ]);
        const text = ctx ? await this.shopText(ctx) : null;
        const s = sums[0];
        return {
            carts: rows.map((r) => this.toDto(r, text)),
            counts: { open: s?.open ?? 0, reminded: s?.reminded ?? 0, recovered: s?.recovered ?? 0 },
            recovered_total: Number(s?.total ?? 0),
            currency: ctx?.config.currency ?? 'COP',
        };
    }

    async remove(tenantId: number, shopId: number, id: number): Promise<void> {
        await this.tenantDb.withTenant(tenantId, (tx) => tx.delete(shopCarts).where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.shopId, shopId), eq(shopCarts.id, id))));
    }

    private toDto(r: ShopCartRow, shop: { page: string; shopName: string } | null): ShopCartDto {
        const status = (r.status in SHOP_CART_STATUS_LABELS ? r.status : 'abierto') as ShopCartStatus;
        const waiting = status === 'abierto' || status === 'avisado';
        const phone = waiting ? shopE164Phone(r.phone, r.currency) : '';
        const name = shopGreetingName(r.name);
        const msg = shop
            ? `Hola${name ? `, ${name}` : ''}. Te escribo de ${shop.shopName}: vimos que tu compra quedó sin terminar. ¿Te ayudo con algo? Tu carrito está guardado aquí: ${shop.page}?carrito=${r.token}`
            : '';
        return {
            id: r.id,
            status,
            status_label: SHOP_CART_STATUS_LABELS[status],
            name: r.name,
            email: r.email,
            phone: r.phone,
            items: r.items,
            total: r.total,
            currency: r.currency,
            created_at: r.createdAt.toISOString(),
            updated_at: r.updatedAt.toISOString(),
            remind_at: r.remindAt?.toISOString() ?? null,
            reminded_at: r.remindedAt?.toISOString() ?? null,
            whatsapp_url: phone && msg ? whatsappLink(phone, msg) : null,
        };
    }

    // ─────────────────────────── Lectura ───────────────────────────

    private async byToken(tenantId: number, shopId: number, token: string): Promise<ShopCartRow | null> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select()
                .from(shopCarts)
                .where(and(eq(shopCarts.tenantId, tenantId), eq(shopCarts.shopId, shopId), eq(shopCarts.token, token)))
                .limit(1),
        );
        return row ?? null;
    }

    private async shopText(ctx: ShopCtx): Promise<{ page: string; shopName: string; sellerLine: string }> {
        const seller = ctx.config.seller;
        return {
            page: await this.orders.shopPageUrl(ctx.tenantId, ctx.shop, ctx.token),
            shopName: ctx.config.texts.title || ctx.shop.name,
            sellerLine: [seller.legal_name, seller.document ? `NIT/C.C. ${seller.document}` : '', seller.email, seller.phone].filter(Boolean).join(' · '),
        };
    }

    /** La zona de la empresa y los festivos que no trabaja. */
    private async calendar(tenantId: number): Promise<CompanyCalendar> {
        const info = this.hours ? await this.hours.calendar(tenantId).catch(() => null) : null;
        return info?.calendar ?? companyCalendar(defaultCompanyHours(null), null);
    }
}
