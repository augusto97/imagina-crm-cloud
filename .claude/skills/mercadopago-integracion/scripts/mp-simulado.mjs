#!/usr/bin/env node
/**
 * mp-simulado.mjs — Un Mercado Pago de mentira para desarrollar y probar.
 *
 *   node mp-simulado.mjs [--puerto 4899] [--webhook http://localhost:3000/mi/webhook] [--secreto clave] [--moneda COP]
 *
 * Apuntar el cliente a http://localhost:4899 (sólo en desarrollo). Imita la
 * forma de la API y las reglas que Mercado Pago documenta (nombre de 60
 * caracteres, una pausada no cambia de valor, el vendedor no autoriza una
 * pendiente…), y tiene páginas de pago con botones para probar en el navegador.
 *
 * Lo que en la vida real hace el tiempo o el cliente, aquí se pide:
 *   POST /__sim/pagar      {reference, status?, status_detail?, amount?}
 *   POST /__sim/autorizar  {id}                       el cliente puso la tarjeta
 *   POST /__sim/cobrar     {id, resultado: aprobado|reintento|rechazado, fecha?, cuota?}
 *   POST /__sim/estado     {id, ...campos}            pisa campos de una suscripción
 *   POST /__sim/falla      {path, status, veces?}     la próxima llamada falla
 *   POST /__sim/avisar     {type, id, firma?: buena|mala|ninguna}
 *   GET  /__sim/todo       lo que hay guardado y lo que se pidió
 */
import { createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const DAY = 86_400_000;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

export async function crearSimulador({ port = 0, webhook = null, secret = null, currency = 'COP' } = {}) {
    const st = { prefs: {}, payments: {}, subs: {}, invoices: {}, refunds: {}, idem: {}, calls: [], failures: [], seq: 1000 };
    let base = '';
    const nextId = () => ++st.seq;
    const iso = (d = new Date()) => d.toISOString();

    async function avisar(type, id, firma = 'buena') {
        if (!webhook) return null;
        const url = new URL(webhook);
        url.searchParams.set('data.id', String(id));
        url.searchParams.set('type', type);
        const ts = String(Math.floor(Date.now() / 1000));
        const requestId = randomBytes(8).toString('hex');
        const manifest = `id:${String(id).toLowerCase()};request-id:${requestId};ts:${ts};`;
        const key = firma === 'mala' ? 'otra-clave' : (secret ?? 'sin-clave');
        const headers = { 'content-type': 'application/json', 'x-request-id': requestId };
        if (firma !== 'ninguna') headers['x-signature'] = `ts=${ts},v1=${createHmac('sha256', key).update(manifest).digest('hex')}`;
        const body = JSON.stringify({ id: nextId(), live_mode: true, type, action: `${type}.updated`, date_created: iso(), user_id: 1, api_version: 'v1', data: { id: String(id) } });
        try {
            const r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(22_000) });
            return r.status;
        } catch {
            return 0;
        }
    }

    function pagar({ reference, status = 'approved', status_detail, amount, extra = {} }) {
        const pref = Object.values(st.prefs).filter((p) => p.external_reference === reference).pop();
        const total = pref ? pref.items.reduce((s, i) => s + i.unit_price * i.quantity, 0) : 0;
        const id = nextId();
        st.payments[id] = {
            id, status, status_detail: status_detail ?? (status === 'approved' ? 'accredited' : status === 'rejected' ? 'cc_rejected_insufficient_amount' : 'pending_waiting_payment'),
            transaction_amount: amount ?? total, transaction_amount_refunded: 0, currency_id: currency, external_reference: reference ?? null,
            payment_type_id: 'credit_card', payment_method_id: 'visa', operation_type: 'regular_payment', live_mode: false,
            date_created: iso(), date_last_updated: iso(), date_approved: status === 'approved' ? iso() : null,
            payer: { email: 'comprador@testuser.com' }, metadata: pref?.metadata ?? {}, ...extra,
        };
        return st.payments[id];
    }

    function sumar(sub, date) {
        const a = sub.auto_recurring;
        const d = new Date(date);
        if (a.frequency_type === 'days') return new Date(d.getTime() + a.frequency * DAY);
        const day = d.getUTCDate();
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() + a.frequency);
        d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
        return d;
    }

    /** Un intento de cobro de una suscripción. `cuota` repite sobre la misma cuota (reintento). */
    function cobrar({ id, resultado = 'aprobado', fecha, cuota }) {
        const sub = st.subs[id];
        if (!sub) return null;
        const at = fecha ? new Date(fecha) : new Date();
        const ok = resultado === 'aprobado';
        const pay = pagar({
            reference: sub.external_reference, status: ok ? 'approved' : 'rejected', amount: sub.auto_recurring.transaction_amount,
            extra: { operation_type: 'recurring_payment', metadata: { preapproval_id: id }, date_approved: ok ? iso(at) : null, date_created: iso(at) },
        });
        const prev = cuota ? st.invoices[cuota] : null;
        const inv = prev ?? { id: nextId(), type: 'scheduled', preapproval_id: id, reason: sub.reason, currency_id: currency, transaction_amount: sub.auto_recurring.transaction_amount, debit_date: iso(at), date_created: iso(at), retry_attempt: 0 };
        Object.assign(inv, { status: resultado === 'reintento' ? 'recycling' : 'processed', retry_attempt: inv.retry_attempt + 1, last_modified: iso(at), payment: { id: pay.id, status: pay.status, status_detail: pay.status_detail } });
        st.invoices[inv.id] = inv;
        if (ok) {
            sub.summarized.charged_quantity += 1;
            sub.summarized.charged_amount += inv.transaction_amount;
            sub.summarized.last_charged_date = iso(at);
            sub.summarized.last_charged_amount = inv.transaction_amount;
            sub.next_payment_date = iso(sumar(sub, inv.debit_date));
        }
        return { payment: pay, invoice: inv };
    }

    const bad = (message, status = 400) => ({ status, body: { message, error: 'bad_request', status, cause: [] } });
    const ok = (body, status = 200) => ({ status, body });
    const paged = (rows, q, max = 50) => {
        const limit = Math.min(max, Number(q.get('limit') ?? 30));
        const offset = Number(q.get('offset') ?? 0);
        return ok({ paging: { total: rows.length, limit, offset }, results: rows.slice(offset, offset + limit) });
    };

    function api(method, path, q, body, headers) {
        const token = (headers.authorization ?? '').replace(/^Bearer /, '');
        if (!/^(APP_USR|TEST)-/.test(token)) return { status: 401, body: { message: 'invalid access token', error: 'unauthorized', status: 401 } };
        let m;
        if (path === '/users/me') return ok({ id: 1, nickname: 'VENDEDOR DE PRUEBA', email: 'vendedor@testuser.com', site_id: 'MCO', tags: ['test_user'] });

        // ── Pagos de una vez
        if (path === '/checkout/preferences' && method === 'POST') {
            if (!Array.isArray(body.items) || body.items.length === 0) return bad('items needed');
            if (body.items.some((i) => !(i.unit_price > 0))) return bad('unit_price invalid');
            if (body.external_reference && !/^[A-Za-z0-9_-]{1,64}$/.test(body.external_reference)) return bad('external_reference invalid');
            if (body.auto_return && !body.back_urls?.success) return bad('auto_return invalid. back_url.success must be defined');
            const id = `1-${randomBytes(8).toString('hex')}`;
            st.prefs[id] = { ...body, id, init_point: `${base}/__sim/checkout/${id}`, sandbox_init_point: `${base}/__sim/checkout/${id}`, date_created: iso() };
            return ok(st.prefs[id], 201);
        }
        if ((m = path.match(/^\/checkout\/preferences\/([^/]+)$/))) {
            const p = st.prefs[m[1]];
            if (!p) return bad('preference not found', 404);
            if (method === 'PUT') Object.assign(p, body);
            return ok(p);
        }
        if (path === '/v1/payments/search') {
            const ref = q.get('external_reference');
            const rows = Object.values(st.payments).filter((p) => !ref || p.external_reference === ref);
            const key = q.get('sort') ?? 'date_created';
            rows.sort((a, b) => String(b[key]).localeCompare(String(a[key])) || b.id - a.id);
            return paged(rows, q);
        }
        if ((m = path.match(/^\/v1\/payments\/(\d+)\/refunds$/)) && method === 'POST') {
            const p = st.payments[m[1]];
            if (!p) return bad('payment not found', 404);
            const key = headers['x-idempotency-key'];
            if (!key) return bad('X-Idempotency-Key required');
            if (st.idem[key]) return ok(st.idem[key], 201);
            const left = p.transaction_amount - p.transaction_amount_refunded;
            const amount = body.amount ?? left;
            if (p.status !== 'approved' || !(amount > 0) || amount > left) return bad('amount invalid for refund');
            p.transaction_amount_refunded += amount;
            if (p.transaction_amount_refunded >= p.transaction_amount) Object.assign(p, { status: 'refunded', status_detail: 'refunded' });
            else p.status_detail = 'partially_refunded';
            p.date_last_updated = iso();
            st.idem[key] = { id: nextId(), payment_id: p.id, amount, status: 'approved' };
            return ok(st.idem[key], 201);
        }
        if ((m = path.match(/^\/v1\/payments\/([^/]+)$/))) {
            const p = st.payments[m[1]];
            if (!p) return { status: 404, body: { message: 'Payment not found', error: 'not_found', status: 404 } };
            if (method === 'PUT' && body.status === 'cancelled') {
                if (!['pending', 'in_process'].includes(p.status)) return bad('payment cannot be cancelled');
                Object.assign(p, { status: 'cancelled', status_detail: 'by_collector', date_last_updated: iso() });
            }
            return ok(p);
        }

        // ── Suscripciones
        if (path === '/preapproval' && method === 'POST') {
            const a = body.auto_recurring ?? {};
            if (!body.payer_email) return bad('payer_email is required');
            if ((body.reason ?? '').length > 60 || !body.reason) return bad('Invalid value for reason');
            if (body.external_reference && (body.external_reference.length > 255 || EMAIL.test(body.external_reference))) return bad('invalid_field_content');
            if (a.currency_id !== currency) return bad('Invalid field -> auto_recurring.currency_id');
            if (!['days', 'months'].includes(a.frequency_type)) return bad('Invalid value for frequency type, valid ones are [days, months]');
            if (body.status === 'pending' && body.card_token_id) return bad("You can't create a preapproval with payment_method in status pending");
            if (body.status === 'authorized' && !body.card_token_id) return bad('card_token_id is required');
            if (a.start_date && new Date(a.start_date) < new Date()) return bad('Invalid value for auto_recurring.start_date, cannot be a past date');
            if (a.start_date && new Date(a.start_date).getTime() > Date.now() + 731 * DAY) return bad('Invalid value for auto_recurring.start_date, cannot be more than 2 years ahead');
            if (a.repetitions !== undefined && !(a.repetitions >= 1 && a.repetitions <= 99)) return bad('Invalid value for auto_recurring.repetitions');
            if (a.billing_day !== undefined && (a.frequency !== 1 || a.frequency_type !== 'months')) return bad('Only monthly frequencies are able to receive billing day or proportional');
            const id = `2c93${randomBytes(14).toString('hex')}`;
            st.subs[id] = {
                id, version: 0, status: body.status ?? 'pending', reason: body.reason, external_reference: body.external_reference ?? null, payer_id: nextId(), payer_email: body.payer_email,
                back_url: body.back_url, init_point: `${base}/__sim/suscripcion/${id}`, auto_recurring: { ...a }, date_created: iso(), last_modified: iso(), next_payment_date: a.start_date ?? null,
                summarized: { quotas: a.repetitions ?? null, charged_quantity: 0, charged_amount: 0, last_charged_date: null, last_charged_amount: null, semaphore: null },
            };
            return ok(st.subs[id], 201);
        }
        if (path === '/preapproval/search') {
            const mail = q.get('payer_email');
            const status = q.get('status')?.split(',');
            const rows = Object.values(st.subs).filter((s) => (!mail || s.payer_email === mail) && (!status || status.includes(s.status)));
            // La búsqueda real NO trae el correo: trae nombre y apellido.
            return paged(rows.map(({ payer_email: _e, ...s }) => ({ ...s, payer_first_name: 'Ana', payer_last_name: 'Prueba' })), q);
        }
        if ((m = path.match(/^\/preapproval\/([^/]+)$/))) {
            const s = st.subs[m[1]];
            if (!s) return { status: 404, body: { message: `Preapproval with id ${m[1]} does not exist`, error: 'not_found', status: 404 } };
            if (method === 'PUT') {
                if (s.status === 'cancelled') return bad('You can not modify a cancelled preapproval.');
                if (body.status === 'authorized' && s.status === 'pending') return bad('You cannot authorize a preapproval, only the payer can');
                if (body.auto_recurring?.transaction_amount !== undefined) {
                    if (s.status === 'paused') return bad('You can not modify a paused preapproval.');
                    s.auto_recurring.transaction_amount = body.auto_recurring.transaction_amount;
                }
                if (body.status) s.status = body.status;
                s.version += 1;
                s.last_modified = iso();
            }
            return ok(s);
        }
        if (path === '/authorized_payments/search') {
            const id = q.get('preapproval_id');
            return paged(Object.values(st.invoices).filter((i) => !id || i.preapproval_id === id), q);
        }
        if ((m = path.match(/^\/authorized_payments\/([^/]+)$/))) return st.invoices[m[1]] ? ok(st.invoices[m[1]]) : bad('not found', 404);
        return bad('not found', 404);
    }

    async function control(path, body) {
        if (path === '/__sim/pagar') {
            const p = pagar(body);
            return { payment: p, aviso: await avisar('payment', p.id) };
        }
        if (path === '/__sim/autorizar') {
            const s = st.subs[body.id];
            Object.assign(s, { status: 'authorized', last_modified: iso(), payment_method_id: 'visa' });
            s.auto_recurring.start_date ??= iso();
            return { subscription: s, aviso: await avisar('subscription_preapproval', s.id) };
        }
        if (path === '/__sim/cobrar') {
            const r = cobrar(body);
            // El mismo cobro llega por dos avisos, como en la vida real.
            return { ...r, avisos: [await avisar('subscription_authorized_payment', r.invoice.id), await avisar('payment', r.payment.id)] };
        }
        if (path === '/__sim/estado') {
            const { id, ...rest } = body;
            Object.assign(st.subs[id], rest);
            return { subscription: st.subs[id], aviso: await avisar('subscription_preapproval', id) };
        }
        if (path === '/__sim/falla') {
            st.failures.push({ path: body.path, status: body.status, left: body.veces ?? 1, conPagina: body.conPagina ?? false });
            return {};
        }
        if (path === '/__sim/avisar') return { aviso: await avisar(body.type, body.id, body.firma) };
        return st;
    }

    const page = (title, detail, buttons) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<body style="font:16px system-ui;max-width:26rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.2rem">${title} (simulado)</h1><p>${detail}</p>
${buttons.map(([t, v]) => `<form method="post"><button name="accion" value="${v}" style="width:100%;padding:.8rem;margin:.3rem 0">${t}</button></form>`).join('')}`;
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

    const server = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://x');
        let raw = '';
        for await (const c of req) raw += c;
        const send = (status, body) => {
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify(body));
        };
        try {
            // Páginas donde «paga» o «autoriza» una persona.
            const page1 = u.pathname.match(/^\/__sim\/(checkout|suscripcion)\/(.+)$/);
            if (page1) {
                const isSub = page1[1] === 'suscripcion';
                const item = isSub ? st.subs[page1[2]] : st.prefs[page1[2]];
                if (!item) return send(404, {});
                if (req.method === 'POST') {
                    const action = new URLSearchParams(raw).get('accion');
                    if (isSub && action === 'approved') await control('/__sim/autorizar', { id: item.id });
                    if (!isSub) await control('/__sim/pagar', { reference: item.external_reference, status: action });
                    const back = isSub ? item.back_url : item.back_urls?.success;
                    if (!back) return send(200, { listo: true });
                    res.writeHead(303, { location: back });
                    return res.end();
                }
                res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
                const amount = isSub ? item.auto_recurring.transaction_amount : item.items[0].unit_price * item.items[0].quantity;
                return res.end(page(isSub ? 'Autorizar suscripción' : 'Pagar', `${esc(isSub ? item.reason : item.items[0].title)} · ${amount} ${currency}`,
                    isSub ? [['Autorizar con mi tarjeta', 'approved'], ['Volver sin autorizar', 'volver']] : [['Pagar', 'approved'], ['Que la rechace', 'rejected'], ['Dejar pendiente (efectivo)', 'pending']]));
            }
            const body = raw ? JSON.parse(raw) : {};
            if (u.pathname.startsWith('/__sim/')) return send(200, await control(u.pathname, body));
            st.calls.push({ method: req.method, path: u.pathname, query: u.search, body, idempotencyKey: req.headers['x-idempotency-key'] ?? null });
            const f = st.failures.find((x) => x.left > 0 && u.pathname.startsWith(x.path) && (!x.conPagina || u.searchParams.has('limit')));
            if (f) {
                f.left -= 1;
                return send(f.status, { message: 'falla pedida', status: f.status });
            }
            const r = api(req.method, u.pathname, u.searchParams, body, req.headers);
            send(r.status, r.body);
        } catch (err) {
            send(500, { message: err instanceof Error ? err.message : String(err) });
        }
    });
    await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    return {
        url: base,
        state: st,
        pagar,
        cobrar,
        avisar,
        control,
        setWebhook: (u, s) => { webhook = u; secret = s; },
        cerrar: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
    const sim = await crearSimulador({ port: Number(arg('puerto') ?? 4899), webhook: arg('webhook') ?? null, secret: arg('secreto') ?? null, currency: arg('moneda') ?? 'COP' });
    console.log(`Mercado Pago simulado en ${sim.url} · cualquier token APP_USR-… o TEST-… sirve`);
}
