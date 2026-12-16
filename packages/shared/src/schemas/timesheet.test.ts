import { describe, expect, it } from 'vitest';
import { buildTimesheetGrid, decideTimesheetSchema, formatHours, weekDays, weekStartOf } from './timesheet';

describe('hoja de horas (I11)', () => {
    it('el lunes de la semana de cualquier día (domingo incluido)', () => {
        expect(weekStartOf('2026-12-15')).toBe('2026-12-14'); // martes → lunes
        expect(weekStartOf('2026-12-14')).toBe('2026-12-14');
        expect(weekStartOf('2026-12-20')).toBe('2026-12-14'); // domingo → lunes anterior
        expect(weekStartOf('2027-01-01')).toBe('2026-12-28'); // cruza el año
        expect(weekDays('2026-12-28')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    });

    it('arma filas por registro y totales por día; ignora lo de otra semana o en curso', () => {
        const g = buildTimesheetGrid('2026-12-14', [
            { record_id: 1, work_date: '2026-12-14', seconds: 3600 },
            { record_id: 1, work_date: '2026-12-14', seconds: 1800 },
            { record_id: 2, work_date: '2026-12-16', seconds: 7200 },
            { record_id: 2, work_date: '2026-12-21', seconds: 999 }, // otra semana
            { record_id: 3, work_date: '2026-12-15', seconds: 0 }, // cronómetro en curso
        ]);
        expect(g.rows.get(1)).toEqual([5400, 0, 0, 0, 0, 0, 0]);
        expect(g.rows.get(2)).toEqual([0, 0, 7200, 0, 0, 0, 0]);
        expect(g.rows.has(3)).toBe(false);
        expect(g.dayTotals).toEqual([5400, 0, 7200, 0, 0, 0, 0]);
        expect(g.total).toBe(12600);
    });

    it('formato de horas y decisión válida', () => {
        expect(formatHours(0)).toBe('—');
        expect(formatHours(45 * 60)).toBe('45 min');
        expect(formatHours(7.5 * 3600)).toBe('7 h 30 min');
        expect(formatHours(8 * 3600)).toBe('8 h');
        expect(decideTimesheetSchema.safeParse({ decision: 'approve' }).success).toBe(true);
        expect(decideTimesheetSchema.safeParse({ decision: 'maybe' }).success).toBe(false);
    });
});
