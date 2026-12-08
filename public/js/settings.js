// Configuración del negocio: reglas al mover servicios y ponderación del avance técnico.
import { $, api, canWrite, esc, mutate, state } from "./core.js";

const MODE_NAMES = { off: "Apagada", warn: "Solo avisar", block: "Bloquear" };
const PARTS = [["prep", "Preparación"], ["cond", "Acondicionamiento"], ["test", "Ensayo"]];

export function renderSettings() {
  const host = $("cfgBusiness");
  if (!host || host.contains(document.activeElement)) return; // no borrar lo que se está escribiendo
  const cat = state.catalog;
  const rules = state.settings?.rules ?? {};
  const weights = state.settings?.weights ?? {};
  const dis = canWrite() ? "" : "disabled";
  const def = weights.default ?? cat.defaultWeights;
  const byTest = weights.byTest ?? {};
  const tests = [...new Set([...cat.tests, ...state.samples.map((s) => s.test).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "es"));
  const wInputs = (w, test) => PARTS.map(([k, name]) =>
    `<label class="inline">${name}<input type="number" min="0" max="100" step="1" value="${esc(w[k])}" data-w-part="${k}" data-w-test="${esc(test)}" aria-label="${name}${test ? " de " + esc(test) : ""}" ${dis}></label>`).join("");
  host.innerHTML = `
    <section class="panel imp-step"><h3>Reglas al mover servicios</h3>
      <p class="note">Se revisan al cambiar la etapa (con el botón o arrastrando la tarjeta). "Solo avisar" deja mover y muestra el motivo; "Bloquear" no deja pasar hasta corregir el dato.</p>
      <table class="dtable"><thead><tr><th>Regla</th><th>Cuándo aplica</th><th>Modo</th></tr></thead><tbody>
      ${cat.rules.map((r) => `<tr><td>${esc(r.name)}</td><td class="note">Al llegar a "${esc(cat.stages.find((s) => s.key === r.at)?.name ?? r.at)}" si ${esc(r.message.toLowerCase())}</td>
        <td><select data-rule="${r.key}" aria-label="Modo de ${esc(r.name)}" ${dis}>${cat.ruleModes.map((m) => `<option value="${m}" ${(rules[r.key] ?? cat.defaultRuleMode) === m ? "selected" : ""}>${MODE_NAMES[m]}</option>`).join("")}</select></td></tr>`).join("")}
      </tbody></table>
    </section>
    <section class="panel imp-step"><h3>Ponderación del avance técnico</h3>
      <p class="note">Cuánto pesa cada parte del trabajo técnico en el porcentaje de avance. Se reparte en proporción, así que no tiene que sumar 100.</p>
      <div class="row" data-w-row="">${"<b>General</b>"}${wInputs(def, "")}</div>
      ${Object.entries(byTest).map(([t, w]) => `<div class="row" data-w-row="${esc(t)}"><b>${esc(t)}</b>${wInputs(w, t)}${canWrite() ? `<button class="link small" data-w-del="${esc(t)}">Quitar</button>` : ""}</div>`).join("")}
      ${canWrite() ? `<div class="row"><label class="inline">Ponderación propia para <select id="wNewTest"><option value="">Elige un ensayo</option>${tests.filter((t) => !byTest[t]).map((t) => `<option>${esc(t)}</option>`).join("")}</select></label><button id="wAdd">Agregar</button></div>` : ""}
      <p class="note" id="cfgMsg" role="status"></p>
    </section>`;
}

const save = async (key, value) => {
  document.activeElement?.blur();
  const res = await mutate(() => api(`/settings/${key}`, { method: "PUT", body: value }));
  if (res && $("cfgMsg")) $("cfgMsg").textContent = "Guardado.";
};

function readWeights(row) {
  const w = {};
  for (const el of row.querySelectorAll("[data-w-part]")) w[el.dataset.wPart] = Number(el.value || 0);
  return w;
}

export function bindSettingsControls() {
  const host = $("cfgBusiness");
  host.addEventListener("change", async (e) => {
    if (!canWrite()) return;
    const rule = e.target.dataset?.rule;
    if (rule) return save("rules", { ...(state.settings?.rules ?? {}), [rule]: e.target.value });
    const row = e.target.closest("[data-w-row]");
    if (row && e.target.dataset.wPart) {
      const w = readWeights(row);
      if (w.prep + w.cond + w.test <= 0) return void ($("cfgMsg").textContent = "La ponderación no puede sumar cero.");
      const cur = state.settings?.weights ?? {};
      const test = row.dataset.wRow;
      e.target.blur();
      return save("weights", test ? { ...cur, byTest: { ...(cur.byTest ?? {}), [test]: w } } : { ...cur, default: w });
    }
  });
  host.addEventListener("click", (e) => {
    if (!canWrite()) return;
    const cur = state.settings?.weights ?? {};
    if (e.target.id === "wAdd") {
      const t = $("wNewTest").value;
      if (!t) return;
      save("weights", { ...cur, byTest: { ...(cur.byTest ?? {}), [t]: { ...(cur.default ?? state.catalog.defaultWeights) } } });
    }
    const del = e.target.dataset?.wDel;
    if (del) {
      const byTest = { ...(cur.byTest ?? {}) };
      delete byTest[del];
      save("weights", { ...cur, byTest });
    }
  });
}
