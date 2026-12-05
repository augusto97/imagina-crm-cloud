-- v0.1.493 (ADR-S118) — Se borra la tabla de informes, vacía desde la 0144
-- (cada informe pasó a ser un tablero, con sus envíos). Si quedara alguno sin
-- convertir, la migración se detiene en voz alta en vez de borrarlo.
DO $$
BEGIN
    IF to_regclass('public.reports') IS NOT NULL AND EXISTS (SELECT 1 FROM "reports") THEN
        RAISE EXCEPTION 'Quedan informes sin convertir en tableros: corre la migración 0144 antes de borrar la tabla.';
    END IF;
END $$;--> statement-breakpoint
-- Los envíos programados vuelven a ser sólo de tableros.
ALTER TABLE "dashboard_subscriptions" DROP CONSTRAINT IF EXISTS "dashboard_subscriptions_target_ck";--> statement-breakpoint
DROP INDEX IF EXISTS "dashboard_subscriptions_report_ix";--> statement-breakpoint
ALTER TABLE "dashboard_subscriptions" DROP COLUMN IF EXISTS "report_id";--> statement-breakpoint
ALTER TABLE "dashboard_subscriptions" ALTER COLUMN "dashboard_id" SET NOT NULL;--> statement-breakpoint
DROP TABLE IF EXISTS "reports";
