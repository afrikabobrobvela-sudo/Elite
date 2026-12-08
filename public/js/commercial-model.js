// Reglas de la gestión comercial (Fase 3), sin pantalla: fechas de cada cotización, clasificación de
// clientes e indicadores comerciales. Las usan la página, el modo demo y las pruebas.
//
// Criterios (también están en docs/fase-3.md y en la vista de Indicadores):
// - Fecha de solicitud: la capturada, o la entrada a "Solicitud recibida".
// - Fecha de elaboración: la primera entrada a una etapa posterior a "Solicitud recibida".
// - Fecha de envío: la capturada, o la primera entrada a Enviada, Pendiente de seguimiento o En negociación.
// - Fecha de aceptación: la capturada, o la primera entrada a Aceptada, Pendiente de OC u OC recibida.
// - Fecha de decisión del cliente: la primera entrada a una etapa ganada o cerrada sin venta.

const DAY = 864e5;
const SENT = ["enviada", "seguimiento", "negociacion"];
const AWAITING = ["enviada", "seguimiento", "negociacion"];

export const stageInfo = (cat, key) => cat.commercialStages.find((s) => s.key === key);
export const groupOf = (cat, key) => stageInfo(cat, key)?.group;

const firstEvent = (q, test) => (q.history ?? []).find((h) => h.at && test(h.stage ?? h.status)) ?? null;
const first = (q, test) => firstEvent(q, test)?.at ?? null;

/** Fechas clave de una cotización (ISO o null). */
export function quoteDates(cat, q) {
  const won = (k) => groupOf(cat, k) === "ganada";
  const closed = (k) => groupOf(cat, k) === "cerrada";
  const decision = firstEvent(q, (k) => won(k) || closed(k));
  return {
    requested: q.requestedAt ?? first(q, (k) => k === "solicitud"),
    elaborated: first(q, (k) => k !== "solicitud"),
    sent: q.sentAt ?? first(q, (k) => SENT.includes(k)),
    accepted: q.acceptedAt ?? first(q, won),
    decided: decision?.at ?? null,
    decidedWon: Boolean(decision) && won(decision.stage ?? decision.status),
    rejected: first(q, (k) => k === "rechazada"),
    closedWithoutSale: closed(q.stage) ? first(q, closed) : null,
  };
}

/** Importe total, aceptado y el que cuenta para ventas (aceptado o, si falta, el cotizado). */
export const quoteTotal = (q) => (q.amount ?? null);
export const acceptedAmount = (q) => q.amountAccepted ?? q.amount ?? null;

/** La vigencia ya pasó y la cotización sigue esperando al cliente. */
export const isExpired = (cat, q, now = new Date()) =>
  Boolean(q.validUntil) && groupOf(cat, q.stage) === "abierta" && q.validUntil < now.toISOString().slice(0, 10);

/** Último contacto: comunicación registrada, cambio de etapa o seguimiento con el cronómetro. */
export function lastContactOf(q, comments = [], activities = []) {
  const times = [
    ...(q.history ?? []).map((h) => h.at),
    ...comments.filter((c) => c.quoteId === q.id && c.kind !== "comentario").map((c) => c.at),
    ...activities.filter((a) => a.quoteId === q.id && a.type === "seguimiento").map((a) => a.endedAt || a.startedAt),
  ].filter(Boolean);
  return times.sort().at(-1) ?? null;
}

const inRange = (iso, range) => Boolean(iso) && iso.slice(0, 10) >= range.from && iso.slice(0, 10) < range.to;
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;
const avg = (xs) => (xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : null);
const sum = (xs) => xs.reduce((t, x) => t + (x ?? 0), 0);
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
const quarter = (iso) => `${iso.slice(0, 4)}-T${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;

/**
 * Indicadores de un periodo [from, to) (AAAA-MM-DD). Los conteos no dependen de la moneda; los
 * importes solo suman lo de `currency` ("" = cotizaciones sin moneda capturada).
 */
export function commercialIndicators(cat, data, range, currency, now = new Date()) {
  const quotes = data.quotes ?? [];
  const pos = (data.purchaseOrders ?? []).filter((p) => p.status !== "cancelada");
  const billing = data.billing ?? [];
  const dated = quotes.map((q) => ({ q, d: quoteDates(cat, q) }));
  const sameCur = (x) => (x.currency ?? "") === currency;
  const won = (k) => groupOf(cat, k) === "ganada";

  const elaborated = dated.filter(({ d }) => inRange(d.elaborated, range));
  const sent = dated.filter(({ d }) => inRange(d.sent, range));
  const accepted = dated.filter(({ d }) => inRange(d.accepted, range));
  const rejected = dated.filter(({ d }) => inRange(d.rejected, range));
  const decided = dated.filter(({ d }) => inRange(d.decided, range));
  const pending = quotes.filter((q) => AWAITING.includes(q.stage));
  const withPo = (q) => q.stage === "oc_recibida" || (q.history ?? []).some((h) => h.stage === "oc_recibida") || pos.some((p) => p.quoteId === q.id);

  const poInRange = pos.filter((p) => inRange(p.receivedAt ?? p.createdAt, range));
  const poAmount = (p) => p.amount ?? acceptedAmount(quotes.find((q) => q.id === p.quoteId) ?? {});
  const bill = (kind) => billing.filter((b) => b.kind === kind && inRange(b.at, range) && sameCur(b));

  // Ventas: importe aceptado de las cotizaciones aceptadas en el periodo, en la moneda elegida.
  const sales = accepted.filter(({ q }) => sameCur(q) && acceptedAmount(q) !== null);
  const by = (keyOf) => {
    const m = new Map();
    for (const { q, d } of sales) add(m, keyOf(q, d), acceptedAmount(q));
    return [...m.entries()].map(([key, amount]) => ({ key, amount })).sort((a, b) => b.amount - a.amount);
  };
  const byService = new Map();
  for (const { q } of sales) {
    const items = q.items ?? [];
    const priced = items.filter((i) => i.unitPrice !== null && i.unitPrice !== undefined);
    const listTotal = priced.reduce((t, i) => t + i.unitPrice * i.quantity, 0);
    const amount = acceptedAmount(q);
    if (priced.length && priced.length === items.length && listTotal > 0) {
      // Todas las partidas tienen precio: el importe aceptado (con impuestos y descuentos) se reparte en proporción.
      for (const i of priced) add(byService, i.test, (amount * i.unitPrice * i.quantity) / listTotal);
      continue;
    }
    let rest = amount;
    for (const i of priced) {
      add(byService, i.test, i.unitPrice * i.quantity);
      rest -= i.unitPrice * i.quantity;
    }
    if (rest > 0.005) add(byService, "Sin desglose por partida", rest);
  }

  return {
    counts: {
      elaboradas: elaborated.length,
      enviadas: sent.length,
      aceptadas: accepted.length,
      rechazadas: rejected.length,
      canceladas: decided.filter(({ q }) => q.stage === "cancelada").length,
      vencidas: decided.filter(({ q }) => q.stage === "vencida").length + quotes.filter((q) => isExpired(cat, q, now)).length,
      pendientes: pending.length,
      conOc: accepted.filter(({ q }) => withPo(q)).length,
    },
    // Aceptadas entre las que el cliente decidió en el periodo (aceptadas + cerradas sin venta).
    acceptanceRate: decided.length ? decided.filter(({ d }) => d.decidedWon).length / decided.length : null,
    // De las aceptadas en el periodo, cuántas ya tienen orden de compra.
    poConversionRate: accepted.length ? accepted.filter(({ q }) => withPo(q)).length / accepted.length : null,
    amounts: {
      quoted: sum(elaborated.filter(({ q }) => sameCur(q)).map(({ q }) => quoteTotal(q))),
      accepted: sum(sales.map(({ q }) => acceptedAmount(q))),
      withPo: sum(poInRange.filter((p) => sameCur(p)).map(poAmount)),
      pending: sum(pending.filter(sameCur).map(quoteTotal)),
      invoiced: sum(bill("factura").map((b) => b.amount)),
      paid: sum(bill("pago").map((b) => b.amount)),
    },
    missing: {
      quotesWithoutAmount: elaborated.filter(({ q }) => quoteTotal(q) === null).length,
      posWithoutAmount: poInRange.filter((p) => p.amount === null || p.amount === undefined).length,
    },
    avgElaborationDays: avg(sent.filter(({ d }) => d.requested || d.elaborated).map(({ d }) => days(d.requested ?? d.elaborated, d.sent)).filter((x) => x >= 0)),
    avgResponseDays: avg(decided.filter(({ d }) => d.sent).map(({ d }) => days(d.sent, d.decided)).filter((x) => x >= 0)),
    sales: {
      byClient: by((q) => q.client || "Sin cliente"),
      byConsultant: by((q) => q.consultant || q.salesRep || "Sin consultor"),
      byMonth: by((_, d) => d.accepted.slice(0, 7)).sort((a, b) => a.key.localeCompare(b.key)),
      byQuarter: by((_, d) => quarter(d.accepted)).sort((a, b) => a.key.localeCompare(b.key)),
      byYear: by((_, d) => d.accepted.slice(0, 4)).sort((a, b) => a.key.localeCompare(b.key)),
      byService: [...byService.entries()].map(([key, amount]) => ({ key, amount })).sort((a, b) => b.amount - a.amount),
    },
  };
}

/** Días para considerar a un cliente nuevo o inactivo. */
export const NEW_CLIENT_DAYS = 90;
export const INACTIVE_CLIENT_DAYS = 180;

/**
 * Clasificación de cada cliente (por clientId):
 * - Nuevo: su primera actividad (cotización, servicio o comunicación) fue hace 90 días o menos.
 * - Recurrente: tiene 2 o más cotizaciones aceptadas.
 * - Inactivo: su última actividad fue hace más de 180 días.
 * - Con oportunidad: tiene cotizaciones abiertas (de la solicitud a la negociación).
 */
export function clientSegments(cat, data, now = new Date()) {
  const out = new Map();
  const get = (id) => {
    if (!out.has(id)) out.set(id, { times: [], quotes: 0, won: 0, open: 0 });
    return out.get(id);
  };
  const quoteClient = new Map();
  for (const q of data.quotes ?? []) {
    if (!q.clientId) continue;
    quoteClient.set(q.id, q.clientId);
    const c = get(q.clientId);
    c.quotes++;
    if (groupOf(cat, q.stage) === "ganada") c.won++;
    if (groupOf(cat, q.stage) === "abierta") c.open++;
    c.times.push(...(q.history ?? []).map((h) => h.at), q.createdAt);
  }
  for (const s of data.samples ?? []) if (s.clientId) get(s.clientId).times.push(s.createdAt, s.stageSince);
  for (const k of data.comments ?? []) {
    const id = k.clientId ?? quoteClient.get(k.quoteId);
    if (id) get(id).times.push(k.at);
  }
  const t = now.getTime();
  for (const [id, c] of out) {
    const times = c.times.filter(Boolean).sort();
    const firstSeen = times[0] ?? null;
    const lastActivity = times.at(-1) ?? null;
    out.set(id, {
      firstSeen, lastActivity, quotes: c.quotes, won: c.won, open: c.open,
      isNew: Boolean(firstSeen) && t - Date.parse(firstSeen) <= NEW_CLIENT_DAYS * DAY,
      recurring: c.won >= 2,
      inactive: !lastActivity || t - Date.parse(lastActivity) > INACTIVE_CLIENT_DAYS * DAY,
      opportunity: c.open > 0,
    });
  }
  return out;
}

/** Periodos para los indicadores: mes, trimestre o año que contiene `date`. */
export function periodRange(kind, date = new Date()) {
  const y = date.getFullYear();
  const m = date.getMonth();
  const iso = (yy, mm) => new Date(Date.UTC(yy, mm, 1)).toISOString().slice(0, 10);
  if (kind === "mes") return { from: iso(y, m), to: iso(y, m + 1) };
  if (kind === "trimestre") {
    const q0 = Math.floor(m / 3) * 3;
    return { from: iso(y, q0), to: iso(y, q0 + 3) };
  }
  return { from: iso(y, 0), to: iso(y + 1, 0) };
}
