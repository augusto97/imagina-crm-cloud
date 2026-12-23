/** `/oauth/authorize?req=…` (v0.1.184): aparte de la página, que se carga a pedido. */
export function getOauthRequestId(): string | null {
    try {
        const path = window.location.pathname.replace(/\/+$/, '');
        if (!path.endsWith('/oauth/authorize')) return null;
        const id = new URLSearchParams(window.location.search).get('req');
        return id && /^[A-Za-z0-9\-_]{16,40}$/.test(id) ? id : null;
    } catch {
        return null;
    }
}
