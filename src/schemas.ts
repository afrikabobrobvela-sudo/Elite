import { z } from "zod";
import {
  ACTIVITY_TYPE_KEYS, COMMENT_KINDS, DISPOSITIONS, DOCUMENT_CATEGORIES, EVALUATION_STATUSES, MACHINING_KEYS, CONDITIONING_KEYS, MATERIAL_KEYS,
  PAYMENT_KEYS, PO_KEYS, PREP_STATUSES, QUOTE_STATUS_KEYS, COMMERCIAL_STAGE_KEYS, PURCHASE_ORDER_STATUSES, BILLING_KINDS, RECEIPT_KEYS, REPORT_KEYS, REPORT_KINDS, RULE_MODES, RULES,
  SPECIMEN_STATUSES, STAGE_KEYS, SCHEDULE_KINDS, SCHEDULE_STATUSES, EQUIPMENT_STATUSES, TASK_PRIORITIES, TASK_STATUSES, WAITING_ON, ALERT_RULES,
} from "./catalog";

const text = (max: number) => z.string().trim().max(max);

const isoDay = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}, "Fecha inválida: usa el formato AAAA-MM-DD");

/** Fecha y hora ISO 8601 con zona (la página manda toISOString()). */
const isoDateTime = z.iso.datetime({ offset: true, message: "Fecha y hora inválidas" });

/** Estado de una lista fija, o "" para dejarlo sin dato. */
function optionalEnum<T extends [string, ...string[]]>(keys: T) {
  return z.union([z.enum(keys), z.literal("")]).optional();
}

/** La lista del catálogo es una sugerencia: también se aceptan pruebas escritas a mano. */
const testName = text(200);

/** Campos editables de una muestra. */
export const sampleFields = z.object({
  code: text(40).optional(),
  receipt: text(40).optional(),
  quote: text(40).optional(),
  quoteId: z.string().max(64).nullable().optional(),
  client: text(200).optional(),
  test: testName.optional(),
  standard: text(200).optional(),
  consultant: text(100).optional(),
  salesRep: text(100).optional(),
  adminByMe: z.boolean().optional(),
  testByMe: z.boolean().optional(),
  receivedAt: isoDateTime.nullable().optional(),
  businessDays: z.number().int().min(0).max(365).nullable().optional(),
  dueOn: isoDay.nullable().optional(),
  conditioningStart: isoDateTime.nullable().optional(),
  conditioningEnd: isoDateTime.nullable().optional(),
  // Control maestro de servicios (Fase 1). Los estados aceptan "" = sin dato.
  itemNo: text(20).optional(),
  quantity: z.number().min(0).max(1_000_000).nullable().optional(),
  description: text(2000).optional(),
  standardVersion: text(40).optional(),
  clientSpec: text(200).optional(),
  acceptance: text(500).optional(),
  partNumber: text(100).optional(),
  material: text(200).optional(),
  pieces: text(100).optional(),
  specimenSize: text(100).optional(),
  machining: optionalEnum(MACHINING_KEYS),
  conditioning: optionalEnum(CONDITIONING_KEYS),
  workOrder: text(60).optional(),
  equipment: text(200).optional(),
  testStart: isoDateTime.nullable().optional(),
  testEnd: isoDateTime.nullable().optional(),
  reportNo: text(200).optional(),
  reportStatus: optionalEnum(REPORT_KEYS),
  reportSentAt: isoDateTime.nullable().optional(),
  finishedAt: isoDateTime.nullable().optional(),
  materialStatus: optionalEnum(MATERIAL_KEYS),
  receiptStatus: optionalEnum(RECEIPT_KEYS),
  receiptApprovedAt: isoDateTime.nullable().optional(),
  poStatus: optionalEnum(PO_KEYS),
  paymentStatus: optionalEnum(PAYMENT_KEYS),
  notes: text(4000).optional(),
  nextAction: text(300).optional(),
  needsReview: z.boolean().optional(),
});

/** `at`: cuándo ocurrió de verdad (para registrar cosas pasadas); si falta, es ahora. */
export const createSample = sampleFields.extend({
  stage: z.enum(STAGE_KEYS).optional(),
  note: text(500).optional(),
  at: isoDateTime.optional(),
});

export const updateSample = sampleFields.refine((v) => Object.keys(v).length > 0, {
  message: "No hay campos para actualizar",
});

/** Actualización masiva: los mismos campos (y la etapa) para varios servicios a la vez. */
export const bulkUpdate = z.object({
  ids: z.array(z.string().max(64)).min(1).max(500),
  fields: sampleFields.omit({ quoteId: true }),
  stage: z.enum(STAGE_KEYS).optional(),
}).refine((v) => Object.keys(v.fields).length > 0 || v.stage, { message: "No hay cambios que aplicar" });

/** Importación de Excel: la página lee el archivo y manda los renglones ya interpretados. */
export const importRows = z.object({
  fileName: text(200).min(1),
  sheet: text(100),
  updateExisting: z.boolean().default(false),
  rows: z
    .array(
      z.object({
        row: z.number().int().min(1),
        quoteNumber: text(40),
        client: text(200),
        stage: z.enum(STAGE_KEYS).optional(),
        fields: sampleFields.omit({ quote: true, quoteId: true, client: true }),
      }),
    )
    .min(1)
    .max(3000),
});

export const stageChange = z.object({
  stage: z.enum(STAGE_KEYS),
  note: text(500).optional(),
  at: isoDateTime.optional(),
});

/** Corrección de un renglón del historial (de muestra o de cotización). */
export const eventEdit = z
  .object({ at: isoDateTime.optional(), note: text(500).optional() })
  .refine((v) => v.at !== undefined || v.note !== undefined, { message: "No hay campos para actualizar" });

/** Partida de una cotización: qué prueba y cuántas. */
export const quoteItem = z.object({
  test: testName.min(1, "Falta la prueba de la partida"),
  quantity: z.number().int().min(1).max(9999),
  /** Precio unitario (opcional): permite ver ventas por tipo de servicio. */
  unitPrice: z.number().min(0).max(1e12).nullable().optional(),
});

/** Campos editables de una cotización. */
export const quoteFields = z.object({
  number: text(40).optional(),
  client: text(200).optional(),
  salesRep: text(100).optional(),
  tests: text(500).optional(),
  notes: text(1000).optional(),
  poReceivedAt: isoDateTime.nullable().optional(),
  items: z.array(quoteItem).max(200).optional(),
  // Expediente (Fase 2)
  contact: text(200).optional(),
  consultant: text(100).optional(),
  amount: z.number().min(0).max(1e12).nullable().optional(),
  amountAccepted: z.number().min(0).max(1e12).nullable().optional(),
  currency: text(10).optional(),
  poNumber: text(60).optional(),
  acceptedAt: isoDateTime.nullable().optional(),
  nextAction: text(300).optional(),
  // Seguimiento comercial (Fase 3)
  clientId: z.string().max(64).nullable().optional(),
  contactId: z.string().max(64).nullable().optional(),
  contactEmail: z.union([z.email({ message: "Correo inválido" }).max(200), z.literal("")]).optional(),
  requestedAt: isoDateTime.nullable().optional(),
  sentAt: isoDateTime.nullable().optional(),
  validUntil: isoDay.nullable().optional(),
  subtotal: z.number().min(0).max(1e12).nullable().optional(),
  discount: z.number().min(0).max(1e12).nullable().optional(),
  probability: z.number().int().min(0).max(100).nullable().optional(),
  nextFollowUpOn: isoDay.nullable().optional(),
  clientResponse: text(1000).optional(),
  rejectReason: text(500).optional(),
});

export const createQuote = quoteFields.extend({
  status: z.enum(QUOTE_STATUS_KEYS).optional(),
  stage: z.enum(COMMERCIAL_STAGE_KEYS).optional(),
  note: text(500).optional(),
  at: isoDateTime.optional(),
});

export const updateQuote = quoteFields.refine((v) => Object.keys(v).length > 0, {
  message: "No hay campos para actualizar",
});

/** Cambio de etapa comercial. `status` (los 5 estados de antes) sigue aceptándose y toma su etapa. */
export const quoteStatusChange = z.object({
  status: z.enum(QUOTE_STATUS_KEYS).optional(),
  stage: z.enum(COMMERCIAL_STAGE_KEYS).optional(),
  note: text(500).optional(),
  at: isoDateTime.optional(),
}).refine((v) => v.status || v.stage, { message: "Indica la etapa" });

/** Bloque de tiempo. Sin endedAt queda "en curso" (y detiene el que estuviera corriendo). */
export const activityFields = z.object({
  type: z.enum(ACTIVITY_TYPE_KEYS).optional(),
  startedAt: isoDateTime.optional(),
  endedAt: isoDateTime.nullable().optional(),
  note: text(500).optional(),
  quoteId: z.string().max(64).nullable().optional(),
  sampleId: z.string().max(64).nullable().optional(),
  clientId: z.string().max(64).nullable().optional(),
  labSampleId: z.string().max(64).nullable().optional(),
  consultant: text(100).optional(),
  paused: z.boolean().optional(),
});

export const createActivity = activityFields.extend({ type: z.enum(ACTIVITY_TYPE_KEYS) });

export const updateActivity = activityFields.refine((v) => Object.keys(v).length > 0, {
  message: "No hay campos para actualizar",
});

// --- Integración operativa (Fase 2) ----------------------------------------------------------------

const keysOf = (list: readonly { key: string }[]) => list.map((x) => x.key) as [string, ...string[]];
const id = z.string().max(64);
const ids = z.array(id).max(300);

/** Muestra física. `serviceIds`: los servicios (partidas) en los que se usa. */
export const labSampleFields = z.object({
  code: text(40).optional(),
  receipt: text(40).optional(),
  quoteId: id.nullable().optional(),
  quote: text(40).optional(),
  client: text(200).optional(),
  partNumber: text(100).optional(),
  material: text(200).optional(),
  description: text(1000).optional(),
  pieces: text(100).optional(),
  specimenSize: text(100).optional(),
  machining: optionalEnum(MACHINING_KEYS),
  prepStatus: optionalEnum(keysOf(PREP_STATUSES)),
  location: text(200).optional(),
  disposition: optionalEnum(keysOf(DISPOSITIONS)),
  retentionUntil: isoDay.nullable().optional(),
  disposedAt: isoDateTime.nullable().optional(),
  notes: text(2000).optional(),
  serviceIds: ids.optional(),
});

export const specimenFields = z.object({
  labSampleId: id.optional(),
  serviceId: id.nullable().optional(),
  label: text(100).optional(),
  quantity: z.number().int().min(0).max(100000).nullable().optional(),
  dimensions: text(100).optional(),
  status: optionalEnum(keysOf(SPECIMEN_STATUSES)),
  notes: text(1000).optional(),
});

export const evaluationFields = z.object({
  serviceId: id.optional(),
  labSampleId: id.nullable().optional(),
  test: text(200).optional(),
  responsible: text(100).optional(),
  equipment: text(200).optional(),
  conditioningStart: isoDateTime.nullable().optional(),
  conditioningEnd: isoDateTime.nullable().optional(),
  testStart: isoDateTime.nullable().optional(),
  testEnd: isoDateTime.nullable().optional(),
  status: z.enum(keysOf(EVALUATION_STATUSES)).optional(),
  observations: text(2000).optional(),
});

/** Informe. `revisionNote` acompaña un cambio de estado en su historial de revisiones. */
export const reportFields = z.object({
  number: text(60).optional(),
  quoteId: id.nullable().optional(),
  kind: z.enum(keysOf(REPORT_KINDS)).optional(),
  status: optionalEnum(REPORT_KEYS),
  author: text(100).optional(),
  reviewer: text(100).optional(),
  authorizer: text(100).optional(),
  issuedAt: isoDateTime.nullable().optional(),
  sentAt: isoDateTime.nullable().optional(),
  notes: text(2000).optional(),
  serviceIds: ids.optional(),
  sampleIds: ids.optional(),
  revisionNote: text(500).optional(),
});

export const commentFields = z.object({
  quoteId: id.nullable().optional(),
  clientId: id.nullable().optional(),
  serviceId: id.nullable().optional(),
  kind: z.enum(keysOf(COMMENT_KINDS)).optional(),
  text: text(4000).min(1, "Escribe el comentario").optional(),
  at: isoDateTime.optional(),
});

// --- Clientes, órdenes de compra y facturación (Fase 3) -------------------------------------------

const email = z.union([z.email({ message: "Correo inválido" }).max(200), z.literal("")]);
const money = z.number().min(0).max(1e12).nullable();

export const clientFields = z.object({
  name: text(200).min(1, "Falta la razón social").optional(),
  tradeName: text(200).optional(),
  taxId: text(20).optional(),
  phone: text(60).optional(),
  email: email.optional(),
  address: text(500).optional(),
  industry: text(100).optional(),
  nextActivity: text(300).optional(),
  nextActivityOn: isoDay.nullable().optional(),
  notes: text(4000).optional(),
});

export const contactFields = z.object({
  clientId: id.optional(),
  name: text(200).min(1, "Falta el nombre").optional(),
  role: text(100).optional(),
  email: email.optional(),
  phone: text(60).optional(),
  notes: text(1000).optional(),
});

export const purchaseOrderFields = z.object({
  number: text(60).optional(),
  quoteId: id.nullable().optional(),
  clientId: id.nullable().optional(),
  receivedAt: isoDateTime.nullable().optional(),
  amount: money.optional(),
  currency: text(10).optional(),
  status: z.enum(keysOf(PURCHASE_ORDER_STATUSES)).optional(),
  notes: text(2000).optional(),
});

export const billingFields = z.object({
  kind: z.enum(keysOf(BILLING_KINDS)).optional(),
  quoteId: id.nullable().optional(),
  purchaseOrderId: id.nullable().optional(),
  clientId: id.nullable().optional(),
  number: text(60).optional(),
  amount: money.optional(),
  currency: text(10).optional(),
  at: isoDateTime.nullable().optional(),
  notes: text(1000).optional(),
});


// --- Planificación (Fase 4) -------------------------------------------------------------------------

const hours = z.number().min(0).max(100000).nullable();

export const equipmentFields = z.object({
  code: text(60).optional(),
  name: text(200).min(1, "Falta el nombre del equipo").optional(),
  kind: text(100).optional(),
  capacity: z.number().int().min(1).max(10000).nullable().optional(),
  location: text(200).optional(),
  responsible: text(100).optional(),
  status: z.enum(keysOf(EQUIPMENT_STATUSES)).optional(),
  calibratedOn: isoDay.nullable().optional(),
  nextCalibrationOn: isoDay.nullable().optional(),
  maintainedOn: isoDay.nullable().optional(),
  nextMaintenanceOn: isoDay.nullable().optional(),
  notes: text(2000).optional(),
});

export const scheduleFields = z.object({
  kind: z.enum(keysOf(SCHEDULE_KINDS)).optional(),
  title: text(200).optional(),
  serviceId: id.nullable().optional(),
  quoteId: id.nullable().optional(),
  labSampleId: id.nullable().optional(),
  equipmentId: id.nullable().optional(),
  responsible: text(100).optional(),
  startsAt: isoDateTime.optional(),
  endsAt: isoDateTime.optional(),
  continuous: z.boolean().optional(),
  effortMinutes: z.number().int().min(0).max(100000).nullable().optional(),
  slots: z.number().int().min(1).max(10000).nullable().optional(),
  conditions: text(200).optional(),
  dependsOn: id.nullable().optional(),
  status: z.enum(keysOf(SCHEDULE_STATUSES)).optional(),
  notes: text(2000).optional(),
});

export const taskFields = z.object({
  title: text(300).min(1, "Escribe la tarea").optional(),
  priority: z.enum(keysOf(TASK_PRIORITIES)).optional(),
  responsible: text(100).optional(),
  waitingOn: z.enum(keysOf(WAITING_ON)).optional(),
  dueOn: isoDay.nullable().optional(),
  remindOn: isoDay.nullable().optional(),
  status: z.enum(keysOf(TASK_STATUSES)).optional(),
  quoteId: id.nullable().optional(),
  serviceId: id.nullable().optional(),
  alertKey: text(200).nullable().optional(),
  notes: text(2000).optional(),
});

export const standardFields = z.object({
  code: text(100).min(1, "Falta la clave de la norma").optional(),
  version: text(40).optional(),
  title: text(300).optional(),
  scope: text(2000).optional(),
  active: z.boolean().optional(),
  notes: text(2000).optional(),
});

export const serviceCatalogFields = z.object({
  name: text(200).min(1, "Falta el nombre del servicio").optional(),
  standardId: id.nullable().optional(),
  equipmentKind: text(100).optional(),
  conditioningHours: hours.optional(),
  conditioningMaxHours: hours.optional(),
  testHours: hours.optional(),
  effortHours: hours.optional(),
  businessDays: z.number().int().min(0).max(365).nullable().optional(),
  price: money.optional(),
  currency: text(10).optional(),
  active: z.boolean().optional(),
  notes: text(2000).optional(),
});

/** Posponer o descartar una alerta. */
export const alertState = z.object({
  status: z.enum(["pospuesta", "descartada"]),
  until: isoDay.nullable().optional(),
}).refine((v) => v.status !== "pospuesta" || v.until, { message: "Indica hasta qué día se pospone" });

const nonEmpty = <T extends z.ZodObject>(schema: T) =>
  schema.refine((v) => Object.keys(v).length > 0, { message: "No hay campos para actualizar" });

/** Altas y cambios de los registros del expediente, por tipo. */
export const records = {
  "lab-samples": { create: labSampleFields, update: nonEmpty(labSampleFields) },
  specimens: { create: specimenFields.extend({ labSampleId: id }), update: nonEmpty(specimenFields) },
  evaluations: { create: evaluationFields.extend({ serviceId: id }), update: nonEmpty(evaluationFields) },
  reports: { create: reportFields, update: nonEmpty(reportFields) },
  comments: { create: commentFields.extend({ text: text(4000).min(1, "Escribe el comentario") }), update: nonEmpty(commentFields) },
  clients: { create: clientFields.extend({ name: text(200).min(1, "Falta la razón social") }), update: nonEmpty(clientFields) },
  contacts: { create: contactFields.extend({ clientId: id, name: text(200).min(1, "Falta el nombre") }), update: nonEmpty(contactFields) },
  "purchase-orders": { create: purchaseOrderFields, update: nonEmpty(purchaseOrderFields) },
  billing: { create: billingFields.extend({ kind: z.enum(keysOf(BILLING_KINDS)) }), update: nonEmpty(billingFields) },
  equipment: { create: equipmentFields.extend({ name: text(200).min(1, "Falta el nombre del equipo") }), update: nonEmpty(equipmentFields) },
  schedule: { create: scheduleFields.extend({ kind: z.enum(keysOf(SCHEDULE_KINDS)), startsAt: isoDateTime, endsAt: isoDateTime }), update: nonEmpty(scheduleFields) },
  tasks: { create: taskFields.extend({ title: text(300).min(1, "Escribe la tarea") }), update: nonEmpty(taskFields) },
  standards: { create: standardFields.extend({ code: text(100).min(1, "Falta la clave de la norma") }), update: nonEmpty(standardFields) },
  "service-catalog": { create: serviceCatalogFields.extend({ name: text(200).min(1, "Falta el nombre del servicio") }), update: nonEmpty(serviceCatalogFields) },
} as const;
export type RecordKind = keyof typeof records;

/** Dónde se adjunta un documento. */
export const documentTarget = z.object({
  quoteId: id.nullable().optional(),
  clientId: id.nullable().optional(),
  serviceId: id.nullable().optional(),
  labSampleId: id.nullable().optional(),
  reportId: id.nullable().optional(),
  category: z.enum(keysOf(DOCUMENT_CATEGORIES)).default("otro"),
  name: text(200).min(1, "Falta el nombre del archivo"),
  note: text(500).optional(),
});

/** Enlace externo (Drive, SharePoint…) en lugar de un archivo subido. */
export const documentLink = documentTarget.extend({
  url: z.url({ protocol: /^https?$/, message: "El enlace debe empezar con https://" }).max(2000),
});

const weights = z.object({ prep: z.number().min(0).max(100), cond: z.number().min(0).max(100), test: z.number().min(0).max(100) })
  .refine((w) => w.prep + w.cond + w.test > 0, { message: "La ponderación no puede sumar cero" });

/** Configuración: modo de cada regla de negocio y ponderaciones del avance técnico. */
export const settingsSchemas = {
  rules: z.partialRecord(z.enum(keysOf(RULES)), z.enum(RULE_MODES)),
  weights: z.object({ default: weights.optional(), byTest: z.record(text(200), weights).optional() }),
  calendar: z.object({
    workdays: z.array(z.number().int().min(0).max(6)).max(7),
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM)"),
    end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM)"),
    closures: z.array(z.object({ from: isoDay, to: isoDay, name: text(100) }).refine((c) => c.from <= c.to, { message: "El cierre termina antes de empezar" })).max(200),
  }).refine((c) => c.start < c.end, { message: "La jornada termina antes de empezar" }),
  alerts: z.partialRecord(z.enum(keysOf(ALERT_RULES)), z.object({ on: z.boolean().optional(), days: z.number().int().min(0).max(365).optional(), hours: z.number().int().min(0).max(10000).optional() })),
} as const;

/** Crear los servicios de las partidas de una cotización. */
export const servicesFromItems = z.object({
  items: z.array(z.number().int().min(1).max(500)).max(200).optional(),
  stage: z.enum(STAGE_KEYS).optional(),
});

export const login = z.object({ password: z.string().min(1).max(200) });

export type SampleFields = z.infer<typeof sampleFields>;
export type QuoteFields = z.infer<typeof quoteFields>;
export type QuoteItem = z.infer<typeof quoteItem>;
export type ActivityFields = z.infer<typeof activityFields>;
export type LabSampleFields = z.infer<typeof labSampleFields>;
export type SpecimenFields = z.infer<typeof specimenFields>;
export type EvaluationFields = z.infer<typeof evaluationFields>;
export type ReportFields = z.infer<typeof reportFields>;
export type CommentFields = z.infer<typeof commentFields>;
