import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';

import { sideNavNeeds, startRoute } from '@/admin/layout/sideNav';
import { useSideNav, useSideNavContext } from '@/hooks/useSideNav';

/** Lo más que se espera por la lista o el tablero elegidos antes de abrir en Listas. */
const MAX_WAIT_MS = 4000;

/**
 * v0.1.528 — Con qué abre la app: lo que eligió la persona, lo que eligió la
 * empresa o Listas. Vale en el computador y en el celular. Nunca deja la
 * pantalla en blanco: si algo falla o tarda, abre Listas.
 */
export function StartRedirect({ fallback }: { fallback: JSX.Element }): JSX.Element {
    const { nav, loading } = useSideNav();
    const ctx = useSideNavContext(sideNavNeeds({ items: [nav.start], hidden: [] }));
    const [late, setLate] = useState(false);
    useEffect(() => {
        const t = window.setTimeout(() => setLate(true), MAX_WAIT_MS);
        return () => window.clearTimeout(t);
    }, []);

    const to = loading ? undefined : startRoute(nav.start, ctx);
    if (to === undefined && !late) return fallback;
    return <Navigate to={to ?? '/lists'} replace />;
}
