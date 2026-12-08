// Registros generales: todas las muestras físicas y todos los informes, de todas las cotizaciones.
// Cada renglón abre el expediente de su cotización en la pestaña que corresponde.
import { $, esc, fmtTs, matchesQuery, quoteById, state, tagHtml } from "./core.js";

const quoteOfRec = (r) => quoteById(r.quoteId) ?? quoteById(state.samples.find((s) => r.serviceIds.includes(s.id))?.quoteId);
const openAttrs = (r, tab) => {
  const q = quoteOfRec(r);
  if (q) return `tabindex="0" data-open="quote" data-id="${esc(q.id)}" data-tab="${tab}"`;
  return r.serviceIds[0] ? `tabindex="0" data-open="sample" data-id="${esc(r.serviceIds[0])}"` : "";
};
const kpi = (n, label, cls = "") => `<div class="kpi ${cls}"><b>${n}</b><span>${esc(label)}</span></div>`;

export function renderRegistry(view) {
  if (view === "recibos") return samples();
  return reports();
}

function samples() {
  const all = state.labSamples;
  const list = all.filter((m) => {
    const q = quoteOfRec(m);
    return matchesQuery(m.code, m.receipt, m.partNumber, m.material, m.location, m.description, q?.number, q?.client, m.client);
  });
  const rows = list.map((m) => {
    const q = quoteOfRec(m);
    return `<tr class="click" ${openAttrs(m, "muestras")}>
      <td><b>${esc(m.code || "Sin ID")}</b></td><td>${esc(m.receipt || "–")}</td><td>${esc(q?.number || m.quote || "–")}</td>
      <td>${esc(q?.client || m.client || "–")}</td><td>${esc([m.partNumber, m.material].filter(Boolean).join(" · ") || "–")}</td>
      <td class="num">${m.serviceIds.length}</td><td>${tagHtml("prepStatuses", m.prepStatus, "–")}</td>
      <td>${esc(m.location || "–")}</td><td>${tagHtml("dispositions", m.disposition, "–")}</td></tr>`;
  }).join("");
  $("regRecibos").innerHTML = `
    <div class="kpis four">${kpi(all.length, "Muestras registradas")}${kpi(all.filter((m) => m.serviceIds.length > 1).length, "Usadas en varias partidas")}
      ${kpi(all.filter((m) => !m.location && !m.disposedAt).length, "Sin ubicación física", "warn")}${kpi(all.filter((m) => m.disposedAt).length, "Devueltas o desechadas")}</div>
    <p class="note">Las muestras se agregan y editan en el expediente de cada cotización (pestaña "Muestras y probetas"). Las que tenían un ID en la tabla se registraron solas.</p>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>ID</th><th>Recibo</th><th>Cotización</th><th>Cliente</th><th>Parte y material</th><th>Partidas</th><th>Preparación</th><th>Ubicación</th><th>Disposición</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="9" class="empty-row">Sin muestras registradas.</td></tr>'}</tbody></table></div>`;
}

function reports() {
  const all = state.reports;
  const list = all.filter((r) => {
    const q = quoteOfRec(r);
    return matchesQuery(r.number, r.author, r.reviewer, q?.number, q?.client);
  });
  const sent = (r) => r.status === "enviado";
  const rows = list
    .sort((a, b) => Number(sent(a)) - Number(sent(b)) || String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))
    .map((r) => {
      const q = quoteOfRec(r);
      return `<tr class="click" ${openAttrs(r, "informes")}>
        <td><b>${esc(r.number || "Sin número")}</b></td><td>${esc(q?.number || "–")}</td><td>${esc(q?.client || "–")}</td>
        <td>${esc(state.catalog.reportKinds.find((k) => k.key === r.kind)?.name ?? r.kind)}</td><td>${tagHtml("reportStatuses", r.status, "–")}</td>
        <td class="num">${r.serviceIds.length}</td><td>${esc(r.author || "–")}</td><td>${esc(r.sentAt ? fmtTs(r.sentAt) : "–")}</td></tr>`;
    }).join("");
  $("regInformes").innerHTML = `
    <div class="kpis four">${kpi(all.filter((r) => !sent(r)).length, "En proceso")}${kpi(all.filter((r) => r.status === "revision" || r.status === "autorizacion").length, "En revisión o autorización", "warn")}
      ${kpi(all.filter((r) => r.status === "correccion").length, "En corrección", "late")}${kpi(all.filter(sent).length, "Enviados")}</div>
    <p class="note">Un informe puede cubrir varias partidas y muestras. Se agregan y editan en el expediente de cada cotización (pestaña "Informes").</p>
    <div class="tbl-scroll"><table class="dtable"><thead><tr><th>Informe</th><th>Cotización</th><th>Cliente</th><th>Tipo</th><th>Estado</th><th>Partidas</th><th>Elaboró</th><th>Enviado</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="8" class="empty-row">Sin informes registrados.</td></tr>'}</tbody></table></div>`;
}
