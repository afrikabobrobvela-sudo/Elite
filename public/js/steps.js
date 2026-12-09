// Avance del ensayo e informe, paso por paso: cuándo empezó y terminó cada uno, cuánto tardó y el botón
// para registrar el siguiente. Cada paso agrupa varias etapas del tablero (p. ej. "Elaboración del informe"
// = Pendiente de elaboración, Elaborando informe y En corrección); registrar un paso mueve la etapa.
import { businessDaysBetween } from "/business-days.js";
import { activityMs, esc, fmtHours, stageIdx, state } from "./core.js";

const day = (iso) => new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const hour = (iso) => new Date(iso).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
/** "7 dic 09:00 → 10:15", sin repetir el día si es el mismo. */
function range(a, b, open) {
  if (!a) return "–";
  const from = `${day(a)} ${hour(a)}`;
  if (!b) return open ? `${from} → ahora` : from;
  return `${from} → ${day(a) === day(b) ? "" : day(b) + " "}${hour(b)}`;
}

/** start: etapa a la que se pasa al iniciarlo; end: etapa a la que se pasa al terminarlo (si tiene una propia). */
export const STEPS = [
  { key: "recibido", name: "Probetas recibidas", start: "recibido", startLabel: "Registrar recepción", stages: ["recibido"] },
  { key: "acond", name: "Acondicionamiento", start: "acondicionando", end: "acond_terminado", startLabel: "Iniciar acondicionamiento", endLabel: "Terminar acondicionamiento", stages: ["pendiente_acond", "acondicionando", "acond_terminado"], optional: true },
  { key: "ensayo", name: "Ensayo", start: "prueba", end: "evaluacion_terminada", startLabel: "Iniciar ensayo", endLabel: "Terminar ensayo", stages: ["pendiente_ensayo", "prueba", "evaluacion_terminada"], act: "prueba" },
  { key: "informe", name: "Elaboración del informe", start: "reporte", startLabel: "Iniciar informe", stages: ["pendiente_informe", "reporte", "correccion"], act: "reporte" },
  { key: "revision", name: "Revisión del informe", start: "revision", startLabel: "Pasar a revisión", stages: ["revision", "autorizacion"], act: "revision" },
  { key: "terminado", name: "Informe terminado", start: "informe_terminado", startLabel: "Marcar terminado", stages: ["informe_terminado", "pendiente_oc_cierre", "pendiente_pago", "pendiente_admin", "listo_envio"] },
  { key: "enviado", name: "Informe enviado", start: "entregado", startLabel: "Marcar enviado", stages: ["entregado", "cerrado"] },
];

const stepOfStage = (stage) => STEPS.findIndex((s) => s.stages.includes(stage));
export const skipsConditioning = (m) => m.conditioning === "no";

function dur(a, b) {
  if (!a || !b) return "";
  const ms = Date.parse(b) - Date.parse(a);
  return ms < 864e5 ? fmtHours(ms) : `${businessDaysBetween(new Date(a), new Date(b))} d háb.`;
}

/** Inicio y fin de cada paso según el historial de etapas, y en cuál va el servicio. */
export function stepTimes(m) {
  const hist = [...(m.history ?? [])].filter((h) => h.at).sort((a, b) => a.at.localeCompare(b.at));
  const cur = stepOfStage(m.stage);
  return STEPS.map((step, i) => {
    const skipped = step.optional && skipsConditioning(m);
    const mine = hist.filter((h) => step.stages.includes(h.stage));
    const startEv = mine.find((h) => h.stage === step.start) ?? mine[0];
    const startedAt = startEv?.at ?? null;
    // Termina cuando el servicio entra a un paso posterior (la primera vez después de empezar).
    const later = startedAt ? hist.find((h) => h.at >= startedAt && stepOfStage(h.stage) > i) : null;
    const endEv = step.end ? mine.find((h) => h.stage === step.end) : null;
    const status = skipped ? "omitido" : i === cur ? "actual" : cur > i ? "hecho" : "pendiente";
    const endedAt = status === "actual" ? (m.stage === step.end ? endEv?.at ?? null : null) : endEv?.at ?? later?.at ?? null;
    return { step, i, status, startedAt, endedAt };
  });
}

/** El botón del paso actual: iniciarlo, terminarlo o pasar al siguiente. */
export function currentAction(m, rows) {
  const row = rows.find((r) => r.status === "actual");
  if (!row) return null;
  const { step } = row;
  if (stageIdx(m.stage) < stageIdx(step.start)) return { stage: step.start, label: step.startLabel };
  if (step.end && m.stage !== step.end && stageIdx(m.stage) < stageIdx(step.end)) return { stage: step.end, label: step.endLabel };
  const next = rows.find((r) => r.i > row.i && r.status === "pendiente");
  return next ? { stage: next.step.start, label: next.step.startLabel } : null;
}

export function stepsHtml(m, canEdit) {
  const rows = stepTimes(m);
  const action = canEdit ? currentAction(m, rows) : null;
  const logged = (type) => state.activities.filter((a) => a.sampleId === m.id && a.type === type).reduce((t, a) => t + activityMs(a), 0);
  const nowIso = new Date().toISOString();
  const li = (r) => {
    const { step } = r;
    if (r.status === "omitido") {
      return `<li class="step step-skip"><div class="step-head"><span><span class="step-dot" aria-hidden="true"></span>${esc(step.name)}</span>
        ${canEdit ? `<button class="link small" data-cond="si">Sí lleva</button>` : ""}</div><div class="step-meta">No lleva acondicionamiento</div></li>`;
    }
    const took = r.startedAt ? dur(r.startedAt, r.endedAt ?? (r.status === "actual" ? nowIso : null)) : "";
    const ms = step.act ? logged(step.act) : 0;
    const meta = [r.startedAt ? range(r.startedAt, r.endedAt, r.status === "actual") : "", took && (r.status === "actual" ? `${took} hasta ahora` : `tardó ${took}`), ms ? `${fmtHours(ms)} en cronómetro` : ""].filter(Boolean).join(" · ");
    const btn = !canEdit ? "" : r.status === "actual" && action ? `<button class="primary small" data-step-go="${action.stage}">${esc(action.label)}</button>`
      : r.status === "pendiente" && step.start !== action?.stage ? `<button class="small" data-step-go="${step.start}">${esc(step.startLabel)}</button>` : "";
    const skip = canEdit && step.optional && r.status === "pendiente" && !r.startedAt ? `<button class="link small" data-cond="no">No lleva</button>` : "";
    return `<li class="step step-${r.status}"><div class="step-head"><span><span class="step-dot" aria-hidden="true"></span>${esc(step.name)}${r.status === "actual" ? ' <span class="chip progress">Ahora</span>' : ""}</span>
      <span class="step-btn">${skip}${btn}</span></div>${meta ? `<div class="step-meta">${esc(meta)}</div>` : ""}</li>`;
  };
  return `<ol class="steps">${rows.map(li).join("")}</ol>`;
}
