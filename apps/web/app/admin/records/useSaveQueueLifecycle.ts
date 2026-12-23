import { useEffect, useRef } from 'react';

import { useToast, type ToastAction } from '@/components/ui/toast';
import { __ } from '@/lib/i18n';

import { OfflineSaveError, type SaveQueue } from './saveQueue';

/** El motivo de un guardado fallido, en palabras de la persona. */
export function saveErrorText(err: unknown): string {
    if (err instanceof OfflineSaveError) return __('Sin conexión a internet. Se guarda solo cuando vuelva.');
    // `fetch` sin red lanza un TypeError con un texto en inglés del navegador.
    if (err instanceof TypeError) return __('No hay conexión con el servidor.');
    return err instanceof Error && err.message !== '' ? err.message : __('Vuelve a intentarlo en un momento.');
}

export function browserOnline(): boolean {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * v0.1.525 — Lo que toda cola de autoguardado de la ficha hace con el mundo:
 * reintenta cuando vuelve la conexión y, si la ficha se cierra con algo sin
 * mandar, lo manda igual; si ni así se pudo, deja un aviso que NO se va solo,
 * con «Reintentar».
 */
export function useSaveQueueLifecycle<T>(
    queue: SaveQueue<T>,
    enabled: boolean,
    detached: { title: () => string; reason: () => string; action?: () => ToastAction | null },
): void {
    const toast = useToast();
    const toastRef = useRef(toast);
    toastRef.current = toast;
    const detachedRef = useRef(detached);
    detachedRef.current = detached;

    useEffect(() => {
        if (!enabled) return;
        const onOnline = (): void => {
            if (queue.state === 'unsaved') void queue.flush();
        };
        window.addEventListener('online', onOnline);
        const finish = async (): Promise<void> => {
            if (await queue.settle()) return;
            const texts = detachedRef.current;
            toastRef.current.show({
                variant: 'error',
                duration: 0,
                title: texts.title(),
                description: texts.reason(),
                action: texts.action?.() ?? { label: __('Reintentar'), onClick: () => void queue.retry().then((ok) => (ok ? undefined : finish())) },
            });
        };
        return () => {
            window.removeEventListener('online', onOnline);
            if (queue.unsaved !== null) void finish();
        };
    }, [queue, enabled]);
}
