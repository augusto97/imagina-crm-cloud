-- Tema de la app (claro, oscuro o automático) guardado en la cuenta: el mismo en
-- todos los dispositivos de la persona. NULL = todavía no eligió (cada
-- dispositivo sigue con el suyo).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "theme" varchar(8);
