import { randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { Inject, Injectable } from '@nestjs/common';
import {
    BACKGROUND_MAX_FAILURES,
    BULK_REVERT_CHUNK,
    IMPORT_BACKGROUND_MAX_ROWS,
    IMPORT_UPDATE_CHUNK,
    type BackgroundJobCounts,
    type BackgroundJobKind,
    sheetRowOf,
} from '@imagina-base/shared';
import { and, eq, gte, inArray } from 'drizzle-orm';
import { records } from '../db/schema';
import { ExportService } from '../export/export.service';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage';
import { ImportService, type ImportRun, type ImportRunState } from '../import/import.service';
import { ImportUpdateService, type ImportUpdateContext } from '../import/import-update.service';
import { buildProblemFile } from '../import/problem-file';
import { BulkEditService } from '../records/bulk-edit.service';
import { BulkHistoryService } from '../records/bulk-history.service';
import { BulkStructureService } from '../records/bulk-structure.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import type { JobFinish, JobHandler, JobInput, JobStep } from './job-types';

/** Registros por paso: pocos, para que el avance se mueva y detenerlo responda rápido. */
const STEP = 100;
const INTERRUPTED = 'El servidor se reinició justo cuando se cambiaba este registro: revisa si quedó bien.';

type Counts = BackgroundJobCounts;

const emptyCounts = (): Counts => ({ changed: 0, created: 0, unchanged: 0, unmatched: 0, failed: 0, failures: [] });

function addFailures(c: Counts, list: ReadonlyArray<{ ref: number; message: string }>): void {
    c.failed += list.length;
    for (const f of list) if (c.failures.length < BACKGROUND_MAX_FAILURES) c.failures.push(f);
}

const n = (v: number): string => v.toLocaleString('es-CO');
const plural = (v: number, one: string, many: string): string => `${n(v)} ${v === 1 ? one : many}`;

function countsSummary(c: Counts, verb: { one: string; many: string }): string {
    const parts = [plural(c.changed, verb.one, verb.many)];
    if (c.created > 0) parts.push(plural(c.created, 'creado', 'creados'));
    if (c.unchanged > 0) parts.push(`${n(c.unchanged)} ya estaban así`);
    if (c.unmatched > 0) parts.push(`${n(c.unmatched)} sin encontrar`);
    if (c.failed > 0) parts.push(`${n(c.failed)} con error`);
    return parts.join(' · ');
}

/** Los trabajos que recorren una lista de ids por tandas (editar, mover, duplicar, borrar, deshacer). */
interface IdsState {
    offset: number;
    counts: Counts;
    edit_id: number | null;
    /** Cuándo empezó la tanda en curso: lo que se tocó después pudo ser de ella. */
    since: string;
}

/**
 * v0.1.526 (ADR-S128) — Qué hace cada trabajo en segundo plano. Todos pasan por
 * los MISMOS servicios que la acción hecha a mano: permisos por fila, reglas,
 * bitácora, automatizaciones e historial para deshacer.
 */
@Injectable()
export class JobHandlers {
    private readonly byKind: Record<BackgroundJobKind, JobHandler>;

    constructor(
        private readonly tenantDb: TenantDb,
        private readonly importer: ImportService,
        private readonly updater: ImportUpdateService,
        private readonly bulkEdit: BulkEditService,
        private readonly bulkStructure: BulkStructureService,
        private readonly history: BulkHistoryService,
        private readonly exporter: ExportService,
        @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    ) {
        this.byKind = {
            import_create: { step: (c) => this.importStep(c), stop: (c) => this.importStop(c) },
            import_update: { step: (c) => this.updateStep(c), stop: (c) => this.updateStop(c) },
            bulk_edit: this.idsHandler({ one: 'registro cambiado', many: 'registros cambiados' }, (c, ids, st) => this.editTranche(c, ids, st)),
            bulk_structure: this.idsHandler(null, (c, ids, st) => this.structureTranche(c, ids, st)),
            bulk_revert: this.idsHandler({ one: 'fila vuelta atrás', many: 'filas vueltas atrás' }, (c, ids, st) => this.revertTranche(c, ids, st)),
            export: { step: (c) => this.exportStep(c), stop: async () => ({ summary: 'La exportación se detuvo.', result: null }) },
        };
    }

    for(kind: BackgroundJobKind): JobHandler {
        return this.byKind[kind];
    }

    // ── Por ids ─────────────────────────────────────────────────────────────

    private idsHandler(verb: { one: string; many: string } | null, tranche: (ctx: JobStep, ids: number[], st: IdsState) => Promise<void>): JobHandler {
        const idsOf = (input: JobInput): number[] => (input.kind === 'bulk_revert' ? input.item_ids : 'ids' in input ? input.ids : []);
        const finish = (ctx: JobStep, st: IdsState): JobFinish => ({
            summary: countsSummary(st.counts, verb ?? structureVerb(ctx.input as JobInput<'bulk_structure'>)),
            result: st.counts as unknown as Record<string, unknown>,
        });
        const read = (ctx: JobStep): IdsState =>
            typeof ctx.state.offset === 'number'
                ? (ctx.state as unknown as IdsState)
                : { offset: 0, counts: emptyCounts(), edit_id: null, since: new Date().toISOString() };
        return {
            step: async (ctx) => {
                const ids = idsOf(ctx.input);
                const st = read(ctx);
                const chunk = ids.slice(st.offset, st.offset + STEP);
                if (chunk.length > 0) await tranche(ctx, chunk, st);
                st.offset += chunk.length;
                st.since = new Date().toISOString();
                const done = st.offset >= ids.length;
                return {
                    progress: { state: st as unknown as Record<string, unknown>, done: st.offset, total: ids.length, editId: st.edit_id },
                    ...(done ? { finish: finish(ctx, st) } : {}),
                };
            },
            stop: async (ctx) => finish(ctx, read(ctx)),
        };
    }

    private async editTranche(ctx: JobStep, ids: number[], st: IdsState): Promise<void> {
        const input = ctx.input as JobInput<'bulk_edit'>;
        let pending = ids;
        if (ctx.interrupted) {
            // «Subir 10 %» no se puede repetir a ciegas: lo que se tocó desde
            // que empezó esta tanda se informa y no se vuelve a cambiar.
            const touched = await this.touchedSince(ctx.tenantId, ids, st.since);
            addFailures(st.counts, ids.filter((id) => touched.has(id)).map((id) => ({ ref: id, message: INTERRUPTED })));
            pending = ids.filter((id) => !touched.has(id));
        }
        if (pending.length === 0) return;
        const res = await this.bulkEdit.apply(ctx.tenantId, ctx.actor, input.list, pending, input.operations, st.edit_id ?? undefined);
        st.edit_id = res.edit_id;
        st.counts.changed += res.succeeded.length;
        st.counts.unchanged += res.unchanged.length;
        addFailures(st.counts, res.failed.map((f) => ({ ref: f.id, message: f.message })));
    }

    private async structureTranche(ctx: JobStep, ids: number[], st: IdsState): Promise<void> {
        const input = ctx.input as JobInput<'bulk_structure'>;
        if (ctx.interrupted && input.action === 'duplicate') {
            addFailures(st.counts, ids.map((id) => ({ ref: id, message: 'El servidor se reinició justo cuando se duplicaba este registro: revisa si la copia quedó hecha.' })));
            return;
        }
        const res = await this.bulkStructure.apply(
            ctx.tenantId,
            ctx.actor,
            input.list,
            input.action,
            ids,
            input.parent_id,
            input.include_subtasks,
            st.edit_id ?? undefined,
        );
        st.edit_id = res.edit_id;
        st.counts.changed += res.succeeded.length;
        st.counts.created += res.created;
        st.counts.unchanged += res.unchanged.length;
        addFailures(st.counts, res.failed.map((f) => ({ ref: f.id, message: f.message })));
    }

    private async revertTranche(ctx: JobStep, ids: number[], st: IdsState): Promise<void> {
        const input = ctx.input as JobInput<'bulk_revert'>;
        for (let i = 0; i < ids.length; i += BULK_REVERT_CHUNK) {
            const res = await this.history.revertApply(ctx.tenantId, ctx.actor, input.list, input.edit_id, ids.slice(i, i + BULK_REVERT_CHUNK), input.force);
            st.counts.changed += res.reverted;
            st.counts.unchanged += res.conflicts;
            addFailures(st.counts, res.failed.map((f) => ({ ref: f.item_id, message: `${f.title}: ${f.message}` })));
        }
    }

    private async touchedSince(tenantId: number, ids: number[], since: string): Promise<Set<number>> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: records.id })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), inArray(records.id, ids), gte(records.updatedAt, new Date(since)))),
        );
        return new Set(rows.map((r) => r.id));
    }

    // ── Importar ────────────────────────────────────────────────────────────

    private importOpts(input: JobInput<'import_create'>) {
        return { maxRows: IMPORT_BACKGROUND_MAX_ROWS, fileName: input.file_name, listed: BACKGROUND_MAX_FAILURES };
    }

    private async importRun(ctx: JobStep): Promise<{ run: ImportRun; fresh: boolean }> {
        const memo = ctx.memo.value as ImportRun | undefined;
        if (memo) return { run: memo, fresh: false };
        const input = ctx.input as JobInput<'import_create'>;
        const started = typeof ctx.state.next === 'number';
        const run = started
            ? await this.importer.resumeRun(ctx.tenantId, ctx.actor, input.list, input.input, ctx.state as unknown as ImportRunState, this.importOpts(input))
            : await this.importer.startRun(ctx.tenantId, ctx.actor, input.list, input.input, this.importOpts(input));
        ctx.memo.value = run;
        return { run, fresh: !started };
    }

    private async importStep(ctx: JobStep): Promise<{ progress: { state: Record<string, unknown>; done: number; total: number; editId: number | null }; saved?: boolean; finish?: JobFinish }> {
        const { run, fresh } = await this.importRun(ctx);
        const progress = (s: ImportRunState) => ({ state: s as unknown as Record<string, unknown>, done: s.next, total: run.plan.rows.length, editId: s.edit_id });
        // El primer paso sólo prepara (campos nuevos, límite del plan) y guarda:
        // si algo se corta después, no se vuelven a crear.
        if (fresh) return { progress: progress(run.state) };
        if (!run.finished) {
            await this.importer.runBlock(ctx.tenantId, run, (tx, s) => ctx.saveWithin(tx, progress(s)));
            if (!run.finished) return { progress: progress(run.state), saved: true };
        }
        return { progress: progress(run.state), saved: true, finish: await this.importFinish(ctx, run, false) };
    }

    private async importStop(ctx: JobStep): Promise<JobFinish> {
        if (typeof ctx.state.next !== 'number') return { summary: 'La importación se detuvo antes de empezar.', result: null };
        const { run } = await this.importRun(ctx);
        return this.importFinish(ctx, run, true);
    }

    private async importFinish(ctx: JobStep, run: ImportRun, stopped: boolean): Promise<JobFinish> {
        const input = ctx.input as JobInput<'import_create'>;
        const result = await this.importer.finishRun(ctx.tenantId, run);
        const rows = run.state.left_out.map(([row, message]) => ({ row, message }));
        if (stopped) for (let i = run.state.next; i < run.plan.rows.length; i++) rows.push({ row: i + 2, message: 'No se importó: detuviste la importación antes de esta fila.' });
        const file =
            rows.length > 0
                ? await buildProblemFile({ source: input.input.source, headers: run.plan.headers, data: run.plan.rows, rows, name: baseName(input.file_name) ?? run.plan.list.name, rowMap: input.input.row_map })
                : null;
        const parts = [plural(result.imported, 'registro importado', 'registros importados')];
        // El total de verdad: la lista de filas para el archivo tiene tope.
        const left = result.skipped + (stopped ? run.plan.rows.length - run.state.next : 0);
        if (left > 0) parts.push(plural(left, 'fila no entró', 'filas no entraron'));
        return { summary: parts.join(' · '), result: result as unknown as Record<string, unknown>, file };
    }

    // ── Actualizar desde un archivo ─────────────────────────────────────────

    private async updateStep(ctx: JobStep): Promise<{ progress: { state: Record<string, unknown>; done: number; total: number; editId: number | null }; finish?: JobFinish }> {
        const input = ctx.input as JobInput<'import_update'>;
        const file = await this.updateFile(ctx);
        const st = readUpdateState(ctx.state);
        const to = Math.min(file.rows.length, st.offset + Math.min(STEP, IMPORT_UPDATE_CHUNK));
        const skipped = ctx.interrupted && input.input.mode === 'upsert' && input.input.match.by === '__id';
        if (skipped) {
            // Sin una columna que reconozca lo ya creado, repetir la tanda crearía registros dos veces.
            for (let i = st.offset; i < to; i++) st.left.push([i + 2, 'El servidor se reinició justo en esta fila: revisa si quedó aplicada.']);
            st.counts.failed += to - st.offset;
        } else if (to > st.offset) {
            const res = await this.updater.applyWith(ctx.tenantId, ctx.actor, file, {
                ...input.input,
                row_offset: st.offset,
                row_limit: to - st.offset,
                edit_id: st.edit_id ?? undefined,
            });
            st.edit_id = res.edit_id;
            st.counts.changed += res.updated;
            st.counts.created += res.created;
            st.counts.unchanged += res.unchanged;
            st.counts.unmatched += res.unmatched;
            addFailures(st.counts, res.failed.map((f) => ({ ref: sheetRowOf(input.input.row_map, f.row), message: f.message })));
            for (const f of res.failed) st.left.push([f.row, f.message]);
            for (const row of res.unmatched_rows ?? []) st.left.push([row, 'Ningún registro de la lista tiene ese valor.']);
        }
        st.offset = to;
        return {
            progress: { state: st as unknown as Record<string, unknown>, done: st.offset, total: file.rows.length, editId: st.edit_id },
            ...(st.offset >= file.rows.length ? { finish: await this.updateFinish(ctx, file, st, false) } : {}),
        };
    }

    private async updateStop(ctx: JobStep): Promise<JobFinish> {
        const st = readUpdateState(ctx.state);
        if (st.offset === 0) return { summary: 'La actualización se detuvo antes de empezar.', result: null };
        return this.updateFinish(ctx, await this.updateFile(ctx), st, true);
    }

    private async updateFile(ctx: JobStep): Promise<ImportUpdateContext> {
        const input = ctx.input as JobInput<'import_update'>;
        ctx.memo.value ??= await this.updater.open(ctx.tenantId, ctx.actor, input.list, input.input);
        return ctx.memo.value as ImportUpdateContext;
    }

    private async updateFinish(ctx: JobStep, file: ImportUpdateContext, st: UpdateState, stopped: boolean): Promise<JobFinish> {
        const input = ctx.input as JobInput<'import_update'>;
        const rows = st.left.map(([row, message]) => ({ row, message }));
        if (stopped) for (let i = st.offset; i < file.rows.length; i++) rows.push({ row: i + 2, message: 'No se aplicó: detuviste la actualización antes de esta fila.' });
        return {
            summary: countsSummary(st.counts, { one: 'registro actualizado', many: 'registros actualizados' }),
            result: st.counts as unknown as Record<string, unknown>,
            file:
                rows.length > 0
                    ? await buildProblemFile({ source: input.input.source, headers: file.headers, data: file.rows, rows, name: baseName(input.file_name) ?? file.list.name, rowMap: input.input.row_map })
                    : null,
        };
    }

    // ── Exportar ────────────────────────────────────────────────────────────

    /** Un solo paso: el archivo se escribe de corrido en el almacenamiento, página por página. */
    private async exportStep(ctx: JobStep): Promise<{ progress: { state: Record<string, unknown>; done: number; total: number }; finish: JobFinish }> {
        const input = ctx.input as JobInput<'export'>;
        const key = `jobs/${ctx.tenantId}/${ctx.jobId}-${randomBytes(12).toString('hex')}.${input.format}`;
        const out = new PassThrough();
        const writing = this.storage.write(key, out);
        // Si guardar falla, se nota al escribir: que no quede una promesa suelta.
        writing.catch((err: Error) => out.destroy(err));
        const write = async (chunk: string | Uint8Array): Promise<void> => {
            if (out.destroyed) throw out.errored ?? new Error('No se pudo guardar el archivo.');
            if (out.write(chunk)) return;
            await new Promise<void>((resolve) => {
                const go = (): void => {
                    out.off('drain', go);
                    out.off('close', go);
                    resolve();
                };
                out.once('drain', go);
                out.once('close', go);
            });
        };
        const view = {
            fieldIds: input.fields,
            filterTree: input.filter_tree,
            search: input.search?.trim() ? input.search : undefined,
            sort: input.sort,
            includeSubtasks: input.subtasks,
            onRows: (done: number, total: number) => {
                rows = done;
                return ctx.pulse(done, total);
            },
        };
        let rows = 0;
        let name = `export.${input.format}`;
        try {
            if (input.format === 'xlsx') {
                await this.exporter.streamXlsxExport(
                    ctx.tenantId,
                    ctx.actor,
                    input.list,
                    { ...view, sheetName: input.sheet?.trim() ? input.sheet : undefined, withId: input.with_id, freezeColumns: input.freeze },
                    (_ascii, displayName) => void (name = displayName),
                    write,
                );
            } else {
                await this.exporter.streamCsvExport(
                    ctx.tenantId,
                    ctx.actor,
                    input.list,
                    { ...view, delimiter: input.delimiter, withBom: input.with_bom },
                    (filename) => void (name = filename),
                    write,
                );
            }
            out.end();
            const size = await writing;
            return {
                progress: { state: {}, done: rows, total: rows },
                finish: {
                    summary: `${plural(rows, 'registro', 'registros')}: el archivo está listo para descargar.`,
                    result: null,
                    file: { name, mime: input.format === 'xlsx' ? XLSX_MIME : 'text/csv; charset=utf-8', rows, key, size },
                },
            };
        } catch (err) {
            out.destroy();
            await writing.catch(() => undefined);
            await this.storage.delete(key).catch(() => undefined);
            throw err;
        }
    }
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface UpdateState {
    offset: number;
    counts: Counts;
    edit_id: number | null;
    left: Array<[row: number, message: string]>;
}

function readUpdateState(raw: Record<string, unknown>): UpdateState {
    return typeof raw.offset === 'number' ? (raw as unknown as UpdateState) : { offset: 0, counts: emptyCounts(), edit_id: null, left: [] };
}

function structureVerb(input: JobInput<'bulk_structure'>): { one: string; many: string } {
    if (input.action === 'move') return { one: 'registro movido', many: 'registros movidos' };
    if (input.action === 'delete') return { one: 'registro eliminado', many: 'registros eliminados' };
    return { one: 'registro duplicado', many: 'registros duplicados' };
}

/** «clientes.xlsx» → «clientes». */
function baseName(fileName: string | undefined): string | null {
    // eslint-disable-next-line no-control-regex -- los caracteres de control no van en un nombre de archivo
    const base = (fileName ?? '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim();
    return base === '' ? null : base.slice(0, 120);
}
