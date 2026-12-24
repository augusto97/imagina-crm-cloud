import type { ThemeMode } from '@imagina-base/shared';
import { useSyncExternalStore } from 'react';

/**
 * v0.1.112 — Tema claro / oscuro de la app.
 *
 * Los tokens del tema (`--imcrm-*`) ya tenían su bloque dark en `globals.css`
 * (`[data-imcrm-theme="dark"]`, el mismo selector que usa `darkMode` de
 * Tailwind) — lo que faltaba era ALGUIEN que lo activara. Este módulo es esa
 * pieza: guarda la preferencia del usuario, la resuelve contra el sistema y
 * pinta el atributo en `<html>`.
 *
 * Por qué en `documentElement` y no en `#root`: Radix (Dialog/Popover/Sheet)
 * portalea su contenido como hijo directo de `<body>`, fuera del árbol de la
 * app. Con el atributo en `<html>` el tema alcanza también a los flotantes.
 *
 * El primer pintado lo hace el script inline de `cloud/index.html` (evita el
 * flash blanco antes de que monte React); este módulo re-aplica al hidratar y
 * ante cada cambio.
 *
 * v0.1.529 — La elección se guarda en la CUENTA y vale en todos sus
 * dispositivos; este navegador conserva una copia para pintar sin esperar al
 * servidor. Quien quiera otra cosa en un equipo (oscuro en el portátil, claro
 * en la oficina) marca «Sólo en este dispositivo».
 */

export type { ThemeMode };
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'imcrm:theme';
export const THEME_ATTR = 'data-imcrm-theme';
/** Con '1', este dispositivo tiene su propio tema y no sigue al de la cuenta. */
export const THEME_DEVICE_KEY = 'imcrm:theme-device';

/** Valor guardado → modo válido (cualquier basura cae en `system`). */
export function parseThemeMode(raw: string | null | undefined): ThemeMode {
    return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
}

/** Modo + preferencia del SO → el tema que se pinta. */
export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
    if (mode === 'system') return prefersDark ? 'dark' : 'light';
    return mode;
}

function systemPrefersDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readStoredMode(): ThemeMode {
    if (typeof window === 'undefined') return 'system';
    try {
        return parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
    } catch {
        return 'system';
    }
}

function readDeviceOnly(): boolean {
    if (typeof window === 'undefined') return false;
    try {
        return window.localStorage.getItem(THEME_DEVICE_KEY) === '1';
    } catch {
        return false;
    }
}

export interface ThemeState {
    mode: ThemeMode;
    resolved: ResolvedTheme;
    /** Este dispositivo no sigue al tema de la cuenta. */
    deviceOnly: boolean;
}

let state: ThemeState = (() => {
    const mode = readStoredMode();
    return { mode, resolved: resolveTheme(mode, systemPrefersDark()), deviceOnly: readDeviceOnly() };
})();

/** Guarda en la cuenta lo elegido (lo pone la app con la sesión abierta). */
let saveToAccount: ((mode: ThemeMode) => void) | null = null;
/** De quién se tomó ya el tema: se adopta una vez por carga, no en cada consulta. */
let adoptedFor: number | null = null;

const listeners = new Set<() => void>();

/** Pinta (o quita) el atributo del tema en `<html>`. */
function paint(resolved: ResolvedTheme): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (resolved === 'dark') root.setAttribute(THEME_ATTR, 'dark');
    else root.removeAttribute(THEME_ATTR);
}

function commit(next: ThemeState): void {
    if (next.mode === state.mode && next.resolved === state.resolved && next.deviceOnly === state.deviceOnly) return;
    state = next;
    paint(state.resolved);
    for (const fn of listeners) fn();
}

export function getThemeState(): ThemeState {
    return state;
}

/** Lo deja en este navegador y re-pinta (sin tocar la cuenta). */
function applyMode(mode: ThemeMode): void {
    if (typeof window !== 'undefined') {
        try {
            // `system` es el default: se BORRA la clave en vez de guardarla,
            // así una cuenta nueva en el mismo navegador arranca por el SO.
            if (mode === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
            else window.localStorage.setItem(THEME_STORAGE_KEY, mode);
        } catch {
            // modo incógnito / storage bloqueado: el cambio vale para la sesión
        }
    }
    commit({ ...state, mode, resolved: resolveTheme(mode, systemPrefersDark()) });
}

/** Cambia el modo: re-pinta al instante y lo guarda en la cuenta. */
export function setThemeMode(mode: ThemeMode): void {
    applyMode(mode);
    if (!state.deviceOnly) saveToAccount?.(mode);
}

/** Con quién guardar (`null` al cerrar la sesión o mirando como otra persona). */
export function bindThemeAccount(save: ((mode: ThemeMode) => void) | null): void {
    saveToAccount = save;
}

/**
 * Al abrir la sesión: este dispositivo toma el tema de la cuenta. Sin tema en
 * la cuenta (nunca eligió) o con «Sólo en este dispositivo», sigue con el suyo.
 */
export function adoptAccountTheme(userId: number, theme: ThemeMode | null | undefined): void {
    if (adoptedFor === userId) return;
    adoptedFor = userId;
    if (theme && !state.deviceOnly) applyMode(theme);
}

/** «Sólo en este dispositivo». Al quitarlo, lo que se ve pasa a ser el tema de la cuenta. */
export function setThemeDeviceOnly(only: boolean): void {
    try {
        if (only) window.localStorage.setItem(THEME_DEVICE_KEY, '1');
        else window.localStorage.removeItem(THEME_DEVICE_KEY);
    } catch {
        // storage bloqueado: vale para la sesión
    }
    commit({ ...state, deviceOnly: only });
    if (!only) saveToAccount?.(state.mode);
}

/** Atajo del botón del topbar: claro ⇄ oscuro (desde `system`, invierte lo visible). */
export function toggleTheme(): void {
    setThemeMode(state.resolved === 'dark' ? 'light' : 'dark');
}

function subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => listeners.delete(cb);
}

/**
 * Arranque: re-pinta según lo guardado y sigue los cambios del SO mientras el
 * modo sea `system`. Idempotente — lo llama el entrypoint del admin.
 */
export function initTheme(): void {
    paint(state.resolved);
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => {
        if (state.mode !== 'system') return;
        commit({ ...state, resolved: resolveTheme('system', mq.matches) });
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
    // Otra pestaña lo cambió: ésta la sigue.
    window.addEventListener('storage', (e) => {
        if (e.key !== THEME_STORAGE_KEY && e.key !== THEME_DEVICE_KEY) return;
        const mode = readStoredMode();
        commit({ mode, resolved: resolveTheme(mode, systemPrefersDark()), deviceOnly: readDeviceOnly() });
    });
}

/** Estado del tema para los componentes (topbar, panel de Apariencia). */
export function useTheme(): ThemeState & { setMode: (m: ThemeMode) => void; toggle: () => void; setDeviceOnly: (v: boolean) => void } {
    const snapshot = useSyncExternalStore(subscribe, getThemeState, getThemeState);
    return { ...snapshot, setMode: setThemeMode, toggle: toggleTheme, setDeviceOnly: setThemeDeviceOnly };
}
