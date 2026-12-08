/**
 * Planificación (Fase 4): validaciones de la programación (dependencias entre actividades), equipos,
 * tareas, catálogos de servicios y normas, y alertas pospuestas o descartadas.
 *
 * Las alertas no se guardan: se calculan de los datos (public/js/planning-model.js), así que una
 * misma condición nunca genera dos. Aquí solo se guarda lo que el usuario decide sobre cada una.
 */
import { SCHEDULE_KINDS } from "./catalog";
import * as db from "./db";
import type { ChangeOrigin, Row } from "./db";
import * as model from "../public/js/model.js";

type DB = D1Database;

export class PlanInvalid extends Error {}

const kindInfo = (k: unknown) => SCHEDULE_KINDS.find((x) => x.key === k);
const fmt = (iso: string) => iso.slice(0, 16).replace("T", " ");

/**
 * Revisa y completa una actividad programada antes de guardarla:
 * - termina después de empezar;
 * - la actividad de la que depende existe, no forma un ciclo y termina antes de que esta empiece
 *   (por ejemplo, un ensayo no puede empezar antes de que termine su acondicionamiento);
 * - toma la cotización y el responsable del servicio, y si corre sola, del tipo de actividad.
 * Un equipo fuera de servicio o lleno no bloquea: genera una alerta.
 */
export async function prepareSchedule(DB: DB, f: Record<string, unknown>, current: Record<string, unknown> | null, id: string) {
  const merged = { ...(current ?? {}), ...f };
  if (!current) {
    if (f.continuous === undefined) f.continuous = Boolean(kindInfo(f.kind)?.continuous);
    if (!f.status) f.status = "programada";
  }
  if (Date.parse(String(merged.endsAt)) <= Date.parse(String(merged.startsAt))) throw new PlanInvalid("La actividad termina antes de empezar");
  const serviceId = f.serviceId !== undefined ? f.serviceId : null;
  if (serviceId) {
    const s = await DB.prepare("SELECT quote_id, consultant FROM samples WHERE id = ?").bind(serviceId).first<Row>();
    if (!s) throw new PlanInvalid("El servicio no existe");
    if (f.quoteId === undefined && s.quote_id) f.quoteId = s.quote_id;
    if (!current && !f.responsible && s.consultant) f.responsible = s.consultant;
  }
  if (f.equipmentId) {
    const e = await DB.prepare("SELECT id FROM equipment WHERE id = ?").bind(f.equipmentId).first();
    if (!e) throw new PlanInvalid("El equipo no existe");
  }
  const dep = merged.dependsOn as string | null | undefined;
  if (dep && (f.dependsOn !== undefined || f.startsAt !== undefined)) {
    if (dep === id) throw new PlanInvalid("Una actividad no puede depender de sí misma");
    // Sin ciclos: la cadena de la que depende no puede regresar a esta.
    let cur: string | null = dep;
    let first: Row | null = null;
    for (let i = 0; cur && i < 100; i++) {
      const r: Row | null = await DB.prepare("SELECT id, kind, title, ends_at, depends_on FROM schedule WHERE id = ?").bind(cur).first<Row>();
      if (!r) throw new PlanInvalid("La actividad de la que depende no existe");
      if (i === 0) first = r;
      if (r.depends_on === id) throw new PlanInvalid("Las dependencias forman un ciclo");
      cur = (r.depends_on as string | null) ?? null;
    }
    if (first && Date.parse(String(merged.startsAt)) < Date.parse(String(first.ends_at))) {
      const name = (first.title as string) || kindInfo(first.kind)?.name || "la actividad anterior";
      throw new PlanInvalid(`No puede empezar antes de que termine «${name}» (${fmt(first.ends_at as string)} UTC)`);
    }
  }
}

/** Un equipo con actividades programadas no se quita: se marca "Dado de baja" y su historial queda. */
export async function assertEquipmentUnused(DB: DB, id: string) {
  const r = await DB.prepare("SELECT COUNT(*) AS n FROM schedule WHERE equipment_id = ?").bind(id).first<{ n: number }>();
  if ((r?.n ?? 0) > 0) throw new PlanInvalid("El equipo tiene actividades programadas; márcalo como \"Dado de baja\" en lugar de quitarlo");
}

/** Una norma que usa el catálogo de servicios no se quita (se puede desactivar). */
export async function assertStandardUnused(DB: DB, id: string) {
  const r = await DB.prepare("SELECT COUNT(*) AS n FROM service_catalog WHERE standard_id = ?").bind(id).first<{ n: number }>();
  if ((r?.n ?? 0) > 0) throw new PlanInvalid("La norma está en el catálogo de servicios; desactívala en lugar de quitarla");
}

/** Sin nombres repetidos (sin distinguir mayúsculas, acentos ni espacios). */
export async function assertUnique(DB: DB, table: "standards" | "service_catalog" | "equipment", f: Record<string, unknown>, current: Record<string, unknown> | null, id: string) {
  if (table === "standards") {
    if (f.code === undefined && f.version === undefined) return;
    const key = model.norm(`${f.code ?? current?.code} ${f.version ?? current?.version ?? ""}`);
    const rows = await DB.prepare("SELECT id, code, version FROM standards").all<Row>();
    if (rows.results.some((r) => r.id !== id && model.norm(`${r.code} ${r.version}`) === key)) throw new PlanInvalid("Esa norma (con esa versión) ya está en el catálogo");
  } else if (table === "service_catalog") {
    if (f.name === undefined) return;
    const rows = await DB.prepare("SELECT id, name FROM service_catalog").all<Row>();
    if (rows.results.some((r) => r.id !== id && model.norm(r.name as string) === model.norm(f.name as string))) throw new PlanInvalid(`El servicio ${f.name} ya está en el catálogo`);
  } else if (f.code) {
    const rows = await DB.prepare("SELECT id, code FROM equipment WHERE code <> ''").all<Row>();
    if (rows.results.some((r) => r.id !== id && model.norm(r.code as string) === model.norm(f.code as string))) throw new PlanInvalid(`Ya hay un equipo con la identificación ${f.code}`);
  }
  if (f.standardId) {
    const s = await DB.prepare("SELECT id FROM standards WHERE id = ?").bind(f.standardId).first();
    if (!s) throw new PlanInvalid("La norma no existe");
  }
}

/** Tareas: una sola por alerta; al marcarla hecha guarda cuándo. */
export async function prepareTask(DB: DB, f: Record<string, unknown>, current: Record<string, unknown> | null, id: string, now: string) {
  if (f.alertKey) {
    const r = await DB.prepare("SELECT id FROM tasks WHERE alert_key = ? AND id <> ?").bind(f.alertKey, id).first();
    if (r) throw new PlanInvalid("Ya hay una tarea para esta alerta");
  }
  if (f.status !== undefined && f.status !== current?.status) f.doneAt = f.status === "hecha" ? now : null;
}

/** Posponer o descartar una alerta (o, con status null, volverla a mostrar). */
export async function setAlertState(DB: DB, key: string, state: { status: string; until?: string | null } | null, now: string, origin: ChangeOrigin) {
  const old = await DB.prepare("SELECT status, until FROM alert_states WHERE key = ?").bind(key).first<Row>();
  const before = old ? `${old.status}${old.until ? " hasta " + old.until : ""}` : null;
  const after = state ? `${state.status}${state.until ? " hasta " + state.until : ""}` : null;
  await DB.batch([
    state
      ? DB.prepare("INSERT INTO alert_states (key, status, until, by_role, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (key) DO UPDATE SET status = ?2, until = ?3, by_role = ?4, updated_at = ?5")
        .bind(key, state.status, state.until ?? null, origin.role, now)
      : DB.prepare("DELETE FROM alert_states WHERE key = ?").bind(key),
    ...db.logStatements(DB, key, before === after ? [] : [{ field: "alerta", old: before, new: after }], origin, now, "alert"),
    db.bumpVersion(DB),
  ]);
}
