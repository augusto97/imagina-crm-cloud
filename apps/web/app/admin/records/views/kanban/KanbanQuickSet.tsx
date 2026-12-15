import { useState } from 'react';
import { CalendarPlus, Flag, UserPlus } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { chipSoftStyle } from '@/components/ui/color-picker';
import { Input } from '@/components/ui/input';
import { useWpUsersSearch } from '@/hooks/useWpUsers';
import { getBootData } from '@/lib/boot';
import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';
import { statusOptionsOf, type OptionColor } from '@imagina-base/shared';
import type { RecordEntity } from '@/types/record';

import { DateCellEditor } from '../../DateCellEditor';

interface KanbanQuickSetProps {
    listId: number;
    record: RecordEntity;
    /** Los campos que se pueden fijar desde la tarjeta (fecha, persona, prioridad). */
    fields: FieldEntity[];
    onSet: (record: RecordEntity, field: FieldEntity, value: unknown) => void;
}

const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
const btn =
    'imcrm-inline-flex imcrm-h-6 imcrm-w-6 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border imcrm-text-muted-foreground hover:imcrm-border-primary/50 hover:imcrm-text-foreground';

/**
 * v0.1.504 (K14) — Como en ClickUp: la tarjeta trae íconos vacíos de fecha,
 * responsable y prioridad; un clic fija el dato sin abrir la ficha. Sólo
 * aparecen los que faltan (lo que ya tiene valor se ve en la tarjeta).
 */
export function KanbanQuickSet({ listId, record, fields, onSet }: KanbanQuickSetProps): JSX.Element | null {
    const empty = fields.filter((f) => isEmpty(record.fields[f.slug]));
    const [openId, setOpenId] = useState<number | null>(null);
    if (empty.length === 0) return null;
    const stop = (e: React.SyntheticEvent): void => e.stopPropagation();
    return (
        <div className="imcrm-flex imcrm-items-center imcrm-gap-1" onClick={stop} onPointerDown={stop} onMouseDown={stop} data-testid="kanban-quickset">
            {empty.map((f) => {
                const label = sprintf(__('Poner «%s»'), f.label);
                if (f.type === 'date' || f.type === 'datetime') {
                    return (
                        <DateCellEditor key={f.id} listId={listId} recordId={record.id} field={f} value={null} onCommit={(v) => onSet(record, f, v)}>
                            <button type="button" className={btn} title={label} aria-label={label} data-testid={`kanban-quickset-${f.slug}`}>
                                <CalendarPlus className="imcrm-h-3.5 imcrm-w-3.5" />
                            </button>
                        </DateCellEditor>
                    );
                }
                const Icon = f.type === 'user' ? UserPlus : Flag;
                return (
                    <Popover key={f.id} open={openId === f.id} onOpenChange={(o) => setOpenId(o ? f.id : null)}>
                        <PopoverTrigger asChild>
                            <button type="button" className={btn} title={label} aria-label={label} data-testid={`kanban-quickset-${f.slug}`}>
                                <Icon className="imcrm-h-3.5 imcrm-w-3.5" />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="imcrm-w-64 imcrm-p-2">
                            <p className="imcrm-mb-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{f.label}</p>
                            {f.type === 'user' ? (
                                <InlineUserSearch
                                    onPick={(id) => {
                                        setOpenId(null);
                                        onSet(record, f, id);
                                    }}
                                />
                            ) : (
                                <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-1.5">
                                    {optionsOf(f).map((o) => (
                                        <button
                                            key={o.value}
                                            type="button"
                                            onClick={() => {
                                                setOpenId(null);
                                                onSet(record, f, o.value);
                                            }}
                                            className="imcrm-rounded-md imcrm-border imcrm-px-2 imcrm-py-0.5 imcrm-text-xs imcrm-font-medium"
                                            style={chipSoftStyle((o.color ?? null) as OptionColor | null)}
                                            data-testid={`kanban-quickset-option-${o.value}`}
                                        >
                                            {o.label ?? o.value}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </PopoverContent>
                    </Popover>
                );
            })}
        </div>
    );
}

/** Las opciones de una selección, en su orden. */
function optionsOf(f: FieldEntity): Array<{ value: string; label?: string; color?: string }> {
    return statusOptionsOf(f);
}

/**
 * La búsqueda de personas dentro del mismo globo (el `UserPicker` abre su
 * propio globo, y uno dentro de otro se cierra solo).
 */
function InlineUserSearch({ onPick }: { onPick: (id: number) => void }): JSX.Element {
    const [q, setQ] = useState('');
    const results = useWpUsersSearch(q, 6);
    const meId = getBootData().user.id || null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={__('Busca por nombre…')} className="imcrm-h-8 imcrm-text-xs" />
            {meId !== null && (
                <button type="button" onClick={() => onPick(meId)} className="imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-bg-muted" data-testid="kanban-quickset-me">
                    {__('Asignármelo')}
                </button>
            )}
            {(results.data ?? []).map((u) => (
                <button key={u.id} type="button" onClick={() => onPick(u.id)} className="imcrm-truncate imcrm-rounded imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs hover:imcrm-bg-muted">
                    {u.display_name || u.login}
                </button>
            ))}
        </div>
    );
}
