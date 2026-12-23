import { ForbiddenException } from '@nestjs/common';
import type { Capability } from '@imagina-base/shared';

/**
 * v0.1.525 — Lo que NO puede hacer quien no tiene la capacidad, en palabras:
 * completa «Tu rol no te deja …». Antes el aviso decía el nombre interno
 * («ninguna de: manage_views»). Las variantes «los suyos / todos» comparten
 * frase: para quien no tiene ninguna, es la misma acción.
 */
const PHRASES: Record<Capability, string> = {
    access_admin: 'entrar a la empresa',
    access_portal: 'entrar al portal',
    manage_lists: 'configurar listas',
    manage_fields: 'cambiar los campos',
    manage_views: 'crear ni cambiar vistas',
    manage_automations: 'gestionar automatizaciones',
    manage_dashboards: 'crear ni editar tableros',
    manage_teams: 'gestionar equipos',
    view_records: 'ver registros',
    view_own_records: 'ver registros',
    create_records: 'crear registros',
    edit_records: 'editar registros',
    edit_own_records: 'editar registros',
    delete_records: 'eliminar registros',
    delete_own_records: 'eliminar registros',
    import_records: 'importar registros',
    export_records: 'exportar registros',
    bulk_actions: 'hacer cambios en lote',
    view_dashboards: 'ver tableros',
    use_ai_assistant: 'usar el asistente de IA',
    manage_forms: 'gestionar formularios',
    manage_documents: 'gestionar plantillas de documentos',
    manage_ai_agents: 'gestionar agentes de IA',
    use_api: 'usar la API',
};

/** «Tu rol no te deja editar registros ni crear registros.» */
export function missingCapabilityMessage(required: readonly Capability[]): string {
    const phrases = [...new Set(required.map((c) => PHRASES[c]))];
    return `Tu rol no te deja ${phrases.join(' ni ')}. Si lo necesitas, pídelo a quien administra la empresa.`;
}

export function missingCapability(required: readonly Capability[], code = 'missing_capability'): ForbiddenException {
    return new ForbiddenException({ code, message: missingCapabilityMessage(required), data: { status: 403 } });
}
