import { z } from 'zod';
import { idSchema, isoDateTimeSchema } from './common';
import { filterTreeSchema } from './filter';
import { fieldSlugSchema, newFieldSlugSchema } from './slug';
import { autonumberConfigSchema, fieldRulesSchema } from './field-rules';
import { buttonConfigSchema } from './button';
import { FORMULA_MAX_LENGTH, FORMULA_RESULT_TYPES } from '../formula/constants';

/** Tipos de campo del plugin (CONTRACT.md §3). */
export const FIELD_TYPES = [
    'text',
    'long_text',
    'number',
    'currency',
    'select',
    'multi_select',
    'date',
    'datetime',
    'checkbox',
    'url',
    'email',
    'user',
    'relation',
    'file',
    'computed',
    // v0.1.158 — los que faltaban frente a ClickUp/Airtable. Se guardan en
    // el mismo JSONB que el resto: `phone` como cadena canónica E.164,
    // `rating`/`percent`/`duration` como números (así filtran, ordenan y
    // agregan con el motor numérico que ya existe).
    'phone',
    'rating',
    'percent',
    'duration',
    // v0.1.170 (ADR-S19) — campos "a través de una relación", como el
    // lookup/rollup de Airtable: NO se persisten, se resuelven en cada
    // lectura cruzando la tabla `relations`. `lookup` trae un campo de los
    // registros vinculados; `rollup` los cuenta o agrega (sum/avg/min/max).
    'lookup',
    'rollup',
    // v0.1.277 (ADR-S41) — campo con IA: el valor lo escribe un modelo a
    // partir de otros campos del registro (resumir, clasificar, extraer,
    // traducir). Vive en `records.data` como texto, pero nadie lo escribe a
    // mano: lo recalcula el servidor cuando cambian sus fuentes.
    'ai',
    // v0.1.291 — tiempo registrado: la suma de las entradas de tiempo del
    // registro (cronómetro + manuales), en MINUTOS. No se persiste ni se
    // escribe: se resuelve en cada lectura con una subconsulta sobre
    // `time_entries`, así se filtra, ordena y suma como un rollup.
    'time_tracked',
    // v0.1.300 — ID automático (`TCK-0001`, `PED-2026-0042`): el servidor lo asigna
    // al CREAR el registro con un contador atómico. Vive en `records.data`
    // como el TEXTO ya formateado (se busca, se filtra y sale en el export),
    // pero nadie lo escribe a mano.
    'autonumber',
    // v0.1.300 — columnas de SISTEMA: metadata del registro (fecha de creación,
    // última modificación, quién lo creó y quién lo modificó por última
    // vez). No viven en `data`: se leen de las columnas de `records` en cada
    // lectura y filtran/ordenan/agrupan con la expresión SQL de la columna.
    'created_at',
    'updated_at',
    'created_by',
    'updated_by',
    // Campo «Botón» (A5): no guarda valor. Se presiona en la tabla, la ficha
    // y (si se elige) el portal, y ejecuta sus acciones sobre el registro:
    // abrir un enlace con variables, cambiar campos, correr automatizaciones
    // o generar un PDF. Ver schemas/button.ts.
    'button',
    // Fórmulas (opción A1) — un lenguaje en español (`SI({Total} > 0, …)`)
    // con referencias por nombre que se GUARDAN por id. Como `computed`, el
    // valor no se persiste: se calcula en cada lectura y, cuando la fórmula
    // compila a SQL, también filtra, ordena, agrupa y se suma.
    'formula',
    // C5 — «Aprobación»: el estado de la última solicitud de aprobación del
    // registro (de un flujo o de cualquiera). No se persiste ni se escribe: se
    // resuelve en cada lectura con una subconsulta sobre `approval_requests`,
    // así filtra («pendientes»), ordena y agrupa como una selección.
    'approval',
    // A9 — progreso de los checklists del registro (0-100, % de ítems
    // hechos; vacío si no tiene ítems). Como `time_tracked`: no se persiste,
    // se resuelve con una subconsulta sobre los ítems, así filtra («menos de
    // 100»), ordena y se promedia en el pie y los tableros.
    'checklist_progress',
    // C1 — Equipo: el registro se asigna a uno o varios EQUIPOS («Ventas»,
    // «Soporte»). Vive en `data` como un array de ids de equipo (también con
    // uno solo), así filtra, agrupa y exporta igual tenga uno o varios.
    'team',
] as const;
export const fieldTypeSchema = z.enum(FIELD_TYPES);
export type FieldType = z.infer<typeof fieldTypeSchema>;

/** Operaciones del rollup (`count` no necesita campo destino). */
export const ROLLUP_OPERATIONS = ['count', 'sum', 'avg', 'min', 'max'] as const;
export const rollupOperationSchema = z.enum(ROLLUP_OPERATIONS);
export type RollupOperation = z.infer<typeof rollupOperationSchema>;

/**
 * Presets de color nombrados (CONTRACT.md §3). El color de la opción es la
 * fuente de verdad visual en TODA la app: chips, kanban, charts (HANDOFF.md §3).
 */
export const COLOR_PRESETS = [
    'gray', 'rose', 'red', 'orange', 'amber', 'yellow', 'lime', 'green',
    'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'fuchsia',
    'pink', 'slate',
] as const;
export const optionColorSchema = z.union([
    z.enum(COLOR_PRESETS),
    z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color hex inválido'),
]);
export type OptionColor = z.infer<typeof optionColorSchema>;

export const selectOptionSchema = z.object({
    value: z.string().min(1).max(190),
    label: z.string().min(1).max(190),
    color: optionColorSchema.optional(),
    /** v0.1.502 (A17) — grupo del estado: abierto, hecho o cerrado (sólo cuenta en el campo que hace de estado). */
    group: z.enum(['open', 'done', 'closed']).optional(),
});
export type SelectOption = z.infer<typeof selectOptionSchema>;

/**
 * Config por tipo (primeros schemas — se amplían en F1 con la interfaz
 * completa SQL/validate/serialize). La config vive en el campo, nunca por
 * fila (ej. la moneda es config de currency).
 */
/**
 * v0.1.277 (ADR-S41) — Qué hace un campo con IA.
 * - `summarize` resume; `classify` elige UNA de `options` (la respuesta se
 *   valida contra la lista); `extract` saca un dato puntual (`prompt` dice
 *   cuál); `translate` traduce a `language`; `custom` sigue `prompt`.
 * - `inputs`: los campos que lee (texto, números, opciones… y archivos: PDF o
 *   imágenes se le pasan al modelo tal cual). Terminan en `inputs` a
 *   propósito: el blueprint y la migración de empresa los re-mapean solos.
 * - `auto`: recalcular cuando cambia alguna fuente (default sí).
 * - `quality`: `fast` (modelo rápido y barato, default) o `best` (el modelo
 *   elegido para el asistente de la empresa).
 */
export const AI_FIELD_TASKS = ['summarize', 'classify', 'extract', 'translate', 'custom'] as const;
export type AiFieldTask = (typeof AI_FIELD_TASKS)[number];
export const aiFieldConfigSchema = z.object({
    task: z.enum(AI_FIELD_TASKS).optional(),
    inputs: z.array(idSchema).max(10).optional(),
    prompt: z.string().max(2000).optional(),
    options: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    language: z.string().trim().max(40).optional(),
    length: z.enum(['short', 'medium', 'long']).optional(),
    auto: z.boolean().optional(),
    quality: z.enum(['fast', 'best']).optional(),
});
export type AiFieldConfig = z.infer<typeof aiFieldConfigSchema>;

/** Tipos que un campo con IA puede leer (los archivos: PDF e imágenes). */
export const AI_INPUT_TYPES: readonly string[] = [
    'text', 'long_text', 'number', 'currency', 'select', 'multi_select', 'date', 'datetime',
    'checkbox', 'url', 'email', 'user', 'phone', 'rating', 'percent', 'duration', 'file', 'autonumber', 'team',
];

export const fieldConfigSchemas = {
    text: z.object({ max_length: z.number().int().positive().max(65535).optional() }),
    long_text: z.object({ max_length: z.number().int().positive().optional() }),
    number: z.object({
        precision: z.number().int().min(0).max(10).optional(),
        min: z.number().optional(),
        max: z.number().optional(),
    }),
    currency: z.object({
        currency: z.string().length(3).default('USD'),
        precision: z.number().int().min(0).max(4).optional(),
        min: z.number().optional(),
        max: z.number().optional(),
    }),
    select: z.object({ options: z.array(selectOptionSchema).default([]) }),
    multi_select: z.object({ options: z.array(selectOptionSchema).default([]) }),
    date: z.object({
        /** Opt-in: pintar en rojo los valores anteriores a hoy (fecha límite). */
        highlight_overdue: z.boolean().optional(),
    }),
    datetime: z.object({
        /** Opt-in: pintar en rojo los valores anteriores a ahora (fecha límite). */
        highlight_overdue: z.boolean().optional(),
    }),
    checkbox: z.object({}),
    /**
     * v0.1.210 — `display: 'image'` muestra la URL como MINIATURA (la foto de
     * un producto); `link` (default) como enlace.
     */
    url: z.object({ display: z.enum(['link', 'image']).optional() }),
    email: z.object({}),
    user: z.object({}),
    relation: z.object({ target_list_id: idSchema.optional() }),
    /**
     * v0.1.426 — `only_images`: el campo «Imagen» (sólo PNG/JPG/GIF/WebP/AVIF,
     * con miniaturas). Ver field-types/file-images.ts.
     */
    file: z.object({
        max_files: z.number().int().positive().optional(),
        only_images: z.boolean().optional().catch(undefined),
    }),
    computed: z.object({
        /** Operación del catálogo cerrado (ver field-types/computed.ts). */
        operation: z
            .enum(['date_diff_months', 'date_diff_days', 'sum', 'product', 'subtract', 'divide', 'concat', 'abs'])
            .optional(),
        /** Field IDs de entrada (pueden ser otros computed — cadena con guard). */
        inputs: z.array(idSchema).max(20).optional(),
        /** Solo para concat. */
        separator: z.string().max(20).optional(),
    }),
    phone: z.object({
        /**
         * País por defecto (ISO 3166-1 alfa-2) para los números que se
         * escriben o importan SIN indicativo. Sin él, un número local se
         * guarda tal cual: preferimos conservar el dato del cliente antes
         * que atribuirle un país inventado.
         */
        default_country: z.string().length(2).optional(),
    }),
    rating: z.object({
        /** Cantidad de estrellas (1-10). */
        max: z.number().int().min(1).max(10).optional(),
        icon: z.enum(['star', 'heart', 'flame']).optional(),
    }),
    percent: z.object({
        precision: z.number().int().min(0).max(2).optional(),
        /** Barra de progreso además del número (default: sí). */
        show_bar: z.boolean().optional(),
    }),
    duration: z.object({
        /** `hm` → `1h 30m`; `clock` → `1:30`. El valor SIEMPRE son minutos. */
        format: z.enum(['hm', 'clock']).optional(),
    }),
    /**
     * v0.1.170 — Lookup: "muestra el campo X de los registros vinculados por
     * la relación R". `relation_field_id` puede ser una relación de ESTA
     * lista (hacia afuera) o una relación de OTRA lista que apunta a esta
     * (hacia adentro: "las facturas que me apuntan"); el backend deduce la
     * dirección. `target_field_id` es un campo de la lista del otro lado.
     * Los nombres terminan en `_field_id` a propósito: así el blueprint de
     * plantillas los tokeniza y re-resuelve solos (list-template.ts).
     */
    lookup: z.object({
        relation_field_id: idSchema.optional(),
        target_field_id: idSchema.optional(),
    }),
    /**
     * Rollup: "cuenta / suma / promedia el campo X de los registros
     * vinculados", con un filtro opcional sobre ESOS registros (el mismo
     * filter tree de las vistas, compilado por el QueryBuilder contra la
     * lista del otro lado — "deuda = suma del monto de las facturas con
     * estado pendiente").
     */
    rollup: z.object({
        relation_field_id: idSchema.optional(),
        target_field_id: idSchema.optional(),
        operation: rollupOperationSchema.optional(),
        filter_tree: filterTreeSchema.optional(),
    }),
    ai: aiFieldConfigSchema,
    /** v0.1.291 — igual que `duration`: el valor SIEMPRE son minutos. */
    time_tracked: z.object({ format: z.enum(['hm', 'clock']).optional() }),
    /**
     * v0.1.300 — ID automático. El texto se arma como
     * `[prefijo][sep][año][sep]número` (las partes vacías no dejan
     * separador): `TCK-0001`, `PED-2026-0042`, `0042`. Ver
     * field-types/autonumber.ts (y su gemelo SQL `imcrm_autonumber_text`).
     */
    autonumber: autonumberConfigSchema,
    created_at: z.object({}),
    updated_at: z.object({}),
    created_by: z.object({}),
    updated_by: z.object({}),
    button: buttonConfigSchema,
    /**
     * Fórmula (opción A1). `formula` va en su forma GUARDADA: las referencias
     * son `{#id}` (el servidor traduce los nombres al guardar). `result_type`
     * vacío = se infiere; `currency`/`precision` mandan sobre lo inferido.
     * `labels` recuerda el último nombre de cada campo usado: si uno va a la
     * papelera, el error lo nombra («el campo «Precio» no existe»).
     */
    formula: z.object({
        formula: z.string().max(FORMULA_MAX_LENGTH).optional(),
        result_type: z.enum(FORMULA_RESULT_TYPES).optional(),
        currency: z.string().length(3).optional(),
        precision: z.number().int().min(0).max(10).optional(),
        labels: z.record(z.string(), z.string().max(190)).optional(),
    }),
    /**
     * C5 — «Aprobación»: `approval_flow_id` = el flujo cuyo estado muestra
     * (null = la última solicitud de cualquier flujo). `options` son los
     * estados FIJOS (pendiente, aprobada…): el servidor los escribe siempre
     * (APPROVAL_FIELD_OPTIONS) para que la tabla, los filtros y los
     * formateadores lo traten como una selección de sólo lectura.
     */
    approval: z.object({
        approval_flow_id: idSchema.nullable().optional(),
        options: z.array(selectOptionSchema).optional(),
    }),
    /** A9 — sólo lectura: % de ítems de checklist hechos (sin config). */
    checklist_progress: z.object({}),
    /** C1 — `multiple`: admite varios equipos (default: uno solo). */
    team: z.object({ multiple: z.boolean().optional() }),
} satisfies Record<FieldType, z.ZodTypeAny>;

/**
 * v0.1.277 — Tipos que una persona NO escribe aunque vivan en `data`: el
 * campo con IA lo llena el servidor. Los formularios, el import, la edición
 * masiva y el portal los saltean; un PATCH que los trae se ignora.
 * v0.1.300 — también el ID automático (lo asigna el servidor al crear).
 */
export function isUserWritableType(type: FieldType): boolean {
    return isDataField(type) && type !== 'ai' && type !== 'autonumber';
}

/**
 * Valida la config de un campo contra el schema de su tipo. v0.1.300 — los tipos
 * que se escriben a mano además aceptan las reglas comunes (`default_value`
 * y `validation`, ver field-rules.ts); los demás las pierden.
 */
export function parseFieldConfig(type: FieldType, config: unknown): Record<string, unknown> {
    const base = fieldConfigSchemas[type] as z.ZodObject;
    const schema = isUserWritableType(type) ? base.merge(fieldRulesSchema) : base;
    return schema.parse(config ?? {}) as Record<string, unknown>;
}

/**
 * Tipos que NO viven en `records.data`:
 * - `relation`: sus valores viven en la tabla `relations` (CONTRACT.md §3).
 * - `computed`: solo lectura, se evalúa server-side.
 * - `lookup` / `rollup`: solo lectura, se resuelven cruzando `relations`.
 * - `time_tracked` (v0.1.291): solo lectura, la suma de `time_entries`.
 */
export const NON_DATA_FIELD_TYPES: readonly FieldType[] = [
    'relation', 'computed', 'lookup', 'rollup', 'time_tracked',
    // v0.1.300 — columnas de sistema: se leen de `records` (created_at, …).
    'created_at', 'updated_at', 'created_by', 'updated_by',
    // El botón no tiene valor: sólo su config y lo que hace al presionarlo.
    'button',
    // Fórmulas: se calculan en cada lectura, como `computed`.
    'formula',
    // C5 — el estado de aprobación sale de `approval_requests`.
    'approval',
    // A9 — progreso de los checklists: subconsulta sobre los ítems.
    'checklist_progress',
];

export function isDataField(type: FieldType): boolean {
    return !NON_DATA_FIELD_TYPES.includes(type);
}

/**
 * v0.1.300 — Columnas de SISTEMA: tipo de campo → columna de `records` de la que
 * sale el valor, y el tipo "de siempre" con el que se muestra, filtra y
 * agrupa (fecha y hora, o persona).
 */
export const SYSTEM_FIELD_TYPES = ['created_at', 'updated_at', 'created_by', 'updated_by'] as const;
export type SystemFieldType = (typeof SYSTEM_FIELD_TYPES)[number];

export function isSystemField(type: string): type is SystemFieldType {
    return (SYSTEM_FIELD_TYPES as readonly string[]).includes(type);
}

/** `datetime` para las fechas de sistema, `user` para las personas. */
export function systemFieldBaseType(type: SystemFieldType): 'datetime' | 'user' {
    return type === 'created_at' || type === 'updated_at' ? 'datetime' : 'user';
}

/**
 * v0.1.300 — El tipo con el que se MUESTRA/compara un valor: una columna de
 * sistema se comporta como fecha y hora o como persona, y el ID automático
 * como texto. El resto, su propio tipo. Lo usan los formateadores (correo,
 * PDF, reportes) para no repetir casos.
 */
export function valueBaseType(type: FieldType): FieldType {
    if (isSystemField(type)) return systemFieldBaseType(type);
    if (type === 'autonumber') return 'text';
    // C5 — el estado de aprobación se muestra como una selección (sus opciones son fijas).
    if (type === 'approval') return 'select';
    // A9 — el progreso del checklist se lee como un porcentaje (0-100).
    if (type === 'checklist_progress') return 'percent';
    return type;
}

/** Tipos que leen A TRAVÉS de una relación (v0.1.170, ADR-S19). */
export const THROUGH_FIELD_TYPES: readonly FieldType[] = ['lookup', 'rollup'];

export function isThroughField(type: FieldType): boolean {
    return THROUGH_FIELD_TYPES.includes(type);
}

/**
 * Tipos que un lookup puede traer del otro lado: cualquier dato del JSONB
 * más los computed (se evalúan sobre la fila vinculada). Quedan afuera los
 * que son referencias a OTRAS entidades (relation, file) y los propios
 * through (encadenar lookups obliga a resolver grafos en cada lectura).
 */
export const LOOKUP_TARGET_TYPES: readonly FieldType[] = [
    'text', 'long_text', 'number', 'currency', 'select', 'multi_select', 'date', 'datetime',
    'checkbox', 'url', 'email', 'user', 'computed', 'phone', 'rating', 'percent', 'duration',
    // v0.1.300 — el número de la factura vinculada («FAC-0042»).
    'autonumber',
    // C1 — el equipo del registro vinculado.
    'team',
];

/** Campos que un rollup puede sumar/promediar. */
export const ROLLUP_NUMERIC_TYPES: readonly FieldType[] = [
    'number', 'currency', 'rating', 'percent', 'duration',
];
/** Campos que admiten mínimo/máximo (numéricos + fechas). */
export const ROLLUP_MINMAX_TYPES: readonly FieldType[] = [
    ...ROLLUP_NUMERIC_TYPES, 'date', 'datetime',
];

/**
 * Resolución (derivada, nunca persistida) de un campo lookup/rollup que el
 * backend adjunta al DTO en el listado de campos: hacia dónde va la
 * relación y cómo es el campo del otro lado — lo que la UI necesita para
 * formatear el valor (moneda, opciones con color, fecha) sin otra request.
 */
export const throughInfoSchema = z.object({
    direction: z.enum(['forward', 'reverse']),
    relation_label: z.string(),
    other_list_id: idSchema,
    other_list_name: z.string(),
    target_field: z
        .object({
            id: idSchema,
            label: z.string(),
            type: fieldTypeSchema,
            config: z.record(z.string(), z.unknown()).prefault({}),
        })
        .nullable(),
});
export type ThroughInfo = z.infer<typeof throughInfoSchema>;

/**
 * Fórmulas — lo que el servidor deriva de una fórmula para la interfaz (nunca
 * se persiste): el texto por NOMBRE, el tipo de resultado (efectivo e
 * inferido) con su moneda/decimales, y si compila a SQL (filtra, ordena,
 * agrupa y se suma) o por qué no.
 */
export const formulaInfoSchema = z.object({
    display: z.string(),
    result_type: z.enum(FORMULA_RESULT_TYPES),
    inferred_type: z.enum(FORMULA_RESULT_TYPES),
    display_config: z.record(z.string(), z.unknown()).prefault({}),
    sql: z.boolean(),
    sql_reason: z.string().nullable(),
    error: z.string().nullable(),
    dependencies: z.array(idSchema).default([]),
});
export type FormulaInfo = z.infer<typeof formulaInfoSchema>;

export const fieldSchema = z.object({
    id: idSchema,
    list_id: idSchema,
    slug: fieldSlugSchema,
    label: z.string().min(1).max(190),
    type: fieldTypeSchema,
    config: z.record(z.string(), z.unknown()).prefault({}),
    is_required: z.boolean().default(false),
    is_unique: z.boolean().default(false),
    is_indexed: z.boolean().default(false),
    /**
     * ¿Es el campo que hace de TÍTULO del registro (v0.1.136)?
     *
     * No es una columna propia: se DERIVA de `list.settings.title_field_id`
     * (una lista tiene un solo título). Si la lista no eligió ninguno, cae al
     * primer campo de texto — que es lo que la UI venía adivinando sola.
     */
    is_primary: z.boolean().default(false),
    position: z.number().int().nonnegative().default(0),
    /**
     * Alta del campo (v0.1.161). El administrador de campos la muestra en su
     * columna "Creado"; la columna existía en la tabla desde F1 pero el DTO
     * nunca la emitía, así que la celda salía siempre vacía.
     */
    created_at: isoDateTimeSchema,
    /**
     * Ayuda para el equipo (v0.1.163): "cómo se usa este campo". Metadata
     * pura — se muestra bajo el campo en los formularios y en el
     * administrador; no participa de la validación del valor.
     */
    description: z.string().max(500).nullable().default(null),
    /**
     * Sólo en lookup/rollup (v0.1.170): la relación resuelta. `null` si la
     * config apunta a algo que ya no existe (el campo se muestra vacío).
     * Ausente en las lecturas internas.
     */
    through: throughInfoSchema.nullable().optional(),
    /** Sólo en fórmulas: ver `formulaInfoSchema`. */
    formula: formulaInfoSchema.nullable().optional(),
});
export type Field = z.infer<typeof fieldSchema>;

/**
 * Fórmulas (A1) — la fórmula vista como el tipo de su RESULTADO (número,
 * moneda con su código y decimales, fecha, sí/no…) para mostrarla, exportarla
 * o filtrarla con lo que ya existe para ese tipo. Sin `formula` (lecturas
 * internas) queda igual; cualquier otro campo, intacto.
 */
export function formulaShownAs<T extends { type: string; config: Record<string, unknown>; formula?: FormulaInfo | null }>(field: T): T {
    if (field.type !== 'formula' || !field.formula) return field;
    return { ...field, type: field.formula.result_type, config: field.formula.display_config ?? {} };
}

/**
 * Clave JSONB de un campo dentro de `records.data`: `"f{field_id}"`,
 * inmutable (ADR-S02; regla de oro nº 1). El slug NUNCA toca los datos.
 */
export function jsonbKeyForField(fieldId: number): string {
    return `f${fieldId}`;
}

/** Alta de campo dentro de una lista. El `type` es inmutable tras la creación. */
export const createFieldSchema = z.object({
    label: z.string().trim().min(1).max(190),
    type: fieldTypeSchema,
    // Paquete B: un campo nuevo no puede llamarse `constructor` (ver `JS_RESERVED_SLUGS`).
    slug: newFieldSlugSchema.optional(),
    config: z.record(z.string(), z.unknown()).optional(),
    is_required: z.boolean().optional(),
    is_unique: z.boolean().optional(),
    is_indexed: z.boolean().optional(),
    description: z.string().max(500).nullable().optional(),
});
export type CreateFieldInput = z.infer<typeof createFieldSchema>;

/** Patch de campo. El `type` NO se cambia aquí (requiere migración de datos). */
/** Una opción nueva para un select/multi_select, creada al vuelo desde la tabla o la ficha. */
export const appendFieldOptionSchema = z.object({
    value: z.string().trim().min(1).max(190),
    label: z.string().max(190).optional(),
    color: z.string().max(20).optional(),
});
export type AppendFieldOptionInput = z.infer<typeof appendFieldOptionSchema>;

export const updateFieldSchema = z
    .object({
        label: z.string().trim().min(1).max(190),
        slug: fieldSlugSchema,
        /**
         * Conversión de tipo (v0.1.85): el backend migra los datos existentes
         * registro a registro con el validador compartido (los valores
         * incompatibles se limpian). `computed`/`relation`/`file` no se
         * convierten (su almacenamiento difiere) — 400.
         */
        type: fieldTypeSchema,
        config: z.record(z.string(), z.unknown()),
        is_required: z.boolean(),
        is_unique: z.boolean(),
        is_indexed: z.boolean(),
        description: z.string().max(500).nullable(),
        position: z.number().int().nonnegative(),
    })
    .partial()
    .refine((patch) => Object.keys(patch).length > 0, {
        message: 'El patch no puede estar vacío',
    });
export type UpdateFieldInput = z.infer<typeof updateFieldSchema>;

/** Reordenamiento de campos: lista ordenada de field_ids (CONTRACT.md §1). */
export const reorderFieldsSchema = z.object({
    field_ids: z.array(idSchema).min(1),
});
export type ReorderFieldsInput = z.infer<typeof reorderFieldsSchema>;

/**
 * Cuál de los campos hace de TÍTULO del registro (v0.1.136).
 *
 * Una lista elige el suyo en `settings.title_field_id`; si no eligió ninguno
 * (o el elegido ya no existe / no es texto) cae al primer campo de texto —
 * el mismo criterio que la UI venía adivinando sola, ahora en un solo lugar
 * y compartido por back y front.
 */
export const TITLE_FIELD_TYPES: readonly FieldType[] = ['text', 'long_text'];

export function resolveTitleFieldId(
    fields: Array<Pick<Field, 'id' | 'type'>>,
    settings: Record<string, unknown> | null | undefined,
): number | null {
    const chosen = Number((settings ?? {}).title_field_id);
    if (Number.isInteger(chosen) && chosen > 0) {
        const hit = fields.find((f) => f.id === chosen && TITLE_FIELD_TYPES.includes(f.type));
        if (hit) return hit.id;
    }
    return fields.find((f) => TITLE_FIELD_TYPES.includes(f.type))?.id ?? null;
}
