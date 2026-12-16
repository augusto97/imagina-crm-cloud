import type { WhatsNewCatalogEntry } from '../schemas/whats-new';

/**
 * Novedades que viajan con cada versión (fase 7 · entrega 3).
 *
 * Al arrancar, el servidor las copia a la tabla `whats_new_entries` (es
 * idempotente: inserta las nuevas, actualiza las que el operador no editó y
 * respeta las que editó u ocultó). Cómo se agrega la de una versión nueva:
 * `./README.md`.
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
        key: 'v0.1.296-papelera',
        version: '0.1.296',
        date: '2026-10-22',
        kind: 'feature',
        media: {
            illustration: 'empresa-trash',
            demo: 'lote-papelera-abrir',
        },
        title: 'Papelera: lo que borras se puede recuperar',
        summary:
            'Registros, listas, campos, vistas, automatizaciones y tableros borrados se guardan 30 días y vuelven tal cual estaban.',
        body: [
            'Justo después de borrar algo aparece **Deshacer** por unos segundos. Si ya pasó, búscalo en **Ajustes → Papelera**: desde ahí lo restauras o lo borras para siempre.',
            '',
            '- Una lista vuelve con sus registros, campos y vistas.',
            '- Un registro vuelve con sus subtareas, archivos y comentarios.',
        ].join('\n'),
        action: { label: 'Ver la papelera', href: '/settings?s=papelera' },
    },
    {
        key: 'v0.1.297-kanban-ventas',
        version: '0.1.297',
        date: '2026-10-22',
        kind: 'improvement',
        media: {
            slides: [
                {
                    title: 'Totales en cada columna',
                    text: 'Suma o promedia el valor de las tarjetas de cada etapa y de todo el embudo.',
                    illustration: 'vistas-kanban',
                },
                {
                    title: 'Arrastra y se guarda',
                    text: 'Mueve una tarjeta a otra columna o carril y el registro cambia al instante.',
                    illustration: 'kanban-drag',
                },
                {
                    title: 'Límites por columna',
                    text: 'Marca cuántas tarjetas caben en una etapa y la columna avisa cuando se pasa.',
                    illustration: 'vistas-personalizar',
                },
            ],
        },
        title: 'Kanban con totales, carriles y límites',
        summary: 'Cada columna del tablero suma el valor de sus tarjetas, se puede dividir en carriles y avisa cuando pasa su límite.',
        body: [
            'En una vista Kanban, toca **Configurar tablero**:',
            '',
            '- Suma o promedio de un campo de dinero en cada columna y en todo el embudo.',
            '- Carriles por persona, prioridad o cualquier selección.',
            '- Un límite de tarjetas por columna.',
            '- Campos que se piden al mover una tarjeta (por ejemplo, el motivo de pérdida).',
        ].join('\n'),
        action: { label: 'Pruébalo', href: '/lists', tour: 'views' },
    },
    {
        key: 'v0.1.299-excel',
        version: '0.1.299',
        date: '2026-10-23',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Exporta la vista a Excel',
                    text: 'Montos, fechas y opciones salen con su formato, respetando filtros, orden y columnas.',
                    illustration: 'ie-exportar',
                },
                {
                    title: 'Importa un .xlsx',
                    text: 'Arrastra el archivo, elige la hoja y revisa cómo se llena cada campo antes de crear.',
                    illustration: 'ie-importar',
                },
            ],
        },
        title: 'Exporta e importa archivos de Excel',
        summary: 'Descarga la vista en Excel con montos, fechas y opciones en su formato, e importa un .xlsx eligiendo la hoja.',
        body: [
            'En una lista, abre **Exportar** y elige **Excel (.xlsx)**: se respetan los filtros, el orden y las columnas de la vista.',
            '',
            'Para traer datos, arrastra el archivo en **Importar**. Si tiene varias hojas, eliges cuál.',
        ].join('\n'),
        action: { label: 'Pruébalo', href: '/lists', tour: 'import' },
    },
    {
        key: 'v0.1.301-calendario',
        version: '0.1.301',
        date: '2026-10-23',
        kind: 'improvement',
        media: {
            illustration: 'vistas-calendario',
            demo: 'vistas-calendario-semana',
        },
        title: 'Calendario por mes, semana, día y agenda',
        summary: 'Arrastra un evento para reprogramarlo, estíralo para cambiar su fin y crea un registro con un clic en un hueco.',
        body: [
            '- Cambia de vista con **M**, **S**, **D** o **A**, y vuelve a hoy con **H**.',
            '- Muestra varias fechas a la vez, cada una con su color.',
            '- En el teléfono se abre en la agenda del día.',
        ].join('\n'),
        action: { label: 'Pruébalo', href: '/lists', tour: 'views' },
    },
    {
        key: 'v0.1.302-gantt',
        version: '0.1.302',
        date: '2026-10-23',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Tu plan en una línea de tiempo',
                    text: 'Arrastra las barras para mover o estirar las fechas de cada registro.',
                    illustration: 'vistas-gantt',
                },
                {
                    title: 'Dependencias que se respetan',
                    text: 'Une dos barras: al correr una, lo que depende de ella se corre sola.',
                    illustration: 'ficha-dependencias',
                },
            ],
        },
        title: 'Vista Gantt y dependencias entre registros',
        summary: 'Planifica en una línea de tiempo y marca qué registro bloquea a otro: al correr uno, lo que depende de él se corre solo.',
        body: [
            'Crea una vista **Gantt** desde **+ Vista** en cualquier lista con fechas.',
            '',
            '- Arrastra las barras para mover o estirar las fechas.',
            '- Une dos barras para crear una dependencia.',
            '- Guarda una línea base y compara el plan con lo real.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'views' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.304-formulas-y-botones',
        version: '0.1.304',
        date: '2026-10-23',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Fórmulas como en una hoja de cálculo',
                    text: 'Escribe {Precio} * {Cantidad} y elige si el resultado es moneda, fecha o porcentaje.',
                    illustration: 'lc-formula',
                },
                {
                    title: 'Botones con una acción a un clic',
                    text: 'Abre WhatsApp, cambia campos o genera un PDF desde cada registro.',
                    illustration: 'lc-especiales',
                },
            ],
        },
        title: 'Fórmulas y botones en tus listas',
        summary:
            'Calcula como en una hoja de cálculo —SI, días hábiles y más de 40 funciones— y agrega botones que abren WhatsApp, cambian campos o generan un PDF.',
        body: [
            'Agrega un campo **Fórmula**: escribe «{Precio} * {Cantidad}» y elige cómo se muestra el resultado (moneda, fecha, porcentaje…).',
            '',
            'Con un campo **Botón**, cada registro tiene una acción a un clic.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.307-carga-de-trabajo',
        version: '0.1.307',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            illustration: 'vistas-carga',
        },
        title: 'Carga de trabajo por persona',
        summary: 'Mira cuánto tiene asignado cada persona por día o por semana, compáralo con su capacidad y reasigna arrastrando.',
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'views' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.309-aprobaciones',
        version: '0.1.309',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Arma el flujo una vez',
                    text: 'Elige quién aprueba en cada paso: una persona, un rol o un equipo.',
                    illustration: 'aprob-flujo',
                },
                {
                    title: 'Aprueba desde donde estés',
                    text: 'Desde la ficha, desde Mi trabajo o con los botones del correo.',
                    illustration: 'aprob-decidir',
                },
                {
                    title: 'Todo queda registrado',
                    text: 'Cada decisión deja quién, cuándo y el motivo en la actividad del registro.',
                    illustration: 'aprob-columna',
                },
            ],
        },
        title: 'Aprobaciones de uno o varios pasos',
        summary: 'Pide que alguien apruebe un registro antes de seguir. Se aprueba desde la ficha, desde Mi trabajo o desde el correo.',
        body: [
            'Los flujos se configuran por lista, en **Ajustes de la lista → Aprobaciones**.',
            '',
            'Lo que te toca aprobar aparece en **Mi trabajo → Aprobaciones**.',
        ].join('\n'),
        action: { label: 'Ver Mi trabajo', href: '/my-work' },
    },
    {
        key: 'v0.1.310-checklists',
        version: '0.1.310',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            illustration: 'ficha-checklist',
        },
        title: 'Checklists dentro de cada registro',
        summary: 'Divide el trabajo en pasos con responsable y fecha, y crea registros desde plantillas con sus subtareas y checklists listos.',
        body: [
            '- Pega varias líneas y cada una se vuelve un paso.',
            '- El avance se ve en la tabla y en el kanban.',
            '- Los pasos que te asignan aparecen en **Mi trabajo**.',
        ].join('\n'),
        action: { label: 'Pruébalo', href: '/lists', tour: 'record' },
    },
    {
        key: 'v0.1.312-equipos-roles-invitados',
        version: '0.1.312',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Equipos',
                    text: 'Agrupa a las personas y dale acceso a una lista a todo el equipo de una vez.',
                    illustration: 'equipo-teams',
                },
                {
                    title: 'Roles a tu medida',
                    text: 'Parte de Gerente, Agente o Lector y enciende sólo lo que hace falta.',
                    illustration: 'equipo-roles-custom',
                },
                {
                    title: 'Invitados de afuera',
                    text: 'Comparte una lista o un registro con un proveedor sin ocupar un usuario.',
                    illustration: 'equipo-guest',
                },
            ],
        },
        title: 'Equipos, roles a tu medida e invitados',
        summary:
            'Agrupa a las personas en equipos, crea roles con los permisos justos y comparte una lista o un registro con alguien de afuera.',
        body: [
            '- **Equipos**: asigna registros a un equipo y dale acceso a una lista de una vez.',
            '- **Roles**: parte de Gerente, Agente o Lector y enciende sólo lo que hace falta.',
            '- **Invitados**: comparte sólo lo necesario con un proveedor o un contador, sin que ocupe un usuario.',
        ].join('\n'),
        action: { label: 'Ver equipos', href: '/settings?s=equipos', tour: 'invite-team' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.313-agenda-de-citas',
        version: '0.1.313',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Tu página de citas',
                    text: 'Tus clientes eligen el servicio y con quién, desde el enlace o insertada en tu sitio.',
                    illustration: 'citas-hero',
                },
                {
                    title: 'Sólo horarios libres',
                    text: 'Respeta los horarios de cada persona, los festivos y lo que ya está ocupado.',
                    illustration: 'citas-slots',
                },
                {
                    title: 'Cambiar o cancelar',
                    text: 'Cada cita llega por correo con enlaces para reprogramarla o cancelarla.',
                    illustration: 'citas-reschedule',
                },
            ],
        },
        title: 'Agenda de citas en línea',
        summary: 'Publica una página donde tus clientes eligen el servicio, el día y la hora libres. Cada cita llega como un registro de la lista.',
        body: [
            'Se configura en **Ajustes de la lista → Agenda**: servicios, quién atiende, horarios y recordatorios.',
            '',
            'Si conectas Google Calendar u Outlook, la agenda respeta lo que ya tienes ocupado.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.314-app-instalable',
        version: '0.1.314',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'En tu pantalla de inicio',
                    text: 'Instala la app desde el menú de tu cuenta y ábrela como cualquier otra.',
                    illustration: 'dia-push',
                },
                {
                    title: 'Avisos aunque esté cerrada',
                    text: 'Menciones, asignaciones y aprobaciones llegan como notificación al teléfono.',
                    illustration: 'cuenta-avisos',
                },
                {
                    title: 'Escanea códigos',
                    text: 'Lee un QR o un código de barras con la cámara y abre el registro al instante.',
                    illustration: 'dia-escaner',
                },
            ],
        },
        title: 'Instala la app y recibe avisos en tu teléfono',
        summary: 'Agrégala a la pantalla de inicio, recibe notificaciones aunque esté cerrada y lee códigos QR o de barras con la cámara.',
        body: [
            '- **Instalar**: menú de tu cuenta → **Instalar la app**.',
            '- **Notificaciones**: en **Ajustes → Avisos**, actívalas en este dispositivo.',
            '- **Escáner**: en la búsqueda, toca **Escanear un código**.',
        ].join('\n'),
        action: { label: 'Activar avisos', href: '/settings?s=avisos', tour: 'install-app' },
        featured: true,
    },
    {
        key: 'v0.1.315-whatsapp-business',
        version: '0.1.315',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Conecta tu número',
                    text: 'Con la cuenta oficial de WhatsApp Business de tu empresa, en unos minutos.',
                    illustration: 'wab-setup',
                },
                {
                    title: 'Mensajes que llegan solos',
                    text: 'Cada mensaje crea o actualiza el contacto y puede disparar una automatización.',
                    illustration: 'wab-inbound',
                },
                {
                    title: 'Plantillas desde la ficha',
                    text: 'Envía plantillas aprobadas con los datos del registro, a un clic.',
                    illustration: 'wab-template-send',
                },
            ],
        },
        title: 'WhatsApp Business oficial',
        summary: 'Conecta el número de tu empresa: los mensajes que llegan crean o actualizan contactos, y desde la ficha envías plantillas aprobadas.',
        action: { label: 'Conectar WhatsApp', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.316-mesa-de-ayuda',
        version: '0.1.316',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Cada correo, un ticket',
                    text: 'Lo que llega al buzón de soporte se vuelve un registro con su hilo completo.',
                    illustration: 'mesa-hero',
                },
                {
                    title: 'Responde desde la ficha',
                    text: 'Con respuestas guardadas y tu firma; la respuesta del cliente vuelve al mismo ticket.',
                    illustration: 'mesa-reply',
                },
                {
                    title: 'Tiempos de respuesta',
                    text: 'El SLA avisa antes de vencer y escala si nadie responde.',
                    illustration: 'mesa-sla',
                },
            ],
        },
        title: 'Mesa de ayuda por correo',
        summary:
            'Cada correo que llega al buzón de soporte crea un ticket, las respuestas se suman al mismo hilo y el tiempo de respuesta avisa antes de vencer.',
        body: [
            'Un admin conecta el buzón en **Ajustes de la lista → Correo entrante**.',
            '',
            'Desde la ficha del ticket respondes por correo, con respuestas guardadas y tu firma.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.317-agentes-ia',
        version: '0.1.317',
        date: '2026-10-26',
        kind: 'feature',
        media: {
            slides: [
                {
                    title: 'Un compañero que trabaja solo',
                    text: 'Clasifica, resume, completa datos y sugiere respuestas con tus instrucciones.',
                    illustration: 'ia-agente',
                },
                {
                    title: 'Tú decides cuándo trabaja',
                    text: 'Al crear un registro, al cambiar un campo o en un horario, como cualquier automatización.',
                    illustration: 'ia-agente-cuando',
                },
            ],
        },
        title: 'Agentes de IA que trabajan contigo',
        summary:
            'Crea compañeros que clasifican, resumen, completan datos y sugieren respuestas. Tú decides si aplican los cambios o sólo los proponen.',
        body: [
            'Parte de una plantilla (clasificar tickets, resumir al cerrar, completar datos) y elige en qué listas trabaja y con qué herramientas.',
            '',
            'Un agente nunca tiene más acceso que la persona que lo configuró.',
        ].join('\n'),
        action: { label: 'Crear un agente', href: '/agents' },
        featured: true,
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.318-primeros-pasos',
        version: '0.1.318',
        date: '2026-10-27',
        kind: 'feature',
        media: {
            illustration: 'pp-empezar',
            demo: 'pp-primeros-pasos',
        },
        title: 'Primeros pasos y listas armadas con IA',
        summary:
            'Una guía que se completa sola a medida que usas la app, y la opción de describir lo que necesitas para que la IA te arme las listas.',
        body: [
            'Abre **Primeros pasos** con el botón de abajo a la derecha o desde el menú de tu perfil. Cada paso se marca solo cuando lo haces y trae **Hacerlo** para ir directo.',
            '',
            'Si administras la empresa, en **Primeros pasos → Agrega más con IA** describes tu negocio y revisas la propuesta (listas, campos, vistas y un tablero) antes de crearla.',
        ].join('\n'),
    },
    {
        key: 'v0.1.320-ayuda-y-recorridos',
        version: '0.1.320',
        date: '2026-10-27',
        kind: 'feature',
        media: {
            illustration: 'pp-ayuda',
            demo: 'pp-ayuda',
        },
        title: 'Ayuda dentro de la app',
        summary:
            'Toca Ayuda, junto a la campana: guías rápidas de cada tarea y recorridos que te muestran la app paso a paso.',
        body: [
            'En **Ayuda** buscas «¿Cómo hago…?» y ves las guías de la pantalla en la que estás. Cada guía trae **Muéstrame** para recorrerla en la app e **Ir ahí** para ir directo.',
            '',
            'También las encuentras con **Ctrl+K**, y en el celular, desde el menú de tu perfil.',
        ].join('\n'),
        action: { label: 'Ver el recorrido', href: '/lists', tour: 'welcome' },
    },
    {
        key: 'v0.1.321-instalar-la-app',
        version: '0.1.321',
        date: '2026-10-27',
        kind: 'improvement',
        media: {
            illustration: 'dia-push',
            demo: 'dia-instalar',
        },
        title: 'Instalar la app, en cualquier navegador',
        summary:
            '«Instalar la app» ahora está siempre en el menú de tu perfil y en Ajustes → Cuenta → Avisos, con los pasos para tu navegador.',
        body: [
            'Si tu navegador la instala con un clic, verás **Instalar ahora**. Si no, te mostramos los pasos exactos para tu navegador: Chrome, Edge, Safari en el Mac, Android, iPhone o iPad.',
            '',
            'También puedes ver los pasos para otro dispositivo, por ejemplo para explicarle a tu equipo cómo instalarla en el teléfono.',
        ].join('\n'),
        action: { label: 'Ver cómo instalarla', href: '/settings?s=avisos' },
    },
    {
        key: 'v0.1.322-centro-de-aprendizaje',
        version: '0.1.322',
        date: '2026-10-27',
        kind: 'feature',
        media: {
            illustration: 'learn-hero',
        },
        featured: true,
        title: 'Centro de aprendizaje',
        summary:
            'Guías completas de cada parte de la app, con animaciones y capturas paso a paso: qué hace cada ajuste, para qué sirve y cómo lo usan otras empresas.',
        body: [
            'Encuéntralo en **Aprende**, en el menú de la izquierda. Está organizado por módulos: listas y campos, vistas, automatizaciones, tableros, formularios, portal de clientes, integraciones y más.',
            '',
            'Cada guía trae una animación que explica la idea, una captura real que muestra dónde tocar, ejemplos de negocios y preguntas frecuentes. También puedes buscar con **Ctrl+K**.',
        ].join('\n'),
        action: { label: 'Abrir el centro', href: '/aprende' },
    },
    {
        key: 'v0.1.323-ideas-para-tu-negocio',
        version: '0.1.323',
        date: '2026-10-27',
        kind: 'feature',
        media: {
            illustration: 'auto-flujo',
        },
        title: 'Ideas para tu negocio, listas para activar',
        summary:
            'Casi 40 casos de uso reales —recordatorios de pago, avisos por WhatsApp, agendas, tableros— que se activan sobre tus listas con un clic.',
        body: [
            'Encuéntralas en **Aprende → Ideas para tu negocio**. Cada idea te cuenta qué resuelve, cómo funciona paso a paso y qué se crea.',
            '',
            'Al activarla, elegimos la lista y los campos por ti (los puedes cambiar) y te preguntamos lo justo: a quién avisar, cuántos días antes. En las **Automatizaciones** de cada lista verás las ideas que encajan con ella.',
        ].join('\n'),
        action: { label: 'Ver las ideas', href: '/ideas' },
    },
    {
        key: 'v0.1.324-recorridos-guiados',
        version: '0.1.324',
        date: '2026-10-27',
        kind: 'improvement',
        media: {
            illustration: 'pp-piezas',
        },
        title: 'Recorridos guiados, ahora con animaciones',
        summary:
            'Los recorridos te muestran cada pantalla con una animación, te invitan a probarlo tú y al final te dicen qué seguir aprendiendo.',
        body: [
            'Cada recorrido empieza con lo que vas a ver y cuánto dura. En cada paso, una animación explica la idea, una flecha señala dónde está y, cuando conviene, **lo haces tú**: abrir un registro, escribir en el buscador, crear una vista.',
            '',
            'Al terminar ves lo que aprendiste, el recorrido que sigue y la guía completa. Encuéntralos todos en **Aprende → Recorridos guiados**, incluidos dos nuevos: **Tu día a día** y **Aprende, ideas y novedades**.',
        ].join('\n'),
        action: { label: 'Ver los recorridos', href: '/aprende#recorridos' },
    },
    {
        key: 'v0.1.325-novedades-animadas',
        version: '0.1.325',
        date: '2026-10-27',
        kind: 'improvement',
        title: 'Novedades con animaciones',
        summary:
            'Cada novedad te muestra cómo funciona con una animación o un carrusel de diapositivas, también las que ya habías visto.',
        media: {
            slides: [
                {
                    title: 'Mira antes de leer',
                    text: 'Una animación con los colores de tu empresa explica la novedad en segundos.',
                    illustration: 'plat-novedades',
                },
                {
                    title: 'Varias cosas, un carrusel',
                    text: 'Si la novedad trae varias partes, pasa de una a otra con las flechas o los puntos.',
                    illustration: 'learn-hero',
                },
            ],
        },
        body: 'Ábrelas desde el megáfono, junto a la campana. Las de versiones anteriores también tienen su animación.',
        action: { label: 'Ver las novedades', href: '/novedades' },
    },
    {
        key: 'v0.1.326-app-instalada-neutra',
        version: '0.1.326',
        date: '2026-10-27',
        kind: 'improvement',
        title: 'La app instalada, más sobria y más fácil de instalar',
        summary:
            'Las barras del teléfono ya no se pintan con el color de la marca: salen blancas o negras, y la app te ofrece instalarla la primera vez.',
        media: {
            slides: [
                {
                    title: 'Barras neutras',
                    text: 'La barra de la hora y la de abajo salen blancas en modo claro y negras en oscuro, como la barra de la app.',
                    illustration: 'empresa-branding',
                },
                {
                    title: 'Te la ofrece sola',
                    text: 'La primera vez que entras desde un dispositivo, te propone instalarla con un clic o te muestra los pasos.',
                    illustration: 'dia-push',
                },
            ],
        },
        body: 'Si prefieres el color de tu marca u otro, un administrador lo elige en **Ajustes → Marca → Barras del teléfono**.',
        action: { label: 'Ver la marca', href: '/settings?s=marca' },
    },
    {
        key: 'v0.1.327-inicio-de-sesion-nuevo',
        version: '0.1.327',
        date: '2026-10-27',
        kind: 'improvement',
        title: 'Un inicio de sesión y una carga más limpios',
        summary:
            'La pantalla para entrar es nueva, la app arranca con una pantalla de carga sobria y ya no muestra un ícono genérico como si fuera un logo.',
        media: {
            slides: [
                {
                    title: 'Entrar, sin ruido',
                    text: 'Un formulario claro, con la opción de ver la contraseña y la ayuda para recuperarla a la vista.',
                    illustration: 'cuenta-sessions',
                },
                {
                    title: 'Tu marca al abrir la app',
                    text: 'Mientras carga se ve el logo o el nombre de tu empresa, sin pantallas en blanco.',
                    illustration: 'empresa-branding',
                },
            ],
        },
        body: 'Si tu empresa sube su logo en **Ajustes → Marca**, se usa en el menú, en la pestaña del navegador y al abrir la app.',
        action: { label: 'Ver la marca', href: '/settings?s=marca' },
    },
    {
        key: 'v0.1.328-barra-oscura',
        version: '0.1.328',
        date: '2026-10-27',
        kind: 'fix',
        title: 'La app instalada respeta el modo oscuro abajo',
        summary:
            'En Android, la barra de abajo de la app instalada ahora es oscura cuando usas el modo oscuro, como el resto de la app.',
        media: { illustration: 'dia-push' },
        body: 'Si ya tenías la app instalada, el teléfono lo actualiza solo en unos días. Para verlo ya, quita la app y vuelve a instalarla desde el menú de tu perfil.',
    },
    {
        key: 'v0.1.329-apertura-limpia',
        version: '0.1.329',
        date: '2026-10-27',
        kind: 'improvement',
        title: 'La app se abre más rápido a la vista',
        summary:
            'Mientras carga ya ves la forma de la app, con una línea de avance arriba, en vez de una pantalla con el logo.',
        media: { illustration: 'empresa-branding' },
        body: 'Si usas la app instalada en el teléfono, quítala y vuelve a instalarla para ver también el ícono nuevo al abrirla.',
    },
    {
        key: 'v0.1.330-sql-diagnostico',
        version: '0.1.330',
        date: '2026-10-28',
        kind: 'improvement',
        title: 'Cuando falla una conexión a SQL Server, sabes por qué',
        summary:
            'Si la base de datos no responde, el aviso dice en qué paso se cortó y qué contestó el servidor, y la app vuelve a intentar sola ante un corte pasajero.',
        media: { illustration: 'empresa-problems' },
        body: 'En **Ajustes → Problemas** verás si la red llega hasta el servidor, si el puerto abre y qué respondió la base, para saber si el problema está en la base, en la red o en la configuración.',
        action: { label: 'Ver problemas', href: '/settings?s=problemas' },
    },
    {
        key: 'v0.1.332-sms',
        version: '0.1.332',
        date: '2026-10-29',
        kind: 'feature',
        title: 'Manda SMS desde tus listas y automatizaciones',
        summary:
            'Conecta Twilio, BulkGate, Infobip, LabsMobile u Onurix y manda SMS desde un registro, a varios a la vez o en una automatización, con el estado de entrega en el registro.',
        media: {
            slides: [
                {
                    title: 'Conecta tu proveedor de SMS',
                    text: 'En Integraciones, con la clave de tu cuenta. La revisamos antes de guardarla y los SMS se cobran a esa cuenta.',
                    illustration: 'sms-hero',
                },
                {
                    title: 'Sabes cuántos SMS vas a pagar',
                    text: 'El contador te dice cuántos SMS ocupa el mensaje y te deja quitar las tildes para que entre en menos.',
                    illustration: 'sms-counter',
                },
                {
                    title: 'Respeta el horario de la Ley 2300',
                    text: 'Para cobros y mensajes comerciales, lo que salga fuera de horario queda programado para el siguiente momento permitido.',
                    illustration: 'sms-hours',
                },
            ],
        },
        body: 'Usa **Enviar SMS** en la ficha, el botón **SMS** al seleccionar varios registros o la acción **Enviar SMS** en una automatización. En la agenda de citas también puedes mandar los recordatorios por SMS.',
        action: { label: 'Ver integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.333-sitios-wordpress',
        version: '0.1.333',
        date: '2026-10-29',
        kind: 'feature',
        title: 'Tu sitio WordPress, en listas',
        summary:
            'Conecta tu WordPress con un clic y trae entradas, páginas, tipos de contenido y sus campos de ACF a listas que se mantienen al día solas.',
        media: {
            slides: [
                {
                    title: 'Conectar con un clic',
                    text: 'Escribe la dirección del sitio, apruebas la conexión en tu propio WordPress y vuelves conectado: nadie copia contraseñas.',
                    illustration: 'sitio-hero',
                },
                {
                    title: 'Eliges qué traer',
                    text: 'Cada tipo de contenido llega a su lista, con las columnas que elijas, en una carpeta con el nombre del sitio.',
                    illustration: 'sitio-columnas',
                },
                {
                    title: 'El sitio manda',
                    text: 'Cambia desde aquí sólo las columnas que habilites: el cambio viaja a WordPress. Las columnas propias nunca salen de la app.',
                    illustration: 'sitio-lock',
                },
            ],
        },
        body: 'Ve a **Ajustes → Integraciones**, toca **Conectar** en la tarjeta **WordPress** y después **Sincronizar sitio**. La edición en lote y deshacer también llegan al sitio.',
        action: { label: 'Conectar un sitio', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.334-complemento-wordpress',
        version: '0.1.334',
        date: '2026-10-29',
        kind: 'feature',
        title: 'El SEO de tu WordPress, en una tabla',
        summary:
            'Con el complemento para WordPress llegan el SEO de cada página, todos los campos personalizados con su tipo y las imágenes con su texto alternativo, y cada cambio llega al instante.',
        media: {
            slides: [
                {
                    title: 'Un complemento, una sola vez',
                    text: 'Lo descargas desde la página del sitio y lo subes en Plugins. La lista suma el SEO, los campos de ACF, Meta Box y JetEngine y el texto alternativo.',
                    illustration: 'sitio-complemento',
                },
                {
                    title: 'Auditoría SEO con un botón',
                    text: 'Vistas para lo que no tiene descripción o tiene el título demasiado largo, y la IA propone la meta descripción. La aplicas en lote y se puede deshacer.',
                    illustration: 'sitio-seo',
                },
                {
                    title: 'Texto alternativo para tus imágenes',
                    text: 'La IA mira cada imagen sin texto alternativo y lo propone. También ves dónde se usa cada una y cuáles pesan demasiado.',
                    illustration: 'sitio-alt',
                },
            ],
        },
        body: 'En la página de tu sitio, toca **Descargar el complemento** y súbelo en tu WordPress. Funciona con Rank Math, Yoast SEO, SEOPress y All in One SEO. Elige **Al instante** para que cada cambio llegue en segundos.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.335-complemento-wordpress-seguro',
        version: '0.1.335',
        date: '2026-10-29',
        kind: 'improvement',
        title: 'El complemento para WordPress, más liviano y más seguro',
        summary:
            'La versión 1.1 del complemento no agrega ni una consulta a las páginas que ven tus visitantes, sólo avisa los cambios que importan y verifica sus actualizaciones antes de instalarlas.',
        media: {
            slides: [
                {
                    title: 'Tu sitio, igual de rápido',
                    text: 'Las páginas públicas no hacen ninguna consulta de más, y leer cientos de páginas o imágenes desde la app tarda menos de un segundo.',
                    illustration: 'sitio-complemento',
                },
                {
                    title: 'Sólo los avisos que importan',
                    text: 'Un contador de visitas o un plugin que guarda datos a cada rato ya no genera avisos: llegan sólo los cambios de las columnas que traes.',
                    illustration: 'sitio-hero',
                },
                {
                    title: 'Un Editor alcanza',
                    text: 'Conecta un usuario con el rol Editor creado sólo para la app, también para el modo «Al instante». El complemento respeta sus permisos campo por campo.',
                    illustration: 'sitio-lock',
                },
            ],
        },
        body: 'WordPress te ofrece la actualización del complemento en **Plugins**, como cualquier otra. Si tu sitio tiene **Wordfence**, la app te dice cómo dejar activas las contraseñas de aplicación sin apagar el resto de su protección.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.336-lo-borrado-y-lo-nuevo',
        version: '0.1.336',
        date: '2026-10-29',
        kind: 'feature',
        title: 'Lo que borras en tu sitio o tu tienda ya no estorba',
        summary:
            'Lo que se borró en WordPress o en WooCommerce se quita de la app con un toque (o solo) y deja de contar para tu plan. Y si en tu sitio aparece un campo o un tipo de contenido nuevo, la app te avisa para traerlo.',
        media: {
            slides: [
                {
                    title: 'Quítalo de la app',
                    text: 'La lista cuenta lo que ya se borró allá. Con «Quitarlos de la app» sale de la lista, va a la papelera 30 días y deja de contar para tu plan.',
                    illustration: 'fuente-borrado',
                },
                {
                    title: 'O que salga solo',
                    text: 'En la página del sitio o de la tienda elige «Quitarlo de la app»: lo que se borre allá sale solo. Si lo restauran, vuelve el mismo registro.',
                    illustration: 'tienda-borrado',
                },
                {
                    title: 'Lo nuevo de tu sitio',
                    text: 'Un campo de ACF o un tipo de contenido nuevo aparece en «Novedades en tu sitio». Con «Traer», la columna llega llena con lo que tiene el sitio.',
                    illustration: 'sitio-novedades',
                },
            ],
        },
        body: 'Abre una lista que viene de tu sitio o de tu tienda: si algo ya se borró allá, verás la barra **Quitarlos de la app**. Las novedades del sitio aparecen en su página, en **Ajustes → Integraciones**.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.339-lista-desde-archivo',
        version: '0.1.339',
        date: '2026-10-31',
        kind: 'feature',
        title: 'Sube tu Excel y la lista se arma sola',
        summary:
            'Desde «Nueva lista → Desde un archivo», sube un Excel o un CSV: cada columna queda con el tipo que le corresponde, lo repetido pasa a su propia lista vinculada y al final te recomienda vistas, un tablero y automatizaciones.',
        media: {
            slides: [
                {
                    title: 'Cada columna, con su tipo',
                    text: 'Fechas, montos, teléfonos, correos y opciones con color, según los datos y no sólo el nombre. Te dice por qué, cómo van a quedar los valores y qué columnas conviene descartar.',
                    illustration: 'archivo-a-lista',
                },
                {
                    title: 'Lo repetido, en su lista',
                    text: 'Si el cliente se repite con su correo y su teléfono, te propone una lista de Clientes aparte, vinculada. Un Excel con varias hojas se convierte en varias listas conectadas.',
                    illustration: 'archivo-a-lista',
                },
                {
                    title: 'La IA lo afina, si quieres',
                    text: 'Con «Mejorar con IA» junta opciones escritas distinto y aclara los nombres. Sólo viaja un resumen: los correos, teléfonos, documentos y nombres van ocultos.',
                    illustration: 'ia-campo',
                },
                {
                    title: 'Y te recomienda el siguiente paso',
                    text: 'Un tablero por estado, un calendario, un tablero con tus números y automatizaciones para tus datos. Nada se crea solo: apruebas lo que te sirva.',
                    illustration: 'archivo-recomendaciones',
                },
            ],
        },
        body: 'Toca **Nueva lista** y elige **Desde un archivo**. Si tu plan no alcanza para todos los registros del archivo, te avisa antes de crear nada.',
        action: { label: 'Crear desde un archivo', href: '/lists/new/file' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.340-duplicar-un-clic',
        version: '0.1.340',
        date: '2026-10-31',
        kind: 'improvement',
        title: 'Duplicar un registro es un solo clic',
        summary:
            'Ya no hay pasos ni ventanas que aceptar: la copia se crea al instante y un aviso que se cierra solo te dice cómo salió, con «Deshacer» por si te equivocaste.',
        media: { illustration: 'duplicar-rapido' },
        body: 'Haz clic derecho sobre una fila y elige **Duplicar**, o marca varias filas y toca **Duplicar** en la barra de abajo. Si el registro tiene subtareas, el menú te deja elegir **con** o **sin** ellas. Si algo no se pudo copiar, el aviso lo dice en rojo con el motivo.',
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.341-sugerencias-por-lista',
        version: '0.1.341',
        date: '2026-10-31',
        kind: 'feature',
        title: 'Sugerencias para cada lista, con tus propios datos',
        summary:
            'El botón «Sugerencias» de la cabecera te dice qué conviene armar en esa lista y por qué: vistas, un tablero, avisos de vencidos o repetidos. Y con «Analizar con IA» suma ideas propias cuando tú lo pides.',
        media: {
            slides: [
                {
                    title: 'Ideas que salen de tu lista',
                    text: 'Un tablero por estado si tus registros tienen etapas, un calendario si hay fechas, una vista de vencidos, un tablero con tus números. Cada una dice por qué con tus datos.',
                    illustration: 'sugerencias-lista',
                },
                {
                    title: 'Un clic y queda armado',
                    text: 'Toca el botón de la sugerencia y se crea al instante. Lo que no te sirve lo descartas con la X y no vuelve a aparecer.',
                    illustration: 'archivo-recomendaciones',
                },
                {
                    title: 'La IA, sólo cuando la pides',
                    text: 'Con «Analizar con IA» llegan hasta 6 ideas para tu negocio. Lee un resumen de la lista y, sólo si lo eliges, algunos ejemplos de texto con los datos personales tapados. Tu empresa tiene 5 análisis por mes.',
                    illustration: 'ia-campo',
                },
            ],
        },
        body: 'Abre una lista y toca **Sugerencias** en la cabecera. Si no quieres el aviso, desmárcalo al pie del panel; el administrador puede dejarlas sin IA o apagarlas para toda la empresa.',
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.342-navegacion-celular',
        version: '0.1.342',
        date: '2026-11-02',
        kind: 'improvement',
        title: 'En el celular, todo a un toque desde la barra de abajo',
        summary:
            'En el teléfono y en la app instalada ya no hay menú escondido: abajo tienes Listas, Mi trabajo, Buscar, Avisos y Más, como en las apps. Ajustes y Plataforma se ven como una lista ordenada por tema.',
        media: {
            slides: [
                {
                    title: 'Una barra fija, al alcance del pulgar',
                    text: 'Listas, Mi trabajo, Buscar, Avisos con el número de los que no has leído, y Más. La pestaña en la que estás se ve resaltada; tocarla otra vez te sube al principio.',
                    illustration: 'celular-pestanas',
                },
                {
                    title: 'Tus avisos, a pantalla completa',
                    text: 'Menciones, asignaciones, recordatorios y aprobaciones en su propia pestaña, con «Sin leer» y «Marcar todo leído».',
                    illustration: 'dia-campana',
                },
                {
                    title: 'Todo lo demás, en «Más»',
                    text: 'Tu cuenta, cambiar de empresa, Favoritos, Tableros, Aprende, Ajustes, el tema claro u oscuro, instalar la app, la ayuda y cerrar sesión.',
                    illustration: 'cuenta-menu',
                },
                {
                    title: 'Ajustes sin listas desplegables',
                    text: 'Las secciones se ven como una lista por tema: Empresa, Personas, Conexiones, Clientes, Mantenimiento y Cuenta. Dentro de una, «‹ Ajustes» te devuelve.',
                    illustration: 'pp-menu',
                },
            ],
        },
        body: 'Abre la app en tu teléfono. Si perteneces a más de una empresa, toca su nombre en la barra de arriba para cambiar. En el computador todo sigue igual: el menú de la izquierda, ahora con Ajustes ordenado por tema.',
        action: { label: 'Ver cómo funciona', href: '/lists', tour: 'welcome' },
    },
    {
        key: 'v0.1.344-qr-etiquetas',
        version: '0.1.344',
        date: '2026-11-02',
        kind: 'feature',
        title: 'Cada registro tiene su código QR: imprime etiquetas y mándalo por correo',
        summary:
            'Imprime etiquetas con el QR de tus productos, equipos o carpetas y pégalas: al escanearlas con la app se abre su ficha. El QR de cada registro también viaja en correos, WhatsApp y PDF.',
        media: {
            slides: [
                {
                    title: 'Etiquetas listas para imprimir',
                    text: 'Marca los registros y toca «Etiquetas». Hojas Carta o A4 de las medidas comunes, o el rollo de una impresora térmica, con el nombre y hasta dos datos debajo del QR.',
                    illustration: 'etiquetas-qr',
                },
                {
                    title: 'Escanea y se abre la ficha',
                    text: 'Con el escáner de la lista o de la búsqueda, cada etiqueta abre su registro. La primera vez que lo abres, el escáner te explica cómo funciona.',
                    illustration: 'dia-escaner',
                },
                {
                    title: 'El QR en tus mensajes',
                    text: 'En un correo de una automatización, el bloque Imagen con «Usar el código QR del registro»: cada invitado recibe su entrada con su propio QR.',
                    illustration: 'correo-editor',
                },
            ],
        },
        body: 'El QR de un registro está en el ícono **Código QR** de su ficha. Para muchos, márcalos en la tabla y toca **Etiquetas**. En las automatizaciones tienes **{{registro.qr}}** (la imagen del QR) y **{{registro.enlace}}** (el enlace a la ficha).',
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.346-barra-abajo-oscura',
        version: '0.1.346',
        date: '2026-11-02',
        kind: 'fix',
        title: 'Sin franja blanca abajo en modo oscuro',
        summary:
            'En Android, la barra de abajo de la app instalada ya no queda blanca cuando el teléfono está en modo oscuro: sigue el modo del teléfono.',
        media: { illustration: 'celular-pestanas' },
        body: 'Si ya tenías la app instalada, el teléfono la actualiza solo en uno o dos días. Para verlo ya, quita la app y vuelve a instalarla desde **Más → Instalar la app**.',
    },
    {
        key: 'v0.1.347-barra-personalizable',
        version: '0.1.347',
        date: '2026-11-03',
        kind: 'feature',
        title: 'Arma tu barra de abajo en el celular',
        summary:
            'Elige cuántos botones tiene la barra de abajo del celular y de la app instalada, y cuáles: Tableros en vez de Mi trabajo, una lista o un tablero que abres a diario, Escanear… Lo que quites sigue en «Más».',
        media: {
            slides: [
                {
                    title: 'Los botones que más usas',
                    text: 'Cambia uno por otro: secciones como Tableros, Favoritos o Aprende, acciones como Buscar, Escanear o el Asistente, o una lista o un tablero puntual que se abre con un toque.',
                    illustration: 'barra-personalizable',
                },
                {
                    title: 'De 3 a 6 botones',
                    text: 'Elige la cantidad, ordénalos y decide si se ven los nombres debajo de los íconos. «Más» va siempre al final, con todo lo que no pusiste en la barra.',
                    illustration: 'celular-pestanas',
                },
            ],
        },
        body: 'En el celular toca **Más → Barra de abajo**; desde el computador, **Ajustes → Cuenta → Apariencia**. Se guarda en tu cuenta: la ves igual en todos tus teléfonos. Si administras la empresa, puedes dejar tu barra como la del equipo.',
        action: { label: 'Armar mi barra', href: '/menu/barra' },
    },
    {
        key: 'v0.1.348-microsoft-teams',
        version: '0.1.348',
        date: '2026-11-03',
        kind: 'feature',
        title: 'Avisos en Microsoft Teams',
        summary:
            'Conecta Microsoft Teams y tus automatizaciones avisan en un canal o le escriben directo a una persona. Y los eventos de Outlook ya pueden llevar la reunión de Teams.',
        media: {
            slides: [
                {
                    title: 'Un canal o una persona',
                    text: 'Elige el canal de una lista con «Elegir canal», o escríbele directo al responsable del registro con su correo de trabajo.',
                    illustration: 'integ-connect-once',
                },
                {
                    title: 'Reuniones con enlace',
                    text: '«Crear evento en Outlook» puede agregar la reunión de Teams, y «Crear evento en Google Calendar» la videollamada de Meet: el enlace les llega a los invitados.',
                    illustration: 'vistas-calendario',
                },
            ],
        },
        body: 'Ve a **Ajustes → Integraciones**, conecta **Microsoft Teams** con tu cuenta de trabajo de Microsoft 365 y úsala en **Añadir acción** de cualquier automatización.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
    },
    {
        key: 'v0.1.349-agenda-reglas',
        version: '0.1.349',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Una agenda de citas mucho más completa',
        summary:
            'Citas grupales con cupos, varias duraciones por servicio, festivos de tu país, vacaciones, asesores con foto y cargo, y topes por semana, por mes y por cliente.',
        media: {
            slides: [
                {
                    title: 'Grupales y con varias duraciones',
                    text: 'Una clase con 10 cupos que se ven bajar con cada reserva, o una consulta de 30 minutos o de una hora: el cliente elige. Cada servicio puede tener su propio horario y sus propias reglas.',
                    illustration: 'citas-cupos',
                },
                {
                    title: 'Festivos de tu país y vacaciones',
                    text: 'Elige el país y sus festivos oficiales se cierran solos cada año. Marca los que sí atiendes y cierra una semana de vacaciones de una vez.',
                    illustration: 'citas-festivos',
                },
                {
                    title: 'Quién atiende, con su foto',
                    text: 'El cliente ve la foto, el cargo y una descripción de cada asesor. Y tú eliges cómo se reparten las citas: por turno, equilibrando la carga o por prioridad.',
                    illustration: 'citas-roundrobin',
                },
            ],
        },
        body: 'Abre **Configurar lista → Agenda** y edita tu agenda. En **Reglas** también puedes limitar cuántas citas pendientes tiene un mismo cliente o abrir la agenda sólo entre dos fechas.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.350-agenda-calendarios',
        version: '0.1.350',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Tu calendario en la agenda, con Meet o Teams en cada cita',
        summary:
            'Cada persona conecta su Google Calendar u Outlook: la agenda no ofrece lo ocupado, las citas llegan con su enlace de Meet o Teams, y si las mueves o borras en tu calendario, se mueven o se cancelan solas.',
        media: {
            slides: [
                {
                    title: 'Mi calendario',
                    text: 'En Ajustes → Cuenta → Mi calendario conectas tu propia cuenta y eliges en cuáles calendarios se mira lo ocupado y en cuál se crean tus citas. Nadie más lo ve.',
                    illustration: 'citas-calendario-sync',
                },
                {
                    title: 'Videollamada en cada cita',
                    text: 'Elige «Dónde es → Videollamada» en el servicio: cada cita lleva su enlace de Google Meet o Microsoft Teams, que le llega al cliente en la confirmación. También hay en persona, por teléfono o con un enlace fijo.',
                    illustration: 'citas-email',
                },
                {
                    title: 'Los cambios van y vuelven',
                    text: 'Si arrastras una cita a otra hora en tu calendario, o la borras, la agenda la mueve o la cancela y le avisa al cliente.',
                    illustration: 'citas-reschedule',
                },
            ],
        },
        body: 'Conecta tu calendario en **Ajustes → Cuenta → Mi calendario**. Para la videollamada, abre **Configurar lista → Agenda** y en cada servicio elige **Dónde es**.',
        action: { label: 'Conectar mi calendario', href: '/settings?s=calendario' },
    },
    {
        key: 'v0.1.351-formularios-diseno',
        version: '0.1.351',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Formularios con tu diseño: plantillas, colores, fuentes y tamaños',
        summary:
            '13 plantillas de diseño, colores, 19 tipografías, tamaños, bordes y esquinas de todo, fondo con imagen o degradado, portada, modo oscuro, opciones como tarjetas con foto y tus propios temas para toda la empresa.',
        media: {
            slides: [
                {
                    title: 'Una plantilla en un clic',
                    text: 'En la pestaña Diseño del constructor eliges entre 13 plantillas —clásica, minimalista, oscura, píldoras, elegante…— que toman el color de tu marca. Después retocas lo que quieras.',
                    illustration: 'form-design',
                },
                {
                    title: 'Controla cada detalle',
                    text: 'Colores, tipografía de títulos y textos, tamaños, ancho de la página, esquinas, bordes y sombras de la tarjeta, los campos, las opciones y el botón. También fondo con imagen o degradado, portada y modo oscuro.',
                    illustration: 'form-builder',
                },
                {
                    title: 'Preguntas que se ven mejor',
                    text: 'Pon dos preguntas lado a lado, muestra las opciones como botones o como tarjetas con una foto cada una, y agrega imágenes entre las preguntas.',
                    illustration: 'form-conditional',
                },
                {
                    title: 'Tus temas, para todos los formularios',
                    text: 'Guarda un diseño en «Mis temas» y úsalo en cualquier formulario de la empresa. Si marcas uno como predeterminado, los formularios nuevos nacen con él.',
                    illustration: 'form-embed',
                },
            ],
        },
        body: 'Abre **Configurar lista → Formularios**, edita un formulario y toca la pestaña **Diseño**. Los formularios que ya tenías se siguen viendo igual hasta que elijas otro diseño.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.352-insertar-en-tu-sitio',
        version: '0.1.352',
        date: '2026-11-04',
        kind: 'improvement',
        title: 'Formularios y agenda en tu sitio: ventana, botón flotante y más rápidos',
        summary:
            'Al insertar un formulario o la agenda en tu web ahora eliges cómo se ve: dentro de la página, en una ventana que se abre con un botón o con un botón flotante en la esquina. Y aguantan muchas visitas a la vez sin ponerse lentos.',
        media: {
            slides: [
                {
                    title: 'Un botón que abre el formulario',
                    text: 'Con «Ventana al hacer clic» o «Botón flotante», el formulario o la agenda se abre sobre tu página cuando alguien toca el botón. Eliges el texto, el color y la esquina.',
                    illustration: 'embed-popup',
                },
                {
                    title: 'No se carga hasta que lo usan',
                    text: 'La mayoría de las visitas mira tu página y nunca abre el formulario: con la ventana o el botón flotante, ni lo pide. Lo más liviano para un sitio con mucho tráfico.',
                    illustration: 'form-embed',
                },
                {
                    title: 'Más rápido para todos',
                    text: 'La página del formulario y los horarios de la agenda se preparan una vez y se reusan unos segundos para todos los visitantes, así cargan al instante aunque lleguen muchos a la vez.',
                    illustration: 'citas-embed',
                },
            ],
        },
        body: 'Publica el formulario o la agenda y, en **Compartir → Insertar en tu sitio**, elige **En la página**, **Ventana al hacer clic** o **Botón flotante**. Los códigos que ya pegaste siguen funcionando igual.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.353-aprobar-citas',
        version: '0.1.353',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Aprueba las citas antes de confirmarlas y frena las reservas falsas',
        summary:
            'Cada cita de la agenda puede esperar la aprobación de alguien del equipo (todas o sólo la primera de cada cliente). Se aprueba o se rechaza desde la ficha del registro, y el cliente puede confirmar su correo con un código.',
        media: {
            slides: [
                {
                    title: 'Por confirmar, con el horario apartado',
                    text: 'Con la aprobación encendida, cada reserva queda «Por confirmar» y nadie más puede tomar ese horario. Al cliente le llega un correo «Recibimos tu solicitud».',
                    illustration: 'citas-aprobacion',
                },
                {
                    title: 'Aprueba o rechaza desde la ficha',
                    text: 'A quien aprueba le llega un aviso. En la ficha toca Aprobar —la cita llega al calendario con su videollamada y el cliente recibe la confirmación— o Rechazar con un motivo.',
                    illustration: 'citas-email',
                },
                {
                    title: 'Sin reservas falsas',
                    text: 'Pide que el cliente confirme su correo con un código de 6 números y no aceptes correos temporales. Además, un mismo correo no puede pedir citas sin parar.',
                    illustration: 'citas-hero',
                },
            ],
        },
        body: 'En **Configurar lista → Agenda → Editar**, abre **Aprobación y seguridad**. Elige si las citas se aprueban, quién decide y en cuánto tiempo. Cada servicio puede tener su propia regla.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.354-agenda-diseno',
        version: '0.1.354',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Tu agenda de citas, con tu diseño',
        summary:
            'La página donde tus clientes agendan ya se diseña como los formularios: plantillas, colores, tipografía, tamaños, portada y fondo. Además eliges qué se muestra (precios, fotos, lugar) y cómo se acomodan el calendario y los horarios.',
        media: {
            slides: [
                {
                    title: 'Plantillas listas',
                    text: 'Elige Clásico, Tarjetas, Oscuro, Píldoras, Con portada y más: toman el color de tu marca y lo ves al instante en la vista previa.',
                    illustration: 'agenda-diseno',
                },
                {
                    title: 'Muestra sólo lo que quieres',
                    text: 'Oculta los precios, las fotos o el lugar; pon el calendario al lado o arriba de los horarios, y los horarios en cuadrícula o en lista.',
                    illustration: 'citas-slots',
                },
                {
                    title: 'Un mismo estilo en todas tus páginas',
                    text: 'Guarda el diseño en «Mis temas» y úsalo en tus formularios y en tus otras agendas. También vale para la página donde el cliente cambia o cancela su cita.',
                    illustration: 'form-design',
                },
            ],
        },
        body: 'En **Configurar lista → Agenda → Editar**, abre **Diseño**. Las agendas que ya tenías siguen con su diseño de siempre hasta que elijas otro.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.355-formas-de-preguntar',
        version: '0.1.355',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Escalas, Sí o No, firma, matriz y más formas de preguntar',
        summary:
            'Tus formularios ya pueden preguntar con una escala del 0 al 10, un deslizador, botones Sí y No, una firma con el dedo, una lista con buscador u ordenar opciones. También hay «Otro» con espacio para escribir y una matriz para calificar varios aspectos a la vez.',
        media: {
            slides: [
                {
                    title: 'La escala, el deslizador y Sí o No',
                    text: 'Un número puede preguntarse como una escala del 0 al 10 (como el NPS) o un deslizador; una casilla, con dos botones grandes. Todo se cambia en «Cómo se pregunta».',
                    illustration: 'form-question-types',
                },
                {
                    title: 'Una matriz en vez de cinco preguntas',
                    text: 'Califica atención, rapidez y limpieza en una sola tabla. Cada fila guarda su respuesta en su propio campo, lista para filtrar y promediar.',
                    illustration: 'form-builder',
                },
                {
                    title: 'Firma, ordenar y «Otro»',
                    text: 'Pide una firma con el dedo, deja ordenar las prioridades de la más a la menos importante y agrega «Otro» con un espacio para escribir cuál.',
                    illustration: 'form-conditional',
                },
            ],
        },
        body: 'En **Configurar lista → Formularios → Editar**, toca una pregunta y elige **Cómo se pregunta**. La matriz está en la pestaña **Agregar**.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.356-logica-formularios',
        version: '0.1.356',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Formularios que se adaptan a cada persona',
        summary:
            'Salta las páginas que no le corresponden a cada persona, termina con un mensaje distinto según lo que respondió y salúdala por su nombre: «Gracias, {{nombre}}». Las condiciones ahora pueden tener varias reglas a la vez.',
        media: {
            slides: [
                {
                    title: 'Saltos entre páginas',
                    text: 'Si elige «Persona», pasa directo a la última página sin ver «Datos de la empresa». Lo que no le corresponde no se pide ni se guarda.',
                    illustration: 'form-logic',
                },
                {
                    title: 'Una pantalla final para cada caso',
                    text: 'A la empresa grande le dices «Te llamamos hoy»; al resto, «Te enviamos la cotización». Cada pantalla puede llevar a otra página.',
                    illustration: 'form-pages',
                },
                {
                    title: 'Todas o alguna',
                    text: 'Una pregunta, un salto o una pantalla final pueden depender de varias respuestas: que se cumplan todas o alguna.',
                    illustration: 'form-conditional',
                },
            ],
        },
        body: 'En **Configurar lista → Formularios → Editar**, abre la pestaña **Lógica**. Para recordar una respuesta, escribe su nombre entre llaves o usa **Agregar una respuesta** debajo de cada texto.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.357-puntaje-conversacional',
        version: '0.1.357',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Tests con puntaje y formularios de una pregunta por pantalla',
        summary:
            'Suma puntos según lo que responde cada persona y muéstrale el resultado: «Sacaste 8 puntos». Haz que pregunte de a una pregunta por pantalla, como una conversación, y recibe a cada persona con una bienvenida.',
        media: {
            slides: [
                {
                    title: 'Puntaje',
                    text: 'Cada respuesta suma sus puntos. Muestra el resultado al final, elige con él la pantalla final o el salto, y guárdalo en la lista.',
                    illustration: 'form-score',
                },
                {
                    title: 'Una pregunta por pantalla',
                    text: 'Al elegir una opción pasa sola a la siguiente, con el avance arriba. Ideal para responder desde el celular.',
                    illustration: 'form-conversational',
                },
                {
                    title: 'Una bienvenida',
                    text: 'Un título, un mensaje, una imagen y «Toma unos 2 minutos» antes de la primera pregunta.',
                    illustration: 'form-design',
                },
            ],
        },
        body: 'En **Configurar lista → Formularios → Editar**: el puntaje está en **Lógica → Cálculos y puntaje**; una pregunta por pantalla y la bienvenida, en los ajustes del formulario.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.358-estadisticas-formularios',
        version: '0.1.358',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Estadísticas de tus formularios y guardar el avance',
        summary:
            'Mira cuántas personas abren cada formulario, cuántas lo empiezan y lo envían, en qué pregunta lo dejan y de dónde llegan. Y deja que lo terminen después: en el mismo dispositivo o con un enlace a su correo.',
        media: {
            slides: [
                {
                    title: 'Cómo le va a tu formulario',
                    text: 'Visitas, cuántos empezaron, cuántos lo enviaron y el tiempo promedio, con una gráfica día por día.',
                    illustration: 'form-stats',
                },
                {
                    title: 'Dónde lo dejan y de dónde llegan',
                    text: 'Hasta qué página llega la gente, la pregunta donde más se van y si vinieron de Google, de una campaña o directo.',
                    illustration: 'form-stats',
                },
                {
                    title: 'Terminarlo después',
                    text: 'Al volver ven «Continuar» donde quedaron, o piden un enlace por correo para seguir desde otro dispositivo.',
                    illustration: 'form-save-progress',
                },
            ],
        },
        body: 'En **Configurar lista → Formularios**, toca el ícono de **Estadísticas** junto al formulario. Para guardar el avance, edita el formulario y en sus ajustes busca **Guardar el avance**.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.359-plantillas-formularios',
        version: '0.1.359',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Plantillas de formularios, panel lateral y código QR',
        summary:
            'Crea un formulario completo en un minuto desde una plantilla —contacto, cotización, encuesta NPS, inscripción, soporte y más—. Ábrelo desde tu sitio como panel lateral o a pantalla completa, y descarga su código QR para imprimirlo.',
        media: {
            slides: [
                {
                    title: 'Nueve plantillas listas',
                    text: 'Elige una y la app propone qué campo de la lista guarda cada respuesta. Si falta uno, lo crea. El diseño ya viene incluido.',
                    illustration: 'form-templates',
                },
                {
                    title: 'Panel lateral o pantalla completa',
                    text: 'El botón de tu sitio abre el formulario desde un costado, con tu página detrás, o a pantalla completa para los formularios largos.',
                    illustration: 'form-embed-side',
                },
                {
                    title: 'Código QR para imprimir',
                    text: 'Descárgalo en imagen o en SVG para imprenta. Quien lo escanea abre el formulario, y en las estadísticas aparece como «Código QR».',
                    illustration: 'etiquetas-qr',
                },
            ],
        },
        body: 'En **Configurar lista → Formularios**, toca **Nuevo formulario** y elige una plantilla. El panel lateral, la pantalla completa y el código QR están en **Compartir**.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.360-actualizar-con-formulario',
        version: '0.1.360',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Que tus clientes actualicen sus datos con un formulario',
        summary:
            'Manda un enlace que abre el formulario con lo que el registro ya tiene: la persona corrige lo que cambió y se guarda en ese mismo registro, sin crear otro.',
        media: {
            slides: [
                {
                    title: 'El formulario abre con sus datos',
                    text: 'Nombre, correo, teléfono… ya vienen puestos. La persona corrige lo que cambió y toca «Guardar cambios».',
                    illustration: 'form-edit-link',
                },
                {
                    title: 'Desde la ficha o en una automatización',
                    text: 'Copia el enlace de un registro con un clic, o usa la variable del formulario en un correo, un WhatsApp o un SMS para mandárselo a todos.',
                    illustration: 'form-edit-link',
                },
            ],
        },
        body: 'Edita el formulario y en **Ajustes → Actualizar un registro** enciende los enlaces. Después, en la ficha de un registro, toca el ícono **Enlace para actualizar**.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.361-cobrar-al-enviar',
        version: '0.1.361',
        date: '2026-11-04',
        kind: 'feature',
        title: 'Cobra en el momento en que envían tu formulario',
        summary:
            'Una inscripción, una entrada, un plan o un aporte: la persona envía el formulario y paga enseguida con el Mercado Pago o Wompi de tu empresa.',
        media: {
            slides: [
                {
                    title: 'Ve el total antes de enviar',
                    text: 'Un monto fijo, el precio del plan que eligió (con un cálculo) o lo que escribe la persona, con mínimo y máximo. El total cambia mientras responde.',
                    illustration: 'form-payment',
                },
                {
                    title: 'Mira en la lista quién pagó',
                    text: 'Cada respuesta crea su registro con su link de pago. Cuando el pago se aprueba, el estado cambia solo y puedes avisar con una automatización.',
                    illustration: 'cobro-estados',
                },
            ],
        },
        body: 'Edita el formulario y en **Ajustes → Cobrar al enviar** elige la cuenta de cobro y cuánto se cobra. El dinero llega a la cuenta de tu empresa.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.363-aprobacion-administrador-microsoft',
        version: '0.1.363',
        date: '2026-11-04',
        kind: 'improvement',
        title: 'Conecta Teams y Outlook aunque tu empresa pida un administrador',
        summary:
            'Si Microsoft 365 muestra «Se necesita la aprobación del administrador», crea un enlace con un clic, mándaselo a tu administrador y la app te avisa cuando lo apruebe.',
        media: {
            slides: [
                {
                    title: 'Un enlace para tu administrador',
                    text: 'La app arma el enlace con los permisos exactos y un mensaje listo para pegar en un correo o un chat. Tu administrador lo aprueba una sola vez para toda la organización.',
                    illustration: 'ms-admin-consent',
                },
                {
                    title: 'Te avisa cuando lo aprueba',
                    text: 'La ventana se entera sola y muestra «Tu administrador ya aprobó». Tocas «Conectar» y entras con tu cuenta, como siempre.',
                    illustration: 'integ-oauth',
                },
            ],
        },
        body: 'En **Ajustes → Integraciones**, en la tarjeta de **Microsoft Teams** u **Outlook**, toca **¿Tu empresa pide aprobación del administrador?**. Para el calendario de la agenda está en **Ajustes → Cuenta → Mi calendario**.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
    },
    {
        key: 'v0.1.365-cobros-que-se-ven',
        version: '0.1.365',
        date: '2026-11-05',
        kind: 'improvement',
        title: 'Los links de pago ahora se ven y quedan donde tú elijas',
        summary:
            'Eliges en qué columna de la lista queda el link, el estado y la fecha de pago, la ficha siempre muestra «Cobros» y el botón que cobra trae el link listo para copiar.',
        media: {
            slides: [
                {
                    title: 'Tú eliges las columnas',
                    text: 'Usa una columna que ya tienes, como «Link de pago», crea una nueva o no guardes ese dato. La fecha de pago puede ir en la columna que dispara tu renovación.',
                    illustration: 'cobro-estados',
                },
                {
                    title: 'El link, a un clic',
                    text: 'Al presionar el botón que cobra, el aviso trae el link con «Copiar link». Y la sección «Cobros» aparece en todas las fichas, también en las diseñadas.',
                    illustration: 'cobro-automatizar',
                },
            ],
        },
        body: 'En la ficha de un registro, en **Cobros**, toca **Elegir columnas**. En una automatización, la acción **Crear link de pago** tiene la misma sección **Dónde queda el link**.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.366-reuniones-teams',
        version: '0.1.366',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Agenda reuniones de Teams desde tus registros',
        summary:
            'Una automatización crea la reunión de Teams en el calendario, invita al cliente y a tu equipo, guarda el enlace y el id en el registro, y después la reprograma o la cancela sola.',
        media: {
            slides: [
                {
                    title: 'La reunión se crea sola',
                    text: 'Cuando alguien pone la fecha de la demo, se crea la reunión de Teams con los invitados, y el enlace y el id quedan en campos del registro. En el paso siguiente mandas el enlace por WhatsApp con {{reunion.enlace}}.',
                    illustration: 'reunion-teams',
                },
                {
                    title: 'Reprogramar y cancelar por su id',
                    text: 'Si cambia la fecha, la misma reunión se mueve (y conserva su duración); si el cliente no puede, se cancela y los invitados reciben el aviso. También funciona con Outlook y Google Calendar.',
                    illustration: 'equipo-teams',
                },
            ],
        },
        body: 'Conecta **Microsoft Teams** en **Ajustes → Integraciones** (si ya la tenías, toca **Reconectar** y acepta el permiso del calendario) y usa las acciones **Crear reunión de Teams**, **Reprogramar o cambiar una reunión de Teams** y **Cancelar una reunión de Teams** en tus automatizaciones.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
    },
    {
        key: 'v0.1.367-suscripciones',
        version: '0.1.367',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Cobra cada mes con débito automático',
        summary:
            'Crea planes de suscripción con Mercado Pago, suscribe a un cliente desde su ficha y entérate solo de quién está al día, quién tiene un cobro rechazado y quién se venció.',
        media: {
            slides: [
                {
                    title: 'El cliente autoriza su tarjeta una vez',
                    text: 'Creas el plan (valor, cada cuánto, días de gracia), tocas «Suscribir» en la ficha y le mandas el link. Desde ahí Mercado Pago le cobra solo cada período, sin mandar links cada mes.',
                    illustration: 'cobro-suscripcion',
                },
                {
                    title: 'Sabes quién pagó y quién no',
                    text: 'Cada cobro llega con su resultado y, si se rechazó, el motivo. El estado (Al día, Reintentando, En mora, Vencida) se escribe solo en la columna que elijas para filtrar la mora.',
                    illustration: 'cobro-estados',
                },
                {
                    title: 'Y reaccionas en automático',
                    text: 'Con «Cuando cambia una suscripción» le avisas al cliente que su pago falló, al equipo cuando alguien entra en mora o suspendes el servicio cuando vence.',
                    illustration: 'cobro-automatizar',
                },
            ],
        },
        body: 'En **Ajustes → Integraciones**, abre **Cobros** de tu conexión de Mercado Pago y crea un plan en **Suscripciones (débito automático)**. Después, en la ficha del cliente, toca **Suscribir**.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
    },
    {
        key: 'v0.1.368-suscribir-formulario',
        version: '0.1.368',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Tus clientes se suscriben solos desde un formulario',
        summary:
            'Ofrece tus planes de débito automático en un formulario: la persona elige el plan, autoriza su tarjeta en Mercado Pago y queda suscrita. En su portal ve su suscripción y sus pagos.',
        media: {
            slides: [
                {
                    title: 'Elige el plan y autoriza una vez',
                    text: 'En el formulario, cada plan aparece con su precio y cada cuánto se cobra. Al enviar, la persona autoriza su tarjeta en Mercado Pago y vuelve a una página que le dice que su suscripción quedó activa.',
                    illustration: 'form-subscription',
                },
                {
                    title: 'Y la ve en su portal',
                    text: 'El bloque «Pagos» del portal le muestra su suscripción: el estado, el próximo cobro y sus últimos pagos. Si todavía no autorizó la tarjeta, tiene el botón para hacerlo.',
                    illustration: 'portal-pay',
                },
            ],
        },
        body: 'Abre el formulario en **Configurar lista → Formularios**, ve a **Ajustes → Suscribir al enviar** y marca los planes que se ofrecen. El formulario tiene que preguntar el correo.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.369-formulario-sin-marco',
        version: '0.1.369',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Tu formulario como parte de tu sitio, y con el logo que quieras',
        summary:
            'Insértalo «sin marco»: sin fondo, sin borde y sin espacio alrededor, ocupa exactamente el lugar de tu formulario de contacto. Y elige su logo: el de la empresa, otro o ninguno.',
        media: {
            slides: [
                {
                    title: 'Sin marco: ocupa justo su lugar',
                    text: 'En Compartir, con «En la página», elige «Sin marco»: los campos llegan al borde del espacio que le das y se ve el fondo de tu sitio. El alto se ajusta solo, sin espacio en blanco debajo.',
                    illustration: 'form-embed-bare',
                },
                {
                    title: 'Mira cómo queda antes de pegarlo',
                    text: 'El ícono del mundo de la vista previa muestra el formulario dentro de una página de ejemplo, con una línea punteada en el espacio que le da tu sitio.',
                    illustration: 'form-embed',
                },
                {
                    title: 'El logo que va con ese formulario',
                    text: 'En Ajustes → Apariencia → Logo elige el de la empresa, sube otro sólo para ese formulario o quítalo. Sale en la página y en los correos del formulario.',
                    illustration: 'form-design',
                },
            ],
        },
        body: 'Abre el formulario en **Configurar lista → Formularios**. El estilo está en **Compartir → Insertar en tu sitio** (o en **Diseño → Página**) y el logo en **Ajustes → Apariencia**. La agenda de citas tiene el mismo «Sin marco» en su diseño.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.370-asistente-renovado',
        version: '0.1.370',
        date: '2026-11-05',
        kind: 'feature',
        title: 'El asistente IA, renovado: respuestas con formato y tus conversaciones guardadas',
        summary:
            'Las respuestas llegan con títulos, listas y tablas; ves los pasos que dio; copias, reintentas o editas tu pedido; y tus conversaciones quedan guardadas 30 días para retomarlas.',
        media: {
            slides: [
                {
                    title: 'Respuestas que se leen fácil',
                    text: 'Títulos, negrita, listas y tablas en vez de un bloque de texto. Pídele «en una tabla» y te lo ordena. Los enlaces te llevan a la lista, el registro o el tablero.',
                    illustration: 'ia-chat',
                },
                {
                    title: 'Retoma cualquier conversación',
                    text: 'El botón del reloj abre tus conversaciones: búscalas, ábrelas o cámbiales el nombre. En el computador, el panel ancho las deja al costado.',
                    illustration: 'ia-chat',
                },
                {
                    title: 'Ideas según dónde estás',
                    text: 'En una lista, en la ficha de un registro o en un tablero, el asistente sugiere qué pedirle, y sabe qué tienes abierto.',
                    illustration: 'ia-asistente',
                },
            ],
        },
        body: 'Toca el botón de la chispa, arriba a la derecha. Sobre cada respuesta tienes **Copiar** y **Reintentar**; en tu último pedido, **Editar**.',
        action: { label: 'Ver cómo funciona', href: '/aprende/inteligencia-artificial/ia-asistente' },
    },
    {
        key: 'v0.1.371-registro-de-cobros',
        version: '0.1.371',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Cada cobro de tus suscripciones, en su propia lista y con tablero',
        summary:
            'Los cobros del débito automático (pagados, rechazados y reembolsados) quedan como registros vinculados a cada cliente, con un tablero de lo cobrado por mes. Y el asistente ya sabe decirte quién está en mora.',
        media: {
            slides: [
                {
                    title: 'La historia de cada cobro',
                    text: 'En la ficha, en Suscripción → Columnas → Registro de cobros, crea la lista «Cobros de suscripciones» o usa una tuya. Los cobros de antes se cargan solos y los nuevos llegan al momento.',
                    illustration: 'cobro-registro',
                },
                {
                    title: 'Un tablero listo',
                    text: 'Cobrado este mes, pagados y rechazados, cobros por mes y por plan, y los últimos rechazos con su motivo.',
                    illustration: 'cobro-registro',
                },
                {
                    title: 'Pregúntale al asistente',
                    text: '«¿Quién está en mora?», «crea un plan anual», «suscribe a este cliente»: lo que cambia algo llega como una propuesta que apruebas con un botón.',
                    illustration: 'ia-chat',
                },
            ],
        },
        body: 'Abre la ficha de un cliente suscrito, toca **Columnas** en **Suscripción** y baja hasta **Registro de cobros**. El asistente está en el botón de la chispa, arriba a la derecha.',
        action: { label: 'Ver cómo funciona', href: '/aprende/cobros/cobros-suscripciones' },
    },
    {
        key: 'v0.1.372-paypal',
        version: '0.1.372',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Cobra en dólares con PayPal',
        summary:
            'Conecta la cuenta PayPal de tu empresa y crea links de pago en dólares (u otra moneda de PayPal) desde un registro, una automatización, un formulario o el portal del cliente. El cliente paga con su cuenta PayPal o con tarjeta y la lista se actualiza sola.',
        media: {
            slides: [
                {
                    title: 'Conectar es pegar dos datos',
                    text: 'El Client ID y el Secret de tu app de PayPal. La app reconoce sola si son de producción o de prueba y registra sola la dirección de avisos.',
                    illustration: 'cobro-conectar',
                },
                {
                    title: 'Cobra y se confirma solo',
                    text: 'El cliente aprueba el pago en PayPal y la app lo cobra al volver: el registro pasa a «Pagado» con la fecha, el monto y el medio.',
                    illustration: 'cobro-paypal',
                },
                {
                    title: 'En pesos y en dólares a la vez',
                    text: 'Puedes tener Mercado Pago o Wompi para cobrar en pesos y PayPal para tus clientes del exterior. Al cobrar eliges con cuál.',
                    illustration: 'cobro-hero',
                },
            ],
        },
        body: 'Ve a **Ajustes → Integraciones** y toca **Conectar** en **PayPal**. Después, en la ficha de un registro, **Cobros → Cobrar** y elige PayPal.',
        action: { label: 'Ver cómo conectarlo', href: '/aprende/cobros/cobros-conectar' },
    },
    {
        key: 'v0.1.373-suscripciones-paypal',
        version: '0.1.373',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Débito automático también con PayPal',
        summary:
            'Tus clientes del exterior ya pueden suscribirse en dólares: aprueban una sola vez con su cuenta PayPal o su tarjeta y PayPal les cobra solo cada mes. Planes, ficha, formularios, portal y el registro de cobros funcionan igual que con Mercado Pago.',
        media: {
            slides: [
                {
                    title: 'Un plan en dólares',
                    text: 'En Ajustes → Integraciones → PayPal → Cobros, crea el plan en «Suscripciones (débito automático)». La app prepara sola lo que PayPal necesita.',
                    illustration: 'cobro-suscripcion',
                },
                {
                    title: 'El cliente aprueba una vez',
                    text: 'Le mandas el link (o se suscribe desde un formulario): aprueba en PayPal y la ficha pasa sola a «Al día». Si se arrepiente, no se le cobra nada.',
                    illustration: 'cobro-paypal',
                },
                {
                    title: 'Cada cobro, a la vista',
                    text: 'Los cobros pagados y rechazados aparecen en la ficha con su motivo; si PayPal suspende por falta de pago, la ves «En mora». Pausar, cambiar el valor y cancelar también llegan a PayPal.',
                    illustration: 'cobro-registro',
                },
            ],
        },
        body: 'Ve a **Ajustes → Integraciones**, abre **Cobros** de tu conexión de PayPal y crea un plan en **Suscripciones (débito automático)**. Después, en la ficha del cliente, toca **Suscribir**.',
        action: { label: 'Ver cómo funciona', href: '/aprende/cobros/cobros-suscripciones' },
    },
    {
        key: 'v0.1.374-medir-conversiones',
        version: '0.1.374',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Mide en Google Ads y Meta los formularios y las citas de tu sitio',
        summary:
            'Insertados en tu sitio, cada envío y cada cita se vuelven una conversión de tu sitio: Tag Manager, tu etiqueta de Google Ads y el píxel de Meta, con su valor. Además guardas de qué campaña vino cada registro y llevas a una página de gracias.',
        media: {
            slides: [
                {
                    title: 'La conversión, en tu sitio',
                    text: 'Cuando alguien envía el formulario o agenda, tu sitio registra la conversión con el valor y un id único: Google Ads la atribuye al anuncio que trajo a la persona.',
                    illustration: 'form-conversions',
                },
                {
                    title: 'De qué campaña vino cada registro',
                    text: 'La campaña, el id del clic del anuncio y la página donde se llenó quedan en columnas de la lista, listas para un tablero por campaña.',
                    illustration: 'form-stats',
                },
                {
                    title: 'Una página de gracias con datos',
                    text: 'Lleva a la persona a la página de gracias de tu sitio, también desde la agenda, con variables como el servicio, la fecha o el id del envío.',
                    illustration: 'form-embed',
                },
            ],
        },
        body: 'Abre el constructor del formulario y entra a **Ajustes → Medir conversiones** (en la agenda, la sección **Medir conversiones**).',
        action: { label: 'Ver cómo se usa', href: '/aprende/formularios/formularios-medir-conversiones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.375-etiquetas-enlace-directo',
        version: '0.1.375',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Mide también cuando el anuncio lleva directo al enlace',
        summary:
            'Si tu anuncio lleva directo al enlace del formulario o de la agenda, sin tu sitio de por medio, ahora puedes cargar ahí tu etiqueta de Google Ads, Google Analytics y el píxel de Meta con sólo pegar sus ID.',
        media: {
            slides: [
                {
                    title: 'Pega sólo los ID',
                    text: 'En Medir conversiones, activa «Cargar mis etiquetas en el enlace directo» y pega el ID de Google Analytics (G-…) y el de tu píxel de Meta. La etiqueta de Google Ads sale de la que ya tienes.',
                    illustration: 'form-conversions',
                },
                {
                    title: 'Aislado y seguro',
                    text: 'La página carga sólo el código oficial de Google y de Meta, sin acceso a tu cuenta ni a otros datos. Insertado en tu sitio, manda el sitio.',
                    illustration: 'form-embed',
                },
                {
                    title: 'Con aviso de cookies',
                    text: 'Puedes mostrar al pie una línea que avisa que la página usa cookies para medir las campañas.',
                    illustration: 'form-stats',
                },
            ],
        },
        body: 'Abre el constructor del formulario y entra a **Ajustes → Medir conversiones** (en la agenda, la sección **Medir conversiones**). Activa **Cargar mis etiquetas en el enlace directo**.',
        action: { label: 'Ver cómo se usa', href: '/aprende/formularios/formularios-medir-conversiones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.376-importar-suscripciones-mercado-pago',
        version: '0.1.376',
        date: '2026-11-05',
        kind: 'feature',
        title: 'Trae las suscripciones que ya tienes en Mercado Pago',
        summary:
            'Si ya cobrabas con débito automático en Mercado Pago, impórtalas con sus planes, su estado y sus cobros. Llegan a una lista nueva o se vinculan por correo a tus clientes, y las que se creen después llegan solas.',
        media: {
            slides: [
                {
                    title: 'Mira antes de traer',
                    text: 'Antes de importar ves cuántas hay activas, pausadas y por autorizar, cuántas encuentran su cliente por correo y algunas de ejemplo.',
                    illustration: 'cobro-importar',
                },
                {
                    title: 'Como las que creas aquí',
                    text: 'Cada suscripción importada muestra su estado y sus cobros, se pausa o se cancela desde la ficha y dispara tus automatizaciones como cualquier otra.',
                    illustration: 'cobro-suscripcion',
                },
                {
                    title: 'Cada cobro en su lista',
                    text: 'Si lo eliges, los cobros llegan a «Cobros de suscripciones» con un tablero de lo cobrado por mes.',
                    illustration: 'cobro-registro',
                },
            ],
        },
        body: 'En **Ajustes → Integraciones**, abre **Cobros** de tu conexión de Mercado Pago y toca **Importar desde Mercado Pago**.',
        action: { label: 'Ver cómo se usa', href: '/aprende/cobros/cobros-suscripciones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.377-constructor-formularios-claro',
        version: '0.1.377',
        date: '2026-11-05',
        kind: 'improvement',
        title: 'El constructor de formularios, más claro: toca lo que quieres cambiar',
        summary:
            'Ahora todo lo que se ve en el formulario se toca para editarlo: el título, el logo, la descripción, una pregunta, el botón o el fondo. Cada parte tiene su panel con «Mostrar», «Contenido» y «Estilo», y todo se puede cambiar de color.',
        media: {
            slides: [
                {
                    title: 'Toca cualquier parte',
                    text: 'En la vista previa, toca el título, el botón o lo que quieras: a la derecha aparece su panel con lo que dice y su estilo.',
                    illustration: 'form-click-edit',
                },
                {
                    title: 'Todo en orden, con su ojo',
                    text: 'La pestaña «Contenido» tiene el encabezado, las preguntas y lo del final. El ojo de cada fila oculta el título, la descripción, el logo o la franja.',
                    illustration: 'form-builder',
                },
                {
                    title: 'El color de cada cosa',
                    text: 'Cada parte tiene sus colores propios: el título, las etiquetas, las opciones, el botón, el avance y los enlaces.',
                    illustration: 'form-design',
                },
            ],
        },
        body: 'Abre un formulario en **Configurar lista → Formularios** y toca cualquier parte en la vista previa. Lo que no se ve en el formulario (correo, cupos, cobros, seguridad, insertar) está en **Ajustes**, por grupos.',
        action: { label: 'Ver cómo se usa', href: '/aprende/formularios/formularios-constructor' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.378-constructor-agenda-claro',
        version: '0.1.378',
        date: '2026-11-05',
        kind: 'improvement',
        title: 'La agenda de citas, igual de fácil de armar: toca lo que quieres cambiar',
        summary:
            'El constructor de la agenda ahora funciona como el de los formularios: tocas el título, los servicios, el calendario o el botón en la vista previa y a la derecha aparece su panel. Cada parte se puede ocultar, cambiar de texto y de color, hasta los horarios y el día elegido.',
        media: {
            slides: [
                {
                    title: 'Toca cualquier parte',
                    text: 'En la vista previa, toca los horarios, el botón o el título: a la derecha aparece su panel con «Mostrar», «Contenido» y «Estilo».',
                    illustration: 'agenda-click-edit',
                },
                {
                    title: 'Los pasos en orden',
                    text: 'La pestaña «Contenido» tiene el encabezado y los pasos del cliente en el orden en que los recorre. Al tocar un paso, la vista previa va a ese paso.',
                    illustration: 'citas-hero',
                },
                {
                    title: 'Lo demás, en Ajustes',
                    text: 'El horario, las reglas, la aprobación, los correos, dónde se guarda la cita y publicar quedan en «Ajustes», cada uno en su grupo.',
                    illustration: 'agenda-diseno',
                },
            ],
        },
        body: 'Abre la agenda en **Configurar lista → Agenda → Editar** y toca cualquier parte en la vista previa. El texto de cada paso y del botón se cambia en su **Contenido**; el color de los horarios o del día elegido, en su **Estilo**.',
        action: { label: 'Ver cómo se usa', href: '/aprende/agenda-citas/agenda-que-es' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.380-suscripciones-importadas-claras',
        version: '0.1.380',
        date: '2026-11-05',
        kind: 'fix',
        title: 'Las suscripciones traídas de Mercado Pago, con el nombre del cliente y su estado real',
        summary:
            'Los suscriptores importados ya no salen como «Cliente de Mercado Pago #número»: llevan el nombre que tienen en Mercado Pago. El estado y «Pagado hasta» salen del resumen de cobros de Mercado Pago, así una suscripción que paga todos los meses ya no aparece «Vencida».',
        media: {
            slides: [
                {
                    title: 'El nombre del cliente',
                    text: 'Cada suscriptor lleva su nombre de Mercado Pago. Los que ya habías importado se completan solos; un nombre que escribiste a mano no se toca.',
                    illustration: 'cobro-importar',
                },
                {
                    title: 'El estado real',
                    text: 'Cuántos cobros salieron y cuándo fue el último salen del resumen de Mercado Pago: «Al día» y «Pagado hasta» dicen la verdad, y el último cobro llega a «Cobros de suscripciones».',
                    illustration: 'cobro-suscripcion',
                },
                {
                    title: 'Todo lo de un cliente, junto',
                    text: 'La vista «Por cliente» agrupa sus suscripciones, y las que quedaron «Por autorizar» sin tarjeta ya no se traen.',
                    illustration: 'cobro-registro',
                },
            ],
        },
        body: 'Abre tu lista de suscriptores: en unos minutos se completan los nombres y se corrigen los estados. Las suscripciones «Por autorizar» que nadie terminó ya no se traen al importar; si alguna se autoriza, llega sola.',
        action: { label: 'Ver cómo funciona', href: '/aprende/cobros/cobros-suscripciones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.381-compartir-con-demostracion',
        version: '0.1.381',
        date: '2026-11-05',
        kind: 'improvement',
        title: 'Compartir un formulario o la agenda, en una ventana y con una demostración en vivo',
        summary:
            '«Compartir» se abre en una ventana con el enlace, insertar en tu sitio y el código QR. Al insertar ves una página de ejemplo con tu formulario o tu agenda funcionando de verdad: en la página, en una ventana o con un botón flotante.',
        media: {
            slides: [
                {
                    title: 'Todo en una ventana',
                    text: 'El enlace (con WhatsApp y correo a un clic), el código para tu sitio y el código QR, cada uno en su pestaña. Ya no empuja el constructor hacia abajo.',
                    illustration: 'form-embed',
                },
                {
                    title: 'Mira cómo queda antes de pegarlo',
                    text: 'Elige cómo va en tu sitio y la demostración cambia al instante. Toca su botón para abrir la ventana, el panel lateral o la pantalla completa. Ahí no se guarda ni se agenda nada.',
                    illustration: 'form-embed-side',
                },
                {
                    title: 'Un solo lugar',
                    text: 'Los sitios que pueden insertarlo están junto al código. En la agenda, «Ajustes → Publicar» queda para publicarla y lo de compartir vive en «Compartir».',
                    illustration: 'embed-popup',
                },
            ],
        },
        body: 'Abre un formulario o una agenda y toca **Compartir** arriba a la derecha (al publicar se abre sola). En **Insertar en tu sitio** elige la forma, mírala funcionando en la demostración y toca **Copiar**. De paso: al ocultar el logo ya no aparece el nombre de la empresa en su lugar.',
        action: { label: 'Ver cómo se usa', href: '/aprende/formularios/formularios-publicar' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.383-columnas-de-cobros-protegidas',
        version: '0.1.383',
        date: '2026-11-05',
        kind: 'improvement',
        title: 'Lo que escribe Mercado Pago ya no se cambia por error',
        summary:
            'Las columnas que escriben los pagos y las suscripciones (estado, valor, próximo cobro, link…) llevan candado: cambiarlas a mano no cambiaba nada en Mercado Pago. Las columnas que tú agregas llevan un lápiz verde: se editan libres y nunca salen de la app.',
        media: {
            slides: [
                {
                    title: 'Candado en lo que escribe Mercado Pago',
                    text: 'Estado, plan, valor, próximo cobro, pagado hasta, cobros fallidos y el link de la suscripción; y en los links de pago, el estado, la fecha, el monto y el medio. Al pasar el mouse ves por qué y qué hacer en su lugar.',
                    illustration: 'cobro-candados',
                },
                {
                    title: 'Tus columnas, libres',
                    text: 'Notas, la persona a cargo, lo que quieras: se editan como siempre y nunca se envían a Mercado Pago ni a PayPal. A Mercado Pago sólo sale lo que eliges al crear un link o una suscripción.',
                    illustration: 'cobro-estados',
                },
                {
                    title: 'Nada se borra con la suscripción viva',
                    text: 'Un suscriptor (o una lista) con una suscripción que sigue cobrando no se borra: borrarlo no la cancela y el cliente seguiría pagando. Primero se cancela en la ficha.',
                    illustration: 'cobro-suscripcion',
                },
            ],
        },
        body: 'Para cambiar algo de verdad usa la sección **Suscripción** de la ficha: **Pausar**, **Reanudar**, **Cambiar el valor** o **Cancelar**. Si quieres usar una de esas columnas a mano, quítala primero en **Columnas** de la sección **Suscripción** (o **Cobros**).',
        action: { label: 'Ver cómo funciona', href: '/aprende/cobros/cobros-suscripciones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.384-google-meet-y-workspace',
        version: '0.1.384',
        date: '2026-11-06',
        kind: 'improvement',
        title: 'Reuniones de Google Meet y Google, a la par de Microsoft',
        summary:
            'Nueva acción «Crear reunión de Google Meet», la app espera el enlace de Meet antes de seguir, los errores de Google se explican con la salida, y si Google Workspace bloquea la app tienes el mensaje listo para tu administrador.',
        media: {
            slides: [
                {
                    title: 'Crear reunión de Google Meet',
                    text: 'Igual que la de Teams: el evento sale con el enlace de Meet, se guarda con su id en el registro y se reprograma o cancela después. La app espera a que Google termine de crear la sala, así el enlace llega completo al WhatsApp o al correo.',
                    illustration: 'reunion-teams',
                },
                {
                    title: 'Si Google dice «Acceso bloqueado»',
                    text: 'Tu empresa usa Google Workspace y no deja usar apps sin revisarlas: copia el mensaje con el ID de cliente para tu administrador. Lo marca como de confianza una sola vez y vuelves a conectar.',
                    illustration: 'google-workspace-admin',
                },
                {
                    title: 'Sin conexiones a medias',
                    text: 'Si al conectar destildas un permiso en la pantalla de Google, la app te lo dice al volver. Y los errores de Google se explican: un permiso que falta, el límite del día, Meet apagado o un calendario que no puedes editar.',
                    illustration: 'google-workspace-admin',
                },
            ],
        },
        body: 'La encuentras en el editor de automatizaciones, en **Añadir acción → Apps conectadas → Google Calendar**. «Probar ahora» crea la reunión sin invitados, te muestra el enlace de Meet y la borra enseguida.',
        action: { label: 'Ver cómo funciona', href: '/aprende/integraciones/integraciones-google-microsoft' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.385-mas-usadas',
        version: '0.1.385',
        date: '2026-11-06',
        kind: 'improvement',
        title: '«Más usadas» en lugar de «Recientes»',
        summary:
            'Arriba del menú de Listas ahora ves las listas y tableros que más usas, con un orden que no se mueve mientras trabajas. Abrir un registro o entrar a los ajustes ya no la cambia, y si no la quieres la ocultas.',
        media: {
            slides: [
                {
                    title: 'Lo que de verdad usas',
                    text: 'Cuenta cada vez que entras a una lista o a un tablero. Lo que abres en dos días distintos entra a la sección; una visita suelta no.',
                    illustration: 'mas-usadas',
                },
                {
                    title: 'Un orden que no salta',
                    text: 'Abrir un registro un momento, cambiar de vista o entrar a los ajustes no cuenta. El orden se renueva al día siguiente, nunca mientras trabajas.',
                    illustration: 'mas-usadas',
                },
                {
                    title: 'Igual en el computador y el celular',
                    text: 'Se guarda en tu cuenta, por empresa. ¿No la quieres? «…» junto al título → «Ocultar esta sección». Se vuelve a mostrar en Ajustes → Cuenta → Apariencia.',
                    illustration: 'dia-favoritos',
                },
            ],
        },
        body: 'Los registros que abriste hace poco siguen en la búsqueda (**Ctrl K**), en **Recientes**. Para dejar algo siempre en el mismo lugar, ánclalo a **Favoritos**.',
        action: { label: 'Ver cómo funciona', href: '/aprende/mi-dia/mi-dia-favoritos' },
    },
    {
        key: 'v0.1.386-origen-formularios',
        version: '0.1.386',
        date: '2026-11-06',
        kind: 'feature',
        title: 'Formularios: de qué página y de qué formulario llegó cada registro',
        summary:
            'Cada registro puede guardar la página de tu sitio desde donde se envió, el nombre del formulario y valores fijos como una etiqueta, un estado o el responsable. Y una automatización puede correr sólo para una página.',
        media: {
            slides: [
                {
                    title: 'La página desde donde se envió',
                    text: 'Si el mismo formulario está en varias páginas de tu sitio, cada registro guarda la dirección exacta (sin la campaña ni el ancla). Funciona con el código de inserción, con un marco sin el script y con el enlace directo.',
                    illustration: 'form-origin',
                },
                {
                    title: 'El formulario y sus etiquetas',
                    text: 'Guarda el nombre del formulario en una columna y agrega valores fijos: «Etiquetas = Landing Navidad», «Estado = Nuevo» o el responsable. Si el formulario también pregunta ese campo, gana lo que respondió la persona.',
                    illustration: 'form-origin',
                },
                {
                    title: 'Una automatización por página',
                    text: 'En «Cuando se envía un formulario», escribe en «Sólo si la página contiene» una parte de la dirección, como «navidad». En los mensajes tienes {{formulario.pagina}} y {{formulario.nombre}}.',
                    illustration: 'form-automation',
                },
            ],
        },
        body: 'Lo encuentras en el constructor del formulario, en **Ajustes → Origen y etiquetas**. Los registros que ya tenías no se completan: sólo los que llegan desde que guardas.',
        action: { label: 'Ver cómo funciona', href: '/aprende/formularios/formularios-origen' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.387-cobrar-al-agendar',
        version: '0.1.387',
        date: '2026-11-07',
        kind: 'feature',
        title: 'La agenda de citas cobra al agendar',
        summary:
            'Tus clientes pagan la cita (o un anticipo) al reservar, con Mercado Pago, Wompi o PayPal de tu empresa. La cita se confirma sola cuando llega el pago y, si no paga a tiempo, el horario se libera.',
        media: {
            slides: [
                {
                    title: 'Pagar para confirmar',
                    text: 'La cita queda «Esperando el pago» con el horario apartado unos minutos. Paga por PSE, Nequi, tarjeta o PayPal y se confirma sola, con su correo y el evento para el calendario.',
                    illustration: 'citas-cobro',
                },
                {
                    title: 'Todo el precio o un anticipo',
                    text: 'Cobra el precio del servicio, un monto fijo o un porcentaje. Un servicio puede quedar «Sin cobro», como la valoración gratis.',
                    illustration: 'citas-cobro',
                },
                {
                    title: 'Si pagó por otro medio',
                    text: 'En la ficha de la cita toca «Marcar como pagada»: se confirma y el link deja de servir. Si el pago llega tarde, la cita vuelve a tomar el horario si sigue libre.',
                    illustration: 'citas-aprobacion',
                },
            ],
        },
        body: 'Lo encuentras en el constructor de la agenda, en **Ajustes → Cobrar al agendar**. Necesitas una cuenta de cobro del equipo conectada en **Ajustes → Integraciones**.',
        action: { label: 'Ver cómo funciona', href: '/aprende/agenda-citas/agenda-cobro' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.388-conversion-por-pagina',
        version: '0.1.388',
        date: '2026-11-09',
        kind: 'feature',
        title: 'Una etiqueta de conversión distinta por página, y duplicar formularios',
        summary:
            'Si el mismo formulario está en varias páginas de tu sitio, cada landing puede medir con su propia acción de Google Ads. Y con «Duplicar» haces una copia de un formulario en un clic.',
        media: {
            slides: [
                {
                    title: 'Mide cada landing por separado',
                    text: 'En «Medir conversiones», agrega una regla por página: si la página contiene «landing-navidad», se dispara la conversión «Navidad». En las demás páginas, la de siempre o ninguna.',
                    illustration: 'conversion-page-rules',
                },
                {
                    title: 'Prueba antes de publicar',
                    text: 'Pega la dirección de una página y la app te dice qué etiqueta se dispara ahí. Sirve igual para la agenda de citas.',
                    illustration: 'form-conversions',
                },
                {
                    title: 'Duplicar un formulario',
                    text: 'En la lista de formularios, toca Duplicar: la copia trae las preguntas, el diseño y los ajustes, nace sin publicar y tiene su propio enlace.',
                    illustration: 'form-duplicate',
                },
            ],
        },
        body: 'Las reglas están en el constructor del formulario, en **Ajustes → Medir conversiones** (en la agenda, en la sección **Medir conversiones**). El botón **Duplicar** está junto a **Editar** en **Configurar lista → Formularios**.',
        action: { label: 'Ver cómo funciona', href: '/aprende/formularios/formularios-medir-conversiones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.389-whatsapp-was',
        version: '0.1.389',
        date: '2026-11-09',
        kind: 'feature',
        title: 'WhatsApp con Whats: mensajes, archivos y lo que te escriben',
        summary:
            'Conecta tu número de Whats con una clave y elígelo de la lista. Mandas mensajes y archivos sin plantillas, lo que te escriben tus clientes llega a sus registros y ves si cada mensaje se entregó o se leyó.',
        media: {
            slides: [
                {
                    title: 'Conectar en dos minutos',
                    text: 'Pega la clave de API de tu panel de Whats y toca «Buscar mis cuentas»: tu número aparece con su estado. Los avisos se registran solos.',
                    illustration: 'wab-was-conectar',
                },
                {
                    title: 'Lo que te escriben, en el registro',
                    text: 'Cuando un cliente te escribe, la app lo encuentra por su teléfono (o lo crea) y deja su último mensaje. Puede disparar una automatización.',
                    illustration: 'wab-inbound',
                },
                {
                    title: 'Mensajes y archivos cuando quieras',
                    text: 'Desde la ficha con «Enviar WhatsApp» o con las acciones de una automatización: un texto o el PDF de una cuenta de cobro, y su estado (entregado, leído) llega solo.',
                    illustration: 'automation-whatsapp',
                },
            ],
        },
        body: 'Conéctalo en **Ajustes → Integraciones → WhatsApp (Whats)**. Si ya usabas **WhatsApp (WAS)**, la versión anterior, sigue funcionando: conecta la nueva y cambia la conexión en tus automatizaciones cuando quieras.',
        action: { label: 'Ver cómo funciona', href: '/aprende/integraciones/integraciones-mensajeria' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.390-renombrar-integraciones',
        version: '0.1.390',
        date: '2026-11-09',
        kind: 'improvement',
        title: 'Ponle nombre a cada app conectada',
        summary:
            'Con varias cuentas de la misma app («WhatsApp ventas», «WhatsApp soporte») ya sabes cuál es cuál: el nombre se ve en Integraciones y al elegirla en una automatización. Y los formularios ya no muestran la descripción interna de un campo como ayuda.',
        media: { illustration: 'wab-was-conectar' },
        body: 'Toca el **lápiz** junto al nombre en **Ajustes → Integraciones**. En un formulario, la ayuda de cada pregunta es sólo la que escribes; si quieres la descripción del campo, **Usar la descripción del campo** la copia.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.391-whatsapp-solo-lo-que-usas',
        version: '0.1.391',
        date: '2026-11-10',
        kind: 'improvement',
        title: 'WhatsApp recibe sólo lo que usas',
        summary:
            'La app ya no procesa avisos de WhatsApp que nada usa: los mensajes que te escriben llegan sólo si eliges la lista donde caen, y «entregado» y «leído», sólo si una lista muestra el estado del envío. Varios mensajes seguidos de un cliente quedan en una sola línea de la actividad.',
        media: { illustration: 'wab-inbound' },
        body: 'En **Configurar WhatsApp**, la tarjeta **Qué recibe la app** dice qué se está recibiendo y por qué. Se ajusta solo cuando eliges una lista o preparas columnas.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.392-automatizaciones-a-escala',
        version: '0.1.392',
        date: '2026-11-10',
        kind: 'improvement',
        title: 'Automatizaciones más rápidas, también en horas de mucho trabajo',
        summary:
            'Tus automatizaciones ya no esperan detrás del trabajo de otros: aunque alguien edite miles de registros de golpe, las tuyas corren en segundos. Y un webhook, correo o mensaje lento ya no frena al resto.',
        media: { illustration: 'auto-historial' },
        body: 'No tienes que cambiar nada. En **Historial** de cada automatización ves cuándo corrió y qué hizo cada paso.',
        action: { label: 'Ver cómo funcionan', href: '/aprende/automatizaciones' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.393-recordatorios-a-tiempo',
        version: '0.1.393',
        date: '2026-11-10',
        kind: 'fix',
        title: 'Los recordatorios de citas salen a tiempo, aunque haya muchas',
        summary:
            'Con muchas citas agendadas, el aviso de «mañana tienes una cita» podía salir tarde. Ahora sale a su hora siempre. Y los buzones de soporte, los SMS masivos y las suscripciones se revisan sin que el trabajo de otros los demore.',
        media: { illustration: 'citas-email' },
        body: 'No tienes que cambiar nada. Un buzón de soporte que no recibe correos en un rato se revisa cada 2 o 3 minutos; **Revisar ahora** lo lee al instante.',
        action: { label: 'Ver la agenda de citas', href: '/aprende/agenda-citas' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.394-widget-de-contacto',
        version: '0.1.394',
        date: '2026-11-10',
        kind: 'feature',
        title: 'Widget de contacto: WhatsApp, formularios y tu agenda en un botón',
        summary:
            'Pon en tu sitio un botón fijo que abre un panel tipo chat con tu WhatsApp, tus formularios y tu agenda. Puede pedir nombre y celular antes de abrir WhatsApp: el contacto queda en tu lista y el mensaje sale armado con sus datos.',
        media: {
            slides: [
                {
                    title: 'Un botón con todo',
                    text: 'WhatsApp, un formulario, tu agenda, llamar, correo o un enlace. Los formularios y la agenda se abren ahí mismo, sin salir de tu sitio.',
                    illustration: 'widget-contacto',
                },
                {
                    title: 'Sus datos antes de WhatsApp',
                    text: 'Con «Pedir sus datos antes de abrir WhatsApp», la persona deja su nombre y celular, queda como registro y WhatsApp se abre con el mensaje ya escrito.',
                    illustration: 'form-automation',
                },
                {
                    title: 'Pegas el código una vez',
                    text: 'Lo diseñas con la vista previa al lado, lo publicas y pegas el código en el pie de tu sitio. Si cambias algo, el sitio se actualiza solo.',
                    illustration: 'embed-popup',
                },
            ],
        },
        body: 'Arma el tuyo en **Ajustes → Widget de contacto**. También puedes empezar desde **Compartir → Insertar en tu sitio** de un formulario.',
        action: { label: 'Crear mi widget', href: '/settings?s=widgets' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.395-widget-asesores-horario-chat',
        version: '0.1.395',
        date: '2026-11-10',
        kind: 'feature',
        title: 'Widget de contacto: varias personas, horario de atención y formularios como un chat',
        summary:
            'El WhatsApp del widget puede repartir los contactos entre varias personas por turnos y asignarle el registro a quien le tocó. Fuera de tu horario el widget dice cuándo vuelves a atender, y los formularios que abre se responden como un chat.',
        media: {
            slides: [
                {
                    title: 'Varias personas atienden',
                    text: 'Agrega a cada persona con su número: los contactos se reparten por turnos o al azar, y el registro queda asignado a quien le tocó.',
                    illustration: 'widget-contacto',
                },
                {
                    title: 'Tu horario de atención',
                    text: 'En horario se ve «En línea»; fuera de horario, cuándo vuelves a atender y sólo los botones que elijas, como el formulario. Respeta los festivos de tu país.',
                    illustration: 'widget-horario',
                },
                {
                    title: 'Formularios como un chat',
                    text: 'Los formularios del widget se responden una pregunta a la vez, como una conversación. También puedes elegir «Como un chat» en cualquier formulario.',
                    illustration: 'form-conversational',
                },
            ],
        },
        body: 'En **Ajustes → Widget de contacto** edita tu widget: **Varias personas atienden** está en el botón de WhatsApp y el horario en la pestaña **Horario**.',
        action: { label: 'Editar mi widget', href: '/settings?s=widgets' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.396-widget-saludo-estadisticas',
        version: '0.1.396',
        date: '2026-11-10',
        kind: 'feature',
        title: 'Widget de contacto: un saludo por página, dónde aparece y sus estadísticas',
        summary:
            'Elige en qué páginas y dispositivos aparece tu widget, si aparece a los segundos o cuando la persona baja, y un saludo junto al botón distinto por página. Y mira cuántas veces se abre, qué botón tocan y cuántos te dejan sus datos.',
        media: {
            slides: [
                {
                    title: 'Un saludo que se adelanta',
                    text: '«¿Dudas con los planes?» junto al botón, a los segundos que elijas y con un texto distinto en cada página. Tocarlo abre el widget.',
                    illustration: 'widget-contacto',
                },
                {
                    title: 'Sólo donde hace falta',
                    text: 'Todas las páginas, sólo las que contienen ciertas palabras o todas menos algunas; en celular, en computador o en los dos; enseguida, a los segundos o al bajar.',
                    illustration: 'widget-horario',
                },
                {
                    title: 'Sus números',
                    text: 'Cuántas veces apareció, cuántas lo abrieron, los toques de cada botón y los contactos que llegaron por cada uno. Sin guardar nada de cada persona.',
                    illustration: 'form-stats',
                },
            ],
        },
        body: 'En **Ajustes → Widget de contacto** edita tu widget: **Dónde aparece** tiene las páginas y el saludo, y **Estadísticas** los números.',
        action: { label: 'Editar mi widget', href: '/settings?s=widgets' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.397-compartir-rediseno',
        version: '0.1.397',
        date: '2026-11-10',
        kind: 'improvement',
        title: 'Compartir un formulario o una agenda, más claro y más rápido',
        summary:
            'La ventana Compartir ahora va al grano: el enlace, los atajos para mandarlo y el código QR en una sola vista, e Insertar en tu sitio en tres pasos con la vista previa en un computador o en un celular.',
        media: {
            slides: [
                {
                    title: 'Enlace y QR juntos',
                    text: 'Copia el enlace, mándalo por WhatsApp o correo y descarga el código QR sin cambiar de pestaña.',
                    illustration: 'form-embed',
                },
                {
                    title: 'Insertar en tres pasos',
                    text: 'Elige cómo va en tu sitio, ajusta el botón y copia el código, que ahora se lee completo.',
                    illustration: 'embed-popup',
                },
                {
                    title: 'Mira cómo queda en un celular',
                    text: 'La vista previa funciona de verdad y la ves en un computador o en un celular, con la ventana y el panel como se abren en un teléfono.',
                    illustration: 'form-embed-side',
                },
            ],
        },
        body: 'En el constructor de un formulario o de una agenda, toca **Compartir**.',
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.398-widget-escribir',
        version: '0.1.398',
        date: '2026-11-10',
        kind: 'fix',
        title: 'Editar el widget de contacto sin perder lo que escribes',
        summary:
            'Al escribir el número de WhatsApp, el mensaje o el nombre de un botón del widget, el cursor se salía del campo con cada tecla. Ya no: escribes de corrido y la vista previa se actualiza igual.',
        media: { illustration: 'widget-contacto' },
        body: 'En **Ajustes → Widget de contacto** abre tu widget y completa sus botones.',
        action: { label: 'Editar mi widget', href: '/settings?s=widgets' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.399-webhook-registro',
        version: '0.1.399',
        date: '2026-11-10',
        kind: 'feature',
        title: 'El webhook entrante ahora crea o actualiza un registro',
        summary:
            'Cuando otro sistema le envía datos a una automatización, ahora puede crear un registro o encontrar uno que ya existe (por su id o por un campo sin repetidos, como el teléfono) y correr las acciones sobre él. Si cambia un campo, las demás automatizaciones corren en cadena.',
        media: {
            slides: [
                {
                    title: 'Qué hacer con el registro',
                    text: 'Nada, crear uno nuevo, actualizar uno existente o actualizar o crear. Si no lo encuentra, la corrida queda cancelada con el motivo y no se crea nada.',
                    illustration: 'auto-webhook-entrante',
                },
                {
                    title: 'Busca por el id o un campo sin repetidos',
                    text: 'Por el id del registro (único en toda la app) o por un teléfono, un correo o un código marcado «Sin repetidos». El teléfono se reconoce con o sin indicativo.',
                    illustration: 'auto-webhook-entrante',
                },
                {
                    title: 'Pruébalo antes de usarlo',
                    text: '«Escuchar datos de prueba» te dice qué registro encontraría con el último dato que llegó, y puedes pedir un secreto para que nadie más lo use.',
                    illustration: 'auto-webhook-entrante',
                },
            ],
        },
        body: 'En una automatización con el disparador **Webhook entrante**, elige **Qué hacer con el registro**. Las condiciones del «Si / sino» también pueden leer los datos que llegan.',
        action: { label: 'Ver mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.400-whats-reemplazar',
        version: '0.1.400',
        date: '2026-11-10',
        kind: 'feature',
        title: 'Pasa tus automatizaciones a WhatsApp (Whats) en un clic',
        summary:
            'La integración nueva se llama **WhatsApp (Whats)**; la anterior, **WhatsApp (WAS)**, sigue funcionando. Con **Reemplazar en automatizaciones** pasas de una vez todas las acciones a la conexión nueva, también las llamadas directas a la API de WAS.',
        media: {
            slides: [
                {
                    title: 'Whats es la nueva, WAS la anterior',
                    text: 'Los nombres quedaron claros en Integraciones, en el editor y en la ayuda. Tus conexiones de WAS siguen enviando como siempre.',
                    illustration: 'wab-was-conectar',
                },
                {
                    title: 'Todas a la vez, sin abrir cada una',
                    text: 'En la fila de la conexión nueva toca «Reemplazar en automatizaciones», marca qué pasar y listo: cada acción conserva su número, su mensaje y su condición, también dentro de los «Si / sino».',
                    illustration: 'integ-connect-once',
                },
                {
                    title: 'Cambiar una sola acción también es fácil',
                    text: 'En el editor, al elegir otra acción en «Tipo de acción», el número y el mensaje se quedan donde estaban. Y cada automatización guarda la versión anterior en su historial.',
                    illustration: 'automation-whatsapp',
                },
            ],
        },
        body: 'En **Ajustes → Integraciones**, en la fila de **WhatsApp (Whats)**, toca **Reemplazar en automatizaciones**.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.401-whats-acciones',
        version: '0.1.401',
        date: '2026-11-11',
        kind: 'feature',
        title: 'WhatsApp (Whats) ahora hace mucho más que enviar mensajes',
        summary:
            'Tus automatizaciones ahora crean o actualizan el contacto en Whats, le ponen etiquetas, lo suman a un grupo, le dejan notas, activan un flujo, lo inscriben en un goteo y responden su conversación. También envían una ubicación o una tarjeta de contacto.',
        media: {
            slides: [
                {
                    title: 'El contacto se encuentra por su teléfono',
                    text: 'Cada acción busca el contacto con el teléfono del registro y, si todavía no está en Whats, lo crea con su nombre. Nada de copiar ids.',
                    illustration: 'wab-was-conectar',
                },
                {
                    title: 'Eliges de tu cuenta',
                    text: 'Las etiquetas, los grupos, los flujos y los goteos aparecen para elegirlos con un toque. Las etiquetas que no existan se crean solas.',
                    illustration: 'automation-whatsapp',
                },
                {
                    title: 'Pruébalo antes de guardarlo',
                    text: '«Ver qué haría» te muestra lo que va a pasar con un registro real, sin tocar Whats. Si a tu clave le falta un permiso, el editor te lo dice.',
                    illustration: 'automation-whatsapp',
                },
            ],
        },
        body: 'En una automatización, toca **Añadir acción** y busca las de **WhatsApp (Whats)**: «Poner etiquetas en Whats», «Activar un flujo de Whats», «Responder en la conversación de Whats» y más.',
        action: { label: 'Ver mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.402-whats-disparadores',
        version: '0.1.402',
        date: '2026-11-11',
        kind: 'feature',
        title: 'Lo que pasa en WhatsApp (Whats) ya dispara tus automatizaciones',
        summary:
            'Con **Cuando pasa algo en Whats**, tus automatizaciones corren cuando un mensaje falla o se lee, llega un contacto nuevo, se asigna una conversación, califican la atención o envían un formulario. La app encuentra el registro por el teléfono.',
        media: {
            slides: [
                {
                    title: 'Elige qué evento escuchar',
                    text: 'En «Cuando…» toca «Cuando pasa algo en Whats» y elige el evento: un mensaje que falló, un contacto nuevo, una conversación asignada, una calificación…',
                    illustration: 'automation-whatsapp',
                },
                {
                    title: 'El registro se encuentra por el teléfono',
                    text: 'Con o sin indicativo. Si no está, puedes crearlo con el nombre, el teléfono y el correo del contacto, o no hacer nada y ver el motivo en el historial.',
                    illustration: 'wab-was-conectar',
                },
                {
                    title: 'Los datos del aviso, en tus acciones',
                    text: 'Usa {{whatsapp.motivo}}, {{whatsapp.calificacion}}, {{whatsapp.enlace}} o cualquier dato del aviso con {{payload.…}}. Y Whats manda sólo los avisos que usas.',
                    illustration: 'integ-connect-once',
                },
            ],
        },
        body: 'En una automatización, en **Cuando…**, elige **Cuando pasa algo en Whats** (en la sección WhatsApp) y luego el evento.',
        action: { label: 'Ver mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.403-whats-permisos',
        version: '0.1.403',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'Al conectar Whats ves qué permisos necesita tu clave',
        summary:
            'La ventana de conexión de WhatsApp (Whats) lista los permisos de la clave por lo que habilitan: contactos, etiquetas, grupos, flujos y goteos, bandeja y bajas. Al tocar «Buscar mis cuentas» marca cuáles tiene tu clave y cuáles le faltan.',
        media: { illustration: 'wab-was-conectar' },
        body: 'En **Ajustes → Integraciones**, abre **WhatsApp (Whats)**: la lista está en **Permisos de la clave**. Con **Copiar los que faltan** te llevas los nombres para marcarlos en tu panel de Whats y después tocas **Actualizar clave**.',
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.404-seguridad',
        version: '0.1.404',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'Revisión de seguridad a fondo',
        summary:
            'Se revisó toda la app y se reforzaron los permisos por lista, los archivos, las conexiones de las automatizaciones y las sesiones. Si una automatización usa una conexión contra un servidor distinto al de esa conexión, ahora se detiene y te dice por qué.',
        media: { illustration: 'cobro-candados' },
        body: 'Qué puede cambiar para ti: la clave de una conexión sólo se envía al servidor de **esa** conexión; al cambiar el servidor de una API personalizada hay que escribir la clave de nuevo; y los campos ocultos para un rol ya no se pueden escribir desde ese rol. Si una automatización deja de correr, abre **Ajustes → Problemas**: ahí está el motivo.',
        action: { label: 'Ver Problemas', href: '/settings?s=problemas' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.405-rendimiento',
        version: '0.1.405',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'La app abre más rápido y aguanta más',
        summary:
            'La pantalla de entrada y las listas cargan con menos peso, crear registros es más rápido en empresas grandes y, si una página falla, el menú sigue en pie con un botón para recargar.',
        media: { illustration: 'celular-pestanas' },
        body: 'También: una pestaña que no estás mirando ya no recarga en segundo plano (se pone al día al volver), y las listas públicas se sirven desde una copia de hasta 30 segundos para aguantar muchas visitas.',
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.406-editores-ordenados',
        version: '0.1.406',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'Los editores de formularios y agendas, más ordenados',
        summary:
            'Arriba del editor eliges qué hacer: Contenido, Diseño, Lógica o Ajustes. Cada panel dice qué es, el diseño ocupa toda la pantalla y los ajustes son una página con un menú por grupos. La configuración de la lista también tiene su menú a la izquierda.',
        media: {
            slides: [
                {
                    title: 'Qué hacer, arriba',
                    text: 'Contenido para las partes y las preguntas, Diseño para cómo se ve, Lógica para los saltos y el puntaje y Ajustes para lo que no se ve. En el celular, en la barra de abajo.',
                    illustration: 'form-click-edit',
                },
                {
                    title: 'El diseño, a lo ancho',
                    text: 'La vista previa ocupa el centro y a la derecha eliges entre las plantillas o personalizar colores, fuentes, fondo y botón.',
                    illustration: 'form-design',
                },
                {
                    title: 'La agenda, igual',
                    text: 'Las mismas tres partes en el editor de la agenda: Contenido, Diseño y Ajustes, con un menú por grupos.',
                    illustration: 'agenda-click-edit',
                },
                {
                    title: 'La configuración de la lista',
                    text: 'Las secciones ya no se deslizan de costado: un menú a la izquierda las agrupa en La lista, Quién la ve, Recibir registros y Procesos. En el celular, una lista para tocar.',
                    illustration: 'lc-ajustes',
                },
            ],
        },
        body: 'Abre un formulario en **Configurar lista → Formularios → Editar**: arriba están **Contenido**, **Diseño**, **Lógica** y **Ajustes**. Toca cualquier parte en la vista previa para editarla; su panel aparece a la derecha.',
        action: { label: 'Ver mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.407-arrastrar-y-fondo',
        version: '0.1.407',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'Arrastra las preguntas y trabaja sobre el fondo que quieras',
        summary:
            'En la vista previa del formulario, cada pregunta se mueve con su asa «Mover» y su ancho se cambia arrastrando el borde. La columna Estructura ahora va en bloques de colores, la tarjeta tiene su color en su panel y puedes poner un fondo sólo para el editor.',
        media: {
            slides: [
                {
                    title: 'Mover y cambiar el ancho',
                    text: 'Pasa el mouse por una pregunta: «Mover» la lleva a otro lugar y el borde derecho la deja a un tercio, la mitad o dos tercios. Ctrl+Z lo deshace.',
                    illustration: 'form-click-edit',
                },
                {
                    title: 'La estructura, en bloques',
                    text: 'Encabezado, Preguntas, Al enviar y Marco y fondo, cada uno con su color y un dibujito de en qué parte de la página está. Lo oculto queda al pie, listo para volver.',
                    illustration: 'form-builder',
                },
                {
                    title: 'Un fondo para editar',
                    text: '¿El formulario va sin fondo y con letras blancas en un sitio oscuro? Pon un fondo oscuro sólo para el editor (Diseño → Fondo) y decide si también se publica.',
                    illustration: 'form-embed-bare',
                },
            ],
        },
        body: 'También: el color de la tarjeta está en su propio panel, y el texto de ejemplo de una pregunta que dejas vacío queda vacío (antes el correo mostraba «nombre@ejemplo.com» aunque lo borraras).',
        action: { label: 'Ver mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.408-editor-del-widget',
        version: '0.1.408',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'El editor del widget de contacto, renovado',
        summary:
            'El widget de tu sitio se arma ahora a pantalla completa, como los formularios y la agenda: las secciones a la izquierda con cómo está cada una, lo que editas al centro y la vista previa grande a la derecha.',
        media: {
            slides: [
                {
                    title: 'Cada sección dice cómo está',
                    text: 'Botones, Apariencia, Horario, Dónde aparece, Saludo e Instalar: en el menú ves de un vistazo qué botones tiene, de qué lado va o si saluda, y un punto rojo donde falta algo.',
                    illustration: 'widget-contacto',
                },
                {
                    title: 'Elige viendo',
                    text: 'El panel tipo chat o los botones apilados, el lado de la pantalla y el color se eligen con un dibujo de cómo queda. La vista previa es el widget de verdad, también en el celular.',
                    illustration: 'widget-horario',
                },
                {
                    title: 'Instalar en tres pasos',
                    text: 'En Instalar lo publicas, copias el código y eliges en qué sitios puede aparecer. Si algo falta, tócalo y te lleva a arreglarlo.',
                    illustration: 'embed-popup',
                },
            ],
        },
        body: 'Ve a **Ajustes → Widget de contacto** y abre uno. Guarda con **Guardar** o Ctrl+S; las **Estadísticas** están arriba, junto a **Editar**.',
        action: { label: 'Ver mis widgets', href: '/settings?s=widgets' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.409-widget-liviano',
        version: '0.1.409',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'El widget de contacto, más liviano para tu sitio',
        summary:
            'El widget que pegas en tu sitio pesa menos y carga menos cosas: el logo se pide recién cuando alguien lo abre, y lo demás queda guardado en el navegador mientras la persona recorre tus páginas.',
        media: {
            slides: [
                {
                    title: 'Lo justo en cada página',
                    text: 'El script se achicó a la mitad y la página del widget se guarda unos minutos en el navegador: al pasar de una página a otra de tu sitio casi no se vuelve a pedir nada.',
                    illustration: 'widget-contacto',
                },
                {
                    title: 'Estadísticas por visita',
                    text: 'En Estadísticas, «Visitas» cuenta una por cada persona que entra a tu sitio, aunque recorra varias páginas. Antes se contaba una por cada página que abría.',
                    illustration: 'form-stats',
                },
            ],
        },
        body: 'Si copiaste el código del widget, de un formulario o de la agenda hace tiempo, cópialo de nuevo desde **Instalar** o **Compartir → Insertar en tu sitio**: el código nuevo puede salir por una dirección más rápida.',
        action: { label: 'Ver mis widgets', href: '/settings?s=widgets' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.410-compartir-lista',
        version: '0.1.410',
        date: '2026-11-11',
        kind: 'improvement',
        title: 'Compartir una lista, más claro',
        summary:
            'La ventana «Compartir» de cada lista tiene dos pestañas: Personas, con un solo buscador para sumar a alguien de tu empresa, a un equipo o a alguien de afuera por su correo, y Enlace público, para publicarla con un interruptor.',
        media: {
            slides: [
                {
                    title: 'Un buscador para todo',
                    text: 'Escribe un nombre, un equipo o un correo y tócalo. A la derecha eliges con qué nivel entra. Si escribes el correo de alguien de afuera, lo invitas en el mismo paso.',
                    illustration: 'comp-guest',
                },
                {
                    title: 'Quién tiene acceso, de un vistazo',
                    text: 'En una sola lista ves a todos los de la empresa (según su rol), los equipos, las personas y los de afuera, cada uno con su nivel para cambiarlo o quitarlo.',
                    illustration: 'equipo-precedence',
                },
                {
                    title: 'El enlace público en su pestaña',
                    text: 'Enciende la página pública, copia o abre el enlace, elige qué columnas se ven y hasta cuándo funciona.',
                    illustration: 'comp-public-list',
                },
            ],
        },
        body: 'Abre una lista y toca **Compartir**, arriba a la derecha.',
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.411-automatizaciones-carpetas',
        version: '0.1.411',
        date: '2026-11-11',
        kind: 'feature',
        title: 'Tus automatizaciones, ordenadas en carpetas',
        summary:
            'La pantalla de automatizaciones de cada lista se rediseñó: una fila por automatización con lo que hace en una línea y cuándo corrió, un buscador, filtros por estado y carpetas para ordenarlas.',
        media: {
            illustration: 'auto-flujo',
            demo: 'auto-carpetas',
        },
        body: [
            'Abre una lista y toca **Automatizaciones**.',
            '',
            '- **Nueva carpeta** para crear «Cobros», «Avisos al equipo», «WhatsApp»…',
            '- Muévelas arrastrándolas, con su menú **«…» → Mover a carpeta**, o marca varias y muévelas juntas.',
            '- Busca por nombre o por lo que hacen, filtra las **Pausadas** o las **Con fallas** y agrupa por disparador si prefieres.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.412-tienda',
        version: '0.1.412',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Vende los productos de una lista con tu tienda',
        summary:
            'Cualquier lista con productos puede tener su tienda: tus clientes ven el catálogo, arman el carrito y te hacen el pedido. Te pagan por WhatsApp, transferencia o contra entrega, y cada compra llega como un pedido con sus productos y el cliente.',
        media: {
            slides: [
                {
                    title: 'Tu lista, como una vitrina',
                    text: 'Cada registro es un producto, con su foto, su precio y su categoría. Lo que cambias en la lista se ve en la tienda.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Cada compra, un pedido',
                    text: 'El pedido llega a la lista de Pedidos con sus productos y el cliente, y el stock se descuenta solo. Te avisa la campana.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Pagado o cancelado, en un toque',
                    text: 'Cuando te pagan, abre el pedido y toca «Marcar como pagado». Si lo cancelas, el stock vuelve a cada producto.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            'Abre la lista de tus productos y ve a **Configurar lista → Tienda**.',
            '',
            '- **Crear la tienda** arma las listas de Pedidos, Líneas de pedido y Clientes, y un tablero de ventas.',
            '- Elige qué campo es el precio, la foto y el stock, cómo te pagan y cómo entregas.',
            '- Completa quién vende y las políticas, publícala y comparte el enlace, el código para tu sitio o el QR.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.413-tienda-pago-en-linea',
        version: '0.1.413',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Tu tienda ya cobra en línea',
        summary:
            'Activa el pago en línea y tus clientes pagan con tarjeta, PSE, Nequi o PayPal al hacer el pedido, con la cuenta de Mercado Pago, Wompi o PayPal de tu empresa. El pedido queda pagado solo.',
        media: {
            slides: [
                {
                    title: 'Pedido y pago, en un solo paso',
                    text: 'Al hacer el pedido, tu cliente va directo a pagar. Cuando paga, el pedido queda «Pagado» y te llega el aviso.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'El stock queda apartado',
                    text: 'Mientras paga, los productos quedan reservados el tiempo que elijas. Si no paga a tiempo, el pedido se cancela solo y el stock vuelve.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda**) y ve a **Pago y entrega**.',
            '',
            '- Activa **Pago en línea** y elige la cuenta de cobro del equipo. Si no tienes ninguna, conéctala en **Ajustes → Integraciones**.',
            '- Elige cuánto tiempo tiene tu cliente para pagar (30 minutos, por defecto).',
            '- Si el pago llega tarde y todavía hay stock, el pedido se reactiva solo; si no, te avisamos para que lo resuelvas.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.414-tienda-variantes',
        version: '0.1.414',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Productos con tallas, colores y más opciones',
        summary:
            'Tu tienda ya vende productos con variantes: tu cliente elige talla y color, y cada combinación tiene su propio precio, stock, referencia y foto.',
        media: {
            slides: [
                {
                    title: 'Cada combinación, una subtarea',
                    text: 'La «Camiseta» queda en tu lista y cada variante («M / Rojo») es una subtarea suya, con su precio y su stock.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Tu cliente elige y compra',
                    text: 'En la tienda elige la talla y el color; lo agotado se ve tachado y el stock se descuenta de la variante que compró.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda**) y ve a **Catálogo → Variantes**.',
            '',
            '- Activa **Productos con variantes** y elige los campos de la variante, como «Talla» y «Color».',
            '- Toca **Crear variantes de un producto**: marca las tallas y los colores y se crean todas las combinaciones de una vez.',
            '- Lo que una variante deja vacío lo toma del producto: el precio y la foto, por ejemplo.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.415-tienda-cupones-zonas',
        version: '0.1.415',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Cupones de descuento y envíos por zona en tu tienda',
        summary:
            'Crea cupones (un porcentaje, un monto fijo o el envío gratis) y cobra el envío según a dónde se manda. Tu cliente ve cuánto le falta para el envío gratis.',
        media: {
            slides: [
                {
                    title: 'Cupones que se cuentan solos',
                    text: 'Cada cupón tiene su código, sus fechas, cuántas veces se puede usar y a qué productos aplica. Si cancelas un pedido, el uso vuelve.',
                    illustration: 'tienda-pedido',
                },
                {
                    title: 'El envío según la zona',
                    text: 'Tu ciudad, el área metropolitana o el resto del país: cada zona con su costo y, si quieres, envío gratis desde un monto.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda**).',
            '',
            '- En **Cupones**, toca **Nuevo cupón**: elige el código, qué da y, si quieres, la compra mínima, las fechas, los usos y los productos o categorías.',
            '- Comparte la tienda con el cupón ya puesto: agrega «?cupon=CODIGO» al final del enlace.',
            '- En **Pago y entrega**, agrega **zonas de envío** con su costo y el monto desde el que el envío es gratis.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.416-tienda-digital-servicios',
        version: '0.1.416',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Vende archivos para descargar y servicios con cita',
        summary:
            'Tu tienda ya vende productos digitales (se descargan al pagar), servicios que se agendan en tu agenda y productos gratis. Tus clientes ven sus pedidos y descargas con su correo.',
        media: {
            slides: [
                {
                    title: 'Se paga y se descarga',
                    text: 'Un curso, una guía o una plantilla: sin envío, y al pagar el enlace de descarga llega por correo. Tú decides cuántos días y cuántas veces.',
                    illustration: 'tienda-pedido',
                },
                {
                    title: 'Servicios con cita',
                    text: 'Una asesoría o una clase lleva a tu agenda con el servicio ya elegido: tu cliente sólo escoge el día y la hora.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda**) y ve a **Productos → Tipos de producto**.',
            '',
            '- Crea la columna **Tipo** (Físico, Digital o Servicio) y la de **archivos para descargar**.',
            '- Elige cuántos días y cuántas veces se puede bajar cada archivo.',
            '- Elige la **agenda** de los servicios y a qué servicio va cada producto.',
            '- En la tienda, **Mis pedidos** le manda a tu cliente un enlace con sus pedidos y sus descargas.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.417-tienda-suscripciones',
        version: '0.1.417',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Vende suscripciones desde tu tienda',
        summary:
            'Una caja mensual, una membresía o una mensualidad: tu cliente toca «Suscribirme», autoriza su tarjeta una vez y los cobros se hacen solos.',
        media: {
            slides: [
                {
                    title: 'Suscribirme',
                    text: 'Cada producto de suscripción dice cuánto y cada cuánto se cobra, y si tiene días gratis. No va al carrito: se contrata solo.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Se paga solo',
                    text: 'Se cobra con el plan de Mercado Pago o PayPal de tu empresa. El pedido queda pagado cuando tu cliente autoriza la tarjeta y los cobros siguientes los ves en la suscripción.',
                    illustration: 'cobro-suscripcion',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda**) y ve a **Productos → Tipos de producto**.',
            '',
            '- En la columna **Tipo**, marca tus productos como **Suscripción**.',
            '- Cada uno usa el plan de suscripción que se llame igual; si no, elige el plan en la lista.',
            '- Si mandas algo cada mes, activa **Pedir la dirección**.',
            '- Los planes se crean en **Ajustes → Integraciones → Cobros** de tu cuenta de Mercado Pago o PayPal.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.418-tienda-medir',
        version: '0.1.418',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Estadísticas de tu tienda y conversiones para tus anuncios',
        summary:
            'Mira cuántos visitan tu tienda, qué productos abren y compran, cuánto vendes y de dónde llegan los que compran. Google Ads, Meta y Tag Manager ven cada compra.',
        media: {
            slides: [
                {
                    title: 'De la visita al pago',
                    text: 'Visitas, pedidos, ventas y conversión, día por día. Cuántos abren un producto, lo agregan, empiezan la compra y pagan, y los productos que más venden.',
                    illustration: 'tienda-medir',
                },
                {
                    title: 'Cada compra, en tus anuncios',
                    text: 'Insertada en tu sitio, la tienda le avisa cada paso a Google Tag Manager, a tu etiqueta de Google Ads y al píxel de Meta, con el número del pedido para no contarla dos veces.',
                    illustration: 'form-conversions',
                },
                {
                    title: 'De dónde llegó cada pedido',
                    text: 'La campaña y el anuncio quedan en el pedido: en su ficha y en las columnas Llegó desde y Campaña de tu lista de Pedidos.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda → Editar**).',
            '',
            '- Arriba, toca **Estadísticas** para ver los últimos 7, 30 o 90 días.',
            '- En **Medir conversiones** pega tu etiqueta de compra de Google Ads o activa el píxel de Meta. Con Tag Manager no tienes que configurar nada.',
            '- Si tu anuncio lleva directo al enlace de la tienda, activa **Cargar mis etiquetas en el enlace directo**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.419-tienda-en-tu-sitio',
        version: '0.1.419',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Vende desde tu sitio web: la tienda en una ventana, un panel o un botón «Comprar»',
        summary:
            'Pon tu tienda en tu página web como mejor te quede: dentro de la página, en una ventana o un panel al tocar un botón, o con un botón «Comprar» al lado de cada producto. También en tu widget de contacto.',
        media: {
            slides: [
                {
                    title: 'Como mejor te quede',
                    text: 'Dentro de tu página, en una ventana al centro, en un panel desde un costado o a pantalla completa. La vista previa te la muestra funcionando antes de copiar el código.',
                    illustration: 'form-embed-side',
                },
                {
                    title: 'Un botón «Comprar» por producto',
                    text: 'Al lado de la foto o el precio de un producto en tu sitio: abre la tienda directo en ese producto, lista para agregarlo al carrito.',
                    illustration: 'embed-popup',
                },
                {
                    title: 'En tu widget de contacto',
                    text: 'Súmale el botón Ver la tienda: tus visitantes compran sin salir del panel del widget.',
                    illustration: 'widget-contacto',
                },
            ],
        },
        body: [
            'Abre tu tienda (**Configurar lista → Tienda → Editar**) y toca **Compartir**.',
            '',
            '- En **Enlace y QR** copias el enlace, lo mandas por WhatsApp o descargas el QR.',
            '- En **Insertar en tu sitio** eliges cómo va en tu página y copias el código.',
            '- Debajo, **Botón «Comprar» de un producto** arma el botón de un producto en particular.',
            '- En tu widget de contacto, agrega el botón **Ver la tienda**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.420-descripcion-y-tienda',
        version: '0.1.420',
        date: '2026-11-12',
        kind: 'improvement',
        title: 'La descripción se guarda con «Guardar cambios» y sirve como descripción del producto',
        summary:
            'Escribir en la Descripción de un registro ahora activa «Guardar cambios». En tu tienda, esa descripción con formato puede ser la del producto, y lo digital y los servicios ya no piden configurar envíos.',
        media: {
            slides: [
                {
                    title: 'Se guarda con el botón',
                    text: 'Lo que escribes en la Descripción activa «Guardar cambios» y se guarda junto con los campos. Si sales sin guardar, te avisa.',
                    illustration: 'ficha-descripcion',
                },
                {
                    title: 'La descripción del producto, con formato',
                    text: 'En la tienda, elige «La descripción del registro (con formato)» como descripción del producto: se ve con sus títulos, listas, tablas e imágenes.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            '- En la ficha de un registro, escribe en la **Descripción** y toca **Guardar cambios**.',
            '- En tu tienda (**Configurar lista → Tienda → Editar → Productos**), en **Descripción** elige **La descripción del registro (con formato)**.',
            '- Si vendes sólo productos digitales, servicios o suscripciones, la tienda se publica sin formas de entrega.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.421-agregar-al-carrito',
        version: '0.1.421',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Tú eliges qué pasa al agregar al carrito, y enlaces que llevan directo al pago',
        summary:
            'Al agregar un producto, tu tienda puede abrir el carrito al costado, mostrar un aviso, ir a la página del carrito o ir directo al pago. Y el botón «Comprar» de tu sitio puede dejar el producto en el carrito y llevar al pago.',
        media: {
            slides: [
                {
                    title: 'Qué pasa al agregar',
                    text: 'En Apariencia → Al agregar al carrito: el carrito al costado con lo agregado marcado, un aviso, la página del carrito o directo al pago. En la ficha se elige cuántos y está «Comprar ahora».',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Un enlace que ya trae el producto',
                    text: 'El botón «Comprar» de un producto puede agregarlo y llevar directo al pago (o al carrito), con la cantidad y la talla o el color que elijas. Sirve para tu sitio, un anuncio o un correo.',
                    illustration: 'form-embed-side',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y ve a **Apariencia → Al agregar al carrito**.',
            '- Para un enlace que deje el producto en el carrito, toca **Compartir → Insertar en tu sitio → Botón «Comprar» de un producto** y en **Al hacer clic** elige **Lo agrega y lleva directo al pago**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.422-estilo-tienda',
        version: '0.1.422',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Tu tienda con tu estilo: plantillas, modo oscuro, letra, portada con foto y más',
        summary:
            'La tienda tiene una sección nueva, Estilo: elige una plantilla y cambia los colores, el modo claro u oscuro, la letra, el encabezado, la portada con una foto y cómo se ven las tarjetas y los botones.',
        media: {
            slides: [
                {
                    title: 'Seis plantillas para empezar',
                    text: 'Clásica, Minimalista, Boutique, Moderna, Mercado y Noche. Tus productos, textos y fotos se conservan.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Claro, oscuro o automático',
                    text: 'Con «Automático», la tienda se ve clara u oscura según el celular de cada persona. En la vista previa puedes ver las dos.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Encabezado, portada y tarjetas',
                    text: 'El encabezado de tu color o con el logo al centro, una portada a lo ancho con tu foto, y tarjetas con borde, sombra o planas.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y ve a **Estilo**.',
            '- El título y la descripción de la tienda ahora están en **Estilo → Portada**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.423-tienda-dominio-google',
        version: '0.1.423',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Tu tienda en tu propio dominio, lista para aparecer en Google',
        summary:
            'Pon tu tienda en tu dominio (por ejemplo tienda.tuempresa.com): cada producto tiene su propia dirección, la tienda trae lo que Google necesita para mostrarla y los enlaces de los pedidos salen por tu dominio.',
        media: {
            slides: [
                {
                    title: 'Tu dominio, en tres pasos',
                    text: 'Escribe el dominio, crea el registro TXT para probar que es tuyo y apúntalo con un CNAME. La app te dice cuándo ya responde.',
                    illustration: 'portal-domain',
                },
                {
                    title: 'Lista para Google',
                    text: 'Una dirección por producto con su nombre, el precio y si hay stock para Google, mapa del sitio y la vista al compartir en WhatsApp. Eliges el título y la descripción que muestra Google.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y ve a **Dominio y Google**. El dominio lo configura un administrador de la empresa.',
            '- Sólo la tienda en tu propio dominio aparece en Google: la dirección de la plataforma nunca se muestra en buscadores.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.424-tienda-ficha-producto',
        version: '0.1.424',
        date: '2026-11-12',
        kind: 'improvement',
        title: 'La ficha del producto, con cinco diseños y descripción corta',
        summary:
            'Elige cómo se ve un producto al abrirlo (clásica, descripción abajo, foto arriba, compacta o pantalla completa) y agrega una descripción corta que sale en la tarjeta y junto al botón de comprar. En el celular, el precio y el botón quedan fijos abajo.',
        media: {
            slides: [
                {
                    title: 'Cinco diseños para la ficha',
                    text: 'En Estilo → Ficha del producto eliges el diseño, la forma de la foto y si se ve cómo se entrega. La vista previa abre un producto para que lo veas.',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Una descripción corta',
                    text: 'Una o dos frases que salen en la tarjeta y arriba en la ficha. La descripción completa va más abajo.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y ve a **Estilo → Ficha del producto**.',
            '- Para la descripción corta, elige la columna en **Productos → Descripción corta**.',
            '- También se arregló la casilla de los términos al finalizar la compra, que no se leía bien.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.425-tienda-estilos-pago',
        version: '0.1.425',
        date: '2026-11-12',
        kind: 'improvement',
        title: 'Cuatro diseños para la página de pago de tu tienda',
        summary:
            'Elige cómo se ve la página donde tu cliente paga: clásica, en dos columnas con el pedido y sus fotos aparte, por pasos o en una sola columna. También puedes poner los nombres de los campos adentro, mostrar «Compra segura» y elegir el color del resumen.',
        media: {
            slides: [
                {
                    title: 'Un pago limpio, en dos columnas',
                    text: 'El formulario a la izquierda y el pedido con las fotos de los productos a la derecha. En el celular, el pedido queda arriba en una barra con el total.',
                    illustration: 'tienda-pedido',
                },
                {
                    title: 'De a un paso',
                    text: '«Por pasos» pide primero los datos, después la entrega y al final el pago. Lo ya llenado queda arriba con «Cambiar» para corregirlo.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y ve a **Estilo → Pago**.',
            '- Toca **Ver el pago en la vista previa** para recorrerlo sin hacer ningún pedido.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.426-campo-imagen-miniaturas',
        version: '0.1.426',
        date: '2026-11-12',
        kind: 'feature',
        title: 'Campo «Imagen» y miniaturas de tus archivos',
        summary:
            'Las imágenes que subes a una lista ahora se ven como miniatura en la tabla, la ficha y las tarjetas, en vez del nombre del archivo. Y hay un campo nuevo, «Imagen», para fotos y logos: sólo acepta imágenes.',
        media: {
            slides: [
                {
                    title: 'Ves la foto, no el nombre',
                    text: 'En la tabla, cada imagen sale como una miniatura; tócala para verla en grande. Los PDF y demás archivos se siguen viendo con su nombre.',
                    illustration: 'ficha-archivos',
                },
                {
                    title: 'Un campo sólo para imágenes',
                    text: 'Crea un campo «Imagen» para la foto de un producto o el logo de un cliente: sólo acepta PNG, JPG, GIF, WebP o AVIF, y en la ficha las muestra en una cuadrícula.',
                    illustration: 'lc-agregar-campo',
                },
            ],
        },
        body: [
            '- Agrega una columna con el **+** de la tabla y elige **Imagen**.',
            '- En un campo **Archivo** que ya tienes, marca **Sólo imágenes** en sus ajustes para convertirlo en un campo Imagen.',
            '- Las miniaturas se cargan livianas: la imagen original sólo se descarga cuando la abres.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.427-imagenes-protegidas',
        version: '0.1.427',
        date: '2026-11-13',
        kind: 'improvement',
        title: 'Tus imágenes sólo se ven donde las pusiste',
        summary:
            'Las imágenes de tus listas ya no se pueden copiar como enlace para mostrarlas en otra página: sólo se ven dentro de la app, con tu sesión. Y las imágenes de la ficha diseñada y de los tableros vuelven a verse.',
        media: { illustration: 'ficha-archivos' },
        body: [
            '- Lo que está en tus listas lo ve sólo quien entra a la app. Si alguien copia la dirección de una foto y la abre en otro navegador, no carga.',
            '- Lo que publicas (la tienda, un formulario, la agenda, una lista pública) se sigue viendo en su página, también cuando la insertas en tu sitio web. Lo que no se puede es usar una de esas fotos suelta en otra página.',
            '- Las imágenes de los correos se ven en cualquier programa de correo. Para un correo, la imagen tiene que pesar menos de 3 MB.',
            '- Si subiste imágenes a una ficha diseñada o a un tablero y no se veían, ahora sí.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.428-tienda-tocar-para-editar-fotos',
        version: '0.1.428',
        date: '2026-11-13',
        kind: 'feature',
        title: 'Toca tu tienda para cambiarla, y fotos a tu gusto',
        summary:
            'En el editor de la tienda, toca cualquier parte de la vista previa (la foto, el precio, el encabezado, un botón) y te lleva directo a su ajuste. Y las fotos de los productos ganan forma, esquinas, borde y sombra.',
        media: {
            slides: [
                {
                    title: 'Toca y ve al ajuste',
                    text: 'Al pasar el mouse por la vista previa, cada parte se marca con su nombre y dónde se cambia. Al tocarla, el editor abre esa sección y te lleva al ajuste. Para recorrer la tienda como un cliente, cambia a «Navegar».',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Fotos con la forma que quieras',
                    text: 'En Estilo → Fotos de los productos eliges la forma (cuadrada, vertical, horizontal, alta, de cámara o panorámica), si se ve completa o recortada, las esquinas (hasta en círculo), un borde con su grosor y color, un margen y una sombra.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y toca la foto de un producto en la vista previa.',
            '- La forma de la foto de la ficha también se elige en **Estilo → Fotos de los productos**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.429-tienda-unidades',
        version: '0.1.429',
        date: '2026-11-13',
        kind: 'feature',
        title: 'Vende por hora, por año o por kilo',
        summary:
            'Cada producto de tu tienda dice en qué se vende y cuánto se puede comprar: una asesoría desde 2 horas, un café de a medio kilo, una licencia por año y como máximo 5.',
        media: {
            slides: [
                {
                    title: 'La unidad junto al precio',
                    text: 'Tus clientes ven «$ 50.000 / hora» o «$ 32.000 / kg», y el carrito y el pedido dicen «3 horas» o «1,5 kg».',
                    illustration: 'tienda-vitrina',
                },
                {
                    title: 'Mínimo, máximo y de a cuánto',
                    text: 'El selector de cantidad sube de a lo que elijas (también con decimales) y no deja pasar del mínimo, del máximo ni del stock.',
                    illustration: 'tienda-pedido',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**), ve a **Productos → Unidades y cantidades** y toca **Crear las columnas**.',
            '- En tu lista, llena la unidad («hora», «año», «kg») y las cantidades sólo en los productos que lo necesitan: lo vacío queda como siempre, por unidad y de a 1.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.430-tienda-preguntas-del-pago',
        version: '0.1.430',
        date: '2026-11-13',
        kind: 'feature',
        title: 'Pide lo que necesitas al cobrar en tu tienda',
        summary:
            'Elige qué datos son obligatorios, cuáles opcionales y cuáles no pides, cámbiales el nombre y suma tus propias preguntas al pago: «Barrio», «¿Cómo nos conociste?», «Fecha del evento».',
        media: {
            slides: [
                {
                    title: 'Obligatorio, opcional o no pedirlo',
                    text: 'El celular, la cédula o NIT y las notas se piden como quieras, con el nombre de tu país o tu negocio («WhatsApp», «RUT», «Indicaciones»).',
                    illustration: 'tienda-pedido',
                },
                {
                    title: 'Tus preguntas, en tu lista de pedidos',
                    text: 'Texto, número, una lista de opciones, una casilla o una fecha. Cada respuesta queda en su columna de «Pedidos», en el correo de confirmación y en el mensaje de WhatsApp.',
                    illustration: 'tienda-vitrina',
                },
            ],
        },
        body: [
            '- Abre tu tienda (**Configurar lista → Tienda → Editar**) y ve a **Datos y avisos**.',
            '- En **Preguntas propias**, toca **Agregar una pregunta**. Las que van con la dirección sólo se piden cuando la entrega es a domicilio.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.433-lo-programado-no-se-pierde',
        version: '0.1.433',
        date: '2026-11-14',
        kind: 'improvement',
        title: 'Lo programado no se pierde si el servidor se reinicia',
        summary:
            'Si el servidor estaba reiniciándose o caído a la hora de una automatización programada, ahora corre apenas vuelve. El resumen diario y los registros que se repiten solos también se ponen al día.',
        media: {
            slides: [
                {
                    title: 'Las automatizaciones programadas corren al volver',
                    text: 'Una automatización de «todos los lunes a las 8» que no pudo correr a esa hora corre una vez apenas el servidor vuelve, en vez de esperar a la semana siguiente.',
                    illustration: 'auto-horario',
                },
                {
                    title: 'El resumen diario llega igual',
                    text: 'Si a tu hora el servidor no estaba disponible, el resumen llega en las horas siguientes del mismo día.',
                    illustration: 'dia-resumen',
                },
                {
                    title: 'Los registros que se repiten se ponen al día',
                    text: 'Una fecha que quedó atrasada avanza de a una hasta llegar a hoy, en vez de quedarse trabada. Si el atraso es muy grande, salta directo a la próxima fecha.',
                    illustration: 'auto-repetir',
                },
                {
                    title: 'Un link de pago no vence si ya se pagó',
                    text: 'Antes de marcar un link como «Vencido», la app le pregunta al proveedor si el cliente pagó mientras el aviso no llegaba.',
                    illustration: 'cobro-estados',
                },
            ],
        },
        body: [
            '- No tienes que hacer nada: funciona solo.',
            '- Lo que corre tarde queda en el historial de la automatización con la hora real en que corrió.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.434-correos-a-su-ritmo',
        version: '0.1.434',
        date: '2026-11-17',
        kind: 'improvement',
        title: 'Los correos salen al ritmo que acepta tu proveedor',
        summary:
            'Si tu servidor de correo acepta pocos correos por segundo, la app ahora los espacia para no pasar ese límite, y si el proveedor rechaza uno por un momento, lo vuelve a intentar sola.',
        media: {
            slides: [
                {
                    title: 'Correos por segundo',
                    text: 'En Ajustes → Correo (servidor SMTP) dices cuántos acepta tu proveedor. Vacío es uno por segundo, lo que aceptan casi todos.',
                    illustration: 'correo-envio',
                },
                {
                    title: 'Un rechazo pasajero se reintenta solo',
                    text: 'Si el proveedor contesta «límite superado» o «intenta más tarde», el correo espera unos segundos y sale, sin que tengas que hacer nada.',
                    illustration: 'correo-enviar',
                },
            ],
        },
        body: [
            '- Sólo si usas tu propio servidor SMTP: **Ajustes → Correo → Tu servidor SMTP → Correos por segundo**.',
            '- Si tu proveedor permite más (por ejemplo 10), escríbelo y los envíos grandes saldrán más rápido.',
        ].join('\n'),
        action: { label: 'Ir a Correo', href: '/settings?s=correo' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.438-apps-beta-y-correos-del-agente',
        version: '0.1.438',
        date: '2026-11-18',
        kind: 'improvement',
        title: 'Las apps nuevas dicen «Beta» y los correos de un agente esperan tu aprobación',
        summary:
            'En Integraciones verás la marca «Beta» en las apps que todavía no se usaron con una cuenta real, y un agente de IA ya no manda correos solo: quedan como propuesta hasta que una persona los aprueba.',
        media: {
            slides: [
                {
                    title: 'Apps en «Beta»',
                    text: 'Funcionan igual que las demás, pero todavía nadie las usó con una cuenta real del servicio. Antes de usarlas con clientes, prueba con un mensaje o un cobro de prueba.',
                    illustration: 'integ-connect-once',
                },
                {
                    title: 'Los correos del agente, con tu visto bueno',
                    text: 'Aunque el agente esté en «Hace los cambios», un correo queda como propuesta en el registro y sale cuando alguien lo aprueba.',
                    illustration: 'ia-agente',
                },
            ],
        },
        body: [
            '- **WhatsApp (WAS)** es la versión anterior: si la tienes conectada sigue funcionando, y en su fila aparece **Conectar la nueva** para pasar tus automatizaciones a **WhatsApp (Whats)**.',
            '- Si algo de una app en «Beta» no funciona, avísale a soporte.',
        ].join('\n'),
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.441-api-con-tokens',
        version: '0.1.441',
        date: '2026-11-18',
        kind: 'feature',
        title: 'Conecta n8n, Make, Zapier o tus programas por la API',
        summary:
            'En Ajustes → API creas un token para que otro programa lea y escriba tus listas y registros. Actúa como tú: ve y cambia sólo lo que tú puedes.',
        media: {
            slides: [
                {
                    title: 'Un token por programa',
                    text: 'Ponle un nombre, elige si sólo lee o también escribe y cuándo vence. Se muestra una sola vez y lo revocas cuando quieras.',
                    illustration: 'integ-connect-once',
                },
                {
                    title: 'Ejemplos listos para copiar',
                    text: 'La pantalla trae los pedidos para probar el token, ver tus listas y crear o cambiar registros, y el documento OpenAPI para importarlo en Postman o n8n.',
                    illustration: 'auto-webhook-entrante',
                },
            ],
        },
        body: [
            '- Los valores de un registro van en **data** con la clave **f** + el id del campo (por ejemplo **f12**).',
            '- Cada token tiene un límite de **300 pedidos por minuto**.',
            '- Otra persona del equipo puede crear el suyo si su rol tiene **Usar la API**.',
        ].join('\n'),
        action: { label: 'Ir a la API', href: '/settings?s=api' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.442-webhooks-de-eventos',
        version: '0.1.442',
        date: '2026-11-18',
        kind: 'feature',
        title: 'Avisa a n8n, Make o tu sistema cuando pasa algo',
        summary:
            'En Ajustes → API → Webhooks le das una dirección y te avisamos al momento cuando se crea, cambia o borra un registro, se envía un formulario o entra un pago.',
        media: {
            slides: [
                {
                    title: 'Elige cuándo avisar',
                    text: 'Registros nuevos, cambios (con el valor de antes y el de ahora), borrados, formularios enviados y pagos recibidos, de todas tus listas o sólo de algunas.',
                    illustration: 'auto-webhook',
                },
                {
                    title: 'Firmado y con reintentos',
                    text: 'Cada aviso va firmado con un secreto. Si el otro programa no responde, se reintenta durante el día, y en Entregas ves cada aviso y lo vuelves a enviar.',
                    illustration: 'integ-connect-once',
                },
            ],
        },
        body: [
            '- Toca **Probar** para mandar un aviso de prueba.',
            '- El webhook manda sólo lo que puede ver quien lo creó.',
            '- Si falla muchas veces seguidas se pausa solo y aparece en **Problemas**.',
        ].join('\n'),
        action: { label: 'Ir a Webhooks', href: '/settings?s=api' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.443-app-de-n8n',
        version: '0.1.443',
        date: '2026-11-18',
        kind: 'feature',
        title: 'Conecta n8n con tus listas en pocos minutos',
        summary:
            'En Ajustes → API ahora tienes la app de n8n: instálala en tu n8n y tus flujos crean, buscan y cambian registros, agregan comentarios y arrancan solos cuando pasa algo en tus listas.',
        media: {
            slides: [
                {
                    title: 'Tus listas dentro de n8n',
                    text: 'Elige la lista y n8n te muestra sus campos: escribe las opciones por su nombre y los montos como los escribes en tu país.',
                    illustration: 'integ-connect-once',
                },
                {
                    title: 'Flujos que arrancan solos',
                    text: 'El disparador avisa cuando se crea, cambia o borra un registro, se envía un formulario o entra un pago. Al activar el flujo se conecta solo y al apagarlo se desconecta.',
                    illustration: 'auto-webhook',
                },
            ],
        },
        body: [
            '- Copia el comando de **Conectar con n8n** y córrelo donde está tu n8n.',
            '- La credencial usa la dirección de tu app y un token de **Ajustes → API**.',
            '- Si tu n8n no deja instalar apps, el nodo **HTTP Request** con el token sigue sirviendo.',
        ].join('\n'),
        action: { label: 'Ir a Conectar con n8n', href: '/settings?s=api' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.444-buscar-y-crear-o-actualizar',
        version: '0.1.444',
        date: '2026-11-18',
        kind: 'feature',
        title: 'Automatizaciones que buscan registros y no duplican clientes',
        summary:
            'Dos acciones nuevas: «Buscar registros» encuentra lo que necesitas en cualquier lista y «Crear o actualizar un registro» lo actualiza si ya existe o lo crea si no. Y un disparador nuevo: «Cuando se agrega un comentario».',
        media: {
            slides: [
                {
                    title: 'Busca en cualquier lista',
                    text: 'Encuentra el cliente con el mismo correo o las facturas pendientes y usa lo que encontró en los pasos siguientes: cuántos son, el primero y sus datos, o los ids para vincularlos.',
                    illustration: 'auto-probar',
                },
                {
                    title: 'Sin clientes repetidos',
                    text: 'Busca por un correo, un teléfono o un NIT: si existe lo actualiza, si no lo crea. Si encuentra más de uno, no toca ninguno y te lo dice.',
                    illustration: 'auto-crear-registro',
                },
                {
                    title: 'Cuando alguien comenta',
                    text: 'El equipo o tu cliente desde el portal: elige quién, qué tipo de comentario y qué palabras («urgente», «factura») ponen a correr la automatización.',
                    illustration: 'auto-disparadores',
                },
            ],
        },
        body: [
            '- Las encuentras en **Agregar acción** y en el menú **Cuando…** de cualquier automatización.',
            '- Usa **Probar** para ver qué encontraría con un registro real, sin cambiar nada.',
            '- Las condiciones de cada paso ahora también pueden mirar el comentario o lo que encontró una búsqueda.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'automation-basics' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.445-duplicados',
        version: '0.1.445',
        date: '2026-11-18',
        kind: 'feature',
        title: 'Encuentra y fusiona registros duplicados',
        summary:
            'La app agrupa los registros repetidos por correo, teléfono o documento y los junta en uno sin perder comentarios, vínculos ni subtareas. Además te avisa si estás creando uno que ya existe.',
        media: {
            slides: [
                {
                    title: 'Los repetidos, agrupados',
                    text: 'En Personalizar vista → Buscar duplicados ves los grupos y en qué coinciden. Mayúsculas, espacios y acentos no cuentan.',
                    illustration: 'duplicados-fusionar',
                },
                {
                    title: 'Fusiona sin perder nada',
                    text: 'Elige cuál queda y qué valor se conserva en cada campo. Los comentarios, los vínculos y las subtareas pasan al que queda; los demás van a la papelera y se puede deshacer.',
                    illustration: 'lote-estructura',
                },
                {
                    title: 'Aviso al crear',
                    text: 'Si alguien empieza a crear un registro con un correo o teléfono que ya existe, el alta lo avisa con el enlace para abrirlo.',
                    illustration: 'auto-crear-registro',
                },
            ],
        },
        body: [
            '- Ábrelo en **Personalizar vista → Buscar duplicados** de cualquier lista.',
            '- También puedes marcar de 2 a 10 filas y tocar **Fusionar** en la barra de abajo.',
            '- La ficha de un registro avisa cuando parece repetido, con **Fusionar** y **No es duplicado**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.446-firma-electronica',
        version: '0.1.446',
        date: '2026-11-18',
        kind: 'feature',
        title: 'Manda documentos a firmar',
        summary:
            'Pide la firma de un contrato, una cotización o un acta desde la ficha del registro. Cada persona lo firma desde su celular, sin crear una cuenta, y el PDF firmado queda guardado en el registro.',
        media: {
            slides: [
                {
                    title: 'Pídela desde la ficha',
                    text: 'Elige una plantilla de la lista o un PDF del registro, quién firma y en qué orden. A cada persona le llega su enlace por correo, o lo copias para mandarlo por WhatsApp.',
                    illustration: 'firma-electronica',
                },
                {
                    title: 'Firma con un código',
                    text: 'Quien firma lee el documento, pone el código de 6 números que le llegó al correo y dibuja su firma o escribe su nombre.',
                    illustration: 'firma-electronica',
                },
                {
                    title: 'El PDF firmado, con su constancia',
                    text: 'Al final del PDF va la constancia: quién firmó, cuándo, cómo se identificó y la huella del documento. Queda en el registro y les llega a todos.',
                    illustration: 'pdf-emitir',
                },
            ],
        },
        body: [
            '- En la ficha de un registro, toca **Pedir firma de un documento** (necesitas una plantilla de documento o un PDF en el registro).',
            '- En **Cuando firmen todos…** puedes guardar el PDF firmado en un campo, poner un estado como «Firmado» y la fecha de la firma.',
            '- Sigue cada solicitud en la sección **Firmas** de la ficha: quién firmó, reenviar, copiar el enlace o anularla.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.447-firma-automatizaciones-portal',
        version: '0.1.447',
        date: '2026-11-18',
        kind: 'improvement',
        title: 'Firmas automáticas, en el portal y fáciles de comprobar',
        summary:
            'Las automatizaciones ya pueden pedir una firma y reaccionar cuando alguien firma. Tus clientes ven en el portal lo que tienen que firmar, y cualquiera puede comprobar un PDF firmado eligiendo el archivo.',
        media: {
            slides: [
                {
                    title: 'Que pase solo',
                    text: 'Usa la acción «Pedir firma de un documento» y el disparador «Cuando cambia una firma»: por ejemplo, pedir el contrato al ganar una venta y cambiar la etapa cuando firmen todos.',
                    illustration: 'auto-disparadores',
                },
                {
                    title: 'En el portal del cliente',
                    text: 'En «Documentos para firmar» el cliente firma con un toque y, cuando firman todos, baja el PDF firmado.',
                    illustration: 'portal-hero',
                },
                {
                    title: 'Comprueba un archivo',
                    text: 'En la página de verificación eliges el PDF y te dice si es el que se firmó. El archivo no se sube a ningún lado.',
                    illustration: 'firma-electronica',
                },
            ],
        },
        body: [
            '- En una automatización, agrega la acción **Pedir firma de un documento** o usa el disparador **Cuando cambia una firma** (alguien firmó, firmaron todos, alguien no quiso firmar, venció o se anuló).',
            '- Los pasos siguientes pueden usar **{{firma.enlace}}**, **{{firma.firmante}}** o **{{firma.pdf}}**, por ejemplo para mandar el enlace por WhatsApp.',
            '- El asistente también te dice qué firmas siguen pendientes y puede pedir una por ti.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.448-firma-codigo-sms-whatsapp',
        version: '0.1.448',
        date: '2026-11-18',
        kind: 'improvement',
        title: 'El código para firmar, también por SMS o WhatsApp',
        summary:
            'Quien firma ya no necesita revisar el correo para confirmar que es quien dice ser: el código de 6 números le puede llegar por SMS o por WhatsApp, con tus conexiones.',
        media: { illustration: 'firma-electronica' },
        body: [
            '- Al **Pedir firma**, en **Cómo confirma que es quien dice ser**, elige **Con un código que le llega por SMS** o **por WhatsApp**.',
            '- Elige la conexión de SMS o de WhatsApp de tu empresa (con WhatsApp Business, una plantilla aprobada) y escribe el celular de cada persona; la app sugiere el del registro.',
            '- La constancia del PDF firmado dice cómo se identificó cada persona («por SMS a su celular ••• ••• 233»). Funciona igual desde las automatizaciones.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.455-condicion-archivos-avisos-turnos-copias',
        version: '0.1.455',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Automatizaciones que reaccionan a una condición, avisan en la app y reparten el trabajo',
        summary:
            'Dos disparadores nuevos («Cuando un registro empieza a cumplir una condición» y «Cuando se sube un archivo») y tres acciones: «Avisar en la app», «Asignar por turno» y «Copiar a otra lista».',
        media: {
            slides: [
                {
                    title: 'Cuando entra en una condición',
                    text: 'Arma la condición como un filtro de la tabla («vence antes de hoy y no está pagada»). Dispara una sola vez cuando el registro la empieza a cumplir, también por el paso del tiempo.',
                    illustration: 'auto-disparadores',
                },
                {
                    title: 'Avisa en la campana',
                    text: 'Un aviso con enlace al registro para la persona del registro, un equipo o quien elijas, y en el celular si lo tienen activado.',
                    illustration: 'dia-campana',
                },
                {
                    title: 'Reparte el trabajo',
                    text: 'Llena el responsable por turnos entre las personas de un equipo, o a quien tenga menos registros abiertos.',
                    illustration: 'vistas-carga',
                },
                {
                    title: 'Copia a otra lista',
                    text: 'Un negocio ganado pasa a Proyectos con sus datos y queda vinculado al original.',
                    illustration: 'auto-crear-registro',
                },
            ],
        },
        body: [
            '- Los encuentras en el menú **Cuando…** y en **Agregar acción** de cualquier automatización.',
            '- Al guardar «Cuando un registro empieza a cumplir una condición», los registros que ya la cumplen no disparan: así no llegan cien avisos de golpe.',
            '- «Cuando se sube un archivo» puede mirar un campo puntual y sólo imágenes o sólo PDF, y te deja usar **{{archivo.nombre}}** y **{{archivo.enlace}}**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'automation-basics' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.456-ia-en-el-dia-a-dia',
        version: '0.1.456',
        date: '2026-11-19',
        kind: 'feature',
        title: 'La IA dentro de cada registro: resumir, escribir y pedirle al agente',
        summary:
            'Toca «Resumir con IA» en un registro para saber qué pasó, escribe o mejora la descripción con IA, pide una respuesta sugerida en los comentarios y pon a un agente a trabajar en uno o en muchos registros.',
        media: {
            slides: [
                {
                    title: '¿Qué pasó con este cliente?',
                    text: '«Resumir con IA» lee lo que tú puedes ver del registro y te dice en qué está, lo pendiente y lo que viene.',
                    illustration: 'ia-chat',
                },
                {
                    title: 'Escribe y responde mejor',
                    text: 'En la descripción, «/» → «Escribir con IA» o selecciona un texto y toca «IA». En los comentarios, «Sugerir respuesta» deja un borrador que revisas.',
                    illustration: 'ia-asistente',
                },
                {
                    title: 'Un agente, en uno o en muchos',
                    text: 'Con el botón del robot un agente trabaja en el registro; marca varios y toca «Agente» para correrlo en todos, viendo antes cuántos y qué topes usa.',
                    illustration: 'ia-agente',
                },
            ],
        },
        body: [
            '- **Resumir con IA** está arriba de los campos de cada registro; si el registro no cambió, volver a pedirlo no gasta otro pedido.',
            '- **Escribir con IA**: en la descripción escribe **/** o selecciona un texto y toca **IA** (mejorar, más corto, más largo, corregir, tono, traducir). Nada se guarda sin que lo apruebes.',
            '- **Sugerir respuesta** en los comentarios deja un borrador en la caja: nunca se envía solo.',
            '- **Pedir al agente** (botón del robot) y, para varios registros, **Agente** en la barra de selección o **Personalizar vista → Pedir a un agente**.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager', 'agent'] },
    },
    {
        key: 'v0.1.457-campos-condicionales-solo-lectura',
        version: '0.1.457',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Campos que aparecen cuando hacen falta y campos de sólo ver',
        summary:
            'Un campo puede aparecer sólo cuando otro cumple una condición (el NIT sólo si el cliente es una empresa), y cada rol puede ver un campo sin poder cambiarlo.',
        media: {
            slides: [
                {
                    title: 'Mostrar sólo si…',
                    text: 'En el campo eliges la condición: «Tipo de cliente» es «Empresa». En el alta y en la ficha aparece en cuanto se cumple; oculto no es obligatorio y lo guardado se conserva.',
                    illustration: 'lc-validacion',
                },
                {
                    title: 'Ver sin poder cambiar',
                    text: 'En Permisos, junto a cada campo, eliges «Puede ver y cambiar», «Sólo ver» o «No lo ve». Con «Sólo ver» el campo se ve con un candado.',
                    illustration: 'equipo-hidden-fields',
                },
                {
                    title: 'Por rol, equipo o persona',
                    text: 'El acceso de una persona manda sobre el de su equipo, y el del equipo sobre el de su rol. Las automatizaciones siguen cambiando esos campos.',
                    illustration: 'equipo-precedence',
                },
            ],
        },
        body: [
            '- **Mostrar sólo si…**: abre el campo en **Configurar lista → Campos** y agrega una o varias reglas sobre otros campos (que se cumplan todas o alguna). En la tabla, la celda donde no aplica se ve atenuada.',
            '- **Sólo ver**: en **Configurar lista → Permisos → Ajuste fino**, o desde el campo en **Quién lo ve**. Ese rol no lo cambia a mano: ni en la tabla, ni en la ficha, ni al pegar, importar o editar en lote.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.458-importar-airtable',
        version: '0.1.458',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Trae tu base completa de Airtable',
        summary:
            'Si tus datos están en Airtable, conectas una vez y cada tabla llega como una lista: campos con su tipo, opciones con su color, vínculos entre tablas y, si quieres, los adjuntos.',
        media: {
            slides: [
                {
                    title: 'Conecta con un token',
                    text: 'Creas un token en Airtable con permiso para leer la base y lo pegas. Se usa sólo mientras dura la importación y no se guarda.',
                    illustration: 'ie-importar',
                },
                {
                    title: 'Revisa antes de crear',
                    text: 'Ves cada tabla y cada campo con el tipo con el que llega, qué queda fuera y por qué, y si los registros y adjuntos entran en tu plan.',
                    illustration: 'archivo-a-lista',
                },
            ],
        },
        body: [
            '- Toca **Nueva lista** y elige **De Airtable** (también está en la bienvenida de una empresa sin listas).',
            '- Los vínculos entre tablas llegan como una sola relación, los colaboradores de tu equipo como personas y las fórmulas con su valor de hoy.',
            '- La importación corre sola con su avance a la vista y no dispara automatizaciones.',
        ].join('\n'),
        action: { label: 'Importar de Airtable', href: '/lists/new/airtable' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.459-google-sheets-sincronizar',
        version: '0.1.459',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Una lista y una hoja de Google Sheets, siempre iguales',
        summary:
            'Une una pestaña de tu planilla con una lista: lo que cambia en la hoja llega a la lista y lo que cambia en la lista llega a la hoja, sin duplicar registros.',
        media: {
            slides: [
                {
                    title: 'Pega el enlace de la planilla',
                    text: 'En Integraciones, en Google Sheets, toca «Sincronizar con una lista», pega el enlace y elige la pestaña y la lista.',
                    illustration: 'integ-hero',
                },
                {
                    title: 'Cada columna, a su campo',
                    text: 'A un campo que ya existe, a uno nuevo con el tipo que sugieren sus valores, o a ninguno. Las filas se emparejan por una columna «ID» que escribe la app o por un email o un NIT.',
                    illustration: 'ie-importar',
                },
                {
                    title: 'En uno o en los dos sentidos',
                    text: 'La primera carga no dispara automatizaciones; las siguientes sí, con el valor anterior y el nuevo. Si la misma celda cambió en los dos lados, gana la app y queda anotado.',
                    illustration: 'sql-schedule',
                },
            ],
        },
        body: [
            '- Elige **en qué sentido**: de la hoja a la lista, de la lista a la hoja o en los dos.',
            '- Decide qué pasa cuando se borra una fila (mandar el registro a la papelera o dejarlo) y cuando se borra un registro (borrar la fila o dejarla).',
            '- **Probar** muestra lo que haría la próxima sincronización sin escribir nada; las celdas que el campo no acepta aparecen en **Ver filas con error**.',
        ].join('\n'),
        action: { label: 'Ir a Integraciones', href: '/settings?s=conectores' },
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.460-ramas-ia-si-falla',
        version: '0.1.460',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Automatizaciones con varias ramas, preguntas a la IA y un plan si algo falla',
        summary:
            'Tres pasos nuevos: «Según el valor de…» abre una rama por cada valor, «Preguntarle a la IA» clasifica, resume o extrae datos, y cada paso dice qué hacer si falla.',
        media: {
            slides: [
                {
                    title: 'Una rama por cada valor',
                    text: 'Elige un campo (o una variable) y arma una rama por opción, con «En otro caso» para lo demás. Se ven en columnas en el lienzo.',
                    illustration: 'auto-lienzo',
                },
                {
                    title: 'Pregúntale a la IA',
                    text: 'Clasifica un mensaje entre tus opciones, saca un monto o una fecha, o resume el registro. La respuesta queda en una variable o en un campo.',
                    illustration: 'ia-campo',
                },
                {
                    title: 'Si un paso falla',
                    text: 'Detente, sigue con el resto, reintenta hasta 3 veces o haz otros pasos, como avisarle a alguien con el mensaje del error.',
                    illustration: 'auto-historial',
                },
            ],
        },
        body: [
            '- Los dos pasos nuevos están en **Agregar acción**; **Si este paso falla** está al pie de cada paso.',
            '- **Ojo**: ahora, si un paso falla, la automatización se detiene ahí (antes seguía con los pasos de abajo). Si prefieres que siga, elige **Seguir con el resto** en ese paso.',
            '- Cuando un paso falla y lo manejaste, la corrida queda **con errores** en el historial (en ámbar) y no abre un problema.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'automation-basics' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.461-automatizacion-al-instante',
        version: '0.1.461',
        date: '2026-11-19',
        kind: 'fix',
        title: 'Lo que hace una automatización se ve al momento',
        summary:
            'Si tu cambio dispara una automatización (marcar el último ítem de un checklist pide una aprobación o cambia el estado), la ficha abierta, la tabla y Mi trabajo lo muestran solos, sin recargar.',
        media: { illustration: 'ficha-checklist' },
        body: [
            '- Antes, lo que la automatización cambiaba justo después de tu edición quedaba oculto hasta recargar la página.',
            '- Tus propias ediciones siguen sin recargar la tabla entera: sólo se refresca lo que cambió otra persona o una automatización.',
            '- Y al crear una subtarea desde el menú de una fila (clic derecho), lo que escribes va directo al nombre: ya no se pierden las primeras letras.',
        ].join('\n'),
    },
    {
        key: 'v0.1.462-comparar-periodos-pronostico',
        version: '0.1.462',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Compara con el mes anterior y pronostica tus ventas',
        summary:
            'Cada gráfico de un tablero puede compararse con el período anterior o el año pasado y mostrar la variación, y un widget nuevo pronostica las ventas ponderando tu embudo.',
        media: {
            slides: [
                {
                    title: '«+12 % vs. mes anterior»',
                    text: 'En el widget eliges «Comparar con…»: el período anterior, el mismo del año pasado o un rango. El número muestra la variación en verde o rojo y las líneas dibujan el período anterior punteado.',
                    illustration: 'tab-explorar',
                },
                {
                    title: 'Pronóstico de ventas',
                    text: 'Monto, etapa y fecha de cierre: ves lo ganado, lo ponderado (cada negocio por la probabilidad de su etapa) y el pronóstico de cada mes, con tu meta.',
                    illustration: 'tab-configurar',
                },
            ],
        },
        body: [
            '- **Comparar con…** está al editar un widget (indicador, medidor, barras, dona, embudo, línea, área, tablas y pronóstico). Necesita un período: el del widget o el del tablero.',
            '- Arriba del tablero, **Comparar** aplica la misma comparación a todos los widgets con período.',
            '- **Pronóstico de ventas** es un tipo de widget nuevo; la plantilla **Embudo de ventas** ya lo trae. Toca un mes para ver esos negocios.',
            '- La comparación también sale en la imagen, el CSV, el correo programado y el enlace público.',
        ].join('\n'),
        action: { label: 'Ir a Tableros', href: '/dashboards' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.463-describir-automatizacion-ia',
        version: '0.1.463',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Cuenta la automatización en palabras y la IA la arma',
        summary:
            '«Describir con IA» arma el disparador y los pasos con los campos de tu lista. La revisas en el editor y nada se guarda hasta que tú lo decides.',
        media: {
            slides: [
                {
                    title: 'Dilo como se lo dirías a alguien',
                    text: 'En las automatizaciones de la lista toca «Describir con IA» y escribe lo que quieres que pase, o toca una de las ideas armadas con tus campos.',
                    illustration: 'ia-chat',
                },
                {
                    title: 'Se carga en el editor',
                    text: 'Disparador, correos, esperas, ramas y qué hacer si un paso falla. Arriba ves un resumen y lo que te falta completar; «Deshacer» vuelve a como estaba.',
                    illustration: 'auto-flujo',
                },
                {
                    title: 'Pide un cambio',
                    text: 'En una automatización que ya existe, «Pedir un cambio con IA» la ajusta y te muestra qué cambió. Tus claves y secretos nunca se le mandan.',
                    illustration: 'auto-lienzo',
                },
            ],
        },
        body: [
            '- Si a la IA le falta un dato (un destinatario, un número), lo deja vacío, te lo avisa y deja la automatización **pausada** hasta que lo completes.',
            '- Cada vez que tocas **Armar** o **Pedir el cambio** usa un pedido de la IA de tu plan.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'automation-basics' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.464-informes-varias-listas',
        version: '0.1.464',
        date: '2026-11-19',
        kind: 'feature',
        title: 'Informes con datos de varias listas',
        summary:
            'Arma un documento con títulos, textos e indicadores, gráficos o tablas de VARIAS listas a la vez, descárgalo en PDF o Excel y mándalo por correo cada semana o cada mes.',
        media: {
            slides: [
                {
                    title: 'Un informe, varias listas',
                    text: 'Cada bloque sale de su propia lista: las ventas, los gastos y los clientes en un solo documento, con el período y la comparación del informe para todos.',
                    illustration: 'tab-explorar',
                },
                {
                    title: 'PDF, Excel y por correo',
                    text: 'Descárgalo en PDF (con portada y saltos de página) o en Excel (una hoja por bloque), o programa su envío por correo para que llegue solo a tu equipo.',
                    illustration: 'tab-configurar',
                },
            ],
        },
        body: [
            '- Está en **Tableros → Informes**. Crea uno y agrega bloques: títulos, textos, separadores, saltos de página e indicadores, gráficos o tablas de cualquiera de tus listas.',
            '- Junta dos o tres bloques de datos **lado a lado**; en el celular se apilan solos.',
            '- Cada persona ve sólo lo que su acceso le permite: un campo oculto no se suma y una lista sin acceso lo dice.',
            '- **Envío por correo** lo manda solo cada semana o cada mes, con el PDF adjunto; **Enviarme una prueba** te muestra cómo llega.',
        ].join('\n'),
        action: { label: 'Ir a Informes', href: '/dashboards?tab=informes' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.466-comprobar-y-comentar',
        version: '0.1.466',
        date: '2026-11-25',
        kind: 'feature',
        title: 'Automatizaciones que se detienen solas y dejan comentarios',
        summary:
            'Dos pasos nuevos: «Comprobar y detener» sigue sólo si el registro cumple una condición, y «Agregar un comentario» deja una nota (interna o para el cliente) firmada por la automatización.',
        media: {
            slides: [
                {
                    title: 'Comprobar y detener',
                    text: 'Revisa el registro como quedó después de los pasos de arriba. Si no cumple la condición, la automatización termina ahí sin fallar, y el historial dice qué regla no se cumplió.',
                    illustration: 'auto-flujo',
                },
                {
                    title: 'Agregar un comentario',
                    text: 'Escribe la nota con variables y menciona con @ a quien tenga que enterarse. Aparece en la ficha firmada por la automatización y no dispara «Cuando se agrega un comentario».',
                    illustration: 'ficha-comentarios',
                },
            ],
        },
        body: [
            '- Dentro de «Repetir por cada registro vinculado», **Comprobar y detener** sólo deja de lado ese vinculado y sigue con el próximo.',
            '- Un comentario **visible para el cliente** aparece en su portal con el nombre de la empresa.',
            '- **Probar** te dice si la automatización seguiría o se detendría, y el texto exacto del comentario, sin escribir nada.',
        ].join('\n'),
        action: { label: 'Ir a mis listas', href: '/lists', tour: 'automation-basics' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.467-horario-laboral',
        version: '0.1.467',
        date: '2026-11-25',
        kind: 'feature',
        title: 'Horario laboral de la empresa y esperas en horario laboral',
        summary:
            'Dile a la app qué días y a qué horas trabajas, y haz que una automatización espere hasta un día laborable o hasta el horario laboral: nada sale de noche, un domingo ni un festivo.',
        media: {
            slides: [
                {
                    title: 'Tu horario, una vez',
                    text: 'En Ajustes → Horario laboral eliges los días, uno o varios tramos por día (con el almuerzo) y de qué país son los festivos que no se trabajan. Arriba ves si ahora está abierto.',
                    illustration: 'widget-horario',
                },
                {
                    title: 'Esperar hasta el horario laboral',
                    text: 'En el paso «Esperar» elige «Hasta el horario laboral» o «Hasta un día laborable»: si ya es momento, sigue en el acto; si no, espera a que la empresa abra.',
                    illustration: 'auto-espera',
                },
            ],
        },
        body: [
            '- Si cambias el horario o la zona horaria, las automatizaciones que ya estaban esperando se acomodan solas.',
            '- **Probar** te dice si seguiría en el acto o hasta cuándo esperaría.',
            '- El horario lo cambia un administrador; el resto del equipo lo ve.',
        ].join('\n'),
        action: { label: 'Ver el horario laboral', href: '/settings?s=horario', tour: 'automation-basics' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.468-estado-de-cuenta',
        version: '0.1.468',
        date: '2026-11-25',
        kind: 'feature',
        title: 'Estado de cuenta en PDF y tablas de ítems con filtro',
        summary:
            'Nueva plantilla «Estado de cuenta»: en la ficha de un cliente, sus facturas pendientes con el total que debe. Y en cualquier documento, la tabla de ítems puede mostrar sólo las filas que elijas.',
        media: {
            slides: [
                {
                    title: 'Sólo lo pendiente',
                    text: 'En el editor del documento, en la tabla de ítems, «Filtrar los ítems» deja sólo las filas que cumplen tus condiciones. Los totales suman sólo esas.',
                    illustration: 'pdf-totales',
                },
                {
                    title: 'Cada mes, a cada cliente con saldo',
                    text: 'Activa la idea «Manda el estado de cuenta cada mes» y a cada cliente que debe le llega su estado de cuenta en PDF por correo.',
                    illustration: 'pdf-automatizar',
                },
            ],
        },
        body: [
            '- Está en **Configurar lista → Documentos → Nueva plantilla → Estado de cuenta**, en la lista de tus clientes: trae sus facturas vinculadas ya filtradas a lo pendiente.',
            '- Si un filtro usa un campo que ya no existe o una opción que borraste, el editor te lo avisa y el PDF ignora esa regla.',
        ].join('\n'),
        action: { label: 'Ver la idea', href: '/ideas/estado-de-cuenta-mensual' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.469-sla-horario-empresa',
        version: '0.1.469',
        date: '2026-11-26',
        kind: 'improvement',
        title: 'El SLA usa el horario laboral de tu empresa',
        summary:
            'En la mesa de ayuda, el horario hábil del SLA puede ser el mismo de Ajustes → Horario laboral: con el almuerzo, el sábado distinto y los festivos de tu país.',
        media: { illustration: 'mesa-sla' },
        body: [
            '- Está en **Configurar lista → SLA → Horario hábil → Usar el horario laboral de la empresa**.',
            '- Si cambias el horario o la zona horaria de la empresa, los vencimientos de los tickets abiertos se recalculan solos. Los cerrados no cambian.',
            '- Si tu lista ya tenía un horario propio para el SLA, lo conserva hasta que elijas el de la empresa.',
        ].join('\n'),
        action: { label: 'Ver el SLA', href: '/lists' },
        audience: { roles: ['admin', 'manager'] },
    },
    {
        key: 'v0.1.469-filtros-n-dias',
        version: '0.1.469',
        date: '2026-11-26',
        kind: 'improvement',
        title: 'Filtra por cualquier cantidad de días',
        summary:
            'En un filtro de fecha ahora puedes elegir «Próximos N días», «Últimos N días», «Hace más de N días» o «Dentro de más de N días» con el número que quieras, o un rango personalizado.',
        media: { illustration: 'vistas-filtros' },
        body: [
            '- Debajo del filtro ves las fechas exactas que abarca, en el formato de tu empresa.',
            '- Sirve en la tabla, las vistas guardadas, los colores, los tableros, las automatizaciones y los documentos PDF.',
        ].join('\n'),
        action: { label: 'Probarlo', href: '/lists' },
    },
    {
        key: 'v0.1.469-ajustes-parciales',
        version: '0.1.469',
        date: '2026-11-26',
        kind: 'fix',
        title: 'Cambiar un ajuste ya no modifica los demás',
        summary:
            'Al guardar sólo una parte de la configuración (por ejemplo desde el asistente o la API), otros ajustes podían volver a su valor de fábrica. Ya no pasa.',
        media: { illustration: 'mesa-sla' },
        body: [
            '- Afectaba al SLA de la mesa de ayuda, a la lista pública, a los informes y a los ajustes de agencia.',
            '- Si en los últimos días cambiaste alguno de estos, revisa que el resto siga como lo dejaste.',
        ].join('\n'),
        audience: { roles: ['admin'] },
    },
    {
        key: 'v0.1.470-ficha-en-la-ventana',
        version: '0.1.470',
        date: '2026-11-26',
        kind: 'improvement',
        title: 'La ventana del registro ahora es la ficha',
        summary:
            'Si tu lista tiene una ficha diseñada, al abrir un registro desde la tabla se ve esa ficha en la ventana flotante, sin tener que ir a la página completa.',
        media: {
            slides: [
                {
                    title: 'La ficha, al abrir el registro',
                    text: 'Pestañas, secciones, gráficos y cifras en la misma ventana. En el celular ocupa toda la pantalla. Los cambios se guardan solos.',
                    illustration: 'ficha-abrir',
                },
                {
                    title: 'Ningún campo queda escondido',
                    text: 'Los campos que el diseño no ubica aparecen al final en «Otros campos». Puedes dejar esa sección plegada o abierta en cada lista.',
                    illustration: 'ficha-disenar',
                },
                {
                    title: 'Las listas nuevas ya vienen diseñadas',
                    text: 'Una lista creada desde una plantilla, un archivo o la IA arranca con la ficha que le encaja. En tus listas de antes te lo sugerimos una vez.',
                    illustration: 'ficha-plantilla',
                },
            ],
        },
        body: [
            '- Si administras la lista, «Diseñar esta ficha» abre el editor con ese mismo registro de ejemplo.',
            '- Si el diseño no trae la conversación, la ventana suma Comentarios y Actividad al costado.',
            '- Las listas que siguen con la ficha simple se ven igual que antes.',
        ].join('\n'),
        action: { label: 'Ver cómo funciona', href: '/aprende/fichas/fichas-abrir' },
    },
    {
        key: 'v0.1.471-barra-de-la-ficha',
        version: '0.1.471',
        date: '2026-11-26',
        kind: 'improvement',
        title: 'La barra de la ficha dice qué hace cada botón',
        summary:
            'Al pasar el mouse por un ícono de la ficha aparece enseguida su nombre y para qué sirve. Y lo que antes eran íconos sueltos ahora está en el menú «Acciones», cada cosa con su nombre.',
        media: {
            slides: [
                {
                    title: 'Cada ícono se explica',
                    text: 'Pasa el mouse por el ojo, el reloj, las flechas o la X: al instante ves qué es, para qué sirve y su atajo de teclado.',
                    illustration: 'ficha-acciones',
                },
                {
                    title: 'Todo lo demás, en «Acciones»',
                    text: 'Enviar un WhatsApp o un SMS, compartir, el código QR, generar un PDF, guardar como plantilla o pedirle algo al agente: con su nombre y una línea que dice para qué sirve.',
                    illustration: 'ficha-abrir',
                },
            ],
        },
        body: [
            '- «Seguir» y «Recordarme» siguen a la vista en la barra.',
            '- En el celular, todo está dentro de «Acciones».',
        ].join('\n'),
        action: { label: 'Ver cómo funciona', href: '/aprende/fichas/fichas-acciones' },
    },
    {
        key: 'v0.1.472-ficha-mas-rapida',
        version: '0.1.472',
        date: '2026-11-26',
        kind: 'improvement',
        title: 'La ficha abre más rápido',
        summary:
            'Abrir un registro con una ficha diseñada ahora es casi el doble de rápido: los gráficos y lo vinculado llegan junto con el registro, sin esperar una segunda carga.',
        media: { illustration: 'ficha-abrir' },
        body: [
            '- Se nota más en las listas que usan una plantilla de ficha (Resumen, Perfil, Oportunidad, Tarea o Ticket).',
            '- El menú «Acciones» se prepara mientras miras la ficha, así no la demora.',
        ].join('\n'),
    },
    {
        key: 'v0.1.473-scroll-desplegables',
        version: '0.1.473',
        date: '2026-11-27',
        kind: 'fix',
        title: 'Las listas de opciones vuelven a moverse con la rueda',
        summary:
            'Dentro de la ficha de un registro, una lista de opciones larga (los meses, los estados) no se movía con la rueda del mouse ni con el dedo. Ya se mueve, y al llegar al final la ficha de atrás se queda quieta.',
        media: { illustration: 'ficha-abrir' },
        body: [
            '- Pasa en la ventana del registro, en el alta y en los paneles laterales.',
            '- En el celular, deslizar con el dedo sobre las opciones también funciona.',
        ].join('\n'),
    },
    {
        key: 'v0.1.474-tableros-periodo-columnas',
        version: '0.1.474',
        date: '2026-11-27',
        kind: 'improvement',
        title: 'Tableros: el período filtra todos los gráficos, y columnas por mes',
        summary:
            'El período de arriba del tablero ahora filtra también los gráficos agrupados por fecha, y los indicadores y donas por la fecha que elijas para cada lista. El valor de cada barra aparece al instante y hay gráfico de columnas verticales.',
        media: {
            slides: [
                {
                    title: 'El período filtra todo el tablero',
                    text: 'Elige «Este mes» arriba: las ventas por mes, las tendencias y, desde ahora, los indicadores y las donas se recalculan juntos.',
                    illustration: 'tab-explorar',
                },
                {
                    title: 'Elige la fecha de cada lista',
                    text: 'Si un widget no usa una fecha, toca «N widgets sin fecha» junto al período y elige la que manda, por ejemplo «Fecha de pago». La app sugiere una.',
                    illustration: 'tab-configurar',
                },
                {
                    title: 'Columnas por mes y valores al instante',
                    text: 'Crea un «Gráfico de columnas (verticales)» con la suma de las ventas agrupada por mes. Al pasar el mouse, el valor aparece en el momento.',
                    illustration: 'tab-hero',
                },
            ],
        },
        body: [
            '- Agrupar por una fecha pone el gráfico en columnas solo.',
            '- En el celular, el primer toque muestra el valor y el segundo abre los registros.',
        ].join('\n'),
        action: { label: 'Ir a tableros', href: '/dashboards' },
    },
    {
        key: 'v0.1.475-funciones-de-la-lista',
        version: '0.1.475',
        date: '2026-11-27',
        kind: 'feature',
        title: 'Cada lista elige qué funciones usa',
        summary:
            'En Configurar → Funciones de cada lista enciendes o apagas la descripción, el resumen con IA, las subtareas, los checklists, las dependencias, el tiempo registrado y el aviso de duplicados. Una lista simple se ve simple.',
        media: {
            slides: [
                {
                    title: 'Sólo lo que la lista necesita',
                    text: 'Unas anualidades o unos pagos no necesitan subtareas ni checklists; un proyecto sí. Apaga lo que sobra y la ficha queda limpia.',
                    illustration: 'ficha-checklist',
                },
                {
                    title: 'Sin el aviso de duplicados donde repetir es normal',
                    text: 'Apaga «Aviso de duplicados» y la ficha deja de mostrar «Posibles duplicados» en esa lista.',
                    illustration: 'duplicados-fusionar',
                },
            ],
        },
        body: [
            '- Nunca se borra nada: al volver a encender una función, todo aparece como estaba.',
            '- Tus listas quedaron según su uso: lo que ya usaban sigue encendido y lo vacío se apagó. El aviso de duplicados quedó encendido sólo donde alguien eligió sus reglas.',
            '- Una lista nueva en blanco empieza con la descripción y el resumen con IA; una de plantilla, con lo que esa plantilla necesita.',
        ].join('\n'),
        audience: { roles: ['admin', 'manager'] },
        action: { label: 'Ir a mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.476-alto-formulario-insertado',
        version: '0.1.476',
        date: '2026-12-03',
        kind: 'fix',
        title: 'Los formularios insertados en tu sitio toman siempre su alto justo',
        summary:
            'En algunos sitios, un formulario o una agenda insertados se quedaban con un alto fijo y dejaban un espacio vacío grande debajo (o una barra para bajar). Ahora se ajustan al alto de lo que se ve en cada paso, aunque tu sitio cargue los scripts con retraso para ir más rápido.',
        media: { illustration: 'form-embed' },
        body: [
            '- Pasaba en sitios con plugins de velocidad que retrasan los scripts hasta que la persona toca la página.',
            '- No tienes que cambiar el código que ya pegaste: el arreglo llega solo.',
        ].join('\n'),
        audience: { roles: ['admin', 'manager'] },
        action: { label: 'Ver mis listas', href: '/lists' },
    },
    {
        key: 'v0.1.477-mover-carpetas',
        version: '0.1.477',
        date: '2026-12-03',
        kind: 'improvement',
        title: 'Las carpetas del menú se pueden cambiar de lugar',
        summary:
            'Arrastra una carpeta en el menú de la izquierda y suéltala encima o debajo de otra: una línea te muestra dónde va a quedar. Desde el celular, usa su menú «…» → Subir o Bajar.',
        media: { illustration: 'pp-carpetas' },
        body: [
            '- El orden es el mismo para todo tu equipo.',
            '- Las listas siguen entrando a una carpeta al soltarlas sobre ella.',
        ].join('\n'),
        audience: { roles: ['admin', 'manager'] },
        action: { label: 'Ver mis listas', href: '/lists' },
    },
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
