# Conciliación, avisos al cliente y salida a producción

## Los avisos no alcanzan

Se pierden por un firewall, un certificado vencido, un cambio en el panel, una app caída más
de lo que duran los reintentos, o porque la suscripción la creó otra aplicación. Quien
depende sólo de ellos corta clientes que pagaron. La revisión hace **lo mismo que el aviso**,
por el mismo código:

```ts
// cada 5 minutos, en UNA sola instancia
if (await lock('mp-review', 240)) await reviewDue(deps);
```

`reviewDue` relee las vivas, la menos revisada primero, y sólo cuando toca [probado]:

| Estado | Cada cuánto |
|---|---|
| Por autorizar | 10 min los 2 primeros días, 1 h hasta el 7, después 1 vez al día hasta los 95 |
| Reintentando o con falla | 30 min |
| Al día | 12 h; 30 min cerca de la fecha de cobro |
| Vencida o pausada | 1 vez al día |
| Cancelada o terminada | nunca |

Si Mercado Pago no responde, igual corre el calendario: la gracia vence sin necesidad de
preguntarle a nadie. Si todas fallan (token revocado) corta temprano y deja el error a la vista.

**Pagos de una vez**: releer los links pendientes por su referencia
(`paymentsByReference`), más seguido los de hoy. Y una pasada global una o dos veces al día:

```ts
const since = lastGoodRun ?? threeDaysAgo;
const days = Math.ceil((now - since) / DAY) + 1;                // con un día de solape
for (const p of await mp.paymentsUpdated(days)) {
    if (p.reference || p.subscriptionId) await applyOrSync(p);  // idempotente: repetir no molesta
}
// avanzar lastGoodRun SÓLO si no hubo errores
```

Es la que encuentra reembolsos y contracargos hechos desde el panel. La búsqueda devuelve hasta
50 por página [doc]: avanzar con lo que llegó, no con lo que se pidió.

## El candado

Una sola instancia a la vez, con dueño y vencimiento (Redis `SET NX PX` con un valor propio, o
`pg_try_advisory_lock`, o `GET_LOCK` en MySQL, que es lo que usa el servicio de WordPress). Aunque
se solapen no se cuenta doble (lo impide la fila bloqueada): el candado ahorra llamadas.

## Cortar el servicio sin arrepentirse

- **Gracia** de 5 a 10 días después de lo pagado: los reintentos de Mercado Pago ocurren ahí.
- Al vencer, **solo lectura** antes que bloqueo, con export disponible. Y la pantalla de pago
  siempre abierta.
- Decidir en un solo lugar (`hasAccess`), consultado en cada pedido o cacheado muy poco: no
  apagar cosas una por una al llegar `expired`, que después hay que saber prender.
- Pago recibido = servicio devuelto en la misma transacción, sin esperar un trabajo nocturno.

## Qué avisarle al cliente

| Cuándo | Mensaje |
|---|---|
| 3 días antes (pago manual) | vence tal día + link |
| Falló el cobro | motivo legible (`reason`) + cambiar la tarjeta. Uno por cuota |
| Venció | cuántos días de gracia quedan |
| Se cortó | qué perdió, qué no, y el link |
| Pagó | recibo y hasta cuándo |

Una vez por período: guardar qué aviso se mandó para qué vencimiento. Los atiende el trabajo que
lee `mp_events`, no el webhook.

## Qué mirar en la app

Una pantalla de administración con: de quién es la cuenta conectada y si el token funciona;
**último aviso recibido**, firma y resultado; suscripciones por estado; cobros con diferencia
(`mismatch`) y pagos dobles por devolver; botón «Revisar ahora».

## Lista para salir a producción

**Cuenta**
- [ ] Datos de la cuenta verificados y credenciales de producción activadas
- [ ] `verificar-cuenta.mjs`: la cuenta y la moneda correctas
- [ ] Token y clave secreta en el gestor de secretos; `baseUrl` del simulador imposible en producción

**Avisos**
- [ ] URL de producción en el panel, «Pagos» y «Planes y suscripciones» marcados
- [ ] «Simular notificación» contesta 200, firma `ok`, y queda registrada
- [ ] `enviar-aviso.mjs` con firma mala: 200 y no cambia nada
- [ ] Ruta excluida de caché, CSRF, sesión y firewall

**Dinero** (con cuentas de prueba)
- [ ] Pagar, rechazar y volver a pagar, dejar pendiente, pagar dos veces el mismo link
- [ ] Reembolso parcial y total desde el panel: se reflejan
- [ ] Suscripción: autorizar, cobrar, cambiar valor, pausar, reanudar, cancelar
- [ ] Autorizar dos links del mismo cliente: queda una sola viva
- [ ] Webhook apagado: la revisión lo trae igual
- [ ] Vencer (moviendo la fecha en la base): corta, la pantalla de pago abre, y al pagar vuelve

**Personas**
- [ ] Borrar un cliente cancela su suscripción en Mercado Pago
- [ ] Quién recibe el aviso de token caído, diferencia, pago doble y contracargo
- [ ] El usuario hizo un pago real de poco monto y lo reembolsó
