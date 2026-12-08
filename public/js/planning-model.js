// Planificación (Fase 4), sin pantalla: alertas, ocupación de equipos, conflictos, dependencias,
// desglose de tiempos y los renglones del calendario y el Gantt. Lo usan la página, el modo demo y
// las pruebas, así que todo sale de los mismos datos.
//
// Criterios (también en docs/fase-4.md):
// - Las alertas se calculan cada vez de los datos; cada condición tiene una clave única
//   (regla:registro), así que nunca hay dos alertas, ni dos tareas, para lo mismo.
// - Tiempo continuo: duración de las actividades que corren solas (acondicionamiento, exposición,
//   ciclo), aunque crucen noches o días inhábiles.
// - Tiempo efectivo del consultor: el capturado en la actividad; si no se capturó y la actividad no
//   corre sola, las horas que caen dentro del horario laboral en días hábiles.
// - Ocupación de equipo: duración de las actividades con equipo asignado.
// - Espera administrativa: tiempo del servicio en etapas que dependen del cliente o de administración.
import { businessDaysBetween, closureOn, isBusinessDay, isoDay, parseDay } from "../business-days.js";
import { lastContactOf } from "./commercial-model.js";

const HOUR = 36e5;
const DAY = 864e5;
const PRIORITY_ORDER = { alta: 0, media: 1, baja: 2 };
const DONE_SCHEDULE = new Set(["terminada", "cancelada"]);
const OPEN_QUOTE = ["solicitud", "elaboracion", "enviada", "seguimiento", "negociacion"];
const AWAITING_QUOTE = ["enviada", "seguimiento", "negociacion"];
const AFTER_REPORT = ["informe_terminado", "pendiente_oc_cierre", "pendiente_pago", "pendiente_admin", "listo_envio"];
const WAIT_OWNERS = new Set(["cliente", "administracion"]);

const ms = (iso) => (iso ? Date.parse(iso) : NaN);
const daysSince = (iso, now) => (iso ? Math.floor((now - ms(iso)) / DAY) : null);
const todayOf = (now) => isoDay(new Date(now));
const endOfDay = (day) => {
  const d = parseDay(day);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
};
const stageOf = (cat, key) => cat.stages.find((s) => s.key === key);
const kindOf = (cat, key) => cat.scheduleKinds.find((k) => k.key === key);
const label = (s) => [s.quote, s.itemNo && `partida ${s.itemNo}`, s.code || s.test].filter(Boolean).join(" · ") || "Servicio sin datos";
const live = (x) => !DONE_SCHEDULE.has(x.status);

/** Regla de alerta con lo que se haya cambiado en Configuración. */
export function alertRule(cat, settings, key) {
  const r = cat.alertRules.find((x) => x.key === key);
  const o = settings?.alerts?.[key] ?? {};
  return { ...r, on: o.on ?? true, days: o.days ?? r?.days ?? 0, hours: o.hours ?? r?.hours ?? 0 };
}

/** De quién depende avanzar un servicio en su etapa. */
export function waitingOnOf(cat, s) {
  const owner = stageOf(cat, s.stage)?.owner;
  if (owner === "cliente") return "cliente";
  if (owner === "taller") return "taller";
  if (owner === "administracion") return "administracion";
  if (owner === "par") return "otro_consultor";
  if (owner === "firma") return "otro";
  if (owner === "admin") return s.adminByMe === false ? "otro_consultor" : "yo";
  if (owner === "tester") return s.testByMe === false ? "otro_consultor" : "yo";
  return "yo";
}

/** Horas de trabajo (horario laboral, días hábiles) entre dos instantes. */
export function workHoursBetween(startIso, endIso, calendar) {
  const a = ms(startIso);
  const b = ms(endIso);
  if (!(b > a)) return 0;
  const [sh, sm] = (calendar?.start ?? "09:00").split(":").map(Number);
  const [eh, em] = (calendar?.end ?? "18:00").split(":").map(Number);
  let total = 0;
  const d = new Date(a);
  d.setHours(0, 0, 0, 0);
  for (let i = 0; d.getTime() < b && i < 3660; i++) {
    if (isBusinessDay(d)) {
      const from = new Date(d).setHours(sh, sm, 0, 0);
      const to = new Date(d).setHours(eh, em, 0, 0);
      total += Math.max(0, Math.min(to, b) - Math.max(from, a));
    }
    d.setDate(d.getDate() + 1);
  }
  return total / HOUR;
}

// --- Equipos: carga, sobrecupo y ocupación -----------------------------------------------------------

const capacityOf = (eq) => eq?.capacity ?? 1;
const slotsOf = (x) => x.slots ?? 1;

/**
 * Tramos en que un equipo tiene más lugares ocupados de los que caben. Actividades que se tocan en
 * el borde (una termina cuando empieza otra) no se cuentan juntas.
 */
export function overloads(data) {
  const out = [];
  for (const eq of data.equipment ?? []) {
    const items = (data.schedule ?? []).filter((x) => x.equipmentId === eq.id && live(x));
    if (items.length < 2 && items.every((x) => slotsOf(x) <= capacityOf(eq))) continue;
    const events = items.flatMap((x) => [{ t: ms(x.startsAt), d: slotsOf(x), x }, { t: ms(x.endsAt), d: -slotsOf(x), x }]).sort((p, q) => p.t - q.t || p.d - q.d);
    let used = 0;
    const active = new Set();
    let open = null;
    for (const e of events) {
      used += e.d;
      if (e.d > 0) active.add(e.x.id);
      else active.delete(e.x.id);
      if (used > capacityOf(eq)) {
        if (!open) open = { equipmentId: eq.id, from: new Date(e.t).toISOString(), used, capacity: capacityOf(eq), itemIds: new Set(active) };
        open.used = Math.max(open.used, used);
        for (const id of active) open.itemIds.add(id);
      } else if (open) {
        out.push({ ...open, to: new Date(e.t).toISOString(), itemIds: [...open.itemIds] });
        open = null;
      }
    }
  }
  return out.filter((o) => o.used > o.capacity);
}

/** Ocupación de un equipo por día: lugares ocupados al mismo tiempo (máximo) y horas de uso. */
export function dailyOccupancy(eq, schedule, days) {
  const items = schedule.filter((x) => x.equipmentId === eq.id && x.status !== "cancelada");
  return days.map((day) => {
    const from = parseDay(day).getTime();
    const to = from + DAY;
    const inDay = items.filter((x) => ms(x.startsAt) < to && ms(x.endsAt) > from);
    const points = [from, ...inDay.map((x) => Math.max(from, ms(x.startsAt)))];
    const maxUsed = Math.max(0, ...points.map((t) => inDay.filter((x) => ms(x.startsAt) <= t && ms(x.endsAt) > t).reduce((n, x) => n + slotsOf(x), 0)));
    const hours = inDay.reduce((n, x) => n + (Math.min(to, ms(x.endsAt)) - Math.max(from, ms(x.startsAt))) / HOUR, 0);
    return { day, maxUsed, capacity: capacityOf(eq), hours, items: inDay.length };
  });
}

/** Servicios ligados a un equipo: por actividad programada o porque su campo "Equipo" lo nombra. */
export function servicesOfEquipment(eq, data, norm) {
  const names = new Set([eq.code, eq.name, eq.code && `${eq.code} · ${eq.name}`].filter(Boolean).map(norm));
  const ids = new Set((data.schedule ?? []).filter((x) => x.equipmentId === eq.id && x.serviceId).map((x) => x.serviceId));
  return (data.samples ?? []).filter((s) => ids.has(s.id) || (s.equipment && names.has(norm(s.equipment))));
}

// --- Dependencias -----------------------------------------------------------------------------------

/** Actividades que empiezan antes de que termine la actividad de la que dependen. */
export function brokenDependencies(data) {
  const byId = new Map((data.schedule ?? []).map((x) => [x.id, x]));
  return (data.schedule ?? []).filter((x) => live(x) && x.dependsOn && byId.get(x.dependsOn) && byId.get(x.dependsOn).status !== "cancelada" && ms(x.startsAt) < ms(byId.get(x.dependsOn).endsAt))
    .map((x) => ({ item: x, dep: byId.get(x.dependsOn) }));
}

// --- Desglose de tiempos de un servicio ---------------------------------------------------------------

export function timeBreakdown(cat, data, s, calendar, now = Date.now()) {
  const items = (data.schedule ?? []).filter((x) => x.serviceId === s.id && x.status !== "cancelada");
  const dur = (x) => (ms(x.endsAt) - ms(x.startsAt)) / HOUR;
  const continuous = items.filter((x) => x.continuous).reduce((n, x) => n + dur(x), 0);
  const effort = items.reduce((n, x) => n + (x.effortMinutes !== null && x.effortMinutes !== undefined ? x.effortMinutes / 60 : x.continuous ? 0 : workHoursBetween(x.startsAt, x.endsAt, calendar)), 0);
  const equipment = items.filter((x) => x.equipmentId).reduce((n, x) => n + dur(x), 0);
  const hist = [...(s.history ?? [])].filter((h) => h.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  let wait = 0;
  hist.forEach((h, i) => {
    if (!WAIT_OWNERS.has(stageOf(cat, h.stage)?.owner)) return;
    const end = hist[i + 1]?.at ? ms(hist[i + 1].at) : now;
    wait += Math.max(0, end - ms(h.at)) / HOUR;
  });
  return { continuous, effort, equipment, wait };
}

// --- Calendario y Gantt -------------------------------------------------------------------------------

/**
 * Lo que se ve en el calendario entre dos instantes: las actividades programadas, las fechas
 * compromiso de los servicios abiertos y el acondicionamiento ya registrado en un servicio que no
 * tiene uno programado.
 */
export function calendarItems(cat, data, fromIso, toIso) {
  const a = ms(fromIso);
  const b = ms(toIso);
  const services = new Map((data.samples ?? []).map((s) => [s.id, s]));
  const out = [];
  for (const x of data.schedule ?? []) {
    if (ms(x.startsAt) < b && ms(x.endsAt) > a) out.push({ type: "schedule", id: x.id, kind: x.kind, start: x.startsAt, end: x.endsAt, item: x, service: services.get(x.serviceId) ?? null });
  }
  const conditioned = new Set((data.schedule ?? []).filter((x) => x.kind === "acondicionamiento" && x.serviceId).map((x) => x.serviceId));
  for (const s of data.samples ?? []) {
    const done = stageOf(cat, s.stage)?.done;
    if (s.dueOn && !done) {
      const t = parseDay(s.dueOn).getTime();
      if (t < b && t + DAY > a) out.push({ type: "due", id: "due:" + s.id, kind: "compromiso", start: parseDay(s.dueOn).toISOString(), end: new Date(t + DAY).toISOString(), service: s, allDay: true });
    }
    if (s.conditioningStart && !conditioned.has(s.id)) {
      const end = s.conditioningEnd ?? (s.stage === "acondicionando" ? new Date(Math.max(Date.now(), ms(s.conditioningStart) + HOUR)).toISOString() : null);
      if (end && ms(s.conditioningStart) < b && ms(end) > a) out.push({ type: "registered", id: "cond:" + s.id, kind: "acondicionamiento", start: s.conditioningStart, end, service: s, open: !s.conditioningEnd });
    }
  }
  return out.sort((p, q) => String(p.start).localeCompare(String(q.start)));
}

/** Renglones del Gantt: un servicio por renglón, con sus barras y su fecha compromiso. */
export function ganttRows(cat, data, fromIso, toIso) {
  const items = calendarItems(cat, data, fromIso, toIso);
  const rows = new Map();
  for (const it of items) {
    const key = it.service?.id ?? (it.item?.quoteId ? "q:" + it.item.quoteId : "x:" + it.id);
    const row = rows.get(key) ?? { key, service: it.service ?? null, bars: [], due: null, late: false, title: it.service ? label(it.service) : it.item?.title || kindOf(cat, it.kind)?.name };
    if (it.type === "due") row.due = it.service.dueOn;
    else row.bars.push(it);
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    const due = row.service?.dueOn;
    if (!row.due && due) row.due = due;
    row.late = Boolean(due) && row.bars.some((b) => ms(b.end) > endOfDay(due));
  }
  return [...rows.values()].sort((p, q) => String(p.bars[0]?.start ?? p.due).localeCompare(String(q.bars[0]?.start ?? q.due)));
}

// --- Alertas ------------------------------------------------------------------------------------------

/**
 * Todas las alertas que hoy se cumplen, cada una con su clave única, prioridad, de quién depende y el
 * registro que la origina.
 */
export function buildAlerts(cat, data, settings, now = Date.now(), extra = {}) {
  const today = todayOf(now);
  const out = [];
  const add = (rule, id, a) => {
    const r = alertRule(cat, settings, rule);
    if (!r.on) return;
    out.push({ key: `${rule}:${id}`, rule, ruleName: r.name, group: r.group, ...a, priority: a.priority ?? r.priority, waitingOn: a.waitingOn ?? "yo" });
  };
  const R = (k) => alertRule(cat, settings, k);
  const svc = new Map((data.samples ?? []).map((s) => [s.id, s]));
  const catalog = new Map((data.serviceCatalog ?? []).map((c) => [extra.norm ? extra.norm(c.name) : c.name, c]));

  // Cotizaciones
  for (const q of data.quotes ?? []) {
    const name = [q.number || "Sin número", q.client].filter(Boolean).join(" · ");
    const target = { kind: "quote", id: q.id };
    if (AWAITING_QUOTE.includes(q.stage)) {
      const last = lastContactOf(q, data.comments ?? [], data.activities ?? []) ?? q.statusSince;
      const n = daysSince(last, now);
      if ((n !== null && n >= R("cot_sin_respuesta").days) || (q.nextFollowUpOn && q.nextFollowUpOn <= today)) {
        add("cot_sin_respuesta", q.id, { title: `Dar seguimiento a ${name}`, detail: q.nextFollowUpOn && q.nextFollowUpOn <= today ? `Seguimiento programado para ${q.nextFollowUpOn}` : `${n} días sin contacto con el cliente`, target, since: last });
      }
    }
    if (OPEN_QUOTE.includes(q.stage) && q.validUntil) {
      const left = Math.round((parseDay(q.validUntil).getTime() - parseDay(today).getTime()) / DAY);
      if (left <= R("cot_por_vencer").days) {
        add("cot_por_vencer", q.id, { title: left < 0 ? `${name}: la vigencia ya pasó` : `${name} vence ${left === 0 ? "hoy" : `en ${left} días`}`, detail: `Vigencia: ${q.validUntil}`, target, priority: left < 0 ? "alta" : undefined, dueOn: q.validUntil });
      }
    }
    if ((q.stage === "aceptada" || q.stage === "pendiente_oc") && !(data.purchaseOrders ?? []).some((p) => p.quoteId === q.id && p.status !== "cancelada") && !q.poReceivedAt) {
      const n = daysSince(q.statusSince, now);
      if (n !== null && n >= R("cot_sin_oc").days) add("cot_sin_oc", q.id, { title: `${name}: aceptada sin orden de compra`, detail: `${n} días esperando la orden`, target, waitingOn: "cliente", since: q.statusSince });
    }
  }

  // Servicios
  for (const s of data.samples ?? []) {
    const st = stageOf(cat, s.stage);
    if (!st || st.done) continue;
    const target = { kind: "service", id: s.id };
    const name = label(s);
    const inStage = daysSince(s.stageSince, now) ?? 0;
    const w = waitingOnOf(cat, s);
    const stageAlert = (rule, stages, title, extraA = {}) => {
      if (stages.includes(s.stage) && inStage >= R(rule).days) add(rule, s.id, { title: `${name}: ${title}`, detail: `${inStage} días en "${st.name}"`, target, waitingOn: w, since: s.stageSince, ...extraA });
    };
    if (s.stage === "pendiente_material" && s.poStatus === "recibida") stageAlert("oc_sin_material", ["pendiente_material"], "ya tiene OC y no llega el material");
    if (s.stage === "vobo" || s.receiptStatus === "vobo") {
      if (inStage >= R("recibo_sin_aprobar").days) add("recibo_sin_aprobar", s.id, { title: `${name}: recibo sin VoBo del cliente`, detail: `${inStage} días esperando`, target, waitingOn: "cliente", since: s.stageSince });
    }
    stageAlert("probetas_listas", ["probetas"], "probetas listas para recoger");
    stageAlert("ensayo_por_iniciar", ["acond_terminado", "pendiente_ensayo"], "el ensayo no ha empezado");
    stageAlert("informe_por_elaborar", ["pendiente_informe"], "falta elaborar el informe");
    stageAlert("informe_por_revisar", ["revision"], "informe en revisión");
    if (AFTER_REPORT.includes(s.stage) && ["pendiente", "parcial"].includes(s.paymentStatus)) {
      add("informe_sin_pago", s.id, { title: `${name}: informe terminado y el pago pendiente`, detail: s.paymentStatus === "parcial" ? "Pago parcial" : "Pendiente de pago", target, waitingOn: "administracion" });
    }
    // Acondicionamiento registrado en el servicio (sin actividad programada): termina según el catálogo.
    const cs = catalog.get(extra.norm ? extra.norm(s.test) : s.test);
    if (s.stage === "acondicionando" && s.conditioningStart && !s.conditioningEnd && cs?.conditioningHours && !(data.schedule ?? []).some((x) => x.serviceId === s.id && x.kind === "acondicionamiento" && live(x))) {
      const end = ms(s.conditioningStart) + cs.conditioningHours * HOUR;
      if (end - now <= R("acond_por_terminar").hours * HOUR) {
        add("acond_por_terminar", s.id, { title: `${name}: ${end <= now ? "terminó" : "termina"} el acondicionamiento`, detail: `Típico de ${cs.conditioningHours} h según el catálogo`, target, at: new Date(end).toISOString() });
      }
    }
    if (s.dueOn) {
      const left = businessDaysBetween(new Date(now), parseDay(s.dueOn));
      if (today > s.dueOn) add("servicio_vencido", s.id, { title: `${name}: venció su fecha compromiso`, detail: `Fecha compromiso ${s.dueOn}`, target, waitingOn: w, dueOn: s.dueOn });
      else if (left <= R("servicio_por_vencer").days) {
        add("servicio_por_vencer", s.id, { title: `${name}: ${left === 0 ? "vence hoy" : `vence en ${left} días hábiles`}`, detail: `Fecha compromiso ${s.dueOn}`, target, waitingOn: w, dueOn: s.dueOn });
      }
    }
  }

  // Actividades programadas
  const sched = (data.schedule ?? []).filter(live);
  for (const x of sched) {
    const target = { kind: "schedule", id: x.id };
    const s = svc.get(x.serviceId);
    const name = x.title || kindOf(cat, x.kind)?.name || "Actividad";
    const who = s ? `${label(s)} · ${name}` : name;
    const end = ms(x.endsAt);
    if (x.kind === "acondicionamiento" && end - now <= R("acond_por_terminar").hours * HOUR) {
      add("acond_por_terminar", x.id, { title: `${who}: ${end <= now ? "ya terminó" : "termina pronto"}`, detail: `Fin programado ${x.endsAt}`, target, at: x.endsAt });
    }
    if ((x.kind === "exposicion" || x.kind === "ciclo") && end - now <= R("exposicion_por_terminar").hours * HOUR) {
      add("exposicion_por_terminar", x.id, { title: `${who}: ${end <= now ? "ya terminó" : "termina pronto"}`, detail: `Fin programado ${x.endsAt}`, target, at: x.endsAt });
    }
    if (x.kind === "ensayo" && x.status === "programada" && ms(x.startsAt) <= now) {
      add("ensayo_por_iniciar", x.id, { title: `${who}: ya debía empezar`, detail: `Inicio programado ${x.startsAt}`, target, at: x.startsAt });
    }
    if (s?.dueOn && end > endOfDay(s.dueOn) && !stageOf(cat, s.stage)?.done) {
      add("plan_fuera_de_plazo", x.id, { title: `${who}: termina después de la fecha compromiso`, detail: `Compromiso ${s.dueOn}; fin programado ${x.endsAt}`, target, dueOn: s.dueOn });
    }
  }
  for (const { item, dep } of brokenDependencies(data)) {
    add("dependencia_rota", item.id, { title: `${item.title || kindOf(cat, item.kind)?.name}: empieza antes de que termine ${dep.title || kindOf(cat, dep.kind)?.name}`, detail: `Termina ${dep.endsAt}; empieza ${item.startsAt}`, target: { kind: "schedule", id: item.id } });
  }
  const eqById = new Map((data.equipment ?? []).map((e) => [e.id, e]));
  for (const o of overloads(data)) {
    const eq = eqById.get(o.equipmentId);
    if (ms(o.to) < now) continue;
    add("equipo_sobrecupo", `${o.equipmentId}:${o.itemIds.slice().sort()[0]}`, { title: `${eq?.name ?? "Equipo"}: ${o.used} lugares ocupados y caben ${o.capacity}`, detail: `Desde ${o.from}`, target: { kind: "equipment", id: o.equipmentId }, at: o.from });
  }
  for (const x of sched) {
    const eq = eqById.get(x.equipmentId);
    if (eq && eq.status !== "operativo" && ms(x.endsAt) >= now) {
      add("equipo_no_disponible", x.id, { title: `${eq.name}: ${cat.equipmentStatuses.find((k) => k.key === eq.status)?.name.toLowerCase()} y tiene actividades programadas`, detail: x.title || kindOf(cat, x.kind)?.name, target: { kind: "schedule", id: x.id } });
    }
  }

  // Equipos
  for (const eq of data.equipment ?? []) {
    if (eq.status === "baja") continue;
    for (const [rule, field, what] of [["calibracion", "nextCalibrationOn", "calibración"], ["mantenimiento", "nextMaintenanceOn", "mantenimiento"]]) {
      const due = eq[field];
      if (!due) continue;
      const left = Math.round((parseDay(due).getTime() - parseDay(today).getTime()) / DAY);
      if (left <= R(rule).days) {
        add(rule, eq.id, { title: `${eq.name}: ${what} ${left < 0 ? "vencida" : left === 0 ? "vence hoy" : `en ${left} días`}`, detail: `Próxima ${what}: ${due}`, target: { kind: "equipment", id: eq.id }, priority: left < 0 ? "alta" : undefined, dueOn: due, waitingOn: "yo" });
      }
    }
  }

  // Muestras físicas
  for (const m of data.labSamples ?? []) {
    if (!m.retentionUntil || !["", "resguardo"].includes(m.disposition ?? "")) continue;
    const left = Math.round((parseDay(m.retentionUntil).getTime() - parseDay(today).getTime()) / DAY);
    const target = { kind: "lab-sample", id: m.id };
    if (left < 0) add("scrap_pendiente", m.id, { title: `Muestra ${m.code || "sin ID"}: devolver o disponer como scrap`, detail: `Resguardo hasta ${m.retentionUntil}`, target, dueOn: m.retentionUntil });
    else if (left <= R("resguardo_por_cumplir").days) add("resguardo_por_cumplir", m.id, { title: `Muestra ${m.code || "sin ID"}: el resguardo termina ${left === 0 ? "hoy" : `en ${left} días`}`, detail: `Resguardo hasta ${m.retentionUntil}`, target, dueOn: m.retentionUntil });
  }

  // Tareas
  for (const t of data.tasks ?? []) {
    if (t.status !== "abierta") continue;
    const target = { kind: "task", id: t.id };
    if (t.dueOn && t.dueOn < today) add("tarea_vencida", t.id, { title: t.title, detail: `Fecha límite ${t.dueOn}`, target, waitingOn: t.waitingOn, dueOn: t.dueOn, priority: t.priority === "baja" ? "media" : "alta" });
    else if (t.remindOn && t.remindOn <= today) add("tarea_recordatorio", t.id, { title: t.title, detail: t.dueOn ? `Fecha límite ${t.dueOn}` : "Recordatorio", target, waitingOn: t.waitingOn, dueOn: t.dueOn, priority: t.priority });
  }

  return out.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || String(a.dueOn ?? a.at ?? a.since ?? "").localeCompare(String(b.dueOn ?? b.at ?? b.since ?? "")));
}

/**
 * Separa las alertas: activas, pospuestas (hasta una fecha), descartadas y las que ya tienen una
 * tarea abierta (se siguen en Mis actividades).
 */
export function sortAlerts(alerts, states = [], tasks = [], now = Date.now()) {
  const today = todayOf(now);
  const st = new Map(states.map((x) => [x.key, x]));
  const tasked = new Map(tasks.filter((t) => t.alertKey && t.status === "abierta").map((t) => [t.alertKey, t]));
  const out = { active: [], snoozed: [], dismissed: [], tasked: [] };
  for (const a of alerts) {
    const s = st.get(a.key);
    if (tasked.has(a.key)) out.tasked.push({ ...a, task: tasked.get(a.key) });
    else if (s?.status === "descartada") out.dismissed.push({ ...a, state: s });
    else if (s?.status === "pospuesta" && s.until && s.until > today) out.snoozed.push({ ...a, state: s });
    else out.active.push(a);
  }
  return out;
}

/** Días de un rango para las vistas del calendario. */
export function daysOf(fromDay, n) {
  const d = parseDay(fromDay);
  return Array.from({ length: n }, (_, i) => {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    return { day: isoDay(x), business: isBusinessDay(x), closure: closureOn(x)?.name ?? "" };
  });
}
