import { LIST_ACCESS_LEVELS, LIST_ACCESS_LEVEL_LABELS, LIST_ACCESS_LEVEL_PERMS, listAccessLevelOf, withListAccessLevel, type ListAccessLevel, type RolePermissions } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';

/**
 * Niveles de acceso listos para usar (v0.1.126).
 *
 * La matriz cruda (rol × operación, con cuatro selects por fila) obligaba
 * a entender los cuatro ejes para tomar lo que casi siempre es UNA
 * decisión: "este rol mira, este rol trabaja, este rol manda". Los niveles
 * viven en `@imagina-base/shared` porque la revisión de accesos los aplica
 * desde el servidor; aquí van con sus textos para la interfaz.
 */
export interface AccessLevel {
    id: ListAccessLevel;
    label: string;
    hint: string;
    perms: Omit<RolePermissions, 'fields_hidden'>;
}

export const ACCESS_LEVELS: readonly AccessLevel[] = LIST_ACCESS_LEVELS.map((id) => ({
    id,
    label: __(LIST_ACCESS_LEVEL_LABELS[id].label),
    hint: __(LIST_ACCESS_LEVEL_LABELS[id].hint),
    perms: LIST_ACCESS_LEVEL_PERMS[id],
}));

/**
 * Qué nivel describe estos permisos, o `null` si es una combinación
 * propia (por ejemplo, alguien que usa el scope "asignados", que no
 * tiene nivel prearmado). `fields_hidden` NO participa: ocultar campos
 * es ortogonal al nivel de acceso.
 */
export function levelOf(p: RolePermissions | undefined): string | null {
    return listAccessLevelOf(p);
}

/**
 * Los permisos de un nivel, conservando los campos ocultos y de sólo lectura
 * que esa persona o equipo ya tenía: cambiar el nivel no destapa un campo.
 */
export function permsForLevel(id: string, current?: RolePermissions): RolePermissions {
    return withListAccessLevel(current, LIST_ACCESS_LEVELS.find((l) => l === id) ?? 'none');
}

export function blankRolePermissions(): RolePermissions {
    return { view: 'none', create: false, edit: 'none', delete: 'none', fields_hidden: [] };
}
