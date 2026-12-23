import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import {
    batchCreateRecordsSchema,
    batchDeleteRecordsSchema,
    batchUpdateRecordsSchema,
    type BatchCreateRecordsInput,
    type BatchCreateRecordsResult,
    type BatchDeleteRecordsInput,
    type BatchDeleteRecordsResult,
    type BatchUpdateRecordsInput,
    type BatchUpdateRecordsResult,
    bulkEditApplySchema,
    bulkEditPreviewSchema,
    bulkRecordsSchema,
    bulkStructureApplySchema,
    bulkStructurePreviewSchema,
    type BulkStructureApplyInput,
    type BulkStructurePreview,
    type BulkStructurePreviewInput,
    type BulkStructureResult,
    type BulkEditApplyInput,
    type BulkEditPreview,
    type BulkEditPreviewInput,
    type BulkEditResult,
    createRecordSchema,
    listRecordsQuerySchema,
    updateRecordDescriptionSchema,
    updateRecordSchema,
    type BulkRecordsInput,
    type CreateRecordInput,
    type ListRecordsQuery,
    type RecordDto,
    type RichDoc,
    type UpdateRecordDescriptionInput,
    type UpdateRecordInput,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TenantGuard } from '../tenancy/tenant.guard';
import { BulkEditService } from './bulk-edit.service';
import { BulkStructureService } from './bulk-structure.service';
import { RecordsService, type Actor, type RecordsPage } from './records.service';
import { aclOf } from '../tenancy/acl-of';
import { AllowGuest } from '../tenancy/allow-guest.decorator';
import { listForRequest } from '../guests/guest-gate';
import { ListsService } from '../lists/lists.service';

/**
 * CRUD de registros por lista (CONTRACT.md §1). El listado usa cursor
 * pagination keyset + filter tree. Las capabilities se validan por acción,
 * con variantes `_own_` (scoping por created_by) resueltas en el service.
 */
@Controller('lists/:list/records')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class RecordsController {
    constructor(
        private readonly records: RecordsService,
        private readonly bulkEdit: BulkEditService,
        private readonly bulkStructure: BulkStructureService,
        private readonly lists: ListsService,
    ) {}

    @Get()
    @AllowGuest()
    @RequireCapability('view_records', 'view_own_records')
    async list(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Query() rawQuery: Record<string, unknown>,
    ): Promise<RecordsPage> {
        const query = parseListQuery(rawQuery);
        if (req.tenant!.role === 'guest') {
            // C3 — una lista que no le compartieron no existe; y un invitado
            // no recorre registros por sus relaciones (no las ve).
            await listForRequest(this.lists, req, list);
            query.related_to = undefined;
        }
        return this.records.list(tenantId(req), actor(req), list, query);
    }

    @Post('bulk')
    @HttpCode(200)
    @RequireCapability('edit_records', 'edit_own_records', 'delete_records', 'delete_own_records')
    bulk(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(bulkRecordsSchema)) input: BulkRecordsInput,
    ): Promise<{ succeeded: number[]; failed: Array<{ id: number; message: string }> }> {
        return this.records.bulk(tenantId(req), actor(req), list, input.action, input.ids, input.values);
    }

    /**
     * Edición masiva (v0.1.216): vista previa sobre la selección o sobre
     * todo lo que coincide con los filtros (devuelve los ids que cambian), y
     * aplicación en tandas de hasta 200 de esos ids.
     */
    @Post('bulk-edit/preview')
    @HttpCode(200)
    @RequireCapability('edit_records', 'edit_own_records')
    bulkEditPreview(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(bulkEditPreviewSchema)) input: BulkEditPreviewInput,
    ): Promise<BulkEditPreview> {
        return this.bulkEdit.preview(tenantId(req), actor(req), list, input.target, input.operations);
    }

    @Post('bulk-edit')
    @HttpCode(200)
    @RequireCapability('edit_records', 'edit_own_records')
    bulkEditApply(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(bulkEditApplySchema)) input: BulkEditApplyInput,
    ): Promise<BulkEditResult> {
        return this.bulkEdit.apply(tenantId(req), actor(req), list, input.ids, input.operations, input.edit_id);
    }

    /**
     * Acciones de estructura en lote (v0.1.220): mover como subtareas,
     * duplicar y borrar. La capability fina (crear / editar / borrar, y
     * `bulk_actions` para actuar por filtro) la resuelve el service según la
     * acción pedida.
     */
    @Post('bulk-structure/preview')
    @HttpCode(200)
    @RequireCapability('edit_records', 'edit_own_records', 'create_records', 'delete_records', 'delete_own_records')
    bulkStructurePreview(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(bulkStructurePreviewSchema)) input: BulkStructurePreviewInput,
    ): Promise<BulkStructurePreview> {
        return this.bulkStructure.preview(tenantId(req), actor(req), list, input.action, input.target, input.parent_id, input.include_subtasks);
    }

    @Post('bulk-structure')
    @HttpCode(200)
    @RequireCapability('edit_records', 'edit_own_records', 'create_records', 'delete_records', 'delete_own_records')
    bulkStructureApply(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(bulkStructureApplySchema)) input: BulkStructureApplyInput,
    ): Promise<BulkStructureResult> {
        return this.bulkStructure.apply(
            tenantId(req),
            actor(req),
            list,
            input.action,
            input.ids,
            input.parent_id,
            input.include_subtasks,
            input.edit_id,
        );
    }

    /**
     * v0.1.287 — Varias filas con valores distintos por fila en UNA llamada
     * (pegar desde Excel, rellenar hacia abajo, deshacer/rehacer). Cada fila
     * pasa por el mismo camino que una edición de celda; los errores vuelven
     * por celda o por fila sin abortar el resto. Ruta estática: Fastify la
     * resuelve antes que `PATCH /:id`.
     */
    @Patch('batch')
    @AllowGuest()
    @RequireCapability('edit_records', 'edit_own_records')
    batchUpdate(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(batchUpdateRecordsSchema)) input: BatchUpdateRecordsInput,
    ): Promise<BatchUpdateRecordsResult> {
        return this.records.batchUpdate(tenantId(req), actor(req), list, input.items);
    }

    /**
     * v0.1.294 — Alta de varias filas (pegar desde Excel más filas de las que
     * hay en la tabla; rehacer ese pegado). Ruta estática: no choca con `POST /`.
     */
    @Post('batch')
    @HttpCode(200)
    @RequireCapability('create_records')
    batchCreate(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(batchCreateRecordsSchema)) input: BatchCreateRecordsInput,
    ): Promise<BatchCreateRecordsResult> {
        return this.records.batchCreate(tenantId(req), actor(req), list, input.items);
    }

    /** v0.1.294 — Deshacer un pegado que creó filas: las borra salvo las que cambiaron. */
    @Post('batch-delete')
    @HttpCode(200)
    @RequireCapability('delete_records', 'delete_own_records')
    batchDelete(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(batchDeleteRecordsSchema)) input: BatchDeleteRecordsInput,
    ): Promise<BatchDeleteRecordsResult> {
        return this.records.batchRemove(tenantId(req), actor(req), list, input.items);
    }

    /**
     * v0.1.336 — En una lista espejo (la tienda o el sitio): cuántas filas ya se
     * borraron en la fuente y se pueden quitar de la app.
     */
    @Get('source-gone')
    @RequireCapability('delete_records', 'delete_own_records')
    async sourceGone(@Req() req: FastifyRequest, @Param('list') list: string): Promise<{ data: { count: number } }> {
        return { data: { count: await this.records.sourceGoneCount(tenantId(req), list) } };
    }

    @Get(':id')
    @AllowGuest()
    @RequireCapability('view_records', 'view_own_records')
    get(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<RecordDto> {
        return this.records.get(tenantId(req), actor(req), list, id);
    }

    /**
     * Descripción rica del registro (v0.1.133). Endpoint aparte del record
     * porque el documento NO viaja en el listado: se pide al abrir la ficha y
     * se guarda solo (autosave), sin arrastrar el resto de los campos.
     */
    @Get(':id/description')
    @AllowGuest()
    @RequireCapability('view_records', 'view_own_records')
    async getDescription(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<{ description: RichDoc | null }> {
        const description = await this.records.getDescription(tenantId(req), actor(req), list, id);
        return { description };
    }

    @Patch(':id/description')
    @AllowGuest()
    @RequireCapability('edit_records', 'edit_own_records')
    async updateDescription(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(updateRecordDescriptionSchema)) input: UpdateRecordDescriptionInput,
    ): Promise<{ description: RichDoc | null }> {
        const description = await this.records.updateDescription(
            tenantId(req),
            actor(req),
            list,
            id,
            input,
        );
        return { description };
    }

    @Post()
    @HttpCode(201)
    @AllowGuest()
    @RequireCapability('create_records')
    async create(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(createRecordSchema)) input: CreateRecordInput,
    ): Promise<RecordDto> {
        if (req.tenant!.role === 'guest') {
            await listForRequest(this.lists, req, list);
            // C3 — un invitado no crea subtareas de registros que no ve.
            if (input.parent_id !== undefined && input.parent_id !== null) {
                await this.records.get(tenantId(req), actor(req), list, input.parent_id);
            }
        }
        // Límite de records por plan (STANDALONE §11): lo aplica el service
        // (v0.1.228), así vale también para los caminos que no pasan por aquí.
        return this.records.create(tenantId(req), actor(req), list, input);
    }

    @Patch(':id')
    @AllowGuest()
    @RequireCapability('edit_records', 'edit_own_records')
    update(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(updateRecordSchema)) input: UpdateRecordInput,
    ): Promise<RecordDto> {
        return this.records.update(tenantId(req), actor(req), list, id, input);
    }

    @Delete(':id')
    @HttpCode(204)
    @RequireCapability('delete_records', 'delete_own_records')
    async remove(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<void> {
        await this.records.remove(tenantId(req), actor(req), list, id);
    }
}

function tenantId(req: FastifyRequest): number {
    return req.tenant!.tenantId;
}

function actor(req: FastifyRequest): Actor {
    return { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
}

/**
 * Parsea la query de listado. El árbol de filtros viaja como JSON codificado
 * en el query param `filter_tree` (mismo nombre que usan grouped-bundle y
 * aggregates — y que manda el front); se acepta también el alias histórico
 * `filter`. El resto (cursor/limit/sort_dir) son params planos. Todo se
 * valida con Zod.
 */
export function parseListQuery(raw: Record<string, unknown>): ListRecordsQuery {
    const candidate: Record<string, unknown> = {
        cursor: raw.cursor,
        limit: raw.limit,
        sort_dir: raw.sort_dir,
        sort: raw.sort,
        search: raw.search,
        // Subtareas (v0.1.132). OJO: este objeto es un WHITELIST — lo que no
        // se copia aquí se descarta en silencio (fue exactamente el bug de
        // v0.1.68 con `filter_tree`).
        parent: raw.parent,
        include_subtasks: raw.include_subtasks,
        // Paginación por página (v0.1.187) — mismo whitelist, misma trampa.
        page: raw.page,
        with_total: raw.with_total,
        // v0.1.209 — selección y vinculados. Mismo whitelist, misma trampa.
        ids: raw.ids,
        related_to: raw.related_to,
        // v0.1.511 (A18b) — «En el estado» de la tabla. Mismo whitelist.
        with_status_since: raw.with_status_since,
    };
    const rawTree = typeof raw.filter_tree === 'string' ? raw.filter_tree : raw.filter;
    if (typeof rawTree === 'string' && rawTree.trim() !== '') {
        try {
            candidate.filter_tree = JSON.parse(rawTree);
        } catch {
            throw new BadRequestException({
                code: 'invalid_filter',
                message: 'El filtro no se pudo leer. Quítalo y vuelve a armarlo.',
                data: { status: 400 },
            });
        }
    }
    const parsed = listRecordsQuerySchema.safeParse(candidate);
    if (!parsed.success) {
        throw new BadRequestException({
            code: 'validation_failed',
            message: 'Query de listado inválida',
            data: { status: 400 },
        });
    }
    return parsed.data;
}
