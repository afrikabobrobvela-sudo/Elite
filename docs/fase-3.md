# Fase 3 · Clientes y gestión comercial

Tercera fase del rediseño: la ficha de cada cliente, el seguimiento comercial con 11 etapas (tabla y
embudo tipo Kanban), servicios que se crean solos al aceptarse una cotización, órdenes de compra con
su seguimiento administrativo (facturas y pagos) y los indicadores comerciales con su criterio
explicado.

## Funcionalidades implementadas

### Clientes (menú: Gestión comercial › Clientes)

- **Lista de clientes** con cotizaciones, aceptadas, importe cotizado y aceptado, última actividad y
  próxima actividad. Filtros: Todos, Con oportunidad, Nuevos, Recurrentes, Inactivos.
- **Clasificación** (calculada, no se captura):
  - *Nuevo*: su primera actividad fue hace 90 días o menos.
  - *Recurrente*: 2 o más cotizaciones aceptadas.
  - *Inactivo*: sin actividad en 180 días (cotización, cambio de etapa, servicio o nota).
  - *Con oportunidad*: tiene cotizaciones abiertas (de Solicitud recibida a En negociación).
- **Ficha del cliente** con pestañas: Resumen (con sus datos: razón social, nombre comercial, RFC,
  teléfono, correo, dirección, giro, próxima actividad y su fecha, notas), Contactos, Cotizaciones,
  Compras y facturación, Servicios, Informes y Seguimiento (llamadas, correos, reuniones y notas).
- **Las fichas se crean solas** con el nombre del cliente ya capturado en cotizaciones, servicios y
  muestras (la primera vez que se abre la plataforma después de la migración). Se agrupan sin
  distinguir mayúsculas, acentos ni espacios, y la ficha toma el nombre escrito más veces. Cada
  cotización o servicio nuevo se liga igual. También se pueden dar de alta a mano.
- **Una sola fuente**: al renombrar el cliente en su ficha, el nombre cambia en sus cotizaciones,
  servicios y muestras, y cada cambio queda en el historial. No se permiten dos clientes con el
  mismo nombre, y un cliente con cotizaciones, servicios, contactos u otros registros no se puede
  quitar.

### Seguimiento comercial (menú: Gestión comercial › Seguimiento comercial)

- **11 etapas**: Solicitud recibida, Elaborando cotización, Cotización enviada, Pendiente de
  seguimiento, En negociación, Aceptada, Pendiente de orden de compra, Orden de compra recibida,
  Rechazada, Cancelada y Vencida.
- **Embudo** (una columna por etapa, con su número de cotizaciones y su importe) donde las
  cotizaciones se arrastran de una etapa a otra, o **tabla** con todos los datos comerciales. La
  tabla se filtra por grupo (abiertas, ganadas, cerradas). Lo elegido se recuerda en el navegador.
- **Datos comerciales de la cotización** (en el Resumen del expediente): contacto y su correo,
  fecha de solicitud, envío, vigencia, subtotal, descuento, total, probabilidad, próximo seguimiento,
  respuesta del cliente y motivo de rechazo, además de los que ya tenía.
- **Recordatorio**: además de los 15 días sin seguimiento, la cotización pide seguimiento cuando
  llega la fecha de "Próximo seguimiento". Una cotización con la vigencia vencida se marca.
- **Al aceptarse una cotización** (pasar a Aceptada, Pendiente de orden de compra u Orden de compra
  recibida desde una etapa abierta o cerrada), sus partidas pasan solas al Control maestro como
  servicios, una sola vez por partida. El aviso dice cuántos servicios se crearon.
- Las partidas aceptan **precio unitario** (sirve para repartir las ventas por servicio).

### Órdenes de compra y facturación (menú: Gestión comercial › Órdenes de compra)

- Lista de órdenes con cotización, cliente, fecha, importe, estado (Recibida, Facturada, Pagada,
  Cancelada), facturado y pagado, y la lista de cotizaciones aceptadas que esperan su orden.
- **Ficha de la orden** con sus datos y sus facturas y pagos (número, fecha, importe, notas).
- **Registrar una orden de compra**:
  - mueve la cotización a "Orden de compra recibida" (si no estaba rechazada, cancelada o vencida);
  - marca la OC como recibida en sus servicios y los que estaban en "Pendiente de OC" pasan a
    "Pendiente de material" (si una regla en "bloquear" lo impide, se quedan donde estaban);
  - el número y la fecha de llegada que muestra la cotización se toman de sus órdenes.
- Facturas y pagos toman la cotización, el cliente y la moneda de la orden a la que se ligan.

### Indicadores comerciales (menú: Gestión comercial › Indicadores comerciales)

Periodo (este mes, mes anterior, este trimestre, este año, año anterior o todo) y moneda. El
criterio de cada indicador se explica en la misma página ("Cómo se calcula cada indicador"):

- **Elaboradas**: entraron a "Elaborando cotización" (o a una etapa posterior) en el periodo.
- **Enviadas**: fecha de envío capturada o, si falta, la primera entrada a Enviada, Pendiente de
  seguimiento o En negociación.
- **Aceptadas**: fecha de aceptación capturada o, si falta, la primera entrada a Aceptada,
  Pendiente de OC u OC recibida. También se cuentan rechazadas, canceladas, vencidas y pendientes.
- **Tasa de aceptación**: aceptadas ÷ (aceptadas + rechazadas + canceladas + vencidas), contando la
  primera decisión del cliente en el periodo.
- **Conversión a OC**: de las aceptadas, las que tienen orden de compra.
- **Importes** distintos: cotizado (total de la cotización), aceptado (el importe aceptado o, si no
  se capturó, el total), facturado y pagado (de los registros de facturas y pagos).
- **Tiempo de elaboración** (de la solicitud o el inicio de la elaboración al envío) y **tiempo de
  respuesta** del cliente (del envío a su decisión), en días naturales promedio.
- **Ventas** por cliente, tipo de servicio, consultor, mes, trimestre y año. El consultor es el
  responsable de la cotización o, si falta, el vendedor. Por servicio, si todas las partidas tienen
  precio, el importe aceptado se reparte según precio × cantidad; si faltan precios, el resto aparece
  como "Sin desglose por partida" (no se inventa un reparto).
- Los importes solo suman la moneda elegida; los conteos incluyen todas.

### Modo demo

El demo trae clientes ficticios ("… S.A. de C.V." con correos de example.com), cotizaciones en las
11 etapas con importes, órdenes de compra, facturas, pagos y notas de llamadas, todo generado en el
navegador.

## Archivos modificados o creados

- `migrations/0008_clientes_y_comercial.sql` (nuevo): columnas y tablas de esta fase.
- `src/commercial.ts` (nuevo): fichas de clientes, etapas, servicios al aceptar, órdenes de compra.
- `src/catalog.ts`: etapas comerciales, estados de la OC, tipos de factura/pago, nuevos tipos de nota.
- `src/schemas.ts`: validación de clientes, contactos, órdenes, facturación y los datos comerciales.
- `src/db.ts`: etapa y datos comerciales de la cotización; `changeQuoteStage`.
- `src/records.ts`: clientes, contactos, órdenes y facturación en el CRUD genérico, con sus efectos.
- `src/index.ts`: rutas y sincronización de clientes en cotizaciones y servicios.
- `public/js/commercial-model.js` (nuevo): indicadores y clasificación de clientes (sin pantalla,
  lo usan la página, el demo y las pruebas).
- `public/js/commercial.js` (nuevo): las cuatro pantallas y las fichas de cliente y orden.
- `public/js/expediente.js`, `quotes.js`, `core.js`, `demo.js`, `public/app.js`,
  `public/index.html`, `public/styles.css`.
- `test/comercial.test.ts` (nuevo), `e2e/board.spec.ts`.

## Cambios en la base de datos

Solo se agregan columnas y tablas; no se borra ni se cambia nada de lo existente.

- `quotes`: `stage`, `client_id`, `contact_id`, `contact_email`, `requested_at`, `sent_at`,
  `valid_until`, `subtotal`, `discount`, `probability`, `next_follow_up_on`, `client_response`,
  `reject_reason`.
- `quote_events`: `stage`.
- `samples`, `lab_samples`, `comments`, `documents`: `client_id` (el nombre en texto se conserva).
- Tablas nuevas: `clients`, `contacts`, `purchase_orders`, `billing`.

**Decisión: el estado de antes se conserva.** La columna `status` de la cotización tiene una lista
fija en la base (Elaboración, Enviada, Seguimiento, Comprada, No se concretó). Cambiarla obligaba a
reconstruir la tabla. En su lugar, la etapa nueva va en `stage` y `status` queda como su grupo
(por ejemplo, Aceptada, Pendiente de OC y OC recibida son "Comprada"). Lo que usaba el estado sigue
funcionando igual, y la API acepta tanto el estado como la etapa.

## Migraciones

`0008_clientes_y_comercial.sql`. Con el despliegue automático de GitHub se aplica sola al llegar el
PR a `main`. Lo que hace con los datos que ya existen:

- Cada cotización toma la etapa de su estado: Comprada pasa a "Orden de compra recibida" si tiene
  número o fecha de OC, si no a "Aceptada"; No se concretó pasa a "Rechazada" (se puede corregir a
  Cancelada o Vencida en el expediente). Lo mismo en su historial.
- La fecha de envío se toma de su historial.
- Cada cotización con número o fecha de OC tiene ya su orden de compra registrada (sin importe).
- Las fichas de clientes se crean la primera vez que se abre la plataforma (no en la migración,
  porque agrupar nombres sin acentos no se puede hacer bien en SQL). Queda en el historial con el
  origen "fichas de clientes (Fase 3)".

## Pruebas realizadas

- `npm run typecheck` sin errores.
- `npm test`: 78 pruebas (11 nuevas de esta fase): el estado de antes sigue funcionando y toma su
  etapa, fechas de envío y aceptación, servicios creados una sola vez al aceptar, fichas de cliente
  sin distinguir acentos, renombrar el cliente con historial, duplicados y bajas bloqueadas,
  contacto de otro cliente, orden de compra que mueve la cotización y libera los servicios,
  cotización cerrada que no se reabre, facturas que heredan la cotización, indicadores con su
  criterio y clasificación de clientes.
- `npm run test:e2e` (escritorio y celular): las pruebas anteriores ajustadas a los nombres de las
  etapas, más una nueva: cotización con orden de compra, ficha de cliente creada sola, embudo,
  órdenes de compra e indicadores.
- Revisión visual en el modo demo de las cuatro pantallas y las fichas, y arrastrar una cotización
  a Aceptada en el embudo (creó sus 2 servicios y mostró el aviso).

## Pendientes y limitaciones

- **Catálogos de servicios y de normas** pasan a la Fase 4 (en el menú dicen "Fase 4").
- **El estado de la orden** (Facturada, Pagada) se elige a mano; no cambia solo al registrar
  facturas o pagos, para no contradecir lo que capture administración.
- Si se quita la última orden de compra de una cotización, la cotización conserva el número y la
  fecha que tenía (no se borra información).
- Los importes no se convierten entre monedas: los indicadores se ven por moneda.
- Los tiempos promedio son en días naturales, no hábiles.
- Arrastrar en el embudo es con mouse; en celular la etapa se cambia en el expediente.
- El historial guarda el rol, no el nombre de la persona (usuarios con nombre en la Fase 6).
