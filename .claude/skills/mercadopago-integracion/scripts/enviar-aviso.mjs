#!/usr/bin/env node
/**
 * enviar-aviso.mjs — Le manda a TU webhook un aviso firmado como los de Mercado
 * Pago, para probar la ruta, la firma y la respuesta sin esperar un pago.
 *
 *   MP_WEBHOOK_SECRET=… node enviar-aviso.mjs https://mi-app.com/webhooks/mercadopago [payment|subscription_preapproval|subscription_authorized_payment] [id]
 *
 * Con un id inventado (el predeterminado) la app tiene que contestar 200 sin
 * hacer nada. Manda además uno con la firma mala, que no debe hacer nada.
 */
import { createHmac, randomUUID } from 'node:crypto';

const [target, topic = 'payment', id = '12345'] = process.argv.slice(2);
if (!target) {
    console.error('Uso: MP_WEBHOOK_SECRET=… node enviar-aviso.mjs <url> [tema] [id]');
    process.exit(2);
}
const secret = process.env.MP_WEBHOOK_SECRET ?? '';
if (!secret) console.log('(sin MP_WEBHOOK_SECRET: la firma no va a coincidir)');

async function send(name, key) {
    const url = new URL(target);
    url.searchParams.set('data.id', id);
    url.searchParams.set('type', topic);
    const ts = String(Date.now());
    const requestId = randomUUID();
    const v1 = createHmac('sha256', key).update(`id:${id.toLowerCase()};request-id:${requestId};ts:${ts};`).digest('hex');
    const started = Date.now();
    try {
        const res = await fetch(url, {
            method: 'POST',
            redirect: 'manual',
            headers: { 'content-type': 'application/json', 'x-request-id': requestId, 'x-signature': `ts=${ts},v1=${v1}` },
            body: JSON.stringify({ id: Date.now(), live_mode: false, type: topic, action: `${topic}.updated`, date_created: new Date().toISOString(), user_id: 1, api_version: 'v1', data: { id } }),
            signal: AbortSignal.timeout(22_000),
        });
        const ms = Date.now() - started;
        const hint = res.status >= 300 && res.status < 400 ? ' ← redirige: Mercado Pago no va a seguirlo; usa la URL final' : res.status === 403 ? ' ← ¿un firewall, Cloudflare o un plugin de seguridad?' : res.status >= 500 ? ' ← Mercado Pago lo reintentaría' : '';
        console.log(`${name}: ${res.status} en ${ms} ms${hint}`);
        return res.status;
    } catch (err) {
        console.log(`${name}: no respondió (${err.name === 'TimeoutError' ? 'más de 22 s' : err.message})`);
        return 0;
    }
}
const good = await send('Firma correcta', secret || 'x');
await send('Firma mala    ', `${secret}-mala`);
process.exit(good === 200 || good === 201 ? 0 : 1);
