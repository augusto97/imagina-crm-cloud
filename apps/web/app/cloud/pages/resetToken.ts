/**
 * Devuelve el token de reset si la URL es `/reset?token=…` (el enlace que llega
 * por email). Se evalúa en el entry para montar esta pantalla antes del gate de
 * sesión — el usuario que resetea no está logueado.
 */
export function getResetToken(): string | null {
    try {
        const path = window.location.pathname.replace(/\/+$/, '');
        if (!path.endsWith('/reset')) return null;
        const token = new URLSearchParams(window.location.search).get('token');
        return token && token.length >= 16 ? token : null;
    } catch {
        return null;
    }
}
