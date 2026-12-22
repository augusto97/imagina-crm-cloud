#!/usr/bin/env node
/**
 * verificar-cuenta.mjs — ¿Este Access Token sirve para lo que quiero hacer?
 *
 *   MP_ACCESS_TOKEN=… node verificar-cuenta.mjs [--suscripcion <id>]
 *
 * SÓLO LEE: no crea, no cambia ni cobra nada, y nunca muestra el token ni los
 * datos de los clientes (sólo cantidades y estados). El token va por variable
 * de entorno: como argumento quedaría en el historial de la terminal.
 */
import { MercadoPago } from '../assets/node/mercadopago.ts';

const token = process.env.MP_ACCESS_TOKEN;
if (!token) {
    console.error('Falta MP_ACCESS_TOKEN en el entorno.');
    process.exit(2);
}
const COUNTRY = { MLA: ['Argentina', 'ARS'], MLB: ['Brasil', 'BRL'], MLC: ['Chile', 'CLP'], MCO: ['Colombia', 'COP'], MLM: ['México', 'MXN'], MPE: ['Perú', 'PEN'], MLU: ['Uruguay', 'UYU'] };
const mp = new MercadoPago({ accessToken: token, baseUrl: process.env.MP_BASE_URL });
let failed = 0;
async function check(name, fn) {
    try {
        console.log(`✓ ${name}: ${await fn()}`);
    } catch (err) {
        failed += 1;
        console.log(`✗ ${name}: ${err.message}`);
    }
}
const count = (rows, key) => Object.entries(rows.reduce((a, r) => ({ ...a, [r[key]]: (a[r[key]] ?? 0) + 1 }), {})).map(([k, n]) => `${n} ${k}`).join(', ') || 'ninguno';

await check('Cuenta', async () => {
    const a = await mp.account();
    const [country, currency] = COUNTRY[a.country] ?? [a.country, '¿?'];
    const kind = token.startsWith('TEST-') ? 'credencial de PRUEBA (no sirve para suscripciones)' : a.testUser ? 'cuenta de PRUEBA (sirve para probar todo)' : 'cuenta REAL: lo que se cree cobra de verdad';
    return `${a.name} · ${country} · cobra en ${currency} · ${kind}`;
});
await check('Pagos de los últimos 30 días', async () => count(await mp.paymentsUpdated(30, 3), 'state'));
await check('Suscripciones', async () => count(await mp.allSubscriptions(500), 'status'));
const i = process.argv.indexOf('--suscripcion');
if (i > 0) {
    const id = process.argv[i + 1];
    await check('Esa suscripción', async () => {
        const s = await mp.getSubscription(id);
        return `${s.status} · ${s.amount} ${s.currency} cada ${s.frequency} ${s.frequencyType} · próximo cobro ${s.nextPaymentAt?.toISOString().slice(0, 10) ?? '—'} · cobros según su resumen: ${s.summary.charged}`;
    });
    await check('Sus cuotas', async () => {
        const rows = await mp.invoices(id);
        return `${rows.length} (${count(rows, 'status')}; pagos: ${count(rows.filter((r) => r.paymentState), 'paymentState')})`;
    });
}
process.exit(failed ? 1 : 0);
