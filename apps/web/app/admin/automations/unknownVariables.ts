/**
 * v0.1.520 — Variables sueltas (`{{correo_cliente}}`) que no son un campo de la
 * lista: al correr salen vacías (o el paso falla: «no hay un correo válido») y
 * nadie se entera hasta entonces. Sólo se miran las de UNA palabra (y
 * `before.<campo>`): las demás (`{{cita.inicio}}`, `{{item.monto}}`) dependen
 * del disparador y de los pasos anteriores.
 */
const TAG_RE = /\{\{\s*(?:before\.)?([a-zA-Z0-9_]+)\s*(?:\|[^{}]*)?\}\}/g;

/** Con estos disparadores, una palabra suelta puede ser un dato del aviso que llegó. */
const PAYLOAD_TRIGGERS = new Set(['incoming_webhook', 'whats_event', 'whatsapp_message_received', 'proposal_event']);

export function unknownVariables(text: string, known: Iterable<string>, triggerType: string | undefined): string[] {
    if (!text.includes('{{') || (triggerType !== undefined && PAYLOAD_TRIGGERS.has(triggerType))) return [];
    const ok = new Set(known);
    const out = new Set<string>();
    for (const m of text.matchAll(TAG_RE)) {
        const name = m[1]!;
        if (name !== 'webhook' && !ok.has(name)) out.add(name);
    }
    return [...out];
}
