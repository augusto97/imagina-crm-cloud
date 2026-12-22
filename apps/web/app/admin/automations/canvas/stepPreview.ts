import {
    ASK_AI_ACTION,
    COPY_RECORD_ACTION,
    FIND_RECORDS_ACTION,
    STOP_UNLESS_ACTION,
    UPSERT_RECORD_ACTION,
    caseBranch,
    CONDITION_OP_TEXT,
    describeWait,
    describeWaitApproval,
    onErrorUsesSteps,
    readAddCommentConfig,
    readAskAiConfig,
    readAssignRoundRobinConfig,
    readCopyRecordConfig,
    readFindRecordsConfig,
    readNotifyInAppConfig,
    readOnError,
    readStopUnlessRules,
    readSwitchConfig,
    readUpsertRecordConfig,
    readWaitConfig,
    relativeDateLabel,
    switchCaseLabel,
    waitResumeAt,
    ADD_COMMENT_ACTION,
    ASSIGN_ROUND_ROBIN_ACTION,
    type CompanyCalendar,
} from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';
import { formatDateStr } from '@/lib/tenantFormat';
import type { ActionMeta, ActionSpec, TriggerConfig } from '@/types/automation';
import type { FieldEntity } from '@/types/field';
import type { ListSummary } from '@/types/list';

import { branchOf, type BranchKey } from '../actionsTree';
import { actionGroupOf, actionTitle } from '../actionTypeOptions';
import { actionMetaFor, conditionRuleParts, describeSchedule, offsetHuman, summarizeAction, summarizeTrigger } from '../automationMeta';
import { rulesFromValue, type ConditionValue } from '../ConditionEditor';
import { fieldOptions } from '../FlowControlParts';
import { unknownVariables } from '../unknownVariables';

/**
 * v0.1.522 — Lo que muestra cada tarjeta del lienzo: qué hace el paso con SUS
 * datos (a quién le llega el correo, qué campo cambia y a qué valor, hasta
 * cuándo espera…), no el nombre del tipo de paso. Funciones puras: el tamaño de
 * la tarjeta sale de aquí, así el lienzo se ordena sin medir la pantalla.
 */

export type PartTone = 'text' | 'mute' | 'label' | 'var' | 'warn' | 'slate' | 'violet' | 'green';
export interface PreviewPart {
    t: string;
    c: PartTone;
}
export type PreviewRow = PreviewPart[];

export interface StepPreview {
    /** Qué tipo de paso es («Enviar un correo»). */
    kind: string;
    /** Lo que hace, en pocas palabras («Propuesta para el cliente»). */
    title: string;
    rows: PreviewRow[];
    /** Un dibujo al lado de las filas: a quién le llega / un registro nuevo. */
    mark?: 'person' | 'check';
    /** «Esperar»: de cuándo a cuándo, con las fechas de hoy como ejemplo. */
    dates?: { from: string; mid: string | null; to: string };
}

export type Tone = 'teal' | 'blue' | 'violet' | 'green' | 'amber' | 'pink' | 'slate';

export interface PreviewContext {
    fields: FieldEntity[];
    lists: ListSummary[];
    catalog?: ActionMeta[];
    relationPaths?: Array<{ relation_field_id: number; relation_label: string; other_list_name: string }>;
    triggerType?: string;
    now?: Date;
    timeZone?: string | null;
    business?: CompanyCalendar | null;
}

/** El color de un paso: el mismo grupo, el mismo color, en las tres vistas. */
export function toneOf(type: string): Tone {
    if (type === 'wait' || type === 'wait_approval') return 'amber';
    switch (actionGroupOf(type)) {
        case 'records':
            return 'green';
        case 'message':
        case 'connected':
            return 'violet';
        case 'flow':
            return 'blue';
        case 'ai':
            return 'pink';
        case 'documents':
            return 'teal';
        default:
            return 'slate';
    }
}

const conditionOpText = (op: string): string => __(CONDITION_OP_TEXT[op] ?? op);
const upper = (s: string): string => s.replace(/^\p{L}/u, (m) => m.toUpperCase());
const humanize = (slug: string): string => upper(slug.replace(/[_-]+/g, ' ').trim());
const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** El nombre de una variable (`nombre` → «Nombre», `respuestas.ia.valor` → «Valor»). */
export function variableLabel(path: string, fields: FieldEntity[]): string {
    const clean = path.split('|')[0]!.trim();
    const field = fields.find((f) => f.slug === clean.replace(/^before\./, ''));
    if (field) return field.label;
    const person = /^(?:before\.)?([^.]+)\.(nombre|email)$/.exec(clean);
    const who = person ? fields.find((f) => f.slug === person[1]) : undefined;
    if (who && person) return person[2] === 'email' ? `${who.label} · ${__('correo')}` : who.label;
    if (clean === 'record.id') return __('ID del registro');
    if (clean === 'date.today') return __('Hoy');
    const parts = clean.split('.').filter((p) => !/^\d+$/.test(p));
    return humanize(parts[parts.length - 1] ?? clean);
}

const TAG = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Un texto con variables, partido: lo escrito y cada variable por su nombre. */
export function inlineParts(text: string, ctx: Pick<PreviewContext, 'fields' | 'triggerType'>, tone: PartTone = 'text'): PreviewRow {
    const out: PreviewRow = [];
    const clean = text.replace(/\s+/g, ' ').trim();
    const missing = new Set(unknownVariables(clean, ctx.fields.map((f) => f.slug), ctx.triggerType));
    let at = 0;
    for (const m of clean.matchAll(TAG)) {
        const before = clean.slice(at, m.index);
        if (before.trim() !== '') out.push({ t: before.trim(), c: tone });
        const path = m[1]!;
        const name = path.split('|')[0]!.trim().replace(/^before\./, '');
        out.push({ t: variableLabel(path, ctx.fields), c: missing.has(name) ? 'warn' : 'var' });
        at = m.index + m[0].length;
    }
    const rest = clean.slice(at).trim();
    if (rest !== '') out.push({ t: rest, c: tone });
    return out;
}

/** El mismo texto en una línea, con las variables por su nombre: para los títulos. */
export function plainText(text: string, fields: FieldEntity[]): string {
    return text
        .replace(TAG, (_m, path: string) => variableLabel(path, fields))
        .replace(/\s+/g, ' ')
        .trim();
}

function stripHtml(html: string): string {
    return html
        .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

/** El comienzo del mensaje de un correo: escrito, HTML o armado con bloques. */
function emailBody(cfg: Record<string, unknown>): string {
    if (cfg.body_mode === 'design') {
        const blocks = (cfg.design as { blocks?: unknown } | undefined)?.blocks;
        for (const b of Array.isArray(blocks) ? (blocks as Array<Record<string, unknown>>) : []) {
            if (b.type !== 'text' && b.type !== 'heading') continue;
            for (const k of ['html', 'text', 'content']) {
                const text = typeof b[k] === 'string' ? stripHtml(b[k] as string) : '';
                if (text !== '') return text;
            }
        }
        return '';
    }
    return typeof cfg.body === 'string' ? stripHtml(cfg.body) : '';
}

/** Un valor como lo lee una persona: la etiqueta de la opción, «Sí» / «No», una variable. */
function valueParts(value: unknown, field: FieldEntity | undefined, ctx: PreviewContext, tone: PartTone): PreviewRow {
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return [{ t: __('vacío'), c: 'mute' }];
    if (typeof value === 'boolean') return [{ t: value ? __('Sí') : __('No'), c: tone }];
    if (Array.isArray(value)) return value.slice(0, 3).flatMap((v) => valueParts(v, field, ctx, tone));
    if (typeof value === 'object') return [{ t: '…', c: 'mute' }];
    const text = String(value);
    if (text.includes('{{')) return inlineParts(text, ctx);
    const option = fieldOptions(field).find((o) => o.value === text);
    return [{ t: cut(option?.label ?? text, 40), c: tone }];
}

function ruleRow(rule: { slug: string; op: string; value: unknown }, ctx: PreviewContext): PreviewRow {
    const p = conditionRuleParts(ctx.fields, rule.slug, rule.op, rule.value);
    const label = ctx.fields.some((f) => f.slug === rule.slug) ? p.label : variableLabel(rule.slug, ctx.fields);
    const out: PreviewRow = [{ t: label, c: 'var' }, { t: conditionOpText(rule.op), c: 'mute' }];
    if (['is_null', 'is_not_null', 'is_empty', 'is_not_empty'].includes(rule.op)) return out;
    const text = rule.op === 'between_relative' ? (relativeDateLabel(rule.value, (ymd) => formatDateStr(ymd)) ?? '') : p.valueText;
    out.push(text === '' ? { t: __('elige un valor'), c: 'warn' } : text.includes('{{') ? { t: plainText(text, ctx.fields), c: 'var' } : { t: cut(text, 34), c: 'violet' });
    return out;
}

/** Las reglas de una condición, hasta dos, y cuántas más hay. */
function ruleRows(rules: Array<{ slug: string; op: string; value: unknown }>, ctx: PreviewContext): PreviewRow[] {
    const real = rules.filter((r) => r.slug !== '');
    const rows = real.slice(0, 2).map((r) => ruleRow(r, ctx));
    if (real.length > 2) rows.push([{ t: sprintf(_n('y %d condición más', 'y %d condiciones más', real.length - 2), real.length - 2), c: 'mute' }]);
    return rows;
}

function question(rules: Array<{ slug: string; op: string; value: unknown }>, ctx: PreviewContext): string {
    const real = rules.filter((r) => r.slug !== '');
    if (real.length === 0) return __('Elige la condición');
    if (real.length > 1) return sprintf(__('¿Cumple las %d condiciones?'), real.length);
    return `¿${ruleRow(real[0]!, ctx).map((p) => p.t).join(' ')}?`;
}

function valueRows(values: unknown, targetFields: FieldEntity[] | null, ctx: PreviewContext, max: number): PreviewRow[] {
    const entries = Object.entries(values && typeof values === 'object' && !Array.isArray(values) ? (values as Record<string, unknown>) : {});
    const rows = entries.slice(0, max).map(([slug, v]) => {
        const field = targetFields?.find((f) => f.slug === slug);
        return [{ t: field?.label ?? humanize(slug), c: 'mute' as const }, { t: '→', c: 'mute' as const }, ...valueParts(v, field, ctx, 'green')];
    });
    if (entries.length > max) rows.push([{ t: sprintf(_n('y %d campo más', 'y %d campos más', entries.length - max), entries.length - max), c: 'mute' }]);
    return rows;
}

const day = (d: Date, tz: string | null | undefined, clock: boolean): string => {
    const base: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', ...(clock ? { hour: 'numeric', minute: '2-digit' } : {}) };
    try {
        return new Intl.DateTimeFormat('es', { ...base, ...(tz ? { timeZone: tz } : {}) }).format(d);
    } catch {
        return new Intl.DateTimeFormat('es', base).format(d);
    }
};

/** «Espera 2 días» → «2 días»; «Espera hasta «Vence»» → «Hasta «Vence»». */
export function waitTitle(spec: ActionSpec, fields: FieldEntity[]): string {
    if (spec.type === 'wait_approval') return upper(__(describeWaitApproval(spec.config)).replace(/^Espera\s+/i, '').replace(/\s*\(.*\)$/, ''));
    const slug = typeof spec.config.date_field === 'string' ? spec.config.date_field : '';
    const label = fields.find((f) => f.slug === slug)?.label;
    return upper(__(describeWait(spec.config, slug !== '' ? (label ?? slug) : undefined)).replace(/^Espera\s+/i, '').replace(/^\((.*)\)$/, '$1'));
}

/** De cuándo a cuándo espera, si se puede saber sin un registro (no depende de un campo). */
function waitDates(spec: ActionSpec, ctx: PreviewContext): StepPreview['dates'] {
    const w = readWaitConfig(spec.config);
    if (spec.type !== 'wait' || w.mode === 'until_field') return undefined;
    const now = ctx.now ?? new Date();
    const target = waitResumeAt(spec.config, { now, timeZone: ctx.timeZone, business: ctx.business });
    if (!target.ok || target.at.getTime() <= now.getTime()) return undefined;
    const ms = target.at.getTime() - now.getTime();
    const long = ms >= 86_400_000;
    const mid = ms >= 2 * 86_400_000 - 1 ? day(new Date(now.getTime() + ms / 2), ctx.timeZone, false) : null;
    return { from: long ? day(now, ctx.timeZone, false) : __('Ahora'), mid, to: day(target.at, ctx.timeZone, w.mode !== 'duration' || !long) };
}

export function triggerPreview(type: string, config: TriggerConfig, ctx: PreviewContext): StepPreview {
    const kind = __('Empieza cuando');
    const filters = ruleRows(rulesFromValue(config.field_filters as ConditionValue), ctx);
    const summary = upper(summarizeTrigger(type, config, ctx.fields).replace(/^Cuando\s+/i, ''));
    if (type === 'field_changed') {
        const slug = typeof config.field === 'string' ? config.field : '';
        const field = ctx.fields.find((f) => f.slug === slug);
        if (slug === '') return { kind, title: __('Cambia un campo'), rows: [[{ t: __('Elige el campo'), c: 'warn' }]] };
        const has = (v: unknown): boolean => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
        const row: PreviewRow = has(config.from_value)
            ? [...valueParts(config.from_value, field, ctx, 'slate'), { t: '→', c: 'mute' }, ...(has(config.to_value) ? valueParts(config.to_value, field, ctx, 'violet') : [{ t: __('cualquier otro'), c: 'mute' as const }])]
            : has(config.to_value)
              ? [{ t: __('Pasa a'), c: 'mute' }, ...valueParts(config.to_value, field, ctx, 'violet')]
              : [{ t: __('A cualquier valor'), c: 'mute' }];
        return { kind, title: summary, rows: [row, ...filters] };
    }
    if (type === 'scheduled') {
        const rows: PreviewRow[] = config.for_each_record === true ? [[{ t: config.records_filter ? __('Una vez por cada registro que cumpla el filtro') : __('Una vez por cada registro de la lista'), c: 'mute' }]] : [];
        return { kind: __('Empieza'), title: upper(describeSchedule(config)), rows };
    }
    if (type === 'due_date_reached') {
        const slug = typeof config.due_field === 'string' ? config.due_field : '';
        const field = ctx.fields.find((f) => f.slug === slug);
        if (slug === '') return { kind, title: __('Llega una fecha'), rows: [[{ t: __('Elige el campo de fecha'), c: 'warn' }]] };
        const offset = typeof config.offset_minutes === 'number' ? config.offset_minutes : 0;
        return { kind, title: sprintf(__('Llega «%s»'), field?.label ?? slug), rows: [[{ t: upper(offsetHuman(offset)), c: 'violet' }], ...filters] };
    }
    if (type === 'record_updated' && Array.isArray(config.changed_fields) && config.changed_fields.length > 0) {
        return { kind, title: summary, rows: filters };
    }
    return { kind, title: summary, rows: filters };
}

export function stepPreview(spec: ActionSpec, ctx: PreviewContext): StepPreview {
    const cfg = spec.config;
    const kind = __(actionMetaFor(spec.type).title);
    const { fields, lists } = ctx;
    const str = (k: string): string => (typeof cfg[k] === 'string' ? (cfg[k] as string).trim() : '');
    const listName = (id: number | null): string => (id === null ? __('esta lista') : (lists.find((l) => l.id === id)?.name ?? __('otra lista')));
    switch (spec.type) {
        case 'send_email': {
            const to = str('to');
            const subject = str('subject');
            const body = emailBody(cfg);
            const rows: PreviewRow[] = [
                [{ t: __('Para'), c: 'label' }, ...(to === '' ? [{ t: __('Elige a quién llega'), c: 'warn' as const }] : inlineParts(to, ctx))],
            ];
            if (body !== '') rows.push(inlineParts(cut(body, 160), ctx, 'mute'));
            const pdfs = Array.isArray(cfg.pdf_templates) ? cfg.pdf_templates.length : 0;
            if (pdfs > 0) rows.push([{ t: sprintf(_n('%d PDF adjunto', '%d PDF adjuntos', pdfs), pdfs), c: 'slate' }]);
            return { kind, title: subject === '' ? __('Sin asunto todavía') : plainText(subject, fields), rows };
        }
        case 'reply_email':
            return { kind, title: __('Responder en el hilo del ticket'), rows: str('body') === '' ? [[{ t: __('Escribe la respuesta'), c: 'warn' }]] : [inlineParts(cut(stripHtml(str('body')), 160), ctx, 'mute')] };
        case 'notify_in_app': {
            const n = readNotifyInAppConfig(cfg);
            const who: PreviewRow = [
                ...n.personFieldIds.map((id) => fields.find((f) => f.id === id)).filter((f): f is FieldEntity => f !== undefined).map((f) => ({ t: f.label, c: 'var' as const })),
                ...(n.teamIds.length > 0 ? [{ t: sprintf(_n('%d equipo', '%d equipos', n.teamIds.length), n.teamIds.length), c: 'slate' as const }] : []),
                ...(n.userIds.length > 0 ? [{ t: sprintf(_n('%d persona', '%d personas', n.userIds.length), n.userIds.length), c: 'slate' as const }] : []),
                ...(n.includeActor ? [{ t: __('Quien hizo el cambio'), c: 'slate' as const }] : []),
            ];
            const rows: PreviewRow[] = [[{ t: __('Para'), c: 'mute' }, ...(who.length > 0 ? who.slice(0, 3) : [{ t: __('Elige a quién'), c: 'warn' as const }])]];
            const message = typeof cfg.message === 'string' ? cfg.message.trim() : '';
            if (message !== '') rows.push(inlineParts(cut(message, 120), ctx, 'mute'));
            return { kind, title: n.title.trim() === '' ? __('Escribe el aviso') : plainText(n.title, fields), rows, mark: 'person' };
        }
        case ASSIGN_ROUND_ROBIN_ACTION: {
            const a = readAssignRoundRobinConfig(cfg);
            const field = a.personFieldId !== null ? fields.find((f) => f.id === a.personFieldId) : undefined;
            const among = a.teamId !== null ? __('un equipo') : sprintf(_n('%d persona', '%d personas', a.userIds.length), a.userIds.length);
            return {
                kind,
                title: field ? sprintf(__('Llena «%s»'), field.label) : __('Elige el campo Persona'),
                rows: [[{ t: __('Entre'), c: 'mute' }, a.teamId === null && a.userIds.length === 0 ? { t: __('elige las personas'), c: 'warn' } : { t: among, c: 'slate' }]],
                mark: 'person',
            };
        }
        case 'update_field': {
            const onItem = cfg.target === 'item';
            const entries = Object.keys(cfg.values && typeof cfg.values === 'object' ? (cfg.values as object) : {});
            const first = fields.find((f) => f.slug === entries[0]);
            const title =
                entries.length === 0
                    ? __('Elige qué campo cambiar')
                    : entries.length === 1
                      ? sprintf(__('Cambia «%s»'), onItem ? humanize(entries[0]!) : (first?.label ?? entries[0]!))
                      : sprintf(__('Cambia %d campos'), entries.length);
            return { kind, title, rows: valueRows(cfg.values, onItem ? null : fields, ctx, 3) };
        }
        case 'create_record': {
            const id = typeof cfg.target_list === 'number' ? cfg.target_list : null;
            return { kind, title: sprintf(__('En «%s»'), listName(id)), rows: valueRows(cfg.values, id === null ? fields : null, ctx, 2), ...(Object.keys((cfg.values as object | undefined) ?? {}).length > 0 ? { mark: 'check' as const } : {}) };
        }
        case COPY_RECORD_ACTION: {
            const c = readCopyRecordConfig(cfg);
            return { kind, title: c.listId === null ? __('Elige la lista') : sprintf(__('A «%s»'), listName(c.listId)), rows: [] };
        }
        case FIND_RECORDS_ACTION: {
            const f = readFindRecordsConfig(cfg);
            const own = f.listId === null;
            const rows = f.conditions.slice(0, 2).map((c) =>
                own
                    ? ruleRow({ slug: c.field, op: c.op, value: c.value }, ctx)
                    : [{ t: humanize(c.field), c: 'var' as const }, { t: conditionOpText(c.op), c: 'mute' as const }, ...valueParts(c.value, undefined, ctx, 'violet')],
            );
            return { kind, title: sprintf(__('En «%s»'), listName(f.listId)), rows: rows.length > 0 ? rows : [[{ t: __('Los más recientes'), c: 'mute' }]] };
        }
        case UPSERT_RECORD_ACTION: {
            const u = readUpsertRecordConfig(cfg);
            return {
                kind,
                title: sprintf(__('En «%s»'), listName(u.listId)),
                rows: [[{ t: __('Lo busca por'), c: 'mute' }, { t: u.match.by === 'field' ? (u.listId === null ? (fields.find((f) => f.slug === (u.match as { field: string }).field)?.label ?? humanize(u.match.field)) : humanize(u.match.field)) : __('su ID'), c: 'var' }]],
            };
        }
        case ADD_COMMENT_ACTION: {
            const c = readAddCommentConfig(cfg);
            return {
                kind,
                title: c.visibility === 'client' ? __('Visible para el cliente') : __('Nota interna'),
                rows: [c.body.trim() === '' ? [{ t: __('Escribe el comentario'), c: 'warn' }] : inlineParts(cut(c.body, 160), ctx, 'mute')],
            };
        }
        case ASK_AI_ACTION: {
            const a = readAskAiConfig(cfg);
            const save = a.saveFieldId !== null ? fields.find((f) => f.id === a.saveFieldId) : undefined;
            return {
                kind,
                title: a.instruction.trim() === '' ? __('Escribe qué le pides') : cut(plainText(a.instruction, fields), 90),
                rows: save ? [[{ t: __('Guarda en'), c: 'mute' }, { t: save.label, c: 'var' }]] : [],
            };
        }
        case 'connector_action': {
            const hit = (ctx.catalog ?? []).find((a) => a.connector?.connection_id === Number(cfg.connection_id) && a.connector.action_key === cfg.action_key);
            const values = Object.entries((cfg.values ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === 'string' && v.trim() !== '');
            return {
                kind: hit?.connector ? hit.connector.connection_name : kind,
                title: actionTitle(spec, ctx.catalog ?? [], __('Acción que ya no está')),
                rows: values.slice(0, 2).map(([, v]) => inlineParts(cut(String(v), 120), ctx, 'mute')),
            };
        }
        case 'call_webhook': {
            const url = str('url');
            const method = str('method') || 'POST';
            if (url === '') return { kind, title: __('Escribe la dirección'), rows: [] };
            const m = /^https?:\/\/([^/?#]+)(.*)$/i.exec(url);
            return { kind, title: `${method} ${m?.[1] ?? cut(url, 40)}`, rows: m?.[2] && m[2] !== '/' ? [[{ t: cut(m[2], 60), c: 'mute' }]] : [] };
        }
        case 'if_else': {
            const rules = rulesFromValue(cfg.condition as ConditionValue);
            return { kind: __('Decidir'), title: question(rules, ctx), rows: rules.length > 1 ? ruleRows(rules, ctx) : [] };
        }
        case STOP_UNLESS_ACTION: {
            const rules = readStopUnlessRules(cfg).map((r) => ({ slug: r.field, op: r.op, value: r.value }));
            return { kind, title: rules.length > 1 ? __('Sigue sólo si se cumple todo') : question(rules, ctx), rows: rules.length > 1 ? ruleRows(rules, ctx) : [[{ t: __('Si no, termina aquí'), c: 'mute' }]] };
        }
        case 'switch': {
            const sw = readSwitchConfig(cfg);
            const source = sw.source;
            const field = source.kind === 'field' ? fields.find((f) => f.id === source.fieldId) : undefined;
            const name = field?.label ?? (source.kind === 'variable' ? variableLabel(source.path, fields) : '');
            return {
                kind: __('Decidir'),
                title: name === '' ? __('Elige de qué depende') : sprintf(__('Según «%s»'), name),
                rows: [[{ t: sprintf(_n('%d camino y «En otro caso»', '%d caminos y «En otro caso»', sw.cases.length), sw.cases.length), c: 'mute' }]],
            };
        }
        case 'for_each_linked': {
            const id = Number(cfg.relation_field_id);
            const path = (ctx.relationPaths ?? []).find((p) => p.relation_field_id === id);
            const name = path?.other_list_name ?? fields.find((f) => f.id === id)?.label ?? '';
            return {
                kind: __('Repetir'),
                title: name === '' ? __('Elige los registros vinculados') : sprintf(__('Por cada registro de «%s»'), name),
                rows: cfg.filter_tree ? [[{ t: __('Sólo los que cumplen el filtro'), c: 'mute' }]] : [],
            };
        }
        case 'wait':
        case 'wait_approval': {
            const dates = waitDates(spec, ctx);
            const timeout = spec.type === 'wait_approval' ? /\((.*)\)/.exec(__(describeWaitApproval(cfg)))?.[1] : undefined;
            return { kind, title: waitTitle(spec, fields), rows: timeout ? [[{ t: upper(timeout), c: 'mute' }]] : [], ...(dates ? { dates } : {}) };
        }
        default:
            return { kind, title: summarizeAction(spec, fields, lists, ctx.catalog, ctx.relationPaths), rows: [] };
    }
}

export const HEADER_H = 64;
const STRIP_H = 41;

/** El alto de la vista previa dentro de la tarjeta (0 = sólo el encabezado). */
export function previewHeight(p: StepPreview): number {
    if (p.dates) return 62;
    if (p.rows.length === 0) return 0;
    return p.mark ? Math.max(52, 18 + 24 * p.rows.length) : 18 + 24 * p.rows.length;
}

/** El alto de una tarjeta; con `strip`, la línea con el resultado de «Probar». */
export function cardHeight(p: StepPreview, strip: boolean): number {
    const inner = previewHeight(p);
    return HEADER_H + (inner > 0 ? inner + 9 : 0) + (strip ? STRIP_H : 0);
}

const NOTE_LINE_CHARS = 19;

/** El alto de una nota pegada al paso, contando sus renglones (hasta ocho). */
export function noteHeight(note: { text: string; by?: string } | null | undefined): number {
    const lines = noteLines(note);
    return lines === 0 ? 0 : 25 + lines * 19 + (note?.by ? 23 : 0);
}

export const NOTE_MAX_LINES = 8;

export function noteLines(note: { text: string } | null | undefined): number {
    if (!note || note.text.trim() === '') return 0;
    let lines = 0;
    for (const paragraph of note.text.split('\n')) {
        let used = 0;
        lines += 1;
        for (const word of paragraph.split(/\s+/)) {
            if (used > 0 && used + 1 + word.length > NOTE_LINE_CHARS) {
                lines += 1;
                used = 0;
            }
            lines += Math.floor(Math.max(0, word.length - 1) / NOTE_LINE_CHARS);
            used += (used > 0 ? 1 : 0) + word.length;
        }
    }
    return Math.min(NOTE_MAX_LINES, lines);
}

// ─────────────────────────── Las ramas de un paso ───────────────────────────

export type BranchTone = 'yes' | 'no' | 'case' | 'each' | 'fail';
export interface FlowBranchInfo {
    key: BranchKey;
    label: string;
    tone: BranchTone;
    steps: ActionSpec[];
}

/** Las ramas que se dibujan de un paso, con el nombre que ve la persona. */
export function branchesOf(spec: ActionSpec, fields: FieldEntity[]): FlowBranchInfo[] {
    const out: FlowBranchInfo[] = [];
    if (spec.type === 'if_else') {
        out.push({ key: 'then', label: __('Sí'), tone: 'yes', steps: branchOf(spec, 'then') });
        out.push({ key: 'else', label: __('No'), tone: 'no', steps: branchOf(spec, 'else') });
    } else if (spec.type === 'switch') {
        const sw = readSwitchConfig(spec.config);
        const source = sw.source;
        const options = source.kind === 'field' ? fieldOptions(fields.find((f) => f.id === source.fieldId)) : [];
        const labelOf = (v: string): string => options.find((o) => o.value === v)?.label ?? v;
        sw.cases.forEach((c, i) => out.push({ key: caseBranch(i), label: cut(switchCaseLabel(c, i, labelOf), 28), tone: 'case', steps: c.actions as ActionSpec[] }));
        out.push({ key: 'default', label: __('En otro caso'), tone: 'no', steps: sw.defaultActions as ActionSpec[] });
    } else if (spec.type === 'for_each_linked') {
        out.push({ key: 'each', label: __('Por cada uno'), tone: 'each', steps: branchOf(spec, 'each') });
    }
    if (spec.type !== 'if_else' && spec.type !== 'switch') {
        const oe = readOnError(spec.on_error);
        if (onErrorUsesSteps(oe)) out.push({ key: 'fail', label: __('Si falla'), tone: 'fail', steps: oe.actions as ActionSpec[] });
    }
    return out;
}
