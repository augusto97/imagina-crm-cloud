import { parseSimpleText, reportThemeForStyle, suggestedReportHeight, widgetReportSvg, type DesignFont, type SimplePart, type WidgetReport } from '@imagina-base/shared';
import { pdfFontFamily, renderPdfDefinition } from '../documents/document-render';
import { renderViaPool } from '../documents/pdf-pool';

/** A4 menos los márgenes (puntos). */
const PAGE_W = 515;
/** Alto útil de la hoja: un gráfico más alto no entra en una página. */
const MAX_H = 720;
/** Separación entre las dos columnas de una fila (puntos). */
const GAP = 14;
const HALF = (PAGE_W - GAP) / 2;
const TEXT = '#101828';
const MUTED = '#667085';
const FAINT = '#98a2b3';
const RULE = '#eaecf0';
/** Lo que ocupa un título de sección con su subtítulo (puntos, con holgura). */
const HEADING_H = 60;
/** «Lo más importante» va con texto de pdfmake: su alto no se conoce de antemano (tope razonable). */
const INSIGHTS_H = 320;

/**
 * v0.1.292 (ADR-S50) — El tablero en PDF (adjunto del envío programado):
 * cada widget es el MISMO SVG de la imagen que se descarga desde la app
 * (`widgetReportSvg`), que pdfmake dibuja VECTORIAL — barras, donas, KPIs y
 * tablas nítidos a cualquier zoom, sin navegador ni capturas.
 *
 * v0.1.480 (ADR-S116, fase 3) — Con aspecto de INFORME para un cliente:
 * encabezado con el logo y el nombre de la empresa, el rango de fechas y
 * «Datos al …»; los indicadores y los gráficos de categorías de a dos por
 * fila (las tendencias, tablas y tablas dinámicas a lo ancho); y un pie con la
 * empresa, el tablero y la página. Lo usan la descarga desde la app, el
 * enlace público y el envío programado.
 */
export interface DashboardPdfInput {
    title: string;
    /** Línea gris bajo el título (la descripción del tablero). */
    description?: string | null;
    /** Nombre de la empresa (o de su marca) para el encabezado y el pie. */
    companyName?: string | null;
    /** El logo de la marca como `data:image/png|jpeg;base64,…` (null = sin logo). */
    logo?: string | null;
    /** «Del 1 nov. 2026 al 30 nov. 2026 · vs período anterior». */
    periodText?: string | null;
    /** «03/12/2026 9:00 a. m.» (la hora de la empresa). */
    dateText?: string | null;
    reports: WidgetReport[];
    /**
     * v0.1.493 (ADR-S118) — el tablero completo en su orden: los gráficos más
     * los títulos de sección, los textos y los separadores (lo traían los
     * informes). Sin esto, sólo `reports`.
     */
    blocks?: DashboardPdfBlock[];
    accent?: string | null;
    /** v0.1.487 (ADR-S117) — el estilo del tablero: Informe pone títulos con serifa y resalta; Estudio/Nocturno, curvas suaves. */
    style?: string | null;
    /** v0.1.488 — «Ajustes» del estilo: la letra de los títulos y la del texto (la de «Página»). */
    titleFont?: DesignFont | null;
    textFont?: DesignFont | null;
    /** @deprecated v0.1.292 — «Empresa · fecha»: hoy se arma con `companyName` y `dateText`. */
    subtitle?: string;
}

/** v0.1.493 — Un bloque del PDF: un gráfico, un título de sección, un texto o un separador. */
export type DashboardPdfBlock =
    | { kind: 'report'; report: WidgetReport }
    | { kind: 'heading'; title: string; subtitle?: string | null }
    | { kind: 'text'; title?: string | null; text: string }
    | { kind: 'divider' };

export function renderDashboardPdf(input: DashboardPdfInput): Promise<Buffer> {
    // v0.1.439 — al hilo de PDF van los datos; el armado y la maquetación, allá.
    return renderViaPool<Buffer>(() => ({ kind: 'dashboard', input }), () => renderDashboardPdfLocal(input));
}

/** ¿Va a media página? Indicadores, medidores y gráficos de categorías (no las tendencias). */
export function isHalfWidthReport(r: WidgetReport): boolean {
    if (r.kind === 'kpi') return true;
    // v0.1.488 — la lista y el «antes → ahora» necesitan el ancho (nombre adentro de la barra, rótulos de los dos lados).
    if (r.kind === 'categories') return r.chart !== 'line' && r.chart !== 'area' && r.shape === undefined;
    return false;
}

/**
 * Los reportes en filas: los de media página se juntan de a dos (en el orden
 * del tablero); uno que queda solo antes de uno ancho va con su lugar vacío al
 * lado, para que todos midan lo mismo.
 */
export function pdfRows(reports: WidgetReport[]): WidgetReport[][] {
    return pdfBlockRows(reports.map((report) => ({ kind: 'report', report }))).map((row) =>
        row.flatMap((b) => (b.kind === 'report' ? [b.report] : [])),
    );
}

const isHalfBlock = (b: DashboardPdfBlock): boolean => b.kind === 'report' && isHalfWidthReport(b.report);

/** v0.1.493 — Igual que `pdfRows`, con los títulos, textos y separadores a lo ancho (cortan la pareja pendiente). */
export function pdfBlockRows(blocks: DashboardPdfBlock[]): DashboardPdfBlock[][] {
    const rows: DashboardPdfBlock[][] = [];
    let pending: DashboardPdfBlock | null = null;
    for (const r of blocks) {
        if (isHalfBlock(r)) {
            if (pending) {
                rows.push([pending, r]);
                pending = null;
            } else {
                pending = r;
            }
            continue;
        }
        if (pending) {
            rows.push([pending]);
            pending = null;
        }
        rows.push([r]);
    }
    if (pending) rows.push([pending]);
    return rows;
}

/**
 * v0.1.487 (ADR-S117) — «Lo más importante» con texto propio de pdfmake (no
 * SVG): el SVG del PDF separa cada trozo de texto con un espacio de más
 * («$620.937 , sigue»), y estas frases mezclan negritas a cada rato.
 */
function insightsNode(r: Extract<WidgetReport, { kind: 'insights' }>, width: number, accent: string, titleFont: string): Record<string, unknown> {
    const tone = (t: 'good' | 'bad' | 'neutral'): string => (t === 'good' ? '#10b77f' : t === 'bad' ? '#e84a6f' : accent);
    // El margen va en un bloque de adentro: la fila del PDF pone el suyo al de afuera.
    return {
        width,
        stack: [{ margin: [20, 16, 20, 6], stack: [
            { text: r.title, font: titleFont, fontSize: 15, bold: true, color: TEXT },
            ...(r.subtitle ? [{ text: r.subtitle, fontSize: 11, color: MUTED, margin: [0, 3, 0, 0] }] : []),
            ...(r.items.length === 0
                ? [{ text: 'Sin datos.', fontSize: 11, color: MUTED, margin: [0, 12, 0, 0] }]
                : r.items.map((it, i) => ({
                      columns: [
                          { width: 14, canvas: [{ type: 'ellipse', x: 4, y: 7.5, r1: 4, r2: 4, color: tone(it.tone) }] },
                          { width: '*', text: it.parts.map((p) => ({ text: p.text, ...(p.strong ? { bold: true } : {}) })), fontSize: 12, color: TEXT, lineHeight: 1.25 },
                      ],
                      columnGap: 4,
                      margin: [0, i === 0 ? 14 : 9, 0, 0],
                  }))),
        ] }],
    };
}

/** Las fuentes del PDF (subconjunto latino) no traen la flecha. */
const pdfSafe = (t: string): string => t.replace(/→/g, '›');

function partsNode(parts: SimplePart[], accent: string): Array<Record<string, unknown>> {
    return parts.map((p) => ({
        text: pdfSafe(p.text),
        ...(p.bold ? { bold: true } : {}),
        ...(p.href ? { link: p.href, color: accent, decoration: 'underline' } : {}),
    }));
}

/**
 * v0.1.493 (ADR-S118) — El bloque de texto con su formato sencillo: subtítulos,
 * viñetas, negritas y enlaces que se pueden pulsar en el PDF.
 */
function textNode(b: Extract<DashboardPdfBlock, { kind: 'text' }>, accent: string, titleFont: string): Record<string, unknown> {
    const parsed = parseSimpleText(b.text);
    const out: Array<Record<string, unknown>> = [];
    if (b.title) out.push({ text: pdfSafe(b.title), font: titleFont, fontSize: 13, bold: true, color: TEXT, margin: [0, 0, 0, 4] });
    for (let i = 0; i < parsed.length; i++) {
        const x = parsed[i]!;
        if (x.t === 'li') {
            const items: Array<Record<string, unknown>> = [];
            while (i < parsed.length && parsed[i]!.t === 'li') items.push({ text: partsNode(parsed[i++]!.parts, accent) });
            i--;
            out.push({ ul: items, margin: [4, 2, 0, 2], lineHeight: 1.3 });
        } else if (x.t === 'h') {
            out.push({ text: partsNode(x.parts, accent), fontSize: 12, bold: true, color: TEXT, margin: [0, 6, 0, 2] });
        } else if (x.parts.length === 0) {
            out.push({ text: ' ', fontSize: 5 });
        } else {
            out.push({ text: partsNode(x.parts, accent), lineHeight: 1.35 });
        }
    }
    return { stack: out, fontSize: 10.5, color: TEXT, margin: [0, 0, 0, 14] };
}

/** El tablero en el hilo actual (el de PDF, o el principal si no hay). */
export async function renderDashboardPdfLocal(input: DashboardPdfInput): Promise<Buffer> {
    const font = pdfFontFamily(input.textFont ?? 'inter');
    const theme = reportThemeForStyle(input.style, input.accent);
    // La letra de títulos elegida; si no, Informe con serifa (Lora), como en la app.
    const titleFont = input.titleFont ? pdfFontFamily(input.titleFont) : input.style === 'informe' ? pdfFontFamily('lora') : font;
    const svgNode = (r: WidgetReport, width: number): Record<string, unknown> =>
        r.kind === 'insights'
            ? insightsNode(r, width, theme.accent, titleFont)
            : {
                  svg: widgetReportSvg(r, { width, height: suggestedReportHeight(r, { max: MAX_H }), theme, font, titleFont }),
                  width,
              };
    const half = (b: DashboardPdfBlock | undefined): Record<string, unknown> =>
        b?.kind === 'report' ? svgNode(b.report, HALF) : { text: '', width: HALF };
    const source = input.blocks ?? input.reports.map((report): DashboardPdfBlock => ({ kind: 'report', report }));
    const hasCharts = source.some((b) => b.kind === 'report');
    const heightOf = (b: DashboardPdfBlock | undefined): number =>
        b?.kind !== 'report' ? 0 : b.report.kind === 'insights' ? INSIGHTS_H : suggestedReportHeight(b.report, { max: MAX_H });
    const blocks: Array<Record<string, unknown>> = [];
    // Un título de sección nunca queda solo al pie de una hoja: va en el mismo
    // bloque irrompible que la fila que presenta, si los dos caben en una hoja.
    let heading: Array<Record<string, unknown>> | null = null;
    const flushHeading = (): void => {
        if (heading) blocks.push(...heading);
        heading = null;
    };
    for (const row of pdfBlockRows(source)) {
        const first = row[0]!;
        if (first.kind === 'heading') {
            flushHeading();
            heading = [
                { text: pdfSafe(first.title), font: titleFont, fontSize: 16, bold: true, color: TEXT, margin: [0, 6, 0, first.subtitle ? 2 : 10] },
                ...(first.subtitle ? [{ text: pdfSafe(first.subtitle), fontSize: 10.5, color: MUTED, margin: [0, 0, 0, 10] }] : []),
            ];
            continue;
        }
        if (first.kind === 'text' || first.kind === 'divider') {
            flushHeading();
            blocks.push(
                first.kind === 'text'
                    ? textNode(first, theme.accent, titleFont)
                    : { canvas: [{ type: 'line', x1: 0, y1: 0, x2: PAGE_W, y2: 0, lineWidth: 0.6, lineColor: RULE }], margin: [0, 4, 0, 18] },
            );
            continue;
        }
        const node =
            row.length === 1 && !isHalfBlock(first)
                ? { ...svgNode(first.report, PAGE_W), margin: [0, 0, 0, 14], unbreakable: true }
                : { columns: [half(first), half(row[1])], columnGap: GAP, margin: [0, 0, 0, 14], unbreakable: true };
        const pending: Array<Record<string, unknown>> | null = heading;
        if (pending && HEADING_H + Math.max(heightOf(first), heightOf(row[1])) <= MAX_H) {
            blocks.push({ stack: [...pending, node], unbreakable: true });
            heading = null;
        } else {
            flushHeading();
            blocks.push(node);
        }
    }
    flushHeading();

    const company = (input.companyName ?? '').trim() || (input.subtitle ?? '').split(' · ')[0]?.trim() || '';
    const logo = input.logo && /^data:image\/(png|jpeg);base64,/.test(input.logo) ? input.logo : null;
    const right: Record<string, unknown>[] = [];
    if (input.periodText) right.push({ text: input.periodText, fontSize: 9, color: TEXT, alignment: 'right' });
    if (input.dateText) right.push({ text: `Datos al ${input.dateText}`, fontSize: 8, color: MUTED, alignment: 'right', margin: [0, 2, 0, 0] });
    if (right.length === 0 && input.subtitle) right.push({ text: input.subtitle, fontSize: 8, color: MUTED, alignment: 'right' });

    const header = {
        columns: [
            ...(logo ? [{ image: logo, fit: [120, 36], width: 'auto', margin: [0, 0, 12, 0] }] : []),
            {
                width: '*',
                stack: [
                    ...(company ? [{ text: company, bold: true, fontSize: 12, color: TEXT }] : []),
                    { text: 'Informe del tablero', fontSize: 9, color: MUTED, margin: [0, company ? 2 : 0, 0, 0] },
                ],
            },
            { width: 'auto', stack: right },
        ],
        columnGap: 0,
    };

    const def = {
        pageSize: 'A4',
        pageMargins: [40, 40, 40, 48],
        info: { title: input.title, ...(company ? { author: company } : {}) },
        defaultStyle: { font, fontSize: 10, color: TEXT },
        content: [
            header,
            { canvas: [{ type: 'line', x1: 0, y1: 0, x2: PAGE_W, y2: 0, lineWidth: 0.6, lineColor: RULE }], margin: [0, 12, 0, 18] },
            // Informe: el filete grueso a todo el ancho, como en la app; los demás, la marca de color.
            input.style === 'informe'
                ? { canvas: [{ type: 'rect', x: 0, y: 0, w: PAGE_W, h: 2.5, color: TEXT }], margin: [0, 0, 0, 12] }
                : { canvas: [{ type: 'rect', x: 0, y: 0, w: 40, h: 3, r: 1.5, color: theme.accent }], margin: [0, 0, 0, 10] },
            { text: input.title, font: titleFont, fontSize: input.style === 'informe' ? 26 : 22, bold: true, color: TEXT, margin: [0, 0, 0, input.description ? 4 : 16] },
            ...(input.description ? [{ text: input.description, fontSize: 11, color: MUTED, margin: [0, 0, 0, 18] }] : []),
            ...blocks,
            ...(hasCharts ? [] : [{ text: 'Este tablero no tiene gráficos con datos.', color: MUTED }]),
        ],
        footer: (current: number, total: number) => ({
            columns: [
                { text: [company, input.title].filter((t) => t !== '').join(' · '), fontSize: 8, color: FAINT },
                { text: `Página ${current} de ${total}`, alignment: 'right', fontSize: 8, color: FAINT, width: 'auto' },
            ],
            margin: [40, 16, 40, 0],
        }),
    };
    return renderPdfDefinition(def);
}
