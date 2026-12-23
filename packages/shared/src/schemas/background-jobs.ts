import { z } from 'zod';
import { idSchema } from './common';
import { filterTreeSchema } from './filter';
import { BULK_EDIT_MAX_OPERATIONS, BULK_EDIT_MAX_TARGET, bulkOperationSchema } from './bulk-edit';
import { BULK_STRUCTURE_ACTIONS } from './bulk-structure';
import { IMPORT_BACKGROUND_MAX_ROWS, importCsvRunSchema, importUpdateSchema } from './import';

/**
 * v0.1.526 (ADR-S128) — Trabajos en SEGUNDO PLANO: lo que antes obligaba a
 * dejar la ventana abierta (importar, editar en bloque, exportar una lista
 * grande) lo hace el servidor. Cada trabajo es de UNA persona, guarda su avance
 * (sobrevive a un reinicio), se puede detener y avisa en la campana al terminar.
 */
export const BACKGROUND_JOB_KINDS = ['import_create', 'import_update', 'bulk_edit', 'bulk_structure', 'bulk_revert', 'export'] as const;
export type BackgroundJobKind = (typeof BACKGROUND_JOB_KINDS)[number];

export const BACKGROUND_JOB_STATUSES = ['queued', 'running', 'done', 'failed', 'cancelled'] as const;
export type BackgroundJobStatus = (typeof BACKGROUND_JOB_STATUSES)[number];

/** Con más filas o registros que esto, la app usa el segundo plano; con menos, responde en el momento. */
export const BACKGROUND_FROM = 300;
/** Desde cuántos registros una exportación se arma en segundo plano. */
export const BACKGROUND_EXPORT_FROM = 5_000;
/** Cuántos trabajos puede tener una persona esperando o en marcha a la vez. */
export const BACKGROUND_MAX_ACTIVE = 5;
/** Días que se guarda el archivo que dejó un trabajo. */
export const BACKGROUND_FILE_DAYS = 7;
/** Días que se guarda el trabajo (y su resultado). */
export const BACKGROUND_KEEP_DAYS = 30;
/** Fallas que se listan en el resultado (el total se cuenta aparte y el archivo las trae todas). */
export const BACKGROUND_MAX_FAILURES = 200;

const listRef = z.string().trim().min(1).max(190);
const jobIds = z.array(idSchema).min(1).max(BULK_EDIT_MAX_TARGET);

export const createBackgroundJobSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('import_create'),
            list: listRef,
            /** El nombre del archivo, para reconocer el trabajo en la bandeja. */
            file_name: z.string().trim().max(200).optional(),
            input: importCsvRunSchema,
        })
        .strict(),
    z
        .object({
            kind: z.literal('import_update'),
            list: listRef,
            file_name: z.string().trim().max(200).optional(),
            input: importUpdateSchema,
        })
        .strict(),
    z
        .object({
            kind: z.literal('bulk_edit'),
            list: listRef,
            ids: jobIds,
            operations: z.array(bulkOperationSchema).min(1).max(BULK_EDIT_MAX_OPERATIONS),
        })
        .strict(),
    z
        .object({
            kind: z.literal('bulk_structure'),
            list: listRef,
            ids: jobIds,
            action: z.enum(BULK_STRUCTURE_ACTIONS),
            parent_id: idSchema.nullable().optional(),
            include_subtasks: z.boolean().default(false),
        })
        .strict(),
    z
        .object({
            kind: z.literal('bulk_revert'),
            list: listRef,
            edit_id: idSchema,
            // Se deshace entero lo que se pudo hacer: una importación abarca más que una edición.
            item_ids: z.array(idSchema).min(1).max(IMPORT_BACKGROUND_MAX_ROWS),
            /** También lo que cambió después (lo eligió la persona en la vista previa). */
            force: z.boolean().default(false),
        })
        .strict(),
    z
        .object({
            kind: z.literal('export'),
            list: listRef,
            format: z.enum(['csv', 'xlsx']),
            fields: z.array(idSchema).max(1000).default([]),
            delimiter: z.enum([',', ';']).default(','),
            with_bom: z.boolean().default(true),
            filter_tree: filterTreeSchema.optional(),
            search: z.string().max(200).optional(),
            sort: z.string().max(500).optional(),
            subtasks: z.boolean().default(true),
            sheet: z.string().max(200).optional(),
            with_id: z.boolean().default(false),
            freeze: z.number().int().min(0).max(20).default(0),
        })
        .strict(),
]);
export type CreateBackgroundJobInput = z.infer<typeof createBackgroundJobSchema>;
/** Lo que se escribe al pedirlo (los valores por defecto se pueden omitir). */
export type CreateBackgroundJobRequest = z.input<typeof createBackgroundJobSchema>;

/** Un registro (o una fila del archivo) que no se pudo hacer, y por qué. */
export interface BackgroundJobFailure {
    /** Id del registro, o número de fila del archivo. */
    ref: number;
    message: string;
}

/** Lo que dejó un cambio en bloque, una reversión o una actualización desde archivo. */
export interface BackgroundJobCounts {
    changed: number;
    created: number;
    unchanged: number;
    /** Filas del archivo que no encontraron su registro. */
    unmatched: number;
    failed: number;
    /** Las primeras (`BACKGROUND_MAX_FAILURES`). */
    failures: BackgroundJobFailure[];
}

export interface BackgroundJobFile {
    name: string;
    size: number;
    /** `null` cuando no se cuentan filas. */
    rows: number | null;
    expires_at: string;
}

export interface BackgroundJobDto {
    id: number;
    kind: BackgroundJobKind;
    /** «Importar 4.200 filas de clientes.xlsx». */
    title: string;
    list: { id: number; slug: string; name: string } | null;
    status: BackgroundJobStatus;
    done: number;
    /** 0 = todavía no se sabe. */
    total: number;
    /** Se pidió detenerlo y todavía está terminando la tanda en curso. */
    stopping: boolean;
    error: string | null;
    /** `import_create`: `ImportCsvRunResult`; el resto, `BackgroundJobCounts`. */
    result: Record<string, unknown> | null;
    /** La exportación pedida, o las filas del archivo que quedaron por corregir. */
    file: BackgroundJobFile | null;
    /** El cambio queda en el historial: se puede deshacer con este id. */
    edit_id: number | null;
    created_at: string;
    started_at: string | null;
    finished_at: string | null;
}

export function backgroundJobActive(status: BackgroundJobStatus): boolean {
    return status === 'queued' || status === 'running';
}

/** Avance 0-100; `null` cuando todavía no se sabe cuánto falta. */
export function backgroundJobPercent(job: Pick<BackgroundJobDto, 'done' | 'total' | 'status'>): number | null {
    if (job.status === 'done') return 100;
    if (job.total <= 0) return null;
    return Math.max(0, Math.min(100, Math.floor((job.done / job.total) * 100)));
}

/**
 * Cuánto falta, a partir de lo que ya tardó (segundos). `null` con muy poco
 * avance: un número al azar es peor que ninguno.
 */
export function backgroundJobEta(job: Pick<BackgroundJobDto, 'done' | 'total' | 'status' | 'started_at'>, now: number): number | null {
    if (job.status !== 'running' || !job.started_at || job.total <= 0 || job.done <= 0) return null;
    const elapsed = (now - Date.parse(job.started_at)) / 1000;
    if (elapsed < 5 || job.done / job.total < 0.03) return null;
    return Math.max(1, Math.round((elapsed / job.done) * (job.total - job.done)));
}
