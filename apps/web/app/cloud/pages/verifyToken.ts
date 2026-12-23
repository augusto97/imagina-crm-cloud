/** `/verify?token=…` (v0.1.118): aparte de la página, que se carga a pedido. */
export function getVerifyToken(): string | null {
    try {
        const path = window.location.pathname.replace(/\/+$/, '');
        if (!path.endsWith('/verify')) return null;
        const token = new URLSearchParams(window.location.search).get('token');
        return token && token.length >= 16 ? token : null;
    } catch {
        return null;
    }
}
