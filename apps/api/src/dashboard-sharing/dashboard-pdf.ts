import { REPORT_LIGHT_THEME, suggestedReportHeight, widgetReportSvg, type WidgetReport } from '@imagina-base/shared';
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
    accent?: string | null;
    /** @deprecated v0.1.292 — «Empresa · fecha»: hoy se arma con `companyName` y `dateText`. */
    subtitle?: string;
}

export function renderDashboardPdf(input: DashboardPdfInput): Promise<Buffer> {
    // v0.1.439 — al hilo de PDF van los datos; el armado y la maquetación, allá.
    return renderViaPool<Buffer>(() => ({ kind: 'dashboard', input }), () => renderDashboardPdfLocal(input));
}

/** ¿Va a media página? Indicadores, medidores y gráficos de categorías (no las tendencias). */
export function isHalfWidthReport(r: WidgetReport): boolean {
    if (r.kind === 'kpi') return true;
    if (r.kind === 'categories') return r.chart !== 'line' && r.chart !== 'area';
    return false;
}

/**
 * Los reportes en filas: los de media página se juntan de a dos (en el orden
 * del tablero); uno que queda solo antes de uno ancho va con su lugar vacío al
 * lado, para que todos midan lo mismo.
 */
export function pdfRows(reports: WidgetReport[]): WidgetReport[][] {
    const rows: WidgetReport[][] = [];
    let pending: WidgetReport | null = null;
    for (const r of reports) {
        if (isHalfWidthReport(r)) {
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

/** El tablero en el hilo actual (el de PDF, o el principal si no hay). */
export async function renderDashboardPdfLocal(input: DashboardPdfInput): Promise<Buffer> {
    const font = pdfFontFamily('inter');
    const theme = { ...REPORT_LIGHT_THEME, ...(input.accent && /^#[0-9a-f]{6}$/i.test(input.accent) ? { accent: input.accent } : {}) };
    const svgNode = (r: WidgetReport, width: number): Record<string, unknown> => ({
        svg: widgetReportSvg(r, { width, height: suggestedReportHeight(r, { max: MAX_H }), theme, font }),
        width,
    });
    const blocks = pdfRows(input.reports).map((row) => {
        if (row.length === 1 && !isHalfWidthReport(row[0]!)) {
            return { ...svgNode(row[0]!, PAGE_W), margin: [0, 0, 0, 14], unbreakable: true };
        }
        return {
            columns: [svgNode(row[0]!, HALF), row[1] ? svgNode(row[1], HALF) : { text: '', width: HALF }],
            columnGap: GAP,
            margin: [0, 0, 0, 14],
            unbreakable: true,
        };
    });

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
            { canvas: [{ type: 'rect', x: 0, y: 0, w: 40, h: 3, r: 1.5, color: theme.accent }], margin: [0, 0, 0, 10] },
            { text: input.title, fontSize: 22, bold: true, color: TEXT, margin: [0, 0, 0, input.description ? 4 : 16] },
            ...(input.description ? [{ text: input.description, fontSize: 11, color: MUTED, margin: [0, 0, 0, 18] }] : []),
            ...(blocks.length > 0 ? blocks : [{ text: 'Este tablero no tiene gráficos con datos.', color: MUTED }]),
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
