import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AtSign } from 'lucide-react';
import { teamHandle } from '@imagina-base/shared';

import { mentionReach } from '@/admin/comments/mentionReach';
import { MentionReachNote } from '@/admin/comments/MentionReachNote';
import { TeamGlyph } from '@/components/fields/TeamChip';
import { useMentionAccess } from '@/hooks/useMentionAccess';
import { useTeams } from '@/hooks/useTeams';

import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { api } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface MentionableUser {
    id: number;
    login: string;
    display_name: string;
    /** C1 — un equipo (`id` es el del equipo). */
    kind?: 'team';
    team?: { icon: string | null; color: string | null; member_count: number };
}

interface UserMentionMenuProps {
    /** Texto tipeado después del `@` (puede ser vacío). */
    query: string;
    top: number;
    left: number;
    onPick: (user: MentionableUser) => void;
    onClose: () => void;
}

/**
 * Buscador de personas del editor de descripción (v0.1.134).
 *
 * Sólo devuelve MIEMBROS del workspace (el endpoint ya lo acota), y el
 * backend vuelve a validarlo al guardar: mencionar a alguien ajeno no
 * notifica a nadie.
 */
export function UserMentionMenu({
    query,
    top,
    left,
    onPick,
    onClose,
}: UserMentionMenuProps): JSX.Element | null {
    const access = useMentionAccess(true);
    const debounced = useDebouncedValue(query, 150);
    const [index, setIndex] = useState(0);

    const search = useQuery({
        queryKey: ['users-search', debounced],
        queryFn: async () => {
            const res = await api.get<MentionableUser[]>('/me/users-search', {
                query: { q: debounced, limit: 8 },
            });
            return res.data;
        },
        staleTime: 30_000,
    });
    // useMemo: `hits` es dependencia del efecto de teclado — sin identidad
    // estable, el listener se re-registraría en cada render.
    // C1 — los equipos también se mencionan.
    const teams = useTeams();
    const hits = useMemo<MentionableUser[]>(() => {
        const folded = debounced.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        const q = teamHandle(debounced);
        const teamHits = (teams.data ?? [])
            .filter((t) => {
                if (folded === '') return true;
                const name = t.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
                return name.includes(folded) || (q !== '' && teamHandle(t.name).startsWith(q));
            })
            .slice(0, 4)
            .map((t) => ({
                id: t.id,
                login: `@${teamHandle(t.name)}`,
                display_name: t.name,
                kind: 'team' as const,
                team: { icon: t.icon, color: t.color, member_count: t.member_count },
            }));
        return [...(search.data ?? []), ...teamHits];
    }, [search.data, teams.data, debounced]);

    useEffect(() => {
        setIndex(0);
    }, [debounced]);

    // El teclado se maneja aquí (el editor no sabe de esta lista).
    useEffect(() => {
        const onKey = (e: KeyboardEvent): void => {
            if (e.key === 'Escape') {
                onClose();
                return;
            }
            if (hits.length === 0) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const dir = e.key === 'ArrowDown' ? 1 : -1;
                setIndex((i) => (i + dir + hits.length) % hits.length);
            } else if (e.key === 'Enter' || e.key === 'Tab') {
                const user = hits[index];
                if (user !== undefined) {
                    e.preventDefault();
                    onPick(user);
                }
            }
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, [hits, index, onPick, onClose]);

    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        box.current?.scrollIntoView?.({ block: 'nearest' });
    }, [hits.length]);

    // Con el «@» solo todavía no hay a quién mostrar: sin decir qué hacer,
    // «Mencionar persona» del menú «/» parecía no funcionar.
    if (hits.length === 0 && query !== '') return null;

    return (
        <div
            ref={box}
            role="listbox"
            aria-label={__('Mencionar persona o equipo')}
            // Menú propio abierto: Esc lo cierra a él, no a la ficha.
            data-imcrm-floating-menu=""
            className="imcrm-absolute imcrm-z-50 imcrm-max-h-64 imcrm-w-64 imcrm-overflow-y-auto imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-popover imcrm-p-1 imcrm-shadow-imcrm-lg"
            style={{ top, left }}
        >
            {hits.length === 0 && (
                <p className="imcrm-m-0 imcrm-px-2 imcrm-py-1.5 imcrm-text-xs imcrm-text-muted-foreground">{__('Escribe para buscar personas o equipos.')}</p>
            )}
            {hits.map((user, i) => (
                <button
                    key={`${user.kind ?? 'user'}-${user.id}`}
                    type="button"
                    role="option"
                    aria-selected={i === index}
                    onMouseDown={(e) => {
                        e.preventDefault();
                        onPick(user);
                    }}
                    onMouseEnter={() => setIndex(i)}
                    className={cn(
                        'imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-md imcrm-px-2 imcrm-py-1.5 imcrm-text-left',
                        i === index ? 'imcrm-bg-accent' : 'hover:imcrm-bg-accent/60',
                    )}
                >
                    {user.kind === 'team' ? (
                        <span className="imcrm-flex imcrm-h-6 imcrm-w-6 imcrm-shrink-0 imcrm-items-center imcrm-justify-center">
                            <TeamGlyph team={user.team} size="sm" />
                        </span>
                    ) : (
                        <span className="imcrm-flex imcrm-h-6 imcrm-w-6 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-muted imcrm-text-muted-foreground">
                            <AtSign className="imcrm-h-3 imcrm-w-3" aria-hidden />
                        </span>
                    )}
                    <span className="imcrm-min-w-0">
                        <span className="imcrm-block imcrm-truncate imcrm-text-[13px] imcrm-font-medium">
                            {user.display_name}
                        </span>
                        <span className="imcrm-block imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">
                            {user.kind === 'team' ? sprintf(__('Equipo · %d personas'), user.team?.member_count ?? 0) : user.login}
                        </span>
                        <MentionReachNote note={mentionReach(access, user, 'description')} />
                    </span>
                </button>
            ))}
        </div>
    );
}
