/**
 * v0.1.525 — Cola de autoguardado de la ficha (los campos y la descripción).
 *
 * Antes cada autoguardado vaciaba lo pendiente ANTES de mandarlo y, si fallaba,
 * nadie lo reponía: lo escrito desaparecía con un «✓ Guardado» al lado. Aquí lo
 * que no se guardó vuelve a quedar pendiente (sin pisar lo que se siguió
 * escribiendo), se reintenta UNA vez sola tras una espera y, si tampoco sale,
 * queda «sin guardar» hasta que la persona reintente o decida descartarlo.
 *
 * Los envíos van de a uno: dos guardados a la vez podían llegar en desorden.
 */

/** `saving` incluye la pausa al escribir: mientras hay algo sin mandar no se dice «Guardado». */
export type SaveState = 'saved' | 'saving' | 'unsaved';

export interface SaveFailure<T> {
    /** Lo que sigue sin guardarse (`null` = nada: se canceló o se rechazó aparte). */
    keep: T | null;
    /** No es un fallo: lo que queda (si queda) se manda enseguida. */
    again?: boolean;
    /** Puede salir bien la segunda vez (red, 5xx): se reintenta solo una vez. */
    transient?: boolean;
    /** Nada se vuelve a mandar hasta `retry()` (la persona tiene que decidir algo). */
    block?: boolean;
}

export interface SaveQueueOptions<T> {
    /** Pausa al escribir antes de mandar. */
    delay: number;
    /** Espera antes del reintento solo. */
    retryDelay?: number;
    /** `newer` gana. */
    merge: (older: T, newer: T) => T;
    send: (work: T) => Promise<void>;
    onFailure: (err: unknown, work: T) => SaveFailure<T>;
    onState?: (state: SaveState) => void;
    /** `false` = nada se manda solo: espera a `flush()` (el botón «Guardar cambios»). */
    auto?: boolean;
    /** Sin conexión no se manda: una mutación en pausa no responde nunca. */
    isOnline?: () => boolean;
}

export const RETRY_DELAY_MS = 4000;

/** Se quiso guardar sin conexión: se reintenta solo cuando vuelve. */
export class OfflineSaveError extends Error {
    constructor() {
        super('offline');
        this.name = 'OfflineSaveError';
    }
}

/** ¿Puede salir distinto la segunda vez? (red caída, 408, 429 o un 5xx). */
export function isTransientError(err: unknown): boolean {
    const status = typeof err === 'object' && err !== null ? (err as { status?: unknown }).status : undefined;
    if (typeof status !== 'number') return true;
    return status === 408 || status === 429 || status >= 500 || status === 0;
}

export class SaveQueue<T> {
    private pending: T | null = null;
    private sending: T | null = null;
    private draining: Promise<void> | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private failed = false;
    private autoRetried = false;
    private blocked = false;
    /** Sube al descartar: la respuesta de un envío ya descartado no repone nada. */
    private epoch = 0;
    private lastState: SaveState = 'saved';

    constructor(private readonly opts: SaveQueueOptions<T>) {}

    get state(): SaveState {
        if (this.sending !== null) return 'saving';
        if (this.pending === null) return 'saved';
        return this.failed || this.blocked || this.opts.auto === false ? 'unsaved' : 'saving';
    }

    /** Lo que todavía no confirmó el servidor (lo que se está mandando + lo nuevo). */
    get unsaved(): T | null {
        if (this.sending === null) return this.pending;
        return this.pending === null ? this.sending : this.opts.merge(this.sending, this.pending);
    }

    /** Lo que se escribió después de lo que se está mandando. */
    get queued(): T | null {
        return this.pending;
    }

    get isSending(): boolean {
        return this.sending !== null;
    }

    push(work: T): void {
        this.pending = this.pending === null ? work : this.opts.merge(this.pending, work);
        // Un cambio nuevo es un intento nuevo: vuelve a tener su reintento.
        this.failed = false;
        this.autoRetried = false;
        if (!this.blocked) this.arm(this.opts.delay);
        this.emit();
    }

    /** Lo pendiente cambia sin que se mande nada (un campo que volvió a su valor, p. ej.). */
    replacePending(work: T | null): void {
        this.pending = work;
        if (work === null) {
            this.clearTimer();
            this.failed = false;
            this.blocked = false;
        }
        this.emit();
    }

    /** Manda ya lo pendiente. `true` = no queda nada sin guardar. */
    async flush(): Promise<boolean> {
        this.clearTimer();
        // Lo que ya está saliendo termina primero (y puede llevarse todo).
        if (this.draining !== null) await this.draining;
        if (this.pending !== null && !this.blocked) {
            this.draining ??= this.drain().finally(() => {
                this.draining = null;
            });
            await this.draining;
        }
        return this.unsaved === null;
    }

    /** Un solo recorrido a la vez: manda hasta que no queda nada o algo falla. */
    private async drain(): Promise<void> {
        const epoch = this.epoch;
        while (epoch === this.epoch && this.pending !== null && !this.blocked) {
            await this.run();
            if (this.failed) break;
        }
    }

    /** «Reintentar»: también destraba una cola detenida. */
    retry(): Promise<boolean> {
        this.blocked = false;
        this.autoRetried = false;
        return this.flush();
    }

    /** Como `flush`, dándole al fallo pasajero su segunda oportunidad (al salir de la ficha). */
    async settle(): Promise<boolean> {
        if (await this.flush()) return true;
        if (this.blocked || this.timer === null) return false;
        const epoch = this.epoch;
        await new Promise((r) => setTimeout(r, this.opts.retryDelay ?? RETRY_DELAY_MS));
        return epoch === this.epoch ? this.flush() : true;
    }

    /** La persona decidió no guardarlo. */
    discard(): void {
        this.epoch += 1;
        this.clearTimer();
        this.pending = null;
        this.sending = null;
        this.failed = false;
        this.blocked = false;
        this.emit();
    }

    private async run(): Promise<void> {
        const work = this.pending;
        if (work === null) return;
        const epoch = this.epoch;
        this.clearTimer();
        this.pending = null;
        this.sending = work;
        this.failed = false;
        this.emit();
        try {
            if (this.opts.isOnline && !this.opts.isOnline()) throw new OfflineSaveError();
            await this.opts.send(work);
            if (epoch !== this.epoch) return;
            this.sending = null;
            this.autoRetried = false;
        } catch (err) {
            if (epoch !== this.epoch) return;
            const out = this.opts.onFailure(err, work);
            this.sending = null;
            if (out.keep !== null) this.pending = this.pending === null ? out.keep : this.opts.merge(out.keep, this.pending);
            if (this.pending !== null && out.block) {
                this.blocked = true;
            } else if (this.pending !== null && !out.again) {
                this.failed = true;
                if (out.transient && !this.autoRetried) {
                    this.autoRetried = true;
                    this.arm(this.opts.retryDelay ?? RETRY_DELAY_MS);
                }
            }
        }
        this.emit();
    }

    private arm(ms: number): void {
        this.clearTimer();
        if (this.opts.auto === false) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            void this.flush();
        }, ms);
    }

    private clearTimer(): void {
        if (this.timer === null) return;
        clearTimeout(this.timer);
        this.timer = null;
    }

    private emit(): void {
        const next = this.state;
        if (next === this.lastState) return;
        this.lastState = next;
        this.opts.onState?.(next);
    }
}
