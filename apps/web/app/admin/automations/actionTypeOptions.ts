import { ON_ERROR_EXEMPT_ACTIONS, acceptsWasApiCalls, convertWasApiCall, integrationDef, isRetryableAction, readOnError, readWasApiCall } from '@imagina-base/shared';
import type { ActionMeta, ActionSpec } from '@/types/automation';

/**
 * Opciones del selector "Tipo de acción".
 *
 * Las acciones de un conector comparten el MISMO tipo (`connector_action`) y
 * se distinguen por su conexión y su clave. Antes el `<select>` usaba el tipo
 * como valor, así que todas las de conector eran la misma opción: una acción
 * de WooCommerce o cualquier otra se mostraba como la PRIMERA del catálogo
 * («Enviar mensaje de WhatsApp»), y elegir otra desde el selector borraba la
 * conexión. Aquí cada opción tiene un valor único y el valor de una acción se
 * deriva de su config.
 */
export interface ActionTypeOption {
    value: string;
    label: string;
    group: 'builtin' | 'connector' | 'unknown';
}

export function connectorOptionValue(connectionId: number, actionKey: string): string {
    return `connector:${connectionId}:${actionKey}`;
}

/** Valor del selector para una acción guardada. */
export function actionOptionValue(spec: ActionSpec): string {
    if (spec.type !== 'connector_action') return spec.type;
    const id = Number(spec.config.connection_id);
    const key = typeof spec.config.action_key === 'string' ? spec.config.action_key : '';
    return connectorOptionValue(Number.isFinite(id) ? id : 0, key);
}

export function actionTypeOptions(
    catalog: ActionMeta[],
    current: ActionSpec | null,
    opts: { exclude?: string[] } = {},
): ActionTypeOption[] {
    const exclude = opts.exclude ?? [];
    const out: ActionTypeOption[] = [];
    for (const a of catalog) {
        if (exclude.includes(a.slug)) continue;
        if (a.connector) {
            out.push({
                value: connectorOptionValue(a.connector.connection_id, a.connector.action_key),
                label: `${a.label} · ${a.connector.connection_name}`,
                group: 'connector',
            });
        } else {
            out.push({ value: a.slug, label: a.label, group: 'builtin' });
        }
    }
    // Lo guardado que el catálogo no conoce (una conexión borrada, un tipo
    // viejo) se muestra tal cual: si no, el navegador elige la primera opción
    // y la acción PARECE ser otra.
    if (current) {
        const value = actionOptionValue(current);
        if (!out.some((o) => o.value === value)) {
            out.unshift({
                value,
                label:
                    current.type === 'connector_action'
                        ? `Acción de conector no disponible (${String(current.config.action_key ?? '?')})`
                        : `Tipo desconocido: ${current.type}`,
                group: 'unknown',
            });
        }
    }
    return out;
}

/** La acción nueva al elegir una opción (la config arranca vacía). */
export function specForOption(value: string): ActionSpec {
    const m = /^connector:(\d+):(.+)$/.exec(value);
    if (m) {
        return { type: 'connector_action', config: { connection_id: Number(m[1]), action_key: m[2], values: {} } };
    }
    return { type: value, config: {} };
}

/** Nombre de la acción para títulos (el del conector cuando corresponde). */
export function actionTitle(spec: ActionSpec, catalog: ActionMeta[], fallback: string): string {
    if (spec.type === 'connector_action') {
        const hit = catalog.find(
            (a) =>
                a.connector?.connection_id === Number(spec.config.connection_id)
                && a.connector.action_key === spec.config.action_key,
        );
        return hit ? hit.label : fallback;
    }
    return catalog.find((a) => !a.connector && a.slug === spec.type)?.label ?? fallback;
}

/** La app de la galería de una acción de conector, según el catálogo. */
function connectorApp(spec: ActionSpec, catalog: ActionMeta[]): string | null {
    if (spec.type !== 'connector_action') return null;
    const id = Number(spec.config.connection_id);
    return catalog.find((a) => a.connector?.connection_id === id)?.connector?.integration_key ?? null;
}

/**
 * v0.1.400 — La acción que queda al elegir otra en «Tipo de acción», sin
 * perder lo que ya estaba escrito.
 *
 * Antes la acción arrancaba VACÍA: pasar «Enviar mensaje de WhatsApp» de la
 * cuenta de WAS a la de Whats obligaba a volver a escribir el número y el
 * mensaje (y se perdía la condición de la acción). Ahora:
 *  - la condición de la acción se conserva siempre;
 *  - entre acciones de conector se conservan los datos que la acción nueva
 *    entiende (mismo nombre de dato: número, mensaje, para, asunto…);
 *  - una «Llamar webhook externo» que manda a la API de WAS se convierte a
 *    «Enviar mensaje / archivo por WhatsApp» con su número y su mensaje.
 */
export function carryOverSpec(prev: ActionSpec | null, next: ActionSpec, catalog: ActionMeta[]): ActionSpec {
    if (!prev) return next;
    const out: ActionSpec = prev.condition !== undefined ? { ...next, condition: prev.condition } : { ...next };
    // v0.1.460 — «Si este paso falla» también se conserva, salvo en un
    // contenedor (no falla por sí mismo) o un «Reintentar» que el paso nuevo
    // no admite (no llama a otro servicio).
    if (prev.on_error && !ON_ERROR_EXEMPT_ACTIONS.includes(next.type) && (readOnError(prev.on_error).mode !== 'retry' || isRetryableAction(next.type))) {
        out.on_error = prev.on_error;
    }
    // v0.1.522 — la nota y el apagado son del lugar en el flujo, no del tipo de paso.
    if (prev.note) out.note = prev.note;
    if (prev.disabled) out.disabled = true;
    if (next.type !== 'connector_action') return out;
    const nextApp = connectorApp(next, catalog);
    const nextKey = String(next.config.action_key ?? '');
    const params = integrationDef(nextApp)?.actions.find((a) => a.key === nextKey)?.params.map((p) => p.key) ?? null;
    let carried: Record<string, unknown> = {};
    if (prev.type === 'connector_action') {
        const prevValues = (prev.config.values ?? {}) as Record<string, unknown>;
        if (params) carried = Object.fromEntries(Object.entries(prevValues).filter(([k]) => params.includes(k)));
        else if (Number(prev.config.connection_id) === Number(next.config.connection_id)) carried = { ...prevValues };
    } else if (prev.type === 'call_webhook' && acceptsWasApiCalls(nextApp)) {
        const call = readWasApiCall(prev.config);
        const converted = call ? convertWasApiCall(call, prev.config, nextApp!) : null;
        if (converted?.ok) carried = Object.fromEntries(Object.entries(converted.values).filter(([k]) => !params || params.includes(k)));
    }
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(carried)) if (v !== undefined && v !== null && String(v) !== '') values[k] = String(v);
    return { ...out, config: { ...next.config, values: { ...values, ...((next.config.values ?? {}) as Record<string, string>) } } };
}

// ─────────────── v0.1.520 — El selector: grupos y buscador ───────────────

export type ActionGroupId = 'records' | 'message' | 'documents' | 'ai' | 'flow' | 'connected' | 'other';

/** En este orden se ven; el nombre dice para qué sirve el grupo. */
export const ACTION_GROUP_LABELS: Record<ActionGroupId, string> = {
    records: 'Trabajar con registros',
    message: 'Avisar y escribir',
    documents: 'Documentos, firmas y aprobaciones',
    ai: 'Inteligencia artificial',
    flow: 'Decidir, esperar y repetir',
    connected: 'Apps conectadas',
    other: 'Otros sistemas',
};

const GROUP_OF: Record<string, ActionGroupId> = {
    webhook_record: 'records',
    update_field: 'records',
    create_record: 'records',
    copy_record: 'records',
    find_records: 'records',
    upsert_record: 'records',
    bulk_edit: 'records',
    assign_round_robin: 'records',
    create_subtasks_from_template: 'records',
    add_comment: 'records',
    notify_in_app: 'message',
    send_email: 'message',
    reply_email: 'message',
    generate_pdf: 'documents',
    request_signature: 'documents',
    request_approval: 'documents',
    ask_ai: 'ai',
    ask_agent: 'ai',
    if_else: 'flow',
    switch: 'flow',
    stop_unless: 'flow',
    wait: 'flow',
    wait_approval: 'flow',
    for_each_linked: 'flow',
};

/** El grupo de un paso (para su color en el lienzo). */
export function actionGroupOf(type: string): ActionGroupId {
    return type === 'connector_action' ? 'connected' : (GROUP_OF[type] ?? 'other');
}

/** Otras palabras con que la gente busca lo mismo. */
const SEARCH_WORDS: Record<string, string> = {
    update_field: 'cambiar editar modificar estado valor',
    create_record: 'nuevo agregar tarea',
    copy_record: 'duplicar mover',
    find_records: 'consultar traer',
    upsert_record: 'sincronizar',
    assign_round_robin: 'responsable repartir persona turno',
    create_subtasks_from_template: 'tareas checklist',
    add_comment: 'nota',
    notify_in_app: 'notificacion notificar campana celular',
    send_email: 'correo mail mensaje',
    reply_email: 'correo responder ticket',
    generate_pdf: 'documento factura recibo contrato cuenta de cobro',
    request_signature: 'contrato firmar',
    call_webhook: 'api http zapier make n8n sistema externo',
    ask_ai: 'inteligencia artificial clasificar resumir',
    ask_agent: 'inteligencia artificial agente',
    if_else: 'condicion rama si no',
    switch: 'condicion casos ramas',
    stop_unless: 'condicion filtro parar',
    wait: 'pausa demora dias horas programar',
    wait_approval: 'pausa visto bueno',
    request_approval: 'visto bueno aprobar',
    for_each_linked: 'bucle cada uno',
};

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Las acciones del catálogo por grupos, filtradas por lo que se escribió (todas
 * las palabras, sin tildes ni mayúsculas, en el nombre, la descripción o la
 * app). Al buscar, primero las que se llaman así.
 */
export function groupActions(
    catalog: ActionMeta[],
    opts: { query?: string; exclude?: string[]; describe?: (slug: string) => string } = {},
): Array<{ id: ActionGroupId; actions: ActionMeta[] }> {
    const words = fold(opts.query ?? '').split(/\s+/).filter(Boolean);
    // Primero lo que se llama así (o se conoce por esa palabra); después, lo que sólo lo menciona.
    const rank = (a: ActionMeta): number => {
        const name = fold(`${a.label} ${a.connector ? a.connector.connection_name : (SEARCH_WORDS[a.slug] ?? '')}`);
        return words.every((w) => name.includes(w)) ? 0 : 1;
    };
    const place = Object.keys(GROUP_OF);
    const placeOf = (a: ActionMeta): number => (a.connector || !place.includes(a.slug) ? place.length : place.indexOf(a.slug));
    const matches = (a: ActionMeta): boolean => {
        if (opts.exclude?.includes(a.slug)) return false;
        if (words.length === 0) return true;
        const text = fold(
            [a.label, a.connector ? `${a.connector.connection_name} ${a.connector.description ?? ''}` : `${opts.describe?.(a.slug) ?? ''} ${SEARCH_WORDS[a.slug] ?? ''}`].join(' '),
        );
        return words.every((w) => text.includes(w));
    };
    const byGroup = new Map<ActionGroupId, ActionMeta[]>();
    for (const a of catalog.filter(matches)) {
        const id: ActionGroupId = a.connector ? 'connected' : (GROUP_OF[a.slug] ?? 'other');
        byGroup.set(id, [...(byGroup.get(id) ?? []), a]);
    }
    const order = Object.keys(ACTION_GROUP_LABELS) as ActionGroupId[];
    const out = order.filter((id) => byGroup.has(id)).map((id) => ({ id, actions: byGroup.get(id)!.sort((a, b) => placeOf(a) - placeOf(b)) }));
    if (words.length === 0) return out;
    for (const g of out) g.actions.sort((a, b) => rank(a) - rank(b));
    return out.sort((a, b) => rank(a.actions[0]!) - rank(b.actions[0]!));
}
