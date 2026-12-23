/** Lo que se corta con puntos suspensivos dentro de una celda. */
const CLIPPED = '.imcrm-truncate, .imcrm-cell-chips';

/**
 * Al pasar el mouse por un texto cortado, se lee completo en el globo del
 * navegador. Se decide ahí mismo (sólo si no entra) y se delega en la tabla:
 * ninguna celda se vuelve a dibujar ni guarda nada.
 */
export function showClippedText(e: { target: EventTarget }): void {
    const target = e.target as HTMLElement;
    const own = target.closest<HTMLElement>('[data-clip-title]');
    if (own) {
        own.removeAttribute('title');
        own.removeAttribute('data-clip-title');
    }
    const el = target.closest<HTMLElement>(CLIPPED);
    // Lo que ya explica algo (un error, un motivo) se queda con su texto.
    if (!el || target.closest('[title]')) return;
    const clipped = [el, ...el.querySelectorAll<HTMLElement>(CLIPPED)].some((x) => x.scrollWidth > x.clientWidth + 1);
    if (!clipped) return;
    const parts = [...el.querySelectorAll<HTMLElement>('.imcrm-opt-chip')].map((x) => x.textContent);
    const text = (parts.length > 0 ? parts.join(', ') : el.textContent ?? '').trim();
    if (text === '') return;
    el.title = text;
    el.setAttribute('data-clip-title', '');
}
