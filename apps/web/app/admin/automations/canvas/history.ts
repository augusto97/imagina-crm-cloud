/**
 * v0.1.522 — Deshacer y rehacer del editor: guarda TODO el estado del formulario
 * (nombre, disparador, pasos…). Escribir seguido en el mismo lugar cuenta como
 * un solo cambio (`key` igual y poco tiempo entre teclas).
 */
export interface History<T> {
    past: T[];
    present: T;
    future: T[];
    /** Qué se estaba editando y cuándo, para juntar lo que se escribe seguido. */
    key: string | null;
    at: number;
}

export const HISTORY_MAX = 60;
export const COALESCE_MS = 900;

export function startHistory<T>(present: T): History<T> {
    return { past: [], present, future: [], key: null, at: 0 };
}

export function pushHistory<T>(h: History<T>, next: T, key: string | null, now: number): History<T> {
    if (Object.is(next, h.present)) return h;
    if (key !== null && key === h.key && now - h.at <= COALESCE_MS && h.past.length > 0) return { ...h, present: next, future: [], at: now };
    return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: next, future: [], key, at: now };
}

/** Cambia el estado SIN que se pueda deshacer (lo que hizo el servidor, no la persona). */
export function replacePresent<T>(h: History<T>, next: T): History<T> {
    return { ...h, present: next };
}

export function undo<T>(h: History<T>): History<T> {
    const prev = h.past[h.past.length - 1];
    if (prev === undefined) return h;
    return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], key: null, at: 0 };
}

export function redo<T>(h: History<T>): History<T> {
    const next = h.future[0];
    if (next === undefined) return h;
    return { past: [...h.past, h.present], present: next, future: h.future.slice(1), key: null, at: 0 };
}

/** Aplica un cambio del servidor a TODO lo guardado (p. ej. el token nuevo del webhook). */
export function mapHistory<T>(h: History<T>, fn: (s: T) => T): History<T> {
    return { ...h, past: h.past.map(fn), present: fn(h.present), future: h.future.map(fn) };
}

export const canUndo = <T,>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T,>(h: History<T>): boolean => h.future.length > 0;
