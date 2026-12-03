import type { ReportFormat, WidgetReport } from './report';

/**
 * v0.1.292 — Los datos de un widget como CSV para abrir en Excel o Google
 * Sheets.
 *
 * Decisión de formato: las ETIQUETAS van legibles (la opción, la persona, el
 * mes) y los NÚMEROS van crudos — sin separador de miles ni símbolo de
 * moneda — para que la planilla los reconozca como números y se puedan sumar
 * u ordenar. Lo que sí sigue al formato regional de la empresa es el
 * separador DECIMAL y, con él, el de columnas: con «1,234.56» se usa coma
 * entre columnas y punto decimal; con «1.234,56» o «1 234,56», punto y coma
 * entre columnas y coma decimal (lo que espera Excel en esos idiomas, si no
 * abre todo en una sola columna). Una duración viaja en minutos y un
 * porcentaje como su número (25 = 25 %); un mínimo/máximo de fecha, en ISO.
 *
 * Lleva BOM UTF-8 (sin él Excel muestra mal los acentos) y neutraliza las
 * celdas que empiezan con `=`, `+`, `-`, `@` (SEC-25): una etiqueta viene de
 * los datos y no puede convertirse en una fórmula al abrir el archivo.
 */

export interface CsvDialect {
    delimiter: ',' | ';';
    decimal: '.' | ',';
}


/**
 * v0.1.464 — Las fechas de la ventana ANTERIOR para la fila «Antes».
 * `detail` es «actual vs. anterior»: la fila «Antes» sólo lleva la anterior.
 */
function previousWindowText(c: { detail?: string; short?: string; label: string }): string {
    const fromDetail = c.detail?.split(' vs. ').pop()?.trim();
    if (fromDetail && c.detail && c.detail.includes(' vs. ')) return fromDetail;
    const fromShort = c.short?.replace(/^vs\.\s*/, '').trim();
    return fromShort || c.label;
}

export function csvDialect(format: Pick<ReportFormat, 'number_format'>): CsvDialect {
    return format.number_format === 'comma_dot' ? { delimiter: ',', decimal: '.' } : { delimiter: ';', decimal: ',' };
}

/** Celda de texto sin riesgo de fórmula (un número con signo no es fórmula). */
export function csvSafeText(cell: string): string {
    if (!/^[=+\-@\t\r]/.test(cell)) return cell;
    if (/^[+-][\d\s().,-]*$/.test(cell)) return cell;
    return `'${cell}`;
}

/** Una celda de la planilla: número crudo o texto (vacío = `null`). */
export type ReportCell = string | number | null | undefined;
type Cell = ReportCell;

function numberCell(n: number, d: CsvDialect): string {
    if (!Number.isFinite(n)) return '';
    // Hasta 6 decimales, sin ceros de relleno ni notación científica.
    const fixed = (Math.round(n * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, '');
    return d.decimal === ',' ? fixed.replace('.', ',') : fixed;
}

function encodeCell(cell: Cell, d: CsvDialect): string {
    if (cell === null || cell === undefined) return '';
    const raw = typeof cell === 'number' ? numberCell(cell, d) : csvSafeText(cell);
    if (raw.includes(d.delimiter) || raw.includes('"') || raw.includes('\n') || raw.includes('\r')) {
        return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
}

function csv(rows: Cell[][], d: CsvDialect): string {
    return `\uFEFF${rows.map((r) => r.map((c) => encodeCell(c, d)).join(d.delimiter)).join('\r\n')}\r\n`;
}

/** Un valor del reporte: el número si lo es; si no, su texto (fechas ISO). */
const valueCell = (value: number | string | null, text: string): Cell => (typeof value === 'number' ? value : value ?? (text === '—' ? '' : text));

export function widgetReportCsv(report: WidgetReport, format: Pick<ReportFormat, 'number_format'>): string {
    return csv(widgetReportRows(report), csvDialect(format));
}

/**
 * v0.1.464 (J1) — Las filas de un widget como planilla: las mismas del CSV y
 * de cada hoja del Excel de un informe (etiquetas legibles, números crudos;
 * con comparación, las columnas «Antes» y «Variación (%)»).
 */
export function widgetReportRows(report: WidgetReport): Cell[][] {
    switch (report.kind) {
        // v0.1.487 (ADR-S117) — las conclusiones, una por fila; el mapa de calor, celda por celda.
        case 'insights':
            return [['Conclusión'], ...report.items.map((i) => [i.parts.map((p) => p.text).join('')])];
        case 'heatmap':
            return [
                report.hours ? ['Día', 'Hora', 'Valor'] : ['Día', 'Valor'],
                ...report.cells.map((c) => (report.hours ? [HEAT_DAYS[c.day - 1] ?? String(c.day), c.hour, c.value] : [HEAT_DAYS[c.day - 1] ?? String(c.day), c.value])),
            ];
        case 'kpi': {
            const rows: Cell[][] = [['Indicador', 'Valor'], [report.title, valueCell(report.value, report.valueText)]];
            if (report.goal) {
                rows.push(['Meta', report.goal.value]);
                rows.push(['Avance (%)', Math.round(report.goal.pct * 10) / 10]);
            }
            if (report.delta) {
                rows.push([`Período anterior (${report.delta.periodDays} días)`, valueCell(report.delta.previous, report.delta.previousText)]);
                if (report.delta.pct !== null) rows.push(['Variación (%)', Math.round(report.delta.pct * 10) / 10]);
            }
            if (report.compare) {
                rows.push([`Antes (${previousWindowText(report.compare)})`, valueCell(report.compare.previous, report.compare.previousText)]);
                if (report.compare.pct !== null) rows.push(['Variación (%)', report.compare.pct]);
            }
            return rows;
        }
        case 'categories': {
            if (report.trend) {
                // v0.1.462 — serie comparada: una fila por posición (el día 1 con el día 1).
                return [
                    [report.dimension, report.metricName, 'Período anterior', 'Antes', 'Variación (%)'],
                    ...report.trend.map((p) => {
                        const pct = p.value !== null && p.previous !== null && p.previous !== 0 ? Math.round(((p.value - p.previous) / Math.abs(p.previous)) * 1000) / 10 : null;
                        return [p.label, p.value, p.prevLabel, p.previous, pct];
                    }),
                ];
            }
            if (report.compare) {
                return [
                    [report.dimension, report.metricName, 'Antes', 'Variación (%)'],
                    ...report.rows.map((r) => [r.label, valueCell(r.raw, r.text), r.previous ?? null, r.deltaText !== undefined ? (r.pct ?? null) : null]),
                ];
            }
            return [[report.dimension, report.metricName], ...report.rows.map((r) => [r.label, valueCell(r.raw, r.text)])];
        }
        case 'stacked': {
            const header: Cell[] = [report.dimension, ...report.series.map((s) => s.label), 'Total'];
            const body = report.groups.map((g) => [g.label, ...g.values, g.total]);
            return [header, ...body];
        }
        case 'table': {
            const rows: Cell[][] = [report.columns, ...report.rawRows];
            if (report.totals) {
                rows.push([]);
                rows.push(['Totales del período', 'Ahora', 'Antes', 'Variación (%)']);
                for (const t of report.totals) rows.push([t.label, t.value, t.previous, t.pct]);
            }
            return rows;
        }
        case 'pivot': {
            const corner = [report.rowHeader, report.colHeader].filter(Boolean).join(' \\ ');
            const withCmp = report.compare !== null;
            const header: Cell[] = [corner || report.metricName, ...report.cols.map((c) => c.label), 'Total', ...(withCmp ? ['Antes', 'Variación (%)'] : [])];
            const before = (t: string): Cell => (t === '—' ? null : t);
            const body: Cell[][] = report.rows.map((r) => [
                r.label,
                ...r.cells.map((c) => valueCell(c.value, c.text)),
                valueCell(r.total, r.totalText),
                ...(withCmp ? [before(r.delta?.previousText ?? '—'), r.delta?.pct ?? null] : []),
            ]);
            const footer: Cell[] = [
                'Total',
                ...report.cols.map((c) => valueCell(c.total, c.totalText)),
                valueCell(report.total, report.totalText),
                ...(withCmp ? [before(report.compare!.previousText), report.compare!.pct] : []),
            ];
            return [header, ...body, footer];
        }
        case 'forecast': {
            const rows: Cell[][] = [['Período', 'Ganado', 'Ponderado', 'Abierto', 'Pronóstico']];
            for (const b of report.buckets) rows.push([b.label, b.won, b.weighted, b.open, b.forecast]);
            const t = report.totals;
            rows.push(['Total', t.won, t.weighted, t.open, t.forecast]);
            if (report.compare) rows.push([`Pronóstico antes (${previousWindowText(report.compare)})`, null, null, null, report.compare.previousText, report.compare.pct]);
            if (report.stages.length > 0) {
                rows.push([]);
                rows.push(['Etapa', 'Probabilidad (%)', 'Monto']);
                for (const st of report.stages) rows.push([st.label, st.probability, st.amountText]);
            }
            return rows;
        }
    }
}

const HEAT_DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
