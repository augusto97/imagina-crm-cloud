import { isEditableTarget } from '@/lib/escapeGuard';

/**
 * v0.1.525 — Al cerrar una ventana, el foco vuelve a donde estaba.
 *
 * Radix sólo lo devuelve si la ventana se abrió con su propio `Trigger`. Casi
 * todas las nuestras se abren por estado (el alta, «Personalizar vista», una
 * acción de un menú…): al cerrarlas el foco se perdía y, con teclado, había que
 * recorrer la página otra vez desde el principio.
 *
 * Se resuelve en un solo lugar para todas: al entrar el foco por primera vez a
 * una ventana se anota de dónde vino, y al cerrarse se vuelve ahí SÓLO si nadie
 * más lo tomó (Radix, otra ventana que se abrió, un cuadro que apareció).
 */
const PANEL = '[role="dialog"],[role="alertdialog"],[role="menu"]';
/** El aviso que Radix (FocusScope) manda a la ventana al cerrarla; lo vigila el test. */
const CLOSED = 'focusScope.autoFocusOnUnmount';

const lost = (): boolean => document.activeElement === null || document.activeElement === document.body;

export function installFocusReturn(): () => void {
    /** De dónde se abrió cada ventana (null: no había nada enfocado). */
    const openers = new WeakMap<Element, HTMLElement | null>();
    let last: HTMLElement | null = null;

    /** Si se abrió desde un menú que ya se cerró, vale el botón de ese menú. */
    const stillThere = (el: HTMLElement | null): HTMLElement | null => {
        let at = el;
        while (at && !at.isConnected) {
            const panel: Element | null = at.closest(PANEL);
            at = panel ? openers.get(panel) ?? null : null;
        }
        return at;
    };

    const giveBack = (panel: Element): void => {
        const to = lost() ? stillThere(openers.get(panel) ?? null) : null;
        if (!to) return;
        // En un teléfono, volver a un cuadro abriría el teclado sin que nadie lo pida.
        if (isEditableTarget(to) && window.matchMedia?.('(pointer: coarse)').matches) return;
        to.focus({ preventScroll: true });
    };

    const onFocusIn = (e: FocusEvent): void => {
        const target = e.target instanceof HTMLElement ? e.target : null;
        const from = last;
        last = target;
        const panel = target?.closest(PANEL) ?? null;
        if (!panel || openers.has(panel)) return;
        openers.set(panel, from && !panel.contains(from) ? from : null);
        // Después de Radix y de lo que la pantalla decida al cerrar.
        panel.addEventListener(CLOSED, () => window.setTimeout(() => giveBack(panel), 0));
    };
    // Tocar algo que no toma el foco (en Safari, un botón) lo deja en nada: lo
    // último enfocado ya no es de donde se abrió. Cambiar de ventana no cuenta.
    const onFocusOut = (e: FocusEvent): void => {
        if (e.relatedTarget === null && document.hasFocus()) last = null;
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
        document.removeEventListener('focusin', onFocusIn, true);
        document.removeEventListener('focusout', onFocusOut, true);
    };
}
