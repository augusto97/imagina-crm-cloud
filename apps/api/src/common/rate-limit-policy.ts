import { isIP } from 'node:net';
import { rateKeyForIp } from './client-ip';
import { routePath, type RoutePathSource } from './route-path';

/**
 * Rate limiting por IP (SEC-05): bucket general + uno estricto para las rutas
 * sensibles (login/registro/reset/portal) para frenar fuerza bruta, credential
 * stuffing y el DoS de CPU del verify argon2.
 *
 * SEC-28 (v0.1.225): las decisiones se toman sobre el PATH, nunca sobre
 * `req.url` entero (`POST /auth/register?/health` salteaba el límite). Y sobre
 * la RUTA que resolvió el router (`routePath`), no sobre el texto de la
 * dirección: `/auth/logi%6e` y `/auth/login#x` llegan al mismo controlador que
 * `/auth/login` y antes se quedaban con el límite general (40 veces más alto).
 *
 * SEC-48 — Cada clase de ruta cuenta en SU bolsa (`rateLimitKeyFor`): antes
 * había un solo contador por IP para todo, así que una oficina detrás de una
 * misma IP (NAT) que usaba la app gastaba el cupo del login (y al revés: un
 * ataque al login dejaba sin app a toda la oficina).
 */
const SENSITIVE_ROUTES = new Set(
    [
        '/auth/login',
        '/auth/login/2fa',
        '/auth/register',
        '/auth/forgot-password',
        '/auth/reset-password',
        // SEC-48 — las que piden la contraseña o el código de nuevo, y la
        // que manda un correo.
        '/auth/change-password',
        '/auth/2fa/enable',
        '/auth/2fa/disable',
        '/auth/verify-email/resend',
        '/portal/consume',
        // v0.1.289 — entrar al portal con contraseña y pedir un enlace.
        '/portal/login',
        '/portal/request-access',
    ].map((p) => `/api/v1${p}`),
);

/**
 * SEC-48 — El OAuth del MCP (registro dinámico, canje y renovación de
 * tokens). Su propia bolsa: los clientes MCP de un mismo proveedor (claude.ai,
 * Cursor) llegan desde pocas IPs compartidas por muchas personas, así que no
 * pueden caer en la del login (15 por minuto); y tampoco comparten la general.
 * Los códigos y tokens son aleatorios largos (no se adivinan) y el registro
 * tiene además su tope por red y por día (oauth.service).
 */
const OAUTH_ROUTES = new Set(['/oauth/register', '/oauth/token', '/oauth/revoke'].map((p) => `/api/v1${p}`));

/**
 * Avisos que llegan todos de la misma IP y en ráfagas (van firmados o con token):
 * v0.1.207 tienda (WooCommerce APAGA el aviso tras varias entregas fallidas),
 * v0.1.251 pagos de Mercado Pago / Wompi, D3 WhatsApp, SMS (ADR-S82) y el
 * complemento de WordPress (ADR-S84).
 */
const BURST_PREFIXES = [
    '/api/v1/public/store-hooks/',
    '/api/v1/public/collections/',
    '/api/v1/public/whatsapp/',
    '/api/v1/public/sms/',
    '/api/v1/public/site-hooks/',
];

const HEALTH_ROUTES = new Set(['/api/v1/health', '/api/v1/health/live', '/api/v1/health/ready']);
const LIVENESS_ROUTE = '/api/v1/health/live';
/** El `ask` del certificado a pedido de Caddy (deploy/Caddyfile): lo llama Caddy desde esta máquina. */
const DOMAIN_CHECK_ROUTE = '/api/v1/public/domains/check';

/**
 * Entradas que guarda el contador en memoria (por proceso). La de fábrica de
 * @fastify/rate-limit es 5.000: con más visitantes distintos que eso en un
 * minuto (un ataque desde muchas IPs) el contador olvidaba a los primeros y
 * los dejaba empezar de cero. 100.000 claves son unos pocos MB.
 */
export const RATE_LIMIT_CACHE_SIZE = 100_000;

/** Cada clase de ruta cuenta aparte. */
export type RateLimitBucket = 'auth' | 'oauth' | 'burst' | 'health' | 'general';

export function isSensitiveRoute(req: RoutePathSource): boolean {
    return SENSITIVE_ROUTES.has(routePath(req));
}

export function rateLimitBucketFor(req: RoutePathSource): RateLimitBucket {
    const path = routePath(req);
    if (SENSITIVE_ROUTES.has(path)) return 'auth';
    if (OAUTH_ROUTES.has(path)) return 'oauth';
    if (HEALTH_ROUTES.has(path)) return 'health';
    return BURST_PREFIXES.some((p) => path.startsWith(p)) ? 'burst' : 'general';
}

export function rateLimitMaxFor(
    req: RoutePathSource,
    env: { RATE_LIMIT_AUTH_MAX: number; RATE_LIMIT_MAX: number },
): number {
    switch (rateLimitBucketFor(req)) {
        case 'auth':
            return env.RATE_LIMIT_AUTH_MAX;
        case 'oauth':
            return env.RATE_LIMIT_AUTH_MAX * 8;
        case 'burst':
            return env.RATE_LIMIT_MAX * 10;
        default:
            return env.RATE_LIMIT_MAX;
    }
}

/**
 * v0.1.525 — El tope de TODAS las sesiones válidas de una misma dirección
 * juntas (una oficina, un hotel): alto, para que nadie se quede sin app por sus
 * compañeros, pero con techo para que muchas cuentas desde un solo lugar no
 * puedan cargar el servidor. 12.000 por minuto con el valor de fábrica.
 */
export function officeLimitMax(env: { RATE_LIMIT_MAX: number }): number {
    return env.RATE_LIMIT_MAX * 20;
}

/**
 * La clave del contador: el visitante (`rateKeyForIp`: IPv4, o su red /64)
 * más la bolsa de la ruta. La general sin prefijo (como siempre) o, con una
 * sesión ya COMPROBADA, la persona (`u:<id>`, ver `common/rate-limit.ts`).
 */
export function rateLimitKeyFor(req: RoutePathSource & { ip?: string }, person?: string): string {
    const who = rateKeyForIp(req.ip);
    const bucket = rateLimitBucketFor(req);
    return bucket === 'general' ? (person ?? who) : `${bucket}:${who}`;
}

export function isHealthProbe(req: RoutePathSource): boolean {
    return HEALTH_ROUTES.has(routePath(req));
}

/** ¿El pedido viene de esta misma máquina (sin pasar por el proxy)? */
export function isLoopbackIp(ip: string | null | undefined): boolean {
    const bare = String(ip ?? '')
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, '')
        .replace(/^::ffff:/, '');
    if (bare === '::1') return true;
    return isIP(bare) === 4 && bare.startsWith('127.');
}

/**
 * Lo que no pasa por el límite:
 * - `/health/live`, de quien sea: no toca la base ni Redis (responde «vivo»).
 * - `/health` y `/health/ready` sólo desde esta máquina (el guardián, el
 *   deploy): desde afuera cuentan en su propia bolsa, y su consulta a la base
 *   se guarda un segundo (health.controller), así que no sirven para cargarla.
 * - El `ask` de Caddy (`/public/domains/check`) desde esta máquina: es Caddy
 *   preguntando por cada certificado; antes gastaba el cupo de 127.0.0.1.
 *
 * `req.ip` ya es la IP real del visitante detrás del proxy de confianza
 * (`TRUST_PROXY`): un `X-Forwarded-For: 127.0.0.1` inventado no la cambia
 * (el proxy agrega la dirección real a la derecha y esa es la que vale).
 */
export function isRateLimitExempt(req: RoutePathSource & { ip?: string }): boolean {
    const path = routePath(req);
    if (path === LIVENESS_ROUTE) return true;
    if (!HEALTH_ROUTES.has(path) && path !== DOMAIN_CHECK_ROUTE) return false;
    return isLoopbackIp(req.ip);
}
