import { z } from 'zod';

/**
 * v0.1.525 — Los errores de validación, en español y para personas.
 *
 * Zod los arma en inglés («Too big: expected string to have <=10000
 * characters»). Un mensaje propio del esquema sigue mandando: esto sólo
 * reemplaza los que nadie escribió. Se instala una vez por proceso con
 * `installZodEs()` (el API al cargar su pipe de validación, la app en el
 * cliente tipado).
 */
interface RawIssue {
    readonly code?: string;
    readonly input?: unknown;
    readonly expected?: unknown;
    readonly origin?: unknown;
    readonly maximum?: unknown;
    readonly minimum?: unknown;
    readonly format?: unknown;
}

const n = (v: unknown): string => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function zodIssueEs(issue: RawIssue): string {
    const { code, origin } = issue;
    if (code === 'invalid_type') {
        if (issue.input === undefined || issue.input === null) return 'Falta este dato.';
        if (issue.expected === 'int') return 'Debe ser un número entero.';
        if (issue.expected === 'number') return 'Debe ser un número.';
        return 'Este dato no tiene el formato esperado.';
    }
    if (code === 'too_big') {
        if (origin === 'string') return `Es demasiado largo: máximo ${n(issue.maximum)} caracteres.`;
        if (origin === 'array' || origin === 'set') return `Son demasiados: máximo ${n(issue.maximum)}.`;
        return `El máximo es ${n(issue.maximum)}.`;
    }
    if (code === 'too_small') {
        const min = Number(issue.minimum);
        if (origin === 'string') return min <= 1 ? 'No puede quedar vacío.' : `Es demasiado corto: mínimo ${n(min)} caracteres.`;
        if (origin === 'array' || origin === 'set') return min <= 1 ? 'Elige al menos uno.' : `Elige al menos ${n(min)}.`;
        return `El mínimo es ${n(issue.minimum)}.`;
    }
    if (code === 'invalid_format') {
        if (issue.format === 'email') return 'Revisa el correo: va como nombre@empresa.com.';
        if (issue.format === 'url') return 'Revisa el enlace: empieza con https://.';
        if (issue.format === 'date' || issue.format === 'datetime') return 'Revisa la fecha.';
        return 'No tiene el formato esperado.';
    }
    if (code === 'invalid_value') return 'Elige una de las opciones.';
    if (code === 'not_multiple_of') return 'Debe ser un número entero.';
    if (code === 'unrecognized_keys') return 'Hay datos que no se reconocen.';
    return 'Revisa este dato.';
}

export function installZodEs(): void {
    z.config({ localeError: (issue) => zodIssueEs(issue as RawIssue) });
}

/** Cómo se llama en pantalla cada dato que casi siempre es el que falla. */
const NAMES: Readonly<Record<string, string>> = {
    name: 'Nombre',
    label: 'Nombre',
    title: 'Título',
    email: 'Correo',
    password: 'Contraseña',
    new_password: 'Contraseña nueva',
    current_password: 'Contraseña actual',
    phone: 'Teléfono',
    subject: 'Asunto',
    description: 'Descripción',
    note: 'Nota',
    url: 'Enlace',
    amount: 'Valor',
    code: 'Código',
    tenant_name: 'Nombre de la empresa',
    slug: 'Nombre interno',
};

interface ZodLikeError {
    readonly issues: ReadonlyArray<{ readonly path: ReadonlyArray<PropertyKey>; readonly message: string }>;
}

/** `{ campo: mensaje }` con el primer error de cada dato (el contrato del API). */
export function zodErrorMap(error: ZodLikeError): Record<string, string> {
    const out: Record<string, string> = {};
    for (const issue of error.issues) {
        const path = issue.path.map(String).join('.') || '_';
        if (!(path in out)) out[path] = issue.message;
    }
    return out;
}

/** Una frase para un aviso: qué dato es (si se sabe nombrar) y qué le pasa. */
export function zodErrorSummary(error: ZodLikeError): string {
    const first = error.issues[0];
    if (!first) return 'Datos inválidos';
    const name = NAMES[String(first.path[first.path.length - 1] ?? '')];
    return name === undefined ? first.message : `${name}: ${first.message.charAt(0).toLowerCase()}${first.message.slice(1)}`;
}
