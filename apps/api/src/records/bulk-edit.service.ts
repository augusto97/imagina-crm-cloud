import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
    BULK_EDIT_APPLY_CHUNK,
    BULK_EDIT_AUTOMATION_MAX,
    BULK_EDIT_MAX_TARGET,
    applyBulkOperations,
    bulkOpsFor,
    isThroughField,
    managedFieldLockMap,
    mirrorCellAccess,
    mirrorFieldMap,
    mirrorValueError,
    readMirrorListMarker,
    resolveTitleFieldId,
    summarizeBulkOperations,
    type BulkEditPreview,
    type BulkEditResult,
    type BulkEditTarget,
    type BulkField,
    type BulkOperation,
    type BulkRowResult,
    type Field,
    type List,
} from '@imagina-base/shared';
import { RealtimeService } from '../realtime/realtime.service';
import { BulkHistoryService, type BulkItemInput } from './bulk-history.service';
import { RecordsService, type Actor } from './records.service';
import { can } from '../authz/can';
import { readonlyFieldIdsFor } from '../lists/list-acl';

export interface AutomationBulkOutcome {
    total: number;
    changed: number;
    unchanged: number;
    failed: number;
    errors: string[];
    edit_id: number | null;
}

/** Cuántos ejemplos muestra la vista previa y cuántos errores lista. */
const SAMPLE_SIZE = 25;
const ERROR_LIST = 50;

/**
 * Edición masiva (v0.1.216). La vista previa y la escritura calculan con la
 * MISMA función (`applyBulkOperations`, shared) sobre los valores ACTUALES de
 * cada fila; escribir pasa por `RecordsService.update`, así que una edición
 * masiva es exactamente N ediciones a mano: validación, permisos por fila,
 * bitácora, automatizaciones y —en una lista de tienda— reglas de lo que la
 * tienda acepta y el envío a WooCommerce.
 *
 * El cliente pide la vista previa (que resuelve TODOS los registros
 * abarcados, hasta 5.000) y aplica en tandas de 200 los ids que devuelve:
 * cada pedido es corto, hay barra de avance, y lo que se escribe es lo que
 * se previsualizó (una fila que entró al filtro después no se cuela).
 */
@Injectable()
export class BulkEditService {
    constructor(
        private readonly records: RecordsService,
        private readonly realtime: RealtimeService,
        private readonly history: BulkHistoryService,
    ) {}

    async preview(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        target: BulkEditTarget,
        operations: BulkOperation[],
        /** Cuántos registros como mucho (una automatización lleva su propio tope). */
        max = BULK_EDIT_MAX_TARGET,
    ): Promise<BulkEditPreview> {
        // Editar TODO lo que coincide con un filtro es la acción masiva de
        // verdad: exige `bulk_actions` (un agente edita su selección, no la lista).
        if (!('ids' in target) && !can(actor, 'bulk_actions')) {
            throw new ForbiddenException({
                code: 'forbidden_bulk',
                message: 'Tu rol no puede editar en lote todos los registros de un filtro: selecciona las filas.',
                data: { status: 403 },
            });
        }
        const loaded = await this.records.bulkRows(tenantId, actor, listIdOrSlug, target, max);
        const ctx = this.context(loaded.list, loaded.fields, loaded.hiddenIds, operations, readonlyFieldIdsFor(loaded.list.settings, actor));
        const out: BulkEditPreview = { total: loaded.total, ids: [], unchanged: 0, error_count: 0, errors: [], sample: [] };
        for (const row of loaded.rows) {
            const res = this.compute(ctx, row);
            if (res.errors.length > 0) {
                out.error_count++;
                if (out.errors.length < ERROR_LIST) {
                    out.errors.push({ id: row.id, title: ctx.title(row.data, row.id), message: res.errors.map((e) => e.message).join(' · ') });
                }
                continue;
            }
            if (res.changes.length === 0) {
                out.unchanged++;
                continue;
            }
            out.ids.push(row.id);
            if (out.sample.length < SAMPLE_SIZE) out.sample.push({ id: row.id, title: ctx.title(row.data, row.id), changes: res.changes });
        }
        return out;
    }

    async apply(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        ids: number[],
        operations: BulkOperation[],
        editId?: number,
        /**
         * v0.1.221 — la corre una automatización: su nombre encabeza el
         * resumen del historial y los cambios no re-disparan automatizaciones.
         */
        opts: { summaryPrefix?: string; noAutomations?: boolean } = {},
    ): Promise<BulkEditResult> {
        const loaded = await this.records.bulkRows(tenantId, actor, listIdOrSlug, { ids }, BULK_EDIT_APPLY_CHUNK);
        const ctx = this.context(loaded.list, loaded.fields, loaded.hiddenIds, operations, readonlyFieldIdsFor(loaded.list.settings, actor));
        const result: BulkEditResult = { succeeded: [], unchanged: [], failed: [], edit_id: editId ?? null };
        const found = new Set(loaded.rows.map((r) => r.id));
        // Lo que no se encontró (borrado entre la vista previa y ahora, o fuera
        // del alcance de edición de la persona) se informa, no se calla.
        for (const id of ids) if (!found.has(id)) result.failed.push({ id, message: 'El registro ya no existe o no lo puedes editar.' });
        // v0.1.218 — El historial: la edición se abre en la primera tanda y
        // cada fila escrita deja su antes y después (lo que sirve para deshacer).
        const labelOf = (id: number) => ctx.bulkFields.get(id)?.label ?? `#${id}`;
        const relFieldIds = new Set(loaded.fields.filter((f) => f.type === 'relation').map((f) => f.id));
        result.edit_id = await this.history.openEdit(
            tenantId,
            actor.userId,
            loaded.list.id,
            'records',
            editId,
            (opts.summaryPrefix ?? '') + summarizeBulkOperations(operations, labelOf),
            operations,
        );
        const items: BulkItemInput[] = [];
        for (const row of loaded.rows) {
            const res = this.compute(ctx, row);
            if (res.errors.length > 0) {
                result.failed.push({ id: row.id, message: res.errors.map((e) => e.message).join(' · ') });
                continue;
            }
            if (Object.keys(res.patch).length === 0) {
                result.unchanged.push(row.id);
                continue;
            }
            try {
                const saved = await this.records.update(tenantId, actor, String(loaded.list.id), row.id, { data: res.patch }, { silent: true, noAutomations: opts.noAutomations, lean: true, prepared: { list: loaded.list, fields: loaded.fields } });
                result.succeeded.push(row.id);
                // El DESPUÉS es lo que quedó guardado (ya validado y normalizado),
                // no el pedido: así, al deshacer, «sigue igual» se compara bien.
                const before: Record<string, unknown> = {};
                const after: Record<string, unknown> = {};
                for (const key of Object.keys(res.patch)) {
                    const fid = Number(key.slice(1));
                    if (relFieldIds.has(fid)) {
                        before[key] = row.relations[fid] ?? [];
                        after[key] = saved.relations?.[key] ?? res.patch[key];
                    } else {
                        before[key] = row.data[key] ?? null;
                        after[key] = (saved.data as Record<string, unknown>)[key] ?? null;
                    }
                }
                items.push({ recordId: row.id, title: ctx.title(row.data, row.id), before, after });
            } catch (err) {
                result.failed.push({ id: row.id, message: explain(err) });
            }
        }
        await this.history.addItems(tenantId, result.edit_id, items);
        // Un solo aviso de realtime por tanda (no uno por fila).
        if (result.succeeded.length > 0) this.realtime.records(tenantId, loaded.list.id);
        return result;
    }

    /**
     * v0.1.221 — La acción «Editar en lote» de una automatización: resuelve
     * todo lo que coincide con su filtro EN ESTE MOMENTO y lo edita en tandas,
     * como si lo hiciera una persona admin (validación, reglas de la tienda,
     * bitácora, historial con deshacer) pero sin volver a disparar
     * automatizaciones con esos cambios.
     */
    async runForAutomation(
        tenantId: number,
        listId: number,
        automationName: string,
        target: BulkEditTarget,
        operations: BulkOperation[],
    ): Promise<AutomationBulkOutcome> {
        const system: Actor = { userId: 0, role: 'admin' };
        const preview = await this.preview(tenantId, system, String(listId), target, operations, BULK_EDIT_AUTOMATION_MAX);
        const outcome: AutomationBulkOutcome = {
            total: preview.total,
            changed: 0,
            unchanged: preview.unchanged,
            failed: preview.error_count,
            errors: preview.errors.slice(0, 5).map((e) => `${e.title}: ${e.message}`),
            edit_id: null,
        };
        let editId: number | undefined;
        for (let i = 0; i < preview.ids.length; i += BULK_EDIT_APPLY_CHUNK) {
            const res = await this.apply(tenantId, system, String(listId), preview.ids.slice(i, i + BULK_EDIT_APPLY_CHUNK), operations, editId, {
                summaryPrefix: `Automatización «${automationName}»: `,
                noAutomations: true,
            });
            editId = res.edit_id ?? editId;
            outcome.changed += res.succeeded.length;
            outcome.unchanged += res.unchanged.length;
            outcome.failed += res.failed.length;
            for (const f of res.failed) if (outcome.errors.length < 5) outcome.errors.push(`#${f.id}: ${f.message}`);
        }
        outcome.edit_id = editId ?? null;
        return outcome;
    }

    // ── Detalles ─────────────────────────────────────────────────────────────

    /**
     * `hiddenIds`: lo que quien edita NO ve, tal como lo calcula `bulkRows` (el
     * mismo conjunto del listado: ocultos, búsquedas/resúmenes restringidos y
     * calculados que dependen de ellos). SEC — antes sólo se miraban los slugs
     * ocultos: un resumen restringido servía de origen de una copia.
     */
    private context(
        list: List,
        fields: Field[],
        hiddenIds: ReadonlySet<number>,
        operations: BulkOperation[],
        /** C4 — lo que quien edita ve pero no puede cambiar (vacío para el admin y el sistema). */
        readonlyIds: ReadonlySet<number> = new Set(),
    ) {
        const byId = new Map(fields.map((f) => [f.id, f]));
        // Las columnas que la operación ESCRIBE y las que LEE (operandos, origen de una copia).
        for (const op of operations) {
            const field = byId.get(op.field_id);
            if (!field) throw badOp('Una de las columnas ya no existe en esta lista.');
            if (hiddenIds.has(field.id)) throw badOp(`No puedes editar «${field.label}».`);
            if (readonlyIds.has(field.id)) throw badOp(`Puedes ver «${field.label}», pero tu acceso a esta lista no te deja cambiarlo.`);
            if (field.type === 'computed' || isThroughField(field.type)) {
                throw badOp(`«${field.label}» se calcula sola: no se edita.`);
            }
            if (field.type === 'ai') throw badOp(`«${field.label}» lo completa la IA: no se edita a mano.`);
            if (!bulkOpsFor(field.type).includes(op.op)) throw badOp(`«${field.label}» no admite esa operación.`);
            for (const readId of readsOf(op)) {
                const src = byId.get(readId);
                if (!src || hiddenIds.has(src.id)) throw badOp('Una de las columnas del cálculo no existe o no la puedes ver.');
            }
        }
        const bulkFields = new Map<number, BulkField>(
            fields.map((f) => [f.id, { id: f.id, label: f.label, type: f.type, config: f.config, is_required: f.is_required }]),
        );
        const titleId = resolveTitleFieldId(fields, list.settings);
        // v0.1.333 — una lista de una tienda o de un sitio WordPress (lista espejo).
        const marker = readMirrorListMarker(list.settings);
        return {
            operations,
            bulkFields,
            marker,
            // E5 + v0.1.383 — las columnas protegidas (SLA, cobros, suscripciones).
            managed: managedFieldLockMap(list.settings),
            title: (data: Record<string, unknown>, id: number): string => {
                const v = titleId ? data[`f${titleId}`] : null;
                return typeof v === 'string' && v.trim() !== '' ? v.slice(0, 120) : `Registro #${id}`;
            },
        };
    }

    private compute(
        ctx: ReturnType<BulkEditService['context']>,
        row: { id: number; data: Record<string, unknown>; relations: Record<number, number[]> },
    ): BulkRowResult {
        const res = applyBulkOperations(ctx.operations, ctx.bulkFields, row);
        const locked = res.changes.find((c) => ctx.managed.has(c.field_id));
        if (locked) {
            const label = ctx.bulkFields.get(locked.field_id)?.label ?? 'Esa columna';
            const reason = ctx.managed.get(locked.field_id)?.reason ?? 'No se edita a mano.';
            return { patch: {}, changes: [], errors: [{ field_id: locked.field_id, message: `${label}: ${reason}` }] };
        }
        if (res.errors.length > 0 || !ctx.marker || res.changes.length === 0) return res;
        // Lista de una tienda: las MISMAS reglas que una edición a mano
        // (la vista previa avisa por fila en vez de fallar al aplicar).
        const merged = { ...row.data, ...res.patch };
        const marker = ctx.marker;
        const map = mirrorFieldMap(marker);
        const get = (slug: string): unknown => {
            const id = map[slug];
            return id ? merged[`f${id}`] : undefined;
        };
        for (const change of res.changes) {
            const label = ctx.bulkFields.get(change.field_id)?.label ?? 'Esa columna';
            const access = mirrorCellAccess(marker, change.field_id, get);
            if (access.access === 'locked') {
                return { patch: {}, changes: [], errors: [{ field_id: change.field_id, message: `${label}: ${access.reason}` }] };
            }
            if (access.access === 'editable') {
                const err = mirrorValueError(marker, change.field_id, change.after, get);
                if (err) return { patch: {}, changes: [], errors: [{ field_id: change.field_id, message: `${label}: ${err}` }] };
            }
        }
        return res;
    }
}

function readsOf(op: BulkOperation): number[] {
    if (op.op === 'copy') return [op.source_field_id];
    if (op.op === 'calc') {
        return [op.left, op.right].flatMap((o) => ('field_id' in o ? [o.field_id] : []));
    }
    return [];
}

function badOp(message: string): BadRequestException {
    return new BadRequestException({ code: 'bulk_invalid_operation', message, data: { status: 400 } });
}

function explain(err: unknown): string {
    if (err && typeof err === 'object' && 'getResponse' in err && typeof (err as { getResponse: unknown }).getResponse === 'function') {
        const body = (err as { getResponse: () => unknown }).getResponse();
        if (body && typeof body === 'object') {
            const b = body as { message?: unknown; data?: { errors?: Record<string, unknown> } };
            const detail = b.data?.errors ? Object.values(b.data.errors).map(String).join(' · ') : '';
            if (typeof b.message === 'string') return detail ? `${b.message}: ${detail}` : b.message;
        }
    }
    return err instanceof Error ? err.message : 'Error';
}
