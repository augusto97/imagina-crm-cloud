# Cobrar a nombre de otros

Dos caminos. Preguntar cuál antes de construir:

| | Cada empresa pega su token | OAuth («Conectar Mercado Pago») |
|---|---|---|
| Recibe el dinero | la empresa, directo | la empresa, directo |
| Tu comisión | no | sí, `marketplace_fee` |
| Trabajo | poco [probado] | más: renovar tokens, desvinculaciones [doc] |
| Fricción | tiene que entrar al panel de desarrolladores | un botón |
| Conviene | clientes técnicos, sin comisión | marketplace, o muchos clientes no técnicos |

Cobrar en tu cuenta y repartir a mano no es una tercera opción: te hace responsable del
dinero ajeno.

## Cada empresa con su token [probado]

- Al guardar: `account()` y mostrar de quién es antes de confirmar. Cifrar (AES-256-GCM) con una
  clave que no está en la base. Sólo la administración puede verlo o cambiarlo.
- Una URL de avisos por conexión, con un código aleatorio: `/webhooks/mercadopago/<hook_token>`
  (32 caracteres o más). El código dice **con qué token releer**; nunca deducir la empresa del
  cuerpo del aviso.
- Lo releído sólo se aplica a cobros **de esa conexión**: la referencia de otra empresa se ignora.
- La clave secreta de cada empresa es opcional: con releer alcanza. Si la cargan, se exige.
- Para suscripciones, la empresa tiene que poner esa URL en **su** panel: guiarla con los
  pasos, y mostrar «todavía no recibimos ningún aviso» hasta que llegue el primero.
- Si el token deja de servir: marcar la conexión, avisar a su administrador una vez, y no
  reintentar cada 5 minutos con las 300 suscripciones de esa empresa.
- Al cambiar de cuenta, las suscripciones viejas **no se mudan**: siguen en la otra cuenta. Impedir el
  cambio con suscripciones vivas, o avisarlo con todas las letras.

## OAuth [doc]

1. `https://auth.mercadopago.com/authorization?client_id=…&response_type=code&platform_id=mp&state=…&redirect_uri=…`
   `state` aleatorio, de un solo uso y atado a la sesión; `redirect_uri` idéntica a la registrada.
2. Vuelve con `code` (vale 10 minutos) → `POST /oauth/token` con `client_id`, `client_secret`,
   `grant_type=authorization_code`, `redirect_uri`. Opcional PKCE (S256).
3. Guardar `access_token` (180 días), `refresh_token` (6 meses) y `user_id`. El `refresh_token`
   **cambia en cada renovación**: guardar el nuevo en la misma operación, con candado, o la
   conexión se pierde. Hace falta el permiso `offline_access`.
4. Renovar cuando falten 30 días, por un trabajo diario.
5. Tema `mp-connect`: avisan cuando alguien se desvincula.

**Comisión**: `marketplaceFee` en `createCheckout` (con el token OAuth del vendedor); en pagos con
formulario propio es `application_fee`. Mercado Pago cobra además lo suyo al vendedor. Confirmar en
la documentación vigente si las suscripciones admiten comisión en tu país: aquí no se
verificó.
