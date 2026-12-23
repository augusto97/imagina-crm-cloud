-- Revisión de accesos — cuándo usó por última vez cada persona ESTA EMPRESA (la
-- sesión es de la cuenta y puede ser de otra empresa: no sirve para esto). Lo
-- anota el servidor, a lo sumo una vez por hora. NULL = no entró desde
-- `seen_since`, que es desde cuándo se anota: para lo que ya existe, el momento
-- de esta migración; para una membresía nueva, cuando se crea.
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "seen_since" timestamp with time zone DEFAULT now() NOT NULL;
