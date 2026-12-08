// Indicadores de la Fase 5 (sin pantalla): tablero de inicio, indicadores operativos y de
// productividad. Lo usan la página, el demo y las pruebas, así que todas las vistas cuentan igual.
import { addBusinessDays, businessDaysBetween, isoDay, parseDay } from "../business-days.js";
import { norm, stageInfo } from "./model.js";

const DAY = 864e5;
const HOUR = 36e5;
const ms = (iso) => Date.parse(iso);
const todayOf = (now) => isoDay(new Date(now));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// --- Servicios: fechas y tiempos -----------------------------------------------------------------

export const isFinished = (cat, s) => Boolean(stageInfo(cat, s.stage)?.done);

/** Fecha real de finalización: la capturada, o cuando entró a una etapa final. */
export function finishedOn(cat, s) {
  if (!isFinished(cat, s)) return null;
  if (s.finishedAt) return isoDay(new Date(s.finishedAt));
  const h = (s.history ?? []).find((e) => e.at && stageInfo(cat, e.stage)?.done);
  return h ? isoDay(new Date(h.at)) : s.reportSentAt ? isoDay(new Date(s.reportSentAt)) : null;
}

/** Tiempo (ms) que el servicio pasó en cada etapa, según su historial. */
export function stageDurations(s, now = Date.now()) {
  const hist = [...(s.history ?? [])].filter((h) => h.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const out = {};
  hist.forEach((h, i) => {
    const end = hist[i + 1]?.at ? ms(hist[i + 1].at) : now;
    out[h.stage] = (out[h.stage] ?? 0) + Math.max(0, end - ms(h.at));
  });
  return out;
}

const firstAt = (s, stages) => [...(s.history ?? [])].filter((h) => h.at && stages.includes(h.stage)).sort((a, b) => String(a.at).localeCompare(String(b.at)))[0]?.at ?? null;
const lastLeave = (s, stages) => {
  const hist = [...(s.history ?? [])].filter((h) => h.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  let out = null;
  hist.forEach((h, i) => { if (stages.includes(h.stage) && hist[i + 1]?.at) out = hist[i + 1].at; });
  return out;
};
const bdays = (a, b) => (a && b && ms(b) >= ms(a) ? businessDaysBetween(new Date(a), new Date(b)) : null);

/** Grupos de etapas para los tiempos promedio. */
export const PHASES = {
  ejecucion: { name: "Ejecución (de recibido por el consultor a informe terminado)" },
  informe: { name: "Elaboración de informe", stages: ["pendiente_informe", "reporte", "correccion"] },
  revision: { name: "Revisión y autorización", stages: ["revision", "autorizacion"] },
  liberacion: { name: "Liberación administrativa", stages: ["informe_terminado", "pendiente_oc_cierre", "pendiente_pago", "pendiente_admin", "listo_envio"] },
};

/** Datos derivados de un servicio. Los tiempos son días hábiles; null cuando faltan fechas. */
export function serviceFacts(cat, s, now = Date.now()) {
  const finished = finishedOn(cat, s);
  const start = firstAt(s, ["recibido", "pendiente_acond", "acondicionando", "pendiente_ensayo", "prueba"]) ?? s.receivedAt ?? null;
  const reportDone = firstAt(s, [...PHASES.liberacion.stages, "entregado", "cerrado"]);
  const phaseDays = (key) => {
    const st = PHASES[key].stages;
    const from = firstAt(s, st);
    const to = lastLeave(s, st);
    return from && to ? bdays(from, to) : null;
  };
  let compliance = null;
  if (s.dueOn && finished) compliance = finished < s.dueOn ? "anticipado" : finished === s.dueOn ? "a_tiempo" : "fuera";
  else if (s.dueOn && !finished && s.dueOn < todayOf(now)) compliance = "vencido";
  // Causa de retraso: la etapa en la que el servicio pasó más tiempo (solo para los que van o
  // terminaron fuera de plazo).
  let cause = null;
  if (compliance === "fuera" || compliance === "vencido") {
    const d = stageDurations(s, now);
    cause = Object.entries(d).filter(([k]) => !stageInfo(cat, k)?.done).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  return {
    finished, start, compliance, cause,
    executionDays: start && reportDone ? bdays(start, reportDone) : null,
    reportDays: phaseDays("informe"),
    reviewDays: phaseDays("revision"),
    releaseDays: phaseDays("liberacion"),
  };
}

// --- Indicadores operativos ----------------------------------------------------------------------

export const STATUS_FILTERS = [
  { key: "finalizados", name: "Finalizados en el periodo" },
  { key: "en_proceso", name: "En proceso (hoy)" },
  { key: "todos", name: "Finalizados en el periodo y en proceso" },
];

/** Servicios que entran en los indicadores con los filtros elegidos. */
export function filterServices(cat, data, f, now = Date.now()) {
  const from = f.from ?? "0000-01-01";
  const to = f.to ?? "9999-12-31";
  const status = f.status ?? "finalizados";
  return (data.samples ?? []).filter((s) => {
    const fin = finishedOn(cat, s);
    const open = !isFinished(cat, s);
    const inPeriod = fin && fin >= from && fin <= to;
    if (status === "finalizados" && !inPeriod) return false;
    if (status === "en_proceso" && !open) return false;
    if (status === "todos" && !inPeriod && !open) return false;
    if (f.client && norm(s.client) !== norm(f.client)) return false;
    if (f.consultant && norm(s.consultant) !== norm(f.consultant)) return false;
    if (f.test && norm(s.test) !== norm(f.test)) return false;
    return true;
  });
}

const countBy = (list, keyOf) => {
  const m = new Map();
  for (const s of list) {
    const k = keyOf(s) || "Sin dato";
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(s.id);
  }
  return [...m].map(([label, ids]) => ({ label, value: ids.length, ids })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "es"));
};

const months = (from, to) => {
  const out = [];
  const d = parseDay(from.slice(0, 7) + "-01");
  const end = to.slice(0, 7);
  while (isoDay(d).slice(0, 7) <= end && out.length < 60) {
    out.push(isoDay(d).slice(0, 7));
    d.setMonth(d.getMonth() + 1);
  }
  return out;
};

/**
 * Todos los indicadores operativos. Cada serie trae los id de los servicios que la forman, para
 * poder abrir los registros que originan cada barra.
 */
export function operationalIndicators(cat, data, f, now = Date.now(), extra = {}) {
  const list = filterServices(cat, data, f, now);
  const facts = new Map(list.map((s) => [s.id, serviceFacts(cat, s, now)]));
  const fin = list.filter((s) => facts.get(s.id).finished);
  const open = (data.samples ?? []).filter((s) => !isFinished(cat, s)).filter((s) =>
    (!f.client || norm(s.client) === norm(f.client)) && (!f.consultant || norm(s.consultant) === norm(f.consultant)) && (!f.test || norm(s.test) === norm(f.test)));
  const from = f.from ?? (fin.map((s) => facts.get(s.id).finished).sort()[0] ?? todayOf(now));
  const to = f.to ?? todayOf(now);
  const byMonth = months(from, to).map((m) => {
    const ids = fin.filter((s) => facts.get(s.id).finished.startsWith(m)).map((s) => s.id);
    return { label: m, value: ids.length, ids };
  });
  const withDue = fin.filter((s) => s.dueOn);
  const comp = (k) => withDue.filter((s) => facts.get(s.id).compliance === k).map((s) => s.id);
  const early = comp("anticipado");
  const onTime = comp("a_tiempo");
  const late = comp("fuera");
  const avgOf = (key) => {
    const xs = list.map((s) => ({ id: s.id, v: facts.get(s.id)[key] })).filter((x) => x.v !== null);
    return { value: avg(xs.map((x) => x.v)), n: xs.length, ids: xs.map((x) => x.id) };
  };
  const eqName = new Map((data.equipment ?? []).map((e) => [e.id, e.name]));
  const eqOf = (s) => {
    const sched = (data.schedule ?? []).find((x) => x.serviceId === s.id && x.equipmentId);
    return sched ? eqName.get(sched.equipmentId) : s.equipment;
  };
  const stageName = (k) => stageInfo(cat, k)?.name ?? k;
  const lateAll = [...list, ...open.filter((s) => !list.includes(s))].map((s) => ({ s, x: facts.get(s.id) ?? serviceFacts(cat, s, now) })).filter(({ x }) => x.cause);
  return {
    total: list.length,
    finished: fin.length,
    byMonth,
    byTest: countBy(list, (s) => s.test),
    byStandard: countBy(list, (s) => [s.standard, s.standardVersion].filter(Boolean).join(" ")),
    byClient: countBy(list, (s) => s.client),
    byConsultant: countBy(list, (s) => s.consultant),
    byEquipment: countBy(list, eqOf),
    compliance: {
      withDue: withDue.length,
      early, onTime, late,
      rate: withDue.length ? (early.length + onTime.length) / withDue.length : null,
      noDue: fin.filter((s) => !s.dueOn).map((s) => s.id),
    },
    averages: { ejecucion: avgOf("executionDays"), informe: avgOf("reportDays"), revision: avgOf("reviewDays"), liberacion: avgOf("releaseDays") },
    stopped: {
      material: open.filter((s) => s.stage === "pendiente_material").map((s) => s.id),
      po: open.filter((s) => s.stage === "pendiente_oc" || s.stage === "pendiente_oc_cierre").map((s) => s.id),
      payment: open.filter((s) => s.stage === "pendiente_pago").map((s) => s.id),
    },
    workload: countBy(open, (s) => s.consultant),
    delayCauses: countBy(lateAll.map(({ s, x }) => ({ ...s, cause: stageName(x.cause) })), (s) => s.cause),
    equipmentUse: equipmentUse(data, f.from ?? isoDay(new Date(now - 29 * DAY)), f.to ?? todayOf(now), extra.equipmentFilter),
  };
}

/** Uso de cada equipo en el periodo: horas-lugar ocupadas entre horas-lugar disponibles. */
export function equipmentUse(data, from, to, keep = () => true) {
  const a = parseDay(from).getTime();
  const b = parseDay(to).getTime() + DAY;
  const span = (b - a) / HOUR;
  return (data.equipment ?? []).filter((e) => e.status !== "baja" && keep(e)).map((e) => {
    const items = (data.schedule ?? []).filter((x) => x.equipmentId === e.id && x.status !== "cancelada" && ms(x.startsAt) < b && ms(x.endsAt) > a);
    const used = items.reduce((n, x) => n + ((Math.min(b, ms(x.endsAt)) - Math.max(a, ms(x.startsAt))) / HOUR) * (x.slots ?? 1), 0);
    const cap = span * (e.capacity ?? 1);
    return { id: e.id, label: e.name, value: cap ? used / cap : 0, hours: used, ids: [...new Set(items.map((x) => x.serviceId).filter(Boolean))] };
  }).sort((p, q) => q.value - p.value);
}

// --- Productividad -------------------------------------------------------------------------------

/** Duración de un bloque dentro de [a, b) (los que siguen en curso cuentan hasta ahora). */
const blockMs = (x, a, b, now) => Math.max(0, Math.min(b, x.endedAt ? ms(x.endedAt) : now) - Math.max(a, ms(x.startedAt)));

/**
 * Indicadores de productividad entre dos días. Solo cuentan los bloques del registro de tiempo
 * (lo que el consultor capturó); el tiempo que una muestra pasa en un equipo no es tiempo de trabajo.
 */
export function productivity(cat, data, f, now = Date.now()) {
  const a = parseDay(f.from).getTime();
  const b = parseDay(f.to).getTime() + DAY;
  const who = f.consultant ? norm(f.consultant) : "";
  const acts = (data.activities ?? []).filter((x) => ms(x.startedAt) < b && (x.endedAt ? ms(x.endedAt) : now) > a)
    .filter((x) => !who || norm(x.consultant ?? "") === who || (!x.consultant && f.includeUnassigned));
  const typeOf = (k) => cat.activityTypes.find((t) => t.key === k);
  const sum = (keyOf, nameOf) => {
    const m = new Map();
    for (const x of acts) {
      const k = keyOf(x);
      if (!k) continue;
      const cur = m.get(k) ?? { key: k, label: nameOf(k), ms: 0, ids: [] };
      cur.ms += blockMs(x, a, b, now);
      cur.ids.push(x.id);
      m.set(k, cur);
    }
    return [...m.values()].filter((r) => r.ms > 0).sort((p, q) => q.ms - p.ms);
  };
  const quotes = new Map((data.quotes ?? []).map((q) => [q.id, q]));
  const services = new Map((data.samples ?? []).map((s) => [s.id, s]));
  const clients = new Map((data.clients ?? []).map((c) => [c.id, c]));
  const clientOf = (x) => x.clientId ?? quotes.get(x.quoteId)?.clientId ?? services.get(x.sampleId)?.clientId ?? null;
  const total = acts.reduce((n, x) => n + blockMs(x, a, b, now), 0);
  const days = Math.max(1, Math.round((b - a) / DAY));
  const perDay = [];
  for (let t = a; t < b && perDay.length < 400; t += DAY) {
    const day = isoDay(new Date(t + HOUR * 12));
    const d0 = parseDay(day).getTime();
    const byGroup = {};
    for (const x of acts) {
      const v = blockMs(x, d0, d0 + DAY, now);
      if (!v) continue;
      const g = typeOf(x.type)?.group ?? "otro";
      byGroup[g] = (byGroup[g] ?? 0) + v;
    }
    perDay.push({ day, byGroup });
  }
  const weeks = new Map();
  const monthsMap = new Map();
  for (const d of perDay) {
    const v = Object.values(d.byGroup).reduce((n, x) => n + x, 0);
    const dd = parseDay(d.day);
    dd.setDate(dd.getDate() - ((dd.getDay() + 6) % 7));
    weeks.set(isoDay(dd), (weeks.get(isoDay(dd)) ?? 0) + v);
    monthsMap.set(d.day.slice(0, 7), (monthsMap.get(d.day.slice(0, 7)) ?? 0) + v);
  }
  // Resultados del periodo.
  const inRange = (iso) => iso && ms(iso) >= a && ms(iso) < b;
  const mine = (name) => !who || norm(name ?? "") === who;
  const quotesMade = (data.quotes ?? []).filter((q) => mine(q.consultant || q.salesRep) && (inRange(q.sentAt) || (q.history ?? []).some((h) => h.at && inRange(h.at) && (h.stage === "enviada" || h.status === "enviada"))));
  const finishedSvc = (data.samples ?? []).filter((s) => mine(s.consultant)).filter((s) => { const d = finishedOn(cat, s); return d && d >= f.from && d <= f.to; });
  const reportsMade = (data.reports ?? []).filter((r) => mine(r.author) && (inRange(r.issuedAt) || inRange(r.sentAt)));
  const facts = finishedSvc.map((s) => ({ s, x: serviceFacts(cat, s, now) }));
  const withDue = facts.filter(({ s }) => s.dueOn);
  const ok = withDue.filter(({ x }) => x.compliance === "anticipado" || x.compliance === "a_tiempo");
  const exec = facts.map(({ x }) => x.executionDays).filter((v) => v !== null);
  // Carga: servicios abiertos y horas de consultor programadas para los próximos 14 días.
  const openSvc = (data.samples ?? []).filter((s) => !isFinished(cat, s));
  const horizon = now + 14 * DAY;
  const planned = new Map();
  for (const x of data.schedule ?? []) {
    if (x.status === "cancelada" || x.continuous || ms(x.endsAt) < now || ms(x.startsAt) > horizon) continue;
    const h = x.effortMinutes !== null && x.effortMinutes !== undefined ? x.effortMinutes / 60 : (ms(x.endsAt) - ms(x.startsAt)) / HOUR;
    const k = x.responsible || "Sin responsable";
    planned.set(k, (planned.get(k) ?? 0) + h);
  }
  const loadNames = [...new Set([...openSvc.map((s) => s.consultant || "Sin responsable"), ...planned.keys()])];
  return {
    totalMs: total,
    avgPerDayMs: total / days,
    perDay,
    perWeek: [...weeks].map(([label, v]) => ({ label, ms: v })),
    perMonth: [...monthsMap].map(([label, v]) => ({ label, ms: v })),
    byGroup: sum((x) => typeOf(x.type)?.group ?? "otro", (k) => cat.activityGroups.find((g) => g.key === k)?.name ?? k),
    byType: sum((x) => x.type, (k) => typeOf(k)?.name ?? k),
    byClient: sum(clientOf, (k) => clients.get(k)?.name ?? "Cliente"),
    byQuote: sum((x) => x.quoteId, (k) => quotes.get(k)?.number || "Sin número"),
    byService: sum((x) => x.sampleId, (k) => { const s = services.get(k); return s ? [s.quote, s.itemNo && `P${s.itemNo}`, s.code || s.test].filter(Boolean).join(" · ") : "Servicio"; }),
    unlinkedMs: acts.filter((x) => !x.quoteId && !x.sampleId && !x.clientId && !x.labSampleId).reduce((n, x) => n + blockMs(x, a, b, now), 0),
    counts: { quotes: quotesMade.map((q) => q.id), finished: finishedSvc.map((s) => s.id), reports: reportsMade.map((r) => r.id) },
    avgExecutionDays: avg(exec),
    compliance: { withDue: withDue.length, ok: ok.length, rate: withDue.length ? ok.length / withDue.length : null, lateIds: withDue.filter(({ x }) => x.compliance === "fuera").map(({ s }) => s.id) },
    workload: loadNames.map((name) => ({ label: name, open: openSvc.filter((s) => (s.consultant || "Sin responsable") === name).map((s) => s.id), plannedHours: planned.get(name) ?? 0 }))
      .sort((p, q) => q.open.length - p.open.length || q.plannedHours - p.plannedHours),
  };
}

// --- Tablero de inicio ---------------------------------------------------------------------------

const PENDING_START = ["recibido", "pendiente_acond", "pendiente_ensayo"];
const REPORT_TODO = ["pendiente_informe", "reporte", "correccion"];
const REPORT_REVIEW = ["revision", "autorizacion"];
const REPORT_RELEASE = ["informe_terminado", "pendiente_oc_cierre", "pendiente_pago", "pendiente_admin", "listo_envio"];

/** Definición de cada tarjeta del tablero: qué cuenta y de qué tipo son sus registros. */
export const DASHBOARD_CARDS = [
  { key: "cot_abiertas", name: "Cotizaciones abiertas", kind: "quotes", rule: "Etapas de Solicitud recibida a En negociación." },
  { key: "cot_seguimiento", name: "Cotizaciones pendientes de seguimiento", kind: "quotes", rule: "Enviadas sin contacto en los días configurados, o con su fecha de seguimiento ya cumplida." },
  { key: "cot_aceptadas", name: "Cotizaciones aceptadas", kind: "quotes", rule: "Aceptadas que todavía no tienen orden de compra." },
  { key: "cot_con_oc", name: "Cotizaciones con orden de compra", kind: "quotes", rule: "Etapa Orden de compra recibida." },
  { key: "svc_activos", name: "Servicios activos", kind: "services", rule: "Servicios que no están en Informe enviado ni Servicio cerrado." },
  { key: "svc_sin_material", name: "Servicios pendientes de recibir material", kind: "services", rule: "Etapa Pendiente de material." },
  { key: "svc_por_iniciar", name: "Servicios pendientes de iniciar", kind: "services", rule: "Recibidos por el consultor, pendientes de acondicionamiento o de ensayo." },
  { key: "mi_atencion", name: "Actividades que requieren mi atención", kind: "attention", rule: "Alertas activas y tareas abiertas que me tocan." },
  { key: "svc_por_vencer", name: "Servicios por vencer (2 días hábiles)", kind: "services", rule: "Abiertos con fecha compromiso de hoy a 2 días hábiles." },
  { key: "svc_vencidos", name: "Servicios que excedieron su fecha compromiso", kind: "services", rule: "Abiertos con fecha compromiso anterior a hoy." },
  { key: "inf_elaborar", name: "Informes pendientes de elaborar", kind: "services", rule: "Pendiente de elaboración, Elaborando informe o En corrección." },
  { key: "inf_revision", name: "Informes pendientes de revisión", kind: "services", rule: "En revisión o Pendiente de autorización." },
  { key: "inf_liberacion", name: "Informes terminados pendientes de liberación administrativa", kind: "services", rule: "De Informe terminado a Listo para envío." },
  { key: "svc_finalizados_mes", name: "Servicios finalizados este mes", kind: "services", rule: "Fecha de finalización dentro del mes en curso." },
];

/**
 * Registros de cada tarjeta. `mine(name)` decide qué es "mío" (el responsable elegido);
 * `attention` trae las alertas y tareas que me tocan (se calculan en planning-model).
 */
export function dashboardCards(cat, data, ctx, now = Date.now()) {
  const today = todayOf(now);
  const quotes = data.quotes ?? [];
  const services = (data.samples ?? []).filter((s) => ctx.mine(s.consultant));
  const open = services.filter((s) => !isFinished(cat, s));
  const qMine = quotes.filter((q) => ctx.mine(q.consultant || q.salesRep));
  const qg = (k) => cat.commercialStages.find((s) => s.key === k)?.group;
  const ids = (xs) => xs.map((x) => x.id);
  const in2 = addBusinessDays(today, 2);
  const month = today.slice(0, 7);
  return {
    cot_abiertas: ids(qMine.filter((q) => qg(q.stage) === "abierta")),
    cot_seguimiento: ids(qMine.filter((q) => ctx.followUpDue(q))),
    cot_aceptadas: ids(qMine.filter((q) => q.stage === "aceptada" || q.stage === "pendiente_oc")),
    cot_con_oc: ids(qMine.filter((q) => q.stage === "oc_recibida")),
    svc_activos: ids(open),
    svc_sin_material: ids(open.filter((s) => s.stage === "pendiente_material")),
    svc_por_iniciar: ids(open.filter((s) => PENDING_START.includes(s.stage))),
    mi_atencion: ctx.attention.map((x) => x.key),
    svc_por_vencer: ids(open.filter((s) => s.dueOn && s.dueOn >= today && s.dueOn <= in2)),
    svc_vencidos: ids(open.filter((s) => s.dueOn && s.dueOn < today)),
    inf_elaborar: ids(open.filter((s) => REPORT_TODO.includes(s.stage))),
    inf_revision: ids(open.filter((s) => REPORT_REVIEW.includes(s.stage))),
    inf_liberacion: ids(open.filter((s) => REPORT_RELEASE.includes(s.stage))),
    svc_finalizados_mes: ids(services.filter((s) => finishedOn(cat, s)?.startsWith(month))),
  };
}

/** Motivo del bloqueo de un servicio abierto, o null si avanza. */
export function blockReason(cat, s) {
  const st = stageInfo(cat, s.stage);
  if (!st || st.done) return null;
  if (s.stage === "pendiente_material") return "Falta el material del cliente";
  if (s.stage === "pendiente_oc" || s.stage === "pendiente_oc_cierre") return "Falta la orden de compra";
  if (s.stage === "vobo") return "Espera el VoBo del cliente";
  if (s.stage === "pendiente_pago") return "Falta el pago";
  if (s.stage === "pendiente_admin") return "Espera la autorización administrativa";
  if (s.stage === "maquinado") return "En el taller";
  if (s.needsReview) return "Datos por revisar (importación)";
  return null;
}
