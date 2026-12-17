import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { effectiveCapabilities, readDisabledModules, type Capability, type CreatePersonalTokenInput, type CreatedPersonalToken, type PersonalToken, type PersonalTokenScope, type PersonalTokenUse, type Role } from '@imagina-base/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { accessOf, agencyAccessSql } from '../billing/tenant-access';
import { DRIZZLE, type Db } from '../db/client';
import { customRoles, memberships, oauthClients, personalAccessTokens, plans, tenants, users } from '../db/schema';

/** Prefijo reconocible del secreto (como `ghp_` / `sk-ant-`): `ib_pat_`. */
export const TOKEN_PREFIX = 'ib_pat_';
/** Prefijo del refresh token OAuth (v0.1.184) — distinto para que nunca se confunda con uno de acceso. */
export const REFRESH_PREFIX = 'ib_rt_';
/** Cada cuánto se actualiza `last_used_at` como mucho (evita un UPDATE por request). */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface IssuedOauthToken {
    token: PersonalToken;
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
}

export interface ResolvedToken {
    tokenId: number;
    userId: number;
    tenantId: number;
    role: Role;
    scope: PersonalTokenScope;
    /** C1 — equipos de la persona (ACL por equipo). */
    teamIds: number[];
    /** C2 — rol propio y capacidades efectivas (las herramientas se ofrecen por ellas). */
    customRoleId: number | null;
    capabilities: Capability[];
}

/**
 * Tokens de acceso personal (ADR-S21 fase 3): la credencial del servidor
 * MCP. El secreto se genera aquí, se devuelve UNA vez y sólo se guarda su
 * SHA-256; resolverlo hace UNA query (hash → token + membresía + usuario) y
 * falla cerrado si el token venció, fue revocado, la persona ya no es
 * miembro o su cuenta está desactivada.
 */
@Injectable()
export class PersonalTokensService {
    private readonly touched = new Map<number, number>();

    constructor(@Inject(DRIZZLE) private readonly db: Db) {}

    async list(userId: number, tenantId: number): Promise<PersonalToken[]> {
        const rows = await this.db
            .select({ row: personalAccessTokens, clientName: oauthClients.clientName })
            .from(personalAccessTokens)
            .leftJoin(oauthClients, eq(oauthClients.clientId, personalAccessTokens.clientId))
            .where(and(eq(personalAccessTokens.userId, userId), eq(personalAccessTokens.tenantId, tenantId), isNull(personalAccessTokens.revokedAt)))
            .orderBy(desc(personalAccessTokens.createdAt));
        return rows.map((r) => toDto(r.row, r.clientName));
    }

    /**
     * v0.1.184 — Emisión por OAuth ("Autorizar" desde claude.ai / Cursor):
     * misma fila que un token personal, pero con el cliente conectado y un
     * refresh token rotativo. El acceso dura poco (`accessTtlMs`) y se renueva
     * con `rotate`; el refresh vence a `refreshTtlMs` de la ÚLTIMA renovación.
     */
    async issueForClient(input: {
        userId: number;
        tenantId: number;
        scope: PersonalTokenScope;
        clientId: string;
        clientName: string;
        accessTtlMs: number;
        refreshTtlMs: number;
    }): Promise<IssuedOauthToken> {
        const access = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
        const refresh = `${REFRESH_PREFIX}${randomBytes(32).toString('base64url')}`;
        const now = Date.now();
        const [row] = await this.db
            .insert(personalAccessTokens)
            .values({
                userId: input.userId,
                tenantId: input.tenantId,
                name: input.clientName,
                prefix: access.slice(0, TOKEN_PREFIX.length + 6),
                tokenHash: hashToken(access),
                scope: input.scope,
                clientId: input.clientId,
                refreshTokenHash: hashToken(refresh),
                expiresAt: new Date(now + input.accessTtlMs),
                refreshExpiresAt: new Date(now + input.refreshTtlMs),
            })
            .returning();
        return { token: toDto(row!, input.clientName), accessToken: access, refreshToken: refresh, expiresIn: Math.floor(input.accessTtlMs / 1000) };
    }

    /**
     * Canje del refresh token: valida (vivo, no revocado, del mismo cliente),
     * ROTA los dos secretos en la misma fila (el refresh viejo muere al
     * instante — si alguien lo robó y lo usa después, falla) y devuelve el par
     * nuevo. `null` = inválido, sin distinguir por qué.
     */
    async rotate(refreshSecret: string, clientId: string, accessTtlMs: number, refreshTtlMs: number): Promise<IssuedOauthToken | null> {
        if (!refreshSecret.startsWith(REFRESH_PREFIX) || refreshSecret.length > 200) return null;
        const [row] = await this.db
            .select({ row: personalAccessTokens, clientName: oauthClients.clientName, disabledAt: users.disabledAt })
            .from(personalAccessTokens)
            .innerJoin(users, eq(users.id, personalAccessTokens.userId))
            .leftJoin(oauthClients, eq(oauthClients.clientId, personalAccessTokens.clientId))
            .where(eq(personalAccessTokens.refreshTokenHash, hashToken(refreshSecret)))
            .limit(1);
        if (!row || row.row.revokedAt || row.disabledAt || row.row.clientId !== clientId) return null;
        if (!row.row.refreshExpiresAt || row.row.refreshExpiresAt.getTime() < Date.now()) return null;
        const access = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
        const refresh = `${REFRESH_PREFIX}${randomBytes(32).toString('base64url')}`;
        const now = Date.now();
        const [updated] = await this.db
            .update(personalAccessTokens)
            .set({
                prefix: access.slice(0, TOKEN_PREFIX.length + 6),
                tokenHash: hashToken(access),
                refreshTokenHash: hashToken(refresh),
                expiresAt: new Date(now + accessTtlMs),
                refreshExpiresAt: new Date(now + refreshTtlMs),
            })
            // El WHERE repite el hash viejo: dos canjes concurrentes del mismo
            // refresh → sólo uno gana (el otro no matchea ninguna fila).
            .where(and(eq(personalAccessTokens.id, row.row.id), eq(personalAccessTokens.refreshTokenHash, hashToken(refreshSecret))))
            .returning();
        if (!updated) return null;
        return { token: toDto(updated, row.clientName), accessToken: access, refreshToken: refresh, expiresIn: Math.floor(accessTtlMs / 1000) };
    }

    /**
     * SEC-46 — Revoca la conexión OAuth entera (acceso y refresh vigentes)
     * cuando un refresh ya rotado reaparece: alguien tiene una copia. Sólo si
     * la fila es de ese cliente.
     */
    async revokeFamily(id: number, clientId: string): Promise<boolean> {
        const rows = await this.db
            .update(personalAccessTokens)
            .set({ revokedAt: new Date() })
            .where(and(eq(personalAccessTokens.id, id), eq(personalAccessTokens.clientId, clientId), isNull(personalAccessTokens.revokedAt)))
            .returning({ id: personalAccessTokens.id });
        return rows.length > 0;
    }

    /** RFC 7009: revoca por el secreto de acceso O el de refresh. Silencioso si no existe. */
    async revokeBySecret(secret: string, clientId: string): Promise<boolean> {
        if (secret.length > 200) return false;
        const hash = hashToken(secret);
        const where = secret.startsWith(REFRESH_PREFIX) ? eq(personalAccessTokens.refreshTokenHash, hash) : eq(personalAccessTokens.tokenHash, hash);
        const rows = await this.db
            .update(personalAccessTokens)
            .set({ revokedAt: new Date() })
            .where(and(where, eq(personalAccessTokens.clientId, clientId), isNull(personalAccessTokens.revokedAt)))
            .returning({ id: personalAccessTokens.id });
        return rows.length > 0;
    }

    async create(
        userId: number,
        tenantId: number,
        input: Omit<CreatePersonalTokenInput, 'use'> & { use?: PersonalTokenUse },
        role: Role,
        capabilities?: readonly Capability[],
    ): Promise<CreatedPersonalToken> {
        const use: PersonalTokenUse = input.use ?? 'mcp';
        if (use === 'api') assertCanUseApi(role, capabilities);
        else assertNotClient(role, capabilities);
        const secret = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
        const expiresAt = input.expires_in_days === null ? null : new Date(Date.now() + input.expires_in_days * 86_400_000);
        const [row] = await this.db
            .insert(personalAccessTokens)
            .values({
                userId,
                tenantId,
                name: input.name,
                prefix: secret.slice(0, TOKEN_PREFIX.length + 6),
                tokenHash: hashToken(secret),
                scope: input.scope,
                use,
                expiresAt,
            })
            .returning();
        return { token: toDto(row!), secret };
    }

    async revoke(userId: number, tenantId: number, id: number): Promise<PersonalToken> {
        const [row] = await this.db
            .update(personalAccessTokens)
            .set({ revokedAt: new Date() })
            .where(
                and(
                    eq(personalAccessTokens.id, id),
                    eq(personalAccessTokens.userId, userId),
                    eq(personalAccessTokens.tenantId, tenantId),
                    isNull(personalAccessTokens.revokedAt),
                ),
            )
            .returning();
        if (!row) throw new NotFoundException({ code: 'token_not_found', message: 'El token no existe o ya fue revocado', data: { status: 404 } });
        return toDto(row);
    }

    /**
     * Secreto → quién es y qué puede, para el servidor MCP. `null` =
     * credencial inválida (sin distinguir por qué). Un token de la API REST
     * (v0.1.441) no sirve aquí: cada token, para lo suyo.
     */
    async resolve(secret: string): Promise<ResolvedToken | null> {
        return this.resolveFor(secret, 'mcp');
    }

    /**
     * v0.1.441 (G1) — Secreto → quién es, para la API REST. Mismas reglas que
     * el MCP (rol en vivo, plan con «API», empresa no pausada, solo-lectura →
     * `read`), salvo la capacidad: aquí manda «Usar la API» (`use_api`).
     */
    async resolveForApi(secret: string): Promise<ResolvedToken | null> {
        return this.resolveFor(secret, 'api');
    }

    private async resolveFor(secret: string, use: PersonalTokenUse): Promise<ResolvedToken | null> {
        if (!secret.startsWith(TOKEN_PREFIX) || secret.length < TOKEN_PREFIX.length + 20 || secret.length > 200) return null;
        const [row] = await this.db
            .select({
                id: personalAccessTokens.id,
                userId: personalAccessTokens.userId,
                tenantId: personalAccessTokens.tenantId,
                scope: personalAccessTokens.scope,
                use: personalAccessTokens.use,
                expiresAt: personalAccessTokens.expiresAt,
                revokedAt: personalAccessTokens.revokedAt,
                role: memberships.role,
                disabledAt: users.disabledAt,
                tenantStatus: tenants.status,
                tenantPlan: tenants.plan,
                trialEndsAt: tenants.trialEndsAt,
                archivedAt: tenants.archivedAt,
                subscriptionEndsAt: tenants.subscriptionEndsAt,
                paidUntil: tenants.paidUntil,
                agencyPausedAt: tenants.agencyPausedAt,
                agency: agencyAccessSql,
                // v0.1.338 (ADR-S87) — módulos que el plan no incluye.
                disabledModules: plans.disabledModules,
                // C2 — rol propio (capacidades) de la persona, leído en vivo.
                customRoleId: memberships.customRoleId,
                customCaps: customRoles.capabilities,
                // C1 — los equipos de la persona (ACL por equipo en el MCP).
                teamIds: sql<string[] | null>`(SELECT array_agg(tm.team_id) FROM team_members tm WHERE tm.user_id = ${personalAccessTokens.userId} AND tm.tenant_id = ${personalAccessTokens.tenantId})`,
            })
            .from(personalAccessTokens)
            .innerJoin(users, eq(users.id, personalAccessTokens.userId))
            .innerJoin(tenants, eq(tenants.id, personalAccessTokens.tenantId))
            .leftJoin(plans, eq(plans.slug, tenants.plan))
            .leftJoin(
                memberships,
                and(eq(memberships.userId, personalAccessTokens.userId), eq(memberships.tenantId, personalAccessTokens.tenantId)),
            )
            .leftJoin(customRoles, and(eq(customRoles.id, memberships.customRoleId), eq(customRoles.tenantId, memberships.tenantId)))
            .where(eq(personalAccessTokens.tokenHash, hashToken(secret)))
            .limit(1);
        if (!row || row.revokedAt || row.disabledAt || !row.role) return null;
        // v0.1.441 — cada token sirve para lo suyo (los de antes son `mcp`).
        if ((row.use ?? 'mcp') !== use) return null;
        // v0.1.185 — el rol `client` (portal) es "solo portal": aunque una
        // fila existiera, jamás entra al MCP (defensa en profundidad del
        // bloqueo de crear/autorizar).
        if (row.role === 'client' || row.role === 'guest') return null;
        // v0.1.338 (ADR-S87) — plan sin «API y conexión con Claude»: el token
        // no sirve (se conserva; vuelve a funcionar al cambiar de plan).
        const disabled = readDisabledModules(row.disabledModules ?? []);
        if (disabled.includes('api')) return null;
        // C2 — capacidades efectivas: sin «Usar el asistente IA», el token no sirve.
        // Sin «Roles propios» en el plan, la persona usa su rol base.
        const custom = Array.isArray(row.customCaps) && !disabled.includes('custom_roles') ? row.customCaps : null;
        const capabilities = effectiveCapabilities(row.role as Role, custom);
        if (!capabilities.includes(use === 'api' ? 'use_api' : 'use_ai_assistant')) return null;
        if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;
        void this.touch(row.id);
        // SEC-25 (v0.1.226) — ADR-S09: una empresa impaga/archivada queda en
        // SOLO-LECTURA. La app lo aplica en TenantGuard, pero el MCP no pasa
        // por ahí: con un token `full` seguía proponiendo y aplicando. En ese
        // estado el token vale como `read` (leer y exportar siguen, como en la
        // interfaz).
        // v0.1.338 (ADR-S87) — con la empresa PAUSADA el token no sirve: ni
        // leer (la interfaz tampoco deja; sólo pagar y descargar los datos).
        const access = accessOf({
            plan: row.tenantPlan,
            status: row.tenantStatus,
            archivedAt: row.archivedAt,
            trialEndsAt: row.trialEndsAt,
            subscriptionEndsAt: row.subscriptionEndsAt,
            paidUntil: row.paidUntil,
            agencyPausedAt: row.agencyPausedAt,
            agency: row.agency,
        });
        if (access.state === 'locked') return null;
        const readOnly = access.state !== 'full';
        const scope = readOnly ? 'read' : (row.scope as PersonalTokenScope);
        const teamIds = (row.teamIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
        return {
            tokenId: row.id,
            userId: row.userId,
            tenantId: row.tenantId,
            role: row.role as Role,
            scope,
            teamIds,
            customRoleId: custom ? row.customRoleId : null,
            capabilities,
        };
    }

    private async touch(id: number): Promise<void> {
        const last = this.touched.get(id) ?? 0;
        if (Date.now() - last < TOUCH_INTERVAL_MS) return;
        // v0.1.252 — el mapa crecía para siempre (un id por token usado, y los
        // OAuth se renuevan cada hora con id nuevo). Pasado el intervalo una
        // entrada ya no sirve: se barren las viejas cuando el mapa crece.
        if (this.touched.size > 5000) {
            const cutoff = Date.now() - TOUCH_INTERVAL_MS;
            for (const [k, t] of this.touched) if (t < cutoff) this.touched.delete(k);
        }
        this.touched.set(id, Date.now());
        await this.db.update(personalAccessTokens).set({ lastUsedAt: new Date() }).where(eq(personalAccessTokens.id, id)).catch(() => undefined);
    }
}

/**
 * v0.1.185 — El rol `client` es el usuario del PORTAL: sólo ve su registro
 * por magic link. Un token (pegado u OAuth) le daría `list_lists` /
 * `get_list_schema`, que no filtran por rol → vería nombres y campos de
 * TODAS las listas de la empresa. Se rechaza en la puerta.
 */
export function assertNotClient(role: Role, capabilities?: readonly Capability[]): void {
    if (role === 'client') {
        throw new ForbiddenException({ code: 'client_role_not_allowed', message: 'El acceso por MCP es para miembros del equipo, no para usuarios del portal', data: { status: 403 } });
    }
    // C3 — un invitado externo tampoco: sólo ve lo que le compartieron.
    if (role === 'guest') {
        throw new ForbiddenException({ code: 'guest_role_not_allowed', message: 'El acceso por MCP es para miembros del equipo, no para invitados', data: { status: 403 } });
    }
    // C2 — conectar un asistente exige «Usar el asistente IA» (rol propio).
    if (capabilities && !capabilities.includes('use_ai_assistant')) {
        throw new ForbiddenException({ code: 'ai_assistant_not_allowed', message: 'Tu rol no puede usar el asistente IA', data: { status: 403 } });
    }
}

/**
 * v0.1.441 (G1) — Un token de la API REST: sólo el equipo (nunca el cliente
 * del portal ni un invitado) y con «Usar la API» (admin de base o un rol
 * propio que la tenga).
 */
export function assertCanUseApi(role: Role, capabilities?: readonly Capability[]): void {
    if (role === 'client' || role === 'guest') {
        throw new ForbiddenException({ code: 'api_role_not_allowed', message: 'La API es para miembros del equipo', data: { status: 403 } });
    }
    // Sin la lista (llamadas internas), las del rol base: nunca «permitido» por omisión.
    if (!(capabilities ?? effectiveCapabilities(role)).includes('use_api')) {
        throw new ForbiddenException({ code: 'api_not_allowed', message: 'Tu rol no puede usar la API: pídele a un administrador que te dé el permiso «Usar la API».', data: { status: 403 } });
    }
}

export function hashToken(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
}

function toDto(r: typeof personalAccessTokens.$inferSelect, clientName: string | null = null): PersonalToken {
    return {
        client_name: r.clientId ? clientName ?? r.name : null,
        id: r.id,
        name: r.name,
        prefix: `${r.prefix}…`,
        scope: r.scope as PersonalTokenScope,
        use: (r.use === 'api' ? 'api' : 'mcp') as PersonalTokenUse,
        tenant_id: r.tenantId,
        created_at: r.createdAt.toISOString(),
        last_used_at: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
        expires_at: r.expiresAt ? r.expiresAt.toISOString() : null,
    };
}
