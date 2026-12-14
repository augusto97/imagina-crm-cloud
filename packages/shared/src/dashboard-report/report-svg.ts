import type { WidgetReport } from './report';
import { spreadLabels } from './labels';

/**
 * v0.1.292 — Un widget dibujado como SVG autocontenido (sin CSS, sin
 * fuentes externas, sin imágenes): la imagen PNG que se descarga desde el
 * tablero (el navegador lo pasa a un canvas) y los gráficos del PDF del envío
 * programado (pdfmake lo dibuja vectorial). Mismo dibujo en los dos lados.
 */

export interface ReportSvgTheme {
    /** Fondo de la tarjeta. */
    background: string;
    text: string;
    muted: string;
    border: string;
    /** Color de acento (línea de tendencia, mapa de calor). */
    accent: string;
    /** v0.1.487 (ADR-S117) — Informe: la barra mayor resaltada y el resto en gris; el año anterior gris lleno. */
    highlight?: boolean;
    /** v0.1.487 (ADR-S117) — Estudio / Nocturno: las tendencias en curvas suaves. */
    smooth?: boolean;
}

/** v0.1.487 (ADR-S117) — El tema del informe según el estilo del tablero (el PDF siempre es claro: se imprime). */
export function reportThemeForStyle(style: string | null | undefined, accent?: string | null): ReportSvgTheme {
    const base = { ...REPORT_LIGHT_THEME, ...(accent && /^#[0-9a-f]{6}$/i.test(accent) ? { accent } : {}) };
    if (style === 'informe') return { ...base, highlight: true };
    if (style === 'estudio' || style === 'nocturno') return { ...base, smooth: true };
    return base;
}

/** Gris de lo que no se resalta (Informe). */
const DIM = '#c7ccd4';

export const REPORT_LIGHT_THEME: ReportSvgTheme = {
    background: '#ffffff',
    text: '#1f2937',
    muted: '#6b7280',
    border: '#e5e7eb',
    accent: '#0e88a8',
};

export interface ReportSvgOptions {
    width: number;
    height: number;
    theme?: ReportSvgTheme;
    /** Pila de fuentes (en el PDF se mapea a la del documento). */
    font?: string;
    /** «Generado el 21/10/2026 15:30», arriba a la derecha. */
    dateText?: string | null;
    /** Sin el encabezado (título/subtítulo): el PDF pone el suyo. */
    bare?: boolean;
    /** v0.1.487 — fuente del título del widget (el Informe lo pone con serifa). */
    titleFont?: string;
    /** v0.1.499 — tarjeta con borde y esquinas redondeadas (el PDF). */
    card?: boolean;
    /** v0.1.499 — tamaño fijo de la cifra de un KPI: los de una misma fila del PDF miden igual. */
    valueSize?: number;
}

/** v0.1.499 — El tamaño con el que una cifra de KPI entra a lo ancho (sin pasar de `max`). */
export function kpiValueSize(valueText: string, width: number, max = 30): number {
    return Math.round(Math.max(16, Math.min(max, (width - 40) / Math.max(4, valueText.length * 0.62))));
}

/**
 * v0.1.499 — El alto justo de la tarjeta de un KPI con la cifra a `valueSize`
 * (sin el aire de `suggestedReportHeight`, que piensa en la app). Los medidores
 * con meta siguen con el suyo.
 */
export function kpiCardHeight(r: WidgetReport, valueSize: number): number {
    if (r.kind !== 'kpi' || (r.gauge && r.goal)) return suggestedReportHeight(r);
    const top = r.subtitle ? 66 : 50;
    const lines = (r.compare ? 1 : 0) + (r.delta ? 1 : 0);
    return Math.round(top + valueSize + 4 + (lines > 0 ? 22 + (lines - 1) * 20 : 0) + (r.goal ? 34 : 0) + 22);
}

const DEFAULT_FONT = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function esc(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Recorta un texto al ancho disponible (estimado por tamaño de letra). */
export function fitText(text: string, maxWidth: number, size: number): string {
    const max = Math.max(1, Math.floor(maxWidth / (size * 0.56)));
    return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`;
}

const n2 = (v: number): string => (Math.round(v * 10) / 10).toString();

interface Ctx {
    W: number;
    H: number;
    t: ReportSvgTheme;
    font: string;
    pad: number;
    top: number;
    bottom: number;
    out: string[];
    valueSize?: number;
}

function text(c: Ctx, x: number, y: number, s: string, o: { size?: number; weight?: number; fill?: string; anchor?: 'start' | 'middle' | 'end'; maxWidth?: number; font?: string } = {}): void {
    const size = o.size ?? 12;
    // v0.1.488 — las fuentes del PDF (subconjunto latino) no traen «→»: sale un cuadrito.
    const safe = s.replace(/→/g, '›');
    const value = o.maxWidth !== undefined ? fitText(safe, o.maxWidth, size) : safe;
    c.out.push(
        `<text x="${n2(x)}" y="${n2(y)}" font-family="${esc(o.font ?? c.font)}" font-size="${size}"${o.weight ? ` font-weight="${o.weight}"` : ''} fill="${esc(o.fill ?? c.t.text)}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''}>${esc(value)}</text>`,
    );
}

function rect(c: Ctx, x: number, y: number, w: number, h: number, fill: string, o: { rx?: number; opacity?: number; stroke?: string } = {}): void {
    if (w <= 0 || h <= 0) return;
    c.out.push(
        `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}"${o.rx ? ` rx="${o.rx}"` : ''} fill="${esc(fill)}"${o.opacity !== undefined ? ` fill-opacity="${o.opacity}"` : ''}${o.stroke ? ` stroke="${esc(o.stroke)}"` : ''}/>`,
    );
}

function line(c: Ctx, x1: number, y1: number, x2: number, y2: number, stroke: string, o: { width?: number; dash?: string; opacity?: number } = {}): void {
    c.out.push(
        `<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke="${esc(stroke)}" stroke-width="${o.width ?? 1}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}${o.opacity !== undefined ? ` stroke-opacity="${o.opacity}"` : ''}/>`,
    );
}

/** Leyenda en una o varias líneas; devuelve la altura que ocupó. */
function legend(c: Ctx, items: Array<{ label: string; color: string }>, x0: number, y0: number, maxX: number): number {
    let x = x0;
    let y = y0;
    for (const it of items) {
        const label = fitText(it.label, 150, 11);
        const w = 14 + label.length * 11 * 0.56 + 14;
        if (x + w > maxX && x > x0) {
            x = x0;
            y += 16;
        }
        rect(c, x, y - 8, 9, 9, it.color, { rx: 2 });
        text(c, x + 13, y, label, { size: 11, fill: c.t.muted });
        x += w;
    }
    return y - y0 + 16;
}

/** Arco de dona entre dos ángulos (radianes, 0 = arriba, sentido horario). */
function arcPath(cx: number, cy: number, r: number, ri: number, a0: number, a1: number): string {
    const p = (rad: number, a: number): string => `${n2(cx + rad * Math.sin(a))},${n2(cy - rad * Math.cos(a))}`;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M ${p(r, a0)} A ${n2(r)} ${n2(r)} 0 ${large} 1 ${p(r, a1)} L ${p(ri, a1)} A ${n2(ri)} ${n2(ri)} 0 ${large} 0 ${p(ri, a0)} Z`;
}

function heat(alpha: number): string {
    return alpha.toFixed(2);
}

export function widgetReportSvg(report: WidgetReport, opts: ReportSvgOptions): string {
    const W = Math.max(200, Math.round(opts.width));
    const H = Math.max(120, Math.round(opts.height));
    const t = opts.theme ?? REPORT_LIGHT_THEME;
    const c: Ctx = { W, H, t, font: opts.font ?? DEFAULT_FONT, pad: 20, top: 0, bottom: H - 16, out: [], ...(opts.valueSize ? { valueSize: opts.valueSize } : {}) };
    if (opts.card) rect(c, 0.5, 0.5, W - 1, H - 1, t.background, { rx: 10, stroke: t.border });
    else rect(c, 0, 0, W, H, t.background);
    if (opts.bare) {
        c.top = 12;
    } else {
        const dateW = opts.dateText ? opts.dateText.length * 11 * 0.56 + 12 : 0;
        text(c, c.pad, 30, report.title, { size: 15, weight: 700, maxWidth: W - c.pad * 2 - dateW, font: opts.titleFont });
        if (opts.dateText) text(c, W - c.pad, 30, opts.dateText, { size: 11, fill: t.muted, anchor: 'end' });
        if (report.subtitle) text(c, c.pad, 48, report.subtitle, { size: 11, fill: t.muted, maxWidth: W - c.pad * 2 });
        c.top = report.subtitle ? 66 : 50;
    }
    switch (report.kind) {
        case 'kpi':
            drawKpi(c, report);
            break;
        case 'categories':
            if (report.chart === 'pie') drawDonut(c, report);
            else if (report.chart === 'line' || report.chart === 'area') {
                if (report.hero) drawHero(c, report, report.hero);
                drawTrend(c, report);
            } else if (report.shape === 'slope') drawSlope(c, report);
            else if (report.shape === 'list') drawBarList(c, report);
            else drawBars(c, report);
            break;
        case 'stacked':
            if (report.shape === 'tracker') drawTracker(c, report);
            else drawStacked(c, report);
            break;
        case 'table':
            drawTableTotals(c, report);
            drawTable(c, report.columns, report.rows);
            break;
        case 'pivot':
            drawPivot(c, report);
            break;
        case 'forecast':
            drawForecast(c, report);
            break;
        case 'insights':
            drawInsights(c, report);
            break;
        case 'heatmap':
            drawHeatmap(c, report);
            break;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${c.out.join('')}</svg>`;
}

function emptyNote(c: Ctx): void {
    text(c, c.W / 2, (c.top + c.bottom) / 2, 'Sin datos.', { size: 12, fill: c.t.muted, anchor: 'middle' });
}

const GOOD = '#10b77f';
const WARN = '#f59f0a';
const BAD = '#e84a6f';

function drawKpi(c: Ctx, r: Extract<WidgetReport, { kind: 'kpi' }>): void {
    const bodyH = c.bottom - c.top;
    if (r.gauge && r.goal && r.shape === 'ring') return drawRing(c, r, r.goal);
    if (r.gauge && r.goal && r.shape === 'bar') return drawGaugeBar(c, r, r.goal);
    if (r.gauge && r.goal) {
        const pct = Math.max(0, r.goal.pct);
        const cx = c.W / 2;
        const rad = Math.max(30, Math.min(c.W * 0.32, bodyH * 0.62));
        const cy = c.top + rad + 8;
        const sw = Math.max(10, rad * 0.18);
        const color = pct >= 100 ? GOOD : pct >= 50 ? WARN : BAD;
        const arc = (frac: number): string => {
            const a = Math.PI * Math.min(1, frac);
            const x = cx - rad * Math.cos(a);
            const y = cy - rad * Math.sin(a);
            return `M ${n2(cx - rad)},${n2(cy)} A ${n2(rad)} ${n2(rad)} 0 0 1 ${n2(x)},${n2(y)}`;
        };
        c.out.push(`<path d="${arc(1)}" fill="none" stroke="${esc(c.t.border)}" stroke-width="${n2(sw)}" stroke-linecap="round"/>`);
        if (pct > 0) c.out.push(`<path d="${arc(pct / 100)}" fill="none" stroke="${color}" stroke-width="${n2(sw)}" stroke-linecap="round"/>`);
        text(c, cx, cy - rad * 0.15, `${Math.round(pct)}%`, { size: Math.round(Math.min(34, rad * 0.45)), weight: 700, anchor: 'middle' });
        text(c, cx, cy + 18, `${r.valueText} / ${r.goal.text}`, { size: 12, fill: c.t.muted, anchor: 'middle', maxWidth: c.W - 2 * c.pad });
        return;
    }
    const size = c.valueSize ?? Math.round(Math.max(22, Math.min(44, bodyH * 0.38, (c.W - 2 * c.pad) / Math.max(4, r.valueText.length * 0.62))));
    const y = c.top + size + 4;
    text(c, c.pad, y, r.valueText, { size, weight: 700 });
    let y2 = y + 22;
    if (r.compare) {
        // v0.1.462 — «+12 % vs. mes anterior ($1.200)».
        const fill = toneFill(c, r.compare.tone);
        text(c, c.pad, y2, r.compare.deltaText, { size: 12, weight: 700, fill });
        text(c, c.pad + r.compare.deltaText.length * 12 * 0.6 + 8, y2, `${r.compare.short} (${r.compare.previousText})`, {
            size: 11,
            fill: c.t.muted,
            maxWidth: c.W - c.pad * 2 - r.compare.deltaText.length * 8,
        });
        y2 += 20;
    }
    if (r.delta) {
        const pct = r.delta.pct;
        const up = pct !== null && pct > 0;
        const down = pct !== null && pct < 0;
        // ↑ ↓ (no ▲ ▼): las fuentes del PDF no traen los triángulos.
        const label = pct === null ? '—' : `${up ? '↑' : down ? '↓' : '•'} ${Math.abs(Math.round(pct * 10) / 10)}%`;
        text(c, c.pad, y2, label, { size: 12, weight: 700, fill: up ? GOOD : down ? BAD : c.t.muted });
        text(c, c.pad + label.length * 12 * 0.6 + 8, y2, `vs. ${r.delta.previousText}${r.delta.periodDays ? ` (${r.delta.periodDays} días antes)` : ''}`, {
            size: 11,
            fill: c.t.muted,
            maxWidth: c.W - c.pad * 2 - label.length * 8,
        });
        y2 += 20;
    }
    if (r.goal) {
        const w = c.W - c.pad * 2;
        const pct = Math.max(0, Math.min(100, r.goal.pct));
        rect(c, c.pad, y2 - 4, w, 8, c.t.border, { rx: 4 });
        rect(c, c.pad, y2 - 4, (w * pct) / 100, 8, r.goal.pct >= 100 ? GOOD : WARN, { rx: 4 });
        text(c, c.pad, y2 + 20, `${Math.round(r.goal.pct)}% de la meta (${r.goal.text})`, { size: 11, fill: c.t.muted });
    }
}

/** v0.1.462 — Color de una variación. */
function toneFill(c: Ctx, tone: 'good' | 'bad' | 'neutral' | undefined): string {
    return tone === 'good' ? GOOD : tone === 'bad' ? BAD : c.t.muted;
}

/** v0.1.462 — «Este mes vs. mes anterior», arriba del gráfico; devuelve lo que ocupó. */
function compareCaption(c: Ctx, cmp: { label: string; detail: string } | null): number {
    if (!cmp) return 0;
    text(c, c.pad, c.top + 12, `${cmp.label}${cmp.detail && cmp.detail !== cmp.label ? ` · ${cmp.detail}` : ''}`, { size: 10, fill: c.t.muted, maxWidth: c.W - c.pad * 2 });
    return 18;
}

function drawBars(c: Ctx, r: Extract<WidgetReport, { kind: 'categories' }>): void {
    if (r.rows.length === 0) return emptyNote(c);
    c.top += compareCaption(c, r.compare);
    const rowH = 24;
    const fit = Math.max(1, Math.floor((c.bottom - c.top) / rowH));
    const rows = r.rows.length > fit ? r.rows.slice(0, fit - 1) : r.rows;
    const rest = r.rows.length - rows.length;
    const labelW = Math.min(180, (c.W - c.pad * 2) * 0.32);
    const valueW = Math.min(110, Math.max(...rows.map((x) => x.text.length)) * 11 * 0.6 + 8);
    const x0 = c.pad + labelW + 8;
    const barW = Math.max(20, c.W - c.pad - valueW - x0);
    const max = Math.max(...rows.map((x) => Math.max(x.value, x.previous ?? 0)), 1);
    const withCmp = r.compare !== null;
    // v0.1.487 (ADR-S117) — Informe: si las barras son de UN color, la mayor resaltada y el resto en gris.
    const oneColor = rows.every((x) => x.color === rows[0]?.color);
    const hiValue = Math.max(...rows.map((x) => x.value));
    rows.forEach((row, i) => {
        const y = c.top + i * rowH;
        const isHi = row.value === hiValue;
        text(c, c.pad, y + 15, row.label, { size: 11, fill: c.t.text, maxWidth: labelW, ...(c.t.highlight && oneColor && isHi ? { weight: 700 } : {}) });
        const w = (Math.max(0, row.value) / max) * barW;
        const barH = withCmp ? 11 : 15;
        // v0.1.480 (ADR-S116) — como en la app: desde la izquierda, sin fondo
        // gris detrás (también el embudo, antes centrado).
        const fill = c.t.highlight && oneColor && r.chart === 'bar' ? (isHi ? c.t.accent : DIM) : row.color;
        rect(c, x0, y + 4, Math.max(w, 2), barH, fill, { rx: 3 });
        if (withCmp) {
            // La barra de antes: delgada y tenue, debajo.
            const pw = (Math.max(0, row.previous ?? 0) / max) * barW;
            if (r.chart === 'funnel') rect(c, x0 + (barW - pw) / 2, y + 17, pw, 4, c.t.muted, { rx: 2, opacity: 0.55 });
            else rect(c, x0, y + 17, pw, 4, c.t.muted, { rx: 2, opacity: 0.55 });
            text(c, c.W - c.pad, y + 11, row.text, { size: 11, weight: 700, anchor: 'end' });
            text(c, c.W - c.pad, y + 22, row.deltaText ?? '', { size: 9, weight: 700, anchor: 'end', fill: toneFill(c, row.tone) });
        } else {
            text(c, c.W - c.pad, y + 15, row.text, { size: 11, weight: 700, anchor: 'end' });
        }
    });
    if (rest > 0) text(c, c.pad, c.top + rows.length * rowH + 15, `y ${rest} más…`, { size: 11, fill: c.t.muted });
}

/** v0.1.500 — La torta angosta: barra repartida con los porcentajes y la lista debajo. */
function drawSplitList(c: Ctx, rows: Extract<WidgetReport, { kind: 'categories' }>['rows']): void {
    const total = rows.reduce((s, x) => s + x.value, 0) || 1;
    const w = c.W - c.pad * 2;
    const barY = c.top + 2;
    let x = c.pad;
    rows.forEach((row) => {
        const seg = (row.value / total) * w;
        const pct = `${Math.round((row.value / total) * 100)} %`;
        rect(c, x, barY, Math.max(0, seg - 2), 20, row.color, { rx: 4 });
        if (seg > pct.length * 6.2 + 8) text(c, x + (seg - 2) / 2, barY + 14, pct, { size: 10, weight: 700, fill: '#ffffff', anchor: 'middle' });
        x += seg;
    });
    const rowH = 22;
    const y0 = barY + 20 + 10;
    const fit = Math.max(1, Math.floor((c.bottom - y0) / rowH));
    const shown = rows.length > fit ? rows.slice(0, fit - 1) : rows;
    shown.forEach((row, i) => {
        const y = y0 + i * rowH + 15;
        const pct = `${Math.round((row.value / total) * 100)} %`;
        rect(c, c.pad, y - 9, 9, 9, row.color, { rx: 2 });
        text(c, c.W - c.pad, y, pct, { size: 10, fill: c.t.muted, anchor: 'end' });
        const vx = c.W - c.pad - 34;
        text(c, vx, y, row.text, { size: 11, weight: 700, anchor: 'end' });
        text(c, c.pad + 16, y, row.label, { size: 11, maxWidth: Math.max(30, vx - row.text.length * 6.6 - 10 - c.pad - 16) });
        if (i < shown.length - 1) line(c, c.pad, y + 7, c.W - c.pad, y + 7, c.t.border, { opacity: 0.6 });
    });
    if (shown.length < rows.length) text(c, c.pad, y0 + shown.length * rowH + 15, `y ${rows.length - shown.length} más…`, { size: 11, fill: c.t.muted });
}

function drawDonut(c: Ctx, r: Extract<WidgetReport, { kind: 'categories' }>): void {
    const rows = r.rows.filter((x) => x.value > 0);
    if (rows.length === 0) return emptyNote(c);
    const bodyH = c.bottom - c.top;
    // v0.1.500 — angosto (la leyenda no entra al lado): como en la app, la
    // barra repartida arriba y la lista con cifra y porcentaje debajo.
    if (c.W - c.pad * 2 - Math.max(30, Math.min(bodyH / 2 - 4, (c.W - c.pad * 2) * 0.24)) * 2 - 24 < 170) return drawSplitList(c, rows);
    const R = Math.max(30, Math.min(bodyH / 2 - 4, (c.W - c.pad * 2) * 0.24));
    const ri = R * 0.62;
    const cx = c.pad + R;
    const cy = c.top + bodyH / 2;
    const total = rows.reduce((s, x) => s + x.value, 0);
    let a = 0;
    for (const row of rows) {
        const span = (row.value / total) * Math.PI * 2;
        if (span >= Math.PI * 2 - 1e-6) {
            c.out.push(`<path d="${arcPath(cx, cy, R, ri, 0, Math.PI)}" fill="${esc(row.color)}"/>`);
            c.out.push(`<path d="${arcPath(cx, cy, R, ri, Math.PI, Math.PI * 2 - 1e-4)}" fill="${esc(row.color)}"/>`);
        } else {
            c.out.push(`<path d="${arcPath(cx, cy, R, ri, a, a + span)}" fill="${esc(row.color)}"/>`);
        }
        a += span;
    }
    text(c, cx, cy + 4, r.totalText, { size: Math.round(Math.min(18, ri * 0.45)), weight: 700, anchor: 'middle', maxWidth: ri * 1.7 });
    text(c, cx, cy + 18, 'Total', { size: 10, fill: c.t.muted, anchor: 'middle' });
    const lx = cx + R + 24;
    const lw = c.W - c.pad - lx;
    const rowH = 18;
    const fit = Math.max(1, Math.floor(bodyH / rowH));
    const shown = rows.length > fit ? rows.slice(0, fit - 1) : rows;
    const y0 = cy - (Math.min(rows.length, fit) * rowH) / 2 + 12;
    shown.forEach((row, i) => {
        const y = y0 + i * rowH;
        rect(c, lx, y - 9, 10, 10, row.color, { rx: 2 });
        const pct = `${Math.round((row.value / total) * 100)}%`;
        const valueText = row.deltaText !== undefined ? `${row.text} · ${row.deltaText}` : `${row.text} · ${pct}`;
        // v0.1.499 — con aire entre el nombre y la cifra (antes se montaban: «Web07 · 25%»).
        text(c, lx + 16, y, row.label, { size: 11, fill: c.t.text, maxWidth: Math.max(30, lw - 16 - valueText.length * 6.6 - 14) });
        text(c, c.W - c.pad, y, valueText, { size: 11, fill: c.t.muted, anchor: 'end' });
    });
    if (shown.length < rows.length) text(c, lx, y0 + shown.length * rowH, `y ${rows.length - shown.length} más…`, { size: 11, fill: c.t.muted });
}

function drawTrend(c: Ctx, r: Extract<WidgetReport, { kind: 'categories' }>): void {
    if (r.trend && r.trend.length > 0) return drawComparedTrend(c, r, r.trend);
    const pts = r.rows;
    if (pts.length === 0) return emptyNote(c);
    const left = c.pad;
    const right = c.W - c.pad;
    const band = notesBand(r.notes);
    const top = c.top + 12 + band;
    const bottom = c.bottom - 16;
    const max = Math.max(...pts.map((p) => p.value), 1);
    const xAt = (i: number): number => (pts.length === 1 ? (left + right) / 2 : left + (i / (pts.length - 1)) * (right - left));
    const yAt = (v: number): number => bottom - (Math.max(0, v) / max) * (bottom - top);
    for (const f of [0.25, 0.5, 0.75]) line(c, left, yAt(max * f), right, yAt(max * f), c.t.border, { opacity: 0.8 });
    const maxRow = pts.find((p) => p.value === max);
    text(c, right, top - 2, maxRow?.text ?? '', { size: 10, fill: c.t.muted, anchor: 'end' });
    const poly = pts.map((p, i) => `${n2(xAt(i))},${n2(yAt(p.value))}`).join(' ');
    if (r.chart === 'area' && pts.length > 1) {
        c.out.push(`<path d="M ${n2(xAt(0))},${n2(bottom)} L ${poly.split(' ').join(' L ')} L ${n2(xAt(pts.length - 1))},${n2(bottom)} Z" fill="${esc(c.t.accent)}" fill-opacity="0.18"/>`);
    }
    c.out.push(`<path d="${svgLine(pts.map((p, i) => ({ x: xAt(i), y: yAt(p.value) })), c.t.smooth === true)}" fill="none" stroke="${esc(c.t.accent)}" stroke-width="${c.t.highlight ? 3 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
    pts.forEach((p, i) => c.out.push(`<circle cx="${n2(xAt(i))}" cy="${n2(yAt(p.value))}" r="2.5" fill="${esc(c.t.accent)}"/>`));
    drawNotes(c, r.notes, xAt, top - band - 6, bottom);
    text(c, left, c.bottom, pts[0]!.label, { size: 10, fill: c.t.muted });
    if (pts.length > 1) text(c, right, c.bottom, pts[pts.length - 1]!.label, { size: 10, fill: c.t.muted, anchor: 'end' });
}

/** v0.1.462 — La serie actual (sólida) y la anterior (punteada), alineadas por posición. */
function drawComparedTrend(c: Ctx, r: Extract<WidgetReport, { kind: 'categories' }>, pts: NonNullable<Extract<WidgetReport, { kind: 'categories' }>['trend']>): void {
    const legendH = legend(c, [
        { label: r.compare?.label.split(' vs. ')[0] ?? 'Ahora', color: c.t.accent },
        { label: r.compare?.short.replace(/^vs\. /, '') ?? 'Antes', color: c.t.muted },
    ], c.pad, c.top + 10, c.W - c.pad);
    const left = c.pad;
    const right = c.W - c.pad;
    const band = notesBand(r.notes);
    const top = c.top + legendH + 8 + band;
    const bottom = c.bottom - 16;
    const max = Math.max(...pts.map((p) => Math.max(p.value ?? 0, p.previous ?? 0)), 1);
    const n = pts.length;
    const xAt = (i: number): number => (n === 1 ? (left + right) / 2 : left + (i / (n - 1)) * (right - left));
    const yAt = (v: number): number => bottom - (Math.max(0, v) / max) * (bottom - top);
    for (const f of [0.25, 0.5, 0.75]) line(c, left, yAt(max * f), right, yAt(max * f), c.t.border, { opacity: 0.8 });
    const segment = (key: 'value' | 'previous'): Array<Array<{ x: number; y: number }>> => {
        const out: Array<Array<{ x: number; y: number }>> = [];
        let cur: Array<{ x: number; y: number }> = [];
        pts.forEach((p, i) => {
            const v = p[key];
            if (v === null) {
                if (cur.length > 0) out.push(cur);
                cur = [];
            } else cur.push({ x: xAt(i), y: yAt(v) });
        });
        if (cur.length > 0) out.push(cur);
        return out;
    };
    const smooth = c.t.smooth === true;
    for (const run of segment('previous')) {
        // v0.1.487 (ADR-S117) — Informe: el año anterior en gris LLENO (no punteado).
        c.out.push(
            c.t.highlight
                ? `<path d="${svgLine(run, smooth)}" fill="none" stroke="${DIM}" stroke-width="2" stroke-linejoin="round"/>`
                : `<path d="${svgLine(run, smooth)}" fill="none" stroke="${esc(c.t.muted)}" stroke-width="1.6" stroke-dasharray="5 4" stroke-linejoin="round"/>`,
        );
    }
    for (const run of segment('value')) {
        c.out.push(`<path d="${svgLine(run, smooth)}" fill="none" stroke="${esc(c.t.accent)}" stroke-width="${c.t.highlight ? 3 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    drawNotes(c, r.notes, xAt, top - band - 4, bottom);
    const first = pts[0]!;
    const last = pts[n - 1]!;
    text(c, left, c.bottom, first.label || first.prevLabel, { size: 10, fill: c.t.muted });
    if (n > 1) text(c, right, c.bottom, last.label || last.prevLabel, { size: 10, fill: c.t.muted, anchor: 'end' });
}

/** v0.1.462 — Pronóstico: el total arriba y, por período, ganado + ponderado sobre el abierto. */
function drawForecast(c: Ctx, r: Extract<WidgetReport, { kind: 'forecast' }>): void {
    const t = r.totals;
    text(c, c.pad, c.top + 26, t.forecastText, { size: 26, weight: 700 });
    text(c, c.pad, c.top + 44, `Ganado ${t.wonText} · Ponderado ${t.weightedText} · Abierto ${t.openText}`, { size: 11, fill: c.t.muted, maxWidth: c.W - c.pad * 2 });
    let top = c.top + 52;
    if (r.compare) {
        text(c, c.pad, top + 12, r.compare.deltaText, { size: 11, weight: 700, fill: toneFill(c, r.compare.tone) });
        text(c, c.pad + r.compare.deltaText.length * 11 * 0.6 + 8, top + 12, `${r.compare.short} (${r.compare.previousText})`, { size: 11, fill: c.t.muted, maxWidth: c.W - c.pad * 2 - 80 });
        top += 18;
    }
    if (r.goal) {
        const w = c.W - c.pad * 2;
        rect(c, c.pad, top + 6, w, 6, c.t.border, { rx: 3 });
        rect(c, c.pad, top + 6, (w * Math.max(0, Math.min(100, r.goal.pct))) / 100, 6, r.goal.pct >= 100 ? GOOD : WARN, { rx: 3 });
        text(c, c.pad, top + 26, `${Math.round(r.goal.pct)}% de la meta (${r.goal.text})`, { size: 10, fill: c.t.muted });
        top += 30;
    }
    top += legend(c, [
        { label: 'Ganado', color: GOOD },
        { label: 'Ponderado', color: c.t.accent },
        { label: 'Abierto', color: c.t.border },
    ], c.pad, top + 14, c.W - c.pad) + 4;
    if (r.buckets.length === 0) return;
    const rowH = 24;
    const fit = Math.max(1, Math.floor((c.bottom - top) / rowH));
    const rows = r.buckets.slice(0, fit);
    const labelW = Math.min(110, (c.W - c.pad * 2) * 0.22);
    const valueW = Math.min(110, Math.max(...rows.map((b) => b.forecastText.length)) * 11 * 0.6 + 8);
    const x0 = c.pad + labelW + 8;
    const barW = Math.max(20, c.W - c.pad - valueW - x0);
    const max = Math.max(...rows.map((b) => b.won + b.open), 1);
    rows.forEach((b, i) => {
        const y = top + i * rowH;
        text(c, c.pad, y + 15, b.label, { size: 11, fill: c.t.muted, maxWidth: labelW });
        rect(c, x0, y + 4, ((b.won + b.open) / max) * barW, 15, c.t.border, { rx: 3, opacity: 0.7 });
        rect(c, x0, y + 4, (b.won / max) * barW, 15, GOOD, { rx: 3 });
        rect(c, x0 + (b.won / max) * barW, y + 4, (b.weighted / max) * barW, 15, c.t.accent, { opacity: 0.85 });
        text(c, c.W - c.pad, y + 15, b.forecastText, { size: 11, weight: 700, anchor: 'end' });
    });
}

function drawStacked(c: Ctx, r: Extract<WidgetReport, { kind: 'stacked' }>): void {
    if (r.groups.length === 0 || r.series.length === 0) return emptyNote(c);
    const legendH = legend(c, r.series.map((s) => ({ label: s.label, color: s.color })), c.pad, c.top + 10, c.W - c.pad);
    const top = c.top + legendH + 6;
    const sums = r.groups.map((g) => g.values.reduce((s, v) => s + Math.max(0, v), 0));
    const maxStack = Math.max(...sums, 1);
    const maxValue = Math.max(...r.groups.flatMap((g) => g.values), 1);
    const frac = (gi: number, v: number): number =>
        r.mode === 'grouped' ? Math.max(0, v) / maxValue : r.percent ? (sums[gi]! > 0 ? Math.max(0, v) / sums[gi]! : 0) : Math.max(0, v) / maxStack;

    if (r.chart !== 'bar') {
        // Área/línea apilada (o superpuesta).
        const left = c.pad;
        const right = c.W - c.pad;
        const bottom = c.bottom - 16;
        const n = r.groups.length;
        const xAt = (i: number): number => (n === 1 ? (left + right) / 2 : left + (i / (n - 1)) * (right - left));
        const yAt = (f: number): number => bottom - f * (bottom - top);
        const acc = r.groups.map(() => 0);
        r.series.forEach((s, si) => {
            const lows = r.groups.map((_, gi) => (r.mode === 'stacked' ? acc[gi]! : 0));
            const highs = r.groups.map((g, gi) => lows[gi]! + frac(gi, g.values[si] ?? 0));
            if (r.mode === 'stacked') r.groups.forEach((_, gi) => (acc[gi] = highs[gi]!));
            const topPts = highs.map((h, gi) => `${n2(xAt(gi))},${n2(yAt(h))}`);
            const lowPts = lows.map((l, gi) => `${n2(xAt(gi))},${n2(yAt(l))}`).reverse();
            if (n > 1 && (r.mode === 'stacked' || r.chart === 'area')) {
                c.out.push(`<path d="M ${topPts.join(' L ')} L ${lowPts.join(' L ')} Z" fill="${esc(s.color)}" fill-opacity="${r.mode === 'stacked' ? 0.45 : 0.12}"/>`);
            }
            c.out.push(`<polyline points="${topPts.join(' ')}" fill="none" stroke="${esc(s.color)}" stroke-width="2" stroke-linejoin="round"/>`);
        });
        text(c, left, c.bottom, r.groups[0]!.label, { size: 10, fill: c.t.muted });
        if (n > 1) text(c, right, c.bottom, r.groups[n - 1]!.label, { size: 10, fill: c.t.muted, anchor: 'end' });
        return;
    }

    if (r.vertical) {
        const n = r.groups.length;
        const area = c.W - c.pad * 2;
        const colW = area / n;
        const barW = Math.max(4, colW * 0.7);
        const bottom = c.bottom - 16;
        const h = bottom - (top + 14);
        r.groups.forEach((g, gi) => {
            const x = c.pad + gi * colW + (colW - barW) / 2;
            text(c, x + barW / 2, top + 10, g.totalText, { size: 10, weight: 700, anchor: 'middle', maxWidth: colW });
            if (r.mode === 'stacked') {
                let y = bottom;
                g.values.forEach((v, si) => {
                    const hh = frac(gi, v) * h;
                    y -= hh;
                    rect(c, x, y, barW, hh, r.series[si]!.color);
                });
            } else {
                const each = barW / r.series.length;
                g.values.forEach((v, si) => {
                    const hh = frac(gi, v) * h;
                    rect(c, x + si * each, bottom - hh, Math.max(1, each - 1), hh, r.series[si]!.color);
                });
            }
            text(c, x + barW / 2, c.bottom, g.label, { size: 10, fill: c.t.muted, anchor: 'middle', maxWidth: colW });
        });
        return;
    }

    const rowH = r.mode === 'grouped' ? Math.max(22, r.series.length * 6 + 10) : 24;
    const fit = Math.max(1, Math.floor((c.bottom - top) / rowH));
    const groups = r.groups.length > fit ? r.groups.slice(0, fit - 1) : r.groups;
    const labelW = Math.min(170, (c.W - c.pad * 2) * 0.3);
    const valueW = Math.min(100, Math.max(...groups.map((g) => g.totalText.length)) * 11 * 0.6 + 8);
    const x0 = c.pad + labelW + 8;
    const barW = Math.max(20, c.W - c.pad - valueW - x0);
    groups.forEach((g, gi) => {
        const y = top + gi * rowH;
        text(c, c.pad, y + 15, g.label, { size: 11, fill: c.t.muted, maxWidth: labelW });
        if (r.mode === 'stacked') {
            let x = x0;
            g.values.forEach((v, si) => {
                const w = frac(gi, v) * barW;
                rect(c, x, y + 4, w, 15, r.series[si]!.color);
                x += w;
            });
        } else {
            const each = (rowH - 8) / r.series.length;
            g.values.forEach((v, si) => rect(c, x0, y + 4 + si * each, frac(gi, v) * barW, Math.max(1, each - 1), r.series[si]!.color));
        }
        text(c, c.W - c.pad, y + 15, g.totalText, { size: 11, weight: 700, anchor: 'end' });
    });
    if (groups.length < r.groups.length) text(c, c.pad, top + groups.length * rowH + 15, `y ${r.groups.length - groups.length} más…`, { size: 11, fill: c.t.muted });
}

/** v0.1.462 — Los totales comparados de una tabla, al pie. */
function drawTableTotals(c: Ctx, r: Extract<WidgetReport, { kind: 'table' }>): void {
    if (!r.totals || r.totals.length === 0) return;
    const rowH = 18;
    const h = (r.totals.length + 1) * rowH + 6;
    const y0 = c.bottom - h;
    line(c, c.pad, y0, c.W - c.pad, y0, c.t.border);
    text(c, c.pad, y0 + 13, r.compare ? `Totales · ${r.compare.label}` : 'Totales', { size: 10, weight: 700, fill: c.t.muted, maxWidth: c.W - c.pad * 2 });
    r.totals.forEach((t, i) => {
        const y = y0 + (i + 2) * rowH - 4;
        text(c, c.pad, y, t.label, { size: 11, maxWidth: (c.W - c.pad * 2) * 0.4 });
        text(c, c.W - c.pad - 150, y, t.valueText, { size: 11, weight: 700, anchor: 'end' });
        text(c, c.W - c.pad - 60, y, t.previousText, { size: 11, fill: c.t.muted, anchor: 'end' });
        text(c, c.W - c.pad, y, t.deltaText, { size: 11, weight: 700, anchor: 'end', fill: toneFill(c, t.tone) });
    });
    c.bottom = y0 - 4;
}

function drawTable(c: Ctx, columns: string[], rows: string[][]): void {
    if (rows.length === 0) return emptyNote(c);
    const rowH = 22;
    const fit = Math.max(1, Math.floor((c.bottom - c.top) / rowH) - 1);
    const shown = rows.length > fit ? rows.slice(0, fit - 1) : rows;
    // v0.1.499 — cada columna con el ancho que pide su contenido (antes, todas
    // iguales: «1 %» ocupaba lo mismo que el nombre del cliente y todo se cortaba).
    const avail = c.W - c.pad * 2;
    const size = columns.length >= 7 ? 10 : 11;
    // Montos, fechas y porcentajes se leen completos: llevan su ancho primero;
    // las columnas de texto se reparten lo que queda (y se recortan ellas).
    const charW = size * 0.56;
    const numeric = columns.map((_, i) => shown.length > 0 && shown.every((r) => /^[^A-Za-zÁÉÍÓÚáéíóúñÑ]*(USD|COP|EUR|MXN)?[^A-Za-zÁÉÍÓÚáéíóúñÑ]*$/.test(r[i] ?? '')));
    const need = columns.map((col, i) => Math.min(numeric[i] ? 18 : 30, Math.max(4, col.length * (numeric[i] ? 0.5 : 0.85), ...shown.map((r) => (r[i] ?? '').length))));
    const fixed = need.reduce((a, n, i) => a + (numeric[i] ? n * charW + 8 : 0), 0);
    const textSum = need.reduce((a, n, i) => a + (numeric[i] ? 0 : n), 0);
    const widths =
        fixed <= avail * 0.7 && textSum > 0
            ? need.map((n, i) => (numeric[i] ? n * charW + 8 : ((avail - fixed) * n) / textSum))
            : need.map((n) => (avail * n) / (need.reduce((a, b) => a + b, 0) || 1));
    const xs = widths.map((_, i) => c.pad + widths.slice(0, i).reduce((a, b) => a + b, 0));
    columns.forEach((col, i) => text(c, xs[i]!, c.top + 14, col, { size: 10, weight: 700, fill: c.t.muted, maxWidth: widths[i]! - 6 }));
    line(c, c.pad, c.top + 20, c.W - c.pad, c.top + 20, c.t.border);
    shown.forEach((row, ri) => {
        const y = c.top + 20 + (ri + 1) * rowH;
        row.forEach((cell, i) => {
            if (xs[i] !== undefined) text(c, xs[i]!, y - 6, cell, { size, maxWidth: widths[i]! - 6 });
        });
        line(c, c.pad, y, c.W - c.pad, y, c.t.border, { opacity: 0.6 });
    });
    if (shown.length < rows.length) text(c, c.pad, c.top + 20 + (shown.length + 1) * rowH - 6, `y ${rows.length - shown.length} más…`, { size: 11, fill: c.t.muted });
}

function drawPivot(c: Ctx, r: Extract<WidgetReport, { kind: 'pivot' }>): void {
    if (r.rows.length === 0) return emptyNote(c);
    c.top += compareCaption(c, r.compare);
    const extra = r.compare ? 2 : 0;
    const rowH = 22;
    const fitRows = Math.max(1, Math.floor((c.bottom - c.top) / rowH) - 2);
    const rows = r.rows.length > fitRows ? r.rows.slice(0, fitRows) : r.rows;
    const firstW = Math.min(170, (c.W - c.pad * 2) * 0.28);
    const area = c.W - c.pad * 2 - firstW;
    const colW = Math.max(56, area / (r.cols.length + 1 + extra));
    const maxCols = Math.max(1, Math.floor(area / colW) - 1 - extra);
    const cols = r.cols.slice(0, maxCols);
    const xCol = (i: number): number => c.pad + firstW + (i + 1) * colW;
    text(c, c.pad, c.top + 14, r.rowHeader, { size: 10, weight: 700, fill: c.t.muted, maxWidth: firstW - 6 });
    cols.forEach((col, i) => text(c, xCol(i) - 4, c.top + 14, col.label, { size: 10, weight: 700, fill: c.t.muted, anchor: 'end', maxWidth: colW - 6 }));
    const totalX = xCol(cols.length);
    text(c, totalX - 4, c.top + 14, 'Total', { size: 10, weight: 700, anchor: 'end' });
    if (extra) {
        text(c, totalX + colW - 4, c.top + 14, 'Antes', { size: 10, weight: 700, fill: c.t.muted, anchor: 'end' });
        text(c, totalX + colW * 2 - 4, c.top + 14, 'Var.', { size: 10, weight: 700, fill: c.t.muted, anchor: 'end' });
    }
    line(c, c.pad, c.top + 20, c.W - c.pad, c.top + 20, c.t.border);
    const span = r.max - Math.min(r.min, 0);
    rows.forEach((row, ri) => {
        const y = c.top + 20 + (ri + 1) * rowH;
        text(c, c.pad, y - 6, row.label, { size: 11, maxWidth: firstW - 6 });
        cols.forEach((_, ci) => {
            const cell = row.cells[ci]!;
            if (r.heatmap && cell.value !== null && span > 0) {
                const alpha = 0.06 + Math.max(0, Math.min(1, (cell.value - Math.min(r.min, 0)) / span)) * 0.44;
                c.out.push(`<rect x="${n2(xCol(ci) - colW)}" y="${n2(y - rowH)}" width="${n2(colW)}" height="${rowH}" fill="${esc(c.t.accent)}" fill-opacity="${heat(alpha)}"/>`);
            }
            text(c, xCol(ci) - 4, y - 6, cell.text, { size: 11, anchor: 'end', maxWidth: colW - 6 });
        });
        text(c, totalX - 4, y - 6, row.totalText, { size: 11, weight: 700, anchor: 'end', maxWidth: colW - 6 });
        if (extra && row.delta) {
            text(c, totalX + colW - 4, y - 6, row.delta.previousText, { size: 11, fill: c.t.muted, anchor: 'end', maxWidth: colW - 6 });
            text(c, totalX + colW * 2 - 4, y - 6, row.delta.deltaText, { size: 11, weight: 700, anchor: 'end', fill: toneFill(c, row.delta.tone), maxWidth: colW - 6 });
        }
        line(c, c.pad, y, c.W - c.pad, y, c.t.border, { opacity: 0.6 });
    });
    const yt = c.top + 20 + (rows.length + 1) * rowH;
    text(c, c.pad, yt - 6, 'Total', { size: 11, weight: 700 });
    cols.forEach((col, ci) => text(c, xCol(ci) - 4, yt - 6, col.totalText, { size: 11, weight: 700, anchor: 'end', maxWidth: colW - 6 }));
    text(c, totalX - 4, yt - 6, r.totalText, { size: 11, weight: 700, anchor: 'end', maxWidth: colW - 6 });
    if (extra && r.compare) {
        text(c, totalX + colW - 4, yt - 6, r.compare.previousText, { size: 11, fill: c.t.muted, anchor: 'end', maxWidth: colW - 6 });
        text(c, totalX + colW * 2 - 4, yt - 6, r.compare.deltaText, { size: 11, weight: 700, anchor: 'end', fill: toneFill(c, r.compare.tone), maxWidth: colW - 6 });
    }
    if (rows.length < r.rows.length || cols.length < r.cols.length) {
        text(c, c.pad, Math.min(c.H - 4, yt + 14), `Se muestran ${rows.length} de ${r.rows.length} filas y ${cols.length} de ${r.cols.length} columnas.`, { size: 10, fill: c.t.muted });
    }
}

/**
 * Alto con el que el widget se lee completo (sin «y N más…» mientras quepa en
 * un tope razonable): la imagen PNG lo usa como mínimo y el PDF como alto de
 * cada gráfico.
 */
export function suggestedReportHeight(report: WidgetReport, opts: { bare?: boolean; max?: number } = {}): number {
    const head = opts.bare ? 16 : report.subtitle ? 70 : 54;
    const max = opts.max ?? 1400;
    let body: number;
    switch (report.kind) {
        case 'insights':
            body = Math.max(1, report.items.length) * 34 + 8;
            break;
        case 'heatmap':
            body = report.hours ? 7 * 20 + 46 : 92;
            break;
        case 'kpi':
            body = report.gauge ? (report.goal && report.shape === 'bar' ? 92 : 170) : 60 + (report.delta ? 22 : 0) + (report.compare ? 20 : 0) + (report.goal ? 36 : 0);
            break;
        case 'forecast':
            body = 90 + (report.compare ? 18 : 0) + (report.goal ? 30 : 0) + Math.max(1, report.buckets.length) * 24;
            break;
        case 'categories':
            body = report.shape === 'slope'
                ? Math.max(170, Math.min(8, report.rows.filter((x) => typeof x.previous === 'number').length) * 30 + 60)
                : report.shape === 'list'
                ? Math.max(1, report.rows.length) * 30 + 16 + (report.compare ? 18 : 0)
                : report.chart === 'pie'
                ? Math.max(200, Math.min(report.rows.length, 14) * 18 + 30)
                : report.chart === 'line' || report.chart === 'area'
                  ? 220 + (report.trend ? 20 : 0) + (report.hero ? (report.hero.previousText ? 64 : 46) : 0)
                  : Math.max(1, report.rows.length) * 24 + 16 + (report.compare ? 18 : 0);
            break;
        case 'stacked': {
            const legendRows = Math.ceil(report.series.length / 4);
            body = report.shape === 'tracker'
                ? 84 + legendRows * 16
                : report.chart !== 'bar' || report.vertical
                ? 240 + legendRows * 16
                : legendRows * 16 + 16 + Math.max(1, report.groups.length) * (report.mode === 'grouped' ? Math.max(22, report.series.length * 6 + 10) : 24);
            break;
        }
        case 'table':
            body = (Math.max(1, report.rows.length) + 2) * 22 + (report.totals ? (report.totals.length + 1) * 18 + 10 : 0);
            break;
        case 'pivot':
            body = (Math.max(1, report.rows.length) + 3) * 22 + 10 + (report.compare ? 18 : 0);
            break;
    }
    return Math.min(max, Math.round(head + body + 16));
}

/** v0.1.487 (ADR-S117) — «Lo más importante»: cada frase con un punto del tono y sus cifras en negrita. */
function drawInsights(c: Ctx, r: Extract<WidgetReport, { kind: 'insights' }>): void {
    if (r.items.length === 0) return emptyNote(c);
    const tone = (t: 'good' | 'bad' | 'neutral'): string => (t === 'good' ? GOOD : t === 'bad' ? BAD : c.t.accent);
    const size = 12;
    const maxW = c.W - c.pad * 2 - 18;
    r.items.forEach((it, i) => {
        const y = c.top + 14 + i * 34;
        c.out.push(`<circle cx="${n2(c.pad + 5)}" cy="${n2(y - 4)}" r="4" fill="${esc(tone(it.tone))}"/>`);
        // Las partes en línea (negrita donde corresponde), cortadas al ancho.
        let used = 0;
        const spans: string[] = [];
        for (const p of it.parts) {
            const w = p.text.length * size * (p.strong ? 0.6 : 0.55);
            if (used + w > maxW) {
                const room = Math.max(0, Math.floor((maxW - used) / (size * 0.56)) - 1);
                if (room > 0) spans.push(`<tspan${p.strong ? ' font-weight="700"' : ''}>${esc(p.text.slice(0, room))}…</tspan>`);
                break;
            }
            spans.push(`<tspan${p.strong ? ' font-weight="700"' : ''}>${esc(p.text)}</tspan>`);
            used += w;
        }
        c.out.push(`<text x="${n2(c.pad + 18)}" y="${n2(y)}" font-family="${esc(c.font)}" font-size="${size}" fill="${esc(c.t.text)}">${spans.join('')}</text>`);
    });
}

const HEAT_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** v0.1.487 (ADR-S117) — Mapa de calor: tonos de un solo color, con el pico en palabras. */
function drawHeatmap(c: Ctx, r: Extract<WidgetReport, { kind: 'heatmap' }>): void {
    if (r.cells.length === 0 || r.peakText === null) return emptyNote(c);
    text(c, c.pad, c.top + 12, `El pico es el ${r.peakText}.`, { size: 12, fill: c.t.text, maxWidth: c.W - c.pad * 2 });
    const max = Math.max(...r.cells.map((x) => x.value), 1);
    const at = (day: number, hour: number | null): number => r.cells.find((x) => x.day === day && x.hour === hour)?.value ?? 0;
    const top = c.top + 26;
    if (!r.hours) {
        const w = (c.W - c.pad * 2 - 6 * 6) / 7;
        HEAT_SHORT.forEach((d, i) => {
            const v = at(i + 1, null);
            const x = c.pad + i * (w + 6);
            rect(c, x, top, w, 34, v > 0 ? c.t.accent : c.t.border, { rx: 4, opacity: v > 0 ? 0.15 + 0.85 * (v / max) : 0.6 });
            text(c, x + w / 2, top + 21, v > 0 ? (r.cells.find((x2) => x2.day === i + 1)?.text ?? '') : '', { size: 10, weight: 700, anchor: 'middle', fill: v / max > 0.6 ? '#ffffff' : c.t.text });
            text(c, x + w / 2, top + 48, d, { size: 10, fill: c.t.muted, anchor: 'middle' });
        });
        return;
    }
    const hoursUsed = r.cells.filter((x) => x.value > 0 && x.hour !== null).map((x) => x.hour!);
    const from = Math.min(8, ...hoursUsed);
    const to = Math.max(18, ...hoursUsed);
    const cols = to - from + 1;
    const labelW = 30;
    const cw = (c.W - c.pad * 2 - labelW) / cols;
    HEAT_SHORT.forEach((d, di) => {
        const y = top + di * 20;
        text(c, c.pad, y + 12, d, { size: 9, fill: c.t.muted });
        for (let h = from; h <= to; h++) {
            const v = at(di + 1, h);
            rect(c, c.pad + labelW + (h - from) * cw + 1, y, cw - 2, 16, v > 0 ? c.t.accent : c.t.border, { rx: 3, opacity: v > 0 ? 0.12 + 0.88 * (v / max) : 0.5 });
        }
    });
    for (let h = from; h <= to; h += 2) text(c, c.pad + labelW + (h - from) * cw + cw / 2, top + 7 * 20 + 10, String(h), { size: 9, fill: c.t.muted, anchor: 'middle' });
}

/** Trazo SVG de una línea: recta o curva suave (Catmull-Rom → Bézier), como en la app. */
function svgLine(r: Array<{ x: number; y: number }>, smooth: boolean): string {
    if (r.length === 0) return '';
    if (!smooth || r.length < 3) return r.map((p, i) => `${i === 0 ? 'M' : 'L'}${n2(p.x)} ${n2(p.y)}`).join(' ');
    let d = `M${n2(r[0]!.x)} ${n2(r[0]!.y)}`;
    for (let i = 0; i < r.length - 1; i++) {
        const p0 = r[i - 1] ?? r[i]!;
        const p1 = r[i]!;
        const p2 = r[i + 1]!;
        const p3 = r[i + 2] ?? p2;
        d += ` C${n2(p1.x + (p2.x - p0.x) / 6)} ${n2(p1.y + (p2.y - p0.y) / 6)} ${n2(p2.x - (p3.x - p1.x) / 6)} ${n2(p2.y - (p3.y - p1.y) / 6)} ${n2(p2.x)} ${n2(p2.y)}`;
    }
    return d;
}

/**
 * v0.1.487 (ADR-S117) — Las notas sobre una tendencia: una línea punteada en
 * el período y el texto arriba (alternando dos alturas si quedan cerca).
 */
function notesBand(notes: ReadonlyArray<unknown> | undefined): number {
    return !notes || notes.length === 0 ? 0 : notes.length > 1 ? 28 : 16;
}

function drawNotes(c: Ctx, notes: ReadonlyArray<{ index: number; text: string }> | undefined, xAt: (i: number) => number, top: number, bottom: number): void {
    if (!notes || notes.length === 0) return;
    let lastX = -Infinity;
    let row = 0;
    for (const n of notes) {
        const x = xAt(n.index);
        row = x - lastX < 120 ? (row + 1) % 2 : 0;
        lastX = x;
        const y = top + 2 + row * 12;
        line(c, x, y + 3, x, bottom, c.t.text, { opacity: 0.45, dash: '3 3' });
        c.out.push(`<circle cx="${n2(x)}" cy="${n2(y + 3)}" r="2.5" fill="${esc(c.t.text)}"/>`);
        const anchor = x > c.W - c.pad - 90 ? 'end' : 'start';
        text(c, anchor === 'end' ? x - 5 : x + 5, y + 6, n.text, { size: 9.5, weight: 600, fill: c.t.text, anchor, maxWidth: 150 });
    }
}

// ── v0.1.488 (ADR-S117) — Las formas nuevas de los widgets, también en el PDF y la imagen ──

/** Ancho aproximado de un texto (las cifras en negrita ocupan ~0,6 del tamaño). */
function approxWidth(s: string, size: number, bold = false): number {
    return s.length * size * (bold ? 0.6 : 0.55);
}

const SLOPE_MUTED = '#98a2b3';

/** «Cifra principal con gráfico»: el total grande, la variación y cuánto era antes; abajo, la tendencia. */
function drawHero(c: Ctx, _r: Extract<WidgetReport, { kind: 'categories' }>, h: NonNullable<Extract<WidgetReport, { kind: 'categories' }>['hero']>): void {
    const size = 30;
    const base = c.top + size + 4;
    text(c, c.pad, base, h.valueText, { size, weight: 700, maxWidth: c.W - c.pad * 2 - 90 });
    if (h.deltaText) {
        const x = c.pad + Math.min(approxWidth(h.valueText, size, true), c.W - c.pad * 2 - 90) + 12;
        const w = approxWidth(h.deltaText, 11, true) + 16;
        const fill = toneFill(c, h.tone);
        rect(c, x, base - 15, w, 20, fill, { rx: 10, opacity: 0.13 });
        text(c, x + w / 2, base - 1, h.deltaText, { size: 11, weight: 700, fill, anchor: 'middle' });
    }
    let used = size + 10;
    if (h.previousText) {
        text(c, c.pad, c.top + used + 12, `${h.beforeLabel ?? 'Antes'}: ${h.previousText}`, { size: 11, fill: c.t.muted, maxWidth: c.W - c.pad * 2 });
        used += 18;
    }
    c.top += used + 4;
}

/** Barras como «Lista»: el nombre adentro de una barra suave y la cifra a la derecha. */
function drawBarList(c: Ctx, r: Extract<WidgetReport, { kind: 'categories' }>): void {
    if (r.rows.length === 0) return emptyNote(c);
    c.top += compareCaption(c, r.compare);
    const rowH = 30;
    const fit = Math.max(1, Math.floor((c.bottom - c.top) / rowH));
    const rows = r.rows.length > fit ? r.rows.slice(0, fit - 1) : r.rows;
    const rest = r.rows.length - rows.length;
    const total = r.rows.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
    const side = (row: (typeof rows)[number]): { text: string; fill: string } =>
        r.compare
            ? { text: row.deltaText && row.deltaText !== '—' ? row.deltaText : '', fill: toneFill(c, row.tone) }
            : { text: `${Math.round((Math.max(0, row.value) / total) * 100)} %`, fill: c.t.muted };
    const sideW = Math.max(...rows.map((x) => approxWidth(side(x).text, 10))) + 6;
    const valueW = Math.min(130, Math.max(...rows.map((x) => approxWidth(x.text, 11.5, true)))) + 8;
    const barMax = Math.max(40, c.W - c.pad * 2 - valueW - sideW - 6);
    const max = Math.max(...rows.map((x) => x.value), 1);
    const oneColor = rows.every((x) => x.color === rows[0]?.color);
    const hiValue = Math.max(...rows.map((x) => x.value));
    rows.forEach((row, i) => {
        const y = c.top + i * rowH;
        const isHi = row.value === hiValue;
        const dim = c.t.highlight === true && oneColor && !isHi;
        rect(c, c.pad, y + 2, Math.max((barMax * Math.max(0, row.value)) / max, 4), rowH - 6, dim ? DIM : row.color, { rx: 6, opacity: dim ? 0.55 : isHi ? 0.3 : 0.16 });
        text(c, c.pad + 10, y + rowH / 2 + 3, row.label, { size: 11.5, weight: isHi ? 700 : 400, fill: c.t.text, maxWidth: barMax - 14 });
        const sd = side(row);
        text(c, c.W - c.pad, y + rowH / 2 + 3, sd.text, { size: 10, fill: sd.fill, anchor: 'end' });
        text(c, c.W - c.pad - sideW, y + rowH / 2 + 3, row.text, { size: 11.5, weight: 700, anchor: 'end' });
    });
    if (rest > 0) text(c, c.pad, c.top + rows.length * rowH + 14, `y ${rest} más…`, { size: 11, fill: c.t.muted });
}

/** «Antes → ahora»: una línea por categoría del valor anterior al actual; lo que más cae, en rojo. */
function drawSlope(c: Ctx, r: Extract<WidgetReport, { kind: 'categories' }>): void {
    const items = r.rows.filter((x) => typeof x.previous === 'number').slice(0, 8);
    if (items.length === 0) return emptyNote(c);
    const [nowLabel, beforeLabel] = (r.compare?.label ?? '').split(' vs. ');
    const T = c.top + 30;
    const B = c.bottom - 8;
    const max = Math.max(1, ...items.flatMap((x) => [x.value, x.previous ?? 0]));
    const y = (v: number): number => T + (B - T) * (1 - Math.max(0, v) / max);
    const lx = Math.max(c.pad + 120, Math.min(c.W * 0.36, c.pad + 220));
    const rx = Math.max(lx + 60, c.W - Math.max(c.pad + 100, Math.min(c.W * 0.3, 170)));
    let worst: { key: string; change: number } | null = null;
    for (const x of items) {
        const p = x.previous ?? 0;
        const ch = p > 0 ? (x.value - p) / p : 0;
        const bad = x.tone === 'bad' || (x.tone === undefined && ch < 0);
        if (bad && ch !== 0 && (worst === null || Math.abs(ch) > Math.abs(worst.change))) worst = { key: x.key, change: ch };
    }
    text(c, lx, c.top + 14, beforeLabel || 'Antes', { size: 10.5, weight: 700, fill: c.t.muted, anchor: 'middle' });
    text(c, rx, c.top + 14, nowLabel || 'Ahora', { size: 10.5, weight: 700, fill: c.t.muted, anchor: 'middle' });
    line(c, lx, T - 8, lx, B, c.t.border);
    line(c, rx, T - 8, rx, B, c.t.border);
    const leftY = spreadLabels(items.map((x) => y(x.previous ?? 0)), 13, T, B);
    const rightY = spreadLabels(items.map((x) => y(x.value)), 13, T, B);
    items.forEach((x, i) => {
        const isWorst = worst !== null && worst.key === x.key;
        const color = isWorst ? BAD : SLOPE_MUTED;
        line(c, lx, y(x.previous ?? 0), rx, y(x.value), color, { width: isWorst ? 3 : 1.6 });
        c.out.push(`<circle cx="${n2(lx)}" cy="${n2(y(x.previous ?? 0))}" r="3.5" fill="${color}"/>`);
        c.out.push(`<circle cx="${n2(rx)}" cy="${n2(y(x.value))}" r="3.5" fill="${color}"/>`);
        const fill = isWorst ? BAD : c.t.text;
        text(c, lx - 8, leftY[i]! + 4, `${x.label} · ${x.previousText ?? ''}`, { size: 10.5, weight: isWorst ? 700 : 400, fill, anchor: 'end', maxWidth: lx - 8 - c.pad });
        const delta = x.deltaText && x.deltaText !== '—' ? ` (${x.deltaText})` : '';
        text(c, rx + 8, rightY[i]! + 4, `${x.text}${delta}`, { size: 10.5, weight: isWorst ? 700 : 400, fill, maxWidth: c.W - c.pad - rx - 8 });
    });
}

/** «Seguimiento por día»: un bloque por fecha con el color de la opción que más pesó. */
function drawTracker(c: Ctx, r: Extract<WidgetReport, { kind: 'stacked' }>): void {
    const groups = r.groups.filter((g) => g.key !== '(sin valor)');
    if (groups.length === 0) return emptyNote(c);
    const n = groups.length;
    const gap = n > 45 ? 1.5 : 3;
    const w = Math.max(1, (c.W - c.pad * 2 - gap * (n - 1)) / n);
    const y = c.top + 8;
    const h = 30;
    groups.forEach((g, i) => {
        let top = -1;
        let best = 0;
        g.values.forEach((v, k) => {
            if (v > best) {
                best = v;
                top = k;
            }
        });
        rect(c, c.pad + i * (w + gap), y, w, h, top >= 0 ? r.series[top]!.color : c.t.border, { rx: Math.min(3, w / 2) });
    });
    text(c, c.pad, y + h + 15, groups[0]!.label, { size: 10, fill: c.t.muted });
    if (n > 1) text(c, c.W - c.pad, y + h + 15, groups[n - 1]!.label, { size: 10, fill: c.t.muted, anchor: 'end' });
    legend(c, r.series.map((s) => ({ label: s.label, color: s.color })), c.pad, y + h + 38, c.W - c.pad);
}

/** Medidor como «Anillo»: el avance alrededor, el porcentaje adentro y una marca de dónde estaba antes. */
function drawRing(c: Ctx, r: Extract<WidgetReport, { kind: 'kpi' }>, goal: NonNullable<Extract<WidgetReport, { kind: 'kpi' }>['goal']>): void {
    const pct = Math.max(0, Math.min(1, goal.pct / 100));
    const bodyH = c.bottom - c.top;
    const rad = Math.max(30, Math.min(c.W * 0.26, bodyH * 0.4));
    const cx = c.W / 2;
    const cy = c.top + rad + 12;
    const sw = Math.max(8, rad * 0.18);
    const color = pct >= 1 ? GOOD : c.t.accent;
    c.out.push(`<circle cx="${n2(cx)}" cy="${n2(cy)}" r="${n2(rad)}" fill="none" stroke="${esc(c.t.border)}" stroke-width="${n2(sw)}"/>`);
    if (pct >= 0.999) {
        c.out.push(`<circle cx="${n2(cx)}" cy="${n2(cy)}" r="${n2(rad)}" fill="none" stroke="${esc(color)}" stroke-width="${n2(sw)}"/>`);
    } else if (pct > 0) {
        const a = -Math.PI / 2 + pct * 2 * Math.PI;
        c.out.push(
            `<path d="M ${n2(cx)},${n2(cy - rad)} A ${n2(rad)} ${n2(rad)} 0 ${pct > 0.5 ? 1 : 0} 1 ${n2(cx + rad * Math.cos(a))},${n2(cy + rad * Math.sin(a))}" fill="none" stroke="${esc(color)}" stroke-width="${n2(sw)}" stroke-linecap="round"/>`,
        );
    }
    const prev = typeof r.compare?.previous === 'number' ? Math.max(0, Math.min(1, r.compare.previous / goal.value)) : null;
    if (prev !== null) {
        const a = -Math.PI / 2 + prev * 2 * Math.PI;
        const k1 = rad - sw * 0.9;
        const k2 = rad + sw * 0.9;
        line(c, cx + k1 * Math.cos(a), cy + k1 * Math.sin(a), cx + k2 * Math.cos(a), cy + k2 * Math.sin(a), c.t.text, { width: 1.6 });
    }
    text(c, cx, cy + rad * 0.12, `${Math.round(pct * 100)}%`, { size: Math.round(Math.min(30, rad * 0.42)), weight: 700, anchor: 'middle' });
    text(c, cx, cy + rad * 0.12 + 16, `${r.valueText} / ${goal.text}`, { size: 10.5, fill: c.t.muted, anchor: 'middle', maxWidth: rad * 1.6 });
}

/** Medidor como «Barra con marcador»: la cifra, cuánto falta y la barra con la marca de antes. */
function drawGaugeBar(c: Ctx, r: Extract<WidgetReport, { kind: 'kpi' }>, goal: NonNullable<Extract<WidgetReport, { kind: 'kpi' }>['goal']>): void {
    const pct = Math.max(0, Math.min(1, goal.pct / 100));
    const size = 26;
    text(c, c.pad, c.top + size + 2, r.valueText, { size, weight: 700, maxWidth: c.W - c.pad * 2 });
    const sub = `${Math.round(pct * 100)}% de ${goal.text}${r.goalLeftText ? ` · faltan ${r.goalLeftText}` : ''}`;
    text(c, c.pad, c.top + size + 22, sub, { size: 11, fill: c.t.muted, maxWidth: c.W - c.pad * 2 });
    const y = c.top + size + 36;
    const w = c.W - c.pad * 2;
    rect(c, c.pad, y, w, 10, c.t.border, { rx: 5 });
    rect(c, c.pad, y, Math.max(w * pct, pct > 0 ? 10 : 0), 10, pct >= 1 ? GOOD : c.t.accent, { rx: 5 });
    const prev = typeof r.compare?.previous === 'number' ? Math.max(0, Math.min(1, r.compare.previous / goal.value)) : null;
    if (prev !== null) rect(c, c.pad + w * prev - 1, y - 4, 2, 18, c.t.text, { rx: 1 });
}
