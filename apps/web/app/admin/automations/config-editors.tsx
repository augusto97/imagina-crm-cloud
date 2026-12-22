import { createContext, useContext, useMemo, useState } from 'react';
import { DERIVED_FIELD_TYPES } from '@/lib/fieldTypeCatalog';
import { ChevronRight, Play, Plus, Repeat, Send, Trash2 } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import { IntegrationLogo } from '@/cloud/components/IntegrationLogo';

import { BulkEditActionConfig } from './BulkEditActionConfig';
import { CommentTriggerConfig, FindRecordsConfig, UpsertRecordConfig } from './RecordActionsConfig';
import { AssignRoundRobinConfig, CopyRecordConfig, FileAddedTriggerConfig, NotifyInAppConfig, RecordMatchesTriggerConfig } from './ExtraAutomationParts';
import { WhatsappActionConfig, WhatsappTriggerConfig } from './WhatsappActionConfig';
import { WhatsEventTriggerConfig } from './WhatsEventTriggerConfig';
import { SmsActionConfig } from './SmsActionConfig';
import { TeamsChannelField, TeamsChatStatus } from './TeamsChannelField';
import { ProposalSaveFields, ProposalTemplatePicker, ProposalTriggerConfig } from './ProposalActionExtras';
import { SubscriptionPlanPicker, SubscriptionTriggerConfig } from './SubscriptionAutomationParts';
import { RequestSignatureConfig, SignatureTriggerConfig } from './SignatureAutomationParts';
import { SubscriptionFieldsEditor } from '@/cloud/components/subscriptions/SubscriptionFieldsEditor';
import { MergeTagInput } from './MergeTagInput';
import { ConditionEditor, type ConditionRule } from './ConditionEditor';
import { FilterOptionPicker } from '../records/FilterOptionPicker';
import { extractFieldOptions } from '../records/fieldOptions';
import { useFields } from '@/hooks/useFields';
import { IncomingWebhookConfig } from './IncomingWebhookConfig';
import { useLists } from '@/hooks/useLists';
import { api } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import {
    BOOKING_DEFAULT_EVENTS,
    BOOKING_EVENT_LABELS,
    BOOKING_EVENTS,
    cronError,
    describeCompanyHours,
    describeWait,
    isBusinessWaitMode,
    FOR_EACH_MAX_ITEMS,
    readWaitConfig,
    RESPONSE_NAME_RE,
    SCHEDULED_EACH_MAX,
    isSmsProvider,
    readAddCommentConfig,
    scheduleParts,
    scheduleTimeZone,
    timeZoneLabel,
    WAIT_MODES,
    WAIT_UNITS,
    waitConfigProblem,
    type BookingEvent,
    type WaitMode,
    type Connection,
    type ConnectorParam,
} from '@imagina-base/shared';
import { FilterGroupView } from '@/admin/records/FilterGroupView';
import { emptyTree } from '@/admin/records/filterTree';
import { useRelationPaths } from '@/hooks/useRelationPaths';
import type { FilterTree } from '@/types/record';
import { TimeZoneSelect } from '@/components/TimeZoneSelect';
import { browserTimeZone, getTenantFormat, getTenantTimeZone } from '@/lib/tenantFormat';
import { useCompanyHours } from '@/hooks/useCompanyHours';
import type {
    ActionMeta,
    ActionSpec,
    AutomationEntity,
    TriggerConfig,
} from '@/types/automation';
import type { FieldEntity } from '@/types/field';
import { meetingActionKind, proposalActionKind, readWebhookRecordConfig, teamIdsOf, writeWebhookRecordConfig, type WebhookTestResult } from '@imagina-base/shared';
import { MeetingSaveFields, MeetingScopeNotice } from './MeetingActionExtras';
import { TeamPicker } from '@/components/fields/TeamPicker';
import { ActionTypeSelect } from './ActionTypeSelect';
import { AskAgentConfig } from '@/admin/agents/AskAgentConfig';
import { SendEmailConfig } from './email/SendEmailConfig';
import { GeneratePdfConfig } from '../documents/GeneratePdfConfig';
import { useForms } from '../forms/useForms';
import { CollectionFieldsEditor } from '@/cloud/components/payments/CollectionFieldsEditor';
import { useBookingPages } from '../booking/useBookingPages';
import { EmailReceivedTriggerConfig, ReplyEmailActionConfig, SlaAlertTriggerConfig, cleanHelpdeskTriggerConfig } from '../helpdesk/helpdeskAutomation';
import { useRecordTemplates } from '@/hooks/useRecordTemplates';
import { ActionTypeMenu } from './ActionTypeMenu';
import { excludedActionsAt, type SeqPath } from './actionsTree';
import { AskAiConfig, OnErrorEditor, SwitchConfig } from './FlowControlParts';
import { LoopItemProvider, StepScope, useAutomationFlow, useLoopItem, useRememberSample, useStepPath } from './flowContext';
import {
    ApprovalTriggerConfig,
    RequestApprovalConfig,
    WaitApprovalConfig,
    actionsUseApprovals,
    approvalResultConditionField,
} from '@/admin/approvals/approvalAutomation';

/**
 * Editores de configuración del módulo de automatizaciones, compartidos
 * entre el editor de página completa (`AutomationEditorPage`) y los
 * sub-editores anidados (ramas de `if_else`). Antes vivían dentro del
 * modal `AutomationDialog` (eliminado en v0.1.90).
 */

/**
 * Context para exponer el `listId` actual a componentes profundos
 * del editor (FilterRow, FieldValueInput, etc.) sin prop-drilling.
 * Lo setea la página del editor al montar y lo consume cualquier
 * `<AutocompleteInput>` que necesite resolver valores distintos
 * desde el endpoint del backend.
 */
export const AutomationEditorListContext = createContext<number | undefined>(undefined);

export function useAutomationListId(): number | undefined {
    return useContext(AutomationEditorListContext);
}

// v0.1.111 — id de la automatización que se está editando (vive en
// `flowContext.tsx` desde v0.1.399: también lo usan las condiciones).
export { AutomationEditorAutomationContext } from './flowContext';

export interface AutomationFormState {
    name: string;
    description: string;
    triggerType: string;
    triggerConfig: TriggerConfig;
    actions: ActionSpec[];
    isActive: boolean;
}

export const EMPTY_AUTOMATION_STATE: AutomationFormState = {
    name: '',
    description: '',
    triggerType: 'record_created',
    triggerConfig: {},
    actions: [],
    isActive: true,
};

export function fromAutomation(a: AutomationEntity): AutomationFormState {
    return {
        name: a.name,
        description: a.description ?? '',
        triggerType: a.trigger_type,
        triggerConfig: { ...a.trigger_config },
        // OJO: conservar `condition` — reconstruir la acción solo con
        // {type, config} hacía que al REABRIR el editor la condición por
        // acción desapareciera (y un re-guardado la borraba de la DB en
        // silencio).
        // v0.1.460 — y `on_error` («Si este paso falla»), por la misma razón:
        // sin esto, reabrir el editor lo perdía y guardar lo borraba.
        // v0.1.522 — el paso se copia ENTERO (la nota y «apagado» se perdían
        // igual): lo nuevo que traiga un paso ya no depende de esta lista.
        actions: a.actions.map(({ condition, on_error, ...s }) => ({
            ...s,
            config: { ...s.config },
            ...(condition !== undefined && condition !== null ? { condition } : {}),
            ...(on_error !== undefined && on_error !== null ? { on_error } : {}),
        })),
        isActive: a.is_active,
    };
}

export function cleanTriggerConfig(c: TriggerConfig): TriggerConfig {
    const out: TriggerConfig = {};
    if (c.field_filters && typeof c.field_filters === 'object') {
        const ff = c.field_filters as Record<string, unknown>;
        if (Object.keys(ff).length > 0) out.field_filters = ff;
    }
    if (Array.isArray(c.changed_fields) && c.changed_fields.length > 0) {
        out.changed_fields = c.changed_fields;
    }
    // field_changed
    if (typeof c.field === 'string' && c.field !== '') out.field = c.field;
    if (c.from_value !== undefined && c.from_value !== null && c.from_value !== '') {
        out.from_value = c.from_value;
    }
    if (c.to_value !== undefined && c.to_value !== null && c.to_value !== '') {
        out.to_value = c.to_value;
    }
    // scheduled (v0.1.221: además hora, día, zona horaria y un cron avanzado)
    if (typeof c.frequency === 'string' && c.frequency !== '') out.frequency = c.frequency;
    for (const k of ['hour', 'minute', 'weekday', 'day'] as const) if (typeof c[k] === 'number') out[k] = c[k];
    if (typeof c.tz === 'string' && c.tz !== '') out.tz = c.tz;
    if (typeof c.cron === 'string' && c.cron.trim() !== '') out.cron = c.cron.trim();
    // due_date_reached
    if (typeof c.due_field === 'string' && c.due_field !== '') out.due_field = c.due_field;
    if (typeof c.offset_minutes === 'number') out.offset_minutes = c.offset_minutes;
    // Fechas anteriores al alta de la automatización: por defecto NO disparan.
    if (c.include_past === true) out.include_past = true;
    // incoming_webhook: CONSERVAR el token — si se pierde en un guardado, el
    // backend rota la URL y los sistemas externos quedan apuntando a un 404.
    // (Regenerar = mandar el config SIN token a propósito.)
    if (typeof c.webhook_token === 'string' && c.webhook_token !== '') out.webhook_token = c.webhook_token;
    // v0.1.399 — qué hace el webhook con el registro (modo, búsqueda, clave).
    // Sin esto, guardar desde el editor lo dejaba en «Nada».
    if (typeof c.record_mode === 'string' && c.record_mode !== '') Object.assign(out, writeWebhookRecordConfig(readWebhookRecordConfig(c)));
    // form_submitted (v0.1.275): sólo un formulario; sin él, cualquiera.
    if (typeof c.form_id === 'number' && c.form_id > 0) out.form_id = c.form_id;
    // v0.1.386 — «sólo si la página contiene…» / «y no contiene…».
    if (typeof c.page_contains === 'string' && c.page_contains.trim() !== '') out.page_contains = c.page_contains.trim().slice(0, 500);
    if (typeof c.page_excludes === 'string' && c.page_excludes.trim() !== '') out.page_excludes = c.page_excludes.trim().slice(0, 500);
    // D5 — booking_event: una página de agenda (sin ella, cualquiera) y qué eventos.
    if (typeof c.booking_page_id === 'number' && c.booking_page_id > 0) out.booking_page_id = c.booking_page_id;
    if (Array.isArray(c.events) && c.events.length > 0) out.events = c.events;
    // A9 — checklist_completed: cualquiera (default), uno por nombre o todos.
    if (c.checklist_mode === 'named' || c.checklist_mode === 'all') out.checklist_mode = c.checklist_mode;
    if (typeof c.checklist_name === 'string' && c.checklist_name.trim() !== '') out.checklist_name = c.checklist_name.trim();
    // button_pressed: sólo un botón; sin él, cualquier botón de la lista.
    if (typeof c.button_field_id === 'number' && c.button_field_id > 0) out.button_field_id = c.button_field_id;
    // C5 — approval_resolved: un flujo (sin él, cualquiera) y los resultados.
    if (typeof c.approval_flow_id === 'number' && c.approval_flow_id > 0) out.approval_flow_id = c.approval_flow_id;
    if (Array.isArray(c.results) && c.results.length > 0) out.results = c.results;
    // v0.1.288 — programado «para cada registro que cumpla…».
    if (c.for_each_record === true) {
        out.for_each_record = true;
        if (c.records_filter && typeof c.records_filter === 'object') out.records_filter = c.records_filter;
    }
    // v0.1.367 — subscription_event: qué eventos y qué planes (vacío = todos).
    if (Array.isArray(c.subscription_events) && c.subscription_events.length > 0) out.subscription_events = c.subscription_events;
    if (Array.isArray(c.plan_ids) && c.plan_ids.length > 0) out.plan_ids = c.plan_ids;
    // D2/E5 — email_received (qué correos) y sla_alert (qué alertas y objetivos).
    cleanHelpdeskTriggerConfig(c, out);
    // D3 — el número de WhatsApp del disparador. Antes de v0.1.402 se perdía al
    // guardar: la automatización quedaba escuchando cualquier número.
    if (typeof c.connection_id === 'number' && c.connection_id > 0) out.connection_id = c.connection_id;
    // v0.1.402 — «Cuando pasa algo en Whats»: el evento, sus sub-opciones, el campo del teléfono y qué hacer si no está.
    if (typeof c.whats_event === 'string' && c.whats_event !== '') out.whats_event = c.whats_event;
    // v0.1.513 — «Cuando pasa algo en Proposals»: qué avisos, el campo con el id y dónde dejar el estado.
    if (Array.isArray(c.proposal_events) && (c.proposal_events as unknown[]).length > 0) out.proposal_events = c.proposal_events;
    if (typeof c.match_field === 'string' && c.match_field !== '') out.match_field = c.match_field;
    if (typeof c.status_field === 'string' && c.status_field !== '') out.status_field = c.status_field;
    for (const k of ['statuses', 'conversation_events', 'form_events'] as const) {
        if (Array.isArray(c[k]) && (c[k] as unknown[]).length > 0) out[k] = c[k];
    }
    if (typeof c.phone_field_id === 'number' && c.phone_field_id > 0) out.phone_field_id = c.phone_field_id;
    if (c.if_missing === 'create' || c.if_missing === 'skip') out.if_missing = c.if_missing;
    // v0.1.444 — «Cuando se agrega un comentario»: quién, qué tipo, hilos y palabras.
    for (const k of ['comment_from', 'comment_visibility', 'comment_replies'] as const) {
        if (typeof c[k] === 'string' && c[k] !== '' && c[k] !== 'any') out[k] = c[k];
    }
    if (typeof c.comment_contains === 'string' && c.comment_contains.trim() !== '') out.comment_contains = c.comment_contains.trim().slice(0, 300);
    // v0.1.447 — «Cuando cambia una firma»: qué eventos y qué plantillas (vacío = todos).
    if (Array.isArray(c.signature_events) && c.signature_events.length > 0) out.signature_events = c.signature_events;
    if (Array.isArray(c.signature_template_ids) && c.signature_template_ids.length > 0) out.signature_template_ids = c.signature_template_ids;
    // v0.1.455 — «Cuando un registro empieza a cumplir una condición»: el árbol y si cuenta al crear.
    if (c.match_filter && typeof c.match_filter === 'object' && !Array.isArray(c.match_filter)) out.match_filter = c.match_filter;
    if (c.match_on_create === false) out.match_on_create = false;
    // v0.1.455 — «Cuando se sube un archivo»: el campo (sin él, cualquiera) y el tipo.
    if (typeof c.file_field_id === 'number' && c.file_field_id > 0) out.file_field_id = c.file_field_id;
    if (c.file_kind === 'image' || c.file_kind === 'pdf') out.file_kind = c.file_kind;
    return out;
}

/**
 * Explicación en lenguaje humano de cada trigger — visible en el
 * editor para que un usuario con conocimientos básicos entienda qué
 * hace cada uno sin leer documentación.
 */
export function helpForTrigger(triggerType: string): string {
    switch (triggerType) {
        case 'record_created':
            return __('Se ejecuta cada vez que se crea un nuevo registro en esta lista. Útil para asignaciones automáticas, notificaciones de bienvenida, etc.');
        case 'record_updated':
            return __('Se ejecuta cada vez que se modifica un registro de esta lista. Si configuras "Disparar solo si cambian estos campos", solo dispara cuando alguno de los campos elegidos efectivamente cambió.');
        case 'field_changed':
            return __('Se ejecuta cuando un campo específico cambia, opcionalmente de un valor a otro. Ejemplo: «cuando el estado pasa de Prospecto a Ganado».');
        case 'scheduled':
            return __('Corre en el horario que elijas. Sin registro en particular es ideal para «Editar en lote» (subir precios cada semana, marcar vencidas cada noche) o un correo de resumen; con «Ejecutar una vez por cada registro que cumpla…» corre las acciones para cada registro del filtro (recordatorios, seguimientos).');
        case 'due_date_reached':
            return __('Se ejecuta cuando llega (o se acerca / pasa) la fecha de un campo del registro. Ejemplo: «20 días después del vencimiento» para recordatorios de pago. Si la fecha se cambia, vuelve a dispararse para la fecha nueva.');
        case 'form_submitted':
            return __('Se ejecuta cuando alguien envía un formulario público de esta lista: el registro ya está creado con sus respuestas, así que puedes avisarle al equipo, contestarle a quien lo llenó o completar campos. Puedes elegir un formulario y filtrar por la página desde donde se envió. Variables: {{formulario.nombre}}, {{formulario.pagina}} y {{formulario.llego_desde}}.');
        case 'button_pressed':
            return __('Se ejecuta cuando alguien presiona un campo «Botón» de un registro de esta lista (en la tabla, la ficha o el portal, si el botón lo permite). Sirve para tareas que se hacen a pedido: enviar una cotización, avisar al equipo, crear la factura. Puedes usar {{boton.nombre}} y {{boton.persona}}.');
        case 'approval_resolved':
            return __('Se ejecuta cuando una solicitud de aprobación de esta lista se resuelve: alguien la aprueba (en el último paso), la rechaza, la devuelve para corregir o la cancela. Puedes usar {{aprobacion.resultado}}, {{aprobacion.flujo}}, {{aprobacion.motivo}} y {{aprobacion.decidio}}.');
        case 'checklist_completed':
            return __('Se ejecuta cuando alguien marca el último ítem pendiente de un checklist de un registro de esta lista. Puede ser cualquier checklist, uno con un nombre en particular («Documentación») o recién cuando el registro tiene TODOS sus checklists completos. Puedes usar {{checklist.nombre}}.');
        case 'booking_event':
            return __('Se ejecuta cuando un cliente agenda una cita en una página de agenda de esta lista, cuando la cambia o la cancela desde el enlace de su correo, o cuando el equipo la mueve o la cancela en la app. El registro es la cita. Puedes usar {{cita.servicio}}, {{cita.inicio}}, {{cita.persona}}, {{cita.enlace_reprogramar}} y {{cita.enlace_cancelar}}.');
        case 'email_received':
            return __('Se ejecuta cuando llega un correo al buzón de soporte de esta lista: un ticket nuevo (el registro ya está creado con el asunto, el remitente y el texto) o la respuesta del cliente a un ticket abierto. Puedes usar {{correo.de}}, {{correo.nombre}}, {{correo.asunto}} y {{correo.texto}}.');
        case 'sla_alert':
            return __('Se ejecuta cuando el SLA de un ticket de esta lista queda en riesgo (pasó el porcentaje de aviso) o se vence, una sola vez por alerta. Sirve para escalar a otro equipo, cambiar la prioridad o avisar por WhatsApp. Puedes usar {{sla.alerta}}, {{sla.objetivo}}, {{sla.vence}} y {{sla.prioridad}}.');
        case 'subscription_event':
            return __('Se ejecuta cuando cambia una suscripción de Mercado Pago de un registro de esta lista: el cliente autorizó la tarjeta, se cobró una cuota, se rechazó un cobro (Mercado Pago lo reintenta), entró en mora, se venció (pasaron los días de gracia), se pausó o se canceló. Sirve para agradecer el pago, avisar al cliente que actualice su tarjeta o suspender el servicio. Puedes usar {{suscripcion.evento}}, {{suscripcion.estado}}, {{suscripcion.monto}}, {{suscripcion.proximo_cobro}} y {{suscripcion.motivo}}.');
        case 'payment_received':
            return __('Se ejecuta cuando un cliente paga un link de cobro (Mercado Pago o Wompi) creado desde un registro de esta lista. La app lo confirma con el proveedor antes de disparar. En las acciones puedes usar {{pago.monto_pagado}}, {{pago.metodo}}, {{pago.fecha}} y {{pago.link}}.');
        case 'proposal_event':
            return __('Se ejecuta cuando Proposals avisa que pasó algo con una propuesta: se envió, el cliente la vio, la aceptó, la firmó o la rechazó, venció o se pagó. La app busca en esta lista el registro que tiene el ID de esa propuesta (el que guardó «Crear una propuesta») y, si eliges un campo, le deja el estado nuevo. En las acciones puedes usar {{propuesta.estado_texto}}, {{propuesta.evento_texto}}, {{propuesta.numero}}, {{propuesta.enlace}}, {{propuesta.total}} y {{propuesta.motivo}} (si la rechazó).');
        case 'whats_event':
            return __('Se ejecuta cuando Whats avisa que pasó algo: cambió el estado de un mensaje que enviaste, se creó o se dio de baja un contacto, empezó, se asignó o se resolvió una conversación, calificaron la atención, hicieron clic en un enlace o enviaron un formulario de Whats. La app busca en esta lista el registro con el teléfono del contacto y, si no está, lo crea o deja la corrida cancelada (tú eliges). En las acciones puedes usar {{whatsapp.evento}}, {{whatsapp.de}}, {{whatsapp.nombre}} y lo que trae cada aviso como {{payload.x}}.');
        case 'record_matches':
            return __('Se ejecuta UNA vez cuando un registro empieza a cumplir la condición: porque alguien lo editó, porque se creó así o porque pasó el tiempo (por ejemplo, «la fecha de vencimiento ya pasó»). Mientras la siga cumpliendo no vuelve a dispararse; si deja de cumplirla y la vuelve a cumplir, sí. Al guardar, los registros que ya la cumplen no disparan.');
        case 'file_added':
            return __('Se ejecuta cuando alguien agrega un archivo a un campo de archivos del registro (desde la app, un formulario, el portal o una automatización). Puedes elegir el campo y si cuentan sólo imágenes o sólo PDF. En las acciones usa {{archivo.nombre}}, {{archivo.tipo}} y {{archivo.enlace}}.');
        case 'comment_added':
            return __('Se ejecuta cuando alguien comenta un registro de esta lista: el equipo desde la app o el cliente desde el portal o respondiendo un correo. Puedes elegir quién, si es una nota interna o visible para el cliente, si cuenta una respuesta en un hilo y que tenga ciertas palabras («urgente», «factura»). En las acciones usa {{comentario.texto}}, {{comentario.autor}} y {{comentario.de}}.');
        case 'signature_event':
            return __('Se ejecuta cuando cambia una firma electrónica de un registro de esta lista: se pidió, alguien firmó, firmaron todos, alguien no quiso firmar, venció o se anuló. Sirve para avisar al equipo, mandar el PDF firmado por WhatsApp o pasar el registro a «Firmado». Puedes usar {{firma.evento}}, {{firma.firmante}}, {{firma.siguiente}}, {{firma.enlace}}, {{firma.pdf}} y {{firma.verificar}}.');
        case 'whatsapp_message_received':
            return __('Se ejecuta cuando un contacto le escribe a tu número de WhatsApp (Whats o la cuenta oficial de Meta). La app ya lo encontró por su teléfono en la lista (o lo creó, si así está configurado) y dejó el último mensaje en su registro. En las acciones puedes usar {{whatsapp.texto}}, {{whatsapp.nombre}} y {{whatsapp.de}}. Con WAS puedes contestarle cuando quieras; con la cuenta oficial, durante 24 h con «Enviar mensaje de texto de WhatsApp».');
        default:
            return '';
    }
}

export interface TriggerConfigEditorProps {
    triggerType: string;
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
    fields: FieldEntity[];
}

/**
 * Editor del trigger_config: filtros por campo y, según el trigger,
 * su configuración específica (campos observados, frecuencia, campo
 * de fecha + offset…). Sin chrome propio — el contenedor lo pone la
 * tarjeta del flujo.
 */
export function TriggerConfigEditor({
    triggerType,
    config,
    onChange,
    fields,
}: TriggerConfigEditorProps): JSX.Element {
    const changed = Array.isArray(config.changed_fields) ? config.changed_fields : [];
    const listId = useAutomationListId();

    const updateChanged = (next: string[]): void => {
        onChange({ ...config, changed_fields: next });
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            {/* Un horario no tiene registro: su filtro es el de «para cada registro». */}
            {/* v0.1.455 — «empieza a cumplir» ES una condición: tiene su propio editor. */}
            {triggerType === 'record_matches' && <RecordMatchesTriggerConfig config={config} onChange={onChange} fields={fields} />}
            {triggerType !== 'scheduled' && triggerType !== 'record_matches' && (
                <ConditionEditor
                    value={config.field_filters as ConditionRule[] | Record<string, unknown> | undefined}
                    onChange={(next) => onChange({ ...config, field_filters: next })}
                    fields={fields}
                    addLabel={__('Añadir filtro')}
                    helperText={__('La automatización solo se dispara si el registro cumple TODAS estas condiciones.')}
                />
            )}

            {triggerType === 'record_updated' && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-border-t imcrm-border-border imcrm-pt-3">
                    <Label>{__('Disparar solo si cambian estos campos')}</Label>
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Vacío = cualquier cambio dispara la regla.')}
                    </p>
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-2">
                        {fields.map((field) => {
                            const checked = changed.includes(field.slug);
                            return (
                                <label key={field.id} className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-card imcrm-px-2 imcrm-py-1 imcrm-text-xs">
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) =>
                                            updateChanged(
                                                e.target.checked
                                                    ? [...changed, field.slug]
                                                    : changed.filter((s) => s !== field.slug),
                                            )
                                        }
                                    />
                                    {field.label}
                                </label>
                            );
                        })}
                        {fields.length === 0 && (
                            <span className="imcrm-text-xs imcrm-text-muted-foreground">
                                {__('No hay campos.')}
                            </span>
                        )}
                    </div>
                </div>
            )}

            {triggerType === 'field_changed' && (
                <FieldChangedConfig config={config} onChange={onChange} fields={fields} />
            )}

            {triggerType === 'scheduled' && (
                <ScheduledConfig config={config} onChange={onChange} fields={fields} />
            )}

            {triggerType === 'due_date_reached' && (
                <DueDateConfig config={config} onChange={onChange} fields={fields} />
            )}

            {triggerType === 'incoming_webhook' && (
                <IncomingWebhookConfig config={config} onChange={onChange} fields={fields} />
            )}

            {triggerType === 'form_submitted' && <FormSubmittedConfig config={config} onChange={onChange} />}
            {triggerType === 'booking_event' && <BookingEventConfig config={config} onChange={onChange} />}
            {triggerType === 'email_received' && <EmailReceivedTriggerConfig listId={listId} config={config} onChange={onChange} />}
            {triggerType === 'sla_alert' && <SlaAlertTriggerConfig listId={listId} config={config} onChange={onChange} />}

            {triggerType === 'button_pressed' && <ButtonPressedConfig config={config} onChange={onChange} fields={fields} />}

            {triggerType === 'approval_resolved' && <ApprovalTriggerConfigHost config={config} onChange={onChange} />}
            {triggerType === 'checklist_completed' && <ChecklistCompletedConfig config={config} onChange={onChange} />}
            {triggerType === 'comment_added' && <CommentTriggerConfig config={config} onChange={onChange} />}
            {triggerType === 'file_added' && <FileAddedTriggerConfig config={config} onChange={onChange} fields={fields} />}
            {triggerType === 'whatsapp_message_received' && <WhatsappTriggerConfig config={config} onChange={onChange} />}
            {triggerType === 'whats_event' && <WhatsEventTriggerConfig config={config} onChange={onChange} fields={fields} />}
            {triggerType === 'proposal_event' && <ProposalTriggerConfig config={config} onChange={onChange} fields={fields} />}
            {triggerType === 'subscription_event' && <SubscriptionTriggerConfig config={config} onChange={onChange} />}
            {triggerType === 'signature_event' && <SignatureTriggerConfig config={config} onChange={onChange} />}
        </div>
    );
}

/** A9 — «Cuando se completa un checklist»: cualquiera, uno por nombre o todos. */
function ChecklistCompletedConfig({ config, onChange }: { config: TriggerConfig; onChange: (next: TriggerConfig) => void }): JSX.Element {
    const listId = useAutomationListId();
    const templates = useRecordTemplates(listId, 'checklist');
    const mode = config.checklist_mode === 'named' || config.checklist_mode === 'all' ? config.checklist_mode : 'any';
    const name = typeof config.checklist_name === 'string' ? config.checklist_name : '';
    const suggestions = (templates.data ?? []).flatMap((t) => t.content.checklists.map((c) => c.name));
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-border-t imcrm-border-border imcrm-pt-3" data-testid="trigger-checklist-config">
            <Label htmlFor="trigger-checklist-mode">{__('Qué checklist')}</Label>
            <Select
                id="trigger-checklist-mode"
                value={mode}
                onChange={(e) => {
                    const next: TriggerConfig = { ...config, checklist_mode: e.target.value };
                    if (e.target.value !== 'named') delete next.checklist_name;
                    onChange(next);
                }}
            >
                <option value="any">{__('Cualquier checklist del registro')}</option>
                <option value="named">{__('Uno con un nombre en particular')}</option>
                <option value="all">{__('Cuando TODOS los checklists del registro quedan completos')}</option>
            </Select>
            {mode === 'named' && (
                <>
                    <Input
                        value={name}
                        onChange={(e) => onChange({ ...config, checklist_name: e.target.value })}
                        placeholder={__('Ej.: Documentación')}
                        list="trigger-checklist-names"
                        aria-label={__('Nombre del checklist')}
                        data-testid="trigger-checklist-name"
                    />
                    {suggestions.length > 0 && (
                        <datalist id="trigger-checklist-names">
                            {[...new Set(suggestions)].map((s) => (
                                <option key={s} value={s} />
                            ))}
                        </datalist>
                    )}
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Sin distinguir mayúsculas ni acentos.')}</p>
                </>
            )}
        </div>
    );
}

/** C5 — el disparador de aprobaciones (vive en `approvals/approvalAutomation`). */
function ApprovalTriggerConfigHost({ config, onChange }: { config: TriggerConfig; onChange: (next: TriggerConfig) => void }): JSX.Element {
    return <ApprovalTriggerConfig listId={useAutomationListId()} config={config} onChange={onChange} />;
}

/** Campo «Botón» — qué botón dispara (o cualquiera de la lista). */
function ButtonPressedConfig({
    config,
    onChange,
    fields,
}: {
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const current = typeof config.button_field_id === 'number' ? config.button_field_id : 0;
    const buttons = fields.filter((f) => f.type === 'button');
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-border-t imcrm-border-border imcrm-pt-3" data-testid="trigger-button-config">
            <Label htmlFor="trigger-button-id">{__('Botón')}</Label>
            <Select
                id="trigger-button-id"
                value={String(current)}
                onChange={(e) => {
                    const id = Number(e.target.value);
                    const next = { ...config };
                    if (id > 0) next.button_field_id = id;
                    else delete next.button_field_id;
                    onChange(next);
                }}
            >
                <option value="0">{__('Cualquier botón de esta lista')}</option>
                {buttons.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.label}
                    </option>
                ))}
                {current > 0 && !buttons.some((f) => f.id === current) && (
                    <option value={current}>{__('Botón eliminado')}</option>
                )}
            </Select>
            {buttons.length === 0 ? (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Esta lista todavía no tiene botones: agrega un campo «Botón» con la acción «Correr una automatización».')}
                </p>
            ) : (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('El botón tiene que tener la acción «Correr una automatización» para que esta corra al presionarlo.')}
                </p>
            )}
        </div>
    );
}

/** D5 — qué página de agenda y qué eventos disparan (sin elegir: cualquiera y los de siempre). */
function BookingEventConfig({ config, onChange }: { config: TriggerConfig; onChange: (next: TriggerConfig) => void }): JSX.Element {
    const listId = useAutomationListId();
    const pages = useBookingPages(listId);
    const current = typeof config.booking_page_id === 'number' ? config.booking_page_id : 0;
    const list = pages.data ?? [];
    const events = Array.isArray(config.events) ? (config.events as BookingEvent[]) : [];
    // Sin elegir = los de siempre (agendar, reprogramar, cancelar); los de la aprobación se eligen (v0.1.353).
    const chosen: readonly BookingEvent[] = events.length === 0 ? BOOKING_DEFAULT_EVENTS : events;
    const toggle = (ev: BookingEvent, on: boolean): void => {
        const nextEvents = on ? [...new Set([...chosen, ev])] : chosen.filter((x) => x !== ev);
        if (nextEvents.length === 0) return;
        const next = { ...config };
        const isDefault = nextEvents.length === BOOKING_DEFAULT_EVENTS.length && BOOKING_DEFAULT_EVENTS.every((x) => nextEvents.includes(x));
        if (isDefault) delete next.events;
        else next.events = BOOKING_EVENTS.filter((x) => nextEvents.includes(x));
        onChange(next);
    };
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-border-t imcrm-border-border imcrm-pt-3" data-testid="trigger-booking-config">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label htmlFor="trigger-booking-page">{__('Página de agenda')}</Label>
                <Select
                    id="trigger-booking-page"
                    value={String(current)}
                    onChange={(e) => {
                        const id = Number(e.target.value);
                        const next = { ...config };
                        if (id > 0) next.booking_page_id = id;
                        else delete next.booking_page_id;
                        onChange(next);
                    }}
                >
                    <option value="0">{__('Cualquier agenda de esta lista')}</option>
                    {list.map((p) => (
                        <option key={p.id} value={p.id}>
                            {p.name}
                            {p.enabled ? '' : ` (${__('sin publicar')})`}
                        </option>
                    ))}
                    {current > 0 && !list.some((p) => p.id === current) && !pages.isLoading && <option value={current}>{__('Agenda eliminada')}</option>}
                </Select>
                {!pages.isLoading && list.length === 0 && (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Esta lista todavía no tiene una agenda: créala en Ajustes de la lista → Agenda.')}</p>
                )}
            </div>
            <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <legend className="imcrm-mb-1 imcrm-text-sm imcrm-font-medium">{__('Qué la dispara')}</legend>
                {BOOKING_EVENTS.map((ev) => (
                    <label key={ev} className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                        <input type="checkbox" checked={chosen.includes(ev)} onChange={(e) => toggle(ev, e.target.checked)} data-booking-event={ev} />
                        {__(BOOKING_EVENT_LABELS[ev])}
                    </label>
                ))}
            </fieldset>
        </div>
    );
}

/** v0.1.275 — elegir qué formulario dispara (o cualquiera de la lista). */
function FormSubmittedConfig({
    config,
    onChange,
}: {
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
}): JSX.Element {
    const listId = useAutomationListId();
    const forms = useForms(listId);
    const current = typeof config.form_id === 'number' ? config.form_id : 0;
    const list = forms.data ?? [];
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-border-t imcrm-border-border imcrm-pt-3" data-testid="trigger-form-config">
            <Label htmlFor="trigger-form-id">{__('Formulario')}</Label>
            <Select
                id="trigger-form-id"
                value={String(current)}
                onChange={(e) => {
                    const id = Number(e.target.value);
                    const next = { ...config };
                    if (id > 0) next.form_id = id;
                    else delete next.form_id;
                    onChange(next);
                }}
            >
                <option value="0">{__('Cualquier formulario de esta lista')}</option>
                {list.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.name}
                        {f.enabled ? '' : ` (${__('sin publicar')})`}
                    </option>
                ))}
                {current > 0 && !list.some((f) => f.id === current) && !forms.isLoading && (
                    <option value={current}>{__('Formulario eliminado')}</option>
                )}
            </Select>
            {!forms.isLoading && list.length === 0 && (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Esta lista todavía no tiene formularios: créalos en Ajustes de la lista → Formularios.')}
                </p>
            )}
            <div className="imcrm-mt-2 imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="trigger-form-page" data-tour="automation-form-page">
                <Label htmlFor="trigger-form-page-contains">{__('Sólo si la página desde donde se envió contiene')}</Label>
                <Input
                    id="trigger-form-page-contains"
                    value={typeof config.page_contains === 'string' ? config.page_contains : ''}
                    placeholder={__('Ej.: /navidad, black-friday')}
                    onChange={(e) => {
                        const next = { ...config };
                        if (e.target.value.trim() !== '') next.page_contains = e.target.value;
                        else delete next.page_contains;
                        onChange(next);
                    }}
                />
                <Label htmlFor="trigger-form-page-excludes" className="imcrm-mt-1">
                    {__('…y no contiene')}
                </Label>
                <Input
                    id="trigger-form-page-excludes"
                    value={typeof config.page_excludes === 'string' ? config.page_excludes : ''}
                    placeholder={__('Ej.: /pruebas')}
                    onChange={(e) => {
                        const next = { ...config };
                        if (e.target.value.trim() !== '') next.page_excludes = e.target.value;
                        else delete next.page_excludes;
                        onChange(next);
                    }}
                />
                <p className="imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">
                    {__('Varias palabras separadas por coma: alcanza con que la dirección tenga una (sin importar mayúsculas ni tildes). Vacío = cualquier página. La página es la de tu sitio donde estaba el formulario, o el enlace directo si lo abrieron así. Variables: {{formulario.pagina}} y {{formulario.llego_desde}}.')}
                </p>
            </div>
        </div>
    );
}

function FieldChangedConfig({
    config,
    onChange,
    fields,
}: {
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const field = typeof config.field === 'string' ? config.field : '';
    const selected = fields.find((f) => f.slug === field);

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
            <Label>{__('Campo a observar')}</Label>
            <Select
                value={field}
                // Otro campo: los valores «de/a» del anterior ya no aplican.
                onChange={(e) => onChange({ ...config, field: e.target.value, from_value: null, to_value: null })}
                aria-label={__('Campo')}
            >
                <option value="">{__('Elige un campo…')}</option>
                {fields.map((f) => (
                    <option key={f.id} value={f.slug}>
                        {f.label}
                    </option>
                ))}
            </Select>
            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-2 sm:imcrm-grid-cols-2">
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('De (valor anterior)')}</Label>
                    <ChangeEndInput field={selected} value={config.from_value} onChange={(v) => onChange({ ...config, from_value: v })} />
                </div>
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('A (valor nuevo)')}</Label>
                    <ChangeEndInput field={selected} value={config.to_value} onChange={(v) => onChange({ ...config, to_value: v })} />
                </div>
            </div>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Vacío = cualquier valor. Sin ninguno de los dos, se dispara con cualquier cambio del campo.')}
            </p>
        </div>
    );
}

/**
 * Un extremo del cambio («de» / «a») de «Cuando cambia un campo». Para una
 * selección o una casilla se ELIGE (antes había que tipear el valor
 * interno, y el motor ni siquiera lo miraba).
 */
function ChangeEndInput({
    field,
    value,
    onChange,
}: {
    field: FieldEntity | undefined;
    value: unknown;
    onChange: (next: string | null) => void;
}): JSX.Element {
    const current = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
    if (field?.type === 'checkbox') {
        return (
            <Select value={checkboxChoice(value)} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} aria-label={__('Valor')}>
                <option value="">{__('Cualquiera')}</option>
                <option value="1">{__('Marcada')}</option>
                <option value="0">{__('Desmarcada')}</option>
            </Select>
        );
    }
    if (field && (field.type === 'select' || field.type === 'multi_select')) {
        return (
            <FilterOptionPicker
                options={extractFieldOptions(field)}
                mode="single"
                value={current}
                onChange={(next) => onChange(typeof next === 'string' && next !== '' ? next : null)}
                placeholder={__('Cualquiera')}
                aria-label={__('Valor')}
            />
        );
    }
    return (
        <Input
            placeholder={__('Cualquiera')}
            value={current}
            onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
        />
    );
}

function ScheduledConfig({
    config,
    onChange,
    fields,
}: {
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
    fields: FieldEntity[];
}): JSX.Element {
    // v0.1.221 — hora, día y zona horaria: antes sólo se elegía la
    // frecuencia y el servidor nunca la registraba (leía un `cron` que nadie
    // escribía). `scheduleParts` (shared) es la misma lectura que usa el motor.
    const p = scheduleParts(config);
    // v0.1.263 — sin zona propia, el horario corre en la de la EMPRESA (la
    // misma regla que el servidor: `scheduleTimeZone`). Ya no se le pega la
    // del navegador a cada horario: así cambiar la zona de la empresa los
    // mueve a todos juntos.
    const tenantTz = getTenantTimeZone();
    const zone = scheduleTimeZone(config, tenantTz);
    const ownTz = zone.source === 'own' ? zone.tz : null;
    const set = (patch: Record<string, unknown>): void => onChange({ ...config, ...patch });
    const time = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
    const hasCron = typeof config.cron === 'string' && config.cron.trim() !== '';
    // La misma validación que el servidor al guardar (shared).
    const cronProblem = hasCron ? cronError(String(config.cron)) : null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
            <Label>{__('Frecuencia')}</Label>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <Select
                    className="imcrm-w-auto"
                    value={p.frequency}
                    onChange={(e) => set({ frequency: e.target.value })}
                    disabled={hasCron}
                    data-testid="imcrm-schedule-frequency"
                >
                    <option value="hourly">{__('Cada hora')}</option>
                    <option value="twicedaily">{__('Dos veces al día')}</option>
                    <option value="daily">{__('Todos los días')}</option>
                    <option value="weekly">{__('Una vez por semana')}</option>
                    <option value="monthly">{__('Una vez por mes')}</option>
                </Select>
                {p.frequency === 'weekly' && (
                    <Select className="imcrm-w-auto" value={String(p.weekday)} onChange={(e) => set({ weekday: Number(e.target.value) })} disabled={hasCron} data-testid="imcrm-schedule-weekday">
                        {WEEKDAYS.map((d, i) => (
                            <option key={d} value={i}>
                                {sprintf(__('los %s'), d)}
                            </option>
                        ))}
                    </Select>
                )}
                {p.frequency === 'monthly' && (
                    <Select className="imcrm-w-auto" value={String(p.day)} onChange={(e) => set({ day: Number(e.target.value) })} disabled={hasCron} data-testid="imcrm-schedule-day">
                        {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                            <option key={d} value={d}>
                                {sprintf(__('el día %d'), d)}
                            </option>
                        ))}
                    </Select>
                )}
                {p.frequency === 'hourly' ? (
                    <Select className="imcrm-w-auto" value={String(p.minute)} onChange={(e) => set({ minute: Number(e.target.value) })} disabled={hasCron}>
                        {[0, 15, 30, 45].map((m) => (
                            <option key={m} value={m}>
                                {sprintf(__('al minuto %02d'), m)}
                            </option>
                        ))}
                    </Select>
                ) : (
                    <label className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-sm">
                        {__('a las')}
                        <Input
                            type="time"
                            className="imcrm-w-28"
                            value={time}
                            disabled={hasCron}
                            onChange={(e) => {
                                const [h, m] = e.target.value.split(':').map(Number);
                                if (Number.isInteger(h) && Number.isInteger(m)) set({ hour: h, minute: m });
                            }}
                            data-testid="imcrm-schedule-time"
                        />
                    </label>
                )}
            </div>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                <span className="imcrm-text-muted-foreground">{__('Zona horaria')}</span>
                <TimeZoneSelect
                    className="imcrm-h-8 imcrm-w-auto imcrm-max-w-full"
                    testId="imcrm-schedule-tz"
                    value={ownTz}
                    emptyLabel={
                        tenantTz
                            ? sprintf(__('La de la empresa (%s)'), timeZoneLabel(tenantTz))
                            : __('Sin elegir (UTC)')
                    }
                    onChange={(tz) => {
                        const next: TriggerConfig = { ...config };
                        if (tz) next.tz = tz;
                        else delete next.tz;
                        onChange(next);
                    }}
                />
            </div>
            <p className="imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-schedule-zone-note">
                {zone.source === 'fallback'
                    ? null
                    : sprintf(__('Corre a la hora de %s.'), timeZoneLabel(zone.tz))}{' '}
                {p.frequency === 'twicedaily' ? sprintf(__('Corre a las %1$s y 12 horas después.'), time) : ''}
            </p>
            {zone.source === 'fallback' && (
                <p className="imcrm-text-xs imcrm-text-amber-700 dark:imcrm-text-amber-400" data-testid="imcrm-schedule-utc-warning">
                    {__('La empresa todavía no tiene zona horaria: este horario corre en UTC (en Colombia, 5 horas antes). Elígela en ')}
                    <a className="imcrm-font-medium imcrm-underline" href="#/settings?s=formato">
                        {__('Ajustes → Formato regional')}
                    </a>
                    {__(' o elige una arriba.')}
                </p>
            )}
            {hasCron && (
                <p className="imcrm-text-xs imcrm-text-amber-700 dark:imcrm-text-amber-400">
                    {__('Este horario usa una expresión cron (abajo). Bórrala para elegir la frecuencia de la lista.')}
                </p>
            )}
            <details className="imcrm-text-xs" open={hasCron || undefined}>
                <summary className="imcrm-cursor-pointer imcrm-text-muted-foreground">{__('Avanzado: horario personalizado (cron)')}</summary>
                <div className="imcrm-mt-2 imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Input
                        value={typeof config.cron === 'string' ? config.cron : ''}
                        placeholder="0 9 * * 1-5"
                        onChange={(e) => onChange({ ...config, cron: e.target.value })}
                        data-testid="imcrm-schedule-cron"
                        aria-invalid={cronProblem !== null || undefined}
                        className={cronProblem ? 'imcrm-border-destructive' : undefined}
                    />
                    {cronProblem && (
                        <span className="imcrm-text-destructive" data-testid="imcrm-schedule-cron-error">
                            {sprintf(__('No es válido: %s. Así la automatización no correría nunca.'), cronProblem)}
                        </span>
                    )}
                    <span className="imcrm-text-muted-foreground">{__('Si la completas, manda sobre la frecuencia de arriba (minuto hora día mes día-de-semana).')}</span>
                </div>
            </details>
            <ScheduledEachConfig config={config} onChange={onChange} fields={fields} />
        </div>
    );
}

/**
 * v0.1.288 — «Ejecutar una vez por cada registro que cumpla…»: el horario
 * deja de correr «sin registro» y corre las acciones para cada registro del
 * filtro (con sus variables, como cualquier otro disparo).
 */
function ScheduledEachConfig({
    config,
    onChange,
    fields,
}: {
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const listId = useAutomationListId();
    const on = config.for_each_record === true;
    const filter = (config.records_filter as FilterTree | null | undefined) ?? null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3" data-testid="imcrm-schedule-each">
            <label className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-sm">
                <input
                    type="checkbox"
                    className="imcrm-mt-0.5"
                    checked={on}
                    onChange={(e) => {
                        const next: TriggerConfig = { ...config };
                        if (e.target.checked) {
                            next.for_each_record = true;
                            if (!next.records_filter) next.records_filter = emptyTree();
                        } else {
                            delete next.for_each_record;
                            delete next.records_filter;
                        }
                        onChange(next);
                    }}
                    data-testid="imcrm-schedule-each-toggle"
                />
                <span className="imcrm-flex imcrm-flex-col">
                    <span className="imcrm-font-medium">{__('Ejecutar una vez por cada registro que cumpla…')}</span>
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Por ejemplo: cada mañana, un recordatorio a cada cliente con la factura vencida. Las acciones usan las variables de cada registro.')}
                    </span>
                </span>
            </label>
            {on && (
                <>
                    <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-2">
                        <FilterGroupView
                            root={filter ?? emptyTree()}
                            path={[]}
                            fields={fields}
                            listId={listId}
                            onRootChange={(next) => onChange({ ...config, records_filter: next })}
                        />
                    </div>
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {sprintf(
                            __('Sin condiciones, corre para todos los registros. Procesa hasta %d registros por disparo, en tandas; si hay más, el resto queda para el siguiente y se avisa en Problemas. Las fechas relativas («hoy», «esta semana») se calculan en la zona horaria de la empresa.'),
                            SCHEDULED_EACH_MAX,
                        )}
                    </p>
                </>
            )}
        </div>
    );
}

const WEEKDAYS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

/**
 * v0.1.263 — Al guardar un horario sin zona propia: si la empresa tiene zona,
 * se deja así (corre en la de la empresa y la sigue si cambia); si no tiene,
 * se le pone la del navegador de quien lo guarda — nunca queda en UTC por
 * descuido.
 */
export function withScheduleZone(config: TriggerConfig): TriggerConfig {
    if (scheduleTimeZone(config, getTenantTimeZone()).source !== 'fallback') return config;
    const tz = browserTimeZone();
    return tz ? { ...config, tz } : config;
}

/**
 * Presets para `offset_minutes` que cubren el 95% de los casos típicos.
 * Si el operador necesita algo distinto puede elegir "Personalizado" y
 * editar el valor manualmente (en días).
 */
const DUE_DATE_PRESETS: Array<{ id: string; label: string; offsetMinutes: number }> = [
    { id: 'now',         label: 'Cuando llega la fecha (mismo día)',     offsetMinutes: 0 },
    { id: 'before_1h',   label: '1 hora antes',                          offsetMinutes: -60 },
    { id: 'before_1d',   label: '1 día antes',                           offsetMinutes: -1440 },
    { id: 'before_3d',   label: '3 días antes',                          offsetMinutes: -4320 },
    { id: 'before_7d',   label: '1 semana antes',                        offsetMinutes: -10080 },
    { id: 'after_1d',    label: '1 día después (vencido hace 1 día)',    offsetMinutes: 1440 },
    { id: 'after_3d',    label: '3 días después',                        offsetMinutes: 4320 },
    { id: 'after_7d',    label: '1 semana después',                      offsetMinutes: 10080 },
];

function offsetToPresetId(offset: number): string {
    return DUE_DATE_PRESETS.find((p) => p.offsetMinutes === offset)?.id ?? 'custom';
}

function DueDateConfig({
    config,
    onChange,
    fields,
}: {
    config: TriggerConfig;
    onChange: (next: TriggerConfig) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const dueField = typeof config.due_field === 'string' ? config.due_field : '';
    const offset =
        typeof config.offset_minutes === 'number'
            ? config.offset_minutes
            : Number(config.offset_minutes ?? 0);

    const dateFields = fields.filter((f) => f.type === 'date' || f.type === 'datetime');
    /**
     * v0.1.155 — el select es CONTROLADO por el offset, así que al elegir
     * "Personalizado…" el handler no cambiaba nada y el valor volvía solo al
     * preset anterior: clickearlo no hacía absolutamente nada. Ahora la
     * elección manual vive en su propio estado (y arranca encendida si el
     * offset guardado no coincide con ningún preset).
     */
    const [manual, setManual] = useState(() => offsetToPresetId(offset) === 'custom');
    const currentPreset = manual ? 'custom' : offsetToPresetId(offset);

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
            <Label>{__('Campo de fecha')}</Label>
            <Select
                value={dueField}
                onChange={(e) => onChange({ ...config, due_field: e.target.value })}
            >
                <option value="">{__('Elige un campo…')}</option>
                {dateFields.map((f) => (
                    <option key={f.id} value={f.slug}>
                        {f.label}
                    </option>
                ))}
            </Select>
            {dateFields.length === 0 && (
                <p className="imcrm-text-xs imcrm-text-warning">
                    {__('No hay campos de tipo fecha en esta lista.')}
                </p>
            )}

            <Label className="imcrm-mt-1">{__('Cuándo disparar')}</Label>
            <Select
                value={currentPreset}
                onChange={(e) => {
                    const id = e.target.value;
                    if (id === 'custom') {
                        // Se conserva el offset actual: el input de días
                        // aparece con ese valor para ajustarlo.
                        setManual(true);
                        return;
                    }
                    setManual(false);
                    const preset = DUE_DATE_PRESETS.find((p) => p.id === id);
                    if (preset) {
                        onChange({ ...config, offset_minutes: preset.offsetMinutes });
                    }
                }}
            >
                {DUE_DATE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                        {__(p.label)}
                    </option>
                ))}
                <option value="custom">{__('Personalizado…')}</option>
            </Select>

            {currentPreset === 'custom' && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Días desde la fecha (negativo = antes, positivo = después) — ej. 20, 45, 70')}
                    </Label>
                    <Input
                        type="number"
                        step="any"
                        value={offset === 0 ? '' : offset / 1440}
                        placeholder="20"
                        onChange={(e) =>
                            onChange({
                                ...config,
                                offset_minutes: Math.round(Number(e.target.value || 0) * 1440),
                            })
                        }
                    />
                </div>
            )}

            <label className="imcrm-mt-1 imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-2 imcrm-text-[13px]">
                <input
                    type="checkbox"
                    className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4"
                    checked={config.include_past === true}
                    onChange={(e) => onChange({ ...config, include_past: e.target.checked || undefined })}
                    data-testid="imcrm-due-include-past"
                />
                <span className="imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                    <span>{__('Incluir las fechas que ya pasaron antes de crear esta automatización')}</span>
                    <span className="imcrm-text-[11px] imcrm-text-muted-foreground">
                        {__('Por defecto sólo se dispara por las fechas que llegan desde que la creas: así una automatización nueva no le escribe de golpe a todos los registros vencidos hace meses.')}
                    </span>
                </span>
            </label>
        </div>
    );
}

interface ActionsEditorProps {
    value: ActionSpec[];
    onChange: (next: ActionSpec[]) => void;
    actionsCatalog: ActionMeta[];
    fields: FieldEntity[];
    error?: string;
    /** v0.1.288 — ruta de esta secuencia en el árbol (`[2, 'then']`). */
    seqPath?: SeqPath;
}

/**
 * Lista compacta y numerada de acciones — usada para las sub-listas
 * anidadas de `if_else` (then/else). El nivel superior del flujo usa
 * las tarjetas de `AutomationEditorPage`.
 */
export function ActionsEditor({
    value,
    onChange,
    actionsCatalog,
    fields,
    error,
    seqPath = [],
}: ActionsEditorProps): JSX.Element {
    const exclude = excludedActionsAt(seqPath);

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            {error && <p className="imcrm-text-xs imcrm-text-destructive">{error}</p>}

            {value.length === 0 ? (
                <p className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-canvas imcrm-px-3 imcrm-py-4 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Todavía no hay acciones. Agrega al menos una.')}
                </p>
            ) : (
                <ol className="imcrm-flex imcrm-flex-col imcrm-gap-2.5">
                    {value.map((spec, i) => (
                        <StepScope key={i} path={[...seqPath, i]}>
                        <li
                            data-action-index={i}
                            className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3.5 imcrm-shadow-imcrm-sm"
                        >
                            <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                                <span className="imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-primary/10 imcrm-text-[11px] imcrm-font-bold imcrm-text-primary imcrm-ring-1 imcrm-ring-primary/15">
                                    {i + 1}
                                </span>
                                <ActionTypeSelect
                                    spec={spec}
                                    actionsCatalog={actionsCatalog}
                                    exclude={exclude}
                                    onChange={(picked) => {
                                        const next = [...value];
                                        next[i] = picked;
                                        onChange(next);
                                    }}
                                    className="imcrm-flex-1"
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                                    aria-label={__('Eliminar acción')}
                                >
                                    <Trash2 className="imcrm-h-4 imcrm-w-4" />
                                </Button>
                            </div>

                            <ActionConfigEditor
                                spec={spec}
                                onChange={(next) => {
                                    const arr = [...value];
                                    arr[i] = next;
                                    onChange(arr);
                                }}
                                fields={fields}
                                actionsCatalog={actionsCatalog}
                            />
                        </li>
                        </StepScope>
                    ))}
                </ol>
            )}

            <ActionTypeMenu
                actionsCatalog={actionsCatalog}
                exclude={exclude}
                align="start"
                onPick={(type, config) => onChange([...value, { type, config: config ?? {} }])}
            >
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={actionsCatalog.length === 0}
                    className="imcrm-self-start imcrm-gap-2"
                    data-testid="imcrm-nested-add-action"
                >
                    <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                    {__('Añadir acción')}
                </Button>
            </ActionTypeMenu>
        </div>
    );
}

export interface ActionConfigEditorProps {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
}

export interface ActionConfigEditorPropsExtended extends ActionConfigEditorProps {
    /**
     * Catálogo de acciones disponibles. Solo se usa para `if_else` (que
     * ofrece sub-listas anidadas de acciones); el resto de tipos lo ignora.
     * Si no se pasa, los nested editors arrancan con catalog vacío y
     * deshabilitan "Añadir acción" — no rompen.
     */
    actionsCatalog?: ActionMeta[];
    /**
     * v0.1.288 — false en el lienzo: los pasos de una repetición se arman en
     * su marco, no dentro del panel.
     */
    nestedInline?: boolean;
    /**
     * v0.1.522 — sólo una parte, para las pestañas del panel del paso
     * (`condition` y `error` van abiertas). Sin esto, las tres juntas: así la
     * usan los pasos anidados.
     */
    section?: 'settings' | 'condition' | 'error';
}

/** v0.1.522 — Los pasos que no llevan «Sólo si…»: ya son una condición, o tienen la suya. */
export const NO_CONDITION_ACTIONS: readonly string[] = ['if_else', 'switch', 'stop_unless', 'wait', 'wait_approval'];

/**
 * Editor del config de una acción concreta. Conoce las acciones del
 * catálogo (update_field, create_record, call_webhook, send_email,
 * if_else); para tipos custom registrados por terceros, fallback a
 * editor JSON crudo.
 */
export function ActionConfigEditor({
    spec,
    onChange,
    fields,
    actionsCatalog,
    nestedInline = true,
    section,
}: ActionConfigEditorPropsExtended): JSX.Element {
    const listId = useAutomationListId();
    if (section === 'condition') return <ActionConditionEditor spec={spec} onChange={onChange} fields={fields} plain />;
    if (section === 'error') return <OnErrorEditor spec={spec} onChange={onChange} fields={fields} actionsCatalog={actionsCatalog ?? []} nestedInline={nestedInline} plain />;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            {spec.type === 'update_field' ? (
                <UpdateFieldConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'create_record' ? (
                <CreateRecordConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'notify_in_app' ? (
                <NotifyInAppConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'assign_round_robin' ? (
                <AssignRoundRobinConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'copy_record' ? (
                <CopyRecordConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'find_records' ? (
                <FindRecordsConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'upsert_record' ? (
                <UpsertRecordConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'bulk_edit' ? (
                <BulkEditActionConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'call_webhook' ? (
                <CallWebhookConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'connector_action' ? (
                <ConnectorActionConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'send_email' ? (
                <SendEmailConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'request_signature' ? (
                <RequestSignatureConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'generate_pdf' ? (
                <GeneratePdfConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'create_subtasks_from_template' ? (
                <SubtasksFromTemplateConfig spec={spec} onChange={onChange} />
            ) : spec.type === 'if_else' ? (
                <IfElseConfig
                    spec={spec}
                    onChange={onChange}
                    fields={fields}
                    actionsCatalog={actionsCatalog ?? []}
                />
            ) : spec.type === 'switch' ? (
                <SwitchConfig spec={spec} onChange={onChange} fields={fields} actionsCatalog={actionsCatalog ?? []} nestedInline={nestedInline} />
            ) : spec.type === 'stop_unless' ? (
                <StopUnlessConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'add_comment' ? (
                <AddCommentConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'ask_ai' ? (
                <AskAiConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'wait' ? (
                <WaitConfig spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'ask_agent' ? (
                <AskAgentHost spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'request_approval' ? (
                <RequestApprovalHost spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'wait_approval' ? (
                <WaitApprovalHost spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'reply_email' ? (
                <ReplyEmailActionConfig listId={listId} spec={spec} onChange={onChange} fields={fields} />
            ) : spec.type === 'for_each_linked' ? (
                <ForEachLinkedConfig spec={spec} onChange={onChange} fields={fields} actionsCatalog={actionsCatalog ?? []} nestedInline={nestedInline} />
            ) : (
                <JsonConfigFallback spec={spec} onChange={onChange} />
            )}

            {/* La condición a-nivel-acción no aplica a if_else (la lógica
                 de branch ya vive dentro de su propio config.condition) ni a
                 «Esperar», que tiene su «continuar sólo si…». */}
            {section === undefined && !NO_CONDITION_ACTIONS.includes(spec.type) && (
                <ActionConditionEditor spec={spec} onChange={onChange} fields={fields} />
            )}
            {/* v0.1.460 — «Si este paso falla» (los contenedores no fallan por sí mismos). */}
            {section === undefined && <OnErrorEditor spec={spec} onChange={onChange} fields={fields} actionsCatalog={actionsCatalog ?? []} nestedInline={nestedInline} />}
        </div>
    );
}

/**
 * v0.1.466 — «Comprobar y detener si no se cumple»: el MISMO editor de reglas
 * que «Si / Entonces / Si no» (campos del registro, del vinculado dentro de
 * una repetición, `payload.*`, `respuestas.*`, `comentario.*`…). Sin ramas: si
 * no se cumplen todas, la automatización termina ahí.
 */
function StopUnlessConfig({ spec, onChange, fields }: ActionConfigEditorProps): JSX.Element {
    const condition = Array.isArray(spec.config.condition) ? (spec.config.condition as ConditionRule[]) : [];
    const condFields = useConditionFields(fields);
    const item = useLoopItem();
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5" data-tour="automation-stop-unless">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-primary/20 imcrm-bg-primary/5 imcrm-p-3.5">
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Badge variant="default" dot>
                        {__('Sigue sólo si')}
                    </Badge>
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground">{__('Se tienen que cumplir todas estas reglas.')}</p>
                </div>
                <ConditionEditor value={condition} onChange={(next) => onChange({ ...spec, config: { ...spec.config, condition: next } })} fields={condFields} />
            </div>
            <p className="imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-stop-unless-hint">
                {item
                    ? sprintf(
                          __('Mira el registro como quedó después de los pasos de arriba. Si no se cumple, no sigue con los pasos de abajo para este registro de «%s» y la repetición pasa al próximo.'),
                          item.listName,
                      )
                    : __('Mira el registro como quedó después de los pasos de arriba. Si no se cumple, la automatización termina aquí: no es una falla y el historial dice qué regla no se cumplió.')}
            </p>
        </div>
    );
}

/**
 * v0.1.466 — «Agregar un comentario»: el texto con variables (en una caja que
 * crece), nota interna o visible para el cliente y, dentro de una repetición,
 * en qué registro. Lo firma la automatización y nunca dispara «Cuando se
 * agrega un comentario».
 */
function AddCommentConfig({ spec, onChange, fields }: ActionConfigEditorProps): JSX.Element {
    const c = readAddCommentConfig(spec.config);
    const item = useLoopItem();
    const set = (patch: Record<string, unknown>): void => {
        const config: Record<string, unknown> = { ...spec.config, ...patch };
        for (const [k, v] of Object.entries(patch)) if (v === undefined) delete config[k];
        onChange({ ...spec, config });
    };
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5" data-tour="automation-add-comment">
            {item !== null && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1" data-testid="imcrm-comment-target">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('¿En qué registro?')}</Label>
                    <Select value={c.target} onChange={(e) => set({ target: e.target.value === 'item' ? 'item' : undefined })}>
                        <option value="record">{__('El que disparó la automatización')}</option>
                        <option value="item">{sprintf(__('El vinculado de esta vuelta («%s»)'), item.listName)}</option>
                    </Select>
                </div>
            )}
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <Label className="imcrm-text-xs">{__('Comentario')}</Label>
                <MergeTagInput
                    value={c.body}
                    onChange={(v) => set({ body: v === '' ? undefined : v })}
                    fields={fields}
                    rows={3}
                    autoGrow
                    placeholder={__('Se envió la cotización a {{correo}}. @ventas revisen el seguimiento.')}
                    aria-label={__('Comentario')}
                />
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('Para avisarle a alguien, menciónalo con @ y su correo (por ejemplo @ana@empresa.com o @{{responsable.email}}), o a un equipo con @ y su nombre.')}
                </p>
            </div>
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <Label className="imcrm-text-xs">{__('Quién lo ve')}</Label>
                <Select value={c.visibility} onChange={(e) => set({ visibility: e.target.value === 'client' ? 'client' : undefined })} aria-label={__('Quién lo ve')}>
                    <option value="internal">{__('Nota interna (sólo el equipo)')}</option>
                    <option value="client">{__('Visible para el cliente (en su portal)')}</option>
                </Select>
                {c.visibility === 'client' && (
                    <p className="imcrm-text-[11px] imcrm-text-muted-foreground">{__('El cliente lo ve en su portal y, si no lo apagó, le llega un correo.')}</p>
                )}
            </div>
            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                {__('En la ficha aparece firmado por esta automatización. Este comentario no dispara «Cuando se agrega un comentario».')}
            </p>
        </div>
    );
}

/**
 * Editor del config de `if_else`: condición + dos sub-listas anidadas
 * (then / else) de acciones. Reusa `ActionsEditor` recursivamente —
 * cada acción nested puede ser de cualquier tipo, incluyendo otro
 * `if_else` (limitado a 4 niveles por backend).
 */
function IfElseConfig({
    spec,
    onChange,
    fields,
    actionsCatalog,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
    actionsCatalog: ActionMeta[];
}): JSX.Element {
    const condition =
        spec.config.condition && typeof spec.config.condition === 'object'
            ? (spec.config.condition as Record<string, unknown>)
            : {};
    const thenActions: ActionSpec[] = Array.isArray(spec.config.then_actions)
        ? (spec.config.then_actions as ActionSpec[])
        : [];
    const elseActions: ActionSpec[] = Array.isArray(spec.config.else_actions)
        ? (spec.config.else_actions as ActionSpec[])
        : [];

    const updateConfig = (patch: Record<string, unknown>): void => {
        onChange({ ...spec, config: { ...spec.config, ...patch } });
    };
    const stepPath = useStepPath() ?? [];
    const condFields = useConditionFields(fields);

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            {/* Condición que decide qué rama ejecuta */}
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-primary/20 imcrm-bg-primary/5 imcrm-p-3.5">
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Badge variant="default" dot>
                        {__('Si')}
                    </Badge>
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                        {__('El registro cumple todas estas condiciones.')}
                    </p>
                </div>
                <ConditionEditor
                    value={condition as ConditionRule[] | Record<string, unknown> | undefined}
                    onChange={(next) => updateConfig({ condition: next })}
                    fields={condFields}
                />
            </div>

            {/* Branch THEN */}
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-success/25 imcrm-bg-success/5 imcrm-p-3.5">
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Badge variant="success" dot>
                        {__('Entonces')}
                    </Badge>
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                        {__('Acciones que se ejecutan si la condición es verdadera.')}
                    </p>
                </div>
                <ActionsEditor
                    value={thenActions}
                    onChange={(next) => updateConfig({ then_actions: next })}
                    actionsCatalog={actionsCatalog}
                    fields={fields}
                    seqPath={[...stepPath, 'then']}
                />
            </div>

            {/* Branch ELSE */}
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-warning/30 imcrm-bg-warning/5 imcrm-p-3.5">
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Badge variant="warning" dot>
                        {__('Si no')}
                    </Badge>
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                        {__('Acciones que se ejecutan si la condición es falsa.')}
                    </p>
                </div>
                <ActionsEditor
                    value={elseActions}
                    onChange={(next) => updateConfig({ else_actions: next })}
                    actionsCatalog={actionsCatalog}
                    fields={fields}
                    seqPath={[...stepPath, 'else']}
                />
            </div>
        </div>
    );
}

/**
 * Editor opcional de la condición de ejecución de la acción.
 *
 * Acepta tanto el shape legacy `{slug: value}` como el nuevo array
 * `[{slug, op, value}]` (transparente vía `<ConditionEditor>` +
 * `ConditionEvaluator::matches` backend).
 */
function ActionConditionEditor({
    spec,
    onChange,
    fields,
    plain = false,
}: ActionConfigEditorProps & { plain?: boolean }): JSX.Element {
    const conditionValue = spec.condition as ConditionRule[] | Record<string, unknown> | undefined;
    const ruleCount = Array.isArray(conditionValue)
        ? conditionValue.length
        : conditionValue && typeof conditionValue === 'object'
          ? Object.keys(conditionValue).length
          : 0;
    const hasRows = ruleCount > 0;
    const condFields = useConditionFields(fields);
    const editor = (
        <ConditionEditor
            value={conditionValue}
            onChange={(next) => {
                if (next.length === 0) {
                    const { condition: _omit, ...rest } = spec;
                    onChange(rest as ActionSpec);
                    return;
                }
                onChange({ ...spec, condition: next });
            }}
            fields={condFields}
            helperText={__(
                'Esta acción sólo se hace si el registro cumple todas las condiciones. Sin condiciones, se hace siempre.',
            )}
        />
    );
    if (plain) return editor;

    return (
        <details
            className="imcrm-group imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-px-3 imcrm-py-2.5 [&[open]]:imcrm-bg-card [&[open]]:imcrm-shadow-imcrm-sm"
            open={hasRows}
        >
            <summary className="imcrm-flex imcrm-cursor-pointer imcrm-list-none imcrm-items-center imcrm-gap-2 imcrm-text-[12px] imcrm-font-medium imcrm-text-foreground/80 [&::-webkit-details-marker]:imcrm-hidden">
                <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground imcrm-transition-transform imcrm-duration-150 group-open:imcrm-rotate-90" />
                <span>{__('Condición de ejecución (opcional)')}</span>
                {hasRows && (
                    <Badge variant="default" className="imcrm-ml-auto">
                        {ruleCount}
                    </Badge>
                )}
            </summary>
            <div className="imcrm-mt-3 imcrm-flex imcrm-flex-col imcrm-gap-2">
                {editor}
            </div>
        </details>
    );
}

function UpdateFieldConfig({
    spec,
    onChange,
    fields,
}: ActionConfigEditorProps): JSX.Element {
    // State LOCAL (mismo patrón que TriggerConfigEditor): permite filas
    // con slug vacío durante la edición. Sin esto, "Añadir valor"
    // parecía no hacer nada porque la fila vacía se descartaba antes
    // de re-renderizar.
    // El valor se guarda con su tipo: `false` (no «0», que el motor leía
    // como texto verdadero) y una LISTA de opciones en un multi_select.
    const [valueRows, setValueRows] = useState<ValueRow[]>(() => readValueRows(spec.config.values));
    // v0.1.288 — dentro de «Repetir por cada registro vinculado» se puede
    // cambiar el registro que disparó o el VINCULADO de esa vuelta.
    const item = useLoopItem();
    const onItem = item !== null && spec.config.target === 'item';
    const targetFields = onItem ? item.fields.filter((f) => f.type !== 'relation') : fields;

    const commitValues = (next: ValueRow[]): void => {
        setValueRows(next);
        onChange({ ...spec, config: { ...spec.config, values: valueRowsToConfig(next) } });
    };
    const setTarget = (target: 'record' | 'item'): void => {
        setValueRows([]);
        const config: Record<string, unknown> = { ...spec.config, values: {} };
        if (target === 'item') config.target = 'item';
        else delete config.target;
        onChange({ ...spec, config });
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
            {item !== null && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1" data-testid="imcrm-update-target">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('¿Qué registro cambia?')}</Label>
                    <Select value={onItem ? 'item' : 'record'} onChange={(e) => setTarget(e.target.value === 'item' ? 'item' : 'record')}>
                        <option value="record">{__('El que disparó la automatización')}</option>
                        <option value="item">{sprintf(__('El vinculado de esta vuelta («%s»)'), item.listName)}</option>
                    </Select>
                </div>
            )}
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {onItem
                    ? __('Elige qué campos cambiar en cada registro vinculado y su valor nuevo. Acepta variables como {{item.slug}} (del vinculado) o {{slug}} (del que disparó).')
                    : __('Elige qué campos cambiar en el registro que disparó la automatización y su valor nuevo. Acepta variables como {{slug}} o {{record.id}}.')}
            </p>
            {/* Misma estructura de fila que CreateRecordConfig: selector +
                eliminar arriba, valor a ancho completo abajo. */}
            {valueRows.map((v, i) => {
                const selectedField = targetFields.find((f) => f.slug === v.slug);
                return (
                    <div
                        key={i}
                        className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-muted/20 imcrm-p-2"
                    >
                        <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                            <Select
                                value={v.slug}
                                onChange={(e) => {
                                    const next = [...valueRows];
                                    // Reset value cuando cambia el campo: el valor
                                    // que tenía sentido para el field anterior
                                    // probablemente no aplica al nuevo.
                                    next[i] = { slug: e.target.value, value: '' };
                                    commitValues(next);
                                }}
                                aria-label={__('Campo a actualizar')}
                                className="imcrm-h-8 imcrm-flex-1"
                            >
                                <option value="">{__('— Campo —')}</option>
                                {targetFields.map((field) => (
                                    <option key={field.id} value={field.slug}>
                                        {field.label}
                                    </option>
                                ))}
                            </Select>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => commitValues(valueRows.filter((_, j) => j !== i))}
                                aria-label={__('Eliminar')}
                                className="imcrm-h-8 imcrm-w-8 imcrm-shrink-0"
                            >
                                <Trash2 className="imcrm-h-4 imcrm-w-4" />
                            </Button>
                        </div>
                        <FieldValueInput
                            field={selectedField}
                            availableFields={fields}
                            value={v.value}
                            onChange={(next) => {
                                const arr = [...valueRows];
                                arr[i] = { ...arr[i]!, value: next };
                                commitValues(arr);
                            }}
                        />
                    </div>
                );
            })}
            <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => commitValues([...valueRows, { slug: '', value: '' }])}
                className="imcrm-self-start imcrm-gap-2"
            >
                <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                {__('Añadir valor')}
            </Button>
        </div>
    );
}

/**
 * Editor visual de `create_record`: selector de LISTA DESTINO + filas
 * campo (de la lista destino) → valor. Los valores aceptan merge tags
 * de la lista del TRIGGER (`{{slug}}`, `{{record.id}}`) — el backend
 * los resuelve contra el registro que disparó la automatización, valida
 * cada valor con el schema del campo destino y vincula los campos
 * relation (ej. `{{record.id}}` en una relación hacia la lista origen).
 */
/** C6 — «Crear subtareas desde una plantilla» (de esta lista). */
function SubtasksFromTemplateConfig({ spec, onChange }: { spec: ActionSpec; onChange: (next: ActionSpec) => void }): JSX.Element {
    const listId = useAutomationListId();
    const templates = useRecordTemplates(listId, 'record');
    const current = Number(spec.config.template_id) || 0;
    const list = templates.data ?? [];
    const tpl = list.find((t) => t.id === current);
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2" data-testid="action-subtasks-template">
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Agrega al registro que disparó la automatización las subtareas de una plantilla de registro, con sus responsables y fechas relativas (que se calculan desde HOY o desde los campos de este registro).')}
            </p>
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label htmlFor="action-subtasks-template-id">{__('Plantilla')}</Label>
                <Select
                    id="action-subtasks-template-id"
                    value={String(current)}
                    onChange={(e) => {
                        const id = Number(e.target.value);
                        onChange({ ...spec, config: { ...spec.config, template_id: id > 0 ? id : undefined } });
                    }}
                >
                    <option value="0">{__('— Elige una plantilla —')}</option>
                    {list.map((t) => (
                        <option key={t.id} value={t.id}>
                            {t.name}
                        </option>
                    ))}
                    {current > 0 && !tpl && !templates.isLoading && <option value={current}>{__('Plantilla eliminada')}</option>}
                </Select>
                {tpl && (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {tpl.content.subtasks.length === 0
                            ? __('Esta plantilla no tiene subtareas.')
                            : sprintf(__('Crea: %s.'), tpl.content.subtasks.map((s) => s.title).slice(0, 6).join(', ') + (tpl.content.subtasks.length > 6 ? '…' : ''))}
                    </p>
                )}
                {!templates.isLoading && list.length === 0 && (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Esta lista todavía no tiene plantillas de registro: créalas en Ajustes de la lista → Plantillas.')}</p>
                )}
            </div>
            <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                <input
                    type="checkbox"
                    checked={spec.config.include_checklists === true}
                    onChange={(e) => onChange({ ...spec, config: { ...spec.config, include_checklists: e.target.checked } })}
                />
                {__('Agregar también los checklists de la plantilla al registro')}
            </label>
        </div>
    );
}

function CreateRecordConfig({
    spec,
    onChange,
    fields,
}: ActionConfigEditorProps): JSX.Element {
    const currentListId = useAutomationListId();
    const lists = useLists();
    const targetListId =
        typeof spec.config.target_list === 'number' && spec.config.target_list > 0
            ? spec.config.target_list
            : currentListId;
    const targetFields = useFields(targetListId);

    // Mismo patrón de state local que UpdateFieldConfig: filas con slug
    // vacío sobreviven durante la edición; solo las completas se comitean.
    // El valor se guarda con su tipo: `false` (no «0», que el motor leía
    // como texto verdadero) y una LISTA de opciones en un multi_select.
    const [valueRows, setValueRows] = useState<ValueRow[]>(() => readValueRows(spec.config.values));

    const commitValues = (next: ValueRow[]): void => {
        setValueRows(next);
        onChange({ ...spec, config: { ...spec.config, values: valueRowsToConfig(next) } });
    };

    const setTargetList = (raw: string): void => {
        const id = Number(raw);
        // Cambiar de lista invalida el mapeo: los slugs pertenecen a la
        // lista anterior. Se limpia para no mandar claves fantasma.
        setValueRows([]);
        onChange({
            ...spec,
            config: { ...spec.config, target_list: Number.isFinite(id) && id > 0 ? id : undefined, values: {} },
        });
    };

    const tf = targetFields.data ?? [];
    // C6 — una plantilla de la lista DESTINO: el registro nace con sus
    // valores, subtareas y checklists; los valores de abajo la pisan.
    const recordTemplates = useRecordTemplates(targetListId, 'record');
    const templateId = Number(spec.config.template_id) || 0;

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Crea un registro en la lista elegida. Los valores aceptan variables del registro que disparó la automatización ({{slug}}, {{record.id}}); en un campo de relación, {{record.id}} lo vincula a ese registro.')}
            </p>
            <p className="imcrm-rounded-md imcrm-bg-muted/40 imcrm-px-2 imcrm-py-1.5 imcrm-text-[11px] imcrm-text-muted-foreground">
                {__('Fechas con aritmética: |+1m suma un mes, |-1d resta un día — ej. {{before.proximo_cobro|+1m|-1d}} = fin del período anticipado. Etiquetas: {{campo|label}} escribe el texto de la opción en vez de su valor interno (aquí, para un select destino, conviene el valor).')}
            </p>
            <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                <Label className="imcrm-shrink-0 imcrm-text-xs">{__('Lista destino')}</Label>
                <Select
                    value={targetListId !== undefined ? String(targetListId) : ''}
                    onChange={(e) => setTargetList(e.target.value)}
                    aria-label={__('Lista destino')}
                    className="imcrm-flex-1"
                >
                    <option value="">{__('— Lista —')}</option>
                    {(lists.data ?? []).map((l) => (
                        <option key={l.id} value={String(l.id)}>
                            {l.name}
                        </option>
                    ))}
                </Select>
            </div>
            {((recordTemplates.data ?? []).length > 0 || templateId > 0) && (
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2" data-testid="action-create-record-template">
                    <Label className="imcrm-shrink-0 imcrm-text-xs">{__('Plantilla')}</Label>
                    <Select
                        value={String(templateId)}
                        onChange={(e) => {
                            const id = Number(e.target.value);
                            onChange({ ...spec, config: { ...spec.config, template_id: id > 0 ? id : undefined } });
                        }}
                        aria-label={__('Plantilla de registro')}
                        className="imcrm-flex-1"
                    >
                        <option value="0">{__('Sin plantilla')}</option>
                        {(recordTemplates.data ?? []).map((t) => (
                            <option key={t.id} value={t.id}>
                                {t.name}
                            </option>
                        ))}
                        {templateId > 0 && !(recordTemplates.data ?? []).some((t) => t.id === templateId) && !recordTemplates.isLoading && (
                            <option value={templateId}>{__('Plantilla eliminada')}</option>
                        )}
                    </Select>
                </div>
            )}
            {/* Fila por campo: selector + eliminar arriba, valor a ancho
                completo abajo — en columnas angostas el layout en línea
                hacía que inputs y chips se entremezclaran sin estructura. */}
            {valueRows.map((v, i) => {
                const selectedField = tf.find((f) => f.slug === v.slug);
                return (
                    <div
                        key={i}
                        className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-muted/20 imcrm-p-2"
                    >
                        <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                            <Select
                                value={v.slug}
                                onChange={(e) => {
                                    const next = [...valueRows];
                                    next[i] = { slug: e.target.value, value: '' };
                                    commitValues(next);
                                }}
                                aria-label={__('Campo del registro nuevo')}
                                className="imcrm-h-8 imcrm-flex-1"
                            >
                                <option value="">{__('— Campo —')}</option>
                                {tf
                                    // v0.1.300 — ni el ID automático ni las columnas de sistema: los pone el servidor.
                                    .filter((field) => !DERIVED_FIELD_TYPES.has(field.type))
                                    .map((field) => (
                                        <option key={field.id} value={field.slug}>
                                            {field.label}
                                        </option>
                                    ))}
                            </Select>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => commitValues(valueRows.filter((_, j) => j !== i))}
                                aria-label={__('Eliminar')}
                                className="imcrm-h-8 imcrm-w-8 imcrm-shrink-0"
                            >
                                <Trash2 className="imcrm-h-4 imcrm-w-4" />
                            </Button>
                        </div>
                        <FieldValueInput
                            field={selectedField}
                            availableFields={fields}
                            value={v.value}
                            onChange={(next) => {
                                const arr = [...valueRows];
                                arr[i] = { ...arr[i]!, value: next };
                                commitValues(arr);
                            }}
                        />
                    </div>
                );
            })}
            <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => commitValues([...valueRows, { slug: '', value: '' }])}
                disabled={targetListId === undefined || targetFields.data === undefined}
                className="imcrm-self-start imcrm-gap-2"
            >
                <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                {__('Añadir valor')}
            </Button>
        </div>
    );
}

/** Una fila «campo → valor» de «Actualizar campo» / «Crear un registro». */
export interface ValueRow {
    slug: string;
    value: unknown;
}

export function readValueRows(raw: unknown): ValueRow[] {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    return Object.entries(raw as Record<string, unknown>).map(([slug, value]) => ({ slug, value }));
}

export function valueRowsToConfig(rows: ValueRow[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const r of rows) {
        if (r.slug.trim() === '') continue;
        out[r.slug.trim()] = r.value;
    }
    return out;
}

/** El valor de una casilla tal como lo guarda el editor: sí / no / sin elegir. */
function checkboxChoice(value: unknown): '' | '1' | '0' {
    if (value === true || value === '1' || value === 'true') return '1';
    if (value === false || value === '0' || value === 'false') return '0';
    return '';
}

/**
 * Valor de una selección, de varias opciones o de una casilla: se ELIGE de
 * la lista (y viaja con su tipo: una LISTA de opciones, `true`/`false`) o
 * se usa una variable (`{{estado}}` del registro que disparó). Antes una
 * casilla «Desmarcado» viajaba como el texto «0» —verdadero para el
 * motor— y un multi_select sólo admitía UNA opción.
 */
function ChoiceValueInput({
    field,
    availableFields,
    value,
    onChange,
}: {
    field: FieldEntity;
    availableFields: FieldEntity[];
    value: unknown;
    onChange: (next: unknown) => void;
}): JSX.Element {
    const [variable, setVariable] = useState(() => typeof value === 'string' && value.includes('{{'));
    const switchLink = (label: string, next: boolean): JSX.Element => (
        <button
            type="button"
            className="imcrm-self-start imcrm-text-[11px] imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
            onClick={() => {
                setVariable(next);
                onChange(next ? '' : field.type === 'multi_select' ? [] : '');
            }}
        >
            {label}
        </button>
    );

    if (variable) {
        return (
            <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                <MergeTagInput
                    value={typeof value === 'string' ? value : ''}
                    onChange={onChange}
                    fields={availableFields}
                    placeholder={__('{{campo}} del registro que disparó')}
                    aria-label={__('Valor')}
                />
                {switchLink(__('Elegir de la lista'), false)}
            </div>
        );
    }

    let control: JSX.Element;
    if (field.type === 'checkbox') {
        control = (
            <Select
                value={checkboxChoice(value)}
                onChange={(e) => onChange(e.target.value === '1' ? true : e.target.value === '0' ? false : '')}
                className="imcrm-flex-1"
                aria-label={__('Valor')}
            >
                <option value="">{__('Elige…')}</option>
                <option value="1">{__('Marcada')}</option>
                <option value="0">{__('Desmarcada')}</option>
            </Select>
        );
    } else {
        const options = extractFieldOptions(field);
        const multi = field.type === 'multi_select';
        const current = multi
            ? Array.isArray(value)
                ? value.map(String)
                : typeof value === 'string' && value.trim() !== ''
                  ? value.split(',').map((x) => x.trim()).filter(Boolean)
                  : []
            : typeof value === 'string'
              ? value
              : '';
        control = (
            <FilterOptionPicker
                options={options}
                mode={multi ? 'multi' : 'single'}
                value={current}
                onChange={(next) => onChange(multi ? (Array.isArray(next) ? next : []) : (next ?? ''))}
                placeholder={multi ? __('Elige una o varias opciones…') : __('Elige una opción…')}
                aria-label={__('Valor')}
            />
        );
    }
    return (
        <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
            {control}
            {switchLink(__('Usar una variable'), true)}
        </div>
    );
}

/**
 * Input contextual para el VALOR de un campo. Switchea según el tipo:
 * - select: dropdown con las options del campo
 * - checkbox: select marcado/desmarcado
 * - date / datetime / number / currency: MergeTagInput con placeholder
 *   del formato (un input tipado no acepta ni muestra merge tags)
 * - resto: MergeTagInput con chips
 *
 * `field` puede ser undefined si el campo aún no fue elegido — en ese
 * caso mostramos placeholder.
 */
export function FieldValueInput({
    field,
    availableFields,
    value,
    onChange,
}: {
    field: FieldEntity | undefined;
    /**
     * Todos los fields de la lista — usados para alimentar el picker
     * de variables del MergeTagInput cuando el field elegido es de
     * texto. Si no se pasa, el picker queda en "Sistema" only.
     */
    availableFields?: FieldEntity[];
    value: unknown;
    onChange: (next: unknown) => void;
}): JSX.Element {
    if (!field) {
        return (
            <Input
                placeholder={__('Elige un campo primero')}
                value={typeof value === 'string' ? value : ''}
                onChange={(e) => onChange(e.target.value)}
                className="imcrm-w-full"
                disabled
            />
        );
    }

    // Selección, varias opciones y casilla: se ELIGE de la lista (con su
    // tipo real), o se usa una variable del registro que disparó.
    if (field.type === 'select' || field.type === 'multi_select' || field.type === 'checkbox') {
        return (
            <ChoiceValueInput field={field} availableFields={availableFields ?? []} value={value} onChange={onChange} />
        );
    }

    // C1 — equipo(s): se ELIGEN (ids) o se usa una variable ({{equipo}} de
    // otro registro): el backend acepta los ids o «3, 7».
    if (field.type === 'team') {
        return <TeamValueInput field={field} availableFields={availableFields ?? []} value={value} onChange={onChange} />;
    }

    const textValue = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);

    // date / datetime / number / currency: MergeTagInput — un input
    // tipado (type=date / type=number) NO acepta merge tags, y mapear
    // variables aquí es el caso central de create_record/update_field
    // (ej. monto = {{monto_mensual}}, periodo = {{before.proximo_cobro}}).
    // El backend valida/coerciona con el schema del campo destino; un
    // valor fijo se tipea a mano en el formato del placeholder.
    if (field.type === 'date' || field.type === 'datetime') {
        return (
            <MergeTagInput
                value={textValue}
                onChange={onChange}
                fields={availableFields ?? []}
                placeholder={
                    field.type === 'date'
                        ? __('AAAA-MM-DD o {{campo}}')
                        : __('AAAA-MM-DD HH:MM o {{campo}}')
                }
                className="imcrm-w-full"
                aria-label={__('Valor')}
            />
        );
    }

    if (
        field.type === 'number'
        || field.type === 'currency'
        // v0.1.158 — también los numéricos nuevos: `rating` son estrellas,
        // `percent` va de 0 a 100 y `duration` acepta "1h 30m" (el backend
        // lo convierte a minutos con el mismo validador compartido).
        || field.type === 'rating'
        || field.type === 'percent'
        || field.type === 'duration'
        || field.type === 'phone'
    ) {
        return (
            <MergeTagInput
                value={textValue}
                onChange={onChange}
                fields={availableFields ?? []}
                placeholder={
                    field.type === 'duration'
                        ? __('1h 30m o {{campo}}')
                        : field.type === 'phone'
                            ? __('+57300… o {{campo}}')
                            : __('0 o {{campo}}')
                }
                className="imcrm-w-full"
                aria-label={__('Valor')}
            />
        );
    }

    // text / long_text / email / url / relation / user / file:
    // MergeTagInput con chips para insertar variables al cursor. Los de texto
    // CRECEN con el contenido (v0.1.156): un mensaje largo no entra en un
    // renglón y quedaba imposible de revisar.
    const growable = field.type === 'text' || field.type === 'long_text';
    return (
        <div className="imcrm-w-full">
            <MergeTagInput
                {...(growable ? { rows: 1, autoGrow: true } : {})}
                value={textValue}
                onChange={onChange}
                fields={availableFields ?? []}
                placeholder={__('Valor o usa los chips para insertar variables')}
                aria-label={__('Valor')}
            />
        </div>
    );
}

function TeamValueInput({
    field,
    availableFields,
    value,
    onChange,
}: {
    field: FieldEntity;
    availableFields: FieldEntity[];
    value: unknown;
    onChange: (next: unknown) => void;
}): JSX.Element {
    const isVariable = typeof value === 'string' && value.includes('{{');
    const [useVariable, setUseVariable] = useState(isVariable);
    return (
        <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
            {useVariable ? (
                <MergeTagInput
                    value={typeof value === 'string' ? value : ''}
                    onChange={onChange}
                    fields={availableFields}
                    placeholder={__('{{equipo}}')}
                    aria-label={__('Valor')}
                />
            ) : (
                <TeamPicker
                    value={teamIdsOf(value)}
                    multiple={(field.config as { multiple?: unknown }).multiple === true}
                    onChange={(ids) => onChange(ids)}
                />
            )}
            <button
                type="button"
                className="imcrm-self-start imcrm-text-xs imcrm-text-primary hover:imcrm-underline"
                onClick={() => {
                    setUseVariable((v) => !v);
                    onChange(useVariable ? [] : '');
                }}
            >
                {useVariable ? __('Elegir el equipo de la lista') : __('Usar una variable')}
            </button>
        </div>
    );
}

interface KeyValueRow {
    key: string;
    value: string;
}

/** Lee filas `[{key,value}]`, tolerando el objeto plano de configs viejas. */
function readRows(raw: unknown): KeyValueRow[] {
    if (Array.isArray(raw)) {
        return raw
            .filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object')
            .map((r) => ({ key: String(r.key ?? ''), value: String(r.value ?? '') }));
    }
    if (raw !== null && typeof raw === 'object') {
        return Object.entries(raw as Record<string, unknown>).map(([key, value]) => ({
            key,
            value: String(value ?? ''),
        }));
    }
    return [];
}

/**
 * Editor de filas clave/valor con merge tags en el valor. Es la pieza que
 * convierte "escribe el JSON a mano" en "completa los datos que pide la API".
 */
function KeyValueEditor({
    label,
    hint,
    rows,
    onChange,
    fields,
    keyPlaceholder,
    valuePlaceholder,
}: {
    label: string;
    hint?: string;
    rows: KeyValueRow[];
    onChange: (next: KeyValueRow[]) => void;
    fields: FieldEntity[];
    keyPlaceholder?: string;
    valuePlaceholder?: string;
}): JSX.Element {
    const patch = (i: number, part: Partial<KeyValueRow>): void => {
        onChange(rows.map((r, idx) => (idx === i ? { ...r, ...part } : r)));
    };
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label className="imcrm-text-xs imcrm-text-muted-foreground">{label}</Label>
            {hint && <p className="imcrm-text-[11px] imcrm-text-muted-foreground">{hint}</p>}
            {rows.map((row, i) => (
                <div
                    key={i}
                    className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-p-2"
                >
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                        <Input
                            className="imcrm-h-8 imcrm-flex-1 imcrm-font-mono imcrm-text-xs"
                            placeholder={keyPlaceholder ?? 'clave'}
                            value={row.key}
                            onChange={(e) => patch(i, { key: e.target.value })}
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="imcrm-text-destructive hover:imcrm-text-destructive"
                            aria-label={__('Quitar')}
                            onClick={() => onChange(rows.filter((_, idx) => idx !== i))}
                        >
                            <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                        </Button>
                    </div>
                    <MergeTagInput
                        value={row.value}
                        onChange={(next) => patch(i, { value: next })}
                        fields={fields}
                        rows={1}
                        autoGrow
                        placeholder={valuePlaceholder ?? __('valor o {{campo}}')}
                    />
                </div>
            ))}
            <Button
                type="button"
                variant="outline"
                size="sm"
                className="imcrm-w-fit imcrm-gap-1.5"
                onClick={() => onChange([...rows, { key: '', value: '' }])}
            >
                <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                {__('Agregar')}
            </Button>
        </div>
    );
}

/**
 * Selector de CONEXIÓN de la acción (v0.1.196, ADR-S22).
 *
 * Elegir una conexión es la forma recomendada: la credencial vive cifrada en
 * un solo lugar y rotarla no obliga a editar cada automatización. "Sin
 * conexión" sigue existiendo para los webhooks abiertos, que no necesitan
 * ninguna.
 */
/**
 * v0.1.198 — acción CON NOMBRE de un conector ("Enviar WhatsApp"). El
 * formulario se DERIVA de la definición guardada en la conexión: quien arma
 * la automatización llena campos rotulados y no sabe (ni tiene por qué saber)
 * de métodos, rutas ni content-types.
 */
function ConnectorActionConfig({
    spec,
    onChange,
    fields,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const listId = useContext(AutomationEditorListContext);
    const connectionId = Number(spec.config.connection_id) > 0 ? Number(spec.config.connection_id) : null;
    const actionKey = typeof spec.config.action_key === 'string' ? spec.config.action_key : '';
    const values = (spec.config.values ?? {}) as Record<string, unknown>;
    const [test, setTest] = useState<WebhookTestResult | null>(null);

    const q = useQuery({
        queryKey: ['connections'],
        queryFn: async () => (await api.get<Connection[]>('/connections')).data ?? [],
        retry: false,
        staleTime: 60_000,
    });
    const connections = q.data ?? [];
    const connection = connections.find((c) => c.id === connectionId) ?? null;
    const action = connection?.actions.find((a) => a.key === actionKey) ?? null;
    const remember = useRememberSample();

    const setValue = (key: string, next: string): void => {
        onChange({
            ...spec,
            config: { ...spec.config, values: { ...values, [key]: next } },
        });
    };

    const run = useMutation({
        mutationFn: async (): Promise<WebhookTestResult> => {
            const res = await api.post<WebhookTestResult>(
                `/lists/${listId ?? 0}/automations/test-webhook`,
                { config: spec.config },
            );
            return res.data;
        },
        onSuccess: (r) => {
            setTest(r);
            if (r.response) remember?.(r.response.body);
        },
        onError: (err: unknown) =>
            setTest({
                request: { url: '', method: 'POST', headers: {}, body: null },
                response: null,
                error: err instanceof Error ? err.message : String(err),
                sample_record_id: null,
            }),
    });

    // Una conexión o una acción que ya no existe NO se esconde: la
    // automatización sigue guardada apuntando ahí y hay que poder verlo.
    if (!q.isLoading && connection === null) {
        return (
            <p className="imcrm-rounded imcrm-bg-muted imcrm-p-2 imcrm-text-xs imcrm-text-destructive">
                {__('La conexión de esta acción ya no existe o es privada de otra persona.')}
            </p>
        );
    }
    if (!q.isLoading && action === null) {
        return (
            <p className="imcrm-rounded imcrm-bg-muted imcrm-p-2 imcrm-text-xs imcrm-text-destructive">
                {sprintf(
                    /* translators: 1: connection name, 2: action key */
                    __('«%1$s» ya no tiene la acción «%2$s»: se renombró o se borró.'),
                    connection?.name ?? '',
                    actionKey,
                )}
            </p>
        );
    }

    // D3 — WhatsApp oficial tiene su propio editor: la plantilla REAL de Meta,
    // sus variables y la vista previa, y «Probar ahora» manda de verdad.
    if (connection?.integration_key === 'whatsapp_cloud' || connection?.integration_key === 'whatsapp_web') {
        return <WhatsappActionConfig spec={spec} onChange={onChange} fields={fields} provider={connection.integration_key} />;
    }
    // SMS (ADR-S82): contador de SMS, «Quitar tildes», horario de la Ley 2300 y
    // «Probar ahora» que NO manda (la prueba real es «Enviarme una prueba»).
    if (connection && isSmsProvider(connection.integration_key ?? '') && actionKey === 'send_sms') {
        return <SmsActionConfig spec={spec} onChange={onChange} fields={fields} connection={connection} />;
    }

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="imcrm-connector-action-config">
            <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                <IntegrationLogo integrationKey={connection?.integration_key ?? null} size={24} />
                <p className="imcrm-min-w-0 imcrm-text-xs imcrm-text-muted-foreground">
                    <span className="imcrm-font-medium imcrm-text-foreground">{connection?.name}</span>
                    {action?.description ? ` · ${action.description}` : ''}
                </p>
            </div>

            {/* v0.1.366 — una conexión de Teams de antes no tiene el permiso del calendario. */}
            <MeetingScopeNotice
                integrationKey={connection?.integration_key}
                actionKey={actionKey}
                grantedScopes={connection?.oauth_status?.granted_scopes}
            />

            {(action?.params ?? []).map((param) => (
                <ConnectorParamField
                    key={param.key}
                    param={param}
                    value={typeof values[param.key] === 'string' ? (values[param.key] as string) : ''}
                    fields={fields}
                    onChange={(next) => setValue(param.key, next)}
                    teamsConnectionId={connection?.integration_key === 'teams' ? connection.id : null}
                    subscriptionConnectionId={
                        (connection?.integration_key === 'mercadopago' || connection?.integration_key === 'paypal') && actionKey === 'create_subscription_link' ? connection.id : null
                    }
                    proposalsConnectionId={connection?.integration_key === 'imagina_proposals' && actionKey === 'create_proposal' ? connection.id : null}
                />
            ))}

            {(action?.params ?? []).length === 0 && (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Esta acción no pide datos: se ejecuta tal cual está definida.')}
                </p>
            )}

            {/* v0.1.366 — reuniones: dónde quedan el enlace para unirse y el id
                del evento (con el id, otra automatización la reprograma o la cancela). */}
            {(() => {
                const kind = meetingActionKind(connection?.integration_key ?? '', actionKey);
                return kind ? <MeetingSaveFields kind={kind} spec={spec} onChange={onChange} fields={fields} listId={listId} /> : null;
            })()}

            {/* v0.1.512 (ADR-S120) — Imagina Proposals: dónde quedan el id, el número, el enlace y el estado. */}
            {(() => {
                const kind = proposalActionKind(connection?.integration_key ?? '', actionKey);
                return kind ? <ProposalSaveFields kind={kind} spec={spec} onChange={onChange} fields={fields} listId={listId} /> : null;
            })()}

            {/* v0.1.367 — dónde queda el estado de la suscripción en la lista. */}
            {actionKey === 'create_subscription_link' && (connection?.integration_key === 'mercadopago' || connection?.integration_key === 'paypal') && listId && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3" data-testid="imcrm-subscription-link-columns">
                    <p className="imcrm-text-sm imcrm-font-medium">{__('Dónde queda la suscripción')}</p>
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('La suscripción aparece en «Suscripción» de la ficha y en estas columnas de la lista: el estado, el próximo cobro y los rechazos se escriben solos. En un paso siguiente (un WhatsApp o un correo) el link para autorizarla es {{suscripcion.link}}.')}
                    </p>
                    <SubscriptionFieldsEditor listId={listId} fields={fields} />
                </div>
            )}

            {/* v0.1.365 — el link tiene que quedar a la vista: aquí se elige la
                columna donde se guarda (y el estado, la fecha y el monto del pago). */}
            {actionKey === 'create_payment_link' &&
                (connection?.integration_key === 'mercadopago' || connection?.integration_key === 'wompi' || connection?.integration_key === 'paypal') &&
                listId && (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3" data-testid="imcrm-payment-link-columns">
                        <p className="imcrm-text-sm imcrm-font-medium">{__('Dónde queda el link')}</p>
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                            {__('El link aparece en «Cobros» de la ficha del registro y en estas columnas de la lista. Cuando el cliente paga, el estado, la fecha y el monto se escriben solos. En un paso siguiente (un WhatsApp o un correo) el link es {{pago.link}}.')}
                        </p>
                        <CollectionFieldsEditor listId={listId} fields={fields} />
                    </div>
                )}

            <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => run.mutate()}
                    disabled={run.isPending}
                    data-testid="imcrm-connector-action-test"
                >
                    <Send className="imcrm-h-3.5 imcrm-w-3.5" />
                    {run.isPending ? __('Probando…') : __('Probar ahora')}
                </Button>
                <span className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('Usa un registro real de la lista para completar las variables.')}
                </span>
            </div>

            {test && <WebhookTestReport result={test} />}

            <ResponseNameInput spec={spec} onChange={onChange} />
        </div>
    );
}

/** Un campo del formulario, derivado del tipo declarado en la conexión. */
function ConnectorParamField({
    param,
    value,
    fields,
    onChange,
    teamsConnectionId = null,
    subscriptionConnectionId = null,
    proposalsConnectionId = null,
}: {
    param: ConnectorParam;
    value: string;
    fields: FieldEntity[];
    onChange: (next: string) => void;
    /** v0.1.348 — conexión de Teams: el canal se elige de una lista. */
    teamsConnectionId?: number | null;
    /** v0.1.367 — conexión de Mercado Pago en «Crear suscripción»: el plan se elige de una lista. */
    subscriptionConnectionId?: number | null;
    /** v0.1.512 — conexión de Imagina Proposals en «Crear una propuesta»: la plantilla se elige de una lista. */
    proposalsConnectionId?: number | null;
}): JSX.Element {
    const hasOptions = param.type === 'select' && param.options.length > 0;
    // Una opción de lista también puede venir de una variable del registro:
    // el escape existe porque si no, el campo queda en un callejón sin salida.
    const [asTag, setAsTag] = useState(
        () => hasOptions && value !== '' && !param.options.some((o) => o.value === value),
    );

    // v0.1.512 — la plantilla de Imagina Proposals se elige de las de la conexión.
    if (proposalsConnectionId !== null && param.key === 'template_id') {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                    {param.label || param.key}
                    {param.required && <span className="imcrm-text-destructive"> *</span>}
                </Label>
                <ProposalTemplatePicker connectionId={proposalsConnectionId} value={value} onChange={onChange} />
            </div>
        );
    }

    // v0.1.367 — el plan de una suscripción se elige de los de la conexión.
    if (subscriptionConnectionId !== null && param.key === 'plan_id') {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                    {param.label || param.key}
                    {param.required && <span className="imcrm-text-destructive"> *</span>}
                </Label>
                <SubscriptionPlanPicker connectionId={subscriptionConnectionId} value={value} onChange={onChange} />
            </div>
        );
    }

    if (teamsConnectionId !== null && param.key === 'channel') {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                    {param.label || param.key}
                    {param.required && <span className="imcrm-text-destructive"> *</span>}
                </Label>
                <TeamsChannelField connectionId={teamsConnectionId} value={value} onChange={onChange} fields={fields} />
                {value.trim() === '' && param.help !== '' && (
                    <p className="imcrm-text-[11px] imcrm-text-muted-foreground">{param.help}</p>
                )}
            </div>
        );
    }

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
            <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                    {param.label || param.key}
                    {param.required && <span className="imcrm-text-destructive"> *</span>}
                </Label>
                {hasOptions && (
                    <button
                        type="button"
                        className="imcrm-text-[11px] imcrm-text-muted-foreground hover:imcrm-text-foreground"
                        onClick={() => setAsTag((v) => !v)}
                    >
                        {asTag ? __('Elegir de la lista') : __('Usar una variable')}
                    </button>
                )}
            </div>

            {param.type === 'boolean' ? (
                // Vacío vale lo que dice el default (el motor también lo usa así):
                // antes se mostraba «No» y la reunión de Teams o Meet igual se creaba.
                <Select value={value === '' ? (param.default === 'true' ? 'true' : 'false') : value} onChange={(e) => onChange(e.target.value)}>
                    <option value="true">{__('Sí')}</option>
                    <option value="false">{__('No')}</option>
                </Select>
            ) : hasOptions && !asTag ? (
                <Select value={value} onChange={(e) => onChange(e.target.value)}>
                    <option value="">{__('(sin elegir)')}</option>
                    {param.options.map((o) => (
                        <option key={o.value} value={o.value}>
                            {o.label || o.value}
                        </option>
                    ))}
                </Select>
            ) : (
                <MergeTagInput
                    value={value}
                    onChange={onChange}
                    fields={fields}
                    autoGrow={param.type === 'long_text'}
                    placeholder={
                        param.default !== ''
                            ? sprintf(
                                  /* translators: %s: default value */
                                  __('Por defecto: %s'),
                                  param.default,
                              )
                            : param.type === 'number'
                              ? __('0 o {{campo}}')
                              : ''
                    }
                />
            )}

            {teamsConnectionId !== null && param.key === 'chat' && <TeamsChatStatus value={value} />}

            {param.help !== '' && (
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">{param.help}</p>
            )}
        </div>
    );
}

function ConnectionSelect({
    value,
    onChange,
}: {
    value: number | null;
    onChange: (id: number | null) => void;
}): JSX.Element {
    const q = useQuery({
        queryKey: ['connections'],
        queryFn: async () => (await api.get<ConnectionOption[]>('/connections')).data ?? [],
        retry: false,
        staleTime: 60_000,
    });
    // v0.1.203 — sólo las APIs personalizadas: una app de la galería (Slack,
    // Gmail…) se usa con sus acciones ya armadas, no como webhook crudo.
    const options = (q.data ?? []).filter((c) => (c.integration_key ?? null) === null);
    // Una conexión PRIVADA de otra persona no aparece en la lista, pero la
    // acción la sigue usando: decirlo es mejor que mostrar el selector vacío.
    const missing = value !== null && options.length > 0 && !options.some((c) => c.id === value);

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
            <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('Conexión')}</Label>
            <Select
                value={value === null ? '' : String(value)}
                onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
                data-testid="imcrm-action-connection"
            >
                <option value="">{__('Sin conexión (escribir la credencial aquí abajo)')}</option>
                {options.map((c) => (
                    <option key={c.id} value={c.id}>
                        {c.name}
                        {c.secret_state === 'unreadable' ? ` — ${__('credencial ilegible')}` : ''}
                    </option>
                ))}
                {missing && (
                    <option value={String(value)}>
                        {__('Conexión')} #{value} — {__('privada de otra persona')}
                    </option>
                )}
            </Select>
            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                {__('Las conexiones se crean en Ajustes → Conectores. La URL de aquí puede ser relativa a la base de la conexión.')}
            </p>
        </div>
    );
}

interface ConnectionOption {
    id: number;
    name: string;
    secret_state: string;
    /** v0.1.203 — `null` en las APIs personalizadas. */
    integration_key?: string | null;
}

/**
 * Constructor + PROBADOR de webhooks salientes (v0.1.155).
 *
 * Antes esto era una URL y un cuadro de texto para escribir el cuerpo a mano:
 * para pegarle a una API real (un gateway de WhatsApp que pide
 * `application/x-www-form-urlencoded` con `secret`, `account`, `recipient`,
 * `message`) había que adivinar el formato y esperar a que saltara un registro
 * para ver si funcionaba. Ahora: tipo de contenido, filas clave/valor para
 * cuerpo, cabeceras y parámetros de la URL —cada valor con sus variables— y un
 * botón que ejecuta la petición de verdad y muestra qué se mandó y qué
 * contestaron.
 */
function CallWebhookConfig({
    spec,
    onChange,
    fields,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
}): JSX.Element {
    // El contexto trae el ID de la lista; el endpoint acepta id o slug.
    const listId = useContext(AutomationEditorListContext);
    const url = typeof spec.config.url === 'string' ? spec.config.url : '';
    const method = typeof spec.config.method === 'string' ? spec.config.method : 'POST';
    const contentType =
        typeof spec.config.content_type === 'string' &&
        ['json', 'form', 'multipart', 'text', 'xml', 'html'].includes(spec.config.content_type)
            ? spec.config.content_type
            : 'json';
    // text/xml/html se escriben a mano: "una fila por dato" no aplica.
    const rawOnly = contentType === 'text' || contentType === 'xml' || contentType === 'html';
    const rawBody = typeof spec.config.body_template === 'string' ? spec.config.body_template : '';
    const bodyRows = readRows(spec.config.body_params);
    const headerRows = readRows(spec.config.headers);
    const queryRows = readRows(spec.config.query_params);
    const secret = typeof spec.config.secret === 'string' ? spec.config.secret : '';
    // v0.1.196 — con una conexión elegida, la credencial la pone ella y los
    // campos de secreto de la acción dejan de tener sentido.
    const connectionId = Number(spec.config.connection_id) > 0 ? Number(spec.config.connection_id) : null;
    const hasBody = method !== 'GET' && method !== 'HEAD';
    const [showRaw, setShowRaw] = useState(rawBody !== '' && bodyRows.length === 0);
    const [test, setTest] = useState<WebhookTestResult | null>(null);
    const remember = useRememberSample();

    const set = (patch: Record<string, unknown>): void => {
        onChange({ ...spec, config: { ...spec.config, ...patch } });
    };

    const run = useMutation({
        mutationFn: async (): Promise<WebhookTestResult> => {
            const res = await api.post<WebhookTestResult>(
                `/lists/${listId ?? 0}/automations/test-webhook`,
                { config: spec.config },
            );
            return res.data;
        },
        onSuccess: (r) => {
            setTest(r);
            if (r.response) remember?.(r.response.body);
        },
        onError: (err: unknown) =>
            setTest({
                request: { url, method, headers: {}, body: null },
                response: null,
                error: err instanceof Error ? err.message : String(err),
                sample_record_id: null,
            }),
    });

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <ConnectionSelect
                value={connectionId}
                onChange={(id) => set({ connection_id: id })}
            />
            <div className="imcrm-flex imcrm-gap-2 imcrm-items-start">
                <Select
                    value={method}
                    onChange={(e) => set({ method: e.target.value })}
                    aria-label={__('Método HTTP')}
                    className="imcrm-w-28"
                >
                    {['POST', 'GET', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                        <option key={m} value={m}>
                            {m}
                        </option>
                    ))}
                </Select>
                <div className="imcrm-flex-1">
                    <MergeTagInput
                        placeholder="https://api.tu-proveedor.com/enviar"
                        value={url}
                        onChange={(next) => set({ url: next })}
                        fields={fields}
                    />
                </div>
            </div>

            {hasBody && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Tipo de contenido')}
                    </Label>
                    <Select value={contentType} onChange={(e) => set({ content_type: e.target.value })}>
                        <option value="json">JSON (application/json)</option>
                        <option value="form">
                            {__('Datos de formulario codificados (x-www-form-urlencoded)')}
                        </option>
                        <option value="multipart">
                            {__('Form-data (multipart, sólo campos de texto)')}
                        </option>
                        <option value="text">{__('Texto plano (text/plain)')}</option>
                        <option value="xml">XML (application/xml)</option>
                        <option value="html">HTML (text/html)</option>
                    </Select>
                </div>
            )}

            {hasBody && !showRaw && !rawOnly && (
                <KeyValueEditor
                    label={__('Cuerpo — datos que pide la API')}
                    hint={__('Una fila por dato. El valor acepta variables del registro; {{record.id}} es su id (mándalo para que el otro sistema te lo devuelva y un «Webhook entrante» encuentre este registro).')}
                    rows={bodyRows}
                    onChange={(next) => set({ body_params: next })}
                    fields={fields}
                    keyPlaceholder="recipient"
                    valuePlaceholder="{{telefono}}"
                />
            )}
            {hasBody && (showRaw || rawOnly) && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Cuerpo crudo (se manda tal cual)')}
                    </Label>
                    <MergeTagInput
                        rows={3}
                        autoGrow
                        value={rawBody}
                        onChange={(next) => set({ body_template: next })}
                        fields={fields}
                        placeholder='{"id": {{record.id}}, "name": "{{name}}"}'
                    />
                </div>
            )}
            {hasBody && !rawOnly && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="imcrm-w-fit"
                    onClick={() => setShowRaw(!showRaw)}
                >
                    {showRaw ? __('Usar filas clave/valor') : __('Escribir el cuerpo a mano')}
                </Button>
            )}

            <details className="imcrm-group imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-px-3 imcrm-py-2 [&[open]]:imcrm-bg-card">
                <summary className="imcrm-flex imcrm-cursor-pointer imcrm-list-none imcrm-items-center imcrm-gap-2 imcrm-text-[12px] imcrm-font-medium imcrm-text-foreground/80 [&::-webkit-details-marker]:imcrm-hidden">
                    <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground imcrm-transition-transform group-open:imcrm-rotate-90" />
                    <span>{__('Cabeceras, parámetros de la URL y firma')}</span>
                </summary>
                <div className="imcrm-mt-2 imcrm-flex imcrm-flex-col imcrm-gap-3">
                    <KeyValueEditor
                        label={__('Cabeceras (headers)')}
                        hint={__('Por ejemplo Authorization: Bearer tu-token.')}
                        rows={headerRows}
                        onChange={(next) => set({ headers: next })}
                        fields={fields}
                        keyPlaceholder="Authorization"
                        valuePlaceholder="Bearer …"
                    />
                    <KeyValueEditor
                        label={__('Parámetros de la URL (query)')}
                        rows={queryRows}
                        onChange={(next) => set({ query_params: next })}
                        fields={fields}
                        keyPlaceholder="api_key"
                    />
                    {connectionId === null ? (
                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                            <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                                {__('Secreto para firmar (opcional)')}
                            </Label>
                            <Input
                                value={secret}
                                onChange={(e) => set({ secret: e.target.value })}
                                placeholder={__('deja vacío si el destino no verifica firma')}
                            />
                            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                                {__('Se envía la cabecera x-imagina-signature con el HMAC-SHA256 del cuerpo: el destino puede comprobar que el pedido salió de aquí.')}
                            </p>
                            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                                {__('Mejor todavía: guárdalo en una conexión (Ajustes → Conectores) y úsala aquí. Queda cifrado y se rota en un solo lugar.')}
                            </p>
                        </div>
                    ) : (
                        <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                            {__('La credencial y el secreto de firma los pone la conexión elegida arriba. No hace falta escribirlos aquí.')}
                        </p>
                    )}
                </div>
            </details>

            {/* Probador: ejecuta la MISMA petición que hará el motor. */}
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="imcrm-gap-1.5"
                    disabled={run.isPending || url.trim() === '' || listId === undefined}
                    onClick={() => run.mutate()}
                >
                    <Play className="imcrm-h-3.5 imcrm-w-3.5" />
                    {run.isPending ? __('Probando…') : __('Probar ahora')}
                </Button>
                <span className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('Manda la petición de verdad, usando el último registro de la lista para resolver las variables.')}
                </span>
            </div>

            {test && <WebhookTestReport result={test} />}

            <ResponseNameInput spec={spec} onChange={onChange} />
        </div>
    );
}

/**
 * v0.1.288 — Nombre de la respuesta de un webhook o conector: los pasos
 * siguientes la leen como `{{respuestas.<nombre>.body.campo}}` aunque en el
 * medio haya otros webhooks (el último siempre está en `{{webhook…}}`).
 */
function ResponseNameInput({ spec, onChange }: { spec: ActionSpec; onChange: (next: ActionSpec) => void }): JSX.Element {
    const name = typeof spec.config.response_name === 'string' ? spec.config.response_name : '';
    const invalid = name !== '' && !RESPONSE_NAME_RE.test(name);
    return (
        <details className="imcrm-group imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-px-3 imcrm-py-2 [&[open]]:imcrm-bg-card" open={name !== '' || undefined}>
            <summary className="imcrm-flex imcrm-cursor-pointer imcrm-list-none imcrm-items-center imcrm-gap-2 imcrm-text-[12px] imcrm-font-medium imcrm-text-foreground/80 [&::-webkit-details-marker]:imcrm-hidden">
                <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground imcrm-transition-transform group-open:imcrm-rotate-90" />
                <span>{__('Usar la respuesta en los pasos siguientes')}</span>
            </summary>
            <div className="imcrm-mt-2 imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('Los pasos de abajo leen la respuesta de este paso con {{webhook.status}} y {{webhook.body.campo}} (por ejemplo {{webhook.body.data.id}} o {{webhook.body.items.0.precio}}). Si en el medio hay otro webhook, ponle un nombre a éste y úsalo con {{respuestas.nombre.body.campo}}.')}
                </p>
                <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('Nombre de la respuesta (opcional)')}</Label>
                <Input
                    value={name}
                    placeholder="cotizacion"
                    onChange={(e) => {
                        const v = e.target.value.trim().toLowerCase();
                        const config = { ...spec.config };
                        if (v === '') delete config.response_name;
                        else config.response_name = v;
                        onChange({ ...spec, config });
                    }}
                    aria-invalid={invalid || undefined}
                    className={invalid ? 'imcrm-border-destructive' : undefined}
                    data-testid="imcrm-response-name"
                />
                {invalid ? (
                    <span className="imcrm-text-[11px] imcrm-text-destructive">
                        {__('Usa minúsculas, números y guiones bajos, empezando con una letra (máximo 40).')}
                    </span>
                ) : name !== '' ? (
                    <span className="imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">{`{{respuestas.${name}.body…}}`}</span>
                ) : null}
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('Se guardan hasta 64 KB de la respuesta (también si la automatización espera en el medio). Si es más larga se corta, y lo que quede afuera llega vacío.')}
                </p>
            </div>
        </details>
    );
}

/** Resultado del probador: qué se mandó y qué contestaron. */
function WebhookTestReport({ result }: { result: WebhookTestResult }): JSX.Element {
    const status = result.response?.status ?? 0;
    const good = status >= 200 && status < 300;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                {result.error ? (
                    <Badge dot variant="destructive">
                        {__('No se pudo conectar')}
                    </Badge>
                ) : !result.response && result.note ? (
                    <Badge dot variant="secondary">
                        {__('Sin enviar')}
                    </Badge>
                ) : (
                    <Badge dot variant={good ? 'success' : 'warning'}>
                        HTTP {status}
                    </Badge>
                )}
                <span className="imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">
                    {result.request.method} {result.request.url}
                </span>
            </div>
            {result.error && <p className="imcrm-text-sm imcrm-text-destructive">{result.error}</p>}
            {result.note && (
                <p className="imcrm-text-sm imcrm-text-muted-foreground" data-testid="imcrm-test-note">
                    {result.note}
                </p>
            )}
            {result.request.body !== null && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-[11px] imcrm-text-muted-foreground">
                        {__('Se envió')}
                    </Label>
                    <pre className="imcrm-max-h-32 imcrm-overflow-auto imcrm-rounded imcrm-bg-muted/50 imcrm-p-2 imcrm-font-mono imcrm-text-[11px]">
                        {result.request.body}
                    </pre>
                </div>
            )}
            {result.response && result.response.body !== '' && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label className="imcrm-text-[11px] imcrm-text-muted-foreground">
                        {__('Respondió')}
                    </Label>
                    <pre className="imcrm-max-h-32 imcrm-overflow-auto imcrm-rounded imcrm-bg-muted/50 imcrm-p-2 imcrm-font-mono imcrm-text-[11px]">
                        {result.response.body}
                    </pre>
                </div>
            )}
            {result.sample_record_id === null && (
                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('La lista no tiene registros: las variables se resolvieron vacías.')}
                </p>
            )}
        </div>
    );
}


/**
 * v0.1.288 — Dentro de un bucle, las condiciones pueden mirar también el
 * registro VINCULADO de esa vuelta (`item.<slug>`).
 */
export function useConditionFields(fields: FieldEntity[]): FieldEntity[] {
    const item = useLoopItem();
    const flow = useAutomationFlow();
    const listId = useAutomationListId();
    // C5 — después de «Esperar aprobación» (o en el disparador de una
    // aprobación) se puede preguntar por el resultado.
    const approvals = flow !== null && (flow.triggerType === 'approval_resolved' || actionsUseApprovals(flow.actions));
    return useMemo(() => {
        const base = approvals ? [...fields, approvalResultConditionField(listId ?? 0)] : fields;
        if (!item) return base;
        const extra = item.fields
            .filter((f) => f.type !== 'relation')
            .map((f) => ({ ...f, slug: `item.${f.slug}`, label: `${item.listName} · ${f.label}` }));
        return [...base, ...extra];
    }, [fields, item, approvals, listId]);
}

/** C5 — «Pedir aprobación» (la nota admite variables). */
function RequestApprovalHost({ spec, onChange, fields }: ActionConfigEditorProps): JSX.Element {
    return (
        <RequestApprovalConfig
            listId={useAutomationListId()}
            spec={spec}
            onChange={onChange}
            renderNote={(value, set) => (
                <MergeTagInput value={value} onChange={set} fields={fields} rows={2} autoGrow placeholder={__('Por ejemplo: gasto de {{monto|moneda}} de {{solicitante.nombre}}')} />
            )}
        />
    );
}

/** E6 — «Pedirle a un agente». */
function AskAgentHost({ spec, onChange, fields }: ActionConfigEditorProps): JSX.Element {
    return (
        <AskAgentConfig
            listId={useAutomationListId()}
            spec={spec}
            onChange={onChange}
            renderInstruction={(value, set) => (
                <MergeTagInput value={value} onChange={set} fields={fields} rows={2} autoGrow placeholder={__('Por ejemplo: el cliente escribió {{asunto}}; fíjate si es urgente.')} />
            )}
        />
    );
}

/** C5 — «Esperar aprobación». */
function WaitApprovalHost({ spec, onChange }: ActionConfigEditorProps): JSX.Element {
    return <WaitApprovalConfig listId={useAutomationListId()} spec={spec} onChange={onChange} insideLoop={useLoopItem() !== null} />;
}

const WAIT_UNIT_LABELS: Record<(typeof WAIT_UNITS)[number], string> = {
    minutes: 'minutos',
    hours: 'horas',
    days: 'días',
};

const WAIT_MODE_TAB_LABELS: Record<WaitMode, string> = {
    duration: 'Un tiempo',
    until_field: 'Hasta una fecha del registro',
    business_day: 'Hasta un día laborable',
    business_hours: 'Hasta el horario laboral',
};

/**
 * v0.1.467 (E8) — «Hasta un día laborable» / «Hasta el horario laboral»: qué
 * hace cada una, la hora opcional y el horario de la empresa en una línea (con
 * el atajo para cambiarlo, en otra pestaña: aquí hay cambios sin guardar).
 */
function BusinessWaitFields({ mode, atTime, onAtTime }: { mode: 'business_day' | 'business_hours'; atTime: string | null; onAtTime: (v: string | null) => void }): JSX.Element {
    const q = useCompanyHours();
    const format = getTenantFormat().time_format;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-text-sm" data-tour="automation-wait-business" data-testid="imcrm-wait-business">
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {mode === 'business_hours'
                    ? __('Si la empresa está trabajando, sigue en el acto. Si no (de noche, el fin de semana o un festivo), espera a que vuelva a abrir.')
                    : __('Si hoy es día laborable, sigue en el acto. Si es fin de semana o festivo, espera al próximo día laborable.')}
            </p>
            {mode === 'business_day' && (
                <label className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                    <input type="checkbox" checked={atTime !== null} onChange={(e) => onAtTime(e.target.checked ? '09:00' : null)} data-testid="imcrm-wait-at-time-toggle" />
                    <span>{__('Ese día, a una hora fija (si no, a la hora en que abre)')}</span>
                    {atTime !== null && (
                        <Input type="time" className="imcrm-w-28" value={atTime} onChange={(e) => onAtTime(e.target.value || '09:00')} data-testid="imcrm-wait-at-time" />
                    )}
                </label>
            )}
            <p className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-0.5 imcrm-text-xs" data-testid="imcrm-wait-company-hours">
                <span className="imcrm-text-muted-foreground">{__('Horario de la empresa:')}</span>
                <span className="imcrm-font-medium">{q.data ? describeCompanyHours(q.data.hours, format) : q.isLoading ? __('cargando…') : __('el de fábrica (lun a vie 8:00–17:00)')}</span>
                <a href="/settings?s=horario" target="_blank" rel="noreferrer" className="imcrm-text-primary hover:imcrm-underline" data-testid="imcrm-wait-company-hours-link">
                    {__('Cambiarlo en Ajustes → Horario laboral')}
                </a>
            </p>
        </div>
    );
}

/**
 * v0.1.288 — «Esperar»: un tiempo fijo o hasta una fecha del registro (con
 * desplazamiento y hora fija en la zona de la empresa). La corrida queda en
 * pausa y sigue sola; al terminar se vuelve a leer el registro. v0.1.467 suma
 * «hasta un día laborable» y «hasta el horario laboral» (el de la empresa).
 */
function WaitConfig({ spec, onChange, fields }: ActionConfigEditorProps): JSX.Element {
    const cfg = spec.config;
    const w = readWaitConfig(cfg);
    const item = useLoopItem();
    const condFields = useConditionFields(fields);
    const dateFields = fields.filter((f) => f.type === 'date' || f.type === 'datetime');
    const set = (patch: Record<string, unknown>): void => {
        const config = { ...cfg, ...patch };
        for (const [k, v] of Object.entries(patch)) if (v === undefined) delete config[k];
        onChange({ ...spec, config });
    };
    const fieldLabel = dateFields.find((f) => f.slug === w.dateField)?.label;
    const problem = waitConfigProblem(cfg);
    const tz = getTenantTimeZone();
    const hasTime = typeof cfg.at_time === 'string' && cfg.at_time !== '';
    const resumeCond = cfg.resume_condition as ConditionRule[] | Record<string, unknown> | undefined;
    const resumeCount = Array.isArray(resumeCond) ? resumeCond.length : resumeCond ? Object.keys(resumeCond).length : 0;

    if (item !== null) {
        return (
            <p className="imcrm-rounded-md imcrm-bg-destructive/10 imcrm-p-2 imcrm-text-xs imcrm-text-destructive">
                {__('No se puede esperar dentro de «Repetir por cada registro vinculado»: la espera pausaría la vuelta de un solo vinculado. Pon la espera antes o después de la repetición.')}
            </p>
        );
    }

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="imcrm-wait-config">
            <div className="imcrm-inline-flex imcrm-w-fit imcrm-max-w-full imcrm-flex-wrap imcrm-gap-0.5 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-p-0.5" role="tablist" data-tour="automation-wait-mode">
                {WAIT_MODES.map((m) => (
                    <button
                        key={m}
                        type="button"
                        role="tab"
                        aria-selected={w.mode === m}
                        onClick={() => set({ mode: m })}
                        className={
                            w.mode === m
                                ? 'imcrm-rounded-md imcrm-bg-card imcrm-px-2.5 imcrm-py-1 imcrm-text-[12px] imcrm-font-medium imcrm-shadow-imcrm-sm'
                                : 'imcrm-rounded-md imcrm-px-2.5 imcrm-py-1 imcrm-text-[12px] imcrm-text-muted-foreground hover:imcrm-text-foreground'
                        }
                        data-testid={`imcrm-wait-mode-${m}`}
                    >
                        {__(WAIT_MODE_TAB_LABELS[m])}
                    </button>
                ))}
            </div>

            {isBusinessWaitMode(w.mode) ? (
                <BusinessWaitFields mode={w.mode} atTime={hasTime ? String(cfg.at_time) : null} onAtTime={(v) => set({ at_time: v ?? undefined })} />
            ) : w.mode === 'duration' ? (
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                    <span>{__('Esperar')}</span>
                    <Input
                        type="number"
                        min={1}
                        className="imcrm-w-24"
                        value={typeof cfg.amount === 'number' || typeof cfg.amount === 'string' ? String(cfg.amount) : ''}
                        onChange={(e) => set({ amount: e.target.value === '' ? undefined : Number(e.target.value) })}
                        aria-label={__('Cuánto esperar')}
                        data-testid="imcrm-wait-amount"
                    />
                    <Select className="imcrm-w-auto" value={w.unit} onChange={(e) => set({ unit: e.target.value })} aria-label={__('Unidad')} data-testid="imcrm-wait-unit">
                        {WAIT_UNITS.map((u) => (
                            <option key={u} value={u}>
                                {__(WAIT_UNIT_LABELS[u])}
                            </option>
                        ))}
                    </Select>
                </div>
            ) : (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-text-sm">
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                        <Input
                            type="number"
                            min={0}
                            className="imcrm-w-20"
                            value={typeof cfg.offset_amount === 'number' || typeof cfg.offset_amount === 'string' ? String(cfg.offset_amount) : '0'}
                            onChange={(e) => set({ offset_amount: e.target.value === '' ? 0 : Number(e.target.value) })}
                            aria-label={__('Desplazamiento')}
                            data-testid="imcrm-wait-offset"
                        />
                        <Select className="imcrm-w-auto" value={w.offsetUnit} onChange={(e) => set({ offset_unit: e.target.value })} aria-label={__('Unidad del desplazamiento')}>
                            {WAIT_UNITS.map((u) => (
                                <option key={u} value={u}>
                                    {__(WAIT_UNIT_LABELS[u])}
                                </option>
                            ))}
                        </Select>
                        <Select className="imcrm-w-auto" value={w.offsetDirection} onChange={(e) => set({ offset_direction: e.target.value })} aria-label={__('Antes o después')} data-testid="imcrm-wait-direction">
                            <option value="before">{__('antes de')}</option>
                            <option value="after">{__('después de')}</option>
                        </Select>
                        <Select className="imcrm-w-auto imcrm-min-w-[10rem]" value={w.dateField} onChange={(e) => set({ date_field: e.target.value })} aria-label={__('Campo de fecha')} data-testid="imcrm-wait-field">
                            <option value="">{__('— Campo de fecha —')}</option>
                            {dateFields.map((f) => (
                                <option key={f.id} value={f.slug}>
                                    {f.label}
                                </option>
                            ))}
                        </Select>
                    </div>
                    {dateFields.length === 0 && (
                        <p className="imcrm-text-xs imcrm-text-amber-700 dark:imcrm-text-amber-400">{__('Esta lista no tiene campos de fecha.')}</p>
                    )}
                    <label className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                        <input
                            type="checkbox"
                            checked={hasTime}
                            onChange={(e) => set({ at_time: e.target.checked ? '09:00' : undefined })}
                            data-testid="imcrm-wait-at-time-toggle"
                        />
                        <span>{__('A una hora fija de ese día')}</span>
                        {hasTime && (
                            <Input
                                type="time"
                                className="imcrm-w-28"
                                value={String(cfg.at_time)}
                                onChange={(e) => set({ at_time: e.target.value })}
                                data-testid="imcrm-wait-at-time"
                            />
                        )}
                    </label>
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Si la fecha cambia mientras espera, la espera se mueve sola. Si el campo está vacío, la automatización termina aquí.')}
                    </p>
                </div>
            )}

            <p className="imcrm-rounded-md imcrm-bg-muted/50 imcrm-px-3 imcrm-py-2 imcrm-text-[12px]" data-testid="imcrm-wait-summary">
                {problem ?? `${describeWait(cfg, fieldLabel)}.`}{' '}
                <span className="imcrm-text-muted-foreground">
                    {tz ? sprintf(__('Las horas son las de %s.'), timeZoneLabel(tz)) : __('La empresa no tiene zona horaria: las horas se toman en UTC.')}
                </span>
            </p>

            <details className="imcrm-group imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-px-3 imcrm-py-2.5 [&[open]]:imcrm-bg-card" open={resumeCount > 0 || undefined}>
                <summary className="imcrm-flex imcrm-cursor-pointer imcrm-list-none imcrm-items-center imcrm-gap-2 imcrm-text-[12px] imcrm-font-medium imcrm-text-foreground/80 [&::-webkit-details-marker]:imcrm-hidden">
                    <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground imcrm-transition-transform group-open:imcrm-rotate-90" />
                    <span>{__('Continuar sólo si… (opcional)')}</span>
                    {resumeCount > 0 && (
                        <Badge variant="default" className="imcrm-ml-auto">
                            {resumeCount}
                        </Badge>
                    )}
                </summary>
                <div className="imcrm-mt-3">
                    <ConditionEditor
                        value={resumeCond}
                        onChange={(next) => set({ resume_condition: next.length > 0 ? next : undefined })}
                        fields={condFields}
                        helperText={__('Al terminar la espera se vuelve a leer el registro: si ya no cumple TODAS estas condiciones (por ejemplo, la factura ya se pagó), la automatización termina ahí.')}
                    />
                </div>
            </details>

            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                {__('Mientras espera, la corrida aparece «En espera» en el historial y se puede cancelar. Si se borra el registro o se pausa la automatización, la espera se cancela (y no se retoma al reactivarla).')}
            </p>
        </div>
    );
}

/**
 * v0.1.288 — «Repetir por cada registro vinculado»: la relación (en
 * cualquier sentido), un filtro opcional sobre la otra lista y los pasos que
 * corren una vez por cada vinculado.
 */
function ForEachLinkedConfig({
    spec,
    onChange,
    fields,
    actionsCatalog,
    nestedInline = true,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
    actionsCatalog: ActionMeta[];
    nestedInline?: boolean;
}): JSX.Element {
    const listId = useAutomationListId();
    const paths = useRelationPaths(listId);
    const relId = Number(spec.config.relation_field_id) || 0;
    const path = paths.data?.find((p) => p.relation_field_id === relId) ?? null;
    const other = useFields(path?.other_list_id);
    const filter = (spec.config.filter_tree as FilterTree | null | undefined) ?? null;
    const inner: ActionSpec[] = Array.isArray(spec.config.actions) ? (spec.config.actions as ActionSpec[]) : [];
    const stepPath = useStepPath() ?? [];
    const set = (patch: Record<string, unknown>): void => {
        const config = { ...spec.config, ...patch };
        for (const [k, v] of Object.entries(patch)) if (v === undefined) delete config[k];
        onChange({ ...spec, config });
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="imcrm-for-each-config">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('Por cada registro vinculado de')}</Label>
                <Select
                    value={relId > 0 ? String(relId) : ''}
                    onChange={(e) => set({ relation_field_id: e.target.value === '' ? undefined : Number(e.target.value), filter_tree: undefined })}
                    data-testid="imcrm-for-each-relation"
                >
                    <option value="">{__('— Elige la relación —')}</option>
                    {(paths.data ?? []).map((p) => (
                        <option key={`${p.relation_field_id}`} value={p.relation_field_id}>
                            {p.direction === 'forward'
                                ? sprintf(__('%1$s (campo «%2$s» de esta lista)'), p.other_list_name, p.relation_label)
                                : sprintf(__('%1$s (los que apuntan aquí por «%2$s»)'), p.other_list_name, p.relation_label)}
                        </option>
                    ))}
                </Select>
                {!paths.isLoading && (paths.data ?? []).length === 0 && (
                    <p className="imcrm-text-xs imcrm-text-amber-700 dark:imcrm-text-amber-400">
                        {__('Esta lista no está vinculada con ninguna otra: agrega un campo «Relación» para poder repetir por sus registros.')}
                    </p>
                )}
            </div>

            {path && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                    <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                        <input
                            type="checkbox"
                            checked={filter !== null}
                            onChange={(e) => set({ filter_tree: e.target.checked ? emptyTree() : undefined })}
                            data-testid="imcrm-for-each-has-filter"
                        />
                        {sprintf(__('Sólo los de «%s» que cumplan…'), path.other_list_name)}
                    </label>
                    {filter !== null && (
                        <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-2">
                            <FilterGroupView
                                root={filter}
                                path={[]}
                                fields={other.data ?? []}
                                listId={path.other_list_id}
                                onRootChange={(next) => set({ filter_tree: next })}
                            />
                        </div>
                    )}
                </div>
            )}

            {nestedInline && (
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-border-info/30 imcrm-bg-info/5 imcrm-p-3.5">
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                    <Badge variant="default" dot>
                        <Repeat className="imcrm-mr-1 imcrm-inline imcrm-h-3 imcrm-w-3" />
                        {__('Por cada uno')}
                    </Badge>
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground">
                        {path
                            ? sprintf(__('Estos pasos corren una vez por cada registro de «%s». Usa {{item.campo}} para sus datos.'), path.other_list_name)
                            : __('Elige la relación para armar los pasos que se repiten.')}
                    </p>
                </div>
                <LoopItemProvider listId={listId} relationFieldId={relId}>
                    <ActionsEditor
                        value={inner}
                        onChange={(next) => set({ actions: next })}
                        actionsCatalog={actionsCatalog}
                        fields={fields}
                        seqPath={[...stepPath, 'each']}
                    />
                </LoopItemProvider>
            </div>
            )}

            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                {sprintf(
                    __('Procesa hasta %d vinculados por corrida (si hay más, queda anotado en el historial). Dentro de la repetición no se puede esperar ni repetir otra vez.'),
                    FOR_EACH_MAX_ITEMS,
                )}
            </p>
        </div>
    );
}

function JsonConfigFallback({
    spec,
    onChange,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
}): JSX.Element {
    const [text, setText] = useState(() => JSON.stringify(spec.config, null, 2));
    const [parseError, setParseError] = useState<string | null>(null);

    const commit = (): void => {
        try {
            const parsed = JSON.parse(text);
            if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                throw new Error('config debe ser un objeto JSON');
            }
            onChange({ ...spec, config: parsed as Record<string, unknown> });
            setParseError(null);
        } catch (err) {
            if (err instanceof Error) setParseError(err.message);
        }
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
            <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Configuración (JSON)')}
            </Label>
            <Textarea
                rows={4}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={commit}
                spellCheck={false}
                className="imcrm-font-mono imcrm-text-xs"
            />
            {parseError && <p className="imcrm-text-xs imcrm-text-destructive">{parseError}</p>}
        </div>
    );
}
