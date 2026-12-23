import { shownDecimals } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';
import { formatDateStr, formatNumber } from '@/lib/tenantFormat';

interface ExampleField {
    type: string;
    config?: Record<string, unknown> | null;
}

/**
 * Qué se puede escribir en «Buscar», con ejemplos de ESTA lista: la primera
 * opción de su estado, un monto y una fecha como los escribe la empresa. Es la
 * ayuda corta del buscador: se entiende mirando, sin leer una explicación.
 */
export function searchExamples(fields: readonly ExampleField[], today: string): string[] {
    const out: string[] = [];
    for (const f of fields) {
        if (f.type !== 'select' && f.type !== 'multi_select') continue;
        const options = f.config?.options;
        const first = Array.isArray(options) ? (options[0] as { label?: unknown } | undefined)?.label : undefined;
        if (typeof first === 'string' && first.trim() !== '' && first.length <= 24) {
            out.push(first.trim());
            break;
        }
    }
    const has = (...types: string[]): ExampleField | undefined => fields.find((f) => types.includes(f.type));
    const money = has('currency') ?? has('number');
    if (money) out.push(formatNumber(1500, { minFrac: 0, maxFrac: shownDecimals(money) }));
    if (has('date', 'datetime', 'created_at', 'updated_at')) out.push(formatDateStr(today));
    return out;
}

/** «Pagada», «1.500» o «15/03/2026» — la lista de ejemplos escrita como se habla. */
export function quotedList(items: readonly string[]): string {
    const quoted = items.map((x) => `«${x}»`);
    if (quoted.length <= 1) return quoted.join('');
    return `${quoted.slice(0, -1).join(', ')} ${__('o')} ${quoted[quoted.length - 1]!}`;
}
