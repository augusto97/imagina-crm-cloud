import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSignature } from 'lucide-react';
import {
    PROPOSAL_SAVE_FIELD_TYPES,
    PROPOSAL_SAVE_KEYS,
    type ProposalActionKind,
    type ProposalSaveKey,
    type ProposalTemplateOption,
} from '@imagina-base/shared';

import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useCreateField } from '@/hooks/useFields';
import { api } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';
import type { ActionSpec } from '@/types/automation';

/**
 * v0.1.512 (ADR-S120) — Imagina Proposals en el editor de automatizaciones:
 * la plantilla se ELIGE de las que ve el usuario conectado, y la propuesta
 * creada o enviada se guarda en campos del registro (como el enlace de una
 * reunión). Las claves de «guardar» van en la config del paso, al lado de
 * `values` (no se mandan a Proposals).
 */

export function ProposalTemplatePicker({
    connectionId,
    value,
    onChange,
}: {
    connectionId: number;
    value: string;
    onChange: (next: string) => void;
}): JSX.Element {
    const q = useQuery({
        queryKey: ['proposal-templates', connectionId],
        queryFn: async () => (await api.get<ProposalTemplateOption[]>(`/connections/${connectionId}/proposals/templates`)).data ?? [],
        retry: false,
        staleTime: 5 * 60_000,
    });
    const templates = q.data ?? [];
    const chosen = templates.find((t) => String(t.id) === value);
    const known = chosen !== undefined;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1" data-testid="imcrm-proposal-template-picker">
            <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={q.isLoading}>
                <option value="">{q.isLoading ? __('Cargando plantillas…') : __('(elige una plantilla)')}</option>
                {templates.map((t) => (
                    <option key={t.id} value={String(t.id)}>
                        {t.name}
                        {t.currencies.length > 0 ? ` · ${t.currencies.join(', ')}` : ''}
                    </option>
                ))}
                {value !== '' && !known && !q.isLoading && (
                    <option value={value}>
                        {sprintf(
                            /* translators: %s: template id */
                            __('Plantilla #%s (ya no está o es de otra conexión)'),
                            value,
                        )}
                    </option>
                )}
            </Select>
            {q.isError && (
                <p className="imcrm-text-[11px] imcrm-text-destructive">
                    {q.error instanceof Error ? q.error.message : __('No pudimos leer las plantillas de Imagina Proposals.')}
                </p>
            )}
            {chosen && chosen.placeholder_count > 0 && (
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground" data-testid="imcrm-proposal-template-placeholders">
                    {sprintf(
                        /* translators: %d: number of placeholders */
                        __('Esta plantilla tiene %d textos «[…]» por completar: la propuesta queda en borrador para terminarla en Imagina Proposals antes de enviarla.'),
                        chosen.placeholder_count,
                    )}
                </p>
            )}
            {!q.isLoading && !q.isError && templates.length === 0 && (
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('El usuario conectado no ve ninguna plantilla: crea una en Imagina Proposals.')}
                </p>
            )}
        </div>
    );
}

const CREATE_VALUE = '__create__';

const LABELS: Record<ProposalSaveKey, { title: string; newLabel: string; newType: 'url' | 'text' }> = {
    save_proposal_id: { title: 'ID de la propuesta', newLabel: 'ID de la propuesta', newType: 'text' },
    save_proposal_number: { title: 'Número', newLabel: 'Número de propuesta', newType: 'text' },
    save_proposal_link: { title: 'Enlace para el cliente', newLabel: 'Enlace de la propuesta', newType: 'url' },
    save_proposal_status: { title: 'Estado', newLabel: 'Estado de la propuesta', newType: 'text' },
};

export function ProposalSaveFields({
    kind,
    spec,
    onChange,
    fields,
    listId,
}: {
    kind: ProposalActionKind;
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
    listId: number | null | undefined;
}): JSX.Element {
    const createField = useCreateField(listId ?? 0);
    const [creating, setCreating] = useState<ProposalSaveKey | null>(null);
    const [error, setError] = useState<string | null>(null);
    // Al enviar, el id y el número ya se guardaron al crearla: se ofrecen el enlace y el estado.
    const keys: readonly ProposalSaveKey[] = kind === 'send' ? ['save_proposal_link', 'save_proposal_status'] : PROPOSAL_SAVE_KEYS;

    const setKey = (key: ProposalSaveKey, slug: string): void => {
        const config = { ...spec.config };
        if (slug === '') delete config[key];
        else config[key] = slug;
        onChange({ ...spec, config });
    };

    const create = async (key: ProposalSaveKey): Promise<void> => {
        if (!listId) return;
        setCreating(key);
        setError(null);
        try {
            const field = await createField.mutateAsync({ label: __(LABELS[key].newLabel), type: LABELS[key].newType });
            setKey(key, field.slug);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setCreating(null);
        }
    };

    return (
        <div
            className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3"
            data-testid="imcrm-proposal-save-fields"
        >
            <p className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-sm imcrm-font-medium">
                <FileSignature className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                {__('Guardar en el registro')}
            </p>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {kind === 'create'
                    ? __('Guarda el id para enviarla después desde otra automatización. En un paso siguiente tienes {{propuesta.id}}, {{propuesta.numero}}, {{propuesta.enlace}} (para el cliente) y {{propuesta.editar}} (para abrirla en Imagina Proposals).')
                    : __('Al enviarla se actualizan el enlace y el estado. En un paso siguiente (un WhatsApp, por ejemplo) el enlace es {{propuesta.enlace}}.')}
            </p>
            <div className="imcrm-grid imcrm-gap-2 sm:imcrm-grid-cols-2">
                {keys.map((key) => {
                    const allowed = PROPOSAL_SAVE_FIELD_TYPES[key];
                    const options = fields.filter((f) => allowed.includes(f.type));
                    const value = typeof spec.config[key] === 'string' ? (spec.config[key] as string) : '';
                    const missing = value !== '' && !options.some((f) => f.slug === value);
                    return (
                        <div key={key} className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                            <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__(LABELS[key].title)}</Label>
                            <Select
                                value={value}
                                disabled={creating !== null}
                                onChange={(e) => {
                                    const next = e.target.value;
                                    if (next === CREATE_VALUE) void create(key);
                                    else setKey(key, next);
                                }}
                                data-testid={`imcrm-proposal-${key}`}
                            >
                                <option value="">{__('(no guardar)')}</option>
                                {missing && (
                                    <option value={value}>
                                        {sprintf(
                                            /* translators: %s: field slug */
                                            __('«%s» (ya no sirve para esto)'),
                                            value,
                                        )}
                                    </option>
                                )}
                                {options.map((f) => (
                                    <option key={f.id} value={f.slug}>
                                        {f.label}
                                    </option>
                                ))}
                                {listId && (
                                    <option value={CREATE_VALUE}>
                                        {sprintf(
                                            /* translators: %s: new field label */
                                            __('+ Crear el campo «%s»'),
                                            __(LABELS[key].newLabel),
                                        )}
                                    </option>
                                )}
                            </Select>
                            {creating === key && <p className="imcrm-text-[11px] imcrm-text-muted-foreground">{__('Creando el campo…')}</p>}
                        </div>
                    );
                })}
            </div>
            {error && <p className="imcrm-text-xs imcrm-text-destructive">{error}</p>}
        </div>
    );
}
