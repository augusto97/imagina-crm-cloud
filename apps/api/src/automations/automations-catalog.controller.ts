import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import {
    automationsActiveInputSchema,
    type ActionMeta,
    type AutomationOverview,
    type AutomationRun,
    type AutomationsActiveInput,
    type AutomationsActiveResult,
    type HookCapture,
    type TriggerMeta,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import { TenantGuard } from '../tenancy/tenant.guard';
import { ConnectorsService } from '../connectors/connectors.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AutomationOverviewService } from './automation-overview.service';
import { AutomationsService } from './automations.service';
import { aclOf } from '../tenancy/acl-of';
import { PlanModule } from '../tenancy/plan-module.decorator';

/**
 * Catálogo de triggers/acciones (para el editor del plugin) + runs por id.
 * El editor renderiza formularios HARDCODED por tipo; el catálogo sólo provee
 * la lista (slug + label + event) para los dropdowns. `config_schema` va vacío.
 */
const TRIGGERS: TriggerMeta[] = [
    { slug: 'record_created', label: 'Cuando se crea un registro', event: 'imagina_crm/record_created', config_schema: {} },
    { slug: 'record_updated', label: 'Cuando se actualiza un registro', event: 'imagina_crm/record_updated', config_schema: {} },
    { slug: 'field_changed', label: 'Cuando cambia un campo', event: 'imagina_crm/record_updated', config_schema: {} },
    { slug: 'due_date_reached', label: 'Cuando se alcanza una fecha', event: 'imagina_crm/scheduled_tick', config_schema: {} },
    { slug: 'scheduled', label: 'En un horario', event: 'imagina_crm/scheduled_tick', config_schema: {} },
    { slug: 'incoming_webhook', label: 'Webhook entrante (URL pública)', event: 'imagina_crm/incoming_webhook', config_schema: {} },
    // v0.1.251 — un cliente pagó un link de Mercado Pago o Wompi del registro.
    { slug: 'payment_received', label: 'Cuando se recibe un pago', event: 'imagina_crm/payment_received', config_schema: {} },
    // v0.1.367 — una suscripción de Mercado Pago del registro cambió (cobro, rechazo, mora, vencimiento…).
    { slug: 'subscription_event', label: 'Cuando cambia una suscripción', event: 'imagina_crm/subscription_event', config_schema: {} },
    { slug: 'form_submitted', label: 'Cuando se envía un formulario', event: 'imagina_crm/form_submitted', config_schema: {} },
    // Campo «Botón» — alguien presionó un botón del registro (todos o uno).
    { slug: 'button_pressed', label: 'Al presionar el botón', event: 'imagina_crm/button_pressed', config_schema: {} },
    // C5 — una solicitud de aprobación del registro se resolvió.
    { slug: 'approval_resolved', label: 'Cuando se aprueba o se rechaza', event: 'imagina_crm/approval_resolved', config_schema: {} },
    // A9 — un checklist del registro quedó completo (uno por nombre o todos).
    { slug: 'checklist_completed', label: 'Cuando se completa un checklist', event: 'imagina_crm/checklist_completed', config_schema: {} },
    // D5 — una cita de una página de agenda se agendó, se reprogramó o se canceló.
    { slug: 'booking_event', label: 'Cuando se agenda, reprograma o cancela una cita', event: 'imagina_crm/booking_event', config_schema: {} },
    // D3 — un contacto escribió por WhatsApp oficial (el registro ya se encontró o creó).
    { slug: 'whatsapp_message_received', label: 'Cuando llega un mensaje de WhatsApp', event: 'imagina_crm/whatsapp_message_received', config_schema: {} },
    // v0.1.402 — algo que avisa Whats: el estado de lo enviado, un contacto, una conversación, una calificación, un clic, un formulario.
    { slug: 'whats_event', label: 'Cuando pasa algo en Whats', event: 'imagina_crm/whats_event', config_schema: {} },
    // v0.1.513 (ADR-S120) — un aviso de Proposals (se envió, se vio, se aceptó, se firmó, se pagó…).
    { slug: 'proposal_event', label: 'Cuando pasa algo en Proposals', event: 'imagina_crm/proposal_event', config_schema: {} },
    // D2 — llegó un correo al buzón de soporte (ticket nuevo o respuesta del cliente).
    { slug: 'email_received', label: 'Cuando llega un correo', event: 'imagina_crm/email_received', config_schema: {} },
    // E5 — un SLA de la mesa de ayuda entró en riesgo o se venció.
    { slug: 'sla_alert', label: 'Cuando un SLA está en riesgo o se vence', event: 'imagina_crm/sla_alert', config_schema: {} },
    // v0.1.444 — alguien (del equipo o el cliente) agregó un comentario al registro.
    { slug: 'comment_added', label: 'Cuando se agrega un comentario', event: 'imagina_crm/comment_added', config_schema: {} },
    // v0.1.447 — una firma electrónica del registro: se pidió, alguien firmó, firmaron todos, no quiso firmar…
    { slug: 'signature_event', label: 'Cuando cambia una firma', event: 'imagina_crm/signature_event', config_schema: {} },
    // v0.1.455 — un registro EMPIEZA a cumplir una condición (por una edición o por el paso del tiempo).
    { slug: 'record_matches', label: 'Cuando un registro empieza a cumplir una condición', event: 'imagina_crm/record_matches', config_schema: {} },
    // v0.1.455 — se subió un archivo a un campo de archivos del registro.
    { slug: 'file_added', label: 'Cuando se sube un archivo', event: 'imagina_crm/file_added', config_schema: {} },
];

const ACTIONS: ActionMeta[] = [
    { slug: 'send_email', label: 'Enviar email', config_schema: {} },
    { slug: 'call_webhook', label: 'Llamar webhook externo', config_schema: {} },
    { slug: 'update_field', label: 'Actualizar un campo', config_schema: {} },
    { slug: 'create_record', label: 'Crear un registro', config_schema: {} },
    // v0.1.444 — buscar registros (en esta u otra lista) y crear o actualizar uno por un dato.
    { slug: 'find_records', label: 'Buscar registros', config_schema: {} },
    { slug: 'upsert_record', label: 'Crear o actualizar un registro', config_schema: {} },
    // v0.1.455 — copiar el registro a otra lista, asignar por turno y avisar en la app.
    { slug: 'copy_record', label: 'Copiar a otra lista', config_schema: {} },
    { slug: 'assign_round_robin', label: 'Asignar por turno', config_schema: {} },
    { slug: 'notify_in_app', label: 'Avisar en la app', config_schema: {} },
    // v0.1.466 — un comentario en el registro, firmado por la automatización.
    { slug: 'add_comment', label: 'Agregar un comentario', config_schema: {} },
    { slug: 'bulk_edit', label: 'Editar en lote', config_schema: {} },
    // v0.1.266 — un PDF con una plantilla de documento (cuenta de cobro, recibo).
    { slug: 'generate_pdf', label: 'Generar un PDF', config_schema: {} },
    // v0.1.447 — mandar a firmar un documento (plantilla o PDF del registro).
    { slug: 'request_signature', label: 'Pedir firma de un documento', config_schema: {} },
    { slug: 'if_else', label: 'Si / sino (condicional)', config_schema: {} },
    // v0.1.460 — varias ramas según el valor de un campo o una variable.
    { slug: 'switch', label: 'Según el valor de…', config_schema: {} },
    // v0.1.466 — seguir sólo si se cumple una condición; si no, termina ahí.
    { slug: 'stop_unless', label: 'Comprobar y detener', config_schema: {} },
    // v0.1.460 — pedirle algo a la IA y usar su respuesta en los pasos siguientes.
    { slug: 'ask_ai', label: 'Preguntarle a la IA', config_schema: {} },
    // v0.1.288 — esperar un tiempo o hasta una fecha, y repetir por cada vinculado.
    { slug: 'wait', label: 'Esperar', config_schema: {} },
    { slug: 'for_each_linked', label: 'Repetir por cada registro vinculado', config_schema: {} },
    // C5 — aprobaciones: pedir una y esperar a que se resuelva.
    { slug: 'request_approval', label: 'Pedir aprobación', config_schema: {} },
    { slug: 'wait_approval', label: 'Esperar aprobación', config_schema: {} },
    // C6 — las subtareas (y checklists) de una plantilla de registro sobre el registro.
    { slug: 'create_subtasks_from_template', label: 'Crear subtareas desde una plantilla', config_schema: {} },
    // D2 — responder por correo al hilo del ticket (mesa de ayuda).
    { slug: 'reply_email', label: 'Responder por correo al hilo del registro', config_schema: {} },
    // E6 — pedirle a un agente de IA que trabaje sobre el registro.
    { slug: 'ask_agent', label: 'Pedirle a un agente', config_schema: {} },
];

@PlanModule('automations')
@Controller()
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class AutomationsCatalogController {
    constructor(
        private readonly automations: AutomationsService,
        private readonly connectors: ConnectorsService,
        private readonly overviewSvc: AutomationOverviewService,
    ) {}

    /** v0.1.521 (E8) — Todas las de la empresa, con su última corrida y cuánto corren. */
    @Get('automations')
    @RequireCapability('manage_automations')
    overview(@Req() req: FastifyRequest): Promise<AutomationOverview> {
        return this.overviewSvc.overview(req.tenant!.tenantId, { userId: req.authUserId as number, role: req.tenant!.role, ...aclOf(req) });
    }

    /** v0.1.521 — Pausar o activar varias, de cualquier lista. */
    @Post('automations/active')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    setActive(@Req() req: FastifyRequest, @Body(new ZodValidationPipe(automationsActiveInputSchema)) input: AutomationsActiveInput): Promise<AutomationsActiveResult> {
        const viewer = { userId: req.authUserId as number, role: req.tenant!.role, ...aclOf(req) };
        return this.overviewSvc.setActive(req.tenant!.tenantId, viewer, input, (req.authUserId as number | undefined) ?? null);
    }

    @Get('triggers')
    @RequireCapability('manage_automations')
    triggers(): { data: TriggerMeta[] } {
        return { data: TRIGGERS };
    }

    /**
     * v0.1.198 — el catálogo deja de ser una constante: además de los 5 tipos
     * fijos devuelve UNA entrada por acción con nombre de cada conector visible
     * ("Enviar WhatsApp" de «Gateway»). El menú del editor deja de preguntar
     * "¿qué tipo de acción?" para ofrecer directamente lo que la empresa
     * conectó, que es lo que pasa en Zapier y en n8n.
     */
    @Get('actions')
    @RequireCapability('manage_automations')
    async actions(@Req() req: FastifyRequest): Promise<{ data: ActionMeta[] }> {
        const tenant = req.tenant!;
        const connections = await this.connectors.list(
            tenant.tenantId,
            req.authUserId as number,
            tenant.role,
        );
        const fromConnectors: ActionMeta[] = [];
        for (const conn of connections) {
            for (const action of conn.actions) {
                fromConnectors.push({
                    slug: 'connector_action',
                    label: action.label,
                    config_schema: {},
                    connector: {
                        connection_id: conn.id,
                        connection_name: conn.name,
                        action_key: action.key,
                        description: action.description,
                        integration_key: conn.integration_key,
                    },
                });
            }
        }
        return { data: [...ACTIONS, ...fromConnectors] };
    }

    /** Runs por automation id (ruta que usa el editor del fork, sin lista). */
    @Get('automations/:id/runs')
    @RequireCapability('manage_automations')
    runs(
        @Req() req: FastifyRequest,
        @Param('id', ParseIntPipe) id: number,
        @Query('cursor') cursor?: string,
    ): Promise<{ data: AutomationRun[]; meta: { next_cursor: string | null } }> {
        return this.automations.runsById(
            req.tenant!.tenantId,
            id,
            { cursor: cursor ? Number(cursor) : undefined },
            { userId: req.authUserId as number, role: req.tenant!.role, ...aclOf(req) },
        );
    }

    /** v0.1.288 — «Cancelar espera» de una corrida en pausa (desde el historial). */
    @Post('automations/:id/runs/:runId/cancel')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    cancelRun(
        @Req() req: FastifyRequest,
        @Param('id', ParseIntPipe) id: number,
        @Param('runId', ParseIntPipe) runId: number,
    ): Promise<{ cancelled: boolean }> {
        return this.automations.cancelWaitingRun(req.tenant!.tenantId, id, runId, req.authUserId as number);
    }

    /**
     * v0.1.111 — capturas de prueba del webhook entrante (últimos POST
     * recibidos en la URL pública), para el panel "Probar" del editor.
     */
    @Get('automations/:id/hook-captures')
    @RequireCapability('manage_automations')
    hookCaptures(
        @Req() req: FastifyRequest,
        @Param('id', ParseIntPipe) id: number,
        @Query() query: Record<string, string | undefined>,
    ): Promise<{ data: HookCapture[] }> {
        // v0.1.399 — con `record_mode` (y la búsqueda que se está editando),
        // cada captura dice qué registro encontraría o si crearía uno.
        const preview =
            typeof query.record_mode === 'string'
                ? {
                      record_mode: query.record_mode,
                      match: query.match_by === 'field' ? { by: 'field', field: query.match_field ?? '' } : { by: 'record_id' },
                      ...(query.match_key ? { match_key: query.match_key } : {}),
                  }
                : undefined;
        return this.automations
            .hookCaptures(req.tenant!.tenantId, id, preview, { userId: req.authUserId as number, role: req.tenant!.role, ...aclOf(req) })
            .then((data) => ({ data }));
    }

    /** v0.1.399 — secreto opcional del webhook entrante (sólo se ve al crearlo). */
    @Get('automations/:id/hook-secret')
    @RequireCapability('manage_automations')
    hookSecret(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<{ data: { enabled: boolean; hint: string | null } }> {
        return this.automations.hookSecretStatus(req.tenant!.tenantId, id).then((data) => ({ data }));
    }

    @Post('automations/:id/hook-secret')
    @HttpCode(200)
    @RequireCapability('manage_automations')
    setHookSecret(
        @Req() req: FastifyRequest,
        @Param('id', ParseIntPipe) id: number,
        @Body() body: { secret?: unknown } | undefined,
    ): Promise<{ data: { secret: string; hint: string } }> {
        const secret = typeof body?.secret === 'string' ? body.secret : undefined;
        return this.automations.setHookSecret(req.tenant!.tenantId, id, secret, (req.authUserId as number | undefined) ?? null).then((data) => ({ data }));
    }

    @Delete('automations/:id/hook-secret')
    @RequireCapability('manage_automations')
    clearHookSecret(@Req() req: FastifyRequest, @Param('id', ParseIntPipe) id: number): Promise<{ data: { enabled: false } }> {
        return this.automations.clearHookSecret(req.tenant!.tenantId, id, (req.authUserId as number | undefined) ?? null).then(() => ({ data: { enabled: false as const } }));
    }
}

/** E6 — el historial de los agentes de IA nombra el disparador con este mismo catálogo. */
export { TRIGGERS as AUTOMATION_TRIGGERS };
