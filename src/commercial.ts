/**
 * Gestión comercial (Fase 3): fichas de clientes, etapas comerciales de la cotización, órdenes de
 * compra y lo que cada cosa mueve en las demás.
 *
 * Una sola fuente de datos:
 * - El cliente vive en `clients`. Cotizaciones, servicios y muestras guardan su `client_id` y una
 *   copia del nombre (para la tabla, la búsqueda y la exportación); al renombrar el cliente se
 *   actualizan esas copias, y cada cambio queda en el historial.
 * - Las órdenes de compra viven en `purchase_orders`. El número y la llegada que muestra la
 *   cotización (`po_number`, `po_received_at`) son una copia de sus órdenes.
 */
import { COMMERCIAL_STAGES, type CommercialStageKey } from "./catalog";
import * as db from "./db";
import type { ChangeOrigin, Row } from "./db";
import * as records from "./records";
import * as model from "../public/js/model.js";

type DB = D1Database;
type Stmt = D1PreparedStatement;

const groupOf = (stage: string) => COMMERCIAL_STAGES.find((s) => s.key === stage)?.group;

// --- Clientes ---------------------------------------------------------------------------------------

/**
 * Liga con su ficha a las cotizaciones, servicios y muestras que tienen el nombre del cliente escrito
 * pero todavía no la ficha. Si no hay ficha con ese nombre (sin distinguir mayúsculas, acentos ni
 * espacios), la crea con el nombre tal como está escrito más veces.
 */
export async function syncClients(DB: DB, now: string, origin: ChangeOrigin) {
  const [cli, q, s, m] = await DB.batch([
    DB.prepare("SELECT id, name FROM clients"),
    DB.prepare("SELECT id, client FROM quotes WHERE client_id IS NULL AND TRIM(client) <> ''"),
    DB.prepare("SELECT id, client FROM samples WHERE client_id IS NULL AND TRIM(client) <> ''"),
    DB.prepare("SELECT id, client FROM lab_samples WHERE client_id IS NULL AND TRIM(client) <> ''"),
  ]);
  const pending: [string, Row[]][] = [["quotes", q!.results as Row[]], ["samples", s!.results as Row[]], ["lab_samples", m!.results as Row[]]];
  if (!pending.some(([, rows]) => rows.length)) return 0;
  const byName = new Map((cli!.results as Row[]).map((r) => [model.norm(r.name as string), r.id as string]));
  // Nombre más usado de cada cliente nuevo.
  const spellings = new Map<string, Map<string, number>>();
  for (const [, rows] of pending) {
    for (const r of rows) {
      const key = model.norm(r.client as string);
      if (byName.has(key)) continue;
      const m2 = spellings.get(key) ?? new Map<string, number>();
      const name = String(r.client).trim();
      m2.set(name, (m2.get(name) ?? 0) + 1);
      spellings.set(key, m2);
    }
  }
  const stmts: Stmt[] = [];
  for (const [key, m2] of spellings) {
    const name = [...m2.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
    const id = crypto.randomUUID();
    byName.set(key, id);
    stmts.push(
      DB.prepare("INSERT INTO clients (id, name, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, name, "nombre ya capturado", now, now),
      ...db.logStatements(DB, id, [{ field: "name", old: null, new: name }], { ...origin, source: "ficha creada del nombre capturado" }, now, "client"),
    );
  }
  let linked = 0;
  for (const [table, rows] of pending) {
    for (const r of rows) {
      const id = byName.get(model.norm(r.client as string));
      if (!id) continue;
      stmts.push(DB.prepare(`UPDATE ${table} SET client_id = ? WHERE id = ? AND client_id IS NULL`).bind(id, r.id));
      linked++;
    }
  }
  await records.runBatches(DB, [...stmts, db.bumpVersion(DB)]);
  return linked;
}

/** Una vez por base: crea las fichas de los clientes que ya estaban capturados. */
export async function ensureClientBackfill(DB: DB, now: string) {
  const done = await DB.prepare("SELECT value FROM meta WHERE key = 'clients_backfill'").first();
  if (done) return;
  const claim = await DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('clients_backfill', 1)").run();
  if (!claim.meta.changes) return;
  try {
    await syncClients(DB, now, { role: "sistema", source: "fichas de clientes (Fase 3)" });
  } catch (e) {
    await DB.prepare("DELETE FROM meta WHERE key = 'clients_backfill'").run();
    throw e;
  }
}

/**
 * Cliente de una cotización: si se elige la ficha, el nombre se toma de ella; si se escribe otro
 * nombre, se suelta la ficha (syncClients la vuelve a ligar por nombre o crea una nueva).
 */
export async function resolveQuoteClient<T extends { client?: string; clientId?: string | null; contactId?: string | null }>(DB: DB, fields: T, current?: db.Quote): Promise<T> {
  const f = { ...fields };
  if (f.clientId) {
    const c = await DB.prepare("SELECT name FROM clients WHERE id = ?").bind(f.clientId).first<{ name: string }>();
    if (!c) throw new records.Invalid("El cliente no existe");
    f.client = c.name;
  } else if (f.client !== undefined && current && model.norm(f.client) !== model.norm(current.client) && f.clientId === undefined) {
    f.clientId = null;
  }
  if (f.contactId) {
    const c = await DB.prepare("SELECT client_id FROM contacts WHERE id = ?").bind(f.contactId).first<{ client_id: string }>();
    if (!c) throw new records.Invalid("El contacto no existe");
    const clientId = f.clientId !== undefined ? f.clientId : current?.clientId;
    if (clientId && c.client_id !== clientId) throw new records.Invalid("El contacto es de otro cliente");
  }
  return f;
}

/** Al renombrar un cliente, la copia del nombre en sus cotizaciones, servicios y muestras. */
export async function renameClient(DB: DB, clientId: string, name: string, now: string, origin: ChangeOrigin) {
  const stmts: Stmt[] = [];
  for (const [table, entity] of [["quotes", "quote"], ["samples", "sample"], ["lab_samples", "lab_sample"]] as const) {
    const rows = await DB.prepare(`SELECT id, client FROM ${table} WHERE client_id = ? AND client <> ?`).bind(clientId, name).all<Row>();
    for (const r of rows.results) {
      stmts.push(
        DB.prepare(`UPDATE ${table} SET client = ?, updated_at = ? WHERE id = ?`).bind(name, now, r.id),
        ...db.logStatements(DB, r.id as string, [{ field: "client", old: r.client as string, new: name }], { ...origin, source: "nombre del cliente" }, now, entity),
      );
    }
  }
  await records.runBatches(DB, stmts);
}

/** Un cliente solo se quita si nada depende de él (nunca se pierde su historial). */
export async function assertClientUnused(DB: DB, clientId: string) {
  const row = await DB.prepare(
    `SELECT (SELECT COUNT(*) FROM quotes WHERE client_id = ?1) + (SELECT COUNT(*) FROM samples WHERE client_id = ?1)
      + (SELECT COUNT(*) FROM contacts WHERE client_id = ?1) + (SELECT COUNT(*) FROM purchase_orders WHERE client_id = ?1)
      + (SELECT COUNT(*) FROM billing WHERE client_id = ?1) + (SELECT COUNT(*) FROM comments WHERE client_id = ?1) AS n`,
  ).bind(clientId).first<{ n: number }>();
  if ((row?.n ?? 0) > 0) throw new records.Invalid("El cliente tiene cotizaciones, servicios, contactos u otros registros; no se puede quitar");
}

// --- Etapas comerciales -----------------------------------------------------------------------------

/**
 * Cambia la etapa comercial. Si la cotización pasa a aceptada (Aceptada, Pendiente de OC u OC recibida)
 * desde una etapa que no lo era, crea en el Control maestro los servicios de sus partidas que todavía
 * no tienen uno.
 */
export async function moveQuote(DB: DB, quote: db.Quote, stage: CommercialStageKey, note: string, at: string, now: string, origin: ChangeOrigin) {
  await db.changeQuoteStage(DB, quote.id, stage, note, at, now);
  const created: string[] = [];
  if (groupOf(stage) === "ganada" && groupOf(quote.stage) !== "ganada" && quote.items.length) {
    const updated = (await db.getQuote(DB, quote.id))!;
    created.push(...(await records.servicesFromItems(DB, updated, undefined, undefined, now, { ...origin, source: "cotización aceptada" })));
    if (created.length) await syncClients(DB, now, origin);
  }
  return created;
}

// --- Órdenes de compra ------------------------------------------------------------------------------

/** Copia en la cotización el número y la llegada de sus órdenes de compra (las canceladas no cuentan). */
export async function syncQuotePo(DB: DB, quoteId: string, now: string, origin: ChangeOrigin) {
  const [q, pos] = await DB.batch([
    DB.prepare("SELECT po_number, po_received_at FROM quotes WHERE id = ?").bind(quoteId),
    DB.prepare("SELECT number, received_at FROM purchase_orders WHERE quote_id = ? AND status <> 'cancelada' ORDER BY received_at, created_at").bind(quoteId),
  ]);
  const cur = (q!.results as Row[])[0];
  if (!cur) return;
  const list = pos!.results as Row[];
  if (!list.length) return; // sin órdenes registradas se deja lo que se haya escrito a mano
  const number = [...new Set(list.map((r) => String(r.number ?? "").trim()).filter(Boolean))].join(", ");
  const received = list.map((r) => r.received_at as string | null).filter(Boolean).sort()[0] ?? null;
  const set = { poNumber: number, poReceivedAt: received };
  const diffs = db.diffFields({ poNumber: cur.po_number, poReceivedAt: cur.po_received_at }, set);
  if (!diffs.length) return;
  await DB.batch([
    DB.prepare("UPDATE quotes SET po_number = ?, po_received_at = ?, updated_at = ? WHERE id = ?").bind(number, received, now, quoteId),
    ...db.logStatements(DB, quoteId, diffs, { ...origin, source: "órdenes de compra" }, now, "quote"),
  ]);
}

/**
 * Llegó una orden de compra de la cotización: la cotización pasa a "Orden de compra recibida" (si no
 * estaba cerrada) y sus servicios que esperaban la OC la marcan como recibida y pasan a "Pendiente de
 * material". Una regla en "bloquear" deja el servicio donde estaba.
 */
export async function onPurchaseOrderReceived(DB: DB, quoteId: string, number: string, at: string, now: string, origin: ChangeOrigin) {
  const quote = await db.getQuote(DB, quoteId);
  if (!quote) return;
  const note = `Orden de compra ${number || "sin número"} registrada`;
  if (quote.stage !== "oc_recibida" && groupOf(quote.stage) !== "cerrada") {
    // La fecha del cambio: la de llegada de la orden, sin ser futura ni anterior al último cambio.
    const when = [[at, now].sort()[0]!, quote.statusSince ?? ""].sort()[1]!;
    await moveQuote(DB, quote, "oc_recibida", note, when, now, { ...origin, source: "orden de compra" });
  }
  const rows = await DB.prepare("SELECT * FROM samples WHERE quote_id = ?").bind(quoteId).all<Row>();
  for (const r of rows.results) {
    let s = db.sampleFromRow(r);
    if (s.poStatus === "" || s.poStatus === "pendiente") {
      await records.updateService(DB, s, { poStatus: "recibida" }, now, { ...origin, source: "orden de compra" });
      s = { ...s, poStatus: "recibida" };
    }
    if (s.stage === "pendiente_oc") {
      const full = (await db.getSample(DB, s.id))!;
      try {
        await records.moveService(DB, full, "pendiente_material", note, now, now, { ...origin, source: "orden de compra" });
      } catch (e) {
        if (!(e instanceof records.RuleError)) throw e;
      }
    }
  }
}
