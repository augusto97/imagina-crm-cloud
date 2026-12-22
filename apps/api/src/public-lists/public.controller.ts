import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, HttpException, HttpStatus, Param, Patch, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
    publicRecordsQuerySchema,
    updatePublicListSchema,
    type PublicListAdmin,
    type PublicListMeta,
    type PublicRecordsPage,
    type PublicRecordsQuery,
    type UpdatePublicListInput,
} from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TenantGuard } from '../tenancy/tenant.guard';
import { publicListPageCsp, publicListUnavailablePage, renderPublicListPage } from './public-page';
import { AuditService } from '../audit/audit.service';
import { PublicListsService } from './public-lists.service';
import { PlanModule } from '../tenancy/plan-module.decorator';
import { PublicBusyError } from '../public-cache/public-cache';
import { busyPage } from '../public-cache/public-send';

/** La fila de armados públicos está llena: 503 con el aviso, no un 500. */
async function orBusy<T>(work: Promise<T>): Promise<T> {
    try {
        return await work;
    } catch (err) {
        if (err instanceof PublicBusyError) {
            throw new HttpException(
                { code: 'public_busy', message: 'Hay muchas visitas en este momento. Prueba de nuevo en unos segundos.', data: { status: 503 } },
                HttpStatus.SERVICE_UNAVAILABLE,
            );
        }
        throw err;
    }
}


/**
 * Endpoints PÚBLICOS (sin auth ni tenant) de listas publicadas. El acceso se
 * gobierna por el token opaco: quien lo tiene ve la lista de solo-lectura con
 * los campos que el admin marcó como visibles. No expone ids/slug internos.
 *
 * La página HTML (`GET l/:token`) está pensada para embeberse por `<iframe>`;
 * su cabecera CSP `frame-ancestors` restringe QUÉ dominios pueden embeberla
 * (config `allowed_domains` de la lista).
 */
@Controller('public/lists')
export class PublicController {
    constructor(private readonly publicLists: PublicListsService) {}

    @Get(':token/meta')
    meta(@Param('token') token: string): Promise<PublicListMeta> {
        return orBusy(this.publicLists.getMeta(token));
    }

    @Get(':token/records')
    records(
        @Param('token') token: string,
        @Query(new ZodValidationPipe(publicRecordsQuerySchema)) query: PublicRecordsQuery,
    ): Promise<PublicRecordsPage> {
        return orBusy(this.publicLists.getRecords(token, query));
    }
}

/**
 * Sirve la página HTML embebible. Va en su propio controller (path `public/l`)
 * para no colisionar con `public/lists/*` y para dejar la URL de embed corta:
 * `/api/v1/public/l/:token`.
 */
@Controller('public/l')
export class PublicPageController {
    constructor(private readonly publicLists: PublicListsService) {}

    @Get(':token')
    async page(@Param('token') token: string, @Res() reply: FastifyReply): Promise<void> {
        const nonce = randomBytes(16).toString('base64');
        let boot: { name: string; allowed_domains: string[] };
        try {
            boot = await this.publicLists.pageBootstrap(token);
        } catch (err) {
            if (err instanceof PublicBusyError) {
                reply
                    .status(503)
                    .header('Retry-After', '3')
                    .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors *")
                    .header('Cache-Control', 'no-store')
                    .type('text/html; charset=utf-8')
                    .send(busyPage());
                return;
            }
            // Desconocido, despublicado o vencido: una página amable (no el
            // JSON del 404 dentro del marco del sitio que la inserta).
            reply
                .status(404)
                .header('Content-Security-Policy', publicListPageCsp(nonce, []))
                .header('X-Robots-Tag', 'noindex')
                .header('Cache-Control', 'no-store')
                .type('text/html; charset=utf-8')
                .send(publicListUnavailablePage());
            return;
        }
        reply
            .header('Content-Security-Policy', publicListPageCsp(nonce, boot.allowed_domains))
            .header('X-Robots-Tag', 'noindex')
            .header('Referrer-Policy', 'strict-origin-when-cross-origin')
            .type('text/html; charset=utf-8')
            .send(renderPublicListPage(token, boot.name, nonce));
    }
}

/**
 * Config ADMIN de la publicación de una lista. Solo admin (`manage_lists`).
 * Vive aquí (no en ListsController) para evitar dependencia circular: el
 * PublicListsService ya depende de ListsService.
 */
@PlanModule('public_sharing')
@Controller('lists')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class PublicAdminController {
    constructor(
        private readonly publicLists: PublicListsService,
        private readonly audit: AuditService,
    ) {}

    @Get(':idOrSlug/public')
    @RequireCapability('manage_lists')
    get(@Req() req: FastifyRequest, @Param('idOrSlug') idOrSlug: string): Promise<PublicListAdmin> {
        return this.publicLists.getAdmin(req.tenant!.tenantId, idOrSlug);
    }

    @Patch(':idOrSlug/public')
    @RequireCapability('manage_lists')
    async update(
        @Req() req: FastifyRequest,
        @Param('idOrSlug') idOrSlug: string,
        @Body(new ZodValidationPipe(updatePublicListSchema)) input: UpdatePublicListInput,
    ): Promise<PublicListAdmin> {
        const before = await this.publicLists
            .getAdmin(req.tenant!.tenantId, idOrSlug)
            .catch(() => null);
        const doc = await this.publicLists.updateAdmin(req.tenant!.tenantId, idOrSlug, input);
        // v0.1.114 — publicar una lista la expone SIN sesión a internet: es de
        // las acciones que más importa poder auditar después.
        if (before?.enabled !== doc.enabled) {
            const list = await this.publicLists.listRef(req.tenant!.tenantId, idOrSlug);
            await this.audit.log({
                tenantId: req.tenant!.tenantId,
                userId: req.authUserId ?? null,
                action: doc.enabled ? 'list.public_enable' : 'list.public_disable',
                targetType: 'list',
                targetId: list.id,
                targetLabel: list.name,
                meta: { domains: doc.allowed_domains },
            });
        }
        return doc;
    }
}
