# Banco de ideas — Imagina Base

> **Para qué sirve.** Reúne todas las ideas que todavía no se hicieron y que el
> usuario **no descartó**, para retomarlas cuando surja la necesidad o cuando
> pida ideas otra vez. Pedido del usuario (2026-10-26): "coloca todas las ideas
> posibles que yo no haya descartado totalmente para hacerlas en un futuro
> cuando te vuelva a pedir ideas".
>
> **Reglas de mantenimiento**
> - Cuando el usuario pida ideas, **empezar por aquí**: proponer desde este
>   documento (y sumar lo nuevo que aparezca), no desde cero.
> - Al hacer una idea, **sacarla** de aquí y anotarla en `CLAUDE.md` §5.
> - Si el usuario descarta una, moverla a «Descartado por el usuario» con la
>   fecha y sus palabras; esas **no se vuelven a proponer**.
> - El detalle de cada opción con código (A1, D5…) está en
>   `docs/estudio-funcionalidades-2026-10.md`, junto con el valor, el esfuerzo
>   y quién la tiene en la competencia.
>
> Última revisión: 2026-12-15 (v0.1.501): se sumaron las ideas del análisis
> de ClickUp (A17-A20, B9-B11, C11-C14, D10, E8, F8, I11-I13 y el área K de
> diseño y experiencia); el detalle está en `docs/analisis-clickup.md`.

---

## 0. Elegido el 2026-11-18 (plan para estabilizar y mejorar)

El usuario pidió "estabilizar y mejorar la app" y aprobó todo el plan ("Ok, has
todos los que propones"): v0.1.435 a v0.1.440 de estabilidad (hechas; detalle
en `CONTINUIDAD.md` §10) y después estos módulos, que salen de este banco al
publicarse: **G2** en parte (la API con tokens salió en v0.1.441, los webhooks
de eventos en v0.1.442 y la app de n8n en v0.1.443; quedan Make y Zapier),
**E1 + E2** («buscar registros», «crear o actualizar por un dato» y
«cuando se agrega un comentario» salieron en v0.1.444; «cuando un registro
empieza a cumplir una condición», «cuando se sube un archivo», «avisar en la
app», «asignar por turno» y «copiar a otra lista» en v0.1.455, y «preguntarle a
la IA» en v0.1.460, junto con E3 —varias ramas «según el valor de…» y «si este
paso falla» con reintentos—; de E3 quedan los subflujos), **A14** (duplicados y fusionar: salió en v0.1.445), **D6**
(firma electrónica: salió completa en v0.1.446, v0.1.447 —automatizaciones,
portal, verificar con el archivo y asistente/MCP— y v0.1.448 —el código por SMS
o WhatsApp—) y **G8** (facturación DIAN: el usuario la dejó para después el
2026-11-19 —"Ok dejalo para después"—; sigue en §1) e **I3** (modo agencia: salió completo entre
v0.1.449 y v0.1.454 —consola de la agencia y acceso con rastro, su marca en
sus clientes, sus planes con pagos a mano, en línea y con débito automático, y
el cobro de la plataforma a la agencia por las empresas que maneja—).

---

## 1. Pospuesto por el usuario (fase 4, 2026-10-26)

Eran parte de la fase 4 «Hacia afuera». El usuario eligió sólo la agenda de
citas (D5) y pidió guardar el resto para después.

| Idea | Qué es | Qué hay hoy | Decisiones pendientes |
|---|---|---|---|
| **G2 · Apps oficiales en Make y Zapier** | Disparadores y acciones de Imagina Base en esos catálogos. | API REST con tokens (v0.1.441), webhooks de eventos firmados (v0.1.442) y la app de n8n (v0.1.443). | Make y Zapier piden cuentas de desarrollador del usuario y pasan revisión. Publicar la de n8n en npm (secreto `NPM_TOKEN`) y pedir su verificación. |
| **G8 · Facturación electrónica DIAN** | Factura y nota crédito desde la ficha con los ítems existentes, vía un proveedor autorizado. Vuelven el CUFE, el XML y el PDF validado. Después: México (CFDI), Perú, Ecuador y Chile. | «Factura (no electrónica)» en PDF (v0.1.290). | Proveedor (Factus, Alegra, Siigo, The Factory HKA…); cuenta por empresa (recomendado). Hacen falta credenciales de prueba para probar de verdad. |

---

## 2. Próximas oleadas propuestas en el estudio

**Oleada 5 · Canales y celular** — el usuario la aprobó el 2026-10-26 SIN F3:
H1 + H3 (PWA, push y escáner), D2 + E5 (mesa de ayuda por correo con SLA) y
D3 (WhatsApp oficial) pasan a la fase 5 y salen de este banco al publicarse.
**F3 · De documento a registro** quedó aquí, pospuesto por el usuario ("lo
dejaría en ideas"): subir o reenviar una factura, un RUT o una orden de
compra y que la IA cree o actualice el registro, con pantalla de revisión.

**Oleada 6 · Crecer** — el usuario eligió el 2026-10-26 SÓLO **E6 · Agentes de
IA** para la fase 6 ("por el momento solo me interesaría la de Agentes de IA,
los otros por el momento ponlos en ideas"); E6 se publicó en v0.1.317. Quedan
aquí, pospuestos:
- **I1 · Interfaz en inglés y portugués.** La pieza de traducción ya existe
  (`lib/i18n.ts`, ~7.000 textos marcados en la interfaz, hoy sólo español).
  Falta traducir todo (también errores del API, correos, portal, páginas
  públicas, PDF, plantillas y el asistente) e idioma por persona con default
  por empresa. Costo que queda: cada texto nuevo en tres idiomas. Decisión
  pendiente: quién revisa las traducciones (conviene un nativo para el
  portugués).
- **G5 · Importadores de Notion, ClickUp, Trello y monday.** Airtable salió
  en v0.1.458 (base completa con vínculos, opciones y adjuntos, por token de
  la persona): estos pueden reusar su forma (leer → revisar → importar en
  segundo plano) y el mapeo de tipos.

**Oleada 7 · el usuario eligió el 2026-10-26 sólo «Empezar fácil»**, ampliado
con guías y recorridos interactivos, centro de ayuda y novedades (F7 + I7 +
I9 se publicaron en v0.1.318-v0.1.320 y salieron de este banco). Siguen aquí, sin
elegir: lo que queda de E3 (los subflujos) y G4 (la «IA en el día a día» —F1, F2 y pedir
al agente desde la ficha o en lote— salió en v0.1.456; E7, «Describe la automatización y la
armo», salió en v0.1.463)
(calendario en dos sentidos).

---

## 3. Todas las ideas pendientes, por área

Valor y esfuerzo según el estudio (S < M < L < XL).

### A. Datos y campos
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| A10 · Campo Firma (dibujar la firma en la ficha, un formulario o el portal) | medio · S-M | Ver D6. **En parte hecho en v0.1.355**: un formulario público pide una firma con el dedo o el mouse (se guarda como imagen en un campo de archivos). Queda firmar desde la ficha y el portal. |
| A11 · Ubicación / dirección con autocompletado, latitud y longitud | medio · M | Base de B3 (mapa). OpenStreetMap o la clave de Google de cada empresa. |
| A12 · Código de barras / QR como campo | medio · S | Con H3 se escanea con la cámara. **En parte hecho en v0.1.344**: cada registro tiene su QR (enlace o el valor del campo «Código»), con etiquetas en PDF y variables para correos y documentos. Lo que queda es un tipo de campo que dibuje el código de barras (EAN/Code 128) dentro de la tabla. |
| A13 · Moneda múltiple con conversión y tasa del día | medio · M | |
| A15 · Etiquetas compartidas entre listas | medio · S-M | |
| A16 · Punto de restauración de una lista («volver a como estaba ayer») | medio · M | Hoy hay copias del servidor y de una empresa, y deshacer de ediciones masivas. |
| A17 · Estados con grupo (abierto, hecho o cerrado) en las opciones del campo de estado | alto · M | De ClickUp. Hoy «terminado» se adivina por la etiqueta de la opción (`closeGuard.ts`, Mi trabajo). Base de A18, I12 y K3. |
| A18 · Tiempo en cada estado (bloque en la ficha, columna y widget de tablero) | alto · M | De ClickUp. Los cambios de estado ya están en la actividad. |
| A19 · Aviso al cerrar con checklists sin terminar y subtareas abiertas | medio · S | De ClickUp. Hoy `closeGuard.ts` sólo mira las dependencias. |
| A20 · Enlaces con vista previa (comentarios, descripción y campo URL) | medio · M | De ClickUp. Con los guardias anti-SSRF de salida. |

### B. Vistas
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| B3 · Mapa (pines por estado) | medio · M | Necesita A11. |
| B6 · Árbol y mapa mental | bajo-medio · M | |
| B7 · Vista de lista compacta tipo gestor de tareas | medio · S-M | |
| B8 · Interfaces o páginas de app por rol | alto · XL | El editor de la ficha y el de tableros son media base. |
| B9 · Bandeja «Sin fecha» y «Vencidos» en el calendario (arrastrar al día) | medio-alto · S | De ClickUp. El Gantt ya tiene «Sin programar». |
| B10 · Vista «Actividad» de la lista (lo que cambió, filtrable) | medio · S-M | De ClickUp. Hoy la actividad está en cada ficha y la auditoría en Ajustes. |
| B11 · Portada de la carpeta y vista de varias listas (campos comunes) | medio · L | De ClickUp («Panorámica» y «Todas las tareas»). Pide consultas entre listas. |

### C. Trabajo en equipo
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| C7 · Documentos / wiki del workspace, publicables | medio-alto · L | Reusa el editor de la descripción. |
| C8 · Revisión sobre archivos (comentar un punto de una imagen o un PDF; aprobar desde el portal) | medio (agencias) · M | |
| C9 · Sprints (puntos, burndown) | bajo-medio · M | Nicho de software. |
| C10 · Metas con avance automático desde los registros | medio · M | Existe la plantilla OKR. |
| C11 · Comentarios asignados («Asignar a…» y «Resolver»; quedan en Mi trabajo) | medio-alto · M | De ClickUp. |
| C12 · Avisos con «Más tarde» (posponer) y «Borrados»; menciones aparte de lo automático | medio · S-M | De ClickUp. Hoy la campana tiene Todos y Sin leer. |
| C13 · Historial de la descripción (versiones y restaurar) | medio · S-M | De ClickUp. |
| C14 · Quién está viendo la ficha (avatares en la barra) | medio · S-M | De ClickUp. El tiempo real ya existe. |

### D. Clientes y canales
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| D1 · El correo de cada registro (Gmail/Outlook de cada persona en la ficha) | alto (CRM) · L | Opt-in por persona; sólo hilos con contactos de la lista. |
| D8 · Encuesta NPS / satisfacción de un clic | medio · S-M | **En parte hecho en v0.1.355**: los formularios tienen la escala NPS (0 a 10) y la matriz para calificar varios aspectos. Queda responder con un clic desde el correo (cada número es un enlace). |
| D9 · Seguimientos 1 a 1 desde una vista | medio · M | Choca con ADR-S18: sólo con correo propio y con límites. |
| D10 · Correo hacia una lista o un registro (una dirección propia, sin configurar buzón) | medio-alto · L | De ClickUp. Pide recibir correo en un dominio de la plataforma; hoy la mesa de ayuda lee un buzón por lista. |

### E. Automatizaciones
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| E3 · Subflujos (una automatización que llama a otra, con sus datos) | medio · M | **Lo demás de E3 salió en v0.1.460**: «Según el valor de…» (varias ramas) y «Si este paso falla» (detener, seguir, reintentar hasta 3 veces u otros pasos). E2 salió completa: «Preguntarle a la IA» también en v0.1.460. |
| E4 · Scripts en JavaScript aislado | medio-bajo · L | Necesita un sandbox serio. |
| E8 · Recetas de un clic en la pantalla de automatizaciones, según los campos de la lista | medio · S | De ClickUp. Se activan sin abrir el editor y quedan editables. |

### F. Inteligencia artificial
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| F3 · De documento a registro | alto · M | Pospuesto por el usuario al armar la fase 5 (2026-10-26). Los campos con IA ya leen PDF; reenviar por correo depende de D2. |
| F4 · Preguntas sobre los datos que arman el widget del tablero | medio · M | |
| F5 · Notas de voz a texto | medio · M | |
| F6 · Búsqueda por significado (embeddings, pgvector) | medio · L | |
| F8 · «Describe la vista y la armo» en Crear vista nueva | medio · S | De ClickUp. El asistente ya crea vistas; E7 hace lo mismo con las automatizaciones. |

### G. Integraciones y ecosistema
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| G2, G8 | — | Ver §1 (pospuestos). |
| G4 · Google Calendar / Outlook sincronizado en los dos sentidos | medio-alto · M | **En parte hecho en v0.1.350**: en la agenda de citas, mover o borrar el evento en el calendario de quien atiende mueve o cancela la cita. Falta para la vista Calendario de cualquier lista. |
| G5 · Importadores (Notion, Trello, monday) | alto · M c/u | **Airtable salió en v0.1.458**; quedan estos tres. Excel con varias hojas ya existe (v0.1.299). El de ClickUp lo descartó el usuario (ver §8). |
| G7 · Sincronizar PostgreSQL y MySQL | medio · M | Como la de SQL Server. |
| G9 · Contabilidad (Siigo, Alegra, World Office, QuickBooks, Xero) | medio-alto · M c/u | |
| G10 · Más pasarelas (ePayco, PayU, Bold, Stripe fuera de Colombia, Nequi directo) | medio · S-M c/u | Hoy: Mercado Pago, Wompi y PayPal. |
| G11 · Más tiendas (Mercado Libre, Shopify, Tiendanube) | alto (comercio) · L c/u | Reusa el motor de WooCommerce. |
| G12 · Avisos a Google Chat y Discord | bajo-medio · S c/u | Slack y Microsoft Teams ya existen (Teams desde v0.1.348). |
| G13 · OneDrive / SharePoint y Dropbox como almacenamiento | medio · M | S3 y Google Drive ya existen. |
| G14 · Enriquecimiento y validación (datos por dominio, email que existe) | bajo-medio · M | |
| G15 · Días hábiles y festivos por país en todo | medio · S | **En parte hecho en v0.1.349 y v0.1.467**: la agenda de citas y el horario laboral de la empresa (Ajustes → Horario laboral, que usan las esperas de las automatizaciones) usan los festivos de 33 países. El SLA de la mesa de ayuda también lo usa desde v0.1.469 («Usar el horario laboral de la empresa»). Falta en las fórmulas de días hábiles (`SUMAR_DIAS_HABILES`, sólo Colombia) y en las fechas relativas de las plantillas de registro. |

### H. Celular
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| H2 · Sin conexión (capturar sin señal y sincronizar al volver) | medio-alto · L | |
| H4 · Foto y ubicación al cargar | medio · S-M | |
| H5 · Apps nativas iOS/Android | medio · XL | Sólo después de la PWA y si los clientes lo piden. |

### I. Plataforma, administración y negocio
| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| I1 · Interfaz en inglés y portugués | alto · L | Pospuesto por el usuario al armar la fase 6. `lib/i18n.ts` ya existe. |
| I2 · SSO corporativo (Google Workspace, Entra, SAML, OIDC) y SCIM | medio · M | |
| I4 · Cobro por usuario y complementos (más IA, correos, almacenamiento) | medio · M | |
| I5 · Cupones, pruebas gratis y referidos | medio · M | |
| I6 · Copia automática de cada empresa a SU Drive o S3 | medio · S-M | Hoy existen el almacenamiento propio y la exportación de una empresa. |
| I8 · Métricas de uso para el operador | medio · M | |
| I9 · Página de estado pública (la franja de avisos ya existe desde v0.1.319) | bajo-medio · S | |
| I11 · Hoja de horas semanal por persona, con aprobación | alto · M | De ClickUp. Reusa el registro de tiempo y las aprobaciones; completa el paquete Agencias. |
| I12 · Datos de la lista: responsable, fechas, avance y descripción fijada arriba de la vista | medio · S-M | De ClickUp. El avance necesita A17. |
| I13 · Mejorar de plan en el momento (ventana con lo que se desbloquea, precio y pago) | alto · S-M | De ClickUp. Hoy `PlanModuleNotice` dice «Tu plan no incluye» y lleva a «Ver planes». |

### J. Reportes
Las cuatro salieron: comparar períodos y el pronóstico de ventas (J2, J3) en
v0.1.462, los informes con bloques de varias listas (J1) en v0.1.464 y el
estado de cuenta del cliente con la tabla de ítems filtrada (J4) en v0.1.468.

### K. Diseño y experiencia
Área nueva (2026-12-15), salida del análisis de ClickUp: detalles que hacen
que la app se vea y se sienta más pulida.

| Idea | Valor · esfuerzo | Nota |
|---|---|---|
| K1 · Esqueletos de carga con la forma de cada vista | medio · S | Hoy kanban, calendario y Gantt dicen «Cargando…». |
| K2 · Estados vacíos con acción en toda la app | medio · M | `components/ui/empty-state.tsx` existe pero lo usan 10 archivos; sumar mini ilustraciones del kit de Aprende. |
| K3 · El estado arriba de la ficha: píldora, «siguiente estado» y ✓ | medio · S | El ✓ necesita A17. |
| K4 · Ficha más limpia: ocultar campos vacíos, título fijo al bajar, favicon en los enlaces | medio · S | |
| K5 · Tema Claro / Oscuro / Automático con miniaturas, guardado en la cuenta | bajo-medio · S | Hoy un interruptor que se guarda por dispositivo. |
| K6 · Menú lateral a tu gusto en el computador (qué módulos se ven, íconos o con etiqueta) | medio · S-M | En el celular ya se arma la barra de abajo. |
| K7 · Menús contextuales ordenados (botones arriba, grupos, lo destructivo al final) | bajo-medio · S | |
| K8 · Paleta ⌘K con comandos, chips por tipo y acciones por fila | medio · S | |
| K9 · Atajos de la ficha (⇧S estado, ⇧A persona, ⇧D fecha, ⇧M comentario, ⇧T subtarea) y T para crear un registro | medio · S | Hoy: ⌘K, ?, g + letra, tabla, calendario y J/K. |
| K10 · Gantt: flecha hacia la barra fuera de la vista, número de semana y fines de semana rayados | bajo-medio · S | |
| K11 · Franja de «esto es público» en listas, tableros y formularios publicados | medio · S | |
| K12 · Respetar «reducir movimiento» en toda la app | bajo · S | Hoy sólo algunas ilustraciones. |
| K13 · Ícono de color por tipo de vista (pestañas y «+ Vista») | bajo · S | ClickUp: tablero azul, calendario naranja, Gantt rojo; hoy nuestras pestañas llevan íconos grises. |
| K14 · Fijar fecha, prioridad y etiqueta desde la tarjeta del kanban | medio · S-M | ClickUp: la tarjeta trae íconos vacíos que se tocan para fijar el dato sin abrir la ficha. |

---

## 4. Paquetes por tipo de negocio

Combinaciones que se pueden vender como solución completa, con su plantilla:

| Paquete | Opciones | Para quién |
|---|---|---|
| Mesa de ayuda | D2 + E5 + D8 + A3 + portal | Soporte y servicio al cliente |
| CRM de ventas | B5 + A14 + D1 + D6 + J3 + D3 | Equipos comerciales |
| Facturación y cobranza | G8 + G9 + D6 + lo existente | Servicios y suscripciones |
| Servicios con citas | D5 + D3 + I10 + portal | Clínicas, consultorios, asesorías |
| Inventario y activos | H3 + A12 + B3 + H4 | Bodegas, TI, alquiler de equipos |
| Agencias | C8 + B2 + C6 + I11 + C11 + portal + registro de tiempo | Marketing, diseño, desarrollo |
| Talento humano | C5 + C6 + A9 + C3 | Vacaciones, permisos, incorporación |
| Proyectos | B1 + A8 + B2 + C10 | Constructoras, consultoras, eventos |

---

## 5. Mejoras a lo que ya existe (quedó afuera de cada versión)

- **Carga de trabajo (v0.1.307)**: arrastrar en el tiempo para mover fechas;
  capacidad por día puntual (vacaciones, incapacidades); recurrencias
  proyectadas.
- **Aprobaciones (v0.1.309)**: verlas y decidirlas desde el portal del
  cliente; delegar, recordar y escalar por plazo; poner campos en cada paso.
- **Checklists (v0.1.310)**: verlos en el portal (sólo lectura); mover un ítem
  a otro checklist desde la interfaz (la API ya lo permite).
- **Calendario (v0.1.301)**: mostrar las ocurrencias futuras de las
  recurrencias (hoy sólo el icono).
- **Dependencias y Gantt (v0.1.302)**: dependencias entre listas distintas en
  la interfaz (la API está lista); recalcular por desfase al reprogramar; ruta
  crítica.
- **Campo Botón (v0.1.303)**: botones en el kanban y en las tarjetas.
- **Widget de contacto (v0.1.394-v0.1.396, D7 hecha)**: atender por equipo
  (repartir entre las personas de un equipo, no una lista fija); botones del
  widget en el portal; estadísticas que viajen al migrar una empresa.
- **App instalable y push (v0.1.314)**: modo offline (H2); push e
  instalación para el portal del cliente (junto con su dominio); el logo de la
  empresa como ícono de la app; re-vincular la suscripción con la app cerrada
  (`pushsubscriptionchange`); bitácora de dispositivos; que el asistente/MCP
  administre push; llenar con la cámara otros campos además del «Código».
- **Guías y recorridos (v0.1.320)**: que el operador edite el texto de una
  guía del sistema (hoy la oculta o le pone video y escribe la suya);
  recorridos dentro del constructor de formularios y del flujo de dar acceso
  al portal (hoy «forms» tiene 2 pasos y «portal» 3); guías en otros idiomas;
  métricas de qué guías se abren y qué recorridos se terminan; que el
  asistente IA busque en las guías para responder «¿cómo hago…?».
- **Novedades (v0.1.319)**: avisarlas por correo o push; traducirlas; pedir
  opinión («¿te sirvió?»); novedades por empresa (que una empresa le cuente
  algo a su equipo); incluir lo visto en la descarga de datos de la cuenta;
  limpiar imágenes subidas que nunca se guardaron; volver a enfocar una
  novedad con el panel ya abierto.
- **Empezar fácil (v0.1.318)**: llevar el registro de datos de ejemplo en la
  migración de empresa (hoy, tras migrar, quedan como datos normales); que los
  toasts no tapen el botón flotante de «Primeros pasos»; reusar `TemplateCard`
  en la galería por tipo de negocio.
- **Agentes de IA (v0.1.317)**: (pedir al agente desde la ficha y correrlo en
  lote salieron en v0.1.456) memoria entre corridas (hoy cada corrida
  arranca de cero); elegir el modelo por agente (hoy usa el del asistente de
  la empresa); que el asistente/MCP cambie o pause un agente (hoy sólo lo
  crea).
- **Mesa de ayuda (v0.1.316)**: entrar al buzón por OAuth (Gmail/Microsoft)
  en vez de contraseña de aplicación; horario hábil por equipo (hoy uno por
  lista); que un Problema abierto mire la papelera (hoy el de un buzón cuya
  lista está en la papelera queda abierto hasta restaurarla o «Ya lo
  arreglé»).
- **WhatsApp oficial (v0.1.315)**: bandeja o historial de la conversación
  (hoy, a propósito, sólo el último mensaje); guardar el último adjunto en un
  campo Archivo (los medios no se descargan); crear y editar plantillas desde
  la app (hoy en Meta, con enlace); una acción propia del campo Botón (hoy:
  «Al presionar el botón» + «Enviar plantilla»); probar con una cuenta real de
  Meta en el servidor.
- **Agenda de citas (v0.1.313)**: «quién atiende» por equipo; calendario propio
  de un recurso; ver y gestionar las citas desde el portal del cliente;
  recordatorios nativos por WhatsApp (los de correo y SMS ya existen). Ya se
  hicieron: cobrar al agendar (v0.1.387), citas grupales y margen por servicio
  (v0.1.349), la vuelta desde el calendario (v0.1.350) y los recordatorios por
  SMS (v0.1.332).
- **Fórmulas (v0.1.304)**: operadores propios en las condiciones de las
  automatizaciones; funciones que agreguen registros vinculados.
- **Tableros (v0.1.292)**: que el asistente/MCP publique o programe envíos;
  que un destinatario externo se dé de baja solo.
- **Documentos PDF**: numeración que reinicia por año (`CC-2026-0001`); QR que
  apunte a una versión pública verificable del documento.
- **Integraciones OAuth**: revocar en el proveedor al desconectar.
- **Kanban, tarjetas y ficha**: «Crear subtarea» del menú de fila podría perder
  el foco del título como el bug corregido en «Nuevo registro» (revisar).
- **Realtime**: si una edición propia dispara una automatización que cambia el
  registro, la ficha abierta no lo muestra hasta recargar (ventana de eco de
  2,5 s de v0.1.253). Arreglo propuesto: llenar el `origin` de `RtInvalidate`.

---

## 6. Pendientes técnicos (no urgentes)

- Dependencias de desarrollo con versión mayor nueva (vite, vitest).
- Rol de Postgres no superusuario para la conexión base (necesita BYPASSRLS y
  migrar cada instalación por consola).
- `style-src 'unsafe-inline'` en la CSP (React escribe `style=""`).
- Dominios propios por Caddy (`on_demand_tls`) cuando haya muchos clientes.
- Firma de los releases (opcional; `docs/runbook-updates.md`).
- Un contexto por request en el servidor (baja prioridad desde v0.1.257).

---

## 7. No recomendado por ahora (el usuario NO lo descartó)

Ideas que se analizaron y no se recomiendan todavía, por costo o por riesgo.
Se pueden retomar si cambia la necesidad.

- **Chat interno tipo Slack**: mucho trabajo y mantenimiento para algo que ya
  cubren los comentarios, las menciones y la integración con Slack o Teams.
- **Pizarras (whiteboards)** y **grabación de pantalla**: nicho y enormes.
- **Correo masivo y campañas**: choca con ADR-S18 (la reputación del correo
  compartido). Alternativa: sincronizar una vista con Mailchimp, Brevo o
  MailerLite.
- **Generar apps con código a partir de un prompt**: riesgo de seguridad y de
  mantenimiento; F7 da casi todo el valor.
- **Apps nativas antes que la PWA**: la PWA resuelve el 80 % por una fracción
  del costo.
- **Bases de cientos de millones de filas**: todavía no hace falta (los
  presupuestos de rendimiento están holgados con 100 mil registros por lista).

---

## 8. Descartado por el usuario (no volver a proponer)

- **PSE propio (ACH Colombia)** — 2026-10-06: "ya no lo planeo implementar".
  Los pagos por PSE siguen disponibles vía Mercado Pago y Wompi.
- **Importador de ClickUp** — 2026-12-15: "excepto lo del importador de
  clickup ya que no lo necesito".
