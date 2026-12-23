import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { ENV, type Env } from '../config/env';
import { REDIS } from '../redis/redis.module';
import { sessionCookieOptions, type SessionCookieOptions } from './session-cookie';

export interface SessionData {
    userId: number;
    createdAt: string;
    /** Impersonación (ADR-S15 F5): userId del operador que impersona. */
    impersonatedBy?: number;
    /** Token de la sesión original del operador (para volver al salir). */
    origToken?: string;
    /** Tope duro de la impersonación (ISO); pasada esta fecha la sesión muere. */
    expiresAt?: string;
    /** Fila de `impersonation_log` para marcar el cierre. */
    auditId?: number;
    /** v0.1.116 — contexto del dispositivo, para el panel de sesiones activas. */
    userAgent?: string;
    ip?: string;
    /**
     * SEC-24 (v0.1.225) — la sesión se abrió canjeando un enlace del PORTAL de
     * esta empresa. No es una sesión de cuenta: SessionGuard la limita a
     * `/portal/*`, así que no sirve para la app, la consola de plataforma ni
     * para cambiar contraseña/tokens de esa cuenta.
     */
    portalTenantId?: number;
    /**
     * v0.1.241 — el acceso (vínculo) con el que se abrió: el portal arranca
     * mostrando ESE registro si la persona tiene varios en la empresa.
     */
    portalLinkId?: number;
    /**
     * v0.1.241 — la sesión puede LISTAR y abrir las cuentas de la persona en
     * otras empresas. Sólo la tienen las sesiones abiertas con un enlace que
     * llegó a su correo (nunca uno que la empresa pudo copiar) y en un host de
     * la plataforma (un dominio propio lo controla una empresa).
     */
    portalAccount?: boolean;
    /**
     * SEC-24 — cómo se abrió la sesión. `password` = login con contraseña (y
     * 2FA si la cuenta lo tiene). La consola de plataforma exige `password`:
     * así las sesiones abiertas ANTES de v0.1.225 (sin marca, entre ellas las
     * que pudo haber acuñado el enlace del portal) tienen que volver a entrar.
     */
    via?: 'password' | 'portal';
    /**
     * La sesión se abrió en la dirección de UNA empresa (su dominio propio o su
     * subdominio): sólo sirve para esa empresa — ni las otras de la persona ni
     * la consola de plataforma. Ver `auth/host-tenant.ts`.
     */
    boundTenantId?: number;
    /**
     * SEC-46 — la sesión pasó el SEGUNDO factor (código de la app o de
     * respaldo al entrar, o lo acaba de activar). La consola de plataforma lo
     * exige.
     */
    mfa?: boolean;
    /** v0.1.525 — cuándo se le mandó la cookie al navegador por última vez (ISO). Sin él, al abrirla. */
    cookieAt?: string;
}

/** Sesión activa tal como la ve el dueño de la cuenta (nunca expone el token). */
export interface ActiveSession {
    /** Id PÚBLICO: hash del token. El token es la credencial y no sale nunca. */
    id: string;
    created_at: string;
    /** Aproximado a partir del TTL restante (el TTL es deslizante). */
    last_seen_at: string;
    user_agent: string;
    ip: string;
    current: boolean;
    impersonated: boolean;
}

/** Id PÚBLICO de una sesión: hash del token (el token es la credencial y no sale nunca). */
export function sessionPublicId(token: string): string {
    return sha256Hex(token).slice(0, 16);
}

function sha256Hex(s: string): string {
    return createHash('sha256').update(s).digest('hex');
}

/**
 * SEC-46 — Vida MÁXIMA de una sesión, aunque se use todos los días (el TTL de
 * Redis se desliza con cada uso: sin este tope, una sesión robada y usada a
 * diario no vencía nunca).
 */
export const SESSION_MAX_AGE_DAYS = 90;
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_DAYS * 86_400_000;

/** v0.1.525 — La cookie se renueva con el uso, como mucho una vez al día. */
const COOKIE_RENEW_MS = 86_400_000;

/** Cambia la sesión sólo si nadie la tocó desde que se leyó (y si sigue existiendo), sin mover su TTL. */
const REPLACE_IF_SAME_LUA = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')
return 1`;

/** Así es un token de sesión: 32 bytes en base64url (43 caracteres). */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** ¿Tiene forma de token de sesión? (lo inventado se descarta sin ir a Redis). */
export function looksLikeSessionToken(token: string | undefined): token is string {
    return typeof token === 'string' && TOKEN_SHAPE.test(token);
}
/** Un miembro del índice ya guardado como hash (sha256 hex). */
const HASH_SHAPE = /^[0-9a-f]{64}$/;

/** ¿La sesión ya pasó su tope (impersonación) o su vida máxima? */
function sessionExpired(data: SessionData, now = Date.now()): boolean {
    if (data.expiresAt && Date.parse(data.expiresAt) < now) return true;
    const born = Date.parse(data.createdAt);
    return Number.isFinite(born) && born + SESSION_MAX_AGE_MS < now;
}

/**
 * Sesiones opacas en Redis (STANDALONE.md §5): revocación instantánea,
 * sin JWT stateless. TTL deslizante — cada lectura renueva la expiración —
 * con una vida máxima de `SESSION_MAX_AGE_DAYS` desde que se abrió.
 *
 * SEC-46 — En Redis NO se guarda el token: la clave es `sess:<sha256(token)>`
 * y el índice por usuario guarda esos hashes. Quien lea un volcado de Redis
 * (una copia, un backup, un `MONITOR`) no se lleva sesiones usables. Las
 * sesiones de antes (`sess:<token>`, y el token crudo en el índice) se siguen
 * aceptando y se pasan al formato nuevo la primera vez que se usan.
 */
@Injectable()
export class SessionService {
    constructor(
        @Inject(REDIS) private readonly redis: Redis,
        @Inject(ENV) private readonly env: Env,
    ) {}

    /** Clave de la sesión de un token (formato nuevo: el hash). */
    private key(token: string): string {
        return `sess:${sha256Hex(token)}`;
    }

    /** Clave de antes de SEC-46 (el token crudo); sólo para tokens con forma de token. */
    private legacyKey(token: string): string | null {
        return TOKEN_SHAPE.test(token) ? `sess:${token}` : null;
    }

    /**
     * Clave de un miembro del índice: el hash (formato nuevo) o el token crudo
     * (sesión vieja). En los dos casos la clave es `sess:<miembro>`.
     */
    private memberKey(member: string): string {
        return `sess:${member}`;
    }

    /** ¿Este miembro del índice es la sesión de `token`? (hash nuevo o token viejo). */
    private memberIs(member: string, token: string | undefined): boolean {
        if (!token) return false;
        return member === sha256Hex(token) || member === token;
    }

    /** Índice inverso userId → hashes de sus sesiones, para revocar TODAS (desactivación). */
    private userKey(userId: number): string {
        return `usess:${userId}`;
    }

    /** Id público de una sesión a partir del miembro del índice (sin exponer nada usable). */
    private publicId(member: string): string {
        return HASH_SHAPE.test(member) ? member.slice(0, 16) : sessionPublicId(member);
    }

    /**
     * H1 — Ids PÚBLICOS de las sesiones vivas del usuario (sin deslizar su
     * TTL). Lo usa el push: un dispositivo cuya sesión se cerró, venció o fue
     * revocada deja de recibir avisos aunque el navegador siga suscripto.
     */
    async alivePublicIds(userId: number): Promise<Set<string>> {
        const members = await this.redis.smembers(this.userKey(userId));
        if (members.length === 0) return new Set();
        const raws = await this.redis.mget(...members.map((m) => this.memberKey(m)));
        const out = new Set<string>();
        members.forEach((m, i) => {
            const raw = raws[i];
            if (!raw) return;
            const data = JSON.parse(raw) as SessionData;
            if (sessionExpired(data)) return;
            out.add(this.publicId(m));
        });
        return out;
    }

    async create(
        userId: number,
        meta: {
            userAgent?: string;
            ip?: string;
            portalTenantId?: number;
            portalLinkId?: number;
            portalAccount?: boolean;
            via?: 'password' | 'portal';
            boundTenantId?: number | null;
            /** SEC-46 — la sesión se abre pasando el segundo factor. */
            mfa?: boolean;
        } = {},
    ): Promise<string> {
        const token = randomBytes(32).toString('base64url');
        const data: SessionData = {
            userId,
            createdAt: new Date().toISOString(),
            userAgent: (meta.userAgent ?? '').slice(0, 200),
            ip: (meta.ip ?? '').slice(0, 60),
            ...(meta.portalTenantId !== undefined
                ? {
                      portalTenantId: meta.portalTenantId,
                      via: 'portal' as const,
                      ...(meta.portalLinkId !== undefined ? { portalLinkId: meta.portalLinkId } : {}),
                      ...(meta.portalAccount === true ? { portalAccount: true } : {}),
                  }
                : {}),
            ...(meta.via === 'password' ? { via: 'password' as const } : {}),
            ...(typeof meta.boundTenantId === 'number' ? { boundTenantId: meta.boundTenantId } : {}),
            ...(meta.mfa === true ? { mfa: true } : {}),
        };
        await this.redis.set(this.key(token), JSON.stringify(data), 'EX', this.env.SESSION_TTL_SECONDS);
        // Registrar la sesión (su hash) en el set del usuario (para revocación
        // masiva). El set vive un poco más que la sesión; las ya expiradas se
        // limpian solas al revocar (del es no-op).
        await this.redis.sadd(this.userKey(userId), sha256Hex(token));
        await this.extendIndex(userId, this.env.SESSION_TTL_SECONDS * 2);
        return token;
    }

    /**
     * El índice inverso vive AL MENOS `ttl` segundos más: nunca se acorta (un
     * `EXPIRE` pelado pisa el TTL aunque sea menor). NX para el índice recién
     * creado (sin TTL), GT para no bajar uno más largo.
     */
    private async extendIndex(userId: number, ttl: number): Promise<void> {
        await this.redis
            .pipeline()
            .expire(this.userKey(userId), ttl, 'NX')
            .expire(this.userKey(userId), ttl, 'GT')
            .exec();
    }

    /** Revoca TODAS las sesiones de un usuario (al desactivar la cuenta). */
    async destroyAllForUser(userId: number): Promise<void> {
        const members = await this.redis.smembers(this.userKey(userId));
        if (members.length > 0) {
            await this.redis.del(...members.map((m) => this.memberKey(m)));
        }
        await this.redis.del(this.userKey(userId));
    }

    /**
     * SEC-24 — revoca sólo las sesiones del portal de UNA empresa. v0.1.289 —
     * `exceptToken` conserva la de quien cambió su contraseña del portal.
     */
    async destroyPortalSessions(userId: number, tenantId: number, exceptToken?: string): Promise<number> {
        const members = await this.redis.smembers(this.userKey(userId));
        if (members.length === 0) return 0;
        const raws = await this.redis.mget(...members.map((m) => this.memberKey(m)));
        const doomed = members.filter((m, i) => {
            const raw = raws[i];
            if (!raw || this.memberIs(m, exceptToken)) return false;
            return (JSON.parse(raw) as SessionData).portalTenantId === tenantId;
        });
        if (doomed.length > 0) {
            await this.redis.del(...doomed.map((m) => this.memberKey(m)));
            await this.redis.srem(this.userKey(userId), ...doomed);
        }
        return doomed.length;
    }

    /**
     * SEC-35 (v0.1.239): lee la sesión SIN deslizar su TTL. Para el re-chequeo
     * periódico de los sockets: una pestaña abierta y olvidada no tiene que
     * mantener viva la sesión para siempre.
     */
    async peek(token: string): Promise<SessionData | null> {
        let raw = await this.redis.get(this.key(token));
        const legacy = raw ? null : this.legacyKey(token);
        if (legacy) raw = await this.redis.get(legacy);
        if (!raw) return null;
        const data = JSON.parse(raw) as SessionData;
        if (sessionExpired(data)) return null;
        return data;
    }

    async get(token: string): Promise<SessionData | null> {
        let raw = await this.redis.getex(this.key(token), 'EX', this.env.SESSION_TTL_SECONDS);
        if (!raw) raw = await this.migrateLegacy(token);
        if (!raw) {
            return null;
        }
        const data = JSON.parse(raw) as SessionData;
        // SEC-26: el TTL de la sesión se desliza con el uso; el del índice
        // también (si no, una sesión usada a diario sobrevivía al índice a los
        // 60 días y quedaba fuera de toda revocación masiva).
        void this.extendIndex(data.userId, this.env.SESSION_TTL_SECONDS * 2).catch(() => undefined);
        // Tope duro de impersonación (aunque getex renueve el TTL de Redis, una
        // sesión impersonada muere pasada su `expiresAt`) y, SEC-46, vida
        // máxima de cualquier sesión aunque se use todos los días.
        if (sessionExpired(data)) {
            await this.destroy(token);
            return null;
        }
        return data;
    }

    /**
     * v0.1.525 — ¿Toca volver a mandarle la cookie a este navegador? El TTL de
     * Redis se desliza con cada uso, pero la cookie se fijaba una sola vez al
     * entrar: a los 30 días el navegador la borraba aunque la persona usara la
     * app a diario. Devuelve las opciones de la cookie nueva, o null.
     *
     *  - Como mucho una vez al día (la fecha viaja en la sesión): con diez
     *    pedidos a la vez, uno solo gana y la manda.
     *  - Nunca vive más que la sesión (`SESSION_MAX_AGE_DAYS` desde que se abrió).
     *  - Una impersonación tiene su propio tope corto: no se renueva.
     */
    async renewCookie(token: string, data: SessionData, now = Date.now()): Promise<SessionCookieOptions | null> {
        if (data.impersonatedBy !== undefined) return null;
        const sentAt = Date.parse(data.cookieAt ?? data.createdAt);
        const every = Math.min(COOKIE_RENEW_MS, (this.env.SESSION_TTL_SECONDS * 1000) / 2);
        if (!Number.isFinite(sentAt) || now - sentAt < every) return null;
        const left = Math.floor((Date.parse(data.createdAt) + SESSION_MAX_AGE_MS - now) / 1000);
        const maxAge = Math.min(this.env.SESSION_TTL_SECONDS, left);
        if (!(maxAge > 0)) return null;
        const next: SessionData = { ...data, cookieAt: new Date(now).toISOString() };
        const won = await this.redis.eval(REPLACE_IF_SAME_LUA, 1, this.key(token), JSON.stringify(data), JSON.stringify(next));
        return Number(won) === 1 ? sessionCookieOptions(this.env, maxAge) : null;
    }

    /**
     * SEC-46 — Una sesión abierta antes de guardar los tokens hasheados
     * (`sess:<token>`) se pasa al formato nuevo la primera vez que se usa:
     * `RENAME` atómico (conserva el TTL; dos pedidos a la vez → uno la mueve y
     * el otro la lee ya movida) y el índice cambia el token por su hash. Sólo
     * para valores con forma de token: un hash usado como token no puede
     * «mover» la sesión de otro.
     */
    private async migrateLegacy(token: string): Promise<string | null> {
        const legacy = this.legacyKey(token);
        if (!legacy) return null;
        const moved = await this.redis.rename(legacy, this.key(token)).then(
            () => true,
            () => false, // no existía (o ya la movió otro pedido)
        );
        const raw = await this.redis.getex(this.key(token), 'EX', this.env.SESSION_TTL_SECONDS);
        if (raw && moved) {
            const data = JSON.parse(raw) as SessionData;
            await this.redis
                .pipeline()
                .srem(this.userKey(data.userId), token)
                .sadd(this.userKey(data.userId), sha256Hex(token))
                .exec()
                .catch(() => undefined);
        }
        return raw;
    }

    /**
     * SEC-46 — Marca la sesión como verificada con el segundo factor (la
     * persona acaba de activar el 2FA confirmando un código). Conserva el TTL.
     */
    async markMfa(token: string): Promise<void> {
        const raw = await this.redis.get(this.key(token));
        if (!raw) return;
        const data = JSON.parse(raw) as SessionData;
        // XX: sólo si sigue existiendo (nunca crear una sesión sin vencimiento).
        await this.redis.set(this.key(token), JSON.stringify({ ...data, mfa: true }), 'KEEPTTL', 'XX');
    }

    /**
     * Crea una sesión de IMPERSONACIÓN (operador → usuario objetivo). TTL corto
     * y tope duro `expiresAt`. Guarda el token original del operador para poder
     * volver, y el id de la fila de auditoría para cerrarla al salir.
     */
    async createImpersonation(params: {
        targetUserId: number;
        operatorId: number;
        origToken: string;
        auditId: number;
        ttlSeconds: number;
    }): Promise<string> {
        const token = randomBytes(32).toString('base64url');
        const data: SessionData = {
            userId: params.targetUserId,
            createdAt: new Date().toISOString(),
            impersonatedBy: params.operatorId,
            origToken: params.origToken,
            expiresAt: new Date(Date.now() + params.ttlSeconds * 1000).toISOString(),
            auditId: params.auditId,
        };
        await this.redis.set(this.key(token), JSON.stringify(data), 'EX', params.ttlSeconds);
        // Bajo el índice del OBJETIVO: si lo desactivan, también cae la impersonación.
        await this.redis.sadd(this.userKey(params.targetUserId), sha256Hex(token));
        // SEC-26 (v0.1.226): antes esto ACORTABA el índice del objetivo a la
        // hora de la impersonación → sus sesiones normales salían del índice y
        // "cerrar todas" / reset / desactivar ya no las alcanzaba.
        await this.extendIndex(params.targetUserId, params.ttlSeconds);
        return token;
    }

    /**
     * v0.1.116 — Sesiones activas del usuario (panel "Dispositivos").
     *
     * El `last_seen` se DERIVA del TTL restante: como el TTL es deslizante (se
     * renueva en cada request autenticada), `ttl` dice cuánto hace que no se
     * usa, sin tener que escribir en Redis en cada request.
     */
    async listForUser(userId: number, currentToken: string): Promise<ActiveSession[]> {
        const members = await this.redis.smembers(this.userKey(userId));
        if (members.length === 0) return [];
        // UN pipeline en vez de 2 round-trips por sesión: una cuenta con
        // muchas sesiones abiertas (el índice inverso las acumula hasta que
        // expiran) hacía cientos de idas y vueltas a Redis por request.
        const pipeline = this.redis.pipeline();
        for (const member of members) {
            pipeline.get(this.memberKey(member));
            pipeline.ttl(this.memberKey(member));
        }
        const replies = (await pipeline.exec()) ?? [];

        const out: ActiveSession[] = [];
        const stale: string[] = [];
        for (const [i, member] of members.entries()) {
            const raw = replies[i * 2]?.[1] as string | null | undefined;
            const ttl = Number(replies[i * 2 + 1]?.[1] ?? -1);
            if (!raw) {
                stale.push(member);
                continue;
            }
            const data = JSON.parse(raw) as SessionData;
            if (sessionExpired(data)) continue;
            const idleSeconds = Math.max(0, this.env.SESSION_TTL_SECONDS - Math.max(ttl, 0));
            out.push({
                id: this.publicId(member),
                created_at: data.createdAt,
                last_seen_at: new Date(Date.now() - idleSeconds * 1000).toISOString(),
                user_agent: data.userAgent ?? '',
                ip: data.ip ?? '',
                current: this.memberIs(member, currentToken),
                impersonated: data.impersonatedBy !== undefined,
            });
        }
        // Limpieza oportunista del índice inverso (tokens ya expirados).
        if (stale.length > 0) await this.redis.srem(this.userKey(userId), ...stale);
        return out.sort((a, b) => (a.current ? -1 : b.current ? 1 : b.last_seen_at.localeCompare(a.last_seen_at)));
    }

    /** Revoca UNA sesión del usuario por su id público. `false` si no existe. */
    async destroyOneForUser(userId: number, publicId: string): Promise<boolean> {
        const members = await this.redis.smembers(this.userKey(userId));
        const match = members.find((m) => this.publicId(m) === publicId);
        if (!match) return false;
        await this.redis.del(this.memberKey(match));
        await this.redis.srem(this.userKey(userId), match);
        return true;
    }

    /** Cierra todas MENOS la actual ("cerrar sesión en los otros dispositivos"). */
    async destroyOthersForUser(userId: number, keepToken: string): Promise<number> {
        const members = await this.redis.smembers(this.userKey(userId));
        const others = members.filter((m) => !this.memberIs(m, keepToken));
        if (others.length === 0) return 0;
        await this.redis.del(...others.map((m) => this.memberKey(m)));
        await this.redis.srem(this.userKey(userId), ...others);
        return others.length;
    }

    async destroy(token: string): Promise<void> {
        const legacy = this.legacyKey(token);
        await this.redis.del(this.key(token), ...(legacy ? [legacy] : []));
    }
}
