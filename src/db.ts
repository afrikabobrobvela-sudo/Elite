import { STAGE_FOR_STATUS, statusForStage, type ActivityTypeKey, type CommercialStageKey, type QuoteStatusKey, type StageKey } from "./catalog";
import type { ActivityFields, QuoteFields, QuoteItem, SampleFields } from "./schemas";

export interface StageEvent {
  id: number;
  stage: StageKey;
  at: string | null;
  note: string;
}

export interface QuoteEvent {
  id: number;
  status: QuoteStatusKey;
  stage: CommercialStageKey;
  at: string | null;
  note: string;
}

export interface Sample {
  id: string;
  code: string;
  receipt: string;
  quote: string;
  quoteId: string | null;
  client: string;
  test: string;
  standard: string;
  consultant: string;
  salesRep: string;
  adminByMe: boolean;
  testByMe: boolean;
  receivedAt: string | null;
  businessDays: number | null;
  dueOn: string | null;
  conditioningStart: string | null;
  conditioningEnd: string | null;
  // Control maestro de servicios
  itemNo: string;
  quantity: number | null;
  description: string;
  standardVersion: string;
  clientSpec: string;
  acceptance: string;
  partNumber: string;
  material: string;
  pieces: string;
  specimenSize: string;
  machining: string;
  conditioning: string;
  workOrder: string;
  equipment: string;
  testStart: string | null;
  testEnd: string | null;
  reportNo: string;
  reportStatus: string;
  reportSentAt: string | null;
  finishedAt: string | null;
  materialStatus: string;
  receiptStatus: string;
  receiptApprovedAt: string | null;
  poStatus: string;
  paymentStatus: string;
  notes: string;
  nextAction: string;
  needsReview: boolean;
  source: string;
  clientId: string | null;
  stage: StageKey;
  stageSince: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
  history: StageEvent[];
}

export interface Quote {
  id: string;
  number: string;
  client: string;
  salesRep: string;
  tests: string;
  notes: string;
  status: QuoteStatusKey;
  statusSince: string | null;
  poReceivedAt: string | null;
  items: QuoteItem[];
  contact: string;
  consultant: string;
  amount: number | null;
  amountAccepted: number | null;
  currency: string;
  poNumber: string;
  acceptedAt: string | null;
  nextAction: string;
  stage: CommercialStageKey;
  clientId: string | null;
  contactId: string | null;
  contactEmail: string;
  requestedAt: string | null;
  sentAt: string | null;
  validUntil: string | null;
  subtotal: number | null;
  discount: number | null;
  probability: number | null;
  nextFollowUpOn: string | null;
  clientResponse: string;
  rejectReason: string;
  createdAt: string;
  updatedAt: string;
  history: QuoteEvent[];
}

export interface Activity {
  id: string;
  type: ActivityTypeKey;
  startedAt: string;
  endedAt: string | null;
  note: string;
  quoteId: string | null;
  sampleId: string | null;
  clientId: string | null;
  labSampleId: string | null;
  consultant: string;
  paused: boolean;
}

export type Row = Record<string, unknown>;

/** Campo de la API → columna, y conversión de booleanos (SQLite guarda 0/1). */
const SAMPLE_COLUMNS: Record<keyof SampleFields, string> = {
  code: "code",
  receipt: "receipt",
  quote: "quote",
  quoteId: "quote_id",
  client: "client",
  test: "test",
  standard: "standard",
  consultant: "consultant",
  salesRep: "sales_rep",
  adminByMe: "admin_by_me",
  testByMe: "test_by_me",
  receivedAt: "received_at",
  businessDays: "business_days",
  dueOn: "due_on",
  conditioningStart: "conditioning_start",
  conditioningEnd: "conditioning_end",
  itemNo: "item_no",
  quantity: "quantity",
  description: "description",
  standardVersion: "standard_version",
  clientSpec: "client_spec",
  acceptance: "acceptance",
  partNumber: "part_number",
  material: "material",
  pieces: "pieces",
  specimenSize: "specimen_size",
  machining: "machining",
  conditioning: "conditioning",
  workOrder: "work_order",
  equipment: "equipment",
  testStart: "test_start",
  testEnd: "test_end",
  reportNo: "report_no",
  reportStatus: "report_status",
  reportSentAt: "report_sent_at",
  finishedAt: "finished_at",
  materialStatus: "material_status",
  receiptStatus: "receipt_status",
  receiptApprovedAt: "receipt_approved_at",
  poStatus: "po_status",
  paymentStatus: "payment_status",
  notes: "notes",
  nextAction: "next_action",
  needsReview: "needs_review",
};
export const SAMPLE_FIELD_KEYS = Object.keys(SAMPLE_COLUMNS) as (keyof SampleFields)[];

const QUOTE_COLUMNS: Record<keyof QuoteFields, string> = {
  number: "number",
  client: "client",
  salesRep: "sales_rep",
  tests: "tests",
  notes: "notes",
  poReceivedAt: "po_received_at",
  items: "items",
  contact: "contact",
  consultant: "consultant",
  amount: "amount",
  amountAccepted: "amount_accepted",
  currency: "currency",
  poNumber: "po_number",
  acceptedAt: "accepted_at",
  nextAction: "next_action",
  clientId: "client_id",
  contactId: "contact_id",
  contactEmail: "contact_email",
  requestedAt: "requested_at",
  sentAt: "sent_at",
  validUntil: "valid_until",
  subtotal: "subtotal",
  discount: "discount",
  probability: "probability",
  nextFollowUpOn: "next_follow_up_on",
  clientResponse: "client_response",
  rejectReason: "reject_reason",
};

const ACTIVITY_COLUMNS: Record<keyof ActivityFields, string> = {
  type: "type",
  startedAt: "started_at",
  endedAt: "ended_at",
  note: "note",
  quoteId: "quote_id",
  sampleId: "sample_id",
  clientId: "client_id",
  labSampleId: "lab_sample_id",
  consultant: "consultant",
  paused: "paused",
};

export const toDb = (v: unknown) => (typeof v === "boolean" ? (v ? 1 : 0) : Array.isArray(v) ? JSON.stringify(v) : v);

function parseItems(v: unknown): QuoteItem[] {
  try {
    const items = JSON.parse(String(v ?? "[]"));
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

/** Pares columna/valor de los campos presentes (los undefined no se tocan). */
export function assignments<T extends object>(fields: T, columns: Record<keyof T, string>) {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined) as [keyof T, unknown][];
  return { cols: entries.map(([k]) => columns[k]), values: entries.map(([, v]) => toDb(v)) };
}

export const bumpVersion = (db: D1Database) =>
  db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'board_version'");

const changed = (r: D1Result | undefined) => (r?.meta.changes ?? 0) > 0;

export const str = (v: unknown) => (v as string | null | undefined) ?? "";

function toSample(r: Row, history: StageEvent[]): Sample {
  return {
    id: r.id as string,
    code: r.code as string,
    receipt: (r.receipt as string) ?? "",
    quote: r.quote as string,
    quoteId: (r.quote_id as string | null) ?? null,
    client: r.client as string,
    test: r.test as string,
    standard: r.standard as string,
    consultant: r.consultant as string,
    salesRep: r.sales_rep as string,
    adminByMe: r.admin_by_me === 1,
    testByMe: r.test_by_me === 1,
    receivedAt: (r.received_at as string | null) ?? null,
    businessDays: (r.business_days as number | null) ?? null,
    dueOn: (r.due_on as string | null) ?? null,
    conditioningStart: (r.conditioning_start as string | null) ?? null,
    conditioningEnd: (r.conditioning_end as string | null) ?? null,
    itemNo: str(r.item_no),
    quantity: (r.quantity as number | null) ?? null,
    description: str(r.description),
    standardVersion: str(r.standard_version),
    clientSpec: str(r.client_spec),
    acceptance: str(r.acceptance),
    partNumber: str(r.part_number),
    material: str(r.material),
    pieces: str(r.pieces),
    specimenSize: str(r.specimen_size),
    machining: str(r.machining),
    conditioning: str(r.conditioning),
    workOrder: str(r.work_order),
    equipment: str(r.equipment),
    testStart: (r.test_start as string | null) ?? null,
    testEnd: (r.test_end as string | null) ?? null,
    reportNo: str(r.report_no),
    reportStatus: str(r.report_status),
    reportSentAt: (r.report_sent_at as string | null) ?? null,
    finishedAt: (r.finished_at as string | null) ?? null,
    materialStatus: str(r.material_status),
    receiptStatus: str(r.receipt_status),
    receiptApprovedAt: (r.receipt_approved_at as string | null) ?? null,
    poStatus: str(r.po_status),
    paymentStatus: str(r.payment_status),
    notes: str(r.notes),
    nextAction: str(r.next_action),
    needsReview: r.needs_review === 1,
    source: str(r.source),
    clientId: (r.client_id as string | null) ?? null,
    stage: r.stage as StageKey,
    stageSince: (r.stage_since as string | null) ?? null,
    deliveredAt: (r.delivered_at as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    history,
  };
}

function toQuote(r: Row, history: QuoteEvent[]): Quote {
  return {
    id: r.id as string,
    number: r.number as string,
    client: r.client as string,
    salesRep: r.sales_rep as string,
    tests: r.tests as string,
    notes: r.notes as string,
    status: r.status as QuoteStatusKey,
    statusSince: (r.status_since as string | null) ?? null,
    poReceivedAt: (r.po_received_at as string | null) ?? null,
    items: parseItems(r.items),
    contact: str(r.contact),
    consultant: str(r.consultant),
    amount: (r.amount as number | null) ?? null,
    amountAccepted: (r.amount_accepted as number | null) ?? null,
    currency: str(r.currency),
    poNumber: str(r.po_number),
    acceptedAt: (r.accepted_at as string | null) ?? null,
    nextAction: str(r.next_action),
    stage: ((r.stage as CommercialStageKey | null) ?? STAGE_FOR_STATUS[r.status as QuoteStatusKey]),
    clientId: (r.client_id as string | null) ?? null,
    contactId: (r.contact_id as string | null) ?? null,
    contactEmail: str(r.contact_email),
    requestedAt: (r.requested_at as string | null) ?? null,
    sentAt: (r.sent_at as string | null) ?? null,
    validUntil: (r.valid_until as string | null) ?? null,
    subtotal: (r.subtotal as number | null) ?? null,
    discount: (r.discount as number | null) ?? null,
    probability: (r.probability as number | null) ?? null,
    nextFollowUpOn: (r.next_follow_up_on as string | null) ?? null,
    clientResponse: str(r.client_response),
    rejectReason: str(r.reject_reason),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    history,
  };
}

function toActivity(r: Row): Activity {
  return {
    id: r.id as string,
    type: r.type as ActivityTypeKey,
    startedAt: r.started_at as string,
    endedAt: (r.ended_at as string | null) ?? null,
    note: r.note as string,
    quoteId: (r.quote_id as string | null) ?? null,
    sampleId: (r.sample_id as string | null) ?? null,
    clientId: (r.client_id as string | null) ?? null,
    labSampleId: (r.lab_sample_id as string | null) ?? null,
    consultant: (r.consultant as string | null) ?? "",
    paused: Boolean(r.paused),
  };
}

function groupBy<E>(rows: Row[], key: string, map: (r: Row) => E): Map<string, E[]> {
  const out = new Map<string, E[]>();
  for (const r of rows) {
    const k = r[key] as string;
    const list = out.get(k) ?? [];
    list.push(map(r));
    out.set(k, list);
  }
  return out;
}

const stageEvent = (e: Row): StageEvent => ({ id: e.id as number, stage: e.stage as StageKey, at: e.at as string | null, note: e.note as string });
const quoteEvent = (e: Row): QuoteEvent => ({
  id: e.id as number, status: e.status as QuoteStatusKey, stage: (e.stage as CommercialStageKey | null) ?? STAGE_FOR_STATUS[e.status as QuoteStatusKey],
  at: e.at as string | null, note: e.note as string,
});

// --- Tablero ------------------------------------------------------------------

export async function boardVersion(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'board_version'").first<{ value: number }>();
  return row?.value ?? 0;
}

/** Todo lo que la página necesita en una sola lectura. Actividades: las de los últimos `activityDays` días. */
export async function loadBoard(db: D1Database, activitySince: string) {
  const [samples, stageEvents, quotes, quoteEvents, activities] = await db.batch([
    db.prepare("SELECT * FROM samples ORDER BY created_at"),
    db.prepare("SELECT id, sample_id, stage, at, note FROM stage_events ORDER BY id"),
    db.prepare("SELECT * FROM quotes ORDER BY created_at"),
    db.prepare("SELECT id, quote_id, status, stage, at, note FROM quote_events ORDER BY id"),
    db.prepare("SELECT * FROM activities WHERE started_at >= ? OR ended_at IS NULL ORDER BY started_at").bind(activitySince),
  ]);
  const se = groupBy(stageEvents!.results as Row[], "sample_id", stageEvent);
  const qe = groupBy(quoteEvents!.results as Row[], "quote_id", quoteEvent);
  return {
    samples: (samples!.results as Row[]).map((r) => toSample(r, se.get(r.id as string) ?? [])),
    quotes: (quotes!.results as Row[]).map((r) => toQuote(r, qe.get(r.id as string) ?? [])),
    activities: (activities!.results as Row[]).map(toActivity),
  };
}

// --- Muestras -----------------------------------------------------------------

export const sampleFromRow = (r: Row): Sample => toSample(r, []);

export async function listSamples(db: D1Database): Promise<Sample[]> {
  return (await loadBoard(db, "9999")).samples;
}

export async function getSample(db: D1Database, id: string): Promise<Sample | null> {
  const [samples, events] = await db.batch([
    db.prepare("SELECT * FROM samples WHERE id = ?").bind(id),
    db.prepare("SELECT id, sample_id, stage, at, note FROM stage_events WHERE sample_id = ? ORDER BY id").bind(id),
  ]);
  const row = samples!.results[0] as Row | undefined;
  return row ? toSample(row, (events!.results as Row[]).map(stageEvent)) : null;
}

export async function createSample(
  db: D1Database,
  fields: SampleFields,
  stage: StageKey,
  note: string,
  at: string,
  now: string,
): Promise<string> {
  const id = crypto.randomUUID();
  const { cols, values } = assignments(fields, SAMPLE_COLUMNS);
  const extra: Record<string, unknown> = {
    id,
    stage,
    stage_since: at,
    delivered_at: stage === "entregado" ? at : null,
    created_at: now,
    updated_at: now,
  };
  if (stage === "acondicionando" && !fields.conditioningStart) extra.conditioning_start = at;
  const allCols = [...cols, ...Object.keys(extra)];
  await db.batch([
    db
      .prepare(`INSERT INTO samples (${allCols.join(", ")}) VALUES (${allCols.map(() => "?").join(", ")})`)
      .bind(...values, ...Object.values(extra)),
    db
      .prepare("INSERT INTO stage_events (sample_id, stage, at, note, recorded_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id, stage, at, note, now),
    bumpVersion(db),
  ]);
  return id;
}

/** Quién y desde dónde se hace un cambio, para el historial de modificaciones. */
export interface ChangeOrigin {
  role: string;
  source: string;
}

export interface Change {
  id: number;
  entity: string;
  entityId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  byRole: string;
  source: string;
  at: string;
}

const asText = (v: unknown) =>
  v === null || v === undefined || v === "" ? null : Array.isArray(v) ? JSON.stringify(v) : String(v);

export type Diff = { field: string; old: string | null; new: string | null };

/** Campos que cambian de verdad (valor nuevo distinto del actual), de cualquier registro. */
export function diffFields(current: object, fields: object): Diff[] {
  const cur = current as Record<string, unknown>;
  return Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ({ field: k, old: asText(cur[k]), new: asText(v) }))
    .filter((d) => d.old !== d.new);
}

export const diffSample = (current: Sample, fields: SampleFields): Diff[] => diffFields(current, fields);

/** Renglones del historial de modificaciones (change_log) para un registro. */
export function logStatements(db: D1Database, entityId: string, diffs: Diff[], origin: ChangeOrigin, now: string, entity = "sample") {
  return diffs.map((d) =>
    db
      .prepare(
        "INSERT INTO change_log (entity, entity_id, field, old_value, new_value, by_role, source, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(entity, entityId, d.field, d.old, d.new, origin.role, origin.source, now),
  );
}

/**
 * Guarda los campos y anota en el historial de modificaciones cada valor que cambió.
 * Con `current` (la muestra antes del cambio) se registran las diferencias.
 */
export async function updateSample(
  db: D1Database,
  id: string,
  fields: SampleFields,
  now: string,
  current?: Sample,
  origin: ChangeOrigin = { role: "editor", source: "edición" },
): Promise<boolean> {
  const { cols, values } = assignments(fields, SAMPLE_COLUMNS);
  const log = current ? logStatements(db, id, diffSample(current, fields), origin, now) : [];
  const [result] = await db.batch([
    db
      .prepare(`UPDATE samples SET ${[...cols, "updated_at"].map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
      .bind(...values, now, id),
    ...log,
    bumpVersion(db),
  ]);
  return changed(result);
}

export async function listChanges(db: D1Database, entityId: string, limit = 200, entity = "sample"): Promise<Change[]> {
  const rows = await db
    .prepare("SELECT * FROM change_log WHERE entity = ? AND entity_id = ? ORDER BY id DESC LIMIT ?")
    .bind(entity, entityId, limit)
    .all<Row>();
  return rows.results.map(toChange);
}

export function toChange(r: Row): Change {
  return {
    id: r.id as number,
    entity: r.entity as string,
    entityId: r.entity_id as string,
    field: r.field as string,
    oldValue: (r.old_value as string | null) ?? null,
    newValue: (r.new_value as string | null) ?? null,
    byRole: r.by_role as string,
    source: r.source as string,
    at: r.at as string,
  };
}

// --- Importación de Excel ------------------------------------------------------------

/** Texto normalizado para comparar: sin acentos, mayúsculas, espacios ni signos. */
export const norm = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "");

/** Llave de un servicio: cotización + partida + ID de muestra (o la descripción si no hay ID). */
export function serviceKey(quote: string, itemNo: string, code: string, description: string): string {
  return [norm(quote), norm(itemNo), norm(code) || norm(description).slice(0, 60)].join("|");
}

export interface ImportRow {
  row: number;
  quoteNumber: string;
  client: string;
  stage?: StageKey;
  fields: SampleFields;
}

export interface ImportResult {
  id: string;
  created: number;
  updated: number;
  skipped: number;
  review: number;
  rows: { row: number; action: "creado" | "actualizado" | "sin cambios" | "duplicado"; sampleId: string }[];
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || v === false;

/**
 * Importa renglones ya interpretados por la página. Nunca borra ni sobrescribe: un servicio que ya
 * existe (misma llave) se omite, o con `updateExisting` solo se le llenan los campos vacíos.
 * La cotización se vincula si ya existe en la plataforma; si no, queda solo su número (no se inventa).
 */
export async function importServices(
  db: D1Database,
  input: { fileName: string; sheet: string; updateExisting: boolean; rows: ImportRow[] },
  role: string,
  now: string,
): Promise<ImportResult> {
  const importId = crypto.randomUUID();
  const [existingRes, quotesRes] = await db.batch([
    db.prepare("SELECT * FROM samples"),
    db.prepare("SELECT id, number FROM quotes"),
  ]);
  const byKey = new Map<string, Sample>();
  for (const r of existingRes!.results as Row[]) {
    const s = toSample(r, []);
    byKey.set((r.source_key as string) || serviceKey(s.quote, s.itemNo, s.code, s.description), s);
  }
  const quoteIds = new Map((quotesRes!.results as Row[]).map((q) => [norm(q.number as string), q.id as string]));
  const result: ImportResult = { id: importId, created: 0, updated: 0, skipped: 0, review: 0, rows: [] };
  const stmts: D1PreparedStatement[] = [];
  const source = `importación: ${input.fileName} · ${input.sheet}`;

  for (const r of input.rows) {
    const key = serviceKey(r.quoteNumber, r.fields.itemNo ?? "", r.fields.code ?? "", r.fields.description ?? "");
    const fields: SampleFields = {
      ...r.fields,
      quote: r.quoteNumber,
      client: r.client,
      quoteId: quoteIds.get(norm(r.quoteNumber)) ?? null,
    };
    if (fields.needsReview) result.review++;
    const found = byKey.get(key);
    if (found) {
      if (!input.updateExisting) {
        result.skipped++;
        result.rows.push({ row: r.row, action: "duplicado", sampleId: found.id });
        continue;
      }
      const fill = Object.fromEntries(
        Object.entries(fields).filter(([k, v]) => !isEmpty(v) && isEmpty(found[k as keyof Sample])),
      ) as SampleFields;
      const diffs = diffSample(found, fill);
      if (!diffs.length) {
        result.skipped++;
        result.rows.push({ row: r.row, action: "sin cambios", sampleId: found.id });
        continue;
      }
      const { cols, values } = assignments(fill, SAMPLE_COLUMNS);
      stmts.push(
        db.prepare(`UPDATE samples SET ${[...cols, "updated_at"].map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...values, now, found.id),
        ...logStatements(db, found.id, diffs, { role, source }, now),
      );
      Object.assign(found, fill);
      result.updated++;
      result.rows.push({ row: r.row, action: "actualizado", sampleId: found.id });
      continue;
    }
    const id = crypto.randomUUID();
    const stage = r.stage ?? (fields.adminByMe === false ? "recibido" : "recibo_muestra");
    const { cols, values } = assignments(fields, SAMPLE_COLUMNS);
    const extra = {
      id,
      stage,
      stage_since: now,
      delivered_at: stage === "entregado" ? now : null,
      source: `${input.fileName} · ${input.sheet} · fila ${r.row}`,
      source_key: key,
      created_at: now,
      updated_at: now,
    };
    const allCols = [...cols, ...Object.keys(extra)];
    stmts.push(
      db.prepare(`INSERT INTO samples (${allCols.join(", ")}) VALUES (${allCols.map(() => "?").join(", ")})`).bind(...values, ...Object.values(extra)),
      db
        .prepare("INSERT INTO stage_events (sample_id, stage, at, note, recorded_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, stage, now, `Importado de ${input.fileName} (fila ${r.row})`, now),
    );
    byKey.set(key, { ...(fields as unknown as Sample), id });
    result.created++;
    result.rows.push({ row: r.row, action: "creado", sampleId: id });
  }

  stmts.push(
    db
      .prepare("INSERT INTO imports (id, file_name, sheet, created, updated, skipped, review, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(importId, input.fileName, input.sheet, result.created, result.updated, result.skipped, result.review, now),
    bumpVersion(db),
  );
  // D1 limita el tamaño de cada lote; se manda en partes.
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  return result;
}

/**
 * Registra el paso a otra etapa en el momento `at` (ahora, o una fecha pasada).
 * Al entrar a "Acondicionando" se anota el inicio, y al salir de ahí el fin,
 * salvo que ya estuvieran capturados a mano.
 */
export async function changeStage(
  db: D1Database,
  id: string,
  stage: StageKey,
  note: string,
  at: string,
  now: string,
): Promise<boolean> {
  const [result] = await db.batch([
    db
      .prepare(
        `UPDATE samples SET
           conditioning_start = CASE WHEN ?1 = 'acondicionando' AND conditioning_start IS NULL THEN ?2 ELSE conditioning_start END,
           conditioning_end = CASE WHEN stage = 'acondicionando' AND ?1 <> 'acondicionando' AND conditioning_end IS NULL THEN ?2 ELSE conditioning_end END,
           stage = ?1, stage_since = ?2, updated_at = ?4,
           delivered_at = CASE WHEN ?1 = 'entregado' THEN ?2 WHEN ?1 = 'cerrado' THEN COALESCE(delivered_at, ?2) ELSE NULL END
         WHERE id = ?3`,
      )
      .bind(stage, at, id, now),
    db
      .prepare(
        // Solo inserta si la muestra existe, para no dejar eventos huérfanos.
        "INSERT INTO stage_events (sample_id, stage, at, note, recorded_at) SELECT id, ?, ?, ?, ? FROM samples WHERE id = ?",
      )
      .bind(stage, at, note, now, id),
    bumpVersion(db),
  ]);
  return changed(result);
}

export async function deleteSample(db: D1Database, id: string): Promise<boolean> {
  const [, , result] = await db.batch([
    db.prepare("DELETE FROM stage_events WHERE sample_id = ?").bind(id),
    db.prepare("UPDATE activities SET sample_id = NULL WHERE sample_id = ?").bind(id),
    db.prepare("DELETE FROM samples WHERE id = ?").bind(id),
    // Sus vínculos y evaluaciones se van con él; las muestras, informes, comentarios y documentos se quedan.
    db.prepare("DELETE FROM service_samples WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM report_services WHERE service_id = ?").bind(id),
    db.prepare("DELETE FROM evaluations WHERE service_id = ?").bind(id),
    db.prepare("UPDATE specimens SET service_id = NULL WHERE service_id = ?").bind(id),
    db.prepare("UPDATE comments SET service_id = NULL WHERE service_id = ?").bind(id),
    db.prepare("UPDATE documents SET service_id = NULL WHERE service_id = ?").bind(id),
    db.prepare("UPDATE schedule SET service_id = NULL WHERE service_id = ?").bind(id),
    db.prepare("UPDATE tasks SET service_id = NULL WHERE service_id = ?").bind(id),
    bumpVersion(db),
  ]);
  return changed(result);
}

// --- Cotizaciones ---------------------------------------------------------------

export async function getQuote(db: D1Database, id: string): Promise<Quote | null> {
  const [quotes, events] = await db.batch([
    db.prepare("SELECT * FROM quotes WHERE id = ?").bind(id),
    db.prepare("SELECT id, quote_id, status, stage, at, note FROM quote_events WHERE quote_id = ? ORDER BY id").bind(id),
  ]);
  const row = quotes!.results[0] as Row | undefined;
  return row ? toQuote(row, (events!.results as Row[]).map(quoteEvent)) : null;
}

/** Fechas que una etapa comercial llena solas si todavía no se habían capturado. */
const STAGE_DATES = `
  sent_at = CASE WHEN ?1 IN ('enviada','seguimiento','negociacion') AND sent_at IS NULL THEN ?2 ELSE sent_at END,
  accepted_at = CASE WHEN ?1 IN ('aceptada','pendiente_oc','oc_recibida') AND accepted_at IS NULL THEN ?2 ELSE accepted_at END,
  po_received_at = CASE WHEN ?1 = 'oc_recibida' AND po_received_at IS NULL THEN ?2 ELSE po_received_at END`;

export async function createQuote(
  db: D1Database,
  fields: QuoteFields,
  stage: CommercialStageKey,
  note: string,
  at: string,
  now: string,
): Promise<string> {
  const id = crypto.randomUUID();
  const status = statusForStage(stage);
  if (stage === "solicitud" && fields.requestedAt === undefined) fields = { ...fields, requestedAt: at };
  const { cols, values } = assignments(fields, QUOTE_COLUMNS);
  const allCols = [...cols, "id", "status", "stage", "status_since", "created_at", "updated_at"];
  await db.batch([
    db
      .prepare(`INSERT INTO quotes (${allCols.join(", ")}) VALUES (${allCols.map(() => "?").join(", ")})`)
      .bind(...values, id, status, stage, at, now, now),
    db.prepare(`UPDATE quotes SET ${STAGE_DATES} WHERE id = ?3`).bind(stage, at, id),
    db
      .prepare("INSERT INTO quote_events (quote_id, status, stage, at, note, recorded_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, status, stage, at, note, now),
    bumpVersion(db),
  ]);
  return id;
}

export async function updateQuote(
  db: D1Database,
  id: string,
  fields: QuoteFields,
  now: string,
  current?: Quote,
  origin: ChangeOrigin = { role: "editor", source: "edición" },
): Promise<boolean> {
  const { cols, values } = assignments(fields, QUOTE_COLUMNS);
  const log = current ? logStatements(db, id, diffFields(current, fields), origin, now, "quote") : [];
  const [result] = await db.batch([
    db
      .prepare(`UPDATE quotes SET ${[...cols, "updated_at"].map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
      .bind(...values, now, id),
    ...log,
    bumpVersion(db),
  ]);
  return changed(result);
}

export async function changeQuoteStage(
  db: D1Database,
  id: string,
  stage: CommercialStageKey,
  note: string,
  at: string,
  now: string,
): Promise<boolean> {
  const status = statusForStage(stage);
  const [result] = await db.batch([
    // La fecha de envío, de aceptación y de llegada de la orden de compra toman la del cambio si faltaban.
    db.prepare(`UPDATE quotes SET stage = ?1, status = ?4, status_since = ?2, updated_at = ?5, ${STAGE_DATES} WHERE id = ?3`).bind(stage, at, id, status, now),
    db
      .prepare("INSERT INTO quote_events (quote_id, status, stage, at, note, recorded_at) SELECT id, ?, ?, ?, ?, ? FROM quotes WHERE id = ?")
      .bind(status, stage, at, note, now, id),
    bumpVersion(db),
  ]);
  return changed(result);
}

/** Borra la cotización; sus muestras y actividades se conservan, solo pierden el vínculo. */
export async function deleteQuote(db: D1Database, id: string): Promise<boolean> {
  const [, , , result] = await db.batch([
    db.prepare("DELETE FROM quote_events WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE samples SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE activities SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("DELETE FROM quotes WHERE id = ?").bind(id),
    db.prepare("UPDATE lab_samples SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE reports SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE comments SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE documents SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE purchase_orders SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE billing SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE schedule SET quote_id = NULL WHERE quote_id = ?").bind(id),
    db.prepare("UPDATE tasks SET quote_id = NULL WHERE quote_id = ?").bind(id),
    bumpVersion(db),
  ]);
  return changed(result);
}

// --- Correcciones al historial -----------------------------------------------------

/**
 * Corrige la fecha o la nota de un renglón del historial. Si es el último renglón,
 * "desde cuándo" está en su etapa o estado se mueve con él.
 */
export async function editStageEvent(
  db: D1Database,
  sampleId: string,
  eventId: number,
  edit: { at?: string; note?: string },
  isLast: boolean,
  stage: StageKey,
  now: string,
  conditioning: "start" | "end" | null = null,
): Promise<boolean> {
  const stmts = [
    db
      .prepare("UPDATE stage_events SET at = COALESCE(?, at), note = COALESCE(?, note) WHERE id = ? AND sample_id = ?")
      .bind(edit.at ?? null, edit.note ?? null, eventId, sampleId),
  ];
  // El inicio y el fin del acondicionamiento son la entrada a esa etapa y la salida de ella.
  if (conditioning && edit.at) {
    const col = conditioning === "start" ? "conditioning_start" : "conditioning_end";
    stmts.push(db.prepare(`UPDATE samples SET ${col} = ?, updated_at = ? WHERE id = ?`).bind(edit.at, now, sampleId));
  }
  if (isLast && edit.at) {
    stmts.push(
      db
        .prepare("UPDATE samples SET stage_since = ?1, delivered_at = CASE WHEN ?2 = 'entregado' THEN ?1 ELSE delivered_at END, updated_at = ?3 WHERE id = ?4")
        .bind(edit.at, stage, now, sampleId),
    );
  }
  const [result] = await db.batch([...stmts, bumpVersion(db)]);
  return changed(result);
}

export async function editQuoteEvent(
  db: D1Database,
  quoteId: string,
  eventId: number,
  edit: { at?: string; note?: string },
  isLast: boolean,
  now: string,
): Promise<boolean> {
  const stmts = [
    db
      .prepare("UPDATE quote_events SET at = COALESCE(?, at), note = COALESCE(?, note) WHERE id = ? AND quote_id = ?")
      .bind(edit.at ?? null, edit.note ?? null, eventId, quoteId),
  ];
  if (isLast && edit.at) {
    stmts.push(db.prepare("UPDATE quotes SET status_since = ?, updated_at = ? WHERE id = ?").bind(edit.at, now, quoteId));
  }
  const [result] = await db.batch([...stmts, bumpVersion(db)]);
  return changed(result);
}

// --- Actividades (registro de tiempo) -------------------------------------------

export async function getActivity(db: D1Database, id: string): Promise<Activity | null> {
  const row = await db.prepare("SELECT * FROM activities WHERE id = ?").bind(id).first<Row>();
  return row ? toActivity(row) : null;
}

/** Crea un bloque de tiempo. Si queda en curso, cierra el que estuviera corriendo. */
export async function createActivity(db: D1Database, fields: ActivityFields, now: string): Promise<string> {
  const id = crypto.randomUUID();
  const startedAt = fields.startedAt ?? now;
  const running = !fields.endedAt;
  const { cols, values } = assignments({ ...fields, startedAt }, ACTIVITY_COLUMNS);
  const allCols = [...cols, "id", "created_at", "updated_at"];
  await db.batch([
    ...(running
      ? [db.prepare("UPDATE activities SET ended_at = ?, updated_at = ? WHERE ended_at IS NULL").bind(now, now)]
      : []),
    db
      .prepare(`INSERT INTO activities (${allCols.join(", ")}) VALUES (${allCols.map(() => "?").join(", ")})`)
      .bind(...values, id, now, now),
    bumpVersion(db),
  ]);
  return id;
}

export async function updateActivity(db: D1Database, id: string, fields: ActivityFields, now: string): Promise<boolean> {
  const { cols, values } = assignments(fields, ACTIVITY_COLUMNS);
  const [result] = await db.batch([
    db
      .prepare(`UPDATE activities SET ${[...cols, "updated_at"].map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
      .bind(...values, now, id),
    bumpVersion(db),
  ]);
  return changed(result);
}

export async function deleteActivity(db: D1Database, id: string): Promise<boolean> {
  const [result] = await db.batch([db.prepare("DELETE FROM activities WHERE id = ?").bind(id), bumpVersion(db)]);
  return changed(result);
}

// --- Inicio de sesión -------------------------------------------------------------

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_LOGIN_FAILURES = 10;

export async function recentLoginFailures(db: D1Database, ip: string, now: number): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at > ?")
    .bind(ip, now - LOGIN_WINDOW_MS)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function recordLoginFailure(db: D1Database, ip: string, now: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM login_failures WHERE at <= ?").bind(now - LOGIN_WINDOW_MS),
    db.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, now),
  ]);
}
