import { useEffect, useId, useRef, type RefObject } from 'react';

const MARK = 'data-field-error';

/** El control donde se corrige: el cuadro donde se escribe o, si no hay, su botón. */
function controlIn(root: HTMLElement): HTMLElement | null {
    return root.querySelector<HTMLElement>('input:not([type="hidden"]):not([type="file"]),textarea,select,[contenteditable="true"]')
        ?? root.querySelector<HTMLElement>('button');
}

/**
 * v0.1.525 — Enlaza el mensaje de error de una fila con su control
 * (`aria-invalid` + `aria-describedby`): «Email inválido» sólo se veía, el
 * lector de pantalla no decía ni qué pasaba ni en qué campo.
 *
 * Se hace desde la fila y no en cada control porque hay quince (y varios
 * cambian de botón a cuadro al editar): uno nuevo ya queda enlazado solo.
 */
export function useFieldError<T extends HTMLElement>(error: string | undefined): { ref: RefObject<T>; errorId: string } {
    const ref = useRef<T>(null);
    const errorId = useId();
    useEffect(() => {
        const root = ref.current;
        if (!root) return;
        const target = error === undefined ? null : controlIn(root);
        root.querySelectorAll(`[${MARK}]`).forEach((el) => {
            if (el === target) return;
            el.removeAttribute(MARK);
            el.removeAttribute('aria-invalid');
            el.removeAttribute('aria-describedby');
        });
        if (!target) return;
        target.setAttribute(MARK, '');
        target.setAttribute('aria-describedby', errorId);
        // Un botón no admite `aria-invalid`: alcanza con su descripción.
        if (target.tagName !== 'BUTTON') target.setAttribute('aria-invalid', 'true');
    });
    return { ref, errorId };
}
