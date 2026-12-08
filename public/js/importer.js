// Importación y exportación: lee el Excel de pendientes en el navegador, deja asociar columnas,
// muestra una vista previa corregible y manda a la plataforma solo lo que se confirme.
import { $, api, canWrite, esc, mutate, state } from "./core.js";
import { fieldOf, optionsOf, stageTone } from "./fields.js";
import { buildRow, findHeaderRow, guessTarget, serviceKey, TARGETS } from "./import-parse.js";
import { exportExcel } from "./master.js";
import { colName, download, readWorkbook, writeXlsx } from "./xlsx.js";

let book = null; // { fileName, sheets }
let cfg = null; // { sheet, headerRow, mapping[], fillDown, updateExisting }
let preview = null; // [{ row, include, quoteNumber, client, stage, fields, review[], dup }]
let report = null;
let error = "";

const STATUS_KEYS = ["materialStatus", "receiptStatus", "poStatus", "paymentStatus", "reportStatus"];

function sheet() {
  return book?.sheets[cfg.sheet];
}

function setSheet(i) {
  const s = book.sheets[i];
  const headerRow = findHeaderRow(s.rows);
  cfg = { ...cfg, sheet: i, headerRow, mapping: (s.rows[headerRow] ?? []).map(guessTarget) };
  preview = null;
  report = null;
}

function headers() {
  return (sheet().rows[cfg.headerRow] ?? []).map((h, i) => String(h || "").replace(/\s+/g, " ").trim() || `Columna ${colName(i)}`);
}

/** Interpreta todos los renglones con el mapeo actual y marca duplicados. */
function buildPreview() {
  const hs = headers();
  const rows = sheet().rows.slice(cfg.headerRow + 1);
  const existing = new Map(state.samples.map((s) => [serviceKey(s.quote, s.itemNo, s.code, s.description), s]));
  const seen = new Set();
  let last = { quote: "", client: "" };
  const qi = cfg.mapping.indexOf("quote"), ci = cfg.mapping.indexOf("client");
  preview = rows
    .map((cells, k) => {
      const row = cfg.headerRow + 2 + k; // número de fila como lo ve Excel
      const filled = [...cells];
      const r0 = buildRow(hs, cfg.mapping, cells);
      if (r0.empty) return null;
      // Cotización y cliente vacíos: el renglón pertenece a la cotización de arriba (como en el Excel).
      if (cfg.fillDown) {
        if (qi >= 0 && !String(cells[qi] ?? "").trim()) filled[qi] = last.quote;
        if (ci >= 0 && !String(cells[ci] ?? "").trim() && (qi < 0 || !String(cells[qi] ?? "").trim())) filled[ci] = last.client;
      }
      const r = buildRow(hs, cfg.mapping, filled);
      if (qi >= 0) last = { quote: String(filled[qi] ?? ""), client: ci >= 0 ? String(filled[ci] ?? "") : "" };
      return { row, include: true, ...r };
    })
    .filter(Boolean);
  for (const p of preview) markDup(p, existing, seen);
  report = null;
}

function markDup(p, existing = new Map(state.samples.map((s) => [serviceKey(s.quote, s.itemNo, s.code, s.description), s])), seen = null) {
  const key = serviceKey(p.quoteNumber, p.fields.itemNo, p.fields.code, p.fields.description);
  p.dup = existing.has(key) ? "plataforma" : seen?.has(key) ? "archivo" : "";
  seen?.add(key);
  if (p.dup === "archivo") p.include = false;
}

// --- Dibujo ----------------------------------------------------------------------

export function renderImporter(force = false) {
  const host = $("importer");
  if (!host || !state.catalog) return;
  if (!force && host.contains(document.activeElement) && document.activeElement.matches("input[type=text],input:not([type])")) return;
  const editable = canWrite();
  const parts = [];

  parts.push(`<section class="panel imp-step"><h3>Exportar a Excel</h3>
    <p class="note">Descarga todos los servicios de la plataforma con todas sus columnas. El archivo se puede volver a importar sin duplicar.</p>
    <div class="row"><button id="expAll">Exportar ${state.samples.length} servicios</button></div></section>`);

  if (!editable) {
    parts.push(`<section class="panel imp-step"><h3>Importar desde Excel</h3><p class="note">Importar es solo para quien tiene permiso de edición.</p></section>`);
    host.innerHTML = parts.join("");
    return;
  }

  parts.push(`<section class="panel imp-step"><h3>1. Elegir el archivo</h3>
    <p class="note">El Excel se lee en tu navegador; a la plataforma solo se envían los renglones que confirmes en la vista previa. Si tu archivo está en Google Sheets, descárgalo con Archivo → Descargar → Microsoft Excel (.xlsx).</p>
    <div class="row"><input type="file" id="impFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
    ${book ? `<span class="note">${esc(book.fileName)}</span>` : ""}</div>
    ${error ? `<p class="sheet-error" role="alert">${esc(error)}</p>` : ""}</section>`);

  if (book && cfg) {
    const s = sheet();
    const hs = headers();
    const sample = (i) => s.rows.slice(cfg.headerRow + 1).map((r) => String(r[i] ?? "").trim()).filter(Boolean).slice(0, 2).map((v) => v.replace(/\s+/g, " ").slice(0, 60));
    parts.push(`<section class="panel imp-step"><h3>2. Hoja y columnas</h3>
      <div class="row">
        <label>Hoja <select id="impSheet">${book.sheets.map((x, i) => `<option value="${i}" ${i === cfg.sheet ? "selected" : ""}>${esc(x.name)} (${x.rows.length} filas)</option>`).join("")}</select></label>
        <label>Fila de encabezados <input id="impHeader" type="number" min="1" max="${s.rows.length}" value="${cfg.headerRow + 1}"></label>
      </div>
      <p class="note">Revisa a qué campo va cada columna. Las reconocidas ya están asociadas; las celdas combinadas se rellenan con su valor.</p>
      <div class="tbl-scroll"><table class="map"><thead><tr><th>Columna del Excel</th><th>Ejemplos</th><th>Campo de la plataforma</th></tr></thead><tbody>
      ${hs.map((h, i) => `<tr><td><b>${esc(colName(i))}</b> ${esc(h)}</td><td class="note">${sample(i).map(esc).join("<br>") || "–"}</td>
        <td><select data-map="${i}" aria-label="Campo para ${esc(h)}">${TARGETS.map((t) => `<option value="${t.key}" ${t.key === cfg.mapping[i] ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></td></tr>`).join("")}
      </tbody></table></div>
      <label class="check"><input type="checkbox" id="impFill" ${cfg.fillDown ? "checked" : ""}> Si la cotización o el cliente están vacíos, usar los del renglón de arriba</label>
      <label class="check"><input type="checkbox" id="impUpdate" ${cfg.updateExisting ? "checked" : ""}> Si un servicio ya existe, llenar solo sus campos vacíos (nunca se reemplaza lo que ya tiene)</label>
      <div class="row"><button class="primary" id="impPreview">Ver vista previa</button></div></section>`);
  }

  if (preview) parts.push(previewHtml());
  if (report) parts.push(reportHtml());
  host.innerHTML = parts.join("");
}

function tag(key, value) {
  const f = fieldOf(key);
  const o = optionsOf(f).find((x) => x.key === value);
  return o ? `<span class="tag t-${o.tone}" title="${esc(f.name)}">${esc(o.name)}</span>` : "";
}

function previewHtml() {
  const inc = preview.filter((p) => p.include);
  const review = inc.filter((p) => p.review.length).length;
  const dupP = preview.filter((p) => p.dup === "plataforma").length;
  const dupF = preview.filter((p) => p.dup === "archivo").length;
  const stages = state.catalog.stages;
  const groups = new Map();
  preview.forEach((p, i) => {
    const k = p.quoteNumber || "Sin cotización";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push([p, i]);
  });
  const fix = (i, k, v, label, cls = "") => `<input class="fix ${cls}" data-fix="${i}:${k}" value="${esc(v ?? "")}" aria-label="${esc(label)}">`;
  return `<section class="panel imp-step"><h3>3. Vista previa</h3>
    <div class="kpis four">
      <div class="kpi"><b>${inc.length}</b><span>Se importarán</span></div>
      <div class="kpi"><b>${groups.size}</b><span>Cotizaciones</span></div>
      <div class="kpi warn"><b>${review}</b><span>Por revisar</span></div>
      <div class="kpi"><b>${dupP + dupF}</b><span>Ya existen o repetidos</span></div>
    </div>
    <p class="note">Puedes corregir la cotización, el cliente, la partida, el ID y la etapa antes de importar. Lo que no se pudo interpretar queda en Notas y el servicio se marca "Por revisar" (aparece en esa vista rápida del Control maestro). La etapa se deduce solo de hechos: informe enviado → Entregado; con número de informe → Elaborando reporte; con ID de muestra → Recibido por consultor.${
      dupP ? ` ${dupP} ya ${dupP === 1 ? "existe" : "existen"} en la plataforma: ${cfg.updateExisting ? "solo se llenarán sus campos vacíos" : "se omitirán"}.` : ""}</p>
    <div class="tbl-scroll"><table class="prev">
      <thead><tr><th><span class="sr">Importar</span></th><th>Fila</th><th>Cotización</th><th>Cliente</th><th>Partida</th><th>Cant.</th><th>Descripción</th><th>ID</th><th>Informe</th><th>Etapa</th><th>Estados</th><th>Revisar</th></tr></thead>
      <tbody>${[...groups.entries()].map(([k, list]) => `<tr class="grp"><td colspan="12"><b>${esc(k)}</b> <span class="note">${list.length} ${list.length === 1 ? "renglón" : "renglones"}</span></td></tr>${list.map(([p, i]) => `
        <tr class="${p.include ? "" : "off"}${p.review.length ? " review" : ""}">
          <td><input type="checkbox" data-inc="${i}" ${p.include ? "checked" : ""} aria-label="Importar fila ${p.row}"></td>
          <td class="num">${p.row}</td>
          <td>${fix(i, "quoteNumber", p.quoteNumber, "Cotización", "s")}</td>
          <td>${fix(i, "client", p.client, "Cliente")}</td>
          <td>${fix(i, "itemNo", p.fields.itemNo, "Partida", "xs")}</td>
          <td class="num">${p.fields.quantity ?? ""}</td>
          <td class="desc">${esc(String(p.fields.description ?? "").slice(0, 140))}</td>
          <td>${fix(i, "code", p.fields.code, "ID de muestra", "s")}</td>
          <td>${esc(p.fields.reportNo ?? "")}</td>
          <td><select data-stage="${i}" aria-label="Etapa"><option value="">Primera etapa</option>${stages.map((s) => `<option value="${s.key}" ${s.key === p.stage ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></td>
          <td class="tags">${STATUS_KEYS.map((k) => tag(k, p.fields[k])).join("")}${p.fields.dueOn ? `<span class="tag t-idle">Compromiso ${esc(p.fields.dueOn)}</span>` : ""}</td>
          <td class="why">${p.dup === "plataforma" ? '<span class="tag t-review">Ya existe</span>' : p.dup === "archivo" ? '<span class="tag t-blocked">Repetido en el archivo</span>' : ""}${p.review.map((r) => `<div>${esc(r)}</div>`).join("")}</td>
        </tr>`).join("")}`).join("")}</tbody></table></div>
    <div class="row"><button class="primary" id="impGo" ${inc.length ? "" : "disabled"}>Importar ${inc.length} ${inc.length === 1 ? "servicio" : "servicios"}</button><span class="note" id="impMsg" role="status"></span></div>
  </section>`;
}

function reportHtml() {
  const r = report;
  return `<section class="panel imp-step" id="impReport"><h3>Reporte de importación</h3>
    <div class="kpis four">
      <div class="kpi"><b>${r.created}</b><span>Creados</span></div>
      <div class="kpi"><b>${r.updated}</b><span>Completados (campos vacíos)</span></div>
      <div class="kpi"><b>${r.skipped + r.omitted}</b><span>Omitidos</span></div>
      <div class="kpi warn"><b>${r.review}</b><span>Por revisar</span></div>
    </div>
    <p class="note">Cada servicio importado guarda de qué archivo, hoja y fila vino. Los marcados "Por revisar" están en esa vista rápida del Control maestro.</p>
    <div class="row"><button id="impReportXlsx">Descargar reporte</button><button class="primary" data-nav-go="servicios">Ir al Control maestro</button></div></section>`;
}

// --- Eventos -----------------------------------------------------------------------

async function readFile(file) {
  error = "";
  try {
    const sheets = readWorkbook(await file.arrayBuffer());
    if (!sheets.length) throw new Error("El archivo no tiene hojas.");
    book = { fileName: file.name, sheets };
    cfg = { sheet: 0, fillDown: true, updateExisting: false };
    // La hoja con más encabezados reconocidos es la de pendientes.
    const score = (s) => (s.rows[findHeaderRow(s.rows)] ?? []).filter(guessTarget).length;
    setSheet(sheets.reduce((best, s, i) => (score(s) > score(sheets[best]) ? i : best), 0));
  } catch (e) {
    book = null;
    cfg = null;
    error = "No pude leer el archivo: " + (e.message || "formato no reconocido") + ". Debe ser .xlsx.";
  }
  renderImporter(true);
}

async function runImport() {
  const inc = preview.filter((p) => p.include);
  const rows = inc.map((p) => {
    const fields = { ...p.fields };
    for (const k of Object.keys(fields)) if (fields[k] === "" || fields[k] === undefined) delete fields[k];
    if (p.review.length) fields.needsReview = true;
    return { row: p.row, quoteNumber: p.quoteNumber.slice(0, 40), client: p.client.slice(0, 200), stage: p.stage || undefined, fields };
  });
  const totals = { id: "", created: 0, updated: 0, skipped: 0, review: 0, rows: [] };
  $("impGo").disabled = true;
  for (let i = 0; i < rows.length; i += 500) {
    $("impMsg").textContent = `Importando ${Math.min(i + 500, rows.length)} de ${rows.length}…`;
    const res = await mutate(() =>
      api("/imports", { method: "POST", body: { fileName: book.fileName.slice(0, 200), sheet: sheet().name.slice(0, 100), updateExisting: cfg.updateExisting, rows: rows.slice(i, i + 500) } }),
    );
    if (!res) return void ($("impMsg") && ($("impMsg").textContent = "La importación se detuvo; lo importado hasta aquí se conserva."));
    for (const k of ["created", "updated", "skipped", "review"]) totals[k] += res.data[k];
    totals.rows.push(...res.data.rows);
  }
  report = { ...totals, omitted: preview.length - inc.length, input: inc };
  preview = null;
  renderImporter(true);
  $("impReport")?.scrollIntoView({ block: "start" });
}

function downloadReport() {
  const byRow = new Map(report.rows.map((r) => [r.row, r.action]));
  const data = [["Fila", "Cotización", "Cliente", "Partida", "ID", "Resultado", "Por revisar"]];
  for (const p of report.input) data.push([p.row, p.quoteNumber, p.client, p.fields.itemNo ?? "", p.fields.code ?? "", byRow.get(p.row) ?? "", p.review.join("; ")]);
  download(writeXlsx([{ name: "Importación", rows: data, widths: [6, 12, 30, 8, 16, 14, 50] }]), `elite-reporte-importacion-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function bindImporterControls() {
  const host = $("importer");
  host.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "impFile" && t.files?.[0]) return readFile(t.files[0]);
    if (t.id === "impSheet") { setSheet(Number(t.value)); return renderImporter(true); }
    if (t.id === "impHeader") {
      cfg.headerRow = Math.max(0, Math.min(sheet().rows.length - 1, Number(t.value) - 1));
      cfg.mapping = (sheet().rows[cfg.headerRow] ?? []).map(guessTarget);
      preview = null;
      return renderImporter(true);
    }
    if (t.dataset.map !== undefined) { cfg.mapping[Number(t.dataset.map)] = t.value; preview = null; return renderImporter(true); }
    if (t.id === "impFill") { cfg.fillDown = t.checked; if (preview) buildPreview(); return renderImporter(true); }
    if (t.id === "impUpdate") { cfg.updateExisting = t.checked; return renderImporter(true); }
    if (t.dataset.inc !== undefined) { preview[Number(t.dataset.inc)].include = t.checked; return renderImporter(true); }
    if (t.dataset.stage !== undefined) { preview[Number(t.dataset.stage)].stage = t.value || null; return; }
    if (t.dataset.fix) {
      const [i, k] = t.dataset.fix.split(":");
      const p = preview[Number(i)];
      if (k === "quoteNumber" || k === "client") p[k] = t.value.trim();
      else p.fields[k] = t.value.trim();
      if (k === "quoteNumber") p.review = p.review.filter((r) => r !== "Sin número de cotización" || !p.quoteNumber);
      markDup(p);
      return renderImporter(true);
    }
  });
  host.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("#impPreview")) { buildPreview(); return renderImporter(true); }
    if (t.closest("#impGo")) return runImport();
    if (t.closest("#impReportXlsx")) return downloadReport();
    if (t.closest("#expAll")) return exportExcel(state.samples);
  });
}

export { stageTone };
