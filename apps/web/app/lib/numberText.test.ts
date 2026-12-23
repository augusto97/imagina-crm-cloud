import { describe, expect, it } from 'vitest';

import { numberEditText, numberRestText, readNumberText } from './numberText';
import { DEFAULT_TENANT_FORMAT, type NumberFormatId, type TenantFormat } from './tenantFormat';

const fmt = (number_format: NumberFormatId): TenantFormat => ({ ...DEFAULT_TENANT_FORMAT, number_format });
const FORMATS: NumberFormatId[] = ['comma_dot', 'dot_comma', 'space_comma'];

describe('readNumberText', () => {
    it('lee los montos con miles y decimales que antes se guardaban mal', () => {
        expect(readNumberText('1.250.000,50', fmt('dot_comma'))).toBe(1250000.5);
        expect(readNumberText('1.500.000', fmt('dot_comma'))).toBe(1500000);
        expect(readNumberText('1,250,000.50', fmt('comma_dot'))).toBe(1250000.5);
        expect(readNumberText('1.250.000,50', fmt('comma_dot'))).toBe(1250000.5);
        expect(readNumberText('12,5 %', fmt('dot_comma'))).toBe(12.5);
        expect(readNumberText('$ 25.900', fmt('dot_comma'))).toBe(25900);
        expect(readNumberText('COP 25.900', fmt('dot_comma'))).toBe(25900);
        expect(readNumberText('US$ 1.200,50', fmt('dot_comma'))).toBe(1200.5);
        expect(readNumberText('Bs. 300', fmt('dot_comma'))).toBe(300);
    });

    it('lo que no es un número no se adivina', () => {
        for (const t of ['abc', '12abc', '25 mil', '25 MIL', '1,5 millones', '3k', '12 x 3', '1.2.3,4,5', '-', '']) expect(readNumberText(t, fmt('dot_comma'))).toBeNull();
    });
});

describe('ida y vuelta', () => {
    const values = [0, 5, -5, 999, 1000, 1500, -1500, 1234567.89, 1.234, 1234.567, 0.125, 1250000.5, 12345678.123456, 100];
    it('lo que se muestra (con o sin miles) se vuelve a leer igual, en los tres formatos', () => {
        for (const f of FORMATS) {
            for (const v of values) {
                expect(readNumberText(numberRestText(v, fmt(f)), fmt(f)), `${f} reposo ${v}`).toBe(v);
                expect(readNumberText(numberEditText(v, fmt(f)), fmt(f)), `${f} edición ${v}`).toBe(v);
            }
        }
    });

    it('se ve con los separadores de la empresa y sin redondear', () => {
        expect(numberRestText(1250000.5, fmt('dot_comma'))).toBe('1.250.000,5');
        expect(numberRestText(1250000.5, fmt('comma_dot'))).toBe('1,250,000.5');
        expect(numberRestText(-1234.56789, fmt('dot_comma'))).toBe('-1.234,56789');
        expect(numberEditText(1250000.5, fmt('dot_comma'))).toBe('1250000,5');
        expect(numberRestText(null)).toBe('');
    });
});
