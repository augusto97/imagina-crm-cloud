import { describe, expect, it } from 'vitest';
import type { IntegrationCreds, IntegrationRequest } from '../src/connectors/integration-calls';
import { buildIntegrationRequest, checkIntegrationResponse } from '../src/connectors/integration-calls';
import { IntegrationInputError } from '../src/connectors/integration-errors';
import { prepareIntegrationRequest } from '../src/connectors/integration-prepare';

/**
 * v0.1.512 (ADR-S120) — Proposals: los pedidos a la API del panel del
 * plugin (puros) y el paso previo de «Crear una propuesta» (buscar o crear el
 * contacto) con la red simulada.
 */
const creds = (over: Partial<IntegrationCreds['fields']> = {}): IntegrationCreds => ({
    secret: 'abcd efgh ijkl mnop',
    accessToken: '',
    fields: { site_url: 'https://propuestas.ejemplo.com', user_login: 'integracion', api_style: 'pretty', ...over },
});
const vals = (values: Record<string, string>) => ({ values, lines: {} });
const create = (over: Record<string, string> = {}) =>
    vals({ template_id: '7', subject: 'Plan para Ferretería', contact_email: 'Ana@Ejemplo.com', contact_first_name: 'Ana', contact_last_name: 'Gómez', currency: 'cop', ...over });

describe('Proposals — pedidos', () => {
    it('crear una propuesta: plantilla, asunto y moneda, con el contacto por completar y Basic auth', () => {
        const req = buildIntegrationRequest('imagina_proposals', 'create_proposal', create(), creds());
        expect(req.method).toBe('POST');
        expect(req.url).toBe('https://propuestas.ejemplo.com/wp-json/imagina-proposals/v1/templates/7/use');
        expect(req.headers.authorization).toBe(`Basic ${Buffer.from('integracion:abcd efgh ijkl mnop').toString('base64')}`);
        expect(req.body).toBe('{"subject":"Plan para Ferretería","contact_id":"__imagina_contact_id__","currency":"COP"}');
    });

    it('sin enlaces permanentes usa ?rest_route=', () => {
        const req = buildIntegrationRequest('imagina_proposals', 'send_proposal', vals({ proposal_id: '64' }), creds({ api_style: 'plain' }));
        expect(req.url).toBe('https://propuestas.ejemplo.com/?rest_route=/imagina-proposals/v1/proposals/64/send');
        expect(JSON.parse(req.body!)).toEqual({ channel: 'email' });
    });

    it('enviar sólo el enlace, con asunto y mensaje', () => {
        const req = buildIntegrationRequest('imagina_proposals', 'send_proposal', vals({ proposal_id: '64', channel: 'link', message: 'Hola' }), creds());
        expect(JSON.parse(req.body!)).toEqual({ channel: 'link', message: 'Hola' });
    });

    it('lo que no sirve se dice antes de salir a la red', () => {
        const bad = (values: Record<string, string>, action = 'create_proposal') => () => buildIntegrationRequest('imagina_proposals', action, vals(values), creds());
        expect(bad({ ...create().values, template_id: 'soporte' })).toThrow(IntegrationInputError);
        expect(bad({ ...create().values, contact_email: 'no-es-correo' })).toThrow(/no es un correo/);
        expect(bad({ ...create().values, contact_first_name: '' })).toThrow(/nombre del cliente/);
        expect(bad({ ...create().values, expiry_date: '31/12/2026' })).toThrow(/AAAA-MM-DD/);
        expect(bad({ ...create().values, currency: 'pesos' })).toThrow(/3 letras/);
        expect(bad({ proposal_id: '64', channel: 'fax' }, 'send_proposal')).toThrow(/correo o sólo el enlace/);
        expect(() => buildIntegrationRequest('imagina_proposals', 'create_proposal', create(), creds({ site_url: 'http://inseguro.com' }))).toThrow(/HTTPS/);
    });
});

describe('Proposals — buscar o crear el contacto', () => {
    const fakeNet = (routes: Record<string, { status: number; body: unknown }>) => {
        const calls: IntegrationRequest[] = [];
        const fetch = async (req: IntegrationRequest) => {
            calls.push(req);
            const key = `${req.method} ${req.url.replace('https://propuestas.ejemplo.com/wp-json/imagina-proposals/v1', '').split('?')[0]}`;
            const hit = routes[key];
            if (!hit) throw new Error(`pedido inesperado: ${key}`);
            return { status: hit.status, body: JSON.stringify(hit.body) };
        };
        return { calls, fetch };
    };

    it('si el correo ya es un contacto, usa ese (sin crear otro)', async () => {
        const net = fakeNet({ 'GET /contacts/search': { status: 200, body: { data: [{ id: 41, email: 'ana@ejemplo.com', provider_id: 'local' }] } } });
        const req = await prepareIntegrationRequest('imagina_proposals', 'create_proposal', create(), creds(), { fetch: net.fetch });
        expect(net.calls).toHaveLength(1);
        expect(net.calls[0]!.url).toContain('q=ana%40ejemplo.com');
        expect(net.calls[0]!.url).toContain('providers[]=local');
        expect(JSON.parse(req.body!).contact_id).toBe(41);
    });

    it('si no existe, lo crea con los datos del registro', async () => {
        // Como responde el plugin hasta 2.56: el id local en `external_id`.
        const net = fakeNet({
            'GET /contacts/search': { status: 200, body: { data: [] } },
            'POST /contacts': { status: 201, body: { data: { provider_id: 'local', external_id: '77', email: 'ana@ejemplo.com' } } },
        });
        const req = await prepareIntegrationRequest('imagina_proposals', 'create_proposal', create({ contact_company: 'Ferretería SAS' }), creds(), { fetch: net.fetch });
        expect(JSON.parse(net.calls[1]!.body!)).toEqual({ first_name: 'Ana', last_name: 'Gómez', email: 'ana@ejemplo.com', company: 'Ferretería SAS' });
        expect(JSON.parse(req.body!).contact_id).toBe(77);
    });

    it('sin permiso para contactos lo dice en palabras', async () => {
        const net = fakeNet({ 'GET /contacts/search': { status: 403, body: { code: 'rest_forbidden', message: 'Lo siento' } } });
        await expect(prepareIntegrationRequest('imagina_proposals', 'create_proposal', create(), creds(), { fetch: net.fetch })).rejects.toThrow(
            /no tiene permiso para crear o buscar contactos/,
        );
    });

    it('un correo que existe pero no se ve (409) pide el permiso de administrar contactos', async () => {
        const net = fakeNet({
            'GET /contacts/search': { status: 200, body: { data: [{ id: 5, email: 'a•••@ejemplo.com', provider_id: 'local', masked: true }] } },
            'POST /contacts': { status: 409, body: { code: 'duplicate_email', message: 'Ya existe' } },
        });
        await expect(prepareIntegrationRequest('imagina_proposals', 'create_proposal', create(), creds(), { fetch: net.fetch })).rejects.toThrow(
            /administrar contactos/,
        );
    });

    it('en la simulación («Probar» sin ejecutar) no toca la red', async () => {
        const req = await prepareIntegrationRequest('imagina_proposals', 'create_proposal', create(), creds());
        expect(req.body).toContain('__imagina_contact_id__');
    });
});

describe('Proposals — respuestas en palabras', () => {
    const say = (status: number, body: unknown, action = 'create_proposal') => checkIntegrationResponse('imagina_proposals', status, JSON.stringify(body), action);
    it('bien = sin problema', () => expect(say(201, { data: { id: 1 } })).toBeNull());
    it('credencial', () => expect(say(401, { code: 'incorrect_password' })).toMatch(/contraseña de aplicación/));
    it('plugin apagado', () => expect(say(404, { code: 'rest_no_route' })).toMatch(/no tiene Proposals activo/));
    it('plantilla que ya no está', () => expect(say(404, { code: 'not_found' })).toMatch(/plantilla/));
    it('textos por completar al enviar', () => expect(say(422, { code: 'pre_flight_failed' }, 'send_proposal')).toMatch(/«\[…\]»/));
    it('aprobación', () => expect(say(409, { code: 'approval_required' }, 'send_proposal')).toMatch(/aprobación/));
    it('datos inválidos con el detalle', () =>
        expect(say(422, { code: 'invalid_input', data: { errors: { contact_id: 'no existe' } } })).toMatch(/contact_id: no existe/));
    it('permiso para enviar', () => expect(say(403, { code: 'rest_forbidden' }, 'send_proposal')).toMatch(/enviar propuestas/));
});

describe('v0.1.513 — avisos de vuelta', () => {
    it('la firma X-Imp-Signature es el HMAC del cuerpo crudo', async () => {
        const { proposalsSignatureOk } = await import('../src/proposals/proposals-hooks.service');
        const { createHmac } = await import('node:crypto');
        const raw = '{"event":"proposal.signed","event_id":"e1"}';
        const sig = `sha256=${createHmac('sha256', 'secreto').update(raw).digest('hex')}`;
        expect(proposalsSignatureOk(raw, sig, 'secreto')).toBe(true);
        expect(proposalsSignatureOk(`${raw} `, sig, 'secreto')).toBe(false);
        expect(proposalsSignatureOk(raw, sig, 'otro')).toBe(false);
        expect(proposalsSignatureOk(raw, undefined, 'secreto')).toBe(false);
        expect(proposalsSignatureOk(raw, sig.replace('sha256=', ''), 'secreto')).toBe(false);
        expect(proposalsSignatureOk(raw, sig, '')).toBe(false);
    });

    it('registra el webhook con nuestro secreto y los eventos de propuesta', async () => {
        const { proposalsWebhookCreateRequest, proposalsWebhookDeleteRequest } = await import('../src/connectors/proposals/proposals-api');
        const req = proposalsWebhookCreateRequest(creds(), 'https://base.ejemplo.com/api/v1/public/proposals-hooks/1/2/tok', 'base.ejemplo.com · avisos', ['proposal.signed'], 'sec');
        expect(req.url).toBe('https://propuestas.ejemplo.com/wp-json/imagina-proposals/v1/webhooks');
        expect(JSON.parse(req.body!)).toEqual({ name: 'base.ejemplo.com · avisos', target_url: 'https://base.ejemplo.com/api/v1/public/proposals-hooks/1/2/tok', events: ['proposal.signed'], secret: 'sec', transport: 'generic' });
        expect(proposalsWebhookDeleteRequest(creds(), 9).method).toBe('DELETE');
    });

    it('sin permiso para webhooks lo dice', () => {
        expect(checkIntegrationResponse('imagina_proposals', 403, JSON.stringify({ code: 'rest_forbidden' }), 'webhooks')).toMatch(/Administrar webhooks/);
    });
});
