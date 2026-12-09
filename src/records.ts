/**
 * Integración operativa (Fase 2): muestras físicas, probetas, evaluaciones, informes, comentarios,
 * documentos, configuración y los vínculos entre servicios, muestras e informes.
 *
 * Una sola fuente de datos: el servicio guarda en sus columnas `code`, `report_no`, `report_status` y
 * `report_sent_at` una copia de lo que dicen sus muestras e informes vinculados (para la tabla, la
 * búsqueda, el Kanban y la exportación). Esa copia solo la escribe este módulo, cada vez que cambia
 * un vínculo, una muestra o un informe, y cada cambio queda en el historial de modificaciones.
 */
import { CATALOG, type StageKey } from "./catalog";
import * as db from "./db";
import type { ChangeOrigin, Row, Sample } from "./db";
import type { CommentFields, EvaluationFields, LabSampleFields, RecordKind, ReportFields, SampleFields, SpecimenFields } from "./schemas";
import * as model from "../public/js/model.js";
import * as commercial from "./commercial";
import * as planning from "./planning";

type DB = D1Database;
type Stmt = D1PreparedStatement;

// --- Tablas y columnas ------------------------------------------------------------------------------

interface Table {
  table: string;
  entity: string;
  columns: Record<string, string>;
  /** Campos que no son columnas (vínculos, notas de revisión). */
  virtual?: string[];
  /** Columnas 0/1 que la API maneja como sí/no. */
  bools?: string[];
}

export const TABLES: Record<RecordKind, Table> = {
  "lab-samples": {
    table: "lab_samples",
    entity: "lab_sample",
    columns: {
      code: "code", receipt: "receipt", quoteId: "quote_id", quote: "quote", client: "client", partNumber: "part_number",
      material: "material", description: "description", pieces: "pieces", specimenSize: "specimen_size", machining: "machining",
      prepStatus: "prep_status", location: "location", disposition: "disposition", retentionUntil: "retention_until",
      disposedAt: "disposed_at", notes: "notes", source: "source",
    },
    virtual: ["serviceIds"],
  },
  specimens: {
    table: "specimens",
    entity: "specimen",
    columns: {
      labSampleId: "lab_sample_id", serviceId: "service_id", label: "label", quantity: "quantity", dimensions: "dimensions",
      status: "status", notes: "notes",
    },
  },
  evaluations: {
    table: "evaluations",
    entity: "evaluation",
    columns: {
      serviceId: "service_id", labSampleId: "lab_sample_id", test: "test", responsible: "responsible", equipment: "equipment",
      conditioningStart: "conditioning_start", conditioningEnd: "conditioning_end", testStart: "test_start", testEnd: "test_end",
      status: "status", observations: "observations",
    },
  },
  reports: {
    table: "reports",
    entity: "report",
    columns: {
      number: "number", quoteId: "quote_id", kind: "kind", status: "status", author: "author", reviewer: "reviewer",
      authorizer: "authorizer", issuedAt: "issued_at", sentAt: "sent_at", notes: "notes", source: "source",
    },
    virtual: ["serviceIds", "sampleIds", "revisionNote"],
  },
  comments: {
    table: "comments",
    entity: "comment",
    columns: { quoteId: "quote_id", clientId: "client_id", serviceId: "service_id", kind: "kind", text: "text", at: "at" },
  },
  clients: {
    table: "clients",
    entity: "client",
    columns: {
      name: "name", tradeName: "trade_name", taxId: "tax_id", phone: "phone", email: "email", address: "address", industry: "industry",
      nextActivity: "next_activity", nextActivityOn: "next_activity_on", notes: "notes", source: "source",
    },
  },
  contacts: {
    table: "contacts",
    entity: "contact",
    columns: { clientId: "client_id", name: "name", role: "role", email: "email", phone: "phone", notes: "notes" },
  },
  "purchase-orders": {
    table: "purchase_orders",
    entity: "purchase_order",
    columns: {
      number: "number", quoteId: "quote_id", clientId: "client_id", receivedAt: "received_at", amount: "amount", currency: "currency",
      status: "status", notes: "notes", source: "source",
    },
  },
  billing: {
    table: "billing",
    entity: "billing",
    columns: {
      kind: "kind", quoteId: "quote_id", purchaseOrderId: "purchase_order_id", clientId: "client_id", number: "number", amount: "amount",
      currency: "currency", at: "at", notes: "notes",
    },
  },
  equipment: {
    table: "equipment",
    entity: "equipment",
    columns: {
      code: "code", name: "name", kind: "kind", capacity: "capacity", location: "location", responsible: "responsible", status: "status",
      calibratedOn: "calibrated_on", nextCalibrationOn: "next_calibration_on", maintainedOn: "maintained_on", nextMaintenanceOn: "next_maintenance_on",
      notes: "notes",
    },
  },
  schedule: {
    table: "schedule",
    entity: "schedule",
    columns: {
      kind: "kind", title: "title", serviceId: "service_id", quoteId: "quote_id", labSampleId: "lab_sample_id", equipmentId: "equipment_id",
      responsible: "responsible", startsAt: "starts_at", endsAt: "ends_at", continuous: "continuous", effortMinutes: "effort_minutes", slots: "slots",
      conditions: "conditions", dependsOn: "depends_on", status: "status", notes: "notes",
    },
    bools: ["continuous"],
  },
  tasks: {
    table: "tasks",
    entity: "task",
    columns: {
      title: "title", priority: "priority", responsible: "responsible", waitingOn: "waiting_on", dueOn: "due_on", remindOn: "remind_on",
      status: "status", quoteId: "quote_id", serviceId: "service_id", alertKey: "alert_key", notes: "notes", doneAt: "done_at",
    },
  },
  standards: {
    table: "standards",
    entity: "standard",
    columns: { code: "code", version: "version", title: "title", scope: "scope", active: "active", notes: "notes" },
    bools: ["active"],
  },
  "service-catalog": {
    table: "service_catalog",
    entity: "service_catalog",
    columns: {
      name: "name", standardId: "standard_id", equipmentKind: "equipment_kind", conditioningHours: "conditioning_hours",
      conditioningMaxHours: "conditioning_max_hours", testHours: "test_hours", effortHours: "effort_hours", businessDays: "business_days",
      price: "price", currency: "currency", active: "active", notes: "notes",
    },
    bools: ["active"],
  },
};

/** Valor vacío de cada columna de texto (las de fecha, número e id quedan en null). */
const NULLABLE = /(_id|_at|_start|_end|_until|_on|quantity|amount|capacity|slots|_minutes|_hours|_days|price|depends_on|alert_key)$/;
/** Columnas que no se tocan como texto aunque se llamen como una de texto ("at" del comentario y del pago). */
const NULL_COLUMNS = new Set(["at"]);

function fromRow(t: Table, r: Row): Record<string, unknown> {
  const out: Record<string, unknown> = { id: r.id, createdAt: r.created_at, updatedAt: r.updated_at };
  for (const [k, col] of Object.entries(t.columns)) out[k] = r[col] ?? (NULLABLE.test(col) || NULL_COLUMNS.has(col) ? null : "");
  for (const col of t.bools ?? []) {
    const k = Object.keys(t.columns).find((x) => t.columns[x] === col)!;
    out[k] = Boolean(r[col]);
  }
  return out;
}

function columnsOf(t: Table, fields: Record<string, unknown>) {
  const entries = Object.entries(fields).filter(([k, v]) => v !== undefined && k in t.columns);
  return { cols: entries.map(([k]) => t.columns[k]!), values: entries.map(([, v]) => db.toDb(v)) };
}

const inChunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** Ejecuta sentencias en lotes (D1 limita el tamaño de cada lote). */
export async function runBatches(DB: DB, stmts: Stmt[]) {
  for (const chunk of inChunks(stmts, 90)) if (chunk.length) await DB.batch(chunk);
}

// --- Lectura ----------------------------------------------------------------------------------------

export interface Settings {
  rules: Record<string, string>;
  weights: { default?: { prep: number; cond: number; test: number }; byTest?: Record<string, { prep: number; cond: number; test: number }> };
  calendar?: { workdays: number[]; start: string; end: string; closures: { from: string; to: string; name: string }[] };
  alerts?: Record<string, { on?: boolean; days?: number; hours?: number }>;
  last_wipe?: { at: string; deleted: number };
}

/** Todo lo de la Fase 2 para el tablero, en una sola lectura. */
export async function loadExtras(DB: DB) {
  const res = await DB.batch([
    DB.prepare("SELECT * FROM lab_samples ORDER BY created_at, code"),
    DB.prepare("SELECT service_id, sample_id FROM service_samples"),
    DB.prepare("SELECT * FROM specimens ORDER BY created_at"),
    DB.prepare("SELECT * FROM evaluations ORDER BY created_at"),
    DB.prepare("SELECT * FROM reports ORDER BY created_at, number"),
    DB.prepare("SELECT report_id, service_id FROM report_services"),
    DB.prepare("SELECT report_id, sample_id FROM report_samples"),
    DB.prepare("SELECT * FROM report_revisions ORDER BY id"),
    DB.prepare("SELECT * FROM comments ORDER BY at"),
    DB.prepare("SELECT id, quote_id, client_id, service_id, lab_sample_id, report_id, category, name, mime, size, url, note, by_role, created_at FROM documents WHERE deleted_at IS NULL ORDER BY created_at"),
    DB.prepare("SELECT key, value FROM settings"),
    DB.prepare("SELECT * FROM clients ORDER BY name"),
    DB.prepare("SELECT * FROM contacts ORDER BY name"),
    DB.prepare("SELECT * FROM purchase_orders ORDER BY received_at, created_at"),
    DB.prepare("SELECT * FROM billing ORDER BY at, created_at"),
    DB.prepare("SELECT * FROM equipment ORDER BY code, name"),
    DB.prepare("SELECT * FROM schedule ORDER BY starts_at"),
    DB.prepare("SELECT * FROM tasks ORDER BY status, due_on, created_at"),
    DB.prepare("SELECT * FROM alert_states"),
    DB.prepare("SELECT * FROM standards ORDER BY code, version"),
    DB.prepare("SELECT * FROM service_catalog ORDER BY name"),
  ]);
  const rows = res.map((r) => (r?.results ?? []) as Row[]);
  const [labRows, ssRows, specRows, evalRows, repRows, rsRows, rspRows, revRows, comRows, docRows, setRows, cliRows, conRows, poRows, billRows,
    eqRows, schRows, taskRows, alertRows, stdRows, catRows] = rows as Row[][] as [
    Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[], Row[],
  ];
  const group = (list: Row[], key: string, val: string) => {
    const m = new Map<string, string[]>();
    for (const r of list) m.set(r[key] as string, [...(m.get(r[key] as string) ?? []), r[val] as string]);
    return m;
  };
  const servicesBySample = group(ssRows, "sample_id", "service_id");
  const servicesByReport = group(rsRows, "report_id", "service_id");
  const samplesByReport = group(rspRows, "report_id", "sample_id");
  const revisions = new Map<string, unknown[]>();
  for (const r of revRows) {
    const list = revisions.get(r.report_id as string) ?? [];
    list.push({ id: r.id, status: r.status, note: r.note, byRole: r.by_role, at: r.at });
    revisions.set(r.report_id as string, list);
  }
  return {
    labSamples: labRows.map((r) => ({ ...fromRow(TABLES["lab-samples"], r), serviceIds: servicesBySample.get(r.id as string) ?? [] })),
    specimens: specRows.map((r) => fromRow(TABLES.specimens, r)),
    evaluations: evalRows.map((r) => fromRow(TABLES.evaluations, r)),
    reports: repRows.map((r) => ({
      ...fromRow(TABLES.reports, r),
      serviceIds: servicesByReport.get(r.id as string) ?? [],
      sampleIds: samplesByReport.get(r.id as string) ?? [],
      revisions: revisions.get(r.id as string) ?? [],
    })),
    comments: comRows.map((r) => ({ ...fromRow(TABLES.comments, r), byRole: r.by_role })),
    documents: docRows.map(toDocument),
    settings: settingsFrom(setRows),
    clients: cliRows.map((r) => fromRow(TABLES.clients, r)),
    contacts: conRows.map((r) => fromRow(TABLES.contacts, r)),
    purchaseOrders: poRows.map((r) => fromRow(TABLES["purchase-orders"], r)),
    billing: billRows.map((r) => fromRow(TABLES.billing, r)),
    equipment: eqRows.map((r) => fromRow(TABLES.equipment, r)),
    schedule: schRows.map((r) => fromRow(TABLES.schedule, r)),
    tasks: taskRows.map((r) => fromRow(TABLES.tasks, r)),
    alertStates: alertRows.map((r) => ({ key: r.key, status: r.status, until: r.until ?? null, byRole: r.by_role, updatedAt: r.updated_at })),
    standards: stdRows.map((r) => fromRow(TABLES.standards, r)),
    serviceCatalog: catRows.map((r) => fromRow(TABLES["service-catalog"], r)),
  };
}

function settingsFrom(rows: Row[]): Settings {
  const out: Settings = { rules: {}, weights: {} };
  for (const r of rows) {
    try {
      (out as unknown as Record<string, unknown>)[r.key as string] = JSON.parse(r.value as string);
    } catch { /* valor dañado: se ignora y se usa el de fábrica */ }
  }
  return out;
}

export async function getSettings(DB: DB): Promise<Settings> {
  return settingsFrom((await DB.prepare("SELECT key, value FROM settings").all<Row>()).results);
}

export async function putSetting(DB: DB, key: string, value: unknown, now: string, origin: ChangeOrigin) {
  const old = await DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  const json = JSON.stringify(value);
  await DB.batch([
    DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = ?2, updated_at = ?3").bind(key, json, now),
    ...db.logStatements(DB, key, old?.value === json ? [] : [{ field: key, old: old?.value ?? null, new: json }], origin, now, "setting"),
    db.bumpVersion(DB),
  ]);
}

export async function getRecord(DB: DB, kind: RecordKind, id: string) {
  const t = TABLES[kind];
  const r = await DB.prepare(`SELECT * FROM ${t.table} WHERE id = ?`).bind(id).first<Row>();
  if (!r) return null;
  const base = fromRow(t, r);
  if (kind === "lab-samples") {
    const l = await DB.prepare("SELECT service_id FROM service_samples WHERE sample_id = ?").bind(id).all<Row>();
    return { ...base, serviceIds: l.results.map((x) => x.service_id as string) };
  }
  if (kind === "reports") {
    const [s, m, rev] = await DB.batch([
      DB.prepare("SELECT service_id FROM report_services WHERE report_id = ?").bind(id),
      DB.prepare("SELECT sample_id FROM report_samples WHERE report_id = ?").bind(id),
      DB.prepare("SELECT * FROM report_revisions WHERE report_id = ? ORDER BY id").bind(id),
    ]);
    return {
      ...base,
      serviceIds: (s!.results as Row[]).map((x) => x.service_id as string),
      sampleIds: (m!.results as Row[]).map((x) => x.sample_id as string),
      revisions: (rev!.results as Row[]).map((x) => ({ id: x.id, status: x.status, note: x.note, byRole: x.by_role, at: x.at })),
    };
  }
  if (kind === "comments") return { ...base, byRole: r.by_role };
  return base;
}

// --- Vínculos y copias en el servicio -------------------------------------------------------------

interface LinkState {
  samples: Map<string, { id: string; code: string }>;
  samplesByCode: Map<string, string>;
  reports: Map<string, { id: string; number: string; status: string; sentAt: string | null }>;
  reportsByNumber: Map<string, string>;
  sampleLinks: Map<string, Set<string>>; // servicio → muestras
  reportLinks: Map<string, Set<string>>; // servicio → informes
}

async function loadLinkState(DB: DB): Promise<LinkState> {
  const [ls, ss, rp, rs] = await DB.batch([
    DB.prepare("SELECT id, code FROM lab_samples"),
    DB.prepare("SELECT service_id, sample_id FROM service_samples"),
    DB.prepare("SELECT id, number, status, sent_at FROM reports"),
    DB.prepare("SELECT report_id, service_id FROM report_services"),
  ]);
  const st: LinkState = { samples: new Map(), samplesByCode: new Map(), reports: new Map(), reportsByNumber: new Map(), sampleLinks: new Map(), reportLinks: new Map() };
  for (const r of ls!.results as Row[]) {
    st.samples.set(r.id as string, { id: r.id as string, code: r.code as string });
    if (model.norm(r.code as string)) st.samplesByCode.set(model.norm(r.code as string), r.id as string);
  }
  for (const r of rp!.results as Row[]) {
    st.reports.set(r.id as string, { id: r.id as string, number: r.number as string, status: r.status as string, sentAt: (r.sent_at as string | null) ?? null });
    if (model.norm(r.number as string)) st.reportsByNumber.set(model.norm(r.number as string), r.id as string);
  }
  const add = (m: Map<string, Set<string>>, k: string, v: string) => m.set(k, (m.get(k) ?? new Set()).add(v));
  for (const r of ss!.results as Row[]) add(st.sampleLinks, r.service_id as string, r.sample_id as string);
  for (const r of rs!.results as Row[]) add(st.reportLinks, r.service_id as string, r.report_id as string);
  return st;
}

const byCode = (a: { code?: string; number?: string }, b: { code?: string; number?: string }) =>
  String(a.code ?? a.number ?? "").localeCompare(String(b.code ?? b.number ?? ""), "es", { numeric: true });

/** Qué copia recalcular: la de las muestras (ID), la de los informes (número, estado y envío) o ambas. */
export type CacheHalf = "samples" | "reports";

/**
 * Lo que el servicio debe mostrar de sus vínculos (ID de muestras, informes y su estado). Solo se
 * recalcula la mitad que cambió, para no borrar un texto libre (p. ej. "ver notas") en la otra.
 */
function cachesFor(st: LinkState, serviceId: string, halves: CacheHalf[]) {
  const samples = halves.includes("samples") ? [...(st.sampleLinks.get(serviceId) ?? [])].map((id) => st.samples.get(id)!).filter(Boolean).sort(byCode) : null;
  const reports = halves.includes("reports") ? [...(st.reportLinks.get(serviceId) ?? [])].map((id) => st.reports.get(id)!).filter(Boolean).sort(byCode) : null;
  return model.linkedCaches(CATALOG, samples, reports) as Partial<SampleFields>;
}

/** Actualiza las copias de los servicios tocados y anota las diferencias en su historial. */
async function cacheStatements(DB: DB, st: LinkState, serviceIds: Iterable<string>, now: string, origin: ChangeOrigin, halves: CacheHalf[]): Promise<Stmt[]> {
  const ids = [...new Set(serviceIds)];
  const stmts: Stmt[] = [];
  for (const chunk of inChunks(ids, 90)) {
    const rows = await DB.prepare(`SELECT * FROM samples WHERE id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all<Row>();
    for (const r of rows.results) {
      const current = await toSampleLite(r);
      const want = cachesFor(st, current.id, halves);
      const diffs = db.diffFields(current, want);
      if (!diffs.length) continue;
      const fields = Object.fromEntries(diffs.map((d) => [d.field, (want as Record<string, unknown>)[d.field]]));
      const { cols, values } = db.assignments(fields as SampleFields, SAMPLE_CACHE_COLUMNS as Record<keyof SampleFields, string>);
      stmts.push(
        DB.prepare(`UPDATE samples SET ${[...cols, "updated_at"].map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...values, now, current.id),
        ...db.logStatements(DB, current.id, diffs, origin, now),
      );
    }
  }
  return stmts;
}

const SAMPLE_CACHE_COLUMNS = { code: "code", reportNo: "report_no", reportStatus: "report_status", reportSentAt: "report_sent_at" };

async function toSampleLite(r: Row) {
  return {
    id: r.id as string,
    code: db.str(r.code),
    reportNo: db.str(r.report_no),
    reportStatus: db.str(r.report_status),
    reportSentAt: (r.report_sent_at as string | null) ?? null,
  };
}

/**
 * Vincula un servicio con las muestras cuyos ID dice su texto (y con los informes cuyos números dice),
 * creando las que no existen. `force`: reemplaza los vínculos actuales; si no, solo enlaza servicios
 * que todavía no tienen ninguno (para el respaldo inicial y la importación).
 */
function linkByText(st: LinkState, s: Sample, which: "samples" | "reports", texts: string[], now: string, stmts: Stmt[], DB: DB) {
  if (which === "samples") {
    const ids = texts.map((code) => {
      const found = st.samplesByCode.get(model.norm(code));
      if (found) return found;
      const id = crypto.randomUUID();
      stmts.push(
        DB.prepare(
          `INSERT INTO lab_samples (id, code, receipt, quote_id, quote, client, part_number, material, pieces, specimen_size, machining, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, code, s.receipt, s.quoteId, s.quote, s.client, s.partNumber, s.material, s.pieces, s.specimenSize, s.machining,
          `ID capturado en el servicio ${[s.quote, s.itemNo && "partida " + s.itemNo].filter(Boolean).join(" · ")}`, now, now),
      );
      stmts.push(...db.logStatements(DB, id, [{ field: "code", old: null, new: code }], { role: "sistema", source: "creada desde el servicio" }, now, "lab_sample"));
      st.samples.set(id, { id, code });
      st.samplesByCode.set(model.norm(code), id);
      return id;
    });
    stmts.push(DB.prepare("DELETE FROM service_samples WHERE service_id = ?").bind(s.id));
    for (const id of new Set(ids)) stmts.push(DB.prepare("INSERT OR IGNORE INTO service_samples (service_id, sample_id) VALUES (?, ?)").bind(s.id, id));
    st.sampleLinks.set(s.id, new Set(ids));
  } else {
    const ids = texts.map((number) => {
      const found = st.reportsByNumber.get(model.norm(number));
      if (found) return found;
      const id = crypto.randomUUID();
      const status = s.reportStatus || "";
      stmts.push(
        DB.prepare("INSERT INTO reports (id, number, quote_id, status, sent_at, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(id, number, s.quoteId, status, s.reportSentAt, `Número capturado en el servicio ${[s.quote, s.itemNo && "partida " + s.itemNo].filter(Boolean).join(" · ")}`, now, now),
      );
      if (status) stmts.push(DB.prepare("INSERT INTO report_revisions (report_id, status, note, by_role, at) VALUES (?, ?, ?, 'sistema', ?)").bind(id, status, "Estado tomado del servicio", now));
      stmts.push(...db.logStatements(DB, id, [{ field: "number", old: null, new: number }], { role: "sistema", source: "creado desde el servicio" }, now, "report"));
      st.reports.set(id, { id, number, status, sentAt: s.reportSentAt });
      st.reportsByNumber.set(model.norm(number), id);
      return id;
    });
    stmts.push(DB.prepare("DELETE FROM report_services WHERE service_id = ?").bind(s.id));
    for (const id of new Set(ids)) stmts.push(DB.prepare("INSERT OR IGNORE INTO report_services (report_id, service_id) VALUES (?, ?)").bind(id, s.id));
    st.reportLinks.set(s.id, new Set(ids));
  }
}

/**
 * Crea las muestras e informes que los servicios ya mencionan en sus columnas de texto (ID de muestra,
 * número de informe) y los vincula. Solo toca servicios sin vínculos y cuyo texto se entiende sin duda.
 * Se usa una vez al actualizar (respaldo inicial) y después de cada importación.
 */
export async function linkFromText(DB: DB, serviceIds: string[] | null, now: string, origin: ChangeOrigin) {
  const st = await loadLinkState(DB);
  const rows = serviceIds
    ? (await Promise.all(inChunks(serviceIds, 90).map((c) => DB.prepare(`SELECT * FROM samples WHERE id IN (${c.map(() => "?").join(",")})`).bind(...c).all<Row>()))).flatMap((r) => r.results)
    : (await DB.prepare("SELECT * FROM samples").all<Row>()).results;
  const stmts: Stmt[] = [];
  const bySamples: string[] = [];
  const byReports: string[] = [];
  for (const r of rows) {
    const s = db.sampleFromRow(r);
    const codes = !st.sampleLinks.get(s.id)?.size && s.code ? model.splitCodes(s.code) : null;
    const reports = !st.reportLinks.get(s.id)?.size && s.reportNo ? model.splitCodes(s.reportNo) : null;
    if (codes?.length) linkByText(st, s, "samples", codes, now, stmts, DB), bySamples.push(s.id);
    if (reports?.length) linkByText(st, s, "reports", reports, now, stmts, DB), byReports.push(s.id);
  }
  if (!stmts.length) return 0;
  await runBatches(DB, stmts);
  await runBatches(DB, [
    ...(await cacheStatements(DB, st, bySamples, now, origin, ["samples"])),
    ...(await cacheStatements(DB, st, byReports, now, origin, ["reports"])),
    db.bumpVersion(DB),
  ]);
  return new Set([...bySamples, ...byReports]).size;
}

/** Una vez por base: vincula lo que ya estaba capturado como texto antes de la Fase 2. */
export async function ensureBackfill(DB: DB, now: string) {
  const done = await DB.prepare("SELECT value FROM meta WHERE key = 'links_backfill'").first();
  if (done) return;
  const claim = await DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('links_backfill', 1)").run();
  if (!claim.meta.changes) return; // otra petición ya lo está haciendo
  try {
    await linkFromText(DB, null, now, { role: "sistema", source: "vinculación inicial (Fase 2)" });
  } catch (e) {
    await DB.prepare("DELETE FROM meta WHERE key = 'links_backfill'").run();
    throw e;
  }
}

// --- Servicios: cambios con vínculos, reglas y efectos de etapa -----------------------------------

export class RuleError extends Error {}

/**
 * Guarda campos de un servicio. El ID de muestra y el número de informe cambian sus vínculos (y crean
 * la muestra o el informe si no existen); el estado y el envío del informe, si el servicio tiene
 * informes vinculados, se guardan en esos informes. Todo lo demás va directo al servicio.
 */
export async function updateService(DB: DB, current: Sample, fields: SampleFields, now: string, origin: ChangeOrigin) {
  const rest: SampleFields = { ...fields };
  const st = await loadLinkState(DB);
  const stmts: Stmt[] = [];
  const touched = new Set<string>(); // servicios cuya copia de informes cambia
  let samplesTouched = false;
  if (rest.code !== undefined && rest.code !== current.code) {
    const codes = rest.code ? model.splitCodes(rest.code) : [];
    if (codes) {
      linkByText(st, current, "samples", codes, now, stmts, DB);
      samplesTouched = true;
      delete rest.code;
    }
  }
  if (rest.reportNo !== undefined && rest.reportNo !== current.reportNo) {
    const numbers = rest.reportNo ? model.splitCodes(rest.reportNo) : [];
    if (numbers) {
      linkByText(st, { ...current, reportStatus: rest.reportStatus ?? current.reportStatus, reportSentAt: rest.reportSentAt !== undefined ? rest.reportSentAt : current.reportSentAt }, "reports", numbers, now, stmts, DB);
      touched.add(current.id);
      delete rest.reportNo;
    }
  }
  const linked = [...(st.reportLinks.get(current.id) ?? [])];
  if (linked.length && (rest.reportStatus !== undefined || rest.reportSentAt !== undefined)) {
    for (const rid of linked) {
      const r = st.reports.get(rid)!;
      const set: Record<string, unknown> = {};
      if (rest.reportStatus !== undefined && rest.reportStatus !== r.status) set.status = rest.reportStatus;
      if (rest.reportSentAt !== undefined && rest.reportSentAt !== r.sentAt) set.sentAt = rest.reportSentAt;
      if (!Object.keys(set).length) continue;
      stmts.push(...reportUpdateStatements(DB, r, set, now, origin, `Desde el servicio ${current.quote || ""}`.trim()));
      Object.assign(r, set);
      for (const [sid, reps] of st.reportLinks) if (reps.has(rid)) touched.add(sid);
    }
    delete rest.reportStatus;
    delete rest.reportSentAt;
  }
  if (Object.keys(rest).length) await db.updateSample(DB, current.id, rest, now, current, origin);
  if (stmts.length || touched.size || samplesTouched) {
    await runBatches(DB, stmts);
    await runBatches(DB, [
      ...(samplesTouched ? await cacheStatements(DB, st, [current.id], now, origin, ["samples"]) : []),
      ...(await cacheStatements(DB, st, touched, now, origin, ["reports"])),
      db.bumpVersion(DB),
    ]);
  }
}

function reportUpdateStatements(DB: DB, r: { id: string; status: string }, set: Record<string, unknown>, now: string, origin: ChangeOrigin, note: string): Stmt[] {
  const { cols, values } = columnsOf(TABLES.reports, set);
  const stmts = [
    DB.prepare(`UPDATE reports SET ${[...cols, "updated_at"].map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...values, now, r.id),
    ...db.logStatements(DB, r.id, db.diffFields({ status: r.status, sentAt: (r as { sentAt?: string | null }).sentAt ?? null }, set), origin, now, "report"),
  ];
  if (set.status !== undefined) {
    stmts.push(DB.prepare("INSERT INTO report_revisions (report_id, status, note, by_role, at) VALUES (?, ?, ?, ?, ?)").bind(r.id, set.status, note, origin.role, now));
  }
  return stmts;
}

/**
 * Cambia la etapa de un servicio: revisa las reglas de negocio (una regla en "bloquear" detiene el
 * cambio), anota lo que se deriva del cambio (VoBo, inicio y fin del ensayo, estado del informe…)
 * y registra la etapa con su fecha.
 */
export async function moveService(DB: DB, current: Sample, stage: StageKey, note: string, at: string, now: string, origin: ChangeOrigin) {
  const settings = await getSettings(DB);
  const blocked = model.ruleViolations(CATALOG, settings, current, stage).filter((v) => v.mode === "block");
  if (blocked.length) throw new RuleError(blocked.map((v) => v.message).join("; "));
  const effects = model.stageSideEffects(CATALOG, current, stage, at) as SampleFields;
  if (Object.keys(effects).length) await updateService(DB, current, effects, now, { ...origin, source: "cambio de etapa" });
  await db.changeStage(DB, current.id, stage, note, at, now);
}

// --- Registros del expediente: altas, cambios y bajas ---------------------------------------------

export class NotFound extends Error {}
export class Invalid extends Error {}

async function exists(DB: DB, table: string, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter(Boolean) as string[])];
  for (const chunk of inChunks(list, 90)) {
    const r = await DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).first<{ n: number }>();
    if ((r?.n ?? 0) !== chunk.length) return false;
  }
  return true;
}

async function checkRefs(DB: DB, kind: RecordKind, f: Record<string, unknown>) {
  const svc = [f.serviceId, ...((f.serviceIds as string[]) ?? [])] as string[];
  if (!(await exists(DB, "samples", svc))) throw new Invalid("Algún servicio no existe");
  const smp = [f.labSampleId, ...((f.sampleIds as string[]) ?? [])] as string[];
  if (!(await exists(DB, "lab_samples", smp))) throw new Invalid("Alguna muestra no existe");
  if (f.quoteId && !(await exists(DB, "quotes", [f.quoteId as string]))) throw new Invalid("La cotización no existe");
  if (f.clientId && !(await exists(DB, "clients", [f.clientId as string]))) throw new Invalid("El cliente no existe");
  if (f.purchaseOrderId && !(await exists(DB, "purchase_orders", [f.purchaseOrderId as string]))) throw new Invalid("La orden de compra no existe");
  if (kind === "evaluations" && f.labSampleId && f.serviceId) {
    // La muestra de una evaluación debe estar vinculada al servicio (o se vincula ahora).
    await DB.prepare("INSERT OR IGNORE INTO service_samples (service_id, sample_id) VALUES (?, ?)").bind(f.serviceId, f.labSampleId).run();
  }
}

export async function createRecord(DB: DB, kind: RecordKind, fields: Record<string, unknown>, now: string, origin: ChangeOrigin) {
  const t = TABLES[kind];
  await checkRefs(DB, kind, fields);
  const id = crypto.randomUUID();
  const f = { ...fields };
  if (kind === "reports" && f.status === "enviado" && !f.sentAt) f.sentAt = now;
  if (kind === "comments" && !f.at) f.at = now;
  if (kind === "lab-samples" && !f.source) f.source = "alta en el expediente";
  if (kind === "lab-samples" && f.code) {
    const st = await loadLinkState(DB);
    if (st.samplesByCode.has(model.norm(f.code as string))) throw new Invalid(`Ya existe la muestra ${f.code}`);
  }
  if (kind === "clients") {
    await assertClientName(DB, f.name as string);
    if (!f.source) f.source = "alta";
  }
  if (kind === "purchase-orders" || kind === "billing") await inheritRefs(DB, f);
  if (kind === "purchase-orders" && !f.status) f.status = "recibida";
  await planningChecks(DB, kind, f, null, id, now);
  const { cols, values } = columnsOf(t, f);
  const extra = kind === "comments" ? { by_role: origin.role } : {};
  const allCols = [...cols, ...Object.keys(extra), "id", "created_at", "updated_at"].filter((c) => !(kind === "comments" && c === "updated_at"));
  const allVals = [...values, ...Object.values(extra), id, now, ...(kind === "comments" ? [] : [now])];
  const stmts: Stmt[] = [
    DB.prepare(`INSERT INTO ${t.table} (${allCols.join(", ")}) VALUES (${allCols.map(() => "?").join(", ")})`).bind(...allVals),
    ...db.logStatements(DB, id, db.diffFields({}, Object.fromEntries(Object.entries(f).filter(([k]) => k in t.columns || k === "serviceIds" || k === "sampleIds"))), { ...origin, source: "alta" }, now, t.entity),
  ];
  if (kind === "reports" && f.status) {
    stmts.push(DB.prepare("INSERT INTO report_revisions (report_id, status, note, by_role, at) VALUES (?, ?, ?, ?, ?)").bind(id, f.status, (f.revisionNote as string) ?? "", origin.role, now));
  }
  await runBatches(DB, stmts);
  await setLinks(DB, kind, id, f, now, origin);
  if (kind === "purchase-orders" && f.quoteId) {
    await commercial.syncQuotePo(DB, f.quoteId as string, now, origin);
    if (f.status !== "cancelada") await commercial.onPurchaseOrderReceived(DB, f.quoteId as string, (f.number as string) ?? "", (f.receivedAt as string) ?? now, now, origin);
  }
  await DB.batch([db.bumpVersion(DB)]);
  return id;
}

/** Los errores de validación de la planificación salen como los demás (422). */
async function asInvalid(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof planning.PlanInvalid) throw new Invalid(e.message);
    throw e;
  }
}

/** Validaciones y valores por omisión de equipos, programación, tareas y catálogos. */
async function planningChecks(DB: DB, kind: RecordKind, f: Record<string, unknown>, current: Record<string, unknown> | null, id: string, now: string) {
  await asInvalid(async () => {
    if (kind === "schedule") await planning.prepareSchedule(DB, f, current, id);
    if (kind === "tasks") await planning.prepareTask(DB, f, current, id, now);
    if (kind === "equipment") await planning.assertUnique(DB, "equipment", f, current, id);
    if (kind === "standards") await planning.assertUnique(DB, "standards", f, current, id);
    if (kind === "service-catalog") await planning.assertUnique(DB, "service_catalog", f, current, id);
  });
}

/** No dos fichas con el mismo nombre (sin distinguir mayúsculas, acentos ni espacios). */
async function assertClientName(DB: DB, name: string, except?: string) {
  const rows = await DB.prepare("SELECT id, name FROM clients").all<Row>();
  const dup = rows.results.find((r) => r.id !== except && model.norm(r.name as string) === model.norm(name));
  if (dup) throw new Invalid(`Ya existe el cliente ${dup.name}`);
}

/** Una orden de compra o un pago toma el cliente (y la cotización) de lo que tiene ligado. */
async function inheritRefs(DB: DB, f: Record<string, unknown>) {
  if (f.purchaseOrderId && !f.quoteId) {
    const po = await DB.prepare("SELECT quote_id, client_id FROM purchase_orders WHERE id = ?").bind(f.purchaseOrderId).first<Row>();
    if (po?.quote_id) f.quoteId = po.quote_id;
    if (po?.client_id && !f.clientId) f.clientId = po.client_id;
  }
  if (f.quoteId && (!f.clientId || !f.currency)) {
    const q = await DB.prepare("SELECT client_id, currency FROM quotes WHERE id = ?").bind(f.quoteId).first<Row>();
    if (!f.clientId && q?.client_id) f.clientId = q.client_id;
    if (!f.currency && q?.currency) f.currency = q.currency;
  }
}

export async function updateRecord(DB: DB, kind: RecordKind, id: string, fields: Record<string, unknown>, now: string, origin: ChangeOrigin) {
  const t = TABLES[kind];
  const current = (await getRecord(DB, kind, id)) as Record<string, unknown> | null;
  if (!current) throw new NotFound();
  // Una evaluación que cambia de muestra la vincula con su servicio aunque el servicio no venga en el cambio.
  const refs = kind === "evaluations" && fields.labSampleId ? { ...fields, serviceId: fields.serviceId ?? current.serviceId } : fields;
  await checkRefs(DB, kind, refs);
  const f = { ...fields };
  if (kind === "reports" && f.status === "enviado" && current.status !== "enviado" && !f.sentAt && !current.sentAt) f.sentAt = now;
  if (kind === "lab-samples" && f.code && model.norm(f.code as string) !== model.norm(current.code as string)) {
    const st = await loadLinkState(DB);
    if (st.samplesByCode.has(model.norm(f.code as string))) throw new Invalid(`Ya existe la muestra ${f.code}`);
  }
  if (kind === "clients" && f.name && model.norm(f.name as string) !== model.norm(current.name as string)) await assertClientName(DB, f.name as string, id);
  if (kind === "billing" && f.purchaseOrderId && f.quoteId === undefined) await inheritRefs(DB, f);
  await planningChecks(DB, kind, f, current, id, now);
  const own = Object.fromEntries(Object.entries(f).filter(([k]) => k in t.columns));
  const diffs = db.diffFields(current, own);
  // Los vínculos también quedan en el historial (lista de servicios o muestras antes y después).
  const links = Object.fromEntries((["serviceIds", "sampleIds"] as const).filter((k) => f[k]).map((k) => [k, [...(f[k] as string[])].sort()]));
  const linkDiffs = db.diffFields(Object.fromEntries(Object.keys(links).map((k) => [k, [...((current[k] as string[]) ?? [])].sort()])), links);
  const stmts: Stmt[] = [];
  if (Object.keys(own).length) {
    const { cols, values } = columnsOf(t, own);
    const setCols = kind === "comments" ? cols : [...cols, "updated_at"];
    const setVals = kind === "comments" ? values : [...values, now];
    stmts.push(DB.prepare(`UPDATE ${t.table} SET ${setCols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...setVals, id));
  }
  stmts.push(...db.logStatements(DB, id, [...diffs, ...linkDiffs], origin, now, t.entity));
  if (kind === "reports" && own.status !== undefined && own.status !== current.status) {
    stmts.push(DB.prepare("INSERT INTO report_revisions (report_id, status, note, by_role, at) VALUES (?, ?, ?, ?, ?)").bind(id, own.status, (f.revisionNote as string) ?? "", origin.role, now));
  }
  await runBatches(DB, stmts);
  const affected = new Set<string>((current.serviceIds as string[]) ?? []);
  await setLinks(DB, kind, id, kind === "evaluations" ? refs : f, now, origin, affected, diffs.some((d) => ["code", "number", "status", "sentAt"].includes(d.field)));
  if (kind === "clients" && own.name !== undefined && own.name !== current.name) await commercial.renameClient(DB, id, own.name as string, now, origin);
  if (kind === "purchase-orders") {
    for (const qid of new Set([current.quoteId, own.quoteId ?? current.quoteId].filter(Boolean) as string[])) await commercial.syncQuotePo(DB, qid, now, origin);
    const newQuote = own.quoteId !== undefined && own.quoteId !== current.quoteId ? (own.quoteId as string | null) : null;
    if (newQuote && (own.status ?? current.status) !== "cancelada") {
      await commercial.onPurchaseOrderReceived(DB, newQuote, (own.number ?? current.number) as string, ((own.receivedAt ?? current.receivedAt) as string) ?? now, now, origin);
    }
  }
  await DB.batch([db.bumpVersion(DB)]);
}

/** Vínculos de una muestra o un informe con servicios (y muestras), y las copias en esos servicios. */
async function setLinks(DB: DB, kind: RecordKind, id: string, f: Record<string, unknown>, now: string, origin: ChangeOrigin, affected = new Set<string>(), refresh = false) {
  if (kind === "evaluations" && f.labSampleId && f.serviceId) {
    // checkRefs pudo vincular la muestra con el servicio: su ID de muestra cambia.
    const st = await loadLinkState(DB);
    await runBatches(DB, await cacheStatements(DB, st, [f.serviceId as string], now, { ...origin, source: "muestras vinculadas" }, ["samples"]));
    return;
  }
  if (kind !== "lab-samples" && kind !== "reports") return;
  const stmts: Stmt[] = [];
  const serviceIds = f.serviceIds as string[] | undefined;
  if (serviceIds) {
    const [table, col] = kind === "lab-samples" ? ["service_samples", "sample_id"] : ["report_services", "report_id"];
    stmts.push(DB.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).bind(id));
    for (const sid of new Set(serviceIds)) {
      stmts.push(DB.prepare(`INSERT OR IGNORE INTO ${table} (service_id, ${col}) VALUES (?, ?)`).bind(sid, id));
      affected.add(sid);
    }
  }
  if (kind === "reports" && f.sampleIds) {
    stmts.push(DB.prepare("DELETE FROM report_samples WHERE report_id = ?").bind(id));
    for (const sid of new Set(f.sampleIds as string[])) stmts.push(DB.prepare("INSERT OR IGNORE INTO report_samples (report_id, sample_id) VALUES (?, ?)").bind(id, sid));
  }
  await runBatches(DB, stmts);
  if (!serviceIds && !refresh) return;
  const st = await loadLinkState(DB);
  if (refresh) for (const [sid, set] of kind === "lab-samples" ? st.sampleLinks : st.reportLinks) if (set.has(id)) affected.add(sid);
  const source = kind === "lab-samples" ? "muestras vinculadas" : "informes vinculados";
  await runBatches(DB, await cacheStatements(DB, st, affected, now, { ...origin, source }, [kind === "lab-samples" ? "samples" : "reports"]));
}

export async function deleteRecord(DB: DB, kind: RecordKind, id: string, now: string, origin: ChangeOrigin) {
  const t = TABLES[kind];
  const current = (await getRecord(DB, kind, id)) as Record<string, unknown> | null;
  if (!current) throw new NotFound();
  if (kind === "clients") await commercial.assertClientUnused(DB, id);
  await asInvalid(async () => {
    if (kind === "equipment") await planning.assertEquipmentUnused(DB, id);
    if (kind === "standards") await planning.assertStandardUnused(DB, id);
  });
  const snapshot = Object.fromEntries(Object.keys(t.columns).map((k) => [k, current[k]]).filter(([, v]) => v !== "" && v !== null));
  const stmts: Stmt[] = [
    DB.prepare(`DELETE FROM ${t.table} WHERE id = ?`).bind(id),
    // Se conserva lo que tenía, para el historial.
    ...db.logStatements(DB, id, [{ field: "eliminado", old: JSON.stringify(snapshot), new: null }], origin, now, t.entity),
  ];
  if (kind === "lab-samples") {
    stmts.push(
      DB.prepare("DELETE FROM service_samples WHERE sample_id = ?").bind(id),
      DB.prepare("DELETE FROM report_samples WHERE sample_id = ?").bind(id),
      DB.prepare("DELETE FROM specimens WHERE lab_sample_id = ?").bind(id),
      DB.prepare("UPDATE evaluations SET lab_sample_id = NULL WHERE lab_sample_id = ?").bind(id),
      DB.prepare("UPDATE documents SET lab_sample_id = NULL WHERE lab_sample_id = ?").bind(id),
    );
  }
  if (kind === "reports") {
    stmts.push(
      DB.prepare("DELETE FROM report_services WHERE report_id = ?").bind(id),
      DB.prepare("DELETE FROM report_samples WHERE report_id = ?").bind(id),
      DB.prepare("UPDATE documents SET report_id = NULL WHERE report_id = ?").bind(id),
    );
  }
  if (kind === "contacts") stmts.push(DB.prepare("UPDATE quotes SET contact_id = NULL WHERE contact_id = ?").bind(id));
  if (kind === "clients") stmts.push(DB.prepare("UPDATE documents SET client_id = NULL WHERE client_id = ?").bind(id), DB.prepare("UPDATE lab_samples SET client_id = NULL WHERE client_id = ?").bind(id), DB.prepare("UPDATE activities SET client_id = NULL WHERE client_id = ?").bind(id));
  if (kind === "purchase-orders") stmts.push(DB.prepare("UPDATE billing SET purchase_order_id = NULL WHERE purchase_order_id = ?").bind(id));
  if (kind === "schedule") stmts.push(DB.prepare("UPDATE schedule SET depends_on = NULL WHERE depends_on = ?").bind(id));
  if (kind === "lab-samples") stmts.push(DB.prepare("UPDATE schedule SET lab_sample_id = NULL WHERE lab_sample_id = ?").bind(id), DB.prepare("UPDATE activities SET lab_sample_id = NULL WHERE lab_sample_id = ?").bind(id));
  await runBatches(DB, stmts);
  if (kind === "purchase-orders" && current.quoteId) await commercial.syncQuotePo(DB, current.quoteId as string, now, origin);
  const affected = (current.serviceIds as string[]) ?? [];
  if (affected.length) {
    const st = await loadLinkState(DB);
    await runBatches(DB, await cacheStatements(DB, st, affected, now, { ...origin, source: kind === "lab-samples" ? "muestras vinculadas" : "informes vinculados" }, [kind === "lab-samples" ? "samples" : "reports"]));
  }
  await DB.batch([db.bumpVersion(DB)]);
}

// --- Documentos -------------------------------------------------------------------------------------

const CHUNK = 1024 * 1024;

function toDocument(r: Row) {
  return {
    id: r.id, quoteId: r.quote_id ?? null, clientId: r.client_id ?? null, serviceId: r.service_id ?? null, labSampleId: r.lab_sample_id ?? null, reportId: r.report_id ?? null,
    category: r.category, name: r.name, mime: r.mime, size: r.size, url: r.url, note: r.note, byRole: r.by_role, createdAt: r.created_at,
  };
}

export interface DocumentTarget {
  quoteId?: string | null;
  clientId?: string | null;
  serviceId?: string | null;
  labSampleId?: string | null;
  reportId?: string | null;
  category: string;
  name: string;
  note?: string;
  url?: string;
}

export async function addDocument(DB: DB, target: DocumentTarget, file: { bytes: Uint8Array; mime: string } | null, now: string, origin: ChangeOrigin) {
  if (!target.quoteId && !target.clientId && !target.serviceId && !target.labSampleId && !target.reportId) throw new Invalid("Indica a qué se adjunta el documento");
  if (target.quoteId && !(await exists(DB, "quotes", [target.quoteId]))) throw new Invalid("La cotización no existe");
  if (!(await exists(DB, "clients", [target.clientId]))) throw new Invalid("El cliente no existe");
  if (!(await exists(DB, "samples", [target.serviceId]))) throw new Invalid("El servicio no existe");
  if (!(await exists(DB, "lab_samples", [target.labSampleId]))) throw new Invalid("La muestra no existe");
  if (!(await exists(DB, "reports", [target.reportId]))) throw new Invalid("El informe no existe");
  const id = crypto.randomUUID();
  const stmts: Stmt[] = [
    DB.prepare(
      `INSERT INTO documents (id, quote_id, client_id, service_id, lab_sample_id, report_id, category, name, mime, size, url, note, by_role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, target.quoteId ?? null, target.clientId ?? null, target.serviceId ?? null, target.labSampleId ?? null, target.reportId ?? null, target.category,
      target.name, file?.mime ?? "", file?.bytes.byteLength ?? 0, target.url ?? "", target.note ?? "", origin.role, now),
    ...db.logStatements(DB, id, [{ field: "documento", old: null, new: target.name }], { ...origin, source: "documento agregado" }, now, "document"),
  ];
  if (file) {
    for (let i = 0, n = 0; i < file.bytes.byteLength; i += CHUNK, n++) {
      stmts.push(DB.prepare("INSERT INTO document_chunks (document_id, n, data) VALUES (?, ?, ?)").bind(id, n, file.bytes.slice(i, i + CHUNK)));
    }
  }
  // Cada parte va en su propio lote: un lote con varios MB podría rebasar el límite de D1.
  await DB.batch(stmts.filter((_, i) => i < 2));
  for (const s of stmts.slice(2)) await s.run();
  await DB.batch([db.bumpVersion(DB)]);
  return id;
}

export async function getDocument(DB: DB, id: string) {
  const r = await DB.prepare("SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL").bind(id).first<Row>();
  return r ? toDocument(r) : null;
}

export async function documentBytes(DB: DB, id: string): Promise<Uint8Array> {
  const parts = await DB.prepare("SELECT data FROM document_chunks WHERE document_id = ? ORDER BY n").bind(id).all<{ data: ArrayBuffer | number[] }>();
  const chunks = parts.results.map((p) => (p.data instanceof ArrayBuffer ? new Uint8Array(p.data) : new Uint8Array(p.data)));
  const out = new Uint8Array(chunks.reduce((t, c) => t + c.byteLength, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

/** Quitar un documento solo lo oculta: el archivo y su registro se conservan. */
export async function removeDocument(DB: DB, id: string, now: string, origin: ChangeOrigin) {
  const doc = await getDocument(DB, id);
  if (!doc) throw new NotFound();
  await DB.batch([
    DB.prepare("UPDATE documents SET deleted_at = ? WHERE id = ?").bind(now, id),
    ...db.logStatements(DB, id, [{ field: "documento", old: doc.name as string, new: null }], { ...origin, source: "documento quitado" }, now, "document"),
    db.bumpVersion(DB),
  ]);
}

// --- Cotización: servicios desde partidas, vínculo por número e historial -----------------------------

/**
 * Crea un servicio por cada partida de la cotización que todavía no tiene uno (misma cotización y
 * mismo número de partida). Copia la prueba, la cantidad, el cliente y el responsable; la etapa
 * inicial depende de si ya llegó la orden de compra.
 */
/** Norma y días hábiles del catálogo de servicios para un servicio nuevo (solo lo que esté capturado). */
function catalogDefaults(r: Row | undefined) {
  const out: { standard?: string; standardVersion?: string; businessDays?: number } = {};
  if (!r) return out;
  if (r.code) out.standard = r.code as string;
  if (r.version) out.standardVersion = r.version as string;
  if (typeof r.business_days === "number") out.businessDays = r.business_days;
  return out;
}

export async function servicesFromItems(DB: DB, quote: db.Quote, only: number[] | undefined, stage: StageKey | undefined, now: string, origin: ChangeOrigin) {
  const existing = await DB.prepare("SELECT item_no FROM samples WHERE quote_id = ?").bind(quote.id).all<Row>();
  const taken = new Set(existing.results.map((r) => String(r.item_no)));
  const bought = Boolean(quote.poReceivedAt) || quote.stage === "oc_recibida";
  // El catálogo de servicios da la norma y los días hábiles típicos de cada ensayo (si se capturaron).
  const cat = await DB.prepare("SELECT c.name, c.business_days, s.code, s.version FROM service_catalog c LEFT JOIN standards s ON s.id = c.standard_id").all<Row>();
  const fromCatalog = new Map(cat.results.map((r) => [model.norm(r.name as string), r]));
  const created: string[] = [];
  for (const [i, item] of quote.items.entries()) {
    const itemNo = String(i + 1);
    if (taken.has(itemNo) || (only && !only.includes(i + 1))) continue;
    const id = await db.createSample(
      DB,
      {
        quoteId: quote.id, quote: quote.number, client: quote.client, salesRep: quote.salesRep, consultant: quote.consultant,
        itemNo, quantity: item.quantity, test: item.test.length <= 60 ? item.test : "", description: item.test,
        poStatus: bought ? "recibida" : "pendiente", adminByMe: true, testByMe: true,
        ...catalogDefaults(fromCatalog.get(model.norm(item.test))),
      },
      stage ?? (bought ? "pendiente_material" : "pendiente_oc"),
      "Creado desde la partida " + itemNo,
      now,
      now,
    );
    await DB.batch(db.logStatements(DB, id, [{ field: "servicio", old: null, new: `Partida ${itemNo}` }], { ...origin, source: "creado desde la cotización" }, now));
    created.push(id);
  }
  return created;
}

/** Vincula a la cotización los servicios que ya tenían su número pero no el vínculo. */
export async function linkServicesByNumber(DB: DB, quote: db.Quote, now: string, origin: ChangeOrigin) {
  if (!model.norm(quote.number)) return 0;
  const rows = await DB.prepare("SELECT id, quote FROM samples WHERE quote_id IS NULL AND quote <> ''").all<Row>();
  const ids = rows.results.filter((r) => model.norm(r.quote as string) === model.norm(quote.number)).map((r) => r.id as string);
  const stmts = ids.flatMap((id) => [
    DB.prepare("UPDATE samples SET quote_id = ?, updated_at = ? WHERE id = ?").bind(quote.id, now, id),
    ...db.logStatements(DB, id, [{ field: "quoteId", old: null, new: quote.id }], { ...origin, source: "vinculado por número de cotización" }, now),
  ]);
  if (stmts.length) await runBatches(DB, [...stmts, db.bumpVersion(DB)]);
  return ids.length;
}

/** Historial de modificaciones de todo lo que cuelga de una cotización. */
export async function quoteChanges(DB: DB, quoteId: string, limit = 500) {
  const [svc, smp, rep, ev, doc, com] = await DB.batch([
    DB.prepare("SELECT id FROM samples WHERE quote_id = ?").bind(quoteId),
    DB.prepare("SELECT DISTINCT ls.id FROM lab_samples ls LEFT JOIN service_samples ss ON ss.sample_id = ls.id LEFT JOIN samples s ON s.id = ss.service_id WHERE ls.quote_id = ?1 OR s.quote_id = ?1").bind(quoteId),
    DB.prepare("SELECT DISTINCT r.id FROM reports r LEFT JOIN report_services rs ON rs.report_id = r.id LEFT JOIN samples s ON s.id = rs.service_id WHERE r.quote_id = ?1 OR s.quote_id = ?1").bind(quoteId),
    DB.prepare("SELECT e.id FROM evaluations e JOIN samples s ON s.id = e.service_id WHERE s.quote_id = ?").bind(quoteId),
    DB.prepare("SELECT d.id FROM documents d LEFT JOIN samples s ON s.id = d.service_id WHERE d.quote_id = ?1 OR s.quote_id = ?1").bind(quoteId),
    DB.prepare("SELECT c.id FROM comments c LEFT JOIN samples s ON s.id = c.service_id WHERE c.quote_id = ?1 OR s.quote_id = ?1").bind(quoteId),
  ]);
  const idsOf = (r: D1Result | undefined) => (r?.results as Row[]).map((x) => x.id as string);
  const pairs: [string, string[]][] = [
    ["quote", [quoteId]], ["sample", idsOf(svc)], ["lab_sample", idsOf(smp)], ["report", idsOf(rep)],
    ["evaluation", idsOf(ev)], ["document", idsOf(doc)], ["comment", idsOf(com)],
  ];
  const out: db.Change[] = [];
  for (const [entity, list] of pairs) {
    for (const chunk of inChunks(list, 90)) {
      const rows = await DB.prepare(`SELECT * FROM change_log WHERE entity = ? AND entity_id IN (${chunk.map(() => "?").join(",")}) ORDER BY id DESC LIMIT ?`)
        .bind(entity, ...chunk, limit).all<Row>();
      out.push(...rows.results.map(db.toChange));
    }
  }
  return out.sort((a, b) => b.id - a.id).slice(0, limit);
}

export type { CommentFields, EvaluationFields, LabSampleFields, ReportFields, SpecimenFields };

/**
 * ¿Lleva acondicionamiento un ensayo nuevo? Sale de lo ya registrado: el catálogo de servicios (0 h = no
 * lleva) o, si no lo dice, el último servicio del mismo ensayo en el que se indicó. '' si no se sabe.
 */
export async function conditioningDefault(DB: DB, test: string | undefined): Promise<"" | "si" | "no"> {
  const name = (test ?? "").trim();
  if (!name) return "";
  const cat = await DB.prepare("SELECT conditioning_hours AS h FROM service_catalog WHERE lower(name) = lower(?) AND conditioning_hours IS NOT NULL LIMIT 1")
    .bind(name).first<{ h: number }>();
  if (cat) return cat.h > 0 ? "si" : "no";
  const last = await DB.prepare("SELECT conditioning AS c FROM samples WHERE lower(test) = lower(?) AND conditioning <> '' ORDER BY updated_at DESC LIMIT 1")
    .bind(name).first<{ c: string }>();
  return last?.c === "si" || last?.c === "no" ? last.c : "";
}
