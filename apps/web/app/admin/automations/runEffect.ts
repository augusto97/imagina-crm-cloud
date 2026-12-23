import type { ActionLogEntry, AutomationRunEntity } from '@/types/automation';

/** Pasos que sólo deciden el camino: por sí solos no cambian ni envían nada. */
const FLOW_ONLY = new Set(['if_else', 'switch', 'stop_unless', 'wait', 'wait_approval']);

/** Una repetición sin ningún vinculado tampoco hizo nada. */
const emptyLoop = (e: ActionLogEntry): boolean => e.action === 'for_each_linked' && Number((e.details as { total?: unknown } | undefined)?.total ?? 1) === 0;

/**
 * v0.1.525 — ¿La corrida terminó bien pero no hizo nada? Pasa cuando ningún
 * paso cumplió su condición. Antes se leía «Éxito», igual que una que sí
 * trabajó, y quien esperaba (por ejemplo) una factura no se enteraba.
 */
export function runDidNothing(run: Pick<AutomationRunEntity, 'status' | 'actions_log'>): boolean {
    if (run.status !== 'success' || run.actions_log.length === 0) return false;
    return !run.actions_log.some((e) => e.status !== 'skipped' && !FLOW_ONLY.has(e.action) && !emptyLoop(e));
}
