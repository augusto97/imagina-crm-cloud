import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { bulkEdits } from './bulk-edits';
import { lists } from './lists';
import { tenants } from './tenants';
import { users } from './users';

/** v0.1.526 (ADR-S128) — Trabajos en segundo plano de una persona. Datos de la empresa (RLS). */
export const backgroundJobs = pgTable(
    'background_jobs',
    {
        id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
        tenantId: bigint('tenant_id', { mode: 'number' })
            .notNull()
            .references(() => tenants.id, { onDelete: 'cascade' }),
        userId: bigint('user_id', { mode: 'number' })
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        listId: bigint('list_id', { mode: 'number' }).references(() => lists.id, { onDelete: 'cascade' }),
        kind: varchar('kind', { length: 24 }).notNull(),
        title: varchar('title', { length: 300 }).notNull(),
        status: varchar('status', { length: 12 }).notNull().default('queued'),
        done: integer('done').notNull().default(0),
        total: integer('total').notNull().default(0),
        payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
        state: jsonb('state').$type<Record<string, unknown>>().notNull().default({}),
        result: jsonb('result').$type<Record<string, unknown>>(),
        error: text('error'),
        cancelRequested: boolean('cancel_requested').notNull().default(false),
        dismissed: boolean('dismissed').notNull().default(false),
        editId: bigint('edit_id', { mode: 'number' }).references(() => bulkEdits.id, { onDelete: 'set null' }),
        fileKey: varchar('file_key', { length: 300 }),
        fileName: varchar('file_name', { length: 250 }),
        fileMime: varchar('file_mime', { length: 120 }),
        fileSize: bigint('file_size', { mode: 'number' }),
        fileRows: integer('file_rows'),
        fileExpiresAt: timestamp('file_expires_at', { withTimezone: true }),
        leaseToken: varchar('lease_token', { length: 32 }),
        leaseUntil: timestamp('lease_until', { withTimezone: true }),
        turn: integer('turn').notNull().default(0),
        interruptions: integer('interruptions').notNull().default(0),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        startedAt: timestamp('started_at', { withTimezone: true }),
        finishedAt: timestamp('finished_at', { withTimezone: true }),
    },
    (t) => [index('background_jobs_user_ix').on(t.tenantId, t.userId, t.id)],
);
export type BackgroundJobRow = typeof backgroundJobs.$inferSelect;
