import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OauthController } from '../src/ai/oauth.controller';
import { DCR_PER_WIDE_NETWORK_DAY, OauthService } from '../src/ai/oauth.service';
import { PersonalTokensController } from '../src/ai/tokens.controller';
import { PersonalTokensService } from '../src/ai/tokens.service';
import type { AuditService } from '../src/audit/audit.service';
import { argonGateStats, hashPassword } from '../src/auth/argon-gate';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { RegistrationGuardService } from '../src/auth/registration-guard.service';
import { SESSION_MAX_AGE_DAYS, SessionService } from '../src/auth/session.service';
import { SuperadminGuard } from '../src/authz/superadmin.guard';
import { BookingPublicService } from '../src/booking/booking-public.service';
import { wideRateKeyForIp } from '../src/common/client-ip';
import { loadEnv, type Env } from '../src/config/env';
import { memberships, personalAccessTokens, tenants, users } from '../src/db/schema';
import { CaptchaService } from '../src/forms/captcha.service';
import { MailService } from '../src/mail/mail.service';
import { SignaturesService } from '../src/signatures/signatures.service';
import { totp } from '../src/auth/totp';
import { startPostgres, startRedis, type TestPg, type TestRedis } from './helpers/containers';

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

async function waitFor<T>(probe: () => Promise<T | undefined> | T | undefined, timeoutMs = 5000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const value = await probe();
        if (value !== undefined) return value;
        if (Date.now() > deadline) throw new Error('waitFor: timeout');
        await new Promise((r) => setTimeout(r, 30));
    }
}

/** Qué código de error trae una excepción de Nest (o el texto si no es una). */
function codeOf(err: unknown): string {
    const res = (err as { response?: { code?: string } }).response;
    return res?.code ?? String((err as Error).message);
}

describe('SEC-40 — compuerta de argon2 (pura)', () => {
    it('corren como mucho 3 a la vez y, con la fila llena, responde 503 «mucho tráfico»', async () => {
        const { maxActive, maxQueue } = argonGateStats();
        let peak = 0;
        const watcher = setInterval(() => {
            peak = Math.max(peak, argonGateStats().active);
        }, 1);
        const jobs = Array.from({ length: maxActive + maxQueue + 1 }, () => hashPassword('una-clave-cualquiera').then(() => 'ok', (e: unknown) => codeOf(e)));
        const results = await Promise.all(jobs);
        clearInterval(watcher);
        expect(peak).toBeLessThanOrEqual(maxActive);
        // El que llegó con la fila llena se rechazó al instante; los primeros corrieron.
        expect(results.at(-1)).toBe('server_busy');
        expect(results.slice(0, maxActive).every((r) => r === 'ok')).toBe(true);
        expect(results.filter((r) => r !== 'ok' && r !== 'server_busy')).toHaveLength(0);
        expect(argonGateStats().active).toBe(0);
    }, 120_000);

    it('red ancha: /24 en IPv4 y /48 en IPv6', () => {
        expect(wideRateKeyForIp('203.0.113.77')).toBe('203.0.113.0/24');
        expect(wideRateKeyForIp('::ffff:203.0.113.77')).toBe('203.0.113.0/24');
        expect(wideRateKeyForIp('2001:db8:aa:bb::1')).toBe('2001:db8:aa::/48');
        expect(wideRateKeyForIp('2001:db8:aa:cc:1:2:3:4')).toBe('2001:db8:aa::/48');
        expect(wideRateKeyForIp('')).toBe('unknown');
    });
});

describe('SEC-40 — acceso, fuerza bruta, sesiones y tokens (Postgres + Redis reales)', () => {
    let pg: TestPg;
    let redisBox: TestRedis;
    let redis: Redis;
    let env: Env;
    let auth: AuthService;
    let sessions: SessionService;
    let controller: AuthController;
    let registration: RegistrationGuardService;
    const sentMail: Array<{ to: string; subject: string; text: string }> = [];
    const PASSWORD = 'clave-segura-123';
    let counter = 0;

    /** Cuenta nueva (registro real, con su empresa). */
    async function account(opts: { verified?: boolean } = {}): Promise<{ id: number; email: string; token: string; tenantId: number }> {
        counter += 1;
        const email = `sec40-${counter}-${Date.now()}@acme.test`;
        const s = await auth.register({ email, password: PASSWORD, name: `Persona ${counter}`, workspace_name: `Empresa ${counter}` });
        if (opts.verified) await pg.db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, s.user.id));
        return { id: s.user.id, email, token: s.token as string, tenantId: s.memberships[0]!.tenant_id };
    }

    function fakeReq(over: Partial<FastifyRequest> & Record<string, unknown> = {}): FastifyRequest {
        return { headers: {}, host: 'app.test', ip: '198.51.100.1', ...over } as unknown as FastifyRequest;
    }
    function fakeReply(): FastifyReply & { cookies: Array<[string, string]> } {
        const cookies: Array<[string, string]> = [];
        const reply = {
            cookies,
            setCookie: (name: string, value: string) => {
                cookies.push([name, value]);
                return reply;
            },
            clearCookie: () => reply,
            header: () => reply,
        };
        return reply as unknown as FastifyReply & { cookies: Array<[string, string]> };
    }

    beforeAll(async () => {
        [pg, redisBox] = await Promise.all([startPostgres(), startRedis()]);
        redis = new Redis(redisBox.url);
        env = loadEnv({
            REDIS_URL: redisBox.url,
            DATABASE_URL: pg.container.getConnectionUri(),
            PLATFORM_SUPERADMINS: 'root@sec40.test',
            SECRETS_KEY: 'clave-de-pruebas-para-secretos-32b',
        });
        sessions = new SessionService(redis, env);
        const mail = new MailService(env, {
            name: 'test',
            send: async (m) => {
                sentMail.push({ to: m.to, subject: m.subject, text: m.text ?? '' });
            },
        });
        auth = new AuthService(pg.db, redis, env, mail, sessions);
        registration = new RegistrationGuardService(env, new CaptchaService(redis, env, pg.db));
        controller = new AuthController(auth, env, registration);
    }, 180_000);

    afterAll(async () => {
        await redis?.quit();
        await Promise.all([pg?.stop(), redisBox?.stop()]);
    });

    // ── 1. argon2 ───────────────────────────────────────────────────────

    it('registro: un email que ya existe se rechaza ANTES de gastar un argon2', async () => {
        const a = await account();
        const before = argonGateStats().calls;
        await expect(
            auth.register({ email: a.email.toUpperCase().toLowerCase(), password: 'otra-clave-123', name: 'X', workspace_name: 'X' }),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(argonGateStats().calls).toBe(before);
    });

    // ── 2. bloqueo por cuenta + red ─────────────────────────────────────

    it('el techo por cuenta (intentos repartidos en muchas redes) frena aunque la red sea nueva', async () => {
        const a = await account();
        await redis.set(`loginfail:${a.email}`, '100', 'EX', 900);
        await expect(auth.login({ email: a.email, password: PASSWORD }, { ip: '192.0.2.200' })).rejects.toMatchObject({
            response: { code: 'too_many_attempts' },
        });
        await redis.del(`loginfail:${a.email}`);
        // IPv6: toda la /64 es UNA red (rotar direcciones dentro no sirve).
        for (let i = 0; i < 10; i++) {
            await auth.login({ email: a.email, password: 'mala-clave' }, { ip: `2001:db8:1:2::${(i + 1).toString(16)}` }).catch(() => undefined);
        }
        await expect(auth.login({ email: a.email, password: PASSWORD }, { ip: '2001:db8:1:2:ffff::9' })).rejects.toMatchObject({
            response: { code: 'too_many_attempts' },
        });
        await expect(auth.login({ email: a.email, password: PASSWORD }, { ip: '2001:db8:1:3::1' })).resolves.toHaveProperty('token');
    });

    // ── 3. sesión robada: contraseña para 2FA y cerrar sesiones; sesión atada ──

    it('el alta del 2FA, los códigos de respaldo y «cerrar las demás» piden la contraseña', async () => {
        const a = await account();
        const req = fakeReq({ authUserId: a.id, sessionToken: a.token });
        await expect(controller.setupTwoFactor(req, { password: 'no-es-esta' })).rejects.toMatchObject({ response: { code: 'invalid_password' } });
        const setup = await controller.setupTwoFactor(req, { password: PASSWORD });
        await expect(controller.enableTwoFactor(req, { code: totp(setup.secret), password: 'no-es-esta' })).rejects.toMatchObject({
            response: { code: 'invalid_password' },
        });
        const enabled = await controller.enableTwoFactor(req, { code: totp(setup.secret), password: PASSWORD });
        expect(enabled.backup_codes.length).toBeGreaterThan(0);
        // La sesión desde la que se activó cuenta como verificada con el segundo factor.
        expect((await sessions.get(a.token))!.mfa).toBe(true);
        await expect(controller.regenerateBackupCodes(req, { password: 'no-es-esta' })).rejects.toMatchObject({
            response: { code: 'invalid_password' },
        });
        await expect(controller.regenerateBackupCodes(req, { password: PASSWORD })).resolves.toHaveProperty('backup_codes');

        const other = await auth.login({ email: a.email, password: PASSWORD }, { ip: '198.51.100.50' });
        expect('mfa_required' in other).toBe(true);
        const extra = await sessions.create(a.id, { via: 'password' });
        await expect(controller.revokeOtherSessions(req, { password: 'no-es-esta' })).rejects.toMatchObject({
            response: { code: 'invalid_password' },
        });
        expect(await sessions.get(extra)).not.toBeNull();
        await expect(controller.revokeOtherSessions(req, { password: PASSWORD })).resolves.toMatchObject({ revoked_sessions: 1 });
        expect(await sessions.get(extra)).toBeNull();
    });

    it('una sesión atada a una empresa no toca la seguridad de la cuenta', async () => {
        const a = await account();
        const bound = fakeReq({ authUserId: a.id, sessionToken: a.token, boundTenantId: a.tenantId });
        const scope = { response: { code: 'session_tenant_scope' } };
        // Algunos métodos del controller cortan antes de devolver la promesa.
        const run = <T>(fn: () => T): Promise<Awaited<T>> => Promise.resolve().then(fn) as Promise<Awaited<T>>;
        await expect(run(() => controller.twoFactorStatus(bound))).rejects.toMatchObject(scope);
        await expect(controller.setupTwoFactor(bound, { password: PASSWORD })).rejects.toMatchObject(scope);
        await expect(controller.disableTwoFactor(bound, { password: PASSWORD })).rejects.toMatchObject(scope);
        await expect(controller.sessions(bound)).rejects.toMatchObject(scope);
        await expect(controller.revokeSession(bound, 'x')).rejects.toMatchObject(scope);
        await expect(controller.revokeOtherSessions(bound, { password: PASSWORD })).rejects.toMatchObject(scope);
        await expect(run(() => controller.changePassword(bound, { current_password: PASSWORD, new_password: 'otra-clave-123' }))).rejects.toBeInstanceOf(
            ForbiddenException,
        );
    });

    it('el operador quita el 2FA de una cuenta (no la propia) y queda la lista de empresas para la bitácora', async () => {
        const a = await account();
        const [op] = await pg.db.insert(users).values({ email: `op-${Date.now()}@sec40.test`, passwordHash: 'x', name: 'Op' }).returning();
        const setup = await auth.setupTwoFactor(a.id);
        await auth.enableTwoFactor(a.id, totp(setup.secret));
        await expect(auth.adminDisableTwoFactor(a.id, a.id)).rejects.toMatchObject({ response: { code: 'self_two_factor_reset' } });
        const out = await auth.adminDisableTwoFactor(op!.id, a.id);
        expect(out.tenantIds).toEqual([a.tenantId]);
        const [row] = await pg.db.select({ at: users.totpEnabledAt, secret: users.totpSecret }).from(users).where(eq(users.id, a.id));
        expect(row).toEqual({ at: null, secret: null });
        await expect(auth.adminDisableTwoFactor(op!.id, a.id)).rejects.toMatchObject({ response: { code: 'two_factor_not_enabled' } });
    });

    // ── 4. tokens que sobrevivían al cambio de contraseña; impersonación ──

    it('cambiar la contraseña revoca los tokens (API, MCP, OAuth) y lo dice', async () => {
        const a = await account();
        const [pat] = await pg.db
            .insert(personalAccessTokens)
            .values({ userId: a.id, tenantId: a.tenantId, name: 'robado', prefix: 'ib_pat_y', tokenHash: sha(`t-${a.id}`) })
            .returning({ id: personalAccessTokens.id });
        const res = await auth.changePassword(a.id, a.token, { current_password: PASSWORD, new_password: 'nueva-clave-456' });
        expect(res.revoked_tokens).toBe(1);
        const [after] = await pg.db.select({ revokedAt: personalAccessTokens.revokedAt }).from(personalAccessTokens).where(eq(personalAccessTokens.id, pat!.id));
        expect(after!.revokedAt).not.toBeNull();
        // La sesión desde la que se cambió sigue viva.
        expect(await sessions.get(a.token)).not.toBeNull();
    });

    it('impersonando no se crean tokens ni se autorizan conexiones OAuth', async () => {
        const audit = { log: async () => undefined } as unknown as AuditService;
        const tokensCtl = new PersonalTokensController(new PersonalTokensService(pg.db), audit);
        const imp = fakeReq({ authUserId: 1, impersonatedBy: 2, tenant: { tenantId: 1, role: 'admin' } as never });
        await expect(tokensCtl.create(imp, { name: 'x', scope: 'read', expires_in_days: 30, use: 'mcp' } as never)).rejects.toMatchObject({
            response: { code: 'impersonation_forbidden' },
        });
        const oauthCtl = new OauthController(new OauthService(pg.db, redis, new PersonalTokensService(pg.db)), audit);
        await expect(oauthCtl.approve(imp, 'pedido', { tenant_id: 1, scope: 'read' })).rejects.toMatchObject({
            response: { code: 'impersonation_forbidden' },
        });
    });

    // ── 5. enlaces de reset/invitación con generación ───────────────────

    it('canjear un enlace (o cambiar la contraseña) invalida los demás enlaces pendientes', async () => {
        const a = await account();
        const tokensOf = async (): Promise<string[]> => {
            const out: string[] = [];
            for (const k of await redis.keys('pwreset:*')) {
                if ((await redis.get(k))?.startsWith(`${a.id}.`)) out.push(k.slice('pwreset:'.length));
            }
            return out;
        };
        await auth.requestPasswordReset(a.email);
        await auth.requestPasswordReset(a.email);
        const [first, second] = await tokensOf();
        expect(first && second).toBeTruthy();
        await auth.resetPassword(first!, 'nueva-clave-111');
        await expect(auth.resetPassword(second!, 'otra-clave-222')).rejects.toMatchObject({ response: { code: 'invalid_reset_token' } });

        // Cambiar la contraseña estando adentro también los invalida.
        await auth.requestPasswordReset(a.email);
        const [third] = await tokensOf();
        const s = await auth.login({ email: a.email, password: 'nueva-clave-111' }, { ip: '198.51.100.9' });
        await auth.changePassword(a.id, (s as { token: string }).token, { current_password: 'nueva-clave-111', new_password: 'nueva-clave-333' });
        await expect(auth.resetPassword(third!, 'otra-clave-444')).rejects.toMatchObject({ response: { code: 'invalid_reset_token' } });

        // Un enlace de antes de esta versión (sin generación) tampoco vale si la contraseña cambió.
        await redis.set('pwreset:enlace-viejo-sin-generacion', String(a.id), 'EX', 60);
        await expect(auth.resetPassword('enlace-viejo-sin-generacion', 'otra-clave-555')).rejects.toMatchObject({
            response: { code: 'invalid_reset_token' },
        });
        // …pero el de una cuenta cuya contraseña no cambió, sí (compatibilidad).
        const b = await account();
        await redis.set('pwreset:enlace-viejo-de-b', String(b.id), 'EX', 60);
        await expect(auth.resetPassword('enlace-viejo-de-b', 'clave-de-b-666')).resolves.toBeUndefined();
    });

    // ── 6. códigos de 6 dígitos: intentos atómicos ──────────────────────

    it('firma: una ráfaga de códigos en paralelo no pasa de 5 comparaciones', async () => {
        const svc = Object.create(SignaturesService.prototype) as SignaturesService & { redis: Redis };
        (svc as unknown as { redis: Redis }).redis = redis;
        const signerId = 900_000 + counter;
        await redis.set(`sign:code:${signerId}`, JSON.stringify({ h: sha('123456'), t: 0 }), 'EX', 600);
        await redis.del(`sign:codetries:${signerId}`);
        const check = (code: string): Promise<string> =>
            (svc as unknown as { checkCode: (id: number, c: string) => Promise<void> }).checkCode(signerId, code).then(
                () => 'ok',
                (e: unknown) => codeOf(e),
            );
        const results = await Promise.all(Array.from({ length: 30 }, (_v, i) => check(String(100000 + i))));
        expect(results.filter((r) => r === 'signature_code_invalid').length).toBeLessThanOrEqual(5);
        expect(results.filter((r) => r === 'ok')).toHaveLength(0);
        // Gastados los intentos, ni el código bueno sirve.
        expect(await check('123456')).toBe('signature_code_expired');
    });

    it('agenda: una ráfaga de códigos en paralelo no pasa de 5 comparaciones', async () => {
        const svc = Object.create(BookingPublicService.prototype) as BookingPublicService;
        Object.assign(svc as unknown as Record<string, unknown>, {
            redis,
            files: { signParts: () => 'firma' },
            cachedPage: async () => ({ p: { pageId: 77 } }),
            enforce: async () => undefined,
        });
        const email = 'cita@cliente.test';
        await redis.set(`bookcode:77:${sha(email)}`, JSON.stringify({ h: sha('77:654321'), n: 0 }), 'EX', 600);
        const verify = (code: string): Promise<string> =>
            svc.verifyCode('tk', '192.0.2.1', { email, code }).then(
                () => 'ok',
                (e: unknown) => codeOf(e),
            );
        const results = await Promise.all(Array.from({ length: 30 }, (_v, i) => verify(String(200000 + i))));
        expect(results.filter((r) => r === 'booking_code_wrong').length).toBeLessThanOrEqual(4);
        expect(results.filter((r) => r === 'ok')).toHaveLength(0);
        expect(await verify('654321')).not.toBe('ok');
    });

    // ── 7. consola de plataforma con 2FA ────────────────────────────────

    it('la consola exige 2FA activo y una sesión que lo pasó; /auth/me lo anticipa', async () => {
        const [root] = await pg.db
            .insert(users)
            .values({ email: 'root@sec40.test', passwordHash: await hashPassword(PASSWORD), name: 'Root', emailVerifiedAt: new Date() })
            .returning();
        const guard = new SuperadminGuard(env, pg.db);
        const ctx = (req: Partial<FastifyRequest>): ExecutionContext =>
            ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

        await expect(guard.canActivate(ctx({ authUserId: root!.id, sessionVia: 'password' }))).rejects.toMatchObject({
            response: { code: 'platform_2fa_required' },
        });
        const me1 = await auth.me(root!.id, undefined, 'password');
        expect(me1).toMatchObject({ is_superadmin: true, platform_2fa_required: true, platform_reauth: false });

        const setup = await auth.setupTwoFactor(root!.id);
        await auth.enableTwoFactor(root!.id, totp(setup.secret));
        await expect(guard.canActivate(ctx({ authUserId: root!.id, sessionVia: 'password' }))).rejects.toMatchObject({
            response: { code: 'reauth_required' },
        });
        expect(await auth.me(root!.id, undefined, 'password', undefined, false)).toMatchObject({ platform_reauth: true });

        // Entrar con contraseña + código deja la sesión marcada.
        await redis.del(`totplast:${root!.id}`);
        const step = await auth.login({ email: 'root@sec40.test', password: PASSWORD }, { ip: '198.51.100.77' });
        if (!('mfa_required' in step)) throw new Error('se esperaba el desafío');
        const done = await auth.verifyTwoFactorLogin({ challenge: step.challenge, code: totp(setup.secret) });
        const live = await sessions.get(done.token as string);
        expect(live!.mfa).toBe(true);
        await expect(guard.canActivate(ctx({ authUserId: root!.id, sessionVia: 'password', sessionMfa: true }))).resolves.toBe(true);
        expect(await auth.me(root!.id, undefined, 'password', undefined, true)).toMatchObject({
            is_superadmin: true,
            platform_reauth: false,
            platform_2fa_required: false,
        });
    });

    // ── 8. olvidé mi contraseña sin delatar por tiempo ──────────────────

    it('«olvidé mi contraseña» responde antes de buscar la cuenta y el correo sale después', async () => {
        const a = await account();
        const before = sentMail.length;
        await controller.forgotPassword({ email: a.email }, fakeReq());
        await controller.forgotPassword({ email: `nadie-${Date.now()}@acme.test` }, fakeReq());
        const mail = await waitFor(() => sentMail.slice(before).find((m) => m.to === a.email && /Restablecer/.test(m.subject)));
        expect(mail.text).toMatch(/reset\?token=/);
        expect(sentMail.slice(before).filter((m) => /Restablecer/.test(m.subject))).toHaveLength(1);
    });

    // ── 9. anti-robots del registro; invitar con el correo confirmado ────

    it('registro: cerrado, campo trampa, sello y captcha de la plataforma (falla cerrado)', async () => {
        const closed = new RegistrationGuardService({ ...env, REGISTRATION_OPEN: false });
        await expect(closed.assertAllowed({ stamp: closed.newStamp(Date.now() - 5000) }, '1.2.3.4')).rejects.toMatchObject({
            response: { code: 'registration_closed' },
        });
        expect((await closed.options()).open).toBe(false);

        const g = new RegistrationGuardService(env);
        const old = g.newStamp(Date.now() - 5000);
        await expect(g.assertAllowed({ hp: 'http://spam.test', stamp: old }, '1.2.3.4')).rejects.toMatchObject({ response: { code: 'register_rejected' } });
        await expect(g.assertAllowed({}, '1.2.3.4')).rejects.toMatchObject({ response: { code: 'register_stale' } });
        await expect(g.assertAllowed({ stamp: `${Date.now() - 5000}.firma-falsa` }, '1.2.3.4')).rejects.toMatchObject({ response: { code: 'register_stale' } });
        await expect(g.assertAllowed({ stamp: g.newStamp() }, '1.2.3.4')).rejects.toMatchObject({ response: { code: 'register_too_fast' } });
        await expect(g.assertAllowed({ stamp: old }, '1.2.3.4')).resolves.toBeUndefined();

        // Con llaves de captcha en la plataforma: sin token no hay alta; con uno aprobado, sí.
        class FakeCaptcha extends CaptchaService {
            protected override async post(_url: string, form: string): Promise<{ status: number; body: string }> {
                return { status: 200, body: JSON.stringify({ success: new URLSearchParams(form).get('response') === 'humano' }) };
            }
        }
        const captcha = new FakeCaptcha(redis, env, pg.db);
        await captcha.setPlatform({ provider: 'turnstile', site_key: '0x4AAAAAAAAAAAAAAAAAAAAA', secret: 'secreto-del-captcha' });
        const withKeys = new RegistrationGuardService(env, captcha);
        expect((await withKeys.options()).captcha).toEqual({ provider: 'turnstile', site_key: '0x4AAAAAAAAAAAAAAAAAAAAA' });
        await expect(withKeys.assertAllowed({ stamp: old }, '1.2.3.4')).rejects.toMatchObject({ response: { code: 'captcha_required' } });
        await expect(withKeys.assertAllowed({ stamp: old, captcha_token: 'robot' }, '1.2.3.4')).rejects.toMatchObject({ response: { code: 'captcha_failed' } });
        await expect(withKeys.assertAllowed({ stamp: old, captcha_token: 'humano' }, '1.2.3.4')).resolves.toBeUndefined();
        const frame = await withKeys.captchaFrame();
        expect(frame!.csp).toContain("frame-ancestors 'self'");
        expect(frame!.csp).toContain('https://challenges.cloudflare.com');
        expect(frame!.html).not.toContain('secreto-del-captcha');
        await captcha.clearPlatform();
        expect(await withKeys.captchaFrame()).toBeNull();
    });

    it('el registro por HTTP pasa por el anti-robots y el token no viaja en el JSON (sólo en la cookie)', async () => {
        const email = `http-${Date.now()}@acme.test`;
        const body = { email, password: PASSWORD, name: 'Web', workspace_name: 'Web SA' };
        await expect(controller.register(body, fakeReply(), fakeReq())).rejects.toMatchObject({ response: { code: 'register_stale' } });
        const reply = fakeReply();
        const session = await controller.register({ ...body, stamp: registration.newStamp(Date.now() - 3000) }, reply, fakeReq());
        expect(session.token).toBeUndefined();
        expect(reply.cookies[0]![1]).toMatch(/^[A-Za-z0-9_-]{43}$/);
        const login = await controller.login({ email, password: PASSWORD }, fakeReply(), fakeReq());
        expect((login as { token?: string }).token).toBeUndefined();
    });

    it('invitar al equipo exige haber confirmado el correo', async () => {
        const a = await account();
        await expect(auth.addToTenant(a.tenantId, { email: `nuevo-${Date.now()}@acme.test`, role: 'agent' }, { invitedById: a.id })).rejects.toMatchObject({
            response: { code: 'email_unverified' },
        });
        await pg.db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, a.id));
        await expect(auth.addToTenant(a.tenantId, { email: `nuevo2-${Date.now()}@acme.test`, role: 'agent' }, { invitedById: a.id })).resolves.toHaveProperty('invited', true);
    });

    // ── 10. sesiones: hash en Redis, compatibilidad y vida máxima ───────

    it('Redis guarda el hash del token (no el token); las sesiones viejas se migran al usarse', async () => {
        const a = await account();
        expect(await redis.exists(`sess:${a.token}`)).toBe(0);
        expect(await redis.exists(`sess:${sha(a.token)}`)).toBe(1);
        const index = await redis.smembers(`usess:${a.id}`);
        expect(index).toContain(sha(a.token));
        expect(index).not.toContain(a.token);
        // Un hash usado como token no sirve (ni «mueve» la sesión de otro).
        expect(await sessions.get(sha(a.token))).toBeNull();
        expect(await sessions.get(a.token)).not.toBeNull();

        // Sesión de antes (clave con el token crudo).
        const legacy = 'L'.repeat(43);
        await redis.set(`sess:${legacy}`, JSON.stringify({ userId: a.id, createdAt: new Date().toISOString(), via: 'password' }), 'EX', 3600);
        await redis.sadd(`usess:${a.id}`, legacy);
        const list = await auth.listSessions(a.id, legacy);
        expect(list.find((s) => s.current)?.id).toBe(sha(legacy).slice(0, 16));
        expect((await sessions.get(legacy))?.userId).toBe(a.id);
        expect(await redis.exists(`sess:${legacy}`)).toBe(0);
        expect(await redis.ttl(`sess:${sha(legacy)}`)).toBeGreaterThan(0);
        expect(await redis.smembers(`usess:${a.id}`)).not.toContain(legacy);
        await auth.revokeSession(a.id, sha(legacy).slice(0, 16));
        expect(await sessions.get(legacy)).toBeNull();
    });

    it('una sesión muere a los 90 días de abierta aunque se use todos los días', async () => {
        const a = await account();
        const key = `sess:${sha(a.token)}`;
        const data = JSON.parse((await redis.get(key))!) as { createdAt: string };
        data.createdAt = new Date(Date.now() - (SESSION_MAX_AGE_DAYS + 1) * 86_400_000).toISOString();
        await redis.set(key, JSON.stringify(data), 'EX', 3600);
        expect(await sessions.peek(a.token)).toBeNull();
        expect(await sessions.get(a.token)).toBeNull();
        expect(await redis.exists(key)).toBe(0);
    });

    // ── 11. OAuth: reuso de un refresh rotado; cupo de registro por red ancha ──

    it('OAuth: reusar un refresh ya rotado revoca la conexión entera; el registro tiene cupo por red ancha', async () => {
        const tokens = new PersonalTokensService(pg.db);
        const oauth = new OauthService(pg.db, redis, tokens);
        const [t] = await pg.db.insert(tenants).values({ slug: `oauth-sec40-${Date.now()}`, name: 'OAuth', plan: 'pro' }).returning();
        const [u] = await pg.db.insert(users).values({ email: `oauth-${Date.now()}@sec40.test`, name: 'O', passwordHash: 'x' }).returning();
        await pg.db.insert(memberships).values({ tenantId: t!.id, userId: u!.id, role: 'manager' });
        const client = await oauth.registerClient({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }, '198.51.100.3');
        const issued = await tokens.issueForClient({
            userId: u!.id,
            tenantId: t!.id,
            scope: 'read',
            clientId: client.client_id,
            clientName: 'Claude',
            accessTtlMs: 60_000,
            refreshTtlMs: 86_400_000,
        });
        const second = await oauth.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: issued.refreshToken }, undefined);
        // Pasado el margen de reintento, el refresh viejo reaparece: alguien tiene una copia.
        const usedKey = `oauth:rt-used:${sha(issued.refreshToken)}`;
        const [rowId] = (await redis.get(usedKey))!.split(':');
        await redis.set(usedKey, `${rowId}:${Date.now() - 60_000}`, 'EX', 600);
        await expect(
            oauth.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: issued.refreshToken }, undefined),
        ).rejects.toMatchObject({ error: 'invalid_grant' });
        // La conexión entera quedó revocada: ni el acceso ni el refresh vigentes sirven.
        expect(await tokens.resolve(second.access_token)).toBeNull();
        await expect(
            oauth.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: second.refresh_token }, undefined),
        ).rejects.toMatchObject({ error: 'invalid_grant' });

        // Registro dinámico: con el cupo diario de la /48 gastado, otra /64 de la misma /48 no registra…
        const day = new Date().toISOString().slice(0, 10);
        await redis.set(`oauth:dcr:wide:${day}:2001:db8:77::/48`, String(DCR_PER_WIDE_NETWORK_DAY), 'EX', 3600);
        await expect(oauth.registerClient({ redirect_uris: ['https://claude.ai/cb'] }, '2001:db8:77:5::1')).rejects.toMatchObject({ status: 429 });
        // …y desde otra red ancha, sí.
        await expect(oauth.registerClient({ redirect_uris: ['https://claude.ai/cb'] }, '2001:db8:78:5::1')).resolves.toHaveProperty('client_id');
    });
});
