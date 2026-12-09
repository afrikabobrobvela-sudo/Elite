# Fase 5 · Productividad y análisis

Quinta fase del rediseño. Trae cuatro cosas:

- el tablero de **Inicio**, que ahora es la primera pantalla;
- un registro de tiempos mejorado: pausar y reanudar, más vínculos y 21 categorías;
- los **Indicadores operativos**;
- los **indicadores de productividad**.

Cada número abre los registros que lo forman, y esos registros se descargan a Excel.

## Funcionalidades implementadas

### Inicio / Dashboard (menú: Espacio de trabajo › Inicio)

**14 tarjetas.** Cada una abre sus registros, y al pasar el cursor dice qué cuenta:

| Tarjeta | Qué cuenta |
|---|---|
| Cotizaciones abiertas | Etapas de Solicitud recibida a En negociación |
| Cotizaciones pendientes de seguimiento | El mismo criterio del aviso de seguimiento |
| Cotizaciones aceptadas | Aceptadas que todavía no tienen orden de compra |
| Cotizaciones con orden de compra | Etapa Orden de compra recibida |
| Servicios activos | Los que no están en una etapa final |
| Servicios pendientes de recibir material | Etapa Pendiente de material |
| Servicios pendientes de iniciar | Recibido por consultor, pendiente de acondicionamiento o de ensayo |
| Actividades que requieren mi atención | Alertas activas y tareas abiertas que me tocan |
| Servicios por vencer | Fecha compromiso de hoy a 2 días hábiles |
| Servicios que excedieron su fecha compromiso | Abiertos con fecha compromiso anterior a hoy |
| Informes pendientes de elaborar | Pendiente de elaboración, elaborando o en corrección |
| Informes pendientes de revisión | En revisión o pendiente de autorización |
| Informes terminados pendientes de liberación administrativa | De Informe terminado a Listo para envío |
| Servicios finalizados este mes | Fecha de finalización dentro del mes en curso |

**"Ver como"** filtra el tablero por responsable. Es la misma elección que "Ver las de" en Mis
actividades, y se recuerda en el navegador.

**"Personalizar tarjetas"** oculta o muestra tarjetas. Se recuerda por responsable en ese navegador.

**Secciones del tablero:**

- **Actividades prioritarias del día**: alertas de prioridad alta, tareas que vencen hoy o antes, y
  lo programado para hoy.
- **Actividad en curso**: el cronómetro y las horas registradas hoy y en la semana, por tipo de
  actividad.
- **Próximos compromisos con clientes**.
- **Servicios bloqueados y su motivo**: falta material, OC, VoBo o pago; están en el taller; o
  tienen datos por revisar.
- **Cotizaciones que requieren seguimiento**.
- **Próximos 7 días**: actividades y fechas compromiso de cada día.
- **Servicios abiertos por etapa**: las 5 columnas del Kanban.
- **Actividad reciente**.

### Registro de tiempos

- **El cronómetro** sigue en la barra de arriba de todas las pantallas. Ahora se puede **pausar**,
  **reanudar** y **finalizar**.
  - Pausar cierra el bloque y lo marca como pausado.
  - Reanudar abre un bloque nuevo con la misma actividad, el mismo vínculo y la misma nota.
- **Cada bloque se vincula** a una partida (servicio), una muestra, una cotización o un cliente. El
  sistema completa solo la cotización y el cliente que corresponden, así que el tiempo se puede sumar
  por cliente sin capturarlo dos veces.
- **Cada bloque guarda el consultor responsable**. Por omisión es el elegido en "Ver como", y se
  puede corregir en el registro.
- **Se sigue pudiendo registrar tiempo pasado**, y también actividades sin vínculo.
- **21 categorías en 4 grupos**:
  - *Comercial*: elaboración de cotizaciones, seguimiento comercial, atención a clientes.
  - *Técnico*: revisión de normas y alcance, recepción de muestras, preparación de probetas,
    maquinado, acondicionamiento (montar y retirar), ejecución de ensayos, elaboración de informes,
    revisión de informes, actividades de calidad, mantenimiento de equipos.
  - *Administrativo*: elaboración de recibos, actividades administrativas.
  - *Otras*: capacitación, servicio a la academia, investigación y desarrollo, desarrollo y mejora
    de plataformas, reuniones, otras actividades.

  Las categorías que ya existían conservan su clave, así que los registros de antes no cambian; solo
  cambia su nombre y su grupo.

### Indicadores de productividad (menú: Mi productividad, debajo de lo que ya había)

- **Filtros**: periodo (este mes, trimestre, año, últimos 12 meses, todo) y consultor.
- **Tiempo**: horas trabajadas y promedio por día, horas por semana y por mes, y el porcentaje
  comercial, técnico, administrativo y otras.
- **Tiempo por actividad, cliente, cotización y servicio**. Cada barra abre los bloques que la forman.
- **Resultados**: cotizaciones enviadas, servicios finalizados, informes elaborados, cumplimiento de
  fecha compromiso y ejecución promedio. Cada uno abre sus registros.
- **Distribución de carga**: servicios abiertos y horas de consultor programadas para los próximos
  14 días, por persona.
- **"Descargar el registro de tiempo del periodo"** baja todos los bloques a Excel.
- **Solo cuenta el tiempo del registro.** Lo que una muestra pasa en una cámara, horno o equipo no es
  tiempo del consultor, aunque esté en el calendario. Las actividades que corren solas tampoco cuentan
  en la carga.

### Indicadores operativos (menú: Productividad y análisis › Indicadores operativos)

- **Filtros**: periodo, estado (finalizados en el periodo, en proceso hoy, o ambos), cliente,
  consultor y ensayo.
- **Gráficas**: servicios realizados por mes, por tipo de ensayo, por norma, por cliente, por
  consultor y por equipo.
- **Cumplimiento**: servicios anticipados, en la fecha y fuera de plazo.
- **Tiempos promedio**, en días hábiles: ejecución, elaboración de informe, revisión y liberación
  administrativa.
- **Detenidos**: por falta de material, por falta de orden de compra, e informes detenidos por falta
  de pago.
- **Carga de trabajo** por consultor, **ocupación de equipos** y **principales causas de retraso**.
- **Cada barra abre los servicios que la originan**, con descarga a Excel. "Descargar Excel" baja
  todos los servicios del filtro, con su tiempo de ejecución y su cumplimiento.
- **El criterio de cada indicador** está escrito en la misma pantalla, en "Cómo se calcula cada
  indicador".

### Modo demo

Los bloques de tiempo del demo tienen consultor y usan algunas de las categorías nuevas, para que
los indicadores tengan datos.

## Criterios de cálculo

- **Fecha real de finalización**: la capturada en el servicio, o cuando pasó a Informe enviado o a
  Servicio cerrado.
- **Cumplimiento**: entre los finalizados con fecha compromiso:
  - *anticipado* si terminó antes;
  - *en la fecha* si terminó el mismo día;
  - *fuera de plazo* si terminó después.

  Los abiertos ya vencidos se ven en el tablero, no en este porcentaje.
- **Ejecución**: días hábiles de Recibido por consultor (o el primer paso de evaluación) a Informe
  terminado.
- **Informe, revisión y liberación**: días hábiles desde que el servicio entró a esas etapas hasta
  que salió.
- **Causa de retraso**: la etapa en la que pasó más tiempo un servicio que terminó fuera de plazo o
  que ya venció.
- **Ocupación de equipos**: horas-lugar programadas entre horas-lugar disponibles en el periodo.

## Archivos modificados o creados

- `migrations/0010_productividad.sql` (nuevo).
- `src/catalog.ts`: 21 categorías y 4 grupos de actividad.
- `src/db.ts`, `src/schemas.ts`: cliente, muestra, consultor y pausa en el registro de tiempo.
- `src/index.ts`: completa la cotización y el cliente de cada bloque, y valida los vínculos.
- `src/records.ts`: al quitar un cliente o una muestra se desligan sus bloques.
- `public/js/analytics-model.js` (nuevo, sin pantalla): cálculos del tablero, de los indicadores
  operativos y de los de productividad. Lo usan la página, el demo y las pruebas.
- `public/js/analytics.js` (nuevo): Inicio, Indicadores operativos, indicadores de productividad,
  la lista de registros de cada número y la descarga a Excel.
- `public/js/activities.js`: pausar, reanudar, vínculos y consultor.
- `public/js/productivity.js`: los grupos nuevos.
- `public/js/demo.js`, `quotes.js`, `public/app.js`, `public/index.html`, `public/styles.css`.
- `test/productividad.test.ts` (nuevo), `e2e/board.spec.ts`.

## Cambios en la base de datos y migraciones

`0010_productividad.sql` solo agrega columnas a `activities`:

- `client_id`;
- `lab_sample_id`;
- `consultant`;
- `paused`.

Los bloques que ya estaban ligados a una cotización o a un servicio toman su cliente. No se borra ni
se cambia ningún otro dato.

**Decisión: la pausa es un bloque terminado.** Cada renglón del registro sigue siendo un bloque de
trabajo con inicio y fin; pausar cierra el bloque y reanudar abre otro. Así las horas se suman igual
que antes y el tiempo en pausa nunca cuenta.

## Pruebas realizadas

- `npm run typecheck` sin errores.
- `npm test`: 95 pruebas, 5 nuevas:
  - el bloque toma la cotización y el cliente del servicio;
  - pausa, vínculos inválidos y categorías nuevas;
  - fecha real, cumplimiento, ejecución y causa de retraso;
  - indicadores operativos con sus registros y filtros;
  - productividad sin contar lo que corre solo, por grupo y por cliente;
  - tarjetas del tablero y ocupación de equipos.
- `npm run test:e2e` (escritorio y celular): 26 pruebas.
  - El cronómetro ahora también pausa y reanuda.
  - Una prueba nueva:
    - la tarjeta de vencidos abre sus registros y los descarga a Excel;
    - personalizar tarjetas;
    - una barra de Indicadores operativos abre sus servicios;
    - la productividad por consultor.
- Revisión visual en el demo del tablero, los indicadores operativos y los de productividad.

## Pendientes y limitaciones

- **Los consultores son texto** hasta la Fase 6 (usuarios). Por eso:
  - "Ver como" y la personalización de tarjetas se guardan en cada navegador;
  - los bloques registrados antes de esta versión no tienen consultor y se cuentan para el
    consultor elegido en los indicadores de productividad.
- **Los periodos** son fijos (mes, trimestre, año, 12 meses, todo); no hay fechas libres.
- **Las gráficas** son barras simples; no hay comparativos contra periodos anteriores.
- **La personalización** solo oculta o muestra tarjetas; no cambia su orden.
- **El registro de tiempo** que llega a la página es el de los últimos 400 días, como antes.

## Agregado: alta directa de muestras para ensayo

Rodrigo pidió (9 dic 2026) registrar una muestra directamente, sin pasar por el expediente de la
cotización.

- En **Muestras y recibos** hay un botón **Nueva muestra** (solo el editor) con estos campos:
  - el ID (M26.XXX);
  - la fecha y hora de entrega de las probetas;
  - la cotización (al elegir una que ya existe, se llenan solos el cliente y el consultor
    comercial);
  - el cliente;
  - el consultor comercial;
  - el consultor que realiza la prueba;
  - el ensayo, que es opcional.
- Crea la partida directamente en **Recibido por consultor**, sin recibo, VoBo ni maquinado,
  porque las probetas ya se entregaron. La muestra física queda registrada con su ID.
- Un ID repetido no se vuelve a registrar.
- En esa pantalla el cronómetro ya no pide la actividad: siempre es **Ejecución de ensayos**.

## Agregado: avance del ensayo e informe paso por paso; acondicionamiento opcional

Rodrigo comentó (9 dic 2026) que "Cambiar etapa" confundía. Sugería "Pasar a Pendiente de
acondicionamiento" en un FTIR, que no lleva acondicionamiento. Además, la fecha de elaboración del
informe, cuánto tardó y cuándo pasó a revisión no se veían en ningún lado.

**Avance del ensayo y del informe.** Esta sección reemplaza "Cambiar etapa" en el detalle de la
muestra. Muestra siete pasos:

1. Probetas recibidas
2. Acondicionamiento
3. Ensayo
4. Elaboración del informe
5. Revisión del informe
6. Informe terminado
7. Informe enviado

- **Lo que muestra cada paso:**
  - cuándo empezó y terminó, con base en el historial de etapas;
  - cuánto tardó;
  - las horas registradas con el cronómetro: ensayo, informe y revisión.
- **Cómo se registra:**
  - El paso actual tiene un botón para terminarlo o pasar al siguiente. Los pasos pendientes tienen
    el suyo, para registrar uno sin pasar por los intermedios.
  - Todos usan la "Fecha y hora a registrar" de arriba.
  - Registrar un paso mueve la etapa del tablero, y el estado del informe se actualiza solo.
- **Mover a una etapa exacta del tablero** sigue disponible en "Mover a una etapa específica del
  tablero".
- **En la parte administrativa** (antes de Recibido por consultor) se conserva el botón "Pasar a…".

**Acondicionamiento opcional.**

- Cada servicio tiene un campo nuevo, *Acondicionamiento*: sí lleva / no lleva. Se marca con "No
  lleva" en el paso.
- Con "No lleva" se saltan sus tres etapas: Pendiente, En acondicionamiento y Finalizado.
- **Un servicio nuevo toma el valor de lo ya registrado.** Primero mira el catálogo de servicios
  (0 h de acondicionamiento = no lleva). Si el catálogo no lo dice, toma el último servicio del
  mismo ensayo en el que se indicó. Basta marcar un FTIR una vez.
- Migración `0011_acondicionamiento_opcional.sql`: solo agrega la columna `samples.conditioning`.
- Archivos:
  - `public/js/steps.js` (nuevo);
  - `public/js/samples.js`;
  - `src/catalog.ts`, `src/db.ts`, `src/schemas.ts`, `src/index.ts`, `src/records.ts`;
  - `public/js/demo.js`.
- Pruebas:
  - `test/acondicionamiento-opcional.test.ts`;
  - una e2e nueva del recorrido FTIR → informe → revisión.
