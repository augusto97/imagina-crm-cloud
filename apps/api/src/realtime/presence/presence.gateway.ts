import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { OnGatewayDisconnect, OnGatewayInit, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import {
    RT_EVENT_PRESENCE_ENTER,
    RT_EVENT_PRESENCE_LEAVE,
    presenceEnterSchema,
    presenceLeaveSchema,
    type PresenceAck,
} from '@imagina-base/shared';
import type { Server, Socket } from 'socket.io';
import { WS_GATEWAY_OPTIONS } from '../realtime.gateway';
import { PRESENCE_BEAT_MS, PresenceService } from './presence.service';

/** Mensajes por conexión: una ráfaga de 30 y después 3 por segundo. */
export const PRESENCE_BURST = 30;
const PRESENCE_REFILL_PER_S = 3;
/** El aviso entre procesos (por el adaptador de Redis de socket.io). */
const NODE_EVENT = 'presence:changed';

interface Bucket {
    tokens: number;
    at: number;
}

/** ¿Le queda margen a esta conexión? Vive en la conexión: se va con ella. */
export function takeToken(data: Record<string, unknown>, now = Date.now()): boolean {
    const b = (data.presenceBucket as Bucket | undefined) ?? { tokens: PRESENCE_BURST, at: now };
    b.tokens = Math.min(PRESENCE_BURST, b.tokens + ((now - b.at) / 1000) * PRESENCE_REFILL_PER_S);
    b.at = now;
    data.presenceBucket = b;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
}

/**
 * ADR-S128 — Los mensajes de la presencia. Comparte el socket con
 * `RealtimeGateway`, que es quien comprueba la sesión y la empresa: sin su
 * `join`, aquí no pasa nada.
 */
@WebSocketGateway(WS_GATEWAY_OPTIONS)
export class PresenceGateway implements OnGatewayInit, OnGatewayDisconnect, OnApplicationShutdown {
    private readonly logger = new Logger(PresenceGateway.name);
    private beat: NodeJS.Timeout | null = null;
    private beating = false;

    constructor(private readonly presence: PresenceService) {}

    afterInit(server: Server): void {
        // Con un solo proceso (sin Redis al arrancar) no hay a quién avisarle.
        if ('pubClient' in server.of('/').adapter) {
            server.on(NODE_EVENT, (place: unknown) => {
                if (typeof place === 'string') this.presence.refresh(place);
            });
            this.presence.connectNodes((place) => void server.serverSideEmit(NODE_EVENT, place));
        }
        // No es un trabajo de fondo (`workersEnabled`): cada proceso cuida las
        // conexiones que ÉL atiende.
        this.beat = setInterval(() => void this.tick(), PRESENCE_BEAT_MS);
        this.beat.unref();
    }

    async onApplicationShutdown(): Promise<void> {
        if (this.beat) clearInterval(this.beat);
        await this.presence.stop();
    }

    async handleDisconnect(client: Socket): Promise<void> {
        await this.presence.disconnect(client.id);
    }

    @SubscribeMessage(RT_EVENT_PRESENCE_ENTER)
    async onEnter(client: Socket, payload: unknown): Promise<PresenceAck> {
        if (!takeToken(client.data as Record<string, unknown>)) return { ok: false, busy: true };
        const parsed = presenceEnterSchema.safeParse(payload);
        if (!parsed.success) return { ok: false };
        try {
            return await this.presence.enter(client, parsed.data.target, parsed.data.editing);
        } catch (err) {
            this.logger.debug(`presencia: ${err instanceof Error ? err.message : String(err)}`);
            return { ok: false, busy: true };
        }
    }

    @SubscribeMessage(RT_EVENT_PRESENCE_LEAVE)
    async onLeave(client: Socket, payload: unknown): Promise<{ ok: boolean }> {
        // Sin freno: irse de donde no se está no hace nada (ni toca Redis).
        const parsed = presenceLeaveSchema.safeParse(payload);
        if (!parsed.success) return { ok: false };
        await this.presence.leave(client, parsed.data.target);
        return { ok: true };
    }

    private async tick(): Promise<void> {
        if (this.beating) return;
        this.beating = true;
        try {
            await this.presence.beat();
        } catch (err) {
            this.logger.warn(`Presencia: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            this.beating = false;
        }
    }
}
