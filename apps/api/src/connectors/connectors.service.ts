import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
    INTEGRATION_PROVIDER_DEFS,
    connectorSettingsSchema,
    integrationDef,
    integrationScopes,
    scopesForRefresh,
    isIntegrationKey,
    integrationPolicies,
    isMailAccountIntegration,
    isSmsProvider,
    smsRecipient,
    smsSegments,
    teamsChannelLink,
    type SmsProviderKey,
    type TeamsChannelOption,
    type ProposalTemplateOption,
    proposalTemplateOptions,
    oauthConfigSchema,
    type AuthorizeIntegrationInput,
    type ConnectIntegrationKeyInput,
    type Connection,
    type ConnectionDraftTestInput,
    type ConnectionTestResult,
    type ConnectionUsage,
    type ConnectorAction,
    type ConnectorAuthType,
    type ConnectorPair,
    type ConnectorSettings,
    type ConnectorVisibility,
    type ConvertInlineSecretsInput,
    type ConvertInlineSecretsResult,
    type CreateConnectionInput,
    type InlineSecretCandidate,
    type IntegrationDef,
    type IntegrationKey,
    type IntegrationProvider,
    type IntegrationsOverview,
    type MailAccountIntegration,
    type OAuthConfig,
    type OAuthStartResult,
    type OAuthStatus,
    type Role,
    type UpdateConnectionInput,
    type VerifyIntegrationInput,
    type VerifyIntegrationResult,
    googleGrantMissing,
    googleScopeLabels,
} from '@imagina-base/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import {
    collectionVerifyRequest,
    parseCollectionVerify,
    precheckCreds,
} from '../collections/collection-gateways';
import { gatewayBases } from '../collections/gateway-bases';
import { requestPaypalToken } from '../collections/paypal-client';
import { devPrivateEgressAllowed, safeWebhookFetch } from '../common/safe-fetch';
import { SMS_PROVIDERS, SMS_TEST_MESSAGE, infobipBase, smsBases } from '../sms/sms-providers';
import { decryptSecret, encryptSecret, isEncrypted } from '../common/secret-box';
import { findConnectorAction, readConnectorActions } from './connector-actions';
import { IntegrationAppsService } from './integration-apps.service';
import { IntegrationCatalogService } from './integration-catalog.service';
import {
    checkIntegrationResponse,
    identityLabel,
    identityRequest,
    parseVerify,
    testSendRequest,
    verifyRequest,
    type IntegrationCreds,
    type IntegrationRequest,
    type IntegrationValues,
    type VerifyOutcome,
} from './integration-calls';
import { prepareIntegrationRequest } from './integration-prepare';
import {
    classifyWooVerify,
    wooSiteIndexUrl,
    wooSiteName,
    wooStoreUrl,
    wooVerifyPlan,
} from './woocommerce/wc-api';
import { SQL_RUNNER, sqlConnParams, type SqlRunner } from './sqlserver/sql-runner';
import { verifyS3 } from './storage-s3';
import { graphBase } from '../whatsapp/whatsapp-graph';
import { verifyWhatsappCloud, verifyWhatsappWeb } from '../whatsapp/whatsapp-verify';
import {
    buildAuthorizeUrl,
    buildRefreshBody,
    buildTokenExchangeBody,
    createPkce,
    needsRefresh,
    parseTokenResponse,
    type TokenResponse,
} from './oauth-client';
import { REDIS } from '../redis/redis.module';
import { ENV, type Env } from '../config/env';
import { DRIZZLE, type Db, type Tx } from '../db/client';
import { attachments, automations, connections, lists, memberships, tenants, users } from '../db/schema';
import { TenantDb } from '../tenancy/tenant-db.service';
import { stripSiteMarkers, stripStoreMarkers } from '../lists/store-guard';
import { verifyWordpress } from './wordpress/wp-verify';
import { verifyProposals } from './proposals/proposals-verify';
import { checkProposalsResponse, proposalsTemplatesRequest } from './proposals/proposals-api';
import { IncidentHub } from '../incidents/incident-hub';
import { RealtimeService } from '../realtime/realtime.service';
import {
    connectionParts,
    joinUrl,
    maskHeaders,
    redactValues,
    secretHint,
    type ConnectionParts,
    type ConnectionSecrets,
} from './connection-parts';
import {
    credentialFingerprint,
    detectInlineCredential,
    hostOf,
    originOf,
    readConfigPairs,
    rewriteActionConfig,
    walkActions,
    type DetectedCredential,
} from './inline-scan';

/**
 * Conectores (v0.1.196, ADR-S22) — fase 1.
 *
 * Una conexión guarda la credencial de un servicio externo UNA vez; las
 * acciones la referencian por id. Eso da lo que hoy no existe: rotar en un
 * solo lugar, revocar, auditar y saber qué se rompe antes de borrar.
 *
 * Reglas de acceso, decididas con el usuario:
 *  - Las credenciales son de la EMPRESA. No hay conectores de plataforma:
 *    compartir la cuenta del operador entre clientes no tiene sentido para un
 *    gateway de WhatsApp o un CRM ajeno.
 *  - Crear o editar una conexión del equipo es del ADMIN, igual que el SMTP,
 *    el dominio o los miembros: es configuración de empresa y la credencial
 *    puede gastar dinero o mandar mensajes en su nombre.
 *  - Una conexión PRIVADA (sólo su dueño) existe únicamente si el admin
 *    habilitó la opción en los ajustes del workspace.
 */

/** Fila cruda con los secretos todavía cifrados. */
interface ConnectionRow {
    id: number;
    provider: string;
    name: string;
    baseUrl: string;
    authType: string;
    config: Record<string, unknown>;
    secrets: Record<string, string>;
    visibility: string;
    ownerUserId: number | null;
    lastCheckAt: Date | null;
    lastCheckOk: boolean | null;
    lastCheckError: string | null;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * La conexión existe pero no se puede usar (la `SECRETS_KEY` del servidor
 * cambió). Es un error RUIDOSO a propósito: la alternativa sería mandar la
 * petición sin credencial, que es la clase de fallo silencioso que costó el
 * release v0.1.150 con el SMTP.
 */
export class ConnectionUnusableError extends Error {
    readonly code = 'connection_unusable';
    constructor(name: string) {
        super(
            `La conexión «${name}» está configurada pero su credencial no se puede descifrar con la clave actual del servidor. ` +
                'Vuelve a escribirla en Ajustes → Integraciones.',
        );
    }
}

const COLUMNS = {
    id: connections.id,
    provider: connections.provider,
    name: connections.name,
    baseUrl: connections.baseUrl,
    authType: connections.authType,
    config: connections.config,
    secrets: connections.secrets,
    visibility: connections.visibility,
    ownerUserId: connections.ownerUserId,
    lastCheckAt: connections.lastCheckAt,
    lastCheckOk: connections.lastCheckOk,
    lastCheckError: connections.lastCheckError,
    createdAt: connections.createdAt,
    updatedAt: connections.updatedAt,
} as const;

const MAX_TEST_BODY = 2000;

/** Una autorización a medio hacer no puede quedar viva indefinidamente. */
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
/** Lock del refresh: más que un canje de token no puede tardar. */
const OAUTH_LOCK_SECONDS = 20;
/** Cuánto se espera al que está renovando antes de rendirse. */
const OAUTH_WAIT_MS = 8000;

const oauthStateKey = (state: string): string => `connoauth:${state}`;
const oauthLockKey = (tenantId: number, id: number): string => `connoauthlock:${tenantId}:${id}`;

/**
 * Subconjunto de ioredis que necesita el flujo OAuth. Se declara aquí —mismo
 * criterio que el `HookCaptureStore` de v0.1.111— para poder ejercitar el
 * canje y el lock con un fake en memoria, sin levantar Redis en cada spec.
 */
export interface OAuthStateStore {
    set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
    set(key: string, value: string, mode: 'EX', seconds: number, nx: 'NX'): Promise<unknown>;
    getdel(key: string): Promise<string | null>;
    del(key: string): Promise<unknown>;
}

/** Lo que se guarda mientras la persona está en el proveedor autorizando. */
interface PendingOAuth {
    tenantId: number;
    userId: number;
    /** `null` = conectar una app de la galería por primera vez (la fila nace al volver). */
    connectionId: number | null;
    verifier: string;
    /** v0.1.203 — app de la galería que se está autorizando. */
    integration?: IntegrationKey;
    visibility?: ConnectorVisibility;
    /** v0.1.350 — `agenda`: el calendario de la persona para sus citas («Mi calendario»). */
    purpose?: 'agenda';
}

/** Con qué app del proveedor se autoriza y renueva una conexión. */
interface OAuthApp {
    clientId: string;
    clientSecret: string;
    authorizeUrl: string;
    tokenUrl: string;
    scopes: string;
    extraParams: ConnectorPair[];
    /** Microsoft exige repetir los scopes en el canje y en la renovación. */
    scopeOnToken: boolean;
    providerKey: string;
}

/** Lo que el motor necesita para ejecutar una acción de una app de la galería. */
export interface ResolvedIntegration {
    key: IntegrationKey;
    def: IntegrationDef;
    creds: IntegrationCreds;
    /**
     * v0.1.366 — Los permisos que la conexión recibió al autorizar (vacío si
     * no usa OAuth o no se sabe). Con esto una acción que necesita un permiso
     * nuevo —las reuniones de Teams— falla diciendo «reconéctala» en vez de
     * con el 403 de Microsoft.
     */
    grantedScope: string;
}

/** Estado de la autorización, en `config.oauth_state` (sin tokens). */
interface StoredOAuthState {
    expiresAt: number | null;
    scope: string;
    error: string | null;
}

function readOAuthConfig(raw: unknown): OAuthConfig {
    const parsed = oauthConfigSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : oauthConfigSchema.parse({});
}

function readOAuthState(raw: unknown): StoredOAuthState {
    const obj = (raw ?? {}) as Record<string, unknown>;
    const expires = Number(obj.expiresAt);
    return {
        expiresAt: Number.isFinite(expires) && expires > 0 ? expires : null,
        scope: typeof obj.scope === 'string' ? obj.scope : '',
        error: typeof obj.error === 'string' && obj.error !== '' ? obj.error : null,
    };
}

/** Una conexión de Gmail u Outlook que puede mandar el correo de la empresa. */
export interface MailCapableConnection {
    id: number;
    name: string;
    integration: MailAccountIntegration;
    visibility: ConnectorVisibility;
    address: string | null;
    /** `null` = autorizada y usable. */
    problem: string | null;
}

/** Acción de un conector lista para ejecutar. */
export interface ResolvedAction {
    parts: ConnectionParts;
    action: ConnectorAction | null;
    name: string;
    /** Sólo para las apps de la galería: con qué y cómo se arma la petición. */
    integration: ResolvedIntegration | null;
}

/** Datos NO secretos de una app de la galería (`config.fields`). */
function readFields(raw: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    if (raw === null || typeof raw !== 'object') return out;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof value === 'string') out[key] = value;
    }
    return out;
}

/** Tope para leer la respuesta del endpoint de tokens (los de Microsoft 365 pasan de 8 KB). */
const TOKEN_RESPONSE_MAX_BYTES = 256 * 1024;

@Injectable()
export class ConnectorsService {
    private readonly logger = new Logger(ConnectorsService.name);

    constructor(
        private readonly tenantDb: TenantDb,
        @Inject(DRIZZLE) private readonly db: Db,
        @Inject(ENV) private readonly env: Env,
        @Inject(REDIS) private readonly redis: OAuthStateStore,
        private readonly audit: AuditService,
        private readonly apps: IntegrationAppsService,
        // v0.1.243 — SQL Server: opcional para no obligar a los specs viejos.
        @Optional() @Inject(SQL_RUNNER) private readonly sqlRunner?: SqlRunner,
        // v0.1.285 (ADR-S44) — una conexión que deja de servir abre un problema.
        @Optional() private readonly incidents?: IncidentHub,
        // v0.1.333 — borrar la conexión de una tienda o un sitio libera sus
        // listas: las pestañas abiertas tienen que dejar de mostrar los candados.
        @Optional() private readonly rt?: RealtimeService,
        // v0.1.438 — qué apps se ofrecen (beta, ocultas, en retiro).
        @Optional() private readonly catalog?: IntegrationCatalogService,
    ) {}

    /**
     * v0.1.438 — Una app que el operador ocultó no se ofrece para conectar una
     * NUEVA: las que ya existen se siguen actualizando y reconectando, y el
     * operador (superadmin) la puede conectar igual para probarla.
     */
    async assertIntegrationOffered(userId: number, key: IntegrationKey, connectionId: number | null | undefined): Promise<void> {
        if (!this.catalog || connectionId) return;
        const policy = await this.catalog.policy(key);
        if (!policy.hidden) return;
        const email = await this.userEmail(userId);
        const superadmins = new Set(this.env.PLATFORM_SUPERADMINS.map((e) => e.toLowerCase()));
        if (email !== null && superadmins.has(email)) return;
        throw new ForbiddenException({
            code: 'integration_hidden',
            message: 'Esta app no está disponible para conectar en esta plataforma.',
            data: { status: 403 },
        });
    }

    // ── Ajustes del workspace ────────────────────────────────────────────

    async settings(tenantId: number): Promise<ConnectorSettings> {
        const [row] = await this.db
            .select({ settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const raw = (row?.settings as Record<string, unknown> | undefined)?.connectors;
        const parsed = connectorSettingsSchema.safeParse(raw ?? {});
        return parsed.success ? parsed.data : { allow_private: false };
    }

    async updateSettings(tenantId: number, input: ConnectorSettings): Promise<ConnectorSettings> {
        const [row] = await this.db
            .select({ settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const settings = { ...(row?.settings ?? {}) } as Record<string, unknown>;
        settings.connectors = { allow_private: input.allow_private };
        await this.db
            .update(tenants)
            .set({ settings, updatedAt: new Date() })
            .where(eq(tenants.id, tenantId));
        return { allow_private: input.allow_private };
    }

    // ── Listado y detalle ────────────────────────────────────────────────

    /** Conexiones que esta persona puede ver: las del equipo y las suyas. */
    async list(tenantId: number, userId: number, role: Role): Promise<Connection[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select(COLUMNS)
                .from(connections)
                .where(eq(connections.tenantId, tenantId))
                .orderBy(asc(connections.name)),
        );
        const visible = rows.filter((r) => this.canSee(r as ConnectionRow, userId));
        const usage = await this.usageCounts(tenantId);
        const names = await this.ownerNames(visible.map((r) => r.ownerUserId));
        return visible.map((r) =>
            this.toDto(r as ConnectionRow, {
                usage: usage.get(r.id) ?? 0,
                ownerName: r.ownerUserId !== null ? (names.get(r.ownerUserId) ?? null) : null,
                canEdit: this.canEdit(r as ConnectionRow, userId, role),
            }),
        );
    }

    /**
     * Partes resueltas para EJECUTAR. La usa el motor de automatizaciones y el
     * probador de la acción, sin pasar por el ACL de visibilidad: una conexión
     * privada usada en una automatización compartida tiene que seguir
     * funcionando para todo el equipo, como en n8n. Quién puede EDITARLA es
     * otra pregunta, y esa sí se filtra.
     */
    async resolveParts(tenantId: number, connectionId: number): Promise<ConnectionParts | null> {
        const row = await this.ensureFreshToken(tenantId, await this.row(tenantId, connectionId));
        return this.webhookPartsFrom(row, tenantId);
    }

    /**
     * ¿Quién puede ELEGIR una conexión para una acción (guardarla en una
     * automatización, probarla, proponerla desde el asistente)? Las del equipo,
     * cualquiera; una privada, sólo su dueño; el calendario personal de la
     * agenda («Mi calendario»), nadie: no es para automatizaciones. Una que no
     * existe y una que no se puede usar responden igual (404), así los ids no
     * sirven para averiguar qué conexiones tiene otra persona.
     *
     * Ejecutar una automatización YA guardada con la conexión privada de quien
     * la armó sigue funcionando para todo el equipo (ADR-S22): esto se revisa
     * al elegirla, no al correr.
     */
    async assertAttachable(tenantId: number, userId: number, connectionIds: readonly number[], outerTx?: Tx): Promise<void> {
        const ids = [...new Set(connectionIds.filter((n) => Number.isInteger(n) && n > 0))];
        if (ids.length === 0) return;
        const read = (tx: Tx) =>
            tx
                .select({ id: connections.id, visibility: connections.visibility, ownerUserId: connections.ownerUserId, config: connections.config })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), inArray(connections.id, ids)));
        const rows = outerTx ? await read(outerTx) : await this.tenantDb.withTenant(tenantId, read);
        const byId = new Map(rows.map((r) => [r.id, r]));
        for (const id of ids) {
            const row = byId.get(id);
            const usable =
                row !== undefined &&
                (row.visibility !== 'private' || row.ownerUserId === userId) &&
                (row.config as Record<string, unknown> | null)?.purpose !== 'agenda';
            if (!usable) {
                throw new NotFoundException({
                    code: 'connection_not_found',
                    message: `La conexión #${id} no existe o no la puedes usar: elige una del equipo o una tuya.`,
                    data: { status: 404, connection_id: id },
                });
            }
        }
    }

    /**
     * Partes para «Llamar webhook externo». El calendario personal de la agenda
     * nunca se usa desde una automatización, y una app de la galería con
     * credencial (Google, Microsoft, Slack…) sólo se usa con SUS acciones: por
     * aquí su token saldría hacia la URL que escriba la acción.
     */
    private webhookPartsFrom(row: ConnectionRow | null, tenantId: number): ConnectionParts | null {
        if (!row) return null;
        if (row.config.purpose === 'agenda') throw new Error(AGENDA_CONNECTION_ERROR);
        const parts = this.partsFrom(row, tenantId);
        if (!parts) return null;
        const carries = Object.keys(parts.headers).length > 0 || parts.query.length > 0 || parts.body.length > 0 || parts.signingSecret !== null;
        if (carries && integrationDef(row.provider) && isIntegrationKey(row.provider)) {
            throw new Error(
                `«${row.name}» es una app conectada: úsala con sus acciones («Apps conectadas» en el menú de acciones), no con «Llamar webhook externo».`,
            );
        }
        return parts;
    }

    /**
     * Igual, pero DENTRO de la transacción del que llama. El motor de
     * automatizaciones ya corre en un `withTenant`: abrir otro aquí tomaría una
     * segunda conexión del pool por cada acción, y con el pool chico eso es un
     * bloqueo esperando a sí mismo.
     */
    async resolvePartsInTx(tx: Tx, tenantId: number, connectionId: number): Promise<ConnectionParts | null> {
        const [raw] = await tx
            .select(COLUMNS)
            .from(connections)
            .where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)))
            .limit(1);
        const row = await this.ensureFreshToken(tenantId, (raw as ConnectionRow | undefined) ?? null);
        return this.webhookPartsFrom(row, tenantId);
    }

    /**
     * v0.1.198 — partes resueltas MÁS la acción con nombre pedida. Un solo
     * viaje a la base: el motor necesita las dos cosas juntas para ejecutar.
     * `action` viene en `null` cuando la clave ya no existe (la acción se
     * renombró o se borró del conector) y el motor lo reporta como fallo:
     * mandar la petición "a lo que haya" sería peor que no mandarla.
     */
    /** Igual que `resolveActionInTx`, abriendo su propia transacción (probador). */
    async resolveAction(
        tenantId: number,
        connectionId: number,
        actionKey: unknown,
    ): Promise<ResolvedAction | null> {
        return this.tenantDb.withTenant(tenantId, (tx) =>
            this.resolveActionInTx(tx, tenantId, connectionId, actionKey),
        );
    }

    async resolveActionInTx(
        tx: Tx,
        tenantId: number,
        connectionId: number,
        actionKey: unknown,
    ): Promise<ResolvedAction | null> {
        const [raw] = await tx
            .select(COLUMNS)
            .from(connections)
            .where(and(eq(connections.tenantId, tenantId), eq(connections.id, connectionId)))
            .limit(1);
        // El calendario personal de la agenda no es para automatizaciones.
        if ((raw as ConnectionRow | undefined)?.config.purpose === 'agenda') throw new Error(AGENDA_CONNECTION_ERROR);
        const row = await this.ensureFreshToken(tenantId, (raw as ConnectionRow | undefined) ?? null);
        const parts = this.partsFrom(row, tenantId);
        if (!row || !parts) return null;
        // v0.1.203 — una app de la galería trae sus acciones del CATÁLOGO (no
        // de la fila): así una mejora de la acción llega a todas las empresas
        // con el release, sin migrar conexiones.
        const def = integrationDef(row.provider);
        if (def && isIntegrationKey(row.provider)) {
            const secrets = this.readSecrets(row);
            if (secrets === null) throw this.unusable(tenantId, row);
            return {
                parts,
                action: findConnectorAction(def.actions, actionKey),
                name: row.name,
                integration: {
                    key: row.provider,
                    def,
                    creds: {
                        secret: secrets.token ?? '',
                        accessToken: secrets.access_token ?? '',
                        fields: readFields(row.config.fields),
                        signingSecret: secrets.signing_secret ?? '',
                    },
                    grantedScope: row.authType === 'oauth2' ? readOAuthState(row.config.oauth_state).scope : '',
                },
            };
        }
        return {
            parts,
            action: findConnectorAction(readConnectorActions(row.config.actions), actionKey),
            name: row.name,
            integration: null,
        };
    }

    /**
     * v0.1.206 — la sincronización con tiendas se ve y se configura con el
     * mismo permiso que EDITAR la conexión: trae datos de afuera a nombre de
     * la empresa y crea listas.
     */
    async editableConnection(
        tenantId: number,
        userId: number,
        role: Role,
        id: number,
    ): Promise<{ id: number; name: string; provider: string }> {
        const row = await this.requireEditable(tenantId, userId, role, id);
        return { id: row.id, name: row.name, provider: row.provider };
    }

    /**
     * v0.1.206 — credenciales de una app por clave para el motor de
     * sincronización (corre en segundo plano, sin persona). `null` si la
     * conexión ya no existe; lanza si existe pero no se puede descifrar.
     */
    async integrationCredsFor(
        tenantId: number,
        id: number,
    ): Promise<{ name: string; provider: string; creds: IntegrationCreds } | null> {
        return this.credsOfRow(await this.row(tenantId, id));
    }

    /**
     * v0.1.251 — lo mismo, dentro de una transacción ya abierta (el motor de
     * automatizaciones y los cobros no toman una segunda conexión del pool).
     */
    async integrationCredsInTx(
        tx: Tx,
        tenantId: number,
        id: number,
    ): Promise<{ name: string; provider: string; visibility: string; ownerUserId: number | null; creds: IntegrationCreds } | null> {
        const [raw] = await tx
            .select(COLUMNS)
            .from(connections)
            .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)))
            .limit(1);
        const row = (raw as ConnectionRow | undefined) ?? null;
        const out = this.credsOfRow(row);
        return out && row ? { ...out, visibility: row.visibility, ownerUserId: row.ownerUserId } : null;
    }

    private credsOfRow(row: ConnectionRow | null): { name: string; provider: string; creds: IntegrationCreds } | null {
        if (!row) return null;
        const secrets = this.readSecrets(row);
        if (secrets === null) throw new ConnectionUnusableError(row.name);
        return {
            name: row.name,
            provider: row.provider,
            creds: {
                secret: secrets.token ?? '',
                accessToken: secrets.access_token ?? '',
                fields: readFields(row.config.fields),
                signingSecret: secrets.signing_secret ?? '',
            },
        };
    }

    // ── Correo de la empresa por su cuenta (v0.1.249, ADR-S29) ───────────

    /**
     * Las conexiones de Gmail y Outlook de la empresa, con lo que hace falta
     * para elegir una como cuenta de envío. Sin tokens: sólo si está lista.
     */
    async mailCapableConnections(tenantId: number): Promise<MailCapableConnection[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx.select(COLUMNS).from(connections).where(eq(connections.tenantId, tenantId)).orderBy(asc(connections.name)),
        );
        const out: MailCapableConnection[] = [];
        for (const raw of rows as ConnectionRow[]) {
            if (!isMailAccountIntegration(raw.provider)) continue;
            const secrets = this.readSecrets(raw);
            const state = readOAuthState(raw.config.oauth_state);
            const label = raw.config.account_label;
            let problem: string | null = null;
            if (secrets === null) problem = new ConnectionUnusableError(raw.name).message;
            else if (typeof raw.secrets.access_token !== 'string') {
                problem = `«${raw.name}» no está autorizada: conéctala de nuevo en Ajustes → Integraciones.`;
            } else if (state.error) problem = `La última renovación del acceso falló: ${state.error}`;
            out.push({
                id: raw.id,
                name: raw.name,
                integration: raw.provider,
                visibility: raw.visibility as ConnectorVisibility,
                address: typeof label === 'string' && label.includes('@') ? label : null,
                problem,
            });
        }
        return out;
    }

    /**
     * Credencial VIGENTE de la cuenta de envío (renueva el token si hace
     * falta). Lanza con el motivo legible si no se puede usar: el correo de la
     * empresa no cae a otra vía en silencio.
     */
    async mailAccountAccess(
        tenantId: number,
        id: number,
    ): Promise<{ name: string; integration: MailAccountIntegration; address: string | null; accessToken: string }> {
        const found = await this.row(tenantId, id);
        if (!found || !isMailAccountIntegration(found.provider)) {
            throw new Error(
                'La cuenta con la que salía el correo de la empresa ya no existe. Elige otra en Ajustes → Correo.',
            );
        }
        const row = (await this.ensureFreshToken(tenantId, found)) ?? found;
        const secrets = this.readSecrets(row);
        if (secrets === null) throw new ConnectionUnusableError(row.name);
        const token = secrets.access_token ?? '';
        if (token === '') {
            throw new Error(
                `«${row.name}» no está autorizada: conéctala de nuevo en Ajustes → Integraciones para que vuelva a salir el correo de la empresa.`,
            );
        }
        const label = row.config.account_label;
        return {
            name: row.name,
            integration: row.provider as MailAccountIntegration,
            address: typeof label === 'string' && label.includes('@') ? label : null,
            accessToken: token,
        };
    }

    /**
     * v0.1.269 — token OAuth VIGENTE de una conexión (lo renueva si hace
     * falta). Lo usa el almacenamiento en Google Drive. Lanza con el motivo
     * legible si no se puede usar.
     */
    async oauthAccessToken(tenantId: number, id: number): Promise<string> {
        const found = await this.row(tenantId, id);
        if (!found) throw new Error('La conexión ya no existe.');
        const row = (await this.ensureFreshToken(tenantId, found)) ?? found;
        const secrets = this.readSecrets(row);
        if (secrets === null) throw new ConnectionUnusableError(row.name);
        const token = secrets.access_token ?? '';
        if (token === '') {
            throw new Error(`«${row.name}» no está autorizada: conéctala de nuevo en Ajustes → Integraciones.`);
        }
        return token;
    }

    /**
     * v0.1.348 — el pedido de una acción de la galería, listo para salir. Con
     * `run`, ejecuta los pasos previos que alguna necesita (el chat uno a uno
     * del mensaje directo de Teams); sin `run` —la simulación— no toca la red.
     */
    async prepareIntegrationCall(
        key: IntegrationKey,
        actionKey: string,
        compiled: IntegrationValues,
        creds: IntegrationCreds,
        run: boolean,
    ): Promise<IntegrationRequest> {
        return prepareIntegrationRequest(key, actionKey, compiled, creds, {
            graphBase: this.env.MS_GRAPH_API_URL,
            ...(run
                ? {
                      fetch: async (req) => {
                          const res = await safeWebhookFetch(req.url, {
                              method: req.method,
                              headers: req.headers,
                              ...(req.body !== undefined ? { body: req.body } : {}),
                              captureBody: true,
                              maxCaptureBytes: 64 * 1024,
                              timeoutMs: 10_000,
                          });
                          return { status: res.status, body: res.body ?? '' };
                      },
                  }
                : {}),
        });
    }

    /**
     * v0.1.512 (ADR-S120) — Las plantillas de Proposals que ve el usuario
     * conectado, para elegir una en «Crear una propuesta» en vez de pegar un id.
     */
    async proposalTemplates(tenantId: number, userId: number, id: number): Promise<ProposalTemplateOption[]> {
        const row = await this.row(tenantId, id);
        if (!row || !this.canSee(row, userId) || row.provider !== 'imagina_proposals') {
            throw new NotFoundException({ code: 'connection_not_found', message: 'Conexión de Proposals no encontrada', data: { status: 404 } });
        }
        const found = this.credsOfRow(row);
        if (!found) {
            throw new BadRequestException({ code: 'proposals_unavailable', message: 'No pudimos leer la conexión: vuelve a conectarla en Ajustes → Integraciones.', data: { status: 400 } });
        }
        const req = proposalsTemplatesRequest(found.creds);
        const res = await safeWebhookFetch(req.url, { method: 'GET', headers: req.headers, captureBody: true, maxCaptureBytes: 2 * 1024 * 1024, timeoutMs: 12_000 });
        const problem = checkProposalsResponse(res.status, res.body ?? '', 'templates');
        if (problem) throw new BadRequestException({ code: 'proposals_unavailable', message: problem, data: { status: 400 } });
        return proposalTemplateOptions(res.body ?? '');
    }

    /**
     * v0.1.348 — los equipos de Teams de la cuenta conectada con sus canales,
     * para elegir uno en vez de pegar un vínculo. Sólo nombres e ids: ni
     * mensajes ni miembros.
     */
    async teamsChannels(tenantId: number, userId: number, id: number): Promise<TeamsChannelOption[]> {
        const row = await this.row(tenantId, id);
        if (!row || !this.canSee(row, userId) || row.provider !== 'teams') {
            throw new NotFoundException({ code: 'connection_not_found', message: 'Conexión de Teams no encontrada', data: { status: 404 } });
        }
        let token: string;
        try {
            token = await this.oauthAccessToken(tenantId, id);
        } catch (err) {
            throw new BadRequestException({ code: 'teams_unavailable', message: err instanceof Error ? err.message : String(err), data: { status: 400 } });
        }
        const base = (this.env.MS_GRAPH_API_URL || 'https://graph.microsoft.com').replace(/\/+$/, '');
        const get = async (path: string): Promise<{ status: number; json: Record<string, unknown> | null; body: string }> => {
            const res = await safeWebhookFetch(`${base}${path}`, {
                method: 'GET',
                headers: { accept: 'application/json', authorization: `Bearer ${token}` },
                captureBody: true,
                maxCaptureBytes: 512 * 1024,
                timeoutMs: 10_000,
            });
            let json: Record<string, unknown> | null = null;
            try {
                json = JSON.parse(res.body ?? '') as Record<string, unknown>;
            } catch {
                json = null;
            }
            return { status: res.status, json, body: res.body ?? '' };
        };
        const teams = await get('/v1.0/me/joinedTeams?$select=id,displayName');
        if (teams.status >= 400) {
            throw new BadRequestException({
                code: 'teams_unavailable',
                message: checkIntegrationResponse('teams', teams.status, teams.body) ?? `Microsoft respondió ${teams.status}.`,
                data: { status: 400 },
            });
        }
        const list = (Array.isArray(teams.json?.value) ? (teams.json!.value as Array<Record<string, unknown>>) : [])
            .map((t) => ({ id: String(t.id ?? ''), name: String(t.displayName ?? '') }))
            .filter((t) => t.id !== '')
            .slice(0, 50);
        const out: TeamsChannelOption[] = [];
        for (let i = 0; i < list.length; i += 5) {
            const chunk = list.slice(i, i + 5);
            const done = await Promise.all(
                chunk.map(async (team) => {
                    const res = await get(`/v1.0/teams/${encodeURIComponent(team.id)}/channels?$select=id,displayName,membershipType`).catch(() => null);
                    const channels = (Array.isArray(res?.json?.value) ? (res!.json!.value as Array<Record<string, unknown>>) : [])
                        .map((c) => {
                            const cid = String(c.id ?? '');
                            const name = String(c.displayName ?? '');
                            return { id: cid, name, link: teamsChannelLink(team.id, cid, name), private: c.membershipType === 'private' };
                        })
                        .filter((c) => c.id !== '')
                        // «General» primero, como en Teams; después por nombre.
                        .sort((a, b) => (a.name === 'General' ? -1 : b.name === 'General' ? 1 : a.name.localeCompare(b.name, 'es')));
                    return { team_id: team.id, team_name: team.name, channels };
                }),
            );
            out.push(...done);
        }
        return out.sort((a, b) => a.team_name.localeCompare(b.team_name, 'es'));
    }

    /** v0.1.269 — guarda claves sueltas en `config` (la carpeta de Drive). */
    async rememberConfig(tenantId: number, id: number, patch: Record<string, unknown>): Promise<void> {
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ config: connections.config })
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)))
                .limit(1);
            if (!row) return;
            await tx
                .update(connections)
                .set({ config: { ...(row.config as Record<string, unknown>), ...patch } })
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)));
        });
    }

    /** Si la conexión es la cuenta de envío de la empresa, no se borra ni desconecta. */
    private async assertNotMailAccount(tenantId: number, id: number, name: string, verb: string): Promise<void> {
        const [row] = await this.db
            .select({ settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const chosen = (row?.settings as Record<string, unknown> | undefined)?.mail_account as
            | { connection_id?: unknown }
            | undefined;
        if (Number(chosen?.connection_id) !== id) return;
        throw new ConflictException({
            code: 'connection_mail_account',
            message: `«${name}» es la cuenta con la que sale el correo de la empresa. Elige otra forma de envío en Ajustes → Correo antes de ${verb}la.`,
            data: { status: 409 },
        });
    }

    /**
     * v0.1.268 (ADR-S36) — una conexión que guarda archivos de la empresa no
     * se borra (ni se desconecta) mientras sea el almacenamiento elegido o
     * tenga archivos: se perderían sin aviso. Primero se mueven.
     */
    private async assertNotStorage(tenantId: number, id: number, name: string, verb: string): Promise<void> {
        const [row] = await this.db
            .select({ settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const chosen = (row?.settings as Record<string, unknown> | undefined)?.storage as
            | { connection_id?: unknown }
            | undefined;
        if (Number(chosen?.connection_id) === id) {
            throw new ConflictException({
                code: 'connection_storage',
                message: `«${name}» es donde se guardan los archivos de la empresa. Elige otro almacenamiento en Ajustes → Almacenamiento antes de ${verb}la.`,
                data: { status: 409 },
            });
        }
        const files = await this.filesIn(tenantId, id);
        if (files > 0) {
            throw new ConflictException({
                code: 'connection_storage_files',
                message: `«${name}» tiene ${files} archivo(s) guardado(s). Pásalos al servidor (o a otro almacenamiento) en Ajustes → Almacenamiento antes de ${verb}la.`,
                data: { status: 409, files },
            });
        }
    }

    private async filesIn(tenantId: number, connectionId: number): Promise<number> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ n: sql<number>`count(*)::int` })
                .from(attachments)
                .where(and(eq(attachments.tenantId, tenantId), eq(attachments.storageConnectionId, connectionId))),
        );
        return Number(row?.n ?? 0);
    }

    private partsFrom(row: ConnectionRow | null, tenantId: number): ConnectionParts | null {
        if (!row) return null;
        const secrets = this.readSecrets(row);
        if (secrets === null) throw this.unusable(tenantId, row);
        return {
            ...connectionParts(
                {
                    baseUrl: row.baseUrl,
                    authType: row.authType as ConnectorAuthType,
                    authKey: String(row.config.auth_key ?? ''),
                    headers: readConfigPairs(row.config.headers),
                    queryParams: readConfigPairs(row.config.query_params),
                },
                secrets,
            ),
            name: row.name,
        };
    }

    // ── OAuth 2.0 como cliente (v0.1.199, ADR-S22 fase 3) ────────────────

    /**
     * UNA URI de redirección por instalación. Tiene que estar registrada en la
     * consola del proveedor, así que no puede variar por tenant (un dominio
     * propio obligaría a registrar uno por empresa): el panel la muestra lista
     * para copiar.
     */
    oauthRedirectUri(): string {
        return `${this.env.APP_BASE_URL.replace(/\/+$/, '')}/api/v1/connections/oauth/callback`;
    }

    /**
     * Con qué app del proveedor se habla. Una app de la GALERÍA usa la que el
     * operador registró en Plataforma → Integraciones; una API personalizada,
     * la que cargó la propia empresa en su formulario.
     */
    private async oauthAppFor(row: ConnectionRow, secrets: ConnectionSecrets): Promise<OAuthApp> {
        const def = integrationDef(row.provider);
        if (def && def.auth.kind === 'oauth') {
            const app = await this.apps.resolve(def.auth.provider);
            const provider = INTEGRATION_PROVIDER_DEFS[def.auth.provider];
            return {
                clientId: app.clientId,
                clientSecret: app.clientSecret,
                authorizeUrl: app.authorizeUrl,
                tokenUrl: app.tokenUrl,
                scopes: integrationScopes(def, { purpose: row.config.purpose === 'agenda' ? 'agenda' : null }),
                extraParams: provider.extra_params,
                scopeOnToken: provider.scope_on_token,
                providerKey: def.auth.provider,
            };
        }
        const cfg = readOAuthConfig(row.config.oauth);
        return {
            clientId: cfg.client_id,
            clientSecret: secrets.client_secret ?? '',
            authorizeUrl: cfg.authorize_url,
            tokenUrl: cfg.token_url,
            scopes: cfg.scopes,
            extraParams: cfg.extra_params,
            scopeOnToken: false,
            providerKey: cfg.provider_key,
        };
    }

    /** Guarda el `state` + el verifier y arma la URL del proveedor. */
    private async beginOAuth(app: OAuthApp, pending: Omit<PendingOAuth, 'verifier'>): Promise<OAuthStartResult> {
        const pkce = createPkce();
        const state = randomBytes(24).toString('base64url');
        await this.redis.set(
            oauthStateKey(state),
            JSON.stringify({ ...pending, verifier: pkce.verifier } satisfies PendingOAuth),
            'EX',
            OAUTH_STATE_TTL_SECONDS,
        );
        return {
            authorize_url: buildAuthorizeUrl(
                {
                    client_id: app.clientId,
                    authorize_url: app.authorizeUrl,
                    token_url: app.tokenUrl,
                    scopes: app.scopes,
                    extra_params: app.extraParams,
                    provider_key: app.providerKey,
                },
                { redirectUri: this.oauthRedirectUri(), state, challenge: pkce.challenge },
            ),
        };
    }

    /** Arranca la autorización de una API personalizada con OAuth2. */
    async startOAuth(
        tenantId: number,
        userId: number,
        role: Role,
        id: number,
    ): Promise<OAuthStartResult> {
        const row = await this.requireEditable(tenantId, userId, role, id);
        if (integrationDef(row.provider)) {
            return this.startIntegrationOAuth(tenantId, userId, role, row.provider as IntegrationKey, {
                visibility: row.visibility as ConnectorVisibility,
                connection_id: id,
            });
        }
        const cfg = readOAuthConfig(row.config.oauth);
        for (const [field, label] of [
            ['client_id', 'el Client ID'],
            ['authorize_url', 'la URL de autorización'],
            ['token_url', 'la URL de tokens'],
        ] as const) {
            if (cfg[field].trim() === '') {
                throw new BadRequestException({
                    code: 'oauth_incomplete',
                    message: `Falta ${label} de la app registrada en el proveedor.`,
                    data: { status: 400 },
                });
            }
        }
        const secrets = this.readSecrets(row) ?? {};
        return this.beginOAuth(await this.oauthAppFor(row, secrets), {
            tenantId,
            userId,
            connectionId: id,
        });
    }

    /**
     * v0.1.203 — «Conectar» una app de la galería. La fila de la conexión NO se
     * crea aquí sino al volver con la autorización: si la persona cancela en el
     * proveedor no queda una conexión a medias ensuciando la lista.
     */
    async startIntegrationOAuth(
        tenantId: number,
        userId: number,
        role: Role,
        key: IntegrationKey,
        input: AuthorizeIntegrationInput,
        /**
         * v0.1.350 — `agenda`: el calendario de «Mi calendario». Es SIEMPRE
         * privado (de la persona) y existe aunque el admin no habilite las
         * conexiones privadas: sólo lo usa la agenda de citas para leer lo
         * ocupado de esa persona y crear sus citas (no tiene acciones de
         * automatización).
         */
        opts: { purpose?: 'agenda' } = {},
    ): Promise<OAuthStartResult> {
        const def = integrationDef(key);
        if (!def || def.auth.kind !== 'oauth') {
            throw new BadRequestException({
                code: 'integration_not_oauth',
                message: 'Esa app no se conecta con autorización.',
                data: { status: 400 },
            });
        }
        const purpose = opts.purpose;
        if (purpose === 'agenda' && key !== 'google_calendar' && key !== 'outlook') {
            throw new BadRequestException({ code: 'integration_mismatch', message: 'Para tu agenda conecta Google Calendar u Outlook.', data: { status: 400 } });
        }
        let visibility = purpose === 'agenda' ? ('private' as ConnectorVisibility) : input.visibility;
        let connectionId: number | null = null;
        if (input.connection_id) {
            const row = await this.requireEditable(tenantId, userId, role, input.connection_id);
            if (row.provider !== key) {
                throw new BadRequestException({
                    code: 'integration_mismatch',
                    message: 'Esa conexión es de otra app.',
                    data: { status: 400 },
                });
            }
            connectionId = row.id;
            visibility = row.visibility as ConnectorVisibility;
        } else if (purpose !== 'agenda') {
            await this.assertMayUseVisibility(tenantId, role, visibility);
        }
        const app = await this.apps.resolve(def.auth.provider);
        const provider = INTEGRATION_PROVIDER_DEFS[def.auth.provider];
        return this.beginOAuth(
            {
                clientId: app.clientId,
                clientSecret: app.clientSecret,
                authorizeUrl: app.authorizeUrl,
                tokenUrl: app.tokenUrl,
                scopes: integrationScopes(def, { purpose: purpose ?? null }),
                extraParams: provider.extra_params,
                scopeOnToken: provider.scope_on_token,
                providerKey: def.auth.provider,
            },
            { tenantId, userId, connectionId, integration: key, visibility, ...(purpose ? { purpose } : {}) },
        );
    }

    /**
     * v0.1.363 — La vuelta del proveedor trajo un ERROR (la persona canceló,
     * o Microsoft pidió la aprobación del administrador): el viaje terminó, así
     * que se consume el `state` y se devuelve de qué app era, para que el panel
     * ofrezca la salida que corresponde. Sólo a la misma persona que lo inició.
     */
    async abandonOAuth(sessionUserId: number, state: string): Promise<{ integration: IntegrationKey | null; purpose: 'agenda' | null }> {
        const none = { integration: null, purpose: null };
        if (state.trim() === '') return none;
        const raw = await this.redis.getdel(oauthStateKey(state));
        if (!raw) return none;
        try {
            const pending = JSON.parse(raw) as PendingOAuth;
            if (pending.userId !== sessionUserId) return none;
            return { integration: pending.integration ?? null, purpose: pending.purpose ?? null };
        } catch {
            return none;
        }
    }

    /**
     * Vuelta del proveedor. El `state` se consume con `GETDEL` —de un solo uso,
     * el mismo criterio que el magic link del portal (SEC-15)— y además se
     * exige que lo canjee la MISMA persona que lo pidió: un código robado no
     * sirve en otra sesión.
     */
    async completeOAuth(
        sessionUserId: number,
        code: string,
        state: string,
    ): Promise<{ ok: boolean; error: string | null; purpose?: 'agenda' }> {
        if (code.trim() === '' || state.trim() === '') {
            return { ok: false, error: 'El proveedor no devolvió el código de autorización.' };
        }
        const raw = await this.redis.getdel(oauthStateKey(state));
        if (!raw) {
            return {
                ok: false,
                error: 'La autorización venció o ya se usó. Vuelve a empezar desde Ajustes → Integraciones.',
            };
        }
        let pending: PendingOAuth;
        try {
            pending = JSON.parse(raw) as PendingOAuth;
        } catch {
            return { ok: false, error: 'La autorización quedó en un estado inválido.' };
        }
        if (pending.userId !== sessionUserId) {
            return { ok: false, error: 'Esta autorización la inició otra persona.' };
        }

        // Primera conexión de una app de la galería: todavía no hay fila.
        if (pending.connectionId === null) {
            if (!pending.integration) return { ok: false, error: 'La autorización quedó en un estado inválido.' };
            const done = await this.completeNewIntegration(pending, code);
            return pending.purpose ? { ...done, purpose: pending.purpose } : done;
        }

        const row = await this.row(pending.tenantId, pending.connectionId);
        if (!row) return { ok: false, error: 'La conexión ya no existe.' };
        const purpose = row.config.purpose === 'agenda' ? ('agenda' as const) : undefined;
        const tag = purpose ? { purpose } : {};
        const secrets = this.readSecrets(row);
        if (secrets === null) {
            return { ok: false, error: new ConnectionUnusableError(row.name).message, ...tag };
        }

        try {
            const app = await this.oauthAppFor(row, secrets);
            const token = await this.exchangeCode(app, code, pending.verifier);
            // v0.1.384 — Google deja destildar permisos: sin el que hace falta,
            // NO se reemplazan los tokens que sí servían.
            const partial = app.providerKey === 'google' ? googlePartialGrant(app.scopes, token.scope, integrationDef(row.provider)?.name ?? row.name) : null;
            if (partial) {
                await this.setOAuthError(pending.tenantId, row.id, partial);
                return { ok: false, error: partial, ...tag };
            }
            // v0.1.269 (ADR-S36) — un Google Drive con archivos guardados no
            // se re-autoriza con OTRA cuenta: los archivos quedarían en el
            // Drive anterior, inalcanzables.
            if (row.provider === 'google_drive') {
                const before = typeof row.config.account_label === 'string' ? row.config.account_label : null;
                const after = await this.fetchIdentity('google', token.accessToken);
                if (before && after && before.toLowerCase() !== after.toLowerCase() && (await this.filesIn(pending.tenantId, row.id)) > 0) {
                    const error = `Autorizaste con ${after}, pero los archivos de la empresa están en el Drive de ${before}. Reconecta con esa cuenta (o mueve los archivos al servidor antes de cambiarla).`;
                    await this.setOAuthError(pending.tenantId, row.id, error);
                    return { ok: false, error, ...tag };
                }
            }
            await this.storeTokens(pending.tenantId, row, token, {
                // Un proveedor que no rota el refresh no lo reenvía en el canje;
                // conservar el anterior evita romper una re-autorización.
                keepRefresh: true,
            });
            const def = integrationDef(row.provider);
            if (def && def.auth.kind === 'oauth') {
                const label = await this.fetchIdentity(def.auth.provider, token.accessToken);
                if (label) await this.setAccountLabel(pending.tenantId, row.id, label);
            }
            await this.audit.log({
                tenantId: pending.tenantId,
                userId: sessionUserId,
                action: 'connection.oauth_connect',
                targetType: 'connection',
                targetId: row.id,
                targetLabel: row.name,
                meta: {
                    provider_key: app.providerKey,
                    has_refresh: token.refreshToken !== null,
                    scope: token.scope,
                },
            });
            return { ok: true, error: null, ...tag };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await this.setOAuthError(pending.tenantId, row.id, message);
            return { ok: false, error: message, ...tag };
        }
    }

    /** Canje del código. Microsoft pide repetir los scopes; el resto los ignora. */
    private async exchangeCode(app: OAuthApp, code: string, verifier: string): Promise<TokenResponse> {
        let body = buildTokenExchangeBody({
            code,
            redirectUri: this.oauthRedirectUri(),
            clientId: app.clientId,
            clientSecret: app.clientSecret,
            verifier,
        });
        if (app.scopeOnToken && app.scopes !== '') body += `&scope=${encodeURIComponent(app.scopes)}`;
        return this.postToken(app.tokenUrl, body);
    }

    private async completeNewIntegration(
        pending: PendingOAuth,
        code: string,
    ): Promise<{ ok: boolean; error: string | null }> {
        const key = pending.integration!;
        const def = integrationDef(key);
        if (!def || def.auth.kind !== 'oauth') return { ok: false, error: 'Esa app ya no existe.' };
        try {
            const app = await this.apps.resolve(def.auth.provider);
            const provider = INTEGRATION_PROVIDER_DEFS[def.auth.provider];
            const token = await this.exchangeCode(
                {
                    clientId: app.clientId,
                    clientSecret: app.clientSecret,
                    authorizeUrl: app.authorizeUrl,
                    tokenUrl: app.tokenUrl,
                    // v0.1.350 — los mismos permisos que se pidieron (el calendario de la agenda suma uno).
                    scopes: integrationScopes(def, { purpose: pending.purpose ?? null }),
                    extraParams: provider.extra_params,
                    scopeOnToken: provider.scope_on_token,
                    providerKey: def.auth.provider,
                },
                code,
                pending.verifier,
            );
            // v0.1.384 — conectó destildando un permiso: la conexión no se crea
            // (quedaría «conectada» pero sin poder hacer lo que se pidió).
            if (def.auth.provider === 'google') {
                const partial = googlePartialGrant(integrationScopes(def, { purpose: pending.purpose ?? null }), token.scope, def.name);
                if (partial) return { ok: false, error: partial };
            }
            const label = await this.fetchIdentity(def.auth.provider, token.accessToken);
            const secrets: Record<string, string> = {
                access_token: encryptSecret(token.accessToken, this.env.SECRETS_KEY),
            };
            if (token.refreshToken !== null) {
                secrets.refresh_token = encryptSecret(token.refreshToken, this.env.SECRETS_KEY);
            }
            const oauthState: StoredOAuthState = {
                expiresAt: token.expiresAt,
                scope: token.scope,
                error: null,
            };
            await this.tenantDb.withTenant(pending.tenantId, async (tx) => {
                const name = await this.uniqueName(tx, pending.tenantId, def.name, label);
                const [created] = await tx
                    .insert(connections)
                    .values({
                        tenantId: pending.tenantId,
                        provider: key,
                        name,
                        baseUrl: '',
                        authType: 'oauth2',
                        config: { account_label: label, oauth_state: oauthState, ...(pending.purpose ? { purpose: pending.purpose } : {}) },
                        secrets,
                        visibility: pending.purpose === 'agenda' ? 'private' : (pending.visibility ?? 'workspace'),
                        ownerUserId: pending.userId,
                        createdBy: pending.userId,
                    })
                    .returning({ id: connections.id });
                await this.audit.logInTx(tx, {
                    tenantId: pending.tenantId,
                    userId: pending.userId,
                    action: 'connection.create',
                    targetType: 'connection',
                    targetId: created!.id,
                    targetLabel: name,
                    meta: { integration: key, account: label, has_refresh: token.refreshToken !== null, ...(pending.purpose ? { purpose: pending.purpose } : {}) },
                });
                // v0.1.350 — «Mi calendario»: queda como el calendario de la
                // persona en esta empresa (con los calendarios por defecto).
                if (pending.purpose === 'agenda') {
                    const prefs = { connection_id: created!.id, busy_calendars: [], write_calendar: null };
                    await tx
                        .update(memberships)
                        .set({
                            settings: sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('agenda_calendar', ${JSON.stringify(prefs)}::jsonb)`,
                            updatedAt: new Date(),
                        })
                        .where(and(eq(memberships.tenantId, pending.tenantId), eq(memberships.userId, pending.userId)));
                }
            });
            return { ok: true, error: null };
        } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
    }

    /**
     * Con qué cuenta quedó conectada. Best-effort: si el proveedor no contesta,
     * la conexión igual sirve; sólo se muestra sin el correo.
     */
    private async fetchIdentity(provider: IntegrationProvider, accessToken: string): Promise<string | null> {
        try {
            const req = identityRequest(provider, accessToken);
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                captureBody: true,
                maxCaptureBytes: 64 * 1024,
                timeoutMs: 8000,
            });
            if (res.status >= 400) return null;
            return identityLabel(provider, res.body ?? '');
        } catch {
            return null;
        }
    }

    private async setAccountLabel(tenantId: number, id: number, label: string): Promise<void> {
        await this.tenantDb
            .withTenant(tenantId, async (tx) => {
                const [current] = await tx
                    .select({ config: connections.config })
                    .from(connections)
                    .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)))
                    .limit(1);
                const config = { ...((current?.config ?? {}) as Record<string, unknown>), account_label: label };
                await tx
                    .update(connections)
                    .set({ config })
                    .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)));
            })
            .catch(() => undefined);
    }

    /** «Slack · Acme»; si ya existe, «Slack · Acme (2)». El nombre es único por empresa. */
    private async uniqueName(tx: Tx, tenantId: number, base: string, label: string | null, exceptId?: number): Promise<string> {
        const wanted = label ? `${base} · ${label}` : base;
        const rows = await tx
            .select({ id: connections.id, name: connections.name })
            .from(connections)
            .where(eq(connections.tenantId, tenantId));
        const taken = new Set(rows.filter((r) => r.id !== exceptId).map((r) => r.name.toLowerCase()));
        if (!taken.has(wanted.toLowerCase())) return wanted.slice(0, 120);
        for (let n = 2; n < 100; n += 1) {
            const candidate = `${wanted} (${n})`;
            if (!taken.has(candidate.toLowerCase())) return candidate.slice(0, 120);
        }
        return `${wanted} ${Date.now()}`.slice(0, 120);
    }

    /** Revoca localmente: borra los tokens y deja la app registrada intacta. */
    async disconnectOAuth(
        tenantId: number,
        userId: number,
        role: Role,
        id: number,
    ): Promise<Connection> {
        const row = await this.requireEditable(tenantId, userId, role, id);
        await this.assertNotMailAccount(tenantId, id, row.name, 'desconectar');
        await this.assertNotStorage(tenantId, id, row.name, 'desconectar');
        const secrets = { ...row.secrets };
        delete secrets.access_token;
        delete secrets.refresh_token;
        const config = { ...row.config, oauth_state: null };
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            await tx
                .update(connections)
                .set({ secrets, config, updatedAt: new Date() })
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)));
            await this.audit.logInTx(tx, {
                tenantId,
                userId,
                action: 'connection.oauth_disconnect',
                targetType: 'connection',
                targetId: id,
                targetLabel: row.name,
                meta: {},
            });
        });
        const fresh = await this.row(tenantId, id);
        const usage = await this.usageCounts(tenantId);
        return this.toDto(fresh!, { usage: usage.get(id) ?? 0, ownerName: null, canEdit: true });
    }

    /**
     * Renueva el access token si hace falta, ANTES de armar las partes.
     *
     * Dos cuidados que no son opcionales:
     *  - **Transacción propia**: si la automatización que pidió la conexión
     *    falla después y revierte, un proveedor que ROTA el refresh token
     *    dejaría la conexión muerta para siempre (guardamos uno que el
     *    proveedor ya invalidó). Por eso el token se escribe en su propia
     *    transacción y no en la del que llama.
     *    El costo es una segunda conexión del pool mientras dura el canje,
     *    pero sólo pasa cuando de verdad hay que renovar —una vez por hora por
     *    conexión—, no en cada acción.
     *  - **Un solo renovador a la vez**: dos acciones en paralelo canjeando el
     *    mismo refresh rotativo hacen que el segundo reciba `invalid_grant`.
     *    Se toma un lock corto en Redis y, si lo tiene otro, se espera a que
     *    aparezca el token nuevo en vez de pedir uno por las nuestras.
     */
    private async ensureFreshToken(
        tenantId: number,
        row: ConnectionRow | null,
    ): Promise<ConnectionRow | null> {
        if (!row || row.authType !== 'oauth2') return row;
        const state = readOAuthState(row.config.oauth_state);
        if (!needsRefresh(state.expiresAt, Date.now())) return row;

        const secrets = this.readSecrets(row);
        if (secrets === null) throw this.unusable(tenantId, row);
        const refresh = secrets.refresh_token ?? '';
        if (refresh === '') {
            const message = `La autorización de «${row.name}» venció y el proveedor no entregó un token de renovación. Vuelve a conectarla en Ajustes → Integraciones.`;
            this.connectionFailed(tenantId, row, message);
            throw new BadRequestException({ code: 'oauth_expired', message, data: { status: 400 } });
        }

        const lock = oauthLockKey(tenantId, row.id);
        const mine = await this.redis.set(lock, '1', 'EX', OAUTH_LOCK_SECONDS, 'NX');
        if (mine === null) {
            const updated = await this.waitForRefresh(tenantId, row);
            if (updated) return updated;
            throw new ConflictException({
                code: 'oauth_refresh_busy',
                message: `Otra ejecución está renovando la autorización de «${row.name}». Reintenta en unos segundos.`,
                data: { status: 409 },
            });
        }

        try {
            const app = await this.oauthAppFor(row, secrets);
            let body = buildRefreshBody({
                refreshToken: refresh,
                clientId: app.clientId,
                clientSecret: app.clientSecret,
            });
            // v0.1.366 — al renovar se piden los permisos que la conexión YA
            // recibió: uno que la app sumó después (el calendario de Teams) y
            // la persona no aceptó todavía haría fallar la renovación entera.
            const def = integrationDef(row.provider);
            const refreshScopes = def ? scopesForRefresh(def, app.scopes, state.scope) : app.scopes;
            if (app.scopeOnToken && refreshScopes !== '') body += `&scope=${encodeURIComponent(refreshScopes)}`;
            const token = await this.postToken(app.tokenUrl, body);
            await this.storeTokens(tenantId, row, token, { keepRefresh: true });
            return await this.row(tenantId, row.id);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await this.setOAuthError(tenantId, row.id, message);
            const text = `No se pudo renovar la autorización de «${row.name}»: ${message}`;
            this.connectionFailed(
                tenantId,
                row,
                `${text}. Si el error dice «invalid_grant», la autorización se revocó o venció: vuelve a conectarla en Ajustes → Integraciones.`,
            );
            throw new BadRequestException({ code: 'oauth_refresh_failed', message: text, data: { status: 400 } });
        } finally {
            await this.redis.del(lock).catch(() => undefined);
        }
    }

    /** Espera a que el que tiene el lock publique el token nuevo. */
    private async waitForRefresh(
        tenantId: number,
        row: ConnectionRow,
    ): Promise<ConnectionRow | null> {
        const deadline = Date.now() + OAUTH_WAIT_MS;
        while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 300));
            const fresh = await this.row(tenantId, row.id);
            if (!fresh) return null;
            const state = readOAuthState(fresh.config.oauth_state);
            if (!needsRefresh(state.expiresAt, Date.now())) return fresh;
        }
        return null;
    }

    /** POST al endpoint de tokens, por el guard de egreso (SEC-03). */
    private async postToken(tokenUrl: string, body: string): Promise<TokenResponse> {
        const res = await safeWebhookFetch(tokenUrl, {
            method: 'POST',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                accept: 'application/json',
            },
            body,
            captureBody: true,
            // v0.1.364 — la respuesta ENTERA: con el tope de 8 KB del probador,
            // los tokens de una cuenta de trabajo de Microsoft 365 (access +
            // refresh + id_token, con los grupos del usuario) llegaban
            // cortados y la conexión fallaba con «no es JSON».
            maxCaptureBytes: TOKEN_RESPONSE_MAX_BYTES,
        });
        if (res.truncated) {
            throw new Error('La respuesta del proveedor con los permisos superó el tamaño máximo y llegó incompleta.');
        }
        // `parseTokenResponse` propaga el error del proveedor tal cual
        // ("invalid_grant" es exactamente lo que hay que leer), así que el
        // status sólo se usa cuando el cuerpo no dice nada.
        const parsed = parseTokenResponse(res.body ?? '', res.contentType ?? '', Date.now());
        if (res.status >= 400) {
            throw new Error(`El proveedor respondió ${res.status}.`);
        }
        return parsed;
    }

    private async storeTokens(
        tenantId: number,
        row: ConnectionRow,
        token: TokenResponse,
        opts: { keepRefresh: boolean },
    ): Promise<void> {
        const secrets = { ...row.secrets };
        secrets.access_token = encryptSecret(token.accessToken, this.env.SECRETS_KEY);
        if (token.refreshToken !== null) {
            secrets.refresh_token = encryptSecret(token.refreshToken, this.env.SECRETS_KEY);
        } else if (!opts.keepRefresh) {
            delete secrets.refresh_token;
        }
        const state: StoredOAuthState = {
            expiresAt: token.expiresAt,
            // Una renovación que no informa los permisos conserva los que ya se
            // sabían (con ellos se arma la próxima renovación, v0.1.366).
            scope: token.scope !== '' || !opts.keepRefresh ? token.scope : readOAuthState(row.config.oauth_state).scope,
            error: null,
        };
        const config = { ...row.config, oauth_state: state };
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(connections)
                .set({ secrets, config, updatedAt: new Date() })
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, row.id))),
        );
        // Renovada o reautorizada: vuelve a funcionar.
        this.incidents?.resolve(tenantId, `connection:${row.id}`);
    }

    /**
     * v0.1.285 (ADR-S44) — la conexión dejó de servir mientras algo la usaba:
     * se abre el problema (avisa a los admins y a su dueño) y queda en la
     * tarjeta como último resultado fallido.
     */
    private connectionFailed(tenantId: number, row: Pick<ConnectionRow, 'id' | 'name' | 'ownerUserId'>, message: string): void {
        this.incidents?.report({
            tenantId,
            key: `connection:${row.id}`,
            source: 'connection',
            sourceId: row.id,
            ownerId: row.ownerUserId,
            title: `La conexión «${row.name}» dejó de funcionar`,
            message,
        });
        void this.recordCheck(tenantId, row.id, false, message.slice(0, 500));
    }

    private unusable(tenantId: number, row: Pick<ConnectionRow, 'id' | 'name' | 'ownerUserId'>): ConnectionUnusableError {
        const err = new ConnectionUnusableError(row.name);
        this.connectionFailed(tenantId, row, err.message);
        return err;
    }

    /** Deja el motivo a la vista en el panel en vez de sólo en los logs. */
    private async setOAuthError(tenantId: number, id: number, message: string): Promise<void> {
        await this.tenantDb
            .withTenant(tenantId, async (tx) => {
                const [current] = await tx
                    .select({ config: connections.config })
                    .from(connections)
                    .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)))
                    .limit(1);
                const cfg = { ...((current?.config ?? {}) as Record<string, unknown>) };
                const state = readOAuthState(cfg.oauth_state);
                cfg.oauth_state = { ...state, error: message.slice(0, 400) } satisfies StoredOAuthState;
                await tx
                    .update(connections)
                    .set({ config: cfg })
                    .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)));
            })
            .catch(() => undefined);
    }

    // ── Galería de apps (v0.1.203, ADR-S22 fase 4) ───────────────────────

    /** Qué puede conectar esta persona y qué proveedores configuró el operador. */
    async integrationsOverview(tenantId: number, userId: number, role: Role): Promise<IntegrationsOverview> {
        const [configured, settings, email] = await Promise.all([
            this.apps.configured(),
            this.settings(tenantId),
            this.userEmail(userId),
        ]);
        const providers: Record<string, { configured: boolean }> = {};
        for (const [provider, ok] of Object.entries(configured)) providers[provider] = { configured: ok };
        const superadmins = new Set(this.env.PLATFORM_SUPERADMINS.map((e) => e.toLowerCase()));
        const catalog = this.catalog ? await this.catalog.policies() : integrationPolicies();
        return {
            providers,
            can_connect_workspace: role === 'admin',
            can_connect_private: role === 'admin' || settings.allow_private,
            is_platform_admin: email !== null && superadmins.has(email),
            catalog,
        };
    }

    /**
     * Prueba los datos de una app por clave ANTES de guardarlos: si Telegram no
     * reconoce el token, la persona lo sabe en el mismo diálogo. También lista
     * lo que se puede elegir (las cuentas de WhatsApp de la clave).
     */
    async verifyIntegration(
        tenantId: number,
        userId: number,
        role: Role,
        key: IntegrationKey,
        input: VerifyIntegrationInput,
    ): Promise<VerifyIntegrationResult> {
        const { def, creds } = await this.keyCreds(tenantId, userId, role, key, input.fields, input.connection_id ?? null);
        if (creds.secret === '') {
            return {
                ok: false,
                account_label: null,
                error: `Falta «${secretField(def)?.label ?? 'la clave'}».`,
                warning: null,
                options: {},
                test_sent: false,
                granted: null,
            };
        }
        const outcome = await this.runVerify(key, creds);
        const base: VerifyIntegrationResult = {
            ok: outcome.ok,
            account_label: outcome.label,
            error: outcome.error,
            warning: outcome.warning,
            options: outcome.options,
            test_sent: false,
            granted: outcome.granted ?? null,
        };
        const to = (input.test_to ?? '').trim();
        if (!outcome.ok || to === '') return base;

        const test = await this.runTestSend(key, def, creds, to);
        if (test !== null) return { ...base, ok: false, error: test };
        // La clave acaba de mandar un mensaje de verdad: el aviso de «no pude
        // listar tus cuentas» ya no aporta nada y sólo confunde.
        return { ...base, warning: null, test_sent: true };
    }

    /**
     * Manda el mensaje de prueba con la MISMA función que usa el motor. Devuelve
     * el motivo legible si no salió (con lo que dijo el servicio), o `null`.
     */
    private async runTestSend(
        key: IntegrationKey,
        def: IntegrationDef,
        creds: IntegrationCreds,
        to: string,
    ): Promise<string | null> {
        if ((key === 'whatsapp' || key === 'whatsapp_web') && (creds.fields.account ?? '').trim() === '') {
            const label = def.auth.kind === 'key' ? def.auth.fields.find((f) => f.key === 'account')?.label : null;
            return `Elige o escribe «${label ?? 'la cuenta'}» antes de mandar la prueba.`;
        }
        // v0.1.332 — SMS: el mismo armado del motor de SMS (sin URL de avisos).
        if (isSmsProvider(key)) return this.runSmsTestSend(key, creds, to);
        const req = testSendRequest(key, creds, to);
        if (!req) return null;
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                body: req.body,
                captureBody: true,
                timeoutMs: 15_000,
            });
            const reason = checkIntegrationResponse(key, res.status, res.body ?? '');
            return reason === null ? null : `El mensaje de prueba no salió. ${redactValues(reason, [creds.secret])}`;
        } catch (err) {
            const message = redactValues(err instanceof Error ? err.message : String(err), [creds.secret]);
            return `No pudimos mandar el mensaje de prueba (${message}).`;
        }
    }

    /** Conecta (o actualiza) una app por clave. Una clave rechazada NO se guarda. */
    async connectIntegrationKey(
        tenantId: number,
        userId: number,
        role: Role,
        key: IntegrationKey,
        input: ConnectIntegrationKeyInput,
    ): Promise<{ connection: Connection; warning: string | null }> {
        const existingId = input.connection_id ?? null;
        const { def, creds, row } = await this.keyCreds(tenantId, userId, role, key, input.fields, existingId);
        if (def.auth.kind !== 'key') throw new BadRequestException({ code: 'integration_not_key', message: 'Esa app se conecta con «Conectar», no con una clave.', data: { status: 400 } });

        for (const f of def.auth.fields) {
            const value = f.secret
                ? f.secret_slot === 'signing_secret'
                    ? (creds.signingSecret ?? '')
                    : creds.secret
                : (creds.fields[f.key] ?? '');
            if (f.required && value.trim() === '') {
                throw new BadRequestException({
                    code: 'integration_field_missing',
                    message: `Falta «${f.label}».`,
                    data: { status: 400 },
                });
            }
        }
        if (!row) await this.assertMayUseVisibility(tenantId, role, input.visibility);
        // v0.1.268 (ADR-S36) — con archivos guardados, cambiar el bucket, el
        // servicio o la carpeta dejaría esos archivos inalcanzables. La clave
        // sí se puede rotar.
        if (row && key === 's3') {
            const before = readFields(row.config.fields);
            const moved = ['endpoint', 'bucket', 'prefix'].filter(
                (k) => (before[k] ?? '').trim().replace(/\/+$/, '') !== (creds.fields[k] ?? '').trim().replace(/\/+$/, ''),
            );
            if (moved.length > 0) {
                const files = await this.filesIn(tenantId, row.id);
                if (files > 0) {
                    throw new ConflictException({
                        code: 'connection_storage_files',
                        message: `«${row.name}» ya tiene ${files} archivo(s) guardado(s): no se puede cambiar el bucket, la dirección ni la carpeta. Conecta otro almacenamiento y mueve los archivos desde Ajustes → Almacenamiento.`,
                        data: { status: 409, files },
                    });
                }
            }
        }

        const outcome = await this.runVerify(key, creds);
        if (!outcome.ok) {
            throw new BadRequestException({
                code: 'integration_rejected',
                message: outcome.error ?? 'El servicio rechazó los datos.',
                data: { status: 400 },
            });
        }

        const secretKey = secretField(def);
        const provided = secretKey ? (input.fields[secretKey.key] ?? '').trim() : '';
        const secrets = { ...(row?.secrets ?? {}) };
        if (provided !== '') secrets.token = encryptSecret(provided, this.env.SECRETS_KEY);
        const signingKey = signingField(def);
        const providedSigning = signingKey ? (input.fields[signingKey.key] ?? '').trim() : '';
        if (providedSigning !== '') secrets.signing_secret = encryptSecret(providedSigning, this.env.SECRETS_KEY);
        const config: Record<string, unknown> = {
            ...(row?.config ?? {}),
            fields: { ...creds.fields, ...(outcome.fields ?? {}) },
            account_label: outcome.label ?? (row?.config.account_label as string | undefined) ?? null,
        };

        const id = await this.tenantDb.withTenant(tenantId, async (tx) => {
            if (row) {
                await tx
                    .update(connections)
                    .set({ config, secrets, updatedAt: new Date(), lastCheckAt: new Date(), lastCheckOk: true, lastCheckError: null })
                    .where(and(eq(connections.tenantId, tenantId), eq(connections.id, row.id)));
                await this.audit.logInTx(tx, {
                    tenantId,
                    userId,
                    action: 'connection.update',
                    targetType: 'connection',
                    targetId: row.id,
                    targetLabel: row.name,
                    meta: { integration: key, secret_rotated: provided !== '' || providedSigning !== '' },
                });
                return row.id;
            }
            const name = await this.uniqueName(tx, tenantId, def.name, outcome.label);
            const [created] = await tx
                .insert(connections)
                .values({
                    tenantId,
                    provider: key,
                    name,
                    baseUrl: '',
                    authType: 'none',
                    config,
                    secrets,
                    visibility: input.visibility,
                    ownerUserId: userId,
                    createdBy: userId,
                    lastCheckAt: new Date(),
                    lastCheckOk: true,
                })
                .returning({ id: connections.id });
            await this.audit.logInTx(tx, {
                tenantId,
                userId,
                action: 'connection.create',
                targetType: 'connection',
                targetId: created!.id,
                targetLabel: name,
                // Nunca el secreto: la bitácora la lee cualquier admin.
                meta: { integration: key, account: outcome.label, visibility: input.visibility },
            });
            return created!.id;
        });

        for (const fn of this.afterKeyConnect) {
            void fn(tenantId, id, key).catch((err: unknown) =>
                this.logger.warn(`Después de conectar la conexión #${id}: ${err instanceof Error ? err.message : String(err)}`),
            );
        }
        const fresh = await this.row(tenantId, id);
        const usage = await this.usageCounts(tenantId);
        return {
            connection: this.toDto(fresh!, { usage: usage.get(id) ?? 0, ownerName: null, canEdit: true }),
            warning: outcome.warning,
        };
    }

    /**
     * Conexiones activas por proveedor en TODA la plataforma, para la consola
     * del operador («Google: 12 empresas conectadas»). Corre sobre la conexión
     * base (sin RLS), igual que el resto de la consola.
     */
    async providerUsage(): Promise<Map<IntegrationProvider, number>> {
        const rows = await this.db.select({ provider: connections.provider }).from(connections);
        const out = new Map<IntegrationProvider, number>();
        for (const r of rows) {
            const def = integrationDef(r.provider);
            if (def && def.auth.kind === 'oauth') {
                out.set(def.auth.provider, (out.get(def.auth.provider) ?? 0) + 1);
            }
        }
        return out;
    }

    /** Arma las credenciales de una app por clave: lo tipeado + lo ya guardado. */
    private async keyCreds(
        tenantId: number,
        userId: number,
        role: Role,
        key: IntegrationKey,
        fields: Record<string, string>,
        connectionId: number | null,
    ): Promise<{ def: IntegrationDef; creds: IntegrationCreds; row: ConnectionRow | null }> {
        const def = integrationDef(key);
        if (!def || def.auth.kind !== 'key') {
            throw new BadRequestException({
                code: 'integration_not_key',
                message: 'Esa app se conecta con «Conectar», no con una clave.',
                data: { status: 400 },
            });
        }
        let row: ConnectionRow | null = null;
        let stored: ConnectionSecrets = {};
        let storedFields: Record<string, string> = {};
        if (connectionId) {
            row = await this.requireEditable(tenantId, userId, role, connectionId);
            if (row.provider !== key) {
                throw new BadRequestException({
                    code: 'integration_mismatch',
                    message: 'Esa conexión es de otra app.',
                    data: { status: 400 },
                });
            }
            const secrets = this.readSecrets(row);
            if (secrets === null) {
                // Ilegible: se exige la clave de nuevo, que es justamente el arreglo.
                stored = {};
            } else {
                stored = secrets;
            }
            storedFields = readFields(row.config.fields);
        }
        const secretDef = secretField(def);
        const out: Record<string, string> = {};
        for (const f of def.auth.fields) {
            if (f.secret) continue;
            const typed = fields[f.key];
            const value = typed !== undefined ? typed.trim() : (storedFields[f.key] ?? '');
            out[f.key] = value !== '' ? value : f.default;
        }
        const typedSecret = secretDef ? (fields[secretDef.key] ?? '').trim() : '';
        const signingDef = signingField(def);
        const typedSigning = signingDef ? (fields[signingDef.key] ?? '').trim() : '';
        return {
            def,
            row,
            creds: {
                secret: typedSecret !== '' ? typedSecret : (stored.token ?? ''),
                accessToken: '',
                fields: out,
                signingSecret: typedSigning !== '' ? typedSigning : (stored.signing_secret ?? ''),
            },
        };
    }

    /**
     * v0.1.251 — Mercado Pago / Wompi: una credencial que no funciona NO se
     * guarda (a diferencia de una app de mensajería, aquí un error se notaría
     * recién cuando un cliente intenta pagar).
     */
    private async runCollectionVerify(key: 'mercadopago' | 'wompi', creds: IntegrationCreds): Promise<VerifyOutcome> {
        const base: VerifyOutcome = { ok: false, label: null, error: null, warning: null, options: {} };
        const pre = precheckCreds(key, creds);
        if (pre) return { ...base, error: pre };
        const req = collectionVerifyRequest(key, creds, gatewayBases(this.env));
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                captureBody: true,
                timeoutMs: 15_000,
            });
            return parseCollectionVerify(key, res.status, res.body ?? '', creds);
        } catch (err) {
            const message = redactValues(err instanceof Error ? err.message : String(err), [creds.secret]);
            return { ...base, error: `No pudimos comunicarnos con ${key === 'wompi' ? 'Wompi' : 'Mercado Pago'} (${message}). Prueba de nuevo en un momento.` };
        }
    }

    /**
     * v0.1.372 — PayPal: el mismo Client ID existe en UN solo ambiente, así que
     * se prueba producción y, si PayPal no lo conoce ahí, sandbox. La persona
     * pega el Client ID y el Secret y nada más: no hay que preguntarle si son
     * «Live» o «Sandbox». Una credencial que no funciona NO se guarda.
     */
    private async runPaypalVerify(creds: IntegrationCreds): Promise<VerifyOutcome> {
        const base: VerifyOutcome = { ok: false, label: null, error: null, warning: null, options: {} };
        const pre = precheckCreds('paypal', creds);
        if (pre) return { ...base, error: pre };
        const bases = gatewayBases(this.env);
        const clientId = (creds.fields.client_id ?? '').trim();
        try {
            const live = await requestPaypalToken(clientId, creds.secret, bases.paypalLive);
            if ('token' in live) {
                return { ...base, ok: true, fields: { env: 'live', test_mode: 'false' } };
            }
            if (!live.invalidClient) return { ...base, error: live.error };
            const sandbox = await requestPaypalToken(clientId, creds.secret, bases.paypalSandbox);
            if ('token' in sandbox) {
                return {
                    ...base,
                    ok: true,
                    label: 'Prueba (sandbox)',
                    warning: 'Estas credenciales son de PRUEBA (Sandbox): los pagos no son dinero real. Para cobrar de verdad, usa las de «Live».',
                    fields: { env: 'sandbox', test_mode: 'true' },
                };
            }
            return {
                ...base,
                error: sandbox.invalidClient
                    ? 'PayPal no reconoce ese Client ID con ese Secret (ni en producción ni en prueba). Cópialos de nuevo de la misma app en developer.paypal.com → Apps & Credentials.'
                    : sandbox.error,
            };
        } catch (err) {
            const message = redactValues(err instanceof Error ? err.message : String(err), [creds.secret]);
            return { ...base, error: `No pudimos comunicarnos con PayPal (${message}). Prueba de nuevo en un momento.` };
        }
    }

    private async runVerify(key: IntegrationKey, creds: IntegrationCreds): Promise<VerifyOutcome> {
        if (key === 'woocommerce') return this.runWooVerify(creds);
        // v0.1.333 (ADR-S83): descubre el sitio y confirma que la persona puede editar.
        if (key === 'wordpress') return verifyWordpress(creds);
        // v0.1.512 (ADR-S120): el sitio, la contraseña de aplicación y el plugin activo.
        if (key === 'imagina_proposals') return verifyProposals(creds);
        if (key === 'sqlserver') return this.runSqlVerify(creds);
        // v0.1.268 (ADR-S36): sube, lee y borra un archivo de prueba.
        if (key === 's3') return verifyS3(creds, { allowPrivate: this.env.STORAGE_ALLOW_PRIVATE_HOSTS });
        if (key === 'mercadopago' || key === 'wompi') return this.runCollectionVerify(key, creds);
        // v0.1.372 — PayPal: el ambiente (producción o sandbox) se descubre probando.
        if (key === 'paypal') return this.runPaypalVerify(creds);
        // D3 — WhatsApp oficial: el número, la cuenta, el token y la clave de la app.
        if (key === 'whatsapp_cloud') return verifyWhatsappCloud(creds, graphBase(this.env));
        // v0.1.389 — la versión nueva de Imagina WAS: la clave, sus permisos y el número.
        if (key === 'whatsapp_web') return verifyWhatsappWeb(creds);
        // v0.1.332 — SMS: la cuenta (o su saldo) con el proveedor.
        if (isSmsProvider(key)) return this.runSmsVerify(key, creds);
        const req = verifyRequest(key, creds);
        if (!req) return { ok: true, label: null, error: null, warning: null, options: {} };
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                captureBody: true,
                timeoutMs: 10_000,
            });
            return parseVerify(key, res.status, res.body ?? '', creds);
        } catch (err) {
            // Sin red hasta el servicio no se sabe si la clave sirve: se deja
            // guardar, avisando, en vez de bloquear por un problema pasajero.
            const message = redactValues(err instanceof Error ? err.message : String(err), [creds.secret]);
            return {
                ok: true,
                label: null,
                error: null,
                warning: `No pudimos comprobar la conexión ahora (${message}). Se puede guardar igual.`,
                options: {},
            };
        }
    }

    /**
     * v0.1.332 (ADR-S82) — SMS: la credencial se comprueba con el proveedor
     * ANTES de guardarla (la cuenta en Twilio; el crédito o saldo en el resto).
     * Un rechazo definitivo (credencial mala, cuenta suspendida, IP no
     * autorizada) no se guarda; sin red hasta el proveedor se deja guardar
     * avisando, igual que el resto de las apps por clave.
     */
    private async runSmsVerify(key: SmsProviderKey, creds: IntegrationCreds): Promise<VerifyOutcome> {
        const base: VerifyOutcome = { ok: true, label: null, error: null, warning: null, options: {} };
        const provider = SMS_PROVIDERS[key];
        const fields: Record<string, string> = {};
        if (key === 'sms_infobip') {
            const url = infobipBase(creds.fields.base_url ?? '');
            if (url === '') return { ...base, ok: false, error: 'Falta la URL base de Infobip (algo como xxxxx.api.infobip.com).' };
            if (url.startsWith('http://') && !devPrivateEgressAllowed()) {
                return { ...base, ok: false, error: 'La URL base de Infobip tiene que empezar con https://.' };
            }
            fields.base_url = url;
        }
        const country = (creds.fields.default_country ?? '').trim().toUpperCase();
        if (country !== '' && !/^[A-Z]{2}$/.test(country)) {
            return { ...base, ok: false, error: 'El país para números sin indicativo es un código de dos letras (CO, MX, PE…).' };
        }
        if (country !== '') fields.default_country = country;
        const effective: IntegrationCreds = { ...creds, fields: { ...creds.fields, ...fields } };
        const req = provider.buildVerify({ secret: effective.secret, fields: effective.fields }, smsBases(this.env));
        try {
            const res = await safeWebhookFetch(req.url, {
                method: req.method,
                headers: req.headers,
                body: req.body,
                captureBody: true,
                timeoutMs: 15_000,
            });
            const out = provider.parseVerify(res.status, res.body ?? '', { secret: effective.secret, fields: effective.fields });
            return { ...base, ...out, options: {}, fields };
        } catch (err) {
            const message = redactValues(err instanceof Error ? err.message : String(err), [creds.secret]);
            return { ...base, fields, warning: `No pudimos comunicarnos con el proveedor de SMS ahora (${message}). Se puede guardar igual: mándate un SMS de prueba.` };
        }
    }

    /** El SMS de prueba al conectar: el mismo armado que el motor de SMS, sin URL de avisos. */
    private async runSmsTestSend(key: SmsProviderKey, creds: IntegrationCreds, to: string): Promise<string | null> {
        const dest = smsRecipient(to, creds.fields.default_country);
        if (!dest.ok) return `El número de prueba no sirve: ${dest.error}`;
        const provider = SMS_PROVIDERS[key];
        const seg = smsSegments(SMS_TEST_MESSAGE);
        const fields = key === 'sms_infobip' ? { ...creds.fields, base_url: infobipBase(creds.fields.base_url ?? '') } : creds.fields;
        const req = provider.buildSend(
            { to: dest.e164, text: SMS_TEST_MESSAGE, sender: '', unicode: seg.encoding === 'ucs2', segments: seg.segments, callbackUrl: null, reference: `t${randomBytes(9).toString('hex')}` },
            { secret: creds.secret, fields },
            smsBases(this.env),
        );
        try {
            const res = await safeWebhookFetch(req.url, { method: req.method, headers: req.headers, body: req.body, captureBody: true, timeoutMs: 15_000 });
            const out = provider.parseSend(res.status, res.body ?? '');
            return out.ok ? null : `El SMS de prueba no salió. ${redactValues(out.error, [creds.secret])}`;
        } catch (err) {
            const message = redactValues(err instanceof Error ? err.message : String(err), [creds.secret]);
            return `No pudimos mandar el SMS de prueba (${message}).`;
        }
    }

    /**
     * WooCommerce (v0.1.205): se prueba la clave contra la API de la tienda
     * y, de paso, se DESCUBRE cómo habla ese hosting — si tira la cabecera
     * `Authorization` (hay que mandar la clave en la URL) o si no tiene enlaces
     * permanentes (`?rest_route=`). Lo que funciona queda guardado en los
     * campos ocultos de la conexión; la persona nunca ve ninguna de estas
     * palabras. A diferencia de las apps de mensajería, una tienda que no
     * responde NO se guarda: casi siempre es la dirección mal escrita, y todo
     * lo que viene después (acciones, sincronización) depende de llegar a ella.
     */
    private async runWooVerify(creds: IntegrationCreds): Promise<VerifyOutcome> {
        const out: VerifyOutcome = { ok: true, label: null, error: null, warning: null, options: {} };
        const fail = (error: string): VerifyOutcome => ({ ...out, ok: false, error });
        let store: string;
        try {
            store = wooStoreUrl(creds.fields.store_url ?? '');
        } catch (err) {
            return fail(err instanceof Error ? err.message : String(err));
        }
        const base: IntegrationCreds = { ...creds, fields: { ...creds.fields, store_url: store } };
        const secrets = [creds.secret, creds.fields.consumer_key ?? ''];
        let authMessage: string | null = null;
        let reached = false;
        let lastProblem: string | null = null;
        for (const attempt of wooVerifyPlan(base)) {
            let verdict;
            try {
                const res = await safeWebhookFetch(attempt.url, {
                    method: 'GET',
                    headers: attempt.headers,
                    captureBody: true,
                    timeoutMs: 12_000,
                });
                verdict = classifyWooVerify(res.status, res.body ?? '');
            } catch (err) {
                lastProblem = redactValues(err instanceof Error ? err.message : String(err), secrets);
                // Sin red hasta la tienda, las otras combinaciones tampoco van a llegar.
                break;
            }
            reached = true;
            if (verdict.kind === 'ok') {
                const fields = { ...base.fields, ...attempt.fields };
                let label: string | null = null;
                try {
                    const c: IntegrationCreds = { ...base, fields };
                    const res = await safeWebhookFetch(wooSiteIndexUrl(c), {
                        method: 'GET',
                        headers: { accept: 'application/json' },
                        captureBody: true,
                        maxCaptureBytes: 512 * 1024,
                        timeoutMs: 8_000,
                    });
                    label = wooSiteName(res.body ?? '');
                } catch {
                    // El nombre es un adorno: sin él se usa el dominio.
                }
                return {
                    ...out,
                    label: label ?? new URL(store).host,
                    fields: { store_url: store, auth_mode: attempt.fields.auth_mode, api_style: attempt.fields.api_style },
                };
            }
            if (verdict.kind === 'auth') authMessage = verdict.message;
            if (verdict.kind === 'other') lastProblem = verdict.message;
        }
        if (authMessage !== null) {
            return fail(
                `WooCommerce rechazó la clave${authMessage ? ` («${authMessage}»)` : ''}. Revisa que copiaste la clave del cliente y la secreta de la MISMA clave, y que tenga permisos de «Lectura» o «Lectura/Escritura».`,
            );
        }
        if (!reached) {
            return fail(`No pudimos llegar a la tienda (${lastProblem ?? 'sin respuesta'}). Revisa la dirección.`);
        }
        return fail(
            lastProblem && lastProblem !== ''
                ? `No pudimos usar la API de la tienda: ${lastProblem}`
                : 'No encontramos la API de WooCommerce en esa dirección. Revisa que sea la del sitio de WordPress donde está instalado WooCommerce.',
        );
    }

    /**
     * SQL Server (v0.1.243): se conecta de verdad y se pregunta quién es y si
     * puede escribir. Como con WooCommerce, una base que no responde NO se
     * guarda: casi siempre es el servidor, el usuario o el firewall, y la
     * sincronización no sirve sin llegar. Un usuario que PUEDE escribir se
     * acepta con un aviso: cada consulta corre igual en una transacción que se
     * deshace, pero lo correcto es uno de solo lectura.
     */
    private async runSqlVerify(creds: IntegrationCreds): Promise<VerifyOutcome> {
        const out: VerifyOutcome = { ok: true, label: null, error: null, warning: null, options: {} };
        const conn = sqlConnParams(creds.fields, creds.secret);
        if (!conn.server || !conn.database || !conn.user) {
            return { ...out, ok: false, error: 'Completa el servidor, la base de datos y el usuario.' };
        }
        if (!conn.password) return { ...out, ok: false, error: 'Falta la contraseña.' };
        if (!this.sqlRunner) return { ...out, ok: false, error: 'El servidor no tiene habilitado SQL Server.' };
        try {
            const who = await this.sqlRunner.verify(conn);
            return {
                ...out,
                label: `${who.database} · ${conn.server}`,
                warning: who.canWrite
                    ? `El usuario «${who.login}» puede ESCRIBIR en la base. Funciona igual (cada consulta corre en una transacción que se deshace), pero te recomendamos uno de solo lectura (db_datareader).`
                    : null,
                fields: {
                    server: conn.instanceName ? `${conn.server}\\${conn.instanceName}` : conn.server,
                    port: String(conn.port),
                },
            };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return { ...out, ok: false, error: redactValues(message, [creds.secret]) };
        }
    }

    private async userEmail(userId: number): Promise<string | null> {
        const [row] = await this.db
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);
        return row?.email ? row.email.toLowerCase() : null;
    }

    // ── Alta, edición y baja ─────────────────────────────────────────────

    async create(
        tenantId: number,
        userId: number,
        role: Role,
        input: CreateConnectionInput,
    ): Promise<Connection> {
        await this.assertMayUseVisibility(tenantId, role, input.visibility);
        const secrets = this.encryptAll({}, input);
        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [created] = await tx
                .insert(connections)
                .values({
                    tenantId,
                    provider: input.provider,
                    name: input.name,
                    baseUrl: input.base_url,
                    authType: input.auth_type,
                    config: {
                        auth_key: input.auth_key,
                        headers: input.headers,
                        query_params: input.query_params,
                        actions: input.actions,
                        oauth: input.oauth ?? oauthConfigSchema.parse({}),
                    },
                    secrets,
                    visibility: input.visibility,
                    ownerUserId: userId,
                    createdBy: userId,
                })
                .returning(COLUMNS);
            await this.audit.logInTx(tx, {
                tenantId,
                userId,
                action: 'connection.create',
                targetType: 'connection',
                targetId: created!.id,
                targetLabel: input.name,
                // Nunca el secreto: la bitácora la lee cualquier admin.
                meta: { auth_type: input.auth_type, visibility: input.visibility, base_url: input.base_url },
            });
            return created!;
        }).catch((err: unknown) => {
            throw this.mapDuplicate(err, input.name);
        });
        return this.toDto(row as ConnectionRow, { usage: 0, ownerName: null, canEdit: true });
    }

    async update(
        tenantId: number,
        userId: number,
        role: Role,
        id: number,
        patch: UpdateConnectionInput,
    ): Promise<Connection> {
        const current = await this.requireEditable(tenantId, userId, role, id);
        if (patch.visibility !== undefined && patch.visibility !== current.visibility) {
            await this.assertMayUseVisibility(tenantId, role, patch.visibility);
        }
        // Mover una conexión a OTRO servidor conservando la credencial guardada
        // sería mandársela a ese servidor: hay que escribirla de nuevo.
        if (patch.base_url !== undefined && !integrationDef(current.provider) && !this.touchesSecret(patch)) {
            const before = originOrNull(current.baseUrl);
            const hasSecret = Object.values(current.secrets ?? {}).some((v) => typeof v === 'string' && v !== '');
            if (before !== null && hasSecret && originOrNull(patch.base_url) !== before) {
                throw new BadRequestException({
                    code: 'connection_secret_required',
                    message: 'Para cambiar el servidor de la conexión, vuelve a escribir su credencial: la guardada sólo se envía a la dirección anterior.',
                    data: { status: 400 },
                });
            }
        }
        const config = { ...current.config };
        if (patch.auth_key !== undefined) config.auth_key = patch.auth_key;
        if (patch.headers !== undefined) config.headers = patch.headers;
        if (patch.query_params !== undefined) config.query_params = patch.query_params;
        if (patch.actions !== undefined) config.actions = patch.actions;
        if (patch.oauth !== undefined) config.oauth = patch.oauth;

        // v0.1.390 — Una app de la galería se puede renombrar («WhatsApp
        // ventas»): queda marcada para mostrar ese nombre primero. Volver al
        // automático lo arma de nuevo con la app y la cuenta.
        const def = integrationDef(current.provider);
        const resetName = patch.reset_name === true && def !== null;
        if (resetName) delete config.custom_name;
        else if (patch.name !== undefined && def) config.custom_name = true;

        const changes: Record<string, unknown> = { config, updatedAt: new Date() };
        if (patch.name !== undefined && !resetName) changes.name = patch.name;
        if (patch.base_url !== undefined) changes.baseUrl = patch.base_url;
        if (patch.auth_type !== undefined) changes.authType = patch.auth_type;
        if (patch.visibility !== undefined) changes.visibility = patch.visibility;
        changes.secrets = this.encryptAll(current.secrets, patch);

        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            if (resetName && def) {
                const label = typeof current.config.account_label === 'string' && current.config.account_label !== '' ? current.config.account_label : null;
                changes.name = await this.uniqueName(tx, tenantId, def.name, label, id);
            }
            const [updated] = await tx
                .update(connections)
                .set(changes)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)))
                .returning(COLUMNS);
            await this.audit.logInTx(tx, {
                tenantId,
                userId,
                action: 'connection.update',
                targetType: 'connection',
                targetId: id,
                targetLabel: updated?.name ?? current.name,
                meta: { fields: Object.keys(patch), secret_rotated: this.touchesSecret(patch) },
            });
            return updated!;
        }).catch((err: unknown) => {
            throw this.mapDuplicate(err, patch.name ?? current.name);
        });
        const usage = await this.usageCounts(tenantId);
        return this.toDto(row as ConnectionRow, {
            usage: usage.get(id) ?? 0,
            ownerName: null,
            canEdit: true,
        });
    }

    /**
     * Borrar una conexión en uso rompe automatizaciones, así que por defecto
     * se rechaza diciendo EXACTAMENTE cuáles. Es la pregunta que las
     * plataformas grandes contestan mal y aquí sale gratis.
     */
    /**
     * Limpieza de otros módulos antes de borrar una conexión (v0.1.214: la
     * sincronización con tiendas saca sus avisos de WooCommerce). Se registra
     * así —y no inyectando ese módulo aquí— porque él ya depende de éste.
     * Best-effort: una tienda caída no impide borrar la conexión.
     */
    private readonly beforeRemove: Array<(tenantId: number, connectionId: number) => Promise<void>> = [];
    private readonly afterKeyConnect: Array<(tenantId: number, connectionId: number, key: IntegrationKey) => Promise<void>> = [];

    /**
     * v0.1.389 — después de conectar (o actualizar) una app por clave: lo que
     * la app tiene que dejar armado del otro lado (los avisos de Imagina WAS).
     * Corre en segundo plano: un fallo no deshace la conexión, queda a la vista
     * en la pantalla de la conexión.
     */
    onAfterKeyConnect(fn: (tenantId: number, connectionId: number, key: IntegrationKey) => Promise<void>): void {
        this.afterKeyConnect.push(fn);
    }

    onBeforeRemove(fn: (tenantId: number, connectionId: number) => Promise<void>): void {
        this.beforeRemove.push(fn);
    }

    async remove(
        tenantId: number,
        userId: number,
        role: Role,
        id: number,
        force: boolean,
    ): Promise<void> {
        const current = await this.requireEditable(tenantId, userId, role, id);
        // v0.1.249 — ni con `force`: borrarla dejaría a la empresa sin correo.
        await this.assertNotMailAccount(tenantId, id, current.name, 'borrar');
        await this.assertNotStorage(tenantId, id, current.name, 'borrar');
        const usage = await this.usage(tenantId, id);
        if (usage.length > 0 && !force) {
            throw new ConflictException({
                code: 'connection_in_use',
                message: `La conexión «${current.name}» la usan ${usage.length} automatización(es).`,
                data: { status: 409, usage },
            });
        }
        for (const fn of this.beforeRemove) {
            await fn(tenantId, id).catch((err: unknown) =>
                this.logger.warn(`Limpieza antes de borrar la conexión #${id}: ${err instanceof Error ? err.message : String(err)}`),
            );
        }
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            await tx
                .delete(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)));
            // Una tienda (o un sitio) desconectado deja sus listas como listas comunes.
            await stripStoreMarkers(tx, tenantId, id);
            await stripSiteMarkers(tx, tenantId, id);
            await this.audit.logInTx(tx, {
                tenantId,
                userId,
                action: 'connection.delete',
                targetType: 'connection',
                targetId: id,
                targetLabel: current.name,
                meta: { in_use: usage.length, forced: force },
            });
        });
        // Las listas que eran de la tienda o del sitio ya son comunes.
        this.rt?.lists(tenantId);
        // Lo que ya no existe no puede seguir fallando (la conexión y lo que corría sobre ella).
        this.incidents?.resolve(tenantId, `connection:${id}`);
        this.incidents?.resolvePrefix(tenantId, `store_sync:${id}:`);
        this.incidents?.resolvePrefix(tenantId, `site_sync:${id}:`);
        this.incidents?.resolvePrefix(tenantId, `sql_sync:${id}:`);
        this.incidents?.resolvePrefix(tenantId, `sheet_sync:${id}:`);
        this.incidents?.resolvePrefix(tenantId, `collections:${id}:`);
    }

    // ── Dónde se usa ─────────────────────────────────────────────────────

    async usage(tenantId: number, connectionId: number): Promise<ConnectionUsage[]> {
        const rows = await this.automationRows(tenantId);
        const out: ConnectionUsage[] = [];
        for (const row of rows) {
            let count = 0;
            walkActions(row.actions, (action) => {
                // v0.1.203 — también las acciones con nombre (`connector_action`):
                // antes sólo se contaban los webhooks y borrar una conexión usada
                // por «Enviar WhatsApp» no avisaba nada.
                if (connectionIdOfAction(action) === connectionId) count += 1;
            });
            if (count > 0) {
                out.push({
                    automation_id: row.id,
                    automation_name: row.name,
                    list_id: row.listId,
                    list_slug: row.listSlug,
                    list_name: row.listName,
                    actions: count,
                });
            }
        }
        return out;
    }

    private async usageCounts(tenantId: number): Promise<Map<number, number>> {
        const rows = await this.automationRows(tenantId);
        const counts = new Map<number, number>();
        for (const row of rows) {
            walkActions(row.actions, (action) => {
                const id = connectionIdOfAction(action);
                if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
            });
        }
        return counts;
    }

    // ── Probar la conexión ───────────────────────────────────────────────

    /**
     * Pega a la API con la credencial puesta y devuelve lo que se envió y lo
     * que contestaron, con el secreto tapado. Cualquier fallo de red es un
     * RESULTADO, no un 500: el usuario tiene que poder leer "host inexistente"
     * o "401" en la misma tarjeta donde está configurando.
     */
    async test(
        tenantId: number,
        userId: number,
        role: Role,
        input: ConnectionDraftTestInput,
    ): Promise<ConnectionTestResult> {
        let parts: ConnectionParts;
        let savedId: number | null = null;
        if (input.connection_id) {
            // Probar una conexión guardada: los secretos salen de la base, así
            // no hay que volver a tipearlos para verificar que siguen sirviendo.
            const saved = await this.requireEditable(tenantId, userId, role, input.connection_id);
            savedId = saved.id;
            // Con OAuth2, probar con un access token vencido daría un 401 que
            // parece un problema de configuración y no lo es: se renueva igual
            // que al ejecutar una automatización.
            const row = (await this.ensureFreshToken(tenantId, saved)) ?? saved;
            // La credencial GUARDADA sólo se prueba contra el servidor guardado:
            // con otra dirección (la del formulario sin guardar, o una ruta
            // absoluta) saldría hacia un servidor que nunca la recibió.
            const storedOrigin = originOrNull(row.baseUrl);
            const probed = originOrNull(joinUrl(input.base_url !== '' ? input.base_url : row.baseUrl, input.path));
            if (storedOrigin !== null && probed !== storedOrigin) {
                return {
                    ok: false,
                    status: null,
                    sent_headers: {},
                    url: '',
                    body: null,
                    error: `La credencial guardada sólo se prueba contra ${storedOrigin}. Para probar otra dirección, guarda el cambio escribiendo de nuevo la credencial.`,
                };
            }
            // SEC-47 — con una credencial NUEVA escrita en el
            // formulario se prueba ésa, con el modo y la cabecera del formulario.
            // Sin credencial nueva se usa la GUARDADA, y entonces también su modo
            // y su cabecera (igual que la dirección, arriba): cambiar el modo a
            // «cabecera» con un nombre cualquiera sacaba el secreto guardado a
            // una cabecera que se mostraba sin tapar.
            const typed = { token: input.token ?? '', username: input.username ?? '', password: input.password ?? '' };
            const hasNewSecret = Object.values(typed).some((v) => v.trim() !== '');
            const stored = this.readSecrets(row);
            // El usuario (no es secreto: viaja tapado dentro de «Basic») se
            // conserva si sólo se escribió la contraseña nueva.
            const secrets = hasNewSecret ? { ...typed, username: typed.username || (stored?.username ?? ''), signing_secret: '' } : stored;
            if (secrets === null) {
                return {
                    ok: false,
                    status: null,
                    sent_headers: {},
                    url: '',
                    body: null,
                    error: new ConnectionUnusableError(row.name).message,
                };
            }
            const storedAuthType = row.authType as ConnectorAuthType;
            const storedAuthKey = String(row.config.auth_key ?? '');
            parts = connectionParts(
                {
                    baseUrl: input.base_url !== '' ? input.base_url : row.baseUrl,
                    authType: hasNewSecret && input.auth_type !== 'none' ? input.auth_type : storedAuthType,
                    authKey: hasNewSecret && input.auth_key !== '' ? input.auth_key : storedAuthKey,
                    headers: input.headers.length > 0 ? input.headers : readConfigPairs(row.config.headers),
                    queryParams:
                        input.query_params.length > 0
                            ? input.query_params
                            : readConfigPairs(row.config.query_params),
                },
                secrets,
            );
        } else {
            parts = connectionParts(
                {
                    baseUrl: input.base_url,
                    authType: input.auth_type,
                    authKey: input.auth_key,
                    headers: input.headers,
                    queryParams: input.query_params,
                },
                {
                    token: input.token ?? '',
                    username: input.username ?? '',
                    password: input.password ?? '',
                    signing_secret: input.signing_secret ?? '',
                },
            );
        }

        let url = joinUrl(parts.baseUrl, input.path);
        if (parts.query.length > 0) {
            const qs = parts.query
                .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`)
                .join('&');
            url += (url.includes('?') ? '&' : '?') + qs;
        }
        const headers = { ...parts.headers };
        let body: string | undefined;
        if (input.method === 'POST' && parts.body.length > 0) {
            // Con auth en el cuerpo, un GET no prueba nada: hay que mandarlo.
            body = parts.body
                .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`)
                .join('&');
            headers['content-type'] ??= 'application/x-www-form-urlencoded';
        }

        const shown = {
            sent_headers: maskHeaders(headers, parts.redact),
            url: redactValues(url, parts.redact),
        };
        if (url.trim() === '') {
            return {
                ok: false,
                status: null,
                ...shown,
                body: null,
                error: 'Falta la URL base de la conexión.',
            };
        }
        try {
            const res = await safeWebhookFetch(url, {
                method: input.method,
                headers,
                body,
                captureBody: true,
            });
            const ok = res.status >= 200 && res.status < 400;
            await this.recordCheck(tenantId, savedId, ok, ok ? null : `HTTP ${res.status}`);
            return {
                ok,
                status: res.status,
                ...shown,
                body: redactValues((res.body ?? '').slice(0, MAX_TEST_BODY), parts.redact),
                error: ok ? null : `El servidor respondió ${res.status}.`,
            };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await this.recordCheck(tenantId, savedId, false, message);
            return { ok: false, status: null, ...shown, body: null, error: redactValues(message, parts.redact) };
        }
    }

    // ── Conversión de los secretos escritos dentro de las acciones ───────

    /**
     * Agrupa por host + huella de la credencial. Dos credenciales distintas
     * contra el mismo host son DOS conexiones: fusionarlas rompería una.
     */
    async scanInline(tenantId: number): Promise<InlineSecretCandidate[]> {
        const groups = await this.inlineGroups(tenantId);
        return [...groups.values()].map((g) => ({
            host: g.key,
            suggested_name: g.suggestedName,
            base_url: g.baseUrl,
            auth_type: g.detected.authType,
            auth_key: g.detected.authKey,
            found: g.detected.found.filter(
                (f): f is 'auth_header' | 'auth_query' | 'signing_secret' => f !== 'auth_body',
            ),
            secret_hint: secretHint(g.detected.token || g.detected.password || g.detected.signingSecret),
            automations: [...g.automations.values()].map((a) => ({
                id: a.id,
                name: a.name,
                list_slug: a.listSlug,
                actions: a.actions,
            })),
        }));
    }

    async convertInline(
        tenantId: number,
        userId: number,
        role: Role,
        input: ConvertInlineSecretsInput,
    ): Promise<ConvertInlineSecretsResult> {
        // Se re-escanea del lado del servidor: el cliente elige QUÉ convertir,
        // nunca aporta el contenido de la credencial.
        const groups = await this.inlineGroups(tenantId);
        const result: ConvertInlineSecretsResult = {
            created: [],
            actions_rewritten: 0,
            automations_updated: 0,
            warnings: [],
        };

        for (const item of input.items) {
            const group = groups.get(item.host);
            if (!group) {
                result.warnings.push(`Ya no hay secretos escritos para «${item.host}»: se omitió.`);
                continue;
            }
            await this.assertMayUseVisibility(tenantId, role, item.visibility);
            const detected = group.detected;
            const secrets = this.encryptAll(
                {},
                {
                    token: detected.token,
                    username: detected.username,
                    password: detected.password,
                    signing_secret: detected.signingSecret,
                },
            );

            await this.tenantDb.withTenant(tenantId, async (tx) => {
                const [created] = await tx
                    .insert(connections)
                    .values({
                        tenantId,
                        provider: 'http',
                        name: item.name,
                        baseUrl: group.baseUrl,
                        authType: detected.authType,
                        config: { auth_key: detected.authKey, headers: [], query_params: [] },
                        secrets,
                        visibility: item.visibility,
                        ownerUserId: userId,
                        createdBy: userId,
                    })
                    .returning({ id: connections.id });
                const connectionId = created!.id;

                let rewritten = 0;
                let touchedAutomations = 0;
                for (const auto of group.automations.values()) {
                    // `auto.actions` es el CONTADOR de acciones del grupo; el
                    // árbol real es `actionsJson`. Se clona antes de tocarlo
                    // para no mutar lo que ya leímos.
                    const actions = JSON.parse(JSON.stringify(auto.actionsJson)) as unknown;
                    let changed = 0;
                    walkActions(actions, (action) => {
                        if (action.type !== 'call_webhook') return;
                        const cfg = (action.config ?? {}) as Record<string, unknown>;
                        if (hostOf(cfg.url) !== group.host) return;
                        const found = detectInlineCredential(cfg);
                        if (!found || credentialFingerprint(found) !== group.fingerprint) return;
                        action.config = rewriteActionConfig(cfg, connectionId, found);
                        changed += 1;
                    });
                    if (changed === 0) continue;
                    await tx
                        .update(automations)
                        .set({ actions: actions as never, updatedAt: new Date() })
                        .where(and(eq(automations.tenantId, tenantId), eq(automations.id, auto.id)));
                    rewritten += changed;
                    touchedAutomations += 1;
                }

                await this.audit.logInTx(tx, {
                    tenantId,
                    userId,
                    action: 'connection.convert',
                    targetType: 'connection',
                    targetId: connectionId,
                    targetLabel: item.name,
                    meta: { host: group.host, actions: rewritten, automations: touchedAutomations },
                });

                result.created.push({ connection_id: connectionId, name: item.name, host: group.host });
                result.actions_rewritten += rewritten;
                result.automations_updated += touchedAutomations;
            }).catch((err: unknown) => {
                throw this.mapDuplicate(err, item.name);
            });
        }
        return result;
    }

    // ── Internos ─────────────────────────────────────────────────────────

    private async inlineGroups(tenantId: number): Promise<Map<string, InlineGroup>> {
        const rows = await this.automationRows(tenantId);
        const groups = new Map<string, InlineGroup>();
        const byHost = new Map<string, number>();
        for (const row of rows) {
            walkActions(row.actions, (action) => {
                if (action.type !== 'call_webhook') return;
                const cfg = (action.config ?? {}) as Record<string, unknown>;
                // Ya convertida: no vuelve a ofrecerse.
                if (cfg.connection_id) return;
                const host = hostOf(cfg.url);
                if (host === null) return;
                const detected = detectInlineCredential(cfg);
                if (!detected) return;
                const fingerprint = credentialFingerprint(detected);
                let key: string | undefined;
                for (const [k, g] of groups) {
                    if (g.host === host && g.fingerprint === fingerprint) key = k;
                }
                if (key === undefined) {
                    const seen = (byHost.get(host) ?? 0) + 1;
                    byHost.set(host, seen);
                    // Mismo host con credenciales distintas: claves distintas.
                    key = seen === 1 ? host : `${host}#${seen}`;
                    groups.set(key, {
                        key,
                        host,
                        fingerprint,
                        detected,
                        baseUrl: originOf(cfg.url),
                        suggestedName: seen === 1 ? host : `${host} (${seen})`,
                        automations: new Map(),
                    });
                }
                const group = groups.get(key)!;
                const existing = group.automations.get(row.id);
                if (existing) {
                    existing.actions += 1;
                } else {
                    group.automations.set(row.id, {
                        id: row.id,
                        name: row.name,
                        listSlug: row.listSlug,
                        actions: 1,
                        actionsJson: row.actions,
                    });
                }
            });
        }
        return groups;
    }

    private async automationRows(tenantId: number): Promise<AutomationRow[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    id: automations.id,
                    name: automations.name,
                    actions: automations.actions,
                    listId: automations.listId,
                    listSlug: lists.slug,
                    listName: lists.name,
                })
                .from(automations)
                .innerJoin(lists, eq(lists.id, automations.listId))
                .where(eq(automations.tenantId, tenantId)),
        );
        return rows.map((r) => ({
            id: r.id,
            name: r.name,
            actions: r.actions as unknown,
            listId: r.listId,
            listSlug: r.listSlug,
            listName: r.listName,
        }));
    }

    private async row(tenantId: number, id: number): Promise<ConnectionRow | null> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select(COLUMNS)
                .from(connections)
                .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id)))
                .limit(1),
        );
        return (row as ConnectionRow | undefined) ?? null;
    }

    private async requireEditable(
        tenantId: number,
        userId: number,
        role: Role,
        id: number,
    ): Promise<ConnectionRow> {
        const row = await this.row(tenantId, id);
        if (!row || !this.canSee(row, userId)) {
            throw new NotFoundException({
                code: 'connection_not_found',
                message: 'Conexión no encontrada',
                data: { status: 404 },
            });
        }
        if (!this.canEdit(row, userId, role)) {
            throw new ForbiddenException({
                code: 'connection_forbidden',
                message: 'Sólo un administrador de la empresa puede editar las conexiones del equipo',
                data: { status: 403 },
            });
        }
        return row;
    }

    private canSee(row: ConnectionRow, userId: number): boolean {
        return row.visibility !== 'private' || row.ownerUserId === userId;
    }

    /** El admin manda sobre las del equipo; una privada es de su dueño. */
    private canEdit(row: ConnectionRow, userId: number, role: Role): boolean {
        if (row.visibility === 'private') return row.ownerUserId === userId;
        return role === 'admin';
    }

    private async assertMayUseVisibility(
        tenantId: number,
        role: Role,
        visibility: ConnectorVisibility,
    ): Promise<void> {
        if (visibility === 'workspace') {
            if (role !== 'admin') {
                throw new ForbiddenException({
                    code: 'connection_admin_only',
                    message:
                        'Sólo un administrador de la empresa puede crear conexiones del equipo. Pídele que la cree, o usa una conexión privada si están habilitadas.',
                    data: { status: 403 },
                });
            }
            return;
        }
        const settings = await this.settings(tenantId);
        if (!settings.allow_private && role !== 'admin') {
            throw new ForbiddenException({
                code: 'private_connections_disabled',
                message:
                    'Las conexiones privadas están deshabilitadas en este workspace. El admin puede habilitarlas en Ajustes → Integraciones.',
                data: { status: 403 },
            });
        }
    }

    /** Cifra lo que venga con valor; cadena vacía o ausente CONSERVA. */
    private encryptAll(
        previous: Record<string, string>,
        input: {
            token?: string | null;
            username?: string | null;
            password?: string | null;
            signing_secret?: string | null;
            client_secret?: string | null;
        },
    ): Record<string, string> {
        const out = { ...previous };
        for (const key of ['token', 'username', 'password', 'signing_secret', 'client_secret'] as const) {
            const value = input[key];
            if (value === undefined) continue;
            if (value === null) {
                delete out[key];
                continue;
            }
            if (value === '') continue;
            out[key] = encryptSecret(value, this.env.SECRETS_KEY);
        }
        return out;
    }

    private touchesSecret(patch: UpdateConnectionInput): boolean {
        return (['token', 'username', 'password', 'signing_secret', 'client_secret'] as const).some(
            (k) => typeof patch[k] === 'string' && patch[k] !== '',
        );
    }

    /** `null` = hay secretos guardados pero no se pueden descifrar. */
    private readSecrets(row: ConnectionRow): ConnectionSecrets | null {
        try {
            const out: ConnectionSecrets = {};
            for (const key of [
                'token',
                'username',
                'password',
                'signing_secret',
                'access_token',
                'refresh_token',
                'client_secret',
            ] as const) {
                const raw = row.secrets[key];
                if (typeof raw !== 'string' || raw === '') continue;
                // Sin clave, `decryptSecret` devuelve el texto cifrado TAL CUAL
                // y mandaríamos esa basura como credencial. Eso es el fallo
                // silencioso que v0.1.113 cerró para el SMTP: aquí se reporta.
                if (isEncrypted(raw) && !this.env.SECRETS_KEY) return null;
                out[key] = decryptSecret(raw, this.env.SECRETS_KEY);
            }
            return out;
        } catch {
            this.logger.error(`Conexión ${row.id} con secretos ilegibles (cambió SECRETS_KEY)`);
            return null;
        }
    }

    private async ownerNames(ids: (number | null)[]): Promise<Map<number, string>> {
        const wanted = [...new Set(ids.filter((id): id is number => id !== null))];
        if (wanted.length === 0) return new Map();
        const rows = await this.db.select({ id: users.id, name: users.name }).from(users);
        return new Map(rows.filter((r) => wanted.includes(r.id)).map((r) => [r.id, r.name ?? '']));
    }

    /**
     * v0.1.333 (ADR-S83) — antes de mandar a la persona a la pantalla
     * «Autorizar aplicación» de WordPress se comprueba que, al volver, va a
     * poder guardar la conexión (si no, autorizaría para nada).
     */
    async assertCanConnectKey(
        tenantId: number,
        userId: number,
        role: Role,
        key: IntegrationKey,
        visibility: ConnectorVisibility,
        connectionId: number | null,
    ): Promise<void> {
        if (connectionId === null) {
            await this.assertMayUseVisibility(tenantId, role, visibility);
            return;
        }
        const row = await this.requireEditable(tenantId, userId, role, connectionId);
        if (row.provider !== key) {
            throw new BadRequestException({ code: 'integration_mismatch', message: 'Esa conexión es de otra app.', data: { status: 400 } });
        }
    }

    /**
     * v0.1.333 — lo que supo la sincronización de un sitio sobre la conexión
     * (la contraseña de aplicación revocada, el sitio caído): así la fila de
     * Integraciones dice «hay que reconectar» sin esperar a que alguien pruebe.
     */
    async markCheck(tenantId: number, id: number, ok: boolean, error: string | null): Promise<void> {
        await this.recordCheck(tenantId, id, ok, error);
    }

    private async recordCheck(
        tenantId: number,
        id: number | null,
        ok: boolean,
        error: string | null,
    ): Promise<void> {
        if (id === null) return;
        if (ok) this.incidents?.resolve(tenantId, `connection:${id}`);
        await this.tenantDb
            .withTenant(tenantId, (tx) =>
                tx
                    .update(connections)
                    .set({ lastCheckAt: new Date(), lastCheckOk: ok, lastCheckError: error })
                    .where(and(eq(connections.tenantId, tenantId), eq(connections.id, id))),
            )
            .catch(() => undefined);
    }

    private mapDuplicate(err: unknown, name: string): unknown {
        // drizzle envuelve el error de Postgres: el nombre del índice viaja en
        // la cadena de `cause` (v0.1.390: renombrar a un nombre ocupado daba 500).
        let dup = false;
        let cur: unknown = err;
        for (let i = 0; i < 5 && cur && typeof cur === 'object'; i++) {
            const c = cur as { message?: unknown; constraint?: unknown; cause?: unknown };
            if (c.constraint === 'connections_tenant_name_ux' || (typeof c.message === 'string' && c.message.includes('connections_tenant_name_ux'))) dup = true;
            cur = c.cause;
        }
        if (dup) {
            return new BadRequestException({
                code: 'connection_name_taken',
                message: `Ya existe una conexión llamada «${name}».`,
                data: { status: 400 },
            });
        }
        return err;
    }

    /**
     * Estado de la autorización para la UI. `null` si la conexión no usa
     * OAuth2 — así el panel no tiene que adivinar si la tarjeta aplica.
     */
    private oauthStatus(row: ConnectionRow, secrets: ConnectionSecrets | null): OAuthStatus | null {
        if (row.authType !== 'oauth2') return null;
        const state = readOAuthState(row.config.oauth_state);
        const connected = typeof row.secrets.access_token === 'string';
        return {
            connected,
            expires_at: state.expiresAt !== null ? new Date(state.expiresAt).toISOString() : null,
            // Sin refresh token la conexión deja de funcionar cuando vence, y
            // eso hay que DECIRLO al autorizar, no descubrirlo a la hora.
            has_refresh: typeof row.secrets.refresh_token === 'string',
            granted_scopes: state.scope,
            last_error:
                secrets === null ? new ConnectionUnusableError(row.name).message : state.error,
        };
    }

    private toDto(
        row: ConnectionRow,
        extra: { usage: number; ownerName: string | null; canEdit: boolean },
    ): Connection {
        const secrets = this.readSecrets(row);
        const hasAny = Object.keys(row.secrets).length > 0;
        const state = !hasAny ? 'none' : secrets === null ? 'unreadable' : 'ok';
        // En OAuth2 el secreto que la persona pegó es el de la APP registrada;
        // el token del proveedor no es suyo y no se le muestra ni enmascarado.
        const primary =
            row.authType === 'oauth2'
                ? (secrets?.client_secret ?? '')
                : (secrets?.token ?? secrets?.password ?? '');
        const def = integrationDef(row.provider);
        const account = row.config.account_label;
        return {
            id: row.id,
            provider: row.provider,
            integration_key: def ? def.key : null,
            account_label: typeof account === 'string' && account !== '' ? account : null,
            name: row.name,
            custom_name: row.config.custom_name === true,
            base_url: row.baseUrl,
            auth_type: row.authType as ConnectorAuthType,
            auth_key: String(row.config.auth_key ?? ''),
            headers: readConfigPairs(row.config.headers) as ConnectorPair[],
            query_params: readConfigPairs(row.config.query_params) as ConnectorPair[],
            // Las apps de la galería traen sus acciones del catálogo. El
            // calendario de «Mi calendario» (v0.1.350) existe sólo para la
            // agenda: no ofrece acciones de automatización.
            actions: row.config.purpose === 'agenda' ? [] : def ? [...def.actions] : readConnectorActions(row.config.actions),
            oauth: readOAuthConfig(row.config.oauth),
            oauth_status: this.oauthStatus(row, secrets),
            oauth_redirect_uri: this.oauthRedirectUri(),
            visibility: row.visibility as ConnectorVisibility,
            owner_user_id: row.ownerUserId,
            owner_name: extra.ownerName,
            secret_hint: state === 'ok' ? secretHint(primary) : null,
            secret_state: state,
            has_signing_secret: typeof row.secrets.signing_secret === 'string',
            last_check_at: row.lastCheckAt ? row.lastCheckAt.toISOString() : null,
            last_check_ok: row.lastCheckOk,
            last_check_error: row.lastCheckError,
            usage_count: extra.usage,
            purpose: row.config.purpose === 'agenda' ? 'agenda' : null,
            can_edit: extra.canEdit,
            created_at: row.createdAt.toISOString(),
            updated_at: row.updatedAt.toISOString(),
        };
    }
}

/** El campo secreto principal de una app por clave (va a `secrets.token`). */
function secretField(def: IntegrationDef): { key: string; label: string } | null {
    if (def.auth.kind !== 'key') return null;
    return def.auth.fields.find((f) => f.secret && f.secret_slot !== 'signing_secret') ?? null;
}

/**
 * El segundo secreto (v0.1.251): el que va a `secrets.signing_secret` —el
 * secreto de eventos de Wompi—. La mayoría de las apps no lo tiene.
 */
function signingField(def: IntegrationDef): { key: string; label: string } | null {
    if (def.auth.kind !== 'key') return null;
    return def.auth.fields.find((f) => f.secret && f.secret_slot === 'signing_secret') ?? null;
}

/** Acciones que referencian una conexión por id. */
function usesConnection(type: unknown): boolean {
    return type === 'call_webhook' || type === 'connector_action';
}

/**
 * La conexión que usa una acción (o null). v0.1.448: «Pedir firma de un
 * documento» con el código por SMS o WhatsApp también la usa
 * (`verify_connection_id`): borrarla dejaría la automatización sin código.
 */
export function connectionIdOfAction(action: { type?: unknown; config?: unknown }): number | null {
    const cfg = (action.config ?? {}) as Record<string, unknown>;
    let raw: unknown = null;
    if (usesConnection(action.type)) raw = cfg.connection_id;
    else if (action.type === 'request_signature' && (cfg.verify === 'sms' || cfg.verify === 'whatsapp')) raw = cfg.verify_connection_id;
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
}

interface AutomationRow {
    id: number;
    name: string;
    actions: unknown;
    listId: number;
    listSlug: string;
    listName: string;
}

interface InlineGroup {
    key: string;
    host: string;
    fingerprint: string;
    detected: DetectedCredential;
    baseUrl: string;
    suggestedName: string;
    automations: Map<number, { id: number; name: string; listSlug: string; actions: number; actionsJson: unknown }>;
}

/**
 * v0.1.384 — En la pantalla de Google cada permiso es una casilla y se puede
 * conectar destildando el que hace falta. Devuelve el motivo, en palabras, o
 * `null` si Google concedió todo (o no dijo qué concedió).
 */
export function googlePartialGrant(requested: string, granted: string | null | undefined, appName: string): string | null {
    const missing = googleGrantMissing(requested, granted ?? '');
    if (missing.length === 0) return null;
    const labels = googleScopeLabels(missing).map((l) => `«${l.toLowerCase()}»`).join(' y ');
    return `Google conectó la cuenta, pero sin el permiso de ${labels}, y sin eso ${appName} no puede funcionar. Vuelve a tocar «Conectar» y, en la pantalla de Google, deja marcadas todas las casillas.`;
}

const AGENDA_CONNECTION_ERROR =
    'Esa conexión es el calendario personal de alguien del equipo (agenda de citas): no se usa en automatizaciones. Conecta el calendario en Ajustes → Integraciones.';

/** Esquema + host + puerto de una dirección http(s), o null si no lo es. */
function originOrNull(url: string): string | null {
    try {
        const u = new URL(url.trim());
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin.toLowerCase() : null;
    } catch {
        return null;
    }
}
