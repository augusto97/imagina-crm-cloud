import { ConflictException } from '@nestjs/common';

/**
 * Un envío público que se REINTENTA no se guarda dos veces.
 *
 * En el celular con mala señal la respuesta llega al servidor y la confirmación
 * se pierde: la persona ve «No hay conexión», vuelve a tocar «Enviar» y quedaban
 * dos registros (o dos pedidos; en la agenda, «ese horario ya está ocupado»…
 * por ella misma). La página manda una clave por envío (`send_id`, al azar) y
 * el que llega repetido recibe el MISMO resultado del primero.
 *
 *  - Si el primero falló, la clave se suelta: reintentar funciona como siempre.
 *  - Si el primero todavía corre, el segundo espera; si demora, 409 (y no se
 *    guarda de nuevo).
 *  - Sin clave (una página abierta de antes) o con Redis caído, corre como
 *    siempre: no se pierde ningún envío por esto.
 */
export interface OnceRedis {
    get(key: string): Promise<string | null>;
    del(key: string): Promise<unknown>;
    set(key: string, value: string, ex: 'EX', seconds: number, nx?: 'NX'): Promise<string | null>;
}

/** Cuánto se recuerda un envío que salió bien. */
const DONE_TTL_S = 30 * 60;
/** Cuánto se guarda el turno mientras se procesa (por si el proceso se corta). */
const PENDING_TTL_S = 90;
const PENDING = '-';

export function submitOnceKey(kind: 'form' | 'shop' | 'booking', id: number, sendId: string | undefined | null): string | null {
    return sendId ? `once:${kind}:${id}:${sendId}` : null;
}

export async function submitOnce<T>(
    redis: OnceRedis | null | undefined,
    key: string | null,
    run: () => Promise<T>,
    opts: { waitMs?: number; stepMs?: number } = {},
): Promise<T> {
    if (!redis || !key) return run();
    const deadline = Date.now() + (opts.waitMs ?? 12_000);
    for (;;) {
        let seen: string | null;
        try {
            if ((await redis.set(key, PENDING, 'EX', PENDING_TTL_S, 'NX')) === 'OK') break;
            seen = await redis.get(key);
        } catch {
            return run();
        }
        if (seen !== null && seen !== PENDING) return (JSON.parse(seen) as { r: T }).r;
        if (Date.now() >= deadline) {
            throw new ConflictException({
                code: 'submit_in_progress',
                message: 'Estamos recibiendo tu envío. Espera unos segundos y vuelve a intentar: no se va a repetir.',
                data: { status: 409 },
            });
        }
        await new Promise((r) => setTimeout(r, opts.stepMs ?? 250));
    }
    let result: T;
    try {
        result = await run();
    } catch (err) {
        await redis.del(key).catch(() => undefined);
        throw err;
    }
    await redis.set(key, JSON.stringify({ r: result ?? null }), 'EX', DONE_TTL_S).catch(() => undefined);
    return result;
}
