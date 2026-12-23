import { Activity, Bot, Loader2 } from 'lucide-react';
import { teamIdsOf } from '@imagina-base/shared';
import { TeamChip } from '@/components/fields/TeamChip';
import { useTeamDirectory } from '@/hooks/useTeams';

import { chipSoftStyle, type OptionColor } from '@/components/ui/color-picker';
import { useFields } from '@/hooks/useFields';
import { useRecordActivity } from '@/hooks/useActivity';
import { useWpUser } from '@/hooks/useWpUsers';
import { RestorePreviousButton } from '@/admin/records/history/FieldHistory';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatDateTimeStr } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { ActivityEntity } from '@/types/activity';

import {
    actionText,
    actorOf,
    changeSentence,
    changesOf,
    descriptionSentence,
    formatActivityValue,
    relativeTime,
    type FieldChange,
} from './activityText';

/**
 * Timeline de actividad de un registro (reescrito en v0.1.149).
 *
 * Antes decía sólo "record_updated · por usuario #2": la UI seguía esperando
 * el shape del plugin (`record.updated` + `changes.fields[slug]`) mientras el
 * backend guarda `record_updated` + `diff` por clave `f{id}`, así que ni el
 * verbo ni el detalle matcheaban. Ahora cada entrada se lee como una frase:
 * QUIÉN, QUÉ campo, de QUÉ valor a CUÁL — con los valores formateados igual
 * que en la ficha (fechas y números con el formato de la empresa, opciones
 * con su etiqueta y su color).
 */
interface ActivityPanelProps {
    listId: number;
    recordId: number;
}

export function ActivityPanel({ listId, recordId }: ActivityPanelProps): JSX.Element {
    const activity = useRecordActivity(listId, recordId, 100);
    // El catálogo de campos es lo que traduce `f101` → "Estado" y da el tipo
    // para formatear el valor. Ya está en cache: la ficha lo usa para todo.
    const fields = useFields(listId);

    if (activity.isLoading) {
        return (
            <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                {__('Cargando actividad…')}
            </div>
        );
    }
    if (loadFailed(activity)) {
        return (
            <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                {(activity.error as Error).message}
            </div>
        );
    }
    if (!activity.data || activity.data.length === 0) {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-py-8 imcrm-text-center imcrm-text-muted-foreground">
                <Activity className="imcrm-h-6 imcrm-w-6" />
                <p className="imcrm-text-sm">{__('Aún no hay actividad registrada para este registro.')}</p>
            </div>
        );
    }

    return (
        <ol className="imcrm-flex imcrm-flex-col">
            {activity.data.map((entry) => (
                <ActivityRow key={entry.id} entry={entry} fields={fields.data ?? []} listId={listId} recordId={recordId} />
            ))}
        </ol>
    );
}

function ActivityRow({
    entry,
    fields,
    listId,
    recordId,
}: {
    entry: ActivityEntity;
    fields: FieldEntity[];
    listId: number;
    recordId: number;
}): JSX.Element {
    const changes = changesOf(entry, fields);
    const actor = actorOf(entry);
    const verb = actionText(entry, changes.length);
    const exact = formatDateTimeStr(entry.created_at);

    return (
        <li className="imcrm-flex imcrm-gap-2.5 imcrm-py-2">
            <Initials name={actor} system={entry.user_id === null || entry.user_id <= 0} agent={entry.agent != null} />
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                <p className="imcrm-text-[13px] imcrm-leading-snug imcrm-text-muted-foreground">
                    <span className="imcrm-font-medium imcrm-text-foreground">{actor}</span>
                    {verb !== '' && <> {verb}</>}
                    {changes.length === 0 && (
                        <>
                            {' '}
                            <time
                                dateTime={entry.created_at}
                                title={exact}
                                className="imcrm-whitespace-nowrap imcrm-text-muted-foreground"
                            >
                                · {relativeTime(entry.created_at)}
                            </time>
                        </>
                    )}
                </p>

                {changes.map((c, i) => (
                    <ChangeLine
                        key={`${c.label}-${i}`}
                        change={c}
                        listId={listId}
                        recordId={recordId}
                        restorable={entry.action === 'record_updated' || entry.action === 'record.updated'}
                        // La hora va en la ÚLTIMA línea del bloque: repetirla
                        // en cada campo cambiado sería ruido (todas comparten
                        // la misma marca de tiempo).
                        time={i === changes.length - 1 ? entry.created_at : null}
                        exact={exact}
                    />
                ))}
            </div>
        </li>
    );
}

function ChangeLine({
    change,
    time,
    exact,
    listId,
    recordId,
    restorable,
}: {
    change: FieldChange;
    time: string | null;
    exact: string;
    listId: number;
    recordId: number;
    /** v0.1.291 — el cambio se puede deshacer («Restaurar» el valor anterior). */
    restorable: boolean;
}): JSX.Element {
    const { verb, from, to } = changeSentence(change);
    if (change.description) {
        // La descripción: "editó la descripción" + un adelanto del texto.
        return (
            <p className="imcrm-text-[13px] imcrm-leading-snug imcrm-text-muted-foreground">
                {descriptionSentence(change)}
                {time !== null && (
                    <time dateTime={time} title={exact} className="imcrm-whitespace-nowrap imcrm-text-muted-foreground">
                        {' · '}
                        {relativeTime(time)}
                    </time>
                )}
                {to !== null && (
                    <span className="imcrm-mt-0.5 imcrm-block imcrm-truncate imcrm-italic imcrm-text-muted-foreground">«{to}»</span>
                )}
            </p>
        );
    }
    return (
        <p className="imcrm-text-[13px] imcrm-leading-snug imcrm-text-muted-foreground">
            {verb}{' '}
            <span className="imcrm-font-medium imcrm-text-foreground">{change.label}</span>
            {from !== null && to !== null && (
                <>
                    {' '}
                    {__('de')} <ActivityValue field={change.field} raw={change.from} text={from} old />
                    {' '}
                    {__('a')} <ActivityValue field={change.field} raw={change.to} text={to} />
                </>
            )}
            {from === null && to !== null && (
                <>
                    {' '}
                    {__('en')} <ActivityValue field={change.field} raw={change.to} text={to} />
                </>
            )}
            {from !== null && to === null && (
                <>
                    {' '}
                    ({__('antes')} <ActivityValue field={change.field} raw={change.from} text={from} old />)
                </>
            )}
            {time !== null && (
                <time
                    dateTime={time}
                    title={exact}
                    className="imcrm-whitespace-nowrap imcrm-text-muted-foreground"
                >
                    {' · '}
                    {relativeTime(time)}
                </time>
            )}
            {restorable && change.field !== undefined && (
                <>
                    {' '}
                    <RestorePreviousButton listId={listId} recordId={recordId} field={change.field} value={change.from} />
                </>
            )}
        </p>
    );
}

/**
 * El valor: los de select/multi_select van como CHIP con el color de la
 * opción (el mismo que se ve en la tabla), el resto como texto resaltado.
 * El valor anterior se atenúa para que la lectura sea "de X a Y".
 */
export function ActivityValue({
    field,
    raw,
    text,
    old,
}: {
    field: FieldEntity | undefined;
    raw: unknown;
    text: string;
    old?: boolean;
}): JSX.Element {
    if (field !== undefined && (field.type === 'select' || field.type === 'multi_select')) {
        const values = Array.isArray(raw) ? raw : [raw];
        return (
            <span className="imcrm-inline-flex imcrm-flex-wrap imcrm-gap-1 imcrm-align-middle">
                {values.map((v, i) => (
                    <OptionPill
                        key={i}
                        field={field}
                        value={v}
                        label={formatActivityValue(field, v) ?? String(v)}
                        old={old}
                    />
                ))}
            </span>
        );
    }
    if (field !== undefined && field.type === 'team') {
        const ids = teamIdsOf(raw);
        if (ids.length > 0) return <TeamValues ids={ids} old={old} />;
    }
    if (field !== undefined && field.type === 'user') {
        const ids = (Array.isArray(raw) ? raw : [raw]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
        if (ids.length > 0) {
            return (
                <span className="imcrm-inline-flex imcrm-flex-wrap imcrm-gap-1 imcrm-align-middle">
                    {ids.map((id) => (
                        <UserValue key={id} id={id} old={old} />
                    ))}
                </span>
            );
        }
    }
    return <ValueText text={text} old={old} />;
}

function TeamValues({ ids, old }: { ids: number[]; old?: boolean }): JSX.Element {
    const { map: teams, loaded } = useTeamDirectory();
    return (
        <span className={cn('imcrm-inline-flex imcrm-flex-wrap imcrm-gap-1 imcrm-align-middle', old && 'imcrm-line-through imcrm-opacity-70')}>
            {ids.map((id) => (
                <TeamChip key={id} id={id} known={loaded} team={teams.get(id)} />
            ))}
        </span>
    );
}

function OptionPill({
    field,
    value,
    label,
    old,
}: {
    field: FieldEntity;
    value: unknown;
    label: string;
    old?: boolean;
}): JSX.Element {
    const opts = (field.config as { options?: Array<{ value?: string; color?: string }> }).options;
    const color = Array.isArray(opts)
        ? (opts.find((o) => String(o.value) === String(value))?.color as OptionColor | undefined)
        : undefined;
    const style = chipSoftStyle(color);
    return (
        <span
            className={cn(
                'imcrm-inline-flex imcrm-max-w-[220px] imcrm-items-center imcrm-overflow-hidden imcrm-rounded imcrm-border imcrm-px-1.5 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-leading-tight imcrm-whitespace-nowrap',
                old && 'imcrm-opacity-60',
            )}
            style={style ?? {
                backgroundColor: 'hsl(var(--imcrm-muted))',
                borderColor: 'hsl(var(--imcrm-border))',
                color: 'hsl(var(--imcrm-foreground))',
            }}
        >
            <span className="imcrm-min-w-0 imcrm-truncate">{label}</span>
        </span>
    );
}

/** Avatar de iniciales (el sistema lleva su propio icono). */
function Initials({ name, system, agent = false }: { name: string; system: boolean; agent?: boolean }): JSX.Element {
    const initials = name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w.charAt(0).toUpperCase())
        .join('');
    return (
        <span
            aria-hidden
            className="imcrm-mt-0.5 imcrm-flex imcrm-h-6 imcrm-w-6 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-muted imcrm-text-[10px] imcrm-font-semibold imcrm-text-foreground/70 imcrm-ring-1 imcrm-ring-border"
        >
            {agent ? <Bot className="imcrm-h-3 imcrm-w-3" /> : system ? <Activity className="imcrm-h-3 imcrm-w-3" /> : initials}
        </span>
    );
}

function ValueText({ text, old }: { text: string; old?: boolean }): JSX.Element {
    return (
        <span
            className={cn(
                'imcrm-rounded imcrm-bg-muted imcrm-px-1 imcrm-py-0.5 imcrm-text-[12px]',
                old ? 'imcrm-text-muted-foreground imcrm-line-through' : 'imcrm-text-foreground',
            )}
        >
            {text}
        </span>
    );
}

/** Un campo persona se lee por NOMBRE (el log guarda el id). */
function UserValue({ id, old }: { id: number; old?: boolean }): JSX.Element {
    const user = useWpUser(id);
    const name = user.data?.display_name ?? sprintf(__('Usuario #%d'), id);
    return <ValueText text={name} old={old} />;
}
