import { z } from 'zod';
import { idSchema } from './common';

/**
 * v0.1.506 (A18) — Tiempo en cada estado.
 *
 * La actividad guarda cada cambio de un campo (`diff.f{id} = {from, to}`, y al
 * crear el registro `{from: null, to}`). Sumando los tramos entre un cambio y
 * el siguiente sale cuánto estuvo el registro en cada valor: «3 d en Revisión,
 * antes 1 d en Nuevo». Lo usan la ficha (con el campo de estado) y el kanban
 * (con el campo por el que agrupa: «lleva 3 d en esta columna»).
 */

/** Un cambio del campo, en orden de tiempo. */
export interface FieldTransition {
    at: string | Date;
    from: unknown;
    to: unknown;
}

export const statusTimeSpanSchema = z.object({
    /** El valor (la clave de la opción). */
    value: z.string(),
    /** Milisegundos en total en ese valor (sumando cada vez que pasó por él). */
    ms: z.number().nonnegative(),
    /** Cuántas veces entró en ese valor. */
    visits: z.number().int().positive(),
    /** Es el valor actual (su tramo sigue corriendo). */
    current: z.boolean(),
});
export type StatusTimeSpan = z.infer<typeof statusTimeSpanSchema>;

export const recordStatusTimeSchema = z.object({
    field_id: idSchema,
    spans: z.array(statusTimeSpanSchema),
    /** Desde cuándo está en el valor actual (ISO). */
    since: z.string().nullable(),
});
export type RecordStatusTime = z.infer<typeof recordStatusTimeSchema>;

const keyOf = (v: unknown): string | null => {
    if (v === null || v === undefined || v === '') return null;
    if (Array.isArray(v)) return v.length > 0 ? keyOf(v[0]) : null;
    return typeof v === 'object' ? null : String(v);
};
const ms = (d: string | Date): number => (d instanceof Date ? d.getTime() : new Date(d).getTime());

/**
 * Los tramos por valor, del actual al más viejo (por la última vez que estuvo
 * en él). Sin cambios registrados (importado, o la actividad ya se depuró), el
 * valor actual corre desde que se creó el registro. Si el primer cambio
 * conocido no sale de vacío, el tramo anterior se atribuye a su `from` desde
 * la creación.
 */
export function statusTimeSpans(
    transitions: readonly FieldTransition[],
    opts: { createdAt: string | Date; current: unknown; now?: number },
): { spans: StatusTimeSpan[]; since: string | null } {
    const now = opts.now ?? Date.now();
    const acc = new Map<string, { ms: number; visits: number; last: number }>();
    const add = (value: string | null, from: number, to: number): void => {
        if (value === null) return;
        const cur = acc.get(value) ?? { ms: 0, visits: 0, last: 0 };
        cur.ms += Math.max(0, to - from);
        cur.visits += 1;
        cur.last = Math.max(cur.last, from);
        acc.set(value, cur);
    };
    const sorted = [...transitions].filter((t) => Number.isFinite(ms(t.at))).sort((a, b) => ms(a.at) - ms(b.at));
    let cursor = ms(opts.createdAt);
    let value: string | null = sorted.length > 0 ? keyOf(sorted[0]!.from) : keyOf(opts.current);
    for (const t of sorted) {
        const at = Math.max(ms(t.at), cursor);
        if (keyOf(t.from) === keyOf(t.to)) continue;
        add(value, cursor, at);
        cursor = at;
        value = keyOf(t.to);
    }
    // El último tramo sigue abierto: es el valor actual (si la actividad y el
    // registro no coinciden, manda el registro).
    const current = keyOf(opts.current);
    if (current !== value) value = current;
    add(value, cursor, Math.max(now, cursor));
    const spans = [...acc.entries()]
        .map(([v, a]) => ({ value: v, ms: a.ms, visits: a.visits, current: v === value, last: a.last }))
        .sort((a, b) => Number(b.current) - Number(a.current) || b.last - a.last)
        .map(({ last: _last, ...s }) => s);
    return { spans, since: value === null ? null : new Date(cursor).toISOString() };
}

/**
 * Una duración corta y legible: «12 min», «5 h», «3 d», «2 sem», «4 meses».
 * Con `long`, dos unidades: «3 d 4 h», «5 h 10 min».
 */
export function formatElapsed(msValue: number, long = false): string {
    const min = Math.floor(Math.max(0, msValue) / 60_000);
    if (min < 1) return 'menos de 1 min';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return long && min % 60 > 0 ? `${h} h ${min % 60} min` : `${h} h`;
    const d = Math.floor(h / 24);
    if (d < 14) return long && h % 24 > 0 ? `${d} d ${h % 24} h` : `${d} d`;
    if (d < 60) return `${Math.floor(d / 7)} sem`;
    const months = Math.floor(d / 30);
    return months === 1 ? '1 mes' : `${months} meses`;
}
