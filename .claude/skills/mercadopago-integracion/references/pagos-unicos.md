# Pagos de una vez: links y checkout

## El recorrido

```
1. Tu app guarda el cobro (pending) con una referencia aleatoria
2. POST /checkout/preferences  →  link
3. La persona paga en Mercado Pago (tarjeta, PSE, efectivo, saldo…)
4. Aviso «payment»  →  GET /v1/payments/{id}  →  applyPayment con la fila bloqueada
5. La persona vuelve a tu página, que pregunta a TU base cómo quedó
```

```ts
const reference = newReference('cobro');                       // cobro_Xy…: guardar la fila ANTES
await db.insertCharge({ reference, customerId, amount, currency: 'COP' });
const { id, url } = await mp.createCheckout({
    reference, title: 'Plan Pro · 3 meses', amount: 150_000, currency: 'COP',
    payerEmail: customer.email,
    returnUrl: `https://app.com/pagos/${reference}`,
    notificationUrl: 'https://app.com/webhooks/mercadopago',
    expiresAt: inDays(7),
});
```

## Los límites que hay que respetar

| Dato | Límite |
|---|---|
| `external_reference` | 64 caracteres; letras, números, `-` y `_` [doc] |
| `notification_url` | https, 248 caracteres, sin `localhost` |
| `back_urls` + `auto_return` | https; `auto_return` exige `back_urls.success`. En desarrollo con http, no mandarlas (el código las omite) |
| `unit_price` | 2 decimales. En Colombia, montos enteros: la referencia de Orders para ese país los exige [doc] |
| Vencimiento del link | `expires: true` + `expiration_date_to` |
| Vencimiento del efectivo | `date_of_expiration`: dar 3 días o más [doc] |
| `statement_descriptor` | 13 caracteres: lo que se lee en el extracto |

`checkoutBody` ya valida o corrige todo esto. La clave de idempotencia es la referencia:
repetir el pedido no crea otro link.

Para dejar fuera un medio: `payment_methods.excluded_payment_types: [{ id: 'ticket' }]`.
Cuotas: `payment_methods.installments`.

## El precio lo pone el servidor

El monto sale de tu base, nunca del navegador. Al llegar el pago se compara con lo
guardado: si es menos o en otra moneda queda en `mismatch`, no da el servicio y lo mira
una persona [probado]. Si al armar el link el precio puede cambiar después, guardar
el precio **en la fila del cobro**: es el que se compara.

## Estados

| Mercado Pago | Tu app | Notas |
|---|---|---|
| `approved` | pagado | el único que es dinero |
| `pending`, `in_process`, `authorized`, `in_mediation` | pendiente | efectivo por pagar, en revisión, reservado, en disputa |
| `rejected` | rechazado | el mismo link se puede volver a pagar |
| `cancelled` | cancelado | venció sin pagar (a los 30 días sin confirmar) |
| `refunded`, `charged_back` | devuelto | el dinero volvió |

- **Un cobro tiene varios pagos.** Cada intento es un pago con su id: dos rechazados y uno
  aprobado es lo normal. Por eso manda la referencia y no «el» id de pago.
- **El reembolso parcial sigue `approved`**: mirar `transaction_amount_refunded` [doc].
- **Pago duplicado**: alguien abre el link dos veces y paga las dos. `applyPayment`
  devuelve `duplicate: true` y el guardado anota el evento `paid_twice` una sola vez:
  hay que avisarle a una persona para que devuelva **ese** pago. Para que no pase, al
  crear un link nuevo apagar el anterior con `expireCheckout`.
- `in_mediation` sobre algo pagado no lo quita; `charged_back` sí.

## La página de vuelta

Mercado Pago agrega `payment_id`, `status`, `external_reference`… a la URL. **Ignorar el
estado que traen**: cualquiera los escribe. La página:

1. Muestra lo que dice tu base.
2. Si sigue pendiente, llama a tu servidor, que hace `paymentsByReference(reference)` y
   aplica el resultado (mismo camino que el aviso).
3. Consulta cada 2 s los primeros 30 s y después cada 15 s: la persona no debería ver
   «pendiente» por un aviso demorado. Limitar esa ruta: cada llamada gasta una de la API.
4. Si es efectivo o PSE, decirlo: «Te avisamos cuando se acredite».

## Reembolsos y cancelaciones [doc]

```ts
await mp.refund(paymentId, { idempotencyKey: `reembolso-${refundRow.id}` });             // total
await mp.refund(paymentId, { idempotencyKey: `reembolso-${refundRow.id}`, amount: 20_000 }); // parcial
```

Hasta 180 días después de aprobado y con saldo en la cuenta. La clave identifica **la
decisión de devolver**, no el intento: si se corta la red se repite con la misma, y
otra devolución parcial lleva otra. El resultado llega también por aviso: el estado se
cambia ahí, no al apretar el botón. Un pago pendiente no se reembolsa: se cancela
(`cancelPayment`). Una compra pagada con dos medios genera dos pagos: devolver cada uno.

**Contracargos**: el pago pasa a `charged_back` y llega el tema `topic_chargebacks_wh`
(`GET /v1/chargebacks/{id}` da el plazo para mandar pruebas). El código trata el pago como
devuelto y marca `chargeback: true`; avisar a una persona de inmediato.

## Pagos que compran tiempo

Para «paga 3 meses»: `paid_until = extendPaidUntil(paid_until, ahora, 3)`. Corre desde el fin
de lo ya pagado si sigue vigente, o desde hoy si venció [probado]. Un reembolso resta esos
meses. Va en la **misma transacción** que marca el cobro pagado: si no, un reinicio
en el medio cobra y no da el servicio.

## La API nueva: Orders [doc]

Mercado Pago presenta ahora Checkout Pro también sobre `POST /v1/orders`, y las funciones
nuevas salen ahí. Las preferencias siguen vigentes y documentadas.

| | Preferencias (esta skill) | Orders |
|---|---|---|
| Crear | `/checkout/preferences` | `/v1/orders`, `type: 'online'`, `processing_mode: 'manual'` |
| Montos | número | **texto**, enteros en Colombia; `total_amount` = suma de los ítems |
| Obligatorio | ítems | `external_reference`, `payer.email`, `X-Idempotency-Key` |
| Link | `init_point` | `checkout_url` |
| Aviso | `payment`, con `notification_url` por link | `order`; **se configura sólo en el panel** |
| Vencimiento | fechas | `expiration_time: 'P1D'` |
| Comisión 1:1 | `marketplace_fee` | `marketplace_fee` (`application_fee` no tiene equivalente) |

**Recomendación**: preferencias, que es lo probado aquí. Si el usuario quiere Orders, el
cambio queda en `createCheckout` y en resolver el tema `order` (releer `GET /v1/orders/{id}`
y tomar sus pagos); el resto no cambia. Las suscripciones no pasan por Orders.

## Formulario propio en tu página

Checkout Bricks o MercadoPago.js dibujan los campos de la tarjeta dentro de tu página y te
dan un `token` de un solo uso; el cobro se crea en tu servidor. No está en el código de
esta skill. Vale la pena sólo si salir de tu página es un problema medido: suma
manejo de 3DS, documentos por país y cumplimiento. **Los datos de la tarjeta nunca
tocan tu servidor**, en ningún caso.
