import { z } from 'zod';

/**
 * v0.1.517 (ADR-S122) — Estilo de la ficha diseñada, por lista
 * (`settings.record_layout_style`). Cambia CÓMO se dibuja (cabecera,
 * tarjetas, propiedades, etapas, tipografía), no QUÉ muestra: el mismo
 * diseño (v3, integrado o automático) se ve en cualquiera de los cuatro.
 *
 * - `clean` (Limpia): sin cajas, líneas finas, título grande, columna de
 *   propiedades al costado. El de toda lista nueva.
 * - `executive` (Ejecutiva): tarjetas blancas con borde sobre fondo gris,
 *   ruta de etapas con flechas, cifras en una franja.
 * - `spotlight` (Destacada): portada oscura con el título y la cifra clave,
 *   tarjetas suaves con títulos de icono.
 * - `classic` (Clásico): el de siempre (v0.1.230-516), con sus variantes y
 *   ajustes de esquinas, espacio y superficie. La migración 0148 lo fija en
 *   las listas que ya tenían un diseño propio guardado.
 */
export const RECORD_STYLES = ['clean', 'executive', 'spotlight', 'classic'] as const;
export const recordStyleSchema = z.enum(RECORD_STYLES);
export type RecordStyle = z.infer<typeof recordStyleSchema>;

export const DEFAULT_RECORD_STYLE: RecordStyle = 'clean';

/** El estilo de la lista; sin uno válido, el de toda lista nueva. Nunca lanza. */
export function readRecordStyle(settings: Record<string, unknown> | null | undefined): RecordStyle {
    const parsed = recordStyleSchema.safeParse((settings ?? {}).record_layout_style);
    return parsed.success ? parsed.data : DEFAULT_RECORD_STYLE;
}

/**
 * v0.1.529 — El estilo del portal del cliente (`settings.portal_layout_style`):
 * los mismos cuatro, elegidos aparte de los de la ficha del equipo. La migración
 * 0156 dejó en «Clásico» los portales que ya estaban abiertos.
 */
export function readPortalStyle(settings: Record<string, unknown> | null | undefined): RecordStyle {
    const parsed = recordStyleSchema.safeParse((settings ?? {}).portal_layout_style);
    return parsed.success ? parsed.data : DEFAULT_RECORD_STYLE;
}
