/** Los errores del validador que hablan de formatos internos («AAAA-MM-DD», «ISO 8601»). */
const GENERIC = new Set([
    'Se esperaba un valor booleano.',
    'Se esperaba un número.',
    'Se esperaba una opción.',
    'Opción no válida para este campo.',
    'Se esperaba una lista de opciones.',
    'Cada opción debe ser texto.',
    'Una opción no es válida.',
    'Fecha inválida. Usa formato AAAA-MM-DD.',
    'Fecha/hora inválida. Usa formato ISO 8601 con zona.',
    'Se esperaba una URL.',
    'URL inválida.',
    'Email inválido.',
    'Usuario inválido.',
    'Se esperaba una calificación.',
    'Se esperaba un porcentaje.',
    'Duración inválida.',
    'Equipo inválido.',
]);

/**
 * v0.1.526 — Por qué una celda de un archivo no entra en su campo, dicho para
 * quien la escribió («No se reconoce como fecha») y no para quien programa.
 * `error` es el del validador: si ya es concreto («El valor mínimo es 0», el
 * mensaje que escribió la empresa en su regla) se usa tal cual.
 */
export function cellProblemMessage(type: string, error?: string): string {
    if (error && !GENERIC.has(error)) return error;
    switch (type) {
        case 'number':
        case 'currency':
        case 'percent':
        case 'rating':
            return 'No se reconoce como número.';
        case 'date':
            return 'No se reconoce como fecha. Escríbela como 31/12/2026 o 2026-12-31.';
        case 'datetime':
            return 'No se reconoce como fecha y hora. Escríbela como 31/12/2026 14:30.';
        case 'email':
            return 'No es un correo válido.';
        case 'url':
            return 'No es un enlace válido. Tiene que empezar con http:// o https://.';
        case 'select':
            return 'No es una de las opciones del campo.';
        case 'multi_select':
            return 'Alguna de las opciones no existe en el campo.';
        case 'user':
            return 'Nadie del equipo tiene ese nombre o correo.';
        case 'team':
            return 'No hay ningún equipo con ese nombre.';
        case 'checkbox':
            return 'No se reconoce como Sí o No.';
        case 'duration':
            return 'No se reconoce como duración. Escríbela como 1h 30m.';
        default:
            return 'No se pudo leer este valor.';
    }
}
