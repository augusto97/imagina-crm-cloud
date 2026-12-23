import { z } from 'zod';

/** ID numérico canónico. El slug es etiqueta humana; el ID es la verdad. */
export const idSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export type Id = z.infer<typeof idSchema>;

/**
 * Id que llega por QUERY STRING (texto → número). Tope en el entero seguro de
 * JS: más allá, `Number("9223372036854775808")` ya no es exacto y la base
 * respondía «out of range for type bigint» (500); ahora es un 400.
 */
export const queryIdSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** "1,2,3" → cada parte es un id seguro (ver `queryIdSchema`). */
export function allSafeIds(csv: string, sep = ','): boolean {
    return csv.split(sep).every((x) => Number.isSafeInteger(Number(x)));
}

/** Fechas SIEMPRE UTC/ISO en storage y en el API; el cliente formatea. */
export const isoDateTimeSchema = z.string().datetime({ offset: true });

/** ¿El día existe en el calendario? (`2026-02-31` y `9999-99-99` no). */
export function isRealDate(ymd: string): boolean {
    const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
    if (m < 1 || m > 12 || d < 1) return false;
    return d <= new Date(Date.UTC(2000, m, 0)).getUTCDate() && (m !== 2 || d < 29 || (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)));
}

export const isoDateSchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha va como AAAA-MM-DD.')
    .refine(isRealDate, 'Esa fecha no existe en el calendario.');

/**
 * Shape de error del contrato REST (CONTRACT.md §1):
 * `errors` es un mapa campo → mensaje para errores de validación.
 */
export const apiErrorSchema = z.object({
    code: z.string(),
    message: z.string(),
    data: z.object({
        status: z.number().int(),
        errors: z.record(z.string(), z.string()).optional(),
    }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/**
 * Meta de listados. Cursor pagination (keyset) — nunca OFFSET profundo
 * (STANDALONE.md §3.5 / §6). `total` es opcional porque contarlo puede ser caro.
 */
export const listMetaSchema = z.object({
    next_cursor: z.string().nullable(),
    total: z.number().int().nonnegative().optional(),
});
export type ListMeta = z.infer<typeof listMetaSchema>;

/** Envoltura estándar de listados: `{ data: [...], meta: { next_cursor } }`. */
export const paginated = <T extends z.ZodTypeAny>(item: T) =>
    z.object({
        data: z.array(item),
        meta: listMetaSchema,
    });

/**
 * `.partial()` como lo hacía Zod 3: lo que no llega en un PATCH queda AFUERA.
 *
 * En Zod 4 un campo con `.default()` / `.prefault()` dentro de `.partial()`
 * se rellena con su valor por defecto aunque no venga en el pedido. Los
 * servicios mezclan el pedido sobre lo guardado (`{...actual, ...pedido}`),
 * así que guardar UN ajuste devolvía los demás a su valor de fábrica.
 * Envuelve el resultado de `.partial()`:
 *
 *     export const updateXSchema = partialPatch(xSchema.partial());
 *
 * Lo que sí llega se valida igual (con sus defaults internos, como antes).
 */
export function partialPatch<T extends z.ZodObject>(schema: T): T {
    const shape: Record<string, z.ZodType> = {};
    let changed = false;
    for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
        if (!(field instanceof z.ZodOptional)) continue;
        const inner = field._zod.def.innerType as z.ZodType;
        let bare = inner;
        while (bare instanceof z.ZodDefault || bare instanceof z.ZodPrefault) {
            bare = bare._zod.def.innerType as z.ZodType;
        }
        if (bare === inner) continue;
        shape[key] = bare.optional();
        changed = true;
    }
    return changed ? (schema.extend(shape) as unknown as T) : schema;
}
