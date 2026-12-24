/**
 * v0.1.529 (K12) — «Reducir movimiento» del sistema, para lo que se anima desde
 * el código: el CSS ya apaga sus animaciones y transiciones en `globals.css`,
 * pero un `scrollIntoView({behavior: 'smooth'})` no le hace caso a la hoja.
 */
export function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** El desplazamiento suave, o directo para quien pidió menos movimiento. */
export function smoothScroll(): ScrollBehavior {
    return prefersReducedMotion() ? 'auto' : 'smooth';
}
