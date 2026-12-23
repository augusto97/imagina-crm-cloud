import { jsonb, bigint, boolean, index, pgEnum, pgTable, primaryKey, timestamp } from 'drizzle-orm/pg-core';
import { ROLES } from '@imagina-base/shared';
import { customRoles } from './custom-roles';
import { tenants } from './tenants';
import { users } from './users';

// Los 5 roles del plugin (STANDALONE.md §5) + `guest` (C3, invitados externos).
export const membershipRole = pgEnum('membership_role', ROLES);

export const memberships = pgTable(
    'memberships',
    {
        userId: bigint('user_id', { mode: 'number' })
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        tenantId: bigint('tenant_id', { mode: 'number' })
            .notNull()
            .references(() => tenants.id, { onDelete: 'cascade' }),
        role: membershipRole('role').notNull(),
        // v0.1.107 — preferencias del usuario EN este workspace (favoritos).
        settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
        // C2 — rol PROPIO (capacidades); `role` sigue siendo su base.
        customRoleId: bigint('custom_role_id', { mode: 'number' }).references(() => customRoles.id, { onDelete: 'set null' }),
        /**
         * Cuándo la persona ENTRÓ por primera vez a la empresa. NULL = un admin
         * sumó una cuenta que ya existía y la persona todavía no entró: hasta
         * entonces su nombre no se muestra y su firma de correo no se usa.
         */
        joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow(),
        /**
         * v0.1.449 (ADR-S108) — la persona entra a esta empresa CLIENTE como
         * parte de su agencia (admin con rastro). El guard revalida en cada
         * pedido que siga siendo admin de la agencia de esta empresa.
         */
        viaAgency: boolean('via_agency').notNull().default(false),
        /**
         * Revisión de accesos — la última vez que la persona usó ESTA empresa en
         * la app (con margen de una hora; no cuentan sus tokens ni el operador que
         * la impersona). NULL = no entró desde `seenSince`.
         */
        lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
        /** Desde cuándo se anota `lastSeenAt` para esta membresía. */
        seenSince: timestamp('seen_since', { withTimezone: true }).notNull().defaultNow(),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.tenantId] }),
        index('memberships_tenant_idx').on(t.tenantId),
    ],
);
