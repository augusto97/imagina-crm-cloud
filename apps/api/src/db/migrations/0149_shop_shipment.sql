-- v0.1.521 (ADR-S123) — El envío de un pedido de la tienda (transportadora,
-- guía, enlace) y los avisos que ya le llegaron a quien compró, por estado.
ALTER TABLE "shop_orders" ADD COLUMN "shipment" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "notified" jsonb DEFAULT '{}'::jsonb NOT NULL;
