// Planificación (Fase 4): calendario (día, semana, mes, Gantt, por equipo y por consultor), equipos,
// notificaciones (alertas), mis actividades (tareas y agenda), catálogos de servicios y de normas, y
// el calendario del laboratorio y los umbrales de las alertas en Configuración.
import { configureCalendar, holidays, isoDay, parseDay } from "/business-days.js";
import {
  $, api, applySizes, canWrite, esc, fmtTs, fromLocalInput, matchesQuery, mutate, openSheet, redrawSheet, registerSheet, state, toLocalInput,
} from "./core.js";
import { delBtn, field, saveNote } from "./expediente.js";
import { norm } from "./model.js";
import {
  buildAlerts, calendarItems, dailyOccupancy, daysOf, ganttRows, overloads, servicesOfEquipment, sortAlerts, timeBreakdown, waitingOnOf,
} from "./planning-model.js";

const HOUR = 36e5;
const DAY = 864e5;
const WEEKDAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const pref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem("elite.plan." + k) ?? "";
    localStorage.setItem("elite.plan." + k, v);
  } catch { /* sin almacenamiento */ }
  return v ?? "";
};
const cat = () => state.catalog;
const opt = (list, key) => cat()[list]?.find((o) => o.key === key);
const tag = (list, key, text) => `<span class="tag t-${esc(opt(list, key)?.tone ?? "idle")}">${esc(text ?? opt(list, key)?.name ?? key ?? "–")}</span>`;
const kindName = (k) => opt("scheduleKinds", k)?.name ?? k;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const dayLabel = (day) => {
  const d = parseDay(day);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
const hm = (iso) => new Date(iso).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
const when = (iso) => (iso ? fmtTs(iso) : "–");
const hours = (h) => (h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round((h / 24) * 10) / 10} d`);
const svcById = (id) => state.samples.find((s) => s.id === id);
const eqById = (id) => state.equipment.find((e) => e.id === id);
const svcLabel = (s) => (s ? [s.quote, s.itemNo && `P${s.itemNo}`, s.code || s.test].filter(Boolean).join(" · ") || "Servicio sin datos" : "");
const itemTitle = (x) => x.title || kindName(x.kind);
const kpi = (n, label, cls = "", tip = "") => `<div class="kpi ${cls}" ${tip ? `title="${esc(tip)}"` : ""}><b>${n}</b><span>${esc(label)}</span></div>`;
const startOfWeek = (day) => {
  const d = parseDay(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoDay(d);
};
const addDays = (day, n) => {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
const today = () => isoDay(new Date());
const responsibles = () =>
  [...new Set([...state.schedule.map((x) => x.responsible), ...state.tasks.map((t) => t.responsible), ...state.samples.map((s) => s.consultant), ...state.equipment.map((e) => e.responsible)].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "es"));
const datalist = (id, values) => `<datalist id="${id}">${values.map((v) => `<option value="${esc(v)}"></option>`).join("")}</datalist>`;

/** Aplica el calendario del laboratorio (días hábiles y cierres) antes de dibujar cualquier vista. */
export function applyCalendar() {
  configureCalendar(state.settings?.calendar ?? cat()?.defaultCalendar);
}
const calendarCfg = () => state.settings?.calendar ?? cat().defaultCalendar;

// --- Alertas --------------------------------------------------------------------------------------------

let alertCache = { tag: "", value: null };
/** Alertas de hoy, separadas en activas, pospuestas, descartadas y con tarea. */
export function alertsNow() {
  const t = `${state.etag}|${Math.floor(Date.now() / 6e4)}|${state.alertStates.length}|${state.tasks.length}`;
  if (alertCache.tag !== t || !alertCache.value) {
    const all = buildAlerts(cat(), state, state.settings, Date.now(), { norm });
    alertCache = { tag: t, value: sortAlerts(all, state.alertStates, state.tasks) };
  }
  return alertCache.value;
}

function updateBell() {
  const b = document.querySelector('[data-nav="notificaciones"]');
  if (!b) return;
  const n = state.role ? alertsNow().active.length : 0;
  let small = b.querySelector(".count");
  if (!small) {
    small = document.createElement("small");
    small.className = "count";
    small.setAttribute("aria-hidden", "true");
    b.append(small);
  }
  small.textContent = n ? String(n) : "";
  small.hidden = !n;
  b.title = n ? `Notificaciones: ${n} activas` : "Notificaciones";
}

const targetAttrs = (t) => {
  if (!t) return "";
  if (t.kind === "service") return `data-open="sample" data-id="${esc(t.id)}"`;
  if (t.kind === "quote") return `data-open="quote" data-id="${esc(t.id)}"`;
  if (t.kind === "equipment") return `data-open="equipment" data-id="${esc(t.id)}"`;
  if (t.kind === "schedule") return `data-open="schedule" data-id="${esc(t.id)}"`;
  if (t.kind === "task") return `data-open="task" data-id="${esc(t.id)}"`;
  if (t.kind === "lab-sample") {
    const m = state.labSamples.find((x) => x.id === t.id);
    return m?.quoteId ? `data-open="quote" data-id="${esc(m.quoteId)}" data-tab="muestras"` : `data-nav-go="recibos"`;
  }
  return "";
};

/** Las alertas traen instantes en ISO; aquí se muestran en hora local. */
const niceTimes = (text) => text.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z/g, (m) => fmtTs(m));
const span = (a, b) => (isoDay(new Date(a)) === isoDay(new Date(b)) ? `${hm(a)}–${hm(b)}` : `${dayLabel(isoDay(new Date(a)))} ${hm(a)} → ${dayLabel(isoDay(new Date(b)))} ${hm(b)}`);

function alertRow(a, mode = "active") {
  const actions = !canWrite() ? "" : mode === "active"
    ? `<button class="small" data-alert-task="${esc(a.key)}">Crear tarea</button><button class="small" data-alert-snooze="${esc(a.key)}|1">Mañana</button>
       <button class="small" data-alert-snooze="${esc(a.key)}|7">En una semana</button><button class="small link" data-alert-dismiss="${esc(a.key)}">Descartar</button>`
    : mode === "tasked" ? `<button class="small" data-open="task" data-id="${esc(a.task.id)}">Ver la tarea</button>`
    : `<button class="small" data-alert-restore="${esc(a.key)}">Volver a mostrar</button>`;
  const extra = mode === "snoozed" ? ` · pospuesta hasta ${esc(a.state.until)}` : mode === "dismissed" ? " · descartada" : "";
  return `<li class="alert-row p-${esc(a.priority)}">
    <span class="pri">${tag("taskPriorities", a.priority)}</span>
    <div class="what"><button class="link" ${targetAttrs(a.target)}>${esc(a.title)}</button>
      <div class="note">${esc(niceTimes(a.detail ?? ""))} · ${esc(a.ruleName)}${extra}</div></div>
    <span>${tag("waitingOn", a.waitingOn)}</span>
    <span class="row end acts">${actions}</span></li>`;
}

let alertFilter = "todas";
let alertGroup = "";

export function renderAlerts() {
  const host = $("planAlerts");
  const s = alertsNow();
  const pass = { todas: () => true, mias: (a) => a.waitingOn === "yo", otros: (a) => a.waitingOn !== "yo", alta: (a) => a.priority === "alta" }[alertFilter] ?? (() => true);
  const list = s.active.filter(pass).filter((a) => !alertGroup || a.group === alertGroup).filter((a) => matchesQuery(a.title, a.detail, a.ruleName));
  const btn = (k, label, n) => `<button data-afilter="${k}" aria-pressed="${alertFilter === k}">${label} <small>${n}</small></button>`;
  const groups = [...new Set(cat().alertRules.map((r) => r.group))];
  const GROUP_NAMES = { comercial: "Comercial", operativa: "Operativa", documental: "Informes", administrativa: "Administrativa", planificacion: "Planificación", equipos: "Equipos", tareas: "Tareas" };
  host.innerHTML = `
    <div class="kpis four">${kpi(s.active.length, "Alertas activas")}${kpi(s.active.filter((a) => a.priority === "alta").length, "Prioridad alta", "late")}
      ${kpi(s.active.filter((a) => a.waitingOn === "yo").length, "Me tocan")}${kpi(s.active.filter((a) => a.waitingOn !== "yo").length, "Esperando a otros", "warn")}</div>
    <div class="row between">
      <div class="seg-ctl" role="group" aria-label="Filtrar alertas">${btn("todas", "Todas", s.active.length)}${btn("mias", "Me tocan", s.active.filter((a) => a.waitingOn === "yo").length)}
        ${btn("otros", "Esperando a otros", s.active.filter((a) => a.waitingOn !== "yo").length)}${btn("alta", "Prioridad alta", s.active.filter((a) => a.priority === "alta").length)}</div>
      <label class="inline">Tipo <select id="aGroup"><option value="">Todos</option>${groups.map((g) => `<option value="${g}" ${alertGroup === g ? "selected" : ""}>${esc(GROUP_NAMES[g] ?? g)}</option>`).join("")}</select></label>
    </div>
    <ul class="plain alerts">${list.map((a) => alertRow(a)).join("") || '<li class="note">Sin alertas con este filtro.</li>'}</ul>
    ${s.tasked.length ? `<details class="panel"><summary>Con tarea creada (${s.tasked.length})</summary><ul class="plain alerts">${s.tasked.map((a) => alertRow(a, "tasked")).join("")}</ul></details>` : ""}
    ${s.snoozed.length ? `<details class="panel"><summary>Pospuestas (${s.snoozed.length})</summary><ul class="plain alerts">${s.snoozed.map((a) => alertRow(a, "snoozed")).join("")}</ul></details>` : ""}
    ${s.dismissed.length ? `<details class="panel"><summary>Descartadas (${s.dismissed.length})</summary><ul class="plain alerts">${s.dismissed.map((a) => alertRow(a, "dismissed")).join("")}</ul></details>` : ""}
    <p class="note">Las alertas se calculan de los datos de la plataforma cada vez que cambian, así que una misma situación nunca aparece dos veces. Se quitan solas cuando la situación se resuelve. Los días de aviso de cada tipo se cambian en Configuración.</p>`;
}

const findAlert = (key) => {
  const s = alertsNow();
  return [...s.active, ...s.snoozed, ...s.dismissed, ...s.tasked].find((a) => a.key === key);
};

document.addEventListener("change", (e) => {
  if (e.target.id === "aGroup") { alertGroup = e.target.value; renderAlerts(); }
});
document.addEventListener("click", async (e) => {
  const f = e.target.closest("[data-afilter]");
  if (f) { alertFilter = f.dataset.afilter; return renderAlerts(); }
  if (!canWrite()) return;
  const t = e.target.closest("[data-alert-task]");
  if (t) {
    const a = findAlert(t.dataset.alertTask);
    if (!a) return;
    const svc = a.target?.kind === "service" ? svcById(a.target.id) : null;
    const body = {
      title: a.title, priority: a.priority, waitingOn: a.waitingOn, alertKey: a.key, notes: a.detail ?? "",
      ...(a.dueOn ? { dueOn: a.dueOn < today() ? today() : a.dueOn } : {}),
      ...(svc ? { serviceId: svc.id, ...(svc.quoteId ? { quoteId: svc.quoteId } : {}), ...(svc.consultant ? { responsible: svc.consultant } : {}) } : {}),
      ...(a.target?.kind === "quote" ? { quoteId: a.target.id } : {}),
    };
    const res = await mutate(() => api("/tasks", { method: "POST", body }));
    if (res) openSheet("task", res.data.id);
    return;
  }
  const z = e.target.closest("[data-alert-snooze]");
  if (z) {
    const [key, n] = z.dataset.alertSnooze.split("|");
    await mutate(() => api(`/alert-states/${encodeURIComponent(key)}`, { method: "PUT", body: { status: "pospuesta", until: addDays(today(), Number(n)) } }));
    return;
  }
  const d = e.target.closest("[data-alert-dismiss]");
  if (d) return void (await mutate(() => api(`/alert-states/${encodeURIComponent(d.dataset.alertDismiss)}`, { method: "PUT", body: { status: "descartada" } })));
  const r = e.target.closest("[data-alert-restore]");
  if (r) return void (await mutate(() => api(`/alert-states/${encodeURIComponent(r.dataset.alertRestore)}`, { method: "DELETE" })));
});

// --- Mis actividades ------------------------------------------------------------------------------------

const PRI = { alta: 0, media: 1, baja: 2 };
let me = pref("me");

function agendaRow(it) {
  const s = it.service;
  if (it.type === "due") return `<li><span class="when">Todo el día</span><button class="link" data-open="sample" data-id="${esc(s.id)}">Fecha compromiso · ${esc(svcLabel(s))}</button> ${tag("waitingOn", waitingOnOf(cat(), s))}</li>`;
  const x = it.item;
  const open = x ? `data-open="schedule" data-id="${esc(x.id)}"` : `data-open="sample" data-id="${esc(s.id)}"`;
  return `<li><span class="when">${esc(span(it.start, it.end))}</span>
    <button class="link" ${open}>${esc(x ? itemTitle(x) : kindName(it.kind))}${s ? " · " + esc(svcLabel(s)) : ""}</button>
    ${tag("scheduleKinds", it.kind)}${x?.continuous ? ' <span class="chip">corre sola</span>' : ""}${x?.equipmentId ? ` <span class="note">${esc(eqById(x.equipmentId)?.name ?? "")}</span>` : ""}</li>`;
}

function taskRow(t) {
  const late = t.status === "abierta" && t.dueOn && t.dueOn < today();
  return `<li class="task-row">
    ${canWrite() ? `<input type="checkbox" data-task-done="${esc(t.id)}" ${t.status === "hecha" ? "checked" : ""} aria-label="Marcar hecha: ${esc(t.title)}">` : ""}
    <div class="what"><button class="link" data-open="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
      <div class="note">${[t.responsible, t.dueOn && `límite ${t.dueOn}`, t.serviceId && svcLabel(svcById(t.serviceId))].filter(Boolean).map(esc).join(" · ")}</div></div>
    ${tag("taskPriorities", t.priority)} ${tag("waitingOn", t.waitingOn)}${late ? ' <span class="tag t-late">Vencida</span>' : ""}</li>`;
}

export function renderTasks() {
  const host = $("planTasks");
  const mine = (r) => !me || norm(r ?? "") === norm(me);
  const t0 = today();
  const from = parseDay(t0).toISOString();
  const to = new Date(parseDay(t0).getTime() + 2 * DAY).toISOString();
  const agenda = calendarItems(cat(), state, from, to).filter((it) => (it.item ? mine(it.item.responsible) : mine(it.service?.consultant)));
  const byDay = (d) => agenda.filter((it) => (it.type === "due" ? it.service.dueOn === d : isoDay(new Date(it.start)) <= d && isoDay(new Date(it.end - 1 || it.end)) >= d));
  const open = state.tasks.filter((t) => t.status === "abierta" && mine(t.responsible) && matchesQuery(t.title, t.notes))
    .sort((a, b) => PRI[a.priority] - PRI[b.priority] || String(a.dueOn ?? "9999").localeCompare(String(b.dueOn ?? "9999")));
  const myTurn = open.filter((t) => t.waitingOn === "yo");
  const waiting = open.filter((t) => t.waitingOn !== "yo");
  const done = state.tasks.filter((t) => t.status !== "abierta" && mine(t.responsible)).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 15);
  const alerts = alertsNow().active.filter((a) => a.waitingOn === "yo");
  const services = state.samples.filter((s) => !opt("stages", s.stage)?.done && waitingOnOf(cat(), s) === "yo" && mine(s.consultant))
    .sort((a, b) => String(a.dueOn ?? "9999").localeCompare(String(b.dueOn ?? "9999")));
  const people = responsibles();
  host.innerHTML = `
    <div class="row between">
      <label class="inline">Ver las de <select id="meSel"><option value="">Todos</option>${people.map((p) => `<option ${norm(p) === norm(me) ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
      ${canWrite() ? '<button class="primary" id="addTaskBtn">Nueva tarea</button>' : ""}
    </div>
    <div class="kpis four">${kpi(myTurn.length, "Tareas que me tocan")}${kpi(waiting.length, "Tareas esperando a otros", "warn")}
      ${kpi(alerts.length, "Alertas que me tocan", alerts.length ? "late" : "")}${kpi(agenda.filter((it) => it.type !== "due").length, "Actividades hoy y mañana")}</div>
    <div class="charts two">
      <section class="panel"><h3 class="h">Hoy · ${esc(dayLabel(t0))}</h3><ul class="plain agenda">${byDay(t0).map(agendaRow).join("") || '<li class="note">Nada programado.</li>'}</ul>
        <h3 class="h">Mañana · ${esc(dayLabel(addDays(t0, 1)))}</h3><ul class="plain agenda">${byDay(addDays(t0, 1)).map(agendaRow).join("") || '<li class="note">Nada programado.</li>'}</ul></section>
      <section class="panel"><h3 class="h">Tareas que me tocan</h3><ul class="plain tasks">${myTurn.map(taskRow).join("") || '<li class="note">Sin tareas pendientes.</li>'}</ul>
        <h3 class="h">Esperando a otros</h3><ul class="plain tasks">${waiting.map(taskRow).join("") || '<li class="note">Nada en espera.</li>'}</ul></section>
    </div>
    <section class="panel"><div class="row between"><h3 class="h">Alertas que me tocan</h3><button class="link" data-nav-go="notificaciones">Ver todas las notificaciones</button></div>
      <ul class="plain alerts">${alerts.slice(0, 8).map((a) => alertRow(a)).join("") || '<li class="note">Sin alertas.</li>'}</ul></section>
    <section class="panel"><h3 class="h">Servicios en los que me toca avanzar (${services.length})</h3>
      <ul class="plain">${services.slice(0, 15).map((s) => `<li><button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(svcLabel(s))}</button> · ${esc(s.client || "")} ${tag("stages", s.stage, opt("stages", s.stage)?.who)}${s.dueOn ? ` <span class="note">compromiso ${esc(s.dueOn)}</span>` : ""}</li>`).join("") || '<li class="note">Ninguno.</li>'}</ul></section>
    ${done.length ? `<details class="panel"><summary>Hechas o descartadas recientemente (${done.length})</summary><ul class="plain tasks">${done.map(taskRow).join("")}</ul></details>` : ""}`;
}

document.addEventListener("change", async (e) => {
  if (e.target.id === "meSel") { me = pref("me", e.target.value); return renderTasks(); }
  const d = e.target.dataset?.taskDone;
  if (d && canWrite()) await mutate(() => api(`/tasks/${d}`, { method: "PATCH", body: { status: e.target.checked ? "hecha" : "abierta" } }));
});
document.addEventListener("click", (e) => {
  if (e.target.closest("#addTaskBtn")) openSheet("task", "", {});
});

registerSheet("task", (open) => {
  const svcOpts = state.samples.map((s) => ({ key: s.id, name: `${svcLabel(s)}${s.client ? " · " + s.client : ""}` }));
  const quoteOpts = state.quotes.map((q) => ({ key: q.id, name: [q.number || "Sin número", q.client].filter(Boolean).join(" · ") }));
  const fields = (t) => `
    ${field(t, "title", "Tarea", "text", { full: true, max: 300 })}
    ${field(t, "priority", "Prioridad", "enum", { list: "taskPriorities", blank: false })}${field(t, "waitingOn", "De quién depende", "enum", { list: "waitingOn", blank: false })}
    ${field(t, "responsible", "Responsable")}${field(t, "dueOn", "Fecha límite", "day")}
    ${field(t, "remindOn", "Recordarme el", "day")}${t.id ? field(t, "status", "Estado", "enum", { list: "taskStatuses", blank: false }) : ""}
    ${field(t, "serviceId", "Servicio", "ref", { options: svcOpts, blankLabel: "Sin servicio" })}${field(t, "quoteId", "Cotización", "ref", { options: quoteOpts, blankLabel: "Sin cotización" })}
    ${field(t, "notes", "Notas", "long", { full: true })}`;
  if (!open.id) {
    const t = { priority: "media", waitingOn: "yo", serviceId: open.opts.serviceId ?? null, quoteId: open.opts.quoteId ?? null };
    return {
      label: "Nueva tarea", title: "Nueva tarea",
      body: `<form class="grid" data-rec="tasks" data-open-as="task" data-fixed="{}">${fields(t)}<div class="row full"><button class="primary" type="submit">Agregar tarea</button></div></form>`,
    };
  }
  const t = state.tasks.find((x) => x.id === open.id);
  if (!t) return null;
  const alert = t.alertKey ? findAlert(t.alertKey) : null;
  return {
    label: "Tarea", title: t.title,
    sub: `<div class="row">${tag("taskStatuses", t.status)} ${tag("taskPriorities", t.priority)} ${tag("waitingOn", t.waitingOn)}${t.doneAt ? ` <span class="note">hecha ${esc(when(t.doneAt))}</span>` : ""}</div>`,
    body: `<form class="grid" data-rec="tasks" data-id="${esc(t.id)}" data-autosave="change">${fields(t)}${saveNote()}</form>
      ${t.alertKey ? `<p class="note">Salió de una alerta${alert ? `: ${esc(alert.ruleName)}.` : ". La situación ya se resolvió."}</p>` : ""}
      <div class="row end">${delBtn("tasks", t.id, "tarea")}</div>`,
  };
});

// --- Calendario ---------------------------------------------------------------------------------------

let calMode = pref("mode") || "semana";
let calDay = today();
let calWho = "";
let calEq = "";
let calSpan = Number(pref("span") || 14);

function filteredItems(from, to) {
  return calendarItems(cat(), state, from, to).filter((it) => {
    if (calEq && it.item?.equipmentId !== calEq) return false;
    if (calWho) {
      const who = it.item ? it.item.responsible : it.service?.consultant;
      if (norm(who ?? "") !== norm(calWho)) return false;
    }
    if (state.query) {
      const s = it.service;
      return matchesQuery(it.item?.title, it.item?.notes, kindName(it.kind), s?.quote, s?.client, s?.code, s?.test, it.item && eqById(it.item.equipmentId)?.name);
    }
    return true;
  });
}

function chip(it, day) {
  const s = it.service;
  const x = it.item;
  const late = x && s?.dueOn && Date.parse(x.endsAt) > parseDay(s.dueOn).getTime() + DAY;
  const attrs = x ? `data-open="schedule" data-id="${esc(x.id)}"` : `data-open="sample" data-id="${esc(s.id)}"`;
  const label = it.type === "due" ? `Compromiso · ${svcLabel(s)}` : `${x ? itemTitle(x) : kindName(it.kind) + " (registrado)"}${s ? " · " + svcLabel(s) : ""}`;
  const tone = it.type === "due" ? "late" : opt("scheduleKinds", it.kind)?.tone ?? "idle";
  return `<button class="cal-chip t-${esc(tone)}${late ? " is-late" : ""}${x?.status === "cancelada" ? " is-cancel" : ""}" ${attrs} title="${esc(`${label}\n${when(it.start)} → ${when(it.end)}`)}">
    ${it.type === "due" ? "" : day && isoDay(new Date(it.start)) < day ? "<b>sigue</b> " : `<b>${esc(hm(it.start))}</b> `}${esc(label)}</button>`;
}

function dayCell(d, items, max = 99) {
  const its = items.filter((it) => (it.type === "due" ? it.service.dueOn === d.day : isoDay(new Date(it.start)) <= d.day && isoDay(new Date(Date.parse(it.end) - 1)) >= d.day));
  const hol = holidays(Number(d.day.slice(0, 4))).has(d.day);
  const note = d.closure || (hol ? "Día festivo" : "");
  return `<div class="cal-day${d.business ? "" : " off"}${d.day === today() ? " is-today" : ""}">
    <div class="cal-dh"><span>${esc(dayLabel(d.day))}</span>${note ? `<small>${esc(note)}</small>` : ""}</div>
    ${its.slice(0, max).map((it) => chip(it, d.day)).join("")}${its.length > max ? `<button class="more" data-cal-go="${d.day}">+${its.length - max} más</button>` : ""}</div>`;
}

/** Barras de un periodo (Gantt, por equipo, por consultor). */
function track(bars, from, to, due) {
  const a = Date.parse(from);
  const span = Date.parse(to) - a;
  const pos = (t) => Math.min(100, Math.max(0, ((Date.parse(t) - a) / span) * 100));
  const marker = due ? `<i class="due-mark" data-l="${pos(new Date(parseDay(due).getTime() + DAY).toISOString()).toFixed(2)}%" title="Fecha compromiso ${esc(due)}"></i>` : "";
  return `<div class="g-track">${bars.map((it) => {
    const l = pos(it.start);
    const w = Math.max(0.6, pos(it.end) - l);
    const x = it.item;
    const late = due && Date.parse(it.end) > parseDay(due).getTime() + DAY;
    const attrs = x ? `data-open="schedule" data-id="${esc(x.id)}"` : it.service ? `data-open="sample" data-id="${esc(it.service.id)}"` : "";
    return `<button class="g-bar t-${esc(opt("scheduleKinds", it.kind)?.tone ?? "idle")}${late ? " is-late" : ""}${x?.continuous ? " cont" : ""}" data-l="${l.toFixed(2)}%" data-w="${w.toFixed(2)}%" ${attrs}
      title="${esc(`${x ? itemTitle(x) : kindName(it.kind)}${it.service ? " · " + svcLabel(it.service) : ""}\n${when(it.start)} → ${when(it.end)}`)}"><span>${esc(x ? itemTitle(x) : kindName(it.kind))}</span></button>`;
  }).join("")}${marker}</div>`;
}

function timeline(rows, from, days) {
  const head = days.map((d) => `<span class="${d.business ? "" : "off"}${d.day === today() ? " is-today" : ""}" title="${esc(d.closure || dayLabel(d.day))}">${esc(parseDay(d.day).getDate())}<small>${WEEKDAYS[parseDay(d.day).getDay()]}</small></span>`).join("");
  const to = new Date(parseDay(days.at(-1).day).getTime() + DAY).toISOString();
  return `<div class="gantt" data-days="${days.length}">
    <div class="gt-row g-head"><div class="g-label"></div><div class="g-days">${head}</div></div>
    ${rows.map((r) => `<div class="gt-row${r.late ? " is-late" : ""}"><div class="g-label">${r.label}</div>
      <div class="g-cell"><div class="g-bg">${days.map((d) => `<i class="${d.business ? "" : "off"}"></i>`).join("")}</div>${track(r.bars, from, to, r.due)}${r.extra ?? ""}</div></div>`).join("") || '<p class="note">Nada programado en este periodo.</p>'}
  </div>`;
}

function periodOf() {
  if (calMode === "dia") return { from: calDay, n: 1 };
  if (calMode === "semana") return { from: startOfWeek(calDay), n: 7 };
  if (calMode === "mes") {
    const d = parseDay(calDay);
    const first = isoDay(new Date(d.getFullYear(), d.getMonth(), 1));
    const start = startOfWeek(first);
    return { from: start, n: 42 };
  }
  return { from: startOfWeek(calDay), n: calSpan };
}

export function renderCalendar() {
  const host = $("planCal");
  if (host.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;
  const { from, n } = periodOf();
  const days = daysOf(from, n);
  const fromIso = parseDay(from).toISOString();
  const toIso = new Date(parseDay(days.at(-1).day).getTime() + DAY).toISOString();
  const items = filteredItems(fromIso, toIso);
  const modes = [["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"], ["gantt", "Gantt"], ["equipo", "Por equipo"], ["consultor", "Por consultor"]];
  const title = calMode === "dia" ? dayLabel(calDay) : calMode === "mes" ? parseDay(calDay).toLocaleDateString("es-MX", { month: "long", year: "numeric" }) : `${dayLabel(from)} – ${dayLabel(days.at(-1).day)}`;
  let body = "";
  if (calMode === "dia") {
    const d = days[0];
    const its = items;
    const hol = holidays(Number(d.day.slice(0, 4))).has(d.day);
    body = `<section class="panel">${!d.business ? `<p class="note">${esc(d.closure || (hol ? "Día festivo" : "Día inhábil"))}: las actividades que corren solas siguen; las demás no deberían programarse.</p>` : ""}
      <ul class="plain agenda">${its.map(agendaRow).join("") || '<li class="note">Nada programado.</li>'}</ul></section>`;
  } else if (calMode === "semana") {
    body = `<div class="cal-week">${days.map((d) => dayCell(d, items)).join("")}</div>`;
  } else if (calMode === "mes") {
    const month = parseDay(calDay).getMonth();
    body = `<div class="cal-month">${WEEKDAYS.slice(1).concat(WEEKDAYS[0]).map((w) => `<div class="cal-wd">${w}</div>`).join("")}
      ${days.map((d) => `<div class="${parseDay(d.day).getMonth() === month ? "" : "other"}">${dayCell(d, items, 3)}</div>`).join("")}</div>`;
  } else if (calMode === "gantt") {
    const rows = ganttRows(cat(), { ...state, schedule: state.schedule }, fromIso, toIso)
      .filter((r) => r.bars.some((b) => items.some((it) => it.id === b.id)) || (r.due && items.some((it) => it.type === "due" && it.service?.id === r.service?.id)))
      .map((r) => {
        const t = r.service ? timeBreakdown(cat(), state, r.service, calendarCfg()) : null;
        const tip = t ? `Corre sola ${hours(t.continuous)} · consultor ${hours(t.effort)} · equipo ${hours(t.equipment)} · espera administrativa ${hours(t.wait)}` : "";
        return {
          ...r,
          label: r.service ? `<button class="link" data-open="sample" data-id="${esc(r.service.id)}" title="${esc(tip)}">${esc(r.title)}</button><small>${esc(r.service.client || "")}${r.due ? ` · compromiso ${esc(r.due)}` : ""}</small>` : esc(r.title),
        };
      });
    body = `${timeline(rows, fromIso, days)}<p class="note">La línea roja es la fecha compromiso; una barra que la rebasa se marca. Las barras rayadas corren solas (acondicionamiento, exposición, ciclo) y siguen en días inhábiles. Pasa el cursor sobre el servicio para ver su tiempo continuo, del consultor, de equipo y de espera administrativa.</p>`;
  } else if (calMode === "equipo") {
    const over = overloads(state);
    const rows = state.equipment.filter((e) => e.status !== "baja" && (!calEq || e.id === calEq)).map((e) => {
      const bars = items.filter((it) => it.item?.equipmentId === e.id);
      const occ = dailyOccupancy(e, state.schedule, days.map((d) => d.day));
      const bad = over.some((o) => o.equipmentId === e.id && Date.parse(o.to) > Date.parse(fromIso) && Date.parse(o.from) < Date.parse(toIso));
      return {
        bars, late: bad,
        label: `<button class="link" data-open="equipment" data-id="${esc(e.id)}">${esc(e.name)}</button><small>${esc([e.code, `caben ${e.capacity ?? 1}`].filter(Boolean).join(" · "))}${e.status !== "operativo" ? " · " + esc(opt("equipmentStatuses", e.status)?.name) : ""}</small>`,
        extra: `<div class="g-occ">${occ.map((o) => `<span class="${o.maxUsed > o.capacity ? "over" : o.maxUsed ? "used" : ""}" title="${esc(`${dayLabel(o.day)}: ${o.maxUsed} de ${o.capacity} lugares; ${hours(o.hours)} de uso`)}">${o.maxUsed ? `${o.maxUsed}/${o.capacity}` : ""}</span>`).join("")}</div>`,
      };
    });
    body = `${timeline(rows, fromIso, days)}<p class="note">Debajo de cada equipo: lugares ocupados al mismo tiempo / lugares que caben, por día. En rojo, más de los que caben.</p>`;
  } else {
    const people = [...new Set(items.map((it) => (it.item ? it.item.responsible : "")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    const none = items.filter((it) => it.item && !it.item.responsible);
    const rows = [...people.map((p) => ({ label: `<b>${esc(p)}</b>`, bars: items.filter((it) => it.item?.responsible === p) })), ...(none.length ? [{ label: "<b>Sin responsable</b>", bars: none }] : [])];
    body = `${timeline(rows, fromIso, days)}<p class="note">Las actividades que corren solas (rayadas) ocupan el equipo pero no el tiempo del consultor.</p>`;
  }
  const eqs = state.equipment.filter((e) => e.status !== "baja");
  host.innerHTML = `
    <div class="row between cal-bar">
      <div class="seg-ctl" role="group" aria-label="Vista del calendario">${modes.map(([k, l]) => `<button data-cal-mode="${k}" aria-pressed="${calMode === k}">${l}</button>`).join("")}</div>
      <div class="row"><button data-cal-step="-1" aria-label="Periodo anterior">‹</button><button data-cal-today>Hoy</button><button data-cal-step="1" aria-label="Periodo siguiente">›</button><b class="cal-title">${esc(title)}</b></div>
    </div>
    <div class="row between">
      <div class="row">
        <label class="inline">Responsable <select id="calWho"><option value="">Todos</option>${responsibles().map((p) => `<option ${p === calWho ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
        <label class="inline">Equipo <select id="calEq"><option value="">Todos</option>${eqs.map((e) => `<option value="${esc(e.id)}" ${e.id === calEq ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></label>
        ${["gantt", "equipo", "consultor"].includes(calMode) ? `<label class="inline">Periodo <select id="calSpan">${[[14, "2 semanas"], [28, "4 semanas"], [56, "8 semanas"]].map(([v, l]) => `<option value="${v}" ${calSpan === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
      </div>
      ${canWrite() ? '<button class="primary" id="addSchedBtn">Programar actividad</button>' : ""}
    </div>
    ${body}`;
  applySizes(host);
}

document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-cal-mode]");
  if (m) { calMode = pref("mode", m.dataset.calMode); return renderCalendar(); }
  const st = e.target.closest("[data-cal-step]");
  if (st) {
    const k = Number(st.dataset.calStep);
    if (calMode === "dia") calDay = addDays(calDay, k);
    else if (calMode === "mes") { const d = parseDay(calDay); calDay = isoDay(new Date(d.getFullYear(), d.getMonth() + k, 1)); }
    else calDay = addDays(calDay, k * (calMode === "semana" ? 7 : calSpan));
    return renderCalendar();
  }
  if (e.target.closest("[data-cal-today]")) { calDay = today(); return renderCalendar(); }
  const go = e.target.closest("[data-cal-go]");
  if (go) { calDay = go.dataset.calGo; calMode = "dia"; return renderCalendar(); }
  if (e.target.closest("#addSchedBtn")) openSheet("schedule", "", { equipmentId: calEq || undefined });
});
document.addEventListener("change", (e) => {
  if (e.target.id === "calWho") { calWho = e.target.value; renderCalendar(); }
  if (e.target.id === "calEq") { calEq = e.target.value; renderCalendar(); }
  if (e.target.id === "calSpan") { calSpan = Number(pref("span", e.target.value)); renderCalendar(); }
});

// --- Programar una actividad --------------------------------------------------------------------------

const openServices = () => state.samples.filter((s) => !opt("stages", s.stage)?.done);
const catalogOf = (s) => state.serviceCatalog.find((c) => s && norm(c.name) === norm(s.test));

/** Revisión previa (no bloquea): fecha compromiso, equipo, cupo, días inhábiles. */
function previewWarnings(x) {
  const out = [];
  if (!x.startsAt || !x.endsAt) return out;
  if (Date.parse(x.endsAt) <= Date.parse(x.startsAt)) out.push("Termina antes de empezar.");
  const s = svcById(x.serviceId);
  if (s?.dueOn && Date.parse(x.endsAt) > parseDay(s.dueOn).getTime() + DAY) out.push(`Termina después de la fecha compromiso del servicio (${s.dueOn}).`);
  const eq = eqById(x.equipmentId);
  if (eq && eq.status !== "operativo") out.push(`${eq.name} está ${opt("equipmentStatuses", eq.status)?.name.toLowerCase()}.`);
  if (eq) {
    const sim = { equipment: [eq], schedule: [...state.schedule.filter((y) => y.id !== x.id), { ...x, id: x.id || "nueva", status: "programada" }] };
    const o = overloads(sim).find((k) => k.itemIds.includes(x.id || "nueva"));
    if (o) out.push(`${eq.name} tendría ${o.used} lugares ocupados y caben ${o.capacity}.`);
  }
  const dep = state.schedule.find((y) => y.id === x.dependsOn);
  if (dep && Date.parse(x.startsAt) < Date.parse(dep.endsAt)) out.push(`Empieza antes de que termine «${itemTitle(dep)}» (${when(dep.endsAt)}): no se podrá guardar.`);
  if (!x.continuous) {
    const d = daysOf(isoDay(new Date(x.startsAt)), 1)[0];
    if (!d.business) out.push(`El ${dayLabel(d.day)} es inhábil${d.closure ? ` (${d.closure})` : ""}.`);
  }
  return out;
}

function scheduleForm(x, isNew) {
  const svcOpts = openServices().concat(x.serviceId && !openServices().some((s) => s.id === x.serviceId) ? [svcById(x.serviceId)].filter(Boolean) : [])
    .map((s) => ({ key: s.id, name: `${svcLabel(s)}${s.client ? " · " + s.client : ""}` }));
  const eqOpts = state.equipment.filter((e) => e.status !== "baja" || e.id === x.equipmentId).map((e) => ({ key: e.id, name: `${e.name}${e.code ? " · " + e.code : ""}${e.status !== "operativo" ? " (" + opt("equipmentStatuses", e.status)?.name.toLowerCase() + ")" : ""}` }));
  const depOpts = state.schedule.filter((y) => y.id !== x.id && y.status !== "cancelada")
    .sort((a, b) => (b.serviceId === x.serviceId) - (a.serviceId === x.serviceId) || String(b.startsAt).localeCompare(String(a.startsAt)))
    .slice(0, 80).map((y) => ({ key: y.id, name: `${itemTitle(y)}${y.serviceId ? " · " + svcLabel(svcById(y.serviceId)) : ""} · termina ${when(y.endsAt)}` }));
  const k = (key, label, type, opts = {}) => field(x, key, label, type, opts);
  return `
    ${k("kind", "Actividad", "enum", { list: "scheduleKinds", blank: false })}${k("title", "Título (opcional)", "text", { placeholder: "Se usa el tipo de actividad" })}
    ${k("serviceId", "Servicio", "ref", { options: svcOpts, blankLabel: "Sin servicio" })}${k("equipmentId", "Equipo", "ref", { options: eqOpts, blankLabel: "Sin equipo" })}
    <label>Responsable<input data-k="responsible" data-t="text" list="peopleList" maxlength="100" value="${esc(x.responsible ?? "")}" ${canWrite() ? "" : "disabled"}></label>${datalist("peopleList", responsibles())}
    ${k("dependsOn", "Depende de (debe terminar antes)", "ref", { options: depOpts, blankLabel: "No depende de otra" })}
    ${k("startsAt", "Inicio", "date")}${k("endsAt", "Fin", "date")}
    ${canWrite() ? `<div class="row full presets"><span class="note">Duración:</span>${cat().durationPresets.map((h) => `<button type="button" class="small" data-dur="${h}">${h} h</button>`).join("")}<span class="note" id="durHint"></span></div>` : ""}
    ${k("continuous", "Corre sola (no es tiempo del consultor y sigue en días inhábiles)", "bool", { full: true })}
    ${k("effortMinutes", "Tiempo efectivo del consultor (min)", "int")}${k("slots", "Lugares del equipo que ocupa", "int")}
    ${k("conditions", "Condiciones de ensayo")}${isNew ? "" : k("status", "Estado", "enum", { list: "scheduleStatuses", blank: false })}
    ${k("notes", "Notas", "long", { full: true })}
    <ul class="plain warnings full" id="schedWarn" role="status"></ul>`;
}

registerSheet("schedule", (open) => {
  if (!open.id) {
    const s = svcById(open.opts.serviceId);
    const start = open.opts.start ?? new Date(Math.ceil(Date.now() / HOUR) * HOUR).toISOString();
    const kind = open.opts.kind ?? "ensayo";
    const x = { kind, serviceId: s?.id ?? null, equipmentId: open.opts.equipmentId ?? null, dependsOn: open.opts.dependsOn ?? null, responsible: s?.consultant ?? "", startsAt: start, endsAt: new Date(Date.parse(start) + 2 * HOUR).toISOString(), continuous: Boolean(opt("scheduleKinds", kind)?.continuous) };
    return {
      label: "Programar actividad", title: "Programar actividad",
      body: `<form class="grid" id="schedForm" data-sched="new">${scheduleForm(x, true)}<div class="row full"><button class="primary" type="submit">Programar</button><b class="msg" role="status"></b></div></form>`,
      bind: () => bindSchedForm(true),
    };
  }
  const x = state.schedule.find((y) => y.id === open.id);
  if (!x) return null;
  const s = svcById(x.serviceId);
  const deps = state.schedule.filter((y) => y.dependsOn === x.id);
  const t = s ? timeBreakdown(cat(), state, s, calendarCfg()) : null;
  return {
    label: "Actividad programada", title: `${itemTitle(x)}${s ? " · " + svcLabel(s) : ""}`,
    sub: `<div class="row">${tag("scheduleKinds", x.kind)} ${tag("scheduleStatuses", x.status)}${x.continuous ? ' <span class="chip">corre sola</span>' : ""} <span class="note">${esc(when(x.startsAt))} → ${esc(when(x.endsAt))} (${esc(hours((Date.parse(x.endsAt) - Date.parse(x.startsAt)) / HOUR))})</span></div>`,
    body: `${canWrite() && x.status !== "terminada" && x.status !== "cancelada" ? `<div class="row">${x.status === "programada" ? '<button data-sched-status="en_curso">Marcar en curso</button>' : ""}<button data-sched-status="terminada">Marcar terminada</button>
        ${canWrite() ? `<button data-sched-next="${esc(x.id)}">Programar la siguiente</button>` : ""}</div>` : ""}
      <form class="grid" data-rec="schedule" data-id="${esc(x.id)}" data-autosave="change" id="schedForm">${scheduleForm(x, false)}${saveNote()}</form>
      ${deps.length ? `<div class="sec"><h4>Dependen de esta</h4><ul class="plain">${deps.map((y) => `<li><button class="link" data-open="schedule" data-id="${esc(y.id)}">${esc(itemTitle(y))}</button> · empieza ${esc(when(y.startsAt))}${Date.parse(y.startsAt) < Date.parse(x.endsAt) ? ' <span class="tag t-late">Empieza antes de que esta termine</span>' : ""}</li>`).join("")}</ul></div>` : ""}
      ${t ? `<div class="sec"><h4>Tiempos del servicio</h4><div class="kpis four">${kpi(hours(t.continuous), "Corre solo", "", "Acondicionamiento, exposición y ciclos")}${kpi(hours(t.effort), "Consultor", "", "Tiempo efectivo del consultor")}
        ${kpi(hours(t.equipment), "Equipo", "", "Ocupación de equipo")}${kpi(hours(t.wait), "Espera administrativa", "warn", "Etapas que dependen del cliente o de administración")}</div></div>` : ""}
      ${s ? `<p><button class="link" data-open="sample" data-id="${esc(s.id)}">Abrir el servicio</button></p>` : ""}
      <div class="row end">${delBtn("schedule", x.id, "actividad")}</div>`,
    bind: () => bindSchedForm(false),
  };
});

function readSched(form) {
  const v = (k) => form.querySelector(`[data-k="${k}"]`);
  const num = (k) => (v(k)?.value === "" ? null : Math.round(Number(v(k)?.value)));
  return {
    kind: v("kind").value, title: v("title").value.trim(), serviceId: v("serviceId").value || null, equipmentId: v("equipmentId").value || null,
    responsible: v("responsible").value.trim(), dependsOn: v("dependsOn").value || null, startsAt: fromLocalInput(v("startsAt").value), endsAt: fromLocalInput(v("endsAt").value),
    continuous: v("continuous").checked, effortMinutes: num("effortMinutes"), slots: num("slots"), conditions: v("conditions").value.trim(), notes: v("notes").value.trim(),
    id: form.dataset.id || "",
  };
}

function bindSchedForm(isNew) {
  const form = $("schedForm");
  if (!form) return;
  const v = (k) => form.querySelector(`[data-k="${k}"]`);
  const show = () => {
    const x = readSched(form);
    $("schedWarn").innerHTML = previewWarnings(x).map((w) => `<li class="warn">${esc(w)}</li>`).join("");
    const c = catalogOf(svcById(x.serviceId));
    const hint = !c ? "" : x.kind === "acondicionamiento" && c.conditioningHours ? `Catálogo: acondicionamiento de ${c.conditioningHours} h${c.conditioningMaxHours ? ` (máximo ${c.conditioningMaxHours} h)` : ""}.`
      : x.kind === "ensayo" && c.testHours ? `Catálogo: ensayo de ${c.testHours} h${c.effortHours ? `, ${c.effortHours} h del consultor` : ""}.` : "";
    if ($("durHint")) $("durHint").textContent = hint;
  };
  const setEnd = (h) => {
    const start = fromLocalInput(v("startsAt").value);
    if (!start) return;
    v("endsAt").value = toLocalInput(new Date(Date.parse(start) + h * HOUR).toISOString());
    v("endsAt").dispatchEvent(new Event("change", { bubbles: true }));
  };
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dur]");
    if (b) setEnd(Number(b.dataset.dur));
  });
  form.addEventListener("change", (e) => {
    const k = e.target.dataset?.k;
    if (isNew && k === "kind") v("continuous").checked = Boolean(opt("scheduleKinds", e.target.value)?.continuous);
    if (isNew && (k === "kind" || k === "serviceId")) {
      const s = svcById(v("serviceId").value);
      const c = catalogOf(s);
      const h = v("kind").value === "acondicionamiento" ? c?.conditioningHours : v("kind").value === "ensayo" ? c?.testHours : null;
      if (h) setEnd(h);
      if (c?.effortHours && v("kind").value === "ensayo" && !v("effortMinutes").value) v("effortMinutes").value = Math.round(c.effortHours * 60);
      if (s?.consultant && !v("responsible").value) v("responsible").value = s.consultant;
    }
    if (k === "dependsOn") {
      const dep = state.schedule.find((y) => y.id === e.target.value);
      const start = fromLocalInput(v("startsAt").value);
      if (dep && (!start || Date.parse(start) < Date.parse(dep.endsAt))) {
        const dur = Date.parse(fromLocalInput(v("endsAt").value) ?? 0) - Date.parse(start ?? 0);
        v("startsAt").value = toLocalInput(dep.endsAt);
        if (dur > 0) v("endsAt").value = toLocalInput(new Date(Date.parse(dep.endsAt) + dur).toISOString());
        if (!isNew) v("endsAt").dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    show();
  });
  show();
  if (!isNew) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canWrite()) return;
    const { id, ...x } = readSched(form);
    const body = Object.fromEntries(Object.entries(x).filter(([, val]) => val !== "" && val !== null));
    const res = await mutate(() => api("/schedule", { method: "POST", body }));
    if (res) openSheet("schedule", res.data.id);
  });
}

document.addEventListener("click", async (e) => {
  const st = e.target.closest("#sheetHost [data-sched-status]");
  if (st && canWrite()) {
    const id = $("schedForm")?.dataset.id;
    if (id) await mutate(() => api(`/schedule/${id}`, { method: "PATCH", body: { status: st.dataset.schedStatus } }));
    return redrawSheet();
  }
  const nx = e.target.closest("#sheetHost [data-sched-next]");
  if (nx) {
    const x = state.schedule.find((y) => y.id === nx.dataset.schedNext);
    const next = x?.kind === "acondicionamiento" || x?.kind === "exposicion" || x?.kind === "ciclo" ? "ensayo" : x?.kind === "ensayo" ? "informe" : x?.kind === "informe" ? "revision" : "otra";
    openSheet("schedule", "", { serviceId: x?.serviceId, kind: next, start: x?.endsAt, dependsOn: x?.id });
  }
});

// --- Equipos ------------------------------------------------------------------------------------------

const calTone = (day) => {
  if (!day) return "";
  const left = Math.round((parseDay(day).getTime() - parseDay(today()).getTime()) / DAY);
  return left < 0 ? "late" : left <= 30 ? "warn" : "";
};
const dueTag = (day) => (day ? `<span class="chip ${calTone(day)}">${esc(day)}</span>` : "–");

export function renderEquipment() {
  const host = $("planEquip");
  const days = daysOf(today(), 14).map((d) => d.day);
  const list = state.equipment.filter((e) => matchesQuery(e.name, e.code, e.kind, e.location, e.responsible));
  const active = state.equipment.filter((e) => e.status !== "baja");
  const busyNow = active.filter((e) => state.schedule.some((x) => x.equipmentId === e.id && x.status !== "cancelada" && Date.parse(x.startsAt) <= Date.now() && Date.parse(x.endsAt) > Date.now()));
  const calDue = active.filter((e) => calTone(e.nextCalibrationOn));
  const over = overloads(state).filter((o) => Date.parse(o.to) > Date.now());
  host.innerHTML = `
    <div class="kpis four">${kpi(active.length, "Equipos en uso")}${kpi(busyNow.length, "Ocupados ahora")}
      ${kpi(calDue.length, "Calibración vencida o en 30 días", calDue.length ? "warn" : "")}${kpi(new Set(over.map((o) => o.equipmentId)).size, "Con sobrecupo programado", over.length ? "late" : "")}</div>
    <div class="row between"><span class="note">Ocupación de los próximos 14 días: cada barra es un día (alto = lugares ocupados / lugares que caben).</span>
      ${canWrite() ? '<button class="primary" id="addEqBtn">Nuevo equipo</button>' : ""}</div>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>Equipo</th><th>Tipo</th><th>Caben</th><th>Ubicación</th><th>Responsable</th><th>Estado</th><th>Próxima calibración</th><th>Próximo mantenimiento</th><th>Ocupación (14 días)</th><th>Servicios</th></tr></thead>
    <tbody>${list.map((e) => {
      const occ = dailyOccupancy(e, state.schedule, days);
      return `<tr class="click" tabindex="0" data-open="equipment" data-id="${esc(e.id)}"><td><b>${esc(e.name)}</b>${e.code ? `<div class="note">${esc(e.code)}</div>` : ""}</td>
        <td>${esc(e.kind || "–")}</td><td class="num">${esc(e.capacity ?? 1)}</td><td>${esc(e.location || "–")}</td><td>${esc(e.responsible || "–")}</td>
        <td>${tag("equipmentStatuses", e.status)}</td><td>${dueTag(e.nextCalibrationOn)}</td><td>${dueTag(e.nextMaintenanceOn)}</td>
        <td><div class="spark" aria-label="Ocupación de 14 días">${occ.map((o) => `<i class="${o.maxUsed > o.capacity ? "over" : ""}" data-h="${Math.min(100, Math.round((o.maxUsed / o.capacity) * 100))}%" title="${esc(`${dayLabel(o.day)}: ${o.maxUsed} de ${o.capacity}`)}"></i>`).join("")}</div></td>
        <td class="num">${servicesOfEquipment(e, state, norm).length}</td></tr>`;
    }).join("") || '<tr><td colspan="10" class="empty-row">Todavía no hay equipos. Agrega los del laboratorio para programar sus ocupaciones.</td></tr>'}</tbody></table></div>`;
  applySizes(host);
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#addEqBtn")) openSheet("equipment");
  const p = e.target.closest("#sheetHost [data-eq-plan]");
  if (p) openSheet("schedule", "", { equipmentId: p.dataset.eqPlan, kind: "acondicionamiento" });
});

registerSheet("equipment", (open) => {
  const fields = (e) => `
    ${field(e, "name", "Nombre", "text", { full: true })}${field(e, "code", "Identificación interna")}${field(e, "kind", "Tipo de equipo")}
    ${field(e, "capacity", "Lugares que caben a la vez", "int")}${field(e, "status", "Estado", "enum", { list: "equipmentStatuses", blank: false })}
    ${field(e, "location", "Ubicación")}${field(e, "responsible", "Responsable")}
    ${field(e, "calibratedOn", "Última calibración", "day")}${field(e, "nextCalibrationOn", "Próxima calibración", "day")}
    ${field(e, "maintainedOn", "Último mantenimiento", "day")}${field(e, "nextMaintenanceOn", "Próximo mantenimiento", "day")}
    ${field(e, "notes", "Notas", "long", { full: true })}`;
  if (!open.id) {
    return {
      label: "Nuevo equipo", title: "Nuevo equipo",
      body: `<form class="grid" data-rec="equipment" data-open-as="equipment" data-fixed="{}">${fields({ status: "operativo" })}<div class="row full"><button class="primary" type="submit">Agregar equipo</button></div></form>
        <p class="note">"Lugares que caben" es cuántas muestras o lotes puede tener al mismo tiempo (por ejemplo, una cámara climática con 6 posiciones). Sin dato cuenta como 1.</p>`,
    };
  }
  const e = eqById(open.id);
  if (!e) return null;
  const days = daysOf(today(), 14).map((d) => d.day);
  const occ = dailyOccupancy(e, state.schedule, days);
  const items = state.schedule.filter((x) => x.equipmentId === e.id).sort((a, b) => String(b.startsAt).localeCompare(String(a.startsAt)));
  const upcoming = items.filter((x) => Date.parse(x.endsAt) >= Date.now()).reverse();
  const past = items.filter((x) => Date.parse(x.endsAt) < Date.now()).slice(0, 10);
  const svcs = servicesOfEquipment(e, state, norm);
  const li = (x) => `<li><button class="link" data-open="schedule" data-id="${esc(x.id)}">${esc(itemTitle(x))}${x.serviceId ? " · " + esc(svcLabel(svcById(x.serviceId))) : ""}</button>
    <span class="note">${esc(when(x.startsAt))} → ${esc(when(x.endsAt))}${x.slots > 1 ? ` · ${x.slots} lugares` : ""}${x.conditions ? " · " + esc(x.conditions) : ""}</span> ${tag("scheduleStatuses", x.status)}</li>`;
  return {
    label: "Equipo", title: e.name, wide: true,
    sub: `<div class="row">${tag("equipmentStatuses", e.status)}<span class="note">${esc([e.code, e.kind, `caben ${e.capacity ?? 1}`].filter(Boolean).join(" · "))}</span></div>`,
    body: `<form class="grid" data-rec="equipment" data-id="${esc(e.id)}" data-autosave="change">${fields(e)}${saveNote()}</form>
      <div class="sec"><div class="row between"><h4>Ocupación (próximos 14 días)</h4>${canWrite() ? `<button data-eq-plan="${esc(e.id)}">Programar en este equipo</button>` : ""}</div>
        <div class="occ">${occ.map((o) => `<div class="${o.maxUsed > o.capacity ? "over" : ""}"><span class="bar"><i data-h="${Math.min(100, Math.round((o.maxUsed / o.capacity) * 100))}%"></i></span><b>${o.maxUsed}/${o.capacity}</b><small>${esc(dayLabel(o.day))}</small></div>`).join("")}</div></div>
      <div class="sec"><h4>Programado (${upcoming.length})</h4><ul class="plain">${upcoming.map(li).join("") || '<li class="note">Nada programado.</li>'}</ul>
        ${past.length ? `<details><summary>Anteriores</summary><ul class="plain">${past.map(li).join("")}</ul></details>` : ""}</div>
      <div class="sec"><h4>Servicios asignados (${svcs.length})</h4><ul class="plain">${svcs.map((s) => `<li><button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(svcLabel(s))}</button> · ${esc(s.client || "")} ${tag("stages", s.stage)}</li>`).join("") || '<li class="note">Ninguno. Un servicio queda asignado al programarlo aquí o si su campo "Equipo" dice el nombre o la identificación del equipo.</li>'}</ul></div>
      <div class="row end">${delBtn("equipment", e.id, "equipo")}</div>`,
  };
});

// --- Catálogos ----------------------------------------------------------------------------------------

const stdName = (id) => {
  const s = state.standards.find((x) => x.id === id);
  return s ? [s.code, s.version].filter(Boolean).join(" ") : "";
};

export function renderServiceCatalog() {
  const host = $("planCatSvc");
  const count = (c) => state.samples.filter((s) => norm(s.test) === norm(c.name)).length;
  const h = (n) => (n === null || n === undefined ? "–" : `${n} h`);
  const list = state.serviceCatalog.filter((c) => matchesQuery(c.name, c.equipmentKind, stdName(c.standardId), c.notes));
  host.innerHTML = `
    <div class="row between"><span class="note">Los tiempos sirven para proponer la duración al programar, y la norma y los días hábiles se copian a los servicios que se crean desde una cotización aceptada.</span>
      ${canWrite() ? '<button class="primary" id="addCatBtn">Nuevo servicio</button>' : ""}</div>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>Servicio</th><th>Norma</th><th>Tipo de equipo</th><th>Acondicionamiento</th><th>Ensayo</th><th>Consultor</th><th>Días hábiles</th><th>Precio</th><th>Servicios</th><th>Activo</th></tr></thead>
    <tbody>${list.map((c) => `<tr class="click" tabindex="0" data-open="service-catalog" data-id="${esc(c.id)}"><td><b>${esc(c.name)}</b></td><td>${esc(stdName(c.standardId) || "–")}</td>
      <td>${esc(c.equipmentKind || "–")}</td><td>${esc(h(c.conditioningHours))}${c.conditioningMaxHours ? ` <span class="note">(máx. ${esc(c.conditioningMaxHours)} h)</span>` : ""}</td>
      <td>${esc(h(c.testHours))}</td><td>${esc(h(c.effortHours))}</td><td class="num">${esc(c.businessDays ?? "–")}</td>
      <td class="num">${c.price === null ? "–" : esc(`${Number(c.price).toLocaleString("es-MX", { minimumFractionDigits: 2 })} ${c.currency}`)}</td><td class="num">${count(c)}</td>
      <td>${c.active ? '<span class="tag t-done">Sí</span>' : '<span class="tag t-idle">No</span>'}</td></tr>`).join("") || '<tr><td colspan="10" class="empty-row">Sin servicios.</td></tr>'}</tbody></table></div>`;
}

export function renderStandards() {
  const host = $("planStd");
  const list = state.standards.filter((s) => matchesQuery(s.code, s.version, s.title, s.scope));
  const used = (s) => state.samples.filter((x) => x.standard && norm(x.standard) === norm(s.code)).length;
  host.innerHTML = `
    <div class="row between"><span class="note">Las normas del catálogo aparecen como sugerencia al capturar la norma de un servicio.</span>
      ${canWrite() ? '<button class="primary" id="addStdBtn">Nueva norma</button>' : ""}</div>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>Clave</th><th>Versión</th><th>Título</th><th>En el catálogo de servicios</th><th>Servicios registrados</th><th>Activa</th></tr></thead>
    <tbody>${list.map((s) => `<tr class="click" tabindex="0" data-open="standard" data-id="${esc(s.id)}"><td><b>${esc(s.code)}</b></td><td>${esc(s.version || "–")}</td><td>${esc(s.title || "–")}</td>
      <td>${esc(state.serviceCatalog.filter((c) => c.standardId === s.id).map((c) => c.name).join(", ") || "–")}</td><td class="num">${used(s)}</td>
      <td>${s.active ? '<span class="tag t-done">Sí</span>' : '<span class="tag t-idle">No</span>'}</td></tr>`).join("") || '<tr><td colspan="6" class="empty-row">Todavía no hay normas. Agrega las que usa el laboratorio.</td></tr>'}</tbody></table></div>`;
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#addCatBtn")) openSheet("service-catalog");
  if (e.target.closest("#addStdBtn")) openSheet("standard");
});

registerSheet("service-catalog", (open) => {
  const stdOpts = state.standards.map((s) => ({ key: s.id, name: [s.code, s.version, s.title && "· " + s.title].filter(Boolean).join(" ") }));
  const fields = (c) => `
    ${field(c, "name", "Servicio (tipo de ensayo)", "text", { full: true })}${field(c, "standardId", "Norma", "ref", { options: stdOpts, blankLabel: "Sin norma" })}
    ${field(c, "equipmentKind", "Tipo de equipo")}${field(c, "conditioningHours", "Acondicionamiento típico (h)", "number")}
    ${field(c, "conditioningMaxHours", "Acondicionamiento máximo (h)", "number")}${field(c, "testHours", "Duración del ensayo (h)", "number")}
    ${field(c, "effortHours", "Tiempo del consultor (h)", "number")}${field(c, "businessDays", "Días hábiles que se comprometen", "int")}
    ${field(c, "price", "Precio unitario", "number")}${field(c, "currency", "Moneda")}
    ${field(c, "active", "Activo (aparece en las listas)", "bool", { full: true })}${field(c, "notes", "Notas", "long", { full: true })}`;
  if (!open.id) {
    return { label: "Nuevo servicio", title: "Nuevo servicio del catálogo", body: `<form class="grid" data-rec="service-catalog" data-open-as="service-catalog" data-fixed="{}">${fields({ active: true })}<div class="row full"><button class="primary" type="submit">Agregar</button></div></form>` };
  }
  const c = state.serviceCatalog.find((x) => x.id === open.id);
  if (!c) return null;
  return { label: "Servicio del catálogo", title: c.name, body: `<form class="grid" data-rec="service-catalog" data-id="${esc(c.id)}" data-autosave="change">${fields(c)}${saveNote()}</form><div class="row end">${delBtn("service-catalog", c.id, "del catálogo")}</div>` };
});

registerSheet("standard", (open) => {
  const fields = (s) => `
    ${field(s, "code", "Clave (p. ej. ASTM D638)")}${field(s, "version", "Versión o año")}${field(s, "title", "Título", "text", { full: true, max: 300 })}
    ${field(s, "scope", "Alcance", "long", { full: true })}${field(s, "active", "Activa", "bool", { full: true })}${field(s, "notes", "Notas", "long", { full: true })}`;
  if (!open.id) return { label: "Nueva norma", title: "Nueva norma", body: `<form class="grid" data-rec="standards" data-open-as="standard" data-fixed="{}">${fields({ active: true })}<div class="row full"><button class="primary" type="submit">Agregar</button></div></form>` };
  const s = state.standards.find((x) => x.id === open.id);
  if (!s) return null;
  return { label: "Norma", title: [s.code, s.version].filter(Boolean).join(" "), body: `<form class="grid" data-rec="standards" data-id="${esc(s.id)}" data-autosave="change">${fields(s)}${saveNote()}</form><div class="row end">${delBtn("standards", s.id, "norma")}</div>` };
});

/** Sugerencias de normas del catálogo para un <input list="stdList">. */
export const standardDatalist = () => datalist("stdList", state.standards.filter((s) => s.active).map((s) => s.code));

// --- Configuración: calendario del laboratorio y alertas -------------------------------------------------

export function renderPlanningSettings() {
  const host = $("cfgPlanning");
  if (!host || host.contains(document.activeElement)) return;
  const c = calendarCfg();
  const dis = canWrite() ? "" : "disabled";
  const y = new Date().getFullYear();
  const hol = [...holidays(y)].sort();
  const rules = cat().alertRules;
  const cfg = state.settings?.alerts ?? {};
  host.innerHTML = `
    <section class="panel imp-step"><h3>Calendario del laboratorio</h3>
      <p class="note">Define los días hábiles para fechas compromiso, avisos y el tiempo efectivo del consultor. Las actividades que corren solas (acondicionamiento, exposición, ciclos) no se detienen en días inhábiles.</p>
      <div class="row">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="check"><input type="checkbox" data-wd="${d}" ${c.workdays.includes(d) ? "checked" : ""} ${dis}> ${WEEKDAYS[d]}</label>`).join("")}</div>
      <div class="row"><label class="inline">Entrada <input type="time" id="calStart" value="${esc(c.start)}" ${dis}></label><label class="inline">Salida <input type="time" id="calEnd" value="${esc(c.end)}" ${dis}></label></div>
      <h4>Cierres y vacaciones del laboratorio</h4>
      <ul class="plain">${c.closures.map((k, i) => `<li>${esc(k.name || "Cierre")} · ${esc(k.from)} a ${esc(k.to)} ${canWrite() ? `<button class="link small" data-closure-del="${i}">Quitar</button>` : ""}</li>`).join("") || '<li class="note">Sin cierres.</li>'}</ul>
      ${canWrite() ? `<div class="row"><label class="inline">Desde <input type="date" id="clFrom"></label><label class="inline">Hasta <input type="date" id="clTo"></label><label class="inline">Motivo <input id="clName" maxlength="100" placeholder="Vacaciones"></label><button id="clAdd">Agregar cierre</button></div>` : ""}
      <p class="note">Días de descanso obligatorio (Ley Federal del Trabajo) de ${y}, siempre inhábiles: ${hol.map((d) => esc(dayLabel(d))).join(", ")}.</p>
      <p class="note" id="calMsg" role="status"></p>
    </section>
    <section class="panel imp-step"><h3>Alertas</h3>
      <p class="note">Cada alerta se puede apagar o cambiar cuántos días (u horas) espera antes de avisar.</p>
      <table class="dtable"><thead><tr><th>Alerta</th><th>Activa</th><th>Avisar a los</th></tr></thead><tbody>
      ${rules.map((r) => {
        const o = cfg[r.key] ?? {};
        const unit = "hours" in r ? "hours" : "days";
        const val = o[unit] ?? r[unit];
        const fixed = ["informe_sin_pago", "servicio_vencido", "scrap_pendiente", "plan_fuera_de_plazo", "dependencia_rota", "equipo_sobrecupo", "equipo_no_disponible", "tarea_recordatorio", "tarea_vencida"].includes(r.key);
        return `<tr><td>${esc(r.name)}</td><td><input type="checkbox" data-alert-on="${r.key}" ${(o.on ?? true) ? "checked" : ""} ${dis} aria-label="Activar ${esc(r.name)}"></td>
          <td>${fixed ? '<span class="note">en cuanto pasa</span>' : `<input type="number" min="0" max="365" class="num-in" data-alert-th="${r.key}" data-unit="${unit}" value="${esc(val)}" ${dis} aria-label="Umbral de ${esc(r.name)}"> ${unit === "hours" ? "horas antes" : r.key.endsWith("vencer") || r.key === "calibracion" || r.key === "mantenimiento" || r.key === "resguardo_por_cumplir" ? "días antes" : "días"}`}</td></tr>`;
      }).join("")}</tbody></table>
    </section>`;
}

const saveCal = async (cal) => {
  const res = await mutate(() => api("/settings/calendar", { method: "PUT", body: cal }));
  if (res && $("calMsg")) $("calMsg").textContent = "Guardado.";
};

document.addEventListener("change", async (e) => {
  if (!e.target.closest?.("#cfgPlanning") || !canWrite()) return;
  const c = structuredClone(calendarCfg());
  if (e.target.dataset.wd !== undefined) {
    const d = Number(e.target.dataset.wd);
    c.workdays = e.target.checked ? [...new Set([...c.workdays, d])].sort() : c.workdays.filter((x) => x !== d);
    e.target.blur();
    return saveCal(c);
  }
  if (e.target.id === "calStart" || e.target.id === "calEnd") {
    c.start = $("calStart").value;
    c.end = $("calEnd").value;
    e.target.blur();
    return saveCal(c);
  }
  const on = e.target.dataset.alertOn;
  const th = e.target.dataset.alertTh;
  if (on || th) {
    const key = on || th;
    const cur = { ...(state.settings?.alerts ?? {}) };
    cur[key] = { ...(cur[key] ?? {}), ...(on ? { on: e.target.checked } : { [e.target.dataset.unit]: Math.max(0, Math.round(Number(e.target.value || 0))) }) };
    e.target.blur();
    await mutate(() => api("/settings/alerts", { method: "PUT", body: cur }));
  }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest?.("#cfgPlanning") || !canWrite()) return;
  const c = structuredClone(calendarCfg());
  if (e.target.id === "clAdd") {
    const from = $("clFrom").value;
    const to = $("clTo").value || from;
    if (!from) return void ($("calMsg").textContent = "Indica desde qué día.");
    c.closures = [...c.closures, { from, to, name: $("clName").value.trim() || "Cierre" }];
    return void saveCal(c);
  }
  const d = e.target.dataset?.closureDel;
  if (d !== undefined) {
    c.closures = c.closures.filter((_, i) => i !== Number(d));
    saveCal(c);
  }
});

// --- Despacho -----------------------------------------------------------------------------------------

export function renderPlanning(view) {
  updateBell();
  if (view === "calendario") renderCalendar();
  if (view === "equipos") renderEquipment();
  if (view === "notificaciones") renderAlerts();
  if (view === "actividades") renderTasks();
  if (view === "catservicios") renderServiceCatalog();
  if (view === "catnormas") renderStandards();
  if (view === "config") renderPlanningSettings();
}
