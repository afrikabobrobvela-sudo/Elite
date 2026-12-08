// Control maestro de servicios: la tabla tipo Excel con cotizaciones agrupadas y desplegables.
// Cada renglón es un servicio (una muestra de la plataforma): la misma información que el tablero
// Kanban, así que un cambio aquí se ve allá y al revés.
import { dueStatus } from "/business-days.js";
import { $, api, applySizes, canWrite, columnOf, esc, evaluationsOf, isDone, isMine, matchesQuery, mutate, openSheet, pbarHtml, quoteById, state, tagHtml } from "./core.js";
import { quoteRollup } from "./model.js";
import { fieldCell, fieldInput, fieldOf, fieldText, optionsOf, readInput, serviceFields, sortValue, stageTone } from "./fields.js";
import { download, writeXlsx } from "./xlsx.js";

const STORE = "elite.master.v1";
const VIEWS_STORE = "elite.master.views.v1";

const DEFAULT_COLUMNS = [
  "quote", "client", "itemNo", "quantity", "description", "receipt", "code", "pieces", "specimenSize", "consultant",
  "stage", "dueOn", "reportNo", "reportStatus", "materialStatus", "poStatus", "paymentStatus", "nextAction", "notes",
];
const WIDTH_BY_TYPE = { long: 280, text: 130, enum: 150, stage: 160, date: 150, day: 120, number: 80 };

const load = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* sin almacenamiento: la vista no se recuerda */ }
};

// Preferencias de la tabla (se recuerdan en este navegador).
const ui = Object.assign(
  { quick: "todos", groupBy: "quote", sort: { key: "", dir: 1 }, filters: {}, columns: DEFAULT_COLUMNS, widths: {}, collapsed: [] },
  load(STORE, {}),
);
const persist = () => save(STORE, ui);
const selected = new Set();
let editing = null; // { id, key }
let panel = null; // "columns" | "views" | null
let pendingRender = false;

// --- Vistas rápidas --------------------------------------------------------------

const ACTIVE_REPORT = ["pendiente", "elaborando", "revision", "correccion", "autorizacion"];
export const QUICK = [
  ["todos", "Todos", () => true],
  ["mios", "Mis servicios", (s) => !isDone(s) && isMine(s)],
  ["sin_material", "Sin material", (s) => s.materialStatus === "sin_material" || s.stage === "pendiente_material"],
  ["vobo", "Pendientes de VoBo", (s) => s.stage === "vobo" || s.receiptStatus === "vobo"],
  ["maquinado", "En maquinado", (s) => s.stage === "maquinado" || s.stage === "pendiente_maquinado"],
  ["acond", "En acondicionamiento", (s) => s.stage === "acondicionando"],
  ["evaluacion", "En evaluación", (s) => columnOf(s.stage) === 3 && s.stage !== "acondicionando"],
  ["informe", "Pendientes de informe", (s) => !isDone(s) && (columnOf(s.stage) === 4 || ACTIVE_REPORT.includes(s.reportStatus))],
  ["pago", "Pendientes de pago", (s) => ["pendiente", "parcial", "validacion"].includes(s.paymentStatus)],
  ["por_vencer", "Por vencer", (s) => !isDone(s) && dueStatus(s).c === "warn"],
  ["vencidos", "Vencidos", (s) => !isDone(s) && dueStatus(s).c === "late"],
  ["finalizados", "Finalizados", (s) => isDone(s)],
  ["enviados", "Informes enviados", (s) => s.reportStatus === "enviado" || Boolean(s.reportSentAt)],
  ["revisar", "Por revisar", (s) => s.needsReview],
];

const GROUPS = [
  ["quote", "Cotización"],
  ["client", "Cliente"],
  ["consultant", "Responsable"],
  ["test", "Servicio"],
  ["stage", "Etapa"],
  ["column", "Columna del tablero"],
  ["none", "Sin agrupar"],
];

// --- Datos ---------------------------------------------------------------------

const searchable = (s) => serviceFields().map((f) => fieldText(f, s)).concat(s.salesRep, s.source);

function rows() {
  const quick = QUICK.find((q) => q[0] === ui.quick)?.[2] ?? (() => true);
  const filters = Object.entries(ui.filters).filter(([k, v]) => v && fieldOf(k));
  let list = state.samples.filter(
    (s) =>
      quick(s) &&
      matchesQuery(...searchable(s)) &&
      filters.every(([k, v]) => {
        const f = fieldOf(k);
        if (f.type === "enum" || f.type === "stage") return v === "__none" ? !s[k] : s[k] === v;
        return fieldText(f, s).toLowerCase().includes(v.toLowerCase());
      }),
  );
  const f = fieldOf(ui.sort.key);
  if (f) {
    list = [...list].sort((a, b) => {
      const x = sortValue(f, a), y = sortValue(f, b);
      if (x === null) return y === null ? 0 : 1;
      if (y === null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * ui.sort.dir;
    });
  } else {
    // Orden natural: cotización y partida (como en el Excel).
    const n = (v) => String(v ?? "").padStart(8, "0");
    list = [...list].sort((a, b) => (Number(!a.quote) - Number(!b.quote)) || a.quote.localeCompare(b.quote) || n(a.itemNo).localeCompare(n(b.itemNo)) || a.createdAt.localeCompare(b.createdAt));
  }
  return list;
}

function groupKey(s) {
  if (ui.groupBy === "quote") return s.quote || "";
  if (ui.groupBy === "stage") return s.stage;
  if (ui.groupBy === "column") return String(columnOf(s.stage));
  return s[ui.groupBy] || "";
}

function groupLabel(key) {
  if (ui.groupBy === "stage") return state.catalog.stages.find((x) => x.key === key)?.name ?? key;
  if (ui.groupBy === "column") return state.catalog.boardColumns.find((c) => String(c.key) === key)?.name ?? key;
  return key || { quote: "Sin cotización", client: "Sin cliente", consultant: "Sin responsable", test: "Sin tipo de ensayo" }[ui.groupBy];
}

/** Estado común de un grupo: el mismo valor en todos, "Mixto" o nada. */
function common(list, key, label) {
  const f = fieldOf(key);
  const vals = [...new Set(list.map((s) => s[key] || ""))];
  if (vals.length === 1 && !vals[0]) return `${label} <span class="nil">–</span>`;
  if (vals.length === 1) return fieldCell(f, list[0]);
  const filled = vals.filter(Boolean).length;
  return `${label} <span class="tag t-idle" title="${esc(vals.map((v) => optionsOf(f).find((o) => o.key === v)?.name || "Sin dato").join(", "))}">Mixto (${filled})</span>`;
}

/** Cotización de un grupo (por número o por el vínculo de alguno de sus servicios). */
function groupQuote(list, key) {
  if (ui.groupBy !== "quote") return null;
  return state.quotes.find((x) => x.number && x.number === key) ?? quoteById(list.find((s) => s.quoteId)?.quoteId) ?? null;
}

function groupSummary(list, key) {
  const active = list.filter((s) => !isDone(s));
  const late = active.some((s) => dueStatus(s).c === "late");
  const soon = !late && active.some((s) => dueStatus(s).c === "warn");
  const samples = new Set(list.flatMap((s) => String(s.code || "").split(",").map((c) => c.trim()).filter(Boolean)));
  const items = new Set(list.map((s) => s.itemNo || s.id));
  const clients = [...new Set(list.map((s) => s.client).filter(Boolean))];
  const consultants = [...new Set(list.map((s) => s.consultant).filter(Boolean))].join(", ");
  const q = groupQuote(list, key);
  const r = quoteRollup(state.catalog, state.settings, q, list, new Map(list.map((s) => [s.id, evaluationsOf(s)])));
  const accepted = q ? q.acceptedAt ?? q.history.find((h) => h.status === "comprada")?.at ?? q.poReceivedAt : null;
  const tone = late ? "late" : soon ? "pending" : "";
  const st = (list, k, label) => `<span class="g-st" title="${label}">${tagHtml(list, k, `${label} <span class="nil">–</span>`)}</span>`;
  const quoteBtn = ui.groupBy !== "quote" || !key ? ""
    : q ? `<button class="link small" data-open="quote" data-id="${esc(q.id)}">Abrir expediente</button>`
    : canWrite() ? `<button class="link small" data-new-quote="${esc(key)}" title="Crea la cotización con este número y le vincula estos servicios">Crear expediente</button>` : "";
  return `
    ${clients.length === 1 && ui.groupBy !== "client" ? `<span class="g-client">${esc(clients[0])}</span>` : clients.length > 1 ? `<span class="g-meta">${clients.length} clientes</span>` : ""}
    ${consultants && ui.groupBy !== "consultant" ? `<span class="g-meta" title="Responsable">${esc(consultants)}</span>` : ""}
    <span class="g-meta">${items.size} ${items.size === 1 ? "partida" : "partidas"} · ${samples.size} ${samples.size === 1 ? "muestra" : "muestras"}</span>
    ${accepted ? `<span class="g-meta">Aceptada ${esc(new Date(accepted).toLocaleDateString("es-MX", { day: "numeric", month: "short" }))}</span>` : ""}
    ${st("poStatuses", r.poStatus, "OC")}${st("materialStatuses", r.materialStatus, "Material")}
    ${st("techStatuses", r.techStatus, "Técnico")}${st("paymentStatuses", r.paymentStatus, "Pago")}
    <span class="g-prog" title="Avance técnico: ${r.itemsDone} de ${r.total} partidas con la evaluación terminada">${pbarHtml(r.techProgress, "Avance técnico")}</span>
    ${r.dueOn ? `<span class="g-meta ${tone ? "tag t-" + tone : ""}" title="Fecha compromiso más próxima">Compromiso ${esc(r.dueOn.split("-").reverse().join("/"))}</span>` : ""}
    ${r.nextAction ? `<span class="g-next" title="Próxima acción">${esc(r.nextAction)}</span>` : ""}
    ${quoteBtn}`;
}

// --- Dibujo --------------------------------------------------------------------

/** En pantallas angostas solo queda fija la selección: las columnas fijas no dejarían ver las demás. */
const pinned = (f) => Boolean(f.pinned) && window.innerWidth > 760;
const visible = () => ui.columns.map(fieldOf).filter(Boolean);
const width = (f) => ui.widths[f.key] ?? WIDTH_BY_TYPE[f.type] ?? 130;

export function renderMaster() {
  const host = $("masterTable");
  if (!host || !state.catalog) return;
  // No redibujar mientras se edita una celda (se perdería lo escrito); se hace al terminar.
  if (editing && host.contains(document.activeElement)) return void (pendingRender = true);
  pendingRender = false;
  const cols = visible();
  const list = rows();
  const ids = new Set(state.samples.map((s) => s.id));
  for (const id of selected) if (!ids.has(id)) selected.delete(id);

  // Vistas rápidas con su cuenta.
  $("masterQuick").innerHTML = QUICK.map(([k, name, fn]) => {
    const n = state.samples.filter(fn).length;
    if (k === "revisar" && !n) return "";
    return `<button data-quick="${k}" aria-pressed="${ui.quick === k}">${esc(name)} <span class="n">${n}</span></button>`;
  }).join("");
  $("masterGroup").value = ui.groupBy;
  $("masterCount").textContent = `${list.length} ${list.length === 1 ? "servicio" : "servicios"}`;

  const groups = new Map();
  for (const s of list) {
    const k = ui.groupBy === "none" ? "" : groupKey(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const allSel = list.length > 0 && list.every((s) => selected.has(s.id));
  const editable = canWrite();

  const head = `<colgroup><col class="c-sel">${cols.map((f) => `<col data-w="${width(f)}px">`).join("")}</colgroup>
    <thead><tr><th class="sel pin" scope="col"><input type="checkbox" data-sel-all aria-label="Seleccionar todos" ${allSel ? "checked" : ""}></th>${cols
      .map((f) => `<th scope="col" class="${pinned(f) ? "pin" : ""}" data-col="${f.key}" aria-sort="${ui.sort.key === f.key ? (ui.sort.dir > 0 ? "ascending" : "descending") : "none"}">
        <button class="th-btn" data-sort="${f.key}" title="Ordenar por ${esc(f.name)}">${esc(f.name)}${ui.sort.key === f.key ? (ui.sort.dir > 0 ? " ▲" : " ▼") : ""}</button>
        <span class="grip" data-resize="${f.key}" aria-hidden="true"></span></th>`)
      .join("")}</tr>
    <tr class="filters"><th class="sel pin"></th>${cols
      .map((f) => {
        const v = ui.filters[f.key] ?? "";
        const ctl = f.type === "enum" || f.type === "stage"
          ? `<select data-filter="${f.key}" aria-label="Filtrar ${esc(f.name)}"><option value="">Todos</option>${f.type === "enum" ? `<option value="__none" ${v === "__none" ? "selected" : ""}>Sin dato</option>` : ""}${optionsOf(f).map((o) => `<option value="${o.key}" ${o.key === v ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>`
          : `<input data-filter="${f.key}" value="${esc(v)}" placeholder="Filtrar" aria-label="Filtrar ${esc(f.name)}">`;
        return `<th class="${pinned(f) ? "pin" : ""}">${ctl}</th>`;
      })
      .join("")}</tr></thead>`;

  const body = [...groups.entries()].map(([k, items]) => {
    const gid = ui.groupBy + ":" + k;
    const closed = ui.collapsed.includes(gid);
    const gSel = items.every((s) => selected.has(s.id));
    const header = ui.groupBy === "none" ? "" : `<tr class="grp${closed ? " closed" : ""}"><td class="sel pin"><input type="checkbox" data-sel-group="${esc(gid)}" aria-label="Seleccionar ${esc(groupLabel(k))}" ${gSel ? "checked" : ""}></td>
      <td colspan="${cols.length}"><div class="g-row"><button class="g-toggle" data-toggle="${esc(gid)}" aria-expanded="${!closed}"><span class="caret" aria-hidden="true"></span><b>${esc(groupLabel(k))}</b></button>${groupSummary(items, k)}</div></td></tr>`;
    const lines = closed ? "" : items.map((s) => `<tr class="svc${selected.has(s.id) ? " is-sel" : ""}${s.needsReview ? " review" : ""}" data-row="${esc(s.id)}">
        <td class="sel pin"><input type="checkbox" data-sel="${esc(s.id)}" aria-label="Seleccionar servicio" ${selected.has(s.id) ? "checked" : ""}><button class="open-btn" data-open="sample" data-id="${esc(s.id)}" aria-label="Abrir expediente" title="Abrir expediente"><svg aria-hidden="true"><use href="#i-open"/></svg></button></td>
        ${cols.map((f) => {
          const isEd = editing && editing.id === s.id && editing.key === f.key;
          return `<td class="${pinned(f) ? "pin" : ""}${editable ? " ed" : ""}${f.type === "long" ? " long" : ""}" data-cell="${f.key}">${
            isEd ? `<div class="cell-edit">${fieldInput(f, s, "cellInput")}</div>` : fieldCell(f, s)
          }</td>`;
        }).join("")}</tr>`).join("");
    return header + lines;
  }).join("");

  const empty = list.length ? "" : `<tr><td class="empty-row" colspan="${cols.length + 1}">${state.samples.length ? "Ningún servicio coincide con la vista y los filtros." : "Todavía no hay servicios. Agrega una muestra o importa tu Excel de pendientes."}</td></tr>`;
  host.innerHTML = `<table class="mt">${head}<tbody>${body}${empty}</tbody></table>`;
  applySizes(host);
  pinColumns(host, cols);
  renderBulk();
  renderPanel();
  const inp = $("cellInput");
  if (inp) {
    inp.focus();
    if (inp.select && inp.type === "text") inp.select();
  }
}

/** Columnas fijas: la selección y las marcadas como principales quedan a la izquierda al desplazar. */
function pinColumns(host, cols) {
  const lefts = [0];
  let x = 64; // ancho de la columna de selección
  for (const f of cols) {
    lefts.push(pinned(f) ? x : null);
    if (pinned(f)) x += width(f);
  }
  for (const tr of host.querySelectorAll("tr")) {
    [...tr.children].forEach((td, i) => {
      if (td.classList.contains("pin") && lefts[i] !== null && lefts[i] !== undefined) td.style.left = lefts[i] + "px";
    });
  }
}

function renderBulk() {
  const bar = $("masterBulk");
  bar.hidden = !selected.size;
  if (!selected.size) return;
  const editable = canWrite();
  const fields = serviceFields().filter((f) => ["enum", "stage", "day", "text"].includes(f.type) && !["quote", "client", "itemNo", "code", "receipt", "description"].includes(f.key));
  const cur = fieldOf(bar.dataset.field) ?? fieldOf("stage");
  bar.innerHTML = `<b>${selected.size} ${selected.size === 1 ? "seleccionado" : "seleccionados"}</b>
    ${editable ? `<label>Cambiar <select id="bulkField" aria-label="Campo a cambiar">${fields.map((f) => `<option value="${f.key}" ${f.key === cur.key ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
    <label>a ${fieldInput(cur, {}, "bulkValue")}</label>
    <button class="primary" id="bulkApply">Aplicar</button>` : ""}
    <button id="bulkExport">Exportar selección</button>
    <button class="link" id="bulkClear">Quitar selección</button>
    <span class="note" id="bulkMsg" role="status"></span>`;
  $("bulkField")?.addEventListener("change", (e) => { bar.dataset.field = e.target.value; renderBulk(); });
  $("bulkApply")?.addEventListener("click", async () => {
    const f = fieldOf($("bulkField").value);
    const value = readInput(f, $("bulkValue"));
    const body = f.type === "stage" ? { ids: [...selected], fields: {}, stage: value } : { ids: [...selected], fields: { [f.key]: value } };
    const res = await mutate(() => api("/samples/bulk", { method: "POST", body }));
    if (res && $("bulkMsg")) $("bulkMsg").textContent = `Listo: ${res.data.updated} actualizados.`;
  });
  $("bulkExport").onclick = () => exportExcel(state.samples.filter((s) => selected.has(s.id)));
  $("bulkClear").onclick = () => { selected.clear(); renderMaster(); };
}

// --- Columnas y vistas guardadas ---------------------------------------------------------

function renderPanel() {
  const box = $("masterPanel");
  box.hidden = !panel;
  if (panel === "columns") {
    const order = [...ui.columns, ...serviceFields().map((f) => f.key).filter((k) => !ui.columns.includes(k))];
    box.innerHTML = `<div class="row between"><b>Columnas</b><button class="link small" data-cols-reset>Restablecer</button></div>
      <p class="note">Marca las que quieres ver; las flechas cambian el orden. Arrastra el borde de un encabezado para cambiar su ancho.</p>
      <ul class="plain col-list">${order.map((k) => {
        const f = fieldOf(k);
        if (!f) return "";
        const on = ui.columns.includes(k);
        return `<li><label class="check"><input type="checkbox" data-col-toggle="${k}" ${on ? "checked" : ""}> ${esc(f.name)}${pinned(f) ? ' <span class="note">(fija)</span>' : ""}</label>${
          on ? `<span><button class="icon-btn" data-col-move="${k}" data-dir="-1" aria-label="Subir ${esc(f.name)}">↑</button><button class="icon-btn" data-col-move="${k}" data-dir="1" aria-label="Bajar ${esc(f.name)}">↓</button></span>` : ""
        }</li>`;
      }).join("")}</ul>`;
  } else if (panel === "views") {
    const views = load(VIEWS_STORE, []);
    box.innerHTML = `<b>Vistas guardadas</b>
      <p class="note">Guarda la vista rápida, los filtros, el orden, el agrupado y las columnas de ahora. Se guardan en este navegador.</p>
      ${views.length ? `<ul class="plain col-list">${views.map((v, i) => `<li><button class="link" data-view-load="${i}">${esc(v.name)}</button><button class="icon-btn" data-view-del="${i}" aria-label="Borrar vista ${esc(v.name)}">✕</button></li>`).join("")}</ul>` : '<p class="note">Aún no hay vistas guardadas.</p>'}
      <form class="row" id="viewForm"><input id="viewName" maxlength="40" placeholder="Nombre de la vista" aria-label="Nombre de la vista" required><button class="primary" type="submit">Guardar vista</button></form>`;
    $("viewForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("viewName").value.trim();
      if (!name) return;
      const { quick, groupBy, sort, filters, columns } = ui;
      save(VIEWS_STORE, [...load(VIEWS_STORE, []).filter((v) => v.name !== name), { name, quick, groupBy, sort, filters, columns }]);
      renderPanel();
    });
  } else box.innerHTML = "";
}

// --- Exportación -------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");
function exportValue(f, s) {
  const v = s[f.key];
  if (v === null || v === undefined || v === "") return "";
  if (f.type === "date") {
    const d = new Date(v);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  if (f.type === "number") return Number(v);
  return fieldText(f, s);
}

/** Exporta los servicios con todas las columnas (las visibles primero, en su orden). */
export function exportExcel(list = rows()) {
  const order = [...visible(), ...serviceFields().filter((f) => !ui.columns.includes(f.key))];
  const data = [order.map((f) => f.name), ...list.map((s) => order.map((f) => exportValue(f, s)))];
  const widths = order.map((f) => Math.round(width(f) / 7));
  const stamp = new Date().toISOString().slice(0, 10);
  download(writeXlsx([{ name: "Servicios", rows: data, widths }]), `elite-servicios-${stamp}.xlsx`);
}

// --- Edición en celda ----------------------------------------------------------------

async function commitEdit() {
  if (!editing) return;
  const { id, key } = editing;
  const f = fieldOf(key);
  const el = $("cellInput");
  const s = state.samples.find((x) => x.id === id);
  editing = null;
  if (!el || !s) return renderMaster();
  const value = readInput(f, el);
  const before = s[key] ?? (f.type === "number" || f.type === "date" || f.type === "day" ? null : "");
  if (value === before || (value === "" && !before)) return renderMaster();
  if (f.type === "stage") await mutate(() => api(`/samples/${id}/stage-changes`, { method: "POST", body: { stage: value } }));
  else await mutate(() => api(`/samples/${id}`, { method: "PATCH", body: { [key]: value } }));
  renderMaster();
}

// --- Eventos -------------------------------------------------------------------------

export function bindMasterControls() {
  const view = $("view-servicios");
  $("masterGroup").innerHTML = GROUPS.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("");

  view.addEventListener("click", (e) => {
    const t = e.target;
    const q = t.closest("[data-quick]");
    if (q) { ui.quick = q.dataset.quick; persist(); return renderMaster(); }
    const sort = t.closest("[data-sort]");
    if (sort) {
      const k = sort.dataset.sort;
      ui.sort = ui.sort.key === k ? (ui.sort.dir > 0 ? { key: k, dir: -1 } : { key: "", dir: 1 }) : { key: k, dir: 1 };
      persist();
      return renderMaster();
    }
    const tog = t.closest("[data-toggle]");
    if (tog) {
      const id = tog.dataset.toggle;
      ui.collapsed = ui.collapsed.includes(id) ? ui.collapsed.filter((x) => x !== id) : [...ui.collapsed, id];
      persist();
      return renderMaster();
    }
    if (t.closest("#masterCollapse") || t.closest("#masterExpand")) {
      const all = [...new Set(rows().map((s) => ui.groupBy + ":" + groupKey(s)))];
      ui.collapsed = t.closest("#masterCollapse") ? all : [];
      persist();
      return renderMaster();
    }
    if (t.closest("#masterColumns")) { panel = panel === "columns" ? null : "columns"; return renderPanel(); }
    if (t.closest("#masterViews")) { panel = panel === "views" ? null : "views"; return renderPanel(); }
    if (t.closest("#masterExport")) return exportExcel();
    if (t.closest("#masterClear")) { ui.filters = {}; ui.quick = "todos"; persist(); return renderMaster(); }
    if (t.closest("[data-cols-reset]")) { ui.columns = DEFAULT_COLUMNS; ui.widths = {}; persist(); return renderMaster(); }
    const mv = t.closest("[data-col-move]");
    if (mv) {
      const i = ui.columns.indexOf(mv.dataset.colMove);
      const j = i + Number(mv.dataset.dir);
      if (i < 0 || j < 0 || j >= ui.columns.length) return;
      const cols = [...ui.columns];
      [cols[i], cols[j]] = [cols[j], cols[i]];
      ui.columns = cols;
      persist();
      return renderMaster();
    }
    const vl = t.closest("[data-view-load]");
    if (vl) {
      const v = load(VIEWS_STORE, [])[Number(vl.dataset.viewLoad)];
      if (v) Object.assign(ui, { quick: v.quick, groupBy: v.groupBy, sort: v.sort, filters: v.filters, columns: v.columns });
      persist();
      panel = null;
      return renderMaster();
    }
    const vd = t.closest("[data-view-del]");
    if (vd) {
      save(VIEWS_STORE, load(VIEWS_STORE, []).filter((_, i) => i !== Number(vd.dataset.viewDel)));
      return renderPanel();
    }
    const nq = t.closest("[data-new-quote]");
    if (nq) {
      const svc = state.samples.find((x) => x.quote === nq.dataset.newQuote);
      return openSheet("quote", "", { number: nq.dataset.newQuote, client: svc?.client ?? "" });
    }
    // Edición en celda (solo con permiso de escritura).
    const cell = t.closest("td[data-cell]");
    if (cell && canWrite() && fieldOf(cell.dataset.cell)?.type === "computed" && !t.closest("a,button")) return openSheet("sample", cell.parentElement.dataset.row);
    if (cell && canWrite() && !t.closest(".cell-edit") && !t.closest("a,button")) {
      const id = cell.parentElement.dataset.row;
      if (editing && (editing.id !== id || editing.key !== cell.dataset.cell)) commitEdit();
      editing = { id, key: cell.dataset.cell };
      return renderMaster();
    }
    if (cell && !canWrite() && !t.closest("a,button")) openSheet("sample", cell.parentElement.dataset.row);
  });

  view.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "masterGroup") { ui.groupBy = t.value; persist(); return renderMaster(); }
    if (t.dataset.filter !== undefined && t.tagName === "SELECT") { ui.filters = { ...ui.filters, [t.dataset.filter]: t.value }; persist(); return renderMaster(); }
    if (t.dataset.colToggle) {
      const k = t.dataset.colToggle;
      ui.columns = t.checked ? [...ui.columns, k] : ui.columns.filter((c) => c !== k);
      persist();
      return renderMaster();
    }
    if (t.dataset.sel) { t.checked ? selected.add(t.dataset.sel) : selected.delete(t.dataset.sel); return renderMaster(); }
    if (t.dataset.selAll !== undefined) { for (const s of rows()) t.checked ? selected.add(s.id) : selected.delete(s.id); return renderMaster(); }
    if (t.dataset.selGroup) {
      for (const s of rows().filter((s) => ui.groupBy + ":" + groupKey(s) === t.dataset.selGroup)) t.checked ? selected.add(s.id) : selected.delete(s.id);
      return renderMaster();
    }
    if (t.id === "cellInput" && t.tagName === "SELECT") commitEdit();
  });

  let filterTimer;
  view.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.filter === undefined || t.tagName !== "INPUT") return;
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      ui.filters = { ...ui.filters, [t.dataset.filter]: t.value };
      persist();
      const pos = t.selectionStart;
      renderMaster();
      const again = view.querySelector(`input[data-filter="${t.dataset.filter}"]`);
      again?.focus();
      again?.setSelectionRange(pos, pos);
    }, 250);
  });

  view.addEventListener("keydown", (e) => {
    if (e.target.id !== "cellInput") return;
    if (e.key === "Escape") { e.stopPropagation(); editing = null; renderMaster(); }
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") { e.preventDefault(); commitEdit(); }
  });
  view.addEventListener("focusout", (e) => {
    if (e.target.id !== "cellInput") return;
    setTimeout(() => editing && !view.querySelector(".cell-edit")?.contains(document.activeElement) && commitEdit(), 0);
  });

  // Ancho de columnas: arrastrar el borde derecho del encabezado.
  view.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest("[data-resize]");
    if (!grip) return;
    e.preventDefault();
    const key = grip.dataset.resize;
    const f = fieldOf(key);
    const startX = e.clientX, startW = width(f);
    const col = view.querySelectorAll("colgroup col")[ui.columns.indexOf(key) + 1];
    const move = (ev) => {
      ui.widths = { ...ui.widths, [key]: Math.max(60, Math.min(600, startW + ev.clientX - startX)) };
      if (col) col.style.width = ui.widths[key] + "px";
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      persist();
      renderMaster();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  });
}

/** Lleva a la tabla con una vista rápida ya elegida (desde el buscador o el tablero). */
export function showQuick(key) {
  ui.quick = key;
  persist();
}

export const tone = stageTone;
export const masterNeedsRender = () => pendingRender;
