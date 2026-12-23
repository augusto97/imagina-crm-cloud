import { useMemo } from 'react';
import type { SearchNames } from '@imagina-base/shared';

import { useTeams } from '@/hooks/useTeams';
import { useMemberNames } from '@/hooks/useWpUsers';
import { peopleIn, searchNames } from '@/lib/clientSearch';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

/** Lo que pide de una vez `GET /me/users?ids=`; con más personas busca el servidor. */
const MAX_PEOPLE = 100;
const NO_RECORDS: RecordEntity[] = [];
const NO_FIELDS: FieldEntity[] = [];

/**
 * Los nombres con los que se busca en el navegador («Lucía» → los registros que
 * la tienen de responsable). `null` = todavía no se saben o son demasiadas
 * personas: esa búsqueda la resuelve el servidor, que da lo mismo. Sólo se
 * piden cuando lo escrito los necesita, y quedan en el caché de siempre.
 */
export function useLocalSearchNames(
    query: string,
    records: RecordEntity[] | undefined,
    fields: FieldEntity[] | undefined,
    enabled: boolean,
    /** Un invitado no ve los equipos: para él no se buscan (igual que en el servidor). */
    withTeams: boolean,
): SearchNames | null {
    const rows = enabled ? (records ?? NO_RECORDS) : NO_RECORDS;
    const cols = fields ?? NO_FIELDS;
    // Vacío (recién entró al buscador): los que haría falta para cualquier palabra.
    const needs = useMemo(
        () => (enabled ? searchNames(query.trim() === '' ? 'a' : query, cols) : { users: false, teams: false }),
        [enabled, query, cols],
    );
    const people = useMemo(() => (needs.users ? peopleIn(rows, cols) : []), [needs.users, rows, cols]);
    const askTeams = needs.teams && withTeams;
    const users = useMemberNames(people);
    const teams = useTeams(askTeams);

    return useMemo(() => {
        const out: SearchNames = {};
        if (people.length > MAX_PEOPLE) return null;
        if (people.length > 0) {
            if (!users.data) return null;
            out.users = [...users.data].map(([id, name]) => ({ id, name }));
        }
        if (askTeams) {
            if (!teams.data) return null;
            out.teams = teams.data.map((t) => ({ id: t.id, name: t.name }));
        }
        return out;
    }, [people, users.data, askTeams, teams.data]);
}
