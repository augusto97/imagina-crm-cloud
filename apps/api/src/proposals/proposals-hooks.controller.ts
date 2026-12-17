import { Controller, Headers, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ProposalsHooksService } from './proposals-hooks.service';

/**
 * v0.1.513 (ADR-S120, fase 2) — Avisos de Proposals. PÚBLICO: la dirección
 * lleva la empresa, la conexión y un token al azar; la firma `X-Imp-Signature`
 * se verifica sobre el cuerpo CRUDO. Contesta enseguida (el plugin espera
 * < 4 s): las corridas van a la cola.
 */
@Controller('public/proposals-hooks')
export class ProposalsHooksController {
    constructor(private readonly hooks: ProposalsHooksService) {}

    @Post(':tenant/:connection/:token')
    @HttpCode(200)
    async receive(
        @Param('tenant') tenant: string,
        @Param('connection') connection: string,
        @Param('token') token: string,
        @Req() req: FastifyRequest & { rawBody?: Buffer },
        @Headers() headers: Record<string, string | undefined>,
    ): Promise<{ ok: true }> {
        const raw = req.rawBody ? req.rawBody.toString('utf8') : typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
        await this.hooks.receive(Number(tenant), Number(connection), token, headers, raw);
        return { ok: true };
    }
}
