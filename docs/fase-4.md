# Fase 4 · Planificación, equipos, alertas y catálogos

Cuarta fase del rediseño: el calendario de ensayos (día, semana, mes, Gantt, por equipo y por
consultor), los equipos del laboratorio con su ocupación y calibraciones, las notificaciones
(alertas calculadas de los datos ya capturados), Mis actividades (tareas y agenda), y los catálogos
de servicios y de normas.

## Funcionalidades implementadas

### Calendario de ensayos (menú: Gestión de laboratorio › Calendario de ensayos)

- **Vistas**: Día, Semana, Mes, Gantt, Por equipo y Por consultor, con anterior/hoy/siguiente y
  filtros de responsable y equipo. Gantt, Por equipo y Por consultor muestran 2, 4 u 8 semanas.
- **Lo que aparece**:
  - las actividades programadas;
  - la fecha compromiso de cada servicio abierto;
  - el acondicionamiento ya registrado en un servicio que no tiene uno programado (para no perder
    lo que se capturó antes de esta fase).
- **Actividades que se pueden programar**: recepción, maquinado, acondicionamiento, ensayo,
  exposición térmica, ciclo climático, retiro, elaboración de informe, revisión de informe y otra.
  Cada una puede ligarse a un servicio (toma su cotización y su consultor), a un equipo y a la
  actividad de la que depende.
- **Programar una actividad**:
  - botones de duración de 24, 48, 72 y 240 h;
  - la duración se propone del catálogo de servicios cuando el ensayo tiene sus horas capturadas;
  - al elegir de qué depende, el inicio se mueve al fin de esa actividad;
  - avisos antes de guardar: rebasa la fecha compromiso, el equipo está fuera de servicio, el
    equipo se llena, cae en día inhábil.
- **Desde una actividad**: marcarla en curso o terminada, y "Programar la siguiente" (después de un
  acondicionamiento propone el ensayo, después del ensayo el informe, después la revisión).
- **Cuatro tiempos por servicio**, en la ficha de cada actividad y al pasar el cursor en el Gantt:
  - *Corre solo*: acondicionamiento, exposición y ciclos.
  - *Consultor*: el tiempo efectivo capturado; si no se capturó, las horas hábiles de la
    actividad (las que corren solas cuentan cero).
  - *Equipo*: horas con equipo ocupado.
  - *Espera administrativa*: tiempo en etapas que dependen del cliente o de administración.
- **Dependencias**: una actividad no se puede guardar si empieza antes de que termine la actividad de
  la que depende (dice cuál y a qué hora termina). No se permiten ciclos ni depender de sí misma.

### Equipos de laboratorio (menú: Gestión de laboratorio › Equipos de laboratorio)

- **Datos de cada equipo**: nombre, identificación interna, tipo, lugares que caben a la vez,
  ubicación, responsable, estado (operativo, en mantenimiento, fuera de servicio, dado de baja),
  última y próxima calibración, y último y próximo mantenimiento.
- **Tabla** con indicadores (en uso, ocupados ahora, calibración vencida o en 30 días, con
  sobrecupo programado) y una mini gráfica de ocupación de 14 días.
- **Ficha del equipo**: ocupación por día (lugares ocupados / lugares que caben), actividades
  programadas y anteriores, servicios asignados y "Programar en este equipo".
- **Servicios asignados**: los que tienen una actividad en el equipo, o cuyo campo "Equipo" dice su
  nombre o su identificación.
- **Por equipo** en el calendario: debajo de cada equipo, lugares ocupados por día; en rojo cuando
  hay más de los que caben.

### Notificaciones (menú: Espacio de trabajo › Notificaciones)

- **24 tipos de alerta**, calculadas de lo que ya está capturado (nada se captura aparte):
  - *Comercial*: cotización sin respuesta, por vencer, aceptada sin OC.
  - *Material y muestras*: OC sin material, recibo sin aprobar, probetas listas sin recoger,
    resguardo por cumplir, scrap o devolución pendiente.
  - *Ensayos*: acondicionamiento, exposición o ciclo por terminar; ensayo por iniciar.
  - *Informes*: por elaborar, por revisar, terminado sin pago.
  - *Fechas compromiso*: servicio por vencer, servicio vencido, planificación que rebasa la fecha
    compromiso, actividad que empieza antes de que termine la anterior.
  - *Equipos*: sobrecupo, equipo no disponible con actividades, calibración y mantenimiento vencidos
    o próximos.
  - *Tareas*: recordatorio, tarea vencida.
- **Cada alerta muestra** su prioridad, de quién depende (me toca, cliente, taller, administración,
  otro consultor) y el enlace al registro que la origina.
- **Filtros**: Todas, Me tocan, Esperando a otros, Prioridad alta, y por tipo.
- **Acciones**:
  - *Crear tarea*: queda ligada a la alerta; solo puede haber una tarea por alerta.
  - *Posponer* a mañana o a una semana.
  - *Descartar*.
  - *Volver a mostrar*, para las pospuestas y descartadas.
- **El número de alertas activas** se ve junto a "Notificaciones" en el menú.
- **En Configuración** cada alerta se puede apagar o cambiar sus días u horas de aviso. El aviso de
  seguimiento de cotizaciones que ya existía usa el mismo valor.

### Mis actividades (menú: Espacio de trabajo › Mis actividades)

- **"Ver las de"** elige al responsable; se recuerda en ese navegador.
- **Agenda** de hoy y mañana.
- **Tareas**, separadas en las que me tocan y las que esperan a otros, con casilla para marcarlas
  hechas.
- **Alertas que me tocan** y **servicios en los que me toca avanzar**.
- **Tareas a mano**: título, prioridad, de quién depende, responsable, fecha límite, fecha de
  recordatorio, servicio y cotización.

### Catálogo de servicios y Catálogo de normas (menú: Administración)

- **Catálogo de servicios**: cada tipo de ensayo con su norma, tipo de equipo, acondicionamiento
  típico y máximo, duración del ensayo, tiempo del consultor, días hábiles que se comprometen,
  precio y si está activo. Viene con los 17 ensayos de la lista de pruebas.
- **Catálogo de normas**: clave, versión, título, alcance y si está activa.
- **Al crear servicios desde una cotización aceptada**, la norma, su versión y los días hábiles se
  copian del catálogo (si están capturados).
- **Los servicios activos del catálogo** aparecen en las listas de pruebas.

### Calendario del laboratorio (Configuración)

- **Días hábiles**: de lunes a domingo, cuáles se trabajan.
- **Horario** de entrada y salida.
- **Cierres y vacaciones** del laboratorio, con su motivo.
- **Los días de descanso obligatorio de la Ley Federal del Trabajo** se muestran y siempre cuentan
  como inhábiles.
- **A qué se aplica**: fechas compromiso, avisos, el tiempo efectivo del consultor y el calendario.
- **Las actividades que corren solas** (acondicionamiento, exposición, ciclos) no se detienen en
  días inhábiles.

### Modo demo

El demo trae cinco equipos ficticios, entre ellos uno con la calibración vencida y otro en
mantenimiento. También trae:

- acondicionamientos, ensayos e informes programados con sus dependencias;
- una exposición larga y un ciclo;
- dos ensayos que se cruzan en el mismo equipo (para ver el sobrecupo);
- tareas de ejemplo;
- normas de ejemplo.

## Archivos modificados o creados

- `migrations/0009_planificacion.sql` (nuevo): tablas de esta fase y el catálogo inicial.
- `src/planning.ts` (nuevo): validaciones de actividades (fechas, dependencias, ciclos), equipos,
  normas y tareas; alertas pospuestas o descartadas.
- `src/catalog.ts`: tipos de actividad, estados, prioridades, "de quién depende", las 24 reglas de
  alerta y el calendario por omisión.
- `src/schemas.ts`: validación de equipos, actividades, tareas, normas, catálogo, estado de una
  alerta, calendario y umbrales de alertas.
- `src/records.ts`: los nuevos registros en el CRUD genérico, con sus efectos al crear y quitar.
- `src/db.ts`, `src/index.ts`: rutas `/alert-states/:key`; al quitar un servicio o una cotización se
  desligan sus actividades y tareas.
- `public/business-days.js`: días hábiles y cierres configurables.
- `public/js/planning-model.js` (nuevo, sin pantalla): alertas, ocupación, sobrecupo, dependencias,
  desglose de tiempos, calendario y Gantt. Lo usan la página, el demo y las pruebas.
- `public/js/planning.js` (nuevo): las seis pantallas, las fichas y la sección de Configuración.
- `public/js/core.js`, `expediente.js`, `quotes.js`, `demo.js`, `public/app.js`,
  `public/index.html`, `public/styles.css`.
- `test/planificacion.test.ts` (nuevo), `e2e/board.spec.ts`.

## Cambios en la base de datos

Solo se agregan tablas; no se borra ni se cambia nada de lo existente.

- `equipment`: equipos del laboratorio.
- `schedule`: actividades programadas. `continuous` marca las que corren solas;
  `effort_minutes` es el tiempo efectivo del consultor; `slots` son los lugares del equipo que
  ocupa; `depends_on` es la actividad que debe terminar antes.
- `tasks`: tareas. `alert_key` es único, así que una alerta no puede tener dos tareas.
- `alert_states`: alertas pospuestas o descartadas.
- `standards`: catálogo de normas.
- `service_catalog`: catálogo de servicios.

**Decisión: las alertas no se guardan, se calculan.** Cada vez que cambian los datos se vuelven a
calcular. Así una misma situación nunca aparece dos veces y la alerta se quita sola cuando se
resuelve. Solo se guarda lo que el usuario decidió sobre cada una (pospuesta o descartada), con una
clave por situación (por ejemplo, `calibracion:<id del equipo>`).

**Decisión: el calendario y los umbrales van en Configuración** (`settings`), no en tablas nuevas.

## Migraciones

`0009_planificacion.sql`. Con el despliegue automático se aplica sola al llegar el PR a `main`. No
toca los datos existentes. Solo agrega al catálogo de servicios los 17 ensayos de la lista de
pruebas:

- sin precio ni tiempos inventados;
- Flamabilidad Horizontal con el acondicionamiento de 24 h y máximo de 168 h (7 días) que ya usaba
  la plataforma;
- sin normas, que se capturan en el Catálogo de normas.

## Pruebas realizadas

- `npm run typecheck` sin errores.
- `npm test`: 90 pruebas (12 nuevas de esta fase):
  - dependencias: rechazo con el motivo, sin ciclos, quitar una actividad desliga las que dependen;
  - actividad que corre sola por su tipo, y responsable tomado del servicio;
  - equipos con identificación única y baja bloqueada si tienen actividades;
  - solo lectura no puede programar;
  - una tarea por alerta y fecha de terminada;
  - posponer sin fecha rechazado;
  - validación del calendario;
  - catálogo inicial, normas sin duplicar y catálogo copiado a los servicios nuevos;
  - sobrecupo y ocupación por día;
  - desglose de tiempos;
  - cierres del laboratorio;
  - alertas y su separación en activas, pospuestas, descartadas y con tarea.
- `npm run test:e2e` (escritorio y celular): 24 pruebas, 2 nuevas:
  - equipo con calibración vencida, acondicionamiento y ensayo dependiente programado desde la
    pantalla;
  - mover el ensayo antes de tiempo muestra el motivo;
  - vistas Gantt y Por equipo;
  - la alerta se convierte en tarea una sola vez y aparece en Mis actividades;
  - catálogos;
  - el demo recorre las seis vistas del calendario, notificaciones, equipos, Mis actividades y
    Configuración sin errores.
- Revisión visual en el demo, en escritorio y celular, de cada vista.

## Pendientes y limitaciones

- **El Dashboard es de la Fase 5.** Por ahora las alertas se ven en Notificaciones, en Mis
  actividades y en el número junto a "Notificaciones" en el menú.
- **No se envían correos ni notificaciones push**; las alertas se ven al abrir la plataforma.
- **El responsable es texto** (no hay usuarios con nombre hasta la Fase 6). "Ver las de" compara
  nombres sin acentos ni mayúsculas.
- **Un conflicto de equipo o un equipo fuera de servicio no impide guardar**: se avisa al programar y
  queda como alerta, porque a veces se decide a propósito. Una dependencia rota sí impide guardar la
  actividad que depende. Si después se mueve la anterior más tarde, solo queda como alerta.
- **Las actividades no se arrastran** en el calendario; las fechas se cambian en su ficha.
- **El catálogo de servicios** propone duraciones y copia norma y días hábiles a los servicios
  nuevos, pero no cambia los servicios que ya existen.
- **El tiempo efectivo del consultor** que no se captura se estima con las horas hábiles de la
  actividad. El que se registra con el cronómetro sigue en Mi productividad.
- **Los horarios** se muestran en la hora local del navegador; las alertas se calculan con el día
  de hoy del navegador.

## Agregado: empezar desde cero

Rodrigo pidió (8 dic 2026) poder borrar todos los registros para empezar a capturar. En
**Configuración › Empezar desde cero** (solo el editor, no en el demo):

- Primero muestra cuántos registros hay de cada cosa y pide escribir **BORRAR**.
- Borra cotizaciones, servicios, muestras, informes, clientes y contactos, órdenes de compra,
  facturación, registro de tiempo, tareas, calendario, avisos, documentos, comentarios,
  importaciones e historial.
- Conserva el catálogo de ensayos y servicios, las normas, los equipos, la configuración y las
  contraseñas.
- Deja una nota en el historial y guarda la hora del borrado. Durante 30 días se puede regresar la
  base a ese momento con `npx wrangler d1 time-travel restore elite --timestamp=<hora>`; la página
  muestra el comando exacto.
- Archivos: `src/reset.ts`, `public/js/wipe.js`, la ruta `POST /api/v1/records-wipe` y
  `GET /api/v1/records-count`. No requiere migración.
- Pruebas: `test/borrar-registros.test.ts` comprueba que cada tabla de la base está clasificada
  (registro o se conserva), así que una tabla nueva sin clasificar hace fallar las pruebas. Se
  agregó una prueba e2e de la confirmación.
