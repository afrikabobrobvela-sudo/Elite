/**
 * Catálogos del laboratorio. La página los recibe de GET /api/v1/catalog,
 * así que cambiar algo aquí basta para que aparezca en todos lados.
 */

/**
 * Etapas de un servicio, en orden. `column` es la gran columna del tablero Kanban (1 a 5) y cada
 * etapa es una subetapa de su columna. `phase` separa la parte administrativa (antes de entregar
 * probetas al consultor), la evaluación y el cierre. `owner` dice de quién depende avanzar: "admin"
 * o "tester" son de Rodrigo si el servicio tiene marcada esa parte como suya; el resto es espera de
 * otros. `activity` es el tipo de actividad que se cronometra al trabajar en esa etapa.
 * `tech` y `doc` son el estado técnico y el documental que corresponden a la etapa.
 * `applies` (opcional): la etapa solo se sugiere como siguiente si el campo tiene uno de esos valores
 * (por ejemplo, "Pendiente de pago" solo si el pago está pendiente). Moverla a mano siempre se puede.
 * Las claves de etapas anteriores (recibo_muestra, vobo, maquinado, probetas, recibido, acondicionando,
 * prueba, reporte, revision, entregado) no cambian: el historial existente sigue igual.
 */
export const STAGES = [
  // 1. Por iniciar
  { key: "pendiente_oc", name: "Pendiente de orden de compra", column: 1, phase: "admin", owner: "cliente", who: "Espera la orden de compra", tech: "no_iniciado", doc: "pendiente", applies: { field: "poStatus", in: ["pendiente"] } },
  { key: "pendiente_material", name: "Pendiente de material", column: 1, phase: "admin", owner: "cliente", who: "Espera el material del cliente", tech: "no_iniciado", doc: "pendiente", applies: { field: "materialStatus", in: ["", "sin_material", "parcial"] } },
  { key: "material_recibido", name: "Material recibido", column: 1, phase: "admin", owner: "admin", who: "Revisar el material", activity: "recibo", tech: "no_iniciado", doc: "pendiente" },
  { key: "recibo_muestra", name: "Elaboración de recibo de muestra", column: 1, phase: "admin", owner: "admin", who: "Hacer el recibo de muestra", activity: "recibo", tech: "no_iniciado", doc: "pendiente" },
  { key: "vobo", name: "Pendiente de VoBo del cliente", column: 1, phase: "admin", owner: "cliente", who: "Espera el VoBo del cliente", activity: "maquinado", tech: "no_iniciado", doc: "pendiente" },
  // 2. Preparación
  { key: "pendiente_maquinado", name: "Pendiente de maquinado", column: 2, phase: "admin", owner: "admin", who: "Mandar orden de maquinado", activity: "maquinado", tech: "preparacion", doc: "pendiente", applies: { field: "machining", in: ["", "si"] } },
  { key: "maquinado", name: "En maquinado", column: 2, phase: "admin", owner: "taller", who: "Taller", tech: "maquinado", doc: "pendiente", applies: { field: "machining", in: ["", "si"] } },
  { key: "probetas", name: "Probetas listas", column: 2, phase: "admin", owner: "admin", who: "Recoger y entregar a consultor", tech: "preparacion", doc: "pendiente" },
  { key: "recibido", name: "Recibido por consultor", column: 2, phase: "eval", owner: "tester", who: "Por iniciar", activity: "prueba", tech: "preparacion", doc: "pendiente" },
  { key: "pendiente_acond", name: "Pendiente de acondicionamiento", column: 2, phase: "eval", owner: "tester", who: "Iniciar acondicionamiento", activity: "prueba", tech: "preparacion", doc: "pendiente", applies: { field: "conditioning", in: ["", "si"] } },
  // 3. Evaluación
  { key: "acondicionando", name: "En acondicionamiento", column: 3, phase: "eval", owner: "espera", who: "Tiempo de norma", tech: "acondicionamiento", doc: "pendiente", applies: { field: "conditioning", in: ["", "si"] } },
  { key: "acond_terminado", name: "Acondicionamiento finalizado", column: 3, phase: "eval", owner: "tester", who: "Sacar del acondicionamiento", activity: "prueba", tech: "acondicionamiento", doc: "pendiente", applies: { field: "conditioning", in: ["", "si"] } },
  { key: "pendiente_ensayo", name: "Pendiente de ensayo", column: 3, phase: "eval", owner: "tester", who: "Iniciar el ensayo", activity: "prueba", tech: "evaluacion", doc: "pendiente" },
  { key: "prueba", name: "En prueba", column: 3, phase: "eval", owner: "tester", who: "Consultor", activity: "prueba", tech: "evaluacion", doc: "pendiente" },
  { key: "evaluacion_terminada", name: "Evaluación finalizada", column: 3, phase: "eval", owner: "tester", who: "Pasar a informe", tech: "evaluacion_terminada", doc: "pendiente" },
  // 4. Informes
  { key: "pendiente_informe", name: "Pendiente de elaboración", column: 4, phase: "eval", owner: "tester", who: "Elaborar el informe", activity: "reporte", tech: "informe", doc: "pendiente" },
  { key: "reporte", name: "Elaborando informe", column: 4, phase: "eval", owner: "tester", who: "Consultor", activity: "reporte", tech: "informe", doc: "elaboracion" },
  { key: "revision", name: "En revisión", column: 4, phase: "eval", owner: "par", who: "Revisión de par", activity: "revision", tech: "revision", doc: "revision" },
  { key: "correccion", name: "En corrección", column: 4, phase: "eval", owner: "tester", who: "Corregir el informe", activity: "reporte", tech: "informe", doc: "elaboracion" },
  { key: "autorizacion", name: "Pendiente de autorización", column: 4, phase: "eval", owner: "firma", who: "Signatario autorizado", tech: "revision", doc: "revision" },
  { key: "informe_terminado", name: "Informe terminado", column: 4, phase: "eval", owner: "admin", who: "Liberar el informe", tech: "autorizado", doc: "autorizado" },
  // 5. Liberación y cierre
  { key: "pendiente_oc_cierre", name: "Pendiente de orden de compra (cierre)", column: 5, phase: "cierre", owner: "cliente", who: "Espera la orden de compra", tech: "autorizado", doc: "liberacion", applies: { field: "poStatus", in: ["pendiente"] } },
  { key: "pendiente_pago", name: "Pendiente de pago", column: 5, phase: "cierre", owner: "cliente", who: "Espera el pago", tech: "autorizado", doc: "liberacion", applies: { field: "paymentStatus", in: ["pendiente", "parcial"] } },
  { key: "pendiente_admin", name: "Pendiente de autorización administrativa", column: 5, phase: "cierre", owner: "administracion", who: "Área administrativa", tech: "autorizado", doc: "liberacion", applies: { field: "paymentStatus", in: ["validacion"] } },
  { key: "listo_envio", name: "Listo para envío", column: 5, phase: "cierre", owner: "admin", who: "Enviar el informe", tech: "autorizado", doc: "listo" },
  { key: "entregado", name: "Informe enviado", column: 5, phase: "cierre", owner: "nadie", who: "Cerrar el servicio", tech: "finalizado", doc: "enviado", done: true },
  { key: "cerrado", name: "Servicio cerrado", column: 5, phase: "cierre", owner: "nadie", who: "Terminado", tech: "finalizado", doc: "enviado", done: true },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];
export const STAGE_KEYS = STAGES.map((s) => s.key) as [StageKey, ...StageKey[]];
/** Etapas terminales: el informe ya se envió. */
export const DONE_STAGES: StageKey[] = STAGES.filter((s) => "done" in s && s.done).map((s) => s.key);

/** Las cinco grandes columnas del tablero Kanban. */
export const BOARD_COLUMNS = [
  { key: 1, name: "Por iniciar" },
  { key: 2, name: "Preparación" },
  { key: 3, name: "Evaluación" },
  { key: 4, name: "Informes" },
  { key: 5, name: "Liberación y cierre" },
] as const;

/** Las 10 etapas del tablero original (vista detallada). */
export const CLASSIC_STAGES: StageKey[] = [
  "recibo_muestra", "vobo", "maquinado", "probetas", "recibido", "acondicionando", "prueba", "reporte", "revision", "entregado",
];

/** Estado técnico (se calcula de la etapa). */
export const TECH_STATUSES = [
  { key: "no_iniciado", name: "No iniciado", tone: "idle" },
  { key: "preparacion", name: "En preparación", tone: "progress" },
  { key: "maquinado", name: "En maquinado", tone: "progress" },
  { key: "acondicionamiento", name: "En acondicionamiento", tone: "progress" },
  { key: "evaluacion", name: "En evaluación", tone: "progress" },
  { key: "evaluacion_terminada", name: "Evaluación terminada", tone: "done" },
  { key: "informe", name: "En elaboración de informe", tone: "progress" },
  { key: "revision", name: "En revisión", tone: "review" },
  { key: "autorizado", name: "Informe autorizado", tone: "done" },
  { key: "finalizado", name: "Finalizado", tone: "done" },
] as const;

/** Estado de entrega documental (se calcula de la etapa). */
export const DOC_STATUSES = [
  { key: "pendiente", name: "Pendiente de informe", tone: "idle" },
  { key: "elaboracion", name: "Informe en elaboración", tone: "progress" },
  { key: "revision", name: "Informe en revisión", tone: "review" },
  { key: "autorizado", name: "Informe autorizado", tone: "done" },
  { key: "liberacion", name: "Pendiente de liberación", tone: "blocked" },
  { key: "listo", name: "Listo para envío", tone: "pending" },
  { key: "enviado", name: "Enviado", tone: "done" },
] as const;

/** Estados de una cotización (módulo administrativo). */
export const QUOTE_STATUSES = [
  { key: "elaboracion", name: "En elaboración", who: "Cotizar y revisar norma" },
  { key: "enviada", name: "Enviada al cliente", who: "Espera respuesta" },
  { key: "seguimiento", name: "En seguimiento", who: "Dar seguimiento" },
  { key: "comprada", name: "Comprada", who: "Pasa a muestras" },
  { key: "perdida", name: "No se concretó", who: "Cerrada" },
] as const;

export type QuoteStatusKey = (typeof QUOTE_STATUSES)[number]["key"];

/**
 * Etapas comerciales (Fase 3). El estado de arriba se conserva como el grupo de cada etapa: así las
 * cotizaciones de antes siguen igual y el tablero de Cotizaciones no cambia. `group`: abierta
 * (esperando algo), ganada o cerrada sin venta.
 */
export const COMMERCIAL_STAGES = [
  { key: "solicitud", name: "Solicitud recibida", status: "elaboracion", group: "abierta", tone: "idle" },
  { key: "elaboracion", name: "Elaborando cotización", status: "elaboracion", group: "abierta", tone: "progress" },
  { key: "enviada", name: "Cotización enviada", status: "enviada", group: "abierta", tone: "pending" },
  { key: "seguimiento", name: "Pendiente de seguimiento", status: "seguimiento", group: "abierta", tone: "pending" },
  { key: "negociacion", name: "En negociación", status: "seguimiento", group: "abierta", tone: "review" },
  { key: "aceptada", name: "Aceptada", status: "comprada", group: "ganada", tone: "done" },
  { key: "pendiente_oc", name: "Pendiente de orden de compra", status: "comprada", group: "ganada", tone: "blocked" },
  { key: "oc_recibida", name: "Orden de compra recibida", status: "comprada", group: "ganada", tone: "done" },
  { key: "rechazada", name: "Rechazada", status: "perdida", group: "cerrada", tone: "idle" },
  { key: "cancelada", name: "Cancelada", status: "perdida", group: "cerrada", tone: "idle" },
  { key: "vencida", name: "Vencida", status: "perdida", group: "cerrada", tone: "idle" },
] as const;
export type CommercialStageKey = (typeof COMMERCIAL_STAGES)[number]["key"];
export const COMMERCIAL_STAGE_KEYS = COMMERCIAL_STAGES.map((s) => s.key) as [CommercialStageKey, ...CommercialStageKey[]];
/** Etapa que toma una cotización cuando solo se indica el estado de antes. */
export const STAGE_FOR_STATUS: Record<QuoteStatusKey, CommercialStageKey> = {
  elaboracion: "elaboracion", enviada: "enviada", seguimiento: "seguimiento", comprada: "oc_recibida", perdida: "rechazada",
};
export const statusForStage = (stage: CommercialStageKey): QuoteStatusKey =>
  COMMERCIAL_STAGES.find((s) => s.key === stage)!.status as QuoteStatusKey;

/** Orden de compra: seguimiento administrativo. */
export const PURCHASE_ORDER_STATUSES = [
  { key: "recibida", name: "Recibida", tone: "progress" },
  { key: "facturada", name: "Facturada", tone: "review" },
  { key: "pagada", name: "Pagada", tone: "done" },
  { key: "cancelada", name: "Cancelada", tone: "idle" },
] as const;

/** Movimientos administrativos de una cotización u orden de compra. */
export const BILLING_KINDS = [
  { key: "factura", name: "Factura" },
  { key: "pago", name: "Pago recibido" },
] as const;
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
// Las claves de antes se conservan (hay registros con ellas); en la Fase 5 se agregan las demás
// categorías y se agrupan en comercial, técnico, administrativo y otras.
export const ACTIVITY_TYPES = [
  { key: "cotizacion", name: "Elaboración de cotizaciones", group: "comercial" },
  { key: "seguimiento", name: "Seguimiento comercial", group: "comercial" },
  { key: "clientes", name: "Atención a clientes", group: "comercial" },
  { key: "norma", name: "Revisión de normas y alcance", group: "tecnico" },
  { key: "recepcion", name: "Recepción de muestras", group: "tecnico" },
  { key: "probetas", name: "Preparación de probetas", group: "tecnico" },
  { key: "maquinado", name: "Maquinado (VoBo y orden)", group: "tecnico" },
  { key: "acondicionamiento", name: "Acondicionamiento (montar y retirar)", group: "tecnico" },
  { key: "prueba", name: "Ejecución de ensayos", group: "tecnico" },
  { key: "reporte", name: "Elaboración de informes", group: "tecnico" },
  { key: "revision", name: "Revisión de informes", group: "tecnico" },
  { key: "calidad", name: "Actividades de calidad", group: "tecnico" },
  { key: "mantenimiento", name: "Mantenimiento de equipos", group: "tecnico" },
  { key: "recibo", name: "Elaboración de recibos", group: "administrativo" },
  { key: "administrativas", name: "Actividades administrativas", group: "administrativo" },
  { key: "capacitacion", name: "Capacitación", group: "otro" },
  { key: "academia", name: "Servicio a la academia", group: "otro" },
  { key: "investigacion", name: "Investigación y desarrollo", group: "otro" },
  { key: "plataformas", name: "Desarrollo y mejora de plataformas", group: "otro" },
  { key: "reuniones", name: "Reuniones", group: "otro" },
  { key: "otra", name: "Otras actividades", group: "otro" },
] as const;

export type ActivityTypeKey = (typeof ACTIVITY_TYPES)[number]["key"];
export const ACTIVITY_TYPE_KEYS = ACTIVITY_TYPES.map((a) => a.key) as [ActivityTypeKey, ...ActivityTypeKey[]];

export const ACTIVITY_GROUPS = [
  { key: "comercial", name: "Comercial" },
  { key: "tecnico", name: "Técnico" },
  { key: "administrativo", name: "Administrativo" },
  { key: "otro", name: "Otras" },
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

/** ¿El ensayo lleva acondicionamiento? Con "no" se saltan sus tres etapas (p. ej. FTIR). */
export const CONDITIONING_OPTIONS = [
  { key: "si", name: "Sí lleva", tone: "progress" },
  { key: "no", name: "No lleva", tone: "idle" },
] as const;
export const CONDITIONING_KEYS = keysOf(CONDITIONING_OPTIONS);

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
  { key: "conditioning", name: "Acondicionamiento", type: "enum", options: "conditioningOptions", group: "Servicio" },
  { key: "workOrder", name: "Orden de trabajo", type: "text", group: "Servicio" },
  { key: "consultant", name: "Responsable", type: "text", group: "Servicio" },
  { key: "equipment", name: "Equipo", type: "text", group: "Servicio" },
  { key: "stage", name: "Etapa", type: "stage", group: "Servicio" },
  // Calculados (no se editan): salen de la etapa, las evaluaciones y los estados administrativos.
  { key: "techStatus", name: "Estado técnico", type: "computed", group: "Avance" },
  { key: "docStatus", name: "Estado documental", type: "computed", group: "Avance" },
  { key: "techProgress", name: "Avance técnico", type: "computed", group: "Avance" },
  { key: "docProgress", name: "Avance documental", type: "computed", group: "Avance" },
  { key: "adminProgress", name: "Avance administrativo", type: "computed", group: "Avance" },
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

// --- Integración operativa (Fase 2) --------------------------------------------------------------

/** Muestra física: estado de preparación. */
export const PREP_STATUSES = [
  { key: "sin_preparar", name: "Sin preparar", tone: "idle" },
  { key: "en_preparacion", name: "En preparación", tone: "progress" },
  { key: "lista", name: "Lista", tone: "done" },
] as const;

/** Muestra física: disposición final. */
export const DISPOSITIONS = [
  { key: "resguardo", name: "En resguardo", tone: "pending" },
  { key: "devolucion", name: "Devuelta al cliente", tone: "done" },
  { key: "scrap", name: "Dispuesta como scrap", tone: "done" },
] as const;

/** Lote de probetas. */
export const SPECIMEN_STATUSES = [
  { key: "por_preparar", name: "Por preparar", tone: "idle" },
  { key: "en_maquinado", name: "En maquinado", tone: "progress" },
  { key: "listas", name: "Listas", tone: "done" },
  { key: "ensayadas", name: "Ensayadas", tone: "done" },
  { key: "descartadas", name: "Descartadas", tone: "idle" },
] as const;

/** Evaluación (ensayo de un servicio sobre una muestra). */
export const EVALUATION_STATUSES = [
  { key: "pendiente", name: "Pendiente", tone: "idle" },
  { key: "acondicionando", name: "En acondicionamiento", tone: "pending" },
  { key: "en_prueba", name: "En prueba", tone: "progress" },
  { key: "detenida", name: "Detenida", tone: "blocked" },
  { key: "terminada", name: "Terminada", tone: "done" },
] as const;

export const REPORT_KINDS = [
  { key: "resultados", name: "Informe de resultados" },
  { key: "parcial", name: "Informe parcial" },
  { key: "complementario", name: "Informe complementario" },
  { key: "revision", name: "Reemisión / revisión" },
] as const;

export const DOCUMENT_CATEGORIES = [
  { key: "cotizacion", name: "Cotización" },
  { key: "orden_compra", name: "Orden de compra" },
  { key: "recibo", name: "Recibo de muestra" },
  { key: "orden_trabajo", name: "Orden de trabajo" },
  { key: "fotografia", name: "Fotografía" },
  { key: "ficha_tecnica", name: "Ficha técnica de material" },
  { key: "cliente", name: "Documento del cliente" },
  { key: "registro_ensayo", name: "Registro de ensayo" },
  { key: "informe", name: "Informe de resultados" },
  { key: "administrativo", name: "Comprobante o documento administrativo" },
  { key: "otro", name: "Otro" },
] as const;

export const COMMENT_KINDS = [
  { key: "comentario", name: "Comentario" },
  { key: "comunicacion", name: "Comunicación con el cliente" },
  { key: "llamada", name: "Llamada con el cliente" },
  { key: "correo", name: "Correo con el cliente" },
  { key: "reunion", name: "Reunión o visita" },
] as const;

/** Tamaño máximo de un archivo adjunto (se guarda en la base en partes de 1 MB). */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/**
 * Reglas de negocio configurables. Cada una revisa un campo al pasar a la etapa `at` (o más allá)
 * desde una anterior. `bad`: valores que la incumplen; un campo vacío (sin dato) no la incumple.
 * En Configuración cada regla se pone en "no revisar", "avisar" o "bloquear".
 */
export const RULES = [
  { key: "material_antes_de_preparar", name: "No pasar a Preparación sin material", at: "pendiente_maquinado", field: "materialStatus", bad: ["sin_material"], message: "El material no ha llegado" },
  { key: "vobo_antes_de_maquinar", name: "No maquinar sin el VoBo del recibo", at: "maquinado", field: "receiptStatus", bad: ["pendiente", "vobo"], message: "El recibo no tiene VoBo" },
  { key: "oc_antes_de_enviar", name: "No enviar el informe sin orden de compra", at: "listo_envio", field: "poStatus", bad: ["pendiente"], message: "Falta la orden de compra" },
  { key: "pago_antes_de_enviar", name: "No enviar el informe sin pago resuelto", at: "listo_envio", field: "paymentStatus", bad: ["pendiente", "parcial", "validacion"], message: "El pago no está resuelto" },
] as const;
export const RULE_MODES = ["off", "warn", "block"] as const;
export type RuleMode = (typeof RULE_MODES)[number];
export const DEFAULT_RULE_MODE: RuleMode = "warn";

/**
 * Ponderación del avance técnico: cuánto pesa la preparación, el acondicionamiento y el ensayo.
 * Se puede cambiar en Configuración, en general y por tipo de ensayo.
 */
export const DEFAULT_WEIGHTS = { prep: 25, cond: 25, test: 50 } as const;


// --- Planificación (Fase 4) ----------------------------------------------------------------------

/**
 * Actividades que se programan en el calendario. `continuous`: de fábrica corre sola (acondicionamiento,
 * exposición, ciclo) — ocupa el equipo pero no es tiempo del consultor, y no se detiene en días inhábiles.
 * `stages`: etapas del servicio a las que corresponde (para sugerir la actividad).
 */
export const SCHEDULE_KINDS = [
  { key: "recepcion", name: "Recepción de muestras", continuous: false, tone: "idle" },
  { key: "maquinado", name: "Maquinado", continuous: false, tone: "progress" },
  { key: "acondicionamiento", name: "Acondicionamiento", continuous: true, tone: "pending" },
  { key: "ensayo", name: "Ensayo", continuous: false, tone: "progress" },
  { key: "exposicion", name: "Exposición térmica", continuous: true, tone: "pending" },
  { key: "ciclo", name: "Ciclo climático", continuous: true, tone: "pending" },
  { key: "retiro", name: "Retiro de muestras", continuous: false, tone: "idle" },
  { key: "informe", name: "Elaboración de informe", continuous: false, tone: "progress" },
  { key: "revision", name: "Revisión de informe", continuous: false, tone: "review" },
  { key: "otra", name: "Otra actividad", continuous: false, tone: "idle" },
] as const;

export const SCHEDULE_STATUSES = [
  { key: "programada", name: "Programada", tone: "idle" },
  { key: "en_curso", name: "En curso", tone: "progress" },
  { key: "terminada", name: "Terminada", tone: "done" },
  { key: "cancelada", name: "Cancelada", tone: "idle" },
] as const;

/** Duraciones típicas de acondicionamiento y exposición, en horas (botones rápidos al programar). */
export const DURATION_PRESETS = [24, 48, 72, 240] as const;

export const EQUIPMENT_STATUSES = [
  { key: "operativo", name: "Operativo", tone: "done" },
  { key: "mantenimiento", name: "En mantenimiento", tone: "blocked" },
  { key: "fuera_servicio", name: "Fuera de servicio", tone: "late" },
  { key: "baja", name: "Dado de baja", tone: "idle" },
] as const;

export const TASK_PRIORITIES = [
  { key: "alta", name: "Alta", tone: "late" },
  { key: "media", name: "Media", tone: "pending" },
  { key: "baja", name: "Baja", tone: "idle" },
] as const;

export const TASK_STATUSES = [
  { key: "abierta", name: "Abierta", tone: "progress" },
  { key: "hecha", name: "Hecha", tone: "done" },
  { key: "descartada", name: "Descartada", tone: "idle" },
] as const;

/** De quién depende una tarea o alerta. */
export const WAITING_ON = [
  { key: "yo", name: "Me toca", tone: "progress" },
  { key: "cliente", name: "Espera al cliente", tone: "pending" },
  { key: "taller", name: "Espera al taller", tone: "pending" },
  { key: "administracion", name: "Espera a administración", tone: "pending" },
  { key: "otro_consultor", name: "Espera a otro consultor", tone: "pending" },
  { key: "otro", name: "Espera a alguien más", tone: "pending" },
] as const;

/**
 * Alertas. Se calculan de los datos cada vez (no se guardan), así que una misma condición nunca
 * genera dos alertas. `days` / `hours`: umbral de fábrica, configurable en Configuración.
 */
export const ALERT_RULES = [
  { key: "cot_sin_respuesta", name: "Cotización enviada sin respuesta", group: "comercial", priority: "media", days: 15 },
  { key: "cot_por_vencer", name: "Cotización próxima a vencer", group: "comercial", priority: "media", days: 3 },
  { key: "cot_sin_oc", name: "Cotización aceptada sin orden de compra", group: "comercial", priority: "media", days: 5 },
  { key: "oc_sin_material", name: "Orden de compra recibida sin material", group: "operativa", priority: "media", days: 5 },
  { key: "recibo_sin_aprobar", name: "Recibo de muestra pendiente de aprobación", group: "operativa", priority: "media", days: 2 },
  { key: "probetas_listas", name: "Probetas listas pendientes de recoger", group: "operativa", priority: "media", days: 1 },
  { key: "acond_por_terminar", name: "Acondicionamiento próximo a finalizar", group: "operativa", priority: "alta", hours: 24 },
  { key: "ensayo_por_iniciar", name: "Ensayo pendiente de iniciar", group: "operativa", priority: "media", days: 1 },
  { key: "exposicion_por_terminar", name: "Exposición o ciclo próximo a finalizar", group: "operativa", priority: "alta", hours: 24 },
  { key: "informe_por_elaborar", name: "Informe pendiente de elaboración", group: "documental", priority: "media", days: 1 },
  { key: "informe_por_revisar", name: "Informe pendiente de revisión", group: "documental", priority: "media", days: 1 },
  { key: "informe_sin_pago", name: "Informe terminado pendiente de pago", group: "administrativa", priority: "media", days: 0 },
  { key: "servicio_por_vencer", name: "Servicio próximo a vencer", group: "operativa", priority: "alta", days: 2 },
  { key: "servicio_vencido", name: "Servicio vencido", group: "operativa", priority: "alta", days: 0 },
  { key: "resguardo_por_cumplir", name: "Muestra próxima a cumplir su resguardo", group: "operativa", priority: "baja", days: 7 },
  { key: "scrap_pendiente", name: "Scrap o devolución pendiente", group: "operativa", priority: "baja", days: 0 },
  { key: "plan_fuera_de_plazo", name: "Planificación que rebasa la fecha compromiso", group: "planificacion", priority: "alta", days: 0 },
  { key: "dependencia_rota", name: "Actividad programada antes de que termine la anterior", group: "planificacion", priority: "alta", days: 0 },
  { key: "equipo_sobrecupo", name: "Equipo con más muestras de las que caben", group: "planificacion", priority: "alta", days: 0 },
  { key: "equipo_no_disponible", name: "Actividad en un equipo fuera de servicio", group: "planificacion", priority: "alta", days: 0 },
  { key: "calibracion", name: "Calibración vencida o próxima", group: "equipos", priority: "media", days: 30 },
  { key: "mantenimiento", name: "Mantenimiento vencido o próximo", group: "equipos", priority: "baja", days: 15 },
  { key: "tarea_recordatorio", name: "Recordatorio de tarea", group: "tareas", priority: "media", days: 0 },
  { key: "tarea_vencida", name: "Tarea vencida", group: "tareas", priority: "alta", days: 0 },
] as const;
export type AlertRuleKey = (typeof ALERT_RULES)[number]["key"];

/**
 * Calendario del laboratorio (configurable): días y horario de trabajo y cierres (vacaciones,
 * inventario…). Los días de descanso obligatorio de la LFT siempre cuentan como inhábiles.
 */
export const DEFAULT_CALENDAR = { workdays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", closures: [] as { from: string; to: string; name: string }[] };

/** Todo el catálogo, como lo recibe la página (GET /api/v1/catalog) y lo usan las reglas del servidor. */
export const CATALOG = {
  stages: STAGES,
  boardColumns: BOARD_COLUMNS,
  classicStages: CLASSIC_STAGES,
  techStatuses: TECH_STATUSES,
  docStatuses: DOC_STATUSES,
  quoteStatuses: QUOTE_STATUSES,
  commercialStages: COMMERCIAL_STAGES,
  stageForStatus: STAGE_FOR_STATUS,
  purchaseOrderStatuses: PURCHASE_ORDER_STATUSES,
  billingKinds: BILLING_KINDS,
  tests: TESTS,
  conditioningLimits: CONDITIONING_LIMITS,
  activityTypes: ACTIVITY_TYPES,
  activityGroups: ACTIVITY_GROUPS,
  followUpDays: FOLLOW_UP_DAYS,
  serviceFields: SERVICE_FIELDS,
  materialStatuses: MATERIAL_STATUSES,
  receiptStatuses: RECEIPT_STATUSES,
  poStatuses: PO_STATUSES,
  paymentStatuses: PAYMENT_STATUSES,
  reportStatuses: REPORT_STATUSES,
  machiningOptions: MACHINING_OPTIONS,
  conditioningOptions: CONDITIONING_OPTIONS,
  prepStatuses: PREP_STATUSES,
  dispositions: DISPOSITIONS,
  specimenStatuses: SPECIMEN_STATUSES,
  evaluationStatuses: EVALUATION_STATUSES,
  reportKinds: REPORT_KINDS,
  documentCategories: DOCUMENT_CATEGORIES,
  commentKinds: COMMENT_KINDS,
  maxDocumentBytes: MAX_DOCUMENT_BYTES,
  rules: RULES,
  ruleModes: RULE_MODES,
  defaultRuleMode: DEFAULT_RULE_MODE,
  defaultWeights: DEFAULT_WEIGHTS,
  scheduleKinds: SCHEDULE_KINDS,
  scheduleStatuses: SCHEDULE_STATUSES,
  durationPresets: DURATION_PRESETS,
  equipmentStatuses: EQUIPMENT_STATUSES,
  taskPriorities: TASK_PRIORITIES,
  taskStatuses: TASK_STATUSES,
  waitingOn: WAITING_ON,
  alertRules: ALERT_RULES,
  defaultCalendar: DEFAULT_CALENDAR,
};
