import { HttpException, HttpStatus } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * SEC-46 — Compuerta global de argon2.
 *
 * Cada `hash`/`verify` gasta ~64 MB de memoria y varios hilos del pool de
 * libuv a propósito (es lo que frena adivinar contraseñas). Sin tope, una
 * ráfaga de logins o registros —aunque todos fallen— ponía decenas de argon2
 * en paralelo: se acaba la memoria del proceso y el pool de hilos que también
 * usan el DNS, los archivos y la compresión, y la app entera deja de
 * responder. Con la compuerta corren como mucho `MAX_ACTIVE` a la vez; los
 * demás esperan en una fila corta, y si la fila está llena (o la espera se
 * alarga) se responde 503 «prueba en unos segundos» en vez de encolar sin fin.
 *
 * Por proceso (no en Redis): lo que se protege es la CPU y la memoria de ESTE
 * proceso. El freno por cuenta y por red (en Redis) sigue aparte.
 */
const MAX_ACTIVE = 3;
const MAX_QUEUE = 64;
const MAX_WAIT_MS = 10_000;

interface Waiter {
    resolve: () => void;
    reject: (err: unknown) => void;
    timer: NodeJS.Timeout;
}

let active = 0;
let calls = 0;
const queue: Waiter[] = [];

export function argonBusy(): HttpException {
    return new HttpException(
        {
            code: 'server_busy',
            message: 'Hay mucho tráfico, prueba en unos segundos.',
            data: { status: 503 },
        },
        HttpStatus.SERVICE_UNAVAILABLE,
    );
}

function acquire(): Promise<void> {
    if (active < MAX_ACTIVE) {
        active++;
        return Promise.resolve();
    }
    if (queue.length >= MAX_QUEUE) return Promise.reject(argonBusy());
    return new Promise<void>((resolve, reject) => {
        const waiter: Waiter = {
            resolve,
            reject,
            timer: setTimeout(() => {
                const i = queue.indexOf(waiter);
                if (i !== -1) queue.splice(i, 1);
                reject(argonBusy());
            }, MAX_WAIT_MS),
        };
        // No mantiene vivo el proceso por una espera.
        waiter.timer.unref?.();
        queue.push(waiter);
    });
}

function release(): void {
    const next = queue.shift();
    if (next) {
        // El lugar pasa directo al siguiente (`active` no cambia).
        clearTimeout(next.timer);
        next.resolve();
        return;
    }
    active = Math.max(0, active - 1);
}

async function gated<T>(fn: () => Promise<T>): Promise<T> {
    calls++;
    await acquire();
    try {
        return await fn();
    } finally {
        release();
    }
}

/** `argon2.hash` con la compuerta. */
export function hashPassword(password: string): Promise<string> {
    return gated(() => argon2.hash(password));
}

/** `argon2.verify` con la compuerta; un hash ilegible cuenta como contraseña mala. */
export function verifyPassword(hash: string, password: string): Promise<boolean> {
    return gated(() => argon2.verify(hash, password).catch(() => false));
}

/** Para los tests: cuántos argon2 corren, cuántos esperan y cuántos se pidieron en total. */
export function argonGateStats(): { active: number; queued: number; calls: number; maxActive: number; maxQueue: number } {
    return { active, queued: queue.length, calls, maxActive: MAX_ACTIVE, maxQueue: MAX_QUEUE };
}
