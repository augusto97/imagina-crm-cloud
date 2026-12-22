import { useEffect, useId, useRef, type RefObject } from 'react';

const CONTROLS = 'input:not([type="hidden"]),select,textarea,[role="combobox"],[role="radiogroup"],[role="listbox"],[role="slider"],[contenteditable="true"]';

/** ¿Ya tiene un nombre para el lector de pantalla? */
export function isLabelled(el: Element): boolean {
    if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) return true;
    if (el.closest('label')) return true;
    return el.id !== '' && el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`) !== null;
}

/**
 * v0.1.520 — Una fila «etiqueta + control» de un panel: enlaza la etiqueta con
 * los controles que no tienen nombre propio. Los paneles arman cientos de filas
 * con cualquier control adentro; así el lector de pantalla siempre dice qué
 * campo es, sin poner un `id` a mano en cada una. Al tocar la etiqueta, el foco
 * va al primero.
 */
export function useLabelledControls<T extends HTMLElement>(): { ref: RefObject<T>; labelId: string; focusFirst: () => void } {
    const ref = useRef<T>(null);
    const labelId = useId();
    useEffect(() => {
        ref.current?.querySelectorAll(CONTROLS).forEach((el) => {
            if (!isLabelled(el)) el.setAttribute('aria-labelledby', labelId);
        });
    });
    return { ref, labelId, focusFirst: () => ref.current?.querySelector<HTMLElement>('input:not([type="hidden"]),select,textarea,[contenteditable="true"]')?.focus() };
}
