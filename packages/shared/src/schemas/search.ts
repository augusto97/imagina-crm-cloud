import { z } from 'zod';
import { idSchema } from './common';

/**
 * Búsqueda GLOBAL de registros (paleta de comandos, Ctrl+K): por el título y
 * los demás datos cortos de cada lista que la persona puede ver (textos,
 * correos, teléfonos, IDs, opciones, personas, equipos, números y fechas), con
 * el mismo ACL por lista del listado (alcance de lectura + campos ocultos).
 * Una sola consulta. Lo escrito se entiende en `field-types/search-query.ts`.
 */
export const globalSearchQuerySchema = z.object({
    q: z.string().trim().min(1).max(100),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type GlobalSearchQuery = z.infer<typeof globalSearchQuerySchema>;

export const globalSearchHitSchema = z.object({
    record_id: idSchema,
    parent_id: idSchema.nullable(),
    title: z.string(),
    /** El valor del primer campo que coincidió, si no fue el título (lo leen las pestañas abiertas de antes). */
    match: z.string().nullable().optional(),
    /** En qué campos coincidió, cuando el título no lo explica: «Estado: Pagada», «Monto: $ 1.500.000». */
    matches: z.array(z.object({ label: z.string(), value: z.string() })).default([]),
    list_id: idSchema,
    list_slug: z.string(),
    list_name: z.string(),
    list_icon: z.string().nullable(),
    list_color: z.string().nullable(),
    updated_at: z.string(),
});
export type GlobalSearchHit = z.infer<typeof globalSearchHitSchema>;
