/**
 * almacen-postgres.ts — El `Store` de `servicio.ts` sobre `assets/sql/postgres.sql`.
 * Recibe el pool de `pg` (o cualquiera con la misma forma). Con un ORM, copiar
 * la IDEA, no el SQL: fila bloqueada, y estado + cobros + eventos en una sola
 * transacción.
 */
import { applyPayment, type Payment } from './mercadopago.ts';
import type { Store } from './servicio.ts';
import type { Charge, SubscriptionState } from './suscripciones.ts';

type Row = Record<string, any>;
export interface Client {
    query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }>;
}
export interface Pool extends Client {
    connect(): Promise<Client & { release(err?: boolean): void }>;
}

async function transaction<T>(pool: Pool, fn: (c: Client) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    let broken = false;
    try {
        await c.query('begin');
        const out = await fn(c);
        await c.query('commit');
        return out;
    } catch (err) {
        await c.query('rollback').catch(() => { broken = true; });
        throw err;
    } finally {
        c.release(broken);
    }
}

const STATE: Record<string, keyof SubscriptionState> = {
    status: 'status', provider_status: 'providerStatus', provider_updated_at: 'providerUpdatedAt', amount: 'amount', paused_by_us: 'pausedByUs',
    start_at: 'startAt', end_at: 'endAt', paid_until: 'paidUntil', next_charge_at: 'nextChargeAt', charges_paid: 'chargesPaid',
    charges_failed: 'chargesFailed', consecutive_failed: 'consecutiveFailed', last_failure: 'lastFailure',
};

export function rowToState(r: Row, charges: Row[]): SubscriptionState {
    return {
        status: r.status, providerStatus: r.provider_status, providerUpdatedAt: r.provider_updated_at, amount: Number(r.amount), currency: r.currency,
        frequency: r.frequency, frequencyType: r.frequency_type, cycles: r.cycles, startAt: r.start_at, endAt: r.end_at, graceDays: r.grace_days,
        pausedByUs: r.paused_by_us, paidUntil: r.paid_until, nextChargeAt: r.next_charge_at, chargesPaid: r.charges_paid, chargesFailed: r.charges_failed,
        consecutiveFailed: r.consecutive_failed, lastFailure: r.last_failure,
        charges: charges.map((c) => ({
            paymentId: c.payment_id, invoiceId: c.invoice_id, status: c.status, amount: Number(c.amount), currency: c.currency, attempt: c.attempt,
            reason: c.reason, method: c.method, periodStart: c.period_start, paidAt: c.paid_at, seenAt: c.seen_at,
        })),
    };
}

export function postgresStore(pool: Pool): Store {
    return {
        applyPayment: (p: Payment) =>
            transaction(pool, async (c) => {
                const row = p.reference ? (await c.query('select * from mp_charges where reference = $1 for update', [p.reference])).rows[0] : undefined;
                if (!row) return 'desconocido';
                const event = (name: string) => c.query('insert into mp_events (charge_id, event, payload) values ($1, $2, $3)', [row.id, name, { payment_id: p.id, amount: p.amount, refunded: p.refundedAmount }]);
                const change = applyPayment({ status: row.status, amount: Number(row.amount), currency: row.currency, paymentId: row.payment_id }, p);
                if (change?.duplicate) {
                    const told = await c.query("select 1 from mp_events where charge_id = $1 and event = 'paid_twice' and payload->>'payment_id' = $2", [row.id, p.id]);
                    if (told.rows.length === 0) await event('paid_twice'); // hay que devolver ESTE pago
                    return 'pagado dos veces';
                }
                if (!change) {
                    if (row.payment_id !== p.id || Number(row.refunded_amount) === p.refundedAmount) return 'sin cambios';
                    await c.query('update mp_charges set refunded_amount = $2, updated_at = now() where id = $1', [row.id, p.refundedAmount]);
                    await event('partial_refund');
                    return 'aplicado';
                }
                await c.query(
                    `update mp_charges set status = $2, payment_id = $3, method = $4, failure_reason = $5, refunded_amount = $6,
                            paid_at = coalesce($7, paid_at), updated_at = now() where id = $1`,
                    [row.id, change.status, change.paymentId, p.method, p.reason, p.refundedAmount, p.paidAt],
                );
                await event(change.status);
                return 'aplicado';
            }),

        updateSubscription: (key, change) =>
            transaction(pool, async (c) => {
                const row = (await c.query('select * from mp_subscriptions where mp_id = $1 or (mp_id is null and reference = $2) for update', [key.mpId, key.reference])).rows[0];
                if (!row) return false;
                const known = (await c.query('select * from mp_subscription_charges where subscription_id = $1 order by seen_at, payment_id', [row.id])).rows;
                const before = rowToState(row, known);
                const { state, events } = change(before);
                const cols = Object.keys(STATE);
                await c.query(
                    `update mp_subscriptions set mp_id = $2, updated_at = now(), ${cols.map((k, i) => `${k} = $${i + 3}`).join(', ')} where id = $1`,
                    [row.id, key.mpId, ...cols.map((k) => state[STATE[k]!])],
                );
                await saveCharges(c, row.id, before.charges, state.charges);
                for (const e of events) await c.query('insert into mp_events (subscription_id, event, payload) values ($1, $2, $3)', [row.id, e.event, e.charge ?? {}]);
                return true;
            }),

        async knownPaymentIds(mpId) {
            const { rows } = await pool.query('select c.payment_id from mp_subscription_charges c join mp_subscriptions s on s.id = c.subscription_id where s.mp_id = $1', [mpId]);
            return new Set(rows.map((r) => r.payment_id as string));
        },

        async reviewCandidates(limit) {
            const { rows } = await pool.query(
                `select * from mp_subscriptions where mp_id is not null and status not in ('cancelled', 'finished')
                  order by checked_at nulls first limit $1`,
                [limit],
            );
            return rows.map((r) => ({ mpId: r.mp_id, reference: r.reference, state: rowToState(r, []), createdAt: r.created_at, checkedAt: r.checked_at }));
        },

        async markReviewed(mpId, at, error) {
            await pool.query('update mp_subscriptions set checked_at = $2, check_error = $3 where mp_id = $1', [mpId, at, error]);
        },

        async logNotice(n) {
            await pool.query('insert into mp_notices (topic, mp_id, signature, result, created_at) values ($1, $2, $3, $4, $5)', [n.topic.slice(0, 60), n.mpId, n.signature, n.result.slice(0, 500), n.at]);
        },
    };
}

async function saveCharges(c: Client, id: unknown, before: Charge[], after: Charge[]): Promise<void> {
    const old = new Map(before.map((x) => [x.paymentId, JSON.stringify(x)]));
    for (const x of after) {
        const same = old.get(x.paymentId) === JSON.stringify(x);
        old.delete(x.paymentId);
        if (same) continue;
        await c.query(
            `insert into mp_subscription_charges (subscription_id, payment_id, invoice_id, status, amount, currency, attempt, reason, method, period_start, paid_at, seen_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             on conflict (subscription_id, payment_id) do update set invoice_id = excluded.invoice_id, status = excluded.status, reason = excluded.reason,
                method = excluded.method, attempt = excluded.attempt, period_start = excluded.period_start, paid_at = excluded.paid_at`,
            [id, x.paymentId, x.invoiceId, x.status, x.amount, x.currency, x.attempt, x.reason, x.method, x.periodStart, x.paidAt, x.seenAt],
        );
    }
    // Lo que ya no está es un cobro «de resumen» que el cobro real reemplazó.
    for (const gone of old.keys()) await c.query('delete from mp_subscription_charges where subscription_id = $1 and payment_id = $2', [id, gone]);
}
