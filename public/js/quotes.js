// Módulo administrativo: cotizaciones, de la elaboración a la compra, y sus muestras.
import { businessDaysBetween } from "/business-days.js";
import { stageInfo } from "./commercial-model.js";
import { $, ago, esc, fmtTs, matchesQuery, openSheet, stageOf, state, turnLabel } from "./core.js";

export const OPEN = ["elaboracion", "enviada", "seguimiento"];
export const AWAITING = ["enviada", "seguimiento"]; // ya está con el cliente y aún no compra

/** Último contacto con el cliente: el cambio de estado más reciente o un seguimiento registrado con el cronómetro. */
export function lastFollowUp(q) {
  const times = [
    ...q.history.map((h) => h.at),
    ...state.activities.filter((a) => a.quoteId === q.id && a.type === "seguimiento").map((a) => a.endedAt || a.startedAt),
  ].filter(Boolean);
  return times.sort().at(-1) ?? q.statusSince;
}

/**
 * Días sin seguimiento si ya pasaron los del recordatorio (15) o si ya llegó la próxima fecha de
 * seguimiento programada; si no, null.
 */
export function followUpDue(q, now = Date.now()) {
  if (!AWAITING.includes(q.status)) return null;
  const last = lastFollowUp(q);
  if (q.nextFollowUpOn && q.nextFollowUpOn <= new Date(now).toISOString().slice(0, 10)) {
    return last ? Math.max(0, Math.floor((now - Date.parse(last)) / 864e5)) : 0;
  }
  if (!last) return null;
  const days = Math.floor((now - Date.parse(last)) / 864e5);
  return days >= (state.settings?.alerts?.cot_sin_respuesta?.days ?? state.catalog.followUpDays) ? days : null;
}

export const quotesDue = () => state.quotes.filter((q) => followUpDue(q) !== null);

/** Etapa comercial cuando dice más que la columna (ej. "En negociación" dentro de "En seguimiento"). */
const stageName = (q) => {
  const st = stageInfo(state.catalog, q.stage);
  return st && st.name !== state.catalog.quoteStatuses.find((s) => s.key === q.status)?.name ? st.name : "";
};

/** Partidas de la cotización en una línea: "Flamabilidad Horizontal ×5, FTIR ×2". */
const itemsText = (q) => (q.items ?? []).map((i) => `${i.test} ×${i.quantity}`).join(", ");

/** Muestras de una cotización. */
export const samplesOf = (q) => state.samples.filter((s) => s.quoteId === q.id);

/**
 * Tiempo administrativo de una cotización: desde que se creó hasta que la primera
 * de sus muestras llegó al consultor (o hasta hoy si aún no llega).
 */
export function adminSpan(q) {
  const received = samplesOf(q)
    .flatMap((s) => s.history.filter((h) => h.stage === "recibido" && h.at).map((h) => h.at))
    .sort()[0];
  return { from: q.createdAt, to: received ?? null };
}

/** Columnas cerradas (compradas, no concretadas): se muestran las más recientes y el resto a pedido. */
const CLOSED_SHOWN = 8;
const showAllIn = new Set();

export function renderQuotes() {
  const list = state.quotes.filter((q) => matchesQuery(q.number, q.client, q.salesRep, q.tests, itemsText(q), q.notes));
  const open = state.quotes.filter((q) => OPEN.includes(q.status));
  $("qOpen").textContent = open.length;
  $("qFollow").textContent = quotesDue().length;
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  $("qWon").textContent = state.quotes.filter((q) => q.status === "comprada" && q.statusSince && new Date(q.statusSince) >= monthStart).length;
  $("qWaiting").textContent = state.quotes.filter(
    (q) => q.status === "comprada" && samplesOf(q).some((s) => ["recibo_muestra", "vobo", "maquinado", "probetas"].includes(s.stage)),
  ).length;

  $("quoteBoard").innerHTML = state.catalog.quoteStatuses
    .map((s) => {
      // Las que piden seguimiento van primero.
      const cards = list
        .filter((q) => q.status === s.key)
        .sort((a, b) => (followUpDue(b) ?? -1) - (followUpDue(a) ?? -1) || String(b.statusSince).localeCompare(String(a.statusSince)));
      const closed = s.key === "comprada" || s.key === "perdida";
      const shown = closed && !showAllIn.has(s.key) ? cards.slice(0, CLOSED_SHOWN) : cards;
      const more = cards.length > shown.length ? `<button class="more" data-qmore="${s.key}">Ver las ${cards.length}</button>` : "";
      return `<section class="col${cards.length ? "" : " is-empty"}" aria-label="${esc(s.name)}">
        <h2><span>${esc(s.name)}</span><span class="n">${cards.length}</span></h2>
        <div class="who">${esc(s.who)}</div>
        ${cards.length ? shown.map(card).join("") : `<div class="empty">Sin cotizaciones</div>`}${more}</section>`;
    })
    .join("");
}

function card(q) {
  const samples = samplesOf(q);
  const span = adminSpan(q);
  const due = followUpDue(q);
  return `<article class="card${due !== null ? " s-warn" : ""}" tabindex="0" data-open="quote" data-id="${esc(q.id)}">
    <div class="top"><span class="code">${esc(q.number || "Sin número")}</span>${
      due !== null ? `<span class="chip warn">Seguimiento: ${due} d</span>` : samples.length ? `<span class="chip done">${samples.length} muestra${samples.length === 1 ? "" : "s"}</span>` : ""
    }</div>
    <div class="t">${esc(q.client || "Cliente sin registrar")}</div>
    ${stageName(q) ? `<div class="c"><span class="tag t-${esc(stageInfo(state.catalog, q.stage)?.tone ?? "idle")}">${esc(stageName(q))}</span></div>` : ""}
    ${q.items?.length ? `<div class="c">${esc(itemsText(q))}</div>` : q.tests ? `<div class="c">${esc(q.tests)}</div>` : ""}
    ${q.status === "comprada" && q.poReceivedAt ? `<div class="c">Orden de compra: ${esc(fmtTs(q.poReceivedAt))}</div>` : ""}
    <div class="since">${OPEN.includes(q.status) ? "En este estado hace " + esc(ago(q.statusSince)) : q.status === "comprada" ? (span.to ? `Probetas al consultor en ${businessDaysBetween(new Date(span.from), new Date(span.to))} d háb.` : "Probetas aún no llegan al consultor") : esc(fmtTs(q.statusSince))}</div>
  </article>`;
}

/** Renglón de una prueba de la cotización: etapa, de quién depende y fechas clave con otro consultor. */
export function testRow(s) {
  const turn = turnLabel(s);
  const extra = !s.testByMe
    ? [s.receivedAt && `probetas entregadas ${fmtTs(s.receivedAt)}`, s.dueOn && `reporte prometido ${fmtTs(s.dueOn)}`].filter(Boolean).join(" · ")
    : "";
  return `<li><button class="link" data-open="sample" data-id="${esc(s.id)}">${esc(s.test || "Prueba sin definir")}</button>
    ${s.code ? ` · ${esc(s.code)}` : ""}${!s.testByMe && s.consultant ? ` · ${esc(s.consultant)}` : ""} · <b>${esc(stageOf(s.stage).name)}</b>${turn ? ` · ${esc(turn.t)}` : ""}
    ${extra ? `<div class="note">${esc(extra)}</div>` : ""}</li>`;
}

export function bindQuoteControls() {
  $("addQuoteBtn").addEventListener("click", () => openSheet("quote"));
  $("quoteBoard").addEventListener("click", (e) => {
    const m = e.target.closest("[data-qmore]");
    if (m) { showAllIn.add(m.dataset.qmore); renderQuotes(); }
  });
}
