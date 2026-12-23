import {
    PRESENCE_MAX_EDITS,
    RT_EVENT_PRESENCE_ENTER,
    RT_EVENT_PRESENCE_LEAVE,
    RT_EVENT_PRESENCE_STATE,
    presenceAckSchema,
    presenceKey,
    presenceStateSchema,
    type PresenceEdit,
    type PresencePerson,
    type PresenceTarget,
} from '@imagina-base/shared';

/** Lo que se usa del socket de `useRealtime`. */
export interface PresenceSocket {
    emit: (event: string, payload: unknown, ack?: (res: unknown) => void) => unknown;
    on: (event: string, fn: (payload: unknown) => void) => unknown;
    off: (event: string, fn: (payload: unknown) => void) => unknown;
}

/** Algo abierto en esta pestaña. */
export interface PresenceHold {
    edit: (editing: readonly PresenceEdit[]) => void;
    release: () => void;
}

/** Pasar de un registro a otro con ↑/↓, o de un campo a otro, sale en un solo aviso. */
const FLUSH_MS = 250;
/** Un corte corto no hace parpadear los avatares. */
const GRACE_MS = 5_000;
/** Con la pestaña oculta este rato, ya no se está «viendo». */
export const PRESENCE_HIDDEN_MS = 60_000;
/** El servidor pidió ir más despacio. */
const BUSY_RETRY_MS = 6_000;
const NOBODY: readonly PresencePerson[] = [];

/**
 * ADR-S128 — La presencia de ESTA pestaña: qué tiene abierto y qué edita (lo
 * que se le cuenta al servidor) y quién más está ahí. Una sola para toda la
 * app; el socket se lo presta `useRealtime`. Sin tiempo real no hace nada: la
 * ficha funciona igual, sólo que no dice quién más está.
 */
export class PresenceClient {
    private socket: PresenceSocket | null = null;
    private readonly holds = new Map<symbol, { target: PresenceTarget; editing: readonly PresenceEdit[] }>();
    private readonly sent = new Map<string, { target: PresenceTarget; sign: string }>();
    private readonly people = new Map<string, readonly PresencePerson[]>();
    private readonly listeners = new Set<() => void>();
    private away = false;
    private flushTimer: ReturnType<typeof setTimeout> | undefined;
    private graceTimer: ReturnType<typeof setTimeout> | undefined;
    private hiddenTimer: ReturnType<typeof setTimeout> | undefined;
    private busyTimer: ReturnType<typeof setTimeout> | undefined;

    /** El socket entró a la empresa: se vuelve a decir todo lo abierto. */
    connect(socket: PresenceSocket): void {
        this.unlink();
        clearTimeout(this.graceTimer);
        this.socket = socket;
        socket.on(RT_EVENT_PRESENCE_STATE, this.onState);
        this.flush();
    }

    /** Se cortó (vuelve solo) o se cambió de empresa. */
    disconnect(): void {
        if (!this.socket) return;
        this.unlink();
        clearTimeout(this.graceTimer);
        this.graceTimer = setTimeout(() => this.clearPeople(), GRACE_MS);
    }

    hold(target: PresenceTarget): PresenceHold {
        const id = Symbol('presencia');
        this.holds.set(id, { target, editing: [] });
        this.schedule();
        return {
            edit: (editing) => {
                if (!this.holds.has(id)) return;
                this.holds.set(id, { target, editing });
                this.schedule();
            },
            release: () => {
                if (this.holds.delete(id)) this.schedule();
            },
        };
    }

    peopleAt(key: string): readonly PresencePerson[] {
        return this.people.get(key) ?? NOBODY;
    }

    subscribe = (fn: () => void): (() => void) => {
        this.listeners.add(fn);
        return () => void this.listeners.delete(fn);
    };

    /** La pestaña se ocultó o volvió a verse. */
    setHidden(hidden: boolean): void {
        clearTimeout(this.hiddenTimer);
        if (hidden) {
            this.hiddenTimer = setTimeout(() => {
                this.away = true;
                this.flush();
            }, PRESENCE_HIDDEN_MS);
        } else if (this.away) {
            this.away = false;
            this.flush();
        }
    }

    private unlink(): void {
        this.socket?.off(RT_EVENT_PRESENCE_STATE, this.onState);
        this.socket = null;
        this.sent.clear();
        clearTimeout(this.busyTimer);
    }

    private schedule(): void {
        clearTimeout(this.flushTimer);
        this.flushTimer = setTimeout(() => this.flush(), FLUSH_MS);
    }

    /** Manda sólo la diferencia entre lo que hay abierto y lo que ya se dijo. */
    private flush(): void {
        clearTimeout(this.flushTimer);
        const socket = this.socket;
        if (!socket) return;
        const want = this.wanted();
        for (const [key, { target }] of [...this.sent]) {
            if (want.has(key)) continue;
            this.sent.delete(key);
            socket.emit(RT_EVENT_PRESENCE_LEAVE, { target });
            this.setPeople(key, NOBODY);
        }
        for (const [key, { target, editing }] of want) {
            const sign = JSON.stringify(editing);
            if (this.sent.get(key)?.sign === sign) continue;
            const mine = { target, sign };
            this.sent.set(key, mine);
            socket.emit(RT_EVENT_PRESENCE_ENTER, { target, editing }, (res) => {
                // Ya se mandó otra cosa después: vale la respuesta de esa.
                if (this.socket !== socket || this.sent.get(key) !== mine) return;
                const ack = presenceAckSchema.safeParse(res);
                if (ack.success && ack.data.ok) this.setPeople(key, ack.data.people ?? NOBODY);
                else if (ack.success && ack.data.busy) this.retryLater(key);
                else this.setPeople(key, NOBODY); // sin permiso: no se insiste
            });
        }
    }

    private wanted(): Map<string, { target: PresenceTarget; editing: PresenceEdit[] }> {
        const out = new Map<string, { target: PresenceTarget; editing: PresenceEdit[] }>();
        if (this.away) return out;
        for (const { target, editing } of this.holds.values()) {
            const key = presenceKey(target);
            const all = [...new Set([...(out.get(key)?.editing ?? []), ...editing])];
            all.sort((a, b) => String(a).localeCompare(String(b)));
            // La descripción (y el contenido) van siempre, aunque haya muchos campos.
            const words = all.filter((e) => typeof e === 'string');
            out.set(key, { target, editing: [...words, ...all.filter((e) => typeof e === 'number')].slice(0, PRESENCE_MAX_EDITS) });
        }
        return out;
    }

    private retryLater(key: string): void {
        // Queda anotado (al cerrarlo hay que avisar), pero para mandarse otra vez.
        const last = this.sent.get(key);
        if (last) this.sent.set(key, { ...last, sign: '' });
        clearTimeout(this.busyTimer);
        this.busyTimer = setTimeout(() => this.flush(), BUSY_RETRY_MS);
    }

    private readonly onState = (raw: unknown): void => {
        const parsed = presenceStateSchema.safeParse(raw);
        // Un aviso que venía en camino de algo que ya se cerró.
        if (parsed.success && this.sent.has(parsed.data.key)) this.setPeople(parsed.data.key, parsed.data.people);
    };

    private setPeople(key: string, people: readonly PresencePerson[]): void {
        // Lo mismo de antes conserva su referencia (no redibuja nada).
        if (JSON.stringify(this.peopleAt(key)) === JSON.stringify(people)) return;
        if (people.length === 0) this.people.delete(key);
        else this.people.set(key, people);
        for (const fn of this.listeners) fn();
    }

    private clearPeople(): void {
        if (this.people.size === 0) return;
        this.people.clear();
        for (const fn of this.listeners) fn();
    }
}

export const presence = new PresenceClient();
