import { BadRequestException, ForbiddenException, HttpException, Injectable, Optional } from '@nestjs/common';
import {
    applyFieldDefaults,
    checkRequiredIf,
    fieldsHiddenByCondition,
    type DefaultContext,
    EXPORT_ID_HEADER,
    EXPORT_PARENT_HEADER,
    managedFieldLockMap,
    IMPORT_ID_COLUMN,
    IMPORT_PARENT_COLUMN,
    IMPORT_BACKGROUND_MAX_ROWS,
    IMPORT_CHECK_LIST,
    IMPORT_MAX_ROWS,
    cellProblemMessage,
    isUserWritableType,
    jsonbKeyForField,
    resolveTitleFieldId,
    validateFieldValue,
    type Field,
    type ImportCellProblem,
    type ImportCheckResult,
    type ImportColumnProblems,
    type ImportCsvCellWarning,
    type ImportCsvNewField,
    type ImportCsvPreviewResult,
    type ImportCsvRunInput,
    type ImportCsvRunResult,
    type ImportCsvUnmappedColumn,
    type ImportResult,
    type ImportRowError,
    type ImportRowsInput,
    type ImportOnInvalid,
    type ImportSource,
    type List,
    type Role,
    type SelectOption,
    type TextCoercionOptions,
    coerceTextToFieldValue,
    buildTeamLookup,
    normalizeDateString as sharedNormalizeDateString,
    sheetRowOf,
    type ImportRowMap,
} from '@imagina-base/shared';
import { parseCsv } from './csv-parser';
import { detectFieldType } from './field-type-detector';
import { BillingService } from '../billing/billing.service';
import { FieldsService } from '../fields/fields.service';
import { effectivePermissions, hiddenFieldsFor, readonlyFieldIdsFor } from '../lists/list-acl';
import { BulkHistoryService } from '../records/bulk-history.service';
import { UniqueTracker } from '../records/unique-values';
import { assertNotStoreManaged } from '../lists/store-guard';
import { ListsService } from '../lists/lists.service';
import { RecordsRepository } from '../records/records.repository';
import { RealtimeService } from '../realtime/realtime.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { readTenantFormat } from '../tenancy/tenant-format';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';
import { eq } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { memberships, records, teams, users } from '../db/schema';
import { can } from '../authz/can';

/**
 * Import de filas a una lista (CONTRACT §11). Valida cada valor con el
 * validador compartido; las filas inválidas se reportan y NO se insertan (el
 * resto sí). Respeta el límite de records del plan.
 */
@Injectable()
export class ImportService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly lists: ListsService,
        private readonly fields: FieldsService,
        private readonly recordsRepo: RecordsRepository,
        private readonly billing: BillingService,
        private readonly realtime: RealtimeService,
        // v0.1.300 — "hoy" de los valores por defecto en el reloj de la empresa.
        @Optional() private readonly timeZones?: TenantTimeZones,
        // v0.1.526 — la importación queda en el historial de cambios masivos (deshacer).
        @Optional() private readonly history?: BulkHistoryService,
    ) {}

    /** v0.1.300 — contexto de los valores por defecto (quién importa, ahora, zona). */
    private async defaultsContext(tenantId: number, userId: number): Promise<DefaultContext> {
        return { now: new Date(), timeZone: this.timeZones ? await this.timeZones.orUtc(tenantId) : 'UTC', userId };
    }

    /**
     * v0.1.300 — la fila con sus valores por defecto y el chequeo de
     * "obligatorio si…". Devuelve el `data` final o el primer error.
     */
    private finishRow(
        fields: Field[],
        data: Record<string, unknown>,
        ctx: DefaultContext,
    ): { ok: true; data: Record<string, unknown> } | { ok: false; field: Field; message: string } {
        const full = applyFieldDefaults(fields.filter((f) => isUserWritableType(f.type)), data, ctx);
        // A7 — un campo oculto por su condición «Mostrar sólo si…» no se exige.
        const hiddenByCondition = new Set(fieldsHiddenByCondition(fields, full).keys());
        const failed = checkRequiredIf(fields, full, { hiddenByCondition });
        if (failed.length > 0) return { ok: false, field: failed[0]!.field as Field, message: failed[0]!.message };
        return { ok: true, data: full };
    }

    async importRows(
        tenantId: number,
        actor: ImportActor,
        listIdOrSlug: string,
        input: ImportRowsInput,
    ): Promise<ImportResult> {
        const actorId = actor.userId;
        const list = await this.lists.get(tenantId, listIdOrSlug);
        assertNotStoreManaged(list, 'import');
        assertCanCreate(list.settings, actor);
        const hidden = hiddenFieldsFor(list.settings, actor);
        // E5 + v0.1.383 — las columnas protegidas (SLA, cobros, suscripciones) no se importan.
        const managed = managedFieldLockMap(list.settings);
        const fields = (await this.fields.list(tenantId, String(list.id))).filter((f) => !hidden.has(f.slug) && !managed.has(f.id));
        const byId = new Map(fields.map((f) => [f.id, f]));
        // C4 — lo que quien importa sólo puede ver: la columna se ignora con aviso.
        const readonly = readonlyFieldIdsFor(list.settings, actor);
        const errors: ImportRowError[] = [];

        // El mapeo debe apuntar a campos de datos de la lista.
        const columns: Array<{ column: string; field: Field; key: string }> = [];
        for (const [column, fieldId] of Object.entries(input.mapping)) {
            const field = byId.get(fieldId);
            if (!field || !isUserWritableType(field.type)) {
                throw new BadRequestException({
                    code: 'invalid_mapping',
                    message: `El mapeo apunta a un campo inválido (${fieldId})`,
                    data: { status: 400 },
                });
            }
            if (readonly.has(field.id)) {
                errors.push({ row: 0, field: field.slug, message: readonlyColumnMessage(column, field.label) });
                continue;
            }
            columns.push({ column, field, key: jsonbKeyForField(field.id) });
        }

        const valid: Record<string, unknown>[] = [];
        // v0.1.294 — «Sin repetidos»: contra la lista y contra el mismo lote.
        const unique = await this.tenantDb.withTenant(tenantId, (tx) => UniqueTracker.load(tx, tenantId, list.id, fields));
        const defaults = await this.defaultsContext(tenantId, actorId);

        input.rows.forEach((row, index) => {
            const data: Record<string, unknown> = {};
            let rowOk = true;
            for (const { column, field, key } of columns) {
                const raw = row[column];
                if (raw === undefined || raw === '') continue;
                // validateFieldValue coacciona strings (number/checkbox/date);
                // multi_select necesita array (celda CSV "a,b").
                const value: unknown =
                    field.type === 'multi_select'
                        ? raw.split(',').map((s) => s.trim()).filter(Boolean)
                        : raw;
                const result = validateFieldValue(
                    { type: field.type, config: field.config, is_required: field.is_required },
                    value,
                );
                if (!result.ok) {
                    errors.push({ row: index, field: field.slug, message: result.error });
                    rowOk = false;
                } else if (result.value !== null) {
                    data[key] = result.value;
                }
            }
            // v0.1.300 — valores por defecto y "obligatorio si…" (error por fila).
            let full = data;
            if (rowOk) {
                const done = this.finishRow(fields, data, defaults);
                if (!done.ok) {
                    errors.push({ row: index, field: done.field.slug, message: done.message });
                    rowOk = false;
                } else full = done.data;
            }
            if (rowOk && unique.active) {
                const dup = unique.claim(full);
                if (dup !== null) {
                    errors.push({ row: index, field: '', message: dup });
                    rowOk = false;
                }
            }
            if (rowOk) valid.push(full);
        });

        // Límite de plan (SEC-09): el import COMPLETO no debe superar el tope.
        // Se valida el lote entero (count + valid.length), no solo "cabe uno".
        await this.billing.assertCanCreateRecords(tenantId, valid.length);

        if (valid.length > 0) {
            await this.tenantDb.withTenant(tenantId, (tx) =>
                this.recordsRepo.insert(tx, {
                    tenantId,
                    listId: list.id,
                    data: valid[0]!,
                    createdBy: actorId,
                }),
            );
            // Bulk del resto en una sola sentencia.
            if (valid.length > 1) {
                await this.tenantDb.withTenant(tenantId, async (tx) => {
                    const { records } = await import('../db/schema');
                    await tx.insert(records).values(
                        valid.slice(1).map((data) => ({
                            tenantId,
                            listId: list.id,
                            data,
                            createdBy: actorId,
                        })),
                    );
                });
            }
            this.realtime.records(tenantId, list.id);
        }

        return { imported: valid.length, skipped: input.rows.length - valid.length, errors };
    }

    // --- Import CSV en dos pasos (preview + run) ----------------------------
    // Paridad con `Imports/ImportService.php` del plugin: el ImportDialog del
    // fork sube el CSV crudo, el preview sugiere mapping/tipos y el run crea
    // campos on-the-fly, auto-expande opciones de selects e inserta en bulk.

    /** Cuántas filas devolvemos en el preview. */
    private static readonly PREVIEW_ROWS = 20;

    /** Hard cap de filas por run (además del límite de plan). */

    /** Inspecciona el CSV sin escribir nada. */
    async preview(tenantId: number, listIdOrSlug: string, csv: string, mode: 'create' | 'update' = 'create'): Promise<ImportCsvPreviewResult> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        // v0.1.219 — actualizar SÍ se puede en una lista de la tienda (cada
        // cambio pasa por las reglas de lo que la tienda acepta); crear, no.
        if (mode === 'create') assertNotStoreManaged(list, 'import');
        const { headers, rows } = parseCsv(csv);
        if (headers.length === 0) {
            throw new BadRequestException({
                code: 'empty_csv',
                message: 'El CSV está vacío o no se pudo parsear.',
                data: { status: 400 },
            });
        }
        const listFields = await this.importableFields(tenantId, list.id);
        const sample = rows.slice(0, ImportService.PREVIEW_ROWS);

        const suggestedTypes: Record<string, string> = {};
        headers.forEach((_h, idx) => {
            suggestedTypes[String(idx)] = detectFieldType(sample.map((r) => r[idx] ?? ''));
        });

        return {
            headers,
            sample,
            total_rows: rows.length,
            suggested_mapping: suggestMapping(headers, listFields),
            suggested_types: suggestedTypes,
            fields: listFields.map((f) => ({
                id: f.id,
                slug: f.slug,
                label: f.label,
                type: f.type,
                is_required: f.is_required,
            })),
        };
    }

    /**
     * Revisa el archivo SIN escribir nada (v0.1.526): qué filas entran, qué
     * celdas no se pueden guardar en su campo (y por qué), qué filas no entran
     * de ninguna manera y qué opciones nuevas se crearían. La cuenta sale de la
     * MISMA lectura que usa la importación.
     */
    async check(tenantId: number, actor: ImportActor, listIdOrSlug: string, input: ImportCsvRunInput): Promise<ImportCheckResult> {
        const plan = await this.openPlan(tenantId, actor, listIdOrSlug, input, { dry: true, maxRows: IMPORT_BACKGROUND_MAX_ROWS });
        const at = (row: number): number => sheetRowOf(input.row_map, row);
        const out: ImportCheckResult = {
            total_rows: plan.rows.length,
            ready: 0,
            with_problems: 0,
            blocked: 0,
            empty: 0,
            columns: [],
            cells: [],
            rows: [],
            new_options: [],
            notes: plan.notes,
            truncated: plan.truncated,
            plan_error: null,
        };
        const byColumn = new Map<string, ImportColumnProblems & { seen: Map<string, number> }>();
        const usedOptions = new Map<string, Set<string>>();
        await this.eachRow(plan, 'empty', (res, rowNumber) => {
            if (res.kind === 'empty') {
                out.empty++;
                return;
            }
            for (const c of res.cells) {
                if (out.cells.length < IMPORT_CHECK_LIST) out.cells.push(cellProblem(c, at(rowNumber)));
                const key = `${c.column}·${c.field.id}·${c.message}`;
                let col = byColumn.get(key);
                if (!col) {
                    col = {
                        column_index: c.column,
                        header: c.header,
                        field_label: c.field.label,
                        field_type: c.field.type,
                        message: c.message,
                        count: 0,
                        values: [],
                        seen: new Map(),
                    };
                    byColumn.set(key, col);
                }
                col.count++;
                if (c.raw !== '' && (col.seen.has(c.raw) || col.seen.size < 500)) col.seen.set(c.raw, (col.seen.get(c.raw) ?? 0) + 1);
            }
            if (res.kind === 'out') {
                out.blocked++;
                if (out.rows.length < IMPORT_CHECK_LIST) out.rows.push({ row: at(rowNumber), message: res.message });
                return;
            }
            if (res.cells.length > 0) out.with_problems++;
            else out.ready++;
            for (const slug of plan.plannedOptions.keys()) {
                const field = plan.bySlug.get(slug);
                const v = field ? res.staged.data[jsonbKeyForField(field.id)] : undefined;
                if (v === undefined || v === null) continue;
                const set = usedOptions.get(slug) ?? new Set<string>();
                for (const item of Array.isArray(v) ? v : [v]) set.add(String(item));
                usedOptions.set(slug, set);
            }
        });
        out.columns = [...byColumn.values()]
            .sort((x, y) => y.count - x.count)
            .map(({ seen, ...c }) => ({
                ...c,
                values: [...seen]
                    .sort((x, y) => y[1] - x[1])
                    .slice(0, 6)
                    .map(([raw, count]) => ({ raw, count })),
            }));
        for (const [slug, options] of plan.plannedOptions) {
            const used = usedOptions.get(slug);
            const labels = options.filter((o) => used?.has(o.value)).map((o) => o.label);
            if (labels.length > 0) out.new_options.push({ field_label: plan.bySlug.get(slug)?.label ?? slug, options: labels });
        }
        try {
            await this.billing.assertCanCreateRecords(tenantId, out.ready + out.with_problems);
        } catch (err) {
            out.plan_error = errMessage(err);
        }
        return out;
    }

    /** Las filas que quedarían afuera con lo elegido y qué tiene cada una (para bajarlas y corregirlas). */
    async problemRows(tenantId: number, actor: ImportActor, listIdOrSlug: string, input: ImportCsvRunInput): Promise<ProblemRows> {
        const plan = await this.openPlan(tenantId, actor, listIdOrSlug, input, { dry: true, maxRows: IMPORT_BACKGROUND_MAX_ROWS });
        const rows: ProblemRows['rows'] = [];
        await this.eachRow(plan, 'empty', (res, rowNumber) => {
            if (res.kind === 'empty') return;
            // Con «importar sin ese dato» sólo quedan afuera las que no entran de ninguna
            // manera: bajar las otras invitaría a importarlas dos veces.
            if (input.on_invalid === 'empty' && res.kind !== 'out') return;
            const parts = res.cells.map((c) => `${c.field.label}: ${c.message}`);
            if (res.kind === 'out') parts.push(res.message);
            if (parts.length > 0) rows.push({ row: rowNumber, message: parts.join(' · ') });
        });
        return { headers: plan.headers, data: plan.rows, rows, listName: plan.list.name, listSlug: plan.list.slug };
    }

    /**
     * Ejecuta el import con el mapping aprobado, de una vez (archivos chicos;
     * los grandes van por un trabajo en segundo plano con las mismas piezas:
     * `startRun` → `runBlock` … → `finishRun`).
     *  1. `new_fields` se crean antes (error → fila virtual row=0 y la columna
     *     queda fuera del mapping).
     *  2. Valores de select/multi_select sin match se añaden como opciones
     *     nuevas al config del campo.
     *  3. Coerción por tipo (fechas ES/ISO, booleanos sí/no, decimal con
     *     coma) + validación compartida; fila inválida → se omite, el resto
     *     entra. Celdas crudas no vacías que coercen a vacío → warning (dato
     *     que se perdió) sin fallar la fila.
     *  4. Bulk insert por tandas (cada tanda atómica).
     */
    async runCsv(
        tenantId: number,
        actor: ImportActor,
        listIdOrSlug: string,
        input: ImportCsvRunInput,
    ): Promise<ImportCsvRunResult> {
        const run = await this.startRun(tenantId, actor, listIdOrSlug, input, { maxRows: IMPORT_MAX_ROWS });
        while (!run.finished) await this.runBlock(tenantId, run);
        return this.finishRun(tenantId, run);
    }

    /**
     * Empieza una importación: cuenta lo que va a entrar contra el plan ANTES
     * de tocar nada (SEC-09) y recién entonces crea los campos nuevos.
     */
    async startRun(
        tenantId: number,
        actor: ImportActor,
        listIdOrSlug: string,
        input: ImportCsvRunInput,
        opts: { maxRows: number; fileName?: string; listed?: number },
    ): Promise<ImportRun> {
        const dry = await this.openPlan(tenantId, actor, listIdOrSlug, input, { dry: true, maxRows: opts.maxRows });
        let entering = 0;
        await this.eachRow(dry, input.on_invalid, (res) => {
            if (res.kind === 'ok') entering++;
        });
        await this.billing.assertCanCreateRecords(tenantId, entering);

        const mapping: Record<string, string> = { ...input.mapping };
        const state: ImportRunState = {
            next: 0,
            mapping,
            created_fields: [],
            expanded_options: {},
            imported: 0,
            skipped: 0,
            errors: [],
            error_count: 0,
            warnings: [],
            warning_count: 0,
            left_out: [],
            edit_id: null,
        };
        // Los campos nuevos. Errores de creación → filas virtuales row=0; la
        // columna queda fuera del mapping.
        for (const spec of input.new_fields) {
            try {
                const created = await this.fields.create(tenantId, String(dry.list.id), { label: spec.label, type: spec.type });
                mapping[String(spec.csv_column_index)] = created.slug;
                state.created_fields.push({ slug: created.slug, label: created.label, type: created.type });
            } catch (err) {
                state.errors.push({ row: 0, message: `No se pudo crear el campo "${spec.label}": ${errMessage(err)}` });
                state.error_count++;
            }
        }
        const run = await this.resumeRun(tenantId, actor, listIdOrSlug, input, state, opts);
        for (const message of run.plan.notes) this.noteError(run, 0, message);
        if (this.history && entering > 0) {
            const file = opts.fileName?.trim();
            state.edit_id = await this.history.openEdit(
                tenantId,
                actor.userId,
                run.plan.list.id,
                'import',
                undefined,
                (file ? `Importación de ${file}` : 'Importación desde archivo').slice(0, 500),
                [{ op: 'csv_import' }],
            );
        }
        return run;
    }

    /** Sigue una importación empezada (otro proceso, o tras un reinicio) desde su estado guardado. */
    async resumeRun(
        tenantId: number,
        actor: ImportActor,
        listIdOrSlug: string,
        input: ImportCsvRunInput,
        state: ImportRunState,
        opts: { maxRows: number; listed?: number },
    ): Promise<ImportRun> {
        const plan = await this.openPlan(tenantId, actor, listIdOrSlug, { ...input, mapping: state.mapping, new_fields: [] }, { dry: false, maxRows: opts.maxRows });
        return { plan, state, onInvalid: input.on_invalid, listed: opts.listed ?? Number.POSITIVE_INFINITY, links: [], userId: actor.userId, finished: state.next >= plan.rows.length };
    }

    /**
     * La siguiente tanda del archivo. Los registros, su historial y lo que
     * agregue `onSaved` (el avance del trabajo) van en UNA transacción: si el
     * servidor se corta, la tanda entró entera o no entró.
     */
    async runBlock(tenantId: number, run: ImportRun, onSaved?: (tx: Tx, state: ImportRunState) => Promise<void>): Promise<void> {
        const { plan, state } = run;
        const to = Math.min(plan.rows.length, state.next + IMPORT_CHUNK);
        const staged: StagedRow[] = [];
        for (let idx = state.next; idx < to; idx++) {
            const rowNumber = idx + 2; // +1 encabezado, +1 porque se cuenta desde 1.
            const res = this.readRow(plan, plan.rows[idx]!, rowNumber, run.onInvalid);
            if (res.kind !== 'empty') {
                for (const c of res.cells) this.noteWarning(run, c, rowNumber);
            }
            if (res.kind === 'ok') {
                staged.push(res.staged);
                continue;
            }
            state.skipped++;
            if (res.kind === 'out') this.noteError(run, rowNumber, res.message);
        }
        // Las opciones planificadas se guardan SÓLO si alguna fila que entra las usa.
        if (staged.length > 0 && plan.plannedOptions.size > 0) {
            const added = await this.persistUsedOptions(tenantId, plan.list.id, plan.plannedOptions, staged, plan.bySlug);
            for (const [slug, options] of Object.entries(added)) {
                state.expanded_options[slug] = [...(state.expanded_options[slug] ?? []), ...options];
                const left = (plan.plannedOptions.get(slug) ?? []).filter((o) => !options.some((a) => a.value === o.value));
                if (left.length > 0) plan.plannedOptions.set(slug, left);
                else plan.plannedOptions.delete(slug);
            }
        }
        const next: ImportRunState = { ...state, next: to, imported: state.imported + staged.length };
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            if (staged.length > 0) {
                const inserted = await tx
                    .insert(records)
                    .values(staged.map((s) => ({ tenantId, listId: plan.list.id, data: s.data, createdBy: run.userId })))
                    .returning({ id: records.id, updatedAt: records.updatedAt });
                // El RETURNING de un INSERT … VALUES respeta el orden de las
                // filas: cada una se queda con SU id para poder resolver
                // después las referencias de jerarquía del archivo.
                inserted.forEach((r, j) => {
                    const s = staged[j];
                    if (s) s.newId = r.id;
                });
                if (state.edit_id !== null && this.history) {
                    await this.history.addItemsWithinTx(
                        tx,
                        tenantId,
                        state.edit_id,
                        inserted.map((r, j) => ({
                            recordId: r.id,
                            title: this.titleOf(plan, staged[j]!.data, r.id),
                            before: {},
                            after: { row: staged[j]!.row, updated_at: r.updatedAt.toISOString() },
                        })),
                    );
                }
            }
            if (onSaved) await onSaved(tx, next);
        });
        Object.assign(state, next);
        if (plan.parentColumn !== null) {
            for (const s of staged) run.links.push({ row: s.row, fileId: s.fileId, parentRef: s.parentRef, newId: s.newId! });
        }
        run.finished = state.next >= plan.rows.length;
        if (staged.length > 0) this.realtime.records(tenantId, plan.list.id);
    }

    /** Cierra la importación (o lo que alcanzó a entrar): jerarquía y resumen. */
    async finishRun(tenantId: number, run: ImportRun): Promise<ImportCsvRunResult> {
        const { plan, state } = run;
        let linked = 0;
        if (plan.parentColumn !== null && state.imported > 0) {
            // Tras retomarla en otro proceso, los ids de las primeras tandas salen del historial.
            if (run.links.length < state.imported && state.edit_id !== null && this.history) {
                const ids = await this.history.importedRows(tenantId, state.edit_id);
                run.links = [...ids].flatMap(([row, newId]) => {
                    const cells = plan.rows[row - 2];
                    if (!cells) return [];
                    return [
                        {
                            row,
                            newId,
                            fileId: plan.idColumn === null ? '' : (cells[plan.idColumn] ?? '').trim(),
                            parentRef: (cells[plan.parentColumn!] ?? '').trim(),
                        },
                    ];
                });
            }
            const found: Array<{ row: number; message: string }> = [];
            linked = await this.linkSubtasks(tenantId, plan.list.id, run.links, found);
            for (const e of found) this.noteError(run, e.row, e.message, false);
            // Colgarlas de su padre cambia su fecha: sin esto, deshacer la
            // importación las vería como «editadas después».
            if (linked > 0 && state.edit_id !== null && this.history) await this.history.refreshImported(tenantId, state.edit_id);
            if (linked > 0) this.realtime.records(tenantId, plan.list.id);
        }
        return {
            imported: state.imported,
            skipped: state.skipped,
            linked_subtasks: linked,
            errors: state.errors.map((e) => ({ ...e, row: sheetRowOf(plan.rowMap, e.row) })),
            truncated: plan.truncated,
            created_fields: state.created_fields,
            expanded_options: state.expanded_options,
            cell_warnings: state.warnings.map((w) => ({ ...w, row: sheetRowOf(plan.rowMap, w.row) })),
            unmapped_columns_with_data: this.unmappedColumns(plan),
            edit_id: state.imported > 0 ? state.edit_id : null,
            error_count: state.error_count,
            warning_count: state.warning_count,
        };
    }

    private noteError(run: ImportRun, row: number, message: string, leftOut = true): void {
        run.state.error_count++;
        if (run.state.errors.length < run.listed) run.state.errors.push({ row, message });
        if (leftOut && row > 0 && run.state.left_out.length < LEFT_OUT_MAX) run.state.left_out.push([row, message]);
    }

    private noteWarning(run: ImportRun, c: CellIssue, row: number): void {
        run.state.warning_count++;
        if (run.state.warnings.length >= run.listed) return;
        run.state.warnings.push({
            row,
            column_index: c.column,
            header: c.header,
            field_slug: c.field.slug,
            field_label: c.field.label,
            field_type: c.field.type,
            raw: c.raw,
            reason: c.reason,
            message: c.message,
        });
    }

    private titleOf(plan: ImportPlan, data: Record<string, unknown>, id: number): string {
        const raw = plan.titleKey ? data[plan.titleKey] : null;
        const text = raw === null || raw === undefined ? '' : String(raw).trim();
        return text === '' ? `Registro #${id}` : text.slice(0, 300);
    }

    /** Lee todas las filas, soltando el proceso cada tanto (un archivo grande no frena a los demás). */
    private async eachRow(plan: ImportPlan, mode: ImportOnInvalid | undefined, visit: (res: RowReading, rowNumber: number) => void): Promise<void> {
        for (let i = 0; i < plan.rows.length; i++) {
            if (i > 0 && i % IMPORT_CHUNK === 0) await new Promise<void>((resolve) => setImmediate(resolve));
            visit(this.readRow(plan, plan.rows[i]!, i + 2, mode), i + 2);
        }
    }

    /**
     * Una fila del archivo ya convertida y validada. Celdas vacías se omiten.
     * `mode` decide qué pasa con lo que no se puede guardar (ver
     * `IMPORT_ON_INVALID`); sin `mode`, la lectura de siempre.
     */
    private readRow(plan: ImportPlan, row: string[], rowNumber: number, mode: ImportOnInvalid | undefined): RowReading {
        const data: Record<string, unknown> = {};
        const cells: CellIssue[] = [];
        let anyCell = false;
        for (const [colIdx, slug] of plan.mapping) {
            const field = plan.bySlug.get(slug);
            if (!field) continue;
            const rawCell = row[colIdx] ?? '';
            const raw = rawCell.trim();
            if (raw !== '') anyCell = true;
            const issue = (reason: CellIssue['reason'], message: string): void => {
                cells.push({ column: colIdx, header: plan.headers[colIdx] ?? '', field, raw: raw.slice(0, 100), reason, message });
            };
            const coerced = coerceCellValue(rawCell, field, plan.members, plan.readOpts);
            if (coerced === null || coerced === '' || (Array.isArray(coerced) && coerced.length === 0)) {
                if (raw !== '') issue('coerce_empty', cellProblemMessage(field.type));
                continue;
            }
            const result = validateFieldValue({ type: field.type, config: field.config, is_required: field.is_required }, coerced);
            if (!result.ok) {
                const message = cellProblemMessage(field.type, result.error);
                if (mode === undefined) return { kind: 'out', cells, message: `${field.label}: ${message}` };
                issue('invalid', message);
                continue;
            }
            if (result.value !== null) data[jsonbKeyForField(field.id)] = result.value;
        }
        // Un obligatorio que falta: la persona elige si entra igual o no.
        if (mode !== undefined && anyCell) {
            for (const field of plan.required) {
                if (data[jsonbKeyForField(field.id)] !== undefined || cells.some((c) => c.field.id === field.id)) continue;
                cells.push({ column: -1, header: '', field, raw: '', reason: 'invalid', message: 'Falta este dato, que es obligatorio.' });
            }
        }
        if (cells.length > 0 && mode === 'skip') {
            return { kind: 'out', cells: [], message: cells.map((c) => `${c.field.label}: ${c.message}`).join(' · ') };
        }
        if (Object.keys(data).length === 0) return cells.length > 0 ? { kind: 'out', cells, message: 'No queda ningún dato para guardar.' } : { kind: 'empty' };
        // v0.1.300 — valores por defecto y "obligatorio si…" (error por fila).
        const done = this.finishRow([...plan.bySlug.values()], data, plan.defaults);
        if (!done.ok) return { kind: 'out', cells, message: `${done.field.label}: ${done.message}` };
        // v0.1.294 — «Sin repetidos»: contra la lista y contra el mismo archivo.
        const dup = plan.unique.active ? plan.unique.claim(done.data) : null;
        if (dup !== null) return { kind: 'out', cells, message: dup };
        return {
            kind: 'ok',
            cells,
            staged: {
                data: done.data,
                row: rowNumber,
                fileId: plan.idColumn === null ? '' : (row[plan.idColumn] ?? '').trim(),
                parentRef: plan.parentColumn === null ? '' : (row[plan.parentColumn] ?? '').trim(),
            },
        };
    }

    /**
     * Todo lo que hace falta para leer el archivo. Con `dry` no se crea nada:
     * los campos nuevos existen sólo aquí adentro (para revisar el archivo y
     * contar lo que va a entrar antes de tocar la lista).
     */
    private async openPlan(
        tenantId: number,
        actor: ImportActor,
        listIdOrSlug: string,
        input: ImportCsvRunInput,
        opts: { dry: boolean; maxRows: number },
    ): Promise<ImportPlan> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        assertNotStoreManaged(list, 'import');
        // SEC-30 (v0.1.228): el import es una forma de CREAR registros — y de
        // crear CAMPOS y OPCIONES. Antes bastaba `import_records` (que tiene
        // el manager) para todo: se salteaba el "puede crear" de la lista, los
        // campos ocultos a ese rol y el `manage_fields` que la interfaz exige
        // para tocar el esquema.
        assertCanCreate(list.settings, actor);
        const canManageFields = can(actor, 'manage_fields');
        if (input.new_fields.length > 0 && !canManageFields) {
            throw new ForbiddenException({
                code: 'import_new_fields_forbidden',
                message: 'Tu rol no puede crear campos: mapea las columnas a campos que ya existen o pídeselo a un administrador.',
                data: { status: 403 },
            });
        }
        const hidden = hiddenFieldsFor(list.settings, actor);
        const parsed = parseCsv(input.csv);
        const headers = parsed.headers;
        const truncated = parsed.rows.length > opts.maxRows;
        const rows = truncated ? parsed.rows.slice(0, opts.maxRows) : parsed.rows;

        const mapping = new Map<number, string>();
        // Columnas de JERARQUÍA (v0.1.132): viajan en el mismo mapping pero no
        // son campos — se apartan aquí para que el resto del flujo no las vea.
        let idColumn: number | null = null;
        let parentColumn: number | null = null;
        for (const [k, slug] of Object.entries(input.mapping)) {
            const idx = Number(k);
            if (!Number.isInteger(idx) || idx < 0 || slug === '') continue;
            if (slug === IMPORT_ID_COLUMN) idColumn = idx;
            else if (slug === IMPORT_PARENT_COLUMN) parentColumn = idx;
            else mapping.set(idx, slug);
        }

        const notes: string[] = [];
        const managedIds = managedFieldLockMap(list.settings);
        const allFields = await this.fields.listByListId(tenantId, list.id);
        const allImportable = allFields.filter((f) => isUserWritableType(f.type));
        const managedSlugs = new Map(allImportable.filter((f) => managedIds.has(f.id)).map((f) => [f.slug, managedIds.get(f.id)!.reason]));
        const listFields = allImportable.filter((f) => !hidden.has(f.slug) && !managedIds.has(f.id));
        // C4 — lo que quien importa sólo puede ver (no cambiar).
        const readonlyIds = readonlyFieldIdsFor(list.settings, actor);
        const readonlySlugs = new Map(allImportable.filter((f) => readonlyIds.has(f.id)).map((f) => [f.slug, f.label]));
        for (const [colIdx, slug] of [...mapping]) {
            if (hidden.has(slug)) {
                mapping.delete(colIdx);
                notes.push(`La columna «${headers[colIdx] ?? slug}» apunta a un campo que tu rol no puede ver: se ignoró.`);
            } else if (readonlySlugs.has(slug)) {
                mapping.delete(colIdx);
                notes.push(readonlyColumnMessage(headers[colIdx] ?? slug, readonlySlugs.get(slug)!));
            } else if (managedSlugs.has(slug)) {
                mapping.delete(colIdx);
                notes.push(`La columna «${headers[colIdx] ?? slug}» no se importó: ${managedSlugs.get(slug)}`);
            }
        }
        const readable = [...listFields];
        if (opts.dry) {
            input.new_fields.forEach((spec, i) => {
                const slug = `__new_${i}`;
                readable.push(draftField(list.id, -(i + 1), slug, spec));
                mapping.set(spec.csv_column_index, slug);
            });
        }

        // Opciones de selects/multi_selects que el archivo trae y el campo
        // no tiene. Es cambiar el esquema, así que sólo con `manage_fields`
        // (igual que el «Crear» del selector de opciones); sin ese permiso,
        // un valor que no es opción queda como error de la fila.
        // Se PLANIFICAN en memoria y se validan las filas contra el campo
        // ya ampliado; recién después se guardan las que usa alguna fila
        // que entra — antes se creaban con TODO el archivo y una fila
        // rechazada (otro campo inválido, más allá del tope) dejaba su
        // opción colgada en el campo para siempre.
        const plannedOptions = canManageFields ? planOptionExpansions(rows, mapping, readable) : new Map<string, SelectOption[]>();
        const bySlug = new Map(
            readable.map((f) => {
                const extra = plannedOptions.get(f.slug);
                return [f.slug, extra ? withOptions(f, [...readOptions(f), ...extra]) : f] as const;
            }),
        );

        const members = [...mapping.values()].some((slug) => bySlug.get(slug)?.type === 'user') ? await this.memberLookup(tenantId) : undefined;
        const readOpts = await this.readOptions(tenantId, input.source);
        const unique = await this.tenantDb.withTenant(tenantId, (tx) =>
            UniqueTracker.load(tx, tenantId, list.id, [...bySlug.values()].filter((f) => f.id > 0)),
        );
        const titleId = resolveTitleFieldId(allFields, list.settings);
        return {
            list,
            headers,
            rows,
            truncated,
            rowMap: input.row_map,
            mapping,
            idColumn,
            parentColumn,
            bySlug,
            required: listFields.filter((f) => f.is_required && !readonlyIds.has(f.id)),
            plannedOptions,
            members,
            readOpts,
            unique,
            defaults: await this.defaultsContext(tenantId, actor.userId),
            notes,
            titleKey: titleId ? jsonbKeyForField(titleId) : null,
        };
    }

    /**
     * Columnas con datos que quedaron SIN mapping — visibilidad de pérdida de
     * datos (0.36.5 del plugin).
     */
    private unmappedColumns(plan: ImportPlan): ImportCsvUnmappedColumn[] {
        const out: ImportCsvUnmappedColumn[] = [];
        plan.headers.forEach((header, colIdx) => {
            if (plan.mapping.has(colIdx) || colIdx === plan.idColumn || colIdx === plan.parentColumn) return;
            let rowsWithData = 0;
            let sampleCell = '';
            for (const row of plan.rows) {
                const cell = (row[colIdx] ?? '').trim();
                if (cell !== '') {
                    rowsWithData++;
                    if (sampleCell === '') sampleCell = cell.slice(0, 60);
                }
            }
            if (rowsWithData > 0) out.push({ column_index: colIdx, header, rows_with_data: rowsWithData, sample: sampleCell });
        });
        return out;
    }

    /**
     * Cuelga las filas importadas de su padre. Devuelve cuántas quedaron
     * vinculadas; lo que no se pudo resolver se reporta como error de fila
     * (la fila YA se importó — queda de primer nivel, no se pierde).
     *
     * Reglas (las mismas del create de records): el padre tiene que existir en
     * esta lista y ser de PRIMER NIVEL — no hay subtareas de subtareas, así
     * que un archivo con tres niveles importa el tercero aplanado y lo dice.
     */
    private async linkSubtasks(
        tenantId: number,
        listId: number,
        staged: LinkRow[],
        errors: ImportCsvRunResult['errors'],
    ): Promise<number> {
        const wanted = staged.filter((s) => s.parentRef !== '');
        if (wanted.length === 0) return 0;

        // Índice de los `__id` del archivo → id real recién creado.
        const byFileId = new Map<string, number>();
        for (const s of staged) {
            if (s.fileId !== '') byFileId.set(s.fileId, s.newId);
        }
        // Un id real sólo vale si es una raíz viva de ESTA lista (el chequeo
        // corre en el scope del tenant — un id ajeno simplemente no aparece).
        const externalIds = [
            ...new Set(
                wanted
                    .filter((s) => !byFileId.has(s.parentRef))
                    .map((s) => Number(s.parentRef))
                    .filter((n) => Number.isInteger(n) && n > 0),
            ),
        ];
        const validExternal = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.recordsRepo.rootIdsIn(tx, tenantId, listId, externalIds),
        );

        // Quién termina siendo hijo: un padre que a su vez es hijo daría un
        // tercer nivel, que el modelo no admite.
        const willBeChild = new Set<number>();
        for (const s of wanted) {
            const target = byFileId.get(s.parentRef);
            if (target !== undefined && target !== s.newId) willBeChild.add(s.newId);
        }

        const byParent = new Map<number, number[]>();
        for (const s of wanted) {
            const target = byFileId.get(s.parentRef)
                ?? (validExternal.has(Number(s.parentRef)) ? Number(s.parentRef) : undefined);
            if (target === undefined) {
                errors.push({
                    row: s.row,
                    message: `No se encontró el registro padre "${s.parentRef}" — la fila se importó al primer nivel.`,
                });
                continue;
            }
            if (target === s.newId) continue;
            if (willBeChild.has(target)) {
                errors.push({
                    row: s.row,
                    message: `"${s.parentRef}" ya es una subtarea: no hay subtareas dentro de subtareas — la fila se importó al primer nivel.`,
                });
                continue;
            }
            const bucket = byParent.get(target);
            if (bucket) bucket.push(s.newId);
            else byParent.set(target, [s.newId]);
        }

        let linked = 0;
        for (const [parentId, ids] of byParent) {
            await this.tenantDb.withTenant(tenantId, (tx) =>
                this.recordsRepo.setParent(tx, tenantId, listId, ids, parentId),
            );
            linked += ids.length;
        }
        return linked;
    }

    /**
     * v0.1.252 — Miembros del workspace por email y por nombre (minúsculas)
     * → id, para leer una columna de persona escrita como la exporta el CSV.
     * Un nombre repetido no resuelve (sería adivinar a quién).
     */
    async memberLookup(tenantId: number): Promise<Map<string, number>> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: users.id, name: users.name, email: users.email })
                .from(memberships)
                .innerJoin(users, eq(users.id, memberships.userId))
                .where(eq(memberships.tenantId, tenantId)),
        );
        const out = new Map<string, number>();
        const dupNames = new Set<string>();
        for (const u of rows) {
            out.set(u.email.toLowerCase(), u.id);
            const n = (u.name ?? '').trim().toLowerCase();
            if (n === '') continue;
            if (out.has(n) && out.get(n) !== u.id) dupNames.add(n);
            else out.set(n, u.id);
        }
        for (const n of dupNames) out.delete(n);
        return out;
    }

    /**
     * v0.1.299 — Cómo se lee el TEXTO de cada celda. Lo que viene de una
     * planilla de Excel (`source: 'xlsx'`) se lee con el formato regional y la
     * zona de la empresa: el navegador escribió los números con su decimal y
     * las fechas y horas en su reloj (las mismas con que se exportan). El CSV
     * conserva la lectura histórica (sin formato, horas en UTC).
     */
    async readOptions(tenantId: number, source: ImportSource | undefined): Promise<TextCoercionOptions> {
        // C1 — el campo «Equipo» se lee por el NOMBRE del equipo (así lo exporta).
        const teamRows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tenantId, tenantId)),
        );
        const teamLookup = teamRows.length > 0 ? { teams: buildTeamLookup(teamRows) } : {};
        if (source !== 'xlsx') return teamLookup;
        const format = await readTenantFormat(this.tenantDb, tenantId);
        return {
            ...teamLookup,
            numberFormat: format.number_format,
            dateFormat: format.date_format,
            timeZone: format.timezone ?? undefined,
        };
    }

    /** Campos importables: los que viven en `records.data` (sin relation/computed). */
    async importableFields(tenantId: number, listId: number): Promise<Field[]> {
        const all = await this.fields.listByListId(tenantId, listId);
        return all.filter((f) => isUserWritableType(f.type));
    }

    /**
     * Para cada columna mapeada a `select`/`multi_select`, añade al config del
     * campo cualquier etiqueta del CSV que no exista como opción (match
     * case-insensitive contra label Y value). Un solo write por campo.
     */
    async expandSelectOptions(
        tenantId: number,
        listId: number,
        rows: string[][],
        mapping: Map<number, string>,
        listFields: Field[],
    ): Promise<Record<string, SelectOption[]>> {
        const planned = planOptionExpansions(rows, mapping, listFields);
        const bySlug = new Map(listFields.map((f) => [f.slug, f]));
        const result: Record<string, SelectOption[]> = {};
        for (const [slug, newOptions] of planned) {
            const field = bySlug.get(slug);
            if (!field) continue;
            await this.fields.update(tenantId, String(listId), String(field.id), {
                config: { ...field.config, options: [...readOptions(field), ...newOptions] },
            });
            result[slug] = newOptions;
        }
        return result;
    }

    /**
     * Guarda, de las opciones planificadas, sólo las que aparecen en alguna
     * fila que se va a insertar. Un write por campo.
     */
    private async persistUsedOptions(
        tenantId: number,
        listId: number,
        planned: Map<string, SelectOption[]>,
        staged: StagedRow[],
        bySlug: Map<string, Field>,
    ): Promise<Record<string, SelectOption[]>> {
        const result: Record<string, SelectOption[]> = {};
        for (const [slug, candidates] of planned) {
            const field = bySlug.get(slug);
            if (!field) continue;
            const key = jsonbKeyForField(field.id);
            const used = new Set<string>();
            for (const row of staged) {
                const v = row.data[key];
                if (Array.isArray(v)) for (const item of v) used.add(String(item));
                else if (v !== undefined && v !== null) used.add(String(v));
            }
            const keep = candidates.filter((o) => used.has(o.value));
            if (keep.length === 0) continue;
            // `field` es la versión ampliada en memoria: se parte de las
            // opciones que ya tenía guardadas (las planificadas van al final).
            const saved = readOptions(field).filter((o) => !candidates.some((c) => c.value === o.value));
            await this.fields.update(tenantId, String(listId), String(field.id), {
                config: { ...field.config, options: [...saved, ...keep] },
            });
            result[slug] = keep;
        }
        return result;
    }
}

/**
 * Para cada columna mapeada a `select`/`multi_select`, las etiquetas del CSV
 * que no existen como opción (match sin distinguir mayúsculas contra etiqueta
 * y valor). Puro: no escribe nada.
 */
export function planOptionExpansions(
    rows: string[][],
    mapping: Map<number, string>,
    listFields: Field[],
): Map<string, SelectOption[]> {
    const bySlug = new Map(listFields.map((f) => [f.slug, f]));
    const out = new Map<string, SelectOption[]>();
    for (const [csvIdx, slug] of mapping) {
        const field = bySlug.get(slug);
        if (!field || (field.type !== 'select' && field.type !== 'multi_select')) continue;
        const rawValues = new Set<string>();
        for (const row of rows) {
            const cell = (row[csvIdx] ?? '').trim();
            if (cell === '') continue;
            if (field.type === 'multi_select') {
                for (const item of cell.split(/[,;]/)) {
                    const v = item.trim();
                    if (v !== '') rawValues.add(v);
                }
            } else {
                rawValues.add(cell);
            }
        }
        if (rawValues.size === 0) continue;
        const newOptions = planSelectExpansion(field, rawValues);
        if (newOptions.length > 0) out.set(slug, newOptions);
    }
    return out;
}

/** Copia del campo con otras opciones (para validar contra el campo ampliado). */
function withOptions(field: Field, options: SelectOption[]): Field {
    return { ...field, config: { ...field.config, options } };
}

/**
 * Las opciones NUEVAS que harían falta para que todos esos valores existan en
 * el select (match sin distinguir mayúsculas contra etiqueta y valor). Puro:
 * lo usan el import CSV y la sincronización desde SQL (v0.1.243).
 */
export function planSelectExpansion(field: Field, rawValues: Iterable<string>): SelectOption[] {
    const existing = readOptions(field);
    const known = new Set<string>();
    const usedSlugs: string[] = [];
    for (const opt of existing) {
        known.add(ciKey(opt.label));
        known.add(ciKey(opt.value));
        usedSlugs.push(opt.value);
    }
    const newOptions: SelectOption[] = [];
    for (const raw of rawValues) {
        const value = raw.trim();
        if (value === '' || known.has(ciKey(value))) continue;
        const optSlug = makeOptionSlug(value, usedSlugs);
        newOptions.push({ value: optSlug, label: value.slice(0, 190) });
        usedSlugs.push(optSlug);
        known.add(ciKey(value));
        known.add(ciKey(optSlug));
    }
    return newOptions;
}

/** Una fila validada, lista para insertar, con sus referencias de jerarquía. */
interface StagedRow {
    data: Record<string, unknown>;
    /** Nº de fila humano (para los errores). */
    row: number;
    /** Valor de la columna `__id` (identificador DENTRO del archivo). */
    fileId: string;
    /** Valor de la columna `__parent`: un `__id` del archivo o un id real. */
    parentRef: string;
    /** Id real, disponible después del insert. */
    newId?: number;
}

/** Filas que se leen e insertan de una vez. */
const IMPORT_CHUNK = 500;
/** Filas que quedaron afuera y se guardan para armar el archivo a corregir. */
const LEFT_OUT_MAX = 5_000;

interface LinkRow {
    row: number;
    fileId: string;
    parentRef: string;
    newId: number;
}

interface CellIssue {
    column: number;
    header: string;
    field: Field;
    raw: string;
    reason: 'coerce_empty' | 'invalid';
    message: string;
}

type RowReading =
    | { kind: 'empty' }
    | { kind: 'ok'; staged: StagedRow; cells: CellIssue[] }
    | { kind: 'out'; cells: CellIssue[]; message: string };

interface ImportPlan {
    list: List;
    headers: string[];
    rows: string[][];
    truncated: boolean;
    /** Dónde está cada fila en la planilla (sólo para nombrarlas). */
    rowMap: ImportRowMap;
    mapping: Map<number, string>;
    idColumn: number | null;
    parentColumn: number | null;
    bySlug: Map<string, Field>;
    required: Field[];
    plannedOptions: Map<string, SelectOption[]>;
    members: Map<string, number> | undefined;
    readOpts: TextCoercionOptions;
    unique: UniqueTracker;
    defaults: DefaultContext;
    notes: string[];
    titleKey: string | null;
}

/** Por dónde va una importación. Se guarda con cada tanda (JSON): alcanza para seguirla en otro proceso. */
export interface ImportRunState {
    /** Índice de la próxima fila de datos (0 = la primera). */
    next: number;
    /** El mapping con los campos ya creados. */
    mapping: Record<string, string>;
    created_fields: ImportCsvRunResult['created_fields'];
    expanded_options: Record<string, SelectOption[]>;
    imported: number;
    skipped: number;
    errors: Array<{ row: number; message: string }>;
    error_count: number;
    warnings: ImportCsvCellWarning[];
    warning_count: number;
    /** Filas que no entraron y por qué (para el archivo a corregir). */
    left_out: Array<[row: number, message: string]>;
    /** La edición del historial masivo: con ella se deshace. */
    edit_id: number | null;
}

export interface ImportRun {
    plan: ImportPlan;
    state: ImportRunState;
    onInvalid: ImportOnInvalid | undefined;
    /** Cuántos errores y avisos se listan (el resto sólo se cuenta). */
    listed: number;
    links: LinkRow[];
    userId: number;
    finished: boolean;
}

/** Las filas con problema de un archivo y el archivo entero, para armar la planilla a corregir. */
export interface ProblemRows {
    headers: string[];
    data: string[][];
    rows: Array<{ row: number; message: string }>;
    listName: string;
    listSlug: string;
}

function cellProblem(c: CellIssue, row: number): ImportCellProblem {
    return { row, column_index: c.column, header: c.header, field_label: c.field.label, field_type: c.field.type, raw: c.raw, message: c.message };
}

/** Un campo que todavía no existe, para revisar el archivo como si ya estuviera creado. */
function draftField(listId: number, id: number, slug: string, spec: ImportCsvNewField): Field {
    return {
        id,
        list_id: listId,
        slug,
        label: spec.label,
        type: spec.type,
        config: {},
        is_required: false,
        is_unique: false,
        is_primary: false,
        position: 0,
    } as unknown as Field;
}

// --- Helpers puros del import CSV -------------------------------------------

function errMessage(err: unknown): string {
    if (err instanceof HttpException) {
        const res = err.getResponse();
        if (typeof res === 'object' && res !== null && 'message' in res) return String(res.message);
    }
    return err instanceof Error ? err.message : 'Error.';
}

function readOptions(field: Field): SelectOption[] {
    const raw = (field.config as { options?: unknown }).options;
    if (!Array.isArray(raw)) return [];
    const out: SelectOption[] = [];
    for (const opt of raw) {
        if (opt && typeof opt === 'object') {
            const value = String((opt as { value?: unknown }).value ?? '');
            if (value === '') continue;
            const label = String((opt as { label?: unknown }).label ?? value);
            out.push({ value, label });
        } else if (typeof opt === 'string' && opt !== '') {
            out.push({ value: opt, label: opt });
        }
    }
    return out;
}

/**
 * Convierte el string del CSV al shape que espera `validateFieldValue` para
 * cada tipo. Best-effort: si no parsea, se devuelve el crudo y el validador
 * reporta el error con mensaje por campo.
 *
 * v0.1.287 — la implementación vive en `packages/shared`
 * (`coerceTextToFieldValue`): la comparte el PEGAR de la tabla, que convierte
 * en el navegador. Así un valor pegado se lee igual que uno importado.
 */
export function coerceCellValue(raw: string, field: Field, members?: Map<string, number>, opts: TextCoercionOptions = {}): unknown {
    return coerceTextToFieldValue(raw, field, { ...opts, members });
}

/** Lower-case Unicode-aware ("AL DÍA" ↔ "al día"). */
function ciKey(s: string): string {
    return s.toLocaleLowerCase('es');
}

/** Normaliza una fecha escrita a mano (ver `normalizeDateString` en shared). */
export function normalizeDateString(v: string, type: 'date' | 'datetime'): string {
    return sharedNormalizeDateString(v, type);
}

/**
 * Sugiere `csv_column_index → field_slug` con match difuso (port de
 * `similar_text`, score 0-100, threshold ≥60). Cada slug se usa una sola vez.
 */
function suggestMapping(headers: string[], listFields: Field[]): Record<string, string> {
    const suggestions: Record<string, string> = {};
    const usedSlugs = new Set<string>();
    headers.forEach((header, idx) => {
        // Un archivo que salió del propio export trae las columnas de
        // jerarquía con estas cabeceras: se re-mapean solas.
        const norm = normalizeKey(header);
        if (norm === normalizeKey(EXPORT_ID_HEADER)) {
            suggestions[String(idx)] = IMPORT_ID_COLUMN;
            return;
        }
        if (norm === normalizeKey(EXPORT_PARENT_HEADER)) {
            suggestions[String(idx)] = IMPORT_PARENT_COLUMN;
            return;
        }
        let bestSlug: string | null = null;
        let bestScore = 0;
        const normHeader = normalizeKey(header);
        for (const f of listFields) {
            if (usedSlugs.has(f.slug)) continue;
            for (const cand of [normalizeKey(f.slug), normalizeKey(f.label)]) {
                const score = similarityPct(normHeader, cand);
                if (score > bestScore) {
                    bestScore = score;
                    bestSlug = f.slug;
                }
            }
        }
        if (bestSlug !== null && bestScore >= 60) {
            suggestions[String(idx)] = bestSlug;
            usedSlugs.add(bestSlug);
        }
    });
    return suggestions;
}

/** lowercase + sin diacríticos + no-alfanumérico → `_` (como el plugin). */
function normalizeKey(s: string): string {
    const flat = s
        .toLowerCase()
        .trim()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '');
    return flat.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** Port de PHP `similar_text` (% = chars comunes × 200 / suma de largos). */
function similarityPct(a: string, b: string): number {
    if (a.length + b.length === 0) return 0;
    return (similarChars(a, b) * 200) / (a.length + b.length);
}

function similarChars(a: string, b: string): number {
    if (a.length === 0 || b.length === 0) return 0;
    let max = 0;
    let posA = 0;
    let posB = 0;
    for (let i = 0; i < a.length; i++) {
        for (let j = 0; j < b.length; j++) {
            let k = 0;
            while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
            if (k > max) {
                max = k;
                posA = i;
                posB = j;
            }
        }
    }
    if (max === 0) return 0;
    return (
        max
        + similarChars(a.slice(0, posA), b.slice(0, posB))
        + similarChars(a.slice(posA + max), b.slice(posB + max))
    );
}

/** Slugify para `option.value`, único contra los ya usados (`vencido_2`, …). */
function makeOptionSlug(label: string, usedSlugs: string[]): string {
    let base = normalizeKey(label);
    if (base === '') base = 'option';
    if (!usedSlugs.includes(base)) return base;
    let i = 2;
    while (usedSlugs.includes(`${base}_${i}`)) i++;
    return `${base}_${i}`;
}

export interface ImportActor {
    userId: number;
    role: Role;
    /** C1 — equipos de la persona (ACL por equipo y «los asignados» por equipo). */
    teamIds?: readonly number[];
}

/** El ACL de la lista tiene que dejarle CREAR registros a esta persona. */
function assertCanCreate(settings: Record<string, unknown>, actor: ImportActor): void {
    if (!effectivePermissions(settings, actor).create) {
        throw new ForbiddenException({
            code: 'forbidden_create',
            message: 'Tu rol no puede crear registros en esta lista',
            data: { status: 403 },
        });
    }
}

/** C4 — el aviso de una columna que apunta a un campo de sólo lectura para quien importa. */
export function readonlyColumnMessage(column: string, label: string): string {
    return `La columna «${column}» apunta a «${label}», que tu acceso a esta lista sólo te deja ver: se ignoró.`;
}
