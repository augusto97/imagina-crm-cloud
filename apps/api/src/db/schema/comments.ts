import { bigint, jsonb, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { lists } from './lists';
import { records } from './records';
import { tenants } from './tenants';

/** Comentarios por record, threading a 1 nivel (CONTRACT.md §1). */
export const comments = pgTable('comments', {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    tenantId: bigint('tenant_id', { mode: 'number' })
        .notNull()
        .references(() => tenants.id),
    listId: bigint('list_id', { mode: 'number' })
        .notNull()
        .references(() => lists.id, { onDelete: 'cascade' }),
    recordId: bigint('record_id', { mode: 'number' })
        .notNull()
        .references(() => records.id, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    body: text('body').notNull(),
    kind: varchar('kind', { length: 16 }).notNull().default('note'),
    parentId: bigint('parent_id', { mode: 'number' }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    // Quién lo ve: 'internal' (sólo el equipo) | 'client' (también el portal) |
    // 'guest' (también el invitado de afuera, v0.1.525).
    visibility: varchar('visibility', { length: 16 }).notNull().default('internal'),
    /** v0.1.507 (C11) — a quién le toca (una persona del equipo) hasta que se resuelve. */
    assignedTo: bigint('assigned_to', { mode: 'number' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: bigint('resolved_by', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
});
