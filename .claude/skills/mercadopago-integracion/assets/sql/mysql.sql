-- Mercado Pago · esquema mínimo para MySQL 8 / MariaDB 10.5+ (y WordPress).
-- En WordPress: anteponer `{$wpdb->prefix}` a cada tabla y crearlas en la
-- activación con `$wpdb->query()` (dbDelta no entiende CHECK ni FOREIGN KEY). InnoDB siempre: MyISAM no tiene transacciones ni candados.
-- Las fechas se guardan en UTC (`SET time_zone = '+00:00'` o gmdate()).
-- Cambiar `customer_id` por la llave de tu app. Si tu app cobra a nombre de
-- VARIAS empresas, sumar `company_id` a cada tabla (y a los índices únicos) y
-- la tabla `mp_connections` del final.

-- Cobros de una vez (links de pago).
create table mp_charges (
    id              bigint unsigned not null auto_increment primary key,
    customer_id     bigint unsigned         not null,
    reference       varchar(64)    not null unique,           -- external_reference: la pones TÚ
    title           text           not null,
    amount          decimal(14, 2) not null check (amount > 0),
    currency        char(3)        not null,
    status          varchar(12)    not null default 'pending'
                    check (status in ('pending', 'paid', 'mismatch', 'rejected', 'cancelled', 'refunded')),
    months          int,                                       -- si el pago compra meses de servicio
    preference_id   varchar(80),
    url             text,
    payment_id      varchar(40) unique,                        -- un pago no puede cerrar dos cobros
    refunded_amount decimal(14, 2) not null default 0,
    method          varchar(60),
    failure_reason  text,
    paid_at         datetime,
    expires_at      datetime,
    created_at      datetime       not null default current_timestamp,
    updated_at      datetime       not null default current_timestamp
);
create index mp_charges_customer on mp_charges (customer_id, created_at desc);

-- Suscripciones con cobro automático. Una columna por dato de `SubscriptionState`.
create table mp_subscriptions (
    id                  bigint unsigned not null auto_increment primary key,
    customer_id         bigint unsigned         not null,
    reference           varchar(255)   not null unique,
    mp_id               varchar(80) unique,                    -- null hasta que Mercado Pago responde
    title               varchar(60)    not null,
    payer_email         varchar(255)   not null,
    init_point          text,
    amount              decimal(14, 2) not null check (amount > 0),
    currency            char(3)        not null,
    frequency           int            not null check (frequency > 0),
    frequency_type      varchar(6)     not null check (frequency_type in ('months', 'days')),
    cycles              int,
    grace_days          int            not null default 10,
    status              varchar(12)    not null default 'pending',
    provider_status     varchar(12)    not null default 'pending',
    provider_updated_at datetime,
    paused_by_us        tinyint(1)     not null default 0,
    start_at            datetime,
    end_at              datetime,
    paid_until          datetime,
    next_charge_at      datetime,
    charges_paid        int            not null default 0,
    charges_failed      int            not null default 0,
    consecutive_failed  int            not null default 0,
    last_failure        text,
    checked_at          datetime,                           -- última revisión de respaldo
    check_error         text,
    created_at          datetime       not null default current_timestamp,
    updated_at          datetime       not null default current_timestamp
);
create index mp_subscriptions_review on mp_subscriptions (status, checked_at);
-- SIN índice único por cliente a propósito: si autorizó dos links, la segunda ya
-- está cobrando de verdad y rechazarla aquí sólo escondería el doble cobro. Se
-- resuelve al recibir `activated` (ver references/suscripciones.md).
create index mp_subscriptions_customer on mp_subscriptions (customer_id, status);

-- Un renglón por PAGO. La unicidad es lo que hace que el mismo cobro, que llega
-- por dos avisos y por la revisión, se cuente una sola vez.
create table mp_subscription_charges (
    subscription_id bigint unsigned         not null references mp_subscriptions (id) on delete cascade,
    payment_id      varchar(40)    not null,
    invoice_id      varchar(40),
    status          varchar(12)    not null check (status in ('pending', 'approved', 'rejected', 'refunded')),
    amount          decimal(14, 2) not null,
    currency        char(3)        not null,
    attempt         int,
    reason          text,
    method          varchar(60),
    period_start    datetime,
    paid_at         datetime,
    seen_at         datetime       not null default current_timestamp,
    primary key (subscription_id, payment_id)
);

-- Eventos por atender (correo, factura, cortar o devolver el servicio). Se
-- escriben en la MISMA transacción que el estado y los atiende un trabajo
-- aparte: si el correo falla, el cobro ya quedó guardado y el correo se reintenta.
create table mp_events (
    id              bigint unsigned not null auto_increment primary key,
    subscription_id bigint unsigned      references mp_subscriptions (id) on delete cascade,
    charge_id       bigint unsigned      references mp_charges (id) on delete cascade,
    event           varchar(20) not null,
    payload         json        null,
    attempts        int         not null default 0,
    created_at      datetime not null default current_timestamp,
    done_at         datetime
);
create index mp_events_todo on mp_events (done_at, id);

-- Los avisos que llegaron y qué pasó. Borrar los de más de 30 días.
create table mp_notices (
    id         bigint unsigned not null auto_increment primary key,
    topic      varchar(60) not null,
    mp_id      varchar(80),
    signature  varchar(10) not null,
    result     text        not null,
    created_at datetime not null default current_timestamp
);
create index mp_notices_recent on mp_notices (created_at desc);

-- Sólo si cada empresa conecta SU cuenta de Mercado Pago.
create table mp_connections (
    company_id       bigint unsigned primary key,
    access_token_enc text        not null,                     -- cifrado (AES-256-GCM), nunca en claro
    webhook_secret_enc text,
    hook_token       varchar(64) not null unique,              -- /webhooks/mercadopago/<hook_token>
    account_id       varchar(40) not null,
    account_name     text        not null,
    country          char(3)     not null,
    last_error       text,
    created_at       datetime not null default current_timestamp
);
