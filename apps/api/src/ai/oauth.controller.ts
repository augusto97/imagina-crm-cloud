import { assertNotImpersonating, sessionTenantScope } from '../auth/host-tenant';
import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { oauthApproveInputSchema, type OauthApproveInput, type OauthAuthorizationRequest, type OauthDecision } from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuditService } from '../audit/audit.service';
import { SessionGuard } from '../auth/session.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { OAUTH_PATHS, OauthService, type RegisteredClient, type TokenResponse } from './oauth.service';
import { OauthError, requestOrigin } from './oauth.util';

/**
 * Endpoints OAuth 2.1 del MCP (v0.1.184) bajo `/api/v1/oauth/*`. Los de
 * protocolo (`register`, `authorize`, `token`, `revoke`) son públicos y hablan
 * el shape de las RFC (los clientes no entienden nuestro envelope); los de la
 * pantalla "Autorizar" (`authorize/:id`, `approve`, `deny`) van con la sesión
 * normal de la app.
 */
@Controller('oauth')
export class OauthController {
    constructor(
        private readonly oauth: OauthService,
        private readonly audit: AuditService,
    ) {}

    /**
     * v0.1.186 — Descubrimiento bajo el prefijo del API (`/api/v1/oauth/
     * .well-known/…`): pasa por la regla `/api/*` de cualquier proxy. Es lo
     * que anuncia el `WWW-Authenticate` del MCP; los clientes que además
     * prueban la RAÍZ del host encuentran los archivos estáticos que genera
     * el deploy (deploy/oauth-discovery-static.sh) o la ruta del API si el
     * proxy enruta `/.well-known/oauth-*`.
     */
    @Get(['.well-known/oauth-authorization-server', '.well-known/openid-configuration'])
    asMetadata(@Req() req: FastifyRequest, @Res() reply: FastifyReply): void {
        void reply.header('Cache-Control', 'public, max-age=300').send(this.oauth.authorizationServerMetadata(requestOrigin(req)));
    }

    @Get('.well-known/oauth-protected-resource')
    prMetadata(@Req() req: FastifyRequest, @Res() reply: FastifyReply): void {
        void reply.header('Cache-Control', 'public, max-age=300').send(this.oauth.protectedResourceMetadata(requestOrigin(req)));
    }

    /** RFC 7591 — registro dinámico. Abierto a propósito (así funcionan claude.ai y Cursor); rate-limit por IP. */
    @Post('register')
    @HttpCode(201)
    async register(@Req() req: FastifyRequest, @Body() body: unknown, @Res() reply: FastifyReply): Promise<void> {
        try {
            const client: RegisteredClient = await this.oauth.registerClient(body, req.ip);
            void reply.header('Cache-Control', 'no-store').code(201).send(client);
        } catch (err) {
            sendOauthError(reply, err);
        }
    }

    /** Punto de entrada del navegador: valida el pedido y manda a la pantalla del SPA. */
    @Get('authorize')
    async authorize(@Req() req: FastifyRequest, @Query() query: Record<string, unknown>, @Res() reply: FastifyReply): Promise<void> {
        const origin = requestOrigin(req);
        try {
            const start = await this.oauth.startAuthorization(origin, query);
            if (start.kind === 'redirect') {
                // SEC-32 (v0.1.228): el registro de clientes es abierto (DCR),
                // así que la redirect_uri la eligió cualquiera: redirigir SOLO
                // con el error, sin que la persona haga nada, convertía este
                // endpoint en un open redirect con nuestro dominio adelante
                // (el típico link de phishing "de confianza"). El error se
                // muestra aquí; al cliente sólo se vuelve tras una decisión
                // de la persona (Autorizar / Cancelar).
                const err = new URL(start.to).searchParams;
                void reply
                    .code(400)
                    .header('Content-Type', 'text/plain; charset=utf-8')
                    .send(`No se pudo iniciar la autorización (${err.get('error') ?? 'invalid_request'}): ${err.get('error_description') ?? ''}`);
                return;
            }
            void reply.redirect(`${origin}${OAUTH_PATHS.consentPage}?req=${encodeURIComponent(start.requestId)}`, 302);
        } catch (err) {
            // Cliente o redirect inválidos: NO se redirige (sería un open
            // redirect); se muestra el error en texto plano.
            const e = err instanceof OauthError ? err : new OauthError('server_error', 'Error inesperado', 500);
            void reply
                .code(e.status)
                .header('Content-Type', 'text/plain; charset=utf-8')
                .send(`No se pudo iniciar la autorización (${e.error}): ${e.description}`);
        }
    }

    @Get('authorize/:id')
    @UseGuards(SessionGuard)
    request(@Param('id') id: string): Promise<OauthAuthorizationRequest> {
        return this.oauth.getRequest(id);
    }

    @Post('authorize/:id/approve')
    @UseGuards(SessionGuard)
    async approve(
        @Req() req: FastifyRequest,
        @Param('id') id: string,
        @Body(new ZodValidationPipe(oauthApproveInputSchema)) input: OauthApproveInput,
    ): Promise<OauthDecision> {
        // SEC-40 — el soporte que impersona no conecta apps a la cuenta ajena.
        assertNotImpersonating(req);
        // Una sesión atada a una empresa no autoriza un conector para OTRA.
        // v0.1.450: la dirección de una agencia también vale para sus clientes.
        if (req.boundTenantId !== undefined && !(await this.oauth.inBoundScope(req.boundTenantId, input.tenant_id))) throw sessionTenantScope();
        const request = await this.oauth.getRequest(id);
        const decision = await this.oauth.approve(id, req.authUserId!, input);
        await this.audit.log({
            tenantId: input.tenant_id,
            userId: req.authUserId!,
            action: 'token.create',
            targetType: 'oauth_client',
            targetId: null,
            targetLabel: request.client_name,
            meta: { scope: input.scope, via: 'oauth', redirect_host: request.redirect_host },
        });
        return decision;
    }

    @Post('authorize/:id/deny')
    @UseGuards(SessionGuard)
    deny(@Param('id') id: string): Promise<OauthDecision> {
        return this.oauth.deny(id);
    }

    /** RFC 6749 §4.1.3 (code + PKCE) y §6 (refresh). Body `x-www-form-urlencoded` o JSON. */
    @Post('token')
    async token(@Body() body: unknown, @Headers('authorization') authorization: string | undefined, @Res() reply: FastifyReply): Promise<void> {
        try {
            const out: TokenResponse = await this.oauth.token(asRecord(body), authorization);
            // Nest responde 201 a los POST por defecto; OAuth exige 200.
            void reply.code(200).header('Cache-Control', 'no-store').header('Pragma', 'no-cache').send(out);
        } catch (err) {
            sendOauthError(reply, err);
        }
    }

    /** RFC 7009. */
    @Post('revoke')
    async revoke(@Body() body: unknown, @Headers('authorization') authorization: string | undefined, @Res() reply: FastifyReply): Promise<void> {
        try {
            await this.oauth.revoke(asRecord(body), authorization);
            void reply.header('Cache-Control', 'no-store').code(200).send({});
        } catch (err) {
            sendOauthError(reply, err);
        }
    }
}

function asRecord(body: unknown): Record<string, unknown> {
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
}

function sendOauthError(reply: FastifyReply, err: unknown): void {
    const e = err instanceof OauthError ? err : new OauthError('server_error', err instanceof Error ? err.message : 'Error inesperado', 500);
    let r = reply.code(e.status).header('Cache-Control', 'no-store');
    if (e.status === 401) r = r.header('WWW-Authenticate', 'Basic realm="imagina-base"');
    void r.send({ error: e.error, error_description: e.description });
}
