import type { Capability, SearchNames } from '@imagina-base/shared';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { can } from '../authz/can';
import type { Tx } from '../db/client';
import { memberships, teams, users } from '../db/schema';
import { memberDisplayName } from './member-names';

/** Quién consulta el directorio de personas de la empresa. */
export interface DirectoryViewer {
    role?: string;
    userId?: number;
    capabilities?: readonly Capability[];
}

/**
 * ¿Esta persona del directorio es para quien pregunta? Los CLIENTES del portal
 * (rol `client`, cuyo nombre es su correo) no son del equipo: sólo los ve
 * quien administra las listas (y con eso los accesos al portal), que es donde
 * la interfaz muestra a quién pertenece un registro. Un invitado ve a las
 * personas del equipo (sin correo) y a sí mismo, nunca a otros invitados ni a
 * los clientes. Sin quién (llamada interna sin contexto): sólo el equipo.
 */
export function directoryVisible(row: { id: number; role?: string }, who: DirectoryViewer): boolean {
    if (row.role === 'client') {
        return who.role !== undefined && who.role !== 'guest' && can({ role: who.role, capabilities: who.capabilities }, 'manage_lists');
    }
    if (who.role === 'guest' && row.role === 'guest') return who.userId !== undefined && row.id === who.userId;
    return true;
}

/** Con más personas que éstas en una palabra («a»), la búsqueda no distingue nada. */
const SEARCH_NAMES_MAX = 1000;

/**
 * Las personas y los equipos cuyo nombre contiene alguna de las palabras
 * buscadas (`patterns`: los de `searchTokenPattern`, siempre como parámetros),
 * sólo los que quien busca puede ver: que «Buscar» encontrara los registros de
 * una persona cuyo nombre no se le muestra lo confirmaría (SEC-25). Un invitado
 * tampoco ve los nombres de los equipos.
 */
export async function searchDirectory(
    tx: Tx,
    tenantId: number,
    viewer: DirectoryViewer | undefined,
    patterns: readonly string[],
    needs: { users: boolean; teams: boolean },
): Promise<SearchNames> {
    const who = viewer ?? {};
    const any = (name: SQL): SQL => sql`${name} ~ ANY (ARRAY[${sql.join(patterns.map((p) => sql`${p}`), sql`, `)}]::text[])`;
    const out: SearchNames = {};
    if (patterns.length === 0) return out;
    if (needs.users) {
        const rows = await tx
            .select({ id: users.id, name: memberDisplayName, role: memberships.role })
            .from(memberships)
            .innerJoin(users, eq(users.id, memberships.userId))
            .where(and(eq(memberships.tenantId, tenantId), any(memberDisplayName)))
            // El equipo primero: con miles de clientes del portal, no lo dejan afuera del tope.
            .orderBy(sql`(${memberships.role} = 'client')`, users.id)
            .limit(SEARCH_NAMES_MAX);
        out.users = rows.filter((r) => directoryVisible(r, who)).map((r) => ({ id: r.id, name: r.name ?? '' }));
    }
    if (needs.teams && who.role !== 'guest') {
        out.teams = await tx
            .select({ id: teams.id, name: teams.name })
            .from(teams)
            .where(and(eq(teams.tenantId, tenantId), any(sql`${teams.name}`)))
            .orderBy(teams.id)
            .limit(SEARCH_NAMES_MAX);
    }
    return out;
}
