# Análisis de ClickUp para Imagina Base

> **Qué es.** Un recorrido por el ClickUp del usuario (entorno «IMAGINA LA WEB»)
> hecho el 2026-12-15 en **solo lectura**: no se creó, editó ni borró nada. Se
> comparó con lo que ya tiene Imagina Base (`CLAUDE.md` §7, `docs/ideas.md` y
> el código de `apps/web/app`). Pedido del usuario: "haz un análisis para mi
> app… yo elijo qué hacer".
>
> **Límites del recorrido.** La cuenta está en el plan **Free Forever**: los
> tableros (paneles), la IA (Brain, apagada en Ajustes → Aplicaciones), el
> historial de actividad de más de 24 horas y las metas piden plan pago. Las
> vistas Línea de tiempo, Carga de trabajo, Mapa mental, Equipo, Mapa y Pizarra
> no existen en la cuenta y crearlas habría cambiado datos: de ellas se vio el
> catálogo de vistas. El modo oscuro se vio aplicando la clase en la página,
> sin cambiar el ajuste guardado. No se abrieron la bandeja ni el chat para no
> marcar mensajes como leídos.
>
> **Capturas.** 25 capturas en `docs/analisis-clickup-capturas/` (sólo en el
> equipo del usuario: muestran clientes, montos y teléfonos, así que la carpeta
> está excluida de git en `.git/info/exclude`). Se citan como «(cap 07)».
>
> **Cómo leer cada idea.** Impacto: alto, medio o bajo. Esfuerzo: chico (días),
> mediano (una o dos semanas) o grande (más). «Pantalla» dice dónde iría. Los
> códigos siguen la numeración de `docs/ideas.md` (A17, B9, C11…; la K es
> nueva: diseño y experiencia). Lo que ya estaba en el banco se marca «ya en el
> banco». Nada de esto toca lo descartado en `docs/ideas.md` §8 (PSE propio).

---

## 0. Lo que se vio en ClickUp, en una página

- **Organización**: entorno → espacios (con candado si son privados, color e
  ícono) → carpetas → listas. Cada espacio tiene una «Panorámica» con tarjetas
  de recientes, documentos, marcadores y una tabla de sus listas con color,
  avance, inicio, fin, prioridad y responsable. Arriba de todo, «Todas las
  tareas» junta las listas de todos los espacios.
- **Vistas** (cap 05): lista, tablero, tabla, calendario, Gantt, línea de
  tiempo, panel, actividad, carga de trabajo, mapa mental, equipo, mapa y
  galería; y como «archivos»: documento, pizarra, hoja, formulario, insertar y
  colección. El buscador del menú dice «Busca o describe tu vista»; cada vista
  puede ser privada, fijada o protegida.
- **Ficha de la tarea** (cap 08, 10): tipo de tarea (Tarea, Hito, Notas de
  reunión, Respuesta de formulario), título grande, propiedades en dos
  columnas (estado con «siguiente estado» y ✓, fechas, etiquetas, personas,
  prioridad), bloqueos, descripción, campos con ícono por tipo y «Ocultar
  campos vacíos», subtareas, relaciones y dependencias, checklists, adjuntos.
  A la derecha, comentarios y actividad en una misma línea de tiempo, con
  pestañas Comentario / Publicación / Correo. Al bajar, el título y las fechas
  quedan fijos arriba. Menú (cap 09): copiar enlace o ID, recordármelo, mover,
  agregar a otra lista, combinar, convertir, historial de la descripción,
  imprimir, comentar por correo.
- **Estados** (cap 24): cada estado pertenece a un grupo —Activo, Hecho o
  Cerrado—, se heredan del espacio o son propios, y se guardan como plantilla.
- **Automatizaciones** (cap 12, 13): panel con pestañas Automatizaciones,
  Webhooks, Integraciones y MCP. Vacío, ofrece recetas de un clic. El editor es
  «Desencadenante → Acción» con una frase abajo: «Cuando *se crea una tarea*,
  *cambiar el estado*».
- **Formularios** (cap 11): Crear / Ajustes / Vista previa, una o dos columnas
  o una pregunta por página, tema claro u oscuro, redirección, reCAPTCHA,
  plantilla al enviar.
- **Bandeja** (cap 14): Principal, Otras, Más tarde y Borradas.
- **Inicio**: «Buenos días», recientes, Mis tareas (asignadas, hoy y vencido,
  lista personal) y tarjetas configurables.
- **Documentos** (cap 16): páginas anidadas, portada, compartir en la web con
  una franja de aviso, estado del documento, vincular a tareas, insertar
  enlaces con vista previa.
- **Hojas de horas** (cap 22): semana por persona, todas las hojas y
  aprobaciones, con relleno rápido («tareas de la semana pasada»).
- **ClickApps** (cap 21): módulos que se prenden por espacio. Los que importan
  aquí: tiempo total en el estado, advertencia de tarea incompleta, comentarios
  asignados, ¿quién está en línea?, ID de tarea personalizados, límites de
  trabajo en curso, reprogramación de dependencias, duraciones estimadas.
- **Búsqueda y comandos** (cap 17): ⌘K busca y ejecuta («tema» → «Cambia el
  tema a modo oscuro»), con chips por tipo, búsqueda en Gmail y Drive, acciones
  por fila y un consejo al pie.
- **Atajos** (cap 18): diálogo por secciones (global, navegación, editor,
  ficha, vistas…); T crea una tarea desde cualquier lado, ⇧S cambia el estado.
- **Aspecto** (cap 19, 20): claro, oscuro o automático con miniaturas; diez
  colores de acento; menú lateral configurable (qué apps se ven, sólo íconos o
  con etiqueta, orden de las secciones).
- **Venta**: al tocar un límite abre una ventana para pasar a Business con el
  precio y la tarjeta guardada (cap 15). Business cuesta 25 US$ por usuario al
  mes (17 US$ si es anual).

---

## 1. (a) Funciones que nos faltan y valdría la pena copiar

### Datos y campos

**A17 · Estados con grupo: abierto, hecho o cerrado**
- ClickUp: cada estado pertenece a Activo, Hecho o Cerrado (cap 24). De ahí
  salen los vencidos, el ✓ de la ficha, «mostrar tareas cerradas» y el avance.
- Hoy: «terminado» se adivina por la etiqueta de la opción (completado, hecho,
  cerrado…) en Mi trabajo y en el aviso al cerrar (`closeGuard.ts`). Si alguien
  llama «Pagado» a su estado final, la app no lo sabe.
- Propuesta: al editar las opciones del campo que hace de estado, elegir su
  grupo. Lo usan Mi trabajo, los vencidos (lo cerrado no se pinta en rojo), el
  aviso al cerrar, un filtro «sólo abiertos», los tableros («abiertos contra
  cerrados»), las automatizaciones («cuando se cierra») y el portal.
- **Impacto alto · esfuerzo mediano · Pantalla**: editor de opciones del campo
  (menú de la columna → Editar campo) y todo lo que hoy lee «terminado».

**A18 · Tiempo en cada estado**
- ClickUp: ClickApp «Tiempo total en el estado».
- Hoy: la actividad registra cada cambio de estado, pero nadie suma.
- Propuesta: un bloque en la ficha («3 d en Revisión, antes 1 d en Nuevo»), una
  columna calculada y un widget de tablero «tiempo promedio por estado» para ver
  dónde se atasca el trabajo (ventas, mesa de ayuda, producción).
- **Impacto alto · esfuerzo mediano · Pantalla**: ficha (pestaña Actividad o
  bloque del diseño), tabla y tableros.

**A19 · Aviso al cerrar con pendientes**
- ClickUp: «Advertencia de tarea incompleta» (subtareas abiertas, checklists
  sin resolver).
- Hoy: el aviso al cerrar (`closeGuard.ts`) sólo mira las dependencias.
- Propuesta: sumar checklists sin terminar y subtareas abiertas al mismo
  diálogo («Quedan 2 ítems del checklist. ¿Cerrar igual?»).
- **Impacto medio · esfuerzo chico · Pantalla**: ficha, tabla y kanban (todo
  pasa por `useUpdateRecord`).

**A20 · Enlaces con vista previa**
- ClickUp: pegar un enlace en un documento lo muestra como tarjeta (cap 16), y
  la ficha tiene «Añadir un enlace» con Figma, GitHub, Drive y otros.
- Hoy: el enlace se ve como texto.
- Propuesta: tarjeta con título, imagen y favicon en comentarios, descripción
  y campo URL; un enlace a un registro de la app se ve como mini ficha. El
  servidor busca la vista previa con los guardias anti-SSRF que ya existen.
- **Impacto medio · esfuerzo mediano · Pantalla**: comentarios, descripción y
  campo URL.

### Vistas

**B9 · Bandeja «Sin fecha» y «Vencidos» en el calendario**
- ClickUp: a la derecha del calendario, pestañas verticales «0 Sin programar ·
  36 Atrasadas» (cap 04); se arrastran al día.
- Hoy: el Gantt ya tiene «Sin programar (n)»; el calendario no.
- Propuesta: el mismo panel en el calendario, con arrastrar al día o a la hora,
  y deshacer.
- **Impacto medio-alto · esfuerzo chico · Pantalla**: vista Calendario.

**B10 · Vista «Actividad» de la lista**
- ClickUp: «Actividad» es un tipo de vista (cap 05).
- Hoy: la actividad vive en cada ficha y la auditoría en Ajustes.
- Propuesta: una pestaña con lo que cambió en la lista, filtrable por persona,
  campo y fecha, con «abrir la ficha».
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: pestañas de vistas de
  la lista.

**B11 · Portada de la carpeta y vista de varias listas**
- ClickUp: la «Panorámica» del espacio junta listas, documentos y marcadores, y
  «Todas las tareas» muestra las tareas de todas las listas agrupadas por lista
  y estado.
- Hoy: Mi trabajo junta lo asignado a la persona; no hay una vista que junte
  varias listas.
- Propuesta: al abrir una carpeta, una portada con sus listas (responsable,
  fechas y avance: ver I12) y una tabla con los campos comunes de todas sus
  listas (nombre, estado, persona, fecha).
- **Impacto medio · esfuerzo grande** (consultas entre listas con campos
  distintos) **· Pantalla**: carpeta del menú lateral.

Ya en el banco y confirmados por ClickUp: **B3 · Mapa** y **B6 · Árbol y mapa
mental** (ClickUp los tiene en el catálogo; no cambia su prioridad).

### Trabajo en equipo

**C11 · Comentarios asignados**
- ClickUp: ClickApp «Comentarios asignados» y una entrada propia en el inicio.
- Hoy: los comentarios tienen menciones y reacciones, pero no se asignan.
- Propuesta: en un comentario, «Asignar a…» y «Resolver»; queda en Mi trabajo
  de esa persona hasta resolverlo. Sirve para revisiones con el cliente y
  pedidos chicos que no merecen un registro.
- **Impacto medio-alto · esfuerzo mediano · Pantalla**: comentarios de la
  ficha y Mi trabajo.

**C12 · Avisos con «Más tarde» y «Borrados»**
- ClickUp: bandeja con Principal, Otras, Más tarde y Borradas (cap 14).
- Hoy: la campana tiene Todos y Sin leer, y «Marcar todo leído».
- Propuesta: posponer un aviso (una hora, mañana, la semana que viene),
  quitarlo sin perderlo, y separar lo que te mencionan de lo automático.
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: campana
  (`NotificationInbox.tsx`).

**C13 · Historial de la descripción**
- ClickUp: «Historial de descripciones» en el menú de la tarea (cap 09).
- Hoy: no hay versiones de los textos largos.
- Propuesta: versiones con fecha y autor, comparar y «Restaurar».
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: ficha, campos de
  texto enriquecido.

**C14 · Quién está viendo la ficha**
- ClickUp: ClickApp «¿Quién está en línea?».
- Hoy: el tiempo real refresca los datos, pero no muestra a las personas.
- Propuesta: avatares en la barra de la ficha («Ana también está aquí») y un
  aviso si alguien está editando el mismo campo.
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: barra de la ficha.

Ya en el banco: **C7 · Documentos / wiki** (ClickUp muestra lo que conviene:
páginas anidadas, portada, compartir en la web con franja de aviso, estado del
documento y vínculo a un registro), **C9 · Sprints** y **C10 · Metas** (la
cuenta del usuario no los usa).

### Clientes y canales

**D10 · Correo hacia una lista o un registro**
- ClickUp: «Correo electrónico a lista» y «Agregar comentarios por correo»
  (cap 09, 23): cada lista y cada tarea tienen una dirección; lo que llega crea
  la tarea o queda como comentario.
- Hoy: la mesa de ayuda lee un buzón propio por lista (con contraseña de
  aplicación).
- Propuesta: una dirección de la app por lista y por registro, sin configurar
  buzón. Pide recibir correo en un dominio de la plataforma.
- **Impacto medio-alto · esfuerzo grande · Pantalla**: Configurar lista →
  Correo, y la ficha (dirección para responder).

### Automatizaciones

**E8 · Recetas de un clic**
- ClickUp: sin automatizaciones, el panel ofrece «Asignación automática:
  Agregar persona», «Seguimiento automático», «Resumen semanal», «Iniciar
  desde un webhook» y «Cuando llega un correo» (cap 12); con automatizaciones,
  las deja abajo como «Sugerencias».
- Hoy: «Aún no hay automatizaciones», crear a mano o con la IA.
- Propuesta: cuatro a seis recetas según los campos de la lista (con Persona:
  repartir por turno; con fecha: avisar un día antes; con estado: avisar al
  cerrar…). Se activan sin abrir el editor y quedan editables.
- **Impacto medio · esfuerzo chico · Pantalla**: Automatizaciones de la lista
  (estado vacío y al pie).

### Inteligencia artificial

**F8 · «Describe la vista y la armo»**
- ClickUp: el buscador de «+ Vista» dice «Busca o describe tu vista» (cap 05).
- Hoy: el asistente ya crea vistas y E7 hace lo mismo con las automatizaciones.
- Propuesta: el mismo campo en «Crear vista nueva» («vencidos de esta semana
  por vendedor, en kanban»).
- **Impacto medio · esfuerzo chico · Pantalla**: pestañas de vistas → Crear
  vista nueva.

### Integraciones

Ya en el banco, con más prioridad: **G5 · Importador de ClickUp**. Tu propia
cuenta tiene «Anualidades LIC» con 2.163 tareas y «Anualidades» con campos de
moneda, selección, teléfono y sitio web: es el caso de prueba ideal y el
argumento para quien llega desde ClickUp.

### Plataforma y negocio

**I11 · Hoja de horas semanal con aprobación**
- ClickUp: «Mi hoja de horas», «Todas las hojas» y «Aprobaciones»; la semana
  con tareas en filas y días en columnas, y relleno rápido (cap 22).
- Hoy: registro de tiempo por registro, cronómetro y «Exportar tiempo
  registrado».
- Propuesta: una pantalla semanal por persona sobre el mismo registro de
  tiempo; enviar la semana a aprobar con el módulo de aprobaciones; total
  facturable por cliente.
- **Impacto alto** (agencias y servicios) **· esfuerzo mediano · Pantalla**: Mi
  trabajo → «Mi semana», y una vista de horas para quien aprueba.

**I12 · Datos de la lista: responsable, fechas y avance**
- ClickUp: la tabla de listas del espacio muestra color, avance, inicio, fin,
  prioridad y responsable; el menú tiene «Información de la lista» y la vista
  puede «fijar la descripción» arriba.
- Propuesta: responsable y fechas de la lista, una barra de avance (con A17) y
  la descripción fijada arriba de la vista, como instrucciones para el equipo.
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: Configurar lista, menú
  lateral y encabezado de la vista.

**I13 · Mejorar de plan en el momento**
- ClickUp: al tocar un límite abre una ventana con lo que trae el plan
  siguiente, el precio mensual o anual, la tarjeta guardada y «Confirmar
  mejora» (cap 15).
- Hoy: `PlanModuleNotice` dice «Tu plan no incluye…» y «Ver planes», que lleva
  a otra pantalla.
- Propuesta: la ventana en el lugar, con lo que se desbloquea, la comparación y
  el pago con el medio que ya existe (Mercado Pago, Wompi o PayPal); si quien
  la ve no administra, «Pedírselo al administrador» con un clic.
- **Impacto alto** (ingresos) **· esfuerzo chico-mediano · Pantalla**: todo
  límite de plan (registros, módulos, IA).

---

## 2. (b) Detalles visuales y de experiencia

Lo que hace que ClickUp «se sienta» pulido, contra lo que dice el código de
Imagina Base. No se abrió Imagina Base en el navegador: conviene mirar cada
punto en pantalla antes de elegirlo.

**K1 · Esqueletos de carga con la forma de cada vista**
- ClickUp: el Gantt carga con barras grises donde irán las barras (cap 06).
- Hoy: el kanban, el calendario y el Gantt dicen «Cargando…».
- **Impacto medio · esfuerzo chico · Pantalla**: todas las vistas.

**K2 · Estados vacíos con acción en toda la app**
- ClickUp: ícono o ilustración chica, una línea y un botón de color («Agregar
  un documento», «Marca tu documento con una estrella…», Metas con una maqueta
  del resultado).
- Hoy: existe `components/ui/empty-state.tsx`, pero lo usan 10 archivos y unos
  99 archivos tienen textos sueltos como «No hay…» o «Todavía no hay…».
- Propuesta: pasar esas pantallas al componente, con una acción siempre que se
  pueda y mini ilustraciones del kit de Aprende.
- **Impacto medio · esfuerzo mediano** (es un barrido) **· Pantalla**: toda la
  app.

**K3 · El estado como protagonista en la ficha**
- ClickUp: píldora sólida del color del estado, flecha «siguiente estado» y ✓
  para cerrar (cap 08, 10).
- Propuesta: lo mismo arriba de la ficha (el ✓ necesita A17).
- **Impacto medio · esfuerzo chico · Pantalla**: encabezado de la ficha.

**K4 · Ficha más limpia**
- ClickUp: «Ocultar campos vacíos (3)», título y fechas fijos al bajar, favicon
  junto al sitio web y botón copiar al pasar el mouse (cap 10).
- Hoy: la ficha muestra todos los campos, también los vacíos; ya tiene íconos
  por tipo y «Copiar».
- **Impacto medio · esfuerzo chico · Pantalla**: ficha.

**K5 · Elegir el tema viéndolo**
- ClickUp: Claro, Oscuro y Automático con miniaturas (cap 19).
- Hoy: un interruptor en el menú de la persona alterna claro y oscuro;
  «sistema» sólo vale si nunca se tocó, y se guarda por dispositivo.
- Propuesta: los tres modos con miniatura, guardados en la cuenta.
- **Impacto bajo-medio · esfuerzo chico · Pantalla**: menú de la persona y
  Preferencias.

**K6 · Menú lateral a tu gusto**
- ClickUp: elegir qué módulos se ven, «sólo íconos» o «íconos y etiquetas», y
  ordenar u ocultar secciones (Personalizar → Navegación y Secciones).
- Hoy: «Más usadas», favoritos agrupables y carpetas que se mueven; en el
  celular ya se arma la barra de abajo.
- Propuesta: lo mismo en el computador (por ejemplo, esconder Tienda o Agenda
  si la empresa no las usa).
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: menú lateral.

**K7 · Menús contextuales ordenados**
- ClickUp: una fila de botones arriba (Copiar enlace · Copiar ID · Pestaña
  nueva), grupos con separador, lo destructivo al final y un botón de color
  «Uso compartido y permisos» al pie (cap 09, 23).
- **Impacto bajo-medio · esfuerzo chico · Pantalla**: menú de la fila, de la
  lista y de la ficha.

**K8 · Una paleta ⌘K más rica**
- ClickUp: chips por tipo, comandos mezclados con los resultados, acciones por
  fila (abrir al lado, pestaña nueva, copiar enlace), antigüedad («hace 4
  sem») y un consejo al pie (cap 17).
- Hoy: busca listas, registros y tableros, «Ir a» y algunas acciones.
- Propuesta: sumar comandos («modo oscuro», «nuevo registro en…», «invitar a
  alguien»), chips y acciones por fila.
- **Impacto medio · esfuerzo chico · Pantalla**: `GlobalCommandPalette.tsx`.

**K9 · Atajos para trabajar sin mouse**
- ClickUp: T crea una tarea desde cualquier pantalla; en la ficha ⇧S estado,
  ⇧A persona, ⇧D fecha, ⇧M comentario y ⇧T subtarea; L, B y C cambian de vista
  (cap 18).
- Hoy: ⌘K, ?, g + letra, los atajos de la tabla y del calendario, y J/K en la
  ficha.
- **Impacto medio · esfuerzo chico · Pantalla**: ficha, vistas y
  `ShortcutsDialog.tsx` (por secciones).

**K10 · Gantt que guía la vista**
- ClickUp: en las filas cuya barra quedó fuera de la pantalla aparece «‹» o «›»
  y un clic la trae; número de semana (W50) y fines de semana rayados (cap 07).
- **Impacto bajo-medio · esfuerzo chico · Pantalla**: Gantt.

**K11 · Aviso visible de «esto es público»**
- ClickUp: franja de color arriba del documento: «Se comparte en la web», con
  Ver, Copiar y Ajustes (cap 16).
- Propuesta: la misma franja en una lista con enlace público, un tablero
  compartido o un formulario publicado.
- **Impacto medio** (evita sustos) **· esfuerzo chico · Pantalla**: vista de la
  lista y tableros.

**K12 · Respetar «reducir movimiento»**
- ClickUp: tiene un modo sin animaciones.
- Hoy: sólo algunas ilustraciones respetan `prefers-reduced-motion`.
- Propuesta: una regla global y la opción en Preferencias.
- **Impacto bajo · esfuerzo chico · Pantalla**: toda la app.

**K13 · Ícono de color por tipo de vista**
- ClickUp: cada tipo de vista tiene su color en las pestañas y en «+ Vista»
  (tablero azul, calendario naranja, Gantt rojo, actividad celeste).
- Hoy: las pestañas de vistas llevan íconos grises.
- **Impacto bajo · esfuerzo chico · Pantalla**: pestañas de vistas y «Crear
  vista nueva».

**K14 · Fijar datos desde la tarjeta del kanban**
- ClickUp: la tarjeta muestra íconos vacíos de fecha, prioridad y etiqueta;
  un clic fija el dato sin abrir la ficha.
- Hoy: la tarjeta muestra los campos elegidos como «etiqueta: valor»; para
  cambiarlos se abre la ficha.
- **Impacto medio · esfuerzo chico-mediano · Pantalla**: kanban.

(K13 y K14 salieron de comparar las capturas con Imagina Base en pantalla,
2026-12-15: tabla, kanban, calendario y ficha.)

**Densidad, colores e íconos: lo que ClickUp hace bien y ya tenemos.** Filas de
unos 32 px, separadores muy suaves, opciones de selección como píldoras de
color sólido, columnas del tablero teñidas con el color de su estado (cap 03),
íconos de trazo fino y un solo color de acento. Imagina Base ya tiene
densidades (chica, compacta, cómoda, grande), columnas teñidas en el kanban,
íconos por tipo de campo, modo oscuro y la marca de cada empresa. La diferencia
está en la constancia: K1, K2 y K7 la cierran.

---

## 3. (c) Lo que hacemos igual o mejor

- **Gantt**: línea base, reprogramar en cadena, «Sin programar», hitos y PDF.
  En el plan gratis de ClickUp el Gantt tiene usos contados (el plan Core
  promete «Diagramas de Gantt ilimitados»).
- **Kanban**: carriles, totales por columna, límites con aviso, campos
  obligatorios al mover, columnas plegables y teñidas.
- **Ficha diseñada**: cada lista diseña su ficha; la de ClickUp es igual para
  todas las listas (sólo se ordenan y ocultan campos).
- **Automatizaciones**: ramas, «si este paso falla», preguntarle a la IA,
  «cuenta la automatización en palabras», carpetas e historial de ejecuciones.
  ClickUp es «desencadenante → acción» y limita las ejecuciones por plan.
- **Formularios**: lógica y saltos, puntaje, pagos, conversiones en Google Ads,
  Meta, TikTok y otros, temas y widget de contacto. El de ClickUp es simple.
- **Lo que ClickUp no tiene**: portal del cliente, documentos PDF y firma
  electrónica, cobros y suscripciones, agenda de citas, tienda, WhatsApp, mesa
  de ayuda con SLA, aprobaciones de varios pasos, campos condicionales,
  fórmulas y botones, duplicados y fusión con aviso al crear.
- **Tableros**: estilos, PDF como informe, enlace público y envío por correo.
  En la cuenta Free de ClickUp, los tableros piden pagar (cap 15).
- **Igual**: paleta ⌘K, atajos con «?», favoritos, Mi trabajo, «Recordarme»,
  anterior y siguiente en la ficha (J/K), modo oscuro, densidad, papelera,
  vistas guardadas o con guardado automático, plantillas de lista y registro.
- **IA**: el asistente propone y aplica con vista previa, MCP con OAuth y
  agentes. Brain de ClickUp viene con el plan Business y en la cuenta está
  apagado.
- **Para Latinoamérica**: español neutro, formatos de números y fechas, pesos,
  festivos por país y pasarelas locales. ClickUp cobra en dólares por usuario.

**Qué no copiar** (ya en `docs/ideas.md` §7, «No recomendado por ahora»): chat
interno, pizarras y grabación de pantalla (Clips). Tampoco las llamadas
(SyncUp), el bot de apuntes de reuniones, una tarea en varias listas (choca con
el modelo de listas con campos propios), los diez colores de acento por persona
(la marca es de la empresa) ni las 2.071 plantillas (cantidad sobre calidad).

---

## 4. Mi top 10 recomendado

Ordenado por lo que rinde cada día de trabajo, no sólo por el impacto.

| # | Idea | Impacto | Esfuerzo | Por qué primero |
|---|---|---|---|---|
| 1 | **A17 · Estados con grupo** | alto | mediano | Arregla «terminado» en toda la app y es la base de A18, I12, K3 y el ✓. |
| 2 | **I13 · Mejorar de plan en el momento** | alto | chico-mediano | Convierte cada límite en una venta: impacto directo en ingresos. |
| 3 | **B9 · «Sin fecha» y «Vencidos» en el calendario** | medio-alto | chico | Ya existe en el Gantt: se reusa. |
| 4 | **K1 + K2 · Esqueletos y estados vacíos** | medio | chico-mediano | Lo que más cambia la sensación de app terminada. |
| 5 | **A18 · Tiempo en cada estado** | alto | mediano | Muestra dónde se atasca el trabajo; los datos ya están en la actividad. |
| 6 | **E8 · Recetas de un clic** | medio | chico | Más gente usando automatizaciones desde el primer día. |
| 7 | **K3 + K4 · Ficha más limpia, con el estado arriba** | medio | chico | La pantalla que más se usa. |
| 8 | **I11 · Hoja de horas semanal con aprobación** | alto | mediano | Completa el paquete Agencias (registro de tiempo y aprobaciones ya existen). |
| 9 | **C11 · Comentarios asignados** | medio-alto | mediano | Revisiones y pedidos chicos sin crear registros. |
| 10 | **G5 · Importador de ClickUp** (ya en el banco) | alto | mediano | Trae clientes de ClickUp; tu cuenta sirve de prueba. |

Arreglos chicos para meter en cualquier versión: **A19** (aviso al cerrar con
pendientes), **F8** (describir la vista), **K8** (comandos en ⌘K), **K9**
(atajos de la ficha) y **K11** (franja de «es público»).
