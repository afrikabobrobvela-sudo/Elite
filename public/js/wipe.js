// Configuración › Empezar desde cero: borra todos los registros (no los catálogos ni la configuración).
// Antes de borrar muestra cuántos hay de cada cosa y pide escribir BORRAR. La hora del borrado es el
// punto de restauración de Cloudflare D1 (Time Travel, 30 días).
import { $, api, canWrite, esc, fmtTs, mutate, state } from "./core.js";

const NAMES = {
  quotes: "Cotizaciones", samples: "Servicios y partidas", lab_samples: "Muestras y recibos", reports: "Informes",
  clients: "Clientes", contacts: "Contactos", purchase_orders: "Órdenes de compra", billing: "Facturación",
  activities: "Bloques del registro de tiempo", tasks: "Tareas", schedule: "Actividades del calendario",
  documents: "Documentos del expediente", comments: "Comentarios", change_log: "Historial de cambios",
  imports: "Importaciones de Excel",
};

// Sin milésimas: wrangler acepta la hora RFC3339 y así queda un segundo antes del borrado.
const command = (at) => `npx wrangler d1 time-travel restore elite --timestamp=${at.replace(/\.\d+Z$/, "Z")}`;

let counts = null;

export function renderWipe(force = false) {
  const host = $("cfgWipe");
  if (!host || (!force && host.contains(document.activeElement))) return; // no borrar lo que se está escribiendo
  if (!canWrite() || state.demo) return void (host.innerHTML = "");
  const last = state.settings?.last_wipe;
  const lastHtml = last?.at ? `<p class="note">Último borrado: ${esc(fmtTs(Date.parse(last.at)))} (${last.deleted} registros). Para regresar la base a como estaba justo antes, en la carpeta de Elite: <code>${esc(command(last.at))}</code> (hasta 30 días después).</p>` : "";
  const list = counts ? `<ul class="wipe-list">${Object.entries(NAMES).map(([k, n]) => `<li>${n}: <b>${counts[k] ?? 0}</b></li>`).join("")}</ul>` : "";
  host.innerHTML = `
    <section class="panel imp-step"><h3>Empezar desde cero</h3>
      <p class="note">Borra todos los registros: cotizaciones, servicios, muestras, informes, clientes, órdenes de compra, registro de tiempo, tareas, calendario, avisos e historial. Se quedan el catálogo de ensayos y servicios, las normas, los equipos, la configuración y las contraseñas.</p>
      ${lastHtml}
      ${counts ? `${list}
        <p class="note">Se puede deshacer durante 30 días regresando la base de datos a la hora del borrado (Cloudflare D1 Time Travel).</p>
        <div class="row"><label class="inline">Escribe BORRAR para confirmar <input id="wipeConfirm" autocomplete="off" spellcheck="false"></label>
        <button class="danger" id="wipeGo" disabled>Borrar todos los registros</button><button class="link" id="wipeCancel">Cancelar</button></div>`
      : `<div class="row"><button class="danger" id="wipeAsk">Borrar todos los registros…</button></div>`}
      <p class="note" id="wipeMsg" role="status"></p>
    </section>`;
}

export function bindWipe() {
  const host = $("cfgWipe");
  if (!host) return;
  host.addEventListener("input", (e) => {
    if (e.target.id === "wipeConfirm") $("wipeGo").disabled = e.target.value.trim() !== "BORRAR";
  });
  host.addEventListener("click", async (e) => {
    if (!canWrite()) return;
    if (e.target.id === "wipeAsk") {
      try { counts = (await api("/records-count")).data; } catch { return void ($("wipeMsg").textContent = "No se pudo revisar la base. Inténtalo de nuevo."); }
      renderWipe(true);
      $("wipeConfirm")?.focus();
    } else if (e.target.id === "wipeCancel") {
      counts = null;
      renderWipe(true);
    } else if (e.target.id === "wipeGo") {
      if ($("wipeConfirm").value.trim() !== "BORRAR") return;
      e.target.disabled = true;
      const res = await mutate(() => api("/records-wipe", { method: "POST", body: { confirm: "BORRAR" } }));
      counts = null;
      renderWipe(true);
      if (res?.data?.restoreAt) $("wipeMsg").textContent = `Listo: se borraron ${res.data.total} registros. Ya puedes empezar a capturar.`;
    }
  });
}
