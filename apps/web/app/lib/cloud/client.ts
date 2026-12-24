import {
    installZodEs,
    zodErrorMap,
    zodErrorSummary,
    type PressButtonResult,
    updateDataConsentSchema,
    type DataConsentRecordDto,
    type DataConsentRecordsPage,
    type DataConsentState,
    type DataConsentVersionDto,
    type ListDataConsentsQuery,
    type PortalConsentDto,
    type RecordDataConsentDto,
    type UpdateDataConsentInput,
    captchaKeysInputSchema,
    captchaKeysStatusSchema,
    portalAuthSettingsSchema,
    portalLoginOptionsSchema,
    portalPayResultSchema,
    type CaptchaKeysInput,
    type CaptchaKeysStatus,
    type PortalAuthSettings,
    type PortalLoginOptions,
    type PortalPayResult,
    connectionSchema,
    connectionTestResultSchema,
    connectionUsageSchema,
    oauthStartResultSchema,
    integrationsOverviewSchema,
    platformIntegrationAppSchema,
    platformIntegrationsSchema,
    platformIntegrationCatalogItemSchema,
    platformLegalViewSchema,
    verifyIntegrationResultSchema,
    storeSyncStatusSchema,
    siteSyncStatusSchema,
    siteDiscoverySchema,
    siteKitResultSchema,
    startWordpressConnectResultSchema,
    type StoreSyncStatus,
    type CreateSqlSyncInput,
    type CreateSheetSyncInput,
    type SheetPreviewInput,
    type SheetPreviewResult,
    type SheetSync,
    type SheetSyncDryRun,
    type UpdateSheetSyncInput,
    type CollectionConnection,
    type UpdateWhatsappConfigInput,
    type SmsBatchStatus,
    type SmsBulkInput,
    type SmsBulkPreview,
    type SmsBulkResult,
    type SmsConnectionDetail,
    type SmsConnectionSummary,
    type SmsListColumns,
    type SmsListFields,
    type SmsRecordInfo,
    type RecordQrInfo,
    type RecordLabelsInput,
    type SmsSendInput,
    type SmsSendResult,
    type SmsTestSendInput,
    type WhatsappConnectionDetail,
    type WhatsappListColumns,
    type WhatsappListFields,
    type WhatsappRecordInfo,
    type WhatsappSendInput,
    type WhatsappSendResult,
    type WhatsappProvider,
    type WhatsappTemplate,
    type WhatsappTestSendInput,
    type WhatsAbilitiesResult,
    type WhatsActionTestInput,
    type WhatsActionTestResult,
    type WhatsLookupKind,
    type WhatsLookupResult,
    type CollectionConnectionDetail,
    type CollectionFields,
    type SetCollectionFieldsInput,
    type CreatePaymentLinkInput,
    type PaymentLink,
    type SubscriptionPlan,
    type CreateSubscriptionPlanInput,
    type UpdateSubscriptionPlanInput,
    type SubscriptionsOverview,
    type SubscriptionImportInput,
    type SubscriptionImportPreview,
    type SubscriptionImportStatus,
    type RecordSubscriptions,
    type CreateSubscriptionInput,
    type Subscription,
    type SubscriptionFields,
    type SubscriptionChargeLogStatus,
    type SetSubscriptionChargeLogInput,
    type SetSubscriptionFieldsInput,
    type RecordPayments,
    type SqlPreviewInput,
    type SqlPreviewResult,
    type SqlSync,
    type ConnectionSwapPreview,
    type ConnectionSwapResult,
    type SqlSyncDryRun,
    type UpdateSqlSyncInput,
    type SetupStoreSyncInput,
    type AddSiteObjectsInput,
    type SetupSiteSyncInput,
    type SiteColumnChangeInput,
    type SiteDiscovery,
    type ApplySiteKitInput,
    type SiteKitResult,
    type SiteSyncStatus,
    type StartWordpressConnectInput,
    type StartWordpressConnectResult,
    type UpdateSiteSyncInput,
    type UpdateStoreSyncInput,
    type MapStoreMetaInput,
    type UnmapStoreMetaInput,
    type AuthorizeIntegrationInput,
    type ConnectIntegrationKeyInput,
    type IntegrationKey,
    type IntegrationProvider,
    type IntegrationsOverview,
    type PlatformIntegrationApp,
    type PlatformIntegrations,
    type PlatformLegalView,
    type UpdatePlatformLegalInput,
    type UpdatePlatformIntegrationAppInput,
    type PlatformIntegrationCatalogItem,
    type UpdateIntegrationCatalogInput,
    type IntegrationKey as CatalogIntegrationKey,
    type VerifyIntegrationInput,
    type VerifyIntegrationResult,
    connectorSettingsViewSchema,
    convertInlineSecretsResultSchema,
    inlineSecretCandidateSchema,
    type Connection,
    type ConnectionDraftTestInput,
    type ConnectionTestResult,
    type ConnectionUsage,
    type ConnectorSettings,
    type ConnectorSettingsView,
    type ConvertInlineSecretsInput,
    type ConvertInlineSecretsResult,
    type CreateConnectionInput,
    type InlineSecretCandidate,
    type OAuthStartResult,
    type UpdateConnectionInput,
    accountExportSchema,
    activeSessionsResponseSchema,
    aiApplyResultSchema,
    aiChatEventSchema,
    aiConversationSchema,
    aiConversationListSchema,
    aiStatusSchema,
    aiModelCatalogSchema,
    type AiModelCatalog,
    createPersonalTokenSchema,
    createdPersonalTokenSchema,
    oauthApproveInputSchema,
    oauthAuthorizationRequestSchema,
    oauthDecisionSchema,
    personalTokenSchema,
    platformAiSettingsSchema,
    tenantAiSettingsSchema,
    updatePlatformAiSettingsSchema,
    updateTenantAiSettingsSchema,
    type AiApplyResult,
    type AiChatEvent,
    type AiChatRequest,
    type AiConversation,
    type AiConversationList,
    type AiStatus,
    type CreatePersonalTokenInput,
    type CreatedPersonalToken,
    type CreateWebhookSubscriptionInput,
    type CreatedWebhookSubscriptionDto,
    type UpdateWebhookSubscriptionInput,
    type WebhookDeliveryDto,
    type WebhookSubscriptionDto,
    type WebhookTestResultDto,
    type OauthApproveInput,
    type OauthAuthorizationRequest,
    type OauthDecision,
    type PersonalToken,
    type PlatformAiSettings,
    type TenantAiSettings,
    type UpdatePlatformAiSettingsInput,
    type UpdateTenantAiSettingsInput,
    auditFeedSchema,
    backupCodesSchema,
    changePasswordSchema,
    changePasswordResultSchema,
    confirmPasswordSchema,
    deleteAccountSchema,
    disableTwoFactorSchema,
    enableTwoFactorSchema,
    loginResponseSchema,
    totpSetupSchema,
    verifyTwoFactorSchema,
    type AccountExportDto,
    type ActiveSessionsResponse,
    type AuditFeed,
    type BackupCodes,
    type ChangePasswordInput,
    type LoginResponse,
    type TotpSetup,
    type VerifyTwoFactorInput,
    activitySchema,
    aggregateResultSchema,
    apiErrorSchema,
    authSessionSchema,
    automationSchema,
    automationRunSchema,
    billingSummarySchema,
    bootstrapSchema,
    brandingResponseSchema,
    commentSchema,
    consumeMagicLinkSchema,
    createAutomationSchema,
    createCommentSchema,
    createFieldSchema,
    createListSchema,
    createRecordSchema,
    createViewSchema,
    customDomainInputSchema,
    domainDnsReportSchema,
    type DomainKind,
    domainVerifyResultSchema,
    exportBundleSchema,
    fieldSchema,
    importResultSchema,
    importRowsSchema,
    issueMagicLinkSchema,
    listSchema,
    loginInputSchema,
    addMemberResultSchema,
    addMemberSchema,
    checkoutResultSchema,
    createCheckoutSchema,
    platformPaymentRowSchema,
    platformPaymentsViewSchema,
    platformReconcileStatusSchema,
    subscriptionInfoSchema,
    updatePlatformPaymentsSchema,
    type PlatformPaymentRow,
    type PlatformPaymentsView,
    type PlatformReconcileStatus,
    type SubscriptionInfo,
    type UpdatePlatformPaymentsInput,
    magicLinkResultSchema,
    paginated,
    paymentConfigSchema,
    portalAccessCheckSchema,
    portalAccessListSchema,
    portalAccountsSchema,
    portalBootSchema,
    portalEmailLinkResultSchema,
    portalSwitchResultSchema,
    portalRequestAccessSchema,
    portalRelatedOptionsSchema,
    publicBootSchema,
    recordSchema,
    tenantDomainSchema,
    updateMemberRoleSchema,
    updateStatusSchema,
    backupsStatusSchema,
    backupDriveStatusSchema,
    transferDriveStatusSchema,
    recoveryStatusSchema,
    driveConnectPollSchema,
    remoteBackupSchema,
    updateBackupDriveSchema,
    backupsSettingsSchema,
    updateBackupsSettingsSchema,
    exportTenantResultSchema,
    importTenantResultSchema,
    tenantTransferStatusSchema,
    workspaceMemberSchema,
    registerInputSchema,
    registerOptionsSchema,
    slugCheckResultSchema,
    smtpConfigSchema,
    smtpConfigPublicSchema,
    tenantMailStatusSchema,
    tenantStorageStatusSchema,
    moveTenantFilesResultSchema,
    platformDiagnosticsSchema,
    diskUsageSchema,
    diskCleanupResultSchema,
    walReleaseResultSchema,
    guardianStatusSchema,
    platformAlertsSchema,
    monitoringStatusSchema,
    type GuardianStatus,
    type PlatformAlerts,
    type MonitoringStatus,
    type UpdateMonitoringInput,
    type DiskUsage,
    type DiskCleanupResult,
    type WalReleaseResult,
    platformDomainSchema,
    platformDomainsSchema,
    smtpDiagnoseInputSchema,
    smtpDiagnosticSchema,
    smtpDnsReportSchema,
    updateAutomationSchema,
    updateBrandingSchema,
    tenantFormatSchema,
    updateTenantFormatSchema,
    updateCommentSchema,
    updateFieldSchema,
    updateListSchema,
    updateRecordSchema,
    updateViewSchema,
    viewSchema,
    type ActivityDto,
    type AggregateRequest,
    type AggregateResult,
    type AuthSession,
    type Automation,
    type AutomationRun,
    type BillingSummary,
    type Bootstrap,
    type BrandingResponse,
    type TenantFormat,
    type UpdateTenantFormatInput,
    type CompanyHolidaysResponse,
    type CompanyHoursResponse,
    type UpdateCompanyHoursInput,
    companyModulesSchema,
    type CompanyModulesResponse,
    type ThemeMode,
    type UpdateCompanyModulesInput,
    type CommentDto,
    type CreateAutomationInput,
    type CreateCommentInput,
    type CreateFieldInput,
    type CreateListInput,
    type CreateRecordInput,
    type CreateViewInput,
    type CustomDomainInput,
    type DomainDnsReport,
    type DomainVerifyResult,
    type ExportBundle,
    type Field,
    type ImportResult,
    type ImportRowsInput,
    type IssueMagicLinkInput,
    type List,
    type ListRecordsQuery,
    type LoginInput,
    type AddMemberInput,
    type AddMemberResult,
    type CheckoutResult,
    type CreateCheckoutInput,
    type MagicLinkResult,
    type PaymentConfig,
    type PortalAccessCheck,
    type PortalAccessList,
    type PortalAccounts,
    type PortalBoot,
    type PortalEmailLinkResult,
    type PortalSwitchResult,
    type PortalRelatedOptions,
    type PublicBoot,
    type PlatformDomainKind,
    type RecordDto,
    type TenantDomain,
    type UpdateMemberRoleInput,
    type UpdateStatus,
    type BackupsStatus,
    type BackupDriveStatus,
    type TransferDriveStatus,
    type RecoveryStatus,
    type RecoveryFreshInput,
    type RecoveryRestoreInput,
    type DriveConnectPoll,
    type RemoteBackup,
    type UpdateBackupDriveInput,
    type ExportTenantInput,
    type ExportTenantResult,
    type ImportTenantBody,
    type ImportTenantResult,
    type TenantTransferStatus,
    type BackupsSettings,
    type UpdateBackupsSettingsInput,
    type WorkspaceMember,
    type RegisterInput,
    type RegisterOptions,
    type ChangePasswordResult,
    type SlugCheckQuery,
    type SlugCheckResult,
    type SmtpConfig,
    type SmtpConfigPublic,
    type TenantMailStatus,
    type TenantStorageStatus,
    type MoveTenantFilesResult,
    type PlatformDiagnostics,
    type PlatformDomain,
    type PlatformDomains,
    type PlatformNetworkView,
    type PlatformRetentionStatus,
    type UpdatePlatformRetentionInput,
    type NetworkCheckResult,
    type UpdatePlatformNetworkInput,
    type SmtpDiagnoseInput,
    type SmtpDiagnostic,
    type SmtpDnsReport,
    type UpdateAutomationInput,
    type UpdateBrandingInput,
    type UpdateCommentInput,
    type UpdateFieldInput,
    type UpdateListInput,
    type UpdateRecordInput,
    type UpdateViewInput,
    type View,
} from '@imagina-base/shared';
import { z } from 'zod';
import { appFetch, failureText, readJson } from '@/lib/http';
import { createSseParser } from '@/lib/sse';

/**
 * Cliente del API de Imagina Base (reemplaza al transporte wp-json/nonce del
 * fork — HANDOFF §5 / STANDALONE §6). Auth por cookie de sesión httpOnly +
 * header `X-Tenant-Id`. Tipado y VALIDADO con los MISMOS schemas Zod que usa
 * el backend (`@imagina-base/shared`): un shape, una definición, cero drift.
 */

/** Error tipado con el shape del contrato: `{ code, message, data:{status,errors} }`. */
/** v0.1.389 — un número de WhatsApp que la empresa puede usar (oficial o Imagina WAS). */
export interface WhatsappConnectionSummary {
    id: number;
    name: string;
    provider: WhatsappProvider;
    display_phone: string | null;
    templates: WhatsappTemplate[];
}

export class CloudApiError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly code: string,
        readonly errors: Record<string, string> = {},
    ) {
        super(message);
        this.name = 'CloudApiError';
    }
}

installZodEs();

/**
 * v0.1.525 — Revisa lo que se va a enviar con el mismo esquema del servidor y,
 * si algo no va, lo dice como lo diría el servidor. Antes lanzaba el error
 * crudo de Zod: «Crea tu cuenta» respondía «Error inesperado» con una
 * contraseña corta y Miembros mostraba el JSON en inglés.
 */
function valid<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
    const r = schema.safeParse(input);
    if (r.success) return r.data as z.output<S>;
    throw new CloudApiError(zodErrorSummary(r.error), 400, 'validation_failed', zodErrorMap(r.error));
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface CloudClientOptions {
    /** Base del API. Default `/api/v1`; en dev apunta al backend con VITE_API_URL. */
    baseUrl?: string;
    /** Tenant activo (workspace). Se envía como header `X-Tenant-Id`. */
    getTenantId?: () => number | string | null;
    /** v0.1.241 — headers extra por request (el portal manda la cuenta elegida). */
    getExtraHeaders?: () => Record<string, string>;
}

function readEnvBaseUrl(): string {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_API_URL?.replace(/\/$/, '') ?? '/api/v1';
}

export class CloudClient {
    private readonly baseUrl: string;
    private readonly getTenantId: () => number | string | null;
    private readonly getExtraHeaders: () => Record<string, string>;

    constructor(options: CloudClientOptions = {}) {
        this.baseUrl = (options.baseUrl ?? readEnvBaseUrl()).replace(/\/$/, '');
        this.getTenantId = options.getTenantId ?? (() => null);
        this.getExtraHeaders = options.getExtraHeaders ?? (() => ({}));
    }

    // --- auth ---
    /** SEC-46 — registro abierto, sello anti-robots y captcha de la plataforma. */
    registerOptions(): Promise<RegisterOptions> {
        return this.request('GET', '/auth/register/options', { schema: registerOptionsSchema });
    }
    /** La página del captcha del alta (va en un iframe; habla por postMessage). */
    registerCaptchaUrl(): string {
        return `${this.baseUrl}/auth/register/captcha`;
    }
    register(input: RegisterInput): Promise<AuthSession> {
        return this.request('POST', '/auth/register', {
            body: valid(registerInputSchema, input),
            schema: authSessionSchema,
        });
    }
    /**
     * Devuelve la sesión O el desafío del segundo factor (v0.1.120): con 2FA
     * activo la contraseña sola no abre sesión.
     */
    login(input: LoginInput): Promise<LoginResponse> {
        return this.request('POST', '/auth/login', {
            body: valid(loginInputSchema, input),
            schema: loginResponseSchema,
        });
    }
    /** Segundo paso del login: código de la app o de respaldo. */
    loginTwoFactor(input: VerifyTwoFactorInput): Promise<AuthSession> {
        return this.request('POST', '/auth/login/2fa', {
            body: valid(verifyTwoFactorSchema, input),
            schema: authSessionSchema,
        });
    }
    logout(): Promise<void> {
        return this.request('POST', '/auth/logout', {});
    }
    // --- verificación de email del alta (v0.1.118) ---
    verifyEmail(token: string): Promise<void> {
        return this.request('POST', '/auth/verify-email', { body: { token } });
    }
    resendEmailVerification(): Promise<void> {
        return this.request('POST', '/auth/verify-email/resend', {});
    }

    // --- seguridad de la cuenta (v0.1.116) ---
    changePassword(input: ChangePasswordInput): Promise<ChangePasswordResult> {
        return this.request('POST', '/auth/change-password', {
            body: valid(changePasswordSchema, input),
            schema: changePasswordResultSchema,
        });
    }
    activeSessions(): Promise<ActiveSessionsResponse> {
        return this.request('GET', '/auth/sessions', { schema: activeSessionsResponseSchema });
    }
    revokeSession(id: string): Promise<void> {
        return this.request('DELETE', `/auth/sessions/${encodeURIComponent(id)}`, {});
    }
    /** SEC-46 — cerrar las demás sesiones pide la contraseña. */
    revokeOtherSessions(password: string): Promise<{ revoked_sessions: number }> {
        return this.request('DELETE', '/auth/sessions', {
            body: valid(confirmPasswordSchema, { password }),
            schema: z.object({ revoked_sessions: z.number() }),
        });
    }

    // --- datos personales (v0.1.121, GDPR) ---
    exportPersonalData(): Promise<AccountExportDto> {
        return this.request('GET', '/me/data-export', { schema: accountExportSchema });
    }
    deletionBlockers(): Promise<{ workspaces: Array<{ id: number; name: string }> }> {
        return this.request('GET', '/me/deletion-blockers', {
            schema: z.object({
                workspaces: z.array(z.object({ id: z.number(), name: z.string() })),
            }),
        });
    }
    deleteAccount(password: string): Promise<void> {
        return this.request('POST', '/me/delete-account', {
            body: valid(deleteAccountSchema, { password }),
        });
    }

    // --- verificación en dos pasos (v0.1.120) ---
    twoFactorStatus(): Promise<{ enabled: boolean; backup_codes_left: number }> {
        return this.request('GET', '/auth/2fa', {
            schema: z.object({ enabled: z.boolean(), backup_codes_left: z.number() }),
        });
    }
    /** SEC-46 — empezar el alta, activarla y pedir códigos nuevos piden la contraseña. */
    setupTwoFactor(password: string): Promise<TotpSetup> {
        return this.request('POST', '/auth/2fa/setup', {
            body: valid(confirmPasswordSchema, { password }),
            schema: totpSetupSchema,
        });
    }
    enableTwoFactor(code: string, password: string): Promise<BackupCodes> {
        return this.request('POST', '/auth/2fa/enable', {
            body: valid(enableTwoFactorSchema, { code, password }),
            schema: backupCodesSchema,
        });
    }
    regenerateBackupCodes(password: string): Promise<BackupCodes> {
        return this.request('POST', '/auth/2fa/backup-codes', {
            body: valid(confirmPasswordSchema, { password }),
            schema: backupCodesSchema,
        });
    }
    disableTwoFactor(password: string): Promise<void> {
        return this.request('POST', '/auth/2fa/disable', {
            body: valid(disableTwoFactorSchema, { password }),
        });
    }
    me(): Promise<AuthSession> {
        return this.request('GET', '/auth/me', { schema: authSessionSchema });
    }
    forgotPassword(email: string): Promise<void> {
        return this.request('POST', '/auth/forgot-password', { body: { email } });
    }
    resetPassword(token: string, password: string): Promise<void> {
        return this.request('POST', '/auth/reset-password', { body: { token, password } });
    }

    // --- bootstrap (primer paint, 1 round-trip) ---
    bootstrap(): Promise<Bootstrap> {
        return this.request('GET', '/bootstrap', { schema: bootstrapSchema });
    }

    // --- lists ---
    listLists(): Promise<List[]> {
        return this.unwrap(this.request('GET', '/lists', { schema: dataArray(listSchema) }));
    }
    getList(idOrSlug: string | number): Promise<List> {
        return this.request('GET', `/lists/${idOrSlug}`, { schema: listSchema });
    }
    createList(input: CreateListInput): Promise<List> {
        return this.request('POST', '/lists', { body: valid(createListSchema, input), schema: listSchema });
    }
    updateList(idOrSlug: string | number, patch: UpdateListInput): Promise<List> {
        return this.request('PATCH', `/lists/${idOrSlug}`, {
            body: valid(updateListSchema, patch),
            schema: listSchema,
        });
    }
    deleteList(idOrSlug: string | number): Promise<void> {
        return this.request('DELETE', `/lists/${idOrSlug}`, {});
    }

    // --- fields ---
    listFields(list: string | number): Promise<Field[]> {
        return this.unwrap(this.request('GET', `/lists/${list}/fields`, { schema: dataArray(fieldSchema) }));
    }
    createField(list: string | number, input: CreateFieldInput): Promise<Field> {
        return this.request('POST', `/lists/${list}/fields`, {
            body: valid(createFieldSchema, input),
            schema: fieldSchema,
        });
    }
    updateField(list: string | number, field: string | number, patch: UpdateFieldInput): Promise<Field> {
        return this.request('PATCH', `/lists/${list}/fields/${field}`, {
            body: valid(updateFieldSchema, patch),
            schema: fieldSchema,
        });
    }
    deleteField(list: string | number, field: string | number): Promise<void> {
        return this.request('DELETE', `/lists/${list}/fields/${field}`, {});
    }

    // --- records ---
    listRecords(
        list: string | number,
        query: Partial<ListRecordsQuery> = {},
    ): Promise<{ data: RecordDto[]; meta: { next_cursor: string | null } }> {
        const q: Record<string, unknown> = {};
        if (query.cursor !== undefined) q.cursor = query.cursor;
        if (query.limit !== undefined) q.limit = query.limit;
        if (query.sort_dir !== undefined) q.sort_dir = query.sort_dir;
        if (query.filter_tree !== undefined) q.filter = JSON.stringify(query.filter_tree);
        return this.request('GET', `/lists/${list}/records`, {
            query: q,
            schema: paginated(recordSchema),
        });
    }
    createRecord(list: string | number, input: CreateRecordInput): Promise<RecordDto> {
        return this.request('POST', `/lists/${list}/records`, {
            body: valid(createRecordSchema, input),
            schema: recordSchema,
        });
    }
    updateRecord(list: string | number, id: number, input: UpdateRecordInput): Promise<RecordDto> {
        return this.request('PATCH', `/lists/${list}/records/${id}`, {
            body: valid(updateRecordSchema, input),
            schema: recordSchema,
        });
    }
    deleteRecord(list: string | number, id: number): Promise<void> {
        return this.request('DELETE', `/lists/${list}/records/${id}`, {});
    }

    // --- views ---
    listViews(list: string | number): Promise<View[]> {
        return this.unwrap(this.request('GET', `/lists/${list}/views`, { schema: dataArray(viewSchema) }));
    }
    createView(list: string | number, input: CreateViewInput): Promise<View> {
        return this.request('POST', `/lists/${list}/views`, {
            body: valid(createViewSchema, input),
            schema: viewSchema,
        });
    }
    updateView(list: string | number, id: number, patch: UpdateViewInput): Promise<View> {
        return this.request('PATCH', `/lists/${list}/views/${id}`, {
            body: valid(updateViewSchema, patch),
            schema: viewSchema,
        });
    }
    deleteView(list: string | number, id: number): Promise<void> {
        return this.request('DELETE', `/lists/${list}/views/${id}`, {});
    }

    // --- slugs ---
    checkSlug(query: SlugCheckQuery): Promise<SlugCheckResult> {
        return this.request('GET', '/slugs/check', {
            query: { ...query },
            schema: slugCheckResultSchema,
        });
    }

    // --- comments ---
    listComments(list: string | number, recordId: number): Promise<CommentDto[]> {
        return this.unwrap(
            this.request('GET', `/lists/${list}/records/${recordId}/comments`, {
                schema: dataArray(commentSchema),
            }),
        );
    }
    createComment(list: string | number, recordId: number, input: CreateCommentInput): Promise<CommentDto> {
        return this.request('POST', `/lists/${list}/records/${recordId}/comments`, {
            body: valid(createCommentSchema, input),
            schema: commentSchema,
        });
    }
    updateComment(
        list: string | number,
        recordId: number,
        id: number,
        patch: UpdateCommentInput,
    ): Promise<CommentDto> {
        return this.request('PATCH', `/lists/${list}/records/${recordId}/comments/${id}`, {
            body: valid(updateCommentSchema, patch),
            schema: commentSchema,
        });
    }
    deleteComment(list: string | number, recordId: number, id: number): Promise<void> {
        return this.request('DELETE', `/lists/${list}/records/${recordId}/comments/${id}`, {});
    }

    // --- activity ---
    recordActivity(list: string | number, recordId: number): Promise<ActivityDto[]> {
        return this.request('GET', `/lists/${list}/records/${recordId}/activity`, {
            schema: paginated(activitySchema),
        }).then((r) => r.data);
    }

    // --- aggregate ---
    aggregate(list: string | number, req: AggregateRequest): Promise<AggregateResult> {
        return this.request('POST', `/lists/${list}/aggregate`, {
            body: req,
            schema: aggregateResultSchema,
        });
    }

    // --- automations ---
    listAutomations(list: string | number): Promise<Automation[]> {
        return this.unwrap(
            this.request('GET', `/lists/${list}/automations`, { schema: dataArray(automationSchema) }),
        );
    }
    createAutomation(list: string | number, input: CreateAutomationInput): Promise<Automation> {
        return this.request('POST', `/lists/${list}/automations`, {
            body: valid(createAutomationSchema, input),
            schema: automationSchema,
        });
    }
    updateAutomation(list: string | number, id: number, patch: UpdateAutomationInput): Promise<Automation> {
        return this.request('PATCH', `/lists/${list}/automations/${id}`, {
            body: valid(updateAutomationSchema, patch),
            schema: automationSchema,
        });
    }
    deleteAutomation(list: string | number, id: number): Promise<void> {
        return this.request('DELETE', `/lists/${list}/automations/${id}`, {});
    }
    automationRuns(id: number): Promise<AutomationRun[]> {
        return this.request('GET', `/automations/${id}/runs`, {
            schema: paginated(automationRunSchema),
        }).then((r) => r.data);
    }

    // --- members (panel admin) ---
    listMembers(): Promise<WorkspaceMember[]> {
        return this.unwrap(
            this.request('GET', '/workspaces/current/members', {
                schema: dataArray(workspaceMemberSchema),
            }),
        );
    }
    addMember(input: AddMemberInput): Promise<AddMemberResult> {
        return this.request('POST', '/workspaces/current/members', {
            body: valid(addMemberSchema, input),
            schema: addMemberResultSchema,
        });
    }
    updateMemberRole(userId: number, input: UpdateMemberRoleInput): Promise<WorkspaceMember> {
        return this.request('PATCH', `/workspaces/current/members/${userId}`, {
            body: valid(updateMemberRoleSchema, input),
            schema: workspaceMemberSchema,
        });
    }
    resendMemberInvite(userId: number): Promise<void> {
        return this.request('POST', `/workspaces/current/members/${userId}/resend-invite`, {}).then(() => undefined);
    }
    removeMember(userId: number): Promise<void> {
        return this.request('DELETE', `/workspaces/current/members/${userId}`, {});
    }

    // --- bitácora de acciones administrativas (v0.1.114) ---
    getAuditLog(limit = 50, cursor?: string): Promise<AuditFeed> {
        return this.request('GET', '/workspaces/current/audit', {
            query: { limit, ...(cursor ? { cursor } : {}) },
            schema: auditFeedSchema,
        });
    }

    // --- branding white-label del workspace ---
    getBranding(): Promise<BrandingResponse> {
        return this.request('GET', '/workspaces/current/branding', { schema: brandingResponseSchema });
    }
    updateBranding(patch: UpdateBrandingInput): Promise<BrandingResponse> {
        return this.request('PATCH', '/workspaces/current/branding', {
            body: valid(updateBrandingSchema, patch),
            schema: brandingResponseSchema,
        });
    }

    // --- formato regional del workspace (v0.1.104) ---
    getTenantFormat(): Promise<TenantFormat> {
        return this.request('GET', '/workspaces/current/format', { schema: tenantFormatSchema });
    }
    updateTenantFormat(patch: UpdateTenantFormatInput): Promise<TenantFormat> {
        return this.request('PATCH', '/workspaces/current/format', {
            body: valid(updateTenantFormatSchema, patch),
            schema: tenantFormatSchema,
        });
    }

    // --- horario laboral de la empresa (v0.1.467, E8) ---
    getBusinessHours(): Promise<CompanyHoursResponse> {
        return this.request('GET', '/workspaces/current/business-hours', { schema: z.custom<CompanyHoursResponse>() });
    }
    updateBusinessHours(input: UpdateCompanyHoursInput): Promise<CompanyHoursResponse> {
        return this.request('PUT', '/workspaces/current/business-hours', { body: input, schema: z.custom<CompanyHoursResponse>() });
    }
    // --- módulos que usa la empresa (v0.1.529, ADR-S134) ---
    getCompanyModules(): Promise<CompanyModulesResponse> {
        return this.request('GET', '/workspaces/current/modules', { schema: companyModulesSchema });
    }
    updateTheme(theme: ThemeMode): Promise<unknown> {
        return this.request('PUT', '/me/theme', { body: { theme } });
    }
    updateCompanyModules(input: UpdateCompanyModulesInput): Promise<CompanyModulesResponse> {
        return this.request('PUT', '/workspaces/current/modules', { body: input, schema: companyModulesSchema });
    }
    getBusinessHolidays(query: { country?: string | null; year?: number; regional?: boolean } = {}): Promise<CompanyHolidaysResponse> {
        return this.request('GET', '/workspaces/current/business-hours/holidays', {
            query: {
                ...(query.country !== undefined ? { country: query.country ?? 'none' } : {}),
                ...(query.year ? { year: query.year } : {}),
                ...(query.regional !== undefined ? { regional: query.regional ? '1' : '0' } : {}),
            },
            schema: z.custom<CompanyHolidaysResponse>(),
        });
    }

    // --- SMTP propio del workspace (white-label de correo, sólo admin) ---
    /** v0.1.249 — cómo salen los correos de la empresa (plataforma, SMTP o su cuenta). */
    tenantMailGet(): Promise<TenantMailStatus> {
        return this.request('GET', '/workspaces/current/mail', { schema: tenantMailStatusSchema });
    }
    tenantMailSetAccount(connectionId: number): Promise<TenantMailStatus> {
        return this.request('PUT', '/workspaces/current/mail/account', {
            body: { connection_id: connectionId },
            schema: tenantMailStatusSchema,
        });
    }
    tenantMailClearAccount(): Promise<TenantMailStatus> {
        return this.request('DELETE', '/workspaces/current/mail/account', { schema: tenantMailStatusSchema });
    }
    // --- Almacenamiento propio de la empresa (v0.1.268, ADR-S36, sólo admin) ---
    tenantStorageGet(): Promise<TenantStorageStatus> {
        return this.request('GET', '/workspaces/current/storage', { schema: tenantStorageStatusSchema });
    }
    tenantStorageSet(connectionId: number): Promise<TenantStorageStatus> {
        return this.request('PUT', '/workspaces/current/storage', {
            body: { connection_id: connectionId },
            schema: tenantStorageStatusSchema,
        });
    }
    tenantStorageClear(): Promise<TenantStorageStatus> {
        return this.request('DELETE', '/workspaces/current/storage', { schema: tenantStorageStatusSchema });
    }
    /** Una tanda de la mudanza de archivos (la interfaz repite hasta `remaining` 0). */
    tenantStorageMove(to: 'connection' | 'platform'): Promise<MoveTenantFilesResult> {
        return this.request('POST', '/workspaces/current/storage/move', {
            body: { to },
            schema: moveTenantFilesResultSchema,
        });
    }
    tenantSmtpGet(): Promise<SmtpConfigPublic> {
        return this.request('GET', '/workspaces/current/smtp', { schema: smtpConfigPublicSchema });
    }
    tenantSmtpSet(input: SmtpConfig): Promise<SmtpConfigPublic> {
        return this.request('PATCH', '/workspaces/current/smtp', {
            body: valid(smtpConfigSchema, input),
            schema: smtpConfigPublicSchema,
        });
    }
    /** Vuelve al correo de la plataforma (borra la config propia). */
    tenantSmtpClear(): Promise<void> {
        return this.request('DELETE', '/workspaces/current/smtp', {});
    }
    /** Registros DNS (SPF/DKIM/DMARC) del SMTP propio, verificados en vivo. */
    tenantSmtpDns(): Promise<SmtpDnsReport> {
        return this.request('GET', '/workspaces/current/smtp/dns', { schema: smtpDnsReportSchema });
    }
    /**
     * Diagnóstico de conectividad (v0.1.151): el SERVIDOR prueba los puertos
     * SMTP y dice qué pasa. Se manda lo que hay en el formulario para poder
     * diagnosticar sin guardar una config rota.
     */
    tenantSmtpDiagnose(input: SmtpDiagnoseInput): Promise<SmtpDiagnostic> {
        return this.request('POST', '/workspaces/current/smtp/diagnose', {
            body: valid(smtpDiagnoseInputSchema, input),
            schema: smtpDiagnosticSchema,
        });
    }
    // --- v0.1.289 — llaves de captcha (empresa y plataforma) ---
    captchaKeysGet(scope: 'tenant' | 'platform'): Promise<CaptchaKeysStatus> {
        return this.request('GET', scope === 'tenant' ? '/workspaces/current/captcha' : '/system/captcha', {
            schema: captchaKeysStatusSchema,
        });
    }
    captchaKeysSet(scope: 'tenant' | 'platform', input: CaptchaKeysInput): Promise<CaptchaKeysStatus> {
        return this.request('PUT', scope === 'tenant' ? '/workspaces/current/captcha' : '/system/captcha', {
            body: valid(captchaKeysInputSchema, input),
            schema: captchaKeysStatusSchema,
        });
    }
    captchaKeysClear(scope: 'tenant' | 'platform'): Promise<void> {
        return this.request('DELETE', scope === 'tenant' ? '/workspaces/current/captcha' : '/system/captcha', {});
    }
    /** Envía un correo de prueba al email del propio admin (sin cola). */
    tenantSmtpTest(): Promise<{ ok: boolean; error?: string }> {
        return this.request('POST', '/workspaces/current/smtp/test', {
            schema: z.object({ ok: z.boolean(), error: z.string().optional() }),
        });
    }
    // --- dominio personalizado del workspace (ADR-S17, white-label) ---
    /**
     * Boot público SIN sesión: el backend resuelve el `Host` de la request y
     * devuelve la marca del tenant dueño del dominio (o `tenant: null` en el
     * dominio de la plataforma). El header `X-Tenant-Id` que pueda ir de más
     * no molesta: el endpoint lo ignora.
     */
    publicBoot(): Promise<PublicBoot> {
        return this.request('GET', '/public/boot', { schema: publicBootSchema });
    }
    /**
     * Dominio del workspace: `app` = el del equipo (ADR-S17); `portal`
     * (v0.1.245) = el dominio aparte del portal de sus clientes.
     */
    private domainPath(kind: DomainKind): string {
        return kind === 'portal' ? '/workspaces/current/portal-domain' : '/workspaces/current/domain';
    }
    /** Estado del dominio del workspace (cualquier miembro). */
    tenantDomainGet(kind: DomainKind = 'app'): Promise<TenantDomain> {
        return this.request('GET', this.domainPath(kind), { schema: tenantDomainSchema });
    }
    /** Configura el dominio propio (sólo admin; 400 `domain_reserved` / 409 `domain_taken`). */
    tenantDomainSet(input: CustomDomainInput, kind: DomainKind = 'app'): Promise<TenantDomain> {
        return this.request('PATCH', this.domainPath(kind), {
            body: valid(customDomainInputSchema, input),
            schema: tenantDomainSchema,
        });
    }
    /** Quita el dominio propio (sólo admin). */
    tenantDomainClear(kind: DomainKind = 'app'): Promise<TenantDomain> {
        return this.request('DELETE', this.domainPath(kind), { schema: tenantDomainSchema });
    }
    /** SEC-32 — comprueba el TXT del dominio pedido y, si está, lo activa (admin). */
    tenantDomainVerify(kind: DomainKind = 'app'): Promise<DomainVerifyResult> {
        return this.request('POST', `${this.domainPath(kind)}/verify`, { body: {}, schema: domainVerifyResultSchema });
    }
    /** Verificación en vivo del apuntamiento DNS del dominio propio (admin). */
    tenantDomainDns(kind: DomainKind = 'app'): Promise<DomainDnsReport> {
        return this.request('GET', `${this.domainPath(kind)}/dns`, {
            schema: domainDnsReportSchema,
        });
    }

    // ── v0.1.423: el dominio propio de una tienda (mismo ciclo: pedido → TXT → CNAME) ──
    shopDomainGet(shopId: number): Promise<TenantDomain> {
        return this.request('GET', `/shops/${shopId}/domain`, { schema: tenantDomainSchema });
    }
    shopDomainSet(shopId: number, input: CustomDomainInput): Promise<TenantDomain> {
        return this.request('PATCH', `/shops/${shopId}/domain`, { body: valid(customDomainInputSchema, input), schema: tenantDomainSchema });
    }
    shopDomainClear(shopId: number): Promise<TenantDomain> {
        return this.request('DELETE', `/shops/${shopId}/domain`, { schema: tenantDomainSchema });
    }
    shopDomainVerify(shopId: number): Promise<DomainVerifyResult> {
        return this.request('POST', `/shops/${shopId}/domain/verify`, { body: {}, schema: domainVerifyResultSchema });
    }
    shopDomainDns(shopId: number): Promise<DomainDnsReport> {
        return this.request('GET', `/shops/${shopId}/domain/dns`, { schema: domainDnsReportSchema });
    }

    /**
     * Sube un archivo al módulo de archivos (ADR-S16, `POST /files` multipart
     * campo `file`). Sin `Content-Type` manual: el browser arma el boundary.
     */
    async uploadFile(file: File): Promise<{ id: number }> {
        const headers: Record<string, string> = { Accept: 'application/json' };
        const tenantId = this.getTenantId();
        if (tenantId !== null && tenantId !== undefined) headers['X-Tenant-Id'] = String(tenantId);
        const form = new FormData();
        form.append('file', file);
        const response = await appFetch(`${this.baseUrl}/files`, {
            method: 'POST',
            headers,
            credentials: 'include',
            body: form,
        });
        const payload: unknown = await readJson(response);
        if (!response.ok) throw toApiError(payload, response.status);
        return z.object({ id: z.number().int().positive() }).parse(payload);
    }

    // --- conectores (ADR-S22, v0.1.196) ---
    // Los controllers devuelven el envelope `{data}`, así que el schema
    // valida el sobre completo y el método entrega el contenido.
    async connectionsList(): Promise<Connection[]> {
        return (await this.request('GET', '/connections', { schema: dataArray(connectionSchema) })).data;
    }
    async connectorSettingsGet(): Promise<ConnectorSettingsView> {
        return (
            await this.request('GET', '/connections/settings', {
                schema: z.object({ data: connectorSettingsViewSchema }),
            })
        ).data;
    }
    async connectorSettingsSet(input: ConnectorSettings): Promise<ConnectorSettingsView> {
        return (
            await this.request('PATCH', '/connections/settings', {
                body: input,
                schema: z.object({ data: connectorSettingsViewSchema }),
            })
        ).data;
    }
    async connectionCreate(input: CreateConnectionInput): Promise<Connection> {
        return (
            await this.request('POST', '/connections', {
                body: input,
                schema: z.object({ data: connectionSchema }),
            })
        ).data;
    }
    async connectionUpdate(id: number, input: UpdateConnectionInput): Promise<Connection> {
        return (
            await this.request('PATCH', `/connections/${id}`, {
                body: input,
                schema: z.object({ data: connectionSchema }),
            })
        ).data;
    }
    connectionDelete(id: number, force = false): Promise<void> {
        return this.request('DELETE', `/connections/${id}`, force ? { query: { force: 1 } } : {});
    }
    async connectionUsage(id: number): Promise<ConnectionUsage[]> {
        return (await this.request('GET', `/connections/${id}/usage`, { schema: dataArray(connectionUsageSchema) })).data;
    }
    /** v0.1.400 — qué se puede pasar a esta conexión («Reemplazar en automatizaciones»). */
    async connectionSwapPreview(id: number): Promise<ConnectionSwapPreview> {
        return (await this.request('GET', `/connections/${id}/swap`, { schema: z.object({ data: z.custom<ConnectionSwapPreview>() }) })).data;
    }
    async connectionSwap(id: number, sources: string[]): Promise<ConnectionSwapResult> {
        return (
            await this.request('POST', `/connections/${id}/swap`, { body: { sources }, schema: z.object({ data: z.custom<ConnectionSwapResult>() }) })
        ).data;
    }
    async connectionTest(input: ConnectionDraftTestInput): Promise<ConnectionTestResult> {
        return (
            await this.request('POST', '/connections/test', {
                body: input,
                schema: z.object({ data: connectionTestResultSchema }),
            })
        ).data;
    }
    /** OAuth2 (v0.1.199): devuelve la URL del proveedor a la que ir. */
    async connectionOAuthStart(id: number): Promise<OAuthStartResult> {
        return (
            await this.request('POST', `/connections/${id}/oauth/start`, {
                schema: z.object({ data: oauthStartResultSchema }),
            })
        ).data;
    }
    async connectionOAuthDisconnect(id: number): Promise<Connection> {
        return (
            await this.request('POST', `/connections/${id}/oauth/disconnect`, {
                schema: z.object({ data: connectionSchema }),
            })
        ).data;
    }
    async connectionsInlineSecrets(): Promise<InlineSecretCandidate[]> {
        return (
            await this.request('GET', '/connections/inline-secrets', {
                schema: dataArray(inlineSecretCandidateSchema),
            })
        ).data;
    }
    async connectionsConvertInline(input: ConvertInlineSecretsInput): Promise<ConvertInlineSecretsResult> {
        return (
            await this.request('POST', '/connections/convert-inline', {
                body: input,
                schema: z.object({ data: convertInlineSecretsResultSchema }),
            })
        ).data;
    }

    // --- galería de apps (v0.1.203, ADR-S22 fase 4) ---
    async integrationsOverview(): Promise<IntegrationsOverview> {
        return (
            await this.request('GET', '/integrations', { schema: z.object({ data: integrationsOverviewSchema }) })
        ).data;
    }
    async integrationVerify(key: IntegrationKey, input: VerifyIntegrationInput): Promise<VerifyIntegrationResult> {
        return (
            await this.request('POST', `/integrations/${key}/verify`, {
                body: input,
                schema: z.object({ data: verifyIntegrationResultSchema }),
            })
        ).data;
    }
    async integrationConnect(
        key: IntegrationKey,
        input: ConnectIntegrationKeyInput,
    ): Promise<{ connection: Connection; warning: string | null }> {
        const res = await this.request('POST', `/integrations/${key}/connect`, {
            body: input,
            schema: z.object({
                data: connectionSchema,
                meta: z.object({ warning: z.string().nullable() }),
            }),
        });
        return { connection: res.data, warning: res.meta.warning };
    }
    async integrationAuthorize(key: IntegrationKey, input: AuthorizeIntegrationInput): Promise<OAuthStartResult> {
        return (
            await this.request('POST', `/integrations/${key}/authorize`, {
                body: input,
                schema: z.object({ data: oauthStartResultSchema }),
            })
        ).data;
    }
    // ── Sincronización con tiendas (v0.1.206, ADR-S24) ────────────────
    async storeSyncStatus(connectionId: number): Promise<StoreSyncStatus> {
        return (
            await this.request('GET', `/connections/${connectionId}/sync`, {
                schema: z.object({ data: storeSyncStatusSchema }),
            })
        ).data;
    }
    async storeSyncSetup(connectionId: number, input: SetupStoreSyncInput): Promise<StoreSyncStatus> {
        return (
            await this.request('POST', `/connections/${connectionId}/sync`, {
                body: input,
                schema: z.object({ data: storeSyncStatusSchema }),
            })
        ).data;
    }
    async storeSyncUpdate(connectionId: number, input: UpdateStoreSyncInput): Promise<StoreSyncStatus> {
        return (
            await this.request('PATCH', `/connections/${connectionId}/sync`, {
                body: input,
                schema: z.object({ data: storeSyncStatusSchema }),
            })
        ).data;
    }
    async storeSyncRun(connectionId: number, full: boolean): Promise<StoreSyncStatus> {
        return (
            await this.request('POST', `/connections/${connectionId}/sync/run`, {
                body: { full },
                schema: z.object({ data: storeSyncStatusSchema }),
            })
        ).data;
    }
    async storeSyncMapMeta(connectionId: number, input: MapStoreMetaInput): Promise<StoreSyncStatus> {
        return (
            await this.request('PUT', `/connections/${connectionId}/sync/meta`, {
                body: input,
                schema: z.object({ data: storeSyncStatusSchema }),
            })
        ).data;
    }
    async storeSyncUnmapMeta(connectionId: number, input: UnmapStoreMetaInput): Promise<StoreSyncStatus> {
        return (
            await this.request('POST', `/connections/${connectionId}/sync/meta/unmap`, {
                body: input,
                schema: z.object({ data: storeSyncStatusSchema }),
            })
        ).data;
    }
    async storeSyncRemove(connectionId: number): Promise<void> {
        await this.request('DELETE', `/connections/${connectionId}/sync`, {});
    }
    // ── Sitios WordPress (v0.1.333, ADR-S83) ──────────────────────────
    async wordpressConnectStart(input: StartWordpressConnectInput): Promise<StartWordpressConnectResult> {
        return (await this.request('POST', '/integrations/wordpress/start', { body: input, schema: z.object({ data: startWordpressConnectResultSchema }) })).data;
    }
    async siteSyncStatus(connectionId: number): Promise<SiteSyncStatus> {
        return (await this.request('GET', `/connections/${connectionId}/site-sync`, { schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    async siteSyncDiscover(connectionId: number): Promise<SiteDiscovery> {
        return (await this.request('GET', `/connections/${connectionId}/site-sync/discover`, { schema: z.object({ data: siteDiscoverySchema }) })).data;
    }
    async siteSyncSetup(connectionId: number, input: SetupSiteSyncInput): Promise<SiteSyncStatus> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync`, { body: input, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    async siteSyncAddObjects(connectionId: number, input: AddSiteObjectsInput): Promise<SiteSyncStatus> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync/objects`, { body: input, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    async siteSyncUpdate(connectionId: number, input: UpdateSiteSyncInput): Promise<SiteSyncStatus> {
        return (await this.request('PATCH', `/connections/${connectionId}/site-sync`, { body: input, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    async siteSyncRun(connectionId: number, full: boolean): Promise<SiteSyncStatus> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync/run`, { body: { full }, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    async siteSyncAddColumn(connectionId: number, input: SiteColumnChangeInput): Promise<SiteSyncStatus> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync/columns`, { body: input, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    async siteSyncRemoveColumn(connectionId: number, input: SiteColumnChangeInput): Promise<SiteSyncStatus> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync/columns/remove`, { body: input, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    /** Un kit listo para usar sobre una lista del sitio (auditoría SEO, texto alternativo — ADR-S84). */
    async siteSyncApplyKit(connectionId: number, input: ApplySiteKitInput): Promise<SiteKitResult> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync/kits`, { body: input, schema: z.object({ data: siteKitResultSchema }) })).data;
    }
    async siteSyncRemove(connectionId: number): Promise<void> {
        await this.request('DELETE', `/connections/${connectionId}/site-sync`, {});
    }
    /** v0.1.336 — «Buscar novedades»: mirar ahora si el sitio tiene tipos de contenido o columnas nuevas. */
    async siteSyncCheckNovelties(connectionId: number): Promise<SiteSyncStatus> {
        return (await this.request('POST', `/connections/${connectionId}/site-sync/novelties/check`, { body: {}, schema: z.object({ data: siteSyncStatusSchema }) })).data;
    }
    /** v0.1.336 — «Ya lo vi»: esas novedades (o todas, sin `items`) dejan de mostrarse. */
    async siteSyncDismissNovelties(connectionId: number, items?: Array<{ resource: string; key: string | null }>): Promise<SiteSyncStatus> {
        return (
            await this.request('POST', `/connections/${connectionId}/site-sync/novelties/dismiss`, {
                body: items ? { items } : {},
                schema: z.object({ data: siteSyncStatusSchema }),
            })
        ).data;
    }
    /** v0.1.336 — En una lista de la tienda o del sitio: cuántas filas ya se borraron allá. */
    async recordsSourceGone(listId: number): Promise<number> {
        return (await this.request('GET', `/lists/${listId}/records/source-gone`, { schema: z.object({ data: z.object({ count: z.number() }) }) })).data.count;
    }
    // ── Sincronización desde SQL Server (v0.1.243) ──────────────────────
    // Las respuestas son DTOs del backend tipados en shared; no hace falta
    // re-validar su forma en el cliente.
    async sqlSyncs(connectionId: number): Promise<SqlSync[]> {
        return (await this.request('GET', `/connections/${connectionId}/sql-syncs`, { schema: z.object({ data: z.array(z.custom<SqlSync>()) }) })).data;
    }
    async sqlSyncCreate(connectionId: number, input: CreateSqlSyncInput): Promise<SqlSync> {
        return (
            await this.request('POST', `/connections/${connectionId}/sql-syncs`, { body: input, schema: z.object({ data: z.custom<SqlSync>() }) })
        ).data;
    }
    async sqlPreview(connectionId: number, input: SqlPreviewInput): Promise<SqlPreviewResult> {
        return (
            await this.request('POST', `/connections/${connectionId}/sql-preview`, { body: input, schema: z.object({ data: z.custom<SqlPreviewResult>() }) })
        ).data;
    }
    async sqlSyncUpdate(syncId: number, input: UpdateSqlSyncInput): Promise<SqlSync> {
        return (await this.request('PATCH', `/sql-syncs/${syncId}`, { body: input, schema: z.object({ data: z.custom<SqlSync>() }) })).data;
    }
    async sqlSyncRun(syncId: number): Promise<SqlSync> {
        return (await this.request('POST', `/sql-syncs/${syncId}/run`, { body: {}, schema: z.object({ data: z.custom<SqlSync>() }) })).data;
    }
    async sqlSyncDryRun(syncId: number): Promise<SqlSyncDryRun> {
        return (await this.request('POST', `/sql-syncs/${syncId}/dry-run`, { body: {}, schema: z.object({ data: z.custom<SqlSyncDryRun>() }) })).data;
    }
    async sqlSyncRemove(syncId: number): Promise<void> {
        await this.request('DELETE', `/sql-syncs/${syncId}`, {});
    }
    // ── Sincronizar una lista con Google Sheets (v0.1.459) ──────────────
    async sheetSyncs(connectionId: number): Promise<SheetSync[]> {
        return (await this.request('GET', `/connections/${connectionId}/sheet-syncs`, { schema: z.object({ data: z.array(z.custom<SheetSync>()) }) })).data;
    }
    async sheetSyncCreate(connectionId: number, input: CreateSheetSyncInput): Promise<SheetSync> {
        return (
            await this.request('POST', `/connections/${connectionId}/sheet-syncs`, { body: input, schema: z.object({ data: z.custom<SheetSync>() }) })
        ).data;
    }
    async sheetPreview(connectionId: number, input: SheetPreviewInput): Promise<SheetPreviewResult> {
        return (
            await this.request('POST', `/connections/${connectionId}/sheet-preview`, { body: input, schema: z.object({ data: z.custom<SheetPreviewResult>() }) })
        ).data;
    }
    async sheetSyncUpdate(syncId: number, input: UpdateSheetSyncInput): Promise<SheetSync> {
        return (await this.request('PATCH', `/sheet-syncs/${syncId}`, { body: input, schema: z.object({ data: z.custom<SheetSync>() }) })).data;
    }
    async sheetSyncRun(syncId: number): Promise<SheetSync> {
        return (await this.request('POST', `/sheet-syncs/${syncId}/run`, { body: {}, schema: z.object({ data: z.custom<SheetSync>() }) })).data;
    }
    async sheetSyncDryRun(syncId: number): Promise<SheetSyncDryRun> {
        return (await this.request('POST', `/sheet-syncs/${syncId}/dry-run`, { body: {}, schema: z.object({ data: z.custom<SheetSyncDryRun>() }) })).data;
    }
    async sheetSyncRemove(syncId: number): Promise<void> {
        await this.request('DELETE', `/sheet-syncs/${syncId}`, {});
    }
    // ── Cobros de la empresa: Mercado Pago / Wompi (v0.1.251) ───────────
    async collectionConnections(): Promise<CollectionConnection[]> {
        return (await this.request('GET', '/collections/connections', { schema: z.object({ data: z.array(z.custom<CollectionConnection>()) }) })).data;
    }
    collectionConnection(id: number): Promise<CollectionConnectionDetail> {
        return this.request('GET', `/collections/connections/${id}`, { schema: z.custom<CollectionConnectionDetail>() });
    }
    recordPayments(list: string | number, recordId: number): Promise<RecordPayments> {
        return this.request('GET', `/lists/${list}/records/${recordId}/payments`, { schema: z.custom<RecordPayments>() });
    }
    createPaymentLink(list: string | number, recordId: number, input: CreatePaymentLinkInput): Promise<PaymentLink> {
        return this.request('POST', `/lists/${list}/records/${recordId}/payments`, { body: input, schema: z.custom<PaymentLink>() });
    }
    verifyPaymentLink(id: number): Promise<PaymentLink> {
        return this.request('POST', `/payment-links/${id}/verify`, { body: {}, schema: z.custom<PaymentLink>() });
    }
    cancelPaymentLink(id: number): Promise<PaymentLink> {
        return this.request('POST', `/payment-links/${id}/cancel`, { body: {}, schema: z.custom<PaymentLink>() });
    }
    setupCollectionFields(list: string | number): Promise<CollectionFields> {
        return this.request('POST', `/lists/${list}/collections/setup`, { body: {}, schema: z.custom<CollectionFields>() });
    }
    /** v0.1.365 — Dónde guarda la lista cada dato del cobro (null = todavía en ninguna). */
    collectionFields(list: string | number): Promise<{ fields: CollectionFields | null }> {
        return this.request('GET', `/lists/${list}/collections/fields`, { schema: z.custom<{ fields: CollectionFields | null }>() });
    }
    setCollectionFields(list: string | number, input: SetCollectionFieldsInput): Promise<CollectionFields> {
        return this.request('PUT', `/lists/${list}/collections/fields`, { body: input, schema: z.custom<CollectionFields>() });
    }
    // ── Suscripciones de Mercado Pago (v0.1.367, ADR-S96) ────────────────
    async subscriptionPlans(connectionId?: number): Promise<SubscriptionPlan[]> {
        const q = connectionId ? `?connection_id=${connectionId}` : '';
        return (await this.request('GET', `/subscriptions/plans${q}`, { schema: z.object({ data: z.array(z.custom<SubscriptionPlan>()) }) })).data;
    }
    createSubscriptionPlan(input: CreateSubscriptionPlanInput): Promise<SubscriptionPlan> {
        return this.request('POST', '/subscriptions/plans', { body: input, schema: z.custom<SubscriptionPlan>() });
    }
    updateSubscriptionPlan(id: number, input: UpdateSubscriptionPlanInput): Promise<SubscriptionPlan> {
        return this.request('PATCH', `/subscriptions/plans/${id}`, { body: input, schema: z.custom<SubscriptionPlan>() });
    }
    async deleteSubscriptionPlan(id: number): Promise<void> {
        await this.request('DELETE', `/subscriptions/plans/${id}`, {});
    }
    subscriptionsOverview(connectionId: number): Promise<SubscriptionsOverview> {
        return this.request('GET', `/collections/connections/${connectionId}/subscriptions`, { schema: z.custom<SubscriptionsOverview>() });
    }
    // v0.1.376 — importar lo que ya está en Mercado Pago.
    subscriptionImportPreview(connectionId: number, input: SubscriptionImportInput): Promise<SubscriptionImportPreview> {
        return this.request('POST', `/collections/connections/${connectionId}/subscriptions/import/preview`, { body: input, schema: z.custom<SubscriptionImportPreview>() });
    }
    startSubscriptionImport(connectionId: number, input: SubscriptionImportInput): Promise<SubscriptionImportStatus> {
        return this.request('POST', `/collections/connections/${connectionId}/subscriptions/import`, { body: input, schema: z.custom<SubscriptionImportStatus>() });
    }
    subscriptionImportStatus(connectionId: number): Promise<SubscriptionImportStatus> {
        return this.request('GET', `/collections/connections/${connectionId}/subscriptions/import`, { schema: z.custom<SubscriptionImportStatus>() });
    }
    setSubscriptionImportAuto(connectionId: number, auto: boolean): Promise<SubscriptionImportStatus> {
        return this.request('PUT', `/collections/connections/${connectionId}/subscriptions/import/auto`, { body: { auto }, schema: z.custom<SubscriptionImportStatus>() });
    }
    recordSubscriptions(list: string | number, recordId: number): Promise<RecordSubscriptions> {
        return this.request('GET', `/lists/${list}/records/${recordId}/subscriptions`, { schema: z.custom<RecordSubscriptions>() });
    }
    createSubscription(list: string | number, recordId: number, input: CreateSubscriptionInput): Promise<Subscription> {
        return this.request('POST', `/lists/${list}/records/${recordId}/subscriptions`, { body: input, schema: z.custom<Subscription>() });
    }
    subscriptionAction(id: number, action: 'pause' | 'resume' | 'verify'): Promise<Subscription> {
        return this.request('POST', `/subscriptions/${id}/${action}`, { body: {}, schema: z.custom<Subscription>() });
    }
    cancelSubscription(id: number, reason: string | null): Promise<Subscription> {
        return this.request('POST', `/subscriptions/${id}/cancel`, { body: { reason }, schema: z.custom<Subscription>() });
    }
    changeSubscriptionAmount(id: number, amount: number): Promise<Subscription> {
        return this.request('POST', `/subscriptions/${id}/amount`, { body: { amount }, schema: z.custom<Subscription>() });
    }
    subscriptionFields(list: string | number): Promise<{ fields: SubscriptionFields | null }> {
        return this.request('GET', `/lists/${list}/subscriptions/fields`, { schema: z.custom<{ fields: SubscriptionFields | null }>() });
    }
    setSubscriptionFields(list: string | number, input: SetSubscriptionFieldsInput): Promise<SubscriptionFields> {
        return this.request('PUT', `/lists/${list}/subscriptions/fields`, { body: input, schema: z.custom<SubscriptionFields>() });
    }
    setupSubscriptionFields(list: string | number): Promise<SubscriptionFields> {
        return this.request('POST', `/lists/${list}/subscriptions/setup`, { body: {}, schema: z.custom<SubscriptionFields>() });
    }
    /** v0.1.371 — a qué lista va cada cobro de las suscripciones de esta lista. */
    subscriptionChargeLog(list: string | number): Promise<SubscriptionChargeLogStatus> {
        return this.request('GET', `/lists/${list}/subscriptions/charge-log`, { schema: z.custom<SubscriptionChargeLogStatus>() });
    }
    setSubscriptionChargeLog(list: string | number, input: SetSubscriptionChargeLogInput): Promise<SubscriptionChargeLogStatus> {
        return this.request('PUT', `/lists/${list}/subscriptions/charge-log`, { body: input, schema: z.custom<SubscriptionChargeLogStatus>() });
    }
    // ── WhatsApp oficial: Meta WhatsApp Cloud API (D3) ──────────────────
    async whatsappConnections(): Promise<WhatsappConnectionSummary[]> {
        return (
            await this.request('GET', '/whatsapp/connections', {
                schema: z.object({ data: z.array(z.custom<WhatsappConnectionSummary>()) }),
            })
        ).data;
    }
    whatsappConnection(id: number): Promise<WhatsappConnectionDetail> {
        return this.request('GET', `/whatsapp/connections/${id}`, { schema: z.custom<WhatsappConnectionDetail>() });
    }
    whatsappUpdateConfig(id: number, input: UpdateWhatsappConfigInput): Promise<WhatsappConnectionDetail> {
        return this.request('PUT', `/whatsapp/connections/${id}/config`, { body: input, schema: z.custom<WhatsappConnectionDetail>() });
    }
    async whatsappRefreshTemplates(id: number): Promise<WhatsappTemplate[]> {
        return (await this.request('POST', `/whatsapp/connections/${id}/templates/refresh`, { body: {}, schema: z.object({ data: z.array(z.custom<WhatsappTemplate>()) }) })).data;
    }
    whatsappSubscribe(id: number, override: boolean): Promise<WhatsappConnectionDetail> {
        return this.request('POST', `/whatsapp/connections/${id}/subscribe`, { body: { override }, schema: z.custom<WhatsappConnectionDetail>() });
    }
    whatsappListColumns(list: string | number): Promise<WhatsappListColumns> {
        return this.request('GET', `/lists/${list}/whatsapp/columns`, { schema: z.custom<WhatsappListColumns>() });
    }
    whatsappSaveListColumns(list: string | number, fields: WhatsappListFields): Promise<WhatsappListColumns> {
        return this.request('PUT', `/lists/${list}/whatsapp/columns`, { body: { fields }, schema: z.custom<WhatsappListColumns>() });
    }
    whatsappSetupListColumns(list: string | number): Promise<WhatsappListColumns> {
        return this.request('POST', `/lists/${list}/whatsapp/setup`, { body: {}, schema: z.custom<WhatsappListColumns>() });
    }
    whatsappRecord(list: string | number, recordId: number): Promise<WhatsappRecordInfo> {
        return this.request('GET', `/lists/${list}/records/${recordId}/whatsapp`, { schema: z.custom<WhatsappRecordInfo>() });
    }
    whatsappSend(list: string | number, recordId: number, input: WhatsappSendInput): Promise<WhatsappSendResult> {
        return this.request('POST', `/lists/${list}/records/${recordId}/whatsapp/send`, { body: input, schema: z.custom<WhatsappSendResult>() });
    }
    whatsappTestSend(list: string | number, input: WhatsappTestSendInput): Promise<WhatsappSendResult> {
        return this.request('POST', `/lists/${list}/automations/whatsapp-test`, { body: input, schema: z.custom<WhatsappSendResult>() });
    }
    /** v0.1.401 — etiquetas, grupos, flujos, goteos o campos de la cuenta de Whats. */
    whatsOptions(connectionId: number, kind: WhatsLookupKind): Promise<WhatsLookupResult> {
        return this.request('GET', `/whatsapp/connections/${connectionId}/whats/options/${kind}`, { schema: z.custom<WhatsLookupResult>() });
    }
    /** v0.1.401 — qué permisos tiene la clave de Whats y qué le falta a cada acción. */
    whatsAbilities(connectionId: number): Promise<WhatsAbilitiesResult> {
        return this.request('GET', `/whatsapp/connections/${connectionId}/whats/abilities`, { schema: z.custom<WhatsAbilitiesResult>() });
    }
    /** v0.1.401 — «Probar ahora» de las acciones de Whats que no mandan un mensaje. */
    whatsActionTest(list: string | number, input: WhatsActionTestInput): Promise<WhatsActionTestResult> {
        return this.request('POST', `/lists/${list}/automations/whats-action-test`, { body: input, schema: z.custom<WhatsActionTestResult>() });
    }
    // ── SMS: Twilio, BulkGate, Infobip, LabsMobile, Onurix (ADR-S82) ─────
    async smsConnections(): Promise<SmsConnectionSummary[]> {
        return (await this.request('GET', '/sms/connections', { schema: z.object({ data: z.array(z.custom<SmsConnectionSummary>()) }) })).data;
    }
    smsConnection(id: number): Promise<SmsConnectionDetail> {
        return this.request('GET', `/sms/connections/${id}`, { schema: z.custom<SmsConnectionDetail>() });
    }
    smsListColumns(list: string | number): Promise<SmsListColumns> {
        return this.request('GET', `/lists/${list}/sms/columns`, { schema: z.custom<SmsListColumns>() });
    }
    smsSaveListColumns(list: string | number, fields: SmsListFields): Promise<SmsListColumns> {
        return this.request('PUT', `/lists/${list}/sms/columns`, { body: { fields }, schema: z.custom<SmsListColumns>() });
    }
    smsSetupListColumns(list: string | number): Promise<SmsListColumns> {
        return this.request('POST', `/lists/${list}/sms/setup`, { body: {}, schema: z.custom<SmsListColumns>() });
    }
    /** v0.1.344 — El QR de un registro (enlace a la ficha y su código, si tiene). */
    recordQr(list: string | number, recordId: number): Promise<RecordQrInfo> {
        return this.request('GET', `/lists/${list}/qr/${recordId}`, { schema: z.custom<RecordQrInfo>() });
    }
    /** v0.1.344 — El PDF de etiquetas con QR (una selección o lo que muestra la vista). */
    async recordLabelsPdf(list: string | number, input: RecordLabelsInput): Promise<{ blob: Blob; filename: string; count: number }> {
        const headers: Record<string, string> = { 'Content-Type': 'application/json', ...this.getExtraHeaders() };
        const tenantId = this.getTenantId();
        if (tenantId !== null && tenantId !== undefined) headers['X-Tenant-Id'] = String(tenantId);
        const res = await appFetch(buildUrl(this.baseUrl, `/lists/${list}/labels`), {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify(input),
        });
        if (!res.ok) throw toApiError(await readJson(res), res.status);
        const cd = res.headers.get('content-disposition') ?? '';
        const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1];
        const plain = /filename="?([^";]+)"?/i.exec(cd)?.[1];
        return {
            blob: await res.blob(),
            filename: star ? decodeURIComponent(star) : (plain ?? 'Etiquetas.pdf'),
            count: Number(res.headers.get('x-label-count') ?? '0'),
        };
    }
    smsRecord(list: string | number, recordId: number): Promise<SmsRecordInfo> {
        return this.request('GET', `/lists/${list}/records/${recordId}/sms`, { schema: z.custom<SmsRecordInfo>() });
    }
    smsSend(list: string | number, recordId: number, input: SmsSendInput): Promise<SmsSendResult> {
        return this.request('POST', `/lists/${list}/records/${recordId}/sms/send`, { body: input, schema: z.custom<SmsSendResult>() });
    }
    smsPreview(list: string | number, recordId: number, input: SmsSendInput): Promise<SmsSendResult> {
        return this.request('POST', `/lists/${list}/records/${recordId}/sms/preview`, { body: input, schema: z.custom<SmsSendResult>() });
    }
    smsTestSend(list: string | number, input: SmsTestSendInput): Promise<SmsSendResult> {
        return this.request('POST', `/lists/${list}/automations/sms-test`, { body: input, schema: z.custom<SmsSendResult>() });
    }
    smsBulkPreview(list: string | number, input: SmsBulkInput): Promise<SmsBulkPreview> {
        return this.request('POST', `/lists/${list}/sms/bulk/preview`, { body: input, schema: z.custom<SmsBulkPreview>() });
    }
    smsBulkSend(list: string | number, input: SmsBulkInput): Promise<SmsBulkResult> {
        return this.request('POST', `/lists/${list}/sms/bulk`, { body: input, schema: z.custom<SmsBulkResult>() });
    }
    smsBatch(list: string | number, batchId: string): Promise<SmsBatchStatus> {
        return this.request('GET', `/lists/${list}/sms/batches/${batchId}`, { schema: z.custom<SmsBatchStatus>() });
    }
    /**
     * v0.1.293 — Lo que necesita la pantalla «sin empresa» de un superadmin
     * para volver a tener una (no tiene tenant activo: no viaja X-Tenant-Id).
     */
    platformTenantsSearch(q: string): Promise<{ id: number; name: string; slug: string }[]> {
        return this.request('GET', '/platform/tenants', {
            query: { q: q.trim() || undefined, limit: 8 },
            schema: z.object({ data: z.array(z.object({ id: z.number(), name: z.string(), slug: z.string() })) }),
        }).then((r) => r.data);
    }
    platformCreateOwnTenant(input: { workspace_name: string; admin_email: string; admin_name: string }): Promise<void> {
        return this.request('POST', '/platform/tenants', { body: input });
    }
    platformJoinTenant(tenantId: number, email: string): Promise<void> {
        return this.request('POST', `/platform/tenants/${tenantId}/members`, { body: { email, role: 'admin' } });
    }
    platformIntegrationsGet(): Promise<PlatformIntegrations> {
        return this.request('GET', '/platform/integrations', { schema: platformIntegrationsSchema });
    }
    platformLegalGet(): Promise<PlatformLegalView> {
        return this.request('GET', '/platform/legal', { schema: platformLegalViewSchema });
    }
    platformLegalSet(input: UpdatePlatformLegalInput): Promise<PlatformLegalView> {
        return this.request('PATCH', '/platform/legal', { body: input, schema: platformLegalViewSchema });
    }
    platformIntegrationSet(
        provider: IntegrationProvider,
        input: UpdatePlatformIntegrationAppInput,
    ): Promise<PlatformIntegrationApp> {
        return this.request('PATCH', `/platform/integrations/${provider}`, {
            body: input,
            schema: platformIntegrationAppSchema,
        });
    }

    /** v0.1.438 — Qué apps se ofrecen a las empresas y cuáles van marcadas beta. */
    platformIntegrationCatalogGet(): Promise<PlatformIntegrationCatalogItem[]> {
        return this.request('GET', '/platform/integrations/catalog', {
            schema: z.object({ data: z.array(platformIntegrationCatalogItemSchema) }),
        }).then((r) => r.data);
    }
    platformIntegrationCatalogSet(key: CatalogIntegrationKey, input: UpdateIntegrationCatalogInput): Promise<PlatformIntegrationCatalogItem> {
        return this.request('PATCH', `/platform/integrations/catalog/${key}`, {
            body: input,
            schema: z.object({ data: platformIntegrationCatalogItemSchema }),
        }).then((r) => r.data);
    }

    // --- asistente IA (ADR-S21, v0.1.181) ---
    aiStatus(): Promise<AiStatus> {
        return this.request('GET', '/ai/status', { schema: aiStatusSchema });
    }
    aiConversation(id: string): Promise<AiConversation> {
        return this.request('GET', `/ai/conversations/${encodeURIComponent(id)}`, { schema: aiConversationSchema });
    }
    /** v0.1.370 — El historial: las conversaciones de la persona en esta empresa. */
    aiConversations(): Promise<AiConversationList> {
        return this.request('GET', '/ai/conversations', { schema: aiConversationListSchema });
    }
    async aiRenameConversation(id: string, title: string): Promise<void> {
        await this.request('PATCH', `/ai/conversations/${encodeURIComponent(id)}`, { body: { title } });
    }
    async aiDeleteConversation(id: string): Promise<void> {
        await this.request('DELETE', `/ai/conversations/${encodeURIComponent(id)}`, {});
    }
    aiApply(proposalId: string): Promise<AiApplyResult> {
        return this.request('POST', `/ai/proposals/${encodeURIComponent(proposalId)}/apply`, { schema: aiApplyResultSchema });
    }
    /** v0.1.305 — modelos que ve la clave de la empresa (o la de la plataforma). */
    aiModels(refresh = false): Promise<AiModelCatalog> {
        return this.request('GET', `/ai/models${refresh ? '?refresh=1' : ''}`, { schema: aiModelCatalogSchema });
    }
    aiSettingsGet(): Promise<TenantAiSettings> {
        return this.request('GET', '/ai/settings', { schema: tenantAiSettingsSchema });
    }
    aiSettingsSet(input: UpdateTenantAiSettingsInput): Promise<TenantAiSettings> {
        return this.request('PATCH', '/ai/settings', {
            body: valid(updateTenantAiSettingsSchema, input),
            schema: tenantAiSettingsSchema,
        });
    }
    /**
     * Un turno de chat por SSE. `fetch` + lectura del body a mano (EventSource
     * no hace POST ni manda headers); cada `data:` es un `AiChatEvent` que se
     * valida con el schema compartido antes de entregarlo. Un error HTTP
     * ANTES del stream (401/403/400) se lanza como `CloudApiError`; los
     * errores del asistente llegan como evento `error` dentro del stream.
     */
    async aiChat(input: AiChatRequest, onEvent: (ev: AiChatEvent) => void, signal?: AbortSignal): Promise<void> {
        const headers: Record<string, string> = { Accept: 'text/event-stream', 'Content-Type': 'application/json' };
        const tenantId = this.getTenantId();
        if (tenantId !== null && tenantId !== undefined) headers['X-Tenant-Id'] = String(tenantId);
        const response = await appFetch(`${this.baseUrl}/ai/chat`, {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify(input),
            signal,
        });
        if (!response.ok || !response.body) {
            const payload: unknown = await readJson(response);
            throw toApiError(payload, response.status);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parser = createSseParser();
        const deliver = (data: string): void => {
            let json: unknown;
            try {
                json = JSON.parse(data);
            } catch {
                return;
            }
            const parsed = aiChatEventSchema.safeParse(json);
            if (parsed.success) onEvent(parsed.data);
        };
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            for (const d of parser.push(decoder.decode(value, { stream: true }))) deliver(d);
        }
        for (const d of parser.flush()) deliver(d);
    }

    // --- tokens de acceso personal (MCP, ADR-S21 fase 3) ---
    personalTokens(): Promise<PersonalToken[]> {
        return this.unwrap(this.request('GET', '/me/tokens', { schema: dataArray(personalTokenSchema) }));
    }
    createPersonalToken(input: Omit<CreatePersonalTokenInput, 'use'> & { use?: CreatePersonalTokenInput['use'] }): Promise<CreatedPersonalToken> {
        return this.request('POST', '/me/tokens', { body: valid(createPersonalTokenSchema, input), schema: createdPersonalTokenSchema });
    }
    revokePersonalToken(id: number): Promise<PersonalToken> {
        return this.request('DELETE', `/me/tokens/${id}`, { schema: personalTokenSchema });
    }
    // --- v0.1.442 — webhooks de eventos (Ajustes → API) ---
    /** v0.1.443 — La app de n8n que reparte este servidor (público). */
    n8nPackage(): Promise<{ package: string; version: string | null; available: boolean; download_url: string | null }> {
        return this.unwrap(
            this.request('GET', '/public/n8n', {
                schema: z.object({
                    data: z.object({ package: z.string(), version: z.string().nullable(), available: z.boolean(), download_url: z.string().nullable() }),
                }),
            }),
        );
    }
    webhooks(): Promise<WebhookSubscriptionDto[]> {
        return this.unwrap(this.request('GET', '/webhooks', { schema: z.object({ data: z.array(z.custom<WebhookSubscriptionDto>()) }) }));
    }
    createWebhook(input: CreateWebhookSubscriptionInput): Promise<CreatedWebhookSubscriptionDto> {
        return this.request('POST', '/webhooks', { body: input, schema: z.custom<CreatedWebhookSubscriptionDto>() });
    }
    updateWebhook(id: number, input: UpdateWebhookSubscriptionInput): Promise<WebhookSubscriptionDto> {
        return this.request('PATCH', `/webhooks/${id}`, { body: input, schema: z.custom<WebhookSubscriptionDto>() });
    }
    deleteWebhook(id: number): Promise<void> {
        return this.request('DELETE', `/webhooks/${id}`, {});
    }
    testWebhook(id: number): Promise<WebhookTestResultDto> {
        return this.request('POST', `/webhooks/${id}/test`, { body: {}, schema: z.custom<WebhookTestResultDto>() });
    }
    rotateWebhookSecret(id: number): Promise<CreatedWebhookSubscriptionDto> {
        return this.request('POST', `/webhooks/${id}/rotate-secret`, { body: {}, schema: z.custom<CreatedWebhookSubscriptionDto>() });
    }
    webhookDeliveries(id: number): Promise<WebhookDeliveryDto[]> {
        return this.unwrap(this.request('GET', `/webhooks/${id}/deliveries`, { query: { limit: 30 }, schema: z.object({ data: z.array(z.custom<WebhookDeliveryDto>()) }) }));
    }
    redeliverWebhook(id: number, deliveryId: number): Promise<WebhookDeliveryDto> {
        return this.request('POST', `/webhooks/${id}/deliveries/${deliveryId}/redeliver`, { body: {}, schema: z.custom<WebhookDeliveryDto>() });
    }
    /** URL absoluta del endpoint MCP (para el snippet de configuración). */
    mcpUrl(): string {
        return `${this.apiBaseUrl()}/mcp`;
    }
    /** v0.1.441 — URL absoluta de la API (`https://…/api/v1`), para los ejemplos de la API pública. */
    apiBaseUrl(): string {
        return this.baseUrl.startsWith('http') ? this.baseUrl : `${window.location.origin}${this.baseUrl}`;
    }

    // --- OAuth 2.1 del MCP (v0.1.184): la pantalla "Autorizar" ---
    oauthRequest(id: string): Promise<OauthAuthorizationRequest> {
        return this.request('GET', `/oauth/authorize/${encodeURIComponent(id)}`, { schema: oauthAuthorizationRequestSchema });
    }
    oauthApprove(id: string, input: OauthApproveInput): Promise<OauthDecision> {
        return this.request('POST', `/oauth/authorize/${encodeURIComponent(id)}/approve`, { body: valid(oauthApproveInputSchema, input), schema: oauthDecisionSchema });
    }
    oauthDeny(id: string): Promise<OauthDecision> {
        return this.request('POST', `/oauth/authorize/${encodeURIComponent(id)}/deny`, { schema: oauthDecisionSchema });
    }

    // --- asistente IA: consola de plataforma (superadmin) ---
    platformAiGet(): Promise<PlatformAiSettings> {
        return this.request('GET', '/platform/ai', { schema: platformAiSettingsSchema });
    }
    platformAiSet(input: UpdatePlatformAiSettingsInput): Promise<PlatformAiSettings> {
        return this.request('PATCH', '/platform/ai', {
            body: valid(updatePlatformAiSettingsSchema, input),
            schema: platformAiSettingsSchema,
        });
    }
    /** v0.1.305 — modelos que ve la clave de la plataforma. */
    platformAiModels(refresh = false): Promise<AiModelCatalog> {
        return this.request('GET', `/platform/ai/models${refresh ? '?refresh=1' : ''}`, { schema: aiModelCatalogSchema });
    }
    platformAiTest(apiKey?: string): Promise<{ ok: boolean; model: string; message: string }> {
        return this.request('POST', '/platform/ai/test', {
            body: { api_key: apiKey ?? '' },
            schema: z.object({ ok: z.boolean(), model: z.string(), message: z.string() }),
        });
    }

    // --- billing ---
    billing(): Promise<BillingSummary> {
        return this.request('GET', '/billing', { schema: billingSummarySchema });
    }

    // --- auto-actualización (ADR-S13, sólo superadmin) ---
    updateStatus(): Promise<UpdateStatus> {
        return this.request('GET', '/system/update/status', { schema: updateStatusSchema });
    }
    updateCheck(): Promise<UpdateStatus> {
        return this.request('POST', '/system/update/check', { schema: updateStatusSchema });
    }
    updateRun(): Promise<{ queued: boolean; message: string }> {
        return this.request('POST', '/system/update/run', {
            schema: z.object({ queued: z.boolean(), message: z.string() }),
        });
    }
    updateRollback(): Promise<{ ok: boolean; message: string }> {
        return this.request('POST', '/system/update/rollback', {
            schema: z.object({ ok: z.boolean(), message: z.string() }),
        });
    }

    // --- copias de seguridad completas (v0.1.179, ADR-S20, sólo superadmin) ---
    backupsStatus(): Promise<BackupsStatus> {
        return this.request('GET', '/system/backups', { schema: backupsStatusSchema });
    }
    backupsCreate(): Promise<{ queued: boolean; message: string }> {
        return this.request('POST', '/system/backups', {
            schema: z.object({ queued: z.boolean(), message: z.string() }),
        });
    }
    backupsSetSettings(patch: UpdateBackupsSettingsInput): Promise<BackupsSettings> {
        return this.request('PATCH', '/system/backups/settings', {
            body: valid(updateBackupsSettingsSchema, patch),
            schema: backupsSettingsSchema,
        });
    }
    backupsRemove(name: string): Promise<void> {
        return this.request('DELETE', `/system/backups/${encodeURIComponent(name)}`, {});
    }
    backupsRestore(name: string): Promise<{ ok: boolean; message: string }> {
        return this.request('POST', `/system/backups/${encodeURIComponent(name)}/restore`, {
            schema: z.object({ ok: z.boolean(), message: z.string() }),
        });
    }
    /** URL de descarga (misma origin, sesión por cookie): sirve para un <a href>. */
    backupDownloadUrl(name: string): string {
        return `${this.baseUrl}/system/backups/${encodeURIComponent(name)}/download`;
    }

    // --- copia externa en Google Drive (v0.1.282, ADR-S43) ---
    backupDriveStatus(): Promise<BackupDriveStatus> {
        return this.request('GET', '/system/backups/drive', { schema: backupDriveStatusSchema });
    }
    backupDriveUpdate(patch: UpdateBackupDriveInput): Promise<BackupDriveStatus> {
        return this.request('PATCH', '/system/backups/drive', { body: valid(updateBackupDriveSchema, patch), schema: backupDriveStatusSchema });
    }
    backupDriveConnect(): Promise<DriveConnectPoll> {
        return this.request('POST', '/system/backups/drive/connect', { schema: driveConnectPollSchema });
    }
    backupDrivePoll(): Promise<DriveConnectPoll> {
        return this.request('POST', '/system/backups/drive/connect/poll', { schema: driveConnectPollSchema });
    }
    backupDriveCancel(): Promise<void> {
        return this.request('DELETE', '/system/backups/drive/connect', {});
    }
    backupDriveDisconnect(): Promise<BackupDriveStatus> {
        return this.request('POST', '/system/backups/drive/disconnect', { schema: backupDriveStatusSchema });
    }
    backupDriveFiles(): Promise<RemoteBackup[]> {
        return this.request('GET', '/system/backups/drive/files', { schema: z.array(remoteBackupSchema) });
    }
    backupDriveDelete(id: string): Promise<void> {
        return this.request('DELETE', `/system/backups/drive/files/${encodeURIComponent(id)}`, {});
    }
    /** v0.1.440 — probar una copia restaurándola en una base aparte (encola). */
    backupVerify(name: string): Promise<{ queued: boolean; message: string }> {
        return this.request('POST', `/system/backups/${encodeURIComponent(name)}/verify`, {
            schema: z.object({ queued: z.boolean(), message: z.string() }),
        });
    }
    backupUploadToDrive(name: string): Promise<{ queued: boolean; message: string }> {
        return this.request('POST', `/system/backups/${encodeURIComponent(name)}/drive`, {
            schema: z.object({ queued: z.boolean(), message: z.string() }),
        });
    }
    backupDriveKitUrl(): string {
        return `${this.baseUrl}/system/backups/drive/kit`;
    }

    // --- modo recuperación de un servidor nuevo (v0.1.283, ADR-S43; sin sesión) ---
    recoveryStatus(): Promise<RecoveryStatus> {
        return this.request('GET', '/recovery/status', { schema: recoveryStatusSchema });
    }
    recoveryUnlock(code: string): Promise<void> {
        return this.request('POST', '/recovery/unlock', { body: { code } });
    }
    recoveryDriveClient(client_id: string, client_secret: string): Promise<BackupDriveStatus> {
        return this.request('POST', '/recovery/drive/client', { body: { client_id, client_secret }, schema: backupDriveStatusSchema });
    }
    recoveryDriveConnect(): Promise<DriveConnectPoll> {
        return this.request('POST', '/recovery/drive/connect', { schema: driveConnectPollSchema });
    }
    recoveryDrivePoll(): Promise<DriveConnectPoll> {
        return this.request('POST', '/recovery/drive/connect/poll', { schema: driveConnectPollSchema });
    }
    recoveryDriveFiles(): Promise<RemoteBackup[]> {
        return this.request('GET', '/recovery/drive/files', { schema: z.array(remoteBackupSchema) });
    }
    recoveryRestore(input: RecoveryRestoreInput): Promise<void> {
        return this.request('POST', '/recovery/restore', { body: input });
    }
    recoveryFresh(input: RecoveryFreshInput): Promise<void> {
        return this.request('POST', '/recovery/fresh', { body: input });
    }

    // --- migración de UNA empresa entre instancias (v0.1.197, ADR-S23) ---
    transfersStatus(): Promise<TenantTransferStatus> {
        return this.request('GET', '/platform/transfers', { schema: tenantTransferStatusSchema });
    }
    transferExport(tenantId: number, input: ExportTenantInput): Promise<ExportTenantResult> {
        return this.request('POST', `/platform/tenants/${tenantId}/export`, {
            body: input,
            schema: exportTenantResultSchema,
        });
    }
    transferImport(name: string, input: ImportTenantBody): Promise<ImportTenantResult> {
        return this.request('POST', `/platform/transfers/${encodeURIComponent(name)}/import`, {
            body: input,
            schema: importTenantResultSchema,
        });
    }
    transferRemove(name: string): Promise<void> {
        return this.request('DELETE', `/platform/transfers/${encodeURIComponent(name)}`, {});
    }
    // --- empresas por Google Drive (v0.1.284, ADR-S43) ---
    transfersDrive(): Promise<TransferDriveStatus> {
        return this.request('GET', '/platform/transfers/drive', { schema: transferDriveStatusSchema });
    }
    transferToDrive(name: string): Promise<void> {
        return this.request('POST', `/platform/transfers/${encodeURIComponent(name)}/drive`, {});
    }
    transferFromDrive(id: string, passphrase: string): Promise<void> {
        return this.request('POST', `/platform/transfers/drive/${encodeURIComponent(id)}/fetch`, { body: { passphrase } });
    }
    transferDriveRemove(id: string): Promise<void> {
        return this.request('DELETE', `/platform/transfers/drive/${encodeURIComponent(id)}`, {});
    }
    transferDownloadUrl(name: string): string {
        return `${this.baseUrl}/platform/transfers/${encodeURIComponent(name)}/download`;
    }
    /** Sube un archivo exportado en otro servidor (multipart, campo `file`). */
    async transferUpload(file: File): Promise<{ file: string }> {
        const form = new FormData();
        form.append('file', file);
        const response = await appFetch(`${this.baseUrl}/platform/transfers/upload`, {
            method: 'POST',
            headers: { Accept: 'application/json' },
            credentials: 'include',
            body: form,
        });
        const payload: unknown = await readJson(response);
        if (!response.ok) throw toApiError(payload, response.status);
        return z.object({ file: z.string() }).parse(payload);
    }

    // --- SMTP de plataforma (ADR-S11, sólo superadmin) ---
    smtpGet(): Promise<SmtpConfigPublic> {
        return this.request('GET', '/system/smtp', { schema: smtpConfigPublicSchema });
    }
    smtpSet(input: SmtpConfig): Promise<void> {
        return this.request('PUT', '/system/smtp', { body: valid(smtpConfigSchema, input) });
    }
    smtpTest(to: string): Promise<void> {
        return this.request('POST', '/system/smtp/test', { body: { to } });
    }

    // --- diagnóstico de la plataforma (v0.1.238, sólo superadmin) ---
    diagnosticsGet(): Promise<PlatformDiagnostics> {
        return this.request('GET', '/system/diagnostics', { schema: platformDiagnosticsSchema });
    }
    diagnosticsClear(): Promise<void> {
        return this.request('DELETE', '/system/diagnostics', {});
    }
    // v0.1.278 — el disco del servidor.
    diskUsage(): Promise<DiskUsage> {
        return this.request('GET', '/system/diagnostics/disk', { schema: diskUsageSchema });
    }
    diskCleanup(): Promise<DiskCleanupResult> {
        return this.request('POST', '/system/diagnostics/disk/cleanup', { schema: diskCleanupResultSchema });
    }
    // v0.1.439 — tamaño de la base y cuánto se guarda el historial.
    retentionGet(): Promise<PlatformRetentionStatus> {
        return this.request('GET', '/system/diagnostics/retention', { schema: z.custom<PlatformRetentionStatus>() });
    }
    retentionUpdate(input: UpdatePlatformRetentionInput): Promise<PlatformRetentionStatus> {
        return this.request('PUT', '/system/diagnostics/retention', { body: input, schema: z.custom<PlatformRetentionStatus>() });
    }
    retentionRun(): Promise<PlatformRetentionStatus> {
        return this.request('POST', '/system/diagnostics/retention/run', { schema: z.custom<PlatformRetentionStatus>() });
    }
    // v0.1.337 — liberar y reparar el registro de cambios (WAL) trabado.
    walRelease(): Promise<WalReleaseResult> {
        return this.request('POST', '/system/diagnostics/disk/wal-release', { schema: walReleaseResultSchema });
    }
    // v0.1.431 (ADR-S104) — la reparación automática, los avisos y el monitoreo externo.
    guardianStatus(): Promise<GuardianStatus> {
        return this.request('GET', '/system/diagnostics/guardian', { schema: guardianStatusSchema });
    }
    guardianRequest(): Promise<{ ok: boolean; reason: string | null }> {
        return this.request('POST', '/system/diagnostics/guardian/request', {
            schema: z.object({ ok: z.boolean(), reason: z.string().nullable() }),
        });
    }
    platformAlerts(): Promise<PlatformAlerts> {
        return this.request('GET', '/system/diagnostics/alerts', { schema: platformAlertsSchema });
    }
    platformAlertsCheck(): Promise<PlatformAlerts> {
        return this.request('POST', '/system/diagnostics/alerts/check', { schema: platformAlertsSchema });
    }
    platformAlertDismiss(key: string): Promise<PlatformAlerts> {
        return this.request('POST', `/system/diagnostics/alerts/${encodeURIComponent(key)}/dismiss`, { schema: platformAlertsSchema });
    }
    monitoringGet(): Promise<MonitoringStatus> {
        return this.request('GET', '/system/diagnostics/monitoring', { schema: monitoringStatusSchema });
    }
    monitoringUpdate(input: UpdateMonitoringInput): Promise<MonitoringStatus> {
        return this.request('PUT', '/system/diagnostics/monitoring', { body: input, schema: monitoringStatusSchema });
    }
    monitoringTest(): Promise<MonitoringStatus> {
        return this.request('POST', '/system/diagnostics/monitoring/test', { schema: monitoringStatusSchema });
    }

    // --- dominios de las empresas (v0.1.246, sólo superadmin) ---
    platformDomainsGet(): Promise<PlatformDomains> {
        return this.request('GET', '/platform/domains', { schema: platformDomainsSchema });
    }
    platformDomainCheck(tenantId: number, kind: PlatformDomainKind, shopId?: number | null): Promise<PlatformDomain> {
        return this.request('POST', '/platform/domains/check', {
            body: { tenant_id: tenantId, kind, ...(shopId ? { shop_id: shopId } : {}) },
            schema: platformDomainSchema,
        });
    }
    platformDomainDismissRetired(domain: string): Promise<void> {
        return this.request('DELETE', `/platform/domains/retired/${encodeURIComponent(domain)}`, {});
    }
    /** v0.1.409 (ADR-S102) — la dirección rápida para los sitios (por Cloudflare). */
    platformNetworkGet(): Promise<PlatformNetworkView> {
        return this.request('GET', '/platform/network', { schema: z.custom<PlatformNetworkView>() });
    }
    platformNetworkUpdate(input: UpdatePlatformNetworkInput): Promise<PlatformNetworkView> {
        return this.request('PUT', '/platform/network', { body: input, schema: z.custom<PlatformNetworkView>() });
    }
    platformNetworkCheck(input: UpdatePlatformNetworkInput): Promise<NetworkCheckResult> {
        return this.request('POST', '/platform/network/check', { body: input, schema: z.custom<NetworkCheckResult>() });
    }

    // --- payments (ADR-S12) ---
    paymentsConfig(): Promise<PaymentConfig> {
        return this.request('GET', '/billing/payments/config', { schema: paymentConfigSchema });
    }
    createCheckout(input: CreateCheckoutInput): Promise<CheckoutResult> {
        return this.request('POST', '/billing/checkout', {
            body: valid(createCheckoutSchema, input),
            schema: checkoutResultSchema,
        });
    }
    /** v0.1.250 — período pagado, renovación automática e historial de pagos. */
    subscriptionInfo(): Promise<SubscriptionInfo> {
        return this.request('GET', '/billing/subscription', { schema: subscriptionInfoSchema });
    }
    cancelAutoRenew(): Promise<SubscriptionInfo> {
        return this.request('POST', '/billing/subscription/cancel', { schema: subscriptionInfoSchema });
    }
    platformPaymentsGet(): Promise<PlatformPaymentsView> {
        return this.request('GET', '/platform/payments', { schema: platformPaymentsViewSchema });
    }
    platformPaymentsUpdate(input: UpdatePlatformPaymentsInput): Promise<PlatformPaymentsView> {
        return this.request('PATCH', '/platform/payments', {
            body: valid(updatePlatformPaymentsSchema, input),
            schema: platformPaymentsViewSchema,
        });
    }
    /** v0.1.382 — «Revisar ahora»: arranca la revisión de respaldo de los cobros. */
    platformPaymentsReconcile(): Promise<PlatformReconcileStatus> {
        return this.request('POST', '/platform/payments/reconcile', { schema: platformReconcileStatusSchema });
    }
    platformPaymentsRecent(): Promise<PlatformPaymentRow[]> {
        return this.request('GET', '/platform/payments/recent', { schema: platformPaymentRowSchema.array() });
    }

    // --- export / import ---
    exportList(list: string | number): Promise<ExportBundle> {
        return this.request('GET', `/lists/${list}/export`, { schema: exportBundleSchema });
    }
    importRows(list: string | number, input: ImportRowsInput): Promise<ImportResult> {
        return this.request('POST', `/lists/${list}/import`, {
            body: valid(importRowsSchema, input),
            schema: importResultSchema,
        });
    }

    // --- portal ---
    issueMagicLink(list: string | number, input: IssueMagicLinkInput): Promise<MagicLinkResult> {
        return this.request('POST', `/lists/${list}/portal/magic-link`, {
            body: valid(issueMagicLinkSchema, input),
            schema: magicLinkResultSchema,
        });
    }
    /** Portal público: canjea el token de un solo uso y abre la sesión client. */
    consumePortal(token: string): Promise<void> {
        return this.request('POST', '/portal/consume', {
            body: valid(consumeMagicLinkSchema, { token }),
        });
    }
    /**
     * El propio cliente pide un enlace nuevo (v0.1.154). Público: no hace
     * falta sesión. Siempre responde ok — no revela si el email tiene acceso.
     */
    portalRequestAccess(email: string, empresa?: string | null): Promise<void> {
        return this.request('POST', '/portal/request-access', {
            body: valid(portalRequestAccessSchema, { email, ...(empresa ? { empresa } : {}) }),
        });
    }
    /**
     * v0.1.289 — la pantalla de entrar: la marca de la empresa (por el dominio
     * o por `?empresa=`) y si deja entrar con contraseña.
     */
    portalLoginOptions(empresa?: string | null): Promise<PortalLoginOptions> {
        return this.request('GET', '/portal/login-options', {
            query: empresa ? { empresa } : undefined,
            schema: portalLoginOptionsSchema,
        });
    }
    /** v0.1.289 — entrar al portal con correo + la contraseña del portal de esa empresa. */
    portalLogin(input: { email: string; password: string; empresa?: string | null }): Promise<void> {
        return this.request('POST', '/portal/login', {
            body: { email: input.email, password: input.password, ...(input.empresa ? { empresa: input.empresa } : {}) },
        });
    }
    /** v0.1.289 — crear o cambiar la contraseña del portal (con la sesión del portal). */
    portalSetPassword(password: string): Promise<void> {
        return this.request('PUT', '/portal/me/password', { body: { password } });
    }
    /** v0.1.289 — «Pagar» en un bloque «Pagos»: devuelve el checkout del proveedor. */
    portalPay(blockId: string): Promise<PortalPayResult> {
        return this.request('POST', `/portal/me/payments/${encodeURIComponent(blockId)}/pay`, { schema: portalPayResultSchema });
    }
    /** v0.1.289 — Ajustes → Portal y formularios: entrar con contraseña. */
    portalAuthGet(): Promise<PortalAuthSettings> {
        return this.request('GET', '/workspaces/current/portal-auth', { schema: portalAuthSettingsSchema });
    }
    portalAuthSet(passwordEnabled: boolean): Promise<PortalAuthSettings> {
        return this.request('PATCH', '/workspaces/current/portal-auth', {
            body: { password_enabled: passwordEnabled },
            schema: portalAuthSettingsSchema,
        });
    }
    // --- Autorización de tratamiento de datos (Ley 1581) ---
    /** Ajustes → Datos personales (admin): texto, versiones y estadísticas. */
    dataConsentGet(): Promise<DataConsentState> {
        return this.request('GET', '/workspaces/current/data-consent', { schema: z.custom<DataConsentState>() });
    }
    dataConsentSet(input: UpdateDataConsentInput): Promise<DataConsentState> {
        return this.request('PUT', '/workspaces/current/data-consent', {
            body: valid(updateDataConsentSchema, input),
            schema: z.custom<DataConsentState>(),
        });
    }
    dataConsentVersion(version: number): Promise<DataConsentVersionDto> {
        return this.request('GET', `/workspaces/current/data-consent/versions/${version}`, { schema: z.custom<DataConsentVersionDto>() });
    }
    dataConsentRecords(query: Partial<ListDataConsentsQuery>): Promise<DataConsentRecordsPage> {
        return this.request('GET', '/workspaces/current/data-consent/records', { query, schema: z.custom<DataConsentRecordsPage>() });
    }
    dataConsentWithdraw(id: number, note: string): Promise<DataConsentRecordDto> {
        return this.request('POST', `/workspaces/current/data-consent/records/${id}/withdraw`, {
            body: { note },
            schema: z.custom<DataConsentRecordDto>(),
        });
    }
    /** La evidencia en CSV (con los mismos filtros del listado). */
    async dataConsentExport(query: Partial<ListDataConsentsQuery>): Promise<{ blob: Blob; filename: string }> {
        const headers: Record<string, string> = { ...this.getExtraHeaders() };
        const tenantId = this.getTenantId();
        if (tenantId !== null && tenantId !== undefined) headers['X-Tenant-Id'] = String(tenantId);
        const res = await appFetch(buildUrl(this.baseUrl, '/workspaces/current/data-consent/records/export', query), {
            headers,
            credentials: 'include',
        });
        if (!res.ok) throw toApiError(await readJson(res), res.status);
        const filename = /filename="?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'autorizaciones-datos.csv';
        return { blob: await res.blob(), filename };
    }
    /** Las autorizaciones de datos que tocan a un registro (para la ficha, sin IP ni navegador). */
    recordDataConsents(list: string | number, recordId: number): Promise<RecordDataConsentDto[]> {
        // El API responde `{ data: [...] }`: sin abrir el sobre, un refresco de
        // la ficha (p. ej. tras aplicar una propuesta del asistente) recibía
        // un objeto y la línea de la ficha se rompía.
        return this.unwrap(this.request('GET', `/lists/${list}/records/${recordId}/data-consents`, { schema: z.object({ data: z.custom<RecordDataConsentDto[]>() }) }));
    }
    /** Portal: el estado de la autorización y el texto vigente (se pide aunque no esté aceptada). */
    portalConsent(): Promise<PortalConsentDto> {
        return this.request('GET', '/portal/consent', { schema: z.custom<PortalConsentDto>() });
    }
    portalAcceptConsent(version: number): Promise<PortalConsentDto> {
        return this.request('POST', '/portal/consent', { body: { version }, schema: z.custom<PortalConsentDto>() });
    }
    portalWithdrawConsent(): Promise<PortalConsentDto> {
        return this.request('POST', '/portal/consent/withdraw', { schema: z.custom<PortalConsentDto>() });
    }
    /** Boot del portal para el client autenticado (record + campos + template). */
    portalMe(): Promise<PortalBoot> {
        return this.request('GET', '/portal/me', { schema: portalBootSchema });
    }
    /** v0.1.233 — el cliente corrige SUS datos (sólo los campos editables del diseño). */
    portalUpdateMe(fields: Record<string, unknown>): Promise<unknown> {
        return this.request('PATCH', '/portal/me', { body: { fields } });
    }
    /** Campo «Botón» en el portal: el servidor decide qué puede hacer el cliente. */
    portalPressButton(fieldId: number): Promise<PressButtonResult> {
        return this.request('POST', `/portal/me/buttons/${fieldId}`, { body: {}, schema: z.custom<PressButtonResult>() });
    }
    /** El cliente crea un registro en una lista habilitada (campos por id). */
    async portalCreateRecord(listId: number, fields: Record<string, unknown>): Promise<{ id: number }> {
        const res = (await this.request('POST', `/portal/lists/${listId}/records`, { body: { fields } })) as unknown as { data: { id: number } };
        return res.data;
    }
    /** El cliente decide si recibe un correo cuando el equipo le responde. */
    portalSetPreferences(notifyEmail: boolean): Promise<unknown> {
        return this.request('PATCH', '/portal/me/preferences', { body: { notify_email: notifyEmail } });
    }
    // --- acceso al portal desde el admin (v0.1.153) ---
    portalAccess(list: string | number, recordId: number): Promise<PortalAccessList> {
        return this.request('GET', `/lists/${list}/portal/access?record_id=${recordId}`, {
            schema: portalAccessListSchema,
        });
    }
    /** v0.1.241 — con `recordId` quita sólo el acceso a ese registro. */
    portalRevokeAccess(list: string | number, userId: number, recordId?: number): Promise<void> {
        return this.request('DELETE', `/lists/${list}/portal/access/${userId}`, {
            query: recordId !== undefined ? { record_id: recordId } : undefined,
        });
    }
    /** v0.1.241 — qué pasa con ese email en ESTA empresa, antes de dar acceso. */
    portalAccessCheck(list: string | number, email: string, recordId: number): Promise<PortalAccessCheck> {
        return this.request('GET', `/lists/${list}/portal/access/check`, {
            query: { email, record_id: recordId },
            schema: portalAccessCheckSchema,
        });
    }
    // --- cuentas del portal (v0.1.241) ---
    portalAccounts(): Promise<PortalAccounts> {
        return this.request('GET', '/portal/accounts', { schema: portalAccountsSchema });
    }
    portalSwitchAccount(id: number): Promise<PortalSwitchResult> {
        return this.request('POST', `/portal/accounts/${id}/switch`, { schema: portalSwitchResultSchema });
    }
    portalEmailAllAccounts(): Promise<PortalEmailLinkResult> {
        return this.request('POST', '/portal/accounts/email-link', { schema: portalEmailLinkResultSchema });
    }
    portalLogout(): Promise<void> {
        return this.request('POST', '/portal/logout', {});
    }
    portalRelatedOptions(list: string | number): Promise<PortalRelatedOptions> {
        return this.request('GET', `/lists/${list}/portal/related-options`, {
            schema: portalRelatedOptionsSchema,
        });
    }

    private async unwrap<T>(p: Promise<{ data: T }>): Promise<T> {
        return (await p).data;
    }

    private async request<S extends z.ZodTypeAny>(
        method: Method,
        path: string,
        opts: { query?: Record<string, unknown>; body?: unknown; schema: S },
    ): Promise<z.output<S>>;
    private async request(
        method: Method,
        path: string,
        opts: { query?: Record<string, unknown>; body?: unknown; schema?: undefined },
    ): Promise<void>;
    private async request(
        method: Method,
        path: string,
        opts: { query?: Record<string, unknown>; body?: unknown; schema?: z.ZodTypeAny },
    ): Promise<unknown> {
        const headers: Record<string, string> = { Accept: 'application/json', ...this.getExtraHeaders() };
        const tenantId = this.getTenantId();
        if (tenantId !== null && tenantId !== undefined) headers['X-Tenant-Id'] = String(tenantId);
        if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

        const response = await appFetch(buildUrl(this.baseUrl, path, opts.query), {
            method,
            headers,
            credentials: 'include',
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        });

        if (response.status === 204 || response.headers.get('content-length') === '0') {
            return undefined;
        }

        const payload: unknown = await readJson(response);
        if (!response.ok) {
            throw toApiError(payload, response.status);
        }
        return opts.schema ? opts.schema.parse(payload) : payload;
    }
}

function dataArray<T extends z.ZodTypeAny>(item: T) {
    return z.object({ data: z.array(item) });
}

function buildUrl(base: string, path: string, query?: Record<string, unknown>): string {
    const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;
    if (!query) return url;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) params.append(key, String(value));
    }
    const qs = params.toString();
    return qs ? `${url}?${qs}` : url;
}

function toApiError(payload: unknown, status: number): CloudApiError {
    const parsed = apiErrorSchema.safeParse(payload);
    if (parsed.success) {
        return new CloudApiError(
            failureText(parsed.data.data.status, parsed.data),
            parsed.data.data.status,
            parsed.data.code,
            parsed.data.data.errors ?? {},
        );
    }
    return new CloudApiError(failureText(status, null), status, 'network_error');
}
