---
name: mercadopago-integracion
description: Integra Mercado Pago en cualquier app (Node/TypeScript, PHP, plugin de WordPress u otro lenguaje) — links de pago y checkout (Checkout Pro), suscripciones con cobro recurrente automático, prueba gratis, cambio de valor, pausa y cancelación, webhooks firmados, reembolsos, contracargos, pagos rechazados y reintentos, conciliación cuando los avisos no llegan, importar suscripciones existentes, varias empresas con su propia cuenta y comisiones. Trae código listo y probado (cliente, motor de suscripciones, guardado en PostgreSQL y MySQL), esquema SQL y un Mercado Pago simulado para desarrollar sin cuenta. Úsala SIEMPRE que haya que cobrar, vender planes, renovar mensualidades, cortar el servicio por falta de pago, o revisar o arreglar una integración con Mercado Pago, aunque sólo se diga «pasarela», «cobro automático», «débito a la tarjeta», «PSE», «mensualidad» o «suscripción», en Colombia, México, Argentina, Brasil, Chile, Perú o Uruguay.
---

# Integrar Mercado Pago

Esta skill sale de una integración completa en una app SaaS en producción
(cobro de planes, links de pago, suscripciones con cobro automático y
conciliación), reescrita como código suelto para copiar a otra app.

## Qué tan probado está cada dato

En las referencias, cada dato lleva su origen. Respétalo al hablar con el usuario:

- **[probado]** — hecho y con pruebas automáticas contra un Mercado Pago simulado.
- **[real]** — visto en una cuenta real de Mercado Pago.
- **[doc]** — tomado de la documentación oficial (leída el 2026-12-22), sin ejercer.

**Lo que NO se ha hecho todavía con una cuenta real: crear un cobro o una
suscripción y verlo pagar de punta a punta.** Contra la cuenta real sólo se
leyeron suscripciones existentes y se recibió la notificación simulada del panel.
Por eso el paso 6 (probar con cuentas de prueba) no se salta.

## 1. Elegir el producto

| Lo que se necesita | Qué usar | Referencia |
|---|---|---|
| Cobrar una vez (compra, factura, «paga 3 meses») | Checkout Pro: link de pago | `references/pagos-unicos.md` |
| Cobrar solo cada mes / año, con tarjeta guardada | Suscripción **sin plan** de Mercado Pago (`/preapproval`) | `references/suscripciones.md` |
| Las dos (automático, y manual para quien no tiene tarjeta) | Ambas sobre el mismo «pagado hasta» | las dos |
| Cobrar a nombre de otras empresas | Cada una con su token, u OAuth con comisión | `references/multiempresa-y-comisiones.md` |
| Efectivo o PSE **recurrente** | No existe: link nuevo por período, con recordatorio | `references/pagos-unicos.md` |

En Colombia las suscripciones **sólo aceptan tarjeta de crédito y dinero en cuenta**:
ni débito ni PSE [doc]. Si los clientes pagan así, hace falta también el link manual.

## 2. Reglas que no se negocian

1. **El aviso dice QUÉ mirar, nunca QUÉ pasó.** Del webhook se toma sólo el tema y
   el id; el estado se relee con tu token. La firma no cubre el cuerpo.
2. **Volver del checkout no es haber pagado.** La página de vuelta consulta tu
   base (o relee de Mercado Pago), nunca los parámetros de la URL.
3. **Un cobro cuenta una vez.** Llega por dos avisos distintos, más los reintentos,
   más la revisión: índice único por id de **pago** y la fila bloqueada
   (`select … for update`) mientras se aplica.
4. **Tu referencia primero.** Se guarda la fila con una referencia aleatoria ANTES
   de llamar a Mercado Pago: es lo que une el pago con tu cliente.
5. **`authorized` no significa «al día».** El estado se deriva de los cobros y las fechas.
6. **Comparar monto y moneda** antes de dar por pagado.
7. **Los avisos pueden no llegar nunca.** Siempre hay una revisión periódica que
   hace lo mismo, y un registro del último aviso recibido.
8. **Lo aprobado sólo lo cambia un reembolso o contracargo**, no un rechazo que llega tarde.
9. **El Access Token vive en el servidor**, cifrado, y nunca vuelve al navegador ni a los registros.
10. **Quien debe tiene que poder pagar**: el corte por falta de pago nunca tapa la pantalla de pago.

## 3. Cómo trabajar

1. **Mirar la app**: lenguaje, base, colas o cron, dónde viven los clientes y qué
   significa «tener el servicio». Buscar si ya hay algo de Mercado Pago.
2. **Decidir con el usuario** sólo lo que cambia el diseño: qué se cobra, cada
   cuánto, días de gracia, qué pasa al vencer, si hay prueba gratis. Lo demás
   tiene predeterminados en las referencias.
3. **Copiar el código** (tabla de abajo), ajustar nombres a las convenciones de la
   app y correr la migración SQL.
4. **Levantar el simulador** y construir contra él:
   `node scripts/mp-simulado.mjs --webhook http://localhost:3000/webhooks/mercadopago --secreto clave`
   (el cliente se apunta con `baseUrl`; tiene páginas de pago con botones).
5. **Conectar los tres caminos** al mismo punto: webhook, vuelta del cliente y
   revisión cada 5 minutos. Después lo visible: botón de pagar, estado, avisos.
6. **Probar con cuentas de prueba** de Mercado Pago: `references/credenciales-y-pruebas.md`.
7. **Salir a producción** con la lista de `references/conciliacion-y-operacion.md`.

## 4. El código

| Archivo | Qué es |
|---|---|
| `assets/node/mercadopago.ts` | Cliente sin dependencias (Node ≥ 18) + reglas puras: firma, lectura de avisos, estados, aplicar un pago |
| `assets/node/suscripciones.ts` | Motor recurrente puro: `reconcile` (idempotente), estado, acceso, fechas, cada cuánto revisar |
| `assets/node/servicio.ts` | El cableado: `handleWebhook`, `syncSubscription`, `reviewDue`, sobre un `Store` |
| `assets/node/almacen-postgres.ts` | El `Store` para PostgreSQL con `pg` |
| `assets/php/mercadopago.php` · `suscripciones.php` | Lo mismo en PHP (sintaxis 7.4+) |
| `assets/php/servicio-wordpress.php` | Cableado completo para un plugin: tablas, ruta REST, cron, `$wpdb` |
| `assets/sql/postgres.sql` · `mysql.sql` | Tablas de cobros, suscripciones, pagos, eventos y avisos |

Los archivos TypeScript usan sólo tipos que se borran: corren tal cual con Node ≥ 22.18,
`tsx`, Vite o `tsc`. En otro lenguaje, traducir `suscripciones.ts` y comparar contra
él como hace `scripts/pruebas/php.test.mjs` (historias al azar, paso por paso).

| Script | Para qué |
|---|---|
| `scripts/mp-simulado.mjs` | Mercado Pago de mentira: API, páginas de pago, cobros, rechazos, avisos firmados y fallas a pedido |
| `scripts/verificar-cuenta.mjs` | Con un token real, **sólo lectura**: de quién es, si es de prueba y qué hay |
| `scripts/enviar-aviso.mjs` | Manda a tu webhook un aviso firmado y otro con firma mala |
| `scripts/pruebas/` | `node --test scripts/pruebas/*.test.mjs` — correrlas tras adaptar el código |

El SDK oficial (npm `mercadopago`, Composer `mercadopago/dx-php`) también sirve;
aquí no se usa porque lo difícil no es llamar a la API sino lo que rodea la
llamada, y el de PHP pide 8.2.

## 5. Referencias (leer sólo la que toque)

- `references/credenciales-y-pruebas.md` — tokens, países y monedas, cuentas y tarjetas de prueba, verificación de identidad.
- `references/pagos-unicos.md` — link de pago, efectivo, estados, reembolsos, contracargos, la API nueva de Orders.
- `references/avisos-webhooks.md` — configurar el panel, firma, temas, respuestas, por qué no llegan.
- `references/suscripciones.md` — **el cobro recurrente completo**: crear, autorizar, cobrar, fallar, cambiar, importar.
- `references/conciliacion-y-operacion.md` — revisión de respaldo, avisos al cliente, salida a producción.
- `references/modelo-de-datos.md` — tablas, estados, transacciones, eventos.
- `references/multiempresa-y-comisiones.md` — varias cuentas, OAuth, comisión.
- `references/wordpress.md` — el armado en un plugin.
- `references/trampas.md` — síntoma → causa → arreglo. **Empezar aquí si algo ya falla.**

## 6. Cuidado con el dinero real

- No crear cobros, suscripciones, cambios de valor, cancelaciones ni reembolsos en
  una cuenta **real** sin que el usuario lo pida para ese caso. Leer sí se puede.
- Nunca pedir el token por el chat ni escribirlo en el código, un commit o un registro:
  va en el gestor de secretos o en las variables de entorno de la app.
- Si la documentación oficial contradice esta skill, manda la documentación (cambia
  seguido). Se lee en Markdown agregando `.md` a la URL; el índice es
  `https://www.mercadopago.com.co/developers/es/docs/llms.txt`. Hay además un servidor MCP
  oficial: `claude mcp add --transport http mercadopago https://mcp.mercadopago.com/mcp`.
