# Suscripciones con cobro automático

## La decisión de fondo: sin plan de Mercado Pago

Mercado Pago ofrece «planes» (`/preapproval_plan`). **No usarlos**: atan el precio a un
objeto que vive allá, no dejan un precio por cliente, por API exigen la tarjeta tokenizada
en tu página [doc], y su link es el mismo para todos: no dice cuál de tus clientes se
suscribió. Los planes viven en
**tu** base y a Mercado Pago va cada suscripción con su monto [probado].

| Modo de `/preapproval` | Cuándo |
|---|---|
| `status: 'pending'`, sin plan → **link** donde el cliente pone la tarjeta | **el recomendado y el que trae el código** |
| `status: 'authorized'` + `card_token_id` | formulario de tarjeta dentro de tu página (MercadoPago.js) |
| `status: 'authorized'` + `account_money` | sólo cuentas habilitadas por Mercado Pago |
| `preapproval_plan_id` | cuando el plan tiene que existir en Mercado Pago |

## Crear

```ts
const reference = newReference('sus');
const state = newSubscriptionState({ amount: 90_000, currency: 'COP', frequency: 1, frequencyType: 'months', graceDays: 5 });
await db.insertSubscription({ reference, customerId, title, payerEmail, ...state });   // 1) la fila primero
const sub = await mp.createSubscription({                                             // 2) después Mercado Pago
    reference, title: 'Plan Pro', amount: 90_000, currency: 'COP', frequency: 1, frequencyType: 'months',
    payerEmail: 'cliente@correo.com', backUrl: `https://app.com/suscripcion/${reference}`,
});
await db.setMpId(reference, sub.id, sub.initPoint);                                   // 3) y su id
return sub.initPoint;                                                                 // 4) mandar ahí al cliente
```

| Dato | Regla [doc] |
|---|---|
| `reason` (título) | **máximo 60 caracteres**: más, 400. Es lo que lee el cliente. El código recorta |
| `external_reference` | hasta 255, **sin correos, teléfonos ni documentos**: `invalid_field_content` |
| `payer_email` | obligatorio, y debe ser el de la **cuenta de Mercado Pago con la que paga**: si no coincide, el pago se rechaza. **Pedirlo explícitamente** («el correo de tu cuenta de Mercado Pago») |
| Frecuencia | `months` o `days`. Anual = 12 meses |
| `start_date` | futura y a 2 años como mucho. Sin ella cobra al autorizar |
| `repetitions` | 1 a 99 cobros; sin él, hasta cancelar |
| `end_date` | se recorta **en silencio** a 4 años |
| `billing_day` | 1 a 28, sólo mensual; `billing_day_proportional` cobra la parte del primer mes |
| Moneda | la de la cuenta que cobra; no se puede cambiar después |

**Si se corta la red al crear**, no se sabe si existe. `findSubscription(reference, email)` la
busca antes de crear otra: `/preapproval` no documenta idempotencia y dos suscripciones
son dos cobros por mes.

**Prueba gratis**: `startAt` a N días. El cliente pone la tarjeta hoy y el primer cobro sale
ese día; hasta entonces el estado es `active` sin cobros [probado]. Existe además
`free_trial` [doc] (ahí un «mes» son 30 días), pero la fecha de inicio deja el mismo dato
en tu base y en Mercado Pago.

Al autorizar, Mercado Pago puede hacer un cargo mínimo de validación que devuelve
solo [doc]: avisarlo evita una consulta de soporte. Acepta tarjeta de crédito en todos los
países, **débito sólo en Argentina, Chile, México y Perú**, y saldo en cuenta.

## El estado de verdad

`authorized` sólo dice que hay una tarjeta autorizada: la suscripción puede estar sin pagar,
o incluso terminada. El motor lo deriva:

| Estado | Significa | ¿Servicio? |
|---|---|---|
| `pending` | no puso la tarjeta | no |
| `active` | al día (o en prueba, o esperando el cobro de hoy) | sí |
| `retrying` | falló y Mercado Pago reintenta | sí, en gracia |
| `past_due` | falló del todo | sí, en gracia |
| `expired` | pasó la gracia | **no** |
| `paused` | pausada a propósito | hasta donde pagó |
| `cancelled` · `finished` | se acabó | hasta donde pagó |

**No preguntar `status === 'active'` para dar el servicio: usar `hasAccess(state, ahora)`.** Quien
cancela el día 3 pagó hasta el 30; y quien autoriza con una tarjeta sin fondos no recibe la
gracia, porque nunca pagó [probado].

**Mercado Pago pausa solo.** Cuando no logra cobrar, pone la suscripción en `paused` (en su
panel se lee «Vencida») y con varios cobros impagos la cancela [doc]. Eso es una deuda, no
una pausa. El motor los distingue con `pausedByUs`: **ponerlo en `true` apenas Mercado Pago
acepta la pausa que pidió tu app**, y después releer (al reanudar se apaga solo).

`paidUntil` = inicio de la última cuota pagada + un período. No usar `next_payment_date` en su
lugar: dice cuándo se va a intentar cobrar, no hasta cuándo está pagado.

## Los cobros

```
suscripción ─┬─ cuota (authorized_payment) ─┬─ intento 1 = un PAGO rechazado
             │   scheduled → recycling →     ├─ intento 2 = un PAGO rechazado
             │   processed                   └─ intento 3 = un PAGO aprobado
             └─ cuota siguiente …
```

- `processed` significa «terminó de intentar», **no «pagada»**: mirar `payment.status`.
- `recycling` = reintentando. La cantidad y el intervalo de reintentos **no son fijos** [doc]:
  no prometerle al cliente «probamos 4 veces».
- El mismo cobro avisa como `payment` y como `subscription_authorized_payment`. La clave es el id
  del **pago**; el de la cuota agrupa los intentos.
- Del pago a la suscripción: `metadata.preapproval_id` o
  `point_of_interaction.transaction_data.subscription_id`.
- El primer cobro no siempre sale en el instante en que autoriza: mostrar «activando», no
  un error.
- Hay cuentas que contestan **400 a la búsqueda paginada** de cuotas [real]: el cliente repite
  sin paginar y, si tampoco, usa el resumen (`summarized`) para no dejar de contar el último
  cobro; cuando el pago real aparece, toma su lugar sin duplicarse [probado].

### Eventos que salen de `reconcile`

| Evento | Qué suele hacer la app |
|---|---|
| `activated` | dar el servicio, bienvenida; cancelar la suscripción anterior si había |
| `charged` | recibo o factura |
| `charge_failed` | avisar con el motivo y el link para cambiar la tarjeta (un correo por cuota, no por intento) |
| `past_due` | avisar cuántos días quedan |
| `expired` | cortar (mejor: solo lectura) |
| `recovered` | devolver el servicio |
| `paused` · `resumed` · `cancelled` · `finished` | confirmar |
| `refunded` | decidir: normalmente también cancelar |

## Cambios

```ts
await mp.changeSubscriptionAmount(sub.mpId, 120_000, 'COP');   // desde el próximo cobro
await mp.pauseSubscription(sub.mpId);                          // después: paused_by_us = true
await mp.resumeSubscription(sub.mpId);
await mp.cancelSubscription(sub.mpId);                         // definitivo
```

Llamar **primero** a Mercado Pago y guardar después lo que respondió (aplicando la
relectura): al revés, un error deja tu base diciendo algo que no pasó.

| Quiero | Cómo |
|---|---|
| Cambiar el precio | `PUT` del monto. Vale para los cobros que se generen desde ahí; uno ya generado y sus reintentos salen con el viejo. **Pausada da 400**: reanudar, cambiar, pausar |
| Cobrar la diferencia hoy | un link de pago único aparte: no hay prorrateo |
| Precio que cambia cada mes (por usuarios, por uso) | ajustar el monto cuando cambia y revisar cada hora que lo que hay allá sea lo que corresponde; dejarlo fijo al menos un día antes del cobro |
| Pasar de mensual a anual, u otra moneda | cancelar y crear otra; el primer cobro de la nueva, en `paidUntil` de la vieja |
| Cambiar la tarjeta | el cliente, desde su cuenta de Mercado Pago; o `card_token_id` con formulario propio [doc]; o un link nuevo (y cancelar la vieja cuando autorice) |
| Reactivar una cancelada | no se puede: crear otra |
| Reanudar una «Vencida» | `authorized`; lo que quedó sin pagar **no** se cobra solo [doc]: mandar un link por esa deuda |

Al **borrar un cliente o cerrar una cuenta, cancelar en Mercado Pago primero**. Si no, le sigue
cobrando a alguien que ya no tiene el servicio: es el peor error posible aquí.

## Un cliente, una suscripción viva

Generar otro link cancela el pendiente anterior. Igual puede autorizar dos: abrió uno en
cada pestaña. Al recibir `activated`, buscar otras vivas del mismo cliente y producto,
**cancelar la anterior en Mercado Pago** y avisar si alcanzó a cobrar. Por eso el SQL no
lleva un índice único: rechazar la segunda sólo escondería el doble cobro.

## Automático y manual juntos

Cuando el cliente también puede pagar por link (varios meses por adelantado, o PSE), los
dos caminos escriben el mismo «pagado hasta» de **tu** cliente:

- Con la suscripción viva, no ofrecer ni enviar links de pago del mismo período.
- Un pago manual por adelantado corre `start_date` del próximo cobro… que Mercado Pago no
  deja cambiar una vez autorizada: en ese caso, pausar hasta la fecha o cancelar y
  crear otra que empiece ahí. Avisarlo antes de cobrar.
- Conviene que el cobro automático salga 2 días **antes** del vencimiento: hay margen para un
  rechazo sin cortar a nadie.

## Importar las que ya existen

`mp.allSubscriptions()` trae todas [real: así se importaron las de una cuenta en uso]. Mostrar
una vista previa y dejar elegir; las pendientes, afuera por defecto. La búsqueda **no trae
el correo**, sí nombre y apellido; el correo sale de `getSubscription`. Para cada elegida:
insertar la fila con su `mp_id` y `reference` propia, correr `syncSubscription` y **descartar los
eventos** que produce: nadie quiere 200 correos de «cobramos tu mensualidad» de hace un
año. No avisan a tu webhook si las creó otra aplicación: quedan a cargo de la revisión.

## Lo que Mercado Pago hace sin avisar [doc]

- Pendiente más de 3 meses → la cancela. Pausada 90 días → la cancela.
- Cancelada o terminada hace más de 18 meses → borra los datos: guardar tu copia.
- Cambios de monto y otros no siempre avisan → los trae la revisión.
- Le escribe al cliente cuando se suscribe, en cada cobro o rechazo, y si cambia el monto,
  la tarjeta o el estado: que tus correos agreguen algo, no que repitan.
