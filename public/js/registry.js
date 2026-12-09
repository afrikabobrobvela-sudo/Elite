// Registros generales: todas las muestras físicas y todos los informes, de todas las cotizaciones.
// Cada renglón abre el expediente de su cotización en la pestaña que corresponde.
import {
  $, api, canWrite, esc, fmtTs, fromLocalInput, matchesQuery, mutate, openSheet, quoteById, registerSheet, state, tagHtml, testDatalist, toLocalInput,
} from "./core.js";
import { myName } from "./activities.js";
import { norm } from "./model.js";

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
    <div class="row between"><p class="note">Registra aquí una muestra que te entregaron para ensayo. También se agregan en el expediente de cada cotización (pestaña "Muestras y probetas").</p>
      ${canWrite() ? '<button class="primary" data-open="quick-sample">Nueva muestra</button>' : ""}</div>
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

// Alta directa de una muestra para ensayo: el ID (M26.XXX), cuándo entregaron las probetas, la cotización y
// quién vende y quién ensaya. Crea la partida en "Recibido por consultor" (sin recibo, VoBo ni maquinado,
// porque las probetas ya están en tus manos) y la muestra física queda registrada con su ID.
const peopleList = () => [...new Set([...state.samples.flatMap((s) => [s.consultant, s.salesRep]), ...state.quotes.map((q) => q.salesRep), myName()].filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, "es"));

registerSheet("quick-sample", () => {
  const nowLocal = toLocalInput(new Date().toISOString());
  const quotes = state.quotes.filter((q) => q.number);
  const body = `
    <form class="grid" id="qsForm">
      <label>ID de la muestra<input id="qs_code" required maxlength="100" placeholder="M26.XXX" autocomplete="off"></label>
      <label>Entrega de probetas (fecha y hora)<input id="qs_received" type="datetime-local" required value="${esc(nowLocal)}"></label>
      <label>Cotización<input id="qs_quote" list="qsQuotes" maxlength="100" placeholder="C26.XXX" autocomplete="off"></label>
      <datalist id="qsQuotes">${quotes.map((q) => `<option value="${esc(q.number)}">${esc(q.client)}</option>`).join("")}</datalist>
      <label>Cliente<input id="qs_client" maxlength="200"></label>
      <label>Consultor comercial<input id="qs_sales" list="qsPeople" maxlength="100"></label>
      <label>Consultor que realiza la prueba<input id="qs_tester" list="qsPeople" maxlength="100" value="${esc(myName())}"></label>
      <datalist id="qsPeople">${peopleList().map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
      <label class="full">Ensayo (opcional)<input id="f_test" list="testList" maxlength="200" placeholder="Elige de la lista o escríbelo"></label>
      ${testDatalist()}
      <p class="note full">Queda en "Recibido por consultor", lista para acondicionar o ensayar. Lo demás (norma, fecha compromiso, piezas) se completa después en su detalle.</p>
      <div class="row full"><button class="primary" type="submit">Registrar muestra</button><span class="note" id="qsMsg" role="status"></span></div>
    </form>`;
  const bind = () => {
    const quoteOf = () => {
      const v = norm($("qs_quote").value);
      return v ? state.quotes.find((q) => norm(q.number) === v) ?? null : null;
    };
    $("qs_quote").addEventListener("change", () => {
      const q = quoteOf();
      if (!q) return;
      if (!$("qs_client").value) $("qs_client").value = q.client ?? "";
      if (!$("qs_sales").value) $("qs_sales").value = q.salesRep ?? "";
    });
    $("qsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = $("qs_code").value.trim();
      if (state.labSamples.some((m) => norm(m.code) === norm(code))) {
        $("qsMsg").textContent = `La muestra ${code} ya está registrada.`;
        return;
      }
      const q = quoteOf();
      const tester = $("qs_tester").value.trim();
      const receivedAt = fromLocalInput($("qs_received").value);
      const me = norm(myName());
      const res = await mutate(() => api("/samples", { method: "POST", body: {
        code, quoteId: q?.id ?? null, quote: q?.number ?? $("qs_quote").value.trim(), client: $("qs_client").value.trim(),
        salesRep: $("qs_sales").value.trim(), consultant: tester, test: $("f_test").value.trim(), receivedAt,
        adminByMe: false, testByMe: !tester || !me || norm(tester) === me, stage: "recibido", at: receivedAt,
      } }));
      if (res) openSheet("sample", res.data.id);
    });
  };
  return { label: "Muestras y recibos", title: "Nueva muestra", body, bind };
});
