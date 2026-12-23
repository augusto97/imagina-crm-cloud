-- v0.1.526 (ADR-S128): trabajos en segundo plano (importar, editar en bloque,
-- exportar). La verdad vive aquí, no en la cola: la cola sólo despierta al
-- proceso que trabaja. `lease_*` = quién lo está haciendo ahora; si ese proceso
-- muere, el plazo vence y otro sigue desde `state`.
CREATE TABLE "background_jobs" (
    "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "tenant_id" bigint NOT NULL REFERENCES "tenants" ("id") ON DELETE CASCADE,
    "user_id" bigint NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "list_id" bigint REFERENCES "lists" ("id") ON DELETE CASCADE,
    "kind" varchar(24) NOT NULL,
    "title" varchar(300) NOT NULL,
    "status" varchar(12) NOT NULL DEFAULT 'queued',
    "done" integer NOT NULL DEFAULT 0,
    "total" integer NOT NULL DEFAULT 0,
    -- Lo pedido (el archivo, los ids, las operaciones). Se vacía al terminar.
    "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
    -- Por dónde va.
    "state" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "result" jsonb,
    "error" text,
    "cancel_requested" boolean NOT NULL DEFAULT false,
    -- La persona la sacó de su bandeja.
    "dismissed" boolean NOT NULL DEFAULT false,
    "edit_id" bigint REFERENCES "bulk_edits" ("id") ON DELETE SET NULL,
    "file_key" varchar(300),
    "file_name" varchar(250),
    "file_mime" varchar(120),
    "file_size" bigint,
    "file_rows" integer,
    "file_expires_at" timestamptz,
    "lease_token" varchar(32),
    "lease_until" timestamptz,
    -- Turnos tomados (cada uno trabaja unos segundos y deja pasar a otros).
    "turn" integer NOT NULL DEFAULT 0,
    -- Veces que un turno se cortó sin cerrar (proceso caído): a la cuarta se da por fallido.
    "interruptions" integer NOT NULL DEFAULT 0,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "started_at" timestamptz,
    "finished_at" timestamptz
);
--> statement-breakpoint
CREATE INDEX "background_jobs_user_ix" ON "background_jobs" ("tenant_id", "user_id", "id" DESC);
--> statement-breakpoint
CREATE INDEX "background_jobs_active_ix" ON "background_jobs" ("id") WHERE "status" IN ('queued', 'running');
--> statement-breakpoint
CREATE INDEX "background_jobs_file_ix" ON "background_jobs" ("file_expires_at") WHERE "file_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "background_jobs_list_ix" ON "background_jobs" ("list_id");
--> statement-breakpoint
CREATE INDEX "background_jobs_edit_ix" ON "background_jobs" ("edit_id") WHERE "edit_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "background_jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "background_jobs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "background_jobs"
    USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::bigint)
    WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::bigint);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "background_jobs" TO imagina_app;
