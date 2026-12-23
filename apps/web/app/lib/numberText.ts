import { parseNumberText } from '@imagina-base/shared';

import { getTenantFormat, type TenantFormat } from './tenantFormat';

/**
 * v0.1.525 — Los números que una persona escribe y lee en un cuadro de texto,
 * con los separadores de su empresa. Un solo lector para la tabla, la ficha, el
 * alta, los filtros y el portal: con `type="number"` el navegador leía a su
 * manera («1.250.000,50» quedaba en 1,26 y nadie se enteraba).
 */

/**
 * Las letras que pueden acompañar a un monto: el código («COP», «usd») o el
 * símbolo de la moneda («US$», «S/», «Bs»). El lector compartido (importar,
 * pegar) deja pasar cualquiera: «25 mil» quedaría en 25 y «12abc» en 12.
 */
const MONEY_LETTERS_RE = /^(?:(?!MIL$)[A-Z]{3}|cop|usd|eur|mxn|US|RD|R|S|Bs|Q|L|C)$/;

/** Lo escrito → el número; `null` si no se entiende (nunca «lo que se pueda»). */
export function readNumberText(text: string, format: TenantFormat = getTenantFormat()): number | null {
    if ((text.match(/\p{L}+/gu) ?? []).some((w) => !MONEY_LETTERS_RE.test(w))) return null;
    return parseNumberText(text.replace(/%/g, ''), format.number_format);
}

/** El texto con el que se EDITA: el decimal de la empresa, sin miles (así agregar un dígito no cambia la lectura). */
export function numberEditText(value: unknown, format: TenantFormat = getTenantFormat()): string {
    if (value === null || value === undefined) return '';
    if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
    const s = String(value);
    return format.number_format === 'comma_dot' ? s : s.replace('.', ',');
}

/** El texto en reposo: con miles y TODOS los decimales guardados (no redondea). */
export function numberRestText(value: unknown, format: TenantFormat = getTenantFormat()): string {
    if (typeof value !== 'number' || !Number.isFinite(value)) return numberEditText(value, format);
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!m) return numberEditText(value, format); // notación científica
    const [, sign = '', int = '', dec] = m;
    const thousands = format.number_format === 'comma_dot' ? ',' : format.number_format === 'dot_comma' ? '.' : '\u00a0';
    const decimal = format.number_format === 'comma_dot' ? '.' : ',';
    return `${sign}${int.replace(/\B(?=(\d{3})+$)/g, thousands)}${dec === undefined ? '' : decimal + dec}`;
}

/** Un número que no se entendió y que `NumberInput` ya está avisando: el error del servidor sería el mismo, repetido. */
export function isUnreadNumber(fieldType: string, value: unknown): boolean {
    return (fieldType === 'number' || fieldType === 'currency' || fieldType === 'percent') && typeof value === 'string' && value.trim() !== '';
}
