-- v0.1.521 (ADR-S124) — La compra que quedó sin terminar en una tienda.
--
-- Sólo existe si la persona MARCÓ la casilla para que le recuerden (nunca
-- viene marcada): `consent_at` es su autorización. Un carrito por correo y
-- tienda; se borra solo a los 30 días sin movimiento (retención). El `token`
-- es el enlace del correo: devuelve el carrito, nunca los datos de contacto.
CREATE TABLE IF NOT EXISTS "shop_carts" (
    "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "tenant_id" bigint NOT NULL REFERENCES "tenants" ("id") ON DELETE CASCADE,
    "shop_id" bigint NOT NULL REFERENCES "shops" ("id") ON DELETE CASCADE,
    "token" varchar(64) NOT NULL,
    "status" varchar(16) NOT NULL DEFAULT 'abierto',
    "email" varchar(254) NOT NULL,
    "name" varchar(120) NOT NULL DEFAULT '',
    "phone" varchar(40) NOT NULL DEFAULT '',
    "lines" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "items" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "total" numeric(14, 2) NOT NULL DEFAULT 0,
    "currency" varchar(8) NOT NULL DEFAULT '',
    "consent_at" timestamptz NOT NULL DEFAULT now(),
    "remind_at" timestamptz,
    "reminded_at" timestamptz,
    "bought_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "shop_carts_token_ux" ON "shop_carts" ("token");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "shop_carts_email_ux" ON "shop_carts" ("shop_id", "email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_carts_list_ix" ON "shop_carts" ("tenant_id", "shop_id", "updated_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_carts_due_ix" ON "shop_carts" ("remind_at") WHERE "remind_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_carts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shop_carts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "shop_carts"
    USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::bigint)
    WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::bigint);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "shop_carts" TO imagina_app;
