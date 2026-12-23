import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Req,
    UseGuards,
} from '@nestjs/common';
import {
    assignCommentSchema,
    createCommentSchema,
    resolveCommentSchema,
    type AssignCommentInput,
    type ResolveCommentInput,
    toggleCommentReactionSchema,
    updateCommentSchema,
    type CommentDto,
    type CommentReactionSummary,
    type CreateCommentInput,
    type MentionAccess,
    type ToggleCommentReactionInput,
    type UpdateCommentInput,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TenantGuard } from '../tenancy/tenant.guard';
import { AllowGuest } from '../tenancy/allow-guest.decorator';
import type { Actor } from '../records/records.service';
import { CommentsService, stripReservedCommentMetadata } from './comments.service';
import { aclOf } from '../tenancy/acl-of';

/** Comentarios por record (CONTRACT.md §1). Ver requiere ver el record. */
@Controller('lists/:list/records/:recordId/comments')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
// C3 — un invitado lee y comenta los registros que le compartieron (el
// service exige verlos, y comentar exige nivel «comentar» o «editar»).
@AllowGuest()
export class CommentsController {
    constructor(private readonly comments: CommentsService) {}

    @Get()
    @RequireCapability('view_records', 'view_own_records')
    list(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
    ): Promise<{ data: CommentDto[] }> {
        return this.comments
            .list(req.tenant!.tenantId, actor(req), list, recordId)
            .then((data) => ({ data }));
    }

    @Post()
    @HttpCode(201)
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    create(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Body(new ZodValidationPipe(createCommentSchema)) input: CreateCommentInput,
    ): Promise<CommentDto> {
        return this.comments.create(req.tenant!.tenantId, actor(req), list, recordId, withoutAgentMark(input));
    }

    @Patch(':id')
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    update(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(updateCommentSchema)) patch: UpdateCommentInput,
    ): Promise<CommentDto> {
        return this.comments.update(req.tenant!.tenantId, actor(req), list, recordId, id, withoutAgentMark(patch));
    }

    /**
     * v0.1.291 — Pone o quita una reacción con emoji (toggle). Quien puede
     * comentar puede reaccionar.
     */
    @Post(':id/reactions')
    @HttpCode(200)
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    toggleReaction(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(toggleCommentReactionSchema)) input: ToggleCommentReactionInput,
    ): Promise<{ reactions: CommentReactionSummary[] }> {
        return this.comments.toggleReaction(req.tenant!.tenantId, actor(req), list, recordId, id, input.emoji);
    }

    @Delete(':id')
    @HttpCode(204)
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    async remove(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<void> {
        await this.comments.remove(req.tenant!.tenantId, actor(req), list, recordId, id);
    }
}

/**
 * Las marcas que sólo pone el servidor (`metadata.agent` — E6, el motor de
 * agentes — y `metadata.email` — la mesa de ayuda) no las manda una persona:
 * no puede firmar como un agente ni fabricar un «correo del cliente».
 */
export function withoutAgentMark<T extends { metadata?: Record<string, unknown> }>(input: T): T {
    if (!input.metadata) return input;
    return { ...input, metadata: stripReservedCommentMetadata(input.metadata) };
}

function actor(req: FastifyRequest): Actor {
    return { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
}

/**
 * v0.1.507 (C11) — «Asignar a…» y «Resolver» un comentario. En un controlador
 * aparte SIN `@AllowGuest`: un invitado comenta lo que le compartieron, pero no
 * reparte trabajo al equipo (el guardia lo rechaza, fail-closed). Tampoco ve a
 * quién del equipo le llega o no una mención (ADR-S128).
 */
@Controller('lists/:list/records/:recordId/comments')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class CommentAssignController {
    constructor(private readonly comments: CommentsService) {}

    /** ADR-S128 — a quién no le llegaría una mención aquí (las sugerencias de «@»). */
    @Get('mention-access')
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    async mentionAccess(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
    ): Promise<MentionAccess> {
        return this.comments.mentionAccess(req.tenant!.tenantId, actor(req), list, recordId);
    }

    /** v0.1.507 (C11) — «Asignar a…» (user_id null = quitar). */
    @Post(':id/assign')
    @HttpCode(200)
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    assign(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(assignCommentSchema)) input: AssignCommentInput,
    ): Promise<CommentDto> {
        return this.comments.assign(req.tenant!.tenantId, actor(req), list, recordId, id, input.user_id);
    }

    /** v0.1.507 (C11) — «Resolver» / «Reabrir». */
    @Post(':id/resolve')
    @HttpCode(200)
    @RequireCapability('create_records', 'edit_records', 'edit_own_records')
    resolve(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(resolveCommentSchema)) input: ResolveCommentInput,
    ): Promise<CommentDto> {
        return this.comments.resolve(req.tenant!.tenantId, actor(req), list, recordId, id, input.resolved);
    }
}
