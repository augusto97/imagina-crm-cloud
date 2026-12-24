import type { WhatsNewCatalogEntry } from '../schemas/whats-new';

/**
 * Novedades que viajan con cada versión (fase 7 · entrega 3).
 *
 * Al arrancar, el servidor las copia a la tabla `whats_new_entries` (es
 * idempotente: inserta las nuevas, actualiza las que el operador no editó y
 * respeta las que editó u ocultó). Cómo se agrega la de una versión nueva:
 * `./README.md`.
 *
 * Sólo las últimas 30 (`WHATS_NEW_KEEP`, v0.1.509): al agregar una al final,
 * borra la primera. Las que salen se borran de la base al arrancar.
 *
 * Reglas para escribirlas (las revisa `whats-new.test.ts`):
 *  - Para quien USA la app, no para el operador: qué puede hacer ahora y dónde
 *    está, en una o dos líneas. Español neutro con tuteo («puedes», «elige»).
 *  - Nunca el nombre del producto (hay empresas con su propia marca): «la app».
 *  - El botón lleva a donde se usa (una ruta de la app) y, si hay un recorrido
 *    que lo muestra, también su id: si existe para la persona, arranca el
 *    recorrido; si no, va a la ruta.
 *  - `audience.roles` sólo cuando la novedad no sirve para los demás (por
 *    ejemplo, algo que sólo un admin configura).
 *  - `featured: true` con mesura: a cada persona se le presenta en un diálogo
 *    UNA vez, una por sesión.
 *  - La clave no se cambia nunca: si cambia, es otra novedad.
 */
export const WHATS_NEW_CATALOG: readonly WhatsNewCatalogEntry[] = [
    {
        key: 'v0.1.502-estados-con-grupo',
        version: '0.1.502',
        date: '2026-12-15',
        kind: 'feature',
        title: 'Tus estados dicen cuándo algo está terminado',
        summary: 'Marca cada estado como abierto, hecho o cerrado. La ficha muestra el estado arriba con «siguiente» y ✓, y antes de cerrar te avisa si quedan ítems del checklist o subtareas abiertas.',
        media: { illustration: 'ficha-checklist' },
        body: [
            '- En **Modificar el campo** de tu estado marca **Es el estado de la lista** y elige el grupo de cada opción.',
            '- Las fechas vencidas de lo que ya está terminado dejan de verse en rojo.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.503-calendario-bandejas',
        version: '0.1.503',
        date: '2026-12-15',
        kind: 'improvement',
        title: 'Calendario con «Sin fecha» y «Vencidos» al costado',
        summary: 'Al lado del calendario ves lo que no tiene fecha y lo que ya venció: arrástralo a un día para programarlo. La búsqueda (Ctrl K) también ejecuta comandos y en la ficha cambias el estado con Mayús + S.',
        media: {
            slides: [
                {
                    title: '«Sin fecha» y «Vencidos» al costado',
                    text: 'Arrastra un registro a un día del calendario para programarlo o cambiar la fecha que ya venció.',
                    illustration: 'vistas-calendario',
                },
                {
                    title: 'Comandos en la búsqueda',
                    text: 'En Ctrl K escribe «nuevo» para crear un registro en una lista u «oscuro» para cambiar el tema.',
                    illustration: 'pp-buscar',
                },
                {
                    title: 'Atajos en la ficha',
                    text: 'Mayús + S cambia el estado, Mayús + N lo pasa al siguiente y Mayús + C lo da por terminado.',
                    illustration: 'pp-atajos',
                },
            ],
        },
        body: [
            '- En la búsqueda escribe «nuevo» para crear un registro en una lista u «oscuro» para cambiar el tema.',
            '- Al crear una vista, descríbela con tus palabras y el asistente la arma.',
            '- Las listas y tableros con enlace público lo avisan con una franja arriba.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.504-recetas-y-kanban',
        version: '0.1.504',
        date: '2026-12-15',
        kind: 'improvement',
        title: 'Automatizaciones de un clic y un tablero más rápido',
        summary: 'En Automatizaciones hay recetas armadas con tus campos: «Avisar un día antes del vencimiento», «Avisar cuando alguien comenta»… tócalas y quedan activas. En el tablero pones fecha, responsable o prioridad desde la tarjeta.',
        media: {
            slides: [
                {
                    title: 'Automatizaciones de un clic',
                    text: 'Recetas armadas con tus campos: avisar un día antes del vencimiento, al comentar o al terminar. Tócalas y quedan activas.',
                    illustration: 'auto-disparadores',
                },
                {
                    title: 'Completa desde la tarjeta',
                    text: 'En el tablero, al pasar el puntero, pones la fecha, el responsable o la prioridad que falten sin abrir la ficha.',
                    illustration: 'vistas-kanban',
                },
                {
                    title: 'Una ficha más limpia',
                    text: '«Ocultar campos vacíos» deja a la vista sólo lo que tiene datos.',
                    illustration: 'ficha-hero',
                },
            ],
        },
        body: '- En la ficha, **Ocultar campos vacíos** deja sólo lo que tiene datos.',
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.505-mejorar-plan',
        version: '0.1.505',
        date: '2026-12-15',
        kind: 'improvement',
        title: 'Mejora tu plan sin salir de donde estás',
        summary: 'Cuando algo no está en tu plan o llegas a un límite, se abre una ventana con los planes que lo incluyen, su precio y el pago ahí mismo. Si no administras la cuenta, «Pedírselo al administrador» le manda un aviso con un clic.',
        media: { illustration: 'empresa-plan' },
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.506-tiempo-en-estado',
        version: '0.1.506',
        date: '2026-12-15',
        kind: 'improvement',
        title: 'Cuánto tiempo lleva cada cosa en su estado',
        summary: 'En el tablero, cada tarjeta muestra cuánto lleva en su columna y cada columna su promedio: ves de un vistazo dónde se atasca el trabajo. En la ficha, al lado del estado, desde hace cuánto está así y el tiempo que pasó en cada estado.',
        media: {
            slides: [
                {
                    title: 'Cuánto lleva en la columna',
                    text: 'Cada tarjeta del tablero muestra su tiempo en la columna y cada columna el promedio: ves dónde se atasca el trabajo.',
                    illustration: 'kanban-drag',
                },
                {
                    title: 'El tiempo en cada estado',
                    text: 'En la ficha, junto al estado, ves desde hace cuánto está así y el tiempo que pasó en cada uno.',
                    illustration: 'ficha-historial',
                },
            ],
        },
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.507-comentarios-asignados',
        version: '0.1.507',
        date: '2026-12-15',
        kind: 'feature',
        title: 'Asigna un comentario a alguien',
        summary: 'En la conversación de un registro, «Asignar a…» deja un comentario a cargo de una persona: le llega un aviso y lo ve en Mi trabajo hasta que alguien toca «Resolver». Ideal para revisiones y pedidos chicos sin crear un registro nuevo.',
        media: {
            slides: [
                {
                    title: 'Asigna un comentario',
                    text: 'En la conversación de un registro toca «Asignar a…» y elige a la persona: le llega un aviso.',
                    illustration: 'ficha-comentarios',
                },
                {
                    title: 'Comentarios para ti',
                    text: 'Los pendientes aparecen en Mi trabajo hasta que alguien toca «Resolver».',
                    illustration: 'dia-mi-trabajo',
                },
            ],
        },
        action: { label: 'Ir a Mi trabajo', href: '/my-work' },
    },
    {
        key: 'v0.1.508-hoja-de-horas',
        version: '0.1.508',
        date: '2026-12-15',
        kind: 'feature',
        title: 'Tu hoja de horas de la semana',
        summary: 'En Mi trabajo → Horas ves tu semana con el tiempo de cada registro por día, sumas tiempo con un toque y la envías a aprobar. Un admin o un manager revisa las horas del equipo y las aprueba o rechaza; una semana aprobada queda cerrada.',
        media: {
            slides: [
                {
                    title: 'Tu semana de horas',
                    text: 'En Mi trabajo → Horas ves el tiempo de cada registro por día; toca un día para sumar tiempo y envía la semana a aprobar.',
                    illustration: 'ficha-tiempo',
                },
                {
                    title: 'Aprobar o rechazar',
                    text: 'Un admin o un manager revisa las horas del equipo y las aprueba o rechaza con un motivo; la semana aprobada queda cerrada.',
                    illustration: 'aprob-decidir',
                },
                {
                    title: 'Listas vacías con acción',
                    text: 'Una lista o vista sin registros ofrece «Nuevo registro» ahí mismo.',
                    illustration: 'vistas-tabla',
                },
            ],
        },
        body: '- Una lista o una vista sin registros ahora ofrece **Nuevo registro** ahí mismo.',
        action: { label: 'Ver mis horas', href: '/my-work?tab=hours' },
    },
    {
        key: 'v0.1.510-suscripciones-por-lista',
        version: '0.1.510',
        date: '2026-12-16',
        kind: 'improvement',
        title: 'Cada lista decide si usa suscripciones',
        summary: 'El bloque «Suscripción» de la ficha ahora es una función de la lista: en Configurar → Funciones lo enciendes donde cobras con débito automático y lo apagas donde no hace falta. Las suscripciones que ya existen siguen activas.',
        media: { illustration: 'lc-ajustes' },
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.511-tiempo-en-el-estado',
        version: '0.1.511',
        date: '2026-12-16',
        kind: 'feature',
        title: 'Cuánto llevan en cada estado, en la tabla y en los tableros',
        summary: 'Una columna nueva en la tabla te dice cuánto lleva cada registro en su estado actual, y en los tableros puedes medir los días promedio en el estado para ver dónde se atasca el trabajo.',
        media: {
            slides: [
                {
                    title: 'La columna «En el estado»',
                    text: 'En la tabla, toca Personalizar vista → Tiempo en el estado: al lado del estado aparece cuánto lleva cada registro ahí. Guarda la vista para que quede.',
                    illustration: 'vistas-tabla',
                },
                {
                    title: 'Días promedio en el estado',
                    text: 'En un widget de tablero, elige tu campo de estado y mide «Días promedio en el estado». Agrupado por el mismo estado, ves cuánto se demoran en cada etapa.',
                    illustration: 'tab-configurar',
                },
            ],
        },
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.512-propuestas-desde-listas',
        version: '0.1.512',
        date: '2026-12-17',
        kind: 'feature',
        title: 'Crea propuestas comerciales desde tus listas',
        summary: 'Conecta tu sitio de propuestas (Proposals, en WordPress) y, cuando un registro llega a un estado (por ejemplo «Cotizar»), una automatización crea la propuesta desde tu plantilla con los datos del cliente, se la envía y guarda su número, enlace y estado en el registro.',
        media: {
            slides: [
                {
                    title: 'Conecta tu sitio de propuestas',
                    text: 'En Ajustes → Integraciones, Proposals: la dirección de tu WordPress, el usuario y una contraseña de aplicación.',
                    illustration: 'integ-key-test',
                },
                {
                    title: 'Crea y envía la propuesta',
                    text: 'En una automatización, «Crear una propuesta»: eliges la plantilla y tomas el cliente del registro. Con «Enviar una propuesta» le llega por correo.',
                    illustration: 'integ-connect-once',
                },
            ],
        },
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.513-propuestas-avisos',
        version: '0.1.513',
        date: '2026-12-17',
        kind: 'feature',
        title: 'Tus registros se enteran de lo que pasa con cada propuesta',
        summary: 'Cuando el cliente ve, acepta, firma, rechaza o paga una propuesta de Proposals, el registro se actualiza solo y puede disparar una automatización: por ejemplo, pasar la oportunidad a «Ganada» o avisarle al vendedor.',
        media: {
            slides: [
                {
                    title: 'El aviso llega solo',
                    text: 'Al conectar Proposals, la app se suscribe a sus avisos. No tienes que configurar nada en tu WordPress.',
                    illustration: 'auto-webhook-entrante',
                },
                {
                    title: 'Una automatización que reacciona',
                    text: 'Elige «Cuando pasa algo en Proposals», el campo con el ID de la propuesta y dónde dejar el estado. Después, lo que quieras: cambiar la etapa, avisar por WhatsApp, crear una tarea.',
                    illustration: 'auto-disparadores',
                },
            ],
        },
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.514-cuenta-protegida',
        version: '0.1.514',
        date: '2026-12-17',
        kind: 'improvement',
        title: 'Tu cuenta, más protegida',
        summary:
            'Activar la verificación en dos pasos o cerrar todas tus sesiones ahora pide tu contraseña, y cambiarla desconecta los tokens y los asistentes de IA conectados.',
        media: { illustration: 'cuenta-2fa' },
        body: [
            '- Activar la verificación en dos pasos, pedir códigos de respaldo nuevos o cerrar las demás sesiones pide tu contraseña: quien use una sesión tuya olvidada abierta no puede quedarse con la cuenta.',
            '- Al cambiar la contraseña se desconectan los tokens de la API y las conexiones con Claude, Cursor y otros asistentes: vuelve a conectarlos después.',
            '- Si pides varios enlaces para restablecer la contraseña, al usar uno los demás dejan de servir.',
            '- Para invitar a tu equipo, primero confirma tu correo.',
            '- Una sesión dura como máximo 90 días: después te pedimos entrar de nuevo.',
            '- En la tienda, un pedido por WhatsApp, transferencia o contra entrega que nadie confirma en 48 horas se cancela solo y devuelve el stock. Lo cambias en **Pago y entrega**.',
        ].join('\n'),
        action: { label: 'Ir a Seguridad', href: '/settings?s=seguridad' },
    },
    {
        key: 'v0.1.517-ficha-estilos',
        version: '0.1.517',
        date: '2026-12-20',
        kind: 'feature',
        title: 'Tres estilos nuevos para la ficha de tus registros',
        summary:
            'Elige cómo se ve la ficha de cada lista: Limpia (sin cajas, el dato manda), Ejecutiva (tarjetas y etapas en flechas) o Destacada (portada oscura con la cifra clave). Está en Configurar lista → Apariencia.',
        media: { illustration: 'ficha-estilos' },
        body: [
            '- El estilo cambia cómo se ve la ficha, no lo que muestra: vale para la plantilla que uses y para un diseño hecho en el editor.',
            '- **Limpia** es el de toda lista nueva y el de las que usan una plantilla. Las fichas que ya diseñaste a mano siguen en **Clásico**, como las dejaste.',
            '- En Limpia, Ejecutiva y Destacada los campos vacíos se pliegan en **N campos vacíos**: la ficha muestra lo que el registro tiene y con un toque ves el resto.',
            '- En **Destacada** eliges la cifra que va en grande en la portada (el valor del negocio, por ejemplo) desde el editor: toca la cabecera y busca **Cifra destacada**.',
            '- También lo eliges en el editor de la ficha, en **Tema de la ficha → Estilo**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
        featured: true,
    },
    {
        key: 'v0.1.518-suscripcion-detenida',
        version: '0.1.518',
        date: '2026-12-22',
        kind: 'fix',
        title: 'Si Mercado Pago detiene una suscripción por falta de pago, ahora se ve como mora',
        summary:
            'Antes quedaba «Pausada» y parecía que alguien la había parado. Ahora pasa a «En mora» y después a «Vencida», y se disparan tus automatizaciones de cobro.',
        media: { illustration: 'cobro-suscripcion' },
        body: [
            '- En la ficha del cliente aparece **Reanudar**: Mercado Pago vuelve a cobrar desde la próxima fecha, no la cuota que quedó sin pagar.',
            '- Las que pausas tú siguen en **Pausada**. Si ya tenías alguna detenida por falta de pago, su ficha avisa que el último cobro quedó sin pagar.',
            '- Para cambiar el valor de una suscripción pausada de Mercado Pago, primero reanúdala.',
            '- Los nombres largos ya no impiden crear el link: se recortan a lo que acepta Mercado Pago.',
        ].join('\n'),
        action: { label: 'Ver mis cobros', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.519-revision-general',
        version: '0.1.519',
        date: '2026-12-22',
        kind: 'improvement',
        title: 'Repaso general: pantallas más claras, mejor en el celular y en modo oscuro',
        summary:
            'Revisamos todos los módulos uno por uno y corregimos fallos, textos y detalles visuales en tablas, fichas, ajustes, tableros, portal y páginas públicas.',
        media: { illustration: 'vistas-tabla' },
        body: [
            '- **Celular**: las casillas para elegir varios registros ahora se ven, la barra de abajo ya no cambia de orden al abrir y la tabla no tapa la última fila.',
            '- **Registro de actividad**: dice en palabras qué pasó y quién lo hizo, y puedes ver más atrás.',
            '- **Si algo no carga**, la pantalla te lo dice y te deja reintentar, en vez de quedarse vacía.',
            '- **Modo oscuro**: casillas, calendarios y barras del navegador ya no salen en blanco.',
            '- **Listas públicas**: se ordenan con el teclado, muestran la flecha del orden y las cifras van alineadas con su título.',
            '- **Accesibilidad**: textos con más contraste, botones más fáciles de tocar y nombres para el lector de pantalla en toda la app.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.520-automatizaciones-buscar',
        version: '0.1.520',
        date: '2026-12-22',
        kind: 'improvement',
        title: 'Busca la acción que necesitas y arma automatizaciones con menos errores',
        summary:
            'Al añadir una acción, escribe «correo», «factura» o «whatsapp» y aparece al instante. Además, un formulario, un pedido o una cita ya no se guardan dos veces si falla la conexión.',
        media: { illustration: 'auto-flujo' },
        body: [
            '- **Acciones por grupos**: trabajar con registros, avisar y escribir, documentos, inteligencia artificial, decidir y esperar, y tus apps conectadas.',
            '- **Lienzo**: se abre a un tamaño que se lee y usa todo el ancho de la pantalla.',
            '- **Variables**: si escribes una que no es un campo de la lista, te avisa ahí mismo, antes de que un correo salga vacío.',
            '- **Historial**: cada corrida dice el nombre del registro y te lleva a él.',
            '- **Formularios, tienda y agenda**: si se cae la conexión justo al enviar y la persona vuelve a intentarlo, queda una sola respuesta, un solo pedido o una sola cita.',
            '- **Tienda en el celular**: el botón de comprar ya no sale repetido y la foto no salta al cargar.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.521-tienda-despachar-vender',
        version: '0.1.521',
        date: '2026-12-22',
        kind: 'feature',
        title: 'Tu tienda despacha los pedidos y vende más',
        summary:
            'Marca un pedido como preparado o enviado con su número de guía y a quien compró le llega el aviso. Además: página de inicio con banners, productos relacionados, filtros por precio y carritos sin terminar.',
        media: { illustration: 'tienda-pedido' },
        body: [
            '**Para despachar** (pestaña «Pedidos» de la tienda, o la ficha del pedido):',
            '- Cada pedido tiene un botón con el paso que sigue: pagado, preparado, enviado, entregado. También varios a la vez.',
            '- Al enviarlo escribes la transportadora y la guía: llegan en el correo y se ven en la página del pedido.',
            '',
            '**Para vender más** (enciéndelo en el editor de la tienda):',
            '- **Inicio**: banner, ofertas, lo más nuevo, una categoría o los productos que elijas.',
            '- **Relacionados**: «También te puede gustar» en la ficha y en el carrito.',
            '- **Filtros**: por precio, ofertas y opciones como talla o color.',
            '- **Carritos sin terminar**: si la persona lo acepta al pagar, le llega un solo recordatorio con su carrito listo.',
            '',
            'Una tienda que ya tenías publicada no cambia sola: tú decides qué encender.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.521-todas-las-automatizaciones',
        version: '0.1.521',
        date: '2026-12-22',
        kind: 'feature',
        title: 'Todas tus automatizaciones en una sola pantalla',
        summary:
            'Mira de un vistazo cuáles corren, cuáles están fallando y cuáles no se usan, de todas tus listas a la vez, y pausa o activa varias de una vez.',
        media: { illustration: 'auto-historial' },
        body: [
            '- La encuentras arriba de tus listas, en **Todas las automatizaciones**.',
            '- Cada una dice cuándo corrió por última vez y cuántas veces corrió y falló en los últimos 30 días.',
            '- Filtra por **Con fallas** o **Activas sin uso** para saber qué revisar.',
            '- Marca varias y páusalas o actívalas juntas.',
        ].join('\n'),
        action: { label: 'Ver las automatizaciones', href: '/automations' },
    },
    {
        key: 'v0.1.521-respuestas-apartadas',
        version: '0.1.521',
        date: '2026-12-22',
        kind: 'feature',
        title: 'Rescata respuestas que el anti-robots apartó por error',
        summary:
            'Lo que un formulario descarta por parecer de un robot ahora se guarda 15 días. Si reconoces a una persona, la rescatas con un toque y entra a tu lista como cualquier otra.',
        media: { illustration: 'form-stats' },
        body: [
            '- En la configuración de la lista, en **Formularios**, aparece «respuestas apartadas» debajo del formulario cuando hay alguna. También al final de sus **estadísticas**.',
            '- **Rescatar** crea el registro, corre tus automatizaciones y manda la copia o la confirmación si las tienes activas.',
            '- Las que no te sirven se borran solas, o bórralas todas de una vez.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.522-editor-de-automatizaciones',
        version: '0.1.522',
        date: '2026-12-22',
        kind: 'feature',
        title: 'Arma tus automatizaciones viendo todo el camino',
        summary:
            'El editor ahora ocupa toda la pantalla y cada paso muestra lo que hace: a quién le llega el correo, qué campo cambia, cuánto espera. Míralo como Tarjetas, Mapa o Momentos.',
        media: { illustration: 'auto-lienzo' },
        body: [
            '- **Tres vistas del mismo flujo**: **Tarjetas** con los datos de cada paso, **Mapa** para ver la forma completa y **Momentos** para ver qué pasa al instante y qué pasa días después.',
            '- **Agrega y mueve pasos en el lugar**: toca el **«+»** de una conexión o arrastra el paso a donde lo quieras. Con **Deshacer** vuelves atrás.',
            '- **Probar** y **Historial** se ven sobre el flujo: qué hizo cada paso y por qué camino siguió.',
            '- **Actividad**: por dónde pasaron tus registros en los últimos 30 días.',
            '- **Apaga un paso** sin borrarlo, o déjale una **nota** a tu equipo.',
            '- **En el celular** también: las tarjetas en una columna y cada paso a pantalla completa.',
            '',
            'Tus automatizaciones son las mismas y corren igual: sólo cambió cómo se ven y se editan.',
        ].join('\n'),
        action: { label: 'Conocer el editor', href: '/automations', tour: 'automation-basics' },
    },
    {
        key: 'v0.1.524-editor-de-correos',
        version: '0.1.524',
        date: '2026-12-22',
        kind: 'improvement',
        title: 'Escribe sobre el correo, sin códigos',
        summary:
            'El editor de correos es nuevo: cambias el asunto y los textos directamente sobre el correo, y los datos de cada registro se ven con su nombre («Cliente», «Monto») en vez de códigos.',
        media: { illustration: 'correo-hero' },
        body: [
            '- **Doble clic y escribe**: en un título, un texto o un botón, con negrita, listas, enlaces y colores ahí mismo.',
            '- **El «+» entre dos bloques** inserta justo ahí. Y hay **secciones listas**: encabezado con logo, pasos, datos del registro, llamada a la acción…',
            '- **Cuatro plantillas nuevas**: avance de un pedido, propuesta, recordatorio de cita y pedir una reseña.',
            '- **Datos con nombre**: en toda la automatización, toca **{ } Campo** o escribe **{{** y las primeras letras. Toca la etiqueta para elegir cómo se escribe: la fecha en palabras, el monto con su moneda.',
            '- **El panel de cada paso** se ordenó: el paso de correo parece un correo, y lo que casi no se cambia queda en renglones que se abren.',
            '',
            'Tus automatizaciones y tus correos son los mismos: se envían igual que antes.',
        ].join('\n'),
        action: { label: 'Ver las automatizaciones', href: '/automations' },
    },
    {
        key: 'v0.1.525-nada-se-pierde',
        version: '0.1.525',
        date: '2026-12-23',
        kind: 'improvement',
        title: 'Lo que escribes ya no se pierde',
        summary:
            'Si se va el internet, se cierra tu sesión o dos personas cambian lo mismo a la vez, tu trabajo sigue en pantalla y la app te dice qué hacer.',
        media: { illustration: 'ficha-hero' },
        body: [
            '- **Sesión cerrada**: vuelves a entrar sin salir de donde estabas y se guarda lo que quedó pendiente.',
            '- **Sin internet**: una barra te avisa y lo que ya estaba cargado sigue a la vista. Al volver la conexión, se actualiza solo.',
            '- **Dos personas a la vez**: en un tablero se juntan los cambios de las dos; en una descripción o una automatización, te avisa antes de reemplazar lo de la otra persona.',
            '- **Comentarios a medias**: si cierras el registro sin enviar, lo escrito te espera al volver.',
            '- **Formularios, documentos y ajustes** preguntan antes de cerrar con cambios sin guardar.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.525-encuentra-y-cambia',
        version: '0.1.525',
        date: '2026-12-23',
        kind: 'improvement',
        title: 'Encuentra más rápido y cambia con confianza',
        summary:
            'El buscador encuentra por correo o teléfono, importar y exportar están a un toque, y antes de cambiar el tipo de un campo ves qué pasará con tus datos.',
        media: { illustration: 'pp-buscar' },
        body: [
            '- **Buscador de arriba**: escribe un correo, un teléfono o las palabras en cualquier orden, con o sin tildes.',
            '- **«⋯ Más» en cada lista**: importar, exportar, editar en bloque, buscar duplicados y la papelera.',
            '- **Cambiar el tipo de un campo**: te dice cuántos datos se conservan y cuáles quedarían vacíos, antes de guardar.',
            '- **Renombrar una opción** ya no desconecta los registros que la usaban.',
            '- **Montos como los escribes**: con puntos y comas, en cualquier parte.',
            '- **Formularios**: elige a quién del equipo avisarle de cada respuesta, en **Ajustes → General**.',
            '- **Tableros**: **Compartir** empieza por tu equipo: quién lo ve y el enlace para copiar.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.526-segundo-plano',
        version: '0.1.526',
        date: '2026-12-23',
        kind: 'feature',
        title: 'Importa, cambia y exporta sin esperar',
        summary:
            'Los archivos y cambios grandes siguen solos aunque cierres la ventana, y antes de importar ves qué datos no entran y en qué fila están.',
        media: { illustration: 'ie-importar' },
        body: [
            '- **En segundo plano**: importar, la edición masiva y exportar miles de registros ya no necesitan la ventana abierta. El avance está en la bandeja de tareas, arriba, y la campana te avisa al terminar.',
            '- **Hasta 50.000 filas por archivo**, con su **Deshacer**.',
            '- **Datos que no se pueden leer**: te muestra cada uno con su fila y eliges si la fila entra sin ese dato o queda afuera.',
            '- **Filas por corregir**: las descargas en un archivo con el motivo, las arreglas y las vuelves a subir.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.526-busca-como-lo-ves',
        version: '0.1.526',
        date: '2026-12-23',
        kind: 'improvement',
        title: 'Busca como lo ves, en tablas más rápidas',
        summary:
            'Escribe «Pagada», el nombre de una persona, «1.500.000» o «15/03/2026» y aparece el registro, con el campo donde coincidió.',
        media: { illustration: 'pp-buscar' },
        body: [
            '- **Buscador de arriba y de cada lista**: encuentra también por opciones, personas, montos, fechas y número de registro («#28»).',
            '- **Tablas con muchas columnas** y grupos con cientos de registros: se mueven sin trabarse.',
            '- **Vista agrupada**: reordena columnas arrastrando el título y suma registros al grupo con **Ver más**.',
            '- **Imprimir una lista** (Ctrl+P): sale toda la tabla cargada, no sólo lo que se ve.',
            '- **Filtros en un solo renglón**, y en el celular el filtro y el buscador comparten la fila.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.526-revision-de-accesos',
        version: '0.1.526',
        date: '2026-12-23',
        kind: 'feature',
        title: 'Revisa quién ve qué',
        summary:
            'En una pantalla: qué puede hacer cada persona en cada lista, qué tienen tus invitados y qué está abierto hacia afuera. Y lo recortas ahí mismo.',
        media: { illustration: 'equipo-list-levels' },
        body: [
            '- **Tu equipo**: elige a una persona, un equipo o un rol y mira su acceso lista por lista, con el motivo.',
            '- **Ver como**: comprueba qué registros y campos alcanza, sin entrar con su cuenta.',
            '- **Invitados** y **Hacia afuera**: lo que compartiste con gente de afuera y todo lo que se abre con un enlace.',
            '- Está en **Ajustes → Revisión de accesos**. Cada cambio queda en el registro de actividad.',
        ].join('\n'),
        action: { label: 'Revisar accesos', href: '/settings?s=accesos' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.526-quien-esta-aqui',
        version: '0.1.526',
        date: '2026-12-23',
        kind: 'feature',
        title: 'Mira quién más está en el registro',
        summary:
            'Arriba ves a las personas que lo tienen abierto y, en cada campo, quién lo está editando. También en tableros y automatizaciones.',
        media: { illustration: 'ficha-comentarios' },
        body: [
            '- **Personas en el registro**: sus iniciales aparecen junto al título, y el campo que alguien está cambiando lo dice.',
            '- **Menciones que sí llegan**: si escribes @ y esa persona no puede ver el registro, te avisa antes de enviar y puedes darle acceso ahí mismo.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.527-buscar-vinculados',
        version: '0.1.527',
        date: '2026-12-23',
        kind: 'improvement',
        title: 'La búsqueda también mira los registros vinculados',
        summary: 'Escribe el nombre de un cliente y aparecen sus facturas, sus pedidos y todo lo que tenga vinculado.',
        media: { illustration: 'pp-buscar' },
        body: [
            '- **En cada lista y en el buscador de arriba**: encuentra por el nombre del registro vinculado y por los campos que traes de su lista.',
            '- **Combina palabras**: «acme pagada» trae las facturas pagadas del cliente Acme.',
            '- El buscador de arriba te dice por qué apareció («Cliente: Acme») y pone primero al cliente.',
            '- Cada persona busca sólo por lo que puede ver.',
        ].join('\n'),
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.528-menu-lateral',
        version: '0.1.528',
        date: '2026-12-24',
        kind: 'feature',
        title: 'El menú de la izquierda, a tu gusto',
        summary: 'Quita lo que no usas, agrega listas, tableros o enlaces, ordénalo y elige con qué pantalla abre la app.',
        media: { illustration: 'pp-menu' },
        body: [
            '- **Más → Personalizar el menú**, al final del menú. También con clic derecho sobre cualquier ícono.',
            '- **Agrega lo que más usas**: una lista, un tablero o un enlace con su ícono, como tu correo web o el banco.',
            '- **Pantalla de inicio**: que la app abra en tu tablero, en Mi trabajo o en una lista.',
            '- **Para todo el equipo**: quien administra arma el menú de la empresa y cada persona ajusta el suyo.',
            '- Lo que quites sigue en **Más** y con Ctrl+K. En el celular, lo que agregues sale en **Más**.',
        ].join('\n'),
        action: { label: 'Personalizar el menú', href: '/settings?s=menu' },
    },
    {
        key: 'v0.1.529-modulos',
        version: '0.1.529',
        date: '2026-12-24',
        kind: 'feature',
        title: 'Deja a la vista sólo lo que tu empresa usa',
        summary: 'Quien administra apaga la tienda, las citas, los agentes o la firma, y dejan de verse para todo el equipo.',
        media: { illustration: 'empresa-modulos' },
        body: [
            '- **Ajustes → Empresa → Módulos**: apaga uno por uno o toca **Dejar sólo lo que usamos**.',
            '- **No se borra ni se detiene nada**: un formulario publicado sigue recibiendo respuestas. Al volver a encenderlo, todo está como estaba.',
            '- **Tu modo claro u oscuro va contigo**: se guarda en tu cuenta y vale en todos tus dispositivos. Está en **Ajustes → Apariencia**, con el nuevo **Automático**.',
            '- **El portal de tus clientes, con más estilo**: elige Limpia, Ejecutiva o Destacada en el editor del portal. Los portales que ya tenías siguen igual.',
            '- **Menús más cortos**: al hacer clic derecho en una celda, cortar, copiar, pegar y borrar están arriba, en botones.',
        ].join('\n'),
        action: { label: 'Ver Ajustes', href: '/settings' },
    },
];
