import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appFetch, failureOf, failureText, NetworkError, onTransport, pendingWrites, readJson, setSessionGate, timeoutFor } from './http';

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setSessionGate(null);
});

/** Un `fetch` que no contesta nunca (sólo termina si lo abortan). */
const hang = (_url: string, init: RequestInit): Promise<Response> =>
    new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));

describe('appFetch', () => {
    it('sin internet dice qué pasa, y sigue siendo un TypeError (lo que reconocen los reintentos)', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        const events: string[] = [];
        const off = onTransport((e) => events.push(e));
        const err = await appFetch('/api/v1/lists').catch((e: unknown) => e);
        off();
        expect(err).toBeInstanceOf(NetworkError);
        expect(err).toBeInstanceOf(TypeError);
        expect((err as Error).message).toMatch(/No hay conexión con el servidor/);
        expect(events).toEqual(['unreachable']);
    });

    it('un pedido colgado termina: la lectura a los 90 s, guardar un registro a los 60 s', async () => {
        fetchMock.mockImplementation(hang);
        const read = appFetch('/api/v1/lists').catch((e: Error) => e);
        const write = appFetch('/api/v1/lists/3/records/9', { method: 'PATCH' }).catch((e: Error) => e);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(((await write) as Error).message).toMatch(/revisa si el cambio quedó guardado/);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(((await read) as Error).message).toMatch(/tardó demasiado/);
    });

    it('lo que tarda minutos no se corta', () => {
        for (const url of [
            '/api/v1/ai/chat',
            '/api/v1/lists/3/files',
            '/api/v1/lists/3/export?format=xlsx',
            '/api/v1/lists/3/import/run',
            '/api/v1/airtable-import/5/apply',
            '/api/v1/lists/3/documents/preview',
            '/api/v1/system/backups',
            '/api/v1/lists/3/records/bulk-edit',
            '/api/v1/dashboards/4/pdf',
        ]) {
            expect(timeoutFor('POST', url), url).toBeNull();
        }
        expect(timeoutFor('GET', '/api/v1/lists/3/records?page=1')).toBe(90_000);
        expect(timeoutFor('PATCH', '/api/v1/lists/3/records/9')).toBe(60_000);
        expect(timeoutFor('PATCH', '/api/v1/lists/3')).toBe(180_000);
    });

    it('si lo cancela quien lo pidió, no se disfraza de error de red', async () => {
        fetchMock.mockImplementation(hang);
        const ctl = new AbortController();
        const events: string[] = [];
        const off = onTransport((e) => events.push(e));
        const p = appFetch('/api/v1/search?q=a', { signal: ctl.signal }).catch((e: unknown) => e);
        ctl.abort();
        const err = (await p) as DOMException;
        off();
        expect(err.name).toBe('AbortError');
        expect(events).toEqual([]);
    });

    it('429: una lectura espera lo que dice Retry-After y se repite sola', async () => {
        fetchMock.mockResolvedValueOnce(json(429, {}, { 'Retry-After': '7' })).mockResolvedValueOnce(json(200, { ok: true }));
        const p = appFetch('/api/v1/lists');
        await vi.advanceTimersByTimeAsync(6900);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(2200);
        expect((await p).status).toBe(200);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('429: una escritura no se repite sola, ni la pregunta de sesión', async () => {
        fetchMock.mockImplementation(() => Promise.resolve(json(429, {}, { 'Retry-After': '1' })));
        expect((await appFetch('/api/v1/lists', { method: 'POST' })).status).toBe(429);
        expect((await appFetch('/api/v1/auth/me')).status).toBe(429);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('401 con la app abierta: espera a que vuelvan a entrar y repite el pedido (lo escrito no se pierde)', async () => {
        fetchMock.mockResolvedValueOnce(json(401)).mockResolvedValueOnce(json(200, { data: 1 }));
        let enter: (again: boolean) => void = () => undefined;
        setSessionGate(() => new Promise((r) => (enter = r)));
        const p = appFetch('/api/v1/lists/3/records/9', { method: 'PATCH', body: '{"a":1}' });
        await vi.advanceTimersByTimeAsync(0);
        expect(pendingWrites()).toBe(1);
        enter(true);
        expect((await p).status).toBe(200);
        expect(fetchMock.mock.calls[1]![1]).toMatchObject({ method: 'PATCH', body: '{"a":1}' });
        expect(pendingWrites()).toBe(0);
    });

    it('401 y no quiso entrar: el pedido falla como siempre', async () => {
        fetchMock.mockResolvedValue(json(401));
        setSessionGate(() => Promise.resolve(false));
        expect((await appFetch('/api/v1/lists')).status).toBe(401);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('failureText', () => {
    it('lo que explicó el servidor manda; lo técnico se traduce', async () => {
        expect(failureText(422, { message: 'El NIT ya existe.' })).toBe('El NIT ya existe.');
        expect(failureText(500, { message: 'Error interno' })).toMatch(/Algo falló en el servidor/);
        expect(failureText(502, null)).toMatch(/se está actualizando/);
        expect(failureText(413, { message: 'Request body is too large' })).toMatch(/demasiado grande/);
        expect(failureText(401, { message: 'Sesión inválida o expirada' })).toMatch(/Vuelve a entrar/);
        expect((await failureOf(new Response('<html>Bad gateway</html>', { status: 502 }))).message).toMatch(/se está actualizando/);
        for (const status of [400, 401, 403, 404, 413, 429, 500, 502]) expect(failureText(status, null)).not.toMatch(/HTTP|\d{3}/);
    });

    it('un cuerpo que se corta a mitad es un fallo de conexión, no «vacío»', async () => {
        const cut = { text: () => Promise.reject(new TypeError('network error')) } as unknown as Response;
        await expect(readJson(cut)).rejects.toBeInstanceOf(NetworkError);
        expect(await readJson(new Response('<html>'))).toBeNull();
    });
});
