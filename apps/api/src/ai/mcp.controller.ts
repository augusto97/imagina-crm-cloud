import { All, Controller, Inject, Logger, Req, Res } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENV, type Env } from '../config/env';
import type Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';
import { checkMcpBudget, jsonRpcId } from './mcp-budget';
import { McpService } from './mcp.service';
import { OauthService } from './oauth.service';
import { requestOrigin } from './oauth.util';
import { PersonalTokensService } from './tokens.service';
import type { AiToolContext } from './tools/registry';

function readVersion(): string {
    for (const candidate of [join(process.cwd(), '..', '..', 'VERSION'), join(process.cwd(), 'VERSION')]) {
        try {
            return readFileSync(candidate, 'utf8').trim();
        } catch {
            // siguiente
        }
    }
    return 'dev';
}

/**
 * Endpoint MCP (Streamable HTTP, sin estado): `POST /api/v1/mcp` con
 * `Authorization: Bearer ib_pat_…`. Cada request valida el token (usuario +
 * workspace + rol EN VIVO + scope), arma el servidor con las herramientas de
 * ese rol y scope y delega en el transporte del SDK sobre la respuesta cruda
 * de Fastify. GET (stream de servidor) y DELETE (cerrar sesión) no aplican
 * en modo sin estado → 405.
 */
@Controller('mcp')
export class McpController {
    private readonly version = readVersion();

    private readonly logger = new Logger('McpController');

    constructor(
        private readonly tokens: PersonalTokensService,
        private readonly mcp: McpService,
        private readonly oauth: OauthService,
        @Inject(ENV) private readonly env: Env,
        @Inject(REDIS) private readonly redis: Redis,
    ) {}

    @All()
    async handle(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
        reply.hijack();
        const raw = reply.raw;
        if (req.method !== 'POST') {
            raw.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
            raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: este servidor MCP es sin estado (sólo POST)' }, id: null }));
            return;
        }
        // v0.1.482 — con la respuesta tomada a mano (`hijack`), un error ya no
        // lo contesta el filtro de Nest: sin este try, una caída (la base sin
        // conexiones libres, por ejemplo) dejaba al cliente esperando para
        // siempre. Ahora recibe un error JSON-RPC y la conexión se cierra.
        try {
            const header = req.headers.authorization;
            const secret = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
            const resolved = secret ? await this.tokens.resolve(secret) : null;
            if (!resolved) {
                // `resource_metadata` (RFC 9728) es lo que un cliente MCP usa para
                // descubrir el servidor OAuth y ofrecer "Autorizar" (v0.1.184).
                raw.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': this.oauth.wwwAuthenticate(requestOrigin(req)) });
                raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Token de acceso inválido, vencido o revocado' }, id: null }));
                return;
            }
            const budget = await checkMcpBudget(this.redis, resolved, req.body);
            if (!budget.ok) {
                raw.writeHead(budget.retryAfter ? 429 : 400, {
                    'Content-Type': 'application/json',
                    ...(budget.retryAfter ? { 'Retry-After': String(budget.retryAfter) } : {}),
                });
                raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: budget.code, message: budget.message }, id: jsonRpcId(req.body) }));
                return;
            }
            const ctx: AiToolContext = {
                tenantId: resolved.tenantId,
                userId: resolved.userId,
                role: resolved.role,
                teamIds: resolved.teamIds,
                customRoleId: resolved.customRoleId,
                capabilities: resolved.capabilities,
            };
            const server = this.mcp.buildServer(ctx, resolved.scope, this.version);
            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
            raw.on('close', () => {
                void transport.close();
                void server.close();
            });
            await server.connect(transport);
            await transport.handleRequest(req.raw, raw, req.body);
        } catch (err) {
            this.logger.error(`MCP: ${err instanceof Error ? err.message : String(err)}`);
            if (!raw.headersSent) {
                raw.writeHead(500, { 'Content-Type': 'application/json' });
                raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Error interno del servidor MCP' }, id: jsonRpcId(req.body) }));
            } else if (!raw.writableEnded) {
                raw.end();
            }
        }
    }
}
