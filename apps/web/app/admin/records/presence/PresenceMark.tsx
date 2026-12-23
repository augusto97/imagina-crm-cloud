import { Pencil } from 'lucide-react';
import type { PresencePerson } from '@imagina-base/shared';

import { PersonBadge } from '@/admin/presence/PresenceAvatars';
import { namesText } from '@/admin/presence/presenceText';
import { Tip } from '@/components/ui/tooltip';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** ADR-S128 — Las iniciales de quien está editando este campo, junto a su nombre. */
export function PresenceMark({ people, className }: { people: readonly PresencePerson[]; className?: string }): JSX.Element | null {
    if (people.length === 0) return null;
    const text =
        people.length === 1
            ? sprintf(/* translators: %s: nombre */ __('%s está editando este campo'), people[0]!.name)
            : sprintf(/* translators: %s: nombres */ __('%s están editando este campo'), namesText(people));
    return (
        <Tip label={text} side="top">
            <span className={cn('imcrm-inline-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-0.5', className)} data-testid="presence-mark">
                {people.slice(0, 2).map((p) => (
                    <PersonBadge key={p.user_id} person={p} size="xs" />
                ))}
                <span className="imcrm-sr-only">{text}</span>
            </span>
        </Tip>
    );
}

/**
 * ADR-S128 — Alguien está editando la descripción AHORA: se dice antes de
 * escribir encima (no bloquea; si igual chocan, el guardado pide elegir). Va en
 * la línea del título y se recorta si no cabe: al aparecer no mueve el texto que
 * se está leyendo o escribiendo.
 */
export function DescriptionBusyNotice({ people, mine }: { people: readonly PresencePerson[]; mine: boolean }): JSX.Element {
    const who = namesText(people);
    const one = people.length === 1;
    const text = sprintf(
        mine
            ? one
                ? /* translators: %s: nombre */ __('%s también la está editando')
                : /* translators: %s: nombres */ __('%s también la están editando')
            : one
              ? /* translators: %s: nombre */ __('%s la está editando ahora')
              : /* translators: %s: nombres */ __('%s la están editando ahora'),
        who,
    );
    const hint = mine
        ? __('Si escriben a la vez, al guardar habrá que elegir una de las versiones.')
        : one
          ? __('Espera a que termine para no pisar sus cambios.')
          : __('Espera a que terminen para no pisar sus cambios.');
    return (
        <span role="status" className={cn(people.length > 0 && 'imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-basis-48')}>
            {people.length > 0 && (
                <Tip label={text} hint={hint} side="top">
                    <span
                        className={cn(
                            'imcrm-inline-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-px-2 imcrm-py-0.5 imcrm-text-xs imcrm-text-foreground',
                            mine ? 'imcrm-bg-warning/15' : 'imcrm-bg-primary/10',
                        )}
                        data-testid="presence-description"
                    >
                        <Pencil className={cn('imcrm-h-3 imcrm-w-3 imcrm-shrink-0', mine ? 'imcrm-text-[hsl(var(--imcrm-warning-ink))]' : 'imcrm-text-primary')} aria-hidden />
                        <span className="imcrm-truncate">
                            <span className="imcrm-font-medium">{text}.</span> {hint}
                        </span>
                    </span>
                </Tip>
            )}
        </span>
    );
}
