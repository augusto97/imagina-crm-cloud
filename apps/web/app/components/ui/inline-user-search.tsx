import { useState } from 'react';

import { Input } from '@/components/ui/input';
import { useWpUsersSearch } from '@/hooks/useWpUsers';
import { getBootData } from '@/lib/boot';
import { __ } from '@/lib/i18n';

/**
 * Buscar una persona del equipo DENTRO de un globo que ya está abierto (un
 * globo dentro de otro se cierra solo): «Asignármelo» y los resultados.
 * Lo usan la tarjeta del kanban (K14) y «Asignar a…» de un comentario (C11).
 */
export function InlineUserSearch({
    onPick,
    meLabel = __('Asignármelo'),
    meTestId,
}: {
    onPick: (id: number) => void;
    meLabel?: string;
    meTestId?: string;
}): JSX.Element {
    const [q, setQ] = useState('');
    const results = useWpUsersSearch(q, 6);
    const meId = getBootData().user.id || null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={__('Busca por nombre…')} className="imcrm-h-8 imcrm-text-xs" />
            {meId !== null && (
                <button
                    type="button"
                    onClick={() => onPick(meId)}
                    className="imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-bg-muted"
                    data-testid={meTestId}
                >
                    {meLabel}
                </button>
            )}
            {(results.data ?? []).map((u) => (
                <button
                    key={u.id}
                    type="button"
                    onClick={() => onPick(u.id)}
                    className="imcrm-truncate imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs hover:imcrm-bg-muted"
                >
                    {u.display_name || u.login}
                </button>
            ))}
        </div>
    );
}
