// Expediente de la cotización: todo lo comercial, administrativo y técnico de una cotización en un
// panel con pestañas (Resumen, Partidas y servicios, Muestras y probetas, Evaluaciones, Informes,
// Documentos e Historial). Se abre en un panel lateral sin perder la tabla y tiene vista completa.
import { businessDaysBetween } from "/business-days.js";
import {
  $, activityMs, activityTypeOf, ago, api, apiUpload, canWrite, deleteBlock, esc, fmtHours, fmtTs, fromLocalInput, mutate,
  openSheet, optName, pbarHtml, quoteStatusOf, redrawSheet, registerSheet, sheetOpen, showNotice, stageOf, state, tagHtml, testDatalist,
  timelineHtml, toLocalInput, whenInput, whenValue,
} from "./core.js";
import { stageTone } from "./fields.js";
import { quoteRollup } from "./model.js";
import { isExpired, lastContactOf, quoteDates, stageInfo } from "./commercial-model.js";
import { readQuotePdf } from "./pdf-quote.js";
import { AWAITING, adminSpan, followUpDue, samplesOf, testRow } from "./quotes.js";

const TABS = [
  ["resumen", "Resumen"],
  ["partidas", "Partidas y servicios"],
  ["muestras", "Muestras y probetas"],
  ["evaluaciones", "Evaluaciones"],
  ["informes", "Informes"],
  ["documentos", "Documentos"],
  ["historial", "Historial"],
];

const byItem = (a, b) => String(a.itemNo || "~").padStart(6, "0").localeCompare(String(b.itemNo || "~").padStart(6, "0")) || String(a.createdAt).localeCompare(String(b.createdAt));
export const money = (n, cur) => (n === null || n === undefined ? "" : `${Number(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? " " + cur : ""}`);
const svcLabel = (s) => [s.itemNo && `Partida ${s.itemNo}`, s.test || s.description?.slice(0, 50) || "Servicio"].filter(Boolean).join(" · ");

/** Todo lo que cuelga de la cotización. */
export function dossier(q) {
  const services = samplesOf(q).sort(byItem);
  const sids = new Set(services.map((s) => s.id));
  const labSamples = state.labSamples.filter((m) => m.quoteId === q.id || m.serviceIds.some((id) => sids.has(id)));
  const mids = new Set(labSamples.map((m) => m.id));
  const reports = state.reports.filter((r) => r.quoteId === q.id || r.serviceIds.some((id) => sids.has(id)));
  const rids = new Set(reports.map((r) => r.id));
  const evaluations = state.evaluations.filter((e) => sids.has(e.serviceId));
  const evalsBy = new Map(services.map((s) => [s.id, evaluations.filter((e) => e.serviceId === s.id)]));
  return {
    services,
    labSamples,
    specimens: state.specimens.filter((x) => mids.has(x.labSampleId)),
    reports,
    evaluations,
    documents: state.documents.filter((d) => d.quoteId === q.id || sids.has(d.serviceId) || mids.has(d.labSampleId) || rids.has(d.reportId)),
    comments: state.comments.filter((c) => c.quoteId === q.id || sids.has(c.serviceId)),
    rollup: quoteRollup(state.catalog, state.settings, q, services, evalsBy),
  };
}

// --- Controles de formulario genéricos --------------------------------------------------------------
// Cada formulario con data-rec="tipo" y data-id se guarda solo al terminar cada campo (PATCH); sin
// data-id es un alta que se guarda con su botón (POST). Los campos llevan data-k (campo) y data-t (tipo).

const dis = () => (canWrite() ? "" : "disabled");

export function control(rec, key, type, opts = {}) {
  const v = rec?.[key];
  const a = `data-k="${key}" data-t="${type}" aria-label="${esc(opts.label ?? key)}" ${dis()}`;
  if (type === "long") return `<textarea ${a} rows="${opts.rows ?? 2}" maxlength="${opts.max ?? 2000}">${esc(v ?? "")}</textarea>`;
  if (type === "number" || type === "int") return `<input ${a} type="number" min="0" step="${type === "int" ? 1 : "any"}" value="${esc(v ?? "")}">`;
  if (type === "day") return `<input ${a} type="date" value="${esc(v ?? "")}">`;
  if (type === "bool") return `<input ${a} type="checkbox" ${v ? "checked" : ""}>`;
  if (type === "time") return `<input ${a} type="time" value="${esc(v ?? "")}">`;
  if (type === "date") return `<input ${a} type="datetime-local" value="${toLocalInput(v)}">`;
  if (type === "enum" || type === "ref") {
    const list = opts.options ?? state.catalog[opts.list] ?? [];
    const blank = opts.blank === false ? "" : `<option value="">${esc(opts.blankLabel ?? "Sin dato")}</option>`;
    return `<select ${a}>${blank}${list.map((o) => `<option value="${esc(o.key)}" ${o.key === (v ?? "") ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>`;
  }
  if (type === "ids") {
    const on = new Set(v ?? []);
    const list = opts.options ?? [];
    return `<fieldset class="checks ids" ${a}><legend>${esc(opts.label ?? "")}</legend>${
      list.length ? list.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.key)}" ${on.has(o.key) ? "checked" : ""} ${dis()}> ${esc(o.name)}</label>`).join("") : '<span class="note">Sin opciones</span>'
    }</fieldset>`;
  }
  return `<input ${a} type="text" maxlength="${opts.max ?? 200}" value="${esc(v ?? "")}" ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ""}>`;
}

/** Campo con su etiqueta. */
export const field = (rec, key, label, type = "text", opts = {}) =>
  type === "ids" ? `<div class="full">${control(rec, key, type, { ...opts, label })}</div>`
  : type === "bool" ? `<label class="check ${opts.full ? "full" : ""}">${control(rec, key, type, { ...opts, label })} ${esc(label)}</label>`
  : `<label class="${opts.full ? "full" : ""}">${esc(label)}${control(rec, key, type, { ...opts, label })}</label>`;

function readControl(el) {
  const t = el.dataset.t;
  if (t === "ids") return [...el.querySelectorAll("input:checked")].map((i) => i.value);
  if (t === "bool") return el.checked;
  const raw = el.value;
  if (t === "date") return fromLocalInput(raw);
  if (t === "day") return raw || null;
  if (t === "number") return raw === "" ? null : Number(raw);
  if (t === "int") return raw === "" ? null : Math.round(Number(raw));
  if (t === "enum") return raw;
  if (t === "time") return raw;
  if (t === "ref") return raw || null;
  return raw.trim();
}

const readForm = (form) => Object.fromEntries([...form.querySelectorAll("[data-k]")].map((el) => [el.dataset.k, readControl(el)]));
const same = (a, b) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a ?? null) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b ?? null);
const blankish = (v) => v === "" || v === null || v === undefined;

const COLLECTION = {
  "lab-samples": "labSamples", specimens: "specimens", evaluations: "evaluations", reports: "reports", comments: "comments",
  quotes: "quotes", samples: "samples", clients: "clients", contacts: "contacts", "purchase-orders": "purchaseOrders", billing: "billing",
  equipment: "equipment", schedule: "schedule", tasks: "tasks", standards: "standards", "service-catalog": "serviceCatalog",
};
const recordOf = (kind, id) => state[COLLECTION[kind]]?.find((x) => x.id === id);

document.addEventListener("submit", async (e) => {
  const form = e.target.closest?.("#sheetHost form[data-rec]");
  if (!form) return;
  e.preventDefault();
  if (!canWrite()) return;
  const kind = form.dataset.rec;
  const values = readForm(form);
  const msg = form.querySelector(".msg");
  if (form.dataset.id) {
    const cur = recordOf(kind, form.dataset.id) ?? {};
    const body = Object.fromEntries(Object.entries(values).filter(([k, v]) => k !== "revisionNote" && !same(v, blankish(cur[k]) && blankish(v) ? v : cur[k])));
    if (kind === "reports" && body.status !== undefined && values.revisionNote) body.revisionNote = values.revisionNote;
    if (!Object.keys(body).length) return;
    const res = await mutate(() => api(`/${kind}/${form.dataset.id}`, { method: "PATCH", body }));
    if (msg) msg.textContent = res ? "Guardado" : "";
  } else {
    const fixed = JSON.parse(form.dataset.fixed || "{}");
    const body = { ...fixed, ...Object.fromEntries(Object.entries(values).filter(([, v]) => !blankish(v) && !(Array.isArray(v) && !v.length))) };
    const res = await mutate(() => api(`/${kind}`, { method: "POST", body }));
    if (res && form.dataset.openAs) openSheet(form.dataset.openAs, res.data.id);
    else if (res) redrawSheet();
  }
});

// Quitar registros (dos clics: el primero pide confirmar).
document.addEventListener("click", async (e) => {
  const b = e.target.closest("#sheetHost [data-rec-del]");
  if (!b) return;
  if (!b.dataset.armed) {
    b.dataset.armed = "1";
    b.textContent = "¿Seguro? Quitar";
    b.classList.add("danger");
    return;
  }
  const [kind, id] = b.dataset.recDel.split(":");
  const path = kind === "documents" ? `/documents/${id}` : `/${kind}/${id}`;
  if (await mutate(() => api(path, { method: "DELETE" }))) redrawSheet();
});

export const saveNote = () => (canWrite() ? '<p class="autosave-note full">Se guarda solo al terminar cada campo. <b class="msg" role="status"></b></p>' : "");
export const delBtn = (kind, id, what) => (canWrite() ? `<button type="button" class="link small" data-rec-del="${kind}:${esc(id)}">Quitar ${esc(what)}</button>` : "");

// --- Panel ---------------------------------------------------------------------------------------

registerSheet("quote", (open) => {
  if (!open.id) return newQuote(open);
  const q = state.quotes.find((x) => x.id === open.id);
  if (!q) return null;
  const d = dossier(q);
  const tab = open.tab ?? open.opts.tab ?? "resumen";
  const r = d.rollup;
  const counts = { partidas: d.services.length, muestras: d.labSamples.length, evaluaciones: d.evaluations.length, informes: d.reports.length, documentos: d.documents.length };
  const sub = `<div class="dossier-head">
      <div class="row">${tagHtml("techStatuses", r.techStatus, "")}${tagHtml("docStatuses", r.docStatus, "")}
        ${r.materialStatus ? tagHtml("materialStatuses", r.materialStatus) : ""}${r.poStatus ? tagHtml("poStatuses", r.poStatus) : ""}${r.paymentStatus ? tagHtml("paymentStatuses", r.paymentStatus) : ""}
        <span class="tag t-${esc(stageInfo(state.catalog, q.stage)?.tone ?? "idle")}">${esc(stageInfo(state.catalog, q.stage)?.name ?? q.stage)}</span></div>
      <div class="progress4">
        <span>Técnico ${pbarHtml(r.techProgress, "Avance técnico")}</span>
        <span>Documental ${pbarHtml(r.docProgress, "Avance documental")}</span>
        <span>Administrativo ${pbarHtml(r.adminProgress, "Avance administrativo")}</span>
        <span>Partidas ${pbarHtml(r.itemsProgress, "Partidas con la evaluación terminada")} <small>${r.itemsDone}/${r.total}</small></span>
      </div></div>`;
  const view = { resumen, partidas, muestras, evaluaciones, informes, documentos, historial }[tab] ?? resumen;
  const out = view(q, d, open);
  return {
    label: "Expediente de cotización",
    title: `${q.number || "Sin número"}${q.client ? " · " + q.client : ""}`,
    sub,
    wide: true,
    tabs: TABS.map(([key, label]) => ({ key, label, n: counts[key] })),
    tab,
    body: out.body,
    bind: out.bind,
  };
});

/** Abrir el expediente en una pestaña (desde otras vistas). */
export const openDossier = (id, tab = "resumen") => openSheet("quote", id, { tab });

// --- Resumen -------------------------------------------------------------------------------------

function resumen(q, d) {
  const r = d.rollup;
  const due = followUpDue(q);
  const awaiting = AWAITING.includes(q.status);
  const stages = state.catalog.commercialStages;
  const stage = stageInfo(state.catalog, q.stage);
  const path = ["solicitud", "elaboracion", "enviada", "seguimiento", "negociacion", "aceptada", "pendiente_oc", "oc_recibida"];
  const nextKey = stage?.group === "cerrada" ? null : path[path.indexOf(q.stage) + 1] ?? null;
  const next = nextKey ? stageInfo(state.catalog, nextKey) : null;
  const span = adminSpan(q);
  const acts = state.activities.filter((a) => a.quoteId === q.id);
  const actMs = acts.reduce((t, a) => t + activityMs(a), 0);
  const dates = quoteDates(state.catalog, q);
  const client = state.clients.find((c) => c.id === q.clientId);
  const contacts = state.contacts.filter((c) => c.clientId === q.clientId);
  const contact = contacts.find((c) => c.id === q.contactId);
  const pos = state.purchaseOrders.filter((p) => p.quoteId === q.id);
  const bills = state.billing.filter((b) => b.quoteId === q.id);
  const sumOf = (kind) => bills.filter((b) => b.kind === kind).reduce((t, b) => t + (b.amount ?? 0), 0);
  const expired = isExpired(state.catalog, q);
  const lastContact = lastContactOf(q, state.comments, state.activities);
  const del = deleteBlock(q.number || "esta cotización", () => api(`/quotes/${q.id}`, { method: "DELETE" }));
  const facts = [
    ["Cliente", client ? `<button class="link" data-open="client" data-id="${esc(client.id)}">${esc(client.name)}</button>` : esc(q.client || "–")],
    ["Contacto", esc([contact?.name || q.contact, contact?.email || q.contactEmail].filter(Boolean).join(" · ") || "–")],
    ["Consultor responsable", esc(q.consultant || q.salesRep || "–")],
    ["Número de cotización", esc(q.number || "–")],
    ["Solicitud", esc(fmtTs(dates.requested, "–"))],
    ["Elaboración", esc(fmtTs(dates.elaborated, "–"))],
    ["Envío", esc(fmtTs(dates.sent, "–"))],
    ["Vigencia", esc(q.validUntil ? fmtTs(q.validUntil) : "–") + (expired ? ' <span class="tag t-blocked">Vencida</span>' : "")],
    ["Aceptación", esc(fmtTs(dates.accepted, "–"))],
    ["Importe total", esc(money(q.amount, q.currency) || "–")],
    ["Importe aceptado", esc(money(q.amountAccepted, q.currency) || "–")],
    ["Probabilidad", esc(q.probability !== null && q.probability !== undefined ? q.probability + " %" : "–")],
    ["Orden de compra", esc([q.poNumber, q.poReceivedAt && "llegó " + fmtTs(q.poReceivedAt)].filter(Boolean).join(" · ") || "–")],
    ["Facturado / pagado", esc(bills.length ? `${money(sumOf("factura"), q.currency)} / ${money(sumOf("pago"), q.currency)}` : "–")],
    ["Estado financiero", tagHtml("paymentStatuses", r.paymentStatus, "–")],
    ["Último contacto", esc(fmtTs(lastContact, "–"))],
    ["Próximo seguimiento", esc(q.nextFollowUpOn ? fmtTs(q.nextFollowUpOn) : "–")],
    ["Fecha compromiso", esc(r.dueOn ? fmtTs(r.dueOn) : "–")],
    ["Próxima acción", esc(r.nextAction || "–")],
  ];
  const clientOpts = state.clients.map((c) => ({ key: c.id, name: c.name }));
  const contactOpts = contacts.map((c) => ({ key: c.id, name: [c.name, c.role].filter(Boolean).join(" · ") }));
  const poForm = (p) => `<details class="rec-item" ${sheetOpen()?.openRec === p.id ? "open" : ""} data-rec-id="${esc(p.id)}">
      <summary><b>${esc(p.number || "OC sin número")}</b> ${tagHtml("purchaseOrderStatuses", p.status)}
        <span class="note">${esc([p.receivedAt && "llegó " + fmtTs(p.receivedAt), money(p.amount, p.currency)].filter(Boolean).join(" · "))}</span></summary>
      <form class="grid three" data-rec="purchase-orders" data-id="${esc(p.id)}" data-autosave="change">
        ${field(p, "number", "Número de OC")}${field(p, "receivedAt", "Llegada", "date")}${field(p, "status", "Estado", "enum", { list: "purchaseOrderStatuses", blank: false })}
        ${field(p, "amount", "Importe", "number")}${field(p, "currency", "Moneda")}
        ${field(p, "notes", "Notas", "long", { full: true })}
        ${p.source ? `<p class="note full">Origen: ${esc(p.source)}</p>` : ""}${saveNote()}
      </form><div class="row end">${delBtn("purchase-orders", p.id, "orden de compra")}</div></details>`;
  const billRow = (b) => `<form class="grid three" data-rec="billing" data-id="${esc(b.id)}" data-autosave="change" aria-label="${esc(optName("billingKinds", b.kind))} ${esc(b.number)}">
      ${field(b, "kind", "Tipo", "enum", { list: "billingKinds", blank: false })}${field(b, "number", "Folio o referencia")}${field(b, "at", "Fecha", "date")}
      ${field(b, "amount", "Importe", "number")}${field(b, "currency", "Moneda")}
      ${field(b, "purchaseOrderId", "Orden de compra", "enum", { options: pos.map((p) => ({ key: p.id, name: p.number || "OC sin número" })), blankLabel: "Sin OC" })}
      <div class="row end full">${delBtn("billing", b.id, "registro")}</div></form>`;
  const body = `
    <div class="row"><span class="note">Etapa comercial: <span class="tag t-${esc(stage?.tone ?? "idle")}">${esc(stage?.name ?? q.stage)}</span> desde hace ${esc(ago(q.statusSince))}</span></div>
    ${due !== null ? `<p class="remind"><span>${q.nextFollowUpOn && q.nextFollowUpOn <= new Date().toISOString().slice(0, 10) ? "Hoy toca el seguimiento programado." : `Lleva <b>${due} días</b> sin seguimiento.`} Contacta al cliente y regístralo aquí.</span></p>` : ""}
    ${expired ? `<p class="remind"><span>La vigencia terminó el ${esc(fmtTs(q.validUntil))} y el cliente no ha respondido. Renuévala o márcala como Vencida.</span></p>` : ""}
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
    ${canWrite() ? `<div class="sec"><h4>Cambiar etapa comercial</h4><div class="row">
      ${awaiting ? `<button class="primary" id="qFollowBtn">Registrar seguimiento</button>` : ""}
      ${next ? `<button class="${awaiting ? "" : "primary"}" id="qNextBtn">Pasar a ${esc(next.name)}</button>` : ""}
      <select id="qStatusSel" aria-label="Elegir etapa">${stages.map((s) => `<option value="${s.key}" ${s.key === q.stage ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
      <button id="qSetBtn">Mover</button></div>
      <div class="grid">
        ${whenInput("qAt", "Fecha y hora del cambio")}
        <label>Nota<input id="qNota" aria-label="Nota del cambio" maxlength="500" placeholder="Opcional (ej. cliente pidió ajuste de precio)"></label>
      </div>
      <p class="note">Si fue otro día, cambia la fecha antes de mover. Las fechas ya registradas se corrigen en el Historial. Al pasar a Aceptada, Pendiente de OC u OC recibida se crean solos los servicios de las partidas que todavía no tienen uno.</p></div>` : ""}
    <div class="sec"><h4>Seguimiento comercial</h4>
    <form class="grid" data-rec="quotes" data-id="${esc(q.id)}" data-autosave="change">
      ${field(q, "clientId", "Ficha del cliente", "enum", { options: clientOpts, blankLabel: "Sin ficha (se crea con el nombre)" })}
      ${field(q, "contactId", "Contacto", "enum", { options: contactOpts, blankLabel: contacts.length ? "Sin elegir" : "El cliente no tiene contactos" })}
      ${field(q, "contactEmail", "Correo del contacto")}
      ${field(q, "requestedAt", "Fecha de solicitud", "date")}${field(q, "sentAt", "Fecha de envío", "date")}
      ${field(q, "validUntil", "Vigencia", "day")}
      ${field(q, "subtotal", "Importe antes de impuestos", "number")}${field(q, "discount", "Descuentos", "number")}
      ${field(q, "probability", "Probabilidad (%)", "int")}${field(q, "nextFollowUpOn", "Próxima fecha de seguimiento", "day")}
      ${field(q, "clientResponse", "Respuesta del cliente", "long", { full: true })}
      ${field(q, "rejectReason", "Motivo de rechazo", "text", { full: true, max: 500 })}
      ${saveNote()}
    </form></div>
    <div class="sec"><h4>Órdenes de compra (${pos.length})</h4>
      ${pos.map(poForm).join("") || '<p class="note">Sin órdenes de compra registradas.</p>'}
      ${canWrite() ? `<form class="grid three" data-rec="purchase-orders" data-fixed='${esc(JSON.stringify({ quoteId: q.id }))}'>
        ${field({}, "number", "Número de OC")}${field({}, "receivedAt", "Llegada", "date")}${field({}, "amount", "Importe", "number")}
        <div class="row full"><button type="submit">Registrar orden de compra</button>
          <span class="note">Al registrarla, la cotización pasa a "Orden de compra recibida" y sus servicios que la esperaban siguen a "Pendiente de material".</span></div></form>` : ""}
    </div>
    <div class="sec"><h4>Facturas y pagos (${bills.length})</h4>
      ${bills.map(billRow).join("") || '<p class="note">Sin facturas ni pagos registrados.</p>'}
      ${canWrite() ? `<form class="grid three" data-rec="billing" data-fixed='${esc(JSON.stringify({ quoteId: q.id }))}'>
        ${field({ kind: "factura" }, "kind", "Tipo", "enum", { list: "billingKinds", blank: false })}${field({}, "number", "Folio o referencia")}${field({}, "amount", "Importe", "number")}
        ${field({}, "at", "Fecha", "date")}
        <div class="row end full"><button type="submit">Agregar</button></div></form>` : ""}
    </div>
    <div class="sec"><h4>Datos de la cotización</h4>
    <form class="grid" id="quoteForm" data-autosave="change">
      <label>Número de cotización<input id="q_number" value="${esc(q.number)}" ${dis()}></label>
      <label>Vendedor<input id="q_salesRep" value="${esc(q.salesRep)}" ${dis()}></label>
      <label class="full">Cliente<input id="q_client" value="${esc(q.client)}" ${dis()}></label>
      <label>Contacto<input id="q_contact" maxlength="200" value="${esc(q.contact)}" ${dis()}></label>
      <label>Consultor responsable<input id="q_consultant" maxlength="100" value="${esc(q.consultant)}" ${dis()}></label>
      <label>Importe cotizado<input id="q_amount" type="number" min="0" step="any" value="${esc(q.amount ?? "")}" ${dis()}></label>
      <label>Importe aceptado<input id="q_amountAccepted" type="number" min="0" step="any" value="${esc(q.amountAccepted ?? "")}" ${dis()}></label>
      <label>Moneda<input id="q_currency" maxlength="10" placeholder="MXN" value="${esc(q.currency)}" ${dis()}></label>
      <label>Número de orden de compra<input id="q_poNumber" maxlength="60" value="${esc(q.poNumber)}" ${dis()} ${pos.length ? 'readonly title="Se toma de las órdenes de compra registradas"' : ""}></label>
      <label>Llegada de la orden de compra<input id="q_poReceivedAt" type="datetime-local" value="${toLocalInput(q.poReceivedAt)}" ${dis()} ${pos.length ? 'readonly title="Se toma de las órdenes de compra registradas"' : ""}></label>
      <label>Aceptación del cliente<input id="q_acceptedAt" type="datetime-local" value="${toLocalInput(q.acceptedAt)}" ${dis()}></label>
      <label class="full">Próxima acción<input id="q_nextAction" maxlength="300" value="${esc(q.nextAction)}" ${dis()}></label>
      ${q.tests ? `<label class="full">Pruebas solicitadas (texto anterior a las partidas)<textarea id="q_tests" rows="2" ${dis()}>${esc(q.tests)}</textarea></label>` : ""}
      <label class="full">Notas<textarea id="q_notes" rows="2" ${dis()}>${esc(q.notes ?? "")}</textarea></label>
      ${canWrite() ? `<p class="autosave-note full">Los cambios se guardan solos al terminar cada campo. <b id="qSaveMsg" role="status"></b></p>` : ""}
    </form></div>
    <div class="sec"><h4>Tiempo administrativo</h4>
      <p class="note">${span.to
        ? `De la cotización a la entrega de probetas al consultor: <b>${businessDaysBetween(new Date(span.from), new Date(span.to))} días hábiles</b>.`
        : `Abierta hace ${esc(ago(span.from))}; sus probetas todavía no llegan al consultor.`}
        Tiempo que registraste en esta cotización: <b>${fmtHours(actMs)}</b>.</p></div>
    ${del.html}`;
  const bind = () => {
    del.bind();
    const moveTo = async (stage) => {
      const note = ($("qNota")?.value || "").trim();
      const at = whenValue("qAt");
      document.activeElement?.blur();
      const res = await mutate(() => api(`/quotes/${q.id}/status-changes`, { method: "POST", body: { stage, note: note || undefined, at } }));
      const n = res?.meta?.servicesCreated;
      if (n) showNotice(`Se ${n === 1 ? "creó 1 servicio" : `crearon ${n} servicios`} en el Control maestro con las partidas de la cotización.`);
    };
    if ($("qNextBtn")) $("qNextBtn").onclick = () => moveTo(next.key);
    if ($("qFollowBtn")) $("qFollowBtn").onclick = () => moveTo(q.stage === "negociacion" ? "negociacion" : "seguimiento");
    if ($("qSetBtn")) $("qSetBtn").onclick = () => $("qStatusSel").value !== q.stage && moveTo($("qStatusSel").value);
    for (const det of document.querySelectorAll("#sheetHost details.rec-item")) {
      det.addEventListener("toggle", () => { if (det.open) sheetOpen().openRec = det.dataset.recId; });
    }
    $("quoteForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!canWrite()) return;
      const body = {};
      for (const k of ["number", "salesRep", "client", "tests", "notes", "contact", "consultant", "currency", "poNumber", "nextAction"]) if ($("q_" + k)) body[k] = $("q_" + k).value.trim();
      for (const k of ["amount", "amountAccepted"]) body[k] = $("q_" + k).value === "" ? null : Number($("q_" + k).value);
      body.poReceivedAt = fromLocalInput($("q_poReceivedAt").value);
      body.acceptedAt = fromLocalInput($("q_acceptedAt").value);
      for (const [k, v] of Object.entries(body)) if (same(v, blankish(q[k]) && blankish(v) ? v : q[k])) delete body[k];
      if (!Object.keys(body).length) return;
      const res = await mutate(() => api(`/quotes/${q.id}`, { method: "PATCH", body }));
      if (res && $("qSaveMsg")) $("qSaveMsg").textContent = "Guardado";
    });
  };
  return { body, bind };
}

// --- Partidas y servicios ----------------------------------------------------------------------------

function partidas(q, d) {
  const taken = new Set(d.services.filter((s) => s.quoteId === q.id).map((s) => String(s.itemNo)));
  const missing = (q.items ?? []).map((_, i) => i + 1).filter((n) => !taken.has(String(n)));
  const byNo = new Map();
  for (const s of d.services) byNo.set(s.itemNo || "", [...(byNo.get(s.itemNo || "") ?? []), s]);
  const svcRow = (s) => {
    const p = progressRow(s);
    return `<tr><td>${esc(s.itemNo || "–")}</td>
      <td><button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(s.test || s.description?.slice(0, 60) || "Servicio")}</button>
        <div class="note">${esc([s.standard, s.code && "ID " + s.code, s.reportNo && "Informe " + s.reportNo].filter(Boolean).join(" · "))}</div></td>
      <td>${esc(s.consultant || "–")}</td>
      <td><span class="tag t-${stageTone(s.stage)}">${esc(stageOf(s.stage)?.name ?? s.stage)}</span></td>
      <td>${p}</td><td>${esc(s.dueOn ? fmtTs(s.dueOn) : "–")}</td></tr>`;
  };
  const body = `
    <div class="sec"><h4>Partidas de la cotización</h4>
      ${canWrite() ? `<div class="row"><button type="button" id="qiPdfBtn">Importar desde PDF</button><input type="file" accept="application/pdf" data-quote-pdf hidden>
        <span class="note">Lee el número, la fecha, la empresa y las partidas de la cotización.</span></div>` : ""}
      <div id="qItems"></div>
      ${canWrite() ? `<div class="grid item-add">
          <label class="full">Prueba de la partida<input id="qi_test" list="testList" maxlength="200" placeholder="Elige de la lista o escríbela"></label>
          ${testDatalist()}
          <label>Cantidad<input id="qi_qty" type="number" min="1" max="9999" value="1"></label>
          <div class="row end"><button type="button" id="qiAdd">Agregar partida</button></div>
        </div>
        <p class="note" id="qiMsg" role="status"></p>` : ""}
      ${canWrite() && missing.length ? `<div class="callout"><span>${missing.length === 1 ? "La partida " + missing[0] + " no tiene" : `${missing.length} partidas no tienen`} servicio en seguimiento.</span>
        <button class="primary" id="qGenServices">Crear ${missing.length === 1 ? "su servicio" : `sus ${missing.length} servicios`}</button></div>
        <p class="note">Se crea un servicio por partida con su prueba y cantidad. Empieza en "${q.poReceivedAt || q.stage === "oc_recibida" ? "Pendiente de material" : "Pendiente de orden de compra"}".</p>` : ""}
    </div>
    <div class="sec"><h4>Servicios en seguimiento (${d.services.length})</h4>
      ${d.services.length ? `<div class="tbl-scroll"><table class="dtable"><thead><tr><th>Partida</th><th>Servicio</th><th>Responsable</th><th>Etapa</th><th>Avance técnico</th><th>Compromiso</th></tr></thead>
        <tbody>${[...byNo.values()].flat().map(svcRow).join("")}</tbody></table></div>` : `<p class="note">Todavía no hay servicios. Créalos desde las partidas o agrega uno aquí.</p>`}
      ${canWrite() ? `<form class="grid" id="qTestForm">
          <label class="full">Prueba<input id="qt_test" list="testList" maxlength="200" required placeholder="Elige de la lista o escríbela"></label>
          <label>Consultor<input id="qt_consultant" maxlength="100" placeholder="Vacío si la haces tú"></label>
          <label>Muestra<input id="qt_code" maxlength="40" placeholder="Opcional"></label>
          <div class="row full"><button class="primary" type="submit">Agregar prueba</button><button type="button" id="qAddSample">Agregar con todos los datos</button></div>
        </form>
        <p class="note">Si pones otro consultor, la prueba queda como suya: registras cuándo le entregaste probetas y para cuándo prometió el reporte, y el tiempo cuenta como espera de otros.</p>` : ""}
      ${d.services.some((s) => !s.testByMe) ? `<ul class="plain tests">${d.services.filter((s) => !s.testByMe).map(testRow).join("")}</ul>` : ""}
    </div>`;
  const bind = () => {
    const items = bindItems(q, false);
    bindPdfImport(q, false, items);
    if ($("qGenServices")) $("qGenServices").onclick = () => mutate(() => api(`/quotes/${q.id}/services`, { method: "POST", body: {} }));
    if ($("qAddSample")) $("qAddSample").onclick = () => openSheet("sample", "", { quoteId: q.id });
    $("qTestForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const consultant = $("qt_consultant").value.trim();
      const mine = !consultant || /^rodrigo$/i.test(consultant);
      const body = {
        test: $("qt_test").value.trim(), code: $("qt_code").value.trim(), consultant: consultant || "Rodrigo",
        quoteId: q.id, quote: q.number, client: q.client, salesRep: q.salesRep, adminByMe: true, testByMe: mine,
      };
      await mutate(() => api("/samples", { method: "POST", body }));
    });
  };
  return { body, bind };
}

function progressRow(s) {
  const ev = state.evaluations.filter((e) => e.serviceId === s.id);
  const p = quoteRollup(state.catalog, state.settings, null, [s], new Map([[s.id, ev]]));
  return pbarHtml(p.techProgress, "Avance técnico");
}

// --- Muestras y probetas ---------------------------------------------------------------------------

function muestras(q, d) {
  const svcOpts = d.services.map((s) => ({ key: s.id, name: svcLabel(s) }));
  const sample = (m) => {
    const specs = d.specimens.filter((x) => x.labSampleId === m.id);
    const photos = d.documents.filter((x) => x.labSampleId === m.id);
    const head = [m.receipt && "Recibo " + m.receipt, m.partNumber && "N.º de parte " + m.partNumber, m.material].filter(Boolean).join(" · ");
    return `<details class="rec-item" ${sheetOpen()?.openRec === m.id ? "open" : ""} data-rec-id="${esc(m.id)}">
      <summary><b>${esc(m.code || "Sin ID")}</b> <span class="note">${esc(head)}</span>
        ${tagHtml("prepStatuses", m.prepStatus)}${tagHtml("dispositions", m.disposition)}
        <span class="note">${m.serviceIds.length} ${m.serviceIds.length === 1 ? "partida" : "partidas"}</span></summary>
      <form class="grid" data-rec="lab-samples" data-id="${esc(m.id)}" data-autosave="change">
        ${field(m, "code", "Identificación interna")}${field(m, "receipt", "Recibo de muestra")}
        ${field(m, "partNumber", "Número de parte del cliente")}${field(m, "material", "Material")}
        ${field(m, "pieces", "Cantidad recibida")}${field(m, "specimenSize", "Dimensiones")}
        ${field(m, "machining", "Maquinado", "enum", { list: "machiningOptions" })}${field(m, "prepStatus", "Estado de preparación", "enum", { list: "prepStatuses" })}
        ${field(m, "location", "Ubicación física")}${field(m, "disposition", "Disposición final", "enum", { list: "dispositions" })}
        ${field(m, "retentionUntil", "Resguardo hasta", "day")}${field(m, "disposedAt", "Devolución o scrap", "date")}
        ${field(m, "description", "Descripción", "long", { full: true })}
        ${field(m, "serviceIds", "Partidas en las que se usa", "ids", { options: svcOpts })}
        ${field(m, "notes", "Notas", "long", { full: true })}
        ${m.source ? `<p class="note full">Origen: ${esc(m.source)}</p>` : ""}
        ${saveNote()}
      </form>
      <div class="sub-sec"><h5>Probetas</h5>
        ${specs.map((x) => `<form class="grid three" data-rec="specimens" data-id="${esc(x.id)}" data-autosave="change">
            ${field(x, "label", "Lote")}${field(x, "quantity", "Cantidad", "int")}${field(x, "dimensions", "Dimensiones")}
            ${field(x, "status", "Estado", "enum", { list: "specimenStatuses" })}
            ${field(x, "serviceId", "Partida", "enum", { options: svcOpts, blankLabel: "Todas" })}
            <div class="row end">${delBtn("specimens", x.id, "lote")}</div>
          </form>`).join("") || '<p class="note">Sin probetas registradas.</p>'}
        ${canWrite() ? `<form class="grid three" data-rec="specimens" data-fixed='${esc(JSON.stringify({ labSampleId: m.id }))}'>
            ${field({}, "quantity", "Cantidad", "int")}${field({}, "dimensions", "Dimensiones")}
            ${field({}, "status", "Estado", "enum", { list: "specimenStatuses" })}
            <div class="row end full"><button type="submit">Agregar probetas</button></div></form>` : ""}
      </div>
      ${photos.length ? `<p class="note">${photos.length} documento${photos.length === 1 ? "" : "s"} o fotografía${photos.length === 1 ? "" : "s"} en la pestaña Documentos.</p>` : ""}
      <div class="row end">${delBtn("lab-samples", m.id, "muestra")}</div>
    </details>`;
  };
  const body = `
    <p class="note">Una muestra puede usarse en varias partidas sin duplicarse. El ID de muestra de cada servicio en la tabla sale de aquí.</p>
    ${d.labSamples.length ? d.labSamples.map(sample).join("") : '<p class="note">Todavía no hay muestras registradas.</p>'}
    ${canWrite() ? `<div class="sec"><h4>Agregar muestra</h4>
      <form class="grid" data-rec="lab-samples" data-fixed='${esc(JSON.stringify({ quoteId: q.id, quote: q.number, client: q.client }))}'>
        ${field({}, "code", "Identificación interna", "text", { placeholder: "M26.735" })}${field({}, "receipt", "Recibo de muestra")}
        ${field({}, "partNumber", "Número de parte")}${field({}, "material", "Material")}
        ${field({ serviceIds: d.services.length === 1 ? [d.services[0].id] : [] }, "serviceIds", "Partidas en las que se usa", "ids", { options: svcOpts })}
        <div class="row full"><button class="primary" type="submit">Agregar muestra</button></div>
      </form></div>` : ""}`;
  const bind = () => {
    for (const det of document.querySelectorAll("#sheetHost details.rec-item")) {
      det.addEventListener("toggle", () => { if (det.open) sheetOpen().openRec = det.dataset.recId; });
    }
  };
  return { body, bind };
}

// --- Evaluaciones --------------------------------------------------------------------------------

function evaluaciones(q, d) {
  const sampleName = (id) => state.labSamples.find((m) => m.id === id)?.code || "Muestra";
  const body = d.services.length ? d.services.map((s) => {
    const evs = d.evaluations.filter((e) => e.serviceId === s.id);
    const smpOpts = state.labSamples.filter((m) => m.serviceIds.includes(s.id)).map((m) => ({ key: m.id, name: m.code || "Sin ID" }));
    const missing = smpOpts.filter((o) => !evs.some((e) => e.labSampleId === o.key));
    return `<div class="sec"><h4>${esc(svcLabel(s))} <span class="tag t-${stageTone(s.stage)}">${esc(stageOf(s.stage)?.name ?? "")}</span> ${progressRow(s)}</h4>
      ${evs.map((e) => `<form class="grid three" data-rec="evaluations" data-id="${esc(e.id)}" data-autosave="change" aria-label="Evaluación ${esc(sampleName(e.labSampleId))}">
          ${field(e, "labSampleId", "Muestra", "enum", { options: smpOpts, blankLabel: "General" })}
          ${field(e, "status", "Estado", "enum", { list: "evaluationStatuses", blank: false })}
          ${field(e, "responsible", "Responsable")}${field(e, "equipment", "Equipo")}
          ${field(e, "conditioningStart", "Inicio de acondicionamiento", "date")}${field(e, "conditioningEnd", "Fin de acondicionamiento", "date")}
          ${field(e, "testStart", "Inicio del ensayo", "date")}${field(e, "testEnd", "Fin del ensayo", "date")}
          ${field(e, "observations", "Observaciones", "long", { full: true })}
          <div class="row between full">${saveNote()}${delBtn("evaluations", e.id, "evaluación")}</div>
        </form>`).join("") || '<p class="note">Sin evaluaciones: el avance de este servicio sale de su etapa.</p>'}
      ${canWrite() ? `<div class="row">
        <form data-rec="evaluations" data-fixed='${esc(JSON.stringify({ serviceId: s.id, test: s.test, responsible: s.consultant, equipment: s.equipment }))}'><button type="submit">Agregar evaluación</button></form>
        ${missing.length ? `<button type="button" data-eval-each="${esc(s.id)}">Una por muestra (${missing.length})</button>` : ""}</div>` : ""}
    </div>`;
  }).join("") : '<p class="note">Primero agrega los servicios en "Partidas y servicios".</p>';
  const bind = () => {
    for (const b of document.querySelectorAll("#sheetHost [data-eval-each]")) {
      b.onclick = async () => {
        const s = d.services.find((x) => x.id === b.dataset.evalEach);
        const evs = d.evaluations.filter((e) => e.serviceId === s.id);
        const todo = state.labSamples.filter((m) => m.serviceIds.includes(s.id) && !evs.some((e) => e.labSampleId === m.id));
        await mutate(async () => {
          for (const m of todo) await api("/evaluations", { method: "POST", body: { serviceId: s.id, labSampleId: m.id, test: s.test, responsible: s.consultant, equipment: s.equipment } });
        });
        redrawSheet();
      };
    }
  };
  return { body: `<p class="note">Seguimiento técnico de cada ensayo. Con evaluaciones, el avance técnico del servicio cuenta las terminadas.</p>${body}`, bind };
}

// --- Informes ------------------------------------------------------------------------------------

function informes(q, d) {
  const svcOpts = d.services.map((s) => ({ key: s.id, name: svcLabel(s) }));
  const smpOpts = d.labSamples.map((m) => ({ key: m.id, name: m.code || "Sin ID" }));
  const report = (r) => {
    const files = d.documents.filter((x) => x.reportId === r.id);
    return `<details class="rec-item" ${sheetOpen()?.openRec === r.id ? "open" : ""} data-rec-id="${esc(r.id)}">
      <summary><b>${esc(r.number || "Sin número")}</b> ${tagHtml("reportStatuses", r.status, '<span class="tag t-idle">Sin estado</span>')}
        <span class="note">${esc(optName("reportKinds", r.kind))}${r.sentAt ? " · enviado " + esc(fmtTs(r.sentAt)) : ""}</span></summary>
      <form class="grid" data-rec="reports" data-id="${esc(r.id)}" data-autosave="change">
        ${field(r, "number", "Número de informe")}${field(r, "kind", "Tipo", "enum", { list: "reportKinds", blank: false })}
        ${field(r, "status", "Estado", "enum", { list: "reportStatuses" })}${field({}, "revisionNote", "Nota del cambio de estado", "text", { placeholder: "Opcional: queda en el historial de revisiones" })}
        ${field(r, "author", "Elaboró")}${field(r, "reviewer", "Revisó")}${field(r, "authorizer", "Autorizó")}
        ${field(r, "issuedAt", "Emisión", "date")}${field(r, "sentAt", "Envío", "date")}
        ${field(r, "serviceIds", "Partidas que cubre", "ids", { options: svcOpts })}
        ${smpOpts.length ? field(r, "sampleIds", "Muestras que cubre", "ids", { options: smpOpts }) : ""}
        ${field(r, "notes", "Notas", "long", { full: true })}
        ${saveNote()}
      </form>
      <div class="sub-sec"><h5>Historial de revisiones</h5>${r.revisions.length
        ? `<ul class="plain changes">${r.revisions.map((v) => `<li>${tagHtml("reportStatuses", v.status)} ${esc(v.note)}<div class="when">${esc(fmtTs(v.at))} · ${esc(who(v.byRole))}</div></li>`).join("")}</ul>`
        : '<p class="note">Sin cambios de estado.</p>'}</div>
      <p class="note">${files.length ? `Archivo${files.length === 1 ? "" : "s"}: ${files.map(docLink).join(", ")}` : "Sin archivo: adjúntalo en la pestaña Documentos."}</p>
      <div class="row end">${delBtn("reports", r.id, "informe")}</div>
    </details>`;
  };
  const body = `
    <p class="note">Un informe puede cubrir varias partidas y muestras. Su estado se refleja en cada servicio que cubre (tabla y Kanban).</p>
    ${d.reports.length ? d.reports.map(report).join("") : '<p class="note">Todavía no hay informes.</p>'}
    ${canWrite() ? `<div class="sec"><h4>Agregar informe</h4>
      <form class="grid" data-rec="reports" data-fixed='${esc(JSON.stringify({ quoteId: q.id }))}'>
        ${field({}, "number", "Número de informe")}${field({ kind: "resultados" }, "kind", "Tipo", "enum", { list: "reportKinds", blank: false })}
        ${field({ status: "elaborando" }, "status", "Estado", "enum", { list: "reportStatuses" })}${field({}, "author", "Elaboró")}
        ${field({ serviceIds: d.services.length === 1 ? [d.services[0].id] : [] }, "serviceIds", "Partidas que cubre", "ids", { options: svcOpts })}
        <div class="row full"><button class="primary" type="submit">Agregar informe</button></div>
      </form></div>` : ""}`;
  const bind = () => {
    for (const det of document.querySelectorAll("#sheetHost details.rec-item")) {
      det.addEventListener("toggle", () => { if (det.open) sheetOpen().openRec = det.dataset.recId; });
    }
  };
  return { body, bind };
}

// --- Documentos ----------------------------------------------------------------------------------

const who = (role) => (role === "editor" ? "Rodrigo" : role === "viewer" ? "Solo lectura" : role === "sistema" ? "Sistema" : role || "");
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
const docHref = (doc) => (doc.url ? doc.url : `/api/v1/documents/${encodeURIComponent(doc.id)}/file`);
export const docLink = (doc) =>
  `<a href="${esc(docHref(doc))}" ${doc.url ? 'target="_blank" rel="noopener noreferrer"' : `data-doc="${esc(doc.id)}" download="${esc(doc.name)}"`}>${esc(doc.name)}</a>`;

function documentos(q, d) {
  const targets = [
    { key: "quote:" + q.id, name: `La cotización ${q.number || ""}` },
    ...d.services.map((s) => ({ key: "service:" + s.id, name: svcLabel(s) })),
    ...d.labSamples.map((m) => ({ key: "sample:" + m.id, name: "Muestra " + (m.code || "sin ID") })),
    ...d.reports.map((r) => ({ key: "report:" + r.id, name: "Informe " + (r.number || "sin número") })),
  ];
  const where = (doc) =>
    doc.reportId ? "Informe " + (state.reports.find((r) => r.id === doc.reportId)?.number ?? "")
    : doc.labSampleId ? "Muestra " + (state.labSamples.find((m) => m.id === doc.labSampleId)?.code ?? "")
    : doc.serviceId ? svcLabel(state.samples.find((s) => s.id === doc.serviceId) ?? {})
    : "Cotización";
  const cats = state.catalog.documentCategories;
  const groups = cats.map((c) => [c, d.documents.filter((x) => x.category === c.key)]).filter(([, l]) => l.length);
  const max = state.catalog.maxDocumentBytes;
  const body = `
    ${groups.length ? groups.map(([c, list]) => `<div class="sec"><h4>${esc(c.name)}</h4><ul class="plain docs">${list.map((doc) => `<li>
        <span>${docLink(doc)}${doc.url ? ' <span class="note">(enlace)</span>' : ` <span class="note">${fmtSize(doc.size)}</span>`}
          <span class="note">· ${esc(where(doc))} · ${esc(fmtTs(doc.createdAt))}${doc.note ? " · " + esc(doc.note) : ""}</span></span>
        ${delBtn("documents", doc.id, "")}</li>`).join("")}</ul></div>`).join("") : '<p class="note">Sin documentos.</p>'}
    ${canWrite() ? `<div class="sec"><h4>Adjuntar</h4>
      <form class="grid" id="docForm">
        <label class="full">Archivo<input id="docFile" type="file" required></label>
        <label>Tipo<select id="docCat" aria-label="Tipo">${cats.map((c) => `<option value="${c.key}">${esc(c.name)}</option>`).join("")}</select></label>
        <label>Pertenece a<select id="docTarget" aria-label="Pertenece a">${targets.map((t) => `<option value="${esc(t.key)}">${esc(t.name)}</option>`).join("")}</select></label>
        <label class="full">Nota<input id="docNote" maxlength="500" placeholder="Opcional"></label>
        <div class="row full"><button class="primary" type="submit">Subir archivo</button><span class="note" id="docMsg" role="status">Hasta ${fmtSize(max)} por archivo.</span></div>
      </form>
      <details><summary>O guardar un enlace (Drive, SharePoint…)</summary>
      <form class="grid" id="linkForm">
        <label>Nombre<input id="lnkName" maxlength="200" required></label>
        <label>Enlace<input id="lnkUrl" type="url" required placeholder="https://"></label>
        <div class="row full"><button type="submit">Guardar enlace</button></div>
      </form></details></div>` : ""}`;
  const target = () => {
    const [kind, id] = $("docTarget").value.split(":");
    return { quoteId: kind === "quote" ? id : null, serviceId: kind === "service" ? id : null, labSampleId: kind === "sample" ? id : null, reportId: kind === "report" ? id : null };
  };
  const bind = () => {
    $("docForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = $("docFile").files[0];
      if (!f) return;
      if (f.size > max) return void ($("docMsg").textContent = `El archivo pesa ${fmtSize(f.size)}; el máximo es ${fmtSize(max)}.`);
      $("docMsg").textContent = "Subiendo…";
      const meta = { ...target(), category: $("docCat").value, name: f.name, note: $("docNote").value.trim() };
      if (await mutate(() => apiUpload("/documents", meta, f))) redrawSheet();
      else $("docMsg").textContent = "";
    });
    $("linkForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { ...target(), category: $("docCat").value, name: $("lnkName").value.trim(), url: $("lnkUrl").value.trim() };
      if (await mutate(() => api("/documents", { method: "POST", body }))) redrawSheet();
    });
  };
  return { body, bind };
}

// --- Historial -----------------------------------------------------------------------------------

const FIELD_NAMES = {
  code: "ID de muestra", number: "Número", status: "Estado", sentAt: "Envío", serviceIds: "Partidas vinculadas", sampleIds: "Muestras vinculadas",
  contact: "Contacto", consultant: "Responsable", amount: "Importe cotizado", amountAccepted: "Importe aceptado", currency: "Moneda",
  poNumber: "Orden de compra", acceptedAt: "Aceptación", nextAction: "Próxima acción", poReceivedAt: "Llegada de la OC", items: "Partidas",
  notes: "Notas", dueOn: "Fecha compromiso", consultantId: "Responsable", quoteId: "Cotización", eliminado: "Eliminado", documento: "Documento",
  servicio: "Servicio", reportNo: "Informe", reportStatus: "Estado del informe", reportSentAt: "Envío del informe",
};
const ENTITY = { quote: "Cotización", sample: "Servicio", lab_sample: "Muestra", report: "Informe", evaluation: "Evaluación", specimen: "Probetas", document: "Documento", comment: "Comentario" };

function historial(q, d, open) {
  const services = new Map(d.services.map((s) => [s.id, s]));
  const items = [
    ...d.services.flatMap((s) => s.history.map((h) => ({ at: h.at, what: `${svcLabel(s)}: pasó a <b>${esc(stageOf(h.stage)?.name ?? h.stage)}</b>`, note: h.note, kind: "Etapa" }))),
    ...d.comments.map((c) => ({ at: c.at, what: `${c.kind === "comunicacion" ? "Comunicación con el cliente" : "Comentario"}${c.serviceId && services.get(c.serviceId) ? " · " + esc(svcLabel(services.get(c.serviceId))) : ""}: ${esc(c.text)}`, kind: optName("commentKinds", c.kind), by: c.byRole })),
    ...d.documents.map((doc) => ({ at: doc.createdAt, what: `Se agregó ${docLink(doc)}`, kind: "Documento", by: doc.byRole })),
    ...state.activities.filter((a) => a.quoteId === q.id || services.has(a.sampleId)).map((a) => ({ at: a.startedAt, what: `${esc(activityTypeOf(a.type)?.name ?? a.type)} · ${fmtHours(activityMs(a))}${a.note ? " · " + esc(a.note) : ""}`, kind: "Tiempo" })),
    ...(open.changes ?? []).map((c) => ({
      at: c.at,
      what: `${ENTITY[c.entity] ?? c.entity}${c.entity === "sample" && services.get(c.entityId) ? " " + esc(svcLabel(services.get(c.entityId))) : ""}: ${esc(FIELD_NAMES[c.field] ?? c.field)} <del>${esc(short(c.oldValue))}</del> → ${esc(short(c.newValue))}`,
      kind: "Modificación", by: c.byRole, note: c.source,
    })),
  ].filter((x) => x.at).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const body = `
    ${canWrite() ? `<div class="sec"><h4>Agregar comentario o comunicación</h4>
      <form class="grid" data-rec="comments" data-fixed='${esc(JSON.stringify({ quoteId: q.id }))}'>
        ${field({ kind: "comentario" }, "kind", "Tipo", "enum", { list: "commentKinds", blank: false })}
        ${field({}, "at", "Cuándo (si fue antes)", "date")}
        ${field({}, "text", "Texto", "long", { full: true, rows: 3, max: 4000 })}
        <div class="row full"><button class="primary" type="submit">Agregar</button></div>
      </form></div>` : ""}
    <div class="sec"><h4>Línea de tiempo</h4>
      <div class="row">${open.changes ? '<span class="note">Incluye el historial de modificaciones (quién cambió qué y cuándo).</span>' : '<button id="loadQChanges">Incluir modificaciones de campos</button>'}</div>
      ${items.length ? `<ol class="feed">${items.map((x) => `<li><span class="when">${esc(fmtTs(x.at))}</span><span class="tag t-idle">${esc(x.kind)}</span>
          <span>${x.what}${x.note ? ` <span class="note">· ${esc(x.note)}</span>` : ""}${x.by ? ` <span class="note">· ${esc(who(x.by))}</span>` : ""}</span></li>`).join("")}</ol>` : '<p class="note">Sin movimientos.</p>'}
    </div>
    <div class="sec"><h4>Etapas comerciales</h4>${timelineHtml(q.history.map((h) => ({ id: h.id, key: h.stage ?? h.status, label: stageInfo(state.catalog, h.stage)?.name || quoteStatusOf(h.status)?.name || h.status, at: h.at, note: h.note })), "rechazada", `/quotes/${q.id}`)}</div>`;
  const bind = () => {
    if ($("loadQChanges")) $("loadQChanges").onclick = async () => {
      try {
        open.changes = (await api(`/quotes/${q.id}/changes`)).data;
      } catch {
        open.changes = [];
      }
      redrawSheet();
    };
  };
  return { body, bind };
}
const short = (v) => (v === null || v === undefined || v === "" ? "vacío" : String(v).length > 60 ? String(v).slice(0, 60) + "…" : String(v));

// Descarga de documentos en modo demo (el archivo vive en el navegador).
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-doc]");
  if (!a || !state.demo) return;
  e.preventDefault();
  const doc = state.documents.find((x) => x.id === a.dataset.doc);
  if (!doc?.blob) return;
  const url = URL.createObjectURL(doc.blob);
  const tmp = document.createElement("a");
  tmp.href = url;
  tmp.download = doc.name;
  tmp.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// --- Alta de cotización (sin pestañas) ------------------------------------------------------------

function newQuote(open) {
  const q = { status: "elaboracion", history: [], number: open.opts.number ?? "", client: open.opts.client ?? "" };
  const dateInput = (id, label, value = "", required = false) =>
    `<label>${label}<input id="${id}" type="datetime-local" value="${value}" ${required ? "required" : ""}></label>`;
  const body = `
    <div class="sec"><h4>Partidas</h4>
      <div class="row"><button type="button" id="qiPdfBtn">Importar desde PDF</button><input type="file" accept="application/pdf" data-quote-pdf hidden>
        <span class="note">Lee el número, la fecha, la empresa y las partidas de la cotización.</span></div>
      <div id="qItems"></div>
      <div class="grid item-add">
        <label class="full">Prueba de la partida<input id="qi_test" list="testList" maxlength="200" placeholder="Elige de la lista o escríbela"></label>
        ${testDatalist()}
        <label>Cantidad<input id="qi_qty" type="number" min="1" max="9999" value="1"></label>
        <div class="row end"><button type="button" id="qiAdd">Agregar partida</button></div>
      </div>
      <p class="note" id="qiMsg" role="status"></p></div>
    <div class="sec"><h4>Datos</h4>
    <form class="grid" id="quoteForm">
      <input type="hidden" id="q_items" value="[]">
      <label>Número de cotización<input id="q_number" value="${esc(q.number)}"></label>
      <label>Vendedor<input id="q_salesRep" value=""></label>
      <label class="full">Cliente<input id="q_client" value="${esc(q.client)}"></label>
      <label>Contacto<input id="q_contact" maxlength="200"></label>
      <label>Consultor responsable<input id="q_consultant" maxlength="100"></label>
      <label>Etapa inicial<select id="q_stage"><option value="elaboracion">Elaborando cotización</option><option value="solicitud">Solicitud recibida</option></select></label>
      <label class="full">Notas<textarea id="q_notes" rows="2"></textarea></label>
      <fieldset class="full dates"><legend>Fechas (si la cotización ya avanzó, llena las que apliquen)</legend><div class="grid">
          ${dateInput("n_emision", "Emisión (o solicitud)", toLocalInput(new Date().toISOString()), true)}
          ${dateInput("n_enviada", "Envío al cliente")}
          ${dateInput("n_seguimiento", "Último seguimiento")}
          ${dateInput("n_comprada", "Compra (llegada de la orden de compra)")}
        </div></fieldset>
      ${open.opts.number ? `<p class="note full">Los servicios que ya tienen el número ${esc(open.opts.number)} se vinculan a esta cotización al agregarla.</p>` : ""}
      <div class="row full"><button class="primary" type="submit">Agregar cotización</button><span class="note" id="qSaveMsg" role="status"></span></div>
    </form></div>`;
  const bind = () => {
    const items = bindItems(q, true);
    bindPdfImport(q, true, items);
    $("quoteForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!canWrite()) return;
      const body = {};
      for (const k of ["number", "salesRep", "client", "notes", "contact", "consultant"]) body[k] = $("q_" + k).value.trim();
      body.items = JSON.parse($("q_items").value || "[]");
      body.stage = $("q_stage").value;
      const chosen = state.clients.find((c) => c.id === open.opts.clientId);
      if (chosen && body.client === chosen.name) body.clientId = chosen.id;
      // Alta con su recorrido: emisión y, si ya pasaron, envío, seguimiento y compra, en orden.
      const steps = [["enviada", "n_enviada"], ["seguimiento", "n_seguimiento"], ["comprada", "n_comprada"]]
        .map(([status, id]) => ({ status, at: fromLocalInput($(id).value) }))
        .filter((x) => x.at);
      const emision = fromLocalInput($("n_emision").value);
      const times = [emision, ...steps.map((x) => x.at)];
      if (times.some((t, i) => i && t < times[i - 1])) {
        $("qSaveMsg").textContent = "Las fechas deben ir en orden: emisión, envío, seguimiento, compra.";
        return;
      }
      if (times.some((t) => Date.parse(t) > Date.now() + 5 * 6e4)) {
        $("qSaveMsg").textContent = "Las fechas no pueden ser futuras.";
        return;
      }
      const res = await mutate(async () => {
        const created = await api("/quotes", { method: "POST", body: { ...body, at: emision } });
        for (const st of steps) await api(`/quotes/${created.data.id}/status-changes`, { method: "POST", body: st });
        return created;
      });
      if (res) openSheet("quote", res.data.id);
    });
  };
  return { label: "Nueva cotización", title: "Nueva cotización", body, bind };
}

/**
 * Partidas: una prueba y cuántas son. En una cotización que ya existe cada cambio se guarda al momento;
 * en una nueva viajan en un campo oculto del formulario (y en su borrador) hasta "Agregar cotización".
 */
function bindItems(q, isNew) {
  const hidden = $("q_items");
  let items = isNew ? JSON.parse(hidden.value || "[]") : [...(q.items ?? [])];
  const draw = () => {
    $("qItems").innerHTML = items.length
      ? `<ol class="plain items">${items.map((it, i) => `<li><span class="n">${i + 1}</span><span class="t">${esc(it.test)}</span>${
          canWrite()
            ? `<label class="qty">Cantidad<input type="number" min="1" max="9999" value="${it.quantity}" data-item-qty="${i}" aria-label="Cantidad de la partida ${i + 1}"></label>
               <label class="qty">Precio unitario<input type="number" min="0" step="any" value="${esc(it.unitPrice ?? "")}" data-item-price="${i}" aria-label="Precio unitario de la partida ${i + 1}"></label>
               <button type="button" class="link small" data-item-del="${i}" aria-label="Quitar partida ${i + 1}">Quitar</button>`
            : `<span class="qty">${it.quantity}${it.unitPrice !== null && it.unitPrice !== undefined ? " · " + esc(money(it.unitPrice)) : ""}</span>`
        }</li>`).join("")}</ol>
        <p class="note">${items.length} partida${items.length === 1 ? "" : "s"} · ${items.reduce((t, it) => t + it.quantity, 0)} pruebas en total</p>`
      : `<p class="note">Sin partidas. Agrega cada prueba de la cotización con su cantidad.</p>`;
  };
  const save = async (next) => {
    if (isNew) {
      items = next;
      hidden.value = JSON.stringify(items);
      $("quoteForm").dataset.dirty = "1"; // para que se conserve como borrador
      draw();
      return true;
    }
    const res = await mutate(() => api(`/quotes/${q.id}`, { method: "PATCH", body: { items: next } }));
    if (res) items = next;
    draw();
    return !!res;
  };
  draw();
  const ctl = { save, get: () => items };
  if (!canWrite()) return ctl;
  const add = async () => {
    const test = $("qi_test").value.trim();
    const quantity = Number($("qi_qty").value);
    if (!test) return void ($("qiMsg").textContent = "Escribe o elige la prueba de la partida.");
    if (!Number.isInteger(quantity) || quantity < 1) return void ($("qiMsg").textContent = "La cantidad debe ser un número entero de 1 en adelante.");
    if (await save([...items, { test, quantity }])) {
      $("qi_test").value = "";
      $("qi_qty").value = "1";
      $("qiMsg").textContent = `Partida ${items.length} agregada.`;
      $("qi_test").focus();
    }
  };
  $("qiAdd").onclick = add;
  for (const id of ["qi_test", "qi_qty"]) {
    $(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); add(); }
    });
  }
  $("qItems").addEventListener("click", (e) => {
    const b = e.target.closest("[data-item-del]");
    if (b) save(items.filter((_, i) => i !== Number(b.dataset.itemDel)));
  });
  $("qItems").addEventListener("change", (e) => {
    const p = e.target.dataset?.itemPrice;
    if (p !== undefined) {
      const raw = e.target.value;
      const unitPrice = raw === "" ? null : Number(raw);
      if (unitPrice !== null && !(unitPrice >= 0)) return void (e.target.value = items[p].unitPrice ?? "");
      return void save(items.map((it, k) => (k === Number(p) ? { ...it, unitPrice } : it)));
    }
    const i = e.target.dataset?.itemQty;
    if (i === undefined) return;
    const quantity = Number(e.target.value);
    if (!Number.isInteger(quantity) || quantity < 1) return void (e.target.value = items[i].quantity);
    save(items.map((it, k) => (k === Number(i) ? { ...it, quantity } : it)));
  });
  return ctl;
}

/**
 * Importar desde PDF. En una cotización nueva llena los campos vacíos y las partidas para revisarlas
 * antes de "Agregar cotización". En una existente guarda las partidas (y los datos que estaban vacíos).
 */
function bindPdfImport(q, isNew, items) {
  const file = document.querySelector("[data-quote-pdf]");
  if (!file) return;
  $("qiPdfBtn").onclick = () => file.click();
  file.addEventListener("change", async () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    const msg = $("qiMsg");
    msg.textContent = "Leyendo el PDF…";
    let data;
    try {
      data = await readQuotePdf(f);
    } catch (e) {
      console.error(e);
      msg.textContent = "No pude abrir ese PDF. ¿Es la cotización original (no escaneada)?";
      return;
    }
    if (!data.items.length) {
      msg.textContent = "No encontré partidas en este PDF (busco la tabla Partida, Cantidad, Descripción).";
      return;
    }
    const total = data.items.reduce((t, it) => t + it.quantity, 0);
    const what = `${data.items.length} partida${data.items.length === 1 ? "" : "s"} (${total} prueba${total === 1 ? "" : "s"})`;
    const current = items.get();
    if (current.length && !confirm(`Esta cotización ya tiene ${current.length} partida${current.length === 1 ? "" : "s"}. ¿Las reemplazo por las ${data.items.length} del PDF?`)) {
      msg.textContent = "";
      return;
    }
    const fill = { number: data.number, client: data.client, salesRep: data.preparedBy, notes: data.requester ? `Solicitante: ${data.requester}` : "" };
    if (isNew) {
      for (const [k, v] of Object.entries(fill)) if (v && !$("q_" + k).value.trim()) $("q_" + k).value = v;
      if (data.date) $("n_emision").value = `${data.date}T09:00`;
      await items.save(data.items);
      msg.textContent = `Leí ${what} de ${data.number || "la cotización"}. Revisa los datos y da "Agregar cotización".`;
    } else {
      const body = { items: data.items };
      for (const [k, v] of Object.entries(fill)) if (v && !String(q[k] ?? "").trim()) body[k] = v;
      const res = await mutate(() => api(`/quotes/${q.id}`, { method: "PATCH", body }));
      if (res && $("qiMsg")) $("qiMsg").textContent = `Guardé ${what} del PDF.`;
    }
  });
}
