import { setSessionGate } from '@/lib/http';
import { useSafety } from './store';

export interface SessionWatchOptions {
    /** Pregunta al servidor quién tiene la sesión abierta en este navegador. Lanza si no hay. */
    whoami: () => Promise<string>;
    /** Quién está en la pantalla. */
    current: () => string | null;
    /** La misma persona volvió a entrar. */
    onRenewed: () => void;
    /** Entró OTRA persona: nada de lo que hay en pantalla es suyo. */
    onOther: () => void;
}

export interface SessionWatch {
    /** Tras entrar (aquí o en otra pestaña): sigue donde estaba, o recarga si es otra persona. */
    resume: (who: string) => void;
    /** ¿Ya entró en otra pestaña? */
    recheck: () => Promise<void>;
    /** «Ahora no»: se cierra la ventana y queda la barra. */
    later: () => void;
    dispose: () => void;
}

/** «¿Quién soy?», entrar y salir: su 401 es la respuesta, no una sesión que se cerró a mitad. */
const ABOUT_SESSION = /\/(auth\/(log(in|out)(\/2fa)?|stop-impersonating)|portal\/(login|logout|consume))$/;
const WHOAMI = /\/(auth|portal)\/me$/;

/**
 * v0.1.525 — Ante un 401 con la app abierta: confirma que la sesión se cerró (un
 * código o una contraseña equivocados también dan 401), pide entrar de nuevo
 * ENCIMA de la pantalla y deja en espera los pedidos rechazados, que salen
 * solos al entrar. No se desmonta nada: lo escrito sigue ahí.
 */
export function watchSession(opts: SessionWatchOptions): SessionWatch {
    let checking: Promise<boolean> | null = null;
    let waiting: ((again: boolean) => void)[] = [];
    let healthyAt = 0;

    const settle = (again: boolean): void => {
        const all = waiting;
        waiting = [];
        for (const done of all) done(again);
    };

    /** ¿De verdad ya no hay sesión? Una sola pregunta aunque fallen diez pedidos a la vez. */
    const closed = (): Promise<boolean> => {
        if (useSafety.getState().session !== 'ok') return Promise.resolve(true);
        // Recién se comprobó que está abierta: ese 401 es por otra cosa.
        if (Date.now() - healthyAt < 3000) return Promise.resolve(false);
        checking ??= opts
            .whoami()
            .then(
                (who) => {
                    healthyAt = Date.now();
                    if (opts.current() !== null && who !== opts.current()) opts.onOther();
                    return false;
                },
                (err: unknown) => (err as { status?: unknown } | null)?.status === 401,
            )
            .finally(() => {
                checking = null;
            });
        return checking;
    };

    setSessionGate(async (url, method) => {
        const path = url.replace(/[?#].*$/, '');
        if (ABOUT_SESSION.test(path) || opts.current() === null) return false;
        const read = method === 'GET';
        if (read && WHOAMI.test(path)) {
            // No espera (quien pregunta «¿quién soy?» tiene su propia pantalla),
            // pero si no lo preguntamos nosotros, vale como aviso.
            if (checking === null) void closed().then((yes) => yes && ask(false));
            return false;
        }
        if (!(await closed())) return false;
        return ask(true, read);
    });

    const ask = (wait: boolean, read = true): Promise<boolean> => {
        const state = useSafety.getState().session;
        // Dijo «ahora no»: lo que se refresca solo no vuelve a interrumpir; un guardado, sí.
        if (state === 'later' && read) return Promise.resolve(false);
        if (state !== 'ask') useSafety.setState({ session: 'ask' });
        return wait ? new Promise((done) => waiting.push(done)) : Promise.resolve(false);
    };

    const resume = (who: string): void => {
        if (who !== opts.current()) {
            opts.onOther();
            return;
        }
        healthyAt = Date.now();
        useSafety.setState({ session: 'ok' });
        opts.onRenewed();
        settle(true);
    };

    const recheck = async (): Promise<void> => {
        if (useSafety.getState().session === 'ok' || checking !== null) return;
        try {
            resume(await opts.whoami());
        } catch (err) {
            const status = (err as { status?: unknown } | null)?.status;
            // Entró, pero esto que está abierto no es suyo (otra cuenta del portal).
            if (typeof status === 'number' && status >= 400 && status < 500 && status !== 401 && status !== 429) opts.onOther();
            // Si no: sigue sin sesión (o sin internet) y la ventana sigue ahí.
        }
    };

    const onFocus = (): void => {
        if (!document.hidden) void recheck();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return {
        resume,
        recheck,
        later: () => {
            useSafety.setState({ session: 'later' });
            settle(false);
        },
        dispose: () => {
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onFocus);
            setSessionGate(null);
            settle(false);
            useSafety.setState({ session: 'ok' });
        },
    };
}
