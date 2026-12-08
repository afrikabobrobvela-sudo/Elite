// Arranque: sesión, pestañas y sincronización en vivo.
import { renderActivityBar } from "./js/activities.js";
import { $, api, closeSheet, esc, drawSheet, openSheet, setLocalApi, setRefresher, setUnauthorizedHandler, state } from "./js/core.js";
import { fieldText, serviceFields } from "./js/fields.js";
import { bindImporterControls, renderImporter } from "./js/importer.js";
import { bindMasterControls, renderMaster } from "./js/master.js";
import { demoApi, setDemoRole, startDemo, stopDemo } from "./js/demo.js";
import { bindProductivityControls, renderProductivity } from "./js/productivity.js";
import { bindQuoteControls, quotesDue, renderQuotes } from "./js/quotes.js";
import "./js/expediente.js";
import { bindSettingsControls, renderSettings } from "./js/settings.js";
import { bindWipe, renderWipe } from "./js/wipe.js";
import { renderRegistry } from "./js/registry.js";
import { renderCommercial } from "./js/commercial.js";
import { applyCalendar, renderPlanning } from "./js/planning.js";
import { renderAnalytics } from "./js/analytics.js";
import { bindSampleControls, renderSamples } from "./js/samples.js";

const POLL_MS = 10_000;
const VIEWS = ["servicios", "muestras", "cotizaciones", "recibos", "informes", "productividad", "importar", "config", "clientes", "comercial", "ordenes", "indicadores", "actividades", "notificaciones", "calendario", "equipos", "catservicios", "catnormas", "inicio", "operativos"];
const TITLES = {
  servicios: "Control maestro de servicios",
  muestras: "Tablero Kanban",
  cotizaciones: "Cotizaciones",
  productividad: "Mi productividad",
  importar: "Importación y exportación",
  config: "Configuración",
  recibos: "Muestras y recibos",
  informes: "Informes de resultados",
  clientes: "Clientes",
  comercial: "Seguimiento comercial",
  ordenes: "Órdenes de compra",
  indicadores: "Indicadores comerciales",
  actividades: "Mis actividades",
  notificaciones: "Notificaciones",
  calendario: "Calendario de ensayos",
  equipos: "Equipos de laboratorio",
  catservicios: "Catálogo de servicios",
  catnormas: "Catálogo de normas",
  inicio: "Inicio",
  operativos: "Indicadores operativos",
};
state.view = "inicio";

// --- Apariencia: tema, densidad y menú contraído (se recuerdan en este navegador). ---
const pref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem("elite." + k) ?? "";
    v ? localStorage.setItem("elite." + k, v) : localStorage.removeItem("elite." + k);
  } catch { /* sin almacenamiento */ }
  return v ?? "";
};
function applyLook() {
  const root = document.documentElement;
  const theme = pref("theme"), density = pref("density");
  theme ? (root.dataset.theme = theme) : delete root.dataset.theme;
  density ? (root.dataset.density = density) : delete root.dataset.density;
  root.classList.toggle("side-min", pref("side") === "min");
  $("cfgTheme").value = theme;
  $("cfgDensity").value = density;
  $("themeBtn").title = "Tema: " + ({ light: "claro", dark: "oscuro" }[theme] ?? "automático") + " (clic para cambiar)";
  $("sideToggle").setAttribute("aria-expanded", String(pref("side") !== "min"));
}
applyLook();
let pollTimer = null;

/** Recordatorio: cotizaciones con el cliente que llevan 15+ días sin seguimiento. */
function renderReminder() {
  const due = state.role === "editor" ? quotesDue() : [];
  const box = $("remind");
  box.hidden = !due.length;
  if (!due.length) return void (box.innerHTML = "");
  const names = due.slice(0, 4).map((q) => q.number || q.client || "sin número").join(", ") + (due.length > 4 ? "…" : "");
  const n = state.settings?.alerts?.cot_sin_respuesta?.days ?? state.catalog.followUpDays;
  box.innerHTML = `<span><b>${due.length === 1 ? "1 cotización pide" : `${due.length} cotizaciones piden`} seguimiento (${n} días o más sin contacto, o su fecha programada ya llegó)</b><span class="names">: ${esc(names)}</span></span>
    <button id="remindBtn">Ver seguimiento comercial</button>`;
  $("remindBtn").onclick = () => selectView("comercial");
}

function render() {
  if (!state.catalog) return;
  applyCalendar();
  renderReminder();
  renderActivityBar();
  for (const v of VIEWS) $("view-" + v).hidden = state.view !== v;
  for (const b of document.querySelectorAll("[data-nav]")) {
    const on = b.dataset.nav === state.view && (!b.dataset.anchor || state.anchor === b.dataset.anchor);
    on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  }
  $("viewTitle").textContent = TITLES[state.view];
  if (state.view === "servicios") renderMaster();
  if (state.view === "importar") renderImporter();
  if (state.view === "muestras") renderSamples();
  if (state.view === "cotizaciones") renderQuotes();
  if (state.view === "productividad") renderProductivity();
  if (state.view === "config") { renderSettings(); renderWipe(); }
  if (state.view === "recibos" || state.view === "informes") renderRegistry(state.view);
  renderCommercial(state.view);
  renderPlanning(state.view);
  renderAnalytics(state.view);
}

function setLive(s) {
  const l = $("live");
  l.classList.toggle("on", s === "on");
  l.classList.toggle("off", s === "off");
  $("liveTxt").textContent = state.demo ? "Demo" : s === "on" ? "En vivo" : s === "off" ? "Sin conexión" : "Conectando…";
}

async function refresh() {
  try {
    const res = await api("/board", { headers: state.etag ? { "If-None-Match": state.etag } : {} });
    setLive("on");
    if (res.status === 304) return;
    state.etag = res.headers.get("ETag");
    Object.assign(state, res.data);
    render();
    drawSheet();
  } catch (e) {
    if (e.status !== 401) setLive("off");
  }
}
setRefresher(refresh);

function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => !document.hidden && refresh(), POLL_MS);
}

function showLogin() {
  state.role = null;
  clearInterval(pollTimer);
  closeSheet();
  $("boardView").hidden = true;
  $("loginView").hidden = false;
  $("password").focus();
}
setUnauthorizedHandler(showLogin);

function applyRole(role) {
  state.role = role;
  for (const el of document.querySelectorAll("[data-editor]")) el.hidden = role !== "editor";
  for (const b of document.querySelectorAll("[data-demorole]")) b.setAttribute("aria-pressed", String(b.dataset.demorole === role));
}

async function showBoard(role) {
  $("loginView").hidden = true;
  $("boardView").hidden = false;
  $("demoBar").hidden = !state.demo;
  applyRole(role);
  if (!state.catalog) state.catalog = (await api("/catalog")).data;
  const fromHash = location.hash.slice(1);
  if (VIEWS.includes(fromHash)) state.view = fromHash;
  state.etag = null;
  await refresh();
  startPolling();
}

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("loginError").textContent = "";
  try {
    const res = await api("/session", { method: "POST", body: { password: $("password").value } });
    $("password").value = "";
    await showBoard(res.data.role);
  } catch (err) {
    $("loginError").textContent = err.status === 401 ? "Contraseña incorrecta." : err.message;
  }
});

$("logoutBtn").addEventListener("click", async () => {
  await api("/session", { method: "DELETE" }).catch(() => {});
  Object.assign(state, { samples: [], quotes: [], activities: [] });
  if (state.demo) leaveDemo();
  showLogin();
});

// --- Modo demo: datos ficticios en el navegador, separados de la base real. ---

async function enterDemo(role = "editor") {
  if (!state.catalog) state.catalog = (await api("/catalog")).data;
  startDemo(state.catalog, role);
  setLocalApi(demoApi);
  state.demo = true;
  history.replaceState(null, "", "?demo" + location.hash);
  closeSheet();
  await showBoard(role);
}

function leaveDemo() {
  stopDemo();
  setLocalApi(null);
  state.demo = false;
  state.etag = null;
  history.replaceState(null, "", "/" + location.hash);
}

$("demoBtn").addEventListener("click", () => enterDemo().catch(() => ($("loginError").textContent = "No se pudo abrir el demo.")));
$("demoReset").addEventListener("click", () => enterDemo(state.role));
for (const b of document.querySelectorAll("[data-demorole]")) {
  b.addEventListener("click", () => {
    setDemoRole(b.dataset.demorole);
    applyRole(b.dataset.demorole);
    closeSheet();
    render();
  });
}

// Navegación del menú lateral.
function selectView(v, anchor = "") {
  state.view = v;
  state.anchor = anchor;
  history.replaceState(null, "", (state.demo ? "?demo" : location.pathname) + "#" + v);
  closeNav();
  render();
  if (anchor) $(anchor + "H")?.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
}
const closeNav = () => {
  document.documentElement.classList.remove("nav-open");
  $("navScrim").hidden = true;
};
document.addEventListener("click", (e) => {
  const n = e.target.closest("[data-nav]");
  if (n) return selectView(n.dataset.nav, n.dataset.anchor || "");
  const go = e.target.closest("[data-nav-go]");
  if (go) return selectView(go.dataset.navGo);
});
$("sideToggle").addEventListener("click", () => {
  pref("side", pref("side") === "min" ? "" : "min");
  applyLook();
});
$("menuBtn").addEventListener("click", () => {
  document.documentElement.classList.add("nav-open");
  $("navScrim").hidden = false;
});
$("navScrim").addEventListener("click", closeNav);
$("themeBtn").addEventListener("click", () => {
  const order = ["", "light", "dark"];
  pref("theme", order[(order.indexOf(pref("theme")) + 1) % 3]);
  applyLook();
});
$("cfgTheme").addEventListener("change", (e) => { pref("theme", e.target.value); applyLook(); });
$("cfgDensity").addEventListener("change", (e) => { pref("density", e.target.value); applyLook(); });

// Buscador global: cotización, cliente, recibo, ID de muestra, OT, número de parte, informe o descripción.
const SEARCH_KEYS = ["quote", "client", "receipt", "code", "workOrder", "partNumber", "reportNo", "description", "test", "consultant"];
function searchResults(q) {
  const hit = (vals) => vals.some((v) => String(v ?? "").toLowerCase().includes(q));
  const svc = state.samples.filter((s) => hit(SEARCH_KEYS.map((k) => s[k]))).slice(0, 8);
  const quotes = state.quotes.filter((x) => hit([x.number, x.client, x.salesRep, x.notes, x.poNumber])).slice(0, 4);
  const clients = state.clients.filter((c) => hit([c.name, c.tradeName, c.taxId, c.email])).slice(0, 3);
  const equipment = state.equipment.filter((e) => hit([e.name, e.code, e.kind, e.location])).slice(0, 3);
  return { svc, quotes, clients, equipment };
}
function renderSearch() {
  const box = $("qResults");
  const q = state.query;
  if (!q || q.length < 2) return void (box.hidden = true);
  const { svc, quotes, clients, equipment } = searchResults(q);
  const f = Object.fromEntries(serviceFields().map((x) => [x.key, x]));
  box.innerHTML = (svc.length || quotes.length || clients.length || equipment.length)
    ? `${clients.map((c) => `<button role="option" data-open="client" data-id="${esc(c.id)}"><b>${esc(c.name)}</b> <span>${esc(c.tradeName || "")}</span><small>Cliente</small></button>`).join("")}
       ${quotes.map((x) => `<button role="option" data-open="quote" data-id="${esc(x.id)}"><b>${esc(x.number || "Sin número")}</b> <span>${esc(x.client)}</span><small>Cotización</small></button>`).join("")}
       ${svc.map((s) => `<button role="option" data-open="sample" data-id="${esc(s.id)}"><b>${esc([s.quote, s.itemNo && "P" + s.itemNo, s.code].filter(Boolean).join(" · ") || "Servicio")}</b> <span>${esc(s.client)} · ${esc((s.description || s.test || "").slice(0, 60))}</span><small>${esc(fieldText(f.stage, s))}</small></button>`).join("")}
       ${equipment.map((e) => `<button role="option" data-open="equipment" data-id="${esc(e.id)}"><b>${esc(e.name)}</b> <span>${esc(e.code || "")}</span><small>Equipo</small></button>`).join("")}
       <button class="all" data-nav-go="servicios">Ver todos los resultados en el Control maestro</button>`
    : '<p class="note">Sin resultados.</p>';
  box.hidden = false;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".gsearch") || e.target.closest("[data-open],[data-nav-go]")) $("qResults").hidden = true;
});
$("q").addEventListener("focus", renderSearch);
$("q").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { $("qResults").hidden = true; selectView("servicios"); }
  if (e.key === "Escape") $("qResults").hidden = true;
});

// Abrir el detalle de cualquier tarjeta o renglón con data-open.
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-open]");
  if (el) openSheet(el.dataset.open, el.dataset.id, el.dataset.tab ? { tab: el.dataset.tab } : {});
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset?.open && e.target.tagName !== "BUTTON") openSheet(e.target.dataset.open, e.target.dataset.id, e.target.dataset.tab ? { tab: e.target.dataset.tab } : {});
  if (e.key === "Escape") closeSheet();
});
$("q").addEventListener("input", (e) => {
  state.query = e.target.value.trim().toLowerCase();
  render();
  renderSearch();
});
document.addEventListener("visibilitychange", () => !document.hidden && state.role && refresh());
setInterval(() => state.role && render(), 60_000); // refresca los "hace X" aunque no haya cambios

bindSampleControls();
bindQuoteControls();
bindProductivityControls();
bindMasterControls();
bindSettingsControls();
bindWipe();
bindImporterControls();

(async () => {
  if (new URLSearchParams(location.search).has("demo")) {
    try {
      return await enterDemo();
    } catch {
      leaveDemo();
    }
  }
  try {
    const res = await api("/session");
    await showBoard(res.data.role);
  } catch {
    showLogin();
  }
})();
