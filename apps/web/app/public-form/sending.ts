/**
 * Lo que comparten las páginas públicas al ENVIAR (formulario y tienda): la
 * clave que evita guardar dos veces un reintento y el campo trampa.
 */

/** Una clave al azar (`crypto.randomUUID` no existe fuera de HTTPS). */
export function randomSendId(): string {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * El campo trampa es para robots; un gestor de contraseñas que lo llene haría
 * perder la respuesta de una persona. Estos atributos les piden que no lo toquen.
 */
export const TRAP_ATTRS = {
    type: 'text',
    name: 'website',
    tabindex: '-1',
    autocomplete: 'off',
    'data-1p-ignore': 'true',
    'data-lpignore': 'true',
    'data-bwignore': 'true',
    'data-form-type': 'other',
} as const;

/** Lo que tiene el campo trampa; si lo llenó el navegador solo, nada. */
export function trapValue(input: HTMLInputElement | null | undefined): string {
    if (!input) return '';
    for (const sel of [':autofill', ':-webkit-autofill']) {
        try {
            if (input.matches(sel)) return '';
        } catch {
            // Un navegador que no conoce el selector.
        }
    }
    return input.value;
}
