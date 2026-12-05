-- v0.1.492 (ADR-S118) — Se retiran los Informes (ADR-S114): cada informe pasa
-- a ser un TABLERO con estilo Informe, sin perder nada.
--
-- Pedido del usuario (2026-12-04): el editor de informes repetía lo que el
-- tablero ya hace (secciones, texto, modo informe, PDF con estilo, envíos
-- programados) y le faltaba lo que el tablero sí tiene (tamaños, estilos, IA).
--
-- Cada bloque, en su orden, queda como un widget a todo el ancho:
--   título → `heading` (1 fila) · texto → `text` (el formato sencillo queda
--   en texto plano: sin `**`, y un enlace `[t](url)` como «t (url)») ·
--   separador → `divider` · dato → el MISMO widget (tipo, lista, ajustes) ·
--   columnas → sus 2-3 datos lado a lado, con el alto del mayor · salto de
--   página → nada (el PDF del tablero arma sus páginas solo).
-- El tablero hereda nombre, descripción, visibilidad, roles, dueño y fecha
-- de creación; el período y la comparación del informe quedan como los del
-- tablero por defecto (`default_period` / `default_compare`), y
-- `from_report_id` recuerda de dónde vino (el enlace viejo lo usa).
-- Sus envíos programados pasan al tablero nuevo (mismo horario, destinatarios
-- y PDF). Al final la tabla `reports` queda vacía.
DO $$
DECLARE
    r record;
    b jsonb;
    c jsonb;
    ws jsonb;
    y int;
    seq int;
    h int;
    n int;
    k int;
    wd int;
    hmax int;
    txt text;
    new_id bigint;
BEGIN
    FOR r IN SELECT * FROM "reports" ORDER BY "tenant_id", "position", "id" LOOP
        ws := '[]'::jsonb;
        y := 0;
        seq := 0;
        FOR b IN
            SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r."blocks") = 'array' THEN r."blocks" ELSE '[]'::jsonb END)
        LOOP
            seq := seq + 1;
            IF b->>'type' = 'heading' THEN
                ws := ws || jsonb_build_array(jsonb_build_object(
                    'id', 'r' || r."id" || '-' || seq, 'type', 'heading', 'title', coalesce(b->>'text', ''), 'list_id', 0,
                    'config', jsonb_build_object('subtitle', coalesce(b->>'subtitle', '')),
                    'layout', jsonb_build_object('x', 0, 'y', y, 'w', 12, 'h', 1)));
                y := y + 1;
            ELSIF b->>'type' = 'text' THEN
                txt := coalesce(b->>'text', '');
                txt := regexp_replace(txt, '\[([^]]+)\]\((https?://[^)\s]+)\)', '\1 (\2)', 'g');
                txt := replace(txt, '**', '');
                h := greatest(2, least(8, 1 + ceil(length(txt) / 160.0)::int + (length(txt) - length(replace(txt, E'\n', ''))) / 3));
                ws := ws || jsonb_build_array(jsonb_build_object(
                    'id', 'r' || r."id" || '-' || seq, 'type', 'text', 'title', '', 'list_id', 0,
                    'config', jsonb_build_object('text', txt),
                    'layout', jsonb_build_object('x', 0, 'y', y, 'w', 12, 'h', h)));
                y := y + h;
            ELSIF b->>'type' = 'divider' THEN
                ws := ws || jsonb_build_array(jsonb_build_object(
                    'id', 'r' || r."id" || '-' || seq, 'type', 'divider', 'title', '', 'list_id', 0, 'config', '{}'::jsonb,
                    'layout', jsonb_build_object('x', 0, 'y', y, 'w', 12, 'h', 1)));
                y := y + 1;
            ELSIF b->>'type' = 'widget' AND jsonb_typeof(b->'widget') = 'object' THEN
                h := CASE b->'widget'->>'type'
                    WHEN 'kpi' THEN 2 WHEN 'stat_delta' THEN 2 WHEN 'gauge' THEN 3
                    WHEN 'table' THEN 5 WHEN 'pivot' THEN 5 WHEN 'forecast' THEN 5
                    ELSE 4 END;
                ws := ws || jsonb_build_array(jsonb_build_object(
                    'id', 'r' || r."id" || '-' || seq, 'type', b->'widget'->>'type', 'title', coalesce(b->'widget'->>'title', ''),
                    'list_id', coalesce((b->'widget'->>'list_id')::bigint, 0),
                    'config', CASE WHEN jsonb_typeof(b->'widget'->'config') = 'object' THEN b->'widget'->'config' ELSE '{}'::jsonb END,
                    'layout', jsonb_build_object('x', 0, 'y', y, 'w', 12, 'h', h)));
                y := y + h;
            ELSIF b->>'type' = 'columns' AND jsonb_typeof(b->'children') = 'array' AND jsonb_array_length(b->'children') > 0 THEN
                n := least(3, jsonb_array_length(b->'children'));
                wd := 12 / n;
                SELECT max(CASE x.value->'widget'->>'type'
                    WHEN 'kpi' THEN 2 WHEN 'stat_delta' THEN 2 WHEN 'gauge' THEN 3
                    WHEN 'table' THEN 5 WHEN 'pivot' THEN 5 WHEN 'forecast' THEN 5
                    ELSE 4 END)
                INTO hmax FROM jsonb_array_elements(b->'children') x;
                k := 0;
                FOR c IN SELECT value FROM jsonb_array_elements(b->'children') LIMIT 3 LOOP
                    IF jsonb_typeof(c->'widget') = 'object' THEN
                        ws := ws || jsonb_build_array(jsonb_build_object(
                            'id', 'r' || r."id" || '-' || seq || '-' || k, 'type', c->'widget'->>'type', 'title', coalesce(c->'widget'->>'title', ''),
                            'list_id', coalesce((c->'widget'->>'list_id')::bigint, 0),
                            'config', CASE WHEN jsonb_typeof(c->'widget'->'config') = 'object' THEN c->'widget'->'config' ELSE '{}'::jsonb END,
                            'layout', jsonb_build_object('x', k * wd, 'y', y, 'w', wd, 'h', hmax)));
                    END IF;
                    k := k + 1;
                END LOOP;
                y := y + coalesce(hmax, 4);
            END IF;
            -- `page_break` y lo que no se reconozca: no pasan.
        END LOOP;

        INSERT INTO "dashboards" (
            "tenant_id", "user_id", "name", "description", "widgets", "settings", "position",
            "visibility", "allowed_roles", "created_by", "created_at", "updated_at"
        ) VALUES (
            r."tenant_id", r."created_by", r."name", r."description", ws,
            jsonb_strip_nulls(jsonb_build_object(
                'style', 'informe',
                'default_period', nullif(r."settings"->>'period', ''),
                'default_compare', nullif(r."settings"->>'compare', ''),
                'from_report_id', r."id")),
            (SELECT coalesce(max(d."position"), 0) + 1 FROM "dashboards" d WHERE d."tenant_id" = r."tenant_id"),
            r."visibility", coalesce(r."allowed_roles", '[]'::jsonb), r."created_by", r."created_at", now()
        ) RETURNING "id" INTO new_id;

        UPDATE "dashboard_subscriptions"
        SET "dashboard_id" = new_id, "report_id" = NULL, "updated_at" = now()
        WHERE "report_id" = r."id";
    END LOOP;

    DELETE FROM "reports";
END $$;
