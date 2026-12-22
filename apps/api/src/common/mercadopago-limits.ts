/**
 * Límites que Mercado Pago pone en su documentación y que valen tanto para lo
 * que cobra la plataforma (`payments`) como para lo que cobra cada empresa
 * (`subscriptions`). v0.1.518.
 */

/** El nombre de una suscripción (`reason`): con más, responde 400 y no la crea. */
export const MP_REASON_MAX = 60;

/** El nombre que ve el cliente en Mercado Pago, recortado a lo que acepta. */
export function mpReason(title: string): string {
    const clean = title.replace(/\s+/g, ' ').trim();
    if (clean.length <= MP_REASON_MAX) return clean;
    // Letra por letra (no por posición): así no se parte un emoji por la mitad.
    let out = '';
    for (const ch of clean) {
        if (out.length + ch.length > MP_REASON_MAX - 1) break;
        out += ch;
    }
    return `${out.trimEnd()}…`;
}
