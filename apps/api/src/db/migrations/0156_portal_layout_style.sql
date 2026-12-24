-- v0.1.529 (ADR-S122) — Los estilos de la ficha también en el portal del
-- cliente. Sin ajuste, un portal usa «Limpia»; los que ya están abiertos o ya
-- tenían un diseño quedan en «Clásico», como los ven hoy sus clientes: nadie se
-- encuentra otra página sin que la empresa lo haya pedido.
UPDATE lists
SET settings = settings || '{"portal_layout_style":"classic"}'::jsonb
WHERE NOT (settings ? 'portal_layout_style')
  AND (
      settings->'portal'->>'enabled' = 'true'
      OR jsonb_typeof(settings->'portal_layout_v3') = 'object'
      OR (settings ? 'portal_template' AND jsonb_typeof(settings->'portal_template') <> 'null')
  );
