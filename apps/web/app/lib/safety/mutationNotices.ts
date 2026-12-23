import type { QueryClient } from '@tanstack/react-query';

import { __ } from '@/lib/i18n';
import { useSafety } from './store';

declare module '@tanstack/react-query' {
    interface Register {
        mutationMeta: {
            /**
             * v0.1.525 — Qué hacer si la acción falla y nadie lo muestra:
             *  - sin poner nada: «No se pudo completar» con el motivo;
             *  - un texto: ese título («No se pudo guardar la vista»);
             *  - `false`: nada (la pantalla ya lo muestra a su manera, o es algo
             *    de fondo que a la persona no le cambia nada).
             */
            errorNotice?: string | false;
            /** Se guarda solo (sin que la persona lo pida): avisa UNA vez, hasta que vuelva a salir bien. */
            auto?: boolean;
        };
    }
}

/** Lo que en esta app dice «algo salió mal»: un aviso, una alerta o un texto en rojo. */
const ERROR_UI = '[role="alert"], [class*="imcrm-text-destructive"], [class*="destructive-ink"], .imcrm-text-warning';
/** Lo que tarda en dibujarse el error de quien ya lo muestra. */
const SETTLE_MS = 250;

/**
 * v0.1.525 — Ninguna acción falla en silencio. Había más de cien («eliminar una
 * vista», «ordenar los campos», «borrar un comentario»…) sin manejo de error:
 * la pantalla volvía a como estaba y la persona no sabía por qué.
 *
 * Para no avisar DOS veces en las que ya lo muestran, no se confía sólo en una
 * marca puesta a mano: se espera un instante y se mira si en la pantalla
 * apareció un error (o el texto del error). Si apareció, no se dice nada.
 */
export function watchMutationErrors(qc: QueryClient, notify: (title: string, description: string) => void): () => void {
    /** Guardados automáticos que ya avisaron que están fallando. */
    const told = new Set<string>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = qc.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated') return;
        const { errorNotice: custom, auto } = event.mutation.options.meta ?? {};
        const title = custom || __('No se pudo completar');
        if (event.action.type === 'success' && auto) told.delete(title);
        if (event.action.type !== 'error' || custom === false) return;
        const error = event.action.error as unknown;
        // La sesión cerrada tiene su propia ventana.
        if ((error as { status?: unknown } | null)?.status === 401 && useSafety.getState().session !== 'ok') return;
        const message = error instanceof Error ? error.message : '';
        const before = new Set(document.querySelectorAll(ERROR_UI));
        const timer = setTimeout(() => {
            timers.delete(timer);
            const shown =
                [...document.querySelectorAll(ERROR_UI)].some((el) => !before.has(el)) ||
                (message !== '' && (document.body.textContent ?? '').includes(message));
            // Un aviso igual que sigue en pantalla también cuenta: no se repite.
            if (shown || (auto && told.has(title))) return;
            if (auto) told.add(title);
            notify(title, message);
        }, SETTLE_MS);
        timers.add(timer);
    });
    return () => {
        off();
        timers.forEach(clearTimeout);
    };
}
