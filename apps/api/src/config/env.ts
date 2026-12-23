import { z } from 'zod';

const boolFromString = z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    /**
     * En qué dirección escucha el API. Vacío = `127.0.0.1` en producción (el
     * nginx/Caddy de la misma máquina es el único que le habla: el puerto no
     * queda abierto a internet aunque el firewall lo deje pasar) y `0.0.0.0`
     * en desarrollo. Ver `common/http-server.ts`.
     */
    HOST: z.string().trim().default(''),
    /**
     * Topes de tiempo del servidor HTTP (ms). Fastify los trae en 0 (sin
     * tope): una conexión que manda el pedido gota a gota («slowloris») la
     * tenía abierta para siempre. Ver `common/http-server.ts`.
     */
    HTTP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(0).default(300_000),
    HTTP_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(0).default(120_000),
    HTTP_KEEP_ALIVE_TIMEOUT_MS: z.coerce.number().int().min(1).default(72_000),
    DATABASE_URL: z
        .string()
        .url()
        .default('postgres://imagina:imagina@localhost:5432/imagina_base'),
    REDIS_URL: z.string().url().default('redis://localhost:6379'),
    /**
     * Tope por comando del cliente Redis PRINCIPAL (sesiones, caches, freno
     * por cuenta). Sin él, con Redis colgado (pausado, sin responder pero con
     * el socket abierto) cada pedido con sesión y `/health/ready` quedaban
     * esperando para siempre. Las colas de BullMQ usan sus propias conexiones
     * (necesitan comandos bloqueantes) y no lo heredan.
     */
    REDIS_COMMAND_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
    SESSION_TTL_SECONDS: z.coerce
        .number()
        .int()
        .positive()
        .prefault(60 * 60 * 24 * 30),
    COOKIE_SECURE: boolFromString,
    /**
     * SEC-27 (v0.1.226) — el SMTP PROPIO de una empresa (y el diagnóstico)
     * sólo puede apuntar a direcciones públicas: antes una empresa ponía
     * `127.0.0.1:25` y relayaba por el MTA local del servidor, o escaneaba la
     * red interna con el botón "Diagnosticar". Una instalación self-hosted con
     * un relay interno de verdad lo habilita con `1`. (El SMTP de PLATAFORMA lo
     * configura el operador y no pasa por este control.)
     */
    SMTP_ALLOW_PRIVATE_HOSTS: boolFromString,
    /**
     * v0.1.243 — mismo criterio para las bases de datos de las empresas
     * (SQL Server / Azure SQL): sólo direcciones públicas, salvo que una
     * instalación propia necesite llegar a una base de su red interna.
     */
    SQL_ALLOW_PRIVATE_HOSTS: boolFromString,
    /**
     * v0.1.268 (ADR-S36) — y para el almacenamiento propio de las empresas
     * (bucket S3-compatible): sólo direcciones públicas, salvo un MinIO de la
     * red interna en una instalación propia.
     */
    STORAGE_ALLOW_PRIVATE_HOSTS: boolFromString,
    /** v0.1.269 — API de Google Drive (los tests apuntan a un falso). */
    GOOGLE_DRIVE_API_URL: z.string().default('https://www.googleapis.com'),
    /** v0.1.282 — OAuth de Google (código de dispositivo de las copias del servidor). */
    GOOGLE_OAUTH_URL: z.string().default('https://oauth2.googleapis.com'),
    /** D5 — APIs de calendario de la agenda (horarios ocupados y eventos); los tests apuntan a un falso. */
    GOOGLE_CALENDAR_API_URL: z.string().default('https://www.googleapis.com'),
    /** v0.1.459 (G3) — API de Google Sheets (sincronizar una lista con una hoja); los tests apuntan a un falso. */
    GOOGLE_SHEETS_API_URL: z.string().default('https://sheets.googleapis.com'),
    MS_GRAPH_API_URL: z.string().default('https://graph.microsoft.com'),
    /**
     * v0.1.458 — API de Airtable («Importar de Airtable»). Sólo los tests y el
     * entorno de desarrollo la apuntan a un doble (`scripts/dev/fake-airtable.mjs`):
     * en producción se IGNORA y siempre es `https://api.airtable.com`.
     */
    AIRTABLE_API_URL: z.string().default(''),
    /** v0.1.349 — De dónde se bajan los festivos por país (iCal de Google); los tests apuntan a un falso. */
    HOLIDAYS_ICS_BASE: z.string().default('https://calendar.google.com'),
    /**
     * v0.1.283 (ADR-S43) — Hash SHA-256 del código del modo recuperación que
     * imprime `install.sh`. Vacío = no hay modo recuperación. Aunque quede
     * puesto, el modo se apaga solo apenas la base tiene un usuario.
     */
    RECOVERY_CODE_SHA256: z.string().default(''),
    /** Script que aplica la copia (default: current/deploy/recover-from-snapshot.sh). */
    RECOVERY_SCRIPT: z.string().default(''),
    // Secret del webhook de billing (stand-in de la firma de Stripe). Vacío
    // = webhook deshabilitado.
    BILLING_WEBHOOK_SECRET: z.string().default(''),

    // --- Endurecimiento HTTP (SEC-05).
    // Confiar en X-Forwarded-For (para ver la IP real del cliente detrás de
    // nginx/Caddy). El despliegue SIEMPRE está detrás de un reverse proxy, así
    // que default true; poner en false solo si el API se expone directo.
    /**
     * En QUÉ proxy se confía para leer `X-Forwarded-*` (v0.1.202).
     *
     * De ahí salen el IP del rate limit, el que se muestra en "Dispositivos
     * conectados" y el host del que se deriva el issuer OAuth (ADR-S21 fase
     * 4). El valor histórico era `true` = confiar en TODA la cadena, y eso
     * deja que un cliente DIRECTO se invente la suya: verificado contra este
     * mismo API, un `X-Forwarded-Host: atacante.test` se volvía el issuer.
     *
     * El default pasa a `loopback`: el despliegue de este repo tiene a Caddy
     * o nginx en la MISMA máquina, así que sólo se le cree al proxy local.
     * Admite cualquier dirección o rango que entienda `proxy-addr`
     * (`loopback`, `uniquelocal`, `10.0.0.0/8`, una IP, o varias por coma).
     *
     * OJO: un NÚMERO no sirve. Desde fastify 5.12 —el release que cerró el
     * aviso de spoofing— un hop-count "falla cerrado" y NO confía en nadie,
     * así que el proxy legítimo dejaría de funcionar en silencio. Si llega
     * uno se avisa y se usa el default.
     */
    TRUST_PROXY: z
        .string()
        .default('loopback')
        .transform((v): boolean | string => {
            if (v === 'true') return true;
            if (v === 'false') return false;
            if (/^\d+$/.test(v.trim())) {
                console.warn(
                    `[env] TRUST_PROXY=${v} es un número y desde fastify 5.12 eso significa "no confiar en ningún proxy". ` +
                        'Se usa `loopback`; pon la dirección o el rango del proxy si no está en esta máquina.',
                );
                return 'loopback';
            }
            return v;
        }),
    // Tope de tamaño de body (bytes). Acota payloads abusivos; con holgura para
    // imports por lotes.
    BODY_LIMIT_BYTES: z.coerce.number().int().positive().prefault(2 * 1024 * 1024),
    /**
     * v0.1.339 (ADR-S88) — tope del cuerpo de «Crear desde un archivo» (las
     * hojas viajan como texto). Sólo lo usan esas rutas, con su propio tipo de
     * contenido; el resto del API sigue con BODY_LIMIT_BYTES.
     */
    FILE_IMPORT_BODY_LIMIT_BYTES: z.coerce.number().int().positive().prefault(24 * 1024 * 1024),
    /** Directorio de archivos subidos (driver local de FileStorage — ADR-S16). */
    UPLOADS_DIR: z.string().default('./data/uploads'),
    /**
     * v0.1.292 — Dónde está el build del front (`dist-cloud`): el API sirve
     * desde ahí la página pública de un tablero (`cloud-public/index.html`).
     * Vacío = se busca solo (`<release>/web` en producción, `apps/web/dist-cloud`
     * en el repo). En desarrollo, sin esto, la página carga los módulos de vite.
     */
    WEB_DIST_DIR: z.string().default(''),
    /** Tamaño máximo por archivo subido (multipart). */
    MAX_UPLOAD_BYTES: z.coerce.number().int().positive().prefault(20 * 1024 * 1024),
    /**
     * Secreto de las URLs firmadas de archivos (portal del cliente — ADR-S16).
     * Vacío = se genera uno aleatorio al bootear (las URLs mueren al reiniciar;
     * en producción conviene fijarlo para que sobrevivan al deploy).
     */
    FILES_SIGNING_SECRET: z.string().default(''),
    /** Driver de storage de archivos (ADR-S16): local (default) o s3. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    S3_ENDPOINT: z.string().default(''),
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: z.string().default(''),
    S3_ACCESS_KEY_ID: z.string().default(''),
    S3_SECRET_ACCESS_KEY: z.string().default(''),
    /** true para MinIO y providers path-style. */
    S3_FORCE_PATH_STYLE: boolFromString.prefault('true'),
    // Pedidos por minuto: el general, por persona con sesión (y ×20 por IP) o por IP
    // sin ella; y el estricto, por IP, para auth/portal.
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
    RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(15),
    /**
     * v0.1.352 (ADR-S95) — Cuántas páginas públicas (formularios, agendas,
     * horarios) se pueden armar A LA VEZ consultando la base. Lo público no
     * puede llevarse todas las conexiones del pool (`DB_POOL_MAX`, 20 por
     * defecto) y frenar la app del equipo; lo que no entra espera en fila.
     */
    PUBLIC_DB_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(8),
    /**
     * v0.1.392 — Cuántas tareas de automatizaciones corre A LA VEZ cada
     * servidor. Los pasos que esperan a otro servicio (webhook, correo,
     * WhatsApp, SMS, apps conectadas) ya no tienen una conexión a la base
     * abierta mientras esperan, así que se pueden correr bastantes más que las
     * 5 de antes. Cada tarea usa a lo sumo una o dos conexiones a la vez: con
     * `DB_POOL_MAX` 20, no conviene pasar de ~10.
     */
    AUTOMATIONS_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(10),
    /**
     * SEC-47 — cuántas tareas de automatizaciones de UNA MISMA
     * empresa corren a la vez (en todos los procesos). Lo que pasa del tope
     * espera su cupo en la cola sin ocupar un lugar: una empresa con corridas
     * largas ya no deja a las demás esperando.
     */
    AUTOMATIONS_TENANT_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(3),
    /**
     * v0.1.393 — Buzones de la mesa de ayuda que se leen A LA VEZ por servidor
     * (antes 3 fijos). Leer un buzón es casi todo red (conectar por IMAP y
     * bajar los correos): con 3, unos 90 buzones por minuto como mucho.
     */
    HELPDESK_POLL_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(8),
    /**
     * `off` = este proceso es API pura: encola pero no toma trabajos en segundo
     * plano ni registra tareas periódicas (otro proceso con `on` los hace).
     * Lo lee `redis/queue-runtime.ts` directo de `process.env`.
     */
    WORKERS: z.enum(['on', 'off']).default('on'),
    /**
     * Cuánto se espera al apagar a los trabajos en curso antes de cerrar los
     * workers a la fuerza. Tiene que ser MENOR que el `TimeoutStopSec` de
     * systemd (20 s en `deploy/imagina-api.service`).
     */
    WORKERS_DRAIN_MS: z.coerce.number().int().min(0).max(600_000).default(14_000),
    // Token opcional para GET /metrics (SEC-17). Vacío = abierto (dev). Seteado
    // = requiere `Authorization: Bearer <token>` (compatible con scrapers).
    METRICS_TOKEN: z.string().default(''),
    // Clave opcional de cifrado de secretos en reposo (SEC-20). Vacío = texto
    // plano (actual). Seteada = AES-256-GCM del password SMTP de plataforma.
    SECRETS_KEY: z.string().default(''),
    // Clave pública opcional para verificar la FIRMA de los releases (SEC-12).
    // Vacío = solo checksum (actual). PEM de una clave pública (ed25519/RSA).
    UPDATER_PUBLIC_KEY: z.string().default(''),

    // --- Email (ADR-S11). `log` (default) escribe el mail al logger; `smtp`
    // usa nodemailer contra un servidor SMTP real. Elegir `smtp` sin SMTP_HOST
    // cae a `log` con un warning (no rompe el arranque).
    MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
    MAIL_FROM: z.string().default('Imagina Base <no-reply@imagina.base>'),
    // Origen público del SPA — para construir URLs absolutas en emails (magic
    // link del portal, etc.). Sin barra final.
    APP_BASE_URL: z
        .string()
        .url()
        .default('http://localhost:5174')
        .transform((v) => v.replace(/\/$/, '')),
    // Dominio base de la plataforma (ADR-S17), ej. `app.imaginabase.com`:
    // habilita los subdominios automáticos `slug.BASE` y es el destino del
    // CNAME de los dominios propios. Vacío = solo dominios propios exactos
    // (el target del CNAME se deriva del host de APP_BASE_URL).
    PUBLIC_BASE_DOMAIN: z
        .string()
        .default('')
        .transform((v) => v.trim().toLowerCase().replace(/\.$/, '')),
    SMTP_HOST: z.string().default(''),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: boolFromString,
    SMTP_USER: z.string().default(''),
    SMTP_PASS: z.string().default(''),
    // v0.1.434 — correos por segundo que acepta ese SMTP (vacío = 1). La app
    // espacia los envíos para no recibir «452 … limit exceeded».
    SMTP_MAX_PER_SECOND: z.preprocess(
        (v) => (v === '' || v === undefined || v === null ? undefined : v),
        z.coerce.number().min(0.1).max(50).optional(),
    ),

    // --- Pagos (ADR-S12). Cada proveedor se habilita al setear sus
    // credenciales; sin ellas el proveedor queda deshabilitado (no rompe).
    PAYPAL_ENV: z.enum(['sandbox', 'live']).default('sandbox'),
    PAYPAL_CLIENT_ID: z.string().default(''),
    PAYPAL_CLIENT_SECRET: z.string().default(''),
    PAYPAL_WEBHOOK_ID: z.string().default(''),
    MERCADOPAGO_ACCESS_TOKEN: z.string().default(''),
    MERCADOPAGO_WEBHOOK_SECRET: z.string().default(''),
    /**
     * Sólo desarrollo/pruebas: apunta la pasarela a un Mercado Pago SIMULADO
     * (los E2E no tienen credenciales reales). En producción se ignora.
     */
    MERCADOPAGO_API_URL: z.string().default(''),
    /**
     * v0.1.251 — sólo desarrollo/pruebas: Wompi SIMULADO (base de la API y de
     * la página de pago). En producción se ignoran.
     */
    WOMPI_API_URL: z.string().default(''),
    WOMPI_CHECKOUT_URL: z.string().default(''),
    /**
     * v0.1.372 — sólo desarrollo/pruebas: PayPal SIMULADO para los cobros de
     * las empresas (`<base>/live` y `<base>/sandbox`). En producción se ignora.
     */
    PAYPAL_COLLECT_API_URL: z.string().default(''),
    /**
     * v0.1.289 — sólo desarrollo/pruebas: verificación de captcha SIMULADA
     * (Turnstile/hCaptcha/reCAPTCHA no alcanzan el entorno de pruebas). En
     * producción se ignora: los tokens se verifican siempre con el proveedor.
     */
    CAPTCHA_SITEVERIFY_URL: z.string().default(''),
    /**
     * D3 — WhatsApp oficial: sólo desarrollo/pruebas, una Graph API SIMULADA
     * (los E2E no tienen una cuenta de Meta). En producción se ignora.
     */
    META_GRAPH_URL: z.string().default(''),
    /**
     * Versión de la Graph API (vacío = la de la app, hoy v26.0). Se puede
     * adelantar sin un release cuando Meta anuncia que la vigente vence.
     */
    META_GRAPH_VERSION: z
        .string()
        .default('')
        .refine((v) => v === '' || /^v\d{1,3}\.\d{1,2}$/.test(v), { message: 'META_GRAPH_VERSION se escribe como v26.0' }),
    /**
     * v0.1.332 — SMS: sólo desarrollo/pruebas, las APIs SIMULADAS de los
     * proveedores (`scripts/dev/fake-sms.mjs`). En producción se ignoran. La de
     * Infobip es por cuenta (un campo de la conexión), no va aquí.
     */
    SMS_TWILIO_API_URL: z.string().default(''),
    SMS_BULKGATE_API_URL: z.string().default(''),
    SMS_LABSMOBILE_API_URL: z.string().default(''),
    SMS_ONURIX_API_URL: z.string().default(''),

    // --- Superadmins de plataforma (no de workspace): emails separados por coma.
    // Único rol que puede operar la auto-actualización del servidor.
    PLATFORM_SUPERADMINS: z
        .string()
        .default('')
        .transform((v) =>
            v
                .split(',')
                .map((e) => e.trim().toLowerCase())
                .filter(Boolean),
        ),
    /**
     * SEC-46 — La consola de plataforma exige que el superadmin tenga activa la
     * verificación en dos pasos y que la sesión la haya pasado al entrar
     * (`platform_2fa_required`). Salida de EMERGENCIA (perdiste el teléfono y
     * los códigos de respaldo): `PLATFORM_ALLOW_NO_2FA=1` deja entrar con la
     * contraseña sola. Apagado por defecto; quitarlo apenas se recupere el acceso.
     */
    PLATFORM_ALLOW_NO_2FA: boolFromString,
    /**
     * SEC-46 — Registro público (`POST /auth/register`). `false`/`0` lo cierra:
     * la pantalla de alta lo dice y las cuentas nuevas se crean sólo por
     * invitación (Miembros o la consola). Abierto por defecto.
     */
    REGISTRATION_OPEN: z
        .string()
        .default('true')
        .transform((v) => !['false', '0', 'no', 'off'].includes(v.trim().toLowerCase())),

    // --- Auto-actualización desde GitHub Releases (ADR-S13).
    UPDATER_GITHUB_REPO: z.string().default('augusto97/imagina-crm-cloud'),
    UPDATER_CHANNEL: z.string().default('stable'),
    UPDATER_GITHUB_TOKEN: z.string().default(''), // requerido sólo si el repo es privado
    // `base` del layout de releases atómicos: DOS niveles arriba del app root
    // (releases/<ts>_<ver>/apps/api → base). En dev queda vacío = updater off.
    UPDATER_BASE_PATH: z.string().default(''),
    // v0.1.278 — 3 (antes 5): cada release trae sus node_modules.
    UPDATER_KEEP_RELEASES: z.coerce.number().int().positive().default(3),
    // v0.1.278 — espacio libre mínimo para empezar una actualización.
    UPDATER_MIN_FREE_MB: z.coerce.number().int().positive().default(1024),
    // v0.1.337 — contenedor de Postgres del compose de producción: la app le
    // devuelve la carpeta del archivo de WAL a postgres (`docker exec -u 0`)
    // si el archivado falla por permiso.
    PG_CONTAINER: z.string().default('imagina-base-prod-postgres-1'),
    // v0.1.431 (ADR-S104) — dónde deja su informe el guardián del servidor
    // (`deploy/guardian`, lo instala root una vez). La app sólo LEE de aquí y
    // escribe pedidos vacíos en `requests/`.
    GUARDIAN_DIR: z.string().default('/var/lib/imagina-base/guardian'),

    // --- Copias de seguridad completas (v0.1.179, ADR-S20). En producción
    // ambos se derivan de UPDATER_BASE_PATH (shared/backups y current/deploy);
    // estos overrides sirven para dev/tests o para guardar las copias en
    // otro disco.
    BACKUPS_DIR: z.string().default(''),
    /** v0.1.197 — dónde se guardan los archivos de migración de empresa. */
    TRANSFERS_DIR: z.string().default(''),
    BACKUPS_SCRIPTS_DIR: z.string().default(''),
    // v0.1.181 (ADR-S21) — clave del proveedor IA por env: respaldo de la que el
    // superadmin carga en Plataforma → Asistente IA (Redis `platform:ai`).
    AI_API_KEY: z.string().default(''),
    // Papelera: días que lo borrado queda recuperable antes de purgarse solo.
    // (Preparado para que más adelante dependa del plan.)
    TRASH_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
});

export type Env = z.infer<typeof envSchema>;

export const ENV = Symbol('ENV');

/**
 * v0.1.113 — Secretos que, si faltan, degradan la seguridad EN SILENCIO:
 *
 *  - `SECRETS_KEY`: sin ella, `encryptSecret` devuelve el texto plano → las
 *    contraseñas SMTP de cada empresa se guardan SIN CIFRAR en la DB.
 *  - `FILES_SIGNING_SECRET`: sin ella se usa un secreto aleatorio POR PROCESO
 *    → las URLs firmadas (logo del branding, archivos del portal, imágenes de
 *    plantillas) se invalidan en cada reinicio y no coinciden entre nodos.
 *
 * En producción son obligatorias: el arranque falla con un mensaje claro en
 * vez de correr degradado. En desarrollo sólo se avisa por consola.
 */
const REQUIRED_IN_PRODUCTION = [
    ['SECRETS_KEY', 'cifrado en reposo de las credenciales SMTP por empresa'],
    ['FILES_SIGNING_SECRET', 'firma de las URLs de archivos (portal y branding)'],
] as const;

function assertProductionSecrets(env: Env): void {
    const missing = REQUIRED_IN_PRODUCTION.filter(([name]) => env[name].trim() === '');
    if (missing.length === 0) return;
    const detail = missing.map(([name, why]) => `  - ${name}: ${why}`).join('\n');
    if (env.NODE_ENV === 'production') {
        throw new Error(
            `Faltan secretos obligatorios en producción:\n${detail}\n` +
                'Genera uno con `openssl rand -hex 32` y agrégalos al .env del servicio antes de arrancar.',
        );
    }
    console.warn(
        `[env] Faltan secretos (OK en desarrollo, OBLIGATORIOS en producción):\n${detail}`,
    );
}

export function loadEnv(overrides: Partial<Record<string, string>> = {}): Env {
    if (process.env.NODE_ENV !== 'production') {
        try {
            process.loadEnvFile();
        } catch {
            // sin .env — se usan defaults de desarrollo
        }
    }
    const env = envSchema.parse({ ...process.env, ...overrides });
    assertProductionSecrets(env);
    if (process.env.DEV_ALLOW_PRIVATE_EGRESS === '1') {
        // v0.1.205 — el interruptor de pruebas locales (ver safe-fetch) no hace
        // nada en producción; se avisa igual para que nadie crea que sí.
        console.warn(
            env.NODE_ENV === 'production'
                ? '[env] DEV_ALLOW_PRIVATE_EGRESS se IGNORA en producción: el guard anti-SSRF sigue activo.'
                : '[env] DEV_ALLOW_PRIVATE_EGRESS=1: las peticiones salientes pueden ir a direcciones privadas y http:// (sólo desarrollo).',
        );
    }
    if (env.PLATFORM_ALLOW_NO_2FA && env.NODE_ENV === 'production') {
        // SEC-46 — la salida de emergencia queda a la vista en el log.
        console.warn('[env] PLATFORM_ALLOW_NO_2FA=1: la consola de plataforma acepta superadmins SIN verificación en dos pasos. Quítalo apenas recuperes el acceso.');
    }
    return env;
}
