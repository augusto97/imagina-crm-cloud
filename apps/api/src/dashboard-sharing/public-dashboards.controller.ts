import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Param, ParseIntPipe, Patch, Post, Query, Req, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import {
    updatePublicDashboardSchema,
    type PublicDashboardAdmin,
    type PublicDashboardBundle,
    type UpdatePublicDashboardInput,
} from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ENV, type Env } from '../config/env';
import { useWebBuild } from '../common/web-build';
import type { DashboardViewer } from '../dashboards/dashboards.service';
import { TenantGuard } from '../tenancy/tenant.guard';
import { devPublicPage, loadBuiltPublicPage, missingBuildPage, publicDashboardCsp, unavailableDashboardPage } from './public-dashboard-page';
import { PublicBusyError } from '../public-cache/public-cache';
import { DashboardPdfService } from './dashboard-pdf.service';
import { sendPdf } from './dashboard-pdf.controller';
import { PublicDashboardsService } from './public-dashboards.service';
import { aclOf } from '../tenancy/acl-of';
import { PlanModule } from '../tenancy/plan-module.decorator';

function viewer(req: FastifyRequest): DashboardViewer {
    return { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
}

/**
 * v0.1.292 (ADR-S50) — Compartir → Enlace público (quien puede cambiar el
 * tablero: su creador o un admin, con `manage_dashboards`).
 */
@PlanModule('public_sharing')
@Controller('dashboards')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class PublicDashboardsAdminController {
    constructor(private readonly publicDashboards: PublicDashboardsService) {}

    @Get(':id/public')
    @RequireCapability('manage_dashboards')
    get(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<PublicDashboardAdmin> {
        return this.publicDashboards.getAdmin(req.tenant!.tenantId, id, viewer(req));
    }

    @Patch(':id/public')
    @RequireCapability('manage_dashboards')
    update(
        @Req() req: FastifyRequest,
        @Param('id', ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(updatePublicDashboardSchema)) input: UpdatePublicDashboardInput,
    ): Promise<PublicDashboardAdmin> {
        return this.publicDashboards.update(req.tenant!.tenantId, id, viewer(req), input);
    }

    @Post(':id/public/regenerate')
    @HttpCode(200)
    @RequireCapability('manage_dashboards')
    regenerate(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<PublicDashboardAdmin> {
        return this.publicDashboards.regenerate(req.tenant!.tenantId, id, viewer(req));
    }
}

/**
 * Los datos de la página pública, SIN sesión: el token es la credencial.
 * `?period=` sólo se aplica si quien publicó dejó cambiar el período.
 */
@Controller('public/dashboards')
export class PublicDashboardsDataController {
    constructor(
        private readonly publicDashboards: PublicDashboardsService,
        private readonly pdf: DashboardPdfService,
    ) {}

    /**
     * v0.1.480 (ADR-S116) — El PDF del enlace (con el período de la página si
     * quien publicó dejó cambiarlo). Con tope por enlace (429).
     */
    @Get(':token/pdf')
    async downloadPdf(
        @Param('token') token: string,
        @Query('period') period: string | undefined,
        @Res() reply: FastifyReply,
    ): Promise<void> {
        void reply.header('X-Robots-Tag', 'noindex');
        sendPdf(reply, await this.pdf.renderPublic(token, typeof period === 'string' ? period : undefined));
    }

    @Get(':token')
    async bundle(
        @Param('token') token: string,
        @Query('period') period: string | undefined,
        @Res({ passthrough: true }) reply: FastifyReply,
    ): Promise<PublicDashboardBundle> {
        void reply.header('X-Robots-Tag', 'noindex');
        try {
            const bundle = await this.publicDashboards.bundle(token, typeof period === 'string' ? period : undefined);
            // Los datos ya se calculan como mucho cada 30 s: el navegador (o un
            // CDN) puede guardar la respuesta ese mismo tiempo.
            void reply.header('Cache-Control', 'public, max-age=30');
            return bundle;
        } catch (err) {
            void reply.header('Cache-Control', 'no-store');
            if (err instanceof PublicBusyError) {
                void reply.header('Retry-After', '5');
                throw new ServiceUnavailableException({
                    code: 'public_busy',
                    message: 'Hay muchas visitas en este momento. Vuelve a intentarlo en unos segundos.',
                    data: { status: 503 },
                });
            }
            throw err;
        }
    }
}

/**
 * La página HTML (`/api/v1/public/d/:token`), pensada también para un
 * `<iframe>`: `frame-ancestors` con los dominios que eligió quien publicó.
 */
@Controller('public/d')
export class PublicDashboardPageController {
    constructor(
        private readonly publicDashboards: PublicDashboardsService,
        @Inject(ENV) private readonly env: Env,
    ) {}

    @Get(':token')
    async page(@Param('token') token: string, @Res() reply: FastifyReply): Promise<void> {
        let domains: string[];
        try {
            domains = (await this.publicDashboards.pageConfig(token)).allowed_domains;
        } catch {
            reply
                .status(404)
                .header('Content-Security-Policy', publicDashboardCsp([]).replace("script-src 'self'", "script-src 'none'"))
                .header('X-Robots-Tag', 'noindex')
                .header('Cache-Control', 'no-store')
                .type('text/html; charset=utf-8')
                .send(unavailableDashboardPage());
            return;
        }
        // v0.1.362 — también desde un release instalado sin NODE_ENV=production.
        const useBuild = useWebBuild(this.env);
        let html: string;
        let csp: string;
        if (useBuild) {
            const built = loadBuiltPublicPage(this.env.WEB_DIST_DIR);
            if (!built) {
                reply.status(503).header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(missingBuildPage());
                return;
            }
            html = built;
            csp = publicDashboardCsp(domains);
        } else {
            const nonce = randomBytes(16).toString('base64');
            html = devPublicPage(nonce);
            csp = publicDashboardCsp(domains, { dev: true, nonce });
        }
        reply
            .header('Content-Security-Policy', csp)
            .header('X-Robots-Tag', 'noindex')
            .header('Referrer-Policy', 'strict-origin-when-cross-origin')
            .header('X-Content-Type-Options', 'nosniff')
            .header('Cache-Control', 'no-store')
            .type('text/html; charset=utf-8')
            .send(html);
    }
}
