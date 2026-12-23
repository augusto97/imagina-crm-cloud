import { z } from 'zod';
import { idSchema } from './common';

/**
 * Import de filas a una lista existente (CONTRACT §11). El cliente parsea el
 * CSV/JSON y envía filas (columna→valor string) + un mapeo columna→field_id.
 * El backend valida cada valor con el validador compartido y hace bulk insert.
 */
export const importRowsSchema = z.object({
    /** Mapa columna del archivo → field_id destino. */
    mapping: z.record(z.string(), idSchema),
    /** Filas: cada una es columna → valor (string, como viene del CSV). */
    rows: z.array(z.record(z.string(), z.string())).min(1).max(10_000),
});
export type ImportRowsInput = z.infer<typeof importRowsSchema>;

export const importRowErrorSchema = z.object({
    row: z.number().int().nonnegative(),
    field: z.string(),
    message: z.string(),
});
export type ImportRowError = z.infer<typeof importRowErrorSchema>;

export const importResultSchema = z.object({
    imported: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    errors: z.array(importRowErrorSchema),
});
export type ImportResult = z.infer<typeof importResultSchema>;

// --- Import CSV en dos pasos (preview + run), paridad con el plugin ---------
// El cliente sube el CSV inline en `body.csv` (no multipart — CSVs típicos
// < 2 MB, el `bodyLimit` de Fastify acota). El flujo es el del ImportDialog
// del fork: preview (cabeceras + muestra + sugerencias) → run (mapping por
// columna→slug + campos nuevos on-the-fly).

/**
 * v0.1.299 — De dónde salió el texto del import. `xlsx`: lo convirtió el
 * navegador desde una planilla de Excel (`xlsxSheetToImportTable`), con los
 * números sin separador de miles y con el decimal de la empresa, y las fechas
 * y horas en el reloj de pared de la empresa: el servidor lo lee entonces con
 * el FORMATO REGIONAL y la ZONA de la empresa (como el pegar de la tabla). El
 * CSV conserva la lectura histórica.
 */
export const IMPORT_SOURCES = ['csv', 'xlsx'] as const;
/** Opcional: sin `source` es un CSV (lo que mandan los clientes de siempre). */
export const importSourceSchema = z.enum(IMPORT_SOURCES).optional();
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/**
 * v0.1.526 — Dónde está cada fila en la PLANILLA. Al pasar una hoja a texto se
 * pierden las filas de arriba (un título) y las vacías del medio: la fila 2 del
 * texto puede ser la 5 de Excel. Son los puntos donde cambia la diferencia,
 * `[fila del texto, fila de la planilla]` en orden; sin esto, coinciden.
 */
export const IMPORT_ROW_MAP_MAX = 2_000;
export const importRowMapSchema = z.array(z.tuple([z.number().int().min(1), z.number().int().min(1)])).max(IMPORT_ROW_MAP_MAX).optional();
export type ImportRowMap = z.infer<typeof importRowMapSchema>;

/** La fila como se ve en la planilla (0 = el archivo entero, no una fila). */
export function sheetRowOf(map: ImportRowMap, row: number): number {
    if (!map || map.length === 0 || row <= 0) return row;
    let lo = 0;
    let hi = map.length - 1;
    let found: [number, number] | null = null;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const at = map[mid]!;
        if (at[0] <= row) {
            found = at;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return found ? row - found[0] + found[1] : row;
}

/** Arma el mapa con la fila de la planilla de cada fila de datos; `undefined` si coinciden (o son demasiados saltos). */
export function buildImportRowMap(sheetRows: readonly number[]): ImportRowMap {
    const out: Array<[number, number]> = [];
    let diff = 0;
    for (let i = 0; i < sheetRows.length; i++) {
        const row = i + 2;
        const at = sheetRows[i]!;
        if (at - row === diff) continue;
        diff = at - row;
        out.push([row, at]);
        if (out.length > IMPORT_ROW_MAP_MAX) return undefined;
    }
    return out.length > 0 ? out : undefined;
}

export const importCsvPreviewSchema = z.object({
    csv: z.string().min(1),
    /**
     * v0.1.219 — `update`: el archivo es para ACTUALIZAR registros que ya
     * existen (también en una lista de la tienda, donde crear no se puede).
     */
    mode: z.enum(['create', 'update']).default('create'),
    source: importSourceSchema,
});
export type ImportCsvPreviewInput = z.infer<typeof importCsvPreviewSchema>;

/** Tipos que la UI permite crear on-the-fly durante un import. */
export const IMPORT_CREATABLE_TYPES = [
    'text',
    'long_text',
    'number',
    'currency',
    'select',
    'multi_select',
    'date',
    'datetime',
    'checkbox',
    'url',
    'email',
    // v0.1.299 — el diálogo los ofrecía (y el detector sugiere `phone`) pero
    // el schema los rechazaba: una lista nueva desde un archivo con teléfonos
    // fallaba con «Datos inválidos».
    'phone',
    'rating',
    'percent',
    'duration',
] as const;

export const importCsvNewFieldSchema = z.object({
    csv_column_index: z.number().int().nonnegative(),
    label: z.string().trim().min(1).max(190),
    type: z.enum(IMPORT_CREATABLE_TYPES),
});
export type ImportCsvNewField = z.infer<typeof importCsvNewFieldSchema>;

/** Filas de un archivo importado de una vez (sin segundo plano). */
export const IMPORT_MAX_ROWS = 5_000;
/** Filas de un archivo importado en segundo plano. */
export const IMPORT_BACKGROUND_MAX_ROWS = 50_000;

/**
 * v0.1.526 — Qué hacer con una celda que no se puede leer (una fecha escrita
 * «por definir», un monto «N/A»): `empty` importa la fila sin ese dato, `skip`
 * deja la fila afuera. Sin elegir, lo de siempre: lo que no se entiende queda
 * vacío y lo que no cumple el tipo deja la fila afuera.
 */
export const IMPORT_ON_INVALID = ['empty', 'skip'] as const;
export type ImportOnInvalid = (typeof IMPORT_ON_INVALID)[number];

export const importCsvRunSchema = z.object({
    csv: z.string().min(1),
    /** Mapa índice de columna (como string JSON) → slug del campo destino. */
    mapping: z.record(z.string(), z.string().min(1)),
    new_fields: z.array(importCsvNewFieldSchema).max(100).default([]),
    source: importSourceSchema,
    row_map: importRowMapSchema,
    on_invalid: z.enum(IMPORT_ON_INVALID).optional(),
});
export type ImportCsvRunInput = z.infer<typeof importCsvRunSchema>;

/** Una celda del archivo que no se puede guardar en su campo. */
export interface ImportCellProblem {
    /** La fila como se ve en la planilla (la 1 es el encabezado). */
    row: number;
    column_index: number;
    header: string;
    field_label: string;
    field_type: string;
    raw: string;
    message: string;
}

/** Una fila que no puede entrar aunque se vacíen sus celdas con problema. */
export interface ImportRowProblem {
    row: number;
    message: string;
}

/** Los problemas de una columna, contados por valor («N/A» en 8 filas). */
export interface ImportColumnProblems {
    column_index: number;
    header: string;
    field_label: string;
    field_type: string;
    message: string;
    count: number;
    values: Array<{ raw: string; count: number }>;
}

/** Revisión de un archivo ANTES de importarlo: no escribe nada. */
export interface ImportCheckResult {
    total_rows: number;
    /** Filas que entran tal cual. */
    ready: number;
    /** Filas con alguna celda que no se puede guardar (la persona elige qué hacer). */
    with_problems: number;
    /** Filas que no entran de ninguna manera (falta un obligatorio, valor repetido…). */
    blocked: number;
    /** Filas sin ningún dato en las columnas elegidas. */
    empty: number;
    columns: ImportColumnProblems[];
    /** Las primeras (`IMPORT_CHECK_LIST`). */
    cells: ImportCellProblem[];
    rows: ImportRowProblem[];
    /** Opciones que se van a crear, por campo (a veces son errores de tipeo). */
    new_options: Array<{ field_label: string; options: string[] }>;
    /** Avisos del archivo entero (columnas que se ignoran y por qué). */
    notes: string[];
    truncated: boolean;
    /** Por qué no entra en el plan (`null` = entra). */
    plan_error: string | null;
}
/** Cuántos problemas se listan uno por uno en la revisión. */
export const IMPORT_CHECK_LIST = 100;

export interface ImportCsvPreviewResult {
    headers: string[];
    sample: string[][];
    total_rows: number;
    /** índice de columna (string) → slug sugerido. */
    suggested_mapping: Record<string, string>;
    /** índice de columna (string) → tipo de campo inferido de la muestra. */
    suggested_types: Record<string, string>;
    fields: Array<{ id: number; slug: string; label: string; type: string; is_required: boolean }>;
}

export interface ImportCsvCellWarning {
    row: number;
    column_index: number;
    header: string;
    field_slug: string;
    field_label: string;
    field_type: string;
    raw: string;
    reason: 'coerce_empty' | 'invalid';
    /** v0.1.526 — qué se esperaba, en palabras simples. */
    message?: string;
}

export interface ImportCsvUnmappedColumn {
    column_index: number;
    header: string;
    rows_with_data: number;
    sample: string;
}

/**
 * Columnas ESPECIALES del mapeo de import (v0.1.132 — jerarquía de subtareas).
 * No son campos: viajan en el mismo `mapping` (columna → destino) porque el
 * diálogo ya lo tiene armado, y no pueden colisionar con un slug real porque
 * todo slug de campo empieza con letra (`SLUG_REGEX`).
 *
 * - `__id`     — el identificador de la fila EN EL ARCHIVO. Sirve para que
 *                `__parent` pueda referirse a otra fila del mismo archivo.
 * - `__parent` — de quién es subtarea esta fila: o un `__id` del archivo, o el
 *                id real de un registro que ya existe en la lista.
 */
export const IMPORT_ID_COLUMN = '__id';
export const IMPORT_PARENT_COLUMN = '__parent';

/** Cabeceras que emite el export CSV cuando la lista tiene subtareas. */
export const EXPORT_ID_HEADER = 'ID';
export const EXPORT_PARENT_HEADER = 'Subtarea de';

export interface ImportCsvRunResult {
    imported: number;
    skipped: number;
    /** Filas que quedaron colgadas de un padre (v0.1.132). */
    linked_subtasks: number;
    errors: Array<{ row: number; message: string }>;
    truncated: boolean;
    created_fields: Array<{ slug: string; label: string; type: string }>;
    /** slug del campo → opciones añadidas automáticamente al select. */
    expanded_options: Record<string, Array<{ value: string; label: string }>>;
    cell_warnings: ImportCsvCellWarning[];
    unmapped_columns_with_data: ImportCsvUnmappedColumn[];
    /** v0.1.526 — la importación queda en el historial de cambios masivos: se puede deshacer. */
    edit_id?: number | null;
    /** Cuántas hubo en total (las listas se cortan en un trabajo en segundo plano). */
    error_count?: number;
    warning_count?: number;
}


// --- Actualizar desde CSV (v0.1.219) ----------------------------------------
// El archivo no crea registros: los EMPAREJA con los que ya existen por una
// columna clave (el ID de la app, o un campo como el SKU o el email) y cambia
// sólo las columnas mapeadas. Con `upsert`, lo que no empareja se crea.

/** Emparejar por el id del registro en la app (la columna «ID» del export). */
export const IMPORT_MATCH_BY_ID = '__id';
/** Filas por pedido al aplicar (el cliente muestra el avance). */
export const IMPORT_UPDATE_CHUNK = 200;
/** Filas por archivo. v0.1.526 — con más de `BACKGROUND_FROM`, en segundo plano. */
export const IMPORT_UPDATE_MAX_ROWS = 20_000;
/** Tipos que sirven de columna clave. */
// v0.1.300 — también el ID automático («TCK-0042»): la clave natural de un ticket.
export const IMPORT_MATCH_TYPES = ['text', 'email', 'phone', 'url', 'number', 'autonumber'] as const;

export const importUpdateSchema = z.object({
    csv: z.string().min(1),
    /** índice de columna (string) → slug del campo que actualiza. */
    mapping: z.record(z.string(), z.string().min(1)),
    /** Con qué columna del archivo se empareja y contra qué (`__id` o el slug de un campo). */
    match: z.object({
        column_index: z.number().int().nonnegative(),
        by: z.string().trim().min(1).max(190),
    }),
    /** `update`: lo que no empareja se informa; `upsert`: se crea. */
    mode: z.enum(['update', 'upsert']).default('update'),
    /** Una celda vacía VACÍA el campo (si no, se deja como está). */
    clear_empty: z.boolean().default(false),
    /** Aplicar: qué tramo del archivo procesa este pedido (0 = primera fila de datos). */
    row_offset: z.number().int().nonnegative().default(0),
    row_limit: z.number().int().positive().max(IMPORT_UPDATE_CHUNK).optional(),
    /** La edición del historial (v0.1.218): la primera tanda la abre, las siguientes la repiten. */
    edit_id: idSchema.optional(),
    source: importSourceSchema,
    row_map: importRowMapSchema,
});
export type ImportUpdateInput = z.infer<typeof importUpdateSchema>;

export interface ImportUpdateChange {
    label: string;
    before: string;
    after: string;
}

export interface ImportUpdatePreview {
    total_rows: number;
    /** Filas que encontraron su registro. */
    matched: number;
    /** De las emparejadas: las que cambian algo / las que ya estaban así. */
    changed: number;
    unchanged: number;
    /** Filas sin registro (con `upsert`, se crean). */
    unmatched: number;
    to_create: number;
    error_count: number;
    errors: Array<{ row: number; message: string }>;
    unmatched_sample: Array<{ row: number; key: string }>;
    sample: Array<{ row: number; title: string; changes: ImportUpdateChange[] }>;
    /** El archivo pasa del máximo: se procesan las primeras filas. */
    truncated: boolean;
}

export interface ImportUpdateResult {
    updated: number;
    created: number;
    unchanged: number;
    unmatched: number;
    failed: Array<{ row: number; message: string }>;
    edit_id: number | null;
    /** v0.1.526 — las filas que no encontraron su registro. */
    unmatched_rows?: number[];
}
