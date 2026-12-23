/**
 * Capability slugs y hook `useCan` para gatear UI por permisos.
 *
 * El bootstrap del SPA inyecta `IMAGINA_CRM_BOOT.user.capabilities` con un
 * mapa `{cap_slug: boolean}` calculado server-side en `AdminAssets` /
 * `StandalonePage` (ver `CapabilityRegistry::currentUserCapabilitiesMap`
 * en el backend). Para el SPA en vivo, también lo expone
 * `GET /imagina-crm/v1/me`.
 *
 * Convención: los componentes consumen `useCan('imcrm_manage_lists')` y el
 * gating se reduce a `if (!can) return null` o `disabled={!can}`.
 */
import { createContext, useContext } from 'react';

import { getBootData } from './boot';

export const CAP = {
    // Acceso general al admin SPA.
    ACCESS_ADMIN: 'imcrm_access_admin',

    // Schema
    MANAGE_LISTS: 'imcrm_manage_lists',
    MANAGE_FIELDS: 'imcrm_manage_fields',
    MANAGE_VIEWS: 'imcrm_manage_views',
    MANAGE_AUTOMATIONS: 'imcrm_manage_automations',
    MANAGE_DASHBOARDS: 'imcrm_manage_dashboards',
    // C1 — crear y editar equipos.
    MANAGE_TEAMS: 'imcrm_manage_teams',
    // C2 — capacidades por módulo (roles propios).
    VIEW_DASHBOARDS: 'imcrm_view_dashboards',
    USE_AI_ASSISTANT: 'imcrm_use_ai_assistant',
    MANAGE_FORMS: 'imcrm_manage_forms',
    MANAGE_DOCUMENTS: 'imcrm_manage_documents',
    // E6 — crear y administrar agentes de IA.
    MANAGE_AI_AGENTS: 'imcrm_manage_ai_agents',
    // v0.1.441 (G1) — crear tokens de la API pública.
    USE_API: 'imcrm_use_api',

    // Records
    VIEW_RECORDS: 'imcrm_view_records',
    VIEW_OWN_RECORDS: 'imcrm_view_own_records',
    CREATE_RECORDS: 'imcrm_create_records',
    EDIT_RECORDS: 'imcrm_edit_records',
    EDIT_OWN_RECORDS: 'imcrm_edit_own_records',
    DELETE_RECORDS: 'imcrm_delete_records',
    DELETE_OWN_RECORDS: 'imcrm_delete_own_records',

    // Bulk / IO
    IMPORT_RECORDS: 'imcrm_import_records',
    EXPORT_RECORDS: 'imcrm_export_records',
    BULK_ACTIONS: 'imcrm_bulk_actions',

    // Portal del cliente (Fase 9).
    ACCESS_PORTAL: 'imcrm_access_portal',
} as const;

export type Capability = (typeof CAP)[keyof typeof CAP];

/**
 * v0.1.525 — Lo que el rol permite en general pero la LISTA abierta no le deja
 * a esta persona (sus permisos en esa lista). Lo pone `ListAccessProvider`
 * alrededor de la tabla y la ficha: así todo botón que ya preguntaba con
 * `useCan` deja de ofrecer lo que el servidor rechazaría, sin repetir la regla.
 */
export const DeniedCapsContext = createContext<ReadonlySet<string> | null>(null);

/**
 * `true` si el usuario actual tiene la capability dada. Lee el snapshot
 * del bootstrap (rápido, sin red); dentro de una lista, además, que esa lista
 * no se la quite.
 */
export function useCan(cap: Capability | 'workspace_admin'): boolean {
    const denied = useContext(DeniedCapsContext);
    const caps = getBootData().user.capabilities;
    return Boolean(caps[cap]) && !denied?.has(cap);
}

/**
 * `true` si tiene AL MENOS UNA de las capabilities recibidas.
 * Útil cuando un control acepta el OR de varias caps
 * (ej. `view_records || view_own_records`).
 */
export function useCanAny(...caps: Array<Capability | 'workspace_admin'>): boolean {
    const denied = useContext(DeniedCapsContext);
    const map = getBootData().user.capabilities;
    return caps.some((c) => Boolean(map[c]) && !denied?.has(c));
}

/**
 * `true` si el user es admin "total" del plugin (administrator nativo
 * de WP o crm_admin). Es el shortcut canónico para checks "puedo todo".
 */
export function useIsPluginAdmin(): boolean {
    const caps = getBootData().user.capabilities;
    return Boolean(caps.workspace_admin) || Boolean(caps[CAP.MANAGE_LISTS]);
}

/**
 * Roles del plugin (en orden de jerarquía). Espejo de
 * `CapabilityRegistry::roles()` en el backend.
 */
export const ROLES = {
    ADMIN: 'crm_admin',
    MANAGER: 'crm_manager',
    AGENT: 'crm_agent',
    VIEWER: 'crm_viewer',
    CLIENT: 'crm_client',
} as const;

export type RoleSlug = (typeof ROLES)[keyof typeof ROLES];
