export interface ListSummary {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    icon: string | null;
    color: string | null;
    settings: Record<string, unknown>;
    position: number;
    /** Carpeta del menú, o null = cuelga de la raíz (v0.1.130). */
    group_id: number | null;
    created_by: number;
    created_at: string;
    updated_at: string;
    table_suffix?: string;
    /**
     * v0.1.457 (C4) — el acceso por campo de QUIEN PIDE la lista, ya resuelto
     * (rol, rol propio, equipos y acceso personal): los campos que ve pero no
     * puede cambiar. Los ajustes de permisos sólo le llegan a quien administra.
     */
    /** v0.1.470 — también los campos que quien mira no ve (para «Otros campos»). */
    my_access?: MyListAccess;
}

/** Un alcance dentro de una lista: todos, los que tiene asignados, los que creó o ninguno. */
export type ListScope = 'all' | 'assigned' | 'own' | 'none';

export interface MyListAccess {
    readonly_field_ids: number[];
    hidden_field_slugs?: string[];
    /** v0.1.525 — qué registros de la lista ve, crea, cambia y borra (un invitado no lo recibe). */
    view?: ListScope;
    create?: boolean;
    edit?: ListScope;
    delete?: ListScope;
    assignment?: { user_field_id: number | null; team_field_id: number | null; team_ids: number[] };
}

export interface CreateListInput {
    name: string;
    slug?: string;
    description?: string | null;
    icon?: string | null;
    color?: string | null;
    settings?: Record<string, unknown>;
    /** Nacer dentro de una carpeta (v0.1.173). */
    group_id?: number | null;
}

export interface UpdateListInput {
    name?: string;
    slug?: string;
    description?: string | null;
    icon?: string | null;
    color?: string | null;
    settings?: Record<string, unknown>;
    position?: number;
    /** `null` saca la lista de su carpeta. */
    group_id?: number | null;
}

/** Carpeta del menú de listas (v0.1.130). */
export interface ListGroup {
    id: number;
    name: string;
    /** Icono y color de la carpeta (v0.1.173), mismo catálogo que las listas. */
    icon: string | null;
    color: string | null;
    position: number;
}
