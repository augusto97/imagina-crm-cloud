import { describe, expect, it } from 'vitest';

import { validateFieldValue } from './validate';
import {
    COUNTRY_DIAL_CODES,
    flagEmoji,
    detectDialedDigits,
    formatPhone,
    formatPhoneNational,
    normalizePhone,
    phoneLengthIssue,
    searchCountries,
    splitPhone,
} from './phone';

/**
 * v0.1.158 — el teléfono se guarda en UNA cadena canónica. Estos tests
 * fijan las tres reglas que hacen que eso funcione: qué se acepta al
 * escribir, cómo se recupera el indicativo y cómo se muestra.
 */
describe('normalizePhone', () => {
    it('limpia la puntuación humana y conserva el indicativo escrito', () => {
        expect(normalizePhone('+57 (300) 111-2233')).toEqual({ ok: true, value: '+573001112233' });
        expect(normalizePhone('+1 202.555.1234')).toEqual({ ok: true, value: '+12025551234' });
    });

    it('traduce el prefijo internacional 00 a +', () => {
        expect(normalizePhone('0057 3001112233')).toEqual({ ok: true, value: '+573001112233' });
    });

    it('un número local toma el indicativo del país configurado, sin el 0 de tronco', () => {
        expect(normalizePhone('3001112233', 'CO')).toEqual({ ok: true, value: '+573001112233' });
        // España escribe el fijo con 0 de tronco: no va en formato internacional.
        expect(normalizePhone('0912345678', 'ES')).toEqual({ ok: true, value: '+34912345678' });
    });

    it('sin país configurado NO inventa un indicativo: guarda los dígitos tal cual', () => {
        expect(normalizePhone('3001112233')).toEqual({ ok: true, value: '3001112233' });
    });

    // v0.1.525 — Visto en producción: una persona de Venezuela escribió su
    // número con 58 y sin el «+», el campo le antepuso +57 y el mensaje de
    // bienvenida nunca salió.
    it.each([
        ['584121234567', 'CO', '+584121234567'],
        ['57 300 111 2233', 'CO', '+573001112233'],
        ['12025551234', 'CO', '+12025551234'],
        ['5215512345678', 'MX', '+5215512345678'],
        ['34 612 345 678', 'CO', '+34612345678'],
        ['8095551234', 'DO', '+18095551234'],
        ['18295551234', 'DO', '+18295551234'],
        ['5551234', 'DO', '+18095551234'],
    ])('un número que ya traía su indicativo sin el «+» no recibe otro: %s (%s)', (raw, country, value) => {
        expect(normalizePhone(raw, country)).toEqual({ ok: true, value });
    });

    it('un local que empieza como un indicativo sigue siendo local, y uno corto no se adivina', () => {
        expect(normalizePhone('5730011122', 'CO')).toEqual({ ok: true, value: '+575730011122' });
        expect(normalizePhone('5730011', 'CO')).toEqual({ ok: true, value: '+575730011' });
        // País sin largo conocido: como siempre.
        expect(normalizePhone('4915112345678', 'DE')).toEqual({ ok: true, value: '+494915112345678' });
        expect(detectDialedDigits('584121234567', null)).toBeNull();
    });

    it('arregla el indicativo repetido que ya estaba guardado', () => {
        expect(normalizePhone('+57584121234567')).toEqual({ ok: true, value: '+584121234567' });
        expect(normalizePhone('+57573001112233')).toEqual({ ok: true, value: '+573001112233' });
        expect(normalizePhone('+573001112233')).toEqual({ ok: true, value: '+573001112233' });
    });

    it('dice qué revisar cuando el largo no puede ser', () => {
        expect(phoneLengthIssue('+57300111223')).toContain('en Colombia son 10 dígitos');
        expect(phoneLengthIssue('+573001112233')).toBeNull();
        expect(phoneLengthIssue('+49151123')).toBeNull();
        expect(phoneLengthIssue('3001112233')).toBeNull();
    });

    it('rechaza lo que no es un teléfono', () => {
        expect(normalizePhone('').ok).toBe(false);
        expect(normalizePhone('hola').ok).toBe(false);
        expect(normalizePhone('+12').ok).toBe(false);
        expect(normalizePhone('+123456789012345678').ok).toBe(false);
    });
});

describe('splitPhone', () => {
    it('gana el indicativo MÁS LARGO (Dominicana vs. EE.UU. comparten el +1)', () => {
        expect(splitPhone('+18095551234').country?.iso2).toBe('DO');
        expect(splitPhone('+12025551234').country?.iso2).toBe('US');
    });

    it('un valor sin + no tiene país', () => {
        expect(splitPhone('3001112233')).toEqual({ country: null, dial: '', national: '3001112233' });
    });
});

describe('formatPhone', () => {
    it('agrupa 10 dígitos como 3-3-4 detrás del indicativo', () => {
        expect(formatPhone('+573001112233')).toBe('+57 300 111 2233');
        expect(formatPhone('+12025551234')).toBe('+1 202 555 1234');
    });

    it('vacío para valores que no son teléfono', () => {
        expect(formatPhone(null)).toBe('');
        expect(formatPhone('')).toBe('');
    });
});

describe('validateFieldValue(phone)', () => {
    const field = (config: Record<string, unknown> = {}) =>
        ({ type: 'phone', config, is_required: false }) as const;

    it('normaliza al guardar usando el país del campo', () => {
        expect(validateFieldValue(field({ default_country: 'CO' }), '300 111 2233')).toEqual({
            ok: true,
            value: '+573001112233',
        });
    });

    it('vacío queda en null si el campo no es obligatorio', () => {
        expect(validateFieldValue(field(), '')).toEqual({ ok: true, value: null });
    });
});

/**
 * v0.1.159 — el selector pasó de un `<select>` de 58 países a un popover con
 * buscador sobre el catálogo COMPLETO (reporte del usuario). Lo que hay que
 * fijar es el material del que vive ese selector.
 */
describe('catálogo de países', () => {
    it('cubre el mundo y no tiene ISO2 repetidos', () => {
        expect(COUNTRY_DIAL_CODES.length).toBeGreaterThan(200);
        const isos = new Set(COUNTRY_DIAL_CODES.map((c) => c.iso2));
        expect(isos.size).toBe(COUNTRY_DIAL_CODES.length);
        expect(COUNTRY_DIAL_CODES.every((c) => /^\d{1,4}$/.test(c.dial))).toBe(true);
    });

    it('la bandera se DERIVA del ISO2 (no hay 240 emojis que mantener)', () => {
        expect(flagEmoji('CO')).toBe('🇨🇴');
        expect(flagEmoji('us')).toBe('🇺🇸');
        expect(flagEmoji('XX!')).toBe('');
    });
});

describe('searchCountries', () => {
    it('busca por nombre ignorando acentos', () => {
        expect(searchCountries('peru').map((c) => c.iso2)).toContain('PE');
        expect(searchCountries('MEXICO').map((c) => c.iso2)).toContain('MX');
    });

    it('busca por indicativo (con o sin +) y por ISO2', () => {
        expect(searchCountries('+52').map((c) => c.iso2)).toContain('MX');
        expect(searchCountries('57').map((c) => c.iso2)).toContain('CO');
        expect(searchCountries('ar').map((c) => c.iso2)).toContain('AR');
    });

    it('sin texto devuelve todo; sin match devuelve vacío', () => {
        expect(searchCountries('').length).toBe(COUNTRY_DIAL_CODES.length);
        expect(searchCountries('zzzzz').length).toBe(0);
    });
});

describe('formatPhoneNational', () => {
    it('devuelve sólo el número: el país ya lo dice la bandera', () => {
        expect(formatPhoneNational('+573001112233')).toBe('300 111 2233');
        expect(formatPhoneNational('+12025551234')).toBe('202 555 1234');
    });
});
