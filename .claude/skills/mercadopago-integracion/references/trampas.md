# Trampas: síntoma → causa → arreglo

## Crear

| Síntoma | Causa | Arreglo |
|---|---|---|
| `400` al crear una suscripción con nombre largo | `reason` admite 60 caracteres [doc] | recortar (el código lo hace) |
| `400 Invalid field -> auto_recurring.currency_id` | moneda distinta a la de la cuenta | usar la del país de la cuenta |
| `400 Invalid request` sin detalle en `/preapproval` | cuenta que cobra sin datos verificados [doc] | completarlos en Mercado Pago |
| `400 … cannot be a past date` | `start_date` ya pasó, aunque sea por segundos | mandarla sólo si es futura |
| `invalid_field_content` | correo, teléfono o documento en `external_reference` | referencia aleatoria |
| `400 You can't create a preapproval … status pending` | `pending` junto con `card_token_id` | uno u otro |
| `Both payer and collector must be real or test users` | cuenta de prueba mezclada con real | las dos de prueba, mismo país |
| 401 / 403 de un día para el otro | regeneraron el token | avisar a una persona; no reintentar |
| El cliente autoriza y el pago se rechaza siempre | pagó con una cuenta de otro correo que `payer_email` [doc] | pedir el correo de **su** cuenta de Mercado Pago |
| «No me aparece débito / PSE» en la suscripción | no existe en ese país [doc] | link de pago manual |

## Cobrar

| Síntoma | Causa | Arreglo |
|---|---|---|
| Un pago le dio dos o tres meses | el cobro llegó por dos avisos y la revisión | único por id de **pago** + `for update` |
| Contó una cuota rechazada como pagada | se leyó `processed` | mirar `payment.status` |
| Tres rechazos y un aprobado = 4 cobros | se contaron intentos | agrupar por cuota |
| Figura al día y no paga hace meses | se creyó en `authorized` | derivar el estado |
| Figura «Pausada» y nadie la pausó | Mercado Pago la pausó por falta de pago | `pausedByUs` |
| Se cortó a alguien que había pagado | aviso perdido, sin revisión | `reviewDue` |
| Se cortó a quien canceló a mitad de mes | se preguntó `status === 'active'` | `hasAccess` |
| Uso gratis con tarjetas sin fondos | la gracia corría sin haber pagado | `hasAccess` |
| Autorizó y al rato figura vencida | se contó desde que se **creó** el link | el inicio es al autorizar (lo hace `reconcile`) |
| Un pago aprobado volvió a «rechazado» | aviso viejo de otro intento | lo aprobado sólo lo cambia un reembolso |
| Le cobran a un cliente que borramos | no se canceló en Mercado Pago | cancelar antes de borrar |
| Dos mensualidades por mes | dos suscripciones vivas | al `activated`, cancelar la anterior |
| Vence el 31 y en febrero salta a marzo | sumar meses desborda | `addPeriod` |
| El precio nuevo no se cobró | la cuota ya estaba generada | vale desde la siguiente |
| `400 You can not modify a paused preapproval` | cambio de monto con la suscripción pausada | reanudar, cambiar, pausar |

## Avisos y lectura

| Síntoma | Causa | Arreglo |
|---|---|---|
| Firma siempre «bad» en PHP | se buscó `$_GET['data.id']` | es `data_id` |
| Firma «bad» en suscripciones | id con mayúsculas | minúsculas para firmar |
| Firma «bad» detrás de un proxy | reescribió `x-request-id` | dejar pasar el original |
| Mercado Pago reintenta sin fin | se contesta 404/500 a la simulación | 200 si el id no existe |
| Avisos de pagos sí, de suscripciones no | falta el evento, o la creó otra aplicación | marcarlo; revisión |
| `400` al pedir las cuotas | la cuenta no admite la búsqueda paginada [real] | repetir sin paginar; resumen |
| La revisión trae sólo 50 pagos | se cortó al recibir menos de lo pedido | avanzar con lo recibido |
| Falta el correo al importar | la búsqueda no lo trae [real] | `getSubscription` |
| El reembolso parcial no se ve | el pago sigue `approved` | `transaction_amount_refunded` |

## Construir

- **Un entorno de prueba que apunta a producción** cobra de verdad: comprobar `testUser` al arrancar fuera
  de producción.
- **Probar sólo el camino feliz.** Lo que rompe es: el mismo aviso diez veces a la vez, el aviso que
  no llega, el que llega tarde y desordenado, y Mercado Pago caído. El simulador hace los cuatro.
- **Reintentar un 400** no sirve; un 429, un 5xx o un corte de red, sí (`err.retryable`).
- **Reintentar una creación** sin saber si la primera entró crea dos: buscar por referencia primero.
- **Registrar la respuesta completa** en el log guarda documento y teléfono del cliente.
- **Mostrar `cc_rejected_…`** al cliente: usar `reason`, que es legible, y no decir «fraude» en
  `high_risk`: «rechazado por seguridad, prueba otro medio».

## La integración de referencia

En el repositorio de Imagina Base (`imagina-crm-cloud`), si está a mano: `apps/api/src/payments/`
(cobro de la plataforma y conciliación), `collections/` (links por empresa), `subscriptions/`
(suscripciones por empresa e importación), `agency/agency-debit.service.ts` (débito automático de un
total que cambia) y los ADR S30, S31, S96 y S108 de `STANDALONE.md`. El código de esta skill es una
reescritura más corta; los dos respetan los mismos límites documentados (desde su v0.1.518).
