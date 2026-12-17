/**
 * v0.1.512 (ADR-S120) — Proposals: lo puro que comparten el motor de
 * automatizaciones, el editor y las pruebas.
 *
 * Proposals es un plugin de WordPress (propuestas, contratos, cobros).
 * Se conecta como el sitio WordPress: dirección + usuario + contraseña de
 * aplicación, contra la API del panel `imagina-proposals/v1` (la única que
 * escribe; sus claves de API sólo leen).
 *
 * Dos acciones:
 *  - `create_proposal`: busca el contacto por correo (o lo crea) y crea la
 *    propuesta desde una plantilla. Nace en BORRADOR: si la plantilla tiene
 *    textos «[…]» por completar, alguien la termina en Proposals antes de enviar.
 *  - `send_proposal`: la envía (correo o «sólo enlace»).
 * Las dos pueden guardar en el registro el id, el número, el enlace y el estado
 * (como las reuniones guardan su enlace), y dejan `{{propuesta.*}}` para los
 * pasos siguientes.
 */

export const PROPOSALS_INTEGRATION_KEY = 'imagina_proposals' as const;

/** Ruta base de la API del panel del plugin (se arma con `wpRestUrl`). */
export const PROPOSALS_API_PREFIX = '/imagina-proposals/v1';

export type ProposalActionKind = 'create' | 'send';

export function proposalActionKind(integration: unknown, actionKey: unknown): ProposalActionKind | null {
    if (integration !== PROPOSALS_INTEGRATION_KEY) return null;
    if (actionKey === 'create_proposal') return 'create';
    if (actionKey === 'send_proposal') return 'send';
    return null;
}

/** Dónde guarda la acción lo que devuelve Proposals (claves en la config del paso). */
export const PROPOSAL_SAVE_KEYS = ['save_proposal_id', 'save_proposal_number', 'save_proposal_link', 'save_proposal_status'] as const;
export type ProposalSaveKey = (typeof PROPOSAL_SAVE_KEYS)[number];

export const PROPOSAL_SAVE_FIELD_TYPES: Record<ProposalSaveKey, readonly string[]> = {
    save_proposal_id: ['text', 'number'],
    save_proposal_number: ['text'],
    save_proposal_link: ['url', 'text'],
    // El estado como texto o como una opción (si la lista tiene esas opciones).
    save_proposal_status: ['text', 'select'],
};

/** Los estados de una propuesta, como se ven en Proposals. */
export const PROPOSAL_STATUS_LABELS: Record<string, string> = {
    draft: 'Borrador',
    awaiting_approval: 'Esperando aprobación',
    approved: 'Aprobada',
    sent: 'Enviada',
    viewed: 'Vista',
    revised: 'Revisada',
    accepted: 'Aceptada',
    signed: 'Firmada',
    awaiting_payment_clearance: 'Pago en verificación',
    paid: 'Pagada',
    payment_failed: 'Pago fallido',
    refunded: 'Reembolsada',
    declined: 'Rechazada',
    expired: 'Vencida',
    superseded: 'Reemplazada',
    archived: 'Archivada',
};

export function proposalStatusLabel(status: string): string {
    return PROPOSAL_STATUS_LABELS[status] ?? status;
}

/** Lo que queda de una propuesta para guardar y para `{{propuesta.*}}`. */
export interface ProposalResult {
    id: string;
    numero: string;
    enlace: string;
    /** Para abrirla en el panel de WordPress (completar el borrador). */
    editar: string;
    estado: string;
    estado_texto: string;
    total: string;
    moneda: string;
}

function siteBase(siteUrl: string): string {
    return siteUrl.trim().replace(/\/+$/, '');
}

/** El enlace público de una propuesta (`<sitio>/propuesta/<hash>/`). */
export function proposalPublicUrl(siteUrl: string, hash: string): string {
    return hash ? `${siteBase(siteUrl)}/propuesta/${hash}/` : '';
}

/** El enlace para abrirla en el panel de Proposals. */
export function proposalEditUrl(siteUrl: string, id: string | number): string {
    return `${siteBase(siteUrl)}/wp-admin/admin.php?page=imagina-proposals#/proposals/${id}/edit`;
}

/**
 * Lee la propuesta de la respuesta de `POST /templates/{id}/use` o de
 * `POST /proposals/{id}/send` (las dos: `{ data: <propuesta> }`). `null` si no
 * se entiende.
 */
export function proposalResult(body: string, siteUrl: string): ProposalResult | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return null;
    }
    const data = parsed && typeof parsed === 'object' ? (parsed as { data?: unknown }).data : null;
    if (!data || typeof data !== 'object') return null;
    const p = data as Record<string, unknown>;
    const id = typeof p.id === 'number' || typeof p.id === 'string' ? String(p.id) : '';
    if (id === '') return null;
    const hash = typeof p.hash === 'string' ? p.hash : '';
    const status = typeof p.status === 'string' ? p.status : '';
    const total = typeof p.total === 'number' || typeof p.total === 'string' ? String(p.total) : '';
    return {
        id,
        numero: typeof p.document_number === 'string' ? p.document_number : '',
        enlace: proposalPublicUrl(siteUrl, hash),
        editar: proposalEditUrl(siteUrl, id),
        estado: status,
        estado_texto: proposalStatusLabel(status),
        total,
        moneda: typeof p.currency === 'string' ? p.currency : '',
    };
}

/**
 * El id local de un contacto de Proposals. Las versiones nuevas lo
 * mandan en `id`; las anteriores, sólo en `external_id` (con `provider_id:
 * 'local'`). `null` si es de otra fuente (WooCommerce, un CRM) o no se sabe.
 */
export function proposalContactId(row: Record<string, unknown>): number | null {
    const local = row.provider_id === undefined || row.provider_id === null || row.provider_id === 'local';
    if (!local) return null;
    for (const raw of [row.id, row.external_id]) {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
        if (Number.isInteger(n) && n > 0) return n;
    }
    return null;
}

/** El contacto con ese correo entre los que devuelve `GET /contacts/search` (`{ data: [...] }`). */
export function proposalContactIdByEmail(body: string, email: string): number | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return null;
    }
    const list = parsed && typeof parsed === 'object' ? (parsed as { data?: unknown }).data : null;
    if (!Array.isArray(list)) return null;
    const want = email.trim().toLowerCase();
    for (const c of list) {
        if (!c || typeof c !== 'object') continue;
        const row = c as Record<string, unknown>;
        const mail = typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
        const id = proposalContactId(row);
        if (mail === want && id !== null) return id;
    }
    return null;
}

/** Una plantilla para elegir en el editor (de `GET /templates`). */
export interface ProposalTemplateOption {
    id: number;
    name: string;
    currencies: string[];
    /** Textos «[…]» por completar: la propuesta no se puede enviar sola. */
    placeholder_count: number;
}

export function proposalTemplateOptions(body: string): ProposalTemplateOption[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return [];
    }
    const list = parsed && typeof parsed === 'object' ? (parsed as { data?: unknown }).data : null;
    if (!Array.isArray(list)) return [];
    const out: ProposalTemplateOption[] = [];
    for (const t of list) {
        if (!t || typeof t !== 'object') continue;
        const row = t as Record<string, unknown>;
        const id = typeof row.id === 'number' ? row.id : Number(row.id);
        if (!Number.isInteger(id) || id <= 0) continue;
        const name = typeof row.name === 'string' && row.name.trim() !== '' ? row.name : typeof row.title === 'string' ? row.title : `#${id}`;
        out.push({
            id,
            name,
            currencies: Array.isArray(row.currencies) ? row.currencies.filter((c): c is string => typeof c === 'string') : [],
            placeholder_count: typeof row.placeholder_count === 'number' ? row.placeholder_count : 0,
        });
    }
    return out;
}

// ─────────────── v0.1.513 — Avisos de vuelta (fase 2 de ADR-S120) ───────────────

/**
 * Disparador «Cuando pasa algo en Proposals»: Proposals avisa (webhook firmado
 * que la app registra sola al conectar) y la automatización corre sobre el
 * registro que tiene el id de esa propuesta en el campo elegido.
 */
export const PROPOSAL_EVENT_TRIGGER = 'proposal_event';

export const PROPOSAL_EVENTS = [
    'proposal.sent',
    'proposal.viewed',
    'proposal.accepted',
    'proposal.signed',
    'proposal.declined',
    'proposal.expired',
    'proposal.payment.paid',
] as const;
export type ProposalEvent = (typeof PROPOSAL_EVENTS)[number];

export const PROPOSAL_EVENT_LABELS: Record<ProposalEvent, string> = {
    'proposal.sent': 'Se envió',
    'proposal.viewed': 'El cliente la vio',
    'proposal.accepted': 'El cliente la aceptó',
    'proposal.signed': 'El cliente la firmó',
    'proposal.declined': 'El cliente la rechazó',
    'proposal.expired': 'Venció',
    'proposal.payment.paid': 'Se pagó',
};

export function isProposalEvent(v: unknown): v is ProposalEvent {
    return typeof v === 'string' && (PROPOSAL_EVENTS as readonly string[]).includes(v);
}

export interface ProposalTriggerConfig {
    /** De qué conexión (null = de cualquiera de la empresa). */
    connection_id: number | null;
    /** Qué avisos la disparan (vacío = todos). */
    events: ProposalEvent[];
    /** El campo del registro con el id de la propuesta (lo llenó «Crear una propuesta»). */
    match_field: string;
    /** Opcional: dónde dejar el estado nuevo antes de correr las acciones. */
    status_field: string | null;
}

/** `null` si falta el campo donde buscar el registro (sin él no se sabe a cuál va el aviso). */
export function readProposalTriggerConfig(raw: unknown): ProposalTriggerConfig | null {
    const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const match = typeof c.match_field === 'string' ? c.match_field.trim() : '';
    if (match === '') return null;
    const conn = Number(c.connection_id);
    const events = Array.isArray(c.proposal_events) ? c.proposal_events.filter(isProposalEvent) : [];
    const status = typeof c.status_field === 'string' && c.status_field.trim() !== '' ? c.status_field.trim() : null;
    return { connection_id: Number.isInteger(conn) && conn > 0 ? conn : null, events, match_field: match, status_field: status };
}

/** Lo que llega en un aviso de Proposals, ya leído. */
export interface ProposalEventInfo {
    event: ProposalEvent;
    event_id: string;
    proposal: ProposalResult;
    contact_email: string;
    /** El motivo de un rechazo («» si no lo dijo). */
    reason: string;
}

/**
 * Lee el sobre de un aviso: `{ event, event_id, timestamp, data: { proposal,
 * contact?, extra? } }`. `null` si no es un evento de propuesta que se use aquí
 * (los de cobros, contratos u oportunidades, o la prueba `webhook.test`).
 */
export function proposalEventFromBody(raw: string, siteUrl: string): ProposalEventInfo | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    const env = parsed as Record<string, unknown>;
    if (!isProposalEvent(env.event)) return null;
    const data = env.data && typeof env.data === 'object' ? (env.data as Record<string, unknown>) : {};
    const p = data.proposal && typeof data.proposal === 'object' ? (data.proposal as Record<string, unknown>) : null;
    if (!p) return null;
    const result = proposalResult(JSON.stringify({ data: p }), siteUrl);
    if (!result) return null;
    // El aviso trae la dirección pública ya armada (con el dominio de la marca, si tiene).
    if (typeof p.public_url === 'string' && /^https?:\/\//i.test(p.public_url)) result.enlace = p.public_url;
    const contact = data.contact && typeof data.contact === 'object' ? (data.contact as Record<string, unknown>) : {};
    const extra = data.extra && typeof data.extra === 'object' ? (data.extra as Record<string, unknown>) : {};
    return {
        event: env.event,
        event_id: typeof env.event_id === 'string' ? env.event_id : '',
        proposal: result,
        contact_email: typeof contact.email === 'string' ? contact.email : '',
        reason: typeof extra.reason === 'string' ? extra.reason : '',
    };
}
