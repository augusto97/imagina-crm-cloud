import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { relativeTime } from '@/admin/activity/activityText';
import { calendarDayOf, daysFromToday, relativeDay, relativeDayLabel } from './calendarDay';
import { setTenantFormat } from './tenantFormat';

const BOGOTA = 'America/Bogota';
const at = (iso: string): Date => new Date(iso);

describe('días del calendario en la zona de la empresa (v0.1.525)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        setTenantFormat(null);
    });

    it('la fecha de hoy dice «hoy» a cualquier hora del día en Colombia', () => {
        // 22 de diciembre en Bogotá: de las 00:00 a las 23:59 (05:00Z → 04:59Z).
        for (const now of ['2026-12-22T05:00:00Z', '2026-12-22T12:29:00Z', '2026-12-22T12:31:00Z', '2026-12-22T17:00:00Z', '2026-12-23T00:30:00Z', '2026-12-23T04:59:00Z']) {
            expect(relativeDay('2026-12-22', at(now), BOGOTA)).toBe('hoy');
            expect(relativeDay('2026-12-23', at(now), BOGOTA)).toBe('mañana');
            expect(relativeDay('2026-12-21', at(now), BOGOTA)).toBe('ayer');
        }
    });

    it('al este de Londres también (Madrid, Tokio)', () => {
        expect(relativeDay('2026-07-10', at('2026-07-09T22:30:00Z'), 'Europe/Madrid')).toBe('hoy');
        expect(relativeDay('2026-07-10', at('2026-07-09T15:30:00Z'), 'Asia/Tokyo')).toBe('hoy');
        expect(relativeDay('2026-07-09', at('2026-07-09T15:30:00Z'), 'Asia/Tokyo')).toBe('ayer');
    });

    it('cambio de mes, de año y de horario', () => {
        expect(relativeDay('2027-01-01', at('2027-01-01T03:00:00Z'), BOGOTA)).toBe('mañana'); // 31 dic, 10 p. m.
        expect(relativeDay('2026-12-31', at('2027-01-01T15:00:00Z'), BOGOTA)).toBe('ayer');
        expect(relativeDay('2026-03-01', at('2026-02-28T20:00:00Z'), BOGOTA)).toBe('mañana');
        // El día de 23 horas de Santiago (6 de septiembre de 2026) no corre la cuenta.
        expect(daysFromToday('2026-09-07', at('2026-09-05T15:00:00Z'), 'America/Santiago')).toBe(2);
    });

    it('una fecha con hora es un instante: cae en su día de la empresa', () => {
        const now = at('2026-12-22T17:00:00Z'); // mediodía en Bogotá
        expect(relativeDay('2026-12-23 02:00:00', now, BOGOTA)).toBe('hoy'); // 9 p. m. del 22
        expect(relativeDay('2026-12-23T05:00:00Z', now, BOGOTA)).toBe('mañana'); // 00:00 del 23
        expect(relativeDay('2026-12-22T04:59:00.000Z', now, BOGOTA)).toBe('ayer');
        expect(calendarDayOf('2026-12-23T02:00:00Z', BOGOTA)).toBe('2026-12-22');
    });

    it('sin zona escrita a mano usa la de la empresa', () => {
        vi.setSystemTime(at('2026-12-23T02:00:00Z'));
        setTenantFormat({ timezone: BOGOTA });
        expect(relativeDay('2026-12-22')).toBe('hoy');
        setTenantFormat({ timezone: 'Europe/Madrid' });
        expect(relativeDay('2026-12-22')).toBe('ayer');
    });

    it('singular de verdad y plurales', () => {
        expect(relativeDayLabel(3)).toBe('en 3 días');
        expect(relativeDayLabel(-6)).toBe('hace 6 días');
        expect(relativeDayLabel(14)).toBe('en 2 sem.');
        expect(relativeDayLabel(32)).toBe('en 1 mes');
        expect(relativeDayLabel(-32)).toBe('hace 1 mes');
        expect(relativeDayLabel(95)).toBe('en 3 meses');
        expect(relativeDayLabel(400)).toBe('en 1 año');
        expect(relativeDayLabel(-400)).toBe('hace 1 año');
        expect(relativeDayLabel(-800)).toBe('hace 2 años');
    });

    it('lo que no es una fecha no inventa un día', () => {
        expect(daysFromToday('no-es-fecha')).toBeNull();
        expect(daysFromToday('')).toBeNull();
        expect(daysFromToday(null)).toBeNull();
        expect(daysFromToday('2026-13-45')).toBeNull();
    });

    it('«hace X»: pasado un día cuenta días del calendario, no bloques de 24 horas', () => {
        setTenantFormat({ timezone: BOGOTA });
        vi.setSystemTime(at('2026-12-22T06:00:00Z')); // 1 a. m. del 22 en Bogotá
        expect(relativeTime('2026-12-22 05:30:00')).toBe('hace 30 min');
        expect(relativeTime('2026-12-21 14:00:00')).toBe('hace 16 h');
        expect(relativeTime('2026-12-21 00:00:00')).toBe('hace 2 días'); // 7 p. m. del 20
        expect(relativeTime('2026-12-21 05:30:00')).toBe('ayer');
    });
});
