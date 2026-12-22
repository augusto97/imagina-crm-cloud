/** `/recuperar` (v0.1.283, ADR-S43): fuera del router, como /verify y /reset.
 * Aparte de la página: ella se carga a pedido (quien entra a la app no la baja). */
export function isRecoveryPath(): boolean {
    try {
        return /\/recuperar\/?$/.test(window.location.pathname);
    } catch {
        return false;
    }
}
