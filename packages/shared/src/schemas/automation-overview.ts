import { z } from 'zod';
import { idSchema } from './common';

/**
 * v0.1.521 (E8) — Todas las automatizaciones de la empresa en una pantalla:
 * qué corre, qué falló, cuánto corre cada una, y pausar o activar varias.
 * Sin la configuración (que puede traer textos y conexiones): sólo lo que se
 * muestra en la fila.
 */
export const AUTOMATION_USAGE_DAYS = 30;

export interface AutomationOverviewRow {
    id: number;
    list_id: number;
    name: string;
    description: string | null;
    folder: string | null;
    trigger_type: string;
    /** El tipo de cada acción de primer nivel, en orden. */
    action_types: string[];
    is_active: boolean;
    updated_at: string;
    last_run: { status: string; error: string | null; at: string } | null;
    /** Corridas en pausa en un «Esperar». */
    waiting_runs: number;
    /** Corridas de los últimos 30 días y cuántas fallaron. */
    runs: number;
    failed: number;
}

export interface AutomationOverview {
    automations: AutomationOverviewRow[];
    lists: Array<{ id: number; name: string; slug: string; icon: string | null; color: string | null }>;
    /** Listas con automatizaciones que esta persona no puede ver enteras. */
    hidden_lists: number;
    /** Las activas de TODA la empresa y el tope del plan (null = sin tope). */
    active: number;
    max_active: number | null;
}

export const AUTOMATIONS_BULK_MAX = 200;
export const automationsActiveInputSchema = z.object({
    ids: z.array(idSchema).min(1).max(AUTOMATIONS_BULK_MAX),
    active: z.boolean(),
});
export type AutomationsActiveInput = z.infer<typeof automationsActiveInputSchema>;

export interface AutomationsActiveResult {
    updated: number[];
    failed: Array<{ id: number; name: string; message: string }>;
}
