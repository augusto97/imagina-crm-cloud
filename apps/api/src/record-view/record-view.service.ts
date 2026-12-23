import { Injectable, Logger, Optional } from '@nestjs/common';
import {
    INTEGRATED_LAYOUT_RELATIONS,
    integratedLayoutFlavor,
    integratedRecordLayout,
    layoutDataBlocks,
    layoutDataSig,
    listRecordsQuerySchema,
    pickStatusField,
    statusTimeSpans,
    readRecordLayoutV3,
    RECORD_VIEW_ACTIVITY_LIMIT,
    RECORD_VIEW_COMMENTS_LIMIT,
    RECORD_VIEW_BACKLINK_ROWS,
    RECORD_VIEW_LINKED_LISTS,
    RECORD_VIEW_SUBTASKS,
    toLayoutFieldLite,
    type RecordViewBundle,
    type RelationPath,
} from '@imagina-base/shared';
import { ActivityService } from '../activity/activity.service';
import { AgentProposalsService } from '../ai-agents/agent-proposals.service';
import { CollectionsService } from '../collections/collections.service';
import { CommentsService } from '../comments/comments.service';
import { DataConsentService } from '../data-consent/data-consent.service';
import { mapLimit } from '../common/map-limit';
import { RecordLayoutDataService } from '../dashboards/record-layout-data.service';
import { DocumentsService } from '../documents/documents.service';
import { FieldsService } from '../fields/fields.service';
import { GuestsService } from '../guests/guests.service';
import { ListsService } from '../lists/lists.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { DependenciesService } from '../records/dependencies.service';
import { ChecklistsService } from '../checklists/checklists.service';
import { RecordsService, type Actor } from '../records/records.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TimeTrackingService } from '../time-tracking/time-tracking.service';
import {
    aclExtras,
    effectivePermissions,
    guestExtraHidden,
    guestSafeListSettings,
    memberListSettings,
    myListAccess,
    sharesInList,
    withDependentComputed,
} from '../lists/list-acl';
import { can } from '../authz/can';

/** Piezas que se piden en paralelo, con tope (el pool de conexiones es compartido). */
const PARALLEL = 4;

/**
 * Bundle de la ficha de un registro (regla de oro nº 8).
 *
 * Abrir el modal del registro disparaba ~11 requests (y un N+1 por cada lista
 * vinculada en «Vinculados»); la ficha diseñada era una cascada de 4-5 pasos
 * (lista → campos + registro → relaciones → campos del otro lado → datos de
 * los bloques). Aquí sale TODO en uno, con las MISMAS funciones que usan los
 * endpoints sueltos — así el ACL es idéntico por construcción:
 *  - el registro base tiene que ser visible (404 si no, igual que `get`);
 *  - comentarios, actividad, cobros, vinculados y subtareas pasan por sus
 *    services con la persona que mira (scope del rol + campos ocultos).
 *
 * Una pieza que falla viaja en `null`: ese componente la pide por su cuenta
 * y el resto de la ficha se ve igual.
 */
@Injectable()
export class RecordViewService {
    private readonly logger = new Logger(RecordViewService.name);

    constructor(
        private readonly tenantDb: TenantDb,
        private readonly lists: ListsService,
        private readonly fields: FieldsService,
        private readonly records: RecordsService,
        private readonly comments: CommentsService,
        private readonly activity: ActivityService,
        private readonly notifications: NotificationsService,
        private readonly documents: DocumentsService,
        private readonly collections: CollectionsService,
        private readonly layoutData: RecordLayoutDataService,
        private readonly time: TimeTrackingService,
        // Ley 1581 — la línea «Autorización de datos» de la ficha.
        @Optional() private readonly dataConsent?: DataConsentService,
        // A8 — la sección «Dependencias» (bloqueado por / bloquea).
        @Optional() private readonly dependencies?: DependenciesService,
        // C5 — la sección «Aprobación» (flujos que se pueden pedir e historial).
        @Optional() private readonly approvals?: ApprovalsService,
        // A9 — la sección «Checklist» (el registro ya pasó el ACL arriba).
        @Optional() private readonly checklists?: ChecklistsService,
        // E6 — propuestas pendientes de los agentes de IA (Aplicar / Descartar).
        @Optional() private readonly agentProposals?: AgentProposalsService,
        // v0.1.525 — quién de afuera ve el registro (al comentar se elige si lo lee).
        @Optional() private readonly guests?: GuestsService,
    ) {}

    async bundle(tenantId: number, actor: Actor, listIdOrSlug: string, recordId: number): Promise<RecordViewBundle> {
        // El registro primero: si no es visible, 404 y no se calcula nada más.
        const record = await this.records.get(tenantId, actor, listIdOrSlug, recordId);
        const list = await this.lists.get(tenantId, String(record.list_id));
        const listKey = String(list.id);
        if (actor.role === 'guest') return this.guestBundle(tenantId, actor, list, record);

        const soft = async <T>(what: string, fn: () => Promise<T>): Promise<T | null> => {
            try {
                return await fn();
            } catch (err) {
                // Un permiso que falta es lo esperado (la pieza no se ve);
                // otra cosa se anota, pero la ficha se abre igual.
                const status = (err as { status?: number; getStatus?: () => number }).getStatus?.() ?? 500;
                if (status >= 500) this.logger.warn(`bundle de la ficha: «${what}» falló: ${(err as Error).message}`);
                return null;
            }
        };

        const tasks: Array<() => Promise<unknown>> = [
            () => this.fields.list(tenantId, listKey),
            () => soft('descripción', () => this.records.getDescription(tenantId, actor, listKey, recordId)),
            () => soft('seguir', () => this.notifications.followState(tenantId, actor.userId, recordId)),
            () => soft('recordatorios', () => this.notifications.listReminders(tenantId, actor, { recordId })),
            () => soft('documentos', () => this.documents.list(tenantId, listKey)),
            // v0.1.290 — «Documentos emitidos» (el registro ya pasó el ACL arriba).
            () =>
                soft('documentos emitidos', () =>
                    this.tenantDb.withTenant(tenantId, (tx) => this.documents.issuedInTx(tx, tenantId, recordId)),
                ),
            () => soft('cobros', () => this.collections.recordPayments(tenantId, actor, listKey, recordId)),
            () => soft('relaciones', () => this.fields.relationPaths(tenantId, listKey)),
            () =>
                soft('comentarios', () =>
                    this.tenantDb.withTenant(tenantId, (tx) => this.comments.listInTx(tx, tenantId, recordId, actor, RECORD_VIEW_COMMENTS_LIMIT)),
                ),
            () =>
                soft('actividad', async () =>
                    (
                        await this.activity.list(tenantId, listKey, {
                            recordId,
                            limit: RECORD_VIEW_ACTIVITY_LIMIT,
                            viewer: { ...aclExtras(actor), role: actor.role, userId: actor.userId },
                        })
                    ).data,
                ),
            () =>
                record.parent_id !== null
                    ? Promise.resolve(null)
                    : soft('subtareas', () =>
                          this.records.list(
                              tenantId,
                              actor,
                              listKey,
                              listRecordsQuerySchema.parse({ parent: recordId, limit: RECORD_VIEW_SUBTASKS, page: 1 }),
                          ),
                      ),
            () => soft('bloques de la ficha', () => this.savedLayoutData(tenantId, actor, list, recordId)),
            // v0.1.291 — el tiempo registrado (total, por persona, entradas y
            // el cronómetro de quien mira): el bloque no sale a pedirlo.
            () =>
                soft('tiempo', () =>
                    this.tenantDb.withTenant(tenantId, (tx) => this.time.recordTimeInTx(tx, tenantId, actor, recordId)),
                ),
            // Autorizaciones de tratamiento de datos (el registro ya pasó el ACL arriba).
            () => (this.dataConsent ? soft('autorizaciones', () => this.dataConsent!.forRecord(tenantId, recordId)) : Promise.resolve(null)),
            // A8 — dependencias con el título y el estado del otro registro.
            () => (this.dependencies ? soft('dependencias', () => this.dependencies!.forRecord(tenantId, actor, listKey, recordId)) : Promise.resolve(null)),
            // C5 — aprobaciones del registro (flujos y solicitudes con su historial).
            () => (this.approvals ? soft('aprobaciones', () => this.approvals!.recordApprovals(tenantId, actor, listKey, recordId)) : Promise.resolve(null)),
            // A9 — checklists del registro (con sus ítems).
            () =>
                this.checklists
                    ? soft('checklists', () => this.tenantDb.withTenant(tenantId, (tx) => this.checklists!.forRecordInTx(tx, tenantId, recordId)))
                    : Promise.resolve(null),
            // E6 — propuestas pendientes de los agentes de IA (el registro ya pasó el ACL arriba).
            () =>
                this.agentProposals
                    ? soft('propuestas de agentes', () => this.agentProposals!.pendingForRecord(tenantId, actor, recordId))
                    : Promise.resolve(null),
            // v0.1.525 — las personas invitadas que lo ven (el registro ya pasó el ACL arriba).
            () => (this.guests ? soft('invitados', () => this.guests!.guestNamesFor(tenantId, list, recordId)) : Promise.resolve(null)),
        ];
        const [
            fields,
            description,
            follow,
            reminders,
            documents,
            issuedDocuments,
            payments,
            paths,
            comments,
            activity,
            subtasks,
            layout,
            time,
            dataConsents,
            dependencies,
            approvals,
            checklists,
            agentProposals,
            guestNames,
        ] = (await mapLimit(tasks, PARALLEL, (t) => t())) as [
            RecordViewBundle['fields'],
            RecordViewBundle['description'],
            RecordViewBundle['follow'],
            RecordViewBundle['reminders'],
            RecordViewBundle['documents'],
            RecordViewBundle['issued_documents'],
            RecordViewBundle['payments'],
            RelationPath[] | null,
            RecordViewBundle['comments'],
            RecordViewBundle['activity'],
            RecordViewBundle['subtasks'],
            RecordViewBundle['layout_data'],
            RecordViewBundle['time'],
            RecordViewBundle['data_consents'],
            RecordViewBundle['dependencies'],
            RecordViewBundle['approvals'],
            RecordViewBundle['checklists'],
            RecordViewBundle['agent_proposals'],
            RecordViewBundle['guest_names'],
        ];

        // Lo que depende de las relaciones: las listas del otro lado (cabecera
        // y campos, para la ficha automática y las columnas) y la primera
        // página de cada «Vinculados».
        const relations = paths ?? [];
        const others = [...new Set(relations.slice(0, RECORD_VIEW_LINKED_LISTS).map((p) => p.other_list_id))];
        for (const p of relations) if (p.direction === 'reverse' && !others.includes(p.list_id)) others.push(p.list_id);
        const linked = (
            await mapLimit(others, PARALLEL, (id) =>
                soft('lista vinculada', async () => ({
                    list: await this.lists.get(tenantId, String(id)),
                    fields: await this.fields.list(tenantId, String(id)),
                })),
            )
        ).filter((x): x is NonNullable<typeof x> => x !== null);

        // La lista va como la sirve `GET /lists/:id` a quien pide (este bundle
        // siembra esa misma caché): los ajustes recortados para quien no
        // administra listas y `my_access` (C4: lo que ve pero no puede cambiar).
        const who = { ...aclExtras(actor), role: actor.role, userId: actor.userId };
        const listSettings = (list.settings ?? {}) as Record<string, unknown>;
        const seenSettings = memberListSettings(listSettings, who, can(who, 'manage_lists'));

        const reverse = relations.filter((p) => p.direction === 'reverse');
        // v0.1.472 — la ficha con una plantilla INTEGRADA (sin diseño guardado)
        // también trae los datos de sus gráficos y tablas: antes la ficha los
        // pedía en un segundo viaje, después de este. Se calculan a la par de
        // los «Vinculados», con los mismos ajustes, campos y relaciones que ve
        // el front, así la firma de los bloques coincide.
        const integratedLayout =
            layout === null && fields
                ? soft('bloques de la ficha', () => this.integratedLayoutData(tenantId, actor, list.id, recordId, seenSettings, fields, relations, linked))
                : Promise.resolve(layout);
        const backlinksTask = (
            mapLimit(reverse, PARALLEL, (p) =>
                soft('vinculados', async () => ({
                    relation_field_id: p.relation_field_id,
                    list_id: p.list_id,
                    records: await this.records.list(
                        tenantId,
                        actor,
                        String(p.list_id),
                        listRecordsQuerySchema.parse({
                            limit: RECORD_VIEW_BACKLINK_ROWS,
                            page: 1,
                            related_to: `${p.relation_field_id}:${recordId}`,
                        }),
                    ),
                })),
            )
        );
        // v0.1.506 (A18) — cuánto estuvo en cada estado: los cambios del campo
        // de estado en la actividad (si ese campo se le muestra a quien mira).
        const statusField = fields ? pickStatusField(fields) : null;
        const statusKey = statusField ? `f${statusField.id}` : null;
        const statusTask =
            statusField && statusKey && statusKey in (record.data as Record<string, unknown>)
                ? soft('tiempo en cada estado', async () => {
                      const transitions = await this.tenantDb.withTenant(tenantId, (tx) =>
                          this.activity.fieldTransitionsInTx(tx, tenantId, recordId, statusField.id),
                      );
                      const r = statusTimeSpans(transitions, { createdAt: record.created_at, current: (record.data as Record<string, unknown>)[statusKey] });
                      return { field_id: statusField.id, spans: r.spans, since: r.since };
                  })
                : Promise.resolve(null);
        const [backlinkRows, layoutData, statusTime] = await Promise.all([backlinksTask, integratedLayout, statusTask]);
        const backlinks = backlinkRows.filter((x): x is NonNullable<typeof x> => x !== null);

        return {
            list: {
                ...list,
                settings: seenSettings,
                my_access: myListAccess(listSettings, who),
            },
            fields,
            record,
            description: description ?? null,
            follow,
            reminders,
            documents,
            issued_documents: issuedDocuments,
            payments,
            relation_paths: paths,
            linked_lists: linked,
            backlinks: backlinks as RecordViewBundle['backlinks'],
            subtasks: subtasks as RecordViewBundle['subtasks'],
            comments,
            activity,
            layout_data: layoutData,
            time,
            data_consents: dataConsents,
            dependencies,
            approvals,
            checklists,
            agent_proposals: agentProposals,
            guest_names: guestNames,
            status_time: statusTime,
        };
    }

    /**
     * C3 — La ficha que ve un INVITADO: el registro, sus campos visibles, la
     * descripción, comentarios, actividad y subtareas (las que también le
     * compartieron). Nada que cruce a otras listas (vinculados, relaciones,
     * diseños con datos), ni lo interno de la empresa (cobros, documentos,
     * tiempo, recordatorios, autorizaciones, dependencias, aprobaciones,
     * checklists).
     */
    private async guestBundle(
        tenantId: number,
        actor: Actor,
        list: Awaited<ReturnType<ListsService['get']>>,
        record: RecordViewBundle['record'],
    ): Promise<RecordViewBundle> {
        const listKey = String(list.id);
        const allFields = await this.fields.list(tenantId, listKey);
        const settings = (list.settings ?? {}) as Record<string, unknown>;
        const who = sharesInList({ ...aclExtras(actor), role: actor.role, userId: actor.userId }, list.id);
        const hidden = new Set(effectivePermissions(settings, who).fields_hidden);
        const blocked = withDependentComputed(
            allFields,
            new Set([...allFields.filter((f) => hidden.has(f.slug)).map((f) => f.id), ...guestExtraHidden(allFields, who)]),
        );
        const fields = allFields.filter((f) => !blocked.has(f.id));
        const soft = async <T>(fn: () => Promise<T>): Promise<T | null> => {
            try {
                return await fn();
            } catch {
                return null;
            }
        };
        const description = await soft(() => this.records.getDescription(tenantId, actor, listKey, record.id));
        const comments = await soft(() => this.tenantDb.withTenant(tenantId, (tx) => this.comments.listInTx(tx, tenantId, record.id, actor, RECORD_VIEW_COMMENTS_LIMIT)));
        const activity = await soft(async () =>
            (await this.activity.list(tenantId, listKey, { recordId: record.id, limit: RECORD_VIEW_ACTIVITY_LIMIT, viewer: who })).data,
        );
        const subtasks =
            record.parent_id !== null
                ? null
                : await soft(() =>
                      this.records.list(
                          tenantId,
                          actor,
                          listKey,
                          listRecordsQuerySchema.parse({ parent: record.id, limit: RECORD_VIEW_SUBTASKS, page: 1 }),
                      ),
                  );
        return {
            list: { ...list, group_id: null, settings: guestSafeListSettings(settings), my_access: myListAccess(settings, who) },
            fields,
            record,
            description: description ?? null,
            follow: null,
            reminders: null,
            documents: [],
            issued_documents: [],
            payments: null,
            relation_paths: [],
            linked_lists: [],
            backlinks: [],
            subtasks: subtasks as RecordViewBundle['subtasks'],
            comments,
            activity,
            layout_data: null,
            time: null,
            data_consents: [],
            dependencies: null,
            approvals: null,
            checklists: null,
            agent_proposals: null,
            guest_names: null,
            status_time: null,
        };
    }

    /**
     * Datos de los gráficos y tablas de la ficha diseñada GUARDADA, con la
     * misma firma que calcula el front (`useLayoutData`): si coinciden, la
     * ficha no tiene que pedirlos aparte.
     */
    private async savedLayoutData(
        tenantId: number,
        actor: Actor,
        list: { id: number; settings: unknown },
        recordId: number,
    ): Promise<RecordViewBundle['layout_data']> {
        const settings = (list.settings ?? {}) as Record<string, unknown>;
        if (settings.record_layout !== 'crm') return null;
        const layout = readRecordLayoutV3(settings);
        if (!layout) return null;
        const blocks = layoutDataBlocks(layout);
        if (blocks.length === 0) return null;
        const data = await this.layoutData.data(tenantId, actor, String(list.id), recordId, { blocks });
        return { sig: layoutDataSig(blocks), data };
    }

    /**
     * v0.1.472 — Lo mismo para una plantilla integrada: la ficha automática
     * se arma con la función compartida que usa el front (`useRecordLayout`),
     * con los ajustes que ve quien pide, los campos de la lista y los de las
     * listas del otro lado de sus primeras relaciones.
     */
    private async integratedLayoutData(
        tenantId: number,
        actor: Actor,
        listId: number,
        recordId: number,
        settings: Record<string, unknown>,
        fields: RecordViewBundle['fields'],
        paths: RelationPath[],
        linked: Array<{ list: { id: number }; fields: RecordViewBundle['fields'] }>,
    ): Promise<RecordViewBundle['layout_data']> {
        if (settings.record_layout !== 'crm' || readRecordLayoutV3(settings)) return null;
        const flavor = integratedLayoutFlavor(settings);
        if (flavor === null) return null;
        const firstPaths = paths.slice(0, INTEGRATED_LAYOUT_RELATIONS);
        // Sin los campos de una lista del otro lado, el front la pide aparte y
        // la ficha no sería la misma: mejor que la pida como siempre.
        const others = new Map(linked.map((l) => [l.list.id, l.fields.map(toLayoutFieldLite)]));
        if (firstPaths.some((p) => !others.has(p.other_list_id))) return null;
        const layout = integratedRecordLayout({
            flavor,
            fields: fields.map(toLayoutFieldLite),
            paths: firstPaths,
            otherFields: (id) => others.get(id) ?? [],
        });
        const blocks = layoutDataBlocks(layout);
        if (blocks.length === 0) return null;
        const data = await this.layoutData.data(
            tenantId,
            actor,
            String(listId),
            recordId,
            { blocks },
            { listId, fields, others: new Map(linked.map((l) => [l.list.id, l.fields])) },
        );
        return { sig: layoutDataSig(blocks), data };
    }
}
