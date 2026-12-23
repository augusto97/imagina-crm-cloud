import { onlineManager, type Query, type QueryClient } from '@tanstack/react-query';

import { onTransport, pendingWrites } from '@/lib/http';
import { useSafety, type Connection } from './store';

/** Sonda propia: no pasa por `appFetch` (si no, su fallo se avisaría a sí mismo). */
export async function serverAnswers(): Promise<boolean> {
    try {
        const res = await fetch('/api/v1/health/live', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
        return res.status < 500;
    } catch {
        return false;
    }
}

/** Códigos genéricos: el servidor no explicó nada, así que repetir puede salir distinto. */
const GENERIC = new Set(['internal_error', 'network_error', 'error', 'imcrm_http_error']);

/** ¿El error es pasajero (red, reinicio, freno) y no una respuesta deliberada? */
export function isPassingError(error: unknown): boolean {
    if (error instanceof TypeError) return true;
    const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
    if (status === 429 || code === 'network_error') return true;
    return typeof status === 'number' && status >= 500 && (typeof code !== 'string' || GENERIC.has(code));
}

const PROBE_MS = [3000, 5000, 10_000, 20_000];
const RETRY_MS = [6000, 12_000, 25_000, 45_000, 60_000, 60_000];
/** Hasta un cuarto más, al azar: mil pestañas no vuelven en el mismo segundo. */
const jitter = (ms: number): number => ms * (1 + Math.random() / 4);

/**
 * v0.1.525 — Vigila la conexión y se pone al día sola:
 *  - sin internet, o el servidor no contesta → estado para la barra;
 *  - al volver, vuelve a pedir lo que había fallado;
 *  - una consulta a la vista que falló por algo pasajero se repite sola, cada
 *    vez más espaciada, sin que la persona tenga que recargar;
 *  - avisa antes de cerrar la pestaña si queda algo por guardar.
 */
export function watchConnection(qc: QueryClient, probe: () => Promise<boolean> = serverAnswers): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let probing = false;
    let tries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    let disposed = false;

    const now = (): Connection => useSafety.getState().connection;
    const later = (ms: number, fn: () => void): void => {
        clearTimeout(timer);
        timer = setTimeout(fn, ms);
    };
    const set = (connection: Connection): void => {
        if (now() !== connection) useSafety.setState({ connection });
    };

    const recover = (): void => {
        tries = 0;
        if (now() !== 'offline' && now() !== 'unreachable') return;
        set('recovered');
        later(4000, () => set('ok'));
        retryFailed();
    };
    const check = async (): Promise<void> => {
        if (probing || disposed || !onlineManager.isOnline()) return;
        probing = true;
        const ok = await probe();
        probing = false;
        if (disposed || !onlineManager.isOnline()) return;
        if (ok) return recover();
        set('unreachable');
        later(jitter(PROBE_MS[Math.min(tries, PROBE_MS.length - 1)]!), () => void check());
        tries += 1;
    };

    const failing = (q: Query): boolean => q.state.status === 'error' && q.isActive() && !q.isDisabled() && isPassingError(q.state.error);
    const retryFailed = (): void => {
        clearTimeout(retryTimer);
        retryTimer = undefined;
        void qc.refetchQueries({ predicate: failing }, { cancelRefetch: false });
    };
    const scheduleRetry = (): void => {
        if (retryTimer !== undefined || retries >= RETRY_MS.length || !onlineManager.isOnline()) return;
        retryTimer = setTimeout(() => {
            retryTimer = undefined;
            // Una pestaña en segundo plano no insiste; al volver a verse, sí.
            if (document.hidden) return;
            retries += 1;
            retryFailed();
        }, jitter(RETRY_MS[retries]!));
    };

    const offOnline = onlineManager.subscribe((online) => {
        if (online) return void check();
        clearTimeout(timer);
        set('offline');
    });
    const offTransport = onTransport((event, seconds) => {
        if (event === 'busy') {
            if (now() !== 'ok') return;
            set('busy');
            later(seconds * 1000 + 2000, () => now() === 'busy' && set('ok'));
        } else if (now() !== 'offline' && now() !== 'unreachable') {
            // Puede haber sido ESE pedido y no el servidor: se pregunta antes de avisar.
            void check();
        }
    });
    const offQueries = qc.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated') return;
        if (event.action.type === 'error' && isPassingError(event.action.error)) scheduleRetry();
        if (event.action.type === 'success' && retries > 0 && !qc.getQueryCache().getAll().some(failing)) retries = 0;
    });
    const offMutations = qc.getMutationCache().subscribe(() => {
        const waiting = qc.getMutationCache().getAll().filter((m) => m.state.isPaused && m.state.status === 'pending').length;
        if (waiting !== useSafety.getState().waiting) useSafety.setState({ waiting });
    });
    const onVisible = (): void => {
        if (document.hidden) return;
        if (now() === 'unreachable') void check();
        else if (qc.getQueryCache().getAll().some(failing)) retryFailed();
    };
    document.addEventListener('visibilitychange', onVisible);

    // Cerrar la pestaña con algo sin guardar: lo que espera internet, o un
    // guardado que salió y todavía no tiene respuesta.
    const onUnload = (e: BeforeUnloadEvent): void => {
        if (useSafety.getState().waiting === 0 && !(qc.isMutating() > 0 && pendingWrites() > 0)) return;
        e.preventDefault();
        e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);

    if (!onlineManager.isOnline() || navigator.onLine === false) {
        onlineManager.setOnline(false);
        set('offline');
    }

    return () => {
        disposed = true;
        clearTimeout(timer);
        clearTimeout(retryTimer);
        offOnline();
        offTransport();
        offQueries();
        offMutations();
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('beforeunload', onUnload);
        useSafety.setState({ connection: 'ok', waiting: 0 });
    };
}
