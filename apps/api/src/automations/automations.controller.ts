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
    automationFolderOpSchema,
    moveAutomationsSchema,
    type AutomationFolderOp,
    type AutomationFolders,
    type MoveAutomationsInput,
    automationTestRunInputSchema,
    createAutomationSchema,
    updateAutomationSchema,
    emailTestInputSchema,
    webhookTestInputSchema,
    type Automation,
    type AutomationActivity,
    type AutomationTestRunInput,
    type AutomationTestRunResult,
    type AutomationVersion,
    type CreateAutomationInput,
    type UpdateAutomationInput,
    type WebhookTestInput,
    type WebhookTestResult,
    type EmailTestInput,
    type EmailTestResult,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TenantGuard } from '../tenancy/tenant.guard';
import { AutomationActivityService } from './automation-activity.service';
import { AutomationsService } from './automations.service';
import { PlanModule } from '../tenancy/plan-module.decorator';
import { aclOf } from '../tenancy/acl-of';
import type { Actor } from '../records/records.service';

/** Quien pide, con su rol y su acceso por lista (para leer el registro de muestra como esa persona). */
function actorOf(req: FastifyRequest): Actor {
    return { userId: req.authUserId as number, role: req.tenant!.role, ...aclOf(req) };
}

/** CRUD de automatizaciones por lista + runs (CONTRACT.md §8). */
@PlanModule('automations')
@Controller('lists/:list/automations')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class AutomationsController {
    constructor(
        private readonly automations: AutomationsService,
        private readonly activitySvc: AutomationActivityService,
    ) {}

    /** Armar o leer automatizaciones exige ver la lista entera (corren como sistema). */
    private whole(req: FastifyRequest, list: string): Promise<void> {
        return this.automations.assertWholeList(req.tenant!.tenantId, list, actorOf(req));
    }

    @Get()
    @RequireCapability('manage_automations')
    all(@Req() req: FastifyRequest, @Param('list') list: string): Promise<{ data: Automation[] }> {
        return this.whole(req, list).then(() => this.automations.list(req.tenant!.tenantId, list)).then((data) => ({ data }));
    }

    @Get(':id')
    @RequireCapability('manage_automations')
    get(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<Automation> {
        return this.whole(req, list).then(() => this.automations.get(req.tenant!.tenantId, list, id));
    }

    /**
     * Probador del webhook SALIENTE (v0.1.155): ejecuta la petición tal como
     * la haría el motor y devuelve lo enviado + lo respondido.
     */
    @Post('test-webhook')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    testWebhook(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(webhookTestInputSchema)) input: WebhookTestInput,
    ): Promise<WebhookTestResult> {
        return this.automations.testWebhook(req.tenant!.tenantId, list, input, actorOf(req));
    }

    /**
     * v0.1.265 — Probador del correo (ADR-S34): arma el correo con un registro
     * real y, con `send`, lo manda a la casilla de quien prueba.
     */
    @Post('test-email')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    async testEmail(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(emailTestInputSchema)) input: EmailTestInput,
    ): Promise<EmailTestResult> {
        const email = await this.automations.userEmail(req.authUserId!);
        return this.automations.testEmail(req.tenant!.tenantId, list, input, { id: req.authUserId!, email }, actorOf(req));
    }

    /**
     * v0.1.288 — «Probar» paso a paso: simula la automatización (con los
     * cambios sin guardar) contra un registro real, sin efectos salvo los
     * webhooks/conectores marcados para ejecutar de verdad.
     */
    @Post('test-run')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    testRun(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(automationTestRunInputSchema)) input: AutomationTestRunInput,
    ): Promise<AutomationTestRunResult> {
        return this.automations.testRun(req.tenant!.tenantId, list, input, actorOf(req));
    }

    /** v0.1.411 — Carpetas de la lista, en orden. */
    @Get('folders')
    @RequireCapability('manage_automations')
    folders(@Req() req: FastifyRequest, @Param('list') list: string): Promise<AutomationFolders> {
        return this.whole(req, list).then(() => this.automations.folders(req.tenant!.tenantId, list));
    }

    /** v0.1.411 — Crear, renombrar, borrar u ordenar carpetas. */
    @Post('folders')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    folderOp(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(automationFolderOpSchema)) op: AutomationFolderOp,
    ): Promise<AutomationFolders> {
        return this.whole(req, list).then(() => this.automations.folderOp(req.tenant!.tenantId, list, op));
    }

    /** v0.1.411 — Mover una o varias a una carpeta (null = sin carpeta). */
    @Post('move')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    move(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(moveAutomationsSchema)) input: MoveAutomationsInput,
    ): Promise<AutomationFolders & { moved: number }> {
        return this.whole(req, list).then(() => this.automations.moveToFolder(req.tenant!.tenantId, list, input));
    }

    /** v0.1.288 — Duplicar: una copia pausada «Nombre (copia)». */
    @Post(':id/duplicate')
    @HttpCode(201)
    @RequireCapability('manage_automations')
    duplicate(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<Automation> {
        return this.whole(req, list).then(() => this.automations.duplicate(req.tenant!.tenantId, list, id, req.authUserId ?? null));
    }

    /** v0.1.288 — Historial de versiones (más nueva primero). */
    @Get(':id/versions')
    @RequireCapability('manage_automations')
    versions(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<{ data: AutomationVersion[] }> {
        return this.whole(req, list).then(() => this.automations.versions(req.tenant!.tenantId, list, id)).then((data) => ({ data }));
    }

    /** v0.1.522 — «Actividad»: por dónde pasaron las corridas de los últimos días. */
    @Get(':id/activity')
    @RequireCapability('manage_automations')
    activity(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<AutomationActivity> {
        return this.whole(req, list).then(() => this.activitySvc.activity(req.tenant!.tenantId, list, id));
    }

    /** v0.1.221 — «Ejecutar ahora» de una automatización programada. */
    @Post(':id/run')
    @HttpCode(202)
    @RequireCapability('manage_automations')
    runNow(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<{ queued: true }> {
        return this.whole(req, list).then(() => this.automations.runNow(req.tenant!.tenantId, list, id));
    }

    @Post()
    @HttpCode(201)
    @RequireCapability('manage_automations')
    create(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Body(new ZodValidationPipe(createAutomationSchema)) input: CreateAutomationInput,
    ): Promise<Automation> {
        return this.whole(req, list).then(() => this.automations.create(req.tenant!.tenantId, list, input, { actorId: req.authUserId ?? null }));
    }

    @Patch(':id')
    @RequireCapability('manage_automations')
    update(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(updateAutomationSchema)) patch: UpdateAutomationInput,
    ): Promise<Automation> {
        return this.whole(req, list).then(() => this.automations.update(req.tenant!.tenantId, list, id, patch, { actorId: req.authUserId ?? null }));
    }

    @Delete(':id')
    @HttpCode(204)
    @RequireCapability('manage_automations')
    async remove(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<void> {
        await this.whole(req, list);
        await this.automations.remove(req.tenant!.tenantId, list, id, req.authUserId ?? null);
    }
}
