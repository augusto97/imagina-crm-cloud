/**
 * Pruebas del código de `assets/php`: el cliente contra el simulador y el motor
 * comparado con el de Node, paso por paso, sobre historias al azar. Si los dos
 * lenguajes se separan, falla.
 */
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import * as mpx from '../../assets/node/mercadopago.ts';
import * as subs from '../../assets/node/suscripciones.ts';
import { crearSimulador } from '../mp-simulado.mjs';

const RUNNER = fileURLToPath(new URL('./correr.php', import.meta.url));
const skip = spawnSync('php', ['-v']).status === 0 ? false : 'no hay PHP en esta máquina';
const DAY = 86_400_000;
let sim;

function php(input) {
    return new Promise((resolve, reject) => {
        const child = execFile('php', [RUNNER], { maxBuffer: 32 * 1024 * 1024, timeout: 60_000 }, (err, stdout, stderr) => {
            if (err || stderr) return reject(new Error(`${stderr}\n${stdout}`.slice(0, 2000)));
            resolve(JSON.parse(stdout));
        });
        child.stdin.end(JSON.stringify(input));
    });
}
before(async () => { sim = await crearSimulador(); });
after(async () => { await sim.cerrar(); });

test('el cliente de PHP contra el simulador', { skip }, async () => {
    const out = await php({ caso: 'cliente', url: sim.url });
    assert.deepEqual(out.fallas, []);
    assert.ok(out.pruebas >= 30, `corrió ${out.pruebas}`);
});

/** Un azar repetible: la misma semilla da siempre la misma historia. */
function dice(seed) {
    let x = seed;
    return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
}
const snake = (v) => {
    if (v instanceof Date) return Math.floor(v.getTime() / 1000);
    if (Array.isArray(v)) return v.map(snake);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), snake(x)]));
    return v;
};

test('los dos motores dan el mismo resultado en 300 historias al azar', { skip }, async () => {
    const stories = [];
    const seen = new Set();
    for (let seed = 1; seed <= 300; seed++) {
        const r = dice(seed * 7919);
        const start = Date.UTC(2026, 0, 28 + Math.floor(r() * 4), 15);
        const type = r() < 0.7 ? 'months' : 'days';
        const init = { amount: 1000 + seed, currency: 'COP', frequency: type === 'months' ? 1 + Math.floor(r() * 3) : 15, frequencyType: type, cycles: r() < 0.3 ? 3 : null, graceDays: 5 };
        let state = subs.newSubscriptionState(init);
        const invoices = [];
        const steps = [];
        let status = 'authorized';
        let now = start;
        for (let i = 0; i < 12; i++) {
            now += Math.floor(r() * 20 * DAY);
            const roll = r();
            if (roll < 0.55) {
                const open = invoices.at(-1)?.status === 'recycling' && r() < 0.8 ? invoices.at(-1) : null;
                const ok = r() < 0.6;
                const inv = open ?? { id: seed * 1000 + i, preapproval_id: 'x', transaction_amount: init.amount, currency_id: 'COP', debit_date: new Date(now).toISOString(), retry_attempt: 0 };
                Object.assign(inv, { status: ok ? 'processed' : r() < 0.5 ? 'recycling' : 'processed', retry_attempt: inv.retry_attempt + 1, payment: { id: seed * 100000 + i, status: ok ? 'approved' : 'rejected', status_detail: ok ? 'accredited' : 'cc_rejected_high_risk' } });
                if (!open) invoices.push(inv);
            } else if (roll < 0.62 && invoices.length) invoices[0].payment.status = 'refunded';
            else if (roll < 0.72) { status = status === 'paused' ? 'authorized' : 'paused'; state = { ...state, pausedByUs: r() < 0.5 }; } 
            else if (roll < 0.75) status = 'cancelled';
            const paid = invoices.filter((x) => x.payment.status === 'approved');
            const raw = { id: 'x', status, auto_recurring: { frequency: init.frequency, frequency_type: type, transaction_amount: init.amount, currency_id: 'COP', start_date: new Date(start).toISOString() }, last_modified: r() < 0.5 ? undefined : new Date(Math.floor((now - (r() < 0.2 ? 30 * DAY : 0)) / 1000) * 1000).toISOString(), summarized: { charged_quantity: paid.length, last_charged_date: paid.at(-1)?.debit_date ?? null, last_charged_amount: init.amount } };
            const mode = r();
            const step = { now: Math.floor(now / 1000), pausedByUs: state.pausedByUs, raw: mode < 0.1 ? null : structuredClone(raw), invoices: mode < 0.2 ? null : structuredClone(invoices) };
            const at = new Date(step.now * 1000);
            const reading = step.raw ? { subscription: mpx.parseSubscription(step.raw), invoices: step.invoices?.map(mpx.parseInvoice) ?? null } : null;
            const change = subs.reconcile(state, reading, at);
            state = change.state;
            seen.add(state.status);
            step.expected = { state: snake(state), events: change.events.map((e) => [e.event, e.charge?.paymentId ?? null]), access: subs.hasAccess(state, at), review: subs.reviewEvery(state, new Date(start), at) };
            if (step.expected.review !== null) step.expected.review /= 1000;
            steps.push(step);
        }
        stories.push({ init: snake(init), start: start / 1000, steps });
    }
    assert.equal(seen.size, 8, `las historias tienen que pasar por todos los estados: ${[...seen]}`);
    const out = await php({ caso: 'motor', stories });
    assert.deepEqual(out.fallas, []);
    assert.equal(out.pruebas, 3600);
});
