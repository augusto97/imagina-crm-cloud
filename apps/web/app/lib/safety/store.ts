import { create } from 'zustand';

/**
 * v0.1.525 — Cómo está la app con el servidor. Lo llenan `watchConnection` y
 * `watchSession`; lo dibujan `ConnectionBar` y la ventana «Vuelve a entrar».
 */
export type Connection =
    | 'ok'
    /** El equipo no tiene internet. */
    | 'offline'
    /** Hay internet, pero el servidor no contesta (se actualiza, se cayó). */
    | 'unreachable'
    /** El servidor pidió esperar (429). */
    | 'busy'
    /** Volvió: se dice unos segundos y se va. */
    | 'recovered';

interface SafetyState {
    connection: Connection;
    /** Cambios en pausa: salen solos cuando vuelva internet. */
    waiting: number;
    /** La sesión se cerró: `ask` muestra la ventana; `later`, sólo la barra. */
    session: 'ok' | 'ask' | 'later';
}

export const useSafety = create<SafetyState>()(() => ({ connection: 'ok', waiting: 0, session: 'ok' }));

/** Al volver a entrar (misma persona): para lo que no pasa por HTTP, como el tiempo real. */
export const SESSION_RENEWED = 'imcrm:session-renewed';
