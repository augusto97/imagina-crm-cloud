import { kpiCardHeight, kpiValueSize, parseSimpleText, reportThemeForStyle, suggestedReportHeight, widgetReportSvg, type DesignFont, type SimplePart, type WidgetReport } from '@imagina-base/shared';
import { pdfFontFamily, renderPdfDefinition } from '../documents/document-render';
import { renderViaPool } from '../documents/pdf-pool';
import { gridHeightPx, gridRows, gridWidthPx, rowItems, type GridBox, type GridCol, type GridItem, type GridRow } from './dashboard-pdf-grid';

/** A4 menos los márgenes (puntos). */
const PAGE_W = 515;
/** Alto útil de la hoja: un gráfico más alto no entra en una página. */
const MAX_H = 720;
/** Separación entre tarjetas (puntos). */
const GAP = 12;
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
export type DashboardPdfBlock = (
    | { kind: 'report'; report: WidgetReport }
    | { kind: 'heading'; title: string; subtitle?: string | null }
    | { kind: 'text'; title?: string | null; text: string }
    | { kind: 'divider' }
) & {
    /** v0.1.500 — dónde está en la grilla del tablero: con él, el PDF copia el armado. */
    layout?: GridBox;
};

/** v0.1.500 — Ancho (px) del tablero que el PDF reproduce en la hoja horizontal. */
const APP_W = 1040;
/** A4 horizontal menos los márgenes (puntos). */
const LAND_W = 762;
const LAND_MAX_H = 500;

export function renderDashboardPdf(input: DashboardPdfInput): Promise<Buffer> {
    // v0.1.439 — al hilo de PDF van los datos; el armado y la maquetación, allá.
    return renderViaPool<Buffer>(() => ({ kind: 'dashboard', input }), () => renderDashboardPdfLocal(input));
}

/**
 * v0.1.499 — El PDF en secciones: los indicadores seguidos forman una grilla de
 * tarjetas iguales; todo lo demás (gráficos, títulos, textos, separadores) va
 * a lo ancho, uno debajo del otro (antes se emparejaban de a dos y quedaban
 * angostos, con rótulos cortados).
 */
export type PdfSection = { kind: 'kpis'; reports: WidgetReport[] } | { kind: 'block'; block: DashboardPdfBlock };

export function pdfSections(blocks: DashboardPdfBlock[]): PdfSection[] {
    const out: PdfSection[] = [];
    for (const b of blocks) {
        if (b.kind === 'report' && b.report.kind === 'kpi') {
            const last = out[out.length - 1];
            if (last?.kind === 'kpis') last.reports.push(b.report);
            else out.push({ kind: 'kpis', reports: [b.report] });
            continue;
        }
        out.push({ kind: 'block', block: b });
    }
    return out;
}

/** Un medidor con meta (anillo, arco o barra) es más alto que una cifra: van en filas aparte. */
const isTallKpi = (r: WidgetReport): boolean => r.kind === 'kpi' && r.gauge && r.goal !== null;

/**
 * v0.1.499 — Las filas de la grilla de indicadores: hasta tres por fila (cuatro
 * si las cifras son cortas; dos y dos si son cuatro largas), las cifras y los
 * medidores por separado, en el orden del tablero.
 */
export function kpiGridRows(reports: WidgetReport[]): { cols: number; rows: WidgetReport[][] }[] {
    const groups: WidgetReport[][] = [];
    for (const r of reports) {
        const last = groups[groups.length - 1];
        if (last && isTallKpi(last[0]!) === isTallKpi(r)) last.push(r);
        else groups.push([r]);
    }
    return groups.map((g) => {
        const longest = Math.max(...g.map((r) => (r.kind === 'kpi' ? r.valueText.length : 0)));
        const cols = g.length <= 3 ? g.length : g.length === 4 ? (longest <= 8 && !isTallKpi(g[0]!) ? 4 : 2) : 3;
        const rows: WidgetReport[][] = [];
        for (let i = 0; i < g.length; i += cols) rows.push(g.slice(i, i + cols));
        return { cols, rows };
    });
}

/**
 * v0.1.487 (ADR-S117) — «Lo más importante» con texto propio de pdfmake (no
 * SVG): el SVG del PDF separa cada trozo de texto con un espacio de más
 * («$620.937 , sigue»), y estas frases mezclan negritas a cada rato.
 */
function insightsNode(r: Extract<WidgetReport, { kind: 'insights' }>, width: number, accent: string, titleFont: string, tint: string): Record<string, unknown> {
    const tone = (t: 'good' | 'bad' | 'neutral'): string => (t === 'good' ? '#10b77f' : t === 'bad' ? '#e84a6f' : accent);
    // El margen va en un bloque de adentro: la fila del PDF pone el suyo al de afuera.
    // v0.1.499 — un recuadro destacado: fondo suave del acento y su filete a la izquierda.
    const body = {
        stack: [{ margin: [16, 14, 16, 12], stack: [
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
    return {
        width,
        table: { widths: [3, '*'], body: [[{ text: '', fillColor: accent }, { ...body, fillColor: tint }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 },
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
    const tint = mix(theme.accent, '#ffffff', 0.93);
    // v0.1.499 — cada gráfico es una tarjeta con borde y esquinas redondeadas, a lo ancho.
    const card = (r: WidgetReport, width: number, height: number, valueSize?: number): Record<string, unknown> =>
        r.kind === 'insights'
            ? insightsNode(r, width, theme.accent, titleFont, tint)
            : { svg: widgetReportSvg(r, { width, height, theme, font, titleFont, card: true, ...(valueSize ? { valueSize } : {}) }), width };
    const headingNodes = (b: { title: string; subtitle?: string | null }): Array<Record<string, unknown>> => [
        {
            columns: [
                { width: 4, canvas: [{ type: 'rect', x: 0, y: 2, w: 4, h: 16, r: 2, color: theme.accent }] },
                { width: '*', text: pdfSafe(b.title), font: titleFont, fontSize: 15, bold: true, color: TEXT },
            ],
            columnGap: 8,
            margin: [0, 8, 0, b.subtitle ? 2 : 10],
        },
        ...(b.subtitle ? [{ text: pdfSafe(b.subtitle), fontSize: 10, color: MUTED, margin: [12, 0, 0, 10] }] : []),
    ];
    const all = input.blocks ?? input.reports.map((report): DashboardPdfBlock => ({ kind: 'report', report }));
    // v0.1.499 — un separador al final no suma nada (y podía abrir una hoja en blanco).
    let end = all.length;
    while (end > 0 && all[end - 1]!.kind === 'divider') end--;
    const source = all.slice(0, end);
    const hasCharts = source.some((b) => b.kind === 'report');
    // v0.1.500 — con la posición de cada widget, el PDF es el tablero tal cual
    // (columnas, anchos y altos), en hoja horizontal como la pantalla.
    const grid = source.length > 0 && source.every((b) => b.layout !== undefined);
    const pageW = grid ? LAND_W : PAGE_W;
    const blocks: Array<Record<string, unknown>> = grid ? gridBlocks() : [];
    // Un título de sección nunca queda solo al pie de una hoja: va en el mismo
    // bloque irrompible que lo primero que presenta, si los dos caben en una hoja.
    let heading: Array<Record<string, unknown>> | null = null;
    let headingRoom = 0;
    const flushHeading = (): void => {
        if (heading) blocks.push(...heading);
        heading = null;
    };
    const push = (node: Record<string, unknown>, height: number): void => {
        const pending: Array<Record<string, unknown>> | null = heading;
        if (pending && headingRoom + height <= MAX_H) {
            blocks.push({ stack: [...pending, node], unbreakable: true });
            heading = null;
        } else {
            flushHeading();
            blocks.push(node);
        }
    };
    for (const section of grid ? [] : pdfSections(source)) {
        if (section.kind === 'kpis') {
            for (const { cols, rows } of kpiGridRows(section.reports)) {
                const w = (PAGE_W - GAP * (cols - 1)) / cols;
                // La misma letra para todas las cifras del grupo: la que le sirve a la más larga.
                const size = Math.min(...rows.flat().map((r) => (r.kind === 'kpi' ? kpiValueSize(r.valueText, w) : 30)));
                for (const row of rows) {
                    const h = Math.min(MAX_H, Math.max(...row.map((r) => kpiCardHeight(r, size))));
                    const cells = Array.from({ length: cols }, (_, i) => (row[i] ? card(row[i]!, w, h, size) : { text: '', width: w }));
                    push({ columns: cells, columnGap: GAP, margin: [0, 0, 0, GAP], unbreakable: true }, h);
                }
            }
            continue;
        }
        const b = section.block;
        if (b.kind === 'heading') {
            flushHeading();
            heading = headingNodes(b);
            headingRoom = HEADING_H;
            continue;
        }
        if (b.kind === 'text' || b.kind === 'divider') {
            flushHeading();
            blocks.push(
                b.kind === 'text'
                    ? textNode(b, theme.accent, titleFont)
                    : { canvas: [{ type: 'line', x1: 0, y1: 0, x2: PAGE_W, y2: 0, lineWidth: 0.6, lineColor: RULE }], margin: [0, 4, 0, 18] },
            );
            continue;
        }
        const h = b.report.kind === 'insights' ? INSIGHTS_H : suggestedReportHeight(b.report, { max: MAX_H });
        push({ ...card(b.report, PAGE_W, h), margin: [0, 0, 0, GAP], unbreakable: true }, h);
    }
    flushHeading();

    function gridBlocks(): Array<Record<string, unknown>> {
        const scale = LAND_W / APP_W;
        const gap = 12 * scale;
        const items: GridItem<DashboardPdfBlock>[] = source.map((b) => ({ ...b.layout!, item: b }));
        const out: Array<Record<string, unknown>> = [];
        let pendingHeading: Array<Record<string, unknown>> | null = null;
        for (const row of gridRows(items)) {
            const all = rowItems(row);
            // Un título solo en su fila va pegado a la fila que presenta.
            if (all.length === 1 && all[0]!.item.kind === 'heading' && row.cols.filter((c) => c.item || c.rows).length === 1) {
                if (pendingHeading) out.push(...pendingHeading);
                pendingHeading = headingNodes(all[0]!.item);
                continue;
            }
            // Una fila más alta que la hoja se achica entera (los gráficos muestran «y N más…»).
            const rowPx = gridHeightPx(row.bottom - row.top);
            const fit = Math.min(1, (LAND_MAX_H - (pendingHeading ? HEADING_H : 0)) / (rowPx * scale));
            // Las cifras de los indicadores de una fila, del mismo tamaño.
            const sizes = all.flatMap((it) => {
                if (it.item.kind !== 'report' || it.item.report.kind !== 'kpi' || (it.item.report.gauge && it.item.report.goal)) return [];
                const r = it.item.report;
                const hpx = gridHeightPx(it.h) * fit;
                return [kpiValueSize(r.valueText, gridWidthPx(it.w, APP_W), Math.max(22, Math.min(40, (hpx - 16 - (r.subtitle ? 66 : 50) - (r.delta || r.compare ? 22 : 0)) * 0.9)))];
            });
            const valueSize = sizes.length > 0 ? Math.min(...sizes) : undefined;
            const node = { ...rowNode(row, fit, valueSize, scale, gap), unbreakable: true };
            if (pendingHeading) {
                out.push({ stack: [...pendingHeading, node], unbreakable: true });
                pendingHeading = null;
            } else {
                out.push(node);
            }
        }
        if (pendingHeading) out.push(...pendingHeading);
        return out;
    }

    function rowNode(row: GridRow<DashboardPdfBlock>, fit: number, valueSize: number | undefined, scale: number, gap: number): Record<string, unknown> {
        return { columns: row.cols.map((c) => colNode(c, fit, valueSize, scale, gap)), columnGap: gap, margin: [0, 0, 0, gap] };
    }

    function colNode(c: GridCol<DashboardPdfBlock>, fit: number, valueSize: number | undefined, scale: number, gap: number): Record<string, unknown> {
        const wpx = gridWidthPx(c.x1 - c.x0, APP_W);
        const width = wpx * scale;
        if (c.rows) {
            const rows = c.rows.map((r) => rowNode(r, fit, valueSize, scale, gap));
            // La última fila apilada no deja aire de más debajo (lo pone la fila de afuera).
            const last = rows[rows.length - 1];
            if (last) last.margin = [0, 0, 0, 0];
            return { width, stack: rows };
        }
        if (!c.item) return { width, text: '' };
        const b = c.item.item;
        const hpx = gridHeightPx(c.item.h) * fit;
        switch (b.kind) {
            case 'report':
                if (b.report.kind === 'insights') return insightsNode(b.report, width, theme.accent, titleFont, tint);
                return {
                    width,
                    svg: widgetReportSvg(b.report, {
                        width: wpx,
                        height: hpx,
                        theme,
                        font,
                        titleFont,
                        card: true,
                        ...(valueSize && b.report.kind === 'kpi' ? { valueSize } : {}),
                    }),
                };
            case 'heading':
                return { width, stack: headingNodes(b) };
            case 'text':
                return { width, stack: [textNode(b, theme.accent, titleFont)] };
            case 'divider':
                return { width, canvas: [{ type: 'line', x1: 0, y1: 6, x2: width, y2: 6, lineWidth: 0.6, lineColor: RULE }] };
        }
    }

    const company = (input.companyName ?? '').trim() || (input.subtitle ?? '').split(' · ')[0]?.trim() || '';
    const logo = input.logo && /^data:image\/(png|jpeg);base64,/.test(input.logo) ? input.logo : null;
    const right: Record<string, unknown>[] = [];
    if (input.periodText) right.push({ text: input.periodText, fontSize: 9, bold: true, color: TEXT, alignment: 'right' });
    if (input.dateText) right.push({ text: `Datos al ${input.dateText}`, fontSize: 8, color: MUTED, alignment: 'right', margin: [0, 2, 0, 0] });
    if (right.length === 0 && input.subtitle) right.push({ text: input.subtitle, fontSize: 8, color: MUTED, alignment: 'right' });

    // v0.1.499 — la portada: una franja del color de la marca (muy suave, para
    // que cualquier logo se lea) a todo el ancho, con la empresa, el período y
    // el título; abajo, el filete del acento.
    const band = {
        table: {
            widths: ['*'],
            body: [
                [
                    {
                        fillColor: tint,
                        stack: [
                            {
                                columns: [
                                    ...(logo ? [{ image: logo, fit: [120, 34], width: 'auto', margin: [0, 0, 12, 0] }] : []),
                                    {
                                        width: '*',
                                        stack: [
                                            ...(company ? [{ text: company, bold: true, fontSize: 11, color: TEXT }] : []),
                                            { text: 'Informe del tablero', fontSize: 8.5, color: MUTED, margin: [0, company ? 2 : 0, 0, 0] },
                                        ],
                                    },
                                    { width: 'auto', stack: right },
                                ],
                                columnGap: 0,
                            },
                            {
                                text: input.title,
                                font: titleFont,
                                fontSize: input.style === 'informe' ? 26 : 24,
                                bold: true,
                                color: TEXT,
                                margin: [0, grid ? 12 : 22, 0, input.description ? 4 : 0],
                            },
                            ...(input.description ? [{ text: input.description, fontSize: 10.5, color: MUTED, lineHeight: 1.3 }] : []),
                        ],
                    },
                ],
            ],
        },
        layout: {
            hLineWidth: () => 0,
            vLineWidth: () => 0,
            paddingLeft: () => 40,
            paddingRight: () => 40,
            paddingTop: () => (grid ? 22 : 34),
            paddingBottom: () => (grid ? 16 : 26),
        },
        margin: [-40, -40, -40, 0],
    };

    const def = {
        pageSize: 'A4',
        pageOrientation: grid ? 'landscape' : 'portrait',
        pageMargins: [40, 40, 40, 48],
        info: { title: input.title, ...(company ? { author: company } : {}) },
        defaultStyle: { font, fontSize: 10, color: TEXT },
        content: [
            band,
            // Informe: el filete grueso y oscuro; los demás, el del acento.
            { canvas: [{ type: 'rect', x: -40, y: 0, w: pageW + 80, h: 3, color: input.style === 'informe' ? TEXT : theme.accent }], margin: [0, 0, 0, grid ? 14 : 22] },
            ...blocks,
            ...(hasCharts ? [] : [{ text: 'Este tablero no tiene gráficos con datos.', color: MUTED }]),
        ],
        footer: (current: number, total: number) => ({
            stack: [
                { canvas: [{ type: 'line', x1: 0, y1: 0, x2: pageW, y2: 0, lineWidth: 0.5, lineColor: RULE }], margin: [0, 0, 0, 6] },
                {
                    columns: [
                        { text: [company, input.title].filter((t) => t !== '').join(' · '), fontSize: 8, color: FAINT },
                        { text: `Página ${current} de ${total}`, alignment: 'right', fontSize: 8, color: FAINT, width: 'auto' },
                    ],
                },
            ],
            margin: [40, 12, 40, 0],
        }),
    };
    return renderPdfDefinition(def);
}

/** Mezcla dos colores #rrggbb (`t` = cuánto del segundo). */
function mix(a: string, b: string, t: number): string {
    const ok = (h: string): boolean => /^#[0-9a-f]{6}$/i.test(h);
    if (!ok(a) || !ok(b)) return '#f6f7f9';
    const ch = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
    return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, '0')).join('')}`;
}
