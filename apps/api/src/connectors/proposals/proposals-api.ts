import { PROPOSALS_API_PREFIX } from '@imagina-base/shared';
import { IntegrationInputError } from '../integration-errors';
import type { IntegrationCreds, IntegrationRequest, IntegrationValues } from '../integration-calls';
import { wpHeaders, wpUrl } from '../wordpress/wp-api';

/**
 * v0.1.512 (ADR-S120) — Los pedidos a Proposals (plugin de WordPress).
 *
 * Todo va a la API del panel (`/wp-json/imagina-proposals/v1/…`) con la
 * contraseña de aplicación del usuario conectado (Basic): las claves de API
 * del plugin sólo leen. El armado es puro (se prueba sin red); el paso previo
 * de «Crear una propuesta» —buscar o crear el contacto— lo corre
 * `integration-prepare.ts`.
 */

/** Lugar del id del contacto en el cuerpo de «usar plantilla», hasta que el paso previo lo sabe. */
export const PROPOSALS_CONTACT_PLACEHOLDER = '"__imagina_contact_id__"';

function route(path: string): string {
    return `${PROPOSALS_API_PREFIX}${path}`;
}

function positiveId(raw: string | undefined, what: string): number {
    const n = Number((raw ?? '').trim());
    if (!Number.isInteger(n) || n <= 0) throw new IntegrationInputError(`${what}: tiene que ser un número (el id en Proposals).`);
    return n;
}

function emailOf(raw: string | undefined): string {
    const email = (raw ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new IntegrationInputError(`«${raw ?? ''}» no es un correo válido: Proposals identifica al cliente por su correo.`);
    }
    return email;
}

function compact(obj: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) continue;
        out[k] = typeof v === 'string' ? v.trim() : v;
    }
    return out;
}

/** El pedido final de cada acción. `create_proposal` sale con el contacto por completar. */
export function buildProposalsRequest(actionKey: string, compiled: IntegrationValues, creds: IntegrationCreds): IntegrationRequest {
    const v = compiled.values;
    switch (actionKey) {
        case 'create_proposal': {
            const template = positiveId(v.template_id, 'La plantilla');
            emailOf(v.contact_email);
            if ((v.contact_first_name ?? '').trim() === '') throw new IntegrationInputError('Falta el nombre del cliente.');
            const expiry = (v.expiry_date ?? '').trim();
            if (expiry !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
                throw new IntegrationInputError(`«${expiry}» no es una fecha AAAA-MM-DD para el vencimiento.`);
            }
            const currency = (v.currency ?? '').trim().toUpperCase();
            if (currency !== '' && !/^[A-Z]{3}$/.test(currency)) {
                throw new IntegrationInputError(`«${v.currency}» no es un código de moneda de 3 letras (COP, USD, MXN…).`);
            }
            const body = JSON.stringify(
                compact({ subject: v.subject, contact_id: '__imagina_contact_id__', currency, expiry_date: expiry }),
            );
            return {
                url: wpUrl(creds, route(`/templates/${template}/use`)),
                method: 'POST',
                headers: wpHeaders(creds, true),
                body,
            };
        }
        case 'send_proposal': {
            const id = positiveId(v.proposal_id, 'El ID de la propuesta');
            const channel = (v.channel ?? '').trim() || 'email';
            if (channel !== 'email' && channel !== 'link') throw new IntegrationInputError('«Cómo se envía» tiene que ser por correo o sólo el enlace.');
            return {
                url: wpUrl(creds, route(`/proposals/${id}/send`)),
                method: 'POST',
                headers: wpHeaders(creds, true),
                body: JSON.stringify(compact({ channel, email_subject: v.email_subject, message: v.message })),
            };
        }
        default:
            throw new IntegrationInputError(`Proposals no tiene la acción «${actionKey}».`);
    }
}

/** Buscar el contacto por correo, sólo entre los propios de Proposals. */
export function proposalsContactSearchRequest(creds: IntegrationCreds, email: string): IntegrationRequest {
    return {
        url: wpUrl(creds, route('/contacts/search'), [
            ['q', email],
            ['limit', '20'],
            ['providers[]', 'local'],
        ]),
        method: 'GET',
        headers: wpHeaders(creds),
    };
}

/** Crear el contacto con los datos del registro. */
export function proposalsContactCreateRequest(creds: IntegrationCreds, v: Record<string, string>): IntegrationRequest {
    return {
        url: wpUrl(creds, route('/contacts')),
        method: 'POST',
        headers: wpHeaders(creds, true),
        body: JSON.stringify(
            compact({
                first_name: v.contact_first_name,
                last_name: v.contact_last_name,
                email: emailOf(v.contact_email),
                company: v.contact_company,
                phone: v.contact_phone,
            }),
        ),
    };
}

/** Las plantillas, para elegir una en el editor. */
export function proposalsTemplatesRequest(creds: IntegrationCreds): IntegrationRequest {
    return { url: wpUrl(creds, route('/templates')), method: 'GET', headers: wpHeaders(creds) };
}

/** Pone el id del contacto en el cuerpo de «usar plantilla». */
export function withProposalContact(req: IntegrationRequest, contactId: number): IntegrationRequest {
    return { ...req, body: (req.body ?? '').replace(PROPOSALS_CONTACT_PLACEHOLDER, String(contactId)) };
}

interface WpErrorBody {
    code?: string;
    message?: string;
    data?: { status?: number; errors?: Record<string, unknown>; report?: { errors?: unknown[] } };
}

function parse(body: string): WpErrorBody | null {
    try {
        const v = JSON.parse(body) as unknown;
        return v && typeof v === 'object' ? (v as WpErrorBody) : null;
    } catch {
        return null;
    }
}

function fieldErrors(errors: Record<string, unknown> | undefined): string {
    if (!errors) return '';
    const parts = Object.entries(errors)
        .map(([k, msg]) => `${k}: ${Array.isArray(msg) ? msg.join(', ') : String(msg)}`)
        .slice(0, 5);
    return parts.length > 0 ? ` (${parts.join('; ')})` : '';
}

/**
 * La respuesta de Proposals en palabras, o `null` si salió bien.
 * `actionKey` distingue lo que se estaba haciendo (crear, enviar, buscar el
 * contacto o leer las plantillas).
 */
export function checkProposalsResponse(status: number, body: string, actionKey = ''): string | null {
    if (status >= 200 && status < 300) return null;
    const json = parse(body);
    const code = json?.code ?? '';
    const said = json?.message ? ` Dijo: «${String(json.message).slice(0, 240)}».` : '';
    if (status === 401 || code === 'incorrect_password' || code === 'invalid_username' || code === 'rest_not_logged_in') {
        return 'Proposals no aceptó el usuario o la contraseña de aplicación. Revísalos en Ajustes → Integraciones (la contraseña de aplicación no es la de entrar a WordPress, y el sitio tiene que usar HTTPS).';
    }
    if (code === 'rest_no_route' || (status === 404 && code === '')) {
        return 'Ese sitio no tiene Proposals activo (o es una versión sin esta función). Revisa que el plugin esté instalado y activado.';
    }
    if (status === 403 || code === 'rest_forbidden') {
        const what =
            actionKey === 'send_proposal'
                ? 'enviar propuestas'
                : actionKey === 'contact'
                  ? 'crear o buscar contactos'
                  : actionKey === 'templates'
                    ? 'ver las plantillas'
                    : actionKey === 'webhooks'
                      ? 'registrar avisos (webhooks: permiso «Administrar webhooks»)'
                    : 'crear propuestas';
        return `El usuario conectado no tiene permiso para ${what} en Proposals. Dale ese permiso a su rol (Proposals → Configuración → Permisos).${said}`;
    }
    if (code === 'not_found' || status === 404) {
        return actionKey === 'send_proposal'
            ? 'No existe esa propuesta en Proposals (o el usuario conectado no puede verla).'
            : 'No existe esa plantilla en Proposals: elígela de nuevo en la automatización.';
    }
    if (code === 'duplicate_email') {
        return 'Ese correo ya es un contacto en Proposals, pero el usuario conectado no puede verlo. Dale el permiso de administrar contactos a su rol.';
    }
    if (code === 'pre_flight_failed') {
        return 'La propuesta tiene cosas por completar antes de enviarse (por ejemplo los textos «[…]» de la plantilla). Ábrela en Proposals, complétala y envíala desde ahí, o usa una plantilla sin textos por completar.';
    }
    if (code === 'approval_required') {
        return 'Esa propuesta necesita aprobación antes de enviarse (reglas de aprobación de Proposals). Quedó esperando: apruébala allá.';
    }
    if (code === 'proposal_expired') return 'La propuesta ya venció: extiende el vencimiento en Proposals antes de enviarla.';
    if (code === 'no_recipient') return 'La propuesta no tiene a quién enviarse: el contacto no tiene correo.';
    if (code === 'link_locked') return 'El enlace público de esa propuesta está cerrado en Proposals.';
    if (code === 'invalid_input' || status === 422) {
        return `Proposals no aceptó los datos${fieldErrors(json?.data?.errors)}.${said}`;
    }
    if (status === 409) return `Proposals no dejó hacerlo ahora.${said}`;
    if (status >= 500) return `Proposals respondió con un error del sitio (HTTP ${status}). Prueba de nuevo en un rato.`;
    return `Proposals respondió HTTP ${status}.${said}`;
}

/**
 * v0.1.513 — Registrar los avisos en Proposals (`POST /webhooks`, permiso
 * `imp_manage_webhooks`). El secreto lo ponemos NOSOTROS (el plugin lo acepta),
 * así no dependemos de leerlo de la respuesta: con él se verifica
 * `X-Imp-Signature` de cada aviso.
 */
export function proposalsWebhookCreateRequest(creds: IntegrationCreds, targetUrl: string, name: string, events: readonly string[], secret: string): IntegrationRequest {
    return {
        url: wpUrl(creds, route('/webhooks')),
        method: 'POST',
        headers: wpHeaders(creds, true),
        body: JSON.stringify({ name: name.slice(0, 120), target_url: targetUrl, events, secret, transport: 'generic' }),
    };
}

export function proposalsWebhookDeleteRequest(creds: IntegrationCreds, id: number): IntegrationRequest {
    return { url: wpUrl(creds, route(`/webhooks/${id}`)), method: 'DELETE', headers: wpHeaders(creds) };
}
