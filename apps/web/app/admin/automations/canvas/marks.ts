import { caseBranchIndex, readSwitchConfig, type AutomationTestRunResult, type AutomationTestStep } from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';
import { getTenantTimeZone } from '@/lib/tenantFormat';
import type { ActionLogEntry, ActionSpec, AutomationRunEntity } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { getNode, parsePath } from '../actionsTree';
import type { StepMark } from './pieces';

/**
 * v0.1.522 — Lo que se pinta sobre cada tarjeta del lienzo después de «Probar»
 * o al abrir una corrida del historial: el estado y una frase MUY corta con lo
 * concreto («Fue por «Sí»», «Esperaría 2 días», «Falló: …»). El detalle entero
 * vive en el panel; aquí sólo entra lo que cabe en el renglón de la tarjeta.
 */

export interface FlowMarks {
    /** Por la ruta del paso (`2.then.0`) y `trigger`. */
    marks: Record<string, StepMark>;
    /** En qué orden se pasó (empieza en `trigger`), sin repetir. */
    order: string[];
}

export const TRIGGER = 'trigger';
/** Lo que entra en el renglón de una tarjeta sin cortarse. */
export const MARK_MAX = 34;

type Details = Record<string, unknown>;

const cut = (s: string, max = MARK_MAX): string => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const obj = (v: unknown): Details => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Details) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const size = (v: unknown): number => (Array.isArray(v) ? v.length : Object.keys(obj(v)).length);
/** `Encontró 2 registros en «X». Nota: …` → `Encontró 2 registros en «X»`. */
const firstSentence = (s: string): string => s.replace(/\s+/g, ' ').trim().split(/\.(?:\s|$)/)[0]!.trim();
/** «Fue por «%s»» con un nombre que puede ser largo: se corta el nombre, no la frase. */
function named(format: string, name: string): string {
    const room = MARK_MAX - format.replace('%s', '').length;
    return sprintf(format, cut(name, Math.max(4, room)));
}
const hostOf = (url: string): string => /^https?:\/\/([^/?#:]+)/i.exec(url)?.[1] ?? '';

/** «24 dic, 9:00», en la hora de la empresa. */
function shortInstant(d: Date): string {
    const base: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
    try {
        return new Intl.DateTimeFormat('es', { ...base, timeZone: getTenantTimeZone() ?? undefined }).format(d);
    } catch {
        return new Intl.DateTimeFormat('es', base).format(d);
    }
}

/** «Esperaría 2 días» si es una cantidad redonda; si no, hasta cuándo. */
function waitText(resumeAt: unknown, now: number): { text: string; waits: boolean } {
    const at = typeof resumeAt === 'string' ? Date.parse(resumeAt) : Number.NaN;
    if (Number.isNaN(at)) return { text: __('Esperaría'), waits: true };
    const min = (at - now) / 60_000;
    if (min < 0.5) return { text: __('Seguiría sin esperar'), waits: false };
    // La prueba tarda en volver: hasta dos minutos de diferencia es la misma cantidad.
    const round = (unit: number): number | null => {
        const n = Math.round(min / unit);
        return n >= 1 && Math.abs(min - n * unit) <= Math.min(2, unit / 4) ? n : null;
    };
    const days = round(1440);
    if (days !== null) return { text: sprintf(_n('Esperaría %d día', 'Esperaría %d días', days), days), waits: true };
    const hours = round(60);
    if (hours !== null) return { text: sprintf(_n('Esperaría %d hora', 'Esperaría %d horas', hours), hours), waits: true };
    if (min < 60) {
        const n = Math.max(1, Math.round(min));
        return { text: sprintf(_n('Esperaría %d minuto', 'Esperaría %d minutos', n), n), waits: true };
    }
    return { text: cut(sprintf(__('Esperaría hasta el %s'), shortInstant(new Date(at)))), waits: true };
}

function skipText(action: string, message: string, d: Details): string {
    if (d.disabled === true) return __('Paso apagado');
    if (/^Condición de ejecución/i.test(message)) return __('No cumple la condición');
    if (action === 'stop_unless') return __('No se cumple: termina aquí');
    if (action === 'wait' && /ya no cumplía|no cumple/i.test(message)) return __('Ya no cumplía: terminó aquí');
    return cut(firstSentence(message) || __('Se saltó'));
}

function branchText(d: Details): string | null {
    if (d.branch === 'then') return __('Fue por «Sí»');
    if (d.branch === 'else') return __('Fue por «No»');
    const label = text(d.branch_label);
    return label !== '' ? named(__('Fue por «%s»'), label) : null;
}

const people = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Un paso que en la prueba se haría (o que se hizo de verdad: `ran`). */
function testText(s: AutomationTestStep, now: number): { text: string; status: StepMark['status'] } {
    const d = s.details;
    const ok = (t: string): { text: string; status: StepMark['status'] } => ({ text: cut(t), status: 'ok' });
    switch (s.action) {
        case 'if_else':
        case 'switch':
            return ok(branchText(d) ?? firstSentence(s.message));
        case 'stop_unless':
            return ok(__('Se cumple: sigue'));
        case 'wait': {
            const w = waitText(d.resume_at, now);
            return { text: w.text, status: w.waits ? 'wait' : 'ok' };
        }
        case 'wait_approval':
            return { text: __('Esperaría la aprobación'), status: 'wait' };
        case 'send_email':
            return ok(__('Enviaría el correo'));
        case 'reply_email':
            return ok(__('Respondería el correo'));
        case 'notify_in_app': {
            const who = people(d.recipients);
            if (who.length === 1) return ok(named(__('Avisaría a %s'), who[0]!));
            return ok(who.length === 0 ? __('Avisaría en la app') : sprintf(__('Avisaría a %d personas'), who.length));
        }
        case 'assign_round_robin':
            return ok(text(d.person) !== '' ? named(__('Asignaría a %s'), text(d.person)) : firstSentence(s.message));
        case 'update_field': {
            const changes = Array.isArray(d.changes) ? (d.changes as Array<{ label?: unknown }>) : null;
            if (changes === null) return ok(firstSentence(s.message));
            if (changes.length === 0) return ok(__('No cambiaría nada'));
            if (changes.length === 1) return ok(named(__('Cambiaría «%s»'), String(changes[0]!.label ?? '')));
            return ok(sprintf(__('Cambiaría %d campos'), changes.length));
        }
        case 'create_record':
            return ok(text(d.list) !== '' ? named(__('Crearía uno en «%s»'), text(d.list)) : __('Crearía el registro'));
        case 'copy_record':
            return ok(text(d.list) !== '' ? named(__('Copiaría a «%s»'), text(d.list)) : __('Copiaría el registro'));
        case 'upsert_record':
            if (d.action === 'create') return ok(__('Crearía un registro nuevo'));
            if (d.action === 'unchanged') return ok(__('Ya tenía esos valores'));
            return ok(num(d.record_id) !== null ? sprintf(__('Actualizaría el #%d'), num(d.record_id)!) : __('Actualizaría el registro'));
        case 'find_records': {
            const n = num(d.count) ?? 0;
            return ok(n === 0 ? __('No encontró registros') : sprintf(_n('Encontró %d registro', 'Encontró %d registros', n), n));
        }
        case 'for_each_linked': {
            const n = num(d.total) ?? 0;
            return ok(n === 0 ? __('Sin registros vinculados') : sprintf(_n('Repetiría con %d registro', 'Repetiría con %d registros', n), n));
        }
        case 'create_subtasks_from_template': {
            const n = size(d.subtasks);
            return ok(sprintf(_n('Crearía %d subtarea', 'Crearía %d subtareas', n), n));
        }
        case 'bulk_edit': {
            const n = num(d.count);
            return ok(n === null ? __('Editaría en lote') : sprintf(_n('Editaría %d registro', 'Editaría %d registros', n), n));
        }
        case 'add_comment':
            return ok(__('Agregaría el comentario'));
        case 'request_approval':
            return ok(__('Pediría la aprobación'));
        case 'request_signature': {
            const n = num(d.signers) ?? 1;
            return ok(n > 1 ? sprintf(__('Pediría %d firmas'), n) : __('Pediría la firma'));
        }
        case 'generate_pdf':
            return ok(__('Generaría el PDF'));
        case 'ask_agent':
            return ok(text(d.agent) !== '' ? named(__('Le pediría a «%s»'), text(d.agent)) : __('Le pediría al agente'));
        case 'ask_ai': {
            if (s.status !== 'ran') return ok(__('Le preguntaría a la IA'));
            const answer = text(d.value) || text(d.answer);
            return ok(answer === '' ? __('La IA respondió') : named(__('Respondió «%s»'), answer));
        }
        case 'call_webhook':
        case 'connector_action': {
            const code = num(obj(d.response).status);
            if (s.status === 'ran') return ok(code !== null ? sprintf(__('Respondió %d'), code) : __('Se hizo de verdad'));
            if (s.action === 'call_webhook') {
                const host = hostOf(text(obj(d.request).url));
                return ok(host !== '' ? named(__('Llamaría a %s'), host) : __('Haría la llamada'));
            }
            // `Ventas → Enviar mensaje (sin ejecutar).` → «Haría «Enviar mensaje»».
            const label = /→\s*(.+?)\s*\(sin ejecutar\)/i.exec(s.message)?.[1];
            return ok(label ? named(__('Haría «%s»'), label) : firstSentence(s.message));
        }
        default:
            return ok(firstSentence(s.message) || __('Se haría'));
    }
}

function markOfTestStep(s: AutomationTestStep, now: number): StepMark {
    const d = s.details;
    if (s.status === 'skipped') return { status: 'skip', text: skipText(s.action, s.message, d) };
    if (s.status === 'failed') {
        const real = d.response !== undefined;
        return { status: 'bad', text: cut(`${real ? __('Falló:') : __('Fallaría:')} ${firstSentence(s.message)}`) };
    }
    return testText(s, now);
}

/** Por qué camino siguió un paso que decide, que repite o que falló con «Si falla». */
function branchTaken(action: string, status: string, d: Details): string | undefined {
    if (status === 'failed') return d.handled === 'steps' ? 'fail' : undefined;
    if (status === 'skipped') return undefined;
    if (action === 'for_each_linked') return 'each';
    return typeof d.branch === 'string' ? d.branch : undefined;
}

function add(out: FlowMarks, key: string, mark: StepMark, branch?: string): void {
    out.marks[key] = branch === undefined ? mark : { ...mark, branch };
    if (!out.order.includes(key)) out.order.push(key);
}

/** Las marcas de «Probar». `now` sólo se pasa en las pruebas. */
export function marksFromTest(r: AutomationTestRunResult, now: number = Date.now()): FlowMarks {
    const out: FlowMarks = { marks: {}, order: [] };
    add(out, TRIGGER, r.trigger.matches ? { status: 'ok', text: __('Coincide con este registro') } : { status: 'bad', text: __('No coincidiría con este registro') });
    // Sin ruta: avisos del motor o lo que hizo el disparador; se leen en el panel.
    for (const s of r.steps) if (s.path !== '') add(out, s.path, markOfTestStep(s, now), branchTaken(s.action, s.status, s.details));
    return out;
}

// ─────────────────────────── Una corrida del historial ───────────────────────────

const pathOf = (e: ActionLogEntry): string => text(obj(e.details).path);

/** Lo que el motor anota antes de los pasos (o al fallar él mismo): no es de ningún paso. */
const OUTSIDE = new Set(['engine', 'webhook_record', 'proposal_event', 'whats_event']);

function ranText(e: ActionLogEntry): string {
    const d = obj(e.details);
    const message = e.message ?? '';
    switch (e.action) {
        case 'if_else':
        case 'switch':
            return branchText(d) ?? firstSentence(message);
        case 'stop_unless':
            return __('Se cumplió: siguió');
        case 'send_email':
            return __('Envió el correo');
        case 'reply_email':
            return __('Respondió el correo');
        case 'notify_in_app': {
            const who = people(d.recipients);
            if (who.length === 1) return named(__('Avisó a %s'), who[0]!);
            return who.length === 0 ? __('Avisó en la app') : sprintf(__('Avisó a %d personas'), who.length);
        }
        case 'assign_round_robin':
            return text(d.person) !== '' ? named(__('Asignó a %s'), text(d.person)) : __('Asignó el registro');
        case 'update_field': {
            const n = size(d.values);
            return n === 0 ? __('No cambió nada') : sprintf(_n('Cambió %d campo', 'Cambió %d campos', n), n);
        }
        case 'create_record':
        case 'copy_record': {
            const id = num(d.record_id);
            const did = e.action === 'create_record' ? __('Creó el registro') : __('Copió el registro');
            return id === null ? did : `${did} #${id}`;
        }
        case 'upsert_record': {
            const id = num(d.record_id);
            const did = d.action === 'unchanged' ? __('Ya estaba igual') : d.action === 'updated' ? __('Actualizó el registro') : __('Creó el registro');
            return id === null || d.action === 'unchanged' ? did : `${did} #${id}`;
        }
        case 'find_records': {
            const n = num(d.count) ?? 0;
            return n === 0 ? __('No encontró registros') : sprintf(_n('Encontró %d registro', 'Encontró %d registros', n), n);
        }
        case 'for_each_linked': {
            const n = num(d.processed) ?? 0;
            return n === 0 ? __('Sin registros vinculados') : sprintf(_n('Repitió con %d registro', 'Repitió con %d registros', n), n);
        }
        case 'add_comment':
            return __('Agregó el comentario');
        case 'request_approval':
            return d.created === false ? __('Usó la aprobación pendiente') : __('Pidió la aprobación');
        case 'request_signature':
            return __('Pidió la firma');
        case 'generate_pdf':
            return __('Generó el PDF');
        case 'wait':
            return /sin esperar/i.test(message) ? __('Siguió sin esperar') : __('Esperó y siguió');
        case 'wait_approval': {
            const result = text(d.resultado);
            return result !== '' ? named(__('Quedó «%s»'), result) : __('Se resolvió la aprobación');
        }
        case 'ask_ai': {
            const answer = text(d.value) || text(d.answer);
            return answer === '' ? __('La IA respondió') : named(__('Respondió «%s»'), answer);
        }
        case 'call_webhook':
        case 'connector_action':
            return num(d.status) !== null ? sprintf(__('Respondió %d'), num(d.status)!) : e.action === 'call_webhook' ? __('Hizo la llamada') : __('Hizo la acción');
        default:
            return firstSentence(message) || __('Se hizo');
    }
}

function markOfEntry(e: ActionLogEntry): StepMark {
    const d = obj(e.details);
    const message = e.message ?? '';
    if (e.status === 'skipped') return { status: 'skip', text: skipText(e.action, message, d) };
    if (e.status === 'failed') {
        if (d.handled === 'continue') return { status: 'bad', text: __('Falló, pero siguió') };
        if (d.handled === 'steps') return { status: 'bad', text: __('Falló: siguió por «Si falla»') };
        return { status: 'bad', text: cut(`${__('Falló:')} ${firstSentence(message)}`) };
    }
    return { status: 'ok', text: cut(ranText(e)) };
}

/** Los pasos de adentro de una repetición: el historial guarda la muestra de algunos vinculados. */
function loopEntries(e: ActionLogEntry): ActionLogEntry[] {
    if (e.action !== 'for_each_linked') return [];
    return Object.values(obj(obj(e.details).samples)).flatMap((l) => (Array.isArray(l) ? (l as ActionLogEntry[]) : []));
}

/** ¿El paso que hay HOY en esa ruta es el mismo que corrió (y tiene la rama que tomó)? */
function stillThere(e: ActionLogEntry, actions: ActionSpec[]): boolean {
    const path = parsePath(pathOf(e));
    const node = path ? getNode(actions, path) : undefined;
    if (!node || node.type !== e.action) return false;
    const branch = obj(e.details).branch;
    if (typeof branch !== 'string' || e.status !== 'success') return true;
    const index = caseBranchIndex(branch);
    return index === null || (node.type === 'switch' && readSwitchConfig(node.config).cases[index] !== undefined);
}

function triggerMark(run: AutomationRunEntity, outside: ActionLogEntry | undefined, located: boolean): StepMark {
    if (outside && outside.status !== 'success' && !located) return markOfEntry(outside);
    const title = (run.record_title ?? '').trim();
    if (title !== '') return { status: 'ok', text: named(__('Con «%s»'), title) };
    return { status: 'ok', text: run.record_id !== null ? sprintf(__('Con el registro #%d'), run.record_id) : __('Empezó') };
}

/**
 * Las marcas de una corrida del historial sobre los pasos de AHORA. `null` si
 * el flujo cambió desde entonces: pintar «Envió el correo» sobre un paso que
 * hoy es otro engañaría.
 */
export function marksFromRun(run: AutomationRunEntity, actions: ActionSpec[]): FlowMarks | null {
    const log = run.actions_log;
    const located = log.filter((e) => pathOf(e) !== '');
    // Las corridas de antes de v0.1.288 no guardaban la ruta de cada paso.
    if (located.length === 0 && log.length > 0 && !log.some((e) => OUTSIDE.has(e.action))) return null;

    const out: FlowMarks = { marks: {}, order: [] };
    add(out, TRIGGER, triggerMark(run, log.find((e) => pathOf(e) === '' && e.status !== 'success'), located.length > 0));
    for (const e of located) {
        if (!stillThere(e, actions)) return null;
        add(out, pathOf(e), markOfEntry(e), branchTaken(e.action, e.status, obj(e.details)));
        for (const inner of loopEntries(e)) {
            const key = pathOf(inner);
            if (key === '') continue;
            if (!stillThere(inner, actions)) return null;
            // Con que falle en uno de los vinculados, el paso queda marcado.
            if (out.marks[key]?.status !== 'bad') add(out, key, markOfEntry(inner), branchTaken(inner.action, inner.status, obj(inner.details)));
        }
    }

    const last = located[located.length - 1];
    const waits = last && (last.action === 'wait' || last.action === 'wait_approval') ? pathOf(last) : null;
    if (waits !== null && run.status === 'waiting') {
        const at = last!.action === 'wait' && run.resume_at ? Date.parse(run.resume_at) : Number.NaN;
        out.marks[waits] = {
            status: 'wait',
            text: last!.action === 'wait_approval' ? __('Esperando la aprobación') : Number.isNaN(at) ? __('En espera') : cut(sprintf(__('Espera hasta el %s'), shortInstant(new Date(at)))),
        };
    } else if (waits !== null && run.status === 'cancelled') {
        out.marks[waits] = { status: 'skip', text: __('Se canceló la espera') };
    }
    return out;
}

// ─────────────────────────── Los datos que usa un paso ───────────────────────────

/** Lo que cuelga de un paso no es suyo: cada uno muestra sus propios datos. */
const CHILD_KEYS = new Set(['then_actions', 'else_actions', 'default_actions', 'actions']);
const TAG = /\{\{\s*([^{}|]+?)\s*(?:\|[^{}]*)?\}\}/g;

/**
 * Los campos del registro que mira un paso: los que aparecen como `{{variable}}`
 * en sus textos, los de sus condiciones y los que lleva por su id. En el orden
 * en que aparecen y sin repetir.
 */
export function usedFields(spec: ActionSpec, fields: FieldEntity[]): FieldEntity[] {
    const bySlug = new Map(fields.map((f) => [f.slug, f]));
    const byId = new Map(fields.map((f) => [f.id, f]));
    const out = new Set<FieldEntity>();
    const slug = (s: unknown): void => {
        const f = typeof s === 'string' ? bySlug.get(s.trim().replace(/^before\./, '')) : undefined;
        if (f) out.add(f);
    };
    const id = (v: unknown): void => {
        const f = typeof v === 'number' ? byId.get(v) : undefined;
        if (f) out.add(f);
    };
    const walk = (v: unknown, depth: number): void => {
        if (depth > 12) return;
        if (typeof v === 'string') {
            for (const m of v.matchAll(TAG)) slug(m[1]);
        } else if (Array.isArray(v)) {
            v.forEach((x) => walk(x, depth + 1));
        } else if (v !== null && typeof v === 'object') {
            for (const [k, x] of Object.entries(v)) if (!CHILD_KEYS.has(k)) walk(x, depth + 1);
        }
    };
    const rules = (v: unknown): void => {
        if (Array.isArray(v)) for (const r of v) slug(obj(r).field ?? obj(r).slug);
        else Object.keys(obj(v)).forEach(slug);
    };
    const cfg = spec.config;
    rules(spec.condition);
    rules(cfg.condition);
    if (spec.type === 'wait' && cfg.mode === 'until_field') slug(cfg.date_field);
    if (spec.type === 'wait') rules(cfg.resume_condition);
    if (spec.type === 'switch') {
        const source = readSwitchConfig(cfg).source;
        if (source.kind === 'field') id(source.fieldId);
        else if (source.kind === 'variable') slug(source.path.split('|')[0]);
    }
    if (spec.type === 'notify_in_app' && Array.isArray(cfg.person_field_ids)) cfg.person_field_ids.forEach(id);
    walk(cfg, 0);
    return [...out];
}

/**
 * Cómo estaban los datos del registro AL LLEGAR a un paso de la prueba: lo que
 * hay guardado más lo que los pasos de antes habrían cambiado. Los cambios a un
 * registro vinculado (dentro de una repetición) son de otra lista: no cuentan.
 */
export function valuesAt(saved: Record<string, unknown>, r: AutomationTestRunResult, key: string, actions: ActionSpec[]): Record<string, unknown> {
    const out: Record<string, unknown> = Object.assign(Object.create(null) as Record<string, unknown>, saved);
    for (const s of r.steps) {
        if (s.path === key) break;
        const path = parsePath(s.path);
        if (s.action !== 'update_field' || !Array.isArray(s.details.changes) || (path && getNode(actions, path)?.config.target === 'item')) continue;
        for (const c of s.details.changes as Array<{ field?: unknown; after?: unknown }>) if (typeof c.field === 'string') out[c.field] = c.after;
    }
    return out;
}
