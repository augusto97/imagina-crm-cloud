-- v0.1.521 (ADR-S125): respuestas que llenaron el campo trampa. Esperan en la
-- misma tabla que las que faltan por confirmar (son una respuesta YA validada
-- que todavía no es un registro), marcadas aparte y con lo que decía la trampa.
ALTER TABLE "form_pending_submissions" ADD COLUMN "discarded" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "form_pending_submissions" ADD COLUMN "trap" varchar(120);
--> statement-breakpoint
CREATE INDEX "form_pending_discarded_ix" ON "form_pending_submissions" ("tenant_id", "form_id", "id" DESC) WHERE "discarded";
