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
        key: 'v0.1.478-tableros-nuevo-aspecto',
        version: '0.1.478',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Tableros con aspecto de informe: colores, indicadores y gráficos nuevos',
        summary:
            'Los tableros se ven más limpios: barras de un solo color, embudo en un tono de claro a oscuro, indicadores con la variación en verde o rojo y su tendencia, y tablas sin columnas vacías. También en el enlace público y en los informes.',
        media: {
            slides: [
                {
                    title: 'Un color que se lee de un vistazo',
                    text: 'Las barras y el embudo usan un solo color. Si prefieres el color de cada opción, edita el widget y en «Colores» elige «El color de cada opción».',
                    illustration: 'tab-explorar',
                },
                {
                    title: 'Indicadores que dicen si vas mejor o peor',
                    text: 'Con «Comparar con…» el número muestra la variación en una píldora verde o roja, y con una fecha para la tendencia, el minigráfico de los últimos 30 días.',
                    illustration: 'tab-hero',
                },
                {
                    title: 'Descripciones y barra segmentada',
                    text: 'Escribe una descripción para quien lee el tablero (reemplaza «Suma · Lista») y muestra una torta como barra segmentada en «Forma».',
                    illustration: 'tab-configurar',
                },
            ],
        },
        body: [
            '- No tienes que hacer nada: tus tableros cambian de aspecto solos.',
            '- Pronto: un modo para leer separado del de editar y un informe con tu logo para tus clientes.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.479-tableros-leer-editar',
        version: '0.1.479',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Tableros: se abren para leer y se editan con un botón',
        summary:
            'El tablero se abre limpio, como un informe. Con «Editar» mueves, agrandas, añades o quitas widgets, y con «Listo» vuelves a leer. Arriba, un solo botón elige el período y con qué compararlo.',
        media: {
            slides: [
                {
                    title: 'Un tablero para leer',
                    text: 'Arriba quedan el período, Compartir y Editar. Presentar en pantalla completa, la configuración y los filtros están en «…».',
                    illustration: 'tab-hero',
                },
                {
                    title: 'Período y comparación en un solo botón',
                    text: 'Toca el período: elige «Este mes» y, abajo, «El período anterior». Cada cifra muestra si vas mejor o peor.',
                    illustration: 'tab-explorar',
                },
                {
                    title: 'Editar y Listo',
                    text: 'Toca «Editar»: aparecen Página, Añadir widget y Listo, y los widgets se mueven por su título. Los cambios se guardan solos.',
                    illustration: 'tab-configurar',
                },
            ],
        },
        body: [
            '- Los bloques de título ahora se ven como encabezados de sección, para ordenar el tablero en partes.',
        ].join('\n'),
        audience: { roles: ['admin', 'manager'] },
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.480-tablero-informe-pdf',
        version: '0.1.480',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Tu tablero como informe para un cliente, en PDF y en su enlace',
        summary:
            'Descarga el tablero como un informe en PDF con el logo de tu empresa, el período y la fecha de los datos. El enlace público ahora se ve como un informe y también tiene «Descargar PDF».',
        media: {
            slides: [
                {
                    title: 'Descargar PDF',
                    text: 'En el tablero, toca «…» → «Descargar PDF (informe)». Sale con el período y la comparación que tienes elegidos, los indicadores y los gráficos de a dos por fila.',
                    illustration: 'tab-compartir',
                },
                {
                    title: 'Con tu marca',
                    text: 'Arriba van tu logo y el nombre de tu empresa (los de Ajustes → Marca), el rango de fechas y «Datos al…». Abajo, el número de página.',
                    illustration: 'tab-hero',
                },
                {
                    title: 'El enlace público, como un informe',
                    text: 'Quien abre el enlace ve tu marca, el título grande, de cuándo son los datos y un botón para bajar el PDF.',
                    illustration: 'tab-compartir',
                },
            ],
        },
        body: [
            '- El correo programado adjunta el mismo PDF.',
            '- La imagen, el CSV, el correo y el PDF usan los colores nuevos de los tableros.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.481-tableros-miniaturas-plantillas',
        version: '0.1.481',
        date: '2026-12-03',
        kind: 'improvement',
        title: 'Tableros con miniatura y plantillas que nacen como un informe',
        summary:
            'En Tableros cada uno se ve con una miniatura de cómo está armado. Y las plantillas (Embudo de ventas, Cartera, Soporte, Proyecto y más) nacen ordenadas en secciones, con una descripción en cada widget y sin espacios vacíos.',
        media: { illustration: 'tab-hero' },
        body: [
            '- Las plantillas nuevas usan la barra segmentada donde se lee mejor (por ejemplo, «Por origen»).',
            '- Tus tableros de antes no cambian de armado: si quieres secciones, agrega bloques de **Título** al editar.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.482-pulido-estabilidad',
        version: '0.1.482',
        date: '2026-12-03',
        kind: 'improvement',
        title: 'Más liviana y más pareja',
        summary:
            'La tabla ya no calcula totales que nadie pidió, las cifras de la ficha quedan parejas y en toda la app se dice «tablero» (antes, a veces, «dashboard»).',
        media: { illustration: 'pp-buscar' },
        body: [
            '- El pie de la tabla calcula sólo las columnas donde elegiste un cálculo: las listas grandes abren más rápido.',
            '- En la ficha diseñada, las tarjetas de una misma fila tienen la misma altura y los nombres largos ya no se cortan en el celular.',
            '- En «Mi trabajo» se ven todas las pestañas.',
            '- Los cobros de la tienda, la agenda, los formularios y el botón «Cobrar» ya no frenan la app cuando la pasarela de pago tarda en responder.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.484-tableros-estilos',
        version: '0.1.484',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Tres estilos nuevos para tus tableros: Estudio, Nocturno e Informe',
        summary:
            'Con un clic cambias cómo se ve el tablero completo: Estudio (claro, cifras grandes y curvas con el período anterior punteado), Nocturno (oscuro, con brillo) o Informe (una hoja con títulos con serifa y lo importante resaltado).',
        media: { illustration: 'tab-hero' },
        body: [
            '- Se elige al editar el tablero, con el botón **Estilo**.',
            '- Los datos, los filtros y los permisos no cambian. El enlace público se ve con el mismo estilo.',
            '- Un widget que pintaste a mano conserva su diseño.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.485-widgets-formas',
        version: '0.1.485',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Formas nuevas para tus gráficos: cifra principal, lista, anillo y barra de meta',
        summary:
            'Al editar un widget, la opción «Forma» trae diseños nuevos: la línea como cifra principal con su gráfico comparado, las barras como lista con el nombre adentro, y el medidor como anillo o como barra con marcador.',
        media: { illustration: 'tab-tipos' },
        body: [
            '- **Cifra principal con gráfico**: el total grande, cuánto subió o bajó y cuánto era antes, arriba de la curva.',
            '- **Lista**: ideal para rankings con nombres largos.',
            '- **Anillo** y **Barra con marcador**: el avance hacia una meta, con una marca de dónde estabas antes.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.486-widgets-nuevos',
        version: '0.1.486',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Widgets nuevos: «Lo más importante», mapa de calor, antes → ahora y seguimiento por día',
        summary:
            'Tus tableros ahora cuentan lo que pasó: un widget escribe solo las conclusiones del período, otro muestra qué días y a qué horas pasa más, y las barras pueden dibujarse como «antes → ahora» o como bloques por día.',
        media: { illustration: 'tab-tipos' },
        body: [
            '- **Lo más importante**: cuánto fue, el mejor mes, quién lidera y qué cayó, comparado con el período anterior.',
            '- **Mapa de calor**: elige una fecha (mejor con hora) y ve cuándo se concentra la actividad.',
            '- En **Forma** de las barras: **Antes → ahora** (con «Comparar con») y **Seguimiento por día** (barras por fecha, desglosadas por un estado).',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.487-informe-narrado',
        version: '0.1.487',
        date: '2026-12-03',
        kind: 'feature',
        title: 'Informes que se leen solos: notas en los gráficos, PDF con estilo y dos plantillas nuevas',
        summary:
            'Marca en una línea lo que pasó en una fecha («lanzamos la campaña»), descarga el PDF con el mismo estilo del tablero y empieza desde dos plantillas que ya vienen con su diseño.',
        media: { illustration: 'tab-hero' },
        body: [
            '- **Notas sobre el gráfico**: en las líneas y áreas, agrega hasta seis notas con su fecha; salen sobre la curva, en el enlace público y en el PDF.',
            '- **PDF con estilo**: el Informe sale con títulos con serifa y lo más importante resaltado; Estudio y Nocturno, con curvas suaves. «Lo más importante» y el mapa de calor también van al PDF y al correo.',
            '- **Plantillas nuevas**: «Informe mensual de ventas» (estilo Informe) y «Pantalla de la oficina» (estilo Nocturno, para la televisión del equipo).',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.488-estilo-ajustes',
        version: '0.1.488',
        date: '2026-12-03',
        kind: 'improvement',
        title: 'Ajusta el estilo de tu tablero: color, fondo y letras',
        summary:
            'En «Estilo», al editar, ahora hay ajustes para cambiar el color de los gráficos, el fondo, la letra de los títulos y la del texto. Y el PDF dibuja las formas nuevas: cifra principal, lista, anillo, barra con marcador, antes → ahora y seguimiento por día.',
        media: { illustration: 'tab-hero' },
        body: [
            '- **Color de los gráficos**: nueve sugeridos o el tuyo.',
            '- **Fondo** y **letra del texto**: son los mismos de «Página»; ahora reemplazan los del estilo (antes el fondo quedaba en un recuadro).',
            '- **Letra de los títulos**: cualquiera de las del editor (Playfair, Montserrat, Lora…). El PDF la usa también.',
            '- **PDF**: los widgets salen con la forma que elegiste.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.489-tableros-celular',
        version: '0.1.489',
        date: '2026-12-04',
        kind: 'improvement',
        title: 'Tus tableros se ven mejor en el celular',
        summary:
            'En el teléfono, los indicadores y medidores ahora van de a dos por fila (antes cada uno ocupaba toda la pantalla), y las cifras largas se achican para caber enteras.',
        media: { illustration: 'tab-hero' },
        body: [
            '- Los gráficos, tablas y títulos siguen a todo el ancho.',
            '- Si cambias el alto de un widget en el celular, su pareja de fila cambia con él; en el computador no se mueve nada.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.490-graficos-celular',
        version: '0.1.490',
        date: '2026-12-04',
        kind: 'improvement',
        title: 'Los gráficos del tablero, a la medida en el celular',
        summary:
            'En el teléfono, las barras, listas, tablas y frases de tus tableros toman el alto justo de su contenido: sin medias tarjetas vacías ni scroll adentro de la tarjeta. Y el «antes → ahora» ya no se sale de la pantalla.',
        media: { illustration: 'tab-hero' },
        body: [
            '- Las líneas, la dona y el medidor conservan su alto.',
            '- Si ajustas el alto de un widget en el celular, manda el tuyo.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.491-tableros-compactos',
        version: '0.1.491',
        date: '2026-12-04',
        kind: 'improvement',
        title: 'Ves más tableros de un vistazo',
        summary:
            'La pantalla de tableros muestra hasta cinco por fila en pantallas anchas, con miniaturas más compactas en las que cada gráfico se reconoce mejor.',
        media: { illustration: 'tab-hero' },
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.492-informes-a-tableros',
        version: '0.1.492',
        date: '2026-12-05',
        kind: 'improvement',
        title: 'Los informes ahora son tableros (y el tablero se descarga en Excel)',
        summary:
            'Juntamos todo en un solo lugar: cada informe que tenías es ahora un tablero con estilo Informe, con sus mismos datos, su período y sus envíos por correo. Y cualquier tablero se descarga en Excel, con una hoja por gráfico.',
        media: { illustration: 'tab-hero' },
        body: [
            '- Ahora tus informes tienen todo lo del tablero: tamaños, estilos, formas de los gráficos y ayuda de la IA.',
            '- **«…» → Descargar Excel**: una portada y una hoja por gráfico, con sus números.',
            '- Los enlaces viejos de tus informes llevan a su tablero.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.493-tablero-como-informe',
        version: '0.1.493',
        date: '2026-12-05',
        kind: 'improvement',
        title: 'Tu tablero, un informe completo: por correo, con textos y con su período',
        summary:
            'El PDF del tablero ahora lleva sus títulos de sección y sus textos; el texto acepta negritas, viñetas, subtítulos y enlaces; puedes fijar el período del tablero para el PDF, el enlace y los correos; y el envío programado está a un toque en el menú «…».',
        media: { illustration: 'tab-hero' },
        body: [
            '- **«…» → Programar envío por correo**: cada día, semana o mes, con el PDF adjunto.',
            '- En el bloque de texto: subtítulos (el renglón empieza con ##), viñetas (con un guion), negritas (entre dos asteriscos) y enlaces (el texto entre corchetes y la dirección entre paréntesis).',
            '- En el selector de período, **Fijar en el tablero** deja ese período para el PDF, el enlace público y los correos.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.494-widget-medicion',
        version: '0.1.494',
        date: '2026-12-09',
        kind: 'feature',
        title: 'Mide en Google Ads y Meta los clics de tu widget de contacto',
        summary:
            'Cada clic en WhatsApp, llamar, correo o un enlace de tu widget puede contar como conversión: Tag Manager lo recibe solo y, en la nueva sección «Medición», sumas tu etiqueta de Google Ads y el evento «Contact» del píxel de Meta.',
        media: { illustration: 'widget-contacto' },
        body: [
            '- En cada botón eliges si su clic cuenta como conversión, y puedes usar una etiqueta distinta por página.',
            '- Los botones que abren un formulario, tu agenda o tu tienda miden con lo suyo: el botón trae el enlace a esa medición.',
        ].join('\n'),
        action: { label: 'Editar mi widget', href: '/settings?s=widgets' },
    },
    {
        key: 'v0.1.495-widget-arreglos',
        version: '0.1.495',
        date: '2026-12-09',
        kind: 'improvement',
        title: 'Tu widget de contacto, más pulido',
        summary:
            'El botón con texto se ve en un solo renglón y con su sombra completa en tu sitio; al abrir un formulario desde el widget, la flecha para volver y elegir otra opción se ve clara; y cada widget se elimina desde la lista.',
        media: { illustration: 'widget-contacto' },
        action: { label: 'Ver mis widgets', href: '/settings?s=widgets' },
    },
    {
        key: 'v0.1.496-vista-previa-formularios',
        version: '0.1.496',
        date: '2026-12-09',
        kind: 'improvement',
        title: 'La vista previa de tus formularios, igual a como se ve en tu sitio',
        summary:
            'Las esquinas del botón se ven como las elegiste, lo que tocas para editar se marca con un color propio del editor (ya no se confunde con un borde) y «Borde del botón» dice «Sin borde» cuando el estilo no lleva borde.',
        media: { illustration: 'form-conversions' },
        body: '- En el widget de contacto, ocultar el logo oculta también el nombre.',
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.497-ayuda-abajo',
        version: '0.1.497',
        date: '2026-12-09',
        kind: 'improvement',
        title: 'El texto de ayuda de tus preguntas, arriba o debajo del campo',
        summary: 'En el diseño del formulario eliges dónde va el texto de ayuda de cada pregunta: arriba del campo, como hasta ahora, o debajo.',
        media: { illustration: 'form-design' },
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.498-mas-plataformas',
        version: '0.1.498',
        date: '2026-12-14',
        kind: 'feature',
        title: 'Mide tus formularios en ChatGPT Ads, TikTok, Microsoft y LinkedIn',
        summary: 'Además de Google Ads y Meta, «Medir conversiones» registra cada envío, cita o clic del widget en ChatGPT Ads, TikTok, Microsoft Ads y LinkedIn, con la etiqueta de cada una que ya tiene tu sitio.',
        media: { illustration: 'form-conversions' },
        body: [
            '- En **Medir conversiones → Otras plataformas de anuncios** marca las que uses (LinkedIn pide el número de tu conversión).',
            '- Llevan el valor y un número único por envío para no contarse dos veces.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.499-pdf-tableros',
        version: '0.1.499',
        date: '2026-12-14',
        kind: 'improvement',
        title: 'El PDF y el correo de tus tableros, con aspecto de informe',
        summary: 'El PDF de un tablero y el resumen que llega por correo se ven más profesionales: portada con el color de tu marca, indicadores en tarjetas iguales y cada gráfico a lo ancho, sin nombres cortados.',
        media: { illustration: 'tab-hero' },
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.500-pdf-como-tablero',
        version: '0.1.500',
        date: '2026-12-14',
        kind: 'improvement',
        title: 'El PDF de tu tablero, igual a como lo armaste',
        summary: 'El PDF respeta las columnas, los anchos y los altos que le diste a cada gráfico en el tablero, en hoja horizontal, como lo ves en la pantalla.',
        media: { illustration: 'tab-hero' },
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.501-ficha-sin-recarga',
        version: '0.1.501',
        date: '2026-12-14',
        kind: 'improvement',
        title: 'La ficha de tus registros abre más rápido',
        summary: 'La ficha diseñada abre sin esperar y la página ya no se recarga sola la primera vez que abres un registro después de una actualización.',
        media: { illustration: 'ficha-descripcion' },
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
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
];
