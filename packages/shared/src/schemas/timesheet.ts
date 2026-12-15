import { z } from 'zod';
import { idSchema, isoDateSchema } from './common';
import { addDaysYmd } from './timezone';

/**
 * v0.1.508 (I11) — Hoja de horas semanal con aprobación.
 *
 * La semana de una persona sale del registro de tiempo de siempre
 * (`time_entries`): registros en filas, lunes a domingo en columnas. La persona
 * la envía a aprobar; un admin o un manager la aprueba o la rechaza (con una
 * nota). Una semana aprobada queda cerrada: no se agrega, cambia ni borra
 * tiempo en ella hasta que la rechacen.
 */

export const TIMESHEET_STATUSES = ['submitted', 'approved', 'rejected'] as const;
export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number];

export const TIMESHEET_STATUS_LABELS: Record<TimesheetStatus, string> = {
    submitted: 'Enviada a aprobar',
    approved: 'Aprobada',
    rejected: 'Rechazada',
};

export const timesheetWeekQuerySchema = z.object({ week: isoDateSchema.optional() });
export type TimesheetWeekQuery = z.infer<typeof timesheetWeekQuerySchema>;

export const submitTimesheetSchema = z.object({ week_start: isoDateSchema, note: z.string().trim().max(500).optional() }).strict();
export type SubmitTimesheetInput = z.infer<typeof submitTimesheetSchema>;

export const decideTimesheetSchema = z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).optional() }).strict();
export type DecideTimesheetInput = z.infer<typeof decideTimesheetSchema>;

export interface TimesheetSubmissionDto {
    id: number;
    user_id: number;
    week_start: string;
    status: TimesheetStatus;
    total_seconds: number;
    note: string;
    submitted_at: string;
    decided_by: number | null;
    decided_by_name: string | null;
    decided_at: string | null;
    decision_note: string;
}

export interface TimesheetRow {
    list_id: number;
    list_slug: string;
    list_name: string;
    record_id: number;
    record_title: string;
    /** Segundos por día, de lunes a domingo (7). */
    seconds: number[];
    total: number;
}

export interface TimesheetDto {
    user_id: number;
    user_name: string | null;
    week_start: string;
    /** Los 7 días (`AAAA-MM-DD`), de lunes a domingo. */
    days: string[];
    rows: TimesheetRow[];
    day_totals: number[];
    total: number;
    /** Hay un cronómetro en curso esta semana (su tiempo aún no suma). */
    running: boolean;
    submission: TimesheetSubmissionDto | null;
}

/** Una fila del equipo para quien aprueba: el total de la semana y en qué va. */
export interface TeamTimesheetRow {
    user_id: number;
    user_name: string;
    total: number;
    submission: TimesheetSubmissionDto | null;
}

export const teamTimesheetUserSchema = z.object({ user_id: idSchema });

/** El lunes de la semana de una fecha (`AAAA-MM-DD`). */
export function weekStartOf(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
    return addDaysYmd(ymd, dow === 0 ? -6 : 1 - dow);
}

/** Los 7 días de la semana que empieza en `weekStart` (lunes). */
export function weekDays(weekStart: string): string[] {
    return Array.from({ length: 7 }, (_, i) => addDaysYmd(weekStart, i));
}

/** Arma la grilla: entradas → filas por registro (orden: más horas primero) y totales por día. */
export function buildTimesheetGrid(
    weekStart: string,
    entries: ReadonlyArray<{ record_id: number; work_date: string; seconds: number }>,
): { rows: Map<number, number[]>; dayTotals: number[]; total: number } {
    const days = weekDays(weekStart);
    const rows = new Map<number, number[]>();
    const dayTotals = Array<number>(7).fill(0);
    for (const e of entries) {
        const i = days.indexOf(e.work_date.slice(0, 10));
        if (i < 0 || !(e.seconds > 0)) continue;
        const row = rows.get(e.record_id) ?? Array<number>(7).fill(0);
        row[i] = (row[i] ?? 0) + e.seconds;
        rows.set(e.record_id, row);
        dayTotals[i] = (dayTotals[i] ?? 0) + e.seconds;
    }
    return { rows, dayTotals, total: dayTotals.reduce((a, b) => a + b, 0) };
}

/** «7 h 30 min», «45 min», «—». */
export function formatHours(seconds: number): string {
    const min = Math.round(seconds / 60);
    if (min <= 0) return '—';
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h === 0) return `${m} min`;
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
