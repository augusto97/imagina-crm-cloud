/**
 * suscripciones.ts — El motor del cobro recurrente, PURO (sin base ni red).
 *
 * Mercado Pago dice `authorized` y eso NO significa «al día»: una suscripción
 * con la tarjeta vencida, terminada o sin pagar puede seguir `authorized`. El
 * estado que le importa a la app se DERIVA aquí, de los cobros y las fechas.
 *
 * Uso: con la fila bloqueada, `reconcile(estado, leído, ahora)` devuelve el
 * estado nuevo y los eventos; guardar las dos cosas en la misma transacción y
 * sólo después disparar correos o automatizaciones.
 */
import { type FrequencyType, type Invoice, type Payment, type Subscription, type SubscriptionProviderStatus } from './mercadopago.ts';

const DAY = 86_400_000;

export type SubscriptionStatus =
    | 'pending' //    por autorizar: el cliente todavía no puso la tarjeta
    | 'active' //     al día
    | 'retrying' //   un cobro falló y Mercado Pago lo está reintentando
    | 'past_due' //   el cobro falló del todo; corre la gracia
    | 'expired' //    pasó la gracia sin pagar: se corta el servicio
    | 'paused' //     pausada a propósito
    | 'cancelled' //  cancelada (no revive: se crea otra)
    | 'finished'; //  se cobraron todas las cuotas o llegó su fecha final

export type SubscriptionEvent =
    | 'activated' | 'charged' | 'charge_failed' | 'refunded' | 'past_due' | 'expired'
    | 'recovered' | 'paused' | 'resumed' | 'cancelled' | 'finished';

export interface Charge {
    /** El id del PAGO en Mercado Pago: la clave que evita contarlo dos veces. */
    paymentId: string;
    /** La cuota. Varios intentos de cobro (pagos) pueden ser de una misma cuota. */
    invoiceId: string | null;
    status: 'pending' | 'approved' | 'rejected' | 'refunded';
    amount: number;
    currency: string;
    attempt: number | null;
    reason: string | null;
    method: string | null;
    periodStart: Date | null;
    paidAt: Date | null;
    seenAt: Date;
}

export interface SubscriptionState {
    status: SubscriptionStatus;
    providerStatus: SubscriptionProviderStatus;
    /** El `last_modified` de la última lectura aplicada: ordena dos lecturas que se cruzan. */
    providerUpdatedAt: Date | null;
    amount: number;
    currency: string;
    frequency: number;
    frequencyType: FrequencyType;
    /** Cuántos cobros en total (null = hasta que se cancele). */
    cycles: number | null;
    /** Primer cobro: hasta ahí no debe nada (prueba gratis). */
    startAt: Date | null;
    endAt: Date | null;
    graceDays: number;
    /** La pausó TU app. Si está pausada y no fuiste tú, puede ser por falta de pago. */
    pausedByUs: boolean;
    paidUntil: Date | null;
    nextChargeAt: Date | null;
    chargesPaid: number;
    chargesFailed: number;
    consecutiveFailed: number;
    lastFailure: string | null;
    charges: Charge[];
}

/** Lo que se guarda al crear la suscripción, antes de que el cliente autorice. */
export function newSubscriptionState(i: Pick<SubscriptionState, 'amount' | 'currency' | 'frequency' | 'frequencyType'> & { cycles?: number | null; startAt?: Date | null; graceDays?: number }): SubscriptionState {
    return {
        status: 'pending', providerStatus: 'pending', providerUpdatedAt: null,
        amount: i.amount, currency: i.currency.toUpperCase(), frequency: i.frequency, frequencyType: i.frequencyType,
        cycles: i.cycles ?? null, startAt: i.startAt ?? null, endAt: null, graceDays: i.graceDays ?? 10, pausedByUs: false,
        paidUntil: null, nextChargeAt: null, chargesPaid: 0, chargesFailed: 0, consecutiveFailed: 0, lastFailure: null, charges: [],
    };
}

// ── Fechas ────────────────────────────────────────────────────────────────

/** Suma períodos sin desbordar el mes: 31 de enero + 1 mes = 28 (o 29) de febrero. */
export function addPeriod(from: Date, frequency: number, type: FrequencyType, times = 1): Date {
    if (type === 'days') return new Date(from.getTime() + frequency * times * DAY);
    const d = new Date(from.getTime());
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + frequency * times);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return d;
}

/**
 * Para pagos de una vez que compran tiempo («3 meses por adelantado»): corre
 * desde el fin de lo que ya tenía pagado, o desde hoy si ya venció. Quien paga
 * antes no pierde días y quien paga tarde no paga los días que no usó.
 */
export function extendPaidUntil(current: Date | null, now: Date, months: number): Date {
    return addPeriod(current && current.getTime() > now.getTime() ? current : now, months, 'months');
}

/** Hasta cuándo no debe nada: lo último pagado o el fin de la prueba, lo que sea después. */
export function coveredUntil(s: Pick<SubscriptionState, 'startAt' | 'paidUntil'>): Date | null {
    return later(s.startAt, s.paidUntil);
}

function later(a: Date | null, b: Date | null): Date | null {
    if (!a || !b) return a ?? b;
    return a.getTime() > b.getTime() ? a : b;
}

// ── El estado ─────────────────────────────────────────────────────────────

export interface Facts {
    providerStatus: SubscriptionProviderStatus;
    pausedByUs: boolean;
    startAt: Date | null;
    endAt: Date | null;
    paidUntil: Date | null;
    chargesPaid: number;
    cycles: number | null;
    /** La última cuota está `recycling`. */
    retrying: boolean;
    /** La última cuota terminó sin cobrarse. */
    failedFinal: boolean;
    graceDays: number;
    now: Date;
}

export function deriveStatus(f: Facts): SubscriptionStatus {
    if (f.cycles && f.chargesPaid >= f.cycles) return 'finished';
    if (f.providerStatus === 'cancelled') return 'cancelled';
    if (f.providerStatus === 'pending') return 'pending';
    const unpaid = f.retrying || f.failedFinal;
    // Mercado Pago también pausa SOLO cuando no logra cobrar: eso no es una
    // pausa, es una deuda. Se mira el calendario como con cualquier impago.
    if (f.providerStatus === 'paused' && (f.pausedByUs || !unpaid)) return 'paused';
    if (f.endAt && f.now.getTime() > f.endAt.getTime()) return 'finished';
    const covered = coveredUntil(f);
    if (!covered || f.now.getTime() <= covered.getTime()) return 'active';
    if (f.now.getTime() > covered.getTime() + Math.max(1, f.graceDays) * DAY) return 'expired';
    if (f.retrying) return 'retrying';
    if (f.failedFinal) return 'past_due';
    return 'active'; // venció hoy y el cobro del día todavía no salió
}

/**
 * ¿Le corresponde el servicio AHORA? Es otra pregunta que «en qué estado está»:
 *  - quien canceló a mitad de mes ya pagó ese mes, y lo conserva hasta el final;
 *  - quien nunca pagó no tiene gracia: si no, autorizar con una tarjeta sin
 *    fondos regalaría los días de gracia (sólo valen la prueba y la espera del
 *    primer cobro).
 */
export function hasAccess(s: SubscriptionState, now: Date): boolean {
    if (s.providerStatus === 'pending') return false;
    const covered = coveredUntil(s);
    if (!s.paidUntil || !covered) return s.status === 'active' || (covered !== null && now.getTime() <= covered.getTime());
    const ended = s.status === 'cancelled' || s.status === 'paused' || s.status === 'finished';
    return now.getTime() <= covered.getTime() + (ended ? 0 : Math.max(1, s.graceDays) * DAY);
}

export function statusEvents(prev: SubscriptionStatus, next: SubscriptionStatus): SubscriptionEvent[] {
    if (prev === next) return [];
    const out: SubscriptionEvent[] = prev === 'pending' && next !== 'cancelled' ? ['activated'] : [];
    if (next === 'active') {
        if (prev === 'paused') out.push('resumed');
        else if (prev !== 'pending') out.push('recovered');
    } else if (next !== 'pending' && next !== 'retrying') out.push(next);
    return out;
}

// ── Los cobros ────────────────────────────────────────────────────────────

/** Los cobros que muestran las cuotas. `details` agrega fecha y medio si ya se leyó el pago. */
export function chargesFromInvoices(invoices: readonly Invoice[], now: Date, details: ReadonlyMap<string, Payment> = new Map()): Charge[] {
    const out: Charge[] = [];
    for (const i of invoices) {
        if (!i.paymentId || !i.paymentState) continue; // programada: todavía no intentó cobrar
        const p = details.get(i.paymentId);
        const state = p?.state ?? i.paymentState;
        out.push({
            paymentId: i.paymentId,
            invoiceId: i.id || null,
            status: state === 'cancelled' ? 'rejected' : state,
            amount: p?.amount || i.amount,
            currency: p?.currency || i.currency,
            attempt: i.attempt,
            reason: state === 'rejected' || state === 'cancelled' ? (p?.reason ?? i.paymentReason ?? 'el pago no se aprobó') : null,
            method: p?.method ?? null,
            periodStart: i.debitAt,
            paidAt: p?.paidAt ?? (state === 'approved' ? (i.debitAt ?? i.updatedAt) : null),
            seenAt: now,
        });
    }
    return out;
}

const SUMMARY = 'resumen-';

/**
 * Hay cuentas donde Mercado Pago no entrega las cuotas (responde 400). Su
 * resumen sí dice cuántos cobros hizo y cuándo fue el último: se guarda ese
 * último cobro con un id propio, que el cobro real reemplaza si algún día llega.
 */
export function chargeFromSummary(s: Subscription, now: Date): Charge | null {
    if (s.summary.charged < 1 || !s.summary.lastAt) return null;
    return {
        paymentId: `${SUMMARY}${s.summary.lastAt.toISOString().slice(0, 10)}`, invoiceId: null, status: 'approved',
        amount: s.summary.lastAmount ?? s.amount, currency: s.currency, attempt: null, reason: null, method: null,
        periodStart: s.summary.lastAt, paidAt: s.summary.lastAt, seenAt: now,
    };
}

/** Une lo guardado con lo que llegó. `changed` = cobros nuevos o que cambiaron de estado. */
export function mergeCharges(known: readonly Charge[], incoming: readonly Charge[]): { charges: Charge[]; changed: Charge[] } {
    const map = new Map(known.map((c) => [c.paymentId, c]));
    const changed: Charge[] = [];
    for (const c of incoming) {
        const prev = map.get(c.paymentId);
        if (prev) {
            // El dinero que entró sólo lo mueve un reembolso: un aviso viejo no lo deshace.
            const final = prev.status === 'refunded' || (prev.status === 'approved' && c.status !== 'refunded');
            const next: Charge = {
                ...c,
                status: final ? prev.status : c.status,
                reason: final ? prev.reason : c.reason,
                method: c.method ?? prev.method,
                paidAt: prev.paidAt ?? c.paidAt,
                invoiceId: c.invoiceId ?? prev.invoiceId,
                periodStart: c.periodStart ?? prev.periodStart,
                seenAt: prev.seenAt,
            };
            map.set(c.paymentId, next);
            if (next.status !== prev.status) changed.push(next);
            continue;
        }
        const near = (x: Charge): boolean => Math.abs(when(x) - when(c)) <= 3 * DAY;
        const synthetic = c.paymentId.startsWith(SUMMARY);
        const twin = [...map.values()].find((x) => x.status === 'approved' && x.paymentId.startsWith(SUMMARY) !== synthetic && near(x));
        if (synthetic && twin) continue; // ya está el cobro real de ese día
        if (!synthetic && c.status === 'approved' && twin) {
            map.delete(twin.paymentId); // el real toma el lugar del resumido: es el MISMO cobro
            map.set(c.paymentId, { ...c, seenAt: twin.seenAt });
            continue;
        }
        map.set(c.paymentId, c);
        changed.push(c);
    }
    return { charges: [...map.values()], changed };
}

function when(c: Charge): number {
    return (c.paidAt ?? c.periodStart ?? c.seenAt).getTime();
}

export interface ChargesSummary {
    chargesPaid: number;
    chargesFailed: number;
    consecutiveFailed: number;
    paidUntil: Date | null;
    lastFailure: string | null;
}

/**
 * Se cuenta por CUOTA, no por intento: rechazada tres veces y aprobada a la
 * cuarta es UNA cuota pagada. La que se está reintentando no cuenta como fallida.
 */
export function summarize(charges: readonly Charge[], frequency: number, type: FrequencyType, retryingInvoiceId: string | null = null): ChargesSummary {
    const groups = new Map<string, Charge[]>();
    for (const c of charges) {
        const key = c.invoiceId ?? `p:${c.paymentId}`;
        groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const rows = [...groups].map(([key, g]) => {
        const approved = g.find((c) => c.status === 'approved');
        const base = approved ?? g[0]!;
        return {
            start: base.periodStart ?? base.paidAt ?? base.seenAt,
            paid: Boolean(approved) && !g.some((c) => c.status === 'refunded'),
            failed: key !== retryingInvoiceId && g.every((c) => c.status === 'rejected'),
        };
    });
    rows.sort((a, b) => a.start.getTime() - b.start.getTime());
    let paidUntil: Date | null = null;
    let consecutive = 0;
    for (const r of rows) {
        if (r.paid) {
            const end = addPeriod(r.start, frequency, type);
            if (!paidUntil || end > paidUntil) paidUntil = end;
            consecutive = 0;
        } else if (r.failed) consecutive += 1;
    }
    const latest = [...charges].sort((a, b) => when(b) - when(a))[0];
    return {
        chargesPaid: rows.filter((r) => r.paid).length,
        chargesFailed: rows.filter((r) => r.failed).length,
        consecutiveFailed: consecutive,
        paidUntil,
        lastFailure: latest?.status === 'rejected' ? latest.reason : null,
    };
}

// ── Todo junto ────────────────────────────────────────────────────────────

export interface Reading {
    subscription: Subscription;
    /** null = Mercado Pago no las entregó (se usa su resumen). */
    invoices: Invoice[] | null;
    /** Detalle de los pagos nuevos, si se leyó (fecha exacta y medio). */
    payments?: ReadonlyMap<string, Payment>;
}
export interface Change {
    state: SubscriptionState;
    events: { event: SubscriptionEvent; charge: Charge | null }[];
}

/**
 * Lo leído de Mercado Pago sobre lo guardado. Es IDEMPOTENTE: la misma lectura
 * dos veces no produce eventos la segunda. `reading: null` recalcula sólo por
 * el paso del tiempo (vencer la gracia no necesita que Mercado Pago responda).
 */
export function reconcile(s: SubscriptionState, read: Reading | null, now: Date): Change {
    // Dos avisos a la vez leen en paralelo: si ésta es más vieja que la que ya se
    // aplicó, no puede deshacerla (revivir una cancelada, por ejemplo).
    const readAt = read?.subscription.updatedAt ?? null;
    const reading = readAt && s.providerUpdatedAt && readAt < s.providerUpdatedAt ? null : read;
    const r = reading?.subscription ?? null;
    let incoming: Charge[] = [];
    if (r) {
        incoming = reading?.invoices ? chargesFromInvoices(reading.invoices, now, reading.payments) : [];
        const resumed = incoming.length === 0 ? chargeFromSummary(r, now) : null;
        if (resumed) incoming = [resumed];
    }
    const { charges, changed } = mergeCharges(s.charges, incoming);

    // La última cuota que YA se intentó cobrar dice si hay un problema.
    const tried = (reading?.invoices ?? []).filter((i) => i.status === 'recycling' || i.status === 'processed');
    const last = tried.sort((a, b) => (b.debitAt?.getTime() ?? 0) - (a.debitAt?.getTime() ?? 0))[0] ?? null;
    const known = r ? null : s.status;
    const retrying = r ? last?.status === 'recycling' : known === 'retrying';
    const failedFinal = r ? last?.status === 'processed' && last.paymentState !== 'approved' && last.paymentState !== 'refunded' : known === 'past_due';

    const sum = summarize(charges, s.frequency, s.frequencyType, retrying ? (last?.id ?? null) : null);
    const providerStatus = r?.status ?? s.providerStatus;
    // El inicio que informa Mercado Pago puede ser el día en que se CREÓ el link:
    // quien autoriza dos semanas después empieza hoy, no debiendo dos semanas.
    let startAt = providerStatus === 'pending' ? s.startAt : later(r?.startAt ?? null, s.startAt);
    const justAuthorized = s.providerStatus === 'pending' && providerStatus !== 'pending' && charges.length === 0;
    if (justAuthorized && (!startAt || startAt.getTime() < now.getTime())) startAt = now;
    const paid = Math.max(sum.chargesPaid, r && reading?.invoices === null ? r.summary.charged : 0);
    const next: SubscriptionState = {
        ...s,
        providerStatus,
        providerUpdatedAt: r?.updatedAt ?? s.providerUpdatedAt,
        charges,
        chargesPaid: paid,
        chargesFailed: sum.chargesFailed,
        consecutiveFailed: sum.consecutiveFailed,
        lastFailure: sum.lastFailure,
        paidUntil: sum.paidUntil,
        amount: r && r.amount > 0 ? r.amount : s.amount,
        startAt,
        endAt: r?.endAt ?? s.endAt,
        pausedByUs: providerStatus === 'paused' ? s.pausedByUs : false,
    };
    next.status = deriveStatus({ ...next, retrying, failedFinal, now });
    const over = next.status === 'cancelled' || next.status === 'finished' || next.status === 'paused';
    next.nextChargeAt = over ? null : (r?.nextPaymentAt ?? s.nextChargeAt ?? next.paidUntil);

    const events: Change['events'] = [];
    for (const c of [...changed].sort((a, b) => when(a) - when(b))) {
        if (c.status === 'approved') events.push({ event: 'charged', charge: c });
        else if (c.status === 'rejected') events.push({ event: 'charge_failed', charge: c });
        else if (c.status === 'refunded') events.push({ event: 'refunded', charge: c });
    }
    const moves = statusEvents(s.status, next.status).map((event) => ({ event, charge: null }));
    // Primero «activada», después su primer cobro; el resto de los cambios, al final.
    return { state: next, events: [...moves.filter((e) => e.event === 'activated'), ...events, ...moves.filter((e) => e.event !== 'activated')] };
}

/**
 * Cada cuánto conviene releerla aunque no llegue ningún aviso (ms; null = nunca
 * más). Los avisos son el camino rápido, no el único.
 */
export function reviewEvery(s: Pick<SubscriptionState, 'status' | 'nextChargeAt'>, createdAt: Date, now: Date): number | null {
    const MIN = 60_000;
    const age = now.getTime() - createdAt.getTime();
    switch (s.status) {
        case 'cancelled':
        case 'finished':
            return null;
        case 'pending':
            if (age < 2 * DAY) return 10 * MIN;
            if (age < 7 * DAY) return 60 * MIN;
            return age < 95 * DAY ? DAY : null; // a los 3 meses Mercado Pago la cancela
        case 'retrying':
        case 'past_due':
            return 30 * MIN;
        case 'active':
            return s.nextChargeAt && s.nextChargeAt.getTime() < now.getTime() + 120 * MIN ? 30 * MIN : 12 * 60 * MIN;
        default:
            return DAY; // vencida o pausada: el cliente puede ponerse al día
    }
}
