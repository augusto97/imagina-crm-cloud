import { formatYmdRange, periodPresetName } from '../dashboard-report/compare';

/**
 * v0.1.493 (ADR-S118) — Los informes se retiraron (cada uno es hoy un
 * tablero). De su módulo queda sólo esto: el período y la comparación en
 * palabras, para la portada del Excel del tablero.
 */

const CUSTOM_RANGE_RE = /^custom:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

function rangeText(a: string, b: string): string {
    return formatYmdRange(a <= b ? { from: a, to: b } : { from: b, to: a });
}

/** El período en palabras (portada del Excel del tablero). */
export function reportPeriodText(period: string): string {
    if (!period) return 'El de cada gráfico';
    const m = CUSTOM_RANGE_RE.exec(period);
    if (m) return rangeText(m[1]!, m[2]!);
    return periodPresetName(period) ?? 'El de cada gráfico';
}

/** La comparación en palabras (vacío = la de cada gráfico). */
export function reportCompareText(compare: string): string {
    if (!compare) return '';
    if (compare === 'none') return 'Sin comparar';
    if (compare === 'previous') return 'Comparado con el período anterior';
    if (compare === 'last_year') return 'Comparado con el mismo período del año anterior';
    const m = CUSTOM_RANGE_RE.exec(compare);
    if (m) return `Comparado con ${rangeText(m[1]!, m[2]!)}`;
    return '';
}
