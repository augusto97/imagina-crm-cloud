import { describe, expect, it, vi } from 'vitest';
import { CloudApiError } from './client';
import { isTransientError, isUnavailableError, SESSION_QUERY_RETRY, withTransientRetry } from './transientRetry';

describe('withTransientRetry (v0.1.238)', () => {
    it('reintenta una vez ante un 5xx, un 502 del proxy o un fetch caído', async () => {
        for (const first of [
            new CloudApiError('Error interno', 500, 'internal_error'),
            new CloudApiError('Error de red', 502, 'network_error'),
            new TypeError('Failed to fetch'),
        ]) {
            const fn = vi.fn().mockRejectedValueOnce(first).mockResolvedValueOnce('ok');
            await expect(withTransientRetry(fn, 0)).resolves.toBe('ok');
            expect(fn).toHaveBeenCalledTimes(2);
        }
    });

    it('no reintenta credenciales malas ni el freno por intentos', async () => {
        for (const err of [
            new CloudApiError('Credenciales inválidas', 401, 'invalid_credentials'),
            new CloudApiError('Demasiados intentos', 429, 'too_many_attempts'),
            // 503 deliberado, con su mensaje: se muestra tal cual.
            new CloudApiError('Este servidor todavía no tiene un correo configurado', 503, 'mail_unavailable'),
        ]) {
            const fn = vi.fn().mockRejectedValue(err);
            await expect(withTransientRetry(fn, 0)).rejects.toBe(err);
            expect(fn).toHaveBeenCalledTimes(1);
        }
    });

    it('reintenta UNA sola vez: el segundo fallo llega al llamador', async () => {
        const err = new CloudApiError('Error interno', 500, 'internal_error');
        const fn = vi.fn().mockRejectedValue(err);
        await expect(withTransientRetry(fn, 0)).rejects.toBe(err);
        expect(fn).toHaveBeenCalledTimes(2);
        expect(isTransientError(err)).toBe(true);
        expect(isTransientError(new Error('otra cosa'))).toBe(false);
    });
});

describe('la consulta de la sesión', () => {
    const state = (error: unknown) => ({ state: { status: 'error', error } });

    it('un corte del servidor o el freno de pedidos NO es «no hay sesión»', () => {
        expect(isUnavailableError(new CloudApiError('x', 502, 'network_error'))).toBe(true);
        expect(isUnavailableError(new CloudApiError('x', 429, 'too_many_requests'))).toBe(true);
        expect(isUnavailableError(new TypeError('Failed to fetch'))).toBe(true);
        expect(isUnavailableError(new CloudApiError('x', 401, 'unauthorized'))).toBe(false);
        expect(isUnavailableError(new CloudApiError('x', 403, 'forbidden'))).toBe(false);
    });

    it('sigue reintentando sola mientras no hay respuesta, y para con un 401', () => {
        expect(SESSION_QUERY_RETRY.refetchInterval(state(new CloudApiError('x', 503, 'internal_error')))).toBe(5000);
        expect(SESSION_QUERY_RETRY.refetchInterval(state(new CloudApiError('x', 401, 'unauthorized')))).toBe(false);
        expect(SESSION_QUERY_RETRY.refetchInterval({ state: { status: 'success', error: null } })).toBe(false);
        expect(SESSION_QUERY_RETRY.retry(0, new CloudApiError('x', 401, 'unauthorized'))).toBe(false);
        expect(SESSION_QUERY_RETRY.retry(1, new TypeError('x'))).toBe(true);
        expect(SESSION_QUERY_RETRY.retry(2, new TypeError('x'))).toBe(false);
    });
});
