import type { LearnArticle } from '../types';

export const articles: LearnArticle[] = [
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-que-son',
        route: '/settings?s=conectores',
        related: ['integraciones-en-automatizaciones', 'integraciones-mensajeria', 'integraciones-api-personalizada'],
        blocks: [
            {
                t: 'p',
                md: 'Una **integración** es una app que tu empresa ya usa —WhatsApp, Gmail, Slack, tu calendario, tu tienda en línea— y que la app puede usar por ti. La conectas **una sola vez** en **Ajustes → Integraciones**: pegas su clave o autorizas con tu cuenta, y desde ese momento cualquier automatización puede mandar un WhatsApp, avisar en un canal de Slack o crear un evento en tu calendario sin que nadie vuelva a escribir contraseñas.',
            },
            { t: 'anim', key: 'integ-hero', caption: 'Cada app se conecta una vez a tu espacio y queda lista para todas las automatizaciones.' },
            { t: 'h', text: 'Conectar una vez, usar en todos lados' },
            {
                t: 'p',
                md: 'La conexión es un objeto aparte de las automatizaciones: guarda la clave **cifrada** y le pone nombre («WhatsApp (Whats) · +57 300…»). Las automatizaciones sólo dicen «usa esta conexión». Eso tiene tres ventajas:\n- **Nadie copia claves** dentro de cada automatización (y nadie las ve: después de guardarla, la clave nunca vuelve a mostrarse).\n- **Si cambias la clave**, la cambias en un solo lugar con **Actualizar clave** y todas las automatizaciones siguen funcionando.\n- **Ves quién la usa**: cada conexión dice cuántas acciones de automatización dependen de ella.',
            },
            { t: 'anim', key: 'integ-connect-once', caption: 'Una conexión de WhatsApp, tres automatizaciones que la usan.' },
            { t: 'h', text: 'Cómo se conecta una app' },
            {
                t: 'steps',
                items: [
                    'Ve a **Ajustes → Integraciones**. Arriba ves las apps que ya conectaste (**Conectadas**) y abajo la galería (**Apps**), ordenada por tipo: Mensajería, Correo, Calendario, Hojas de cálculo, Tiendas online, Cobros y pagos, Bases de datos y Almacenamiento.',
                    'En la tarjeta de la app que quieres, toca **Conectar**.',
                    'Si es una app de **Google, Microsoft o Slack**, se abre su pantalla de permisos: eliges tu cuenta, tocas **Permitir** y vuelves sola a la app con el aviso «¡Listo! La app quedó conectada…».',
                    'Si es una app **con clave** (WhatsApp, Telegram, WooCommerce, Mercado Pago, Wompi, SQL Server, S3), se abre un cuadro con los pasos para sacar la clave en ese servicio. La pegas, y cuando la app lo permite te mandas un **mensaje de prueba** antes de tocar **Conectar**.',
                    'La app aparece en **Conectadas** con la cuenta con la que quedó (por ejemplo, el correo de Gmail o el número de WhatsApp) y la etiqueta **Conectada**.',
                ],
            },
            { t: 'demo', key: 'integ-galeria', caption: 'Conectar WhatsApp (Whats) desde la galería: la clave y el mensaje de prueba.', fallback: 'integ-key-test' },
            { t: 'h', text: 'Lo que ves en cada app conectada' },
            {
                t: 'settings',
                title: 'La fila de una app en «Conectadas»',
                rows: [
                    { name: 'Nombre y cuenta', what: 'El nombre de la app y con qué cuenta quedó: el correo de Google, el número de WhatsApp, el nombre de la tienda o del bot.', tip: 'Si conectas dos cuentas de la misma app (dos números de WhatsApp), así las distingues.' },
                    { name: 'Conectada / Hay que volver a conectarla', what: 'El estado de la conexión. En rojo cuando la autorización venció, alguien la revocó en el otro servicio o la clave guardada ya no se puede leer.', tip: 'Mientras esté en rojo, las acciones que la usan fallan. Arréglala con «Reconectar» o «Actualizar clave».' },
                    { name: 'Solo tú', what: 'Aparece cuando es una conexión privada: la conectó una persona para ella sola, no para todo el equipo.' },
                    { name: 'La usan N acciones de automatización', what: 'Cuántas acciones de automatización dependen de esta conexión.', tip: 'Antes de desconectar, mira este número: esas acciones van a fallar.' },
                    { name: 'El lápiz junto al nombre', what: 'Le pone un nombre propio a la conexión («WhatsApp ventas», «Gmail de facturación»). Con varias cuentas de la misma app es lo que dice cuál es cuál, aquí y al elegirla en una automatización. «Volver al nombre automático» deja otra vez el de la app y la cuenta.' },
                    { name: 'Reconectar / Actualizar clave', what: 'Vuelve a autorizar la cuenta (apps de Google, Microsoft y Slack) o carga una clave nueva (apps con clave). La conexión es la misma: las automatizaciones no se tocan.' },
                    { name: 'Desconectar', what: 'Borra la conexión. Si alguna automatización la usa, te avisa cuántas acciones van a fallar y te pide confirmar.' },
                    { name: 'Botones propios', what: 'Algunas apps traen su propia pantalla: **Sincronizar tienda** (WooCommerce), **Cobros** (Mercado Pago y Wompi), **Configurar WhatsApp** (WhatsApp oficial), **Sincronizaciones** (SQL Server), **Sincronizar con una lista** (Google Sheets) y **Almacenamiento** (Google Drive y S3).' },
                ],
            },
            { t: 'h', text: 'Quién puede conectar apps' },
            {
                t: 'p',
                md: 'Las apps del **equipo** las conecta el **administrador** del espacio de trabajo: la conexión puede gastar dinero o hablar en nombre de la empresa (un WhatsApp, un correo), así que la decisión es suya. Quien arma automatizaciones ve la galería y **usa** las apps conectadas, pero no las conecta.\n\nSi el administrador enciende **Permitir conexiones privadas** (al final de **Avanzado: API personalizada**), cada persona que arma automatizaciones puede conectar su propia cuenta, marcada **Solo tú**. Una automatización compartida que use una conexión privada sigue funcionando para todo el equipo; lo que no puede hacer nadie más es editar esa conexión.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Las apps marcadas «Beta»',
                md: 'Una app con la marca **Beta** está hecha y probada, pero todavía nadie la usó con una cuenta real de ese servicio. Funciona igual que las demás: antes de usarla con clientes, pruébala con un mensaje o un cobro de prueba y, si algo no anda, avísale a soporte. La marca se quita cuando ya se usó con cuentas reales.\n\n**WhatsApp (WAS)** es la versión anterior: ya no se ofrece para conectar. Si la tienes conectada sigue funcionando, y en su fila aparece **Conectar la nueva** para pasar tus automatizaciones a **WhatsApp (Whats)**.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: '¿No ves Gmail, Outlook, Google Calendar o Slack?',
                md: 'Las apps que se autorizan con una cuenta de Google, Microsoft o Slack necesitan que el operador de la plataforma las haya habilitado una vez. Si no aparecen en tu galería, todavía no lo hizo: pídeselo a quien te dio acceso a la app.',
            },
            {
                t: 'cards',
                items: [
                    { icon: 'MessageCircle', title: 'Mensajería', md: 'WhatsApp (Whats), WhatsApp Business oficial, Telegram, Slack y Microsoft Teams.', tone: 'mint' },
                    { icon: 'Mail', title: 'Correo y calendario', md: 'Gmail, Outlook (correo y calendario, con reunión de Teams) y Google Calendar (con Meet).', tone: 'blue' },
                    { icon: 'FileSpreadsheet', title: 'Hojas de cálculo', md: 'Google Sheets: una fila nueva por cada cosa que pase.', tone: 'mint' },
                    { icon: 'Store', title: 'Tienda y cobros', md: 'WooCommerce, Mercado Pago y Wompi, con pantallas propias.', tone: 'violet' },
                    { icon: 'Database', title: 'Bases de datos', md: 'SQL Server y Azure SQL: trae datos a una lista sin duplicar.', tone: 'rose' },
                    { icon: 'Cloud', title: 'Almacenamiento', md: 'Google Drive o un bucket S3 para tus archivos.', tone: 'amber' },
                ],
            },
            {
                t: 'example',
                title: 'Una clínica odontológica',
                md: 'La administradora conecta una vez el WhatsApp de la recepción y el Google Calendar de la clínica. Después arma tres automatizaciones: confirmación de cita al agendar, recordatorio la víspera y encuesta de satisfacción al día siguiente. Cuando cambian el número de WhatsApp, toca **Actualizar clave** en un solo lugar y las tres siguen funcionando.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Es seguro guardar la clave aquí?', a: 'Sí. Se guarda cifrada y nunca vuelve a mostrarse, ni siquiera a quien la pegó: a lo sumo verás sus últimos cuatro caracteres. Para cambiarla, pegas una nueva.' },
                    { q: '¿Puedo conectar dos cuentas de la misma app?', a: 'Sí. Cuando una app ya está conectada, su tarjeta dice **Conectar otra cuenta**. Cada conexión aparece por separado y en la automatización eliges cuál usar.' },
                    { q: 'Si desconecto una app, ¿se borran mis datos?', a: 'No. Se borra la conexión (la clave o la autorización). Las automatizaciones quedan, pero sus acciones con esa app fallan hasta que la vuelvas a conectar. En una tienda o una base de datos sincronizada, lo que ya se trajo a tus listas se queda.' },
                    { q: '¿Las apps conectadas cuestan algo?', a: 'Conectar no cuesta. Lo que cobra cada servicio (los mensajes de WhatsApp oficial, los cobros de Mercado Pago) se lo pagas a ese servicio, con tu cuenta.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                    { label: 'Usar una app en una automatización', article: 'integraciones-en-automatizaciones' },
                    { label: 'Ver el recorrido de automatizaciones', tour: 'automation-basics' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-mensajeria',
        route: '/settings?s=conectores',
        related: ['integraciones-que-son', 'integraciones-en-automatizaciones', 'wab-cual-elegir'],
        blocks: [
            {
                t: 'p',
                md: 'Los mensajes son lo que más se automatiza: el recordatorio de pago que sale solo, el aviso al equipo cuando entra un pedido grande, la confirmación de una cita. La galería trae tres apps de mensajería que se conectan con una clave o una autorización, y una cuarta, **WhatsApp Business (oficial)**, que tiene su propio módulo.',
            },
            { t: 'anim', key: 'integ-key-test', caption: 'Pegas la clave, eliges la cuenta, te mandas una prueba y, si llega, conectas.' },
            { t: 'h', text: 'WhatsApp (Whats)' },
            {
                t: 'p',
                md: '**WhatsApp (Whats)** manda mensajes desde un número de WhatsApp que vinculas con el código QR en tu panel de Whats. Es la forma más rápida de empezar: no pide trámites con Meta ni plantillas aprobadas, y mandas mensajes y archivos cuando quieras. Además, lo que te escriben tus clientes llega a sus registros y ves si cada mensaje se entregó o se leyó. Si mandas avisos a muchos clientes, mira [WhatsApp Business oficial](/aprende/whatsapp-business/wab-cual-elegir).',
            },
            { t: 'anim', key: 'wab-was-conectar', caption: 'Pegas la clave, eliges tu número de la lista y los avisos quedan registrados solos.' },
            {
                t: 'steps',
                items: [
                    'En tu panel de Whats ve a **API Keys** y crea una clave. Marca los permisos de ver la cuenta, ver los números, enviar, leer los mensajes y manejar los avisos (webhooks). Si vas a usar acciones o disparadores de contactos, etiquetas, grupos, flujos, goteos o la bandeja, marca también los suyos: la ventana de conexión los lista en **Permisos de la clave**, con lo que habilita cada uno.',
                    'En **Ajustes → Integraciones**, toca **Conectar** en **WhatsApp (Whats)** y pega la clave en **Clave de API**.',
                    'Toca **Buscar mis cuentas** y elige tu número en **Número de WhatsApp**: aparecen todos los que tienes vinculados, con su estado. No hace falta copiar el «Account ID» de tu panel. En **Permisos de la clave** cada permiso queda tildado o marcado como faltante; **Copiar los que faltan** te deja la lista para marcarlos en tu panel.',
                    'En **Número para el mensaje de prueba** escribe tu propio número con indicativo (+57 300…) y toca **Enviar prueba**. Llega un WhatsApp real.',
                    'Si te llegó, toca **Conectar**. La app registra sola los avisos en tu cuenta de Whats.',
                    'Toca **Configurar WhatsApp** en la conexión, elige la lista donde caen los mensajes y toca **Preparar columnas**.',
                ],
            },
            {
                t: 'settings',
                title: 'Las acciones de WhatsApp (Whats)',
                rows: [
                    { name: 'Enviar mensaje de WhatsApp', what: '**Para** (con indicativo; usa el campo teléfono del registro, por ejemplo `{{telefono}}`) y **Mensaje**, que acepta variables del registro.', tip: 'Un número sin indicativo se completa con el de tu número de WhatsApp.' },
                    { name: 'Enviar archivo por WhatsApp', what: 'Un archivo con un texto opcional: **Enlace del archivo** (una dirección pública https a un PDF, una imagen, un audio o un video) y **Texto que lo acompaña**.', tip: 'Combínalo con «Generar un PDF»: el enlace `{{pdf.link}}` manda la cuenta de cobro recién armada.' },
                    { name: 'Enviar ubicación o tarjeta de contacto', what: 'Un punto en el mapa (latitud, longitud, nombre y dirección) o una tarjeta con un nombre y sus teléfonos, que el cliente guarda con un toque.' },
                    { name: 'Crear o actualizar contacto en Whats', what: 'Busca el contacto por su **teléfono**: si no está lo crea; si está, le cambia sólo lo que completes (nombre, correo, idioma y los campos que creaste en Whats).' },
                    { name: 'Etiquetas, grupos y notas', what: '**Poner** o **quitar etiquetas** y **agregar** o **quitar de un grupo**: las eliges de tu cuenta o las escribes (también con variables, como `{{ciudad}}`); las que no existen se crean. **Agregar una nota** deja un texto en la ficha del contacto en Whats.' },
                    { name: 'Consentimiento y baja', what: '**Registrar consentimiento** guarda qué texto aceptó, dónde y cuándo. **Dar de baja** hace que Whats deje de mandarle mensajes y campañas.' },
                    { name: 'Flujos y goteos', what: '**Activar un flujo** (los publicados de tu cuenta) con variables del registro, **reanudar** uno que quedó esperando a tu sistema e **inscribir en un goteo**.', tip: 'Lo que deja cada acción sirve en las siguientes: `{{whats.contacto_id}}`, `{{whats.ejecucion_id}}`, `{{whats.mensaje_id}}`.' },
                    { name: 'Responder o resolver la conversación', what: 'Responde en la bandeja de Whats como lo haría tu equipo, o la marca como resuelta (o la reabre). Si el contacto no tiene conversación, la acción se salta.' },
                    { name: 'Cuando llega un mensaje de WhatsApp', what: 'El disparador corre cuando un contacto te escribe, con `{{whatsapp.texto}}`, `{{whatsapp.nombre}}`, `{{whatsapp.de}}` y, si mandó un archivo, `{{whatsapp.archivo}}`.' },
                    { name: 'Cuando pasa algo en Whats', what: 'El disparador para el resto de lo que pasa en tu cuenta. Eliges el evento: **cambió el estado de un mensaje que enviaste** (enviado, entregado, leído, falló o se canceló), **se creó un contacto**, **un contacto se dio de baja**, **una conversación empezó, se asignó o se resolvió**, **calificaron la atención**, **hicieron clic en un enlace** o **enviaron un formulario de Whats**.', tip: 'Cada evento deja sus datos: `{{whatsapp.motivo}}` de un mensaje que falló, `{{whatsapp.calificacion}}`, `{{whatsapp.enlace}}`… y cualquier dato del aviso con `{{payload.…}}`.' },
                    { name: 'Servidor (opciones avanzadas)', what: 'Sólo si usas un servidor de Whats propio. Casi nadie lo cambia.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Las acciones que trabajan sobre el contacto buscan en Whats el **teléfono del registro** y, si todavía no está, lo crean con el título del registro (salvo las que quitan algo). **Probar ahora → Ver qué haría** te muestra lo que va a pasar con un registro real sin tocar Whats. Para usarlas, la clave necesita además permisos de contactos, etiquetas, grupos, flujos o bandeja: la página **Configurar WhatsApp** te dice cuántas acciones puedes usar y qué permisos faltan.',
            },
            { t: 'h', text: 'Qué registro usa «Cuando pasa algo en Whats»' },
            {
                t: 'steps',
                items: [
                    'Si el aviso es de un mensaje que mandó un registro de la lista, se usa **ese registro**.',
                    'Si no, se busca por el **teléfono** del contacto, con y sin indicativo, en el campo que elijas (o el de **Configurar WhatsApp**).',
                    'Si hay varios con el mismo teléfono, se usa el que ya está vinculado a ese contacto; si ninguno lo está, la corrida falla y te dice cuáles son, para que no se cambie el registro equivocado.',
                    'Si no hay ninguno, eliges: **crearlo** con el nombre, el teléfono y el correo del contacto, o **no hacer nada** (la corrida queda cancelada con el motivo en el historial).',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Whats sólo le manda a la app los avisos que alguna automatización usa: al guardar una, se suman solos, y al pausarla, se quitan. Si un aviso trae sólo el contacto (sin su teléfono), la app se lo pregunta a Whats: para eso la clave necesita el permiso de **ver contactos**. Y si tu número tiene apagado **Recibir mensajes** en Whats, la página **Configurar WhatsApp** te lo avisa.',
            },
            {
                t: 'p',
                md: '¿Ya tenías conectado **WhatsApp (WAS)**, la versión anterior? Sigue funcionando igual. Para usar la versión nueva, conecta **WhatsApp (Whats)** con una clave de tu cuenta de Whats y pasa tus automatizaciones a la nueva con **Reemplazar en automatizaciones**: está explicado en [Las apps dentro de tus automatizaciones](/aprende/integraciones/integraciones-en-automatizaciones).',
            },
            { t: 'h', text: 'Telegram' },
            {
                t: 'steps',
                items: [
                    'En Telegram abre **@BotFather**, escribe `/newbot`, elige un nombre y copia el token que te devuelve.',
                    'Agrega el bot al grupo o canal donde quieres los avisos.',
                    'En la galería toca **Conectar** en **Telegram** y pega el **Token del bot**.',
                    'En **Chat para el mensaje de prueba** escribe el identificador del chat (por ejemplo `-1001234567890`) o el `@nombre` de un canal público, y toca **Enviar prueba**.',
                    'Si el mensaje llegó al grupo, toca **Conectar**. La conexión queda con el nombre del bot («@avisos_cafeaurora_bot»).',
                ],
            },
            {
                t: 'p',
                md: 'La acción **Enviar mensaje de Telegram** pide el **Chat, grupo o canal**, el **Mensaje** y la opción **Enviar sin sonido** (útil para avisos que no son urgentes, como el resumen del día).',
            },
            { t: 'h', text: 'Slack' },
            {
                t: 'p',
                md: 'Slack se conecta con un clic: **Conectar**, eliges tu espacio de Slack y tocas **Permitir**. La acción **Enviar mensaje a Slack** pide el **Canal** (el nombre, como `#ventas`, o su identificador) y el **Mensaje**.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Canales privados',
                md: 'En un canal privado, primero invita la app con `/invite` dentro del canal. Si no está adentro, Slack responde con un error y la corrida de la automatización queda **fallida** con el motivo («la app no está en ese canal»): no se pierde en silencio.',
            },
            { t: 'h', text: 'Microsoft Teams' },
            {
                t: 'p',
                md: 'Teams se conecta con un clic, con la cuenta de trabajo de Microsoft 365 que va a mandar los mensajes: **Conectar**, eliges la cuenta y tocas **Aceptar**. Trae tres acciones:\n- **Enviar mensaje a un canal de Teams**: toca **Elegir canal** y aparecen los equipos y canales de esa cuenta (o pega el vínculo que da Teams en «…» junto al canal → «Obtener vínculo al canal»). Lleva un **Título** opcional y el **Mensaje**.\n- **Enviar mensaje directo en Teams**: un chat uno a uno con una persona de tu organización. En **Para** va su correo de trabajo, o una variable con el correo del responsable del registro.\n- **Enviar mensaje a un chat de Teams**: a un chat de grupo que ya existe; pega el vínculo de cualquier mensaje de ese chat («…» sobre un mensaje → «Copiar vínculo»).\n\nY tres para reuniones: **Crear reunión de Teams**, **Reprogramar** y **Cancelar** (se explican en el artículo «Gmail, Outlook, Google Calendar y Google Sheets»).',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Sólo cuentas de trabajo',
                md: 'Teams sólo tiene esta conexión para cuentas de trabajo o estudiantiles de Microsoft 365, no para outlook.com o hotmail. Los mensajes salen a nombre de la cuenta conectada, que tiene que ser miembro del equipo y del canal: si no lo es, la corrida queda **fallida** con ese motivo.',
            },
            {
                t: 'example',
                title: 'Una distribuidora de alimentos',
                md: '- **WhatsApp (Whats)** para los clientes: cuando una factura vence y sigue pendiente, sale el recordatorio con el link de pago.\n- **Slack** para el equipo comercial: cuando entra una oportunidad de más de $ 20.000.000, se avisa en `#ventas-grandes` con el nombre del cliente y el vendedor.\n- **Telegram** para el dueño: un mensaje **sin sonido** cada mañana con el total vendido ayer.',
            },
            {
                t: 'faq',
                items: [
                    { q: 'El mensaje de prueba de Whats no llegó, ¿qué reviso?', a: 'Que el número de prueba tenga indicativo de país, que la cuenta elegida esté conectada en tu panel de Whats y que la clave tenga permiso para enviar. Si Whats responde con un error, el cuadro lo muestra tal cual.' },
                    { q: '¿Puedo mandar a un grupo de WhatsApp?', a: 'La acción manda a un número. Para avisos internos a un grupo, Telegram o Slack son más cómodos.' },
                    { q: '¿Cuántos mensajes puedo mandar?', a: 'La app no pone un tope propio a los mensajes: el límite lo pone cada servicio (tu plan de Whats, las reglas de Telegram o de Slack).' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                    { label: 'WhatsApp oficial vs. Whats', article: 'wab-cual-elegir' },
                    { label: 'Usar las apps en automatizaciones', article: 'integraciones-en-automatizaciones' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-google-microsoft',
        route: '/settings?s=conectores',
        related: ['integraciones-que-son', 'integraciones-almacenamiento', 'integraciones-en-automatizaciones'],
        blocks: [
            {
                t: 'p',
                md: 'Gmail, Outlook, Google Calendar y Google Sheets no piden claves: se conectan **autorizando con tu cuenta**, igual que cuando entras a otra app con «Iniciar sesión con Google». La app sólo recibe el permiso para lo que necesita (mandar correos, crear eventos, escribir en planillas) y la autorización **se renueva sola**.',
            },
            { t: 'anim', key: 'integ-oauth', caption: 'Conectar Gmail: tocas Conectar, eliges tu cuenta y das permiso, y vuelves con la app conectada.' },
            { t: 'h', text: 'Autorizar con tu cuenta' },
            {
                t: 'steps',
                items: [
                    'En **Ajustes → Integraciones**, toca **Conectar** en la app.',
                    'Se abre la pantalla de Google o de Microsoft. Elige la cuenta de la empresa (por ejemplo `ventas@tuempresa.com`) y toca **Permitir**.',
                    'Vuelves a la app con el aviso verde y la app en **Conectadas**, con la cuenta al lado.',
                    'Si algún día la autorización se vence o alguien la quita desde la cuenta de Google o Microsoft, la fila dice **Hay que volver a conectarla**: toca **Reconectar**.',
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Usa una cuenta de la empresa',
                md: 'Conecta un buzón compartido (ventas@, facturacion@) y no tu cuenta personal: si la persona se va de la empresa, la conexión sigue funcionando.',
            },
            { t: 'h', text: 'Si Microsoft pide «la aprobación del administrador»' },
            {
                t: 'p',
                md: 'Muchas empresas con Microsoft 365 no dejan que cada persona apruebe apps por su cuenta. Entonces, al conectar **Outlook** o **Microsoft Teams**, Microsoft muestra **«Se necesita la aprobación del administrador»** y no deja seguir. No es un error de la app: un administrador de Microsoft 365 de tu empresa tiene que aprobarla **una sola vez para toda la organización**.',
            },
            { t: 'anim', key: 'ms-admin-consent', caption: 'Microsoft pide un administrador: creas el enlace, se lo mandas a TI, lo aprueba y vuelves a conectar.' },
            {
                t: 'steps',
                items: [
                    'En **Ajustes → Integraciones**, en la tarjeta de **Microsoft Teams** u **Outlook**, toca **¿Tu empresa pide aprobación del administrador?** (si volviste de Microsoft con el error, el aviso trae el botón **Crear el enlace para mi administrador**). Para el calendario de la agenda está en **Ajustes → Cuenta → Mi calendario**.',
                    'Toca **Crear el enlace para mi administrador** y luego **Copiar mensaje para tu administrador**: queda copiado un mensaje listo con el enlace, para pegarlo en un correo o en un chat.',
                    'Tu administrador abre el enlace en su navegador, entra con su cuenta de Microsoft 365 y toca **Aceptar**. No necesita una cuenta en la app: al terminar ve una página que confirma que quedó aprobada.',
                    'La ventana de la app se entera sola y muestra **Tu administrador ya aprobó**. Toca **Conectar** y entra con tu cuenta, como siempre.',
                ],
            },
            {
                t: 'settings',
                title: 'Lo que conviene saber',
                rows: [
                    { name: 'Quién puede aprobar', what: 'Una cuenta con rol de **administrador global**, **administrador de aplicaciones** o **administrador de aplicaciones en la nube** de Microsoft 365. Si lo abre otra cuenta, Microsoft no lo registra y la ventana muestra el motivo.' },
                    { name: 'Qué aprueba', what: 'Sólo los permisos de esa app (la ventana los lista en palabras). Cada persona sigue conectando su propia cuenta: la app usa esos permisos sólo con la cuenta de quien conecta.' },
                    { name: 'Teams y Outlook van por separado', what: 'Tienen permisos distintos: si usan las dos, el administrador aprueba cada una con su enlace.' },
                    { name: 'Cuánto dura el enlace', what: '14 días. Si vence, crea uno nuevo desde la misma ventana.' },
                ],
            },
            { t: 'h', text: 'Si Google dice «Acceso bloqueado»' },
            {
                t: 'p',
                md: 'En **Google Workspace** el administrador puede no dejar que la gente use apps de terceros sin revisarlas. Entonces, al conectar **Gmail**, **Google Calendar**, **Google Sheets** o **Google Drive**, Google muestra **«Acceso bloqueado»** o **«Error 400: admin_policy_enforced»** en su pantalla y no vuelve a la app. Google no tiene un enlace de aprobación como Microsoft: el administrador marca la app como **«De confianza»** en su consola, una sola vez para toda la organización.',
            },
            { t: 'anim', key: 'google-workspace-admin', caption: 'Google bloquea la app: copias el mensaje con el ID de cliente, tu administrador la marca de confianza y vuelves a conectar.' },
            {
                t: 'steps',
                items: [
                    'En **Ajustes → Integraciones**, en la tarjeta de la app de Google, toca **¿Tu empresa usa Google Workspace y bloquea la app?** Para el calendario de la agenda está en **Ajustes → Cuenta → Mi calendario**.',
                    'Toca **Copiar mensaje para tu administrador**: queda copiado un mensaje listo con los pasos y el **ID de cliente** de la app, para pegarlo en un correo o en un chat.',
                    'Tu administrador entra a **admin.google.com → Seguridad → Acceso y control de datos → Controles de API**, toca **Configurar app nueva**, busca la app por ese ID de cliente y la marca como **De confianza**.',
                    'Puede tardar unos minutos. Después vuelve a tocar **Conectar** y entra con tu cuenta, como siempre.',
                ],
            },
            {
                t: 'settings',
                title: 'Lo que conviene saber',
                rows: [
                    { name: 'Quién puede hacerlo', what: 'Un administrador de Google Workspace de tu empresa (el que entra a admin.google.com). Una cuenta personal de Gmail no tiene administrador: si ves el bloqueo con una de esas, el motivo es otro.' },
                    { name: 'Si dice «no completó la verificación de Google»', what: 'Eso no lo arregla tu empresa: es la app de la plataforma, que todavía está en revisión con Google. Avísale a quien administra la plataforma.' },
                    { name: 'Las casillas de permisos', what: 'En la pantalla de Google cada permiso es una casilla. **Déjalas todas marcadas**: si destildas una (por ejemplo, la de los eventos del calendario), la app te avisa al volver y no deja la conexión a medias.' },
                ],
            },
            { t: 'h', text: 'Gmail y Outlook: correos desde tu dirección' },
            {
                t: 'settings',
                title: 'Acciones «Enviar correo con Gmail» y «Enviar correo con Outlook»',
                rows: [
                    { name: 'Para', what: 'Uno o varios correos separados por coma. Acepta variables, como `{{email}}`.' },
                    { name: 'Asunto', what: 'El asunto del correo. Acepta variables: «Tu factura {{numero}}».' },
                    { name: 'Mensaje', what: 'El cuerpo del correo.' },
                    { name: 'Cc y Cco', what: 'Copia y copia oculta.', tip: 'Pon a tu contador en Cco para que reciba copia de cada factura enviada.' },
                    { name: 'El mensaje es HTML', what: 'Si está en **Sí**, el mensaje se interpreta como HTML (con formato). Los valores del registro se escapan: nadie puede meter enlaces falsos desde un formulario.' },
                ],
            },
            {
                t: 'p',
                md: 'El correo sale **desde tu dirección** y queda en tus **Enviados**, como si lo hubieras mandado a mano. La misma conexión de Gmail u Outlook también puede ser **el correo de toda la empresa** (los avisos, los enlaces del portal): eso se elige en **Ajustes → Correo**.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Los límites del proveedor',
                md: 'Google y Microsoft limitan cuántos correos manda una cuenta por día (una cuenta personal de Gmail unos 500; Google Workspace unos 2.000). No es una herramienta de campañas masivas: si pasas el límite, el proveedor bloquea el envío hasta 24 horas.',
            },
            { t: 'h', text: 'Google Calendar y Outlook: eventos desde tus fechas' },
            {
                t: 'settings',
                title: 'Acciones «Crear evento en Google Calendar» y «Crear evento en Outlook»',
                rows: [
                    { name: 'Calendario', what: 'Sólo en Google Calendar. Vacío = tu calendario principal; para otro, su identificador (está en la configuración del calendario).' },
                    { name: 'Título', what: 'El nombre del evento: «Visita · {{cliente}}».' },
                    { name: 'Inicio', what: 'AAAA-MM-DD o una variable como `{{fecha}}`. Si el campo trae hora, el evento se crea a esa hora.' },
                    { name: 'Hora de inicio', what: 'HH:MM en 24 horas. Vacío = evento de todo el día.' },
                    { name: 'Fin', what: 'Opcional: la hora en que termina (HH:MM) o una fecha y hora completa, como un campo «Fin de la demo». Si lo completas, manda sobre la duración.' },
                    { name: 'Duración (minutos)', what: 'Cuánto dura cuando no hay **Fin**. Por defecto, 60.' },
                    { name: 'Zona horaria', what: 'En qué hora están la fecha y la hora (Bogotá, Ciudad de México, Santiago…).', tip: 'Si tu campo es «Fecha y hora», la hora ya viaja exacta y la zona sólo importa para fechas sin hora.' },
                    { name: 'Descripción', what: 'El detalle del evento.' },
                    { name: 'Lugar', what: 'Opcional: la dirección o la sala («Oficina principal, sala 2»).' },
                    { name: 'Invitados', what: 'Correos separados por coma o por punto y coma. Reciben la invitación del calendario.' },
                    { name: 'Invitados opcionales', what: 'Igual que Invitados, pero la invitación les llega como opcional (por ejemplo, gerencia).' },
                    { name: 'Agregar reunión de Teams', what: 'Sólo en Outlook. El evento lleva el enlace para unirse por Teams y les llega a los invitados. Necesita una cuenta de trabajo o estudiantil de Microsoft 365.' },
                    { name: 'Agregar videollamada de Google Meet', what: 'Sólo en Google Calendar. El evento lleva el enlace de Meet y les llega a los invitados. Para una reunión, usa directamente **Crear reunión de Google Meet**, que ya lo trae encendido.' },
                ],
            },
            { t: 'h', text: 'Reuniones: crear, guardar el enlace, reprogramar y cancelar' },
            { t: 'anim', key: 'reunion-teams', caption: 'El vendedor pone la fecha de la demo: se crea la reunión de Teams con los invitados, el enlace y el id quedan en el registro y el enlace sale por WhatsApp.' },
            {
                t: 'p',
                md: 'Las tres apps de calendario traen el ciclo completo de una reunión: **Microsoft Teams** (**Crear reunión de Teams**), **Google Calendar** (**Crear reunión de Google Meet**, o **Crear evento en Google Calendar** si no hace falta videollamada) y **Outlook** (**Crear evento en Outlook**, con la opción de reunión de Teams). Las tres suman **Reprogramar** y **Cancelar** el evento con su id. El evento se crea en el calendario de la cuenta conectada y la invitación les llega a los invitados.\n\nCon **Google Meet**, Google crea la sala un instante después del evento: la app espera a que esté lista, así `{{reunion.enlace}}` llega completo al paso siguiente. Si Google no puede crearla (por ejemplo, porque tu empresa tiene Meet apagado para esa cuenta), el evento se crea igual y el historial de la automatización lo dice.',
            },
            {
                t: 'steps',
                items: [
                    '**Crea los campos.** En la lista, un campo de fecha y hora para la reunión («Fecha de la demo») y dos de texto para guardar lo que devuelve: **Enlace de la reunión** e **Id del evento**. También puedes crearlos desde la misma acción, con **+ Crear el campo**.',
                    '**Arma la automatización.** Disparador **Cuando se actualiza un registro** con «Fecha de la demo» en los campos que cambian. Agrega una condición **si/sino**: si «Id del evento» está vacío, **Crear reunión de Teams**; si no, **Reprogramar**.',
                    '**Guarda el enlace y el id.** En la acción de crear, en **Guardar en el registro**, elige «Enlace de la reunión» e «Id del evento». Así otra automatización puede reprogramar o cancelar después.',
                    '**Avisa al cliente.** En el paso siguiente, por ejemplo **Enviar mensaje de WhatsApp**, usa `{{reunion.enlace}}` en el mensaje.',
                    '**Cancela cuando haga falta.** Una automatización para cuando el estado pasa a «No asiste» con **Cancelar una reunión de Teams**: en **Id del evento** va `{{id_del_evento}}`, el mensaje opcional les llega a los invitados y los dos campos se vacían.',
                ],
            },
            {
                t: 'settings',
                title: 'Lo que deja una reunión creada',
                rows: [
                    { name: '{{reunion.enlace}}', what: 'El enlace para unirse (Teams o Meet). Vacío si el evento no lleva videollamada.' },
                    { name: '{{reunion.id}}', what: 'El id del evento en el calendario. Es lo que piden **Reprogramar** y **Cancelar**.' },
                    { name: '{{reunion.web}}', what: 'El enlace para abrir el evento en Outlook o en Google Calendar.' },
                    { name: 'Guardar en el registro', what: 'Los mismos datos, escritos en los campos que elijas. Guardarlos no dispara otras automatizaciones de cambio, así no se arma un bucle.' },
                    { name: 'Reprogramar', what: 'Sólo cambia lo que completes: lo que dejes vacío queda como estaba. Si cambias el inicio sin poner fin, la reunión conserva lo que duraba.', tip: 'Los invitados reciben la invitación actualizada.' },
                    { name: 'Cancelar', what: 'Borra el evento y les avisa a los invitados (en Teams y Outlook, con tu mensaje). Si el evento ya no existía, la corrida termina bien igual.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: '«Probar ahora» no invita a nadie',
                md: 'Al probar **Crear**, la reunión se crea **sin invitados** y se borra enseguida: ves que funciona (y el enlace de Teams o Meet que se generó) sin que a nadie le llegue nada. Al probar **Reprogramar** o **Cancelar**, la prueba sólo muestra lo que se enviaría: no toca reuniones reales.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Teams conectado antes de esta versión',
                md: 'Una conexión de Teams de antes sólo tiene permiso para mensajes. Toca **Reconectar** en **Ajustes → Integraciones** y acepta el permiso del calendario; los mensajes siguen funcionando mientras tanto. Si tu empresa pide la aprobación del administrador, la ventana de aprobación te avisa que hace falta aprobar un permiso nuevo.',
            },
            {
                t: 'example',
                title: 'Una empresa de software que agenda demos',
                md: 'Cuando el vendedor pone la **Fecha de la demo** en la oportunidad, la reunión de Teams se crea en su calendario, invita al cliente y, como opcional, a gerencia, guarda el enlace y el id, y el cliente recibe por WhatsApp «Tu demo es el jueves a las 10:00, únete aquí: {{reunion.enlace}}». Si el vendedor mueve la fecha, la misma automatización la reprograma; si el estado pasa a «No asiste», otra la cancela.',
            },
            { t: 'h', text: 'Google Sheets: una fila por cada cosa que pase' },
            {
                t: 'p',
                md: 'La acción **Agregar fila en Google Sheets** suma una fila al final de una planilla. Pide la **Hoja de cálculo** (pegas el enlace de la planilla), la **Pestaña** (vacío = la primera) y los **Valores de la fila**: uno por renglón, en el orden de las columnas A, B, C…\n\nUn valor que empieza con `=`, `+` o `@` se escribe como texto, nunca como fórmula: un dato de un cliente no puede meterle cálculos a tu planilla (y un teléfono no pierde su `+`).',
            },
            { t: 'h', text: 'Google Sheets: una lista y una pestaña siempre iguales' },
            {
                t: 'p',
                md: 'Además de sumar filas, una pestaña de tu planilla se puede **sincronizar** con una lista: lo que cambia en un lado llega al otro. En la fila de Google Sheets, en **Ajustes → Integraciones**, toca **Sincronizar con una lista**.',
            },
            { t: 'anim', key: 'ie-importar', caption: 'Cada columna de la hoja va a un campo de la lista: uno que ya existe, uno nuevo con el tipo sugerido o ninguno.' },
            {
                t: 'steps',
                items: [
                    'Toca **Nueva sincronización**, pega el **enlace de la planilla** y toca **Abrir**. Aparecen sus pestañas, sus columnas y las primeras filas.',
                    'Elige la **pestaña**, la **fila de los títulos** (casi siempre la 1) y la **lista**.',
                    'Elige **cómo se emparejan** las filas con los registros: una columna **«ID»** que escribe la app (lo más seguro: no la borres ni la edites) o una columna que no se repite, como un email o un NIT (conviene que el campo esté marcado **Sin repetidos**).',
                    'En **Qué columna va a qué campo**, cada columna va a un campo que ya existe, a uno nuevo (con el tipo que sugieren sus valores) o a ninguno. Si la app escribe en la hoja, puedes llevar también campos de la lista que la hoja no tiene: la app agrega su columna al final.',
                    'Elige **en qué sentido**, qué pasa cuando se borra una fila o un registro y **cada cuánto**, y toca **Guardar**. La primera sincronización corre enseguida.',
                ],
            },
            {
                t: 'settings',
                title: 'Lo que se elige al sincronizar',
                rows: [
                    { name: 'En los dos sentidos', what: 'Lo que cambia en la hoja llega a la lista y lo que cambia en la lista llega a la hoja. Si la misma celda cambió en los dos lados desde la última vez, gana la app y queda anotado en **Ver conflictos**.' },
                    { name: 'De la hoja a la app', what: 'La hoja manda: la lista se pone igual a la hoja. Nada se escribe en la hoja.' },
                    { name: 'De la app a la hoja', what: 'La lista manda: la hoja queda como una copia que se mantiene sola. Sirve también para listas de una tienda o un sitio.' },
                    { name: 'Si se borra una fila de la hoja', what: '**No tocar el registro** o **Mandar el registro a la papelera** (se recupera desde la papelera de la app).' },
                    { name: 'Si se borra un registro de la lista', what: '**Dejar la fila** o **Borrar la fila de la hoja**.' },
                    { name: 'Cada cuánto', what: 'Cada cuánto se trae lo que cambió en la hoja (de 5 minutos a una vez por día). Lo que cambias en la lista llega a la hoja a los pocos segundos.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Qué pasa en cada sincronización',
                md: '- La **primera** no dispara automatizaciones (para no mandar cientos de correos de golpe); las siguientes sí, con el valor anterior y el nuevo, y quedan en la actividad del registro.\n- Una celda que el campo no acepta (un texto en un campo de número) queda vacía en un registro nuevo, o deja el valor que tenía la app, y aparece en **Ver filas con error**.\n- En la hoja se escriben sólo las celdas que cambiaron, siempre como valores: un dato que empieza con `=` nunca se vuelve una fórmula.\n- Sólo viajan los campos que ve quien arma la sincronización. Los calculados, los archivos y las relaciones no se sincronizan.\n- Si Google deja de dar acceso (la autorización venció o la planilla ya no está compartida), aparece en **Problemas** y se cierra solo cuando se arregla.',
            },
            {
                t: 'example',
                title: 'Una distribuidora',
                md: 'El equipo de ventas carga los pedidos en la lista **Pedidos**; la gerente prefiere su planilla **Pedidos 2026**. Con una sincronización en los dos sentidos, cada pedido nuevo aparece en la planilla con su número en la columna «ID», y cuando la gerente corrige un precio en la planilla, la lista se actualiza y la automatización «Precio cambiado» le avisa al vendedor con el valor anterior y el nuevo.',
            },
            {
                t: 'example',
                title: 'Una inmobiliaria',
                md: 'Cuando una visita pasa a **Agendada**, la automatización crea el evento en el **Google Calendar** del asesor con la dirección del inmueble en la descripción e invita al cliente. Cuando un arriendo se firma, agrega una fila en la planilla **Contratos 2026** que lleva el contador: fecha, inquilino, canon y comisión.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿La app puede leer mis correos o mi calendario?', a: 'No lee tu bandeja de entrada ni tus otros archivos. En el calendario trabaja con los eventos que crea: los reprograma o los cancela con su id. Para ver tu disponibilidad en la agenda de citas, conecta tu calendario en **Ajustes → Cuenta → Mi calendario**.' },
                    { q: '¿Necesito el permiso de reuniones en línea (OnlineMeetings)?', a: 'No. La reunión de Teams se crea como parte del evento del calendario, con el permiso del calendario.' },
                    { q: '¿Qué pasa si cambio la contraseña de mi cuenta de Google?', a: 'Google puede cortar las autorizaciones. Si pasa, la fila dice **Hay que volver a conectarla** y te llega un aviso en **Problemas**: toca **Reconectar**.' },
                    { q: '¿Puedo conectar la planilla de otra persona?', a: 'Sí, si la cuenta que conectaste tiene permiso para editarla. La planilla se comparte desde Google Sheets como siempre.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                    { label: 'El correo de la empresa', to: '/settings?s=correo' },
                    { label: 'Usar las apps en automatizaciones', article: 'integraciones-en-automatizaciones' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-almacenamiento',
        route: '/settings?s=almacenamiento',
        related: ['integraciones-que-son', 'integraciones-google-microsoft'],
        blocks: [
            {
                t: 'p',
                md: 'Por defecto, los archivos que subes (fotos, contratos, adjuntos de tickets) y los PDF que la app guarda ocupan el **espacio de tu plan** en el servidor de la plataforma. Si manejas mucho volumen, puedes guardarlos en **tu propio almacenamiento**: tu **Google Drive** o un **bucket compatible con S3** (Amazon S3, Backblaze, Cloudflare R2, Wasabi, DigitalOcean Spaces, MinIO). Ahí no cuentan para el plan: lo cobra tu proveedor.',
            },
            { t: 'anim', key: 'integ-storage', caption: 'Con tu Drive elegido, los archivos van a la carpeta de la empresa y la barra del plan no se mueve.' },
            { t: 'h', text: 'Paso 1: conectar el almacenamiento' },
            {
                t: 'p',
                md: '**Google Drive** se conecta con **Conectar** y la cuenta de Google de la empresa. La app pide un permiso mínimo: sólo ve los archivos que ella misma crea, dentro de una carpeta propia en tu Drive. El resto de tu Drive queda fuera de su alcance.\n\n**Almacenamiento S3** se conecta con una clave:',
            },
            {
                t: 'settings',
                title: 'Los datos de «Almacenamiento S3»',
                rows: [
                    { name: 'Dirección del servicio', what: 'Vacío = Amazon S3. Para otros: Backblaze `https://s3.<región>.backblazeb2.com`, Cloudflare R2 `https://<cuenta>.r2.cloudflarestorage.com`, Wasabi `https://s3.<región>.wasabisys.com`, DigitalOcean `https://<región>.digitaloceanspaces.com`.' },
                    { name: 'Región', what: 'La del bucket (us-east-1, eu-central-1…). En Cloudflare R2, «auto».' },
                    { name: 'Bucket', what: 'El nombre del bucket. Créalo **privado**: los archivos se entregan con enlaces temporales.' },
                    { name: 'ID de la clave de acceso y Clave secreta', what: 'Una clave que pueda leer, escribir y borrar en ese bucket. En Backblaze se llaman keyID y applicationKey.' },
                    { name: 'Carpeta dentro del bucket', what: 'Opcional: los archivos se guardan bajo esa carpeta (por ejemplo `empresa/`).' },
                    { name: 'Estilo de ruta', what: 'Enciéndelo sólo para MinIO o servidores propios. Amazon, Backblaze, R2 y Wasabi funcionan apagado.' },
                ],
            },
            {
                t: 'p',
                md: 'Al conectar, la app **sube, lee y borra un archivo chiquito** de prueba. Si algo falla (bucket inexistente, clave sin permiso), no se guarda y te dice por qué.',
            },
            { t: 'h', text: 'Paso 2: elegirlo en Ajustes → Almacenamiento' },
            {
                t: 'steps',
                items: [
                    'Ve a **Ajustes → Almacenamiento**. Ahí ves cuánto ocupa cada lugar y cuál está en uso.',
                    'En **Elige dónde guardar los archivos**, elige tu Google Drive o tu bucket. Antes de aceptarlo, la app vuelve a probar subir, leer y borrar.',
                    'Confirma **Usar este almacenamiento**. Lo que se suba desde ahora va ahí.',
                    'Lo que ya tenías sigue donde estaba y se sigue viendo. Si quieres, usa el botón para **mover** esos archivos: se mudan por tandas, con avance, y los que no se pueden mover quedan donde estaban y se listan.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Cada archivo recuerda dónde quedó',
                md: 'Puedes cambiar de almacenamiento cuando quieras: los archivos viejos no se rompen, porque cada uno sabe en qué lugar está guardado. Para volver al servidor de la plataforma, elige esa opción: lo nuevo vuelve a contar para el plan.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Nada cae en silencio',
                md: 'Si tu bucket o tu Drive no responde, la subida **falla** con el motivo en vez de guardarse en otro lado. Y una conexión de almacenamiento que está en uso o que tiene archivos no se puede desconectar ni cambiar de bucket: primero mueve los archivos.',
            },
            {
                t: 'example',
                title: 'Una constructora',
                md: 'Cada obra sube decenas de fotos diarias y planos pesados. Con un bucket de Backblaze, pagan centavos por gigabyte, el plan deja de llenarse y las fotos se siguen viendo en la ficha de cada obra como siempre.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Los archivos de Drive se ven en la app?', a: 'Sí, igual que antes: en la tabla, la ficha y el portal. Se descargan pasando por la app con la autorización de tu cuenta.' },
                    { q: '¿Puedo borrar los archivos desde mi Drive?', a: 'Si los borras allá, la app ya no los encuentra. Bórralos desde la app (en el campo o en el registro).' },
                    { q: '¿Borrar la empresa borra mi bucket?', a: 'No. La app nunca toca tu bucket ni tu Drive más allá de los archivos que ella guardó.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Almacenamiento', to: '/settings?s=almacenamiento' },
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-otras-apps',
        route: '/settings?s=conectores',
        related: ['tienda-conectar', 'wab-conectar', 'sql-conectar', 'integraciones-que-son'],
        blocks: [
            {
                t: 'p',
                md: 'Cinco apps de la galería hacen más que una acción en una automatización: traen datos, mantienen listas al día o reciben avisos de pago. Se conectan igual que las demás (con **Conectar** y su clave), pero después tienen su propia pantalla, a la que entras con el botón que aparece en su fila de **Conectadas**.',
            },
            { t: 'anim', key: 'integ-hero', caption: 'Cada app conectada queda disponible para tus listas y automatizaciones.' },
            { t: 'h', text: 'WooCommerce: tu tienda en línea' },
            {
                t: 'p',
                md: 'Pegas la **Dirección de la tienda** (con HTTPS), la **Clave del cliente** (ck_…) y la **Clave secreta** (cs_…) que generas en WordPress → WooCommerce → Ajustes → Avanzado → API REST. Después, **Sincronizar tienda** trae clientes, productos con sus variaciones y pedidos a tres listas que se mantienen al día solas, con tableros de ventas e inventario. Todo está en el módulo [Tiendas WooCommerce](/aprende/tiendas-woocommerce/tienda-conectar).',
            },
            { t: 'h', text: 'Mercado Pago y Wompi: cobrar y enterarte cuando te pagan' },
            {
                t: 'p',
                md: 'Con el **Access Token** de Mercado Pago, o las llaves de Wompi (**Llave pública**, **Llave privada** y **Secreto de eventos**), puedes crear links de pago desde un registro o una automatización, y la lista se actualiza sola cuando el cliente paga. El dinero va a **tu** cuenta. La pantalla **Cobros** de cada conexión tiene la dirección de eventos para Wompi y el resumen de lo cobrado.',
            },
            { t: 'h', text: 'SQL Server y Azure SQL: datos de tu sistema contable o ERP' },
            {
                t: 'p',
                md: 'Con el **Servidor**, la **Base de datos**, un **Usuario** de solo lectura y su **Contraseña**, la app trae el resultado de una consulta a una lista cada cierto tiempo, actualizando por una columna clave (el NIT, el número de factura) en vez de duplicar. Se arma en **Sincronizaciones**. Todo está en el módulo [Bases de datos SQL](/aprende/bases-de-datos-sql/sql-que-es).',
            },
            { t: 'h', text: 'WhatsApp Business (oficial)' },
            {
                t: 'p',
                md: 'La API oficial de Meta: plantillas aprobadas, los mensajes que te escriben tus clientes y el estado de cada envío (entregado, leído). Pide un token permanente, los identificadores del número y de la cuenta y la clave secreta de la app de Meta. Después, **Configurar WhatsApp** muestra la dirección de avisos y las plantillas. Todo está en el módulo [WhatsApp Business oficial](/aprende/whatsapp-business/wab-conectar).',
            },
            {
                t: 'cards',
                items: [
                    { icon: 'Store', title: 'WooCommerce', md: 'Botón **Sincronizar tienda**: listas de clientes, productos y pedidos al día.', tone: 'violet' },
                    { icon: 'Wallet', title: 'Mercado Pago y Wompi', md: 'Botón **Cobros**: links de pago y el estado de cada cobro.', tone: 'blue' },
                    { icon: 'Database', title: 'SQL Server', md: 'Botón **Sincronizaciones**: tu ERP o contabilidad en una lista.', tone: 'rose' },
                    { icon: 'MessageCircle', title: 'WhatsApp oficial', md: 'Botón **Configurar WhatsApp**: avisos de Meta, contactos y plantillas.', tone: 'mint' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                md: 'Estas conexiones **comprueban los datos antes de guardar**: si la tienda no responde, la base de datos rechaza el usuario o Meta no reconoce el token, no se guardan y el mensaje dice qué revisar.',
            },
            {
                t: 'example',
                title: 'Una tienda de ropa deportiva',
                md: 'Conectan WooCommerce (pedidos e inventario), Mercado Pago (para los pedidos por WhatsApp que se pagan con link) y WhatsApp oficial (para avisar «tu pedido salió» con una plantilla aprobada). Las tres viven en **Ajustes → Integraciones** y se combinan en las automatizaciones.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Necesito ser técnico para estas?', a: 'Para WooCommerce, Mercado Pago y Wompi no: copias y pegas claves siguiendo los pasos del cuadro. SQL Server y WhatsApp oficial piden algo de ayuda de quien administra tu base de datos o tu cuenta de Meta.' },
                    { q: 'Si desconecto la tienda o la base, ¿pierdo lo que se trajo?', a: 'No. Dejan de actualizarse, pero las listas y sus registros se quedan en tu espacio de trabajo.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                    { label: 'Tiendas WooCommerce', article: 'tienda-conectar' },
                    { label: 'Bases de datos SQL', article: 'sql-que-es' },
                    { label: 'WhatsApp Business oficial', article: 'wab-cual-elegir' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-en-automatizaciones',
        route: '/settings?s=conectores',
        related: ['integraciones-que-son', 'integraciones-mensajeria', 'integraciones-webhooks'],
        blocks: [
            {
                t: 'p',
                md: 'Una app conectada no hace nada sola: la usa una **automatización**. Cada app trae **acciones ya armadas** («Enviar mensaje de WhatsApp», «Crear evento en Google Calendar», «Agregar fila en Google Sheets») que aparecen en el menú de acciones con su logo. Tú sólo llenas los datos, casi siempre con variables del registro.',
            },
            { t: 'anim', key: 'automation-whatsapp', caption: 'Una factura vence, sigue pendiente, y sale un WhatsApp al cliente con el link de pago.' },
            { t: 'h', text: 'Agregar una acción de una app' },
            {
                t: 'steps',
                items: [
                    'Abre la lista y entra a sus **Automatizaciones**; crea una o abre una existente.',
                    'Toca **Agregar un paso** (o el **+** de una conexión).',
                    'Baja hasta **Apps conectadas**: cada acción tiene el logo de su app y, si conectaste dos cuentas de la misma app, el nombre de la conexión al lado.',
                    'Elige la acción. Se abre un formulario con sus datos: los marcados con asterisco son obligatorios.',
                    'Llena cada dato con texto fijo o con **variables** del registro (`{{telefono}}`, `{{nombre}}`, `{{total}}`) usando el botón de variables.',
                    'Toca **Probar ahora**: la acción corre con un registro real de la lista y ves qué se envió y qué respondió el servicio, con las claves tapadas.',
                    'Guarda la automatización.',
                ],
            },
            { t: 'demo', key: 'integ-acciones-apps', caption: 'Las acciones de tus apps aparecen al final del menú de pasos.', fallback: 'integ-connect-once' },
            {
                t: 'callout',
                tone: 'tip',
                title: '¿Te falta una app?',
                md: 'Al final del menú está **Conectar otra app**: abre la galería en otra pestaña para que no pierdas lo que estabas armando. Cuando vuelvas, la app ya aparece en el menú.',
            },
            { t: 'h', text: 'Variables útiles' },
            {
                t: 'settings',
                rows: [
                    { name: '{{campo}}', what: 'El valor de un campo del registro, como se ve en la ficha (montos con separadores de miles, fechas en el formato de tu empresa).' },
                    { name: '{{campo|label}}', what: 'La etiqueta de una opción en vez de su valor interno: «Pendiente de pago» en vez de «pendiente».', tip: 'Úsalo en mensajes para personas; el valor interno, para otros sistemas.' },
                    { name: '{{before.campo}}', what: 'El valor que tenía el campo antes del cambio (en los disparadores de cambio).' },
                    { name: '{{pdf.link}}', what: 'El enlace del PDF que generó un paso anterior «Generar un PDF».', tip: 'Ideal para «Enviar archivo por WhatsApp».' },
                    { name: '{{fecha|larga}}, {{total|pesos}}', what: 'Una fecha en palabras («8 de octubre de 2026») o un monto en letras («un millón doscientos mil pesos»).' },
                ],
            },
            { t: 'h', text: 'Cambiar de conexión en tus automatizaciones' },
            {
                t: 'p',
                md: 'Si cambias de número de WhatsApp, pasas de **WhatsApp (WAS)** a **WhatsApp (Whats)** o conectaste otra cuenta de la misma app, no hace falta abrir cada automatización: la app las cambia todas de una vez, con su número y su mensaje.',
            },
            {
                t: 'steps',
                items: [
                    'Conecta primero la app nueva en **Ajustes → Integraciones**.',
                    'En su fila toca **Reemplazar en automatizaciones**. (En la fila de la conexión vieja el botón dice **Pasar a otra conexión** y te deja elegir a cuál).',
                    'Aparece lo que se puede pasar, agrupado: cada conexión que usan tus automatizaciones y, si mandabas WhatsApp con una llamada directa a la API de WAS, **Llamadas directas a la API de WAS**, separadas por cuenta.',
                    'Marca lo que quieres pasar. **Ver en qué automatizaciones** muestra cuáles son, con un enlace para abrir cada una.',
                    'Toca **Reemplazar N acciones**. Las acciones quedan apuntando a la conexión nueva, con los mismos datos.',
                ],
            },
            {
                t: 'settings',
                title: 'Lo que conviene saber',
                rows: [
                    { name: 'Dónde busca', what: 'En todas las automatizaciones de la empresa, también dentro de las ramas «Si / Si no» y de «Repetir por cada vinculado».' },
                    { name: 'Qué conserva', what: 'Para quién es, el mensaje, el archivo y la condición de cada acción. La automatización sigue activa o pausada como estaba.' },
                    { name: 'Las que no se pueden pasar solas', what: 'Una llamada directa cuyo resultado lee un paso siguiente, o con el cuerpo escrito a mano, aparece en la lista con el motivo: cámbiala desde el editor.' },
                    { name: 'Volver atrás', what: 'Cada automatización guarda la versión anterior en su **Historial de versiones**.' },
                    { name: 'Las que están esperando', what: 'Una corrida en un paso «Esperar» sigue igual: cuando retome, usa la conexión nueva.' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Cambiar una sola acción',
                md: 'Si sólo quieres cambiar una, ábrela en el editor, toca el tipo de paso que aparece arriba de su nombre y elige la otra acción: el número, el mensaje y la condición se quedan donde estaban.',
            },
            { t: 'h', text: 'Cuando una conexión falla' },
            {
                t: 'p',
                md: 'Una conexión puede dejar de funcionar: la autorización de Google venció, alguien quitó el permiso desde la cuenta de Slack, cambiaste la clave en el otro servicio o la clave guardada ya no se puede leer. La app **no manda nada sin credencial** ni falla en silencio:\n- La corrida de la automatización queda **fallida**, con el motivo («la conexión ya no existe», «la app no está en ese canal»), en su **Historial**.\n- Se abre un **problema** en **Ajustes → Problemas** y aparece la pastilla roja «N problemas» arriba: le llega un aviso al administrador y a quien creó la automatización.\n- La fila de la app en **Integraciones** dice **Hay que volver a conectarla**.\n\nArréglala con **Reconectar** o **Actualizar clave**. El problema se cierra solo cuando la acción vuelve a funcionar, o lo cierras tú con **Ya lo arreglé**.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Algunos servicios responden «bien» con un error adentro',
                md: 'Slack, Telegram y WhatsApp a veces contestan «OK» pero con un error en el mensaje. La app revisa la respuesta: si dice error, la corrida queda **fallida** con ese motivo, no como «enviada».',
            },
            {
                t: 'example',
                title: 'Una academia de idiomas',
                md: 'Cuando un estudiante se inscribe (formulario de la web), la automatización: 1) crea el evento de la clase de nivelación en el **Google Calendar** del profesor; 2) le manda un **WhatsApp** de bienvenida con el horario; 3) suma una fila en la planilla **Inscripciones 2026** de **Google Sheets** que usa la directora para sus reportes.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿«Probar ahora» manda de verdad el mensaje?', a: 'Sí: la prueba es real, con los datos del último registro de la lista que puedes ver. Usa tu propio número o un canal de pruebas mientras armas la automatización.' },
                    { q: '¿Puedo usar dos apps en la misma automatización?', a: 'Sí, todas las que quieras, una acción detrás de otra, incluso con condiciones por acción o ramas «Si / Si no».' },
                    { q: '¿Puedo pasar mis automatizaciones de WhatsApp (WAS) a WhatsApp (Whats)?', a: 'Sí: conecta WhatsApp (Whats) y toca **Reemplazar en automatizaciones** en su fila. Pasa también las que mandaban el mensaje con una llamada directa a la API de WAS.' },
                    { q: '¿Quién recibe el aviso de que algo falló?', a: 'Los administradores y la persona que creó la automatización, en la campana y por correo (una vez; si sigue fallando, a lo sumo un recordatorio por día).' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ver el recorrido de automatizaciones', tour: 'automation-basics' },
                    { label: 'Ver los problemas', to: '/settings?s=problemas' },
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-api-personalizada',
        route: '/settings?s=conectores',
        related: ['integraciones-webhooks', 'integraciones-en-automatizaciones', 'integraciones-que-son'],
        blocks: [
            {
                t: 'p',
                md: 'Si el servicio que usas no está en la galería (tu sistema de facturación, una plataforma de mensajes de texto, el sistema de tu transportadora), puedes conectarlo igual con una **API personalizada**. Es la opción para quien conoce un poco de APIs —o para que lo arme tu proveedor una vez— y después el resto del equipo la usa como cualquier otra app: con acciones con nombre y un formulario simple.',
            },
            { t: 'anim', key: 'integ-api-custom', caption: 'Lo técnico se configura una vez; en la automatización queda una acción con nombre y sus datos.' },
            { t: 'h', text: 'Crear la conexión' },
            {
                t: 'steps',
                items: [
                    'En **Ajustes → Integraciones**, al final, abre **Avanzado: API personalizada**.',
                    'Toca **Nueva conexión**.',
                    'Ponle un **Nombre** que el equipo reconozca («Mi sistema de facturación»).',
                    'Escribe la **URL base**: la parte común de todas las direcciones del servicio (`https://api.mifactura.co/v1`).',
                    'Elige la **Autenticación** y pega la clave.',
                    'Toca **Probar conexión**: la app llama al servicio y te muestra si respondió, el código (HTTP 200) y lo que se envió, con la clave tapada.',
                    'Toca **Guardar**.',
                ],
            },
            { t: 'demo', key: 'integ-api-personalizada', caption: 'Crear una API personalizada.', fallback: 'integ-api-custom' },
            {
                t: 'settings',
                title: 'Tipos de autenticación',
                rows: [
                    { name: 'Sin autenticación', what: 'El servicio no pide clave.' },
                    { name: 'Token Bearer', what: 'La clave va en la cabecera `Authorization: Bearer …`. Es lo más común.' },
                    { name: 'Cabecera personalizada', what: 'La clave va en una cabecera con el nombre que pide el servicio (por ejemplo `X-Api-Key`). Escribes el **Nombre de la cabecera** y la clave.' },
                    { name: 'Usuario y contraseña (Basic)', what: 'Pide **Usuario** y **Contraseña**.' },
                    { name: 'Parámetro en la URL', what: 'La clave viaja en la dirección (`?token=…`). Escribes el **Nombre del parámetro**.' },
                    { name: 'Campo del cuerpo', what: 'La clave se agrega como un campo más de los datos enviados (algunos gateways de WhatsApp o SMS la piden así). Escribes el **Nombre del campo**.' },
                    { name: 'OAuth 2.0 (autorizar con el proveedor)', what: 'Para servicios que se autorizan con una cuenta (HubSpot, Zoho, GitHub…). Ver más abajo.' },
                ],
            },
            {
                t: 'settings',
                title: 'Otros datos de la conexión',
                rows: [
                    { name: 'Secreto de firma (opcional)', what: 'Si el servicio lo pide, cada envío lleva una firma calculada con este secreto para que el otro lado sepa que vino de ti.' },
                    { name: 'Quién la usa', what: '**Todo el equipo** o **Sólo yo** (si están permitidas las conexiones privadas).' },
                    { name: 'Credencial ilegible', what: 'Una etiqueta roja que aparece si la clave guardada ya no se puede leer. Vuelve a pegarla con **Editar**.' },
                ],
            },
            { t: 'h', text: 'Acciones con nombre' },
            {
                t: 'p',
                md: 'Una conexión puede tener **acciones con nombre** («Emitir factura», «Enviar SMS»). Son lo que hace usable la conexión: quien arma una automatización elige «Emitir factura» en el menú y llena un formulario con etiquetas claras, sin saber de métodos ni rutas. En **Acciones de esta conexión** toca **Agregar acción**:',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Nombre', what: 'Lo que se ve en el menú de acciones.' },
                    { name: 'Clave interna', what: 'Se propone sola a partir del nombre. Las automatizaciones guardan esta clave: puedes renombrar la acción sin desconectar nada, pero **cambiar la clave las desconecta**.' },
                    { name: 'Descripción (opcional)', what: 'Una línea que aparece debajo del nombre en el menú.' },
                    { name: 'Método y Ruta', what: 'Qué pide al servicio (GET, POST…) y en qué dirección, a partir de la URL base (`/facturas`). En la ruta puedes usar `{clave}` para insertar un dato.' },
                    { name: 'Tipo de contenido y Cuerpo', what: 'En qué formato van los datos. En formatos de texto libre puedes escribir el cuerpo a mano usando `{clave}` para insertar un campo.' },
                ],
            },
            {
                t: 'settings',
                title: 'Campos que se completan al usarla',
                rows: [
                    { name: 'Etiqueta', what: 'Cómo se llama el dato en el formulario («Destinatario»).' },
                    { name: 'Clave que espera el servicio', what: 'Cómo lo llama el servicio (`recipient`).' },
                    { name: 'Tipo', what: 'Texto, Texto largo, Número, Lista de opciones o Sí / No.', tip: 'Una lista de opciones evita errores de tipeo: «Tipo de documento: Factura, Nota crédito».' },
                    { name: 'Dónde viaja', what: 'En el cuerpo, En la URL (?clave=valor), En una cabecera o En la ruta ({clave}).' },
                    { name: 'Valor por defecto', what: 'Se usa si quien arma la automatización lo deja vacío.' },
                    { name: 'Obligatorio', what: 'Sin ese dato la acción no se ejecuta y la corrida lo dice. Un dato opcional vacío no se envía.' },
                ],
            },
            { t: 'h', text: 'OAuth 2.0 con tu propia app' },
            {
                t: 'p',
                md: 'Si eliges **OAuth 2.0**, el formulario pide el **Proveedor** (Google, Microsoft 365 / Entra ID, Slack, GitHub, HubSpot, Zoho u **Otro (configurar a mano)**), el **Client ID**, el **Client Secret**, los **Permisos (scopes)**, la **URL de autorización** y la **URL de tokens**. Copia la **URI de redirección** con **Copiar** y regístrala en la consola del proveedor. Guarda la conexión y toca **Autorizar** en su fila: se abre el proveedor, das permiso y la conexión queda **Autorizada** y **se renueva sola**.',
            },
            { t: 'h', text: 'Claves escritas dentro de las automatizaciones' },
            {
                t: 'p',
                md: 'Si alguien pegó una clave directamente dentro de una acción «Llamar webhook externo», arriba de la API personalizada aparece la tarjeta **Hay credenciales escritas dentro de tus automatizaciones**. Esas claves quedan sin cifrar y hay que cambiarlas una por una. Revisa el nombre propuesto para cada servicio y toca **Convertir todo a conexiones**: la app crea las conexiones cifradas y reescribe las acciones para usarlas. Las automatizaciones siguen funcionando igual.',
            },
            {
                t: 'example',
                title: 'Una empresa de mensajería urbana',
                md: 'Su proveedor de SMS no está en la galería. El técnico crea la conexión «SMS Express» (URL base, Token Bearer) con una acción **Enviar SMS** y dos campos: **Número** y **Texto**. Desde ese día, la coordinadora arma solita la automatización «Tu pedido va en camino» eligiendo **Enviar SMS** y poniendo `{{telefono}}` y el mensaje.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo borrar una conexión que se está usando?', a: 'La papelera de su fila te avisa: «Está en uso: si la borras, esas automatizaciones van a fallar». Hay que tocarla otra vez para confirmar.' },
                    { q: '¿Y si renombro una acción?', a: 'No pasa nada: las automatizaciones guardan la clave interna. Si borras la acción o cambias su clave, las automatizaciones que la usaban fallan y lo dicen en su tarjeta.' },
                    { q: '¿Qué pasa si el servicio está caído?', a: 'La corrida queda fallida con la respuesta del servicio, y si se repite se abre un problema en **Ajustes → Problemas**.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Integraciones', to: '/settings?s=conectores' },
                    { label: 'Webhooks: recibir y enviar datos', article: 'integraciones-webhooks' },
                ],
            },
        ],
    },

    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'integraciones-webhooks',
        route: '/settings?s=conectores',
        related: ['integraciones-api-personalizada', 'integraciones-en-automatizaciones'],
        blocks: [
            {
                t: 'p',
                md: 'Un **webhook** es una dirección de internet a la que un sistema le manda datos a otro cuando pasa algo. Sirve en las dos direcciones:\n- **Recibir**: el formulario de tu sitio web, tu tienda, Zapier o Make le mandan datos a la app y se crea o actualiza un registro.\n- **Enviar**: cuando pasa algo en una lista, la app le avisa a otro sistema (tu ERP, una plataforma de mensajes, un servicio propio).',
            },
            { t: 'anim', key: 'integ-webhook-in', caption: 'El formulario de tu sitio web manda los datos a la URL pública y la automatización crea el registro.' },
            { t: 'h', text: 'Recibir datos: el disparador «Webhook entrante»' },
            {
                t: 'steps',
                items: [
                    'Crea una automatización en la lista donde deben caer los datos y elige el disparador **Webhook entrante (URL pública)**.',
                    'Agrega las acciones (por ejemplo **Crear un registro**) y **Guarda**: al guardar se genera la **URL pública del webhook**, única para esa automatización.',
                    'Toca **Copiar** y pega esa dirección en el otro sistema: la configuración de tu formulario, tu tienda, el paso «Webhook» de Zapier o Make.',
                    'Para ver qué llega, toca **Escuchar datos de prueba** y manda un envío de prueba desde el otro sistema. En segundos aparece cada dato con su valor y su variable lista para copiar.',
                    'Usa esas variables en las acciones. Los datos cuyo nombre coincide con un campo de la lista se usan directo (`{{nombre}}`); el resto queda como `{{payload.dato}}`, también con niveles (`{{payload.contacto.telefono}}`).',
                ],
            },
            { t: 'demo', key: 'integ-webhook-entrante', caption: 'La URL pública de una automatización y los datos de prueba que llegaron.', fallback: 'integ-webhook-in' },
            {
                t: 'callout',
                tone: 'warn',
                title: 'La URL es la llave',
                md: 'Cualquiera que tenga la dirección puede mandar datos. No la publiques en lugares abiertos. Si se filtró, usa **Regenerar URL** y guarda: la dirección vieja deja de funcionar al instante.',
            },
            {
                t: 'settings',
                title: 'Lo que hay que saber del webhook entrante',
                rows: [
                    { name: 'Condiciones', what: 'Puedes poner filtros como en cualquier disparador: la automatización sólo sigue si los datos cumplen las condiciones.' },
                    { name: 'Respuesta inmediata', what: 'La app responde enseguida que recibió los datos y procesa la automatización en segundo plano: el otro sistema nunca queda esperando.' },
                    { name: 'Tope de envíos', what: 'Cada dirección acepta hasta 60 envíos por minuto y 2.000 por hora, para frenar abusos.' },
                    { name: 'Empresa impaga', what: 'Si la empresa está en solo-lectura por falta de pago, los envíos se rechazan hasta que se ponga al día.' },
                    { name: 'Capturas de prueba', what: 'Se guardan las últimas 5 durante 24 horas, sólo para que veas qué llega.' },
                ],
            },
            { t: 'h', text: 'Enviar datos: la acción «Llamar webhook externo»' },
            {
                t: 'p',
                md: 'La acción **Llamar webhook externo** le hace un pedido a otro sistema con los datos del registro. Tiene un constructor visual: el método, el tipo de contenido (formulario, texto, XML y otros formatos), filas clave/valor para el cuerpo, las cabeceras y los parámetros de la dirección, cada uno con variables. Puede usar una **API personalizada** para no escribir la clave adentro, firmar cada envío con un secreto y, con **Probar ahora**, mostrarte lo que se envió y lo que contestaron.\n\nLa respuesta del otro sistema queda disponible para los pasos siguientes: `{{webhook.status}}` y los datos de la respuesta, por ejemplo `{{webhook.body.numero_guia}}`. Los detalles están en el módulo de automatizaciones.',
            },
            {
                t: 'example',
                title: 'Un hotel boutique',
                md: '- **Recibir**: el formulario «Reserva tu estadía» de su sitio web manda nombre, correo, fechas y número de huéspedes a la URL pública; la automatización crea la solicitud en la lista **Reservas** y le manda un WhatsApp de confirmación al huésped.\n- **Enviar**: cuando la reserva pasa a **Confirmada**, **Llamar webhook externo** registra la estadía en el sistema de la recepción y guarda el número de reserva que devuelve en el registro, con `{{webhook.body.reserva_id}}`.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo actualizar un registro existente con un webhook?', a: 'Sí. En el disparador elige **Qué hacer con el registro**: crear uno nuevo, actualizar uno existente (buscándolo por su id o por un campo «Sin repetidos») o actualizar o crear. Para leer y escribir registros desde otro programa sin armar una automatización, usa la **API**.' },
                    { q: 'Mi sistema manda los datos en otro formato, ¿sirve?', a: 'El webhook entrante recibe el formato estándar que usan Zapier, Make y la mayoría de las plataformas. Toca **Escuchar datos de prueba** y mira qué llega: si aparece cada dato con su valor, está todo bien.' },
                    { q: '¿Necesito una automatización activa para escuchar?', a: 'Para ver las capturas de prueba basta con guardarla; para que las acciones corran de verdad, tiene que estar **Activa**.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ver el recorrido de automatizaciones', tour: 'automation-basics' },
                    { label: 'API personalizada', article: 'integraciones-api-personalizada' },
                    { label: 'La API', article: 'integraciones-api' },
                ],
            },
        ],
    },
    {
        id: 'integraciones-api',
        route: '/settings?s=api',
        related: ['integraciones-webhooks', 'integraciones-api-personalizada'],
        blocks: [
            {
                t: 'p',
                md: 'La **API** deja que otro programa trabaje con tus datos sin pasar por la pantalla: **n8n**, **Make**, **Zapier**, un script, tu ERP o la página de tu negocio leen tus listas, crean registros y los actualizan. Se conecta con un **token**: una clave larga que actúa como tú.\n\nA diferencia del **webhook entrante** (el otro sistema sólo te manda datos y una automatización decide qué hacer), con la API el otro programa **pregunta y escribe** directo: busca un registro, lo cambia, lee los comentarios.',
            },
            { t: 'anim', key: 'integ-api-custom', caption: 'Otro programa usa el token para leer y escribir tus registros.' },
            { t: 'h', text: 'Crear un token' },
            {
                t: 'steps',
                items: [
                    'Ve a **Ajustes → API** y toca **Nuevo token**.',
                    'Ponle un nombre que diga para qué es (por ejemplo «n8n de ventas»), elige **Qué puede hacer** (**Sólo leer** o **Leer y escribir**) y cuándo **vence**.',
                    'Toca **Crear token** y cópialo: se muestra **una sola vez**. Si lo pierdes, revócalo y crea otro.',
                    'En el otro programa, manda el token en cada pedido con la cabecera **Authorization**: la palabra **Bearer**, un espacio y el token.',
                ],
            },
            {
                t: 'settings',
                title: 'Lo que hay en Ajustes → API',
                rows: [
                    { name: 'Dirección de la API', what: 'La dirección a la que el programa le hace los pedidos. Termina en **/api/v1**.' },
                    { name: 'Documento OpenAPI', what: 'Describe cada ruta, qué recibe y qué devuelve. Se importa en Postman, Insomnia, n8n o un generador de clientes.' },
                    { name: 'Primeros pasos', what: 'Pedidos listos para copiar: probar el token, ver tus listas, ver los campos con su id, leer registros, crear uno y cambiarlo.' },
                    { name: 'Tus tokens de la API', what: 'Nombre, si sólo lee o también escribe, cuándo se usó por última vez y cuándo vence. **Revocar** lo apaga al instante.' },
                ],
            },
            { t: 'h', text: 'Leer y escribir registros' },
            {
                t: 'p',
                md: 'Primero prueba el token con **¿Quién soy?** (`GET /whoami`): responde tu nombre, la empresa y si el token lee o también escribe. Después:\n- `GET /lists` trae tus listas y `GET /lists/{lista}/fields` los campos de una lista, cada uno con su **id**. En `{lista}` sirve el id o el nombre interno de la lista.\n- `GET /lists/{lista}/records` trae los registros de a 50 (hasta 200 con `limit`), con búsqueda (`search`), orden y filtros.\n- `POST /lists/{lista}/records` crea uno y `PATCH /lists/{lista}/records/{id}` cambia **sólo lo que mandas**.\n\nLos valores van en **data** con la clave **f** + el id del campo: `{"data": {"f12": "Ana Gómez", "f13": "ana@ejemplo.com"}}`. La clave no cambia aunque le cambies el nombre al campo, así un programa armado hoy sigue funcionando mañana.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'El token actúa como tú',
                md: 'Ve y cambia sólo lo que tú puedes, en esta empresa: si una lista tiene permisos por rol o campos ocultos para ti, el token tampoco los ve. Lo que crea o cambia queda en la actividad del registro a tu nombre, y dispara las automatizaciones igual que un cambio hecho en la pantalla.',
            },
            {
                t: 'settings',
                title: 'Límites y reglas',
                rows: [
                    { name: 'Pedidos por minuto', what: 'Hasta **300 por token** y 1.200 por empresa. Cada respuesta dice cuántos quedan (`X-RateLimit-Remaining`); si te pasas, la respuesta es **429** y dice cuántos segundos esperar.' },
                    { name: 'Sólo leer', what: 'Un token de sólo lectura no puede crear, cambiar ni borrar nada.' },
                    { name: 'Qué no hace la API', what: 'No borra listas ni campos, no invita personas ni cambia los ajustes de la empresa: eso se hace en la pantalla.' },
                    { name: 'Lo borrado', what: 'Un registro que se borra por la API va a la **papelera**, como desde la pantalla, y se recupera durante 30 días.' },
                    { name: 'Plan', what: 'La API viene con el módulo **API y conexión con Claude** del plan. Sin él, los tokens se conservan pero no funcionan.' },
                ],
            },
            { t: 'h', text: 'Conectarla desde n8n' },
            {
                t: 'p',
                md: 'La forma más cómoda es la **app de n8n**: trae un nodo de **acciones** (crear, leer, buscar, cambiar y borrar registros, y agregar o listar comentarios) y un **disparador** que arranca el flujo cuando se crea, cambia o borra un registro, se envía un formulario o entra un pago. En **Ajustes → API → Conectar con n8n** está el comando para instalarla en tu n8n y el nombre exacto de la credencial.',
            },
            {
                t: 'settings',
                title: 'La app de n8n',
                rows: [
                    { name: 'Instalarla', what: 'En el servidor de tu n8n, en la carpeta `~/.n8n/nodes`, con el comando que copias de **Ajustes → API** (descarga la app desde tu propio servidor). Después reinicia n8n.' },
                    { name: 'La credencial', what: 'Pide la **dirección de tu app** y un **token** de la API. Con **Test** se comprueba al toque.' },
                    { name: 'Los campos', what: 'Al crear o cambiar un registro, n8n muestra los campos de la lista elegida con su tipo. Una opción se puede escribir por su etiqueta («Pagado»), un número como se escribe en tu país («1.250,5») y una fecha como fecha de n8n.' },
                    { name: 'El disparador', what: 'Al **activar** el flujo registra solo su webhook en **Ajustes → API → Webhooks** («Lo registró un programa») y al **desactivarlo** lo borra. Cada aviso llega firmado y uno con la firma falsa se rechaza.' },
                    { name: 'Agentes de IA', what: 'El nodo de acciones también sirve como herramienta de los agentes de IA de n8n.' },
                ],
            },
            {
                t: 'p',
                md: 'Si tu n8n no deja instalar apps (por ejemplo n8n en la nube), usa el nodo **HTTP Request** con el token:',
            },
            {
                t: 'steps',
                items: [
                    'Agrega un nodo **HTTP Request**.',
                    'En **Authentication** elige **Generic Credential Type** y después **Header Auth**.',
                    'Crea la credencial con el nombre **Authorization** y el valor **Bearer** seguido del token.',
                    'Pega la dirección del pedido (por ejemplo la de leer registros) y elige el método. Para crear o cambiar, en **Body** manda los valores dentro de **data**, como en los ejemplos de Ajustes → API.',
                ],
            },
            { t: 'h', text: 'Avisos a otros programas (webhooks)' },
            {
                t: 'p',
                md: 'El camino inverso: en vez de que el programa pregunte cada rato «¿hay algo nuevo?», le **avisamos** en el momento en que pasa algo. En **Ajustes → API → Webhooks** toca **Nuevo webhook**, pega la dirección que te da el otro programa (en n8n, el nodo **Webhook**; en Make, **Custom webhook**; en Zapier, **Catch Hook**), elige cuándo avisar y de qué listas.',
            },
            {
                t: 'settings',
                title: 'Lo que puede avisar',
                rows: [
                    { name: 'Se crea un registro', what: 'Desde la pantalla, un formulario, una automatización, la API o una importación.' },
                    { name: 'Cambia un registro', what: 'Trae qué campos cambiaron, con el valor de antes y el de ahora.' },
                    { name: 'Se borra un registro', what: 'Va a la papelera. Trae el id y la lista.' },
                    { name: 'Se envía un formulario', what: 'Con el formulario y el registro que creó.' },
                    { name: 'Se recibe un pago', what: 'Un link de pago se pagó: con el monto, el medio y el registro.' },
                ],
            },
            {
                t: 'settings',
                title: 'Cómo llega cada aviso',
                rows: [
                    { name: 'Qué trae', what: 'El registro con sus valores por nombre interno del campo (`values`), la lista y, según el evento, los cambios, el formulario o el pago. Sólo lo que puede ver quien creó el webhook.' },
                    { name: 'La firma', what: 'La cabecera `X-Webhook-Signature` trae la hora y una firma hecha con el **secreto** del webhook. Con ella el otro programa comprueba que el aviso lo mandamos nosotros. El secreto se ve una sola vez; **Secreto nuevo** lo cambia.' },
                    { name: 'Si no responde', what: 'Si la dirección no contesta con un 2xx en 10 segundos, se reintenta a 1 min, 5 min, 30 min, 2 h, 6 h y 12 h. Un 4xx no se repite; un **410** pausa el webhook.' },
                    { name: 'Entregas', what: 'El historial de cada aviso con lo que respondió el otro lado, y **Volver a enviar** para uno que falló. Se guarda 30 días.' },
                    { name: 'Probar', what: 'Manda un aviso de prueba («ping») para comprobar que la dirección y la firma funcionan.' },
                ],
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Si falla muchas veces seguidas, se pausa',
                md: 'Después de 20 intentos fallidos seguidos el webhook se pausa solo y aparece en **Problemas**. Cuando el otro programa vuelva a funcionar, enciéndelo de nuevo con el botón de pausa. También se pausa si la persona que lo creó deja la empresa o pierde el permiso **Usar la API**.',
            },
            {
                t: 'example',
                title: 'Una distribuidora de repuestos',
                md: 'Su sistema de facturación crea cada factura en su propia base. Un flujo de **n8n** que corre cada hora busca las facturas nuevas y las crea en la lista **Facturas** con `POST /lists/facturas/records`, con el cliente, el valor y la fecha de vencimiento. Desde ahí, la automatización «por fecha de vencimiento» manda los recordatorios de pago por WhatsApp, y el tablero de cartera se actualiza solo.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Otra persona del equipo puede crear su token?', a: 'Sí, si su rol tiene **Usar la API**. Los administradores la tienen; para otro rol, un administrador crea un rol propio en **Ajustes → Roles** con esa casilla.' },
                    { q: '¿Es el mismo token que el de la conexión con Claude?', a: 'No. Los de **Ajustes → Seguridad → Conexión MCP** sirven sólo para asistentes como Claude, y los de la API sólo para la API. Cada uno se crea en su lugar.' },
                    { q: '¿Qué pasa si la persona que creó el token se va de la empresa?', a: 'El token deja de funcionar al instante: actúa como esa persona y ella ya no está. Para un programa que debe seguir andando, conviene crear el token con una cuenta del equipo que no se vaya a ir.' },
                    { q: '¿Cómo se suben archivos?', a: 'Con `POST /files` (formulario con el campo `file`). Devuelve el id del archivo, que después va en el campo Archivo del registro: `{"f20": [id]}`.' },
                    { q: '¿Llegan los avisos a una dirección de mi red interna?', a: 'No: la dirección tiene que ser pública y con **https**. Para un programa dentro de tu red, publícalo detrás de una dirección pública (n8n en la nube, o un túnel).' },
                    { q: '¿Qué pasa con el webhook del disparador de n8n si apago el flujo?', a: 'Se borra solo de **Ajustes → API → Webhooks**. Si cambias los eventos o las listas del disparador, al volver a activar el flujo se rehace con lo nuevo.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a la API', to: '/settings?s=api' },
                    { label: 'Webhooks', article: 'integraciones-webhooks' },
                ],
            },
        ],
    },
];
