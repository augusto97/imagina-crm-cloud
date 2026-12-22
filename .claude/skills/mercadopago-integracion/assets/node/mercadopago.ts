/**
 * mercadopago.ts — Cliente y reglas puras de Mercado Pago, SIN dependencias.
 *
 * Copiar a la app (junto con `suscripciones.ts` si hay cobro recurrente) y
 * adaptar sólo lo que la app necesite. Corre en Node ≥ 18, Bun, Deno y Workers.
 *
 * Reglas que este archivo hace cumplir:
 *  - Todo pedido tiene tope de tiempo y un error que se entiende.
 *  - De un aviso sólo se toma QUÉ mirar (tema + id); el estado se relee siempre.
 *  - Lo que Mercado Pago rechazaría (nombre largo, fechas fuera de rango,
 *    referencia con datos personales) falla ANTES de llamar, con el motivo.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const MP_API = 'https://api.mercadopago.com';
const DAY = 86_400_000;

// ── Formas que usa la app (no las crudas de Mercado Pago) ─────────────────

export type PaymentState = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded';

export interface Payment {
    id: string;
    state: PaymentState;
    rawStatus: string;
    detail: string | null;
    /** Motivo legible del rechazo (null si no aplica). */
    reason: string | null;
    amount: number;
    /** Lo devuelto hasta ahora: un reembolso PARCIAL sigue «approved». */
    refundedAmount: number;
    /** El dinero volvió por un contracargo (no por un reembolso tuyo). */
    chargeback: boolean;
    currency: string;
    reference: string | null;
    /** Si el pago es la cuota de una suscripción, de cuál. */
    subscriptionId: string | null;
    method: string | null;
    payerEmail: string | null;
    paidAt: Date | null;
    updatedAt: Date | null;
    live: boolean;
}

export type SubscriptionProviderStatus = 'pending' | 'authorized' | 'paused' | 'cancelled';
export type FrequencyType = 'months' | 'days';

export interface Subscription {
    id: string;
    status: SubscriptionProviderStatus;
    /** Adónde mandar al cliente a poner la tarjeta (sólo sirve si está pendiente). */
    initPoint: string | null;
    reference: string | null;
    title: string | null;
    planId: string | null;
    payerId: string | null;
    payerEmail: string | null;
    payerName: string | null;
    amount: number;
    currency: string;
    frequency: number;
    frequencyType: FrequencyType;
    startAt: Date | null;
    endAt: Date | null;
    nextPaymentAt: Date | null;
    createdAt: Date | null;
    updatedAt: Date | null;
    /** El resumen que lleva Mercado Pago: respaldo si no entrega las cuotas. */
    summary: { quotas: number | null; charged: number; lastAt: Date | null; lastAmount: number | null; semaphore: string | null };
}

export interface Invoice {
    id: string;
    subscriptionId: string | null;
    /** scheduled = programada · recycling = reintentando · processed = terminó (¡pagada O fallida!) · cancelled. */
    status: 'scheduled' | 'recycling' | 'processed' | 'cancelled';
    amount: number;
    currency: string;
    debitAt: Date | null;
    attempt: number | null;
    paymentId: string | null;
    paymentState: PaymentState | null;
    paymentReason: string | null;
    updatedAt: Date | null;
}

export class MercadoPagoError extends Error {
    readonly status: number;
    /** Vale la pena reintentar: red, tiempo agotado, 429 o 5xx. */
    readonly retryable: boolean;
    /** El Access Token no sirve: hay que avisarle a una persona. */
    readonly credentials: boolean;
    readonly body: unknown;

    constructor(message: string, status: number, body: unknown = null) {
        super(message);
        this.name = 'MercadoPagoError';
        this.status = status;
        this.retryable = status === 0 || status === 429 || status >= 500;
        this.credentials = status === 401 || status === 403;
        this.body = body;
    }
}

// ── Cliente ───────────────────────────────────────────────────────────────

export interface MercadoPagoOptions {
    accessToken: string;
    /** Sólo para apuntar al simulador en desarrollo. Nunca configurable en producción. */
    baseUrl?: string;
    timeoutMs?: number;
    fetch?: typeof fetch;
}

export interface CheckoutInput {
    /** Tu referencia: única, sin espacios. A-Z a-z 0-9 _ - y hasta 64. */
    reference: string;
    title: string;
    amount: number;
    currency: string;
    quantity?: number;
    itemId?: string;
    payerEmail?: string | null;
    /** Adónde vuelve la persona. Sólo https; en http Mercado Pago la descarta. */
    returnUrl?: string | null;
    notificationUrl?: string | null;
    expiresAt?: Date | null;
    /** Comisión de tu plataforma (sólo con el token OAuth de un vendedor). */
    marketplaceFee?: number;
    metadata?: Record<string, string | number>;
}

export interface SubscriptionInput {
    reference: string;
    /** Lo que ve el cliente en el checkout y en su correo. Máximo 60 caracteres. */
    title: string;
    amount: number;
    currency: string;
    frequency: number;
    frequencyType: FrequencyType;
    /** El correo de la cuenta de Mercado Pago con la que va a autorizar. */
    payerEmail: string;
    backUrl: string;
    /** Primer cobro a futuro (prueba gratis, «desde el día 1»…). En pasado se ignora: cobra al autorizar. */
    startAt?: Date | null;
    /** Cantidad de cobros, 1–99. Sin esto cobra hasta que se cancele. */
    cycles?: number | null;
    /** Día fijo del mes (1–28); sólo mensual de a 1. */
    billingDay?: number | null;
}

type Json = Record<string, unknown>;

export class MercadoPago {
    private readonly token: string;
    private readonly base: string;
    private readonly timeoutMs: number;
    private readonly fetcher: typeof fetch;

    constructor(opts: MercadoPagoOptions) {
        if (!opts.accessToken?.trim()) throw new MercadoPagoError('Falta el Access Token de Mercado Pago.', 401);
        this.token = opts.accessToken.trim();
        this.base = (opts.baseUrl ?? MP_API).replace(/\/+$/, '');
        this.timeoutMs = opts.timeoutMs ?? 20_000;
        this.fetcher = opts.fetch ?? fetch;
    }

    /** Un pedido a la API. Lanza `MercadoPagoError` ante cualquier cosa que no sea 2xx. */
    async request<T = Json>(method: string, path: string, opts: { body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
        const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${this.token}` };
        if (opts.body !== undefined) headers['content-type'] = 'application/json';
        if (opts.idempotencyKey) headers['x-idempotency-key'] = opts.idempotencyKey;
        let res: Response;
        let text: string;
        try {
            res = await this.fetcher(`${this.base}${path}`, {
                method,
                headers,
                body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
                signal: AbortSignal.timeout(this.timeoutMs),
            });
            text = await res.text();
        } catch (err) {
            const slow = err instanceof Error && err.name === 'TimeoutError';
            // Nunca incluir el error crudo: puede arrastrar la cabecera con el token.
            throw new MercadoPagoError(slow ? 'Mercado Pago tardó demasiado en responder.' : 'No pudimos comunicarnos con Mercado Pago.', 0);
        }
        const json = parseJson(text);
        if (!res.ok) throw new MercadoPagoError(errorText(res.status, json), res.status, json);
        return json as T;
    }

    // ── La cuenta ─────────────────────────────────────────────────────────

    /** Comprueba el token y dice de quién es. Llamarlo ANTES de guardar la credencial. */
    async account(): Promise<{ id: string; name: string; email: string | null; country: string | null; testUser: boolean }> {
        const j = await this.request('GET', '/users/me');
        const tags = Array.isArray(j.tags) ? j.tags : [];
        return {
            id: String(j.id ?? ''),
            name: str(j.nickname) ?? str(j.email) ?? 'Cuenta de Mercado Pago',
            email: str(j.email),
            country: str(j.site_id),
            testUser: tags.includes('test_user'),
        };
    }

    // ── Pagos de una vez (Checkout Pro, preferencias) ─────────────────────

    async createCheckout(input: CheckoutInput): Promise<{ id: string; url: string }> {
        const body = checkoutBody(input);
        const j = await this.request('POST', '/checkout/preferences', { body, idempotencyKey: input.reference });
        const test = this.token.startsWith('TEST-');
        const url = str(test ? (j.sandbox_init_point ?? j.init_point) : (j.init_point ?? j.sandbox_init_point));
        if (!url) throw new MercadoPagoError('Mercado Pago no devolvió el link de pago.', 502, j);
        return { id: String(j.id ?? ''), url };
    }

    /** Apaga un link: vence ya. (No hay endpoint para borrar una preferencia.) */
    async expireCheckout(preferenceId: string, now = new Date()): Promise<void> {
        await this.request('PUT', `/checkout/preferences/${encodeURIComponent(preferenceId)}`, {
            body: { expires: true, expiration_date_to: now.toISOString() },
        });
    }

    async getPayment(id: string): Promise<Payment> {
        return parsePayment(await this.request('GET', `/v1/payments/${encodeURIComponent(id)}`));
    }

    /** Todos los intentos de pago de una referencia tuya, el más nuevo primero. */
    async paymentsByReference(reference: string): Promise<Payment[]> {
        const q = new URLSearchParams({ external_reference: reference, sort: 'date_created', criteria: 'desc', limit: '30' });
        const j = await this.request('GET', `/v1/payments/search?${q}`);
        return list(j.results).map(parsePayment);
    }

    /**
     * Lo que cambió en la cuenta en los últimos N días (para la revisión de
     * respaldo). El avance se hace con lo que LLEGÓ, no con lo que se pidió:
     * Mercado Pago puede recortar el tamaño de la página (documenta 50).
     */
    async paymentsUpdated(days: number, maxPages = 10): Promise<Payment[]> {
        const out: Payment[] = [];
        let offset = 0;
        for (let page = 0; page < maxPages; page++) {
            const q = new URLSearchParams({
                range: 'date_last_updated',
                begin_date: `NOW-${Math.min(365, Math.max(1, Math.ceil(days)))}DAYS`,
                end_date: 'NOW',
                sort: 'date_last_updated',
                criteria: 'desc',
                limit: '50',
                offset: String(offset),
            });
            const j = await this.request('GET', `/v1/payments/search?${q}`);
            const rows = list(j.results);
            out.push(...rows.map(parsePayment));
            offset += rows.length;
            const total = num((j.paging as Json | undefined)?.total);
            if (rows.length === 0 || (total !== null && offset >= total)) break;
        }
        return out;
    }

    /** Reembolso total (sin `amount`) o parcial. La clave tiene que ser la MISMA si se reintenta. */
    async refund(paymentId: string, opts: { idempotencyKey: string; amount?: number }): Promise<{ id: string; amount: number }> {
        const body = opts.amount === undefined ? {} : { amount: money(opts.amount) };
        const j = await this.request('POST', `/v1/payments/${encodeURIComponent(paymentId)}/refunds`, { body, idempotencyKey: opts.idempotencyKey });
        return { id: String(j.id ?? ''), amount: num(j.amount) ?? 0 };
    }

    /** Sólo para pagos pendientes o en proceso (un aprobado se reembolsa). */
    async cancelPayment(paymentId: string): Promise<Payment> {
        return parsePayment(await this.request('PUT', `/v1/payments/${encodeURIComponent(paymentId)}`, { body: { status: 'cancelled' } }));
    }

    // ── Suscripciones ─────────────────────────────────────────────────────

    /**
     * Crea la suscripción POR AUTORIZAR, sin plan de Mercado Pago. Mandar al
     * cliente a `initPoint`: ahí pone la tarjeta (nunca pasa por tu servidor).
     */
    async createSubscription(input: SubscriptionInput, now = new Date()): Promise<Subscription> {
        const j = await this.request('POST', '/preapproval', { body: subscriptionBody(input, now), idempotencyKey: input.reference });
        const sub = parseSubscription(j);
        if (!sub.id || !sub.initPoint) throw new MercadoPagoError('Mercado Pago no devolvió el link de la suscripción.', 502, j);
        return sub;
    }

    async getSubscription(id: string): Promise<Subscription> {
        return parseSubscription(await this.request('GET', `/preapproval/${encodeURIComponent(id)}`));
    }

    /**
     * Después de un tiempo agotado al crear: ¿se creó o no? Mercado Pago no
     * filtra por referencia, así que se busca por correo y se compara aquí.
     */
    async findSubscription(reference: string, payerEmail: string): Promise<Subscription | null> {
        const q = new URLSearchParams({ payer_email: payerEmail, sort: 'date_created:desc' });
        const j = await this.request('GET', `/preapproval/search?${q}`);
        return list(j.results).map(parseSubscription).find((s) => s.reference === reference) ?? null;
    }

    async pauseSubscription(id: string): Promise<Subscription> {
        return this.updateSubscription(id, { status: 'paused' });
    }

    /** Reanuda una PAUSADA. Una por autorizar sólo la autoriza el cliente; una cancelada no revive. */
    async resumeSubscription(id: string): Promise<Subscription> {
        return this.updateSubscription(id, { status: 'authorized' });
    }

    async cancelSubscription(id: string): Promise<Subscription> {
        return this.updateSubscription(id, { status: 'cancelled' });
    }

    /** Cambia lo que se cobra DESDE el próximo cobro. Pausada responde 400: reanudar primero. */
    async changeSubscriptionAmount(id: string, amount: number, currency: string): Promise<Subscription> {
        return this.updateSubscription(id, { auto_recurring: { transaction_amount: money(amount), currency_id: currency.toUpperCase() } });
    }

    private async updateSubscription(id: string, body: Json): Promise<Subscription> {
        return parseSubscription(await this.request('PUT', `/preapproval/${encodeURIComponent(id)}`, { body }));
    }

    /**
     * Las cuotas de una suscripción. Hay cuentas reales que responden 400 a la
     * búsqueda paginada: se repite sólo con el id de la suscripción.
     */
    async invoices(subscriptionId: string): Promise<Invoice[]> {
        const paged = new URLSearchParams({ preapproval_id: subscriptionId, limit: '50', offset: '0' });
        let j: Json;
        try {
            j = await this.request('GET', `/authorized_payments/search?${paged}`);
        } catch (err) {
            if (!(err instanceof MercadoPagoError) || err.status !== 400) throw err;
            j = await this.request('GET', `/authorized_payments/search?${new URLSearchParams({ preapproval_id: subscriptionId })}`);
        }
        return list(j.results).map(parseInvoice);
    }

    async getInvoice(id: string): Promise<Invoice> {
        return parseInvoice(await this.request('GET', `/authorized_payments/${encodeURIComponent(id)}`));
    }

    /** Todas las suscripciones de la cuenta (para importar las que ya existían). */
    async allSubscriptions(max = 5000): Promise<Subscription[]> {
        const out = new Map<string, Subscription>();
        let offset = 0;
        while (out.size < max) {
            const q = new URLSearchParams({ limit: '50', offset: String(offset), sort: 'date_created:desc' });
            const j = await this.request('GET', `/preapproval/search?${q}`);
            const rows = list(j.results);
            for (const r of rows.map(parseSubscription)) if (r.id) out.set(r.id, r);
            offset += rows.length;
            const total = num((j.paging as Json | undefined)?.total);
            if (rows.length === 0 || (total !== null && offset >= total)) break;
        }
        return [...out.values()];
    }
}

// ── Lo que se manda (puro: se prueba sin red) ─────────────────────────────

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkoutBody(i: CheckoutInput): Json {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(i.reference)) invalid('La referencia sólo puede llevar letras, números, guiones y guiones bajos (máximo 64).');
    if (!(i.amount > 0)) invalid('El monto tiene que ser mayor que cero.');
    const secure = (u: string | null | undefined): string | null => (u && u.startsWith('https://') ? u : null);
    const back = secure(i.returnUrl);
    const hook = secure(i.notificationUrl);
    if (hook && hook.length > 248) invalid('La URL de avisos no puede pasar de 248 caracteres.');
    return {
        items: [
            {
                id: i.itemId ?? i.reference,
                title: i.title.trim().slice(0, 250) || 'Pago',
                quantity: i.quantity ?? 1,
                unit_price: money(i.amount),
                currency_id: i.currency.toUpperCase(),
            },
        ],
        external_reference: i.reference,
        metadata: { ...i.metadata, reference: i.reference },
        ...(i.payerEmail && EMAIL.test(i.payerEmail) ? { payer: { email: i.payerEmail } } : {}),
        ...(back ? { back_urls: { success: back, pending: back, failure: back }, auto_return: 'approved' } : {}),
        // `source_news=webhooks` pide el formato Webhook y evita el IPN duplicado.
        ...(hook ? { notification_url: `${hook}${hook.includes('?') ? '&' : '?'}source_news=webhooks` } : {}),
        ...(i.expiresAt ? { expires: true, expiration_date_to: i.expiresAt.toISOString() } : {}),
        ...(i.marketplaceFee ? { marketplace_fee: money(i.marketplaceFee) } : {}),
    };
}

export function subscriptionBody(i: SubscriptionInput, now = new Date()): Json {
    if (!i.reference || i.reference.length > 255 || EMAIL.test(i.reference)) invalid('La referencia de la suscripción no es válida: hasta 255 caracteres y sin datos personales.');
    if (!EMAIL.test(i.payerEmail)) invalid('Hace falta un correo válido de quien va a pagar.');
    if (!(i.amount > 0)) invalid('El monto tiene que ser mayor que cero.');
    if (!Number.isInteger(i.frequency) || i.frequency < 1) invalid('La frecuencia tiene que ser un número entero.');
    if (!i.backUrl.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(i.backUrl)) invalid('La página de vuelta tiene que ser https.');
    const auto: Json = {
        frequency: i.frequency,
        frequency_type: i.frequencyType,
        transaction_amount: money(i.amount),
        currency_id: i.currency.toUpperCase(),
    };
    // En pasado (o ahora) Mercado Pago la rechaza; sin fecha, cobra al autorizar.
    if (i.startAt && i.startAt.getTime() > now.getTime() + 60_000) {
        if (i.startAt.getTime() > now.getTime() + 730 * DAY) invalid('El primer cobro no puede quedar a más de 2 años.');
        auto.start_date = i.startAt.toISOString();
    }
    if (i.cycles) {
        if (!Number.isInteger(i.cycles) || i.cycles < 1 || i.cycles > 99) invalid('La cantidad de cobros va de 1 a 99.');
        auto.repetitions = i.cycles;
    }
    if (i.billingDay) {
        if (i.frequencyType !== 'months' || i.frequency !== 1) invalid('El día fijo de cobro sólo existe en suscripciones de cada mes.');
        if (i.billingDay < 1 || i.billingDay > 28) invalid('El día de cobro va del 1 al 28.');
        auto.billing_day = i.billingDay;
    }
    return {
        reason: shorten(i.title, 60),
        external_reference: i.reference,
        payer_email: i.payerEmail.trim().toLowerCase(),
        auto_recurring: auto,
        back_url: i.backUrl,
        status: 'pending',
    };
}

// ── Lo que llega (puro) ───────────────────────────────────────────────────

/**
 * El estado de un pago para la app. Lo que no es aprobado, rechazado,
 * cancelado ni devuelto TODAVÍA NO ES DINERO: queda pendiente.
 */
export function paymentState(status: string | null | undefined): PaymentState {
    switch (status) {
        case 'approved':
            return 'approved';
        case 'refunded':
        case 'charged_back':
            return 'refunded';
        case 'rejected':
            return 'rejected';
        case 'cancelled':
        case 'canceled':
            return 'cancelled';
        default:
            return 'pending'; // pending, in_process, authorized, in_mediation y lo que inventen mañana
    }
}

export function parsePayment(j: Json): Payment {
    const raw = str(j.status) ?? 'pending';
    const detail = str(j.status_detail);
    const meta = (j.metadata ?? {}) as Json;
    const poi = ((j.point_of_interaction ?? {}) as Json).transaction_data as Json | undefined;
    return {
        id: String(j.id ?? ''),
        state: paymentState(raw),
        rawStatus: raw,
        detail,
        reason: rejectionText(detail),
        amount: num(j.transaction_amount) ?? 0,
        refundedAmount: num(j.transaction_amount_refunded) ?? 0,
        chargeback: raw === 'charged_back',
        currency: (str(j.currency_id) ?? '').toUpperCase(),
        reference: str(j.external_reference),
        subscriptionId: str(meta.preapproval_id) ?? str(poi?.subscription_id),
        method: methodText(str(j.payment_type_id), str(j.payment_method_id)),
        payerEmail: str((j.payer as Json | undefined)?.email),
        paidAt: date(j.date_approved),
        updatedAt: date(j.date_last_updated),
        live: j.live_mode !== false,
    };
}

export function parseSubscription(j: Json): Subscription {
    const auto = (j.auto_recurring ?? {}) as Json;
    const sum = (j.summarized ?? {}) as Json;
    const status = str(j.status);
    const name = [str(j.payer_first_name), str(j.payer_last_name)].filter(Boolean).join(' ').trim();
    const email = str(j.payer_email);
    return {
        id: String(j.id ?? ''),
        status: status === 'authorized' || status === 'paused' || status === 'cancelled' ? status : 'pending',
        initPoint: str(j.init_point),
        reference: j.external_reference === undefined || j.external_reference === null ? null : String(j.external_reference),
        title: str(j.reason),
        planId: str(j.preapproval_plan_id),
        payerId: j.payer_id === undefined || j.payer_id === null ? null : String(j.payer_id),
        payerEmail: email && EMAIL.test(email) ? email.toLowerCase() : null,
        payerName: name || null,
        amount: num(auto.transaction_amount) ?? 0,
        currency: (str(auto.currency_id) ?? '').toUpperCase(),
        frequency: Math.max(1, Math.round(num(auto.frequency) ?? 1)),
        frequencyType: str(auto.frequency_type) === 'days' ? 'days' : 'months',
        startAt: date(auto.start_date),
        endAt: date(auto.end_date),
        nextPaymentAt: date(j.next_payment_date),
        createdAt: date(j.date_created),
        updatedAt: date(j.last_modified),
        summary: {
            quotas: num(sum.quotas),
            charged: num(sum.charged_quantity) ?? 0,
            lastAt: date(sum.last_charged_date),
            lastAmount: num(sum.last_charged_amount),
            semaphore: str(sum.semaphore),
        },
    };
}

export function parseInvoice(j: Json): Invoice {
    const p = (j.payment ?? null) as Json | null;
    const status = str(j.status);
    return {
        id: String(j.id ?? ''),
        subscriptionId: str(j.preapproval_id),
        status: status === 'recycling' || status === 'processed' || status === 'cancelled' ? status : 'scheduled',
        amount: num(j.transaction_amount) ?? 0,
        currency: (str(j.currency_id) ?? '').toUpperCase(),
        debitAt: date(j.debit_date),
        attempt: num(j.retry_attempt),
        paymentId: p?.id === undefined || p?.id === null ? null : String(p.id),
        paymentState: p?.status ? paymentState(str(p.status)) : null,
        paymentReason: rejectionText(str(p?.status_detail)),
        updatedAt: date(j.last_modified),
    };
}

// ── Avisos (webhooks) ─────────────────────────────────────────────────────

export type NoticeTopic = 'payment' | 'subscription' | 'invoice' | 'order' | 'chargeback' | 'other';
export interface Notice {
    topic: NoticeTopic;
    rawTopic: string;
    id: string;
}

const TOPICS: Record<string, NoticeTopic> = {
    payment: 'payment',
    subscription_preapproval: 'subscription',
    preapproval: 'subscription',
    subscription_authorized_payment: 'invoice',
    authorized_payment: 'invoice',
    order: 'order',
    orders: 'order',
    topic_chargebacks_wh: 'chargeback',
    chargebacks: 'chargeback',
};

/**
 * De un aviso sólo se saca QUÉ mirar. Acepta Webhook (`type` + `data.id`) e
 * IPN (`topic` + `id` o `resource`). El resto del cuerpo no se usa: no viene
 * firmado y cualquiera puede escribirlo.
 */
export function parseNotice(query: Record<string, unknown>, body: unknown): Notice | null {
    const b = (body && typeof body === 'object' ? body : {}) as Json;
    const data = (b.data && typeof b.data === 'object' ? b.data : {}) as Json;
    const rawTopic = text(query.type) ?? text(query.topic) ?? text(b.type) ?? text(b.topic) ?? '';
    // PHP convierte `data.id` en `data_id`: se aceptan los dos.
    const resource = text(b.resource)?.split(/[/?]/).filter(Boolean).pop() ?? null;
    const id = text(query['data.id']) ?? text(query.data_id) ?? text(query.id) ?? text(data.id) ?? resource;
    if (!rawTopic || !id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
    return { topic: TOPICS[rawTopic] ?? 'other', rawTopic, id };
}

export type SignatureResult = 'ok' | 'bad' | 'missing' | 'no_secret';

/**
 * La firma cubre el id, el `x-request-id` y la hora — NO el cuerpo. Por eso
 * una firma buena no autoriza a creerle al cuerpo: igual se relee.
 * `dataId` es el `data.id` de la URL del aviso (en minúsculas para firmar).
 */
export function verifySignature(p: { signature: unknown; requestId?: unknown; dataId: string | null; secret: string | null | undefined }): SignatureResult {
    if (!p.secret) return 'no_secret';
    const header = text(p.signature);
    if (!header) return 'missing';
    const parts = new Map(header.split(',').map((x) => x.split('=', 2).map((s) => s.trim()) as [string, string]));
    const ts = parts.get('ts');
    const v1 = parts.get('v1');
    if (!ts || !v1) return 'bad';
    const requestId = text(p.requestId);
    const manifest = `${p.dataId ? `id:${p.dataId.toLowerCase()};` : ''}${requestId ? `request-id:${requestId};` : ''}ts:${ts};`;
    const expected = Buffer.from(createHmac('sha256', p.secret).update(manifest).digest('hex'));
    const got = Buffer.from(v1);
    return expected.length === got.length && timingSafeEqual(expected, got) ? 'ok' : 'bad';
}

export type Resolved =
    | { kind: 'payment'; payment: Payment }
    | { kind: 'subscription'; subscription: Subscription; invoices: Invoice[] | null }
    | { kind: 'ignored'; why: 'not_found' | 'topic' };

/**
 * Relee de Mercado Pago lo que el aviso señala. Todo lo de una suscripción
 * (ella, una cuota o el pago de una cuota) termina en lo mismo: la suscripción
 * entera con sus cuotas. Un id que no existe no es un error (el panel manda un
 * 123456 de mentira al «Simular notificación»); la red o un 5xx sí: que
 * se propague, para responder 500 y que Mercado Pago lo reintente.
 */
export async function resolveNotice(mp: MercadoPago, n: Notice): Promise<Resolved> {
    try {
        if (n.topic === 'payment') {
            const payment = await mp.getPayment(n.id);
            return payment.subscriptionId ? await readSubscription(mp, payment.subscriptionId) : { kind: 'payment', payment };
        }
        if (n.topic === 'subscription') return await readSubscription(mp, n.id);
        if (n.topic === 'invoice') {
            const inv = await mp.getInvoice(n.id);
            return inv.subscriptionId ? await readSubscription(mp, inv.subscriptionId) : { kind: 'ignored', why: 'not_found' };
        }
        return { kind: 'ignored', why: 'topic' };
    } catch (err) {
        if (err instanceof MercadoPagoError && err.status === 404) return { kind: 'ignored', why: 'not_found' };
        throw err;
    }
}

/** La suscripción y sus cuotas; `invoices: null` si Mercado Pago no las entregó. */
export async function readSubscription(mp: MercadoPago, id: string): Promise<{ kind: 'subscription'; subscription: Subscription; invoices: Invoice[] | null }> {
    const subscription = await mp.getSubscription(id);
    const invoices = await mp.invoices(id).catch((err: unknown) => {
        if (err instanceof MercadoPagoError && err.status >= 400 && err.status < 500 && !err.credentials) return null;
        throw err;
    });
    return { kind: 'subscription', subscription, invoices };
}

// ── Un cobro de una vez: qué pasa cuando llega un pago (puro) ─────────────

export type ChargeStatus = 'pending' | 'paid' | 'mismatch' | 'rejected' | 'cancelled' | 'refunded';
export interface ChargeRow {
    status: ChargeStatus;
    amount: number;
    currency: string;
    paymentId: string | null;
}

/**
 * El cambio que produce un pago, o null si no cambia nada. Llamarlo con la
 * fila BLOQUEADA (`select … for update`) y guardar en la misma transacción.
 *  - Un cobro ya pagado sólo lo cambia ESE pago (un reembolso): un intento
 *    rechazado que llega tarde no lo «despaga».
 *  - Otro pago aprobado sobre uno ya pagado = el cliente pagó dos veces:
 *    no cambia el estado, pero hay que avisar (`duplicate`).
 *  - Aprobado por menos o en otra moneda → `mismatch`: lo mira una persona.
 */
export function applyPayment(row: ChargeRow, p: Payment): { status: ChargeStatus; paymentId: string; duplicate: boolean } | null {
    const settled = row.status === 'paid' || row.status === 'mismatch' || row.status === 'refunded';
    if (settled && row.paymentId && row.paymentId !== p.id) {
        return p.state === 'approved' ? { status: row.status, paymentId: row.paymentId, duplicate: true } : null;
    }
    let status: ChargeStatus = p.state === 'approved' ? 'paid' : p.state;
    if (status === 'paid') {
        const sameCurrency = p.currency === '' || p.currency === row.currency.toUpperCase();
        if (!sameCurrency || p.amount + 0.005 < row.amount) status = 'mismatch';
    }
    // Una disputa (in_mediation) o un aviso viejo no convierten lo pagado en pendiente.
    if (settled && status !== 'refunded') return null;
    if (status === row.status && row.paymentId === p.id) return null;
    return { status, paymentId: p.id, duplicate: false };
}

// ── Textos para las personas ──────────────────────────────────────────────

const REJECTED: Record<string, string> = {
    cc_rejected_insufficient_amount: 'fondos insuficientes',
    cc_rejected_bad_filled_card_number: 'número de tarjeta incorrecto',
    cc_rejected_bad_filled_security_code: 'código de seguridad incorrecto',
    cc_rejected_bad_filled_date: 'fecha de vencimiento incorrecta',
    cc_rejected_bad_filled_other: 'datos de la tarjeta incorrectos',
    cc_rejected_call_for_authorize: 'el banco pide que autorices el pago',
    cc_rejected_card_disabled: 'tarjeta deshabilitada',
    cc_rejected_duplicated_payment: 'pago duplicado',
    cc_rejected_high_risk: 'rechazado por seguridad',
    cc_rejected_blacklist: 'rechazado por seguridad',
    cc_rejected_invalid_installments: 'la tarjeta no admite esas cuotas',
    cc_rejected_max_attempts: 'demasiados intentos',
    cc_rejected_other_reason: 'el banco rechazó el pago',
};
export function rejectionText(detail: string | null | undefined): string | null {
    if (!detail) return null;
    return REJECTED[detail] ?? (detail.startsWith('cc_rejected') ? 'el banco rechazó el pago' : null);
}

const METHOD: Record<string, string> = {
    pse: 'PSE',
    efecty: 'Efecty',
    nequi: 'Nequi',
    daviplata: 'Daviplata',
    account_money: 'Dinero en Mercado Pago',
    pix: 'Pix',
    oxxo: 'OXXO',
    rapipago: 'Rapipago',
    pagofacil: 'Pago Fácil',
};
const METHOD_TYPE: Record<string, string> = {
    credit_card: 'Tarjeta de crédito',
    debit_card: 'Tarjeta débito',
    prepaid_card: 'Tarjeta prepago',
    ticket: 'Efectivo',
    atm: 'Cajero',
    bank_transfer: 'Transferencia',
    account_money: 'Dinero en Mercado Pago',
    digital_wallet: 'Billetera digital',
};
export function methodText(type: string | null | undefined, method: string | null | undefined): string | null {
    return (method && METHOD[method]) || (type && METHOD_TYPE[type]) || method || null;
}

/** El motivo que dio Mercado Pago, legible y sin datos de la petición. */
export function errorText(status: number, body: unknown): string {
    if (status === 401 || status === 403) {
        const code = str((body as Json | null)?.code) ?? str((body as Json | null)?.error);
        return code?.startsWith('rejected_by_regulations')
            ? 'Mercado Pago pide completar la verificación de datos de la cuenta que cobra.'
            : 'Mercado Pago rechazó la credencial: puede que la hayan cambiado o revocado.';
    }
    const j = (body && typeof body === 'object' ? body : {}) as Json;
    const cause = list(j.cause).map((c) => str(c.description) ?? str(c.code)).filter(Boolean).join('; ');
    const detail = cause || str(j.message) || str(j.error);
    return `Mercado Pago respondió ${status}${detail ? `: ${detail.slice(0, 300)}` : ''}.`;
}

// ── Utilidades ────────────────────────────────────────────────────────────

/** Referencia aleatoria tuya: la llave que une el cobro con el pago. */
export function newReference(prefix: string): string {
    return `${prefix}_${randomBytes(12).toString('base64url')}`;
}
export function money(n: number): number {
    return Math.round(n * 100) / 100;
}
function shorten(s: string, max: number): string {
    const t = s.trim().replace(/\s+/g, ' ');
    return t.length <= max ? t || 'Suscripción' : `${t.slice(0, max - 1).trimEnd()}…`;
}
function invalid(message: string): never {
    throw new MercadoPagoError(message, 400);
}
function parseJson(t: string): Json {
    try {
        const v: unknown = JSON.parse(t);
        return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
    } catch {
        return {};
    }
}
function list(v: unknown): Json[] {
    return Array.isArray(v) ? v.filter((x): x is Json => Boolean(x) && typeof x === 'object') : [];
}
function str(v: unknown): string | null {
    return typeof v === 'string' && v.trim() !== '' ? v : null;
}
function text(v: unknown): string | null {
    const x = Array.isArray(v) ? v[0] : v;
    return typeof x === 'number' ? String(x) : str(x);
}
function num(v: unknown): number | null {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
}
function date(v: unknown): Date | null {
    const t = typeof v === 'string' ? Date.parse(v) : NaN;
    return Number.isNaN(t) ? null : new Date(t);
}
