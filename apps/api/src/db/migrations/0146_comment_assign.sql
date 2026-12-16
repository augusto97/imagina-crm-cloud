-- v0.1.507 (C11) — Comentarios asignados: «Asignar a…» y «Resolver».
-- Un comentario puede quedar a cargo de una persona del equipo hasta que se
-- resuelve; los pendientes salen en «Mi trabajo» de esa persona.
ALTER TABLE "comments" ADD COLUMN IF NOT EXISTS "assigned_to" bigint;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN IF NOT EXISTS "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN IF NOT EXISTS "resolved_by" bigint;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comments_assigned_open_idx" ON "comments" ("tenant_id", "assigned_to") WHERE "assigned_to" IS NOT NULL AND "resolved_at" IS NULL AND "deleted_at" IS NULL;
