/**
 * v0.1.493 (ADR-S118) — Formato sencillo para el bloque de texto del tablero
 * (lo traían los informes): `## subtítulo`, `- viñeta`, `**negrita**` y
 * `[enlace](https://…)`. Lo leen igual la app y el PDF. Sólo enlaces http(s):
 * nunca se arma HTML a partir del texto.
 */

export interface SimplePart {
    text: string;
    bold?: boolean;
    href?: string;
}

export type SimpleBlock =
    | { t: 'h'; parts: SimplePart[] }
    | { t: 'li'; parts: SimplePart[] }
    /** Un renglón; sin partes es un renglón en blanco (separa párrafos). */
    | { t: 'p'; parts: SimplePart[] };

const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;

/** Las partes de un renglón: texto, negrita y enlaces. */
export function parseSimpleInline(line: string): SimplePart[] {
    const out: SimplePart[] = [];
    let last = 0;
    for (const m of line.matchAll(INLINE)) {
        const at = m.index ?? 0;
        if (at > last) out.push({ text: line.slice(last, at) });
        if (m[1] !== undefined) out.push({ text: m[1], bold: true });
        else out.push({ text: m[2]!, href: m[3]! });
        last = at + m[0].length;
    }
    if (last < line.length) out.push({ text: line.slice(last) });
    return out;
}

export function parseSimpleText(src: string): SimpleBlock[] {
    const out: SimpleBlock[] = [];
    for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
        const line = raw.trimEnd();
        const h = /^#{1,3}\s+(.*)$/.exec(line);
        const li = /^\s*[-*•]\s+(.*)$/.exec(line);
        if (h) out.push({ t: 'h', parts: parseSimpleInline(h[1]!) });
        else if (li) out.push({ t: 'li', parts: parseSimpleInline(li[1]!) });
        else out.push({ t: 'p', parts: line.trim() === '' ? [] : parseSimpleInline(line) });
    }
    // Sin renglones en blanco sobrantes al principio ni al final.
    while (out.length > 0 && out[0]!.t === 'p' && out[0]!.parts.length === 0) out.shift();
    while (out.length > 0 && out[out.length - 1]!.t === 'p' && out[out.length - 1]!.parts.length === 0) out.pop();
    return out;
}
