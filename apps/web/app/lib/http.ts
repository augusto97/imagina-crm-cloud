import { __ } from '@/lib/i18n';

/**
 * v0.1.525 — La salida al servidor, en un solo lugar: tiempo límite, esperar y
 * repetir las lecturas cuando el servidor pide calma, y decir qué pasó con
 * palabras. Lo usan `lib/api.ts`, `lib/cloud/client.ts` y las subidas y
 * descargas sueltas. Antes cada uno mostraba lo que le daba el navegador
 * («Failed to fetch», «HTTP 502») y un pedido colgado no terminaba nunca.
 *
 * Va en el arranque de la app (también en la pantalla de entrar): corto. Lo que
 * se hace CON estos avisos (barra de conexión, «vuelve a entrar») vive en el
 * código de la app y se engancha con `onTransport`.
 */

/** Sin respuesta del servidor. Extiende `TypeError`: es lo que lanza `fetch`, y así lo reconoce `isTransientError`. */
export class NetworkError extends TypeError {
    override readonly name = 'NetworkError';
}

export type TransportEvent =
    /** No hubo respuesta (o contestó el proxy: 502, 503, 504). */
    | 'unreachable'
    /** Un pedido lleva rato esperando. */
    | 'slow'
    /** 429: `seconds` que pidió esperar el servidor. */
    | 'busy';

type Listener = (event: TransportEvent, seconds: number) => void;
const listeners = new Set<Listener>();
let writes = 0;

export function onTransport(fn: Listener): () => void {
    listeners.add(fn);
    return () => void listeners.delete(fn);
}

/**
 * Qué hacer ante un 401 mientras hay una sesión en pantalla. Devuelve `true` si
 * la persona volvió a entrar: el pedido se repite (el servidor lo rechazó antes
 * de hacer nada) y quien lo hizo ni se entera. Sin esto, guardar con la sesión
 * vencida fallaba y lo escrito quedaba en el aire.
 */
type SessionGate = (url: string, method: string) => Promise<boolean>;
let gate: SessionGate | null = null;
export const setSessionGate = (fn: SessionGate | null): void => void (gate = fn);

/** Escrituras que salieron y todavía no tienen respuesta. */
export const pendingWrites = (): number => writes;

const emit = (event: TransportEvent, seconds = 0): void => listeners.forEach((fn) => fn(event, seconds));

/**
 * Lo que puede tardar minutos de verdad (o llega de a poco): sin tiempo límite.
 * Archivos, exportar e importar, PDF, IA, copias, sincronizaciones, cambios en
 * bloque y pruebas contra otros sistemas.
 */
const LONG_RUNNING =
    /\/(ai|files|media|exports?|imports?|[a-z]+-import|labels|documents|signatures|connections|integrations|system|platform|recovery|onboarding|proposals|duplicates|bulk[\w-]*|store-bulk|helpdesk|whatsapp|sms|shops|subscriptions?|collections?|convert|recalculate)([/?]|$)|[/-](pdf|xlsx|csv|ai|draft|sync|bulk|upload|download|test)([/?.]|$)/;
/** Guardar un registro o un comentario es cosa de segundos. */
const QUICK_WRITE = /\/lists\/[^/]+\/records(\/\d+(\/comments(\/\d+)?)?)?(\?|$)/;

/** Tiempo límite de un pedido (ms), o null si no lleva. */
export function timeoutFor(method: string | undefined, url: string): number | null {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    if (LONG_RUNNING.test(path)) return null;
    if (method === undefined || method === 'GET') return 90_000;
    return QUICK_WRITE.test(path) ? 60_000 : 180_000;
}

const SLOW_MS = 12_000;

/**
 * `fetch` de la app. Lanza `NetworkError` con un mensaje para mostrar; un
 * pedido cancelado por quien lo hizo (`init.signal`) sigue lanzando lo suyo.
 */
export async function appFetch(url: string, init: RequestInit = {}, timeoutMs: number | null = timeoutFor(init.method, url)): Promise<Response> {
    const method = init.method ?? 'GET';
    const read = method === 'GET';
    if (!read) writes += 1;
    try {
        for (let attempt = 0; ; ) {
            const res = await send(url, init, timeoutMs, read);
            if (res.status >= 502 && res.status <= 504) emit('unreachable');
            if (res.status === 401 && gate !== null && (await orAborted(gate(url, method), init.signal))) continue;
            if (res.status !== 429) return res;
            // El servidor pidió calma: una LECTURA se repite sola cuando él dijo.
            // Una escritura no (la decide la persona), y «¿quién soy?» tampoco: esa
            // pantalla ya avisa y reintenta por su cuenta.
            const seconds = Math.min(60, Math.max(1, Number(res.headers.get('Retry-After')) || 5));
            emit('busy', seconds);
            if (!read || attempt >= 2 || /\/me$/.test(url)) return res;
            attempt += 1;
            // Con un poco de azar: si se frenó a todos a la vez, que no vuelvan todos juntos.
            await orAborted(new Promise((done) => setTimeout(done, seconds * 1000 + Math.random() * 2000)), init.signal);
        }
    } finally {
        if (!read) writes -= 1;
    }
}

/** Espera algo, o lanza si quien hizo el pedido lo cancela mientras tanto. */
function orAborted<T>(task: Promise<T>, signal: AbortSignal | null | undefined): Promise<T> {
    if (!signal) return task;
    return new Promise((resolve, reject) => {
        const stop = (): void => reject(signal.reason);
        if (signal.aborted) return stop();
        signal.addEventListener('abort', stop, { once: true });
        task.then(resolve, reject);
    });
}

async function send(url: string, init: RequestInit, timeoutMs: number | null, read: boolean): Promise<Response> {
    const ctl = new AbortController();
    const outer = init.signal;
    const relay = (): void => ctl.abort(outer?.reason);
    if (outer?.aborted) relay();
    else outer?.addEventListener('abort', relay, { once: true });
    const late = new NetworkError(
        read
            ? __('El servidor tardó demasiado en responder. Inténtalo de nuevo en un momento.')
            : __('El servidor tardó demasiado en responder. Antes de repetirlo, revisa si el cambio quedó guardado.'),
    );
    // No se apaga al llegar la respuesta: también corta un cuerpo que quedó a
    // medias. Abortar algo que ya terminó no hace nada.
    if (timeoutMs !== null) setTimeout(() => ctl.abort(late), timeoutMs);
    const slow = setTimeout(() => emit('slow'), SLOW_MS);
    try {
        return await fetch(url, { ...init, signal: ctl.signal });
    } catch (err) {
        if (outer?.aborted) throw err;
        if (ctl.signal.aborted) {
            emit('unreachable');
            throw late;
        }
        throw lost(err);
    } finally {
        clearTimeout(slow);
    }
}

function lost(err: unknown): unknown {
    if (!(err instanceof TypeError) || err instanceof NetworkError) return err;
    emit('unreachable');
    return new NetworkError(__('No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.'));
}

/** El JSON de una respuesta, o null si no lo es. Si la conexión se cortó a mitad, lanza (no es «vacío»). */
export async function readJson(res: Response): Promise<unknown> {
    let text: string;
    try {
        text = await res.text();
    } catch (err) {
        throw lost(err);
    }
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return null;
    }
}

/** Mensajes del servidor que sólo le dicen algo a quien lo programó. */
const TECHNICAL = /^(error interno|internal server error|bad gateway|request body is too large|request file too large|sesión requerida|sesión inválida o expirada|cannot (get|post|put|patch|delete) .*|https? ?\d*)$/i;

/**
 * Qué decirle a la persona ante una respuesta fallida. Si el servidor explicó
 * por qué, vale lo suyo; si no (un 502 del proxy llega como HTML), una frase
 * que se entiende y dice qué hacer.
 */
export function failureText(status: number, payload: unknown): string {
    const said = (payload as { message?: unknown } | null)?.message;
    if (typeof said === 'string' && said !== '' && !TECHNICAL.test(said)) return said;
    if (status === 401) return __('Tu sesión se cerró. Vuelve a entrar para seguir.');
    if (status === 403) return __('No tienes permiso para hacer esto.');
    if (status === 404) return __('Eso ya no existe o cambió de lugar. Recarga la página.');
    if (status === 413) return __('El archivo (o lo que intentas guardar) es demasiado grande.');
    if (status === 429) return __('Demasiados pedidos seguidos: espera un momento y vuelve a intentar.');
    if (status >= 502 && status <= 504) return __('El servidor se está actualizando: vuelve a intentar en un momento.');
    if (status >= 500) return __('Algo falló en el servidor y no se pudo completar. Inténtalo de nuevo en un momento.');
    return __('No se pudo completar. Recarga la página e inténtalo de nuevo.');
}

/** El error de una respuesta fallida, para `throw` (descargas y subidas sueltas). */
export async function failureOf(res: Response): Promise<Error> {
    return new Error(failureText(res.status, await readJson(res).catch(() => null)));
}
