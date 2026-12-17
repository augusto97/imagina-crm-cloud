import { z } from 'zod';

/**
 * Config SMTP de plataforma (superadmin). Se guarda en Redis y el MailService
 * la usa si está presente, con fallback al transporte por env. `pass` nunca se
 * devuelve en el GET (solo el flag `configured`).
 */
/** v0.1.434 — ritmo de envío por SMTP: sin dato, un correo por segundo. */
export const SMTP_DEFAULT_PER_SECOND = 1;
export const SMTP_MIN_PER_SECOND = 0.1;
export const SMTP_MAX_PER_SECOND = 50;

export const smtpConfigSchema = z.object({
    host: z.string().trim().min(1).max(255),
    port: z.coerce.number().int().min(1).max(65535).default(587),
    secure: z.boolean().default(false),
    user: z.string().max(255).optional().default(''),
    pass: z.string().max(2048).optional().default(''),
    from: z.string().trim().min(1).max(255),
    /**
     * v0.1.434 — cuántos correos por segundo acepta el servidor. Muchos
     * proveedores rechazan lo que pasa de su límite con un «452 … limit
     * exceeded»; la app espacia los envíos a ese servidor (entre todos los
     * procesos) para no pasarlo. Vacío = `SMTP_DEFAULT_PER_SECOND`.
     */
    max_per_second: z.number().min(SMTP_MIN_PER_SECOND).max(SMTP_MAX_PER_SECOND).nullish(),
});
export type SmtpConfig = z.infer<typeof smtpConfigSchema>;

/** Vista pública (sin password) + flag de si hay config guardada. */
export const smtpConfigPublicSchema = z.object({
    /**
     * v0.1.150 — la contraseña guardada no se puede descifrar (cambió
     * `SECRETS_KEY` entre el guardado y ahora). El panel lo dice y pide
     * reescribirla: antes esto reventaba el GET con un 500 y el panel entero
     * desaparecía, mientras los correos se "enviaban" al logger.
     */
    password_unreadable: z.boolean().default(false),
    configured: z.boolean(),
    host: z.string().default(''),
    port: z.number().default(587),
    secure: z.boolean().default(false),
    user: z.string().default(''),
    from: z.string().default(''),
    max_per_second: z.number().nullable().default(null),
});
export type SmtpConfigPublic = z.infer<typeof smtpConfigPublicSchema>;

/**
 * Diagnóstico de CONECTIVIDAD al servidor SMTP (v0.1.151). Un "Connection
 * timeout" al enviar no dice nada útil: puede ser el host mal escrito, el
 * puerto equivocado, TLS mal elegido o —lo más común en un VPS— el proveedor
 * bloqueando el correo saliente. El backend prueba los puertos SMTP desde el
 * SERVIDOR (que es quien envía) y devuelve qué responde cada uno.
 */
export const smtpPortProbeSchema = z.object({
    port: z.number(),
    /** open = hubo conexión TCP; timeout = nadie respondió; refused = puerto cerrado. */
    status: z.enum(['open', 'timeout', 'refused', 'error']),
    /** Milisegundos que tardó el intento. */
    ms: z.number(),
    /** Saludo del servidor (`220 smtp.acme.com ESMTP`), si lo mandó. */
    greeting: z.string().optional(),
    /** Código de error de red (ECONNREFUSED, EHOSTUNREACH…). */
    error: z.string().optional(),
});
export type SmtpPortProbe = z.infer<typeof smtpPortProbeSchema>;

export const smtpDiagnosticSchema = z.object({
    host: z.string(),
    port: z.number(),
    secure: z.boolean(),
    dns: z.object({
        ok: z.boolean(),
        addresses: z.array(z.string()),
        error: z.string().optional(),
    }),
    ports: z.array(smtpPortProbeSchema),
    /**
     * ok = se conecta; tls_mismatch = conecta pero la opción "conexión segura"
     * no corresponde al puerto; port_closed = ese puerto no, pero otro sí;
     * all_blocked = ningún puerto SMTP responde; dns_failed = el host no resuelve.
     */
    verdict: z.enum(['ok', 'tls_mismatch', 'port_closed', 'all_blocked', 'dns_failed']),
    hints: z.array(z.string()),
});
export type SmtpDiagnostic = z.infer<typeof smtpDiagnosticSchema>;

/** Permite diagnosticar lo que hay en el formulario, sin guardarlo antes. */
export const smtpDiagnoseInputSchema = z.object({
    host: z.string().trim().max(255).optional(),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    secure: z.boolean().optional(),
});
export type SmtpDiagnoseInput = z.infer<typeof smtpDiagnoseInputSchema>;

/**
 * Un registro DNS recomendado para el SMTP propio del workspace
 * (SPF/DKIM/DMARC), con su estado verificado en vivo por el backend
 * (`GET /workspaces/current/smtp/dns`).
 */
export const dnsRecordCheckSchema = z.object({
    purpose: z.enum(['spf', 'dkim', 'dmarc']),
    type: z.enum(['TXT', 'CNAME']),
    /** Host a crear, relativo al dominio (ej. `@`, `_dmarc`, `google._domainkey`). */
    host: z.string(),
    /** Valor exacto a copiar. Vacío en DKIM (la clave la genera el proveedor). */
    value: z.string(),
    /** ok = ya está; missing = falta; partial = hay TXT pero no matchea. */
    status: z.enum(['ok', 'missing', 'partial', 'unknown']),
    /** Valor actual encontrado en el DNS (para diagnóstico). */
    current: z.string().optional(),
    /** Guía humana (dónde obtener el valor cuando no lo podemos derivar). */
    note: z.string().optional(),
});
export type DnsRecordCheck = z.infer<typeof dnsRecordCheckSchema>;

export const smtpDnsReportSchema = z.object({
    domain: z.string(),
    provider: z.string(),
    records: z.array(dnsRecordCheckSchema),
});
export type SmtpDnsReport = z.infer<typeof smtpDnsReportSchema>;

// ── Diagnóstico de la plataforma (v0.1.238) ──────────────────────────────

/**
 * Por dónde salió (o no) un correo:
 *  - `tenant_smtp`: el SMTP propio de la empresa;
 *  - `tenant_account`: la cuenta de Google o Microsoft de la empresa (v0.1.249);
 *  - `platform_smtp`: el de Plataforma → Correo;
 *  - `server_smtp`: el del `.env` del servidor;
 *  - `none`: no hay ninguno — el correo NO salió (transporte de registro).
 */
export const MAIL_VIAS = ['tenant_smtp', 'tenant_account', 'platform_smtp', 'server_smtp', 'none'] as const;
export type MailVia = (typeof MAIL_VIAS)[number];

/** Un intento de envío, tal como lo vio el servidor. */
export const mailLogEntrySchema = z.object({
    at: z.string(),
    to: z.string(),
    subject: z.string(),
    /** `account`: verificación, recuperación, invitaciones (sin empresa). */
    scope: z.enum(['account', 'tenant']),
    tenant_id: z.number().nullable().default(null),
    via: z.enum(MAIL_VIAS),
    /**
     * `retrying` (v0.1.434): el servidor lo rechazó por algo pasajero (un
     * límite por segundo, «intenta más tarde») y la cola lo vuelve a intentar.
     */
    status: z.enum(['sent', 'not_sent', 'failed', 'retrying']),
    error: z.string().nullable().default(null),
});
export type MailLogEntry = z.infer<typeof mailLogEntrySchema>;

/** Un error inesperado del servidor (lo que el usuario ve como "Error interno"). */
export const serverErrorEntrySchema = z.object({
    at: z.string(),
    source: z.enum(['request', 'database', 'process']),
    method: z.string().nullable().default(null),
    path: z.string().nullable().default(null),
    message: z.string(),
    detail: z.string().nullable().default(null),
});
export type ServerErrorEntry = z.infer<typeof serverErrorEntrySchema>;

/** Si los correos de CUENTA (sin empresa) tienen por dónde salir. */
export const accountMailStatusSchema = z.object({
    available: z.boolean(),
    via: z.enum(MAIL_VIAS),
    host: z.string().nullable().default(null),
    /** Motivo legible cuando `available` es false. */
    reason: z.string().nullable().default(null),
});
export type AccountMailStatus = z.infer<typeof accountMailStatusSchema>;

/**
 * v0.1.362 — Lo que el servidor necesita en su `.env` para correr como
 * producción. Un servidor instalado sin `NODE_ENV=production` servía la página
 * de los formularios en modo desarrollo (en blanco), dejaba `/metrics` abierto
 * y no mandaba HSTS; sin los dos secretos, las credenciales quedan sin cifrar y
 * los enlaces firmados dejan de valer en cada reinicio.
 *
 * Auditoría 2026-12 — `redis_password`: en producción, `REDIS_URL` lleva
 * contraseña (sin ella cualquier programa del servidor lee las sesiones y las
 * colas, y las cambia).
 */
export const SERVER_CONFIG_CHECKS = ['production', 'secrets_key', 'files_signing_secret', 'cookie_secure', 'app_base_url', 'redis_password'] as const;
export type ServerConfigCheckKey = (typeof SERVER_CONFIG_CHECKS)[number];

export const serverConfigStatusSchema = z.object({
    /** Valor de `NODE_ENV` con el que corre el proceso. */
    node_env: z.string(),
    /** Corre desde un release instalado (layout de ADR-S13). */
    from_release: z.boolean(),
    checks: z.array(z.object({ key: z.enum(SERVER_CONFIG_CHECKS), ok: z.boolean() })),
});
export type ServerConfigStatus = z.infer<typeof serverConfigStatusSchema>;

/**
 * v0.1.435 — Un error que pasó en la PANTALLA de alguien (el navegador), no en
 * el servidor: una excepción de JavaScript, una promesa rechazada o una parte
 * de la app que no se pudo dibujar. Antes se perdían en la consola de quien los
 * veía; ahora llegan a Plataforma → Diagnóstico, agrupados.
 */
export const CLIENT_ERROR_KINDS = ['error', 'rejection', 'render'] as const;
export const CLIENT_ERROR_SURFACES = ['app', 'portal'] as const;

/** Lo que manda el navegador (todo se vuelve a recortar en el servidor). */
export const clientErrorReportSchema = z.object({
    kind: z.enum(CLIENT_ERROR_KINDS),
    surface: z.enum(CLIENT_ERROR_SURFACES).default('app'),
    message: z.string().min(1).max(2000),
    /** Ruta SIN consulta ni ancla (pueden traer tokens). */
    route: z.string().max(500).default('/'),
    stack: z.string().max(8000).optional(),
    /** Primera línea del stack de componentes de React (errores de dibujo). */
    component: z.string().max(300).optional(),
});
export type ClientErrorReport = z.infer<typeof clientErrorReportSchema>;

/** Un error de pantalla agrupado (mismo mensaje, misma pantalla, mismo lugar). */
export const clientErrorEntrySchema = z.object({
    key: z.string(),
    kind: z.enum(CLIENT_ERROR_KINDS),
    surface: z.enum(CLIENT_ERROR_SURFACES),
    message: z.string(),
    /** La pantalla, con los números cambiados por `:id` (`/lists/:id/records`). */
    route: z.string(),
    stack: z.string().nullable().default(null),
    component: z.string().nullable().default(null),
    /** Navegador y sistema en una línea («Chrome 131 · Android»). */
    browser: z.string().nullable().default(null),
    /** Versión de la app que respondía cuando llegó. */
    version: z.string().nullable().default(null),
    count: z.number().int(),
    first_at: z.string(),
    last_at: z.string(),
});
export type ClientErrorEntry = z.infer<typeof clientErrorEntrySchema>;

export const platformDiagnosticsSchema = z.object({
    server: serverConfigStatusSchema,
    account_mail: accountMailStatusSchema,
    mail: z.array(mailLogEntrySchema),
    errors: z.array(serverErrorEntrySchema),
    /** v0.1.435 — los errores de las pantallas (agrupados, del más reciente al más viejo). */
    client_errors: z.array(clientErrorEntrySchema).default([]),
});
export type PlatformDiagnostics = z.infer<typeof platformDiagnosticsSchema>;

/**
 * v0.1.337 — La base de datos vista desde el disco: cuánto ocupa, su registro
 * de cambios (WAL) y el archivo del WAL, y si el archivado funciona. Nació de
 * un servidor que se llenó con 45 GB de WAL: la carpeta del archivo nacía de
 * root, Postgres no podía escribir y guardaba todo — y la tarjeta Disco sólo
 * decía «Base de datos, sistema y otros».
 *
 * `available` es false si la conexión no es de superusuario (una base
 * administrada): ahí no se puede medir ni arreglar desde la app.
 */
export const POSTGRES_WAL_HEALTH = ['ok', 'failing', 'off', 'unknown'] as const;
export type PostgresWalHealth = (typeof POSTGRES_WAL_HEALTH)[number];

export const postgresWalStatusSchema = z.object({
    available: z.boolean(),
    /** Por qué no se pudo medir (cuando `available` es false). */
    reason: z.string().nullable().default(null),
    /** La base corre en este servidor: lo que ocupa cuenta en ESTE disco. */
    local: z.boolean().default(true),
    db_bytes: z.number().nullable().default(null),
    /** pg_wal: lo que Postgres guarda hasta archivarlo y pasar un punto de control. */
    wal_bytes: z.number().nullable().default(null),
    archive_mode: z.string().default('off'),
    archive_dir: z.string().nullable().default(null),
    archive_bytes: z.number().nullable().default(null),
    archive_files: z.number().nullable().default(null),
    archive_oldest_at: z.string().nullable().default(null),
    /** El archive_command ya comprime (configuración de v0.1.337 en adelante). */
    archive_compressed: z.boolean().default(false),
    /** Segmentos esperando a archivarse (no se pueden borrar mientras tanto). */
    pending: z.number().nullable().default(null),
    pending_bytes: z.number().nullable().default(null),
    archived_count: z.number().nullable().default(null),
    failed_count: z.number().nullable().default(null),
    last_archived_at: z.string().nullable().default(null),
    last_failed_at: z.string().nullable().default(null),
    last_failed_wal: z.string().nullable().default(null),
    health: z.enum(POSTGRES_WAL_HEALTH).default('unknown'),
    /** Diagnóstico cuando falla: `not_writable` = Postgres no puede escribir en la carpeta del archivo. */
    problem: z.enum(['not_writable', 'unknown']).nullable().default(null),
});
export type PostgresWalStatus = z.infer<typeof postgresWalStatusSchema>;

/** «Liberar y reparar» el registro de cambios trabado. */
export const walReleaseResultSchema = z.object({
    /** Segmentos pendientes que se dieron por archivados. */
    marked: z.number(),
    freed_bytes: z.number(),
    wal_bytes: z.number().nullable(),
    /** `fixed`: se reparó el permiso · `ok`: no hacía falta · `failed`: no se pudo (ver `message`). */
    permission: z.enum(['fixed', 'ok', 'failed']),
    message: z.string().nullable().default(null),
});
export type WalReleaseResult = z.infer<typeof walReleaseResultSchema>;

/**
 * v0.1.278 — Uso del disco del servidor (Plataforma → Diagnóstico). `parts`
 * son las carpetas de la app que más crecen; `available` es false fuera del
 * layout de releases (desarrollo).
 */
export const diskUsageSchema = z.object({
    available: z.boolean(),
    path: z.string(),
    total_bytes: z.number(),
    free_bytes: z.number(),
    /** Por debajo del mínimo que pide una actualización. */
    low: z.boolean(),
    min_free_bytes: z.number(),
    /** Inodos (cantidad de archivos); null si el sistema de archivos no tiene tope fijo. */
    total_inodes: z.number().nullable().default(null),
    free_inodes: z.number().nullable().default(null),
    min_free_inodes: z.number().default(0),
    /** Sin lugar para más archivos aunque haya GB libres. */
    low_inodes: z.boolean().default(false),
    parts: z.array(z.object({ key: z.string(), label: z.string(), bytes: z.number().nullable() })),
    /** Lo que liberaría «Liberar espacio» ahora (estimado). */
    reclaimable_bytes: z.number(),
    /** v0.1.337 — la base de datos, su WAL y el archivo (null si no se pudo consultar). */
    postgres: postgresWalStatusSchema.nullable().default(null),
});
export type DiskUsage = z.infer<typeof diskUsageSchema>;

export const diskCleanupResultSchema = z.object({
    freed_bytes: z.number(),
    removed: z.array(z.string()),
    free_bytes: z.number(),
});
export type DiskCleanupResult = z.infer<typeof diskCleanupResultSchema>;
