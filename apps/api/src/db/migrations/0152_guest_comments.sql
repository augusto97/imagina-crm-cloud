-- v0.1.525 — Los comentarios internos dejan de llegarle a los invitados de
-- afuera. Lo que escribió un invitado pasa a `guest` (su conversación con el
-- equipo): lo que se le responda desde ahora le llega. Lo que el equipo ya había
-- respondido sigue interno: la app le decía «sólo la ve el equipo».
UPDATE "comments" c SET "visibility" = 'guest'
WHERE c."visibility" = 'internal' AND EXISTS (
    SELECT 1 FROM "memberships" m
    WHERE m."user_id" = c."user_id" AND m."tenant_id" = c."tenant_id" AND m."role"::text = 'guest'
);
