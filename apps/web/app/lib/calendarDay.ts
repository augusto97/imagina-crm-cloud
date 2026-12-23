import { resolveTimeZone, ymdToDay, zonedToday } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';

import { browserTimeZone, getTenantTimeZone } from './tenantFormat';
import { parseUtcDate } from './utcDate';

/**
 * v0.1.525 — «Hoy», «ayer» y «vencido» se deciden comparando DÍAS del
 * calendario, nunca horas. Antes cada pantalla lo hacía a su manera y la ficha
 * leía `2026-12-22` como la medianoche de Londres: en Colombia, desde las 7:30
 * de la mañana, la fecha de hoy decía «(ayer)» y la de mañana «(hoy)».
 *
 * - Una fecha sin hora es ese día, en cualquier parte: no se le aplica zona.
 * - Una fecha con hora es un instante: cae en el día que marca el reloj de la
 *   empresa.
 * - «Hoy» es siempre el de la empresa (sin zona elegida, el del navegador).
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** La zona con la que se decide qué día es: la de la empresa o la del navegador. */
export function companyTimeZone(): string {
    return resolveTimeZone(getTenantTimeZone(), browserTimeZone());
}

/** El día (`YYYY-MM-DD`) de un valor de fecha o de un instante; null si no se lee. */
export function calendarDayOf(value: unknown, tz: string = companyTimeZone()): string | null {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : zonedToday(tz, value);
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (DATE_ONLY.test(raw)) return Number.isNaN(Date.parse(raw)) ? null : raw;
    const at = parseUtcDate(raw);
    return Number.isNaN(at.getTime()) ? null : zonedToday(tz, at);
}

/** Días de calendario entre hoy y la fecha: 0 hoy, 1 mañana, −1 ayer. */
export function daysFromToday(value: unknown, now: Date = new Date(), tz: string = companyTimeZone()): number | null {
    const day = calendarDayOf(value, tz);
    if (day === null) return null;
    const a = ymdToDay(day);
    const b = ymdToDay(zonedToday(tz, now));
    return a === null || b === null ? null : a - b;
}

/** «hoy», «mañana», «hace 3 días», «en 2 sem.», «hace 1 año». */
export function relativeDayLabel(days: number): string {
    if (days === 0) return __('hoy');
    if (days === 1) return __('mañana');
    if (days === -1) return __('ayer');
    const n = Math.abs(days);
    const say = (ahead: string, ago: string, count: number): string => (days > 0 ? ahead : ago).replace('%d', String(count));
    if (n < 7) return say(__('en %d días'), __('hace %d días'), n);
    if (n < 30) return say(__('en %d sem.'), __('hace %d sem.'), Math.round(n / 7));
    if (n < 365) {
        const months = Math.round(n / 30);
        // Singular de verdad: «en 1 mes», no «en 1 meses».
        return months === 1 ? (days > 0 ? __('en 1 mes') : __('hace 1 mes')) : say(__('en %d meses'), __('hace %d meses'), months);
    }
    const years = Math.round(n / 365);
    return years === 1 ? (days > 0 ? __('en 1 año') : __('hace 1 año')) : say(__('en %d años'), __('hace %d años'), years);
}

/** Lo mismo, a partir del valor guardado; null si no es una fecha. */
export function relativeDay(value: unknown, now: Date = new Date(), tz: string = companyTimeZone()): string | null {
    const days = daysFromToday(value, now, tz);
    return days === null ? null : relativeDayLabel(days);
}
