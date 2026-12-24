# Pruebas con servicios reales (L9)

Lo que las pruebas automáticas no pueden comprobar porque necesita tus cuentas.
Toma unos 40 minutos. Anota qué viste en cada paso; con eso se corrige.

## 1. Un cobro de Mercado Pago (10 min)

1. En **Ajustes → Integraciones** confirma que Mercado Pago está conectado.
2. Crea un registro de prueba en tu lista de clientes con **tu** correo.
3. En la ficha, en **Cobros**, toca **Cobrar** con el valor más bajo que acepte
   Mercado Pago. Abre el link en otro navegador y paga con tu tarjeta.
4. Comprueba, sin recargar: el estado pasa a **Pagado** y, si elegiste columnas,
   se escriben el estado y la fecha de pago.
5. Devuélvete el dinero desde Mercado Pago y mira si la ficha lo refleja.

Usa otro registro de prueba si quieres repetirlo con una suscripción: suscríbete
con el valor mínimo, espera a que la ficha diga **Al día** y cancélala ahí mismo.

## 2. Los correos en Gmail y Outlook (10 min)

1. Abre una automatización con **Enviar email**, y en el editor del correo toca
   **Enviarme una prueba**. Hazlo con una plantilla que tenga imagen, botón y dos
   columnas.
2. Míralo en Gmail (computador y teléfono) y en Outlook (web o programa), en claro
   y en oscuro.
3. Revisa: que no llegue a spam, que el botón se vea como botón, que las dos
   columnas no se monten en el teléfono y que el logo no quede sobre un fondo raro.
4. Si algo se ve mal, manda una captura diciendo en qué programa.

## 3. Safari y iPhone reales (10 min)

La versión 0.1.528 prueba las pantallas con el motor de Safari, no con un iPhone.

1. En el iPhone abre la app, entra y toca **Compartir → Agregar a inicio**.
2. Abierta desde el ícono: **Más → Ajustes → Avisos**, activa las notificaciones y
   toca **Enviarme una prueba**.
3. Abre una lista, crea un registro y adjunta una foto de la cámara.
4. En un Mac, abre **Ajustes → Avisos** en Safari: debe abrir al instante.

## 4. Restaurar una copia (5 min)

En **Plataforma → Copias de seguridad**, toca el escudo de la copia más reciente:
la restaura en una base temporal, compara los datos y la borra. Debe terminar bien.

> **No restaures una copia real en un servidor de prueba mientras el original
> sigue funcionando.** La copia trae las mismas claves: mandaría correos y correría
> automatizaciones a tus clientes por segunda vez. Para ensayar el servidor
> completo hace falta un modo ensayo (idea L11 de `docs/ideas.md`).

## 5. Pendientes del servidor

- Activa la verificación en dos pasos de tu cuenta de operador (**Ajustes →
  Seguridad**).
- En **Plataforma → Diagnóstico**, revisa que Redis tenga contraseña y la política
  `noeviction`.
