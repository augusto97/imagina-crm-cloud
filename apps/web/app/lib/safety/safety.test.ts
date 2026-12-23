// @vitest-environment jsdom
import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appFetch } from '@/lib/http';
import { isPassingError, watchConnection } from './connectionWatch';
import { watchMutationErrors } from './mutationNotices';
import { watchSession, type SessionWatch } from './sessionWatch';
import { useSafety } from './store';

const res = (status: number): Response => new Response('{}', { status, headers: { 'Content-Type': 'application/json' } });
const failed = (status: number, message = 'x'): Error => Object.assign(new Error(message), { status });

beforeEach(() => {
    vi.useFakeTimers();
    onlineManager.setOnline(true);
    useSafety.setState({ connection: 'ok', waiting: 0, session: 'ok' });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    onlineManager.setOnline(true);
});

describe('watchSession', () => {
    let alive: boolean;
    let who: string;
    let whoami: ReturnType<typeof vi.fn>;
    let onOther: ReturnType<typeof vi.fn>;
    let onRenewed: ReturnType<typeof vi.fn>;
    let watch: SessionWatch;
    beforeEach(() => {
        alive = false;
        who = '7';
        whoami = vi.fn(() => (alive ? Promise.resolve(who) : Promise.reject(failed(401))));
        onOther = vi.fn();
        onRenewed = vi.fn();
        watch = watchSession({ whoami: whoami as () => Promise<string>, current: () => '7', onOther, onRenewed });
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(res(alive ? 200 : 401))));
    });
    afterEach(() => watch.dispose());

    it('diez pedidos rechazados: una sola pregunta, una ventana, y al entrar salen todos', async () => {
        const all = Promise.all(Array.from({ length: 10 }, (_, i) => appFetch(`/api/v1/x/${i}`, { method: i % 2 ? 'PATCH' : 'GET' })));
        await vi.advanceTimersByTimeAsync(0);
        expect(whoami).toHaveBeenCalledTimes(1);
        expect(useSafety.getState().session).toBe('ask');
        alive = true;
        watch.resume('7');
        expect((await all).map((r) => r.status)).toEqual(Array(10).fill(200));
        expect(onRenewed).toHaveBeenCalledTimes(1);
        expect(useSafety.getState().session).toBe('ok');
    });

    it('un 401 por otra cosa (un código equivocado) no abre la ventana', async () => {
        whoami.mockResolvedValue('7');
        expect((await appFetch('/api/v1/auth/2fa/disable', { method: 'POST' })).status).toBe(401);
        expect(useSafety.getState().session).toBe('ok');
    });

    it('entrar con la contraseña mal no espera a que «vuelva a entrar»', async () => {
        useSafety.setState({ session: 'ask' });
        expect((await appFetch('/api/v1/auth/login', { method: 'POST' })).status).toBe(401);
        expect((await appFetch('/api/v1/auth/login/2fa', { method: 'POST' })).status).toBe(401);
    });

    it('si entra otra persona, se recarga y nada de lo pendiente se envía a su nombre', async () => {
        const pending = vi.fn();
        void appFetch('/api/v1/x', { method: 'PATCH' }).then(pending);
        await vi.advanceTimersByTimeAsync(0);
        alive = true;
        watch.resume('8');
        await vi.advanceTimersByTimeAsync(0);
        expect(onOther).toHaveBeenCalledTimes(1);
        expect(onRenewed).not.toHaveBeenCalled();
        expect(pending).not.toHaveBeenCalled();
        expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    });

    it('entró en otra pestaña: al volver a esta, sigue solo', async () => {
        const p = appFetch('/api/v1/x');
        await vi.advanceTimersByTimeAsync(0);
        alive = true;
        window.dispatchEvent(new Event('focus'));
        expect((await p).status).toBe(200);
    });

    it('«Ahora no»: las lecturas fallan sin insistir; un guardado vuelve a pedirlo', async () => {
        const first = appFetch('/api/v1/x');
        await vi.advanceTimersByTimeAsync(0);
        watch.later();
        expect((await first).status).toBe(401);
        expect((await appFetch('/api/v1/y')).status).toBe(401);
        expect(useSafety.getState().session).toBe('later');
        void appFetch('/api/v1/y', { method: 'PATCH' });
        await vi.advanceTimersByTimeAsync(0);
        expect(useSafety.getState().session).toBe('ask');
    });
});

describe('watchConnection', () => {
    it('sin internet: cuenta lo que espera y lo dice; al volver, lo manda y avisa', async () => {
        const qc = new QueryClient();
        qc.mount();
        const off = watchConnection(qc, () => Promise.resolve(true));
        const save = vi.fn(() => Promise.resolve(1));
        onlineManager.setOnline(false);
        void qc.getMutationCache().build(qc, { mutationFn: save }).execute(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(useSafety.getState()).toMatchObject({ connection: 'offline', waiting: 1 });
        expect(save).not.toHaveBeenCalled();
        // Cerrar la pestaña ahora perdería el cambio.
        const ev = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);

        onlineManager.setOnline(true);
        await vi.advanceTimersByTimeAsync(10);
        expect(save).toHaveBeenCalledTimes(1);
        expect(useSafety.getState()).toMatchObject({ connection: 'recovered', waiting: 0 });
        const calm = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(calm);
        expect(calm.defaultPrevented).toBe(false);
        await vi.advanceTimersByTimeAsync(4100);
        expect(useSafety.getState().connection).toBe('ok');
        off();
        qc.unmount();
    });

    it('un pedido suelto que falla no asusta: sólo avisa si el servidor de verdad no contesta', async () => {
        const qc = new QueryClient();
        let up = true;
        const off = watchConnection(qc, () => Promise.resolve(up));
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
        await appFetch('/api/v1/x').catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(useSafety.getState().connection).toBe('ok');
        up = false;
        await appFetch('/api/v1/x').catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(useSafety.getState().connection).toBe('unreachable');
        up = true;
        await vi.advanceTimersByTimeAsync(4000);
        expect(useSafety.getState().connection).toBe('recovered');
        off();
    });

    it('una consulta a la vista que falló por algo pasajero se repite sola; una deliberada, no', async () => {
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const off = watchConnection(qc, () => Promise.resolve(true));
        const flaky = vi.fn().mockRejectedValueOnce(failed(502)).mockResolvedValue('filas');
        const gone = vi.fn().mockRejectedValue(failed(404));
        const a = new QueryObserver(qc, { queryKey: ['a'], queryFn: flaky }).subscribe(() => undefined);
        const b = new QueryObserver(qc, { queryKey: ['b'], queryFn: gone }).subscribe(() => undefined);
        await vi.advanceTimersByTimeAsync(8000);
        expect(qc.getQueryData(['a'])).toBe('filas');
        expect(gone).toHaveBeenCalledTimes(1);
        a();
        b();
        off();
    });

    it('reconoce lo pasajero', () => {
        expect(isPassingError(new TypeError('x'))).toBe(true);
        expect(isPassingError(failed(429))).toBe(true);
        expect(isPassingError(Object.assign(failed(503), { code: 'mail_unavailable' }))).toBe(false);
        expect(isPassingError(failed(403))).toBe(false);
    });
});

describe('watchMutationErrors', () => {
    const run = (qc: QueryClient, options: Record<string, unknown>, message = 'Sin permiso'): void =>
        void qc
            .getMutationCache()
            .build(qc, { mutationFn: () => Promise.reject(new Error(message)), ...options })
            .execute(undefined)
            .catch(() => undefined);

    it('avisa de lo que nadie muestra, con su título', async () => {
        const qc = new QueryClient();
        const notify = vi.fn();
        const off = watchMutationErrors(qc, notify);
        run(qc, {});
        run(qc, { meta: { errorNotice: 'No se pudo eliminar la vista' } });
        run(qc, { meta: { errorNotice: false } });
        await vi.advanceTimersByTimeAsync(300);
        expect(notify.mock.calls).toEqual([
            ['No se pudo completar', 'Sin permiso'],
            ['No se pudo eliminar la vista', 'Sin permiso'],
        ]);
        off();
    });

    it('sin avisos dobles: calla si la pantalla ya lo muestra (alerta, texto en rojo o el mensaje)', async () => {
        const qc = new QueryClient();
        const notify = vi.fn();
        const off = watchMutationErrors(qc, notify);
        for (const html of ['<p role="alert">Falló</p>', '<p class="imcrm-text-destructive">No se pudo</p>', '<p>Sin permiso</p>']) {
            document.body.innerHTML = '<p role="alert">Un error viejo de otra cosa</p>';
            run(qc, { onError: () => setTimeout(() => document.body.insertAdjacentHTML('beforeend', html), 20) });
            await vi.advanceTimersByTimeAsync(300);
        }
        expect(notify).not.toHaveBeenCalled();
        off();
    });

    it('un guardado automático avisa una vez, hasta que vuelva a salir bien', async () => {
        const qc = new QueryClient();
        const notify = vi.fn();
        const off = watchMutationErrors(qc, notify);
        const meta = { errorNotice: 'No se pudo guardar la vista', auto: true };
        for (let i = 0; i < 5; i += 1) {
            run(qc, { meta });
            await vi.advanceTimersByTimeAsync(20_000);
        }
        expect(notify).toHaveBeenCalledTimes(1);
        run(qc, { meta, mutationFn: () => Promise.resolve(1) });
        await vi.advanceTimersByTimeAsync(300);
        run(qc, { meta });
        await vi.advanceTimersByTimeAsync(300);
        expect(notify).toHaveBeenCalledTimes(2);
        off();
    });
});
