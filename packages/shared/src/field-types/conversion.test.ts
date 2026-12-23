import { describe, expect, it } from 'vitest';
import { FIELD_TYPES } from '../schemas/field';
import { currencyFieldDefaults, regionForTimeZone } from '../schemas/region';
import { fieldConversionError, fieldConversionFit, fieldConversionTargets } from './conversion';

const targets = (from: (typeof FIELD_TYPES)[number]): string[] => fieldConversionTargets(from).map((t) => t.type);

describe('v0.1.525 — a qué se puede convertir un campo', () => {
    it('un texto pasa a número, moneda, fecha, selección, casilla…', () => {
        expect(targets('text')).toEqual(
            expect.arrayContaining(['long_text', 'number', 'currency', 'percent', 'date', 'datetime', 'select', 'multi_select', 'checkbox', 'email', 'url', 'phone', 'user', 'team']),
        );
        expect(fieldConversionFit('text', 'long_text')).toBe('all');
        expect(fieldConversionFit('text', 'number')).toBe('some');
    });

    it('fórmula, calculado e ID automático conservan sus reglas', () => {
        expect(targets('computed')).toEqual(['formula']);
        expect(targets('autonumber')).toEqual(['text', 'long_text']);
        expect(targets('formula')).toContain('number');
        expect(targets('formula')).not.toContain('select');
        expect(fieldConversionError('text', 'formula')).toMatch(/crea un campo «Fórmula»/);
        expect(fieldConversionError('text', 'autonumber')).toMatch(/ID automático/);
        for (const t of ['relation', 'file', 'lookup', 'rollup', 'ai', 'button', 'approval', 'created_at', 'time_tracked', 'checklist_progress'] as const) {
            expect(targets(t), t).toEqual([]);
            expect(targets('text')).not.toContain(t);
        }
    });

    it('lo que se ofrece es exactamente lo que el servidor acepta', () => {
        for (const from of FIELD_TYPES) {
            for (const to of FIELD_TYPES) {
                if (from === to) continue;
                expect(fieldConversionFit(from, to) === null, `${from} → ${to}`).toBe(fieldConversionError(from, to) !== null);
            }
        }
    });

    it('avisa los pares que no conservan nada', () => {
        expect(fieldConversionFit('number', 'date')).toBe('none');
        expect(fieldConversionFit('user', 'number')).toBe('none');
        expect(fieldConversionFit('team', 'user')).toBe('none');
        expect(fieldConversionFit('multi_select', 'select')).toBe('some');
        expect(fieldConversionFit('date', 'datetime')).toBe('all');
    });
});

describe('v0.1.525 — la moneda de una empresa por su zona horaria', () => {
    it('Colombia nace en pesos sin centavos; sin zona, en dólares', () => {
        expect(currencyFieldDefaults('America/Bogota')).toEqual({ currency: 'COP', precision: 0 });
        expect(currencyFieldDefaults('America/Mexico_City')).toEqual({ currency: 'MXN' });
        expect(currencyFieldDefaults(null)).toEqual({ currency: 'USD' });
        expect(regionForTimeZone('Mars/Olympus')).toBeNull();
    });
});
