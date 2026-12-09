// Módulo de muestras: tablero por etapa y panel de detalle.
import { addBusinessDays, dueStatus } from "/business-days.js";
import {
  $, activityMs, drawSheet, activityTypeOf, ago, applySizes, api, blockersOf, canWrite, conditioningInfo, deleteBlock, esc, fmtHours, fmtTs,
  fromLocalInput, isDone, isMine, matchesQuery, mutate, nextStageOf, openSheet, pbarHtml, progressOf, quoteById, registerSheet,
  reportsOfService, samplesOfService, showNotice, stageIdx, stageOf, stages, stagesFor, state, tagHtml, testDatalist, timelineHtml,
  toLocalInput, turnLabel, violations, whenInput, whenValue,
} from "./core.js";
import { fieldInput, fieldOf, readInput, stageTone } from "./fields.js";
import { firstStageOfColumn } from "./model.js";
import { stepsHtml } from "./steps.js";

let filter = "todas"; // todas | mias | otros
let showAllDone = false;
const pref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem("elite.kanban." + k) ?? "";
    localStorage.setItem("elite.kanban." + k, v);
  } catch { /* sin almacenamiento */ }
  return v ?? "";
};
let mode = pref("mode") || "5"; // "5": cinco columnas con subetapas | "detalle": una columna por etapa
let lane = pref("lane") || ""; // agrupar en carriles
const expanded = new Set(pref("open").split(",").filter(Boolean));

const LANES = {
  quote: { name: "Cotización", of: (m) => quoteById(m.quoteId)?.number || m.quote || "Sin cotización", sub: (m) => m.client },
  item: { name: "Partida", of: (m) => `${quoteById(m.quoteId)?.number || m.quote || "Sin cotización"} · ${m.itemNo ? "Partida " + m.itemNo : "sin partida"}`, sub: (m) => m.test },
  sample: { name: "Muestra", of: (m) => samplesOfService(m)[0]?.code || m.code || "Sin muestra", sub: (m) => m.client },
  person: { name: "Responsable", of: (m) => m.consultant || "Sin responsable" },
  test: { name: "Tipo de servicio", of: (m) => m.test || "Sin prueba" },
};

/** Columnas del tablero: las 5 de proceso, o una por etapa (las 10 originales y las que tengan servicios). */
function columns(list) {
  if (mode === "detalle") {
    const classic = new Set(state.catalog.classicStages);
    return stages()
      .filter((s) => classic.has(s.key) || list.some((m) => m.stage === s.key))
      .map((s) => ({ key: "s:" + s.key, name: s.name, who: s.who, phase: s.phase, stages: [s], drop: s.key }));
  }
  return state.catalog.boardColumns.map((c) => ({ key: "c:" + c.key, name: c.name, col: c.key, stages: stages().filter((s) => s.column === c.key) }));
}

export function renderSamples() {
  const list = state.samples.filter(
    (m) =>
      matchesQuery(m.code, m.receipt, m.quote, m.client, m.test, m.standard, m.consultant, m.salesRep, m.reportNo, m.itemNo) &&
      (filter === "todas" || isDone(m) || (filter === "mias") === isMine(m)),
  );
  const active = state.samples.filter((m) => !isDone(m));
  $("sActive").textContent = active.length;
  $("sMine").textContent = active.filter(isMine).length;
  $("sLate").textContent = active.filter((m) => dueStatus(m).c === "late").length;
  $("sSoon").textContent = active.filter((m) => dueStatus(m).c === "warn").length;
  for (const b of document.querySelectorAll("[data-sfilter]")) b.setAttribute("aria-pressed", String(b.dataset.sfilter === filter));
  for (const b of document.querySelectorAll("[data-kmode]")) b.setAttribute("aria-pressed", String(b.dataset.kmode === mode));
  $("kLane").value = lane;

  const cols = columns(list);
  const head = (c) => {
    const n = list.filter((m) => c.stages.some((s) => s.key === m.stage)).length;
    const open = expanded.has(c.key);
    return `<div class="col-h${open ? " open" : ""}" data-flex="${open ? 2 : 1}">
      <h2><span>${esc(c.name)}</span><span class="n">${n}</span></h2>
      ${c.col ? `<button class="link small" data-kexpand="${c.key}" aria-expanded="${open}">${open ? "Ocultar subetapas" : "Ver subetapas"}</button>` : `<div class="who">${esc(c.who)}</div>`}
    </div>`;
  };
  const groups = lane && LANES[lane] ? groupBy(list, LANES[lane]) : [{ key: "", cards: list }];
  const phases = mode === "detalle" ? phaseRow(cols) : "";
  const board = groups.map((g) => `${g.key ? `<h3 class="lane-h"><span>${esc(g.key)}</span>${g.sub ? ` <span class="note">${esc(g.sub)}</span>` : ""} <small>${g.cards.length}</small></h3>` : ""}
    <div class="board kb${mode === "detalle" ? " detail" : ""}">${cols.map((c) => column(c, g.cards)).join("")}</div>`).join("");
  $("sampleBoard").innerHTML = `<div class="board kb heads${mode === "detalle" ? " detail" : ""}">${phases}${cols.map(head).join("")}</div>${board}`;
  for (const el of $("sampleBoard").querySelectorAll(".board.detail")) el.style.setProperty("--cols", cols.length);
  for (const el of $("sampleBoard").querySelectorAll("[data-flex]")) el.style.flexGrow = el.dataset.flex;
  applySizes($("sampleBoard"));
}

function groupBy(list, def) {
  const map = new Map();
  for (const m of list) {
    const k = def.of(m);
    if (!map.has(k)) map.set(k, { key: k, sub: def.sub?.(m) ?? "", cards: [] });
    map.get(k).cards.push(m);
  }
  // Primero los carriles con trabajo pendiente; los terminados al final.
  return [...map.values()].sort((a, b) => Number(a.cards.every(isDone)) - Number(b.cards.every(isDone)) || a.key.localeCompare(b.key, "es", { numeric: true }));
}

function phaseRow(cols) {
  const names = { admin: "Parte administrativa", eval: "Evaluación", cierre: "Cierre" };
  const runs = [];
  for (const c of cols) {
    const last = runs.at(-1);
    if (last && last.phase === c.phase) last.n++;
    else runs.push({ phase: c.phase, n: 1 });
  }
  return runs.map((r) => `<div class="phase ${r.phase}" data-span="${r.n}">${names[r.phase] ?? ""}</div>`).join("");
}

const byDue = (x, y) => String(x.dueOn || "9").localeCompare(String(y.dueOn || "9"));
const byDelivered = (x, y) => String(y.deliveredAt || y.reportSentAt || "").localeCompare(String(x.deliveredAt || x.reportSentAt || ""));

function column(c, list) {
  const keys = new Set(c.stages.map((s) => s.key));
  const cards = list.filter((m) => keys.has(m.stage));
  const open = expanded.has(c.key);
  const drop = c.drop ? `data-drop-stage="${c.drop}"` : `data-drop-col="${c.col}"`;
  let inner;
  if (c.col && open) {
    inner = c.stages.map((s) => {
      const here = cards.filter((m) => m.stage === s.key);
      return `<div class="sub${here.length ? "" : " is-empty"}" data-drop-stage="${s.key}"><h4><span>${esc(s.name)}</span><span class="n">${here.length}</span></h4>${limited(here, s.done)}</div>`;
    }).join("");
  } else {
    const counts = c.col ? c.stages.map((s) => [s, cards.filter((m) => m.stage === s.key).length]).filter(([, n]) => n) : [];
    const pending = cards.filter((m) => !isDone(m)).sort((x, y) => stageIdx(x.stage) - stageIdx(y.stage) || byDue(x, y));
    const done = cards.filter(isDone);
    inner = `${counts.length > 1 ? `<div class="subcounts">${counts.map(([s, n]) => `<span>${esc(s.name)} <b>${n}</b></span>`).join("")}</div>` : ""}
      ${pending.map(card).join("")}${limited(done, true)}${cards.length ? "" : '<div class="empty">Sin servicios</div>'}`;
  }
  return `<section class="col${cards.length ? "" : " is-empty"}${open ? " open" : ""}" data-flex="${open ? 2 : 1}" ${drop} aria-label="${esc(c.name)}">${inner}</section>`;
}

/** Los terminados ocupan mucho: se ven los 6 más recientes y el resto con "Mostrar más". */
function limited(cards, done) {
  if (!done) return cards.sort(byDue).map(card).join("");
  cards.sort(byDelivered);
  if (showAllDone || cards.length <= 6) return cards.map(card).join("");
  return cards.slice(0, 6).map(card).join("") + `<button class="more" data-more>Mostrar más (${cards.length - 6})</button>`;
}

function card(m) {
  const st = dueStatus(m);
  const turn = turnLabel(m);
  const cond = m.stage === "acondicionando" ? conditioningInfo(m) : null;
  const done = isDone(m);
  const q = quoteById(m.quoteId);
  const p = progressOf(m);
  const blocks = done ? [] : blockersOf(m);
  const docs = state.documents.filter((d) => d.serviceId === m.id).length;
  const notes = state.comments.filter((c) => c.serviceId === m.id).length;
  const ids = samplesOfService(m).map((x) => x.code).filter(Boolean);
  const head = [q?.number || m.quote, m.itemNo && "P" + m.itemNo].filter(Boolean).join(" · ") || m.code || "Sin número";
  const since = done
    ? m.deliveredAt || m.reportSentAt ? "Enviado " + fmtTs(m.deliveredAt || m.reportSentAt) : "Fecha de envío no registrada"
    : "En esta etapa hace " + ago(m.stageSince);
  return `<article class="card s-${st.c}${turn && !turn.mine ? " waiting" : ""}" tabindex="0" data-open="sample" data-id="${esc(m.id)}" ${canWrite() ? 'draggable="true"' : ""}>
    <div class="top"><span class="code">${esc(head)}</span><span class="chip ${st.c}">${esc(st.t)}</span></div>
    <div class="t">${esc(m.test || "Prueba sin definir")}${m.standard ? ` <span class="std">${esc(m.standard)}</span>` : ""}</div>
    <div class="c">${esc(m.client || "Cliente sin registrar")}</div>
    <div class="meta">${esc([(ids.length ? ids.join(", ") : m.code) && "ID " + (ids.length ? ids.join(", ") : m.code), m.receipt && "Recibo " + m.receipt, m.consultant].filter(Boolean).join(" · "))}</div>
    <div class="row tight"><span class="tag t-${stageTone(m.stage)}">${esc(stageOf(m.stage)?.name ?? m.stage)}</span>${done ? "" : pbarHtml(p.tech, "Avance técnico")}</div>
    ${cond ? `<div><span class="chip ${cond.c}">${esc(cond.t)}</span></div>` : ""}
    ${m.nextAction && !done ? `<div class="next">${esc(m.nextAction)}</div>` : ""}
    ${blocks.map((b) => `<div class="block ${b.mode}">${b.mode === "block" ? "Bloqueo" : "Atención"}: ${esc(b.message)}</div>`).join("")}
    <div class="since">${esc(since)}${docs ? ` · ${docs} doc.` : ""}${notes ? ` · ${notes} coment.` : ""}</div>
    ${turn && !done ? `<div class="turn${turn.mine ? " mine" : ""}">${esc(turn.t)}</div>` : ""}
  </article>`;
}

/** Arrastrar una tarjeta a otra columna o subetapa la mueve respetando las reglas de negocio. */
async function dropOn(id, target) {
  const m = state.samples.find((x) => x.id === id);
  if (!m) return;
  const to = target.dataset.dropStage ?? firstStageOfColumn(state.catalog, m, Number(target.dataset.dropCol))?.key;
  if (!to || to === m.stage) return;
  const v = violations(m, to);
  const blocked = v.filter((x) => x.mode === "block");
  if (blocked.length) return showNotice(`No se movió ${m.code || m.test || "el servicio"}: ${blocked.map((x) => x.message).join(" ")}`);
  const res = await mutate(() => api(`/samples/${m.id}/stage-changes`, { method: "POST", body: { stage: to } }));
  if (res && v.length) showNotice(`Se movió a ${stageOf(to).name}, pero revisa: ${v.map((x) => x.message).join(" ")}`);
}

export function bindSampleControls() {
  document.addEventListener("click", (e) => {
    const f = e.target.closest("[data-sfilter]");
    if (f) { filter = f.dataset.sfilter; renderSamples(); }
    const k = e.target.closest("[data-kmode]");
    if (k) { mode = pref("mode", k.dataset.kmode); renderSamples(); }
    const x = e.target.closest("[data-kexpand]");
    if (x) {
      expanded.has(x.dataset.kexpand) ? expanded.delete(x.dataset.kexpand) : expanded.add(x.dataset.kexpand);
      pref("open", [...expanded].join(","));
      renderSamples();
    }
    if (e.target.closest("[data-more]")) { showAllDone = true; renderSamples(); }
  });
  $("kLane").addEventListener("change", (e) => { lane = pref("lane", e.target.value); renderSamples(); });
  $("addSampleBtn").addEventListener("click", () => openSheet("sample"));
  const board = $("sampleBoard");
  let dragging = null;
  board.addEventListener("dragstart", (e) => {
    const c = e.target.closest?.(".card[draggable]");
    if (!c) return;
    dragging = c.dataset.id;
    e.dataTransfer.setData("text/plain", dragging);
    e.dataTransfer.effectAllowed = "move";
    c.classList.add("dragging");
  });
  board.addEventListener("dragend", () => {
    dragging = null;
    for (const el of board.querySelectorAll(".dragging,.drop-on")) el.classList.remove("dragging", "drop-on");
  });
  const zone = (e) => e.target.closest?.("[data-drop-stage]") ?? e.target.closest?.("[data-drop-col]");
  board.addEventListener("dragover", (e) => {
    const z = dragging && zone(e);
    if (!z) return;
    e.preventDefault();
    for (const el of board.querySelectorAll(".drop-on")) if (el !== z) el.classList.remove("drop-on");
    z.classList.add("drop-on");
  });
  board.addEventListener("drop", (e) => {
    const z = zone(e);
    const id = dragging || e.dataTransfer.getData("text/plain");
    if (!z || !id) return;
    e.preventDefault();
    z.classList.remove("drop-on");
    dropOn(id, z);
  });
}

// --- Panel de muestra -----------------------------------------------------------

registerSheet("sample", (open) => {
  const isNew = !open.id;
  const q = open.opts.quoteId ? quoteById(open.opts.quoteId) : null;
  const m = isNew
    ? { stage: "recibo_muestra", history: [], adminByMe: true, testByMe: true, quoteId: q?.id ?? null, quote: q?.number ?? "", client: q?.client ?? "", salesRep: q?.salesRep ?? "" }
    : state.samples.find((x) => x.id === open.id);
  if (!m) return null;

  const dis = canWrite() ? "" : "disabled";
  const st = dueStatus(m);
  const idx = Math.max(0, stageIdx(m.stage));
  const own = stagesFor(m);
  const nextS = isNew ? null : nextStageOf(m);
  const adminNow = !isNew && stageOf(m.stage)?.phase === "admin";
  const stageOptions = state.catalog.boardColumns.map((c) => {
    const opts = own.filter((s) => s.column === c.key);
    return opts.length ? `<optgroup label="${esc(c.name)}">${opts.map((s) => `<option value="${s.key}" ${s.key === m.stage ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</optgroup>` : "";
  }).join("");
  const ruleBlocks = isNew || isDone(m) ? [] : blockersOf(m);
  const cond = conditioningInfo(m);
  const showCond = !isNew && (m.conditioning !== "no" || m.conditioningStart) && (idx >= stageIdx("recibido") || m.conditioningStart);
  const limit = state.catalog.conditioningLimits[m.test];
  const input = (k, label, type = "text", cls = "", value = m[k]) =>
    `<label class="${cls}">${label}<input id="f_${k}" type="${type}" value="${esc(value ?? "")}" ${dis}></label>`;
  const other = m.testByMe === false; // la prueba la hace otro consultor
  const linked = state.activities.filter((a) => a.sampleId === m.id);
  const linkedMs = linked.reduce((t, a) => t + activityMs(a), 0);

  // Cronómetro de la etapa (p. ej. el recibo de muestra): mide cuánto tardas en ella.
  const stageAct = !isNew && canWrite() && stageOf(m.stage)?.activity && activityTypeOf(stageOf(m.stage).activity);
  const run = state.activities.find((a) => !a.endedAt);
  const runningHere = run && run.sampleId === m.id;
  const byType = {};
  for (const a of linked) byType[a.type] = (byType[a.type] ?? 0) + activityMs(a);
  // Cada bloque de tiempo se puede corregir (inicio y fin) por si el cronómetro se inició tarde o no se inició.
  const blocks = [...linked].sort((x, y) => y.startedAt.localeCompare(x.startedAt));
  const blockList = blocks.length
    ? `<ul class="plain blocks">${blocks.map((a) => `<li><span><b>${esc(activityTypeOf(a.type)?.name)}</b> · ${fmtHours(activityMs(a))}${a.endedAt ? "" : " (en curso)"}
        <span class="note">${esc(fmtTs(a.startedAt))} – ${a.endedAt ? esc(fmtTs(a.endedAt)) : "ahora"}</span></span>${
          canWrite() ? `<button class="link small" data-act-edit="${esc(a.id)}" aria-label="Corregir inicio y fin de ${esc(activityTypeOf(a.type)?.name)}">Corregir</button>` : ""
        }</li>`).join("")}</ul>`
    : "";
  const timer = isNew || (!canWrite() && !blocks.length)
    ? ""
    : `<div class="sec"><h4>Cronómetro${linkedMs ? ` · ${fmtHours(linkedMs)} registradas` : ""}</h4>${
        canWrite() ? `<div class="row">${
          runningHere
            ? `<span class="note"><b>${esc(activityTypeOf(run.type)?.name)}</b> corriendo desde ${esc(fmtTs(run.startedAt))}</span><button class="primary" id="sStopTimer">Terminar</button>`
            : stageAct ? `<button class="primary" id="sStartTimer">Iniciar: ${esc(stageAct.name)}</button>` : ""
        }<button id="sPastTimer">Registrar tiempo pasado</button></div>` : ""
      }${blockList}</div>`;

  const body = `
    ${isNew ? "" : `<div class="row"><span class="chip ${st.c}">${esc(st.t)}</span><span class="note">Etapa actual: <b>${esc(stageOf(m.stage).name)}</b>${!isDone(m) ? " desde hace " + esc(ago(m.stageSince)) : ""}</span></div>`}
    ${isNew ? "" : `<div class="sec"><h4>Avance del ensayo y del informe</h4>
      ${canWrite() ? `<div class="grid">
        ${whenInput("sAt", "Fecha y hora a registrar")}
        <label>Nota<input id="nota" aria-label="Nota del cambio" maxlength="500" placeholder="Opcional"></label>
      </div>
      ${adminNow && nextS ? `<div class="row"><button class="primary" id="nextBtn">Pasar a ${esc(nextS.name)}</button></div>` : ""}${m.adminByMe === false && adminNow
        ? `<p class="note">La parte administrativa no es tuya, así que esta muestra no lleva recibo, VoBo ni maquinado: pásala a ${esc(nextS?.name ?? "")}.</p>` : ""}` : ""}
      ${stepsHtml(m, canWrite())}
      ${canWrite() ? `<p class="note">Cada botón registra el paso con la fecha y hora de arriba (déjala así para usar la hora actual). Para corregir una fecha ya registrada, usa "Corregir" en el historial de etapas.</p>` : ""}
      ${ruleBlocks.map((b) => `<p class="callout">${b.mode === "block" ? "Bloqueo" : "Atención"}: ${esc(b.message)}</p>`).join("")}
      ${canWrite() ? `<details class="more"><summary>Mover a una etapa específica del tablero</summary><div class="row">
        <select id="stageSel" aria-label="Elegir etapa">${stageOptions}</select><button id="setBtn">Mover</button></div></details>` : ""}</div>`}
    ${isNew ? "" : linksSection(m)}
    ${timer}
    ${showCond ? `<div class="sec"><h4>Acondicionamiento</h4>
      <form class="grid" id="condForm" data-autosave="change">
        ${input("conditioningStart", "Inicio", "datetime-local", "", toLocalInput(m.conditioningStart))}
        ${input("conditioningEnd", "Fin", "datetime-local", "", toLocalInput(m.conditioningEnd))}
        <p class="note full">${cond ? `<span class="chip ${cond.c}">${esc(cond.t)}</span> ` : ""}${limit ? `Para ${esc(m.test)} el acondicionamiento dura de ${limit.minDays} a ${limit.maxDays} días.` : "Se anota solo al pasar a Acondicionando y al salir; puedes corregirlo aquí."}</p>
        ${canWrite() ? `<p class="autosave-note full">Los cambios se guardan solos al terminar cada campo. <b id="condMsg" role="status"></b></p>` : ""}
      </form></div>` : ""}
    ${isNew ? "" : `<div class="sec"><h4>Historial de etapas</h4>${timelineHtml(m.history.map((h) => ({ id: h.id, key: h.stage, label: stageOf(h.stage)?.name || h.stage, at: h.at, note: h.note })), "entregado", `/samples/${m.id}`)}</div>`}
    ${isNew ? "" : serviceSection(m, dis)}
    <div class="sec"><h4>Datos</h4>
    <form class="grid" id="dataForm" ${isNew ? "" : 'data-autosave="change"'}>
      ${input("code", "Muestra")}${input("receipt", "Recibo")}
      <label>Cotización<select id="f_quoteId" aria-label="Cotización" ${dis}><option value="">Sin vincular</option>${state.quotes.map((x) => `<option value="${esc(x.id)}" ${x.id === m.quoteId ? "selected" : ""}>${esc(x.number || "Sin número")} · ${esc(x.client)}</option>`).join("")}</select></label>
      ${input("quote", "Número de cotización")}
      ${input("client", "Cliente", "text", "full")}
      <label class="full">Prueba<input id="f_test" list="testList" maxlength="200" value="${esc(m.test ?? "")}" placeholder="Elige de la lista o escríbela" ${dis}></label>
      ${testDatalist()}
      ${input("standard", "Norma")}${input("consultant", "Consultor")}
      ${input("salesRep", "Vendedor")}
      ${input("receivedAt", other ? "Entregué probetas al consultor (fecha y hora)" : "Recepción de probetas (fecha y hora)", "datetime-local", "", toLocalInput(m.receivedAt))}
      ${input("businessDays", other ? "Días hábiles que pidió el consultor" : "Días hábiles comprometidos", "number")}
      ${input("dueOn", other ? "Reporte prometido para" : "Fecha compromiso", "date")}
      <fieldset class="full checks"><legend>¿Qué parte te toca?</legend>
        <label class="check"><input type="checkbox" id="f_adminByMe" ${m.adminByMe ? "checked" : ""} ${dis}> La parte administrativa (recibo, VoBo, maquinado, entrega de probetas)</label>
        <label class="check"><input type="checkbox" id="f_testByMe" ${m.testByMe ? "checked" : ""} ${dis}> Las pruebas y el reporte</label>
      </fieldset>
      ${isNew ? `<label>Etapa inicial<select id="f_stage" aria-label="Etapa inicial"></select></label>
        ${whenInput("f_at", "Desde cuándo está en esa etapa")}` : ""}
      ${!canWrite() ? "" : isNew ? `<div class="row full"><button class="primary" type="submit">Agregar muestra</button><span class="note" id="saveMsg" role="status"></span></div>` : `<p class="autosave-note full">Los cambios se guardan solos al terminar cada campo. <b id="saveMsg" role="status"></b></p>`}
    </form></div>
    ${isNew ? "" : changesSection(m, open)}
    ${isNew ? "" : deleteBlock(m.code || "esta muestra", () => api(`/samples/${m.id}`, { method: "DELETE" })).html}`;

  const bind = () => {
    if (!isNew) deleteBlock(m.code || "esta muestra", () => api(`/samples/${m.id}`, { method: "DELETE" })).bind();
    const moveTo = async (stage) => {
      const note = ($("nota")?.value || "").trim();
      const at = whenValue("sAt");
      document.activeElement?.blur();
      const v = violations(m, stage);
      const blocked = v.filter((x) => x.mode === "block");
      if (blocked.length) return showNotice(`No se puede pasar a ${stageOf(stage).name}: ${blocked.map((x) => x.message).join(" ")}`);
      const res = await mutate(() => api(`/samples/${m.id}/stage-changes`, { method: "POST", body: { stage, note: note || undefined, at } }));
      if (res && v.length) showNotice(`Se movió a ${stageOf(stage).name}, pero revisa: ${v.map((x) => x.message).join(" ")}`);
    };
    if ($("sStartTimer")) $("sStartTimer").onclick = () => mutate(() => api("/activities", { method: "POST", body: { type: stageAct.key, sampleId: m.id } }));
    const back = { kind: "sample", id: m.id, label: m.code || "la muestra" };
    if ($("sPastTimer")) $("sPastTimer").onclick = () =>
      openSheet("activity", "", { sampleId: m.id, type: stageAct?.key ?? run?.type ?? "prueba", back });
    for (const b of document.querySelectorAll("[data-act-edit]")) b.onclick = () => openSheet("activity", b.dataset.actEdit, { back });
    if ($("sStopTimer")) $("sStopTimer").onclick = () => mutate(() => api(`/activities/${run.id}`, { method: "PATCH", body: { endedAt: new Date().toISOString() } }));
    if ($("nextBtn")) $("nextBtn").onclick = () => moveTo(nextS.key);
    for (const b of document.querySelectorAll("[data-step-go]")) b.onclick = () => moveTo(b.dataset.stepGo);
    for (const b of document.querySelectorAll("[data-cond]")) b.onclick = () => mutate(() => api(`/samples/${m.id}`, { method: "PATCH", body: { conditioning: b.dataset.cond } }));
    if ($("setBtn")) $("setBtn").onclick = () => $("stageSel").value !== m.stage && moveTo($("stageSel").value);

    // Etapa inicial: si la parte administrativa no es tuya, no hay recibo ni VoBo; la muestra te llega ya recibida.
    const initial = $("f_stage");
    const syncInitial = () => {
      const list = stagesFor({ adminByMe: $("f_adminByMe").checked }).filter((s) => !s.done);
      const admin = $("f_adminByMe").checked;
      const pick = admin ? "recibo_muestra" : "recibido"; // dónde empieza normalmente
      initial.innerHTML = state.catalog.boardColumns.map((c) => {
        const opts = list.filter((s) => s.column === c.key);
        return opts.length ? `<optgroup label="${esc(c.name)}">${opts.map((s) => `<option value="${s.key}" ${s.key === pick ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</optgroup>` : "";
      }).join("");
    };
    if (initial) { syncInitial(); $("f_adminByMe").addEventListener("change", syncInitial); }

    $("f_quoteId").addEventListener("change", (e) => {
      const sel = quoteById(e.target.value);
      if (!sel) return;
      $("f_quote").value = sel.number;
      if (!$("f_client").value) $("f_client").value = sel.client;
      if (!$("f_salesRep").value) $("f_salesRep").value = sel.salesRep;
    });

    const rec = $("f_receivedAt"), dh = $("f_businessDays"), due = $("f_dueOn");
    const auto = () => {
      if (rec.value && dh.value && !due.dataset.touched) due.value = addBusinessDays(rec.value.slice(0, 10), Number(dh.value));
    };
    rec.addEventListener("change", auto);
    dh.addEventListener("change", auto);
    due.addEventListener("input", () => (due.dataset.touched = "1"));

    $("svcForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!canWrite()) return;
      const body = {};
      for (const f of SHEET_FIELDS.map(fieldOf)) {
        const el = $("f_" + f.key);
        if (!el) continue;
        const v = readInput(f, el);
        const cur = m[f.key] ?? (f.type === "enum" || f.type === "text" || f.type === "long" ? "" : null);
        if (v !== cur) body[f.key] = v;
      }
      if (m.needsReview && $("f_reviewed")?.checked) body.needsReview = false;
      if (!Object.keys(body).length) return;
      const res = await mutate(() => api(`/samples/${m.id}`, { method: "PATCH", body }));
      if (res && $("svcMsg")) $("svcMsg").textContent = "Guardado";
      open.changes = null;
    });
    if ($("loadChanges")) $("loadChanges").onclick = async () => {
      try {
        open.changes = (await api(`/samples/${m.id}/changes`)).data;
      } catch {
        open.changes = [];
      }
      drawSheet(true);
    };

    $("condForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { conditioningStart: fromLocalInput($("f_conditioningStart").value), conditioningEnd: fromLocalInput($("f_conditioningEnd").value) };
      const res = await mutate(() => api(`/samples/${m.id}`, { method: "PATCH", body }));
      if (res && $("condMsg")) $("condMsg").textContent = "Guardado";
    });

    $("dataForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!canWrite()) return;
      const body = {};
      for (const k of ["code", "receipt", "quote", "client", "standard", "consultant", "salesRep"]) body[k] = $("f_" + k).value.trim();
      body.test = $("f_test").value.trim();
      body.quoteId = $("f_quoteId").value || null;
      body.receivedAt = fromLocalInput(rec.value);
      body.dueOn = due.value || null;
      body.businessDays = dh.value ? Number(dh.value) : null;
      body.adminByMe = $("f_adminByMe").checked;
      body.testByMe = $("f_testByMe").checked;
      if (isNew) {
        body.stage = initial.value;
        body.at = whenValue("f_at");
        const res = await mutate(() => api("/samples", { method: "POST", body }));
        if (res) openSheet("sample", res.data.id);
      } else {
        const res = await mutate(() => api(`/samples/${m.id}`, { method: "PATCH", body }));
        if (res && $("saveMsg")) $("saveMsg").textContent = "Guardado";
      }
    });
  };

  return { label: "Detalle de muestra", title: isNew ? "Nueva muestra" : m.code || "Sin número", body, bind };
});


// --- Estados, avance y vínculos del servicio ------------------------------------------

function linksSection(m) {
  const p = progressOf(m);
  const q = quoteById(m.quoteId);
  const smp = samplesOfService(m);
  const reps = reportsOfService(m);
  const evs = state.evaluations.filter((e) => e.serviceId === m.id);
  const doneEv = evs.filter((e) => e.status === "terminada").length;
  return `<div class="sec"><h4>Estado y avance</h4>
    <div class="row">${tagHtml("techStatuses", p.techStatus)}${tagHtml("docStatuses", p.docStatus)}${tagHtml("materialStatuses", m.materialStatus)}${tagHtml("poStatuses", m.poStatus)}${tagHtml("paymentStatuses", m.paymentStatus)}</div>
    <div class="progress4"><span>Técnico ${pbarHtml(p.tech, "Avance técnico")}</span><span>Documental ${pbarHtml(p.doc, "Avance documental")}</span><span>Administrativo ${pbarHtml(p.admin, "Avance administrativo")}</span>
      <span>Evaluaciones <small>${evs.length ? `${doneEv} de ${evs.length} terminadas` : "sin registrar"}</small></span></div>
    <ul class="plain changes">
      <li><b>Cotización</b>: ${q ? `<button class="link" data-open="quote" data-id="${esc(q.id)}">${esc(q.number || "Sin número")} · abrir expediente</button>` : esc(m.quote || "sin vincular")}</li>
      <li><b>Muestras</b>: ${smp.length ? smp.map((x) => esc(x.code || "sin ID") + (x.serviceIds.length > 1 ? ` (en ${x.serviceIds.length} partidas)` : "")).join(", ") : "ninguna vinculada"}</li>
      <li><b>Informes</b>: ${reps.length ? reps.map((r) => `${esc(r.number || "sin número")} ${tagHtml("reportStatuses", r.status)}`).join(", ") : "ninguno vinculado"}</li>
    </ul>
    ${q ? '<p class="note">Muestras, evaluaciones, informes y documentos se administran en el expediente de la cotización.</p>' : ""}
  </div>`;
}

// --- Control de servicio y su historial de modificaciones -------------------------------

/** Campos del Control maestro que no están ya en "Datos" ni en "Acondicionamiento". */
const SHEET_FIELDS = [
  "itemNo", "quantity", "description", "standardVersion", "clientSpec", "acceptance",
  "receiptStatus", "receiptApprovedAt", "partNumber", "material", "materialStatus", "pieces", "specimenSize", "machining", "conditioning",
  "workOrder", "equipment", "testStart", "testEnd", "finishedAt",
  "reportNo", "reportStatus", "reportSentAt", "poStatus", "paymentStatus", "nextAction", "notes",
];
const WIDE = new Set(["description", "acceptance", "notes", "nextAction"]);

function serviceSection(m, dis) {
  const groups = new Map();
  for (const f of SHEET_FIELDS.map(fieldOf).filter(Boolean)) {
    if (!groups.has(f.group)) groups.set(f.group, []);
    groups.get(f.group).push(f);
  }
  return `<div class="sec"><h4>Control de servicio</h4>
    ${m.needsReview ? `<p class="sheet-error">Importado del Excel con datos por revisar: revisa las notas y corrige lo necesario.${canWrite() ? ' <label class="check"><input type="checkbox" id="f_reviewed"> Ya lo revisé</label>' : ""}</p>` : ""}
    ${m.source ? `<p class="note">Origen: ${esc(m.source)}</p>` : ""}
    <form class="grid" id="svcForm" data-autosave="change">
      ${[...groups.entries()].map(([g, fs]) => `<p class="full grp-h">${esc(g)}</p>${fs.map((f) => `<label class="${WIDE.has(f.key) ? "full" : ""}">${esc(f.name)}${fieldInput(f, m, "f_" + f.key, dis)}</label>`).join("")}`).join("")}
      ${canWrite() ? `<p class="autosave-note full">Los cambios se guardan solos al terminar cada campo. <b id="svcMsg" role="status"></b></p>` : ""}
    </form></div>`;
}

const FIELD_NAME = (k) => fieldOf(k)?.name ?? k;
function changeValue(k, v) {
  if (v === null || v === "") return "vacío";
  const f = fieldOf(k);
  if (f?.type === "enum" || f?.type === "stage") {
    const list = f.type === "stage" ? state.catalog.stages : state.catalog[f.options] ?? [];
    return list.find((o) => o.key === v)?.name ?? v;
  }
  if (f?.type === "date") return fmtTs(v);
  return v.length > 80 ? v.slice(0, 80) + "…" : v;
}

function changesSection(m, open) {
  const list = open.changes;
  return `<div class="sec"><h4>Historial de modificaciones</h4>
    ${!list ? `<div class="row"><button id="loadChanges">Ver quién cambió qué y cuándo</button></div>`
      : !list.length ? '<p class="note">Sin modificaciones registradas desde que se activó el historial.</p>'
      : `<ul class="plain changes">${list.map((c) => `<li><b>${esc(FIELD_NAME(c.field))}</b>: <del>${esc(changeValue(c.field, c.oldValue))}</del> → ${esc(changeValue(c.field, c.newValue))}
          <div class="when">${esc(fmtTs(c.at))} · ${c.byRole === "editor" ? "Rodrigo" : esc(c.byRole)} · ${esc(c.source)}</div></li>`).join("")}</ul>`}
  </div>`;
}
