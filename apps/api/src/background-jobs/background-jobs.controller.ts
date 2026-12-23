import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { createBackgroundJobSchema, type BackgroundJobDto, type CreateBackgroundJobInput } from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { pipeline } from 'node:stream/promises';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { contentDispositionHeader } from '../files/safe-content-type';
import type { Actor } from '../records/records.service';
import { aclOf } from '../tenancy/acl-of';
import { AllowLocked } from '../tenancy/allow-locked.decorator';
import { AllowTenantQuery } from '../tenancy/allow-tenant-query.decorator';
import { TenantGuard } from '../tenancy/tenant.guard';
import { BackgroundJobsService } from './background-jobs.service';

/**
 * v0.1.526 (ADR-S128) — Los trabajos en segundo plano de quien pide. Cada tipo
 * exige el permiso de su acción (lo revisa el servicio, como los demás
 * endpoints que resuelven según lo pedido). `AllowLocked`: con la empresa en
 * sólo lectura o pausada se sigue pudiendo exportar (ADR-S09); lo que escribe
 * lo frena el servicio.
 */
@AllowLocked()
@Controller('jobs')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class BackgroundJobsController {
    constructor(private readonly jobs: BackgroundJobsService) {}

    @Post()
    create(@Req() req: FastifyRequest, @Body(new ZodValidationPipe(createBackgroundJobSchema)) input: CreateBackgroundJobInput): Promise<BackgroundJobDto> {
        return this.jobs.create(req.tenant!.tenantId, actorOf(req), input);
    }

    @Get()
    list(@Req() req: FastifyRequest): Promise<BackgroundJobDto[]> {
        return this.jobs.list(req.tenant!.tenantId, actorOf(req));
    }

    /** `watch=1`: la persona está mirando el avance (no hace falta avisarle en la campana). */
    @Get(':id')
    get(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number, @Query('watch') watch?: string): Promise<BackgroundJobDto> {
        return this.jobs.get(req.tenant!.tenantId, actorOf(req), id, watch === '1');
    }

    @Post(':id/cancel')
    @HttpCode(200)
    cancel(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<BackgroundJobDto> {
        return this.jobs.cancel(req.tenant!.tenantId, actorOf(req), id);
    }

    /** Vaciar la bandeja: sólo lo terminado. */
    @Delete('finished')
    @HttpCode(204)
    dismissAll(@Req() req: FastifyRequest): Promise<void> {
        return this.jobs.dismiss(req.tenant!.tenantId, actorOf(req), 'finished');
    }

    @Delete(':id')
    @HttpCode(204)
    dismiss(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<void> {
        return this.jobs.dismiss(req.tenant!.tenantId, actorOf(req), id);
    }

    /** El archivo que dejó. Es un enlace del navegador: la empresa viaja en `?t=`. */
    @Get(':id/file')
    @AllowTenantQuery()
    async file(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number, @Res() reply: FastifyReply): Promise<void> {
        const file = await this.jobs.file(req.tenant!.tenantId, actorOf(req), id);
        reply.raw.writeHead(200, {
            'content-type': file.mime,
            'content-disposition': contentDispositionHeader('attachment', file.name),
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
            ...(file.size !== null ? { 'content-length': String(file.size) } : {}),
        });
        // Cerraron la pestaña a mitad de la descarga: no es un error.
        await pipeline(file.stream, reply.raw).catch(() => reply.raw.destroy());
    }
}

function actorOf(req: FastifyRequest): Actor {
    return { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
}
