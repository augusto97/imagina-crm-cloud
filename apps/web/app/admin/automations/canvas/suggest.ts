import { __, sprintf } from '@/lib/i18n';
import type { ActionSpec } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { fieldOptions } from '../FlowControlParts';

/**
 * v0.1.522 — El siguiente paso más probable, para no empezar de una hoja en
 * blanco. Son reglas a la vista (no gasta IA): sale de lo último que hace el
 * flujo y de los campos que tiene la lista. Sólo propone lo que se puede armar
 * con lo que hay, y siempre al final del flujo principal.
 */
export interface Suggestion {
    id: string;
    text: string;
    steps: ActionSpec[];
}

const MESSAGES = new Set(['send_email', 'connector_action', 'reply_email']);

export function suggestNext(actions: ActionSpec[], triggerType: string, fields: FieldEntity[]): Suggestion | null {
    const title = fields.find((f) => f.is_primary) ?? fields.find((f) => f.type === 'text');
    const email = fields.find((f) => f.type === 'email');
    const person = fields.find((f) => f.type === 'user');
    const status = fields.find((f) => f.type === 'select' && fieldOptions(f).length > 1);
    const name = title ? `{{${title.slug}}}` : '';
    const notify = (text: string): ActionSpec | null =>
        person ? { type: 'notify_in_app', config: { title: `${text}${name ? ` ${name}` : ''}`.trim(), person_field_ids: [person.id] } } : null;
    const last = actions[actions.length - 1];

    if (!last) {
        if (triggerType === 'scheduled' || triggerType === 'incoming_webhook') return null;
        if (triggerType === 'form_submitted' && email) {
            return {
                id: 'thanks',
                text: sprintf(__('Contéstale a quien escribió: un correo a «%s» con las gracias.'), email.label),
                steps: [{ type: 'send_email', config: { to: `{{${email.slug}}}`, subject: __('Recibimos tu mensaje'), body: `${__('Hola')}${name ? ` ${name}` : ''},\n\n${__('Gracias por escribirnos. Te respondemos pronto.')}`, body_mode: 'text' } }],
            };
        }
        const step = notify(__('Revisa'));
        return step && person ? { id: 'notify-first', text: sprintf(__('Avísale en la app a «%s».'), person.label), steps: [step] } : null;
    }
    if (last.disabled) return null;
    if (MESSAGES.has(last.type)) {
        const step = notify(__('Haz seguimiento a'));
        if (!step || !person) return null;
        return {
            id: 'follow-up',
            text: sprintf(__('Espera 2 días y avísale a «%s» para hacer seguimiento.'), person.label),
            steps: [{ type: 'wait', config: { mode: 'duration', amount: 2, unit: 'days' } }, step],
        };
    }
    if (last.type === 'wait' && status) {
        return {
            id: 'check',
            text: sprintf(__('Mira cómo quedó «%s» y sigue por un camino o por el otro.'), status.label),
            steps: [{ type: 'if_else', config: { condition: [{ slug: status.slug, op: 'eq', value: '' }], then_actions: [], else_actions: [] } }],
        };
    }
    if ((last.type === 'update_field' || last.type === 'create_record' || last.type === 'upsert_record') && !actions.some((a) => a.type === 'notify_in_app')) {
        const step = notify(last.type === 'update_field' ? __('Se actualizó') : __('Se creó un registro desde'));
        return step && person ? { id: 'notify-after', text: sprintf(__('Avísale en la app a «%s» que ya quedó.'), person.label), steps: [step] } : null;
    }
    return null;
}
