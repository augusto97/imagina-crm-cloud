import { useMemo, useSyncExternalStore } from 'react';

import type { Camera } from './layout';

/**
 * La cámara del lienzo fuera del estado de React: mover o acercar sólo cambia el
 * `transform` del mundo. Lo que depende de ella (el %, el mapa pequeño, el menú
 * de pasos) se suscribe aparte; las tarjetas no se vuelven a dibujar.
 */
export interface CameraStore {
    get: () => Camera;
    set: (c: Camera) => void;
    subscribe: (fn: () => void) => () => void;
}

export function useCameraStore(): CameraStore {
    return useMemo(() => {
        let cam: Camera = { x: 0, y: 0, z: 1 };
        const subs = new Set<() => void>();
        return {
            get: () => cam,
            set: (c) => {
                if (c === cam) return;
                cam = c;
                for (const fn of subs) fn();
            },
            subscribe: (fn) => {
                subs.add(fn);
                return () => subs.delete(fn);
            },
        };
    }, []);
}

export function useCamera(store: CameraStore): Camera {
    return useSyncExternalStore(store.subscribe, store.get, store.get);
}
