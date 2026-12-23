import type { Env } from '../config/env';

/** Las opciones de las cookies de sesión (la de la app y la del portal), en un solo lugar. */
export interface SessionCookieOptions {
    httpOnly: true;
    secure: boolean;
    sameSite: 'lax';
    path: '/';
    maxAge: number;
}

export function sessionCookieOptions(
    env: Pick<Env, 'COOKIE_SECURE' | 'NODE_ENV' | 'SESSION_TTL_SECONDS'>,
    maxAge: number = env.SESSION_TTL_SECONDS,
): SessionCookieOptions {
    return {
        httpOnly: true,
        // SEC-14: en producción la cookie de sesión SIEMPRE es Secure, aunque el
        // env no lo fuerce (evita fugarla por HTTP en claro).
        secure: env.COOKIE_SECURE || env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge,
    };
}
