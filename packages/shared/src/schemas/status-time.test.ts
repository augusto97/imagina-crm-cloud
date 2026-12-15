import { describe, expect, it } from 'vitest';
import { formatElapsed, statusTimeSpans } from './status-time';

const H = 3_600_000;
const D = 24 * H;
const t0 = Date.UTC(2026, 11, 1, 12);
const iso = (ms: number): string => new Date(ms).toISOString();

describe('statusTimeSpans (A18)', () => {
    it('suma los tramos entre cambios; el actual corre hasta ahora y va primero', () => {
        const r = statusTimeSpans(
            [
                { at: iso(t0), from: null, to: 'nuevo' },
                { at: iso(t0 + 1 * D), from: 'nuevo', to: 'revision' },
                { at: iso(t0 + 3 * D), from: 'revision', to: 'nuevo' },
                { at: iso(t0 + 4 * D), from: 'nuevo', to: 'revision' },
            ],
            { createdAt: iso(t0), current: 'revision', now: t0 + 6 * D },
        );
        expect(r.spans).toEqual([
            { value: 'revision', ms: 4 * D, visits: 2, current: true },
            { value: 'nuevo', ms: 2 * D, visits: 2, current: false },
        ]);
        expect(r.since).toBe(iso(t0 + 4 * D));
    });

    it('sin cambios registrados, el valor actual corre desde la creación', () => {
        const r = statusTimeSpans([], { createdAt: iso(t0), current: 'nuevo', now: t0 + 2 * H });
        expect(r.spans).toEqual([{ value: 'nuevo', ms: 2 * H, visits: 1, current: true }]);
        expect(r.since).toBe(iso(t0));
    });

    it('si el primer cambio conocido no sale de vacío, lo anterior es de su «from» desde la creación', () => {
        const r = statusTimeSpans([{ at: iso(t0 + 5 * D), from: 'nuevo', to: 'hecho' }], { createdAt: iso(t0), current: 'hecho', now: t0 + 6 * D });
        expect(r.spans).toEqual([
            { value: 'hecho', ms: 1 * D, visits: 1, current: true },
            { value: 'nuevo', ms: 5 * D, visits: 1, current: false },
        ]);
    });

    it('vacío no cuenta como estado; si el registro y la actividad no coinciden, manda el registro', () => {
        const r = statusTimeSpans([{ at: iso(t0 + D), from: null, to: 'nuevo' }], { createdAt: iso(t0), current: 'otro', now: t0 + 2 * D });
        expect(r.spans).toEqual([{ value: 'otro', ms: D, visits: 1, current: true }]);
        expect(statusTimeSpans([], { createdAt: iso(t0), current: null, now: t0 + D })).toEqual({ spans: [], since: null });
    });
});

describe('formatElapsed', () => {
    it('una unidad, o dos en largo', () => {
        expect(formatElapsed(20_000)).toBe('menos de 1 min');
        expect(formatElapsed(12 * 60_000)).toBe('12 min');
        expect(formatElapsed(5 * H + 10 * 60_000)).toBe('5 h');
        expect(formatElapsed(5 * H + 10 * 60_000, true)).toBe('5 h 10 min');
        expect(formatElapsed(3 * D + 4 * H, true)).toBe('3 d 4 h');
        expect(formatElapsed(20 * D)).toBe('2 sem');
        expect(formatElapsed(65 * D)).toBe('2 meses');
    });
});
