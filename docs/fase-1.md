# Fase 1 · Fundamentos

Primera fase del rediseño de Elite · Laboratorio: navegación nueva, Control maestro de servicios
(la tabla que sustituye al Excel de pendientes) e importación y exportación de Excel.

## Funcionalidades implementadas

- **Respaldo antes de migrar.** `npm run respaldo` exporta toda la base de datos en línea
  (`wrangler d1 export elite --remote`) a `respaldos/elite-AAAAMMDD-HHMM.sql` en la computadora.
  `configurar.cmd` lo corre antes de actualizar la base y se detiene si falla. Para restaurar en una
  base nueva: `npx wrangler d1 execute <base> --remote --file=respaldos/<archivo>.sql`.
- **Menú lateral fijo y contraíble** con las secciones pedidas (Espacio de trabajo, Gestión comercial,
  Gestión de laboratorio, Productividad y análisis, Administración). Las secciones de fases
  posteriores aparecen marcadas con su fase y no hacen nada todavía. En tablet y celular el menú se
  abre con el botón ☰.
- **Tema claro / oscuro / automático** (botón del sol o Configuración) y **densidad cómoda o
  compacta** (Configuración). Se recuerdan en el navegador.
- **Tipografía Barlow normal** (se quitó la condensada) y **colores de estado**: azul en proceso,
  amarillo pendiente o por vencer, naranja detenido, rojo vencido, verde terminado, gris sin iniciar,
  morado revisión. Se usan en etiquetas y barras, no en renglones completos.
- **Buscador global** arriba: busca por cotización, cliente, recibo, ID de muestra, orden de trabajo,
  número de parte, informe, descripción, ensayo o responsable; muestra resultados al momento y Enter
  lleva al Control maestro filtrado.
- **Control maestro de servicios** (vista inicial):
  - Cada renglón es un servicio. Es el mismo registro que una tarjeta del Tablero Kanban: un cambio
    en uno aparece en el otro (una sola fuente de datos).
  - Agrupado por cotización (o cliente, responsable, servicio, etapa, o sin agrupar), con grupos
    que se contraen y despliegan. La fila de cada cotización muestra cliente, responsables, número
    de partidas y muestras, fecha de aceptación (si la cotización está en la plataforma), estado de
    OC, material y pago, avance técnico por partidas (entregadas / total), fecha compromiso más
    próxima y próxima acción.
  - 38 campos por servicio (los de la lista del pedido, salvo archivos adjuntos). Columnas que se
    muestran u ocultan, se reordenan, se ensanchan arrastrando el borde; Cotización, Cliente y
    Partida quedan fijas a la izquierda.
  - Filtro por cada columna, orden por cualquier columna, búsqueda en tiempo real.
  - Vistas rápidas: Todos, Mis servicios, Sin material, Pendientes de VoBo, En maquinado, En
    acondicionamiento, En evaluación, Pendientes de informe, Pendientes de pago, Por vencer, Vencidos,
    Finalizados, Informes enviados y Por revisar (importados con dudas).
  - Vistas guardadas con nombre (vista rápida, filtros, orden, agrupado y columnas).
  - Edición en la celda con permiso de edición (el jefe solo ve).
  - Selección múltiple y actualización masiva de un campo o de la etapa.
  - Exportar a Excel (todo, o solo lo seleccionado).
  - Historial de modificaciones de cada servicio (campo, valor anterior y nuevo, quién, cuándo y
    desde dónde: edición, actualización masiva o importación) en su expediente.
- **Expediente del servicio**: el panel de la muestra tiene una sección nueva "Control de servicio"
  con todos los campos nuevos (se guardan solos) y el historial de modificaciones.
- **Importación de Excel** (Administración → Importación y exportación):
  - Lee el .xlsx en el navegador (no se sube el archivo). Elige la hoja con más encabezados
    reconocidos y permite cambiarla, igual que la fila de encabezados.
  - Reconoce las columnas del Excel de pendientes (Cotización, Cliente, Partida, Cantidad,
    Descripción, Recibo, ID, Piezas o Probetas, Tamaño, Responsable, Informe, Estatus, Notas) y
    permite asociar cualquier columna a mano.
  - Celdas combinadas: se rellenan con el valor de su celda de origen. Cotización y cliente vacíos
    toman los del renglón de arriba (opcional).
  - Varias muestras o informes en una celda se guardan juntos ("M26.735, M26.736").
  - Celdas combinadas de estado se separan solo cuando no hay duda: Pagado / Pago parcial /
    Pendiente de pago / Crédito; Con PO / Sin PO; Sin material / Material completo / parcial;
    "Enviado <fecha>" (estado y fecha de envío del informe); "Comprometido <fecha>" (fecha
    compromiso); en Recibo "Confirmado <fecha>" (recibo aprobado y su fecha); en Responsable el
    número de OT. Dos valores que se contradicen no se asignan.
  - Lo que no se entiende ("Liberado", texto libre en Estatus) se conserva en Notas junto con el
    texto original de la celda y el servicio queda **Por revisar**.
  - Fechas: 2026.10.30, 2026-10-30, 2026/10/30, 30/10/2026 (día/mes/año) y fechas de Excel.
  - IDs, números de parte e informes se guardan como texto (no se pierden ceros a la izquierda).
  - Vista previa agrupada por cotización, con corrección de cotización, cliente, partida, ID y etapa,
    y casillas para no importar un renglón. Marca duplicados contra la plataforma y dentro del
    archivo.
  - Reimportar no duplica: la llave es cotización + partida + ID (o la descripción si no hay ID).
    Con la opción "llenar solo campos vacíos" un servicio existente se completa sin reemplazar nada.
  - Cada servicio importado guarda archivo, hoja y fila de origen. Al final hay un reporte
    (creados, completados, omitidos, por revisar) que se puede descargar en Excel.
- **Modo demo** contesta también la tabla, la actualización masiva, la importación y el historial.

## Decisiones tomadas (por confirmar)

- **Un servicio = un renglón de `samples`.** No se creó una tabla nueva de partidas: así el Kanban,
  la productividad y la tabla leen el mismo registro sin duplicar nada. Muestras, probetas,
  evaluaciones e informes como entidades separadas (con relaciones muchos a muchos) quedan para la
  Fase 2 y se migrarán desde estos campos.
- **Etapa al importar**, solo a partir de hechos del Excel: informe enviado → Entregado; con número
  de informe → Elaborando reporte; con ID de muestra → Recibido por consultor; si no, la primera
  etapa. Se puede cambiar en la vista previa.
- **La importación no crea cotizaciones.** Si la cotización ya existe en la plataforma, el servicio
  se vincula; si no, guarda solo el número (para no inventar estado, fechas ni importes).
- Las vistas guardadas, columnas y tema se guardan en el navegador, no en la base (hoy hay un solo
  usuario que edita).

## Archivos

Nuevos:
- `migrations/0006_control_maestro_de_servicios.sql`
- `public/js/master.js` (tabla), `public/js/importer.js` (importación), `public/js/import-parse.js`
  (interpretación del Excel), `public/js/xlsx.js` (leer y escribir .xlsx), `public/js/fields.js`
  (campos de un servicio)
- `public/vendor/fflate/` (zip, licencia MIT), `scripts/respaldo.mjs`
- `test/control-maestro.test.ts`, `test/import-excel.test.ts`, `docs/fase-1.md`

Modificados: `src/catalog.ts`, `src/schemas.ts`, `src/db.ts`, `src/index.ts`, `public/index.html`,
`public/app.js`, `public/styles.css`, `public/js/samples.js`, `public/js/demo.js`,
`e2e/board.spec.ts`, `package.json`, `configurar.cmd`, `.gitignore`. Se borraron las fuentes Barlow
Semi Condensed (ya no se usan).

## Base de datos

Migración `0006_control_maestro_de_servicios.sql`, **solo agrega**; no borra ni cambia datos:
- 29 columnas nuevas en `samples` (partida, cantidad, descripción, versión de norma, especificación,
  criterio de aceptación, número de parte, material, piezas, tamaño, maquinado, OT, equipo, inicio y
  fin de ensayo, informe, estado del informe, envío, finalización, estados de material, recibo, OC y
  pago, aprobación del recibo, notas, próxima acción, por revisar, origen y llave de importación).
- Tabla `change_log` (historial de modificaciones) y tabla `imports` (cada importación).

API nueva: `POST /api/v1/samples/bulk`, `POST /api/v1/imports`, `GET /api/v1/samples/:id/changes`;
`GET /catalog` trae las columnas y listas de estados; `PATCH /samples/:id` registra cada cambio.

## Cómo actualizar

En la carpeta Elite (de un zip nuevo): `npm install`, `npm run respaldo`,
`npm run db:migrate:remote` (contestar **y**), `npm run deploy`. O doble clic en `configurar.cmd`,
que hace lo mismo. Ojo: la migración 0005 también debe aplicarse si no se aplicó antes; el comando
aplica todas las pendientes en orden.

## Pruebas ejecutadas

- `npm run typecheck`
- `npm test`: 44 pruebas (API, campos nuevos, historial, actualización masiva, permisos de importación,
  importación sin duplicados, lectura y escritura de .xlsx, celdas combinadas, fechas, separación de
  estados).
- `npm run test:e2e` en escritorio y celular, incluida una importación completa desde un .xlsx.

## Pendiente

- Archivos adjuntos por servicio (Fase 2, junto con documentos del expediente).
- Dashboard de inicio, notificaciones, clientes, calendario, equipos, indicadores: fases 2 a 5.
- Usuarios con perfiles: hoy siguen los dos accesos (edición y solo lectura); el historial anota el
  rol.
- Ajustar el ancho de columnas en celular (en pantallas chicas la tabla se desplaza de lado).

## Limitaciones conocidas

- Solo se importa .xlsx (Google Sheets: Archivo → Descargar → Microsoft Excel). No .xls ni .csv.
- Un número de parte que Excel ya guardó como número pierde sus ceros desde el propio archivo; la
  plataforma ya no los pierde al guardarlo.
- Las fechas escritas como 03/04/2026 se leen como día/mes/año.
- El historial de modificaciones empieza con esta versión; los cambios anteriores solo están en el
  historial de etapas.

## Despliegue automático desde GitHub

Desde esta versión, `.github/workflows/deploy.yml` publica la plataforma solo, cada vez que algo
llega a `main` (al fusionar un PR). En orden: pruebas, punto de restauración de la base (Time Travel
de D1), migraciones pendientes y publicación del Worker. Si las pruebas fallan, no se publica nada.
También se puede correr a mano en GitHub → Actions → Desplegar → Run workflow.

Necesita dos secretos del repositorio: `CLOUDFLARE_API_TOKEN` (token de API con permiso de editar
Workers y D1) y `CLOUDFLARE_ACCOUNT_ID`. Sin ellos el flujo avisa y no despliega. Las contraseñas de
la página siguen en Cloudflare y no se tocan.

Como el repositorio es público, el flujo no descarga datos de la base: el respaldo es el punto de
restauración de D1, que se queda en Cloudflare. Para regresar la base a un momento anterior:
`npx wrangler d1 time-travel restore elite --timestamp=<fecha y hora UTC>` (la hora aparece en el
registro del despliegue). `npm run respaldo` y `configurar.cmd` siguen funcionando para un respaldo
completo en la computadora.
