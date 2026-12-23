import { parseUtcDate } from './utcDate';

/**
 * v0.1.525 — Juntar lo que guardaron dos personas sobre lo mismo.
 *
 * `base` es lo que tenía a la vista quien guarda, `mine` lo que quiere dejar y
 * `theirs` lo que hay ahora en el servidor. Cada dato queda con el cambio de
 * quien lo tocó; si los dos tocaron el mismo, gana el que guarda ahora.
 */
type Dict = Record<string, unknown>;

/** El `updated_at` que se veía, como lo compara el servidor (`lib/api.ts` lo entrega sin la «Z»). */
export function versionOf(updatedAt: string): string {
    const at = parseUtcDate(updatedAt);
    return Number.isNaN(at.getTime()) ? updatedAt : at.toISOString();
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Un objeto, dato por dato (un solo nivel). */
export function mergeObject<T extends object>(base: T, mine: T, theirs: T): T {
    const [b, m, t] = [base as Dict, mine as Dict, theirs as Dict];
    const out: Dict = { ...t };
    for (const key of new Set([...Object.keys(b), ...Object.keys(m)])) {
        if (same(b[key], m[key])) continue;
        if (m[key] === undefined) delete out[key];
        else out[key] = m[key];
    }
    return out as T;
}

/** Una lista de cosas con `id` (los widgets de un tablero), en el orden del servidor y lo nuevo al final. */
export function mergeById<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[]): T[] {
    const baseById = new Map(base.map((x) => [x.id, x]));
    const mineById = new Map(mine.map((x) => [x.id, x]));
    const theirIds = new Set(theirs.map((x) => x.id));
    const out: T[] = [];
    for (const t of theirs) {
        const b = baseById.get(t.id);
        const m = mineById.get(t.id);
        if (m) out.push(b ? mergeObject(b, m, t) : m);
        else if (!b) out.push(t); // lo agregó la otra persona
        // Estaba y ya no está en lo mío: lo borré yo.
    }
    for (const m of mine) {
        if (theirIds.has(m.id)) continue;
        const b = baseById.get(m.id);
        // Nuevo mío, o uno que la otra persona borró pero yo acabo de cambiar.
        if (!b || !same(b, m)) out.push(m);
    }
    return out;
}
