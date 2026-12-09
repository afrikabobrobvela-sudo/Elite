// Registro de tiempo: barra con cronómetro y panel para capturar o corregir bloques.
import {
  $, activityMs, activityTypeOf, api, canWrite, deleteBlock, esc, fmtClock, fmtTime, fromLocalInput, mutate, openSheet,
  isDone, quoteById, registerSheet, sampleById, state, toLocalInput,
} from "./core.js";

export const running = () => state.activities.find((a) => !a.endedAt);

const typeOptions = (selected) =>
  state.catalog.activityGroups
    .map(
      (g) => `<optgroup label="${esc(g.name)}">${state.catalog.activityTypes
        .filter((t) => t.group === g.key)
        .map((t) => `<option value="${t.key}" ${t.key === selected ? "selected" : ""}>${esc(t.name)}</option>`)
        .join("")}</optgroup>`,
    )
    .join("");

/** Opciones "vincular a": cliente, cotización, partida (servicio) o muestra. */
function linkOptions(a = {}) {
  const sel = (on) => (on ? "selected" : "");
  const clients = state.clients.filter((c) => c.id === a.clientId || state.quotes.some((q) => q.clientId === c.id && q.status !== "perdida"));
  const quotes = state.quotes.filter((q) => q.status !== "perdida" || q.id === a.quoteId);
  const services = state.samples.filter((s) => !isDone(s) || s.id === a.sampleId);
  const labs = state.labSamples.filter((m) => !m.disposedAt || m.id === a.labSampleId);
  const current = a.sampleId ? "s:" + a.sampleId : a.labSampleId ? "m:" + a.labSampleId : a.quoteId ? "q:" + a.quoteId : a.clientId ? "c:" + a.clientId : "";
  const group = (label, list, prefix, name) => (list.length ? `<optgroup label="${label}">${list.map((x) => `<option value="${prefix}${esc(x.id)}" ${sel(current === prefix + x.id)}>${esc(name(x))}</option>`).join("")}</optgroup>` : "");
  return `<option value="">Sin vincular</option>
    ${group("Partidas (servicios)", services, "s:", (x) => [x.quote, x.itemNo && "P" + x.itemNo, x.code || x.test].filter(Boolean).join(" · ") || "Servicio")}
    ${group("Muestras", labs, "m:", (x) => [x.code || "Sin ID", x.client].filter(Boolean).join(" · "))}
    ${group("Cotizaciones", quotes, "q:", (x) => `${x.number || "Sin número"} · ${x.client}`)}
    ${group("Clientes", clients, "c:", (x) => x.name)}`;
}

/** Un solo vínculo elegido; el servidor completa la cotización y el cliente que le corresponden. */
const parseLink = (v) => ({
  sampleId: v.startsWith("s:") ? v.slice(2) : null,
  labSampleId: v.startsWith("m:") ? v.slice(2) : null,
  quoteId: v.startsWith("q:") ? v.slice(2) : null,
  clientId: v.startsWith("c:") ? v.slice(2) : null,
});

function linkLabel(a) {
  const s = a.sampleId && sampleById(a.sampleId);
  const m = a.labSampleId && state.labSamples.find((x) => x.id === a.labSampleId);
  const q = a.quoteId && quoteById(a.quoteId);
  const c = a.clientId && state.clients.find((x) => x.id === a.clientId);
  return s ? [s.quote, s.itemNo && "P" + s.itemNo, s.code || s.test].filter(Boolean).join(" · ") : m ? m.code || "muestra" : q ? q.number || "cotización" : c ? c.name : "";
}

/** El consultor que se usa por omisión: el elegido en "Ver las de" (se recuerda en el navegador). */
export function myName() {
  try { return localStorage.getItem("elite.plan.me") ?? ""; } catch { return ""; }
}
const people = () => [...new Set([...state.samples.map((s) => s.consultant), ...state.activities.map((a) => a.consultant), myName()].filter(Boolean))].sort((x, y) => x.localeCompare(y, "es"));

/** El último bloque pausado (sin otro en curso), para reanudarlo. */
export const paused = () => (running() ? null : state.activities.filter((a) => a.paused && a.endedAt && Date.now() - Date.parse(a.endedAt) < 7 * 864e5).sort((x, y) => y.endedAt.localeCompare(x.endedAt))[0] ?? null);
const carry = (a) => ({ type: a.type, note: a.note, quoteId: a.quoteId, sampleId: a.sampleId, clientId: a.clientId, labSampleId: a.labSampleId, consultant: a.consultant });

let lastKey = "";

/** Barra superior: cronómetro en curso, o el formulario para iniciar uno. El jefe la ve de solo lectura. */
export function renderActivityBar() {
  const bar = $("activityBar");
  const a = running();
  const p = running() ? null : paused();
  // En Muestras y recibos el tiempo es de ensayo: no se pide la actividad.
  const testOnly = state.view === "recibos";
  const key = state.view + "|" + canWrite() + "|" + (a ? a.id + a.type + a.note + a.quoteId + a.sampleId + a.labSampleId + a.clientId : "none") + "|" + (p ? p.id : "") + "|" + state.quotes.length + state.samples.length + state.labSamples.length;
  if (key === lastKey && bar.innerHTML) return tick();
  // No redibujar mientras se escribe en la barra.
  if (bar.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return tick();
  lastKey = key;
  bar.hidden = !a && !canWrite();
  if (a) {
    const link = linkLabel(a);
    bar.innerHTML = `<span class="rec" aria-hidden="true"></span>
      <span><b>${esc(activityTypeOf(a.type)?.name)}</b>${link ? ` · ${esc(link)}` : ""}${a.consultant ? ` · ${esc(a.consultant)}` : ""}${a.note ? ` · <span class="note">${esc(a.note)}</span>` : ""}</span>
      <span class="note">desde ${esc(fmtTime(a.startedAt))}</span>
      <span class="clock" id="clock"></span>
      ${canWrite() ? `<button id="pauseAct">Pausar</button><button class="primary" id="stopAct">Finalizar</button><button id="editAct">Corregir</button>` : ""}`;
    if (canWrite()) {
      $("pauseAct").onclick = () => mutate(() => api(`/activities/${a.id}`, { method: "PATCH", body: { endedAt: new Date().toISOString(), paused: true } }));
      $("stopAct").onclick = () => mutate(() => api(`/activities/${a.id}`, { method: "PATCH", body: { endedAt: new Date().toISOString() } }));
      $("editAct").onclick = () => openSheet("activity", a.id);
    }
  } else if (p && canWrite()) {
    const link = linkLabel(p);
    bar.innerHTML = `<span class="rec paused" aria-hidden="true"></span>
      <span>En pausa: <b>${esc(activityTypeOf(p.type)?.name)}</b>${link ? ` · ${esc(link)}` : ""}</span>
      <span class="note">desde ${esc(fmtTime(p.endedAt))}</span>
      <button class="primary" id="resumeAct">Reanudar</button><button id="endPaused">Finalizar</button><button id="newAct">Otra actividad</button>`;
    // Reanudar abre un bloque nuevo con lo mismo; el pausado queda como un bloque terminado más.
    $("resumeAct").onclick = () => mutate(async () => {
      await api(`/activities/${p.id}`, { method: "PATCH", body: { paused: false } });
      return api("/activities", { method: "POST", body: carry(p) });
    });
    $("endPaused").onclick = () => mutate(() => api(`/activities/${p.id}`, { method: "PATCH", body: { paused: false } }));
    $("newAct").title = "Deja la actividad pausada como terminada y permite iniciar otra";
    $("newAct").onclick = () => mutate(() => api(`/activities/${p.id}`, { method: "PATCH", body: { paused: false } }));
  } else {
    bar.innerHTML = `<form id="startForm" class="row">
      ${testOnly
        ? `<span class="note">Actividad: <b>${esc(activityTypeOf("prueba")?.name ?? "Ensayo")}</b></span>`
        : `<label class="sr" for="actType">Actividad</label><select id="actType">${typeOptions("cotizacion")}</select>`}
      <label class="sr" for="actLink">Vincular a</label>
      <select id="actLink">${linkOptions()}</select>
      <input id="actNote" maxlength="500" placeholder="Nota (opcional)" aria-label="Nota de la actividad">
      <button class="primary" type="submit">Iniciar</button>
      <button type="button" id="manualAct">Registrar tiempo pasado</button>
    </form>`;
    $("startForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const body = { type: testOnly ? "prueba" : $("actType").value, note: $("actNote").value.trim(), consultant: myName(), ...parseLink($("actLink").value) };
      document.activeElement?.blur();
      mutate(() => api("/activities", { method: "POST", body }));
    });
    $("manualAct").onclick = () => openSheet("activity", "", testOnly ? { type: "prueba" } : {});
  }
  tick();
}

function tick() {
  const a = running();
  if (a && $("clock")) $("clock").textContent = fmtClock(activityMs(a));
}
setInterval(tick, 1000);

registerSheet("activity", (open) => {
  const isNew = !open.id;
  const a = isNew
    ? (() => {
        const end = new Date();
        const start = new Date(end.getTime() - 60 * 60 * 1000);
        const { type = "cotizacion", sampleId = null, quoteId = null, labSampleId = null, clientId = null } = open.opts;
        return { type, sampleId, quoteId, labSampleId, clientId, consultant: myName(), startedAt: start.toISOString(), endedAt: end.toISOString(), note: "" };
      })()
    : state.activities.find((x) => x.id === open.id);
  if (!a) return null;
  const linkValue = a.sampleId ? "s:" + a.sampleId : a.labSampleId ? "m:" + a.labSampleId : a.quoteId ? "q:" + a.quoteId : a.clientId ? "c:" + a.clientId : "";
  const del = deleteBlock("este registro", () => api(`/activities/${a.id}`, { method: "DELETE" }));
  const body = `
    <form class="grid" id="actForm" ${isNew ? "" : 'data-autosave="change"'}>
      <label class="full">Actividad<select id="a_type" aria-label="Actividad">${typeOptions(a.type)}</select></label>
      <label>Inicio<input id="a_start" type="datetime-local" value="${toLocalInput(a.startedAt)}" required></label>
      <label>Fin<input id="a_end" type="datetime-local" value="${toLocalInput(a.endedAt)}"></label>
      <label class="full">Vincular a<select id="a_link" aria-label="Vincular a">${linkOptions(a)}</select></label>
      <label>Consultor<input id="a_who" maxlength="100" list="whoList" value="${esc(a.consultant ?? "")}"></label>
      <datalist id="whoList">${people().map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>
      <label class="full">Nota<input id="a_note" maxlength="500" value="${esc(a.note)}"></label>
      <p class="note full">Deja el fin vacío si la actividad sigue en curso. Al vincular una partida o una muestra se guardan también su cotización y su cliente.</p>
      ${isNew ? `<div class="row full"><button class="primary" type="submit">Guardar registro</button><span class="note" id="aMsg" role="status"></span></div>` : `<p class="autosave-note full">Los cambios se guardan solos al terminar cada campo. <b id="aMsg" role="status"></b></p>`}
    </form>
    ${isNew ? "" : del.html}`;
  const bind = () => {
    del.bind();
    $("actForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        type: $("a_type").value,
        startedAt: fromLocalInput($("a_start").value),
        endedAt: fromLocalInput($("a_end").value),
        note: $("a_note").value.trim(),
        consultant: $("a_who").value.trim(),
        ...(isNew || $("a_link").value !== linkValue ? parseLink($("a_link").value) : {}),
      };
      const res = isNew
        ? await mutate(() => api("/activities", { method: "POST", body: payload }))
        : await mutate(() => api(`/activities/${a.id}`, { method: "PATCH", body: payload }));
      if (!res) return;
      // Si se abrió desde una muestra o cotización, vuelve a ella; si no, queda abierto el registro nuevo.
      if (isNew) openSheet(open.opts.back?.kind ?? "activity", open.opts.back?.id ?? res.data.id);
      else if ($("aMsg")) $("aMsg").textContent = "Guardado";
    });
  };
  const back = open.opts.back;
  const backBtn = back ? `<button type="button" class="link small" id="aBack">Volver a ${esc(back.label)}</button>` : "";
  const bindAll = () => {
    bind();
    if ($("aBack")) $("aBack").onclick = () => openSheet(back.kind, back.id);
  };
  return { label: "Registro de tiempo", title: isNew ? "Registrar tiempo" : "Corregir registro", body: backBtn + body, bind: bindAll };
});

