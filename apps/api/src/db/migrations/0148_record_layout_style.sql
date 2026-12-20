-- v0.1.517 (ADR-S122) — Estilos de la ficha diseñada. Sin ajuste, una lista
-- usa el estilo «Limpia»; las que ya tenían un diseño PROPIO guardado (v3 o la
-- plantilla personalizada v2) quedan en «Clásico», el aspecto con el que se
-- diseñaron: nadie ve cambiar una ficha que armó a mano sin pedirlo. Las que
-- usan una plantilla integrada o el diseño automático pasan a «Limpia».
UPDATE lists
SET settings = settings || '{"record_layout_style":"classic"}'::jsonb
WHERE NOT (settings ? 'record_layout_style')
  AND (
      (settings ? 'record_layout_v3' AND jsonb_typeof(settings->'record_layout_v3') = 'object')
      OR settings->>'crm_template_id' = 'custom'
  );
