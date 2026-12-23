import { EyeOff } from 'lucide-react';

import { cn } from '@/lib/utils';

import type { ReachNote } from './mentionReach';

/** «No ve este registro», bajo el nombre en las sugerencias de «@». */
export function MentionReachNote({ note }: { note: ReachNote | null }): JSX.Element | null {
    if (note === null) return null;
    return (
        <span
            className={cn(
                'imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-leading-4',
                note.blocked ? 'imcrm-font-medium imcrm-text-[hsl(var(--imcrm-warning-ink))]' : 'imcrm-text-muted-foreground',
            )}
            data-testid="mention-reach"
        >
            {note.blocked && <EyeOff className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0" aria-hidden />}
            {note.text}
        </span>
    );
}
