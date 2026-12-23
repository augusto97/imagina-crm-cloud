import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    ForbiddenException,
    Get,
    HttpCode,
    NotFoundException,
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
    ACCESS_SUBJECT_KINDS,
    accessExportQuerySchema,
    accessGuestsQuerySchema,
    accessPeopleQuerySchema,
    accessPreviewQuerySchema,
    cutGuestAccessSchema,
    setPersonAccessSchema,
    type AccessExportQuery,
    type AccessGuest,
    type AccessGuestsPage,
    type AccessGuestsQuery,
    type AccessOutside,
    type AccessPeoplePage,
    type AccessPeopleQuery,
    type AccessPreview,
    type AccessPreviewQuery,
    type AccessReach,
    type AccessReviewSummary,
    type AccessSubjectDetail,
    type AccessSubjectKind,
    type CutGuestAccessInput,
    type CutGuestAccessResult,
    type SetPersonAccessInput,
} from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { contentDispositionHeader } from '../files/safe-content-type';
import { TenantGuard } from '../tenancy/tenant.guard';
import { AccessGuestsService } from './access-guests.service';
import { AccessOutsideService } from './access-outside.service';
import { AccessReportService } from './access-report.service';
import { AccessReviewService, subjectNotFound } from './access-review.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Revisión de accesos — Ajustes → Personas. Sólo quien administra la empresa:
 * aquí se ve qué puede ver cada quien, y eso ya es información. Nada de aquí
 * inicia una sesión ajena.
 */
@Controller('workspaces/current/access-review')
@UseGuards(SessionGuard, TenantGuard)
export class AccessReviewController {
    constructor(
        private readonly review: AccessReviewService,
        private readonly guests: AccessGuestsService,
        private readonly outside: AccessOutsideService,
        private readonly report: AccessReportService,
    ) {}

    @Get()
    summary(@Req() req: FastifyRequest): Promise<AccessReviewSummary> {
        const t = admin(req);
        return this.report.summary(t.tenantId, t.disabledModules ?? []);
    }

    @Get('people')
    people(@Req() req: FastifyRequest, @Query(new ZodValidationPipe(accessPeopleQuerySchema)) query: AccessPeopleQuery): Promise<AccessPeoplePage> {
        const t = admin(req);
        return this.review.people(t.tenantId, query, t.disabledModules ?? []);
    }

    /** `person/12`, `team/3`, `role/agent`, `role/custom:5`. */
    @Get('subject/:kind/:id')
    subject(@Req() req: FastifyRequest, @Param('kind') kind: string, @Param('id') id: string): Promise<AccessSubjectDetail> {
        const t = admin(req);
        if (!(ACCESS_SUBJECT_KINDS as readonly string[]).includes(kind)) throw subjectNotFound();
        return this.review.subject(t.tenantId, kind as AccessSubjectKind, id, t.disabledModules ?? []);
    }

    @Get('person/:userId/reach')
    reach(@Req() req: FastifyRequest, @Param('userId', ParseIntPipe) userId: number): Promise<AccessReach> {
        return this.review.reach(admin(req).tenantId, userId);
    }

    /** «Ver como…»: la lista con el acceso de esa persona. El pedido es de quien administra. */
    @Get('person/:userId/lists/:listId/preview')
    preview(
        @Req() req: FastifyRequest,
        @Param('userId', ParseIntPipe) userId: number,
        @Param('listId', ParseIntPipe) listId: number,
        @Query(new ZodValidationPipe(accessPreviewQuerySchema)) query: AccessPreviewQuery,
    ): Promise<AccessPreview> {
        return this.review.preview(admin(req).tenantId, userId, listId, query);
    }

    @Patch('person/:userId/lists')
    setPersonAccess(
        @Req() req: FastifyRequest,
        @Param('userId', ParseIntPipe) userId: number,
        @Body(new ZodValidationPipe(setPersonAccessSchema)) input: SetPersonAccessInput,
    ): Promise<{ changed: number }> {
        return this.review.setPersonAccess(admin(req).tenantId, req.authUserId!, userId, input);
    }

    @Get('guests')
    guestsPage(@Req() req: FastifyRequest, @Query(new ZodValidationPipe(accessGuestsQuerySchema)) query: AccessGuestsQuery): Promise<AccessGuestsPage> {
        return this.guests.page(admin(req).tenantId, query);
    }

    @Get('guests/:userId')
    async guest(@Req() req: FastifyRequest, @Param('userId', ParseIntPipe) userId: number): Promise<AccessGuest> {
        const guest = await this.guests.one(admin(req).tenantId, userId);
        if (!guest) throw new NotFoundException({ code: 'guest_not_found', message: 'Esa persona ya no es invitada de la empresa', data: { status: 404 } });
        return guest;
    }

    @Post('guests/cut')
    @HttpCode(200)
    cut(@Req() req: FastifyRequest, @Body(new ZodValidationPipe(cutGuestAccessSchema)) input: CutGuestAccessInput): Promise<CutGuestAccessResult> {
        return this.guests.cut(admin(req).tenantId, req.authUserId!, input);
    }

    @Get('outside')
    openOutside(@Req() req: FastifyRequest): Promise<AccessOutside> {
        const t = admin(req);
        return this.outside.outside(t.tenantId, t.disabledModules ?? []);
    }

    @Delete('tokens/:id')
    revokeToken(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<{ revoked: true }> {
        return this.outside.revokeToken(admin(req).tenantId, req.authUserId!, id);
    }

    @Get('export')
    async export(@Req() req: FastifyRequest, @Res() reply: FastifyReply, @Query(new ZodValidationPipe(accessExportQuerySchema)) query: AccessExportQuery): Promise<void> {
        const t = admin(req);
        const file = await this.report.export(t.tenantId, req.authUserId!, t.disabledModules ?? [], query);
        await reply
            .header('content-type', query.format === 'csv' ? 'text/csv; charset=utf-8' : XLSX_MIME)
            .header('content-disposition', contentDispositionHeader('attachment', file.filename))
            .header('cache-control', 'no-store')
            .send(file.bytes);
    }
}

/** Quien administra la empresa, entrando con su sesión (un token de la API no revisa accesos). */
function admin(req: FastifyRequest): NonNullable<FastifyRequest['tenant']> {
    if (req.tenant!.role !== 'admin') {
        throw new ForbiddenException({ code: 'admin_only', message: 'Sólo quien administra la empresa puede revisar los accesos', data: { status: 403 } });
    }
    if (req.apiToken) throw new BadRequestException({ code: 'session_only', message: 'La revisión de accesos sólo se hace desde la app', data: { status: 400 } });
    return req.tenant!;
}
