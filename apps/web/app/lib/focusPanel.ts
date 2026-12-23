/**
 * v0.1.525 — Para `onOpenAutoFocus` de un panel: el foco ENTRA al abrirlo.
 * Sin esto se quedaba en el botón y el primer Tab salía del panel y lo
 * cerraba: con teclado no se podía filtrar ni elegir una fecha.
 *
 * Va al control indicado (o al panel mismo, si todavía no se dibujó) y nunca
 * mueve la página (`preventScroll`): al abrir, Radix dibuja el panel fuera de
 * la vista mientras lo ubica. Al cerrar, Radix devuelve el foco al botón.
 */
export function focusInPanel(e: Event, selector?: string): void {
    const panel = e.currentTarget;
    if (!(panel instanceof HTMLElement)) return;
    e.preventDefault();
    // Algo de adentro ya lo tomó (un cuadro con `autoFocus`): se respeta.
    if (panel.contains(document.activeElement)) return;
    const target = selector ? panel.querySelector<HTMLElement>(selector) : null;
    (target ?? panel).focus({ preventScroll: true });
}
