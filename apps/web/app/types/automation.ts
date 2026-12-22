/**
 * Tipos del cliente para el módulo de Automatizaciones (CLAUDE.md §15 Fase 2).
 * Espejan las shapes que devuelve `/imagina-crm/v1/lists/{list}/automations`,
 * `/automations/{id}/runs`, `/triggers` y `/actions`.
 */

import type { ActionNote } from '@imagina-base/shared';

export type TriggerSlug = 'record_created' | 'record_updated' | string;

export type ActionSlug = 'update_field' | 'call_webhook' | string;

/**
 * Forma de las condiciones (trigger filter / action condition / if_else
 * branch). Acepta dos shapes — `ConditionEvaluator::matches` backend
 * detecta cuál es:
 *
 *  1. Legacy plano `{slug: value}` (eq-only). Compat 0.1.x → 0.18.x.
 *  2. Nuevo array `[{slug, op, value}]` con operadores (0.20.0+).
 *
 * El UI nuevo (`<ConditionEditor>`) siempre escribe el shape 2 y lee
 * cualquiera de los dos.
 */
export type ConditionData =
    | Record<string, unknown>
    | Array<{ slug: string; op: string; value: unknown }>;

export interface TriggerConfig {
    field_filters?: ConditionData;
    changed_fields?: string[];
    [key: string]: unknown;
}

export interface ActionSpec {
    type: ActionSlug;
    config: Record<string, unknown>;
    /**
     * Condición opcional. Si se define y la evaluación contra el
     * registro del trigger falla, la acción se omite con
     * `status: 'skipped'`. Misma shape que `TriggerConfig.field_filters`.
     */
    condition?: ConditionData;
    /**
     * v0.1.460 — «Si este paso falla»: detener (por defecto), seguir,
     * reintentar o hacer otros pasos (`actions`). Ver `readOnError` en shared.
     */
    on_error?: Record<string, unknown> | null;
    /** v0.1.522 — paso apagado: se salta (con lo que tiene adentro) sin perder su configuración. */
    disabled?: boolean;
    /** v0.1.522 — nota pegada al paso en el lienzo. */
    note?: ActionNote | null;
}

/**
 * Shape canónica del config de una acción `if_else`. El backend valida
 * recursivamente — `then_actions` y `else_actions` aceptan cualquier
 * acción válida (incluyendo otro `if_else`, hasta `MAX_IF_ELSE_DEPTH`
 * niveles).
 */
export interface IfElseActionConfig {
    condition: Record<string, unknown>;
    then_actions: ActionSpec[];
    else_actions: ActionSpec[];
    [key: string]: unknown;
}

export interface AutomationEntity {
    id: number;
    list_id: number;
    name: string;
    description: string | null;
    trigger_type: TriggerSlug;
    trigger_config: TriggerConfig;
    actions: ActionSpec[];
    is_active: boolean;
    /** v0.1.411 — carpeta del índice (sólo para ordenar; null = sin carpeta). */
    folder?: string | null;
    created_by: number;
    created_at: string;
    updated_at: string;
    /** v0.1.285 — la última corrida (sólo en el listado). */
    last_run?: { status: string; error: string | null; at: string } | null;
    /** v0.1.288 — corridas en pausa en un «Esperar» (sólo en el listado). */
    waiting_runs?: number;
}

export interface CreateAutomationInput {
    name: string;
    description?: string | null;
    trigger_type: TriggerSlug;
    trigger_config?: TriggerConfig;
    actions: ActionSpec[];
    is_active?: boolean;
}

export interface UpdateAutomationInput {
    name?: string;
    description?: string | null;
    trigger_type?: TriggerSlug;
    trigger_config?: TriggerConfig;
    actions?: ActionSpec[];
    is_active?: boolean;
    /** v0.1.288 — el guardado restaura esta versión (nota del historial). */
    restored_from?: number;
}

export interface TriggerMeta {
    slug: TriggerSlug;
    label: string;
    event: string;
    config_schema: Record<string, Record<string, unknown>>;
}

export interface ActionMeta {
    slug: ActionSlug;
    label: string;
    config_schema: Record<string, Record<string, unknown>>;
    /**
     * v0.1.198 — presente sólo en las acciones CON NOMBRE de un conector: el
     * ítem del menú no es un tipo sino una acción concreta de una conexión.
     */
    connector?: {
        connection_id: number;
        connection_name: string;
        action_key: string;
        description: string;
        /** v0.1.203 — app de la galería (para el logo); `null` = API personalizada. */
        integration_key?: string | null;
    };
}

/** v0.1.460 — `with_errors`: falló un paso cuyo «Si este paso falla» decía seguir o hacer otros pasos. */
export type AutomationRunStatus = 'pending' | 'running' | 'success' | 'failed' | 'with_errors' | 'waiting' | 'cancelled';

export type ActionLogStatus = 'success' | 'failed' | 'skipped';

export interface ActionLogEntry {
    action: string;
    status: ActionLogStatus;
    message: string | null;
    details: Record<string, unknown>;
}

export interface AutomationRunEntity {
    id: number;
    automation_id: number;
    list_id: number;
    record_id: number | null;
    /** v0.1.520 — el nombre del registro (null si se borró o no tiene). */
    record_title?: string | null;
    status: AutomationRunStatus;
    trigger_context: Record<string, unknown> | null;
    actions_log: ActionLogEntry[];
    error: string | null;
    retries: number;
    started_at: string | null;
    finished_at: string | null;
    created_at: string | null;
    /** v0.1.288 — una corrida en espera sigue a esta hora. */
    resume_at?: string | null;
}
