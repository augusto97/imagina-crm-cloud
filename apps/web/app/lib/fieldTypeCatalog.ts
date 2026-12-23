import { APPROVAL_FIELD_OPTIONS, fileFieldOnlyImages, foldSearchText, searchTokens } from '@imagina-base/shared';
import type { FieldTypeMeta, FieldTypeSlug, FormulaInfo } from '@/types/field';

/**
 * Catálogo de los tipos de campo (Imagina Base cloud).
 *
 * En el plugin este catálogo lo servía el endpoint WordPress `GET /field-types`
 * (SystemController → FieldTypeRegistry). En la app cloud ese endpoint nunca se
 * portó, así que el dropdown de tipos quedaba VACÍO y no se podía crear ningún
 * campo. Como es metadata estática de UI (no cambia por tenant), la resolvemos
 * en el cliente — sin round-trip ni riesgo de 404.
 *
 *  - `has_column`: el valor vive en la columna JSONB `data` (todos menos
 *    relation/computed, que son derivados/referencias — ver isDataField/
 *    NON_DATA_FIELD_TYPES en el backend).
 *  - `supports_unique`: el tipo admite restricción de unicidad (texto/números/
 *    fechas/url/email); no aplica a selección/casilla/usuario/relación/archivo/
 *    calculado.
 *  - `config_schema`: la UI de config (FieldConfigEditor) ramifica por `type`,
 *    no lee este objeto → se deja vacío por compatibilidad de shape.
 */

interface CatalogEntry {
    slug: FieldTypeSlug;
    label: string;
    /** Descripción corta para el catálogo visual (modal de creación
     *  de campos estilo ClickUp). */
    description: string;
    supportsUnique: boolean;
    /**
     * v0.1.525 — Con qué otras palabras lo busca la gente («precio» → Moneda,
     * «celular» → Teléfono). Sin tildes; no se muestran.
     */
    keywords: string;
}

// Orden pensado para el dropdown: primero los más usados.
const ENTRIES: CatalogEntry[] = [
    { slug: 'text', label: 'Texto', description: 'Una línea de texto corto.', supportsUnique: true, keywords: 'nombre titulo palabra codigo corto direccion ciudad documento cedula nit' },
    { slug: 'long_text', label: 'Texto largo', description: 'Párrafos de texto sin límite.', supportsUnique: true, keywords: 'nota notas parrafo comentario observacion descripcion detalle mensaje' },
    { slug: 'number', label: 'Número', description: 'Valor numérico con decimales configurables.', supportsUnique: true, keywords: 'cantidad entero decimal cifra numerico unidades peso' },
    { slug: 'currency', label: 'Moneda', description: 'Importe monetario con moneda y decimales.', supportsUnique: true, keywords: 'dinero precio costo valor monto importe total pago pesos dolares euros plata presupuesto tarifa' },
    { slug: 'select', label: 'Selección', description: 'Una opción de una lista predefinida.', supportsUnique: false, keywords: 'desplegable lista opcion opciones estado etapa categoria tipo menu dropdown etiqueta unica' },
    { slug: 'multi_select', label: 'Selección múltiple', description: 'Varias opciones de una lista predefinida.', supportsUnique: false, keywords: 'desplegable lista opcion opciones etiquetas tags categorias varias' },
    { slug: 'date', label: 'Fecha', description: 'Una fecha del calendario.', supportsUnique: true, keywords: 'dia calendario vencimiento cumpleanos plazo entrega' },
    { slug: 'datetime', label: 'Fecha y hora', description: 'Fecha del calendario con hora.', supportsUnique: true, keywords: 'dia hora cita reunion agenda horario momento' },
    { slug: 'checkbox', label: 'Casilla', description: 'Sí o no (marcado / sin marcar).', supportsUnique: false, keywords: 'check checkbox si no marcar tilde verdadero falso hecho listo activo interruptor' },
    { slug: 'email', label: 'Email', description: 'Dirección de correo validada.', supportsUnique: true, keywords: 'correo mail e-mail electronico' },
    { slug: 'phone', label: 'Teléfono', description: 'Número con indicativo del país.', supportsUnique: true, keywords: 'celular movil whatsapp numero contacto tel fijo indicativo' },
    { slug: 'url', label: 'URL', description: 'Enlace web validado.', supportsUnique: true, keywords: 'enlace link pagina web sitio direccion red social' },
    { slug: 'user', label: 'Usuario', description: 'Una persona de la empresa: el responsable, el asesor…', supportsUnique: false, keywords: 'persona responsable encargado asignado asignar miembro vendedor asesor empleado' },
    // C1 — Equipos.
    { slug: 'team', label: 'Equipo', description: 'Uno o varios equipos de la empresa (Ventas, Soporte…).', supportsUnique: false, keywords: 'equipos area departamento grupo responsable' },
    { slug: 'relation', label: 'Relación', description: 'Vincula registros de otra lista.', supportsUnique: false, keywords: 'vincular vinculo conectar enlazar relacionar otra lista cliente' },
    { slug: 'file', label: 'Archivo', description: 'Documentos y archivos adjuntos al registro (PDF, Excel, fotos…).', supportsUnique: false, keywords: 'adjunto adjuntar documento pdf excel subir foto archivos contrato' },
    { slug: 'rating', label: 'Calificación', description: 'Estrellas (de 1 a 10).', supportsUnique: false, keywords: 'estrellas puntaje puntuacion nota prioridad valoracion' },
    { slug: 'percent', label: 'Porcentaje', description: 'Avance de 0 a 100 con barra.', supportsUnique: false, keywords: 'avance progreso barra % descuento' },
    { slug: 'duration', label: 'Duración', description: 'Tiempo en horas y minutos.', supportsUnique: false, keywords: 'tiempo horas minutos' },
    // Fórmulas (A1).
    { slug: 'formula', label: 'Fórmula', description: 'Calcula un valor con una fórmula en español: SI, SUMA, DIAS_ENTRE, MAYUSC…', supportsUnique: false, keywords: 'calcular calculo operacion suma automatico excel' },
    { slug: 'computed', label: 'Calculado', description: 'Se calcula a partir de otros campos.', supportsUnique: false, keywords: 'calcular calculo suma resta formula automatico' },
    // v0.1.170 — a través de una relación (ADR-S19).
    { slug: 'lookup', label: 'Buscar en relación (lookup)', description: 'Muestra un campo del registro vinculado, siempre al día.', supportsUnique: false, keywords: 'traer dato otra lista vinculado buscar' },
    { slug: 'rollup', label: 'Resumen de relación (rollup)', description: 'Cuenta, suma o promedia los registros vinculados.', supportsUnique: false, keywords: 'total sumar contar promedio otra lista vinculados' },
    // v0.1.277 (ADR-S41).
    { slug: 'ai', label: 'Campo con IA', description: 'Resume, clasifica, extrae o traduce a partir de otros campos (también PDF e imágenes).', supportsUnique: false, keywords: 'inteligencia artificial resumir traducir clasificar automatico chatgpt' },
    // v0.1.291.
    { slug: 'time_tracked', label: 'Tiempo registrado', description: 'Suma el tiempo cargado en el registro (cronómetro y entradas a mano).', supportsUnique: false, keywords: 'cronometro horas reloj trabajado' },
    // A9.
    { slug: 'checklist_progress', label: 'Progreso del checklist', description: 'Porcentaje de ítems hechos en los checklists del registro.', supportsUnique: false, keywords: 'tareas pendientes avance subtareas lista' },
    // v0.1.300 — ID automático y columnas de sistema.
    { slug: 'autonumber', label: 'ID automático', description: 'Un código que se asigna solo al crear cada registro: TCK-0001, PED-2026-0042.', supportsUnique: false, keywords: 'consecutivo numeracion codigo folio radicado serie numero automatico' },
    { slug: 'created_at', label: 'Fecha de creación', description: 'Cuándo se creó el registro. Se llena solo.', supportsUnique: false, keywords: 'alta registro ingreso' },
    { slug: 'updated_at', label: 'Última modificación', description: 'Cuándo se cambió el registro por última vez. Se llena solo.', supportsUnique: false, keywords: 'actualizado editado cambio' },
    { slug: 'created_by', label: 'Creado por', description: 'Quién creó el registro. Se llena solo.', supportsUnique: false, keywords: 'autor quien' },
    { slug: 'updated_by', label: 'Modificado por', description: 'Quién cambió el registro por última vez. Se llena solo.', supportsUnique: false, keywords: 'editor quien' },
    // Campo «Botón» (A5).
    // C5 — Aprobaciones.
    { slug: 'approval', label: 'Aprobación', description: 'Muestra el estado de la aprobación del registro (pendiente, aprobada, rechazada…). Se filtra y agrupa.', supportsUnique: false, keywords: 'aprobar autorizar visto bueno' },
    { slug: 'button', label: 'Botón', description: 'Un click abre WhatsApp o un enlace, marca como pagado, corre una automatización o genera un PDF.', supportsUnique: false, keywords: 'accion click enviar whatsapp' },
];

/** Tipos que NO viven en la columna de datos (referencias / derivados). */
const NON_DATA: ReadonlySet<FieldTypeSlug> = new Set<FieldTypeSlug>([
    'relation', 'computed', 'lookup', 'rollup', 'time_tracked',
    'created_at', 'updated_at', 'created_by', 'updated_by', 'formula',
    'button', 'approval', 'checklist_progress',
]);

/**
 * Tipos de SOLO LECTURA: su valor lo deriva el backend en cada lectura y
 * el usuario no lo escribe (v0.1.170 — antes cada superficie repetía
 * `type === 'computed'` y los tipos nuevos se le escapaban a alguna).
 */
export const DERIVED_FIELD_TYPES: ReadonlySet<string> = new Set([
    'computed', 'lookup', 'rollup', 'ai', 'time_tracked',
    // v0.1.300 — los asigna el servidor.
    'autonumber', 'created_at', 'updated_at', 'created_by', 'updated_by',
    // El botón no tiene valor que escribir: se presiona.
    'button',
    // Fórmulas (A1).
    'formula',
    // C5 — el estado de la aprobación lo escribe el flujo, no la persona.
    'approval',
    // A9 — progreso de los checklists.
    'checklist_progress',
]);

/** v0.1.300 — Columnas de sistema (metadata del registro). */
export const SYSTEM_FIELD_TYPES: ReadonlySet<string> = new Set(['created_at', 'updated_at', 'created_by', 'updated_by']);

/**
 * v0.1.300 — El tipo con el que se MUESTRA / filtra un valor: las fechas de sistema
 * como «fecha y hora», «Creado/Modificado por» como persona y el ID
 * automático como texto. El resto, su propio tipo.
 */
export function displayTypeOf(type: string): FieldTypeSlug {
    if (type === 'created_at' || type === 'updated_at') return 'datetime';
    if (type === 'created_by' || type === 'updated_by') return 'user';
    if (type === 'autonumber') return 'text';
    // C5 — el estado de la aprobación se ve y se filtra como una selección.
    if (type === 'approval') return 'select';
    // A9 — el progreso del checklist se muestra como un porcentaje.
    if (type === 'checklist_progress') return 'percent';
    return type as FieldTypeSlug;
}

/**
 * Copia del campo con su tipo "de mostrar" (ver `displayTypeOf`). Una fórmula
 * se muestra como el tipo de su RESULTADO (número, moneda con su código y
 * decimales, fecha, sí/no…), con la config que arma el servidor.
 */
export function asDisplayField<T extends { type: string }>(field: T): T {
    if (field.type === 'formula') {
        const info = (field as { formula?: FormulaInfo | null }).formula;
        if (!info) return { ...field, type: 'text' };
        return { ...field, type: info.result_type, config: info.display_config ?? {} };
    }
    if (field.type === 'approval') {
        // Las opciones son fijas (los estados de una solicitud): el servidor
        // ya las manda en la config, pero se aseguran aquí por si faltan.
        const config = (field as { config?: Record<string, unknown> }).config ?? {};
        return { ...field, type: 'select', config: { ...config, options: APPROVAL_FIELD_OPTIONS } };
    }
    // A9 — progreso del checklist: porcentaje entero, sin config propia.
    if (field.type === 'checklist_progress') return { ...field, type: 'percent', config: {} };
    const t = displayTypeOf(field.type);
    return t === field.type ? field : { ...field, type: t };
}

/** El tipo con el que se muestra un CAMPO (a diferencia de `displayTypeOf`, entiende fórmulas). */
export function displayTypeOfField(field: { type: string; formula?: FormulaInfo | null }): FieldTypeSlug {
    if (field.type === 'formula') return field.formula?.result_type ?? 'text';
    return displayTypeOf(field.type);
}

/** Fórmulas (A1): ¿el servidor la puede filtrar, ordenar, agrupar y sumar? */
export function isSqlFormula(field: { type: string; formula?: FormulaInfo | null }): boolean {
    return field.type === 'formula' && field.formula?.sql === true;
}

export function isDerivedFieldType(type: string): boolean {
    return DERIVED_FIELD_TYPES.has(type);
}

export const FIELD_TYPE_CATALOG: FieldTypeMeta[] = ENTRIES.map((e) => ({
    slug: e.slug,
    label: e.label,
    has_column: !NON_DATA.has(e.slug),
    supports_unique: e.supportsUnique,
    config_schema: {},
}));

/** El nombre del tipo de campo como lo ve la persona («Casilla», no `checkbox`). */
export function fieldTypeLabel(type: string): string {
    if (type === IMAGE_FIELD_KIND) return IMAGE_FIELD_LABEL;
    return FIELD_TYPE_CATALOG.find((t) => t.slug === type)?.label ?? type;
}

/**
 * v0.1.426 — «Imagen» no es un tipo: es un campo `file` con
 * `config.only_images` (ver shared/field-types/file-images.ts). Donde la UI
 * nombra, agrupa o filtra campos por su tipo, usa la «clase» del campo
 * (`fieldKindOf`): `image` para esos, el tipo para el resto.
 */
export const IMAGE_FIELD_KIND = 'image';
const IMAGE_FIELD_LABEL = 'Imagen';
const IMAGE_FIELD_KEYWORDS = 'foto fotos fotografia logo picture imagenes avatar galeria';
const IMAGE_FIELD_DESCRIPTION = 'Fotos y logos: se ven como miniatura en la tabla, la ficha y las tarjetas.';

export function fieldKindOf(field: { type: string; config?: unknown }): string {
    return field.type === 'file' && fileFieldOnlyImages(field.config) ? IMAGE_FIELD_KIND : field.type;
}

/** El nombre del tipo de UN campo («Imagen» para un campo de archivos de sólo imágenes). */
export function fieldTypeLabelOf(field: { type: string; config?: unknown }): string {
    return fieldTypeLabel(fieldKindOf(field));
}

/** Con qué tipo y config se crea un campo de esta clase (`image` → archivo con `only_images`). */
export function fieldKindPreset(kind: string): { type: FieldTypeSlug; config: Record<string, unknown> } {
    if (kind === IMAGE_FIELD_KIND) return { type: 'file', config: { only_images: true } };
    return { type: kind as FieldTypeSlug, config: {} };
}

/**
 * Shape para catálogos VISUALES de tipos (grid con icono + label +
 * descripción — modal de creación de campos). Deriva de las mismas
 * ENTRIES que `FIELD_TYPE_CATALOG` para que ambas superficies (List
 * Builder y modal de la tabla) siempre listen los mismos tipos.
 */
export interface FieldTypeOption {
    /**
     * Identidad de la opción en el catálogo: el tipo, o `image` para el campo
     * «Imagen» (que se crea como `file` con `config`).
     */
    key: string;
    type: FieldTypeSlug;
    label: string;
    description: string;
    /** Otras palabras con las que se busca. */
    keywords: string;
    /** Config con la que nace (sólo «Imagen»: `{ only_images: true }`). */
    config?: Record<string, unknown>;
}

/**
 * Los tipos que se eligen el 90% de las veces — la sección "Populares" del
 * panel de campos (v0.1.160). El resto sigue estando, una sección más abajo.
 */
export const POPULAR_FIELD_TYPES: readonly string[] = [
    'select',
    'text',
    'date',
    'long_text',
    'number',
    'multi_select',
    // v0.1.426 — fotos y logos: se buscaba y no se encontraba («sólo hay Archivo»).
    'image',
];

export const FIELD_TYPE_OPTIONS: FieldTypeOption[] = ENTRIES.flatMap((e): FieldTypeOption[] => {
    const option: FieldTypeOption = { key: e.slug, type: e.slug, label: e.label, description: e.description, keywords: e.keywords };
    // v0.1.426 — «Imagen» va justo antes de «Archivo»: es lo que se busca para fotos.
    if (e.slug !== 'file') return [option];
    return [
        { key: IMAGE_FIELD_KIND, type: 'file', label: IMAGE_FIELD_LABEL, description: IMAGE_FIELD_DESCRIPTION, keywords: IMAGE_FIELD_KEYWORDS, config: { only_images: true } },
        option,
    ];
});

/**
 * v0.1.525 — Buscador de tipos: sin importar tildes, mayúsculas ni plurales, y
 * por cómo lo llama la gente. Antes «telefono», «precio» o «desplegable» no
 * encontraban nada.
 */
export function searchFieldTypes(options: readonly FieldTypeOption[], query: string): FieldTypeOption[] {
    const words = searchTokens(query);
    return options.filter((o) => {
        const text = foldSearchText(`${o.label} ${o.description} ${o.keywords} ${o.key}`);
        return words.every((w) => text.includes(w) || (w.length >= 5 && text.includes(w.replace(/e?s$/, ''))));
    });
}

/** La opción del catálogo que corresponde a un campo (o a un tipo + config). */
export function fieldTypeOptionOf(field: { type: string; config?: unknown }): FieldTypeOption | undefined {
    const kind = fieldKindOf(field);
    return FIELD_TYPE_OPTIONS.find((o) => o.key === kind);
}
