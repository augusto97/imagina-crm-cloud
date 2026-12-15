-- v0.1.508 (I11) — Hoja de horas semanal con aprobación. Una fila por persona y
-- semana (lunes) enviada a aprobar; las horas salen de time_entries.
CREATE TABLE IF NOT EXISTS "timesheet_weeks" (
    "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    "tenant_id" bigint NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
    "user_id" bigint NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "week_start" date NOT NULL,
    "status" varchar(12) NOT NULL DEFAULT 'submitted',
    "total_seconds" integer NOT NULL DEFAULT 0,
    "note" varchar(500) NOT NULL DEFAULT '',
    "submitted_at" timestamp with time zone NOT NULL DEFAULT now(),
    "decided_by" bigint REFERENCES "users"("id") ON DELETE SET NULL,
    "decided_at" timestamp with time zone,
    "decision_note" varchar(500) NOT NULL DEFAULT ''
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "timesheet_weeks_user_week_uq" ON "timesheet_weeks" ("tenant_id", "user_id", "week_start");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "timesheet_weeks_week_ix" ON "timesheet_weeks" ("tenant_id", "week_start");--> statement-breakpoint
ALTER TABLE "timesheet_weeks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "timesheet_weeks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "timesheet_weeks"
    USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::bigint)
    WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::bigint);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "timesheet_weeks" TO imagina_app;
