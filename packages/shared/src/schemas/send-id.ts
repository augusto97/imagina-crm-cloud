/**
 * La clave de un envío público (formulario, pedido de la tienda, cita). La
 * genera la página, al azar y por contenido: reintentar lo mismo repite la
 * clave y el servidor no lo guarda dos veces. Puro (sin zod): lo usan las
 * páginas públicas.
 */
export const SEND_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** Una clave por contenido: el mismo envío (mismo texto) conserva la suya. */
export function sendIdKeeper(random: () => string): { idFor(content: string): string; reset(): void } {
    let last: { content: string; id: string } | null = null;
    return {
        idFor(content) {
            if (!last || last.content !== content) last = { content, id: random() };
            return last.id;
        },
        reset() {
            last = null;
        },
    };
}
