/**
 * Devuelve una URL segura para un atributo `href`/`src` de React. Acepta
 * http, https, mailto, tel y rutas relativas; cualquier otro esquema
 * (`javascript:`, `data:`, `vbscript:`, `file:`…) se colapsa a `#` para que
 * el enlace sea inerte. React escapa el valor del atributo, así que aquí solo
 * importa la whitelist de esquema.
 */
export function sanitizeHref(url: string | null | undefined): string {
    if (url === null || url === undefined) return '#';
    const trimmed = String(url).trim();
    if (trimmed === '') return '#';

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) return trimmed; // relativa, sin esquema

    // Si un `/`, `?` o `#` aparece antes del primer `:`, es relativa
    // (p.ej. `path/a:b`, `?x=a:b`, `#frag:z`).
    const slashIdx = trimmed.indexOf('/');
    const queryIdx = trimmed.indexOf('?');
    const hashIdx = trimmed.indexOf('#');
    const firstPathChar = Math.min(
        slashIdx === -1 ? Infinity : slashIdx,
        queryIdx === -1 ? Infinity : queryIdx,
        hashIdx === -1 ? Infinity : hashIdx,
    );
    if (firstPathChar < colonIdx) return trimmed;

    const scheme = trimmed.slice(0, colonIdx).toLowerCase();
    if (scheme === 'http' || scheme === 'https' || scheme === 'mailto' || scheme === 'tel') {
        return trimmed;
    }
    return '#';
}
