/** Lo que se mira de una consulta de TanStack Query. */
interface QueryState {
    isError: boolean;
    data: unknown;
    error: unknown;
}

/** ¿El servidor dijo que eso no existe (o que ya no es tuyo)? Reintentar no sirve. */
export function isGoneError(error: unknown): boolean {
    const status = (error as { status?: unknown } | null | undefined)?.status;
    return status === 404 || status === 403 || status === 410;
}

/**
 * v0.1.525 — ¿Hay que mostrar «no se pudo cargar» EN LUGAR del contenido?
 *
 * TanStack marca `isError` también cuando falla un REFRESCO de fondo y los
 * datos siguen ahí: con `isError` a secas, un corte de dos segundos cambiaba la
 * tabla entera por un error. Si ya hay datos se dejan a la vista (que no se
 * pudo actualizar lo dice la barra de conexión, que además reintenta sola);
 * salvo que el servidor diga que eso ya no existe o ya no es de esta persona.
 */
export function loadFailed(query: QueryState): boolean {
    return query.isError && (query.data === undefined || isGoneError(query.error));
}
