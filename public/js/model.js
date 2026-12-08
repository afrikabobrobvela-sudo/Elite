// Reglas del dominio que comparten el servidor, la página y el modo demo: etapas siguientes,
// reglas de negocio, estados técnico y documental, avances calculados y vínculos entre servicios,
// muestras e informes. Son funciones puras: reciben el catálogo (`cat`, como lo da GET /catalog)
// y la configuración (`settings`) y no tocan la base de datos ni la página.

/** Texto normalizado para comparar: sin acentos, mayúsculas, espacios ni signos. */
export const norm = (s) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "");

const NOT_A_CODE = /^(N\/?A|NA|PENDIENTE|SIN|NO|NINGUNO|POR ASIGNAR|-+)$/i;

/**
 * Separa una celda con varios ID o informes ("M26.735, M26.736 / M26.740") en una lista.
 * Devuelve null si algún pedazo no parece un identificador (texto libre): así no se inventan registros.
 * @param {string} text
 * @returns {string[] | null}
 */
export function splitCodes(text) {
  const parts = String(text ?? "").split(/[,;/\n]+| y /).map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => NOT_A_CODE.test(p) || p.length > 40 || !/[0-9]/.test(p) || /\s{2,}|\s\S+\s\S+\s/.test(p))) return null;
  const seen = new Set();
  return parts.filter((p) => !seen.has(norm(p)) && seen.add(norm(p)));
}

// --- Etapas ---------------------------------------------------------------------------------------

/** @param {any} cat @param {string} key */
export const stageInfo = (cat, key) => cat.stages.find((s) => s.key === key);
/** @param {any} cat @param {string} key */
export const stageIndex = (cat, key) => cat.stages.findIndex((s) => s.key === key);
/** ¿El informe ya se envió (Informe enviado o Servicio cerrado)? @param {any} cat @param {{stage: string}} s */
export const isDone = (cat, s) => Boolean(stageInfo(cat, s.stage)?.done);

/**
 * Etapas por las que pasa un servicio. Si la parte administrativa no es tuya (no es tu cliente), no
 * lleva orden de compra, material, recibo, VoBo ni maquinado: empieza en "Recibido por consultor".
 * @param {any} cat @param {any} s
 */
export const stagesFor = (cat, s) =>
  s.adminByMe === false ? cat.stages.filter((x) => x.phase !== "admin" || x.key === s.stage) : cat.stages;

/** ¿La etapa aplica a este servicio según sus estados? (p. ej. "Pendiente de pago" solo si no se ha pagado) */
export function stageApplies(stage, s) {
  if (!stage.applies) return true;
  return stage.applies.in.includes(s[stage.applies.field] ?? "");
}

/** Etapa que sigue, saltando las que no aplican. @param {any} cat @param {any} s */
export function nextStage(cat, s) {
  const idx = stageIndex(cat, s.stage);
  return stagesFor(cat, s).find((x) => stageIndex(cat, x.key) > idx && stageApplies(x, s)) ?? null;
}

/** Primera etapa de una columna del tablero que aplica al servicio (al soltar una tarjeta en ella). */
export function firstStageOfColumn(cat, s, column) {
  const own = stagesFor(cat, s).filter((x) => x.column === column);
  return own.find((x) => stageApplies(x, s)) ?? own[0] ?? null;
}

// --- Reglas de negocio ---------------------------------------------------------------------------

/** Modo de una regla: "off" | "warn" | "block". @param {any} cat @param {any} settings @param {string} key */
export const ruleMode = (cat, settings, key) => settings?.rules?.[key] ?? cat.defaultRuleMode ?? "warn";

/**
 * Reglas que incumple pasar el servicio de su etapa actual a `to` (solo las que se cruzan en ese paso).
 * @param {any} cat @param {any} settings @param {any} s @param {string} to
 * @returns {{key: string, name: string, message: string, mode: string}[]}
 */
export function ruleViolations(cat, settings, s, to) {
  const from = stageIndex(cat, s.stage);
  const target = stageIndex(cat, to);
  return (cat.rules ?? [])
    .filter((r) => {
      const at = stageIndex(cat, r.at);
      return from < at && target >= at && r.bad.includes(s[r.field] ?? "") && ruleMode(cat, settings, r.key) !== "off";
    })
    .map((r) => ({ key: r.key, name: r.name, message: r.message, mode: ruleMode(cat, settings, r.key) }));
}

/**
 * Bloqueos a la vista: reglas que el servicio incumpliría en su próximo tramo (la columna actual o la
 * siguiente). Sirve para el indicador de bloqueo de las tarjetas.
 * @param {any} cat @param {any} settings @param {any} s
 */
export function upcomingBlockers(cat, settings, s) {
  if (isDone(cat, s)) return [];
  const from = stageIndex(cat, s.stage);
  const col = stageInfo(cat, s.stage)?.column ?? 1;
  return (cat.rules ?? [])
    .filter((r) => {
      const at = stageInfo(cat, r.at);
      return from < stageIndex(cat, r.at) && at.column <= col + 1 && r.bad.includes(s[r.field] ?? "") && ruleMode(cat, settings, r.key) !== "off";
    })
    .map((r) => ({ key: r.key, message: r.message, mode: ruleMode(cat, settings, r.key) }));
}

/** Estado del informe que corresponde a cada etapa (se anota solo al mover el servicio). */
const REPORT_BY_STAGE = {
  pendiente_informe: "pendiente", reporte: "elaborando", revision: "revision", correccion: "correccion",
  autorizacion: "autorizacion", informe_terminado: "terminado", pendiente_oc_cierre: "terminado", pendiente_pago: "terminado",
  pendiente_admin: "terminado", listo_envio: "terminado", entregado: "enviado", cerrado: "enviado",
};

/**
 * Datos que se derivan de un cambio de etapa, sin pisar lo que ya se capturó: material recibido,
 * VoBo, aprobación del recibo, inicio y fin del ensayo, estado y envío del informe, finalización.
 * @param {any} cat @param {any} s @param {string} to @param {string} at
 * @returns {Record<string, any>}
 */
export function stageSideEffects(cat, s, to, at) {
  const out = {};
  const empty = (k) => s[k] === null || s[k] === undefined || s[k] === "";
  if (to === "material_recibido" && ["", "sin_material"].includes(s.materialStatus ?? "")) out.materialStatus = "completo";
  if (to === "vobo" && ["", "pendiente"].includes(s.receiptStatus ?? "")) out.receiptStatus = "vobo";
  if (s.stage === "vobo" && stageIndex(cat, to) > stageIndex(cat, "vobo")) {
    if (["", "pendiente", "vobo"].includes(s.receiptStatus ?? "")) out.receiptStatus = "aprobado";
    if (empty("receiptApprovedAt")) out.receiptApprovedAt = at;
  }
  if (to === "prueba" && empty("testStart")) out.testStart = at;
  if (s.stage === "prueba" && stageIndex(cat, to) > stageIndex(cat, "prueba") && empty("testEnd")) out.testEnd = at;
  const report = REPORT_BY_STAGE[to];
  if (report && s.reportStatus !== "enviado" && s.reportStatus !== report) {
    const order = (cat.reportStatuses ?? []).map((x) => x.key);
    const col = stageInfo(cat, to)?.column;
    if (col === 4 || empty("reportStatus") || order.indexOf(s.reportStatus) < order.indexOf(report)) out.reportStatus = report;
  }
  if (to === "entregado" || to === "cerrado") {
    if (empty("reportSentAt") && to === "entregado") out.reportSentAt = at;
    if (empty("finishedAt")) out.finishedAt = at;
  }
  return out;
}

// --- Estados y avances ------------------------------------------------------------------------------

/** Estado técnico y documental del servicio (salen de la etapa). */
export function serviceStatus(cat, s) {
  const st = stageInfo(cat, s.stage);
  return { tech: st?.tech ?? "no_iniciado", doc: st?.doc ?? "pendiente" };
}

/** Ponderación (prep, cond, test) del tipo de ensayo, normalizada a 100. */
export function weightsFor(cat, settings, test) {
  const w = settings?.weights?.byTest?.[test] ?? settings?.weights?.default ?? cat.defaultWeights ?? { prep: 25, cond: 25, test: 50 };
  const total = (w.prep || 0) + (w.cond || 0) + (w.test || 0) || 1;
  return { prep: ((w.prep || 0) * 100) / total, cond: ((w.cond || 0) * 100) / total, test: ((w.test || 0) * 100) / total };
}

/**
 * Avance técnico del servicio, 0 a 100, según la etapa y la ponderación de su tipo de ensayo. Si el
 * servicio tiene evaluaciones, el tramo del ensayo avanza con las evaluaciones terminadas.
 * @param {any} cat @param {any} settings @param {any} s @param {{status: string}[]} [evaluations]
 */
export function techProgress(cat, settings, s, evaluations = []) {
  const i = (k) => stageIndex(cat, k);
  const at = i(s.stage);
  if (at >= i("evaluacion_terminada")) return 100;
  const w = weightsFor(cat, settings, s.test);
  const evals = evaluations;
  const testShare = evals.length ? evals.filter((e) => e.status === "terminada").length / evals.length : at === i("prueba") ? 0.5 : 0;
  let p = 0;
  if (at === i("maquinado")) p = w.prep * 0.5;
  else if (at >= i("probetas") && at < i("acondicionando")) p = w.prep;
  else if (at === i("acondicionando")) p = w.prep + w.cond * 0.5;
  else if (at >= i("acond_terminado") && at < i("pendiente_ensayo")) p = w.prep + w.cond;
  else if (at >= i("pendiente_ensayo")) p = w.prep + w.cond + w.test * testShare;
  return Math.max(0, Math.min(99, Math.round(p)));
}

const DOC_PROGRESS = { pendiente: 0, elaboracion: 35, revision: 65, autorizado: 85, liberacion: 90, listo: 95, enviado: 100 };
/** Avance documental del servicio, 0 a 100. */
export const docProgress = (cat, s) => DOC_PROGRESS[serviceStatus(cat, s).doc] ?? 0;

const ADMIN_SCORE = {
  poStatus: { recibida: 1, pendiente: 0 },
  materialStatus: { completo: 1, parcial: 0.5, sin_material: 0 },
  receiptStatus: { aprobado: 1, vobo: 0.5, pendiente: 0 },
  paymentStatus: { pagado: 1, credito: 1, no_aplica: 1, parcial: 0.5, pendiente: 0, validacion: 0 },
};
/**
 * Avance administrativo, 0 a 100: orden de compra, material, recibo y pago. Solo cuenta lo que tiene
 * dato; sin ningún dato devuelve null (no se inventa un avance).
 */
export function adminProgress(s) {
  const scores = Object.entries(ADMIN_SCORE).map(([k, map]) => map[s[k]]).filter((v) => v !== undefined);
  return scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) : null;
}

const avg = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
/** El menos avanzado de una lista de estados, según el orden del catálogo. */
function least(order, keys) {
  const idx = keys.map((k) => order.indexOf(k)).filter((n) => n >= 0);
  return idx.length ? order[Math.min(...idx)] : "";
}

/** Estado general de varios servicios para un campo con valores "bueno" y "malo". */
function rollupStatus(values, { all, any, fallback }) {
  const known = values.filter(Boolean);
  if (!known.length) return "";
  for (const [k, keys] of any) if (known.some((v) => keys.includes(v))) return k;
  if (known.length === values.length && known.every((v) => all.includes(v))) return all[0];
  return fallback;
}

/**
 * Resumen de una cotización a partir de sus servicios: estados técnico, documental, de material,
 * de recibo, de orden de compra y financiero, avances y fecha compromiso más próxima.
 * @param {any} cat @param {any} settings @param {any} quote @param {any[]} services @param {Map<string, any[]>} [evalsByService]
 */
export function quoteRollup(cat, settings, quote, services, evalsByService = new Map()) {
  const techOrder = cat.techStatuses.map((x) => x.key);
  const docOrder = cat.docStatuses.map((x) => x.key);
  const st = services.map((s) => serviceStatus(cat, s));
  const tech = services.map((s) => techProgress(cat, settings, s, evalsByService.get(s.id) ?? []));
  const admin = services.map(adminProgress).filter((v) => v !== null);
  const pending = services.filter((s) => !isDone(cat, s) && s.dueOn).map((s) => s.dueOn).sort();
  const po = quote?.poReceivedAt
    ? "recibida"
    : rollupStatus(services.map((s) => s.poStatus), { all: ["recibida", "no_requerida"], any: [["pendiente", ["pendiente"]]], fallback: "recibida" });
  return {
    total: services.length,
    techStatus: services.length ? least(techOrder, st.map((x) => x.tech)) : "",
    docStatus: services.length ? least(docOrder, st.map((x) => x.doc)) : "",
    materialStatus: rollupStatus(services.map((s) => s.materialStatus), { all: ["completo"], any: [["sin_material", ["sin_material"]]], fallback: "parcial" }),
    receiptStatus: rollupStatus(services.map((s) => s.receiptStatus), { all: ["aprobado"], any: [["pendiente", ["pendiente"]], ["vobo", ["vobo"]]], fallback: "vobo" }),
    poStatus: po,
    paymentStatus: rollupStatus(services.map((s) => s.paymentStatus), {
      all: ["pagado", "credito", "no_aplica"],
      any: [["pendiente", ["pendiente"]], ["parcial", ["parcial"]], ["validacion", ["validacion"]]],
      fallback: "pagado",
    }),
    techProgress: avg(tech),
    docProgress: avg(services.map((s) => docProgress(cat, s))),
    adminProgress: avg(admin),
    itemsDone: tech.filter((p) => p === 100).length,
    itemsProgress: services.length ? Math.round((tech.filter((p) => p === 100).length * 100) / services.length) : null,
    dueOn: pending[0] ?? null,
    nextAction: quote?.nextAction || services.find((s) => s.nextAction && !isDone(cat, s))?.nextAction || "",
  };
}

// --- Vínculos: servicios ↔ muestras e informes --------------------------------------------------

/**
 * Lo que un servicio muestra de sus muestras e informes vinculados: los ID de muestra, los números de
 * informe, el estado del informe menos avanzado y el envío (si ya se enviaron todos).
 * @param {any} cat @param {{code: string}[] | null} samples @param {{number: string, status: string, sentAt: string|null}[] | null} reports
 */
export function linkedCaches(cat, samples, reports) {
  const out = {};
  if (samples) out.code = samples.map((x) => x.code).filter(Boolean).join(", ");
  if (reports) {
    out.reportNo = reports.map((r) => r.number).filter(Boolean).join(", ");
    if (reports.length) {
      const order = (cat.reportStatuses ?? []).map((x) => x.key);
      out.reportStatus = least(order, reports.map((r) => r.status).filter(Boolean)) || "";
      const sent = reports.map((r) => r.sentAt);
      out.reportSentAt = sent.every(Boolean) ? sent.sort().at(-1) : null;
    }
  }
  return out;
}
