import { Body, Controller, ForbiddenException, Get, Put, Req, UseGuards } from '@nestjs/common';
import { updateCompanyModulesSchema, type CompanyModulesResponse, type UpdateCompanyModulesInput } from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';

import { SessionGuard } from '../auth/session.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TenantGuard } from '../tenancy/tenant.guard';
import { CompanyModulesService } from './company-modules.service';

/**
 * v0.1.529 (ADR-S134) — Ajustes → Módulos. Sólo del administrador: lo que se
 * apaga lo deja de ver todo el equipo. (Lo apagado llega a cada persona en su
 * membresía, `modules_off` de `/auth/me`.)
 */
@Controller('workspaces')
@UseGuards(SessionGuard, TenantGuard)
export class CompanyModulesController {
    constructor(private readonly modules: CompanyModulesService) {}

    @Get('current/modules')
    get(@Req() req: FastifyRequest): Promise<CompanyModulesResponse> {
        this.assertAdmin(req);
        return this.modules.get(req.tenant!.tenantId);
    }

    @Put('current/modules')
    update(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(updateCompanyModulesSchema)) input: UpdateCompanyModulesInput,
    ): Promise<CompanyModulesResponse> {
        this.assertAdmin(req);
        return this.modules.update(req.tenant!.tenantId, input, req.authUserId ?? null);
    }

    private assertAdmin(req: FastifyRequest): void {
        if (req.tenant!.role === 'admin') return;
        throw new ForbiddenException({
            code: 'admin_only',
            message: 'Sólo un administrador de la empresa puede elegir qué módulos se usan',
            data: { status: 403 },
        });
    }
}
