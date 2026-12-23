import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    PRESENCE_CONTENT,
    PRESENCE_DESCRIPTION,
    RT_EVENT_PRESENCE_STATE,
    presenceKey,
    presencePeople,
    type PresenceAck,
    type PresenceEdit,
    type PresenceSeat,
    type PresenceState,
    type PresenceTarget,
} from '@imagina-base/shared';
import type Redis from 'ioredis';
import { REDIS } from '../../redis/redis.module';
import { PresenceAccessService, type PresenceAccess } from './presence-access.service';
import { PresenceStore } from './presence.store';

/** Lo que la presencia necesita de un socket (los specs pasan uno de mentira). */
export interface PresenceSocket {
    id: string;
    connected: boolean;
    data: Record<string, unknown>;
    emit: (event: string, payload: unknown) => unknown;
}

/** Cada cuánto cada proceso renueva SUS pestañas y mira si las de otro vencieron. */
export const PRESENCE_BEAT_MS = 25_000;
/** El permiso se vuelve a mirar cada tanto: pudieron quitárselo con la ficha abierta. */
export const PRESENCE_RECHECK_MS = 120_000;
/** Los cambios de un mismo lugar que llegan juntos salen en un solo aviso. */
const NOTIFY_DELAY_MS = 80;
/** Lugares a la vez por conexión (una ficha sobre un tablero y poco más). */
export const PRESENCE_MAX_PLACES = 4;
const RECHECK_AT_ONCE = 10;

interface Watcher {
    socket: PresenceSocket;
    target: PresenceTarget;
    tenantId: number;
    userId: number;
    access: PresenceAccess;
    checkedAt: number;
    /** `null` = mira pero no se anuncia (soporte entrando con la cuenta de alguien). */
    seat: PresenceSeat | null;
    /** Lo último que se le mandó, para no repetirlo. */
    sent: string | null;
}

/**
 * ADR-S128 — La presencia de ESTE proceso: sus conexiones, y lo compartido con
 * los demás por Redis. El aviso entre procesos sólo dice «cambió este lugar»;
 * cada uno lee el hash y se lo manda a los suyos FILTRADO para cada persona.
 */
@Injectable()
export class PresenceService {
    private readonly logger = new Logger(PresenceService.name);
    private readonly store: PresenceStore;
    /** lugar → conexiones de este proceso. */
    private readonly places = new Map<string, Map<string, Watcher>>();
    /** conexión → lugares donde está. */
    private readonly bySocket = new Map<string, Set<string>>();
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
    /** Un pedido más nuevo de la misma conexión por el mismo lugar gana. */
    private readonly turns = new Map<string, number>();
    private turn = 0;
    /** Avisa a los otros procesos (lo pone el gateway; sin él, hay uno solo). */
    private tellOthers: (place: string) => void = () => undefined;

    constructor(
        @Inject(REDIS) redis: Redis,
        private readonly access: PresenceAccessService,
    ) {
        this.store = new PresenceStore(redis);
    }

    connectNodes(tell: (place: string) => void): void {
        this.tellOthers = tell;
    }

    /** Se abrió algo, o cambió lo que se está editando ahí. */
    async enter(socket: PresenceSocket, target: PresenceTarget, editing: readonly PresenceEdit[], now = Date.now()): Promise<PresenceAck> {
        const userId = socket.data.userId as number | undefined;
        const tenantId = socket.data.tenantId as number | undefined;
        if (!userId || !tenantId) return { ok: false };
        const place = placeOf(tenantId, target);
        const turnKey = `${socket.id} ${place}`;
        const turn = ++this.turn;
        this.turns.set(turnKey, turn);
        try {
            const before = this.places.get(place)?.get(socket.id);
            if (!before && (this.bySocket.get(socket.id)?.size ?? 0) >= PRESENCE_MAX_PLACES) return { ok: false };
            const fresh = before !== undefined && now - before.checkedAt < PRESENCE_RECHECK_MS;
            const access = fresh ? before.access : await this.access.check(tenantId, userId, target);
            // Mientras se miraba el permiso se fue, o mandó otro cambio.
            if (this.turns.get(turnKey) !== turn || !socket.connected) return { ok: false };
            if (!access) {
                if (before) await this.drop(place, socket.id);
                return { ok: false };
            }
            const seat: PresenceSeat | null =
                socket.data.impersonated === true ? null : { userId, name: access.name, guest: access.guest, editing: allowedEdits(editing, access) };
            const watcher: Watcher = { socket, target, tenantId, userId, access, checkedAt: fresh ? before.checkedAt : now, seat, sent: before?.sent ?? null };
            const room = this.places.get(place) ?? new Map<string, Watcher>();
            room.set(socket.id, watcher);
            this.places.set(place, room);
            this.bySocket.set(socket.id, (this.bySocket.get(socket.id) ?? new Set<string>()).add(place));
            const changed = seat !== null && (!before?.seat || String(before.seat.editing) !== String(seat.editing));
            if (seat && changed) await this.write(place, new Map([[socket.id, seat]]), now);
            // Se desconectó justo mientras se escribía: que no quede contado.
            if (!socket.connected || this.places.get(place)?.get(socket.id) !== watcher) {
                if (!socket.connected) await this.drop(place, socket.id);
                return { ok: false };
            }
            const people = presencePeople((await this.read(place, now)).values(), viewerOf(watcher));
            watcher.sent = JSON.stringify(people);
            if (changed) this.changed(place);
            return { ok: true, people };
        } finally {
            if (this.turns.get(turnKey) === turn) this.turns.delete(turnKey);
        }
    }

    async leave(socket: PresenceSocket, target: PresenceTarget): Promise<void> {
        const tenantId = socket.data.tenantId as number | undefined;
        if (!tenantId) return;
        const place = placeOf(tenantId, target);
        this.turns.delete(`${socket.id} ${place}`);
        await this.drop(place, socket.id);
    }

    /** La conexión se cerró: sale de todos lados. */
    async disconnect(socketId: string): Promise<void> {
        await Promise.all([...(this.bySocket.get(socketId) ?? [])].map((place) => this.drop(place, socketId)));
    }

    /** Algo cambió en este lugar (aquí o en otro proceso): se les cuenta a los de aquí. */
    refresh(place: string): void {
        if (!this.places.has(place) || this.timers.has(place)) return;
        const timer = setTimeout(() => {
            this.timers.delete(place);
            void this.send(place);
        }, NOTIFY_DELAY_MS);
        timer.unref?.();
        this.timers.set(place, timer);
    }

    /**
     * El latido: renueva las pestañas de este proceso, quita a quien perdió el
     * permiso y nota las que vencieron en otro (su proceso murió).
     */
    async beat(now = Date.now()): Promise<void> {
        const stale = [...this.places].flatMap(([place, room]) =>
            [...room.values()].filter((w) => now - w.checkedAt >= PRESENCE_RECHECK_MS).map((w) => ({ place, w })),
        );
        for (let i = 0; i < stale.length; i += RECHECK_AT_ONCE) {
            await Promise.all(stale.slice(i, i + RECHECK_AT_ONCE).map(({ place, w }) => this.recheck(place, w, now)));
        }
        for (const [place, room] of [...this.places]) {
            const seats = new Map([...room].filter((e): e is [string, Watcher & { seat: PresenceSeat }] => e[1].seat !== null).map(([id, w]) => [id, w.seat]));
            await this.write(place, seats, now);
            await this.send(place, now);
        }
    }

    /** El proceso se apaga: las suyas no esperan a vencer. */
    async stop(): Promise<void> {
        for (const t of this.timers.values()) clearTimeout(t);
        this.timers.clear();
        const all = [...this.places];
        this.places.clear();
        this.bySocket.clear();
        await Promise.all(
            all.map(async ([place, room]) => {
                await this.store.remove(place, [...room.keys()]).catch(() => undefined);
                this.tellOthers(place);
            }),
        );
    }

    private async recheck(place: string, w: Watcher, now: number): Promise<void> {
        // Una falla de la base no echa a nadie: se vuelve a probar en el próximo latido.
        const access = await this.access.check(w.tenantId, w.userId, w.target).catch(() => undefined);
        if (access === undefined || this.places.get(place)?.get(w.socket.id) !== w) return;
        if (access === null) {
            w.socket.emit(RT_EVENT_PRESENCE_STATE, { key: presenceKey(w.target), people: [] } satisfies PresenceState);
            await this.drop(place, w.socket.id);
            return;
        }
        w.access = access;
        w.checkedAt = now;
        if (w.seat) w.seat = { ...w.seat, name: access.name, guest: access.guest, editing: allowedEdits(w.seat.editing, access) };
    }

    private async drop(place: string, socketId: string): Promise<void> {
        const room = this.places.get(place);
        const w = room?.get(socketId);
        if (!room || !w) return;
        room.delete(socketId);
        if (room.size === 0) this.places.delete(place);
        const mine = this.bySocket.get(socketId);
        mine?.delete(place);
        if (mine?.size === 0) this.bySocket.delete(socketId);
        if (!w.seat) return;
        await this.store.remove(place, [socketId]).catch(() => undefined); // si no se pudo, vence sola
        this.changed(place);
    }

    private changed(place: string): void {
        this.refresh(place);
        this.tellOthers(place);
    }

    private async send(place: string, now = Date.now()): Promise<void> {
        const room = this.places.get(place);
        if (!room) return;
        const seats = await this.read(place, now);
        for (const w of room.values()) {
            const people = presencePeople(seats.values(), viewerOf(w));
            const sign = JSON.stringify(people);
            if (sign === w.sent) continue;
            w.sent = sign;
            w.socket.emit(RT_EVENT_PRESENCE_STATE, { key: presenceKey(w.target), people } satisfies PresenceState);
        }
    }

    /** Sin Redis, al menos las conexiones de este proceso. */
    private async read(place: string, now: number): Promise<Map<string, PresenceSeat>> {
        try {
            return await this.store.read(place, now);
        } catch {
            return new Map([...(this.places.get(place) ?? [])].flatMap(([id, w]) => (w.seat ? [[id, w.seat] as const] : [])));
        }
    }

    private async write(place: string, seats: ReadonlyMap<string, PresenceSeat>, now: number): Promise<void> {
        await this.store.put(place, seats, now).catch((err: unknown) => {
            this.logger.debug(`No se pudo guardar la presencia: ${err instanceof Error ? err.message : String(err)}`);
        });
    }
}

export function placeOf(tenantId: number, target: PresenceTarget): string {
    return `${tenantId}:${presenceKey(target)}`;
}

function viewerOf(w: Watcher): { userId: number; seesUsers: ReadonlySet<number> | null; seesFields: ReadonlySet<number> | null } {
    return { userId: w.userId, seesUsers: w.access.seesUsers, seesFields: w.access.seesFields };
}

/** Sólo se anuncia lo que esa persona de verdad puede cambiar. */
function allowedEdits(editing: readonly PresenceEdit[], access: PresenceAccess): PresenceEdit[] {
    if (!access.canEdit) return [];
    const record = access.editsFields !== null;
    return [...new Set(editing)]
        .filter((e) => (typeof e === 'number' ? access.editsFields?.has(e) === true : e === (record ? PRESENCE_DESCRIPTION : PRESENCE_CONTENT)))
        .sort((a, b) => String(a).localeCompare(String(b)));
}
