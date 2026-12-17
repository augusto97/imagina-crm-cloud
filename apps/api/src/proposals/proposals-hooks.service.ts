import { BadRequestException, Inject, Injectable, Logger, NotFoundException, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import {
    PROPOSAL_EVENTS,
    PROPOSAL_EVENT_TRIGGER,
    proposalEventFromBody,
    readProposalTriggerConfig,
    type ProposalEventInfo,
} from '@imagina-base/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type Redis from 'ioredis';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AutomationDispatcher } from '../automations/automation-dispatcher.service';
import { planModuleOff } from '../billing/plan-module-gate';
import { devPrivateEgressAllowed, safeWebhookFetch } from '../common/safe-fetch';
import { encryptSecret } from '../common/secret-box';
import { ENV, type Env } from '../config/env';
import { ConnectorsService } from '../connectors/connectors.service';
import type { IntegrationCreds, IntegrationRequest } from '../connectors/integration-calls';
import { checkProposalsResponse, proposalsWebhookCreateRequest, proposalsWebhookDeleteRequest } from '../connectors/proposals/proposals-api';
import type { Db } from '../db/client';
import { DRIZZLE } from '../db/client';
import { automations, connections, lists } from '../db/schema';
import { REDIS } from '../redis/redis.module';
import { TenantDb } from '../tenancy/tenant-db.service';

/**
 * v0.1.513 (ADR-S120, fase 2) — Los avisos de vuelta de Proposals.
 *
 * Al conectar, la app registra sola un webhook en Proposals (`POST /webhooks`)
 * con un secreto propio y una dirección con un token al azar guardado en la
 * conexión: `/api/v1/public/proposals-hooks/<empresa>/<conexión>/<token>`. No
 * hace falta una tabla: la empresa va en la dirección (no es secreta), el token
 * prueba que la dirección es la nuestra y la firma `X-Imp-Signature` (HMAC del
 * cuerpo crudo con el secreto) que el aviso lo mandó ese sitio y nadie lo tocó.
 * Cada aviso (deduplicado por su id) se despacha a las automatizaciones
 * «Cuando pasa algo en Proposals» de la empresa.
 */

const DEDUP_TTL_S = 2 * 24 * 3600;

export interface ProposalsHookState {
    token: string | null;
    hook_id: number | null;
    hook_url: string | null;
    error: string | null;
}

function readState(config: unknown): ProposalsHookState {
    const c = config && typeof config === 'object' ? ((config as Record<string, unknown>).proposals_hook as Record<string, unknown> | undefined) : undefined;
    return {
        token: typeof c?.token === 'string' ? c.token : null,
        hook_id: typeof c?.hook_id === 'number' ? c.hook_id : null,
        hook_url: typeof c?.hook_url === 'string' ? c.hook_url : null,
        error: typeof c?.error === 'string' ? c.error : null,
    };
}

/** `sha256=<hex>` del cuerpo crudo con el secreto, comparado en tiempo constante. */
export function proposalsSignatureOk(raw: string, header: string | undefined, secret: string): boolean {
    if (!secret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
    const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(raw, 'utf8').digest('hex')}`);
    const got = Buffer.from(header.trim());
    return expected.length === got.length && timingSafeEqual(expected, got);
}

/**
 * El id del aviso para no procesarlo dos veces: el `event_id` del cuerpo
 * (firmado), nunca una cabecera. null = no trae uno usable.
 */
export function proposalEventDedupId(info: Pick<ProposalEventInfo, 'event_id'>): string | null {
    const id = typeof info.event_id === 'string' ? info.event_id.trim() : '';
    return id !== '' && id.length <= 200 ? id : null;
}

function sameToken(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

@Injectable()
export class ProposalsHooksService implements OnModuleInit {
    private readonly logger = new Logger(ProposalsHooksService.name);

    constructor(
        private readonly tenantDb: TenantDb,
        @Inject(DRIZZLE) private readonly db: Db,
        @Inject(ENV) private readonly env: Env,
        @Inject(REDIS) private readonly redis: Pick<Redis, 'set'>,
        private readonly connectors: ConnectorsService,
        private readonly dispatcher: AutomationDispatcher,
    ) {}

    onModuleInit(): void {
        this.connectors.onAfterKeyConnect(async (tenantId, connectionId, key) => {
            if (key === 'imagina_proposals') await this.ensureHook(tenantId, connectionId);
        });
        this.connectors.onBeforeRemove((tenantId, connectionId) => this.forgetHook(tenantId, connectionId));
    }

    hookUrl(tenantId: number, connectionId: number, token: string): string {
        return `${this.env.APP_BASE_URL}/api/v1/public/proposals-hooks/${tenantId}/${connectionId}/${token}`;
    }

    private async row(tenantId: number, connectionId: number): Promise<{ provider: string; config: Record<string, unknown>; secrets: Record<string, string> } | null> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [r] = await tx
                .select({ provider: connections.provider, config: connections.config, secrets: connections.secrets })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)))
                .limit(1);
            return r ? { provider: r.provider, config: (r.config ?? {}) as Record<string, unknown>, secrets: (r.secrets ?? {}) as Record<string, string> } : null;
        });
    }

    private async saveState(tenantId: number, connectionId: number, state: ProposalsHookState, secret?: string): Promise<void> {
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [r] = await tx
                .select({ config: connections.config, secrets: connections.secrets })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)))
                .limit(1)
                .for('update');
            if (!r) return;
            const patch: Record<string, unknown> = { config: { ...((r.config ?? {}) as Record<string, unknown>), proposals_hook: state }, updatedAt: new Date() };
            if (secret !== undefined) patch.secrets = { ...((r.secrets ?? {}) as Record<string, string>), signing_secret: encryptSecret(secret, this.env.SECRETS_KEY) };
            await tx.update(connections).set(patch).where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)));
        });
    }

    private async call(req: IntegrationRequest): Promise<{ status: number; body: string }> {
        const res = await safeWebhookFetch(req.url, { method: req.method, headers: req.headers, body: req.body, captureBody: true, maxCaptureBytes: 64 * 1024, timeoutMs: 12_000 });
        return { status: res.status, body: res.body ?? '' };
    }

    /**
     * Deja registrado el webhook de esta conexión en Proposals (uno nuevo cada
     * vez que se conecta o se actualiza la contraseña: el anterior se borra).
     * Si no se puede, la conexión sirve igual para crear y enviar: el motivo
     * queda en `config.proposals_hook.error`.
     */
    async ensureHook(tenantId: number, connectionId: number): Promise<ProposalsHookState> {
        const row = await this.row(tenantId, connectionId);
        if (!row || row.provider !== 'imagina_proposals') return { token: null, hook_id: null, hook_url: null, error: null };
        const prev = readState(row.config);
        const token = prev.token ?? randomBytes(24).toString('base64url');
        const url = this.hookUrl(tenantId, connectionId, token);
        if (!/^https:\/\//i.test(url) && !devPrivateEgressAllowed()) {
            const state = { ...prev, token, error: 'Los avisos de vuelta necesitan que esta app esté publicada con https (APP_BASE_URL). Crear y enviar propuestas funciona igual.' };
            await this.saveState(tenantId, connectionId, state);
            return state;
        }
        const found = await this.connectors.integrationCredsFor(tenantId, connectionId);
        if (!found) return prev;
        const creds: IntegrationCreds = found.creds;
        try {
            if (prev.hook_id !== null) await this.call(proposalsWebhookDeleteRequest(creds, prev.hook_id)).catch(() => undefined);
            const secret = randomBytes(32).toString('hex');
            const name = `${new URL(url).host} · avisos`;
            const res = await this.call(proposalsWebhookCreateRequest(creds, url, name, PROPOSAL_EVENTS, secret));
            const problem = checkProposalsResponse(res.status, res.body, 'webhooks');
            if (problem) {
                const state = { token, hook_id: null, hook_url: null, error: `No se activaron los avisos de vuelta: ${problem}` };
                await this.saveState(tenantId, connectionId, state);
                return state;
            }
            let id: number | null = null;
            try {
                const parsed = JSON.parse(res.body) as { data?: { id?: unknown } };
                const n = Number(parsed.data?.id);
                id = Number.isInteger(n) && n > 0 ? n : null;
            } catch {
                id = null;
            }
            const state = { token, hook_id: id, hook_url: url, error: null };
            await this.saveState(tenantId, connectionId, state, secret);
            return state;
        } catch (err) {
            const state = { ...prev, token, error: `No pudimos registrar los avisos en Proposals (${err instanceof Error ? err.message : String(err)}).` };
            await this.saveState(tenantId, connectionId, state).catch(() => undefined);
            return state;
        }
    }

    /** Al borrar la conexión: el webhook deja de existir en Proposals (si no, llamaría a una dirección muerta). */
    async forgetHook(tenantId: number, connectionId: number): Promise<void> {
        const row = await this.row(tenantId, connectionId);
        if (!row || row.provider !== 'imagina_proposals') return;
        const state = readState(row.config);
        if (state.hook_id === null) return;
        const found = await this.connectors.integrationCredsFor(tenantId, connectionId).catch(() => null);
        if (!found) return;
        await this.call(proposalsWebhookDeleteRequest(found.creds, state.hook_id)).catch((err: unknown) =>
            this.logger.warn(`No se pudo borrar el webhook de Proposals de la conexión #${connectionId}: ${err instanceof Error ? err.message : String(err)}`),
        );
    }

    /**
     * Un aviso de Proposals. Contesta 200 enseguida: las corridas van a la cola.
     * Un aviso repetido (mismo id: un reintento) no se procesa dos veces.
     */
    async receive(tenantId: number, connectionId: number, token: string, headers: Record<string, string | undefined>, raw: string): Promise<{ dispatched: number }> {
        const notFound = () => new NotFoundException({ code: 'not_found', message: 'Not found', data: { status: 404 } });
        if (!Number.isInteger(tenantId) || tenantId <= 0 || !Number.isInteger(connectionId) || connectionId <= 0) throw notFound();
        if (await planModuleOff(this.db, tenantId, 'integrations')) throw notFound();
        const row = await this.row(tenantId, connectionId);
        const state = row ? readState(row.config) : null;
        if (!row || row.provider !== 'imagina_proposals' || !state?.token || !sameToken(state.token, token)) throw notFound();
        const found = await this.connectors.integrationCredsFor(tenantId, connectionId);
        if (!found || !proposalsSignatureOk(raw, headers['x-imp-signature'], found.creds.signingSecret ?? '')) {
            throw new UnauthorizedException({ code: 'invalid_signature', message: 'Firma inválida', data: { status: 401 } });
        }
        const info = proposalEventFromBody(raw, found.creds.fields.site_url ?? '');
        // La prueba del panel de Proposals (`webhook.test`) y los eventos que no se usan: bien recibidos, nada más.
        if (!info) return { dispatched: 0 };
        // Seguridad (paquete B) — el id que evita procesar dos veces el mismo
        // aviso sale SÓLO del cuerpo firmado. La cabecera `X-Imp-Event-Id` no
        // va firmada: con ella, quien capturara un aviso podía reenviarlo con
        // otro id y volver a disparar las automatizaciones. Sin id no se procesa.
        const eventId = proposalEventDedupId(info);
        if (eventId === null) {
            throw new BadRequestException({ code: 'missing_event_id', message: 'El aviso no trae el id del evento (event_id).', data: { status: 400 } });
        }
        const fresh = await this.redis.set(`prophook:${tenantId}:${connectionId}:${eventId}`, '1', 'EX', DEDUP_TTL_S, 'NX').catch(() => 'OK');
        if (fresh === null) return { dispatched: 0 };
        return { dispatched: await this.dispatch(tenantId, connectionId, info) };
    }

    private async dispatch(tenantId: number, connectionId: number, info: ProposalEventInfo): Promise<number> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: automations.id, listId: automations.listId, config: automations.triggerConfig })
                .from(automations)
                .innerJoin(lists, and(eq(lists.id, automations.listId), isNull(lists.deletedAt)))
                .where(and(eq(automations.tenantId, tenantId), eq(automations.isActive, true), eq(automations.triggerType, PROPOSAL_EVENT_TRIGGER), isNull(automations.deletedAt))),
        );
        let n = 0;
        for (const r of rows) {
            const cfg = readProposalTriggerConfig(r.config);
            if (!cfg) continue;
            if (cfg.connection_id !== null && cfg.connection_id !== connectionId) continue;
            if (cfg.events.length > 0 && !cfg.events.includes(info.event)) continue;
            if (this.dispatcher.dispatchProposalEvent({ tenantId, automationId: r.id, listId: r.listId, info })) n++;
            else this.logger.warn(`Aviso de Proposals sin cola para la automatización #${r.id}: no se corrió.`);
        }
        return n;
    }
}
