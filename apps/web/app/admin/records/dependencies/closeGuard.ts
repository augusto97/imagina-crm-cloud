import type { QueryClient } from '@tanstack/react-query';
import { doneRuleFor, isDoneValue, type RecordChecklists, type RecordDependencies } from '@imagina-base/shared';

import type { ConfirmOptions } from '@/components/ui/confirm-dialog';
import { dependencyKeys, fetchRecordDependencies } from '@/hooks/dependencyKeys';
import { checklistKeys } from '@/hooks/useChecklists';
import { canonicalListId, recordsKeys } from '@/hooks/useRecords';
import { subtasksQuery } from '@/hooks/useRecordView';
import { api } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity, RecordListResponse } from '@/types/record';

/**
 * A8 — «Aviso al cerrar»: pasar el estado de un registro a uno TERMINADO
 * (la misma regla de «Mi trabajo»: el select de estado y sus opciones cuya
 * etiqueta dice completado/hecho/cerrado…) mientras lo bloquean registros
 * abiertos pide confirmación: «Todavía está bloqueado por X, Y. ¿Cerrar
 * igual?». Corre dentro de `useUpdateRecord`, así vale igual en la celda de
 * la tabla, la ficha (modal, página y diseñada) y el kanban.
 *
 * Si la persona cancela, la edición no se manda y se lanza
 * `CloseCancelledError`: quien edita la reconoce con `isCloseCancelled` y
 * vuelve atrás sin mostrar un error.
 */
export class CloseCancelledError extends Error {
    /** El slug del campo de estado que NO se cambió (el resto de la edición sí puede reintentarse). */
    readonly statusSlug: string;
    constructor(statusSlug: string) {
        super(__('Se canceló el cierre.'));
        this.name = 'CloseCancelledError';
        this.statusSlug = statusSlug;
    }
}

export function isCloseCancelled(err: unknown): boolean {
    return err instanceof CloseCancelledError || (err instanceof Error && err.name === 'CloseCancelledError');
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

/** Lista legible en español: «A», «A y B», «A, B y C» (y «… y N más»). */
export function joinNames(names: string[], max = 4): string {
    if (names.length === 0) return '';
    const shown = names.slice(0, max);
    const rest = names.length - shown.length;
    if (rest > 0) return sprintf(__('%1$s y %2$d más'), shown.join(', '), rest);
    if (shown.length === 1) return shown[0]!;
    return `${shown.slice(0, -1).join(', ')} ${__('y')} ${shown[shown.length - 1]}`;
}

/** ¿Esta edición pasa el registro a «terminado»? (pura; la usan la guarda y los tests). */
export function closesRecord(fields: readonly FieldEntity[], values: Record<string, unknown>, current?: Record<string, unknown>): boolean {
    const rule = doneRuleFor(fields);
    if (!rule || !(rule.slug in values)) return false;
    if (!isDoneValue(rule, values[rule.slug])) return false;
    return !(current && isDoneValue(rule, current[rule.slug]));
}

/** Los bloqueantes abiertos, como se nombran en el aviso. */
export function openBlockerNames(deps: RecordDependencies): string[] {
    return deps.blocked_by.filter((l) => !l.done).map((l) => (l.title ? `«${l.title}»` : __('un registro que no puedes ver')));
}

/** Los campos de la lista desde el cache (`['fields', id|slug]`). */
function cachedFields(qc: QueryClient, ids: ReadonlySet<string>): FieldEntity[] | null {
    for (const id of ids) {
        const data = qc.getQueryData<FieldEntity[]>(['fields', id]);
        if (Array.isArray(data)) return data;
    }
    return null;
}

/** El registro tal como está en algún cache de la lista (listado, bundles, ficha). */
function cachedRecord(qc: QueryClient, ids: ReadonlySet<string>, id: number): (RecordEntity & { blocked_by_open?: number }) | null {
    const queries = qc.getQueriesData<unknown>({
        predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === 'records' && typeof q.queryKey[1] === 'string' && ids.has(q.queryKey[1]),
    });
    const hit = (rows: unknown): RecordEntity | null =>
        Array.isArray(rows) ? ((rows as RecordEntity[]).find((r) => r && r.id === id) ?? null) : null;
    for (const [, data] of queries) {
        if (!data || typeof data !== 'object') continue;
        const d = data as Record<string, unknown>;
        if (d.id === id && typeof d.fields === 'object') return d as unknown as RecordEntity;
        const found =
            hit(d.data) ??
            hit(d.records) ??
            hit(d.unscheduled) ??
            Object.values((d.expanded ?? {}) as Record<string, { records?: { data?: unknown } }>).reduce<RecordEntity | null>(
                (acc, e) => acc ?? hit(e?.records?.data),
                null,
            ) ??
            Object.values((d.cells ?? {}) as Record<string, { records?: unknown }>).reduce<RecordEntity | null>((acc, c) => acc ?? hit(c?.records), null);
        if (found) return found;
    }
    return null;
}

/**
 * v0.1.502 (A19) — Lo que falta antes de cerrar, en frases: los bloqueantes
 * abiertos, los ítems del checklist sin marcar y las subtareas abiertas.
 * Pura (la usan la guarda y los tests).
 */
export function pendingLines(blockers: string[], checklistOpen: number, subtasksOpen: number): string[] {
    const out: string[] = [];
    if (blockers.length > 0) out.push(sprintf(/* translators: %s: the open blockers */ __('Lo bloquea %s.'), joinNames(blockers)));
    if (checklistOpen > 0) {
        out.push(
            checklistOpen === 1
                ? __('Queda 1 ítem del checklist sin marcar.')
                : sprintf(/* translators: %d: number of items */ __('Quedan %d ítems del checklist sin marcar.'), checklistOpen),
        );
    }
    if (subtasksOpen > 0) {
        out.push(
            subtasksOpen === 1
                ? __('Queda 1 subtarea abierta.')
                : sprintf(/* translators: %d: number of subtasks */ __('Quedan %d subtareas abiertas.'), subtasksOpen),
        );
    }
    return out;
}

/** Las subtareas abiertas (las hijas cuyo estado no es «hecho» ni «cerrado»). */
async function openSubtasks(qc: QueryClient, listId: string | number, recordId: number, fields: readonly FieldEntity[]): Promise<number> {
    const rule = doneRuleFor(fields);
    const query = subtasksQuery(recordId);
    const res = await qc.fetchQuery({
        queryKey: recordsKeys.list(canonicalListId(qc, listId), query),
        queryFn: async () => {
            const r = await api.get<RecordEntity[]>(`/lists/${listId}/records`, { query: query as Record<string, unknown> });
            return { data: r.data, meta: r.meta } as unknown as RecordListResponse;
        },
        staleTime: 30_000,
    });
    const rows = (res as { data?: RecordEntity[] }).data ?? [];
    return rows.filter((r) => !(rule && isDoneValue(rule, r.fields[rule.slug]))).length;
}

/**
 * La guarda. No hace nada (y no pide nada a la red) salvo que la edición
 * cierre el registro; entonces junta lo que falta —registros abiertos que lo
 * bloquean, ítems del checklist sin marcar, subtareas abiertas (A19)— con los
 * datos del listado si los hay (si no, pregunta al servidor) y pide confirmar.
 */
export async function guardClose(
    qc: QueryClient,
    confirm: Confirm | null,
    /** Los identificadores de la lista (id y slug: las keys usan cualquiera). */
    ids: ReadonlySet<string>,
    listId: string | number,
    recordId: number,
    values: Record<string, unknown>,
): Promise<void> {
    const fields = cachedFields(qc, ids);
    if (!fields) return;
    const current = cachedRecord(qc, ids, recordId);
    if (!closesRecord(fields, values, current?.fields)) return;
    // El avance del checklist: el de la fila si lo trae; si no (la ficha guarda
    // el registro sin él), el de sus checklists (en cache o se piden una vez).
    const checklistOpen = current?.checklist
        ? Math.max(0, current.checklist.total - current.checklist.done)
        : await qc
              .fetchQuery({
                  queryKey: checklistKeys.forRecord(listId, recordId),
                  queryFn: async () => (await api.get<RecordChecklists>(`/lists/${listId}/records/${recordId}/checklists`)).data,
                  staleTime: 15_000,
              })
              .then((c) => Math.max(0, c.total - c.done))
              .catch(() => 0);
    // El listado ya dice cuántos bloqueantes abiertos y cuántas subtareas tiene: 0 = nada que preguntar.
    const [blockers, subtasksOpen] = await Promise.all([
        current && current.blocked_by_open === 0
            ? Promise.resolve<string[]>([])
            : qc
                  .fetchQuery({
                      queryKey: dependencyKeys.forRecord(listId, recordId),
                      queryFn: () => fetchRecordDependencies(listId, recordId),
                      staleTime: 0,
                  })
                  .then((deps: RecordDependencies) => openBlockerNames(deps))
                  .catch(() => [] as string[]), // Sin poder leerlas, no se frena la edición.
        current && !(current.subtask_count > 0)
            ? Promise.resolve(0)
            : openSubtasks(qc, listId, recordId, fields).catch(() => 0),
    ]);
    const lines = pendingLines(blockers, checklistOpen, subtasksOpen);
    if (lines.length === 0) return;
    const description = `${lines.join(' ')} ${__('¿Cerrar igual?')}`;
    const title = blockers.length > 0 ? __('Todavía está bloqueado') : __('Todavía tiene pendientes');
    const ok = confirm
        ? await confirm({ title, description, confirmLabel: __('Cerrar igual'), cancelLabel: __('Cancelar') })
        : window.confirm(description);
    if (!ok) throw new CloseCancelledError(doneRuleFor(fields)!.slug);
}
