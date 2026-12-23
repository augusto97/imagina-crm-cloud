import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import type { PresencePerson } from '@imagina-base/shared';

import { Avatar } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tip } from '@/components/ui/tooltip';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { announcement, doingText, namesText, peopleText, type EditLabel } from './presenceText';

interface PresenceAvatarsProps {
    people: readonly PresencePerson[];
    /** Nombre de lo que se edita (los campos de la ficha). */
    labelOf?: EditLabel;
    /** En el teléfono y en barras apretadas: una persona y «+N». */
    compact?: boolean;
    className?: string;
}

/**
 * ADR-S128 — Quién MÁS tiene esto abierto ahora: sus iniciales, con un lápiz si
 * está editando. Al tocarlo dice qué hace cada uno. Sin nadie, no ocupa lugar.
 */
export function PresenceAvatars({ people, labelOf, compact = false, className }: PresenceAvatarsProps): JSX.Element {
    const said = useAnnouncement(people);
    const shown = people.slice(0, compact ? 1 : 3);
    const rest = people.length - shown.length;
    const one = people.length === 1 ? people[0] : undefined;
    return (
        <>
            <span className="imcrm-sr-only" role="status" data-testid="presence-announcement">
                {said}
            </span>
            {people.length > 0 && (
                <Popover>
                    <Tip
                        label={one ? one.name : namesText(people)}
                        hint={one ? doingText(one, labelOf) : __('También tienen esto abierto. Toca para ver qué hace cada persona.')}
                    >
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                aria-label={sprintf(/* translators: %s: quién y qué hace */ __('También aquí. %s'), peopleText(people, labelOf))}
                                className={cn(
                                    'imcrm-tap imcrm-inline-flex imcrm-h-8 imcrm-shrink-0 imcrm-items-center imcrm-rounded-full imcrm-px-1 imcrm-outline-none hover:imcrm-bg-accent focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring',
                                    className,
                                )}
                                data-testid="presence-people"
                            >
                                {shown.map((p, i) => (
                                    <PersonBadge key={p.user_id} person={p} className={cn(i > 0 && 'imcrm--ml-1.5')} />
                                ))}
                                {rest > 0 && (
                                    <span className="imcrm-ml-1 imcrm-text-xs imcrm-font-medium imcrm-tabular-nums imcrm-text-muted-foreground">+{rest}</span>
                                )}
                            </button>
                        </PopoverTrigger>
                    </Tip>
                    <PopoverContent align="end" className="imcrm-w-64 imcrm-p-2" data-testid="presence-popover">
                        <p className="imcrm-px-1.5 imcrm-pb-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{__('También aquí ahora')}</p>
                        <ul className="imcrm-flex imcrm-max-h-64 imcrm-flex-col imcrm-overflow-y-auto">
                            {people.map((p) => (
                                <li key={p.user_id} className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-px-1.5 imcrm-py-1.5">
                                    <PersonBadge person={p} />
                                    <span className="imcrm-min-w-0">
                                        <span className="imcrm-block imcrm-truncate imcrm-text-sm imcrm-font-medium">{p.name}</span>
                                        <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">
                                            {doingText(p, labelOf)}
                                            {p.guest && ` · ${__('persona invitada')}`}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </PopoverContent>
                </Popover>
            )}
        </>
    );
}

/** Las iniciales de una persona; con un lápiz si está editando algo. */
export function PersonBadge({ person, size = 'sm', className }: { person: PresencePerson; size?: 'xs' | 'sm'; className?: string }): JSX.Element {
    const writing = person.editing.length > 0;
    return (
        <span className={cn('imcrm-relative imcrm-inline-flex imcrm-shrink-0', className)} aria-hidden>
            <Avatar
                name={person.name}
                size="sm"
                className={cn(
                    'imcrm-rounded-full imcrm-bg-secondary imcrm-ring-2',
                    writing ? 'imcrm-ring-primary' : 'imcrm-ring-card',
                    size === 'xs' && 'imcrm-h-4 imcrm-w-4 imcrm-text-[8px] imcrm-ring-1',
                )}
            />
            {writing && size === 'sm' && (
                <span className="imcrm-absolute imcrm--bottom-1.5 imcrm--right-1.5 imcrm-flex imcrm-h-3.5 imcrm-w-3.5 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-border imcrm-border-solid imcrm-border-card imcrm-bg-primary imcrm-text-primary-foreground">
                    <Pencil className="imcrm-h-[7px] imcrm-w-[7px]" strokeWidth={3} />
                </span>
            )}
        </span>
    );
}

const ANNOUNCE_MS = 1500;

/** Junta los cambios de un momento y dice una frase (ver `announcement`). */
function useAnnouncement(people: readonly PresencePerson[]): string {
    const [text, setText] = useState('');
    const told = useRef<readonly PresencePerson[]>([]);
    useEffect(() => {
        const timer = window.setTimeout(() => {
            const next = announcement(told.current, people);
            told.current = people;
            if (next !== '') setText(next);
        }, ANNOUNCE_MS);
        return () => window.clearTimeout(timer);
    }, [people]);
    return text;
}
