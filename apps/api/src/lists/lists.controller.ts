import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    NotFoundException,
    Param,
    Patch,
    Post,
    Req,
    UseGuards,
} from '@nestjs/common';
import {
    createListSchema,
    LIST_FEATURE_KEYS,
    readListFeatures,
    updateListPermissionsSchema,
    updateListSchema,
    type CreateListInput,
    type List,
    type ListPermissionsDoc,
    type UpdateListInput,
    type UpdateListPermissionsInput,
    reorderListsSchema,
    type ReorderListsInput,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { AuditService } from '../audit/audit.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AllowLocked } from '../tenancy/allow-locked.decorator';
import { TenantGuard } from '../tenancy/tenant.guard';
import { aclOf } from '../tenancy/acl-of';
import { AllowGuest } from '../tenancy/allow-guest.decorator';
import { can } from '../authz/can';
import { guestCanOpenList, guestSafeListSettings, memberListSettings, myListAccess, sharesInList, type AclSubject } from './list-acl';
import { ListsService } from './lists.service';

/**
 * CRUD de listas (CONTRACT.md §1). Toda ruta exige sesión + tenant resuelto
 * (X-Tenant-Id); las mutaciones exigen la capability `manage_lists`.
 * Las URLs aceptan id numérico o slug.
 */
@Controller('lists')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class ListsController {
    constructor(
        private readonly lists: ListsService,
        private readonly audit: AuditService,
    ) {}

    @Get()
    // v0.1.338 — la pantalla «cuenta pausada» lista las listas para descargarlas.
    @AllowLocked()
    @AllowGuest()
    async all(@Req() req: FastifyRequest): Promise<{ data: List[] }> {
        const data = await this.lists.list(tenantId(req));
        // C3 — un invitado ve SÓLO las listas que le compartieron (enteras o
        // con algún registro suelto), sin los ajustes internos.
        if (req.tenant!.role === 'guest') {
            const who = { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
            return {
                data: data
                    .filter((l) => guestCanOpenList(l.settings as Record<string, unknown>, who, l.id))
                    .map((l) => ({ ...l, group_id: null, settings: guestSafeListSettings(l.settings as Record<string, unknown>), my_access: myAccess(l, who) })),
            };
        }
        return { data: data.map((l) => this.forMember(req, l)) };
    }

    /** Los ajustes de la lista recortados para quien no administra las listas. */
    private forMember(req: FastifyRequest, list: List): List {
        const who = { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
        return { ...list, settings: memberListSettings(list.settings as Record<string, unknown>, who, can(who, 'manage_lists')), my_access: myAccess(list, who) };
    }

    /** v0.1.107 — reordenar el menú de listas (orden compartido del workspace).
     *  Declarado ANTES de :idOrSlug para que la ruta estática gane. */
    @Patch('reorder')
    @RequireCapability('manage_lists')
    reorder(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(reorderListsSchema)) input: ReorderListsInput,
    ): Promise<{ data: List[] }> {
        return this.lists.reorder(tenantId(req), input.list_ids).then((data) => ({ data }));
    }

    @Get(':idOrSlug')
    @AllowGuest()
    async get(@Req() req: FastifyRequest, @Param('idOrSlug') idOrSlug: string): Promise<List> {
        const list = await this.lists.get(tenantId(req), idOrSlug);
        if (req.tenant!.role === 'guest') {
            const who = { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
            // 404 opaco: lo que no le compartieron no existe para el invitado.
            if (!guestCanOpenList(list.settings as Record<string, unknown>, who, list.id)) {
                throw new NotFoundException({ code: 'list_not_found', message: `Lista '${idOrSlug}' no encontrada`, data: { status: 404 } });
            }
            return { ...list, group_id: null, settings: guestSafeListSettings(list.settings as Record<string, unknown>), my_access: myAccess(list, who) };
        }
        return this.forMember(req, list);
    }

    /** ACL por lista (permisos por rol). Solo admin (manage_lists). */
    @Get(':idOrSlug/permissions')
    @RequireCapability('manage_lists')
    getPermissions(
        @Req() req: FastifyRequest,
        @Param('idOrSlug') idOrSlug: string,
    ): Promise<ListPermissionsDoc> {
        return this.lists.getPermissions(tenantId(req), idOrSlug);
    }

    @Patch(':idOrSlug/permissions')
    @RequireCapability('manage_lists')
    async updatePermissions(
        @Req() req: FastifyRequest,
        @Param('idOrSlug') idOrSlug: string,
        @Body(new ZodValidationPipe(updateListPermissionsSchema)) input: UpdateListPermissionsInput,
    ): Promise<ListPermissionsDoc> {
        const doc = await this.lists.updatePermissions(tenantId(req), idOrSlug, input);
        const list = await this.lists.get(tenantId(req), idOrSlug).catch(() => null);
        await this.audit.log({
            tenantId: tenantId(req),
            userId: req.authUserId ?? null,
            action: 'list.permissions',
            targetType: 'list',
            targetId: list?.id ?? null,
            targetLabel: list?.name ?? idOrSlug,
            meta: { roles: Object.keys(input.permissions ?? {}) },
        });
        return doc;
    }

    @Post()
    @HttpCode(201)
    @RequireCapability('manage_lists')
    async create(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(createListSchema)) input: CreateListInput,
    ): Promise<List> {
        const list = await this.lists.create(tenantId(req), input);
        await this.audit.log({
            tenantId: tenantId(req),
            userId: req.authUserId ?? null,
            action: 'list.create',
            targetType: 'list',
            targetId: list.id,
            targetLabel: list.name,
        });
        return list;
    }

    @Patch(':idOrSlug')
    @RequireCapability('manage_lists')
    async update(
        @Req() req: FastifyRequest,
        @Param('idOrSlug') idOrSlug: string,
        @Body(new ZodValidationPipe(updateListSchema)) patch: UpdateListInput,
    ): Promise<List> {
        const rawFeatures = (patch.settings as Record<string, unknown> | undefined)?.features;
        const before = rawFeatures ? await this.lists.get(tenantId(req), idOrSlug).catch(() => null) : null;
        const list = await this.lists.update(tenantId(req), idOrSlug, patch, {
            actor: { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) },
            mergeSettings: true,
        });
        // v0.1.475 — encender o apagar funciones de la lista queda en la bitácora.
        if (before) {
            const was = readListFeatures(before.settings);
            const now = readListFeatures(list.settings);
            const changed = LIST_FEATURE_KEYS.filter((k) => was[k] !== now[k]);
            if (changed.length > 0) {
                await this.audit.log({
                    tenantId: tenantId(req),
                    userId: req.authUserId ?? null,
                    action: 'list.features',
                    targetType: 'list',
                    targetId: list.id,
                    targetLabel: list.name,
                    meta: { on: changed.filter((k) => now[k]), off: changed.filter((k) => !now[k]) },
                });
            }
        }
        return list;
    }

    @Delete(':idOrSlug')
    @HttpCode(204)
    @RequireCapability('manage_lists')
    async remove(@Req() req: FastifyRequest, @Param('idOrSlug') idOrSlug: string): Promise<void> {
        // Papelera: la lista (con todo lo de adentro) queda recuperable.
        const list = await this.lists.remove(tenantId(req), idOrSlug, { userId: req.authUserId ?? null });
        await this.audit.log({
            tenantId: tenantId(req),
            userId: req.authUserId ?? null,
            action: 'list.delete',
            targetType: 'list',
            targetId: list.id,
            targetLabel: list.name,
            meta: { trash: true },
        });
    }
}

function tenantId(req: FastifyRequest): number {
    // TenantGuard garantiza que req.tenant existe antes de llegar aquí.
    return req.tenant!.tenantId;
}

/** C4 — los campos de ESTA lista que quien pide ve pero no puede cambiar (derivado, no se guarda). */
function myAccess(list: List, who: AclSubject): NonNullable<List['my_access']> {
    return myListAccess(list.settings as Record<string, unknown>, sharesInList(who, list.id));
}
