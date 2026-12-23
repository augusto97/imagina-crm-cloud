import { z } from 'zod';
import { listFeaturesInputSchema } from './list-features';
import { idSchema, isoDateTimeSchema } from './common';
import { scopeSchema } from './list-permissions';
import { listSlugSchema } from './slug';

export const listSchema = z.object({
    id: idSchema,
    slug: listSlugSchema,
    name: z.string().min(1).max(190),
    icon: z.string().max(64).nullable().default(null),
    color: z.string().max(32).nullable().default(null),
    settings: z.record(z.string(), z.unknown()).prefault({}),
    position: z.number().int().nonnegative().default(0),
    /** Carpeta del menú, o null = cuelga de la raíz (v0.1.130). */
    group_id: idSchema.nullable().default(null),
    created_at: isoDateTimeSchema,
    updated_at: isoDateTimeSchema,
    /**
     * C4 (v0.1.457) — lo que la persona que pide puede hacer con los campos de
     * ESTA lista, derivado de su acceso (rol, rol propio, equipo o persona) y
     * nunca persistido: los campos que ve pero no puede cambiar (candado con
     * el motivo en la celda, la ficha y el alta). Sólo en las respuestas.
     */
    my_access: z
        .object({
            readonly_field_ids: z.array(idSchema),
            /**
             * v0.1.470 — los campos que el rol de quien pregunta NO ve (por
             * slug, como `fields_hidden`): la ficha no los cuenta en «Otros
             * campos» (el registro ya llega sin sus valores).
             */
            hidden_field_slugs: z.array(z.string()).optional(),
            /**
             * v0.1.525 — qué registros de ESTA lista ve, crea, cambia y borra
             * quien pregunta (su permiso en la lista recortado por las
             * capacidades de su rol): la pantalla no ofrece lo que el servidor
             * rechazaría. No va para invitados: lo suyo depende de cada
             * registro compartido.
             */
            view: scopeSchema.optional(),
            create: z.boolean().optional(),
            edit: scopeSchema.optional(),
            delete: scopeSchema.optional(),
            /** Con alcance «los asignados»: con qué campos se mira si un registro es suyo. */
            assignment: z
                .object({
                    user_field_id: idSchema.nullable(),
                    team_field_id: idSchema.nullable(),
                    team_ids: z.array(idSchema),
                })
                .optional(),
        })
        .optional(),
});
export type List = z.infer<typeof listSchema>;

export const createListSchema = z.object({
    name: z.string().trim().min(1).max(190),
    slug: listSlugSchema.optional(),
    icon: z.string().max(64).optional(),
    color: z.string().max(32).optional(),
    /** v0.1.173 — nacer DENTRO de una carpeta (menú contextual de la carpeta). */
    group_id: idSchema.nullable().optional(),
    /**
     * v0.1.475 — las funciones con las que nace (subtareas, checklists…). Sin
     * esto, la base: sólo la descripción y el resumen con IA.
     */
    features: listFeaturesInputSchema.optional(),
});
export type CreateListInput = z.infer<typeof createListSchema>;

/**
 * Patch de lista. Todos los campos opcionales (PATCH). `slug` editable
 * (el ID es la verdad; el slug es etiqueta humana). `null` en icon/color
 * los limpia; ausente = sin cambio.
 */
export const updateListSchema = z
    .object({
        name: z.string().trim().min(1).max(190),
        slug: listSlugSchema,
        icon: z.string().max(64).nullable(),
        color: z.string().max(32).nullable(),
        position: z.number().int().nonnegative(),
        /** `null` saca la lista de su carpeta y la devuelve a la raíz. */
        group_id: idSchema.nullable(),
        settings: z.record(z.string(), z.unknown()),
    })
    .partial()
    .refine((patch) => Object.keys(patch).length > 0, {
        message: 'El patch no puede estar vacío',
    });
export type UpdateListInput = z.infer<typeof updateListSchema>;

/** v0.1.107 — Reordenamiento del menú de listas: ids en el orden deseado. */
export const reorderListsSchema = z.object({
    list_ids: z.array(idSchema).min(1),
});
export type ReorderListsInput = z.infer<typeof reorderListsSchema>;

/**
 * Carpetas del menú de listas (v0.1.130). Un solo nivel: una carpeta
 * agrupa listas y las que no tienen carpeta cuelgan de la raíz.
 */
export const listGroupSchema = z.object({
    id: idSchema,
    name: z.string().min(1).max(190),
    /** v0.1.173 — icono y color de la carpeta (mismo catálogo que las listas). */
    icon: z.string().max(64).nullable().default(null),
    color: z.string().max(32).nullable().default(null),
    position: z.number().int().nonnegative().default(0),
});
export type ListGroup = z.infer<typeof listGroupSchema>;

export const createListGroupSchema = z.object({
    name: z.string().trim().min(1).max(190),
    icon: z.string().max(64).nullable().optional(),
    color: z.string().max(32).nullable().optional(),
});
export type CreateListGroupInput = z.infer<typeof createListGroupSchema>;

export const updateListGroupSchema = z
    .object({
        name: z.string().trim().min(1).max(190),
        /** `null` limpia el icono/color; ausente = sin cambio. */
        icon: z.string().max(64).nullable(),
        color: z.string().max(32).nullable(),
        position: z.number().int().nonnegative(),
    })
    .partial()
    .refine((patch) => Object.keys(patch).length > 0, {
        message: 'El patch no puede estar vacío',
    });
export type UpdateListGroupInput = z.infer<typeof updateListGroupSchema>;
