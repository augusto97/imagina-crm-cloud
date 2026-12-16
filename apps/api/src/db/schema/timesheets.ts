import { bigint, date, index, integer, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants';
import { users } from './users';

/**
 * v0.1.508 (I11) — La semana (lunes) que una persona envió a aprobar, con su
 * estado. Las horas salen de `time_entries`; aquí queda el total al enviarla y
 * la decisión (RLS por empresa).
 */
export const timesheetWeeks = pgTable(
    'timesheet_weeks',
    {
        id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
        tenantId: bigint('tenant_id', { mode: 'number' })
            .notNull()
            .references(() => tenants.id, { onDelete: 'cascade' }),
        userId: bigint('user_id', { mode: 'number' })
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        weekStart: date('week_start', { mode: 'string' }).notNull(),
        status: varchar('status', { length: 12 }).notNull().default('submitted'),
        totalSeconds: integer('total_seconds').notNull().default(0),
        note: varchar('note', { length: 500 }).notNull().default(''),
        submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
        decidedBy: bigint('decided_by', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
        decidedAt: timestamp('decided_at', { withTimezone: true }),
        decisionNote: varchar('decision_note', { length: 500 }).notNull().default(''),
    },
    (t) => [uniqueIndex('timesheet_weeks_user_week_uq').on(t.tenantId, t.userId, t.weekStart), index('timesheet_weeks_week_ix').on(t.tenantId, t.weekStart)],
);
