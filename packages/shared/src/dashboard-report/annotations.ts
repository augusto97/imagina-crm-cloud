/**
 * v0.1.487 (ADR-S117, fase 4) — Notas sobre una tendencia: «lanzamos la
 * campaña», «subió el precio». Se guardan en la config del widget
 * (`annotations: [{ date: 'YYYY-MM-DD', text }]`) y caen en el punto del
 * período que contiene esa fecha (día, semana ISO, mes, trimestre o año: el
 * mismo formato de las claves que arma el servidor). Lo usan la app y el PDF.
 */

export interface ChartNote {
    date: string;
    text: string;
}

export interface PlacedChartNote {
    /** Posición del punto en la serie. */
    index: number;
    text: string;
}

export const CHART_NOTES_MAX = 6;
export const CHART_NOTE_TEXT_MAX = 60;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Las notas válidas de la config de un widget (fecha real, texto no vacío, a lo sumo seis). */
export function chartNotesOf(config: Record<string, unknown> | null | undefined): ChartNote[] {
    const raw = config?.annotations;
    if (!Array.isArray(raw)) return [];
    const out: ChartNote[] = [];
    for (const n of raw) {
        if (out.length >= CHART_NOTES_MAX) break;
        if (!n || typeof n !== 'object') continue;
        const { date, text } = n as { date?: unknown; text?: unknown };
        if (typeof date !== 'string' || !DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) continue;
        if (typeof text !== 'string' || text.trim() === '') continue;
        out.push({ date, text: text.trim().slice(0, CHART_NOTE_TEXT_MAX) });
    }
    return out;
}

/** «2026-W03»: la semana ISO de una fecha (como `to_char(…, 'IYYY-"W"IW')`). */
function isoWeekKey(y: number, m: number, d: number): string {
    const t = Date.UTC(y, m - 1, d);
    const dow = (new Date(t).getUTCDay() + 6) % 7;
    const thursday = t + (3 - dow) * 864e5;
    const isoYear = new Date(thursday).getUTCFullYear();
    const jan4 = Date.UTC(isoYear, 0, 4);
    const firstThursday = jan4 + (3 - ((new Date(jan4).getUTCDay() + 6) % 7)) * 864e5;
    const week = 1 + Math.round((thursday - firstThursday) / (7 * 864e5));
    return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

/** La clave del período que contiene `date`, con el formato de `sampleKey` (null si no es un período de tiempo). */
export function chartNoteBucketKey(date: string, sampleKey: string): string | null {
    const m = DATE.exec(date);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (DATE.test(sampleKey)) return date;
    if (/^\d{4}-W\d{2}$/.test(sampleKey)) return isoWeekKey(y, mo, d);
    if (/^\d{4}-\d{2}$/.test(sampleKey)) return `${m[1]}-${m[2]}`;
    if (/^\d{4}-Q[1-4]$/.test(sampleKey)) return `${m[1]}-Q${Math.floor((mo - 1) / 3) + 1}`;
    if (/^\d{4}$/.test(sampleKey)) return m[1]!;
    return null;
}

/**
 * Las notas que caen en la serie, por posición (`keys` son las claves crudas
 * de los puntos, null donde no hay período). Dos notas del mismo período van
 * juntas; una fecha fuera del rango no se dibuja.
 */
export function placeChartNotes(notes: readonly ChartNote[], keys: ReadonlyArray<string | null>): PlacedChartNote[] {
    const sample = keys.find((k): k is string => typeof k === 'string' && k !== '');
    if (!sample || notes.length === 0) return [];
    const at = new Map<string, number>();
    keys.forEach((k, i) => {
        if (typeof k === 'string' && !at.has(k)) at.set(k, i);
    });
    const byIndex = new Map<number, string[]>();
    for (const n of [...notes].sort((a, b) => a.date.localeCompare(b.date))) {
        const key = chartNoteBucketKey(n.date, sample);
        const i = key !== null ? at.get(key) : undefined;
        if (i === undefined) continue;
        byIndex.set(i, [...(byIndex.get(i) ?? []), n.text]);
    }
    return [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([index, texts]) => ({ index, text: texts.join(' · ') }));
}
