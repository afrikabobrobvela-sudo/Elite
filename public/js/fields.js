// Campos de un servicio (catálogo SERVICE_FIELDS): cómo se muestran, cómo se editan y cómo se leen.
// Lo usan la tabla del Control maestro, el detalle de la muestra y el importador.
import { dueStatus } from "/business-days.js";
import { esc, fmtTs, fromLocalInput, isDone, pbarHtml, progressOf, stageOf, state, toLocalInput } from "./core.js";

export const serviceFields = () => state.catalog.serviceFields;
export const fieldOf = (key) => state.catalog.serviceFields.find((f) => f.key === key);

/** Opciones {key,name,tone} de un campo de lista. */
export const optionsOf = (f) =>
  f.type === "stage" ? state.catalog.stages.map((s) => ({ ...s, tone: stageTone(s.key) }))
  : f.key === "techStatus" ? state.catalog.techStatuses
  : f.key === "docStatus" ? state.catalog.docStatuses
  : state.catalog[f.options] ?? [];

/**
 * Tono (color de estado) de cada etapa: gris sin iniciar, azul en proceso, morado revisión,
 * verde terminado. Amarillo, naranja y rojo los ponen el vencimiento y los bloqueos.
 */
export function stageTone(key) {
  const st = stageOf(key);
  if (!st) return "idle";
  if (st.done) return "done";
  if (st.column === 5 && (st.owner === "cliente" || st.owner === "administracion")) return "blocked"; // detenido por pago u OC
  if (st.owner === "cliente" || key === "acondicionando") return "pending";
  if (key === "revision" || key === "autorizacion") return "review";
  if (key === "material_recibido" || key === "recibo_muestra") return "idle";
  return "progress";
}

/** Valor de un campo calculado: estado técnico o documental (clave) o avance (0 a 100, o null). */
export function computedValue(f, s) {
  const p = progressOf(s);
  if (f.key === "techStatus") return p.techStatus;
  if (f.key === "docStatus") return p.docStatus;
  if (f.key === "techProgress") return p.tech;
  if (f.key === "docProgress") return p.doc;
  if (f.key === "adminProgress") return p.admin;
  return null;
}
const valueOf = (f, s) => (f.type === "computed" ? computedValue(f, s) : s[f.key]);
const isStatusField = (f) => f.key === "techStatus" || f.key === "docStatus";

/** Valor como texto legible (para la tabla, la búsqueda y la exportación). */
export function fieldText(f, s) {
  const v = valueOf(f, s);
  if (v === null || v === undefined || v === "") return "";
  if (f.type === "computed") return isStatusField(f) ? optionsOf(f).find((o) => o.key === v)?.name ?? v : `${v} %`;
  if (f.type === "stage") return stageOf(v)?.name ?? v;
  if (f.type === "enum") return optionsOf(f).find((o) => o.key === v)?.name ?? v;
  if (f.type === "date") return fmtTs(v, "");
  if (f.type === "day") return fmtTs(v, "");
  if (f.type === "number") return String(v);
  return String(v);
}

/** Celda de la tabla: etiqueta de color para estados, texto para lo demás. */
export function fieldCell(f, s) {
  if (f.type === "computed" && !isStatusField(f)) return pbarHtml(computedValue(f, s), f.name);
  if (f.type === "computed") {
    const v = computedValue(f, s);
    return `<span class="tag t-${optionsOf(f).find((o) => o.key === v)?.tone ?? "idle"}">${esc(fieldText(f, s))}</span>`;
  }
  const text = fieldText(f, s);
  if (!text) return '<span class="nil">–</span>';
  if (f.type === "enum" || f.type === "stage") {
    const tone = f.type === "stage" ? stageTone(s.stage) : optionsOf(f).find((o) => o.key === s[f.key])?.tone ?? "idle";
    return `<span class="tag t-${tone}">${esc(text)}</span>`;
  }
  if (f.key === "dueOn" && !isDone(s)) {
    const st = dueStatus(s);
    const tone = st.c === "late" ? "late" : st.c === "warn" ? "pending" : "";
    return tone ? `<span class="tag t-${tone}" title="${esc(st.t)}">${esc(text)}</span>` : esc(text);
  }
  if (f.type === "long") return `<span class="clamp">${esc(text)}</span>`;
  return esc(text);
}

/** Control de edición de un campo. */
export function fieldInput(f, s, id = "f_" + f.key, dis = "") {
  const v = s[f.key];
  const attrs = `id="${id}" aria-label="${esc(f.name)}" ${dis}`;
  if (f.type === "enum" || f.type === "stage") {
    const blank = f.type === "enum" ? '<option value="">Sin dato</option>' : "";
    return `<select ${attrs}>${blank}${optionsOf(f).map((o) => `<option value="${o.key}" ${o.key === v ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>`;
  }
  if (f.type === "long") return `<textarea ${attrs} rows="3" maxlength="4000">${esc(v ?? "")}</textarea>`;
  if (f.type === "date") return `<input ${attrs} type="datetime-local" value="${toLocalInput(v)}">`;
  if (f.type === "day") return `<input ${attrs} type="date" value="${esc(v ?? "")}">`;
  if (f.type === "number") return `<input ${attrs} type="number" min="0" step="any" value="${esc(v ?? "")}">`;
  return `<input ${attrs} type="text" value="${esc(v ?? "")}">`;
}

/** Lee el control y devuelve el valor para la API. */
export function readInput(f, el) {
  const raw = el.value;
  if (f.type === "date") return fromLocalInput(raw);
  if (f.type === "day") return raw || null;
  if (f.type === "number") return raw === "" ? null : Number(raw);
  return f.type === "enum" ? raw : raw.trim();
}

/** Valor ordenable: fechas y números como tales, el resto como texto. */
export function sortValue(f, s) {
  const v = valueOf(f, s);
  if (v === null || v === undefined || v === "") return null;
  if (f.type === "computed") return isStatusField(f) ? optionsOf(f).findIndex((o) => o.key === v) : Number(v);
  if (f.type === "number") return Number(v);
  if (f.type === "stage") return state.catalog.stages.findIndex((x) => x.key === v);
  if (f.type === "enum") return optionsOf(f).findIndex((o) => o.key === v);
  if (f.type === "date" || f.type === "day") return String(v);
  return fieldText(f, s).toLowerCase();
}
