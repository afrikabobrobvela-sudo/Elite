// Modo demo: datos ficticios generados en el navegador. No toca la base de datos real;
// los cambios viven en memoria y se pierden al salir o recargar.
import { addBusinessDays, isBusinessDay, isoDay } from "/business-days.js";
import { linkedCaches, norm, ruleViolations, splitCodes, stageInfo, stageSideEffects } from "./model.js";

const CLIENTS = [
  "Polímeros Ficticios", "Autopartes Demo", "Empaques Ejemplo", "Moldeados de Prueba",
  "Textiles Imaginarios", "Hules Modelo", "Interiores Simulados", "Compuestos Ficticios",
];
const SELLERS = ["Ana (demo)", "Luis (demo)", "Sofía (demo)"];
const OTHER_CONSULTANTS = ["Consultor B", "Consultor C"];
const STANDARDS = { "Flamabilidad Horizontal": "FMVSS 302", FTIR: "ASTM E1252", "Color y Brillo": "ASTM D523", VICAT: "ISO 306", PV1200: "PV 1200", Fogging: "DIN 75201", Olor: "VDA 270", Densidad: "ASTM D792" };

/** Generador pseudoaleatorio con semilla: los mismos datos en cada visita. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let db = null;
let version = 0;
let role = "editor";
let seq = 0;
const newId = () => `demo-${++seq}`;
let evSeq = 0;
const ev = (e) => ({ id: ++evSeq, ...e });

/** Avanza n días hábiles y fija una hora del día (9 a 17 h). */
function stepBusiness(d, n, r) {
  const out = new Date(addBusinessDays(isoDay(d), n) + "T00:00");
  out.setHours(9 + Math.floor(r() * 8), Math.floor(r() * 4) * 15);
  return out;
}

const statusOf = (catalog, stage) => catalog.commercialStages.find((s) => s.key === stage)?.status ?? stage;

/** Precios de lista ficticios por prueba (MXN, sin IVA). */
const PRICES = {
  "Flamabilidad Horizontal": 1800, FTIR: 2200, "Color y Brillo": 900, VICAT: 1600, "Prueba de Flexión": 1400, "Prueba de Tensión": 1500,
  "Prueba de Impacto": 1300, "Caída de Bola": 1100, PV1200: 4500, Densidad: 800, Cenizas: 950, Formaldehídos: 3200, Olor: 2600, Fogging: 3800,
};

/** Campos comerciales de una cotización con su valor vacío, como los guarda el servidor. */
const QUOTE_DEFAULTS = {
  number: "", client: "", salesRep: "", tests: "", items: [], notes: "", poReceivedAt: null, contact: "", consultant: "", amount: null,
  amountAccepted: null, currency: "", poNumber: "", acceptedAt: null, nextAction: "", clientId: null, contactId: null, contactEmail: "",
  requestedAt: null, sentAt: null, validUntil: null, subtotal: null, discount: null, probability: null, nextFollowUpOn: null,
  clientResponse: "", rejectReason: "",
};

function generate(catalog, now) {
  const r = rng(20261005);
  const r2 = rng(20261208); // decisiones comerciales (Fase 3), aparte para no cambiar el resto de los datos
  const tests = catalog.tests;
  const pick = (list) => list[Math.floor(r() * list.length)];
  const nowMs = now.getTime();
  const quotes = [];
  const samples = [];
  const start = new Date(now);
  start.setDate(start.getDate() - 45);

  // Cotizaciones: una o dos por día hábil, cada una con su recorrido hasta hoy.
  let n = 640;
  for (const d = new Date(start); d < now; d.setDate(d.getDate() + 1)) {
    if (!isBusinessDay(d)) continue;
    const perDay = r() < 0.35 ? 2 : r() < 0.8 ? 1 : 0;
    for (let k = 0; k < perDay; k++) {
      const created = new Date(d);
      created.setHours(9 + Math.floor(r() * 7), Math.floor(r() * 4) * 15);
      if (created.getTime() > nowMs) continue;
      const qTests = [pick(tests), ...(r() < 0.3 ? [pick(tests)] : [])].filter((t, i, a) => a.indexOf(t) === i);
      const q = {
        id: newId(), number: `D26.${n++}`, client: pick(CLIENTS), salesRep: pick(SELLERS),
        tests: "", items: qTests.map((test) => ({ test, quantity: 1 + Math.floor(r() * 6) })), notes: "", history: [],
      };
      const path = [[r2() < 0.25 ? "solicitud" : "elaboracion", created]];
      if (path[0][0] === "solicitud") path.push(["elaboracion", new Date(created.getTime() + (2 + Math.floor(r2() * 20)) * 36e5)]);
      let t = stepBusiness(created, r() < 0.6 ? 0 : 1, r);
      if (t <= path.at(-1)[1]) t = new Date(path.at(-1)[1].getTime() + 2 * 36e5);
      path.push(["enviada", t]);
      if (r() < 0.6) path.push(["seguimiento", (t = stepBusiness(t, 2 + Math.floor(r() * 3), r))]);
      if (r2() < 0.25) path.push(["negociacion", (t = stepBusiness(t, 1 + Math.floor(r2() * 2), r2))]);
      const fate = r();
      if (fate < 0.65) {
        if (r2() < 0.35) path.push([r2() < 0.5 ? "aceptada" : "pendiente_oc", (t = stepBusiness(t, 1, r2))]);
        path.push(["oc_recibida", (t = stepBusiness(t, 1 + Math.floor(r() * 3), r))]);
      } else if (fate < 0.8) path.push([r2() < 0.75 ? "rechazada" : "cancelada", (t = stepBusiness(t, 3 + Math.floor(r() * 4), r))]);
      const done = path.filter(([, at]) => at.getTime() <= nowMs);
      q.history = done.map(([stage, at]) => ev({ status: statusOf(catalog, stage), stage, at: at.toISOString(), note: "" }));
      const last = q.history[q.history.length - 1];
      const bought = q.history.find((h) => h.stage === "oc_recibida");
      const first = (keys) => q.history.find((h) => keys.includes(h.stage))?.at ?? null;
      // Importes ficticios: precio de lista por prueba × cantidad, IVA incluido.
      q.items = q.items.map((it) => ({ ...it, unitPrice: PRICES[it.test] ?? 1500 }));
      const total = Math.round(q.items.reduce((a, it) => a + it.unitPrice * it.quantity, 0) * 1.16 * 100) / 100;
      const won = ["aceptada", "pendiente_oc", "oc_recibida"].includes(last.stage);
      Object.assign(q, {
        ...QUOTE_DEFAULTS, ...q,
        stage: last.stage, status: last.status, statusSince: last.at, poReceivedAt: bought?.at ?? null, createdAt: q.history[0].at, updatedAt: last.at,
        requestedAt: first(["solicitud"]), sentAt: first(["enviada", "seguimiento", "negociacion"]), acceptedAt: first(["aceptada", "pendiente_oc", "oc_recibida"]),
        validUntil: isoDay(new Date(Date.parse(q.history[0].at) + 30 * 864e5)), amount: total, subtotal: Math.round((total / 1.16) * 100) / 100,
        discount: null, amountAccepted: won ? (r2() < 0.2 ? Math.round(total * 0.9 * 100) / 100 : total) : null, currency: "MXN",
        probability: ["solicitud", "elaboracion", "enviada", "seguimiento", "negociacion"].includes(last.stage) ? 30 + 10 * Math.floor(r2() * 6) : null,
        rejectReason: last.stage === "rechazada" ? pick3(r2, ["Precio (dato ficticio)", "Tiempo de entrega (dato ficticio)", "Eligió otro laboratorio (dato ficticio)"]) : "",
        poNumber: bought ? `OC-D${q.number.slice(4)}` : "",
      });
      quotes.push(q);
      if (q.stage === "oc_recibida") q.items.forEach((it, i) => samples.push(makeSample(r, it.test, q, new Date(last.at), nowMs, true, i + 1, it.quantity)));
    }
  }
  // Muestras que llegan de otros vendedores: lo administrativo no es de Rodrigo.
  for (let k = 0; k < 8; k++) {
    const since = new Date(start.getTime() + r() * (nowMs - start.getTime()));
    samples.push(makeSample(r, pick(tests), null, since, nowMs, false));
  }
  samples.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  samples.forEach((s, i) => (s.code = `MD.${String(100 + i)}`));
  // A veces una misma muestra se usa en dos partidas, y un informe cubre las dos.
  const byQuote = new Map();
  for (const s of samples) if (s.quoteId) byQuote.set(s.quoteId, [...(byQuote.get(s.quoteId) ?? []), s]);
  for (const list of byQuote.values()) {
    if (list.length < 2 || r() < 0.5) continue;
    list[1].code = list[0].code;
    if (list[0].reportNo && list[1].reportNo && r() < 0.6) list[1].reportNo = list[0].reportNo;
  }
  const extras = makeExtras(r, catalog, quotes, samples);
  for (const s of samples) delete s.at;
  const commercial = makeCommercial(r2, quotes, samples, extras, nowMs);
  return { quotes, samples, activities: makeActivities(r, quotes, samples, start, now), ...extras, ...commercial };
}

/** Fichas de clientes con contactos, órdenes de compra, facturas y pagos (todo ficticio). */
function makeCommercial(r, quotes, samples, extras, nowMs) {
  const clients = CLIENTS.map((name, i) => ({
    ...CLIENT_DEFAULTS, id: newId(), name: name + " S.A. de C.V.", tradeName: name, industry: pick3(r, ["Automotriz", "Empaque", "Textil", "Plásticos"]),
    email: `compras${i + 1}@example.com`, source: "Demo", createdAt: new Date(nowMs - 90 * 864e5).toISOString(), updatedAt: new Date(nowMs - 90 * 864e5).toISOString(),
  }));
  const byName = new Map(CLIENTS.map((n, i) => [n, clients[i]]));
  const contacts = clients.flatMap((c, i) => Array.from({ length: 1 + Math.floor(r() * 2) }, (_, k) => ({
    id: newId(), clientId: c.id, name: `${pick3(r, ["Laura", "Jorge", "Mónica", "Ricardo", "Paola"])} (demo ${i + 1}.${k + 1})`, role: pick3(r, ["Compras", "Calidad", "Ingeniería"]),
    email: `contacto${i + 1}${k + 1}@example.com`, phone: "", notes: "", createdAt: c.createdAt, updatedAt: c.createdAt,
  })));
  for (const x of [...quotes, ...samples, ...extras.labSamples]) {
    const c = byName.get(x.client);
    if (c) { x.client = c.name; x.clientId = c.id; }
  }
  for (const q of quotes) {
    const k = contacts.find((x) => x.clientId === q.clientId);
    if (k) Object.assign(q, { contactId: k.id, contact: k.name, contactEmail: k.email });
    if (["enviada", "seguimiento", "negociacion"].includes(q.stage) && r() < 0.4) q.nextFollowUpOn = isoDay(new Date(nowMs + (Math.floor(r() * 6) - 2) * 864e5));
  }
  const purchaseOrders = [];
  const billing = [];
  for (const q of quotes.filter((x) => x.stage === "oc_recibida")) {
    const p = { id: newId(), number: q.poNumber, quoteId: q.id, clientId: q.clientId, receivedAt: q.poReceivedAt, amount: q.amountAccepted, currency: "MXN", status: "recibida", notes: "", source: "Demo", createdAt: q.poReceivedAt, updatedAt: q.poReceivedAt };
    purchaseOrders.push(p);
    const age = (nowMs - Date.parse(p.receivedAt)) / 864e5;
    if (age > 7 && r() < 0.7) {
      const at = new Date(Date.parse(p.receivedAt) + 5 * 864e5).toISOString();
      billing.push({ id: newId(), kind: "factura", quoteId: q.id, purchaseOrderId: p.id, clientId: q.clientId, number: `FD-${billing.length + 100}`, amount: p.amount, currency: "MXN", at, notes: "", createdAt: at, updatedAt: at });
      p.status = "facturada";
      if (age > 20 && r() < 0.6) {
        const paid = new Date(Date.parse(at) + 12 * 864e5).toISOString();
        billing.push({ id: newId(), kind: "pago", quoteId: q.id, purchaseOrderId: p.id, clientId: q.clientId, number: `Transferencia ${billing.length + 1}`, amount: p.amount, currency: "MXN", at: paid, notes: "", createdAt: paid, updatedAt: paid });
        p.status = "pagada";
      }
    }
  }
  for (const q of quotes.filter((x) => ["seguimiento", "negociacion"].includes(x.stage))) {
    if (r() < 0.5) extras.comments.push({ id: newId(), quoteId: q.id, clientId: q.clientId, serviceId: null, kind: "llamada", text: "Llamada de seguimiento: el cliente revisa la propuesta (dato ficticio).", at: q.statusSince, byRole: "editor", createdAt: q.statusSince });
  }
  return { clients, contacts, purchaseOrders, billing };
}

/** Muestras físicas, informes, evaluaciones y comentarios a partir de los servicios generados. */
function makeExtras(r, catalog, quotes, samples) {
  const labSamples = [];
  const reports = [];
  const evaluations = [];
  const comments = [];
  const byCode = new Map();
  const byNumber = new Map();
  const LOCATIONS = ["Anaquel A-1", "Anaquel A-2", "Cámara de acondicionamiento", "Anaquel B-1", ""];
  for (const s of samples) {
    let m = byCode.get(s.code);
    if (!m) {
      const done = Boolean(s.at("entregado"));
      m = {
        ...LAB_DEFAULTS, id: newId(), code: s.code, receipt: s.receipt, quoteId: s.quoteId, quote: s.quote, client: s.client,
        material: pick3(r, ["PP con talco (demo)", "ABS (demo)", "Tela poliéster (demo)", "PVC (demo)"]), pieces: s.pieces,
        machining: s.machining, prepStatus: s.at("probetas") ? "lista" : s.at("maquinado") ? "en_preparacion" : "recibida",
        location: done ? "" : pick3(r, LOCATIONS), disposition: done ? pick3(r, ["resguardo", "devolucion", "scrap"]) : "",
        source: "Demo", serviceIds: [], createdAt: s.createdAt, updatedAt: s.updatedAt,
      };
      byCode.set(s.code, m);
      labSamples.push(m);
    }
    m.serviceIds.push(s.id);
    if (s.reportNo) {
      let rep = byNumber.get(s.reportNo);
      if (!rep) {
        rep = {
          ...REPORT_DEFAULTS, id: newId(), number: s.reportNo, quoteId: s.quoteId, status: s.reportStatus, author: s.consultant,
          reviewer: s.at("revision") ? "Revisor (demo)" : "", sentAt: s.reportSentAt, issuedAt: s.at("autorizacion"), source: "Demo",
          serviceIds: [], sampleIds: [], createdAt: s.at("reporte") ?? s.createdAt, updatedAt: s.updatedAt,
          revisions: [["reporte", "elaborando"], ["revision", "revision"], ["autorizacion", "autorizacion"], ["entregado", "enviado"]]
            .filter(([st]) => s.at(st)).map(([st, status]) => ({ id: ++evSeq, status, note: "", byRole: "editor", at: s.at(st) })),
        };
        byNumber.set(s.reportNo, rep);
        reports.push(rep);
      }
      rep.serviceIds.push(s.id);
      if (!rep.sampleIds.includes(m.id)) rep.sampleIds.push(m.id);
    }
    if (s.at("acondicionando")) {
      evaluations.push({
        ...EVAL_DEFAULTS, id: newId(), serviceId: s.id, labSampleId: m.id, test: s.test, responsible: s.consultant,
        conditioningStart: s.at("acondicionando"), conditioningEnd: s.at("prueba"), testStart: s.at("prueba"), testEnd: s.at("reporte"),
        status: s.at("reporte") ? "terminada" : s.at("prueba") ? "en_prueba" : "acondicionando",
        createdAt: s.at("acondicionando"), updatedAt: s.updatedAt,
      });
    }
  }
  for (const q of quotes) {
    if (q.status !== "comprada" || r() > 0.35) continue;
    comments.push({ id: newId(), quoteId: q.id, serviceId: null, kind: "comunicacion", text: "El cliente confirmó por correo el envío del material (dato ficticio).", at: q.statusSince, byRole: "editor", createdAt: q.statusSince });
  }
  // Las copias del servicio salen de sus vínculos, igual que en el servidor.
  for (const s of samples) Object.assign(s, linkedCaches(catalog, labSamples.filter((m) => m.serviceIds.includes(s.id)), reports.filter((x) => x.serviceIds.includes(s.id))));
  return { labSamples, specimens: [], evaluations, reports, comments, documents: [], settings: { rules: {}, weights: {} } };
}

const CLIENT_DEFAULTS = { name: "", tradeName: "", taxId: "", phone: "", email: "", address: "", industry: "", nextActivity: "", nextActivityOn: null, notes: "", source: "" };
const CONTACT_DEFAULTS = { clientId: null, name: "", role: "", email: "", phone: "", notes: "" };
const PO_DEFAULTS = { number: "", quoteId: null, clientId: null, receivedAt: null, amount: null, currency: "", status: "recibida", notes: "", source: "" };
const BILLING_DEFAULTS = { kind: "factura", quoteId: null, purchaseOrderId: null, clientId: null, number: "", amount: null, currency: "", at: null, notes: "" };

const LAB_DEFAULTS = {
  code: "", receipt: "", quoteId: null, quote: "", client: "", partNumber: "", material: "", description: "", pieces: "", specimenSize: "",
  machining: "", prepStatus: "", location: "", disposition: "", retentionUntil: null, disposedAt: null, notes: "", source: "",
};
const REPORT_DEFAULTS = { number: "", quoteId: null, kind: "resultados", status: "", author: "", reviewer: "", authorizer: "", issuedAt: null, sentAt: null, notes: "", source: "" };
const EVAL_DEFAULTS = {
  serviceId: null, labSampleId: null, test: "", responsible: "", equipment: "", conditioningStart: null, conditioningEnd: null,
  testStart: null, testEnd: null, status: "pendiente", observations: "",
};
const SPEC_DEFAULTS = { labSampleId: null, serviceId: null, label: "", quantity: null, dimensions: "", status: "", notes: "" };
const EQUIP_DEFAULTS = {
  code: "", name: "", kind: "", capacity: null, location: "", responsible: "", status: "operativo", calibratedOn: null, nextCalibrationOn: null,
  maintainedOn: null, nextMaintenanceOn: null, notes: "",
};
const SCHED_DEFAULTS = {
  kind: "otra", title: "", serviceId: null, quoteId: null, labSampleId: null, equipmentId: null, responsible: "", startsAt: null, endsAt: null,
  continuous: false, effortMinutes: null, slots: null, conditions: "", dependsOn: null, status: "programada", notes: "",
};
const TASK_DEFAULTS = { title: "", priority: "media", responsible: "", waitingOn: "yo", dueOn: null, remindOn: null, status: "abierta", quoteId: null, serviceId: null, alertKey: null, notes: "", doneAt: null };
const STD_DEFAULTS = { code: "", version: "", title: "", scope: "", active: true, notes: "" };
const CATSVC_DEFAULTS = {
  name: "", standardId: null, equipmentKind: "", conditioningHours: null, conditioningMaxHours: null, testHours: null, effortHours: null,
  businessDays: null, price: null, currency: "", active: true, notes: "",
};
const RECORDS = {
  equipment: { coll: "equipment", entity: "equipment", defaults: EQUIP_DEFAULTS, name: "Equipo" },
  schedule: { coll: "schedule", entity: "schedule", defaults: SCHED_DEFAULTS, name: "Actividad programada" },
  tasks: { coll: "tasks", entity: "task", defaults: TASK_DEFAULTS, name: "Tarea" },
  standards: { coll: "standards", entity: "standard", defaults: STD_DEFAULTS, name: "Norma" },
  "service-catalog": { coll: "serviceCatalog", entity: "service_catalog", defaults: CATSVC_DEFAULTS, name: "Servicio del catálogo" },
  "lab-samples": { coll: "labSamples", entity: "lab_sample", defaults: LAB_DEFAULTS, name: "Muestra" },
  specimens: { coll: "specimens", entity: "specimen", defaults: SPEC_DEFAULTS, name: "Probetas" },
  evaluations: { coll: "evaluations", entity: "evaluation", defaults: EVAL_DEFAULTS, name: "Evaluación" },
  reports: { coll: "reports", entity: "report", defaults: REPORT_DEFAULTS, name: "Informe" },
  comments: { coll: "comments", entity: "comment", defaults: { quoteId: null, clientId: null, serviceId: null, kind: "comentario", text: "", at: null }, name: "Comentario" },
  clients: { coll: "clients", entity: "client", defaults: CLIENT_DEFAULTS, name: "Cliente" },
  contacts: { coll: "contacts", entity: "contact", defaults: CONTACT_DEFAULTS, name: "Contacto" },
  "purchase-orders": { coll: "purchaseOrders", entity: "purchase_order", defaults: PO_DEFAULTS, name: "Orden de compra" },
  billing: { coll: "billing", entity: "billing", defaults: BILLING_DEFAULTS, name: "Factura o pago" },
};

/** Campos del Control maestro con su valor vacío, como los guarda el servidor. */
const SERVICE_DEFAULTS = {
  itemNo: "", quantity: null, description: "", standardVersion: "", clientSpec: "", acceptance: "", partNumber: "", material: "",
  pieces: "", specimenSize: "", machining: "", conditioning: "", workOrder: "", equipment: "", testStart: null, testEnd: null, reportNo: "",
  reportStatus: "", reportSentAt: null, finishedAt: null, materialStatus: "", receiptStatus: "", receiptApprovedAt: null,
  poStatus: "", paymentStatus: "", notes: "", nextAction: "", needsReview: false, source: "", clientId: null,
};
let reportSeq = 900;

function makeSample(r, test, q, start, nowMs, adminByMe, itemNo = 1, quantity = 1) {
  const testByMe = r() < 0.8;
  const flame = test === "Flamabilidad Horizontal";
  const payment = adminByMe ? pick3(r, ["pagado", "pendiente", "credito", "pagado"]) : "";
  const steps = adminByMe
    ? [["material_recibido", 0], ["recibo_muestra", 0], ["vobo", Math.floor(r() * 2)], ["maquinado", 1 + Math.floor(r() * 2)], ["probetas", 2 + Math.floor(r() * 3)], ["recibido", Math.floor(r() * 2)]]
    : [["recibido", 0]];
  // Flamabilidad: de 1 a 7 días; de vez en cuando se pasa para que se vea el aviso.
  const condDays = flame ? (r() < 0.15 ? 8 : 1 + Math.floor(r() * 6)) : 1 + Math.floor(r() * 2);
  steps.push(["acondicionando", Math.floor(r() * 2)], ["prueba", condDays], ["reporte", 1 + Math.floor(r() * 2)], ["revision", 1 + Math.floor(r() * 2)], ["autorizacion", Math.floor(r() * 2)]);
  if (payment === "pendiente") steps.push(["pendiente_pago", 1 + Math.floor(r() * 2)]);
  steps.push(["entregado", 1 + Math.floor(r() * 2)]);
  if (r() < 0.4) steps.push(["cerrado", 1 + Math.floor(r() * 3)]);
  const events = [];
  let t = new Date(start);
  for (const [stage, gap] of steps) {
    t = gap ? stepBusiness(t, gap, r) : new Date(t.getTime() + (1 + r() * 3) * 36e5);
    events.push(ev({ stage, at: t.toISOString(), note: "" }));
  }
  const history = events.filter((e) => Date.parse(e.at) <= nowMs);
  if (!history.length) history.push({ ...events[0], at: new Date(Math.min(nowMs - 36e5, Date.parse(events[0].at))).toISOString() });
  const last = history[history.length - 1];
  const at = (stage) => history.find((e) => e.stage === stage)?.at ?? null;
  const receivedAt = at("recibido");
  const businessDays = flame ? 10 : pick3(r, [5, 7, 7]);
  const reached = (stage) => Boolean(at(stage));
  const std = STANDARDS[test] ?? "";
  const service = {
    ...SERVICE_DEFAULTS,
    itemNo: q ? String(itemNo) : "",
    quantity: q ? quantity : null,
    description: `${test}${std ? ` de acuerdo con ${std}` : ""} (descripción ficticia)`,
    receiptStatus: !adminByMe ? "" : reached("vobo") ? (reached("maquinado") ? "aprobado" : "vobo") : "pendiente",
    receiptApprovedAt: adminByMe ? at("maquinado") : null,
    materialStatus: adminByMe ? (r() < 0.12 ? "parcial" : "completo") : "",
    machining: adminByMe ? "si" : "",
    pieces: `${2 + Math.floor(r() * 8)} piezas`,
    testStart: at("prueba"),
    testEnd: at("reporte"),
    reportNo: reached("reporte") ? `RD.${reportSeq++}` : "",
    reportStatus: reached("entregado") ? "enviado" : reached("autorizacion") ? "autorizacion" : reached("revision") ? "revision" : reached("reporte") ? "elaborando" : "",
    reportSentAt: at("entregado"),
    finishedAt: at("entregado"),
    poStatus: adminByMe ? "recibida" : "",
    paymentStatus: reached("entregado") && payment === "pendiente" ? "pagado" : payment,
  };
  return {
    ...service,
    id: newId(), code: "", receipt: "", quote: q?.number ?? "", quoteId: q?.id ?? null, client: q?.client ?? CLIENTS[Math.floor(r() * CLIENTS.length)],
    test, standard: STANDARDS[test] ?? "", consultant: testByMe ? "Rodrigo" : OTHER_CONSULTANTS[Math.floor(r() * 2)],
    salesRep: q?.salesRep ?? SELLERS[Math.floor(r() * SELLERS.length)], adminByMe, testByMe,
    receivedAt, businessDays: receivedAt ? businessDays : null,
    dueOn: receivedAt ? addBusinessDays(isoDay(new Date(receivedAt)), businessDays + (r() < 0.2 ? -3 : 0)) : null,
    conditioningStart: at("acondicionando"), conditioningEnd: at("prueba"),
    stage: last.stage, stageSince: last.at, deliveredAt: at("entregado"), at,
    createdAt: history[0].at, updatedAt: last.at, history,
  };
}

const pick3 = (r, list) => list[Math.floor(r() * list.length)];

/** Bloques de trabajo de 8:30 a 17:30 por día hábil; unos días pesan más en lo administrativo. */
function makeActivities(r, quotes, samples, start, now) {
  const out = [];
  const ADMIN = ["cotizacion", "cotizacion", "norma", "seguimiento", "clientes", "recibo", "maquinado"];
  const EVAL = ["prueba", "prueba", "reporte", "reporte", "revision"];
  for (const d = new Date(start); d <= now; d.setDate(d.getDate() + 1)) {
    if (!isBusinessDay(d)) continue;
    const adminShare = 0.15 + r() * 0.6;
    let t = new Date(d);
    t.setHours(8, 30, 0, 0);
    const end = new Date(d);
    end.setHours(17, 30, 0, 0);
    while (t < end) {
      if (t.getHours() === 13 && t.getMinutes() >= 30) {
        t = new Date(t.getTime() + 60 * 6e4); // comida
        continue;
      }
      const mins = 30 * (1 + Math.floor(r() * 5));
      const stop = new Date(Math.min(t.getTime() + mins * 6e4, end.getTime()));
      const kind = r() < 0.06 ? ["otra", "reuniones", "capacitacion", "calidad", "plataformas"][t.getDate() % 5] : r() < adminShare ? ADMIN[Math.floor(r() * ADMIN.length)] : EVAL[Math.floor(r() * EVAL.length)];
      const ref = linkFor(r, kind, quotes, samples, t);
      if (t.getTime() >= now.getTime()) break;
      const running = stop.getTime() > now.getTime();
      out.push({ id: newId(), type: kind, startedAt: t.toISOString(), endedAt: running ? null : stop.toISOString(), note: "", consultant: "Rodrigo", clientId: null, labSampleId: null, paused: false, ...ref });
      if (running) break;
      t = stop;
    }
  }
  return out;
}

function linkFor(r, kind, quotes, samples, t) {
  const ms = t.getTime();
  if (["cotizacion", "norma", "seguimiento"].includes(kind)) {
    const open = quotes.filter((q) => Date.parse(q.createdAt) <= ms && Date.parse(q.createdAt) > ms - 6 * 864e5);
    if (open.length && r() < 0.8) return { quoteId: open[Math.floor(r() * open.length)].id, sampleId: null };
  }
  if (["prueba", "reporte", "recibo", "maquinado"].includes(kind)) {
    const mine = samples.filter((s) => s.testByMe && Date.parse(s.createdAt) <= ms && (!s.deliveredAt || Date.parse(s.deliveredAt) >= ms));
    if (mine.length && r() < 0.8) return { quoteId: null, sampleId: mine[Math.floor(r() * mine.length)].id };
  }
  return { quoteId: null, sampleId: null };
}

/** Importación de Excel en memoria: mismas reglas que el servidor (no duplica, solo llena vacíos). */
function importRows(body, now) {
  const res = { id: newId(), created: 0, updated: 0, skipped: 0, review: 0, rows: [] };
  const byKey = new Map(db.samples.map((s) => [key(s.quote, s.itemNo, s.code, s.description), s]));
  for (const r of body.rows) {
    const fields = { ...r.fields, quote: r.quoteNumber, client: r.client, quoteId: db.quotes.find((q) => q.number === r.quoteNumber)?.id ?? null };
    if (fields.needsReview) res.review++;
    const k = key(r.quoteNumber, fields.itemNo, fields.code, fields.description);
    const found = byKey.get(k);
    if (found) {
      const fill = body.updateExisting ? Object.fromEntries(Object.entries(fields).filter(([f, v]) => v !== "" && v !== null && v !== false && (found[f] === "" || found[f] === null || found[f] === undefined || found[f] === false))) : {};
      if (!Object.keys(fill).length) { res.skipped++; res.rows.push({ row: r.row, action: body.updateExisting ? "sin cambios" : "duplicado", sampleId: found.id }); continue; }
      logChanges(found, fill, `importación: ${body.fileName} · ${body.sheet}`, now);
      Object.assign(found, fill);
      linkFromText([found], now);
      res.updated++;
      res.rows.push({ row: r.row, action: "actualizado", sampleId: found.id });
      continue;
    }
    const s = { ...SERVICE_DEFAULTS, id: newId(), adminByMe: true, testByMe: true, code: "", receipt: "", test: "", standard: "", consultant: "", salesRep: "", receivedAt: null, businessDays: null, dueOn: null, conditioningStart: null, conditioningEnd: null, ...fields, source: `${body.fileName} · ${body.sheet} · fila ${r.row}`, createdAt: now, history: [] };
    changeStage(s, r.stage ?? "recibo_muestra", `Importado de ${body.fileName} (fila ${r.row})`, now);
    db.samples.push(s);
    linkFromText([s], now);
    byKey.set(k, s);
    res.created++;
    res.rows.push({ row: r.row, action: "creado", sampleId: s.id });
  }
  changed();
  return res;
}

// --- API simulada ----------------------------------------------------------------

let cat = null;
export function startDemo(catalog, asRole = "editor") {
  cat = catalog;
  seq = 0;
  evSeq = 0;
  role = asRole;
  db = generate(catalog, new Date());
  Object.assign(db, generatePlanning(catalog, db, new Date()));
  // Las cotizaciones aceptadas que esperan su OC ya tienen sus servicios (como al aceptarlas).
  for (const q of db.quotes) if (q.stage === "aceptada" || q.stage === "pendiente_oc") servicesFromItems(q, {}, q.statusSince);
  syncClients(new Date().toISOString());
  changeLog = [];
  version++;
}
export const stopDemo = () => (db = null);

/** Equipos, actividades programadas, tareas y catálogos ficticios para el demo. */
function generatePlanning(catalog, data, now) {
  const r = rng(20261209);
  const at = (h) => new Date(Math.round((now.getTime() + h * 36e5) / 9e5) * 9e5).toISOString();
  const day = (n) => isoDay(new Date(now.getTime() + n * 864e5));
  const stamp = now.toISOString();
  const eq = (code, name, kind, capacity, extra = {}) => ({ ...EQUIP_DEFAULTS, id: newId(), code, name, kind, capacity, location: "Laboratorio (demo)", responsible: "Rodrigo", createdAt: stamp, updatedAt: stamp, ...extra });
  const equipment = [
    eq("EQ-01", "Cámara de flamabilidad (demo)", "Cámara de flamabilidad", 1, { calibratedOn: day(-340), nextCalibrationOn: day(25) }),
    eq("EQ-02", "Cámara de acondicionamiento 23 °C / 50 % HR (demo)", "Cámara climática", 6, { calibratedOn: day(-120), nextCalibrationOn: day(245) }),
    eq("EQ-03", "Horno de envejecimiento (demo)", "Horno", 4, { calibratedOn: day(-380), nextCalibrationOn: day(-15), nextMaintenanceOn: day(10) }),
    eq("EQ-04", "Máquina universal (demo)", "Máquina universal", 1, { calibratedOn: day(-60), nextCalibrationOn: day(305) }),
    eq("EQ-05", "Cámara climática de ciclos (demo)", "Cámara climática", 3, { status: "mantenimiento", nextMaintenanceOn: day(3) }),
  ];
  const standards = Object.entries(STANDARDS).map(([test, code]) => ({ ...STD_DEFAULTS, id: newId(), code, title: `${test} (dato de ejemplo)`, createdAt: stamp, updatedAt: stamp }));
  const stdOf = (test) => standards.find((x) => x.code === STANDARDS[test])?.id ?? null;
  const serviceCatalog = catalog.tests.map((name) => ({
    ...CATSVC_DEFAULTS, id: newId(), name, standardId: stdOf(name), createdAt: stamp, updatedAt: stamp,
    ...(name === "Flamabilidad Horizontal" ? { conditioningHours: 24, conditioningMaxHours: 168, testHours: 2, effortHours: 1.5, businessDays: 5, equipmentKind: "Cámara de flamabilidad" } : {}),
    ...(name === "PV1200" ? { testHours: 240, effortHours: 3, businessDays: 15, equipmentKind: "Cámara climática" } : {}),
  }));
  const schedule = [];
  const add = (x) => (schedule.push({ ...SCHED_DEFAULTS, id: newId(), createdAt: stamp, updatedAt: stamp, ...x }), schedule.at(-1));
  const open = data.samples.filter((s) => !stageInfo(catalog, s.stage)?.done && s.testByMe);
  const pick = (stages) => open.filter((s) => stages.includes(s.stage));
  for (const s of pick(["acondicionando", "acond_terminado", "pendiente_ensayo", "recibido", "pendiente_acond"]).slice(0, 7)) {
    const start = s.conditioningStart ?? at(-20 + Math.floor(r() * 40));
    const hours = [24, 48, 72][Math.floor(r() * 3)];
    const cond = add({ kind: "acondicionamiento", serviceId: s.id, quoteId: s.quoteId ?? null, equipmentId: equipment[1].id, responsible: s.consultant || "Rodrigo", startsAt: start, endsAt: new Date(Date.parse(start) + hours * 36e5).toISOString(), continuous: true, conditions: "23 °C / 50 % HR", status: Date.parse(start) < now.getTime() ? "en_curso" : "programada" });
    const tStart = new Date(Date.parse(cond.endsAt) + (2 + Math.floor(r() * 20)) * 36e5).toISOString();
    const eqTest = s.test === "Flamabilidad Horizontal" ? equipment[0] : equipment[3];
    const test = add({ kind: "ensayo", serviceId: s.id, quoteId: s.quoteId ?? null, equipmentId: eqTest.id, responsible: s.consultant || "Rodrigo", startsAt: tStart, endsAt: new Date(Date.parse(tStart) + 2 * 36e5).toISOString(), effortMinutes: 90, dependsOn: cond.id });
    const rStart = new Date(Date.parse(test.endsAt) + 20 * 36e5).toISOString();
    add({ kind: "informe", serviceId: s.id, quoteId: s.quoteId ?? null, responsible: s.consultant || "Rodrigo", startsAt: rStart, endsAt: new Date(Date.parse(rStart) + 3 * 36e5).toISOString(), effortMinutes: 120, dependsOn: test.id });
  }
  // Una exposición larga en el horno y un ciclo en una cámara en mantenimiento (para ver las alertas).
  const oven = pick(["prueba", "pendiente_ensayo"])[0] ?? open[0];
  if (oven) add({ kind: "exposicion", title: "Exposición a 80 °C", serviceId: oven.id, quoteId: oven.quoteId ?? null, equipmentId: equipment[2].id, responsible: "Rodrigo", startsAt: at(-30), endsAt: at(210), continuous: true, conditions: "80 °C", status: "en_curso" });
  const cyc = open[1];
  if (cyc) add({ kind: "ciclo", title: "Ciclo climático", serviceId: cyc.id, quoteId: cyc.quoteId ?? null, equipmentId: equipment[4].id, responsible: "Rodrigo", startsAt: at(30), endsAt: at(102), continuous: true, slots: 1 });
  // Dos piezas que no caben juntas en la cámara de flamabilidad (sobrecupo de ejemplo).
  const a = add({ kind: "ensayo", title: "Ensayo extra", equipmentId: equipment[0].id, responsible: "Consultor B", startsAt: at(50), endsAt: at(53) });
  add({ kind: "ensayo", title: "Ensayo urgente", equipmentId: equipment[0].id, responsible: "Rodrigo", startsAt: at(51), endsAt: at(52), notes: "Se cruza con otro ensayo (dato ficticio)." });
  void a;
  const task = (x) => ({ ...TASK_DEFAULTS, id: newId(), createdAt: stamp, updatedAt: stamp, ...x });
  const tasks = [
    task({ title: "Revisar alcance de la norma PV 1200 (demo)", priority: "alta", responsible: "Rodrigo", dueOn: day(2) }),
    task({ title: "Pedir al taller las probetas de impacto (demo)", priority: "media", responsible: "Rodrigo", waitingOn: "taller", dueOn: day(4) }),
    task({ title: "Confirmar con el cliente el VoBo (demo)", priority: "media", responsible: "Rodrigo", waitingOn: "cliente", dueOn: day(-1) }),
    task({ title: "Actualizar la bitácora del horno (demo)", priority: "baja", responsible: "Consultor B", remindOn: day(0) }),
    task({ title: "Enviar factura pendiente (demo)", priority: "media", responsible: "Rodrigo", waitingOn: "administracion", status: "hecha", doneAt: at(-48) }),
  ];
  return { equipment, schedule, tasks, standards, serviceCatalog, alertStates: [] };
}
export const demoActive = () => db !== null;
export const setDemoRole = (r) => (role = r);

const ok = (data, status = 200) => ({ status, headers: new Headers({ ETag: `"demo-${version}"` }), data });
const noContent = () => ({ status: 204, headers: new Headers() });
const fail = (status, message) => {
  const e = new Error(message);
  e.status = status;
  throw e;
};
const clone = (x) => structuredClone(x);
const changed = () => version++;

// Historial de modificaciones en memoria (como change_log en el servidor).
let changeLog = [];
let changeSeq = 0;
function logChanges(s, fields, source, at, entity = "sample", by = role) {
  const txt = (v) => (v === undefined || v === "" || v === null ? null : Array.isArray(v) ? [...v].sort().join(", ") : String(v));
  for (const [k, v] of Object.entries(fields)) {
    const old = txt(s[k]);
    const neu = txt(v);
    if (old === neu) continue;
    changeLog.push({ id: ++changeSeq, entity, entityId: s.id, field: k, oldValue: old, newValue: neu, byRole: by, source, at });
  }
}
const nk = (x) => String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
const key = (quote, itemNo, code, description) => [nk(quote), nk(itemNo), nk(code) || nk(description).slice(0, 60)].join("|");

/** Las copias del servicio (ID de muestras, informes) salen de sus vínculos, como en el servidor. */
function refreshCaches(serviceIds, halves, source, at) {
  for (const id of new Set(serviceIds)) {
    const s = db.samples.find((x) => x.id === id);
    if (!s) continue;
    const want = linkedCaches(
      cat,
      halves.includes("samples") ? db.labSamples.filter((m) => m.serviceIds.includes(id)).sort(byText("code")) : null,
      halves.includes("reports") ? db.reports.filter((r) => r.serviceIds.includes(id)).sort(byText("number")) : null,
    );
    logChanges(s, want, source, at);
    Object.assign(s, want);
  }
}
const byText = (k) => (a, b) => String(a[k]).localeCompare(String(b[k]), "es", { numeric: true });

/** Vincula el servicio con las muestras (o informes) que dice su texto, creando las que falten. */
function linkByText(s, which, texts, at) {
  const [coll, k] = which === "samples" ? ["labSamples", "code"] : ["reports", "number"];
  const ids = texts.map((t) => {
    const found = db[coll].find((x) => norm(x[k]) === norm(t));
    if (found) return found.id;
    const where = [s.quote, s.itemNo && "partida " + s.itemNo].filter(Boolean).join(" · ");
    const rec = which === "samples"
      ? { ...LAB_DEFAULTS, id: newId(), code: t, receipt: s.receipt, quoteId: s.quoteId, quote: s.quote, client: s.client, partNumber: s.partNumber, material: s.material, pieces: s.pieces, specimenSize: s.specimenSize, machining: s.machining, source: `ID capturado en el servicio ${where}`, serviceIds: [], createdAt: at, updatedAt: at }
      : { ...REPORT_DEFAULTS, id: newId(), number: t, quoteId: s.quoteId, status: s.reportStatus || "", sentAt: s.reportSentAt, source: `Número capturado en el servicio ${where}`, serviceIds: [], sampleIds: [], revisions: s.reportStatus ? [{ id: ++evSeq, status: s.reportStatus, note: "Estado tomado del servicio", byRole: "sistema", at }] : [], createdAt: at, updatedAt: at };
    logChanges({ id: rec.id }, { [k]: t }, which === "samples" ? "creada desde el servicio" : "creado desde el servicio", at, which === "samples" ? "lab_sample" : "report", "sistema");
    db[coll].push(rec);
    return rec.id;
  });
  for (const x of db[coll]) {
    const want = ids.includes(x.id);
    if (want && !x.serviceIds.includes(s.id)) x.serviceIds.push(s.id);
    if (!want && x.serviceIds.includes(s.id)) x.serviceIds = x.serviceIds.filter((y) => y !== s.id);
  }
}

/** Cambios de un servicio: ID de muestra e informe por vínculos, estado del informe en sus informes. */
function updateService(s, body, source, at) {
  const rest = { ...body };
  if (rest.code !== undefined && rest.code !== s.code) {
    const codes = rest.code ? splitCodes(rest.code) : [];
    if (codes) {
      linkByText(s, "samples", codes, at);
      delete rest.code;
      refreshCaches([s.id], ["samples"], source, at);
    }
  }
  if (rest.reportNo !== undefined && rest.reportNo !== s.reportNo) {
    const numbers = rest.reportNo ? splitCodes(rest.reportNo) : [];
    if (numbers) {
      linkByText({ ...s, reportStatus: rest.reportStatus ?? s.reportStatus, reportSentAt: rest.reportSentAt !== undefined ? rest.reportSentAt : s.reportSentAt }, "reports", numbers, at);
      delete rest.reportNo;
      refreshCaches([s.id], ["reports"], source, at);
    }
  }
  const linked = db.reports.filter((r) => r.serviceIds.includes(s.id));
  if (linked.length && (rest.reportStatus !== undefined || rest.reportSentAt !== undefined)) {
    for (const r of linked) {
      const set = {};
      if (rest.reportStatus !== undefined && rest.reportStatus !== r.status) set.status = rest.reportStatus;
      if (rest.reportSentAt !== undefined && rest.reportSentAt !== r.sentAt) set.sentAt = rest.reportSentAt;
      if (!Object.keys(set).length) continue;
      logChanges(r, set, source, at, "report");
      if (set.status !== undefined) r.revisions.push({ id: ++evSeq, status: set.status, note: `Desde el servicio ${s.quote || ""}`.trim(), byRole: role, at });
      Object.assign(r, set, { updatedAt: at });
      refreshCaches(r.serviceIds, ["reports"], source, at);
    }
    delete rest.reportStatus;
    delete rest.reportSentAt;
  }
  logChanges(s, rest, source, at);
  Object.assign(s, rest, { updatedAt: at });
}

/** Cambio de etapa con reglas de negocio y lo que se deriva de él (como moveService en el servidor). */
function moveService(s, stage, note, at, now) {
  const blocked = ruleViolations(cat, db.settings, s, stage).filter((v) => v.mode === "block");
  if (blocked.length) fail(422, blocked.map((v) => v.message).join("; "));
  const effects = stageSideEffects(cat, s, stage, at);
  if (Object.keys(effects).length) updateService(s, effects, "cambio de etapa", now);
  changeStage(s, stage, note, at);
}

function changeStage(s, stage, note, at) {
  if (stage === "acondicionando" && !s.conditioningStart) s.conditioningStart = at;
  if (s.stage === "acondicionando" && stage !== "acondicionando" && !s.conditioningEnd) s.conditioningEnd = at;
  Object.assign(s, { stage, stageSince: at, deliveredAt: stage === "entregado" ? at : stage === "cerrado" ? s.deliveredAt : null, updatedAt: at });
  s.history.push(ev({ stage, at, note: note || "" }));
}

const groupOfStage = (stage) => cat.commercialStages.find((s) => s.key === stage)?.group;

/** Cambio de etapa comercial (como db.changeQuoteStage + commercial.moveQuote en el servidor). */
function changeStatus(q, stage, note, at, now = at) {
  const before = q.stage;
  const status = statusOf(cat, stage);
  Object.assign(q, { stage, status, statusSince: at, updatedAt: at });
  if (["enviada", "seguimiento", "negociacion"].includes(stage) && !q.sentAt) q.sentAt = at;
  if (groupOfStage(stage) === "ganada" && !q.acceptedAt) q.acceptedAt = at;
  if (stage === "oc_recibida" && !q.poReceivedAt) q.poReceivedAt = at;
  q.history.push(ev({ status, stage, at, note: note || "" }));
  if (groupOfStage(stage) === "ganada" && groupOfStage(before) !== "ganada" && q.items?.length) {
    const created = servicesFromItems(q, {}, now);
    if (created.length) syncClients(now);
    return created.length;
  }
  return 0;
}

// --- Clientes y órdenes de compra (como src/commercial.ts) -------------------------------------------

/** Liga con su ficha lo que tiene el nombre del cliente escrito; crea la ficha si no existe. */
function syncClients(now) {
  const byName = new Map(db.clients.map((c) => [norm(c.name), c]));
  for (const x of [...db.quotes, ...db.samples, ...db.labSamples]) {
    if (x.clientId || !String(x.client ?? "").trim()) continue;
    let c = byName.get(norm(x.client));
    if (!c) {
      c = { ...CLIENT_DEFAULTS, id: newId(), name: x.client.trim(), source: "nombre ya capturado", createdAt: now, updatedAt: now };
      logChanges({ id: c.id }, { name: c.name }, "ficha creada del nombre capturado", now, "client");
      db.clients.push(c);
      byName.set(norm(c.name), c);
    }
    x.clientId = c.id;
  }
}

function resolveQuoteClient(fields, current) {
  const f = { ...fields };
  if (f.clientId) {
    const c = db.clients.find((x) => x.id === f.clientId) ?? fail(422, "El cliente no existe");
    f.client = c.name;
  } else if (f.client !== undefined && current && norm(f.client) !== norm(current.client) && f.clientId === undefined) f.clientId = null;
  if (f.contactId) {
    const k = db.contacts.find((x) => x.id === f.contactId) ?? fail(422, "El contacto no existe");
    const clientId = f.clientId !== undefined ? f.clientId : current?.clientId;
    if (clientId && k.clientId !== clientId) fail(422, "El contacto es de otro cliente");
  }
  return f;
}

function syncQuotePo(quoteId, now) {
  const q = db.quotes.find((x) => x.id === quoteId);
  const list = db.purchaseOrders.filter((p) => p.quoteId === quoteId && p.status !== "cancelada").sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)));
  if (!q || !list.length) return;
  const set = { poNumber: [...new Set(list.map((p) => p.number.trim()).filter(Boolean))].join(", "), poReceivedAt: list.map((p) => p.receivedAt).filter(Boolean).sort()[0] ?? null };
  logChanges(q, set, "órdenes de compra", now, "quote");
  Object.assign(q, set);
}

function onPurchaseOrderReceived(quoteId, number, at, now) {
  const q = db.quotes.find((x) => x.id === quoteId);
  if (!q) return;
  const note = `Orden de compra ${number || "sin número"} registrada`;
  if (q.stage !== "oc_recibida" && groupOfStage(q.stage) !== "cerrada") changeStatus(q, "oc_recibida", note, [[at, now].sort()[0], q.statusSince ?? ""].sort()[1], now);
  for (const s of db.samples.filter((x) => x.quoteId === quoteId)) {
    if (s.poStatus === "" || s.poStatus === "pendiente") updateService(s, { poStatus: "recibida" }, "orden de compra", now);
    if (s.stage === "pendiente_oc") {
      try { moveService(s, "pendiente_material", note, now, now); } catch { /* regla en "bloquear": se queda */ }
    }
  }
}

/** Mismas reglas que el servidor para fechas de cambios: no futuras y en orden. */
function checkAt(at, prev, next) {
  const t = Date.parse(at);
  if (t > Date.now() + 5 * 6e4) fail(422, "La fecha no puede ser futura");
  if (prev && t < Date.parse(prev)) fail(422, "La fecha es anterior al cambio previo del historial");
  if (next && t > Date.parse(next)) fail(422, "La fecha es posterior al cambio siguiente del historial");
}

/** Corrige un renglón del historial; si es el último, mueve "desde cuándo". */
function editEvent(item, eventId, body, sinceKey) {
  const i = item.history.findIndex((e) => e.id === eventId);
  if (i < 0) fail(404, "Cambio no encontrado");
  if (body.at) checkAt(body.at, item.history[i - 1]?.at, item.history[i + 1]?.at);
  const e = item.history[i];
  if (body.at) e.at = body.at;
  if (body.note !== undefined) e.note = body.note;
  if (i === item.history.length - 1 && body.at) {
    item[sinceKey] = body.at;
    if (item.stage === "entregado") item.deliveredAt = body.at;
  }
}

function setRunning(a) {
  if (a.endedAt) return;
  const now = new Date().toISOString();
  for (const x of db.activities) if (!x.endedAt && x.id !== a.id) x.endedAt = now;
}

/** Mismas rutas y respuestas que el servidor, sobre los datos en memoria. */
export async function demoApi(path, { method = "GET", body, headers = {} } = {}) {
  const now = new Date().toISOString();
  const [, kind, id, sub, subId] = path.split("/");
  const write = method !== "GET";
  if (kind === "session") return method === "DELETE" ? noContent() : ok({ role });
  if (write && role !== "editor") fail(403, "Solo lectura");
  if (kind === "board") {
    if (headers["If-None-Match"] === `"demo-${version}"`) return { status: 304, headers: new Headers() };
    return ok(clone(db));
  }
  if (kind === "imports" && method === "POST") {
    const res = importRows(body, now);
    syncClients(now);
    return ok(res, 201);
  }
  if (kind === "samples" && id === "bulk" && method === "POST") {
    let updated = 0;
    const blocked = [];
    for (const sid of new Set(body.ids)) {
      const s = db.samples.find((x) => x.id === sid);
      if (!s) continue;
      if (body.fields && Object.keys(body.fields).length) updateService(s, body.fields, `actualización masiva (${body.ids.length})`, now);
      if (body.stage && body.stage !== s.stage) {
        try {
          moveService(s, body.stage, "Actualización masiva", now, now);
        } catch (e) {
          blocked.push({ id: s.id, message: e.message });
          continue;
        }
      }
      updated++;
    }
    changed();
    return ok({ updated, blocked });
  }
  if (kind === "samples") {
    if (method === "POST" && !id) {
      const { stage = body.adminByMe === false ? "recibido" : "recibo_muestra", note = "", at = now, ...fields } = body;
      checkAt(at);
      const s = { ...SERVICE_DEFAULTS, id: newId(), quoteId: null, adminByMe: true, testByMe: true, conditioningStart: null, conditioningEnd: null, ...fields, createdAt: now, history: [] };
      // Como en el servidor: si no se dijo, el acondicionamiento se toma del último servicio del mismo ensayo.
      if (fields.conditioning === undefined && s.test) s.conditioning = [...db.samples].reverse().find((x) => x.test === s.test && x.conditioning)?.conditioning ?? "";
      changeStage(s, stage, note, at);
      db.samples.push(s);
      linkFromText([s], now);
      syncClients(now);
      changed();
      return ok(clone(s), 201);
    }
    const s = db.samples.find((x) => x.id === id) ?? fail(404, "Muestra no encontrada");
    if (sub === "stage-changes") {
      checkAt(body.at ?? now, s.history.at(-1)?.at);
      moveService(s, body.stage, body.note, body.at ?? now, now);
    } else if (sub === "events") editEvent(s, Number(subId), body, "stageSince");
    else if (sub === "changes") return ok(changeLog.filter((c) => c.entity === "sample" && c.entityId === s.id).reverse());
    else if (method === "PATCH") {
      const renamed = body.client !== undefined && body.client !== s.client;
      updateService(s, body, "edición", now);
      if (renamed) { s.clientId = null; syncClients(now); }
    }
    else if (method === "DELETE") {
      db.samples = db.samples.filter((x) => x !== s);
      for (const a of db.activities) if (a.sampleId === id) a.sampleId = null;
      for (const x of [...db.labSamples, ...db.reports]) x.serviceIds = x.serviceIds.filter((y) => y !== id);
      db.evaluations = db.evaluations.filter((e) => e.serviceId !== id);
      for (const x of [...db.specimens, ...db.comments, ...db.documents]) if (x.serviceId === id) x.serviceId = null;
      changed();
      return noContent();
    }
    if (write) changed();
    return ok(clone(s), write ? 201 : 200);
  }
  if (kind === "quotes") {
    if (method === "POST" && !id) {
      const { status = "elaboracion", stage = cat.stageForStatus[status], note = "", at = now, ...rest } = body;
      checkAt(at);
      const fields = resolveQuoteClient(rest);
      const q = { id: newId(), ...QUOTE_DEFAULTS, ...fields, createdAt: now, history: [] };
      if (stage === "solicitud" && !q.requestedAt) q.requestedAt = at;
      changeStatus(q, stage, note, at, now);
      db.quotes.push(q);
      linkServicesByNumber(q, now);
      syncClients(now);
      changed();
      return ok(clone(q), 201);
    }
    const q = db.quotes.find((x) => x.id === id) ?? fail(404, "Cotización no encontrada");
    if (sub === "services" && method === "POST") return ok(servicesFromItems(q, body, now), 201);
    if (sub === "changes") return ok(quoteChanges(q));
    if (sub === "status-changes") {
      checkAt(body.at ?? now, q.history.at(-1)?.at);
      const created = changeStatus(q, body.stage ?? cat.stageForStatus[body.status], body.note, body.at ?? now, now);
      changed();
      return { ...ok(clone(q), 201), meta: { servicesCreated: created } };
    } else if (sub === "events") editEvent(q, Number(subId), body, "statusSince");
    else if (method === "PATCH") {
      const fields = resolveQuoteClient(body, q);
      logChanges(q, Object.fromEntries(Object.entries(fields).filter(([k]) => k !== "items")), "edición", now, "quote");
      if (fields.items && JSON.stringify(fields.items) !== JSON.stringify(q.items)) logChanges(q, { items: `${fields.items.length} partidas` }, "edición", now, "quote");
      Object.assign(q, fields, { updatedAt: now });
      linkServicesByNumber(q, now);
      syncClients(now);
    } else if (method === "DELETE") {
      db.quotes = db.quotes.filter((x) => x !== q);
      for (const x of [...db.samples, ...db.activities, ...db.labSamples, ...db.reports, ...db.comments, ...db.documents, ...db.purchaseOrders, ...db.billing]) if (x.quoteId === id) x.quoteId = null;
      changed();
      return noContent();
    }
    if (write) changed();
    return ok(clone(q), write ? 201 : 200);
  }
  if (kind === "activities") {
    if (body?.endedAt && body.startedAt && body.endedAt < body.startedAt) fail(422, "La hora de fin es anterior a la de inicio");
    if (body && method !== "DELETE") activityLinks(body);
    if (method === "POST") {
      const a = { id: newId(), startedAt: now, endedAt: null, note: "", quoteId: null, sampleId: null, clientId: null, labSampleId: null, consultant: "", paused: false, ...body };
      setRunning(a);
      db.activities.push(a);
      changed();
      return ok(clone(a), 201);
    }
    const a = db.activities.find((x) => x.id === id) ?? fail(404, "Registro no encontrado");
    if (method === "DELETE") {
      db.activities = db.activities.filter((x) => x !== a);
      changed();
      return noContent();
    }
    Object.assign(a, body);
    setRunning(a);
    changed();
    return ok(clone(a), 201);
  }
  if (kind === "alert-states" && id) {
    const key = decodeURIComponent(id);
    db.alertStates = db.alertStates.filter((x) => x.key !== key);
    if (method === "PUT") {
      if (body.status === "pospuesta" && !body.until) fail(422, "Indica hasta cuándo se pospone");
      db.alertStates.push({ key, status: body.status, until: body.until ?? null, byRole: role, updatedAt: now });
    }
    logChanges({ id: key }, { alerta: method === "PUT" ? body.status : "restaurada" }, "alertas", now, "alert");
    changed();
    return method === "PUT" ? ok({ key, ...body }) : noContent();
  }
  if (RECORDS[kind]) return records(kind, id, method, body, now);
  if (kind === "documents") return documents(id, method, body, headers, now);
  if (kind === "settings" && method === "PUT") {
    if (id === "weights" && [body.default, ...Object.values(body.byTest ?? {})].some((w) => w && w.prep + w.cond + w.test <= 0)) fail(422, "La ponderación no puede sumar cero");
    logChanges({ id }, { [id]: JSON.stringify(body) }, "configuración", now, "setting");
    db.settings[id] = body;
    changed();
    return ok(clone(db.settings[id]));
  }
  fail(404, "Ruta no encontrada");
}

/** Vincula lo que ya está capturado como texto (al crear un servicio o importar). */
function linkFromText(list, now) {
  for (const s of list) {
    const codes = s.code && !db.labSamples.some((m) => m.serviceIds.includes(s.id)) ? splitCodes(s.code) : null;
    const numbers = s.reportNo && !db.reports.some((r) => r.serviceIds.includes(s.id)) ? splitCodes(s.reportNo) : null;
    if (codes?.length) linkByText(s, "samples", codes, now), refreshCaches([s.id], ["samples"], "vinculación", now);
    if (numbers?.length) linkByText(s, "reports", numbers, now), refreshCaches([s.id], ["reports"], "vinculación", now);
  }
}

/** Un servicio por partida que todavía no lo tiene (como el servidor). */
function servicesFromItems(q, body, now) {
  const taken = new Set(db.samples.filter((s) => s.quoteId === q.id).map((s) => String(s.itemNo)));
  const bought = Boolean(q.poReceivedAt) || q.stage === "oc_recibida";
  const created = [];
  (q.items ?? []).forEach((it, i) => {
    const no = i + 1;
    if (taken.has(String(no)) || (body?.items && !body.items.includes(no))) return;
    const s = {
      ...SERVICE_DEFAULTS, id: newId(), quoteId: q.id, quote: q.number, client: q.client, clientId: q.clientId ?? null, salesRep: q.salesRep, itemNo: String(no),
      quantity: it.quantity, test: it.test, description: it.description ?? "", code: "", receipt: "", standard: "", consultant: "",
      adminByMe: true, testByMe: true, receivedAt: null, businessDays: null, dueOn: null, conditioningStart: null, conditioningEnd: null,
      poStatus: bought ? "recibida" : "pendiente", source: `Partida ${no} de la cotización ${q.number}`, createdAt: now, history: [],
    };
    const c = (db.serviceCatalog ?? []).find((x) => norm(x.name) === norm(it.test));
    const std = c && db.standards.find((x) => x.id === c.standardId);
    if (std) Object.assign(s, { standard: std.code, standardVersion: std.version });
    if (c?.businessDays) s.businessDays = c.businessDays;
    changeStage(s, body?.stage ?? (bought ? "pendiente_material" : "pendiente_oc"), `Creado desde la partida ${no}`, now);
    logChanges(s, { servicio: `Partida ${no}: ${it.test}` }, "partidas de la cotización", now);
    db.samples.push(s);
    created.push(s);
  });
  changed();
  return clone(created);
}

function linkServicesByNumber(q, now) {
  if (!q.number) return;
  for (const s of db.samples) {
    if (s.quoteId || norm(s.quote) !== norm(q.number)) continue;
    logChanges(s, { quoteId: q.id }, "vinculado a la cotización", now);
    s.quoteId = q.id;
  }
}

/** Todo lo modificado en la cotización y lo que cuelga de ella. */
function quoteChanges(q) {
  const ids = new Set([q.id]);
  const svc = db.samples.filter((s) => s.quoteId === q.id).map((s) => s.id);
  for (const x of svc) ids.add(x);
  for (const m of db.labSamples) if (m.quoteId === q.id || m.serviceIds.some((x) => svc.includes(x))) ids.add(m.id);
  for (const r of db.reports) if (r.quoteId === q.id || r.serviceIds.some((x) => svc.includes(x))) ids.add(r.id);
  for (const e of db.evaluations) if (svc.includes(e.serviceId)) ids.add(e.id);
  for (const d of db.documents) if (d.quoteId === q.id || svc.includes(d.serviceId)) ids.add(d.id);
  for (const c of db.comments) if (c.quoteId === q.id || svc.includes(c.serviceId)) ids.add(c.id);
  return changeLog.filter((c) => ids.has(c.entityId)).reverse().slice(0, 500);
}

/** Como el servidor: un bloque ligado a un servicio, muestra o cotización toma su cotización y cliente. */
function activityLinks(f) {
  if (f.sampleId) {
    const s = db.samples.find((x) => x.id === f.sampleId) ?? fail(422, "El servicio no existe");
    f.quoteId ??= s.quoteId ?? null;
    f.clientId ??= s.clientId ?? null;
  }
  if (f.labSampleId) {
    const m = db.labSamples.find((x) => x.id === f.labSampleId) ?? fail(422, "La muestra no existe");
    f.quoteId ??= m.quoteId ?? null;
    f.clientId ??= m.clientId ?? null;
  }
  if (f.quoteId) f.clientId ??= (db.quotes.find((x) => x.id === f.quoteId) ?? fail(422, "La cotización no existe")).clientId ?? null;
}

/** Mismas validaciones de planificación que el servidor (src/planning.ts). */
function planChecks(kind, f, cur, now) {
  if (kind === "schedule") {
    if (!cur) {
      if (!f.kind || !f.startsAt || !f.endsAt) fail(422, "Faltan el tipo de actividad, el inicio o el fin");
      if (f.continuous === undefined) f.continuous = Boolean(cat.scheduleKinds.find((k) => k.key === f.kind)?.continuous);
    }
    const x = { ...(cur ?? {}), ...f };
    if (Date.parse(x.endsAt) <= Date.parse(x.startsAt)) fail(422, "La actividad termina antes de empezar");
    if (f.serviceId) {
      const s = db.samples.find((y) => y.id === f.serviceId) ?? fail(422, "El servicio no existe");
      if (f.quoteId === undefined && s.quoteId) f.quoteId = s.quoteId;
      if (!x.responsible && s.consultant) f.responsible = s.consultant;
    }
    if (f.equipmentId && !db.equipment.some((e) => e.id === f.equipmentId)) fail(422, "El equipo no existe");
    if (x.dependsOn) {
      if (cur && x.dependsOn === cur.id) fail(422, "Una actividad no puede depender de sí misma");
      const byId = new Map(db.schedule.map((y) => [y.id, y]));
      const dep = byId.get(x.dependsOn) ?? fail(422, "La actividad de la que depende no existe");
      for (let p = dep, n = 0; p && n < 100; p = byId.get(p.dependsOn), n++) if (cur && p.dependsOn === cur.id) fail(422, "Las dependencias formarían un ciclo");
      if (Date.parse(x.startsAt) < Date.parse(dep.endsAt)) fail(422, `No puede empezar antes de que termine «${dep.title || cat.scheduleKinds.find((k) => k.key === dep.kind)?.name || dep.kind}» (${dep.endsAt.slice(0, 16).replace("T", " ")} UTC)`);
    }
  }
  if (kind === "tasks") {
    if (!cur && !String(f.title ?? "").trim()) fail(422, "Escribe la tarea");
    if (f.alertKey && db.tasks.some((t) => t.alertKey === f.alertKey && t.id !== cur?.id)) fail(422, "Ya hay una tarea para esta alerta");
    if (f.status !== undefined) f.doneAt = f.status === "hecha" ? now : null;
  }
  if (kind === "equipment") {
    if (!cur && !String(f.name ?? "").trim()) fail(422, "Falta el nombre del equipo");
    if (f.code && db.equipment.some((e) => e.id !== cur?.id && norm(e.code) === norm(f.code))) fail(422, `Ya existe un equipo con la identificación ${f.code}`);
  }
  if (kind === "standards") {
    const x = { ...(cur ?? {}), ...f };
    if (!x.code) fail(422, "Falta la clave de la norma");
    if (db.standards.some((y) => y.id !== cur?.id && norm(y.code + " " + y.version) === norm(x.code + " " + (x.version ?? "")))) fail(422, `Ya existe la norma ${x.code} ${x.version ?? ""}`.trim());
  }
  if (kind === "service-catalog") {
    const x = { ...(cur ?? {}), ...f };
    if (!x.name) fail(422, "Falta el nombre del servicio");
    if (db.serviceCatalog.some((y) => y.id !== cur?.id && norm(y.name) === norm(x.name))) fail(422, `Ya existe ${x.name} en el catálogo`);
    if (f.standardId && !db.standards.some((y) => y.id === f.standardId)) fail(422, "La norma no existe");
  }
  return f;
}

/** Altas, cambios y bajas de muestras, probetas, evaluaciones, informes y comentarios. */
function records(kind, id, method, body, now) {
  const def = RECORDS[kind];
  const list = db[def.coll];
  const exists = (coll, ids) => ids.filter(Boolean).every((x) => db[coll].some((y) => y.id === x));
  const checkRefs = (f) => {
    if (!exists("samples", [f.serviceId, ...(f.serviceIds ?? [])])) fail(422, "Algún servicio no existe");
    if (!exists("labSamples", [f.labSampleId, ...(f.sampleIds ?? [])])) fail(422, "Alguna muestra no existe");
    if (f.quoteId && !exists("quotes", [f.quoteId])) fail(422, "La cotización no existe");
    if (f.clientId && !exists("clients", [f.clientId])) fail(422, "El cliente no existe");
    if (f.purchaseOrderId && !exists("purchaseOrders", [f.purchaseOrderId])) fail(422, "La orden de compra no existe");
    if (kind === "comments" && !String(f.text ?? "").trim()) fail(422, "Escribe el comentario");
    if (kind === "clients" && f.name !== undefined && !String(f.name).trim()) fail(422, "Falta la razón social");
    if (kind === "billing" && method === "POST" && !f.kind) fail(422, "Indica si es factura o pago");
  };
  const assertName = (name, except) => {
    const dup = db.clients.find((c) => c.id !== except && norm(c.name) === norm(name));
    if (dup) fail(422, `Ya existe el cliente ${dup.name}`);
  };
  const inherit = (f) => {
    const po = f.purchaseOrderId && db.purchaseOrders.find((p) => p.id === f.purchaseOrderId);
    if (po && !f.quoteId) f.quoteId = po.quoteId;
    if (po && !f.clientId && po.clientId) f.clientId = po.clientId;
    const q = f.quoteId && db.quotes.find((x) => x.id === f.quoteId);
    if (q && !f.clientId && q.clientId) f.clientId = q.clientId;
    if (q && !f.currency && q.currency) f.currency = q.currency;
  };
  const halves = kind === "lab-samples" ? ["samples"] : ["reports"];
  const source = kind === "lab-samples" ? "muestras vinculadas" : "informes vinculados";
  const evalLink = (e) => {
    const m = e.labSampleId && db.labSamples.find((x) => x.id === e.labSampleId);
    if (m && e.serviceId && !m.serviceIds.includes(e.serviceId)) {
      m.serviceIds.push(e.serviceId);
      refreshCaches([e.serviceId], ["samples"], "muestras vinculadas", now);
    }
  };
  if (method === "POST" && !id) {
    checkRefs(body);
    body = planChecks(kind, { ...body }, null, now);
    if (kind === "lab-samples" && body.code && db.labSamples.some((m) => norm(m.code) === norm(body.code))) fail(422, `Ya existe la muestra ${body.code}`);
    const { revisionNote, ...fields } = body;
    if (kind === "clients") assertName(fields.name);
    if (kind === "purchase-orders" || kind === "billing") inherit(fields);
    const rec = { ...def.defaults, ...fields, id: newId(), createdAt: now, updatedAt: now };
    if (kind === "clients" && !rec.source) rec.source = "alta";
    if (kind === "lab-samples") rec.serviceIds = fields.serviceIds ?? [], rec.source ||= "alta en el expediente";
    if (kind === "reports") {
      Object.assign(rec, { serviceIds: fields.serviceIds ?? [], sampleIds: fields.sampleIds ?? [], revisions: [] });
      if (rec.status === "enviado" && !rec.sentAt) rec.sentAt = now;
      if (rec.status) rec.revisions.push({ id: ++evSeq, status: rec.status, note: revisionNote ?? "", byRole: role, at: now });
    }
    if (kind === "comments") Object.assign(rec, { at: rec.at ?? now, byRole: role });
    logChanges({ id: rec.id }, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== "")), "alta", now, def.entity);
    list.push(rec);
    if (rec.serviceIds?.length) refreshCaches(rec.serviceIds, halves, source, now);
    if (kind === "evaluations") evalLink(rec);
    if (kind === "purchase-orders" && rec.quoteId) {
      syncQuotePo(rec.quoteId, now);
      if (rec.status !== "cancelada") onPurchaseOrderReceived(rec.quoteId, rec.number, rec.receivedAt ?? now, now);
    }
    changed();
    return ok(clone(rec), 201);
  }
  const rec = list.find((x) => x.id === id) ?? fail(404, `${def.name}: no se encontró`);
  if (method === "DELETE" && kind === "clients") {
    const used = [db.quotes, db.samples, db.contacts, db.purchaseOrders, db.billing, db.comments].some((l) => l.some((x) => x.clientId === id));
    if (used) fail(422, "El cliente tiene cotizaciones, servicios, contactos u otros registros; no se puede quitar");
  }
  if (method === "DELETE" && kind === "equipment" && db.schedule.some((x) => x.equipmentId === id)) fail(422, "El equipo tiene actividades programadas; márcalo como «Dado de baja» en lugar de quitarlo");
  if (method === "DELETE" && kind === "standards" && db.serviceCatalog.some((x) => x.standardId === id)) fail(422, "La norma está en el catálogo de servicios; márcala como inactiva en lugar de quitarla");
  if (method === "DELETE") {
    const snapshot = Object.fromEntries(Object.keys(def.defaults).map((k) => [k, rec[k]]).filter(([, v]) => v !== "" && v !== null));
    changeLog.push({ id: ++changeSeq, entity: def.entity, entityId: id, field: "eliminado", oldValue: JSON.stringify(snapshot), newValue: null, byRole: role, source: "baja", at: now });
    db[def.coll] = list.filter((x) => x !== rec);
    if (kind === "lab-samples") {
      db.specimens = db.specimens.filter((x) => x.labSampleId !== id);
      for (const r of db.reports) r.sampleIds = r.sampleIds.filter((x) => x !== id);
      for (const x of [...db.evaluations, ...db.documents]) if (x.labSampleId === id) x.labSampleId = null;
    }
    if (kind === "reports") for (const d of db.documents) if (d.reportId === id) d.reportId = null;
    if (kind === "schedule") for (const x of db.schedule) if (x.dependsOn === id) x.dependsOn = null;
    if (kind === "lab-samples") for (const x of db.schedule) if (x.labSampleId === id) x.labSampleId = null;
    if (kind === "contacts") for (const q of db.quotes) if (q.contactId === id) q.contactId = null;
    if (kind === "clients") for (const x of [...db.documents, ...db.labSamples]) if (x.clientId === id) x.clientId = null;
    if (kind === "purchase-orders") {
      for (const b of db.billing) if (b.purchaseOrderId === id) b.purchaseOrderId = null;
      if (rec.quoteId) syncQuotePo(rec.quoteId, now);
    }
    if (rec.serviceIds?.length) refreshCaches(rec.serviceIds, halves, source, now);
    changed();
    return noContent();
  }
  checkRefs(kind === "evaluations" ? { ...body, serviceId: body.serviceId ?? rec.serviceId } : body);
  body = planChecks(kind, { ...body }, rec, now);
  if (kind === "lab-samples" && body.code && norm(body.code) !== norm(rec.code) && db.labSamples.some((m) => norm(m.code) === norm(body.code))) fail(422, `Ya existe la muestra ${body.code}`);
  const { revisionNote, ...fields } = body;
  if (kind === "reports" && fields.status === "enviado" && rec.status !== "enviado" && !fields.sentAt && !rec.sentAt) fields.sentAt = now;
  if (kind === "clients" && fields.name && norm(fields.name) !== norm(rec.name)) assertName(fields.name, id);
  if (kind === "billing" && fields.purchaseOrderId && fields.quoteId === undefined) inherit(fields);
  const before = [...(rec.serviceIds ?? [])];
  const prev = { ...rec };
  logChanges(rec, fields, "edición", now, def.entity);
  if (kind === "reports" && fields.status !== undefined && fields.status !== rec.status) rec.revisions.push({ id: ++evSeq, status: fields.status, note: revisionNote ?? "", byRole: role, at: now });
  Object.assign(rec, fields, kind === "comments" ? {} : { updatedAt: now });
  if (kind === "lab-samples" || kind === "reports") refreshCaches([...before, ...(rec.serviceIds ?? [])], halves, source, now);
  if (kind === "evaluations") evalLink(rec);
  if (kind === "clients" && fields.name !== undefined && fields.name !== prev.name) {
    for (const x of [...db.quotes, ...db.samples, ...db.labSamples]) {
      if (x.clientId !== id || x.client === fields.name) continue;
      logChanges(x, { client: fields.name }, "nombre del cliente", now, db.quotes.includes(x) ? "quote" : db.samples.includes(x) ? "sample" : "lab_sample");
      x.client = fields.name;
    }
  }
  if (kind === "purchase-orders") {
    for (const qid of new Set([prev.quoteId, rec.quoteId].filter(Boolean))) syncQuotePo(qid, now);
    if (rec.quoteId && rec.quoteId !== prev.quoteId && rec.status !== "cancelada") onPurchaseOrderReceived(rec.quoteId, rec.number, rec.receivedAt ?? now, now);
  }
  changed();
  return ok(clone(rec));
}

/** Documentos: en el demo el archivo se guarda en el navegador (se pierde al salir). */
function documents(id, method, body, headers, now) {
  if (method === "POST") {
    const upload = headers.upload === "1";
    const t = { quoteId: body.quoteId || null, serviceId: body.serviceId || null, labSampleId: body.labSampleId || null, reportId: body.reportId || null };
    if (!t.quoteId && !t.serviceId && !t.labSampleId && !t.reportId) fail(422, "Indica a qué se adjunta el documento");
    if (upload && body.file.size > cat.maxDocumentBytes) fail(413, "El archivo pasa de 10 MB");
    if (!upload && !/^https?:\/\//.test(body.url ?? "")) fail(422, "El enlace debe empezar con https://");
    const doc = {
      id: newId(), ...t, category: body.category || "otro", name: body.name, note: body.note ?? "", byRole: role, createdAt: now,
      mime: upload ? body.file.type || "application/octet-stream" : "", size: upload ? body.file.size : 0, url: upload ? "" : body.url,
      blob: upload ? body.file : null,
    };
    logChanges({ id: doc.id }, { documento: doc.name }, "alta", now, "document");
    db.documents.push(doc);
    changed();
    return ok(clone(doc), 201);
  }
  const doc = db.documents.find((x) => x.id === id) ?? fail(404, "Documento no encontrado");
  if (method === "DELETE") {
    changeLog.push({ id: ++changeSeq, entity: "document", entityId: id, field: "documento", oldValue: doc.name, newValue: null, byRole: role, source: "baja", at: now });
    db.documents = db.documents.filter((x) => x !== doc);
    changed();
    return noContent();
  }
  return ok(clone(doc));
}
