/**
 * Catálogos del laboratorio. La página los recibe de GET /api/v1/catalog,
 * así que cambiar algo aquí basta para que aparezca en todos lados.
 */

/**
 * Etapas de una muestra, en orden. `phase` separa la parte administrativa
 * (antes de entregar probetas al consultor) de la evaluación.
 * `owner` dice de quién depende avanzar: "admin" o "tester" son de Rodrigo
 * si la muestra tiene marcada esa parte como suya; el resto es espera de otros.
 * `activity` es el tipo de actividad que se cronometra al trabajar en esa etapa.
 */
export const STAGES = [
  { key: "recibo_muestra", name: "Recibo de muestra", phase: "admin", owner: "admin", who: "Recibir material y hacer el recibo", activity: "recibo" },
  { key: "vobo", name: "En VoBo", phase: "admin", owner: "cliente", who: "Espera el VoBo del cliente", activity: "maquinado" },
  { key: "maquinado", name: "En maquinado", phase: "admin", owner: "taller", who: "Taller", activity: "maquinado" },
  { key: "probetas", name: "Probetas listas", phase: "admin", owner: "admin", who: "Recoger y entregar a consultor" },
  { key: "recibido", name: "Recibido por consultor", phase: "eval", owner: "tester", who: "Por iniciar acondicionamiento", activity: "prueba" },
  { key: "acondicionando", name: "Acondicionando", phase: "eval", owner: "espera", who: "Tiempo de norma" },
  { key: "prueba", name: "En prueba", phase: "eval", owner: "tester", who: "Consultor", activity: "prueba" },
  { key: "reporte", name: "Elaborando reporte", phase: "eval", owner: "tester", who: "Consultor", activity: "reporte" },
  { key: "revision", name: "En revisión", phase: "eval", owner: "par", who: "Revisión de par", activity: "revision" },
  { key: "entregado", name: "Entregado", phase: "eval", owner: "nadie", who: "Liberado en Drive" },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];
export const STAGE_KEYS = STAGES.map((s) => s.key) as [StageKey, ...StageKey[]];

/** Estados de una cotización (módulo administrativo). */
export const QUOTE_STATUSES = [
  { key: "elaboracion", name: "En elaboración", who: "Cotizar y revisar norma" },
  { key: "enviada", name: "Enviada al cliente", who: "Espera respuesta" },
  { key: "seguimiento", name: "En seguimiento", who: "Dar seguimiento" },
  { key: "comprada", name: "Comprada", who: "Pasa a muestras" },
  { key: "perdida", name: "No se concretó", who: "Cerrada" },
] as const;

export type QuoteStatusKey = (typeof QUOTE_STATUSES)[number]["key"];
export const QUOTE_STATUS_KEYS = QUOTE_STATUSES.map((s) => s.key) as [QuoteStatusKey, ...QuoteStatusKey[]];

/** Pruebas que hace el laboratorio. Flexión, tensión e impacto van por separado. */
export const TESTS = [
  "Flamabilidad Horizontal",
  "FTIR",
  "Color y Brillo",
  "VICAT",
  "Prueba de Flexión",
  "Prueba de Tensión",
  "Prueba de Impacto",
  "Caída de Bola",
  "Comportamiento a Alta Temperatura",
  "Comportamiento a Baja Temperatura",
  "PV1200",
  "Densidad",
  "Cenizas",
  "Formaldehídos",
  "Olor",
  "Fogging",
  "Índice de Fluidez",
] as const;

/** Una cotización enviada que no se ha comprado pide seguimiento cada tantos días naturales. */
export const FOLLOW_UP_DAYS = 15;

/** Para flamabilidad el acondicionamiento dura de 1 a 7 días naturales. */
export const CONDITIONING_LIMITS: Record<string, { minDays: number; maxDays: number }> = {
  "Flamabilidad Horizontal": { minDays: 1, maxDays: 7 },
};

/** Tipos de actividad para el registro de tiempo, agrupados en administrativo / evaluación / otro. */
export const ACTIVITY_TYPES = [
  { key: "cotizacion", name: "Elaborar cotización", group: "admin" },
  { key: "norma", name: "Revisar norma y alcance", group: "admin" },
  { key: "seguimiento", name: "Seguimiento a cotizaciones y solicitudes", group: "admin" },
  { key: "clientes", name: "Atención a clientes", group: "admin" },
  { key: "recibo", name: "Recibo de muestra", group: "admin" },
  { key: "maquinado", name: "VoBo y orden de maquinado", group: "admin" },
  { key: "prueba", name: "Pruebas de laboratorio", group: "eval" },
  { key: "reporte", name: "Elaboración de reporte", group: "eval" },
  { key: "revision", name: "Revisión de reportes de par", group: "eval" },
  { key: "otra", name: "Otra actividad", group: "otro" },
] as const;

export type ActivityTypeKey = (typeof ACTIVITY_TYPES)[number]["key"];
export const ACTIVITY_TYPE_KEYS = ACTIVITY_TYPES.map((a) => a.key) as [ActivityTypeKey, ...ActivityTypeKey[]];

export const ACTIVITY_GROUPS = [
  { key: "admin", name: "Administrativo" },
  { key: "eval", name: "Evaluación de muestras" },
  { key: "otro", name: "Otro" },
] as const;

// --- Control maestro de servicios (Fase 1) -------------------------------------------------------
// Estados independientes de cada servicio. Cadena vacía = sin dato (nunca se inventa un estado).

export const MATERIAL_STATUSES = [
  { key: "sin_material", name: "Sin material", tone: "pending" },
  { key: "parcial", name: "Material parcial", tone: "pending" },
  { key: "completo", name: "Material completo", tone: "done" },
] as const;

export const RECEIPT_STATUSES = [
  { key: "pendiente", name: "Pendiente de recibo", tone: "pending" },
  { key: "vobo", name: "Pendiente de VoBo", tone: "review" },
  { key: "aprobado", name: "Recibo aprobado", tone: "done" },
] as const;

export const PO_STATUSES = [
  { key: "no_requerida", name: "OC no requerida", tone: "idle" },
  { key: "pendiente", name: "Pendiente de OC", tone: "blocked" },
  { key: "recibida", name: "OC recibida", tone: "done" },
] as const;

export const PAYMENT_STATUSES = [
  { key: "pendiente", name: "Pendiente de pago", tone: "blocked" },
  { key: "parcial", name: "Pago parcial", tone: "pending" },
  { key: "pagado", name: "Pagado", tone: "done" },
  { key: "credito", name: "Crédito autorizado", tone: "done" },
  { key: "validacion", name: "Pendiente de validación administrativa", tone: "review" },
  { key: "no_aplica", name: "No aplica", tone: "idle" },
] as const;

export const REPORT_STATUSES = [
  { key: "pendiente", name: "Pendiente de elaborar", tone: "idle" },
  { key: "elaborando", name: "En elaboración", tone: "progress" },
  { key: "revision", name: "En revisión", tone: "review" },
  { key: "correccion", name: "En corrección", tone: "blocked" },
  { key: "autorizacion", name: "Pendiente de autorización", tone: "review" },
  { key: "terminado", name: "Terminado", tone: "done" },
  { key: "enviado", name: "Enviado", tone: "done" },
] as const;

export const MACHINING_OPTIONS = [
  { key: "si", name: "Sí requiere", tone: "progress" },
  { key: "no", name: "No requiere", tone: "idle" },
] as const;

const keysOf = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [T[number]["key"], ...T[number]["key"][]];
export const MATERIAL_KEYS = keysOf(MATERIAL_STATUSES);
export const RECEIPT_KEYS = keysOf(RECEIPT_STATUSES);
export const PO_KEYS = keysOf(PO_STATUSES);
export const PAYMENT_KEYS = keysOf(PAYMENT_STATUSES);
export const REPORT_KEYS = keysOf(REPORT_STATUSES);
export const MACHINING_KEYS = keysOf(MACHINING_OPTIONS);

/**
 * Campos de un servicio, en el orden de la tabla del Control maestro. La página arma con esta lista
 * las columnas, la edición en celda y el mapeo del importador de Excel.
 * type: text | long | number | date (fecha y hora ISO) | day (AAAA-MM-DD) | enum | stage | bool
 */
export const SERVICE_FIELDS = [
  { key: "quote", name: "Cotización", type: "text", group: "Comercial", pinned: true },
  { key: "client", name: "Cliente", type: "text", group: "Comercial", pinned: true },
  { key: "itemNo", name: "Partida", type: "text", group: "Servicio", pinned: true },
  { key: "quantity", name: "Cantidad", type: "number", group: "Servicio" },
  { key: "description", name: "Descripción del servicio", type: "long", group: "Servicio" },
  { key: "test", name: "Tipo de ensayo", type: "text", group: "Servicio" },
  { key: "standard", name: "Norma", type: "text", group: "Servicio" },
  { key: "standardVersion", name: "Versión de la norma", type: "text", group: "Servicio" },
  { key: "clientSpec", name: "Especificación del cliente", type: "text", group: "Servicio" },
  { key: "acceptance", name: "Criterio de aceptación", type: "long", group: "Servicio" },
  { key: "receipt", name: "Recibo de muestra", type: "text", group: "Muestra" },
  { key: "receiptStatus", name: "Estado del recibo", type: "enum", options: "receiptStatuses", group: "Muestra" },
  { key: "receiptApprovedAt", name: "Aprobación del recibo", type: "date", group: "Muestra" },
  { key: "code", name: "ID de muestra", type: "text", group: "Muestra" },
  { key: "partNumber", name: "Número de parte", type: "text", group: "Muestra" },
  { key: "material", name: "Material", type: "text", group: "Muestra" },
  { key: "materialStatus", name: "Recepción de material", type: "enum", options: "materialStatuses", group: "Muestra" },
  { key: "pieces", name: "Piezas / probetas", type: "text", group: "Muestra" },
  { key: "specimenSize", name: "Tamaño de probetas", type: "text", group: "Muestra" },
  { key: "machining", name: "Maquinado", type: "enum", options: "machiningOptions", group: "Muestra" },
  { key: "workOrder", name: "Orden de trabajo", type: "text", group: "Servicio" },
  { key: "consultant", name: "Responsable", type: "text", group: "Servicio" },
  { key: "equipment", name: "Equipo", type: "text", group: "Servicio" },
  { key: "stage", name: "Etapa", type: "stage", group: "Servicio" },
  { key: "receivedAt", name: "Recepción de probetas", type: "date", group: "Fechas" },
  { key: "conditioningStart", name: "Inicio de acondicionamiento", type: "date", group: "Fechas" },
  { key: "conditioningEnd", name: "Fin de acondicionamiento", type: "date", group: "Fechas" },
  { key: "testStart", name: "Inicio del ensayo", type: "date", group: "Fechas" },
  { key: "testEnd", name: "Fin del ensayo", type: "date", group: "Fechas" },
  { key: "dueOn", name: "Fecha compromiso", type: "day", group: "Fechas" },
  { key: "finishedAt", name: "Finalización real", type: "date", group: "Fechas" },
  { key: "reportNo", name: "Informe", type: "text", group: "Informe" },
  { key: "reportStatus", name: "Estado del informe", type: "enum", options: "reportStatuses", group: "Informe" },
  { key: "reportSentAt", name: "Envío del informe", type: "date", group: "Informe" },
  { key: "poStatus", name: "Orden de compra", type: "enum", options: "poStatuses", group: "Administrativo" },
  { key: "paymentStatus", name: "Pago", type: "enum", options: "paymentStatuses", group: "Administrativo" },
  { key: "nextAction", name: "Próxima acción", type: "text", group: "Seguimiento" },
  { key: "notes", name: "Notas", type: "long", group: "Seguimiento" },
] as const;
