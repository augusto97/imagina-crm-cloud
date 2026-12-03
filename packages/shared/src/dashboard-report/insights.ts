import { AGGREGATE_OTHERS_KEY } from '../schemas/aggregate';

/**
 * v0.1.486 (ADR-S117, fase 3) — «Lo más importante»: conclusiones por reglas
 * (sin IA) sobre dos evaluaciones que manda el servidor: la tendencia por mes
 * y el ranking por un campo, ambos comparados con el período anterior.
 *
 * Cada conclusión es una frase corta con sus cifras resaltadas, en el orden en
 * que la leería un gerente: cuánto fue, cuál fue el mejor mes, quién lidera y
 * qué cayó (o qué creció más, si nada cayó).
 */

export interface InsightPart {
    text: string;
    strong?: boolean;
}

export interface Insight {
    kind: 'total' | 'best' | 'leader' | 'drop' | 'gain';
    tone: 'good' | 'bad' | 'neutral';
    parts: InsightPart[];
}

interface Row {
    label: string;
    value: number;
}

interface Payload {
    data?: Array<{ label: string; value: number | string }>;
    compare?: {
        unavailable?: string;
        invert?: boolean;
        values?: Array<{ label: string; value: number | string | null }>;
        points?: Array<{ label: string | null; value: number | null; previous: number | null }>;
    };
}

export interface InsightOptions {
    /** «Ingresos», «Licencias»…: el título de lo que se mide. */
    metricLabel: string;
    /** ¿La métrica se puede sumar (conteo, suma)? Si no, no hay «total». */
    additive: boolean;
    format: (n: number) => string;
    /** «2026-10» → «octubre 2026». */
    bucketLabel: (key: string) => string;
    /** La clave de un grupo → su nombre visible («web» → «Web»). */
    groupLabel: (key: string) => string;
    /** «−12,5 %» con el formato de la empresa. */
    pct: (n: number) => string;
}

const SKIP = new Set(['(sin valor)', AGGREGATE_OTHERS_KEY]);

function num(v: unknown): number | null {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    return null;
}

function rowsOf(p: Payload | null | undefined): Row[] {
    return (p?.data ?? []).map((r) => ({ label: r.label, value: num(r.value) })).filter((r): r is Row => r.value !== null);
}

/** El tono de un cambio: subir es bueno salvo que la métrica esté invertida (gastos, reclamos). */
function toneOf(change: number, invert: boolean): Insight['tone'] {
    if (change === 0) return 'neutral';
    return change > 0 !== invert ? 'good' : 'bad';
}

export function buildInsights(input: { trend?: unknown; ranking?: unknown }, o: InsightOptions): Insight[] {
    const out: Insight[] = [];
    const trend = (input.trend ?? null) as Payload | null;
    const ranking = (input.ranking ?? null) as Payload | null;
    const invert = trend?.compare?.invert === true || ranking?.compare?.invert === true;

    // 1) El total del período (y cuánto cambió).
    const series = rowsOf(trend).filter((r) => !SKIP.has(r.label));
    if (o.additive && series.length > 0) {
        const points = trend?.compare?.points ?? [];
        const withNow = points.filter((p) => p.value !== null);
        const cur = withNow.length > 0 ? withNow.reduce((s, p) => s + (p.value ?? 0), 0) : series.reduce((s, r) => s + r.value, 0);
        const prev = withNow.length > 0 ? withNow.reduce((s, p) => s + (p.previous ?? 0), 0) : null;
        const parts: InsightPart[] = [{ text: `${o.metricLabel}: ` }, { text: o.format(cur), strong: true }];
        let tone: Insight['tone'] = 'neutral';
        if (prev !== null && prev > 0) {
            const change = ((cur - prev) / prev) * 100;
            parts.push({ text: ', ' }, { text: o.pct(change), strong: true }, { text: ' frente al período anterior.' });
            tone = toneOf(change, invert);
        } else {
            parts.push({ text: ' en el período.' });
        }
        out.push({ kind: 'total', tone, parts });
    }

    // 2) El mejor período de la tendencia.
    if (series.length > 1) {
        const best = series.reduce((a, b) => (b.value > a.value ? b : a));
        if (best.value > 0) {
            out.push({
                kind: 'best',
                tone: 'neutral',
                parts: [{ text: 'El mejor período fue ' }, { text: o.bucketLabel(best.label), strong: true }, { text: ': ' }, { text: o.format(best.value), strong: true }, { text: '.' }],
            });
        }
    }

    // 3) Quién lidera el ranking (y qué parte del total es).
    const groups = rowsOf(ranking);
    const named = groups.filter((r) => !SKIP.has(r.label));
    const total = groups.reduce((s, r) => s + r.value, 0);
    if (named.length > 0 && total > 0) {
        const top = named.reduce((a, b) => (b.value > a.value ? b : a));
        const share = (top.value / total) * 100;
        const tenths = Math.round(share / 10);
        out.push({
            kind: 'leader',
            tone: 'neutral',
            parts:
                tenths >= 2 && tenths < 10
                    ? [{ text: o.groupLabel(top.label), strong: true }, { text: ' lidera: ' }, { text: `${tenths} de cada 10`, strong: true }, { text: ` (${Math.round(share)} %).` }]
                    : [{ text: o.groupLabel(top.label), strong: true }, { text: ' lidera con ' }, { text: o.format(top.value), strong: true }, { text: ` (${Math.round(share)} %).` }],
        });
    }

    // 4) Lo que más cayó (o, si nada cayó, lo que más creció).
    const before = new Map<string, number>();
    for (const v of ranking?.compare?.values ?? []) {
        const n = num(v.value);
        if (n !== null) before.set(v.label, n);
    }
    const changes = named
        .map((r) => ({ r, prev: before.get(r.label) }))
        .filter((x): x is { r: Row; prev: number } => x.prev !== undefined && x.prev > 0)
        .map((x) => ({ label: x.r.label, change: ((x.r.value - x.prev) / x.prev) * 100 }));
    if (changes.length > 0) {
        const worst = changes.reduce((a, b) => (b.change < a.change ? b : a));
        const bestUp = changes.reduce((a, b) => (b.change > a.change ? b : a));
        // «Cayó» en el sentido del negocio: con métrica invertida, subir es lo malo.
        const bad = invert ? bestUp : worst;
        if (invert ? bad.change > 0 : bad.change < 0) {
            out.push({
                kind: 'drop',
                tone: 'bad',
                parts: [{ text: o.groupLabel(bad.label), strong: true }, { text: invert ? ' subió ' : ' bajó ' }, { text: o.pct(Math.abs(bad.change)).replace(/^[+−-]/, ''), strong: true }, { text: ' frente al período anterior.' }],
            });
        } else {
            const good = invert ? worst : bestUp;
            if (good.change !== 0) {
                out.push({
                    kind: 'gain',
                    tone: 'good',
                    parts: [{ text: o.groupLabel(good.label), strong: true }, { text: ' es el que más ' }, { text: invert ? 'bajó' : 'creció' }, { text: ': ' }, { text: o.pct(good.change), strong: true }, { text: '.' }],
                });
            }
        }
    }
    return out;
}
