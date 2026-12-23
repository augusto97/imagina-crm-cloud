import {
    BadRequestException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    type OnApplicationShutdown,
    type OnModuleInit,
    Optional,
} from '@nestjs/common';
import {
    COLLECTION_FIELD_LABELS,
    COLLECTION_FIELD_ROLES,
    COLLECTION_PROVIDER_LABEL,
    COLLECTION_PROVIDERS,
    collectionCurrencyFor,
    PAYMENT_STATUS_OPTIONS,
    isCollectionProvider,
    jsonbKeyForField,
    readCollectionFields,
    resolveTitleFieldId,
    suggestCollectionFields,
    COLLECTION_FIELD_TYPES,
    validateFieldValue,
    type CollectionConnection,
    type CollectionConnectionDetail,
    type CollectionFieldRole,
    type CollectionFields,
    type CollectionProvider,
    type CreatePaymentLinkInput,
    type FieldType,
    type PaymentLink,
    type PaymentLinkRow,
    type PaymentLinkStatus,
    type FormPaymentState,
    type PublicFormPaymentStatus,
    type RecordPayments,
    type Role,
    type SetCollectionFieldsInput,
} from '@imagina-base/shared';
import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { SerializeByKey } from '../common/serialize-by-key';
import { ActivityService, computeDiff } from '../activity/activity.service';
import { AuditService } from '../audit/audit.service';
import { AutomationDispatcher } from '../automations/automation-dispatcher.service';
import { safeWebhookFetch } from '../common/safe-fetch';
import { ENV, type Env } from '../config/env';
import { ConnectorsService } from '../connectors/connectors.service';
import type { IntegrationCreds } from '../connectors/integration-calls';
import { assertPlanModule, planModuleOff } from '../billing/plan-module-gate';
import { DRIZZLE, type Db, type Tx } from '../db/client';
import { collectionHooks, connections, fields, lists, paymentLinks, records, tenants, type PaymentLinkRowDb } from '../db/schema';
import { parseTenantTimeZone } from '../tenancy/tenant-time-zone.service';
import { IncidentHub } from '../incidents/incident-hub';
import { FieldsService } from '../fields/fields.service';
import { hiddenFieldsFor, listRowInScope } from '../lists/list-acl';
import { ListsService } from '../lists/lists.service';
import { RealtimeService } from '../realtime/realtime.service';
import { RecordsRepository } from '../records/records.repository';
import { tenantIsReadOnly } from '../tenancy/read-only';
import { TenantDb } from '../tenancy/tenant-db.service';
import {
    createLinkRequest,
    isTestCreds,
    linkInputError,
    mpNotificationPaymentId,
    nextLinkState,
    parseCreatedLink,
    parsePayment,
    parsePaymentSearch,
    paymentRequest,
    pickPayment,
    providerError,
    searchPaymentsRequest,
    verifyWompiChecksum,
    wompiEventTransactionId,
    type GatewayPayment,
    type LinkInput,
} from './collection-gateways';
import { gatewayBases } from './gateway-bases';
import { PaypalCallError, PaypalClient } from './paypal-client';
import {
    appendOrder,
    captureOrderRequest,
    createOrderRequest,
    createWebhookRequest,
    deleteWebhookRequest,
    findWebhook,
    getCaptureRequest,
    getOrderRequest,
    isPaypalId,
    listWebhooksRequest,
    parseCaptureOrderId,
    parseCreatedOrder,
    parseCreatedWebhook,
    parseOrder,
    paypalError,
    paypalNotice,
    markOrderDone,
    readPaypalOrders,
    reusableOrder,
    type PaypalOrderRef,
    type PaypalOrderView,
} from './paypal-gateway';
import { can } from '../authz/can';
import { mpNotice } from '../subscriptions/subscription-gateway';
import { workersEnabled } from '../redis/queue-runtime';

/**
 * v0.1.367 — Quien procesa los avisos de SUSCRIPCIONES (el servicio de
 * suscripciones se registra al arrancar: así no hay un ciclo de dependencias).
 */
export type SubscriptionNoticeSink = (
    tenantId: number,
    connectionId: number,
    query: Record<string, unknown>,
    body: unknown,
) => Promise<'applied' | 'ignored' | 'not_subscription'>;

export interface CollectionActor {
    userId: number;
    role: Role;
    /** C1 — equipos de la persona (ACL por equipo y «los asignados» por equipo). */
    teamIds?: readonly number[];
}

/** Lo que quedó escrito en un registro al cambiar su cobro. */
interface RecordWrite {
    listId: number;
    recordId: number;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
}

/** Lo que una automatización puede usar después con `{{pago.*}}`. */
export type PaymentContext = {
    link: string;
    monto: number;
    moneda: string;
    estado: string;
    monto_pagado: number | null;
    metodo: string | null;
    fecha: string | null;
    concepto: string;
    id: string | null;
    proveedor: string;
};

/** Un error de cobro con un motivo legible (el controller lo vuelve 400). */
export class CollectionError extends Error {}

/** v0.1.372 — Lo que ve el cliente al abrir (o volver de) un link de PayPal. */
export interface PaypalPayPage {
    state:
        | 'paid'
        | 'paid_now'
        | 'refunded'
        | 'expired'
        | 'cancelled'
        | 'cancelled_by_payer'
        | 'not_found'
        | 'unavailable'
        | 'error'
        | 'failed'
        | 'review'
        | 'confirming';
    company: string | null;
    title: string | null;
    amount: number | null;
    currency: string | null;
    /** «Volver a intentar»: el mismo link (crea otra orden si hace falta). */
    retryUrl: string | null;
    message: string | null;
}

export type PaypalPayOutcome = { kind: 'redirect'; url: string } | { kind: 'page'; page: PaypalPayPage };

/** v0.1.372 — La dirección de avisos que la app registró en la cuenta de PayPal. */
export interface PaypalWebhookState {
    id: string | null;
    /** Con qué app (Client ID) se registró: otra app = registrar de nuevo. */
    client_id: string | null;
    error: string | null;
    at: string | null;
}

const DAY = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;

/** Lo que hace falta para crear un link de cobro de un registro. */
interface CreateLinkOpts {
    connectionId: number;
    listId: number;
    recordId: number;
    title: string;
    amount: number;
    currency: string;
    payerEmail: string | null;
    expiresDays: number | null;
    userId: number | null;
    /** v0.1.361 — El formulario que lo arma (para la página de vuelta). */
    formId?: number | null;
    /** v0.1.361 — Adónde vuelve la persona al pagar, armado con nuestra referencia. */
    returnUrlFor?: ((reference: string) => string | null) | null;
    /** v0.1.387 — Vencimiento exacto (la agenda aparta el horario unos minutos). */
    expiresAt?: Date | null;
}

interface CreatedLink {
    link: PaymentLink;
    write: RecordWrite | null;
    context: PaymentContext;
    reference: string;
    linkField: string | null;
}

interface LinkConn {
    name: string;
    provider: CollectionProvider;
    creds: IntegrationCreds;
}

interface LinkPlan {
    input: LinkInput;
    returnUrl: string | null;
}
/** v0.1.433 — Cuánto se espera a un proveedor que no responde antes de vencer el link igual. */
const EXPIRE_ASK_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Cobros de las EMPRESAS a sus clientes (v0.1.251, ADR-S31): Mercado Pago y
 * Wompi. El dinero va a la cuenta de la empresa; la app crea el link, lo deja
 * en el registro y se entera sola cuando el cliente paga.
 *
 * Reglas que no son opcionales:
 * - El estado de un pago NUNCA se toma del cuerpo de un aviso: se relee del
 *   proveedor con la credencial de la empresa (Wompi además firma el aviso).
 * - Un pago se aplica al link de la conexión que recibió el aviso: un aviso
 *   no puede tocar links de otra empresa ni de otra cuenta.
 * - Un link pagado no se "despaga" con un intento rechazado posterior.
 */
@Injectable()
export class CollectionsService implements OnModuleInit, OnApplicationShutdown {
    private readonly logger = new Logger(CollectionsService.name);
    private expireTimer: NodeJS.Timeout | null = null;
    private subscriptionSink: SubscriptionNoticeSink | null = null;
    /** v0.1.372 — La API de PayPal con el token de cada empresa en memoria. */
    readonly paypal = new PaypalClient(() => this.bases);

    /** v0.1.525 — preparar columnas y listas de a uno por lista (dos clics no duplican). */
    private readonly columnsInOrder = new SerializeByKey();

    constructor(
        private readonly tenantDb: TenantDb,
        @Inject(DRIZZLE) private readonly db: Db,
        @Inject(ENV) private readonly env: Env,
        private readonly connectors: ConnectorsService,
        private readonly lists: ListsService,
        private readonly recordsRepo: RecordsRepository,
        private readonly activity: ActivityService,
        private readonly realtime: RealtimeService,
        private readonly dispatcher: AutomationDispatcher,
        private readonly audit: AuditService,
        @Optional() private readonly fieldsService?: FieldsService,
        // v0.1.285 (ADR-S44) — avisos de pago que no se pueden aplicar: avisar.
        @Optional() private readonly incidents?: IncidentHub,
    ) {}

    /** v0.1.387 — Quien quiera enterarse cuando un link queda pagado (la agenda confirma la cita). */
    private readonly paidListeners: Array<(e: { tenantId: number; linkId: number; listId: number; recordId: number }) => Promise<void> | void> = [];
    onLinkPaid(fn: (e: { tenantId: number; linkId: number; listId: number; recordId: number }) => Promise<void> | void): void {
        this.paidListeners.push(fn);
    }

    onModuleInit(): void {
        // v0.1.372 — al borrar una conexión de PayPal, la dirección de avisos
        // que la app registró en esa cuenta también se borra (si no, PayPal le
        // seguiría avisando a una URL que ya no existe).
        this.connectors.onBeforeRemove((tenantId, connectionId) => this.forgetPaypalWebhook(tenantId, connectionId));
        if (this.env.NODE_ENV === 'test' || !workersEnabled()) return;
        // Vencer los links pendientes cuya fecha pasó. Idempotente (sólo toca
        // los `pending`), así varios nodos pueden correrlo a la vez.
        this.expireTimer = setInterval(() => {
            this.expireDue().catch((err) => this.logger.warn(`Vencimiento de links falló: ${String(err)}`));
        }, 15 * 60 * 1000);
        this.expireTimer.unref();
    }

    onApplicationShutdown(): void {
        if (this.expireTimer) clearInterval(this.expireTimer);
    }

    private get bases() {
        return gatewayBases(this.env);
    }

    /** v0.1.367 — El servicio de suscripciones se anota para recibir sus avisos. */
    registerSubscriptionSink(sink: SubscriptionNoticeSink): void {
        this.subscriptionSink = sink;
    }

    /** Un aviso que no era de un link: ¿es de una suscripción? */
    private async toSubscriptions(
        tenantId: number,
        connectionId: number,
        query: Record<string, unknown>,
        body: unknown,
    ): Promise<'applied' | 'ignored'> {
        if (!this.subscriptionSink) return 'ignored';
        const out = await this.subscriptionSink(tenantId, connectionId, query, body);
        return out === 'applied' ? 'applied' : 'ignored';
    }

    // ── Conexiones ──────────────────────────────────────────────────────

    /** Las conexiones de cobro que esta persona puede usar. */
    async connectionsFor(tenantId: number, actor: CollectionActor): Promise<CollectionConnection[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    id: connections.id,
                    name: connections.name,
                    provider: connections.provider,
                    config: connections.config,
                    visibility: connections.visibility,
                    ownerUserId: connections.ownerUserId,
                })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), inArray(connections.provider, [...COLLECTION_PROVIDERS])))
                .orderBy(connections.name),
        );
        return rows
            .filter((r) => r.visibility !== 'private' || r.ownerUserId === actor.userId)
            .map((r) => toConnection(r));
    }

    /**
     * v0.1.289 — Las conexiones de cobro del EQUIPO (no las privadas): las
     * únicas que puede usar el portal del cliente, que no tiene una persona
     * del equipo detrás.
     */
    async teamConnections(tenantId: number): Promise<CollectionConnection[]> {
        // v0.1.338 (ADR-S87) — sin «Integraciones» en el plan no hay cobros por el portal.
        if (await planModuleOff(this.db, tenantId, 'integrations')) return [];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    id: connections.id,
                    name: connections.name,
                    provider: connections.provider,
                    config: connections.config,
                    visibility: connections.visibility,
                })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), inArray(connections.provider, [...COLLECTION_PROVIDERS])))
                .orderBy(connections.name),
        );
        return rows.filter((r) => r.visibility !== 'private').map((r) => toConnection(r));
    }

    /**
     * v0.1.289 — El cliente toca «Pagar» en su portal. El monto lo decide el
     * SERVIDOR (lo leyó del registro el que llama), nunca el navegador. Si ya
     * hay un link pendiente vigente de ese registro, por esa conexión y por
     * ESE monto, se reusa (tocar «Pagar» dos veces no crea dos cobros); si el
     * saldo cambió, nace uno nuevo. Un lock por registro+conexión evita que
     * dos clics simultáneos creen dos links.
     */
    async payForPortal(
        tenantId: number,
        opts: {
            connectionId: number;
            listId: number;
            recordId: number;
            title: string;
            amount: number;
            currency: string;
            payerEmail: string | null;
        },
    ): Promise<{ url: string; reused: boolean }> {
        await assertPlanModule(this.db, tenantId, 'integrations');
        const amount = Math.round(opts.amount * 100) / 100;
        const result = await this.tenantDb.withTenant(tenantId, async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`portalpay:${tenantId}:${opts.recordId}:${opts.connectionId}`}))`);
            // Vigente = sin vencimiento o con al menos una hora por delante
            // (mandar al cliente a un checkout que vence en dos minutos no sirve).
            const [existing] = await tx
                .select({ url: paymentLinks.url })
                .from(paymentLinks)
                .where(
                    and(
                        eq(paymentLinks.tenantId, tenantId),
                        eq(paymentLinks.listId, opts.listId),
                        eq(paymentLinks.recordId, opts.recordId),
                        eq(paymentLinks.connectionId, opts.connectionId),
                        eq(paymentLinks.status, 'pending'),
                        eq(paymentLinks.amount, amount),
                        or(isNull(paymentLinks.expiresAt), gt(paymentLinks.expiresAt, new Date(Date.now() + 60 * 60 * 1000))),
                    ),
                )
                .orderBy(desc(paymentLinks.createdAt))
                .limit(1);
            if (existing) return { url: existing.url, reused: true as const, created: null };
            try {
                const created = await this.createLinkInTx(tx, tenantId, {
                    connectionId: opts.connectionId,
                    listId: opts.listId,
                    recordId: opts.recordId,
                    title: opts.title,
                    amount,
                    currency: opts.currency,
                    payerEmail: opts.payerEmail,
                    expiresDays: 7,
                    userId: null,
                });
                return { url: created.link.url, reused: false as const, created };
            } catch (err) {
                if (err instanceof CollectionError) {
                    throw new BadRequestException({ code: 'payment_link_failed', message: err.message, data: { status: 400 } });
                }
                throw err;
            }
        });
        if (result.created) {
            this.afterWrite(tenantId, result.created.write);
            await this.audit.log({
                tenantId,
                userId: null,
                action: 'payment_link.create',
                targetType: 'record',
                targetId: opts.recordId,
                targetLabel: result.created.link.title,
                meta: {
                    provider: result.created.link.provider,
                    amount: result.created.link.amount,
                    currency: result.created.link.currency,
                    list_id: opts.listId,
                    via: 'portal',
                },
            });
        }
        return { url: result.url, reused: result.reused };
    }

    /**
     * v0.1.361 — Un formulario cobra al enviar: arma el link del registro
     * que se acaba de crear, con una conexión DEL EQUIPO (una privada no sirve: la
     * respuesta no es de nadie del equipo) y deja dónde volver al pagar. El
     * monto lo calculó el servidor del formulario. Lanza `CollectionError`
     * con un motivo legible si no se puede.
     */
    async createForForm(
        tenantId: number,
        opts: {
            formId: number;
            connectionId: number;
            listId: number;
            recordId: number;
            title: string;
            amount: number;
            currency: string;
            payerEmail: string | null;
            expiresDays: number;
            returnUrlFor: (reference: string) => string | null;
        },
    ): Promise<{ url: string; amount: number; currency: string; reference: string }> {
        if (await planModuleOff(this.db, tenantId, 'integrations')) {
            throw new CollectionError('El plan de la empresa no incluye los cobros por integraciones.');
        }
        const team = await this.teamConnections(tenantId);
        if (!team.some((c) => c.id === opts.connectionId)) {
            throw new CollectionError('La conexión de cobro del formulario ya no existe o no es del equipo.');
        }
        const created = await this.createLink(tenantId, {
            connectionId: opts.connectionId,
            listId: opts.listId,
            recordId: opts.recordId,
            title: opts.title,
            amount: opts.amount,
            currency: opts.currency,
            payerEmail: opts.payerEmail,
            expiresDays: opts.expiresDays,
            userId: null,
            formId: opts.formId,
            returnUrlFor: opts.returnUrlFor,
        });
        this.afterWrite(tenantId, created.write);
        await this.audit.log({
            tenantId,
            userId: null,
            action: 'payment_link.create',
            targetType: 'record',
            targetId: opts.recordId,
            targetLabel: created.link.title,
            meta: {
                provider: created.link.provider,
                amount: created.link.amount,
                currency: created.link.currency,
                list_id: opts.listId,
                via: 'form',
                form_id: opts.formId,
            },
        });
        return { url: created.link.url, amount: created.link.amount, currency: created.link.currency, reference: created.reference };
    }

    /**
     * v0.1.387 — La agenda cobra al agendar: el link de la cita, con una
     * conexión DEL EQUIPO, el monto que calculó el servidor de la agenda, el
     * vencimiento (pagar para confirmar: el horario apartado) y adónde vuelve
     * el cliente. Lanza `CollectionError` con un motivo legible si no se puede.
     */
    async createForBooking(
        tenantId: number,
        opts: {
            pageId: number;
            connectionId: number;
            listId: number;
            recordId: number;
            title: string;
            amount: number;
            currency: string;
            payerEmail: string | null;
            expiresAt: Date | null;
            returnUrlFor: (reference: string) => string | null;
        },
    ): Promise<{ id: number; url: string; amount: number; currency: string; reference: string; provider: string }> {
        if (await planModuleOff(this.db, tenantId, 'integrations')) {
            throw new CollectionError('El plan de la empresa no incluye los cobros por integraciones.');
        }
        const team = await this.teamConnections(tenantId);
        if (!team.some((c) => c.id === opts.connectionId)) {
            throw new CollectionError('La conexión de cobro de la agenda ya no existe o no es del equipo.');
        }
        const created = await this.createLink(tenantId, {
            connectionId: opts.connectionId,
            listId: opts.listId,
            recordId: opts.recordId,
            title: opts.title,
            amount: opts.amount,
            currency: opts.currency,
            payerEmail: opts.payerEmail,
            expiresDays: opts.expiresAt ? null : 7,
            expiresAt: opts.expiresAt,
            userId: null,
            returnUrlFor: opts.returnUrlFor,
        });
        this.afterWrite(tenantId, created.write);
        await this.audit.log({
            tenantId,
            userId: null,
            action: 'payment_link.create',
            targetType: 'record',
            targetId: opts.recordId,
            targetLabel: created.link.title,
            meta: { provider: created.link.provider, amount: created.link.amount, currency: created.link.currency, list_id: opts.listId, via: 'booking', booking_page_id: opts.pageId },
        });
        return { id: created.link.id, url: created.link.url, amount: created.link.amount, currency: created.link.currency, reference: created.reference, provider: created.link.provider };
    }

    /**
     * v0.1.413 (ADR-S103) — La tienda cobra en línea: el link del pedido que se
     * acaba de crear, con la cuenta de cobro DEL EQUIPO elegida en la tienda,
     * el total que calculó el servidor, hasta cuándo se aparta el stock y
     * adónde vuelve quien compra. Lanza `CollectionError` si no se puede.
     */
    async createForShop(
        tenantId: number,
        opts: {
            shopId: number;
            connectionId: number;
            listId: number;
            recordId: number;
            title: string;
            amount: number;
            currency: string;
            payerEmail: string | null;
            expiresAt: Date;
            returnUrlFor: (reference: string) => string | null;
        },
    ): Promise<{ id: number; url: string; amount: number; currency: string; reference: string; provider: string }> {
        if (await planModuleOff(this.db, tenantId, 'integrations')) {
            throw new CollectionError('El plan de la empresa no incluye los cobros por integraciones.');
        }
        const team = await this.teamConnections(tenantId);
        if (!team.some((c) => c.id === opts.connectionId)) {
            throw new CollectionError('La cuenta de cobro de la tienda ya no existe o no es del equipo.');
        }
        const created = await this.createLink(tenantId, {
            connectionId: opts.connectionId,
            listId: opts.listId,
            recordId: opts.recordId,
            title: opts.title,
            amount: opts.amount,
            currency: opts.currency,
            payerEmail: opts.payerEmail,
            expiresDays: null,
            expiresAt: opts.expiresAt,
            userId: null,
            returnUrlFor: opts.returnUrlFor,
        });
        this.afterWrite(tenantId, created.write);
        await this.audit.log({
            tenantId,
            userId: null,
            action: 'payment_link.create',
            targetType: 'record',
            targetId: opts.recordId,
            targetLabel: created.link.title,
            meta: { provider: created.link.provider, amount: created.link.amount, currency: created.link.currency, list_id: opts.listId, via: 'shop', shop_id: opts.shopId },
        });
        return { id: created.link.id, url: created.link.url, amount: created.link.amount, currency: created.link.currency, reference: created.reference, provider: created.link.provider };
    }

    /**
     * v0.1.452 (ADR-S108) — Una agencia cobra en línea a una empresa cliente: el
     * link cuelga del registro del cliente en la lista «Empresas cliente» de la
     * AGENCIA y sale con su cuenta de cobro del equipo. Lanza `CollectionError`
     * si no se puede.
     */
    async createForAgency(
        tenantId: number,
        opts: {
            connectionId: number;
            listId: number;
            recordId: number;
            title: string;
            amount: number;
            currency: string;
            payerEmail: string | null;
            expiresAt: Date;
            returnUrlFor: (reference: string) => string | null;
            userId: number | null;
            clientId: number;
        },
    ): Promise<{ id: number; url: string; amount: number; currency: string; reference: string; provider: string }> {
        if (await planModuleOff(this.db, tenantId, 'integrations')) {
            throw new CollectionError('El plan de la agencia no incluye los cobros por integraciones.');
        }
        const team = await this.teamConnections(tenantId);
        if (!team.some((c) => c.id === opts.connectionId)) {
            throw new CollectionError('La cuenta de cobro de la agencia ya no existe o no es del equipo.');
        }
        const created = await this.createLink(tenantId, {
            connectionId: opts.connectionId,
            listId: opts.listId,
            recordId: opts.recordId,
            title: opts.title,
            amount: opts.amount,
            currency: opts.currency,
            payerEmail: opts.payerEmail,
            expiresDays: null,
            expiresAt: opts.expiresAt,
            userId: opts.userId,
            returnUrlFor: opts.returnUrlFor,
        });
        this.afterWrite(tenantId, created.write);
        await this.audit.log({
            tenantId,
            userId: opts.userId,
            action: 'payment_link.create',
            targetType: 'record',
            targetId: opts.recordId,
            targetLabel: created.link.title,
            meta: { provider: created.link.provider, amount: created.link.amount, currency: created.link.currency, list_id: opts.listId, via: 'agency', client_id: opts.clientId },
        });
        return { id: created.link.id, url: created.link.url, amount: created.link.amount, currency: created.link.currency, reference: created.reference, provider: created.link.provider };
    }

    /**
     * v0.1.387 — Cómo está el link de una cita. Con `refresh`, si sigue
     * pendiente se le pregunta al proveedor (a lo sumo cada 15 s): el aviso a
     * veces llega después que la persona, o no llega.
     */
    async linkState(
        tenantId: number,
        linkId: number,
        opts: { refresh?: boolean } = {},
    ): Promise<{ id: number; status: PaymentLinkStatus; url: string; amount: number; currency: string; provider: string; expiresAt: Date | null; reference: string | null } | null> {
        const find = async (): Promise<PaymentLinkRowDb | undefined> =>
            (await this.tenantDb.withTenant(tenantId, (tx) => tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId))).limit(1)))[0];
        let link = await find();
        if (!link) return null;
        const stale = !link.lastCheckedAt || Date.now() - link.lastCheckedAt.getTime() > 15_000;
        if (opts.refresh && link.status === 'pending' && stale && link.connectionId) {
            await this.refreshLink(tenantId, link).catch((err: unknown) => {
                this.logger.warn(`Link ${linkId}: no se pudo consultar el pago de la cita: ${err instanceof Error ? err.message : String(err)}`);
            });
            link = (await find()) ?? link;
        }
        return {
            id: link.id,
            status: link.status as PaymentLinkStatus,
            url: link.url,
            amount: link.amount,
            currency: link.currency,
            provider: link.provider,
            expiresAt: link.expiresAt,
            reference: link.reference,
        };
    }

    /**
     * v0.1.387 — El horario de una cita que esperaba el pago se liberó: su
     * link pendiente pasa a «Vencido» (en Wompi además se desactiva). Un pago
     * que llegue igual queda registrado y la agenda lo resuelve.
     */
    async expireForBooking(tenantId: number, linkId: number): Promise<void> {
        await this.expireLink(tenantId, linkId, 'Venció el tiempo para pagar la cita.');
    }

    /**
     * v0.1.413 — Un link pendiente que ya no se debe pagar (venció el tiempo de
     * la tienda o de la agenda, o el pedido se canceló o se pagó por otro
     * medio) pasa a «Vencido»; en Wompi además se desactiva.
     */
    async expireLink(tenantId: number, linkId: number, note: string): Promise<void> {
        const link = await this.tenantDb.withTenant(tenantId, async (tx) => (await tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId))).limit(1))[0]);
        if (!link || link.status !== 'pending') return;
        if (link.provider === 'wompi' && link.connectionId) {
            const conn = await this.connectors.integrationCredsFor(tenantId, link.connectionId).catch(() => null);
            if (conn) {
                const base = isTestCreds('wompi', conn.creds) ? this.bases.wompiSandbox : this.bases.wompiProduction;
                await safeWebhookFetch(`${base.replace(/\/+$/, '')}/payment_links/${encodeURIComponent(link.externalId)}`, {
                    method: 'PATCH',
                    headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.creds.secret}` },
                    body: JSON.stringify({ active: false }),
                    timeoutMs: FETCH_TIMEOUT_MS,
                }).catch(() => undefined);
            }
        }
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [updated] = await tx
                .update(paymentLinks)
                .set({ status: 'expired', updatedAt: new Date(), note: note.slice(0, 500) })
                .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId), eq(paymentLinks.status, 'pending')))
                .returning();
            if (!updated) return null;
            return this.writeRecord(tx, tenantId, updated, { status: 'expired' });
        });
        this.afterWrite(tenantId, out);
    }

    /** URL a la que el proveedor manda los avisos de una conexión (se crea la primera vez). */
    async hookUrlFor(tenantId: number, connectionId: number, provider: CollectionProvider): Promise<string> {
        const token = await this.ensureHook(tenantId, connectionId, provider);
        return `${this.env.APP_BASE_URL.replace(/\/+$/, '')}/api/v1/public/collections/${token}`;
    }

    private async ensureHook(tenantId: number, connectionId: number, provider: CollectionProvider): Promise<string> {
        const [found] = await this.db
            .select({ token: collectionHooks.token })
            .from(collectionHooks)
            .where(eq(collectionHooks.connectionId, connectionId))
            .limit(1);
        if (found) return found.token;
        const token = randomBytes(24).toString('base64url');
        await this.db
            .insert(collectionHooks)
            .values({ token, tenantId, connectionId, provider })
            .onConflictDoNothing();
        const [row] = await this.db
            .select({ token: collectionHooks.token })
            .from(collectionHooks)
            .where(eq(collectionHooks.connectionId, connectionId))
            .limit(1);
        return row?.token ?? token;
    }

    /** El panel «Cobros» de una conexión: URL de avisos, totales y los últimos links. */
    async connectionDetail(tenantId: number, actor: CollectionActor, connectionId: number): Promise<CollectionConnectionDetail> {
        const editable = await this.connectors.editableConnection(tenantId, actor.userId, actor.role, connectionId);
        if (!isCollectionProvider(editable.provider)) {
            throw new BadRequestException({ code: 'not_collection', message: 'Esa conexión no cobra.', data: { status: 400 } });
        }
        const provider = editable.provider;
        const hookUrl = await this.hookUrlFor(tenantId, connectionId, provider);
        // v0.1.372 — PayPal: la app registra sola la dirección de avisos al abrir este panel.
        const paypalHook = provider === 'paypal' ? await this.ensurePaypalWebhook(tenantId, connectionId).catch(() => null) : null;
        const [hook] = await this.db
            .select({ lastHookAt: collectionHooks.lastHookAt })
            .from(collectionHooks)
            .where(eq(collectionHooks.connectionId, connectionId))
            .limit(1);
        const { conn, rows, totals } = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [conn] = await tx
                .select({
                    id: connections.id,
                    name: connections.name,
                    provider: connections.provider,
                    config: connections.config,
                    secrets: connections.secrets,
                    visibility: connections.visibility,
                })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)))
                .limit(1);
            const rows = await tx
                .select({ link: paymentLinks, listName: lists.name, listSlug: lists.slug, listSettings: lists.settings, data: records.data, createdBy: records.createdBy })
                .from(paymentLinks)
                .innerJoin(lists, eq(lists.id, paymentLinks.listId))
                .innerJoin(records, eq(records.id, paymentLinks.recordId))
                .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.connectionId, connectionId)))
                .orderBy(desc(paymentLinks.createdAt))
                .limit(100);
            const [totals] = await tx
                .select({
                    pending: sql<number>`count(*) filter (where ${paymentLinks.status} = 'pending')::int`,
                    approved: sql<number>`count(*) filter (where ${paymentLinks.status} = 'approved')::int`,
                    approvedAmount: sql<string>`coalesce(sum(${paymentLinks.paidAmount}) filter (where ${paymentLinks.status} = 'approved'), 0)`,
                })
                .from(paymentLinks)
                .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.connectionId, connectionId)));
            return { conn, rows, totals };
        });
        // v0.1.525 — el título como lo ve quien abre el panel (sin sus campos ocultos).
        const titleOf = await this.fieldsService?.titleReaderFor(tenantId, actor, rows.map((r) => ({ id: r.link.listId, settings: r.listSettings })));
        const links: PaymentLinkRow[] = rows.map((r) => ({
            ...toDto(r.link, conn?.name ?? null),
            list_name: r.listName,
            list_slug: r.listSlug,
            record_title: titleOf?.(r.link.listId, { id: r.link.recordId, createdBy: r.createdBy, data: r.data }) ?? `Registro #${r.link.recordId}`,
        }));
        const secrets = (conn?.secrets ?? {}) as Record<string, unknown>;
        return {
            connection: toConnection({
                id: connectionId,
                name: conn?.name ?? editable.name,
                provider,
                config: (conn?.config ?? {}) as Record<string, unknown>,
                visibility: conn?.visibility,
            }),
            hook_url: hookUrl,
            hook_needs_setup: provider === 'wompi' || (provider === 'paypal' && !paypalHook?.id),
            hook_auto: provider === 'paypal' && !!paypalHook?.id,
            hook_error: provider === 'paypal' ? (paypalHook?.error ?? null) : null,
            events_secret_set: typeof secrets.signing_secret === 'string' && secrets.signing_secret !== '',
            last_hook_at: hook?.lastHookAt ? hook.lastHookAt.toISOString() : null,
            links,
            totals: {
                pending: Number(totals?.pending ?? 0),
                approved: Number(totals?.approved ?? 0),
                approved_amount: Number(totals?.approvedAmount ?? 0),
            },
        };
    }

    // ── Panel del registro ──────────────────────────────────────────────

    async recordPayments(tenantId: number, actor: CollectionActor, listIdOrSlug: string, recordId: number): Promise<RecordPayments> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const ctx = await this.reachable(tenantId, list, recordId, actor, 'view');
        const conns = await this.connectionsFor(tenantId, actor);
        // v0.1.525 — lo que quien cobra no ve no se le sugiere (ni en el concepto ni en el monto).
        const hidden = await this.hiddenSlugs(tenantId, list, actor);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const rows = await tx
                .select({ link: paymentLinks, connName: connections.name })
                .from(paymentLinks)
                .leftJoin(connections, eq(connections.id, paymentLinks.connectionId))
                .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.recordId, recordId)))
                .orderBy(desc(paymentLinks.createdAt))
                .limit(50);
            const fieldRows = await tx
                .select({ id: fields.id, slug: fields.slug, type: fields.type, label: fields.label, config: fields.config })
                .from(fields)
                .where(and(eq(fields.tenantId, tenantId), eq(fields.listId, list.id)))
                // El título es el primer campo de texto POR POSICIÓN.
                .orderBy(asc(fields.position), asc(fields.id));
            const mapping = readCollectionFields(list.settings);
            const slugOf = (id: number | null): string | null => (id ? (fieldRows.find((f) => f.id === id)?.slug ?? null) : null);
            const mapped = mapping
                ? {
                      link: slugOf(mapping.link),
                      status: slugOf(mapping.status),
                      paid_at: slugOf(mapping.paid_at),
                      paid_amount: slugOf(mapping.paid_amount),
                      method: slugOf(mapping.method),
                  }
                : null;
            const hasAny = mapped && Object.values(mapped).some((v) => v !== null);
            return {
                links: rows.map((r) => toDto(r.link, r.connName ?? null)),
                connections: conns,
                fields: hasAny ? mapped : null,
                can_setup: can(actor, 'manage_fields'),
                suggested: suggestFrom(fieldRows.filter((f) => !hidden.has(f.slug)), list.settings, ctx.data, recordId),
            };
        });
    }

    /** Crea un link desde el botón «Cobrar» de un registro. */
    async createForRecord(
        tenantId: number,
        actor: CollectionActor,
        listIdOrSlug: string,
        recordId: number,
        input: CreatePaymentLinkInput,
    ): Promise<PaymentLink> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        await this.reachable(tenantId, list, recordId, actor, 'edit');
        const conns = await this.connectionsFor(tenantId, actor);
        if (!conns.some((c) => c.id === input.connection_id)) {
            throw new NotFoundException({ code: 'connection_not_found', message: 'Esa conexión de cobro no existe o no la puedes usar.', data: { status: 404 } });
        }
        let result: CreatedLink;
        try {
            result = await this.createLink(tenantId, {
                connectionId: input.connection_id,
                listId: list.id,
                recordId,
                title: input.title,
                amount: input.amount,
                currency: input.currency,
                payerEmail: input.payer_email ?? null,
                expiresDays: input.expires_days ?? null,
                userId: actor.userId,
            });
        } catch (err) {
            if (err instanceof CollectionError) {
                throw new BadRequestException({ code: 'payment_link_failed', message: err.message, data: { status: 400 } });
            }
            throw err;
        }
        this.afterWrite(tenantId, result.write);
        await this.audit.log({
            tenantId,
            userId: actor.userId,
            action: 'payment_link.create',
            targetType: 'record',
            targetId: recordId,
            targetLabel: result.link.title,
            meta: { provider: result.link.provider, amount: result.link.amount, currency: result.link.currency, list_id: list.id },
        });
        return result.link;
    }

    /**
     * Crea un link DENTRO de una transacción (el portal, que lo hace bajo un
     * candado, y la automatización comparten esto). Hace la llamada al
     * proveedor y deja el link en el registro (columnas de cobro de la lista,
     * si las tiene). Fuera de una transacción, `createLink`.
     */
    async createLinkInTx(tx: Tx, tenantId: number, opts: CreateLinkOpts): Promise<CreatedLink> {
        const { conn, brand } = await this.linkConnInTx(tx, tenantId, opts.connectionId);
        const notificationUrl = conn.provider === 'mercadopago' ? await this.hookUrlFor(tenantId, opts.connectionId, conn.provider) : null;
        const plan = this.linkPlan(conn.provider, opts, notificationUrl);
        const sent = await this.sendLink(tenantId, opts.connectionId, conn, plan.input, brand);
        return this.saveLinkInTx(tx, tenantId, opts, conn, plan, sent);
    }

    /**
     * v0.1.482 — Lo mismo que `createLinkInTx`, pero SIN una transacción
     * abierta mientras se habla con el proveedor (hasta 45 s si está lento):
     * lee la conexión, llama al proveedor y guarda el link en dos
     * transacciones cortas. Así un proveedor lento no deja a toda la app sin
     * conexiones a la base (la tienda, la agenda y los formularios públicos
     * los puede disparar cualquiera, todos a la vez).
     */
    async createLink(tenantId: number, opts: CreateLinkOpts): Promise<CreatedLink> {
        const { conn, brand } = await this.tenantDb.withTenant(tenantId, (tx) => this.linkConnInTx(tx, tenantId, opts.connectionId));
        const notificationUrl = conn.provider === 'mercadopago' ? await this.hookUrlFor(tenantId, opts.connectionId, conn.provider) : null;
        const plan = this.linkPlan(conn.provider, opts, notificationUrl);
        const sent = await this.sendLink(tenantId, opts.connectionId, conn, plan.input, brand);
        return this.tenantDb.withTenant(tenantId, (tx) => this.saveLinkInTx(tx, tenantId, opts, conn, plan, sent));
    }

    /** La conexión de cobro (y la marca, que PayPal muestra en su página). */
    private async linkConnInTx(tx: Tx, tenantId: number, connectionId: number): Promise<{ conn: LinkConn; brand: string | null }> {
        const conn = await this.connectors.integrationCredsInTx(tx, tenantId, connectionId);
        if (!conn) throw new CollectionError(`La conexión #${connectionId} ya no existe.`);
        if (!isCollectionProvider(conn.provider)) throw new CollectionError(`«${conn.name}» no es una conexión de cobro.`);
        const brand = conn.provider === 'paypal' ? await this.brandName(tx, tenantId) : null;
        return { conn: { name: conn.name, provider: conn.provider, creds: conn.creds }, brand };
    }

    /** Lo que se le pide al proveedor (o el motivo legible por el que no se puede). */
    private linkPlan(provider: CollectionProvider, opts: CreateLinkOpts, notificationUrl: string | null): LinkPlan {
        // v0.1.372 — Wompi sólo cobra en pesos y PayPal nunca en pesos: una
        // moneda que el proveedor no acepta se rechaza con el motivo.
        const currency = (provider === 'wompi' ? 'COP' : opts.currency || collectionCurrencyFor(provider, null)).toUpperCase();
        const amount = Math.round(opts.amount * 100) / 100;
        const expiresAt = opts.expiresAt ?? (opts.expiresDays && opts.expiresDays > 0 ? new Date(Date.now() + opts.expiresDays * DAY) : null);
        const reference = `ib_${randomBytes(12).toString('base64url')}`;
        const returnUrl = opts.returnUrlFor ? opts.returnUrlFor(reference) : null;
        const input: LinkInput = {
            title: opts.title.trim().slice(0, 200) || 'Pago',
            amount,
            currency,
            payerEmail: opts.payerEmail?.trim() || null,
            expiresAt,
            reference,
            notificationUrl,
            returnUrl,
        };
        const invalid = linkInputError(provider, input);
        if (invalid) throw new CollectionError(invalid);
        return { input, returnUrl };
    }

    /** La llamada al proveedor: no toca la base. */
    private async sendLink(
        tenantId: number,
        connectionId: number,
        conn: LinkConn,
        input: LinkInput,
        brand: string | null,
    ): Promise<{ externalId: string; url: string; providerOrders: PaypalOrderRef[] }> {
        const provider = conn.provider;
        if (provider === 'paypal') {
            // El link que se manda es NUESTRO; la primera orden se crea ya
            // (así una credencial que no sirve se nota ahora y no cuando el
            // cliente intenta pagar). Ver `paypal-gateway.ts`.
            const order = await this.createPaypalOrder(brand, conn.creds, input, 0);
            void this.ensurePaypalWebhook(tenantId, connectionId).catch(() => undefined);
            return { externalId: input.reference, url: this.payUrl(input.reference), providerOrders: [order] };
        }
        const req = createLinkRequest(provider, conn.creds, input, this.bases);
        let created: { externalId: string; url: string } | { error: string };
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                body: req.body,
                captureBody: true,
                timeoutMs: FETCH_TIMEOUT_MS,
            });
            created = parseCreatedLink(provider, res.status, res.body ?? '', conn.creds, input, this.bases);
        } catch (err) {
            const label = COLLECTION_PROVIDER_LABEL[provider];
            throw new CollectionError(`No pudimos comunicarnos con ${label} (${redact(err, conn.creds)}).`);
        }
        if ('error' in created) throw new CollectionError(created.error);
        return { ...created, providerOrders: [] };
    }

    /** Guarda el link y lo deja en el registro. */
    private async saveLinkInTx(
        tx: Tx,
        tenantId: number,
        opts: CreateLinkOpts,
        conn: LinkConn,
        plan: LinkPlan,
        sent: { externalId: string; url: string; providerOrders: PaypalOrderRef[] },
    ): Promise<CreatedLink> {
        const { input, returnUrl } = plan;
        const [row] = await tx
            .insert(paymentLinks)
            .values({
                tenantId,
                connectionId: opts.connectionId,
                provider: conn.provider,
                listId: opts.listId,
                recordId: opts.recordId,
                externalId: sent.externalId,
                url: sent.url,
                title: input.title,
                amount: input.amount,
                currency: input.currency,
                payerEmail: input.payerEmail,
                expiresAt: input.expiresAt,
                createdBy: opts.userId,
                reference: input.reference,
                formId: opts.formId ?? null,
                providerOrders: sent.providerOrders,
                returnUrl: conn.provider === 'paypal' ? returnUrl : null,
            })
            .returning();
        const link = row!;
        const write = await this.writeRecord(tx, tenantId, link, {
            link: link.url,
            status: 'pending',
            paid_at: null,
            paid_amount: null,
            method: null,
        });
        return { link: toDto(link, conn.name), write, context: paymentContext(link), reference: input.reference, linkField: await this.linkFieldLabel(tx, tenantId, link.listId) };
    }

    /** v0.1.365 — El nombre de la columna donde la lista guarda el link (o null). */
    private async linkFieldLabel(tx: Tx, tenantId: number, listId: number): Promise<string | null> {
        const [list] = await tx
            .select({ settings: lists.settings })
            .from(lists)
            .where(and(eq(lists.tenantId, tenantId), eq(lists.id, listId)))
            .limit(1);
        const id = readCollectionFields(list?.settings)?.link ?? null;
        if (!id) return null;
        const [f] = await tx
            .select({ label: fields.label })
            .from(fields)
            .where(and(eq(fields.tenantId, tenantId), eq(fields.listId, listId), eq(fields.id, id), isNull(fields.deletedAt)))
            .limit(1);
        return f?.label ?? null;
    }

    /** Anula un link pendiente (en Wompi además lo desactiva). */
    async cancelLink(tenantId: number, actor: CollectionActor, linkId: number): Promise<PaymentLink> {
        const link = await this.linkForActor(tenantId, actor, linkId, 'edit');
        if (link.status !== 'pending') {
            throw new BadRequestException({ code: 'link_not_pending', message: 'Sólo se anula un link pendiente.', data: { status: 400 } });
        }
        if (link.provider === 'wompi' && link.connectionId) {
            const conn = await this.connectors.integrationCredsFor(tenantId, link.connectionId);
            if (conn) {
                const base = isTestCreds('wompi', conn.creds) ? this.bases.wompiSandbox : this.bases.wompiProduction;
                await safeWebhookFetch(`${base.replace(/\/+$/, '')}/payment_links/${encodeURIComponent(link.externalId)}`, {
                    method: 'PATCH',
                    headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.creds.secret}` },
                    body: JSON.stringify({ active: false }),
                    timeoutMs: FETCH_TIMEOUT_MS,
                }).catch(() => undefined);
            }
        }
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [updated] = await tx
                .update(paymentLinks)
                .set({ status: 'cancelled', updatedAt: new Date(), note: 'Anulado desde la app.' })
                .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId), eq(paymentLinks.status, 'pending')))
                .returning();
            if (!updated) return { link, write: null };
            const write = await this.writeRecord(tx, tenantId, updated, { status: 'cancelled' });
            return { link: updated, write };
        });
        this.afterWrite(tenantId, out.write);
        await this.audit.log({
            tenantId,
            userId: actor.userId,
            action: 'payment_link.cancel',
            targetType: 'record',
            targetId: link.recordId,
            targetLabel: link.title,
            meta: { provider: link.provider, link_id: link.id },
        });
        return toDto(out.link, null);
    }

    /**
     * «Verificar»: pregunta al proveedor por los pagos del link (para cuando
     * el aviso no llegó — la URL mal pegada en Wompi, un corte de red).
     */
    async verifyLink(tenantId: number, actor: CollectionActor, linkId: number): Promise<PaymentLink> {
        const link = await this.linkForActor(tenantId, actor, linkId, 'view');
        return this.refreshLink(tenantId, link);
    }

    /**
     * v0.1.361 — Cómo quedó un pago armado por un formulario, para la página
     * de vuelta del checkout. Se busca por NUESTRA referencia (aleatoria, la
     * lleva la dirección de vuelta) y por el formulario: no sirve para ver
     * otro pago. Si sigue pendiente, se le pregunta al proveedor (a lo sumo
     * cada 15 segundos por link: el aviso a veces llega después que la
     * persona). Sólo devuelve estado, concepto y monto.
     */
    async formPaymentStatus(tenantId: number, formId: number, reference: string): Promise<PublicFormPaymentStatus | null> {
        if (!/^ib_[A-Za-z0-9_-]{8,48}$/.test(reference)) return null;
        const find = async (): Promise<PaymentLinkRowDb | undefined> =>
            (
                await this.tenantDb.withTenant(tenantId, (tx) =>
                    tx
                        .select()
                        .from(paymentLinks)
                        .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.formId, formId), eq(paymentLinks.reference, reference)))
                        .limit(1),
                )
            )[0];
        let link = await find();
        if (!link) return null;
        const stale = !link.lastCheckedAt || Date.now() - link.lastCheckedAt.getTime() > 15_000;
        if (link.status === 'pending' && stale && link.connectionId) {
            await this.refreshLink(tenantId, link).catch((err: unknown) => {
                this.logger.warn(`Link ${link!.id}: no se pudo consultar el pago al volver del checkout: ${err instanceof Error ? err.message : String(err)}`);
            });
            link = (await find()) ?? link;
        }
        const expired = link.status === 'pending' && link.expiresAt !== null && link.expiresAt.getTime() <= Date.now();
        return {
            status: formPaymentState(expired ? 'expired' : (link.status as PaymentLinkStatus)),
            title: link.title,
            amount: link.amount,
            currency: link.currency,
            // Pendiente o rechazado (un intento con la tarjeta sin fondos): se puede volver a intentar mientras el link sirva.
            url: (link.status === 'pending' || link.status === 'rejected') && !expired && !(link.expiresAt && link.expiresAt.getTime() <= Date.now()) ? link.url : null,
        };
    }

    /** Le pregunta al proveedor cómo quedó un link y aplica lo que diga. */
    private async refreshLink(tenantId: number, link: PaymentLinkRowDb): Promise<PaymentLink> {
        if (!link.connectionId || !isCollectionProvider(link.provider)) {
            throw new BadRequestException({ code: 'connection_gone', message: 'La conexión de este link ya no existe: no se puede consultar.', data: { status: 400 } });
        }
        const conn = await this.connectors.integrationCredsFor(tenantId, link.connectionId);
        if (!conn) {
            throw new BadRequestException({ code: 'connection_gone', message: 'La conexión de este link ya no existe: no se puede consultar.', data: { status: 400 } });
        }
        const provider = link.provider;
        if (provider === 'paypal') {
            await this.refreshPaypalLink(tenantId, link, conn.creds);
            const fresh = await this.tenantDb.withTenant(tenantId, (tx) =>
                tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id))).limit(1),
            );
            return toDto(fresh[0] ?? link, conn.name);
        }
        const req = searchPaymentsRequest(provider, conn.creds, { externalId: link.externalId, createdAt: link.createdAt }, this.bases);
        let payments: GatewayPayment[] | null;
        try {
            const res = await safeWebhookFetch(req.url, { method: req.method, headers: req.headers, captureBody: true, maxCaptureBytes: 2_000_000, timeoutMs: FETCH_TIMEOUT_MS });
            payments = parsePaymentSearch(provider, res.status, res.body ?? '', link.externalId);
            if (payments === null) {
                throw new BadRequestException({ code: 'verify_failed', message: providerError(provider, res.status, res.body ?? ''), data: { status: 400 } });
            }
        } catch (err) {
            if (err instanceof BadRequestException) throw err;
            throw new BadRequestException({
                code: 'verify_failed',
                message: `No pudimos comunicarnos con ${COLLECTION_PROVIDER_LABEL[provider]} (${redact(err, conn.creds)}).`,
                data: { status: 400 },
            });
        }
        const chosen = pickPayment(payments);
        if (chosen) await this.applyPayment(tenantId, link.id, chosen);
        else await this.expireIfDue(tenantId, link.id);
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx.update(paymentLinks).set({ lastCheckedAt: new Date() }).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id))),
        );
        const fresh = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id))).limit(1),
        );
        return toDto(fresh[0] ?? link, conn.name);
    }

    private async linkForActor(tenantId: number, actor: CollectionActor, linkId: number, action: 'view' | 'edit'): Promise<PaymentLinkRowDb> {
        const [link] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId))).limit(1),
        );
        if (!link) throw new NotFoundException({ code: 'link_not_found', message: 'Link de pago no encontrado.', data: { status: 404 } });
        const list = await this.lists.get(tenantId, String(link.listId));
        await this.reachable(tenantId, list, link.recordId, actor, action);
        return link;
    }

    // ── Avisos del proveedor ────────────────────────────────────────────

    /**
     * Un aviso a `POST /public/collections/:token`. Devuelve qué pasó (para
     * el log y los tests). Un aviso que no corresponde a nada nuestro se
     * contesta 200 igual (si no, el proveedor reintenta para siempre); uno que
     * falló por red se lanza para que reintente.
     */
    async handleHook(token: string, query: Record<string, unknown>, body: unknown): Promise<'applied' | 'ignored' | 'unknown_token' | 'bad_signature'> {
        if (!/^[\w-]{16,64}$/.test(token)) return 'unknown_token';
        const [hook] = await this.db.select().from(collectionHooks).where(eq(collectionHooks.token, token)).limit(1);
        if (!hook) return 'unknown_token';
        if (!isCollectionProvider(hook.provider)) return 'ignored';
        // v0.1.338 (ADR-S87) — plan sin «Integraciones»: el aviso se ignora (el
        // pago queda en el proveedor; «Verificar» lo trae al volver el módulo).
        if (await planModuleOff(this.db, hook.tenantId, 'integrations')) return 'ignored';
        await this.db.update(collectionHooks).set({ lastHookAt: new Date() }).where(eq(collectionHooks.token, token));
        const tenantId = hook.tenantId;
        const label = COLLECTION_PROVIDER_LABEL[hook.provider];
        // v0.1.285 — antes estos casos se ignoraban en silencio: los pagos
        // llegaban y el registro nunca quedaba «Pagado», sin que nadie lo supiera.
        const failed = (message: string) =>
            this.incidents?.report({
                tenantId,
                key: `collections:${hook.connectionId}:hooks`,
                source: 'collections',
                sourceId: hook.connectionId,
                title: `Los pagos de ${label} no se están registrando`,
                message,
            });
        const conn = await this.connectors.integrationCredsFor(tenantId, hook.connectionId).catch(() => null);
        if (!conn) {
            failed(`Llegó un aviso de pago y no se pudo leer la clave de ${label}. Vuelve a conectar la cuenta en Ajustes → Integraciones.`);
            return 'ignored';
        }

        // v0.1.372 — PayPal: del aviso sólo se toma QUÉ orden mirar.
        if (hook.provider === 'paypal') {
            const out = await this.paypalHook(tenantId, hook.connectionId, conn.creds, body, failed);
            if (out !== 'error') this.incidents?.resolve(tenantId, `collections:${hook.connectionId}:hooks`);
            return out === 'error' ? 'ignored' : out;
        }

        let paymentId: string | null;
        if (hook.provider === 'mercadopago') {
            // v0.1.367 — los avisos de una SUSCRIPCIÓN (la suscripción o una de
            // sus cuotas) van directo al servicio de suscripciones.
            const notice = mpNotice(query, body);
            if (notice && notice.topic !== 'payment') {
                this.incidents?.resolve(tenantId, `collections:${hook.connectionId}:hooks`);
                return this.toSubscriptions(tenantId, hook.connectionId, query, body);
            }
            paymentId = mpNotificationPaymentId(query, body);
        } else {
            const secret = (conn.creds.signingSecret ?? '').trim();
            if (secret !== '' && !verifyWompiChecksum(body, secret)) {
                failed(`Llegó un aviso de ${label} con una firma que no coincide. Revisa que el «secreto de eventos» guardado en Ajustes → Integraciones sea el de tu cuenta de ${label}.`);
                return 'bad_signature';
            }
            paymentId = wompiEventTransactionId(body);
        }
        if (!paymentId) return 'ignored';

        // El estado se RELEE del proveedor con la credencial de la empresa.
        const req = paymentRequest(hook.provider, conn.creds, paymentId, this.bases);
        const res = await safeWebhookFetch(req.url, { method: req.method, headers: req.headers, captureBody: true, timeoutMs: FETCH_TIMEOUT_MS });
        if (res.status >= 500) throw new Error(`${label} respondió ${res.status} al releer el pago`);
        if (res.status === 401 || res.status === 403) {
            failed(`${label} rechazó la clave al consultar un pago (${res.status}): puede que la hayan cambiado o revocado. Vuelve a conectar la cuenta en Ajustes → Integraciones.`);
            return 'ignored';
        }
        const payment = parsePayment(hook.provider, res.status, res.body ?? '');
        // v0.1.367 — un pago sin link puede ser la cuota de una suscripción.
        if (!payment || !payment.linkRef) {
            return hook.provider === 'mercadopago' ? this.toSubscriptions(tenantId, hook.connectionId, query, body) : 'ignored';
        }

        const [link] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: paymentLinks.id })
                .from(paymentLinks)
                .where(
                    and(
                        eq(paymentLinks.tenantId, tenantId),
                        eq(paymentLinks.provider, hook.provider),
                        eq(paymentLinks.externalId, payment.linkRef!),
                        eq(paymentLinks.connectionId, hook.connectionId),
                    ),
                )
                .limit(1),
        );
        this.incidents?.resolve(tenantId, `collections:${hook.connectionId}:hooks`);
        if (!link) {
            return hook.provider === 'mercadopago' ? this.toSubscriptions(tenantId, hook.connectionId, query, body) : 'ignored';
        }
        const changed = await this.applyPayment(tenantId, link.id, payment);
        return changed ? 'applied' : 'ignored';
    }

    /**
     * Aplica un pago a un link (con lock de la fila): estado, monto, medio y
     * fecha; las columnas del registro; y, si quedó pagado, dispara las
     * automatizaciones «Cuando se recibe un pago». Devuelve si cambió algo.
     */
    async applyPayment(tenantId: number, linkId: number, payment: GatewayPayment): Promise<boolean> {
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const locked = await tx.execute(
                sql`select id from payment_links where tenant_id = ${tenantId} and id = ${linkId} for update`,
            );
            if ((locked as unknown as { rows: unknown[] }).rows.length === 0) return null;
            const [link] = await tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId))).limit(1);
            if (!link) return null;
            const next = nextLinkState(
                { status: link.status as PaymentLinkStatus, amount: link.amount, currency: link.currency, paymentId: link.paymentId },
                payment,
            );
            if (!next) return null;
            const [updated] = await tx
                .update(paymentLinks)
                .set({
                    status: next.status,
                    paidAmount: next.paidAmount,
                    paidAt: next.paidAt,
                    method: next.method,
                    paymentId: next.paymentId,
                    note: next.note,
                    updatedAt: new Date(),
                    lastCheckedAt: new Date(),
                })
                .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, linkId)))
                .returning();
            const write = await this.writeRecord(tx, tenantId, updated!, {
                status: next.status,
                paid_at: next.paidAt,
                paid_amount: next.paidAmount,
                method: next.method,
            });
            const becamePaid = next.status === 'approved' && link.status !== 'approved';
            const readOnly = await tenantIsReadOnly(tx, tenantId);
            return { link: updated!, write, becamePaid, readOnly };
        });
        if (!out) return false;
        this.afterWrite(tenantId, out.write);
        this.realtime.records(tenantId, out.link.listId);
        if (out.becamePaid) {
            // v0.1.387 — el pago de una cita la confirma (aunque la cuenta esté en
            // solo lectura: el cliente ya pagó).
            const e = { tenantId, linkId: out.link.id, listId: out.link.listId, recordId: out.link.recordId };
            for (const fn of this.paidListeners) {
                void Promise.resolve()
                    .then(() => fn(e))
                    .catch((err: unknown) => this.logger.warn(`Link ${out.link.id}: no se pudo avisar el pago: ${err instanceof Error ? err.message : String(err)}`));
            }
        }
        if (out.becamePaid && !out.readOnly) {
            const data = out.write?.after ?? (await this.recordData(tenantId, out.link.listId, out.link.recordId)) ?? {};
            this.dispatcher.dispatch({
                tenantId,
                listId: out.link.listId,
                recordId: out.link.recordId,
                trigger: 'payment_received',
                after: data,
                payment: paymentContext(out.link),
            });
        }
        return true;
    }

    private async recordData(tenantId: number, listId: number, recordId: number): Promise<Record<string, unknown> | null> {
        const row = await this.tenantDb.withTenant(tenantId, (tx) => this.recordsRepo.findById(tx, tenantId, listId, recordId));
        return row ? (row.data as Record<string, unknown>) : null;
    }

    private async expireIfDue(tenantId: number, linkId: number): Promise<void> {
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [updated] = await tx
                .update(paymentLinks)
                .set({ status: 'expired', updatedAt: new Date() })
                .where(
                    and(
                        eq(paymentLinks.tenantId, tenantId),
                        eq(paymentLinks.id, linkId),
                        eq(paymentLinks.status, 'pending'),
                        lt(paymentLinks.expiresAt, new Date()),
                    ),
                )
                .returning();
            if (!updated) return null;
            return this.writeRecord(tx, tenantId, updated, { status: 'expired' });
        });
        this.afterWrite(tenantId, out);
    }

    /**
     * Pasa a «Vencido» los links pendientes cuya fecha ya pasó (todas las empresas).
     * v0.1.433 — antes le pregunta al proveedor: si el cliente pagó mientras el
     * servidor estaba caído y el aviso no llegó (o el proveedor dejó de
     * reintentar), el link queda pagado en vez de «Vencido». Si el proveedor no
     * responde, se reintenta en la próxima vuelta; pasado un día se vence igual.
     */
    async expireDue(now = new Date()): Promise<number> {
        const due = await this.db
            .select()
            .from(paymentLinks)
            .where(and(eq(paymentLinks.status, 'pending'), lt(paymentLinks.expiresAt, now)))
            .limit(500);
        for (const link of due) {
            const askable = link.connectionId !== null && isCollectionProvider(link.provider);
            if (askable) {
                try {
                    await this.refreshLink(link.tenantId, link);
                    continue;
                } catch (err) {
                    const lateBy = now.getTime() - (link.expiresAt?.getTime() ?? now.getTime());
                    if (lateBy < EXPIRE_ASK_GRACE_MS) {
                        this.logger.warn(`Link de pago ${link.id}: no se pudo consultar antes de vencerlo (${String(err)}); se reintenta`);
                        continue;
                    }
                }
            }
            await this.expireIfDue(link.tenantId, link.id);
        }
        return due.length;
    }

    // ── PayPal (v0.1.372) ───────────────────────────────────────────────

    private appBase(): string {
        return this.env.APP_BASE_URL.replace(/\/+$/, '');
    }

    /** El link que se le manda al cliente: NUESTRO (reusa o crea la orden de PayPal al abrirlo). */
    payUrl(reference: string): string {
        return `${this.appBase()}/api/v1/public/pay/${reference}`;
    }

    /** El nombre que ve el cliente en PayPal: el de la app de la empresa o el de la empresa. */
    private async brandName(tx: Tx, tenantId: number): Promise<string | null> {
        const [t] = await tx.select({ name: tenants.name, settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
        const appName = (t?.settings as { branding?: { app_name?: unknown } } | undefined)?.branding?.app_name;
        return typeof appName === 'string' && appName.trim() !== '' ? appName.trim() : (t?.name ?? null);
    }

    /** Crea una orden de PayPal para el link (`n` = las que ya creó: hace única la clave de idempotencia). */
    private async createPaypalOrder(brand: string | null, creds: IntegrationCreds, input: LinkInput, n: number): Promise<PaypalOrderRef> {
        const base = this.payUrl(input.reference);
        let res: { status: number; body: string };
        try {
            res = await this.paypal.call(creds, (b, token) =>
                createOrderRequest(
                    b,
                    token,
                    {
                        reference: input.reference,
                        title: input.title,
                        amount: input.amount,
                        currency: input.currency,
                        payerEmail: input.payerEmail,
                        returnUrl: `${base}/return`,
                        cancelUrl: `${base}/cancel`,
                        brandName: brand,
                    },
                    `order-${input.reference}-${n}`,
                ),
            );
        } catch (err) {
            if (err instanceof PaypalCallError) throw new CollectionError(err.message);
            throw new CollectionError(`No pudimos comunicarnos con PayPal (${redact(err, creds)}).`);
        }
        const created = parseCreatedOrder(res.status, res.body);
        if ('error' in created) throw new CollectionError(created.error);
        return { id: created.orderId, approve_url: created.approveUrl, created_at: new Date().toISOString() };
    }

    /** Un link de PayPal por nuestra referencia (la que lleva el link que tiene el cliente). */
    private async paypalLinkByReference(reference: string): Promise<PaymentLinkRowDb | null> {
        if (!/^ib_[A-Za-z0-9_-]{8,48}$/.test(reference)) return null;
        // Conexión base: el cliente no tiene sesión y la referencia (aleatoria) es la llave.
        const [row] = await this.db
            .select()
            .from(paymentLinks)
            .where(and(eq(paymentLinks.reference, reference), eq(paymentLinks.provider, 'paypal')))
            .limit(1);
        return row ?? null;
    }

    private async companyName(tenantId: number): Promise<string | null> {
        const [t] = await this.db.select({ name: tenants.name, settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
        const appName = (t?.settings as { branding?: { app_name?: unknown } } | undefined)?.branding?.app_name;
        return typeof appName === 'string' && appName.trim() !== '' ? appName.trim() : (t?.name ?? null);
    }

    private payPage(link: PaymentLinkRowDb | null, company: string | null, state: PaypalPayPage['state'], extra: Partial<PaypalPayPage> = {}): PaypalPayOutcome {
        return {
            kind: 'page',
            page: {
                state,
                company,
                title: link?.title ?? null,
                amount: link ? Number(link.amount) : null,
                currency: link?.currency ?? null,
                retryUrl: null,
                message: null,
                ...extra,
            },
        };
    }

    /** Cómo se ve el link según su estado (pagado, vencido, anulado…). Null = se puede pagar. */
    private settledPage(link: PaymentLinkRowDb, company: string | null): PaypalPayOutcome | null {
        const status = link.status as PaymentLinkStatus;
        if (status === 'approved' || status === 'mismatch') return this.payPage(link, company, 'paid');
        if (status === 'refunded') return this.payPage(link, company, 'refunded');
        if (status === 'cancelled') return this.payPage(link, company, 'cancelled');
        if (status === 'expired' || (link.expiresAt && link.expiresAt.getTime() <= Date.now())) return this.payPage(link, company, 'expired');
        return null;
    }

    /**
     * El cliente abre el link: si se puede pagar, a PayPal (con la orden
     * reciente, o con una nueva si la anterior ya se usó o venció); si no, una
     * página que dice por qué (ya pagado, vencido, anulado). Dos clics a la vez
     * no crean dos órdenes: un lock por link.
     */
    async paypalVisit(reference: string): Promise<PaypalPayOutcome> {
        const link = await this.paypalLinkByReference(reference);
        if (!link) return this.payPage(null, null, 'not_found');
        const company = await this.companyName(link.tenantId);
        if (await planModuleOff(this.db, link.tenantId, 'integrations')) return this.payPage(link, company, 'unavailable');
        const settled = this.settledPage(link, company);
        if (settled) return settled;
        if (!link.connectionId) return this.payPage(link, company, 'unavailable');
        const conn = await this.connectors.integrationCredsFor(link.tenantId, link.connectionId).catch(() => null);
        if (!conn || conn.provider !== 'paypal') return this.payPage(link, company, 'unavailable');
        try {
            const url = await this.tenantDb.withTenant(link.tenantId, async (tx) => {
                await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`paypalorder:${link.id}`}))`);
                const [fresh] = await tx
                    .select()
                    .from(paymentLinks)
                    .where(and(eq(paymentLinks.tenantId, link.tenantId), eq(paymentLinks.id, link.id)))
                    .limit(1);
                if (!fresh) return null;
                const orders = readPaypalOrders(fresh.providerOrders);
                const reuse = fresh.status === 'pending' ? reusableOrder(orders, new Date()) : null;
                if (reuse) return reuse.approve_url;
                const order = await this.createPaypalOrder(
                    await this.brandName(tx, link.tenantId),
                    conn.creds,
                    {
                        title: fresh.title,
                        amount: Number(fresh.amount),
                        currency: fresh.currency,
                        payerEmail: fresh.payerEmail,
                        expiresAt: fresh.expiresAt,
                        reference,
                        notificationUrl: null,
                    },
                    orders.length,
                );
                await tx
                    .update(paymentLinks)
                    .set({ providerOrders: appendOrder(orders, order), updatedAt: new Date() })
                    .where(and(eq(paymentLinks.tenantId, link.tenantId), eq(paymentLinks.id, link.id)));
                return order.approve_url;
            });
            if (!url) return this.payPage(link, company, 'not_found');
            return { kind: 'redirect', url };
        } catch (err) {
            this.logger.warn(`Link ${link.id}: no se pudo abrir el pago en PayPal: ${err instanceof Error ? err.message : String(err)}`);
            return this.payPage(link, company, 'error', { retryUrl: this.payUrl(reference) });
        }
    }

    /**
     * El cliente vuelve de PayPal (`?token=<orden>`): la app CAPTURA la orden
     * aprobada — aprobar no es pagar — y aplica el resultado. Después, a la
     * página del formulario si el link vino de uno; si no, a una página propia.
     */
    async paypalReturn(reference: string, orderId: string | null): Promise<PaypalPayOutcome> {
        const link = await this.paypalLinkByReference(reference);
        if (!link) return this.payPage(null, null, 'not_found');
        const company = await this.companyName(link.tenantId);
        const conn = link.connectionId ? await this.connectors.integrationCredsFor(link.tenantId, link.connectionId).catch(() => null) : null;
        let processed: PaypalOrderView | null = null;
        if (conn && conn.provider === 'paypal' && !(await planModuleOff(this.db, link.tenantId, 'integrations'))) {
            const known = readPaypalOrders(link.providerOrders).some((o) => o.id === orderId);
            try {
                if (orderId && isPaypalId(orderId) && known) processed = await this.processPaypalOrder(link.tenantId, link, conn.creds, orderId);
                else await this.refreshPaypalLink(link.tenantId, link, conn.creds);
            } catch (err) {
                this.logger.warn(`Link ${link.id}: no se pudo confirmar el pago al volver de PayPal: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        const [fresh] = await this.tenantDb.withTenant(link.tenantId, (tx) =>
            tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, link.tenantId), eq(paymentLinks.id, link.id))).limit(1),
        );
        const now = fresh ?? link;
        if (now.returnUrl && now.returnUrl.startsWith('https://')) return { kind: 'redirect', url: now.returnUrl };
        const status = now.status as PaymentLinkStatus;
        if (status === 'approved' || status === 'mismatch') return this.payPage(now, company, 'paid_now');
        if (status === 'refunded') return this.payPage(now, company, 'refunded');
        if (status === 'rejected') return this.payPage(now, company, 'failed', { retryUrl: this.payUrl(reference), message: now.note });
        if (processed?.payment?.status === 'pending' && processed.payment.note) {
            return this.payPage(now, company, 'review', { message: processed.payment.note });
        }
        return this.payPage(now, company, 'confirming', { retryUrl: this.payUrl(reference) });
    }

    /** El cliente tocó «Cancelar» en PayPal: vuelve al formulario, o una página para reintentar. */
    async paypalCancel(reference: string): Promise<PaypalPayOutcome> {
        const link = await this.paypalLinkByReference(reference);
        if (!link) return this.payPage(null, null, 'not_found');
        if (link.returnUrl && link.returnUrl.startsWith('https://')) return { kind: 'redirect', url: link.returnUrl };
        const company = await this.companyName(link.tenantId);
        const settled = this.settledPage(link, company);
        if (settled) return settled;
        return this.payPage(link, company, 'cancelled_by_payer', { retryUrl: this.payUrl(reference) });
    }

    /**
     * Lee una orden del link en PayPal, la CAPTURA si el cliente la aprobó y
     * aplica el pago. La orden tiene que ser de ESE link (su `custom_id` es
     * nuestra referencia): una orden de otro link o de otra cuenta no toca nada.
     */
    private async processPaypalOrder(
        tenantId: number,
        link: PaymentLinkRowDb,
        creds: IntegrationCreds,
        orderId: string,
        prefetched: PaypalOrderView | null = null,
    ): Promise<PaypalOrderView | null> {
        let view = prefetched;
        if (!view) {
            const res = await this.paypal.call(creds, (b, t) => getOrderRequest(b, t, orderId));
            if (res.status >= 500) throw new Error(`PayPal respondió ${res.status} al leer la orden`);
            if (res.status === 401 || res.status === 403) throw new PaypalCallError(paypalError(res.status, res.body));
            view = parseOrder(res.status, res.body);
        }
        if (!view || view.reference !== link.reference) return null;
        if (view.needsCapture && (link.status === 'pending' || link.status === 'rejected')) {
            const cap = await this.paypal.call(creds, (b, t) => captureOrderRequest(b, t, orderId));
            if (cap.status === 200 || cap.status === 201) {
                view = parseOrder(cap.status, cap.body) ?? view;
            } else if (cap.status >= 500) {
                throw new Error(`PayPal respondió ${cap.status} al cobrar la orden`);
            } else {
                // 422: ya estaba cobrada (otro aviso llegó primero) o el medio de pago se rechazó.
                const again = await this.paypal.call(creds, (b, t) => getOrderRequest(b, t, orderId));
                const reread = parseOrder(again.status, again.body);
                if (reread && !reread.needsCapture) {
                    view = reread;
                } else if (/INSTRUMENT_DECLINED|PAYER_ACTION_REQUIRED|TRANSACTION_REFUSED/.test(cap.body)) {
                    view = {
                        ...view,
                        needsCapture: false,
                        payment: {
                            paymentId: orderId,
                            status: 'rejected',
                            amount: view.payment?.amount ?? Number(link.amount),
                            currency: view.payment?.currency ?? link.currency,
                            paidAt: null,
                            method: view.payment?.method ?? 'PayPal',
                            linkRef: link.reference,
                            note: 'Rechazado: el medio de pago no se aprobó en PayPal. El cliente puede volver a intentar con otro.',
                        },
                    };
                } else {
                    this.logger.warn(`Link ${link.id}: PayPal no cobró la orden ${orderId}: ${paypalError(cap.status, cap.body)}`);
                }
            }
        }
        if (view.status !== 'CREATED' && view.status !== 'PAYER_ACTION_REQUIRED') {
            await this.tenantDb.withTenant(tenantId, async (tx) => {
                const [row] = await tx
                    .select({ orders: paymentLinks.providerOrders })
                    .from(paymentLinks)
                    .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id)))
                    .limit(1);
                if (!row) return;
                await tx
                    .update(paymentLinks)
                    .set({ providerOrders: markOrderDone(readPaypalOrders(row.orders), orderId) })
                    .where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id)));
            });
        }
        if (view.payment) await this.applyPayment(tenantId, link.id, view.payment);
        return view;
    }

    /** «Verificar» de un link de PayPal: revisa sus órdenes (las más nuevas primero). */
    private async refreshPaypalLink(tenantId: number, link: PaymentLinkRowDb, creds: IntegrationCreds): Promise<void> {
        const orders = readPaypalOrders(link.providerOrders).slice(-5).reverse();
        let any = false;
        try {
            for (const o of orders) {
                // Releer el link: una orden anterior puede haberlo dejado pagado.
                const [current] = await this.tenantDb.withTenant(tenantId, (tx) =>
                    tx.select().from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id))).limit(1),
                );
                const view = await this.processPaypalOrder(tenantId, current ?? link, creds, o.id);
                if (view?.payment) any = true;
            }
        } catch (err) {
            throw new BadRequestException({
                code: 'verify_failed',
                message: err instanceof PaypalCallError ? err.message : `No pudimos comunicarnos con PayPal (${redact(err, creds)}).`,
                data: { status: 400 },
            });
        }
        if (!any) await this.expireIfDue(tenantId, link.id);
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx.update(paymentLinks).set({ lastCheckedAt: new Date() }).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id))),
        );
    }

    /** Un aviso de PayPal: qué orden mirar; el estado se relee y se aplica. */
    private async paypalHook(
        tenantId: number,
        connectionId: number,
        creds: IntegrationCreds,
        body: unknown,
        failed: (message: string) => void,
    ): Promise<'applied' | 'ignored' | 'error'> {
        const notice = paypalNotice(body);
        // v0.1.373 — Los de suscripciones (y los cobros de una suscripción) los procesa el servicio de suscripciones.
        if (notice?.kind === 'other' && /^(BILLING\.SUBSCRIPTION\.|PAYMENT\.SALE\.)/.test(notice.eventType)) {
            try {
                return await this.toSubscriptions(tenantId, connectionId, {}, body);
            } catch (err) {
                if (err instanceof PaypalCallError) {
                    failed(`PayPal rechazó la clave al consultar una suscripción (${err.message}). Vuelve a conectar la cuenta en Ajustes → Integraciones.`);
                    return 'error';
                }
                throw err;
            }
        }
        if (!notice || notice.kind === 'other') return 'ignored';
        try {
            let orderId = notice.kind === 'order' ? notice.orderId : notice.orderId;
            if (!orderId && notice.kind === 'capture') {
                const res = await this.paypal.call(creds, (b, t) => getCaptureRequest(b, t, notice.captureId));
                if (res.status >= 500) throw new Error(`PayPal respondió ${res.status} al leer el cobro`);
                orderId = parseCaptureOrderId(res.status, res.body);
            }
            if (!orderId) return 'ignored';
            const res = await this.paypal.call(creds, (b, t) => getOrderRequest(b, t, orderId!));
            if (res.status >= 500) throw new Error(`PayPal respondió ${res.status} al leer la orden`);
            if (res.status === 401 || res.status === 403) throw new PaypalCallError(paypalError(res.status, res.body));
            const view = parseOrder(res.status, res.body);
            if (!view?.reference) return 'ignored';
            const [link] = await this.tenantDb.withTenant(tenantId, (tx) =>
                tx
                    .select()
                    .from(paymentLinks)
                    .where(
                        and(
                            eq(paymentLinks.tenantId, tenantId),
                            eq(paymentLinks.provider, 'paypal'),
                            eq(paymentLinks.reference, view.reference!),
                            eq(paymentLinks.connectionId, connectionId),
                        ),
                    )
                    .limit(1),
            );
            if (!link) return 'ignored';
            const before = link.status;
            const out = await this.processPaypalOrder(tenantId, link, creds, orderId, view);
            const [after] = await this.tenantDb.withTenant(tenantId, (tx) =>
                tx.select({ status: paymentLinks.status }).from(paymentLinks).where(and(eq(paymentLinks.tenantId, tenantId), eq(paymentLinks.id, link.id))).limit(1),
            );
            return out?.payment && after?.status !== before ? 'applied' : 'ignored';
        } catch (err) {
            if (err instanceof PaypalCallError) {
                failed(`PayPal rechazó la clave al consultar un pago (${err.message}). Vuelve a conectar la cuenta en Ajustes → Integraciones.`);
                return 'error';
            }
            throw err;
        }
    }

    /** El estado guardado del registro automático de avisos en PayPal. */
    private async paypalWebhookState(tenantId: number, connectionId: number): Promise<PaypalWebhookState | null> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ provider: connections.provider, config: connections.config })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)))
                .limit(1),
        );
        if (!row || row.provider !== 'paypal') return null;
        const raw = (row.config as Record<string, unknown>).paypal_webhook;
        const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
        return {
            id: typeof o.id === 'string' && isPaypalId(o.id) ? o.id : null,
            client_id: typeof o.client_id === 'string' ? o.client_id : null,
            error: typeof o.error === 'string' ? o.error : null,
            at: typeof o.at === 'string' ? o.at : null,
        };
    }

    /**
     * Registra SOLA la URL de avisos en la cuenta de PayPal de la empresa (la
     * persona no tiene que entrar a developer.paypal.com). Se recuerda con qué
     * Client ID se registró: si la empresa cambia de app, se registra de nuevo.
     * Un intento fallido se reintenta a lo sumo cada hora.
     */
    async ensurePaypalWebhook(tenantId: number, connectionId: number, force = false): Promise<PaypalWebhookState | null> {
        const state = await this.paypalWebhookState(tenantId, connectionId);
        if (!state) return null;
        const conn = await this.connectors.integrationCredsFor(tenantId, connectionId).catch(() => null);
        if (!conn) return state;
        const clientId = (conn.creds.fields.client_id ?? '').trim();
        if (state.id && state.client_id === clientId) return state;
        const recent = state.at && Date.now() - new Date(state.at).getTime() < 60 * 60 * 1000;
        if (!force && state.error && recent && state.client_id === clientId) return state;
        const save = async (next: PaypalWebhookState): Promise<PaypalWebhookState> => {
            await this.connectors.rememberConfig(tenantId, connectionId, { paypal_webhook: next });
            return next;
        };
        const now = new Date().toISOString();
        if (!this.appBase().startsWith('https://')) {
            return save({
                id: null,
                client_id: clientId,
                at: now,
                error: 'Esta instalación no tiene una dirección https y PayPal sólo avisa a direcciones https. La app igual confirma cada pago cuando el cliente vuelve de PayPal y con «Verificar».',
            });
        }
        const url = await this.hookUrlFor(tenantId, connectionId, 'paypal');
        try {
            const listed = await this.paypal.call(conn.creds, (b, t) => listWebhooksRequest(b, t));
            let id = findWebhook(listed.status, listed.body, url);
            if (!id) {
                const created = await this.paypal.call(conn.creds, (b, t) => createWebhookRequest(b, t, url));
                const parsed = parseCreatedWebhook(created.status, created.body);
                if ('id' in parsed) id = parsed.id;
                else if (parsed.exists) {
                    const again = await this.paypal.call(conn.creds, (b, t) => listWebhooksRequest(b, t));
                    id = findWebhook(again.status, again.body, url);
                } else {
                    return save({ id: null, client_id: clientId, at: now, error: parsed.error });
                }
            }
            if (!id) return save({ id: null, client_id: clientId, at: now, error: 'PayPal no devolvió la dirección de avisos registrada.' });
            return save({ id, client_id: clientId, at: now, error: null });
        } catch (err) {
            const message = err instanceof PaypalCallError ? err.message : `No pudimos comunicarnos con PayPal (${redact(err, conn.creds)}).`;
            return save({ id: null, client_id: clientId, at: now, error: message });
        }
    }

    /** Al borrar la conexión: saca de la cuenta de PayPal la dirección de avisos que registró la app. */
    private async forgetPaypalWebhook(tenantId: number, connectionId: number): Promise<void> {
        const state = await this.paypalWebhookState(tenantId, connectionId);
        if (!state?.id) return;
        const conn = await this.connectors.integrationCredsFor(tenantId, connectionId).catch(() => null);
        if (!conn || (conn.creds.fields.client_id ?? '').trim() !== state.client_id) return;
        await this.paypal.call(conn.creds, (b, t) => deleteWebhookRequest(b, t, state.id!));
    }

    // ── Columnas de cobro en la lista ───────────────────────────────────

    /**
     * «Agregar columnas»: usa las que la lista YA tiene para el cobro (un
     * «Link de pago» creado a mano) y crea sólo las que falten. Guarda el
     * mapeo en `settings.collections.fields`.
     */
    async setupFields(tenantId: number, actor: CollectionActor, listIdOrSlug: string): Promise<CollectionFields> {
        if (!this.fieldsService) throw new Error('FieldsService no disponible');
        const { id } = await this.lists.get(tenantId, listIdOrSlug);
        // De a uno por lista: el segundo pedido ve las columnas del primero.
        return this.columnsInOrder.run(`${tenantId}:${id}`, async () => {
            const list = await this.lists.get(tenantId, String(id));
            const current = await this.fieldsService!.listByListId(tenantId, id);
            const suggested = suggestCollectionFields(current, readCollectionFields(list.settings));
            const input: SetCollectionFieldsInput = {};
            for (const role of COLLECTION_FIELD_ROLES) input[role] = suggested[role] ?? 'create';
            return this.setFieldsNow(tenantId, actor, String(id), input);
        });
    }

    /** Las columnas de cobro de la lista (null = todavía no eligió ninguna). */
    async getFields(tenantId: number, listIdOrSlug: string): Promise<CollectionFields | null> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return readCollectionFields(list.settings);
    }

    /**
     * v0.1.365 — Elegir dónde se guarda cada dato del cobro: una columna que
     * ya existe (de un tipo que sirva), una nueva (`'create'`) o ninguna
     * (`null`). Lo que no viene, queda como estaba. Un estado en una lista de
     * opciones recibe las opciones del pago que le falten (si no, cada valor
     * que se escribe se saltearía).
     */
    async setFields(tenantId: number, actor: CollectionActor, listIdOrSlug: string, input: SetCollectionFieldsInput): Promise<CollectionFields> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return this.columnsInOrder.run(`${tenantId}:${list.id}`, () => this.setFieldsNow(tenantId, actor, String(list.id), input));
    }

    private async setFieldsNow(tenantId: number, actor: CollectionActor, listIdOrSlug: string, input: SetCollectionFieldsInput): Promise<CollectionFields> {
        if (!this.fieldsService) throw new Error('FieldsService no disponible');
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const current = await this.fieldsService.listByListId(tenantId, list.id);
        const byId = new Map(current.map((f) => [f.id, f]));
        const existing = readCollectionFields(list.settings);
        const mapping: CollectionFields = {
            link: null,
            status: null,
            paid_at: null,
            paid_amount: null,
            method: null,
            ...(existing ?? {}),
        };
        // Columnas borradas desde la última vez: se olvidan.
        for (const role of COLLECTION_FIELD_ROLES) if (mapping[role] !== null && !byId.has(mapping[role]!)) mapping[role] = null;

        const bad = (message: string): never => {
            throw new BadRequestException({ code: 'invalid_collection_fields', message, data: { status: 400 } });
        };
        // Primero se validan las columnas elegidas (nada se crea si algo está mal).
        const used = new Map<number, CollectionFieldRole>();
        for (const role of COLLECTION_FIELD_ROLES) {
            const choice = input[role];
            if (typeof choice !== 'number') continue;
            const f = byId.get(choice);
            if (!f) bad(`«${COLLECTION_FIELD_LABELS[role]}»: esa columna no es de esta lista.`);
            if (!COLLECTION_FIELD_TYPES[role].includes(f!.type)) {
                bad(`«${COLLECTION_FIELD_LABELS[role]}» no se puede guardar en «${f!.label}»: esa columna es de otro tipo.`);
            }
            const other = used.get(choice);
            if (other) bad(`«${f!.label}» no puede guardar a la vez «${COLLECTION_FIELD_LABELS[other]}» y «${COLLECTION_FIELD_LABELS[role]}».`);
            used.set(choice, role);
        }

        const currencyField = current.find((f) => f.type === 'currency');
        const currency =
            ((currencyField?.config as Record<string, unknown> | undefined)?.currency as string | undefined) ?? 'COP';
        const statusOptions = Object.values(PAYMENT_STATUS_OPTIONS).map((o) => ({ value: o.value, label: o.label, color: o.color }));
        const spec: Record<CollectionFieldRole, { type: FieldType; config?: Record<string, unknown> }> = {
            link: { type: 'url' },
            status: { type: 'select', config: { options: statusOptions } },
            paid_at: { type: 'datetime' },
            paid_amount: { type: 'currency', config: { currency, precision: currency === 'COP' ? 0 : 2 } },
            method: { type: 'text' },
        };
        for (const role of COLLECTION_FIELD_ROLES) {
            const choice = input[role];
            if (choice === undefined) continue;
            if (choice === null) {
                mapping[role] = null;
                continue;
            }
            if (choice === 'create') {
                // «Crear» con una columna ya elegida y viva para ese dato no duplica.
                if (mapping[role] !== null) continue;
                const created = await this.fieldsService.create(tenantId, String(list.id), {
                    label: COLLECTION_FIELD_LABELS[role],
                    type: spec[role].type,
                    config: spec[role].config,
                });
                mapping[role] = created.id;
                continue;
            }
            mapping[role] = choice;
            const f = byId.get(choice)!;
            if (role === 'status' && f.type === 'select') {
                const opts = Array.isArray((f.config as { options?: unknown })?.options) ? ((f.config as { options: Array<{ value?: unknown }> }).options) : [];
                const have = new Set(opts.map((o) => o?.value));
                const missing = statusOptions.filter((o) => !have.has(o.value));
                if (missing.length > 0) {
                    await this.fieldsService.update(tenantId, String(list.id), String(f.id), {
                        config: { ...(f.config as Record<string, unknown>), options: [...opts, ...missing] },
                    });
                }
            }
        }
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(lists)
                .set({
                    settings: sql`jsonb_set(coalesce(${lists.settings}, '{}'::jsonb), '{collections}', ${JSON.stringify({ fields: mapping })}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(lists.tenantId, tenantId), eq(lists.id, list.id))),
        );
        await this.audit.log({
            tenantId,
            userId: actor.userId,
            action: 'collections.setup',
            targetType: 'list',
            targetId: list.id,
            targetLabel: list.name,
            meta: { fields: mapping },
        });
        this.realtime.records(tenantId, list.id);
        return mapping;
    }

    /**
     * Escribe el cobro en el registro, en las columnas mapeadas que sigan
     * existiendo. Cada valor pasa por el validador del campo (si la persona
     * cambió las opciones del estado, ese valor se saltea en vez de romper).
     */
    private async writeRecord(
        tx: Tx,
        tenantId: number,
        link: PaymentLinkRowDb,
        values: Partial<Record<CollectionFieldRole, unknown>>,
    ): Promise<RecordWrite | null> {
        const [list] = await tx
            .select({ settings: lists.settings })
            .from(lists)
            .where(and(eq(lists.tenantId, tenantId), eq(lists.id, link.listId)))
            .limit(1);
        const mapping = readCollectionFields(list?.settings);
        if (!mapping) return null;
        const ids = COLLECTION_FIELD_ROLES.map((r) => mapping[r]).filter((id): id is number => id !== null);
        if (ids.length === 0) return null;
        const fieldRows = await tx
            .select({ id: fields.id, type: fields.type, config: fields.config })
            .from(fields)
            .where(and(eq(fields.tenantId, tenantId), eq(fields.listId, link.listId), inArray(fields.id, ids)));
        // Con lock: se mezcla en JS y se reescribe el `data` entero (ver findByIdForUpdate).
        const record = await this.recordsRepo.findByIdForUpdate(tx, tenantId, link.listId, link.recordId);
        if (!record) return null;
        const before = record.data as Record<string, unknown>;
        const after = { ...before };
        let timeZone: string | null = null;
        for (const role of COLLECTION_FIELD_ROLES) {
            if (!(role in values)) continue;
            const fieldId = mapping[role];
            const field = fieldId ? fieldRows.find((f) => f.id === fieldId) : undefined;
            if (!field) continue;
            if (role === 'paid_at' && field.type === 'date' && timeZone === null) {
                const [t] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
                timeZone = parseTenantTimeZone(t?.settings) ?? 'UTC';
            }
            const raw = toFieldValue(role, values[role], field.type as FieldType, timeZone ?? 'UTC');
            const key = jsonbKeyForField(field.id);
            if (raw === null) {
                delete after[key];
                continue;
            }
            const v = validateFieldValue({ type: field.type as FieldType, config: field.config, is_required: false }, raw);
            if (v.ok) after[key] = v.value;
        }
        if (JSON.stringify(before) === JSON.stringify(after)) return null;
        const updated = await this.recordsRepo.updateData(tx, tenantId, link.listId, link.recordId, after, 0);
        if (!updated) return null;
        await this.activity.logInTx(tx, {
            tenantId,
            listId: link.listId,
            recordId: link.recordId,
            userId: null,
            action: 'record_updated',
            diff: computeDiff(before, after),
        });
        return { listId: link.listId, recordId: link.recordId, before, after: updated.data as Record<string, unknown> };
    }

    /** Fuera de la transacción: refrescar pantallas y avisar a las automatizaciones. */
    private afterWrite(tenantId: number, write: RecordWrite | null): void {
        if (!write) return;
        this.realtime.records(tenantId, write.listId);
        this.dispatcher.dispatch({
            tenantId,
            listId: write.listId,
            recordId: write.recordId,
            trigger: 'record_updated',
            after: write.after,
            before: write.before,
        });
    }

    /** ¿La persona alcanza el registro? (mismo ACL que editar/ver la fila). */
    /** Los campos que quien pregunta no ve (los suyos y lo que se calcula con ellos). */
    private async hiddenSlugs(tenantId: number, list: { id: number; settings: Record<string, unknown> }, actor: CollectionActor): Promise<Set<string>> {
        if (!this.fieldsService) return hiddenFieldsFor(list.settings, actor);
        return this.fieldsService.hiddenSlugsFor(tenantId, list, await this.fieldsService.listByListId(tenantId, list.id), actor);
    }

    private async reachable(
        tenantId: number,
        list: { id: number; settings: Record<string, unknown> },
        recordId: number,
        actor: CollectionActor,
        action: 'view' | 'edit',
    ): Promise<{ data: Record<string, unknown> }> {
        const row = await this.tenantDb.withTenant(tenantId, (tx) => this.recordsRepo.findById(tx, tenantId, list.id, recordId));
        const reach = row !== null && listRowInScope(list.settings, actor, action, { createdBy: row.createdBy, data: row.data });
        if (!reach || !row) {
            throw new NotFoundException({ code: 'record_not_found', message: `Registro ${recordId} no encontrado`, data: { status: 404 } });
        }
        return { data: row.data as Record<string, unknown> };
    }
}

// ── Helpers puros ───────────────────────────────────────────────────────

function toConnection(r: { id: number; name: string; provider: string; config: Record<string, unknown>; visibility?: string }): CollectionConnection {
    const f = (r.config.fields ?? {}) as Record<string, unknown>;
    return {
        id: r.id,
        name: r.name,
        provider: r.provider as CollectionProvider,
        // v0.1.390 — con nombre propio («Mercado Pago tienda») se muestra ése.
        account_label: r.config.custom_name === true ? r.name : typeof r.config.account_label === 'string' ? r.config.account_label : null,
        test_mode: f.test_mode === 'true',
        shared: r.visibility !== 'private',
    };
}

function toDto(r: PaymentLinkRowDb, connectionName: string | null): PaymentLink {
    return {
        id: r.id,
        provider: r.provider as CollectionProvider,
        connection_id: r.connectionId,
        connection_name: connectionName,
        list_id: r.listId,
        record_id: r.recordId,
        title: r.title,
        amount: Number(r.amount),
        currency: r.currency,
        status: r.status as PaymentLinkStatus,
        url: r.url,
        payer_email: r.payerEmail,
        expires_at: r.expiresAt ? r.expiresAt.toISOString() : null,
        paid_amount: r.paidAmount === null ? null : Number(r.paidAmount),
        paid_at: r.paidAt ? r.paidAt.toISOString() : null,
        method: r.method,
        payment_id: r.paymentId,
        note: r.note,
        created_at: r.createdAt.toISOString(),
        updated_at: r.updatedAt.toISOString(),
        last_checked_at: r.lastCheckedAt ? r.lastCheckedAt.toISOString() : null,
    };
}

/** El valor de un rol en el tipo de su columna (o `null` para vaciarla). */
export function toFieldValue(role: CollectionFieldRole, value: unknown, type: FieldType, timeZone = 'UTC'): unknown {
    if (value === null || value === undefined || value === '') return null;
    if (role === 'status') {
        const opt = PAYMENT_STATUS_OPTIONS[value as PaymentLinkStatus];
        if (!opt) return null;
        return type === 'select' ? opt.value : type === 'multi_select' ? [opt.value] : opt.label;
    }
    if (role === 'paid_at') {
        const d = value instanceof Date ? value : new Date(String(value));
        if (Number.isNaN(d.getTime())) return null;
        if (type === 'datetime') return d.toISOString();
        // v0.1.365 — una columna de sólo fecha toma el día de la empresa: un
        // pago a las 9 p. m. en Bogotá no puede quedar con la fecha de mañana.
        try {
            return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
        } catch {
            return d.toISOString().slice(0, 10);
        }
    }
    if (role === 'paid_amount') {
        const n = Number(value);
        if (!Number.isFinite(n)) return null;
        return type === 'text' || type === 'long_text' ? String(n) : n;
    }
    return String(value);
}

function paymentContext(link: PaymentLinkRowDb): PaymentContext {
    return {
        link: link.url,
        monto: Number(link.amount),
        moneda: link.currency,
        estado: PAYMENT_STATUS_OPTIONS[link.status as PaymentLinkStatus]?.label ?? link.status,
        monto_pagado: link.paidAmount === null ? null : Number(link.paidAmount),
        metodo: link.method,
        fecha: link.paidAt ? link.paidAt.toISOString() : null,
        concepto: link.title,
        id: link.paymentId,
        proveedor: COLLECTION_PROVIDER_LABEL[link.provider as CollectionProvider] ?? link.provider,
    };
}

function recordTitle(titleFieldId: number | null, data: Record<string, unknown>, recordId: number): string {
    const v = titleFieldId ? data[jsonbKeyForField(titleFieldId)] : null;
    return typeof v === 'string' && v.trim() !== '' ? v : `Registro #${recordId}`;
}

/** Sugerencias del formulario «Cobrar»: el título, un monto y un correo del registro. */
function suggestFrom(
    fieldRows: Array<{ id: number; slug: string; type: string; label: string; config: Record<string, unknown> }>,
    settings: Record<string, unknown>,
    data: Record<string, unknown>,
    recordId: number,
): RecordPayments['suggested'] {
    const titleId = resolveTitleFieldId(fieldRows.map((f) => ({ id: f.id, type: f.type as FieldType })), settings);
    const mapping = readCollectionFields(settings);
    const skip = new Set(mapping ? Object.values(mapping).filter((v): v is number => v !== null) : []);
    const money = /monto|total|valor|saldo|precio|importe|cuota|amount|price/i;
    const numeric = fieldRows.filter((f) => !skip.has(f.id) && (f.type === 'currency' || f.type === 'number'));
    const pickAmount =
        numeric.find((f) => f.type === 'currency' && money.test(`${f.slug} ${f.label}`)) ??
        numeric.find((f) => f.type === 'currency') ??
        numeric.find((f) => money.test(`${f.slug} ${f.label}`));
    const rawAmount = pickAmount ? Number(data[jsonbKeyForField(pickAmount.id)]) : NaN;
    const email = fieldRows.find((f) => f.type === 'email' && typeof data[jsonbKeyForField(f.id)] === 'string');
    const currency = pickAmount?.type === 'currency' ? ((pickAmount.config.currency as string | undefined) ?? null) : null;
    return {
        title: recordTitle(titleId, data, recordId),
        amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : null,
        currency,
        payer_email: email ? (data[jsonbKeyForField(email.id)] as string) : null,
    };
}

function redact(err: unknown, creds: IntegrationCreds): string {
    let message = err instanceof Error ? err.message : String(err);
    for (const s of [creds.secret, creds.signingSecret ?? '']) {
        if (s && s.length >= 4) message = message.split(s).join('••••');
    }
    return message;
}

/** v0.1.361 — El estado de un link como lo ve la persona que paga. */
function formPaymentState(status: PaymentLinkStatus): FormPaymentState {
    switch (status) {
        case 'approved':
            return 'paid';
        case 'pending':
            return 'pending';
        case 'expired':
            return 'expired';
        case 'cancelled':
        case 'refunded':
            return 'cancelled';
        // Rechazado o con otro monto: para quien paga, no se completó.
        default:
            return 'failed';
    }
}
