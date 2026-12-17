import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import type Redis from 'ioredis';
import {
    brandingSchema,
    customDomainInputSchema,
    DEFAULT_PLATFORM_APP_NAME,
    parsePlatformBrand,
    type DomainDnsReport,
    type DomainKind,
    type DomainVerifyResult,
    type PlatformDomain,
    type PlatformDomainKind,
    type PlatformDomains,
    type PublicBoot,
    type RetiredDomain,
    type SiteProbe,
    siteProbeSchema,
    type TenantDomain,
} from '@imagina-base/shared';
import { and, eq, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { ENV, type Env } from '../config/env';
import { DRIZZLE, type Db } from '../db/client';
import { shops, tenants } from '../db/schema';
import { FilesService } from '../files/files.service';
import { agencyBrandFromRow, agencyOf, readManifestBrandToken } from '../agency/agency-brand';
import { AuthService } from '../auth/auth.service';
import { tenantBoundToHost } from '../auth/host-tenant';
import { PLATFORM_BRAND_KEY } from '../brand/platform-brand.service';
import { safeWebhookFetch } from '../common/safe-fetch';
import { REDIS } from '../redis/redis.module';
import { MailService } from '../mail/mail.service';
import { domainOperatorNotice, type DomainOperatorEvent } from './domain-notice';
import { planModuleOff } from '../billing/plan-module-gate';

/**
 * Dominio personalizado por tenant (ADR-S17, white-label completo).
 *
 * Dos niveles de entrada white-label a la app:
 * - Subdominio automático `slug.PUBLIC_BASE_DOMAIN` (si el operador configuró
 *   la base) — no requiere nada del cliente.
 * - Dominio propio (`crm.acme.com`): el cliente crea un CNAME hacia la
 *   plataforma y Caddy emite el certificado on-demand (el endpoint `ask`
 *   valida contra este service que el dominio esté registrado).
 *
 * La resolución Host→tenant corre SIN sesión (boot público) sobre la conexión
 * base: `tenants` no tiene RLS por tenant y sólo exponemos datos de marca.
 */
/** El tenant del Host (el boot público le suma la marca de la plataforma). */
export type HostBoot = Pick<PublicBoot, 'tenant'>;

/** v0.1.423 — La tienda que se atiende en un dominio propio. */
export interface ShopHost {
    shopId: number;
    tenantId: number;
    token: string;
    domain: string;
}

/** Cada cuánto se relee la lista de dominios de las tiendas (otros servidores la cambian). */
const SHOP_DOMAINS_TTL_MS = 60_000;
/** Cuánto se recuerda que un dominio por el que preguntó Caddy no es de nadie. */
const UNSERVABLE_TTL_MS = 30_000;
const UNSERVABLE_MAX = 10_000;

@Injectable()
export class DomainsService {
    constructor(
        @Inject(DRIZZLE) private readonly db: Db,
        @Inject(ENV) private readonly env: Env,
        private readonly files: FilesService,
        @Optional() @Inject(REDIS) private readonly redis?: Redis,
        @Optional() private readonly mail?: MailService,
        @Optional() private readonly auth?: AuthService,
    ) {}

    /**
     * Auditoría 2026-12 — Los dominios verificados de las tiendas, en memoria
     * (ver `isShopDomain`), y los que Caddy preguntó y no son de nadie, unos
     * segundos (ver `isServableDomain`).
     */
    private shopDomains: { hosts: Set<string>; at: number } | null = null;
    private shopDomainsLoad: Promise<Set<string>> | null = null;
    private shopDomainsGen = 0;
    private readonly unservable = new Map<string, number>();

    /**
     * v0.1.450 (ADR-S108) — AuthService no puede depender de este servicio
     * (este módulo importa el de auth): se le registra cómo resolver el nombre
     * y la dirección de los correos de la cuenta.
     */
    onModuleInit(): void {
        this.auth?.registerAccountBrandResolver((q) => this.accountBrand(q));
    }

    /**
     * v0.1.450 — Nombre y dirección para los correos de la CUENTA (invitación,
     * recuperar la contraseña, confirmar el correo, segundo factor):
     * - pedido desde el dominio de una empresa → esa empresa y ese dominio;
     * - una empresa cliente de una agencia → la marca de la agencia (nunca la
     *   de la plataforma) y el dominio de la agencia si lo tiene;
     * - una empresa con nombre de app propio → ese nombre;
     * - si no, el nombre de la plataforma (Plataforma → Marca).
     */
    async accountBrand(q: { tenantId?: number | null; host?: string }): Promise<{ name: string; base: string }> {
        const fallbackBase = this.env.APP_BASE_URL.replace(/\/+$/, '');
        const hostTenant = q.host ? await tenantBoundToHost(this.db, this.env, q.host) : null;
        const tenantId = hostTenant ?? q.tenantId ?? null;
        let base = fallbackBase;
        if (hostTenant !== null) {
            const h = this.normalizeHost(q.host);
            if (h) base = `https://${h}`;
        } else if (tenantId !== null) {
            base = (await this.baseUrlFor(tenantId, 'app').catch(() => fallbackBase)).replace(/\/+$/, '');
        }
        if (tenantId !== null) {
            const agency = await agencyOf(this.db, tenantId);
            if (agency) {
                const inh = agencyBrandFromRow(agency, this.files, 60);
                return { name: inh.app_name ?? inh.name, base };
            }
            const [row] = await this.db.select({ name: tenants.name, settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
            const parsed = brandingSchema.safeParse((row?.settings as Record<string, unknown> | null)?.branding ?? {});
            const appName = parsed.success ? parsed.data.app_name : null;
            if (appName) return { name: appName, base };
            // En el dominio propio de una empresa, nunca el nombre de la plataforma.
            if (hostTenant !== null && row) return { name: row.name, base };
        }
        return { name: await this.platformName(), base };
    }

    private async platformName(): Promise<string> {
        try {
            const raw = await this.redis?.get(PLATFORM_BRAND_KEY);
            if (raw) return parsePlatformBrand(JSON.parse(raw)).app_name?.trim() || DEFAULT_PLATFORM_APP_NAME;
        } catch {
            // sin Redis: el de fábrica
        }
        return DEFAULT_PLATFORM_APP_NAME;
    }

    /** Base de subdominios (o null si el operador no la configuró). */
    baseDomain(): string | null {
        return this.env.PUBLIC_BASE_DOMAIN !== '' ? this.env.PUBLIC_BASE_DOMAIN : null;
    }

    /** Host destino del CNAME del cliente (base, o el host de APP_BASE_URL). */
    targetHost(): string {
        return this.baseDomain() ?? new URL(this.env.APP_BASE_URL).hostname.toLowerCase();
    }

    /** Normaliza un Host de request: sin puerto, minúsculas, sin punto final. */
    private normalizeHost(raw: string | undefined): string | null {
        if (!raw) return null;
        const host = raw.split(',')[0]!.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
        return host !== '' ? host : null;
    }

    /**
     * Host de la request → tenant white-label (boot público, sin sesión).
     * `tenant: null` = dominio de la plataforma (o desconocido): marca default.
     */
    async resolveHost(rawHost: string | undefined): Promise<HostBoot> {
        const host = this.normalizeHost(rawHost);
        if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return { tenant: null };

        const base = this.baseDomain();
        if (host === base || host === this.targetHost()) return { tenant: null };

        const cols = {
            id: tenants.id,
            slug: tenants.slug,
            name: tenants.name,
            settings: tenants.settings,
            archivedAt: tenants.archivedAt,
            portalDomain: tenants.portalDomain,
            isAgency: tenants.isAgency,
            agencyId: tenants.agencyId,
        };
        // 1) Dominio propio exacto: el del equipo o el del portal del cliente.
        let [row] = await this.db
            .select(cols)
            .from(tenants)
            .where(or(eq(tenants.customDomain, host), eq(tenants.portalDomain, host)))
            .limit(1);
        // v0.1.338 (ADR-S87) — plan sin «Dominio propio»: el dominio no se
        // atiende (ni boot con su marca ni certificado). Se conserva guardado.
        if (row && (await planModuleOff(this.db, row.id, 'custom_domain'))) row = undefined;

        // 2) Subdominio automático `slug.base` (un solo label extra).
        if (!row && base && host.endsWith(`.${base}`)) {
            const slug = host.slice(0, -(base.length + 1));
            if (/^[a-z0-9-]+$/.test(slug)) {
                [row] = await this.db.select(cols).from(tenants).where(eq(tenants.slug, slug)).limit(1);
            }
        }
        if (!row || row.archivedAt !== null) return { tenant: null };
        return { tenant: await this.bootTenant(row, row.portalDomain === host ? 'portal' : 'app') };
    }

    /**
     * v0.1.289 — La empresa de la pantalla de entrar del portal: la del dominio
     * (si se entró por uno de sus dominios) o, en el dominio de la plataforma,
     * la del parámetro `?empresa=` del enlace de entrada. El dominio SIEMPRE
     * gana: en el dominio de Acme un `?empresa=otra` no cambia de empresa.
     */
    async resolvePortalTenant(rawHost: string | undefined, slug?: string | null): Promise<HostBoot> {
        const byHost = await this.resolveHost(rawHost);
        if (byHost.tenant || !slug) return byHost;
        // En el dominio propio de una empresa que no se resolvió (archivada,
        // por ejemplo) no se acepta otra por parámetro.
        if (await this.isCustomDomainHost(rawHost)) return { tenant: null };
        const clean = slug.trim().toLowerCase();
        if (!/^[a-z0-9_-]{1,63}$/.test(clean)) return { tenant: null };
        const [row] = await this.db
            .select({ id: tenants.id, slug: tenants.slug, name: tenants.name, settings: tenants.settings, archivedAt: tenants.archivedAt })
            .from(tenants)
            .where(eq(tenants.slug, clean))
            .limit(1);
        if (!row || row.archivedAt !== null) return { tenant: null };
        return { tenant: await this.bootTenant(row, 'portal') };
    }

    private async bootTenant(
        row: { id: number; slug: string; name: string; settings: unknown; isAgency?: boolean; agencyId?: number | null },
        surface: 'app' | 'portal',
    ): Promise<NonNullable<PublicBoot['tenant']>> {
        const parsed = brandingSchema.safeParse((row.settings as Record<string, unknown> | null)?.branding ?? {});
        const b = parsed.success ? parsed.data : brandingSchema.parse({});
        // v0.1.450 (ADR-S108) — la pantalla de entrar del EQUIPO de una
        // empresa cliente lleva la marca de su agencia (el portal sigue con la
        // marca propia de la empresa: lo ven sus clientes, no su equipo).
        const agency = surface === 'app' && row.agencyId ? await agencyOf(this.db, row.id) : null;
        if (agency) {
            const inh = agencyBrandFromRow(agency, this.files, 3600);
            return {
                id: row.id,
                slug: row.slug,
                name: row.name,
                app_name: inh.app_name ?? inh.name,
                primary_color: inh.primary_color,
                app_bar_color: inh.app_bar_color,
                logo_url: inh.logo_url,
                surface,
                is_agency: false,
                white_label: true,
            };
        }
        return {
            id: row.id,
            slug: row.slug,
            name: row.name,
            app_name: b.app_name,
            primary_color: b.primary_color,
            app_bar_color: b.app_bar_color,
            // URL firmada: el visitante todavía no tiene sesión.
            logo_url: b.logo_file_id !== null ? this.files.signedUrl(row.id, b.logo_file_id, 3600) : null,
            surface,
            is_agency: row.isAgency === true,
            white_label: false,
        };
    }

    /**
     * v0.1.450 (ADR-S108) — El manifiesto de la app instalable pedido con la
     * llave firmada de una empresa cliente (`?b=`): lleva el nombre y el color
     * de su AGENCIA, así quien instala la app desde la dirección de la
     * plataforma no ve el nombre de la plataforma. Sólo nombre y color (lo
     * mismo que dice la pantalla de entrar del dominio de la agencia).
     */
    async agencyManifestBrand(
        rawToken: unknown,
    ): Promise<{ name: string; app_name: string | null; primary_color: string | null; app_bar_color: string | null } | null> {
        const tenantId = readManifestBrandToken(this.files, rawToken);
        if (tenantId === null) return null;
        const agency = await agencyOf(this.db, tenantId);
        if (!agency) return null;
        const inh = agencyBrandFromRow(agency, this.files, 60);
        return { name: inh.name, app_name: inh.app_name, primary_color: inh.primary_color, app_bar_color: inh.app_bar_color };
    }

    /**
     * v0.1.241 — ¿el host es el dominio PROPIO de alguna empresa (el del equipo
     * o el del portal, v0.1.245)? Ese dominio lo controla ella (puede apuntarlo a otro servidor), así que nada de lo que
     * se abra ahí puede ver datos de otras empresas.
     */
    async isCustomDomainHost(rawHost: string | undefined): Promise<boolean> {
        const host = this.normalizeHost(rawHost);
        if (!host) return false;
        const [row] = await this.db
            .select({ id: tenants.id })
            .from(tenants)
            .where(or(eq(tenants.customDomain, host), eq(tenants.portalDomain, host)))
            .limit(1);
        if (row) return true;
        // v0.1.423 — el dominio de una tienda también lo controla la empresa.
        const [shop] = await this.db.select({ id: shops.id }).from(shops).where(eq(shops.customDomain, host)).limit(1);
        return shop !== undefined;
    }

    /**
     * ¿Emitimos certificado para este dominio? (endpoint `ask` del
     * `on_demand_tls` de Caddy). Acepta la base, subdominios `slug.base` de
     * tenants vivos y dominios propios registrados. Todo lo demás → no.
     */
    async isServableDomain(rawDomain: string | undefined): Promise<boolean> {
        const host = this.normalizeHost(rawDomain);
        if (!host) return false;
        if (host === this.targetHost() || host === this.baseDomain()) return true;
        // Auditoría 2026-12 — Caddy pregunta en CADA conexión TLS con un nombre
        // que no tiene certificado: cualquiera puede mandar miles de nombres
        // inventados. El «no» se recuerda unos segundos (y se olvida al
        // verificar ese dominio en este servidor).
        const until = this.unservable.get(host);
        if (until !== undefined) {
            if (until > Date.now()) return false;
            this.unservable.delete(host);
        }
        const resolved = await this.resolveHost(host);
        if (resolved.tenant !== null) return true;
        if ((await this.resolveShopHost(host)) !== null) return true;
        if (this.unservable.size >= UNSERVABLE_MAX) {
            const oldest = this.unservable.keys().next().value;
            if (oldest !== undefined) this.unservable.delete(oldest);
        }
        this.unservable.set(host, Date.now() + UNSERVABLE_TTL_MS);
        return false;
    }

    /**
     * Auditoría 2026-12 — ¿El host es el dominio verificado de alguna tienda?
     * Sin ir a la base en cada pedido: la lista (pocas filas) se guarda en
     * memoria y se relee cada minuto, o apenas se verifica o se quita un
     * dominio en este servidor (`forgetShopDomains`). Cada `/` de la app pasa
     * por aquí con el Host que mande el visitante: un Host inventado ya no
     * consulta la base ni ocupa la caché de las páginas públicas.
     */
    async isShopDomain(rawHost: string | undefined): Promise<boolean> {
        const host = this.normalizeHost(rawHost);
        if (!host) return false;
        return (await this.shopDomainSet()).has(host);
    }

    /** Se verificó o se quitó el dominio de una tienda: la lista se relee en el próximo pedido. */
    forgetShopDomains(): void {
        this.shopDomainsGen++;
        this.shopDomains = null;
        this.shopDomainsLoad = null;
    }

    private async shopDomainSet(): Promise<Set<string>> {
        const cur = this.shopDomains;
        if (cur && Date.now() - cur.at < SHOP_DOMAINS_TTL_MS) return cur.hosts;
        // Una sola lectura a la vez, la compartan los pedidos que lleguen.
        this.shopDomainsLoad ??= this.loadShopDomains();
        try {
            return await this.shopDomainsLoad;
        } catch (err) {
            // La base no contestó: la lista anterior sirve mientras tanto.
            if (cur) return cur.hosts;
            throw err;
        }
    }

    private async loadShopDomains(): Promise<Set<string>> {
        const gen = this.shopDomainsGen;
        try {
            const rows = await this.db.select({ domain: shops.customDomain }).from(shops).where(isNotNull(shops.customDomain));
            const hosts = new Set(rows.map((r) => (r.domain ?? '').toLowerCase()).filter((d) => d !== ''));
            // Si mientras tanto cambió un dominio, esta lectura ya es vieja: no se guarda.
            if (gen === this.shopDomainsGen) this.shopDomains = { hosts, at: Date.now() };
            return hosts;
        } finally {
            if (gen === this.shopDomainsGen) this.shopDomainsLoad = null;
        }
    }

    // ── v0.1.423: el dominio propio de una TIENDA ───────────────────────────

    /**
     * Host → la tienda que se atiende ahí (sin sesión). Sólo una tienda
     * publicada, sin suspender, de una empresa viva cuyo plan incluye la
     * tienda y el dominio propio. `null` = no es el dominio de ninguna tienda.
     */
    async resolveShopHost(rawHost: string | undefined): Promise<ShopHost | null> {
        const host = this.normalizeHost(rawHost);
        if (!host || host === this.targetHost() || host === this.baseDomain()) return null;
        if (!(await this.isShopDomain(host))) return null;
        const [row] = await this.db
            .select({
                id: shops.id,
                tenantId: shops.tenantId,
                token: shops.token,
                enabled: shops.enabled,
                suspendedAt: shops.suspendedAt,
                archivedAt: tenants.archivedAt,
            })
            .from(shops)
            .innerJoin(tenants, eq(tenants.id, shops.tenantId))
            .where(eq(shops.customDomain, host))
            .limit(1);
        if (!row || !row.enabled || row.suspendedAt !== null || row.archivedAt !== null) return null;
        if ((await planModuleOff(this.db, row.tenantId, 'custom_domain')) || (await planModuleOff(this.db, row.tenantId, 'shop'))) return null;
        return { shopId: row.id, tenantId: row.tenantId, token: row.token, domain: host };
    }

    private async shopRow(tenantId: number, shopId: number) {
        const [row] = await this.db
            .select({ id: shops.id, name: shops.name, domain: shops.customDomain, settings: shops.settings })
            .from(shops)
            .where(and(eq(shops.id, shopId), eq(shops.tenantId, tenantId)))
            .limit(1);
        return row ?? null;
    }

    /** Estado del dominio de una tienda (la misma forma que el de la empresa). */
    async getForShop(tenantId: number, shopId: number): Promise<TenantDomain | null> {
        const row = await this.shopRow(tenantId, shopId);
        if (!row) return null;
        const claim = readClaim(row.settings, 'app');
        return {
            domain: row.domain ?? null,
            base_domain: null,
            subdomain: null,
            target: this.targetHost(),
            pending: claim ? { domain: claim.domain, txt_name: txtName(claim.domain), txt_value: txtValue(claim.token) } : null,
        };
    }

    /**
     * Pide un dominio para la tienda. Como el de la empresa (SEC-32): queda
     * PENDIENTE hasta que aparezca el TXT. No puede ser el dominio del equipo
     * ni el del portal de la misma empresa.
     */
    async setShop(tenantId: number, shopId: number, rawDomain: string): Promise<TenantDomain | null> {
        const { domain } = customDomainInputSchema.parse({ domain: rawDomain });
        const base = this.baseDomain();
        if (domain === this.targetHost() || (base && (domain === base || domain.endsWith(`.${base}`)))) {
            throw new BadRequestException({
                code: 'domain_reserved',
                message: `Ese dominio es de la plataforma. Usa uno TUYO (por ejemplo tienda.tuempresa.com).`,
                data: { status: 400 },
            });
        }
        const row = await this.shopRow(tenantId, shopId);
        if (!row) return null;
        const [tenant] = await this.db
            .select({ app: tenants.customDomain, portal: tenants.portalDomain, settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const taken = [tenant?.app, tenant?.portal, readClaim(tenant?.settings, 'app')?.domain, readClaim(tenant?.settings, 'portal')?.domain];
        const siblings = await this.db
            .select({ id: shops.id, domain: shops.customDomain, settings: shops.settings })
            .from(shops)
            .where(and(eq(shops.tenantId, tenantId), ne(shops.id, shopId)));
        if (siblings.some((r) => r.domain === domain || readClaim(r.settings, 'app')?.domain === domain)) {
            throw new BadRequestException({
                code: 'domain_in_use_other_kind',
                message: 'Ese dominio ya es el de otra de tus tiendas. Cada tienda necesita el suyo.',
                data: { status: 400 },
            });
        }
        if (taken.includes(domain)) {
            throw new BadRequestException({
                code: 'domain_in_use_other_kind',
                message: 'Ese dominio ya es el de tu equipo o el del portal de tus clientes. La tienda necesita uno distinto (por ejemplo tienda.tuempresa.com).',
                data: { status: 400 },
            });
        }
        if (row.domain === domain) return this.getForShop(tenantId, shopId);
        const current = readClaim(row.settings, 'app');
        const token = current?.domain === domain ? current.token : randomBytes(16).toString('hex');
        const settings = { ...(row.settings ?? {}), [claimKey('app')]: { domain, token, requested_at: new Date().toISOString() } };
        await this.db.update(shops).set({ settings, updatedAt: new Date() }).where(and(eq(shops.id, shopId), eq(shops.tenantId, tenantId)));
        return this.getForShop(tenantId, shopId);
    }

    /** Busca el TXT; si está, el dominio pasa a la tienda (y deja de ser de cualquier otra). */
    async verifyShop(tenantId: number, shopId: number): Promise<DomainVerifyResult | null> {
        const row = await this.shopRow(tenantId, shopId);
        if (!row) return null;
        const claim = readClaim(row.settings, 'app');
        const state = async () => (await this.getForShop(tenantId, shopId))!;
        if (!claim) return { verified: false, status: 'missing', domain: await state() };
        let values: string[];
        try {
            values = (await this.resolveTxt(txtName(claim.domain))).map((chunks) => chunks.join(''));
        } catch (err) {
            const code = (err as NodeJS.ErrnoException).code;
            return { verified: false, status: code === 'ENOTFOUND' || code === 'ENODATA' ? 'missing' : 'unknown', domain: await state() };
        }
        if (!values.includes(txtValue(claim.token))) {
            const status = values.some((v) => v.startsWith('imagina-verify=')) ? 'mismatch' : 'missing';
            return { verified: false, status, domain: await state() };
        }
        await this.db.transaction(async (tx) => {
            // Quien probó ser dueño se lo lleva, sea donde fuere que estaba.
            await tx.update(tenants).set({ customDomain: null, updatedAt: new Date() }).where(eq(tenants.customDomain, claim.domain));
            await tx.update(tenants).set({ portalDomain: null, updatedAt: new Date() }).where(eq(tenants.portalDomain, claim.domain));
            await tx.update(shops).set({ customDomain: null, updatedAt: new Date() }).where(and(eq(shops.customDomain, claim.domain), ne(shops.id, shopId)));
            const settings = { ...(row.settings ?? {}) } as Record<string, unknown>;
            delete settings[claimKey('app')];
            await tx.update(shops).set({ customDomain: claim.domain, settings, updatedAt: new Date() }).where(eq(shops.id, shopId));
        });
        this.forgetShopDomains();
        this.unservable.delete(claim.domain);
        await this.redis?.hdel(RETIRED_KEY, claim.domain).catch(() => undefined);
        await this.forgetShopServing(shopId, claim.domain);
        await this.notifyOperators({ type: 'verified', tenantId, kind: 'shop', shopName: row.name, domain: claim.domain });
        return { verified: true, status: 'ok', domain: await state() };
    }

    /** Quita el dominio de la tienda y el pedido pendiente (la dirección de la plataforma sigue). */
    async clearShop(tenantId: number, shopId: number): Promise<TenantDomain | null> {
        const row = await this.shopRow(tenantId, shopId);
        if (!row) return null;
        const settings = { ...(row.settings ?? {}) } as Record<string, unknown>;
        delete settings[claimKey('app')];
        await this.db.update(shops).set({ customDomain: null, settings, updatedAt: new Date() }).where(and(eq(shops.id, shopId), eq(shops.tenantId, tenantId)));
        this.forgetShopDomains();
        if (row.domain) {
            await this.forgetShopServing(shopId, row.domain);
            const [tenant] = await this.db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
            await this.retire(row.domain, tenant?.name ?? row.name);
            await this.notifyOperators({ type: 'removed', tenantId, kind: 'shop', shopName: row.name, domain: row.domain });
        }
        return this.getForShop(tenantId, shopId);
    }

    /**
     * ¿El dominio llega a ESTA plataforma y el servidor web ya manda al API lo
     * que no es un archivo? `/_imagina/site` por el propio dominio tiene que
     * contestar con el id de la tienda. Inyectable para los tests.
     */
    probeShopServing: (shopId: number, domain: string) => Promise<boolean> = async (shopId, domain) => {
        const probe = await this.probeSite(`https://${domain}`);
        return probe?.shop_id === shopId;
    };

    /**
     * El sondeo de `/_imagina/site` (null = no contestó el API: no hay
     * dominio, no hay certificado o el servidor web todavía manda todo al SPA).
     */
    probeSite: (origin: string) => Promise<SiteProbe | null> = async (origin) => {
        try {
            const res = await safeWebhookFetch(`${origin.replace(/\/$/, '')}/_imagina/site`, { method: 'GET', timeoutMs: 4000, captureBody: true });
            if (res.status !== 200 || !res.body) return null;
            const parsed = siteProbeSchema.safeParse(JSON.parse(res.body));
            return parsed.success ? parsed.data : null;
        } catch {
            return null;
        }
    };

    async isShopServing(shopId: number, domain: string): Promise<boolean> {
        const key = `domserve:shop:${shopId}:${domain}`;
        const cached = await this.redis?.get(key).catch(() => null);
        if (cached === '1' || cached === '0') return cached === '1';
        const ok = await this.probeShopServing(shopId, domain);
        await this.redis?.set(key, ok ? '1' : '0', 'EX', ok ? 600 : 120).catch(() => undefined);
        return ok;
    }

    async forgetShopServing(shopId: number, domain: string | null | undefined): Promise<void> {
        if (domain) await this.redis?.del(`domserve:shop:${shopId}:${domain}`).catch(() => undefined);
    }

    /** Apuntamiento en vivo + si ya responde (sin caché). */
    async shopDnsReport(tenantId: number, shopId: number): Promise<DomainDnsReport | null> {
        const state = await this.getForShop(tenantId, shopId);
        if (!state) return null;
        const report = await this.dnsRecord(state);
        if (!report || !state.domain || state.pending) return report;
        await this.forgetShopServing(shopId, state.domain);
        return { ...report, serving: (await this.isShopServing(shopId, state.domain)) ? 'ok' : 'no' };
    }

    /** La dirección pública de la tienda: su dominio si ya responde. */
    async shopSiteUrl(shopId: number, domain: string | null): Promise<string | null> {
        if (!domain) return null;
        return (await this.isShopServing(shopId, domain)) ? `https://${domain}` : null;
    }

    /**
     * Resolución de TXT (inyectable en los tests). Servidores públicos, no
     * los del sistema: un DNS local con caché vieja no debe decidir.
     */
    resolveTxt: (name: string) => Promise<string[][]> = (name) => {
        const resolver = new Resolver({ timeout: 2000, tries: 1 });
        resolver.setServers(['1.1.1.1', '8.8.8.8']);
        return resolver.resolveTxt(name);
    };

    /** Columna y clave del pedido pendiente según el tipo de dominio. */
    private column(kind: DomainKind) {
        return kind === 'portal' ? tenants.portalDomain : tenants.customDomain;
    }

    /** Estado del dominio del workspace + datos para las instrucciones. */
    async getForTenant(tenantId: number, kind: DomainKind = 'app'): Promise<TenantDomain> {
        const [row] = await this.db
            .select({ domain: this.column(kind), slug: tenants.slug, settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const base = this.baseDomain();
        const claim = readClaim(row?.settings, kind);
        return {
            domain: row?.domain ?? null,
            base_domain: base,
            subdomain: base && row ? `${row.slug}.${base}` : null,
            target: this.targetHost(),
            pending: claim
                ? { domain: claim.domain, txt_name: txtName(claim.domain), txt_value: txtValue(claim.token) }
                : null,
        };
    }

    /**
     * Pide un dominio propio (admin). SEC-32 (v0.1.228): pedir NO es tener.
     * Antes el dominio quedaba activo apenas se escribía — y como es único,
     * cualquier empresa podía "reservar" el dominio de otra y dejarla afuera
     * (o emitir magic links con él). Ahora queda PENDIENTE hasta que aparezca
     * en su DNS el TXT con el código de ESTA empresa; recién ahí se activa
     * (y si otra lo tenía, pasa a quien probó ser dueño).
     *
     * v0.1.245 — `kind` elige el dominio del equipo o el del portal del
     * cliente. Los dos de una misma empresa no pueden ser el mismo: uno abre
     * la app del equipo y el otro el portal.
     */
    async set(tenantId: number, rawDomain: string, kind: DomainKind = 'app'): Promise<TenantDomain> {
        const { domain } = customDomainInputSchema.parse({ domain: rawDomain });

        // Reservados: la base de la plataforma y sus subdominios (esos se
        // resuelven por slug), y el host principal de la app.
        const base = this.baseDomain();
        if (domain === this.targetHost() || (base && (domain === base || domain.endsWith(`.${base}`)))) {
            throw new BadRequestException({
                code: 'domain_reserved',
                message: `Los subdominios de ${base ?? this.targetHost()} son automáticos (${'slug'}.${base ?? '...'}) — configura aquí solo un dominio TUYO`,
                data: { status: 400 },
            });
        }

        const [row] = await this.db
            .select({ app: tenants.customDomain, portal: tenants.portalDomain, settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const other = kind === 'portal' ? row?.app : row?.portal;
        const otherClaim = readClaim(row?.settings, kind === 'portal' ? 'app' : 'portal');
        if (other === domain || otherClaim?.domain === domain) {
            throw new BadRequestException({
                code: 'domain_in_use_other_kind',
                message:
                    kind === 'portal'
                        ? 'Ese dominio ya es el de tu equipo. El portal de clientes necesita uno distinto (por ejemplo clientes.tuempresa.com).'
                        : 'Ese dominio ya es el del portal de tus clientes. El equipo necesita uno distinto.',
                data: { status: 400 },
            });
        }
        // v0.1.423 — tampoco el de una tienda de la misma empresa.
        const shopRows = await this.db
            .select({ domain: shops.customDomain, settings: shops.settings })
            .from(shops)
            .where(eq(shops.tenantId, tenantId));
        if (shopRows.some((r) => r.domain === domain || readClaim(r.settings, 'app')?.domain === domain)) {
            throw new BadRequestException({
                code: 'domain_in_use_other_kind',
                message: 'Ese dominio ya es el de una de tus tiendas. Usa uno distinto.',
                data: { status: 400 },
            });
        }
        if ((kind === 'portal' ? row?.portal : row?.app) === domain) return this.getForTenant(tenantId, kind);
        const current = readClaim(row?.settings, kind);
        // Pedir el MISMO dominio otra vez conserva el código (el cliente ya
        // pudo haber creado el TXT).
        const token = current?.domain === domain ? current.token : randomBytes(16).toString('hex');
        await this.writeClaim(tenantId, row?.settings, kind, { domain, token, requested_at: new Date().toISOString() });
        return this.getForTenant(tenantId, kind);
    }

    /**
     * Busca el TXT del dominio pedido. Si está, el dominio queda activo para
     * esta empresa (y deja de estarlo para cualquier otra que lo tuviera, sea
     * como dominio del equipo o del portal).
     */
    async verify(tenantId: number, kind: DomainKind = 'app'): Promise<DomainVerifyResult> {
        const [row] = await this.db
            .select({ settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const claim = readClaim(row?.settings, kind);
        if (!claim) {
            return { verified: false, status: 'missing', domain: await this.getForTenant(tenantId, kind) };
        }
        let values: string[];
        try {
            values = (await this.resolveTxt(txtName(claim.domain))).map((chunks) => chunks.join(''));
        } catch (err) {
            const code = (err as NodeJS.ErrnoException).code;
            const status = code === 'ENOTFOUND' || code === 'ENODATA' ? 'missing' : 'unknown';
            return { verified: false, status, domain: await this.getForTenant(tenantId, kind) };
        }
        const expected = txtValue(claim.token);
        if (!values.includes(expected)) {
            const status = values.some((v) => v.startsWith('imagina-verify=')) ? 'mismatch' : 'missing';
            return { verified: false, status, domain: await this.getForTenant(tenantId, kind) };
        }
        await this.db.transaction(async (tx) => {
            // Quien probó ser dueño se lo lleva: el que lo tenía lo pierde, en
            // la columna que fuera (un dominio no sirve a dos empresas).
            await tx
                .update(tenants)
                .set({ customDomain: null, updatedAt: new Date() })
                .where(and(eq(tenants.customDomain, claim.domain), ne(tenants.id, tenantId)));
            await tx
                .update(tenants)
                .set({ portalDomain: null, updatedAt: new Date() })
                .where(and(eq(tenants.portalDomain, claim.domain), ne(tenants.id, tenantId)));
            // v0.1.423 — y si era el dominio de una tienda, deja de serlo.
            await tx.update(shops).set({ customDomain: null, updatedAt: new Date() }).where(eq(shops.customDomain, claim.domain));
            const settings = { ...(row?.settings ?? {}) } as Record<string, unknown>;
            delete settings[claimKey(kind)];
            await tx
                .update(tenants)
                .set({
                    ...(kind === 'portal' ? { portalDomain: claim.domain } : { customDomain: claim.domain }),
                    settings,
                    updatedAt: new Date(),
                })
                .where(eq(tenants.id, tenantId));
        });
        // Pudo ser el dominio de una tienda (dejó de serlo) y Caddy pudo haber
        // preguntado por él antes de verificarlo.
        this.forgetShopDomains();
        this.unservable.delete(claim.domain);
        // Vuelve a estar en uso: deja de figurar como "para sacar del servidor".
        await this.redis?.hdel(RETIRED_KEY, claim.domain).catch(() => undefined);
        await this.notifyOperators({ type: 'verified', tenantId, kind, domain: claim.domain });
        return { verified: true, status: 'ok', domain: await this.getForTenant(tenantId, kind) };
    }

    /** Quita el dominio propio y el pedido pendiente (la entrada por subdominio/base sigue). */
    async clear(tenantId: number, kind: DomainKind = 'app'): Promise<TenantDomain> {
        const [row] = await this.db
            .select({ settings: tenants.settings, name: tenants.name, domain: this.column(kind) })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const settings = { ...(row?.settings ?? {}) } as Record<string, unknown>;
        delete settings[claimKey(kind)];
        await this.db
            .update(tenants)
            .set({ ...(kind === 'portal' ? { portalDomain: null } : { customDomain: null }), settings, updatedAt: new Date() })
            .where(eq(tenants.id, tenantId));
        if (row?.domain) {
            // v0.1.246 — un dominio que ya estaba activo queda como alias en el
            // servidor web (ServerAvatar): hay que sacarlo, o la renovación del
            // certificado compartido falla cuando el cliente lo deje de apuntar.
            await this.forgetServing(tenantId, row.domain);
            await this.retire(row.domain, row.name);
            await this.notifyOperators({ type: 'removed', tenantId, kind, domain: row.domain });
        }
        return this.getForTenant(tenantId, kind);
    }

    private async writeClaim(tenantId: number, current: unknown, kind: DomainKind, claim: DomainClaim): Promise<void> {
        const settings = { ...((current as Record<string, unknown> | null) ?? {}), [claimKey(kind)]: claim };
        await this.db.update(tenants).set({ settings, updatedAt: new Date() }).where(eq(tenants.id, tenantId));
    }

    /**
     * Origen público del tenant para URLs absolutas en emails (magic links).
     * Para el EQUIPO: dominio propio → `https://dominio`; si no, APP_BASE_URL.
     * Para el PORTAL (v0.1.245): el dominio de sus clientes primero, después
     * el del equipo y por último APP_BASE_URL — sólo dominios VERIFICADOS.
     *
     * El subdominio automático `slug.base` NO se usa en enlaces a propósito:
     * existe sólo si el servidor web lo atiende (DNS y certificado comodín), y
     * un enlace a un host que no responde deja al cliente afuera.
     */
    async baseUrlFor(tenantId: number, surface: DomainKind = 'app'): Promise<string> {
        // v0.1.338 (ADR-S87) — sin «Dominio propio» en el plan, los enlaces salen
        // por la plataforma (o, v0.1.450, por el dominio de su agencia).
        const ownOff = await planModuleOff(this.db, tenantId, 'custom_domain');
        const [row] = await this.db
            .select({ app: tenants.customDomain, portal: tenants.portalDomain, agencyId: tenants.agencyId })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        const candidates: Array<[number, string | null | undefined]> = ownOff
            ? []
            : surface === 'portal'
              ? [[tenantId, row?.portal], [tenantId, row?.app]]
              : [[tenantId, row?.app]];
        // v0.1.450 (ADR-S108) — los enlaces de la APP de una empresa cliente
        // salen por el dominio de su agencia si ella no tiene uno propio (la
        // sesión de ese dominio también sirve para sus clientes). El portal NO:
        // lo ven los clientes de la empresa, no tienen por qué ver la agencia.
        if (surface === 'app' && row?.agencyId) {
            const [agency] = await this.db
                .select({ app: tenants.customDomain, archivedAt: tenants.archivedAt })
                .from(tenants)
                .where(eq(tenants.id, row.agencyId))
                .limit(1);
            if (agency && agency.archivedAt === null && !(await planModuleOff(this.db, row.agencyId, 'custom_domain'))) {
                candidates.push([row.agencyId, agency.app]);
            }
        }
        for (const [owner, domain] of candidates) {
            // Verificado no alcanza: el servidor web tiene que ATENDERLO (en
            // nginx cada dominio se agrega a mano). Un enlace a un dominio que
            // no responde deja al cliente afuera, así que se usa el siguiente.
            if (domain && (await this.isServing(owner, domain))) return `https://${domain}`;
        }
        return this.env.APP_BASE_URL;
    }

    /**
     * v0.1.245 — ¿el dominio llega a ESTA plataforma y a ESTA empresa? Se pide
     * `/api/v1/public/boot` por el propio dominio: tiene que contestar con el
     * id de la empresa. Así se descarta tanto un dominio sin certificado o sin
     * alias en el servidor web como uno que todavía apunta a otro lado.
     * Inyectable para los tests (no salen a la red).
     */
    probeServing: (tenantId: number, domain: string) => Promise<boolean> = async (tenantId, domain) => {
        try {
            const res = await safeWebhookFetch(`https://${domain}/api/v1/public/boot`, {
                method: 'GET',
                timeoutMs: 4000,
                captureBody: true,
            });
            if (res.status !== 200 || !res.body) return false;
            const parsed = JSON.parse(res.body) as { tenant?: { id?: unknown } | null };
            return parsed.tenant?.id === tenantId;
        } catch {
            return false;
        }
    };

    /** `probeServing` con caché (10 min si responde, 2 min si no). */
    async isServing(tenantId: number, domain: string): Promise<boolean> {
        const key = `domserve:${tenantId}:${domain}`;
        const cached = await this.redis?.get(key).catch(() => null);
        if (cached === '1' || cached === '0') return cached === '1';
        const ok = await this.probeServing(tenantId, domain);
        await this.redis?.set(key, ok ? '1' : '0', 'EX', ok ? 600 : 120).catch(() => undefined);
        return ok;
    }

    /** Olvida lo que se sabía de un dominio (al cambiarlo o al comprobarlo a mano). */
    async forgetServing(tenantId: number, domain: string | null | undefined): Promise<void> {
        if (domain) await this.redis?.del(`domserve:${tenantId}:${domain}`).catch(() => undefined);
    }

    /**
     * Verificación EN VIVO del apuntamiento del dominio propio: CNAME →
     * target (o A/AAAA coincidente con el de la plataforma, para apex que no
     * admiten CNAME). Fallo de red = `unknown`, nunca un falso `missing`.
     */
    async dnsReport(tenantId: number, kind: DomainKind = 'app'): Promise<DomainDnsReport | null> {
        const state = await this.getForTenant(tenantId, kind);
        const report = await this.dnsRecord(state);
        if (!report || !state.domain || state.pending) return report;
        // v0.1.245 — con el dominio ya verificado, ¿el servidor lo atiende?
        // (DNS bien apuntado no alcanza: falta el certificado o el alias en el
        // servidor web). Se comprueba en vivo, sin caché.
        await this.forgetServing(tenantId, state.domain);
        return { ...report, serving: (await this.isServing(tenantId, state.domain)) ? 'ok' : 'no' };
    }

    private async dnsRecord(state: TenantDomain): Promise<DomainDnsReport | null> {
        // Mientras está pendiente, el CNAME del dominio PEDIDO también se
        // puede revisar (el cliente arma los dos registros a la vez).
        const domain = state.pending?.domain ?? state.domain;
        if (!domain) return null;
        return this.pointing(domain);
    }

    /** CNAME → target, o A coincidente para un apex. Inyectable en los tests. */
    pointing: (domain: string) => Promise<DomainDnsReport> = async (domain) => {
        const target = this.targetHost();

        const resolver = new Resolver({ timeout: 2000, tries: 1 });
        resolver.setServers(['1.1.1.1', '8.8.8.8']);
        const failed = (err: unknown): boolean => {
            const code = (err as NodeJS.ErrnoException).code;
            return code !== 'ENOTFOUND' && code !== 'ENODATA';
        };

        // 1) CNAME directo (el camino recomendado).
        try {
            const cnames = (await resolver.resolveCname(domain)).map((c) => c.toLowerCase().replace(/\.$/, ''));
            if (cnames.length > 0) {
                return cnames.includes(target)
                    ? { domain, target, type: 'CNAME', status: 'ok', current: cnames[0] }
                    : { domain, target, type: 'CNAME', status: 'partial', current: cnames[0] };
            }
        } catch (err) {
            if (failed(err)) return { domain, target, type: 'CNAME', status: 'unknown' };
        }

        // 2) Sin CNAME (apex): comparamos A del dominio vs A del target.
        try {
            const [theirs, ours] = await Promise.all([resolver.resolve4(domain), resolver.resolve4(target)]);
            if (theirs.length === 0) return { domain, target, type: 'A', status: 'missing' };
            const match = theirs.some((ip) => ours.includes(ip));
            return { domain, target, type: 'A', status: match ? 'ok' : 'partial', current: theirs[0] };
        } catch (err) {
            return { domain, target, type: 'A', status: failed(err) ? 'unknown' : 'missing' };
        }
    };

    // ── v0.1.246: consola del operador (Plataforma → Dominios) ──────────────

    /**
     * Todos los dominios de las empresas, pedidos o verificados, con su estado
     * en vivo. Con ServerAvatar cada uno se agrega a mano como alias: esta es
     * la lista de trabajo del operador. Corre sobre la conexión base (es la
     * consola de plataforma: lee todas las empresas).
     */
    async listForPlatform(): Promise<PlatformDomains> {
        const rows = await this.db
            .select({
                id: tenants.id,
                name: tenants.name,
                slug: tenants.slug,
                app: tenants.customDomain,
                portal: tenants.portalDomain,
                settings: tenants.settings,
            })
            .from(tenants)
            .where(
                and(
                    isNull(tenants.archivedAt),
                    or(
                        sql`${tenants.customDomain} IS NOT NULL`,
                        sql`${tenants.portalDomain} IS NOT NULL`,
                        sql`${tenants.settings} ? 'domain_claim'`,
                        sql`${tenants.settings} ? 'portal_domain_claim'`,
                    ),
                ),
            )
            .orderBy(tenants.name);

        const pending: Array<Omit<PlatformDomain, 'dns' | 'serving'>> = [];
        for (const row of rows) {
            for (const kind of ['app', 'portal'] as const) {
                const verified = kind === 'portal' ? row.portal : row.app;
                const claim = readClaim(row.settings, kind);
                const base = { tenant_id: row.id, tenant_name: row.name, tenant_slug: row.slug, kind, shop_id: null, shop_name: null };
                if (verified) pending.push({ ...base, domain: verified, state: 'verified', requested_at: null });
                // Un pedido de cambio convive con el verificado (la empresa quiere
                // pasarse a otro dominio): se listan los dos.
                if (claim && claim.domain !== verified) {
                    pending.push({ ...base, domain: claim.domain, state: 'pending', requested_at: claim.requested_at || null });
                }
            }
        }
        // v0.1.423 — los dominios de las tiendas.
        const shopRows = await this.db
            .select({
                id: shops.id,
                name: shops.name,
                domain: shops.customDomain,
                settings: shops.settings,
                tenantId: tenants.id,
                tenantName: tenants.name,
                tenantSlug: tenants.slug,
            })
            .from(shops)
            .innerJoin(tenants, eq(tenants.id, shops.tenantId))
            .where(
                and(
                    isNull(tenants.archivedAt),
                    or(sql`${shops.customDomain} IS NOT NULL`, sql`${shops.settings} ? 'domain_claim'`),
                ),
            )
            .orderBy(tenants.name, shops.name);
        for (const row of shopRows) pending.push(...shopPlatformEntries(row));
        const domains = await mapLimit(pending, 5, (entry) => this.withLiveState(entry, false));
        const hasShops = domains.some((d) => d.kind === 'shop' && d.state === 'verified');
        return {
            target: this.targetHost(),
            domains,
            retired: await this.listRetired(),
            site_routing: hasShops ? await this.siteRouting() : null,
        };
    }

    /** Re-comprueba UN dominio sin caché (botón "Comprobar" de la consola). */
    async checkForPlatform(tenantId: number, kind: PlatformDomainKind, shopId?: number): Promise<PlatformDomain | null> {
        if (kind === 'shop') {
            if (!shopId) return null;
            const [row] = await this.db
                .select({
                    id: shops.id,
                    name: shops.name,
                    domain: shops.customDomain,
                    settings: shops.settings,
                    tenantId: tenants.id,
                    tenantName: tenants.name,
                    tenantSlug: tenants.slug,
                })
                .from(shops)
                .innerJoin(tenants, eq(tenants.id, shops.tenantId))
                .where(and(eq(shops.id, shopId), eq(shops.tenantId, tenantId)))
                .limit(1);
            const entry = row ? shopPlatformEntries(row)[0] : undefined;
            return entry ? this.withLiveState(entry, true) : null;
        }
        const list = await this.listForPlatformTenant(tenantId, kind);
        if (!list) return null;
        return this.withLiveState(list, true);
    }

    /**
     * v0.1.423 — ¿El servidor web ya le pasa a la app lo que no es un archivo
     * (`/`, `/p/…`, `/sitemap.xml`)? Es el paso ÚNICO por servidor que
     * necesitan las tiendas con dominio propio. Se pregunta por la dirección
     * de la plataforma: si contesta el API, está hecho; si contesta la app
     * (HTML), falta. `unknown` = no se pudo preguntar.
     */
    async siteRouting(): Promise<'ok' | 'missing' | 'unknown'> {
        const key = 'domsite:routing';
        const cached = await this.redis?.get(key).catch(() => null);
        if (cached === 'ok' || cached === 'missing') return cached;
        const probe = await this.probeSite(this.env.APP_BASE_URL);
        let state: 'ok' | 'missing' | 'unknown';
        if (probe) state = 'ok';
        else {
            // ¿Responde algo? Una página (la app) = falta el paso; nada = no se sabe.
            state = (await this.probeReachable(this.env.APP_BASE_URL)) ? 'missing' : 'unknown';
        }
        if (state !== 'unknown') await this.redis?.set(key, state, 'EX', state === 'ok' ? 600 : 60).catch(() => undefined);
        return state;
    }

    /** ¿La dirección contesta algo (aunque sea la app)? Inyectable en los tests. */
    probeReachable: (origin: string) => Promise<boolean> = async (origin) => {
        try {
            const res = await safeWebhookFetch(`${origin.replace(/\/$/, '')}/_imagina/site`, { method: 'GET', timeoutMs: 4000 });
            return res.status > 0 && res.status < 500;
        } catch {
            return false;
        }
    };

    private async listForPlatformTenant(
        tenantId: number,
        kind: DomainKind,
    ): Promise<Omit<PlatformDomain, 'dns' | 'serving'> | null> {
        const [row] = await this.db
            .select({ name: tenants.name, slug: tenants.slug, domain: this.column(kind), settings: tenants.settings })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1);
        if (!row) return null;
        const base = { tenant_id: tenantId, tenant_name: row.name, tenant_slug: row.slug, kind, shop_id: null, shop_name: null };
        if (row.domain) return { ...base, domain: row.domain, state: 'verified', requested_at: null };
        const claim = readClaim(row.settings, kind);
        return claim ? { ...base, domain: claim.domain, state: 'pending', requested_at: claim.requested_at || null } : null;
    }

    private async withLiveState(entry: Omit<PlatformDomain, 'dns' | 'serving'>, fresh: boolean): Promise<PlatformDomain> {
        const shopId = entry.kind === 'shop' ? entry.shop_id : null;
        if (fresh) {
            if (shopId) await this.forgetShopServing(shopId, entry.domain);
            else await this.forgetServing(entry.tenant_id, entry.domain);
            if (shopId) await this.redis?.del('domsite:routing').catch(() => undefined);
        }
        const servingCheck =
            entry.state !== 'verified'
                ? Promise.resolve(null)
                : shopId
                  ? this.isShopServing(shopId, entry.domain)
                  : this.isServing(entry.tenant_id, entry.domain);
        const [dns, serving] = await Promise.all([this.pointing(entry.domain).catch(() => null), servingCheck]);
        return { ...entry, dns, serving: serving === null ? null : serving ? 'ok' : 'no' };
    }

    private async retire(domain: string, tenantName: string): Promise<void> {
        const value: RetiredDomain = { domain, tenant_name: tenantName, removed_at: new Date().toISOString() };
        await this.redis?.hset(RETIRED_KEY, domain, JSON.stringify(value)).catch(() => undefined);
    }

    async listRetired(): Promise<RetiredDomain[]> {
        const raw = (await this.redis?.hgetall(RETIRED_KEY).catch(() => null)) ?? {};
        const out: RetiredDomain[] = [];
        for (const value of Object.values(raw)) {
            try {
                const parsed = JSON.parse(value) as RetiredDomain;
                if (typeof parsed.domain === 'string') out.push(parsed);
            } catch {
                /* entrada rota: se ignora */
            }
        }
        return out.sort((a, b) => b.removed_at.localeCompare(a.removed_at));
    }

    /** "Ya lo saqué del servidor". */
    async dismissRetired(domain: string): Promise<void> {
        await this.redis?.hdel(RETIRED_KEY, domain.toLowerCase()).catch(() => undefined);
    }

    /**
     * Aviso por correo a los superadmins: con ServerAvatar el dominio no
     * funciona hasta que alguien lo agrega a mano, y el operador no tenía forma
     * de enterarse. Best-effort: nunca rompe la verificación de la empresa.
     */
    private async notifyOperators(event: Omit<DomainOperatorEvent, 'tenantName' | 'target' | 'consoleUrl'>): Promise<void> {
        const to = this.env.PLATFORM_SUPERADMINS;
        if (!this.mail || to.length === 0) return;
        try {
            const [row] = await this.db
                .select({ name: tenants.name })
                .from(tenants)
                .where(eq(tenants.id, event.tenantId))
                .limit(1);
            const notice = domainOperatorNotice({
                ...event,
                tenantName: row?.name ?? `#${event.tenantId}`,
                target: this.targetHost(),
                consoleUrl: `${this.env.APP_BASE_URL.replace(/\/$/, '')}/#/platform?tab=dominios`,
            });
            for (const address of to) await this.mail.enqueue({ to: address, ...notice });
        } catch {
            /* sin correo de plataforma: la consola igual lo muestra */
        }
    }
}

/** Dominios que dejaron de usarse y siguen como alias en el servidor. */
const RETIRED_KEY = 'platform:domains:retired';

/** `map` con a lo sumo `limit` promesas en vuelo (DNS + sondeo HTTP por dominio). */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]!);
        }
    });
    await Promise.all(workers);
    return out;
}

/** v0.1.423 — Las filas de la consola de UNA tienda (verificado y/o pedido). */
function shopPlatformEntries(row: {
    id: number;
    name: string;
    domain: string | null;
    settings: unknown;
    tenantId: number;
    tenantName: string;
    tenantSlug: string;
}): Array<Omit<PlatformDomain, 'dns' | 'serving'>> {
    const base = { tenant_id: row.tenantId, tenant_name: row.tenantName, tenant_slug: row.tenantSlug, kind: 'shop' as const, shop_id: row.id, shop_name: row.name };
    const out: Array<Omit<PlatformDomain, 'dns' | 'serving'>> = [];
    if (row.domain) out.push({ ...base, domain: row.domain, state: 'verified', requested_at: null });
    const claim = readClaim(row.settings, 'app');
    if (claim && claim.domain !== row.domain) out.push({ ...base, domain: claim.domain, state: 'pending', requested_at: claim.requested_at || null });
    return out;
}

/** Pedido pendiente: `domain_claim` (equipo) o `portal_domain_claim` (portal). */
function claimKey(kind: DomainKind): string {
    return kind === 'portal' ? 'portal_domain_claim' : 'domain_claim';
}

interface DomainClaim {
    domain: string;
    token: string;
    requested_at: string;
}

function readClaim(settings: unknown, kind: DomainKind = 'app'): DomainClaim | null {
    const raw = (settings as Record<string, unknown> | null)?.[claimKey(kind)] as Partial<DomainClaim> | undefined;
    if (!raw || typeof raw.domain !== 'string' || typeof raw.token !== 'string') return null;
    return { domain: raw.domain, token: raw.token, requested_at: String(raw.requested_at ?? '') };
}

/** Nombre del TXT de verificación (el cliente lo crea en SU DNS). */
export function txtName(domain: string): string {
    return `_imagina-verify.${domain}`;
}

export function txtValue(token: string): string {
    return `imagina-verify=${token}`;
}
