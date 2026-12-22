# Modelo de datos

Los esquemas están en `assets/sql/`. Lo que hay que conservar al adaptarlos:

| Tabla | Para qué | Lo que no se puede perder |
|---|---|---|
| `mp_charges` | cobros de una vez | `reference` única; `payment_id` único |
| `mp_subscriptions` | una fila por suscripción | `reference` y `mp_id` únicos; `provider_status` aparte de `status` |
| `mp_subscription_charges` | un renglón por **pago** | clave (`subscription_id`, `payment_id`) |
| `mp_events` | lo que hay que hacer afuera | se escribe en la misma transacción |
| `mp_notices` | diagnóstico | borrar los de más de 30 días |
| `mp_connections` | sólo multiempresa | token cifrado |

Montos en `numeric(14,2)`, jamás en punto flotante. Fechas en UTC: en MySQL, `datetime` escrito y
leído como UTC. **«Pagado hasta» y «vence hoy» se muestran en la zona horaria del cliente.**

## La transacción

```
begin
  select … for update        ← la fila del cobro o de la suscripción
  calcular (función pura)
  guardar estado + cobros + eventos
commit
── y sólo después, otro proceso: correos, facturas, llamadas a otros sistemas
```

Tres cosas a la vez intentan aplicar el mismo cobro: dos avisos y la revisión. Sin el
`for update`, las tres leen «pendiente» y el cliente recibe tres meses por un pago. Con 12
avisos en paralelo sobre PostgreSQL y 9 procesos de PHP sobre MariaDB cuenta una sola vez; sacando
el candado, las pruebas fallan [probado].

**Leer de Mercado Pago ANTES de abrir la transacción**: una llamada de red con la fila bloqueada
frena todo lo demás. Dos lecturas que se cruzan se ordenan con `provider_updated_at`.

## Atender los eventos

```sql
-- PostgreSQL y MySQL 8: varios trabajadores sin pisarse
select * from mp_events where done_at is null and attempts < 10 order by id limit 20 for update skip locked;
```

Marcar `done_at` al terminar; si falla, `attempts + 1`. Puede atenderse dos veces (se cayó justo
antes de marcar): usar el `id` del evento como clave de idempotencia hacia afuera. En una app
chica alcanza con llamarlo al final del webhook y además por cron.

Eventos de `mp_charges`: `paid`, `rejected`, `cancelled`, `mismatch`, `refunded`, `partial_refund`,
`paid_twice`. De suscripciones: la tabla de `suscripciones.md`. Al **importar** suscripciones
viejas, marcar los suyos como atendidos sin mandar nada.

## Unirlo con tu app

Tu tabla de clientes (o cuentas, o empresas) guarda `paid_until` y `plan`, y se actualiza **dentro**
de la misma transacción, donde el código guarda el evento:

- Pago de una vez con `months`: `paid_until = extendPaidUntil(paid_until, now, months)`, bloqueando
  también la fila del cliente (siempre en el mismo orden: primero cobro o suscripción, después cliente).
- Suscripción: copiar `coveredUntil(state)`.

Si el plan incluye límites (usuarios, espacio), aplicarlos por `plan` y no por el monto pagado.

## Guardar en otro ORM

El `Store` de `servicio.ts` tiene siete métodos. Con Prisma, Drizzle, TypeORM o Kysely el bloqueo
suele ser SQL crudo o un `.for('update')`: comprobar con la prueba en paralelo de
`scripts/pruebas/bases.test.mjs`, que es la que encuentra el error.

## Privacidad

No guardar la respuesta cruda del pago: trae documento, teléfono y los últimos dígitos de la
tarjeta. Alcanza con lo que usa `Payment`. Nada de datos personales en `external_reference` ni en
`metadata`.
