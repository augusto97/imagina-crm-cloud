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
    Query,
    Req,
    Res,
    UseGuards,
} from '@nestjs/common';
import {
    createTimeEntrySchema,
    decideTimesheetSchema,
    submitTimesheetSchema,
    timesheetWeekQuerySchema,
    type DecideTimesheetInput,
    type SubmitTimesheetInput,
    type TeamTimesheetRow,
    type TimesheetDto,
    type TimesheetSubmissionDto,
    type TimesheetWeekQuery,
    startTimerSchema,
    updateTimeEntrySchema,
    type ActiveTimerDto,
    type CreateTimeEntryInput,
    type RecordTimeDto,
    type StartTimerInput,
    type TimeEntryDto,
    type UpdateTimeEntryInput,
} from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { Actor } from '../records/records.service';
import { TenantGuard } from '../tenancy/tenant.guard';
import { TimeTrackingService } from './time-tracking.service';
import { TimesheetService } from './timesheet.service';
import { aclOf } from '../tenancy/acl-of';

function actor(req: FastifyRequest): Actor {
    return { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
}

/**
 * v0.1.291 — Registro de tiempo. Las rutas por registro piden VER el registro
 * (el service repite el ACL de la ficha: 404 si el alcance del rol no lo
 * alcanza); el cronómetro en curso es de la persona autenticada.
 */
@Controller()
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class TimeTrackingController {
    constructor(
        private readonly time: TimeTrackingService,
        private readonly sheets: TimesheetService,
    ) {}

    // ── v0.1.508 (I11) — Hoja de horas semanal con aprobación ──

    /** Mi semana: registros × días con el tiempo registrado y el estado de la hoja. */
    @Get('me/timesheet')
    @RequireCapability('view_records', 'view_own_records')
    async myTimesheet(@Req() req: FastifyRequest, @Query(new ZodValidationPipe(timesheetWeekQuerySchema)) q: TimesheetWeekQuery): Promise<{ data: TimesheetDto }> {
        return { data: await this.sheets.week(req.tenant!.tenantId, actor(req), req.authUserId!, q.week) };
    }

    /** Enviar mi semana a aprobar. */
    @Post('me/timesheet/submit')
    @HttpCode(200)
    @RequireCapability('view_records', 'view_own_records')
    async submitTimesheet(@Req() req: FastifyRequest, @Body(new ZodValidationPipe(submitTimesheetSchema)) body: SubmitTimesheetInput): Promise<{ data: TimesheetDto }> {
        return { data: await this.sheets.submit(req.tenant!.tenantId, actor(req), body) };
    }

    /** Las hojas del equipo de una semana (admin o manager). */
    @Get('timesheets')
    async teamTimesheets(
        @Req() req: FastifyRequest,
        @Query(new ZodValidationPipe(timesheetWeekQuerySchema)) q: TimesheetWeekQuery,
    ): Promise<{ data: { week_start: string; rows: TeamTimesheetRow[] } }> {
        return { data: await this.sheets.team(req.tenant!.tenantId, actor(req), q.week) };
    }

    /** La semana de una persona del equipo (admin o manager). */
    @Get('timesheets/users/:userId')
    async userTimesheet(
        @Req() req: FastifyRequest,
        @Param('userId', ParseIntPipe) userId: number,
        @Query(new ZodValidationPipe(timesheetWeekQuerySchema)) q: TimesheetWeekQuery,
    ): Promise<{ data: TimesheetDto }> {
        return { data: await this.sheets.week(req.tenant!.tenantId, actor(req), userId, q.week) };
    }

    /** Aprobar o rechazar una semana enviada. */
    @Post('timesheets/:id/decide')
    @HttpCode(200)
    async decideTimesheet(
        @Req() req: FastifyRequest,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(decideTimesheetSchema)) body: DecideTimesheetInput,
    ): Promise<{ data: TimesheetSubmissionDto }> {
        return { data: await this.sheets.decide(req.tenant!.tenantId, actor(req), id, body) };
    }

    /** El cronómetro en curso de quien pide (para la barra superior). */
    @Get('me/timer')
    @RequireCapability('view_records', 'view_own_records')
    async active(@Req() req: FastifyRequest): Promise<{ data: ActiveTimerDto | null }> {
        return { data: await this.time.active(req.tenant!.tenantId, req.authUserId!) };
    }

    /** Detiene el cronómetro en curso (esté en el registro que esté). */
    @Post('me/timer/stop')
    @HttpCode(200)
    @RequireCapability('view_records', 'view_own_records')
    async stopMine(@Req() req: FastifyRequest): Promise<{ data: TimeEntryDto | null }> {
        return { data: await this.time.stop(req.tenant!.tenantId, actor(req)) };
    }

    @Get('lists/:list/records/:recordId/time')
    @RequireCapability('view_records', 'view_own_records')
    async recordTime(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
    ): Promise<{ data: RecordTimeDto }> {
        return { data: await this.time.recordTime(req.tenant!.tenantId, actor(req), list, recordId) };
    }

    @Post('lists/:list/records/:recordId/time/start')
    @HttpCode(200)
    @RequireCapability('view_records', 'view_own_records')
    async start(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Body(new ZodValidationPipe(startTimerSchema)) input: StartTimerInput,
    ): Promise<{ data: { entry: TimeEntryDto; stopped: TimeEntryDto | null } }> {
        return { data: await this.time.start(req.tenant!.tenantId, actor(req), list, recordId, input.note) };
    }

    @Post('lists/:list/records/:recordId/time')
    @HttpCode(201)
    @RequireCapability('view_records', 'view_own_records')
    async create(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Body(new ZodValidationPipe(createTimeEntrySchema)) input: CreateTimeEntryInput,
    ): Promise<{ data: TimeEntryDto }> {
        return { data: await this.time.create(req.tenant!.tenantId, actor(req), list, recordId, input) };
    }

    @Patch('lists/:list/records/:recordId/time/:entryId')
    @RequireCapability('view_records', 'view_own_records')
    async update(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('entryId', ParseIntPipe) entryId: number,
        @Body(new ZodValidationPipe(updateTimeEntrySchema)) patch: UpdateTimeEntryInput,
    ): Promise<{ data: TimeEntryDto }> {
        return { data: await this.time.update(req.tenant!.tenantId, actor(req), list, recordId, entryId, patch) };
    }

    @Delete('lists/:list/records/:recordId/time/:entryId')
    @HttpCode(204)
    @RequireCapability('view_records', 'view_own_records')
    async remove(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Param('recordId', ParseIntPipe) recordId: number,
        @Param('entryId', ParseIntPipe) entryId: number,
    ): Promise<void> {
        await this.time.remove(req.tenant!.tenantId, actor(req), list, recordId, entryId);
    }

    /** CSV con las entradas de la lista (fecha, persona, registro, duración, nota), con el ACL de quien exporta. */
    @Get('lists/:list/time/export')
    @RequireCapability('export_records')
    async export(@Req() req: FastifyRequest, @Param('list') list: string, @Res() reply: FastifyReply): Promise<void> {
        const { filename, csv } = await this.time.exportCsv(req.tenant!.tenantId, actor(req), list);
        reply.raw.writeHead(200, {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
            'cache-control': 'no-store',
        });
        reply.raw.end(csv);
    }
}
