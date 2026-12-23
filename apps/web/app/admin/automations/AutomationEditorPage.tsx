import { useMemo } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';

import { LoadError } from '@/components/LoadError';
import { loadFailed } from '@/lib/queryState';
import { Button } from '@/components/ui/button';
import { useActionCatalog, useAutomations, useTriggerCatalog } from '@/hooks/useAutomations';
import { useFields } from '@/hooks/useFields';
import { useList, useLists } from '@/hooks/useLists';
import { __, sprintf } from '@/lib/i18n';
import type { AutomationEntity } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { AutomationStudio } from './AutomationStudio';
import { EMPTY_AUTOMATION_STATE, type AutomationFormState } from './config-editors';

/**
 * El editor de automatizaciones, a pantalla completa (v0.1.522, ADR-S126):
 * aquí se carga lo que hace falta y `AutomationStudio` hace el resto.
 *
 *  - `/lists/:listSlug/automations/new`           → crear
 *  - `/lists/:listSlug/automations/:automationId` → editar
 */
export function AutomationEditorPage(): JSX.Element {
    const { listSlug, automationId } = useParams<{
        listSlug: string;
        automationId: string;
    }>();
    // v0.1.161 — "Automatizar" desde el menú de una columna llega con el
    // campo YA elegido: abrir el editor vacío con el trigger por defecto no
    // le servía a nadie (reporte del usuario). `?action=update_field&field=`
    // arma la acción con ese campo, como el "Establecer campo personalizado"
    // de ClickUp.
    const [searchParams] = useSearchParams();
    // v0.1.167 — una receta de la galería llega YA armada por el state de la
    // navegación (los roles ya mapeados a los slugs de esta lista): el
    // editor arranca con ella y la persona la revisa antes de guardar.
    const location = useLocation();
    const statePreset = (location.state as { preset?: AutomationFormState } | null)?.preset ?? null;
    const isNew = automationId === undefined;
    const editId = isNew ? undefined : Number(automationId);

    const list = useList(listSlug);
    const listId = list.data?.id;
    const automations = useAutomations(listId);
    const triggers = useTriggerCatalog();
    const actionsCatalog = useActionCatalog();
    const fields = useFields(listId);
    const lists = useLists();

    const editing: AutomationEntity | undefined = useMemo(
        () => (editId !== undefined ? automations.data?.find((a) => a.id === editId) : undefined),
        [automations.data, editId],
    );

    // `fields` entra en la espera a propósito: `presetFromQuery` resuelve el
    // campo de la URL contra el catálogo, y el estado inicial del editor se
    // fija UNA vez (useState + key) — montar con los campos a medio cargar
    // dejaría la automatización vacía para siempre.
    if (
        list.isLoading
        || (editId !== undefined && automations.isLoading)
        || triggers.isLoading
        || actionsCatalog.isLoading
        || fields.isLoading
    ) {
        return <EditorSkeleton />;
    }

    if (!list.data) {
        return <LoadError query={list} title={__('No se pudo cargar la lista')} goneTitle={__('Lista no encontrada')} back={{ to: '/lists', label: __('Volver a Listas') }} />;
    }

    if (editId !== undefined && automations.data !== undefined && editing === undefined) {
        return (
            <NotFoundNote
                text={__('Automatización no encontrada.')}
                backTo={`/lists/${list.data.slug}/automations`}
            />
        );
    }

    // v0.1.525 — abrir el editor sin sus campos o su catálogo mostraba los pasos
    // vacíos, y guardar así los habría borrado.
    const missing = [fields, triggers, actionsCatalog].find((q) => loadFailed(q));
    if (missing) {
        return <LoadError query={missing} title={__('No se pudo cargar la automatización')} back={{ to: `/lists/${list.data.slug}/automations`, label: __('Volver a automatizaciones') }} />;
    }

    if (automations.isError && editing === undefined) {
        return <LoadError query={automations} title={__('No se pudo cargar la automatización')} back={{ to: `/lists/${list.data.slug}/automations`, label: __('Volver a automatizaciones') }} />;
    }

    if (editId !== undefined && editing === undefined) {
        return <EditorSkeleton />;
    }

    return (
        <AutomationStudio
            key={editing?.id ?? 'new'}
            list={list.data}
            editing={editing ?? null}
            triggers={triggers.data ?? []}
            catalog={actionsCatalog.data ?? []}
            fields={fields.data ?? []}
            lists={lists.data ?? []}
            preset={
                isNew
                    ? statePreset ?? presetFromQuery(searchParams, fields.data ?? [])
                    : null
            }
        />
    );
}

/**
 * Estado inicial derivado de la URL, para las entradas "desde el contexto"
 * (hoy: el menú de una columna). Sin parámetros devuelve `null` y el editor
 * arranca como siempre.
 */
function presetFromQuery(
    params: URLSearchParams,
    fields: FieldEntity[],
): AutomationFormState | null {
    // Campo «Botón» — «Automatizar» desde su columna o su editor: el
    // disparador «Al presionar el botón» ya apuntado a ese botón.
    if (params.get('trigger') === 'button_pressed') {
        const buttonId = Number(params.get('button') ?? '');
        const button = fields.find((f) => f.id === buttonId && f.type === 'button');
        return {
            ...EMPTY_AUTOMATION_STATE,
            name: button
                ? sprintf(
                      /* translators: %s: nombre del botón */
                      __('Al presionar «%s»'),
                      button.label,
                  )
                : __('Al presionar el botón'),
            triggerType: 'button_pressed',
            triggerConfig: button ? { button_field_id: button.id } : {},
        };
    }
    if (params.get('action') !== 'update_field') return null;
    const fieldId = Number(params.get('field') ?? '');
    const field = fields.find((f) => f.id === fieldId);
    if (!field) return null;
    return {
        ...EMPTY_AUTOMATION_STATE,
        name: sprintf(
            /* translators: %s: nombre del campo */
            __('Establecer «%s»'),
            field.label,
        ),
        actions: [{ type: 'update_field', config: { values: { [field.slug]: '' } } }],
    };
}

/** Mientras carga: la misma forma del editor, para que no salte al llegar. */
function EditorSkeleton(): JSX.Element {
    return (
        <div className="imcrm-fixed imcrm-inset-0 imcrm-z-40 imcrm-flex imcrm-flex-col imcrm-bg-background" role="status" aria-label={__('Cargando la automatización…')}>
            <div className="imcrm-flex imcrm-h-14 imcrm-shrink-0 imcrm-items-center imcrm-gap-3 imcrm-border-0 imcrm-border-b imcrm-border-solid imcrm-border-border imcrm-bg-card imcrm-px-4">
                <div className="imcrm-h-8 imcrm-w-8 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted" />
                <div className="imcrm-h-5 imcrm-w-52 imcrm-animate-pulse imcrm-rounded imcrm-bg-muted" />
            </div>
            <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-items-center imcrm-gap-10 imcrm-pt-10">
                {[0, 1, 2].map((i) => (
                    <div key={i} className="imcrm-h-24 imcrm-w-[min(328px,85vw)] imcrm-animate-pulse imcrm-rounded-2xl imcrm-bg-muted/60" />
                ))}
            </div>
        </div>
    );
}

function NotFoundNote({ text, backTo }: { text: string; backTo: string }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-items-start imcrm-gap-3">
            <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-4 imcrm-text-sm imcrm-text-destructive">
                {text}
            </div>
            <Button asChild variant="outline" size="sm">
                <Link to={backTo}>{__('Volver')}</Link>
            </Button>
        </div>
    );
}
