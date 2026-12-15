/**
 * v0.1.504 (E8) — Recetas de automatización de un clic, como las de ClickUp
 * («Asignación automática», «Seguimiento automático»…): se arman con los
 * campos de la lista y se activan sin abrir el editor (quedan editables). Las
 * que necesitan una elección (a quién repartir) se crean apagadas y abren el
 * editor.
 *
 * Puro y sin zod: lo usan la pantalla de Automatizaciones y sus pruebas.
 */
import { finishedStatusValues, pickDueField, pickStatusField } from './notifications';

interface FieldLike {
    id: number;
    slug: string;
    label: string;
    type: string;
    config?: unknown;
}

export interface AutomationRecipe {
    key: string;
    title: string;
    description: string;
    /** true = se activa tal cual; false = se crea apagada y se abre el editor para completarla. */
    ready: boolean;
    automation: {
        name: string;
        trigger_type: string;
        trigger_config: Record<string, unknown>;
        actions: Array<{ type: string; config: Record<string, unknown>; condition?: Array<{ field: string; op: string; value?: unknown }> | null }>;
        is_active: boolean;
    };
}

/** El campo Persona que hace de responsable: el que lo dice en el nombre, o el primero. */
function pickPersonField<F extends FieldLike>(fields: readonly F[]): F | null {
    const people = fields.filter((f) => f.type === 'user');
    return people.find((f) => /(respons|asignad|encargad|due[ñn]o|owner|assignee|vendedor|agente)/i.test(`${f.slug} ${f.label}`)) ?? people[0] ?? null;
}

export function automationRecipes(fields: readonly FieldLike[]): AutomationRecipe[] {
    const person = pickPersonField(fields);
    const due = pickDueField(fields);
    const status = pickStatusField(fields);
    const finished = status ? finishedStatusValues(status) : [];
    // Lo terminado no necesita avisos: la condición va en la acción.
    const notFinished = status && finished.length > 0 ? [{ field: status.slug, op: 'nin', value: finished }] : null;
    const notify = (title: string, message: string): { type: string; config: Record<string, unknown> } => ({
        type: 'notify_in_app',
        config: { title, message, person_field_ids: [person!.id] },
    });
    const out: AutomationRecipe[] = [];
    if (person) {
        out.push({
            key: 'notify-assigned',
            title: `Avisar a quien le asignan un registro`,
            description: `Cuando cambia «${person.label}», la persona nueva recibe un aviso.`,
            ready: true,
            automation: {
                name: `Avisar al asignar «${person.label}»`,
                trigger_type: 'field_changed',
                trigger_config: { field: person.slug },
                actions: [notify('Te asignaron un registro', 'Ábrelo para ver los detalles.')],
                is_active: true,
            },
        });
    }
    if (person && due) {
        out.push({
            key: 'due-reminder',
            title: `Avisar un día antes de «${due.label}»`,
            description: `Un día antes, «${person.label}» recibe un aviso (salvo que ya esté terminado).`,
            ready: true,
            automation: {
                name: `Recordar un día antes de «${due.label}»`,
                trigger_type: 'due_date_reached',
                trigger_config: { due_field: due.slug, offset_minutes: -1440 },
                actions: [{ ...notify('Vence mañana', `«${due.label}» es mañana.`), condition: notFinished }],
                is_active: true,
            },
        });
    }
    if (person) {
        out.push({
            key: 'comment-notify',
            title: 'Avisar cuando alguien comenta',
            description: `Un comentario nuevo en un registro le llega a «${person.label}».`,
            ready: true,
            automation: {
                name: `Avisar a «${person.label}» de los comentarios`,
                trigger_type: 'comment_added',
                trigger_config: {},
                actions: [notify('Nuevo comentario', 'Alguien comentó en tu registro.')],
                is_active: true,
            },
        });
    }
    if (person && status && finished.length > 0) {
        out.push({
            key: 'finished-notify',
            title: 'Avisar cuando un registro se termina',
            description: `Cuando «${status.label}» pasa a un estado hecho o cerrado, «${person.label}» se entera.`,
            ready: true,
            automation: {
                name: `Avisar al terminar (${status.label})`,
                trigger_type: 'record_matches',
                trigger_config: {
                    match_filter: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: status.id, op: 'in', value: finished }] },
                    match_on_create: false,
                },
                actions: [notify('Se terminó un registro', `Pasó a un estado terminado en «${status.label}».`)],
                is_active: true,
            },
        });
    }
    if (person) {
        out.push({
            key: 'round-robin',
            title: 'Repartir los registros nuevos por turno',
            description: `Cada registro nuevo sin «${person.label}» se asigna a la persona que sigue. Eliges quiénes entran en el turno.`,
            ready: false,
            automation: {
                name: `Repartir por turno («${person.label}»)`,
                trigger_type: 'record_created',
                trigger_config: {},
                actions: [{ type: 'assign_round_robin', config: { person_field_id: person.id, assign_mode: 'round_robin', only_if_empty: true } }],
                is_active: false,
            },
        });
    }
    return out;
}
