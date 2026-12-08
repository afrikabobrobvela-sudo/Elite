import { z } from "zod";
import {
  ACTIVITY_TYPE_KEYS, MACHINING_KEYS, MATERIAL_KEYS, PAYMENT_KEYS, PO_KEYS, QUOTE_STATUS_KEYS, RECEIPT_KEYS, REPORT_KEYS,
  STAGE_KEYS,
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
});

export const createQuote = quoteFields.extend({
  status: z.enum(QUOTE_STATUS_KEYS).default("elaboracion"),
  note: text(500).optional(),
  at: isoDateTime.optional(),
});

export const updateQuote = quoteFields.refine((v) => Object.keys(v).length > 0, {
  message: "No hay campos para actualizar",
});

export const quoteStatusChange = z.object({
  status: z.enum(QUOTE_STATUS_KEYS),
  note: text(500).optional(),
  at: isoDateTime.optional(),
});

/** Bloque de tiempo. Sin endedAt queda "en curso" (y detiene el que estuviera corriendo). */
export const activityFields = z.object({
  type: z.enum(ACTIVITY_TYPE_KEYS).optional(),
  startedAt: isoDateTime.optional(),
  endedAt: isoDateTime.nullable().optional(),
  note: text(500).optional(),
  quoteId: z.string().max(64).nullable().optional(),
  sampleId: z.string().max(64).nullable().optional(),
});

export const createActivity = activityFields.extend({ type: z.enum(ACTIVITY_TYPE_KEYS) });

export const updateActivity = activityFields.refine((v) => Object.keys(v).length > 0, {
  message: "No hay campos para actualizar",
});

export const login = z.object({ password: z.string().min(1).max(200) });

export type SampleFields = z.infer<typeof sampleFields>;
export type QuoteFields = z.infer<typeof quoteFields>;
export type QuoteItem = z.infer<typeof quoteItem>;
export type ActivityFields = z.infer<typeof activityFields>;
