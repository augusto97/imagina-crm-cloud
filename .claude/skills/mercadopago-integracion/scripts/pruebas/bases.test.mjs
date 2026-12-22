/**
 * Pruebas del guardado sobre bases REALES, con avisos en paralelo. Se saltan si
 * no se indican (nunca usar una base con datos: crean y borran tablas):
 *   PRUEBA_PG_URL=postgres://… [PRUEBA_PG_MODULE=/ruta/a/node_modules/pg]
 *   PRUEBA_MYSQL=host,puerto,usuario,clave,base
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { postgresStore } from '../../assets/node/almacen-postgres.ts';
import * as mpx from '../../assets/node/mercadopago.ts';
import { handleWebhook, reviewDue } from '../../assets/node/servicio.ts';
import { crearSimulador } from '../mp-simulado.mjs';

let sim;
let mp;
before(async () => {
    sim = await crearSimulador();
    mp = new mpx.MercadoPago({ accessToken: 'APP_USR-prueba', baseUrl: sim.url });
});
after(async () => { await sim.cerrar(); });

const PG = process.env.PRUEBA_PG_URL;
test('PostgreSQL: 12 avisos del mismo cobro en paralelo cuentan una vez', { skip: PG ? false : 'sin PRUEBA_PG_URL' }, async () => {
    const pg = (await import(process.env.PRUEBA_PG_MODULE ?? 'pg')).default;
    const pool = new pg.Pool({ connectionString: PG, max: 12 });
    try {
        await pool.query('drop schema if exists mp_prueba cascade; create schema mp_prueba');
        pool.on('connect', (c) => c.query('set search_path to mp_prueba'));
        (await pool.connect()).release(true); // la que se abrió antes de fijar el esquema
        await pool.query(await readFile(new URL('../../assets/sql/postgres.sql', import.meta.url), 'utf8'));
        let now = null;
        const deps = { mp, store: postgresStore(pool), webhookSecret: null, now: () => now ?? new Date() };
        const notice = (type, id) => handleWebhook(deps, { query: { type, 'data.id': String(id) }, headers: {}, body: null });
        const events = async () => (await pool.query('select event from mp_events order by id')).rows.map((r) => r.event);

        await pool.query("insert into mp_charges (customer_id, reference, title, amount, currency) values (1, 'c_1', 'Plan', 50000, 'COP')");
        const a = sim.pagar({ reference: 'c_1', amount: 50_000 });
        await Promise.all(Array.from({ length: 12 }, () => notice('payment', a.id)));
        assert.deepEqual(await events(), ['paid']);
        const twice = sim.pagar({ reference: 'c_1', amount: 50_000 });
        await Promise.all([notice('payment', twice.id), notice('payment', twice.id)]);
        await mp.refund(String(a.id), { idempotencyKey: 'pg1', amount: 1000 });
        await notice('payment', a.id);
        await notice('payment', a.id);
        assert.deepEqual(await events(), ['paid', 'paid_twice', 'partial_refund']);
        await pool.query('delete from mp_events');

        const sub = await mp.createSubscription({ reference: 's_1', title: 'Mensualidad', amount: 30_000, currency: 'COP', frequency: 1, frequencyType: 'months', payerEmail: 'a@b.co', backUrl: 'https://a.co' });
        await pool.query("insert into mp_subscriptions (customer_id, reference, title, payer_email, amount, currency, frequency, frequency_type) values (1, 's_1', 'Mensualidad', 'a@b.co', 30000, 'COP', 1, 'months')");
        await sim.control('/__sim/autorizar', { id: sub.id });
        const { payment, invoice } = await sim.control('/__sim/cobrar', { id: sub.id });
        await pool.query("update mp_subscriptions set mp_id = $1 where reference = 's_1'", [sub.id]);
        const all = await Promise.all([...Array.from({ length: 4 }, () => [notice('payment', payment.id), notice('subscription_authorized_payment', invoice.id), notice('subscription_preapproval', sub.id)]).flat(), reviewDue(deps)]);
        assert.ok(all.slice(0, 12).every((r) => r.status === 200), JSON.stringify(all));
        assert.deepEqual(await events(), ['activated', 'charged']);
        const row = (await pool.query('select * from mp_subscriptions')).rows[0];
        assert.deepEqual([row.status, row.charges_paid, row.mp_id], ['active', 1, sub.id]);
        now = new Date(Date.now() + 60 * 86_400_000);
        await sim.control('/__sim/falla', { path: '/preapproval/', status: 503 });
        assert.deepEqual(await reviewDue(deps), { reviewed: 0, failed: 1 });
        assert.deepEqual((await events()).slice(2), ['expired']);
        assert.equal((await notice('payment', payment.id)).status, 200);
        // Si la base falla, 500: que Mercado Pago lo mande de nuevo.
        await pool.query('alter table mp_subscription_charges rename to otra');
        assert.equal((await notice('payment', payment.id)).status, 500);
    } finally {
        await pool.query('drop schema if exists mp_prueba cascade');
        await pool.end();
    }
});

const MY = process.env.PRUEBA_MYSQL;
const RUNNER = fileURLToPath(new URL('./wordpress.php', import.meta.url));
const wp = (args) => new Promise((resolve, reject) => {
    execFile('php', [RUNNER, sim.url, MY, ...args.map(String)], { timeout: 30_000 }, (err, out, stderr) => (err || stderr ? reject(new Error(`${stderr}${out}`.slice(0, 1500))) : resolve(JSON.parse(out))));
});
test('WordPress/MySQL: lo mismo con 9 procesos de PHP a la vez', { skip: MY ? false : 'sin PRUEBA_MYSQL' }, async () => {
    await wp(['instalar']);
    try {
        await wp(['sql', "insert into wp_mp_charges (customer_id, reference, title, amount, currency) values (1, 'w_1', 'Plan', 50000, 'COP')"]);
        const a = sim.pagar({ reference: 'w_1', amount: 50_000 });
        const rs = await Promise.all(Array.from({ length: 9 }, () => wp(['aviso', 'payment', a.id])));
        assert.deepEqual(rs.map((r) => r.result).sort(), ['aplicado', ...Array(8).fill('sin cambios')]);
        const twice = sim.pagar({ reference: 'w_1', amount: 50_000 });
        await Promise.all([wp(['aviso', 'payment', twice.id]), wp(['aviso', 'payment', twice.id])]);
        await mp.refund(String(a.id), { idempotencyKey: 'my1', amount: 1000 });
        await wp(['aviso', 'payment', a.id]);
        await wp(['aviso', 'payment', a.id]);
        assert.deepEqual((await wp(['eventos'])).events, ['paid', 'paid_twice', 'partial_refund']);
        await wp(['sql', 'delete from wp_mp_events']);

        const sub = await mp.createSubscription({ reference: 'ws_1', title: 'Mensualidad', amount: 30_000, currency: 'COP', frequency: 1, frequencyType: 'months', payerEmail: 'a@b.co', backUrl: 'https://a.co' });
        await wp(['sql', "insert into wp_mp_subscriptions (customer_id, reference, title, payer_email, amount, currency, frequency, frequency_type, created_at) values (1, 'ws_1', 'Mensualidad', 'a@b.co', 30000, 'COP', 1, 'months', utc_timestamp())"]);
        await sim.control('/__sim/autorizar', { id: sub.id });
        const { payment, invoice } = await sim.control('/__sim/cobrar', { id: sub.id });
        const many = await Promise.all([...Array.from({ length: 3 }, () => [wp(['aviso', 'payment', payment.id]), wp(['aviso', 'subscription_authorized_payment', invoice.id]), wp(['aviso', 'subscription_preapproval', sub.id])]).flat()]);
        assert.ok(many.every((r) => r.status === 200), JSON.stringify(many));
        const state = await wp(['eventos']);
        assert.deepEqual(state.events, ['activated', 'charged']);
        assert.deepEqual([state.sub.status, Number(state.sub.charges_paid), state.sub.mp_id], ['active', 1, sub.id]);
        assert.deepEqual(await wp(['revisar', 0]), { reviewed: 1, failed: 0 });
        assert.deepEqual(await wp(['revisar', 0]), { reviewed: 0, failed: 0 });
        await sim.control('/__sim/falla', { path: '/preapproval/', status: 503 });
        assert.deepEqual(await wp(['revisar', 60 * 86400]), { reviewed: 0, failed: 1 });
        assert.deepEqual((await wp(['eventos'])).events.slice(2), ['expired']);
        await wp(['sql', 'rename table wp_mp_subscription_charges to wp_mp_otra']);
        assert.equal((await wp(['aviso', 'payment', payment.id])).status, 500);
        await wp(['sql', 'rename table wp_mp_otra to wp_mp_subscription_charges']);
    } finally {
        await wp(['borrar']);
    }
});
