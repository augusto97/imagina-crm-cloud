import { z } from 'zod';

/**
 * v0.1.529 (ADR-S134) — Los módulos que la empresa usa. Una empresa que no
 * vende en línea no necesita ver «Tienda» en cada lista, ni los agentes de IA
 * en el menú. El administrador los apaga en Ajustes → Módulos y dejan de
 * aparecer para todo el equipo: en el menú, en la configuración de las listas,
 * en Ajustes, en Ctrl + K, en las ideas y en las sugerencias.
 *
 * Es ORDEN, no permiso ni plan:
 * - No borra nada y no detiene lo que ya funciona (un formulario publicado
 *   sigue recibiendo respuestas; una automatización activa sigue corriendo).
 *   La pantalla dice qué hay en uso antes de apagar.
 * - Un enlace directo sigue abriendo la pantalla.
 * - Quién puede hacer qué lo deciden los roles; qué incluye la cuenta, el plan
 *   (`PLAN_MODULES`): ésos sí responden 403.
 *
 * Se guarda lo APAGADO (`tenants.settings.modules_off`): un módulo nuevo nace
 * a la vista y una empresa que nunca entró no tiene nada guardado.
 */
export const COMPANY_MODULES = [
    'dashboards',
    'automations',
    'documents',
    'signatures',
    'approvals',
    'forms',
    'booking',
    'shop',
    'portal',
    'widgets',
    'helpdesk',
    'ai',
    'agents',
] as const;
export type CompanyModule = (typeof COMPANY_MODULES)[number];
export const companyModuleSchema = z.enum(COMPANY_MODULES);

export type CompanyModuleGroup = 'work' | 'clients' | 'ai';

export const COMPANY_MODULE_GROUPS: ReadonlyArray<{ id: CompanyModuleGroup; label: string }> = [
    { id: 'work', label: 'El trabajo del equipo' },
    { id: 'clients', label: 'Hacia tus clientes' },
    { id: 'ai', label: 'Inteligencia artificial' },
];

export interface CompanyModuleInfo {
    key: CompanyModule;
    group: CompanyModuleGroup;
    label: string;
    /** Para qué sirve, en una línea. */
    description: string;
    /** Dónde se ve: lo que deja de aparecer al apagarlo. */
    where: string;
    /**
     * Lo que está en uso, contado (una y varias), y qué pasa con eso si se
     * apaga (dicho para una y para varias). `null` = no hay nada que contar.
     */
    usage: { one: string; many: string; keepsOne: string; keepsMany: string } | null;
}

export const COMPANY_MODULE_CATALOG: readonly CompanyModuleInfo[] = [
    {
        key: 'dashboards',
        group: 'work',
        label: 'Tableros',
        description: 'Cifras y gráficos de tus listas.',
        where: 'Se ve en el menú y en las sugerencias.',
        usage: {
            one: 'tablero',
            many: 'tableros',
            keepsOne: 'Se conserva; si lo compartiste, sigue abierto.',
            keepsMany: 'Se conservan, y los que compartiste siguen abiertos.',
        },
    },
    {
        key: 'automations',
        group: 'work',
        label: 'Automatizaciones',
        description: 'Reglas que trabajan solas: correos, avisos, cambios de campos.',
        where: 'Se ve en cada lista, en el menú, en las ideas y en las sugerencias.',
        usage: {
            one: 'automatización activa',
            many: 'automatizaciones activas',
            keepsOne: 'Sigue corriendo hasta que la pauses.',
            keepsMany: 'Siguen corriendo hasta que las pauses.',
        },
    },
    {
        key: 'documents',
        group: 'work',
        label: 'Documentos PDF',
        description: 'Cotizaciones, cuentas de cobro y recibos con los datos de un registro.',
        where: 'Se ve en la configuración de cada lista y en las acciones de un registro.',
        usage: {
            one: 'plantilla de documento',
            many: 'plantillas de documentos',
            keepsOne: 'Se conserva, con lo que ya emitiste.',
            keepsMany: 'Se conservan, con lo que ya emitiste.',
        },
    },
    {
        key: 'signatures',
        group: 'work',
        label: 'Firma electrónica',
        description: 'Manda un documento a firmar y sigue quién ya firmó.',
        where: 'Se ve en los documentos de un registro.',
        usage: {
            one: 'documento esperando firma',
            many: 'documentos esperando firma',
            keepsOne: 'Se puede firmar igual, y se ve en su registro.',
            keepsMany: 'Se pueden firmar igual, y se ven en su registro.',
        },
    },
    {
        key: 'approvals',
        group: 'work',
        label: 'Aprobaciones',
        description: 'Quién da el visto bueno a un registro, y en qué orden.',
        where: 'Se ve en la configuración de cada lista y en la ficha.',
        usage: {
            one: 'flujo de aprobación',
            many: 'flujos de aprobación',
            keepsOne: 'Las solicitudes pendientes se pueden responder igual.',
            keepsMany: 'Las solicitudes pendientes se pueden responder igual.',
        },
    },
    {
        key: 'forms',
        group: 'clients',
        label: 'Formularios',
        description: 'Una página que cualquiera llena y llega como un registro.',
        where: 'Se ve en la configuración de cada lista y en las acciones de un registro.',
        usage: {
            one: 'formulario publicado',
            many: 'formularios publicados',
            keepsOne: 'Sigue recibiendo respuestas hasta que lo despubliques.',
            keepsMany: 'Siguen recibiendo respuestas hasta que los despubliques.',
        },
    },
    {
        key: 'booking',
        group: 'clients',
        label: 'Agenda de citas',
        description: 'Tus clientes eligen el día y la hora libres.',
        where: 'Se ve en la configuración de cada lista, en las ideas y en «Mi calendario».',
        usage: {
            one: 'agenda publicada',
            many: 'agendas publicadas',
            keepsOne: 'Sigue recibiendo citas hasta que la despubliques.',
            keepsMany: 'Siguen recibiendo citas hasta que las despubliques.',
        },
    },
    {
        key: 'shop',
        group: 'clients',
        label: 'Tienda',
        description: 'Vende los registros de una lista como productos.',
        where: 'Se ve en la configuración de cada lista.',
        usage: {
            one: 'tienda publicada',
            many: 'tiendas publicadas',
            keepsOne: 'Sigue recibiendo pedidos hasta que la despubliques.',
            keepsMany: 'Siguen recibiendo pedidos hasta que las despubliques.',
        },
    },
    {
        key: 'portal',
        group: 'clients',
        label: 'Portal del cliente',
        description: 'Cada cliente entra a ver lo suyo.',
        where: 'Se ve en los registros, en Ajustes y en las ideas.',
        usage: {
            one: 'lista con portal',
            many: 'listas con portal',
            keepsOne: 'Tus clientes pueden seguir entrando.',
            keepsMany: 'Tus clientes pueden seguir entrando.',
        },
    },
    {
        key: 'widgets',
        group: 'clients',
        label: 'Widget de contacto',
        description: 'Un botón en tu sitio con tu WhatsApp, tus formularios y tu agenda.',
        where: 'Se ve en Ajustes.',
        usage: {
            one: 'widget publicado',
            many: 'widgets publicados',
            keepsOne: 'Sigue en tu sitio hasta que lo apagues.',
            keepsMany: 'Siguen en tu sitio hasta que los apagues.',
        },
    },
    {
        key: 'helpdesk',
        group: 'clients',
        label: 'Mesa de ayuda',
        description: 'Cada correo nuevo es un ticket, con tiempos de respuesta (SLA).',
        where: 'Se ve en la configuración de cada lista («Correo entrante» y «SLA»).',
        usage: {
            one: 'buzón conectado',
            many: 'buzones conectados',
            keepsOne: 'Sigue creando tickets hasta que lo desconectes.',
            keepsMany: 'Siguen creando tickets hasta que los desconectes.',
        },
    },
    {
        key: 'ai',
        group: 'ai',
        label: 'Inteligencia artificial',
        description: 'El asistente, los resúmenes, los campos con IA y los agentes.',
        where: 'Se ve en la barra de arriba, en los registros, en los campos nuevos y en Ajustes.',
        usage: null,
    },
    {
        key: 'agents',
        group: 'ai',
        label: 'Agentes de IA',
        description: 'Compañeros de IA que trabajan solos en una lista.',
        where: 'Se ve en el menú y en los registros.',
        usage: {
            one: 'agente activo',
            many: 'agentes activos',
            keepsOne: 'Sigue trabajando donde lo usan tus automatizaciones.',
            keepsMany: 'Siguen trabajando donde los usan tus automatizaciones.',
        },
    },
];

/** Lo que se apaga con otro: sin «Inteligencia artificial» tampoco hay agentes. */
export const COMPANY_MODULE_PARENT: Partial<Record<CompanyModule, CompanyModule>> = { agents: 'ai' };

const KNOWN = new Set<string>(COMPANY_MODULES);

/** Lectura tolerante de lo guardado: sin repetidos y sin lo que ya no existe. */
export function readModulesOff(raw: unknown): CompanyModule[] {
    if (!Array.isArray(raw)) return [];
    const off = new Set(raw.filter((k): k is CompanyModule => typeof k === 'string' && KNOWN.has(k)));
    return COMPANY_MODULES.filter((k) => off.has(k));
}

/** ¿Está apagado (por sí mismo o por el que lo contiene)? */
export function isCompanyModuleOff(off: readonly string[], module: CompanyModule): boolean {
    const parent = COMPANY_MODULE_PARENT[module];
    return off.includes(module) || (parent !== undefined && off.includes(parent));
}

export const companyModulesSchema = z.object({
    /** Los apagados. */
    off: z.array(companyModuleSchema),
    /** Cuánto hay en uso de cada módulo (los que no se cuentan no vienen). */
    usage: z.partialRecord(companyModuleSchema, z.number().int().nonnegative()),
});
export type CompanyModulesResponse = z.infer<typeof companyModulesSchema>;

export const updateCompanyModulesSchema = z.object({ off: z.array(companyModuleSchema).max(COMPANY_MODULES.length) }).strict();
export type UpdateCompanyModulesInput = z.infer<typeof updateCompanyModulesSchema>;

/** «2 formularios publicados». `null` si no hay nada en uso o no se cuenta. */
export function companyModuleUsageLabel(info: CompanyModuleInfo, count: number | undefined): string | null {
    if (!info.usage || !count) return null;
    return `${count} ${count === 1 ? info.usage.one : info.usage.many}`;
}

/** Qué pasa con lo que está en uso si se apaga el módulo. */
export function companyModuleKeepsLabel(info: CompanyModuleInfo, count: number | undefined): string | null {
    if (!info.usage || !count) return null;
    return count === 1 ? info.usage.keepsOne : info.usage.keepsMany;
}

/**
 * Los que no tienen nada en uso: lo que propone «Dejar sólo lo que usamos».
 * Lo que no se cuenta (la IA) no se toca, y «Agentes» no se propone aparte si
 * ya está apagada la IA entera.
 */
export function unusedCompanyModules(res: CompanyModulesResponse): CompanyModule[] {
    return COMPANY_MODULE_CATALOG.filter((m) => m.usage !== null && !isCompanyModuleOff(res.off, m.key) && (res.usage[m.key] ?? 0) === 0).map((m) => m.key);
}
