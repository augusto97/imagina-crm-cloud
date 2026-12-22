/**
 * servicio.ts — El cableado: aviso, vuelta del cliente y revisión de respaldo
 * terminan en el MISMO camino («releer esto de Mercado Pago y aplicarlo»).
 *
 * No sabe de tu base: recibe un `Store`. En `references/modelo-de-datos.md`
 * está el SQL de cada método para PostgreSQL y MySQL.
 */
import { type MercadoPago, type Payment, parseNotice, readSubscription, resolveNotice, type SignatureResult, verifySignature } from './mercadopago.ts';
import { type Change, type Reading, reconcile, reviewEvery, type SubscriptionState } from './suscripciones.ts';

export interface Store {
    /**
     * Bloquea el cobro por su referencia (`for update`), aplica `applyPayment` y
     * guarda en la misma transacción. Que «tener el servicio» se decida ahí.
     */
    applyPayment(payment: Payment): Promise<'aplicado' | 'sin cambios' | 'pagado dos veces' | 'desconocido'>;
    /**
     * Bloquea la suscripción (por su id de Mercado Pago o, si todavía no lo
     * tiene, por la referencia), le pasa el estado a `change` y guarda estado,
     * cobros y eventos JUNTOS. Devuelve false si no es de esta app.
     */
    updateSubscription(key: { mpId: string; reference: string | null }, change: (state: SubscriptionState) => Change): Promise<boolean>;
    /** Los pagos de esa suscripción que ya están guardados (para no volver a pedirlos). */
    knownPaymentIds(mpId: string): Promise<ReadonlySet<string>>;
    /** Las vivas, la menos revisada primero. */
    reviewCandidates(limit: number): Promise<{ mpId: string; reference: string; state: SubscriptionState; createdAt: Date; checkedAt: Date | null }[]>;
    markReviewed(mpId: string, at: Date, error: string | null): Promise<void>;
    /** El último aviso y qué pasó: sin esto, nadie se entera de que no llegan. */
    logNotice(n: { topic: string; mpId: string | null; signature: SignatureResult; result: string; at: Date }): Promise<void>;
}

export interface Deps {
    mp: MercadoPago;
    store: Store;
    webhookSecret: string | null;
    now?: () => Date;
}

/** Releer una suscripción y aplicarla. Se llama desde los tres caminos (`reading` = si ya se leyó). */
export async function syncSubscription(d: Deps, mpId: string, reading?: Reading): Promise<'aplicado' | 'desconocido'> {
    const { subscription, invoices } = reading ?? (await readSubscription(d.mp, mpId));
    // La cuota dice si se pagó; la fecha exacta y el medio están en el pago.
    const known = await d.store.knownPaymentIds(mpId);
    const fresh = (invoices ?? []).filter((i) => i.paymentId && i.paymentState === 'approved' && !known.has(i.paymentId)).slice(-10);
    const payments = new Map<string, Payment>();
    for (const i of fresh) {
        const p = await d.mp.getPayment(i.paymentId!).catch(() => null); // es un detalle: que falle no frena el cobro
        if (p) payments.set(p.id, p);
    }
    const now = d.now?.() ?? new Date();
    const found = await d.store.updateSubscription({ mpId, reference: subscription.reference }, (s) => reconcile(s, { subscription, invoices, payments }, now));
    return found ? 'aplicado' : 'desconocido';
}

/**
 * El webhook. Devuelve qué contestar. Las respuestas son a propósito:
 *  - 200 aunque la firma sea mala o el id no exista: reintentarlo no lo arregla
 *    (y a quien ataca no se le cuenta nada).
 *  - 500 si Mercado Pago no respondió o la base falló: así lo manda de nuevo.
 * Hay 22 segundos para contestar; si tu app hace mucho más, encolar el id.
 */
export async function handleWebhook(d: Deps, req: { query: Record<string, unknown>; headers: Record<string, unknown>; body: unknown }): Promise<{ status: 200 | 500; result: string }> {
    const at = d.now?.() ?? new Date();
    const n = parseNotice(req.query, req.body);
    const signature = verifySignature({
        signature: req.headers['x-signature'],
        requestId: req.headers['x-request-id'],
        dataId: n?.id ?? null,
        secret: d.webhookSecret,
    });
    const end = async (status: 200 | 500, result: string) => {
        await d.store.logNotice({ topic: n?.rawTopic ?? '', mpId: n?.id ?? null, signature, result, at }).catch(() => undefined);
        return { status, result };
    };
    if (!n) return end(200, 'no se entiende');
    if (signature === 'bad' || signature === 'missing') return end(200, 'firma no válida');
    try {
        const r = await resolveNotice(d.mp, n);
        if (r.kind === 'ignored') return await end(200, r.why === 'topic' ? 'tema que no se usa' : 'no existe');
        if (r.kind === 'subscription') return await end(200, await syncSubscription(d, r.subscription.id, r));
        return await end(200, await d.store.applyPayment(r.payment));
    } catch (err) {
        return end(500, err instanceof Error ? err.message : 'error');
    }
}

/**
 * La revisión de respaldo: cada 5 minutos, UNA instancia a la vez (candado en
 * Redis o `pg_try_advisory_lock`). Pone al día lo que los avisos no trajeron y
 * vence las gracias aunque Mercado Pago no responda.
 */
export async function reviewDue(d: Deps, opts: { limit?: number; budgetMs?: number } = {}): Promise<{ reviewed: number; failed: number }> {
    const started = Date.now();
    let reviewed = 0;
    let failed = 0;
    for (const c of await d.store.reviewCandidates(opts.limit ?? 200)) {
        if (Date.now() - started > (opts.budgetMs ?? 120_000)) break;
        const now = d.now?.() ?? new Date();
        const every = reviewEvery(c.state, c.createdAt, now);
        if (every === null || (c.checkedAt && now.getTime() - c.checkedAt.getTime() < every)) continue;
        let error: string | null = null;
        try {
            await syncSubscription(d, c.mpId);
            reviewed += 1;
        } catch (err) {
            error = err instanceof Error ? err.message : 'error';
            failed += 1;
            await d.store.updateSubscription({ mpId: c.mpId, reference: c.reference }, (s) => reconcile(s, null, now));
        }
        await d.store.markReviewed(c.mpId, now, error);
        // Token revocado: las demás van a fallar igual. Avisarle a una persona.
        if (error && failed >= 3 && reviewed === 0) break;
    }
    return { reviewed, failed };
}
