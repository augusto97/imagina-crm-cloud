import { backgroundJobActive, backgroundJobEta, type BackgroundJobCounts, type BackgroundJobDto, type ImportCsvRunResult } from '@imagina-base/shared';

import { formatBytes } from '@/components/files/filePreview';
import { __, _n, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';

/**
 * v0.1.526 — Los textos de un trabajo en segundo plano, en un solo lugar: los
 * usan el diálogo que lo lanzó, la bandeja de la barra y la página de tareas.
 */

/** Las cuentas de cualquier trabajo, con los mismos nombres. */
export function jobCounts(job: Pick<BackgroundJobDto, 'kind' | 'result'>): BackgroundJobCounts | null {
    if (!job.result) return null;
    if (job.kind === 'import_create') {
        const r = job.result as unknown as ImportCsvRunResult;
        return {
            changed: 0,
            created: r.imported ?? 0,
            unchanged: 0,
            unmatched: 0,
            failed: r.error_count ?? r.errors?.length ?? 0,
            failures: (r.errors ?? []).map((e) => ({ ref: e.row, message: e.message })),
        };
    }
    const c = job.result as unknown as Partial<BackgroundJobCounts>;
    return {
        changed: c.changed ?? 0,
        created: c.created ?? 0,
        unchanged: c.unchanged ?? 0,
        unmatched: c.unmatched ?? 0,
        failed: c.failed ?? 0,
        failures: c.failures ?? [],
    };
}

const n = (one: string, many: string, count: number): string => sprintf(_n(one, many, count), formatNumber(count));

/** «4.150 registros nuevos · 50 filas sin importar». Vacío si no hay nada que contar. */
export function jobResultText(job: BackgroundJobDto): string {
    if (job.kind === 'export') {
        if (!job.file) return '';
        return [job.file.rows !== null ? n('%s registro', '%s registros', job.file.rows) : '', formatBytes(job.file.size)].filter(Boolean).join(' · ');
    }
    const c = jobCounts(job);
    if (!c) return '';
    const parts: string[] = [];
    switch (job.kind) {
        case 'import_create':
            parts.push(n('%s registro nuevo', '%s registros nuevos', c.created));
            break;
        case 'bulk_revert':
            parts.push(n('%s registro volvió atrás', '%s registros volvieron atrás', c.changed));
            if (c.unchanged > 0) parts.push(n('%s quedó como estaba (cambió después)', '%s quedaron como estaban (cambiaron después)', c.unchanged));
            break;
        case 'bulk_structure':
            parts.push(c.created > 0 ? n('%s registro creado', '%s registros creados', c.created) : n('%s registro', '%s registros', c.changed));
            if (c.unchanged > 0) parts.push(n('%s ya estaba así', '%s ya estaban así', c.unchanged));
            break;
        default:
            parts.push(n('%s registro cambiado', '%s registros cambiados', c.changed));
            if (c.created > 0) parts.push(n('%s creado', '%s creados', c.created));
            if (c.unchanged > 0) parts.push(n('%s ya estaba así', '%s ya estaban así', c.unchanged));
            if (c.unmatched > 0) parts.push(n('%s fila sin su registro', '%s filas sin su registro', c.unmatched));
    }
    if (c.failed > 0) {
        const rows = job.kind === 'import_create' || job.kind === 'import_update';
        parts.push(rows ? n('%s fila con problema', '%s filas con problema', c.failed) : n('%s con problema', '%s con problema', c.failed));
    }
    return parts.join(' · ');
}

export function etaText(seconds: number): string {
    if (seconds < 60) return __('falta menos de un minuto');
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return sprintf(_n('falta cerca de %d minuto', 'faltan cerca de %d minutos', minutes), minutes);
    const hours = Math.round(minutes / 60);
    return sprintf(_n('falta cerca de %d hora', 'faltan cerca de %d horas', hours), hours);
}

/** La línea del avance: «1.200 de 4.200 · faltan cerca de 2 minutos». */
export function jobProgressText(job: BackgroundJobDto, now: number): string {
    if (job.stopping) return __('Deteniendo: termina la tanda que está en curso…');
    if (job.status === 'queued') return __('En espera: empieza en unos segundos…');
    if (job.total <= 0) return __('Preparando…');
    const done = sprintf(__('%1$s de %2$s'), formatNumber(job.done), formatNumber(job.total));
    if (job.done >= job.total) return `${done} · ${__('terminando…')}`;
    const eta = backgroundJobEta(job, now);
    return eta === null ? done : `${done} · ${etaText(eta)}`;
}

export type JobTone = 'active' | 'ok' | 'warn' | 'error' | 'muted';

export function jobTone(job: BackgroundJobDto): JobTone {
    if (backgroundJobActive(job.status)) return 'active';
    if (job.status === 'failed') return 'error';
    if (job.status === 'cancelled') return 'muted';
    const c = jobCounts(job);
    return c && (c.failed > 0 || c.unmatched > 0) ? 'warn' : 'ok';
}

export function jobStatusText(job: BackgroundJobDto): string {
    switch (job.status) {
        case 'queued':
            return __('En espera');
        case 'running':
            return job.stopping ? __('Deteniendo') : __('En curso');
        case 'failed':
            return __('No se pudo terminar');
        case 'cancelled':
            return __('Detenida');
        case 'done':
            return jobTone(job) === 'warn' ? __('Terminó, con filas por revisar') : __('Terminó');
    }
}

/** El título de «Deshacer», según lo que se hizo. */
export function jobUndoLabel(job: Pick<BackgroundJobDto, 'kind'>): string {
    return job.kind === 'import_create' ? __('Deshacer esta importación') : __('Deshacer');
}

/** El nombre del archivo que dejó, según para qué sirve. */
export function jobFileLabel(job: Pick<BackgroundJobDto, 'kind' | 'file' | 'result'>): string {
    if (job.kind === 'export') return __('Descargar');
    const rows = job.file?.rows ?? null;
    // El archivo tiene un tope de filas: si no están todas, se dice.
    if (rows !== null && rows > 0 && rows < (jobCounts(job)?.failed ?? 0)) return sprintf(__('Descargar las primeras %s filas por corregir'), formatNumber(rows));
    return rows !== null && rows > 0 ? n('Descargar la fila por corregir', 'Descargar las %s filas por corregir', rows) : __('Descargar las filas por corregir');
}
