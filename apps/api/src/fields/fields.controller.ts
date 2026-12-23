import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    Patch,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import {
    appendFieldOptionSchema,
    createFieldSchema,
    fieldConvertPreviewRequestSchema,
    reorderFieldsSchema,
    updateFieldSchema,
    type AppendFieldOptionInput,
    type CreateFieldInput,
    type Field,
    type FieldConvertPreview,
    type FieldConvertPreviewRequest,
    type ReorderFieldsInput,
    type UpdateFieldInput,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { AuditService } from '../audit/audit.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TenantGuard } from '../tenancy/tenant.guard';
import { FieldsService, type RelationPath } from './fields.service';
import { aclOf } from '../tenancy/acl-of';
import { AllowGuest } from '../tenancy/allow-guest.decorator';
import { fieldsForGuest, listForRequest } from '../guests/guest-gate';
import { ListsService } from '../lists/lists.service';

/**
 * CRUD de campos por lista (CONTRACT.md §1). Rutas anidadas bajo la lista;
 * mutaciones de schema exigen `manage_fields`.
 */
@Controller('lists/:list/fields')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class FieldsController {
    constructor(
        private readonly fields: FieldsService,
        private readonly audit: AuditService,
        private readonly lists: ListsService,
    ) {}

    @Get()
    @AllowGuest()
    async all(@Req() req: FastifyRequest, @Param('list') list: string): Promise<{ data: Field[] }> {
        // C3 — un invitado: sólo si la lista se la compartieron, y sin los
        // campos que no ve.
        const owner = req.tenant!.role === 'guest' ? await listForRequest(this.lists, req, list) : null;
        const data = await this.fields.list(tenantId(req), list);
        return { data: owner ? fieldsForGuest(owner, data, req) : data };
    }

    /**
     * Valores distintos de un campo (autocomplete de filtros/conditions).
     * Expone datos de records → exige `view_records` (los usuarios con scope
     * "solo los míos" no ven valores del resto).
     */
    @Get(':field/values')
    @RequireCapability('view_records')
    values(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('field') field: string,
        @Query('search') search?: string,
        @Query('limit') limit?: string,
    ): Promise<{ data: Array<{ value: string; count: number }> }> {
        return this.fields
            .distinctValues(tenantId(req), list, field, search ?? '', Number(limit ?? 50), {
                role: req.tenant!.role, ...aclOf(req),
                userId: req.authUserId!,
            })
            .then((data) => ({ data }));
    }

    /**
     * v0.1.170 — caminos disponibles para un lookup/rollup de la lista (sus
     * relaciones y las que apuntan a ella). Metadata de schema, sin datos de
     * registros: la ve quien ve los campos. Va ANTES de `:field` para que la
     * ruta literal no se interprete como slug.
     */
    @Get('relation-paths')
    relationPaths(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
    ): Promise<{ data: RelationPath[] }> {
        return this.fields.relationPaths(tenantId(req), list).then((data) => ({ data }));
    }

    @Get(':field')
    get(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('field') field: string,
    ): Promise<Field> {
        return this.fields.get(tenantId(req), list, field);
    }

    @Post()
    @HttpCode(201)
    @RequireCapability('manage_fields')
    create(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(createFieldSchema)) input: CreateFieldInput,
    ): Promise<Field> {
        return this.fields.create(tenantId(req), list, input);
    }

    @Patch('reorder')
    @RequireCapability('manage_fields')
    reorder(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(reorderFieldsSchema)) input: ReorderFieldsInput,
    ): Promise<{ data: Field[] }> {
        return this.fields
            .reorder(tenantId(req), list, input.field_ids)
            .then((data) => ({ data }));
    }

    @Patch(':field')
    @RequireCapability('manage_fields')
    async update(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('field') field: string,
        @Body(new ZodValidationPipe(updateFieldSchema)) patch: UpdateFieldInput,
    ): Promise<Field> {
        const before = patch.type !== undefined
            ? await this.fields.get(tenantId(req), list, field).catch(() => null)
            : null;
        const updated = await this.fields.update(tenantId(req), list, field, patch);
        // Sólo se registra la CONVERSIÓN DE TIPO: migra los valores de todos
        // los registros y puede limpiar los que no se puedan convertir.
        if (before && before.type !== updated.type) {
            await this.audit.log({
                tenantId: tenantId(req),
                userId: req.authUserId ?? null,
                action: 'field.type_change',
                targetType: 'field',
                targetId: updated.id,
                targetLabel: updated.label,
                meta: { list, from: before.type, to: updated.type },
            });
        }
        return updated;
    }

    /**
     * v0.1.525 — Qué pasaría con los valores guardados al cambiar el tipo
     * (POST por la configuración que viaja en el cuerpo; no escribe nada).
     */
    @Post(':field/convert-preview')
    @HttpCode(200)
    @RequireCapability('manage_fields')
    convertPreview(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('field') field: string,
        @Body(new ZodValidationPipe(fieldConvertPreviewRequestSchema)) body: FieldConvertPreviewRequest,
    ): Promise<FieldConvertPreview> {
        return this.fields.convertPreview(tenantId(req), list, field, body, {
            role: req.tenant!.role, ...aclOf(req),
            userId: req.authUserId!,
        });
    }

    /** Agrega una opción al vuelo (el «Crear» del selector de opciones). */
    @Post(':field/options')
    @RequireCapability('manage_fields')
    appendOption(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('field') field: string,
        @Body(new ZodValidationPipe(appendFieldOptionSchema)) body: AppendFieldOptionInput,
    ): Promise<Field> {
        return this.fields.appendOption(tenantId(req), list, field, body);
    }

    @Delete(':field')
    @HttpCode(204)
    @RequireCapability('manage_fields')
    async remove(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('field') field: string,
    ): Promise<void> {
        // Resolver ANTES: después de borrarlo ya no se ve (está en la papelera).
        const doomed = await this.fields.get(tenantId(req), list, field).catch(() => null);
        await this.fields.remove(tenantId(req), list, field, { userId: req.authUserId ?? null });
        await this.audit.log({
            tenantId: tenantId(req),
            userId: req.authUserId ?? null,
            action: 'field.delete',
            targetType: 'field',
            targetId: doomed?.id ?? null,
            targetLabel: doomed?.label ?? field,
            meta: { list, type: doomed?.type, trash: true },
        });
    }
}

function tenantId(req: FastifyRequest): number {
    return req.tenant!.tenantId;
}
