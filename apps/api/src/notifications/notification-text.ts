import { teamIdsOf, type NotificationKind } from '@imagina-base/shared';
import { escapeHtml } from '../legal/legal-page';

/**
 * v0.1.276 (ADR-S40) — Textos de los avisos y del correo. Puro: se testea sin
 * base ni red. El título se arma AL CREAR el aviso (si después se renombra el
 * registro, el aviso sigue contando lo que pasó).
 */

export interface FieldInfo {
    id: number;
    label: string;
    type: string;
    config?: unknown;
}

const MAX_TITLE = 280;

function quote(title: string): string {
    const t = title.trim() || 'Sin título';
    return `«${t.length > 80 ? `${t.slice(0, 79)}…` : t}»`;
}

function who(actorName: string | null): string {
    return actorName && actorName.trim() ? actorName.trim() : 'Una automatización';
}

export function notificationTitle(
    kind: NotificationKind,
    o: { actorName: string | null; recordTitle: string; source?: 'comment' | 'description' },
): string {
    const rec = quote(o.recordTitle);
    let out: string;
    switch (kind) {
        case 'mention':
            out =
                o.source === 'description'
                    ? `${who(o.actorName)} te mencionó en la descripción de ${rec}`
                    : `${who(o.actorName)} te mencionó en ${rec}`;
            break;
        case 'assigned':
            out = `${who(o.actorName)} te asignó ${rec}`;
            break;
        case 'comment':
            out = `${who(o.actorName)} comentó en ${rec}`;
            break;
        case 'update':
            out = `${who(o.actorName)} cambió ${rec}`;
            break;
        case 'reply':
            out = `${who(o.actorName)} respondió en ${rec}`;
            break;
        case 'reminder':
            out = `Recordatorio: ${rec}`;
            break;
        case 'failure':
            // v0.1.285 — los avisos de falla arman su propio título (no hablan de un registro).
            out = `Algo dejó de funcionar: ${rec}`;
            break;
        case 'consent':
            // Los retiros de autorización arman su propio título (DataConsentService).
            out = `Retiraron una autorización de datos en ${rec}`;
            break;
        case 'approval':
            // C5 — las aprobaciones arman su propio título (approval-text.ts).
            out = `Aprobación de ${rec}`;
            break;
        case 'team_assigned':
            // C1 — el título real lo arma `teamAssignedTitle` (nombra al equipo).
            out = `${who(o.actorName)} asignó ${rec} a tu equipo`;
            break;
        case 'sla':
            // E5 — los avisos del SLA arman su propio título (HelpdeskSlaService).
            out = `SLA de ${rec}`;
            break;
        case 'agent':
            // E6 — las propuestas de los agentes arman su propio título.
            out = `Un agente de IA propone cambios en ${rec}`;
            break;
        case 'subscription':
            // v0.1.367 — las suscripciones arman su propio título (SubscriptionsService).
            out = `La suscripción de ${rec} cambió`;
            break;
        case 'shop':
            // v0.1.412 — los pedidos de la tienda arman su propio título.
            out = `Pedido nuevo: ${rec}`;
            break;
        case 'signature':
            // D6 — las firmas arman su propio título (SignaturesService).
            out = `Firmas de ${rec}`;
            break;
        case 'automation':
            // v0.1.455 — «Avisar en la app»: el título lo arma la automatización.
            out = `Aviso sobre ${rec}`;
            break;
        case 'plan':
            // v0.1.505 — el pedido de mejorar el plan arma su propio título.
            out = `Piden mejorar el plan`;
            break;
        case 'form':
            // v0.1.525 — la respuesta de un formulario arma su propio título.
            out = `Respuesta nueva: ${rec}`;
            break;
        case 'job':
            // v0.1.526 — los trabajos en segundo plano arman su propio título.
            out = `Terminó una tarea`;
            break;
    }
    return out.length > MAX_TITLE ? `${out.slice(0, MAX_TITLE - 1)}…` : out;
}

function optionLabel(field: FieldInfo, value: unknown): string | null {
    const opts = (field.config as { options?: Array<{ value: string; label?: string }> } | undefined)?.options;
    if (!Array.isArray(opts)) return null;
    const hit = opts.find((o) => o.value === value);
    return hit ? hit.label || hit.value : null;
}

/** Un valor como lo LEE una persona (corto; para el extracto del aviso). */
export function displayValue(field: FieldInfo, value: unknown, userNames: Map<number, string>): string {
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return 'vacío';
    switch (field.type) {
        case 'select':
            return optionLabel(field, value) ?? String(value);
        case 'multi_select':
            return Array.isArray(value) ? value.map((v) => optionLabel(field, v) ?? String(v)).join(', ') : String(value);
        case 'checkbox':
            return value === true ? 'Sí' : 'No';
        case 'user':
            return userNames.get(Number(value)) ?? `Usuario #${String(value)}`;
        case 'long_text': {
            const s = String(value).replace(/\s+/g, ' ').trim();
            return s.length > 60 ? `${s.slice(0, 59)}…` : s;
        }
        default: {
            if (typeof value === 'object') return '…';
            const s = String(value);
            return s.length > 60 ? `${s.slice(0, 59)}…` : s;
        }
    }
}

const SHOWN_TYPES = new Set(['select', 'checkbox', 'user', 'date', 'datetime', 'number', 'currency', 'percent', 'rating', 'text', 'email', 'phone']);

/**
 * Qué cambió, en una línea: «Estado: Pendiente → Pagada · Monto». Los tipos
 * cortos muestran antes → después; los largos (textos, documentos) sólo el
 * nombre. Máximo 4 campos.
 */
export function changeSummary(
    fields: readonly FieldInfo[],
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    userNames: Map<number, string>,
): { text: string; fieldIds: number[] } {
    const parts: string[] = [];
    const ids: number[] = [];
    for (const f of fields) {
        const key = `f${f.id}`;
        if (!(key in after) && !(key in before)) continue;
        if (JSON.stringify(before[key] ?? null) === JSON.stringify(after[key] ?? null)) continue;
        ids.push(f.id);
        if (parts.length >= 4) continue;
        if (SHOWN_TYPES.has(f.type)) {
            parts.push(`${f.label}: ${displayValue(f, before[key], userNames)} → ${displayValue(f, after[key], userNames)}`);
        } else {
            parts.push(f.label);
        }
    }
    const extra = ids.length - parts.length;
    return { text: parts.join(' · ') + (extra > 0 ? ` · y ${extra} más` : ''), fieldIds: ids };
}

/** Ids de usuario nuevos en los campos persona (para «te asignó»). */
export function newlyAssigned(
    userFieldIds: readonly number[],
    before: Record<string, unknown>,
    after: Record<string, unknown>,
): number[] {
    const out = new Set<number>();
    for (const id of userFieldIds) {
        const key = `f${id}`;
        if (!(key in after)) continue;
        const now = Number(after[key]);
        if (!Number.isInteger(now) || now <= 0) continue;
        if (Number(before[key]) === now) continue;
        out.add(now);
    }
    return [...out];
}

/**
 * C1 — Equipos que se SUMARON a los campos «Equipo» en este cambio (id de
 * equipo → ids de campo). Un equipo que ya estaba no vuelve a avisar.
 */
export function newlyAssignedTeams(
    teamFieldIds: readonly number[],
    before: Record<string, unknown>,
    after: Record<string, unknown>,
): number[] {
    const out = new Set<number>();
    for (const id of teamFieldIds) {
        const key = `f${id}`;
        if (!(key in after)) continue;
        const had = new Set(teamIdsOf(before[key]));
        for (const t of teamIdsOf(after[key])) if (!had.has(t)) out.add(t);
    }
    return [...out];
}

/** C1 — «Ana asignó «Acme» al equipo «Ventas»». */
export function teamAssignedTitle(actorName: string | null, recordTitle: string, teamName: string): string {
    const out = `${who(actorName)} asignó ${quote(recordTitle)} al equipo «${teamName}»`;
    return out.length > MAX_TITLE ? `${out.slice(0, MAX_TITLE - 1)}…` : out;
}

/** C1 — «Ana mencionó a tu equipo «Ventas» en «Acme»». */
export function teamMentionTitle(actorName: string | null, recordTitle: string, teamName: string, source: 'comment' | 'description'): string {
    const where = source === 'description' ? `la descripción de ${quote(recordTitle)}` : quote(recordTitle);
    const out = `${who(actorName)} mencionó a tu equipo «${teamName}» en ${where}`;
    return out.length > MAX_TITLE ? `${out.slice(0, MAX_TITLE - 1)}…` : out;
}

// ─────────────────────────── Correo ───────────────────────────

export interface MailContent {
    subject: string;
    text: string;
    html: string;
}

function shell(company: string, inner: string, footer: string): string {
    return `<div style="background:#f4f5f7;padding:24px 12px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;border:1px solid #e5e7eb">
<tr><td style="padding:22px 24px 6px;font-size:12px;color:#6b7280">${escapeHtml(company)}</td></tr>
<tr><td style="padding:4px 24px 22px;font-size:15px;line-height:1.55;color:#1f2937">${inner}</td></tr>
</table>
<p style="max-width:560px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#6b7280;text-align:center">${footer}</p>
</div>`;
}

function button(link: string, label: string): string {
    return `<p style="margin:20px 0 4px"><a href="${escapeHtml(link)}" style="background:#0e7490;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;display:inline-block;font-weight:600">${escapeHtml(label)}</a></p>`;
}

/**
 * C5 — Varios botones en una fila (Aprobar / Rechazar / Abrir). Cada uno es un
 * ENLACE A LA APP: ahí la persona confirma con su sesión (un correo reenviado
 * no puede decidir nada por sí solo, y nada se decide en un GET).
 */
export interface MailAction {
    label: string;
    link: string;
    tone?: 'primary' | 'danger' | 'neutral';
}

const ACTION_COLORS: Record<NonNullable<MailAction['tone']>, { bg: string; fg: string; border: string }> = {
    primary: { bg: '#15803d', fg: '#ffffff', border: '#15803d' },
    danger: { bg: '#ffffff', fg: '#b91c1c', border: '#fca5a5' },
    neutral: { bg: '#ffffff', fg: '#374151', border: '#d1d5db' },
};

function actionButtons(actions: readonly MailAction[]): string {
    const cells = actions
        .map((a) => {
            const c = ACTION_COLORS[a.tone ?? 'neutral'];
            return `<a href="${escapeHtml(a.link)}" style="background:${c.bg};color:${c.fg};border:1px solid ${c.border};text-decoration:none;padding:9px 16px;border-radius:6px;display:inline-block;font-weight:600;margin:0 8px 8px 0">${escapeHtml(a.label)}</a>`;
        })
        .join('');
    return `<p style="margin:20px 0 4px">${cells}</p>`;
}

/** Un aviso, en el momento. */
export function notificationEmail(o: {
    company: string;
    title: string;
    body: string;
    link: string;
    settingsLink: string;
    /** Texto del botón (por defecto «Abrir»). */
    cta?: string;
    /** C5 — botones en lugar del único «Abrir» (cada uno lleva a la app). */
    actions?: readonly MailAction[];
}): MailContent {
    const body = o.body.trim();
    const cta = o.cta ?? 'Abrir';
    const actions = o.actions && o.actions.length > 0 ? o.actions : null;
    const inner = `<p style="margin:0 0 10px;font-size:17px;font-weight:600">${escapeHtml(o.title)}</p>
${body ? `<p style="margin:0;padding:10px 12px;background:#f9fafb;border-left:3px solid #d1d5db;border-radius:4px;color:#374151;white-space:pre-wrap">${escapeHtml(body)}</p>` : ''}
${actions ? actionButtons(actions) : button(o.link, cta)}`;
    const footer = `Recibes este correo por tus preferencias de avisos. <a href="${escapeHtml(o.settingsLink)}" style="color:#6b7280">Cambiarlas</a>`;
    const links = actions ? actions.map((a) => `${a.label}: ${a.link}`).join('\n') : `${cta}: ${o.link}`;
    return {
        subject: o.title,
        text: `${o.title}\n\n${body ? `${body}\n\n` : ''}${links}\n\nCambia tus preferencias de avisos: ${o.settingsLink}`,
        html: shell(o.company, inner, footer),
    };
}

export interface DigestItem {
    title: string;
    detail: string;
}

/** El resumen diario. */
export function digestEmail(o: {
    company: string;
    dateLabel: string;
    unread: DigestItem[];
    unreadTotal: number;
    overdue: DigestItem[];
    today: DigestItem[];
    link: string;
    settingsLink: string;
}): MailContent {
    const section = (title: string, items: DigestItem[], more = 0): { html: string; text: string } => {
        if (items.length === 0) return { html: '', text: '' };
        const li = items
            .map(
                (i) =>
                    `<li style="margin:0 0 6px">${escapeHtml(i.title)}${i.detail ? `<br><span style="color:#6b7280;font-size:13px">${escapeHtml(i.detail)}</span>` : ''}</li>`,
            )
            .join('');
        return {
            html: `<p style="margin:18px 0 6px;font-weight:600">${escapeHtml(title)}</p><ul style="margin:0;padding-left:18px">${li}</ul>${more > 0 ? `<p style="margin:6px 0 0;color:#6b7280;font-size:13px">y ${more} más</p>` : ''}`,
            text: `${title}\n${items.map((i) => `- ${i.title}${i.detail ? ` (${i.detail})` : ''}`).join('\n')}${more > 0 ? `\n  y ${more} más` : ''}\n`,
        };
    };
    const a = section('Vencido', o.overdue);
    const b = section('Vence hoy', o.today);
    const c = section('Avisos sin leer', o.unread, Math.max(0, o.unreadTotal - o.unread.length));
    const subject = `Tu resumen de ${o.company} · ${o.dateLabel}`;
    const intro = 'Esto es lo que tienes pendiente hoy.';
    const inner = `<p style="margin:0 0 4px;font-size:17px;font-weight:600">${escapeHtml(`Tu resumen · ${o.dateLabel}`)}</p>
<p style="margin:0;color:#4b5563">${intro}</p>${a.html}${b.html}${c.html}
${button(o.link, 'Ir a Mi trabajo')}`;
    const footer = `Recibes este resumen porque lo activaste. <a href="${escapeHtml(o.settingsLink)}" style="color:#6b7280">Cambiar o apagar</a>`;
    return {
        subject,
        text: `Tu resumen · ${o.dateLabel}\n\n${intro}\n\n${a.text}${b.text}${c.text}\nIr a Mi trabajo: ${o.link}\n\nCambiar o apagar el resumen: ${o.settingsLink}`,
        html: shell(o.company, inner, footer),
    };
}

/**
 * A9 — «Ana te asignó «Revisar contrato» en «Acme»» o, con varios ítems,
 * «Ana te asignó 3 ítems del checklist de «Acme»».
 */
export function checklistAssignedTitle(actorName: string | null, items: ReadonlyArray<{ text: string }>, recordTitle: string): string {
    const rec = quote(recordTitle);
    const out =
        items.length === 1
            ? `${who(actorName)} te asignó ${quote(items[0]!.text)} en ${rec}`
            : `${who(actorName)} te asignó ${items.length} ítems del checklist de ${rec}`;
    return out.length > MAX_TITLE ? `${out.slice(0, MAX_TITLE - 1)}…` : out;
}

/** El extracto: el checklist y, si son varios, los primeros ítems. */
export function checklistAssignedBody(items: ReadonlyArray<{ text: string; checklist: string }>): string {
    const lists = [...new Set(items.map((i) => i.checklist))];
    const head = lists.length === 1 ? `Checklist «${lists[0]}»` : `Checklists ${lists.map((l) => `«${l}»`).join(', ')}`;
    if (items.length === 1) return head;
    const shown = items.slice(0, 5).map((i) => `• ${i.text}`);
    return [head, ...shown, ...(items.length > 5 ? [`… y ${items.length - 5} más`] : [])].join('\n');
}

/** v0.1.507 (C11) — «Ana te asignó un comentario en «Propuesta»». */
export function commentAssignedTitle(actorName: string | null, recordTitle: string): string {
    return `${actorName ?? 'Alguien'} te asignó un comentario en ${quote(recordTitle)}`;
}
