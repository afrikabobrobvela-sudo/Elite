# Fase 2 · Integración operativa

Segunda fase del rediseño: el expediente completo de cada cotización, muestras físicas e informes
como registros propios (vinculados a las partidas), el tablero Kanban de 5 columnas con subetapas,
estados independientes, avance automático, reglas de negocio configurables e historial de todo.

## Funcionalidades implementadas

### Expediente de cotización

Se abre desde la tarjeta de la cotización, desde el renglón de grupo del Control maestro ("Abrir
expediente") o desde el detalle de un servicio. Es un panel lateral más ancho que no saca de la
vista, con botón **Vista completa** para usarlo a pantalla completa. Arriba siempre muestra los
estados (técnico, documental, material, orden de compra, pago y comercial) y cuatro barras de
avance: técnico, documental, administrativo y partidas terminadas.

| Pestaña | Qué tiene |
|---|---|
| **Resumen** | Cliente, contacto, consultor responsable, número, emisión, aceptación, importe cotizado y aceptado, orden de compra, estado financiero, fecha compromiso más próxima y próxima acción. Cambio de estado comercial con fecha y nota, recordatorio de seguimiento, datos editables (se guardan solos), tiempo administrativo y eliminar. |
| **Partidas y servicios** | Partidas (a mano o desde el PDF, como antes). **"Crear sus N servicios"**: un servicio en seguimiento por cada partida que todavía no lo tiene. Tabla de servicios con responsable, etapa, avance técnico y compromiso. Agregar prueba suelta o con todos los datos. |
| **Muestras y probetas** | Muestras físicas: identificación interna, recibo, número de parte, material, cantidad, dimensiones, maquinado, estado de preparación, ubicación física, disposición final (resguardo, devolución, scrap), resguardo hasta y fecha de devolución o scrap. Cada muestra marca **en qué partidas se usa** (una muestra puede estar en varias sin duplicarse). Lotes de probetas por muestra con cantidad, dimensiones, estado y partida. |
| **Evaluaciones** | Por servicio: muestra, estado, responsable, equipo, inicio y fin de acondicionamiento y de ensayo, observaciones. "Una por muestra" crea una evaluación por cada muestra vinculada. |
| **Informes** | Número, tipo (resultados, parcial, complementario, reemisión), estado, elaboró, revisó, autorizó, emisión, envío, **partidas y muestras que cubre** (un informe puede cubrir varias), notas e historial de revisiones con nota por cambio de estado. |
| **Documentos** | Subir archivos (hasta 10 MB) o guardar enlaces (Drive, SharePoint…), por tipo: cotización, OC, recibo, orden de trabajo, fotografía, ficha técnica, documento del cliente, registro de ensayo, informe, administrativo u otro. Cada uno pertenece a la cotización, a una partida, a una muestra o a un informe. Descarga y "Quitar". |
| **Historial** | Comentarios y comunicaciones con el cliente (con fecha si fueron antes). Línea de tiempo que junta cambios de etapa, comentarios, documentos, tiempo registrado y, a pedido, **todas las modificaciones de campos** de la cotización, sus servicios, muestras, informes, evaluaciones y documentos (quién, qué, cuándo, valor anterior y nuevo). Historial del estado comercial con "Corregir". |

Desde el renglón de grupo del Control maestro, una cotización que todavía no está en la plataforma
muestra "Crear expediente", que abre el alta ya con su número y cliente; los servicios que ya tenían
ese número se vinculan solos al crearla.

### Muestras e informes vinculados a las partidas

- La columna **ID de muestra** de cada servicio ahora sale de las muestras vinculadas, y **Informe**,
  **Estado del informe** y **Envío del informe** salen de los informes vinculados. Escribirlos en la
  tabla o en el detalle sigue funcionando: si el texto son identificadores ("M26.735, M26.736"),
  crea o reutiliza esas muestras o informes y los vincula. Si es texto libre ("ver notas"), se queda
  como texto y no inventa registros.
- Cambiar el estado o el envío del informe desde el servicio lo cambia en el informe (y en los otros
  servicios que cubre), con su revisión en el historial.
- Renombrar una muestra o un informe cambia el texto en todos sus servicios.
- Al entrar la primera vez después de actualizar, la plataforma crea una sola vez las muestras e
  informes que ya estaban escritos en los servicios y los vincula. No borra ni cambia los textos;
  cada vínculo queda en el historial con origen "vinculación inicial (Fase 2)".
- Menú **Muestras y recibos** e **Informes de resultados**: registros generales con indicadores
  (usadas en varias partidas, sin ubicación, devueltas; en revisión, en corrección, enviados). Cada
  renglón abre el expediente en la pestaña correspondiente.

### Tablero Kanban de 5 columnas

- Columnas **Por iniciar · Preparación · Evaluación · Informes · Liberación y cierre**, cada una con
  su resumen de subetapas. "Ver subetapas" despliega la columna (más ancha) con una franja por
  subetapa.
- **Vista detallada por etapa**: una columna por cada una de las 10 etapas originales y por cada
  etapa nueva que tenga servicios.
- **Agrupar por** cotización, partida, muestra, responsable o tipo de servicio (carriles).
- **Arrastrar y soltar**: soltar en una columna lleva el servicio a la primera subetapa de esa
  columna que le aplica; soltar en una subetapa (columna desplegada o vista detallada) lo lleva a
  esa. Antes de mover se revisan las reglas: en "Bloquear" no se mueve y dice por qué; en "Solo
  avisar" se mueve y muestra el motivo.
- Tarjetas con cotización y partida, cliente, ensayo y norma, ID de muestras, recibo, responsable,
  subetapa, vencimiento, avance técnico, próxima acción, bloqueos o avisos, documentos y
  comentarios. Los terminados muestran los 6 más recientes y "Mostrar más".
- La vista, el agrupado y las columnas desplegadas se recuerdan en el navegador.

Etapas (27, en orden; las 10 originales siguen igual y los servicios existentes no cambian):

| Columna | Subetapas |
|---|---|
| Por iniciar | Pendiente de orden de compra · Pendiente de material · Material recibido · Elaboración de recibo de muestra · Pendiente de VoBo del cliente |
| Preparación | Pendiente de maquinado · En maquinado · Probetas listas · Recibido por consultor · Pendiente de acondicionamiento |
| Evaluación | En acondicionamiento · Acondicionamiento finalizado · Pendiente de ensayo · En prueba · Evaluación finalizada |
| Informes | Pendiente de informe · Elaborando informe · En revisión · En corrección · Pendiente de autorización / firma · Informe terminado |
| Liberación y cierre | Pendiente de OC para liberar · Pendiente de pago · Pendiente de validación administrativa · Listo para enviar · Informe enviado · Servicio cerrado |

Las etapas que dependen de un estado (pendiente de OC, de material, de pago, de maquinado) solo se
sugieren como "siguiente" cuando aplican; por ejemplo, un servicio pagado salta "Pendiente de pago".

### Estados independientes y avance automático

- Cada servicio tiene por separado: estado comercial (de su cotización), material, recibo, orden de
  compra, pago, **estado técnico** y **estado documental** (estos dos salen de la etapa). En la tabla
  aparecen como columnas nuevas del grupo "Avance": Estado técnico, Estado documental, Avance
  técnico, Avance documental y Avance administrativo.
- **Avance técnico**: preparación, acondicionamiento y ensayo, con ponderación configurable (de
  fábrica 25 / 25 / 50) en general y por tipo de ensayo. Si el servicio tiene evaluaciones, el tramo
  del ensayo avanza según las evaluaciones terminadas.
- **Avance documental** por estado del informe; **avance administrativo** con material, recibo,
  orden de compra y pago (sin datos dice "sin datos", no inventa un porcentaje).
- En la cotización: los mismos avances combinados y **% de partidas** con la evaluación terminada.

### Reglas de negocio configurables

En **Configuración → Reglas al mover servicios**, cada regla se apaga, solo avisa (de fábrica) o
bloquea:

- No pasar a Preparación sin material.
- No maquinar sin el VoBo del recibo.
- No enviar el informe sin orden de compra.
- No enviar el informe sin pago resuelto.

Las tarjetas y el detalle muestran el aviso antes de llegar a esa etapa. La regla se revisa igual en
el servidor (también en la actualización masiva, que informa cuáles no se movieron).

Al cambiar de etapa se anotan solos, sin pisar lo ya capturado: material completo (Material
recibido), recibo en VoBo y luego aprobado con su fecha, inicio y fin del ensayo, estado del informe
según la etapa, fecha de envío (Informe enviado) y de finalización.

### Historial de cambios

Todo queda con usuario (rol), fecha y hora, valor anterior y nuevo y origen: servicios, cotizaciones,
muestras, informes (más su historial de revisiones), evaluaciones, probetas, comentarios, documentos,
vínculos entre ellos, configuración y bajas (la baja guarda lo que tenía el registro).

## Archivos modificados o creados

- `migrations/0007_integracion_operativa.sql` (nuevo).
- `src/catalog.ts`: 27 etapas con columna, dueño, estados y condiciones; columnas del tablero;
  estados técnico y documental; listas nuevas; reglas; ponderación de fábrica.
- `src/records.ts` (nuevo): muestras, probetas, evaluaciones, informes, comentarios, documentos,
  configuración, vínculos y copias en el servicio, reglas y efectos al mover, servicios desde
  partidas, historial de la cotización.
- `src/schemas.ts`, `src/db.ts`, `src/index.ts`: campos nuevos de la cotización, rutas nuevas,
  historial de cotizaciones y bajas que no dejan vínculos huérfanos.
- `public/js/model.js` (nuevo): cálculos compartidos por el servidor, la página y el demo (etapas que
  aplican, siguiente etapa, reglas, efectos, estados, avances, resumen de la cotización).
- `public/js/expediente.js` (nuevo), `public/js/registry.js` (nuevo), `public/js/settings.js`
  (nuevo), `public/js/samples.js` (Kanban y detalle), `public/js/core.js`, `public/js/fields.js`,
  `public/js/master.js`, `public/js/quotes.js`, `public/js/demo.js`, `public/js/activities.js`,
  `public/js/productivity.js`, `public/app.js`, `public/index.html`, `public/styles.css`,
  `public/business-days.js`.
- Pruebas: `test/integracion-operativa.test.ts` (nuevo, 23), `test/api.test.ts`, `e2e/board.spec.ts`.

## Cambios en la base de datos

Migración `0007_integracion_operativa.sql`, solo aditiva (no borra ni cambia nada existente):

- `quotes`: columnas `contact`, `consultant`, `amount`, `amount_accepted`, `currency`, `po_number`,
  `accepted_at`, `next_action`.
- Tablas nuevas: `lab_samples` (muestras físicas), `service_samples` (muestra ↔ servicio),
  `specimens` (probetas), `evaluations`, `reports`, `report_services`, `report_samples`,
  `report_revisions`, `comments`, `documents` y `document_chunks` (archivos en trozos de 1 MB),
  `settings` (reglas y ponderaciones).
- Los servicios siguen en la tabla `samples`; sus columnas `code`, `report_no`, `report_status` y
  `report_sent_at` quedan como copia de lo vinculado (para tabla, búsqueda, Kanban y exportación).

## Migraciones

Igual que en la Fase 1: `configurar.cmd` respalda la base, aplica la migración y publica. A mano:

```
cd "<carpeta de Elite>"
npm run respaldo
npm run db:migrate:remote
npm run deploy
```

(Con el despliegue automático de GitHub, al llegar el PR a `main` se aplica sola.)

## Pruebas realizadas

- `npm run typecheck` sin errores.
- `npm test`: 67 pruebas (23 nuevas de esta fase): vínculos de muestras e informes, renombrar,
  vincular y desvincular, duplicados, texto libre que no se pierde, informe con estado y envío desde
  el servicio, efectos de etapa, reglas en avisar y bloquear (también masivo), servicios desde
  partidas, historial de la cotización, evaluaciones, probetas, comentarios, subida, descarga y baja
  de documentos, permisos de solo lectura, importación con varios ID y los cálculos de `model.js`.
- `npm run test:e2e` (escritorio y celular): las 9 pruebas anteriores ajustadas a los nombres
  nuevos de etapas y al expediente con pestañas, más una nueva que recorre el expediente completo
  (partidas a servicios, muestra en dos partidas, informe que cubre dos partidas, subir y descargar
  un documento, comentario, historial de modificaciones) y el Kanban (agrupar por cotización y
  arrastrar a Evaluación).
- Revisión visual en el modo demo: Kanban de 5 columnas, subetapas, carriles, vista detallada,
  expediente en panel y en vista completa.

## Pendientes y limitaciones

- **Datos repetidos entre servicio y muestra**: recibo, número de parte, material, piezas y
  maquinado siguen también en el servicio (como en la Fase 1). La muestra los toma del servicio al
  crearse, pero después se editan por separado. Unificarlos cambiaría columnas existentes; se
  propone para una fase posterior, con aviso.
- **Roles**: el historial guarda el rol (editor, solo lectura, sistema), no el nombre de la persona;
  los usuarios con nombre llegan en la Fase 6.
- **Documentos** viven en la base D1 (máximo 10 MB por archivo). Para muchos archivos grandes
  convendría R2 (almacenamiento de Cloudflare) más adelante. "Quitar" los oculta pero no los borra.
- En el **modo demo** los archivos que se suben viven solo en el navegador.
- **Arrastrar y soltar** es con mouse; en celular se cambia la etapa desde el detalle (botón o
  lista agrupada por columna).
- **Catálogo de servicios y de normas** pasan a la Fase 3 (en el menú dicen "Fase 3").
- Las reglas son las cuatro del pedido; agregar reglas nuevas requiere un cambio en el catálogo.
