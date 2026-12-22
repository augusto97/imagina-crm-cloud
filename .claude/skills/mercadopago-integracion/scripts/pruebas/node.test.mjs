/** Pruebas del código de `assets/node` contra el simulador, con avisos por HTTP. */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { after, before, test } from 'node:test';
import * as mpx from '../../assets/node/mercadopago.ts';
import * as svc from '../../assets/node/servicio.ts';
import * as subs from '../../assets/node/suscripciones.ts';
import { crearSimulador } from '../mp-simulado.mjs';

const SECRET = 'clave-de-prueba';
const D = (s) => new Date(`${s}T12:00:00.000Z`);
const DAY = 86_400_000;
let sim;
let mp;
let app; // una app mínima: guarda en memoria y atiende el webhook

/** Una app mínima con el `servicio.ts` de verdad y la «base» en memoria. */
async function miniApp() {
    const db = { subs: new Map(), charges: new Map(), events: [], notices: [], paidTwice: [], now: null };
    const find = (k) => [...db.subs.values()].find((r) => r.mpId === k.mpId || (k.reference && r.reference === k.reference));
    const store = {
        async applyPayment(p) {
            const row = db.charges.get(p.reference);
            if (!row) return 'desconocido';
            const change = mpx.applyPayment(row, p);
            if (!change) return 'sin cambios';
            if (change.duplicate) return db.paidTwice.push(p.id) && 'pagado dos veces';
            Object.assign(row, { status: change.status, paymentId: change.paymentId });
            return 'aplicado';
        },
        async updateSubscription(k, change) {
            const row = find(k);
            if (!row) return false;
            const { state, events } = change(row.state);
            row.state = state;
            db.events.push(...events.map((e) => e.event));
            return true;
        },
        knownPaymentIds: async (mpId) => new Set(find({ mpId })?.state.charges.map((c) => c.paymentId)),
        reviewCandidates: async () => [...db.subs.values()].filter((r) => r.mpId && !['cancelled', 'finished'].includes(r.state.status)).sort((x, y) => (x.checkedAt ?? 0) - (y.checkedAt ?? 0)),
        markReviewed: async (mpId, at, error) => void Object.assign(find({ mpId }), { checkedAt: at, error }),
        logNotice: async (n) => void db.notices.push(n),
    };
    const deps = { mp, store, webhookSecret: SECRET, now: () => db.now ?? new Date() };
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const c of req) raw += c;
        const query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
        const r = await svc.handleWebhook(deps, { query, headers: req.headers, body: raw ? JSON.parse(raw) : null });
        res.writeHead(r.status);
        res.end();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const syncAt = async (id, now) => { db.now = now; await svc.syncSubscription(deps, id); db.now = null; };
    return { db, deps, syncAt, url: `http://127.0.0.1:${server.address().port}/webhook`, close: () => { server.closeAllConnections(); server.close(); } };
}

before(async () => {
    sim = await crearSimulador();
    mp = new mpx.MercadoPago({ accessToken: 'APP_USR-prueba', baseUrl: sim.url });
    app = await miniApp();
    sim.setWebhook(app.url, SECRET);
});
after(async () => {
    app.close();
    await sim.cerrar();
});

async function newCharge(amount = 50_000) {
    const reference = mpx.newReference('cobro');
    await mp.createCheckout({ reference, title: 'Plan Básico', amount, currency: 'cop', returnUrl: 'https://app.test/volver', notificationUrl: 'https://app.test/webhook' });
    app.db.charges.set(reference, { status: 'pending', amount, currency: 'COP', paymentId: null });
    return reference;
}
async function newSub(over = {}) {
    const reference = mpx.newReference('sus');
    const base = { amount: 30_000, currency: 'COP', frequency: 1, frequencyType: 'months' };
    app.db.subs.set(reference, { reference, mpId: null, createdAt: new Date(), checkedAt: null, state: subs.newSubscriptionState({ ...base, ...over, graceDays: 5 }) });
    const s = await mp.createSubscription({ reference, title: 'Mensualidad', payerEmail: 'ana@test.com', backUrl: 'https://app.test/volver', ...base, ...over });
    app.db.subs.get(reference).mpId = s.id;
    return { id: s.id, reference, row: () => app.db.subs.get(reference).state, initPoint: s.initPoint };
}

test('la cuenta: dice de quién es el token y distingue un token malo', async () => {
    assert.equal((await mp.account()).country, 'MCO');
    await assert.rejects(new mpx.MercadoPago({ accessToken: 'cualquier-cosa', baseUrl: sim.url }).account(), (e) => e.credentials && /credencial/.test(e.message));
    await assert.rejects(new mpx.MercadoPago({ accessToken: 'APP_USR-secreto', baseUrl: 'http://127.0.0.1:1' }).account(), (e) => e.status === 0 && e.retryable && !String(e.message).includes('secreto'));
});

test('pago de una vez: el aviso lo marca pagado, una sola vez', async () => {
    const ref = await newCharge();
    const r = await sim.control('/__sim/pagar', { reference: ref });
    assert.equal(r.aviso, 200);
    assert.equal(app.db.charges.get(ref).status, 'paid');
    await sim.avisar('payment', r.payment.id);
    assert.equal(app.db.notices.at(-1).result, 'sin cambios');
});

test('rechazado y después aprobado; un rechazo que llega tarde no lo despaga', async () => {
    const ref = await newCharge();
    const bad = await sim.control('/__sim/pagar', { reference: ref, status: 'rejected' });
    assert.equal(app.db.charges.get(ref).status, 'rejected');
    assert.equal((await mp.getPayment(String(bad.payment.id))).reason, 'fondos insuficientes');
    await sim.control('/__sim/pagar', { reference: ref });
    await sim.avisar('payment', bad.payment.id);
    assert.equal(app.db.charges.get(ref).status, 'paid');
});

test('pagó dos veces: no cambia el estado y queda señalado para devolver', async () => {
    const ref = await newCharge();
    await sim.control('/__sim/pagar', { reference: ref });
    const second = await sim.control('/__sim/pagar', { reference: ref });
    assert.equal(app.db.charges.get(ref).status, 'paid');
    assert.ok(app.db.paidTwice.includes(String(second.payment.id)));
});

test('una disputa sobre un pago aprobado no lo despaga, pero un contracargo sí', async () => {
    const ref = await newCharge();
    const { payment } = await sim.control('/__sim/pagar', { reference: ref });
    sim.state.payments[payment.id].status = 'in_mediation';
    await sim.avisar('payment', payment.id);
    assert.equal(app.db.charges.get(ref).status, 'paid');
    sim.state.payments[payment.id].status = 'charged_back';
    await sim.avisar('payment', payment.id);
    assert.equal(app.db.charges.get(ref).status, 'refunded');
});

test('un monto menor no cuenta como pagado', async () => {
    const ref = await newCharge(50_000);
    await sim.control('/__sim/pagar', { reference: ref, amount: 500 });
    assert.equal(app.db.charges.get(ref).status, 'mismatch');
});

test('reembolso parcial y total, con la misma clave no se devuelve dos veces', async () => {
    const ref = await newCharge();
    const { payment } = await sim.control('/__sim/pagar', { reference: ref });
    const id = String(payment.id);
    await mp.refund(id, { idempotencyKey: 'dev-1', amount: 10_000 });
    await mp.refund(id, { idempotencyKey: 'dev-1', amount: 10_000 });
    const partial = await mp.getPayment(id);
    assert.deepEqual([partial.state, partial.refundedAmount], ['approved', 10_000]);
    await mp.refund(id, { idempotencyKey: 'dev-2' });
    await sim.avisar('payment', id);
    assert.equal(app.db.charges.get(ref).status, 'refunded');
});

test('avisos: firma mala, id inventado y caída de Mercado Pago', async () => {
    const ref = await newCharge();
    const p = sim.pagar({ reference: ref });
    await sim.avisar('payment', p.id, 'mala');
    assert.equal(app.db.charges.get(ref).status, 'pending');
    assert.equal(await sim.avisar('payment', '12345'), 200); // «Simular notificación» del panel
    assert.equal(app.db.notices.at(-1).result, 'no existe');
    await sim.control('/__sim/falla', { path: '/v1/payments/', status: 503 });
    assert.equal(await sim.avisar('payment', p.id), 500); // para que lo reintente
    assert.equal(await sim.avisar('payment', p.id), 200);
    assert.equal(app.db.charges.get(ref).status, 'paid');
});

test('la firma: cabeceras, IPN, mayúsculas y basura', () => {
    const sign = (m) => createHmac('sha256', SECRET).update(m).digest('hex');
    const v = (over) => mpx.verifySignature({ signature: `ts=1,v1=${sign('id:abc;request-id:r;ts:1;')}`, requestId: 'r', dataId: 'ABC', secret: SECRET, ...over });
    assert.equal(v({}), 'ok');
    assert.equal(v({ requestId: 'otro' }), 'bad');
    assert.equal(v({ signature: 'ts=1' }), 'bad');
    assert.equal(v({ signature: undefined }), 'missing');
    assert.equal(v({ secret: null }), 'no_secret');
    assert.equal(v({ requestId: undefined, signature: `ts=1,v1=${sign('id:abc;ts:1;')}` }), 'ok');
    assert.deepEqual(mpx.parseNotice({ topic: 'payment', id: '7' }, null), { topic: 'payment', rawTopic: 'payment', id: '7' });
    assert.equal(mpx.parseNotice({}, { topic: 'payment', resource: 'https://api.mercadopago.com/v1/payments/99' })?.id, '99');
    assert.equal(mpx.parseNotice({ type: 'payment', 'data.id': '../users/me' }, {}), null);
    assert.equal(mpx.parseNotice({ type: 'payment' }, 'hola'), null);
});

test('la revisión de respaldo junta todas las páginas', async () => {
    for (let i = 0; i < 120; i++) sim.pagar({ reference: `lote-${i}`, amount: 10 });
    const rows = await mp.paymentsUpdated(3);
    assert.equal(rows.filter((p) => p.reference?.startsWith('lote-')).length, 120);
});

test('suscripción: autoriza, cobra, y el mismo cobro por dos avisos cuenta una vez', async () => {
    const s = await newSub();
    app.db.events.length = 0;
    assert.equal(s.row().status, 'pending');
    assert.equal(subs.hasAccess(s.row(), new Date()), false);
    await sim.control('/__sim/autorizar', { id: s.id });
    const r = await sim.control('/__sim/cobrar', { id: s.id });
    assert.deepEqual(r.avisos, [200, 200]);
    assert.deepEqual([s.row().status, s.row().chargesPaid], ['active', 1]);
    assert.deepEqual(app.db.events, ['activated', 'charged']);
    assert.ok(s.row().paidUntil.getTime() > Date.now() + 27 * DAY);
});

test('suscripción: reintento, falla final, gracia, vencida y recuperada', async () => {
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    sim.state.subs[s.id].auto_recurring.start_date = D('2026-01-10').toISOString();
    app.db.subs.get(s.reference).state.startAt = D('2026-01-10');
    const at = async (now) => { await app.syncAt(s.id, now); return s.row(); };
    sim.cobrar({ id: s.id, fecha: D('2026-01-10') });
    assert.equal((await at(D('2026-01-11'))).status, 'active');
    const retry = sim.cobrar({ id: s.id, fecha: D('2026-02-10'), resultado: 'reintento' });
    const retrying = await at(new Date(D('2026-02-10').getTime() + 3_600_000));
    assert.deepEqual([retrying.status, retrying.chargesFailed, retrying.lastFailure], ['retrying', 0, 'fondos insuficientes']);
    assert.equal(subs.hasAccess(retrying, D('2026-02-12')), true);
    sim.cobrar({ id: s.id, fecha: D('2026-02-13'), cuota: retry.invoice.id, resultado: 'rechazado' });
    const due = await at(D('2026-02-13'));
    assert.deepEqual([due.status, due.consecutiveFailed], ['past_due', 1]);
    app.db.events.length = 0;
    assert.equal((await at(D('2026-02-16'))).status, 'expired');
    assert.deepEqual(app.db.events, ['expired']);
    assert.equal(subs.hasAccess(s.row(), D('2026-02-16')), false);
    // Mercado Pago la pausa SOLA por falta de pago: sigue siendo una deuda.
    sim.state.subs[s.id].status = 'paused';
    assert.equal((await at(D('2026-02-17'))).status, 'expired');
    sim.state.subs[s.id].status = 'authorized';
    app.db.events.length = 0;
    sim.cobrar({ id: s.id, fecha: D('2026-02-18'), cuota: retry.invoice.id });
    const back = await at(D('2026-02-18'));
    assert.deepEqual([back.status, back.chargesPaid, back.consecutiveFailed], ['active', 2, 0]);
    assert.deepEqual(app.db.events, ['charged', 'recovered']);
});

test('suscripción: pausar, reanudar, cambiar el valor y cancelar', async () => {
    const s = await newSub();
    await assert.rejects(mp.resumeSubscription(s.id), /only the payer/);
    await sim.control('/__sim/autorizar', { id: s.id });
    await sim.control('/__sim/cobrar', { id: s.id });
    assert.equal((await mp.changeSubscriptionAmount(s.id, 45_000, 'COP')).amount, 45_000);
    app.db.subs.get(s.reference).state.pausedByUs = true;
    await mp.pauseSubscription(s.id);
    await app.syncAt(s.id, new Date());
    assert.deepEqual([s.row().status, s.row().nextChargeAt, s.row().amount], ['paused', null, 45_000]);
    assert.equal(subs.hasAccess(s.row(), new Date()), true); // ya pagó este mes
    await assert.rejects(mp.changeSubscriptionAmount(s.id, 1000, 'COP'), /paused/);
    await mp.resumeSubscription(s.id);
    await mp.cancelSubscription(s.id);
    app.db.events.length = 0;
    await sim.avisar('subscription_preapproval', s.id);
    assert.equal(s.row().status, 'cancelled');
    assert.equal(subs.hasAccess(s.row(), new Date()), true);
    assert.equal(subs.hasAccess(s.row(), new Date(Date.now() + 40 * DAY)), false);
    assert.deepEqual(app.db.events, ['cancelled']);
    await assert.rejects(mp.resumeSubscription(s.id), /cancelled/);
});

test('suscripción con prueba gratis y cantidad fija de cobros', async () => {
    const startAt = new Date(Date.now() + 14 * DAY);
    const s = await newSub({ startAt, cycles: 2 });
    await sim.control('/__sim/autorizar', { id: s.id });
    assert.deepEqual([s.row().status, s.row().chargesPaid], ['active', 0]);
    assert.equal(subs.hasAccess(s.row(), new Date(Date.now() + 13 * DAY)), true);
    sim.cobrar({ id: s.id, fecha: startAt });
    sim.cobrar({ id: s.id, fecha: new Date(startAt.getTime() + 31 * DAY) });
    await app.syncAt(s.id, new Date());
    assert.deepEqual([s.row().status, s.row().chargesPaid], ['finished', 2]);
});

test('autoriza semanas después de recibir el link: empieza hoy, no debiendo', async () => {
    const s = await newSub();
    sim.state.subs[s.id].auto_recurring.start_date = new Date(Date.now() - 20 * DAY).toISOString();
    await sim.control('/__sim/autorizar', { id: s.id });
    assert.equal(s.row().status, 'active');
    await sim.avisar('subscription_preapproval', s.id); // y sigue así en la próxima lectura
    assert.equal(s.row().status, 'active');
});

test('quien nunca pagó no recibe los días de gracia', async () => {
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    assert.equal(subs.hasAccess(s.row(), new Date()), true); // el primer cobro está por salir
    await sim.control('/__sim/cobrar', { id: s.id, resultado: 'rechazado' });
    const tomorrow = new Date(Date.now() + DAY);
    await app.syncAt(s.id, tomorrow);
    assert.equal(s.row().status, 'past_due');
    assert.equal(subs.hasAccess(s.row(), tomorrow), false);
});

test('una cuenta que responde 400 a las cuotas paginadas, y otra que no las entrega', async () => {
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    await sim.control('/__sim/cobrar', { id: s.id });
    await sim.control('/__sim/falla', { path: '/authorized_payments/search', status: 400, conPagina: true });
    assert.equal((await mp.invoices(s.id)).length, 1);
    // No entrega nada: el resumen da el último cobro y no duplica el que ya estaba.
    await sim.control('/__sim/falla', { path: '/authorized_payments/search', status: 400, veces: 2 });
    const reading = await mpx.readSubscription(mp, s.id);
    assert.equal(reading.invoices, null);
    const again = subs.reconcile(s.row(), reading, new Date());
    assert.deepEqual([again.events.length, again.state.charges.length, again.state.chargesPaid], [0, 1, 1]);
    // Desde cero: primero el resumen, después aparece el cobro real → uno solo.
    const fresh = subs.reconcile(subs.newSubscriptionState({ amount: 30_000, currency: 'COP', frequency: 1, frequencyType: 'months' }), reading, new Date());
    assert.equal(fresh.state.status, 'active');
    const real = subs.reconcile(fresh.state, await mpx.readSubscription(mp, s.id), new Date());
    assert.deepEqual([real.events.length, real.state.charges.length], [0, 1]);
    assert.match(real.state.charges[0].paymentId, /^\d+$/);
});

test('reconciliar dos veces lo mismo no produce nada; sin lectura, sólo pasa el tiempo', async () => {
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    await sim.control('/__sim/cobrar', { id: s.id });
    const reading = await mpx.readSubscription(mp, s.id);
    assert.equal(subs.reconcile(s.row(), reading, new Date()).events.length, 0);
    const later = subs.reconcile(s.row(), null, new Date(Date.now() + 60 * DAY));
    assert.deepEqual([later.state.status, later.events.map((e) => e.event)], ['expired', ['expired']]);
});

test('una lectura vieja que llega tarde no deshace nada', async () => {
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    const { invoice } = await sim.control('/__sim/cobrar', { id: s.id });
    const old = await mpx.readSubscription(mp, s.id);
    // El mismo cobro, leído cuando todavía estaba en proceso.
    const stale = { ...old, invoices: old.invoices.map((i) => ({ ...i, paymentState: 'pending' })) };
    const same = subs.reconcile(s.row(), stale, new Date());
    assert.deepEqual([same.state.chargesPaid, same.events.length], [1, 0]);
    // La canceló y llega una lectura de antes: no la revive.
    sim.state.subs[s.id].last_modified = new Date(Date.now() + 5000).toISOString();
    sim.state.subs[s.id].status = 'cancelled';
    await sim.avisar('subscription_preapproval', s.id);
    assert.equal(subs.reconcile(s.row(), old, new Date()).state.status, 'cancelled');
    assert.ok(invoice.id);
});

test('sin ningún aviso, la revisión pone todo al día; si Mercado Pago no responde, igual vence', async () => {
    app.db.subs.clear();
    sim.setWebhook(null, null);
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    await sim.control('/__sim/cobrar', { id: s.id });
    assert.equal(s.row().status, 'pending');
    assert.deepEqual(await svc.reviewDue(app.deps), { reviewed: 1, failed: 0 });
    assert.deepEqual([s.row().status, s.row().charges[0].method], ['active', 'Tarjeta de crédito']);
    assert.deepEqual(await svc.reviewDue(app.deps), { reviewed: 0, failed: 0 }); // acaba de revisarse
    app.db.now = new Date(Date.now() + 60 * DAY);
    await sim.control('/__sim/falla', { path: '/preapproval/', status: 503 });
    assert.deepEqual(await svc.reviewDue(app.deps), { reviewed: 0, failed: 1 });
    assert.equal(s.row().status, 'expired');
    app.db.now = null;
    sim.setWebhook(app.url, SECRET);
});

test('reembolsar la última cuota le quita el mes', async () => {
    const s = await newSub();
    await sim.control('/__sim/autorizar', { id: s.id });
    const { payment, invoice } = await sim.control('/__sim/cobrar', { id: s.id });
    await mp.refund(String(payment.id), { idempotencyKey: `dev-${payment.id}` });
    sim.state.invoices[invoice.id].payment.status = 'refunded';
    app.db.events.length = 0;
    await sim.avisar('payment', payment.id);
    assert.deepEqual([s.row().chargesPaid, s.row().paidUntil, app.db.events], [0, null, ['refunded']]);
});

test('si se cayó la red al crearla, se encuentra por correo y referencia', async () => {
    const s = await newSub();
    assert.equal((await mp.findSubscription(s.reference, 'ana@test.com'))?.id, s.id);
    assert.equal(await mp.findSubscription('otra', 'ana@test.com'), null);
    assert.ok((await mp.allSubscriptions()).length >= 2);
});

test('lo que Mercado Pago rechazaría falla antes de llamar', () => {
    const base = { reference: 'sus_1', title: 'x', amount: 100, currency: 'cop', frequency: 1, frequencyType: 'months', payerEmail: 'a@b.co', backUrl: 'https://a.co' };
    const body = (o) => mpx.subscriptionBody({ ...base, ...o }, D('2026-01-01'));
    assert.equal(body({ title: 'n'.repeat(90) }).reason.length, 60);
    assert.equal(body({ startAt: D('2025-12-01') }).auto_recurring.start_date, undefined);
    for (const o of [{ amount: 0 }, { payerEmail: 'no' }, { cycles: 100 }, { billingDay: 31 }, { billingDay: 5, frequency: 3 }, { startAt: D('2029-01-01') }, { reference: 'ana@test.com' }, { backUrl: 'http://a.co' }]) assert.throws(() => body(o), mpx.MercadoPagoError, JSON.stringify(o));
    const co = (o) => mpx.checkoutBody({ reference: 'c_1', title: 'x', amount: 100, currency: 'cop', ...o });
    assert.throws(() => co({ reference: 'p:1:pro' }), /referencia/);
    assert.equal(co({ returnUrl: 'http://a.co' }).back_urls, undefined);
    assert.equal(co({ notificationUrl: 'https://a.co/h' }).notification_url, 'https://a.co/h?source_news=webhooks');
});

test('fechas: fin de mes, bisiesto, año nuevo y meses comprados', () => {
    const add = (d, n, t = 'months') => subs.addPeriod(D(d), n, t).toISOString().slice(0, 10);
    assert.deepEqual([add('2026-01-31', 1), add('2028-01-31', 1), add('2026-12-31', 2), add('2026-03-31', 12), add('2026-02-20', 15, 'days')], ['2026-02-28', '2028-02-29', '2027-02-28', '2027-03-31', '2026-03-07']);
    assert.equal(subs.extendPaidUntil(D('2026-05-20'), D('2026-05-10'), 1).toISOString().slice(0, 10), '2026-06-20');
    assert.equal(subs.extendPaidUntil(D('2026-04-01'), D('2026-05-10'), 1).toISOString().slice(0, 10), '2026-06-10');
});

test('cada cuánto revisarla: una terminada nunca más, una con problemas seguido', () => {
    const now = D('2026-06-01');
    const every = (status, days = 0, nextChargeAt = null) => subs.reviewEvery({ status, nextChargeAt }, new Date(now.getTime() - days * DAY), now);
    assert.deepEqual([every('pending'), every('pending', 5), every('pending', 100), every('past_due'), every('active', 9), every('active', 9, now), every('cancelled')], [600_000, 3_600_000, null, 1_800_000, 43_200_000, 1_800_000, null]);
});
