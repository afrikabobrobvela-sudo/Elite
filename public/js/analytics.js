// Fase 5: Inicio (tablero), Indicadores operativos, indicadores de productividad y la consulta de
// los registros que originan cada número (con descarga a Excel).
import { isoDay, parseDay } from "/business-days.js";
import {
  $, activityMs, activityTypeOf, applySizes, canWrite, esc, fmtClock, fmtHours, fmtTime, fmtTs, openSheet, registerSheet, state,
} from "./core.js";
import { myName, paused, running } from "./activities.js";
import {
  blockReason, DASHBOARD_CARDS, dashboardCards, finishedOn, isFinished, operationalIndicators, PHASES, productivity, serviceFacts, STATUS_FILTERS,
} from "./analytics-model.js";
import { norm } from "./model.js";
import { alertsNow } from "./planning.js";
import { calendarItems, waitingOnOf } from "./planning-model.js";
import { followUpDue } from "./quotes.js";
import { download, writeXlsx } from "./xlsx.js";

const DAY = 864e5;
const cat = () => state.catalog;
const opt = (list, key) => cat()[list]?.find((o) => o.key === key);
const tag = (list, key, text) => `<span class="tag t-${esc(opt(list, key)?.tone ?? "idle")}">${esc(text ?? opt(list, key)?.name ?? key ?? "–")}</span>`;
const today = () => isoDay(new Date());
const pref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k) ?? "";
    localStorage.setItem(k, v);
  } catch { /* sin almacenamiento */ }
  return v ?? "";
};
const svcLabel = (s) => [s.quote, s.itemNo && `P${s.itemNo}`, s.code || s.test].filter(Boolean).join(" · ") || "Servicio";
const people = () => [...new Set([...state.samples.map((s) => s.consultant), ...state.activities.map((a) => a.consultant), ...state.schedule.map((x) => x.responsible), myName()].filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, "es"));
const mineFn = (who) => (name) => !who || norm(name ?? "") === norm(who);
const pct = (v) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
const days1 = (v) => (v === null || v === undefined ? "–" : `${v.toFixed(1)} d`);
const hrs = (ms) => fmtHours(ms);

// --- Consulta de registros (desde cualquier número) y descarga a Excel ---------------------------

const COLS = {
  services: [
    ["Cotización", (s) => s.quote], ["Partida", (s) => s.itemNo], ["Cliente", (s) => s.client], ["Ensayo", (s) => s.test],
    ["Norma", (s) => [s.standard, s.standardVersion].filter(Boolean).join(" ")], ["Responsable", (s) => s.consultant],
    ["Etapa", (s) => opt("stages", s.stage)?.name ?? s.stage], ["Fecha compromiso", (s) => s.dueOn], ["Finalizado", (s) => finishedOn(cat(), s)],
  ],
  quotes: [
    ["Cotización", (q) => q.number], ["Cliente", (q) => q.client], ["Etapa", (q) => opt("commercialStages", q.stage)?.name ?? q.stage],
    ["Importe", (q) => q.amount], ["Moneda", (q) => q.currency], ["Desde", (q) => (q.statusSince ?? "").slice(0, 10)],
  ],
  activities: [
    ["Inicio", (a) => fmtTs(a.startedAt)], ["Actividad", (a) => activityTypeOf(a.type)?.name], ["Consultor", (a) => a.consultant],
    ["Vínculo", (a) => linkText(a)], ["Horas", (a) => Math.round((activityMs(a) / 36e5) * 100) / 100], ["Nota", (a) => a.note],
  ],
  reports: [["Informe", (r) => r.number], ["Estado", (r) => opt("reportStatuses", r.status)?.name ?? r.status], ["Elaboró", (r) => r.author], ["Emitido", (r) => (r.issuedAt ?? "").slice(0, 10)]],
  attention: [["Qué", (a) => a.title], ["Tipo", (a) => a.what], ["De quién depende", (a) => opt("waitingOn", a.waitingOn)?.name], ["Límite", (a) => a.dueOn ?? ""]],
};
const OPEN = { services: "sample", quotes: "quote", activities: "activity", reports: "report", attention: null };

function linkText(a) {
  const s = a.sampleId && state.samples.find((x) => x.id === a.sampleId);
  const q = a.quoteId && state.quotes.find((x) => x.id === a.quoteId);
  const c = a.clientId && state.clients.find((x) => x.id === a.clientId);
  return [c?.name, q?.number, s && svcLabel(s)].filter(Boolean).join(" · ");
}

function attentionItems(who) {
  const mine = mineFn(who);
  const alerts = alertsNow().active.filter((a) => a.waitingOn === "yo").map((a) => ({ key: "a:" + a.key, title: a.title, what: a.ruleName, waitingOn: a.waitingOn, dueOn: a.dueOn, priority: a.priority, target: a.target }));
  const tasks = state.tasks.filter((t) => t.status === "abierta" && t.waitingOn === "yo" && mine(t.responsible))
    .map((t) => ({ key: "t:" + t.id, title: t.title, what: "Tarea", waitingOn: t.waitingOn, dueOn: t.dueOn, priority: t.priority, target: { kind: "task", id: t.id } }));
  return [...alerts, ...tasks];
}

function recordsOf(kind, ids, who) {
  const set = new Set(ids);
  if (kind === "services") return state.samples.filter((s) => set.has(s.id));
  if (kind === "quotes") return state.quotes.filter((q) => set.has(q.id));
  if (kind === "activities") return state.activities.filter((a) => set.has(a.id));
  if (kind === "reports") return state.reports.filter((r) => set.has(r.id));
  return attentionItems(who).filter((a) => set.has(a.key));
}

const openAttrs = (kind, r) => {
  if (kind !== "attention") return `data-open="${OPEN[kind]}" data-id="${esc(r.id)}"`;
  const t = r.target;
  const map = { service: "sample", quote: "quote", equipment: "equipment", schedule: "schedule", task: "task" };
  return t && map[t.kind] ? `data-open="${map[t.kind]}" data-id="${esc(t.id)}"` : "";
};

/** Abre la lista de registros detrás de un número. */
export const drill = (title, kind, ids, rule = "") => openSheet("drill", "", { title, kind, ids, rule, who: currentWho() });

registerSheet("drill", (open) => {
  const { title, kind, ids, rule } = open.opts;
  const list = recordsOf(kind, ids ?? [], open.opts.who);
  const cols = COLS[kind];
  return {
    label: "Registros del indicador", title, wide: true,
    sub: `<p class="note">${list.length} registro${list.length === 1 ? "" : "s"}${rule ? ` · ${esc(rule)}` : ""}</p>`,
    body: `<div class="row"><button id="drillXlsx" ${list.length ? "" : "disabled"}>Descargar Excel</button></div>
      <div class="tbl-scroll"><table class="dtable"><thead><tr>${cols.map(([h]) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${list.map((r) => `<tr class="click" tabindex="0" ${openAttrs(kind, r)}>${cols.map(([, f]) => `<td>${esc(f(r) ?? "")}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}" class="empty-row">Sin registros.</td></tr>`}</tbody></table></div>`,
    bind: () => {
      const b = $("drillXlsx");
      if (b) b.onclick = () => exportRows(title, cols, list);
    },
  };
});

function exportRows(title, cols, list) {
  const rows = [cols.map(([h]) => h), ...list.map((r) => cols.map(([, f]) => f(r) ?? ""))];
  const name = title.replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 31) || "Datos";
  download(writeXlsx([{ name, rows, widths: cols.map(() => 18) }]), `elite-${norm(title).replace(/\s+/g, "-").slice(0, 40)}-${today()}.xlsx`);
}

/** Barras horizontales; cada barra abre sus registros. */
function bars(rows, { kind = "services", title, fmt = (v) => String(v), max, limit = 10, unit = "" } = {}) {
  const shown = rows.slice(0, limit);
  const top = max ?? Math.max(1, ...shown.map((r) => r.value));
  if (!shown.length) return '<p class="note">Sin datos con estos filtros.</p>';
  return `<div class="hbars">${shown.map((r, i) => `<button class="hrow drill" data-drill="${esc(title)}|${i}" data-tip="${esc(`${r.label}: ${fmt(r.value)}${unit}`)}">
      <span class="hname">${esc(r.label)}</span><span class="htrack"><i class="g-bar1" data-w="${((100 * r.value) / top).toFixed(1)}%"></i></span><span class="hval">${esc(fmt(r.value))}${unit}</span></button>`).join("")}</div>
    ${rows.length > limit ? `<p class="note">Y ${rows.length - limit} más.</p>` : ""}`;
}

// Registro de lo que abre cada barra (se rellena al dibujar).
let drillMap = new Map();
const keep = (title, kind, rows) => rows.forEach((r, i) => drillMap.set(`${title}|${i}`, { title: `${title}: ${r.label}`, kind, ids: r.ids }));

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-drill]");
  if (!b) return;
  const d = drillMap.get(b.dataset.drill);
  if (d) drill(d.title, d.kind, d.ids, d.rule);
});

// --- Inicio / Dashboard --------------------------------------------------------------------------

const currentWho = () => pref("elite.plan.me");
const cardsKey = () => "elite.dash.cards." + norm(currentWho() || "todos");
const hiddenCards = () => new Set(pref(cardsKey()).split(",").filter(Boolean));
let customizing = false;

export function renderDashboard() {
  const host = $("dashHost");
  if (host.contains(document.activeElement) && document.activeElement.tagName === "SELECT") return;
  drillMap = new Map();
  const who = currentWho();
  const mine = mineFn(who);
  const attention = attentionItems(who);
  const counts = dashboardCards(cat(), state, { mine, followUpDue: (q) => followUpDue(q) !== null, attention }, Date.now());
  const hidden = hiddenCards();
  const t0 = today();
  const late = new Set(["svc_vencidos"]);
  const warn = new Set(["svc_por_vencer", "cot_seguimiento", "mi_atencion"]);
  for (const c of DASHBOARD_CARDS) drillMap.set("card|" + c.key, { title: c.name, kind: c.kind, ids: counts[c.key], rule: c.rule });

  const open = state.samples.filter((s) => !isFinished(cat(), s) && mine(s.consultant));
  // Actividades prioritarias del día: alertas altas, tareas que vencen hoy o antes y lo programado hoy.
  const from = parseDay(t0).toISOString();
  const to = new Date(parseDay(t0).getTime() + DAY).toISOString();
  const agenda = calendarItems(cat(), state, from, to).filter((it) => it.type === "schedule" && mine(it.item.responsible));
  const priority = [
    ...attention.filter((a) => a.priority === "alta" || (a.dueOn && a.dueOn <= t0)).slice(0, 8)
      .map((a) => `<li><span class="tag t-${a.priority === "alta" ? "late" : "pending"}">${esc(opt("taskPriorities", a.priority)?.name ?? "")}</span> <button class="link" ${openAttrs("attention", a)}>${esc(a.title)}</button> <span class="note">${esc(a.what)}</span></li>`),
    ...agenda.map((it) => `<li><span class="when">${esc(fmtTime(it.start))}</span> <button class="link" data-open="schedule" data-id="${esc(it.item.id)}">${esc(it.item.title || opt("scheduleKinds", it.kind)?.name)}${it.service ? " · " + esc(svcLabel(it.service)) : ""}</button></li>`),
  ];
  const upcoming = open.filter((s) => s.dueOn && s.dueOn >= t0).sort((a, b) => a.dueOn.localeCompare(b.dueOn)).slice(0, 8);
  const blocked = open.map((s) => ({ s, why: blockReason(cat(), s) })).filter((x) => x.why);
  const follow = state.quotes.filter((q) => mine(q.consultant || q.salesRep) && followUpDue(q) !== null).slice(0, 6);
  const week = Array.from({ length: 7 }, (_, i) => isoDay(new Date(parseDay(t0).getTime() + i * DAY + 12 * 36e5)));
  const weekItems = calendarItems(cat(), state, from, new Date(parseDay(t0).getTime() + 7 * DAY).toISOString());
  const byColumn = cat().boardColumns.map((c) => {
    const ids = open.filter((s) => opt("stages", s.stage)?.column === c.key).map((s) => s.id);
    return { label: c.name, value: ids.length, ids };
  });
  keep("Servicios por etapa", "services", byColumn);
  const recent = [
    ...state.samples.flatMap((s) => (s.history ?? []).filter((h) => h.at).map((h) => ({ at: h.at, html: `<button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(svcLabel(s))}</button> pasó a ${esc(opt("stages", h.stage)?.name ?? h.stage)}` }))),
    ...state.quotes.flatMap((q) => (q.history ?? []).filter((h) => h.at && h.stage).map((h) => ({ at: h.at, html: `<button class="link" data-open="quote" data-id="${esc(q.id)}">${esc(q.number || "Cotización")}</button>: ${esc(opt("commercialStages", h.stage)?.name ?? h.stage)}` }))),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  // Productividad personal: hoy y esta semana.
  const ws = parseDay(t0);
  ws.setDate(ws.getDate() - ((ws.getDay() + 6) % 7));
  const p = productivity(cat(), state, { from: isoDay(ws), to: t0, consultant: who, includeUnassigned: true }, Date.now());
  const pToday = productivity(cat(), state, { from: t0, to: t0, consultant: who, includeUnassigned: true }, Date.now());
  const a = running();
  const ps = paused();
  const card = (c) => `<button class="kpi click drill-card ${late.has(c.key) && counts[c.key].length ? "late" : warn.has(c.key) && counts[c.key].length ? "warn" : ""}" data-drill="card|${c.key}" title="${esc(c.rule)}"><b>${counts[c.key].length}</b><span>${esc(c.name)}</span></button>`;
  host.innerHTML = `
    <div class="row between">
      <label class="inline">Ver como <select id="dashWho"><option value="">Todo el laboratorio</option>${people().map((n) => `<option ${norm(n) === norm(who) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      <button id="dashCustom" aria-expanded="${customizing}">Personalizar tarjetas</button>
    </div>
    ${customizing ? `<fieldset class="panel checks dash-pick"><legend>Tarjetas visibles${who ? ` para ${esc(who)}` : ""} (se recuerda en este navegador)</legend>
      ${DASHBOARD_CARDS.map((c) => `<label class="check"><input type="checkbox" data-card="${c.key}" ${hidden.has(c.key) ? "" : "checked"}> ${esc(c.name)}</label>`).join("")}</fieldset>` : ""}
    <div class="kpis dash-cards">${DASHBOARD_CARDS.filter((c) => !hidden.has(c.key)).map(card).join("")}</div>
    <div class="dash-grid">
      <section class="panel"><h3 class="h">Actividades prioritarias del día</h3><ul class="plain agenda">${priority.join("") || '<li class="note">Nada urgente para hoy.</li>'}</ul></section>
      <section class="panel timer-card"><h3 class="h">Actividad en curso</h3>
        ${a ? `<p><b>${esc(activityTypeOf(a.type)?.name)}</b>${linkText(a) ? ` · ${esc(linkText(a))}` : ""}</p><p class="big-clock" id="dashClock">${esc(fmtClock(activityMs(a)))}</p><p class="note">desde ${esc(fmtTime(a.startedAt))}. Se pausa o termina en la barra de arriba.</p>`
          : ps ? `<p>En pausa: <b>${esc(activityTypeOf(ps.type)?.name)}</b></p><p class="note">Se reanuda en la barra de arriba.</p>`
          : `<p class="note">No hay una actividad corriendo.${canWrite() ? " Inicia una en la barra de arriba." : ""}</p>`}
        <div class="kpis two">${`<div class="kpi"><b>${hrs(pToday.totalMs)}</b><span>Registrado hoy</span></div><div class="kpi"><b>${hrs(p.totalMs)}</b><span>Esta semana</span></div>`}</div>
        <div class="stackbar" aria-label="Tiempo de la semana por tipo">${p.byGroup.map((g) => `<i class="g-${esc(g.key)}" data-w="${p.totalMs ? ((100 * g.ms) / p.totalMs).toFixed(1) : 0}%" data-tip="${esc(`${g.label}: ${hrs(g.ms)}`)}"></i>`).join("")}</div>
        <p class="note">${p.byGroup.map((g) => `${esc(g.label)} ${hrs(g.ms)}`).join(" · ") || "Sin tiempo registrado esta semana."}</p>
        <button class="link" data-nav-go="productividad">Ver mi productividad</button></section>
      <section class="panel"><h3 class="h">Próximos compromisos con clientes</h3><ul class="plain">${upcoming.map((s) => `<li><span class="when">${esc(s.dueOn)}</span> <button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(svcLabel(s))}</button> · ${esc(s.client || "")} ${tag("stages", s.stage)}</li>`).join("") || '<li class="note">Sin fechas compromiso próximas.</li>'}</ul></section>
      <section class="panel"><h3 class="h">Servicios bloqueados (${blocked.length})</h3><ul class="plain">${blocked.slice(0, 8).map(({ s, why }) => `<li><button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(svcLabel(s))}</button> · <b>${esc(why)}</b> ${tag("waitingOn", waitingOnOf(cat(), s))}</li>`).join("") || '<li class="note">Ninguno.</li>'}</ul>
        ${blocked.length > 8 ? `<button class="link" data-drill="blocked|0">Ver los ${blocked.length}</button>` : ""}</section>
      <section class="panel"><h3 class="h">Cotizaciones que requieren seguimiento</h3><ul class="plain">${follow.map((q) => `<li><button class="link" data-open="quote" data-id="${esc(q.id)}">${esc(q.number || "Sin número")}</button> · ${esc(q.client || "")} <span class="note">${followUpDue(q)} días sin contacto</span></li>`).join("") || '<li class="note">Ninguna.</li>'}</ul></section>
      <section class="panel"><div class="row between"><h3 class="h">Próximos 7 días</h3><button class="link" data-nav-go="calendario">Abrir el calendario</button></div>
        <div class="mini-week">${week.map((d) => {
          const its = weekItems.filter((it) => (it.type === "due" ? it.service.dueOn === d : isoDay(new Date(it.start)) <= d && isoDay(new Date(Date.parse(it.end) - 1)) >= d));
          const due = its.filter((it) => it.type === "due").length;
          return `<div><b>${esc(parseDay(d).toLocaleDateString("es-MX", { weekday: "short", day: "numeric" }))}</b><span>${its.length - due} actividades</span>${due ? `<span class="chip late">${due} compromiso${due === 1 ? "" : "s"}</span>` : ""}</div>`;
        }).join("")}</div></section>
      <section class="panel"><h3 class="h">Servicios abiertos por etapa</h3>${bars(byColumn, { title: "Servicios por etapa", limit: 5 })}</section>
      <section class="panel"><h3 class="h">Actividad reciente</h3><ul class="plain">${recent.map((r) => `<li><span class="when">${esc(fmtTs(r.at))}</span> ${r.html}</li>`).join("") || '<li class="note">Sin movimientos.</li>'}</ul></section>
    </div>
    <p class="note">Pasa el cursor sobre una tarjeta para ver qué cuenta; al hacer clic se abren sus registros, que se pueden descargar a Excel.</p>`;
  drillMap.set("blocked|0", { title: "Servicios bloqueados", kind: "services", ids: blocked.map((x) => x.s.id) });
  applySizes(host);
}

setInterval(() => {
  const a = running();
  if (a && $("dashClock")) $("dashClock").textContent = fmtClock(activityMs(a));
}, 1000);

document.addEventListener("change", (e) => {
  if (e.target.id === "dashWho") { pref("elite.plan.me", e.target.value); renderDashboard(); }
  const c = e.target.dataset?.card;
  if (c) {
    const h = hiddenCards();
    e.target.checked ? h.delete(c) : h.add(c);
    pref(cardsKey(), [...h].join(","));
    renderDashboard();
  }
});
document.addEventListener("click", (e) => {
  if (e.target.closest("#dashCustom")) { customizing = !customizing; renderDashboard(); }
});

// --- Indicadores operativos ----------------------------------------------------------------------

const PERIODS = [["mes", "Este mes"], ["trimestre", "Este trimestre"], ["anio", "Este año"], ["12m", "Últimos 12 meses"], ["todo", "Todo"]];
const opf = { period: "12m", client: "", consultant: "", test: "", status: "finalizados" };

function periodOf(key) {
  const d = new Date();
  const t = today();
  if (key === "mes") return { from: t.slice(0, 7) + "-01", to: t };
  if (key === "trimestre") return { from: `${d.getFullYear()}-${String(Math.floor(d.getMonth() / 3) * 3 + 1).padStart(2, "0")}-01`, to: t };
  if (key === "anio") return { from: `${d.getFullYear()}-01-01`, to: t };
  if (key === "12m") { const x = new Date(d.getFullYear(), d.getMonth() - 11, 1); return { from: isoDay(x), to: t }; }
  return { from: null, to: null };
}

const sel = (id, label, values, cur, all = "Todos") => `<label class="inline">${label} <select id="${id}"><option value="">${all}</option>${values.map((v) => `<option ${norm(v) === norm(cur) ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

export function renderOperational() {
  const host = $("opsHost");
  if (host.contains(document.activeElement) && document.activeElement.tagName === "SELECT") return;
  drillMap = new Map();
  const range = periodOf(opf.period);
  const f = { ...range, client: opf.client, consultant: opf.consultant, test: opf.test, status: opf.status };
  const r = operationalIndicators(cat(), state, f, Date.now());
  const chart = (title, rows, opts = {}) => { keep(title, opts.kind ?? "services", rows); return `<figure class="panel"><figcaption>${esc(title)}</figcaption>${bars(rows, { title, ...opts })}</figure>`; };
  const c = r.compliance;
  const compRows = [
    { label: "Anticipados", value: c.early.length, ids: c.early },
    { label: "En la fecha", value: c.onTime.length, ids: c.onTime },
    { label: "Fuera de plazo", value: c.late.length, ids: c.late },
    { label: "Sin fecha compromiso", value: c.noDue.length, ids: c.noDue },
  ];
  keep("Cumplimiento de fechas compromiso", "services", compRows);
  const avgRows = Object.entries(r.averages).map(([k, v]) => ({ label: PHASES[k].name, value: v.value ?? 0, ids: v.ids, n: v.n }));
  keep("Tiempos promedio", "services", avgRows);
  const stopRows = [
    { label: "Detenidos por falta de material", value: r.stopped.material.length, ids: r.stopped.material },
    { label: "Detenidos por falta de orden de compra", value: r.stopped.po.length, ids: r.stopped.po },
    { label: "Informes detenidos por falta de pago", value: r.stopped.payment.length, ids: r.stopped.payment },
  ];
  keep("Servicios detenidos", "services", stopRows);
  const eqRows = r.equipmentUse.map((e) => ({ label: e.label, value: e.value, ids: e.ids }));
  host.innerHTML = `
    <div class="row filters">
      <label class="inline">Periodo <select id="opPeriod">${PERIODS.map(([k, l]) => `<option value="${k}" ${opf.period === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="inline">Estado <select id="opStatus">${STATUS_FILTERS.map((s) => `<option value="${s.key}" ${opf.status === s.key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      ${sel("opClient", "Cliente", uniq(state.samples.map((s) => s.client)), opf.client)}
      ${sel("opWho", "Consultor", uniq(state.samples.map((s) => s.consultant)), opf.consultant)}
      ${sel("opTest", "Ensayo", uniq(state.samples.map((s) => s.test)), opf.test)}
      <button id="opXlsx">Descargar Excel</button>
    </div>
    <div class="kpis four">
      <button class="kpi click" data-drill="opsAll|0"><b>${r.total}</b><span>Servicios en los indicadores</span></button>
      <button class="kpi click" data-drill="Cumplimiento de fechas compromiso|2"><b>${pct(c.rate)}</b><span>Cumplimiento de fecha compromiso (${c.withDue} con fecha)</span></button>
      <button class="kpi click" data-drill="Tiempos promedio|0"><b>${days1(r.averages.ejecucion.value)}</b><span>Ejecución promedio (días hábiles)</span></button>
      <button class="kpi click ${r.stopped.material.length + r.stopped.po.length + r.stopped.payment.length ? "warn" : ""}" data-drill="Servicios detenidos|0"><b>${r.stopped.material.length + r.stopped.po.length + r.stopped.payment.length}</b><span>Detenidos por material, OC o pago</span></button>
    </div>
    <div class="charts ops">
      ${chart("Servicios realizados por mes", r.byMonth, { limit: 24, max: Math.max(1, ...r.byMonth.map((x) => x.value)) })}
      <figure class="panel"><figcaption>Cumplimiento de fechas compromiso</figcaption>${bars(compRows, { title: "Cumplimiento de fechas compromiso" })}</figure>
      <figure class="panel"><figcaption>Tiempos promedio (días hábiles)</figcaption>${bars(avgRows, { title: "Tiempos promedio", fmt: (v) => v.toFixed(1), unit: " d" })}
        <p class="note">${avgRows.map((x) => `${esc(x.label)}: ${x.n} servicios con fechas`).join(" · ")}</p></figure>
      <figure class="panel"><figcaption>Servicios detenidos (hoy)</figcaption>${bars(stopRows, { title: "Servicios detenidos" })}</figure>
      ${chart("Servicios por tipo de ensayo", r.byTest)}
      ${chart("Servicios por norma", r.byStandard)}
      ${chart("Servicios por cliente", r.byClient)}
      ${chart("Servicios por consultor", r.byConsultant)}
      ${chart("Servicios por equipo", r.byEquipment)}
      ${chart("Carga de trabajo por consultor (servicios abiertos)", r.workload)}
      ${chart("Principales causas de retraso", r.delayCauses)}
      ${chart("Ocupación de equipos", eqRows, { fmt: (v) => Math.round(v * 100) + "%", max: 1 })}
    </div>
    <details class="panel"><summary>Cómo se calcula cada indicador</summary><ul class="note">
      <li><b>Periodo y estado</b>: "Finalizados en el periodo" toma los servicios cuya fecha real de finalización (la capturada, o la de su paso a Informe enviado) cae en el periodo; "En proceso" toma los abiertos hoy, sin importar el periodo.</li>
      <li><b>Cumplimiento</b>: entre los finalizados con fecha compromiso, los que terminaron antes o el mismo día. Los vencidos que siguen abiertos no cuentan aquí; se ven en el tablero.</li>
      <li><b>Ejecución</b>: días hábiles de Recibido por consultor (o el primer paso de evaluación) a Informe terminado. <b>Informe</b>, <b>revisión</b> y <b>liberación</b>: días hábiles desde que entró a esas etapas hasta que salió de ellas.</li>
      <li><b>Detenidos</b>: servicios abiertos hoy en Pendiente de material, Pendiente de orden de compra (al inicio o al cierre) o Pendiente de pago.</li>
      <li><b>Causa de retraso</b>: para cada servicio que terminó fuera de plazo o ya venció, la etapa en la que pasó más tiempo.</li>
      <li><b>Servicios por equipo</b>: el equipo de su actividad programada o, si no tiene, el escrito en el campo "Equipo".</li>
      <li><b>Ocupación de equipos</b>: horas-lugar programadas en el periodo (sin las canceladas) entre las horas-lugar que caben (lugares × horas del periodo). Sin periodo, los últimos 30 días.</li>
    </ul></details>`;
  drillMap.set("opsAll|0", { title: "Servicios en los indicadores", kind: "services", ids: [...new Set([...r.byClient.flatMap((x) => x.ids)])] });
  host.dataset.ids = JSON.stringify([...new Set(r.byClient.flatMap((x) => x.ids))]);
  applySizes(host);
}

document.addEventListener("change", (e) => {
  const id = e.target.id;
  const map = { opPeriod: "period", opStatus: "status", opClient: "client", opWho: "consultant", opTest: "test" };
  if (map[id]) { opf[map[id]] = e.target.value; e.target.blur(); renderOperational(); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#opXlsx")) return;
  const ids = JSON.parse($("opsHost").dataset.ids || "[]");
  const list = recordsOf("services", ids);
  const extra = [["Ejecución (días hábiles)", (s) => serviceFacts(cat(), s).executionDays ?? ""], ["Cumplimiento", (s) => ({ anticipado: "Anticipado", a_tiempo: "En la fecha", fuera: "Fuera de plazo", vencido: "Vencido" })[serviceFacts(cat(), s).compliance] ?? ""]];
  exportRows("Indicadores operativos", [...COLS.services, ...extra], list);
});

// --- Indicadores de productividad (dentro de Mi productividad) -----------------------------------

const ppf = { period: "mes", consultant: null };

export function renderProductivityIndicators() {
  const host = $("prodIndicators");
  if (!host || (host.contains(document.activeElement) && document.activeElement.tagName === "SELECT")) return;
  drillMap = new Map([...drillMap].filter(([k]) => !k.startsWith("prod:")));
  const who = ppf.consultant ?? currentWho();
  const range = periodOf(ppf.period);
  const from = range.from ?? (state.activities.map((a) => a.startedAt.slice(0, 10)).sort()[0] ?? today());
  const p = productivity(cat(), state, { from, to: range.to ?? today(), consultant: who, includeUnassigned: true }, Date.now());
  const toRows = (list) => list.map((x) => ({ label: x.label, value: x.ms / 36e5, ids: x.ids }));
  const chart = (title, list) => {
    const rows = toRows(list);
    keep("prod:" + title, "activities", rows);
    return `<figure class="panel"><figcaption>${esc(title)}</figcaption>${bars(rows, { title: "prod:" + title, fmt: (v) => hrs(v * 36e5) })}</figure>`;
  };
  const groups = cat().activityGroups.map((g) => p.byGroup.find((x) => x.key === g.key) ?? { key: g.key, label: g.name, ms: 0 });
  const periodRows = (list, labelOf) => list.map((x) => `<tr><td>${esc(labelOf(x.label))}</td><td class="num">${hrs(x.ms)}</td></tr>`).join("");
  drillMap.set("prod:quotes", { title: "Cotizaciones enviadas", kind: "quotes", ids: p.counts.quotes });
  drillMap.set("prod:finished", { title: "Servicios finalizados", kind: "services", ids: p.counts.finished });
  drillMap.set("prod:reports", { title: "Informes elaborados", kind: "reports", ids: p.counts.reports });
  drillMap.set("prod:late", { title: "Finalizados fuera de plazo", kind: "services", ids: p.compliance.lateIds });
  const load = p.workload.map((w) => ({ label: w.label, value: w.open.length, ids: w.open, planned: w.plannedHours }));
  keep("prod:Carga", "services", load);
  host.innerHTML = `
    <div class="row between">
      <h3 class="h">Indicadores de productividad</h3>
      <div class="row">
        <label class="inline">Periodo <select id="ppPeriod">${PERIODS.map(([k, l]) => `<option value="${k}" ${ppf.period === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${sel("ppWho", "Consultor", people(), who, "Todo el laboratorio")}
      </div>
    </div>
    <div class="kpis six">
      <div class="kpi"><b>${hrs(p.totalMs)}</b><span>Horas trabajadas</span></div>
      <div class="kpi"><b>${hrs(p.avgPerDayMs)}</b><span>Promedio por día</span></div>
      <button class="kpi click" data-drill="prod:quotes"><b>${p.counts.quotes.length}</b><span>Cotizaciones enviadas</span></button>
      <button class="kpi click" data-drill="prod:finished"><b>${p.counts.finished.length}</b><span>Servicios finalizados</span></button>
      <button class="kpi click" data-drill="prod:reports"><b>${p.counts.reports.length}</b><span>Informes elaborados</span></button>
      <button class="kpi click" data-drill="prod:late"><b>${pct(p.compliance.rate)}</b><span>Cumplimiento de fecha compromiso</span></button>
    </div>
    <div class="kpis four">${groups.map((g) => `<div class="kpi"><b>${p.totalMs ? Math.round((100 * g.ms) / p.totalMs) : 0}%</b><span><i class="sw g-${esc(g.key)}"></i> ${esc(g.label)} · ${hrs(g.ms)}</span></div>`).join("")}</div>
    <p class="note">Ejecución promedio de los servicios finalizados: ${days1(p.avgExecutionDays)} hábiles. Tiempo sin vincular a cliente, cotización o servicio: ${hrs(p.unlinkedMs)}.</p>
    <div class="charts ops">
      ${chart("Tiempo por actividad", p.byType)}
      ${chart("Tiempo por cliente", p.byClient)}
      ${chart("Tiempo por cotización", p.byQuote)}
      ${chart("Tiempo por servicio", p.byService)}
      <figure class="panel"><figcaption>Horas por semana y por mes</figcaption><div class="row two-tables">
        <table class="dtable"><thead><tr><th>Semana (lunes)</th><th>Horas</th></tr></thead><tbody>${periodRows(p.perWeek.slice(-12), (l) => l) || '<tr><td colspan="2" class="empty-row">Sin tiempo.</td></tr>'}</tbody></table>
        <table class="dtable"><thead><tr><th>Mes</th><th>Horas</th></tr></thead><tbody>${periodRows(p.perMonth.slice(-12), (l) => l) || '<tr><td colspan="2" class="empty-row">Sin tiempo.</td></tr>'}</tbody></table></div></figure>
      <figure class="panel"><figcaption>Distribución de carga (servicios abiertos y horas programadas a 14 días)</figcaption>
        <div class="hbars">${load.slice(0, 10).map((w, i) => `<button class="hrow drill" data-drill="prod:Carga|${i}"><span class="hname">${esc(w.label)}</span><span class="htrack"><i class="g-bar1" data-w="${((100 * w.value) / Math.max(1, ...load.map((x) => x.value))).toFixed(1)}%"></i></span><span class="hval">${w.value} · ${Math.round(w.planned)} h</span></button>`).join("") || '<p class="note">Sin servicios abiertos.</p>'}</div></figure>
    </div>
    <div class="row"><button id="ppXlsx">Descargar el registro de tiempo del periodo</button></div>
    <p class="note">Solo cuenta el tiempo del registro (cronómetro o capturado a mano). El tiempo que una muestra pasa en una cámara, horno o equipo no es tiempo de trabajo del consultor, aunque esté en el calendario.${who ? " Los bloques sin consultor (por ejemplo, los registrados antes de esta versión) se cuentan para el consultor elegido." : ""}</p>`;
  host.dataset.ids = JSON.stringify(p.byType.flatMap((x) => x.ids));
  applySizes(host);
}

document.addEventListener("change", (e) => {
  if (e.target.id === "ppPeriod") { ppf.period = e.target.value; e.target.blur(); renderProductivityIndicators(); }
  if (e.target.id === "ppWho") { ppf.consultant = e.target.value; e.target.blur(); renderProductivityIndicators(); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#ppXlsx")) return;
  const ids = [...new Set(JSON.parse($("prodIndicators").dataset.ids || "[]"))];
  exportRows("Registro de tiempo", COLS.activities, recordsOf("activities", ids).sort((a, b) => a.startedAt.localeCompare(b.startedAt)));
});

export function renderAnalytics(view) {
  if (view === "inicio") renderDashboard();
  if (view === "operativos") renderOperational();
  if (view === "productividad") renderProductivityIndicators();
}
