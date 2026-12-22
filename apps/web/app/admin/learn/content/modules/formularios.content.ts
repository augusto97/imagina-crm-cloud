import type { LearnArticle } from '../types';

export const articles: LearnArticle[] = [
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-que-son',
        route: '/lists',
        related: ['formularios-constructor', 'formularios-publicar', 'formularios-automatizar', 'agenda-que-es'],
        blocks: [
            {
                t: 'p',
                md: 'Un **formulario** es una página pública que cualquier persona puede llenar desde su celular o su computadora, sin tener cuenta en la app. Cada vez que alguien lo envía, la respuesta llega **sola** como un **registro nuevo** en una de tus listas: no hay que copiar nada de un correo a una hoja de cálculo, ni pasar datos a mano.\n\nPor ejemplo, una clínica veterinaria publica el formulario «Pide tu cita» en su Instagram; cada respuesta aparece en la lista **Solicitudes** con el nombre del dueño, la mascota, el teléfono y el motivo, lista para que la recepción la atienda.',
            },
            { t: 'anim', key: 'form-hero', caption: 'Alguien llena el formulario en su celular y la respuesta aparece como una fila nueva en la lista.' },
            { t: 'h', text: 'Para qué lo usan los negocios' },
            {
                t: 'cards',
                items: [
                    { icon: 'Inbox', title: 'Contacto y cotizaciones', md: 'El botón «Escríbenos» de tu sitio crea un prospecto en **Oportunidades** con lo que pidió y de dónde llegó.', tone: 'blue' },
                    { icon: 'Ticket', title: 'Solicitudes de soporte', md: 'Tus clientes reportan un problema con foto adjunta y nace un ticket con prioridad y estado.', tone: 'rose' },
                    { icon: 'Users', title: 'Inscripciones con cupo', md: 'Un taller de cocina con 30 cupos: el formulario se cierra solo al llegar a 30 respuestas.', tone: 'mint' },
                    { icon: 'Star', title: 'Encuestas de satisfacción', md: 'Calificación con estrellas y comentarios que después sumas y promedias en un tablero.', tone: 'amber' },
                    { icon: 'Briefcase', title: 'Hojas de vida', md: 'Los candidatos suben su PDF y quedan en la lista **Candidatos** de la vacante.', tone: 'violet' },
                    { icon: 'ClipboardList', title: 'Pedidos y reservas', md: 'Un restaurante recibe pedidos para eventos con fecha, número de personas y menú elegido.', tone: 'cyan' },
                ],
            },
            { t: 'h', text: 'Cómo se crea el primero' },
            {
                t: 'p',
                md: 'Los formularios viven **dentro de cada lista**, porque cada respuesta se guarda en esa lista. Si quieres recibir solicitudes de soporte, el formulario va en la lista **Tickets**; si quieres recibir prospectos, en **Oportunidades**.',
            },
            {
                t: 'steps',
                items: [
                    'Abre la lista que va a recibir las respuestas y toca **Configurar lista** (arriba a la derecha).',
                    'Entra a la pestaña **Formularios**.',
                    'Toca **Nuevo formulario**. Se abre la galería de **plantillas** (contacto, cotización, encuesta, inscripción, soporte…). Si prefieres arrancar con **todos los campos que se pueden preguntar** ya puestos, elige **Con los campos de la lista**.',
                    'Se abre el constructor a pantalla completa: saca las preguntas que no quieras hacer, cambia los textos y revisa la vista previa.',
                    'Toca **Guardar** y, cuando esté listo, enciende el interruptor **Sin publicar** para que pase a **Publicado**.',
                    'Copia el enlace con **Compartir** y mándalo por WhatsApp, ponlo en tus redes o insértalo en tu página web.',
                ],
            },
            { t: 'demo', key: 'form-crear', caption: 'Crear un formulario en la lista de tickets y abrir el constructor.', fallback: 'form-builder' },
            { t: 'h', text: 'Empezar desde una plantilla' },
            { t: 'anim', key: 'form-templates', caption: 'Se elige «Pide tu cotización»: la app propone qué campo guarda cada respuesta y crea el que falta.' },
            {
                t: 'p',
                md: 'Una plantilla trae el formulario **completo**: las preguntas con su forma (botones, tarjetas, escala, Sí o No), los pasos, las preguntas que aparecen según otra respuesta, los mensajes del final y un diseño. Como cada respuesta se guarda en un campo de tu lista, al elegirla la app te pregunta **dónde se guarda cada respuesta**:',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Un campo que ya tienes', what: 'La app lo propone sola cuando el nombre y el tipo encajan («Correo» para el correo). Puedes elegir otro de la lista.' },
                    { name: '+ Crear el campo', what: 'Si la lista no tiene uno que sirva, lo crea con el tipo y las opciones de la plantilla (por ejemplo, «Servicio» con sus cuatro opciones).', tip: 'Crear campos necesita poder administrar los campos de la lista.' },
                    { name: 'No preguntarlo', what: 'Sólo en lo que la plantilla marca como opcional: esa pregunta no se incluye, y lo que dependía de ella tampoco.' },
                ],
            },
            {
                t: 'cards',
                items: [
                    { icon: 'Mail', title: 'Contacto', md: 'Nombre, correo, teléfono y mensaje: el de la página de contacto.', tone: 'blue' },
                    { icon: 'Receipt', title: 'Pide tu cotización', md: 'En dos pasos; pide el NIT sólo si es una empresa y guarda el avance.', tone: 'violet' },
                    { icon: 'Star', title: 'Encuesta NPS', md: 'Del 0 al 10, una pregunta por pantalla, y el porqué según la nota.', tone: 'mint' },
                    { icon: 'CalendarCheck', title: 'Inscripción a un evento', md: 'Asistente, acompañantes y preferencia de comida.', tone: 'amber' },
                    { icon: 'Headphones', title: 'Solicitud de soporte', md: 'Tipo de problema, urgencia, detalle y capturas de pantalla.', tone: 'rose' },
                    { icon: 'Briefcase', title: 'Postulación a un empleo', md: 'Datos, cargo, experiencia y hoja de vida; se puede terminar después.', tone: 'violet' },
                    { icon: 'UserCheck', title: 'Datos del cliente', md: 'Documento, contacto, dirección y cumpleaños para tener la base al día.', tone: 'cyan' },
                    { icon: 'Target', title: 'Test con puntaje', md: 'Tres preguntas que suman puntos y un final distinto según el resultado.', tone: 'amber' },
                    { icon: 'ShoppingCart', title: 'Pedido de un producto', md: 'Producto, cantidad, entrega y forma de pago.', tone: 'rose' },
                ],
            },
            { t: 'h', text: 'La lista de formularios de cada lista' },
            {
                t: 'p',
                md: 'Una misma lista puede tener **varios formularios**: uno corto para el sitio web, otro más completo para clientes empresariales, otro para una campaña puntual. Todos guardan en la misma lista. En **Configurar lista → Formularios** ves cada uno con su estado y sus números:',
            },
            {
                t: 'settings',
                title: 'Lo que ves en cada formulario',
                rows: [
                    { name: 'Publicado / Sin publicar', what: 'Si el enlace está recibiendo respuestas o no. Uno sin publicar responde «no disponible».', tip: 'Puedes dejarlo sin publicar mientras lo armas: nadie lo ve.' },
                    { name: 'Preguntas · respuestas', what: 'Cuántas preguntas visibles tiene, cuántas respuestas llegaron en total y cuándo llegó la última.', tip: 'Si la última respuesta es de hace semanas, revisa que el enlace siga en tu sitio.' },
                    { name: 'Duplicar', what: 'Crea una copia con las mismas preguntas, el diseño y los ajustes. Nace sin publicar, con su propio enlace y sin respuestas, y se abre en el constructor.', tip: 'Sirve para tener una versión para una landing o una campaña (con su propia etiqueta de conversión o su página de gracias) sin armarla de cero.' },
                    { name: 'Editar', what: 'Abre el constructor para cambiar preguntas y ajustes.' },
                    { name: 'Copiar enlace', what: 'Copia la dirección pública del formulario (sólo si está publicado).' },
                    { name: 'Abrir', what: 'Abre el formulario en otra pestaña, tal como lo ve quien responde.' },
                    { name: 'Publicar', what: 'Aparece en los que están sin publicar: lo pone en línea sin entrar al constructor.', tip: 'Está apagado si el formulario no tiene ninguna pregunta.' },
                    { name: 'Eliminar', what: 'Borra el formulario (pide confirmación): el enlace deja de funcionar. Los registros que ya llegaron se conservan.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Qué se puede preguntar',
                md: 'Texto, texto largo, número, moneda, selección (una o varias opciones), fecha, fecha y hora, casilla, correo, enlace, teléfono con indicativo, calificación con estrellas, porcentaje, duración, archivos y equipo. Las **personas del equipo**, las **relaciones** con otras listas y los **campos calculados** no se preguntan en un formulario público: esos los completa tu equipo o una automatización.',
            },
            {
                t: 'example',
                title: 'Una ferretería que recibe cotizaciones',
                md: 'Ferretería El Tornillo, en Pereira, tenía su WhatsApp lleno de «¿cuánto vale…?». Creó en **Oportunidades** el formulario «Pide tu cotización» con nombre, empresa, teléfono, qué necesita y una foto opcional. Lo puso en su perfil de Instagram y en su sitio. Ahora cada pedido aparece en el tablero de ventas en la etapa **Nuevo**, con el origen marcado, y una automatización le avisa al vendedor de turno.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Quién puede crearlos',
                md: 'Crear y editar formularios lo hace quien administra la lista (o un rol con el permiso de formularios). Si no ves la pestaña **Formularios**, pídele acceso a un administrador. Las listas que llena una tienda en línea no pueden tener formularios, porque sus registros nacen en la tienda.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Quien responde necesita una cuenta?', a: 'No. El formulario es público: lo abre cualquiera con el enlace, sin registrarse ni iniciar sesión.' },
                    { q: '¿Cuántos formularios puedo tener?', a: 'Los que necesites, en cada lista. Cada respuesta cuenta como un registro dentro del límite de registros de tu plan.' },
                    { q: '¿Qué pasa si el plan llegó al límite de registros?', a: 'El formulario deja de aceptar respuestas hasta que liberes espacio o cambies de plan. Si la empresa está en solo lectura por un pago pendiente, también se cierra.' },
                    { q: '¿Puedo cambiar el formulario después de publicarlo?', a: 'Sí. Edítalo y toca **Guardar**: el cambio se ve al instante en el mismo enlace, y lo que ya llegó no se toca.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Ver el recorrido de formularios', tour: 'forms' },
                    { label: 'Siguiente: el constructor', article: 'formularios-constructor' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-constructor',
        route: '/lists',
        related: ['formularios-que-son', 'formularios-condiciones-pasos', 'formularios-ajustes'],
        blocks: [
            {
                t: 'p',
                md: 'El constructor es la pantalla donde armas el formulario. Se abre a pantalla completa y tiene **tres zonas**: a la izquierda **todo lo que tiene el formulario** en el orden en que se ve, en el centro **la página real** que verá quien responde, y a la derecha el panel de lo que elegiste. **Todo lo que se ve se puede tocar**: una pregunta, pero también el logo, el título, la descripción, el botón o el fondo. Lo que ves en el centro es exactamente lo que se publica.',
            },
            { t: 'anim', key: 'form-builder', caption: 'Agregar una pregunta desde los campos de la lista, elegirla en la vista previa y marcarla como obligatoria.' },
            { t: 'h', text: 'Toca cualquier parte para editarla' },
            {
                t: 'p',
                md: 'No hace falta saber dónde está cada ajuste: toca en la vista previa lo que quieres cambiar —el título, el logo, una pregunta, el botón, el fondo— y a la derecha aparece su panel. Arriba dice qué es y, si se puede ocultar, trae **Mostrar** con su interruptor. Debajo, dos pestañas: **Contenido** (qué dice) y **Estilo** (sus colores, tamaño y fuente).',
            },
            { t: 'anim', key: 'form-click-edit', caption: 'Tocar el título: aparece su panel, se le cambia el color y con el ojo se oculta.' },
            { t: 'h', text: 'Las tres zonas de la pantalla' },
            {
                t: 'settings',
                title: 'Lo que hay en cada zona',
                rows: [
                    { name: 'Barra de arriba', what: 'El nombre del formulario, el interruptor **Publicado / Sin publicar**, **Deshacer** y **Rehacer**, el botón de modo claro u oscuro, **Compartir** y **Guardar**.', tip: 'El nombre de arriba es interno: sólo lo ve tu equipo. Lo que lee el público es el **Título** de los ajustes.' },
                    { name: 'Pestaña Contenido', what: 'Todo lo que tiene el formulario, en orden: el **Encabezado** (logo, título, descripción, franja de color, portada y bienvenida), las **Preguntas** por página, lo que va **Al enviar** (avance, verificación, autorización de datos, botón y pantalla de agradecimiento) y el **Marco y fondo** (tarjeta y fondo). Cada bloque tiene su color y un dibujito de en qué parte de la página está. Cada fila se toca para editarla; al pasar el mouse aparece el ojo para ocultarla. Debajo de las preguntas, **Agregar pregunta o contenido**.', tip: 'Para quitar el título o la franja de color, toca el ojo de su fila. Lo oculto queda al pie del bloque, en **Ocultos**: tócalo para que vuelva.' },
                    { name: 'Pestañas Diseño, Lógica y Ajustes', what: '**Diseño**: plantillas y temas guardados, y a la derecha los colores, fuentes y tamaños de todo el formulario. **Lógica**: saltos, pantallas finales y puntaje. **Ajustes**: lo que no se ve en el formulario, en grupos (General, Bienvenida, Al enviar, Correo de quien responde, Cupos y cierre, Guardar el avance, Cobrar o suscribir, Registros, Seguridad y datos, Medir conversiones).' },
                    { name: 'Vista previa (centro)', what: 'La página real. Toca cualquier parte para editarla: al pasar el mouse se ve su nombre. Arriba a la derecha cambias entre **Computadora**, **Celular** e **Insertado en tu sitio**.', tip: 'Revisa siempre la vista de celular: casi todas las respuestas llegan desde un teléfono.' },
                    { name: 'Panel derecho', what: 'El panel de lo que elegiste, con dos pestañas: **Contenido** (qué dice y si se muestra) y **Estilo** (sus colores, tamaños y fuente). Sin nada elegido, te invita a tocar algo.' },
                ],
            },
            { t: 'h', text: 'Agregar, quitar y ordenar preguntas' },
            {
                t: 'steps',
                items: [
                    'En **Contenido**, toca **Agregar pregunta o contenido** y elige un campo de la lista: la pregunta aparece debajo de la que tengas elegida (o al final).',
                    'Para sumar un título que separe bloques («Datos de la empresa») toca **Título de sección**; para una aclaración larga, **Texto o aclaración**.',
                    'En **Contenido**, arrastra cada pregunta por su asa hasta el lugar que quieras (o usa las flechas **Subir** y **Bajar**).',
                    'Para sacar una pregunta, elígela y toca **Quitar del formulario** al final de su panel. El campo sigue existiendo en la lista; sólo deja de preguntarse.',
                    'Toca **Guardar**. Mientras no guardes, el formulario publicado sigue como estaba.',
                ],
            },
            { t: 'h', text: 'Las opciones de cada pregunta' },
            {
                t: 'p',
                md: 'Toca una pregunta en la vista previa (o en **Contenido**) y el panel derecho muestra sus opciones. Cada pregunta dice arriba **Se guarda en el campo** y el nombre del campo de la lista donde cae la respuesta. En **Contenido** está lo que pregunta; en **Estilo**, su ancho, si se ve la etiqueta y lo que vale para todas las preguntas (colores, tamaño, campos y opciones).',
            },
            {
                t: 'settings',
                title: 'Opciones de una pregunta',
                rows: [
                    { name: 'Pregunta', what: 'El texto que ve quien responde. Vacío = el nombre del campo.', tip: 'Escríbela como la dirías en voz alta: «¿A qué correo te respondemos?» en vez de «Email».' },
                    { name: 'Ayuda', what: 'Una línea más chica que aparece debajo de la pregunta (en preguntas lado a lado, debajo del campo para que queden alineadas). Vacío = sin ayuda: la descripción interna del campo no se muestra sola; «Usar la descripción del campo» la copia si la quieres.', tip: 'Úsala para aclarar el formato: «Con indicativo, por ejemplo +57 300 123 4567».' },
                    { name: 'Texto de ejemplo', what: 'Lo que se ve dentro de la casilla vacía, en gris, antes de escribir.' },
                    { name: 'Cómo se pregunta', what: 'La forma de la pregunta, según el tipo de campo: en una selección **Botones**, **Tarjetas**, **Lista desplegable** o **Lista con buscador**; en un número una **Escala** o un **Deslizador**; en una casilla **Sí** y **No**; en archivos una **Firma**.', tip: 'Lo explicamos en «Escalas, Sí o No, firma, matriz y más formas de preguntar».' },
                    { name: 'Tipos de archivo', what: 'Sólo en preguntas de archivo: cualquier archivo, imágenes, PDF, imágenes o PDF, o documentos (PDF, Word, Excel, texto).', tip: 'Los programas y las páginas web nunca se aceptan. Cada archivo puede pesar hasta 20 MB.' },
                    { name: 'Obligatoria', what: 'No deja enviar sin responderla. Si la lista exige ese campo, ya viene marcada y no se puede apagar.' },
                    { name: 'Oculta: se completa desde la dirección', what: 'La pregunta no se muestra; su valor llega en el enlace. Sirve para saber de dónde vino cada respuesta.', tip: 'Lo explicamos en detalle en «Preguntas que aparecen solas, formularios por pasos y datos ocultos».' },
                    { name: 'Mostrar sólo si…', what: 'La pregunta aparece únicamente cuando otra respuesta cumple una condición.' },
                ],
            },
            { t: 'demo', key: 'form-crear', caption: 'Elegir una pregunta, cambiar su texto y cómo se eligen sus opciones.', fallback: 'form-builder' },
            {
                t: 'callout',
                tone: 'warn',
                title: 'El aviso amarillo de los campos obligatorios',
                md: 'Si la lista exige un campo (por ejemplo **Asunto** en Tickets) y el formulario puede llegar sin él —porque no está, está oculto o tiene condición—, los ajustes muestran el aviso **La lista exige…**. Esas respuestas no se podrían guardar. Agrega esa pregunta visible y sin condición, o quítale el «obligatorio» al campo en la lista.',
            },
            { t: 'h', text: 'Títulos y textos para guiar a la persona' },
            {
                t: 'p',
                md: 'Un formulario largo se responde mejor si está dividido en bloques con nombre. Un **Título de sección** («Tus datos», «Sobre el evento») ordena la vista; un **Texto o aclaración** explica algo importante antes de una pregunta: «Si eres empresa, ten a mano el RUT». En el texto, una línea en blanco separa párrafos.',
            },
            {
                t: 'example',
                title: 'Una academia de inglés',
                md: 'English House, en Medellín, armó «Inscripción a cursos» en su lista **Estudiantes**: un título «Tus datos» (nombre, documento, celular, correo), otro «Tu nivel» con una selección de botones (Básico, Intermedio, Avanzado) y un texto que dice «Si no conoces tu nivel, te hacemos una prueba gratis», y al final la pregunta de archivo «Certificado anterior (opcional)» que acepta **Imágenes o PDF**.',
            },
            { t: 'h', text: 'Deshacer, guardar y salir' },
            {
                t: 'keys',
                items: [
                    { keys: ['Ctrl', 'Z'], what: 'Deshacer el último cambio del formulario.' },
                    { keys: ['Ctrl', 'Shift', 'Z'], what: 'Rehacer (también Ctrl + Y).' },
                ],
            },
            {
                t: 'p',
                md: 'Si intentas cerrar con cambios sin guardar, la app te pregunta **¿Salir sin guardar?** para que no pierdas nada por error. En el celular el constructor se divide en pestañas: **Contenido**, **Lógica**, **Vista previa**, **Diseño** y **Ajustes**; al tocar algo se abre su panel a pantalla completa con **Volver**.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo preguntar algo que no es un campo de la lista?', a: 'Cada pregunta guarda su respuesta en un campo. Si necesitas una pregunta nueva, primero crea el campo en **Configurar lista → Campos** (o con «+ Agregar columna» en la tabla) y después agrégalo al formulario.' },
                    { q: '¿Cambiar el texto de la pregunta cambia el nombre del campo?', a: 'No. El texto de la pregunta es sólo del formulario; en la lista el campo conserva su nombre.' },
                    { q: '¿Y si renombro o reordeno los campos de la lista?', a: 'El formulario no se rompe: cada pregunta apunta al campo, no a su nombre.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: formas de preguntar', article: 'formularios-tipos-pregunta' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-tipos-pregunta',
        route: '/lists',
        related: ['formularios-constructor', 'formularios-condiciones-pasos', 'formularios-diseno'],
        blocks: [
            {
                t: 'p',
                md: 'Cada pregunta del formulario guarda su respuesta en un campo de la lista, pero **cómo se pregunta** lo eliges tú. Un mismo campo numérico puede ser una casilla para escribir, una **escala del 0 al 10** o un **deslizador**; una casilla puede ser dos botones **Sí** y **No**; un campo de archivos puede pedir una **firma** dibujada con el dedo. Para quien responde es más rápido y para ti los datos llegan limpios.',
            },
            { t: 'anim', key: 'form-question-types', caption: 'Una escala del 0 al 10, Sí o No, un deslizador, una matriz y una firma, respondidas una por una.' },
            { t: 'h', text: 'Dónde se cambia' },
            {
                t: 'steps',
                items: [
                    'Abre el formulario en **Configurar lista → Formularios** y toca la pregunta en la vista previa.',
                    'Arriba del panel derecho, en **Cómo se pregunta**, elige la forma. Sólo aparecen las que sirven para ese tipo de campo.',
                    'Completa lo que pide cada forma (los números de la escala, los textos de los botones, las opciones para ordenar) y revisa el resultado en la vista previa, en computadora y en celular.',
                    'Toca **Guardar**.',
                ],
            },
            { t: 'h', text: 'Las formas de preguntar, una por una' },
            {
                t: 'settings',
                title: 'Qué hace cada una y para qué campo sirve',
                rows: [
                    { name: 'Escala de botones (como el NPS)', what: 'Botones numerados de un extremo al otro, con un texto en cada punta («Nada probable» · «Muy probable»). Para campos de número, calificación o porcentaje.', tip: 'Elige un ejemplo listo: **NPS (0 a 10)**, **1 a 5**, **1 a 10** o **Acuerdo (1 a 5)**. Una escala tiene como mucho 11 botones.' },
                    { name: 'Deslizador', what: 'Se arrastra un control entre el mínimo y el máximo, y el valor se ve mientras se mueve. Para número, moneda, porcentaje o calificación.', tip: 'Sirve para «presupuesto aproximado» o «qué tan urgente es». Hasta que la persona lo mueve no hay respuesta.' },
                    { name: 'Botones «Sí» y «No»', what: 'Dos botones grandes para un campo de casilla. A diferencia de la casilla, «No» también cuenta como respuesta.', tip: 'Por eso sirve en una pregunta obligatoria. Puedes cambiar el texto de cada botón («Claro», «Todavía no»).' },
                    { name: 'Firma', what: 'Un recuadro donde la persona firma con el dedo o el mouse. Se guarda como una imagen en el campo de archivos.', tip: 'Útil para aceptar condiciones, autorizar un servicio o firmar el recibido de un pedido.' },
                    { name: 'Lista con buscador', what: 'Para selecciones con muchas opciones: la persona escribe y elige. En el celular no ocupa la pantalla entera.', tip: 'Ideal para ciudades, productos o sedes.' },
                    { name: 'Ordenar opciones', what: 'La persona ordena una lista de la más a la menos importante, arrastrando o con las flechas. En un campo de varias opciones ordena las opciones del campo; en un campo de texto, las que escribas.', tip: 'En un campo de texto se guarda así: «1. Precio · 2. Calidad · 3. Rapidez».' },
                    { name: 'Botones, tarjetas o lista desplegable', what: 'Para selecciones: todas las opciones a la vista como botones o tarjetas (con foto, si quieres), o una lista que se despliega.', tip: 'El diseño de los botones y las tarjetas se ajusta en la pestaña **Diseño**.' },
                ],
            },
            { t: 'h', text: '«Otro» con un espacio para escribir' },
            {
                t: 'p',
                md: 'En una pregunta de selección toca **Agregar «Otro» con un espacio para escribir**. Si la persona elige «Otro», aparece una casilla para que escriba cuál, y eso se guarda en un **campo de texto** de la lista (la app te ofrece crear uno, por ejemplo «Canal (otro)»). Así la opción «Otro» no se pierde en un mar de respuestas sin explicar.',
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Para qué sirve',
                md: 'En «¿Cómo nos conociste?» con las opciones Instagram, Google y Recomendación, «Otro» deja escribir «Feria de emprendimiento». Si muchas personas escriben lo mismo, ya sabes qué opción te falta agregar.',
            },
            { t: 'h', text: 'Una matriz para calificar varios aspectos a la vez' },
            {
                t: 'p',
                md: 'La **matriz** junta varias preguntas en una tabla: cada **fila** es un aspecto y cada **columna** una respuesta posible. En **Contenido** toca **Agregar pregunta o contenido** y elige **Matriz**; después elige qué campos van como filas y qué columnas usar. Cada fila guarda su respuesta en **su propio campo** de la lista, así después puedes filtrar, agrupar o promediar cada aspecto por separado.',
            },
            {
                t: 'settings',
                title: 'Ajustes de la matriz',
                rows: [
                    { name: 'Pregunta y ayuda', what: 'El texto que va arriba de la tabla, por ejemplo «¿Cómo calificas cada aspecto?».' },
                    { name: 'Filas', what: 'Un campo por fila: selección, varias opciones, calificación, número o porcentaje. Puedes cambiar el texto de cada fila y ordenarlas.', tip: 'Un campo que ya está en otra pregunta del formulario no se puede usar como fila: cada campo se pregunta una sola vez.' },
                    { name: 'Columnas', what: 'Las respuestas posibles. Hay ejemplos listos (**Malo · Regular · Bueno · Excelente**, **Nunca · A veces · Siempre**, **1 a 5**) o puedes usar las opciones del primer campo.', tip: 'Si a un campo le falta una de las columnas, la app te avisa y te ofrece agregarle esa opción.' },
                    { name: 'Obligatoria', what: 'No deja enviar sin responder todas las filas.' },
                ],
            },
            {
                t: 'example',
                title: 'Una encuesta de satisfacción en un restaurante',
                md: 'Sabor de Casa, en Cali, deja un QR en cada mesa que abre «¿Cómo te atendimos?»: una escala **NPS (0 a 10)** en el campo **Recomendación**, una matriz con **Atención**, **Rapidez** y **Limpieza** en las columnas **Malo · Regular · Bueno · Excelente**, y **«¿Volverías?»** con los botones **Sí** y **No**. Con una condición, la pregunta «¿Qué podemos mejorar?» aparece sólo si la atención fue «Malo». En el tablero ve el promedio de cada aspecto por semana.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Las condiciones también miran la matriz',
                md: 'En **Mostrar sólo si…** de otra pregunta puedes elegir una fila de la matriz: por ejemplo, mostrar «¿Qué pasó?» sólo a quien calificó la rapidez como «Malo». Lo explicamos en «Preguntas que aparecen solas, formularios por pasos y datos ocultos».',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Necesito crear campos nuevos para usar estas formas?', a: 'No. Son otra forma de preguntar los campos que ya tienes: un campo de número puede ser una escala, una casilla puede ser Sí o No. Sólo la matriz y «Otro» usan un campo por cada respuesta.' },
                    { q: '¿Qué pasa si la escala va del 0 al 10 y el campo es una calificación de 5 estrellas?', a: 'La escala nunca pasa de lo que acepta el campo: en una calificación de 5 estrellas la escala llega hasta 5.' },
                    { q: '¿Estas formas se ven en la agenda de citas?', a: 'En los datos que pide la agenda se usan las formas básicas (lista, botones y casillas). Las escalas, la firma y la matriz son de los formularios.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: condiciones y pasos', article: 'formularios-condiciones-pasos' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-condiciones-pasos',
        route: '/lists',
        related: ['formularios-constructor', 'formularios-publicar', 'formularios-automatizar'],
        blocks: [
            {
                t: 'p',
                md: 'Un buen formulario sólo pregunta lo necesario. Con tres herramientas lo logras: **preguntas condicionales** que aparecen según otra respuesta, **saltos de página** para responder por pasos, y **preguntas ocultas** que se llenan solas desde el enlace (para saber, por ejemplo, si la persona llegó desde Instagram o desde Facebook).',
            },
            { t: 'anim', key: 'form-conditional', caption: 'Al elegir «Empresa», aparece la pregunta del NIT; con «Persona», no.' },
            { t: 'h', text: 'Preguntas que aparecen según otra respuesta' },
            {
                t: 'steps',
                items: [
                    'Elige la pregunta que quieres mostrar sólo a veces (por ejemplo **NIT**).',
                    'En su panel, baja hasta **Mostrar sólo si…** y toca **Agregar una condición**.',
                    'En **Pregunta que controla** elige la que decide (por ejemplo **Tipo de cliente**). Tiene que estar **antes** en el formulario.',
                    'Elige la **Comparación** y el **Valor**: «es» → «Empresa».',
                    'Mira la vista previa: la pregunta aparece con una marca de «condicional». Prueba la condición respondiendo en la misma vista previa.',
                ],
            },
            { t: 'demo', key: 'form-condicion', caption: 'Agregar una condición a una pregunta.', fallback: 'form-conditional' },
            {
                t: 'settings',
                title: 'Comparaciones disponibles',
                rows: [
                    { name: 'es / no es', what: 'La respuesta es (o no es) exactamente un valor. En una casilla se elige **Marcada** o **Sin marcar**.' },
                    { name: 'es alguno de', what: 'La respuesta es cualquiera de varias opciones.', tip: 'Ideal para «Muéstralo si el servicio es Instalación o Mantenimiento».' },
                    { name: 'contiene', what: 'El texto escrito incluye una palabra.' },
                    { name: 'es mayor que / es menor que', what: 'Para números, montos y fechas.', tip: '«Si el presupuesto es mayor que 5.000.000, pregunta el cargo de quien decide».' },
                    { name: 'está vacío / tiene respuesta', what: 'Según si la otra pregunta se respondió o no.' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Las condiciones se encadenan',
                md: 'Una pregunta condicional puede controlar a otra. Si la primera desaparece, la que depende de ella también. Y el servidor no le cree al navegador: al recibir la respuesta revisa otra vez qué preguntas tenían que verse, así nadie puede colar datos en preguntas que no correspondían.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Varias reglas y saltos',
                md: 'Con **Otra condición** una pregunta puede depender de varias respuestas a la vez, todas o alguna. Para saltar a otra página, terminar antes o mostrar un mensaje final distinto, usa **Lógica** (arriba del editor): lo explicamos en «Saltos, pantallas finales y respuestas que se recuerdan».',
            },
            { t: 'h', text: 'Formularios por pasos' },
            { t: 'anim', key: 'form-pages', caption: 'Un formulario en tres pasos con barra de progreso.' },
            {
                t: 'p',
                md: 'Si el formulario es largo, divídelo con **Salto de página** (en **Agregar → Contenido**). Lo que viene después de cada salto se muestra en un paso aparte, con «Paso 2 de 3», una barra de progreso y los botones **Anterior** y **Siguiente**.',
            },
            {
                t: 'settings',
                title: 'Cómo se comporta un formulario por pasos',
                rows: [
                    { name: 'Título de la página que empieza aquí', what: 'Opcional en cada salto: «Datos de la empresa», «Tu pedido».' },
                    { name: 'Validación por página', what: 'No se puede pasar a la siguiente sin completar las obligatorias de la página actual.' },
                    { name: 'Páginas vacías', what: 'Una página cuyas preguntas están todas escondidas por sus condiciones se salta sola, y el total de pasos se ajusta.', tip: 'Así puedes tener una página entera sólo para empresas.' },
                    { name: 'En la pestaña Contenido', what: 'Cada salto se ve como un separador con su número de página.' },
                ],
            },
            { t: 'h', text: 'Preguntas ocultas: datos que llegan en el enlace' },
            { t: 'anim', key: 'form-prefill', caption: 'El mismo formulario con «?origen=instagram» en el enlace: el registro llega con el origen marcado.' },
            {
                t: 'p',
                md: 'Una pregunta marcada **Oculta: se completa desde la dirección** no se ve, pero su valor viaja al final del enlace. Por ejemplo, si el campo **Origen** tiene el nombre interno `origen`, el enlace que pones en Instagram termina en `?origen=instagram` y el de Facebook en `?origen=facebook`. Cada respuesta llega con su origen, y en un tablero ves qué canal te trae más clientes.',
            },
            {
                t: 'steps',
                items: [
                    'Agrega al formulario la pregunta del campo que quieres llenar solo (por ejemplo **Origen**) y márcala **Oculta: se completa desde la dirección**.',
                    'En **Ajustes → Medir conversiones**, deja encendida **Completar respuestas desde la dirección**.',
                    'Busca el **nombre interno** del campo en **Configurar lista → Campos** (es la etiqueta del campo en minúsculas y sin espacios, por ejemplo `origen`).',
                    'Arma un enlace por canal: el enlace del formulario + `?origen=instagram`. Para varios datos, únelos con `&`: `?origen=feria&vendedor=ana`.',
                    'En una selección, el valor del enlace tiene que ser el valor interno de la opción (el que ves al editar las opciones del campo).',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Completar desde la dirección también sirve con preguntas visibles: el enlace que mandas a un cliente conocido puede llevar su nombre ya escrito (`?nombre=Ana`), y la persona sólo revisa y envía.',
            },
            {
                t: 'example',
                title: 'Una inmobiliaria con tres canales',
                md: 'Inmobiliaria Horizonte, en Barranquilla, tiene un solo formulario «Quiero visitar este inmueble» en su lista **Interesados**. La primera pregunta es «¿Buscas comprar o arrendar?»; si dice **Comprar**, aparece «¿Ya tienes crédito aprobado?», y si dice **Arrendar**, «¿Tienes codeudor?». Además, cada aviso de su página lleva el enlace con `?inmueble=apto-302&origen=portal`, así cada interesado llega con el inmueble y el canal sin preguntárselo.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Una pregunta puede depender de una que está después?', a: 'No: la pregunta que controla tiene que estar antes. Si la mueves más abajo, la app te lo avisa en el panel.' },
                    { q: '¿Puedo poner una condición sobre un título o un texto?', a: 'Sí. Los títulos de sección y los textos también aceptan **Mostrar sólo si…**, así un bloque completo aparece sólo cuando corresponde.' },
                    { q: '¿Qué pasa si alguien cambia el valor del enlace a mano?', a: 'El valor se valida como cualquier respuesta: si no es una opción válida del campo o tiene un formato equivocado, no se guarda. Usa preguntas ocultas para datos de seguimiento, no para cosas que la persona no debería poder cambiar.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: ajustes del formulario', article: 'formularios-ajustes' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-logica',
        route: '/lists',
        related: ['formularios-condiciones-pasos', 'formularios-tipos-pregunta', 'formularios-ajustes'],
        blocks: [
            {
                t: 'p',
                md: 'Con **Lógica**, arriba del constructor, el formulario se adapta a cada persona: **salta** las páginas que no le corresponden, **termina** con un mensaje distinto según lo que respondió y la **llama por su nombre** en las preguntas que siguen. Todo se ve al instante en la vista previa.',
            },
            { t: 'anim', key: 'form-logic', caption: 'Laura escribe su nombre, elige «Persona», salta la página de la empresa y termina en «¡Gracias, Laura!».' },
            { t: 'h', text: 'Saltar a otra página' },
            {
                t: 'steps',
                items: [
                    'Divide el formulario en páginas con **Salto de página** (en **Agregar → Contenido**). Sin páginas igual puedes terminar antes o elegir la pantalla final.',
                    'Toca **Lógica** arriba. Cada página tiene su bloque «Al terminar la página…».',
                    'Toca **Agregar un salto**, elige la pregunta que decide, la comparación y el valor (por ejemplo **Tipo de cliente** · **es** · **Persona**).',
                    'En **Entonces** elige adónde va: una página de más adelante, **Terminar el formulario** o una pantalla final.',
                    'Prueba el camino respondiendo en la vista previa y toca **Guardar**.',
                ],
            },
            {
                t: 'settings',
                title: 'Cómo funcionan los saltos',
                rows: [
                    { name: 'Orden', what: 'Los saltos de una página se revisan de arriba abajo y gana el primero que se cumple. Si ninguno se cumple, sigue a la página siguiente.', tip: 'Cambia el orden con las flechas de cada salto.' },
                    { name: 'Adónde puede ir', what: 'Sólo hacia adelante: a una página posterior, a terminar el formulario o a una pantalla final. Nunca vuelve a una página anterior.' },
                    { name: 'Qué preguntas deciden', what: 'Las de esa página y las de las páginas anteriores.' },
                    { name: 'Lo escrito en una página saltada', what: 'No se pide, no cuenta en otras condiciones y no se guarda, aunque la persona lo hubiera escrito antes de cambiar su respuesta.', tip: 'Si elige «Empresa», escribe el NIT, vuelve y cambia a «Persona», el NIT no llega a la lista.' },
                    { name: '«Paso 2 de 3»', what: 'La barra de progreso cuenta sólo las páginas por las que pasa esa persona. Si un salto termina el formulario, en esa página ya aparece **Enviar**.' },
                    { name: 'En la computadora', what: 'Con **Lógica** abierta, la columna **Recorrido** de la izquierda muestra el camino completo de un vistazo («Si Edad es menor que 18 → Terminar en «Menores»»); se edita a la derecha, en **Reglas**.' },
                ],
            },
            { t: 'h', text: 'Varias reglas: todas o alguna' },
            {
                t: 'p',
                md: 'Una condición puede tener varias reglas. Toca **Otra condición** y elige si **se tienen que cumplir todas** (y además) o **alguna** (o). Funciona igual en los saltos, en las pantallas finales y en **Mostrar sólo si…** de cada pregunta.',
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Un ejemplo',
                md: 'Muestra «¿Quién decide la compra?» sólo si el **tipo es Empresa** y además **tiene más de 10 empleados**. O termina el formulario si **la edad es menor que 18** o **no acepta las condiciones**.',
            },
            { t: 'h', text: 'Pantallas finales según las respuestas' },
            {
                t: 'steps',
                items: [
                    'En **Lógica**, sección **Pantallas finales**, toca **Agregar una pantalla final**.',
                    'Ponle un nombre que sólo ves tú («Empresas grandes»), el título y el mensaje que verá la persona.',
                    'En **Se muestra si**, agrega su condición (por ejemplo **Empleados** · **es mayor que** · **50**). Sin condición, sólo se muestra si un salto lleva a ella.',
                    'Toca **Ver** para mirarla en la vista previa.',
                ],
            },
            {
                t: 'settings',
                title: 'Qué pantalla ve cada persona',
                rows: [
                    { name: 'Un salto que termina en ella', what: 'Si un salto lleva a una pantalla final, esa es la que se muestra.' },
                    { name: 'La primera que se cumple', what: 'Si no, se revisan las pantallas en orden y gana la primera cuya condición se cumple.', tip: 'Pon arriba la más específica.' },
                    { name: 'La de siempre', what: 'Si ninguna se cumple, se muestra la **Pantalla de agradecimiento** (se edita tocándola en la vista previa o en **Contenido → Al enviar**).' },
                    { name: 'Llevar a una dirección', what: 'Cada pantalla puede abrir otra página (que empiece con https://) en vez de mostrar el mensaje: por ejemplo, la página de pagos sólo para quien pidió el plan de pago.' },
                    { name: 'Con confirmación por correo', what: 'La pantalla que corresponde se muestra cuando la persona abre el enlace del correo.' },
                ],
            },
            { t: 'h', text: 'Recordar respuestas: «Hola, {{nombre}}»' },
            {
                t: 'p',
                md: 'Escribe el nombre de una respuesta entre llaves dentro de cualquier texto del formulario y se reemplaza por lo que la persona respondió, mientras va respondiendo. Debajo de cada texto, **Agregar una respuesta** lo pone por ti.',
            },
            {
                t: 'settings',
                title: 'Cómo se escribe',
                rows: [
                    { name: '{{nombre}}', what: 'La respuesta como la lee una persona: la etiqueta de la opción elegida, «Sí» o «No», y los números con los separadores de tu empresa.' },
                    { name: '{{nombre|amigo}}', what: 'Lo que va después de la barra se muestra si todavía no respondió: «Hola, amigo».' },
                    { name: 'Dónde sirve', what: 'En preguntas, ayudas, títulos de sección y de página, textos, la descripción, el agradecimiento y las pantallas finales.' },
                    { name: 'Qué nombre usar', what: 'El nombre interno del campo. **Lógica** lista los que puedes usar: sólo las preguntas de este formulario.', tip: 'En la vista previa, sin respuestas, se ve «[nombre]» para que sepas dónde irá.' },
                ],
            },
            {
                t: 'example',
                title: 'Cotizaciones de una empresa de aseo',
                md: 'Brillo Total, en Barranquilla, recibe cotizaciones de casas y de oficinas. La primera página pregunta el nombre y si es **Persona** o **Empresa**; un salto lleva a las personas directo a la página de fechas, sin pasar por «Datos de la empresa». Si la empresa tiene más de 50 empleados, termina en «Te llamamos hoy, {{nombre}}»: un asesor la contacta. Al resto le dice «¡Gracias, {{nombre}}! Te enviamos la cotización por correo».',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo volver a una página anterior con un salto?', a: 'No. Los saltos sólo van hacia adelante, así un formulario nunca queda dando vueltas. La persona sí puede volver con el botón **Anterior**.' },
                    { q: '¿Qué pasa si borro una página o una pregunta que usa la lógica?', a: 'Se quitan solos los saltos que salían o llegaban a esa página y las reglas sobre esa pregunta. Si te equivocas, **Deshacer** lo devuelve.' },
                    { q: '¿Recordar respuestas funciona en la agenda de citas?', a: 'No, es de los formularios. En la agenda, los correos ya usan los datos de la cita.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: puntaje y una pregunta por pantalla', article: 'formularios-puntaje' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-puntaje',
        route: '/lists',
        related: ['formularios-logica', 'formularios-tipos-pregunta', 'formularios-ajustes'],
        blocks: [
            {
                t: 'p',
                md: 'Un formulario puede **sumar puntos** según lo que responde cada persona —la nota de un test, qué tan listo está un cliente para comprar, un total—, mostrar el resultado al final y elegir con él la pantalla final o el salto. También puede preguntar **de a una pregunta por pantalla**, como una conversación, y recibir a la persona con una **bienvenida**.',
            },
            { t: 'anim', key: 'form-score', caption: '«3 o más» suma 5 y «Sí» suma 3: el puntaje llega a 8 y la pantalla final dice «¡Excelente! Sacaste 8 puntos».' },
            { t: 'h', text: 'Sumar puntos' },
            {
                t: 'steps',
                items: [
                    'En el constructor, toca **Lógica** arriba y baja hasta **Cálculos y puntaje**.',
                    'Toca **Agregar un cálculo**. Ponle un **Nombre** («Puntaje») y, si quieres, desde cuánto **Empieza**.',
                    'En **Qué suma cada respuesta**, toca cada pregunta y escribe los puntos de cada opción. En una pregunta de número (o una escala), escribe por cuánto se multiplica la respuesta.',
                    'Debajo ves entre cuánto y cuánto puede dar el resultado.',
                    'Toca **Guardar**.',
                ],
            },
            {
                t: 'settings',
                title: 'Qué suma cada tipo de pregunta',
                rows: [
                    { name: 'Selección', what: 'Los puntos de la opción elegida.', tip: 'Una opción sin puntos suma 0; puedes poner números negativos para restar.' },
                    { name: 'Varias opciones', what: 'Se suman los puntos de todas las que eligió.' },
                    { name: 'Sí o No y casillas', what: 'Unos puntos para «Sí» y otros para «No»: el «No» también es una respuesta.' },
                    { name: 'Número, calificación, porcentaje o escala', what: 'La respuesta multiplicada por el factor que elijas: con 1, una escala del 0 al 10 suma lo que eligió.' },
                    { name: 'Lo que no cuenta', what: 'Una pregunta que no se le mostró (por su condición o porque un salto se saltó su página) no suma, aunque tuviera algo escrito.' },
                ],
            },
            { t: 'h', text: 'Usar el resultado' },
            {
                t: 'settings',
                rows: [
                    { name: 'Mostrarlo', what: 'Escribe su nombre entre llaves en cualquier texto: «Sacaste {{puntaje}} puntos». **Agregar una respuesta** también lo ofrece.' },
                    { name: 'Elegir la pantalla final', what: 'En la condición de una pantalla final elige el cálculo: «Puntaje · es mayor que · 7» lleva a «¡Excelente!».' },
                    { name: 'Saltar', what: 'Un salto puede mirar el puntaje que lleva hasta esa página: con menos de 5, pasa directo a la última página.' },
                    { name: 'Guardarlo en la lista', what: 'En **Guardar el resultado en** elige un campo **Número** de la lista que el formulario no pregunte. Así puedes filtrar u ordenar los registros por el puntaje.', tip: 'Si no aparece ninguno, crea el campo en la lista primero.' },
                    { name: 'El nombre entre llaves', what: 'Se arma solo desde el nombre («Puntaje final» → {{puntaje_final}}). Si lo cambias, se cambia también en los textos y en las reglas que lo usan.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'El puntaje de un test no se ve antes de tiempo',
                md: 'Si el resultado sólo aparece al final, quien responde no puede ver en la página cuánto vale cada respuesta: lo calcula el servidor al enviar. Sólo si un salto o un texto de las preguntas lo usa mientras se responde, la página lo va calculando.',
            },
            { t: 'h', text: 'Una pregunta por pantalla' },
            { t: 'anim', key: 'form-conversational', caption: 'Primero la bienvenida y su «Empezar»; cada respuesta pasa sola a la siguiente pregunta hasta el «¡Gracias!».' },
            {
                t: 'p',
                md: 'En **Ajustes → General**, en **Cómo se responde**, elige **Una pregunta por pantalla**. Cada pregunta ocupa la pantalla, con «Pregunta 2 de 5» arriba.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Pasa sola', what: 'Al elegir una opción, una calificación, una escala o Sí/No, pasa a la siguiente. En lo demás, con **Siguiente** o la tecla Enter.' },
                    { name: 'Títulos y textos', what: 'Aparecen junto a la pregunta que sigue; el título de una página, en su primera pregunta.' },
                    { name: 'La lógica sigue igual', what: 'Las condiciones, los saltos, el puntaje y las pantallas finales funcionan igual: las preguntas que no le corresponden ni aparecen.' },
                    { name: 'En el celular', what: 'Es la forma más cómoda de responder en una pantalla chica.' },
                    { name: 'Como un chat', what: 'La tercera opción de **Cómo se responde**: también de a una pregunta, pero como una conversación. La pregunta va en una burbuja, la respuesta en otra y lo ya respondido queda arriba; tocar una respuesta vuelve a esa pregunta.', tip: 'Abierto desde el widget de contacto, el formulario se ve así aunque elijas otra forma.' },
                ],
            },
            { t: 'h', text: 'La bienvenida' },
            {
                t: 'steps',
                items: [
                    'Toca **Bienvenida** en **Contenido → Encabezado** (o abre **Ajustes → Bienvenida**) y enciende **Mostrar una pantalla de bienvenida**.',
                    'Escribe el **Título** (vacío = el del formulario), el **Mensaje** y el **Texto del botón** («Empezar»).',
                    'Si quieres, agrega una **Imagen** y deja marcado **Decir cuánto toma**: la app lo calcula con las preguntas.',
                    'Toca **Ver la bienvenida** para mirarla en la vista previa.',
                ],
            },
            {
                t: 'example',
                title: 'Diagnóstico gratis en un gimnasio',
                md: 'Pulso Fit, en Medellín, pone en su sitio un test de cinco preguntas, una por pantalla, con una bienvenida: «¿Qué tan en forma estás? Toma 1 minuto». Cada respuesta suma puntos; con más de 7, la pantalla final dice «¡Estás listo para el plan avanzado, {{nombre}}!» y ofrece agendar una clase. El puntaje queda en el campo **Nivel** del registro, así el equipo llama primero a los que están más cerca de comprar.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo tener varios cálculos?', a: 'Sí, hasta cinco por formulario: por ejemplo, un puntaje de conocimiento y otro de interés.' },
                    { q: '¿Una pregunta puede aparecer según el puntaje?', a: 'No: «Mostrar sólo si…» mira respuestas. El puntaje decide saltos y pantallas finales, que ocurren al terminar una página o el formulario.' },
                    { q: '¿Qué pasa si borro una pregunta que sumaba puntos?', a: 'Deja de sumar. Si borras un cálculo, se quitan también las reglas que lo miraban.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: estadísticas y guardar el avance', article: 'formularios-estadisticas' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-estadisticas',
        route: '/lists',
        related: ['formularios-puntaje', 'formularios-publicar', 'formularios-condiciones-pasos'],
        blocks: [
            {
                t: 'p',
                md: 'Cada formulario lleva la cuenta de cuántas personas lo **abren**, cuántas **empiezan** a responder y cuántas lo **envían**, hasta qué página llegan y **en qué pregunta lo dejan**. Con eso sabes si el formulario funciona o si hay una pregunta que espanta a la gente. Y para formularios largos, puedes dejar que lo **terminen después**.',
            },
            { t: 'anim', key: 'form-stats', caption: 'De 1.240 visitas, 610 empezaron y 402 lo enviaron; la mayoría de los que se fueron lo dejaron en «Tu teléfono».' },
            { t: 'h', text: 'Abrir las estadísticas' },
            {
                t: 'steps',
                items: [
                    'Ve a **Configurar lista → Formularios** y toca el ícono de **Estadísticas** junto al formulario. Dentro del constructor está el mismo ícono, arriba a la derecha.',
                    'Elige el período: **7 días**, **30 días** o **90 días** (hoy incluido).',
                    'Pasa el mouse (o el dedo) por la gráfica para ver las visitas y los envíos de cada día.',
                ],
            },
            {
                t: 'settings',
                title: 'Qué muestra cada parte',
                rows: [
                    { name: 'Visitas', what: 'Cuántas veces se abrió el formulario. Una misma pestaña cuenta una sola vez aunque la recarguen.' },
                    { name: 'Empezaron', what: 'Cuántos tocaron al menos una pregunta, y qué porcentaje de las visitas son.' },
                    { name: 'Enviaron', what: 'Cuántas respuestas llegaron, y qué porcentaje de los que empezaron.' },
                    { name: 'Tiempo promedio', what: 'Cuánto tardan desde que empiezan hasta que envían.', tip: 'Si alguien dejó la pestaña abierta horas, no cuenta: arruinaría el promedio.' },
                    { name: 'Hasta dónde llegan', what: 'De las visitas, cuántos empezaron, cuántos llegaron a cada página y cuántos lo enviaron. Si el formulario es de una sola página, va de las visitas al envío.' },
                    { name: 'Dónde lo dejan', what: 'La última pregunta que tocaron quienes se fueron sin enviar, de la que más se repite a la que menos.' },
                    { name: 'De dónde llegan', what: 'La campaña del enlace (el utm_source: «facebook-ads», «correo-junio»), el sitio anterior (google.com, instagram.com) o **Directo** si escribieron el enlace o lo abrieron desde una app.', tip: 'Si el formulario está insertado en tu sitio, aparece la página donde está.' },
                    { name: 'Dispositivo', what: 'Cuántas visitas llegaron desde un celular, una tableta o un computador.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Contamos visitas, no personas',
                md: 'Las estadísticas son números sueltos: no se guarda la dirección IP, el nombre ni nada que identifique a quien abrió el formulario. Los números de hoy pueden tardar un par de minutos en aparecer.',
            },
            { t: 'h', text: 'Guardar el avance' },
            { t: 'anim', key: 'form-save-progress', caption: 'Laura pide el enlace por correo, lo abre más tarde y sigue donde quedó, con lo que ya había escrito.' },
            {
                t: 'p',
                md: 'En **Ajustes → Guardar el avance** eliges cómo puede terminarlo alguien que no alcanzó a hacerlo de una vez:',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Recordar lo que van respondiendo en ese dispositivo', what: 'Si cierran la página sin enviar, al volver ven «Tienes respuestas sin enviar de la última vez» con **Continuar** (vuelve a la página donde estaban, con sus respuestas) y **Empezar de nuevo**. Queda sólo en ese navegador, durante 30 días.', tip: 'Apágalo si el formulario se llena en un computador compartido, como el de una recepción o un evento.' },
                    { name: 'Botón «Guardar y seguir después»', what: 'Aparece debajo del formulario. La persona escribe su correo y le llega un enlace para terminarlo en otro momento o en otro dispositivo. El enlace dura 30 días y sale por el correo de la empresa.', tip: 'Si vuelve a guardar desde el mismo enlace, se actualiza el mismo: no le llega otro correo.' },
                ],
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Los archivos y la firma no se guardan',
                md: 'Al seguir después, los archivos adjuntos y la firma hay que volver a subirlos. Todo lo demás —textos, opciones, fechas, números— vuelve tal cual.',
            },
            {
                t: 'example',
                title: 'Una pregunta que espantaba a los clientes',
                md: 'Una constructora de Bogotá veía 900 visitas al mes en su formulario de cotización, pero sólo 120 envíos. En **Dónde lo dejan**, la primera era «Presupuesto aproximado»: mucha gente no sabía qué poner. La hicieron opcional y la pasaron al final; al mes siguiente los envíos subieron a 210. Como el formulario es largo, también encendieron **Guardar y seguir después**: quien está en la obra pide el enlace y lo termina en la noche desde el computador.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Las estadísticas cuentan las respuestas que llegaron antes de esta función?', a: 'Las respuestas sí aparecen en la lista como siempre; las visitas y los abandonos se empiezan a contar desde que se actualizó la app.' },
                    { q: '¿Cuenta mis propias visitas a la vista previa del constructor?', a: 'No: la vista previa no suma. Sí suma si abres el enlace público en otra pestaña.' },
                    { q: '¿Qué pasa con un enlace de «seguir después» cuando ya se envió la respuesta?', a: 'Se borra al enviar. Si lo vuelven a abrir, el formulario les avisa que el enlace venció o ya se usó y pueden empezar de nuevo.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: un enlace para actualizar los datos', article: 'formularios-actualizar' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-actualizar',
        route: '/lists',
        related: ['formularios-estadisticas', 'formularios-publicar', 'formularios-ajustes'],
        blocks: [
            {
                t: 'p',
                md: 'Un formulario también sirve para que un cliente **corrija sus propios datos**: le mandas un enlace, el formulario abre con lo que su registro ya tiene y, al tocar **Guardar cambios**, se actualiza ese mismo registro. No se crea uno nuevo ni tienes que copiar a mano lo que te responda.',
            },
            { t: 'anim', key: 'form-edit-link', caption: 'Ana abre el enlace, ve sus datos ya puestos, cambia el correo y su registro de la lista queda al día.' },
            { t: 'h', text: 'Encenderlo en el formulario' },
            {
                t: 'steps',
                items: [
                    'Abre el formulario en **Configurar lista → Formularios** y toca **Ajustes** arriba.',
                    'En **Actualizar un registro**, enciende **Permitir enlaces para actualizar un registro**.',
                    'Elige cuántos días sirve cada enlace y, si quieres, el mensaje que verá la persona al guardar.',
                    'Publica el formulario: un enlace sólo funciona si el formulario está publicado.',
                ],
            },
            { t: 'h', text: 'Mandar el enlace' },
            {
                t: 'settings',
                rows: [
                    { name: 'Desde la ficha del registro', what: 'Abre **Acciones** (arriba) y toca **Enlace para actualizar**, elige el formulario si tienes varios y toca **Crear y copiar el enlace**. Pégalo en un correo o un mensaje.', tip: 'El botón sólo aparece si algún formulario de la lista tiene los enlaces encendidos y tú puedes editar ese registro.' },
                    { name: 'En una automatización', what: 'En un correo, un WhatsApp o un SMS, usa la variable que aparece en **Actualizar un registro** (se ve como {{formulario.12.enlace}}). Cada registro recibe su propio enlace.', tip: 'Así puedes mandar «¿Tus datos siguen al día?» a todos tus clientes con una automatización programada.' },
                ],
            },
            {
                t: 'settings',
                title: 'Qué se guarda',
                rows: [
                    { name: 'Lo que la persona cambia', what: 'Se guarda en el registro, con su historial en la actividad. Si vacía una pregunta, ese dato queda vacío.' },
                    { name: 'Lo que el formulario no pregunta', what: 'No se toca: tus notas internas y los demás campos del registro quedan como estaban.' },
                    { name: 'Archivos y firma', what: 'La persona ve que ya hay un archivo («Ya tienes: contrato.pdf»). Si no sube uno nuevo, se conserva el que había.' },
                    { name: 'Preguntas ocultas', what: 'No se escriben nunca, aunque vengan en la dirección del enlace.' },
                ],
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Mándalo sólo a quien es dueño de esos datos',
                md: 'Quien tenga el enlace puede ver y cambiar los datos de ese registro mientras el enlace sirva. Si mandaste uno por error o se filtró, toca **Invalidar los enlaces ya enviados** en los ajustes: todos los enlaces anteriores de ese formulario dejan de servir al instante y los nuevos funcionan normal.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Las automatizaciones reaccionan como a cualquier cambio',
                md: 'Guardar desde el enlace es una edición del registro: dispara las automatizaciones de **Cuando se actualiza un registro**, no las de **Cuando se envía un formulario**.',
            },
            {
                t: 'example',
                title: 'Actualizar la base de clientes una vez al año',
                md: 'Una distribuidora de Medellín tenía correos y teléfonos viejos en la mitad de sus clientes. Armó un formulario «Actualiza tus datos» con nombre, correo, teléfono y dirección, encendió los enlaces con 15 días de vigencia y creó una automatización programada que le manda a cada cliente un correo con {{formulario.4.enlace}}. En dos semanas, 380 clientes corrigieron sus datos solos, sin una sola llamada.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿La persona necesita una cuenta o una contraseña?', a: 'No. El enlace basta. Por eso conviene mandarlo sólo a su correo o su número.' },
                    { q: '¿Qué ve si el enlace ya venció?', a: 'Un aviso de que el enlace ya no sirve. Tú le mandas uno nuevo desde la ficha.' },
                    { q: '¿Cuenta como una respuesta nueva en las estadísticas o en el cupo?', a: 'No. Actualizar no suma respuestas, no cuenta para el cupo del formulario y no pide captcha ni confirmación por correo.' },
                    { q: '¿Se puede usar si el formulario está cerrado?', a: 'No. Si el formulario cerró por fecha, el enlace también deja de funcionar.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Siguiente: cobrar al enviar', article: 'formularios-cobrar' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-cobrar',
        route: '/lists',
        related: ['cobros-conectar', 'cobros-estados', 'formularios-puntaje'],
        blocks: [
            {
                t: 'p',
                md: 'Un formulario puede **cobrar en el mismo momento en que se envía**: una inscripción, una entrada, un plan o un aporte. La respuesta se guarda como siempre y, enseguida, la persona paga con la cuenta de **Mercado Pago**, **Wompi** o **PayPal** de tu empresa. El dinero llega a tu cuenta, no pasa por la app.',
            },
            { t: 'anim', key: 'form-payment', caption: 'Ana elige el plan Premium, ve el total cambiar, toca «Enviar y pagar», paga y su registro queda «Pagado».' },
            {
                t: 'callout',
                tone: 'info',
                title: 'Antes: conecta tu cuenta de cobro',
                md: 'Necesitas una conexión de **Mercado Pago**, **Wompi** o **PayPal** del equipo en **Ajustes → Integraciones**. PayPal cobra en dólares u otra moneda que acepte, nunca en pesos colombianos. Una conexión privada (sólo tuya) no sirve para cobrar en un formulario.',
            },
            { t: 'h', text: 'Encenderlo' },
            {
                t: 'steps',
                items: [
                    'Abre el formulario en **Configurar lista → Formularios** y toca **Ajustes** arriba.',
                    'En **Cobrar al enviar**, enciende **Cobrar al enviar el formulario**.',
                    'Elige **con qué cuenta se cobra** y escribe el **concepto** del cobro (lo que verá la persona al pagar).',
                    'Elige **cuánto se cobra** y qué pasa **después de enviar**.',
                    'Guarda y publica. Mira la vista previa: debajo de las preguntas aparece **Total a pagar**.',
                ],
            },
            { t: 'h', text: 'Cuánto se cobra' },
            {
                t: 'settings',
                rows: [
                    { name: 'Monto fijo', what: 'Todos pagan lo mismo: una inscripción, una entrada, una cuota.', tip: 'Escribe el monto con los separadores de tu empresa: «150.000».' },
                    { name: 'Según un cálculo', what: 'El total sale de un cálculo de **Lógica → Cálculos y puntaje**. Por ejemplo, cada plan suma su precio como puntos, o la cantidad por el precio unitario.', tip: 'La persona ve el total cambiar mientras elige, antes de enviar.' },
                    { name: 'Lo escribe la persona', what: 'Un aporte, una donación o un abono: la persona escribe cuánto paga en una pregunta de número o moneda, con un **mínimo** y un **máximo** opcionales.', tip: 'Si escribe menos del mínimo o más del máximo, el formulario se lo dice y no se envía.' },
                ],
            },
            {
                t: 'p',
                md: 'El monto lo calcula siempre el servidor con las respuestas que se guardaron: nadie puede cambiarlo desde el navegador. Si el total da **cero**, la respuesta se guarda y no se cobra nada.',
            },
            { t: 'h', text: 'Los demás ajustes' },
            {
                t: 'settings',
                rows: [
                    { name: 'Concepto del cobro', what: 'Lo que se ve en el pago. Puede recordar respuestas: «Inscripción de {{nombre}}». Vacío = el título del formulario.' },
                    { name: 'Moneda', what: 'La moneda del cobro. Con Wompi siempre se cobra en pesos colombianos.' },
                    { name: 'El link sirve (días)', what: 'Cuántos días puede pagar la persona si no paga en ese momento (de 1 a 30).' },
                    { name: 'Llevar directo a pagar', what: 'Al enviar, la persona pasa a la página de pago. Al terminar vuelve al formulario y ve si el pago quedó aprobado.', tip: 'Si el formulario está insertado en tu sitio, en vez de saltar muestra el botón para pagar en una pestaña nueva.' },
                    { name: 'Mostrar el botón para pagar', what: 'La pantalla de gracias muestra el total y un botón para pagar. Útil cuando primero quieres darle un mensaje.' },
                    { name: 'Texto del botón', what: 'Lo que dice el botón de pago. Por defecto, «Ir a pagar».', tip: '«Pagar mi inscripción» dice mejor lo que pasa.' },
                ],
            },
            { t: 'h', text: 'Ver quién pagó' },
            {
                t: 'p',
                md: 'Cada respuesta crea su registro y su **link de pago**, que aparece en la ficha del registro, en **Cobros**. Allí, **Elegir columnas** decide en qué columnas de la lista quedan el link, el estado del pago, la fecha y el medio, así puedes filtrar «Pendiente» o agrupar por estado. Cuando el pago se aprueba, el estado cambia solo.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Avisar cuando llega el pago',
                md: 'Crea una automatización **Cuando se recibe un pago** para mandar la confirmación por correo o WhatsApp, o cambiar el estado de la inscripción a «Confirmada».',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Si no se puede preparar el pago',
                md: 'Si la cuenta de cobro deja de funcionar, la respuesta igual se guarda y la persona ve que la contactarás para completar el pago. En **Problemas** te aparece un aviso con el motivo para que lo arregles.',
            },
            {
                t: 'example',
                title: 'Inscripciones a un taller con dos planes',
                md: 'Una escuela de fotografía de Cali armó su formulario de inscripción con un cálculo «precio»: el plan Básico suma 300.000 y el Premium 800.000. Encendió **Cobrar al enviar** con su Mercado Pago, «Llevar directo a pagar» y el concepto «Taller de {{nombre}}». Cada persona ve su total, paga con PSE o tarjeta, y en la lista de inscripciones la columna del pago muestra quién ya pagó. Una automatización le manda por WhatsApp los datos del taller apenas el pago se aprueba.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿La app se queda con una comisión?', a: 'No. El cobro sale de la cuenta de tu empresa y el dinero llega ahí. Sólo aplica la comisión de Mercado Pago, Wompi o PayPal.' },
                    { q: '¿Qué pasa si la persona no paga en ese momento?', a: 'La respuesta queda guardada con su pago pendiente. El link sirve los días que elegiste: en la sección **Cobros** de la ficha del registro, **Copiar link** te lo da para mandárselo otra vez.' },
                    { q: '¿Se cobra al actualizar datos con un enlace?', a: 'No. Los enlaces para actualizar un registro nunca cobran.' },
                    { q: '¿Y si el formulario pide confirmar el correo?', a: 'Se cobra cuando la persona confirma: en esa misma página ve el total y el botón para pagar.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Conectar Mercado Pago, Wompi o PayPal', to: '/settings?s=conectores' },
                    { label: 'Siguiente: suscribir al enviar', article: 'formularios-suscribir' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-suscribir',
        route: '/lists',
        related: ['cobros-suscripciones', 'formularios-cobrar', 'portal-pagos'],
        blocks: [
            {
                t: 'p',
                md: 'Un formulario también puede **suscribir** a quien lo envía a uno de tus planes de **débito automático** de Mercado Pago o PayPal: una mensualidad, una membresía, una cuota anual. La persona elige el plan, autoriza el pago **una sola vez** (su tarjeta en Mercado Pago, o su cuenta PayPal) y desde ahí se le cobra sola cada período. El dinero llega a la cuenta de tu empresa y la suscripción aparece en la ficha del registro que creó el formulario.',
            },
            { t: 'anim', key: 'form-subscription', caption: 'Ana elige el plan anual, toca «Enviar y suscribirme», autoriza su tarjeta en Mercado Pago y en su portal la suscripción queda «Al día».' },
            {
                t: 'callout',
                tone: 'info',
                title: 'Antes: los planes y el correo',
                md: 'Necesitas **planes activos** en una conexión de **Mercado Pago o PayPal del equipo** (**Ajustes → Integraciones → Cobros → Suscripciones**). Y el formulario tiene que preguntar el **correo** de quien responde: la suscripción queda a nombre de ese correo. Si ofreces planes de los dos, la nota bajo los planes dice dónde se autoriza el elegido.',
            },
            { t: 'h', text: 'Encenderlo' },
            {
                t: 'steps',
                items: [
                    'Abre el formulario en **Configurar lista → Formularios** y toca **Ajustes** arriba.',
                    'En **Correo de quien responde**, elige la pregunta con el correo.',
                    'En **Suscribir al enviar**, enciende **Suscribir con débito automático al enviar**.',
                    'Marca los **planes que se ofrecen** (hasta 6). Se muestran en el orden de la lista.',
                    'Elige qué pasa **después de enviar** y guarda. La vista previa muestra los planes con su precio.',
                ],
            },
            { t: 'h', text: 'Los ajustes' },
            {
                t: 'settings',
                rows: [
                    { name: 'Planes que se ofrecen', what: 'Con varios, la persona elige uno en tarjetas con el precio, cada cuánto se cobra, los días gratis y la cantidad de cobros. Con uno solo, ve el resumen del plan sin tener que elegir.', tip: 'Un plan pausado o de una conexión que dejó de ser del equipo deja de ofrecerse solo; el panel te lo avisa.' },
                    { name: 'Título de la elección', what: 'Lo que dice arriba de los planes. Vacío = «Elige tu plan».', tip: '«Tu membresía» o «Elige tu mensualidad» le habla mejor a tu cliente.' },
                    { name: 'Llevar directo a pagar', what: 'Al enviar, la persona pasa a autorizar el pago en Mercado Pago o PayPal. Al terminar vuelve al formulario y ve si la suscripción quedó activa.', tip: 'Si el formulario está insertado en tu sitio, en vez de saltar muestra el botón para abrirlo en una pestaña nueva.' },
                    { name: 'Mostrar el botón en la pantalla de gracias', what: 'La pantalla de gracias muestra el plan, el valor y un botón para autorizar. Útil cuando primero quieres darle un mensaje.' },
                    { name: 'Texto del botón', what: 'Lo que dice el botón. Por defecto, «Autorizar el débito automático».' },
                ],
            },
            { t: 'h', text: 'Qué pasa al volver' },
            {
                t: 'p',
                md: 'Cuando la persona vuelve de Mercado Pago o PayPal, la página le dice cómo quedó: **«¡Listo! Tu suscripción quedó activa»** si autorizó, o **«Estamos confirmando tu suscripción»** mientras llega la confirmación (la página vuelve a preguntar sola unos segundos). Si no terminó de autorizar (o volvió de PayPal sin aprobar), le dice que no se cobró nada y le ofrece intentarlo de nuevo.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Que el cliente la vea en su portal',
                md: 'El bloque **Pagos** del portal del cliente muestra su suscripción: el plan, el valor, el estado («Al día», «Reintentando», «En mora»…), el próximo cobro y sus últimos pagos. Si todavía no la autorizó, le muestra el botón para hacerlo. Lo apagas con **Mostrar sus suscripciones** en los ajustes del bloque.',
            },
            {
                t: 'callout',
                tone: 'warn',
                title: 'Cobra una vez o suscribe',
                md: 'Un formulario cobra una vez **o** suscribe. Si enciendes **Cobrar al enviar** y **Suscribir al enviar** a la vez, manda la suscripción y el panel te lo avisa.',
            },
            {
                t: 'example',
                title: 'Las membresías de un gimnasio',
                md: 'Un gimnasio de Bogotá ofrece dos planes: **Mensual** a 150.000 y **Anual** a 1.500.000 con 7 días gratis. Su formulario «Únete al gimnasio» pide nombre y correo y suscribe con los dos planes. Cada socio nuevo elige, autoriza su tarjeta y queda en la lista de socios con su suscripción **Al día**. Una automatización **Cuando cambia una suscripción** le avisa al socio por WhatsApp si un cobro falla, y en su portal ve cuándo es el próximo cobro.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Qué pasa si la persona no autoriza la tarjeta?', a: 'La respuesta y el registro quedan guardados con la suscripción **Por autorizar**. Desde la ficha, en **Suscripción**, copias el link y se lo mandas otra vez; también lo ve en su portal.' },
                    { q: '¿Y si el formulario pide confirmar el correo?', a: 'La suscripción se prepara cuando la persona confirma: en esa misma página ve el plan, el valor y el botón para autorizar.' },
                    { q: '¿Y si Mercado Pago no responde?', a: 'La respuesta igual se guarda y la persona ve que la contactarás para completar la suscripción. En **Problemas** te aparece un aviso con el motivo.' },
                    { q: '¿La app se queda con una comisión?', a: 'No. El dinero va a la cuenta de Mercado Pago de tu empresa. Sólo aplica la comisión de Mercado Pago.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Crear mis planes', to: '/settings?s=conectores' },
                    { label: 'Siguiente: agradecimiento y cierre', article: 'formularios-ajustes' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-ajustes',
        route: '/lists',
        related: ['formularios-constructor', 'formularios-correo-seguridad', 'formularios-publicar'],
        blocks: [
            {
                t: 'p',
                md: 'Lo que se **ve** en el formulario (el título, la descripción, el logo, el botón, el agradecimiento) se edita tocándolo en la vista previa o en **Contenido**. Lo que **no se ve** está en **Ajustes** (arriba del editor): una página con un menú de grupos a la izquierda: **General**, **Bienvenida**, **Al enviar**, **Correo de quien responde**, **Cupos y cierre**, **Guardar el avance**, **Cobrar o suscribir**, **Registros**, **Seguridad y datos** y **Medir conversiones**. Cada grupo dice cómo está («Sin límite», «Apagado»…) sin abrirlo. Aquí están todos.',
            },
            { t: 'anim', key: 'form-closing', caption: 'Con un cupo de 30, el formulario se cierra solo al llegar a 30 respuestas.' },
            { t: 'h', text: 'Textos de la página (se tocan en la vista previa)' },
            {
                t: 'settings',
                rows: [
                    { name: 'Nombre interno', what: 'Cómo se llama el formulario dentro de la app. Sólo lo ve tu equipo.', tip: 'Ponle algo que lo distinga si tienes varios: «Cotizaciones · sitio web».' },
                    { name: 'Título', what: 'El título grande que ve quien responde. Al crear el formulario trae el nombre de la lista; vacío = el nombre interno. Tócalo en la vista previa: ahí también lo ocultas, le cambias la fuente, el tamaño y el color.' },
                    { name: 'Descripción', what: 'Un texto debajo del título para explicar de qué se trata y cuánto tarda. Sin descripción, la vista previa muestra «+ Agregar una descripción» para tocarlo.', tip: '«Te respondemos en menos de 24 horas hábiles» genera confianza.' },
                    { name: 'Texto del botón', what: 'Lo que dice el botón de enviar. Por defecto, «Enviar». Toca el botón en la vista previa: en **Estilo** están sus colores, tamaño, esquinas e ícono.', tip: 'Que diga lo que pasa: «Pedir mi cotización», «Inscribirme».' },
                ],
            },
            { t: 'h', text: 'Al enviar' },
            {
                t: 'settings',
                rows: [
                    { name: 'Título del agradecimiento', what: 'El título de la pantalla final. Por defecto, «¡Gracias!».' },
                    { name: 'Mensaje', what: 'El texto de esa pantalla. Por defecto, «Recibimos tu respuesta.».', tip: 'Di qué sigue: «Te escribimos por WhatsApp hoy mismo».' },
                    { name: 'O llevar a esta dirección', what: 'En vez del mensaje, lleva a la persona a una página tuya (por ejemplo, una página de gracias en tu sitio). Tiene que empezar con https://.' },
                    { name: 'Ofrecer «Enviar otra respuesta»', what: 'Muestra un botón para llenar el formulario de nuevo.', tip: 'Útil en una feria, donde una misma tableta inscribe a muchas personas. Apágalo en encuestas de una sola respuesta.' },
                ],
            },
            { t: 'h', text: 'Registro que se crea' },
            {
                t: 'p',
                md: 'En **Desde una plantilla** puedes elegir una **plantilla de registro** de la lista. Cada respuesta nace con los valores, las subtareas y los checklists de esa plantilla, y lo que responde la persona pisa los valores de la plantilla. Por ejemplo, una solicitud de mudanza nace con el checklist «Visita técnica, Cotización, Contrato» y el estado **Nuevo**, aunque el formulario no lo pregunte.',
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Las plantillas de registro se crean en **Configurar lista → Plantillas**. Están en **Ajustes → Registros**, junto a los enlaces para que un cliente actualice su registro.',
            },
            { t: 'h', text: 'Cupos y cierre' },
            {
                t: 'settings',
                rows: [
                    { name: 'Hasta el día', what: 'Último día en que se aceptan respuestas (inclusive). Vacío = sin fecha de cierre.', tip: 'Inscripciones a un evento: ciérralo el día anterior.' },
                    { name: 'Hasta un máximo de respuestas', what: 'Al llegar a ese número, el formulario se cierra solo. Vacío = sin límite.', tip: 'Cupos de un taller, de una promoción o de una preventa.' },
                    { name: 'Mensaje cuando está cerrado', what: 'Lo que ve quien abre el enlace después del cierre. Por defecto, «Este formulario ya no está recibiendo respuestas.».', tip: 'Ofrece una salida: «Se agotaron los cupos. Escríbenos para la próxima fecha».' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                md: 'Si activas la confirmación por correo (en «Correo de quien responde»), una respuesta cuenta para el cupo sólo cuando la persona la confirma. Así un cupo no se gasta con correos falsos.',
            },
            { t: 'h', text: 'Logo y colores' },
            {
                t: 'settings',
                rows: [
                    {
                        name: 'Logo',
                        what: 'Toca el logo en la vista previa (o **Logo** en **Contenido**): **El de la empresa** (el de **Ajustes → Marca**), **Otro logo** (sólo para este formulario: sale arriba del título y en los correos) o **Sin logo**. El ojo de su fila (al pasar el mouse) lo oculta.',
                        tip: 'Otro logo sirve cuando el formulario es de una marca o un producto tuyo distinto. Acepta PNG, JPG o WebP; el alto y la alineación están en la pestaña **Estilo** del logo.',
                    },
                    { name: 'Colores de cada parte', what: 'Cada parte que tocas tiene su **Estilo** con sus colores: el título, la descripción, las preguntas, las opciones, el botón, el avance, la franja y los enlaces. Vacío = el color general (se ve punteado). Los colores generales y las plantillas están en **Diseño**, que además tiene **Colores de cada elemento** con todos juntos.', tip: 'Lo explicamos completo en «Diseña tu formulario: plantillas, colores, fuentes y tamaños».' },
                ],
            },
            {
                t: 'p',
                md: 'El formulario se adapta solo al ancho del teléfono. Los grupos **Correo de quien responde**, **Seguridad y datos** y **Medir conversiones** tienen su propio artículo.',
            },
            {
                t: 'example',
                title: 'Un taller de repostería con cupos',
                md: 'Dulce Taller, en Cali, abre cada mes un curso de 20 cupos. Su formulario «Inscripción curso de tortas» tiene **Hasta un máximo de respuestas** en 20, **Hasta el día** el viernes antes del curso, y el **Mensaje cuando está cerrado** dice «¡Se llenó! Déjanos tu WhatsApp en nuestro Instagram para el próximo». Al enviar, lleva a una página de su sitio con las instrucciones de pago.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo reabrir un formulario que se cerró por cupo?', a: 'Sí: sube el número en **Hasta un máximo de respuestas** o déjalo vacío y guarda.' },
                    { q: '¿El cupo cuenta las respuestas que borré de la lista?', a: 'El cupo cuenta las respuestas recibidas por el formulario. Si borraste registros y quieres liberar lugares, sube el máximo.' },
                    { q: '¿Puedo usar otro color en cada formulario?', a: 'Sí. Cada formulario tiene su **Color**; si lo dejas vacío, toma el de tu marca.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Configurar la marca', to: '/settings?s=marca' },
                    { label: 'Siguiente: correo y seguridad', article: 'formularios-correo-seguridad' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-diseno',
        route: '/lists',
        related: ['formularios-constructor', 'formularios-ajustes', 'formularios-publicar'],
        blocks: [
            {
                t: 'p',
                md: 'Cada formulario puede verse exactamente como tu marca: una plantilla de partida, tus colores, tus fuentes, el tamaño de cada cosa, las esquinas, los bordes, una imagen de fondo o una portada. Todo se hace en **Diseño**, arriba del constructor, y lo ves cambiar al instante en la vista previa, que es la página real que se publica.\n\nLos formularios que ya tenías siguen viéndose igual que antes —con el diseño **Clásico**— hasta que elijas otro.',
            },
            { t: 'anim', key: 'form-design', caption: 'Elegir una plantilla en la pestaña Diseño: el mismo formulario cambia de colores, esquinas y botón.' },
            { t: 'h', text: 'Empieza por una plantilla' },
            {
                t: 'steps',
                items: [
                    'Ve a **Configurar lista → Formularios** y edita el formulario.',
                    'Toca **Diseño** arriba (en el celular, en la barra de abajo): la vista previa ocupa el centro y el panel de la derecha tiene **Plantillas** y **Personalizar**.',
                    'En **Plantillas** toca la que más se parezca a lo que quieres. Todas toman el color de tu marca.',
                    'Retoca lo que quieras en el panel de la derecha. Si no te convenció, **Ctrl + Z** la deshace.',
                    'Toca **Guardar**. Mientras no guardes, el formulario publicado sigue como estaba.',
                ],
            },
            {
                t: 'cards',
                items: [
                    { icon: 'LayoutTemplate', title: 'Clásico, Minimalista y Suave', md: 'Tarjeta sobre un fondo claro, sin adornos o con tonos pastel. Sirven para casi todo.', tone: 'blue' },
                    { icon: 'Briefcase', title: 'Corporativo y Elegante', md: 'Para firmas, consultoras e inmobiliarias: títulos con serifa, más aire y un botón sobrio.', tone: 'slate' },
                    { icon: 'Sparkles', title: 'Vibrante, Píldoras y Tecnológico', md: 'Fondo con degradado, campos totalmente redondeados o un estilo de app moderna.', tone: 'violet' },
                    { icon: 'Image', title: 'Con portada y Dividido', md: 'Una foto grande arriba, o la pantalla partida con la imagen a un costado y el formulario al otro.', tone: 'mint' },
                    { icon: 'Smartphone', title: 'Oscuro', md: 'Fondo oscuro de punta a punta, ideal para eventos, gimnasios o marcas nocturnas.', tone: 'amber' },
                    { icon: 'LayoutGrid', title: 'Tarjetas y Natural', md: 'Opciones como tarjetas grandes, o tonos cálidos de papel con bordes suaves.', tone: 'rose' },
                ],
            },
            { t: 'h', text: 'Todo lo que puedes ajustar' },
            {
                t: 'p',
                md: 'Con **Diseño** abierto y nada elegido, toca **Personalizar** en el panel derecho: el diseño de todo el formulario, dividido en secciones que se abren y se cierran. Cada sección tiene su botón para volver a lo de la plantilla.\n\nPara cambiar **una sola parte**, tócala en la vista previa y abre su pestaña **Estilo**: el título trae su fuente, tamaño, grosor y color; el botón, sus colores, tamaño, esquinas e ícono; una pregunta, su ancho y los colores y tamaños de todas las preguntas.',
            },
            {
                t: 'settings',
                title: 'Secciones del diseño',
                rows: [
                    { name: 'Colores', what: '**Modo** (claro, oscuro o automático), **Acento** de botones y detalles (vacío = el de tu marca), fondo, tarjeta, texto, texto secundario, bordes, errores y el fondo y el borde de los campos.', tip: 'Si un texto queda difícil de leer, la app te avisa con el contraste medido (lo recomendado es 4,5 a 1).' },
                    { name: 'Tipografía', what: '**Fuente del texto** y **Fuente de los títulos** (19 a elegir), tamaño del texto, interlineado, tamaño, peso y espacio entre letras del título, y tamaño y peso de las preguntas.' },
                    { name: 'Página', what: '**Ancho del formulario**, alto del logo, relleno, espacio entre preguntas, **Con tarjeta** o **Sin tarjeta**, encabezado a la izquierda o centrado, mostrar el título y la descripción, la franja de color, centrar en la pantalla y cómo se ve el avance de un formulario por pasos (barra, pasos o nada).' },
                    { name: 'Fondo', what: 'Un **Color**, un **Degradado** (dos colores y su ángulo) o una **Imagen**, que puedes oscurecer o desenfocar para que el formulario resalte. También un patrón suave: puntos, cuadrícula o diagonal. Abajo, **Fondo para ver en el editor**: un color liso detrás del formulario sólo mientras lo editas (útil si va sin fondo, con letras claras, sobre un sitio oscuro); marca **Publicarlo también** si quieres que salga así publicado.' },
                    { name: 'Portada', what: 'Una imagen arriba de la tarjeta, con su alto y qué parte se ve. Sin imagen, un degradado de tu marca.' },
                    { name: 'Dividido', what: 'Parte la pantalla: una imagen (o el color de tu marca con una frase grande) a la izquierda o a la derecha, y el formulario al otro lado. En el celular la imagen va arriba.' },
                    { name: 'Tarjeta', what: '**Color de la tarjeta**, esquinas, grosor del borde y sombra.' },
                    { name: 'Campos', what: 'Estilo de las casillas (**Con borde**, **Con relleno**, **Línea** o **Redondo**), tamaño, esquinas, grosor del borde y dónde va la etiqueta: arriba, **Al costado** o **Dentro del campo**.', tip: 'Con «Dentro del campo» la etiqueta sube cuando la persona empieza a escribir.' },
                    { name: 'Opciones', what: 'Cómo se ven las preguntas de selección: **Lista**, **Botones** o **Tarjetas**, en cuántas columnas, sus esquinas y la forma de las imágenes de las tarjetas.' },
                    { name: 'Botón', what: 'Estilo (relleno, contorno, suave o sólo texto), tamaño, alineación, **Ancho completo**, esquinas, sombra, **Texto en mayúsculas** y un ícono (flecha, avión de papel, visto).' },
                    { name: 'Colores de cada elemento', what: 'El color propio de cada parte: título, descripción, franja; etiqueta, ayuda, asterisco, texto que se escribe y de ejemplo de las preguntas; fondo, texto y borde de las opciones y de la opción elegida; títulos de sección, textos y enlaces; fondo, texto y borde del botón, y el avance. Vacío = el color general, que se ve punteado.', tip: 'En el modo automático, los colores de texto se aclaran solos lo justo para leerse en oscuro.' },
                    { name: 'CSS propio', what: 'Sólo para administradores: reglas de CSS para retoques finos, sobre el diseño elegido.', tip: 'No se puede cargar nada de afuera: las direcciones, los @import y las fuentes externas se quitan al guardar, y la app te dice qué quitó.' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Modo oscuro sin pensar en colores',
                md: 'Con **Modo → Automático**, el formulario se ve claro u oscuro según el teléfono o la computadora de quien responde. Los colores oscuros se calculan solos a partir de los tuyos, con buen contraste. Para revisar los dos, usa **Claro / Oscuro** arriba de la vista previa.',
            },
            { t: 'h', text: 'El diseño de cada pregunta' },
            {
                t: 'p',
                md: 'Toca una pregunta en la vista previa: además de sus opciones de siempre, el panel muestra **Diseño de esta pregunta**.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Ancho', what: 'Completo, **Mitad** o un tercio. Dos preguntas de «Mitad» seguidas quedan lado a lado (en el celular, una debajo de la otra). También se cambia **arrastrando el borde derecho** de la pregunta en la vista previa, y se mueve con su asa **Mover**.', tip: 'Nombre y apellido, o ciudad y teléfono, lado a lado acortan mucho un formulario.' },
                    { name: 'Ocultar la etiqueta', what: 'Esconde el texto de la pregunta. Úsalo con un texto de ejemplo que diga qué se pide; los lectores de pantalla la siguen leyendo.' },
                    { name: 'Cómo se muestran las opciones', what: '**Según el tema**, **Lista desplegable**, **Botones** o **Tarjetas**, sólo para esa pregunta.' },
                    { name: 'Imagen de cada opción', what: 'Con **Tarjetas**, cada opción puede llevar su foto: los planes de un gimnasio, los platos de un menú, los modelos de una casa.' },
                ],
            },
            {
                t: 'p',
                md: 'En **Agregar → Contenido** también hay un bloque **Imagen**, para poner una foto, un mapa o un logo entre las preguntas, con su texto alternativo y un pie de foto opcional. Las imágenes se achican solas antes de subirse, así la página carga rápido.',
            },
            {
                t: 'example',
                title: 'Un gimnasio que vende planes',
                md: 'Fit Zone, en Barranquilla, armó «Elige tu plan» con la plantilla **Oscuro** y su acento naranja. La pregunta **Plan** muestra sus opciones como **Tarjetas** en dos columnas, cada una con la foto de la sede; **Nombre** y **Celular** van a **Mitad** del ancho, lado a lado, y el botón **Quiero mi plan** va a **Ancho completo** con una flecha.',
            },
            { t: 'h', text: 'Mis temas: tu diseño en todos los formularios' },
            {
                t: 'steps',
                items: [
                    'Cuando el diseño quede como quieres, en **Diseño → Plantillas** abre **Mis temas** y toca **Guardar este diseño como tema**.',
                    'Ponle un nombre («Marca 2026»). Ya aparece en todos los formularios de la empresa.',
                    'Para usarlo en otro formulario, ábrelo y toca el tema en **Mis temas**.',
                    'Toca la estrella de un tema para que los **formularios nuevos** nazcan con él.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Cada formulario guarda su propia copia del diseño: si después cambias o borras un tema, los formularios que ya lo usaban no cambian. Para actualizarlos, aplica el tema de nuevo en cada uno.',
            },
            { t: 'h', text: 'Rápido aunque tenga mucho diseño' },
            {
                t: 'p',
                md: 'La página del formulario se arma de una sola vez: los estilos van incluidos, sólo se descargan las fuentes que usa (y la del texto se pide primero), y las imágenes salen de tu propio almacenamiento. Así abre rápido incluso con la señal débil del celular.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo usar mi propia fuente?', a: 'Puedes elegir entre 19 fuentes, entre ellas Inter, Roboto, Montserrat, Poppins, Lato, Playfair y Merriweather. Por seguridad no se cargan fuentes de otros sitios, ni siquiera desde el CSS propio.' },
                    { q: '¿Por qué no veo la sección «CSS propio»?', a: 'Sólo la puede cambiar un administrador de la empresa. Si el formulario ya trae CSS propio, se conserva tal cual aunque otra persona edite el resto del diseño.' },
                    { q: '¿El diseño se ve igual insertado en mi sitio?', a: 'Sí. Si no quieres que se vea el fondo dentro de tu página, apaga **Página → Al insertarlo en otro sitio, mostrar el fondo** y queda sólo la tarjeta.' },
                    { q: '¿Qué imágenes puedo subir?', a: 'PNG, JPG, GIF, WebP o AVIF. Las imágenes SVG no se aceptan en los formularios públicos.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Ver el recorrido de formularios', tour: 'forms' },
                    { label: 'Siguiente: correo y seguridad', article: 'formularios-correo-seguridad' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-correo-seguridad',
        route: '/settings?s=portal',
        related: ['formularios-ajustes', 'formularios-publicar', 'portal-marca-datos'],
        blocks: [
            {
                t: 'p',
                md: 'Un formulario público está expuesto a cualquiera: personas que escriben mal su correo, robots que mandan basura y la obligación legal de pedir permiso para guardar datos personales. El constructor trae tres secciones para eso: **Correo de quien responde**, **Verificación anti-robots** y **Datos personales**.',
            },
            { t: 'anim', key: 'form-double-optin', caption: 'La respuesta queda pendiente hasta que la persona confirma desde su correo; recién ahí nace el registro.' },
            { t: 'h', text: 'Confirmar el correo con un clic' },
            {
                t: 'p',
                md: 'Primero, en **Correo de quien responde → Pregunta con el correo**, elige la pregunta de tipo correo donde la persona escribe su dirección. Esa pregunta pasa a ser obligatoria y siempre visible. Con eso se habilitan dos opciones:',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Confirmar el correo con un clic', what: 'La respuesta queda **pendiente** y a la persona le llega un correo con tu marca para confirmarla. Recién al confirmar se crea el registro, corren las automatizaciones y cuenta para el cupo. Si no confirma en 48 horas, se descarta sola.', tip: 'Úsalo en inscripciones, sorteos y listas de correo: sólo entran direcciones reales.' },
                    { name: 'Enviarle una copia de sus respuestas', what: 'Le llega un correo con lo que respondió.', tip: 'Útil en solicitudes formales («Radicaste tu solicitud con estos datos…»).' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Estos correos salen por el correo de tu empresa (**Ajustes → Correo**) y cuentan en su cuota mensual de correos. Quien responde ve la pantalla «Revisa tu correo» con el aviso de que el enlace vence en 48 horas y que revise la carpeta de spam.',
            },
            { t: 'h', text: 'Verificación anti-robots (captcha)' },
            {
                t: 'p',
                md: 'Todos los formularios ya traen protecciones invisibles: una trampa que sólo llenan los robots, un tiempo mínimo entre abrir y enviar, y un límite de envíos por conexión. Si igual te llega basura, enciende **Pedir verificación anti-robots**: aparece una verificación al final del formulario, antes del botón de enviar.',
            },
            {
                t: 'steps',
                items: [
                    'Un administrador entra a **Ajustes → Portal y formularios** y, en **Verificación anti-robots (captcha)**, elige el **Proveedor**: **Cloudflare Turnstile** (recomendado, casi siempre invisible), **hCaptcha** o **Google reCAPTCHA v2**.',
                    'Toca **Cómo conseguir las llaves** y **Abrir el panel de** ese proveedor; crea un sitio gratis y copia la **Llave del sitio** y la **Llave secreta**.',
                    'Pégalas y toca **Guardar llaves**. La llave secreta se guarda cifrada y nunca se vuelve a mostrar.',
                    'En cada formulario que lo necesite, enciende **Pedir verificación anti-robots** en su sección del constructor.',
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                md: 'Si tu empresa no carga llaves, se usan las de la plataforma (si el operador las configuró). Si no hay llaves en ningún lado, la opción se ve apagada con el motivo y el enlace para cargarlas.',
            },
            { t: 'h', text: 'Autorización de tratamiento de datos (Ley 1581)' },
            {
                t: 'p',
                md: 'En Colombia, antes de guardar datos personales hay que pedir una autorización previa, expresa e informada. La app la resuelve con una **casilla obligatoria** al final del formulario, con el texto de tu empresa y un enlace «Ver la autorización completa». Sin marcarla no se puede enviar, y cada respuesta guarda la **prueba**: qué versión del texto aceptó, cuándo y desde dónde.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Pedir la autorización de tratamiento de datos', what: 'Muestra la casilla en este formulario. Viene encendida si tu empresa ya tiene el texto.', tip: 'Apágala sólo si el formulario no recoge datos personales o si ya obtienes la autorización por otro medio.' },
                    { name: 'El texto', what: 'Se escribe una sola vez para toda la empresa en **Ajustes → Datos personales**, con una plantilla sugerida y versiones.', tip: 'La plantilla es un punto de partida: conviene que la revise tu abogado.' },
                ],
            },
            {
                t: 'callout',
                tone: 'warn',
                md: 'Si tu empresa todavía no configuró el texto, la opción se ve apagada con el aviso **Tu empresa todavía no tiene el texto de la autorización** y el enlace a **Ajustes → Datos personales**.',
            },
            {
                t: 'example',
                title: 'Un gimnasio con una promoción en redes',
                md: 'Gimnasio Fuerza, en Bucaramanga, lanzó «Primera semana gratis» en TikTok y le llegaron cientos de respuestas con correos inventados. Encendió **Confirmar el correo con un clic** y **Pedir verificación anti-robots** con Cloudflare Turnstile: ahora sólo entran las personas que confirman, cada registro guarda la autorización de datos y el equipo comercial deja de perder tiempo con contactos falsos.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Qué ve la persona si no confirma su correo?', a: 'Nada cambia en tu lista: la respuesta queda pendiente 48 horas y después se descarta. Si confirma, nace el registro como si acabara de enviarla.' },
                    { q: '¿El captcha molesta a la gente?', a: 'Cloudflare Turnstile casi nunca pide nada: la mayoría de las personas ni lo notan. hCaptcha y reCAPTCHA a veces piden elegir imágenes.' },
                    { q: '¿Dónde veo las autorizaciones guardadas?', a: 'En **Ajustes → Datos personales** está el listado con filtros y la descarga, y cada registro muestra en su ficha cuándo y con qué versión se aceptó.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Cargar llaves de captcha', to: '/settings?s=portal' },
                    { label: 'Configurar la autorización de datos', to: '/settings?s=privacidad' },
                    { label: 'Siguiente: publicar y compartir', article: 'formularios-publicar' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-publicar',
        route: '/lists',
        related: ['formularios-que-son', 'formularios-condiciones-pasos', 'compartir-opciones'],
        blocks: [
            {
                t: 'p',
                md: 'Un formulario nace **Sin publicar**: puedes armarlo con calma porque nadie lo ve. Cuando esté listo, lo publicas y tienes dos formas de llevarlo a la gente: **el enlace** (para WhatsApp, redes, correos, un código QR) y **el código para insertarlo** dentro de tu página web, donde se ve como parte del sitio.',
            },
            { t: 'anim', key: 'form-embed', caption: 'El formulario insertado en el sitio web de la empresa, como una parte más de la página.' },
            { t: 'h', text: 'Publicar' },
            {
                t: 'steps',
                items: [
                    'En el constructor, toca el interruptor **Sin publicar** de la barra de arriba. Se guarda y pasa a **Publicado**.',
                    'Se abre sola la ventana **Compartir el formulario**, con dos pestañas: **Enlace y QR** (para copiarlo, mandarlo por WhatsApp o correo, o descargar su código QR) e **Insertar en tu sitio**.',
                    'Toca **Abrir** y llénalo tú una vez para ver llegar la respuesta a la lista.',
                    'Para dejar de recibir respuestas, toca **Publicado**: el enlace pasa a responder «no disponible» y lo que ya llegó se conserva.',
                ],
            },
            { t: 'demo', key: 'form-publicar', caption: 'Publicar el formulario y copiar el enlace o el código para el sitio.', fallback: 'form-embed' },
            {
                t: 'callout',
                tone: 'info',
                md: 'No se puede publicar un formulario sin preguntas: la app avisa **Agrega al menos una pregunta**. También puedes publicar desde la lista de formularios con el botón **Publicar**, y copiar el enlace con el ícono de cadena.',
            },
            { t: 'h', text: 'Dónde poner el enlace' },
            {
                t: 'cards',
                items: [
                    { icon: 'MessageCircle', title: 'WhatsApp', md: 'En tu mensaje de bienvenida o en las respuestas rápidas: «Para cotizar, llena este formulario».', tone: 'mint' },
                    { icon: 'Smartphone', title: 'Redes sociales', md: 'En la biografía de Instagram o TikTok, con `?origen=instagram` para medir de dónde llega cada uno.', tone: 'violet' },
                    { icon: 'QrCode', title: 'Un código QR', md: 'En **Compartir**, la sección **Código QR** lo descarga listo para imprimir en el mostrador, la factura o un volante.', tone: 'amber' },
                    { icon: 'Mail', title: 'Correos y firmas', md: 'Un botón «Agenda una visita» o «Cuéntanos qué te pareció» en tus correos.', tone: 'blue' },
                ],
            },
            { t: 'h', text: 'Insertarlo en tu página web' },
            {
                t: 'p',
                md: 'El código de **Insertar en tu sitio** es un pedacito de código que se pega en tu página (WordPress, Wix, Shopify o cualquier editor que permita insertar código HTML). El formulario aparece dentro del sitio y las respuestas llegan igual a tu lista.',
            },
            {
                t: 'p',
                md: 'Antes de copiarlo, elige en **Cómo va en tu sitio** una de las tres formas. Las tres reciben las respuestas igual; cambia sólo cómo se ve y cuándo se carga el formulario. Al lado tienes una **demostración en vivo**: una página de ejemplo con tu formulario funcionando de verdad, tal como quedaría (toca el botón de la demostración para abrir la ventana o el panel; ahí no se guarda ninguna respuesta).',
            },
            {
                t: 'cards',
                items: [
                    { icon: 'PanelsTopLeft', title: 'En la página', md: 'El formulario se ve dentro de tu página, como una parte más. Se carga sólo cuando la persona baja hasta él.', tone: 'blue' },
                    { icon: 'AppWindow', title: 'Ventana al hacer clic', md: 'Un botón (con el texto y el color que elijas) abre el formulario en una ventana sobre la página. No se carga nada hasta que alguien lo toca.', tone: 'violet' },
                    { icon: 'MousePointerClick', title: 'Botón flotante', md: 'Un botón fijo en una esquina de cada página donde pegues el código. Ideal para «Escríbenos» o «Agenda tu cita» en todo el sitio.', tone: 'mint' },
                ],
            },
            { t: 'h', text: 'Con su tarjeta o sin marco' },
            {
                t: 'p',
                md: 'Con **En la página** eliges además **cómo se ve en tu página**. Si vas a reemplazar el formulario de contacto que ya tenía tu sitio, **Sin marco** lo deja listo para ocupar exactamente ese lugar: sin fondo, sin borde, sin sombra y sin espacio alrededor, así los campos llegan al borde del hueco y el fondo es el de tu página.',
            },
            { t: 'anim', key: 'form-embed-bare', caption: '«Sin marco»: el formulario ocupa exactamente el hueco de la página de contacto, sin fondo ni espacio alrededor.' },
            {
                t: 'settings',
                title: 'Cómo se ve en tu página',
                rows: [
                    { name: 'Con su tarjeta', what: 'Se ve con su fondo, su tarjeta y su espacio alrededor, igual que el enlace directo.', tip: 'Si quieres que el fondo del formulario también se vea dentro de tu sitio, en **Diseño → Página** marca **Al insertarlo en otro sitio, mostrar el fondo**.' },
                    { name: 'Sin marco', what: 'Sin fondo, sin borde, sin sombra y sin espacio: los campos de borde a borde del espacio que le das. Toma la tipografía y los colores de los campos y del botón del diseño.', tip: 'Ideal como formulario de contacto de tu sitio. Para que combine, elige en **Diseño** colores y una fuente parecidos a los de tu página.' },
                ],
            },
            {
                t: 'steps',
                items: [
                    'Elígelo en **Compartir → Insertar en tu sitio → En la página → Cómo se ve en tu página**, o en **Diseño → Página → Insertado en tu sitio**. Es lo mismo en los dos lugares.',
                    'La demostración de al lado cambia al instante; también puedes verlo con el ícono del **mundo** arriba de la vista previa (**En tu sitio**), con una línea punteada en el espacio que le da la página.',
                    'Toca **Guardar**: el sitio donde ya lo pegaste se actualiza solo, sin cambiar el código.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: '«Sin marco» sólo aplica cuando el formulario está **dentro** de tu página. En la ventana, el panel lateral o el enlace directo siempre se ve con su tarjeta, para que no quede pegado a los bordes. Y el alto se ajusta solo a lo que tiene el formulario: no queda espacio en blanco debajo. La agenda de citas tiene la misma opción en **Diseño → Página**.',
            },
            { t: 'anim', key: 'embed-popup', caption: 'El botón flotante: el formulario se abre y se carga sólo cuando alguien lo toca.' },
            {
                t: 'p',
                md: 'Con la **ventana al hacer clic** o el **botón flotante** eliges además **cómo se abre**:',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Ventana', what: 'Al centro de la pantalla, sobre la página. Es la de siempre.' },
                    { name: 'Panel lateral', what: 'Entra deslizándose desde un costado (la derecha o la izquierda, en **Lado**) y la página se sigue viendo detrás. En el celular ocupa toda la pantalla.', tip: 'Ideal para «Escríbenos» o una cotización rápida sin sacar a la persona de lo que estaba leyendo.' },
                    { name: 'Pantalla completa', what: 'Ocupa toda la pantalla, sin distracciones.', tip: 'Para formularios largos, por pasos o de una pregunta por pantalla.' },
                ],
            },
            { t: 'anim', key: 'form-embed-side', caption: 'El botón del sitio abre el formulario en un panel que entra desde la derecha.' },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Si tu sitio tiene muchas visitas',
                md: 'Usa la **ventana** o el **botón flotante**: la mayoría de la gente mira la página y nunca abre el formulario, así que ni lo pide. Igual, la página del formulario se arma una sola vez y se guarda unos segundos para todos los visitantes, así aguanta muchas visitas a la vez sin ponerse lenta.',
            },
            {
                t: 'p',
                md: '¿Ya tienes un botón o un enlace en tu sitio? En **Ventana al hacer clic**, debajo del código, la app te muestra un atributo listo para copiar: pégalo dentro de tu botón y pega el script una sola vez en la página. Ese botón abrirá la ventana con el formulario.',
            },
            {
                t: 'settings',
                title: 'Más opciones',
                rows: [
                    { name: 'Sitios que pueden insertarlo', what: 'En **Compartir → Insertar en tu sitio**, debajo del código (tócalo para desplegarlo). Escribe cada sitio y pulsa Enter (ej.: tusitio.com). Vacío = cualquier sitio.', tip: 'Ponle tu dominio para que nadie copie tu formulario en otra página.' },
                    { name: 'Completar respuestas desde la dirección', what: 'En **Ajustes → Medir conversiones**. Permite que el enlace traiga respuestas ya escritas (`?nombre=Ana&origen=instagram`).', tip: 'Necesario para las preguntas ocultas que marcan de dónde vino cada respuesta.' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                md: 'La restricción de sitios sólo aplica a insertarlo: el enlace directo se abre igual desde cualquier lugar. Si quieres que el formulario deje de funcionar del todo, despublícalo.',
            },
            { t: 'h', text: 'El código QR' },
            {
                t: 'steps',
                items: [
                    'En el constructor, toca **Compartir** (o publícalo: la ventana se abre sola).',
                    'En la pestaña **Enlace y QR**, debajo del enlace, ya está dibujado con el enlace del formulario.',
                    'Toca **PNG** para usarlo en una publicación o un documento, o **SVG para imprenta** para que la imprenta lo haga del tamaño que quiera sin que se pixele.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'El QR lleva la marca de que viene del código impreso: en las **Estadísticas** del formulario, quienes lleguen por ahí aparecen como **Código QR** en «De dónde llegan». La agenda de citas también tiene su QR en **Compartir**.',
            },
            {
                t: 'example',
                title: 'Un consultorio odontológico',
                md: 'Sonrisa Clara, en Bogotá, insertó «Pide tu valoración» en la página de inicio de su sitio en WordPress, y en **Sitios que pueden insertarlo** escribió `sonrisaclara.com`. En Instagram usa el enlace con `?origen=instagram` y en el volante del consultorio, un QR con `?origen=volante`. A fin de mes, un tablero le muestra cuántas valoraciones llegaron por cada canal.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿El enlace cambia si edito el formulario?', a: 'No. Mientras el formulario exista, el enlace es el mismo; los cambios que guardes se ven al instante en él y en el sitio donde lo insertaste.' },
                    { q: '¿Se ve bien en el celular?', a: 'Sí. La página se adapta sola al ancho de la pantalla. Revísalo con el botón **Celular** de la vista previa.' },
                    { q: '¿Puedo ver cuántas respuestas lleva?', a: 'En **Configurar lista → Formularios** cada formulario muestra cuántas respuestas recibió y cuándo llegó la última, y el ícono de **Estadísticas** cuenta además cuántos lo abren y dónde lo dejan. Las respuestas mismas son los registros de la lista.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Ver el recorrido de formularios', tour: 'forms' },
                    { label: 'Siguiente: automatizar respuestas', article: 'formularios-automatizar' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-widget-contacto',
        route: '/settings?s=widgets',
        related: ['formularios-publicar', 'formularios-automatizar', 'agenda-que-es'],
        blocks: [
            {
                t: 'p',
                md: 'El **widget de contacto** es un botón redondo que queda fijo en una esquina de tu sitio. Al tocarlo, la persona elige cómo hablarte: **WhatsApp**, uno de tus **formularios** o tu **agenda de citas** (que se abren ahí mismo, en un panel tipo chat, sin salir de tu página), **llamarte**, **escribirte un correo** o abrir un **enlace** (tu catálogo, tu tienda). Lo que llenan queda como un registro en tu lista, igual que cualquier formulario.',
            },
            { t: 'anim', key: 'widget-contacto', caption: 'El botón abre el panel; «WhatsApp» pide nombre y celular, guarda el contacto y sigue en WhatsApp con el mensaje armado.' },
            { t: 'h', text: 'Crear tu widget' },
            {
                t: 'steps',
                items: [
                    'Ve a **Ajustes → Widget de contacto** y toca **Nuevo widget**. Escribe tu número de WhatsApp y, si quieres, elige un formulario: el widget nace con esos botones.',
                    'El editor se abre a pantalla completa: las secciones a la izquierda, la elegida al centro y la vista previa a la derecha. En **Botones** agrega lo que quieras ofrecer (hasta 8): WhatsApp, un formulario, tu agenda, llamar, correo o un enlace. Ordénalos con las flechas.',
                    'En **Apariencia** elige si al tocar el botón se abre un **panel tipo chat** (con un saludo) o los **botones apilados**, el lado de la pantalla, el color y el texto del botón.',
                    'A la derecha ves el widget de verdad sobre una página de ejemplo, en computador o celular. Puedes tocar los botones: un formulario o la agenda se abren de prueba y no se guarda nada.',
                    'Toca **Guardar** (o Ctrl+S). En **Instalar** enciende **Publicado** y copia el **código para tu sitio**.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'El código se pega **una sola vez** en el pie de tu sitio (antes de `</body>`) y el botón aparece en todas las páginas. En WordPress, con un plugin para agregar código al pie o en el tema. Si después cambias los botones o los colores, el sitio se actualiza solo: no hay que volver a pegar nada.',
            },
            { t: 'h', text: 'WhatsApp con sus datos primero' },
            {
                t: 'p',
                md: 'Un botón de WhatsApp común abre WhatsApp con tu número y un mensaje ya escrito (por ejemplo, «Hola, vengo de {{pagina}}», con el nombre de la página donde estaba la persona). El problema: si después no escribe, no sabes quién era. Con **Pedir sus datos antes de abrir WhatsApp**, primero llena un formulario corto —por ejemplo **nombre y celular**—, el contacto **queda en tu lista** y recién ahí se abre WhatsApp con el mensaje armado con sus respuestas: «Hola, soy {{nombre}} y vengo de {{pagina}}».',
            },
            {
                t: 'steps',
                items: [
                    'Arma un formulario corto en la lista donde quieres recibir los contactos (por ejemplo, **Prospectos**) con las preguntas que necesitas, y publícalo.',
                    'En el botón de WhatsApp del widget, enciende **Pedir sus datos antes de abrir WhatsApp** y elige ese formulario.',
                    'Escribe el mensaje: toca las variables de abajo para sumar **la página de tu sitio** o cualquiera de las respuestas.',
                    'Con el contacto en la lista, una **automatización** puede avisarle al equipo, asignarlo o mandarle un mensaje por tu integración de WhatsApp.',
                ],
            },
            {
                t: 'settings',
                title: 'Los botones',
                rows: [
                    { name: 'WhatsApp', what: 'Abre WhatsApp con tu número y un mensaje ya escrito. Tu número no se ve en el código de tu sitio: el botón pasa por la app y de ahí a WhatsApp.', tip: 'Con «Pedir sus datos antes», queda el registro en tu lista.' },
                    { name: 'Formulario', what: 'Abre uno de tus formularios publicados dentro del panel, como un chat.', tip: 'Los formularios se arman en los Ajustes de cada lista → Formularios.' },
                    { name: 'Agendar una cita', what: 'Abre tu agenda: la persona elige el día y la hora sin salir de tu sitio.' },
                    { name: 'Llamar', what: 'En el celular llama directo a tu número.' },
                    { name: 'Correo', what: 'Abre el correo de la persona con tu dirección y el asunto que elijas.' },
                    { name: 'Enlace', what: 'Lleva a cualquier página que empiece con https:// (tu catálogo, tu tienda, tus preguntas frecuentes).' },
                ],
            },
            {
                t: 'settings',
                title: 'Apariencia',
                rows: [
                    { name: 'Panel tipo chat', what: 'Un saludo («¡Hola! ¿En qué te ayudamos?»), el logo de tu empresa y los botones como tarjetas. Un formulario o la agenda se abren dentro del panel.' },
                    { name: 'Botones apilados', what: 'Los botones salen uno sobre otro, encima del botón redondo, con su nombre al lado. Ocupa menos lugar.' },
                    { name: 'En el celular, una barra fija abajo', what: 'En vez del botón redondo, los botones van en una barra a lo ancho de la pantalla (con más de tres, los demás en «Más»).', tip: 'En el celular el panel se abre a pantalla completa.' },
                    { name: 'Separación del borde', what: 'Cuántos píxeles queda del costado y de abajo, por si tu sitio ya tiene otro botón en esa esquina.' },
                ],
            },
            { t: 'h', text: 'Los formularios, como un chat' },
            {
                t: 'p',
                md: 'Dentro del widget, un formulario (y el de «Pedir sus datos antes») se abre **como un chat**: cada pregunta en una burbuja, la respuesta de la persona en otra y lo ya respondido arriba. Si se equivocó, toca su respuesta y vuelve a esa pregunta. Lo que se guarda es lo mismo de siempre. Si prefieres que se vea como lo armaste, apaga **Abrirlo como un chat** en el botón.',
            },
            { t: 'h', text: 'Varias personas atienden el WhatsApp' },
            {
                t: 'p',
                md: 'Si en tu equipo varias personas atienden WhatsApp, el botón puede **repartir** las conversaciones: cada persona que toca WhatsApp le llega a una de ellas, **por turnos** (una y una) o **al azar**. Sus números no aparecen en tu sitio: el reparto lo hace la app.',
            },
            {
                t: 'steps',
                items: [
                    'En el botón de WhatsApp, enciende **Varias personas atienden**. Tu número pasa a ser la primera persona.',
                    'Agrega a cada una con su **nombre** y su **número de WhatsApp** (hasta 10). Si es del equipo, elígela en la lista de abajo.',
                    'Elige el **Reparto**: por turnos o al azar.',
                    'Con **Pedir sus datos antes**, puedes elegir el campo **Persona** de la lista donde queda **quién atiende** cada contacto: el registro nace asignado a esa persona.',
                    'En el mensaje, la variable **Quién atiende** escribe su nombre: «Hola {{asesor}}, soy {{nombre}}».',
                ],
            },
            { t: 'h', text: 'Horario de atención' },
            { t: 'anim', key: 'widget-horario', caption: 'En horario se ve «En línea» y el WhatsApp; fuera de horario, el aviso con cuándo vuelven a atender y el formulario.' },
            {
                t: 'p',
                md: 'En la sección **Horario** enciende **Usar un horario de atención** y marca los días y horas en que se atiende. El panel dice **En línea** o **Fuera de horario** y, fuera de horario, tu mensaje con **cuándo vuelven a atender** («Abrimos mañana a las 8:00 a. m.»), en la hora de la persona que visita tu sitio.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Días y horas', what: 'Uno o varios tramos por día (por ejemplo, de 8 a 12 y de 2 a 6).' },
                    { name: 'Zona horaria', what: 'La de tu empresa, salvo que elijas otra.' },
                    { name: 'Festivos', what: 'Los festivos de un país se ven como fuera de horario. Salen del calendario oficial y se actualizan solos.' },
                    { name: 'Cuándo se ve cada botón', what: 'En **Botones**, al abrir cada uno, elige: **Siempre**, **Sólo en horario** (WhatsApp, llamar) o **Sólo fuera de horario** (un formulario para que te dejen un mensaje).', tip: 'En la vista previa, toca «En horario» o «Fuera de horario» para ver cada caso.' },
                ],
            },
            { t: 'h', text: 'Dónde aparece y el saludo' },
            {
                t: 'p',
                md: 'Pega el código **una sola vez** en todo tu sitio y elige en la sección **Dónde aparece** en qué páginas se ve: en todas, **sólo en las que contienen** ciertas palabras en la dirección (por ejemplo, «planes, cotizacion») o **en todas menos** algunas (como el pago). También puedes mostrarlo sólo en el celular o sólo en el computador, y hacer que aparezca a los segundos o cuando la persona baja por la página: así no tapa nada apenas entra.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Páginas', what: 'Todas, sólo las que contienen las palabras o todas menos esas. Sin importar mayúsculas ni tildes.' },
                    { name: 'Dispositivos', what: 'Todos, sólo computador o sólo celular.' },
                    { name: 'Aparece a los (segundos)', what: 'Cuánto tiempo en la página antes de mostrarse. 0 = enseguida.' },
                    { name: 'Aparece al bajar (%)', what: 'Cuánto tiene que bajar la persona por la página. 0 = no hace falta.' },
                    {
                        name: 'Saludar antes de que abran el widget',
                        what: 'En su propia sección, **Saludo**: un mensaje junto al botón («¿Dudas con los planes?») a los segundos que elijas, con un texto distinto por página si quieres. Tocarlo abre el widget; si lo cierran, no vuelve en esa visita.',
                        tip: 'Con el saludo encendido, la vista previa se muestra cerrada para que lo veas.',
                    },
                ],
            },
            { t: 'h', text: 'Estadísticas' },
            {
                t: 'p',
                md: '**Estadísticas** (arriba, junto a «Editar») muestra, por día y en los últimos 7, 30 o 90 días, en cuántas **visitas** apareció el widget (una por visita, aunque la persona recorra varias páginas), cuántas lo **abrieron**, los **toques** de cada botón y los **contactos**: quienes dejaron sus datos en el formulario o agendaron desde ese botón. También en cuántas visitas se vio el saludo y cuántas lo tocaron, y si vienen del celular o del computador. Son conteos: no se guarda nada de cada persona.',
            },
            { t: 'h', text: 'Medir conversiones en Google Ads y Meta' },
            {
                t: 'p',
                md: 'Los botones que abren un **formulario**, la **agenda** o la **tienda** miden con lo suyo: la etiqueta de Google Ads, el píxel de Meta y de dónde llegó cada registro se configuran en ese formulario, esa agenda o esa tienda (el botón trae el enlace **Abrir su medición**), y funcionan igual dentro del widget. Los botones **directos** (WhatsApp, llamar, correo y enlace) se miden en la sección **Medición** del widget: cada clic le avisa a tu sitio con un evento para Tag Manager (su nombre se copia ahí mismo), y ahí sumas tu acción de Google Ads, el evento «Contact» del píxel de Meta, una etiqueta distinta por página y un valor fijo. En cada botón eliges si su clic cuenta (los enlaces no cuentan hasta que lo enciendas).',
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Escríbele tú primero',
                md: 'Con una automatización «Cuando se envía un formulario», a quien deja sus datos le llega tu WhatsApp en segundos, aunque no haya escrito. En **Ideas para tu negocio** está lista: «Escríbele por WhatsApp a quien te deja sus datos en tu sitio». Funciona con tu WhatsApp por código QR (que manda texto libre); con WhatsApp oficial de Meta hace falta una plantilla aprobada.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Se pone lento mi sitio?', a: 'No. El código carga el widget cuando la página termina de cargar y sólo trae un botón chico; los formularios y la agenda se cargan cuando alguien los abre.' },
                    { q: '¿Puedo tener varios widgets?', a: 'Sí, por ejemplo uno para tu sitio y otro para tu tienda, con botones distintos. Cada uno tiene su propio código.' },
                    { q: '¿Y si lo despublico?', a: 'El código pegado deja de mostrar el botón (no sale ningún cartel en tu sitio). Lo vuelves a publicar cuando quieras, sin cambiar el código.' },
                    { q: '¿Puedo limitarlo a mi sitio?', a: 'Sí: en **Instalar → Sitios donde puede aparecer** escribe tus dominios. Fuera de ellos, el widget no se muestra.' },
                    { q: '¿Cuenta un contacto de WhatsApp directo?', a: 'Se cuenta el toque en el botón (y, si lo mides, llega a Google Ads y Meta como conversión); la conversación sigue en WhatsApp. Si quieres que quede como contacto en tu lista, enciende **Pedir sus datos antes de abrir WhatsApp**.' },
                    { q: '¿Qué pasa si una persona sale del equipo?', a: 'Su número sigue atendiendo hasta que la quites del botón, pero los registros dejan de asignársele.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a Widget de contacto', to: '/settings?s=widgets' },
                    { label: 'Siguiente: publicar e insertar un formulario', article: 'formularios-publicar' },
                ],
            },
        ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
        id: 'formularios-medir-conversiones',
        route: '/lists',
        related: ['formularios-publicar', 'formularios-estadisticas', 'agenda-publicar', 'formularios-automatizar'],
        blocks: [
            {
                t: 'p',
                md: 'Si haces campañas en **Google Ads** o en **Meta** (Facebook e Instagram) y tu formulario o tu agenda están **insertados en tu sitio web**, puedes saber cuántas personas que llegaron por un anuncio terminaron enviando el formulario o agendando una cita. Eso es una **conversión**, y es lo que usa Google para decirte qué campaña vale la pena.\n\nEl formulario vive dentro de un marco de **otro dominio** dentro de tu página, así que la etiqueta de Google de tu sitio **no ve** lo que pasa adentro. Por eso, cuando alguien envía, el formulario le **avisa a tu sitio**, y el script de inserción convierte ese aviso en un evento **de tu sitio**: justo donde aterrizó el anuncio, que es donde Google atribuye la conversión.',
            },
            { t: 'anim', key: 'form-conversions', caption: 'Alguien llega por un anuncio, envía el formulario y tu sitio registra la conversión; el registro guarda de qué campaña vino.' },
            { t: 'h', text: 'Lo que le llega a tu sitio' },
            {
                t: 'cards',
                items: [
                    { icon: 'BarChart3', title: 'Google Tag Manager', md: 'Sin configurar nada: cada envío deja el evento **imagina_form_submit** (o **imagina_booking** en la agenda) en el `dataLayer`, con el valor, la moneda y un id único.', tone: 'blue' },
                    { icon: 'MousePointerClick', title: 'Google Ads', md: 'Si pegas tu etiqueta de conversión, se dispara con la etiqueta de Google que ya tiene tu sitio (`gtag`), con el valor y el id del envío para no contarla dos veces.', tone: 'mint' },
                    { icon: 'Megaphone', title: 'Píxel de Meta', md: 'Registra **Lead** (formulario) o **Schedule** (cita) con el píxel que ya tiene tu sitio.', tone: 'violet' },
                    { icon: 'Megaphone', title: 'ChatGPT Ads, TikTok, Microsoft y LinkedIn', md: 'Con la etiqueta de cada una que ya tiene tu sitio: el evento estándar de formulario o de cita, con el valor y el id del envío.', tone: 'amber' },
                    { icon: 'Code', title: 'Cualquier otra herramienta', md: 'Un evento del navegador (`imagina:form-submit` o `imagina:booking`) para quien programa su propio seguimiento.', tone: 'slate' },
                ],
            },
            { t: 'h', text: 'Cómo se activa' },
            {
                t: 'steps',
                items: [
                    'Inserta el formulario o la agenda en tu sitio con el código de **Compartir → Insertar en tu sitio** (en la página, en una ventana, en un panel lateral o con el botón flotante: todos sirven).',
                    'Abre el constructor del formulario y entra a **Ajustes → Medir conversiones** (en la agenda, la sección **Medir conversiones**).',
                    'Si usas **Google Tag Manager**, no tienes que hacer nada más aquí: arma allá un activador de **evento personalizado** con el nombre del evento que te muestra la app.',
                    'Si **no** usas Tag Manager, pega el fragmento del evento de tu conversión de Google Ads (el que tiene «send_to»). La app reconoce el código aunque pegues el bloque completo.',
                    'Si tienes el píxel de Meta, activa **Registrar «Lead» en el píxel de Meta del sitio**.',
                    'Si anuncias en **ChatGPT**, **TikTok**, **Microsoft (Bing)** o **LinkedIn**, actívalos en **Otras plataformas de anuncios** (LinkedIn pide el número de tu conversión).',
                    'Elige el **valor** de la conversión y toca **Guardar**.',
                ],
            },
            {
                t: 'settings',
                title: 'Los ajustes de «Medir conversiones»',
                rows: [
                    { name: 'Etiqueta de conversión de Google Ads', what: 'El «AW-123456789/AbC…» de tu acción de conversión. En Google Ads: Objetivos → Conversiones → tu acción → Configurar la etiqueta.', tip: 'Si ya armaste la etiqueta en Tag Manager con el evento, déjalo vacío: con las dos, la misma conversión no se cuenta dos veces gracias al id del envío, pero es más simple tener una sola.' },
                    { name: 'Registrar «Lead» / «Schedule» en Meta', what: 'Manda el evento estándar al píxel de Meta que ya tiene tu sitio, con el mismo id del envío.' },
                    {
                        name: 'Otras plataformas de anuncios',
                        what: 'ChatGPT Ads (lead_created o appointment_scheduled), TikTok (SubmitForm o Schedule), Microsoft Ads (la acción submit_lead_form o book_appointment, para una conversión de «evento personalizado») y LinkedIn (el número de tu conversión de Campaign Manager).',
                        tip: 'Funcionan con la etiqueta de cada plataforma ya instalada en tu sitio; en el enlace directo no se cargan. No van por regla de página.',
                    },
                    { name: 'Valor de la conversión', what: 'Sin valor, un valor fijo (por ejemplo, lo que vale para ti un cliente nuevo), lo que se cobra al enviar, el resultado de un cálculo del formulario o, en la agenda, el precio del servicio.', tip: 'Con un valor, Google Ads te muestra cuánto vale cada campaña y no sólo cuántos llegaron.' },
                    { name: 'Conversiones mejoradas', what: 'Además manda el correo y el teléfono de quien respondió a las etiquetas de tu sitio. Google los cifra antes de usarlos y atribuye mejor.', tip: 'Es un dato personal: actívalo sólo si tu política de datos lo contempla y si en Google Ads activaste las conversiones mejoradas.' },
                ],
            },
            { t: 'h', text: 'Una etiqueta distinta por página' },
            {
                t: 'p',
                md: 'La etiqueta de conversión se dispara en **todas** las páginas donde está insertado el formulario. Si el mismo formulario está en la página de contacto y en una **landing** de una campaña, y quieres medir esa landing con su propia acción de Google Ads, no hace falta otro formulario: agrega una **regla por página**.\n\nEn **Medir conversiones → Una etiqueta distinta por página**, toca **Agregar una regla por página**, escribe en **Si la página contiene** una parte de la dirección de la landing (por ejemplo `landing-navidad`) y pega su etiqueta. Arriba queda la etiqueta de **las demás páginas**: déjala vacía si sólo quieres medir la landing. Con **Probar con una página** pegas una dirección y ves qué se dispara ahí.',
            },
            { t: 'anim', key: 'conversion-page-rules', caption: 'El mismo formulario en dos páginas: desde la landing se registra la conversión «Navidad»; desde Contacto, la de las demás páginas.' },
            {
                t: 'settings',
                rows: [
                    { name: 'Si la página contiene', what: 'Una parte de la dirección de la página de tu sitio, sin mayúsculas ni tildes. Varias separadas por coma valen como «cualquiera».', tip: 'Los parámetros de campaña (utm, gclid) no cuentan: para separar por campaña, guarda la campaña en su columna.' },
                    { name: 'Etiqueta de Google Ads', what: 'La acción de conversión de esas páginas. Vacía = en esas páginas no se dispara Google Ads.' },
                    { name: 'Píxel de Meta', what: 'Si en esas páginas se registra «Lead» (o «Schedule» en la agenda).' },
                    { name: 'El orden', what: 'Gana la primera regla que coincide; con las flechas cambias cuál se revisa antes.' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                title: '¿Y si la landing necesita otro formulario?',
                md: 'Si además quieres otras preguntas, otra página de gracias u otras automatizaciones para esa landing, toca **Duplicar** en la lista de formularios: la copia trae todo lo del original, nace sin publicar y tiene su propio enlace. Pégala sólo en la landing y ponle su etiqueta.\n\nNo recomendamos medir **sólo** con una página de gracias: se cuenta de más si alguien la recarga o entra directo, y se pierde si la persona cierra antes de que cargue. Sirve para mostrar algo después de enviar; para medir, mejor la etiqueta.',
            },
            { t: 'anim', key: 'form-duplicate', caption: 'Un clic en Duplicar y aparece la copia, sin publicar y con su propio enlace.' },
            { t: 'h', text: 'Saber de qué campaña vino cada registro' },
            {
                t: 'p',
                md: 'Medir en Google Ads te dice **cuántas** conversiones trajo cada campaña. Guardar el origen te dice **cuáles registros** vinieron de cada una, en tu propia lista: así puedes armar un tablero «clientes por campaña» o saber cuánto vendiste a los que llegaron por Instagram.\n\nEso se elige en **Ajustes → Origen y etiquetas**: la página desde donde se envió, el sitio de donde llegó la persona y, en **Campaña y anuncio**, los utm y los id de clic. Elige en qué columna va cada dato o toca **Crear las columnas**. Esas columnas se llenan solas: no se preguntan en el formulario. En la agenda están en la misma sección **Medir conversiones**.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Origen, Medio, Campaña (utm)', what: 'Lo que traen los enlaces de tus anuncios: «utm_source=google», «utm_campaign=navidad».' },
                    { name: 'ID de clic de Google / de Meta', what: 'El gclid o el fbclid que el anuncio le agrega a la dirección. Sirve para subir conversiones a mano o cruzar datos.' },
                    { name: 'Página desde donde se envió', what: 'La dirección exacta de la página de tu sitio donde estaba el formulario, sin la campaña ni el ancla. Si lo abren por el enlace directo, la dirección del formulario.' },
                    { name: 'Llegó desde', what: 'El sitio de donde venía la persona (Google, Instagram, otro sitio).' },
                ],
            },
            {
                t: 'callout',
                tone: 'tip',
                title: 'Pega el script en todas las páginas',
                md: 'Muchas personas llegan por el anuncio a tu página de inicio y después navegan hasta la de contacto. El script de inserción recuerda la campaña de la **primera** página de la visita, así que si lo pegas en todas las páginas (pesa muy poco y no carga el formulario hasta que alguien lo abre), la campaña no se pierde en el camino.',
            },
            { t: 'h', text: 'Llevar a una página de gracias' },
            {
                t: 'p',
                md: 'En **Ajustes → Después de enviar** (y en la agenda, en **Medir conversiones**) puedes llevar a la persona a una **página de gracias** de tu sitio, por ejemplo `https://tusitio.com/gracias`. Es útil si ya mides las conversiones con esa página. Puedes elegir mostrar el agradecimiento unos segundos antes de ir, y la página entera (no sólo el marco) es la que va a la página de gracias.\n\nLa dirección puede llevar **variables** que se completan con cada envío: `https://tusitio.com/gracias?plan={{plan}}&id={{envio.id}}&valor={{valor}}`. En la agenda también `{{cita.servicio}}`, `{{cita.fecha}}` y `{{cita.hora}}`.',
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'El correo y el teléfono nunca van en la dirección',
                md: 'Google Analytics no permite datos personales en las direcciones de las páginas. Por eso las variables del correo y del teléfono quedan vacías en la página de gracias, aunque las escribas. Las variables siempre van después del dominio: la dirección no puede cambiar de sitio con lo que escribe un visitante.',
            },
            { t: 'h', text: 'Si el anuncio lleva directo al enlace' },
            {
                t: 'p',
                md: 'A veces no hay sitio de por medio: el anuncio de Instagram o de Google lleva **directo al enlace** del formulario o de la agenda. Como ahí no está la etiqueta de tu sitio, la página puede **cargar tus etiquetas** por su ID y registrar la conversión ella misma.\n\nEn **Medir conversiones**, activa **Cargar mis etiquetas en el enlace directo** y completa lo que uses: la conversión de Google Ads sale de la etiqueta que pegaste arriba, y puedes sumar el **ID de Google Analytics** (empieza con «G-») y el **ID del píxel de Meta** (sólo números). Puedes pegar el fragmento completo que te dan Google o Meta: la app toma sólo el ID.',
            },
            {
                t: 'settings',
                rows: [
                    { name: 'Google Ads', what: 'Usa la etiqueta de conversión de arriba. Registra la visita y, al enviar, la conversión con su valor y el id del envío.' },
                    { name: 'ID de Google Analytics', what: 'Registra la visita y el evento «generate_lead» al enviar (o al agendar).' },
                    { name: 'ID del píxel de Meta', what: 'Registra la visita y «Lead» al enviar (o «Schedule» al agendar), con el id del envío para no contarlo dos veces.' },
                    { name: 'Aviso de cookies', what: 'Una línea debajo del formulario: «Esta página usa cookies de Google y Meta para medir las campañas».', tip: 'Menciona estas cookies en tu política de datos.' },
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Seguro para ti y para quien responde',
                md: 'Las etiquetas se cargan **sólo por su ID**: no se pega código. Se cargan cuando la página ya se vio, así el formulario abre igual de rápido. Quedan **encerradas**: sólo pueden hablar con Google y Meta, nunca leer nada de la app aunque quien abra el enlace sea alguien de tu equipo con la sesión abierta. Y a Google y Meta sólo les llega la campaña de la dirección: las respuestas precargadas desde el enlace nunca. Insertado en tu sitio, al actualizar un registro o en la vista previa, las etiquetas no se cargan.',
            },
            {
                t: 'example',
                title: 'Un taller de motos que pauta en Google',
                md: 'El taller paga anuncios de «mantenimiento de motos en Medellín» que llevan a su sitio. En la página del servicio está insertado el formulario «Pide tu cita». En **Medir conversiones** pega la etiqueta de su acción «Solicitud de cita» y pone un valor fijo de **$80.000**, y en **Origen y etiquetas** crea las columnas de la campaña. Cada solicitud cuenta como una conversión en Google Ads con su valor, y en la lista **Solicitudes** cada fila dice de qué campaña vino. A fin de mes arma un tablero agrupado por **Campaña** y ve que «frenos» trae el doble de clientes que «aceite».',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Tengo que pegar el código de Google Ads dentro del formulario?', a: 'No. Los formularios y las agendas no cargan códigos de afuera. Tu etiqueta de Google sigue en tu sitio y el formulario sólo le avisa cuándo alguien envió.' },
                    { q: '¿Funciona si comparto el enlace directo, sin insertarlo en mi sitio?', a: 'Sí. La página de gracias y el origen (los utm del enlace) funcionan siempre, y si activas **Cargar mis etiquetas en el enlace directo**, la página registra la conversión en Google Ads, Google Analytics y Meta por su ID.' },
                    { q: 'Lo pegué en una página para probar HTML y no carga. ¿Qué pasa?', a: 'Esas páginas muestran tu código dentro de un marco protegido que no tiene dirección propia, y ningún navegador deja cargar ahí un formulario de otro sitio. Pruébalo en una página real de tu sitio (un borrador sirve) y revisa que el dominio esté en **Sitios donde se puede insertar**.' },
                    { q: '¿Se cuenta dos veces si la persona recarga la página?', a: 'No. Cada envío tiene un id único que viaja como id de la transacción, y Google y Meta lo usan para no contar dos veces.' },
                    { q: 'Con Tag Manager, ¿cómo sé qué regla coincidió?', a: 'El evento del `dataLayer` lleva `conversion_rule` con el nombre de la regla (vacío en las demás páginas). También puedes filtrar en Tag Manager por la página con la variable «Page Path».' },
                    { q: '¿Qué pasa si la respuesta espera la confirmación por correo?', a: 'El evento sale al enviar, con la marca de que espera la confirmación, para que puedas decidir en Tag Manager si la cuentas o no.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Cómo insertarlo en tu sitio', article: 'formularios-publicar' },
                ],
            },
        ],
    },
    {
        id: 'formularios-origen',
        route: '/lists',
        related: ['formularios-automatizar', 'formularios-medir-conversiones', 'formularios-publicar'],
        blocks: [
            {
                t: 'p',
                md: 'Una lista puede recibir registros de **varios formularios** y un mismo formulario puede estar **insertado en varias páginas** de tu sitio. Para saber de dónde llegó cada registro, en el constructor del formulario entra a **Ajustes → Origen y etiquetas**. Ahí eliges tres cosas que se guardan solas en cada registro que llega por ese formulario.',
            },
            { t: 'anim', key: 'form-origin', caption: 'El mismo formulario en dos páginas: cada registro llega con su página, el nombre del formulario y su etiqueta.' },
            {
                t: 'settings',
                title: 'Lo que puedes guardar en cada registro',
                rows: [
                    { name: 'Página desde donde se envió', what: 'La dirección de la página de tu sitio donde estaba el formulario (por ejemplo `tusitio.com/servicios/diseno`). Se guarda limpia: sin el ancla ni los parámetros de campaña, pero con el resto (por ejemplo `?producto=taza`).', tip: 'Funciona con el código de inserción, con un marco sin el script y con el enlace directo (ahí se guarda la dirección del formulario).' },
                    { name: 'Llegó desde', what: 'El sitio de donde venía la persona antes de llegar a tu página: Google, Instagram u otro sitio.' },
                    { name: 'Nombre del formulario', what: 'El nombre interno (el que ves en la lista de formularios) o el título que ve la persona, en una columna de texto. Toca **Crear la columna «Formulario»** si no tienes una.' },
                    { name: 'Valores fijos', what: 'Una etiqueta, un estado, el responsable, el equipo, una casilla, una fecha… lo que quieras que tenga cada registro de este formulario. Por ejemplo **Etiquetas = Landing Navidad** y **Estado = Nuevo**.', tip: 'Si el formulario también pregunta ese campo, gana lo que respondió la persona. En «varias opciones» se suman las dos.' },
                    { name: 'Campaña y anuncio', what: 'Los utm (origen, medio, campaña…) y los id de clic de Google y Meta, cada uno en su columna. Lo explicamos en «Medir conversiones».' },
                ],
            },
            { t: 'h', text: 'Cómo se configura' },
            {
                t: 'steps',
                items: [
                    'Abre el formulario en **Configurar lista → Formularios** y toca **Ajustes** arriba.',
                    'Toca **Origen y etiquetas**.',
                    'En **Página desde donde se envió**, toca **Crear las columnas** (crea «Página de origen» y «Llegó desde») o elige columnas que ya tengas.',
                    'En **Nombre del formulario**, toca **Crear la columna «Formulario»** y elige si guardar el nombre interno o el título.',
                    'En **Valores fijos**, agrega los campos que quieras y elige qué poner en cada uno.',
                    'Toca **Guardar**. Desde ahora, cada registro nuevo llega con esos datos.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                title: 'Las columnas se llenan solas',
                md: 'Las columnas que eliges aquí no se preguntan en el formulario: la persona no las ve. Y una misma columna no puede guardar dos cosas: si la usas para la página, no se ofrece para el nombre del formulario ni como valor fijo.',
            },
            { t: 'h', text: 'Una automatización distinta para cada página' },
            {
                t: 'p',
                md: 'En una automatización con el disparador **Cuando se envía un formulario** puedes escribir **Sólo si la página desde donde se envió contiene** una parte de la dirección: `navidad`, `/servicios/diseno` o varias separadas por coma. No importan las mayúsculas ni las tildes. Y en **Excepto si contiene** lo que quieras dejar afuera (por ejemplo `/pruebas`).\n\nEn los correos y mensajes tienes `{{formulario.nombre}}`, `{{formulario.titulo}}`, `{{formulario.pagina}}`, `{{formulario.llego_desde}}` y la campaña (`{{formulario.utm_campaign}}`, `{{formulario.utm_source}}`…). Esas variables funcionan aunque no hayas elegido columnas para guardarlas.',
            },
            {
                t: 'example',
                title: 'Una tienda de regalos con varias landings',
                md: 'Detalles Andinos tiene el mismo formulario «Escríbenos» en su página de inicio y en la landing de Navidad, y otro formulario «Cotización empresarial» en la de regalos corporativos; todos llegan a la lista **Contactos**. En **Origen y etiquetas** guarda la página y el nombre del formulario, y el formulario de cotizaciones pone **Etiquetas = Empresas** y **Responsable = Laura**. Una automatización con «la página contiene `navidad`» le manda a ventas un WhatsApp con `{{formulario.pagina}}`. En la tabla agrupa por **Formulario** y ve cuántos contactos trajo cada uno.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Los registros que ya tenía se completan?', a: 'No. Sólo los que llegan desde que guardas. Los anteriores no tienen de dónde sacar la página.' },
                    { q: 'Inserté el formulario sin el script, sólo el marco. ¿Igual guarda la página?', a: 'Sí, en la mayoría de los navegadores: el marco sabe en qué página está. Con el código de inserción completo, además guarda la campaña aunque la persona haya navegado por tu sitio antes de llegar.' },
                    { q: '¿Puedo poner una etiqueta distinta según la respuesta?', a: 'Los valores fijos son iguales para todos los registros del formulario. Para que dependan de una respuesta, usa una automatización con una condición, o pregunta ese campo en el formulario.' },
                    { q: '¿Y en la agenda de citas?', a: 'En el constructor de la agenda, en **Ajustes → Medir conversiones**, eliges las columnas de **De dónde llegó cada cita**.' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Automatizar las respuestas', article: 'formularios-automatizar' },
                ],
            },
        ],
    },
    {
        id: 'formularios-automatizar',
        route: '/lists',
        related: ['formularios-que-son', 'formularios-correo-seguridad', 'portal-dar-acceso'],
        blocks: [
            {
                t: 'p',
                md: 'Que la respuesta llegue a la lista es la mitad del trabajo. La otra mitad es **reaccionar rápido**: avisarle al equipo, contestarle a la persona, asignar a alguien, poner una fecha límite. Para eso está el disparador de automatización **Cuando se envía un formulario**: corre cada vez que llega una respuesta, con el registro ya creado.',
            },
            { t: 'anim', key: 'form-automation', caption: 'Llega una respuesta, la automatización responde por correo y avisa al equipo.' },
            { t: 'h', text: 'Cómo se arma' },
            {
                t: 'steps',
                items: [
                    'Abre la lista y toca **Automatizaciones** (arriba a la derecha) y después crea una nueva.',
                    'En la tarjeta de inicio (**Empieza cuando**), elige **Cuando se envía un formulario**.',
                    'En **Formulario**, deja **Cualquier formulario de esta lista** o elige uno en particular (por ejemplo sólo «Cotizaciones · sitio web»).',
                    'Agrega las acciones: **Enviar email**, **Actualizar un campo**, **Crear un registro**, un mensaje de WhatsApp de una app conectada, **Pedirle a un agente**…',
                    'Si el mismo formulario está en varias páginas de tu sitio, escribe en **Sólo si la página desde donde se envió contiene** una parte de la dirección (por ejemplo `navidad` o `/servicios/`). Puedes poner varias separadas por coma.',
                    'Usa las variables de las respuestas, por ejemplo `{{nombre}}`, `{{formulario.nombre}}` (el nombre del formulario que llenaron) o `{{formulario.pagina}}` (la página desde donde se envió).',
                    'Guarda y actívala. Haz una prueba respondiendo tú el formulario.',
                ],
            },
            {
                t: 'callout',
                tone: 'info',
                md: 'Si el formulario confirma el correo con un clic, la automatización corre sólo cuando la persona confirma. Y como el disparador es de esa lista, también reacciona igual que **Cuando se crea un registro**, pero sólo para lo que llegó por un formulario: lo que crea tu equipo a mano no lo dispara.',
            },
            { t: 'h', text: 'Recetas listas para copiar' },
            {
                t: 'cards',
                items: [
                    { icon: 'Mail', title: 'Respuesta automática', md: '**Enviar email** a `{{email}}`: «Hola {{nombre}}, recibimos tu solicitud. Te contactamos en menos de 24 horas».', tone: 'blue' },
                    { icon: 'BellRing', title: 'Aviso al equipo', md: '**Enviar email** al correo de ventas con el resumen, o un mensaje a un canal de Slack conectado.', tone: 'amber' },
                    { icon: 'UserCheck', title: 'Asignar un responsable', md: '**Actualizar un campo**: Responsable = la vendedora de esa zona, con una condición por ciudad.', tone: 'violet' },
                    { icon: 'CalendarClock', title: 'Fecha límite', md: '**Actualizar un campo**: «Responder antes de» = `{{date.today|+1d}}`.', tone: 'rose' },
                    { icon: 'MessageCircle', title: 'WhatsApp de bienvenida', md: 'Si tienes WhatsApp conectado, una plantilla de bienvenida al `{{telefono}}` que dejaron.', tone: 'mint' },
                    { icon: 'Sparkles', title: 'Clasificar con IA', md: '**Pedirle a un agente** que lea la solicitud y ponga la prioridad y la categoría.', tone: 'cyan' },
                ],
            },
            { t: 'h', text: 'Sin automatizaciones también te enteras' },
            {
                t: 'p',
                md: 'Cada respuesta es un registro común: aparece al instante en la tabla y en los tableros para todos los que tengan la lista abierta, y si ordenas por fecha de creación ves lo último arriba. Si quieres que alguien se entere sin abrir la lista, usa una automatización de aviso al equipo, o un tablero con un indicador de las respuestas de hoy.',
            },
            {
                t: 'example',
                title: 'Una agencia de seguros',
                md: 'Seguros Andinos, en Quito, recibe cotizaciones de seguros de auto. Su automatización **Cuando se envía un formulario** hace tres cosas: (1) envía un correo a `{{correo}}` con «Hola {{nombre}}, tu cotización para el {{marca}} {{modelo}} está en proceso»; (2) si el **Valor del vehículo** es mayor que 80.000.000, pone **Prioridad = Alta** y asigna a la asesora senior; (3) si no, asigna por turno. El tiempo de primera respuesta bajó de un día a una hora.',
            },
            {
                t: 'faq',
                items: [
                    { q: '¿Puedo contestarle a la persona desde la ficha del registro?', a: 'Sí, con una automatización que envía un correo o, si conectaste un buzón de soporte, con **Responder por correo** desde la ficha. Un correo a mano también sirve: el correo de la persona queda en el registro.' },
                    { q: '¿La automatización ve los archivos que subieron?', a: 'Sí: quedan en el campo de archivos del registro, y puedes adjuntarlos o mencionarlos en las acciones que lo permiten.' },
                    { q: '¿Puedo darle acceso a su portal apenas llena el formulario?', a: 'El acceso al portal se da desde la ficha del registro, con su correo. Lo explicamos en «Dar acceso a un cliente».' },
                ],
            },
            {
                t: 'actions',
                items: [
                    { label: 'Ver el recorrido de automatizaciones', tour: 'automation-basics' },
                    { label: 'Ir a mis listas', to: '/lists' },
                    { label: 'Volver al inicio del módulo', article: 'formularios-que-son' },
                ],
            },
        ],
    },
];
