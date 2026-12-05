import { Controller, Get, Param, ParseIntPipe, Query, Req, Res, UseGuards } from '@nestjs/common';
import { dashboardPdfBundle, dashboardPdfRequestSchema, type DashboardPdfRequest } from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { DashboardViewer } from '../dashboards/dashboards.service';
import { contentDispositionHeader } from '../files/safe-content-type';
import { aclOf } from '../tenancy/acl-of';
import { TenantGuard } from '../tenancy/tenant.guard';
import { DashboardPdfService } from './dashboard-pdf.service';

function viewer(req: FastifyRequest): DashboardViewer {
    return { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
}

/** Manda el PDF como descarga (sin caché: son datos de la empresa). */
export function sendPdf(reply: FastifyReply, file: { buffer: Buffer; filename: string }): void {
    reply.raw.writeHead(200, {
        'content-type': 'application/pdf',
        'content-length': String(file.buffer.length),
        'content-disposition': contentDispositionHeader('attachment', file.filename),
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
    });
    reply.raw.end(file.buffer);
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * v0.1.480 (ADR-S116, fase 3) — «Descargar PDF» del tablero, con el período,
 * la comparación y los filtros que se ven en pantalla, calculado con el
 * acceso de quien lo pide (mismo motor y ACL que la pantalla). Leer y
 * exportar sigue andando en una empresa en sólo-lectura (ADR-S09).
 */
@Controller('dashboards')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class DashboardPdfController {
    constructor(private readonly pdf: DashboardPdfService) {}

    @Get(':id/pdf')
    @RequireCapability('view_dashboards')
    async download(
        @Req() req: FastifyRequest,
        @Res() reply: FastifyReply,
        @Param('id', ParseIntPipe) id: number,
        @Query(new ZodValidationPipe(dashboardPdfRequestSchema)) q: DashboardPdfRequest,
    ): Promise<void> {
        sendPdf(reply, await this.pdf.render(req.tenant!.tenantId, id, viewer(req), dashboardPdfBundle(q)));
    }

    /** v0.1.492 (ADR-S118) — «Descargar Excel»: una hoja por gráfico, con lo que se ve en pantalla. */
    @Get(':id/xlsx')
    @RequireCapability('view_dashboards')
    async downloadXlsx(
        @Req() req: FastifyRequest,
        @Res() reply: FastifyReply,
        @Param('id', ParseIntPipe) id: number,
        @Query(new ZodValidationPipe(dashboardPdfRequestSchema)) q: DashboardPdfRequest,
    ): Promise<void> {
        const file = await this.pdf.renderXlsx(req.tenant!.tenantId, id, viewer(req), dashboardPdfBundle(q));
        reply.raw.writeHead(200, {
            'content-type': XLSX_MIME,
            'content-length': String(file.buffer.length),
            'content-disposition': contentDispositionHeader('attachment', file.filename),
            'x-content-type-options': 'nosniff',
            'cache-control': 'private, no-store',
        });
        reply.raw.end(file.buffer);
    }
}
