import { useEffect, useRef, useSyncExternalStore } from 'react';
import { PRESENCE_CONTENT, presenceKey, type PresenceEdit, type PresencePerson, type PresenceTarget } from '@imagina-base/shared';

import { presence, type PresenceHold } from './presenceClient';

/** Un tablero o una automatización: se está cambiando el contenido entero. */
export const EDITING_CONTENT: readonly PresenceEdit[] = [PRESENCE_CONTENT];

const NOBODY: readonly PresencePerson[] = [];
const NOTHING: readonly PresenceEdit[] = [];

/**
 * ADR-S128 — Dice que esto está abierto (y qué se edita) mientras el componente
 * viva, y devuelve quién MÁS lo tiene abierto. `null` = nada que decir todavía.
 */
export function usePresence(target: PresenceTarget | null, editing: readonly PresenceEdit[] = NOTHING): readonly PresencePerson[] {
    const key = target === null ? null : presenceKey(target);
    const hold = useRef<PresenceHold | null>(null);
    const live = useRef(target);
    live.current = target;

    useEffect(() => {
        if (key === null || live.current === null) return;
        const mine = presence.hold(live.current);
        hold.current = mine;
        return () => {
            mine.release();
            hold.current = null;
        };
    }, [key]);

    const sign = JSON.stringify(editing);
    useEffect(() => {
        hold.current?.edit(JSON.parse(sign) as PresenceEdit[]);
    }, [key, sign]);

    return useSyncExternalStore(presence.subscribe, () => (key === null ? NOBODY : presence.peopleAt(key)));
}
