import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import {
    customDomainInputSchema,
    setMailAccountSchema,
    smtpConfigSchema,
    smtpDiagnoseInputSchema,
    updateBrandingSchema,
    updateStylePresetsSchema,
    updateTenantFormatSchema,
    type BlockStylePreset,
    type UpdateStylePresetsInput,
    type CustomDomainInput,
    type DomainDnsReport,
    type DomainVerifyResult,
    type SetMailAccountInput,
    type SmtpConfig,
    type SmtpConfigPublic,
    type TenantMailStatus,
    type SmtpDiagnoseInput,
    type SmtpDiagnostic,
    type BrandingResponse,
    type MembershipSummary,
    type TenantDomain,
    type TenantFormat,
    type UpdateBrandingInput,
    type UpdateTenantFormatInput,
} from '@imagina-base/shared';
import type { FastifyRequest } from 'fastify';
import { AuthService } from '../auth/auth.service';
import { SessionGuard } from '../auth/session.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DomainsService } from '../domains/domains.service';
import { AllowLocked } from '../tenancy/allow-locked.decorator';
import { TenantGuard, type TenantContext } from '../tenancy/tenant.guard';
import { AllowGuest } from '../tenancy/allow-guest.decorator';
import { MailService } from '../mail/mail.service';
import { SmtpDnsService, type SmtpDnsReport } from '../mail/smtp-dns.service';
import { SmtpProbeService } from '../mail/smtp-probe.service';
import { TenantSmtpService } from '../mail/tenant-smtp.service';
import { AuditService, type AuditEntryDto } from '../audit/audit.service';
import { MailAccountService } from '../connectors/mail-account.service';
import { BrandingService } from './branding.service';
import { PlanModule } from '../tenancy/plan-module.decorator';

@Controller('workspaces')
@UseGuards(SessionGuard)
export class WorkspacesController {
    constructor(
        private readonly auth: AuthService,
        private readonly branding: BrandingService,
        private readonly smtp: TenantSmtpService,
        private readonly mail: MailService,
        private readonly smtpDns: SmtpDnsService,
        private readonly smtpProbe: SmtpProbeService,
        private readonly domains: DomainsService,
        private readonly audit: AuditService,
        private readonly mailAccount: MailAccountService,
    ) {}

    /** Gate compartido: mutaciones de configuración = solo admin del workspace. */
    private assertAdmin(req: FastifyRequest): void {
        if (req.tenant!.role !== 'admin') {
            throw new ForbiddenException({
                code: 'admin_only',
                message: 'Sólo un administrador de la empresa puede editar esta configuración',
                data: { status: 403 },
            });
        }
    }

    /**
     * v0.1.114 — Bitácora de acciones administrativas del workspace (admin).
     * Feed append-only: quién borró qué, quién tocó permisos, quién movió
     * miembros o cambió plan/SMTP/dominio.
     */
    @Get('current/audit')
    @UseGuards(TenantGuard)
    async auditFeed(
        @Req() req: FastifyRequest,
        @Query('cursor') cursor?: string,
        @Query('limit') limit?: string,
    ): Promise<{ data: AuditEntryDto[]; meta: { next_cursor: string | null } }> {
        this.assertAdmin(req);
        return this.audit.list(req.tenant!.tenantId, {
            cursor: cursor ? Number(cursor) : undefined,
            limit: limit ? Number(limit) : undefined,
        });
    }

    /** Workspaces del usuario autenticado (plano auth, sin tenant activo). */
    @Get()
    async mine(@Req() req: FastifyRequest): Promise<{ data: MembershipSummary[] }> {
        return { data: await this.auth.membershipsOf(req.authUserId as number) };
    }

    /** Tenant activo resuelto vía X-Tenant-Id + membership (TenantGuard). */
    @Get('current')
    @UseGuards(TenantGuard)
    @AllowGuest()
    current(@Req() req: FastifyRequest): TenantContext {
        return req.tenant as TenantContext;
    }

    /** Branding del workspace — lo lee cualquier miembro (lo aplica el boot). */
    @Get('current/branding')
    @AllowLocked()
    @UseGuards(TenantGuard)
    @AllowGuest()
    getBranding(@Req() req: FastifyRequest): Promise<BrandingResponse> {
        return this.branding.get(req.tenant!.tenantId);
    }

    /** Editarlo es exclusivo del admin del workspace (mismo gate que Miembros). */
    @Patch('current/branding')
    @UseGuards(TenantGuard)
    updateBranding(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(updateBrandingSchema)) patch: UpdateBrandingInput,
    ): Promise<BrandingResponse> {
        this.assertAdmin(req);
        return this.branding.update(req.tenant!.tenantId, patch);
    }

    /**
     * v0.1.104 — Formato regional del workspace (números/fecha/hora).
     * GET lo lee cualquier miembro; editar es solo admin.
     */
    @Get('current/format')
    @UseGuards(TenantGuard)
    @AllowGuest()
    getFormat(@Req() req: FastifyRequest): Promise<TenantFormat> {
        return this.branding.getFormat(req.tenant!.tenantId);
    }

    @Patch('current/format')
    @UseGuards(TenantGuard)
    updateFormat(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(updateTenantFormatSchema)) patch: UpdateTenantFormatInput,
    ): Promise<TenantFormat> {
        this.assertAdmin(req);
        return this.branding.setFormat(req.tenant!.tenantId, patch);
    }

    /**
     * v0.1.94 — Presets de estilo de marca (panel "Diseño" de los editores
     * de plantilla). Los lee cualquier miembro; guardarlos exige poder
     * editar plantillas (manage_lists — admin y manager).
     */
    @Get('current/style-presets')
    @UseGuards(TenantGuard)
    async getStylePresets(@Req() req: FastifyRequest): Promise<{ presets: BlockStylePreset[] }> {
        return { presets: await this.branding.getStylePresets(req.tenant!.tenantId) };
    }

    @Patch('current/style-presets')
    @UseGuards(TenantGuard)
    async updateStylePresets(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(updateStylePresetsSchema)) input: UpdateStylePresetsInput,
    ): Promise<{ presets: BlockStylePreset[] }> {
        const role = req.tenant!.role;
        if (role !== 'admin' && role !== 'manager') {
            throw new ForbiddenException({
                code: 'forbidden',
                message: 'Necesitas permisos de administración para editar los presets de estilo',
                data: { status: 403 },
            });
        }
        return { presets: await this.branding.setStylePresets(req.tenant!.tenantId, input.presets) };
    }

    /**
     * SMTP propio del workspace (white-label de correo). Sin config → los
     * correos de la empresa salen por el SMTP de plataforma. Solo admin.
     */
    @Get('current/smtp')
    @UseGuards(TenantGuard)
    getSmtp(@Req() req: FastifyRequest): Promise<SmtpConfigPublic> {
        this.assertAdmin(req);
        return this.smtp.get(req.tenant!.tenantId);
    }

    @Patch('current/smtp')
    @UseGuards(TenantGuard)
    async updateSmtp(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(smtpConfigSchema)) input: SmtpConfig,
    ): Promise<SmtpConfigPublic> {
        this.assertAdmin(req);
        const cfg = await this.smtp.update(req.tenant!.tenantId, input);
        await this.audit.log({
            tenantId: req.tenant!.tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.smtp_change',
            targetType: 'workspace',
            targetLabel: input.host ?? '',
            // NUNCA la contraseña: la bitácora la lee cualquier admin.
            meta: { host: input.host, port: input.port, from: input.from },
        });
        return cfg;
    }

    /** Volver al correo de la plataforma (borra la config propia). */
    @Delete('current/smtp')
    @HttpCode(204)
    @UseGuards(TenantGuard)
    async clearSmtp(@Req() req: FastifyRequest): Promise<void> {
        this.assertAdmin(req);
        await this.smtp.clear(req.tenant!.tenantId);
        await this.audit.log({
            tenantId: req.tenant!.tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.smtp_change',
            targetType: 'workspace',
            targetLabel: '(vuelve al correo de la plataforma)',
        });
    }

    /**
     * v0.1.249 (ADR-S29) — cómo salen los correos de la empresa: plataforma,
     * SMTP propio o su cuenta de Google/Microsoft. Incluye las conexiones que
     * pueden elegirse, los límites del proveedor y cuánto se mandó hoy.
     */
    @Get('current/mail')
    @UseGuards(TenantGuard)
    getMailStatus(@Req() req: FastifyRequest): Promise<TenantMailStatus> {
        this.assertAdmin(req);
        return this.mailAccount.status(req.tenant!.tenantId);
    }

    /** Elegir la cuenta de Google/Microsoft como forma de envío. */
    @Put('current/mail/account')
    @UseGuards(TenantGuard)
    async setMailAccount(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(setMailAccountSchema)) input: SetMailAccountInput,
    ): Promise<TenantMailStatus> {
        this.assertAdmin(req);
        const tenantId = req.tenant!.tenantId;
        const chosen = await this.mailAccount.set(tenantId, input.connection_id);
        await this.audit.log({
            tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.mail_account_change',
            targetType: 'connection',
            targetId: input.connection_id,
            targetLabel: chosen.address ?? chosen.name,
            meta: { connection: chosen.name },
        });
        return this.mailAccount.status(tenantId);
    }

    /** Dejar de usar la cuenta: vuelve al SMTP propio (si hay) o a la plataforma. */
    @Delete('current/mail/account')
    @UseGuards(TenantGuard)
    async clearMailAccount(@Req() req: FastifyRequest): Promise<TenantMailStatus> {
        this.assertAdmin(req);
        const tenantId = req.tenant!.tenantId;
        await this.mailAccount.clear(tenantId);
        await this.audit.log({
            tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.mail_account_change',
            targetType: 'workspace',
            targetLabel: '(deja de usar la cuenta de Google/Microsoft)',
        });
        return this.mailAccount.status(tenantId);
    }

    /**
     * Registros DNS exactos (SPF/DKIM/DMARC) que el cliente debe crear para
     * su dominio remitente, VERIFICADOS en vivo contra el DNS real.
     * 404 si el workspace no tiene SMTP propio configurado.
     */
    @Get('current/smtp/dns')
    @UseGuards(TenantGuard)
    async smtpDnsReport(@Req() req: FastifyRequest): Promise<SmtpDnsReport> {
        this.assertAdmin(req);
        const cfg = await this.smtp.getForSend(req.tenant!.tenantId);
        const report = cfg ? await this.smtpDns.report(cfg) : null;
        if (!report) {
            throw new NotFoundException({
                code: 'smtp_not_configured',
                message: 'Configura primero el correo de la empresa (con un remitente válido)',
                data: { status: 404 },
            });
        }
        return report;
    }

    /**
     * Dominio personalizado del workspace (ADR-S17). GET lo lee cualquier
     * miembro (muestra el subdominio); mutar y verificar es solo admin.
     */
    @PlanModule('custom_domain')
    @Get('current/domain')
    @UseGuards(TenantGuard)
    getDomain(@Req() req: FastifyRequest): Promise<TenantDomain> {
        return this.domains.getForTenant(req.tenant!.tenantId);
    }

    @PlanModule('custom_domain')
    @Patch('current/domain')
    @UseGuards(TenantGuard)
    async setDomain(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(customDomainInputSchema)) input: CustomDomainInput,
    ): Promise<TenantDomain> {
        this.assertAdmin(req);
        const domain = await this.domains.set(req.tenant!.tenantId, input.domain);
        await this.audit.log({
            tenantId: req.tenant!.tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.domain_change',
            targetType: 'workspace',
            targetLabel: input.domain,
        });
        return domain;
    }

    @Delete('current/domain')
    @UseGuards(TenantGuard)
    async clearDomain(@Req() req: FastifyRequest): Promise<TenantDomain> {
        this.assertAdmin(req);
        const domain = await this.domains.clear(req.tenant!.tenantId);
        await this.audit.log({
            tenantId: req.tenant!.tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.domain_change',
            targetType: 'workspace',
            targetLabel: '(sin dominio propio)',
        });
        return domain;
    }

    /**
     * SEC-32 (v0.1.228): prueba de propiedad del dominio pedido (TXT). Recién
     * con esto el dominio se activa: certificado, marca y enlaces.
     */
    @PlanModule('custom_domain')
    @Post('current/domain/verify')
    @HttpCode(200)
    @UseGuards(TenantGuard)
    async verifyDomain(@Req() req: FastifyRequest): Promise<DomainVerifyResult> {
        this.assertAdmin(req);
        const result = await this.domains.verify(req.tenant!.tenantId);
        if (result.verified) {
            await this.audit.log({
                tenantId: req.tenant!.tenantId,
                userId: req.authUserId ?? null,
                action: 'workspace.domain_verified',
                targetType: 'workspace',
                targetLabel: result.domain.domain ?? '',
            });
        }
        return result;
    }

    /** Verificación en vivo del CNAME/A del dominio propio. 404 sin dominio. */
    @PlanModule('custom_domain')
    @Get('current/domain/dns')
    @UseGuards(TenantGuard)
    async domainDnsReport(@Req() req: FastifyRequest): Promise<DomainDnsReport> {
        this.assertAdmin(req);
        const report = await this.domains.dnsReport(req.tenant!.tenantId);
        if (!report) {
            throw new NotFoundException({
                code: 'domain_not_configured',
                message: 'Configura primero el dominio personalizado',
                data: { status: 404 },
            });
        }
        return report;
    }

    /**
     * v0.1.245 — dominio del PORTAL DEL CLIENTE: un dominio aparte
     * (`clientes.acme.com`) que abre directo el portal con la marca de la
     * empresa. Mismo ciclo que el del equipo (pedido → TXT → activo).
     */
    @PlanModule('custom_domain')
    @Get('current/portal-domain')
    @UseGuards(TenantGuard)
    getPortalDomain(@Req() req: FastifyRequest): Promise<TenantDomain> {
        return this.domains.getForTenant(req.tenant!.tenantId, 'portal');
    }

    @PlanModule('custom_domain')
    @Patch('current/portal-domain')
    @UseGuards(TenantGuard)
    async setPortalDomain(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(customDomainInputSchema)) input: CustomDomainInput,
    ): Promise<TenantDomain> {
        this.assertAdmin(req);
        const domain = await this.domains.set(req.tenant!.tenantId, input.domain, 'portal');
        await this.audit.log({
            tenantId: req.tenant!.tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.portal_domain_change',
            targetType: 'workspace',
            targetLabel: input.domain,
        });
        return domain;
    }

    @Delete('current/portal-domain')
    @UseGuards(TenantGuard)
    async clearPortalDomain(@Req() req: FastifyRequest): Promise<TenantDomain> {
        this.assertAdmin(req);
        const domain = await this.domains.clear(req.tenant!.tenantId, 'portal');
        await this.audit.log({
            tenantId: req.tenant!.tenantId,
            userId: req.authUserId ?? null,
            action: 'workspace.portal_domain_change',
            targetType: 'workspace',
            targetLabel: '(sin dominio del portal)',
        });
        return domain;
    }

    @PlanModule('custom_domain')
    @Post('current/portal-domain/verify')
    @HttpCode(200)
    @UseGuards(TenantGuard)
    async verifyPortalDomain(@Req() req: FastifyRequest): Promise<DomainVerifyResult> {
        this.assertAdmin(req);
        const result = await this.domains.verify(req.tenant!.tenantId, 'portal');
        if (result.verified) {
            await this.audit.log({
                tenantId: req.tenant!.tenantId,
                userId: req.authUserId ?? null,
                action: 'workspace.portal_domain_verified',
                targetType: 'workspace',
                targetLabel: result.domain.domain ?? '',
            });
        }
        return result;
    }

    @PlanModule('custom_domain')
    @Get('current/portal-domain/dns')
    @UseGuards(TenantGuard)
    async portalDomainDnsReport(@Req() req: FastifyRequest): Promise<DomainDnsReport> {
        this.assertAdmin(req);
        const report = await this.domains.dnsReport(req.tenant!.tenantId, 'portal');
        if (!report) {
            throw new NotFoundException({
                code: 'domain_not_configured',
                message: 'Configura primero el dominio del portal',
                data: { status: 404 },
            });
        }
        return report;
    }

    /** Correo de prueba por el transporte del tenant (sin cola: error visible). */
    @Post('current/smtp/test')
    @HttpCode(200)
    @UseGuards(TenantGuard)
    async testSmtp(@Req() req: FastifyRequest): Promise<{ ok: boolean; error?: string }> {
        this.assertAdmin(req);
        const session = await this.auth.me(req.authUserId!);
        const to = session.user.email;
        try {
            await this.mail.sendNow({
                tenantId: req.tenant!.tenantId,
                to,
                subject: 'Correo de prueba de tu empresa',
                text: 'Si recibiste este correo, la forma de envío que configuró tu empresa está funcionando.',
            });
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
    }

    /**
     * Diagnóstico de conectividad (v0.1.151): prueba los puertos SMTP DESDE EL
     * SERVIDOR y explica qué está pasando. "Connection timeout" no le sirve a
     * nadie; esto distingue host mal escrito, puerto equivocado, TLS mal
     * elegido y —la causa nº 1— el VPS bloqueando el correo saliente.
     *
     * Acepta host/puerto en el body para poder diagnosticar lo que hay escrito
     * en el formulario, sin tener que guardar una config rota primero.
     */
    @Post('current/smtp/diagnose')
    @HttpCode(200)
    @UseGuards(TenantGuard)
    async diagnoseSmtp(
        @Req() req: FastifyRequest,
        @Body(new ZodValidationPipe(smtpDiagnoseInputSchema)) input: SmtpDiagnoseInput,
    ): Promise<SmtpDiagnostic> {
        this.assertAdmin(req);
        const saved = await this.smtp.get(req.tenant!.tenantId);
        const host = (input.host ?? saved.host).trim();
        if (!host) {
            throw new NotFoundException({
                code: 'smtp_not_configured',
                message: 'Escribe primero el host del servidor SMTP',
                data: { status: 404 },
            });
        }
        return this.smtpProbe.diagnose({
            host,
            port: input.port ?? saved.port ?? 587,
            secure: input.secure ?? saved.secure,
        });
    }
}
