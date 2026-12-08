// Gestión comercial (Fase 3): Clientes (lista y ficha), Seguimiento comercial (tabla y embudo),
// Órdenes de compra (con facturas y pagos) e Indicadores comerciales.
import { $, ago, api, applySizes, canWrite, esc, fmtTs, matchesQuery, mutate, openSheet, optName, registerSheet, showNotice, state, tagHtml } from "./core.js";
import {
  acceptedAmount, clientSegments, commercialIndicators, groupOf, INACTIVE_CLIENT_DAYS, isExpired, lastContactOf, NEW_CLIENT_DAYS,
  periodRange, quoteDates, stageInfo,
} from "./commercial-model.js";
import { delBtn, field, money, saveNote } from "./expediente.js";
import { followUpDue } from "./quotes.js";

const kpi = (n, label, cls = "", tip = "") => `<div class="kpi ${cls}" ${tip ? `title="${esc(tip)}"` : ""}><b>${n}</b><span>${esc(label)}</span></div>`;
const stageTag = (key) => {
  const st = stageInfo(state.catalog, key);
  return `<span class="tag t-${esc(st?.tone ?? "idle")}">${esc(st?.name ?? key ?? "–")}</span>`;
};
const day = (iso) => (iso ? fmtTs(iso.length === 10 ? iso + "T12:00:00" : iso).replace(/,? \d{1,2}:\d{2}.*$/, "") : "–");
const pref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem("elite.com." + k) ?? "";
    localStorage.setItem("elite.com." + k, v);
  } catch { /* sin almacenamiento */ }
  return v ?? "";
};
/** Suma importes; si hay varias monedas las muestra por separado. */
function moneyMix(list, amountOf = (x) => x.amount) {
  const by = new Map();
  for (const x of list) {
    const a = amountOf(x);
    if (a === null || a === undefined) continue;
    by.set(x.currency ?? "", (by.get(x.currency ?? "") ?? 0) + a);
  }
  return [...by.entries()].map(([cur, n]) => money(n, cur)).join(" + ") || "–";
}
const quotesOfClient = (c) => state.quotes.filter((q) => q.clientId === c.id);

// --- Clientes -----------------------------------------------------------------------------------------

let clientFilter = "todos";

export function renderClients() {
  const seg = clientSegments(state.catalog, state);
  const rows = state.clients.map((c) => {
    const qs = quotesOfClient(c);
    const s = seg.get(c.id) ?? { isNew: false, recurring: false, inactive: true, opportunity: false, lastActivity: null };
    const won = qs.filter((q) => groupOf(state.catalog, q.stage) === "ganada");
    return { c, s, qs, won };
  });
  const pass = {
    todos: () => true, nuevos: (r) => r.s.isNew, recurrentes: (r) => r.s.recurring, inactivos: (r) => r.s.inactive, oportunidad: (r) => r.s.opportunity,
  }[clientFilter] ?? (() => true);
  const list = rows
    .filter(pass)
    .filter(({ c }) => matchesQuery(c.name, c.tradeName, c.taxId, c.email, c.industry, ...state.contacts.filter((k) => k.clientId === c.id).map((k) => `${k.name} ${k.email}`)))
    .sort((a, b) => String(b.s.lastActivity ?? "").localeCompare(String(a.s.lastActivity ?? "")));
  const segTags = (s) => [s.isNew && '<span class="tag t-progress">Nuevo</span>', s.recurring && '<span class="tag t-done">Recurrente</span>',
    s.inactive && '<span class="tag t-idle">Inactivo</span>', s.opportunity && '<span class="tag t-pending">Con oportunidad</span>'].filter(Boolean).join(" ");
  const tr = ({ c, s, qs, won }) => `<tr class="click" tabindex="0" data-open="client" data-id="${esc(c.id)}">
      <td><b>${esc(c.name)}</b>${c.tradeName ? `<div class="note">${esc(c.tradeName)}</div>` : ""}</td><td>${segTags(s) || "–"}</td>
      <td class="num">${qs.length}</td><td class="num">${won.length}</td>
      <td class="num">${esc(moneyMix(qs))}</td><td class="num">${esc(moneyMix(won, acceptedAmount))}</td>
      <td>${esc(s.lastActivity ? ago(s.lastActivity) : "–")}</td>
      <td>${esc([c.nextActivity, c.nextActivityOn && day(c.nextActivityOn)].filter(Boolean).join(" · ") || "–")}</td></tr>`;
  const count = (k) => rows.filter((r) => ({ nuevos: r.s.isNew, recurrentes: r.s.recurring, inactivos: r.s.inactive, oportunidad: r.s.opportunity })[k]).length;
  const btn = (k, label) => `<button data-cfilter="${k}" aria-pressed="${clientFilter === k}">${label}${k === "todos" ? "" : ` <small>${count(k)}</small>`}</button>`;
  $("comClientes").innerHTML = `
    <div class="kpis four">${kpi(rows.length, "Clientes")}${kpi(count("oportunidad"), "Con cotizaciones abiertas", "accent")}
      ${kpi(count("nuevos"), `Nuevos (${NEW_CLIENT_DAYS} días)`)}${kpi(count("inactivos"), `Inactivos (${INACTIVE_CLIENT_DAYS}+ días)`, "warn")}</div>
    <div class="row between">
      <div class="seg-ctl" role="group" aria-label="Filtrar clientes">${btn("todos", "Todos")}${btn("oportunidad", "Con oportunidad")}${btn("nuevos", "Nuevos")}${btn("recurrentes", "Recurrentes")}${btn("inactivos", "Inactivos")}</div>
      ${canWrite() ? '<button class="primary" id="addClientBtn">Nuevo cliente</button>' : ""}
    </div>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>Cliente</th><th>Clasificación</th><th>Cotizaciones</th><th>Aceptadas</th><th>Cotizado</th><th>Aceptado</th><th>Última actividad</th><th>Próxima actividad</th></tr></thead>
    <tbody>${list.map(tr).join("") || '<tr><td colspan="8" class="empty-row">Sin clientes con este filtro.</td></tr>'}</tbody></table></div>
    <p class="note">Las fichas se crean solas con el nombre del cliente de cada cotización o servicio (sin distinguir mayúsculas ni acentos), y también se pueden dar de alta aquí.
      Nuevo: su primera actividad fue hace ${NEW_CLIENT_DAYS} días o menos. Recurrente: 2 o más cotizaciones aceptadas. Inactivo: sin actividad en ${INACTIVE_CLIENT_DAYS} días. Con oportunidad: tiene cotizaciones abiertas.</p>`;
}

document.addEventListener("click", (e) => {
  const f = e.target.closest("[data-cfilter]");
  if (f) { clientFilter = f.dataset.cfilter; renderClients(); }
  if (e.target.closest("#addClientBtn")) openSheet("client");
});

const CLIENT_TABS = [["resumen", "Resumen"], ["contactos", "Contactos"], ["cotizaciones", "Cotizaciones"], ["compras", "Compras y facturación"], ["servicios", "Servicios"], ["informes", "Informes"], ["seguimiento", "Seguimiento"]];

registerSheet("client", (open) => {
  if (!open.id) return newClient();
  const c = state.clients.find((x) => x.id === open.id);
  if (!c) return null;
  const qs = quotesOfClient(c).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const qids = new Set(qs.map((q) => q.id));
  const services = state.samples.filter((s) => s.clientId === c.id || qids.has(s.quoteId));
  const sids = new Set(services.map((s) => s.id));
  const d = {
    qs, services,
    contacts: state.contacts.filter((k) => k.clientId === c.id),
    pos: state.purchaseOrders.filter((p) => p.clientId === c.id || qids.has(p.quoteId)),
    bills: state.billing.filter((b) => b.clientId === c.id || qids.has(b.quoteId)),
    reports: state.reports.filter((r) => qids.has(r.quoteId) || r.serviceIds.some((id) => sids.has(id))),
    comments: state.comments.filter((k) => k.clientId === c.id || qids.has(k.quoteId)).sort((a, b) => String(b.at).localeCompare(String(a.at))),
    seg: clientSegments(state.catalog, state).get(c.id),
  };
  const tab = open.tab ?? "resumen";
  const view = { resumen: cResumen, contactos: cContactos, cotizaciones: cCotizaciones, compras: cCompras, servicios: cServicios, informes: cInformes, seguimiento: cSeguimiento }[tab] ?? cResumen;
  const out = view(c, d);
  const s = d.seg;
  return {
    label: "Ficha del cliente",
    title: c.name,
    sub: `<div class="dossier-head"><div class="row">${s?.isNew ? '<span class="tag t-progress">Nuevo</span>' : ""}${s?.recurring ? '<span class="tag t-done">Recurrente</span>' : ""}
      ${s?.inactive ? '<span class="tag t-idle">Inactivo</span>' : ""}${s?.opportunity ? '<span class="tag t-pending">Con oportunidad</span>' : ""}
      <span class="note">${esc(c.tradeName || "")}</span></div></div>`,
    wide: true,
    tabs: CLIENT_TABS.map(([key, label]) => ({ key, label, n: { contactos: d.contacts.length, cotizaciones: qs.length, compras: d.pos.length, servicios: services.length, informes: d.reports.length, seguimiento: d.comments.length }[key] })),
    tab,
    body: out.body,
    bind: out.bind,
  };
});

function newClient() {
  return {
    label: "Nuevo cliente",
    title: "Nuevo cliente",
    body: `<form class="grid" id="newClientForm">
      <label class="full">Razón social<input id="nc_name" maxlength="200" required></label>
      <label>Nombre comercial<input id="nc_trade" maxlength="200"></label>
      <label>RFC<input id="nc_tax" maxlength="20"></label>
      <label>Teléfono<input id="nc_phone" maxlength="60"></label>
      <label>Correo<input id="nc_email" type="email" maxlength="200"></label>
      <div class="row full"><button class="primary" type="submit">Crear ficha</button></div>
    </form>`,
    bind: () => $("newClientForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { name: $("nc_name").value.trim(), tradeName: $("nc_trade").value.trim(), taxId: $("nc_tax").value.trim(), phone: $("nc_phone").value.trim(), email: $("nc_email").value.trim() };
      const res = await mutate(() => api("/clients", { method: "POST", body }));
      if (res?.data?.id) openSheet("client", res.data.id);
    }),
  };
}

function cResumen(c, d) {
  const won = d.qs.filter((q) => groupOf(state.catalog, q.stage) === "ganada");
  const open = d.qs.filter((q) => groupOf(state.catalog, q.stage) === "abierta");
  const lastContact = d.qs.map((q) => lastContactOf(q, state.comments, state.activities)).concat(d.comments.filter((k) => k.kind !== "comentario").map((k) => k.at)).filter(Boolean).sort().at(-1);
  const facts = [
    ["Cotizaciones", d.qs.length], ["Abiertas", open.length], ["Aceptadas", won.length],
    ["Importe cotizado", esc(moneyMix(d.qs))], ["Importe aceptado", esc(moneyMix(won, acceptedAmount))],
    ["Facturado", esc(moneyMix(d.bills.filter((b) => b.kind === "factura")))], ["Pagado", esc(moneyMix(d.bills.filter((b) => b.kind === "pago")))],
    ["Servicios activos", d.services.filter((s) => !["entregado", "cerrado"].includes(s.stage)).length], ["Servicios realizados", d.services.filter((s) => ["entregado", "cerrado"].includes(s.stage)).length],
    ["Informes emitidos", d.reports.filter((r) => r.status === "enviado" || r.issuedAt).length],
    ["Último contacto", esc(lastContact ? fmtTs(lastContact) : "–")], ["Primera actividad", esc(d.seg?.firstSeen ? fmtTs(d.seg.firstSeen) : "–")],
  ];
  const unused = !d.qs.length && !d.services.length && !d.contacts.length && !d.pos.length && !d.bills.length && !d.comments.some((k) => k.clientId === c.id);
  return {
    body: `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      <div class="sec"><h4>Datos del cliente</h4>
      <form class="grid" data-rec="clients" data-id="${esc(c.id)}" data-autosave="change">
        ${field(c, "name", "Razón social", "text", { full: true })}${field(c, "tradeName", "Nombre comercial")}${field(c, "taxId", "RFC")}
        ${field(c, "phone", "Teléfono")}${field(c, "email", "Correo")}${field(c, "industry", "Giro o industria")}
        ${field(c, "address", "Dirección", "long", { full: true })}
        ${field(c, "nextActivity", "Próxima actividad comercial")}${field(c, "nextActivityOn", "Fecha de la próxima actividad", "day")}
        ${field(c, "notes", "Notas", "long", { full: true, rows: 3 })}
        ${c.source ? `<p class="note full">Origen: ${esc(c.source)}</p>` : ""}${saveNote()}
      </form></div>
      ${canWrite() && unused ? `<div class="row end">${delBtn("clients", c.id, "cliente")}</div>` : ""}
      ${!unused ? '<p class="note">Un cliente con cotizaciones, servicios u otros registros no se puede quitar, para no perder su historial.</p>' : ""}`,
  };
}

function cContactos(c, d) {
  return {
    body: `${d.contacts.map((k) => `<form class="grid three" data-rec="contacts" data-id="${esc(k.id)}" data-autosave="change" aria-label="Contacto ${esc(k.name)}">
        ${field(k, "name", "Nombre")}${field(k, "role", "Puesto")}${field(k, "email", "Correo")}${field(k, "phone", "Teléfono")}
        ${field(k, "notes", "Notas", "text", { full: true, max: 1000 })}
        <div class="row end full">${delBtn("contacts", k.id, "contacto")}</div></form>`).join("") || '<p class="note">Sin contactos registrados.</p>'}
      ${canWrite() ? `<div class="sec"><h4>Agregar contacto</h4><form class="grid three" data-rec="contacts" data-fixed='${esc(JSON.stringify({ clientId: c.id }))}'>
        ${field({}, "name", "Nombre")}${field({}, "role", "Puesto")}${field({}, "email", "Correo")}${field({}, "phone", "Teléfono")}
        <div class="row end full"><button type="submit">Agregar contacto</button></div></form></div>` : ""}`,
  };
}

function cCotizaciones(c, d) {
  const row = (q) => `<tr class="click" tabindex="0" data-open="quote" data-id="${esc(q.id)}"><td><b>${esc(q.number || "Sin número")}</b></td>
    <td>${stageTag(q.stage)}</td><td>${esc(day(quoteDates(state.catalog, q).sent))}</td><td class="num">${esc(money(q.amount, q.currency) || "–")}</td>
    <td class="num">${esc(money(q.amountAccepted, q.currency) || "–")}</td><td>${esc(q.poNumber || "–")}</td></tr>`;
  return {
    body: `<div class="tbl-scroll"><table class="dtable"><thead><tr><th>Cotización</th><th>Etapa</th><th>Envío</th><th>Total</th><th>Aceptado</th><th>OC</th></tr></thead>
      <tbody>${d.qs.map(row).join("") || '<tr><td colspan="6" class="empty-row">Sin cotizaciones.</td></tr>'}</tbody></table></div>
      ${canWrite() ? `<div class="row end"><button class="primary" data-new-quote-client="${esc(c.id)}">Nueva cotización de este cliente</button></div>` : ""}`,
  };
}

function cCompras(c, d) {
  const qn = (id) => state.quotes.find((q) => q.id === id)?.number || "–";
  return {
    body: `<div class="sec"><h4>Órdenes de compra</h4>
      <div class="tbl-scroll"><table class="dtable"><thead><tr><th>OC</th><th>Cotización</th><th>Llegada</th><th>Importe</th><th>Estado</th></tr></thead>
      <tbody>${d.pos.map((p) => `<tr class="click" tabindex="0" ${p.quoteId ? `data-open="quote" data-id="${esc(p.quoteId)}"` : `data-open="po" data-id="${esc(p.id)}"`}>
        <td><b>${esc(p.number || "Sin número")}</b></td><td>${esc(qn(p.quoteId))}</td><td>${esc(fmtTs(p.receivedAt, "–"))}</td>
        <td class="num">${esc(money(p.amount, p.currency) || "–")}</td><td>${tagHtml("purchaseOrderStatuses", p.status)}</td></tr>`).join("") || '<tr><td colspan="5" class="empty-row">Sin órdenes de compra.</td></tr>'}</tbody></table></div></div>
      <div class="sec"><h4>Facturas y pagos</h4>
      <div class="tbl-scroll"><table class="dtable"><thead><tr><th>Tipo</th><th>Folio</th><th>Cotización</th><th>Fecha</th><th>Importe</th></tr></thead>
      <tbody>${d.bills.map((b) => `<tr><td>${esc(optName("billingKinds", b.kind))}</td><td>${esc(b.number || "–")}</td><td>${esc(qn(b.quoteId))}</td>
        <td>${esc(fmtTs(b.at, "–"))}</td><td class="num">${esc(money(b.amount, b.currency) || "–")}</td></tr>`).join("") || '<tr><td colspan="5" class="empty-row">Sin facturas ni pagos.</td></tr>'}</tbody></table></div>
      <p class="note">Las facturas y los pagos se registran en el expediente de cada cotización o en Órdenes de compra.</p></div>`,
  };
}

function cServicios(c, d) {
  const st = (k) => state.catalog.stages.find((s) => s.key === k)?.name ?? k;
  return {
    body: `<div class="tbl-scroll"><table class="dtable"><thead><tr><th>Cotización</th><th>Partida</th><th>Servicio</th><th>Etapa</th><th>Informe</th></tr></thead>
      <tbody>${d.services.map((s) => `<tr class="click" tabindex="0" data-open="sample" data-id="${esc(s.id)}"><td>${esc(s.quote || "–")}</td><td>${esc(s.itemNo || "–")}</td>
        <td>${esc(s.test || s.description?.slice(0, 60) || "Servicio")}</td><td>${esc(st(s.stage))}</td><td>${esc(s.reportNo || "–")}</td></tr>`).join("") || '<tr><td colspan="5" class="empty-row">Sin servicios.</td></tr>'}</tbody></table></div>`,
  };
}

function cInformes(c, d) {
  return {
    body: `<div class="tbl-scroll"><table class="dtable"><thead><tr><th>Informe</th><th>Estado</th><th>Emitido</th><th>Enviado</th></tr></thead>
      <tbody>${d.reports.map((r) => `<tr><td><b>${esc(r.number || "Sin número")}</b></td><td>${tagHtml("reportStatuses", r.status, "–")}</td>
        <td>${esc(fmtTs(r.issuedAt, "–"))}</td><td>${esc(fmtTs(r.sentAt, "–"))}</td></tr>`).join("") || '<tr><td colspan="4" class="empty-row">Sin informes.</td></tr>'}</tbody></table></div>`,
  };
}

function cSeguimiento(c, d) {
  const qn = (id) => state.quotes.find((q) => q.id === id)?.number;
  return {
    body: `${canWrite() ? `<div class="sec"><h4>Registrar contacto o nota</h4><form class="grid" data-rec="comments" data-fixed='${esc(JSON.stringify({ clientId: c.id }))}'>
        ${field({ kind: "llamada" }, "kind", "Tipo", "enum", { list: "commentKinds", blank: false })}${field({}, "at", "Cuándo", "date")}
        ${field({}, "text", "Qué se habló o acordó", "long", { full: true, rows: 3, max: 4000 })}
        <div class="row end full"><button class="primary" type="submit">Registrar</button></div></form></div>` : ""}
      <ul class="plain feed">${d.comments.map((k) => `<li><div class="row"><b>${esc(optName("commentKinds", k.kind))}</b>${qn(k.quoteId) ? `<span class="note">· ${esc(qn(k.quoteId))}</span>` : ""}
        <span class="when">${esc(fmtTs(k.at))}</span></div><div>${esc(k.text)}</div></li>`).join("") || '<li class="note">Sin seguimientos registrados.</li>'}</ul>`,
  };
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-new-quote-client]");
  if (!b) return;
  const c = state.clients.find((x) => x.id === b.dataset.newQuoteClient);
  openSheet("quote", "", { clientId: c?.id, client: c?.name });
});

// --- Seguimiento comercial: tabla y embudo --------------------------------------------------------------

let pipeMode = pref("mode") || "embudo";
let pipeGroup = pref("group") || "abiertas";

function pipeQuotes() {
  const want = { abiertas: "abierta", ganadas: "ganada", cerradas: "cerrada" }[pipeGroup];
  return state.quotes
    .filter((q) => !want || groupOf(state.catalog, q.stage) === want)
    .filter((q) => matchesQuery(q.number, q.client, q.contact, q.consultant, q.salesRep, q.notes, ...(q.items ?? []).map((i) => i.test)));
}

export function renderPipeline() {
  const all = state.quotes;
  const open = all.filter((q) => groupOf(state.catalog, q.stage) === "abierta");
  const due = open.filter((q) => followUpDue(q) !== null);
  const expired = open.filter((q) => isExpired(state.catalog, q));
  const waitingPo = all.filter((q) => q.stage === "aceptada" || q.stage === "pendiente_oc");
  const list = pipeQuotes();
  $("comPipeline").innerHTML = `
    <div class="kpis four">${kpi(open.length, "Abiertas")}${kpi(due.length, "Piden seguimiento", "warn")}${kpi(expired.length, "Vigencia vencida", "late")}${kpi(waitingPo.length, "Aceptadas sin OC", "accent")}</div>
    <div class="row between">
      <div class="seg-ctl" role="group" aria-label="Vista">${[["embudo", "Embudo"], ["tabla", "Tabla"]].map(([k, l]) => `<button data-pmode="${k}" aria-pressed="${pipeMode === k}">${l}</button>`).join("")}</div>
      ${pipeMode === "tabla" ? `<div class="seg-ctl" role="group" aria-label="Filtrar">${[["abiertas", "Abiertas"], ["ganadas", "Ganadas"], ["cerradas", "Cerradas sin venta"], ["todas", "Todas"]].map(([k, l]) => `<button data-pgroup="${k}" aria-pressed="${pipeGroup === k}">${l}</button>`).join("")}</div>` : ""}
      ${canWrite() ? '<button class="primary" data-new-quote>Nueva cotización</button>' : ""}
    </div>
    ${pipeMode === "tabla" ? pipeTable(list) : funnel()}
    <p class="note">${pipeMode === "tabla" ? "Ordenadas por la próxima fecha de seguimiento. Haz clic en un renglón para abrir su expediente." : "Arrastra una tarjeta a otra etapa para moverla; queda en el historial con la fecha de hoy. Al pasar a Aceptada, Pendiente de OC u OC recibida se crean los servicios de sus partidas."}</p>`;
  applySizes($("comPipeline"));
}

function pipeTable(list) {
  const next = (q) => q.nextFollowUpOn ?? "9999";
  const row = (q) => {
    const d = quoteDates(state.catalog, q);
    const dueN = followUpDue(q);
    const contact = state.contacts.find((k) => k.id === q.contactId);
    return `<tr class="click" tabindex="0" data-open="quote" data-id="${esc(q.id)}">
      <td><b>${esc(q.number || "Sin número")}</b></td><td>${esc(q.client || "–")}</td><td>${esc(contact?.name || q.contact || "–")}<div class="note">${esc(contact?.email || q.contactEmail || "")}</div></td>
      <td>${stageTag(q.stage)}${isExpired(state.catalog, q) ? ' <span class="tag t-blocked">Vencida</span>' : ""}</td>
      <td>${esc(day(d.requested))}</td><td>${esc(day(d.elaborated))}</td><td>${esc(day(d.sent))}</td><td>${esc(day(q.validUntil))}</td>
      <td class="num">${esc(money(q.subtotal, q.currency) || "–")}</td><td class="num">${esc(money(q.discount, q.currency) || "–")}</td><td class="num">${esc(money(q.amount, q.currency) || "–")}</td>
      <td class="num">${q.probability !== null && q.probability !== undefined ? q.probability + " %" : "–"}</td>
      <td>${esc(day(lastContactOf(q, state.comments, state.activities)))}</td>
      <td>${dueN !== null ? '<span class="tag t-pending">' + esc(q.nextFollowUpOn ? day(q.nextFollowUpOn) : `hace ${dueN} d`) + "</span>" : esc(day(q.nextFollowUpOn))}</td>
      <td>${esc(q.clientResponse || q.rejectReason || "–")}</td><td>${esc(q.consultant || q.salesRep || "–")}</td></tr>`;
  };
  return `<div class="tbl-scroll"><table class="dtable"><thead><tr><th>Número</th><th>Cliente</th><th>Contacto</th><th>Etapa</th><th>Solicitud</th><th>Elaboración</th><th>Envío</th><th>Vigencia</th>
    <th>Antes de impuestos</th><th>Descuento</th><th>Total</th><th>Probabilidad</th><th>Último contacto</th><th>Próximo seguimiento</th><th>Respuesta o motivo</th><th>Consultor</th></tr></thead>
    <tbody>${[...list].sort((a, b) => next(a).localeCompare(next(b)) || String(b.statusSince).localeCompare(String(a.statusSince))).map(row).join("") || '<tr><td colspan="16" class="empty-row">Sin cotizaciones con este filtro.</td></tr>'}</tbody></table></div>`;
}

const CLOSED_SHOWN = 6;
const showAllStage = new Set();

function funnel() {
  const list = state.quotes.filter((q) => matchesQuery(q.number, q.client, q.contact, q.consultant, q.salesRep, q.notes, ...(q.items ?? []).map((i) => i.test)));
  const cols = state.catalog.commercialStages.map((st) => {
    const cards = list.filter((q) => q.stage === st.key)
      .sort((a, b) => (followUpDue(b) ?? -1) - (followUpDue(a) ?? -1) || String(b.statusSince).localeCompare(String(a.statusSince)));
    const capped = st.group !== "abierta" && !showAllStage.has(st.key) ? cards.slice(0, CLOSED_SHOWN) : cards;
    const more = cards.length > capped.length ? `<button class="more" data-pmore="${st.key}">Ver las ${cards.length}</button>` : "";
    return `<section class="col${cards.length ? "" : " is-empty"}" data-drop-quote="${st.key}" aria-label="${esc(st.name)}">
      <h2><span>${esc(st.name)}</span><span class="n">${cards.length}</span></h2>
      <div class="who">${esc(moneyMix(cards))}</div>
      ${capped.map(qCard).join("") || '<div class="empty">Sin cotizaciones</div>'}${more}</section>`;
  });
  return `<div class="board-scroll"><div class="board funnel" id="funnelBoard">${cols.join("")}</div></div>`;
}

function qCard(q) {
  const due = followUpDue(q);
  const expired = isExpired(state.catalog, q);
  return `<article class="card${due !== null || expired ? " s-warn" : ""}" tabindex="0" data-open="quote" data-id="${esc(q.id)}" ${canWrite() ? `draggable="true" data-drag-quote="${esc(q.id)}"` : ""}>
    <div class="top"><span class="code">${esc(q.number || "Sin número")}</span>${expired ? '<span class="chip late">Vencida</span>' : due !== null ? `<span class="chip warn">Seguimiento${due ? ": " + due + " d" : ""}</span>` : ""}</div>
    <div class="t">${esc(q.client || "Cliente sin registrar")}</div>
    <div class="c">${esc([money(q.amount, q.currency), q.probability !== null && q.probability !== undefined ? q.probability + " %" : ""].filter(Boolean).join(" · "))}</div>
    <div class="since">En esta etapa hace ${esc(ago(q.statusSince))}</div></article>`;
}

document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-pmode]");
  if (m) { pipeMode = pref("mode", m.dataset.pmode); renderPipeline(); }
  const g = e.target.closest("[data-pgroup]");
  if (g) { pipeGroup = pref("group", g.dataset.pgroup); renderPipeline(); }
  const more = e.target.closest("[data-pmore]");
  if (more) { showAllStage.add(more.dataset.pmore); renderPipeline(); }
  if (e.target.closest("[data-new-quote]")) openSheet("quote");
});

// Arrastrar una cotización a otra etapa del embudo.
document.addEventListener("dragstart", (e) => {
  const card = e.target.closest?.("[data-drag-quote]");
  if (!card) return;
  e.dataTransfer.setData("text/x-quote", card.dataset.dragQuote);
  e.dataTransfer.effectAllowed = "move";
  card.classList.add("dragging");
});
document.addEventListener("dragend", () => {
  for (const el of document.querySelectorAll("#funnelBoard .dragging, #funnelBoard .drop-on")) el.classList.remove("dragging", "drop-on");
});
document.addEventListener("dragover", (e) => {
  const z = e.target.closest?.("#funnelBoard [data-drop-quote]");
  if (!z || !e.dataTransfer.types.includes("text/x-quote")) return;
  e.preventDefault();
  for (const el of document.querySelectorAll("#funnelBoard .drop-on")) if (el !== z) el.classList.remove("drop-on");
  z.classList.add("drop-on");
});
document.addEventListener("drop", async (e) => {
  const z = e.target.closest?.("#funnelBoard [data-drop-quote]");
  const id = e.dataTransfer?.getData("text/x-quote");
  if (!z || !id) return;
  e.preventDefault();
  z.classList.remove("drop-on");
  const q = state.quotes.find((x) => x.id === id);
  const stage = z.dataset.dropQuote;
  if (!q || q.stage === stage) return;
  const res = await mutate(() => api(`/quotes/${q.id}/status-changes`, { method: "POST", body: { stage } }));
  const n = res?.meta?.servicesCreated;
  showNotice(`${q.number || "La cotización"} pasó a ${stageInfo(state.catalog, stage).name}.${n ? ` Se ${n === 1 ? "creó 1 servicio" : `crearon ${n} servicios`} en el Control maestro.` : ""}`);
});

// --- Órdenes de compra ----------------------------------------------------------------------------------

let poFilter = "todas";

export function renderOrders() {
  const billsOf = (p) => state.billing.filter((b) => b.purchaseOrderId === p.id);
  const sumKind = (p, kind) => billsOf(p).filter((b) => b.kind === kind).reduce((t, b) => t + (b.amount ?? 0), 0);
  const rows = state.purchaseOrders.map((p) => {
    const inv = sumKind(p, "factura");
    const paid = sumKind(p, "pago");
    const admin = p.status === "cancelada" ? "cancelada" : paid > 0 && p.amount !== null && paid >= p.amount - 0.005 ? "pagada" : inv > 0 ? "facturada" : "sin_facturar";
    return { p, inv, paid, admin, q: state.quotes.find((q) => q.id === p.quoteId) };
  });
  const pass = { todas: () => true, sin_facturar: (r) => r.admin === "sin_facturar", facturada: (r) => r.admin === "facturada", pagada: (r) => r.admin === "pagada" }[poFilter] ?? (() => true);
  const list = rows.filter(pass).filter((r) => matchesQuery(r.p.number, r.q?.number, r.q?.client, state.clients.find((c) => c.id === r.p.clientId)?.name, r.p.notes))
    .sort((a, b) => String(b.p.receivedAt ?? b.p.createdAt).localeCompare(String(a.p.receivedAt ?? a.p.createdAt)));
  const waiting = state.quotes.filter((q) => (q.stage === "aceptada" || q.stage === "pendiente_oc") && !state.purchaseOrders.some((p) => p.quoteId === q.id));
  const ADMIN = { sin_facturar: ["Sin facturar", "blocked"], facturada: ["Facturada, pago pendiente", "pending"], pagada: ["Pagada", "done"], cancelada: ["Cancelada", "idle"] };
  const n = (k) => rows.filter((r) => r.admin === k).length;
  const btn = (k, l) => `<button data-pofilter="${k}" aria-pressed="${poFilter === k}">${l}${k === "todas" ? "" : ` <small>${n(k)}</small>`}</button>`;
  $("comOrdenes").innerHTML = `
    <div class="kpis four">${kpi(rows.length, "Órdenes registradas")}${kpi(waiting.length, "Aceptadas esperando OC", "accent")}${kpi(n("sin_facturar"), "Sin facturar", "warn")}${kpi(n("facturada"), "Facturadas sin pago completo", "late")}</div>
    ${waiting.length ? `<div class="sec"><h4>Cotizaciones aceptadas que esperan su orden de compra</h4><ul class="plain">${waiting.map((q) => `<li><button class="link" data-open="quote" data-id="${esc(q.id)}">${esc(q.number || "Sin número")}</button> · ${esc(q.client || "–")} · ${stageTag(q.stage)} <span class="note">hace ${esc(ago(q.statusSince))}</span></li>`).join("")}</ul></div>` : ""}
    <div class="row between"><div class="seg-ctl" role="group" aria-label="Filtrar órdenes">${btn("todas", "Todas")}${btn("sin_facturar", "Sin facturar")}${btn("facturada", "Facturadas")}${btn("pagada", "Pagadas")}</div>
      ${canWrite() ? '<button class="primary" id="addPoBtn">Registrar orden de compra</button>' : ""}</div>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>OC</th><th>Cotización</th><th>Cliente</th><th>Llegada</th><th>Importe</th><th>Facturado</th><th>Pagado</th><th>Saldo</th><th>Seguimiento</th></tr></thead>
    <tbody>${list.map(({ p, inv, paid, admin, q }) => `<tr class="click" tabindex="0" data-open="po" data-id="${esc(p.id)}">
      <td><b>${esc(p.number || "Sin número")}</b></td><td>${esc(q?.number || "–")}</td><td>${esc(q?.client || state.clients.find((c) => c.id === p.clientId)?.name || "–")}</td>
      <td>${esc(fmtTs(p.receivedAt, "–"))}</td><td class="num">${esc(money(p.amount, p.currency) || "–")}</td><td class="num">${esc(money(inv, p.currency))}</td>
      <td class="num">${esc(money(paid, p.currency))}</td><td class="num">${p.amount !== null ? esc(money(p.amount - paid, p.currency)) : "–"}</td>
      <td><span class="tag t-${ADMIN[admin][1]}">${ADMIN[admin][0]}</span></td></tr>`).join("") || '<tr><td colspan="9" class="empty-row">Sin órdenes de compra con este filtro.</td></tr>'}</tbody></table></div>
    <p class="note">Seguimiento: sin facturas registradas es "Sin facturar"; con facturas y pagos que no cubren el importe, "Facturada, pago pendiente"; con pagos que cubren el importe, "Pagada".</p>`;
}

document.addEventListener("click", (e) => {
  const f = e.target.closest("[data-pofilter]");
  if (f) { poFilter = f.dataset.pofilter; renderOrders(); }
  if (e.target.closest("#addPoBtn")) openSheet("po");
});

registerSheet("po", (open) => {
  const quoteOpts = state.quotes.map((q) => ({ key: q.id, name: [q.number || "Sin número", q.client].filter(Boolean).join(" · ") }));
  if (!open.id) {
    return {
      label: "Registrar orden de compra",
      title: "Registrar orden de compra",
      body: `<form class="grid" data-rec="purchase-orders" data-fixed="{}">
        ${field({}, "quoteId", "Cotización", "enum", { options: quoteOpts, blankLabel: "Sin cotización" })}
        ${field({}, "number", "Número de OC")}${field({}, "receivedAt", "Llegada", "date")}
        ${field({}, "amount", "Importe", "number")}${field({}, "currency", "Moneda")}
        ${field({}, "notes", "Notas", "long", { full: true })}
        <div class="row full"><button class="primary" type="submit">Registrar</button></div></form>
        <p class="note">Si la ligas a una cotización, la cotización pasa a "Orden de compra recibida" y sus servicios que la esperaban siguen a "Pendiente de material".</p>`,
    };
  }
  const p = state.purchaseOrders.find((x) => x.id === open.id);
  if (!p) return null;
  const bills = state.billing.filter((b) => b.purchaseOrderId === p.id);
  return {
    label: "Orden de compra",
    title: `Orden de compra ${p.number || "sin número"}`,
    body: `<form class="grid" data-rec="purchase-orders" data-id="${esc(p.id)}" data-autosave="change">
        ${field(p, "quoteId", "Cotización", "enum", { options: quoteOpts, blankLabel: "Sin cotización" })}
        ${field(p, "number", "Número de OC")}${field(p, "receivedAt", "Llegada", "date")}${field(p, "status", "Estado", "enum", { list: "purchaseOrderStatuses", blank: false })}
        ${field(p, "amount", "Importe", "number")}${field(p, "currency", "Moneda")}
        ${field(p, "notes", "Notas", "long", { full: true })}${saveNote()}</form>
      ${p.quoteId ? `<p><button class="link" data-open="quote" data-id="${esc(p.quoteId)}">Abrir el expediente de la cotización</button></p>` : ""}
      <div class="sec"><h4>Facturas y pagos</h4>
        ${bills.map((b) => `<form class="grid three" data-rec="billing" data-id="${esc(b.id)}" data-autosave="change">
          ${field(b, "kind", "Tipo", "enum", { list: "billingKinds", blank: false })}${field(b, "number", "Folio o referencia")}${field(b, "at", "Fecha", "date")}
          ${field(b, "amount", "Importe", "number")}${field(b, "currency", "Moneda")}<div class="row end">${delBtn("billing", b.id, "registro")}</div></form>`).join("") || '<p class="note">Sin facturas ni pagos.</p>'}
        ${canWrite() ? `<form class="grid three" data-rec="billing" data-fixed='${esc(JSON.stringify({ purchaseOrderId: p.id, currency: p.currency }))}'>
          ${field({ kind: "factura" }, "kind", "Tipo", "enum", { list: "billingKinds", blank: false })}${field({}, "number", "Folio o referencia")}${field({}, "amount", "Importe", "number")}
          ${field({}, "at", "Fecha", "date")}<div class="row end full"><button type="submit">Agregar</button></div></form>` : ""}
      </div>
      <div class="row end">${delBtn("purchase-orders", p.id, "orden de compra")}</div>`,
  };
});

// --- Indicadores comerciales -------------------------------------------------------------------------------

let kPeriod = pref("period") || "anio";
let kCurrency = null;

function rangeFor(kind) {
  const now = new Date();
  if (kind === "mes") return periodRange("mes", now);
  if (kind === "mes_ant") return periodRange("mes", new Date(now.getFullYear(), now.getMonth() - 1, 15));
  if (kind === "trimestre") return periodRange("trimestre", now);
  if (kind === "anio_ant") return periodRange("anio", new Date(now.getFullYear() - 1, 5, 1));
  if (kind === "todo") return { from: "1900-01-01", to: "9999-12-31" };
  return periodRange("anio", now);
}

const pct = (x) => (x === null ? "–" : Math.round(x * 100) + " %");
const daysTxt = (x) => (x === null ? "–" : x.toLocaleString("es-MX", { maximumFractionDigits: 1 }) + " d");

function bars(rows, cur, empty) {
  if (!rows.length) return `<p class="note">${esc(empty)}</p>`;
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return `<div class="hbars">${rows.slice(0, 12).map((r) => `<div class="hrow" title="${esc(`${r.key}: ${money(r.amount, cur)}`)}"><span class="hname">${esc(r.key)}</span>
      <span class="htrack"><i class="g-sales" data-w="${((100 * r.amount) / max).toFixed(1)}%"></i></span><span class="hval">${esc(money(r.amount, cur))}</span></div>`).join("")}</div>
    ${rows.length > 12 ? `<p class="note">y ${rows.length - 12} más en la tabla.</p>` : ""}
    <details class="tableview"><summary>Ver como tabla</summary><table><thead><tr><th>Concepto</th><th>Importe</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.key)}</td><td>${esc(money(r.amount, cur))}</td></tr>`).join("")}</tbody></table></details>`;
}

export function renderIndicators() {
  const currencies = [...new Set([...state.quotes, ...state.purchaseOrders, ...state.billing].map((x) => x.currency ?? ""))];
  if (kCurrency === null || !currencies.includes(kCurrency)) {
    const counts = new Map(currencies.map((c) => [c, state.quotes.filter((q) => (q.currency ?? "") === c).length]));
    kCurrency = currencies.sort((a, b) => counts.get(b) - counts.get(a))[0] ?? "";
  }
  const range = rangeFor(kPeriod);
  const k = commercialIndicators(state.catalog, state, range, kCurrency);
  const cur = kCurrency;
  const PERIODS = [["mes", "Este mes"], ["mes_ant", "Mes anterior"], ["trimestre", "Este trimestre"], ["anio", "Este año"], ["anio_ant", "Año anterior"], ["todo", "Todo"]];
  const panel = (title, html) => `<figure class="panel"><figcaption>${esc(title)}</figcaption>${html}</figure>`;
  $("comIndicadores").innerHTML = `
    <div class="row">
      <label class="inline">Periodo <select id="kPeriod">${PERIODS.map(([v, l]) => `<option value="${v}" ${v === kPeriod ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="inline">Moneda de los importes <select id="kCurrency">${currencies.map((c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(c || "Sin moneda capturada")}</option>`).join("")}</select></label>
      <span class="note">${kPeriod === "todo" ? "Todo el historial" : `Del ${esc(day(range.from))} al ${esc(day(new Date(Date.parse(range.to + "T12:00:00Z") - 864e5).toISOString().slice(0, 10)))}`}</span>
    </div>
    <h3 class="h">Cotizaciones</h3>
    <div class="kpis six">${kpi(k.counts.elaboradas, "Elaboradas", "", "Entraron a Elaborando cotización (o una etapa posterior) en el periodo")}
      ${kpi(k.counts.enviadas, "Enviadas", "", "Fecha de envío en el periodo")}${kpi(k.counts.aceptadas, "Aceptadas", "", "Fecha de aceptación en el periodo")}
      ${kpi(k.counts.rechazadas, "Rechazadas", "", "Entraron a Rechazada en el periodo")}${kpi(k.counts.pendientes, "Pendientes de respuesta", "warn", "Hoy en Enviada, Pendiente de seguimiento o En negociación")}
      ${kpi(k.counts.vencidas, "Vencidas", "late", "Marcadas como Vencidas en el periodo, más las abiertas con la vigencia ya pasada")}</div>
    <div class="kpis four">${kpi(pct(k.acceptanceRate), "Tasa de aceptación", "accent", "Aceptadas entre las que el cliente decidió en el periodo (aceptadas + rechazadas, canceladas o vencidas)")}
      ${kpi(pct(k.poConversionRate), "Conversión a orden de compra", "", "De las aceptadas en el periodo, cuántas ya tienen orden de compra")}
      ${kpi(daysTxt(k.avgElaborationDays), "Tiempo promedio de elaboración", "", "De la solicitud (o el inicio de la elaboración) al envío, en días naturales, de las enviadas en el periodo")}
      ${kpi(daysTxt(k.avgResponseDays), "Tiempo promedio de respuesta del cliente", "", "Del envío a la decisión del cliente, en días naturales, de las decididas en el periodo")}</div>
    <h3 class="h">Importes${cur ? " en " + esc(cur) : ""}</h3>
    <div class="kpis six">${kpi(esc(money(k.amounts.quoted)), "Cotizado", "", "Importe total de las elaboradas en el periodo")}
      ${kpi(esc(money(k.amounts.accepted)), "Aceptado", "", "Importe aceptado (o el total si no se capturó) de las aceptadas en el periodo")}
      ${kpi(esc(money(k.amounts.withPo)), "Respaldado por OC", "", "Importe de las órdenes de compra recibidas en el periodo; si una orden no tiene importe, cuenta el aceptado de su cotización")}
      ${kpi(esc(money(k.amounts.pending)), "Pendiente de aceptación", "warn", "Importe total de las que hoy esperan respuesta")}
      ${kpi(esc(money(k.amounts.invoiced)), "Facturado", "", "Facturas con fecha en el periodo")}${kpi(esc(money(k.amounts.paid)), "Pagado", "", "Pagos recibidos con fecha en el periodo")}</div>
    ${k.missing.quotesWithoutAmount ? `<p class="note">${k.missing.quotesWithoutAmount} cotizaciones del periodo no tienen importe capturado y no suman.</p>` : ""}
    <h3 class="h">Ventas (importe aceptado)</h3>
    <div class="charts">${panel("Por cliente", bars(k.sales.byClient, cur, "Sin ventas en el periodo."))}${panel("Por tipo de servicio", bars(k.sales.byService, cur, "Sin ventas en el periodo."))}
      ${panel("Por consultor", bars(k.sales.byConsultant, cur, "Sin ventas en el periodo."))}${panel("Por mes", bars(k.sales.byMonth, cur, "Sin ventas en el periodo."))}
      ${panel("Por trimestre", bars(k.sales.byQuarter, cur, "Sin ventas en el periodo."))}${panel("Por año", bars(k.sales.byYear, cur, "Sin ventas en el periodo."))}</div>
    <details class="panel"><summary>Cómo se calcula cada indicador</summary><ul class="plain criteria">
      <li><b>Elaboradas</b>: cotizaciones que entraron a "Elaborando cotización" (o a una etapa posterior) en el periodo.</li>
      <li><b>Enviadas</b>: fecha de envío capturada o, si falta, la primera entrada a Enviada, Pendiente de seguimiento o En negociación.</li>
      <li><b>Aceptadas</b>: fecha de aceptación capturada o, si falta, la primera entrada a Aceptada, Pendiente de OC u OC recibida.</li>
      <li><b>Tasa de aceptación</b>: aceptadas ÷ (aceptadas + rechazadas + canceladas + vencidas), contando la primera decisión del cliente en el periodo.</li>
      <li><b>Conversión a OC</b>: de las aceptadas en el periodo, las que tienen una orden de compra registrada o pasaron por "OC recibida".</li>
      <li><b>Cotizado, aceptado, facturado y pagado</b> son importes distintos: cotizado es el total de la cotización, aceptado el importe aceptado (o el total si no se capturó), facturado y pagado salen de los registros de facturas y pagos.</li>
      <li><b>Ventas por tipo de servicio</b>: si todas las partidas tienen precio unitario, el importe aceptado se reparte en proporción a precio × cantidad; si faltan precios, las que lo tienen suman precio × cantidad y el resto aparece como "Sin desglose por partida".</li>
      <li><b>Ventas por consultor</b>: el consultor responsable de la cotización o, si falta, el vendedor.</li>
      <li>Los importes solo suman la moneda elegida; los conteos incluyen todas.</li></ul></details>`;
  applySizes($("comIndicadores"));
  $("kPeriod").onchange = (e) => { kPeriod = pref("period", e.target.value); renderIndicators(); };
  $("kCurrency").onchange = (e) => { kCurrency = e.target.value; renderIndicators(); };
}

export function renderCommercial(view) {
  if (view === "clientes") renderClients();
  if (view === "comercial") renderPipeline();
  if (view === "ordenes") renderOrders();
  if (view === "indicadores") renderIndicators();
}
